import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { PRODUCT_IMPORT_MODULE } from "../../../../modules/product-import"
import { updatePreview } from "../../../../modules/product-import/preview"
import type ProductImportModuleService from "../../../../modules/product-import/service"
import { updateBodySchema } from "../validators"

type RowResult = { rowNumber: number; status: string }

/** Status, progresso, resumo e linhas com problema de uma importação. */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const service: ProductImportModuleService = req.scope.resolve(PRODUCT_IMPORT_MODULE)
  const job = await service.retrieveImportJob(req.params.id)
  const rows = (job.row_results as unknown as RowResult[] | null) ?? []
  const { sheet: _sheet, row_results: _rows, ...rest } = job
  const duration =
    job.started_at && job.finished_at ? new Date(job.finished_at).getTime() - new Date(job.started_at).getTime() : null
  res.json({
    import: {
      ...rest,
      duration_ms: duration,
      issues: rows.filter((r) => r.status !== "valid").slice(0, 1000),
    },
  })
}

/** Altera mapeamento e/ou modo de um rascunho e recalcula a validação. */
export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const body = updateBodySchema.safeParse(req.body ?? {})
  if (!body.success) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, body.error.issues.map((i) => i.message).join("; "))
  }
  res.json(await updatePreview(req.scope, req.params.id, body.data))
}
