/**
 * «Crea commessa» dal popover di Programmazione (29/11/2026): il modulo parte
 * già compilato con quello che l'utente aveva scritto e col giorno in
 * preparazione, e non crea niente finché manca il minimo.
 */
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NuovaCommessaVeloce } from "@/components/programmazione/NuovaCommessaVeloce";

const stato = vi.hoisted(() => ({
  crea: vi.fn(async (_d: Record<string, unknown>) => ({ esito: { orderId: "o1", giaCreata: false }, commessa: { id: "o1", codice: "ORD-9", cliente: "Mario Rossi", descrizione: "Rifacimento bagno", indirizzo: null, inizio: null } })),
  fase: "ferma" as string,
  errori: null as Record<string, string> | null,
  errore: null as string | null,
  clienti: [] as { id: string; first_name: string | null; last_name: string | null; business_name?: string | null }[],
}));

vi.mock("@/hooks/useEffectiveCompanyId", () => ({ useEffectiveCompanyId: () => "az1" }));
vi.mock("@/hooks/useCompanyCustomers", () => ({
  useCompanyCustomers: () => ({ data: stato.clienti }),
  companyCustomersKeys: { byCompany: (c: string) => ["company-customers", c] },
}));
vi.mock("@/hooks/useCreaCommessaVeloce", () => ({
  useCreaCommessaVeloce: () => ({ crea: stato.crea, fase: stato.fase, errori: stato.errori, errore: stato.errore }),
}));
vi.mock("@/components/shared/CampoIndirizzo", () => ({
  CampoIndirizzo: ({ id, value, onChange }: { id?: string; value: string; onChange: (t: string) => void }) => (
    <input id={id} aria-label="Indirizzo del cantiere" value={value} onChange={(e) => onChange(e.target.value)} />
  ),
}));

const vista = (onFatto = vi.fn()) =>
  render(<NuovaCommessaVeloce testo="Rifacimento bagno" giorno="2026-12-02" onFatto={onFatto} onIndietro={vi.fn()} />);

describe("NuovaCommessaVeloce", () => {
  it("parte dal testo già scritto e dal giorno che si sta programmando", () => {
    stato.fase = "ferma"; stato.errori = null; stato.errore = null; stato.clienti = [];
    vista();
    // Il cliente resta da scegliere: il testo digitato era il lavoro.
    expect(screen.getByLabelText("Cliente")).toHaveValue("");
    expect(screen.getByLabelText("Cosa si fa")).toHaveValue("Rifacimento bagno");
    expect(screen.getByLabelText("Dal")).toHaveValue("2026-12-02");
    expect(screen.getByLabelText("Al (se si sa)")).toHaveValue("");
  });

  it("dice che il cliente lo creerà lui quando il nome non esiste", () => {
    stato.clienti = [];
    vista();
    expect(screen.queryByText(/Creo il cliente/)).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Cliente"), { target: { value: "Bianchi" } });
    expect(screen.getByText(/Creo il cliente «Bianchi»/)).toBeInTheDocument();
  });

  it("scegliendo un cliente esistente non si crea una seconda anagrafica", () => {
    stato.clienti = [{ id: "c1", first_name: "Mario", last_name: "Rossi" }];
    vista();
    fireEvent.change(screen.getByLabelText("Cliente"), { target: { value: "Mario" } });
    fireEvent.click(screen.getByText("Mario Rossi"));
    expect(screen.queryByText(/Creo il cliente/)).not.toBeInTheDocument();
  });

  it("manda al server il minimo, col giorno come inizio lavori", async () => {
    stato.clienti = []; stato.crea.mockClear();
    const onFatto = vi.fn();
    vista(onFatto);
    fireEvent.change(screen.getByLabelText("Cliente"), { target: { value: "Mario Rossi" } });
    fireEvent.change(screen.getByLabelText("Indirizzo del cantiere"), { target: { value: "Via Roma 1" } });
    fireEvent.click(screen.getByRole("button", { name: /Crea e aggiungi/ }));
    await waitFor(() => expect(stato.crea).toHaveBeenCalled());
    expect(stato.crea.mock.calls[0][0]).toMatchObject({
      clienteId: null, clienteNuovo: "Mario Rossi", descrizione: "Rifacimento bagno",
      indirizzo: "Via Roma 1", dal: "2026-12-02", al: null,
    });
    await waitFor(() => expect(onFatto).toHaveBeenCalled());
  });

  it("mentre salva dice a che punto è e non si può premere due volte", () => {
    stato.fase = "commessa";
    vista();
    const b = screen.getByRole("button", { name: /Creo la commessa/ });
    expect(b).toBeDisabled();
    stato.fase = "ferma";
  });

  it("gli errori del server si vedono sul campo giusto", () => {
    stato.errori = { cliente: "Il cliente non è stato creato." };
    vista();
    expect(screen.getByText("Il cliente non è stato creato.")).toBeInTheDocument();
    stato.errori = null;
  });
});
