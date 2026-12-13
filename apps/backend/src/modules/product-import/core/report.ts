import Papa from "papaparse"
import type { ParsedSheet } from "./parse"
import type { Issue, RowResult } from "./plan"

const fmt = (issues: Issue[]) => issues.map((i) => (i.column ? `${i.column}: ${i.message}` : i.message)).join(" | ")

/**
 * CSV com as linhas rejeitadas, as colunas originais e uma coluna de erros,
 * pronto para o lojista corrigir e reenviar. Separador ";" e BOM para abrir certo no Excel BR.
 */
export function buildErrorCsv(sheet: ParsedSheet, rows: RowResult[]): string {
  const byRow = new Map(rows.map((r) => [r.rowNumber, r]))
  const data = sheet.rows
    .filter((r) => byRow.get(r.rowNumber)?.status === "invalid")
    .map((r) => {
      const res = byRow.get(r.rowNumber)!
      return [
        String(r.rowNumber),
        fmt(res.errors),
        ...sheet.headers.map((h) => sanitizeCell(r.cells[h])),
      ]
    })
  return "﻿" + Papa.unparse({ fields: ["Linha original", "Erros", ...sheet.headers], data }, { delimiter: ";" })
}

/** Evita injeção de fórmulas ao abrir o CSV no Excel (=, +, -, @). */
export function sanitizeCell(value: unknown): string {
  const s = value === null || value === undefined ? "" : value instanceof Date ? value.toISOString().slice(0, 10) : String(value)
  return /^[=+\-@\t\r]/.test(s) ? `'${s}` : s
}
