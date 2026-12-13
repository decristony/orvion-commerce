/**
 * Regras puras de imagens do importador (sem rede, sem disco):
 * tipo real pelo conteúdo (magic bytes), dimensões, referências na planilha
 * e associação de arquivos do ZIP por SKU/handle.
 */
import { createHash } from "node:crypto"
import { imageSize } from "image-size"

export type ImageType = { mime: string; ext: string }

export const IMAGE_LIMITS = {
  maxBytes: Number(process.env.PRODUCT_IMPORT_IMAGE_MAX_MB || 10) * 1024 * 1024,
  maxSide: 10000,
  maxPixels: 60_000_000,
  maxPerProduct: 20,
}

/** Detecta o tipo pelo conteúdo. SVG não é aceito (pode conter script). */
export function detectImageType(buf: Uint8Array): ImageType | null {
  const b = Buffer.from(buf.buffer, buf.byteOffset, buf.byteLength)
  if (b.length < 12) return null
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { mime: "image/jpeg", ext: "jpg" }
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return { mime: "image/png", ext: "png" }
  }
  const head = b.subarray(0, 6).toString("latin1")
  if (head === "GIF87a" || head === "GIF89a") return { mime: "image/gif", ext: "gif" }
  if (b.subarray(0, 4).toString("latin1") === "RIFF" && b.subarray(8, 12).toString("latin1") === "WEBP") {
    return { mime: "image/webp", ext: "webp" }
  }
  if (b.subarray(4, 8).toString("latin1") === "ftyp" && ["avif", "avis"].includes(b.subarray(8, 12).toString("latin1"))) {
    return { mime: "image/avif", ext: "avif" }
  }
  return null
}

export type CheckedImage = ImageType & { width: number; height: number; size: number; hash: string }

/** Valida uma imagem. Retorna o motivo em português se for rejeitada. */
export function checkImage(buf: Buffer, limits = IMAGE_LIMITS): { ok: true; image: CheckedImage } | { ok: false; reason: string } {
  if (buf.length > limits.maxBytes) {
    return { ok: false, reason: `imagem maior que ${Math.round(limits.maxBytes / 1024 / 1024)} MB` }
  }
  const type = detectImageType(buf)
  if (!type) return { ok: false, reason: "não é uma imagem válida (aceitos: JPEG, PNG, WebP, GIF, AVIF)" }
  let width = 0
  let height = 0
  try {
    const dim = imageSize(buf)
    width = dim.width ?? 0
    height = dim.height ?? 0
  } catch {
    return { ok: false, reason: "imagem corrompida ou incompleta" }
  }
  if (!width || !height) return { ok: false, reason: "não foi possível ler as dimensões da imagem" }
  if (width > limits.maxSide || height > limits.maxSide || width * height > limits.maxPixels) {
    return { ok: false, reason: `dimensões grandes demais (${width}×${height})` }
  }
  return {
    ok: true,
    image: { ...type, width, height, size: buf.length, hash: createHash("sha256").update(buf).digest("hex") },
  }
}

export type ImageRef = { kind: "url"; url: string } | { kind: "file"; name: string }

/** Nome de arquivo como chave de comparação: sem pasta, minúsculo. */
export function fileKey(name: string) {
  return name.replace(/\\/g, "/").split("/").pop()!.trim().toLowerCase()
}

/**
 * Lê a célula "Imagens": várias referências separadas por | , ; ou quebra de linha.
 * Cada uma é uma URL http(s) ou o nome de um arquivo do ZIP.
 */
export function parseImageCell(cell: string): { refs: ImageRef[]; errors: string[] } {
  const refs: ImageRef[] = []
  const errors: string[] = []
  const tokens = cell
    .split(/[|;,\n\r]+/)
    .map((t) => t.trim())
    .filter(Boolean)
  for (const t of tokens) {
    if (/^[a-z][a-z0-9+.-]*:/i.test(t)) {
      let u: URL
      try {
        u = new URL(t)
      } catch {
        errors.push(`URL de imagem inválida: "${t.slice(0, 80)}"`)
        continue
      }
      if (u.protocol !== "http:" && u.protocol !== "https:") {
        errors.push(`URL de imagem precisa começar com http:// ou https:// ("${t.slice(0, 80)}")`)
      } else if (u.username || u.password) {
        errors.push("URL de imagem com usuário/senha não é permitida")
      } else {
        refs.push({ kind: "url", url: u.toString() })
      }
    } else if (/[\\/]/.test(t) && /^\.|\/\.\.|^\.\.|^[\\/]/.test(t)) {
      errors.push(`nome de arquivo inválido: "${t.slice(0, 80)}"`)
    } else {
      refs.push({ kind: "file", name: fileKey(t) })
    }
  }
  return { refs, errors }
}

/**
 * Chave de associação de um arquivo do ZIP: "CAM001.jpg" → [cam001, 0];
 * "CAM001-2.jpg", "CAM001_2.png", "CAM001 (2).jpg" → [cam001, 2].
 * Retorna candidatas em ordem de preferência (nome exato primeiro).
 */
export function zipNameCandidates(name: string): { key: string; index: number }[] {
  const base = fileKey(name).replace(/\.[a-z0-9]{2,5}$/, "")
  const out = [{ key: base, index: 0 }]
  const m = base.match(/^(.+?)(?:[-_ .]|\s?\()(\d{1,3})\)?$/)
  if (m) out.push({ key: m[1].trim(), index: Number(m[2]) })
  return out
}

/**
 * Associa arquivos do ZIP a produtos pelas chaves (SKUs e handle de cada produto).
 * Retorna, por produto, os arquivos ordenados (sem sufixo = principal).
 */
export function matchZipFiles(names: string[], productKeys: Map<string, string[]>) {
  const owner = new Map<string, string>() // chave → produto
  for (const [product, keys] of productKeys) for (const k of keys) if (!owner.has(k.toLowerCase())) owner.set(k.toLowerCase(), product)
  const byProduct = new Map<string, { name: string; index: number }[]>()
  const unmatched: string[] = []
  for (const name of names) {
    const hit = zipNameCandidates(name).find((c) => owner.has(c.key))
    if (!hit) {
      unmatched.push(name)
      continue
    }
    const p = owner.get(hit.key)!
    const list = byProduct.get(p) ?? []
    list.push({ name: fileKey(name), index: hit.index })
    byProduct.set(p, list)
  }
  for (const list of byProduct.values()) list.sort((a, b) => a.index - b.index || a.name.localeCompare(b.name))
  return { byProduct, unmatched }
}
