import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/auth/prisma'
import { syncOrderWithCheckout } from '@/lib/orders/payment'

/**
 * Notification SumUp (return_url du checkout) : { event_type: "CHECKOUT_STATUS_CHANGED", id: "<checkout id>" }.
 * Le contenu n'est pas fiable en soi : on relit toujours le statut via l'API SumUp.
 * Confirme la commande même si le client ferme la page avant le retour sur le site.
 */
export async function POST(req: NextRequest) {
  try {
    const event = JSON.parse(await req.text())
    const checkoutId: string | undefined = event?.id || event?.payload?.checkout_id || event?.data?.id

    if (checkoutId) {
      await syncOrderWithCheckout(checkoutId)
    } else {
      console.log('SumUp webhook without checkout id:', event?.event_type ?? event?.type)
    }

    return NextResponse.json({ received: true })
  } catch (e) {
    console.error('SumUp webhook error:', e)
    return NextResponse.json({ error: e instanceof Error ? e.message : "Erreur" }, { status: 500 })
  }
}

export async function GET(req: NextRequest) {
  try {
    const checkoutId = new URL(req.url).searchParams.get('checkout_id')
    if (!checkoutId) {
      return NextResponse.json({ error: 'Missing checkout_id' }, { status: 400 })
    }

    const { checkout, orderId } = await syncOrderWithCheckout(checkoutId)
    if (!orderId) {
      return NextResponse.json({ error: 'Order not found' }, { status: 404 })
    }

    const order = await prisma.order.findUnique({ where: { id: orderId }, select: { paymentStatus: true } })
    return NextResponse.json({ status: checkout.status, paymentStatus: order?.paymentStatus, orderId })
  } catch (e) {
    console.error('SumUp return_url error:', e)
    return NextResponse.json({ error: e instanceof Error ? e.message : "Erreur" }, { status: 500 })
  }
}
