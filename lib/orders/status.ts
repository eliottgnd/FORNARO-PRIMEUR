/** Statuts de paiement considérés comme payés. `paye` est l'ancienne valeur, encore présente sur d'anciennes commandes. */
export const PAID_STATUSES = ['payee', 'paye']

export function isPaid(paymentStatus: string | null | undefined): boolean {
  return PAID_STATUSES.includes(paymentStatus ?? '')
}
