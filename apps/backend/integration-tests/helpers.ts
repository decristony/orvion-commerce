import type { MedusaContainer } from "@medusajs/framework/types"
import { createUserAccountWorkflow } from "@medusajs/medusa/core-flows"
import type { AxiosInstance } from "axios"
import path from "node:path"
import { loadStoreConfig, setupStore } from "../src/scripts/setup-store"

/** Configura a loja BR (mesmo script usado em produção) e devolve os IDs. */
export async function bootstrapStore(container: MedusaContainer) {
  const cfg = loadStoreConfig(path.resolve(__dirname, "../../../clients/_template/store.config.json"))
  return setupStore(container, cfg)
}

function decodeJwt(token: string): Record<string, string> {
  return JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString("utf8"))
}

/** Cria um administrador pelo fluxo real de autenticação e devolve os headers. */
export async function createAdmin(api: AxiosInstance, container: MedusaContainer, email = "admin@teste.local") {
  const password = "senha-de-teste-123"
  const reg = await api.post("/auth/user/emailpass/register", { email, password })
  const { auth_identity_id } = decodeJwt(reg.data.token)
  await createUserAccountWorkflow(container).run({
    input: { authIdentityId: auth_identity_id, userData: { email } },
  })
  const login = await api.post("/auth/user/emailpass", { email, password })
  return { headers: { authorization: `Bearer ${login.data.token}` } }
}

/** Cadastra um cliente pela Store API (fluxo real) e devolve headers autenticados. */
export async function createCustomer(api: AxiosInstance, publishableKey: string, email: string) {
  const password = "senha-cliente-123"
  const pk = { "x-publishable-api-key": publishableKey }
  const reg = await api.post("/auth/customer/emailpass/register", { email, password })
  await api.post(
    "/store/customers",
    { email, first_name: "Cliente", last_name: "Teste" },
    { headers: { ...pk, authorization: `Bearer ${reg.data.token}` } }
  )
  const login = await api.post("/auth/customer/emailpass", { email, password })
  return { headers: { ...pk, authorization: `Bearer ${login.data.token}` } }
}

/** Cria um produto com variantes Tamanho × Cor, preço em BRL e estoque no local informado. */
export async function createVariantProduct(
  api: AxiosInstance,
  admin: { headers: Record<string, string> },
  opts: {
    salesChannelId: string
    stockLocationId: string
    shippingProfileId: string
    skuPrefix: string
    stock: number
    price: number
    categoryIds?: string[]
    collectionId?: string
  }
) {
  const sizes = ["P", "M", "G"]
  const colors = ["Preta", "Branca"]
  const variants = colors.flatMap((cor) =>
    sizes.map((tam) => ({
      title: `${tam} / ${cor}`,
      sku: `${opts.skuPrefix}-${tam}-${cor.toUpperCase()}`,
      options: { Tamanho: tam, Cor: cor },
      manage_inventory: true,
      prices: [{ currency_code: "brl", amount: opts.price }],
    }))
  )
  const res = await api.post(
    "/admin/products",
    {
      title: `Camiseta ${opts.skuPrefix}`,
      handle: `camiseta-${opts.skuPrefix.toLowerCase()}`,
      status: "published",
      options: [
        { title: "Tamanho", values: sizes },
        { title: "Cor", values: colors },
      ],
      variants,
      sales_channels: [{ id: opts.salesChannelId }],
      shipping_profile_id: opts.shippingProfileId,
      categories: opts.categoryIds?.map((id) => ({ id })),
      collection_id: opts.collectionId,
    },
    admin
  )
  const product = res.data.product

  // Nível de estoque por variante no local de estoque
  const { data } = await api.get(
    `/admin/products/${product.id}/variants?fields=id,sku,inventory_items.inventory_item_id&limit=50`,
    admin
  )
  for (const v of data.variants) {
    const inventoryItemId = v.inventory_items[0].inventory_item_id
    await api.post(
      `/admin/inventory-items/${inventoryItemId}/location-levels`,
      { location_id: opts.stockLocationId, stocked_quantity: opts.stock },
      admin
    )
  }
  return { product, variants: data.variants as { id: string; sku: string; inventory_items: { inventory_item_id: string }[] }[] }
}

export const TEST_ADDRESS = {
  first_name: "Cliente",
  last_name: "Teste",
  address_1: "Rua das Flores, 10",
  city: "São Paulo",
  province: "SP",
  postal_code: "01001-000",
  country_code: "br",
  phone: "11999999999",
}

/** Faz um pedido real pela Store API (carrinho → frete → pagamento de sistema → finalizar). */
export async function placeOrder(
  api: AxiosInstance,
  ctx: { regionId: string; shippingOptionId?: string },
  headers: { headers: Record<string, string> },
  items: { variant_id: string; quantity: number }[],
  email = "comprador@teste.local"
) {
  const { data } = await api.post("/store/carts", { region_id: ctx.regionId }, headers)
  const cartId = data.cart.id as string
  for (const item of items) await api.post(`/store/carts/${cartId}/line-items`, item, headers)
  await api.post(`/store/carts/${cartId}`, { email, shipping_address: TEST_ADDRESS, billing_address: TEST_ADDRESS }, headers)
  if (!ctx.shippingOptionId) throw new Error("loja de teste sem opção de frete")
  await api.post(`/store/carts/${cartId}/shipping-methods`, { option_id: ctx.shippingOptionId }, headers)
  const pc = await api.post("/store/payment-collections", { cart_id: cartId }, headers)
  await api.post(
    `/store/payment-collections/${pc.data.payment_collection.id}/payment-sessions`,
    { provider_id: "pp_system_default" },
    headers
  )
  const done = await api.post(`/store/carts/${cartId}/complete`, {}, headers)
  return done.data.order as { id: string; display_id: number; total: number }
}
