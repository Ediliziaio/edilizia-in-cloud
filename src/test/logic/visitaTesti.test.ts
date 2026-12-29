import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import ro from "@/lib/campo/lingua/dizionari/ro?dizionario";
import sq from "@/lib/campo/lingua/dizionari/sq?dizionario";
import arMA from "@/lib/campo/lingua/dizionari/arMA?dizionario";
import arEG from "@/lib/campo/lingua/dizionari/arEG?dizionario";
import de from "@/lib/campo/lingua/dizionari/de?dizionario";
import fr from "@/lib/campo/lingua/dizionari/fr?dizionario";
import en from "@/lib/campo/lingua/dizionari/en?dizionario";
import es from "@/lib/campo/lingua/dizionari/es?dizionario";
import { DEFAULT_PERMISSIONS } from "@/components/users/permissionsDefaults";
import { FRASI_RIEPILOGO, riepilogoPersona } from "@/lib/visita/riepilogo";

const SQL = readFileSync("docs/migrazioni-proposte/20300202100000_vedi_come_persona.sql", "utf8");
const daFile = ["FasciaVisita", "FinestraVediCome", "RegistroVisite"].flatMap((f) =>
  [...readFileSync(`src/components/visita/${f}.tsx`, "utf8").matchAll(/\bt\("((?:[^"\\]|\\.)*)"/g)].map((m) => m[1]));
const motivi = [...SQL.matchAll(/return '((?:[^']|'')+)';/g)].map((m) => m[1].replaceAll("''", "'"));

it.each(Object.entries({ ro, sq, arMA, arEG, de, fr, en, es }))("«Vedi come» è tradotto: %s", (_lingua, dizionario) => {
  expect(motivi.length).toBeGreaterThan(6);
  for (const frase of [...daFile, ...motivi, ...FRASI_RIEPILOGO, "Può", "Non può", "Vedi come"]) expect(dizionario[frase], frase).toBeTruthy();
});

describe("il riepilogo dice quello che i permessi danno", () => {
  const con = (p: object) => riepilogoPersona("company_staff", { ...DEFAULT_PERMISSIONS, ...p }, []);
  it("commesse senza costi", () => {
    const r = con({ can_view_orders: true, can_edit_orders: true, can_view_order_amounts: false });
    expect(r.puo).toEqual(expect.arrayContaining(["Vede tutte le commesse", "Crea e modifica le commesse"]));
    expect(r.nonPuo).toEqual(expect.arrayContaining(["Non vede venduto e importi", "Non vede i costi", "Non vede i margini"]));
  });
  it("chi gestisce gli acquisti vede i costi", () => expect(con({ can_manage_purchasing: true }).puo).toContain("Vede i costi"));
  it("sola lettura toglie la modifica", () => {
    const r = con({ can_view_orders: true, can_edit_orders: true, sola_lettura: true });
    expect(r.nonPuo).toEqual(expect.arrayContaining(["Non modifica le commesse", "Guarda soltanto: non può cambiare i dati"]));
  });
  it("operaio e subappaltatore usano l'app Lavori", () => {
    expect(riepilogoPersona("employee", null, []).puo[0]).toContain("app Lavori");
    expect(riepilogoPersona("subcontractor", null, []).nonPuo).toContain("Non entra nel gestionale dell'ufficio");
  });
  it("senza permessi lo dice", () => expect(riepilogoPersona("company_staff", null, []).puo).toEqual([]));
});
