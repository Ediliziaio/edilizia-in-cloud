import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { AggiungiGiornateDialog, mesiInteri } from "@/components/orders/AggiungiGiornate";
import { NotaRiapertura, RiportaInBozzaDialog } from "@/components/orders/RiportaInBozza";

const m = vi.hoisted(() => ({ rpc: vi.fn(), ok: vi.fn(), errore: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: m.rpc } }));
vi.mock("sonner", () => ({ toast: { success: m.ok, error: m.errore } }));

type Props = Parameters<typeof RiportaInBozzaDialog>[0];
const apri = (p: Partial<Props> = {}) => {
  const onChiudi = vi.fn();
  render(<QueryClientProvider client={new QueryClient()}>
    <RiportaInBozzaDialog sal={{ id: "s1", numero: 1, documento_fiscale_id: null }} onChiudi={onChiudi} {...p} />
  </QueryClientProvider>);
  return onChiudi;
};
beforeEach(() => { vi.clearAllMocks(); m.rpc.mockResolvedValue({ error: null }); });
afterEach(cleanup);

it("chiede il motivo, poi riporta in bozza e si chiude", async () => {
  const onChiudi = apri();
  const conferma = screen.getByRole("button", { name: "Riporta in bozza" });
  expect(conferma).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Perché lo riporti in bozza?"), { target: { value: " manca il 17 dicembre " } });
  fireEvent.click(conferma);
  await waitFor(() => expect(onChiudi).toHaveBeenCalled());
  expect(m.rpc).toHaveBeenCalledWith("appalto_sal_riporta_in_bozza", { p_id: "s1", p_motivo: "manca il 17 dicembre" });
  expect(m.ok).toHaveBeenCalled();
});

it("se il database rifiuta, resta aperto e dice il perché", async () => {
  m.rpc.mockResolvedValue({ error: { code: "23514", message: "Il rendiconto è in firma: ritira prima il link." } });
  const onChiudi = apri();
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "errore" } });
  fireEvent.click(screen.getByRole("button", { name: "Riporta in bozza" }));
  await waitFor(() => expect(m.errore).toHaveBeenCalledWith(expect.stringContaining("ritira prima il link")));
  expect(onChiudi).not.toHaveBeenCalled();
});

it.each([
  [{ sal: { id: "s1", numero: 1, documento_fiscale_id: "f1" } }, /staccala prima/],
  [{ richiesta: { status: "pending" } as Props["richiesta"] }, /ritira prima il link/],
])("con una fattura o una firma aperta spiega cosa fare prima", (p, testo) => {
  apri(p);
  expect(screen.getByText(testo)).toBeVisible();
  expect(screen.queryByRole("button", { name: "Riporta in bozza" })).not.toBeInTheDocument();
});

it("la bozza riaperta dice chi l'ha riportata indietro e perché", () => {
  render(<NotaRiapertura riapertura={{ appalto_sal_id: "s1", evento: "bozza", motivo: "manca il 17", riaperto_da_nome: "Ada", riaperto_il: "2026-12-22T10:00:00Z" }} />);
  expect(screen.getByText("Riportato in bozza il 22/12/2026 da Ada: manca il 17")).toBeVisible();
});

it("un'accettazione segnata per sbaglio si annulla, col motivo", async () => {
  const onChiudi = apri({ evento: "accettazione" });
  fireEvent.change(screen.getByLabelText("Perché la annulli?"), { target: { value: "sbagliato" } });
  fireEvent.click(screen.getByRole("button", { name: "Annulla accettazione" }));
  await waitFor(() => expect(onChiudi).toHaveBeenCalled());
  expect(m.rpc).toHaveBeenCalledWith("appalto_sal_annulla_accettazione", { p_id: "s1", p_motivo: "sbagliato" });
});

it("cerca nei mesi interi, anche a febbraio", () => {
  expect(mesiInteri("2026-12-01", "2026-12-15")).toEqual({ dal: "2026-12-01", al: "2026-12-31" });
  expect(mesiInteri("2028-01-10", "2028-02-03")).toEqual({ dal: "2028-01-01", al: "2028-02-29" });
});

it("si scelgono le giornate pronte e si manda quello che si è visto", async () => {
  m.rpc.mockImplementation((nome: string) => Promise.resolve(nome === "appalto_sal_giornate_aggiungibili"
    ? { error: null, data: [
      { giorno: "2026-12-17", righe: 2, importo: "100.10", senza_prezzo: 0, bozze: 1, codici: ["C-1"] },
      { giorno: "2026-12-18", righe: 1, importo: 0, senza_prezzo: 1, bozze: 0, codici: ["C-1"] }] }
    : { error: null }));
  const onChiudi = vi.fn();
  render(<QueryClientProvider client={new QueryClient()}>
    <AggiungiGiornateDialog sal={{ id: "s1", numero: 4, periodo_dal: "2026-12-01", periodo_al: "2026-12-15", order_id: "o" }} onChiudi={onChiudi} />
  </QueryClientProvider>);
  const giorno = await screen.findByRole("checkbox", { name: "17/12/2026" });
  expect(screen.getByRole("checkbox", { name: "18/12/2026" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Aggiungi" })).toBeDisabled();
  fireEvent.click(giorno);
  fireEvent.click(screen.getByRole("button", { name: /Aggiungi .*100,10/ }));
  await waitFor(() => expect(onChiudi).toHaveBeenCalled());
  expect(m.rpc).toHaveBeenCalledWith("appalto_sal_aggiungi_giornate", { p_id: "s1", p_giorni: ["2026-12-17"], p_righe: 2, p_importo: 100.1 });
});
