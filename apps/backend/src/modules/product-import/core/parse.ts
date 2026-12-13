import Papa from "papaparse"
// read-excel-file publica ESM e CommonJS; este backend é CommonJS, então usamos a build CJS.
const { readSheet } = require("read-excel-file/node") as typeof import("read-excel-file/node", { with: { "resolution-mode": "require" } })
import { cellToString } from "./normalize"

export type ParsedSheet = {
  headers: string[]
  /** Linhas de dados (sem o cabeçalho). `rowNumber` é o número da linha na planilha (cabeçalho = 1). */
  rows: { rowNumber: number; cells: Record<string, unknown> }[]
  format: "csv" | "xlsx"
  encoding?: "utf-8" | "windows-1252"
  delimiter?: string
}

export type ParseLimits = {
  maxBytes: number
  maxRows: number
}

export const DEFAULT_LIMITS: ParseLimits = {
  maxBytes: 15 * 1024 * 1024,
  maxRows: 10000,
}

export class ImportFileError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "ImportFileError"
  }
}

const XLSX_MAGIC = [0x50, 0x4b, 0x03, 0x04] // ZIP (formato do .xlsx)

function isZip(buf: Buffer) {
  return XLSX_MAGIC.every((b, i) => buf[i] === b)
}

/** Decodifica CSV: UTF-8 se válido; senão Windows-1252 (padrão do Excel no Brasil). */
function decodeText(buf: Buffer): { text: string; encoding: "utf-8" | "windows-1252" } {
  const withoutBom = buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf ? buf.subarray(3) : buf
  try {
    return { text: new TextDecoder("utf-8", { fatal: true }).decode(withoutBom), encoding: "utf-8" }
  } catch {
    return { text: new TextDecoder("windows-1252").decode(withoutBom), encoding: "windows-1252" }
  }
}

function dedupeHeaders(raw: string[]): string[] {
  const seen = new Map<string, number>()
  return raw.map((h, i) => {
    const base = h || `Coluna ${i + 1}`
    const count = seen.get(base) ?? 0
    seen.set(base, count + 1)
    return count ? `${base} (${count + 1})` : base
  })
}

function toSheet(matrix: unknown[][], format: ParsedSheet["format"], limits: ParseLimits): Omit<ParsedSheet, "encoding" | "delimiter"> {
  const firstIdx = matrix.findIndex((r) => r.some((c) => cellToString(c) !== ""))
  if (firstIdx < 0) {
    throw new ImportFileError("O arquivo está vazio.")
  }
  const headers = dedupeHeaders(matrix[firstIdx].map(cellToString))
  const rows: ParsedSheet["rows"] = []
  for (let i = firstIdx + 1; i < matrix.length; i++) {
    const r = matrix[i]
    if (!r.some((c) => cellToString(c) !== "")) continue
    if (rows.length >= limits.maxRows) {
      throw new ImportFileError(`O arquivo tem mais de ${limits.maxRows} linhas de dados. Divida em arquivos menores.`)
    }
    const cells: Record<string, unknown> = {}
    headers.forEach((h, c) => {
      cells[h] = r[c] ?? null
    })
    rows.push({ rowNumber: i + 1, cells })
  }
  if (!rows.length) {
    throw new ImportFileError("O arquivo tem cabeçalho, mas nenhuma linha de dados.")
  }
  return { headers, rows, format }
}

/** Detecta o separador pela linha de cabeçalho (o mais frequente fora de aspas). */
export function detectDelimiter(text: string): string {
  const header = (text.split(/\r?\n/).find((l) => l.trim() !== "") ?? "").replace(/"[^"]*"/g, "")
  const candidates = [";", ",", "\t", "|"]
  const counts = candidates.map((d) => header.split(d).length - 1)
  const best = counts.indexOf(Math.max(...counts))
  return counts[best] > 0 ? candidates[best] : ","
}

/** Lê CSV ou XLSX. O formato é detectado pelo conteúdo (assinatura), não pela extensão. */
export async function parseSpreadsheet(buf: Buffer, limits: ParseLimits = DEFAULT_LIMITS): Promise<ParsedSheet> {
  if (!buf?.length) {
    throw new ImportFileError("O arquivo está vazio.")
  }
  if (buf.length > limits.maxBytes) {
    throw new ImportFileError(`O arquivo excede o limite de ${Math.round(limits.maxBytes / 1024 / 1024)} MB.`)
  }

  if (isZip(buf)) {
    let data: unknown[][]
    try {
      data = (await readSheet(buf)) as unknown[][]
    } catch {
      throw new ImportFileError("Não foi possível ler o arquivo Excel. Ele pode estar corrompido ou protegido por senha.")
    }
    return toSheet(data, "xlsx", limits)
  }

  if (buf.subarray(0, 8).includes(0)) {
    throw new ImportFileError("Formato não suportado. Envie um arquivo .csv ou .xlsx.")
  }

  const { text, encoding } = decodeText(buf)
  const result = Papa.parse<string[]>(text, {
    delimiter: detectDelimiter(text),
    // Linhas vazias são mantidas aqui (e puladas em toSheet) para preservar a numeração original.
    skipEmptyLines: false,
  })
  const fatal = result.errors.find((e) => e.type === "Quotes")
  if (fatal) {
    throw new ImportFileError(`CSV malformado perto da linha ${(fatal.row ?? 0) + 1}: aspas não fechadas.`)
  }
  return { ...toSheet(result.data, "csv", limits), encoding, delimiter: result.meta.delimiter }
}
