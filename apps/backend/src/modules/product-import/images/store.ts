import type { MedusaContainer } from "@medusajs/framework/types"
import { MedusaError, Modules } from "@medusajs/framework/utils"
import { PRODUCT_IMPORT_MODULE } from ".."
import { checkImage, type CheckedImage, type PlannedProduct } from "../core"
import type ProductImportModuleService from "../service"
import { safeDownload } from "./safe-download"
import { readZipImages } from "./zip"

export type JobImage = {
  name: string
  url: string
  file_id: string
  hash: string
  mime: string
  width: number
  height: number
  size: number
}
export type JobImages = { files: JobImage[]; rejected: { name: string; reason: string }[]; zip_name: string }

/** Envia a imagem para o armazenamento da loja (S3 em produção). Nome gerado, nunca o do usuário. */
export async function uploadImage(container: MedusaContainer, image: CheckedImage, content: Buffer) {
  const fileModule = container.resolve(Modules.FILE)
  const [file] = await fileModule.createFiles([
    {
      filename: `produtos/${image.hash.slice(0, 24)}.${image.ext}`,
      mimeType: image.mime,
      content: content.toString("base64"),
      access: "public",
    },
  ])
  return { id: file.id, url: file.url }
}

async function deleteFiles(container: MedusaContainer, images: JobImages | null) {
  const ids = [...new Set((images?.files ?? []).map((f) => f.file_id))]
  if (ids.length) await container.resolve(Modules.FILE).deleteFiles(ids).catch(() => undefined)
}

/** Lê o ZIP, valida e envia as imagens; substitui um ZIP anterior do mesmo rascunho. */
export async function attachZip(container: MedusaContainer, jobId: string, zipPath: string, zipName: string) {
  const service: ProductImportModuleService = container.resolve(PRODUCT_IMPORT_MODULE)
  const job = await service.retrieveImportJob(jobId)
  if (job.status !== "draft") {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Só é possível enviar imagens antes de confirmar a importação.")
  }
  const files: JobImage[] = []
  const byHash = new Map<string, { id: string; url: string }>()
  let entries: Awaited<ReturnType<typeof readZipImages>> = []
  try {
    entries = await readZipImages(zipPath, async (name, image, content) => {
      let stored = byHash.get(image.hash)
      if (!stored) {
        stored = await uploadImage(container, image, content)
        byHash.set(image.hash, stored)
      }
      files.push({
        name,
        url: stored.url,
        file_id: stored.id,
        hash: image.hash,
        mime: image.mime,
        width: image.width,
        height: image.height,
        size: image.size,
      })
    })
  } catch (e) {
    // Falha no meio: remove o que já foi enviado deste ZIP
    await deleteFiles(container, { files, rejected: [], zip_name: zipName })
    throw e
  }
  await deleteFiles(container, job.images as JobImages | null)
  const images: JobImages = {
    files,
    rejected: entries.filter((e) => !e.ok).map((e) => ({ name: e.name, reason: e.reason ?? "rejeitado" })),
    zip_name: zipName.slice(0, 255),
  }
  await service.updateImportJobs({ id: jobId, images: images as unknown as Record<string, unknown> })
  return images
}

export async function removeZip(container: MedusaContainer, jobId: string) {
  const service: ProductImportModuleService = container.resolve(PRODUCT_IMPORT_MODULE)
  const job = await service.retrieveImportJob(jobId)
  if (job.status !== "draft") {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Só é possível remover imagens antes de confirmar a importação.")
  }
  await deleteFiles(container, job.images as JobImages | null)
  await service.updateImportJobs({ id: jobId, images: null })
}

export async function deleteJobFiles(container: MedusaContainer, images: unknown) {
  await deleteFiles(container, images as JobImages | null)
}

/**
 * Prefixos de URL do próprio armazenamento da loja (S3 ou pasta local em dev).
 * Imagens já hospedadas aqui (ex.: enviadas pelo formulário de cadastro) são usadas
 * como estão, sem novo download.
 */
export function ownStoragePrefixes(): string[] {
  const list = [
    process.env.S3_FILE_URL,
    process.env.MEDUSA_BACKEND_URL ? `${process.env.MEDUSA_BACKEND_URL.replace(/\/$/, "")}/static` : undefined,
    ...(process.env.PRODUCT_IMPORT_OWN_FILE_URL_PREFIXES || "").split(","),
  ]
  return list.map((s) => (s ?? "").trim().replace(/\/?$/, "/")).filter((s) => s.length > 1)
}

/**
 * Resolve as imagens de um produto em URLs do armazenamento da loja.
 * URLs externas são baixadas com proteção SSRF, validadas e reenviadas (cache por URL).
 * Falha de imagem não derruba o produto: vira aviso no relatório.
 */
export class ImageResolver {
  private cache = new Map<string, Promise<{ url: string } | { error: string }>>()
  private files: Map<string, JobImage>
  private own = ownStoragePrefixes()

  constructor(
    private container: MedusaContainer,
    images: JobImages | null
  ) {
    this.files = new Map((images?.files ?? []).map((f) => [f.name, f]))
  }

  private fetch(url: string) {
    let p = this.cache.get(url)
    if (!p) {
      p = (async () => {
        try {
          const content = await safeDownload(url)
          const checked = checkImage(content)
          if (!checked.ok) return { error: checked.reason }
          return { url: (await uploadImage(this.container, checked.image, content)).url }
        } catch (e) {
          return { error: e instanceof Error ? e.message : String(e) }
        }
      })()
      this.cache.set(url, p)
    }
    return p
  }

  async resolve(p: PlannedProduct): Promise<{ urls: string[]; warnings: string[] }> {
    const urls: string[] = []
    const warnings: string[] = []
    for (const ref of p.images ?? []) {
      if (ref.kind === "file") {
        const f = this.files.get(ref.name)
        if (f) urls.push(f.url)
        else warnings.push(`imagem "${ref.name}" não encontrada no ZIP`)
      } else if (this.own.some((prefix) => ref.url.startsWith(prefix))) {
        urls.push(ref.url)
      } else {
        const r = await this.fetch(ref.url)
        if ("url" in r) urls.push(r.url)
        else warnings.push(`imagem ${ref.url.slice(0, 120)}: ${r.error}`)
      }
    }
    return { urls: [...new Set(urls)], warnings }
  }
}
