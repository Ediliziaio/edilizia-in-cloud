/**
 * Il «Piano dei lavori»: il documento unico degli otto preventivatori edili.
 * Qui le regole che non si vedono a occhio finché non si rompono: i nomi dei campi
 * che cambiano da modulo a modulo, il titolo con la parola in corsivo, i numeri
 * doppi, le durate, la tinta della copertina, la foto di serie.
 */
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { giorniDellaDurata, senzaNumeroDavanti, spezzaAccento } from "@/components/preventivi/pdf/testoDocumento";
import { coloreDelDocumento, costruisciDatiEdile, leggiModello, type AziendaComune, type ProgettoComune, type VoceComune } from "@/components/preventivi/pdf/adattatoreEdile";
import { MODULI_EDILI } from "@/components/preventivi/pdf/moduliEdili";
import { coloriCopertina, copertinaInTinta, creaTema } from "@/components/preventivi/pdf/temaDocumento";
import { COPERTINA_DI_SERIE } from "@/components/preventivi/pdf/immaginiDocumento";
import { contrasto } from "../../../supabase/functions/_shared/temaColori";
import { inScalaDiGrigi } from "@/lib/serramenti/pdfImageUtils";

const PROGETTO: ProgettoComune = {
  code: "RST-2026-014", tipo_intervento: "Ristrutturazione completa",
  cliente_nome: "Mario", cliente_cognome: "Rossi",
  cantiere_indirizzo: "Via Roma 1", cantiere_citta: "Milano", cantiere_provincia: "MI", cantiere_cap: "20100",
  immobile_tipo: "Appartamento", immobile_superficie_mq: 90, immobile_anno: 1975, immobile_piani: 1,
};
const TOTALI = {
  imponibileLordo: 1000, scontoEur: 0, scontoPct: 0, imponibile: 1000, iva: 100, ivaPct: 10, totale: 1100,
  detrazionePct: 0, detrazioneEur: 0, costoTot: 600, margineEur: 400, marginePct: 40,
};

describe("titolo con la parola in corsivo", () => {
  it("spezza sugli asterischi", () => {
    expect(spezzaAccento("Il *progetto* per la tua casa.")).toEqual([
      { testo: "Il ", accento: false },
      { testo: "progetto", accento: true },
      { testo: " per la tua casa.", accento: false },
    ]);
  });

  it("un titolo senza asterischi resta intero (quelli già scritti dalle aziende non cambiano)", () => {
    expect(spezzaAccento("Il tuo progetto di ristrutturazione")).toEqual([
      { testo: "Il tuo progetto di ristrutturazione", accento: false },
    ]);
  });

  it("ogni modulo ha un titolo di serie con una parola in corsivo, e nessuno dice «Preventivo di …»", () => {
    for (const m of Object.values(MODULI_EDILI)) {
      expect(spezzaAccento(m.titoloCopertina).filter((p) => p.accento)).toHaveLength(1);
      expect(m.titoloCopertina).not.toMatch(/^Preventivo di /);
    }
    // Il sottotitolo di serie parla del mestiere giusto (era «La tua casa, rinnovata» anche sulle piscine).
    expect(MODULI_EDILI.piscine.sottotitoloCopertina).toMatch(/piscina/i);
    expect(MODULI_EDILI.elettrico.sottotitoloCopertina).toMatch(/elettrico/i);
  });
});

describe("numeri doppi e durate", () => {
  it("toglie il numero scritto a mano davanti al titolo: lo mette già l'impaginazione", () => {
    expect(senzaNumeroDavanti("1. Sopralluogo")).toBe("Sopralluogo");
    expect(senzaNumeroDavanti("02) Preventivo")).toBe("Preventivo");
    expect(senzaNumeroDavanti("3 - Cantiere")).toBe("Cantiere");
    expect(senzaNumeroDavanti("Consegna")).toBe("Consegna");
    // Un numero che fa parte del titolo resta.
    expect(senzaNumeroDavanti("110% di attenzione")).toBe("110% di attenzione");
  });

  it("legge le durate scritte a mano", () => {
    expect(giorniDellaDurata("1 settimana")).toBe(7);
    expect(giorniDellaDurata("2 settimane")).toBe(14);
    expect(giorniDellaDurata("2-3 settimane")).toBe(17.5);
    expect(giorniDellaDurata("2 giorni")).toBe(2);
    expect(giorniDellaDurata("10 gg")).toBe(10);
    expect(giorniDellaDurata("1 mese")).toBe(30);
    expect(giorniDellaDurata("da definire")).toBeNull();
    expect(giorniDellaDurata(null)).toBeNull();
  });
});

describe("i nomi dei campi cambiano da modulo a modulo", () => {
  const contesto = { progetto: PROGETTO, azienda: null as AziendaComune | null };

  it("sei moduli usano pdf_cover_*, i tetti cover_*: si leggono tutti e due", () => {
    const nuovo = leggiModello({ pdf_cover_bg_color: "#112233", pdf_cover_text_vertical: "top" }, contesto);
    const tetti = leggiModello({ cover_bg_color: "#112233", cover_text_vertical: "top" }, contesto);
    expect(nuovo.copertina.coloreFondo).toBe("#112233");
    expect(tetti.copertina.coloreFondo).toBe("#112233");
    expect(tetti.copertina.verticale).toBe("top");
  });

  it("l'opacità del velo arriva in 0–100 o in 0–1: esce sempre in 0–1", () => {
    expect(leggiModello({ pdf_cover_overlay_opacity: 65 }, contesto).copertina.opacitaVelo).toBeCloseTo(0.65);
    expect(leggiModello({ cover_overlay_opacity: 0.4 }, contesto).copertina.opacitaVelo).toBeCloseTo(0.4);
    expect(leggiModello({}, contesto).copertina.opacitaVelo).toBeNull();
  });

  it("dove c'è, il titolo nuovo (pdf_cover_hero) vince su quello storico", () => {
    expect(leggiModello({ pdf_cover_hero: "Nuovo", cover_title: "Storico" }, contesto).copertina.titolo).toBe("Nuovo");
    expect(leggiModello({ cover_title: "Storico" }, contesto).copertina.titolo).toBe("Storico");
  });

  it("il corpo 30 del campo storico è il valore di fabbrica, non una scelta", () => {
    expect(leggiModello({ cover_title_size: 30 }, contesto).copertina.corpoTitolo).toBeNull();
    expect(leggiModello({ cover_title_size: 36 }, contesto).copertina.corpoTitolo).toBe(36);
    expect(leggiModello({ pdf_cover_title_size: 30 }, contesto).copertina.corpoTitolo).toBe(30);
  });

  it("i segnaposto dell'editor si espandono, anche quelli del singolo modulo", () => {
    const m = leggiModello(
      { cover_title: "Per {cliente_nome}", cover_subtitle: "Piscina {tipo_piscina} a {cantiere_citta}" },
      { ...contesto, sostituzioniExtra: { tipo_piscina: "interrata" } },
    );
    expect(m.copertina.titolo).toBe("Per Mario");
    expect(m.copertina.sottotitolo).toBe("Piscina interrata a Milano");
  });

  it("le voci senza titolo non entrano nel documento", () => {
    const m = leggiModello({ usp: [{ titolo: "Chiavi in mano" }, { titolo: "  " }, {}], faq: [{ domanda: "", risposta: "x" }] }, contesto);
    expect(m.usp).toHaveLength(1);
    expect(m.faq).toHaveLength(0);
  });
});

describe("il kit del marchio: si sceglie una volta in «Brand & Azienda»", () => {
  it("il modello col colore di fabbrica eredita il colore dell'azienda", () => {
    expect(coloreDelDocumento("#1E3A5F", "#CBA87E")).toBe("#CBA87E");
    expect(coloreDelDocumento("#1e3a5f", "#CBA87E")).toBe("#CBA87E");
    expect(coloreDelDocumento(null, "#CBA87E")).toBe("#CBA87E");
  });

  it("un colore scelto nel modello vince su quello dell'azienda", () => {
    expect(coloreDelDocumento("#B91C1C", "#CBA87E")).toBe("#B91C1C");
  });

  it("senza kit del marchio resta il colore del modello", () => {
    expect(coloreDelDocumento("#1E3A5F", null)).toBe("#1E3A5F");
    expect(coloreDelDocumento(null, null)).toBeNull();
  });

  it("il blu con cui nasce la colonna del marchio non è una scelta dell'azienda", () => {
    // companies.brand_primary_color ha DEFAULT '#1E40AF': 19 aziende su 20 lo hanno
    // senza averlo mai scelto. Non deve tingere i documenti di chi non ha scelto.
    expect(coloreDelDocumento("#1E3A5F", "#1E40AF")).toBe("#1E3A5F");
    expect(coloreDelDocumento("#1E3A5F", "#1e40af")).toBe("#1E3A5F");
    expect(coloreDelDocumento(null, "#1E40AF")).toBeNull();
    // Chi quel blu lo vuole davvero lo sceglie nel modello, e lì vale.
    expect(coloreDelDocumento("#1E40AF", null)).toBe("#1E40AF");
  });

  it("arriva fino al documento passando dall'azienda", () => {
    const m = leggiModello({ color_primary: "#1E3A5F" }, { progetto: PROGETTO, azienda: { colore_marca: "#CBA87E" } });
    expect(m.colorePrimario).toBe("#CBA87E");
  });

  const secondario = (template: Record<string, string>, azienda: { colore_marca?: string | null; colore_secondario?: string | null }) =>
    leggiModello(template, { progetto: PROGETTO, azienda }).coloreSecondario;

  it("il colore dei bottoni dell'azienda fa filetti, numeri e totali se il modello segue il marchio", () => {
    const azienda = { colore_marca: "#15448F", colore_secondario: "#ea580c" };
    expect(secondario({}, azienda)).toBe("#EA580C");
    // I valori con cui nascono i modelli non sono una scelta.
    expect(secondario({ color_primary: "#1E3A5F", color_secondary: "#F97316" }, azienda)).toBe("#EA580C");
    expect(secondario({ color_primary: "#1E40AF", color_secondary: "#3B82F6" }, azienda)).toBe("#EA580C");
    expect(secondario({ color_primary: "#15448f" }, azienda)).toBe("#EA580C");
  });

  it("un modello con colori suoi non prende il secondario dell'azienda", () => {
    const azienda = { colore_marca: "#15448F", colore_secondario: "#EA580C" };
    expect(secondario({ color_primary: "#166534" }, azienda)).toBeNull();
    expect(secondario({ color_primary: "#166534", color_secondary: "#22C55E" }, azienda)).toBe("#22C55E");
    expect(secondario({ color_primary: "#1E3A5F", color_secondary: "#22C55E" }, azienda)).toBe("#22C55E");
  });

  it("senza secondario dell'azienda, o scritto male, il documento resta di un colore solo", () => {
    expect(secondario({ color_primary: "#1E3A5F", color_secondary: "#F97316" }, { colore_marca: "#15448F" })).toBeNull();
    expect(secondario({}, { colore_marca: "#15448F", colore_secondario: "arancione" })).toBeNull();
  });
});

describe("dal modulo al documento", () => {
  it.each(Object.values(MODULI_EDILI))("il PDF cliente $chiave esclude i margini anche se il modello li abilita", modulo => {
    const dati = costruisciDatiEdile({ modulo, progetto: PROGETTO, template: {show_margine:true}, azienda:null, totali:TOTALI, media:[], capitoli:[] });
    expect(dati.modello.mostraMargine).toBe(false);
  });

  it.each(Object.entries(MODULI_EDILI))("CHECK-37: %s ricalcola le righe anche con importi salvati obsoleti", (_nome, modulo) => {
    const dati = costruisciDatiEdile({
      modulo, progetto: PROGETTO, template: {}, azienda: null, totali: TOTALI, media: [],
      capitoli: [{ nome: "Lavori", subtotale: 2703.6, voci: [
        { id: "1", descrizione: "Punti luce", unita_misura: "cad", quantita: 4, prezzo_unitario: 75, importo: 0 },
        { id: "2", descrizione: "Prese", unita_misura: "cad", quantita: 6, prezzo_unitario: 70, importo: 0 },
        { id: "3", descrizione: "Tetto", unita_misura: "mq", quantita: 104.4, prezzo_unitario: 20, sconto_pct: 5, importo: 2088 },
      ] }],
    });
    expect(dati.capitoli[0].voci.map(v => v.importo)).toEqual([300, 420, 1983.6]);
    expect(dati.capitoli[0].voci.reduce((s, v) => s + v.importo, 0)).toBe(dati.capitoli[0].subtotale);
  });
  it.each(Object.entries(MODULI_EDILI))("%s conserva ipotesi ed esclusioni delle stime oltre la sintesi prodotto", (_nome, modulo) => {
    const descrizione = `${"Dettaglio della prestazione indicativa. ".repeat(12)}Ipotesi: accesso ordinario. Esclusioni: verifica specialistica della soletta e nuova linea elettrica.`;
    const dati = costruisciDatiEdile({
      modulo, progetto: PROGETTO, template: {}, azienda: null, totali: TOTALI, media: [],
      capitoli: [{ nome: "Stima", subtotale: 1000, voci: [
        { id: "stima", descrizione: "Posa", descrizione_estesa: descrizione, fonte: "Stima AI indicativa, non prezzario verificato. Intervallo netto: 500 - 1500 EUR.", unita_misura: "a_corpo", quantita: 1, prezzo_unitario: 1000, importo: 1000 },
        { id: "prodotto", descrizione: "Prodotto", descrizione_estesa: descrizione, unita_misura: "cad", quantita: 1, prezzo_unitario: 0, importo: 0 },
      ] }],
    });
    expect(dati.capitoli[0].voci[0].dettaglio).toBe(descrizione);
    expect(dati.capitoli[0].voci[0].dettaglio).toContain("Esclusioni:");
    expect(dati.capitoli[0].voci[1].dettaglio?.length).toBeLessThanOrEqual(220);
  });

  it("la scheda dell'intervento porta solo i fatti che ci sono", () => {
    const dati = costruisciDatiEdile({
      modulo: MODULI_EDILI.tetti,
      progetto: { ...PROGETTO, immobile_anno: null, immobile_piani: 0 },
      template: {}, azienda: null, capitoli: [], totali: TOTALI, media: [],
      schedaModulo: [{ etichetta: "Falde", valore: "2" }, { etichetta: "Amianto", valore: null }],
    });
    expect(dati.scheda.map((s) => s.etichetta)).toEqual(["Intervento", "Immobile", "Superficie", "Falde"]);
    expect(dati.cliente).toBe("Mario Rossi");
    expect(dati.cantiere).toBe("Via Roma 1, 20100 Milano, MI");
  });

  it("ambiente, marca e modello vanno al cliente sotto il nome della voce; la nota interna non esce mai", () => {
    const dati = costruisciDatiEdile({
      modulo: MODULI_EDILI.bagni, progetto: PROGETTO, template: {}, azienda: null, totali: TOTALI, media: [],
      capitoli: [{ nome: "Sanitari", subtotale: 500, voci: [
        { id: "1", descrizione: "Miscelatore", unita_misura: "cad", quantita: 1, prezzo_unitario: 200, importo: 200, ambiente: "Bagno", marca: "Grohe", modello: "Eurosmart", note_interne: "chiedere sconto al fornitore" } as never,
        { id: "2", descrizione: "Piatto doccia", unita_misura: "cad", quantita: 1, prezzo_unitario: 300, importo: 300, descrizione_estesa: "Resina 120x80.", ambiente: "Bagno" },
        { id: "3", descrizione: "Posa", unita_misura: "ore", quantita: 3, prezzo_unitario: 0, importo: 0 },
      ] }],
    });
    const [a, b, c] = dati.capitoli[0].voci;
    expect(a.dettaglio).toBe("Bagno · Grohe Eurosmart");
    expect(b.dettaglio).toBe("Bagno — Resina 120x80.");
    expect(c.dettaglio).toBeNull();
    expect(JSON.stringify(dati)).not.toContain("chiedere sconto");
  });

  it("una voce opzionale si dice nel PDF: il cliente non deve sommarla a mente", () => {
    const dati = costruisciDatiEdile({
      modulo: MODULI_EDILI.bagni, progetto: PROGETTO, template: {}, azienda: null, totali: TOTALI, media: [],
      capitoli: [{ nome: "Rubinetteria", subtotale: 200, voci: [
        { id: "1", descrizione: "Miscelatore base", unita_misura: "cad", quantita: 1, prezzo_unitario: 200, importo: 200 },
        { id: "2", descrizione: "Miscelatore di pregio", unita_misura: "cad", quantita: 1, prezzo_unitario: 450, importo: 450, opzionale: true },
      ] }],
    });
    expect(dati.capitoli[0].voci[0].descrizione).toBe("Miscelatore base");
    expect(dati.capitoli[0].voci[1].descrizione).toBe("Miscelatore di pregio (opzionale, non incluso nel totale)");
  });

  it("il margine della voce si calcola sui costi per quantità (documento interno)", () => {
    const dati = costruisciDatiEdile({
      modulo: MODULI_EDILI.bagni, progetto: PROGETTO, template: {}, azienda: null, totali: TOTALI, media: [],
      capitoli: [{ nome: "Posa", subtotale: 1000, voci: [{ id: "1", descrizione: "Posa gres", unita_misura: "mq", quantita: 10, prezzo_unitario: 100, importo: 1000, costo_materiali: 30, costo_manodopera: 20 }] }],
    });
    expect(dati.capitoli[0].voci[0].margineEur).toBe(500);
  });

  it("una voce venduta senza costo non ha un margine (non il 100%)", () => {
    const dati = costruisciDatiEdile({
      modulo: MODULI_EDILI.bagni, progetto: PROGETTO, template: {}, azienda: null, totali: TOTALI, media: [],
      capitoli: [{ nome: "Posa", subtotale: 1000, voci: [
        { id: "1", descrizione: "Posa gres", unita_misura: "mq", quantita: 10, prezzo_unitario: 100, importo: 1000, costo_materiali: 0, costo_manodopera: 0 },
        { id: "2", descrizione: "Nota", unita_misura: "a_corpo", quantita: 1, prezzo_unitario: 0, importo: 0, costo_materiali: 0, costo_manodopera: 0 },
      ] }],
    });
    expect(dati.capitoli[0].voci[0].margineEur).toBeNull();
    expect(dati.capitoli[0].voci[1].margineEur).toBe(0);
  });

  it("il preventivo può spegnere la rata del finanziamento", () => {
    const base = {
      modulo: MODULI_EDILI.bagni, template: {}, azienda: null as AziendaComune | null,
      capitoli: [] as Array<{ nome: string; voci: VoceComune[]; subtotale: number }>,
      totali: TOTALI, media: [] as Array<{ id: string; url: string }>,
    };
    expect(costruisciDatiEdile({ ...base, progetto: { ...PROGETTO, mostra_finanziamento: false } }).mostraFinanziamento).toBe(false);
    expect(costruisciDatiEdile({ ...base, progetto: PROGETTO }).mostraFinanziamento).toBe(true);
  });
});

describe("il colore dell'azienda in copertina", () => {
  it("con qualunque marchio il testo di copertina e l'evidenza si leggono sul fondo", () => {
    for (const marca of ["#1E3A5F", "#B91C1C", "#C8E600", "#FDE047", "#111111", "#CBA87E", "#00ADEF"]) {
      const tema = creaTema({ primario: marca });
      const { fondo, testo, evidenza } = coloriCopertina(tema, {});
      expect(contrasto(testo, fondo)).toBeGreaterThanOrEqual(4.5);
      expect(contrasto(evidenza, fondo)).toBeGreaterThanOrEqual(4.5);
      // I numeri dei capitoli e gli occhielli, scritti sul bianco.
      expect(contrasto(tema.inchiostroMarca, "#FFFFFF")).toBeGreaterThanOrEqual(4.5);
      // Il bianco sopra la banda dell'investimento.
      expect(contrasto("#FFFFFF", tema.fondo)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("la foto va in tinta di regola; resta a colori solo con un velo quasi assente", () => {
    expect(copertinaInTinta(null)).toBe(true);
    expect(copertinaInTinta(0.4)).toBe(true);
    expect(copertinaInTinta(0.65)).toBe(true);
    expect(copertinaInTinta(0.1)).toBe(false);
  });

  it("la scala di grigi tocca i colori e lascia stare la trasparenza", () => {
    const pixel = [255, 0, 0, 200, 10, 200, 30, 255];
    inScalaDiGrigi(pixel);
    expect(pixel[0]).toBe(pixel[1]);
    expect(pixel[1]).toBe(pixel[2]);
    expect(pixel[3]).toBe(200);
    expect(pixel[4]).toBe(pixel[5]);
    expect(pixel[7]).toBe(255);
  });

  it("le foto di serie sono file dell'app, non di siti terzi, e dal 22/09/2026 ce n'è una per ogni settore", () => {
    for (const url of Object.values(COPERTINA_DI_SERIE)) {
      expect(url).toMatch(/^\/(cover|pdf)-stock\/[a-z]+\/[a-z0-9-]+\.jpg$/);
      expect(existsSync(resolve(process.cwd(), `public${url}`)), url).toBe(true);
    }
    expect(Object.keys(COPERTINA_DI_SERIE).sort()).toEqual(
      ["bagni", "climatizzazione", "elettrico", "pavimenti", "piscine", "ristrutturazione", "termoidraulico", "tetti"],
    );
  });
});

describe("condizioni generali e firma: il preventivo firmato è il contratto", () => {
  const leggi = (rel: string) => readFileSync(resolve(process.cwd(), rel), "utf8");

  it("senza condizioni scritte dall'azienda il documento usa quelle del settore", () => {
    const m = leggiModello({}, { progetto: PROGETTO, azienda: null as AziendaComune | null, settore: "tetti" });
    expect(m.condizioniLegali.length).toBeGreaterThan(20);
    // L'articolo che cambia da un mestiere all'altro: nei tetti è l'amianto.
    expect(m.condizioniLegali.some((r) => /amianto/i.test(r.testo))).toBe(true);
    expect(m.condizioniLegali.some((r) => /serramenti su misura/i.test(r.testo))).toBe(false);
  });

  it("l'interruttore spento toglie le condizioni, e con loro la pagina della firma", () => {
    const m = leggiModello({ condizioni_legali_attivo: false }, { progetto: PROGETTO, azienda: null as AziendaComune | null, settore: "bagni" });
    expect(m.condizioniLegali).toEqual([]);
    expect(m.clausoleDaApprovare).toEqual([]);
  });

  it("il testo dell'azienda vince su quello di base", () => {
    const m = leggiModello(
      { condizioni_legali_testo: "# Le nostre condizioni\n## Art. 1 — Oggetto\nQuello che diciamo noi." },
      { progetto: PROGETTO, azienda: null as AziendaComune | null, settore: "piscine" },
    );
    expect(m.condizioniLegali.some((r) => /Quello che diciamo noi/.test(r.testo))).toBe(true);
    expect(m.condizioniLegali.some((r) => /scavo/i.test(r.testo))).toBe(false);
  });

  it("le clausole della seconda firma si leggono dal testo, non sono inventate", () => {
    const m = leggiModello({}, { progetto: PROGETTO, azienda: null as AziendaComune | null, settore: "generico" });
    expect(m.clausoleDaApprovare.length).toBeGreaterThanOrEqual(5);
    expect(m.clausoleDaApprovare.every((c) => /^Art\. \d+/.test(c))).toBe(true);
    // Condizioni scritte a mano senza quel titolo: nessuna seconda firma.
    const senza = leggiModello(
      { condizioni_legali_testo: "# Condizioni\n## Art. 1 — Oggetto\nTesto." },
      { progetto: PROGETTO, azienda: null as AziendaComune | null },
    );
    expect(senza.clausoleDaApprovare).toEqual([]);
  });

  it("dentro le condizioni i tag dell'importo e dei contatti non restano vuoti", () => {
    const m = leggiModello(
      { condizioni_legali_testo: "## Art. 1\nImporto {{preventivo.totale}}, scrivere a {{azienda.email}}." },
      {
        progetto: PROGETTO,
        azienda: { email: "info@impresa.it" } as AziendaComune,
        totale: 18843,
      },
    );
    const testo = m.condizioniLegali.map((r) => r.testo).join(" ");
    expect(testo).toContain("18.843,00 €");
    expect(testo).toContain("info@impresa.it");
  });

  it("il documento ha la pagina della firma e il modulo di recesso", () => {
    const src = leggi("src/components/preventivi/pdf/DocumentoEdilePDF.tsx");
    expect(src).toContain('testo="ACCETTAZIONE PROPOSTA"');
    expect(src).toContain("APPROVAZIONE SPECIFICA (ARTT. 1341 E 1342 C.C.)");
    expect(src).toContain("Modulo di *recesso*.");
    // L'elenco delle clausole non si ripete anche dentro le condizioni.
    expect(src).toContain("senzaClausoleDaFirmare: modello.clausoleDaApprovare.length > 0");
  });

  it("le condizioni si impaginano per articoli interi, non riga per riga", () => {
    const src = leggi("src/components/preventivi/pdf/DocumentoEdilePDF.tsx");
    expect(src).toMatch(/perArticoli\(modello\.condizioniLegali/);
    expect(src).toMatch(/minPresenceAhead=\{36\}/);
  });

  it("i modelli dei moduli portano le condizioni fino al PDF (il normalizzatore non le butta)", () => {
    for (const hook of [
      "useRistrutturazioneProgetto", "useBagniProgetto", "useTettiProgetto", "useClimatizzazioneProgetto",
      "useElettricoProgetto", "useTermoidraulicoProgetto", "usePavimentiProgetto", "usePiscineProgetto",
    ]) {
      const src = leggi(`src/hooks/${hook}.ts`);
      const norm = src.slice(src.indexOf("function normalizeTemplate"));
      expect(norm).toContain("condizioni_legali_testo:");
      expect(norm).toContain("gallery_lavori:");
      expect(norm).toContain("cover_logo_url:");
      expect(norm).toContain("modulo_recesso_attivo: r.modulo_recesso_attivo === true,");
    }
  });

  // 21/09/2026: il modulo di recesso lo accende l'azienda, spento di serie. Il testo
  // di base nomina il recesso (art. 13), e prima bastava quello per allegarlo.
  it("il modulo di recesso esce solo se l'azienda lo accende nel modello", () => {
    const contesto = { progetto: PROGETTO, azienda: null as AziendaComune | null, settore: "generico" as const };
    expect(leggiModello({}, contesto).conRecesso).toBe(false);
    expect(leggiModello({ condizioni_legali_testo: "## Art. 13 — Recesso\nEntro 14 giorni." }, contesto).conRecesso).toBe(false);
    expect(leggiModello({ modulo_recesso_attivo: true }, contesto).conRecesso).toBe(true);
  });
});

it("nel PDF distingue la pergola dal codice tecnico condiviso con le ristrutturazioni", () => {
  const base: Omit<Parameters<typeof costruisciDatiEdile>[0], "template"> = { modulo: MODULI_EDILI.ristrutturazione, progetto: { ...PROGETTO, tipo_intervento: "ristrutturazione_parziale" }, azienda: null, capitoli: [], totali: TOTALI, media: [] };
  const pergola = costruisciDatiEdile({ ...base, template: { pdf_blocchi: { modulo_intervento: "pergola-bioclimatica" } } });
  expect(pergola.tipoIntervento).toBe("Pergola bioclimatica");
  expect(pergola.modulo.etichetta).toBe("Pergola bioclimatica");
  const legacy = costruisciDatiEdile({ ...base, template: {} });
  expect(legacy.tipoIntervento).toBe("Ristrutturazione parziale");
  const estraneo = costruisciDatiEdile({ ...base, template: { pdf_blocchi: { modulo_intervento: "giardino" } } });
  expect(estraneo.tipoIntervento).toBe("Ristrutturazione parziale");
});

it("usa l’intervento giardino anche nell’intestazione delle pagine interne", () => {
 const dati = costruisciDatiEdile({ modulo: MODULI_EDILI.pavimenti, progetto: { ...PROGETTO, tipo_intervento: "nuova_posa" }, azienda: null, capitoli: [], totali: TOTALI, media: [], template: { pdf_blocchi: { modulo_intervento: "giardino" } } });
 expect(dati.modulo.etichetta).toBe("Realizzazione giardino");
 expect(dati.tipoIntervento).toBe("Realizzazione giardino");
});
