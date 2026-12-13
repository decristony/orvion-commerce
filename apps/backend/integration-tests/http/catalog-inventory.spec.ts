import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { bootstrapStore, createAdmin, createVariantProduct } from "../helpers"

jest.setTimeout(120 * 1000)

medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    let ctx: Awaited<ReturnType<typeof bootstrapStore>>
    let admin: { headers: Record<string, string> }
    let pk: { headers: Record<string, string> }

    beforeAll(async () => {
      ctx = await bootstrapStore(getContainer())
      admin = await createAdmin(api, getContainer())
      pk = { headers: { "x-publishable-api-key": ctx.publishableKey } }
    })

    describe("Configuração da loja", () => {
      it("setup-store é idempotente", async () => {
        const again = await bootstrapStore(getContainer())
        expect(again).toEqual(ctx)
        const { data } = await api.get("/admin/regions", admin)
        expect(data.regions).toHaveLength(1)
        expect(data.regions[0]).toMatchObject({ name: "Brasil", currency_code: "brl" })
      })
    })

    describe("Produtos e variantes", () => {
      it("cria produto simples e produto com 6 variantes (Tamanho × Cor) com SKU e preço próprios", async () => {
        const simple = await api.post(
          "/admin/products",
          {
            title: "Caneca",
            status: "published",
            options: [{ title: "Padrão", values: ["Único"] }],
            variants: [
              {
                title: "Único",
                sku: "CAN-001",
                options: { Padrão: "Único" },
                prices: [{ currency_code: "brl", amount: 39.9 }],
                weight: 350,
              },
            ],
            sales_channels: [{ id: ctx.salesChannelId }],
          },
          admin
        )
        expect(simple.status).toBe(200)
        expect(simple.data.product.handle).toBe("caneca")

        const { product, variants } = await createVariantProduct(api, admin, {
          salesChannelId: ctx.salesChannelId,
          stockLocationId: ctx.stockLocationId,
          shippingProfileId: ctx.shippingProfileId,
          skuPrefix: "CAM001",
          stock: 10,
          price: 59.9,
        })
        expect(variants).toHaveLength(6)
        expect(new Set(variants.map((v) => v.sku)).size).toBe(6)
        expect(variants.map((v) => v.sku)).toContain("CAM001-P-PRETA")
        expect(product.options.map((o: { title: string }) => o.title).sort()).toEqual(["Cor", "Tamanho"])
      })

      it("rejeita SKU duplicado", async () => {
        const body = (sku: string, title: string) => ({
          title,
          options: [{ title: "Padrão", values: ["Único"] }],
          variants: [{ title: "Único", sku, options: { Padrão: "Único" }, prices: [{ currency_code: "brl", amount: 10 }] }],
        })
        await api.post("/admin/products", body("DUP-1", "Produto A"), admin)
        const res = await api.post("/admin/products", body("DUP-1", "Produto B"), admin).catch((e: { response: unknown }) => e.response as { status: number })
        expect(res.status).toBeGreaterThanOrEqual(400)
      })

      it("produto em rascunho não aparece na loja; publicado aparece com preço calculado em BRL", async () => {
        const { product } = await createVariantProduct(api, admin, {
          salesChannelId: ctx.salesChannelId,
          stockLocationId: ctx.stockLocationId,
          shippingProfileId: ctx.shippingProfileId,
          skuPrefix: "VIS",
          stock: 5,
          price: 80,
        })
        const store = await api.get(
          `/store/products?handle=${product.handle}&region_id=${ctx.regionId}&fields=*variants.calculated_price`,
          pk
        )
        expect(store.data.products).toHaveLength(1)
        expect(store.data.products[0].variants[0].calculated_price.calculated_amount).toBe(80)
        expect(store.data.products[0].variants[0].calculated_price.currency_code).toBe("brl")

        await api.post(`/admin/products/${product.id}`, { status: "draft" }, admin)
        const hidden = await api.get(`/store/products?handle=${product.handle}`, pk)
        expect(hidden.data.products).toHaveLength(0)
      })

      it("exclui produto", async () => {
        const { product } = await createVariantProduct(api, admin, {
          salesChannelId: ctx.salesChannelId,
          stockLocationId: ctx.stockLocationId,
          shippingProfileId: ctx.shippingProfileId,
          skuPrefix: "DEL",
          stock: 1,
          price: 10,
        })
        const del = await api.delete(`/admin/products/${product.id}`, admin)
        expect(del.data).toMatchObject({ id: product.id, deleted: true })
        const get = await api.get(`/admin/products/${product.id}`, admin).catch((e: { response: unknown }) => e.response as { status: number })
        expect(get.status).toBe(404)
      })
    })

    describe("Categorias e coleções", () => {
      it("cria categorias hierárquicas e coleção, associa a produtos e filtra na loja", async () => {
        const roupas = await api.post(
          "/admin/product-categories",
          { name: "Roupas", handle: "roupas", is_active: true, is_internal: false },
          admin
        )
        const camisetas = await api.post(
          "/admin/product-categories",
          {
            name: "Camisetas",
            handle: "camisetas",
            is_active: true,
            is_internal: false,
            parent_category_id: roupas.data.product_category.id,
          },
          admin
        )
        const verao = await api.post("/admin/collections", { title: "Verão", handle: "verao" }, admin)

        await createVariantProduct(api, admin, {
          salesChannelId: ctx.salesChannelId,
          stockLocationId: ctx.stockLocationId,
          shippingProfileId: ctx.shippingProfileId,
          skuPrefix: "CAT",
          stock: 3,
          price: 49.9,
          categoryIds: [camisetas.data.product_category.id],
          collectionId: verao.data.collection.id,
        })

        const tree = await api.get(
          "/store/product-categories?handle=roupas&fields=*category_children",
          pk
        )
        expect(tree.data.product_categories[0].category_children.map((c: { handle: string }) => c.handle)).toEqual([
          "camisetas",
        ])

        const byCat = await api.get(
          `/store/products?category_id[]=${camisetas.data.product_category.id}`,
          pk
        )
        expect(byCat.data.products.map((p: { handle: string }) => p.handle)).toEqual(["camiseta-cat"])

        const byCol = await api.get(`/store/products?collection_id[]=${verao.data.collection.id}`, pk)
        expect(byCol.data.products).toHaveLength(1)
      })

      it("categoria inativa não aparece na loja", async () => {
        await api.post(
          "/admin/product-categories",
          { name: "Oculta", handle: "oculta", is_active: false, is_internal: false },
          admin
        )
        const res = await api.get("/store/product-categories?handle=oculta", pk)
        expect(res.data.product_categories).toHaveLength(0)
      })
    })

    describe("Estoque", () => {
      it("controla estoque por variante e por local; loja vê a quantidade disponível", async () => {
        const { product, variants } = await createVariantProduct(api, admin, {
          salesChannelId: ctx.salesChannelId,
          stockLocationId: ctx.stockLocationId,
          shippingProfileId: ctx.shippingProfileId,
          skuPrefix: "EST",
          stock: 7,
          price: 30,
        })
        const itemId = variants[0].inventory_items[0].inventory_item_id
        const levels = await api.get(`/admin/inventory-items/${itemId}/location-levels`, admin)
        expect(levels.data.inventory_levels).toHaveLength(1)
        expect(levels.data.inventory_levels[0]).toMatchObject({
          location_id: ctx.stockLocationId,
          stocked_quantity: 7,
          reserved_quantity: 0,
        })

        // Atualiza estoque de uma variante sem afetar as outras
        await api.post(
          `/admin/inventory-items/${itemId}/location-levels/${ctx.stockLocationId}`,
          { stocked_quantity: 2 },
          admin
        )
        const store = await api.get(
          `/store/products?handle=${product.handle}&fields=variants.sku,+variants.inventory_quantity`,
          pk
        )
        const qty = Object.fromEntries(
          store.data.products[0].variants.map((v: { sku: string; inventory_quantity: number }) => [
            v.sku,
            v.inventory_quantity,
          ])
        )
        expect(qty[variants[0].sku]).toBe(2)
        expect(qty[variants[1].sku]).toBe(7)
      })
    })
  },
})
