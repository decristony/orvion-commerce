import { FIELDS, FIELD_BY_KEY } from "./fields"
import { normalizeHeader } from "./normalize"

/** Mapeamento: cabeçalho da planilha → chave do campo interno (ou null = ignorar). */
export type ColumnMapping = Record<string, string | null>

const ALIAS_INDEX = new Map<string, string>()
for (const f of FIELDS) {
  ALIAS_INDEX.set(normalizeHeader(f.key), f.key)
  ALIAS_INDEX.set(normalizeHeader(f.label), f.key)
  for (const a of f.aliases) ALIAS_INDEX.set(normalizeHeader(a), f.key)
}

/**
 * Sugere o mapeamento. Prioridade:
 * 1) mapeamento salvo pela loja (cabeçalho normalizado → campo)
 * 2) aliases do sistema
 * Cada campo só é atribuído a uma coluna (a primeira que casar).
 */
export function suggestMapping(headers: string[], saved: Record<string, string | null> = {}): ColumnMapping {
  const savedNorm = new Map(Object.entries(saved).map(([k, v]) => [normalizeHeader(k), v]))
  const used = new Set<string>()
  const mapping: ColumnMapping = {}
  for (const h of headers) {
    const n = normalizeHeader(h)
    let field: string | null | undefined = savedNorm.has(n) ? savedNorm.get(n) : ALIAS_INDEX.get(n)
    if (field && (used.has(field) || !FIELD_BY_KEY.has(field))) field = null
    if (field) used.add(field)
    mapping[h] = field ?? null
  }
  return mapping
}

export type MappingProblem = { message: string }

/** Valida o mapeamento confirmado pelo usuário. */
export function validateMapping(mapping: ColumnMapping, required: string[]): MappingProblem[] {
  const problems: MappingProblem[] = []
  const counts = new Map<string, string[]>()
  for (const [header, field] of Object.entries(mapping)) {
    if (!field) continue
    if (!FIELD_BY_KEY.has(field)) {
      problems.push({ message: `Campo desconhecido "${field}" na coluna "${header}".` })
      continue
    }
    counts.set(field, [...(counts.get(field) ?? []), header])
  }
  for (const [field, headers] of counts) {
    if (headers.length > 1) {
      problems.push({
        message: `O campo "${FIELD_BY_KEY.get(field)!.label}" está associado a mais de uma coluna: ${headers.join(", ")}.`,
      })
    }
  }
  for (const r of required) {
    if (!counts.has(r)) {
      problems.push({ message: `Nenhuma coluna associada ao campo obrigatório "${FIELD_BY_KEY.get(r)?.label ?? r}".` })
    }
  }
  return problems
}
