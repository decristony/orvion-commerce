/**
 * Indicadores do painel calculados a partir de pedidos reais.
 * A parte de cálculo é pura (testável sem banco); a leitura fica em loadDashboard.
 */
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { getOrdersListWorkflow } from "@medusajs/medusa/core-flows"

export type DashOrder = {
  id: string
  display_id?: number | null
  created_at: string | Date
  status: string
  total?: number | string | null
  currency_code?: string | null
  email?: string | null
  payment_status?: string | null
  fulfillment_status?: string | null
  items?: { quantity?: number | string | null; total?: number | string | null; product_id?: string | null; product_title?: string | null }[] | null
}

const PAID = ["captured", "partially_captured", "partially_refunded"]
const AWAITING_PAYMENT = ["not_paid", "awaiting", "authorized", "partially_authorized", "requires_action"]
const AWAITING_SHIPMENT = ["not_fulfilled", "partially_fulfilled", "fulfilled"]
const CLOSED = ["canceled", "archived", "draft"]

export const TIMEZONE = process.env.STORE_TIMEZONE || "America/Sao_Paulo"
export const MAX_ORDERS = 20000

const n = (v: unknown) => Number(v ?? 0) || 0
const round2 = (v: number) => Math.round(v * 100) / 100
export const dayKey = (d: Date | string, tz = TIMEZONE) => new Date(d).toLocaleDateString("en-CA", { timeZone: tz })

export function summarize(orders: DashOrder[], opts: { days: number; now?: Date; tz?: string }) {
  const tz = opts.tz ?? TIMEZONE
  const now = opts.now ?? new Date()
  const valid = orders.filter((o) => !CLOSED.includes(o.status))
  const revenue = round2(valid.reduce((s, o) => s + n(o.total), 0))

  const byDay = new Map<string, { orders: number; revenue: number }>()
  for (let i = opts.days - 1; i >= 0; i--) {
    byDay.set(dayKey(new Date(now.getTime() - i * 86400000), tz), { orders: 0, revenue: 0 })
  }
  for (const o of valid) {
    const d = byDay.get(dayKey(o.created_at, tz))
    if (d) {
      d.orders++
      d.revenue = round2(d.revenue + n(o.total))
    }
  }

  const products = new Map<string, { product_id: string; title: string; quantity: number; revenue: number }>()
  for (const o of valid) {
    for (const it of o.items ?? []) {
      if (!it.product_id) continue
      const p = products.get(it.product_id) ?? { product_id: it.product_id, title: it.product_title ?? "", quantity: 0, revenue: 0 }
      p.quantity += n(it.quantity)
      p.revenue = round2(p.revenue + n(it.total))
      products.set(it.product_id, p)
    }
  }

  return {
    orders: valid.length,
    canceled: orders.filter((o) => o.status === "canceled").length,
    revenue,
    average_ticket: valid.length ? round2(revenue / valid.length) : 0,
    paid_orders: valid.filter((o) => PAID.includes(o.payment_status ?? "")).length,
    awaiting_payment: valid.filter((o) => AWAITING_PAYMENT.includes(o.payment_status ?? "")).length,
    awaiting_shipment: valid.filter(
      (o) => PAID.includes(o.payment_status ?? "") && AWAITING_SHIPMENT.includes(o.fulfillment_status ?? "")
    ).length,
    top_products: [...products.values()].sort((a, b) => b.quantity - a.quantity || b.revenue - a.revenue).slice(0, 5),
    sales_by_day: [...byDay.entries()].map(([date, v]) => ({ date, ...v })),
  }
}

/** Pedidos do período (paginado, com teto para não derrubar o servidor). */
export async function loadOrders(container: MedusaContainer, since: Date, until?: Date) {
  const out: DashOrder[] = []
  const take = 500
  for (let skip = 0; skip < MAX_ORDERS; skip += take) {
    const { result } = await getOrdersListWorkflow(container).run({
      input: {
        fields: [
          "id", "display_id", "created_at", "status", "total", "currency_code", "email",
          "items.quantity", "items.total", "items.product_id", "items.product_title",
        ],
        variables: {
          filters: { created_at: until ? { $gte: since, $lt: until } : { $gte: since } },
          skip,
          take,
          order: { created_at: "ASC" },
        },
      },
    })
    const rows = (Array.isArray(result) ? result : result.rows) as unknown as DashOrder[]
    out.push(...rows)
    if (rows.length < take) break
  }
  return out
}

/** Variantes com estoque disponível (estocado − reservado) ≤ limite, somando os locais. */
export async function loadLowStock(container: MedusaContainer, threshold: number, limit = 10) {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const available = new Map<string, number>()
  for (let skip = 0; skip < 50000; skip += 1000) {
    const { data } = await query.graph({
      entity: "inventory_level",
      fields: ["inventory_item_id", "stocked_quantity", "reserved_quantity"],
      pagination: { skip, take: 1000 },
    })
    for (const l of data) {
      available.set(l.inventory_item_id, (available.get(l.inventory_item_id) ?? 0) + n(l.stocked_quantity) - n(l.reserved_quantity))
    }
    if (data.length < 1000) break
  }
  const low = [...available.entries()].filter(([, q]) => q <= threshold).sort((a, b) => a[1] - b[1])
  if (!low.length) return { count: 0, items: [] }
  const { data: items } = await query.graph({
    entity: "inventory_item",
    fields: ["id", "sku", "variants.id", "variants.title", "variants.manage_inventory", "variants.product.id", "variants.product.title"],
    filters: { id: low.slice(0, 200).map(([id]) => id) },
  })
  const byId = new Map(items.map((i) => [i.id, i]))
  const rows = low
    .map(([id, qty]) => {
      const variant = byId.get(id)?.variants?.find((v) => v?.manage_inventory)
      return variant
        ? {
            inventory_item_id: id,
            sku: byId.get(id)?.sku ?? null,
            variant_title: variant.title ?? null,
            product_id: variant.product?.id ?? null,
            product_title: variant.product?.title ?? null,
            available: qty,
          }
        : null
    })
    .filter((r): r is NonNullable<typeof r> => !!r)
  return { count: rows.length, items: rows.slice(0, limit) }
}
