# FASE 0 — Auditoria e Planejamento

Data: 2026-12-12 · Status: **aguardando aprovação para a Fase 1**

---

## 1. Diagnóstico do ambiente (verificado nesta máquina)

| Item | Situação | Impacto |
|---|---|---|
| Pasta do projeto | `Desktop\loja-white-label` (vazia, criada agora) | Projeto começa do zero |
| Git | 2.56.1 instalado | OK |
| Node.js / npm / pnpm | **Não instalados** | Bloqueia Fase 1 |
| Docker / Docker Compose | **Não instalados** | Bloqueia Fase 1 (Postgres, Redis, MinIO) |
| WSL2 | **Não instalado** (só o stub do Windows) | Docker Desktop precisa dele |
| PostgreSQL / Redis locais | Não instalados | Serão rodados via Docker (não instalar no Windows) |
| Hardware | i3-1220P, 11,7 GB RAM, 101 GB livres | Suficiente para dev; Docker + Medusa + Next.js juntos ficam no limite de RAM |
| Local da pasta | Dentro do **OneDrive** (Área de Trabalho sincronizada) | Risco: `node_modules` com milhares de arquivos sincronizando, travamentos e locks de arquivo |

**Recomendação sobre o OneDrive:** manter a documentação aqui, mas, se possível, desenvolver em `C:\dev\loja-white-label` (fora do OneDrive), ou excluir `node_modules` da sincronização. Decisão sua.

---

## 2. Documentação oficial consultada (dez/2026)

| Tecnologia | Fato verificado | Fonte |
|---|---|---|
| Medusa | Última estável **v2.23.2** (03/dez). v2.23.0 trouxe Express 5, React 19, Vite 8, Tailwind 4 | github.com/medusajs/medusa/releases |
| Medusa — Node | **Node.js v22.22.0+ (somente LTS)** | docs.medusajs.com/learn/installation |
| Medusa — Redis | Opcional em dev (cai para módulos em memória); em produção usar Redis (sessão, cache `@medusajs/caching-redis`) | docs medusa-config / caching redis |
| Medusa — Worker mode | `workerMode`: `shared` / `server` / `worker`; worker com `ADMIN_DISABLED=true` | docs worker-mode |
| Medusa — Estoque | InventoryItem → InventoryLevel (`stocked_quantity`, `reserved_quantity`, `incoming_quantity`) por StockLocation; ReservationItem | docs inventory/concepts |
| Medusa — Import CSV nativo | Existe no admin, 1 linha = 1 variante, roda em background; exige file storage. Sem mapeamento de colunas, XLSX ou ZIP | docs user-guide/products/import |
| Medusa — Admin customizável | UI Routes (`src/admin/routes/<nome>/page.tsx`) + Widgets | docs admin/ui-routes |
| Medusa — Arquivos | Provider `@medusajs/medusa/file-s3` (MinIO com `forcePathStyle`, R2, AWS, Spaces). Só 1 provider por instalação | docs file/s3 |
| Licença | Medusa core **MIT** (Enterprise Edition fica fora do MIT) | LICENSE do repo |
| Storefront oficial | `nextjs-starter-medusa` MIT, **porém arquivado em 02/07/2026 (somente leitura)** | GitHub |
| Next.js | 16.5 publicado em 02/12/2026; 16.4 usa React 19.3 | nextjs.org/blog |
| Gateways BR | Mercado Pago, Pagar.me, Asaas, PagBank, Melhor Envio: **nenhum oficial** no Medusa (oficiais: Stripe, Adyen, PayPal, ShipStation) | docs integrations |

Pontos a confirmar na Fase 1, antes de fixar versões: se o Next.js 16.5 está marcado como estável e qual versão do `@medusajs/js-sdk` acompanha a v2.23.x.

---

## 3. Riscos identificados

| # | Risco | Prob. | Impacto | Mitigação |
|---|---|---|---|---|
| R1 | Ambiente sem Node/Docker/WSL | Certa | Alto | Instalar Node 22 LTS, WSL2 e Docker Desktop antes da Fase 1 |
| R2 | Starter Next.js oficial arquivado | Certa | Médio | Criar storefront próprio com Next.js + `@medusajs/js-sdk`, usando o starter só como referência (MIT) |
| R3 | Sem adaptadores oficiais BR de pagamento/frete | Certa | Alto | Escrever providers próprios (Payment Module Provider / Fulfillment Provider) seguindo a doc de cada gateway. Homologar com sandbox real; nada é "pronto" só com mock |
| R4 | Importador nativo não atende à seção 7 | Certa | Alto | Módulo próprio `product-import` (workflows + UI Route), usando os workflows oficiais de criação/atualização de produto e estoque |
| R5 | Medusa lança releases quase semanais | Alta | Médio | Fixar versões exatas (`2.23.x`), atualizar só com testes |
| R6 | RAM de 11,7 GB | Média | Médio | Em dev: `workerMode: shared`, sem Redis inicialmente, MinIO só quando testar upload |
| R7 | Projeto no OneDrive | Média | Médio | Ver seção 1 |
| R8 | Termos "promessa de produção" (LGPD, PCI) | — | Alto | Documentar responsabilidades; cartão sempre tokenizado no gateway |

---

## 4. Arquitetura proposta

```mermaid
flowchart LR
  subgraph Cliente["Instalação ISOLADA por cliente (servidor do cliente)"]
    SF[Storefront Next.js] -->|Store API + publishable key| MB[Medusa server]
    ADM[Admin Medusa + UI Routes\nImportador Inteligente] -->|Admin API| MB
    MB --> PG[(PostgreSQL)]
    MB --> RD[(Redis)]
    MW[Medusa worker\nimportações, e-mails, webhooks] --> PG
    MW --> RD
    MB --> S3[(S3/MinIO/R2 do cliente)]
    MW --> S3
    NG[Nginx + HTTPS] --> SF
    NG --> MB
  end
  PAY[Gateways BR / Stripe] -->|webhooks assinados| NG
  ACC[Agency Control Center\nopcional, offline das lojas] -. gera config/.env e checklists .-> Cliente
```

Princípios:
- **1 cliente = 1 instalação** (banco, Redis, bucket, chaves e domínio próprios). Sem multi-tenant.
- **Monorepo da agência** com o núcleo versionado; cada cliente recebe um **fork/cópia** com sua pasta de tema e config. Atualizações do núcleo entram por merge controlado, nunca sobrescrevendo customizações.
- Storefront sem regra de negócio: preço, desconto, frete e estoque sempre vêm do Medusa.
- Agency Control Center é só uma ferramenta de geração (CLI + painel simples); nenhuma loja consulta ele em tempo de execução. Sem telemetria oculta.

### Estrutura de diretórios proposta

```
loja-white-label/
├─ apps/
│  ├─ backend/                 # Medusa v2.23.x
│  │  └─ src/
│  │     ├─ modules/
│  │     │  ├─ product-import/       # Importador Inteligente (jobs, mapeamentos, relatórios)
│  │     │  ├─ payment-mercadopago/  # providers BR (um por pasta)
│  │     │  ├─ payment-pagarme/ ...
│  │     │  └─ fulfillment-melhorenvio/ ...
│  │     ├─ workflows/         # import, estoque, preço
│  │     ├─ api/               # rotas admin/store customizadas + webhooks
│  │     ├─ subscribers/       # e-mails, eventos de pedido
│  │     ├─ jobs/              # limpeza de temporários, reconciliação
│  │     └─ admin/routes/      # telas do importador, dashboard
│  ├─ storefront/              # Next.js + Tailwind + @medusajs/js-sdk
│  │  └─ src/{app,components,lib,themes}
│  └─ agency-center/           # Fase 8 (CLI de provisionamento + painel opcional)
├─ packages/
│  ├─ ui/                      # design system (tokens, componentes)
│  ├─ import-core/             # parser CSV/XLSX, aliases, validação (puro, testável)
│  └─ config/                  # eslint, tsconfig, prettier
├─ clients/
│  └─ _template/               # theme.json, .env.example, conteúdo institucional
├─ infra/
│  ├─ docker/                  # Dockerfiles
│  ├─ compose/                 # dev / homologação / produção
│  ├─ nginx/
│  └─ scripts/                 # backup, restore, provisionamento
├─ docs/                       # os 15 documentos obrigatórios + diagramas
└─ tests/e2e/                  # Playwright
```

Gerenciador de pacotes: **pnpm workspaces** (economiza disco/RAM na máquina e funciona bem com monorepo).

---

## 5. Decisões arquiteturais (ADR resumidas)

| ADR | Decisão | Alternativa descartada | Motivo |
|---|---|---|---|
| 001 | Medusa **2.23.x** fixado | `latest` | Releases frequentes quebram builds |
| 002 | Storefront próprio | Clonar starter arquivado | Starter sem manutenção desde jul/2026 |
| 003 | Importador como módulo + UI Route no admin Medusa | App separado | Mesmo login/RBAC do admin, menos infra |
| 004 | Parser/validação em `packages/import-core` puro | Lógica dentro da rota | Testável sem banco; reaproveitável |
| 005 | XLSX via `exceljs` (verificar licença/manutenção na Fase 3) | `xlsx`/SheetJS do npm | Versão do npm do SheetJS está desatualizada |
| 006 | Instância por cliente via Docker Compose em VPS | Multi-tenant | Requisito de isolamento e transferência |
| 007 | MinIO em dev, S3/R2 do cliente em produção | Disco local | Mesmo provider S3 em todos os ambientes |

---

## 6. Plano de execução (resumo por fase)

| Fase | Entrega principal | Critério de saída |
|---|---|---|
| 1 Fundação | Monorepo, Medusa 2.23.x, Postgres/Redis/MinIO em Docker, `.env.example`, admin criado por script, lint/test configurados | `docker compose up` sobe tudo; health check OK; admin loga; 1 teste rodando |
| 2 Comércio | Região BRL, canal de venda, stock location, produtos/variantes/categorias/coleções, cliente, carrinho, pedido | Testes de integração dos fluxos via Store/Admin API |
| 3 Importador | import-core (CSV/XLSX, aliases, validação), jobs assíncronos, modos, ZIP/URLs com proteção SSRF/zip-slip, relatório, modelos de planilha, formulário múltiplo | Testes da seção 7.11 passando; importação de catálogo real ponta a ponta |
| 4 Painel | Dashboard com dados reais, atalhos, importador em destaque | Estados vazios/erro/carregando |
| 5 Storefront | Tema configurável, páginas da seção 13, SEO | Lighthouse e acessibilidade básicos |
| 6 Checkout/Integrações | 1 gateway BR homologado em sandbox (sugestão: Mercado Pago), 1 frete (Melhor Envio), cupons, e-mails | Pedido de teste pago em sandbox + webhook validado |
| 7 Segurança/Produção | Auditoria OWASP, rate limit, backup/restore testado, compose de produção, Nginx/HTTPS | Restauração feita em outro diretório/servidor |
| 8 Entrega | Provisionamento, CLIENT-HANDOFF, Agency Center | Checklist da seção 24 com evidências |

A cada fase: revisão do que foi feito, registro em `docs/PROGRESSO.md` e pedido de aprovação antes de seguir.

---

## 7. Pré-requisitos para iniciar a Fase 1 (ação sua)

1. Instalar **Node.js 22 LTS** (≥ 22.22.0) — nodejs.org.
2. Instalar **WSL2**: `wsl --install` (PowerShell como administrador, reinicia o PC).
3. Instalar **Docker Desktop** (usa WSL2) e abrir uma vez.
4. Decidir sobre o local: manter no OneDrive ou mover para `C:\dev`.

Depois disso, a Fase 1 instala pnpm via `corepack` e cria o projeto.

---

## 8. Critérios de aceite da Fase 0

- [x] Ambiente examinado (seção 1)
- [x] Versões e docs oficiais conferidas (seção 2)
- [x] Incompatibilidades e riscos listados (seção 3)
- [x] Arquitetura e diretórios propostos (seção 4)
- [x] Plano por fase com critérios de saída (seção 6)
- [ ] Aprovação do responsável para iniciar a Fase 1
