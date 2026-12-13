/**
 * Download de imagem por URL com proteção contra SSRF.
 * - Só http/https, portas 80/443, sem usuário/senha na URL.
 * - O IP é validado DEPOIS da resolução DNS e a conexão usa esse mesmo IP
 *   (evita DNS rebinding). IPs privados, loopback, link-local (169.254.x, metadados
 *   de nuvem), multicast e reservados são bloqueados, inclusive IPv4 dentro de IPv6.
 * - Redirecionamentos são seguidos manualmente (máx. 3) e revalidados.
 * - Tempo e tamanho máximos.
 */
import dns from "node:dns"
import http from "node:http"
import https from "node:https"
import type { LookupFunction } from "node:net"
import ipaddr from "ipaddr.js"

export class UnsafeUrlError extends Error {}

export type DownloadOptions = {
  maxBytes: number
  timeoutMs: number
  maxRedirects: number
  /** Hosts liberados da checagem de rede interna. Ignorado em produção. Só para dev/teste. */
  allowedHosts: string[]
}

export function downloadOptionsFromEnv(): DownloadOptions {
  const isProd = process.env.NODE_ENV === "production"
  return {
    maxBytes: Number(process.env.PRODUCT_IMPORT_IMAGE_MAX_MB || 10) * 1024 * 1024,
    timeoutMs: Number(process.env.PRODUCT_IMPORT_URL_TIMEOUT_MS || 15000),
    maxRedirects: 3,
    allowedHosts: isProd
      ? []
      : (process.env.PRODUCT_IMPORT_URL_ALLOWED_HOSTS || "")
          .split(",")
          .map((h) => h.trim().toLowerCase())
          .filter(Boolean),
  }
}

/** Só endereços públicos (unicast global) são permitidos. */
export function isPublicAddress(ip: string): boolean {
  if (!ipaddr.isValid(ip)) return false
  return ipaddr.process(ip).range() === "unicast"
}

const safeLookup: LookupFunction = (hostname, options, callback) => {
  dns.lookup(hostname, { all: true, family: options.family as number | undefined }, (error, addresses) => {
    if (error) return callback(error, "", 4)
    const blocked = addresses.find((a) => !isPublicAddress(a.address))
    if (blocked || !addresses.length) {
      return callback(new UnsafeUrlError(`endereço não permitido para ${hostname}`), "", 4)
    }
    if (options.all) return (callback as unknown as (e: null, a: dns.LookupAddress[]) => void)(null, addresses)
    callback(null, addresses[0].address, addresses[0].family)
  })
}

function checkUrl(raw: string, opts: DownloadOptions): { url: URL; trusted: boolean } {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    throw new UnsafeUrlError("URL inválida")
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new UnsafeUrlError("só http/https são aceitos")
  if (url.username || url.password) throw new UnsafeUrlError("URL com usuário/senha não é permitida")
  const host = url.hostname.replace(/^\[|\]$/g, "").toLowerCase()
  const trusted = opts.allowedHosts.includes(host)
  if (!trusted) {
    if (url.port && !["80", "443"].includes(url.port)) throw new UnsafeUrlError(`porta ${url.port} não permitida`)
    if (ipaddr.isValid(host) && !isPublicAddress(host)) throw new UnsafeUrlError("endereço não permitido")
    if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".internal") || host.endsWith(".local")) {
      throw new UnsafeUrlError("endereço não permitido")
    }
  }
  return { url, trusted }
}

function requestOnce(url: URL, trusted: boolean, opts: DownloadOptions, deadline: number) {
  return new Promise<{ status: number; location?: string; body?: Buffer }>((resolve, reject) => {
    const lib = url.protocol === "https:" ? https : http
    const remaining = Math.max(1, deadline - Date.now())
    const req = lib.get(
      url,
      {
        lookup: trusted ? undefined : safeLookup,
        timeout: remaining,
        headers: { "user-agent": "loja-importador/1.0", accept: "image/*" },
        signal: AbortSignal.timeout(remaining),
      },
      (res) => {
        const status = res.statusCode ?? 0
        if (status >= 300 && status < 400 && res.headers.location) {
          res.resume()
          return resolve({ status, location: res.headers.location })
        }
        if (status !== 200) {
          res.resume()
          return reject(new Error(`servidor respondeu ${status}`))
        }
        const declared = Number(res.headers["content-length"] || 0)
        if (declared > opts.maxBytes) {
          res.destroy()
          return reject(new Error(`imagem maior que ${Math.round(opts.maxBytes / 1024 / 1024)} MB`))
        }
        const chunks: Buffer[] = []
        let size = 0
        res.on("data", (c: Buffer) => {
          size += c.length
          if (size > opts.maxBytes) {
            res.destroy()
            reject(new Error(`imagem maior que ${Math.round(opts.maxBytes / 1024 / 1024)} MB`))
          } else chunks.push(c)
        })
        res.on("end", () => resolve({ status, body: Buffer.concat(chunks) }))
        res.on("error", reject)
      }
    )
    req.on("timeout", () => req.destroy(new Error("tempo esgotado ao baixar a imagem")))
    req.on("error", (e) => reject(e.name === "AbortError" ? new Error("tempo esgotado ao baixar a imagem") : e))
  })
}

export async function safeDownload(raw: string, opts: DownloadOptions = downloadOptionsFromEnv()): Promise<Buffer> {
  const deadline = Date.now() + opts.timeoutMs
  let current = raw
  for (let i = 0; i <= opts.maxRedirects; i++) {
    const { url, trusted } = checkUrl(current, opts)
    const res = await requestOnce(url, trusted, opts, deadline)
    if (res.body) return res.body
    current = new URL(res.location!, url).toString()
  }
  throw new UnsafeUrlError("redirecionamentos demais")
}
