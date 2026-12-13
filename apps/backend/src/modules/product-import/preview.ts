import type { MedusaContainer } from "@medusajs/framework/types"
import { MedusaError } from "@medusajs/framework/utils"
import { PRODUCT_IMPORT_MODULE } from "."
import {
  FIELDS,
  normalizeHeader,
  parseSpreadsheet,
  suggestMapping,
  type ColumnMapping,
  type ImportMode,
  type ImportPlan,
  type MappingProblem,
  type ParsedSheet,
} from "./core"
import { hashOf, planImport } from "./processor"
import type ProductImportModuleService from "./service"
import type { JobImages } from "./images/store"

export const IMPORT_LIMITS = {
  maxBytes: Number(process.env.PRODUCT_IMPORT_MAX_MB || 15) * 1024 * 1024,
  maxRows: Number(process.env.PRODUCT_IMPORT_MAX_ROWS || 10000),
}

const MAX_ROWS_IN_RESPONSE = 1000
const MAX_CHANGES_IN_RESPONSE = 500

export function previewResponse(
  job: { id: string; status: string; mode: string; file_name: string },
  sheet: ParsedSheet,
  mapping: ColumnMapping,
  problems: MappingProblem[],
  plan: ImportPlan | null,
  duplicate = false,
  images: JobImages | null = null
) {
  const issues = plan?.rows.filter((r) => r.status !== "valid") ?? []
  const cellsByRow = new Map(sheet.rows.map((r) => [r.rowNumber, r.cells]))
  return {
    job,
    duplicate,
    headers: sheet.headers,
    mapping,
    fields: FIELDS.map(({ key, label, scope }) => ({ key, label, scope })),
    mapping_problems: problems.map((p) => p.message),
    summary: plan?.summary ?? null,
    issues: issues.slice(0, MAX_ROWS_IN_RESPONSE).map((r) => ({ ...r, cells: cellsByRow.get(r.rowNumber) ?? {} })),
    issues_truncated: issues.length > MAX_ROWS_IN_RESPONSE,
    sample: sheet.rows.slice(0, 20),
    changes: plan
      ? plan.products.slice(0, MAX_CHANGES_IN_RESPONSE).map((p) => ({
          action: p.action,
          handle: p.handle,
          product_id: p.productId ?? null,
          title: p.title ?? null,
          variants: p.variants.map((v) => ({ sku: v.sku, options: v.options, price: v.price ?? null, stock: v.stock ?? null })),
          images: p.images.map((r) => (r.kind === "url" ? r.url : r.name)),
        }))
      : [],
    changes_truncated: (plan?.products.length ?? 0) > MAX_CHANGES_IN_RESPONSE,
    images: images
      ? {
          zip_name: images.zip_name,
          accepted: images.files.length,
          rejected: images.rejected,
          unmatched: plan?.unmatchedImages ?? [],
        }
      : null,
  }
}

/** Lê o arquivo, sugere/aplica o mapeamento, valida e grava a importação como rascunho. */
export async function createPreview(
  container: MedusaContainer,
  input: { file: Buffer; fileName: string; mode: ImportMode; mapping?: ColumnMapping; mappingId?: string; userId?: string }
) {
  const service: ProductImportModuleService = container.resolve(PRODUCT_IMPORT_MODULE)
  const sheet = await parseSpreadsheet(input.file, IMPORT_LIMITS)

  let saved: Record<string, string | null> = {}
  if (input.mappingId) {
    const m = await service.retrieveImportMapping(input.mappingId)
    saved = m.mapping as Record<string, string | null>
  }
  const mapping = input.mapping ? sanitizeMapping(input.mapping, sheet.headers) : suggestMapping(sheet.headers, saved)

  const fileHash = hashOf(input.file.toString("base64"))
  const key = hashOf(fileHash, mapping, input.mode)

  const [existing] = await service.listImportJobs(
    { idempotency_key: key, status: ["queued", "processing", "completed", "completed_with_errors"] },
    { take: 1, order: { created_at: "DESC" } }
  )
  const { problems, plan } = await planImport(container, sheet, mapping, input.mode)
  if (existing) {
    // Reenvio idêntico: não cria outra importação (evita duplicar produtos)
    return previewResponse(existing, sheet, mapping, problems, plan, true)
  }

  const job = await service.createImportJobs({
    mode: input.mode,
    file_name: input.fileName.slice(0, 255),
    file_hash: fileHash,
    idempotency_key: key,
    sheet: sheet as unknown as Record<string, unknown>,
    mapping,
    summary: (plan?.summary ?? null) as Record<string, unknown> | null,
    row_results: (plan?.rows ?? null) as unknown as Record<string, unknown> | null,
    created_by: input.userId ?? null,
  })
  return previewResponse(job, sheet, mapping, problems, plan)
}

/** Atualiza mapeamento/modo de um rascunho e recalcula a validação. */
export async function updatePreview(
  container: MedusaContainer,
  id: string,
  input: { mode?: ImportMode; mapping?: ColumnMapping; rows?: { row_number: number; cells: Record<string, string> }[] }
) {
  const service: ProductImportModuleService = container.resolve(PRODUCT_IMPORT_MODULE)
  const job = await service.retrieveImportJob(id)
  if (job.status !== "draft") {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Só é possível alterar importações que ainda não foram confirmadas.")
  }
  const sheet = job.sheet as unknown as ParsedSheet
  let fileHash = job.file_hash
  // Correção direta na pré-visualização: altera células das linhas indicadas
  if (input.rows?.length) {
    const byNumber = new Map(sheet.rows.map((r) => [r.rowNumber, r]))
    for (const edit of input.rows) {
      const row = byNumber.get(edit.row_number)
      if (!row) throw new MedusaError(MedusaError.Types.INVALID_DATA, `Linha ${edit.row_number} não existe na planilha.`)
      for (const [header, value] of Object.entries(edit.cells)) {
        if (!sheet.headers.includes(header)) {
          throw new MedusaError(MedusaError.Types.INVALID_DATA, `Coluna "${header}" não existe na planilha.`)
        }
        row.cells[header] = value
      }
    }
    fileHash = hashOf(sheet)
  }
  const mode = input.mode ?? job.mode
  const mapping = input.mapping ? sanitizeMapping(input.mapping, sheet.headers) : (job.mapping as ColumnMapping)
  const images = job.images as JobImages | null
  const { problems, plan } = await planImport(container, sheet, mapping, mode, undefined, images?.files.map((f) => f.name))
  const updated = await service.updateImportJobs({
    id,
    mode,
    mapping,
    file_hash: fileHash,
    sheet: sheet as unknown as Record<string, unknown>,
    idempotency_key: hashOf(fileHash, mapping, mode),
    summary: (plan?.summary ?? null) as Record<string, unknown> | null,
    row_results: (plan?.rows ?? null) as unknown as Record<string, unknown> | null,
  })
  return previewResponse(updated, sheet, mapping, problems, plan, false, images)
}

/** Recalcula a pré-visualização de um rascunho (após enviar/remover o ZIP de imagens). */
export async function refreshPreview(container: MedusaContainer, id: string) {
  return updatePreview(container, id, {})
}

/** Mantém só cabeçalhos que existem no arquivo. */
function sanitizeMapping(mapping: ColumnMapping, headers: string[]): ColumnMapping {
  const out: ColumnMapping = {}
  for (const h of headers) out[h] = mapping[h] ?? null
  return out
}

/** Converte um mapeamento confirmado em mapeamento salvo (cabeçalho normalizado). */
export function toSavedMapping(mapping: ColumnMapping) {
  return Object.fromEntries(Object.entries(mapping).map(([h, f]) => [normalizeHeader(h), f]))
}
