import { getCorsHeaders } from '../_shared/headers.ts'
import { requireAuth } from '../_shared/auth.ts'
import { verifyCompanyAccess } from '../_shared/companyAuth.ts'

// v8.6.42 — Rimosso 'cantiere': i cantieri sono `orders`, non sedi. La
// migration di safety (UPDATE+CHECK) downgrade i record esistenti a 'altro'
// prima di stringere il vincolo.
const TIPI_SEDE = new Set(['showroom', 'magazzino', 'ufficio', 'altro'])
const HEX_COLOR = /^#[0-9A-Fa-f]{6}$/
const CAP = /^\d{5}$/
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/
const PHONE = /^[+()0-9\s.-]{6,30}$/

type SedePayload = {
  nome?: string
  tipo?: string
  indirizzo?: string | null
  citta?: string | null
  cap?: string | null
  provincia?: string | null
  regione?: string | null
  nazione?: string | null
  telefono?: string | null
  email?: string | null
  responsabile_sede?: string | null
  orari_apertura?: string | null
  note_interne?: string | null
  lat?: number | null
  lng?: number | null
  colore?: string
  attiva?: boolean
  principale?: boolean
}

function json(body: unknown, status: number, corsH: Record<string, string>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsH, 'Content-Type': 'application/json' },
  })
}

function cleanOptionalText(value: unknown) {
  if (value === null) return null
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  return trimmed === '' ? null : trimmed
}

function normalizeName(value: unknown) {
  if (typeof value !== 'string') return undefined
  return value.trim().replace(/\s+/g, ' ')
}

function sanitizePayload(raw: Record<string, unknown>, isCreate: boolean): SedePayload {
  const payload: SedePayload = {}

  const nome = normalizeName(raw.nome)
  if (nome !== undefined) payload.nome = nome

  if (typeof raw.tipo === 'string') payload.tipo = raw.tipo

  const indirizzo = cleanOptionalText(raw.indirizzo)
  if (indirizzo !== undefined) payload.indirizzo = indirizzo

  const citta = cleanOptionalText(raw.citta)
  if (citta !== undefined) payload.citta = citta

  const cap = cleanOptionalText(raw.cap)
  if (cap !== undefined) payload.cap = cap

  const provincia = cleanOptionalText(raw.provincia)
  if (provincia !== undefined) payload.provincia = provincia?.toUpperCase() ?? null

  const regione = cleanOptionalText(raw.regione)
  if (regione !== undefined) payload.regione = regione

  const nazione = cleanOptionalText(raw.nazione)
  if (nazione !== undefined) payload.nazione = nazione

  const telefono = cleanOptionalText(raw.telefono)
  if (telefono !== undefined) payload.telefono = telefono

  const email = cleanOptionalText(raw.email)
  if (email !== undefined) payload.email = email?.toLowerCase() ?? null

  const responsabile = cleanOptionalText(raw.responsabile_sede)
  if (responsabile !== undefined) payload.responsabile_sede = responsabile

  const orari = cleanOptionalText(raw.orari_apertura)
  if (orari !== undefined) payload.orari_apertura = orari

  const note = cleanOptionalText(raw.note_interne)
  if (note !== undefined) payload.note_interne = note

  if (raw.lat === null || raw.lat === '') payload.lat = null
  else if (raw.lat !== undefined) payload.lat = Number(raw.lat)

  if (raw.lng === null || raw.lng === '') payload.lng = null
  else if (raw.lng !== undefined) payload.lng = Number(raw.lng)

  if (typeof raw.colore === 'string') payload.colore = raw.colore
  if (typeof raw.attiva === 'boolean') payload.attiva = raw.attiva
  if (typeof raw.principale === 'boolean') payload.principale = raw.principale

  if (isCreate || payload.nome !== undefined) {
    if (!payload.nome || payload.nome.length < 2) throw new Error('Nome sede richiesto')
  }
  if (isCreate || payload.tipo !== undefined) {
    if (!payload.tipo || !TIPI_SEDE.has(payload.tipo)) throw new Error('Tipo sede non valido')
  }
  if (payload.cap && !CAP.test(payload.cap)) throw new Error('CAP non valido')
  if (payload.provincia && payload.provincia.length !== 2) throw new Error('Provincia non valida')
  if (payload.email && !EMAIL.test(payload.email)) throw new Error('Email sede non valida')
  if (payload.telefono && !PHONE.test(payload.telefono)) throw new Error('Telefono sede non valido')
  if (payload.lat !== undefined && payload.lat !== null && (!Number.isFinite(payload.lat) || payload.lat < -90 || payload.lat > 90)) {
    throw new Error('Latitudine sede non valida')
  }
  if (payload.lng !== undefined && payload.lng !== null && (!Number.isFinite(payload.lng) || payload.lng < -180 || payload.lng > 180)) {
    throw new Error('Longitudine sede non valida')
  }
  if (payload.colore && !HEX_COLOR.test(payload.colore)) throw new Error('Colore sede non valido')

  return payload
}

// The database RPC rechecks the verified actor and exact semantic actions in
// one transaction. No service-key table writes occur in this endpoint.
Deno.serve(async (req) => {
  const corsH = getCorsHeaders(req)
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsH })
  if (req.method !== 'POST') return json({ error: 'Metodo non supportato' }, 405, corsH)
  try {
    const { userId, supabaseAdmin: supabase } = await requireAuth(req, corsH)
    const body = await req.json()
    if (!body || typeof body !== 'object' || Array.isArray(body)) return json({ error: 'Richiesta non valida' }, 400, corsH)
    const { action, company_id, sede_id, ...payload } = body
    if (!['crea', 'aggiorna', 'disattiva', 'elimina'].includes(action) || typeof company_id !== 'string') {
      return json({ error: 'action e company_id validi richiesti' }, 400, corsH)
    }
    if (action !== 'crea' && typeof sede_id !== 'string') return json({ error: 'sede_id richiesto' }, 400, corsH)
    await verifyCompanyAccess(supabase, userId, company_id)
    const sedePayload = action === 'crea' || action === 'aggiorna'
      ? sanitizePayload(payload, action === 'crea') : {}
    const { data, error } = await supabase.rpc('authorization_service_manage_sede', {
      _company: company_id,
      _id: action === 'crea' ? null : sede_id,
      _command: action,
      _payload: sedePayload,
    })
    if (error) {
      const message = error.message || 'Errore nel salvataggio della sede'
      if (message === 'LIMITE_PIANO') return json({ error: 'LIMITE_PIANO', message: 'Upgrade a Pro per aggiungere più sedi' }, 403, corsH)
      const status = error.code === '42501' || error.code === 'PT403' ? 403 : error.code === 'P0002' || error.code === 'PT404' ? 404
        : error.code === '23503' || error.code === '23505' || error.code === '40001' || error.code === 'PT409' ? 409
        : error.code === '22023' || error.code === '22P02' ? 400 : 500
      return json({ error: message }, status, corsH)
    }
    if (!data || typeof data !== 'object' || data.ok !== true) return json({ error: 'Il server non ha confermato il salvataggio della sede.' }, 502, corsH)
    return json(data, 200, corsH)
  } catch (err) {
    if (err instanceof Response) return err
    const message = err instanceof Error ? err.message : 'Errore interno del server'
    console.error('[gestisci-sede] error:', message)
    return json({ error: message }, message.includes('Non autorizzato') ? 403 : 400, corsH)
  }
})
