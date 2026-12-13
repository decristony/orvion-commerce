import { readdir, rm, stat } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { PRODUCT_IMPORT_MODULE } from "../modules/product-import"
import type ProductImportModuleService from "../modules/product-import/service"
import { deleteJobFiles } from "../modules/product-import/images/store"

/** Dias que um rascunho (pré-visualização não confirmada) fica guardado. */
const DRAFT_TTL_DAYS = Number(process.env.PRODUCT_IMPORT_DRAFT_TTL_DAYS || 7)

/**
 * Apaga pré-visualizações nunca confirmadas (guardam o conteúdo da planilha) e as imagens delas.
 * Importações confirmadas são mantidas como histórico/relatório.
 */
export default async function productImportCleanup(container: MedusaContainer) {
  const service: ProductImportModuleService = container.resolve(PRODUCT_IMPORT_MODULE)
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const limit = new Date(Date.now() - DRAFT_TTL_DAYS * 24 * 60 * 60 * 1000)
  const old = await service.listImportJobs({ status: "draft", created_at: { $lt: limit } }, { select: ["id", "images"], take: 1000 })
  if (old.length) {
    // Imagens enviadas para rascunhos nunca confirmados também são apagadas do armazenamento
    for (const j of old) await deleteJobFiles(container, j.images)
    await service.deleteImportJobs(old.map((j) => j.id))
    logger.info(`[importador] ${old.length} rascunho(s) antigo(s) removido(s)`)
  }
  const tmp = await removeStaleTempZips()
  if (tmp) logger.info(`[importador] ${tmp} arquivo(s) temporário(s) removido(s)`)
}

/** ZIPs temporários que ficaram para trás (ex.: processo reiniciado durante o envio). */
export async function removeStaleTempZips(maxAgeMs = 24 * 60 * 60 * 1000) {
  const dir = path.join(os.tmpdir(), "loja-import")
  const names = await readdir(dir).catch(() => [] as string[])
  let removed = 0
  for (const n of names) {
    const file = path.join(dir, n)
    const info = await stat(file).catch(() => null)
    if (info?.isFile() && Date.now() - info.mtimeMs > maxAgeMs) {
      await rm(file, { force: true })
      removed++
    }
  }
  return removed
}

export const config = {
  name: "product-import-cleanup",
  schedule: "30 3 * * *", // todo dia às 03:30
}
