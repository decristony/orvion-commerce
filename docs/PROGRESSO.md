# Registro de progresso

Ler este arquivo antes de iniciar qualquer fase. Ele diz o que já existe e o que foi decidido.

## Regras de trabalho combinadas
- Uma fase por vez. Ao terminar: revisão, registro aqui, plano da próxima fase e pedido de aprovação.
- Não marcar nada como pronto sem teste ou evidência.

## Fase 0 — Auditoria e Planejamento (concluída em 2026-12-12)
- Criada a pasta `loja-white-label` na Área de Trabalho (OneDrive).
- Documento: `docs/FASE-0-AUDITORIA.md`.
- Ambiente: Git 2.56.1 OK; **sem Node, Docker e WSL2**; 11,7 GB RAM.
- Versões-alvo: Medusa 2.23.x, Node 22.22+ LTS, Next.js 16.x (confirmar estável), pnpm workspaces.
- Decisões: storefront próprio (starter oficial arquivado), importador como módulo Medusa + UI Route, providers BR escritos do zero.
- Nenhum código criado ainda.

## 2026-12-12 — Pós Fase 0
- Projeto movido para `C:\dev\loja-white-label` (fora do OneDrive), por decisão do responsável.
- Fase 1 aprovada, mas ainda bloqueada: Node, WSL2 e Docker continuam não instalados (verificado).

## 2026-12-12 — Instalação de pré-requisitos
- Node.js **v26.15.0** (LTS atual do winget) + npm 11.21.3 instalados. Medusa pede "22.22+ somente LTS": 26 é LTS, mas confirmar compatibilidade na Fase 1 (fallback: Node 22 LTS via `.nvmrc`/Volta).
- WSL2: componente instalado; **falta reiniciar o PC** para ativar.
- Docker Desktop 4.102.0: 2 tentativas via winget falharam (UAC cancelado/expirado, código -5). **Ainda não instalado.**
- PC reiniciado. Verificado: WSL 3.0.1 (padrão v2) OK; Node v26.15.0 OK.
- Docker Desktop instalado na 3ª tentativa: Docker 29.10.1, Compose v5.8.1. Falta abrir o Docker Desktop uma vez (aceitar termos) para o daemon subir.
- **Pré-requisitos da Fase 1 concluídos.** Fase 1 aprovada pelo usuário; iniciar após o daemon do Docker responder (`docker info`).

## Fase 1 — Fundação (concluída em 2026-12-12)

### O que foi feito
- Monorepo npm workspaces + Turborepo na raiz (estrutura do starter oficial `create-medusa-app@2.23.2`, achatada para a raiz).
- Backend **Medusa 2.23.2** em `apps/backend` (pacote `@loja/backend`).
- Infra dev em Docker (`infra/compose/docker-compose.dev.yml`): Postgres 17, Valkey 8 (Redis), SeaweedFS (S3) + criação idempotente do bucket.
- `medusa-config.ts` 100% por variáveis de ambiente: módulos Redis (cache, event bus, workflow engine, locking), S3, worker mode, validação de segredos fortes e de Redis/S3 obrigatórios em produção.
- Independência: plugin `@medusajs/cloud` desativado; telemetria desativada.
- Seed demonstrativo europeu do starter deixou de rodar nas migrações (agora opcional: `npm run seed:demo -w apps/backend`). Script demo quebrado (`seed-demo-products.ts`) removido.
- Rota `GET /health/ready` (checa banco, não vaza detalhes do erro) + 4 testes unitários.
- Scripts `infra/scripts/create-admin.ps1|sh` (senha sem eco, mín. 12 caracteres).
- Docs: README.md, docs/ENVIRONMENT.md.

### Evidências (executado)
| Verificação | Resultado |
|---|---|
| `docker compose up --wait` | postgres, redis, s3 healthy; bucket `loja-media` criado |
| `medusa db:migrate` | concluído sem erros |
| `medusa develop` | ready na porta 9000; Redis conectado nos 4 módulos |
| `GET /health` / `GET /health/ready` | 200 / 200 `{status: ok}` |
| `GET /app` (admin) | 200 |
| `GET /admin/products` sem token | 401 |
| `GET /store/products` sem publishable key | 400 |
| Criar admin + login `/auth/user/emailpass` | OK (token JWT) |
| Upload `/admin/uploads` → leitura pública no S3 | 200, conteúdo íntegro |
| `tsc --noEmit` | sem erros |
| `npm run test:unit` | 4/4 passando |
| `npm run lint` | sem problemas |

### Decisões novas (ADR)
- ADR-008: **npm workspaces** em vez de pnpm — Node 26 não traz mais o corepack e o starter oficial usa npm.
- ADR-009: **Valkey** (BSD-3) no lugar do Redis 8 (AGPL) — licença mais simples para entregar ao cliente; mesmo protocolo.
- ADR-010: **SeaweedFS** (Apache-2.0) para S3 em dev — MinIO deixou de distribuir imagens da edição comunitária. Em produção, bucket S3/R2/Spaces do próprio cliente.
- ADR-011: Node 26.15 LTS validado com Medusa 2.23.2 (engines exige ≥ 22.23.4).

### Pendências e riscos conhecidos
- **RBAC nativo do Medusa é recurso licenciado (Enterprise).** Perfis de acesso (Fase 4/7) exigirão solução própria ou só "admin completo". Decidir antes da Fase 4.
- npm 11 não executou 5 scripts de instalação (`@swc/core`, `esbuild`, `protobufjs`, `msgpackr-extract`, `@medusajs/telemetry`). Tudo funcionou sem eles; reavaliar no build de produção (Fase 7).
- `medusa user -p` recebe a senha como argumento (visível na lista de processos por instantes). Aceitável em dev; revisar na Fase 7.
- Compose de homologação/produção, Dockerfile e Nginx ficam para a Fase 7.
- Admin de dev: credenciais em `apps/backend/.env.dev-admin` (fora do git).
- Sem commit ainda.

## Fase 2 — Comércio (concluída em 2026-12-12)

### O que foi feito
- `clients/_template/store.config.json`: configuração por cliente (nome, moeda, região, endereço do estoque, frete de teste).
- `src/scripts/setup-store.ts` (`npm run setup:store -w apps/backend`): configura a loja para o Brasil de forma **idempotente** — BRL padrão, região Brasil, região fiscal, local de estoque ligado ao canal, chave publicável, perfil de envio padrão, frete manual de teste (desligável). Não cria produtos.
- **Correção de segurança (IDOR/BOLA)**: `GET /store/orders/:id` era aberto por padrão no Medusa (qualquer pessoa com o ID via o pedido). Novo middleware `src/api/middlewares/order-ownership.ts` aplica a política descrita em docs/SECURITY.md.
- Testes de integração HTTP com banco real descartável (`integration-tests/http`): catálogo, variantes, categorias, coleções, estoque, clientes, carrinho, pedido, cancelamento, IDOR.
- Testes isolados do ambiente de dev: `.env.test` zera `REDIS_URL` e `S3_BUCKET` (o Medusa sempre carrega o `.env` de dev junto).
- Docs: DATABASE.md, API.md (esboço), SECURITY.md (início).

### Evidências (executado)
| Verificação | Resultado |
|---|---|
| `setup:store` 1ª execução | região, região fiscal, estoque, frete criados |
| `setup:store` 2ª execução | nada criado; contagem no banco = 1 de cada; 0 produtos |
| `catalog-inventory.spec.ts` | 8/8 |
| `customer-cart-order.spec.ts` | 11/11 |
| Testes unitários | 4/4 |
| `tsc` / lint | sem erros / sem problemas |

### Problemas encontrados e resolvidos
- Banco novo sem perfil de envio padrão → `setup-store` cria quando falta.
- Produto sem `shipping_profile_id` não pode ser comprado → regra documentada (DATABASE.md) e obrigatória para o importador.
- Testes usavam o Redis de dev por herança do `.env` → isolados.

### Pendências e riscos
- Pedido de visitante continua acessível por quem tiver o ID (necessário para confirmação). Avaliar token por e-mail na Fase 6.
- Código de busca do starter (`src/search/helpers/resolve-product-ids.ts`) gera aviso ao excluir opção de produto com o event bus Redis. Não quebra nada; revisar na Fase 5 (busca).
- RBAC licenciado (decidir antes da Fase 4).
- Pagamento ainda é o provider de sistema (sem cobrança) até a Fase 6.

## Próximo passo
Fase 3 — Importador Inteligente (aguardando aprovação). Plano em docs/FASE-3-PLANO.md.
