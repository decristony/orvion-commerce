import { defineRouteConfig } from "@medusajs/admin-sdk"
import { ArrowUpTray, SquaresPlus } from "@medusajs/icons"
import { Button, Heading, ProgressTabs, Text, toast } from "@medusajs/ui"
import { useEffect, useState } from "react"
import { Link, useSearchParams } from "react-router-dom"
import { api, type ImportJob, type Preview } from "../../lib/import-api"
import { History } from "./components/history"
import { MappingStep } from "./components/mapping-step"
import { ResultStep } from "./components/result-step"
import { ReviewStep } from "./components/review-step"
import { UploadStep } from "./components/upload-step"

type Step = "upload" | "mapping" | "review" | "result"

const STEPS: { id: Step; label: string }[] = [
  { id: "upload", label: "Enviar planilha" },
  { id: "mapping", label: "Conferir colunas" },
  { id: "review", label: "Revisar" },
  { id: "result", label: "Importar" },
]

/** Importador Inteligente: assistente de 4 passos. O passo atual fica na URL (?job=) para poder voltar. */
const ProductImportPage = () => {
  const [params, setParams] = useSearchParams()
  const [step, setStep] = useState<Step>("upload")
  const [preview, setPreview] = useState<Preview | null>(null)
  const [jobId, setJobId] = useState<string | null>(null)

  const openJob = async (id: string, status?: string) => {
    try {
      const st = status ?? (await api<{ import: ImportJob }>(`/admin/product-import/${id}`)).import.status
      if (st === "draft") {
        const p = await api<Preview>(`/admin/product-import/${id}`, { method: "POST", body: "{}" })
        setPreview(p)
        setStep(p.mapping_problems.length ? "mapping" : "review")
      } else {
        setJobId(id)
        setStep("result")
      }
      setParams({ job: id }, { replace: true })
    } catch (e) {
      toast.error("Não foi possível abrir a importação", { description: (e as Error).message })
    }
  }

  useEffect(() => {
    const id = params.get("job")
    if (id) void openJob(id) // só na abertura da página
  }, [])

  const afterUpload = (p: Preview) => {
    setPreview(p)
    setParams({ job: p.job.id }, { replace: true })
    if (p.job.status !== "draft") {
      setJobId(p.job.id)
      setStep("result")
    } else {
      setStep(p.mapping_problems.length ? "mapping" : "review")
    }
  }

  const reset = () => {
    setPreview(null)
    setJobId(null)
    setStep("upload")
    setParams({}, { replace: true })
  }

  const current = STEPS.findIndex((s) => s.id === step)

  return (
    <div className="flex flex-col gap-y-3">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <Heading level="h1">Importar produtos</Heading>
          <Text size="small" className="text-ui-fg-subtle">
            Cadastre ou atualize o catálogo inteiro a partir de uma planilha, sem cadastrar produto por produto.
          </Text>
        </div>
        <Button variant="secondary" asChild>
          <Link to="/product-import/cadastro">
            <SquaresPlus /> Cadastro em massa
          </Link>
        </Button>
      </div>

      <ProgressTabs value={step}>
        <ProgressTabs.List className="bg-ui-bg-base rounded-lg border">
          {STEPS.map((s, i) => (
            <ProgressTabs.Trigger
              key={s.id}
              value={s.id}
              status={i < current ? "completed" : i === current ? "in-progress" : "not-started"}
              disabled={s.id !== "mapping" || !preview || step === "result"}
              onClick={() => s.id === "mapping" && preview && step !== "result" && setStep("mapping")}
            >
              {s.label}
            </ProgressTabs.Trigger>
          ))}
        </ProgressTabs.List>
      </ProgressTabs>

      {step === "upload" && (
        <>
          <UploadStep onPreview={afterUpload} />
          <History onOpen={(j) => openJob(j.id, j.status)} />
        </>
      )}
      {step === "mapping" && preview && (
        <MappingStep
          preview={preview}
          onBack={reset}
          onDone={(p) => {
            setPreview(p)
            setStep("review")
          }}
        />
      )}
      {step === "review" && preview && (
        <ReviewStep
          preview={preview}
          onChange={setPreview}
          onMapping={() => setStep("mapping")}
          onConfirmed={(id) => {
            setJobId(id)
            setStep("result")
          }}
        />
      )}
      {step === "result" && jobId && <ResultStep jobId={jobId} onNew={reset} />}
    </div>
  )
}

export const config = defineRouteConfig({
  label: "Importar produtos",
  rank: 2,
  icon: ArrowUpTray,
})

export default ProductImportPage
