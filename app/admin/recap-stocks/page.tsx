'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { AnimateIn } from '@/components/layout/AnimateIn'
import { Search, Loader2, Download, RefreshCw, ChevronDown, ArrowUpDown, Pencil } from 'lucide-react'

interface StockRow {
  id: string
  name: string
  category: string
  unit: string
  price: number
  stockQuantity: number
  toPrepare: number
  sold7d: number
  sold30d: number
  stockValue: number
  updatedAt: string
}

/** En dessous (ou égal) de ce seuil, le stock est considéré comme bas. */
const LOW_STOCK = 5
const REFRESH_MS = 60_000

type Etat = 'rupture' | 'bas' | 'ok'
type SortKey = 'name' | 'category' | 'stockQuantity' | 'toPrepare' | 'sold7d' | 'sold30d' | 'stockValue'

function etatOf(r: StockRow): Etat {
  if (r.stockQuantity <= 0) return 'rupture'
  if (r.stockQuantity <= LOW_STOCK) return 'bas'
  return 'ok'
}

const ETATS: Record<Etat, { label: string; className: string }> = {
  rupture: { label: 'Rupture', className: 'bg-red-100 text-red-700 border-red-200' },
  bas: { label: 'Stock bas', className: 'bg-orange-100 text-orange-700 border-orange-200' },
  ok: { label: 'OK', className: 'bg-green-100 text-green-700 border-green-200' },
}

const fmtQty = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/0+$/, ''))

function downloadCSV(rows: StockRow[]) {
  const header = ['Produit', 'Catégorie', 'Unité', 'Stock', 'À préparer', 'Vendu 7 j', 'Vendu 30 j', 'Prix (€)', 'Valeur stock (€)', 'État']
  const lines = rows.map((r) => [
    r.name, r.category, r.unit, fmtQty(r.stockQuantity), fmtQty(r.toPrepare), fmtQty(r.sold7d), fmtQty(r.sold30d),
    r.price.toFixed(2), r.stockValue.toFixed(2), ETATS[etatOf(r)].label,
  ])
  const csv = [header, ...lines].map((l) => l.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(';')).join('\n')
  const blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `recap_stocks_${new Date().toISOString().slice(0, 10)}.csv`
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}

export default function RecapStocksPage() {
  const [rows, setRows] = useState<StockRow[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [lastUpdate, setLastUpdate] = useState<Date | null>(null)
  const [search, setSearch] = useState('')
  const [category, setCategory] = useState('all')
  const [etat, setEtat] = useState<'all' | Etat>('all')
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: 'stockQuantity', dir: 1 })

  const fetchRows = useCallback(async (silent = false) => {
    if (!silent) setIsLoading(true)
    try {
      const res = await fetch('/api/admin/stock-summary', { cache: 'no-store' })
      if (!res.ok) throw new Error()
      setRows(await res.json())
      setLastUpdate(new Date())
      setError(null)
    } catch {
      if (!silent) setError('Impossible de charger les stocks.')
    } finally {
      if (!silent) setIsLoading(false)
    }
  }, [])

  useEffect(() => {
    fetchRows()
    const interval = setInterval(() => {
      if (document.visibilityState === 'visible') fetchRows(true)
    }, REFRESH_MS)
    return () => clearInterval(interval)
  }, [fetchRows])

  const categories = useMemo(() => [...new Set(rows.map((r) => r.category))].sort(), [rows])

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase()
    return rows
      .filter((r) => (category === 'all' || r.category === category))
      .filter((r) => (etat === 'all' || etatOf(r) === etat))
      .filter((r) => !q || r.name.toLowerCase().includes(q))
      .sort((a, b) => {
        const va = a[sort.key]
        const vb = b[sort.key]
        const cmp = typeof va === 'string' ? va.localeCompare(vb as string, 'fr') : (va as number) - (vb as number)
        return cmp * sort.dir || a.name.localeCompare(b.name, 'fr')
      })
  }, [rows, search, category, etat, sort])

  const totals = useMemo(() => ({
    produits: rows.length,
    rupture: rows.filter((r) => etatOf(r) === 'rupture').length,
    bas: rows.filter((r) => etatOf(r) === 'bas').length,
    valeur: rows.reduce((s, r) => s + r.stockValue, 0),
    aPreparer: rows.filter((r) => r.toPrepare > 0).length,
  }), [rows])

  const toggleSort = (key: SortKey) =>
    setSort((s) => (s.key === key ? { key, dir: s.dir === 1 ? -1 : 1 } : { key, dir: key === 'name' || key === 'category' ? 1 : -1 }))

  const Th = ({ k, children, right }: { k: SortKey; children: React.ReactNode; right?: boolean }) => (
    <th className={`px-4 py-2.5 ${right ? 'text-right' : 'text-left'}`}>
      <button
        onClick={() => toggleSort(k)}
        className={`inline-flex items-center gap-1 whitespace-nowrap text-[10px] font-semibold uppercase tracking-wider hover:text-vert ${sort.key === k ? 'text-vert' : 'text-gris'}`}
      >
        {children}
        <ArrowUpDown size={10} />
      </button>
    </th>
  )

  return (
    <div>
      <AnimateIn>
        <p className="section-eyebrow mb-2">Admin</p>
        <div className="flex flex-wrap items-end justify-between gap-3 mb-8">
          <h1 className="font-display text-3xl md:text-4xl text-vert">Récap stocks</h1>
          <button
            onClick={() => fetchRows(true)}
            className="flex items-center gap-2 text-[12px] text-gris hover:text-vert transition-colors"
          >
            <RefreshCw size={13} />
            {lastUpdate ? `Actualisé à ${lastUpdate.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}` : 'Actualiser'}
          </button>
        </div>
      </AnimateIn>

      {/* Indicateurs */}
      <AnimateIn delay={0.1}>
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 md:gap-3 mb-6">
          {[
            { label: 'Produits', valeur: totals.produits, onClick: () => setEtat('all') },
            { label: 'En rupture', valeur: totals.rupture, accent: totals.rupture > 0 ? 'text-red-600' : '', onClick: () => setEtat('rupture') },
            { label: `Stock bas (≤ ${LOW_STOCK})`, valeur: totals.bas, accent: totals.bas > 0 ? 'text-orange-600' : '', onClick: () => setEtat('bas') },
            { label: 'Produits à préparer', valeur: totals.aPreparer, onClick: () => setSort({ key: 'toPrepare', dir: -1 }) },
            { label: 'Valeur du stock', valeur: `${totals.valeur.toFixed(0)}€` },
          ].map((s) => (
            <button
              key={s.label}
              onClick={s.onClick}
              disabled={!s.onClick}
              className="bg-white rounded-xl p-3 border border-creme-dark text-left enabled:hover:border-vert transition-colors"
            >
              <p className="text-[10px] text-gris uppercase tracking-wider mb-0.5">{s.label}</p>
              <p className={`font-display text-lg md:text-xl ${s.accent || 'text-vert'}`}>{s.valeur}</p>
            </button>
          ))}
        </div>
      </AnimateIn>

      {/* Filtres */}
      <AnimateIn delay={0.15}>
        <div className="flex flex-col sm:flex-row gap-3 mb-6">
          <div className="relative flex-1 sm:max-w-xs">
            <Search size={15} className="absolute left-4 top-1/2 -translate-y-1/2 text-gris" />
            <input
              type="text"
              placeholder="Rechercher un produit..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="input-field pl-10"
            />
          </div>
          <div className="relative">
            <select value={category} onChange={(e) => setCategory(e.target.value)} className="input-field pr-10 appearance-none cursor-pointer">
              <option value="all">Toutes les catégories</option>
              {categories.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
            <ChevronDown size={14} className="absolute right-4 top-1/2 -translate-y-1/2 text-gris pointer-events-none" />
          </div>
          <div className="relative">
            <select value={etat} onChange={(e) => setEtat(e.target.value as 'all' | Etat)} className="input-field pr-10 appearance-none cursor-pointer">
              <option value="all">Tous les états</option>
              <option value="rupture">Rupture</option>
              <option value="bas">Stock bas</option>
              <option value="ok">OK</option>
            </select>
            <ChevronDown size={14} className="absolute right-4 top-1/2 -translate-y-1/2 text-gris pointer-events-none" />
          </div>
          <button
            onClick={() => downloadCSV(visible)}
            disabled={visible.length === 0}
            className="sm:ml-auto flex items-center justify-center gap-2 px-4 py-2.5 bg-vert text-white text-[13px] font-medium rounded-xl hover:bg-vert/90 transition-colors disabled:opacity-50"
          >
            <Download size={14} />
            Exporter CSV
          </button>
        </div>
      </AnimateIn>

      {/* Tableau */}
      <AnimateIn delay={0.2}>
        <div className="bg-white rounded-2xl border border-creme-dark overflow-hidden">
          {isLoading ? (
            <div className="flex flex-col items-center justify-center py-12 gap-3">
              <Loader2 className="animate-spin text-vert" size={24} />
              <p className="text-gris text-sm">Chargement des stocks...</p>
            </div>
          ) : error ? (
            <p className="py-12 text-center text-red-600 text-sm">{error}</p>
          ) : visible.length === 0 ? (
            <p className="py-12 text-center text-gris text-sm">Aucun produit.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[820px]">
                <thead className="bg-creme border-b border-creme-dark">
                  <tr>
                    <Th k="name">Produit</Th>
                    <Th k="category">Catégorie</Th>
                    <Th k="stockQuantity" right>Stock</Th>
                    <Th k="toPrepare" right>À préparer</Th>
                    <Th k="sold7d" right>Vendu 7 j</Th>
                    <Th k="sold30d" right>Vendu 30 j</Th>
                    <Th k="stockValue" right>Valeur</Th>
                    <th className="px-4 py-2.5 text-left text-[10px] font-semibold uppercase tracking-wider text-gris">État</th>
                    <th className="px-4 py-2.5" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-creme">
                  {visible.map((r) => {
                    const e = etatOf(r)
                    return (
                      <tr key={r.id} className={`hover:bg-creme/40 transition-colors ${e === 'rupture' ? 'bg-red-50/40' : ''}`}>
                        <td className="px-4 py-3 text-[13px] font-medium text-vert">{r.name}</td>
                        <td className="px-4 py-3 text-[12px] text-gris">{r.category}</td>
                        <td className={`px-4 py-3 text-right font-display text-[15px] font-semibold ${e === 'rupture' ? 'text-red-600' : e === 'bas' ? 'text-orange-600' : 'text-vert'}`}>
                          {fmtQty(r.stockQuantity)} <span className="text-[11px] font-body font-normal text-gris">{r.unit}</span>
                        </td>
                        <td className="px-4 py-3 text-right text-[13px] text-texte">{r.toPrepare > 0 ? <strong>{fmtQty(r.toPrepare)} {r.unit}</strong> : <span className="text-gris/50">—</span>}</td>
                        <td className="px-4 py-3 text-right text-[13px] text-gris">{fmtQty(r.sold7d)}</td>
                        <td className="px-4 py-3 text-right text-[13px] text-gris">{fmtQty(r.sold30d)}</td>
                        <td className="px-4 py-3 text-right text-[13px] text-texte">{r.stockValue.toFixed(2)}€</td>
                        <td className="px-4 py-3">
                          <span className={`whitespace-nowrap text-[10px] font-semibold px-2 py-0.5 rounded-full border ${ETATS[e].className}`}>{ETATS[e].label}</span>
                        </td>
                        <td className="px-4 py-3 text-right">
                          <Link href="/admin/stocks" title="Modifier dans Gestion des stocks" className="inline-flex p-1.5 rounded-lg hover:bg-creme text-gris hover:text-vert">
                            <Pencil size={13} />
                          </Link>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
        <p className="text-[11px] text-gris mt-3">
          « À préparer » = quantités des commandes payées pas encore terminées. « Vendu » = commandes payées non annulées. Le stock est déjà décompté au moment du paiement.
        </p>
      </AnimateIn>
    </div>
  )
}
