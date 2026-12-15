import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, within, waitFor, cleanup } from "@testing-library/react";
import { expect, it, vi, afterEach } from "vitest";
import { ThreadDesk } from "@/components/admin/support/ThreadDesk";
import { DEMO_COMPANY_2_ID as company } from "@/lib/constants/demoCompany";

const mock = vi.hoisted(() => ({ channel: vi.fn(), from: vi.fn(), rpc: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { ...mock, removeChannel: (c: { close: () => void }) => c.close() },
}));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "operator" } }) }));
vi.mock("@/hooks/useSuperAdminPermissions", () => ({
  useSuperAdminPermissions: () => ({ permissions: {} }),
}));
vi.mock("@/components/admin/support/SupportDraft", () => ({ SupportDraft: (): null => null }));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("separa la coda Demo 2 e aggiorna le due chat su eventi realtime", async () => {
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  const old = HTMLElement.prototype.scrollIntoView;
  HTMLElement.prototype.scrollIntoView = vi.fn();
  const listeners = new Set<(e: unknown) => void>();
  const filters: string[] = [];
  const posts: { id: string; author_role: string; body: string; created_at: string }[] = [];
  const row = {
    company_id: company,
    id: "topic",
    subject: "Prova isolata",
    version: 0,
    status: "open",
    last_role: "company",
    priority: "normal",
    updated_at: new Date().toISOString(),
  };
  mock.channel.mockImplementation(() => {
    let cb: (e: unknown) => void;
    const c = {
      on: (_: string, _config: unknown, fn: typeof cb) => {
        cb = fn;
        listeners.add(fn);
        return c;
      },
      subscribe: () => c,
      close: () => listeners.delete(cb),
    };
    return c;
  });
  mock.from.mockImplementation((table: string) => {
    let filter = "";
    const q = {
      select: () => q,
      order: () => q,
      range: () => q,
      not: () => {
        filter = "customers";
        return q;
      },
      in: (_: string, ids: string[]) => {
        if (ids.includes(company)) filter = "demo";
        return q;
      },
      eq: (_: string, id: string) => {
        filter = id;
        return q;
      },
      abortSignal: async () => {
        filters.push(filter);
        if (table === "platform_support_posts") return { data: posts.slice() };
        return { data: row.version && (filter === "demo" || filter === company) ? [{ ...row }] : [] };
      },
    };
    return q;
  });
  mock.rpc.mockImplementation(
    async (_: string, p: { p_body: string; p_company: string; p_version?: number }) => {
      if (p.p_company !== company || (p.p_version ?? 0) !== row.version) throw Error("version or company");
      row.version++;
      row.last_role = row.version === 2 ? "super_admin" : "company";
      posts.push({
        id: String(row.version),
        author_role: row.last_role,
        body: p.p_body,
        created_at: row.updated_at,
      });
      listeners.forEach((fn) => fn({ new: { ...row } }));
      return { data: row.id };
    },
  );
  const make = (id?: string) =>
    within(
      render(
        <QueryClientProvider client={new QueryClient()}>
          <ThreadDesk companyId={id} companies={[{ id: company, name: "Demo 2" }]} />
        </QueryClientProvider>,
      ).container,
    );
  try {
    const admin = make(),
      demo = make(company);
    await waitFor(() => expect(filters).toContain("customers"));
    fireEvent.click(demo.getByText("Nuova richiesta"));
    fireEvent.change(demo.getByLabelText("Oggetto"), { target: { value: row.subject } });
    fireEvent.change(demo.getByLabelText("Descrizione"), { target: { value: "Domanda demo" } });
    fireEvent.click(demo.getByText("Invia richiesta"));
    await demo.findByText("Domanda demo");
    expect(filters.filter((x) => x === "customers")).toHaveLength(1);
    fireEvent.click(admin.getByText("Demo"));
    fireEvent.click(await admin.findByText(row.subject));
    await admin.findByText("Domanda demo");
    for (const [sender, recipient, body] of [
      [admin, demo, "Risposta admin"],
      [demo, admin, "Replica azienda"],
    ] as const) {
      fireEvent.change(sender.getByLabelText("Rispondi alla richiesta"), { target: { value: body } });
      fireEvent.click(sender.getByLabelText("Invia nella richiesta"));
      await recipient.findByText(body);
    }
    expect(posts).toHaveLength(3);
    expect(filters).toContain("demo");
  } finally {
    HTMLElement.prototype.scrollIntoView = old;
  }
}, 15000);
