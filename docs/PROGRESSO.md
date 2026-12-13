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

## Fase 3 — Importador Inteligente (concluída em 2026-12-13)
Aprovada em 2026-12-12 ("ok"). Em 2026-12-12 à noite o responsável autorizou seguir com as etapas seguintes sem esperar aprovação ("pode ir fazendo, amanhã eu vejo o que foi feito"). Por isso, cada etapa fica registrada aqui com evidências para revisão. Nada foi enviado ao GitHub depois do commit da Fase 2.

### Etapa 3A — Núcleo + backend + API (concluída em 2026-12-12)
**O que foi feito**
- Núcleo puro em `apps/backend/src/modules/product-import/core/` (ADR-012): leitura CSV/XLSX, aliases de colunas, números BR, validação por linha/coluna, plano de importação (agrupamento produto + variantes), CSV de erros.
- Módulo `productImport` (tabelas `product_import_job` e `product_import_mapping`, migração aplicada no banco de dev).
- `processor.ts`: processamento em segundo plano (subscriber do evento `product-import.confirmed`), em lotes (`PRODUCT_IMPORT_BATCH_SIZE`, padrão 25), com lock (uma importação por vez), progresso salvo a cada lote, retomada sem duplicar e falha isolada por produto. Criação de produtos em lote com fallback produto a produto se o lote falhar.
- Workflows (`src/workflows/product-import.ts`) para fila/confirmação e mapeamentos salvos (com compensação).
- API admin (todas exigem login de administrador):

| Rota | O que faz |
|---|---|
| `POST /admin/product-import` | envia planilha (multipart `file`, opcional `mode`, `mapping` JSON, `mapping_id`) → pré-visualização. Não grava produtos. |
| `GET /admin/product-import` | histórico |
| `GET/POST /admin/product-import/:id` | status/progresso/relatório · corrigir mapeamento ou modo do rascunho |
| `POST /admin/product-import/:id/confirm` | confirma (202). Idempotente. 409 se houver outra em andamento |
| `POST /admin/product-import/:id/retry` | reprocessa falhas sem duplicar |
| `GET /admin/product-import/:id/errors` | CSV só com linhas rejeitadas + motivo |
| `GET/POST /admin/product-import-mappings`, `DELETE …/:id` | mapeamentos salvos |
| `GET /admin/product-import-fields` | campos, obrigatórios por modo e limites |
| `GET /admin/product-import-templates/:nome` | modelos (lista fechada, sem path traversal) |

- Modelos em `apps/backend/assets/import-templates/` (XLSX com aba "Instruções" + CSV): produtos simples, com variantes, atualização de estoque, atualização de preços. Gerados por `infra/scripts/generate-import-templates.py` (openpyxl).
- Job agendado `product-import-cleanup` (03:30): apaga rascunhos não confirmados com mais de `PRODUCT_IMPORT_DRAFT_TTL_DAYS` (7) dias.
- Limites por env: `PRODUCT_IMPORT_MAX_MB` (15), `PRODUCT_IMPORT_MAX_ROWS` (10.000). Upload em memória (multer), 1 arquivo.

**Evidências (executado)**
- `tsc` sem erros; lint "No lint issues found".
- Testes unitários: 50/50 — núcleo (37 + desempenho 5.000 linhas = 1.000 produtos × 5 variantes em < 5 s) + modelos (8: cada modelo XLSX/CSV é reconhecido sem coluna sobrando e sem linha inválida) + readiness (4).
- Suíte de integração completa (Fases 2 e 3A): 35/35.
- Testes de integração do importador (`integration-tests/http/product-import.spec.ts`): 16/16 — autenticação; planilha própria com cabeçalhos diferentes (mapeamento automático, pré-visualização sem gravar, produto vendável na loja); XLSX de variantes (1 produto × 6 variantes); reenvio idêntico não duplica; criar+atualizar por SKU; só estoque; só preço; erros por linha + CSV de erros + importação parcial; confirmar sem válidos é recusado; correção e reuso de mapeamento salvo; arquivo vazio e corrompido; download de modelo e path traversal; falha no meio + reprocessamento sem duplicar; falha de um produto no lote não derruba os outros; 300 produtos em lote com progresso visível e bloqueio de importação simultânea (409).
- Desempenho medido (dev, Windows, Postgres em Docker): 300 produtos em ~14 s com criação em lote (antes ~45 s produto a produto). Estimativa: ~4 min para 5.000 produtos simples.

**Decisões (ADR)**
- ADR-012: núcleo do importador **dentro do módulo do backend** (`src/modules/product-import/core`), não em `packages/import-core`. É código puro (sem Medusa) e testado isolado; separar em pacote só se outro app precisar. Evita build extra no monorepo.
- ADR-013: leitura de XLSX com **read-excel-file** (MIT, mantido) em vez de exceljs (sem release recente). Modelos gerados em Python/openpyxl (só ferramenta de dev).
- ADR-014: planilha guardada como JSON na própria importação (sem arquivo temporário em disco) → retomada e relatório não dependem do arquivo original; rascunhos expiram em 7 dias.

**Limitações conhecidas (documentadas, não escondidas)**
- Adicionar **variantes novas a um produto que já existe** via planilha ainda não é suportado: a linha fica como falha com mensagem clara. Planejado para depois (precisa criar opções/valores novos no produto).
- Categoria e coleção precisam existir na loja (o importador não cria categorias automaticamente — evita lixo por erro de digitação). Mensagem indica a categoria não encontrada.
- Preço em BRL (moeda padrão da loja). Multi-moeda não está no escopo.
- Sem rollback total (decisão do plano): lotes concluídos permanecem; o relatório mostra o resto.

### Etapa 3B — Imagens (concluída em 2026-12-13)
**O que foi feito**
- Coluna **Imagens** (aliases: Imagens, Fotos, Image Src, URL imagem…): URLs http/https e/ou nomes de arquivo do ZIP, separados por `|`. A primeira imagem é a principal (thumbnail).
- **ZIP de imagens** por rascunho: `POST/DELETE /admin/product-import/:id/images` (multipart `file`). Associação automática pelo nome do arquivo = SKU ou handle (`CAM-P-PR.jpg` principal, `CAM-P-PR-2.jpg`, `CAM-P-PR_3.png`, `CAM-P-PR (4).webp`), também dentro de pastas. Pré-visualização mostra aceitas, recusadas (com motivo) e sem produto.
- **Segurança do ZIP** (`images/zip.ts`): nada é gravado com o nome vindo do ZIP; `..`/caminho absoluto recusa o ZIP; link simbólico e arquivo com senha recusados; limites de quantidade de arquivos, tamanho por imagem e total descompactado contados nos bytes realmente lidos (zip bomb); lixo do sistema (`__MACOSX`, `Thumbs.db`) ignorado; ZIP vai para pasta temporária com nome aleatório e é apagado ao final.
- **Validação da imagem pelo conteúdo** (magic bytes): JPEG, PNG, WebP, GIF, AVIF. SVG recusado (pode conter script). Dimensões lidas (máx. 10.000 px por lado, 60 MP). Conteúdo repetido no ZIP é enviado uma vez só (hash).
- **URLs externas com proteção SSRF** (`images/safe-download.ts`): só http/https e portas 80/443; sem usuário/senha; IP validado **depois** do DNS e a conexão usa esse IP (evita DNS rebinding); bloqueia privados, loopback, link-local (169.254.169.254 — metadados de nuvem), CGNAT, multicast, reservados e IPv4 dentro de IPv6; redirecionamentos (máx. 3) revalidados; tempo e tamanho máximos. A imagem é baixada no processamento, validada e **hospedada no armazenamento da loja** (não fica apontando para o site de terceiros).
- URLs do próprio armazenamento da loja (S3_FILE_URL, `MEDUSA_BACKEND_URL/static`) são usadas sem novo download.
- Falha de imagem não derruba o produto: o produto entra, a falha aparece no relatório e a importação fica "concluída com pendências".
- Atualização com imagens **substitui** as imagens do produto (documentado na tela e aqui).
- Limpeza: rascunhos expirados apagam também as imagens enviadas; ZIPs temporários com mais de 1 dia são removidos.
- Bibliotecas novas (todas MIT, mantidas): yauzl 3.4 (ZIP), image-size 2.3 (dimensões), ipaddr.js 2.5 (classificação de IP). file-type não foi usado (só ESM e pesado; 5 formatos com magic bytes próprios).
- Env novas: `PRODUCT_IMPORT_ZIP_MAX_MB` (200), `PRODUCT_IMPORT_ZIP_MAX_FILES` (2000), `PRODUCT_IMPORT_IMAGE_MAX_MB` (10), `PRODUCT_IMPORT_ZIP_MAX_UNCOMPRESSED_MB` (1024), `PRODUCT_IMPORT_URL_TIMEOUT_MS` (15000), `PRODUCT_IMPORT_OWN_FILE_URL_PREFIXES`, `PRODUCT_IMPORT_URL_ALLOWED_HOSTS` (**só dev/teste; ignorada em produção**).

**Evidências (executado)**
- Testes unitários de imagens (`images.unit.spec.ts`): magic bytes (texto, SVG e HTML recusados), dimensões, imagem truncada, coluna Imagens (javascript:, file:, ftp:, usuário/senha, `../`), associação por nome, plano com ZIP, ZIP seguro (zip-slip, symlink, zip bomb, limite de arquivos e de total, arquivo que não é ZIP), SSRF (14 endereços, bloqueio por IP/localhost/metadados/IPv6/decimal/porta, redirecionamento para rede interna, loop, tamanho, tempo, 404, lista liberada ignorada em produção).
- Integração (`product-import-images.spec.ts`) 4/4: fluxo ZIP + URLs (associação por SKU, handle e coluna; recusadas; sem dono; URL interna bloqueada vira pendência; página HTML recusada; imagem externa re-hospedada); zip-slip e não-ZIP → 400; remover ZIP; atualização substitui imagens.
- Suíte completa: unitários 90/90, integração 39/39.

**Limitações**
- Imagens são do produto (não por variante). Imagem por variante fica para depois.
- As imagens do ZIP são enviadas ao armazenamento já na pré-visualização (antes de confirmar); se o rascunho não for confirmado, são apagadas na limpeza (7 dias) ou ao trocar/remover o ZIP.

### Etapa 3C — Telas no painel (concluída em 2026-12-13)
**O que foi feito** (`apps/backend/src/admin/`)
- Menu do admin: **Importar produtos** (com submenu **Cadastro em massa**).
- Assistente em 4 passos (`routes/product-import`): (1) enviar planilha — modo, mapeamento salvo, arrastar/soltar, modelos para baixar; (2) conferir colunas — exemplos por coluna, troca de campo, aviso de campo duplicado, salvar mapeamento; (3) revisar — resumo, ZIP de imagens, abas "com erro / com aviso / o que vai mudar", **correção da linha na própria tela** (recalcula na hora), troca de modo, CSV das linhas com erro, confirmação com resumo; (4) importar — progresso ao vivo, relatório (criados, atualizados, variantes, falhas, linhas recusadas, pendências de imagem), reprocessar falhas, baixar CSV. Histórico das últimas importações; a URL guarda a importação aberta (`?job=`).
- **Cadastro em massa** (`routes/product-import/cadastro`): vários produtos numa tela; adicionar/duplicar/remover; variações com gerador de combinações (ex.: Tamanho × Cor) mantendo preço/estoque já digitados; SKU sugerido; categoria com sugestões da loja; imagens (envio pelo upload do Medusa); rascunho salvo no navegador; exportar CSV (com proteção contra fórmula ao abrir no Excel); "Revisar e importar" gera a planilha e passa **pelo mesmo pipeline** do importador (mesma validação, pré-visualização e confirmação — um único caminho de gravação).
- Backend para as telas: correção de células (`POST /admin/product-import/:id` com `rows`), células das linhas com problema na pré-visualização.
- **Vigia** (`jobs/product-import-watchdog.ts`, a cada minuto): retoma importação que ficou "na fila" > 2 min (evento perdido em reinício/deploy) ou "processando" sem progresso > 10 min (processo caiu). Seguro repetir (lock + pula concluídos).

**Evidências (executado)**
- `tsc` (backend e admin) sem erros; lint limpo; `medusa build` (backend + painel) concluído.
- Teste no navegador (painel em dev, porta 9001): menu com "Importar produtos" e "Cadastro em massa"; envio de planilha com cabeçalhos próprios → revisão (1 válido, 2 com erro); correção da linha 3 na própria tela → revalidou (2 produtos); confirmação → relatório "concluída com pendências" (2 criados, 1 linha recusada); histórico; cadastro em massa com gerador Tamanho × Cor (6 variantes, SKUs sugeridos) → revisão no mesmo fluxo. Sem erros no console além dos de login.
- Integração nova: correção de linha na pré-visualização (+ linha inexistente → 400) e vigia retomando importação parada na fila.
- **Suíte completa: unitários 90/90, integração 41/41.** Desempenho: 300 produtos em 14–34 s (variou com dois servidores de dev rodando ao mesmo tempo).
- Ajustes vindos do teste visual: botão de confirmação deixou de ser vermelho (não é ação destrutiva); erro duplicado em preço inválido ("valor inválido" + "não informado") virou um só.

**Observação do ambiente**: havia um segundo `medusa develop` antigo na porta 9000 (iniciado 12/12 às 18:38) usando o mesmo Postgres e Redis. Ele consome eventos da mesma fila. Não foi encerrado (não está claro quem o iniciou). Recomendo fechá-lo: dois servidores de dev no mesmo Redis geram comportamento confuso. O vigia garante que nenhuma importação fique parada por isso.

### Revisão da Fase 3 (critério de aceite)
- "Lojista importa catálogo com planilha própria, mapeia colunas, revisa, corrige erros e conclui sem cadastrar produto por produto": **atendido e testado** (API, integração e navegador).
- Itens 7.11 (testes do prompt): CSV/XLSX válidos, vazio, corrompido, SKU duplicado (arquivo e banco), sem preço, sem nome, variantes, estoque, preço, categorias, atualização, reenvio, falha no meio + retomada, arquivo grande (5.000 linhas no validador; 300 produtos ponta a ponta), importações simultâneas, ZIP, imagens inválidas, zip-slip, SSRF — **cobertos**.
- **Pendente**: teste com **planilhas reais de clientes** (pedidas na Fase 3, ainda não recebidas). É o critério "importação de catálogo real ponta a ponta" da Fase 0.

## Fase 4 — Painel administrativo (implementada em 2026-12-13; aguarda revisão do responsável)
Plano: docs/FASE-4-PLANO.md. Iniciada em 2026-12-13 conforme autorização ("pode ir fazendo").

**Feito**
- `GET /admin/dashboard` (src/lib/dashboard.ts + src/api/admin/dashboard): indicadores reais via `getOrdersListWorkflow` (mesmo cálculo de status de pagamento/envio do painel do Medusa), paginado com teto de 20.000 pedidos (avisa na tela se passar). Estoque baixo soma os locais e desconta reservas.
- `GET /admin/reports/sales`: CSV de vendas para Excel.
- Painel: "Visão geral" (1º do menu): seletor 7/30/90 dias, 8 indicadores, gráfico de barras de vendas por dia (valor no hover, tabela oculta para leitor de tela), mais vendidos, estoque baixo, atalhos (novo produto, importar, cadastro em massa, pedidos, relatórios) e cartão do importador com a última importação. Estados: carregando (esqueleto), erro (mensagem + "tentar de novo"), vazio (explica o próximo passo conforme o catálogo: sem produtos / só rascunhos / publicados sem pedidos).
- "Relatórios": escolher período e baixar CSV.
- Ordem do menu de extensões: Visão geral, Importar produtos, Relatórios.

**Evidências (executado)**
- Unitários do cálculo (vazio sem números inventados, soma/ticket/pagos/pendentes, cancelado fora, agrupamento no fuso BR).
- Integração com **pedidos reais feitos pela Store API** (carrinho → frete → pagamento → finalizar): exige admin (401), vazio, estoque baixo com reserva, captura de pagamento → "pago aguardando envio", cancelamento → sai das vendas, CSV com valores, validação de período (400). 4/4.
- Navegador (dev, porta 9001): estado vazio real; depois de 1 pedido de teste (#1, e-mail pedido-dev@loja.localhost, no banco de **desenvolvimento**) os cartões mostraram R$ 119,80 / 1 pedido / aguardando pagamento 1; gráfico e CSV conferem.

- **Suíte completa: unitários 93/93, integração 45/45; `tsc`, lint e `medusa build` (backend + painel) OK.**

**O que o Medusa já cobre (não refeito)**: produtos, variantes, categorias, coleções, estoque, clientes, pedidos, promoções/cupons, listas de preço, usuários, configurações — telas nativas do painel.

**Pendências / decisões do responsável**
- **RBAC** (papéis por usuário): ver opções em docs/FASE-4-PLANO.md. Nada feito; aguarda decisão.
- Menus nativos do Medusa aparecem em inglês para usuários com idioma "English"; o painel tem português (Configurações → Perfil → Idioma). Avaliar se o padrão deve ser pt-BR para todo novo usuário.
- Pagamentos/fretes reais ficam na Fase 6.


## Próximo passo
Responsável revisa Fases 3 e 4 (nada commitado ainda), decide RBAC e idioma padrão, e aprova (ou não) o início da Fase 5 — Storefront.
