import { authenticate, configureStoreSearch, defineMiddlewares } from "@medusajs/framework/http"
import { mkdirSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import multer from "multer"
import { enforceOrderOwnership } from "./middlewares/order-ownership"
import { IMPORT_LIMITS } from "../modules/product-import/preview"
import { ZIP_LIMITS } from "../modules/product-import/images/zip"

// Upload da planilha em memória, com limite de tamanho e de quantidade de arquivos.
const importUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: IMPORT_LIMITS.maxBytes, files: 1, fields: 10 },
})

// ZIP de imagens vai para uma pasta temporária (pode ser grande); o nome é aleatório (multer),
// nunca o enviado pelo usuário. A rota apaga o arquivo ao terminar.
const zipTmpDir = path.join(os.tmpdir(), "loja-import")
mkdirSync(zipTmpDir, { recursive: true })
const zipUpload = multer({
  dest: zipTmpDir,
  limits: { fileSize: ZIP_LIMITS.maxZipBytes, files: 1, fields: 5 },
})

export default defineMiddlewares({
  routes: [
    {
      // The product index declares filterable `status` and `sales_channel_ids`, so
      // the route narrows it to published products in the key's sales channels.
      method: ["POST"],
      matcher: "/store/search",
      middlewares: [
        configureStoreSearch({
          allowed_indexes: {
            product: true,
          },
        }),
      ],
    },
    {
      // IDOR/BOLA: ver src/api/middlewares/order-ownership.ts e docs/SECURITY.md
      method: ["GET"],
      matcher: "/store/orders/:id",
      middlewares: [
        authenticate("customer", ["session", "bearer"], { allowUnauthenticated: true }),
        enforceOrderOwnership,
      ],
    },
    {
      method: ["POST"],
      matcher: "/admin/product-import",
      bodyParser: false,
      middlewares: [importUpload.single("file")],
    },
    {
      method: ["POST"],
      matcher: "/admin/product-import/:id/images",
      bodyParser: false,
      middlewares: [zipUpload.single("file")],
    },
  ],
})
