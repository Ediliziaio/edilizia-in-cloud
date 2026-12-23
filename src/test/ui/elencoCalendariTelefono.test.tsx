/** Sul telefono ogni calendario è una scheda: niente tabella, niente eliminazione, i pulsanti si toccano. */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => true }));
import ElencoCalendari, { type RigaCalendario } from "@/components/settings/ElencoCalendari";

afterEach(cleanup);
const riga: RigaCalendario = {
  id: "c1", nome: "Demo", colore: null, tipo: "personal", tipoNome: "Commerciale", meet: false, attivo: true, responsabile: null, durata: 30,
  mancanze: [{ testo: "orari", dove: "orari" }], verificato: true, slug: null, provider: null, esternoNome: null, esternoAccount: null,
  appuntamenti: 3, sede: "", puoModificare: true, puoEliminare: true,
};
it("scheda compatta con quello che manca da toccare", () => {
  const f = { onAttiva: vi.fn(), onCompleta: vi.fn(), onCondividi: vi.fn(), onCopia: vi.fn(), onModifica: vi.fn(), onElimina: vi.fn() };
  render(<ElencoCalendari righe={[riga]} attivazioneInCorso={false} {...f} />);
  expect(screen.queryByRole("table")).toBeNull();
  expect(screen.queryByRole("button", { name: /Elimina/ })).toBeNull();
  const manca = screen.getByRole("button", { name: "Demo: orari" });
  expect(manca.className).toMatch(/max-md:before:-inset-y-2/); // 28 px che rispondono al dito per 44
  fireEvent.click(manca);
  expect(f.onCompleta).toHaveBeenCalledWith("c1", "orari");
});
it("chi non può modificare vede cosa manca, senza pulsanti che non funzionano", () => {
  const f = { onAttiva: vi.fn(), onCompleta: vi.fn(), onCondividi: vi.fn(), onCopia: vi.fn(), onModifica: vi.fn(), onElimina: vi.fn() };
  render(<ElencoCalendari righe={[{ ...riga, puoModificare: false }]} attivazioneInCorso={false} {...f} />);
  expect(screen.queryByRole("button", { name: "Demo: orari" })).toBeNull();
  expect(screen.getByText("orari")).toBeTruthy();
});
