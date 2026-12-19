/**
 * Dashboard Studio — tappa 5: metriche commerciali del catalogo e ricette pronte.
 *
 * Caso di prova del capitolato: 100 contatti, 30 appuntamenti fissati, 24 svolti,
 * 6 contratti, 1.000 € di spesa → costo per contatto 10, fissaggio 30%, show rate 80%,
 * chiusura 25%, contatto→contratto 6%, costo per contratto 166,67.
 * Qui si compone con le formule delle ricette e col motore del builder, senza formule a mano.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { calcolaFormula, controllaFormula, leggiFormula } from "@/lib/dashboardBuilder/formulaEngine";
import {
  METRICHE_COMMERCIALI,
  REGISTRO_METRICHE,
  confrontabile,
  definizioneMetrica,
  esitoVariazione,
  nomeMetrica,
  seguePeriodo,
} from "@/lib/dashboardBuilder/metricRegistry";
import {
  ALL_RECIPES,
  CATEGORIA_COMMERCIALE,
  RECIPE_CATEGORIES,
  RICETTE_COMMERCIALI,
  categorieRicette,
  metricheDellaRicetta,
  ricettaDisponibile,
  ricetteCommerciali,
} from "@/lib/dashboardBuilder/widgetRecipes";
import { tassiCommerciali } from "@/lib/kpi/definizioniComuni";

const NUOVE = ["ad_spend", "contracts_signed", "contracts_value", "appointments_booked"];
const ATTIVE_OGGI = new Set(Object.keys(REGISTRO_METRICHE).filter((id) => !NUOVE.includes(id)));
const ATTIVE_DOPO = new Set([...ATTIVE_OGGI, ...NUOVE]);

const SQL = readFileSync(resolve(process.cwd(), "docs/dashboard-builder/tappa5_metriche_catalogo.sql"), "utf8");

const formulaDi = (titolo: string): string => {
  const r = RICETTE_COMMERCIALI.find((x) => x.defaultConfig?.title === titolo);
  if (!r?.defaultConfig?.formula) throw new Error(`manca la ricetta calcolata «${titolo}»`);
  return r.defaultConfig.formula;
};
const calcola = (titolo: string, valori: Record<string, number | null>) =>
  calcolaFormula(leggiFormula(formulaDi(titolo)), valori);

describe("caso commerciale 100 / 30 / 24 / 6 / 1.000 € con le ricette pronte", () => {
  // Nel caso del capitolato i 30 fissati sono anche i 30 in calendario nel periodo.
  const valori = {
    leads_new: 100,
    appointments_booked: 30,
    appointments_count: 30,
    appointments_completed: 24,
    contracts_signed: 6,
    contracts_value: 90000,
    ad_spend: 1000,
  };

  it("dà i sei numeri del capitolato", () => {
    expect(calcola("Costo per contatto", valori)).toBe(10);
    expect(calcola("Tasso di fissaggio", valori)).toBe(30);
    expect(calcola("Show rate", valori)).toBe(80);
    expect(calcola("Tasso di chiusura", valori)).toBe(25);
    expect(calcola("Contratti ogni 100 contatti", valori)).toBe(6);
    expect(calcola("Costo per contratto", valori)).toBeCloseTo(166.67, 2);
  });

  it("valore medio e ritorno sulla spesa", () => {
    expect(calcola("Valore medio del contratto", valori)).toBe(15000);
    expect(calcola("Ritorno sulla spesa pubblicitaria (ROAS)", valori)).toBe(90);
  });

  it("coincide con le definizioni comuni (tassiCommerciali)", () => {
    const t = tassiCommerciali({
      lead: valori.leads_new,
      appuntamentiFissati: valori.appointments_booked,
      appuntamentiSvolti: valori.appointments_completed,
      contratti: valori.contracts_signed,
      valoreContratti: valori.contracts_value,
      spesa: valori.ad_spend,
    });
    expect(calcola("Costo per contatto", valori)).toBe(t.costoPerLead);
    expect(calcola("Tasso di fissaggio", valori)).toBe(t.tassoFissaggio);
    expect(calcola("Show rate", valori)).toBe(t.showRate);
    expect(calcola("Tasso di chiusura", valori)).toBe(t.tassoChiusura);
    expect(calcola("Contratti ogni 100 contatti", valori)).toBe(t.conversioneLeadContratto);
    expect(calcola("Costo per contratto", valori)).toBe(t.costoPerContratto);
    expect(calcola("Valore medio del contratto", valori)).toBe(t.ticketMedio);
    expect(calcola("Ritorno sulla spesa pubblicitaria (ROAS)", valori)).toBe(t.roas);
  });

  it("divisore zero o dato mancante = nessun dato, mai 0", () => {
    // Nessuna spesa registrata: il database risponde null, e il costo non è «0 €».
    expect(calcola("Costo per contatto", { ...valori, ad_spend: null })).toBeNull();
    expect(calcola("Costo per contratto", { ...valori, ad_spend: null })).toBeNull();
    expect(calcola("Ritorno sulla spesa pubblicitaria (ROAS)", { ...valori, ad_spend: null })).toBeNull();
    // Nessun contatto, nessun contratto, nessun appuntamento: i rapporti non esistono.
    expect(calcola("Costo per contatto", { ...valori, leads_new: 0 })).toBeNull();
    expect(calcola("Tasso di fissaggio", { ...valori, leads_new: 0 })).toBeNull();
    expect(calcola("Costo per contratto", { ...valori, contracts_signed: 0 })).toBeNull();
    expect(calcola("Valore medio del contratto", { ...valori, contracts_signed: 0 })).toBeNull();
    expect(calcola("Show rate", { ...valori, appointments_count: 0 })).toBeNull();
    expect(calcola("Tasso di chiusura", { ...valori, appointments_completed: 0 })).toBeNull();
    // Zero contratti su contatti veri è uno zero vero.
    expect(calcola("Contratti ogni 100 contatti", { ...valori, contracts_signed: 0 })).toBe(0);
  });
});

describe("definizioni delle metriche nuove", () => {
  it("ci sono tutte e quattro, complete, e non sono doppioni del registro", () => {
    expect(Object.keys(METRICHE_COMMERCIALI).sort()).toEqual([...NUOVE].sort());
    for (const id of NUOVE) {
      expect(REGISTRO_METRICHE[id], `${id} nel registro`).toBe(METRICHE_COMMERCIALI[id]);
      const d = definizioneMetrica(id);
      expect(d, id).toBeTruthy();
      expect(d!.id).toBe(id);
      expect(d!.significato.length).toBeGreaterThan(20);
      expect(d!.formula.length).toBeGreaterThan(20);
      expect(d!.fonte.length).toBeGreaterThan(5);
      expect(d!.natura).toBe("flusso");
      expect(d!.dataRiferimento, id).toBeTruthy();
      expect(d!.filtri, id).toEqual(["period"]);
      expect(d!.limiti?.length ?? 0, id).toBeGreaterThan(0);
      expect(d!.dettaglio?.href, id).toMatch(/^\/azienda\//);
      expect(seguePeriodo(id)).toBe(true);
      expect(confrontabile(id)).toBe(true);
    }
  });

  it("nome a schermo, unità e direzione", () => {
    expect(nomeMetrica("ad_spend", "nome del catalogo")).toBe("Spesa pubblicitaria");
    expect(nomeMetrica("contracts_signed")).toBe("Contratti firmati");
    expect(nomeMetrica("contracts_value")).toBe("Valore dei contratti firmati");
    expect(nomeMetrica("appointments_booked")).toBe("Appuntamenti fissati");
    expect(definizioneMetrica("ad_spend")!.unita).toBe("euro");
    expect(definizioneMetrica("contracts_value")!.unita).toBe("euro");
    expect(definizioneMetrica("contracts_signed")!.unita).toBe("numero");
    expect(definizioneMetrica("appointments_booked")!.unita).toBe("numero");
    // La spesa che sale non è una buona notizia; i contratti sì.
    expect(esitoVariazione("ad_spend", 20)).toBe("peggio");
    expect(esitoVariazione("ad_spend", -20)).toBe("meglio");
    expect(esitoVariazione("contracts_signed", 20)).toBe("meglio");
    expect(esitoVariazione("appointments_booked", -20)).toBe("peggio");
  });

  it("le metriche già attive rispondono come prima", () => {
    expect(nomeMetrica("revenue_total", "Fatturato totale")).toBe("Valore commesse acquisite");
    expect(nomeMetrica("inventata", "Nome del catalogo")).toBe("Nome del catalogo");
    expect(definizioneMetrica("inventata")).toBeNull();
  });
});

describe("ricette commerciali: compaiono solo se il catalogo le sa servire", () => {
  it("non stanno nelle ricette di sempre", () => {
    const titoli = new Set(ALL_RECIPES.map((r) => r.defaultConfig?.title));
    for (const r of RICETTE_COMMERCIALI) expect(titoli.has(r.defaultConfig?.title), r.label).toBe(false);
    expect(RECIPE_CATEGORIES.some((c) => c.id === CATEGORIA_COMMERCIALE.id)).toBe(false);
    for (const r of ALL_RECIPES) for (const m of metricheDellaRicetta(r)) expect(NUOVE, r.label).not.toContain(m);
  });

  it("ogni ricetta legge almeno una metrica, e tutte esistono dopo la tappa 5", () => {
    for (const r of RICETTE_COMMERCIALI) {
      const usate = metricheDellaRicetta(r);
      expect(usate.length, r.label).toBeGreaterThan(0);
      for (const m of usate) expect(ATTIVE_DOPO.has(m), `${r.label}: ${m}`).toBe(true);
      const f = r.defaultConfig?.formula;
      if (f) {
        expect(r.defaultConfig?.metric, r.label).toBeUndefined();
        expect(controllaFormula(f, ATTIVE_DOPO).ok, f).toBe(true);
      }
    }
  });

  it("col catalogo di oggi resta solo ciò che non usa le metriche nuove", () => {
    const oggi = ricetteCommerciali(ATTIVE_OGGI);
    expect(oggi.map((r) => r.defaultConfig?.title)).toEqual(["Show rate"]);
    for (const r of oggi) for (const m of metricheDellaRicetta(r)) expect(NUOVE).not.toContain(m);
    // Catalogo non ancora letto: nessuna ricetta commerciale, per non proporre widget in errore.
    expect(ricetteCommerciali(undefined)).toEqual([]);
  });

  it("basta una metrica mancante per togliere la ricetta", () => {
    const senzaSpesa = new Set([...ATTIVE_DOPO].filter((m) => m !== "ad_spend"));
    const titoli = ricetteCommerciali(senzaSpesa).map((r) => r.defaultConfig?.title);
    expect(titoli).not.toContain("Spesa pubblicitaria");
    expect(titoli).not.toContain("Costo per contatto");
    expect(titoli).not.toContain("Costo per contratto");
    expect(titoli).not.toContain("Ritorno sulla spesa pubblicitaria (ROAS)");
    expect(titoli).toContain("Tasso di chiusura");
    expect(titoli).toContain("Tasso di fissaggio");
    const costo = RICETTE_COMMERCIALI.find((r) => r.defaultConfig?.title === "Costo per contratto")!;
    expect(ricettaDisponibile(costo, senzaSpesa)).toBe(false);
    expect(ricettaDisponibile(costo, ATTIVE_DOPO)).toBe(true);
    expect(ricettaDisponibile(costo, undefined)).toBe(true);
  });

  it("dopo la tappa 5 ci sono tutte, in una categoria subito dopo le vendite", () => {
    expect(ricetteCommerciali(ATTIVE_DOPO)).toHaveLength(RICETTE_COMMERCIALI.length);
    const cat = categorieRicette(ATTIVE_DOPO);
    const i = cat.findIndex((c) => c.id === CATEGORIA_COMMERCIALE.id);
    expect(i).toBe(cat.findIndex((c) => c.id === "rec_sales") + 1);
    expect(cat[i].items).toHaveLength(RICETTE_COMMERCIALI.length);
    for (const nome of ["Costo per contatto", "Tasso di fissaggio", "Show rate", "Tasso di chiusura", "Costo per contratto"]) {
      expect(cat[i].items.map((r) => r.defaultConfig?.title)).toContain(nome);
    }
  });

  it("le categorie di sempre perdono le ricette su metriche spente, come in tavolozza", () => {
    const cat = categorieRicette(ATTIVE_OGGI);
    for (const c of cat) for (const r of c.items) for (const m of metricheDellaRicetta(r)) expect(ATTIVE_OGGI.has(m), `${r.label}: ${m}`).toBe(true);
    // «Team & Personale» usa solo metriche spente: sparisce intera.
    expect(cat.some((c) => c.id === "rec_team")).toBe(false);
    // Senza catalogo non si filtra niente e non si aggiunge niente.
    expect(categorieRicette(undefined).map((c) => c.id)).toEqual(RECIPE_CATEGORIES.map((c) => c.id));
  });
});

describe("l'SQL della tappa 5 e il client dicono la stessa cosa", () => {
  it("sta fuori da supabase/migrations e ha un ramo e una riga di catalogo per ogni metrica", () => {
    // Il file in docs/ resta il documento della prova: la migrazione vera è 20291220213000.
    expect(SQL).toContain("Questo file resta come documento della prova.");
    const catalogo = SQL.slice(SQL.indexOf("INSERT INTO public.metric_catalog"));
    for (const id of NUOVE) {
      expect(SQL, id).toMatch(new RegExp(`ELSIF p_metric_id (= '${id}'|IN \\([^)]*'${id}'[^)]*\\)) THEN`));
      expect(catalogo, id).toContain(`('${id}', '${definizioneMetrica(id)!.nome}',`);
    }
    expect(catalogo).toContain("ON CONFLICT (id) DO UPDATE");
    expect(SQL).toContain("REVOKE ALL ON FUNCTION public.get_metric(text,jsonb,text,text) FROM PUBLIC, anon;");
  });

  it("le scomposizioni delle ricette sono fra quelle ammesse dal catalogo", () => {
    const ammesse = (id: string): string[] => {
      const riga = new RegExp(`\\('${id}',[\\s\\S]*?ARRAY\\[[^\\]]*\\], ARRAY\\[([^\\]]*)\\]`).exec(SQL);
      if (!riga) throw new Error(`riga di catalogo di ${id} non trovata`);
      return riga[1].split(",").map((x) => x.trim().replace(/'/g, ""));
    };
    expect(ammesse("ad_spend")).toEqual(["none", "month", "source"]);
    for (const r of RICETTE_COMMERCIALI) {
      const { metric, breakdown } = r.defaultConfig ?? {};
      if (metric && breakdown) expect(ammesse(metric), r.label).toContain(breakdown);
    }
  });

  it("la spesa senza righe resta «nessun dato»: nessun COALESCE a zero sul totale", () => {
    const ramo = SQL.slice(SQL.indexOf("ELSIF p_metric_id = 'ad_spend' THEN"), SQL.indexOf("ELSIF p_metric_id IN ('contracts_signed'"));
    expect(ramo).toContain("SELECT SUM(cc.spend_amount) INTO v_value");
    expect(ramo).not.toMatch(/COALESCE\(SUM\(cc\.spend_amount\)/);
  });
});
