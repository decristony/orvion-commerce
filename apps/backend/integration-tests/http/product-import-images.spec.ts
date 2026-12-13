import { readFileSync } from "node:fs"
import http from "node:http"
import type { AddressInfo } from "node:net"
import path from "node:path"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import type { AxiosInstance } from "axios"
import { bootstrapStore, createAdmin } from "../helpers"

jest.setTimeout(300 * 1000)

// Só em teste: libera o servidor local de imagens (em produção esta lista é ignorada).
process.env.PRODUCT_IMPORT_URL_ALLOWED_HOSTS = "127.0.0.1"

type Headers = { headers: Record<string, string> }
type HttpError = { response: { status: number; data: Record<string, unknown> } }
const fail = (e: HttpError) => e.response
const fx = (n: string) => path.resolve(__dirname, "../../src/modules/product-import/__tests__/fixtures", n)

function send(api: AxiosInstance, admin: Headers, url: string, content: Buffer | string, name: string, fields: Record<string, string> = {}) {
  const form = new FormData()
  form.append("file", new Blob([new Uint8Array(typeof content === "string" ? Buffer.from(content, "utf8") : content)]), name)
  for (const [k, v] of Object.entries(fields)) form.append(k, v)
  return api.post(url, form, admin)
}

async function waitJob(api: AxiosInstance, admin: Headers, id: string) {
  for (let i = 0; i < 600; i++) {
    const { data } = await api.get(`/admin/product-import/${id}`, admin)
    if (["completed", "completed_with_errors", "failed"].includes(data.import.status)) return data.import
    await new Promise((r) => setTimeout(r, 300))
  }
  throw new Error("timeout")
}

medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    let admin: Headers
    let server: http.Server
    let remote: string
    const png = readFileSync(fx("foto.png"))

    beforeAll(async () => {
      await bootstrapStore(getContainer())
      admin = await createAdmin(api, getContainer())
      server = http.createServer((req, res) => {
        const pathname = new URL(req.url ?? "/", "http://x").pathname
        if (pathname === "/remota.png") return res.end(png)
        if (pathname === "/pagina") return res.end("<html>não é imagem</html>")
        res.writeHead(404).end()
      })
      await new Promise<void>((r) => server.listen(0, "127.0.0.1", r))
      remote = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
    })
    afterAll(() => new Promise((r) => server.close(r)))

    const product = async (sku: string) => {
      const { data } = await api.get(`/admin/products?q=${sku}&fields=id,handle,thumbnail,images.url,variants.sku`, admin)
      return data.products.find((p: { variants: { sku: string }[] }) => p.variants.some((v) => v.sku === sku))
    }

    it("ZIP + URLs: associa por SKU/handle/coluna, valida conteúdo, bloqueia SSRF e reporta", async () => {
      const csv = [
        "Nome;SKU;Preço;Imagens",
        "Produto A;IMG-A;10;",
        "Produto B;IMG-B;10;",
        `Produto C;IMG-C;10;capa-c.jpg | ${remote}/remota.png`,
        "Produto D;IMG-D;10;http://169.254.169.254/latest/meta-data/x.png",
        `Produto E;IMG-E;10;${remote}/pagina`,
      ].join("\n")
      const prev = await send(api, admin, "/admin/product-import", csv, "produtos.csv")
      expect(prev.status).toBe(201)
      expect(prev.data.mapping.Imagens).toBe("images")
      const id = prev.data.job.id

      const withZip = await send(api, admin, `/admin/product-import/${id}/images`, readFileSync(fx("imagens.zip")), "fotos.zip")
      expect(withZip.status).toBe(200)
      expect(withZip.data.images.accepted).toBe(6)
      expect(withZip.data.images.rejected.map((r: { name: string }) => r.name).sort()).toEqual(["falso.jpg", "leia-me.txt", "vetor.svg"])
      expect(withZip.data.images.unmatched.sort()).toEqual(["copia.jpg", "sem-dono.png"])
      const changes = Object.fromEntries(withZip.data.changes.map((c: { handle: string; images: string[] }) => [c.handle, c.images]))
      expect(changes["produto-a"]).toEqual(["img-a.jpg", "img-a-2.png"])
      expect(changes["produto-b"]).toEqual(["produto-b (1).webp"])
      expect(changes["produto-c"]).toEqual(["capa-c.jpg", `${remote}/remota.png`])

      await api.post(`/admin/product-import/${id}/confirm`, {}, admin)
      const job = await waitJob(api, admin, id)
      expect(job).toMatchObject({ status: "completed_with_errors", created_products: 5, failed_products: 0 })

      const a = await product("IMG-A")
      expect(a.images).toHaveLength(2)
      expect(a.thumbnail).toBe(a.images[0].url)
      const zipFile = (n: string) => job.images.files.find((f: { name: string }) => f.name === n).url
      expect(a.images.map((i: { url: string }) => i.url)).toEqual([zipFile("img-a.jpg"), zipFile("img-a-2.png")])

      const c = await product("IMG-C")
      expect(c.images).toHaveLength(2)
      expect(c.images[1].url).not.toContain(remote) // imagem externa foi baixada e hospedada na loja

      const d = await product("IMG-D")
      expect(d.images).toHaveLength(0)
      const results = Object.fromEntries(job.product_results.map((r: { handle: string; warnings?: string[] }) => [r.handle, r.warnings ?? []]))
      expect(results["produto-d"].join(" ")).toMatch(/não permitido/)
      expect(results["produto-e"].join(" ")).toMatch(/não é uma imagem/)

      // Depois de confirmada, não aceita outro ZIP
      const late = await send(api, admin, `/admin/product-import/${id}/images`, readFileSync(fx("imagens.zip")), "x.zip").catch(fail)
      expect(late.status).toBe(400)
    })

    it("ZIP com caminho malicioso (zip-slip) ou que não é ZIP é recusado", async () => {
      const prev = await send(api, admin, "/admin/product-import", "Nome;SKU;Preço\nX;SLIP-1;10", "x.csv")
      const id = prev.data.job.id
      const slip = await send(api, admin, `/admin/product-import/${id}/images`, readFileSync(fx("slip.zip")), "slip.zip").catch(fail)
      expect(slip.status).toBe(400)
      const notZip = await send(api, admin, `/admin/product-import/${id}/images`, png, "foto.zip").catch(fail)
      expect(notZip.status).toBe(400)
      expect(String(notZip.data.message)).toMatch(/ZIP inválido/)
      const { data } = await api.get(`/admin/product-import/${id}`, admin)
      expect(data.import.images).toBeNull()
    })

    it("remover o ZIP desfaz a associação", async () => {
      const prev = await send(api, admin, "/admin/product-import", "Nome;SKU;Preço\nProduto A2;IMG-A;10", "a.csv", {
        mode: "upsert",
      })
      const id = prev.data.job.id
      await send(api, admin, `/admin/product-import/${id}/images`, readFileSync(fx("imagens.zip")), "fotos.zip")
      const removed = await api.delete(`/admin/product-import/${id}/images`, admin)
      expect(removed.data.images).toBeNull()
      expect(removed.data.changes[0].images).toEqual([])
    })

    it("atualização com imagens substitui as do produto", async () => {
      const base = await send(api, admin, "/admin/product-import", `Nome;SKU;Preço;Imagens\nProduto U;UPD-1;10;${remote}/remota.png | ${remote}/remota.png?2`, "u.csv")
      await api.post(`/admin/product-import/${base.data.job.id}/confirm`, {}, admin)
      const baseJob = await waitJob(api, admin, base.data.job.id)
      expect(baseJob.status).toBe("completed")
      expect((await product("UPD-1")).images).toHaveLength(2)

      const prev = await send(api, admin, "/admin/product-import", `SKU;Imagens\nUPD-1;capa-c.jpg`, "upd.csv", { mode: "update" })
      expect(prev.data.summary).toMatchObject({ invalid: 0, productsToUpdate: 1 })
      await send(api, admin, `/admin/product-import/${prev.data.job.id}/images`, readFileSync(fx("imagens.zip")), "z.zip")
      await api.post(`/admin/product-import/${prev.data.job.id}/confirm`, {}, admin)
      const job = await waitJob(api, admin, prev.data.job.id)
      expect(job).toMatchObject({ status: "completed", updated_products: 1 })
      const u = await product("UPD-1")
      expect(u.images.map((i: { url: string }) => i.url)).toEqual([
        job.images.files.find((f: { name: string }) => f.name === "capa-c.jpg").url,
      ])
      expect(u.thumbnail).toBe(u.images[0].url)
    })
  },
})
