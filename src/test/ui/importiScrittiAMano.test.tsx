/**
 * Gli importi scritti a mano si leggono all'italiana (23/12/2026).
 *
 * Incassi, righe di proforma e DDT, bolle ricevute, canoni e prezzo del listino serramenti leggevano con
 * `Number(testo.replace(",", "."))`: «1.250» valeva 1,25 e «1.250,50» zero o niente, senza dirlo. Qui i
 * componenti sono quelli veri: si batte un tasto alla volta e si guarda cosa arriva a chi salva.
 */
import type { ReactElement } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { articoloEsempio } from "@/lib/listino/esempiListino";
import type { ContrattoManutenzione } from "@/lib/manutenzione/contratto";
import type { DocumentoFiscale } from "@/types/fatturazione";
import type { DDTRiga } from "@/hooks/useDDTRicezione";
import { battiTasti, riscrivi } from "../helpers/battiTasti";

const m = vi.hoisted(() => ({
  incasso: vi.fn(), quote: vi.fn(),
  documento: vi.fn(),
  righe: [] as unknown[], rigaCorretta: vi.fn(), righeNuove: vi.fn(),
  contratto: vi.fn(), rinnovo: vi.fn(),
  famiglie: [] as unknown[], macro: [] as unknown[], nessuno: [] as unknown[],
}));

vi.mock("@/integrations/supabase/client", () => {
  const lettura = { select: () => lettura, eq: () => lettura, order: () => Promise.resolve({ data: [], error: null }) };
  return {
    supabase: {
      rpc: (nome: string, dati: unknown) => (nome === "quote_incasso_commesse_disponibili" ? m.quote() : m.incasso(dati)),
      from: () => lettura,
    },
  };
});
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "azienda-1" } }) }));
vi.mock("@/hooks/useEffectiveCompanyId", () => ({ useEffectiveCompanyId: () => "azienda-1" }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ canViewCosts: true, solaLettura: false }) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), warning: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("@/hooks/useDocumentiFiscali", () => ({ useCreateDocumento: () => ({ mutate: m.documento, isPending: false }) }));
vi.mock("@/hooks/billing/useFatturaOrdineLink", () => ({ useLinkFatturaOrdine: () => ({ mutateAsync: vi.fn() }) }));
vi.mock("@/hooks/useDDTRicezione", () => ({
  useDDTRighe: () => ({ data: m.righe, isLoading: false, isError: false, refetch: vi.fn() }),
  useDDTRigheMutations: () => ({
    aggiungiRighe: { mutateAsync: m.righeNuove }, aggiornaRiga: { mutateAsync: m.rigaCorretta }, eliminaRiga: { mutate: vi.fn() },
  }),
}));
vi.mock("@/hooks/useAbbinamentoBolla", () => ({
  useAbbinamentoBolla: () => ({
    ordine: m.nessuno, nonInBolla: m.nessuno, ordiniToccati: m.nessuno,
    abbina: { mutate: vi.fn(), isPending: false }, registraArrivo: { mutate: vi.fn(), isPending: false },
  }),
}));
vi.mock("@/hooks/useContrattoManutenzione", () => ({
  useSalvaContratto: () => ({ mutate: m.contratto, isPending: false }),
  useRinnovaContratto: () => ({ mutate: m.rinnovo, isPending: false }),
  useRinnovi: () => ({ data: m.nessuno }),
}));
vi.mock("@/hooks/useOfferteSerramento", () => ({ useOfferteSerramento: () => ({ data: m.nessuno, isError: false }) }));
vi.mock("@/hooks/useFamilies", () => ({ useFamilies: () => ({ families: m.famiglie, isLoading: false }) }));
vi.mock("@/hooks/useListinoMacrocategorie", () => ({ useListinoMacrocategorie: () => ({ macrocategorie: m.macro, isLoading: false }) }));
vi.mock("@/hooks/useListinoCategorie", () => ({ useListinoCategorie: () => ({ categorie: m.nessuno, isLoading: false }) }));
vi.mock("@/hooks/useSchedeLinea", () => ({ useSchedeLinea: () => ({ indice: new Map() }) }));
vi.mock("@/lib/serramenti/queries", () => ({
  useListinoGriglia: () => ({ data: m.nessuno, isLoading: false }),
  useTariffeManodopera: () => ({ data: m.nessuno }),
  useMacroFields: () => ({ data: m.nessuno, isLoading: false }),
}));
vi.mock("@/features/serramenti-listini/hooks/useSupplierProductLines", () => ({
  useSupplierProductLines: () => ({ lines: m.nessuno, isLoading: false }),
}));

import { SegnaPagataDialog } from "@/components/fatturazione/SegnaPagataDialog";
import { CreaProformaDialog } from "@/components/orders/CreaProformaDialog";
import { DDTRigheCard } from "@/components/ddt/DDTRigheCard";
import { ContrattoDialog } from "@/components/manutenzione/ContrattoDialog";
import { RinnovaContrattoDialog } from "@/components/manutenzione/RinnovaContrattoDialog";
import { ListinoPickerDialog } from "@/components/serramenti/ListinoPickerDialog";

const monta = (contenuto: ReactElement) => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>
    <MemoryRouter>{contenuto}</MemoryRouter>
  </QueryClientProvider>,
);

beforeEach(() => {
  vi.clearAllMocks();
  m.incasso.mockResolvedValue({ error: null });
  m.quote.mockResolvedValue({ data: { richiede_quote: false }, error: null });
  m.rigaCorretta.mockResolvedValue(undefined);
  m.righeNuove.mockResolvedValue(undefined);
  m.righe = [];
});
afterEach(cleanup);

const bottone = (nome: string | RegExp) => screen.getByRole("button", { name: nome });
const premi = (nome: string | RegExp) => fireEvent.click(bottone(nome));
/** Le azioni della bolla sono icone senza nome: la spunta salva la riga. */
const premiLaSpunta = () => fireEvent.click(document.querySelector("svg.lucide-check")!.closest("button")!);
const decimali = () => [...document.querySelectorAll<HTMLInputElement>('input[inputmode="decimal"]')];

const fattura = { id: "f1", numero: "FT-1", tipo: "fattura", stato: "consegnata", totale_da_pagare: 3000, importo_pagato: 0, metodo_pagamento_codice: "MP05" } as DocumentoFiscale;
const segnaPagata = () => monta(<SegnaPagataDialog open onOpenChange={vi.fn()} fatture={[fattura]} />);
const daRegistrare = () => waitFor(() => expect(bottone("Registra incasso")).toBeEnabled()).then(() => premi("Registra incasso"));
const dueCommesse = () => m.quote.mockResolvedValue({ data: { richiede_quote: true, da_verificare: false, quote: [
  { ordine_id: "a", nome: "Commessa A", totale: 3000, incassato: 0 }, { ordine_id: "b", nome: "Commessa B", totale: 3000, incassato: 0 },
] }, error: null });

const proforma = () => {
  monta(<CreaProformaDialog open onOpenChange={vi.fn()} orderId="o1" orderCode="C-1" orderDescription="Lavori" totalAmount={0} vatRate={22} customerId={null} customerName="Cliente" />);
  return screen.findByPlaceholderText(/Descrizione/).then((d) => fireEvent.change(d, { target: { value: "Manodopera" } }));
};
const aggiungiECrea = async () => {
  premi("Aggiungi");
  await waitFor(() => expect(bottone(/Crea proforma/)).toBeEnabled());
  premi(/Crea proforma/);
};
const rigaProforma = () => m.documento.mock.calls[0]?.[0].righe[0];

const rigaBolla = (x: Partial<DDTRiga> = {}) => ({
  id: "r1", posizione: 1, codice_articolo: null, descrizione: "Ferro", unita_misura: "t", quantita: 100, prezzo_unitario: 1, importo: 100, origine: "manuale", ...x,
}) as DDTRiga;
const correggiLaRiga = (x?: Partial<DDTRiga>) => {
  m.righe = [rigaBolla(x)];
  monta(<DDTRigheCard ddtId="ddt1" />);
  fireEvent.click(screen.getByTitle("Correggi la riga"));
  return decimali();
};
const nuovaRiga = () => {
  monta(<DDTRigheCard ddtId="ddt1" />);
  premi(/Aggiungi riga/);
  fireEvent.change(screen.getByPlaceholderText("descrizione della merce"), { target: { value: "Ferro" } });
  return decimali();
};

const contratto = { id: "c1", nome_contratto: "Caldaia", importo_canone: 900, tipo_fatturazione: "annuale", data_inizio: "2026-01-01", data_scadenza: "2026-12-31", stato: "attivo" } as ContrattoManutenzione;

const scelta = vi.fn();
const prezzoAPezzo = async () => {
  m.macro = [{ id: "pers", nome: "Persiane e scuri", verticali_abilitati: ["serramentista"], categoria_tipo: "principale", attivo: true, sort_order: 0 }];
  m.famiglie = [articoloEsempio("p2", "Persiana 2 ante", { macrocategoria_id: "pers", modalita_prezzo_base: "mq", prezzo_base_vendita: 0, custom_field_values: {} })];
  monta(<ListinoPickerDialog open onOpenChange={vi.fn()} onSelect={scelta} />);
  fireEvent.click((await screen.findByText("Persiane e scuri", { selector: "p" })).closest("button")!);
  fireEvent.click((await screen.findByText("Persiana 2 ante", { selector: "p" })).closest("button")!);
  fireEvent.change(screen.getByPlaceholderText("es. 1200"), { target: { value: "1200" } });
  fireEvent.change(screen.getByPlaceholderText("es. 1400"), { target: { value: "1400" } });
  return screen.findByLabelText(/Prezzo a pezzo/);
};

interface Campo {
  nome: string;
  apri: () => HTMLElement | Promise<HTMLElement>;
  conferma: () => unknown;
  /** Il numero arrivato a chi salva; `undefined` se non ha salvato nessuno. */
  salvato: () => number | undefined;
  motivo?: RegExp;
}
const CAMPI: Campo[] = [
  { nome: "incasso", apri: () => { segnaPagata(); return screen.getByLabelText("Importo incassato"); },
    conferma: daRegistrare, salvato: () => m.incasso.mock.calls[0]?.[0].p_amount },
  { nome: "proforma, prezzo", apri: async () => { await proforma(); return screen.getByPlaceholderText("Prezzo"); },
    conferma: aggiungiECrea, salvato: () => rigaProforma()?.prezzo_unitario },
  { nome: "proforma, quantità", apri: async () => { await proforma(); return screen.getByPlaceholderText("Qtà"); },
    conferma: aggiungiECrea, salvato: () => rigaProforma()?.quantita },
  { nome: "bolla, quantità", apri: () => correggiLaRiga()[0], conferma: premiLaSpunta, salvato: () => m.rigaCorretta.mock.calls[0]?.[0].updates.quantita },
  { nome: "bolla, prezzo", apri: () => correggiLaRiga()[1], conferma: premiLaSpunta, salvato: () => m.rigaCorretta.mock.calls[0]?.[0].updates.prezzo_unitario },
  { nome: "bolla, quantità di una riga nuova", apri: () => nuovaRiga()[0], conferma: premiLaSpunta, salvato: () => m.righeNuove.mock.calls[0]?.[0][0].quantita },
  { nome: "bolla, prezzo di una riga nuova", apri: () => nuovaRiga()[1], conferma: premiLaSpunta, salvato: () => m.righeNuove.mock.calls[0]?.[0][0].prezzo_unitario },
  { nome: "canone del contratto", apri: () => { monta(<ContrattoDialog contratto={contratto} clienteId="cl" macroId={null} cose={[{ id: "i1", nome: "Caldaia" }]} onClose={vi.fn()} />); return screen.getByLabelText("Canone (€)"); },
    conferma: () => premi("Salva"), salvato: () => m.contratto.mock.calls[0]?.[0].dati.importo_canone },
  { nome: "canone del rinnovo", apri: () => { monta(<RinnovaContrattoDialog contratto={contratto} onClose={vi.fn()} />); return screen.getByLabelText(/^Canone/); },
    conferma: () => premi("Rinnova"), salvato: () => m.rinnovo.mock.calls[0]?.[0].canone },
  { nome: "prezzo a pezzo del listino serramenti", apri: prezzoAPezzo,
    conferma: () => premi("Aggiungi al preventivo"), salvato: () => scelta.mock.calls[0]?.[0].prezzo_unitario, motivo: /Scrivi un importo valido/ },
];

describe.each(CAMPI)("$nome", ({ apri, conferma, salvato, motivo = /Numero non valido/ }) => {
  it.each([["12,5", 12.5], ["12.5", 12.5], ["0,05", 0.05], ["1.250", 1250], ["1.250,50", 1250.5]])("«%s» si salva %s", async (scritto, letto) => {
    const campo = await apri();
    riscrivi(campo, scritto);
    expect(campo).toHaveValue(scritto);
    await conferma();
    await waitFor(() => expect(salvato()).toBe(letto));
  });

  it("«12o» resta nel campo col motivo e non si salva", async () => {
    const campo = await apri();
    riscrivi(campo, "12o");
    expect(campo).toHaveValue("12o");
    expect(campo).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByText(motivo)).toBeInTheDocument();
    document.querySelectorAll<HTMLButtonElement>("button").forEach((b) => {
      if (/^(Registra incasso|Aggiungi|Salva|Rinnova|Aggiungi al preventivo)$/.test(b.textContent ?? "") || b.querySelector("svg.lucide-check")) fireEvent.click(b);
    });
    expect(salvato()).toBeUndefined();
  });
});

describe("incasso diviso fra commesse", () => {
  it.each([["1.250", 125000], ["1.250,50", 125050]])("«%s» vale lo stesso nell'importo e nella quota", async (scritto, centesimi) => {
    dueCommesse();
    segnaPagata();
    const quota = await screen.findByLabelText("Commessa A");
    riscrivi(screen.getByLabelText("Importo incassato"), scritto);
    battiTasti(quota, scritto);
    await daRegistrare();
    await waitFor(() => expect(m.incasso).toHaveBeenCalledWith(expect.objectContaining({
      p_amount: centesimi / 100, p_quote: [{ ordine_id: "a", centesimi }],
    })));
  });

  it("una quota che non si legge lo dice sul campo", async () => {
    dueCommesse();
    segnaPagata();
    const quota = await screen.findByLabelText("Commessa A");
    battiTasti(quota, "12o");
    expect(quota).toHaveAttribute("aria-invalid", "true");
    expect(bottone("Registra incasso")).toBeDisabled();
  });
});

it("incasso: un decimo di centesimo non si arrotonda, si rifiuta", () => {
  segnaPagata();
  const importo = screen.getByLabelText("Importo incassato");
  riscrivi(importo, "10,005");
  expect(importo).toHaveAttribute("aria-invalid", "true");
  expect(bottone("Registra incasso")).toBeDisabled();
});

it("bolla: tre decimali già salvati si ritoccano senza diventare migliaia", async () => {
  const [quantita, prezzo] = correggiLaRiga({ quantita: 1.025, prezzo_unitario: 1.125 });
  expect([quantita.value, prezzo.value]).toEqual(["1,025", "1,125"]);
  fireEvent.change(screen.getByPlaceholderText("descrizione"), { target: { value: "Ferro tondo" } });
  premiLaSpunta();
  await waitFor(() => expect(m.rigaCorretta).toHaveBeenCalledWith(expect.objectContaining({
    updates: expect.objectContaining({ descrizione: "Ferro tondo", quantita: 1.025, prezzo_unitario: 1.125 }),
  })));
});

it("proforma: un'aliquota che non si legge ferma la riga, vuota resta quella della commessa", async () => {
  await proforma();
  const aliquota = screen.getByPlaceholderText("22");
  battiTasti(aliquota, "10%");
  premi("Aggiungi");
  expect(bottone(/Crea proforma/)).toBeDisabled();
  riscrivi(aliquota, "");
  fireEvent.change(aliquota, { target: { value: "" } });
  await aggiungiECrea();
  await waitFor(() => expect(rigaProforma()).toMatchObject({ aliquota_iva: "22", quantita: 1, prezzo_unitario: 0 }));
});
