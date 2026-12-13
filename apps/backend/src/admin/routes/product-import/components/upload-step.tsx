import { ArrowDownTray, ArrowUpTray } from "@medusajs/icons"
import { Button, Container, Heading, Label, Select, Text, toast } from "@medusajs/ui"
import { useEffect, useRef, useState } from "react"
import { api, MODES, TEMPLATES, url, type ImportMode, type Preview, type SavedMapping } from "../../../lib/import-api"

type Props = { onPreview: (p: Preview) => void }

export function UploadStep({ onPreview }: Props) {
  const [mode, setMode] = useState<ImportMode>("create")
  const [file, setFile] = useState<File | null>(null)
  const [mappings, setMappings] = useState<SavedMapping[]>([])
  const [mappingId, setMappingId] = useState<string>("auto")
  const [dragging, setDragging] = useState(false)
  const [loading, setLoading] = useState(false)
  const input = useRef<HTMLInputElement>(null)

  useEffect(() => {
    api<{ mappings: SavedMapping[] }>("/admin/product-import-mappings")
      .then((r) => setMappings(r.mappings))
      .catch(() => setMappings([]))
  }, [])

  const pick = (f: File | undefined) => {
    if (!f) return
    if (!/\.(csv|xlsx)$/i.test(f.name)) {
      toast.error("Formato não aceito", { description: "Envie uma planilha .xlsx ou .csv." })
      return
    }
    setFile(f)
  }

  const submit = async () => {
    if (!file) return
    setLoading(true)
    try {
      const form = new FormData()
      form.append("file", file)
      form.append("mode", mode)
      if (mappingId !== "auto") form.append("mapping_id", mappingId)
      const preview = await api<Preview>("/admin/product-import", { method: "POST", body: form })
      if (preview.duplicate) {
        toast.info("Esta planilha já foi importada", {
          description: "O mesmo arquivo, com o mesmo mapeamento e modo, não é importado de novo.",
        })
      }
      onPreview(preview)
    } catch (e) {
      toast.error("Não foi possível ler a planilha", { description: (e as Error).message })
    } finally {
      setLoading(false)
    }
  }

  const modeHelp = MODES.find((m) => m.value === mode)?.help

  return (
    <Container className="divide-y p-0">
      <div className="px-6 py-4">
        <Heading level="h2">1. Enviar planilha</Heading>
        <Text size="small" className="text-ui-fg-subtle">
          Use a sua própria planilha: as colunas são reconhecidas automaticamente e você confere antes de importar. Nada é
          gravado até você confirmar.
        </Text>
      </div>

      <div className="grid gap-4 px-6 py-4 md:grid-cols-2">
        <div className="flex flex-col gap-y-2">
          <Label htmlFor="import-mode">O que você quer fazer?</Label>
          <Select value={mode} onValueChange={(v) => setMode(v as ImportMode)}>
            <Select.Trigger id="import-mode">
              <Select.Value />
            </Select.Trigger>
            <Select.Content>
              {MODES.map((m) => (
                <Select.Item key={m.value} value={m.value}>
                  {m.label}
                </Select.Item>
              ))}
            </Select.Content>
          </Select>
          <Text size="small" className="text-ui-fg-subtle">
            {modeHelp}
          </Text>
        </div>
        <div className="flex flex-col gap-y-2">
          <Label htmlFor="import-mapping">Mapeamento de colunas</Label>
          <Select value={mappingId} onValueChange={setMappingId}>
            <Select.Trigger id="import-mapping">
              <Select.Value />
            </Select.Trigger>
            <Select.Content>
              <Select.Item value="auto">Reconhecer automaticamente</Select.Item>
              {mappings.map((m) => (
                <Select.Item key={m.id} value={m.id}>
                  {m.name}
                </Select.Item>
              ))}
            </Select.Content>
          </Select>
          <Text size="small" className="text-ui-fg-subtle">
            Use um mapeamento salvo se a planilha vem sempre do mesmo fornecedor ou sistema.
          </Text>
        </div>
      </div>

      <div className="px-6 py-4">
        <button
          type="button"
          onClick={() => input.current?.click()}
          onDragOver={(e) => {
            e.preventDefault()
            setDragging(true)
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault()
            setDragging(false)
            pick(e.dataTransfer.files[0])
          }}
          className={`flex w-full flex-col items-center gap-y-2 rounded-lg border border-dashed px-6 py-10 transition-colors ${
            dragging ? "border-ui-border-interactive bg-ui-bg-highlight" : "border-ui-border-strong hover:bg-ui-bg-subtle-hover"
          }`}
        >
          <ArrowUpTray className="text-ui-fg-subtle" />
          <Text weight="plus">{file ? file.name : "Arraste a planilha aqui ou clique para escolher"}</Text>
          <Text size="small" className="text-ui-fg-subtle">
            {file ? `${(file.size / 1024).toFixed(0)} KB` : "Excel (.xlsx) ou CSV, até 15 MB e 10.000 linhas"}
          </Text>
        </button>
        <input
          ref={input}
          type="file"
          accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          className="hidden"
          onChange={(e) => pick(e.target.files?.[0])}
        />
        <div className="mt-4 flex justify-end">
          <Button onClick={submit} disabled={!file} isLoading={loading}>
            Ler planilha
          </Button>
        </div>
      </div>

      <div className="px-6 py-4">
        <Text size="small" weight="plus" className="mb-2">
          Não tem planilha? Baixe um modelo
        </Text>
        <div className="flex flex-wrap gap-2">
          {TEMPLATES.map((t) => (
            <div key={t.name} className="flex items-center gap-x-1">
              <Button variant="secondary" size="small" asChild>
                <a href={url(`/admin/product-import-templates/${t.name}.xlsx`)} download>
                  <ArrowDownTray />
                  {t.label} (.xlsx)
                </a>
              </Button>
              <Button variant="transparent" size="small" asChild>
                <a href={url(`/admin/product-import-templates/${t.name}.csv`)} download>
                  .csv
                </a>
              </Button>
            </div>
          ))}
        </div>
      </div>
    </Container>
  )
}
