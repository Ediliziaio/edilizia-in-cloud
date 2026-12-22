import { describe, expect, it } from "vitest";
import { schedaLavoroAi } from "@/lib/preventivi/schedaLavoroAi";

describe("scheda del lavoro per Silvio", () => {
  it("manda solo i campi pieni, in parole", () => {
    const testo = schedaLavoroAi("tetti", {
      immobile_tipo: "villa", immobile_superficie_mq: 132.5, numero_falde: 2, pendenza_pct: null, perimetro_ml: 0, amianto: true,
      immobile_anno: 1975, immobile_piani: 2, tipo_intervento: "altro",
    });
    expect(testo).toContain("Superficie della copertura: 132,5 m²");
    expect(testo).toContain("Numero di falde: 2");
    expect(testo).toContain("Amianto o eternit presente: sì");
    expect(testo).toContain("Anno di costruzione: 1975");
    expect(testo).toContain("Piani dell'immobile: 2");
    expect(testo).not.toMatch(/Pendenza|Perimetro|altro|null|undefined/i);
  });
  it("piscine: la profondità non diventa mai «piani»", () => {
    const testo = schedaLavoroAi("piscine", { tipo_piscina: "skimmer", immobile_superficie_mq: 32, immobile_piani: 150 });
    expect(testo).toContain("Profondità media: 150 cm");
    expect(testo).not.toMatch(/piani/i);
  });
  it("niente codici col trattino basso", () => {
    const testo = [
      schedaLavoroAi("climatizzazione", { tipologia_impianto: "multi_split", numero_unita_interne: 3, tipo_intervento: "nuovo_impianto" }),
      schedaLavoroAi("termoidraulico", { tipo_generatore: "caldaia_condensazione", numero_terminali: 8 }),
      schedaLavoroAi("elettrico", { livello_impianto: "livello_2", numero_punti: 60 }),
      schedaLavoroAi("pavimenti", { tipo_materiale: "gres_porcellanato", immobile_tipo: "casa_indipendente" }),
    ].join("\n");
    expect(testo).not.toContain("_");
    expect(testo).toContain("Unità interne: 3");
    expect(testo).toContain("Terminali (radiatori o fan coil): 8");
  });
  it("niente dati del cliente e niente note; vuota se non c'è nulla", () => {
    const testo = schedaLavoroAi("bagni", { accessibile: false, immobile_superficie_mq: 6, note: "SEGRETO", cliente_nome: "Mario", cantiere_indirizzo: "Via Roma" });
    expect(testo).toContain("Superficie del bagno: 6 m²");
    expect(testo).not.toMatch(/SEGRETO|Mario|Via Roma|accessibile/);
    expect(schedaLavoroAi("bagni", { accessibile: false, note: "x" })).toBe("");
  });
  it("non cambia il progetto", () => {
    const progetto = Object.freeze({ numero_vani: 4, altezza_media_m: 2.7, note: "resta così" });
    expect(schedaLavoroAi("ristrutturazione", progetto)).toContain("Altezza media: 2,7 m");
    expect(progetto.note).toBe("resta così");
  });
});
