/// <reference types="jest" />
import { runReadinessChecks } from "../readiness"

describe("runReadinessChecks", () => {
  it("retorna ok quando todas as verificações passam", async () => {
    const r = await runReadinessChecks({ db: async () => {} })
    expect(r.status).toBe("ok")
    expect(r.checks.db.status).toBe("ok")
  })

  it("marca degraded e não vaza a mensagem original do erro", async () => {
    const r = await runReadinessChecks({
      db: async () => {
        throw new Error("password authentication failed for user medusa")
      },
    })
    expect(r.status).toBe("degraded")
    expect(r.checks.db).toMatchObject({ status: "error", error: "unavailable" })
    expect(JSON.stringify(r)).not.toContain("medusa")
  })

  it("aplica timeout", async () => {
    const r = await runReadinessChecks(
      { slow: () => new Promise((res) => setTimeout(res, 200)) },
      20
    )
    expect(r.checks.slow).toMatchObject({ status: "error", error: "timeout" })
  })

  it("marca verificações nulas como skipped", async () => {
    const r = await runReadinessChecks({ redis: null })
    expect(r.status).toBe("ok")
    expect(r.checks.redis.status).toBe("skipped")
  })
})
