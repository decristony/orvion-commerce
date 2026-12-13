import { Container, Heading, StatusBadge, Table, Text } from "@medusajs/ui"
import { useEffect, useState } from "react"
import { api, formatDate, MODES, STATUS_LABEL, type ImportJob } from "../../../lib/import-api"

type Props = { onOpen: (job: ImportJob) => void }

/** Últimas importações desta loja. */
export function History({ onOpen }: Props) {
  const [jobs, setJobs] = useState<ImportJob[] | null>(null)

  useEffect(() => {
    api<{ imports: ImportJob[] }>("/admin/product-import?limit=20")
      .then((r) => setJobs(r.imports))
      .catch(() => setJobs([]))
  }, [])

  if (!jobs?.length) return null

  return (
    <Container className="p-0">
      <div className="px-6 py-4">
        <Heading level="h2">Importações recentes</Heading>
      </div>
      <Table>
        <Table.Header>
          <Table.Row>
            <Table.HeaderCell>Arquivo</Table.HeaderCell>
            <Table.HeaderCell>Modo</Table.HeaderCell>
            <Table.HeaderCell>Resultado</Table.HeaderCell>
            <Table.HeaderCell>Data</Table.HeaderCell>
            <Table.HeaderCell>Status</Table.HeaderCell>
          </Table.Row>
        </Table.Header>
        <Table.Body>
          {jobs.map((j) => {
            const st = STATUS_LABEL[j.status]
            return (
              <Table.Row key={j.id} className="cursor-pointer" onClick={() => onOpen(j)}>
                <Table.Cell className="max-w-xs truncate">{j.file_name}</Table.Cell>
                <Table.Cell>{MODES.find((m) => m.value === j.mode)?.label}</Table.Cell>
                <Table.Cell>
                  <Text size="small">
                    {j.status === "draft"
                      ? "Aguardando confirmação"
                      : `${j.created_products} criados · ${j.updated_products} atualizados${
                          j.failed_products ? ` · ${j.failed_products} com falha` : ""
                        }`}
                  </Text>
                </Table.Cell>
                <Table.Cell>{formatDate(j.created_at)}</Table.Cell>
                <Table.Cell>
                  <StatusBadge color={st.color}>{st.label}</StatusBadge>
                </Table.Cell>
              </Table.Row>
            )
          })}
        </Table.Body>
      </Table>
    </Container>
  )
}
