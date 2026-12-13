import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { FIELDS } from "../../../modules/product-import/core"
import { REQUIRED_FIELDS } from "../../../modules/product-import/core/plan"
import { IMPORT_LIMITS } from "../../../modules/product-import/preview"

/** Campos aceitos pelo importador, obrigatórios por modo e limites (para a interface). */
export async function GET(_req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  res.json({
    fields: FIELDS.map(({ key, label, scope, type, aliases }) => ({ key, label, scope, type, aliases })),
    required: REQUIRED_FIELDS,
    limits: { max_mb: IMPORT_LIMITS.maxBytes / 1024 / 1024, max_rows: IMPORT_LIMITS.maxRows },
  })
}
