import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { loadLowStock, loadOrders, MAX_ORDERS, summarize } from "../../../lib/dashboard"

const PERIODS = [7, 30, 90]

/** Indicadores do painel (dados reais). ?days=7|30|90 &low_stock=N */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const days = PERIODS.includes(Number(req.query.days)) ? Number(req.query.days) : 30
  const threshold = Math.max(0, Math.min(1000, Number(req.query.low_stock ?? process.env.LOW_STOCK_THRESHOLD ?? 5) || 0))
  const now = new Date()
  const since = new Date(now.getTime() - days * 86400000)

  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const products = req.scope.resolve(Modules.PRODUCT)
  const [orders, lowStock, [, published], [, drafts], store] = await Promise.all([
    loadOrders(req.scope, since),
    loadLowStock(req.scope, threshold),
    products.listAndCountProducts({ status: "published" }, { select: ["id"], take: 1 }),
    products.listAndCountProducts({ status: "draft" }, { select: ["id"], take: 1 }),
    query.graph({ entity: "store", fields: ["supported_currencies.currency_code", "supported_currencies.is_default"] }),
  ])
  const currency =
    store.data[0]?.supported_currencies?.find((c) => c?.is_default)?.currency_code ??
    store.data[0]?.supported_currencies?.[0]?.currency_code ??
    "brl"

  res.json({
    period: { days, since: since.toISOString(), until: now.toISOString() },
    currency,
    ...summarize(orders, { days, now }),
    truncated: orders.length >= MAX_ORDERS,
    low_stock: { threshold, ...lowStock },
    catalog: { published, draft: drafts },
  })
}
