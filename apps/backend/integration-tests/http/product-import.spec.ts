import { readFileSync } from "node:fs"
import path from "node:path"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import type { AxiosInstance } from "axios"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import productImportWatchdog from "../../src/jobs/product-import-watchdog"
import { bootstrapStore, createAdmin } from "../helpers"

jest.setTimeout(300 * 1000)

type Headers = { headers: Record<string, string> }
type HttpError = { response: { status: number; data: Record<string, unknown> } }
const fail = (e: HttpError) => e.response

const templates = path.resolve(__dirname, "../../assets/import-templates")

function upload(api: AxiosInstance, admin: Headers, content: Buffer | string, name: string, fields: Record<string, string> = {}) {
  const form = new FormData()
  form.append("file", new Blob([new Uint8Array(typeof content === "string" ? Buffer.from(content, "utf8") : content)]), name)
  for (const [k, v] of Object.entries(fields)) form.append(k, v)
  return api.post("/admin/product-import", form, admin)
}

async function waitJob(api: AxiosInstance, admin: Headers, id: string, timeoutMs = 240000) {
  const start = Date.now()
  for (;;) {
    const { data } = await api.get(`/admin/product-import/${id}`, admin)
    if (["completed", "completed_with_errors", "failed"].includes(data.import.status)) return data.import
    if (Date.now() - start > timeoutMs) throw new Error(`timeout: ${JSON.stringify(data.import.status)}`)
    await new Promise((r) => setTimeout(r, 300))
  }
}

medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    let ctx: Awaited<ReturnType<typeof bootstrapStore>>
    let admin: Headers
    let pk: Headers

    beforeAll(async () => {
      ctx = await bootstrapStore(getContainer())
      admin = await createAdmin(api, getContainer())
      pk = { headers: { "x-publishable-api-key": ctx.publishableKey } }
      const roupas = await api.post("/admin/product-categories", { name: "Roupas", handle: "roupas", is_active: true }, admin)
      await api.post(
        "/admin/product-categories",
        { name: "Camisetas", handle: "camisetas", is_active: true, parent_category_id: roupas.data.product_category.id },
        admin
      )
      const casa = await api.post("/admin/product-categories", { name: "Casa", handle: "casa", is_active: true }, admin)
      await api.post(
        "/admin/product-categories",
        { name: "Cozinha", handle: "cozinha", is_active: true, parent_category_id: casa.data.product_category.id },
        admin
      )
    })

    async function importAndWait(content: Buffer | string, name: string, fields: Record<string, string> = {}) {
      const prev = await upload(api, admin, content, name, fields)
      const confirm = await api.post(`/admin/product-import/${prev.data.job.id}/confirm`, {}, admin)
      expect(confirm.status).toBe(202)
      return { preview: prev.data, job: await waitJob(api, admin, prev.data.job.id) }
    }

    async function productBySku(sku: string) {
      const { data } = await api.get(
        `/admin/products?q=${encodeURIComponent(sku)}&fields=id,title,handle,status,shipping_profile.id,sales_channels.id,categories.handle,variants.sku,variants.prices.amount,variants.prices.currency_code,variants.inventory_items.inventory.location_levels.stocked_quantity`,
        admin
      )
      return data.products.find((p: { variants: { sku: string }[] }) => p.variants.some((v) => v.sku === sku))
    }

    it("exige autenticação de administrador", async () => {
      const res = await api.get("/admin/product-import").catch(fail)
      expect(res.status).toBe(401)
    })

    it("planilha própria do cliente: mapeia colunas, pré-visualiza sem gravar e importa após confirmar", async () => {
      const csv = [
        "Produto;Código;Valor;Quantidade;Descrição;Departamento;Situação",
        "Caneca Azul;CAN-AZ;39,90;7;Caneca azul;Casa > Cozinha;publicado",
        "Caneca Verde;CAN-VD;R$ 41,50;0;Caneca verde;Casa > Cozinha;rascunho",
      ].join("\n")
      const prev = await upload(api, admin, csv, "minha-planilha.csv")
      expect(prev.status).toBe(201)
      expect(prev.data.mapping).toEqual({
        Produto: "title",
        Código: "sku",
        Valor: "price",
        Quantidade: "stock",
        Descrição: "description",
        Departamento: "category",
        Situação: "status",
      })
      expect(prev.data.summary).toMatchObject({ rows: 2, invalid: 0, productsToCreate: 2 })
      expect(prev.data.changes.map((c: { handle: string }) => c.handle)).toEqual(["caneca-azul", "caneca-verde"])
      // Pré-visualização não grava nada
      expect(await productBySku("CAN-AZ")).toBeUndefined()

      await api.post(`/admin/product-import/${prev.data.job.id}/confirm`, {}, admin)
      const job = await waitJob(api, admin, prev.data.job.id)
      expect(job).toMatchObject({ status: "completed", created_products: 2, created_variants: 2, failed_products: 0 })
      expect(job.duration_ms).toBeGreaterThanOrEqual(0)

      const p = await productBySku("CAN-AZ")
      expect(p).toMatchObject({ title: "Caneca Azul", status: "published", shipping_profile: { id: ctx.shippingProfileId } })
      expect(p.sales_channels.map((s: { id: string }) => s.id)).toContain(ctx.salesChannelId)
      expect(p.categories.map((c: { handle: string }) => c.handle)).toEqual(["cozinha"])
      expect(p.variants[0].prices).toEqual(expect.arrayContaining([expect.objectContaining({ amount: 39.9, currency_code: "brl" })]))
      expect(p.variants[0].inventory_items[0].inventory.location_levels[0].stocked_quantity).toBe(7)

      // Publicado aparece na loja e pode ser vendido (perfil de envio + canal + estoque)
      const store = await api.get("/store/products?handle=caneca-azul&fields=+variants.inventory_quantity", pk)
      expect(store.data.products[0].variants[0].inventory_quantity).toBe(7)
      const hidden = await api.get("/store/products?handle=caneca-verde", pk)
      expect(hidden.data.products).toHaveLength(0)
    })

    it("modelo XLSX de variantes: cria 1 produto com 6 variantes", async () => {
      const { job } = await importAndWait(readFileSync(path.join(templates, "produtos-com-variantes.xlsx")), "variantes.xlsx")
      expect(job).toMatchObject({ status: "completed", created_products: 1, created_variants: 6 })
      const p = await productBySku("CAM-G-BR")
      expect(p.variants).toHaveLength(6)
      expect(p.categories[0].handle).toBe("camisetas")
    })

    it("reenvio do mesmo arquivo não duplica a importação", async () => {
      const csv = "Nome;SKU;Preço;Estoque\nVaso;VAS-1;20;1"
      const first = await importAndWait(csv, "vaso.csv")
      expect(first.job.status).toBe("completed")
      const again = await upload(api, admin, csv, "vaso-de-novo.csv")
      expect(again.status).toBe(200)
      expect(again.data).toMatchObject({ duplicate: true, job: { id: first.preview.job.id } })
      const confirm = await api.post(`/admin/product-import/${first.preview.job.id}/confirm`, {}, admin)
      expect(confirm.data.already_confirmed).toBe(true)
      const { data } = await api.get("/admin/products?q=VAS-1", admin)
      expect(data.products).toHaveLength(1)
    })

    it("criar e atualizar (por SKU): atualiza existentes e cria novos, sem identificar pelo nome", async () => {
      await importAndWait("Nome;SKU;Preço;Estoque\nPrato Fundo;PRA-1;30;5", "prato.csv")
      const { preview, job } = await importAndWait(
        "Nome;SKU;Preço;Estoque\nPrato Fundo Premium;PRA-1;35,00;9\nPrato Raso;PRA-2;28;4",
        "prato-2.csv",
        { mode: "upsert" }
      )
      expect(preview.changes.map((c: { action: string }) => c.action)).toEqual(["update", "create"])
      expect(job).toMatchObject({ status: "completed", created_products: 1, updated_products: 1 })
      const p = await productBySku("PRA-1")
      expect(p.title).toBe("Prato Fundo Premium")
      expect(p.variants[0].prices[0].amount).toBe(35)
      expect(p.variants[0].inventory_items[0].inventory.location_levels[0].stocked_quantity).toBe(9)
    })

    it("atualizar somente estoque não altera nome nem preço", async () => {
      await importAndWait("Nome;SKU;Preço;Estoque\nTigela;TIG-1;25;3", "tigela.csv")
      const { job } = await importAndWait("SKU;Estoque\nTIG-1;50", "estoque.csv", { mode: "stock" })
      expect(job).toMatchObject({ status: "completed", updated_products: 1 })
      const p = await productBySku("TIG-1")
      expect(p.title).toBe("Tigela")
      expect(p.variants[0].prices[0].amount).toBe(25)
      expect(p.variants[0].inventory_items[0].inventory.location_levels[0].stocked_quantity).toBe(50)
    })

    it("atualizar somente preços não altera estoque", async () => {
      await importAndWait("Nome;SKU;Preço;Estoque\nJarra;JAR-1;60;8", "jarra.csv")
      const { job } = await importAndWait("Código;Valor\nJAR-1;55,90", "precos.csv", { mode: "price" })
      expect(job.status).toBe("completed")
      const p = await productBySku("JAR-1")
      expect(p.variants[0].prices[0].amount).toBe(55.9)
      expect(p.variants[0].inventory_items[0].inventory.location_levels[0].stocked_quantity).toBe(8)
    })

    it("erros por linha, relatório CSV e importação parcial dos válidos", async () => {
      const csv = [
        "Nome;SKU;Preço;Estoque;Categoria",
        "Válido;OK-1;10;1;Roupas",
        "Sem preço;ERR-1;;1;Roupas",
        ";ERR-2;10;1;Roupas",
        "Categoria errada;ERR-3;10;1;Não Existe",
        "Duplicado;OK-1;10;1;Roupas",
      ].join("\n")
      const { preview, job } = await importAndWait(csv, "com-erros.csv")
      expect(preview.summary).toMatchObject({ rows: 5, invalid: 4, productsToCreate: 1 })
      const messages = preview.issues.flatMap((r: { errors: { message: string }[] }) => r.errors.map((e) => e.message))
      expect(messages).toEqual(
        expect.arrayContaining([
          "preço não informado",
          "nome do produto não informado",
          expect.stringMatching(/Não Existe.*não existe/),
          expect.stringMatching(/duplicado.*linha 2/),
        ])
      )
      expect(job.status).toBe("completed_with_errors")
      expect(job.created_products).toBe(1)

      const report = await api.get(`/admin/product-import/${preview.job.id}/errors`, admin)
      expect(report.headers["content-type"]).toMatch(/text\/csv/)
      const lines = String(report.data).replace(/^﻿/, "").trim().split(/\r?\n/)
      expect(lines).toHaveLength(5) // cabeçalho + 4 linhas rejeitadas
      expect(lines[1]).toMatch(/^3;.*preço não informado/)
    })

    it("não permite confirmar importação sem nenhum produto válido", async () => {
      const prev = await upload(api, admin, "Nome;SKU;Preço\nX;X-1;abc", "ruim.csv")
      const res = await api.post(`/admin/product-import/${prev.data.job.id}/confirm`, {}, admin).catch(fail)
      expect(res.status).toBe(400)
    })

    it("corrige o mapeamento na pré-visualização e salva para reutilizar", async () => {
      const csv = "Descrição Fornecedor;Ref Interna;Preço Tabela\nToalha;TOA-1;45"
      const prev = await upload(api, admin, csv, "fornecedor.csv")
      expect(prev.data.mapping_problems.join(" ")).toMatch(/SKU/)

      const mapping = { "Descrição Fornecedor": "title", "Ref Interna": "sku", "Preço Tabela": "price" }
      const fixed = await api.post(`/admin/product-import/${prev.data.job.id}`, { mapping }, admin)
      expect(fixed.data.mapping_problems).toEqual([])
      expect(fixed.data.summary.productsToCreate).toBe(1)

      const saved = await api.post("/admin/product-import-mappings", { name: "Fornecedor X", mapping }, admin)
      const reuse = await upload(api, admin, csv.replace("TOA-1", "TOA-2"), "fornecedor-2.csv", {
        mapping_id: saved.data.mapping.id,
      })
      expect(reuse.data.mapping).toEqual(mapping)
      const list = await api.get("/admin/product-import-mappings", admin)
      expect(list.data.mappings.map((m: { name: string }) => m.name)).toContain("Fornecedor X")
      const del = await api.delete(`/admin/product-import-mappings/${saved.data.mapping.id}`, admin)
      expect(del.data.deleted).toBe(true)
    })

    it.each([
      ["vazio", Buffer.alloc(0), "vazio.csv"],
      ["corrompido", readFileSync(path.resolve(__dirname, "../../src/modules/product-import/__tests__/fixtures/corrompido.xlsx")), "x.xlsx"],
    ])("rejeita arquivo %s com mensagem clara", async (_n, content, name) => {
      const res = await upload(api, admin, content, name).catch(fail)
      expect(res.status).toBe(400)
      expect(String(res.data.message)).toMatch(/vazio|corrompido/)
    })

    it("modelos para download, sem path traversal", async () => {
      const ok = await api.get("/admin/product-import-templates/produtos-com-variantes.xlsx", { ...admin, responseType: "arraybuffer" })
      expect(ok.status).toBe(200)
      expect(Buffer.from(ok.data).subarray(0, 2).toString()).toBe("PK")
      for (const bad of ["..%2F..%2Fpackage.json", "nao-existe.xlsx"]) {
        const res = await api.get(`/admin/product-import-templates/${bad}`, admin).catch(fail)
        expect(res.status).toBe(404)
      }
    })

    it("falha no processamento é registrada e o reprocessamento retoma com segurança", async () => {
      const container = getContainer()
      const csv = "Nome;SKU;Preço;Estoque\nCopo A;COP-A;10;1\nCopo B;COP-B;10;1"
      const prev = await upload(api, admin, csv, "copos.csv")

      // Simula ambiente quebrado: loja sem local de estoque padrão
      const storeService = container.resolve("store")
      await storeService.updateStores(ctx.storeId, { default_location_id: null })
      await api.post(`/admin/product-import/${prev.data.job.id}/confirm`, {}, admin)
      const failed = await waitJob(api, admin, prev.data.job.id)
      expect(failed.status).toBe("failed")
      expect(failed.error).toMatch(/Loja não configurada/)

      await storeService.updateStores(ctx.storeId, { default_location_id: ctx.stockLocationId })
      await api.post(`/admin/product-import/${prev.data.job.id}/retry`, {}, admin)
      const done = await waitJob(api, admin, prev.data.job.id)
      expect(done).toMatchObject({ status: "completed", created_products: 2 })
      // Reprocessar de novo não duplica
      const again = await api.post(`/admin/product-import/${prev.data.job.id}/retry`, {}, admin).catch(fail)
      expect(again.status).toBe(400)
      const { data } = await api.get("/admin/products?q=COP-", admin)
      expect(data.products).toHaveLength(2)
    })

    it("falha ao gravar um produto do lote não impede os demais (fallback individual)", async () => {
      await importAndWait("Nome;SKU;Preço;Código de barras\nBase;BAR-0;10;7890000000999", "base.csv")
      const { job } = await importAndWait(
        "Nome;SKU;Preço;Código de barras\nItem 1;BAR-1;10;7890000001001\nItem 2;BAR-2;10;7890000000999\nItem 3;BAR-3;10;7890000001003",
        "lote.csv"
      )
      expect(job).toMatchObject({ status: "completed_with_errors", created_products: 2, failed_products: 1 })
      const report = await api.get(`/admin/product-import/${job.id}/errors`, admin)
      expect(String(report.data)).toMatch(/BAR-2/)
      expect(String(report.data)).toMatch(/falha ao gravar/)
    })

    it("corrige uma linha na pré-visualização e revalida", async () => {
      const prev = await upload(api, admin, "Nome;SKU;Preço\nAbajur;;30\nLuminária;LUM-1;abc", "fix.csv")
      expect(prev.data.summary).toMatchObject({ invalid: 2, productsToCreate: 0 })
      const issue = prev.data.issues.find((r: { rowNumber: number }) => r.rowNumber === 3)
      expect(issue.cells).toEqual({ Nome: "Luminária", SKU: "LUM-1", Preço: "abc" })
      expect(issue.errors.map((e: { message: string }) => e.message)).toEqual(['valor inválido: "abc" não é um número'])

      const fixed = await api.post(
        `/admin/product-import/${prev.data.job.id}`,
        { rows: [{ row_number: 2, cells: { SKU: "ABA-1" } }, { row_number: 3, cells: { Preço: "45,50" } }] },
        admin
      )
      expect(fixed.data.summary).toMatchObject({ invalid: 0, productsToCreate: 2 })
      const bad = await api
        .post(`/admin/product-import/${prev.data.job.id}`, { rows: [{ row_number: 99, cells: { SKU: "X" } }] }, admin)
        .catch(fail)
      expect(bad.status).toBe(400)
      const { job } = await (async () => {
        await api.post(`/admin/product-import/${prev.data.job.id}/confirm`, {}, admin)
        return { job: await waitJob(api, admin, prev.data.job.id) }
      })()
      expect(job).toMatchObject({ status: "completed", created_products: 2 })
    })

    it("vigia retoma importação que ficou parada na fila (evento perdido)", async () => {
      const container = getContainer()
      const prev = await upload(api, admin, "Nome;SKU;Preço\nPerdido;PERD-1;9", "perdido.csv")
      const id = prev.data.job.id
      // Simula evento perdido: fica "na fila" há 5 minutos sem ninguém processar
      await container.resolve("productImport").updateImportJobs({ id, status: "queued" })
      const pg = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
      await pg.raw("update product_import_job set updated_at = now() - interval '5 minutes' where id = ?", [id])

      await productImportWatchdog(container)
      const { data } = await api.get(`/admin/product-import/${id}`, admin)
      expect(data.import).toMatchObject({ status: "completed", created_products: 1 })
    })

    it("arquivo grande em lotes e bloqueio de importações simultâneas", async () => {
      const N = 300
      const big = ["Nome;SKU;Preço;Estoque", ...Array.from({ length: N }, (_, i) => `Produto Lote ${i};LOT-${i};${10 + (i % 7)},90;${i % 5}`)].join("\n")
      const p1 = await upload(api, admin, big, "grande.csv")
      expect(p1.data.summary).toMatchObject({ rows: N, invalid: 0, productsToCreate: N })
      const p2 = await upload(api, admin, "Nome;SKU;Preço\nOutro;OUT-1;5", "outro.csv")

      await api.post(`/admin/product-import/${p1.data.job.id}/confirm`, {}, admin)
      const conflict = await api.post(`/admin/product-import/${p2.data.job.id}/confirm`, {}, admin).catch(fail)
      expect(conflict.status).toBe(409)

      // Progresso parcial visível durante o processamento
      let sawProgress = false
      for (let i = 0; i < 400; i++) {
        const { data } = await api.get(`/admin/product-import/${p1.data.job.id}`, admin)
        if (data.import.processed_products > 0 && data.import.processed_products < N) sawProgress = true
        if (["completed", "completed_with_errors", "failed"].includes(data.import.status)) break
        await new Promise((r) => setTimeout(r, 500))
      }
      const job = await waitJob(api, admin, p1.data.job.id)
      expect(job).toMatchObject({ status: "completed", created_products: N, processed_products: N })
      expect(sawProgress).toBe(true)
      // eslint-disable-next-line no-console
      console.log(`[IMPORT-PERF] ${N} produtos em ${job.duration_ms} ms`)

      // Depois de concluir, a outra importação pode ser confirmada
      const ok = await api.post(`/admin/product-import/${p2.data.job.id}/confirm`, {}, admin)
      expect(ok.status).toBe(202)
      expect((await waitJob(api, admin, p2.data.job.id)).status).toBe("completed")
    })
  },
})
