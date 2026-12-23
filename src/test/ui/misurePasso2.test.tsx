import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const VOCI = vi.hoisted(() => [
  { id: "v1", descrizione: "Posa pavimento in gres", codice: "P1", unita_misura: "mq", prezzo_unitario: 30, costo_materiali: 0, costo_manodopera: 20, capitolo_nome: "Pavimenti" },
  { id: "v2", descrizione: "Rimozione pavimento esistente", codice: "P2", unita_misura: "ml", prezzo_unitario: 12, costo_materiali: 0, costo_manodopera: 9, capitolo_nome: "Pavimenti" },
]);
vi.mock("@/hooks/useEffectiveCompanyId", () => ({ useEffectiveCompanyId: () => "c1" }));
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => false }));
vi.mock("@/hooks/useProdottiListino", () => ({ useProdottiListino: () => ({ data: [] as unknown[], isFetching: false }) }));
vi.mock("@/lib/prezzario/queries", () => ({ usePrezzarioVociGlobalSearch: () => ({ data: [] as unknown[], isFetching: false }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: () => ({ select: () => ({ eq: () => ({ eq: () => ({ order: () => ({ order: () => ({ range: async () => ({ data: [] as unknown[], error: null as null }) }) }) }) }) }) }) } }));
import { ScegliVociListino, type FontiModulo } from "@/components/moduli/ScegliVociListino";
import { MisureNelComputo, MisurePasso2Provider, NotaMisuraPasso2, VociConsigliatePasso2 } from "@/components/preventivatore/MisurePasso2";
import { progressioneIniziale } from "@/lib/preventivi/progressioneVoce";
import { misurePasso2, type MisurePasso2 } from "@/lib/preventivatore/misurePasso2";

afterEach(cleanup);
const bagno = (mq: number) => misurePasso2("bagni", { immobile_superficie_mq: mq, perimetro_ml: 10, altezza_rivestimento_m: 2 });
type Riga = { id: string; descrizione: string; capitolo_nome: string; unita_misura: string; quantita: number | null; progressione_dati?: ReturnType<typeof progressioneIniziale> | null };
const riga = (id: string, descrizione: string, quantita: number | null): Riga => ({ id, descrizione, capitolo_nome: "Pavimenti", unita_misura: "mq", quantita, progressione_dati: progressioneIniziale({ quantita, vendita: 10 }) });

function Prova({ iniziali, misure, spia }: { iniziali: Riga[]; misure: MisurePasso2; spia: (v: Riga[]) => void }) {
  const [voci, setVoci] = useState(iniziali);
  return (
    <MisurePasso2Provider misure={misure} voci={voci}>
      <MisureNelComputo voci={voci} onCambia={(v) => { spia(v); setVoci(v); }} />
      {voci.map((v) => <div key={v.id} data-testid={v.id}>{v.quantita}<NotaMisuraPasso2 voce={v} /></div>)}
    </MisurePasso2Provider>
  );
}

describe("Voci già nel computo", () => {
  it("aprire non cambia niente; si vede vecchio → nuovo e si scrive solo confermando le voci spuntate", () => {
    const spia = vi.fn();
    render(<Prova iniziali={[riga("a", "Posa pavimento in gres", 1), riga("b", "Posa rivestimento pareti", null)]} misure={bagno(6)} spia={spia} />);
    expect(spia).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Rivedi" }));
    const finestra = screen.getByRole("dialog");
    expect(finestra).toHaveTextContent("1 m²");
    expect(finestra).toHaveTextContent("6 m²");
    expect(spia).not.toHaveBeenCalled();
    fireEvent.click(within(finestra).getAllByRole("checkbox")[1]);
    fireEvent.click(within(finestra).getByRole("button", { name: "Scrivi le quantità" }));
    expect(spia).toHaveBeenCalledTimes(1);
    expect(spia.mock.calls[0][0].map((v: Riga) => v.quantita)).toEqual([6, null]);
    expect(screen.getByTestId("a")).toHaveTextContent("dal passo 2: 6 m²");
    expect(screen.getByTestId("b")).not.toHaveTextContent("dal passo 2");
  });
  it("una voce vecchia senza lo stato dei dati prende la quantità ma non la nota", () => {
    const spia = vi.fn();
    render(<Prova iniziali={[{ ...riga("a", "Posa pavimento in gres", 1), progressione_dati: null }]} misure={bagno(6)} spia={spia} />);
    fireEvent.click(screen.getByRole("button", { name: "Rivedi" }));
    fireEvent.click(screen.getByRole("button", { name: "Scrivi le quantità" }));
    expect(spia.mock.calls[0][0][0]).toMatchObject({ quantita: 6, progressione_dati: null });
    expect(screen.getByTestId("a")).not.toHaveTextContent("dal passo 2");
  });
  it("«Non ora» toglie la proposta senza toccare le voci; se la misura cambia si ripropone", () => {
    const spia = vi.fn();
    const iniziali = [riga("a", "Posa pavimento in gres", 1)];
    const { rerender } = render(<Prova iniziali={iniziali} misure={bagno(6)} spia={spia} />);
    fireEvent.click(screen.getByRole("button", { name: "Non ora" }));
    expect(screen.queryByRole("button", { name: "Rivedi" })).toBeNull();
    rerender(<Prova iniziali={iniziali} misure={bagno(7)} spia={spia} />);
    expect(screen.getByRole("button", { name: "Rivedi" })).toBeInTheDocument();
    expect(spia).not.toHaveBeenCalled();
  });
});

describe("Punti da dividere e voci a corpo", () => {
  const punti = misurePasso2("elettrico", { numero_punti: 48 });
  const cad = (id: string, descrizione: string): Riga => ({ ...riga(id, descrizione, 1), unita_misura: "cad" });
  it("si scrive una parte, il resto si mette con un tocco, e più del totale non passa", () => {
    const spia = vi.fn();
    render(<Prova iniziali={[cad("a", "Punto luce deviato"), cad("b", "Punto presa 10/16 A")]} misure={punti} spia={spia} />);
    fireEvent.click(screen.getByRole("button", { name: "Rivedi" }));
    const scrivi = screen.getByRole("button", { name: "Scrivi le quantità" });
    expect(scrivi).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Quantità: Punto luce deviato"), { target: { value: "50" } });
    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(scrivi).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Quantità: Punto luce deviato"), { target: { value: "30" } });
    fireEvent.click(screen.getByRole("button", { name: "Metti qui il resto (18)" }));
    fireEvent.click(scrivi);
    expect(spia.mock.calls[0][0].map((v: Riga) => v.quantita)).toEqual([30, 18]);
    expect(screen.queryByRole("button", { name: "Rivedi" })).toBeNull();
  });
  it("a corpo: cambia solo la descrizione", () => {
    const spia = vi.fn();
    const v: Riga = { ...riga("a", "Copertura isotermica", 1), unita_misura: "corpo" };
    render(<Prova iniziali={[v]} misure={misurePasso2("piscine", { immobile_superficie_mq: 32 })} spia={spia} />);
    fireEvent.click(screen.getByRole("button", { name: "Rivedi" }));
    fireEvent.click(screen.getByRole("button", { name: "Scrivi le quantità" }));
    expect(spia.mock.calls[0][0]).toEqual([{ ...v, descrizione: "Copertura isotermica (32 m²)" }]);
  });
});

describe("Scegliendo dal listino", () => {
  const fonti = {
    verticale: "bagni", mapUnita: (u: string) => u ?? "cad",
    useCapitoli: () => ({ data: [{ id: "cap1", nome: "Pavimenti" }] }), useVoci: () => ({ data: VOCI }), useArticoli: () => ({ data: [] as unknown[] }),
  } as unknown as FontiModulo;
  const apri = (misure: MisurePasso2 | null) => {
    const onPick = vi.fn();
    const selettore = <ScegliVociListino open onOpenChange={() => {}} onPick={onPick} fonti={fonti} targetCapitolo="Pavimenti" />;
    render(<QueryClientProvider client={new QueryClient()}>{misure ? <MisurePasso2Provider misure={misure} voci={[]}>{selettore}</MisurePasso2Provider> : selettore}</QueryClientProvider>);
    return onPick;
  };
  it("la quantità parte dal passo 2, e la nota sparisce appena la si cambia", async () => {
    apri(bagno(6));
    fireEvent.click((await screen.findAllByText("Posa pavimento in gres"))[0]);
    expect(screen.getByText(/quantità dal passo 2/)).toBeInTheDocument();
    const campo = screen.getAllByRole("textbox").find((c) => (c as HTMLInputElement).value === "6")!;
    fireEvent.change(campo, { target: { value: "8" } });
    expect(screen.queryByText(/quantità dal passo 2/)).toBeNull();
  });
  it("nessuna quantità proposta per la rimozione, né fuori dai preventivatori edili", async () => {
    apri(bagno(6));
    fireEvent.click((await screen.findAllByText("Rimozione pavimento esistente"))[0]);
    expect(screen.queryByText(/quantità dal passo 2/)).toBeNull();
    cleanup();
    apri(null);
    fireEvent.click((await screen.findAllByText("Posa pavimento in gres"))[0]);
    expect(screen.queryByText(/quantità dal passo 2/)).toBeNull();
  });
});

describe("Avvisi → voci", () => {
  it("aggiunge la voce libera senza prezzo solo con il tocco", () => {
    const onCambia = vi.fn();
    render(
      <MisurePasso2Provider misure={bagno(6)} voci={[]}>
        <VociConsigliatePasso2 dati={{ accessibile: true }} voci={[] as Riga[]} listino={[]} onCambia={onCambia}
          crea={(s: { descrizione: string; quantita: number | null; prezzo_unitario: number }, capitolo_nome) => ({ ...riga("n", s.descrizione, s.quantita), capitolo_nome, prezzo: s.prezzo_unitario })} />
      </MisurePasso2Provider>,
    );
    expect(onCambia).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /Maniglioni/ }));
    expect(onCambia.mock.calls[0][0]).toEqual([expect.objectContaining({ prezzo: 0, quantita: null, capitolo_nome: "Accessibilità" })]);
  });
});
