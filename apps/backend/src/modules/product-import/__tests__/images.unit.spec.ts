/// <reference types="jest" />
import { readFileSync } from "node:fs"
import http from "node:http"
import type { AddressInfo } from "node:net"
import path from "node:path"
import {
  buildImportPlan,
  checkImage,
  detectImageType,
  matchZipFiles,
  parseImageCell,
  zipNameCandidates,
  type ColumnMapping,
  type ParsedSheet,
  type PlanContext,
} from "../core"
import {
  downloadOptionsFromEnv,
  isPublicAddress,
  safeDownload,
  UnsafeUrlError,
  type DownloadOptions,
} from "../images/safe-download"
import { readZipImages, ZipError } from "../images/zip"

const fx = (n: string) => path.join(__dirname, "fixtures", n)

describe("tipo real da imagem (magic bytes)", () => {
  it.each([
    ["foto.jpg", "image/jpeg"],
    ["foto.png", "image/png"],
    ["foto.webp", "image/webp"],
    ["foto.gif", "image/gif"],
  ])("%s → %s", (file, mime) => {
    expect(detectImageType(readFileSync(fx(file)))?.mime).toBe(mime)
  })

  it("não confia na extensão: texto, SVG e HTML são recusados", () => {
    expect(detectImageType(Buffer.from("isto nao e uma imagem, e texto"))).toBeNull()
    expect(detectImageType(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script/></svg>'))).toBeNull()
    expect(detectImageType(Buffer.from("<html><body>oi</body></html>"))).toBeNull()
  })

  it("lê dimensões e rejeita imagem corrompida ou grande demais", () => {
    const ok = checkImage(readFileSync(fx("foto.jpg")))
    expect(ok).toMatchObject({ ok: true, image: { width: 400, height: 400, mime: "image/jpeg" } })
    const truncated = readFileSync(fx("foto.png")).subarray(0, 16)
    expect(checkImage(truncated).ok).toBe(false)
    const big = checkImage(readFileSync(fx("foto.jpg")), { maxBytes: 100, maxSide: 1, maxPixels: 1, maxPerProduct: 1 })
    expect(big).toEqual({ ok: false, reason: expect.stringMatching(/maior que/) })
    const dims = checkImage(readFileSync(fx("foto.jpg")), { maxBytes: 1e9, maxSide: 100, maxPixels: 1e9, maxPerProduct: 1 })
    expect(dims).toEqual({ ok: false, reason: expect.stringMatching(/dimensões/) })
  })
})

describe("coluna Imagens", () => {
  it("separa URLs e nomes de arquivo", () => {
    expect(parseImageCell("https://cdn.exemplo.com/a.jpg | FOTO-1.JPG; fotos/b.png").refs).toEqual([
      { kind: "url", url: "https://cdn.exemplo.com/a.jpg" },
      { kind: "file", name: "foto-1.jpg" },
      { kind: "file", name: "b.png" },
    ])
  })

  it.each([
    ["javascript:alert(1)", /http/],
    ["file:///etc/passwd", /http/],
    ["ftp://x.com/a.jpg", /http/],
    ["https://user:senha@x.com/a.jpg", /usuário\/senha/],
    ["../../etc/passwd", /inválido/],
  ])("recusa %s", (cell, msg) => {
    expect(parseImageCell(cell).errors[0]).toMatch(msg)
  })
})

describe("associação por nome de arquivo", () => {
  it("SKU, sufixos de ordem e pastas", () => {
    expect(zipNameCandidates("CAM001.jpg")).toEqual([{ key: "cam001", index: 0 }])
    expect(zipNameCandidates("pasta/CAM001-2.jpg")[1]).toEqual({ key: "cam001", index: 2 })
    expect(zipNameCandidates("CAM001_3.png")[1]).toEqual({ key: "cam001", index: 3 })
    expect(zipNameCandidates("CAM001 (4).webp")[1]).toEqual({ key: "cam001", index: 4 })
  })

  it("prefere o nome exato (SKU que termina em número)", () => {
    const { byProduct } = matchZipFiles(["SKU-1.jpg", "SKU-1-2.jpg"], new Map([["p", ["SKU-1"]]]))
    expect(byProduct.get("p")).toEqual([
      { name: "sku-1.jpg", index: 0 },
      { name: "sku-1-2.jpg", index: 2 },
    ])
  })

  it("lista arquivos sem produto", () => {
    expect(matchZipFiles(["x.jpg"], new Map([["p", ["a"]]])).unmatched).toEqual(["x.jpg"])
  })
})

describe("plano com imagens", () => {
  const sheet = (rows: Record<string, string>[]): ParsedSheet => ({
    format: "csv",
    headers: Object.keys(rows[0]),
    rows: rows.map((cells, i) => ({ rowNumber: i + 2, cells })),
  })
  const mapping: ColumnMapping = { Nome: "title", SKU: "sku", Preço: "price", Imagens: "images" }
  const ctx = (zipFiles?: string[]): PlanContext => ({
    mode: "create",
    existingSkus: new Map(),
    existingHandles: new Map(),
    categories: [],
    collections: [],
    zipFiles,
  })

  it("junta coluna + ZIP automático, principal primeiro, e avisa sobre faltantes", () => {
    const plan = buildImportPlan(
      sheet([
        { Nome: "Produto A", SKU: "IMG-A", Preço: "10", Imagens: "https://cdn.x.com/a.jpg | nao-existe.jpg" },
        { Nome: "Produto B", SKU: "IMG-B", Preço: "10", Imagens: "" },
      ]),
      mapping,
      ctx(["img-a-2.png", "img-a.jpg", "produto-b (1).webp", "sobra.png"])
    )
    expect(plan.products[0].images).toEqual([
      { kind: "url", url: "https://cdn.x.com/a.jpg" },
      { kind: "file", name: "img-a.jpg" },
      { kind: "file", name: "img-a-2.png" },
    ])
    expect(plan.products[1].images).toEqual([{ kind: "file", name: "produto-b (1).webp" }])
    expect(plan.rows[0].warnings.map((w) => w.message)).toContain('imagem "nao-existe.jpg" não está no ZIP')
    expect(plan.unmatchedImages).toEqual(["sobra.png"])
    expect(plan.summary.images).toBe(4)
  })

  it("arquivo citado sem ZIP enviado vira aviso; URL perigosa vira erro", () => {
    const plan = buildImportPlan(
      sheet([
        { Nome: "Produto A", SKU: "A1", Preço: "10", Imagens: "foto.jpg" },
        { Nome: "Produto B", SKU: "B1", Preço: "10", Imagens: "file:///etc/passwd" },
      ]),
      mapping,
      ctx()
    )
    expect(plan.rows[0].warnings.map((w) => w.message)).toContainEqual(expect.stringMatching(/envie o ZIP/))
    expect(plan.rows[1].status).toBe("invalid")
    expect(plan.products).toHaveLength(1)
  })
})

describe("ZIP seguro", () => {
  it("aceita só imagens reais, ignora lixo do sistema e explica cada rejeição", async () => {
    const got: string[] = []
    const res = await readZipImages(fx("imagens.zip"), async (name) => void got.push(name))
    expect(got.sort()).toEqual(["capa-c.jpg", "copia.jpg", "img-a-2.png", "img-a.jpg", "produto-b (1).webp", "sem-dono.png"])
    const rejected = Object.fromEntries(res.filter((r) => !r.ok).map((r) => [r.name, r.reason]))
    expect(rejected["falso.jpg"]).toMatch(/não é uma imagem/)
    expect(rejected["vetor.svg"]).toMatch(/não é uma imagem/)
    expect(rejected["leia-me.txt"]).toMatch(/não é uma imagem/)
    expect(Object.keys(rejected).some((n) => n.includes("MACOSX"))).toBe(false)
  })

  it("zip-slip (../) recusa o ZIP sem gravar nada", async () => {
    const got: string[] = []
    await expect(readZipImages(fx("slip.zip"), async (n) => void got.push(n))).rejects.toBeInstanceOf(ZipError)
  })

  it("link simbólico é rejeitado", async () => {
    const res = await readZipImages(fx("symlink.zip"), async () => undefined)
    expect(res.find((r) => r.name === "link.png")).toMatchObject({ ok: false, reason: expect.stringMatching(/link simbólico/) })
    expect(res.find((r) => r.name === "ok.png")?.ok).toBe(true)
  })

  it("arquivo enorme (zip bomb) é rejeitado sem estourar memória; limite de arquivos", async () => {
    const res = await readZipImages(fx("gigante.zip"), async () => undefined)
    expect(res.find((r) => r.name === "gigante.png")).toMatchObject({ ok: false, reason: expect.stringMatching(/maior que/) })
    await expect(
      readZipImages(fx("imagens.zip"), async () => undefined, {
        maxZipBytes: 1e9,
        maxFiles: 2,
        maxImageBytes: 1e7,
        maxTotalBytes: 1e9,
      })
    ).rejects.toThrow(/mais de 2 arquivos/)
    await expect(
      readZipImages(fx("imagens.zip"), async () => undefined, {
        maxZipBytes: 1e9,
        maxFiles: 100,
        maxImageBytes: 1e7,
        maxTotalBytes: 5000,
      })
    ).rejects.toThrow(/descompactado/)
  })

  it("arquivo que não é ZIP", async () => {
    await expect(readZipImages(fx("foto.png"), async () => undefined)).rejects.toThrow(/ZIP inválido/)
  })
})

describe("SSRF", () => {
  it.each([
    ["127.0.0.1", false],
    ["10.0.0.5", false],
    ["172.16.3.4", false],
    ["192.168.0.10", false],
    ["169.254.169.254", false],
    ["100.64.0.1", false],
    ["0.0.0.0", false],
    ["::1", false],
    ["::ffff:127.0.0.1", false],
    ["::ffff:169.254.169.254", false],
    ["fc00::1", false],
    ["fe80::1", false],
    ["8.8.8.8", true],
    ["2001:4860:4860::8888", true],
  ])("%s público? %s", (ip, expected) => {
    expect(isPublicAddress(ip)).toBe(expected)
  })

  let server: http.Server
  let base: string
  let port: number
  const png = readFileSync(fx("foto.png"))
  beforeAll(async () => {
    server = http.createServer((req, res) => {
      if (req.url === "/img.png") return res.end(png)
      if (req.url === "/para-localhost") return res.writeHead(302, { location: `http://localhost:${port}/img.png` }).end()
      if (req.url === "/para-metadados") return res.writeHead(301, { location: "http://169.254.169.254/latest/meta-data" }).end()
      if (req.url === "/loop") return res.writeHead(302, { location: "/loop" }).end()
      if (req.url === "/grande") return res.end(Buffer.alloc(2048))
      if (req.url === "/lento") return setTimeout(() => res.end(png), 2000)
      res.writeHead(404).end()
    })
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r))
    port = (server.address() as AddressInfo).port
    base = `http://127.0.0.1:${port}`
  })
  afterAll(() => new Promise((r) => server.close(r)))

  const opts = (o: Partial<DownloadOptions> = {}): DownloadOptions => ({
    maxBytes: 1024 * 1024,
    timeoutMs: 1000,
    maxRedirects: 3,
    allowedHosts: [],
    ...o,
  })

  it("bloqueia rede interna por padrão (IP, localhost, metadados de nuvem, porta)", async () => {
    await expect(safeDownload(`${base}/img.png`, opts())).rejects.toBeInstanceOf(UnsafeUrlError)
    await expect(safeDownload(`http://localhost/img.png`, opts())).rejects.toBeInstanceOf(UnsafeUrlError)
    await expect(safeDownload("http://169.254.169.254/latest/meta-data", opts())).rejects.toBeInstanceOf(UnsafeUrlError)
    await expect(safeDownload("http://[::1]/x", opts())).rejects.toBeInstanceOf(UnsafeUrlError)
    await expect(safeDownload("http://2130706433/x", opts())).rejects.toBeInstanceOf(UnsafeUrlError) // 127.0.0.1 em decimal
    await expect(safeDownload("https://example.com:8443/x.png", opts())).rejects.toThrow(/porta/)
    await expect(safeDownload("file:///etc/passwd", opts())).rejects.toThrow(/http/)
  })

  it("host liberado (só dev/teste) baixa; redirecionamento para rede interna é bloqueado", async () => {
    const trusted = opts({ allowedHosts: ["127.0.0.1"] })
    expect((await safeDownload(`${base}/img.png`, trusted)).equals(png)).toBe(true)
    await expect(safeDownload(`${base}/para-localhost`, trusted)).rejects.toBeInstanceOf(UnsafeUrlError)
    await expect(safeDownload(`${base}/para-metadados`, trusted)).rejects.toBeInstanceOf(UnsafeUrlError)
    await expect(safeDownload(`${base}/loop`, trusted)).rejects.toThrow(/redirecionamentos/)
  })

  it("limites de tamanho, tempo e status", async () => {
    const trusted = opts({ allowedHosts: ["127.0.0.1"] })
    await expect(safeDownload(`${base}/grande`, { ...trusted, maxBytes: 1000 })).rejects.toThrow(/maior que/)
    await expect(safeDownload(`${base}/lento`, { ...trusted, timeoutMs: 300 })).rejects.toThrow(/tempo esgotado/)
    await expect(safeDownload(`${base}/nao-tem`, trusted)).rejects.toThrow(/404/)
  })

  it("lista de hosts liberados é ignorada em produção", async () => {
    const prev = { env: process.env.NODE_ENV, hosts: process.env.PRODUCT_IMPORT_URL_ALLOWED_HOSTS }
    process.env.PRODUCT_IMPORT_URL_ALLOWED_HOSTS = "127.0.0.1"
    process.env.NODE_ENV = "production"
    expect(downloadOptionsFromEnv().allowedHosts).toEqual([])
    process.env.NODE_ENV = "test"
    expect(downloadOptionsFromEnv().allowedHosts).toEqual(["127.0.0.1"])
    process.env.NODE_ENV = prev.env
    process.env.PRODUCT_IMPORT_URL_ALLOWED_HOSTS = prev.hosts
  })
})
