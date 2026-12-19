import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import DOMPurify from "dompurify";
import { CompanyQuickEnterPopover } from "@/components/admin/CompanyQuickEnterPopover";
import { AdminQuickActions } from "@/components/admin/header/AdminQuickActions";
import { AdminBreadcrumb } from "@/components/admin/header/AdminBreadcrumb";
import { SafeOutreachMessage } from "@/components/admin/outreach/SafeOutreachMessage";
import { matchesAdminSearch } from "@/lib/admin/navigationSearch";

const qa = vi.hoisted(() => ({
  actor: "admin-a", allowed: null as string[] | null, impersonation: true,
  superAdmin: true, billing: true, stats: true,
  rows: [] as { id: string; name: string; logo_url: null; sector: null }[],
  failure: false, requests: [] as { ids: string[] | null; limit: number }[],
  enter: vi.fn(), redirect: vi.fn(), cached: vi.fn(),
}));
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => false }));
vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ user: { id: qa.actor }, profile: null as null, role: "super_admin", company: null as null, impersonateCompany: qa.enter }),
  getCachedTokens: () => { qa.cached(); return { accessToken: "synthetic-access", refreshToken: "synthetic-refresh" }; },
}));
vi.mock("@/hooks/useSuperAdminPermissions", () => ({ useSuperAdminPermissions: () => ({ permissions: {
  allowed_company_ids: qa.allowed, impersonation: qa.impersonation,
  super_admin: qa.superAdmin, billing_read: qa.billing, can_view_platform_stats: qa.stats,
} }) }));
vi.mock("@/utils/safeRedirect", () => ({ safeRedirect: (...args: unknown[]) => qa.redirect(...args) }));
vi.mock("@/utils/subdomainNav", () => ({ getSubdomainUrl: (path: string) => path }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: () => {
  const request = { ids: null as string[] | null, limit: 50 };
  const q = {
    select: () => q, eq: () => q, order: () => q, ilike: () => q, abortSignal: () => q,
    in: (_column: string, ids: string[]) => { request.ids = ids; return q; },
    limit: (n: number) => { request.limit = n; return q; },
    then: (resolve: (value: unknown) => unknown) => {
      qa.requests.push(request);
      const rows = qa.rows.filter(row => !request.ids || request.ids.includes(row.id)).slice(0, request.limit);
      return Promise.resolve({ data: qa.failure ? null : rows, error: qa.failure ? Error("Synthetic network error") : null }).then(resolve);
    },
  };
  return q;
} } }));

function show(element: React.ReactNode, path = "/admin") {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrap = (child: React.ReactNode) => <QueryClientProvider client={client}><MemoryRouter initialEntries={[path]}>{child}</MemoryRouter></QueryClientProvider>;
  return render(wrap(element));
}

beforeEach(() => {
  qa.actor = "admin-a"; qa.allowed = null; qa.impersonation = true;
  qa.superAdmin = true; qa.billing = true; qa.stats = true; qa.failure = false;
  qa.rows = [{ id: "a", name: "Azienda sintetica", logo_url: null, sector: null }];
  qa.requests = []; qa.enter.mockReset().mockResolvedValue("synthetic-impersonation");
  qa.redirect.mockReset(); qa.cached.mockReset();
});
afterEach(cleanup);

describe("Selettore unico di accesso azienda", () => {
  it("non carica aziende finché il selettore è chiuso", async () => {
    show(<CompanyQuickEnterPopover />);
    expect(qa.requests).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "Entra in un'azienda" }));
    await screen.findByText("Azienda sintetica");
    expect(qa.requests).toHaveLength(1);
  });
  it("trova un'azienda autorizzata anche oltre la cinquantesima posizione globale", async () => {
    qa.rows = Array.from({ length: 60 }, (_, i) => ({ id: `c-${i}`, name: `Impresa ${i}`, logo_url: null as null, sector: null as null }));
    qa.allowed = ["c-59"];
    show(<CompanyQuickEnterPopover placement="sidebar" />);
    fireEvent.click(screen.getByRole("button", { name: "Entra in un'azienda" }));
    await screen.findByText("Impresa 59");
    expect(screen.queryByText("Impresa 0")).not.toBeInTheDocument();
    expect(qa.requests[0].ids).toEqual(["c-59"]);
  });
  it("distingue un guasto di rete da nessun risultato e permette il retry", async () => {
    qa.failure = true; show(<CompanyQuickEnterPopover />);
    fireEvent.click(screen.getByRole("button", { name: "Entra in un'azienda" }));
    await screen.findByRole("alert");
    expect(screen.queryByText("Nessuna azienda trovata")).not.toBeInTheDocument();
    qa.failure = false; fireEvent.click(screen.getByRole("button", { name: "Riprova" }));
    await screen.findByText("Azienda sintetica");
  });
  it("non offre accesso quando il permesso di impersonazione è assente", () => {
    qa.impersonation = false; show(<CompanyQuickEnterPopover />);
    expect(screen.queryByRole("button", { name: "Entra in un'azienda" })).not.toBeInTheDocument();
    expect(qa.requests).toHaveLength(0);
  });
  it("un perimetro esplicitamente vuoto non equivale a tutte le aziende", () => {
    qa.allowed = []; show(<CompanyQuickEnterPopover />);
    fireEvent.click(screen.getByRole("button", { name: "Entra in un'azienda" }));
    expect(screen.getByText("Nessuna azienda abilitata per il tuo accesso")).toBeInTheDocument();
    expect(screen.queryByText("Azienda sintetica")).not.toBeInTheDocument();
    expect(qa.requests).toHaveLength(0);
  });
  it("blocca due click simultanei senza duplicare la richiesta", async () => {
    let finish!: (value: string) => void;
    qa.enter.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
    show(<CompanyQuickEnterPopover />); fireEvent.click(screen.getByRole("button", { name: "Entra in un'azienda" }));
    const row = await screen.findByRole("button", { name: /Azienda sintetica/ });
    act(() => { row.click(); row.click(); });
    expect(qa.enter).toHaveBeenCalledTimes(1);
    await act(async () => finish("synthetic-token"));
    await waitFor(() => expect(qa.redirect).toHaveBeenCalledTimes(1));
  });
  it("senza token di impersonazione non recupera credenziali e non naviga", async () => {
    qa.enter.mockResolvedValue(null); show(<CompanyQuickEnterPopover />);
    fireEvent.click(screen.getByRole("button", { name: "Entra in un'azienda" }));
    fireEvent.click(await screen.findByRole("button", { name: /Azienda sintetica/ }));
    await waitFor(() => expect(qa.enter).toHaveBeenCalledTimes(1));
    expect(qa.redirect).not.toHaveBeenCalled(); expect(qa.cached).not.toHaveBeenCalled();
  });
  it("uscendo dal selettore ignora la risposta tardiva", async () => {
    let finish!: (value: string) => void;
    qa.enter.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
    const view = show(<CompanyQuickEnterPopover />);
    fireEvent.click(screen.getByRole("button", { name: "Entra in un'azienda" }));
    fireEvent.click(await screen.findByRole("button", { name: /Azienda sintetica/ }));
    view.unmount();
    await act(async () => finish("obsolete-token"));
    expect(qa.redirect).not.toHaveBeenCalled(); expect(qa.cached).not.toHaveBeenCalled();
  });
  it("un cambio di identità durante l'accesso non redirige con il vecchio risultato", async () => {
    let finish!: (value: string) => void;
    qa.enter.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const ui = <QueryClientProvider client={client}><CompanyQuickEnterPopover /></QueryClientProvider>;
    const view = render(ui); fireEvent.click(screen.getByRole("button", { name: "Entra in un'azienda" }));
    fireEvent.click(await screen.findByRole("button", { name: /Azienda sintetica/ }));
    qa.actor = "admin-b";
    view.rerender(<QueryClientProvider client={client}><CompanyQuickEnterPopover /></QueryClientProvider>);
    await act(async () => finish("obsolete-token"));
    expect(qa.redirect).not.toHaveBeenCalled(); expect(qa.cached).not.toHaveBeenCalled();
  });
});

describe("Azioni rapide coerenti con le destinazioni", () => {
  it("nasconde il menu senza nessun diritto applicabile", () => {
    qa.superAdmin = false; qa.billing = false; qa.stats = false; show(<AdminQuickActions />);
    expect(screen.queryByRole("button", { name: "Azioni" })).not.toBeInTheDocument();
  });
  it("un operatore billing vede soltanto il collegamento ai piani", async () => {
    qa.superAdmin = false; qa.stats = false; show(<AdminQuickActions />);
    fireEvent.keyDown(screen.getByRole("button", { name: "Azioni" }), { key: "Enter" });
    await screen.findByRole("menuitem", { name: /Gestisci Piani/ });
    expect(screen.queryByRole("menuitem", { name: /Nuova Azienda/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: /Nuovo Annuncio/ })).not.toBeInTheDocument();
  });
});

describe("Percorsi leggibili", () => {
  it.each(["/admin/utenti", "/admin/marketing/preventivi/demo/modifica", "/admin/companies/demo/pacchetto-custom"])("ha un percorso attuale e home nominata: %s", path => {
    show(<AdminBreadcrumb />, path);
    expect(screen.getByRole("link", { name: "Dashboard" })).toHaveAttribute("href", "/admin");
    expect(document.querySelector('[aria-current="page"]')).not.toBeNull();
    expect(screen.queryByText("demo")).not.toBeInTheDocument();
  });
  it("ricerca accenti e parole multiple senza wildcard o regex", () => {
    expect(matchesAdminSearch("  attivita  ", "Registro attività")).toBe(true);
    expect(matchesAdminSearch("prezzari regionali", "Prezzari", "Regionali")).toBe(true);
    expect(matchesAdminSearch("[.*", "Prezzari regionali")).toBe(false);
  });
});

describe("HTML email non eseguibile", () => {
  it("rimuove eventi, script, form e CSS globale conservando la formattazione", () => {
    const view = render(<SafeOutreachMessage html={'<style>body{display:none}</style><p style="color:blue">Testo <strong>importante</strong></p><img src="data:invalid" onerror="window.attacked=true"><a href="javascript:alert(1)">Azione</a><script>alert(1)</script><form><input name="password"></form>'} />);
    expect(view.container.querySelector("strong")).toHaveTextContent("importante");
    expect(view.container.querySelector("p")).toHaveAttribute("style", "color:blue");
    expect(view.container.querySelector("[onerror],script,style,form,input,iframe")).toBeNull();
    expect(view.container.querySelector("a")).not.toHaveAttribute("href");
  });
  it("conserva tabelle e collegamenti HTTPS", () => {
    const view = render(<SafeOutreachMessage html={'<table><tr><td>Totale</td><td>100 €</td></tr></table><a href="https://example.test/">Dettaglio</a>'} />);
    expect(view.container.querySelector("table")).toHaveTextContent("100 €");
    expect(screen.getByRole("link")).toHaveAttribute("href", "https://example.test/");
  });
  it("l'aggiornamento corregge il bypass template documentato anche dopo il reparse", () => {
    const el = document.createElement("div");
    el.innerHTML = DOMPurify.sanitize("<form><div>{</form><form>{constructor.constructor('alert(1)')()}</form>}", { SAFE_FOR_TEMPLATES: true });
    expect(el.textContent).not.toMatch(/\{\{/);
  });
});
