/**
 * La scheda intera dell'intervento (29/11/2026): quello che il riquadro
 * stretto non dice, e soprattutto l'elenco «Cosa manca», che è il motivo per
 * cui esiste — serve a capire se la giornata è pronta da pubblicare.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { DettaglioIntervento } from "@/components/programmazione/DettaglioIntervento";
import type { Intervento, PersonaGiorno } from "@/lib/programmazione/giornata";
import type { FaseGiorno } from "@/hooks/useProgrammazioneGiornata";

afterEach(cleanup);

const persona = (id: string, nome: string, extra: Partial<PersonaGiorno> = {}): PersonaGiorno => ({
  id, nome, cognome: "Rossi", colore: "#888", mansione: null, operaio: true, ruolo: "operaio",
  squadraId: null, previstoOrderId: null, assenza: null, ...extra,
} as PersonaGiorno);

const base: Intervento = {
  id: "i1", tipo: "commessa", orderId: "o1", codice: "ORD-1", titolo: "Marco Gatti",
  indirizzo: "Corso Italia 16, Pavia", faseId: null, inizio: null, fine: null,
  persone: [], capoId: null, mezzi: [], note: null,
};

const vista = (i: Partial<Intervento> = {}, extra: Partial<Parameters<typeof DettaglioIntervento>[0]> = {}) => {
  const onCambia = vi.fn();
  render(
    <DettaglioIntervento
      aperto onChiudi={vi.fn()}
      i={{ ...base, ...i }}
      giorno="2026-11-30"
      commessa={{ id: "o1", codice: "ORD-1", cliente: "Marco Gatti", descrizione: "Tetto", indirizzo: "Corso Italia 16", inizio: null, telefono: "035 112233" }}
      fasi={[]}
      personaDi={new Map([["p1", persona("p1", "Luca")], ["p2", persona("p2", "Anna")]])}
      mezzoDi={new Map()}
      esternoDi={new Map()}
      squadraDellaPersona={new Map()}
      squadre={[]}
      assenti={new Set()}
      senzaDocumenti={new Set()}
      visti={{}}
      merce={[]}
      avvisi={[]}
      capoCommessa={null}
      fineLavori={null}
      onCambia={onCambia}
      onTogliRisorsa={vi.fn()}
      onTogli={vi.fn()}
      onDuplica={vi.fn()}
      onFisso={vi.fn()}
      onSalvaSquadra={vi.fn()}
      {...extra}
    />,
  );
  return onCambia;
};

describe("DettaglioIntervento", () => {
  it("dice cosa manca: nessuno, nessun orario, nessun mezzo", () => {
    vista();
    expect(screen.getByText("Cosa manca")).toBeInTheDocument();
    expect(screen.getByText(/Non c'è nessuno/)).toBeInTheDocument();
    expect(screen.getByText(/Nessun orario/)).toBeInTheDocument();
    expect(screen.getByText(/Nessun mezzo assegnato/)).toBeInTheDocument();
  });

  it("con due persone e nessun capo lo dice; con un capo non lo dice più", () => {
    vista({ persone: ["p1", "p2"] });
    expect(screen.getByText(/Nessun capocantiere/)).toBeInTheDocument();
    cleanup();
    vista({ persone: ["p1", "p2"], capoId: "p1" });
    expect(screen.queryByText(/Nessun capocantiere/)).not.toBeInTheDocument();
  });

  it("senza indirizzo avvisa che chi esce non sa dove andare", () => {
    vista({ indirizzo: null }, { commessa: undefined });
    expect(screen.getByText(/Manca l'indirizzo/)).toBeInTheDocument();
  });

  it("quante persone mancano sul previsto", () => {
    vista({ persone: ["p1"], servono: 3 });
    expect(screen.getByText(/Mancano 2 persone su 3/)).toBeInTheDocument();
  });

  it("il telefono del cliente è richiamabile: il riquadro non lo mostra da nessuna parte", () => {
    vista();
    expect(screen.getByRole("link", { name: /035 112233/ })).toHaveAttribute("href", "tel:035112233");
  });

  it("l'indirizzo e le note si correggono da qui", () => {
    const onCambia = vista();
    // Scrivendolo a mano la posizione non c'è più: va riscelta dai suggerimenti.
    fireEvent.change(screen.getByLabelText("Indirizzo dell'intervento"), { target: { value: "Via Nuova 4" } });
    expect(onCambia).toHaveBeenCalledWith({ indirizzo: "Via Nuova 4", punto: null });
    fireEvent.change(screen.getByLabelText("Note dell'intervento"), { target: { value: "Chiavi dal portiere" } });
    expect(onCambia).toHaveBeenCalledWith({ note: "Chiavi dal portiere" });
  });

  it("scegliere la lavorazione la manda all'intervento, e riscegliendola la toglie", () => {
    const fasi: FaseGiorno[] = [{ id: "f1", orderId: "o1", nome: "Tinteggiature", stato: "aperta", attivaOggi: true, percentuale: 20, dal: null, al: null, note: null }];
    const onCambia = vista({}, { fasi });
    fireEvent.click(screen.getByRole("button", { name: /Tinteggiature/ }));
    expect(onCambia).toHaveBeenCalledWith({ faseId: "f1" });
    cleanup();
    const onCambia2 = vista({ faseId: "f1" }, { fasi });
    fireEvent.click(screen.getByRole("button", { name: /Tinteggiature/ }));
    expect(onCambia2).toHaveBeenCalledWith({ faseId: null });
  });

  it("permette di scegliere la lavorazione di un'assistenza senza commessa", () => {
    const fasi: FaseGiorno[] = [{ id: "fa", orderId: "t1", nome: "Verifica guasto", stato: "da_fare", attivaOggi: true, percentuale: 0, dal: null, al: null, note: null }];
    const onCambia = vista({ tipo: "manutenzione", orderId: null, fonteId: "t1" }, { fasi, commessa: undefined });
    fireEvent.click(screen.getByRole("button", { name: /Verifica guasto/ }));
    expect(onCambia).toHaveBeenCalledWith({ faseId: "fa" });
  });
  it("mantiene rimovibile la fase dell'assistenza dopo il completamento", () => {
    const fasi: FaseGiorno[] = [{ id: "fa", orderId: "t1", nome: "Verifica guasto", stato: "completata", attivaOggi: false, percentuale: 100, dal: null, al: null, note: null }];
    const onCambia = vista({ tipo: "manutenzione", orderId: null, fonteId: "t1", faseId: "fa" }, { fasi, commessa: undefined });
    fireEvent.click(screen.getByRole("button", { name: /Verifica guasto/ }));
    expect(onCambia).toHaveBeenCalledWith({ faseId: null });
  });

  it("l'orario si mette da qui, ed è alternativo al momento della giornata", () => {
    const onCambia = vista();
    fireEvent.change(screen.getByLabelText("Ora d'inizio"), { target: { value: "08:00" } });
    expect(onCambia).toHaveBeenCalledWith(expect.objectContaining({ inizio: "08:00", momento: null }));
    fireEvent.click(screen.getByRole("button", { name: "Dopo" }));
    expect(onCambia).toHaveBeenCalledWith({ inizio: null, fine: null, momento: "dopo" });
  });

  it("quante persone servono si dice da qui", () => {
    const onCambia = vista();
    fireEvent.change(screen.getByLabelText("Quante persone servono"), { target: { value: "3" } });
    expect(onCambia).toHaveBeenCalledWith({ servono: 3 });
  });

  it("l'intervento a posto non mostra l'elenco di cosa manca", () => {
    vista({ persone: ["p1"], capoId: "p1", inizio: "08:00", mezzi: ["m1"], faseId: "f1" });
    expect(screen.queryByText("Cosa manca")).not.toBeInTheDocument();
  });
});
