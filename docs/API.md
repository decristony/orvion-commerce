# API (esboço — Fase 2)

O backend expõe as APIs oficiais do Medusa v2: **Store API** (`/store/*`, pública, exige header `x-publishable-api-key`) e **Admin API** (`/admin/*`, exige usuário autenticado). Referência oficial: https://docs.medusajs.com/api/store e https://docs.medusajs.com/api/admin.

Abaixo, apenas as rotas usadas e testadas por esta plataforma até agora (`apps/backend/integration-tests/http`).

## Autenticação
| Rota | Uso |
|---|---|
| `POST /auth/user/emailpass` | login do administrador → JWT |
| `POST /auth/customer/emailpass/register` | registro de identidade do cliente |
| `POST /auth/customer/emailpass` | login do cliente → JWT |

## Store API (loja)
| Rota | Uso |
|---|---|
| `GET /store/products` | listagem com filtros `handle`, `category_id[]`, `collection_id[]`, `region_id`; preço em `variants.calculated_price` |
| `GET /store/product-categories` | árvore de categorias (`fields=*category_children`) |
| `POST /store/customers` | cria o cliente (com token de registro) |
| `GET/POST /store/customers/me`, `/me/addresses` | dados e endereços do cliente |
| `POST /store/carts`, `/line-items`, `/shipping-methods`, `/complete` | carrinho e checkout |
| `POST /store/payment-collections`, `/:id/payment-sessions` | pagamento |
| `GET /store/orders` | pedidos do cliente autenticado |
| `GET /store/orders/:id` | **customizado**: ver regra de acesso em SECURITY.md |

## Admin API
| Rota | Uso |
|---|---|
| `POST/DELETE /admin/products`, `/admin/products/:id` | produtos e variantes |
| `GET /admin/products/:id/variants` | variantes + `inventory_items` |
| `POST /admin/product-categories`, `/admin/collections` | categorias e coleções |
| `GET/POST /admin/inventory-items/:id/location-levels[/:location_id]` | estoque por local |
| `GET /admin/orders/:id`, `POST /admin/orders/:id/cancel` | pedidos |
| `POST /admin/uploads` | upload de arquivos (S3) |

## Rotas próprias
| Rota | Descrição |
|---|---|
| `GET /health/ready` | prontidão (banco); 503 se indisponível |

### Importador Inteligente (admin autenticado)
| Rota | Descrição |
|---|---|
| `POST /admin/product-import` | multipart: `file` (.xlsx/.csv), `mode` (`create`, `update`, `upsert`, `stock`, `price`), `mapping` (JSON opcional), `mapping_id` (opcional). Cria rascunho e devolve a pré-visualização. **Não grava produtos.** Reenvio idêntico devolve a importação existente (`duplicate: true`). |
| `GET /admin/product-import` | histórico (`limit`, `offset`) |
| `GET /admin/product-import/:id` | status, progresso, resumo, resultado por produto, linhas com problema |
| `POST /admin/product-import/:id` | rascunho: altera `mode`, `mapping` e/ou corrige células (`rows: [{ row_number, cells: { "Coluna": "valor" } }]`); revalida |
| `POST /admin/product-import/:id/images` | multipart `file` (.zip) com imagens; associa por SKU/handle/coluna Imagens |
| `DELETE /admin/product-import/:id/images` | remove o ZIP do rascunho (e os arquivos) |
| `POST /admin/product-import/:id/confirm` | confirma (202). Idempotente. 409 se outra importação estiver em andamento |
| `POST /admin/product-import/:id/retry` | reprocessa o que falhou, sem duplicar |
| `GET /admin/product-import/:id/errors` | CSV (`;`, UTF-8 com BOM) das linhas rejeitadas + motivo |
| `GET/POST /admin/product-import-mappings`, `DELETE /admin/product-import-mappings/:id` | mapeamentos salvos |
| `GET /admin/product-import-fields` | campos aceitos, obrigatórios por modo, limites |
| `GET /admin/product-import-templates/:nome` | modelos: `produtos-simples`, `produtos-com-variantes`, `atualizacao-estoque`, `atualizacao-precos` (`.xlsx` ou `.csv`) |

Processamento: evento `product-import.confirmed` → subscriber (worker). Jobs agendados: `product-import-watchdog` (a cada minuto, retoma importação parada) e `product-import-cleanup` (03:30, apaga rascunhos com mais de 7 dias e ZIPs temporários).

### Painel (admin autenticado)
| Método | Rota | O que faz |
|---|---|---|
| GET | `/admin/dashboard?days=7\|30\|90&low_stock=N` | Indicadores reais do período: pedidos, vendas, ticket médio, pagos, aguardando pagamento, pagos aguardando envio, mais vendidos (top 5), vendas por dia (fuso `STORE_TIMEZONE`), estoque baixo (disponível = estocado − reservado ≤ N), produtos publicados/rascunho. Pedidos cancelados, arquivados e rascunhos não entram nas vendas. |
| GET | `/admin/reports/sales?from=AAAA-MM-DD&to=AAAA-MM-DD` | CSV de vendas (Excel BR: `;`, vírgula decimal, BOM UTF-8, proteção contra fórmulas). Máximo 1 ano; datas no fuso de Brasília. |
