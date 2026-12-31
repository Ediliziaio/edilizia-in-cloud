import { describe, expect, it, vi, afterEach } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { RipartizioneMovimento, type CandidatoRipartizione } from "@/components/tesoreria/RipartizioneMovimento";

globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
afterEach(cleanup);

const c = (id: string, residuo: number, tipo: CandidatoRipartizione["tipo"] = "documento"): CandidatoRipartizione =>
  ({ key: id, tipo, id, titolo: `F-${id} — Rossi`, residuo });
const apri = (resto: number, candidati: CandidatoRipartizione[]) => {
  const onConferma = vi.fn();
  render(<RipartizioneMovimento resto={resto} candidati={candidati} inCorso={false} etichettaDocumenti="fatture" onConferma={onConferma} />);
  return onConferma;
};
const scegli = (id: string) => fireEvent.click(screen.getByRole("checkbox", { name: `Scegli F-${id} — Rossi` }));
const importo = (id: string) => screen.getByLabelText(`Importo per F-${id} — Rossi`) as HTMLInputElement;
const conferma = () => screen.getByRole("button", { name: "Conferma" });

describe("un movimento su più documenti", () => {
  it("riempie gli importi fino a esaurire il bonifico", () => {
    const onConferma = apri(1000, [c("a", 700), c("b", 700)]);
    scegli("a"); scegli("b");
    expect(importo("a").value).toBe("700,00");
    expect(importo("b").value).toBe("300,00");
    expect(screen.getByText(/movimento coperto/)).toBeInTheDocument();
    fireEvent.click(conferma());
    expect(onConferma).toHaveBeenCalledWith([
      { tipo: "documento", id: "a", importo: 700 },
      { tipo: "documento", id: "b", importo: 300 },
    ], "", ["F-a — Rossi", "F-b — Rossi"]);
  });

  it("acconto: si cambia l'importo e il resto si abbina dopo", () => {
    const onConferma = apri(1000, [c("a", 5000)]);
    scegli("a");
    fireEvent.change(importo("a"), { target: { value: "400" } });
    expect(screen.getByText(/restano .*600,00.* da abbinare dopo/)).toBeInTheDocument();
    fireEvent.click(conferma());
    expect(onConferma.mock.calls[0][0]).toEqual([{ tipo: "documento", id: "a", importo: 400 }]);
  });

  it("non lascia confermare più del movimento o del residuo", () => {
    apri(100, [c("a", 80), c("b", 80)]);
    scegli("a"); scegli("b");
    fireEvent.change(importo("b"), { target: { value: "50" } });
    expect(screen.getByText(/più del movimento/)).toBeInTheDocument();
    expect(conferma()).toBeDisabled();
    fireEvent.change(importo("b"), { target: { value: "90" } });
    expect(screen.getByText(/al massimo/)).toBeInTheDocument();
    expect(conferma()).toBeDisabled();
  });

  it("propone le fatture che fanno esattamente l'importo", () => {
    const onConferma = apri(300, [c("a", 100), c("b", 200), c("c", 999)]);
    fireEvent.click(screen.getByRole("button", { name: /fanno esattamente/ }));
    fireEvent.click(conferma());
    expect(onConferma.mock.calls[0][0]).toHaveLength(2);
  });

  it("togliendo la spunta sparisce la riga", () => {
    apri(100, [c("a", 80)]);
    scegli("a"); scegli("a");
    expect(screen.queryByLabelText("Importo per F-a — Rossi")).toBeNull();
    expect(conferma()).toBeDisabled();
  });
});

it('collega una prova senza presentarla come un nuovo incasso e mantiene il limite residuo', () => {
  const onConferma = apri(62000, [c('pagata', 62000, 'prova_fattura')]);
  expect(screen.getByText('Importo ancora da documentare in banca')).toBeInTheDocument();
  scegli('pagata');
  fireEvent.change(importo('pagata'), { target: { value: '62000,01' } });
  expect(conferma()).toBeDisabled();
  fireEvent.change(importo('pagata'), { target: { value: '62000' } });
  fireEvent.click(conferma());
  expect(onConferma).toHaveBeenCalledWith([{ tipo: 'prova_fattura', id: 'pagata', importo: 62000 }], '', ['F-pagata — Rossi']);
});

describe("la tendina dei documenti", () => {
  it("si apre da sola, tiene le scelte nella finestra e si chiude senza perderle", () => {
    render(<RipartizioneMovimento resto={1000} candidati={Array.from({ length: 23 }, (_, i) => c(String(i), 10 + i))}
      inCorso={false} etichettaDocumenti="scadenze" onConferma={vi.fn()} altre={<button>Pagina dopo</button>} />);
    expect(screen.getAllByRole("checkbox")).toHaveLength(23);
    expect(screen.getByText("Pagina dopo")).toBeInTheDocument();
    scegli("20");
    fireEvent.keyDown(screen.getByRole("textbox", { name: "Cerca documenti da collegare" }), { key: "Escape" });
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(importo("20").value).toBe("30,00");
    fireEvent.click(screen.getByRole("button", { name: "Rimuovi F-20 — Rossi" }));
    expect(screen.queryByLabelText("Importo per F-20 — Rossi")).toBeNull();
    expect(conferma().parentElement).toHaveClass("sticky", "bottom-0");
  });

  it("scrive la scadenza all'italiana", () => {
    apri(100, [{ ...c("a", 80), sottotitolo: "Griesser Italia · 2026-12-19" }]);
    expect(screen.getByText("Griesser Italia · 19/12/2026")).toBeInTheDocument();
  });
});

it("distingue il residuo della fattura dal residuo del bonifico e usa solo i centesimi disponibili", () => {
  const salva = apri(732, [c("a", 600), c("b", 500)]);
  scegli("a"); scegli("b");
  fireEvent.change(importo("a"), { target: { value: "399,99" } });
  expect(screen.getByText(/Resta da pagare sul documento 200,01/)).toBeInTheDocument();
  expect(screen.getByRole("status")).toHaveTextContent(/200,01/);
  fireEvent.click(screen.getByRole("button", { name: /Usa 332,01.*F-b/ }));
  expect(importo("b")).toHaveValue("332,01");
  expect(screen.getByRole("status")).toHaveTextContent(/movimento coperto/);
  expect(screen.getByText(/Resta da pagare sul documento 167,99/)).toBeInTheDocument();
  expect(salva).not.toHaveBeenCalled();
});

it("mantiene titolo e quota nel riepilogo anche dopo il cambio di pagina", () => {
  const salva = vi.fn();
  const pagina = (righe: CandidatoRipartizione[]) => <RipartizioneMovimento resto={700} candidati={righe}
    inCorso={false} etichettaDocumenti="fatture" onConferma={salva} />;
  const { rerender } = render(pagina([c("a", 220)]));
  scegli("a");
  rerender(pagina([c("b", 480)]));
  scegli("b");
  fireEvent.click(conferma());
  expect(salva).toHaveBeenCalledWith([
    { tipo:"documento", id:"a", importo:220 },
    { tipo:"documento", id:"b", importo:480 },
  ], "", ["F-a — Rossi", "F-b — Rossi"]);
});
