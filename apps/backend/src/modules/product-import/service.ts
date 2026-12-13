import { MedusaService } from "@medusajs/framework/utils"
import ImportJob from "./models/import-job"
import ImportMapping from "./models/import-mapping"

class ProductImportModuleService extends MedusaService({
  ImportJob,
  ImportMapping,
}) {}

export default ProductImportModuleService
