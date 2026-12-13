import { loadEnv, defineConfig, Modules, MedusaError } from "@medusajs/framework/utils"

loadEnv(process.env.NODE_ENV || "development", process.cwd())

/**
 * Configuração de UMA loja (uma instalação por cliente).
 * Tudo vem de variáveis de ambiente — ver docs/ENVIRONMENT.md.
 */

const isProduction = process.env.NODE_ENV === "production"
const REDIS_URL = process.env.REDIS_URL || undefined

function required(name: string): string {
  const value = process.env[name]
  if (!value) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, `Variável de ambiente obrigatória ausente: ${name}`)
  }
  return value
}

// Em produção, segredos fracos ou ausentes impedem a inicialização.
function secret(name: string): string {
  const value = required(name)
  if (isProduction && (value.length < 32 || value === "supersecret")) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, `${name} fraco: use ao menos 32 caracteres aleatórios`)
  }
  return value
}

if (isProduction && !REDIS_URL) {
  throw new MedusaError(MedusaError.Types.INVALID_DATA, "REDIS_URL é obrigatório em produção (eventos, workflows e locks)")
}

const workerMode = (process.env.MEDUSA_WORKER_MODE || "shared") as
  | "shared"
  | "worker"
  | "server"

// Módulos Redis só entram quando REDIS_URL existe; em dev sem Redis o Medusa usa os módulos em memória.
const redisModules = REDIS_URL
  ? [
      { resolve: "@medusajs/medusa/cache-redis", options: { redisUrl: REDIS_URL } },
      { resolve: "@medusajs/medusa/event-bus-redis", options: { redisUrl: REDIS_URL } },
      {
        resolve: "@medusajs/medusa/workflow-engine-redis",
        options: { redis: { redisUrl: REDIS_URL } },
      },
      {
        resolve: "@medusajs/medusa/locking",
        options: {
          providers: [
            {
              resolve: "@medusajs/medusa/locking-redis",
              id: "locking-redis",
              is_default: true,
              options: { redisUrl: REDIS_URL },
            },
          ],
        },
      },
    ]
  : []

const fileModule = process.env.S3_BUCKET
  ? {
      resolve: "@medusajs/medusa/file",
      key: Modules.FILE,
      options: {
        providers: [
          {
            resolve: "@medusajs/medusa/file-s3",
            id: "s3",
            options: {
              file_url: required("S3_FILE_URL"),
              access_key_id: required("S3_ACCESS_KEY_ID"),
              secret_access_key: required("S3_SECRET_ACCESS_KEY"),
              region: process.env.S3_REGION || "us-east-1",
              bucket: process.env.S3_BUCKET,
              endpoint: process.env.S3_ENDPOINT || undefined,
              prefix: process.env.S3_PREFIX || undefined,
              additional_client_config: {
                forcePathStyle: process.env.S3_FORCE_PATH_STYLE === "true",
              },
            },
          },
        ],
      },
    }
  : null

if (isProduction && !fileModule) {
  throw new MedusaError(MedusaError.Types.INVALID_DATA, "Armazenamento S3 é obrigatório em produção (S3_BUCKET e credenciais)")
}

module.exports = defineConfig({
  projectConfig: {
    databaseUrl: required("DATABASE_URL"),
    redisUrl: REDIS_URL,
    workerMode,
    http: {
      storeCors: required("STORE_CORS"),
      adminCors: required("ADMIN_CORS"),
      authCors: required("AUTH_CORS"),
      jwtSecret: secret("JWT_SECRET"),
      cookieSecret: secret("COOKIE_SECRET"),
    },
  },
  admin: {
    disable: process.env.DISABLE_MEDUSA_ADMIN === "true" || workerMode === "worker",
    backendUrl: process.env.MEDUSA_BACKEND_URL,
  },
  plugins: [
    // A loja entregue não depende do Medusa Cloud (ADR-009): o plugin é carregado por padrão e aqui é removido.
    { resolve: "@medusajs/cloud", options: { disabled: true } },
  ],
  modules: [
    ...redisModules,
    ...(fileModule ? [fileModule] : []),
    { resolve: "./src/modules/product-import" },
  ],
})
