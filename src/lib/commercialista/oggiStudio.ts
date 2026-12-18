/**
 * «Oggi» del cruscotto dello studio: quali aziende chiedono attenzione e perché, una riga per azienda.
 *
 * Ogni operazione sta in UNA sola categoria, così il totale di un'azienda è la somma delle sue
 * categorie e niente si conta due volte:
 *  - scadute: attività aperte con la data passata (scadenzario dello studio);
 *  - documenti: scarti SdI, possibili doppioni, ricevute da contabilizzare, bozze, periodicità IVA
 *    mancante (documenti dell'anno, dal quadro);
 *  - riaperta: periodo già chiuso i cui numeri sono cambiati dopo la chiusura (ultimo mese);
 *  - attesa: proposte dello studio che aspettano la risposta dell'impresa;
 *  - banca: movimenti bancari ancora da lavorare, con la regola del filtro «Riconciliazione» di
 *    Tesoreria (studio_movimenti_da_riconciliare). Finché quella funzione non c'è, la categoria non si
 *    mostra: non si inventano zeri.
 */
import { eAperta, type VoceScadenzario } from "@/lib/commercialista/scadenzarioStudio";
import type { RigaQuadroStudio } from "@/lib/commercialista/quadroStudio";
import { segnaliStudio } from "@/lib/commercialista/quadroStudio";
import { cambiatoDopo, type RigaChiusura } from "@/lib/commercialista/chiusuraPeriodo";
import { buildCommercialistaCompanyUrl } from "@/lib/commercialistaImpersonation";

export type CategoriaOggi = "scadute" | "messaggi" | "documenti" | "banca" | "riaperta" | "attesa";
export const CATEGORIE_OGGI: ReadonlyArray<{ value: CategoriaOggi; label: string; grave: boolean }> = [
  { value: "scadute", label: "Attività scadute", grave: true },
  { value: "documenti", label: "Documenti da verificare", grave: false },
  { value: "banca", label: "Movimenti da riconciliare", grave: false },
  { value: "riaperta", label: "Cambiati dopo la chiusura", grave: true },
  { value: "messaggi", label: "Messaggi dell’impresa", grave: false },
  { value: "attesa", label: "Proposte in attesa dell’impresa", grave: false },
];

/** Dove porta un motivo: una pagina dello studio, oppure una pagina dentro l'azienda. */
export type Destinazione = { studio: string } | { azienda: string };

export interface MotivoOggi {
  categoria: CategoriaOggi;
  testo: string;
  operazioni: number;
  grave: boolean;
  vai: Destinazione;
  azione: string;
}

export interface AziendaOggi {
  company_id: string;
  nome: string;
  stato: "Urgente" | "Da verificare" | "Attesa impresa";
  motivi: MotivoOggi[];
  operazioni: number;
}

export interface DatiOggi {
  oggi: string;
  nomi: Map<string, string>;
  scadenze: VoceScadenzario[];
  quadro: RigaQuadroStudio[];
  chiusure: RigaChiusura[];
  /** Le proposte dello studio in attesa (status pending), una riga per proposta. */
  inAttesa: Array<{ company_id: string }>;
  /** Movimenti bancari da lavorare, una riga per azienda; assente = non letti. */
  banca?: RigaBancaStudio[];
  /** Messaggi dell'impresa non ancora letti dallo studio, una riga per azienda; assente = non letti. */
  messaggi?: RigaMessaggiStudio[];
  /**
   * Solo le aziende di chi si guarda (filtro «Chi»); assente = tutte. Non vale per le scadenze, che
   * arrivano già filtrate per incaricato come nello scadenzario, così i numeri coincidono.
   */
  seguita?: (companyId: string) => boolean;
}

export interface RigaMessaggiStudio { company_id: string; da_leggere: number; ultimo_il: string | null; ultimo_testo: string | null }
export interface RigaBancaStudio { company_id: string; da_lavorare: number; con_proposta: number; importo: number; piu_vecchio: string | null }

const tanti = (n: number, uno: string, piu: string) => `${n} ${n === 1 ? uno : piu}`;
const ORDINE: Record<CategoriaOggi, number> = { scadute: 0, riaperta: 1, messaggi: 2, documenti: 3, banca: 4, attesa: 5 };

export function aziendeOggi(d: DatiOggi): AziendaOggi[] {
  const per = new Map<string, MotivoOggi[]>();
  const metti = (id: string, m: MotivoOggi) => {
    if (m.categoria !== "scadute" && d.seguita && !d.seguita(id)) return;
    per.set(id, [...(per.get(id) ?? []), m]);
  };

  const scadute = new Map<string, number>();
  for (const v of d.scadenze) {
    // Come il gruppo «In ritardo» dello scadenzario, che il collegamento apre.
    if (!eAperta(v) || v.scadenza >= d.oggi) continue;
    scadute.set(v.company_id, (scadute.get(v.company_id) ?? 0) + 1);
  }
  for (const [id, n] of scadute) {
    metti(id, { categoria: "scadute", testo: tanti(n, "attività scaduta", "attività scadute"), operazioni: n, grave: true,
      vai: { studio: `/commercialista/scadenzario?stato=ritardo&cliente=${encodeURIComponent(id)}` }, azione: n === 1 ? "Apri l’attività" : `Apri le ${n} attività` });
  }

  for (const r of d.quadro) {
    const segnali = segnaliStudio(r);
    if (!segnali.length) continue;
    // Le operazioni sono i documenti; la periodicità IVA mancante è una cosa sola da fare.
    const n = r.scartate + r.possibili_doppioni + r.da_contabilizzare + r.bozze + (r.iva_periodicita ? 0 : 1);
    const primo = segnali.find((s) => s.grave) ?? segnali[0];
    metti(r.company_id, { categoria: "documenti", testo: segnali.map((s) => s.testo).join(" · "), operazioni: n, grave: segnali.some((s) => s.grave),
      vai: { azienda: primo.pagina }, azione: primo.grave ? "Apri i documenti urgenti" : "Apri i documenti" });
  }

  for (const r of d.chiusure) {
    const diff = cambiatoDopo(r);
    if (!diff.length) continue;
    metti(r.company_id, { categoria: "riaperta", testo: `Periodo chiuso cambiato dopo: ${diff.join(", ")}`, operazioni: 1, grave: true,
      vai: { studio: `/commercialista/chiusure?cliente=${encodeURIComponent(r.company_id)}` }, azione: "Apri la revisione" });
  }

  for (const r of d.banca ?? []) {
    const n = Number(r.da_lavorare);
    if (!(n > 0)) continue;
    const proposte = Number(r.con_proposta) || 0;
    const dal = r.piu_vecchio ? ` · il più vecchio del ${r.piu_vecchio.slice(8, 10)}/${r.piu_vecchio.slice(5, 7)}/${r.piu_vecchio.slice(0, 4)}` : "";
    metti(r.company_id, { categoria: "banca", testo: `${tanti(n, "movimento da riconciliare", "movimenti da riconciliare")}${proposte ? ` (${proposte} con una proposta pronta)` : ""}${dal}`,
      operazioni: n, grave: false, vai: { azienda: "/azienda/tesoreria?tab=riconciliazione" }, azione: proposte ? "Controlla le proposte" : "Apri la riconciliazione" });
  }

  for (const r of d.messaggi ?? []) {
    const n = Number(r.da_leggere);
    if (!(n > 0)) continue;
    const ultimo = r.ultimo_testo ? `: «${r.ultimo_testo.length > 80 ? `${r.ultimo_testo.slice(0, 79)}…` : r.ultimo_testo}»` : "";
    metti(r.company_id, { categoria: "messaggi", testo: `${tanti(n, "messaggio da leggere", "messaggi da leggere")}${ultimo}`, operazioni: n, grave: false,
      vai: { studio: `/commercialista/clienti/${encodeURIComponent(r.company_id)}#messaggi` }, azione: "Leggi e rispondi" });
  }

  const attesa = new Map<string, number>();
  for (const r of d.inAttesa) attesa.set(r.company_id, (attesa.get(r.company_id) ?? 0) + 1);
  for (const [id, n] of attesa) {
    metti(id, { categoria: "attesa", testo: tanti(n, "proposta in attesa dell’impresa", "proposte in attesa dell’impresa"), operazioni: n, grave: false,
      vai: { studio: `/commercialista/richieste?stato=pending&filtroAzienda=${encodeURIComponent(id)}` }, azione: n === 1 ? "Apri la proposta" : `Apri le ${n} proposte` });
  }

  return [...per.entries()].map(([company_id, motivi]) => {
    motivi.sort((a, b) => Number(b.grave) - Number(a.grave) || ORDINE[a.categoria] - ORDINE[b.categoria]);
    const stato: AziendaOggi["stato"] = motivi.some((m) => m.grave) ? "Urgente" : motivi.every((m) => m.categoria === "attesa") ? "Attesa impresa" : "Da verificare";
    return { company_id, nome: d.nomi.get(company_id) ?? "Azienda", stato, motivi, operazioni: motivi.reduce((s, m) => s + m.operazioni, 0) };
  }).sort((a, b) => Number(b.stato === "Urgente") - Number(a.stato === "Urgente") || Number(a.stato === "Attesa impresa") - Number(b.stato === "Attesa impresa") || b.operazioni - a.operazioni || a.nome.localeCompare(b.nome, "it"));
}

/** Per ogni categoria: quante aziende e quante operazioni. Un'azienda conta una volta per categoria. */
export function contaOggi(righe: AziendaOggi[]) {
  return CATEGORIE_OGGI.map((c) => {
    const dentro = righe.flatMap((r) => r.motivi.filter((m) => m.categoria === c.value));
    return { ...c, aziende: dentro.length, operazioni: dentro.reduce((s, m) => s + m.operazioni, 0) };
  });
}

/** Il colore dello stato, uguale in «Oggi» e nel portafoglio. */
export const tonoOggi: Record<AziendaOggi["stato"], string> = {
  Urgente: "bg-red-50 text-red-800 ring-red-200 dark:bg-red-950/40 dark:text-red-200 dark:ring-red-900",
  "Da verificare": "bg-amber-50 text-amber-900 ring-amber-200 dark:bg-amber-950/40 dark:text-amber-200 dark:ring-amber-900",
  "Attesa impresa": "bg-muted text-muted-foreground ring-border",
};

/** Dove porta un motivo: una pagina dello studio, oppure la pagina giusta dentro l'azienda (con il ritorno). */
export const indirizzoMotivo = (r: AziendaOggi, m: MotivoOggi, returnTo: string) => "studio" in m.vai ? m.vai.studio
  : buildCommercialistaCompanyUrl({ companyId: r.company_id, companyName: r.nome, returnTo, targetUrl: m.vai.azienda });
