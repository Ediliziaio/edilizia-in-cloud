/**
 * 29/11/2026 — Il foglio Excel della richiesta di preventivo al subappaltatore.
 * Alla richiesta alleghiamo il PDF e un foglio da compilare; quando torna compilato i prezzi
 * entrano nei campi dell'offerta senza ricopiarli, con gli avvisi di cosa non è tornato.
 */
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { SubappaltoLavorazioni } from "@/components/orders/SubappaltoLavorazioni";
import type { ContrattoFlusso } from "@/lib/subappaltatori/flussoCommessa";
import type { AffidamentoChiFaCosa } from "@/lib/subappaltatori/affidamentiCommessa";
import type { EsitoOffertaLetta } from "@/lib/subappaltatori/importaOffertaExcel";
import type { OperazioneSubappalto, RichiestaDaLavorazioni } from "@/lib/subappaltatori/richiesteDaLavorazioni";

const stubs = vi.hoisted(() => ({
  listino: { listino: new Map<string, number>(), stima: new Map<string, number>() },
  richieste: [] as RichiestaDaLavorazioni[],
  aggiorna: vi.fn(),
  scaricaFoglio: vi.fn(),
  scaricaPdf: vi.fn(),
  leggi: vi.fn(),
  errore: vi.fn(),
}));

vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "utente" }, effectiveCompany: { id: "azienda", name: "Noi Srl" } }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: stubs.errore, warning: vi.fn() } }));
vi.mock("@/hooks/useVociPrevisteFasi", () => ({ useVociPrevisteFasi: () => ({ data: [{ id: "scavo", quantita: 10, unita: "m³" }] }) }));
vi.mock("@/hooks/useDatiAffidaContratto", () => ({ useDatiAffidaContratto: () => ({ data: { contratti: [] as ContrattoFlusso[] } }) }));
vi.mock("@/hooks/useListinoDittaVoci", () => ({ useListinoDittaVoci: () => ({ prezzi: stubs.listino, inCorso: false, errore: false, riprova: vi.fn() }) }));
vi.mock("@/components/orders/AffidaVociDialog", () => ({ useAffidamentiCommessa: () => ({ data: [] as AffidamentoChiFaCosa[] }) }));
vi.mock("@/components/orders/AffidaContrattoDialog", () => ({ AffidaContrattoDaCommessa: (): null => null }));
vi.mock("@/components/orders/ComputoSubappaltoAnteprima", () => ({ ComputoSubappaltoAnteprima: (): null => null }));
vi.mock("@/components/orders/ContrattiSubappaltoCommessa", () => ({ ContrattiSubappaltoCommessa: (): null => null }));
vi.mock("@/lib/subappaltatori/richiestaOffertaExcel", () => ({ scaricaFoglioRichiesta: stubs.scaricaFoglio, fileFoglioRichiesta: vi.fn() }));
vi.mock("@/lib/subappaltatori/richiestaOffertaPdf", () => ({
  scaricaComputoRichiesta: stubs.scaricaPdf, fileComputoRichiesta: vi.fn(), documentoRichiestaSubappalto: vi.fn(),
}));
vi.mock("@/lib/subappaltatori/importaOffertaExcel", () => ({ leggiOffertaDaFile: stubs.leggi }));
vi.mock("@/hooks/useRegistroSubappaltoLocale", async () => {
  const { useState } = await import("react");
  return { useRegistroSubappaltoLocale: () => {
    const [richieste, setRichieste] = useState(stubs.richieste);
    return {
      disponibile: true, registro: { richieste, interne: [] as string[] },
      aggiorna: async (op: OperazioneSubappalto) => {
        stubs.aggiorna(op);
        if (op.tipo === "offerta") setRichieste((p) => p.map((r) => r.id === op.id ? { ...r, offerta: op.offerta } : r));
      },
    };
  } };
});

const fase = { id: "demolizioni", nome: "Demolizioni", faseId: "demolizioni" };
const voce = { id: "v:scavo", nome: "Scavo", faseId: fase.id, voceId: "scavo" };
const richiesta: RichiestaDaLavorazioni = {
  id: "preventivo-1", dittaId: "alfa", ditta: "Impresa Alfa", creataIl: "2026-01-02T09:00:00Z",
  inviataIl: "2026-01-03T10:00:00Z", periodo: { dal: null, al: null },
  righe: [
    { id: "scavo", ambito: voce.id, faseId: fase.id, fase: fase.nome, descrizione: "Scavo", quantita: 10, unita: "m³", comprende: "posa" },
    { id: "trasporto", ambito: "v:trasporto", faseId: fase.id, fase: fase.nome, descrizione: "Trasporto", quantita: 2, unita: "viaggi", comprende: "posa" },
  ],
};
const esito = (parziale: Partial<EsitoOffertaLetta>): EsitoOffertaLetta =>
  ({ prezzi: {}, note: {}, abbinate: 0, scoperte: 2, avvisi: [], errore: null, ...parziale });

const disegna = () => render(<SubappaltoLavorazioni companyId="azienda" orderId="commessa" ambiti={[fase]} albero={[fase, voce]} />);
const caricaFile = (scheda: HTMLElement) => {
  const scelta = scheda.querySelector("input[type=file]");
  if (!(scelta instanceof HTMLInputElement)) throw new Error("manca il campo per il file");
  Object.defineProperty(scelta, "files", { value: [new File(["x"], "offerta-alfa.xlsx")], configurable: true });
  fireEvent.change(scelta);
};

beforeEach(() => {
  stubs.richieste = [richiesta];
  for (const s of [stubs.aggiorna, stubs.scaricaFoglio, stubs.scaricaPdf, stubs.leggi, stubs.errore]) s.mockReset();
  stubs.scaricaFoglio.mockResolvedValue(undefined);
  stubs.scaricaPdf.mockResolvedValue(undefined);
});
afterEach(cleanup);

it("scarica il PDF e il foglio Excel da compilare dalla scheda, senza aprire i dettagli", async () => {
  disegna();
  const scheda = screen.getByRole("article", { name: "Richiesta per Impresa Alfa" });
  fireEvent.click(within(scheda).getByRole("button", { name: "Excel" }));
  await waitFor(() => expect(stubs.scaricaFoglio).toHaveBeenCalledWith(richiesta, expect.objectContaining({ id: "azienda" })));
  fireEvent.click(within(scheda).getByRole("button", { name: "PDF" }));
  await waitFor(() => expect(stubs.scaricaPdf).toHaveBeenCalledWith(richiesta, expect.objectContaining({ id: "azienda" })));
});

it("dal foglio compilato prende i prezzi esatti, mostra gli avvisi e salva quei prezzi", async () => {
  stubs.leggi.mockResolvedValue(esito({
    prezzi: { scavo: 18.75 }, note: { scavo: "escluso il trasporto" }, abbinate: 1, scoperte: 1,
    avvisi: ["Riga 7 «Trasporto»: non corrisponde a nessuna voce della richiesta: ignorata."],
  }));
  disegna();
  const scheda = screen.getByRole("article", { name: "Richiesta per Impresa Alfa" });
  fireEvent.click(within(scheda).getByRole("button", { name: "Registra offerta" }));
  caricaFile(scheda);

  expect(await within(scheda).findByText("1 di 2 voci prese dal foglio · 1 da compilare a mano")).toBeVisible();
  expect(within(scheda).getByText(/non corrisponde a nessuna voce/)).toBeVisible();
  expect(within(scheda).getByText(/escluso il trasporto/)).toBeVisible();
  expect(within(scheda).getByRole("textbox", { name: "Prezzo offerto per Scavo" })).toHaveValue("18,75");
  expect(within(scheda).getByRole("textbox", { name: "Prezzo offerto per Trasporto" })).toHaveValue("");

  // Una voce sola quotata su due: il bottone lo dice, perché quello che si salva è parziale.
  fireEvent.click(within(scheda).getByRole("button", { name: "Salva offerta parziale" }));
  await waitFor(() => expect(stubs.aggiorna).toHaveBeenCalledWith(expect.objectContaining({
    tipo: "offerta", id: "preventivo-1", offerta: expect.objectContaining({ prezzi: { scavo: 18.75 } }),
  })));
});

it("se il foglio non si legge lo dice e non tocca i prezzi", async () => {
  stubs.leggi.mockResolvedValue(esito({ errore: "Nel file non ho trovato nessuna delle voci della richiesta." }));
  disegna();
  const scheda = screen.getByRole("article", { name: "Richiesta per Impresa Alfa" });
  fireEvent.click(within(scheda).getByRole("button", { name: "Registra offerta" }));
  caricaFile(scheda);

  await waitFor(() => expect(stubs.errore).toHaveBeenCalledWith("Nel file non ho trovato nessuna delle voci della richiesta."));
  expect(within(scheda).queryByText(/voci prese dal foglio/)).toBeNull();
  expect(within(scheda).getByRole("textbox", { name: "Prezzo offerto per Scavo" })).toHaveValue("");
  // Dal 29/11/2026 si può registrare anche un’offerta senza prezzi: resta tutto da quotare.
  expect(within(scheda).getByRole("button", { name: "Salva offerta" })).toBeEnabled();
  expect(within(scheda).getByText(/0 di 2 voci quotate/)).toBeVisible();
});

it("le altre azioni della richiesta stanno in un menu, non sparpagliate", async () => {
  disegna();
  const scheda = screen.getByRole("article", { name: "Richiesta per Impresa Alfa" });
  expect(within(scheda).queryByRole("button", { name: "Prepara contratto dal computo" })).toBeNull();
  // Radix apre il menu da tastiera: in jsdom il click non basta.
  fireEvent.keyDown(within(scheda).getByRole("button", { name: "Altre azioni per Impresa Alfa" }), { key: "Enter", code: "Enter" });
  expect(await screen.findByRole("menuitem", { name: "Prepara contratto dal computo" })).toBeVisible();
});
