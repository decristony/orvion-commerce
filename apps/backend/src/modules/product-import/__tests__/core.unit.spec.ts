/// <reference types="jest" />
import { readFileSync } from "node:fs"
import path from "node:path"
import {
  buildErrorCsv,
  buildImportPlan,
  ImportFileError,
  parseNumber,
  parseSpreadsheet,
  suggestMapping,
  validateMapping,
  REQUIRED_FIELDS,
  type PlanContext,
} from "../core"

const fixture = (name: string) => readFileSync(path.join(__dirname, "fixtures", name))
const csv = (text: string, encoding: BufferEncoding = "utf8") => Buffer.from(text, encoding)

const emptyCtx = (mode: PlanContext["mode"] = "create"): PlanContext => ({
  mode,
  existingSkus: new Map(),
  existingHandles: new Map(),
  categories: [
    { id: "cat_roupas", name: "Roupas", handle: "roupas", path: ["Roupas"] },
    { id: "cat_camisetas", name: "Camisetas", handle: "camisetas", path: ["Roupas", "Camisetas"] },
  ],
  collections: [{ id: "col_verao", title: "Verão", handle: "verao" }],
})

async function plan(text: string, ctx = emptyCtx()) {
  const sheet = await parseSpreadsheet(csv(text))
  const mapping = suggestMapping(sheet.headers)
  return { sheet, mapping, plan: buildImportPlan(sheet, mapping, ctx) }
}

describe("parseNumber", () => {
  it.each([
    ["59,90", 59.9],
    ["R$ 1.234,56", 1234.56],
    ["1,234.56", 1234.56],
    ["12.50", 12.5],
    ["10", 10],
    [42, 42],
  ])("%p → %p", (input, expected) => {
    expect(parseNumber(input)).toMatchObject({ value: expected })
  })

  it("marca 1.500 como ambíguo (interpretado como 1500)", () => {
    expect(parseNumber("1.500")).toEqual({ value: 1500, ambiguous: true })
  })

  it.each(["abc", "1,2,3", "1.2.3", "", "12a"])("rejeita %p", (input) => {
    expect("error" in parseNumber(input)).toBe(true)
  })
})

describe("parseSpreadsheet", () => {
  it("lê CSV com ; (padrão Excel BR)", async () => {
    const s = await parseSpreadsheet(csv("Nome;Valor\nCaneca;39,90\n"))
    expect(s).toMatchObject({ format: "csv", delimiter: ";", headers: ["Nome", "Valor"] })
    expect(s.rows[0]).toEqual({ rowNumber: 2, cells: { Nome: "Caneca", Valor: "39,90" } })
  })

  it("lê CSV em Windows-1252 (acentos corretos)", async () => {
    const s = await parseSpreadsheet(csv("Descrição;Preço\nAlgodão;10\n", "latin1"))
    expect(s.encoding).toBe("windows-1252")
    expect(s.headers).toEqual(["Descrição", "Preço"])
    expect(s.rows[0].cells["Descrição"]).toBe("Algodão")
  })

  it("ignora BOM e linhas vazias e numera as linhas como na planilha", async () => {
    const s = await parseSpreadsheet(csv("﻿Nome,Valor\n\nA,1\n\nB,2\n"))
    expect(s.headers[0]).toBe("Nome")
    expect(s.rows.map((r) => r.rowNumber)).toEqual([3, 5])
  })

  it("lê XLSX válido", async () => {
    const s = await parseSpreadsheet(fixture("produtos-valido.xlsx"))
    expect(s.format).toBe("xlsx")
    expect(s.rows).toHaveLength(3)
    expect(s.rows[0].cells["Valor"]).toBe(59.9)
  })

  it.each([
    ["vazio", Buffer.alloc(0), /vazio/],
    ["só espaços", csv("   \n \n"), /vazio/],
    ["só cabeçalho", csv("Nome;Valor\n"), /nenhuma linha/],
    ["XLSX corrompido", fixture("corrompido.xlsx"), /corrompido/],
    ["binário qualquer", Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0]), /não suportado/],
    ["aspas não fechadas", csv('Nome;Valor\n"Caneca;10\n'), /aspas/],
  ])("rejeita arquivo %s", async (_n, buf, msg) => {
    await expect(parseSpreadsheet(buf)).rejects.toThrow(ImportFileError)
    await expect(parseSpreadsheet(buf)).rejects.toThrow(msg)
  })

  it("respeita limites de tamanho e de linhas", async () => {
    await expect(parseSpreadsheet(csv("a\n1\n"), { maxBytes: 2, maxRows: 10 })).rejects.toThrow(/limite/)
    const many = "Nome\n" + Array.from({ length: 11 }, (_, i) => `P${i}`).join("\n")
    await expect(parseSpreadsheet(csv(many), { maxBytes: 1e6, maxRows: 10 })).rejects.toThrow(/mais de 10 linhas/)
  })
})

describe("mapeamento de colunas", () => {
  it("reconhece colunas próprias do cliente por aliases", () => {
    const m = suggestMapping(["Nome", "Valor", "Código", "Quantidade", "Descrição", "Coluna X"])
    expect(m).toEqual({
      Nome: "title",
      Valor: "price",
      Código: "sku",
      Quantidade: "stock",
      Descrição: "description",
      "Coluna X": null,
    })
  })

  it("não associa o mesmo campo a duas colunas", () => {
    const m = suggestMapping(["Preço", "Valor"])
    expect(m).toEqual({ Preço: "price", Valor: null })
  })

  it("mapeamento salvo tem prioridade sobre aliases", () => {
    const m = suggestMapping(["Ref Fornecedor", "Valor"], { "ref fornecedor": "sku", valor: null })
    expect(m).toEqual({ "Ref Fornecedor": "sku", Valor: null })
  })

  it("acusa campo obrigatório ausente e campo duplicado", () => {
    const problems = validateMapping({ A: "title", B: "title" }, REQUIRED_FIELDS.create)
    const text = problems.map((p) => p.message).join("\n")
    expect(text).toMatch(/mais de uma coluna/)
    expect(text).toMatch(/SKU/)
    expect(text).toMatch(/Preço/)
  })
})

describe("plano de importação", () => {
  it("agrupa variantes pelo handle e monta opções", async () => {
    const { plan: p } = await plan(
      [
        "Handle;Nome;SKU;Preço;Estoque;Opção 1 nome;Opção 1 valor;Opção 2 nome;Opção 2 valor;Categoria",
        "camiseta;Camiseta;CAM-P-PT;59,90;10;Tamanho;P;Cor;Preta;Roupas > Camisetas",
        "camiseta;Camiseta;CAM-M-PT;59,90;5;Tamanho;M;Cor;Preta;Roupas > Camisetas",
        "camiseta;Camiseta;CAM-P-BR;59,90;0;Tamanho;P;Cor;Branca;Roupas > Camisetas",
      ].join("\n")
    )
    expect(p.summary).toMatchObject({ rows: 3, invalid: 0, productsToCreate: 1, variants: 3 })
    const prod = p.products[0]
    expect(prod.categoryId).toBe("cat_camisetas")
    expect(prod.options).toEqual([
      { title: "Tamanho", values: ["P", "M"] },
      { title: "Cor", values: ["Preta", "Branca"] },
    ])
    expect(prod.variants.map((v) => v.price)).toEqual([59.9, 59.9, 59.9])
  })

  it("produto simples recebe opção padrão", async () => {
    const { plan: p } = await plan("Nome;SKU;Preço;Estoque\nCaneca;CAN-1;39,90;3")
    expect(p.products[0]).toMatchObject({ handle: "caneca", options: [{ title: "Padrão", values: ["Único"] }] })
  })

  it("aponta erros por linha e coluna", async () => {
    const { plan: p } = await plan(
      [
        "Nome;SKU;Preço;Estoque;Categoria",
        "Produto A;A-1;abc;2;Roupas",
        ";B-1;10;1;",
        "Produto C;A-1;10;1;Inexistente",
        "Produto D;D-1;;1,5;",
      ].join("\n")
    )
    const byRow = Object.fromEntries(p.rows.map((r) => [r.rowNumber, r]))
    expect(byRow[2].errors).toContainEqual({ column: "Preço", message: expect.stringMatching(/não é um número/) })
    expect(byRow[3].errors).toContainEqual({ column: "Nome", message: "nome do produto não informado" })
    expect(byRow[4].errors.map((e) => e.message)).toEqual(
      expect.arrayContaining([expect.stringMatching(/duplicado.*linha 2/), expect.stringMatching(/Inexistente.*não existe/)])
    )
    expect(byRow[5].errors.map((e) => e.message)).toEqual(
      expect.arrayContaining(["preço não informado", expect.stringMatching(/inteiro/)])
    )
    expect(p.summary.invalid).toBe(4)
    expect(p.products).toHaveLength(0)
  })

  it("separa válidos, com alerta e inválidos", async () => {
    const { plan: p } = await plan(
      ["Nome;SKU;Preço;Estoque;Descrição;Categoria", "A;A-1;10;1;Desc;Roupas", "B;B-1;10;;;", "C;C-1;x;1;Desc;Roupas"].join("\n")
    )
    expect(p.rows.map((r) => r.status)).toEqual(["valid", "warning", "invalid"])
    expect(p.products.map((x) => x.handle)).toEqual(["a", "b"])
  })

  it("uma linha inválida invalida o produto inteiro", async () => {
    const { plan: p } = await plan(
      [
        "Handle;Nome;SKU;Preço;Estoque;Opção 1 nome;Opção 1 valor",
        "cam;Camiseta;C-P;10;1;Tamanho;P",
        "cam;Camiseta;C-M;xx;1;Tamanho;M",
      ].join("\n")
    )
    expect(p.products).toHaveLength(0)
    expect(p.rows[0].errors[0].message).toMatch(/não será importado.*linha\(s\) 3/)
  })

  it("rejeita variantes com opções inconsistentes ou repetidas", async () => {
    const { plan: p } = await plan(
      [
        "Handle;Nome;SKU;Preço;Opção 1 nome;Opção 1 valor;Opção 2 nome;Opção 2 valor",
        "x;X;X1;1;Tamanho;P;;",
        "x;X;X2;1;Tamanho;P;Cor;Azul",
        "y;Y;Y1;1;Tamanho;P;;",
        "y;Y;Y2;1;Tamanho;P;;",
      ].join("\n")
    )
    const msgs = p.rows.flatMap((r) => r.errors.map((e) => e.message))
    expect(msgs).toEqual(expect.arrayContaining([expect.stringMatching(/mesmas opções/), expect.stringMatching(/repetida/)]))
    expect(p.products).toHaveLength(0)
  })

  it("modos: create recusa SKU existente; update exige SKU existente; nunca identifica só pelo nome", async () => {
    const existing = { variantId: "var_1", productId: "prod_1", productHandle: "caneca" }
    const ctx = (mode: PlanContext["mode"]) => ({ ...emptyCtx(mode), existingSkus: new Map([["CAN-1", existing]]) })
    const text = "Nome;SKU;Preço;Estoque\nCaneca;CAN-1;45;9\nCaneca;CAN-2;45;9"

    const create = (await plan(text, ctx("create"))).plan
    expect(create.rows[0].errors[0].message).toMatch(/já cadastrado/)

    const update = (await plan(text, ctx("update"))).plan
    expect(update.rows[1].errors[0].message).toMatch(/não encontrado/)

    const upsert = (await plan("Nome;SKU;Preço;Estoque\nCaneca;CAN-1;45;9\nCaneca Nova;CAN-9;45;9", ctx("upsert"))).plan
    expect(upsert.products.map((x) => [x.action, x.productId ?? x.handle])).toEqual([
      ["update", "prod_1"],
      ["create", "caneca-nova"],
    ])
  })

  it("modo estoque só usa SKU + estoque", async () => {
    const existing = { variantId: "var_1", productId: "prod_1", productHandle: "caneca" }
    const ctx = { ...emptyCtx("stock"), existingSkus: new Map([["CAN-1", existing]]) }
    const { plan: p } = await plan("Código;Quantidade\nCAN-1;15\nNAO-EXISTE;3", ctx)
    expect(p.products).toEqual([
      expect.objectContaining({ action: "update", productId: "prod_1", variants: [expect.objectContaining({ sku: "CAN-1", stock: 15 })] }),
    ])
    expect(p.rows[1].errors[0].message).toMatch(/não encontrado/)
  })

  it("arredonda alerta de preço com mais de 2 casas e alerta número ambíguo", async () => {
    const { plan: p } = await plan("Nome;SKU;Preço;Estoque\nA;A1;10,999;1.500")
    const warns = p.rows[0].warnings.map((w) => w.message).join("\n")
    expect(warns).toMatch(/arredondado para 11.00/)
    expect(warns).toMatch(/interpretado como 1500/)
  })
})

describe("relatório de erros", () => {
  it("gera CSV só com linhas rejeitadas e neutraliza fórmulas", async () => {
    const { sheet, plan: p } = await plan("Nome;SKU;Preço\n=HYPERLINK(\"x\");A1;10\nB;B1;abc")
    const out = buildErrorCsv(sheet, p.rows)
    expect(out.startsWith("﻿")).toBe(true)
    const lines = out.slice(1).trim().split(/\r?\n/)
    expect(lines[0]).toBe("Linha original;Erros;Nome;SKU;Preço")
    expect(lines).toHaveLength(2)
    expect(lines[1]).toMatch(/^3;/)
    expect(out).not.toMatch(/;=HYPERLINK/)
  })
})

describe("desempenho", () => {
  it("lê e valida 5.000 linhas (1.000 produtos × 5 variantes) em poucos segundos", async () => {
    const lines = ["Handle;Nome;SKU;Opção 1 nome;Opção 1 valor;Preço;Estoque"]
    for (let p = 0; p < 1000; p++) {
      for (const t of ["PP", "P", "M", "G", "GG"]) lines.push(`prod-${p};Produto ${p};SKU-${p}-${t};Tamanho;${t};${10 + (p % 50)},90;${p % 9}`)
    }
    const start = Date.now()
    const sheet = await parseSpreadsheet(Buffer.from(lines.join("\n"), "utf8"))
    const mapping = suggestMapping(sheet.headers)
    const plan = buildImportPlan(sheet, mapping, {
      mode: "create",
      existingSkus: new Map(),
      existingHandles: new Map(),
      categories: [],
      collections: [],
    })
    const ms = Date.now() - start
    expect(sheet.rows).toHaveLength(5000)
    expect(plan.products).toHaveLength(1000)
    expect(plan.summary.invalid).toBe(0)
    expect(ms).toBeLessThan(5000)
  })
})
