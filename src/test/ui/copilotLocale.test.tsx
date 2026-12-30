import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { ComandoLocale } from "@/components/silvio/ComandoLocale";
import { AvvioTitolare, VerificaAvvio } from "@/components/onboarding/VerificaAvvio";
import { AssistenzaApp } from "@/lib/navigazione/assistenzaApp";
import { leggiAvvio } from "@/components/onboarding/leggiAvvio";

const mock = vi.hoisted(() => ({ abilitato: true, leggi: vi.fn() }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({
  isAdmin: true, canViewScadenzario: mock.abilitato, canViewOrders: true, canEditOrders: true,
  canViewCosts: true, canEditSettingsProfile: true, canViewSettingsProfile: true,
}) }));
vi.mock("@/hooks/useFeatureFlags", () => ({ useFeatureFlags: () => ({ getFeatureAccessLevel: () => "enabled" }) }));
vi.mock("@/hooks/useSubscriptionLimits", () => ({ useSubscriptionLimits: () => ({ isModuleEnabled: () => true }) }));
vi.mock("@/lib/campo/lingua/LinguaCampo", () => ({ useT: () => (s: string) => s }));
vi.mock("@/components/onboarding/leggiAvvio", () => ({ leggiAvvio: mock.leggi }));
afterEach(() => { cleanup(); mock.abilitato = true; vi.clearAllMocks(); });

it("mostra l’opzione locale, attende il clic e rispetta la revoca", () => {
  const apri = vi.fn();
  const ui = render(<ComandoLocale testo="crediti aperti" apri={apri} />);
  expect(apri).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button"));
  expect(apri).toHaveBeenCalledWith("/azienda/scadenzario?vista=da_incassare&periodo=anno&anno=all");
  mock.abilitato = false;
  ui.rerender(<ComandoLocale testo="crediti aperti" apri={apri} />);
  expect(screen.queryByRole("button")).toBeNull();
});
it("senza il canale di supporto non offre la chat", () => {
  const apri = vi.fn();
  const ui = render(<ComandoLocale testo="assistenza" apri={vi.fn()} />);
  expect(screen.queryByRole("button")).toBeNull();
  ui.rerender(<AssistenzaApp.Provider value={{ apri, daLeggere: 0 }}><ComandoLocale testo="assistenza" apri={vi.fn()} /></AssistenzaApp.Provider>);
  fireEvent.click(screen.getByRole("button"));
  expect(apri).toHaveBeenCalledOnce();
});
it.each([true, false])("verifica su richiesta e isola il cambio di azienda, campo %s", async campo => {
  const C = campo ? VerificaAvvio : AvvioTitolare;
  const client = new QueryClient();
  const vista = (azienda: string) => <MemoryRouter><QueryClientProvider client={client}>
    <C key={azienda} azienda={azienda} utente="u" campo={campo} />
  </QueryClientProvider></MemoryRouter>;
  mock.leggi.mockResolvedValue({ testo:"Risultato A", azione:"Apri", url:"/demo" });
  const ui = render(vista("a"));
  expect(leggiAvvio).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button"));
  expect(await screen.findByText("Risultato A")).toBeVisible();
  ui.rerender(vista("b"));
  expect(screen.queryByText("Risultato A")).toBeNull();
  client.clear();
});
it("il percorso visivo richiede una scelta separata e apre solo la schermata", () => {
  const apri = vi.fn();
  render(<ComandoLocale testo="nuova commessa" apri={apri} />);
  fireEvent.click(screen.getByText("Spiegami"));
  expect(apri).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Mostrami dove"));
  expect(apri).toHaveBeenCalledWith("/azienda/ordini/nuovo",true);
});
