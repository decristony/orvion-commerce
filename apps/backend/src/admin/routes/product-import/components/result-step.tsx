import { ArrowDownTray } from "@medusajs/icons"
import { Button, Container, Heading, StatusBadge, Table, Text, toast } from "@medusajs/ui"
import { useEffect, useState } from "react"
import { api, formatDate, STATUS_LABEL, url, type ImportJob } from "../../../lib/import-api"

type Props = { jobId: string; onNew: () => void }

const RUNNING = ["queued", "processing"]

/** Acompanha o processamento (atualiza a cada segundo) e mostra o relatório final. */
export function ResultStep({ jobId, onNew }: Props) {
  const [job, setJob] = useState<ImportJob | null>(null)
  const [retrying, setRetrying] = useState(false)

  useEffect(() => {
    let stop = false
    let timer: ReturnType<typeof setTimeout>
    const tick = async () => {
      try {
        const { import: j } = await api<{ import: ImportJob }>(`/admin/product-import/${jobId}`)
        if (stop) return
        setJob(j)
        if (RUNNING.includes(j.status)) timer = setTimeout(tick, 1000)
      } catch (e) {
        if (!stop) toast.error("Não foi possível ler o andamento", { description: (e as Error).message })
      }
    }
    void tick()
    return () => {
      stop = true
      clearTimeout(timer)
    }
  }, [jobId, retrying])

  if (!job) return <Container className="px-6 py-4">Carregando…</Container>

  const running = RUNNING.includes(job.status)
  const pct = job.total_products ? Math.round((job.processed_products / job.total_products) * 100) : 0
  const results = job.product_results ?? []
  const failed = results.filter((r) => r.status === "failed")
  const withWarnings = results.filter((r) => r.warnings?.length)
  const st = STATUS_LABEL[job.status]

  const retry = async () => {
    setRetrying(true)
    try {
      await api(`/admin/product-import/${job.id}/retry`, { method: "POST", body: "{}" })
      toast.success("Reprocessando", { description: "Só os produtos que falharam serão tentados de novo." })
    } catch (e) {
      toast.error("Não foi possível reprocessar", { description: (e as Error).message })
    } finally {
      setRetrying(false)
    }
  }

  return (
    <div className="flex flex-col gap-y-3">
      <Container className="divide-y p-0">
        <div className="flex items-start justify-between px-6 py-4">
          <div>
            <Heading level="h2">{running ? "4. Importando…" : "Relatório da importação"}</Heading>
            <Text size="small" className="text-ui-fg-subtle">
              {job.file_name} · iniciada {formatDate(job.started_at ?? job.created_at)}
              {job.duration_ms != null ? ` · ${(job.duration_ms / 1000).toFixed(1)} s` : ""}
            </Text>
          </div>
          <StatusBadge color={st.color}>{st.label}</StatusBadge>
        </div>

        {running && (
          <div className="px-6 py-4">
            <div
              className="bg-ui-bg-subtle h-2 w-full overflow-hidden rounded-full"
              role="progressbar"
              aria-valuenow={pct}
              aria-valuemin={0}
              aria-valuemax={100}
            >
              <div className="bg-ui-fg-interactive h-full transition-all" style={{ width: `${pct}%` }} />
            </div>
            <Text size="small" className="text-ui-fg-subtle mt-2">
              {job.processed_products} de {job.total_products || "…"} produtos ({pct}%). Você pode sair desta tela: a
              importação continua.
            </Text>
          </div>
        )}

        <div className="grid grid-cols-2 gap-3 px-6 py-4 md:grid-cols-5">
          {[
            ["Criados", job.created_products],
            ["Atualizados", job.updated_products],
            ["Variantes criadas", job.created_variants],
            ["Com falha", job.failed_products],
            ["Linhas recusadas", job.summary?.invalid ?? 0],
          ].map(([label, value]) => (
            <div key={label} className="rounded-lg border px-4 py-3">
              <Text size="xsmall" className="text-ui-fg-subtle">
                {label}
              </Text>
              <Text size="xlarge" weight="plus">
                {Number(value).toLocaleString("pt-BR")}
              </Text>
            </div>
          ))}
        </div>

        {job.error && (
          <div className="px-6 py-4">
            <Text size="small" className="text-ui-fg-error">
              {job.error}
            </Text>
          </div>
        )}
      </Container>

      {(failed.length > 0 || withWarnings.length > 0) && (
        <Container className="p-0">
          <div className="px-6 py-4">
            <Heading level="h3">Pendências</Heading>
          </div>
          <Table>
            <Table.Header>
              <Table.Row>
                <Table.HeaderCell>Produto</Table.HeaderCell>
                <Table.HeaderCell className="w-24">Linhas</Table.HeaderCell>
                <Table.HeaderCell>Detalhe</Table.HeaderCell>
              </Table.Row>
            </Table.Header>
            <Table.Body>
              {[...failed, ...withWarnings].slice(0, 300).map((r) => (
                <Table.Row key={`${r.handle}-${r.status}`}>
                  <Table.Cell>{r.handle}</Table.Cell>
                  <Table.Cell>{r.rows.join(", ")}</Table.Cell>
                  <Table.Cell className="whitespace-normal py-2 text-xs">
                    {r.status === "failed" ? (
                      <span className="text-ui-fg-error">Não importado: {r.error}</span>
                    ) : (
                      <span className="text-ui-fg-subtle">Importado, mas: {r.warnings?.join("; ")}</span>
                    )}
                  </Table.Cell>
                </Table.Row>
              ))}
            </Table.Body>
          </Table>
        </Container>
      )}

      {!running && (
        <Container className="flex flex-wrap justify-between gap-2 px-6 py-4">
          <div className="flex gap-x-2">
            {(failed.length > 0 || (job.summary?.invalid ?? 0) > 0) && (
              <Button variant="secondary" asChild>
                <a href={url(`/admin/product-import/${job.id}/errors`)} download>
                  <ArrowDownTray /> Baixar linhas para corrigir (CSV)
                </a>
              </Button>
            )}
            {(job.status === "failed" || failed.length > 0) && (
              <Button variant="secondary" onClick={retry} isLoading={retrying}>
                Tentar de novo o que falhou
              </Button>
            )}
          </div>
          <div className="flex gap-x-2">
            <Button variant="secondary" asChild>
              <a href="/app/products">Ver produtos</a>
            </Button>
            <Button onClick={onNew}>Nova importação</Button>
          </div>
        </Container>
      )}
    </div>
  )
}
