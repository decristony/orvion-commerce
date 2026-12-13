import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { runReadinessChecks } from "../../../lib/readiness"

/**
 * GET /health/ready — prontidão para balanceador/monitoramento.
 * O GET /health nativo do Medusa só indica que o processo está vivo.
 * Retorna 503 se alguma dependência obrigatória falhar.
 */
export async function GET(req: MedusaRequest, res: MedusaResponse) {
  const pg = req.scope.resolve(ContainerRegistrationKeys.PG_CONNECTION)

  const report = await runReadinessChecks({
    database: async () => {
      await pg.raw("select 1")
    },
  })

  res.status(report.status === "ok" ? 200 : 503).json(report)
}
