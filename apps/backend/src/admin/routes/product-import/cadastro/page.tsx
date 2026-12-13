import { defineRouteConfig } from "@medusajs/admin-sdk"
import { ArrowDownTray, Photo, Plus, SquaresPlus, Trash, XMark } from "@medusajs/icons"
import {
  Badge,
  Button,
  Container,
  Heading,
  IconButton,
  Input,
  Label,
  Select,
  Switch,
  Text,
  Textarea,
  toast,
} from "@medusajs/ui"
import { useEffect, useMemo, useRef, useState } from "react"
import { useNavigate } from "react-router-dom"
import { api, type Preview } from "../../../lib/import-api"

/**
 * Cadastro de vários produtos numa tela só. Não grava direto: gera a mesma planilha do
 * importador e passa pela mesma validação e pré-visualização (um único caminho de gravação).
 */

type Variant = { key: string; sku: string; v1: string; v2: string; price: string; stock: string }
type Product = {
  key: string
  title: string
  description: string
  category: string
  status: "rascunho" | "publicado"
  images: string[]
  hasVariants: boolean
  opt1: string
  values1: string
  opt2: string
  values2: string
  sku: string
  price: string
  stock: string
  variants: Variant[]
}

const STORAGE = "loja:cadastro-em-massa"
const uid = () => Math.random().toString(36).slice(2, 10)
const slug = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-zA-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .toUpperCase()

const emptyProduct = (): Product => ({
  key: uid(),
  title: "",
  description: "",
  category: "",
  status: "rascunho",
  images: [],
  hasVariants: false,
  opt1: "Tamanho",
  values1: "",
  opt2: "",
  values2: "",
  sku: "",
  price: "",
  stock: "",
  variants: [],
})

const split = (s: string) =>
  s
    .split(/[,;|]/)
    .map((x) => x.trim())
    .filter(Boolean)

/** Gera as combinações (ex.: Tamanho × Cor) mantendo preço/estoque já digitados. */
function generate(p: Product): Variant[] {
  const a = split(p.values1)
  const b = p.opt2.trim() ? split(p.values2) : [""]
  const base = slug(p.sku || p.title).slice(0, 24) || "SKU"
  const old = new Map(p.variants.map((v) => [`${v.v1}|${v.v2}`, v]))
  return a.flatMap((v1) =>
    (b.length ? b : [""]).map((v2) => {
      const prev = old.get(`${v1}|${v2}`)
      return (
        prev ?? {
          key: uid(),
          sku: [base, slug(v1), slug(v2)].filter(Boolean).join("-"),
          v1,
          v2,
          price: p.price,
          stock: p.stock,
        }
      )
    })
  )
}

/** Mesmo formato dos modelos do importador. Texto que pareça fórmula é neutralizado ao exportar. */
function toCsv(products: Product[], forExcel: boolean) {
  const headers = [
    "Handle", "Nome", "Descrição", "Status", "Categoria", "SKU",
    "Opção 1 nome", "Opção 1 valor", "Opção 2 nome", "Opção 2 valor", "Preço", "Estoque", "Imagens",
  ]
  const cell = (v: string) => {
    let s = v ?? ""
    if (forExcel && /^[=+@\t\r]/.test(s)) s = `'${s}`
    return /[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  const lines = [headers.join(";")]
  for (const p of products) {
    const handle = slug(p.title).toLowerCase()
    const common = [handle, p.title, p.description, p.status, p.category]
    const imgs = p.images.join(" | ")
    if (p.hasVariants) {
      p.variants.forEach((v, i) =>
        lines.push(
          [...common, v.sku, p.opt1, v.v1, p.opt2.trim() ? p.opt2 : "", p.opt2.trim() ? v.v2 : "", v.price, v.stock, i === 0 ? imgs : ""]
            .map(cell)
            .join(";")
        )
      )
    } else {
      lines.push([...common, p.sku, "", "", "", "", p.price, p.stock, imgs].map(cell).join(";"))
    }
  }
  return "﻿" + lines.join("\r\n")
}

function problems(p: Product): string[] {
  const out: string[] = []
  if (!p.title.trim()) out.push("nome")
  if (p.hasVariants) {
    if (!p.variants.length) out.push("gere as variantes")
    if (p.variants.some((v) => !v.sku.trim())) out.push("SKU das variantes")
    if (p.variants.some((v) => !v.price.trim())) out.push("preço das variantes")
  } else {
    if (!p.sku.trim()) out.push("SKU")
    if (!p.price.trim()) out.push("preço")
  }
  return out
}

const BulkCreatePage = () => {
  const navigate = useNavigate()
  const [products, setProducts] = useState<Product[]>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE) || "null") as Product[] | null
      return saved?.length ? saved : [emptyProduct()]
    } catch {
      return [emptyProduct()]
    }
  })
  const [categories, setCategories] = useState<string[]>([])
  const [sending, setSending] = useState(false)
  const [uploading, setUploading] = useState<string | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const uploadTarget = useRef<string | null>(null)

  // Rascunho salvo neste navegador (não se perde ao recarregar a página)
  useEffect(() => {
    localStorage.setItem(STORAGE, JSON.stringify(products))
  }, [products])

  useEffect(() => {
    type Cat = { id: string; name: string; parent_category_id: string | null }
    api<{ product_categories: Cat[] }>("/admin/product-categories?limit=1000&fields=id,name,parent_category_id")
      .then(({ product_categories: cats }) => {
        const byId = new Map(cats.map((c) => [c.id, c]))
        const path = (c: Cat): string =>
          c.parent_category_id && byId.get(c.parent_category_id) ? `${path(byId.get(c.parent_category_id)!)} > ${c.name}` : c.name
        setCategories(cats.map(path).sort())
      })
      .catch(() => setCategories([]))
  }, [])

  const update = (key: string, patch: Partial<Product>) =>
    setProducts((list) => list.map((p) => (p.key === key ? { ...p, ...patch } : p)))
  const updateVariant = (key: string, vkey: string, patch: Partial<Variant>) =>
    setProducts((list) =>
      list.map((p) => (p.key === key ? { ...p, variants: p.variants.map((v) => (v.key === vkey ? { ...v, ...patch } : v)) } : p))
    )

  const duplicate = (p: Product) =>
    setProducts((list) => {
      const i = list.findIndex((x) => x.key === p.key)
      const copy: Product = {
        ...p,
        key: uid(),
        title: `${p.title} (cópia)`,
        sku: p.sku ? `${p.sku}-COPIA` : "",
        variants: p.variants.map((v) => ({ ...v, key: uid(), sku: `${v.sku}-COPIA` })),
      }
      return [...list.slice(0, i + 1), copy, ...list.slice(i + 1)]
    })

  const uploadImages = async (files: FileList | null) => {
    const key = uploadTarget.current
    if (!files?.length || !key) return
    setUploading(key)
    try {
      const form = new FormData()
      Array.from(files).forEach((f) => form.append("files", f))
      const { files: uploaded } = await api<{ files: { url: string }[] }>("/admin/uploads", { method: "POST", body: form })
      setProducts((list) =>
        list.map((p) => (p.key === key ? { ...p, images: [...p.images, ...uploaded.map((u) => u.url)].slice(0, 20) } : p))
      )
    } catch (e) {
      toast.error("Falha ao enviar imagens", { description: (e as Error).message })
    } finally {
      setUploading(null)
    }
  }

  const pending = useMemo(() => products.map((p) => ({ key: p.key, list: problems(p) })), [products])
  const ready = pending.every((p) => !p.list.length)

  const exportCsv = () => {
    const blob = new Blob([toCsv(products, true)], { type: "text/csv;charset=utf-8" })
    const a = document.createElement("a")
    a.href = URL.createObjectURL(blob)
    a.download = "cadastro-produtos.csv"
    a.click()
    URL.revokeObjectURL(a.href)
  }

  const send = async () => {
    setSending(true)
    try {
      const form = new FormData()
      form.append("file", new Blob([toCsv(products, false)], { type: "text/csv" }), "cadastro-em-massa.csv")
      form.append("mode", "create")
      const preview = await api<Preview>("/admin/product-import", { method: "POST", body: form })
      localStorage.removeItem(STORAGE)
      navigate(`/product-import?job=${preview.job.id}`)
    } catch (e) {
      toast.error("Não foi possível enviar", { description: (e as Error).message })
    } finally {
      setSending(false)
    }
  }

  return (
    <div className="flex flex-col gap-y-3">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <Heading level="h1">Cadastro em massa</Heading>
          <Text size="small" className="text-ui-fg-subtle">
            Cadastre vários produtos de uma vez. Ao enviar, você revisa tudo antes de gravar. O rascunho fica salvo neste
            navegador.
          </Text>
        </div>
        <div className="flex gap-x-2">
          <Button variant="secondary" onClick={exportCsv}>
            <ArrowDownTray /> Exportar CSV
          </Button>
          <Button onClick={send} disabled={!ready} isLoading={sending}>
            Revisar e importar {products.length} produto(s)
          </Button>
        </div>
      </div>

      <datalist id="categorias">
        {categories.map((c) => (
          <option key={c} value={c} />
        ))}
      </datalist>
      <input
        ref={fileInput}
        type="file"
        multiple
        accept="image/jpeg,image/png,image/webp,image/gif,image/avif"
        className="hidden"
        onChange={(e) => {
          void uploadImages(e.target.files)
          e.target.value = ""
        }}
      />

      {products.map((p, index) => {
        const missing = pending.find((x) => x.key === p.key)?.list ?? []
        return (
          <Container key={p.key} className="divide-y p-0">
            <div className="flex items-center justify-between px-6 py-3">
              <div className="flex items-center gap-x-2">
                <Text weight="plus">
                  {index + 1}. {p.title || "Novo produto"}
                </Text>
                {missing.length > 0 && (
                  <Badge size="2xsmall" color="orange">
                    Falta: {missing.join(", ")}
                  </Badge>
                )}
              </div>
              <div className="flex gap-x-1">
                <Button size="small" variant="transparent" onClick={() => duplicate(p)}>
                  Duplicar
                </Button>
                <IconButton
                  size="small"
                  variant="transparent"
                  aria-label="Remover produto"
                  disabled={products.length === 1}
                  onClick={() => setProducts((list) => list.filter((x) => x.key !== p.key))}
                >
                  <Trash />
                </IconButton>
              </div>
            </div>

            <div className="grid gap-4 px-6 py-4 md:grid-cols-3">
              <div className="flex flex-col gap-y-1 md:col-span-2">
                <Label size="xsmall" htmlFor={`t-${p.key}`}>
                  Nome *
                </Label>
                <Input id={`t-${p.key}`} value={p.title} onChange={(e) => update(p.key, { title: e.target.value })} />
              </div>
              <div className="flex flex-col gap-y-1">
                <Label size="xsmall">Status</Label>
                <Select value={p.status} onValueChange={(v) => update(p.key, { status: v as Product["status"] })}>
                  <Select.Trigger>
                    <Select.Value />
                  </Select.Trigger>
                  <Select.Content>
                    <Select.Item value="rascunho">Rascunho (não aparece na loja)</Select.Item>
                    <Select.Item value="publicado">Publicado</Select.Item>
                  </Select.Content>
                </Select>
              </div>
              <div className="flex flex-col gap-y-1 md:col-span-2">
                <Label size="xsmall" htmlFor={`d-${p.key}`}>
                  Descrição
                </Label>
                <Textarea
                  id={`d-${p.key}`}
                  rows={2}
                  value={p.description}
                  onChange={(e) => update(p.key, { description: e.target.value })}
                />
              </div>
              <div className="flex flex-col gap-y-1">
                <Label size="xsmall" htmlFor={`c-${p.key}`}>
                  Categoria
                </Label>
                <Input
                  id={`c-${p.key}`}
                  list="categorias"
                  placeholder="Ex.: Roupas > Camisetas"
                  value={p.category}
                  onChange={(e) => update(p.key, { category: e.target.value })}
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 px-6 py-3">
              {p.images.map((src, i) => (
                <div key={src} className="relative">
                  <img src={src} alt="" className="h-16 w-16 rounded-md border object-cover" />
                  {i === 0 && (
                    <Badge size="2xsmall" className="absolute bottom-0.5 left-0.5">
                      Principal
                    </Badge>
                  )}
                  <button
                    type="button"
                    aria-label="Remover imagem"
                    className="bg-ui-bg-base absolute -right-1.5 -top-1.5 rounded-full border"
                    onClick={() => update(p.key, { images: p.images.filter((x) => x !== src) })}
                  >
                    <XMark className="h-4 w-4" />
                  </button>
                </div>
              ))}
              <Button
                size="small"
                variant="secondary"
                isLoading={uploading === p.key}
                onClick={() => {
                  uploadTarget.current = p.key
                  fileInput.current?.click()
                }}
              >
                <Photo /> Adicionar imagens
              </Button>
            </div>

            <div className="flex flex-col gap-y-3 px-6 py-4">
              <div className="flex items-center gap-x-2">
                <Switch
                  id={`v-${p.key}`}
                  checked={p.hasVariants}
                  onCheckedChange={(on) => update(p.key, { hasVariants: on })}
                />
                <Label htmlFor={`v-${p.key}`} size="small">
                  Este produto tem variações (tamanho, cor…)
                </Label>
              </div>

              {!p.hasVariants ? (
                <div className="grid gap-4 md:grid-cols-3">
                  <Field label="SKU *" value={p.sku} onChange={(sku) => update(p.key, { sku })} mono />
                  <Field label="Preço (R$) *" value={p.price} onChange={(price) => update(p.key, { price })} placeholder="59,90" />
                  <Field label="Estoque" value={p.stock} onChange={(stock) => update(p.key, { stock })} placeholder="0" />
                </div>
              ) : (
                <>
                  <div className="grid gap-4 md:grid-cols-4">
                    <Field label="Opção 1" value={p.opt1} onChange={(opt1) => update(p.key, { opt1 })} />
                    <Field
                      label="Valores (separe por vírgula)"
                      value={p.values1}
                      onChange={(values1) => update(p.key, { values1 })}
                      placeholder="P, M, G"
                    />
                    <Field label="Opção 2 (opcional)" value={p.opt2} onChange={(opt2) => update(p.key, { opt2 })} placeholder="Cor" />
                    <Field
                      label="Valores"
                      value={p.values2}
                      onChange={(values2) => update(p.key, { values2 })}
                      placeholder="Preta, Branca"
                    />
                    <Field label="SKU base" value={p.sku} onChange={(sku) => update(p.key, { sku })} mono />
                    <Field label="Preço padrão (R$)" value={p.price} onChange={(price) => update(p.key, { price })} />
                    <Field label="Estoque padrão" value={p.stock} onChange={(stock) => update(p.key, { stock })} />
                    <div className="flex items-end">
                      <Button
                        variant="secondary"
                        className="w-full"
                        disabled={!split(p.values1).length}
                        onClick={() => update(p.key, { variants: generate(p) })}
                      >
                        <SquaresPlus /> Gerar variantes
                      </Button>
                    </div>
                  </div>
                  {p.variants.length > 0 && (
                    <div className="overflow-x-auto rounded-lg border">
                      <table className="txt-compact-small w-full">
                        <thead className="bg-ui-bg-subtle text-ui-fg-subtle">
                          <tr>
                            <th className="px-3 py-2 text-left font-medium">{p.opt1}</th>
                            {p.opt2.trim() && <th className="px-3 py-2 text-left font-medium">{p.opt2}</th>}
                            <th className="px-3 py-2 text-left font-medium">SKU</th>
                            <th className="px-3 py-2 text-left font-medium">Preço (R$)</th>
                            <th className="px-3 py-2 text-left font-medium">Estoque</th>
                            <th />
                          </tr>
                        </thead>
                        <tbody>
                          {p.variants.map((v) => (
                            <tr key={v.key} className="border-t">
                              <td className="px-3 py-1">{v.v1}</td>
                              {p.opt2.trim() && <td className="px-3 py-1">{v.v2}</td>}
                              <td className="px-3 py-1">
                                <Input
                                  size="small"
                                  className="font-mono"
                                  aria-label="SKU"
                                  value={v.sku}
                                  onChange={(e) => updateVariant(p.key, v.key, { sku: e.target.value })}
                                />
                              </td>
                              <td className="px-3 py-1">
                                <Input
                                  size="small"
                                  aria-label="Preço"
                                  value={v.price}
                                  onChange={(e) => updateVariant(p.key, v.key, { price: e.target.value })}
                                />
                              </td>
                              <td className="px-3 py-1">
                                <Input
                                  size="small"
                                  aria-label="Estoque"
                                  value={v.stock}
                                  onChange={(e) => updateVariant(p.key, v.key, { stock: e.target.value })}
                                />
                              </td>
                              <td className="px-1">
                                <IconButton
                                  size="small"
                                  variant="transparent"
                                  aria-label="Remover variante"
                                  onClick={() => update(p.key, { variants: p.variants.filter((x) => x.key !== v.key) })}
                                >
                                  <XMark />
                                </IconButton>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </>
              )}
            </div>
          </Container>
        )
      })}

      <Button variant="secondary" className="w-fit" onClick={() => setProducts((l) => [...l, emptyProduct()])}>
        <Plus /> Adicionar produto
      </Button>
    </div>
  )
}

function Field(props: { label: string; value: string; onChange: (v: string) => void; placeholder?: string; mono?: boolean }) {
  const id = useMemo(uid, [])
  return (
    <div className="flex flex-col gap-y-1">
      <Label size="xsmall" htmlFor={id}>
        {props.label}
      </Label>
      <Input
        id={id}
        className={props.mono ? "font-mono" : undefined}
        value={props.value}
        placeholder={props.placeholder}
        onChange={(e) => props.onChange(e.target.value)}
      />
    </div>
  )
}

export const config = defineRouteConfig({
  label: "Cadastro em massa",
})

export default BulkCreatePage
