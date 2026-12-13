# Loja White-Label

Fundação de e-commerce da agência: **Medusa v2 (2.23.2)** + storefront Next.js (Fase 5).
Cada cliente recebe **uma instalação isolada** (banco, Redis, bucket, credenciais e domínio próprios).

> Estado atual: **Fase 1 — Fundação concluída.** Ver [docs/PROGRESSO.md](docs/PROGRESSO.md).

## Requisitos
- Node.js ≥ 22.23.4 LTS (testado com 26.15.0)
- Docker Desktop (WSL2 no Windows) ou Docker Engine no Linux
- Git

## Começo rápido (desenvolvimento)
```bash
cp .env.example .env                                   # infraestrutura (compose)
cp apps/backend/.env.template apps/backend/.env        # backend: preencha JWT_SECRET e COOKIE_SECRET
npm install
npm run infra:up                                       # Postgres 17, Valkey 8, SeaweedFS (S3) + bucket
npm run db:migrate -w apps/backend
./infra/scripts/create-admin.ps1 -Email voce@exemplo.com   # ou create-admin.sh no Linux
npm run backend:dev                                    # http://localhost:9000/app
```

## Verificações
| Comando / URL | Esperado |
|---|---|
| `GET /health` | `OK` (processo vivo) |
| `GET /health/ready` | `{"status":"ok"}` (banco acessível); 503 se não |
| `npm run test -w apps/backend` | testes unitários |
| `npm run lint -w apps/backend` | sem problemas |

## Estrutura
```
apps/backend       Medusa v2 (API, admin, workflows, módulos)
apps/storefront    (Fase 5)
packages/          código compartilhado (Fase 3: import-core)
clients/_template  configuração por cliente
infra/compose      docker compose por ambiente
infra/scripts      scripts operacionais (admin, backup…)
docs/              documentação e registro de progresso
```

## Independência
- Sem dependência do Medusa Cloud (plugin `@medusajs/cloud` desativado em `medusa-config.ts`).
- Telemetria do Medusa desativada (`MEDUSA_DISABLE_TELEMETRY=true`).
- Nenhuma chamada a servidores da agência.

Licença: MIT (núcleo Medusa também MIT).
