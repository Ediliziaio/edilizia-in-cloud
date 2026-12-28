import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Nelle aziende con pipeline o calendari riservati il «ramo ristretto» esegue le funzioni coi
 * permessi di chi chiama: le scritture su tabelle chiuse falliscono con 42501. Il 28/12/2026 un
 * operaio non riusciva a mandare una bolla. Vedi 20300131143170 e 20300131143180.
 */
const cartella = join(process.cwd(), "supabase/migrations");
const file = readdirSync(cartella).filter((f) => f.endsWith(".sql")).sort();
const leggi = (f: string) => readFileSync(join(cartella, f), "utf8");
const prima = leggi("20300131143170_ristretti_scritture_e_annidate.sql");
const seconda = leggi("20300131143180_app_operaio_documenti_e_ditte.sql");

describe("app operaio nelle aziende col ramo ristretto", () => {
  it.each(["ddt_documento_accoda", "campo_regole_per_ordine", "mappa_mezzi_giorno", "mezzi_viaggi_elenco", "campo_mezzi_azienda", "campo_mezzi_giornata"])(
    "%s usa il corpo ufficiale", (nome) => expect(prima).toMatch(new RegExp(`\\b${nome}\\b`)),
  );

  it.each(["campo_chi_lavora", "campo_mie_fasi", "campo_squadra_rapportino"])(
    "%s non torna più incompleta", (nome) => expect(seconda).toContain(`'${nome}'`),
  );

  it("ciò che è in una pipeline o un calendario riservato resta vietato, e anon non entra", () => {
    expect(prima).toContain("commercial_ancestor_allowed");
    expect(prima).toMatch(/REVOKE ALL ON FUNCTION private\.commercial_rpc_entita_visibili[^;]*anon/i);
  });

  it("lo storico dei documenti personali lo scrive il trigger coi suoi diritti", () => {
    expect(seconda).toMatch(/ALTER FUNCTION public\.hr_documento_storicizza\(\) SECURITY DEFINER/);
  });

  it("nessuna migrazione successiva riscrive ddt_documento_accoda o lo storico alla vecchia maniera", () => {
    for (const f of file.filter((n) => n > "20300131143180_z")) {
      const sql = leggi(f);
      const storico = /create\s+or\s+replace\s+function\s+public\.hr_documento_storicizza[\s\S]*?\$[a-z_]*\$/i.exec(sql)?.[0];
      if (storico) expect(storico, f).toMatch(/security\s+definer/i);
      const bolla = /create\s+or\s+replace\s+function\s+public\.ddt_documento_accoda[\s\S]*?\$function\$[\s\S]*?\$function\$/i.exec(sql)?.[0];
      if (bolla) expect(bolla, f).not.toContain("commercial_rls_rpc_");
    }
  });

  it("l'elenco cantieri legge solo le righe di chi chiama, senza unire le viste protette", () => {
    const ultima = file.filter((n) => n >= "20300131001900").reverse().map(leggi).find((s) => /FUNCTION public\.authorization_field_sites\(/.test(s))!;
    expect(ultima).toContain("a.employee_id=ANY(mie_schede)");
    expect(ultima).toContain("a.external_team_id=ANY(mie_squadre)");
    expect(ultima).not.toMatch(/order_employees_visibili a JOIN/);
  });

  it("scanner e posizione restano permessi alle nostre pagine", () => {
    const riga = /^ {2}Permissions-Policy: .*/m.exec(readFileSync(join(process.cwd(), "public/_headers"), "utf8"))![0];
    expect(riga).toContain("camera=(self)");
    expect(riga).toContain("geolocation=(self)");
  });
});

// 28/12/2026: mandate al corpo ufficiale, queste letture mostravano le commesse riservate a chi ne è
// escluso. Il controllo sugli id ricevuti non le copre: elencano tutta l'azienda, senza nessun id.
describe("le letture di tutta l'azienda restano ristrette", () => {
  const sql = readFileSync("supabase/migrations/20300131143195_letture_azienda_di_nuovo_ristrette.sql", "utf8");
  const elenco = (sql.match(/\$elenco\$([\s\S]*?)\$elenco\$/)?.[1] ?? "").trim().split(/\s+/);

  it.each(["rapportini_costi", "manodopera_diario", "ufficio_cantieri_oggi", "ufficio_da_approvare", "piano_cantiere_avanzamenti"])(
    "%s torna filtrata",
    (nome) => expect(elenco).toContain(nome),
  );

  it("nessuna migrazione successiva le riapre", () => {
    const dopo = readdirSync("supabase/migrations").filter((f) => f.endsWith(".sql") && f > "20300131143195_letture_azienda_di_nuovo_ristrette.sql");
    for (const file of dopo) {
      const testo = readFileSync(`supabase/migrations/${file}`, "utf8");
      if (!testo.includes("commercial_raw_rpc_") || !testo.includes("commercial_rpc_entita_visibili")) continue;
      // Si riaprono solo a chi non ha nessuna commessa vietata.
      if (testo.includes("OR private.commercial_commesse_tutte_visibili(")) continue;
      expect(elenco.filter((nome) => new RegExp(`\\b${nome}\\b`).test(testo)), file).toEqual([]);
    }
  });

  it("la versione completa spetta solo a chi vede ogni commessa, e nel dubbio no", () => {
    const veloce = readFileSync("supabase/migrations/20300131170100_letture_ufficio_veloci_con_aree_riservate.sql", "utf8");
    expect(veloce).toContain("d.allowed is not true or d.values_allowed is not true");
    expect(veloce).toContain("if not coalesce(private.commercial_member(v_io,v_az),false) then return false");
    expect(veloce).toContain("if v_io is null then return false");
    const lista = (veloce.match(/\$elenco\$([\s\S]*?)\$elenco\$/)?.[1] ?? "").trim().split(/\s+/);
    expect(lista).not.toContain("fattura_ricezioni_autonome_candidati");
    expect(elenco.filter((nome) => !lista.includes(nome))).toEqual(["fattura_ricezioni_autonome_candidati"]);
  });

  it("le ricezioni si riconoscono anche con le scritture al corpo ufficiale", () => {
    expect(sql).toContain("'private.authorization_rpc_implementazioni('");
  });
});
