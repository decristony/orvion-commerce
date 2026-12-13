import { Badge, Button, Container, Heading, Input, Select, Table, Text, toast } from "@medusajs/ui"
import { useMemo, useState } from "react"
import { api, type Preview } from "../../../lib/import-api"

const IGNORE = "__ignore__"

type Props = { preview: Preview; onDone: (p: Preview) => void; onBack: () => void }

/** Conferência das colunas: cada coluna da planilha → um campo da loja (ou ignorar). */
export function MappingStep({ preview, onDone, onBack }: Props) {
  const [mapping, setMapping] = useState<Record<string, string | null>>(preview.mapping)
  const [name, setName] = useState("")
  const [saving, setSaving] = useState(false)
  const [loading, setLoading] = useState(false)

  const used = useMemo(() => {
    const count = new Map<string, number>()
    Object.values(mapping).forEach((f) => f && count.set(f, (count.get(f) ?? 0) + 1))
    return count
  }, [mapping])

  const samples = (header: string) =>
    preview.sample
      .map((r) => r.cells[header])
      .filter(Boolean)
      .slice(0, 3)
      .join(" · ")

  const apply = async () => {
    setLoading(true)
    try {
      const p = await api<Preview>(`/admin/product-import/${preview.job.id}`, {
        method: "POST",
        body: JSON.stringify({ mapping }),
      })
      if (p.mapping_problems.length) {
        toast.warning("Ainda falta mapear", { description: p.mapping_problems.join(" ") })
      }
      onDone(p)
    } catch (e) {
      toast.error("Não foi possível aplicar", { description: (e as Error).message })
    } finally {
      setLoading(false)
    }
  }

  const save = async () => {
    setSaving(true)
    try {
      await api("/admin/product-import-mappings", { method: "POST", body: JSON.stringify({ name, mapping }) })
      toast.success("Mapeamento salvo", { description: "Escolha-o na próxima importação desta mesma planilha." })
      setName("")
    } catch (e) {
      toast.error("Não foi possível salvar", { description: (e as Error).message })
    } finally {
      setSaving(false)
    }
  }

  return (
    <Container className="divide-y p-0">
      <div className="px-6 py-4">
        <Heading level="h2">2. Conferir colunas</Heading>
        <Text size="small" className="text-ui-fg-subtle">
          Reconhecemos as colunas de <strong>{preview.job.file_name}</strong>. Ajuste o que estiver errado. Colunas marcadas
          como “Ignorar” não são importadas.
        </Text>
        {preview.mapping_problems.length > 0 && (
          <div className="mt-3 flex flex-col gap-y-1">
            {preview.mapping_problems.map((m) => (
              <Badge key={m} color="red" size="small" className="w-fit">
                {m}
              </Badge>
            ))}
          </div>
        )}
      </div>

      <Table>
        <Table.Header>
          <Table.Row>
            <Table.HeaderCell>Coluna da planilha</Table.HeaderCell>
            <Table.HeaderCell>Exemplos</Table.HeaderCell>
            <Table.HeaderCell className="w-72">Campo na loja</Table.HeaderCell>
          </Table.Row>
        </Table.Header>
        <Table.Body>
          {preview.headers.map((h) => {
            const value = mapping[h] ?? IGNORE
            const dup = value !== IGNORE && (used.get(value) ?? 0) > 1
            return (
              <Table.Row key={h}>
                <Table.Cell className="font-medium">{h}</Table.Cell>
                <Table.Cell className="text-ui-fg-subtle max-w-xs truncate">{samples(h) || "—"}</Table.Cell>
                <Table.Cell>
                  <Select
                    size="small"
                    value={value}
                    onValueChange={(v) => setMapping((m) => ({ ...m, [h]: v === IGNORE ? null : v }))}
                  >
                    <Select.Trigger aria-invalid={dup}>
                      <Select.Value />
                    </Select.Trigger>
                    <Select.Content>
                      <Select.Item value={IGNORE}>Ignorar esta coluna</Select.Item>
                      {preview.fields.map((f) => (
                        <Select.Item key={f.key} value={f.key}>
                          {f.label}
                        </Select.Item>
                      ))}
                    </Select.Content>
                  </Select>
                  {dup && (
                    <Text size="xsmall" className="text-ui-fg-error mt-1">
                      Campo usado em mais de uma coluna
                    </Text>
                  )}
                </Table.Cell>
              </Table.Row>
            )
          })}
        </Table.Body>
      </Table>

      <div className="flex flex-wrap items-end justify-between gap-4 px-6 py-4">
        <div className="flex items-end gap-x-2">
          <div className="flex flex-col gap-y-1">
            <Text size="small" weight="plus">
              Salvar este mapeamento
            </Text>
            <Input
              size="small"
              placeholder="Ex.: Planilha do fornecedor X"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <Button size="small" variant="secondary" disabled={!name.trim()} isLoading={saving} onClick={save}>
            Salvar
          </Button>
        </div>
        <div className="flex gap-x-2">
          <Button variant="secondary" onClick={onBack}>
            Voltar
          </Button>
          <Button onClick={apply} isLoading={loading} disabled={[...used.values()].some((n) => n > 1)}>
            Validar dados
          </Button>
        </div>
      </div>
    </Container>
  )
}
