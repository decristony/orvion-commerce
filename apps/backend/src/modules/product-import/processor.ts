import { createHash } from "node:crypto";
import type { MedusaContainer } from "@medusajs/framework/types";
import {
  ContainerRegistrationKeys,
  MedusaError,
  Modules,
} from "@medusajs/framework/utils";
import {
  batchInventoryItemLevelsWorkflow,
  createProductsWorkflow,
  updateProductsWorkflow,
  updateProductVariantsWorkflow,
} from "@medusajs/medusa/core-flows";
import { PRODUCT_IMPORT_MODULE } from ".";
import {
  buildImportPlan,
  REQUIRED_FIELDS,
  validateMapping,
  type ColumnMapping,
  type ImportMode,
  type ImportPlan,
  type ParsedSheet,
  type PlanContext,
  type PlannedProduct,
} from "./core";
import type ProductImportModuleService from "./service";
import { ImageResolver, type JobImages } from "./images/store";

export const IMPORT_CONFIRMED_EVENT = "product-import.confirmed";
export const BATCH_SIZE = Number(process.env.PRODUCT_IMPORT_BATCH_SIZE || 25);
const LOCK_KEY = "product-import:processing";

export type ProductResult = {
  warnings?: string[];
  handle: string;
  rows: number[];
  status: "created" | "updated" | "failed";
  productId?: string;
  skus: string[];
  error?: string;
};

type StoreDefaults = {
  salesChannelId: string;
  locationId: string;
  shippingProfileId: string;
  currency: string;
};

export function hashOf(...parts: unknown[]) {
  return createHash("sha256").update(JSON.stringify(parts)).digest("hex");
}

async function storeDefaults(
  container: MedusaContainer,
): Promise<StoreDefaults> {
  const query = container.resolve(ContainerRegistrationKeys.QUERY);
  const {
    data: [store],
  } = await query.graph({
    entity: "store",
    fields: [
      "default_sales_channel_id",
      "default_location_id",
      "supported_currencies.*",
    ],
  });
  const {
    data: [profile],
  } = await query.graph({
    entity: "shipping_profile",
    fields: ["id"],
    filters: { type: "default" },
  });
  const currency =
    store?.supported_currencies?.find((c) => c?.is_default)?.currency_code ??
    store?.supported_currencies?.[0]?.currency_code;
  if (
    !store?.default_sales_channel_id ||
    !store.default_location_id ||
    !profile?.id ||
    !currency
  ) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      "Loja não configurada (canal, local de estoque, perfil de envio ou moeda). Rode o setup-store.",
    );
  }
  return {
    salesChannelId: store.default_sales_channel_id,
    locationId: store.default_location_id,
    shippingProfileId: profile.id,
    currency,
  };
}

/** Lê do banco o que o validador precisa: SKUs, handles, categorias, coleções. */
export async function loadPlanContext(
  container: MedusaContainer,
  mode: ImportMode,
  skus: string[],
  handles: string[],
): Promise<PlanContext> {
  const query = container.resolve(ContainerRegistrationKeys.QUERY);
  const uniq = (a: string[]) => [...new Set(a.filter(Boolean))];

  const existingSkus: PlanContext["existingSkus"] = new Map();
  for (let i = 0; i < uniq(skus).length; i += 500) {
    const { data } = await query.graph({
      entity: "product_variant",
      fields: ["id", "sku", "product.id", "product.handle"],
      filters: { sku: uniq(skus).slice(i, i + 500) },
    });
    for (const v of data) {
      if (v.sku && v.product) {
        existingSkus.set(v.sku, {
          variantId: v.id,
          productId: v.product.id,
          productHandle: v.product.handle,
        });
      }
    }
  }

  const existingHandles: PlanContext["existingHandles"] = new Map();
  for (let i = 0; i < uniq(handles).length; i += 500) {
    const { data } = await query.graph({
      entity: "product",
      fields: ["id", "handle"],
      filters: { handle: uniq(handles).slice(i, i + 500) },
    });
    data.forEach((p) => existingHandles.set(p.handle, p.id));
  }

  const { data: cats } = await query.graph({
    entity: "product_category",
    fields: ["id", "name", "handle", "parent_category_id"],
  });
  const byId = new Map(cats.map((c) => [c.id, c]));
  const pathOf = (c: (typeof cats)[number]): string[] => {
    const parent = c.parent_category_id
      ? byId.get(c.parent_category_id)
      : undefined;
    return parent ? [...pathOf(parent), c.name] : [c.name];
  };
  const { data: cols } = await query.graph({
    entity: "product_collection",
    fields: ["id", "title", "handle"],
  });

  return {
    mode,
    existingSkus,
    existingHandles,
    categories: cats.map((c) => ({
      id: c.id,
      name: c.name,
      handle: c.handle,
      path: pathOf(c),
    })),
    collections: cols.map((c) => ({
      id: c.id,
      title: c.title,
      handle: c.handle,
    })),
  };
}

/** Calcula o plano (sem gravar produtos). Usado na pré-visualização e de novo no processamento. */
export async function planImport(
  container: MedusaContainer,
  sheet: ParsedSheet,
  mapping: ColumnMapping,
  mode: ImportMode,
  ignoreSkus: Set<string> = new Set(),
  zipFiles?: string[],
) {
  const problems = validateMapping(mapping, REQUIRED_FIELDS[mode]);
  if (problems.length) {
    return { problems, plan: null as ImportPlan | null };
  }
  const col = (field: string) =>
    Object.keys(mapping).find((h) => mapping[h] === field);
  const skuCol = col("sku");
  const handleCol = col("handle");
  const titleCol = col("title");
  const skus = skuCol
    ? sheet.rows.map((r) => String(r.cells[skuCol] ?? "").trim())
    : [];
  const handles = sheet.rows.flatMap((r) =>
    [handleCol && r.cells[handleCol], titleCol && r.cells[titleCol]]
      .filter(Boolean)
      .map((v) =>
        String(v)
          .normalize("NFD")
          .replace(/[̀-ͯ]/g, "")
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/^-+|-+$/g, ""),
      ),
  );
  const ctx = await loadPlanContext(container, mode, skus, handles);
  // Na retomada, SKUs criados por esta mesma importação não contam como "já existentes".
  ignoreSkus.forEach((s) => ctx.existingSkus.delete(s));
  ctx.zipFiles = zipFiles;
  return { problems, plan: buildImportPlan(sheet, mapping, ctx) };
}

async function inventoryItemsBySku(
  container: MedusaContainer,
  productIds: string[],
) {
  const query = container.resolve(ContainerRegistrationKeys.QUERY);
  const { data } = await query.graph({
    entity: "product_variant",
    fields: [
      "sku",
      "inventory_items.inventory_item_id",
      "inventory_items.inventory.location_levels.location_id",
    ],
    filters: { product_id: productIds },
  });
  const map = new Map<string, { itemId: string; locations: string[] }>();
  for (const v of data) {
    const link = v.inventory_items?.[0];
    if (v.sku && link?.inventory_item_id) {
      map.set(v.sku, {
        itemId: link.inventory_item_id,
        locations: (link.inventory?.location_levels ?? []).map(
          (l) => l?.location_id ?? "",
        ),
      });
    }
  }
  return map;
}

async function setStock(
  container: MedusaContainer,
  defaults: StoreDefaults,
  productIds: string[],
  stock: Map<string, number>,
) {
  if (!stock.size) return;
  const items = await inventoryItemsBySku(container, productIds);
  const create: {
    inventory_item_id: string;
    location_id: string;
    stocked_quantity: number;
  }[] = [];
  const update: {
    inventory_item_id: string;
    location_id: string;
    stocked_quantity: number;
  }[] = [];
  for (const [sku, qty] of stock) {
    const item = items.get(sku);
    if (!item) continue;
    const entry = {
      inventory_item_id: item.itemId,
      location_id: defaults.locationId,
      stocked_quantity: qty,
    };
    (item.locations.includes(defaults.locationId) ? update : create).push(
      entry,
    );
  }
  if (create.length || update.length) {
    await batchInventoryItemLevelsWorkflow(container).run({
      input: { create, update, delete: [] },
    });
  }
}

function variantPayload(
  v: PlannedProduct["variants"][number],
  currency: string,
) {
  return {
    title: v.title ?? Object.values(v.options).join(" / "),
    sku: v.sku,
    barcode: v.barcode,
    options: v.options,
    manage_inventory: true,
    weight: v.weight,
    length: v.length,
    width: v.width,
    height: v.height,
    prices:
      v.price !== undefined
        ? [{ currency_code: currency, amount: Math.round(v.price * 100) / 100 }]
        : [],
    metadata: v.cost !== undefined ? { cost: v.cost } : undefined,
  };
}

function seoMetadata(p: PlannedProduct) {
  const m: Record<string, string> = {};
  if (p.seoTitle) m.seo_title = p.seoTitle;
  if (p.seoDescription) m.seo_description = p.seoDescription;
  return Object.keys(m).length ? m : undefined;
}

function createPayload(
  p: PlannedProduct,
  defaults: StoreDefaults,
  imageUrls: string[] = [],
) {
  return {
    images: imageUrls.map((url) => ({ url })),
    thumbnail: imageUrls[0],
    title: p.title ?? p.handle,
    handle: p.handle,
    subtitle: p.subtitle,
    description: p.description,
    status: p.status ?? "draft",
    options: p.options,
    variants: p.variants.map((v) => variantPayload(v, defaults.currency)),
    sales_channels: [{ id: defaults.salesChannelId }],
    shipping_profile_id: defaults.shippingProfileId,
    category_ids: p.categoryId ? [p.categoryId] : undefined,
    collection_id: p.collectionId,
    metadata: seoMetadata(p),
  };
}

/**
 * Cria vários produtos novos numa única chamada (muito mais rápido).
 * Se o lote falhar, quem chama refaz produto a produto para isolar o erro.
 */
async function createProductsBatch(
  container: MedusaContainer,
  defaults: StoreDefaults,
  products: PlannedProduct[],
  resolver: ImageResolver,
) {
  const images = new Map<string, { urls: string[]; warnings: string[] }>();
  for (const p of products) images.set(p.handle, await resolver.resolve(p));
  const { result } = await createProductsWorkflow(container).run({
    input: {
      products: products.map((p) =>
        createPayload(p, defaults, images.get(p.handle)!.urls),
      ),
    },
  });
  const idByHandle = new Map(result.map((r) => [r.handle, r.id]));
  const stock = new Map(
    products.flatMap((p) =>
      p.variants.map((v) => [v.sku, v.stock ?? 0] as const),
    ),
  );
  await setStock(container, defaults, [...idByHandle.values()], stock);
  return products.map<ProductResult>((p) => ({
    handle: p.handle,
    rows: p.rowNumbers,
    skus: p.variants.map((v) => v.sku),
    status: "created",
    productId: idByHandle.get(p.handle),
    ...warningsOf(images.get(p.handle)!.warnings),
  }));
}

const warningsOf = (w: string[]) => (w.length ? { warnings: w } : {});

/** Aplica um produto do plano. Lança erro em caso de falha (tratado por produto). */
async function applyProduct(
  container: MedusaContainer,
  defaults: StoreDefaults,
  mode: ImportMode,
  p: PlannedProduct,
  resolver: ImageResolver,
): Promise<ProductResult> {
  const base = {
    handle: p.handle,
    rows: p.rowNumbers,
    skus: p.variants.map((v) => v.sku),
  };
  const stock = new Map(
    p.variants
      .filter((v) => v.stock !== undefined)
      .map((v) => [v.sku, v.stock!]),
  );

  if (mode === "stock") {
    await setStock(container, defaults, [p.productId!], stock);
    return { ...base, status: "updated", productId: p.productId };
  }

  if (mode === "price") {
    await updateProductVariantsWorkflow(container).run({
      input: {
        product_variants: p.variants.map((v) => ({
          id: v.existing!.variantId,
          prices: [
            {
              currency_code: defaults.currency,
              amount: Math.round(v.price! * 100) / 100,
            },
          ],
        })),
      },
    });
    return { ...base, status: "updated", productId: p.productId };
  }

  const images = await resolver.resolve(p);

  if (p.action === "create") {
    const { result } = await createProductsWorkflow(container).run({
      input: { products: [createPayload(p, defaults, images.urls)] },
    });
    const productId = result[0].id;
    // Estoque: variantes sem quantidade recebem 0 (o nível precisa existir para vender/controlar)
    const allStock = new Map(p.variants.map((v) => [v.sku, v.stock ?? 0]));
    await setStock(container, defaults, [productId], allStock);
    return {
      ...base,
      status: "created",
      productId,
      ...warningsOf(images.warnings),
    };
  }

  // Atualização: só os campos presentes na planilha são alterados
  const newVariants = p.variants.filter((v) => !v.existing);
  if (newVariants.length) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      `adicionar variantes novas a um produto existente ainda não é suportado pelo importador (SKUs: ${newVariants
        .map((v) => v.sku)
        .join(", ")}). Cadastre-as pelo painel.`,
    );
  }
  const productUpdate: Record<string, unknown> = {};
  if (p.title) productUpdate.title = p.title;
  if (p.subtitle) productUpdate.subtitle = p.subtitle;
  if (p.description) productUpdate.description = p.description;
  if (p.status) productUpdate.status = p.status;
  if (p.categoryId) productUpdate.category_ids = [p.categoryId];
  if (p.collectionId) productUpdate.collection_id = p.collectionId;
  const seo = seoMetadata(p);
  if (seo) productUpdate.metadata = seo;
  // Imagens informadas substituem as atuais do produto
  if (images.urls.length) {
    productUpdate.images = images.urls.map((url) => ({ url }));
    productUpdate.thumbnail = images.urls[0];
  }
  if (Object.keys(productUpdate).length) {
    await updateProductsWorkflow(container).run({
      input: { selector: { id: p.productId! }, update: productUpdate },
    });
  }
  const variantUpdates = p.variants
    .map((v) => {
      const u: Record<string, unknown> = { id: v.existing!.variantId };
      if (v.title) u.title = v.title;
      if (v.barcode) u.barcode = v.barcode;
      if (v.price !== undefined)
        u.prices = [
          {
            currency_code: defaults.currency,
            amount: Math.round(v.price * 100) / 100,
          },
        ];
      for (const k of ["weight", "length", "width", "height"] as const)
        if (v[k] !== undefined) u[k] = v[k];
      if (v.cost !== undefined) u.metadata = { cost: v.cost };
      return u;
    })
    .filter((u) => Object.keys(u).length > 1);
  if (variantUpdates.length) {
    await updateProductVariantsWorkflow(container).run({
      input: { product_variants: variantUpdates },
    });
  }
  await setStock(container, defaults, [p.productId!], stock);
  return {
    ...base,
    status: "updated",
    productId: p.productId,
    ...warningsOf(images.warnings),
  };
}

/**
 * Processa uma importação confirmada, em lotes, com retomada segura:
 * produtos já concluídos (product_results) são pulados se o processamento for repetido.
 * Não há rollback total: lotes concluídos permanecem e o relatório indica o que falhou.
 */
export async function processImportJob(
  container: MedusaContainer,
  jobId: string,
) {
  const service: ProductImportModuleService = container.resolve(
    PRODUCT_IMPORT_MODULE,
  );
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER);
  const locking = container.resolve(Modules.LOCKING);

  await locking.execute(
    LOCK_KEY,
    async () => {
      const job = await service.retrieveImportJob(jobId);
      if (!["queued", "processing", "failed"].includes(job.status)) {
        logger.info(`[importador] ${jobId} ignorada (status ${job.status})`);
        return;
      }
      const started = Date.now();
      const previous = (job.product_results as ProductResult[] | null) ?? [];
      const done = new Map(
        previous.filter((r) => r.status !== "failed").map((r) => [r.handle, r]),
      );
      const createdSkus = new Set(
        previous.filter((r) => r.status === "created").flatMap((r) => r.skus),
      );

      await service.updateImportJobs({
        id: jobId,
        status: "processing",
        started_at: job.started_at ?? new Date(),
        error: null,
      });

      try {
        const defaults = await storeDefaults(container);
        const { problems, plan } = await planImport(
          container,
          job.sheet as unknown as ParsedSheet,
          job.mapping as ColumnMapping,
          job.mode,
          createdSkus,
          (job.images as JobImages | null)?.files.map((f) => f.name),
        );
        const resolver = new ImageResolver(
          container,
          job.images as JobImages | null,
        );
        if (!plan)
          throw new MedusaError(
            MedusaError.Types.INVALID_DATA,
            problems.map((p) => p.message).join(" "),
          );

        const pending = plan.products.filter((p) => !done.has(p.handle));
        const results: ProductResult[] = [...done.values()];
        const counters = () => ({
          processed_products: results.length,
          created_products: results.filter((r) => r.status === "created")
            .length,
          updated_products: results.filter((r) => r.status === "updated")
            .length,
          failed_products: results.filter((r) => r.status === "failed").length,
          created_variants: results
            .filter((r) => r.status === "created")
            .reduce((n, r) => n + r.skus.length, 0),
        });

        await service.updateImportJobs({
          id: jobId,
          total_products: plan.products.length,
          row_results: plan.rows as unknown as Record<string, unknown>,
          summary: plan.summary as unknown as Record<string, unknown>,
        });

        for (let i = 0; i < pending.length; i += BATCH_SIZE) {
          const batch = pending.slice(i, i + BATCH_SIZE);
          const creates =
            job.mode === "stock" || job.mode === "price"
              ? []
              : batch.filter((p) => p.action === "create");
          let individually = batch;
          if (creates.length > 1) {
            try {
              results.push(
                ...(await createProductsBatch(
                  container,
                  defaults,
                  creates,
                  resolver,
                )),
              );
              individually = batch.filter((p) => p.action !== "create");
            } catch (e) {
              logger.warn(
                `[importador] lote falhou, refazendo produto a produto: ${e instanceof Error ? e.message : e}`,
              );
            }
          }
          for (const p of individually) {
            try {
              results.push(
                await applyProduct(container, defaults, job.mode, p, resolver),
              );
            } catch (e) {
              results.push({
                handle: p.handle,
                rows: p.rowNumbers,
                skus: p.variants.map((v) => v.sku),
                status: "failed",
                productId: p.productId,
                error: e instanceof Error ? e.message : String(e),
              });
            }
          }
          // Persiste progresso a cada lote (permite acompanhar e retomar)
          await service.updateImportJobs({
            id: jobId,
            product_results: results as unknown as Record<string, unknown>,
            ...counters(),
          });
        }

        const c = counters();
        // Falha de imagem não impede o produto, mas a importação fica marcada para revisão
        const hasErrors =
          c.failed_products > 0 ||
          plan.summary.invalid > 0 ||
          results.some((r) => r.warnings?.length);
        await service.updateImportJobs({
          id: jobId,
          status: hasErrors ? "completed_with_errors" : "completed",
          finished_at: new Date(),
          product_results: results as unknown as Record<string, unknown>,
          ...c,
        });
        logger.info(
          `[importador] ${jobId} concluída em ${Date.now() - started} ms: ${c.created_products} criados, ${c.updated_products} atualizados, ${c.failed_products} com falha`,
        );
      } catch (e) {
        const message = e instanceof Error ? e.message : String(e);
        logger.error(`[importador] ${jobId} falhou: ${message}`);
        await service.updateImportJobs({
          id: jobId,
          status: "failed",
          error: message,
          finished_at: new Date(),
        });
      }
    },
    { timeout: 60 },
  );
}
