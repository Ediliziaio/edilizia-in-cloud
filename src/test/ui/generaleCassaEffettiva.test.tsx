import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { CassaScadenze } from "@/components/orders/generali/piano/CassaScadenze";
import type { RiepilogoGenerale } from "@/lib/orders/commesseGenerali";
const m = vi.hoisted(() => ({ incompleta: false, compensa: false }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "azienda-1" }, user: { id: "utente-1" } }) }));
vi.mock("@/hooks/useCassaOperazione", () => ({
  useCassaOperazione: () => ({
    registrati: [
      {
        id: "p",
        entry_date: "2026-11-01",
        amount: 183,
        direction: "uscita",
        reversal_of: null as string | null,
      },
    ],
    previsti: m.incompleta
      ? [{ id: "attesa", date: null as string | null, cents: 5000, direction: "out" }]
      : m.compensa ? [
        { id: "in", date: "2026-11-18", cents: 8000, direction: "in" },
        { id: "out", date: "2026-11-20", cents: 12000, direction: "out" },
      ] : [],
    avvisi: [] as string[],
    isLoading: false,
    isError: false,
  }),
}));
vi.mock("@/hooks/useGeneraleInvestitori", () => ({
  useMovimentiFonti: () => ({
    data: [
      {
        id: "s",
        fonteId: "socio",
        tipo: "versamento",
        data: "2026-11-01",
        importo: 500,
        nota: null as string | null,
      },
    ],
    isLoading: false,
    isError: false,
  }),
}));
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  m.incompleta = false;
  m.compensa = false;
});
it("distingue 183 € pagati dai 500 € delle fonti e apre investitori e pagamenti", () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-11T10:00:00Z"));
  const investitori = vi.fn(),
    pagamenti = vi.fn();
  render(
    <CassaScadenze
      riepilogo={
        {
          generale: { id: "g" },
          permessi: { margini: true },
        } as RiepilogoGenerale
      }
      onInvestitori={investitori}
      onPagamenti={pagamenti}
    />,
  );
  const kpi = screen.getByLabelText("Cassa registrata dell’intera operazione");
  // Riquadri senza centesimi, come il resto della pagina (07/12/2026); la tabella li tiene.
  expect(kpi).toHaveTextContent("183 €");
  expect(kpi).not.toHaveTextContent("500");
  expect(
    screen.getByRole("table", { name: "Movimenti di cassa per mese" }),
  ).toHaveTextContent("-183,00");
  fireEvent.click(
    screen.getByRole("button", { name: /Apri fonti e investitori/ }),
  );
  expect(investitori).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByRole("button", { name: /Apri i pagamenti/ }));
  expect(pagamenti).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByRole("button", { name: "Ancora attesi" }));
  expect(
    screen.getByRole("table", { name: "Movimenti di cassa per mese" }),
  ).not.toHaveTextContent("183,00");
});
it("non mostra un fabbisogno residuo certo se una scadenza manca", () => {
  m.incompleta = true;
  render(
    <CassaScadenze
      riepilogo={
        {
          generale: { id: "g" },
          permessi: { margini: true },
        } as RiepilogoGenerale
      }
    />,
  );
  // Niente cifra (07/12/2026): un trattino, e la nota dice cosa manca.
  expect(screen.getByText("mancano date dei movimenti")).toBeVisible();
  expect(screen.queryByText("Da completare")).not.toBeInTheDocument();
  expect(screen.getByRole("status")).toHaveTextContent(
    "1 movimento non ha la data",
  );
});

it("apre gli attesi dal collegamento e torna alle priorità", () => {
  const onPriorita = vi.fn();
  render(<CassaScadenze riepilogo={{
    generale: { id: "g" }, permessi: { margini: true },
  } as RiepilogoGenerale} baseIniziale="attesi" periodoIniziale="futuro" onPriorita={onPriorita} />);
  expect(screen.getByRole("button", { name: "Ancora attesi" })).toHaveAttribute("aria-pressed", "true");
  fireEvent.click(screen.getByRole("button", { name: "Priorità di cassa" }));
  expect(onPriorita).toHaveBeenCalledOnce();
});

it("le tabelle per mese hanno le colonne a scelta e si ordinano col clic sulla testa", () => {
  render(<CassaScadenze riepilogo={{ generale: { id: "g" }, permessi: { margini: true } } as RiepilogoGenerale} />);
  const tabella = screen.getByRole("table", { name: "Movimenti di cassa per mese" });
  const teste = within(tabella).getAllByRole("columnheader").map((th) => th.textContent);
  expect(teste).toEqual(["Mese", "Incassato", "Pagato", "Flusso del mese", "Flusso cumulato"]);
  const flusso = within(tabella).getByRole("button", { name: "Flusso del mese" });
  fireEvent.click(flusso);
  expect(flusso.closest("th")).toHaveAttribute("aria-sort", "ascending");
  // Una per la cassa e una per il calendario delle fonti.
  expect(screen.getAllByRole("button", { name: "Colonne" })).toHaveLength(2);
  expect(screen.getByRole("table", { name: "Movimenti delle fonti per mese" })).toHaveTextContent("500,00");
});

it("separa 120 euro di uscite dai 40 euro di fabbisogno mensile netto", () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-11T10:00:00Z"));
  m.compensa = true;
  render(<CassaScadenze riepilogo={{ generale: { id: "g" }, permessi: { margini: true } } as RiepilogoGenerale} />);
  const kpi = screen.getByLabelText("Cassa registrata dell’intera operazione");
  fireEvent.click(screen.getByText(/Cassa a 13 settimane/));
  expect(screen.getByRole("table", { name: "Cassa giornaliera a 13 settimane" })).toHaveTextContent("20/11/2026");
  fireEvent.change(screen.getByLabelText(/Saldo iniziale simulato/), { target: { value: "45" } });
  expect(screen.getByText(/Nessuno scoperto sui flussi inseriti/)).toBeVisible();
  expect(kpi).toHaveTextContent(/Da pagare alle scadenze\s*120/);
  expect(kpi).toHaveTextContent(/Fabbisogno operativo massimo.*40/);
});

it("include una tranche solo su richiesta e solo con permesso sui margini", () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-10-25T12:00:00Z"));
  const pagina = (margini: boolean) => <CassaScadenze riepilogo={{ generale: { id: "g" }, permessi: { margini } } as RiepilogoGenerale} />;
  const vista = render(pagina(true));
  fireEvent.click(screen.getByText(/Cassa a 13 settimane/));
  expect(screen.queryByText("Fonti nette")).toBeNull();
  fireEvent.click(screen.getByLabelText(/Simula anche/));
  expect(screen.getByText("Fonti nette")).toBeVisible();
  expect(screen.getByText(/Saldo al .*500/)).toBeVisible();
  vista.rerender(pagina(false));
  expect(screen.queryByLabelText(/Simula anche/)).toBeNull();
});

it("estende le scadenze a sei mesi senza perdere il saldo iniziale simulato",async()=>{
  vi.useFakeTimers({toFake:["Date"]});
  vi.setSystemTime(new Date("2026-11-11T10:00:00Z"));
  m.compensa = true;
  render(<CassaScadenze riepilogo={{ generale:{id:"g"},permessi:{margini:true} } as RiepilogoGenerale} />);
  fireEvent.click(screen.getByText(/Cassa a 13 settimane/));
  fireEvent.change(screen.getByLabelText(/Saldo iniziale simulato/),{target:{value:"45"}});
  fireEvent.click(screen.getByText(/Estendi al mese corrente/));
  const tabella = await screen.findByRole("table",{name:"Cassa nei sei mesi"});
  expect(within(tabella).getAllByRole("row")).toHaveLength(7);
  expect(within(tabella).getByRole("row",{name:/04\/2027/})).toHaveTextContent(/5\s*€/);
});
