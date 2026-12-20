import {
  fireEvent,
  render,
  screen,
  waitFor,
  cleanup,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { DocumentoOperativo } from "@/lib/documentiOperativi/modello";
import type { VocePerRendicontoTrasporti } from "@/lib/documentiOperativi/rendicontoTrasporti";
import type { RapportinoCompleto } from "@/hooks/useRapportiniMese";
import type { ReactNode } from "react";

const stato = vi.hoisted(() => ({ rpc: vi.fn(), from: vi.fn(), errore: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { rpc: stato.rpc, from: stato.from },
}));
vi.mock("@/lib/documentiOperativi/destinatarioRapporto", () => ({ leggiDestinatarioRapporto: async (_azienda: string, commessa: string) => ({ nome: commessa === "o2" ? "Secondo SIM" : "Cliente SIM", email: null as string | null }) }));
vi.mock("sonner", () => ({ toast: { error: stato.errore } }));
vi.mock("@/components/documentiOperativi/DocumentoInvioDialog", () => ({
  DocumentoInvioDialog: ({ documento }: { documento: DocumentoOperativo }) => (
    <div role="dialog" aria-label="Documento pronto">
      <output data-testid="documento">{JSON.stringify(documento)}</output>
    </div>
  ),
}));
vi.mock("@/components/orders/OfficeSelect", () => ({
  OfficeSelect: ({
    label,
    value,
    onValueChange,
    options,
  }: {
    label: string;
    value: string;
    onValueChange: (v: string) => void;
    options: { value: string; label: ReactNode }[];
  }) => (
    <select
      aria-label={label}
      value={value}
      onChange={(e) => onValueChange(e.target.value)}
    >
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  ),
}));

import { RapportiPeriodoDialog } from "@/components/documentiOperativi/RapportiPeriodoDialog";
const r: RapportinoCompleto = {
  id: "r1",
  order_id: "o1",
  data_lavoro: "2026-11-04",
  stato: "approvato",
  descrizione_lavori: "SIM posa porta",
  ore_lavorate: 0,
  order: { client_name: "Cliente SIM", order_code: "SIM-1" },
};
const apri = (righe = [r], conDatiEconomici = true, orderId?: string) =>
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <RapportiPeriodoDialog
        orderId={orderId}
        companyId="azienda-1"
        mese="2026-11"
        righe={righe}
        conDatiEconomici={conDatiEconomici}
      />
    </QueryClientProvider>,
  );
const menu = () =>
  fireEvent.keyDown(
    screen.getByRole("button", { name: "Crea documento PDF" }),
    { key: "Enter" },
  );
beforeEach(() => {
  stato.rpc
    .mockReset()
    .mockResolvedValue({ data: { persone: [], voci: [] }, error: null });
  stato.errore.mockReset();
});
afterEach(cleanup);

it("popola il PDF trasporti col cliente della commessa, i viaggi e i prezzi di vendita", async () => {
  const filtro = {
    order: () => filtro,
    range: () => filtro,
    abortSignal: async (): Promise<{ error: null; data: (VocePerRendicontoTrasporti & { costo_unitario?: number })[] }> => ({ error: null, data: [
      { id: "v1", data: "2026-11-04", descrizione: "Trasporto a chilometro", quantita: 90, unita: "km",
        vendita_unitaria: 2.4, costo_unitario: 98765, viaggio: { carico: "Deposito", scarico: "Cantiere", mezzo: "DEMO-01", ddt: "101" } },
      { id: "v2", data: "2026-11-04", descrizione: "TRASPORTI", quantita: 2, unita: "cad", vendita_unitaria: 80, viaggio: null },
      { id: "v3", data: "2026-11-04", descrizione: "Nolo piattaforma", quantita: 1, unita: "cad", vendita_unitaria: 97, viaggio: null },
    ] }),
  };
  stato.rpc.mockReturnValue(filtro);
  apri([r, { ...r, id: "inviato", stato: "inviato" }, { ...r, id: "altra", order_id: "o2" }]);
  menu();
  fireEvent.click(screen.getByRole("menuitem", { name: /Rendiconto trasporti al cliente/ }));
  fireEvent.change(screen.getByRole("combobox", { name: "Cantiere del documento" }), { target: { value: "o1" } });
  fireEvent.click(screen.getByRole("button", { name: "Apri bozza compilata" }));
  await screen.findByRole("dialog", { name: "Documento pronto" });
  const documento = JSON.parse(screen.getByTestId("documento").textContent!) as DocumentoOperativo;
  expect(documento).toMatchObject({ rendicontoTrasporti: true, destinatario: { nome: "Cliente SIM" }, commessa: "SIM-1" });
  expect(documento.righe).toHaveLength(2);
  expect(documento.righe[0]).toMatchObject({ quantita: 90, unita: "km", prezzo: 2.4, mezzo: "DEMO-01", ddt: "101" });
  expect(documento.righe[1]).toMatchObject({ quantita: 2, unita: "viaggio", prezzo: 80 });
  expect(JSON.stringify(documento)).not.toContain("98765");
  expect(stato.rpc).toHaveBeenCalledWith("rapportini_voci_approvate_per_trasporti", {
    p_company_id: "azienda-1", p_order_id: "o1", p_rapportini: ["r1"],
  });
});

describe("Riepilogo automatico dei rapportini approvati", () => {
  it("compila cliente e voci economiche registrate, senza costi interni", async () => {
    stato.rpc.mockResolvedValue({
      data: {
        persone: [],
        voci: [
          {
            descrizione: "Trasporto registrato",
            quantita: 2,
            unita: "viaggio",
            vendita_unitaria: 25,
            costo_unitario: 98765,
          },
        ],
      },
      error: null,
    });
    apri();
    menu();
    fireEvent.click(
      screen.getByRole("menuitem", { name: /Riepilogo lavori approvati/ }),
    );
    await screen.findByRole("dialog", { name: "Documento pronto" });
    const documento = JSON.parse(
      screen.getByTestId("documento").textContent!,
    ) as DocumentoOperativo;
    expect(documento.destinatario.nome).toBe("Cliente SIM");
    expect(documento.righe[0]).toMatchObject({
      descrizione: "Trasporto registrato",
      quantita: 2,
      prezzo: 25,
    });
    expect(JSON.stringify(documento)).not.toContain("98765");
    expect(stato.rpc).toHaveBeenCalledWith("rapportino_quadro_economico", {
      p_rapportino_id: "r1",
    });
  });
  it("senza permesso economico prepara il testo approvato e non interroga i costi", async () => {
    apri([r], false);
    menu();
    fireEvent.click(
      screen.getByRole("menuitem", { name: /Riepilogo lavori approvati/ }),
    );
    await screen.findByRole("dialog", { name: "Documento pronto" });
    expect(screen.getByTestId("documento")).toHaveTextContent("SIM posa porta");
    expect(stato.rpc).not.toHaveBeenCalled();
  });
  it("non prepara documenti dai rapportini ancora da approvare", () => {
    apri([{ ...r, stato: "inviato" }]);
    menu();
    expect(
      screen.getByRole("menuitem", { name: /Riepilogo lavori approvati/ }),
    ).toHaveAttribute("data-disabled");
    expect(stato.rpc).not.toHaveBeenCalled();
  });
  it("con più cantieri chiede quale documento preparare, senza mescolare i destinatari", async () => {
    apri([
      r,
      { ...r, id: "r2", order_id: "o2", order: { client_name: "Secondo SIM" } },
    ]);
    menu();
    fireEvent.click(
      screen.getByRole("menuitem", { name: /Riepilogo lavori approvati/ }),
    );
    expect(
      screen.getByRole("button", { name: "Apri bozza compilata" }),
    ).toBeDisabled();
    fireEvent.change(
      screen.getByRole("combobox", { name: "Cantiere del documento" }),
      { target: { value: "o2" } },
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Apri bozza compilata" }),
    );
    await screen.findByRole("dialog", { name: "Documento pronto" });
    expect(screen.getByTestId("documento")).toHaveTextContent("Secondo SIM");
    expect(stato.rpc).toHaveBeenCalledTimes(1);
    expect(stato.rpc).toHaveBeenCalledWith("rapportino_quadro_economico", {
      p_rapportino_id: "r2",
    });
  });
  it("se la lettura economica fallisce mostra l’errore e non esporta una bozza incompleta", async () => {
    stato.rpc.mockResolvedValue({
      data: null,
      error: { message: "Rete non disponibile" },
    });
    apri();
    menu();
    fireEvent.click(
      screen.getByRole("menuitem", { name: /Riepilogo lavori approvati/ }),
    );
    await waitFor(() =>
      expect(stato.errore).toHaveBeenCalledWith("Rete non disponibile"),
    );
    expect(
      screen.queryByRole("dialog", { name: "Documento pronto" }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Crea documento PDF" }),
    ).toBeEnabled();
  });
});


it("dalla commessa apre il rapporto per il trasportatore, senza intestarlo al cliente", async () => {
  const ordine = { select: () => ordine, eq: vi.fn(() => ordine), single: async () => ({ data: { order_code: "SIM-1", work_address: "Via SIM 10" }, error: null as null }) };
  stato.from.mockReturnValue(ordine);
  apri([], false, "o1"); menu();
  fireEvent.click(screen.getByRole("menuitem", { name: /^Rapporto trasporti/ }));
  await screen.findByRole("dialog", { name: "Documento pronto" });
  const documento = JSON.parse(screen.getByTestId("documento").textContent!) as DocumentoOperativo;
  expect(documento).toMatchObject({ tipo: "trasporti", commessa: "SIM-1", luogo: "Via SIM 10", destinatario: { nome: "" } });
  expect(documento.righe).toHaveLength(1); expect(documento.rendicontoTrasporti).toBeUndefined();
  expect(ordine.eq).toHaveBeenCalledWith("company_id", "azienda-1");
  expect(stato.rpc).not.toHaveBeenCalled();
});

it("se la commessa non si legge non apre un documento intestato male", async () => {
  const ordine = { select: () => ordine, eq: () => ordine, single: async () => ({ data: null as null, error: { message: "Commessa non disponibile" } }) };
  stato.from.mockReturnValue(ordine);
  apri([], false, "o1"); menu();
  fireEvent.click(screen.getByRole("menuitem", { name: /^Rapporto trasporti/ }));
  await waitFor(() => expect(stato.errore).toHaveBeenCalledWith("Commessa non disponibile"));
  expect(screen.queryByRole("dialog", { name: "Documento pronto" })).toBeNull();
  expect(screen.getByRole("button", { name: "Crea documento PDF" })).toBeEnabled();
});

it("senza approvati dice quanti rapportini aspettano l'approvazione, invece di spegnere le voci in silenzio", async () => {
  apri([{ ...r, id: "r2", stato: "inviato" }, { ...r, id: "r3", stato: "inviato" }]);
  expect(screen.getByRole("status")).toHaveTextContent("Nessun rapportino approvato: 2 sono ancora da approvare");
  menu();
  const rendiconto = await screen.findByRole("menuitem", { name: /Rendiconto trasporti al cliente/ });
  expect(rendiconto).toHaveAttribute("data-disabled");
  expect(rendiconto).toHaveTextContent("Nessun rapportino approvato: 2 sono ancora da approvare");
});

it("la scelta della commessa spiega che compaiono solo quelle con rapportini approvati", async () => {
  apri([r, { ...r, id: "r4", order_id: "o2", order: { client_name: "Secondo SIM", order_code: "SIM-2" } }, { ...r, id: "r5", order_id: "o3", stato: "inviato" }]);
  expect(screen.getByRole("status")).toHaveTextContent("2 rapportini approvati per il riepilogo automatico · 1 da approvare");
  menu();
  fireEvent.click(await screen.findByRole("menuitem", { name: /Riepilogo lavori approvati/ }));
  expect(await screen.findByText(/Compaiono solo le commesse con rapportini approvati nel periodo\. 1 rapportino è ancora da approvare/)).toBeInTheDocument();
});

describe("Bozza con rapportini da approvare (27/11/2026)", () => {
  it("senza la scelta «Anche quelli da approvare» i documenti restano spenti", async () => {
    apri([{ ...r, id: "r2", stato: "inviato" }]);
    menu();
    expect(await screen.findByRole("menuitemradio", { name: "Solo approvati" })).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: /Riepilogo lavori approvati/ })).toHaveAttribute("data-disabled");
  });
  it("scegliendo «Anche quelli da approvare» il riepilogo si compila e il documento è BOZZA", async () => {
    apri([{ ...r, id: "r2", stato: "inviato" }]);
    menu();
    fireEvent.click(await screen.findByRole("menuitemradio", { name: "Anche quelli da approvare" }));
    const voce = await screen.findByRole("menuitem", { name: /Riepilogo lavori approvati/ });
    expect(voce).not.toHaveAttribute("data-disabled");
    fireEvent.click(voce);
    await screen.findByRole("dialog", { name: "Documento pronto" });
    const documento = JSON.parse(screen.getByTestId("documento").textContent!) as DocumentoOperativo;
    expect(documento.bozza).toBe(true);
  });
  it("il rifiutato non entra mai, nemmeno in bozza", async () => {
    apri([{ ...r, id: "r2", stato: "rifiutato" }]);
    menu();
    expect(screen.queryByRole("menuitemradio", { name: "Anche quelli da approvare" })).toBeNull();
    expect(screen.getByRole("menuitem", { name: /Riepilogo lavori approvati/ })).toHaveAttribute("data-disabled");
  });
  it("con soli approvati il documento non è bozza", async () => {
    apri([r]);
    menu();
    fireEvent.click(await screen.findByRole("menuitem", { name: /Riepilogo lavori approvati/ }));
    await screen.findByRole("dialog", { name: "Documento pronto" });
    expect((JSON.parse(screen.getByTestId("documento").textContent!) as DocumentoOperativo).bozza).toBeUndefined();
  });
});

it("chiude una bozza economica alla revoca e non la recupera dopo il ripristino", async () => {
  stato.rpc.mockResolvedValue({ data: { persone: [], voci: [] }, error: null });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const ui = (consentito: boolean) => (
    <QueryClientProvider client={client}>
      <RapportiPeriodoDialog righe={[r]} mese="2026-11" companyId="azienda-1" conDatiEconomici={consentito} />
    </QueryClientProvider>
  );
  const view = render(ui(true));
  menu();
  fireEvent.click(screen.getByRole("menuitem", { name: /Riepilogo lavori approvati/ }));
  await screen.findByRole("dialog", { name: "Documento pronto" });
  view.rerender(ui(false));
  expect(screen.queryByTestId("documento")).toBeNull();
  view.rerender(ui(true));
  expect(screen.queryByTestId("documento")).toBeNull();
  client.clear();
});
