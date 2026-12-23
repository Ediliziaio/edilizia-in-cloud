import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { subDays } from "date-fns";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Cronologia } from "@/components/attivita/Cronologia";
import type { Action } from "@/lib/attivita/collaboration";

const db = vi.hoisted(() => ({ letture: [] as string[], righe: {} as Record<string, () => { data: unknown; error: unknown }> }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (tabella: string) => {
      db.letture.push(tabella);
      const catena: Record<string, unknown> = { then: (ok: (v: unknown) => void) => Promise.resolve((db.righe[tabella] ?? (() => ({ data: [], error: null })))()).then(ok) };
      for (const nome of ["select", "eq", "or", "order", "limit", "in"]) catena[nome] = () => catena;
      return catena;
    },
  },
}));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "anna" } }) }));
vi.mock("@/hooks/useTaskStatuses", async () => {
  const { DEFAULT_TASK_STATUS_DEFINITIONS } = await import("@/lib/taskStatuses");
  return { useTaskStatuses: () => ({ statuses: DEFAULT_TASK_STATUS_DEFINITIONS }) };
});

const oggi = new Date(), ieri = subDays(oggi, 1);
const persone: Record<string, string> = { anna: "Anna Bianchi", luca: "Luca Sala" };
const incarico = (n: number, quando: Date, subject: string): Action => ({ id: "i" + n, actor: "anna", recipient: "luca", task_id: "t", kind: "delegate", subject, created_at: quando.toISOString() });
function monta(azioni?: Action[], registro = true) {
  return render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <Cronologia company="A" id="t" azioni={azioni} persona={uid => persone[uid] ?? ""} registro={registro} nascita={{ quando: subDays(oggi, 3).toISOString(), chi: "ex" }} />
  </QueryClientProvider>);
}
afterEach(cleanup);
beforeEach(() => { db.letture.length = 0; db.righe = {}; });

it("racconta tutto in un elenco solo, giorno per giorno, coi valori di prima e di dopo", async () => {
  db.righe.company_activity_log = () => ({ data: [{ id: "1", created_at: oggi.toISOString(), actor_name: "Anna Bianchi", event_type: "task_status_changed", changes: { status: "in_corso" }, prima_id: "t", prima_status: "da_fare" }], error: null });
  db.righe.profiles = () => ({ data: [{ id: "ex", first_name: "Piero", last_name: "Neri", email: null }], error: null });
  monta([incarico(1, ieri, "Controlla pavimento")]);
  const elenco = await screen.findByRole("list", { name: "Cronologia" });
  expect(elenco).toHaveTextContent(/Oggi.*Anna Bianchi ha cambiato stato.*Da fare.*In corso.*Ieri.*Anna Bianchi ha affidato a Luca Sala.*Controlla pavimento.*Piero Neri ha creato l'attività/);
  expect(screen.queryByRole("textbox")).toBeNull();
});
it("con tante righe si cerca, anche per stato", async () => {
  db.righe.company_activity_log = () => ({ data: [{ id: "1", created_at: oggi.toISOString(), actor_name: "Anna Bianchi", event_type: "task_status_changed", changes: { status: "in_corso" }, prima_id: "t", prima_status: "da_fare" }], error: null });
  monta(["Posa", "Misure", "Collaudo", "Pulizia", "Consegna"].map((s, i) => incarico(i, ieri, s)));
  const cerca = await screen.findByLabelText("Cerca · Cronologia");
  fireEvent.change(cerca, { target: { value: "misure" } });
  expect(screen.getByText("Misure")).toBeVisible();
  expect(screen.queryByText("Posa")).toBeNull();
  fireEvent.change(cerca, { target: { value: "in corso" } });
  expect(screen.getByRole("list")).toHaveTextContent("ha cambiato stato");
  fireEvent.change(cerca, { target: { value: "zzz" } });
  expect(screen.getByText("Nessun risultato")).toBeVisible();
});
it("aspetta tutte le fonti prima di mostrare le righe", () => {
  monta(undefined);
  expect(screen.getByRole("status", { name: "Caricamento…" })).toBeInTheDocument();
  expect(screen.queryByRole("list")).toBeNull();
});
it("se il registro non risponde lo dice, mostra il resto e permette di riprovare", async () => {
  let guasto = true;
  db.righe.company_activity_log = () => guasto ? { data: null, error: { message: "giù" } } : { data: [{ id: "1", created_at: oggi.toISOString(), actor_name: "Anna Bianchi", event_type: "task_comment_added", details: { preview: "Arrivo alle 9" } }], error: null };
  monta([incarico(1, ieri, "Posa")]);
  expect(await screen.findByRole("alert")).toHaveTextContent("Non riesco a leggere tutte le modifiche.");
  expect(screen.getByText("Posa")).toBeVisible();
  guasto = false;
  fireEvent.click(screen.getByRole("button", { name: "Riprova" }));
  expect(await screen.findByText("Arrivo alle 9")).toBeVisible();
  await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
});
it("chi può solo leggere non interroga il registro delle modifiche", async () => {
  monta([incarico(1, ieri, "Posa")], false);
  await screen.findByText("Posa");
  expect(db.letture).not.toContain("company_activity_log");
});
