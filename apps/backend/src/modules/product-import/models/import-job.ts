import { model } from "@medusajs/framework/utils"

/**
 * Uma importação. Guarda a planilha já lida (texto), o mapeamento, o resultado da
 * validação por linha e o resultado por produto — base para relatório e retomada segura.
 * Os arquivos de imagem ficam no armazenamento da loja (S3); aqui só a lista (nome, URL, hash).
 */
const ImportJob = model
  .define("product_import_job", {
    id: model.id({ prefix: "pimp" }).primaryKey(),
    status: model
      .enum(["draft", "queued", "processing", "completed", "completed_with_errors", "failed", "canceled"])
      .default("draft"),
    mode: model.enum(["create", "update", "upsert", "stock", "price"]),
    file_name: model.text(),
    file_hash: model.text(),
    /** Hash de arquivo + mapeamento + modo: reenvio idêntico reaproveita a mesma importação. */
    idempotency_key: model.text(),
    sheet: model.json(),
    mapping: model.json(),
    summary: model.json().nullable(),
    row_results: model.json().nullable(),
    product_results: model.json().nullable(),
    images: model.json().nullable(),
    total_products: model.number().default(0),
    processed_products: model.number().default(0),
    created_products: model.number().default(0),
    updated_products: model.number().default(0),
    created_variants: model.number().default(0),
    failed_products: model.number().default(0),
    started_at: model.dateTime().nullable(),
    finished_at: model.dateTime().nullable(),
    error: model.text().nullable(),
    created_by: model.text().nullable(),
  })
  .indexes([{ on: ["idempotency_key"] }, { on: ["status"] }])

export default ImportJob
