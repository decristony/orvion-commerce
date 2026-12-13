import { readFileSync } from "node:fs"
import path from "node:path"
import type { ExecArgs } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"
import {
  createApiKeysWorkflow,
  createRegionsWorkflow,
  createShippingProfilesWorkflow,
  createShippingOptionsWorkflow,
  createStockLocationsWorkflow,
  createTaxRegionsWorkflow,
  linkSalesChannelsToApiKeyWorkflow,
  linkSalesChannelsToStockLocationWorkflow,
  updateStoresWorkflow,
} from "@medusajs/medusa/core-flows"
import { z } from "@medusajs/framework/zod"

/**
 * Configuração inicial da loja para o Brasil. IDEMPOTENTE: pode ser executado
 * várias vezes; só cria o que falta e nunca cria produtos.
 *
 *   npm run setup:store -w apps/backend
 *   STORE_CONFIG=../../clients/<cliente>/store.config.json npm run setup:store -w apps/backend
 */

const configSchema = z.object({
  store: z.object({
    name: z.string().min(1),
    currencies: z.array(z.string().length(3)).min(1),
    defaultCurrency: z.string().length(3),
  }),
  region: z.object({
    name: z.string().min(1),
    countries: z.array(z.string().length(2)).min(1),
    automaticTaxes: z.boolean().default(true),
  }),
  stockLocation: z.object({
    name: z.string().min(1),
    address: z.object({
      address_1: z.string(),
      city: z.string(),
      province: z.string().optional(),
      postal_code: z.string().optional(),
      country_code: z.string().length(2),
    }),
  }),
  testShipping: z.object({
    enabled: z.boolean(),
    name: z.string().min(1),
    amount: z.number().min(0),
  }),
})

export type StoreSetupConfig = z.infer<typeof configSchema>

// Provider de pagamento do sistema (sem cobrança real). Os gateways reais entram na Fase 6.
const SYSTEM_PAYMENT_PROVIDER = "pp_system_default"
const MANUAL_FULFILLMENT_PROVIDER = "manual_manual"

export function loadStoreConfig(file?: string): StoreSetupConfig {
  const configPath = path.resolve(
    process.cwd(),
    file || process.env.STORE_CONFIG || "../../clients/_template/store.config.json"
  )
  const raw = JSON.parse(readFileSync(configPath, "utf8"))
  const parsed = configSchema.safeParse(raw)
  if (!parsed.success) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, 
      `Configuração inválida em ${configPath}:\n` +
        parsed.error.issues.map((i) => `- ${i.path.join(".")}: ${i.message}`).join("\n")
    )
  }
  const cfg = parsed.data
  if (!cfg.store.currencies.includes(cfg.store.defaultCurrency)) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "store.defaultCurrency precisa estar em store.currencies")
  }
  return cfg
}

const ids = (list?: ({ id: string } | null | undefined)[] | null) => (list ?? []).flatMap((x) => (x?.id ? [x.id] : []))

export async function setupStore(container: ExecArgs["container"], cfg: StoreSetupConfig) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const fulfillment = container.resolve(Modules.FULFILLMENT)
  const link = container.resolve(ContainerRegistrationKeys.LINK)

  // 1. Loja e canal de venda padrão (criados pelo Medusa na inicialização)
  const {
    data: [store],
  } = await query.graph({
    entity: "store",
    fields: ["id", "default_sales_channel_id"],
  })
  if (!store?.default_sales_channel_id) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Loja ou canal de venda padrão não encontrados. Rode `medusa db:migrate` e inicie o backend uma vez.")
  }
  const salesChannelId = store.default_sales_channel_id

  // 2. Região
  const { data: regions } = await query.graph({
    entity: "region",
    fields: ["id", "name"],
    filters: { name: cfg.region.name },
  })
  let regionId = regions[0]?.id
  if (!regionId) {
    const { result } = await createRegionsWorkflow(container).run({
      input: {
        regions: [
          {
            name: cfg.region.name,
            currency_code: cfg.store.defaultCurrency,
            countries: cfg.region.countries,
            automatic_taxes: cfg.region.automaticTaxes,
            payment_providers: [SYSTEM_PAYMENT_PROVIDER],
          },
        ],
      },
    })
    regionId = result[0].id
    logger.info(`Região "${cfg.region.name}" criada`)
  }

  // 3. Regiões fiscais
  const { data: taxRegions } = await query.graph({
    entity: "tax_region",
    fields: ["id", "country_code"],
    filters: { country_code: cfg.region.countries },
  })
  const missingTax = cfg.region.countries.filter(
    (c) => !taxRegions.some((t: { country_code: string }) => t.country_code === c)
  )
  if (missingTax.length) {
    await createTaxRegionsWorkflow(container).run({
      input: missingTax.map((country_code) => ({ country_code, provider_id: "tp_system" })),
    })
    logger.info(`Regiões fiscais criadas: ${missingTax.join(", ")}`)
  }

  // 4. Local de estoque
  const { data: locations } = await query.graph({
    entity: "stock_location",
    fields: ["id", "name", "sales_channels.id", "fulfillment_providers.id"],
    filters: { name: cfg.stockLocation.name },
  })
  let locationId: string | undefined = locations[0]?.id
  let locationChannelIds = ids(locations[0]?.sales_channels)
  let locationProviderIds = ids(locations[0]?.fulfillment_providers)
  if (!locationId) {
    const { result } = await createStockLocationsWorkflow(container).run({
      input: { locations: [{ name: cfg.stockLocation.name, address: cfg.stockLocation.address }] },
    })
    locationId = result[0].id
    locationChannelIds = []
    locationProviderIds = []
    logger.info(`Local de estoque "${cfg.stockLocation.name}" criado`)
  }

  if (!locationChannelIds.includes(salesChannelId)) {
    await linkSalesChannelsToStockLocationWorkflow(container).run({
      input: { id: locationId, add: [salesChannelId] },
    })
    logger.info("Canal de venda ligado ao local de estoque")
  }

  if (!locationProviderIds.includes(MANUAL_FULFILLMENT_PROVIDER)) {
    await link.create({
      [Modules.STOCK_LOCATION]: { stock_location_id: locationId },
      [Modules.FULFILLMENT]: { fulfillment_provider_id: MANUAL_FULFILLMENT_PROVIDER },
    })
  }

  // 5. Dados padrão da loja
  await updateStoresWorkflow(container).run({
    input: {
      selector: { id: store.id },
      update: {
        name: cfg.store.name,
        supported_currencies: cfg.store.currencies.map((currency_code) => ({
          currency_code,
          is_default: currency_code === cfg.store.defaultCurrency,
        })),
        default_region_id: regionId,
        default_location_id: locationId,
      },
    },
  })

  // 6. Chave publicável ligada ao canal (usada pelo storefront)
  const { data: keys } = await query.graph({
    entity: "api_key",
    fields: ["id", "token", "revoked_at", "sales_channels.id"],
    filters: { type: "publishable" },
  })
  const active = keys.find((k) => !k.revoked_at)
  let keyId = active?.id
  let keyToken = active?.token
  let keyChannelIds = ids(active?.sales_channels)
  if (!keyId) {
    const { result } = await createApiKeysWorkflow(container).run({
      input: { api_keys: [{ title: "Storefront", type: "publishable", created_by: "" }] },
    })
    keyId = result[0].id
    keyToken = result[0].token
    keyChannelIds = []
  }
  if (!keyChannelIds.includes(salesChannelId)) {
    await linkSalesChannelsToApiKeyWorkflow(container).run({
      input: { id: keyId, add: [salesChannelId] },
    })
  }

  // 7. Perfil de envio padrão — todo produto precisa de um para ser vendido
  const {
    data: [existingProfile],
  } = await query.graph({
    entity: "shipping_profile",
    fields: ["id"],
    filters: { type: "default" },
  })
  let profileId: string = existingProfile?.id
  if (!profileId) {
    // Normalmente criado por um script de migração do Medusa; em bancos novos pode faltar.
    const { result } = await createShippingProfilesWorkflow(container).run({
      input: { data: [{ name: "Default Shipping Profile", type: "default" }] },
    })
    profileId = result[0].id
  }

  // 8. Frete manual de teste (opcional)
  let shippingOptionId: string | undefined
  if (cfg.testShipping.enabled) {
    const setName = `${cfg.stockLocation.name} — entrega`
    let [fset] = await fulfillment.listFulfillmentSets(
      { name: setName },
      { relations: ["service_zones"] }
    )
    if (!fset) {
      fset = await fulfillment.createFulfillmentSets({
        name: setName,
        type: "shipping",
        service_zones: [
          {
            name: cfg.region.name,
            geo_zones: cfg.region.countries.map((country_code) => ({
              country_code,
              type: "country" as const,
            })),
          },
        ],
      })
      await link.create({
        [Modules.STOCK_LOCATION]: { stock_location_id: locationId },
        [Modules.FULFILLMENT]: { fulfillment_set_id: fset.id },
      })
    }

    const [existing] = await fulfillment.listShippingOptions({ name: cfg.testShipping.name })
    shippingOptionId = existing?.id
    if (!existing) {
      const { result } = await createShippingOptionsWorkflow(container).run({
        input: [
          {
            name: cfg.testShipping.name,
            price_type: "flat",
            provider_id: MANUAL_FULFILLMENT_PROVIDER,
            service_zone_id: fset.service_zones[0].id,
            shipping_profile_id: profileId,
            type: { label: "Teste", description: "Somente para testes", code: "teste" },
            prices: [
              { currency_code: cfg.store.defaultCurrency, amount: cfg.testShipping.amount },
              { region_id: regionId, amount: cfg.testShipping.amount },
            ],
            rules: [
              { attribute: "enabled_in_store", value: "true", operator: "eq" },
              { attribute: "is_return", value: "false", operator: "eq" },
            ],
          },
        ],
      })
      shippingOptionId = result[0].id
      logger.info(`Opção de frete de teste "${cfg.testShipping.name}" criada`)
    }
  } else {
    const [existing] = await fulfillment.listShippingOptions({ name: cfg.testShipping.name })
    if (existing) {
      logger.warn(`testShipping está desativado, mas a opção "${existing.name}" existe. Remova-a pelo painel antes da produção.`)
    }
  }

  logger.info("Configuração da loja concluída.")
  return {
    storeId: store.id,
    salesChannelId,
    regionId,
    stockLocationId: locationId,
    shippingProfileId: profileId,
    publishableKey: keyToken as string,
    shippingOptionId,
  }
}

export default async function setupStoreScript({ container }: ExecArgs) {
  const result = await setupStore(container, loadStoreConfig())
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  logger.info(`Região: ${result.regionId} | Estoque: ${result.stockLocationId}`)
  logger.info(`Chave publicável do storefront: ${result.publishableKey}`)
}
