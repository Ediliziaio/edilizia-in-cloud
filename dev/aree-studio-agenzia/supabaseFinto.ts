import { areaStudioFinta, tabelleStudioFinte } from "./areaStudioFinta";
import { contaSenzaRisposta, risposteAgenzia } from "./agenziaFinta";

/** Risposte inventate: nomi e numeri non sono di aziende vere. */
const NOMI = ["Edil Nord Esempio Srl", "Serramenti Prova Snc", "Impianti Demo Srl", "Coperture Campione Srl", "Bagni Modello"];
const CITTA = ["Forlì", "Torino", "Bari", "Verona", null];

export const QUADRO = NOMI.map((_, i) => ({
  company_id: `az-${i}`, emesse: 24 - i * 4, emesse_imponibile: 184320.5 / (i + 1), emesse_iva: 31880.2 / (i + 1), emesse_imponibile_prec: 160000 / (i + 1.2),
  ricevute: 41 - i * 6, ricevute_imponibile: 98210.75 / (i + 1), ricevute_iva: 20110.3 / (i + 1), bozze: i % 2 ? 3 : 0, scartate: i === 2 ? 1 : 0,
  da_contabilizzare: [12, 0, 7, 1, 0][i], possibili_doppioni: i === 0 ? 2 : 0, incassi_scaduti: [22400, 0, 8130.4, 0, 560][i], pagamenti_scaduti: [4100, 1200, 0, 0, 0][i],
  iva_periodicita: ["mensile", "trimestrale", "mensile", null, "trimestrale"][i], iva_regime: i === 4 ? "forfettario" : i === 3 ? null : "ordinario",
}));

function clienti(dal: string, al: string) {
  const giorni: string[] = [];
  for (const d = new Date(`${dal}T12:00:00`); d <= new Date(`${al}T12:00:00`); d.setDate(d.getDate() + 1)) giorni.push(d.toISOString().slice(0, 10));
  return NOMI.map((nome, i) => {
    const lead_giorni = giorni.map((giorno, g) => ({ giorno, lead: i === 3 ? 0 : Math.max(0, Math.round((5 - i) * (1 + Math.sin(g * 1.7 + i)) - (g % 7 > 4 ? 3 : 0))) }));
    const lead = lead_giorni.reduce((t, g) => t + g.lead, 0), google = Math.round(lead * 0.25), sito = Math.round(lead * 0.1);
    return {
      company_id: `az-${i}`, nome, logo_url: null, citta: CITTA[i], propria: i === 1, livello: i === 4 ? "senza_permesso" : "completo",
      lead, lead_prec: [40, 60, 22, 14, 0][i], lead_meta: lead - google - sito, lead_google: google, lead_sito: sito, lead_altri: 0, opportunita: lead, lavorate: Math.round(lead * 0.8),
      ferme: [2, 0, 9, 0, 0][i], ore_primo_contatto: [1.5, 6, 31.2, null, null][i], appuntamenti: Math.round(lead * 0.3), vendite: [6, 3, 1, 0, 0][i], vendite_prec: [4, 5, 1, 0, 0][i],
      valore_vendite: [86400, 31250, 7800, 0, 0][i], valore_vendite_prec: [61000, 44000, 7000, 0, 0][i], trattative_aperte: [31, 18, 12, 2, 0][i],
      spesa_meta: [1840.5, 620, 910, 380, 0][i], spesa_google: [450, 0, 0, 0, 0][i], spesa_altro: 0, giorni_senza_lead: [0, 1, 0, 19, null][i], meta_stato: ["connected", "connected", "expired", "connected", null][i], lead_giorni,
    };
  });
}

const risposte: Record<string, (a: Record<string, string>) => unknown> = {
  ...risposteAgenzia((dal, al) => clienti(dal, al)),
  ...areaStudioFinta,
  studio_quadro_clienti: () => QUADRO,
  studio_movimenti_da_riconciliare: () => [
    { company_id: "az-0", da_lavorare: 14, con_proposta: 5, importo: 18240.5, piu_vecchio: "2026-10-03" },
    { company_id: "az-2", da_lavorare: 3, con_proposta: 0, importo: 812, piu_vecchio: "2026-12-01" },
  ],
  agenzia_riepilogo_clienti: (a) => clienti(a.p_dal, a.p_al).map((c) => ({ ...c, ferme: contaSenzaRisposta(c.company_id, a.p_dal, a.p_al) })),
  // Spesa giorno per giorno: un ritmo un po' sopra i 40 € al giorno, fino a oggi.
  agenzia_spesa_giorni: (a) => {
    const out: { giorno: string; meta: number; google: number; altro: number }[] = [];
    for (let d = new Date(`${a.p_dal}T12:00:00`), i = 0; d <= new Date(`${a.p_al}T12:00:00`); d.setDate(d.getDate() + 1), i++)
      out.push({ giorno: d.toISOString().slice(0, 10), meta: 30 + ((i * 7) % 25), google: i % 3 === 0 ? 15 : 0, altro: i === 4 ? 120 : 0 });
    return out;
  },
  agenzia_storico: (a) => (a.p_periodi as unknown as { dal: string; al: string }[]).flatMap((i) =>
    clienti(i.dal, i.al).filter((c) => !a.p_azienda || c.company_id === a.p_azienda).map((c) => ({ ...c, dal: i.dal, al: i.al }))),
  agenzia_campagne_cliente: () => [
    { chiave: "1", campagna: "Ristrutturazione chiavi in mano — Romagna — modulo istantaneo", lead: 31, vendite: 3, valore: 42000, spesa: 1240.5 },
    { chiave: "2", campagna: "Cappotto termico", lead: 14, vendite: 1, valore: 18500, spesa: 600 },
    { chiave: "3", campagna: "Passaparola", lead: 4, vendite: 1, valore: 9800, spesa: null },
  ],
  resolve_company_features: () => FUNZIONI.map((feature_key) => ({ feature_key, is_enabled: true, access_level: "enabled" })),
  studio_elenca_deleghe: () => NOMI.map((name, i) => ({
    id: `d-${i}`, firm_id: "studio", company_id: `az-${i}`, company_name: name, company_legal_city: CITTA[i], company: { id: `az-${i}`, name, vat_number: null, fiscal_code: null, legal_city: CITTA[i] },
    status: "active", access_mode: "approval_required",
  })),
};

/** Quello che chiede la cornice del gestionale per mostrare il menu dentro l'azienda del cliente. */
const FUNZIONI = ["cantieri_avanzati", "contabilita_fiscale", "documenti", "fatturazione", "hr_personale", "prima_nota", "tesoreria"];
const AZIENDA_APERTA: Record<string, unknown[]> = {
  companies: [{ id: "az-0", contabilita_generale_attiva: true }],
  accountant_firm_members: [["demo", "owner"], ["c2", "collaborator"], ["c3", "viewer"], ["c4", "collaborator"]].map(([user_id, role]) => ({ id: `m-${user_id}`, firm_id: "studio", user_id, role, status: "active" })),
  profiles: [["demo", "Giulia", "Conti"], ["c2", "Marco", "Testa"], ["c3", "Sara", "Lettrice"], ["c4", "Luca", "Ferri"]].map(([id, first_name, last_name]) => ({ id, first_name, last_name, email: `${first_name.toLowerCase()}@esempio.test` })),
  accountant_company_access: [{ access_mode: "approval_required" }],
};

const firm = { id: "studio", name: "Studio Esempio", status: "active" };
function tabella(nome: string) {
  const data = nome === "accountant_firms" ? [firm] : tabelleStudioFinte[nome] ?? AZIENDA_APERTA[nome] ?? [];
  const q: Record<string, unknown> = new Proxy({}, {
    get: (_t, k) => k === "then" ? (ok: (r: unknown) => void) => ok({ data, error: null, count: data.length })
      : k === "maybeSingle" || k === "single" ? async () => ({ data: data[0] ?? null, error: null }) : () => q,
  });
  return q;
}
const canale = { on: () => canale, subscribe: () => canale, unsubscribe: () => {} };
// Scheda «Commercialista» dell'azienda: una delega Operativo, e la funzione che la cambia.
const DELEGHE = [{ access_id: "a1", firm_id: "studio", firm_name: "Studio Esempio", firm_vat: "01234567890", owner_email: "studio@esempio.it", invited_email: null, status: "active", access_mode: "operational", permissions: {}, invited_at: "2026-09-01T10:00:00Z", accepted_at: "2026-09-02T10:00:00Z", notes: null }];
risposte.list_company_accountant_invites = () => DELEGHE;
const functions = {
  invoke: async (_nome: string, { body }: { body: Record<string, unknown> }) => {
    const d = DELEGHE.find((x) => x.access_id === body.access_id);
    if (d && body.action === "update_permissions" && body.access_mode) d.access_mode = String(body.access_mode);
    return { data: { success: true }, error: null };
  },
};
export const supabase = {
  functions,
  from: tabella, channel: () => canale, removeChannel: () => {}, auth: { getSession: async () => ({ data: { session: null } }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) },
  rpc: (nome: string, argomenti: Record<string, string> = {}) => {
    const risposta = (async () => { try { return { data: risposte[nome]?.(argomenti) ?? null, error: null }; } catch (error) { return { data: null, error }; } })();
    return Object.assign(risposta, { abortSignal: () => risposta });
  },
};
