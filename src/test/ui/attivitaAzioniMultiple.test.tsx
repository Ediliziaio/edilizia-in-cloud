import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { BulkActionsBar } from "@/components/tasks/BulkActionsBar";
import type { ScheduleRow } from "@/lib/attivita/piano";
import type { TaskStatusDefinition } from "@/lib/taskStatuses";

const db = vi.hoisted(() => ({ passi: [] as unknown[][], errore: null as { message: string } | null }));
vi.mock("@/lib/campo/lingua/LinguaCampo", () => ({
  useT: () => (s: string, a?: Record<string, unknown>) => s.replace(/\{([^}]+)\}/g, (_, k) => String(a?.[k] ?? k)),
  dateFnsCampo: (): undefined => undefined,
}));
vi.mock("@/hooks/useCompanyStaffUsers", () => ({ useCompanyStaffUsers: () => ({ data: [
  { id: "u1", first_name: "Mario", last_name: "Rossi", role: "company_staff" }, { id: "u2", first_name: "Luca", last_name: "Bianchi", role: "company_staff" },
] }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: (tabella: string) => {
  const q = { then: (fine: (v: unknown) => void) => fine({ error: db.errore }) } as Record<string, unknown>;
  for (const nome of ["delete", "eq", "in"]) q[nome] = (...valori: unknown[]) => { db.passi.push([tabella, nome, ...valori]); return q; };
  return q;
} } }));

const statuses = [
  { value: "da_fare", label: "Da fare", stage: "todo", tone: "slate", order: 0 }, { value: "chiusa", label: "Chiusa", stage: "done", tone: "green", order: 1 },
] as unknown as TaskStatusDefinition[];
const riga = (id: string, extra: Record<string, unknown> = {}) => ({ id, title: id, status: "da_fare", updated_at: "v1", ufficio_id: null, ...extra }) as unknown as ScheduleRow;
const cambia = vi.fn(async () => true), pulisci = vi.fn();
const monta = (scelte = [riga("a"), riga("b")]) => render(<QueryClientProvider client={new QueryClient()}>
  <BulkActionsBar canAssign companyId="azienda" scelte={scelte} statusOptions={statuses} cambia={cambia} onClear={pulisci} />
</QueryClientProvider>);
beforeEach(() => { db.passi = []; db.errore = null; cambia.mockClear(); cambia.mockResolvedValue(true); pulisci.mockClear(); });
afterEach(cleanup);

it("chiude le attività scelte con lo stato finale dell’azienda e toglie la selezione solo se è andata", async () => {
  const scelte = [riga("a"), riga("b")];
  cambia.mockResolvedValueOnce(false);
  monta(scelte);
  expect(screen.getByRole("status")).toHaveTextContent("2 selezionate");
  fireEvent.click(screen.getByRole("button", { name: "Fatte" }));
  await waitFor(() => expect(cambia).toHaveBeenCalledWith(scelte, "status", "chiusa", undefined));
  expect(pulisci).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Fatte" }));
  await waitFor(() => expect(pulisci).toHaveBeenCalledTimes(1));
});

it("assegna a una persona o a nessuno, ma non le attività d’area", async () => {
  const vista = monta();
  fireEvent.click(screen.getByRole("button", { name: "Cambia assegnatario · 2 selezionate" }));
  fireEvent.click(screen.getByRole("button", { name: "Luca Bianchi" }));
  await waitFor(() => expect(cambia).toHaveBeenLastCalledWith(expect.anything(), "assigned_to", "u2", "Luca Bianchi"));
  fireEvent.click(screen.getByRole("button", { name: "Cambia assegnatario · 2 selezionate" }));
  fireEvent.click(screen.getByRole("button", { name: /Nessuno/ }));
  await waitFor(() => expect(cambia).toHaveBeenLastCalledWith(expect.anything(), "assigned_to", "", "nessuno"));
  vista.unmount();
  monta([riga("a"), riga("b", { ufficio_id: "ufficio" })]);
  const bloccato = screen.queryByRole("button", { name: "Cambia assegnatario · 2 selezionate" });
  expect(bloccato === null || bloccato.hasAttribute("disabled") || bloccato.getAttribute("aria-disabled") === "true").toBe(true);
});

it("elimina solo dopo la conferma e solo nella propria azienda", async () => {
  monta();
  fireEvent.click(screen.getByRole("button", { name: "Elimina" }));
  const conferma = screen.getByRole("alertdialog", { name: "Eliminare 2 attività?" });
  expect(db.passi).toEqual([]);
  fireEvent.click(within(conferma).getByRole("button", { name: "Elimina" }));
  await waitFor(() => expect(pulisci).toHaveBeenCalledTimes(1));
  expect(db.passi).toEqual([["tasks", "delete"], ["tasks", "eq", "company_id", "azienda"], ["tasks", "in", "id", ["a", "b"]]]);
});

it("se l’eliminazione non riesce la selezione resta", async () => {
  db.errore = { message: "no" };
  monta();
  fireEvent.click(screen.getByRole("button", { name: "Elimina" }));
  fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Elimina" }));
  await waitFor(() => expect(db.passi).toHaveLength(3));
  expect(pulisci).not.toHaveBeenCalled();
});
