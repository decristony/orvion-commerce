/**
 * Leitura segura de ZIP de imagens.
 * - Nada é gravado em disco com o nome vindo do ZIP (sem zip-slip): só lemos o conteúdo.
 * - Nomes com "..", caminhos absolutos e links simbólicos são rejeitados.
 * - Limites de quantidade de arquivos, tamanho por arquivo e total descompactado
 *   são contados nos bytes realmente lidos (não confia no cabeçalho → protege de zip bomb).
 */
import yauzl from "yauzl"
import { checkImage, fileKey, type CheckedImage } from "../core/images"

export const ZIP_LIMITS = {
  maxZipBytes: Number(process.env.PRODUCT_IMPORT_ZIP_MAX_MB || 200) * 1024 * 1024,
  maxFiles: Number(process.env.PRODUCT_IMPORT_ZIP_MAX_FILES || 2000),
  maxImageBytes: Number(process.env.PRODUCT_IMPORT_IMAGE_MAX_MB || 10) * 1024 * 1024,
  maxTotalBytes: Number(process.env.PRODUCT_IMPORT_ZIP_MAX_UNCOMPRESSED_MB || 1024) * 1024 * 1024,
}

export class ZipError extends Error {}

export type ZipEntryResult =
  | { name: string; ok: true; image: CheckedImage; content: Buffer }
  | { name: string; ok: false; reason: string }

const IGNORED = (name: string) =>
  name.startsWith("__MACOSX/") || /(^|\/)\._/.test(name) || /(^|\/)(thumbs\.db|\.ds_store|desktop\.ini)$/i.test(name)

function readEntry(zip: yauzl.ZipFile, entry: yauzl.Entry, max: number): Promise<Buffer | "too-big"> {
  return new Promise((resolve, reject) => {
    zip.openReadStream(entry, (err, stream) => {
      if (err || !stream) return reject(err ?? new Error("falha ao ler arquivo do ZIP"))
      const chunks: Buffer[] = []
      let size = 0
      stream.on("data", (c: Buffer) => {
        size += c.length
        if (size > max) {
          stream.destroy()
          resolve("too-big")
        } else chunks.push(c)
      })
      stream.on("end", () => resolve(Buffer.concat(chunks)))
      stream.on("error", reject)
    })
  })
}

/**
 * Percorre o ZIP e chama `onImage` para cada imagem válida (em sequência, sem guardar tudo em memória).
 * Retorna o resultado por arquivo (aceito ou rejeitado com motivo).
 */
export async function readZipImages(
  path: string,
  onImage: (name: string, image: CheckedImage, content: Buffer) => Promise<void>,
  limits = ZIP_LIMITS
): Promise<{ name: string; ok: boolean; reason?: string }[]> {
  let zip: yauzl.ZipFile
  try {
    zip = await yauzl.openPromise(path, { lazyEntries: true, autoClose: false, validateEntrySizes: true, strictFileNames: false })
  } catch {
    throw new ZipError("arquivo ZIP inválido ou corrompido")
  }
  const results: { name: string; ok: boolean; reason?: string }[] = []
  const seen = new Set<string>()
  let total = 0
  let count = 0
  try {
    for (;;) {
      const entry = await new Promise<yauzl.Entry | null>((resolve, reject) => {
        const onEntry = (e: yauzl.Entry) => {
          zip.off("end", onEnd)
          zip.off("error", onErr)
          resolve(e)
        }
        const onEnd = () => {
          zip.off("entry", onEntry)
          zip.off("error", onErr)
          resolve(null)
        }
        const onErr = (e: Error) => {
          zip.off("entry", onEntry)
          zip.off("end", onEnd)
          reject(e)
        }
        zip.once("entry", onEntry)
        zip.once("end", onEnd)
        zip.once("error", onErr)
        zip.readEntry()
      })
      if (!entry) break
      const raw = entry.fileName
      if (raw.endsWith("/") || IGNORED(raw)) continue
      count++
      if (count > limits.maxFiles) throw new ZipError(`o ZIP tem mais de ${limits.maxFiles} arquivos`)

      const name = fileKey(raw)
      const reject = (reason: string) => results.push({ name: raw.slice(0, 255), ok: false, reason })
      const mode = (entry.externalFileAttributes >>> 16) & 0o170000
      if (raw.split(/[\\/]/).includes("..") || /^([a-z]:)?[\\/]/i.test(raw)) {
        reject("caminho inválido no ZIP (tentativa de sair da pasta)")
        continue
      }
      if (mode === 0o120000) {
        reject("link simbólico não é permitido")
        continue
      }
      if (entry.generalPurposeBitFlag & 0x1) {
        reject("arquivo protegido por senha")
        continue
      }
      if (seen.has(name)) {
        reject(`nome repetido no ZIP ("${name}")`)
        continue
      }
      if (entry.uncompressedSize > limits.maxImageBytes) {
        reject(`imagem maior que ${Math.round(limits.maxImageBytes / 1024 / 1024)} MB`)
        continue
      }
      let content: Buffer | "too-big"
      try {
        content = await readEntry(zip, entry, limits.maxImageBytes)
      } catch {
        reject("arquivo corrompido dentro do ZIP")
        continue
      }
      if (content === "too-big") {
        reject(`imagem maior que ${Math.round(limits.maxImageBytes / 1024 / 1024)} MB`)
        continue
      }
      total += content.length
      if (total > limits.maxTotalBytes) {
        throw new ZipError(`conteúdo descompactado passa de ${Math.round(limits.maxTotalBytes / 1024 / 1024)} MB`)
      }
      const checked = checkImage(content)
      if (!checked.ok) {
        reject(checked.reason)
        continue
      }
      seen.add(name)
      await onImage(name, checked.image, content)
      results.push({ name, ok: true })
    }
  } catch (e) {
    if (e instanceof ZipError) throw e
    throw new ZipError(`erro ao ler o ZIP: ${e instanceof Error ? e.message : e}`)
  } finally {
    zip.close()
  }
  return results
}
