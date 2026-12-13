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
