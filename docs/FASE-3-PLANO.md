# FASE 3 — Importador Inteligente de Produtos (plano)

Status: **aguardando aprovação**. Base: Fases 1 e 2 concluídas (ver PROGRESSO.md).

Por ser a maior fase do projeto (seção 7 do prompt mestre), ela será feita em **3 etapas**. Cada etapa termina com testes, registro no PROGRESSO e pedido de aprovação.

## Arquitetura

```
Planilha (CSV/XLSX) ─┐
Formulário múltiplo ─┼─> packages/import-core (puro, sem banco)
ZIP / URLs de imagem ┘     parse → normalizar cabeçalhos → mapear (aliases) → validar → agrupar variantes
                                   │
                                   ▼
apps/backend/src/modules/product-import   (módulo Medusa próprio)
  tabelas: import_job, import_row (status/erros por linha), import_mapping (mapeamentos salvos)
                                   │
       Admin API  /admin/product-import/*  (upload, preview, confirmar, status, relatório, modelos)
                                   │  evento "product-import.confirmed"
                                   ▼
  subscriber/worker → workflow em LOTES (ex.: 50 produtos):
    createProductsWorkflow / updateProductsWorkflow (core-flows oficiais)
    + níveis de estoque por local + perfil de envio padrão + canal de venda
                                   │
  Admin UI (src/admin/routes/importador): assistente passo a passo + formulário múltiplo
```

Princípios:
- **Nada é gravado antes da confirmação** do lojista. A pré-visualização é calculada, não aplicada.
- **Identificação por SKU** (nunca só pelo nome).
- **Idempotência**: hash do arquivo + mapeamento + modo; reenviar a mesma importação não duplica. Cada linha tem status, então retomar após falha só processa o que faltou.
- **Sem rollback total prometido**: lotes concluídos permanecem; o relatório mostra o que entrou, o que falhou e permite baixar CSV só com as linhas rejeitadas para corrigir e reenviar.
- Execução no worker (ou no processo `shared` em dev), sem bloquear a interface.

## Etapa 3A — Núcleo + backend + API (sem imagens, sem telas)
- `packages/import-core`: leitura CSV (detecção de `;`/`,` e codificação UTF-8/Latin-1, comum em Excel BR) e XLSX; normalização de cabeçalhos (acentos, caixa, espaços); **dicionário de aliases** (ex.: "Nome", "Produto", "Título" → título; "Valor", "Preço venda" → preço; "Código", "Referência", "SKU" → sku; "Quantidade", "Estoque" → estoque); conversão de números no formato BR (`1.234,56`); validação por linha e coluna (obrigatórios, números, SKU duplicado no arquivo e no banco, categoria inexistente, limites); agrupamento de linhas em produto + variantes (pelo `handle` ou `código pai`).
- Modelos de planilha: (1) produtos simples, (2) produtos com variantes, (3) atualização de estoque, (4) atualização de preços — XLSX com aba de instruções + CSV, gerados por script (skill `xlsx`).
- Módulo `product-import` + migrações; rotas Admin; processamento assíncrono em lotes; 5 modos (criar, atualizar, criar+atualizar, só estoque, só preço); relatório final + CSV de erros.
- Segurança: só admin autenticado; limites configuráveis (tamanho, linhas); concorrência (uma importação ativa por loja via locking); limpeza de temporários (job agendado).
- Testes: todos os itens de 7.11 que não envolvem imagens (CSV/XLSX válidos, vazio, corrompido, SKU duplicado, sem preço, sem nome, variantes, estoque, categorias, atualização, reenvio, falha no meio, arquivo grande ~5.000 linhas, importações simultâneas).

## Etapa 3B — Imagens
- ZIP com extração segura (sem path traversal/zip-slip, limite de arquivos e de tamanho descompactado), validação por **magic bytes** (não pela extensão), dimensões, duplicados (hash).
- Associação por SKU (`CAM001.jpg`, `CAM001-1.jpg` …), por nome de arquivo e manual; imagem principal.
- URLs externas com **proteção SSRF** (só http/https, bloqueio de IPs privados/loopback/link-local, inclusive após DNS e redirecionamentos; tempo e tamanho máximos).
- Upload para o S3 da própria loja.

## Etapa 3C — Telas no painel
- Assistente: enviar arquivo → mapear colunas (sugestão automática + correção + salvar mapeamento) → pré-visualização com válidos/alertas/inválidos e correção inline → escolher modo e ver quais produtos serão alterados → confirmar → progresso → relatório.
- Formulário de cadastro múltiplo: adicionar/duplicar/remover produtos, variantes (gerador Tamanho × Cor), estoque, preço, SKU, categoria, imagens, rascunho, exportar CSV, enviar para importação (usa o mesmo pipeline).
- Destaque no menu do admin. Skills: `impeccable`/`ux-check` para a experiência.

## Bibliotecas (a confirmar licença e manutenção antes de instalar)
| Uso | Candidata | Licença esperada |
|---|---|---|
| CSV | papaparse | MIT |
| XLSX leitura/escrita | exceljs (alternativa: read-excel-file) | MIT |
| ZIP | yauzl | MIT |
| Tipo real do arquivo | file-type | MIT |
| Dimensões de imagem | image-size | MIT |

## Critério de aceite da fase (do prompt)
Um lojista consegue importar um catálogo usando uma planilha própria, mapear as colunas, revisar, corrigir erros e concluir a importação sem cadastrar produto por produto.

## Riscos
- Fase longa: dividir em 3 etapas evita retrabalho e permite validar cedo.
- Planilhas BR reais variam muito (separador, vírgula decimal, codificação). Peço, se possível, **2 ou 3 planilhas reais de clientes** (podem ser anonimizadas) para usar como casos de teste.
