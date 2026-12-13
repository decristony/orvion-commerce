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
| Importador só para admin autenticado | middlewares Medusa (`/admin/*`) | `product-import.spec.ts` (401) |
| Upload com limite de tamanho, 1 arquivo, campos limitados | `src/api/middlewares.ts` (multer) | manual + limites por env |
| Download de modelos sem path traversal (lista fechada) | `product-import-templates/[name]/route.ts` | `product-import.spec.ts` |
| CSV de erros sem injeção de fórmula (`=`, `+`, `-`, `@`) | `core/report.ts` | `core.unit.spec.ts` |
| **ZIP seguro**: zip-slip, symlink, senha, zip bomb (bytes reais), limite de arquivos | `images/zip.ts` | `images.unit.spec.ts`, `product-import-images.spec.ts` |
| **Tipo real da imagem** por magic bytes; SVG recusado | `core/images.ts` | `images.unit.spec.ts` |
| **SSRF** em URLs de imagem: IP validado após DNS e conexão no mesmo IP, redes internas/metadados bloqueados, portas 80/443, redirecionamentos revalidados, tempo e tamanho | `images/safe-download.ts` | `images.unit.spec.ts` |
| Nome de arquivo do usuário nunca vira caminho/chave de armazenamento | `images/store.ts`, multer `dest` | revisão de código |

## Política de acesso a pedidos (IDOR/BOLA)
Por padrão o Medusa deixa `GET /store/orders/:id` sem autenticação (o ID funciona como segredo). Esta plataforma aplica:
- Cliente autenticado: só os próprios pedidos (outros → 404).
- Pedido de cliente com conta: exige login do dono (anônimo → 404).
- Pedido de visitante: acessível pelo ID (necessário para a página de confirmação). Risco residual: quem tiver o ID vê o pedido. Avaliar token de acesso por e-mail na Fase 6.

## Pendências conhecidas
- `PRODUCT_IMPORT_URL_ALLOWED_HOSTS` existe só para testes/dev e é ignorada com `NODE_ENV=production`. Não definir em produção.
- RBAC nativo do Medusa é recurso licenciado (Enterprise) — decidir antes da Fase 4.
- Rate limiting, bloqueio de tentativas de login, cabeçalhos HTTP e auditoria: Fase 7.
