import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { readFileSync } from "node:fs";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import { UserContacts } from "@/components/admin/users/UserDetails";
import { useAzioniUtente } from "@/components/admin/users/useAzioniUtente";
import type { AdminUserRow } from "@/hooks/superadmin/useAdminUsers";
import { controllaContatti, dettaglioAzione, nomeAzione } from "@/lib/admin/userDirectory";

const qa = vi.hoisted(() => ({
  ruolo: "super_admin", rpc: vi.fn(), invoke: vi.fn(), ok: vi.fn(), no: vi.fn(), profiloErrore: null as unknown,
  profilo: { first_name: "Anna", last_name: "Neri", phone: "02 1234567", email: "ana@example.test", version: 4 },
}));
vi.mock("sonner", () => ({ toast: { success: qa.ok, error: qa.no } }));
vi.mock("@/lib/velocity/sentry", () => ({ captureVelocityError: vi.fn() }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "io" }, role: qa.ruolo, profile: null as unknown, refreshAuth: vi.fn() }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {
  rpc: qa.rpc, functions: { invoke: qa.invoke },
  from: () => ({ select: () => ({ eq: () => ({ single: async () => ({ data: qa.profiloErrore ? null : { ...qa.profilo }, error: qa.profiloErrore }) }) }) }),
} }));

const utente = (extra: Partial<AdminUserRow> = {}) => ({ id: "u1", nome: "Anna Neri", email: "ana@example.test", telefono: "02 1234567", ruoli: ["company_admin"], ultimo_accesso: "2026-12-01T10:00:00Z", creato_il: "2026-01-01T10:00:00Z", ...extra }) as AdminUserRow;
function Prova({ u }: { u: AdminUserRow }) {
  const azioni = useAzioniUtente(u.id);
  return <UserContacts utente={u} azioni={azioni} />;
}
const mostra = (u = utente()) => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter><Prova u={u} /></MemoryRouter></QueryClientProvider>,
);
const apri = async (u?: AdminUserRow) => {
  mostra(u);
  fireEvent.click(screen.getByRole("button", { name: "Modifica contatti" }));
  await screen.findByLabelText("Nome");
};
const scrivi = (campo: string, value: string) => fireEvent.change(screen.getByLabelText(campo), { target: { value } });
const salva = () => fireEvent.click(screen.getByRole("button", { name: "Salva" }));

beforeAll(() => { globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} }; });
beforeEach(() => {
  qa.ruolo = "super_admin"; qa.profiloErrore = null; qa.profilo.version = 4;
  for (const f of [qa.rpc, qa.invoke, qa.ok, qa.no]) f.mockReset();
  qa.rpc.mockResolvedValue({ data: { ok: true, modificato: true, versione: 5 }, error: null });
  qa.invoke.mockResolvedValue({ data: { success: true }, error: null });
});
afterEach(cleanup);

describe("Finestra utente: correzione dei contatti", () => {
  it("nome e telefono si salvano senza conferma e senza toccare l'accesso", async () => {
    await apri();
    expect(screen.getByRole("button", { name: "Salva" })).toBeDisabled();
    scrivi("Telefono", "333 1234567"); salva();
    await waitFor(() => expect(qa.ok).toHaveBeenCalledWith("Dati corretti", expect.anything()));
    expect(qa.rpc).toHaveBeenCalledWith("admin_correggi_contatti", { p_user_id: "u1", p_nome: "Anna", p_cognome: "Neri", p_telefono: "333 1234567", p_versione: 4 });
    expect(qa.invoke).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.getByRole("button", { name: "Modifica contatti" })).toHaveFocus());
  });
  it("l'email si cambia solo dopo la conferma, con l'indirizzo vecchio e quello nuovo", async () => {
    await apri();
    scrivi("Email di accesso", " Anna@Example.test "); salva();
    const conferma = await screen.findByRole("alertdialog");
    expect(conferma).toHaveTextContent("ana@example.test → anna@example.test");
    expect(conferma).toHaveTextContent("avvisa tu la persona");
    expect(qa.rpc).not.toHaveBeenCalled();
    fireEvent.click(within(conferma).getByRole("button", { name: "Annulla" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
    expect(screen.getByLabelText("Email di accesso")).toHaveValue(" Anna@Example.test ".trim());
    salva();
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Cambia email" }));
    await waitFor(() => expect(qa.invoke).toHaveBeenCalledWith("admin-manage-login", { body: { action: "change_email", user_id: "u1", email: "ana@example.test", new_email: "anna@example.test" } }));
    await waitFor(() => expect(qa.ok).toHaveBeenCalledWith("Email di accesso cambiata", expect.anything()));
  });
  it("a chi non è mai entrato ricorda di rimandare l'accesso", async () => {
    await apri(utente({ ultimo_accesso: null }));
    scrivi("Email di accesso", "anna@example.test"); salva();
    expect(await screen.findByRole("alertdialog")).toHaveTextContent("Rimanda accesso");
  });
  it("se l'email non riesce dice cosa è già salvato e lascia aperto il modulo", async () => {
    qa.invoke.mockResolvedValue({ data: null, error: { context: { json: async () => ({ error: "Questa email è già usata da un altro account." }) } } });
    qa.rpc.mockImplementation(async () => { qa.profilo.version = 5; return { data: { modificato: true }, error: null }; });
    await apri();
    scrivi("Nome", "Annamaria"); scrivi("Email di accesso", "presa@example.test"); salva();
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Cambia email" }));
    await waitFor(() => expect(qa.no).toHaveBeenCalledWith("Correzione non completata", { description: "Gli altri dati sono salvati, l’email no: Questa email è già usata da un altro account." }));
    expect(screen.getByLabelText("Email di accesso")).toHaveValue("presa@example.test");
    // Il secondo tentativo parte dalla versione nuova, non da quella superata.
    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
    salva();
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Cambia email" }));
    await waitFor(() => expect(qa.rpc).toHaveBeenLastCalledWith("admin_correggi_contatti", expect.objectContaining({ p_versione: 5 })));
  });
  it("un errore nei campi si vede e non parte niente", async () => {
    await apri();
    scrivi("Email di accesso", "sbagliata"); salva();
    expect(screen.getByText("Indirizzo email non valido.")).toBeInTheDocument();
    expect(screen.getByLabelText("Email di accesso")).toHaveFocus();
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(qa.rpc).not.toHaveBeenCalled();
  });
  it("l'email di un Superadmin è ferma, gli altri dati no", async () => {
    await apri(utente({ ruoli: ["super_admin"] }));
    expect(screen.getByLabelText("Email di accesso")).toBeDisabled();
    expect(screen.getByLabelText("Nome")).toBeEnabled();
  });
  it("chi non è Superadmin non vede «Modifica»; un errore di lettura non apre campi vuoti", async () => {
    qa.ruolo = "platform_support"; mostra();
    expect(screen.queryByRole("button", { name: "Modifica contatti" })).not.toBeInTheDocument();
    cleanup(); qa.ruolo = "super_admin"; qa.profiloErrore = Error("x"); mostra();
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Modifica contatti" })); });
    expect(await screen.findByRole("alert")).toHaveTextContent("Impossibile leggere i dati");
    expect(screen.queryByLabelText("Nome")).not.toBeInTheDocument();
  });
  it("un numero vecchio mal scritto non blocca il nome, uno nuovo sì", () => {
    const prima = { nome: "Anna", cognome: "Neri", telefono: "interno 3", email: "a@b.it" };
    expect(controllaContatti({ ...prima, nome: "Anita" }, prima)).toEqual({});
    expect(controllaContatti({ ...prima, telefono: "interno 4" }, prima)).toHaveProperty("telefono");
    expect(controllaContatti({ ...prima, nome: " ", cognome: "" }, prima)).toHaveProperty("nome");
  });
  it("la cronologia dice cosa è cambiato", () => {
    expect(nomeAzione("manage_login:change_email")).toBe("Email di accesso cambiata");
    expect(dettaglioAzione({ from: "a@b.it", to: "c@d.it", denorm: null })).toBe("a@b.it → c@d.it");
    expect(dettaglioAzione({ modifiche: [{ campo: "Telefono", da: null, a: "02 1" }] })).toBe("Telefono: vuoto → 02 1");
    expect(dettaglioAzione({ target_email: "a@b.it" })).toBeNull();
  });
  it("il server trova la persona dal codice e si ferma se non sa i ruoli", () => {
    const f = readFileSync("supabase/functions/admin-manage-login/index.ts", "utf8");
    expect(f).toContain('cerca.eq("id", richiestoId)');
    expect(f.indexOf("if (rolesErr)")).toBeLessThan(f.indexOf('if (action === "change_email")'));
  });
});
