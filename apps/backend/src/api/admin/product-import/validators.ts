import { z } from "@medusajs/framework/zod"
import { FIELD_BY_KEY } from "../../../modules/product-import/core"

export const modeSchema = z.enum(["create", "update", "upsert", "stock", "price"])

export const mappingSchema = z
  .record(z.string().max(300), z.string().nullable())
  .refine((m) => Object.values(m).every((f) => f === null || FIELD_BY_KEY.has(f)), "campo desconhecido no mapeamento")
  .refine((m) => Object.keys(m).length <= 200, "mapeamento com colunas demais")

export const previewBodySchema = z.object({
  mode: modeSchema.default("create"),
  mapping: z
    .string()
    .optional()
    .transform((s, ctx) => {
      if (!s) return undefined
      try {
        return mappingSchema.parse(JSON.parse(s))
      } catch {
        ctx.addIssue({ code: "custom", message: "mapping inválido" })
        return z.NEVER
      }
    }),
  mapping_id: z.string().optional(),
})

export const updateBodySchema = z.object({
  mode: modeSchema.optional(),
  mapping: mappingSchema.optional(),
  rows: z
    .array(
      z.object({
        row_number: z.number().int().min(1),
        cells: z.record(z.string().max(300), z.string().max(5000)),
      })
    )
    .max(500)
    .optional(),
})

export const saveMappingSchema = z.object({
  name: z.string().min(1).max(120),
  mapping: mappingSchema,
})
