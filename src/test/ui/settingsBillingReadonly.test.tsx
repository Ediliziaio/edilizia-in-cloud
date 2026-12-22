import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { useSettingsDraftGuard } from "@/hooks/useSettingsDraftGuard";
import SettingsFatturazioneUnified from "@/pages/azienda/settings/SettingsFatturazioneUnified";

const state = vi.hoisted(() => ({
  isNative: false, isChosen: true, isLoading: false, isMobile: false,
  mode: "external", chosenAt: null as string | null, switchMode: async () => true,
}));
vi.mock("@/contexts/BillingModeContext", () => ({ useBillingMode: () => state }));
const permessi = vi.hoisted(() => ({ canViewSettingsIntegrations: true }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => permessi }));
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => state.isMobile }));
vi.mock("@/pages/azienda/settings/SettingsBilling", () => ({ default: () => <p>Provider</p> }));
vi.mock("@/pages/azienda/fatturazione/ImpostazioniFatturazione", () => ({ default: () => <><label htmlFor="billing-name">Ragione sociale</label><input id="billing-name" /><button>Salva configurazione</button></> }));
vi.mock("@/components/contabilita/ContabilitaInCasa", () => ({ ContabilitaInCasa: () => <p>Contabilità generale in casa</p> }));
function View() { return <MemoryRouter initialEntries={["/azienda/impostazioni/fatturazione?tab=nativa"]}><SettingsFatturazioneUnified /></MemoryRouter>; }
beforeEach(() => { state.mode = "external"; state.isNative = false; state.isChosen = true; state.isLoading = false; state.isMobile = false; });
afterEach(cleanup);
describe("Configurazione fatturazione: sola lettura reale", () => {
  it("modalità esterna disabilita campi, pulsanti e focus della configurazione nativa", async () => {
    render(<View />);
    const button = await screen.findByRole("button", { name: "Salva configurazione" });
    expect(button).toBeDisabled();
    expect(screen.getByLabelText("Ragione sociale")).toBeDisabled();
    expect(button.closest("fieldset")).toHaveAttribute("inert");
  });
  it("rimuove il blocco quando la modalità diventa nativa", async () => {
    const { rerender } = render(<View />);
    await screen.findByRole("button", { name: "Salva configurazione" });
    state.isNative = true;
    rerender(<View />);
    const button = screen.getByRole("button", { name: "Salva configurazione" });
    expect(button).toBeEnabled();
    expect(button.closest("fieldset")).not.toHaveAttribute("inert");
  });
  it("in caricamento non permette modifiche", async () => {
    state.isNative = true; state.isLoading = true;
    render(<View />);
    expect(await screen.findByRole("button", { name: "Salva configurazione" })).toBeDisabled();
  });
  it("mantiene la regola mobile: configurazione da tablet o computer", () => {
    state.isMobile = true; render(<View />);
    expect(screen.getByText("Si imposta da computer o tablet")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Salva configurazione" })).toBeNull();
  });
});

function Indirizzo() { const l = useLocation(); return <output aria-label="indirizzo">{l.pathname + l.search}</output>; }
function Vista({ percorso }: { percorso: string }) {
  return <MemoryRouter initialEntries={[percorso]}><SettingsFatturazioneUnified /><Indirizzo /></MemoryRouter>;
}
const indirizzo = () => screen.getByLabelText("indirizzo").textContent;
const PAGINA = "/azienda/impostazioni/fatturazione";

describe("Fatturazione: una scelta sola, e sotto le impostazioni di quel modo", () => {
  it("il modo in cui fatturi è scritto una volta, senza schede doppie né Cassa in Cloud", async () => {
    state.isNative = true; state.mode = "native";
    render(<Vista percorso={PAGINA} />);
    expect(await screen.findByRole("button", { name: "Salva configurazione" })).toBeEnabled();
    expect(screen.getAllByText(/Con Edilizia in Cloud|Fatturi con Edilizia in Cloud/)).toHaveLength(1);
    expect(screen.queryByRole("tablist")).toBeNull();
    expect(screen.queryByText(/Cassa in Cloud/)).toBeNull();
    expect(screen.queryByText("Provider")).toBeNull();
  });

  it("«Cambia» apre le due possibilità e «Chiudi» le richiude", () => {
    render(<Vista percorso={PAGINA} />);
    expect(screen.queryByRole("heading", { name: "Come fatturi?" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Cambia" }));
    expect(screen.getByRole("heading", { name: "Come fatturi?" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Chiudi" }));
    expect(screen.queryByRole("heading", { name: "Come fatturi?" })).toBeNull();
  });

  it("chi non ha ancora scelto trova la domanda aperta", () => {
    state.isChosen = false;
    render(<Vista percorso={PAGINA} />);
    expect(screen.getByRole("heading", { name: "Come fatturi?" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Cambia" })).toBeNull();
  });

  it("con un altro programma si vede il programma collegato", async () => {
    render(<Vista percorso={PAGINA} />);
    expect(await screen.findByText("Provider")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Salva configurazione" })).toBeNull();
  });

  it("con Edilizia in Cloud il recupero delle fatture resta raggiungibile, e si torna indietro", async () => {
    state.isNative = true; state.mode = "native";
    render(<Vista percorso={PAGINA} />);
    fireEvent.click(screen.getByRole("button", { name: "Recupero fatture e programmi collegati" }));
    expect(await screen.findByText("Provider")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Torna alle tue impostazioni" }));
    expect(await screen.findByRole("button", { name: "Salva configurazione" })).toBeEnabled();
  });

  it("con modifiche non salvate chiede conferma prima di cambiare vista", async () => {
    state.isNative = true; state.mode = "native";
    const conferma = vi.spyOn(window, "confirm").mockReturnValue(false);
    function Bozza(): null { useSettingsDraftGuard(true); return null; }
    render(<><Vista percorso={PAGINA} /><MemoryRouter><Bozza /></MemoryRouter></>);
    fireEvent.click(screen.getByRole("button", { name: "Recupero fatture e programmi collegati" }));
    expect(conferma).toHaveBeenCalledTimes(1);
    expect(indirizzo()).toBe(PAGINA);
    conferma.mockRestore();
  });

  it("il vecchio indirizzo della cassa porta alle Integrazioni, già aperta", () => {
    render(<Vista percorso={`${PAGINA}?tab=cassa`} />);
    expect(indirizzo()).toBe("/azienda/impostazioni/integrazioni?apri=cassa-in-cloud");
  });

  it("chi non può aprire le Integrazioni arriva agli scontrini, non a una pagina vietata", () => {
    permessi.canViewSettingsIntegrations = false;
    render(<Vista percorso={`${PAGINA}?tab=cassa`} />);
    permessi.canViewSettingsIntegrations = true;
    expect(indirizzo()).toBe("/azienda/documenti/scontrini");
  });

  it("chi non ha mai scelto lo legge nella scheda in sola lettura, e il pulsante porta alla scelta", async () => {
    state.isChosen = false;
    render(<Vista percorso="/azienda/impostazioni/fatturazione?tab=nativa" />);
    expect(screen.getByText("Per ora si possono solo guardare")).toBeInTheDocument();
    expect(screen.getByText(/Non hai ancora scelto come fatturi\. Queste impostazioni servono se scegli/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Scegli «Con Edilizia in Cloud»/ }));
    expect(document.activeElement?.id).toBe("come-fatturi-nativa");
  });

  it("chi fattura con un altro programma lo legge nella scheda in sola lettura", () => {
    render(<Vista percorso="/azienda/impostazioni/fatturazione?tab=nativa" />);
    expect(screen.getByText(/Oggi fatturi con un altro programma, quindi queste impostazioni non servono/)).toBeInTheDocument();
  });

  it("chi fattura con Edilizia in Cloud non vede l'avviso di sola lettura", () => {
    state.isNative = true;
    render(<Vista percorso="/azienda/impostazioni/fatturazione?tab=nativa" />);
    expect(screen.queryByText("Per ora si possono solo guardare")).toBeNull();
  });

  it("da telefono si dice come fatturi oggi, senza la scelta né le schede", () => {
    state.isMobile = true;
    state.isChosen = false;
    const { rerender } = render(<Vista percorso="/azienda/impostazioni/fatturazione" />);
    expect(screen.getByText("Non hai ancora scelto come fatturi.")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Come fatturi?" })).toBeNull();
    expect(screen.queryByRole("tablist")).toBeNull();
    state.isChosen = true; state.isNative = true;
    rerender(<Vista percorso="/azienda/impostazioni/fatturazione" />);
    expect(screen.getByText("Oggi fatturi con Edilizia in Cloud.")).toBeInTheDocument();
    state.isNative = false;
    rerender(<Vista percorso="/azienda/impostazioni/fatturazione" />);
    expect(screen.getByText("Oggi fatturi con un altro programma.")).toBeInTheDocument();
  });

  it("dopo aver scelto, la scelta si richiude e la pagina mostra le impostazioni di quel modo", async () => {
    render(<Vista percorso="/azienda/impostazioni/fatturazione?tab=esterna" />);
    fireEvent.click(screen.getByRole("button", { name: "Cambia" }));
    fireEvent.click(screen.getByRole("button", { name: /Con Edilizia in Cloud/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Sì, fatturo con Edilizia in Cloud" }));
    await vi.waitFor(() => expect(screen.queryByRole("heading", { name: "Come fatturi?" })).toBeNull());
    await vi.waitFor(() => expect(indirizzo()).toBe(PAGINA));
    await vi.waitFor(() => expect(screen.getByRole("button", { name: "Cambia" })).toHaveFocus());
  });

  it("mentre carica non dice «non hai ancora scelto»", () => {
    state.isMobile = true; state.isLoading = true; state.isChosen = false;
    render(<Vista percorso="/azienda/impostazioni/fatturazione" />);
    expect(screen.getByText("Si imposta da computer o tablet")).toBeInTheDocument();
    expect(screen.queryByText(/Non hai ancora scelto/)).toBeNull();
  });
});
