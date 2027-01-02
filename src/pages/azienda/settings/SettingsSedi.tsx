import { NuovoInTestata } from "@/components/orders/TestataScheda";
import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useQueryClient, useMutation } from '@tanstack/react-query'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { toast } from 'sonner'
import { Building2, Clock, Mail, MapPin, Pencil, Phone, Plus, Search, Star, Trash2, UserRound, Warehouse, Briefcase, MoreHorizontal, LayoutGrid, List as ListIcon, ArrowRight } from 'lucide-react'

import { supabase } from '@/integrations/supabase/client'
import { useAuth } from '@/contexts/AuthContext'
import { usePermissions } from '@/hooks/usePermissions'
import { useSediList, useSediAnalytics, type SedeAnalyticsData } from '@/hooks/useSediAnalytics'
import { useSedeFilter } from '@/store/sedeFilterStore'
import { formatCurrencyCompact } from '@/lib/formatters'
import { Button } from '@/components/ui/button'
import { useActionPermissions } from '@/contexts/ActionPermissionsContext'
import { assertLocationAcknowledgement } from '@/lib/authorization/locationCommand'
import { Badge } from '@/components/ui/badge'
import { Switch } from '@/components/ui/switch'
import { Input } from '@/components/ui/input'
import { CampoIndirizzo } from '@/components/shared/CampoIndirizzo'
import { riempiCampi } from '@/lib/indirizzi/ricercaIndirizzi'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Card, CardContent } from '@/components/ui/card'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { userErrorMessage } from '@/lib/userErrorMessage'
import { useT } from "@/lib/campo/lingua/LinguaCampo";

// ── Schema Zod ──────────────────────────────────────────────
// Un campo vuoto è «niente». Le coordinate già salvate arrivano al modulo come numeri, non come testi: `.trim()` su un
// numero lanciava un errore e una sede con le coordinate non si poteva più modificare. Il tipo resta quello di prima.
const emptyToUndefined = (value: unknown): unknown => {
  return value == null || (typeof value === 'string' && value.trim() === '') ? undefined : value
}

const creaSedeSchema = (t: (testo: string) => string = (testo) => testo) => z.object({
  nome:      z.string().min(2, t("Nome richiesto (min 2 caratteri)")),
  tipo:      z.enum(['showroom', 'magazzino', 'ufficio', 'altro']),
  indirizzo: z.preprocess(emptyToUndefined, z.string().optional()),
  citta:     z.preprocess(emptyToUndefined, z.string().optional()),
  cap:       z.preprocess(emptyToUndefined, z.string().regex(/^\d{5}$/, t("CAP non valido")).optional()),
  provincia: z.preprocess(emptyToUndefined, z.string().length(2, t("Inserisci 2 lettere")).optional()),
  regione:   z.preprocess(emptyToUndefined, z.string().optional()),
  nazione:   z.preprocess(emptyToUndefined, z.string().optional()),
  telefono:  z.preprocess(emptyToUndefined, z.string().regex(/^[+()0-9\s.-]{6,30}$/, t("Telefono non valido")).optional()),
  email:     z.preprocess(emptyToUndefined, z.string().email(t("Email non valida")).optional()),
  responsabile_sede: z.preprocess(emptyToUndefined, z.string().optional()),
  orari_apertura:    z.preprocess(emptyToUndefined, z.string().optional()),
  note_interne:      z.preprocess(emptyToUndefined, z.string().optional()),
  lat:       z.preprocess(emptyToUndefined, z.coerce.number().min(-90, t("Latitudine non valida")).max(90, t("Latitudine non valida")).optional()),
  lng:       z.preprocess(emptyToUndefined, z.coerce.number().min(-180, t("Longitudine non valida")).max(180, t("Longitudine non valida")).optional()),
  colore:    z.string().regex(/^#[0-9A-Fa-f]{6}$/).default('#1E3A5F'),
})

const sedeSchema = creaSedeSchema()

type SedeFormData = z.infer<typeof sedeSchema>
type Sede = {
  id: string
  nome: string
  tipo: SedeFormData['tipo']
  indirizzo: string | null
  citta: string | null
  cap: string | null
  provincia: string | null
  regione: string | null
  nazione: string | null
  telefono: string | null
  email: string | null
  responsabile_sede: string | null
  orari_apertura: string | null
  note_interne: string | null
  lat: number | null
  lng: number | null
  colore: string | null
  attiva: boolean | null
  principale: boolean | null
}

// v8.6.42 — Rimosso tipo 'cantiere': i cantieri sono entità separate
// (tabella `orders`), il tipo qui era ridondante e confondeva l'UX.
const TIPO_LABELS: Record<string, string> = {
  showroom: 'Showroom',
  magazzino: 'Magazzino',
  ufficio: 'Ufficio',
  altro: 'Altro',
}

// v8.6.41 — Mapping tipo → icona + colore semantico (badge + stat cards).
// Tailwind richiede classi statiche, quindi non si genera dinamicamente.
const TIPO_META: Record<string, { icon: typeof Building2; tone: string; chip: string; iconBg: string }> = {
  showroom:  { icon: Building2, tone: 'text-sky-700',     chip: 'bg-sky-50 text-sky-700 border-sky-200',         iconBg: 'bg-sky-100 text-sky-700' },
  magazzino: { icon: Warehouse, tone: 'text-emerald-700', chip: 'bg-emerald-50 text-emerald-700 border-emerald-200', iconBg: 'bg-emerald-100 text-emerald-700' },
  ufficio:   { icon: Briefcase, tone: 'text-violet-700',  chip: 'bg-violet-50 text-violet-700 border-violet-200',  iconBg: 'bg-violet-100 text-violet-700' },
  altro:     { icon: MoreHorizontal, tone: 'text-slate-700', chip: 'bg-slate-50 text-slate-700 border-slate-200', iconBg: 'bg-slate-100 text-slate-700' },
}
function getTipoMeta(tipo: string) {
  return TIPO_META[tipo] ?? TIPO_META.altro
}

function margineColor(pct: number) {
  if (pct >= 25) return 'text-emerald-600'
  if (pct >= 10) return 'text-orange-600'
  return 'text-red-600'
}

/** Striscia "Attività" della sede: ricavi/margine/lead/preventivi cliccabili →
 *  aprono la Marginalità filtrata su quella sede. Nasconde tutto se la sede
 *  non ha ancora attività (niente numeri finti). */
function SedeAttivitaStrip({ a, onOpen }: { a?: SedeAnalyticsData; onOpen: () => void }) {
  const t = useT();
  if (!a) return null
  const hasActivity = a.ricavi > 0 || a.n_lead > 0 || a.n_preventivi > 0
  if (!hasActivity) return null
  return (
    <button
      type="button"
      onClick={onOpen}
      className="group -mx-1 w-full rounded-md border-t px-1 pt-3 text-left transition-colors hover:bg-muted/40"
      title={t("Apri la marginalità di questa sede")}
    >
      <div className="mb-1 flex items-center gap-1 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
        {t("Attività")}
        <ArrowRight className="h-3 w-3 opacity-0 transition-opacity group-hover:opacity-100" />
      </div>
      <div className="grid grid-cols-4 gap-1">
        <div>
          <div className="text-[10px] text-muted-foreground">{t("Ricavi")}</div>
          <div className="text-xs font-semibold tabular-nums">{a.ricavi > 0 ? formatCurrencyCompact(a.ricavi) : "—"}</div>
        </div>
        <div>
          <div className="text-[10px] text-muted-foreground">{t("Margine")}</div>
          <div className={`text-xs font-semibold ${a.ricavi > 0 ? margineColor(a.margine_pct) : ""}`}>{a.ricavi > 0 ? `${Math.round(a.margine_pct)}%` : "—"}</div>
        </div>
        <div>
          <div className="text-[10px] text-muted-foreground">Lead</div>
          <div className="text-xs font-semibold tabular-nums">{a.n_lead}</div>
        </div>
        <div>
          <div className="truncate text-[10px] text-muted-foreground">{t("Preventivi")}</div>
          <div className="text-xs font-semibold tabular-nums">{a.preventivi_vinti}/{a.n_preventivi}</div>
        </div>
      </div>
    </button>
  )
}

/** Da quante sedi in su hanno senso contatori per tipo, ricerca e filtri. */
const SEDI_PER_FILTRARE = 5

const COLORI_PRESET = [
  '#1E3A5F', '#F97316', '#16A34A', '#0F766E',
  '#DC2626', '#0891B2', '#CA8A04', '#4D7C0F',
]

/**
 * Il motivo di un errore della funzione `gestisci-sede`, in italiano: quello che scrive la funzione (di solito già
 * in italiano: «Sede collegata a preventivi: disattivala invece di eliminarla») oppure, se la risposta non c'è o non
 * si legge (rete, sessione scaduta), una frase tradotta. Prima usciva anche il testo inglese di supabase-js.
 */
async function parseFunctionError(error: unknown, fallback: string) {
  const err = error as { context?: unknown }
  try {
    if (err.context instanceof Response) {
      const body = await err.context.json()
      if (typeof body?.error === 'string' && body.error) return body.error
      if (typeof body?.message === 'string' && body.message) return body.message
    }
  } catch {
    /* il corpo della risposta non si legge: si traduce l'errore */
  }
  return userErrorMessage(error, fallback)
}

// ── Componente principale ───────────────────────────────────
export default function SettingsSedi() {
  const t = useT();
  const { effectiveCompany } = useAuth()
  const permissions = usePermissions()
  const company_id = effectiveCompany?.id
  const qc = useQueryClient()
  const { data: sediLette, isLoading, isError: sediNonLette, refetch: rileggiSedi } = useSediList()
  const sedi = sediLette ?? []
  const legacyEditSedi = permissions.isAdmin || permissions.canEditSettingsOrders
  const { decide } = useActionPermissions()
  const canCreateSedi = decide('trasversale.1.2', legacyEditSedi).allowed
  const canEditSedi = decide('trasversale.1.3', legacyEditSedi).allowed
  const canToggleSedi = decide('trasversale.1.4', legacyEditSedi).allowed
  const canSetPrimary = decide('trasversale.1.5', legacyEditSedi).allowed
  const canDeleteSedi = decide('trasversale.1.6', legacyEditSedi).allowed
  const canManageSedi = canCreateSedi || canEditSedi || canToggleSedi || canSetPrimary || canDeleteSedi

  // Attività reale per sede (ricavi/margine/lead/preventivi) — già calcolata da
  // get-sede-analytics e usata in Cruscotto/Marginalità: la portiamo qui così la
  // pagina di gestione mostra COSA fa ogni sede, non solo l'anagrafica.
  const { data: analyticsRes, isError: erroreAnalytics, isLoading: caricamentoAnalytics } = useSediAnalytics()
  const analyticsBySede = useMemo(() => {
    const m = new Map<string, SedeAnalyticsData>()
    for (const s of analyticsRes?.sedi ?? []) m.set(s.sede_id, s)
    return m
  }, [analyticsRes])

  const navigate = useNavigate()
  const setSediSelezionate = useSedeFilter((s) => s.setSediSelezionate)
  // Click sulle metriche → apri la Marginalità già filtrata su questa sede.
  const openMarginalitaSede = (sedeId: string) => {
    setSediSelezionate([sedeId])
    navigate(`/azienda/ordini?tab=marginalita&sede=${sedeId}`)
  }

  const [dialogOpen, setDialogOpen] = useState(false)
  const [editSede, setEditSede] = useState<Sede | null>(null)
  const [deleteId, setDeleteId] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [tipoFilter, setTipoFilter] = useState<'all' | SedeFormData['tipo']>('all')
  const [statoFilter, setStatoFilter] = useState<'all' | 'attive' | 'disattive'>('all')
  // v8.6.41 — toggle vista (grid card vs list)
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid')

  const filteredSedi = useMemo(() => {
    const term = search.trim().toLowerCase()
    return (sedi as Sede[]).filter((sede) => {
      const matchesSearch = !term || [
        sede.nome,
        sede.citta,
        sede.provincia,
        sede.regione,
        sede.nazione,
        sede.indirizzo,
        sede.telefono,
        sede.email,
        sede.responsabile_sede,
      ].some((value) => value?.toLowerCase().includes(term))
      const matchesTipo = tipoFilter === 'all' || sede.tipo === tipoFilter
      const matchesStato =
        statoFilter === 'all' ||
        (statoFilter === 'attive' && sede.attiva) ||
        (statoFilter === 'disattive' && !sede.attiva)
      return matchesSearch && matchesTipo && matchesStato
    })
  }, [search, sedi, statoFilter, tipoFilter])

  const activeCount = (sedi as Sede[]).filter((sede) => sede.attiva).length

  // v8.6.41 — Conteggio per tipo (stats card + filtri rapidi)
  const countByTipo = useMemo(() => {
    const map: Record<string, number> = {}
    for (const s of sedi as Sede[]) {
      map[s.tipo] = (map[s.tipo] ?? 0) + 1
    }
    return map
  }, [sedi])

  const sedeSchemaTradotto = useMemo(() => creaSedeSchema(t), [t])
  const form = useForm<z.input<typeof sedeSchema>, unknown, SedeFormData>({
    resolver: zodResolver(sedeSchemaTradotto),
    defaultValues: { nome: '', tipo: 'showroom', colore: '#1E3A5F', nazione: 'Italia' },
  })

  const invalidate = () => qc.invalidateQueries({ queryKey: ['sedi-list'] })

  // ── Mutations ─────────────────────────────────────────────
  const saveMutation = useMutation({
    mutationFn: async (values: SedeFormData) => {
      if (!company_id) throw new Error(t("Azienda non disponibile"))
      const action = editSede ? 'aggiorna' : 'crea'
      const { data, error } = await supabase.functions.invoke('gestisci-sede', {
        body: { action, company_id, sede_id: editSede?.id, ...values },
      })
      if (error) {
        // Edge function non-2xx: estraiamo il body JSON dalla response
        const message = await parseFunctionError(error, t("Errore nel salvataggio"))
        const msg = message === 'LIMITE_PIANO'
          ? 'LIMITE_PIANO'
          : message
        throw new Error(msg)
      }
      if (data?.error) throw new Error(data.error === 'LIMITE_PIANO' ? 'LIMITE_PIANO' : (data.message ?? data.error))
      assertLocationAcknowledgement(data,true)
      return data
    },
    onSuccess: () => {
      toast.success(editSede ? t("Sede aggiornata") : t("Sede creata"))
      setDialogOpen(false)
      form.reset()
      setEditSede(null)
      invalidate()
    },
    onError: (err: Error) => {
      if (err.message === 'LIMITE_PIANO') {
        toast.error(t("Limite piano raggiunto. Passa a Pro per aggiungere più sedi."))
      } else {
        toast.error(err.message)
      }
    },
  })

  const toggleMutation = useMutation({
    mutationFn: async ({ id, attiva }: { id: string; attiva: boolean }) => {
      if (!company_id) throw new Error(t("Azienda non disponibile"))
      const { data,error } = await supabase.functions.invoke('gestisci-sede', {
        body: { action: 'aggiorna', company_id, sede_id: id, attiva },
      })
      if (error) {
        throw new Error(await parseFunctionError(error, t("Errore nell'aggiornamento")))
      }
      assertLocationAcknowledgement(data,true)
    },
    onSuccess: () => { invalidate() },
    onError: (err: Error) => toast.error(err.message),
  })

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      if (!company_id) throw new Error(t("Azienda non disponibile"))
      const { data,error } = await supabase.functions.invoke('gestisci-sede', {
        body: { action: 'elimina', company_id, sede_id: id },
      })
      if (error) {
        throw new Error(await parseFunctionError(error, t("Errore nell'eliminazione")))
      }
      assertLocationAcknowledgement(data,false)
    },
    onSuccess: () => {
      toast.success(t("Sede eliminata"))
      setDeleteId(null)
      invalidate()
    },
    onError: (err: Error) => toast.error(err.message),
  })

  const setPrincipaleMutation = useMutation({
    mutationFn: async (id: string) => {
      if (!company_id) throw new Error(t("Azienda non disponibile"))
      const { data,error } = await supabase.functions.invoke('gestisci-sede', {
        body: { action: 'aggiorna', company_id, sede_id: id, principale: true },
      })
      if (error) {
        throw new Error(await parseFunctionError(error, t("Errore")))
      }
      assertLocationAcknowledgement(data,true)
    },
    onSuccess: () => { toast.success(t("Sede principale aggiornata")); invalidate() },
    onError: (err: Error) => toast.error(err.message),
  })

  // ── Dialog ────────────────────────────────────────────────
  function openCreate() {
    if (!canCreateSedi) {
      toast.error(t("Non hai il permesso di modificare le sedi."))
      return
    }
    setEditSede(null)
    form.reset({ nome: '', tipo: 'showroom', colore: '#1E3A5F', nazione: 'Italia' })
    setDialogOpen(true)
  }

  function openEdit(sede: Sede) {
    if (!canEditSedi) {
      toast.error(t("Non hai il permesso di modificare le sedi."))
      return
    }
    setEditSede(sede)
    form.reset({
      nome:      sede.nome,
      tipo:      sede.tipo,
      indirizzo: sede.indirizzo ?? '',
      citta:     sede.citta ?? '',
      cap:       sede.cap ?? '',
      provincia: sede.provincia ?? '',
      regione:   sede.regione ?? '',
      nazione:   sede.nazione ?? 'Italia',
      telefono:  sede.telefono ?? '',
      email:     sede.email ?? '',
      responsabile_sede: sede.responsabile_sede ?? '',
      orari_apertura:    sede.orari_apertura ?? '',
      note_interne:      sede.note_interne ?? '',
      lat:       sede.lat ?? undefined,
      lng:       sede.lng ?? undefined,
      colore:    sede.colore ?? '#1E3A5F',
    })
    setDialogOpen(true)
  }

  return (
    <div className="space-y-3">
      {/* Niente titolo qui: il titolo della pagina (un solo h1) lo mette il layout delle impostazioni. */}
      {!canManageSedi && (
        <Alert>
          <AlertDescription>
            {t("Stai consultando le sedi: puoi vederle ma non modificarle. Per cambiarle chiedi a un amministratore.")}
          </AlertDescription>
        </Alert>
      )}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <p className="min-w-0 text-sm text-muted-foreground">
          {t("Showroom, magazzini e uffici dell'azienda. Servono a dividere lead, preventivi e costi per sede e a scegliere il luogo di timbratura. Il controllo GPS delle timbrature si imposta in")}{" "}
          <Link to="/azienda/personale?tab=sedi" className="font-medium underline">{t("Personale → Sedi")}</Link>.
        </p>
        <NuovoInTestata sempre dati={{ etichetta: t("Nuova sede"), onClick: openCreate, disabled: !canCreateSedi }}>
          <Button data-guida-sede="" onClick={openCreate} size="sm" className="shrink-0" disabled={!canCreateSedi}>
            <Plus className="h-4 w-4 mr-1.5" />
            {t("Nuova sede")}
          </Button>
        </NuovoInTestata>
      </div>

      {/* Contatori per tipo, ricerca e filtri servono da cinque sedi in su: un'azienda ne ha in media una (09/10/2026). */}
      {sedi.length >= SEDI_PER_FILTRARE && (
        <div className="grid gap-3 grid-cols-2 sm:grid-cols-3 md:grid-cols-6">
          <button
            type="button"
            onClick={() => setTipoFilter('all')}
            className={`rounded-lg border p-3 text-left transition-colors hover:bg-muted/40 ${tipoFilter === 'all' ? 'ring-2 ring-primary border-primary' : 'border-border'}`}
          >
            <div className="flex items-center gap-2 mb-1">
              <div className="h-7 w-7 rounded-md bg-primary/10 text-primary flex items-center justify-center">
                <MapPin className="h-3.5 w-3.5" />
              </div>
              <span className="text-[11px] uppercase tracking-wide text-muted-foreground font-medium">{t("Tutte")}</span>
            </div>
            <div className="text-lg font-bold leading-none">{sedi.length}</div>
            <div className="text-[11px] text-muted-foreground mt-0.5">{t("{activeCount} attive", { activeCount: String(activeCount ?? "") })}</div>
          </button>
          {Object.entries(TIPO_LABELS).map(([key, label]) => {
            const meta = getTipoMeta(key)
            const count = countByTipo[key] ?? 0
            const Icon = meta.icon
            const isSelected = tipoFilter === key
            return (
              <button
                key={key}
                type="button"
                onClick={() => setTipoFilter(isSelected ? 'all' : key as typeof tipoFilter)}
                className={`rounded-lg border p-3 text-left transition-colors hover:bg-muted/40 ${isSelected ? 'ring-2 ring-primary border-primary' : 'border-border'} ${count === 0 ? 'opacity-60' : ''}`}
              >
                <div className="flex items-center gap-2 mb-1">
                  <div className={`h-7 w-7 rounded-md flex items-center justify-center ${meta.iconBg}`}>
                    <Icon className="h-3.5 w-3.5" />
                  </div>
                  <span className="text-[11px] uppercase tracking-wide text-muted-foreground font-medium truncate">{t(label)}</span>
                </div>
                <div className="text-lg font-bold leading-none">{count}</div>
              </button>
            )
          })}
        </div>
      )}

      {/* Filtri + view mode */}
      {sedi.length >= SEDI_PER_FILTRARE && (
        <div className="flex flex-col gap-2 md:flex-row md:items-center">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder={t("Cerca per nome, città, responsabile, telefono o email...")}
              aria-label={t("Cerca una sede")}
              className="pl-9"
            />
          </div>
          <Select value={statoFilter} onValueChange={(value) => setStatoFilter(value as typeof statoFilter)}>
            <SelectTrigger className="md:w-44">
              <SelectValue placeholder={t("Stato")} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t("Tutti gli stati")}</SelectItem>
              <SelectItem value="attive">{t("Solo attive")}</SelectItem>
              <SelectItem value="disattive">{t("Solo non attive")}</SelectItem>
            </SelectContent>
          </Select>
          {/* View mode toggle */}
          <div className="hidden md:inline-flex rounded-md border bg-background p-0.5">
            <Button
              type="button"
              variant={viewMode === 'grid' ? 'secondary' : 'ghost'}
              size="sm"
              className="h-8 px-2.5"
              onClick={() => setViewMode('grid')}
              aria-label={t("Vista griglia")}
              aria-pressed={viewMode === 'grid'}
            >
              <LayoutGrid className="h-4 w-4" />
            </Button>
            <Button
              type="button"
              variant={viewMode === 'list' ? 'secondary' : 'ghost'}
              size="sm"
              className="h-8 px-2.5"
              onClick={() => setViewMode('list')}
              aria-label={t("Vista lista")}
              aria-pressed={viewMode === 'list'}
            >
              <ListIcon className="h-4 w-4" />
            </Button>
          </div>
        </div>
      )}

      {/* Lista sedi */}
      {isLoading ? (
        <div className="space-y-3">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-20 animate-pulse bg-muted rounded-lg" />
          ))}
        </div>
      ) : sediNonLette && !sediLette ? (
        <Alert variant="destructive">
          <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
            {t("Non riesco a caricare le sedi")}
            <Button variant="outline" size="sm" onClick={() => void rileggiSedi()}>{t("Riprova")}</Button>
          </AlertDescription>
        </Alert>
      ) : sedi.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-10 gap-4 text-center">
            <MapPin className="h-10 w-10 text-muted-foreground/40" />
            <div>
              <p className="text-base font-semibold">{t("Nessuna sede configurata")}</p>
              <p className="text-xs text-muted-foreground mt-1 max-w-md">
                {t("Aggiungi le sedi della tua azienda per vedere lead, preventivi e costi divisi per sede. Scegli il tipo per iniziare con i campi giusti precompilati.")}
              </p>
            </div>
            {/* v8.6.41 — Quick-add chips per tipo: precompila il dialog */}
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 w-full max-w-xl">
              {Object.entries(TIPO_LABELS).map(([key, label]) => {
                const meta = getTipoMeta(key)
                const Icon = meta.icon
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => {
                      if (!canCreateSedi) {
                        toast.error(t("Non hai il permesso di modificare le sedi."))
                        return
                      }
                      setEditSede(null)
                      form.reset({ nome: '', tipo: key as SedeFormData['tipo'], colore: '#1E3A5F', nazione: 'Italia' })
                      setDialogOpen(true)
                    }}
                    disabled={!canCreateSedi}
                    className="flex flex-col items-center gap-1.5 rounded-lg border p-3 hover:bg-muted/40 transition-colors disabled:opacity-50"
                  >
                    <div className={`h-8 w-8 rounded-md flex items-center justify-center ${meta.iconBg}`}>
                      <Icon className="h-4 w-4" />
                    </div>
                    <span className="text-xs font-medium">{t(label)}</span>
                  </button>
                )
              })}
            </div>
          </CardContent>
        </Card>
      ) : filteredSedi.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-10 gap-2 text-center">
            <Search className="h-9 w-9 text-muted-foreground/40" />
            <p className="text-sm font-medium text-muted-foreground">{t("Nessuna sede trovata")}</p>
            <p className="text-xs text-muted-foreground">{t("Modifica ricerca o filtri per visualizzare altre sedi.")}</p>
          </CardContent>
        </Card>
      ) : (
        <div className={viewMode === 'grid' ? 'grid gap-3 sm:grid-cols-2 lg:grid-cols-3' : 'space-y-3'}>
          {filteredSedi.map((sede) => {
            const meta = getTipoMeta(sede.tipo)
            const TipoIcon = meta.icon
            const indirizzo = [sede.indirizzo, sede.cap, sede.citta, sede.provincia, sede.regione].filter(Boolean).join(', ')

            // Card grid: layout verticale con accent colore tipo in alto
            if (viewMode === 'grid') {
              return (
                <Card
                  key={sede.id}
                  className={`relative overflow-hidden transition-opacity ${!sede.attiva ? 'opacity-60' : ''}`}
                >
                  {/* Accent bar colore tipo */}
                  <div
                    className="absolute top-0 left-0 right-0 h-1"
                    style={{ backgroundColor: sede.colore ?? '#1E3A5F' }}
                  />
                  <CardContent className="pt-5 pb-4 space-y-3">
                    {/* Header: tipo + nome + badges */}
                    <div className="flex items-start justify-between gap-2 min-w-0">
                      <div className="flex items-start gap-2.5 min-w-0">
                        <div className={`h-9 w-9 rounded-lg flex items-center justify-center shrink-0 ${meta.iconBg}`}>
                          <TipoIcon className="h-4 w-4" />
                        </div>
                        <div className="min-w-0">
                          <div className="font-semibold leading-tight truncate">{sede.nome}</div>
                          <div className="text-[11px] text-muted-foreground uppercase tracking-wide mt-0.5">
                            {t(TIPO_LABELS[sede.tipo] ?? sede.tipo)}
                          </div>
                        </div>
                      </div>
                      <div className="flex flex-col items-end gap-1 shrink-0">
                        {sede.principale && (
                          <Badge className="bg-orange-100 text-orange-700 text-[10px] hover:bg-orange-100 gap-1 h-5">
                            <Star className="h-2.5 w-2.5" /> {t("Principale")}
                          </Badge>
                        )}
                        {!sede.attiva && (
                          <Badge variant="secondary" className="text-[10px] h-5">{t("Non attiva")}</Badge>
                        )}
                      </div>
                    </div>

                    {/* Info contatti */}
                    {(indirizzo || sede.responsabile_sede || sede.telefono || sede.email || sede.orari_apertura) && (
                      <div className="space-y-1.5 text-xs text-muted-foreground border-t pt-3">
                        {indirizzo && (
                          <div className="flex items-start gap-1.5">
                            <MapPin className="h-3 w-3 mt-0.5 shrink-0" />
                            <span className="line-clamp-2">{indirizzo}</span>
                          </div>
                        )}
                        {sede.responsabile_sede && (
                          <div className="flex items-center gap-1.5">
                            <UserRound className="h-3 w-3 shrink-0" />
                            <span className="truncate">{sede.responsabile_sede}</span>
                          </div>
                        )}
                        {sede.telefono && (
                          <div className="flex items-center gap-1.5">
                            <Phone className="h-3 w-3 shrink-0" />
                            <a href={`tel:${sede.telefono}`} className="truncate hover:text-foreground">{sede.telefono}</a>
                          </div>
                        )}
                        {sede.email && (
                          <div className="flex items-center gap-1.5">
                            <Mail className="h-3 w-3 shrink-0" />
                            <a href={`mailto:${sede.email}`} className="truncate hover:text-foreground">{sede.email}</a>
                          </div>
                        )}
                        {sede.orari_apertura && (
                          <div className="flex items-center gap-1.5">
                            <Clock className="h-3 w-3 shrink-0" />
                            <span className="truncate">{sede.orari_apertura}</span>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Attività reale della sede (commesse/marketing) → click apre la marginalità filtrata */}
                    <SedeAttivitaStrip a={analyticsBySede.get(sede.id)} onOpen={() => openMarginalitaSede(sede.id)} />

                    {/* Azioni */}
                    <div className="flex items-center justify-between pt-2 border-t -mx-2 px-2">
                      <div className="flex items-center gap-1.5">
                        <Switch
                          checked={Boolean(sede.attiva)}
                          aria-label={t("Sede {nome} attiva", { nome: String(sede.nome ?? "") })}
                          onCheckedChange={(v) => toggleMutation.mutate({ id: sede.id, attiva: v })}
                          disabled={!canToggleSedi || toggleMutation.isPending}
                        />
                        <span className="text-[11px] text-muted-foreground">
                          {sede.attiva ? t("Attiva") : t("Non attiva")}
                        </span>
                      </div>
                      <div className="flex items-center gap-0.5">
                        {!sede.principale && sede.attiva && (
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-7 px-2 text-[11px] text-orange-600 hover:text-orange-700 hover:bg-orange-50"
                            aria-label={t("Imposta {nome} come sede principale", { nome: String(sede.nome ?? "") })}
                            onClick={() => setPrincipaleMutation.mutate(sede.id)}
                            disabled={!canSetPrimary || setPrincipaleMutation.isPending}
                          >
                            <Star className="h-3 w-3 mr-1" />
                            {t("Rendi principale")}
                          </Button>
                        )}
                        <Button
                          variant="ghost"
                          size="icon" aria-label={t("Modifica sede {nome}", { nome: String(sede.nome ?? "") })}
                          className="h-7 w-7"
                          onClick={() => openEdit(sede)}
                          disabled={!canEditSedi}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon" aria-label={t("Elimina sede {nome}", { nome: String(sede.nome ?? "") })}
                          className="h-7 w-7 text-destructive hover:text-destructive hover:bg-destructive/10"
                          onClick={() => setDeleteId(sede.id)}
                          disabled={!canDeleteSedi}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              )
            }

            // List view (vecchio layout compatto in orizzontale)
            return (
              <Card key={sede.id} className={`transition-opacity ${!sede.attiva ? 'opacity-60' : ''}`}>
                <CardContent className="flex flex-col gap-4 py-4 lg:flex-row lg:items-center">
                  <div className="flex items-start gap-3 flex-1 min-w-0">
                    <div className={`h-9 w-9 rounded-lg flex items-center justify-center shrink-0 ${meta.iconBg}`}>
                      <TipoIcon className="h-4 w-4" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-semibold truncate">{sede.nome}</span>
                        <Badge variant="outline" className={`text-xs ${meta.chip}`}>
                          {t(TIPO_LABELS[sede.tipo] ?? sede.tipo)}
                        </Badge>
                        {sede.principale && (
                          <Badge className="bg-orange-100 text-orange-700 text-xs hover:bg-orange-100 gap-1">
                            <Star className="h-3 w-3" /> {t("Principale")}
                          </Badge>
                        )}
                        {!sede.attiva && (
                          <Badge variant="secondary" className="text-xs">{t("Non attiva")}</Badge>
                        )}
                      </div>
                      {indirizzo && (
                        <p className="text-xs text-muted-foreground mt-1">
                          <MapPin className="inline h-3 w-3 mr-1" />
                          {indirizzo}
                        </p>
                      )}
                      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                        {sede.responsabile_sede && (
                          <span className="inline-flex items-center gap-1">
                            <UserRound className="h-3 w-3" /> {sede.responsabile_sede}
                          </span>
                        )}
                        {sede.telefono && (
                          <span className="inline-flex items-center gap-1">
                            <Phone className="h-3 w-3" /> {sede.telefono}
                          </span>
                        )}
                        {sede.email && (
                          <span className="inline-flex items-center gap-1">
                            <Mail className="h-3 w-3" /> {sede.email}
                          </span>
                        )}
                        {sede.orari_apertura && (
                          <span className="inline-flex items-center gap-1">
                            <Clock className="h-3 w-3" /> {sede.orari_apertura}
                          </span>
                        )}
                      </div>
                      {(() => {
                        const a = analyticsBySede.get(sede.id)
                        if (!a || (a.ricavi <= 0 && a.n_lead <= 0 && a.n_preventivi <= 0)) return null
                        return (
                          <button
                            type="button"
                            onClick={() => openMarginalitaSede(sede.id)}
                            className="group mt-2 inline-flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md px-1 py-0.5 text-xs transition-colors hover:bg-muted/50"
                            title={t("Apri la marginalità di questa sede")}
                          >
                            <span className="text-muted-foreground">{t("Ricavi")} <b className="text-foreground tabular-nums">{a.ricavi > 0 ? formatCurrencyCompact(a.ricavi) : "—"}</b></span>
                            <span className="text-muted-foreground">{t("Margine")} <b className={`tabular-nums ${a.ricavi > 0 ? margineColor(a.margine_pct) : ""}`}>{a.ricavi > 0 ? `${Math.round(a.margine_pct)}%` : "—"}</b></span>
                            <span className="text-muted-foreground">Lead <b className="text-foreground tabular-nums">{a.n_lead}</b></span>
                            <span className="text-muted-foreground">{t("Preventivi")} <b className="text-foreground tabular-nums">{a.preventivi_vinti}/{a.n_preventivi}</b></span>
                            <ArrowRight className="h-3 w-3 opacity-0 transition-opacity group-hover:opacity-100" />
                          </button>
                        )
                      })()}
                      {sede.note_interne && (
                        <p className="mt-2 line-clamp-2 text-xs text-muted-foreground">{sede.note_interne}</p>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 flex-shrink-0 justify-end">
                    {!sede.principale && sede.attiva && (
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-7 text-xs text-orange-600 hover:text-orange-700 hover:bg-orange-50"
                        aria-label={t("Imposta {nome} come sede principale", { nome: String(sede.nome ?? "") })}
                        onClick={() => setPrincipaleMutation.mutate(sede.id)}
                        disabled={!canSetPrimary || setPrincipaleMutation.isPending}
                      >
                        <Star className="h-3 w-3 mr-1" />
                        {t("Rendi principale")}
                      </Button>
                    )}
                    <Switch
                      checked={Boolean(sede.attiva)}
                      aria-label={t("Sede {nome} attiva", { nome: String(sede.nome ?? "") })}
                      onCheckedChange={(v) => toggleMutation.mutate({ id: sede.id, attiva: v })}
                      disabled={!canToggleSedi || toggleMutation.isPending}
                    />
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-8 w-8"
                      aria-label={t("Modifica sede {nome}", { nome: String(sede.nome ?? "") })}
                      onClick={() => openEdit(sede)}
                      disabled={!canEditSedi}
                    >
                      <Pencil className="h-4 w-4" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-8 w-8 text-destructive hover:text-destructive hover:bg-destructive/10"
                      aria-label={t("Elimina sede {nome}", { nome: String(sede.nome ?? "") })}
                      onClick={() => setDeleteId(sede.id)}
                      disabled={!canDeleteSedi}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                </CardContent>
              </Card>
            )
          })}
        </div>
      )}

      {/* Dialog crea/modifica */}
      <Dialog open={dialogOpen} onOpenChange={(o) => { if (!o) { setDialogOpen(false); setEditSede(null) } }}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editSede ? t("Modifica Sede") : t("Nuova Sede")}</DialogTitle>
          </DialogHeader>

          <form onSubmit={form.handleSubmit((v) => saveMutation.mutate(v))} className="space-y-4">
            {/* Nome */}
            <div className="space-y-1.5">
              <Label htmlFor="sede-nome">{t("Nome sede *")}</Label>
              <Input id="sede-nome" placeholder={t("es. Showroom Milano Nord")} {...form.register('nome')} />
              {form.formState.errors.nome && (
                <p className="text-xs text-destructive">{form.formState.errors.nome.message}</p>
              )}
            </div>

            {/* Tipo */}
            <div className="space-y-1.5">
              <Label htmlFor="sede-tipo">{t("Tipo *")}</Label>
              <Select
                value={form.watch('tipo')}
                onValueChange={(v) => form.setValue('tipo', v as SedeFormData['tipo'])}
              >
                <SelectTrigger id="sede-tipo">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {Object.entries(TIPO_LABELS).map(([k, v]) => (
                    <SelectItem key={k} value={k}>{t(v)}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {/* Indirizzo */}
            <div className="space-y-1.5">
              <Label htmlFor="sede-indirizzo">{t("Indirizzo")}</Label>
              <CampoIndirizzo
                id="sede-indirizzo"
                placeholder={t("Via Roma 1")}
                value={typeof form.watch('indirizzo') === 'string' ? String(form.watch('indirizzo')) : ''}
                onChange={(v) => form.setValue('indirizzo', v, { shouldDirty: true })}
                onScegli={(a) => riempiCampi(a, (campo, valore) =>
                  form.setValue(({ via: 'indirizzo', citta: 'citta', cap: 'cap', provincia: 'provincia' } as const)[campo], valore, { shouldDirty: true, shouldValidate: campo !== 'via' }))}
              />
            </div>

            {/* Città + CAP + Provincia */}
            <div className="grid grid-cols-3 gap-2">
              <div className="col-span-3 sm:col-span-1 space-y-1.5">
                <Label htmlFor="sede-citta">{t("Città")}</Label>
                <Input id="sede-citta" placeholder={t("Milano")} {...form.register('citta')} />
              </div>
              <div className="col-span-3 sm:col-span-1 space-y-1.5">
                <Label htmlFor="sede-cap">CAP</Label>
                <Input id="sede-cap" placeholder="20100" maxLength={5} {...form.register('cap')} />
                {form.formState.errors.cap && (
                  <p className="text-xs text-destructive">{form.formState.errors.cap.message}</p>
                )}
              </div>
              <div className="col-span-3 sm:col-span-1 space-y-1.5">
                <Label htmlFor="sede-provincia">{t("Provincia")}</Label>
                <Input id="sede-provincia" placeholder="MI" maxLength={2} {...form.register('provincia')} />
                {form.formState.errors.provincia && (
                  <p className="text-xs text-destructive">{form.formState.errors.provincia.message}</p>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div className="space-y-1.5">
                <Label htmlFor="sede-regione">{t("Regione")}</Label>
                <Input id="sede-regione" placeholder={t("Lombardia")} {...form.register('regione')} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="sede-nazione">{t("Nazione")}</Label>
                <Input id="sede-nazione" placeholder={t("Italia")} {...form.register('nazione')} />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div className="space-y-1.5">
                <Label htmlFor="sede-telefono">{t("Telefono sede")}</Label>
                <Input id="sede-telefono" placeholder="+39 02 123456" {...form.register('telefono')} />
                {form.formState.errors.telefono && (
                  <p className="text-xs text-destructive">{form.formState.errors.telefono.message}</p>
                )}
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="sede-email">{t("Email sede")}</Label>
                <Input id="sede-email" placeholder="sede@azienda.it" {...form.register('email')} />
                {form.formState.errors.email && (
                  <p className="text-xs text-destructive">{form.formState.errors.email.message}</p>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div className="space-y-1.5">
                <Label htmlFor="sede-responsabile">{t("Responsabile sede")}</Label>
                <Input id="sede-responsabile" placeholder={t("Nome referente")} {...form.register('responsabile_sede')} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="sede-orari">{t("Orari apertura")}</Label>
                <Input id="sede-orari" placeholder={t("Lun-Ven 09:00-18:00")} {...form.register('orari_apertura')} />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="sede-note">{t("Note interne")}</Label>
              <Textarea
                id="sede-note"
                placeholder={t("Informazioni operative, riferimenti interni, note per appuntamenti o logistica...")}
                {...form.register('note_interne')}
              />
            </div>

            {/* Colore */}
            <div className="space-y-1.5">
              <Label id="sede-colore-etichetta">{t("Colore della sede")}</Label>
              <div className="flex items-center gap-2 flex-wrap" role="group" aria-labelledby="sede-colore-etichetta">
                {COLORI_PRESET.map((c) => (
                  <button
                    key={c}
                    type="button"
                    aria-label={t("Colore {nome}", { nome: String(c ?? "") })}
                    aria-pressed={form.watch('colore') === c}
                    className={`w-7 h-7 rounded-full border-2 transition-transform hover:scale-110 ${
                      form.watch('colore') === c ? 'border-gray-900 scale-110' : 'border-transparent'
                    }`}
                    style={{ backgroundColor: c }}
                    onClick={() => form.setValue('colore', c)}
                  />
                ))}
                <input
                  type="color"
                  value={form.watch('colore')}
                  onChange={(e) => form.setValue('colore', e.target.value)}
                  className="w-7 h-7 rounded cursor-pointer border"
                  title={t("Scegli un altro colore")}
                  aria-label={t("Scegli un altro colore")}
                />
              </div>
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setDialogOpen(false)}>
                {t("Annulla")}
              </Button>
              <Button
                type="submit"
                className=""
                disabled={saveMutation.isPending || (editSede ? !canEditSedi : !canCreateSedi)}
              >
                {saveMutation.isPending ? t("Salvataggio…") : editSede ? t("Salva modifiche") : t("Crea sede")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Confirm elimina */}
      <AlertDialog open={!!deleteId} onOpenChange={(o) => { if (!o) setDeleteId(null) }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("Eliminare questa sede?")}</AlertDialogTitle>
            <AlertDialogDescription>
              {(() => {
                const a = deleteId ? analyticsBySede.get(deleteId) : undefined
                // Il riepilogo non è una verifica completa dei collegamenti della sede.
                if (a && !erroreAnalytics && !caricamentoAnalytics &&
                    Number.isFinite(a.ricavi) && Number.isFinite(a.n_preventivi) &&
                    (a.ricavi > 0 || a.n_preventivi > 0)) {
                  return (
                    <>
                      {t("Questa sede risulta")} <b>{t("collegata ad attività")}</b> ({a.n_preventivi} {t("preventivi ·")} {formatCurrencyCompact(a.ricavi)} {t("di ricavi). Se è agganciata a preventivi o commesse l'eliminazione verrà")} <b>{t("bloccata")}</b>{t(": in quel caso")} <b>{t("disattivala")}</b> {t("invece di eliminarla, così lo storico resta intatto.")}
                    </>
                  )
                }
                return <>{t("L’eliminazione è definitiva. Verifica prima i collegamenti della sede. Per conservare lo storico, disattivala.")}</>
              })()}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("Annulla")}</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive hover:bg-destructive/90"
              onClick={() => deleteId && deleteMutation.mutate(deleteId)}
              disabled={!canDeleteSedi || deleteMutation.isPending}
            >
              {t("Elimina")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
