import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AccorpaVociComputoPos } from "@/components/sicurezza/pos/AccorpaVociComputoPos";
import * as accorpamento from "@/lib/sicurezza/posAccorpamento";
import type { SelezioneFontePos } from "@/lib/sicurezza/proposteLavorazioniPos";
import { lavorazioneVuota, type Lavorazione } from "../../../supabase/functions/_shared/posModello";

const testo = `Demolizione controllata. ${"Informazioni tecniche documentali da conservare. ".repeat(12)}FINEINTEGRALE: lavorazione nella sola zona Nord.`;
const fonti = (n = 2): SelezioneFontePos[] => Array.from({ length: n }, (_, i) => ({
  voce: { chiave: `computo:c1:r${i}`, titolo: testo.slice(0, 320), computo: { id: "c1", titolo: "Computo di prova", voci: [{ id: `r${i}`, codice: `TEST.${i}`, titolo: testo.slice(0, 320), descrizione_integrale: testo, capitolo: "Nord", quantita: 10 + i, unita: i % 2 ? "mc" : "mq" }] } },
  standardId: "demolizioni", assegnazione: "diretto",
}));
const props = () => ({ selezioni: fonti(), lavorazioni: [] as Lavorazione[], ditte: ["Beta"], onConferma: vi.fn(), onAnnulla: vi.fn() });
const compila = () => {
  for (const [label, value] of [["Titolo della scheda accorpata", "Demolizione Nord"], ["Fase operativa comune", "Rimozioni"], ["Zona di esecuzione comune", "Nord primo piano"], ["Modalità operative comuni", "Manuale, zona delimitata"]])
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
};
const consenso = () => screen.getByRole("checkbox", { name: /Ho verificato che queste righe/ });
const conferma = () => screen.getByRole("button", { name: "Conferma accorpamento" });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("anteprima e consenso per accorpare le fonti computo", () => {
  it("mostra tutte le descrizioni integrali e quantità singole senza sommare unità diverse", () => {
    const p = props(); render(<AccorpaVociComputoPos {...p} />);
    expect(screen.getAllByText(testo)).toHaveLength(2);
    expect(screen.getByText("TEST.0 · Nord")).toBeVisible(); expect(screen.getByText("TEST.1 · Nord")).toBeVisible();
    expect(screen.getByText("Quantità: 10 mq")).toBeVisible(); expect(screen.getByText("Quantità: 11 mc")).toBeVisible();
    expect(screen.queryByText(/Quantità: 21/)).toBeNull();
    expect(screen.getByText(/restano separate, senza totali o conversioni/)).toBeVisible();
    expect(screen.getAllByRole("button")).toHaveLength(2);
    expect(screen.queryByRole("dialog")).toBeNull(); // si inserisce nel DialogContent del chiamante
    expect(screen.getByRole("region", { name: "Anteprima della scheda accorpata" })).toHaveClass("min-h-0", "overflow-y-auto");
  });
  it("richiede tutti i campi e consenso prima di produrre una scheda con tutte le fonti, ancora da verificare", () => {
    const p = props(), prima = structuredClone(p.selezioni); render(<AccorpaVociComputoPos {...p} />);
    expect(conferma()).toBeDisabled(); expect(consenso()).toBeDisabled(); compila();
    expect(consenso()).toBeEnabled(); expect(conferma()).toBeDisabled();
    fireEvent.click(consenso()); fireEvent.click(conferma()); fireEvent.click(conferma());
    expect(p.onConferma).toHaveBeenCalledTimes(1);
    const lavoro = p.onConferma.mock.calls[0][0];
    expect(lavoro).toMatchObject({ titolo: "Demolizione Nord", verificata: false, origine: "modello", fase_id: null });
    expect(lavoro.fonti_scheda.computo.voci).toEqual(p.selezioni.flatMap(s => s.voce.computo!.voci));
    expect(lavoro.fonti_scheda.accorpamento).toMatchObject({ fase: "Rimozioni", zona: "Nord primo piano", modalita: "Manuale, zona delimitata", confermato: true });
    expect(p.selezioni).toEqual(prima); expect(p.onAnnulla).not.toHaveBeenCalled();
  });
  it.each(["Titolo della scheda accorpata", "Fase operativa comune", "Zona di esecuzione comune", "Modalità operative comuni"])("una modifica di %s annulla il consenso, anche se si ripristina il valore precedente", label => {
    render(<AccorpaVociComputoPos {...props()} />); compila(); fireEvent.click(consenso()); expect(conferma()).toBeEnabled();
    const campo = screen.getByLabelText(label) as HTMLInputElement;
    const originale = campo.value; fireEvent.change(campo, { target: { value: originale + " aggiornato" } });
    expect(consenso()).not.toBeChecked(); fireEvent.change(campo, { target: { value: originale } });
    expect(consenso()).not.toBeChecked(); expect(conferma()).toBeDisabled();
  });
  it.each(["fonte", "assegnazione", "standard", "lavorazioni", "ditte"])("il cambio di %s non riutilizza un consenso precedente tornando ad A", tipo => {
    const p = props(); const vista = render(<AccorpaVociComputoPos {...p} />); compila(); fireEvent.click(consenso());
    const altre = structuredClone(p.selezioni);
    if (tipo === "fonte") altre[0].voce.computo!.voci[0].quantita = 123;
    if (tipo === "assegnazione") for (const s of altre) s.assegnazione = "ditta:Beta";
    if (tipo === "standard") for (const s of altre) s.standardId = "serramenti";
    vista.rerender(<AccorpaVociComputoPos {...p} selezioni={altre} lavorazioni={tipo === "lavorazioni" ? [lavorazioneVuota("nuova")] : p.lavorazioni} ditte={tipo === "ditte" ? [...p.ditte, "Gamma"] : p.ditte} />);
    expect(consenso()).not.toBeChecked();
    vista.rerender(<AccorpaVociComputoPos {...p} />); compila();
    expect(consenso()).not.toBeChecked(); expect(conferma()).toBeDisabled(); expect(p.onConferma).not.toHaveBeenCalled();
  });
  it("con 21 righe non nasconde le eccedenti e blocca soltanto la conferma dell’accorpamento", () => {
    const p = props(); render(<AccorpaVociComputoPos {...p} selezioni={fonti(21)} />);
    expect(within(screen.getByRole("region", { name: "Righe originali da accorpare" })).getAllByRole("listitem")).toHaveLength(21);
    expect(screen.getByRole("alert")).toHaveTextContent("da 2 a 20"); compila();
    expect(consenso()).toBeDisabled(); expect(conferma()).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Indietro" })); expect(p.onAnnulla).toHaveBeenCalledTimes(1); expect(p.onConferma).not.toHaveBeenCalled();
  });
  it("rende evidente una descrizione non integrale senza spacciare il titolo corto per testo completo", () => {
    const p = props(); delete p.selezioni[0].voce.computo!.voci[0].descrizione_integrale;
    render(<AccorpaVociComputoPos {...p} />);
    expect(screen.getByText("Descrizione integrale non disponibile per questa riga.")).toBeVisible();
    expect(screen.getAllByText(testo)).toHaveLength(1); expect(screen.getByRole("alert")).toHaveTextContent(/Descrizione incompleta/);
    compila(); expect(conferma()).toBeDisabled();
  });
  it("non presenta un titolo legacy corto come descrizione integrale certificata", () => {
    const p = props();
    const legacy = p.selezioni[0].voce.computo!.voci[0];
    delete legacy.descrizione_integrale; legacy.titolo = "Titolo legacy corto";
    render(<AccorpaVociComputoPos {...p} />);
    expect(screen.getByText("Descrizione integrale non disponibile per questa riga.")).toBeVisible();
    expect(screen.queryByText("Titolo legacy corto")).toBeNull();
    compila(); expect(conferma()).toBeDisabled();
  });
  it("rivalida al click e mostra un errore senza inserimenti o conferma ancora attiva", () => {
    const p = props(); render(<AccorpaVociComputoPos {...p} />); compila(); fireEvent.click(consenso());
    vi.spyOn(accorpamento, "creaAccorpamentoPos").mockImplementationOnce(() => { throw new Error("Fonte cambiata: rivedi le righe"); });
    fireEvent.click(conferma()); expect(p.onConferma).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toHaveTextContent("Fonte cambiata: rivedi le righe"); expect(consenso()).not.toBeChecked(); expect(conferma()).toBeDisabled();
    expect(screen.getByLabelText("Zona di esecuzione comune")).toHaveValue("Nord primo piano");
  });
  it("Indietro conserva selezioni e contenuto senza invocare la creazione", () => {
    const p = props(), prima = structuredClone(p.selezioni); render(<AccorpaVociComputoPos {...p} />); compila();
    fireEvent.click(screen.getByRole("button", { name: "Indietro" }));
    expect(p.onAnnulla).toHaveBeenCalledTimes(1); expect(p.onConferma).not.toHaveBeenCalled(); expect(p.selezioni).toEqual(prima);
  });
});
