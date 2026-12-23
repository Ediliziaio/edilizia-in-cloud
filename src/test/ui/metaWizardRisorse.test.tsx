import { act, fireEvent, render, screen, cleanup } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { forwardRef, useImperativeHandle } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Integration, MetaWizardStep } from "@/types/integrations";

type Asset = { id: string; asset_type: string; asset_name: string; selected: boolean };
const { state } = vi.hoisted(() => ({ state: { assets: [] as Asset[], loading: false, salvando: false, moduliMontati: 0, purge: vi.fn().mockResolvedValue({}) } }));
const pagina = (id: string, selected = true): Asset => ({ id, asset_type: "page", asset_name: `Pagina ${id}`, selected });
const conto = (id: string, selected = true): Asset => ({ id, asset_type: "ad_account", asset_name: `Conto ${id}`, selected });
vi.mock("@/hooks/useMetaIntegration", () => ({ useMetaIntegration: () => ({
  assets: state.assets, pages: state.assets.filter((a) => a.asset_type === "page"),
  selectedPages: state.assets.filter((a) => a.asset_type === "page" && a.selected),
  forms: [{ form_id: "m1", form_name: "Tetto", status: "active" }], mappings: [] as unknown[], companyId: "cliente", isLoadingPages: state.loading,
  callProxy: state.purge, disconnect: { isPending: false }, togglePageSelection: { isPending: state.salvando },
  updateFormStatus: { isPending: false }, saveMapping: { isPending: false }, refetchAssets: vi.fn(),
}) }));
vi.mock("@/components/integrations/steps/PageSelectionStep", () => ({ PageSelectionStep: () => <p>Scelta risorse</p> }));
vi.mock("@/components/integrations/steps/AdAccountSelectionStep", () => ({ AdAccountSelectionStep: () => <p>Scelta account pubblicitario</p> }));
vi.mock("@/components/integrations/steps/FormListStep", async () => {
  const { useEffect } = await import("react");
  return { FormListStep: ({ onMapFields }: { onMapFields: (id: string, nome: string) => void }) => {
    useEffect(() => { state.moduliMontati++; }, []);
    return <button onClick={() => onMapFields("m1", "Tetto")}>Mappa Tetto</button>;
  } };
});
vi.mock("@/components/integrations/steps/ActivationStep", () => ({ ActivationStep: () => <p>Riepilogo finale</p> }));
vi.mock("@/components/integrations/steps/OAuthStep", () => ({ OAuthStep: () => <p>Login con Facebook</p> }));
vi.mock("@/components/integrations/steps/FieldMappingStep", () => ({ FieldMappingStep: forwardRef<{ salva: () => void }, { onSaved: () => void; onCambiata: () => void }>(function Finta({ onSaved, onCambiata }, ref) {
  useImperativeHandle(ref, () => ({ salva: onSaved }));
  return <button onClick={onCambiata}>Cambia un campo</button>;
}) }));
vi.mock("@/components/integrations/IntegrationLogsPanel", () => ({ IntegrationLogsPanel: () => <p>Eventi ricevuti</p> }));
import { MetaIntegrationWizard } from "@/components/integrations/MetaIntegrationWizard";

afterEach(() => { cleanup(); state.assets = []; state.loading = false; state.salvando = false; state.moduliMontati = 0; state.purge.mockClear(); });
function setup(assets: Asset[], opzioni: { initialStep?: MetaWizardStep; status?: string } = {}) {
  state.assets = assets;
  const close = vi.fn(), complete = vi.fn(), client = new QueryClient();
  const vista = () => <QueryClientProvider client={client}><MetaIntegrationWizard open onOpenChange={close} onComplete={complete} initialStep={opzioni.initialStep} integration={{ status: opzioni.status ?? "connected", id: "integrazione" } as Integration} /></QueryClientProvider>;
  const { rerender } = render(vista());
  return { close, complete, aggiorna: (nuovi: Asset[]) => { state.assets = nuovi; rerender(vista()); } };
}
const fase = (nome: RegExp) => screen.getByRole("button", { name: nome });
const premi = (nome: string | RegExp) => fireEvent.click(screen.getByRole("button", { name: nome }));

describe("Pop-up Meta: fasi", () => {
  it("con tutto già scelto si apre sui moduli, e da lì si salva subito", () => {
    const { close, complete } = setup([pagina("a")]);
    expect(fase(/Moduli lead/)).toHaveAttribute("aria-current", "step");
    premi("Salva e chiudi");
    expect(complete).toHaveBeenCalledOnce();
    expect(close).toHaveBeenCalledWith(false);
    expect(state.purge).not.toHaveBeenCalled();
  });
  it("si apre sulle pagine se c'è ancora da scegliere, e spuntarne una non fa saltare fase", () => {
    const { aggiorna } = setup([pagina("a", false)]);
    expect(screen.getByText("Scelta risorse")).toBeInTheDocument();
    aggiorna([pagina("a")]);
    expect(screen.getByText("Scelta risorse")).toBeInTheDocument();
  });
  it("si passa da una fase all'altra con un clic, avanti e indietro, senza ricaricare i moduli", () => {
    setup([pagina("a")]);
    premi(/Riepilogo/);
    expect(screen.getByText("Riepilogo finale")).toBeInTheDocument();
    premi(/Pagine/);
    expect(screen.getByText("Scelta risorse")).toBeInTheDocument();
    premi(/Pubblicità/);
    expect(screen.getByText("Scelta account pubblicitario")).toBeInTheDocument();
    premi(/Moduli lead/);
    expect(screen.getByRole("button", { name: "Mappa Tetto" })).toBeVisible();
    expect(state.moduliMontati).toBe(1);
  });
  it("cambiare fase non cancella le pagine non scelte: succede solo chiudendo", () => {
    setup([pagina("a"), pagina("b", false)]);
    premi(/Moduli lead/);
    premi(/Riepilogo/);
    expect(state.purge).not.toHaveBeenCalled();
    premi("Salva e chiudi");
    expect(state.purge).toHaveBeenCalledWith("purge-unselected");
  });
  it("con la X conferma le scelte cambiate, ma non quelle ancora da fare", () => {
    const { close } = setup([pagina("a"), pagina("b", false)]);
    premi("Chiudi");
    expect(close).toHaveBeenCalledWith(false);
    expect(state.purge).not.toHaveBeenCalled();
    cleanup();
    const seconda = setup([pagina("a"), pagina("b", false)]);
    seconda.aggiorna([pagina("a"), pagina("b")]);
    premi("Chiudi");
    expect(state.purge).toHaveBeenCalledWith("purge-unselected");
  });
  it("senza nessuna pagina scelta non conferma niente: cancellerebbe tutto", () => {
    const { aggiorna, close } = setup([pagina("a")]);
    aggiorna([pagina("a", false)]);
    premi("Salva e chiudi");
    expect(close).toHaveBeenCalledWith(false);
    expect(state.purge).not.toHaveBeenCalled();
  });
  it("mentre una scelta si sta salvando, «Salva e chiudi» aspetta", () => {
    state.salvando = true;
    setup([pagina("a"), conto("x")]);
    expect(screen.getByRole("button", { name: "Salva e chiudi" })).toBeDisabled();
  });
  it("chiudendo appena spuntata una pagina aspetta che sia registrata, poi conferma", () => {
    const { aggiorna, close } = setup([pagina("a")]);
    state.loading = true;
    aggiorna([pagina("a")]);
    premi("Chiudi");
    expect(close).not.toHaveBeenCalled();
    state.loading = false;
    aggiorna([pagina("a"), pagina("b")]);
    expect(state.purge).toHaveBeenCalledWith("purge-unselected");
    expect(close).toHaveBeenCalledWith(false);
  });
  it("chiede conferma solo se si perde una mappatura cambiata", () => {
    const { close } = setup([pagina("a")]);
    premi("Mappa Tetto");
    premi("Torna ai moduli");
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    premi("Mappa Tetto");
    premi("Cambia un campo");
    premi("Chiudi");
    expect(screen.getByRole("alertdialog", { name: "Uscire senza salvare?" })).toBeInTheDocument();
    expect(close).not.toHaveBeenCalled();
    premi("Continua a modificare");
    premi(/Riepilogo/);
    act(() => premi("Salva mappatura"));
    expect(screen.getByText("Riepilogo finale")).toBeInTheDocument();
  });
  it("da collegati si può rifare il login con Facebook e aprire il registro", () => {
    setup([pagina("a")]);
    premi("Aggiorna permessi");
    expect(screen.getByText("Login con Facebook")).toBeInTheDocument();
    premi("Registro");
    expect(screen.getByText("Eventi ricevuti")).toBeInTheDocument();
  });
  it("da scollegati si parte dal login, senza fasi", () => {
    setup([], { status: "disconnected", initialStep: "ad_account" });
    expect(screen.getByText("Login con Facebook")).toBeInTheDocument();
    expect(screen.queryByRole("navigation", { name: "Fasi" })).not.toBeInTheDocument();
  });
});
