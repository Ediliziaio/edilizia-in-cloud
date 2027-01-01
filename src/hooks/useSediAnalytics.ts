import { useQuery } from '@tanstack/react-query'
import { supabase } from '@/integrations/supabase/client'
import { useAuth } from '@/contexts/AuthContext'
import { useActionPermissions } from '@/contexts/ActionPermissionsContext'
import { leggiEconomiaAzienda } from '@/lib/economiaCommesse'
import { margineRealeSedi, type CommessaPerSede } from '@/lib/marginalita/fasceMargine'
import { leggiTutteLeRighe } from '@/lib/impostazioni/usoTag'

export interface SedeAnalyticsData {
  sede_id:           string
  nome:              string
  tipo:              string
  colore:            string
  citta?:            string
  ricavi:            number
  costi:             number
  margine:           number
  margine_pct:       number
  n_lead:            number
  n_preventivi:      number
  preventivi_vinti:  number
  spesa_ads:         number
  cpl:               number
  incidenza_ricavi:  number   // % sul totale azienda
  incidenza_margine: number   // % sul totale azienda
  incidenza_lead:    number   // % sul totale azienda
  delta_incidenza:   number   // incidenza_margine - incidenza_ricavi
  trend:             { mese: string; margine_pct: number }[]
}

export interface SediAnalyticsTotali {
  totRicavi:  number
  totMargine: number
  totLead:    number
}

interface Filters {
  da?:       string   // ISO date
  a?:        string
  tipo_sede?: string
}

/**
 * Ricavi e margine di ogni sede dalle commesse, come in Marginalità. La funzione `get-sede-analytics`
 * li fa dai preventivi (tutti, anche bozze e rifiutati): quei due numeri qui non si usano.
 */
async function conNumeriDalleCommesse(companyId: string, risposta: { sedi: SedeAnalyticsData[]; totali: SediAnalyticsTotali }, filtri: Filters) {
  if (!risposta?.sedi?.length) return risposta
  const [commesse, ordini] = await Promise.all([
    leggiEconomiaAzienda<CommessaPerSede>(companyId, { interne: false, colonne: 'id, preventivo_totale, consuntivo, costo_provvigioni, movimenti_magazzino_senza_costo, margine, created_at' }),
    leggiTutteLeRighe<{ id: string; sede_id: string | null }>((da, a) =>
      supabase.from('orders').select('id, sede_id').eq('company_id', companyId).order('id').range(da, a)),
  ])
  const reali = margineRealeSedi(commesse, new Map(ordini.map((o) => [o.id, o.sede_id])), filtri)
  const vuoto = { ricavi: 0, costi: 0, margine: 0, margine_pct: 0, incidenza_ricavi: 0, incidenza_margine: 0, delta_incidenza: 0 }
  const sedi = risposta.sedi.map((s) => ({ ...s, ...(reali.get(s.sede_id) ?? vuoto), trend: [] as SedeAnalyticsData['trend'] }))
  return {
    sedi,
    totali: {
      ...risposta.totali,
      totRicavi: sedi.reduce((t, s) => t + s.ricavi, 0),
      totMargine: sedi.reduce((t, s) => t + s.margine, 0),
    },
  }
}

/** `commesseGiaLette`: chi ha già le commesse (Marginalità) i conti se li fa da sé. */
export function useSediAnalytics(filters: Filters = {}, { commesseGiaLette = false } = {}) {
  const { effectiveCompany } = useAuth()
  const company_id = effectiveCompany?.id
  const { decide } = useActionPermissions()
  const canRead = decide('trasversale.1.1', true).allowed

  return useQuery({
    queryKey:  ['sedi-analytics', company_id, filters, canRead, commesseGiaLette],
    enabled:   !!company_id && canRead,
    staleTime: 15 * 60 * 1000,   // 15 min — allineato al refresh mv
    refetchOnWindowFocus: false,
    queryFn:   async () => {
      const { data, error } = await supabase.functions.invoke('get-sede-analytics', {
        body: { company_id, ...filters },
      })
      if (error) throw error
      const risposta = data as { sedi: SedeAnalyticsData[]; totali: SediAnalyticsTotali }
      return commesseGiaLette ? risposta : conNumeriDalleCommesse(company_id!, risposta, filters)
    },
  })
}

// Hook semplice per lista sedi (per filtri e form)
export function useSediList() {
  const { effectiveCompany } = useAuth()
  const company_id = effectiveCompany?.id
  const { decide } = useActionPermissions()
  const canRead = decide('trasversale.1.1', true).allowed

  return useQuery({
    queryKey:  ['sedi-list', company_id, canRead],
    enabled:   !!company_id && canRead,
    staleTime: 5 * 60 * 1000,
    queryFn:   async () => {
      const { data, error } = await supabase
        .from('sedi')
        .select('id, nome, tipo, indirizzo, citta, cap, provincia, regione, nazione, telefono, email, responsabile_sede, orari_apertura, note_interne, lat, lng, colore, attiva, principale')
        .eq('company_id', company_id!)
        .order('principale', { ascending: false })
        .order('nome')
      if (error) throw error
      return data ?? []
    },
  })
}
