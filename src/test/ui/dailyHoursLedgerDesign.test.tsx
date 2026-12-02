import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { DailyHoursView } from "@/components/personale/DailyHoursPanel";
import { DailyHoursLedger } from "@/components/personale/DailyHoursLedger";
import { changeFormControl } from "@/test/helpers/changeFormControl";
import type { DailyHoursController } from "@/hooks/useDailyHours";
import type { DailyHoursLine, DailyHoursTeam } from "@/lib/orders/dailyHours";
import type { HrExportPackage } from "@/lib/personale/hrExportDocuments";
import type { OreMensiliDownload } from "@/components/personale/OreMensiliDownload";
import type { ComponentProps } from "react";

const state = vi.hoisted(() => ({ scarica: vi.fn(), prepara: vi.fn() }));
vi.mock("@/components/personale/OreMensiliDownload", () => ({
  OreMensiliDownload: (props: ComponentProps<typeof OreMensiliDownload>) => <div aria-label={props.label}>
    {(["xlsx", "pdf"] as const).map(formato => <button key={formato} disabled={props.disabled} onClick={() =>
      state.scarica(props.prepara(formato, "Azienda di prova"), props.scopeKey, props.versioneDati)}>
      {formato === "xlsx" ? "Excel Cantieri" : "PDF Cantieri"}
    </button>)}
  </div>,
}));
vi.mock("@/lib/personale/hrOreMensiliExport", async importOriginal => {
  const mod = await importOriginal<typeof import("@/lib/personale/hrOreMensiliExport")>();
  return {
    ...mod,
    preparaOreMensiliCantieri: (...args: Parameters<typeof mod.preparaOreMensiliCantieri>) => {
      state.prepara(...args);
      return mod.preparaOreMensiliCantieri(...args);
    },
  };
});

const giornaliera: DailyHoursLine = {
  key: "a1", reportId: "rap-ufficio", employeeId: "a", orderId: "c1", day: "2026-09-10", hours: 7.5,
  cost: 120, pending: false, office: true, source: "office", updatedAt: "rev", note: "Consegna",
};
const rapportino: DailyHoursLine = {
  ...giornaliera, key: "m1", reportId: "rap-documento", employeeId: "m", orderId: "c2", day: "2026-09-12",
  hours: 4, cost: null, pending: true, office: false, source: "document", note: null,
};
const stores = () => ({
  allowed: true, canEdit: true, showCosts: true, companyId: "demo", month: "2026-09",
  loading: false, error: null as string | null, setMonth: vi.fn(), retry: vi.fn(), refresh: vi.fn(),
  save: vi.fn(), correct: vi.fn(), assign: vi.fn(), cancel: vi.fn(), teams: [] as DailyHoursTeam[], teamsError: undefined as string | undefined,
  data: {
    people: [{ id: "a", name: "Anna Rossi" }, { id: "m", name: "Mario Verdi" }],
    activePeople: [{ id: "a", name: "Anna Rossi" }, { id: "m", name: "Mario Verdi" }],
    orders: [{ id: "c1", name: "Messa in sicurezza" }, { id: "c2", name: "Posa pavimenti" }],
    lines: [giornaliera, rapportino],
    unassigned: [{
      key: "gr1", reportId: "raggruppato", orderId: "c2", groupId: "g1", day: "2026-09-11", count: 3, hours: 24,
      pending: true as boolean, updatedAt: "rev", activity: null as string | null, name: null as string | null,
      memberHours: [8, 8, 8], sourceDocument: true, documents: [] as string[],
    }],
  },
}) satisfies DailyHoursController;

beforeEach(() => {
  state.scarica.mockClear();
  state.prepara.mockClear();
});
afterEach(cleanup);

it("dopo revoca dei costi rimuove il filtro da valorizzare anche dal file e dal suo ambito", () => {
  const c = stores(); const view = render(<DailyHoursLedger controller={c} onCancel={vi.fn()} busy={false} />);
  fireEvent.click(screen.getByRole("button", { name: "Filtri" }));
  changeFormControl(screen.getByRole("combobox", { name: "Stato delle ore" }), { target: { value: "unpriced" } });
  view.rerender(<DailyHoursLedger controller={{ ...c, showCosts: false }} onCancel={vi.fn()} busy={false} />);
  expect(screen.getByRole("combobox", { name: "Stato delle ore" })).toHaveTextContent("Tutti gli stati");
  fireEvent.click(screen.getByRole("button", { name: "Excel Cantieri" }));
  expect(JSON.stringify(state.scarica.mock.calls)).not.toContain("Da valorizzare");
  expect(state.prepara.mock.calls[0][1].lines).toHaveLength(2);
});

it("separa approvate, attesa e costo, allinea le colonne e conserva l'originale delle ore anonime", () => {
  render(<DailyHoursView controller={stores()} embedded />);
  expect(screen.queryByLabelText("Mese")).toBeNull();
  const riepilogo = screen.getByText("Ore approvate").closest("dl")!;
  expect(within(riepilogo).getAllByRole("definition")).toHaveLength(3);
  expect(within(riepilogo).getByText("7,5 h")).toBeVisible();
  expect(within(riepilogo).getByText("28 h")).toBeVisible();
  expect(within(riepilogo).queryByText(/senza attribuzione/i)).toBeNull();
  expect(within(riepilogo).getByText(/120,00/)).toBeVisible();
  expect(screen.getByRole("button", { name: "Registra ore" })).toHaveClass("min-h-11");
  expect(screen.queryByRole("menuitem", { name: "Inserimento rapido" })).toBeNull();
  expect(screen.getByRole("button", { name: "Altre modalità di registrazione" })).toBeVisible();

  const table = screen.getByRole("table", { name: /Registro delle ore per cantiere/ });
  expect(within(table).getAllByRole("columnheader").map(h => h.textContent)).toEqual([
    "Data", "Dipendente", "Cantiere / commessa", "Ore", "Stato", "Costo", "Azioni",
  ]);
  const [piuRecente, approvata] = within(table).getAllByRole("row").slice(1);
  expect(within(piuRecente).getByRole("rowheader")).toHaveTextContent("Mario Verdi");
  expect(within(piuRecente).getByText("Da documento")).toBeVisible();
  expect(within(piuRecente).queryByRole("button", { name: /Azioni per le ore/ })).toBeNull();
  expect(within(approvata).getByText("Approvato")).toBeVisible();
  expect(within(approvata).getByRole("button", { name: /Azioni per le ore di Anna Rossi/ })).toBeVisible();

  const aggregato = screen.getByText("Ore da attribuire").closest("details")!;
  expect(aggregato).not.toHaveAttribute("open");
  expect(within(aggregato).getByText("3 persone da identificare · 24 h")).toBeInTheDocument();
  expect(within(aggregato).getByText("Rapportino con allegati")).toHaveAttribute("href", expect.stringContaining("rap_id=raggruppato"));
});

it("include i gruppi anonimi approvati e in attesa, mostrando il costo noto come parziale", () => {
  const c = stores();
  const [anonymousPending] = c.data.unassigned;
  c.data.lines = [giornaliera];
  c.data.unassigned = [
    { ...anonymousPending, hours: 15, memberHours: [5, 5, 5] },
    { ...anonymousPending, key: "gr2", pending: false, count: 2, hours: 16, memberHours: [8, 8] },
  ];
  render(<DailyHoursView controller={c} embedded />);

  const approvate = screen.getByText("Ore approvate").parentElement!;
  expect(within(approvate).getByText("23,5 h")).toBeVisible();
  const inAttesa = screen.getByText("Ore in attesa").parentElement!;
  expect(within(inAttesa).getByText("15 h")).toBeVisible();
  expect(screen.queryByText(/di cui.*senza attribuzione|senza attribuzione nei risultati/i)).toBeNull();
  const riepilogo = screen.getByText("Ore da attribuire").closest("summary")!;
  expect(within(riepilogo).getByText("31 h nel mese")).toBeVisible();
  const ripartizione = within(riepilogo.closest("details")!).getByText("16 h approvate · 15 h in attesa");
  expect(ripartizione).not.toBeVisible();
  fireEvent.click(riepilogo);
  expect(ripartizione).toBeVisible();
  expect(within(riepilogo.closest("details")!).getAllByRole("button", { name: "Attribuisci ore" })).toHaveLength(2);
  expect(screen.getByRole("link", { name: "Rivedi i rapportini in attesa" })).toBeVisible();
  const costo = screen.getByText("Costo confermato").parentElement!;
  expect(within(costo).getByText("Da completare")).toBeVisible();
  expect(within(costo).getByText(/Importo noto:.*120,00/)).toBeVisible();
});

it("apre e richiude i filtri con indicatore attivo, rispettando la sola lettura", () => {
  render(<DailyHoursView controller={{ ...stores(), showCosts: false, canEdit: false }} embedded />);
  const filtro = screen.getByRole("button", { name: "Filtri" });
  expect(filtro).toHaveAttribute("aria-expanded", "false");
  expect(filtro).toHaveClass("h-11");
  expect(screen.queryByRole("combobox", { name: "Stato delle ore" })).toBeNull();
  fireEvent.click(filtro);
  changeFormControl(screen.getByRole("combobox", { name: "Stato delle ore" }), { target: { value: "pending" } });
  expect(filtro).toHaveAccessibleName("Filtri (1)");
  expect(screen.queryByRole("rowheader", { name: "Anna Rossi" })).toBeNull();
  fireEvent.click(filtro);
  expect(screen.queryByRole("combobox", { name: "Stato delle ore" })).toBeNull();
  expect(screen.getByRole("rowheader", { name: "Mario Verdi" })).toBeVisible();
  expect(screen.queryByRole("button", { name: "Registra ore" })).toBeNull();
  expect(screen.queryByRole("columnheader", { name: "Costo" })).toBeNull();
  expect(screen.queryByText(/120,00/)).toBeNull();
});

it("scarica le ore dell'intero risultato filtrato e applica i filtri ai gruppi senza attribuzione", () => {
  const c = stores();
  const [anonimo] = c.data.unassigned;
  const tutteLeRighe = Array.from({ length: 17 }, (_, i) => ({
    ...rapportino, key: `r-${i}`, reportId: `rapportino-${i}`,
  }));
  c.data.lines = [giornaliera, ...tutteLeRighe];
  c.data.unassigned.push({ ...anonimo, key: "altro", reportId: "altro", pending: false, orderId: giornaliera.orderId });
  render(<DailyHoursLedger controller={c} onCancel={vi.fn()} busy={false} />);
  const excel = screen.getByRole("button", { name: "Excel Cantieri" });
  const pdf = screen.getByRole("button", { name: "PDF Cantieri" });
  fireEvent.click(screen.getByRole("button", { name: "Filtri" }));
  changeFormControl(screen.getByRole("combobox", { name: "Stato delle ore" }), { target: { value: "pending" } });
  fireEvent.click(screen.getByRole("button", { name: "Pagina successiva delle ore" }));
  expect(screen.getByText("16–17 di 17 registrazioni")).toBeVisible();
  fireEvent.click(excel);
  const [meta, input, formato] = state.prepara.mock.lastCall!;
  expect(meta).toMatchObject({ companyName: "Azienda di prova", month: "2026-09" });
  expect(input.lines).toHaveLength(17);
  expect(new Set(input.lines.map((r: DailyHoursLine) => r.key))).toEqual(new Set(tutteLeRighe.map(r => r.key)));
  expect(input.unassigned).toEqual([anonimo]);
  expect(formato).toBe("xlsx");
  const pacchetto = state.scarica.mock.lastCall?.[0] as HrExportPackage;
  expect(pacchetto.tables.find(table => table.name === "Riepilogo mese")?.totalValues?.attesa).toBe(68);
  expect(pacchetto.tables.find(table => table.name === "Ore da attribuire")?.rows).toMatchObject([{ ore: 24, stato: "In attesa" }]);
  expect(state.scarica.mock.lastCall?.[2]).toBe(c.data);
  const scopeCantiere = state.scarica.mock.lastCall?.[1];

  changeFormControl(screen.getByRole("combobox", { name: "Dipendente del registro" }), { target: { value: "m" } });
  fireEvent.click(pdf);
  expect(state.prepara.mock.lastCall?.[1]).toMatchObject({ unassigned: [] });
  expect(state.prepara.mock.lastCall?.[2]).toBe("pdf");
  expect(state.scarica.mock.lastCall?.[1]).not.toBe(scopeCantiere);

  fireEvent.click(screen.getByRole("button", { name: "Azzera filtri" }));
  fireEvent.change(screen.getByRole("textbox", { name: "Cerca nelle ore di cantiere" }), { target: { value: "Posa pavimenti" } });
  fireEvent.click(excel);
  expect(state.prepara.mock.lastCall?.[1]).toMatchObject({ unassigned: [anonimo] });
  expect(state.prepara.mock.lastCall?.[1].lines).toHaveLength(17);
});

it("impedisce il download per dati non pronti o fuori mese e lo nasconde alla revoca", () => {
  const c = stores();
  const table = (controller: DailyHoursController) => <DailyHoursLedger controller={controller} onCancel={vi.fn()} busy={false} />;
  const { rerender } = render(table({ ...c, loading: true }));
  const excel = () => screen.getByRole("button", { name: "Excel Cantieri" });
  expect(excel()).toBeDisabled();
  rerender(table({ ...c, error: "Caricamento non riuscito" }));
  expect(excel()).toBeDisabled();
  rerender(table({ ...c, month: "2026-10" }));
  expect(excel()).toBeDisabled();
  rerender(table(c));
  expect(excel()).toBeEnabled();
  rerender(table({ ...c, allowed: false }));
  expect(screen.queryByRole("button", { name: "Excel Cantieri" })).toBeNull();
  expect(state.prepara).not.toHaveBeenCalled();
});

it("mantiene disponibile il prospetto per un cantiere con sole ore senza attribuzione", () => {
  const c = stores();
  c.data.lines = [giornaliera];
  render(<DailyHoursLedger controller={c} onCancel={vi.fn()} busy={false} />);
  fireEvent.click(screen.getByRole("button", { name: "Filtri" }));
  const ordine = screen.getByRole("combobox", { name: "Cantiere del registro" });
  changeFormControl(ordine, { target: { value: "c2" } });
  expect(screen.getByText("Nessuna registrazione nominativa corrisponde ai filtri selezionati.")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Excel Cantieri" }));
  expect(state.prepara.mock.lastCall?.[1]).toMatchObject({ lines: [], unassigned: c.data.unassigned });
  changeFormControl(ordine, { target: { value: "c1" } });
  fireEvent.click(screen.getByRole("button", { name: "Excel Cantieri" }));
  expect(state.prepara.mock.lastCall?.[1]).toMatchObject({ lines: [giornaliera], unassigned: [] });
});

it("apre la rettifica dal menu della registrazione e mantiene il collegamento al cantiere", () => {
  const c = stores();
  render(<DailyHoursView controller={c} embedded />);
  const riga = screen.getByRole("rowheader", { name: "Anna Rossi" }).closest("tr")!;
  expect(within(riga).getByRole("link", { name: "Apri rapportini" })).toHaveAttribute("href", expect.stringContaining("/ordini/c1?"));
  const trigger = within(riga).getByRole("button", { name: /Azioni per le ore di Anna Rossi/ });
  fireEvent.keyDown(trigger, { key: "ArrowDown" });
  expect(screen.getByRole("menuitem", { name: "Annulla registrazione" })).toBeVisible();
  fireEvent.click(screen.getByRole("menuitem", { name: "Rettifica" }));
  const rettifica = screen.getByRole("dialog", { name: "Rettifica ore" });
  expect(within(rettifica).getByRole("combobox", { name: "Dipendente" })).toHaveTextContent("Anna Rossi");
  expect(c.cancel).not.toHaveBeenCalled();
});
