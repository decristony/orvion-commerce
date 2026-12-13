import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { PRODUCT_IMPORT_MODULE } from "../modules/product-import"
import { processImportJob } from "../modules/product-import/processor"
import type ProductImportModuleService from "../modules/product-import/service"

/** Na fila há mais que isso sem começar → o evento se perdeu (reinício, deploy, outro worker). */
const QUEUED_STALE_MS = 2 * 60 * 1000
/** Processando sem progresso há mais que isso → o processo caiu no meio. */
const PROCESSING_STALE_MS = 10 * 60 * 1000

/**
 * Vigia das importações: retoma as que ficaram paradas. Seguro repetir: o processamento
 * usa lock (uma por vez) e pula produtos já concluídos.
 */
export default async function productImportWatchdog(container: MedusaContainer) {
  const service: ProductImportModuleService = container.resolve(PRODUCT_IMPORT_MODULE)
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const now = Date.now()
  const stale = [
    ...(await service.listImportJobs(
      { status: "queued", updated_at: { $lt: new Date(now - QUEUED_STALE_MS) } },
      { select: ["id"], take: 5, order: { created_at: "ASC" } }
    )),
    ...(await service.listImportJobs(
      { status: "processing", updated_at: { $lt: new Date(now - PROCESSING_STALE_MS) } },
      { select: ["id"], take: 5, order: { created_at: "ASC" } }
    )),
  ]
  for (const job of stale) {
    logger.warn(`[importador] retomando importação parada ${job.id}`)
    try {
      await processImportJob(container, job.id)
    } catch (e) {
      logger.error(`[importador] não foi possível retomar ${job.id}: ${e instanceof Error ? e.message : e}`)
    }
  }
}

export const config = {
  name: "product-import-watchdog",
  schedule: "* * * * *", // a cada minuto
}
