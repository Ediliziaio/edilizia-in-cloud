/** Fotovoltaico, passo «Immobile»: si vedono solo le domande che servono, e i valori già scritti non si perdono. */
import { useState } from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke }, from: vi.fn(), auth: { getSession: vi.fn(), onAuthStateChange: vi.fn() } } }));
vi.mock("@/components/preventivatore/SelezionaCliente", () => ({ SelezionaCliente: (): null => null, tipoDaScelta: (): string => "privato" }));
vi.mock("@/hooks/useAggiornaContattoDalPreventivo", () => ({ useAggiornaContattoDalPreventivo: (): void => undefined }));
import { Step2Immobile } from "@/pages/azienda/fotovoltaico/FotovoltaicoWizard";
import { INITIAL } from "@/pages/azienda/fotovoltaico/FotovoltaicoWizard/constants";
import { profiloPrivato } from "@/pages/azienda/fotovoltaico/FotovoltaicoWizard/helpers";
import type { WizardData } from "@/pages/azienda/fotovoltaico/FotovoltaicoWizard/types";

const ultimo = () => JSON.parse(screen.getByTestId("dati").textContent!) as WizardData;
function Prova({ iniziale }: { iniziale: Partial<WizardData> }) {
  const [data, setData] = useState<WizardData>({ ...INITIAL, ...iniziale });
  return <><Step2Immobile data={data} update={(k, v) => setData((d) => ({ ...d, [k]: v }))} /><output data-testid="dati" hidden>{JSON.stringify(data)}</output></>;
}
const MILANO = { indirizzo: "Via Roma 12, Milano", latitudine: 45.4642, longitudine: 9.19 };
const lat = () => screen.getByLabelText(/Latitudine/);

beforeEach(() => { invoke.mockReset(); });

describe("coordinate", () => {
  it("trovate: chiuse, si aprono con un tocco e si correggono senza che il campo sparisca", () => {
    render(<Prova iniziale={MILANO} />);
    expect(lat()).not.toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: /Coordinate/ }));
    expect(lat()).toBeVisible();
    fireEvent.change(lat(), { target: { value: "45.5" } });
    expect(lat()).toBeVisible();
    expect(ultimo().latitudine).toBe(45.5);
  });
  it("mancanti o fuori Italia: sempre in vista; scritte a mano restano aperte", () => {
    const { unmount } = render(<Prova iniziale={{}} />);
    expect(lat()).toBeVisible();
    fireEvent.change(lat(), { target: { value: "45" } });
    fireEvent.change(screen.getByLabelText(/Longitudine/), { target: { value: "9" } });
    expect(screen.getByLabelText(/Longitudine/)).toBeVisible();
    unmount();
    render(<Prova iniziale={{ latitudine: 51.5, longitudine: 0 }} />);
    expect(lat()).toBeVisible();
    expect(screen.getByText("Coordinate fuori Italia")).toBeInTheDocument();
  });
  it("indirizzo cambiato e non trovato: le coordinate di prima si fanno vedere", async () => {
    invoke.mockResolvedValue({ data: {}, error: null });
    render(<Prova iniziale={MILANO} />);
    fireEvent.blur(screen.getByLabelText("Indirizzo completo *"));
    await waitFor(() => expect(screen.getByText(/Non ho trovato la posizione/)).toBeInTheDocument());
    expect(lat()).toBeVisible();
    expect(ultimo().latitudine).toBe(MILANO.latitudine);
  });
  it("trovate dal servizio: si compilano e restano chiuse", async () => {
    invoke.mockResolvedValue({ data: { lat: 45.07, lng: 7.68, comune: "Torino" }, error: null });
    render(<Prova iniziale={{ indirizzo: "Via Po 1, Torino" }} />);
    fireEvent.blur(screen.getByLabelText("Indirizzo completo *"));
    await waitFor(() => expect(ultimo().latitudine).toBe(45.07));
    expect(lat()).not.toBeVisible();
  });
});

it("superficie e abitanti: secondari, ma i valori già scritti si leggono e restano modificabili", () => {
  render(<Prova iniziale={{ ...MILANO, superficie_immobile_mq: 120, popolazione_comune: 8000 }} />);
  expect(screen.getByText(/120 m² · 8\.?000 abitanti/)).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("Abitanti del comune"), { target: { value: "" } });
  expect(ultimo().popolazione_comune).toBeNull();
  expect(ultimo().superficie_immobile_mq).toBe(120);
});

describe("prima o seconda casa", () => {
  it("il profilo del privato segue la risposta; gli altri profili non si toccano", () => {
    const { unmount } = render(<Prova iniziale={MILANO} />);
    fireEvent.click(screen.getByRole("button", { name: /Seconda casa/ }));
    expect(ultimo()).toMatchObject({ prima_casa: false, archetipo: "privato_seconda" });
    unmount();
    render(<Prova iniziale={{ ...MILANO, archetipo: "privato_isee" }} />);
    fireEvent.click(screen.getByRole("button", { name: /Seconda casa/ }));
    expect(ultimo()).toMatchObject({ prima_casa: false, archetipo: "privato_isee" });
    expect(profiloPrivato(true)).toBe("privato_prima");
  });
  it("la schermata promette la detrazione solo a chi il calcolo la dà: privato e abitazione", () => {
    const { unmount } = render(<Prova iniziale={{ ...MILANO, cliente_tipo: "privato" }} />);
    expect(screen.getByText("Detrazione 50%")).toBeInTheDocument();
    unmount();
    render(<Prova iniziale={{ ...MILANO, cliente_tipo: "azienda", archetipo: "pmi" }} />);
    expect(screen.queryByText("Detrazione 50%")).not.toBeInTheDocument();
    expect(screen.getByText(/Detrazione casa solo per i privati/)).toBeInTheDocument();
  });
});
