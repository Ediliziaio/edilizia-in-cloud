/**
 * Simulazioni di Silvio sulla Demo 2 (07/12/2026): ogni difetto trovato provando le domande vere
 * ha qui il suo controllo, perché non torni.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import { AREE_CARICABILI, SILVIO_TOOLS, dominiPerAree } from "../../../supabase/functions/_shared/silvioTools";
import { clienteDellaVoce } from "../../../supabase/functions/_shared/scadutoPrevisionale";

const leggi = (p: string) => readFileSync(resolve(p), "utf8");

describe("simulazioni di Silvio: le correzioni restano", () => {
  it("lo scaduto dice il nome del cliente, non «Cliente»", () => {
    expect(clienteDellaVoce("Rossi Srl", "ORD-1 · Bianchi")).toBe("Rossi Srl");
    // Le fatture dello scadenzario arrivano senza controparte: il nome sta nell'etichetta della commessa.
    expect(clienteDellaVoce("", "DEMO-2024-H023 · Studio DEMO 2024 23")).toBe("Studio DEMO 2024 23");
    expect(clienteDellaVoce(null, "ORD-1")).toBe("cliente non indicato");
    expect(clienteDellaVoce(undefined, undefined)).toBe("cliente non indicato");
  });

  it("caricando il magazzino arriva anche il suo riepilogo", () => {
    const dominio = SILVIO_TOOLS.get_warehouse_status.domain;
    expect(dominio).toBeDefined();
    expect(dominiPerAree(["magazzino"])).toContain(dominio);
  });

  it("l'area cantieri dice che lì ci sono le commesse generali", () => {
    expect(AREE_CARICABILI.cantieri.etichetta).toMatch(/commesse generali/);
    expect(dominiPerAree(["cantieri"])).toContain(SILVIO_TOOLS.commesse_generali.domain);
  });

  it("i movimenti bancari si leggono dalle colonne vere di bank_transactions", () => {
    const sql = leggi("supabase/migrations/20290823150300_silvio_lista_transazioni_colonne_vere.sql");
    const corpo = sql.slice(sql.indexOf("as $$"));
    expect(corpo).toMatch(/booking_date/);
    expect(corpo).not.toMatch(/\bt\.transaction_date\b|matched_invoice_id\s+is\s+null|from public\.bank_transactions[\s\S]*transaction_date >=/);
    expect(sql).toContain("revoke all on function public.silvio_tool_lista_transazioni(uuid, uuid, int, boolean, int) from public, anon, authenticated;");
  });

  it("la conversazione con Silvio nasce nell'azienda effettiva (anche per chi entra dall'area super admin)", () => {
    const sql = leggi("supabase/migrations/20290823150400_silvio_conversazione_azienda_effettiva.sql");
    expect(sql).toMatch(/get_effective_company_id\(\)/);
    expect(sql).toMatch(/silvio_crea_conversazione\(text\)'::regprocedure::oid/);
    expect(sql).toMatch(/commercial_raw_rpc_%s[\s\S]*commercial_rls_rpc_%s/);
    // Il corpo non nomina orders: una funzione invoker che lo fa finirebbe fra i lettori scoperti.
    const corpo = sql.slice(sql.indexOf("$corpo$"), sql.lastIndexOf("$corpo$"));
    expect(corpo).not.toMatch(/\borders\b/i);
  });

  it("lo staff ha promemoria, stato commesse e magazzino; il promemoria è solo per sé", () => {
    const contratti = leggi("supabase/functions/_shared/silvioPermissionContracts.ts");
    expect(contratti).toMatch(/crea_promemoria:\{\}/);
    expect(contratti).toMatch(/analizza_stato_commesse:\{all:\['can_view_orders'\]\}/);
    expect(contratti).toMatch(/get_warehouse_status:\{all:\['can_view_warehouse'\],adapter:true\}/);
    const adattatori = leggi("supabase/functions/_shared/silvioAuthorizedTools.ts");
    expect(adattatori).toMatch(/silvio_magazzino_utente/);
    expect(adattatori).toMatch(/sessioneUtente:true/);
    const sql = leggi("supabase/migrations/20290823150500_silvio_staff_promemoria_magazzino.sql");
    expect(sql).toMatch(/p_user_id is distinct from auth\.uid\(\)/);
    expect(sql).toMatch(/has_permission_for_company\(v_utente, 'can_view_warehouse'/);
    expect(sql).toContain("revoke all on function public.silvio_magazzino_utente(uuid, text) from public, anon;");
  });

  it("chi chiede una cosa permessa e una no riceve la parte permessa", () => {
    const chat = leggi("supabase/functions/silvio-chat/index.ts");
    expect(chat).toMatch(/lettureRiuscite>0&&scrittureRiuscite===0/);
    expect(chat).toMatch(/non rifiutare per il nome del ruolo/);
  });

  it("un utente non è «ristretto» dalle aziende di cui non fa parte (app di campo)", () => {
    const sql = leggi("supabase/migrations/20290823150600_commercial_ristretto_solo_aziende_proprie.sql");
    const corpo = sql.slice(sql.indexOf("as $function$"));
    // L'ultimo giro su tutte le aziende vale solo senza utente verificato.
    expect(corpo).toMatch(/IF actor IS NULL AND EXISTS\(SELECT 1 FROM public\.companies c WHERE EXISTS/);
    expect(corpo).not.toMatch(/IF actor IS NULL OR NOT private\.commercial_admin\(actor,company\) THEN RETURN true;END IF;\s*END LOOP;\s*END IF;/);
    // Il controllo sulle aziende di cui si è membri resta.
    expect(corpo).toMatch(/commercial_member\(actor,c\.id\) AND NOT private\.commercial_admin\(actor,c\.id\)/);
  });

  it("nelle aziende con regole commerciali i non titolari usano campo, call center e clienti", () => {
    const sql = leggi("supabase/migrations/20290823150700_commercial_ristretti_aiuti_su_di_se.sql");
    for (const f of ["campo_mie_squadre()", "_solo_ufficio()", "puo_vedere_clienti(uuid)", "callcenter_operatori_ammessi(uuid, uuid)"]) {
      expect(sql).toContain(`'public.${f}'`);
    }
    // I contatti si aprono solo col controllo sull'azienda; chi scrive per altri resta chiuso.
    expect(sql).toMatch(/account_della_azienda\(auth\.uid\(\), p_company_id\)/);
    expect(sql).toMatch(/account_della_azienda\(auth\.uid\(\), h\.company_id\)/);
    expect(sql).not.toMatch(/'public\.campo_notifica/);
    expect(sql).toMatch(/revoke all on function %s from public, anon/);
  });

  it("le operazioni di campo funzionano anche per i ristretti, senza aprire gli aiuti all'API", () => {
    const sql = leggi("supabase/migrations/20290823150800_campo_ristretti_passaggi_interni.sql");
    const codice = sql.slice(sql.indexOf("do $m$"));
    // Gli aiuti chiusi passano da private (non esposto dall'API), mai da un grant sul pubblico.
    expect(codice).toMatch(/create or replace function private\.%I\(%s\)/);
    expect(codice).not.toMatch(/grant execute on function public\./);
    expect(codice).toMatch(/revoke all on function private\.%I\(%s\) from public, anon/);
    // Solo le funzioni di campo, e per chi scrive si va al corpo ufficiale.
    expect(codice).toMatch(/\^\(campo_\|note_cantiere_\|ordine_servizio_\|mezzo_da_codice\$\|mezzi_inventario_\|verbali_\)/);
    expect(codice).toMatch(/pp\.provolatile = 'v'/);
    expect(codice).toMatch(/private\.commercial_raw_rpc_%s\(/);
  });

  it("la mappa dello storico cantieri legge solo colonne di orders permesse al browser", () => {
    const sql = leggi("supabase/migrations/20290823150900_mappa_storico_cantieri_colonne_leggibili.sql");
    const corpo = sql.slice(sql.indexOf("as $$"));
    // `o.*` su orders falliva per tutti (GRANT per colonna): il CTE candidati elenca le colonne.
    expect(corpo).not.toMatch(/select o\.\*, c\.dal/);
    expect(corpo).toMatch(/select o\.id, o\.description, o\.order_code, o\.indirizzo_lavori, o\.work_address,/);
    expect(sql).toMatch(/stable security invoker/);
  });

  it("i ristretti usano le funzioni d'ufficio senza aprire la parte vendite né gli aiuti all'API", () => {
    const sql = leggi("supabase/migrations/20290823151000_ristretti_ufficio_passaggi_interni.sql");
    const codice = sql.slice(sql.indexOf("do $m$"));
    // Passaggi interni in private, mai un grant su funzioni pubbliche.
    expect(codice).toMatch(/create or replace function private\.%I\(%s\)/);
    expect(codice).not.toMatch(/grant execute on function public\./);
    // Gli schemi esposti dall'API non si aprono; i corpi ufficiali solo dall'ingresso.
    expect(codice).toMatch(/not in \('public', 'graphql_public', 'ads_agency'/);
    expect(codice).toMatch(/f\.proname !~ '\^commercial_\(raw\|guard\)_rpc_'/);
    // Al corpo ufficiale va solo chi non tocca la parte vendite, seguendo le chiamate.
    expect(codice).toMatch(/for i in 1\.\.6 loop/);
    expect(codice).toMatch(/marketing_\|appointment\|whatsapp\|commercial_\|opportunit\|pipeline\|calendar/);
    expect(codice).toMatch(/then\s+continue;/);
  });

  it("l'operaio rilegge (e quindi invia) il suo rapportino, il capocantiere quelli dei suoi cantieri", () => {
    const sql = leggi("supabase/migrations/20290823151100_rapportini_propri_e_capocantiere_leggibili.sql");
    expect(sql).toMatch(/alter policy office_financial_select on public\.campo_rapportini/);
    expect(sql).toMatch(/user_id = \(select auth\.uid\(\)\)\s+or exists/);
    expect(sql).toMatch(/oca\.is_capocantiere/);
    // La clausola d'ufficio resta identica: chi non è operaio né capocantiere vede come prima.
    expect(sql).toMatch(/private\.office_company_rights\(company_id\) ->> 'personal'/);
    expect(sql).not.toMatch(/grant select/i);
  });

  it("chi ha «Modifica magazzino» e non è legato a magazzini precisi scrive in tutti quelli dell'azienda", () => {
    const sql = leggi("supabase/migrations/20290823151200_magazzino_scrittura_senza_assegnazioni.sql");
    // Stessa regola della lettura: nessuna assegnazione nell'azienda → tutti i magazzini.
    expect(sql).toMatch(/OR NOT EXISTS\(SELECT 1 FROM public\.warehouse_assignments a JOIN public\.warehouses x ON x\.id=a\.warehouse_id/);
    expect(sql).toMatch(/x\.company_id=p_company/);
    // Chi è assegnato resta limitato; la funzione resta chiusa all'API.
    expect(sql).toMatch(/a\.warehouse_id=p_warehouse AND a\.user_id=auth\.uid\(\) AND a\.active/);
    expect(sql).toContain("REVOKE ALL ON FUNCTION public.warehouse_location_allowed_v3(uuid, uuid) FROM PUBLIC, anon, authenticated;");
  });

  it("l'analisi multi-area senza risposte dalle aree non inventa: si torna al percorso normale", () => {
    const chat = leggi("supabase/functions/silvio-chat/index.ts");
    expect(chat).toMatch(/const conRisposta =/);
    expect(chat).toMatch(/councilSynthesis = conRisposta \?/);
    const consiglio = leggi("supabase/functions/ai-council-orchestrator/index.ts");
    expect(consiglio).toMatch(/if \(!subRes\.ok/);
    expect(consiglio).toMatch(/NON inventare/);
  });
});
