import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import ExcelJS from "exceljs";
import { BankStatementImportDialog } from "@/components/tesoreria/BankStatementImportDialog";

const mock = vi.hoisted(() => ({
  importRows: vi.fn(async () => undefined), confirm: vi.fn(async () => false),
  presenti: [] as { booking_date: string; amount: number; external_transaction_id: string | null }[],
  azienda: undefined as string | undefined,
  collegati: [] as { id: string; display_name: string; account_name: string | null }[],
  inBanca: [] as { booking_date: string; amount: number; account_id: string }[],
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: (tabella: string) => {
  let collegati = false;
  const q: Record<string, unknown> = {
    range: async () => ({ data: collegati ? mock.inBanca : mock.presenti, error: null as null }),
    // La lista dei conti collegati si aspetta senza `range`.
    then: (ok: (v: unknown) => unknown) => ok({ data: tabella === "bank_accounts" ? mock.collegati : [], error: null }),
  };
  for (const m of ["select", "eq", "gte", "lte", "order"]) q[m] = () => q;
  q.in = () => { collegati = true; return q; };
  return q;
} } }));
vi.mock("@/components/ui/confirm-dialog", () => ({ useConfirm: () => mock.confirm }));
vi.mock("@/hooks/useManualTreasury", () => ({ useManualTreasury: () => ({ companyId: mock.azienda, bulkInsert: { mutateAsync: mock.importRows } }) }));

it("legge la stessa data da una cella Excel nativa e da una cella testuale e segnala la riga non valida", async () => {
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet("Movimenti");
  sheet.addRow(["Data", "Descrizione", "Importo"]);
  sheet.addRow([new Date(Date.UTC(2026, 10, 20)), "Data nativa", 100]);
  sheet.addRow(["20/11/2026", "Data testuale", 20]);
  sheet.addRow(["31/02/2026", "Data non valida", 999]);
  const bytes = await book.xlsx.writeBuffer();
  const file = new File([], "estratto.xlsx");
  Object.defineProperty(file, "arrayBuffer", { value: async () => bytes });
  const { baseElement } = render(<BankStatementImportDialog
    account={{ id: "conto", display_name: "Conto test", account_name: null, currency: "EUR", iban: null, opening_balance: 0, current_balance: 0, is_active: true }}
    open onOpenChange={() => undefined} onImported={() => undefined}
  />);
  fireEvent.change(baseElement.querySelector('input[accept^=".csv"]')!, { target: { files: [file] } });

  const importa = await screen.findByRole("button", { name: "Importa 2 movimenti" });
  expect(screen.getByText(/1 riga esclusa/)).toBeInTheDocument();
  // Due righe, nessuna uscita: lo dice, ma non ferma.
  expect(screen.getByText("Tutti i 2 movimenti risultano entrate.")).toBeInTheDocument();
  fireEvent.click(importa);
  await waitFor(() => expect(mock.importRows).toHaveBeenCalledTimes(1));
  expect(mock.importRows).toHaveBeenCalledWith({
    account_id: "conto",
    source: "import_csv",
    rows: [
      expect.objectContaining({ booking_date: "2026-11-20", amount: 100, external_transaction_id: "csv:2026-11-20:100:Data nativa:0" }),
      expect.objectContaining({ booking_date: "2026-11-20", amount: 20, external_transaction_id: "csv:2026-11-20:20:Data testuale:0" }),
    ],
  });
});

it("non avvisa se nell'estratto c'è almeno un'uscita", async () => {
  const file = new File([], "estratto.csv", { type: "text/csv" });
  Object.defineProperty(file, "text", { value: async () => "Data;Descrizione;Importo\n20/11/2026;Incasso;100\n21/11/2026;Bonifico;-20" });
  const { baseElement } = render(<BankStatementImportDialog
    account={{ id: "conto", display_name: "Conto test", account_name: null, currency: "EUR", iban: null, opening_balance: 0, current_balance: 0, is_active: true }}
    open onOpenChange={() => undefined} onImported={() => undefined}
  />);
  fireEvent.change(baseElement.querySelector('input[accept^=".csv"]')!, { target: { files: [file] } });
  await screen.findByRole("button", { name: "Importa 2 movimenti" });
  expect(screen.queryByText(/risultano entrate/)).toBeNull();
});

it("dice in quale conto entrano i movimenti, con l'IBAN, prima di scegliere il file", () => {
  const conto = { id: "conto", display_name: "Banca di prova", account_name: null as string | null, currency: "EUR", iban: "IT60X0542811101000000123456" as string | null, opening_balance: 0, current_balance: 0, is_active: true };
  const { rerender } = render(<BankStatementImportDialog account={conto} open onOpenChange={() => undefined} onImported={() => undefined} />);
  expect(screen.getByText("Banca di prova")).toBeInTheDocument();
  expect(screen.getByText("IBAN IT60X0542811101000000123456")).toBeInTheDocument();
  expect(screen.getByText(/Controlla che il file sia di questa banca/)).toBeInTheDocument();
  rerender(<BankStatementImportDialog account={{ ...conto, iban: null }} open onOpenChange={() => undefined} onImported={() => undefined} />);
  expect(screen.getByText("IBAN non indicato")).toBeInTheDocument();
});

it("se il conto ha già gli stessi movimenti da un altro file chiede prima di importarli", async () => {
  mock.importRows.mockClear(); mock.confirm.mockClear();
  mock.presenti = [{ booking_date: "2026-11-20", amount: 100, external_transaction_id: "banca:1" }];
  const file = new File(["Data;Descrizione;Importo\n20/11/2026;Bonifico;100,00\n21/11/2026;Altro;1.234\n"], "estratto.csv", { type: "text/csv" });
  const { baseElement } = render(<BankStatementImportDialog
    account={{ id: "conto", display_name: "Conto test", account_name: null, currency: "EUR", iban: null, opening_balance: 0, current_balance: 0, is_active: true }}
    open onOpenChange={() => undefined} onImported={() => undefined}
  />);
  fireEvent.change(baseElement.querySelector('input[accept^=".csv"]')!, { target: { files: [file] } });
  fireEvent.click(await screen.findByRole("button", { name: "Importa 2 movimenti" }));
  await waitFor(() => expect(mock.confirm).toHaveBeenCalledWith(expect.objectContaining({ title: "1 movimenti potrebbero essere già presenti" })));
  expect(mock.importRows).not.toHaveBeenCalled();
  mock.confirm.mockResolvedValueOnce(true);
  fireEvent.click(screen.getByRole("button", { name: "Importa 2 movimenti" }));
  await waitFor(() => expect(mock.importRows).toHaveBeenCalledWith(expect.objectContaining({ rows: [
    expect.objectContaining({ amount: 100 }), expect.objectContaining({ amount: 1234 }),
  ] })));
});

it("avvisa senza bloccare se gli stessi movimenti sono già in un conto collegato alla banca", async () => {
  mock.importRows.mockClear(); mock.confirm.mockReset(); mock.confirm.mockResolvedValue(false);
  mock.presenti = [];
  mock.azienda = "azienda";
  mock.collegati = [{ id: "banca", display_name: "Banca collegata", account_name: null }];
  mock.inBanca = [{ booking_date: "2026-11-20", amount: 100, account_id: "banca" }];
  const file = new File([], "estratto.csv", { type: "text/csv" });
  Object.defineProperty(file, "text", { value: async () => "Data;Descrizione;Importo\n20/11/2026;Bonifico;100\n21/11/2026;Altro;-20" });
  const { baseElement } = render(<BankStatementImportDialog
    account={{ id: "conto", display_name: "Conto a mano", account_name: null, currency: "EUR", iban: null, opening_balance: 0, current_balance: 0, is_active: true }}
    open onOpenChange={() => undefined} onImported={() => undefined}
  />);
  fireEvent.change(baseElement.querySelector('input[accept^=".csv"]')!, { target: { files: [file] } });
  fireEvent.click(await screen.findByRole("button", { name: "Importa 2 movimenti" }));
  await waitFor(() => expect(mock.confirm).toHaveBeenCalledWith(expect.objectContaining({
    title: "1 movimenti sono già in un conto collegato alla banca",
    description: expect.stringContaining("«Banca collegata»"),
  })));
  expect(mock.importRows).not.toHaveBeenCalled();
  mock.confirm.mockResolvedValueOnce(true);
  fireEvent.click(screen.getByRole("button", { name: "Importa 2 movimenti" }));
  await waitFor(() => expect(mock.importRows).toHaveBeenCalledTimes(1));
});
