import type { ReactElement } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { F24Consulente } from "@/pages/azienda/personale/tabs/F24Consulente";
import { TabCedolini } from "@/pages/azienda/personale/tabs/TabCedolini";

type Esito = { data?: unknown; error?: { code: string; message: string } };
const stato = vi.hoisted(() => ({
  versamenti: [] as Record<string, unknown>[], scadenze: [] as Record<string, unknown>[], documenti: [] as Record<string, unknown>[],
  permessi: { isAdmin: true, canViewBilling: true, solaLettura: false, isLoading: false },
  controllo: {} as Esito, conferma: {} as Esito, chiamate: [] as { nome: string; args: Record<string, unknown> }[],
  allaConferma: (): void => undefined,
}));
const avvisi = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() }));
vi.mock("sonner", () => ({ toast: avvisi }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "azienda", name: "Impresa di prova" }, userRoles: [] as string[] }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => stato.permessi }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (tabella: string) => {
      const righe = () => ({ f24_versamenti: stato.versamenti, scadenze: stato.scadenze, hr_paghe_documenti: stato.documenti }[tabella] ?? []);
      let da = 0;
      const q: Record<string, unknown> = { then: (ok: (r: unknown) => unknown) => Promise.resolve({ data: righe().slice(da), error: null }).then(ok) };
      for (const m of ["select", "eq", "in", "is", "order", "abortSignal", "neq", "not", "gte", "lte", "limit"]) q[m] = () => q;
      q.range = (inizio: number) => { da = inizio; return q; };
      q.maybeSingle = async () => ({ data: null as null, error: null as null });
      return q;
    },
    rpc: async (nome: string, args: Record<string, unknown>): Promise<Esito> => {
      stato.chiamate.push({ nome, args });
      if (nome !== "paghe_togli_f24") return { data: [] as unknown[], error: null as null };
      if (args.p_conferma) stato.allaConferma();
      return { data: null, error: null, ...(args.p_conferma ? stato.conferma : stato.controllo) };
    },
  },
}));

const scadenza = { descrizione: "F24 settembre 2026 — erario, INPS", importo: 520, scade: "2026-10-16", pagata: false };
const risposta = (extra: Record<string, unknown> = {}): Esito => ({ data: { tolto: false, scadenza, prima_nota: null, aveva_sostituito: 0, ...extra } });
const togliere = () => stato.chiamate.filter((c) => c.nome === "paghe_togli_f24").map((c) => c.args);
const cornice = (figlio: ReactElement) => render(
  <MemoryRouter><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{figlio}</QueryClientProvider></MemoryRouter>,
);
async function apri(puoTogliere = true) {
  cornice(<F24Consulente companyId="azienda" anno="2026" mese="9" puoTogliere={puoTogliere} />);
  await screen.findByText(/F24 settembre 2026/);
  if (!puoTogliere) return null;
  fireEvent.click(screen.getByRole("button", { name: "Togli questo F24: settembre 2026" }));
  return screen.findByRole("alertdialog");
}

beforeEach(() => {
  Object.assign(stato, {
    versamenti: [{
      id: "v1", documento_id: "d1", scadenza_id: "s1", anno: 2026, mese: 9, data_versamento: "2026-10-16", totale_debiti: 520, totale_crediti: 0,
      saldo: 520, ritenute_cedolini: 100, erario_ritenute: 100, quadra_cedolini: true, quadra_letto: true, avvisi: [],
    }],
    scadenze: [{ id: "s1", status: "da_pagare", paid_date: null }], documenti: [],
    permessi: { isAdmin: true, canViewBilling: true, solaLettura: false, isLoading: false },
    controllo: risposta(), conferma: { data: { tolto: true } }, chiamate: [], allaConferma: (): void => undefined,
  });
  Object.values(avvisi).forEach((f) => f.mockClear());
});
afterEach(cleanup);

it("prima dice che cosa succede, e finché non si conferma non toglie niente", async () => {
  const finestra = (await apri())!;
  expect(within(finestra).getByRole("heading").textContent).toBe("Togliere l'F24 di settembre 2026?");
  await waitFor(() => expect(finestra.textContent).toMatch(/La scadenza di 520,00\s€ del 16\/10\/2026 sparisce dallo Scadenzario e l'importo esce da costi e prima nota\. Il PDF resta in archivio/));
  expect(finestra.textContent).not.toContain("un altro F24");
  fireEvent.click(within(finestra).getByRole("button", { name: "Lascia così" }));
  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  // Chi usa la tastiera torna dov'era.
  await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Togli questo F24: settembre 2026" })));
  expect(togliere()).toEqual([{ p_company: "azienda", p_versamento: "v1", p_conferma: false }]);
  // Aprire la finestra non apre anche la riga.
  expect(screen.queryByText(/Debiti/)).toBeNull();
});

it("alla conferma lo toglie, lo dice e la riga sparisce", async () => {
  stato.allaConferma = () => { stato.versamenti = []; };
  const finestra = (await apri())!;
  const togli = within(finestra).getByRole("button", { name: "Togli questo F24" });
  // Prima della risposta non si può ancora confermare.
  expect(togli).toBeDisabled();
  await waitFor(() => expect(togli).toBeEnabled());
  fireEvent.click(togli);
  await waitFor(() => expect(avvisi.success).toHaveBeenCalledExactlyOnceWith("F24 di settembre 2026 tolto: il PDF resta in archivio."));
  await waitFor(() => expect(screen.queryByText(/F24 settembre 2026/)).toBeNull());
  expect(screen.queryByRole("alertdialog")).toBeNull();
  // Un controllo e una conferma: tolto l'F24 non si richiede più niente su di lui.
  expect(togliere().map((a) => a.p_conferma)).toEqual([false, true]);
});

it("se è pagato non lo toglie: porta nello Scadenzario sulla sua scadenza", async () => {
  stato.controllo = risposta({ scadenza: { ...scadenza, pagata: true } });
  const finestra = (await apri())!;
  const link = await within(finestra).findByRole("link", { name: "Apri lo Scadenzario" });
  expect(within(finestra).getByRole("heading").textContent).toBe("Prima di togliere l'F24 di settembre 2026");
  expect(finestra.textContent).toContain("Risulta pagato: togli prima il pagamento dallo Scadenzario.");
  const url = new URL(link.getAttribute("href")!, "https://prova.test");
  expect([url.pathname, Object.fromEntries(url.searchParams)]).toEqual(["/azienda/scadenzario", { periodo: "anno", anno: "2026", cerca: scadenza.descrizione }]);
  expect(within(finestra).queryByRole("button", { name: "Togli questo F24" })).toBeNull();
  expect(within(finestra).queryByRole("link", { name: "Apri la contabilità" })).toBeNull();
  expect(within(finestra).getByRole("button", { name: "Chiudi" })).toBeEnabled();
});

it("se la prima nota del mese è registrata dice quale scrittura stornare e porta lì", async () => {
  stato.controllo = risposta({ prima_nota: { causale: "Prima nota paghe", data: "2026-09-30", esercizio: 2026 } });
  const finestra = (await apri())!;
  const link = await within(finestra).findByRole("link", { name: "Apri la contabilità" });
  expect(finestra.textContent).toContain("storna prima la scrittura «Prima nota paghe» del 30/09/2026.");
  expect(finestra.textContent).not.toContain("Risulta pagato");
  const url = new URL(link.getAttribute("href")!, "https://prova.test");
  expect([url.pathname, Object.fromEntries(url.searchParams)]).toEqual(["/azienda/contabilita-generale", { vista: "scritture", anno: "2026", cg_mese: "09", cg_cerca: "Prima nota paghe" }]);
  expect(within(finestra).queryByRole("button", { name: "Togli questo F24" })).toBeNull();
});

it("pagato e registrato: i passi da fare si vedono tutti insieme", async () => {
  stato.controllo = risposta({ scadenza: { ...scadenza, pagata: true }, prima_nota: { causale: "Prima nota paghe", data: "2026-09-30", esercizio: 2026 } });
  const finestra = (await apri())!;
  await within(finestra).findByRole("link", { name: "Apri la contabilità" });
  expect(within(finestra).getByRole("link", { name: "Apri lo Scadenzario" })).toBeTruthy();
  expect(finestra.textContent).toContain("Poi torna qui e toglilo.");
});

it("senza scadenza da pagare, o se aveva preso il posto di un altro, lo dice", async () => {
  stato.controllo = risposta({ scadenza: null, aveva_sostituito: 1 });
  const finestra = (await apri())!;
  await waitFor(() => expect(finestra.textContent).toContain("Non ha una scadenza da pagare: esce solo da costi e prima nota."));
  expect(finestra.textContent).toContain("Aveva preso il posto di un altro F24, che non torna da solo");
  expect(within(finestra).getByRole("button", { name: "Togli questo F24" })).toBeEnabled();
});

it("pagato mentre la finestra era aperta: dice il motivo e mostra il passo da fare", async () => {
  const motivo = "Questo F24 risulta pagato: togli prima il pagamento dallo Scadenzario";
  stato.conferma = { error: { code: "P0001", message: motivo } };
  stato.allaConferma = () => { stato.controllo = risposta({ scadenza: { ...scadenza, pagata: true } }); };
  const finestra = (await apri())!;
  const togli = within(finestra).getByRole("button", { name: "Togli questo F24" });
  await waitFor(() => expect(togli).toBeEnabled());
  fireEvent.click(togli);
  await waitFor(() => expect(avvisi.error).toHaveBeenCalledExactlyOnceWith(motivo));
  expect(await screen.findByRole("link", { name: "Apri lo Scadenzario" })).toBeTruthy();
  expect(avvisi.success).not.toHaveBeenCalled();
});

it("se il controllo non riesce non si toglie alla cieca, e i messaggi tecnici non arrivano a chi legge", async () => {
  stato.controllo = { error: { code: "57014", message: "canceling statement due to statement timeout" } };
  const finestra = (await apri())!;
  expect((await within(finestra).findByRole("alert")).textContent).toBe("Non riesco a controllare se si può togliere.");
  expect(within(finestra).queryByRole("button", { name: "Togli questo F24" })).toBeNull();
  stato.controllo = risposta();
  fireEvent.click(within(finestra).getByRole("button", { name: "Riprova" }));
  await waitFor(() => expect(within(finestra).getByRole("button", { name: "Togli questo F24" })).toBeEnabled());
  stato.conferma = { error: { code: "XX000", message: "errore interno" } };
  fireEvent.click(within(finestra).getByRole("button", { name: "Togli questo F24" }));
  await waitFor(() => expect(avvisi.error).toHaveBeenCalledExactlyOnceWith("Non sono riuscito a togliere l'F24. Riprova tra poco."));
});

it("il comando c'è solo per chi può caricare gli F24", async () => {
  const vede = async (permessi: Partial<typeof stato.permessi>) => {
    stato.permessi = { isAdmin: true, canViewBilling: true, solaLettura: false, isLoading: false, ...permessi };
    cornice(<TabCedolini annoIniziale="2026" meseIniziale="9" />);
    fireEvent.click(screen.getByRole("button", { name: "F24 e Cassa Edile" }));
    await screen.findByText(/F24 settembre 2026/);
    const quanti = screen.queryAllByRole("button", { name: /^Togli questo F24/ }).length;
    cleanup();
    return quanti;
  };
  expect(await vede({})).toBe(1);
  expect(await vede({ isAdmin: false })).toBe(0);
  expect(await vede({ solaLettura: true })).toBe(0);
});

it("in archivio il PDF tolto si riconosce, e così quello che non è nello Scadenzario", async () => {
  const f24 = (id: string, dati: Record<string, unknown>) => ({ id, tipo: "f24", per_dipendente: false, titolo: "F24", anno: 2026, mese: 9, dati });
  stato.documenti = [
    f24("a", { f24: {}, f24_versamento_id: "v1" }),
    f24("b", { f24: {}, f24_tolto: { nome: "Persona Prova", il: "2026-10-05T09:00:00Z" } }),
    f24("c", { f24: {} }),
    f24("d", {}),
  ];
  cornice(<TabCedolini annoIniziale="2026" meseIniziale="9" />);
  const tolto = await screen.findByRole("button", { name: /Settembre · tolto$/ });
  expect(tolto.getAttribute("title")).toBe("F24 · Tolto il 05/10/26 · Persona Prova");
  const fuori = screen.getByRole("button", { name: /Settembre · non registrato$/ });
  expect(fuori.getAttribute("title")).toContain("Non è nello Scadenzario: se serve, caricalo di nuovo.");
  // Quello registrato, e quello che non si è mai riusciti a leggere, restano come prima.
  expect(screen.getAllByRole("button", { name: /Settembre$/ })).toHaveLength(2);
});
