import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { bootstrapStore, createAdmin, createVariantProduct, placeOrder } from "../helpers"

jest.setTimeout(300 * 1000)

type Headers = { headers: Record<string, string> }
type HttpError = { response: { status: number; data: Record<string, unknown> } }
const fail = (e: HttpError) => e.response

medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    let ctx: Awaited<ReturnType<typeof bootstrapStore>>
    let admin: Headers
    let pk: Headers
    let v1: { id: string; sku: string }[]
    let v2: { id: string; sku: string }[]

    beforeAll(async () => {
      ctx = await bootstrapStore(getContainer())
      admin = await createAdmin(api, getContainer())
      pk = { headers: { "x-publishable-api-key": ctx.publishableKey } }
      const base = { salesChannelId: ctx.salesChannelId, stockLocationId: ctx.stockLocationId, shippingProfileId: ctx.shippingProfileId }
      v1 = (await createVariantProduct(api, admin, { ...base, skuPrefix: "DSA", stock: 3, price: 59.9 })).variants
      v2 = (await createVariantProduct(api, admin, { ...base, skuPrefix: "DSB", stock: 50, price: 100 })).variants
    })

    it("exige administrador", async () => {
      expect((await api.get("/admin/dashboard").catch(fail)).status).toBe(401)
      expect((await api.get("/admin/reports/sales?from=2026-01-01&to=2026-01-02").catch(fail)).status).toBe(401)
    })

    it("sem pedidos: zeros reais, estoque baixo e catálogo", async () => {
      const { data } = await api.get("/admin/dashboard?days=7", admin)
      expect(data).toMatchObject({ orders: 0, revenue: 0, average_ticket: 0, top_products: [], currency: "brl" })
      expect(data.sales_by_day).toHaveLength(7)
      expect(data.catalog.published).toBe(2)
      // Produto A tem 3 unidades por variante (≤ 5): as 6 aparecem; produto B (50) não
      expect(data.low_stock.count).toBe(6)
      expect(data.low_stock.items[0]).toMatchObject({ available: 3, sku: expect.stringMatching(/^DSA-/) })
      const none = await api.get("/admin/dashboard?low_stock=2", admin)
      expect(none.data.low_stock.count).toBe(0)
    })

    it("com pedidos reais: vendas, ticket, pagos, pendentes, mais vendidos; cancelado não soma", async () => {
      const a = await placeOrder(api, ctx, pk, [{ variant_id: v1[0].id, quantity: 2 }])
      const b = await placeOrder(api, ctx, pk, [{ variant_id: v2[0].id, quantity: 1 }])

      let { data } = await api.get("/admin/dashboard", admin)
      expect(data).toMatchObject({ orders: 2, revenue: 219.8, average_ticket: 109.9, paid_orders: 0, awaiting_payment: 2 })
      expect(data.top_products[0]).toMatchObject({ quantity: 2, revenue: 119.8 })
      expect(data.sales_by_day.at(-1)).toMatchObject({ orders: 2, revenue: 219.8 })
      // Reserva do pedido reduz o disponível: 3 − 2 = 1
      expect(data.low_stock.items[0]).toMatchObject({ sku: v1[0].sku, available: 1 })

      // Captura o pagamento do pedido A → pago e aguardando envio
      const order = await api.get(`/admin/orders/${a.id}?fields=id,payment_collections.payments.id`, admin)
      const paymentId = order.data.order.payment_collections[0].payments[0].id
      await api.post(`/admin/payments/${paymentId}/capture`, {}, admin)
      // Cancela o pedido B → sai das vendas
      await api.post(`/admin/orders/${b.id}/cancel`, {}, admin)

      data = (await api.get("/admin/dashboard", admin)).data
      expect(data).toMatchObject({
        orders: 1,
        canceled: 1,
        revenue: 119.8,
        average_ticket: 119.8,
        paid_orders: 1,
        awaiting_payment: 0,
        awaiting_shipment: 1,
      })

      // Relatório de vendas em CSV (Excel BR)
      const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" })
      const csv = await api.get(`/admin/reports/sales?from=${today}&to=${today}`, admin)
      expect(csv.headers["content-type"]).toMatch(/text\/csv/)
      const lines = String(csv.data).replace(/^﻿/, "").split("\r\n")
      expect(lines[0]).toBe("Data;Pedido;E-mail;Status;Pagamento;Envio;Itens;Total (R$)")
      expect(lines).toHaveLength(3)
      expect(lines.find((l) => l.includes(`#${a.display_id}`))).toMatch(/Pago;Não enviado;2;119,80$/)
      expect(lines.find((l) => l.includes(`#${b.display_id}`))).toMatch(/Cancelado/)
    })

    it("relatório valida o período", async () => {
      for (const q of ["", "?from=2026-13-01&to=2026-01-01", "?from=2026-02-01&to=2026-01-01", "?from=2020-01-01&to=2026-01-01"]) {
        expect((await api.get(`/admin/reports/sales${q}`, admin).catch(fail)).status).toBe(400)
      }
    })
  },
})
