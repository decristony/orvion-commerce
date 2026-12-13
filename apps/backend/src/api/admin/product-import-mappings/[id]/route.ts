import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { deleteProductImportMappingWorkflow } from "../../../../workflows/product-import"

export async function DELETE(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  await deleteProductImportMappingWorkflow(req.scope).run({ input: req.params.id })
  res.json({ id: req.params.id, object: "product_import_mapping", deleted: true })
}
