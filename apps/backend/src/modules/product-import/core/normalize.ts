/** Normaliza cabeçalhos: sem acentos, minúsculas, pontuação vira espaço. */
export function normalizeHeader(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[_\-./:]+/g, " ")
    .replace(/[^a-z0-9() ]/g, "")
    .replace(/\s+/g, " ")
    .trim()
}

/** Gera handle (URL amigável) a partir de um texto. */
export function slugify(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 120)
}

export type ParsedNumber = { value: number; ambiguous?: boolean } | { error: string }

/**
 * Converte números em formatos brasileiros e internacionais.
 * "R$ 1.234,56" → 1234.56 | "1234,5" → 1234.5 | "1,234.56" → 1234.56 | "12.50" → 12.5
 * "1.500" (só ponto, grupos de 3) → 1500, marcado como ambíguo.
 */
export function parseNumber(input: unknown): ParsedNumber {
  if (typeof input === "number") {
    return Number.isFinite(input) ? { value: input } : { error: "número inválido" }
  }
  if (typeof input !== "string") {
    return { error: "número inválido" }
  }
  let s = input.trim().replace(/^R\$\s*/i, "").replace(/\s/g, "")
  if (!s) {
    return { error: "vazio" }
  }
  const negative = s.startsWith("-")
  if (negative) s = s.slice(1)
  if (!/^[\d.,]+$/.test(s)) {
    return { error: `"${input}" não é um número` }
  }
  const lastComma = s.lastIndexOf(",")
  const lastDot = s.lastIndexOf(".")
  let ambiguous = false
  if (lastComma >= 0 && lastDot >= 0) {
    const decimalSep = lastComma > lastDot ? "," : "."
    const thousandSep = decimalSep === "," ? "." : ","
    s = s.split(thousandSep).join("").replace(decimalSep, ".")
  } else if (lastComma >= 0) {
    if ((s.match(/,/g) || []).length > 1) {
      if (!/^\d{1,3}(,\d{3})+$/.test(s)) return { error: `"${input}" não é um número` }
      s = s.replace(/,/g, "")
    } else {
      s = s.replace(",", ".")
    }
  } else if (lastDot >= 0) {
    if (/^\d{1,3}(\.\d{3})+$/.test(s)) {
      // "1.500" no Brasil é mil e quinhentos
      s = s.replace(/\./g, "")
      ambiguous = true
    } else if ((s.match(/\./g) || []).length > 1) {
      return { error: `"${input}" não é um número` }
    }
  }
  const value = Number(s)
  if (!Number.isFinite(value)) {
    return { error: `"${input}" não é um número` }
  }
  return { value: negative ? -value : value, ambiguous }
}

const TRUE_VALUES = new Set(["publicado", "published", "ativo", "sim", "s", "yes", "y", "true", "1", "visivel"])
const FALSE_VALUES = new Set(["rascunho", "draft", "inativo", "nao", "n", "no", "false", "0", "oculto"])

export function parseStatus(input: unknown): "published" | "draft" | { error: string } {
  const s = normalizeHeader(String(input ?? ""))
  if (TRUE_VALUES.has(s)) return "published"
  if (FALSE_VALUES.has(s)) return "draft"
  return { error: `status "${input}" não reconhecido (use publicado ou rascunho)` }
}

/** Converte qualquer célula em texto limpo (sem caracteres de controle). */
export function cellToString(input: unknown): string {
  if (input === null || input === undefined) return ""
  if (input instanceof Date) return input.toISOString().slice(0, 10)
  return String(input)
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .trim()
}
