# FASE 2 — Comércio (plano)

Status: **aguardando aprovação**. Base: Fase 1 concluída (ver PROGRESSO.md).

## Objetivo
Deixar o núcleo comercial configurado para o Brasil e provar, com testes de integração contra um banco real, que os fluxos de catálogo, estoque, cliente, carrinho e pedido funcionam. A maior parte das funcionalidades já existe no Medusa; o trabalho desta fase é **configurar, validar e cobrir com testes**, não reescrever.

## Entregas
1. **Script de configuração inicial da loja (BR)** — `src/scripts/setup-store.ts`, idempotente, sem produtos fictícios:
   - Loja com moeda **BRL** padrão; região **Brasil** (país `br`); região fiscal BR.
   - Canal de venda padrão; **stock location** principal (endereço lido de config do cliente).
   - Publishable API key ligada ao canal (para o storefront).
   - Perfil de envio padrão + opção de frete **manual** só para testes (o frete real vem na Fase 6).
   - Lê `clients/_template/store.config.json` (nome, moeda, endereço do estoque). Rodar de novo não duplica nada.
2. **Testes de integração HTTP** (`integration-tests/http/*.spec.ts`, `medusaIntegrationTestRunner`, banco de teste criado e destruído automaticamente):
   - Produtos: criar simples e com variantes (Tamanho × Cor), SKU, preço BRL, ativar/desativar, excluir.
   - Categorias hierárquicas e coleções; associação a produtos; handle (URL amigável).
   - Estoque: inventory item por variante, inventory level por stock location, `stocked_quantity` vs disponível, bloqueio de venda acima do estoque.
   - Cliente: cadastro, login, endereços, consulta só dos próprios pedidos (teste de IDOR).
   - Carrinho: adicionar/remover/alterar quantidade; preço vem do backend (ignora preço enviado pelo cliente); validação de estoque.
   - Pedido: completar carrinho com provider de pagamento de sistema (somente teste) e conferir reserva/baixa de estoque.
3. **Docs**: `docs/DATABASE.md` (módulos e links do Medusa usados) e esboço de `docs/API.md` (rotas Store/Admin usadas).

## Fora do escopo desta fase
Importador (Fase 3), telas próprias do painel (Fase 4), storefront (Fase 5), pagamento/frete/cupons reais (Fase 6).

## Critério de saída
- `setup-store` roda duas vezes seguidas sem erro e sem duplicar dados.
- Todos os testes de integração passando localmente.
- `tsc`, lint e testes unitários continuam limpos.

## Riscos
- Testes de integração do Medusa são pesados (sobem a aplicação inteira); com 11,7 GB de RAM rodam em série (`--runInBand`, já configurado).
- Comportamento exato de reserva de estoque na 2.23 será confirmado no código instalado (`node_modules/@medusajs/*/AGENTS.md`), não de memória.

## Skills que serão usadas
Nenhuma específica (fase de backend/testes). As de design entram na Fase 5; `xlsx` na Fase 3.
