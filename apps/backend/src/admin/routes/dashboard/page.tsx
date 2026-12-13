import { defineRouteConfig } from "@medusajs/admin-sdk"
import { ArrowPath, ArrowUpTray, ChartBar, ExclamationCircle, Plus, SquaresPlus } from "@medusajs/icons"
import { Badge, Button, Container, Heading, Select, Skeleton, Table, Text } from "@medusajs/ui"
import { useCallback, useEffect, useState } from "react"
import { Link } from "react-router-dom"
import { api, formatDate, STATUS_LABEL, type ImportJob } from "../../lib/import-api"

type Dashboard = {
  period: { days: number }
  currency: string
  orders: number
  canceled: number
  revenue: number
  average_ticket: number
  paid_orders: number
  awaiting_payment: number
  awaiting_shipment: number
  top_products: { product_id: string; title: string; quantity: number; revenue: number }[]
  sales_by_day: { date: string; orders: number; revenue: number }[]
  truncated: boolean
  low_stock: {
    threshold: number
    count: number
    items: { sku: string | null; product_id: string | null; product_title: string | null; variant_title: string | null; available: number }[]
  }
  catalog: { published: number; draft: number }
}

const brl = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })
const shortDate = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`

function Kpi({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="flex flex-col gap-y-1 rounded-lg border px-4 py-3">
      <Text size="xsmall" className="text-ui-fg-subtle">
        {label}
      </Text>
      <Text size="xlarge" weight="plus">
        {value}
      </Text>
      {hint && (
        <Text size="xsmall" className="text-ui-fg-muted">
          {hint}
        </Text>
      )}
    </div>
  )
}

/** Barras de vendas por dia: uma série, uma cor, valor no hover/foco e tabela alternativa para leitores de tela. */
function SalesChart({ data }: { data: Dashboard["sales_by_day"] }) {
  const max = Math.max(...data.map((d) => d.revenue), 0)
  const [active, setActive] = useState<number | null>(null)
  const shown = active !== null ? data[active] : null
  const total = data.reduce((s, d) => s + d.revenue, 0)
  return (
    <div>
      <div className="mb-2 flex items-baseline justify-between">
        <Text size="small" weight="plus">
          Vendas por dia
        </Text>
        <Text size="small" className="text-ui-fg-subtle" aria-live="polite">
          {shown ? `${shortDate(shown.date)}: ${brl(shown.revenue)} · ${shown.orders} pedido(s)` : `Total: ${brl(total)}`}
        </Text>
      </div>
      <div className="border-ui-border-base flex h-40 items-end gap-[2px] border-b" aria-hidden="true">
        {data.map((d, i) => (
          <div
            key={d.date}
            className="flex h-full flex-1 cursor-default items-end"
            onMouseEnter={() => setActive(i)}
            onMouseLeave={() => setActive(null)}
          >
            <div
              className={`w-full rounded-t-[4px] ${active === i ? "bg-ui-fg-interactive-hover" : "bg-ui-fg-interactive"}`}
              style={{ height: max ? `${Math.max((d.revenue / max) * 100, d.revenue ? 2 : 0)}%` : 0 }}
            />
          </div>
        ))}
      </div>
      <div className="text-ui-fg-muted mt-1 flex justify-between text-xs" aria-hidden="true">
        <span>{shortDate(data[0]?.date ?? "")}</span>
        <span>{shortDate(data[data.length - 1]?.date ?? "")}</span>
      </div>
      <table className="sr-only">
        <caption>Vendas por dia</caption>
        <thead>
          <tr>
            <th>Data</th>
            <th>Pedidos</th>
            <th>Vendas</th>
          </tr>
        </thead>
        <tbody>
          {data.map((d) => (
            <tr key={d.date}>
              <td>{shortDate(d.date)}</td>
              <td>{d.orders}</td>
              <td>{brl(d.revenue)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/** Visão geral da loja com dados reais. Sem pedidos, mostra o próximo passo em vez de números vazios. */
const DashboardPage = () => {
  const [days, setDays] = useState("30")
  const [data, setData] = useState<Dashboard | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [lastImport, setLastImport] = useState<ImportJob | null>(null)

  const load = useCallback(() => {
    setError(null)
    setData(null)
    api<Dashboard>(`/admin/dashboard?days=${days}`)
      .then(setData)
      .catch((e: Error) => setError(e.message))
  }, [days])

  useEffect(load, [load])
  useEffect(() => {
    api<{ imports: ImportJob[] }>("/admin/product-import?limit=1")
      .then((r) => setLastImport(r.imports[0] ?? null))
      .catch(() => setLastImport(null))
  }, [])

  return (
    <div className="flex flex-col gap-y-3">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <Heading level="h1">Visão geral</Heading>
          <Text size="small" className="text-ui-fg-subtle">
            Números reais da loja no período escolhido. Pedidos cancelados não entram nas vendas.
          </Text>
        </div>
        <div className="w-44">
          <Select value={days} onValueChange={setDays}>
            <Select.Trigger aria-label="Período">
              <Select.Value />
            </Select.Trigger>
            <Select.Content>
              <Select.Item value="7">Últimos 7 dias</Select.Item>
              <Select.Item value="30">Últimos 30 dias</Select.Item>
              <Select.Item value="90">Últimos 90 dias</Select.Item>
            </Select.Content>
          </Select>
        </div>
      </div>

      <Container className="flex flex-wrap gap-2 px-6 py-4">
        <Button size="small" variant="secondary" asChild>
          <a href="/app/products/create">
            <Plus /> Novo produto
          </a>
        </Button>
        <Button size="small" variant="secondary" asChild>
          <Link to="/product-import">
            <ArrowUpTray /> Importar planilha
          </Link>
        </Button>
        <Button size="small" variant="secondary" asChild>
          <Link to="/product-import/cadastro">
            <SquaresPlus /> Cadastro em massa
          </Link>
        </Button>
        <Button size="small" variant="secondary" asChild>
          <a href="/app/orders">Pedidos</a>
        </Button>
        <Button size="small" variant="secondary" asChild>
          <Link to="/reports">
            <ChartBar /> Relatórios
          </Link>
        </Button>
      </Container>

      {error && (
        <Container className="flex items-center justify-between gap-4 px-6 py-4">
          <div className="flex items-center gap-x-2">
            <ExclamationCircle className="text-ui-fg-error" />
            <Text size="small">Não foi possível carregar os indicadores: {error}</Text>
          </div>
          <Button size="small" variant="secondary" onClick={load}>
            <ArrowPath /> Tentar de novo
          </Button>
        </Container>
      )}

      {!data && !error && (
        <Container className="grid grid-cols-2 gap-3 px-6 py-4 md:grid-cols-4" aria-busy="true">
          {Array.from({ length: 8 }, (_, i) => (
            <Skeleton key={i} className="h-20 w-full rounded-lg" />
          ))}
        </Container>
      )}

      {data && (
        <>
          {data.orders === 0 && data.canceled === 0 ? (
            <Container className="flex flex-col gap-y-2 px-6 py-6">
              <Heading level="h2">Ainda não há pedidos neste período</Heading>
              <Text size="small" className="text-ui-fg-subtle">
                {data.catalog.published === 0 && data.catalog.draft > 0
                  ? `Você tem ${data.catalog.draft} produto(s) em rascunho. Publique-os (status "Publicado") para aparecerem na loja.`
                  : data.catalog.published === 0
                  ? "Comece cadastrando ou importando seus produtos e publique-os para aparecerem na loja."
                  : `Você tem ${data.catalog.published} produto(s) publicado(s)${
                      data.catalog.draft ? ` e ${data.catalog.draft} em rascunho` : ""
                    }. As vendas aparecerão aqui assim que os primeiros pedidos chegarem.`}
              </Text>
            </Container>
          ) : (
            <Container className="flex flex-col gap-y-4 px-6 py-4">
              <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                <Kpi label="Vendas" value={brl(data.revenue)} />
                <Kpi label="Pedidos" value={String(data.orders)} hint={data.canceled ? `${data.canceled} cancelado(s) fora da soma` : undefined} />
                <Kpi label="Ticket médio" value={brl(data.average_ticket)} />
                <Kpi label="Pedidos pagos" value={String(data.paid_orders)} />
                <Kpi label="Aguardando pagamento" value={String(data.awaiting_payment)} />
                <Kpi label="Pagos aguardando envio" value={String(data.awaiting_shipment)} />
                <Kpi label="Produtos publicados" value={String(data.catalog.published)} hint={data.catalog.draft ? `${data.catalog.draft} em rascunho` : undefined} />
                <Kpi label="Estoque baixo" value={String(data.low_stock.count)} hint={`até ${data.low_stock.threshold} unidade(s)`} />
              </div>
              <SalesChart data={data.sales_by_day} />
              {data.truncated && (
                <Text size="xsmall" className="text-ui-fg-subtle">
                  Período com muitos pedidos: os números consideram os primeiros 20.000.
                </Text>
              )}
            </Container>
          )}

          <div className="grid gap-3 lg:grid-cols-2">
            <Container className="p-0">
              <div className="px-6 py-4">
                <Heading level="h2">Mais vendidos</Heading>
              </div>
              {data.top_products.length ? (
                <Table>
                  <Table.Header>
                    <Table.Row>
                      <Table.HeaderCell>Produto</Table.HeaderCell>
                      <Table.HeaderCell className="text-right">Unidades</Table.HeaderCell>
                      <Table.HeaderCell className="text-right">Vendas</Table.HeaderCell>
                    </Table.Row>
                  </Table.Header>
                  <Table.Body>
                    {data.top_products.map((p) => (
                      <Table.Row key={p.product_id}>
                        <Table.Cell>
                          <a className="hover:underline" href={`/app/products/${p.product_id}`}>
                            {p.title || p.product_id}
                          </a>
                        </Table.Cell>
                        <Table.Cell className="text-right">{p.quantity}</Table.Cell>
                        <Table.Cell className="text-right">{brl(p.revenue)}</Table.Cell>
                      </Table.Row>
                    ))}
                  </Table.Body>
                </Table>
              ) : (
                <Text size="small" className="text-ui-fg-subtle px-6 pb-4">
                  Nenhuma venda no período.
                </Text>
              )}
            </Container>

            <Container className="p-0">
              <div className="flex items-center justify-between px-6 py-4">
                <Heading level="h2">Estoque baixo</Heading>
                <a className="text-ui-fg-interactive txt-compact-small" href="/app/inventory">
                  Ver estoque
                </a>
              </div>
              {data.low_stock.items.length ? (
                <Table>
                  <Table.Header>
                    <Table.Row>
                      <Table.HeaderCell>Produto</Table.HeaderCell>
                      <Table.HeaderCell>SKU</Table.HeaderCell>
                      <Table.HeaderCell className="text-right">Disponível</Table.HeaderCell>
                    </Table.Row>
                  </Table.Header>
                  <Table.Body>
                    {data.low_stock.items.map((i) => (
                      <Table.Row key={`${i.sku}-${i.product_id}`}>
                        <Table.Cell>
                          <a className="hover:underline" href={`/app/products/${i.product_id}`}>
                            {i.product_title}
                          </a>
                          <Text size="xsmall" className="text-ui-fg-subtle">
                            {i.variant_title}
                          </Text>
                        </Table.Cell>
                        <Table.Cell className="font-mono text-xs">{i.sku ?? "—"}</Table.Cell>
                        <Table.Cell className="text-right">
                          <Badge size="2xsmall" color={i.available <= 0 ? "red" : "orange"}>
                            {i.available <= 0 ? "Esgotado" : `${i.available} un.`}
                          </Badge>
                        </Table.Cell>
                      </Table.Row>
                    ))}
                  </Table.Body>
                </Table>
              ) : (
                <Text size="small" className="text-ui-fg-subtle px-6 pb-4">
                  Nenhum produto com estoque baixo.
                </Text>
              )}
            </Container>
          </div>
        </>
      )}

      <Container className="flex flex-wrap items-center justify-between gap-4 px-6 py-4">
        <div>
          <Heading level="h2">Importador de produtos</Heading>
          <Text size="small" className="text-ui-fg-subtle">
            {lastImport
              ? `Última importação: ${lastImport.file_name} · ${STATUS_LABEL[lastImport.status].label} · ${formatDate(lastImport.created_at)}`
              : "Cadastre o catálogo inteiro a partir de uma planilha do Excel ou CSV."}
          </Text>
        </div>
        <Button asChild>
          <Link to="/product-import">
            <ArrowUpTray /> Importar produtos
          </Link>
        </Button>
      </Container>
    </div>
  )
}

export const config = defineRouteConfig({
  label: "Visão geral",
  rank: 1,
  icon: ChartBar,
})

export default DashboardPage
