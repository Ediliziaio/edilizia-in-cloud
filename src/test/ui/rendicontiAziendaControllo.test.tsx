import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { RendicontoAzienda } from "@/lib/rendiconti/rendicontiAzienda";

const stato = vi.hoisted(() => ({ righe: [] as unknown[], arretrati: null as unknown }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "c1" }, user: { id: "u" } }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ canViewOrderAmounts: true, canEditOrders: false }) }));
vi.mock("@/hooks/useArretratiControllo", () => ({ useArretratiControllo: () => ({ data: stato.arretrati }) }));
vi.mock("@/lib/campo/workDay", async (orig) => ({ ...(await orig<object>()), campoWorkDay: () => "2026-12-28" }));
vi.mock("@/lib/rendiconti/rendicontiAzienda", async (orig) => ({ ...(await orig<object>()), elencoRendicontiAzienda: async () => stato.righe }));
import RendicontiAzienda from "@/components/orders/RendicontiAzienda";

const r = (id: string, o: Partial<RendicontoAzienda>): RendicontoAzienda => ({
  id, order_id: "o1", data: "2026-12-10", numero: 1, stato: "bozza", descrizione_lavori: null, note: null, rapportino_id: null, righe: 1, totale: 100, senza_prezzo: 0,
  sal_id: null, sal_stato: null, rapportini: 0, rapportini_nuovi: 0, rapportini_ritirati: 0, n_manodopera: 1, n_mezzi: 0, n_trasporti: 0, n_materiali: 0, n_voci: 0,
  commessa_nome: "Monza", commessa_codice: null, committente_id: "k1", committente_nome: "Alfa", ...o,
});
const Indirizzo = () => <output data-testid="indirizzo">{useLocation().search}</output>;
const indirizzo = () => screen.getByTestId("indirizzo").textContent ?? "";
const apri = async (search = "?rap_sezione=rendiconti") => {
  render(<QueryClientProvider client={new QueryClient()}><MemoryRouter initialEntries={["/azienda/ordini" + search]}><RendicontiAzienda /><Indirizzo /></MemoryRouter></QueryClientProvider>);
  await screen.findByRole("progressbar");
};
const menu = (nome: string) => {
  fireEvent.keyDown(screen.getByRole("combobox", { name: nome }), { key: "Enter", code: "Enter" });
  return screen.getAllByRole("option").map((o) => o.textContent);
};

beforeEach(() => {
  stato.arretrati = null;
  stato.righe = [r("1", {}), r("2", { numero: 2 }), r("3", { order_id: "o2", commessa_nome: "Como", committente_id: "k2", committente_nome: "Beta", stato: "confermato" }),
    r("4", { order_id: "o2", commessa_nome: "Como", committente_id: "k2", committente_nome: "Beta", stato: "annullato" })];
});
afterEach(cleanup);

it("«Solo da confermare» sta nell'indirizzo, stringe le tendine e non riduce l'avanzamento", async () => {
  await apri();
  fireEvent.click(screen.getByRole("switch", { name: "Solo da confermare" }));
  expect(indirizzo()).toContain("rap_r_stato=bozza");
  expect(indirizzo(), "il controllo dei rapportini è un'altra cosa").not.toContain("rap_stato");
  expect(screen.getByRole("progressbar", { name: "1 di 3 confermati" })).toHaveAttribute("aria-valuenow", "33");
  expect(within(screen.getByRole("table")).queryByText("Como")).not.toBeInTheDocument();
  expect(menu("Cantiere")).toEqual(["Cantieri", "Monza (2)"]);
});

it("finito un cantiere propone il prossimo; cambiando committente il cantiere non resta appeso", async () => {
  await apri("?rap_r_stato=bozza&rap_r_cantiere=o2");
  expect(screen.getByText("Cantiere completato: niente da confermare.")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Passa a Monza (2)" }));
  expect(indirizzo()).toContain("rap_r_cantiere=o1");
  fireEvent.click(screen.getByRole("switch", { name: "Solo da confermare" }));
  fireEvent.keyDown(screen.getByRole("combobox", { name: "Committente" }), { key: "Enter", code: "Enter" });
  fireEvent.click(screen.getByRole("option", { name: "Beta" }));
  expect(indirizzo()).toContain("rap_r_committente=k2");
  expect(indirizzo()).not.toContain("rap_r_cantiere");
});

it("i mesi precedenti si aprono con le sole bozze; un filtro scritto male non svuota l'elenco", async () => {
  stato.arretrati = { quanti: 80, dal: "2026-09-03", al: "2026-11-30" };
  await apri("?rap_r_stato=inventato");
  expect(within(screen.getByRole("table")).getAllByRole("row")).toHaveLength(5);
  fireEvent.click(screen.getByRole("button", { name: "Mesi precedenti 80" }));
  for (const p of ["rap_periodo=personalizzato", "rap_da=2026-09-03", "rap_a=2026-11-30", "rap_r_stato=bozza"]) expect(indirizzo()).toContain(p);
});
