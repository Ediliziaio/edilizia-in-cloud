import "@testing-library/jest-dom/vitest";
import { useEffect } from "react";
import { cleanup, configure, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, useNavigate } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { SidebarProvider } from "@/components/ui/sidebar";
import OrdinaMenu from "@/components/layouts/OrdinaMenu";
import { PreferitiRecenti, StellaPreferito } from "@/components/layouts/PreferitiRecenti";
import { useAllineaPreferiti, useMenuPersonale, useSegnaRecenti } from "@/hooks/useMenuPersonale";
import { gruppiSezione, inOrdine, MAX_PREFERITI } from "@/lib/menu/menuPersonale";
import { macroAreas } from "@/lib/sidebarConfig";

const ORDINE = "11111111-1111-4111-8111-111111111111";
const s = vi.hoisted(() => ({ utente: "u1", azienda: "a1", errore: false, avviso: vi.fn(), server: {} as Record<string, string[]>, ordini_menu: {} as Record<string, string[]>, finestra: false, senzaTabella: false, invii: 0, ordini: [] as { id: string; company_id: string; order_code: string; description: string }[] }));
vi.mock("sonner", () => ({ toast: { info: s.avviso } }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: s.utente }, effectiveCompany: { id: s.azienda } }) }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (tabella: string) => {
      if (tabella === "menu_preferiti") {
        const filtri: string[] = [];
        const errore = () => (s.senzaTabella ? new Error("tabella assente") : null);
        const m = {
          select: () => m, eq: (_c: string, v: string) => { filtri.push(v); return m; },
          maybeSingle: async () => { const voci = s.server[filtri.join()]; return { data: errore() || !voci ? null : { voci, ordine: s.ordini_menu[filtri.join()] ?? [] }, error: errore() }; },
          upsert: async (r: { user_id: string; company_id: string; voci: string[]; ordine: string[] }) => {
            const chi = [r.user_id, r.company_id].join();
            s.invii += 1; if (!s.senzaTabella) { s.server[chi] = r.voci; s.ordini_menu[chi] = r.ordine; } return { error: errore() };
          },
        };
        return m;
      }
      let azienda = "";
      const q = {
        select: () => q, is: () => q, eq: (_c: string, v: string) => { azienda = v; return q; },
        in: async (_c: string, ids: string[]): Promise<{ data: unknown; error: Error | null }> => s.errore ? { data: null, error: new Error("rete") }
          : { data: s.ordini.filter((o) => o.company_id === azienda && ids.includes(o.id)), error: null },
      };
      return q;
    },
  },
}));

const tutte = macroAreas.flatMap((a) => a.items);
const finanza = macroAreas.find((a) => a.id === "area_finanza")!;
const naviga: { a?: ReturnType<typeof useNavigate> } = {};
const vai = (url: string) => naviga.a!(url);
function Menu({ vietate, pronto }: { vietate: string[]; pronto: boolean }) {
  const a = useNavigate();
  useEffect(() => { Object.assign(naviga, { a }); }, [a]);
  const voci = tutte.filter((v) => !vietate.includes(v.url));
  const menu = useMenuPersonale(voci, pronto);
  useSegnaRecenti(voci, pronto);
  useAllineaPreferiti(pronto);
  return <>
    <PreferitiRecenti menu={menu} />
    <ol data-testid="finanza">{gruppiSezione("area_finanza", finanza.items, menu.ordine).flatMap((g) => g.items).map((v) => <li key={v.url}>{v.title}</li>)}</ol>
    {s.finestra && <OrdinaMenu menu={menu} inCima={[]} onChiudi={() => { }}
      sezioni={inOrdine(macroAreas.filter((a) => ["area_finanza", "area_persone"].includes(a.id)), (a) => a.id, menu.ordine)
        .map((area) => ({ area, voci: area.items, gruppi: gruppiSezione(area.id, area.items, menu.ordine) }))} />}
    <div data-testid="voci">{tutte.map((v) => <StellaPreferito key={v.url} nome={v.title} preferito={menu.ePreferito(v.url)} onClick={() => menu.alterna(v.url)} />)}</div>
  </>;
}
const client = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });
let qc = client();
const albero = (vietate: string[] = [], pronto = true) => (
  <QueryClientProvider client={qc}><MemoryRouter initialEntries={["/azienda/attivita"]}><SidebarProvider><Menu vietate={vietate} pronto={pronto} /></SidebarProvider></MemoryRouter></QueryClientProvider>
);
const gruppo = (nome: string) => screen.queryByRole("group", { name: nome });
const nomi = (g: string) => within(gruppo(g)!).getAllByRole("link").map((l) => l.textContent);
const stella = (nome: string) => within(screen.getByTestId("voci")).getByRole("button", { name: `Aggiungi ${nome} ai preferiti` });

beforeEach(() => {
  window.matchMedia ??= (() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })) as never;
  localStorage.clear(); localStorage.setItem("eic-menu:recenti-aperti", "1"); qc = client(); Object.assign(s, { utente: "u1", azienda: "a1", errore: false, server: {}, ordini_menu: {}, finestra: false, senzaTabella: false, invii: 0 }); s.avviso.mockClear();
  s.ordini = [{ id: ORDINE, company_id: "a1", order_code: "C-12", description: "Appartamento Giordano" }];
});
afterEach(() => { cleanup(); configure({ defaultHidden: false }); });
/* Con la finestra aperta il menu dietro è nascosto ai lettori di schermo: le prove lo guardano lo stesso. */
const conFinestra = () => { s.finestra = true; configure({ defaultHidden: true }); };

it("senza preferiti e senza recenti non occupa spazio", () => {
  render(albero());
  expect(gruppo("Preferiti")).toBeNull();
  expect(gruppo("Aperti di recente")).toBeNull();
});

it("la stella aggiunge in fondo, toglie, e resta dopo aver riaperto l'app", () => {
  const { unmount } = render(albero());
  fireEvent.click(stella("Magazzino")); fireEvent.click(stella("Commesse"));
  expect(nomi("Preferiti")).toEqual(["Magazzino", "Commesse"]);
  expect(stella("Commesse")).toHaveAttribute("aria-pressed", "true");
  unmount(); render(albero());
  expect(nomi("Preferiti")).toEqual(["Magazzino", "Commesse"]);
  fireEvent.click(within(gruppo("Preferiti")!).getByRole("button", { name: "Aggiungi Magazzino ai preferiti" }));
  expect(nomi("Preferiti")).toEqual(["Commesse"]);
});

it("oltre il massimo avvisa e non aggiunge", () => {
  render(albero());
  const titoli = ["Commesse", "Programmazione", "Clienti", "Magazzino", "Scadenzario", "Prima Nota", "Tesoreria", "Costi", "Previsionale"];
  titoli.forEach((x) => fireEvent.click(stella(x)));
  expect(nomi("Preferiti")).toEqual(titoli.slice(0, MAX_PREFERITI));
  expect(s.avviso).toHaveBeenCalledTimes(1);
});

it("chi perde il permesso non vede più né la pagina né le sue commesse, e se torna le ritrova", async () => {
  const { rerender } = render(albero());
  fireEvent.click(stella("Magazzino")); fireEvent.click(stella("Commesse"));
  await waitFor(() => { vai(`/azienda/ordini/${ORDINE}`); expect(gruppo("Aperti di recente")).toBeInTheDocument(); });
  expect(await screen.findByRole("link", { name: "Appartamento Giordano" })).toHaveAttribute("href", `/azienda/ordini/${ORDINE}`);
  rerender(albero(["/azienda/ordini"]));
  expect(nomi("Preferiti")).toEqual(["Magazzino"]);
  expect(gruppo("Aperti di recente")).toBeNull();
  rerender(albero());
  expect(nomi("Preferiti")).toEqual(["Magazzino", "Commesse"]);
});

it("finché i permessi non sono arrivati non mostra e non segna niente", () => {
  localStorage.setItem("eic-menu:v1:u1:a1", '{"preferiti":["/azienda/ordini"],"recenti":[]}');
  render(albero([], false));
  expect(gruppo("Preferiti")).toBeNull();
});

it("cambiando azienda o utente non si vede niente dell'altro, e tornando si ritrova tutto", async () => {
  const { rerender } = render(albero());
  fireEvent.click(stella("Magazzino"));
  await waitFor(() => { vai(`/azienda/ordini/${ORDINE}`); expect(gruppo("Aperti di recente")).toBeInTheDocument(); });
  await screen.findByRole("link", { name: "Appartamento Giordano" });
  s.azienda = "a2"; rerender(albero());
  expect(gruppo("Preferiti")).toBeNull();
  // La commessa è ancora aperta mentre si cambia: per la nuova azienda non esiste, quindi non compare.
  await waitFor(() => expect(gruppo("Aperti di recente")).toBeNull());
  expect(screen.queryByText("Appartamento Giordano")).toBeNull();
  s.azienda = "a1"; s.utente = "u2"; rerender(albero());
  expect(gruppo("Preferiti")).toBeNull();
  s.utente = "u1"; rerender(albero());
  expect(nomi("Preferiti")).toEqual(["Magazzino"]);
});

it("una commessa cestinata sparisce; se la lettura fallisce resta con un nome generico, mai con l'indirizzo", async () => {
  localStorage.setItem("eic-menu:v1:u1:a1", JSON.stringify({ preferiti: [`/azienda/ordini/${ORDINE}`], recenti: [] }));
  s.errore = true;
  const { unmount } = render(albero());
  expect(await screen.findByRole("link", { name: "Commessa" })).toBeInTheDocument();
  unmount(); qc = client(); s.errore = false; s.ordini = [];
  render(albero());
  await waitFor(() => expect(gruppo("Preferiti")).toBeNull());
});

it("sul dispositivo non finiscono nomi di clienti o commesse", async () => {
  render(albero());
  await waitFor(() => { vai(`/azienda/ordini/${ORDINE}`); expect(gruppo("Aperti di recente")).toBeInTheDocument(); });
  await screen.findByRole("link", { name: "Appartamento Giordano" });
  expect(Object.values(localStorage).join()).not.toContain("Giordano");
});

it("i preferiti messi qui si ritrovano su un altro dispositivo, e più stelle di fila sono un invio solo", async () => {
  const { unmount } = render(albero());
  fireEvent.click(stella("Magazzino")); fireEvent.click(stella("Commesse"));
  await waitFor(() => expect(s.server["u1,a1"]).toEqual(["/azienda/magazzino", "/azienda/ordini"]), { timeout: 3000 });
  expect(s.invii).toBe(1);
  unmount(); localStorage.clear(); qc = client();
  render(albero());
  await waitFor(() => expect(nomi("Preferiti")).toEqual(["Magazzino", "Commesse"]));
  expect(s.invii).toBe(1);
});

it("un preferito tolto altrove sparisce anche qui", async () => {
  localStorage.setItem("eic-menu:v1:u1:a1", '{"preferiti":["/azienda/ordini","/azienda/magazzino"],"recenti":[]}');
  s.server["u1,a1"] = ["/azienda/ordini"];
  render(albero());
  await waitFor(() => expect(nomi("Preferiti")).toEqual(["Commesse"]));
  expect(s.invii).toBe(0);
});

it("se il server non risponde i preferiti restano qui, e partono quando torna", async () => {
  s.senzaTabella = true;
  const { unmount } = render(albero());
  fireEvent.click(stella("Magazzino"));
  await new Promise((r) => setTimeout(r, 700));
  expect(nomi("Preferiti")).toEqual(["Magazzino"]);
  expect(s.invii).toBe(0);
  unmount(); qc = client(); s.senzaTabella = false; s.server["u1,a1"] = ["/azienda/ordini"];
  render(albero());
  await waitFor(() => expect(s.server["u1,a1"]).toEqual(["/azienda/magazzino"]), { timeout: 3000 });
  expect(nomi("Preferiti")).toEqual(["Magazzino"]);
});

it("«Aperti di recente» è una riga sola finché non si apre, e resta come la si lascia", async () => {
  localStorage.removeItem("eic-menu:recenti-aperti");
  const { unmount } = render(albero());
  await waitFor(() => { vai("/azienda/magazzino"); expect(gruppo("Aperti di recente")).toBeInTheDocument(); });
  const tendina = () => within(gruppo("Aperti di recente")!).getByRole("button", { name: "Aperti di recente", hidden: true });
  expect(tendina()).toHaveAttribute("aria-expanded", "false");
  expect(within(gruppo("Aperti di recente")!).queryAllByRole("link", { hidden: true })).toHaveLength(0);
  fireEvent.click(tendina());
  expect(nomi("Aperti di recente")).toEqual(["Magazzino"]);
  unmount(); render(albero());
  expect(tendina()).toHaveAttribute("aria-expanded", "true");
});

const freccia = (nome: string) => fireEvent.click(screen.getByRole("button", { name: nome }));
const ordineFinanza = () => within(screen.getByTestId("finanza")).getAllByRole("listitem", { hidden: true }).map((x) => x.textContent);

it("preferiti e voci del menu si spostano, e si ritrovano nello stesso ordine su un altro computer", async () => {
  conFinestra();
  const { unmount } = render(albero());
  fireEvent.click(stella("Magazzino")); fireEvent.click(stella("Commesse")); fireEvent.click(stella("Clienti"));
  freccia("Sposta su: Clienti");
  expect(nomi("Preferiti")).toEqual(["Magazzino", "Clienti", "Commesse"]);
  freccia("Voci di Finanza");
  freccia("Sposta su: Scadenzario");
  expect(ordineFinanza().slice(0, 2)).toEqual(["Scadenzario", "Fatture"]);
  await waitFor(() => expect(s.ordini_menu["u1,a1"]).toContain("/azienda/scadenzario"), { timeout: 3000 });
  unmount(); localStorage.clear(); qc = client();
  render(albero());
  await waitFor(() => expect(nomi("Preferiti")).toEqual(["Magazzino", "Clienti", "Commesse"]));
  expect(ordineFinanza().slice(0, 2)).toEqual(["Scadenzario", "Fatture"]);
});

it("si può tornare all'ordine iniziale, senza perdere i preferiti", () => {
  conFinestra();
  render(albero());
  const prima = ordineFinanza();
  fireEvent.click(stella("Magazzino"));
  expect(screen.getByRole("button", { name: "Torna all'ordine iniziale" })).toBeDisabled();
  freccia("Voci di Finanza"); freccia("Sposta giù: Fatture"); freccia("Sposta giù: Contabilità");
  expect(ordineFinanza()).not.toEqual(prima);
  freccia("Torna all'ordine iniziale");
  expect(ordineFinanza()).toEqual(prima);
  expect(nomi("Preferiti")).toEqual(["Magazzino"]);
});
