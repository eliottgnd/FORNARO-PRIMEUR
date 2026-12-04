const PARIS = 'Europe/Paris'

/** Date du jour au format AAAA-MM-JJ, heure de Paris. */
function parisDay(date: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: PARIS, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date)
}

/**
 * Un créneau est réservable jusqu'à la veille à 23h59 (heure de Paris) :
 * le jour même, les commandes ne peuvent plus être préparées.
 */
export function isSlotBookable(slotDate: Date, now: Date = new Date()): boolean {
  return parisDay(slotDate) > parisDay(now)
}
