import { IMAGE_LIMITS, matchZipFiles, parseImageCell, type ImageRef } from "./images"
import { FIELD_BY_KEY, MAX_OPTIONS } from "./fields"
import type { ColumnMapping } from "./mapping"
import { cellToString, normalizeHeader, parseNumber, parseStatus, slugify } from "./normalize"
import type { ParsedSheet } from "./parse"

export type ImportMode = "create" | "update" | "upsert" | "stock" | "price"

export const REQUIRED_FIELDS: Record<ImportMode, string[]> = {
  create: ["title", "sku", "price"],
  update: ["sku"],
  upsert: ["sku"],
  stock: ["sku", "stock"],
  price: ["sku", "price"],
}

export type ExistingVariant = { variantId: string; productId: string; productHandle: string }

export type PlanContext = {
  mode: ImportMode
  /** SKUs já cadastrados na loja. */
  existingSkus: Map<string, ExistingVariant>
  /** Handles de produtos já cadastrados → id. */
  existingHandles: Map<string, string>
  categories: { id: string; name: string; handle: string; path: string[] }[]
  collections: { id: string; title: string; handle: string }[]
  /** Nomes (chave) das imagens aceitas no ZIP desta importação; ausente = nenhum ZIP enviado. */
  zipFiles?: string[]
}

export type Issue = { column: string | null; message: string }

export type RowResult = {
  rowNumber: number
  status: "valid" | "warning" | "invalid"
  errors: Issue[]
  warnings: Issue[]
  sku?: string
  handle?: string
}

export type PlannedVariant = {
  rowNumber: number
  sku: string
  existing?: ExistingVariant
  title?: string
  barcode?: string
  options: Record<string, string>
  price?: number
  cost?: number
  stock?: number
  weight?: number
  length?: number
  width?: number
  height?: number
}

export type PlannedProduct = {
  action: "create" | "update"
  productId?: string
  handle: string
  rowNumbers: number[]
  title?: string
  subtitle?: string
  description?: string
  status?: "published" | "draft"
  categoryId?: string
  collectionId?: string
  seoTitle?: string
  seoDescription?: string
  options: { title: string; values: string[] }[]
  variants: PlannedVariant[]
  /** Imagens finais do produto, na ordem (a primeira é a principal). */
  images: ImageRef[]
}

export type ImportPlan = {
  mode: ImportMode
  rows: RowResult[]
  products: PlannedProduct[]
  /** Arquivos do ZIP que não foram associados a nenhum produto. */
  unmatchedImages: string[]
  summary: {
    rows: number
    valid: number
    warnings: number
    invalid: number
    productsToCreate: number
    productsToUpdate: number
    variants: number
    images: number
  }
}

const DEFAULT_OPTION = { title: "Padrão", value: "Único" }

type RowValues = Record<string, unknown>

function readRow(cells: Record<string, unknown>, mapping: ColumnMapping) {
  const values: RowValues = {}
  const columnOf: Record<string, string> = {}
  for (const [header, field] of Object.entries(mapping)) {
    if (!field) continue
    values[field] = cells[header]
    columnOf[field] = header
  }
  return { values, columnOf }
}

function findCategory(raw: string, ctx: PlanContext) {
  const parts = raw.split(/\s*[>/]\s*/).map(normalizeHeader).filter(Boolean)
  const byHandle = ctx.categories.find((c) => c.handle === slugify(raw))
  if (byHandle) return byHandle
  return ctx.categories.find((c) => {
    const path = c.path.map(normalizeHeader)
    return parts.length === 1 ? normalizeHeader(c.name) === parts[0] : path.join(">") === parts.join(">")
  })
}

/**
 * Valida as linhas e monta o plano de importação.
 * NÃO grava nada: o plano é exibido ao lojista e só é aplicado após confirmação.
 */
export function buildImportPlan(sheet: ParsedSheet, mapping: ColumnMapping, ctx: PlanContext): ImportPlan {
  const rows: RowResult[] = []
  const skuFirstRow = new Map<string, number>()
  const groups = new Map<string, { product: PlannedProduct; results: RowResult[] }>()
  const productLevelOnly = ctx.mode === "stock" || ctx.mode === "price"

  for (const { rowNumber, cells } of sheet.rows) {
    const { values, columnOf } = readRow(cells, mapping)
    const result: RowResult = { rowNumber, status: "valid", errors: [], warnings: [] }
    const err = (field: string | null, message: string) =>
      result.errors.push({ column: field ? columnOf[field] ?? FIELD_BY_KEY.get(field)?.label ?? field : null, message })
    const warn = (field: string | null, message: string) =>
      result.warnings.push({ column: field ? columnOf[field] ?? FIELD_BY_KEY.get(field)?.label ?? field : null, message })

    const str = (field: string) => {
      const s = cellToString(values[field])
      const max = FIELD_BY_KEY.get(field)?.maxLength
      if (max && s.length > max) {
        err(field, `texto com ${s.length} caracteres (máximo ${max})`)
      }
      return s
    }
    const num = (field: string, opts: { integer?: boolean; min?: number } = {}) => {
      const raw = values[field]
      if (cellToString(raw) === "") return undefined
      const parsed = parseNumber(raw)
      if ("error" in parsed) {
        err(field, `valor inválido: ${parsed.error}`)
        return undefined
      }
      if (parsed.ambiguous) warn(field, `"${cellToString(raw)}" interpretado como ${parsed.value}`)
      if (opts.integer && !Number.isInteger(parsed.value)) {
        err(field, `deve ser um número inteiro (recebido ${parsed.value})`)
        return undefined
      }
      if (opts.min !== undefined && parsed.value < opts.min) {
        err(field, `não pode ser menor que ${opts.min}`)
        return undefined
      }
      return parsed.value
    }

    // --- Variante (SKU) ---
    const sku = str("sku")
    result.sku = sku || undefined
    if (!sku) {
      err("sku", "SKU não informado")
    } else if (!/^[\p{L}\p{N}._\-/]+$/u.test(sku)) {
      err("sku", "SKU contém caracteres não permitidos (use letras, números, ponto, hífen, barra ou sublinhado)")
    } else if (skuFirstRow.has(sku)) {
      err("sku", `SKU duplicado no arquivo (já usado na linha ${skuFirstRow.get(sku)})`)
    } else {
      skuFirstRow.set(sku, rowNumber)
    }
    const existing = sku ? ctx.existingSkus.get(sku) : undefined

    if (ctx.mode === "create" && existing) err("sku", "SKU já cadastrado na loja (use o modo de atualização)")
    if (["update", "stock", "price"].includes(ctx.mode) && sku && !existing) {
      err("sku", "SKU não encontrado na loja")
    }

    const price = num("price", { min: 0 })
    const cost = num("cost", { min: 0 })
    const stock = num("stock", { integer: true, min: 0 })
    if (price !== undefined && Math.round(price * 100) !== price * 100) {
      warn("price", `preço com mais de 2 casas decimais será arredondado para ${price.toFixed(2)}`)
    }

    const isNew = !existing
    // "não informado" só quando a célula está vazia (valor inválido já gerou erro próprio)
    const blank = (field: string) => cellToString(values[field]) === ""
    if (ctx.mode === "price" && blank("price")) err("price", "preço não informado")
    if (ctx.mode === "stock" && blank("stock")) err("stock", "estoque não informado")
    if (!productLevelOnly && isNew) {
      if (blank("price")) err("price", "preço não informado")
      if (blank("stock")) warn("stock", "estoque não informado: será 0")
    }

    if (productLevelOnly) {
      rows.push(finalize(result))
      if (!result.errors.length && existing) {
        const key = `id:${existing.productId}`
        const g = groups.get(key) ?? {
          product: {
            action: "update" as const,
            productId: existing.productId,
            handle: existing.productHandle,
            rowNumbers: [],
            options: [],
            variants: [],
            images: [],
          },
          results: [],
        }
        g.product.rowNumbers.push(rowNumber)
        g.product.variants.push({ rowNumber, sku, existing, options: {}, price, stock })
        g.results.push(result)
        groups.set(key, g)
      }
      continue
    }

    // --- Produto ---
    const title = str("title")
    const rawHandle = str("handle")
    const handle = existing?.productHandle ?? (rawHandle ? slugify(rawHandle) : title ? slugify(title) : "")
    result.handle = handle || undefined
    if (isNew && !title && !rawHandle) err("title", "nome do produto não informado")
    if (!handle) err("handle", "não foi possível determinar o produto (informe título ou handle)")
    if (rawHandle && slugify(rawHandle) !== rawHandle.toLowerCase()) {
      warn("handle", `handle ajustado para "${slugify(rawHandle)}"`)
    }

    let status: "published" | "draft" | undefined
    if (cellToString(values.status)) {
      const s = parseStatus(values.status)
      if (typeof s === "object") err("status", s.error)
      else status = s
    }

    let categoryId: string | undefined
    const rawCat = str("category")
    if (rawCat) {
      const cat = findCategory(rawCat, ctx)
      if (!cat) err("category", `categoria "${rawCat}" não existe na loja`)
      else categoryId = cat.id
    } else if (isNew) {
      warn("category", "produto sem categoria")
    }

    let collectionId: string | undefined
    const rawCol = str("collection")
    if (rawCol) {
      const col = ctx.collections.find(
        (c) => normalizeHeader(c.title) === normalizeHeader(rawCol) || c.handle === slugify(rawCol)
      )
      if (!col) err("collection", `coleção "${rawCol}" não existe na loja`)
      else collectionId = col.id
    }

    const description = str("description")
    if (isNew && !description) warn("description", "produto sem descrição")

    // Opções da variante
    const options: Record<string, string> = {}
    for (let n = 1; n <= MAX_OPTIONS; n++) {
      const name = str(`option${n}_name`)
      const value = str(`option${n}_value`)
      if (name && !value) err(`option${n}_value`, `valor da opção "${name}" não informado`)
      if (!name && value) err(`option${n}_name`, `nome da opção ${n} não informado`)
      if (name && value) {
        if (options[name] !== undefined) err(`option${n}_name`, `opção "${name}" repetida`)
        options[name] = value
      }
    }

    const variant: PlannedVariant = {
      rowNumber,
      sku,
      existing,
      title: str("variant_title") || undefined,
      barcode: str("barcode") || undefined,
      options,
      price,
      cost,
      stock,
      weight: num("weight", { min: 0 }),
      length: num("length", { min: 0 }),
      width: num("width", { min: 0 }),
      height: num("height", { min: 0 }),
    }

    // Imagens (URLs ou nomes de arquivo do ZIP)
    const imageCell = cellToString(values.images)
    const parsedImages = imageCell ? parseImageCell(imageCell) : { refs: [], errors: [] }
    parsedImages.errors.forEach((e) => err("images", e))

    rows.push(result)
    if (!handle) continue

    const key = existing ? `id:${existing.productId}` : `handle:${handle}`
    let g = groups.get(key)
    if (!g) {
      const productId = existing?.productId ?? ctx.existingHandles.get(handle)
      if (!existing && productId && ctx.mode === "create") {
        err("handle", `já existe um produto com o handle "${handle}"`)
      }
      g = {
        product: {
          action: productId ? "update" : "create",
          productId,
          handle,
          rowNumbers: [],
          title: title || undefined,
          subtitle: str("subtitle") || undefined,
          description: description || undefined,
          status,
          categoryId,
          collectionId,
          seoTitle: str("seo_title") || undefined,
          seoDescription: str("seo_description") || undefined,
          options: [],
          variants: [],
          images: [],
        },
        results: [],
      }
      groups.set(key, g)
    } else if (title && g.product.title && title !== g.product.title) {
      warn("title", `título diferente das outras linhas do mesmo produto; será usado "${g.product.title}"`)
    }
    g.product.rowNumbers.push(rowNumber)
    g.product.variants.push(variant)
    g.results.push(result)
    for (const ref of parsedImages.refs) {
      const id = ref.kind === "url" ? ref.url : ref.name
      if (!g.product.images.some((x) => (x.kind === "url" ? x.url : x.name) === id)) g.product.images.push(ref)
    }
  }

  // --- Imagens do ZIP: associação automática por SKU/handle ---
  const zipSet = new Set(ctx.zipFiles ?? [])
  const zipMatch = matchZipFiles(
    ctx.zipFiles ?? [],
    new Map(
      productLevelOnly
        ? []
        : [...groups.values()].map(({ product }) => [product.handle, [product.handle, ...product.variants.map((v) => v.sku)]])
    )
  )
  const usedZip = new Set<string>()

  // --- Consistência por produto ---
  const products: PlannedProduct[] = []
  for (const { product, results } of groups.values()) {
    if (!productLevelOnly) {
      const first = results[0]
      const imgWarn = (message: string) => first.warnings.push({ column: "Imagens", message })
      for (const ref of product.images) {
        if (ref.kind !== "file") continue
        if (!ctx.zipFiles) imgWarn(`imagem "${ref.name}" é um arquivo: envie o ZIP com as imagens`)
        else if (!zipSet.has(ref.name)) imgWarn(`imagem "${ref.name}" não está no ZIP`)
        else usedZip.add(ref.name)
      }
      product.images = product.images.filter((r) => r.kind === "url" || zipSet.has(r.name))
      for (const m of zipMatch.byProduct.get(product.handle) ?? []) {
        usedZip.add(m.name)
        if (!product.images.some((r) => r.kind === "file" && r.name === m.name)) product.images.push({ kind: "file", name: m.name })
      }
      if (product.images.length > IMAGE_LIMITS.maxPerProduct) {
        imgWarn(`${product.images.length} imagens; só as ${IMAGE_LIMITS.maxPerProduct} primeiras serão usadas`)
        product.images = product.images.slice(0, IMAGE_LIMITS.maxPerProduct)
      }
      const names = product.variants.map((v) => Object.keys(v.options).sort().join("|"))
      const allSame = names.every((n) => n === names[0])
      if (!allSame) {
        results.forEach((r) =>
          r.errors.push({ column: null, message: "as variantes deste produto não usam as mesmas opções" })
        )
      }
      if (product.variants.length > 1 && names[0] === "") {
        results.forEach((r) =>
          r.errors.push({ column: null, message: "produto com várias linhas precisa de opções (ex.: Tamanho, Cor)" })
        )
      }
      const combos = new Map<string, number>()
      for (const v of product.variants) {
        const combo = JSON.stringify(Object.entries(v.options).sort())
        const prev = combos.get(combo)
        if (prev !== undefined && names[0] !== "") {
          results
            .find((r) => r.rowNumber === v.rowNumber)
            ?.errors.push({ column: null, message: `combinação de opções repetida (linha ${prev})` })
        }
        combos.set(combo, v.rowNumber)
      }
      // Monta opções do produto
      if (names[0] === "") {
        product.options = [{ title: DEFAULT_OPTION.title, values: [DEFAULT_OPTION.value] }]
        product.variants.forEach((v) => (v.options = { [DEFAULT_OPTION.title]: DEFAULT_OPTION.value }))
      } else {
        const titles = Object.keys(product.variants[0].options)
        product.options = titles.map((t) => ({
          title: t,
          values: [...new Set(product.variants.map((v) => v.options[t]))],
        }))
      }
    }

    // Regra: uma linha inválida invalida o produto inteiro (evita produto pela metade)
    const bad = results.filter((r) => r.errors.length)
    if (bad.length) {
      const list = bad.map((r) => r.rowNumber).join(", ")
      results
        .filter((r) => !r.errors.length)
        .forEach((r) =>
          r.errors.push({ column: null, message: `produto não será importado: há erros na(s) linha(s) ${list}` })
        )
      continue
    }
    products.push(product)
  }

  rows.forEach(finalize)
  const unmatchedImages = (ctx.zipFiles ?? []).filter((n) => !usedZip.has(n))
  const valid = rows.filter((r) => r.status === "valid").length
  const warnings = rows.filter((r) => r.status === "warning").length
  return {
    mode: ctx.mode,
    rows,
    products,
    unmatchedImages,
    summary: {
      rows: rows.length,
      valid,
      warnings,
      invalid: rows.length - valid - warnings,
      productsToCreate: products.filter((p) => p.action === "create").length,
      productsToUpdate: products.filter((p) => p.action === "update").length,
      variants: products.reduce((n, p) => n + p.variants.length, 0),
      images: products.reduce((n, p) => n + p.images.length, 0),
    },
  }
}

function finalize(r: RowResult): RowResult {
  r.status = r.errors.length ? "invalid" : r.warnings.length ? "warning" : "valid"
  return r
}
