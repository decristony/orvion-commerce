import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { loadOrders, TIMEZONE } from "../../../../lib/dashboard"

const STATUS: Record<string, string> = {
  pending: "Pendente", completed: "Concluído", canceled: "Cancelado", archived: "Arquivado",
  requires_action: "Requer ação", draft: "Rascunho",
}
const PAYMENT: Record<string, string> = {
  not_paid: "Não pago", awaiting: "Aguardando", authorized: "Autorizado", partially_authorized: "Parcialmente autorizado",
  captured: "Pago", partially_captured: "Parcialmente pago", partially_refunded: "Parcialmente reembolsado",
  refunded: "Reembolsado", canceled: "Cancelado", requires_action: "Requer ação",
}
const FULFILLMENT: Record<string, string> = {
  not_fulfilled: "Não enviado", partially_fulfilled: "Parcialmente separado", fulfilled: "Separado",
  partially_shipped: "Parcialmente enviado", shipped: "Enviado", partially_delivered: "Parcialmente entregue",
  delivered: "Entregue", canceled: "Cancelado",
}

const cell = (v: unknown) => {
  let s = String(v ?? "")
  if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+([.,]\d+)?$/.test(s)) s = `'${s}`
  return /[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}
const money = (v: unknown) => (Number(v ?? 0) || 0).toFixed(2).replace(".", ",")

/** Relatório de vendas em CSV (Excel BR: ";" e vírgula decimal). ?from=AAAA-MM-DD&to=AAAA-MM-DD (até 366 dias). */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const re = /^\d{4}-\d{2}-\d{2}$/
  const from = String(req.query.from ?? "")
  const to = String(req.query.to ?? "")
  if (!re.test(from) || !re.test(to)) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Informe from e to no formato AAAA-MM-DD.")
  }
  // Datas no fuso da loja (Brasil: UTC-3, sem horário de verão)
  const since = new Date(`${from}T00:00:00-03:00`)
  const until = new Date(new Date(`${to}T00:00:00-03:00`).getTime() + 86400000)
  if (!(since < until) || until.getTime() - since.getTime() > 367 * 86400000) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Período inválido (máximo de 1 ano).")
  }
  const orders = await loadOrders(req.scope, since, until)
  const lines = [["Data", "Pedido", "E-mail", "Status", "Pagamento", "Envio", "Itens", "Total (R$)"].join(";")]
  for (const o of orders) {
    lines.push(
      [
        new Date(o.created_at).toLocaleString("pt-BR", { timeZone: TIMEZONE }),
        o.display_id ? `#${o.display_id}` : o.id,
        o.email ?? "",
        STATUS[o.status] ?? o.status,
        PAYMENT[o.payment_status ?? ""] ?? o.payment_status ?? "",
        FULFILLMENT[o.fulfillment_status ?? ""] ?? o.fulfillment_status ?? "",
        (o.items ?? []).reduce((s, i) => s + (Number(i.quantity) || 0), 0),
        money(o.total),
      ]
        .map(cell)
        .join(";")
    )
  }
  res.setHeader("Content-Type", "text/csv; charset=utf-8")
  res.setHeader("Content-Disposition", `attachment; filename="vendas-${from}-a-${to}.csv"`)
  res.send("﻿" + lines.join("\r\n"))
}
