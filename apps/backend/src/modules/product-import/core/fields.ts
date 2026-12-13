/**
 * Campos internos do importador e seus aliases (nomes de coluna aceitos).
 * O mapeamento é determinístico: normaliza o cabeçalho e procura nos aliases.
 * Novos aliases podem ser adicionados aqui ou salvos por loja (mapeamentos salvos).
 */

export type FieldScope = "product" | "variant"

export type FieldDef = {
  key: string
  label: string
  scope: FieldScope
  type: "string" | "text" | "number" | "integer" | "status" | "images"
  aliases: string[]
  maxLength?: number
}

export const MAX_OPTIONS = 3

const optionFields: FieldDef[] = Array.from({ length: MAX_OPTIONS }, (_, i) => i + 1).flatMap((n) => [
  {
    key: `option${n}_name`,
    label: `Opção ${n} (nome)`,
    scope: "variant" as const,
    type: "string" as const,
    maxLength: 60,
    aliases: [`opcao ${n} nome`, `option ${n} name`, `variacao ${n} nome`, `atributo ${n} nome`, `opcao ${n}`],
  },
  {
    key: `option${n}_value`,
    label: `Opção ${n} (valor)`,
    scope: "variant" as const,
    type: "string" as const,
    maxLength: 120,
    aliases: [`opcao ${n} valor`, `option ${n} value`, `variacao ${n} valor`, `atributo ${n} valor`],
  },
])

export const FIELDS: FieldDef[] = [
  {
    key: "handle",
    label: "Identificador do produto (handle)",
    scope: "product",
    type: "string",
    maxLength: 120,
    aliases: ["handle", "slug", "url", "codigo pai", "sku pai", "referencia pai", "id produto", "agrupador"],
  },
  {
    key: "title",
    label: "Título do produto",
    scope: "product",
    type: "string",
    maxLength: 255,
    aliases: ["titulo", "title", "nome", "nome do produto", "produto", "product", "product title", "descricao curta do produto"],
  },
  {
    key: "subtitle",
    label: "Descrição resumida",
    scope: "product",
    type: "string",
    maxLength: 255,
    aliases: ["subtitulo", "subtitle", "descricao resumida", "resumo", "chamada"],
  },
  {
    key: "description",
    label: "Descrição",
    scope: "product",
    type: "text",
    maxLength: 20000,
    aliases: ["descricao", "description", "descricao completa", "detalhes", "descricao longa"],
  },
  {
    key: "status",
    label: "Status (publicado/rascunho)",
    scope: "product",
    type: "status",
    aliases: ["status", "situacao", "ativo", "publicado", "visivel"],
  },
  {
    key: "category",
    label: "Categoria",
    scope: "product",
    type: "string",
    maxLength: 500,
    aliases: ["categoria", "category", "categorias", "departamento", "secao"],
  },
  {
    key: "collection",
    label: "Coleção",
    scope: "product",
    type: "string",
    maxLength: 255,
    aliases: ["colecao", "collection", "linha"],
  },
  {
    key: "seo_title",
    label: "Título SEO",
    scope: "product",
    type: "string",
    maxLength: 70,
    aliases: ["titulo seo", "seo title", "meta title", "meta titulo"],
  },
  {
    key: "seo_description",
    label: "Descrição SEO",
    scope: "product",
    type: "string",
    maxLength: 320,
    aliases: ["descricao seo", "seo description", "meta description", "meta descricao"],
  },
  {
    key: "sku",
    label: "SKU",
    scope: "variant",
    type: "string",
    maxLength: 100,
    aliases: ["sku", "codigo", "cod", "codigo sku", "referencia", "ref", "codigo do produto", "cod produto", "variant sku"],
  },
  {
    key: "barcode",
    label: "Código de barras (EAN/GTIN)",
    scope: "variant",
    type: "string",
    maxLength: 50,
    aliases: ["codigo de barras", "ean", "gtin", "barcode", "ean13", "upc"],
  },
  {
    key: "variant_title",
    label: "Nome da variante",
    scope: "variant",
    type: "string",
    maxLength: 255,
    aliases: ["variante", "nome da variante", "variant title", "variacao"],
  },
  ...optionFields,
  {
    key: "price",
    label: "Preço",
    scope: "variant",
    type: "number",
    aliases: ["preco", "price", "valor", "preco venda", "preco de venda", "valor venda", "valor de venda", "preco final", "variant price brl"],
  },
  {
    key: "cost",
    label: "Custo (interno)",
    scope: "variant",
    type: "number",
    aliases: ["custo", "cost", "preco de custo", "valor de custo"],
  },
  {
    key: "stock",
    label: "Estoque",
    scope: "variant",
    type: "integer",
    aliases: ["estoque", "stock", "quantidade", "qtd", "qtde", "saldo", "inventario", "quantidade em estoque"],
  },
  {
    key: "weight",
    label: "Peso (g)",
    scope: "variant",
    type: "number",
    aliases: ["peso", "weight", "peso g", "peso gramas", "peso (g)"],
  },
  {
    key: "length",
    label: "Comprimento (cm)",
    scope: "variant",
    type: "number",
    aliases: ["comprimento", "length", "comprimento cm", "profundidade"],
  },
  {
    key: "width",
    label: "Largura (cm)",
    scope: "variant",
    type: "number",
    aliases: ["largura", "width", "largura cm"],
  },
  {
    key: "height",
    label: "Altura (cm)",
    scope: "variant",
    type: "number",
    aliases: ["altura", "height", "altura cm"],
  },
  {
    key: "images",
    label: "Imagens",
    scope: "product",
    type: "images",
    aliases: [
      "imagens", "imagem", "fotos", "foto", "images", "image", "image src", "url imagem", "url da imagem",
      "urls imagens", "imagem principal", "link imagem", "links imagens", "arquivo imagem", "arquivos imagens",
    ],
  },
]

export const FIELD_BY_KEY = new Map(FIELDS.map((f) => [f.key, f]))
