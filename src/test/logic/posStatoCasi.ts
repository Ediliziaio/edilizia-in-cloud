/**
 * La tabella dei casi dello «stato del POS rispetto alla commessa» (audit sicurezza 18/12/2026, SC-06).
 * La usano sia la prova della regola (posStatoCommessa.test.ts) sia la prova di resa dell'elenco
 * (posElencoStato.test.tsx): le viste devono dare la stessa risposta su ogni riga.
 * Le date sono nel passato apposta: la regola confronta con «oggi».
 */
import type { AvvioSicurezza } from "@/hooks/useAvvioSicurezza";
import type { IterPos } from "@/hooks/usePos";
import type { LivelloPos } from "@/lib/sicurezza/posIter";
import { posVuoto, type PosContenuto } from "../../../supabase/functions/_shared/posModello";
import type { RiferimentoPsc } from "../../../supabase/functions/_shared/posPsc";

export const psc = (revisione: string): RiferimentoPsc => ({
  archivio: "sicurezza_documenti", id: `psc-${revisione}`, company_id: "co", order_id: "c1", titolo: "PSC condominio",
  file_name: `psc-rev${revisione}.pdf`, file_path: `co/c1/psc-rev${revisione}.pdf`, data_documento: "2026-09-01",
  revisione, sha256: revisione.padStart(64, "a"),
});

export const avvio = (stato: AvvioSicurezza["stato"], riferimento: RiferimentoPsc | null = null): AvvioSicurezza =>
  ({ stato, motivazione: stato === "non_previsto" ? "Una sola impresa" : null, psc: riferimento, versione: "v1", updated_at: "" });

export function contenuto(ruolo: string, riferimento?: RiferimentoPsc): PosContenuto {
  const c = posVuoto();
  c.impresa.ruolo = ruolo as PosContenuto["impresa"]["ruolo"];
  c.procedure_psc.psc_presente = !!riferimento;
  if (riferimento) c.procedure_psc.documento = riferimento;
  return c;
}

const firma: IterPos = { firma_datore_il: "2026-10-01" };
const cseOk: IterPos = { ...firma, cse_inviato_il: "2026-10-02", cse_ricevuto_il: "2026-10-03", cse_esito: "positivo", cse_esito_il: "2026-10-10" };
const affOk: IterPos = { ...firma, affidataria_inviato_il: "2026-10-02", affidataria_ricevuto_il: "2026-10-03", affidataria_esito: "positivo", affidataria_esito_il: "2026-10-10" };

export interface CasoStato {
  nome: string;
  status: string;
  contenuto: PosContenuto;
  iter: IterPos;
  avvio: AvvioSicurezza | null;
  livello: LivelloPos;
  /** `null` = niente da fare; altrimenti un pezzo del testo del passo. */
  passo: RegExp | null;
}

export const CASI: CasoStato[] = [
  { nome: "bozza", status: "bozza", contenuto: contenuto("affidataria"), iter: {}, avvio: avvio("non_previsto"),
    livello: "bozza", passo: /Completa e approva la bozza/ },
  { nome: "approvato senza PSC, firmato", status: "approvato", contenuto: contenuto("affidataria"), iter: firma, avvio: avvio("non_previsto"),
    livello: "a_posto", passo: null },
  { nome: "approvato senza PSC, firma mancante", status: "approvato", contenuto: contenuto("affidataria"), iter: {}, avvio: avvio("non_previsto"),
    livello: "da_fare", passo: /firma effettiva/ },
  { nome: "Avvio sicurezza mai compilato", status: "approvato", contenuto: contenuto("affidataria"), iter: firma, avvio: null,
    livello: "da_fare", passo: /Conferma l’applicabilità del PSC/ },
  { nome: "PSC previsto ma file non collegato", status: "approvato", contenuto: contenuto("affidataria", psc("1")), iter: cseOk, avvio: avvio("previsto"),
    livello: "da_fare", passo: /Collega il PSC vigente/ },

  // PSC rev. 1 → rev. 2 dopo l'approvazione (scenario 1 dell'audit).
  { nome: "PSC rev. 1: POS approvato e verificato dal CSE", status: "approvato", contenuto: contenuto("affidataria", psc("1")), iter: cseOk, avvio: avvio("previsto", psc("1")),
    livello: "a_posto", passo: null },
  { nome: "PSC rev. 2 collegata dopo l'approvazione", status: "approvato", contenuto: contenuto("affidataria", psc("1")), iter: cseOk, avvio: avvio("previsto", psc("2")),
    livello: "da_fare", passo: /Allinea il POS alla revisione vigente del PSC/ },
  { nome: "la commessa decide che il PSC non serve più", status: "approvato", contenuto: contenuto("affidataria", psc("1")), iter: cseOk, avvio: avvio("non_previsto"),
    livello: "da_fare", passo: /Allinea il POS alla decisione PSC/ },

  // Avvio che passa a «previsto» con un esito negativo già registrato (scenario 2 dell'audit).
  { nome: "POS senza PSC, Avvio diventa «previsto», esito CSE negativo", status: "approvato", contenuto: contenuto("affidataria"),
    iter: { ...firma, cse_esito: "negativo", cse_esito_il: "2026-10-10" }, avvio: avvio("previsto", psc("1")),
    livello: "negativo", passo: /Verifica negativa/ },
  { nome: "esito CSE negativo registrato, Avvio «non previsto»", status: "approvato", contenuto: contenuto("affidataria"),
    iter: { ...firma, cse_esito: "negativo" }, avvio: avvio("non_previsto"),
    livello: "negativo", passo: /Verifica negativa/ },
  { nome: "esito CSE negativo con PSC allineato", status: "approvato", contenuto: contenuto("affidataria", psc("1")),
    iter: { ...cseOk, cse_esito: "negativo" }, avvio: avvio("previsto", psc("1")),
    livello: "negativo", passo: /Verifica negativa/ },
  { nome: "esito negativo scritto su una bozza", status: "bozza", contenuto: contenuto("affidataria"),
    iter: { cse_esito: "negativo" }, avvio: avvio("non_previsto"),
    livello: "negativo", passo: /Completa e approva la bozza/ },

  // Impresa che cambia ruolo.
  { nome: "in subappalto, affidataria positiva", status: "approvato", contenuto: contenuto("esecutrice_subappalto"), iter: affOk, avvio: avvio("non_previsto"),
    livello: "a_posto", passo: null },
  { nome: "in subappalto, affidataria negativa", status: "approvato", contenuto: contenuto("esecutrice_subappalto"),
    iter: { ...affOk, affidataria_esito: "negativo" }, avvio: avvio("non_previsto"),
    livello: "negativo", passo: /Verifica negativa/ },
  { nome: "cambio ruolo: non più in subappalto, ma l'esito negativo dell'affidataria resta scritto", status: "approvato", contenuto: contenuto("affidataria"),
    iter: { ...affOk, affidataria_esito: "negativo" }, avvio: avvio("non_previsto"),
    livello: "negativo", passo: /Verifica negativa/ },
  { nome: "cambio ruolo: diventa subappalto, la verifica dell'affidataria manca", status: "approvato", contenuto: contenuto("esecutrice_subappalto"), iter: firma, avvio: avvio("non_previsto"),
    livello: "da_fare", passo: /impresa affidataria/ },
  { nome: "cambio ruolo: non più in subappalto, la verifica dell'affidataria non serve", status: "approvato", contenuto: contenuto("affidataria_esecutrice"), iter: firma, avvio: avvio("non_previsto"),
    livello: "a_posto", passo: null },

  // Termine scaduto senza esito: il silenzio non è mai un esito positivo.
  { nome: "CSE: ricevuto da più di 15 giorni, nessun esito", status: "approvato", contenuto: contenuto("affidataria", psc("1")),
    iter: { ...firma, cse_inviato_il: "2026-10-02", cse_ricevuto_il: "2026-10-03" }, avvio: avvio("previsto", psc("1")),
    livello: "da_fare", passo: /esito del CSE/ },
  { nome: "affidataria: ricevuto da più di 15 giorni, nessun esito", status: "approvato", contenuto: contenuto("esecutrice_subappalto"),
    iter: { ...firma, affidataria_inviato_il: "2026-10-02", affidataria_ricevuto_il: "2026-10-03" }, avvio: avvio("non_previsto"),
    livello: "da_fare", passo: /impresa affidataria/ },

  { nome: "archiviato", status: "archiviato", contenuto: contenuto("affidataria"), iter: firma, avvio: avvio("non_previsto"),
    livello: "archiviato", passo: /./ },
];
