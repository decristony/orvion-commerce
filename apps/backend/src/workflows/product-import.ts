import { emitEventStep } from "@medusajs/medusa/core-flows"
import { createStep, createWorkflow, StepResponse, WorkflowResponse } from "@medusajs/framework/workflows-sdk"
import { PRODUCT_IMPORT_MODULE } from "../modules/product-import"
import { IMPORT_CONFIRMED_EVENT } from "../modules/product-import/processor"
import type ProductImportModuleService from "../modules/product-import/service"

type QueueInput = { id: string; resetFinishedAt?: boolean }

/** Coloca a importação na fila. Compensação: volta ao status anterior se o workflow falhar. */
const queueProductImportJobStep = createStep(
  "queue-product-import-job",
  async (input: QueueInput, { container }) => {
    const service: ProductImportModuleService = container.resolve(PRODUCT_IMPORT_MODULE)
    const before = await service.retrieveImportJob(input.id, { select: ["id", "status", "finished_at"] })
    await service.updateImportJobs({
      id: input.id,
      status: "queued",
      ...(input.resetFinishedAt ? { finished_at: null } : {}),
    })
    return new StepResponse({ id: input.id }, { id: input.id, status: before.status, finished_at: before.finished_at })
  },
  async (prev, { container }) => {
    if (!prev) return
    const service: ProductImportModuleService = container.resolve(PRODUCT_IMPORT_MODULE)
    await service.updateImportJobs({ id: prev.id, status: prev.status, finished_at: prev.finished_at })
  }
)

/** Confirma/reprocessa: fila + evento que dispara o processamento em segundo plano. */
export const queueProductImportWorkflow = createWorkflow("queue-product-import", (input: QueueInput) => {
  const queued = queueProductImportJobStep(input)
  emitEventStep({ eventName: IMPORT_CONFIRMED_EVENT, data: { id: input.id } })
  return new WorkflowResponse(queued)
})

const createProductImportMappingStep = createStep(
  "create-product-import-mapping",
  async (input: { name: string; mapping: Record<string, string | null> }, { container }) => {
    const service: ProductImportModuleService = container.resolve(PRODUCT_IMPORT_MODULE)
    const created = await service.createImportMappings(input)
    return new StepResponse(created, created.id)
  },
  async (id, { container }) => {
    if (!id) return
    const service: ProductImportModuleService = container.resolve(PRODUCT_IMPORT_MODULE)
    await service.deleteImportMappings(id)
  }
)

export const createProductImportMappingWorkflow = createWorkflow(
  "create-product-import-mapping",
  (input: { name: string; mapping: Record<string, string | null> }) => new WorkflowResponse(createProductImportMappingStep(input))
)

const deleteProductImportMappingStep = createStep(
  "delete-product-import-mapping",
  async (id: string, { container }) => {
    const service: ProductImportModuleService = container.resolve(PRODUCT_IMPORT_MODULE)
    await service.softDeleteImportMappings(id)
    return new StepResponse(id, id)
  },
  async (id, { container }) => {
    if (!id) return
    const service: ProductImportModuleService = container.resolve(PRODUCT_IMPORT_MODULE)
    await service.restoreImportMappings(id)
  }
)

export const deleteProductImportMappingWorkflow = createWorkflow(
  "delete-product-import-mapping",
  (id: string) => new WorkflowResponse(deleteProductImportMappingStep(id))
)
