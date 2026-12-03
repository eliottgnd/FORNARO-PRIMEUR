import { NextRequest, NextResponse } from 'next/server'
import { syncOrderWithCheckout } from '@/lib/orders/payment'

// Appelée par la page /paiement/success au retour de SumUp : confirme la commande dès que le paiement est validé.
export async function GET(req: NextRequest) {
  try {
    const checkoutId = new URL(req.url).searchParams.get('checkout_id')
    if (!checkoutId) {
      return NextResponse.json({ error: 'Missing checkout_id' }, { status: 400 })
    }

    const { checkout, orderId } = await syncOrderWithCheckout(checkoutId)

    return NextResponse.json({
      checkoutId: checkout.id,
      status: checkout.status,
      amount: checkout.amount,
      currency: checkout.currency,
      orderId,
    })
  } catch (e) {
    console.error('SumUp verify error:', e)
    return NextResponse.json({ error: e instanceof Error ? e.message : "Erreur" }, { status: 500 })
  }
}
