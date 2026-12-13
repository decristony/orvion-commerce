import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { PRODUCT_IMPORT_MODULE } from "../../../../../modules/product-import"
import type ProductImportModuleService from "../../../../../modules/product-import/service"
import { queueProductImportWorkflow } from "../../../../../workflows/product-import"

type Summary = { productsToCreate: number; productsToUpdate: number } | null

/**
 * Confirma a importação e coloca na fila. Idempotente: confirmar de novo não reprocessa.
 * Só uma importação por vez fica na fila/processando nesta loja.
 */
export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const service: ProductImportModuleService = req.scope.resolve(PRODUCT_IMPORT_MODULE)
  const job = await service.retrieveImportJob(req.params.id)

  if (job.status !== "draft") {
    return res.status(200).json({ import: { id: job.id, status: job.status }, already_confirmed: true })
  }
  const summary = job.summary as Summary
  if (!summary || summary.productsToCreate + summary.productsToUpdate === 0) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Não há produtos válidos para importar. Corrija os erros e envie de novo.")
  }
  const active = await service.listImportJobs({ status: ["queued", "processing"] }, { take: 1, select: ["id"] })
  if (active.length) {
    throw new MedusaError(
      MedusaError.Types.CONFLICT,
      `Já existe uma importação em andamento (${active[0].id}). Aguarde a conclusão.`
    )
  }

  await queueProductImportWorkflow(req.scope).run({ input: { id: job.id } })
  res.status(202).json({ import: { id: job.id, status: "queued" } })
}
