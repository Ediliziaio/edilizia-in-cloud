import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { InterventiEdiliziDialog } from "@/components/planimetrie/editor/InterventiEdiliziDialog";
import { CATALOGO_INTERVENTI_EDILIZI, creaInterventoEdilizio, type InterventoEdilizio } from "../../../shared/planimetrie/interventiEdilizi.ts";
import type { StatoPianta } from "../../../shared/planimetrie/modello.ts";
vi.mock("@/components/planimetrie/editor/SelettoreInstallatoReale", () => ({ SelettoreInstallatoReale: () => <p>Collegamento archivio verificato dal selettore dedicato</p> }));
const pianta: StatoPianta = { muri: [], aperture: [], elementi: [], testi: [], quote: [], locali: [{ id: "bagno", nome: "Bagno reale", destinazione: "bagno", contorno: [{ x: 0, y: 0 }, { x: 400, y: 0 }, { x: 400, y: 300 }, { x: 0, y: 300 }], altezza: 270, origine: "rilevata" }] };
beforeEach(() => {
  vi.stubGlobal("DOMPoint", class { x: number; y: number; constructor(x: number, y: number) { this.x = x; this.y = y; } matrixTransform() { return { x: this.x, y: this.y }; } });
  Object.defineProperty(SVGSVGElement.prototype, "getScreenCTM", { configurable: true, value: () => ({ inverse: () => ({}) }) });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
function apri(interventi: InterventoEdilizio[] = []) {
  const onSalva = vi.fn(), onChiudi = vi.fn();
  render(<InterventiEdiliziDialog pianta={pianta} interventi={interventi} onSalva={onSalva} onChiudi={onChiudi}/>);
  return { onSalva, onChiudi };
}
function aggiungi(famiglia = "risanamento") {
  fireEvent.change(screen.getByLabelText("Famiglia di intervento"), { target: { value: famiglia } });
  fireEvent.click(screen.getByRole("button", { name: "Aggiungi intervento" }));
}
describe("compilazione guidata di interventi veri nella proposta", () => {
  it.each(CATALOGO_INTERVENTI_EDILIZI)("apre i dati specifici e salva una bozza della famiglia $id", scheda => {
    const { onSalva, onChiudi } = apri(); aggiungi(scheda.id);
    for (const campo of scheda.campi) {
      const nome = `${campo.nome}${campo.unita ? ` (${campo.unita})` : ""}${campo.richiesto ? " *" : ""}`;
      expect(screen.getByLabelText(nome)).toBeVisible();
      fireEvent.change(screen.getByLabelText(nome), { target: { value: campo.tipo === "numero" ? "20" : `Riscontro ${campo.id}` } });
    }
    fireEvent.click(screen.getByRole("button", { name: "Salva interventi nella proposta" }));
    expect(onSalva).toHaveBeenCalledOnce(); expect(onChiudi).toHaveBeenCalledOnce();
    const salvata = onSalva.mock.calls[0][0][0] as InterventoEdilizio;
    expect(salvata.famiglia).toBe(scheda.id);
    expect(Object.keys(salvata.datiTecnici)).toHaveLength(scheda.campi.length);
    expect(salvata.verifiche.every(v => v.esito === "attesa")).toBe(true);
  });
  it("collega la superficie reale e conserva le modifiche solo al salvataggio", () => {
    const iniziale = creaInterventoEdilizio("risanamento", "intervento-1");
    const { onSalva } = apri([iniziale]);
    fireEvent.change(screen.getByLabelText("Seleziona oggetto dall'elenco"), { target: { value: "locale|bagno" } });
    expect(screen.getAllByText(/12 mq/).length).toBeGreaterThan(0);
    expect(screen.getByText(/Oggetti collegati: locale bagno/)).toBeVisible();
    fireEvent.change(screen.getByLabelText("Titolo intervento"), { target: { value: "Umidità bagno reale" } });
    expect(iniziale.titolo).not.toBe("Umidità bagno reale"); expect(iniziale.oggetti).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "Salva interventi nella proposta" }));
    expect(onSalva.mock.calls[0][0][0]).toMatchObject({ titolo: "Umidità bagno reale", oggetti: [{ tipo: "locale", id: "bagno" }] });
  });
  it("disegna una porzione SVG con fonte e origine e la salva come geometria computabile", () => {
    const { onSalva } = apri(); aggiungi();
    fireEvent.change(screen.getByLabelText("Fonte del disegno e delle misure"), { target: { value: "Rilievo metrico" } });
    fireEvent.change(screen.getByLabelText("Origine della misura"), { target: { value: "rilevata" } });
    fireEvent.click(screen.getByRole("button", { name: "Disegna area" }));
    const svg = screen.getByRole("img", { name: "Disegno della porzione di intervento" });
    for (const [clientX, clientY] of [[0, 0], [400, 0], [400, -300], [0, -300]]) fireEvent.click(svg, { clientX, clientY });
    fireEvent.click(screen.getByRole("button", { name: "Termina disegno" }));
    expect(screen.getAllByText(/12 mq/).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole("button", { name: "Salva interventi nella proposta" }));
    expect(onSalva.mock.calls[0][0][0].geometrie[0]).toMatchObject({ tipo: "area", origine: "rilevata", fonte: "Rilievo metrico", punti: [{ x: 0, y: 0 }, { x: 400, y: 0 }, { x: 400, y: 300 }, { x: 0, y: 300 }] });
  });
  it("crea nodi e un tratto disegnato, con diametro e quote modificabili", () => {
    const { onSalva } = apri(); aggiungi("reti_esterne");
    fireEvent.click(screen.getByRole("button", { name: "Aggiungi nodi" }));
    const svg = screen.getByRole("img", { name: "Disegno della porzione di intervento" });
    fireEvent.click(svg, { clientX: 0, clientY: 0 }); fireEvent.click(svg, { clientX: 300, clientY: -400 });
    fireEvent.click(screen.getByRole("button", { name: "Collega nodi" }));
    const partenza = screen.getByLabelText("Nodo di partenza") as HTMLSelectElement;
    const arrivo = screen.getByLabelText("Nodo di arrivo") as HTMLSelectElement;
    fireEvent.change(partenza, { target: { value: partenza.options[1].value } }); fireEvent.change(arrivo, { target: { value: arrivo.options[2].value } });
    fireEvent.click(screen.getByRole("button", { name: "Termina collegamento" }));
    fireEvent.change(screen.getByLabelText("Diametro (mm) tratto 1"), { target: { value: "100" } });
    fireEvent.change(screen.getByLabelText("Quota inizio (cm) tratto 1"), { target: { value: "0" } });
    fireEvent.change(screen.getByLabelText("Quota fine (cm) tratto 1"), { target: { value: "-10" } });
    fireEvent.click(screen.getByRole("button", { name: "Salva interventi nella proposta" }));
    const i = onSalva.mock.calls[0][0][0]; expect(i.nodi).toHaveLength(2); expect(i.tratti[0]).toMatchObject({ diametroMm: 100, quotaInizioCm: 0, quotaFineCm: -10 });
  });
  it("documenta le esclusioni e rifiuta evidenze eseguibili", () => {
    const { onSalva } = apri(); aggiungi();
    const spec = CATALOGO_INTERVENTI_EDILIZI[0];
    fireEvent.change(screen.getByLabelText(`Scelta: ${spec.voci[0].nome}`), { target: { value: "esclusa" } });
    fireEvent.change(screen.getByLabelText(`Motivazione: ${spec.voci[0].nome}`), { target: { value: "Già eseguita da terzi, verbale allegato" } });
    fireEvent.change(screen.getByLabelText("Titolo evidenza"), { target: { value: "Foto" } });
    fireEvent.change(screen.getByLabelText("Riferimento evidenza"), { target: { value: "javascript:alert(1)" } });
    fireEvent.click(screen.getByRole("button", { name: "Aggiungi evidenza" }));
    expect(screen.getByRole("alert")).toHaveTextContent("riferimento sicuro");
    fireEvent.change(screen.getByLabelText("Riferimento evidenza"), { target: { value: "foto:rilievo" } });
    fireEvent.click(screen.getByRole("button", { name: "Aggiungi evidenza" }));
    fireEvent.click(screen.getByRole("button", { name: "Salva interventi nella proposta" }));
    expect(onSalva.mock.calls[0][0][0]).toMatchObject({ evidenze: [expect.objectContaining({ riferimento: "foto:rilievo" })], lavorazioni: expect.arrayContaining([expect.objectContaining({ scelta: "esclusa", motivazione: "Già eseguita da terzi, verbale allegato" })]) });
  });
  it("permette di chiudere senza mutare la proposta ed espone sola lettura", () => {
    const onSalva = vi.fn(), onChiudi = vi.fn();
    render(<InterventiEdiliziDialog pianta={pianta} interventi={[creaInterventoEdilizio("gas", "gas")]} solaLettura onSalva={onSalva} onChiudi={onChiudi}/>);
    expect(screen.getByLabelText("Titolo intervento")).toBeDisabled();
    expect(screen.getByRole("button", { name: "Salva interventi nella proposta" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Chiudi senza salvare" }));
    expect(onChiudi).toHaveBeenCalledOnce(); expect(onSalva).not.toHaveBeenCalled();
  });
});
