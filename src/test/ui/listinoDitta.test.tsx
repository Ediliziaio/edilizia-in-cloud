/**
 * Scheda subappaltatore → «Listino» (10/11/2026, lotto 2 del subappalto dal computo).
 * Le voci dell'azienda col prezzo della ditta; le voci proprie delle ALTRE ditte non si vedono;
 * un prezzo chiuso sta nella storia, non nella casella; si salva con listino_ditta_salva e solo
 * i prezzi cambiati; senza permesso sul listino si consulta e basta.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { changeFormControl } from "@/test/helpers/changeFormControl";
import { ListinoDitta } from "@/components/subappaltatori/ListinoDitta";

const finto = vi.hoisted(() => {
  const voci: Array<Record<string, unknown>> = [
    { id: "intonaco", company_id: "az", prezzo_vendita: 20, custom_field_values: { _gruppo_lavorazione: "isolamenti" }, nome: "Intonaco civile", codice: "INT", tipo: "manodopera", unita: "mq", unita_fatturazione: "mq", prezzo_costo: 15, costo_interno: 15, costo_default: 15, attivo: true, external_team_id: null, subappaltatore_id: null },
    { id: "rasatura", nome: "Rasatura", codice: null, tipo: "manodopera", unita: "mq", unita_fatturazione: "mq", prezzo_costo: 8, costo_interno: 8, costo_default: 8, attivo: true, external_team_id: null, subappaltatore_id: null },
    { id: "punto-luce", nome: "Punto luce", codice: null, tipo: "manodopera", unita: "pz", unita_fatturazione: "pz", prezzo_costo: 38, costo_interno: 38, costo_default: 38, attivo: true, external_team_id: null, subappaltatore_id: "rossi" },
    { id: "voce-bianchi", nome: "Voce di Bianchi", codice: null, tipo: "manodopera", unita: "pz", unita_fatturazione: "pz", prezzo_costo: 1, costo_interno: 1, costo_default: 1, attivo: true, external_team_id: null, subappaltatore_id: "bianchi" },
  ];
  const prezzi: Array<Record<string, unknown>> = [
    { id: "p1", tariffa_id: "intonaco", nome: "Rossi srl", costo: 14, is_default: false, attivo: true, sort_order: 0, valid_from: "2026-10-01", valid_to: null, created_at: "2026-10-01" },
    { id: "p0", tariffa_id: "intonaco", nome: "Rossi srl", costo: 13, is_default: false, attivo: true, sort_order: 0, valid_from: "2026-01-01", valid_to: "2026-09-30", created_at: "2026-01-01" },
    { id: "p2", tariffa_id: "punto-luce", nome: "Rossi srl", costo: 38, is_default: false, attivo: true, sort_order: 0, valid_from: "2026-10-01", valid_to: null, created_at: "2026-10-01" },
  ];
  const aggiorna = vi.fn();
  const catena = (tabella: string) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const c: any = {};
    for (const m of ["select", "eq", "order", "range", "limit", "lte", "or"]) c[m] = () => c;
    c.maybeSingle = async () => ({ data: null as null, error: null as null });
    c.update = (payload: unknown) => { aggiorna(tabella, payload); return c; };
    c.single = async () => ({ data: { id: "intonaco" }, error: null as null });
    const righe = tabella === "tariffe_aziendali" ? voci : tabella === "tariffa_costi_varianti" ? prezzi : [];
    c.then = (ok: (v: unknown) => unknown, ko: (e: unknown) => unknown) => Promise.resolve({ data: righe, error: null as null }).then(ok, ko);
    return c;
  };
  const rpc = vi.fn(async () => ({ data: { nuovi: 1, corretti: 0, chiusi: 0, uguali: 0 }, error: null as null }));
  return { catena, rpc, aggiorna, permessi: {} as Record<string, boolean> };
});

vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: (t: string) => finto.catena(t), rpc: finto.rpc } }));
vi.mock("@/hooks/useEffectiveCompanyId", () => ({ useEffectiveCompanyId: () => "az" }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => finto.permessi }));
vi.mock("@/components/listino/TariffaProdottiCollegati", () => ({ TariffaProdottiCollegati: (): null => null }));
vi.mock("@/hooks/useUserPermissions", () => ({ useUserPermissions: () => ({ data: { can_view_costs: true } }) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

afterEach(() => { cleanup(); finto.rpc.mockClear(); });

function apri(permessi: Record<string, boolean>) {
  finto.permessi = permessi;
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={qc}><ListinoDitta companyId="az" anagraficaId="rossi" nomeDitta="Rossi srl" /></QueryClientProvider>);
}

describe("Listino della ditta", () => {
  it("mostra le voci dell'azienda e le sue, col suo prezzo di oggi; mai le voci delle altre ditte", async () => {
    apri({ canViewCosts: true, canEditSettingsPricing: true });
    expect(await screen.findByText("Intonaco civile")).toBeInTheDocument();
    expect(screen.getByText("Punto luce")).toBeInTheDocument();
    expect(screen.queryByText("Voce di Bianchi")).not.toBeInTheDocument();
    // Il prezzo valido oggi (14), non quello chiuso al 30/09 (13).
    expect(screen.getByLabelText("Prezzo di Rossi srl per Intonaco civile")).toHaveValue("14,00");
    expect(screen.getByLabelText("Prezzo di Rossi srl per Rasatura")).toHaveValue("");
    expect(screen.getByText("-6,7%")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Prezzi passati \(1\)/ }));
    expect(screen.getByText(/dal 01\/01\/2026 al 30\/09\/2026/)).toBeInTheDocument();
  });

  it("salva solo i prezzi cambiati, dalla data scelta", async () => {
    apri({ canViewCosts: true, canEditSettingsPricing: true });
    const rasatura = await screen.findByLabelText("Prezzo di Rossi srl per Rasatura");
    fireEvent.change(rasatura, { target: { value: "7,50" } });
    // Riscrivere lo stesso prezzo non conta come modifica.
    fireEvent.change(screen.getByLabelText("Prezzo di Rossi srl per Intonaco civile"), { target: { value: "14,00" } });
    expect(screen.getByText("1 prezzo cambiato")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Valgono dal"), { target: { value: "2026-12-01" } });
    fireEvent.click(screen.getByRole("button", { name: "Salva il listino" }));
    await waitFor(() => expect(finto.rpc).toHaveBeenCalledWith("listino_ditta_salva", {
      p_subappaltatore: "rossi", p_valido_dal: "2026-12-01", p_righe: [{ tariffa_id: "rasatura", costo: 7.5, atteso: null }],
    }));
  });

  it("un numero che non si legge non si salva", async () => {
    apri({ canViewCosts: true, canEditSettingsPricing: true });
    fireEvent.change(await screen.findByLabelText("Prezzo di Rossi srl per Rasatura"), { target: { value: "7,5,3" } });
    expect(screen.getByText("Numero non valido")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Salva il listino" })).toBeDisabled();
  });

  it("senza permesso sul listino si consulta, senza modificare", async () => {
    apri({ canViewCosts: true });
    expect(await screen.findByLabelText("Prezzo di Rossi srl per Intonaco civile")).toBeDisabled();
    expect(screen.queryByRole("button", { name: /Aggiungi lavorazione/ })).not.toBeInTheDocument();
  });

  it("senza permesso sui costi non si vede nessun prezzo", () => {
    apri({ canEditSettingsPricing: true });
    expect(screen.getByText(/si vede con il permesso sui costi/)).toBeInTheDocument();
    expect(screen.queryByText("Intonaco civile")).not.toBeInTheDocument();
  });
});

it("anteprima su filtri, annullamento e ripristino non scrivono prima di Salva",async()=>{
  apri({canViewCosts:true,canEditSettingsPricing:true});
  const campo=await screen.findByLabelText("Prezzo di Rossi srl per Intonaco civile");
  fireEvent.change(screen.getByLabelText("Cerca nel listino"),{target:{value:"Intonaco"}});
  fireEvent.click(screen.getByText("Aggiorna i prezzi"));
  fireEvent.change(screen.getByPlaceholderText("+5 / -10"),{target:{value:"5"}});
  expect(campo).toHaveValue("14,00");
  fireEvent.click(screen.getByRole("button",{name:"Applica (1)"}));
  expect(campo).toHaveValue("14,70");
  fireEvent.click(screen.getByRole("button",{name:"Annulla"}));
  expect(campo).toHaveValue("14,00");
  fireEvent.click(screen.getByRole("button",{name:/Prezzi passati/}));
  fireEvent.click(screen.getByRole("button",{name:"Ripristina"}));
  expect(campo).toHaveValue("13,00");
  expect(finto.rpc).not.toHaveBeenCalled();
});

it("rispetta la macro lavorazione, aggiorna il margine in bozza e conserva le modifiche tra filtri", async () => {
  apri({ canViewCosts: true, canViewMargins: true, canEditSettingsPricing: true });
  const filtro = await screen.findByLabelText("Macro lavorazione");
  fireEvent.change(filtro, { target: { value: "isolamenti" } });
  expect(screen.queryByText("Rasatura")).not.toBeInTheDocument();
  expect(screen.getByText("30%")).toBeInTheDocument();
  const campo = screen.getByLabelText("Prezzo di Rossi srl per Intonaco civile");
  fireEvent.change(campo, { target: { value: "21" } });
  expect(screen.getByText("-5%")).toBeInTheDocument();
  fireEvent.change(filtro, { target: { value: "opere_edili" } });
  fireEvent.change(filtro, { target: { value: "" } });
  expect(screen.getByLabelText("Prezzo di Rossi srl per Intonaco civile")).toHaveValue("21");
  fireEvent.change(screen.getByLabelText("Prezzo di Rossi srl per Intonaco civile"), { target: { value: "" } });
  expect(screen.queryByText("-5%")).not.toBeInTheDocument();
  expect(finto.rpc).not.toHaveBeenCalled();
});

it("il permesso sui costi da solo non espone il margine", async () => {
  apri({ canViewCosts: true, canViewMargins: false });
  await screen.findByText("Intonaco civile");
  expect(screen.queryByText("30%")).not.toBeInTheDocument();
  expect(screen.queryByText("Margine / unità")).not.toBeInTheDocument();
});

it("una sola riga con dodici colonne e filtri sui prezzi salvati", async () => {
  apri({ canViewCosts: true, canViewMargins: true, canEditSettingsPricing: true });
  const campo = await screen.findByLabelText("Prezzo di Rossi srl per Intonaco civile");
  expect(campo.closest("tr")?.cells).toHaveLength(12);
  expect(screen.getAllByRole("columnheader")).toHaveLength(12);
  fireEvent.click(screen.getByRole("button", { name: /Isolamenti, intonaci/ }));
  expect(screen.queryByText("Intonaco civile")).toBeNull();
  fireEvent.change(screen.getByLabelText("Stato prezzi"), { target: { value: "mancanti" } });
  expect(screen.getByText("Rasatura")).toBeInTheDocument();
  expect(screen.queryByText("Punto luce")).toBeNull();
  fireEvent.change(screen.getByLabelText("Stato prezzi"), { target: { value: "" } });
  expect(screen.getByText("Intonaco civile")).toBeInTheDocument();
});

it("la matita apre la voce nella scheda della ditta e aggiorna la vendita solo dopo conferma", async () => {
  apri({ isAdmin: true, canViewCosts: true, canViewMargins: true, canEditSettingsPricing: true });
  fireEvent.click(await screen.findByRole("button", { name: /Modifica gruppo, vendita e costo di Intonaco civile/ }));
  const campo = await screen.findByLabelText(/^Prezzo di vendita/, {}, { timeout: 90000 });
  changeFormControl(campo, { target: { value: "25,50" } });
  fireEvent.click(screen.getByRole("button", { name: "Salva" }));
  expect(screen.getByRole("alertdialog")).toHaveTextContent(/20,00.*25,50/);
  expect(finto.aggiorna).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Conferma e salva" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(finto.aggiorna).toHaveBeenCalledWith("tariffe_aziendali", expect.objectContaining({ prezzo_vendita: 25.5, costo_interno: 15 }));
  expect(finto.rpc).not.toHaveBeenCalled();
  expect(screen.getByLabelText("Prezzo di Rossi srl per Intonaco civile")).toHaveValue("14,00");
}, 120000);
