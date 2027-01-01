/**
 * La connessione cade mentre si crea il contratto della ditta: il database l'ha scritto, la risposta non arriva.
 * Riprovando non deve nascere un secondo contratto, né una seconda scheda della ditta.
 */
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AffidaContrattoDialog } from "@/components/orders/AffidaContrattoDialog";
import { chiaveAffidamenti } from "@/lib/subappaltatori/affidamentiCommessa";
import { stessoElenco } from "@/lib/subappaltatori/affidaEContratto";

type Riga = Record<string, unknown>;
const finto = vi.hoisted(() => ({
  tabelle: {} as Record<string, Array<Record<string, unknown>>>,
  /** "persa": scrive e poi cade; "rifiutata": non scrive. */
  esitoContratto: "ok" as "ok" | "persa" | "rifiutata",
  /** Dopo la caduta, quante riletture dei contratti falliscono. */
  letturePerse: 0,
  rpc: vi.fn(),
  toastErrore: vi.fn(),
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), warning: vi.fn(), info: vi.fn(), error: finto.toastErrore } }));
vi.mock("@/integrations/supabase/client", () => {
  const from = (nome: string) => {
    const filtri: Array<[string, unknown]> = [];
    let inserita: Riga | null = null, cancella = false;
    const esegui = (uno: boolean): { data: unknown; error: { message: string; code?: string } | null } => {
      const righe = (finto.tabelle[nome] ??= []);
      if (inserita) {
        const riga: Riga = { id: `${nome}-${righe.length + 1}`, ...inserita };
        if (righe.some((r) => r.id === riga.id)) return { data: null, error: { message: "duplicate key", code: "23505" } };
        if (nome === "contratti_subappalto" && finto.esitoContratto === "rifiutata") return { data: null, error: { message: "Contratto rifiutato." } };
        righe.push(JSON.parse(JSON.stringify(riga)));
        if (nome === "contratti_subappalto" && finto.esitoContratto === "persa") return { data: null, error: { message: "Failed to fetch" } };
        return { data: riga, error: null };
      }
      if (nome === "contratti_subappalto" && filtri.some(([c]) => c === "id") && finto.letturePerse > 0) {
        finto.letturePerse--;
        return { data: null, error: { message: "Failed to fetch" } };
      }
      const trovate = righe.filter((r) => filtri.every(([c, v]) => r[c] === v));
      if (cancella) { finto.tabelle[nome] = righe.filter((r) => !trovate.includes(r)); return { data: null, error: null }; }
      return { data: uno ? trovate[0] ?? null : trovate, error: null };
    };
    const q: Record<string, unknown> = {
      select: () => q, order: () => q, range: () => q, limit: () => q, in: () => q, is: () => q,
      eq: (c: string, v: unknown) => { filtri.push([c, v]); return q; },
      insert: (r: Riga) => { inserita = r; return q; },
      delete: () => { cancella = true; return q; },
      single: async () => esegui(true), maybeSingle: async () => esegui(true),
      then: (ok: (r: unknown) => unknown, ko?: (e: unknown) => unknown) => Promise.resolve(esegui(false)).then(ok, ko),
    };
    return q;
  };
  return { supabase: { from, rpc: finto.rpc, functions: { invoke: vi.fn(async () => ({ data: {}, error: null })) } } };
});
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "u" }, effectiveCompany: { id: "c" } }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ canEditSettingsPricing: false, canViewOrderAmounts: true, canViewMargins: true }) }));
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => false }));

beforeEach(() => {
  finto.esitoContratto = "ok"; finto.letturePerse = 0; finto.toastErrore.mockClear();
  finto.tabelle = {
    orders: [{ id: "o", company_id: "c", order_code: "C-1" }],
    subappaltatori: [{ id: "d", company_id: "c", ragione_sociale: "Rossi" }],
    subappalto_affidamenti: [], contratti_subappalto: [], subappaltatori_sicurezza: [],
  };
  finto.rpc.mockImplementation(async (nome: string, dati: { p_voci?: Array<{ voce_id: string; quantita: number }>; p_id?: string; p_quantita?: number }) => {
    const quote = finto.tabelle.subappalto_affidamenti;
    if (nome === "affida_voci") for (const v of dati.p_voci!) {
      const gia = quote.find((q) => q.voce_id === v.voce_id);
      if (gia) gia.quantita = Number(gia.quantita) + v.quantita;
      else quote.push({ id: `q-${v.voce_id}`, order_id: "o", voce_id: v.voce_id, subappaltatore_id: "d", attivita: "", quantita: v.quantita, prezzo_unitario: null, origine_prezzo: "manuale", comprende: "posa", stato: "bozza", contratto_id: null });
    }
    if (nome === "affidamento_modifica") quote.find((q) => q.id === dati.p_id)!.quantita = dati.p_quantita;
    return { data: [], error: null };
  });
});
afterEach(cleanup);

async function apri() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  qc.setQueryData(chiaveAffidamenti("o"), []);
  const salvato = vi.fn();
  render(<MemoryRouter><QueryClientProvider client={qc}><AffidaContrattoDialog orderId="o" companyId="c" fasi={[{ id: "f", name: "Ponteggi" }]}
    voci={[{ id: "v", phase_id: "f", descrizione: "Ponteggi", unita: "mq", quantita: 100, importo: 3000, costo_materiali: 0, costo_manodopera: 0, tariffa_id: "t" }]}
    contratti={[]} schede={[]} dittaFissa={{ id: "d", nome: "Rossi" }} onChiudi={vi.fn()} onFatto={vi.fn()} onContrattoSalvato={salvato} />
  </QueryClientProvider></MemoryRouter>);
  const spunta = await screen.findByRole("checkbox", { name: "Scegli Ponteggi" });
  if (spunta.getAttribute("aria-checked") !== "true" && !(spunta as HTMLInputElement).checked) fireEvent.click(spunta);
  fireEvent.change(screen.getByLabelText("Prezzo di Ponteggi"), { target: { value: "22" } });
  return salvato;
}
const crea = async () => {
  const b = await screen.findByRole("button", { name: /bozza/i });
  await waitFor(() => expect(b).toBeEnabled());
  fireEvent.click(b);
};
const contratti = () => finto.tabelle.contratti_subappalto;

it("risposta persa: si controlla e si va avanti con il contratto già creato", async () => {
  finto.esitoContratto = "persa";
  const salvato = await apri();
  await crea();
  await waitFor(() => expect(salvato).toHaveBeenCalledWith(contratti()[0].id));
  expect(contratti()).toHaveLength(1);
  expect(finto.toastErrore).not.toHaveBeenCalled();
});

it("risposta persa e connessione giù: lo dice, e riprovando resta un contratto solo", async () => {
  finto.esitoContratto = "persa"; finto.letturePerse = 1;
  const salvato = await apri();
  await crea();
  await waitFor(() => expect(finto.toastErrore).toHaveBeenCalledWith(expect.stringContaining("non si crea un doppione")));
  expect(salvato).not.toHaveBeenCalled();
  await crea();
  await waitFor(() => expect(salvato).toHaveBeenCalledWith(contratti()[0].id));
  expect(contratti()).toHaveLength(1);
  expect(finto.tabelle.subappaltatori_sicurezza).toHaveLength(1);
});

it("contratto rifiutato davvero: niente scheda orfana, e riprovando la quantità non raddoppia", async () => {
  finto.esitoContratto = "rifiutata";
  const salvato = await apri();
  await crea();
  await waitFor(() => expect(finto.toastErrore).toHaveBeenCalled());
  expect(contratti()).toHaveLength(0);
  expect(finto.tabelle.subappaltatori_sicurezza).toHaveLength(0);
  finto.esitoContratto = "ok";
  await crea();
  await waitFor(() => expect(salvato).toHaveBeenCalled());
  expect(contratti()).toHaveLength(1);
  expect(finto.tabelle.subappalto_affidamenti.map((q) => q.quantita)).toEqual([100]);
});

it("lo stesso elenco si riconosce anche coi campi in un altro ordine", () => {
  expect(stessoElenco([{ a: 1, b: null, c: undefined }], [{ b: null, a: 1 }])).toBe(true);
  expect(stessoElenco([{ a: 1 }], [{ a: 2 }])).toBe(false);
  expect(stessoElenco([{ a: 1 }], [{ a: 1 }, { a: 1 }])).toBe(false);
});
