# Variáveis de ambiente

Dois arquivos, ambos **fora do git** (há modelos versionados):

| Arquivo | Modelo | Usado por |
|---|---|---|
| `.env` (raiz) | `.env.example` | `docker compose` da infraestrutura |
| `apps/backend/.env` | `apps/backend/.env.template` | backend Medusa |

## Backend (`apps/backend/.env`)
| Variável | Obrigatória | Descrição |
|---|---|---|
| `NODE_ENV` | sim | `development` / `production` |
| `DATABASE_URL` | sim | Postgres exclusivo da loja |
| `REDIS_URL` | **produção** | Liga event bus, cache, workflow engine e locking em Redis. Sem ela (só dev) usa módulos em memória |
| `JWT_SECRET`, `COOKIE_SECRET` | sim | Em produção: ≥ 32 caracteres aleatórios, senão o backend **não inicia** |
| `STORE_CORS`, `ADMIN_CORS`, `AUTH_CORS` | sim | Domínios permitidos, separados por vírgula |
| `MEDUSA_WORKER_MODE` | não | `shared` (padrão), `server` ou `worker` |
| `DISABLE_MEDUSA_ADMIN` | não | `true` desliga o painel (forçado em `worker`) |
| `MEDUSA_BACKEND_URL` | não | URL pública do backend usada pelo admin |
| `S3_BUCKET` | **produção** | Ativa o armazenamento S3. Sem ela (só dev) usa o provider local do Medusa |
| `S3_FILE_URL` | com S3 | URL pública base dos arquivos |
| `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | com S3 | Credenciais do bucket do **cliente** |
| `S3_REGION` | não | padrão `us-east-1` (R2: `auto`) |
| `S3_ENDPOINT` | não | SeaweedFS/MinIO/R2/Spaces; vazio para AWS |
| `S3_FORCE_PATH_STYLE` | não | `true` para SeaweedFS/MinIO |
| `S3_PREFIX` | não | prefixo das chaves |
| `MEDUSA_DISABLE_TELEMETRY` | recomendado | `true` — sem envio de dados de uso ao Medusa |

### Importador (todas opcionais; padrão entre parênteses)
| Variável | Descrição |
|---|---|
| `PRODUCT_IMPORT_MAX_MB` (15), `PRODUCT_IMPORT_MAX_ROWS` (10000) | limites da planilha |
| `PRODUCT_IMPORT_BATCH_SIZE` (25) | produtos por lote no processamento |
| `PRODUCT_IMPORT_DRAFT_TTL_DAYS` (7) | dias até apagar rascunho não confirmado |
| `PRODUCT_IMPORT_ZIP_MAX_MB` (200), `PRODUCT_IMPORT_ZIP_MAX_FILES` (2000), `PRODUCT_IMPORT_ZIP_MAX_UNCOMPRESSED_MB` (1024) | limites do ZIP de imagens |
| `PRODUCT_IMPORT_IMAGE_MAX_MB` (10) | tamanho máximo de cada imagem |
| `PRODUCT_IMPORT_URL_TIMEOUT_MS` (15000) | tempo máximo para baixar uma imagem por URL |
| `PRODUCT_IMPORT_OWN_FILE_URL_PREFIXES` | outros prefixos de URL do armazenamento da própria loja (além de `S3_FILE_URL` e `MEDUSA_BACKEND_URL/static`) |
| `PRODUCT_IMPORT_URL_ALLOWED_HOSTS` | **só dev/teste** — hosts liberados da proteção SSRF; ignorada em produção |

## Arquivos locais de desenvolvimento
- `apps/backend/.env.dev-admin`: credenciais do admin **de desenvolvimento** criado na Fase 1. Ignorado pelo git; nunca usar em produção.

### Painel
| Variável (padrão) | Para que serve |
|---|---|
| `LOW_STOCK_THRESHOLD` (5) | a partir de quantas unidades disponíveis a variante aparece em "Estoque baixo" |
| `STORE_TIMEZONE` (America/Sao_Paulo) | fuso usado para agrupar vendas por dia no painel |
