import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

const pagina = vi.hoisted(() => vi.fn());
vi.mock("@/lib/prezzario/queries", () => ({ PREZZARIO_PAGE_SIZE: 100, usePrezzarioVociPagina: pagina, usePrezzarioCapitoli: () => ({ data: [{ id: "c1", codice: "A", titolo: "Scavi" }, { id: "c2", codice: "B", titolo: "Murature" }] }) }));

import { SchedaRegione } from "@/components/admin/prezzari/SchedaRegione";
import { prezzariPerRegione } from "@/lib/prezzario/perRegione";
import type { PrezzarioFonte } from "@/lib/prezzario/tipi";

const f = (id: string, stato: string, nome: string) => ({ id, regione: "Veneto", anno: 2026, stato, nome }) as unknown as PrezzarioFonte;
afterEach(cleanup);

it("mostra subito le voci dell'edizione in uso e passa alle altre senza uscire dal popup", () => {
  pagina.mockImplementation(({ fonteId }: { fonteId: string }) => ({
    data: { totale: 1, voci: [{ id: fonteId, codice: "A1", descrizione: `Voce di ${fonteId}`, unita_misura: "m²", prezzo: 12, incidenza_manodopera_pct: 0.4 }] },
    isFetching: false, error: null as Error | null,
  }));
  const riga = prezzariPerRegione([f("bozza", "bozza", "Veneto bozza"), f("uso", "pubblicato", "Veneto in uso")], 2026)
    .regioni.find((r) => r.regione === "Veneto")!;
  const pubblica = vi.fn();
  render(<SchedaRegione riga={riga} inCorso={null} onChiudi={vi.fn()} onAggiungi={vi.fn()} onPubblica={pubblica} onArchivia={vi.fn()} />);

  expect(screen.getByRole("dialog", { name: "Veneto" })).toBeInTheDocument();
  expect(screen.getByText("Voce di uso")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Pubblica" })).toBeNull();

  fireEvent.change(screen.getByRole("combobox", { name: "Capitolo" }), { target: { value: "c2" } });
  expect(pagina).toHaveBeenLastCalledWith(expect.objectContaining({ fonteId: "uso", capitoliIds: ["c2"], pagina: 0 }));

  fireEvent.click(screen.getByRole("button", { name: "Veneto bozza" }));
  expect(screen.getByText("Voce di bozza")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Pubblica" }));
  expect(pubblica).toHaveBeenCalledWith(expect.objectContaining({ id: "bozza" }));
});
