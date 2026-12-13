import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"
import { IMPORT_CONFIRMED_EVENT, processImportJob } from "../modules/product-import/processor"

/** Processa importações confirmadas em segundo plano (worker ou modo shared). */
export default async function productImportConfirmed({ event, container }: SubscriberArgs<{ id: string }>) {
  await processImportJob(container, event.data.id)
}

export const config: SubscriberConfig = {
  event: IMPORT_CONFIRMED_EVENT,
}
