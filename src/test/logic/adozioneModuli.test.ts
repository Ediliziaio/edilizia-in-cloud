/**
 * Lotto 7 (adozione, 08/12/2026): l'anteprima su dati finti, la libreria di settore e la sua copia di
 * scorta nel codice.
 *
 * Il guardiano vero di questo file è l'ultimo blocco: la libreria sta nel database (migrazione
 * 20290826160000) e i codici dei modelli devono restare gli stessi del codice, o la copia di scorta
 * propone modelli che la libreria non ha — e nessuno se ne accorge finché la tabella non si legge più.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  FASI_ANTEPRIMA, NOMI_BLOCCHI, campiFuoriDallaStampa, datiFintiModulo, righeAnteprimaPdf, valoriFintiModulo,
} from "@/lib/campo/anteprimaModulo";
import {
  PRESET_RAPPORTINO, PRESET_VERBALE, SETTORI_AZIENDA, presetDelSettore, presetPerSettore,
} from "@/lib/campo/moduliPreset";
import { SCHEMA_COME_OGGI, chiaveValore, type CampoModulo, type ModuloSchema } from "../../../supabase/functions/_shared/moduliCantiere";

const campo = (p: Partial<CampoModulo> = {}): CampoModulo => ({
  chiave: "pezzi", etichetta: "Pezzi posati", tipo: "number", obbligatorio: false,
  chi: "tutti", ditte: "tutti", quando: "sempre", livello: "rapportino", stampa: "interno", ...p,
});
const schema = (campi: CampoModulo[]): ModuloSchema => ({ ...SCHEMA_COME_OGGI, campi });

describe("anteprima: dati finti", () => {
  it("dà un valore plausibile per ogni tipo", () => {
    const campi = [
      campo({ chiave: "t", tipo: "text" }), campo({ chiave: "ta", tipo: "textarea" }),
      campo({ chiave: "n", tipo: "number", unita: "pz" }), campo({ chiave: "d", tipo: "date" }),
      campo({ chiave: "s", tipo: "select", opzioni: ["A", "B"] }),
      campo({ chiave: "m", tipo: "multiselect", opzioni: ["A", "B", "C"] }),
      campo({ chiave: "b", tipo: "boolean" }),
    ];
    const v = datiFintiModulo(campi);
    expect(v.t).toBe("Esempio");
    expect(typeof v.ta).toBe("string");
    expect(v.n).toBe(8);
    expect(v.d).toBe("2027-03-18");
    expect(v.s).toBe("A");
    expect(v.m).toEqual(["A", "B"]);
    expect(v.b).toBe(true);
  });
  it("un campo per fase si ripete su ogni fase, uno di rapportino no", () => {
    const v = datiFintiModulo([campo({ chiave: "pz", livello: "fase" }), campo({ chiave: "nota", tipo: "text" })]);
    expect(Object.keys(v).sort()).toEqual([
      "nota",
      chiaveValore("pz", FASI_ANTEPRIMA[0].id),
      chiaveValore("pz", FASI_ANTEPRIMA[1].id),
    ].sort());
  });
  it("è deterministica: due anteprime di seguito sono uguali", () => {
    const s = schema([campo({ chiave: "pz", livello: "fase" }), campo({ chiave: "nota", tipo: "textarea" })]);
    expect(valoriFintiModulo(s)).toEqual(valoriFintiModulo(s));
  });
  it("non scrive niente: il modulo non conosce il database", () => {
    const sorgente = readFileSync(resolve(__dirname, "../../lib/campo/anteprimaModulo.ts"), "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
    // L'unico «supabase» ammesso è il percorso dello schema condiviso: nessun client, nessuna rete.
    expect(sorgente).not.toMatch(/@\/integrations\/supabase|createClient|\.rpc\(|\.from\(/);
    expect(sorgente).not.toMatch(/Math\.random|new Date\(/);
  });
});

describe("anteprima: come esce nel PDF", () => {
  const s = schema([
    campo({ chiave: "mai", etichetta: "Solo in app", tipo: "text", stampa: "mai" }),
    campo({ chiave: "interno", etichetta: "Interno", tipo: "text", stampa: "interno" }),
    campo({ chiave: "cliente", etichetta: "Per il cliente", tipo: "text", stampa: "cliente" }),
    campo({ chiave: "pz", etichetta: "Pezzi", livello: "fase", stampa: "cliente" }),
  ]);
  it("la copia del cliente non porta l'interno, e «mai» non esce mai", () => {
    const etichette = (d: "interno" | "cliente") => righeAnteprimaPdf(s, d).flatMap(r => r.valori.map(v => v.etichetta));
    expect(etichette("interno")).toContain("Interno");
    expect(etichette("cliente")).not.toContain("Interno");
    expect(etichette("interno")).not.toContain("Solo in app");
    expect(etichette("cliente")).not.toContain("Solo in app");
  });
  it("i campi per fase vengono raggruppati per fase", () => {
    const righe = righeAnteprimaPdf(s, "cliente");
    expect(righe.map(r => r.fase)).toEqual([undefined, ...FASI_ANTEPRIMA.map(f => f.nome)]);
  });
  it("conta i campi che non escono mai dal gestionale", () => expect(campiFuoriDallaStampa(s)).toBe(1));
  it("un modulo senza campi non inventa righe", () => expect(righeAnteprimaPdf(SCHEMA_COME_OGGI, "interno")).toEqual([]));
  it("i nomi delle parti ci sono tutti", () =>
    expect(Object.keys(NOMI_BLOCCHI).sort()).toEqual(["avanzamento", "fasi", "foto", "materiali", "mezzi", "straordinario"]));
});

describe("modelli per settore", () => {
  it("mette in testa il modello del settore dichiarato", () => {
    expect(presetPerSettore(PRESET_RAPPORTINO, "fotovoltaico")[0].id).toBe("fotovoltaico");
    expect(presetPerSettore(PRESET_RAPPORTINO, "infissi")[0].id).toBe("serramenti");
  });
  it("senza settore, o con un settore senza modello, l'ordine della libreria non cambia", () => {
    expect(presetPerSettore(PRESET_RAPPORTINO, null).map(p => p.id)).toEqual(PRESET_RAPPORTINO.map(p => p.id));
    expect(presetPerSettore(PRESET_RAPPORTINO, "mestiere_che_non_esiste")[0].id).toBe("edile");
  });
  it("ogni settore dell'anagrafica ha un modello di rapportino da proporre", () => {
    for (const s of SETTORI_AZIENDA) expect(presetDelSettore(PRESET_RAPPORTINO, s), s).toBeTruthy();
  });
});

describe("la copia di scorta e la libreria dicono le stesse cose", () => {
  const sql = readFileSync(
    resolve(__dirname, "../../../supabase/migrations/20290826160000_moduli_cantiere_libreria_proposta.sql"), "utf8");
  const settori = readFileSync(resolve(__dirname, "../../../supabase/migrations/20291213214000_modelli_rapportino_interventi.sql"), "utf8");
  const profili = readFileSync(resolve(__dirname, "../../../supabase/migrations/20300203102000_profili_operativi.sql"), "utf8");
  const codiciSql = [...[sql, settori, profili].join("\n").matchAll(/^\('([a-z0-9_]+)',\s*'(rapportino|verbale)'/gm)].map(m => ({ codice: m[1], tipo: m[2] }));

  it("le migrazioni inseriscono venti modelli", () => expect(codiciSql).toHaveLength(20));
  it("ogni modello della libreria ha la sua copia di scorta, e viceversa", () => {
    const scorta = [...PRESET_RAPPORTINO.map(p => ({ codice: p.id, tipo: "rapportino" })),
                    ...PRESET_VERBALE.map(p => ({ codice: p.id, tipo: "verbale" }))];
    expect([...codiciSql].sort((a, b) => a.codice.localeCompare(b.codice)))
      .toEqual([...scorta].sort((a, b) => a.codice.localeCompare(b.codice)));
  });
  it("la proposta e la copia restano chiuse a chi non può decidere", () => {
    expect(sql).toMatch(/revoke all on function public\.modulo_cantiere_proposta\(uuid\) from public, anon/);
    expect(sql).toMatch(/can_edit_settings_orders/);
    expect(sql).toMatch(/admin_ha_uno_di\(array\['can_manage_admins'\]\)/);
    const copia = readFileSync(
      resolve(__dirname, "../../../supabase/migrations/20290826160100_moduli_cantiere_copia_fra_aziende.sql"), "utf8");
    expect(copia).toMatch(/admin_ha_uno_di\(array\['can_manage_companies'\]\)/);
    expect(copia).toMatch(/admin_azienda_consentita/);
    // Mai una sovrascrittura in silenzio: senza p_sovrascrivi il server si ferma con 23505.
    expect(copia).toMatch(/not coalesce\(p_sovrascrivi, false\)[\s\S]{0,200}23505/);
    expect(copia).toMatch(/admin_audit_log/);
  });
});
