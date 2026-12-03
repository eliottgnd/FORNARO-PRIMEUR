import { prisma } from '@/lib/auth/prisma'
import { sendEmail } from '@/lib/email-utils'

function esc(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

const euros = (n: number) => `${n.toFixed(2).replace('.', ',')} €`

const qty = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/0+$/, '').replace('.', ','))

export function orderNumber(orderId: string) {
  return orderId.slice(0, 8).toUpperCase()
}

function formatDate(date: Date, withTime = false) {
  return date.toLocaleString('fr-FR', {
    timeZone: 'Europe/Paris',
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    ...(withTime ? { hour: '2-digit', minute: '2-digit' } : {}),
  })
}

async function loadOrder(orderId: string) {
  return prisma.order.findUnique({
    where: { id: orderId },
    include: {
      user: { select: { name: true, email: true, phone: true } },
      address: true,
      deliverySlot: true,
      items: { include: { product: { select: { name: true, unit: true } } } },
    },
  })
}

type FullOrder = NonNullable<Awaited<ReturnType<typeof loadOrder>>>

/** Bloc HTML commun : articles, totaux, livraison. */
function recapHtml(order: FullOrder) {
  const subtotal = order.items.reduce((s, i) => s + i.priceAtPurchase * i.quantity, 0)
  const discount = subtotal + order.deliveryCost - order.total
  const cell = 'padding:10px 8px;border-bottom:1px solid #eee5d8;font-size:14px;color:#2d3a2e;'

  const rows = order.items
    .map(
      (i) => `<tr>
        <td style="${cell}">${esc(i.product.name)}</td>
        <td style="${cell}text-align:center;white-space:nowrap;">${qty(i.quantity)} ${esc(i.product.unit)}</td>
        <td style="${cell}text-align:right;white-space:nowrap;">${euros(i.priceAtPurchase)}</td>
        <td style="${cell}text-align:right;white-space:nowrap;font-weight:bold;">${euros(i.priceAtPurchase * i.quantity)}</td>
      </tr>`,
    )
    .join('')

  const line = (label: string, value: string, bold = false) =>
    `<tr><td style="padding:4px 8px;font-size:14px;color:${bold ? '#2d3a2e' : '#5a5a5a'};${bold ? 'font-weight:bold;font-size:16px;' : ''}">${label}</td>
     <td style="padding:4px 8px;text-align:right;font-size:14px;color:#2d3a2e;${bold ? 'font-weight:bold;font-size:16px;' : ''}">${value}</td></tr>`

  const address = order.address
    ? `${esc(order.address.street)}<br>${esc(order.address.zipCode ?? '')} ${esc(order.address.city)}`
    : 'Non renseignée'

  const slot = order.deliverySlot
    ? `${esc(formatDate(order.deliverySlot.date))}${order.deliverySlot.label ? ` · ${esc(order.deliverySlot.label)}` : ''}`
    : null

  return `
    <table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin-top:8px;">
      <tr>
        <th align="left" style="padding:8px;font-size:11px;text-transform:uppercase;color:#888;border-bottom:2px solid #2d3a2e;">Produit</th>
        <th style="padding:8px;font-size:11px;text-transform:uppercase;color:#888;border-bottom:2px solid #2d3a2e;">Qté</th>
        <th align="right" style="padding:8px;font-size:11px;text-transform:uppercase;color:#888;border-bottom:2px solid #2d3a2e;">Prix</th>
        <th align="right" style="padding:8px;font-size:11px;text-transform:uppercase;color:#888;border-bottom:2px solid #2d3a2e;">Total</th>
      </tr>
      ${rows}
    </table>
    <table width="100%" cellpadding="0" cellspacing="0" style="margin-top:12px;">
      ${line('Sous-total', euros(subtotal))}
      ${discount > 0.009 ? line('Réduction', `− ${euros(discount)}`) : ''}
      ${line('Livraison', order.deliveryCost > 0 ? euros(order.deliveryCost) : 'Offerte')}
      ${line('Total payé', euros(order.total), true)}
    </table>
    <div style="background:#faf8f5;border-radius:8px;padding:16px 20px;margin-top:24px;">
      <p style="margin:0 0 6px;font-size:11px;text-transform:uppercase;letter-spacing:1px;color:#888;">Livraison</p>
      <p style="margin:0;font-size:14px;color:#2d3a2e;line-height:1.5;">${address}</p>
      ${slot ? `<p style="margin:10px 0 0;font-size:14px;color:#2d3a2e;"><strong>Créneau :</strong> ${slot}</p>` : ''}
    </div>`
}

function layout(title: string, body: string) {
  return `
  <div style="font-family:Georgia,serif;background-color:#faf8f5;padding:32px 12px;">
    <div style="background:#ffffff;border-radius:12px;max-width:560px;margin:0 auto;padding:32px 28px;border:1px solid #e8e0d5;">
      <p style="text-align:center;margin:0 0 4px;font-size:13px;letter-spacing:3px;color:#7a9a7e;">FORNARO PRIMEUR</p>
      <h2 style="color:#2d3a2e;text-align:center;margin:0 0 24px;">${title}</h2>
      ${body}
      <hr style="border:none;border-top:1px solid #e8e0d5;margin:28px 0 16px;">
      <p style="text-align:center;color:#888;font-size:12px;margin:0;">Fornaro Primeur · Fruits &amp; légumes frais au Pays Basque</p>
    </div>
  </div>`
}

function recapText(order: FullOrder) {
  const lines = order.items.map(
    (i) => `- ${i.product.name} : ${qty(i.quantity)} ${i.product.unit} x ${euros(i.priceAtPurchase)} = ${euros(i.priceAtPurchase * i.quantity)}`,
  )
  const address = order.address ? `${order.address.street}, ${order.address.zipCode ?? ''} ${order.address.city}` : 'Non renseignée'
  const slot = order.deliverySlot
    ? `\nCréneau : ${formatDate(order.deliverySlot.date)}${order.deliverySlot.label ? ` · ${order.deliverySlot.label}` : ''}`
    : ''
  return `${lines.join('\n')}\n\nLivraison : ${order.deliveryCost > 0 ? euros(order.deliveryCost) : 'Offerte'}\nTotal payé : ${euros(order.total)}\n\nAdresse : ${address}${slot}`
}

export type OrderForEmail = FullOrder

/** Construit les mails (client + boutique) sans rien envoyer. */
export function buildOrderEmails(order: OrderForEmail, baseUrl: string) {
  const num = orderNumber(order.id)
  const prenom = order.user.name?.split(' ')[0]

  // 1. Client : confirmation + récapitulatif
  const client = {
    subject: `Confirmation de votre commande n°${num} – Fornaro Primeur`,
    html: layout(
      'Merci pour votre commande !',
      `<p style="font-size:15px;color:#2d3a2e;margin:0 0 8px;">Bonjour${prenom ? ` ${esc(prenom)}` : ''},</p>
       <p style="font-size:14px;color:#5a5a5a;line-height:1.6;margin:0 0 20px;">
         Votre paiement a bien été reçu et votre commande <strong style="color:#2d3a2e;">n°${num}</strong>
         du ${esc(formatDate(order.createdAt, true))} est confirmée. Nous la préparons avec soin.
       </p>
       ${recapHtml(order)}
       <div style="text-align:center;margin-top:28px;">
         <a href="${baseUrl}/compte/commandes" style="display:inline-block;background:#2d3a2e;color:#ffffff;text-decoration:none;padding:12px 24px;border-radius:24px;font-size:14px;font-family:Arial,sans-serif;">Voir mes commandes</a>
       </div>`,
    ),
    text: `Bonjour${prenom ? ` ${prenom}` : ''},\n\nVotre commande n°${num} est confirmée. Merci !\n\n${recapText(order)}\n\nSuivre vos commandes : ${baseUrl}/compte/commandes`,
  }

  // 2. Boutique : récap de la commande du client
  const contact = `${esc(order.user.name || 'Client')}<br><a href="mailto:${esc(order.user.email)}">${esc(order.user.email)}</a>${order.user.phone ? `<br>${esc(order.user.phone)}` : ''}`
  const shop = {
    subject: `🛒 Nouvelle commande n°${num} – ${euros(order.total)}`,
    html: layout(
      `Nouvelle commande n°${num}`,
      `<div style="background:#faf8f5;border-radius:8px;padding:16px 20px;margin-bottom:16px;">
         <p style="margin:0 0 6px;font-size:11px;text-transform:uppercase;letter-spacing:1px;color:#888;">Client</p>
         <p style="margin:0;font-size:14px;color:#2d3a2e;line-height:1.5;">${contact}</p>
       </div>
       <p style="font-size:13px;color:#5a5a5a;margin:0 0 4px;">Passée le ${esc(formatDate(order.createdAt, true))}</p>
       ${recapHtml(order)}
       <div style="text-align:center;margin-top:28px;">
         <a href="${baseUrl}/admin/commandes" style="display:inline-block;background:#2d3a2e;color:#ffffff;text-decoration:none;padding:12px 24px;border-radius:24px;font-size:14px;font-family:Arial,sans-serif;">Ouvrir dans l'admin</a>
       </div>`,
    ),
    text: `Nouvelle commande n°${num}\nClient : ${order.user.name || ''} ${order.user.email} ${order.user.phone || ''}\n\n${recapText(order)}`,
  }

  return { client, shop }
}

/** Envoie le mail de confirmation au client et, si ORDER_NOTIFICATION_EMAIL est défini, le récap à la boutique. */
export async function sendOrderEmails(orderId: string) {
  const order = await loadOrder(orderId)
  if (!order) return

  const baseUrl = process.env.NEXT_PUBLIC_BASE_URL || 'https://fornaroprimeur.fr'
  const { client, shop } = buildOrderEmails(order, baseUrl)

  await sendEmail({ to: order.user.email, ...client })

  const shopEmail = process.env.ORDER_NOTIFICATION_EMAIL
  if (shopEmail) await sendEmail({ to: shopEmail, ...shop })
}
