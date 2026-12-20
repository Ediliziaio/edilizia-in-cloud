import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import VerificaOperazione from "@/components/orders/generali/VerificaOperazione";
import type { RiepilogoGenerale } from "@/lib/orders/commesseGenerali";
import { leggiElencoUnita } from "@/lib/orders/generali/unita";

const m = vi.hoisted(() => ({ errore: false, riprova: vi.fn(), leggi: vi.fn() }));
vi.mock("@/hooks/useCassaOperazione", () => ({
  useCassaOperazione: () => ({ previsti: [] as never[], avvisi: [] as never[], pagateSenzaMovimento: 1, abbinamentiPresunti: 0, isError: m.errore, refetch: m.riprova }),
}));
vi.mock("@/hooks/useGeneraleInvestitori", () => ({
  useGeneraleInvestitori: () => ({ oggi: "2026-02-01", fonti: [{}], conti: { avvisi: [] as string[], totali: { dentro: 5000, daVersare: 6000 } }, refetch: m.riprova }),
}));
vi.mock("@/hooks/useGeneraleDocumenti", () => ({
  useChecklistGenerale: () => ({ refetch: m.riprova, checklist: { conteggi: { richiesti: 1, mancanti: 1, inScadenza: 0, scaduti: 0, senzaData: 0 },
    figlie: [{ voce: { id: "rogito" }, caselle: [{ orderId: "a", stato: "mancante" }] }] } }),
}));
vi.mock("@/hooks/useGeneraleUnita", () => ({
  useUnitaGenerale: () => {
    m.leggi();
    return { refetch: m.riprova, data: leggiElencoUnita({ permessi: { importi: true }, figlie: [
      { order_id: "a", unita: { sigla: "A1", stato: "rogitata", prezzo_rogito: 100000, movimenti: [{ id: "c", tipo: "caparra", importo: 20000 }] } },
    ] }) };
  },
}));
const pagina = (telefono = false, margini = true) => <MemoryRouter><VerificaOperazione telefono={telefono} r={{
  generale: { id: "g", modello: "sviluppo" }, permessi: { costi: true, importi: true, margini },
} as RiepilogoGenerale} /></MemoryRouter>;
afterEach(() => { cleanup(); m.errore = false; vi.clearAllMocks(); });
it("non apre le letture riservate senza margini", () => {
  render(pagina(false, false));
  expect(m.leggi).not.toHaveBeenCalled();
});
it("segnala rogito privo di file, saldo residuo e percorsi disponibili sul dispositivo", () => {
  const v = render(pagina());
  expect(screen.getByText(/Verifica atto di vendita/)).toBeVisible();
  expect(screen.getByText(/Residui dopo rogito 80.000/)).toBeVisible();
  expect(screen.getByRole("link", { name: /Banca e soci/ })).toHaveAttribute("href", "/azienda/ordini/g?scheda=investitori");
  v.rerender(pagina(true));
  expect(screen.queryByRole("link", { name: /Banca e soci/ })).toBeNull();
  expect(screen.getByText(/Dettaglio disponibile da tablet/)).toBeVisible();
});
it("non restituisce totali parziali in caso di errore e permette di riprovare", () => {
  m.errore = true;
  render(pagina());
  expect(screen.queryByText(/Residui dopo rogito/)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Riprova" }));
  expect(m.riprova).toHaveBeenCalledTimes(4);
});
