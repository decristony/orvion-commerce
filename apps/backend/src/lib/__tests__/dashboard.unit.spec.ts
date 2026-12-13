/// <reference types="jest" />
import { dayKey, summarize, type DashOrder } from "../dashboard"

const now = new Date("2026-12-13T15:00:00Z")
const order = (o: Partial<DashOrder>): DashOrder => ({
  id: Math.random().toString(36),
  created_at: now,
  status: "pending",
  total: 0,
  payment_status: "authorized",
  fulfillment_status: "not_fulfilled",
  items: [],
  ...o,
})

describe("indicadores do painel", () => {
  it("sem pedidos: tudo zero, série com todos os dias do período (sem números inventados)", () => {
    const s = summarize([], { days: 7, now })
    expect(s).toMatchObject({ orders: 0, revenue: 0, average_ticket: 0, paid_orders: 0, top_products: [] })
    expect(s.sales_by_day).toHaveLength(7)
    expect(s.sales_by_day.every((d) => d.orders === 0 && d.revenue === 0)).toBe(true)
    expect(s.sales_by_day[6].date).toBe("2026-12-13")
  })

  it("soma vendas, ticket médio, pagos/pendentes e ignora cancelados", () => {
    const s = summarize(
      [
        order({ total: 100, payment_status: "captured", items: [{ product_id: "p1", product_title: "A", quantity: 2, total: 100 }] }),
        order({ total: "50.5", items: [{ product_id: "p2", product_title: "B", quantity: 1, total: 50.5 }] }),
        order({ total: 999, status: "canceled", items: [{ product_id: "p2", quantity: 9, total: 999 }] }),
        order({ total: 30, payment_status: "captured", fulfillment_status: "shipped", items: [{ product_id: "p2", product_title: "B", quantity: 3, total: 30 }] }),
      ],
      { days: 30, now }
    )
    expect(s).toMatchObject({
      orders: 3,
      canceled: 1,
      revenue: 180.5,
      average_ticket: 60.17,
      paid_orders: 2,
      awaiting_payment: 1,
      awaiting_shipment: 1,
    })
    expect(s.top_products.map((p) => [p.product_id, p.quantity, p.revenue])).toEqual([
      ["p2", 4, 80.5],
      ["p1", 2, 100],
    ])
  })

  it("agrupa por dia no fuso da loja (Brasil)", () => {
    // 01:30 UTC do dia 13 = 22:30 do dia 12 em São Paulo
    expect(dayKey("2026-12-13T01:30:00Z", "America/Sao_Paulo")).toBe("2026-12-12")
    const s = summarize([order({ total: 10, created_at: "2026-12-13T01:30:00Z" })], { days: 2, now })
    expect(s.sales_by_day).toEqual([
      { date: "2026-12-12", orders: 1, revenue: 10 },
      { date: "2026-12-13", orders: 0, revenue: 0 },
    ])
  })
})
