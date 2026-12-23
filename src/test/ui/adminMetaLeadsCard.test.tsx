/**
 * Facebook per i brand della piattaforma, dal superadmin (19/09/2026).
 *
 * Tiene fermo:
 *   · la scheda legge il collegamento del CRM della piattaforma, mai quello
 *     dell'azienda in cui l'utente sta lavorando;
 *   · il wizard che apre lavora per la piattaforma (contesto Meta), dal passo
 *     giusto: login se non è collegato, moduli e pipeline se lo è.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const PIATTAFORMA = "00000000-0000-0000-0000-000000000001";

interface Chiamata { tabella: string; filtri: Array<[string, ...unknown[]]> }
const chiamate: Chiamata[] = [];
let ultimoContatto: string | null = null;
let integrazione: Record<string, unknown> | null = null;

function builder(tabella: string) {
  const chiamata: Chiamata = { tabella, filtri: [] };
  chiamate.push(chiamata);
  const b: Record<string, unknown> = {};
  b.select = vi.fn(() => b);
  for (const m of ["eq", "in", "gte", "order", "limit"]) {
    b[m] = vi.fn((...args: unknown[]) => { chiamata.filtri.push([m, ...args]); return b; });
  }
  b.maybeSingle = vi.fn(() => Promise.resolve({ data: tabella === "integrations" ? integrazione : null, error: null }));
  b.then = (ok: (v: unknown) => unknown, ko?: (e: unknown) => unknown) => {
    let data: unknown = [];
    let count: number | null = null;
    if (tabella === "meta_assets") data = [{ id: "p1", asset_name: "Flo", selected: true }, { id: "p2", asset_name: "Marketing Edile", selected: true }, { id: "p3", asset_name: "Pagina vecchia", selected: false }];
    if (tabella === "meta_lead_forms") data = [
      { id: "f1", form_id: "1111", form_name: "Richiesta preventivo", status: "active", page_asset_id: "p1" },
      { id: "f2", form_id: "2222", form_name: "Contatto", status: "inactive", page_asset_id: "p2" },
    ];
    if (tabella === "integration_webhook_events") { data = ultimoContatto ? [{ id: "e1", received_at: ultimoContatto, status: "processed" }] : []; count = ultimoContatto ? 1234 : 0; }
    return Promise.resolve({ data, error: null, count }).then(ok, ko);
  };
  return b;
}

vi.mock("@/integrations/supabase/client", () => ({ supabase: {
  from: (t: string) => builder(t),
  auth: { getSession: async () => ({ data: { session: { access_token: "token-finto" } } }) },
} }));
vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ effectiveCompany: { id: "azienda-cliente" }, user: { id: "utente-1" } }),
}));
// Il wizard vero parla con Facebook: al suo posto uno che dice per chi lavora.
vi.mock("@/components/integrations/MetaIntegrationWizard", async () => {
  const { useMetaCompanyId } = await import("@/components/integrations/metaCompanyContext");
  return {
    MetaIntegrationWizard: ({ open, initialStep }: { open: boolean; initialStep?: string }) => {
      const azienda = useMetaCompanyId();
      return open ? <div data-testid="wizard">{`${initialStep}|${azienda}`}</div> : null;
    },
  };
});

// Anche «Risolvi problemi» deve lavorare per la piattaforma (recupero lead).
vi.mock("@/components/integrations/MetaTroubleshootDialog", async () => {
  const { useMetaCompanyId } = await import("@/components/integrations/metaCompanyContext");
  return {
    MetaTroubleshootDialog: ({ open }: { open: boolean }) => {
      const azienda = useMetaCompanyId();
      return open ? <div data-testid="problemi">{azienda}</div> : null;
    },
  };
});

import AdminMetaLeadsCard from "@/components/admin/settings/AdminMetaLeadsCard";

let root: Root | null = null;
let host: HTMLDivElement;

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

beforeEach(() => {
  chiamate.length = 0;
  ultimoContatto = new Date(Date.now() - 3600000).toISOString();
  host = document.createElement("div");
  document.body.appendChild(host);
});

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  host.remove();
});

async function monta() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  root = createRoot(host);
  await act(async () => {
    root!.render(
      <QueryClientProvider client={qc}>
        <AdminMetaLeadsCard />
      </QueryClientProvider>,
    );
  });
  // La seconda lettura (pagine e moduli) parte solo dopo la prima: due giri.
  for (let i = 0; i < 6; i++) {
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
  }
}

function bottone(testo: string): HTMLButtonElement {
  const b = [...host.querySelectorAll("button")].find((x) => x.textContent?.trim() === testo);
  if (!b) throw new Error(`bottone «${testo}» non trovato: ${host.textContent}`);
  return b as HTMLButtonElement;
}

describe("Facebook dei brand nel superadmin", () => {
  it("non collegato: si parte dal login, e il wizard lavora per la piattaforma", async () => {
    integrazione = null;
    await monta();
    expect(host.textContent).toContain("Non collegato");
    // Legge il collegamento della piattaforma, non dell'azienda in cui si lavora.
    const letta = chiamate.find((c) => c.tabella === "integrations");
    expect(letta?.filtri).toContainEqual(["eq", "company_id", PIATTAFORMA]);
    expect(JSON.stringify(chiamate)).not.toContain("azienda-cliente");

    await act(async () => { bottone("Collega con Facebook").click(); });
    expect(host.querySelector("[data-testid=wizard]")?.textContent).toBe(`oauth|${PIATTAFORMA}`);
  });

  it("collegato: mostra pagine e moduli, e apre i moduli dal passo giusto", async () => {
    integrazione = { id: "int-1", company_id: PIATTAFORMA, provider: "meta", status: "connected" };
    await monta();
    expect(host.textContent).toContain("Collegato");
    expect(host.textContent).toContain("Flo, Marketing Edile");
    expect(host.textContent).toContain("Moduli: 1 attivi su 2");

    await act(async () => { bottone("Moduli e pipeline").click(); });
    expect(host.querySelector("[data-testid=wizard]")?.textContent).toBe(`forms|${PIATTAFORMA}`);

    await act(async () => { bottone("Recupera lead e risolvi problemi").click(); });
    expect(host.querySelector("[data-testid=problemi]")?.textContent).toBe(PIATTAFORMA);
  });

  it("collegamento scaduto: lo dice, e propone di ricollegare", async () => {
    integrazione = { id: "int-1", company_id: PIATTAFORMA, provider: "meta", status: "token_expired" };
    await monta();
    expect(host.textContent).toContain("Collegamento scaduto");
    await act(async () => { bottone("Ricollega Facebook").click(); });
    expect(host.querySelector("[data-testid=wizard]")?.textContent).toBe(`oauth|${PIATTAFORMA}`);
  });

  it("una riga per modulo coi contatti veri, e la ricezione; tutto letto dalla piattaforma", async () => {
    integrazione = { id: "int-1", company_id: PIATTAFORMA, provider: "meta", status: "connected" };
    await monta();
    const righe = [...host.querySelectorAll("li")].map((r) => r.textContent ?? "");
    expect(righe).toHaveLength(2);
    expect(righe[0]).toMatch(/Richiesta preventivo.*Flo.*1\.?234 contatti/);
    expect(righe[1]).toContain("non attivo");
    expect(host.textContent).toContain("I contatti stanno arrivando");
    expect(host.textContent).not.toContain("Pagina vecchia");
    expect(host.textContent).toContain("Lead che rientrano");
    const eventi = chiamate.filter((c) => c.tabella === "integration_webhook_events");
    expect(eventi.length).toBeGreaterThan(0);
    for (const c of eventi) expect(c.filtri).toContainEqual(["eq", "company_id", PIATTAFORMA]);
  });

  it("avvisa se non arriva niente: da più di 48 ore, o da una settimana", async () => {
    integrazione = { id: "int-1", company_id: PIATTAFORMA, provider: "meta", status: "connected" };
    ultimoContatto = new Date(Date.now() - 72 * 3600000).toISOString();
    await monta();
    expect(host.textContent).toContain("Nessun contatto da più di 48 ore");
    act(() => root?.unmount());
    ultimoContatto = null;
    await monta();
    expect(host.textContent).toContain("Nessun contatto negli ultimi 7 giorni");
  });

  it("importa i passati di un solo modulo, nel CRM della piattaforma", async () => {
    integrazione = { id: "int-1", company_id: PIATTAFORMA, provider: "meta", status: "connected" };
    const chiama = vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({}) });
    vi.stubGlobal("fetch", chiama);
    await monta();
    await act(async () => { host.querySelector<HTMLButtonElement>('button[aria-label="Importa i contatti passati di Richiesta preventivo"]')!.click(); });
    vi.unstubAllGlobals();
    expect(chiama).toHaveBeenCalledTimes(1);
    expect(JSON.parse(chiama.mock.calls[0][1].body)).toEqual({ action: "backfill-leads", form_id: "1111", company_id: PIATTAFORMA, integration_id: "int-1" });
  });

  it("collegamento scaduto: i numeri restano, ma non si importa", async () => {
    integrazione = { id: "int-1", company_id: PIATTAFORMA, provider: "meta", status: "token_expired" };
    await monta();
    expect(host.querySelectorAll("li")).toHaveLength(2);
    expect(host.querySelector<HTMLButtonElement>('button[aria-label^="Importa"]')!.disabled).toBe(true);
  });
});
