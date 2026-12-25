/**
 * Duplicare una voce già salvata: la copia non si porta dietro l'identità dell'originale. Fino al 25/12/2026 sì, e il
 * server rifiutava l'intero computo («Duplicate stable row identity»): da lì in poi non si salvava più niente.
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
import { TabellaCapitoli, type VoceTabella } from "@/components/preventivatore/TabellaCapitoli";
import { TooltipProvider } from "@/components/ui/tooltip";

Element.prototype.scrollIntoView = vi.fn();
afterEach(() => cleanup());

const voce = (id: string, capitolo: string, ordine: number) => ({
  id, analisi_riga_id: `riga-${id}`, capitolo_nome: capitolo, descrizione: `Voce ${id}`, unita_misura: "mq", quantita: 2,
  prezzo_unitario: 10, costo_materiali: 0, costo_manodopera: 0, sconto_pct: 0, ordine,
}) as unknown as VoceTabella;
const voci = [voce("a", "Demolizioni", 0), voce("b", "Impianti", 1)];

const monta = () => {
  const cambia = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient()}><TooltipProvider>
      <TabellaCapitoli value={voci} onChange={cambia} companyId="c1" progettoId="p1" emptyCapitoli={[]} onCapitoli={vi.fn()} onRename={vi.fn()}
        onEliminaCapitolo={vi.fn()} onAdd={() => undefined} conCosti={false} showMargine={false}
        config={{ prefisso: "prova", capitoliFrequenti: [], unita: ["mq"], esempio: "", importoRiga: (v) => Number(v.quantita) * Number(v.prezzo_unitario),
          Selettore: () => null, daListino: () => voci[0] }} />
    </TooltipProvider></QueryClientProvider>,
  );
  return cambia;
};

it("la copia ha un'identità nuova e sta subito sotto l'originale", () => {
  const cambia = monta();
  fireEvent.click(screen.getAllByTitle("Duplica")[0]);
  const dopo = cambia.mock.calls[0][0] as (VoceTabella & { analisi_riga_id?: string | null; ordine: number })[];
  expect(dopo.map((v) => v.descrizione)).toEqual(["Voce a", "Voce a", "Voce b"]);
  expect(dopo[1].id).not.toBe(dopo[0].id);
  expect(dopo[1].analisi_riga_id ?? dopo[1].id).not.toBe(dopo[0].analisi_riga_id);
  expect(dopo.map((v) => v.ordine)).toEqual([0, 1, 2]);
});

it("un capitolo si sposta giù con le sue voci", () => {
  const cambia = monta();
  fireEvent.click(screen.getByRole("button", { name: "Sposta giù il capitolo Demolizioni" }));
  expect((cambia.mock.calls[0][0] as VoceTabella[]).map((v) => v.id)).toEqual(["b", "a"]);
});
