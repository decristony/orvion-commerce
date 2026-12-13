import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { PRODUCT_IMPORT_MODULE } from "../../../../../modules/product-import"
import { buildErrorCsv, type ParsedSheet, type RowResult } from "../../../../../modules/product-import/core"
import type { ProductResult } from "../../../../../modules/product-import/processor"
import type ProductImportModuleService from "../../../../../modules/product-import/service"

/** CSV das linhas rejeitadas (validação ou falha ao gravar), para corrigir e reenviar. */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const service: ProductImportModuleService = req.scope.resolve(PRODUCT_IMPORT_MODULE)
  const job = await service.retrieveImportJob(req.params.id)
  const rows = ((job.row_results as unknown as RowResult[] | null) ?? []).map((r) => ({ ...r, errors: [...r.errors] }))
  // Falhas na gravação também entram no relatório
  for (const p of (job.product_results as unknown as ProductResult[] | null) ?? []) {
    if (p.status !== "failed") continue
    for (const n of p.rows) {
      const r = rows.find((x) => x.rowNumber === n)
      if (r) {
        r.status = "invalid"
        r.errors.push({ column: null, message: `falha ao gravar: ${p.error}` })
      }
    }
  }
  const csv = buildErrorCsv(job.sheet as unknown as ParsedSheet, rows)
  res.setHeader("Content-Type", "text/csv; charset=utf-8")
  res.setHeader("Content-Disposition", `attachment; filename="erros-importacao-${job.id}.csv"`)
  res.send(csv)
}
