import { model } from "@medusajs/framework/utils"

/** Mapeamento de colunas salvo pela loja, para reutilizar em importações futuras. */
const ImportMapping = model.define("product_import_mapping", {
  id: model.id({ prefix: "pimap" }).primaryKey(),
  name: model.text(),
  /** cabeçalho normalizado → campo interno (ou null para ignorar) */
  mapping: model.json(),
})

export default ImportMapping
