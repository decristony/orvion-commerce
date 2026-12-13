import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { PRODUCT_IMPORT_MODULE } from "../../../../../modules/product-import"
import type ProductImportModuleService from "../../../../../modules/product-import/service"
import { queueProductImportWorkflow } from "../../../../../workflows/product-import"

/** Reprocessa com segurança uma importação que falhou: produtos já concluídos são pulados. */
export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const service: ProductImportModuleService = req.scope.resolve(PRODUCT_IMPORT_MODULE)
  const job = await service.retrieveImportJob(req.params.id)
  if (!["failed", "completed_with_errors"].includes(job.status)) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, `Importação com status "${job.status}" não pode ser reprocessada.`)
  }
  await queueProductImportWorkflow(req.scope).run({ input: { id: job.id, resetFinishedAt: true } })
  res.status(202).json({ import: { id: job.id, status: "queued" } })
}
