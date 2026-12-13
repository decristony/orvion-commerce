# Fase 4 — Painel administrativo (plano)

Data: 2026-12-13. Autorização: o responsável pediu para seguir após a Fase 3 ("pode ir fazendo, amanhã eu vejo").

## O que o Medusa já entrega (não reconstruir)
Produtos, variantes, categorias, coleções, estoque, clientes, pedidos, promoções/cupons, listas de preço, usuários (convite), configurações da loja, regiões e canais — tudo no painel nativo em `/app`. A Fase 4 **completa** o painel; não duplica telas.

## Entregas
1. **Visão geral (dashboard)** — rota do painel `/app/dashboard`, primeira do menu de extensões.
   - Indicadores do período (7, 30 ou 90 dias): pedidos, vendas (R$), ticket médio, pedidos pagos, pedidos pendentes (aguardando pagamento ou envio), produtos mais vendidos (quantidade e valor), produtos com estoque baixo, vendas por dia.
   - Só dados reais. Sem pedidos → estado vazio explicando o próximo passo (cadastrar/importar produtos, publicar). Erro → mensagem com "tentar de novo". Carregando → esqueleto.
   - Atalhos: novo produto, importar planilha, cadastro em massa, pedidos pendentes, estoque baixo.
   - Importador em destaque (cartão com última importação e botão).
2. **API** `GET /admin/dashboard?days=7|30|90` (admin autenticado), calculada no backend. Limite de estoque baixo por `LOW_STOCK_THRESHOLD` (padrão 5) ou `?low_stock=`.
3. **Relatórios** — `GET /admin/reports/sales.csv?from=&to=`: pedidos do período (data, número, cliente, status, pagamento, envio, itens, total) em CSV compatível com Excel BR. Tela simples para escolher período e baixar.
4. **Testes**: integração do endpoint com pedidos reais criados pelo fluxo da loja (vazio, com pedidos, cancelado não soma, período, estoque baixo, autenticação) e do CSV.

## Decisão pendente do responsável
- **Permissões por usuário (RBAC)**: o RBAC do Medusa é recurso licenciado (Enterprise). Opções: (a) manter todos os usuários do painel com acesso total (padrão Medusa; simples; recomendado agora); (b) criar papéis próprios simples (ex.: "operador" sem acesso a configurações/usuários) com middleware no backend — mais trabalho e manutenção a cada atualização do Medusa. **Nada foi feito sobre isso; aguarda decisão.**

## Fora do escopo desta fase
Pagamentos, fretes e notificações reais (Fase 6); storefront (Fase 5).
