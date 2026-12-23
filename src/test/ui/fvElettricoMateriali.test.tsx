import { useState } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { FvDimensionamentoStringhe } from "@/components/fotovoltaico/FvDimensionamentoStringhe";
import { FvMaterialiFissaggio } from "@/components/fotovoltaico/FvMaterialiFissaggio";
import type { RigaExtraFv } from "@/lib/fotovoltaico/fissaggiTetto";
import type { DisegnoCommercialeFv, ElettricoFv } from "../../../supabase/functions/_shared/fvDisegnoCommerciale";

afterEach(cleanup);
const inverter = { id: "i1", nome: "Inverter 6 kW", kw: 6, quantita: 1 };

it("ogni falda ha la sua fila e i conti tornano", () => {
  render(<FvDimensionamentoStringhe gruppi={[{ nome: "Est", pannelli: 8 }, { nome: "Ovest", pannelli: 8 }]} potenzaModuloW={450} inverter={inverter}/>);
  // Dati tipici: niente «Torna» finché qualcuno non guarda le schede.
  expect(screen.getByText("Da confermare")).toBeTruthy();
  expect(screen.getByText("Est")).toBeTruthy();
  expect(screen.getByText("Ovest")).toBeTruthy();
});
it("controllate le schede, il collegamento torna", () => {
  function Monta() { const [e, setE] = useState<ElettricoFv | undefined>(); return <FvDimensionamentoStringhe gruppi={[{ nome: "Sud", pannelli: 12 }]} potenzaModuloW={450} pannelloId="p1" inverter={inverter} elettrico={e} onElettrico={setE}/>; }
  render(<Monta/>);
  fireEvent.click(screen.getByText("Ho controllato, i dati sono giusti"));
  expect(screen.getByText("Torna")).toBeTruthy();
  const corto = screen.getByLabelText("Corrente di corto per ingresso (A)", { selector: "input" });
  fireEvent.change(corto, { target: { value: "8" } }); fireEvent.blur(corto);
  expect(screen.getByText("Da rivedere")).toBeTruthy();
  expect(screen.getByText(/si può guastare/)).toBeTruthy();
});
it("volt del pannello non confermati: avvisa se il modello più alto di quella misura romperebbe l'inverter", () => {
  const misure = { corto: 1.134, lungo: 1.762, stimato: true };
  const props = { potenzaModuloW: 450, modulo: misure, pannelloId: "p1", inverter };
  const { rerender } = render(<FvDimensionamentoStringhe {...props} gruppi={[{ nome: "Sud", pannelli: 12 }]}/>);
  expect(screen.getByText(/arrivano a 53 V: con 12 in fila/)).toBeTruthy();
  rerender(<FvDimensionamentoStringhe {...props} gruppi={[{ nome: "Sud", pannelli: 9 }]}/>);
  expect(screen.queryByText(/arrivano a/)).toBeNull();
  rerender(<FvDimensionamentoStringhe {...props} gruppi={[{ nome: "Sud", pannelli: 12 }]} elettrico={{ inverterId: "i1", pannelloId: "p1", voc: 39.6 }}/>);
  expect(screen.queryByText(/arrivano a/)).toBeNull();
});
it("col kit dice che usa dati tipici", () => {
  render(<FvDimensionamentoStringhe gruppi={[{ nome: "", pannelli: 12 }]} potenzaModuloW={450} inverter={{ id: "kit:1", delKit: true }}/>);
  expect(screen.getByText(/Inverter compreso nel kit/)).toBeTruthy();
});
it("pochi pannelli su una falda: lo dice con parole semplici; con gli ottimizzatori no", () => {
  const props = { gruppi: [{ nome: "Est", pannelli: 11 }, { nome: "Ovest", pannelli: 1 }], potenzaModuloW: 450, inverter };
  const { rerender } = render(<FvDimensionamentoStringhe {...props}/>);
  expect(screen.getByText("Da rivedere")).toBeTruthy();
  expect(screen.getByText(/Ovest: la fila è corta \(1\)/)).toBeTruthy();
  rerender(<FvDimensionamentoStringhe {...props} ottimizzatori/>);
  expect(screen.queryByText(/fila è corta/)).toBeNull();
});
it("i dati della scheda si salvano per quell'inverter e non valgono per un altro", () => {
  const salva = vi.fn();
  const gruppi = [{ nome: "Sud", pannelli: 12 }];
  const { rerender } = render(<FvDimensionamentoStringhe gruppi={gruppi} potenzaModuloW={450} pannelloId="p1" inverter={inverter} onElettrico={salva}/>);
  const campo = screen.getByLabelText("Tensione massima (V)", { selector: "input" });
  fireEvent.change(campo, { target: { value: "500" } }); fireEvent.blur(campo);
  expect(salva).toHaveBeenLastCalledWith(expect.objectContaining({ inverterId: "i1", pannelloId: "p1", vMaxDc: 500 }));
  const elettrico = { inverterId: "i1", pannelloId: "p1", vMaxDc: 500 };
  rerender(<FvDimensionamentoStringhe gruppi={gruppi} potenzaModuloW={450} pannelloId="p1" inverter={inverter} elettrico={elettrico} onElettrico={salva}/>);
  expect(screen.getByText(/corretti a mano/)).toBeTruthy();
  rerender(<FvDimensionamentoStringhe gruppi={gruppi} potenzaModuloW={450} pannelloId="p1" inverter={{ ...inverter, id: "i2" }} elettrico={elettrico} onElettrico={salva}/>);
  expect(screen.getByText(/valori tipici/)).toBeTruthy();
});
it("i materiali entrano nel preventivo, si aggiornano tenendo i prezzi e si tolgono senza toccare il resto", () => {
  const piano = (n: number) => ({ modalita: "disegno_commerciale", versione: 1, distanzaBordo: .3, spazioModuli: .03, modulo: { corto: 1.13, lungo: 1.8, stimato: true }, schema3d: { altezza: 6, pendenza: 30 }, ostacoli: [],
    falde: [{ id: "f", nome: "Falda 1", punti: [{ x: 0, y: 0 }, { x: 14, y: 0 }, { x: 14, y: 5 }, { x: 0, y: 5 }] }],
    pannelli: Array.from({ length: n }, (_, i) => ({ id: `m${i}`, faldaId: "f", x: 1 + i * 1.16, y: 1, orizzontale: false })) }) as unknown as DisegnoCommercialeFv;
  const altra: RigaExtraFv = { uid: "mia", listino_id: null, descrizione: "Ponteggio", quantita: 1, prezzo_vendita: 500, prezzo_acquisto: null };
  let righe: RigaExtraFv[] = [];
  function Monta({ n }: { n: number }) { const [extra, setExtra] = useState([altra]); righe = extra; return <FvMaterialiFissaggio piano={piano(n)} extra={extra} modificabile onExtra={setExtra}/>; }
  const { rerender } = render(<Monta n={4}/>);
  fireEvent.click(screen.getByText("Aggiungi al preventivo"));
  expect(righe[0]).toBe(altra);
  const ganci = () => righe.find((r) => r.uid === "fv-fissaggi-appoggi")!;
  const prima = ganci().quantita;
  const prezzo = screen.getByLabelText("Prezzo di Ganci o staffe da tetto");
  fireEvent.change(prezzo, { target: { value: "4.5" } }); fireEvent.blur(prezzo);
  expect(ganci().prezzo_vendita).toBe(4.5);
  rerender(<Monta n={8}/>);
  fireEvent.click(screen.getByText("Aggiorna le quantità"));
  expect(ganci().quantita).toBeGreaterThan(prima);
  expect(ganci().prezzo_vendita).toBe(4.5);
  fireEvent.click(screen.getByText("Togli dal preventivo"));
  expect(righe).toEqual([altra]);
});
