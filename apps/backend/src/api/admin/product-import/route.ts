import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { PRODUCT_IMPORT_MODULE } from "../../../modules/product-import"
import { ImportFileError } from "../../../modules/product-import/core"
import { createPreview } from "../../../modules/product-import/preview"
import type ProductImportModuleService from "../../../modules/product-import/service"
import { previewBodySchema } from "./validators"

const LIST_FIELDS = [
  "id", "status", "mode", "file_name", "total_products", "processed_products", "created_products",
  "updated_products", "created_variants", "failed_products", "started_at", "finished_at", "created_at", "error",
] as const

/** Lista as importações (mais recentes primeiro). */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const service: ProductImportModuleService = req.scope.resolve(PRODUCT_IMPORT_MODULE)
  const limit = Math.min(Number(req.query.limit ?? 20) || 20, 100)
  const offset = Number(req.query.offset ?? 0) || 0
  const [jobs, count] = await service.listAndCountImportJobs(
    {},
    { select: [...LIST_FIELDS], take: limit, skip: offset, order: { created_at: "DESC" } }
  )
  res.json({ imports: jobs, count, limit, offset })
}

/** Recebe a planilha (multipart, campo "file"), valida e devolve a pré-visualização. Nada é gravado no catálogo. */
export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const file = (req as unknown as { file?: Express.Multer.File }).file
  if (!file) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Envie o arquivo no campo 'file'.")
  }
  const body = previewBodySchema.safeParse(req.body ?? {})
  if (!body.success) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, body.error.issues.map((i) => i.message).join("; "))
  }
  try {
    const result = await createPreview(req.scope, {
      file: file.buffer,
      fileName: file.originalname || "planilha",
      mode: body.data.mode,
      mapping: body.data.mapping,
      mappingId: body.data.mapping_id,
      userId: req.auth_context?.actor_id,
    })
    res.status(result.duplicate ? 200 : 201).json(result)
  } catch (e) {
    if (e instanceof ImportFileError) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, e.message)
    }
    throw e
  }
}
