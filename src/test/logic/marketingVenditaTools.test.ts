// P1-D del masterprompt MP-MCP — "Marketing e vendita".
//
// marketingVenditaTools.ts importa dal CDN (esm.sh): non è importabile
// direttamente da vitest (stesso motivo degli altri file platform-mcp). Le tre
// funzioni di ricerca (trovaLeadDaRichiamare/trovaFollowUpDovuti/
// trovaPreventiviInScadenza) usano SupabaseClient solo come annotazione di tipo
// e fanno query vere: non sono pure, quindi non le estraiamo per eseguirle
// isolate come statoDaFase/haCicli — qui si controlla solo il testo del file,
// come già per le altre guardie di questa sessione (slaChatAssistenzaPiattaforma,
// automazioniTools, crmAvanzatoTools).

import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const FILE = path.resolve(__dirname, "../../../supabase/functions/platform-mcp/marketingVenditaTools.ts");
const testo = fs.readFileSync(FILE, "utf8");

function blocco(inizio: string, fine: string): string {
  const i = testo.indexOf(inizio);
  if (i === -1) throw new Error(`"${inizio}" non trovato`);
  const f = fine ? testo.indexOf(fine, i) : testo.length;
  return testo.slice(i, f === -1 ? testo.length : f);
}

describe("Guardie testuali di marketingVenditaTools.ts", () => {
  it("crea_contenuto_marketing nasce sempre in bozza (status: draft)", () => {
    const b = blocco('name: "crea_contenuto_marketing"', 'name: "performance_canali"');
    expect(b).toMatch(/status:\s*"draft"/);
  });

  it("bozza_email_campagna nasce sempre in bozza (status: draft)", () => {
    const b = blocco('name: "bozza_email_campagna"', 'name: "lead_da_richiamare"');
    expect(b).toMatch(/status:\s*"draft"/);
  });

  it("nessuno strumento di questo file invia o pubblica davvero (niente invia/pubblica/send nei handler)", () => {
    // Il file intero: nessuna chiamata a funzioni di invio/pubblicazione reali.
    expect(testo).not.toMatch(/funzioneInterna\(|funzioneComeUtente\(|sendEmailUnified|social-publish/);
  });

  it("preventivi_in_scadenza guarda solo i preventivi inviati (status 'inviata'), non le bozze né gli scaduti", () => {
    const b = blocco("async function trovaPreventiviInScadenza", "export const MARKETING_VENDITA_TOOLS");
    expect(b).toMatch(/eq\("status", "inviata"\)/);
  });

  it("riepilogo_campagne e performance_canali ripetono il filtro company_id anche nelle query con .in(...) sugli id già filtrati", () => {
    const riepilogo = blocco('name: "riepilogo_campagne"', 'name: "lead_meta_ricevuti"');
    // Le due query con .in(idsMeta/idsContatti...) devono comunque avere eq("company_id"
    const occorrenzeCompanyId = (riepilogo.match(/\.eq\("company_id", company\.id\)/g) ?? []).length;
    expect(occorrenzeCompanyId).toBeGreaterThanOrEqual(3); // campagne + lead + opportunità

    const canali = blocco('name: "performance_canali"', 'name: "bozza_email_campagna"');
    const occorrenzeCanali = (canali.match(/\.eq\("company_id", company\.id\)/g) ?? []).length;
    expect(occorrenzeCanali).toBeGreaterThanOrEqual(2); // contatti + opportunità
  });

  it("rapporto_vendite filtra company_id in ogni chiamata a conta()", () => {
    const b = blocco('name: "rapporto_vendite"', 'name: "prossime_azioni"');
    expect(b).toMatch(/\.eq\("company_id", company\.id\)\.gte\("created_at", dal\)/);
    // Le 4 tabelle della funzione conta() passano tutte per lo stesso base query, filtrato una sola volta.
    expect(b).toMatch(/conta\("marketing_contacts"/);
    expect(b).toMatch(/conta\("quotes"/);
    expect(b).toMatch(/conta\("appointments"/);
    expect(b).toMatch(/conta\("marketing_opportunities"/);
  });

  it("lead_da_richiamare/follow_up_dovuti/preventivi_in_scadenza escludono le righe cancellate dove la colonna esiste", () => {
    expect(blocco("async function trovaLeadDaRichiamare", "async function trovaFollowUpDovuti")).toMatch(/is\("deleted_at", null\)/);
    expect(blocco("async function trovaFollowUpDovuti", "async function trovaPreventiviInScadenza")).toMatch(/is\("deleted_at", null\)/);
  });

  it("prossime_azioni non chiama nessuna RPC/funzione esterna: solo le tre ricerche già provate altrove", () => {
    const b = blocco('name: "prossime_azioni"', "");
    expect(b).not.toMatch(/\.rpc\(|funzioneInterna|funzioneComeUtente/);
    expect(b).toMatch(/trovaLeadDaRichiamare\(/);
    expect(b).toMatch(/trovaFollowUpDovuti\(/);
    expect(b).toMatch(/trovaPreventiviInScadenza\(/);
  });
});
