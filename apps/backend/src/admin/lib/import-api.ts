/** Chamadas à API do importador (sessão do admin, mesma origem). */

// Definido pelo bundler do admin do Medusa (MEDUSA_BACKEND_URL / backendUrl da config).
declare const __BACKEND_URL__: string | undefined
const BASE = (typeof __BACKEND_URL__ !== "undefined" && __BACKEND_URL__ !== "/" ? __BACKEND_URL__ : "").replace(/\/$/, "")

export const url = (path: string) => `${BASE}${path}`

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const isForm = init.body instanceof FormData
  const res = await fetch(url(path), {
    credentials: "include",
    ...init,
    headers: isForm ? init.headers : { "content-type": "application/json", ...(init.headers ?? {}) },
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error((data as { message?: string }).message || `Erro ${res.status}`)
  return data as T
}

export type ImportMode = "create" | "update" | "upsert" | "stock" | "price"
export type ImportStatus = "draft" | "queued" | "processing" | "completed" | "completed_with_errors" | "failed" | "canceled"
export type Issue = { column: string | null; message: string }
export type RowIssue = {
  rowNumber: number
  status: "valid" | "warning" | "invalid"
  errors: Issue[]
  warnings: Issue[]
  sku?: string
  handle?: string
  cells: Record<string, string>
}
export type Field = { key: string; label: string; scope: "product" | "variant" }
export type Summary = {
  rows: number
  valid: number
  warnings: number
  invalid: number
  productsToCreate: number
  productsToUpdate: number
  variants: number
  images: number
}
export type Preview = {
  job: { id: string; status: ImportStatus; mode: ImportMode; file_name: string }
  duplicate: boolean
  headers: string[]
  mapping: Record<string, string | null>
  fields: Field[]
  mapping_problems: string[]
  summary: Summary | null
  issues: RowIssue[]
  issues_truncated: boolean
  sample: { rowNumber: number; cells: Record<string, string> }[]
  changes: {
    action: "create" | "update"
    handle: string
    product_id: string | null
    title: string | null
    images: string[]
    variants: { sku: string; options: Record<string, string>; price: number | null; stock: number | null }[]
  }[]
  changes_truncated: boolean
  images: { zip_name: string; accepted: number; rejected: { name: string; reason: string }[]; unmatched: string[] } | null
}
export type ProductResult = {
  handle: string
  rows: number[]
  status: "created" | "updated" | "failed"
  productId?: string
  skus: string[]
  error?: string
  warnings?: string[]
}
export type ImportJob = {
  id: string
  status: ImportStatus
  mode: ImportMode
  file_name: string
  total_products: number
  processed_products: number
  created_products: number
  updated_products: number
  created_variants: number
  failed_products: number
  started_at: string | null
  finished_at: string | null
  created_at: string
  error: string | null
  duration_ms?: number | null
  summary?: Summary | null
  product_results?: ProductResult[] | null
}
export type SavedMapping = { id: string; name: string; mapping: Record<string, string | null> }

export const MODES: { value: ImportMode; label: string; help: string }[] = [
  { value: "create", label: "Criar novos produtos", help: "SKU que já existe na loja é recusado." },
  { value: "upsert", label: "Criar e atualizar", help: "Atualiza pelo SKU quando existe; cria quando não existe." },
  { value: "update", label: "Atualizar existentes", help: "Só altera produtos com SKU já cadastrado. Só as colunas presentes mudam." },
  { value: "stock", label: "Somente estoque", help: "Altera só a quantidade em estoque (SKU + Estoque)." },
  { value: "price", label: "Somente preços", help: "Altera só o preço (SKU + Preço)." },
]

export const STATUS_LABEL: Record<ImportStatus, { label: string; color: "green" | "orange" | "red" | "grey" | "blue" }> = {
  draft: { label: "Rascunho", color: "grey" },
  queued: { label: "Na fila", color: "blue" },
  processing: { label: "Processando", color: "blue" },
  completed: { label: "Concluída", color: "green" },
  completed_with_errors: { label: "Concluída com pendências", color: "orange" },
  failed: { label: "Falhou", color: "red" },
  canceled: { label: "Cancelada", color: "grey" },
}

export const TEMPLATES = [
  { name: "produtos-simples", label: "Produtos simples" },
  { name: "produtos-com-variantes", label: "Produtos com variantes" },
  { name: "atualizacao-estoque", label: "Atualização de estoque" },
  { name: "atualizacao-precos", label: "Atualização de preços" },
]

export const formatDate = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) : "—"
