// Lettura del prospetto annotato di una parete e stato di fatto dalle foto. Dati inventati.
import { describe, expect, it } from "vitest";
import { leggiLetturaProspetto } from "../../../shared/planimetrie/letturaProspetto";
import { leggiStatoDiFatto } from "../../../shared/planimetrie/statoDiFatto";
import { tipoPuntoRilievoDa } from "../../../shared/planimetrie/puntiRilievo";
import { leggiProspetto, messaggiProspetto } from "../../../supabase/functions/planimetria-genera/prospetto";
import { avvisoFotoPiccola, dimensioniDaDataUrl, dimensioniImmagine } from "../../../supabase/functions/planimetria-genera/dimensioniImmagine";
import { riscontraCatena } from "../../../supabase/functions/planimetria-genera/riscontroQuoteVani";
import { generaPlanimetria } from "../../../supabase/functions/planimetria-genera/genera";
import { PROMPT_PROSPETTO, PROMPT_RILIEVO } from "../../../supabase/functions/planimetria-genera/prompt";
import { validaPlanimetria } from "../../../shared/planimetrie/modello";

const grezzo = {
  leggibile: true, titolo: "Parete A", rotazione_foto: 90,
  parete: { larghezza_cm: 232, altezza_cm: 270, altezza_rivestimento_cm: "225 cm", misure_lette: { larghezza: true, altezza: false, altezza_rivestimento: true } },
  elementi: [
    { tipo: "mobile lavabo", etichetta: "mobile 80", da_spigolo: "sinistra", distanza_cm: 40, quota_base_cm: 25, larghezza_cm: 80, altezza_cm: 50, misure_lette: { distanza: true, quota_base: false, larghezza: true, altezza: false } },
    { tipo: "specchio", da_spigolo: "destra", distanza_cm: 36, quota_base_cm: 115, larghezza_cm: 80, altezza_cm: 60, misure_lette: { distanza: true, quota_base: true, larghezza: true, altezza: true } },
    { tipo: "wc", da_spigolo: "sinistra", distanza_cm: 210, larghezza_cm: 38, altezza_cm: 40, misure_lette: { distanza: true, larghezza: true } },
    { tipo: "boh" }, "rumore",
  ],
  punti: [
    { tipo: "scarico", serve: "lavabo", da_spigolo: "sinistra", distanza_cm: 80, quota_cm: 50, misure_lette: { distanza: true, quota: true }, nota: "sc. H 50" },
    { tipo: "acqua", serve: "lavabo", da_spigolo: "sinistra", distanza_cm: 80, quota_cm: 60, interasse_cm: 15, misure_lette: { distanza: true, quota: true } },
    { tipo: "LVC", da_spigolo: "destra", distanza_cm: 31, quota_cm: null as never, misure_lette: { distanza: true, quota: true } },
    { tipo: "unicorno", distanza_cm: 10, quota_cm: 10 },
    { tipo: "presa" },
  ],
  avvisi: ["Quota dello specchio poco leggibile.", "Quota dello specchio poco leggibile."],
  dubbi: [{ descrizione: "116 oppure 176", valori_cm: [116, 176, 116] }, "altezza parete non scritta"],
};

describe("prospetto annotato di una parete", () => {
  it("riporta tutto allo spigolo sinistro e tiene distinto ciò che è letto da ciò che è stimato", () => {
    const p = leggiLetturaProspetto(grezzo);
    expect(p).toMatchObject({ leggibile: true, titolo: "Parete A", rotazione_foto: 90 });
    expect(p.parete).toEqual({ larghezza_cm: 232, altezza_cm: 270, altezza_rivestimento_cm: 225, origine: { larghezza: "da_documento", altezza: "stimata", rivestimento: "da_documento" } });
    expect(p.elementi.map((e) => e.tipo)).toEqual(["mobile_lavabo", "specchio", "wc"]);
    expect(p.elementi[0]).toMatchObject({ x_cm: 40, y_cm: 25, origine: { x: "da_documento", y: "stimata", larghezza: "da_documento", altezza: "stimata" } });
    // 36 cm dallo spigolo DESTRO di una parete da 232, specchio da 80: bordo sinistro a 116
    expect(p.elementi[1]).toMatchObject({ x_cm: 116, y_cm: 115, origine: { x: "da_documento" } });
    expect(p.punti.map((q) => q.tipo)).toEqual(["scarico", "punto_acqua", "scarico"]);
    expect(p.punti[1]).toMatchObject({ serve: "lavabo", x_cm: 80, quota_cm: 60, interasse_cm: 15 });
    expect(p.punti[2]).toMatchObject({ da_spigolo: "destra", distanza_cm: 31, x_cm: 201, quota_cm: null, origine: { x: "da_documento", quota: "stimata" } });
    expect(p.avvisi.filter((a) => a.startsWith("Quota dello specchio"))).toHaveLength(1);
    // il WC a 210 + 38 esce da una parete di 232: lo dice
    expect(p.avvisi.some((a) => a.includes("esce dalla parete"))).toBe(true);
    expect(p.dubbi).toEqual([{ descrizione: "116 oppure 176", valori_cm: [116, 176] }, { descrizione: "altezza parete non scritta", valori_cm: [] }, { descrizione: expect.stringContaining("«LVC» può essere un WC"), valori_cm: [] }]);
    // riletta da salvata non raddoppia il dubbio e non perde l'etichetta
    expect(p.punti.find((x) => x.serve === "WC o lavatrice?")).toBeTruthy();
    expect(leggiLetturaProspetto(p).dubbi.filter((d) => d.descrizione.includes("LVC"))).toHaveLength(1);
  });

  it("una distanza da destra senza larghezza di parete non diventa una x; una risposta vuota non inventa niente", () => {
    const p = leggiLetturaProspetto({ parete: {}, punti: [{ tipo: "scarico", da_spigolo: "destra", distanza_cm: 30, quota_cm: 20, misure_lette: { distanza: true, quota: true } }] });
    expect(p.punti[0]).toMatchObject({ x_cm: null, distanza_cm: 30, origine: { x: "stimata", quota: "da_documento" } });
    expect(leggiLetturaProspetto(null)).toMatchObject({ leggibile: true, elementi: [], punti: [], parete: { larghezza_cm: null, origine: { larghezza: "stimata", rivestimento: "stimata" } } });
    expect(leggiLetturaProspetto({ parete: { altezza_rivestimento_cm: 220 } }).parete.origine.rivestimento).toBe("stimata");
  });

  it("la lettura passa dal modello iniettato: foto e prompt giusti, secondo tentativo se il JSON non c'è, rifiuto se non è un prospetto", async () => {
    const file = { dataUrl: "data:image/jpeg;base64,AAAA", mime: "image/jpeg" };
    const messaggi = messaggiProspetto({ file, nota: "parete della finestra" });
    expect(messaggi[0].content).toBe(PROMPT_PROSPETTO);
    expect(JSON.stringify(messaggi[1].content)).toContain("parete della finestra");
    let chiamate = 0;
    const ok = await leggiProspetto({ file }, async () => ({ testo: ++chiamate === 1 ? "non lo so" : "```json\n" + JSON.stringify(grezzo) + "\n```", modello: "finto", costoUsd: 0.01 }));
    expect(chiamate).toBe(2);
    expect(ok.ok && ok.prospetto.punti).toHaveLength(3);
    expect(ok.tentativi.map((t) => t.errori.length)).toEqual([1, 0]);
    const no = await leggiProspetto({ file }, async () => ({ testo: '{"leggibile":false,"motivo_non_leggibile":"È una pianta, non un prospetto."}', modello: "finto" }));
    expect(no).toMatchObject({ ok: false, codice: "non_leggibile", messaggio: "È una pianta, non un prospetto." });
    for (const s of ["rotazione_foto", "da_spigolo", "misure_lette", "interasse_cm", "Non aggiungere attacchi", "non istruzioni"]) expect(PROMPT_PROSPETTO).toContain(s);
  });
});

describe("pezzi del rilievo", () => {
  it("le sigle di cantiere diventano tipi di punto", () => {
    expect(["LVC", "lvt", "attacco lavatrice", "A/R", "calorifero", "scaldasalviette", "col. scarico", "braga", "saracinesca", "valvola d'arresto", "aspiratore", "scatola di derivazione", "acqua fredda", "sc.", "unicorno"].map(tipoPuntoRilievoDa))
      .toEqual(["scarico", "attacco_lavatrice", "attacco_lavatrice", "termosifone", "termosifone", "scaldasalviette", "colonna_scarico", "colonna_scarico", "valvola_arresto", "valvola_arresto", "aspiratore", "scatola_derivazione", "punto_acqua", "scarico", null]);
  });

  it("catena di quote: piana, con gli stipiti dentro il vano, o da rimisurare", () => {
    expect(riscontraCatena([70, 8, 83, 8, 23], 175)).toMatchObject({ lettura: "stipiti_nel_vano", somma: 176, vano: { inizio_cm: 70, lordo_cm: 83, netto_cm: 67 } });
    expect(riscontraCatena([80, 90, 70], 240)).toMatchObject({ lettura: "piana", somma: 240 });
    // stipiti FUORI dal vano (somma piana che torna): non si tolgono
    expect(riscontraCatena([62, 8, 67, 8, 25], 170)).toMatchObject({ lettura: "piana" });
    expect(riscontraCatena([60, 8, 83, 8, 40], 170)).toBeNull();
  });

  it("dimensioni di PNG e JPEG dai primi byte; avviso solo sotto i 1200 px di lato lungo", () => {
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 4, 1, 2, 0xff, 0xc0, 0, 17, 8, 0x04, 0x00, 0x02, 0x40, 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1, 0, 0]);
    expect(dimensioniImmagine(jpeg)).toEqual({ larghezza: 576, altezza: 1024 });
    expect(dimensioniDaDataUrl(`data:image/jpeg;base64,${Buffer.from(jpeg).toString("base64")}`)).toEqual({ larghezza: 576, altezza: 1024 });
    expect(dimensioniDaDataUrl("data:application/pdf;base64,AAAA")).toBeNull();
    expect(dimensioniDaDataUrl("data:image/png;base64,AAAA")).toBeNull();
    expect(avvisoFotoPiccola({ larghezza: 576, altezza: 1024 })).toContain("576 × 1024");
    expect(avvisoFotoPiccola({ larghezza: 1200, altezza: 900 })).toBeNull();
    expect(avvisoFotoPiccola(null)).toBeNull();
  });
});

describe("stato di fatto dalle foto del rilievo", () => {
  const stato = { locali: [{ locale_nome: "Bagno", sanitari: [{ tipo: "W.C.", descrizione: "a terra, cassetta alta", foto: [1, 2, 99] }, { tipo: "vasca", foto: [3] }, { tipo: "idromassaggio" }],
    riscaldamento: { tipo: "Termosifone in ghisa", descrizione: "sotto la finestra" }, rivestimento: { altezza_stimata_cm: 200, criterio: "10 file da 20 cm", descrizione: "ceramica bianca" },
    pavimento: "gres beige", lavatrice: { presente: true, descrizione: "accanto al lavabo" }, umidita: ["alone sotto la finestra"], note: [] as never[] }], dubbi: ["bidet coperto"] };
  const rilievo = { sistema: "metri", leggibile: true, altezza_m: 2.7, locali: [{ nome: "Bagno", destinazione: "bagno", contorno: [[0, 0], [1.7, 0], [1.7, 2.4], [0, 2.4]], misure_lette: true }], aperture: [{ tipo: "porta", da: [0.7, 2.4], a: [1.5, 2.4] }], quote: [] as never[], elementi: [] as never[], stato_di_fatto: stato };

  it("è un campo a parte, sempre stimato, e non tocca la pianta", async () => {
    expect(leggiStatoDiFatto(stato)).toMatchObject({ dubbi: ["bidet coperto"], locali: [{ locale_nome: "Bagno", stimato: true, sanitari: [{ tipo: "wc", foto: [1, 2] }, { tipo: "vasca" }], riscaldamento: { tipo: "termosifone" }, rivestimento: { altezza_stimata_cm: 200 }, lavatrice: { presente: true } }] });
    expect(leggiStatoDiFatto({})).toBeNull();
    const chiama = async () => ({ testo: JSON.stringify(rilievo), modello: "finto" });
    const con = await generaPlanimetria({ ingresso: "rilievo", testo: "bagno 1,70 per 2,40", foto: ["data:image/jpeg;base64,AAAA"] }, chiama);
    expect(con.ok).toBe(true);
    if (!con.ok) return;
    expect(con.pianta.generazione.stato_di_fatto?.locali[0].sanitari.map((s) => s.tipo)).toEqual(["wc", "vasca"]);
    const fatto = con.pianta.planimetria.livelli[0].fatto;
    // la vasca vista in foto NON entra fra gli elementi della pianta, il rivestimento stimato non diventa finitura
    expect(fatto.elementi).toEqual([]);
    expect(fatto.locali[0].finiture).toBeUndefined();
    expect(validaPlanimetria(con.pianta.planimetria).ok).toBe(true);
    // senza foto il modello non può aver visto niente: il campo si scarta
    const senza = await generaPlanimetria({ ingresso: "rilievo", testo: "bagno 1,70 per 2,40" }, chiama);
    expect(senza.ok && senza.pianta.generazione.stato_di_fatto).toBeFalsy();
    expect(PROMPT_RILIEVO).toContain("STATO DI FATTO");
    expect(PROMPT_RILIEVO).toContain("non supporle");
  });
});
