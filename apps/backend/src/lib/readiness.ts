export type CheckStatus = "ok" | "error" | "skipped"

export type ReadinessReport = {
  status: "ok" | "degraded"
  checks: Record<string, { status: CheckStatus; latency_ms?: number; error?: string }>
}

type Check = () => Promise<void>

/**
 * Executa verificações de prontidão de forma independente.
 * Nunca expõe detalhes de conexão (URLs, usuários) — só o nome do erro.
 */
export async function runReadinessChecks(
  checks: Record<string, Check | null>,
  timeoutMs = 3000
): Promise<ReadinessReport> {
  const report: ReadinessReport = { status: "ok", checks: {} }

  await Promise.all(
    Object.entries(checks).map(async ([name, check]) => {
      if (!check) {
        report.checks[name] = { status: "skipped" }
        return
      }
      const started = Date.now()
      try {
        await Promise.race([
          check(),
          new Promise((_, reject) =>
            setTimeout(() => reject(new Error("timeout")), timeoutMs)
          ),
        ])
        report.checks[name] = { status: "ok", latency_ms: Date.now() - started }
      } catch (e) {
        report.status = "degraded"
        report.checks[name] = {
          status: "error",
          latency_ms: Date.now() - started,
          error: e instanceof Error && e.message === "timeout" ? "timeout" : "unavailable",
        }
      }
    })
  )

  return report
}
