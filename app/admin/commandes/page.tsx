'use client'

import { useState, useEffect, useCallback, useRef } from 'react'
import { AnimateIn } from '@/components/layout/AnimateIn'
import { Search, Loader2, Eye, Download, X, CheckCircle2, Clock, XCircle, ChevronDown, ShoppingBag, RefreshCw, CalendarDays } from 'lucide-react'
import { isPaid } from '@/lib/orders/status'
import { useToast } from '@/components/providers/ToastProvider'

interface OrderItem {
  id: string
  productId: string
  quantity: number
  priceAtPurchase: number
  product: { id: string; name: string; category: string; unit: string }
}

interface Address {
  id: string
  label: string
  street: string
  city: string
  zipCode: string | null
}

interface Order {
  id: string
  status: string
  paymentStatus: string
  total: number
  createdAt: string
  updatedAt: string
  user: { id: string; name: string | null; email: string; phone: string | null }
  address: Address | null
  deliverySlot: { date: string; label: string | null } | null
  items: OrderItem[]
}

const REFRESH_MS = 20_000

function formatSlot(slot: { date: string; label: string | null }) {
  const d = new Date(slot.date).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })
  return slot.label ? `${d} · ${slot.label}` : d
}

const STATUS_LABELS: Record<string, string> = {
  'en-cours': 'En cours',
  'terminee': 'Terminée',
  'annulee': 'Annulée',
  'confirme': 'En cours',
}

const PAYMENT_LABELS: Record<string, string> = {
  'en-attente': 'En attente',
  'payee': 'Payée',
  'paye': 'Payée',
  'echec': 'Échec',
}

const STATUS_COLORS: Record<string, string> = {
  'en-cours': 'bg-orange-100 text-orange-700 border-orange-200',
  'terminee': 'bg-green-100 text-green-700 border-green-200',
  'annulee': 'bg-red-100 text-red-700 border-red-200',
  'confirme': 'bg-orange-100 text-orange-700 border-orange-200',
}

const PAYMENT_COLORS: Record<string, string> = {
  'en-attente': 'bg-yellow-100 text-yellow-700 border-yellow-200',
  'payee': 'bg-green-100 text-green-700 border-green-200',
  'paye': 'bg-green-100 text-green-700 border-green-200',
  'echec': 'bg-red-100 text-red-700 border-red-200',
}

function generateCSV(order: Order): string {
  const rows: string[][] = []

  rows.push(['Fornaro Primeur - Bon de Commande'])
  rows.push([])
  rows.push(['N° Commande', order.id])
  rows.push(['Date', new Date(order.createdAt).toLocaleString('fr-FR')])
  rows.push(['Client', order.user.name || 'N/A'])
  rows.push(['Email', order.user.email])
  if (order.user.phone) rows.push(['Téléphone', order.user.phone])
  rows.push(['Statut', STATUS_LABELS[order.status] || order.status])
  rows.push(['Paiement', PAYMENT_LABELS[order.paymentStatus] || order.paymentStatus])
  rows.push([])

  if (order.deliverySlot) rows.push(['Créneau de livraison', formatSlot(order.deliverySlot)])
  if (order.address) {
    rows.push(['Adresse de livraison'])
    rows.push(['Label', order.address.label])
    rows.push(['Rue', order.address.street])
    rows.push(['Ville', order.address.city])
    if (order.address.zipCode) rows.push(['Code postal', order.address.zipCode])
    rows.push([])
  }

  rows.push(['Lignes de commande'])
  rows.push(['Produit', 'Catégorie', 'Quantité', 'Unité', 'Prix unitaire (€)', 'Sous-total (€)'])
  order.items.forEach(item => {
    const subtotal = item.priceAtPurchase * item.quantity
    rows.push([
      item.product.name,
      item.product.category,
      item.quantity.toString(),
      item.product.unit,
      item.priceAtPurchase.toFixed(2),
      subtotal.toFixed(2),
    ])
  })
  rows.push([])
  rows.push(['Total commande', '', '', '', '', order.total.toFixed(2)])

  return rows.map(r => r.map(c => `"${c}"`).join(',')).join('\n')
}

function downloadCSV(order: Order) {
  const csv = generateCSV(order)
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.setAttribute('download', `commande_${order.id.slice(0, 8)}_${new Date(order.createdAt).toISOString().slice(0,10)}.csv`)
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  URL.revokeObjectURL(url)
}

export default function CommandesPage() {
  const [orders, setOrders] = useState<Order[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [paymentFilter, setPaymentFilter] = useState('payee')
  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null)
  const [lastUpdate, setLastUpdate] = useState<Date | null>(null)
  const [newIds, setNewIds] = useState<Set<string>>(new Set())
  const knownIds = useRef<Set<string> | null>(null)
  const { showToast } = useToast()

  // silent = rafraîchissement automatique en arrière-plan (pas de spinner)
  const fetchOrders = useCallback(async (silent = false) => {
    if (!silent) setIsLoading(true)
    try {
      const params = new URLSearchParams()
      if (statusFilter !== 'all') params.set('status', statusFilter)
      params.set('payment', paymentFilter)
      if (search) params.set('search', search)
      const res = await fetch(`/api/admin/orders?${params}`, { cache: 'no-store' })
      if (res.ok) {
        const data: Order[] = await res.json()
        // Signale les commandes payées apparues depuis le dernier chargement
        if (silent && knownIds.current) {
          const fresh = data.filter(o => !knownIds.current!.has(o.id) && isPaid(o.paymentStatus))
          if (fresh.length > 0) {
            showToast(fresh.length === 1 ? '🛒 Nouvelle commande reçue !' : `🛒 ${fresh.length} nouvelles commandes reçues !`, 'success')
            setNewIds(prev => new Set([...prev, ...fresh.map(o => o.id)]))
          }
        }
        knownIds.current = new Set(data.map(o => o.id))
        setOrders(data)
        setLastUpdate(new Date())
      }
    } catch (e) {
      if (!silent) showToast("Erreur lors du chargement des commandes", "error")
    } finally {
      if (!silent) setIsLoading(false)
    }
  }, [search, statusFilter, paymentFilter, showToast])

  useEffect(() => {
    knownIds.current = null
    fetchOrders()
    const interval = setInterval(() => {
      if (document.visibilityState === 'visible') fetchOrders(true)
    }, REFRESH_MS)
    const onFocus = () => fetchOrders(true)
    window.addEventListener('focus', onFocus)
    return () => {
      clearInterval(interval)
      window.removeEventListener('focus', onFocus)
    }
  }, [fetchOrders])

  const updateOrderStatus = async (orderId: string, status: string, paymentStatus?: string) => {
    const res = await fetch('/api/admin/orders', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ orderId, status, paymentStatus }),
    })
    if (res.ok) {
      const updated = await res.json()
      setOrders(prev => prev.map(o => o.id === orderId ? { ...o, ...updated } : o))
      if (selectedOrder?.id === orderId) setSelectedOrder(prev => prev ? { ...prev, ...updated } : null)
      showToast("Commande mise à jour", "success")
    } else {
      showToast("Erreur lors de la mise à jour", "error")
    }
  }

  const stats = {
    total: orders.length,
    enCours: orders.filter(o => o.status === 'en-cours' || o.status === 'confirme').length,
    terminee: orders.filter(o => o.status === 'terminee').length,
    annulee: orders.filter(o => o.status === 'annulee').length,
    revenue: orders.filter(o => isPaid(o.paymentStatus) && o.status !== 'annulee').reduce((s, o) => s + o.total, 0),
  }

  useEffect(() => {
    if (selectedOrder) {
      if (window.__lenisInstance?.stop) {
        window.__lenisInstance.stop()
      }

      return () => {
        if (window.__lenisInstance?.start) {
          window.__lenisInstance.start()
        }
      }
    }
  }, [selectedOrder])

  return (
    <div>
      <AnimateIn>
        <p className="section-eyebrow mb-2">Admin</p>
        <div className="flex flex-wrap items-end justify-between gap-3 mb-8">
          <h1 className="font-display text-3xl md:text-4xl text-vert">Commandes</h1>
          <button
            onClick={() => fetchOrders(true)}
            className="flex items-center gap-2 text-[12px] text-gris hover:text-vert transition-colors"
            title="Actualiser"
          >
            <RefreshCw size={13} />
            {lastUpdate
              ? `Actualisé à ${lastUpdate.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', second: '2-digit' })} · automatique toutes les 20 s`
              : 'Actualiser'}
          </button>
        </div>
      </AnimateIn>

      {/* Stats */}
      <AnimateIn delay={0.1}>
        <div className="grid grid-cols-3 sm:grid-cols-5 gap-2 md:gap-3 mb-4 md:mb-6">
          {[
            { label: 'Total', valeur: stats.total },
            { label: 'Encours', valeur: stats.enCours },
            { label: 'Terminées', valeur: stats.terminee },
            { label: 'Annulées', valeur: stats.annulee },
            { label: 'Revenu', valeur: `${stats.revenue.toFixed(0)}€` },
          ].map((s) => (
            <div key={s.label} className="bg-white rounded-xl p-3 border border-creme-dark">
              <p className="text-[10px] text-gris uppercase tracking-wider mb-0.5">{s.label}</p>
              <p className="font-display text-lg md:text-xl text-vert">{s.valeur}</p>
            </div>
          ))}
        </div>
      </AnimateIn>

      {/* Filters */}
      <AnimateIn delay={0.15}>
        <div className="flex flex-col sm:flex-row gap-3 mb-6">
          <div className="relative flex-1 sm:max-w-xs">
            <Search size={15} className="absolute left-4 top-1/2 -translate-y-1/2 text-gris" />
            <input
              type="text"
              placeholder="N° commande, client, email..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="input-field pl-10"
            />
          </div>
          <div className="relative">
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="input-field pr-10 appearance-none cursor-pointer"
            >
              <option value="all">Tous les statuts</option>
              <option value="en-cours">En cours</option>
              <option value="terminee">Terminée</option>
              <option value="annulee">Annulée</option>
            </select>
            <ChevronDown size={14} className="absolute right-4 top-1/2 -translate-y-1/2 text-gris pointer-events-none" />
          </div>
          <div className="relative">
            <select
              value={paymentFilter}
              onChange={(e) => setPaymentFilter(e.target.value)}
              className="input-field pr-10 appearance-none cursor-pointer"
            >
              <option value="payee">Payées</option>
              <option value="en-attente">Paiement non finalisé</option>
              <option value="echec">Paiement échoué</option>
              <option value="all">Tous les paiements</option>
            </select>
            <ChevronDown size={14} className="absolute right-4 top-1/2 -translate-y-1/2 text-gris pointer-events-none" />
          </div>
        </div>
      </AnimateIn>

      {/* Orders table */}
      <AnimateIn delay={0.2}>
        <div className="bg-white rounded-2xl border border-creme-dark overflow-hidden">
          {isLoading ? (
            <div className="flex flex-col items-center justify-center py-12 gap-3">
              <Loader2 className="animate-spin text-vert" size={24} />
              <p className="text-gris text-sm">Chargement des commandes...</p>
            </div>
          ) : orders.length === 0 ? (
            <div className="py-12 text-center text-gris text-sm">
              {search ? 'Aucune commande trouvée.' : 'Aucune commande enregistrée.'}
            </div>
          ) : (
            <>
              {/* Desktop header */}
              <div className="hidden md:grid grid-cols-[1.5fr_1.5fr_1fr_80px_90px_100px_60px] px-6 py-2.5 bg-creme border-b border-creme-dark">
                {['Commande', 'Client', 'Date', 'Articles', 'Statut', 'Total', ''].map(h => (
                  <p key={h} className="text-[10px] font-semibold uppercase tracking-wider text-gris">{h}</p>
                ))}
              </div>

              <div className="divide-y divide-creme max-h-[70vh] overflow-y-auto">
                {orders.map((order) => (
                  <div
                    key={order.id}
                    className={`px-6 py-4 hover:bg-creme/40 transition-colors ${newIds.has(order.id) ? 'bg-green-50' : ''}`}
                  >
                    {/* Desktop row */}
                    <div className="hidden md:grid grid-cols-[1.5fr_1.5fr_1fr_80px_90px_100px_60px] items-center gap-4">
                      <div>
                        <p className="font-mono text-[13px] text-vert font-medium">
                          {order.id.slice(0, 8)}...
                          {newIds.has(order.id) && <span className="ml-2 text-[9px] font-sans font-bold uppercase bg-green-600 text-white px-1.5 py-0.5 rounded">Nouveau</span>}
                        </p>
                        <p className="text-[11px] text-gris mt-0.5">{order.user.email}</p>
                      </div>
                      <p className="text-[13px] text-texte truncate">{order.user.name || 'Client'}</p>
                      <div>
                        <p className="text-[12px] text-gris">{new Date(order.createdAt).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</p>
                        {!isPaid(order.paymentStatus) && (
                          <span className={`text-[9px] font-semibold px-1.5 py-0.5 rounded border ${PAYMENT_COLORS[order.paymentStatus] || ''}`}>
                            {PAYMENT_LABELS[order.paymentStatus] || order.paymentStatus}
                          </span>
                        )}
                      </div>
                      <p className="font-display text-[14px] text-vert text-center">{order.items.length}</p>
                      <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border text-center ${STATUS_COLORS[order.status]}`}>
                        {STATUS_LABELS[order.status]}
                      </span>
                      <p className="font-display text-[15px] text-vert text-right font-semibold">{order.total.toFixed(2)}€</p>
                      <button onClick={() => setSelectedOrder(order)} className="p-2 hover:bg-creme rounded-xl transition-colors justify-self-center" title="Voir détails">
                        <Eye size={15} className="text-vert" />
                      </button>
                    </div>

                    {/* Mobile card */}
                    <div className="md:hidden flex items-start justify-between gap-3">
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 mb-1">
                          <span className="font-mono text-[12px] text-vert font-medium">{order.id.slice(0, 8)}</span>
                          <span className={`text-[10px] px-2 py-0.5 rounded-full border ${STATUS_COLORS[order.status]}`}>
                            {STATUS_LABELS[order.status]}
                          </span>
                          {newIds.has(order.id) && <span className="text-[9px] font-bold uppercase bg-green-600 text-white px-1.5 py-0.5 rounded">Nouveau</span>}
                          {!isPaid(order.paymentStatus) && (
                            <span className={`text-[9px] font-semibold px-1.5 py-0.5 rounded border ${PAYMENT_COLORS[order.paymentStatus] || ''}`}>
                              {PAYMENT_LABELS[order.paymentStatus] || order.paymentStatus}
                            </span>
                          )}
                        </div>
                        <p className="text-[12px] text-gris truncate">{order.user.name || order.user.email}</p>
                        <p className="text-[11px] text-gris/60 mt-0.5">{new Date(order.createdAt).toLocaleDateString('fr-FR')}</p>
                      </div>
                      <div className="text-right shrink-0 flex flex-col items-end gap-1">
                        <p className="font-display text-[15px] text-vert font-semibold">{order.total.toFixed(2)}€</p>
                        <button onClick={() => setSelectedOrder(order)} className="text-[11px] text-matcha hover:underline">
                          Voir
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      </AnimateIn>

      {/* Order detail modal */}
      {selectedOrder && (
        <div data-lenis-prevent className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm p-4" onClick={() => setSelectedOrder(null)}>
          <div className="relative w-full max-w-2xl bg-white rounded-3xl shadow-2xl flex flex-col max-h-[90vh]" onClick={e => e.stopPropagation()}>
            {/* Header */}
            <div className="px-6 py-5 border-b border-creme-dark flex items-center justify-between shrink-0 bg-gradient-to-r from-creme to-white rounded-t-3xl">
              <div className="flex items-center gap-4">
                <div className="w-10 h-10 rounded-2xl bg-vert flex items-center justify-center">
                  <ShoppingBag size={18} className="text-white" />
                </div>
                <div>
                  <p className="font-mono text-vert font-semibold leading-none">{selectedOrder.id}</p>
                  <p className="text-xs text-gris mt-0.5">{new Date(selectedOrder.createdAt).toLocaleString('fr-FR')}</p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => downloadCSV(selectedOrder)}
                  className="flex items-center gap-2 px-3 py-2 bg-vert text-white text-xs font-medium rounded-xl hover:bg-vert/90 transition-colors"
                >
                  <Download size={13} />
                  CSV
                </button>
                <button onClick={() => setSelectedOrder(null)} className="w-9 h-9 rounded-xl bg-creme hover:bg-creme-dark flex items-center justify-center text-gris hover:text-vert transition-all">
                  <X size={18} />
                </button>
              </div>
            </div>

            {/* Body */}
            <div className="p-6 overflow-y-auto flex-1 space-y-5">
              {/* Client & address */}
              <div className="bg-creme/30 rounded-2xl p-5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-gris mb-2 flex items-center gap-1.5">
                      <span className="w-4 h-4 rounded bg-matcha text-white flex items-center justify-center text-[9px] font-bold">C</span>
                      Client
                    </p>
                    <p className="text-sm font-medium text-vert">{selectedOrder.user.name || 'Client'}</p>
                    <p className="text-xs text-gris mt-0.5">{selectedOrder.user.email}</p>
                    {selectedOrder.user.phone && <p className="text-xs text-gris">{selectedOrder.user.phone}</p>}
                  </div>
                  {selectedOrder.address && (
                    <div>
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-gris mb-2 flex items-center gap-1.5">
                        <span className="w-4 h-4 rounded bg-matcha text-white flex items-center justify-center text-[9px] font-bold">L</span>
                        Livraison
                      </p>
                      <p className="text-sm font-medium text-vert">{selectedOrder.address.label}</p>
                      <p className="text-xs text-gris">{selectedOrder.address.street}</p>
                      <p className="text-xs text-gris">{selectedOrder.address.city}{selectedOrder.address.zipCode ? `, ${selectedOrder.address.zipCode}` : ''}</p>
                      {selectedOrder.deliverySlot && (
                        <p className="text-xs text-vert font-medium mt-2 flex items-center gap-1.5">
                          <CalendarDays size={12} />
                          {formatSlot(selectedOrder.deliverySlot)}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {/* Items */}
              <div className="bg-creme/30 rounded-2xl p-5">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-gris mb-3 flex items-center gap-1.5">
                  <span className="w-4 h-4 rounded bg-matcha text-white flex items-center justify-center text-[9px] font-bold">A</span>
                  Articles ({selectedOrder.items.length})
                </p>
                <div className="space-y-2">
                  {selectedOrder.items.map(item => (
                    <div key={item.id} className="flex items-center justify-between gap-4 py-2 border-b border-creme/50 last:border-0">
                      <div className="flex-1">
                        <p className="text-sm font-medium text-vert">{item.product.name}</p>
                        <p className="text-xs text-gris">{item.product.category} · {item.quantity} {item.product.unit}</p>
                      </div>
                      <p className="font-display text-sm font-semibold text-vert">{(item.priceAtPurchase * item.quantity).toFixed(2)}€</p>
                    </div>
                  ))}
                </div>
                <div className="flex justify-between items-center mt-4 pt-3 border-t-2 border-vert">
                  <p className="font-semibold text-vert">Total</p>
                  <p className="font-display text-xl font-bold text-vert">{selectedOrder.total.toFixed(2)}€</p>
                </div>
              </div>

              {/* Status controls */}
              <div className="bg-creme/30 rounded-2xl p-5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-gris mb-3 flex items-center gap-1.5">
                      <span className="w-4 h-4 rounded bg-matcha text-white flex items-center justify-center text-[9px] font-bold">S</span>
                      Statut commande
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {(['en-cours', 'terminee', 'annulee'] as const).map(s => (
                        <button
                          key={s}
                          onClick={() => updateOrderStatus(selectedOrder.id, s)}
                          className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium border transition-all ${
                            selectedOrder.status === s
                              ? STATUS_COLORS[s] + ' border-current'
                              : 'border-creme-dark text-gris hover:border-vert hover:text-vert'
                          }`}
                        >
                          {s === 'en-cours' && <Clock size={12} />}
                          {s === 'terminee' && <CheckCircle2 size={12} />}
                          {s === 'annulee' && <XCircle size={12} />}
                          {STATUS_LABELS[s]}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-gris mb-3 flex items-center gap-1.5">
                      <span className="w-4 h-4 rounded bg-matcha text-white flex items-center justify-center text-[9px] font-bold">P</span>
                      Paiement
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {(['en-attente', 'payee'] as const).map(p => (
                        <button
                          key={p}
                          onClick={() => updateOrderStatus(selectedOrder.id, selectedOrder.status, p)}
                          className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium border transition-all ${
                            (selectedOrder.paymentStatus === p || (p === 'payee' && isPaid(selectedOrder.paymentStatus)))
                              ? PAYMENT_COLORS[p] + ' border-current'
                              : 'border-creme-dark text-gris hover:border-vert hover:text-vert'
                          }`}
                        >
                          {PAYMENT_LABELS[p]}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>

              {/* Download */}
              <button
                onClick={() => downloadCSV(selectedOrder)}
                className="w-full flex items-center justify-center gap-2 px-5 py-3 bg-vert text-white rounded-2xl font-medium text-sm hover:bg-vert/90 transition-colors shadow-lg shadow-vert/20"
              >
                <Download size={16} />
                Télécharger le CSV
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}