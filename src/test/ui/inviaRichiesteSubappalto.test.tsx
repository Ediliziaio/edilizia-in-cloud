import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { useState } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { DitteDestinatarie } from "@/components/orders/DitteDestinatarie";
import { InviaRichiesteDialog } from "@/components/orders/InviaRichiesteDialog";
import type { TracciaInvio } from "@/lib/subappaltatori/invioRichieste";
import type { RichiestaDaLavorazioni } from "@/lib/subappaltatori/richiesteDaLavorazioni";

type Riga = Record<string, unknown>;
const s = vi.hoisted(() => ({ caselle: [] as Record<string, unknown>[], inserite: [] as Record<string, unknown>[], aggiornate: [] as [string, Record<string, unknown>][], file: 0, invia: vi.fn() }));
vi.mock("@/lib/email/inviaDaCasella", () => ({ inviaDaCasella: s.invia }));
vi.mock("@/lib/subappaltatori/richiestaOffertaPdf", () => ({ documentoRichiestaSubappalto: (r: { id: string; ditta: string }) => ({ tipo: "richiesta", numero: r.id, destinatario: { nome: r.ditta }, righe: [] as unknown[] }), fileComputoRichiesta: async () => new File(["pdf"], "r.pdf", { type: "application/pdf" }) }));
vi.mock("@/lib/subappaltatori/richiestaOffertaExcel", () => ({ fileFoglioRichiesta: async () => new File(["x"], "r.xlsx") }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {
  storage: { from: () => ({ upload: async () => { s.file++; return { error: null as null }; } }) },
  from: (tabella: string) => {
    let risposta: unknown = tabella === "v_email_oauth_connections_meta" ? s.caselle
      : tabella === "subappaltatori" ? [{ id: "alfa", email: "alfa@example.invalid" }, { id: "beta", email: null }, { id: "gamma", email: null }]
      : tabella === "subappaltatori_sicurezza" ? [{ campo_subappaltatore_id: "gamma", email: "gamma@example.invalid" }] : [];
    const q: Riga = {
      insert: (r: Riga) => { s.inserite.push(r); risposta = { id: `posta-${s.inserite.length}` }; return q; },
      update: (r: Riga) => { s.aggiornate.push([tabella, r]); risposta = tabella === "email_outbox" ? { id: "posta" } : [{ id: "x" }]; return q; },
      then: (ok: (v: unknown) => unknown) => Promise.resolve({ data: risposta, error: null }).then(ok),
    };
    for (const m of ["select", "eq", "in", "lt", "single", "maybeSingle"]) q[m] = () => q;
    return q;
  },
} }));

const richiesta = (id: string, ditta: string): RichiestaDaLavorazioni => ({ id, dittaId: id, ditta, creataIl: "2026-12-01", scadenza: "2027-01-10", periodo: { dal: null, al: null },
  righe: [{ id: "v", ambito: "v:v", fase: "Demolizioni", descrizione: "Scavo", quantita: 1, unita: "m" }] });
const tre = [richiesta("alfa", "Alfa"), richiesta("beta", "Beta"), richiesta("gamma", "Gamma")];
let tracce: Map<string, TracciaInvio>;
const segna = vi.fn(async (_id: string): Promise<void> => undefined);
const creaLink = vi.fn(async (id: string): Promise<string | null> => `https://app.example.invalid/preventivo-ditta/${id}`);
const apri = (richieste = tre) => render(<MemoryRouter><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
  <InviaRichiesteDialog richieste={richieste} azienda={{ id: "az", name: "Impresa" }} utenteId="u" tracce={tracce} creaLink={creaLink} segnaInviata={segna} onChiudi={vi.fn()} />
</QueryClientProvider></MemoryRouter>);

beforeEach(() => {
  tracce = new Map(); s.caselle = [{ id: "c1", email_address: "ufficio@example.invalid" }]; s.inserite = []; s.aggiornate = []; s.file = 0;
  creaLink.mockClear(); s.invia.mockReset().mockResolvedValue(undefined); segna.mockReset().mockResolvedValue(undefined);
});
afterEach(cleanup);

it("un messaggio per ditta, con l’email che mancava scritta lì e salvata nella sua scheda", async () => {
  apri();
  await waitFor(() => expect(screen.getByLabelText("Email di Alfa")).toHaveValue("alfa@example.invalid"));
  expect(screen.getByLabelText("Email di Gamma")).toHaveValue("gamma@example.invalid");
  const invia = screen.getByRole("button", { name: "Invia a 3 ditte" });
  expect(invia).toBeDisabled();
  expect(screen.getByText("Manca 1 email valida.")).toBeVisible();
  fireEvent.change(screen.getByLabelText("Email di Beta"), { target: { value: "beta@example.invalid" } });
  await waitFor(() => expect(invia).toBeEnabled());
  expect(s.inserite).toHaveLength(0);
  fireEvent.click(invia); fireEvent.click(invia);
  expect(await screen.findByRole("button", { name: "Fatto" })).toBeVisible();
  expect(s.inserite.map((m) => m.to_emails)).toEqual([["alfa@example.invalid"], ["beta@example.invalid"], ["gamma@example.invalid"]]);
  expect(s.inserite.every((m) => (m.cc_emails as string[]).length === 0 && (m.attachments as unknown[]).length === 2)).toBe(true);
  expect(String(s.inserite[0].body_html)).toContain("entro il 10/01/2027");
  expect(segna.mock.calls.map(([id]) => id)).toEqual(["alfa", "beta", "gamma"]);
  expect(s.aggiornate).toEqual([["subappaltatori", { email: "beta@example.invalid" }], ["subappaltatori", { email: "gamma@example.invalid" }]]);
});

it("se una non parte le altre sì, e si riprova solo quella senza ricaricare i file", async () => {
  s.invia.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error("Limite di invio raggiunto. Attendi prima di riprovare."));
  apri([tre[0], tre[2]]);
  const invia = await screen.findByRole("button", { name: "Invia a 2 ditte" });
  await waitFor(() => expect(invia).toBeEnabled());
  fireEvent.click(invia);
  expect(await screen.findByText(/Limite di invio raggiunto/)).toBeVisible();
  expect(segna).toHaveBeenCalledExactlyOnceWith("alfa");
  fireEvent.click(await screen.findByRole("button", { name: "Invia a 1 ditta" }));
  expect(await screen.findByRole("button", { name: "Fatto" })).toBeVisible();
  expect(s.inserite).toHaveLength(2);
  expect(s.file).toBe(4);
  expect(s.invia.mock.calls.map(([id]) => id)).toEqual(["posta-1", "posta-2", "posta-2"]);
});

it("email partita ma stato non aggiornato: riprovare non la rispedisce, nemmeno riaprendo il riquadro", async () => {
  segna.mockRejectedValueOnce(new Error("rete"));
  const vista = apri([tre[0]]);
  const invia = await screen.findByRole("button", { name: "Invia a 1 ditta" });
  await waitFor(() => expect(invia).toBeEnabled());
  fireEvent.click(invia);
  expect(await screen.findByText(/non viene rispedita/)).toBeVisible();
  vista.unmount();
  apri([tre[0]]);
  const ancora = await screen.findByRole("button", { name: "Invia a 1 ditta" });
  await waitFor(() => expect(ancora).toBeEnabled());
  fireEvent.click(ancora);
  expect(await screen.findByRole("button", { name: "Fatto" })).toBeVisible();
  expect(s.invia).toHaveBeenCalledTimes(1);
});

it("senza una casella collegata lo dice e non invia", async () => {
  s.caselle = [];
  apri([tre[0]]);
  expect(await screen.findByRole("link", { name: "Collega la casella" })).toHaveAttribute("href", "/azienda/impostazioni/mio-profilo?tab=email");
  expect(screen.getByRole("button", { name: "Invia a 1 ditta" })).toBeDisabled();
});

it("l’elenco delle ditte ne accetta più di una da subito e mostra email e DURC", () => {
  const cambi = vi.fn();
  function Prova() {
    const [scelte, setScelte] = useState<string[]>([]);
    return <DitteDestinatarie oggi="2026-12-26" scelte={scelte} onCambia={(x) => { setScelte(x); cambi(x); }}
      ditte={[{ id: "a", nome: "Alfa Scavi", email: "a@example.invalid", durc: "2020-01-01" }, { id: "b", nome: "Beta", email: null }]} />;
  }
  render(<Prova />);
  expect(screen.getByText("DURC scaduto")).toBeVisible();
  expect(screen.queryByText("DURC mancante")).toBeNull();
  fireEvent.click(screen.getByRole("checkbox", { name: "Alfa Scavi" }));
  fireEvent.click(screen.getByRole("checkbox", { name: "Beta" }));
  expect(cambi).toHaveBeenLastCalledWith(["a", "b"]);
  fireEvent.change(screen.getByRole("searchbox", { name: "Cerca ditta" }), { target: { value: "scavi" } });
  expect(screen.queryByRole("checkbox", { name: "Beta" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Togli Alfa Scavi" }));
  expect(cambi).toHaveBeenLastCalledWith(["b"]);
});

it("ogni email porta il link della sua ditta, e chi riprova non ne crea un altro", async () => {
  s.invia.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error("Rete assente"));
  apri([tre[0], tre[2]]);
  const invia = await screen.findByRole("button", { name: "Invia a 2 ditte" });
  await waitFor(() => expect(invia).toBeEnabled());
  expect(creaLink).not.toHaveBeenCalled();
  fireEvent.click(invia);
  fireEvent.click(await screen.findByRole("button", { name: "Invia a 1 ditta" }));
  expect(await screen.findByRole("button", { name: "Fatto" })).toBeVisible();
  expect(creaLink.mock.calls.map(([id]) => id)).toEqual(["alfa", "gamma"]);
  expect(String(s.inserite[0].body_html)).toContain("/preventivo-ditta/alfa");
  expect(String(s.inserite[1].body_html)).toContain("/preventivo-ditta/gamma");
  expect(String(s.inserite[1].body_html)).not.toContain("alfa");
});
