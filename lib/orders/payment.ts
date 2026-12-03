import { SumUp } from '@sumup/sdk'
import { prisma } from '@/lib/auth/prisma'
import { sendOrderEmails } from '@/lib/orders/emails'
import { PAID_STATUSES } from '@/lib/orders/status'

const sumupClient = new SumUp({
  apiKey: process.env.SUMUP_API_KEY || '',
})


/**
 * Passe une commande en « payée », une seule fois même si plusieurs appels arrivent
 * en même temps (page de retour + webhook SumUp) : décrémente le stock et envoie les mails.
 * Retourne true si c'est cet appel qui a confirmé la commande.
 */
export async function markOrderPaid(orderId: string): Promise<boolean> {
  const { count } = await prisma.order.updateMany({
    where: { id: orderId, paymentStatus: { notIn: PAID_STATUSES } },
    data: { paymentStatus: 'payee', status: 'en-cours' },
  })
  if (count === 0) return false

  const items = await prisma.orderItem.findMany({ where: { orderId } })
  for (const item of items) {
    await prisma.product.update({
      where: { id: item.productId },
      data: { stockQuantity: { decrement: item.quantity } },
    })
  }

  try {
    await sendOrderEmails(orderId)
  } catch (e) {
    // Un mail qui échoue ne doit pas annuler une commande payée.
    console.error('ORDER_EMAIL_ERROR:', orderId, e)
  }

  return true
}

export async function markOrderFailed(orderId: string) {
  await prisma.order.updateMany({
    where: { id: orderId, paymentStatus: { notIn: PAID_STATUSES } },
    data: { paymentStatus: 'echec' },
  })
}

/**
 * Interroge SumUp sur un checkout et met la commande correspondante à jour.
 * On ne fait jamais confiance au contenu d'un webhook : le statut vient toujours de l'API SumUp.
 */
export async function syncOrderWithCheckout(checkoutId: string) {
  const checkout = await sumupClient.checkouts.get(checkoutId)

  const order = await prisma.order.findFirst({
    where: { paymentId: checkoutId },
    select: { id: true },
  })

  if (order) {
    if (checkout.status === 'PAID') await markOrderPaid(order.id)
    else if (checkout.status === 'FAILED' || checkout.status === 'EXPIRED') await markOrderFailed(order.id)
  }

  return { checkout, orderId: order?.id ?? null }
}
