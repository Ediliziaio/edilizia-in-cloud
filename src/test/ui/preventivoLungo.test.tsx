// Il preventivo con tante voci: colonna dei capitoli e margine accanto ai totali.
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ColonnaCapitoli } from "@/components/computo/ColonnaCapitoli";
import { MargineDocumento } from "@/components/computo/MargineDocumento";
import { bozzaVuota, voceVuota } from "@/lib/computo/editorNativo";

const capitoli = Array.from({ length: 12 }, (_, n) => ({ nome: `Capitolo ${n + 1}`, voci: 15, importo: 1000 * (n + 1), daCompletare: n === 2 ? 3 : 0 }));

describe("colonna dei capitoli", () => {
  it("elenca i capitoli con importo e voci da completare, e sceglie quello toccato", () => {
    const scegli = vi.fn();
    render(<ColonnaCapitoli capitoli={capitoli} scelto="Capitolo 2" onScegli={scegli} />);
    const colonna = within(screen.getByRole("navigation", { name: "Indice dei capitoli" }));
    expect(colonna.getByRole("button", { name: /Tutti i capitoli/ })).toHaveTextContent("180");
    expect(colonna.getByRole("button", { name: /Capitolo 3/ })).toHaveTextContent("3 da completare");
    expect(colonna.getByRole("button", { name: /Capitolo 2/ })).toHaveAttribute("aria-current");
    fireEvent.click(colonna.getByRole("button", { name: /Capitolo 7/ }));
    expect(scegli).toHaveBeenCalledWith("Capitolo 7");
  });
  it("la ricerca trova il capitolo e lascia il suo numero; con pochi capitoli non c'è", () => {
    const { rerender } = render(<ColonnaCapitoli capitoli={capitoli} scelto={null} onScegli={vi.fn()} />);
    fireEvent.change(screen.getByLabelText("Cerca un capitolo"), { target: { value: "capitolo 11" } });
    expect(screen.queryByRole("button", { name: /Capitolo 2/ })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Capitolo 11/ })).toHaveTextContent(/^11/);
    fireEvent.change(screen.getByLabelText("Cerca un capitolo"), { target: { value: "zzz" } });
    expect(screen.getByText("Nessun capitolo con questo nome.")).toBeInTheDocument();
    rerender(<ColonnaCapitoli capitoli={capitoli.slice(0, 3)} scelto={null} onScegli={vi.fn()} />);
    expect(screen.queryByLabelText("Cerca un capitolo")).not.toBeInTheDocument();
  });
  it("durante una ricerca di voci mostra solo i capitoli che ne hanno", () => {
    render(<ColonnaCapitoli capitoli={capitoli.map((c, n) => ({ ...c, trovate: n === 4 ? 2 : 0 }))} scelto={null} onScegli={vi.fn()} />);
    expect(screen.getByRole("button", { name: /Capitolo 5/ })).toHaveTextContent("2");
    expect(screen.queryByRole("button", { name: /Capitolo 6/ })).not.toBeInTheDocument();
  });
});

describe("margine accanto ai totali", () => {
  const con = (costo: string) => {
    const bozza = { ...bozzaVuota(), voci: [{ ...voceVuota(), descrizione: "Posa", quantita: "10", prezzo: "100", costo }] };
    return render(<QueryClientProvider client={new QueryClient()}><dl><MargineDocumento bozza={bozza} /></dl></QueryClientProvider>);
  };
  it("con tutti i costi dice importo e percentuale", () => {
    con("70");
    expect(screen.getByText(/300,00 €/)).toHaveTextContent("30%");
  });
  it("senza un costo non inventa un margine del 100%", () => {
    con("");
    expect(screen.getByText("non disponibile")).toBeInTheDocument();
    expect(screen.getByText("Margine").parentElement).toHaveAttribute("title", expect.stringContaining("Voci senza costo: 1"));
  });
});
