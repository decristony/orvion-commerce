import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import type { AxiosResponse } from "axios"
import { bootstrapStore, createAdmin, createCustomer, createVariantProduct } from "../helpers"

jest.setTimeout(180 * 1000)

type Headers = { headers: Record<string, string> }
type HttpError = { response: { status: number; data: { message?: string } } }
const fail = (e: HttpError) => e.response

const address = {
  first_name: "Cliente",
  last_name: "Teste",
  address_1: "Rua das Flores, 10",
  city: "São Paulo",
  province: "SP",
  postal_code: "01001-000",
  country_code: "br",
  phone: "11999999999",
}

medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    let ctx: Awaited<ReturnType<typeof bootstrapStore>>
    let admin: Headers
    let pk: Headers
    let variantId: string
    let inventoryItemId: string

    beforeAll(async () => {
      ctx = await bootstrapStore(getContainer())
      admin = await createAdmin(api, getContainer())
      pk = { headers: { "x-publishable-api-key": ctx.publishableKey } }
      const { variants } = await createVariantProduct(api, admin, {
        salesChannelId: ctx.salesChannelId,
        stockLocationId: ctx.stockLocationId,
          shippingProfileId: ctx.shippingProfileId,
        skuPrefix: "PED",
        stock: 5,
        price: 59.9,
      })
      variantId = variants[0].id
      inventoryItemId = variants[0].inventory_items[0].inventory_item_id
    })

    async function newCart(headers: Headers = pk) {
      const { data } = await api.post("/store/carts", { region_id: ctx.regionId }, headers)
      return data.cart.id as string
    }

    async function step(name: string, fn: () => Promise<AxiosResponse>): Promise<AxiosResponse> {
      try {
        return await fn()
      } catch (e) {
        const r = (e as HttpError).response
        throw new Error(`checkout/${name}: HTTP ${r?.status} ${JSON.stringify(r?.data)}`)
      }
    }

    async function checkout(cartId: string, headers: Headers, email: string) {
      await step("endereço", () => api.post(
        `/store/carts/${cartId}`,
        { email, shipping_address: address, billing_address: address },
        headers
      ))
      await step("frete", () => api.post(`/store/carts/${cartId}/shipping-methods`, { option_id: ctx.shippingOptionId }, headers))
      const pc = await step("cobrança", () => api.post("/store/payment-collections", { cart_id: cartId }, headers))
      await step("sessão de pagamento", () => api.post(
        `/store/payment-collections/${pc.data.payment_collection.id}/payment-sessions`,
        { provider_id: "pp_system_default" },
        headers
      ))
      return step("finalizar", () => api.post(`/store/carts/${cartId}/complete`, {}, headers))
    }

    describe("Clientes", () => {
      it("cadastro, login, dados pessoais e endereços", async () => {
        const c = await createCustomer(api, ctx.publishableKey, "ana@teste.local")
        const me = await api.get("/store/customers/me", c)
        expect(me.data.customer.email).toBe("ana@teste.local")

        await api.post("/store/customers/me", { first_name: "Ana", phone: "11988887777" }, c)
        await api.post("/store/customers/me/addresses", { ...address, address_name: "Casa" }, c)
        const list = await api.get("/store/customers/me/addresses", c)
        expect(list.data.addresses).toHaveLength(1)
        expect(list.data.addresses[0]).toMatchObject({ city: "São Paulo", country_code: "br" })
      })

      it("rejeita login com senha errada e e-mail duplicado", async () => {
        await createCustomer(api, ctx.publishableKey, "dup@teste.local")
        const bad = await api
          .post("/auth/customer/emailpass", { email: "dup@teste.local", password: "errada" })
          .catch(fail)
        expect(bad.status).toBe(401)
        const again = await api
          .post("/auth/customer/emailpass/register", { email: "dup@teste.local", password: "outra-senha-1" })
          .catch(fail)
        expect(again.status).toBeGreaterThanOrEqual(400)
      })

      it("rotas do cliente exigem autenticação", async () => {
        const res = await api.get("/store/customers/me", pk).catch(fail)
        expect(res.status).toBe(401)
      })
    })

    describe("Carrinho", () => {
      it("adiciona, altera quantidade e remove itens; preço e totais vêm do backend", async () => {
        const cartId = await newCart()
        const add = await api.post(
          `/store/carts/${cartId}/line-items`,
          { variant_id: variantId, quantity: 2 },
          pk
        )
        const item = add.data.cart.items[0]
        expect(item.unit_price).toBe(59.9)
        expect(add.data.cart.subtotal).toBeCloseTo(119.8, 2)

        const upd = await api.post(`/store/carts/${cartId}/line-items/${item.id}`, { quantity: 3 }, pk)
        expect(upd.data.cart.items[0].quantity).toBe(3)
        expect(upd.data.cart.subtotal).toBeCloseTo(179.7, 2)

        const del = await api.delete(`/store/carts/${cartId}/line-items/${item.id}`, pk)
        expect(del.data.parent.items).toHaveLength(0)
      })

      it("não aceita preço enviado pelo cliente", async () => {
        const cartId = await newCart()
        const res = await api
          .post(`/store/carts/${cartId}/line-items`, { variant_id: variantId, quantity: 1, unit_price: 0.01 }, pk)
          .catch(fail)
        if (res.status === 200) {
          // Campo ignorado: o preço continua sendo o do backend
          expect((res as { data: { cart: { items: { unit_price: number }[] } } }).data.cart.items[0].unit_price).toBe(59.9)
        } else {
          // Campo rejeitado pela validação
          expect(res.status).toBe(400)
        }
      })

      it("bloqueia quantidade acima do estoque disponível", async () => {
        const cartId = await newCart()
        const res = await api
          .post(`/store/carts/${cartId}/line-items`, { variant_id: variantId, quantity: 6 }, pk)
          .catch(fail)
        expect(res.status).toBe(400)
      })

      it("exige chave publicável", async () => {
        const res = await api.post("/store/carts", { region_id: ctx.regionId }).catch(fail)
        expect(res.status).toBe(400)
      })
    })

    describe("Pedidos", () => {
      it("conclui pedido, reserva estoque e o pedido fica só no histórico do dono", async () => {
        const ana = await createCustomer(api, ctx.publishableKey, "dona@teste.local")
        const bia = await createCustomer(api, ctx.publishableKey, "outra@teste.local")

        const cartId = await newCart(ana)
        await api.post(`/store/carts/${cartId}/line-items`, { variant_id: variantId, quantity: 2 }, ana)
        const done = await checkout(cartId, ana, "dona@teste.local")
        expect(done.data.type).toBe("order")
        const order = done.data.order
        expect(order.currency_code).toBe("brl")
        expect(order.items[0].quantity).toBe(2)

        // Estoque reservado no local correto
        const levels = await api.get(`/admin/inventory-items/${inventoryItemId}/location-levels`, admin)
        expect(levels.data.inventory_levels[0]).toMatchObject({ stocked_quantity: 5, reserved_quantity: 2 })

        // Histórico do dono
        const mine = await api.get("/store/orders", ana)
        expect(mine.data.orders.map((o: { id: string }) => o.id)).toContain(order.id)

        // Outro cliente não vê o pedido na lista
        const theirs = await api.get("/store/orders", bia)
        expect(theirs.data.orders.map((o: { id: string }) => o.id)).not.toContain(order.id)

        // Admin vê o pedido e o status
        const adm = await api.get(`/admin/orders/${order.id}?fields=id,email,status`, admin)
        expect(adm.data.order).toMatchObject({ id: order.id, email: "dona@teste.local" })
      })

      it("GET /store/orders/:id: só o dono acessa pedido de cliente com conta (IDOR)", async () => {
        const ana = await createCustomer(api, ctx.publishableKey, "ana2@teste.local")
        const bia = await createCustomer(api, ctx.publishableKey, "bia2@teste.local")
        const cartId = await newCart(ana)
        await api.post(`/store/carts/${cartId}/line-items`, { variant_id: variantId, quantity: 1 }, ana)
        const { data } = await checkout(cartId, ana, "ana2@teste.local")
        const url = `/store/orders/${data.order.id}`

        expect((await api.get(url, ana)).status).toBe(200)
        expect((await api.get(url, bia).catch(fail)).status).toBe(404)
        expect((await api.get(url, pk).catch(fail)).status).toBe(404)
      })

      it("GET /store/orders/:id: pedido de visitante segue acessível pelo ID (confirmação)", async () => {
        const cartId = await newCart()
        await api.post(`/store/carts/${cartId}/line-items`, { variant_id: variantId, quantity: 1 }, pk)
        const { data } = await checkout(cartId, pk, "convidado@teste.local")
        const bia = await createCustomer(api, ctx.publishableKey, "bia3@teste.local")

        expect((await api.get(`/store/orders/${data.order.id}`, pk)).status).toBe(200)
        // Cliente logado não acessa pedido que não é dele, mesmo de visitante
        expect((await api.get(`/store/orders/${data.order.id}`, bia).catch(fail)).status).toBe(404)
      })

      it("cancela pedido e libera a reserva de estoque", async () => {
        const cartId = await newCart()
        await api.post(`/store/carts/${cartId}/line-items`, { variant_id: variantId, quantity: 1 }, pk)
        const { data } = await checkout(cartId, pk, "visitante@teste.local")
        const before = await api.get(`/admin/inventory-items/${inventoryItemId}/location-levels`, admin)
        const reservedBefore = before.data.inventory_levels[0].reserved_quantity

        await api.post(`/admin/orders/${data.order.id}/cancel`, {}, admin)
        const order = await api.get(`/admin/orders/${data.order.id}`, admin)
        expect(order.data.order.status).toBe("canceled")

        const after = await api.get(`/admin/inventory-items/${inventoryItemId}/location-levels`, admin)
        expect(after.data.inventory_levels[0].reserved_quantity).toBe(reservedBefore - 1)
      })
    })
  },
})
