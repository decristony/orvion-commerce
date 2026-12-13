import type {
  AuthenticatedMedusaRequest,
  MedusaRequest,
  MedusaNextFunction,
  MedusaResponse,
} from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"

/**
 * Proteção contra IDOR/BOLA em GET /store/orders/:id.
 *
 * Por padrão o Medusa expõe essa rota sem autenticação (o ID do pedido funciona como segredo).
 * Política desta plataforma:
 * - Cliente autenticado só acessa pedidos dele.
 * - Pedido de cliente COM conta só é acessível autenticado como o dono.
 * - Pedido de visitante (sem conta) segue acessível pelo ID, para a página de confirmação.
 * Em todos os casos negados a resposta é 404, para não confirmar a existência do pedido.
 */
export async function enforceOrderOwnership(
  request: MedusaRequest,
  _res: MedusaResponse,
  next: MedusaNextFunction
) {
  const req = request as AuthenticatedMedusaRequest
  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const actorId = req.auth_context?.actor_id || undefined

  const {
    data: [order],
  } = await query.graph({
    entity: "order",
    fields: ["id", "customer_id", "customer.has_account"],
    filters: { id: req.params.id },
  })

  const notFound = () =>
    next(new MedusaError(MedusaError.Types.NOT_FOUND, `Order with id: ${req.params.id} was not found`))

  if (!order) {
    return next()
  }

  if (actorId) {
    return order.customer_id === actorId ? next() : notFound()
  }

  return order.customer?.has_account ? notFound() : next()
}
