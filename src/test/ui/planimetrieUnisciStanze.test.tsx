import "@testing-library/jest-dom/vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { createRef } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { it, expect, vi } from "vitest";
import EditorPlanimetria, { type ControlliEditorPlanimetria } from "@/components/planimetrie/editor/EditorPlanimetria";
import { aPlanimetria, daPlanimetria, piantaVuota } from "@/components/planimetrie/editor/adattatore";
import { aggiungiStanza, aggiungiElemento, aggiungiApertura, rettangolo } from "@/components/planimetrie/editor/comandi";
import { preparaModificaCad, applicaModificaCad } from "@/components/planimetrie/editor/comandiCad";
import { CATALOGO } from "@/components/planimetrie/editor/catalogo";
import { studioVariante } from "@/lib/planimetrie/studioImmobiliare";
import { validaPlanimetria, type Planimetria } from "../../../shared/planimetrie/modello";
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: null as { id: string } | null }) }));

function casa() {
  const salone = aggiungiStanza(piantaVuota(), rettangolo({ x: 0, y: 0 }, { x: 600, y: 400 }), { nome: "Sala", destinazione: "soggiorno" });
  const camera = aggiungiStanza(salone.pianta, rettangolo({ x: 0, y: 400 }, { x: 310, y: 700 }), { nome: "Camera", destinazione: "camera" });
  const bagno = aggiungiStanza(camera.pianta, rettangolo({ x: 310, y: 400 }, { x: 600, y: 700 }), { nome: "Bagno", destinazione: "bagno" });
  const muro = bagno.pianta.muri.find(m => m.p1.y === 400 && m.p2.y === 400 && Math.abs(m.p1.x - m.p2.x) === 600)!;
  const vano = aggiungiApertura(bagno.pianta, muro.id, "porta", Math.abs(muro.p1.x - 130));
  const portaBagno = aggiungiApertura(vano.pianta, muro.id, "porta", Math.abs(muro.p1.x - 460));
  const letto = aggiungiElemento(portaBagno.pianta, CATALOGO.find(a => a.tipo === "letto_singolo")!, {x: 180, y: 520});
  const presa = aggiungiElemento(letto.pianta, CATALOGO.find(a => a.tipo === "presa")!, {x: 95, y: 420});
  const quadro = aggiungiElemento(presa.pianta, CATALOGO.find(a => a.tipo === "quadro_elettrico")!, {x: 100, y: 220});
  const doc = aPlanimetria(quadro.pianta);
  const livello = doc.livelli[0];
  livello.fatto.elementi.find(e => e.id === presa.id)!.localeId = camera.id;
  livello.proposte = [{ ...livello.fatto, id: "A", nome: "A", tracciatiImpianti: [{ linea: "elettrica", daId: quadro.id, aId: presa.id, vertici: [{x: 100,y:-220}, {x:95,y:-420}] }] }];
  return {doc, muro, sala: salone.id, camera: camera.id, letto: letto.id, presa: presa.id, porta: portaBagno.id};
}

it("unisce dal pannello, mostra porte e nome, rimuove gli arredi scelti e mantiene la rete dopo il salvataggio", async () => {
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  try {
    const f = casa(), controlli = createRef<ControlliEditorPlanimetria>();
    const cambia = vi.fn<(doc: Planimetria) => void>();
    render(<MemoryRouter><QueryClientProvider client={new QueryClient()}>
      <EditorPlanimetria piantaIniziale={f.doc} propostaIniziale="A" controlli={controlli} onChange={cambia} />
    </QueryClientProvider></MemoryRouter>);
    act(() => controlli.current!.evidenzia({tipo:"locale",id:f.sala},"progetto"));
    fireEvent.click(await screen.findByRole("button", {name:"Unisci stanze"}));
    const dialogo = within(screen.getByRole("dialog", {name:"Unisci stanze"}));
    fireEvent.change(dialogo.getByLabelText("Stanza da unire"), {target:{value:f.camera}});
    expect(dialogo.getByText(/Aperture da demolire/)).toHaveTextContent("porta");
    expect(dialogo.getByText(/Tratto comune/)).toHaveTextContent("3,10 m");
    const arredi = dialogo.getByRole("checkbox");
    expect(arredi).not.toBeChecked();
    fireEvent.click(arredi);
    fireEvent.change(dialogo.getByLabelText("Nome del nuovo ambiente"), {target:{value:"Living"}});
    fireEvent.click(dialogo.getByRole("button", {name:"Conferma unione"}));
    const esito = cambia.mock.lastCall![0];
    for (const doc of [esito, aPlanimetria(daPlanimetria(esito, "pt", "A"), esito, "pt", "A")]) {
      expect(validaPlanimetria(doc), JSON.stringify(validaPlanimetria(doc))).toMatchObject({ok:true});
      const proposta = doc.livelli[0].proposte[0];
      expect(proposta.locali.map(l => l.nome).sort()).toEqual(["Bagno","Living"]);
      const living = proposta.locali.find(l => l.nome === "Living")!;
      expect(proposta.elementi.some(e => e.id === f.letto)).toBe(false);
      expect(proposta.elementi.find(e => e.id === f.presa)?.localeId).toBe(living.id);
      expect(proposta.tracciatiImpianti).toEqual(f.doc.livelli[0].proposte[0].tracciatiImpianti);
      expect(proposta.aperture.find(a => a.id === f.porta)?.stato).toBe("esistente");
      expect(doc.livelli[0].fatto.locali).toHaveLength(3);
      expect(doc.livelli[0].fatto.elementi.some(e => e.id === f.letto)).toBe(true);
      expect(studioVariante(doc, "A").righe.find(r => r.descrizione === "Demolizione tramezzo")?.quantita).toBe(8.37);
    }
    fireEvent.keyDown(window, { key: "z", ctrlKey: true });
    expect(cambia.mock.lastCall![0].livelli[0].proposte[0].locali).toHaveLength(3);
  } finally { vi.unstubAllGlobals(); }
});

it("Taglia all’incrocio conserva entrambi i tratti, le porte e i costi", () => {
  const f = casa(), pianta = daPlanimetria(f.doc);
  const riferimento = pianta.muri.find(m => m.p1.x === 310 && m.p2.x === 310)!;
  const anteprima = preparaModificaCad(pianta, {comando:"taglia", vista:"progetto", riferimento, bersaglio:f.muro, cursore:f.muro.p1});
  expect(anteprima.ok).toBe(true);
  if (!anteprima.ok) throw Error("Taglio mancante");
  const divisa = applicaModificaCad(pianta, anteprima).pianta;
  const doc = aPlanimetria(divisa, f.doc);
  expect(validaPlanimetria(doc), JSON.stringify(validaPlanimetria(doc))).toMatchObject({ok:true});
  expect(doc.livelli[0].proposte[0].muri.filter(m => m.muroDiFattoId === f.muro.id).map(m => m.stato)).toEqual(["esistente","esistente"]);
  expect(doc.livelli[0].proposte[0].aperture.every(a => a.stato === "esistente")).toBe(true);
  expect(studioVariante(doc,"A").righe.some(r => r.descrizione === "Demolizione tramezzo" || r.descrizione === "Nuovo tramezzo")).toBe(false);
});

it("Taglia dalla barra divide il muro selezionato solo all’incrocio", async () => {
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  try {
    const f = casa(), cambia = vi.fn<(doc: Planimetria) => void>();
    const partenza = f.doc.livelli[0].proposte[0];
    const riferimento = partenza.muri.find(m => m.p1.x === 310 && m.p2.x === 310)!;
    const { container } = render(<MemoryRouter><QueryClientProvider client={new QueryClient()}>
      <EditorPlanimetria piantaIniziale={f.doc} propostaIniziale="A" onChange={cambia} />
    </QueryClientProvider></MemoryRouter>);
    fireEvent.click(screen.getByRole("button", { name: "Ritocca pareti" }));
    fireEvent.click(screen.getByRole("button", { name: "Taglia" }));
    for (const id of [riferimento.id, f.muro.id]) {
      const asse = container.querySelector('[data-tipo="muro"][data-id="' + id + '"]')!;
      fireEvent.pointerDown(asse, {button:0,pointerId:1,clientX:300,clientY:300});
      fireEvent.pointerUp(asse, {button:0,pointerId:1,clientX:300,clientY:300});
    }
    expect(await screen.findByText("Parete divisa all’incrocio. I tratti restano esistenti.")).toBeInTheDocument();
    const proposta = cambia.mock.lastCall![0].livelli[0].proposte[0];
    expect(proposta.muri.filter(m => m.muroDiFattoId === f.muro.id)).toHaveLength(2);
    expect(proposta.locali).toEqual(partenza.locali);
    expect(proposta.muri.every(m => m.stato === "esistente")).toBe(true);
  } finally { vi.unstubAllGlobals(); }
});

it("con due lati comuni richiede la scelta del tratto e consente di annullare senza lavori", async () => {
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  try {
    const sala = aggiungiStanza(piantaVuota(), [{x:0,y:0},{x:600,y:0},{x:600,y:300},{x:300,y:300},{x:300,y:600},{x:0,y:600}], {nome:"Sala"});
    const camera = aggiungiStanza(sala.pianta, rettangolo({x:300,y:300},{x:600,y:600}), {nome:"Camera"});
    const doc = aPlanimetria(camera.pianta), controlli = createRef<ControlliEditorPlanimetria>();
    const cambia = vi.fn<(doc: Planimetria) => void>();
    render(<MemoryRouter><QueryClientProvider client={new QueryClient()}>
      <EditorPlanimetria piantaIniziale={doc} vistaIniziale="progetto" controlli={controlli} onChange={cambia} />
    </QueryClientProvider></MemoryRouter>);
    act(() => controlli.current!.evidenzia({tipo:"locale",id:sala.id},"progetto"));
    fireEvent.click(screen.getByRole("button", {name:"Unisci stanze"}));
    const dialogo = within(screen.getByRole("dialog", {name:"Unisci stanze"}));
    fireEvent.change(dialogo.getByLabelText("Stanza da unire"), {target:{value:camera.id}});
    const tratti = dialogo.getByLabelText(/Le stanze condividono più tratti/);
    expect(within(tratti).getAllByRole("option")).toHaveLength(3);
    expect(dialogo.getByRole("button", {name:"Conferma unione"})).toBeDisabled();
    fireEvent.change(tratti, {target:{value:"1"}});
    expect(dialogo.getByRole("button", {name:"Conferma unione"})).toBeEnabled();
    fireEvent.click(dialogo.getByRole("button",{name:"Annulla"}));
    expect(cambia.mock.lastCall![0].livelli[0].proposte).toHaveLength(0);
  } finally { vi.unstubAllGlobals(); }
});
