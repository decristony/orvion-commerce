# Segurança (em construção — revisão completa na Fase 7)

## Controles implementados e testados
| Controle | Onde | Teste |
|---|---|---|
| Admin API exige autenticação | nativo Medusa | verificado na Fase 1 (401) |
| Store API exige chave publicável | nativo Medusa | `customer-cart-order.spec.ts` |
| Preço e totais calculados no backend (preço enviado pelo cliente é ignorado/rejeitado) | nativo Medusa | `customer-cart-order.spec.ts` |
| Bloqueio de venda acima do estoque | nativo Medusa | `customer-cart-order.spec.ts` |
| **IDOR em `GET /store/orders/:id`** | `src/api/middlewares/order-ownership.ts` | `customer-cart-order.spec.ts` |
| Segredos fracos impedem inicialização em produção | `medusa-config.ts` | manual |
| `/health/ready` não vaza detalhes de erro | `src/lib/readiness.ts` | `readiness.unit.spec.ts` |

## Política de acesso a pedidos (IDOR/BOLA)
Por padrão o Medusa deixa `GET /store/orders/:id` sem autenticação (o ID funciona como segredo). Esta plataforma aplica:
- Cliente autenticado: só os próprios pedidos (outros → 404).
- Pedido de cliente com conta: exige login do dono (anônimo → 404).
- Pedido de visitante: acessível pelo ID (necessário para a página de confirmação). Risco residual: quem tiver o ID vê o pedido. Avaliar token de acesso por e-mail na Fase 6.

## Pendências conhecidas
- RBAC nativo do Medusa é recurso licenciado (Enterprise) — decidir antes da Fase 4.
- Rate limiting, bloqueio de tentativas de login, cabeçalhos HTTP e auditoria: Fase 7.
