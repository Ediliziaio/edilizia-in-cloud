import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { motivoNegato, nomePermesso } from "../../../supabase/functions/platform-mcp/permessiStrumenti";

const leggi = (p: string) => readFileSync(p, "utf8");
const migrazione = leggi("supabase/migrations/20291218120000_mcp_preventivi_piu_liberi.sql");
const azienda = leggi("supabase/functions/platform-mcp/aziendaTools.ts");
const indice = leggi("supabase/functions/platform-mcp/index.ts");
const avviso = leggi("supabase/functions/platform-mcp/avvisoProposta.ts");

describe("Assistente AI: preventivi più liberi (18/12/2026)", () => {
  it("fotovoltaico: componenti liberi, quantità decimali, prezzo deciso e a corpo", () => {
    const fv = migrazione.slice(migrazione.indexOf("function public.mcp_bozza_fotovoltaico"), migrazione.indexOf("function public.mcp_bozza_intervento"));
    expect(fv).toContain("security invoker");
    expect(fv).toContain("nullif(r->>'articolo_id','') is null");
    expect(fv).toContain("'prezzo_vendita_manuale',corpo");
    expect(fv).toContain("prezzo_libero");
    // Pannelli, inverter e accumuli restano del catalogo e a pezzi interi.
    expect(fv).toContain("not in ('wallbox','ottimizzatore','struttura','cavi','altro')");
    expect(fv).toContain("articolo.categoria_fv in ('pannello','inverter','accumulo') and q <> trunc(q)");
    // I consumi restano obbligatori per un impianto nuovo.
    expect(fv).toContain("leggero := intervento in ('componenti','manutenzione')");
    // Stessi requisiti di accesso di prima.
    for (const k of ["can_view_preventivi", "can_edit_preventivi", "can_view_marketing_opportunities", "can_edit_marketing_opportunities", "can_view_settings_pricing", "utente_sola_lettura", "get_effective_company_id", "modulo_fotovoltaico_attivo"]) {
      expect(fv).toContain(k);
    }
  });

  it("serramenti: la voce senza tipologia va tra i servizi, l'infisso resta con misure", () => {
    const sr = migrazione.slice(migrazione.indexOf("function public.mcp_bozza_intervento"));
    expect(sr).toContain("insert into public.sr_servizi_progetto");
    expect(sr).toContain("where nullif(trim(r->>'tipologia'),'') is null");
    expect(sr).toContain("where nullif(trim(r->>'tipologia'),'') is not null");
    expect(sr).toContain("only_assigned");
  });

  it("le funzioni restano chiuse ad anon e i limiti hanno tre messaggi", () => {
    expect(migrazione).toContain("revoke all on function public.mcp_bozza_fotovoltaico(uuid,jsonb) from public,anon");
    expect(migrazione).toContain("revoke all on function public.mcp_bozza_intervento(uuid,text,jsonb,text,text,text,numeric,jsonb) from public,anon");
    for (const m of ["Troppe chiamate in un minuto", "Limite giornaliero di chiamate raggiunto", "Limite giornaliero di azioni con conferma raggiunto"]) {
      expect(migrazione).toContain(m);
    }
  });

  it("lo schema del fotovoltaico non pretende più consumi né articolo_id", () => {
    const da = azienda.indexOf('name:"crea_preventivo_fotovoltaico"') >= 0 ? azienda.indexOf('name:"crea_preventivo_fotovoltaico"') : azienda.indexOf('name: "crea_preventivo_fotovoltaico"');
    expect(da).toBeGreaterThan(0);
    const pezzo = azienda.slice(da, da + 6000);
    expect(pezzo).toContain('required:["modello","cliente_nome","indirizzo","archetipo","iva","componenti"]');
    expect(pezzo).toContain('required:["quantita","prezzo_unitario"]');
    expect(pezzo).toContain("prezzo_finale");
    expect(pezzo).toContain("prezzo_libero");
  });
});

describe("Assistente AI: permessi leggibili e avviso a chi approva (18/12/2026)", () => {
  it("il permesso mancante ha il nome che si legge nell'app", () => {
    expect(nomePermesso("can_edit_marketing_opportunities")).toBe("Opportunità — modificare");
    expect(nomePermesso("can_view_orders")).toBe("Commesse — vedere");
    expect(nomePermesso("importi")).toBe("Venduto e importi");
    const attore = { admin: false, ruolo: "company_staff", permessi: { can_view_orders: false } } as never;
    const motivo = motivoNegato(attore, "lista_commesse", false) ?? "";
    expect(motivo).not.toMatch(/can_[a-z_]+/);
  });

  it("la proposta in coda avvisa gli amministratori, una volta sola e senza argomenti", () => {
    expect(indice).toContain("if (coda.cached !== true)");
    expect(indice.indexOf("avvisaPropostaInAttesa(admin")).toBeLessThan(indice.indexOf("L'amministratore è stato avvisato adesso"));
    expect(avviso).toContain('rpc("mcp_e_admin_azienda"');
    expect(avviso).toContain("PAGINA_DA_APPROVARE");
    expect(avviso).not.toContain("args");
  });
});
