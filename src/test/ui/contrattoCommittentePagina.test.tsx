/** La pagina del nuovo contratto col committente: tre passi e un salvataggio solo (09/11/2026). */
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import ContrattoCommittentePagina from "@/pages/azienda/ContrattoCommittentePagina";

const stato = vi.hoisted(() => ({ scritture: [] as Array<{ tabella: string; riga: Record<string, unknown> }>, colonne: true, voci: [] as Array<{ id: string; codice: string | null; nome: string }> }));

vi.mock("@/integrations/supabase/client", () => {
  const tabella = (nome: string) => {
    const q: Record<string, unknown> = {};
    for (const m of ["eq", "order"]) q[m] = () => q;
    q.select = (c?: string) => { if (c === "oggetto_lavori") q.limit = async () => ({ error: stato.colonne ? null : { message: "colonna" } }); return q; };
    q.limit = async () => ({ data: [] as unknown[], error: null as null });
    q.maybeSingle = async () => ({ data: nome === "profiles"
      ? { id: "c", business_name: "Colombo Spa", vat_number: "01234567890", address: "Via Roma 1", postal_code: "20100", city: "Milano", province: "MI" }
      : null, error: null as null });
    q.single = async () => ({ data: { id: "nuovo-id" }, error: null as null });
    q.range = async () => ({ data: nome === "tariffe_aziendali" ? stato.voci : [], error: null as null });
    q.then = (ok: (v: unknown) => unknown) => ok({ data: [] as unknown[], error: null as null });
    q.insert = (riga: Record<string, unknown>) => { stato.scritture.push({ tabella: nome, riga }); return q; };
    return q;
  };
  return { supabase: { from: tabella } };
});
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "az" } }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ isAdmin: true, canViewOrderAmounts: true }) }));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock("@/components/shared/PdfBlobLivePreviewPanel", () => ({ PdfBlobLivePreviewPanel: () => <div>PDF</div> }));
vi.mock("@/components/contratti/ContrattoClientePDF", () => ({ contrattoClienteBlob: async () => new Blob(["x"]) }));
vi.mock("@/hooks/useCondizioniArchivio", () => ({ useCondizioniArchivio: () => ({ modelli: [{ id: "m", nome: "Appalto 2026", ambito: "appalto", attivo: true, predefinito: true, versione: 1, clausole: [{ titolo: "Foro", testo: "Milano", vessatoria: true }] }] }) }));

const disegna = () => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter initialEntries={["/azienda/committenti/c/contratto/nuovo"]}>
      <Routes>
        <Route path="/azienda/committenti/:id/contratto/:contrattoId" element={<ContrattoCommittentePagina />} />
        <Route path="/azienda/committenti/:id" element={<div>scheda committente</div>} />
      </Routes>
    </MemoryRouter>
  </QueryClientProvider>,
);

describe("nuovo contratto col committente", () => {
  beforeEach(() => { stato.scritture = []; stato.colonne = true; stato.voci = []; URL.createObjectURL = vi.fn(() => "blob:x"); URL.revokeObjectURL = vi.fn(); });

  it("oggetto, tariffa e condizioni dal modello: salva il contratto e le tariffe", async () => {
    disegna();
    fireEvent.change(await screen.findByLabelText("Oggetto dei lavori"), { target: { value: "Posa pavimenti" } });
    fireEvent.change(screen.getByLabelText("Luogo dei lavori"), { target: { value: "Via Roma 1" } });
    fireEvent.click(screen.getByRole("tab", { name: /Tariffe e pagamento/ }));
    fireEvent.change(screen.getByLabelText("Descrizione tariffa 1"), { target: { value: "Operaio" } });
    fireEvent.change(screen.getByLabelText("Prezzo tariffa 1"), { target: { value: "32,50" } });
    fireEvent.click(screen.getByRole("tab", { name: /Condizioni/ }));
    expect((screen.getByLabelText("Per questo committente") as HTMLTextAreaElement).value).toContain("Milano");
    fireEvent.click(screen.getByRole("button", { name: /Salva e scarica PDF/ }));
    await screen.findByText("scheda committente");
    const contratto = stato.scritture.find((s) => s.tabella === "appalto_contratti")!;
    expect(contratto.riga).toMatchObject({ oggetto_lavori: "Posa pavimenti", luogo_lavori: "Via Roma 1", committente_id: "c" });
    expect(String(contratto.riga.condizioni)).toContain("Milano");
    expect(stato.scritture.find((s) => s.tabella === "appalto_tariffe")!.riga).toMatchObject({ descrizione: "Operaio", prezzo_unitario: 32.5, contratto_id: "nuovo-id" });
  });

  it("il listino è diviso per sezioni: una voce nuova nasce nella sua, con la sua unità (29/11/2026)", async () => {
    disegna();
    fireEvent.change(await screen.findByLabelText("Oggetto dei lavori"), { target: { value: "Lavori" } });
    fireEvent.click(screen.getByRole("tab", { name: /Tariffe e pagamento/ }));
    // La riga iniziale è personale: c'è il riquadro «Personale», non un elenco unico.
    expect(screen.getByRole("region", { name: "Personale" })).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Trasporti" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /^Trasporti$/ }));
    expect(screen.getByRole("region", { name: "Trasporti" })).toBeTruthy();
    expect((screen.getByLabelText("Unità tariffa 2") as HTMLSelectElement).value).toBe("viaggio");
    fireEvent.change(screen.getByLabelText("Descrizione tariffa 2"), { target: { value: "Trasporto con motrice" } });
    fireEvent.change(screen.getByLabelText("Prezzo tariffa 2"), { target: { value: "90" } });
    fireEvent.click(screen.getByRole("button", { name: /Salva e scarica PDF/ }));
    await screen.findByText("scheda committente");
    expect(stato.scritture.find((s) => s.tabella === "appalto_tariffe" && s.riga.descrizione === "Trasporto con motrice")!.riga)
      .toMatchObject({ tipo: "trasporto", unita_misura: "viaggio", prezzo_unitario: 90 });
  });

  it("le voci non collegate al listino generale sono contate e si possono vedere da sole (10/12/2026)", async () => {
    stato.voci = [{ id: "g1", codice: null, nome: "Escavatore 16qli - a freddo" }];
    disegna();
    fireEvent.change(await screen.findByLabelText("Oggetto dei lavori"), { target: { value: "Lavori" } });
    fireEvent.click(screen.getByRole("tab", { name: /Tariffe e pagamento/ }));
    fireEvent.change(screen.getByLabelText("Descrizione tariffa 1"), { target: { value: "RENAULT MIDLUM GRU - A FREDDO" } });
    fireEvent.click(screen.getByRole("button", { name: /^Noli$/ }));
    fireEvent.change(screen.getByLabelText("Descrizione tariffa 2"), { target: { value: "ESCAVATORE 16 QLI - A FREDDO" } });
    // Lo stesso nome della voce generale basta; l'altra no.
    expect(await screen.findByText("Voci non collegate al listino generale: 1")).toBeTruthy();
    expect(screen.getByText("vale per «Escavatore 16qli - a freddo», stesso nome")).toBeTruthy();
    expect(screen.getByText("non collegata")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Mostra solo queste" }));
    expect(screen.queryByLabelText("Descrizione tariffa 2")).toBeNull();
    expect(screen.getByLabelText("Descrizione tariffa 1")).toBeTruthy();
    // La riga che si sistema mentre è filtrata resta lì, e l'avviso resta finché il filtro è acceso.
    fireEvent.change(screen.getByLabelText("Descrizione tariffa 1"), { target: { value: "Escavatore 16 qli a freddo" } });
    expect(screen.getByLabelText("Descrizione tariffa 1")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Mostra tutte" }));
    expect(screen.getByLabelText("Descrizione tariffa 2")).toBeTruthy();
  });

  it("senza oggetto non si salva", async () => {
    disegna();
    await screen.findByLabelText("Oggetto dei lavori");
    expect(screen.getByRole("button", { name: /Salva e scarica PDF/ })).toBeDisabled();
  });

  it("finché le colonne nuove non ci sono si può salvare lo stesso, senza quei campi", async () => {
    stato.colonne = false;
    disegna();
    await waitFor(() => expect(screen.queryByText("Apro il contratto…")).toBeNull());
    await waitFor(() => expect(screen.queryByLabelText("Oggetto dei lavori")).toBeNull());
    // Un passo vuoto senza spiegazione sembra rotto: dice perché i tre campi non ci sono.
    expect(screen.getByText(/non sono ancora attivi su questo database/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Salva e scarica PDF/ }));
    await screen.findByText("scheda committente");
    expect(stato.scritture[0].riga).not.toHaveProperty("oggetto_lavori");
  });

  it("il passo «Lavori» dice con chi si contrae: nome, P.IVA e indirizzo (29/11/2026)", async () => {
    disegna();
    await screen.findByLabelText("Oggetto dei lavori");
    const intestazione = screen.getByText(/P\.IVA 01234567890/);
    expect(intestazione.textContent).toContain("Via Roma 1");
    expect(intestazione.textContent).toContain("Via Roma 1, 20100 Milano (MI)");
  });

  it("si torna indietro fra i passi, non solo avanti", async () => {
    disegna();
    await screen.findByLabelText("Oggetto dei lavori");
    fireEvent.click(screen.getByRole("button", { name: "Avanti: tariffe" }));
    expect(screen.getByRole("tab", { name: /Tariffe e pagamento/ })).toHaveAttribute("aria-selected", "true");
    fireEvent.click(screen.getByRole("button", { name: "Avanti: condizioni" }));
    expect(screen.getByRole("tab", { name: /Condizioni/ })).toHaveAttribute("aria-selected", "true");
    fireEvent.click(screen.getByRole("button", { name: "Indietro: tariffe" }));
    expect(screen.getByRole("tab", { name: /Tariffe e pagamento/ })).toHaveAttribute("aria-selected", "true");
    fireEvent.click(screen.getByRole("button", { name: "Indietro: lavori" }));
    expect(screen.getByRole("tab", { name: /Lavori/ })).toHaveAttribute("aria-selected", "true");
  });

  it("su schermi stretti l'anteprima si apre su richiesta e non ruba la pagina al modulo", async () => {
    disegna();
    await screen.findByLabelText("Oggetto dei lavori");
    const bottone = screen.getByRole("button", { name: "Vedi il PDF del contratto" });
    // Chiuso: il riquadro c'è nel DOM ma è nascosto fin sopra lg, dove torna visibile da sé.
    expect(bottone).toHaveAttribute("aria-expanded", "false");
    expect(screen.getByText("PDF").parentElement?.className ?? "").toContain("hidden lg:block");
    fireEvent.click(bottone);
    expect(screen.getByRole("button", { name: "Nascondi il PDF" })).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("PDF").parentElement?.className ?? "").not.toContain("hidden");
  });

  it("senza nome del contratto il motivo è scritto, non solo nel tooltip", async () => {
    disegna();
    fireEvent.change(await screen.findByLabelText("Nome del contratto"), { target: { value: "" } });
    expect(screen.getByText("Scrivi il nome del contratto.")).toBeTruthy();
    expect(screen.getByRole("button", { name: /Salva e scarica PDF/ })).toBeDisabled();
  });
});
