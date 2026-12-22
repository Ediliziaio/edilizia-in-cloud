/**
 * Telefonia: chi può comprare, cosa costa e cosa succede quando qualcosa va storto (10/10/2026, rifatta il 22/12/2026).
 *
 * Le risposte del fornitore sono finte ma hanno la forma vera di Telnyx (`cost_information`, `features: [{ name }]`): la
 * prova di prima ne usava una inventata, e così nessuno si era accorto che il prezzo non compariva mai e che la conferma
 * si rompeva. NON si è toccato chi può comprare, rilasciare e importare (telefoniaSoloAdminRestoSeguePermesso).
 */
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Risposta = { data: unknown; error: unknown };
const stato = vi.hoisted(() => ({
  admin: true,
  compliance: "approvato" as string,
  numeri: [] as Array<Record<string, unknown>>,
  numeriAi: [] as Array<Record<string, unknown>> | "errore",
  consuntivo: null as unknown,
  risultati: [] as unknown[],
  /** Tabelle su cui scrivere fallisce, o non tocca nessuna riga. */
  rifiuta: new Set<string>(),
  zeroRighe: new Set<string>(),
  funzioneKo: null as null | { status?: number; error: string },
  scritture: [] as Array<{ tabella: string; op: string; dati: Record<string, unknown> }>,
  chiamate: [] as Array<{ nome: string; body: Record<string, unknown> }>,
}));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }));

vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "azienda-1" }, role: "company_admin" }) }));
vi.mock("@/hooks/useEffectiveCompanyId", () => ({ useEffectiveCompanyId: () => "azienda-1" }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ isAdmin: stato.admin }) }));
vi.mock("sonner", () => ({ toast }));
vi.mock("@/integrations/supabase/client", () => {
  const catena = (tabella: string): unknown => {
    let scrittura = false;
    const risposta = (): Risposta => {
      if (scrittura) {
        if (stato.rifiuta.has(tabella)) return { data: null, error: { message: "rifiutato" } };
        return { data: stato.zeroRighe.has(tabella) ? [] : [{ id: "x" }], error: null };
      }
      if (tabella === "company_telephony_compliance") {
        if (stato.compliance === "errore") return { data: null, error: { message: "boom" } };
        return { data: stato.compliance === "assente" ? null : { stato: stato.compliance, ragione_sociale: "Edile Srl", note_revisione: "Visura scaduta" }, error: null };
      }
      if (tabella === "companies") {
        return { data: { name: "Edile", business_name: "Edile Rossi Srl", vat_number: "IT0123", fiscal_code: null, email: "a@b.it", legal_address: "Via Roma 12", legal_city: "Milano", legal_postal_code: "20100", legal_province: "MI" }, error: null };
      }
      if (tabella === "virtual_phone_numbers") return { data: stato.numeri, error: null };
      if (tabella === "ai_phone_numbers_v2") return stato.numeriAi === "errore" ? { data: null, error: { message: "boom" } } : { data: stato.numeriAi, error: null };
      return { data: [], error: null };
    };
    const proxy: unknown = new Proxy({}, {
      get(_t, metodo: string) {
        if (metodo === "then") return (ok: (v: unknown) => unknown, ko: (e: unknown) => unknown) => Promise.resolve(risposta()).then(ok, ko);
        return (dati: Record<string, unknown>) => {
          if (["insert", "update", "upsert"].includes(metodo)) {
            scrittura = true;
            stato.scritture.push({ tabella, op: metodo, dati });
          }
          return proxy;
        };
      },
    });
    return proxy;
  };
  return {
    supabase: {
      from: catena,
      rpc: async (): Promise<Risposta> => ({ data: stato.consuntivo, error: null }),
      functions: {
        invoke: async (nome: string, { body }: { body: Record<string, unknown> }): Promise<Risposta> => {
          stato.chiamate.push({ nome, body });
          if (stato.funzioneKo) {
            const { status, error } = stato.funzioneKo;
            return { data: null, error: { message: "Edge Function returned a non-2xx status code", context: { status, json: async () => ({ error }) } } };
          }
          if (body.action === "list_available_numbers") return { data: { numbers: stato.risultati }, error: null };
          return { data: { order: { phone_numbers: [{ id: "t9" }] } }, error: null };
        },
      },
    },
  };
});

import SettingsPhoneNumbers from "@/pages/azienda/settings/SettingsPhoneNumbers";
import { leggiNumeroDisponibile } from "@/lib/telefonia/numeri";

const nbsp = (testo: string | null) => (testo ?? "").replace(/\u00a0/g, " ");

function monta(indirizzo = "/") {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[indirizzo]}>
        <SettingsPhoneNumbers />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const DEL_FORNITORE = {
  record_type: "available_phone_number", phone_number: "+39067654321",
  cost_information: { upfront_cost: "1.00", monthly_cost: "12.00", currency: "USD" },
  features: [{ name: "sms" }, { name: "voice" }],
};
const numero = (extra: Record<string, unknown> = {}) => ({
  id: "n1", phone_number: "+39 02 1234567", friendly_name: "Reception", capabilities: { sms: true, voice: true },
  monthly_cost_eur: 12, telnyx_phone_id: "t1", ...extra,
});

beforeEach(() => {
  Object.assign(stato, { admin: true, compliance: "approvato", numeri: [numero()], numeriAi: [], consuntivo: null, risultati: [DEL_FORNITORE], funzioneKo: null });
  stato.rifiuta.clear();
  stato.zeroRighe.clear();
  stato.scritture.length = 0;
  stato.chiamate.length = 0;
  Object.values(toast).forEach((f) => f.mockReset());
});
afterEach(() => cleanup());

const sezione = (nome: string) => screen.getByRole("heading", { level: 2, name: nome }).closest("section") as HTMLElement;
const primaDi = (a: HTMLElement, b: HTMLElement) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

async function cerca() {
  monta();
  const acquista = await screen.findByRole("button", { name: "Acquista un numero" });
  await waitFor(() => expect(acquista).toBeEnabled());
  fireEvent.click(acquista);
  const finestra = await screen.findByRole("dialog");
  fireEvent.click(within(finestra).getByRole("button", { name: "Cerca" }));
  return finestra;
}
async function compra() {
  const finestra = await cerca();
  fireEvent.click(await within(finestra).findByRole("button", { name: /\+39067654321/ }));
  fireEvent.click(within(finestra).getByRole("button", { name: "Conferma l'acquisto" }));
}

describe("i dati per comprare", () => {
  it("da compilare: «Acquista» è spento, si dice perché, e i dati stanno in cima, chiusi", async () => {
    stato.compliance = "da_compilare";
    monta();
    await screen.findByRole("heading", { level: 2, name: "Dati per comprare un numero" });
    expect(screen.getByRole("button", { name: "Acquista un numero" })).toBeDisabled();
    expect(screen.getByText("Per comprare un numero servono prima i dati dell'azienda, approvati.")).toBeTruthy();
    expect(primaDi(sezione("Dati per comprare un numero"), sezione("Numeri aziendali (SMS e voce)"))).toBe(true);
    expect(screen.queryByLabelText("Ragione sociale *")).toBeNull();
    fireEvent.click(await screen.findByRole("button", { name: "Compila" }));
    expect(await screen.findByLabelText("Ragione sociale *")).toHaveValue("Edile Srl");
  });

  it("dal rimando «#dati-normativi» si arriva col modulo già aperto", async () => {
    stato.compliance = "da_compilare";
    monta("/#dati-normativi");
    expect(await screen.findByLabelText("Ragione sociale *")).toBeTruthy();
  });

  it("la prima volta parte da quello che c'è nel Profilo aziendale", async () => {
    stato.compliance = "assente";
    monta("/#dati-normativi");
    expect(await screen.findByLabelText("Ragione sociale *")).toHaveValue("Edile Rossi Srl");
    expect(screen.getByLabelText("Partita IVA *")).toHaveValue("IT0123");
    expect(screen.getByLabelText("Civico")).toHaveValue("12");
    expect(screen.getByLabelText("Città *")).toHaveValue("Milano");
  });

  it("salvare la bozza non riscrive lo stato della revisione", async () => {
    stato.compliance = "rifiutato";
    monta("/#dati-normativi");
    fireEvent.change(await screen.findByLabelText("Città *"), { target: { value: "Roma" } });
    fireEvent.click(screen.getByRole("button", { name: "Salva bozza" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Salvato"));
    const { dati } = stato.scritture[0];
    expect(dati.citta).toBe("Roma");
    expect(dati).not.toHaveProperty("stato");
    expect(dati).not.toHaveProperty("note_revisione");
  });

  it("approvati, scendono in fondo e «Acquista» è acceso", async () => {
    monta();
    await waitFor(() => expect(screen.getByRole("button", { name: "Acquista un numero" })).toBeEnabled());
    expect(primaDi(sezione("Numeri aziendali (SMS e voce)"), sezione("Dati per comprare un numero"))).toBe(true);
  });

  it("se non si leggono non dice «servono i dati»: dice che non riesce a controllare", async () => {
    stato.compliance = "errore";
    monta();
    expect(await screen.findByText(/Non riesco a controllare i dati normativi/)).toBeTruthy();
    expect(screen.queryByText(/servono prima i dati/)).toBeNull();
  });

  it("chi non amministra non vede dati, acquisto, cestino né «Aggiungi»", async () => {
    stato.admin = false;
    stato.compliance = "da_compilare";
    monta();
    await screen.findByText("Reception");
    for (const nome of ["Acquista un numero", /Rilascia il numero/, "Aggiungi i numeri che hai già", "Compila"]) {
      expect(screen.queryByRole("button", { name: nome })).toBeNull();
    }
    expect(screen.queryByText("Dati per comprare un numero")).toBeNull();
  });
});

describe("comprare", () => {
  it("legge il prezzo e le funzioni come li manda il fornitore, e quelli di prima", () => {
    expect(leggiNumeroDisponibile(DEL_FORNITORE)).toEqual({ numero: "+39067654321", tipo: "local", funzioni: ["sms", "voice"], costo: { importo: 12, valuta: "USD" } });
    expect(leggiNumeroDisponibile({ phone_number: "+1", features: ["sms"], monthly_cost: { amount: "3", currency: "EUR" } }))
      .toMatchObject({ funzioni: ["sms"], costo: { importo: 3, valuta: "EUR" } });
    expect(leggiNumeroDisponibile({ phone_number: "+1" })?.costo).toBeNull();
    expect(leggiNumeroDisponibile({})).toBeNull();
  });

  it("mostra prezzo e funzioni nell'elenco e nella conferma, e registra SMS e voce", async () => {
    const finestra = await cerca();
    const risultato = await within(finestra).findByRole("button", { name: /\+39067654321/ });
    expect(nbsp(risultato.textContent)).toContain("SMS · Voce · 12,00 USD al mese");
    fireEvent.click(risultato);
    expect(nbsp(finestra.textContent)).toContain("12,00 USD al mese");
    fireEvent.click(within(finestra).getByRole("button", { name: "Conferma l'acquisto" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Numero acquistato"));
    expect(stato.scritture[0]).toMatchObject({ tabella: "virtual_phone_numbers", dati: { capabilities: { sms: true, voice: true }, telnyx_phone_id: "t9" } });
    // Dodici dollari non sono dodici euro.
    expect(stato.scritture[0].dati.monthly_cost_eur).toBeNull();
  });

  it("comprato ma non registrato: dice di non ricomprarlo", async () => {
    stato.rifiuta.add("virtual_phone_numbers");
    await compra();
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringContaining("Non ricomprarlo")));
    expect(toast.success).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("compra per l'azienda aperta nella pagina", async () => {
    await compra();
    await waitFor(() => expect(toast.success).toHaveBeenCalled());
    expect(stato.chiamate.at(-1)?.body).toMatchObject({ action: "buy_number", company_id: "azienda-1" });
  });

  it("senza risposta non si sa se è comprato: dice di non ricomprarlo, invece di far controllare l'elenco", async () => {
    const finestra = await cerca();
    fireEvent.click(await within(finestra).findByRole("button", { name: /\+39067654321/ }));
    stato.funzioneKo = { error: "Failed to send a request" };
    fireEvent.click(within(finestra).getByRole("button", { name: "Conferma l'acquisto" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringContaining("non ricomprare il numero")));
    expect(stato.scritture).toHaveLength(0);
  });

  it("se la ricerca non riesce non dice «nessun numero», e l'errore non è in inglese", async () => {
    stato.funzioneKo = { status: 500, error: "Telnyx API error 500: boom" };
    const finestra = await cerca();
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(toast.error.mock.calls[0][0]).not.toMatch(/Telnyx|Edge Function/);
    expect(within(finestra).queryByText(/Nessun numero trovato/)).toBeNull();
    expect(within(finestra).getByRole("button", { name: "Cerca" })).toBeTruthy();
  });
});

describe("i numeri dell'azienda", () => {
  it("una riga con nome, funzioni e costo; il cestino da 44 px sul telefono dice quale numero", async () => {
    monta();
    const riga = (await screen.findByText("Reception")).closest("[data-numero]") as HTMLElement;
    expect(nbsp(riga.textContent)).toContain("SMS · Voce · 12,00 € al mese");
    expect(within(riga).getByRole("button", { name: "Rilascia il numero +39 02 1234567" }).className).toMatch(/max-md:h-11/);
  });

  const rilascia = async () => {
    monta();
    await screen.findByText("Reception");
    if (Array.isArray(stato.numeriAi) && stato.numeriAi.length) await screen.findByText("Collegato");
    fireEvent.click(screen.getByRole("button", { name: /Rilascia il numero/ }));
    const finestra = await screen.findByRole("alertdialog");
    const testo = finestra.textContent;
    fireEvent.click(within(finestra).getByRole("button", { name: "Rilascia il numero" }));
    return testo;
  };

  it("rilasciandolo si spegne anche fra i numeri delle chiamate AI, e prima lo dice", async () => {
    stato.numeriAi = [{ id: "a1", numero: "+39021234567", nome_etichetta: null, agent_id: "g1", elevenlabs_phone_id: "e1", attivo: true }];
    const testo = await rilascia();
    expect(testo).toContain("Lo usa anche un agente AI, che smetterà di rispondere.");
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Numero rilasciato"));
    expect(stato.scritture.map((w) => w.tabella)).toEqual(["virtual_phone_numbers", "ai_phone_numbers_v2"]);
  });

  it("senza riferimento del fornitore non finge di averlo disdetto: il canone continuerebbe", async () => {
    stato.numeri = [numero({ telnyx_phone_id: null })];
    await rilascia();
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringContaining("non si può disdire da qui")));
    expect(stato.scritture).toHaveLength(0);
    expect(stato.chiamate).toHaveLength(0);
  });

  it("disdetto ma rimasto nell'elenco: lo dice", async () => {
    stato.zeroRighe.add("virtual_phone_numbers");
    await rilascia();
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringContaining("qui risulta ancora")));
  });
});

describe("chiamate AI e consuntivo", () => {
  it("se i numeri non si leggono non dice «nessun numero», e non lascia aggiungere doppioni", async () => {
    stato.numeriAi = "errore";
    monta();
    await within(await screen.findByRole("region", { name: "Numeri per chiamate AI (voce)" })).findByText(/Non riesco a leggere/);
    expect(screen.queryByText("Nessun numero per le chiamate AI.")).toBeNull();
    expect(screen.getByRole("button", { name: "Aggiungi i numeri che hai già" })).toBeDisabled();
    // Senza sapere se lo usa un agente AI, rilasciarlo lo lascerebbe «Collegato» lì.
    expect(screen.getByRole("button", { name: /Rilascia il numero/ })).toBeDisabled();
  });

  it("il consuntivo c'è solo con almeno una chiamata, con gli euro all'italiana", async () => {
    monta();
    await screen.findByText("Reception");
    expect(screen.queryByText("Consuntivo chiamate")).toBeNull();
    cleanup();
    stato.consuntivo = { chiamate: 4, minuti: 18, costo_cliente: 12.5, costo_wholesale: null, margine: null };
    monta();
    expect(nbsp((await screen.findByText(/12,50/)).textContent)).toBe("12,50 €");
  });
});
