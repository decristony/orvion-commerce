import { rm } from "node:fs/promises"
import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { attachZip, removeZip } from "../../../../../modules/product-import/images/store"
import { ZipError } from "../../../../../modules/product-import/images/zip"
import { refreshPreview } from "../../../../../modules/product-import/preview"

/**
 * Envia um ZIP de imagens para um rascunho de importação (multipart, campo "file").
 * As imagens são associadas por SKU/handle no nome do arquivo ou pela coluna "Imagens".
 * O ZIP temporário é apagado ao final, com sucesso ou erro.
 */
export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const file = (req as unknown as { file?: Express.Multer.File }).file
  if (!file) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Envie o ZIP no campo 'file'.")
  }
  try {
    await attachZip(req.scope, req.params.id, file.path, file.originalname || "imagens.zip")
  } catch (e) {
    if (e instanceof ZipError) throw new MedusaError(MedusaError.Types.INVALID_DATA, e.message)
    throw e
  } finally {
    await rm(file.path, { force: true })
  }
  res.json(await refreshPreview(req.scope, req.params.id))
}

/** Remove as imagens enviadas (e os arquivos do armazenamento). */
export async function DELETE(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  await removeZip(req.scope, req.params.id)
  res.json(await refreshPreview(req.scope, req.params.id))
}
