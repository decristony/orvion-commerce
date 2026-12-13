/// <reference types="jest" />
import { readFileSync } from "node:fs"
import path from "node:path"
import { buildImportPlan, parseSpreadsheet, suggestMapping, validateMapping, REQUIRED_FIELDS, type PlanContext } from "../core"

const dir = path.resolve(__dirname, "../../../../assets/import-templates")
const existing = { variantId: "v", productId: "p", productHandle: "h" }

const ctx = (mode: PlanContext["mode"]): PlanContext => ({
  mode,
  existingSkus: mode === "stock" || mode === "price"
    ? new Map(["CAM-P-PR", "CAM-M-PR", "CAN-350-BR"].map((s) => [s, existing]))
    : new Map(),
  existingHandles: new Map(),
  categories: [
    { id: "c1", name: "Roupas", handle: "roupas", path: ["Roupas"] },
    { id: "c2", name: "Camisetas", handle: "camisetas", path: ["Roupas", "Camisetas"] },
    { id: "c3", name: "Casa", handle: "casa", path: ["Casa"] },
    { id: "c4", name: "Cozinha", handle: "cozinha", path: ["Casa", "Cozinha"] },
  ],
  collections: [],
})

describe.each([
  ["produtos-simples", "create"],
  ["produtos-com-variantes", "create"],
  ["atualizacao-estoque", "stock"],
  ["atualizacao-precos", "price"],
] as const)("modelo %s", (name, mode) => {
  it.each(["xlsx", "csv"])("%s: todas as colunas reconhecidas e exemplos válidos", async (ext) => {
    const sheet = await parseSpreadsheet(readFileSync(path.join(dir, `${name}.${ext}`)))
    const mapping = suggestMapping(sheet.headers)
    expect(Object.entries(mapping).filter(([, f]) => !f)).toEqual([])
    expect(validateMapping(mapping, REQUIRED_FIELDS[mode])).toEqual([])
    const plan = buildImportPlan(sheet, mapping, ctx(mode))
    expect(plan.rows.filter((r) => r.status === "invalid")).toEqual([])
    expect(plan.products.length).toBeGreaterThan(0)
  })
})
