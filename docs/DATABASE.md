# Banco de dados

- **PostgreSQL 17**, um banco **por loja** (nunca compartilhado entre clientes).
- O esquema é gerenciado pelo Medusa: cada módulo tem suas tabelas e migrações; relações entre módulos são feitas por **links** (tabelas de ligação), não por chaves estrangeiras diretas.
- Migrações: `npm run db:migrate -w apps/backend` (idempotente; roda migrações de módulos, links e scripts de migração).

## Módulos usados (Fase 2)
| Módulo | Entidades principais | Observação |
|---|---|---|
| Store | store, store_currency | BRL padrão, região e estoque padrão definidos pelo `setup-store` |
| Region | region, region_country | Região "Brasil" (`br`) |
| Tax | tax_region | Região fiscal `br` com provider de sistema |
| Sales Channel | sales_channel | Canal padrão ligado ao estoque e à chave publicável |
| API Key | api_key | Chave publicável do storefront |
| Product | product, product_variant, product_option(_value), product_category, product_collection | Categorias hierárquicas (`parent_category_id`) |
| Pricing | price_set, price | Preço por variante e moeda (valores em reais, ex.: `59.9`) |
| Inventory | inventory_item, inventory_level, reservation_item | `stocked_quantity`, `reserved_quantity` por local |
| Stock Location | stock_location | "Estoque principal" |
| Fulfillment | fulfillment_set, service_zone, geo_zone, shipping_option, shipping_profile | Frete manual de teste; perfil padrão obrigatório para vender |
| Customer / Auth | customer, customer_address, auth_identity, provider_identity | Senhas com hash pelo provider `emailpass` |
| Cart / Order / Payment | cart, line_item, order, payment_collection, payment_session | Provider `pp_system_default` (sem cobrança) até a Fase 6 |

## Estoque: conceitos
- **Disponível para venda = `stocked_quantity − reserved_quantity`** (somando os locais ligados ao canal de venda).
- Um pedido **reserva** estoque; o cancelamento libera a reserva; a expedição (fulfillment) baixa o `stocked_quantity`.
- Variantes com `manage_inventory: true` têm um inventory item próprio.

## Pontos de atenção
- Todo produto precisa de `shipping_profile_id`; sem ele o checkout falha ("cart items require shipping profiles…"). O importador (Fase 3) deve sempre atribuir o perfil padrão.
- Backups e restauração: ver BACKUP-RESTORE.md (Fase 7).
