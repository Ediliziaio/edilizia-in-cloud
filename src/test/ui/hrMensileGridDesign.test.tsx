import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { HrMensileGrid } from "@/components/personale/HrMensileGrid";
import type { GiornataWithProfilo } from "@/hooks/useGiornate";
import type { DailyHoursLine } from "@/lib/orders/dailyHours";
import { periodoMensile, type CellaMensile, type RigaMensile } from "@/lib/personale/hrMensile";

const stato = vi.hoisted(() => ({ mobile: false }));
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => stato.mobile }));

const oggi = "2026-10-10";
const giorni = periodoMensile("2026-10").giorni;
const oreCantiere: DailyHoursLine = {
  key: "r", reportId: "rap", employeeId: "e", orderId: "c", day: oggi,
  hours: 2, cost: null, pending: false, office: false, updatedAt: "", note: null,
};
const cella: CellaMensile = {
  giornata: { data: oggi, profilo_id: "p", stato: "permesso", ore_lavorate: 4 } as GiornataWithProfilo,
  oreCantiere: [oreCantiere], timbrature: [], richieste: [],
};
const riga: RigaMensile = {
  persona: { id: "p", employee_id: "e", nome: "Anna Maria", cognome: "De Luca", reparto: null, sede_id: null,
    attivo: true, data_assunzione: null, data_cessazione: null },
  celle: new Map([[oggi, cella]]),
};

beforeEach(() => { stato.mobile = false; });
afterEach(cleanup);

it("compatta il mese, distingue oggi e i weekend e mantiene visibili i bordi del prospetto", () => {
  render(<HrMensileGrid righe={[riga]} giorni={giorni} oggi={oggi} onApri={vi.fn()} />);
  const tabella = screen.getByRole("table", { name: "Ore e causali HR per persona e giorno" });
  expect(within(tabella).getAllByRole("columnheader")).toHaveLength(33);
  const odierna = within(tabella).getByRole("columnheader", { name: "sabato 10 ottobre · Oggi" });
  expect(odierna).toHaveClass("min-w-11", "bg-blue-100");
  expect(within(odierna).getByText("sab").closest("time")).toHaveAttribute("aria-current", "date");
  expect(within(tabella).getByRole("columnheader", { name: "domenica 11 ottobre" })).toHaveClass("bg-slate-100");
  expect(within(tabella).getByRole("rowheader", { name: "Anna Maria De Luca" })).toHaveClass("sticky", "left-0");
  expect(within(tabella).getByRole("columnheader", { name: "Totale HR del mese" })).toHaveClass("sticky", "right-0");
  const vuota = within(tabella).getByRole("button", { name: "Anna Maria De Luca · 2026-10-11 · Nessuna registrazione" });
  expect(vuota).toBeEnabled();
  expect(within(vuota).getByText("—")).toBeVisible();
});

it("mostra le due fonti sulla stessa data mantenendo separato il totale HR", () => {
  const onApri = vi.fn();
  render(<HrMensileGrid righe={[riga]} giorni={giorni} oggi={oggi} onApri={onApri} />);
  const bottone = screen.getByRole("button", {
    name: "Anna Maria De Luca · 2026-10-10 · Permesso · Ore HR 4 h · Ore di cantiere 2 h",
  });
  expect(within(bottone).getByText("4 h")).toBeVisible();
  expect(within(bottone).getByText("2")).toBeVisible();
  expect(within(bottone).getByText("Perm.")).toBeVisible();
  const rigaTabella = screen.getByRole("rowheader", { name: "Anna Maria De Luca" }).closest("tr")!;
  expect(within(rigaTabella).getAllByRole("cell").at(-1)).toHaveTextContent("4 h");
  fireEvent.click(bottone);
  expect(onApri).toHaveBeenCalledExactlyOnceWith("p", oggi, bottone);
});

it("su mobile sfoglia sette giorni con pulsanti di almeno 44 px e conserva la selezione", () => {
  stato.mobile = true;
  const onApri = vi.fn();
  render(<HrMensileGrid righe={[riga]} giorni={giorni} oggi={oggi} onApri={onApri} />);
  const nav = within(screen.getByRole("navigation", { name: "Giorni del prospetto" }));
  const precedenti = nav.getByRole("button", { name: "Precedenti" });
  const successivi = nav.getByRole("button", { name: "Successivi" });
  expect(precedenti).toBeDisabled();
  expect(successivi).toHaveClass("min-h-11", "min-w-11");
  const settimana = within(screen.getByRole("list", { name: "Giornate per persona" }));
  expect(settimana.getAllByRole("button")).toHaveLength(7);
  fireEvent.click(successivi);
  expect(nav.getByText("8–14")).toBeVisible();
  const bottone = settimana.getByRole("button", { name: /Anna Maria De Luca · 2026-10-10/ });
  expect(bottone).toHaveClass("min-h-11", "min-w-11", "focus-visible:outline-primary");
  fireEvent.click(bottone);
  expect(onApri).toHaveBeenCalledExactlyOnceWith("p", oggi, bottone);
});

it("mantiene la paginazione di venti persone", () => {
  const righe = Array.from({ length: 21 }, (_, i): RigaMensile => ({
    ...riga, persona: { ...riga.persona, id: `p${i + 1}`, nome: `Persona ${i + 1}` },
  }));
  render(<HrMensileGrid righe={righe} giorni={giorni.slice(0, 7)} oggi={oggi} onApri={vi.fn()} />);
  expect(screen.getAllByRole("rowheader")).toHaveLength(20);
  fireEvent.click(screen.getByRole("button", { name: "Persone successive" }));
  expect(screen.getAllByRole("rowheader")).toHaveLength(1);
  expect(screen.getByRole("rowheader", { name: "Persona 21 De Luca" })).toBeVisible();
});
