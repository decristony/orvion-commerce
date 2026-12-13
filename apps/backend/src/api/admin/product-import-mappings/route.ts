import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { PRODUCT_IMPORT_MODULE } from "../../../modules/product-import"
import { toSavedMapping } from "../../../modules/product-import/preview"
import type ProductImportModuleService from "../../../modules/product-import/service"
import { createProductImportMappingWorkflow } from "../../../workflows/product-import"
import { saveMappingSchema } from "../product-import/validators"

export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const service: ProductImportModuleService = req.scope.resolve(PRODUCT_IMPORT_MODULE)
  const mappings = await service.listImportMappings({}, { order: { created_at: "DESC" }, take: 100 })
  res.json({ mappings })
}

/** Salva um mapeamento confirmado para reutilizar em importações futuras. */
export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const body = saveMappingSchema.safeParse(req.body ?? {})
  if (!body.success) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, body.error.issues.map((i) => i.message).join("; "))
  }
  const { result: mapping } = await createProductImportMappingWorkflow(req.scope).run({
    input: { name: body.data.name, mapping: toSavedMapping(body.data.mapping) },
  })
  res.status(201).json({ mapping })
}
