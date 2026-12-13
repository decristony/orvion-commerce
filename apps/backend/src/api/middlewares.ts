import { authenticate, configureStoreSearch, defineMiddlewares } from "@medusajs/framework/http"
import { enforceOrderOwnership } from "./middlewares/order-ownership"

export default defineMiddlewares({
  routes: [
    {
      // The product index declares filterable `status` and `sales_channel_ids`, so
      // the route narrows it to published products in the key's sales channels.
      method: ["POST"],
      matcher: "/store/search",
      middlewares: [
        configureStoreSearch({
          allowed_indexes: {
            product: true,
          },
        }),
      ],
    },
    {
      // IDOR/BOLA: ver src/api/middlewares/order-ownership.ts e docs/SECURITY.md
      method: ["GET"],
      matcher: "/store/orders/:id",
      middlewares: [
        authenticate("customer", ["session", "bearer"], { allowUnauthenticated: true }),
        enforceOrderOwnership,
      ],
    },
  ],
})
