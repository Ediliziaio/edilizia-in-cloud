/**
 * I livelli della Mappa CRM che contano pochi nomi: trattative aperte, lead arrivati,
 * clienti. Si caricano interi, così filtri e ricerca valgono a ogni zoom. La rubrica
 * (96.000 nomi) resta sulle RPC per riquadro di useCrmMapViewport.
 */
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { leggiTutteLeRighe } from "@/lib/impostazioni/usoTag";
import { SENZA_LISTE_IMPORTATE } from "@/lib/admin/dashboardCrm";
import { resolveCoord } from "@/lib/crm/provinceCentroids";
import { trovaProvincia } from "@/lib/crm/provinceItalia";
import type { CrmMapPoint } from "@/hooks/useCrmMapViewport";

export type Livello = "trattative" | "lead" | "clienti" | "rubrica";

export interface PuntoMappa extends CrmMapPoint {
  contactId: string | null;
  colore: string;
  href: string | null;
  /** Riga in più nel popup e nell'elenco (prossima azione, data di arrivo…). */
  nota: string | null;
  /** In cima all'elenco. */
  urgente: boolean;
}
export interface SenzaZona { id: string; nome: string; nota: string | null; href: string | null }
export interface DatiLivello { punti: PuntoMappa[]; senzaZona: SenzaZona[] }

export const COLORI = { blu: "#2563eb", arancio: "#ea580c", verde: "#16a34a", ambra: "#d97706", grigio: "#64748b" } as const;

const CAMPI = "id,company_name,first_name,last_name,email,phone,city,province,region,address,lat,lng,source,created_at,fatturato,ai_score_tier";
interface Contatto {
  id: string; company_name: string | null; first_name: string | null; last_name: string | null;
  email: string | null; phone: string | null; city: string | null; province: string | null; region: string | null;
  address: string | null; lat: number | null; lng: number | null; source: string | null; created_at: string;
  fatturato: number | null; ai_score_tier: string | null;
}

const nomeContatto = (c: Contatto) =>
  c.company_name?.trim() || `${c.first_name ?? ""} ${c.last_name ?? ""}`.trim() || c.email || "Contatto";
const data = (iso: string) => new Date(iso).toLocaleDateString("it-IT", { day: "numeric", month: "short" });

type Extra = Pick<PuntoMappa, "id" | "nome" | "tipo" | "stato" | "colore" | "href" | "nota" | "urgente"> & { categoria?: string | null };
type Luogo = Pick<Contatto, "email" | "phone" | "city" | "province" | "region" | "address" | "lat" | "lng" | "fatturato" | "ai_score_tier">;

function colloca(out: DatiLivello, luogo: Luogo, contactId: string | null, e: Extra) {
  const prov = trovaProvincia(luogo.province, luogo.city);
  const regione = prov?.regione ?? luogo.region;
  const pos = resolveCoord(e.id, luogo.lat, luogo.lng, prov?.sigla, regione);
  if (!pos) { out.senzaZona.push({ id: e.id, nome: e.nome, nota: e.nota ?? e.stato, href: e.href }); return; }
  out.punti.push({
    ...e, categoria: e.categoria ?? null, contactId,
    temperatura: luogo.ai_score_tier, fatturato: luogo.fatturato, email: luogo.email, telefono: luogo.phone,
    citta: luogo.city, provincia: prov?.sigla ?? null, regione: regione ?? null, indirizzo: luogo.address,
    lat: pos.lat, lng: pos.lng, precise: pos.precise, attivita: {},
  });
}

async function contattiPerId(ids: string[]): Promise<Map<string, Contatto>> {
  const blocchi: string[][] = [];
  for (let i = 0; i < ids.length; i += 100) blocchi.push(ids.slice(i, i + 100));
  const risposte = await Promise.all(blocchi.map((b) => supabase.from("marketing_contacts").select(CAMPI).in("id", b)));
  const mappa = new Map<string, Contatto>();
  for (const r of risposte) {
    if (r.error) throw r.error;
    for (const c of (r.data ?? []) as Contatto[]) mappa.set(c.id, c);
  }
  return mappa;
}

async function trattative(companyId: string): Promise<DatiLivello> {
  const [opps, stadi] = await Promise.all([
    leggiTutteLeRighe<{ id: string; name: string | null; contact_id: string | null; stage_id: string | null; next_action: string | null; next_action_date: string | null }>((da, a) =>
      supabase.from("marketing_opportunities").select("id,name,contact_id,stage_id,next_action,next_action_date")
        .eq("company_id", companyId).eq("status", "open").is("deleted_at", null).order("id").range(da, a)),
    supabase.from("marketing_pipeline_stages").select("id,name").eq("company_id", companyId),
  ]);
  if (stadi.error) throw stadi.error;
  const nomeStadio = new Map((stadi.data ?? []).map((s) => [s.id, s.name]));
  const contatti = await contattiPerId([...new Set(opps.map((o) => o.contact_id).filter((x): x is string => !!x))]);
  const adesso = Date.now();
  const out: DatiLivello = { punti: [], senzaZona: [] };
  for (const o of opps) {
    const c = o.contact_id ? contatti.get(o.contact_id) : undefined;
    const scaduta = !!o.next_action_date && new Date(o.next_action_date).getTime() < adesso;
    const extra: Extra = {
      id: `opp-${o.id}`, nome: o.name?.trim() || (c ? nomeContatto(c) : "Trattativa"), tipo: "prospect",
      stato: o.stage_id ? nomeStadio.get(o.stage_id) ?? null : null,
      colore: scaduta ? COLORI.arancio : COLORI.blu, urgente: scaduta,
      nota: o.next_action_date ? `${o.next_action || "Prossima azione"} · ${data(o.next_action_date)}` : null,
      href: `/admin/marketing/opportunita?apri=${o.id}`,
    };
    if (c) colloca(out, c, c.id, extra);
    else out.senzaZona.push({ id: extra.id, nome: extra.nome, nota: extra.stato, href: extra.href });
  }
  return out;
}

async function lead(companyId: string): Promise<DatiLivello> {
  const righe = await leggiTutteLeRighe<Contatto>((da, a) =>
    supabase.from("marketing_contacts").select(CAMPI).eq("company_id", companyId).is("deleted_at", null)
      .or(SENZA_LISTE_IMPORTATE).order("id").range(da, a));
  const recente = Date.now() - 30 * 86_400_000;
  const out: DatiLivello = { punti: [], senzaZona: [] };
  for (const c of righe) {
    const nuovo = new Date(c.created_at).getTime() >= recente;
    colloca(out, c, c.id, {
      id: `mkt-${c.id}`, nome: nomeContatto(c), tipo: "prospect", stato: c.source || "Fonte non indicata",
      colore: nuovo ? COLORI.arancio : COLORI.blu, urgente: nuovo, nota: `Arrivato il ${data(c.created_at)}`,
      href: `/admin/marketing/contatti/${c.id}`,
    });
  }
  return out;
}

const STATI_AZIENDA: Record<string, { nome: string; colore: string }> = {
  active: { nome: "Attiva", colore: COLORI.verde },
  trial: { nome: "In prova", colore: COLORI.ambra },
  free: { nome: "Gratuita", colore: COLORI.blu },
  expired: { nome: "Scaduta", colore: COLORI.grigio },
  suspended: { nome: "Sospesa", colore: COLORI.grigio },
};

async function clienti(companyId: string): Promise<DatiLivello> {
  const [aziende, servizi, segnati, vinte] = await Promise.all([
    supabase.from("companies")
      .select("id,name,business_name,status,email,phone,operational_city,legal_city,operational_province,legal_province,operational_address,legal_address,operational_lat,operational_lng,region")
      .is("deleted_at", null).not("is_platform_admin_company", "is", true).limit(1000),
    supabase.from("aedix_service_clients").select("contact_id,company_id,cliente_nome,stato").limit(1000),
    supabase.from("marketing_contacts").select("id").eq("company_id", companyId).is("deleted_at", null).in("contact_type", ["cliente", "client", "customer"]).limit(1000),
    supabase.from("marketing_opportunities").select("contact_id").eq("company_id", companyId).eq("status", "won").is("deleted_at", null).limit(1000),
  ]);
  for (const r of [aziende, servizi, segnati, vinte]) if (r.error) throw r.error;
  const out: DatiLivello = { punti: [], senzaZona: [] };
  const iscritte = new Set<string>();
  for (const a of aziende.data ?? []) {
    iscritte.add(a.id);
    const s = STATI_AZIENDA[a.status ?? ""] ?? { nome: a.status ?? "—", colore: COLORI.grigio };
    colloca(out, {
      email: a.email, phone: a.phone, city: a.operational_city ?? a.legal_city, province: a.operational_province ?? a.legal_province,
      region: a.region, address: a.operational_address ?? a.legal_address, lat: a.operational_lat, lng: a.operational_lng, fatturato: null, ai_score_tier: null,
    }, null, {
      id: `comp-${a.id}`, nome: a.business_name || a.name || "Azienda", tipo: "cliente", stato: s.nome, colore: s.colore,
      urgente: a.status === "active", nota: null, href: `/admin/aziende/${a.id}`,
    });
  }
  // Chi compra i servizi senza avere il gestionale: chi ce l'ha è già qui sopra.
  const servizio = new Map((servizi.data ?? []).filter((s) => !s.company_id || !iscritte.has(s.company_id)).map((s) => [s.contact_id, s.stato]));
  const giaClienti = new Set((servizi.data ?? []).map((s) => s.contact_id));
  for (const c of segnati.data ?? []) if (!giaClienti.has(c.id)) servizio.set(c.id, "cliente");
  for (const v of vinte.data ?? []) if (v.contact_id && !giaClienti.has(v.contact_id)) servizio.set(v.contact_id, "cliente");
  const contatti = await contattiPerId([...servizio.keys()]);
  for (const c of contatti.values()) {
    colloca(out, c, c.id, {
      id: `cli-${c.id}`, nome: nomeContatto(c), tipo: "cliente", stato: "Servizi", colore: COLORI.verde,
      urgente: false, nota: null, href: `/admin/marketing/contatti/${c.id}`,
    });
  }
  return out;
}

export function useCrmMappaLivello(companyId: string, livello: Exclude<Livello, "rubrica">) {
  return useQuery({
    queryKey: ["crm-map-livello", companyId, livello],
    enabled: !!companyId,
    staleTime: 60_000,
    queryFn: () => (livello === "trattative" ? trattative : livello === "lead" ? lead : clienti)(companyId),
  });
}
