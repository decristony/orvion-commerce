import { existsSync, readFileSync } from "node:fs"
import path from "node:path"
import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

/** Lista fechada: impede path traversal (o nome nunca vira caminho direto). */
const TEMPLATES: Record<string, { file: string; type: string }> = {
  "produtos-simples.xlsx": { file: "produtos-simples.xlsx", type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" },
  "produtos-com-variantes.xlsx": { file: "produtos-com-variantes.xlsx", type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" },
  "atualizacao-estoque.xlsx": { file: "atualizacao-estoque.xlsx", type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" },
  "atualizacao-precos.xlsx": { file: "atualizacao-precos.xlsx", type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" },
  "produtos-simples.csv": { file: "produtos-simples.csv", type: "text/csv; charset=utf-8" },
  "produtos-com-variantes.csv": { file: "produtos-com-variantes.csv", type: "text/csv; charset=utf-8" },
  "atualizacao-estoque.csv": { file: "atualizacao-estoque.csv", type: "text/csv; charset=utf-8" },
  "atualizacao-precos.csv": { file: "atualizacao-precos.csv", type: "text/csv; charset=utf-8" },
}

function templatesDir() {
  const candidates = [
    path.resolve(process.cwd(), "assets/import-templates"),
    path.resolve(process.cwd(), "../../assets/import-templates"), // após `medusa build` (.medusa/server)
  ]
  return candidates.find((d) => existsSync(d)) ?? candidates[0]
}

export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const t = TEMPLATES[req.params.name]
  if (!t) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, `Modelo "${req.params.name}" não existe.`)
  }
  const file = path.join(templatesDir(), t.file)
  if (!existsSync(file)) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "Arquivo de modelo não encontrado no servidor.")
  }
  res.setHeader("Content-Type", t.type)
  res.setHeader("Content-Disposition", `attachment; filename="${t.file}"`)
  res.send(readFileSync(file))
}
