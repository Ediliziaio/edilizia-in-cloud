import { lazy } from "react";
/**
 * La testata di ogni pagina delle impostazioni: il titolo è il nome che la pagina ha nel menu e la frase (dal 25/11/2026
 * solo per i lettori di schermo) dice a cosa
 * serve.
 */
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, fireEvent, act } from "@testing-library/react";
import { MemoryRouter, Route, Routes, Link } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { SettingsLayout } from "@/components/layouts/SettingsLayout";

vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: null as null }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ isAdmin: true, isLoading: false }) }));
vi.mock("@/hooks/useStatoPiano", () => ({ useStatoPiano: () => ({ stato: { tuttoVisibile: true } }) }));
const schermo = vi.hoisted(() => ({ telefono: false }));
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => schermo.telefono }));

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
});
afterEach(() => { cleanup(); schermo.telefono = false; });

function apri(percorso: string) {
  render(
    <QueryClientProvider client={new QueryClient({defaultOptions:{queries:{retry:false}}})}>
    <MemoryRouter initialEntries={[percorso]}>
      <Routes>
        <Route path="/azienda/impostazioni" element={<SettingsLayout />}>
          <Route index element={<p>L'elenco</p>} />
          <Route path=":pagina" element={<p>La pagina</p>} />
        </Route>
      </Routes>
    </MemoryRouter>
    </QueryClientProvider>,
  );
  return screen.getByRole("heading", { level: 1 }).textContent;
}
const frase = () => document.querySelector("header + p")?.textContent;

describe("testata delle impostazioni", () => {
  it.each([
    ["preferenze-email", "Email dell'azienda", "Nome del mittente, risposte, logo e colori delle email aziendali"],
    ["ai-automazioni", "Cosa fa Silvio da solo", "Per ogni azione scegli se Silvio la propone, chiede conferma o la esegue"],
    ["ai-test-lab", "AI Test Lab", "Confronto di costo, velocità e qualità dei modelli AI. Solo azienda dimostrativa"],
    ["listini-serramenti", "Listini serramenti", "Fornitori di infissi, sconti di default e matrice dei prezzi"],
    ["crediti", "Crediti e ricariche", "Il saldo per AI, email, WhatsApp e SMS; la ricarica anche automatica"],
    ["fatturazione", "Fatturazione", "Come fatturi: con un altro programma o con Edilizia in Cloud, e i dati che escono sulle fatture"],
    ["notifiche", "Notifiche", "Quali avvisi ricevi, su quale dispositivo e in quali orari"],
  ])("%s", (pagina, titolo, descrizione) => {
    expect(apri(`/azienda/impostazioni/${pagina}`)).toBe(titolo);
    expect(frase()).toBe(descrizione);
  });

  it("le pagine con le schede hanno il titolo del gruppo, con la sua frase", () => {
    expect(apri("/azienda/impostazioni/margini")).toBe("Modelli preventivi e contratti");
    expect(frase()).toMatch(/^Modelli di preventivi, contratti e lavori extra/);
  });

  it("l'elenco delle impostazioni ha il titolo di sempre", () => {
    expect(apri("/azienda/impostazioni")).toBe("Impostazioni");
  });

  it("la pagina senza titolo loro (il Bot WhatsApp «classico») mostra «Impostazioni»", () => {
    expect(apri("/azienda/impostazioni/whatsapp-bot")).toBe("Impostazioni");
  });
});

describe("da telefono", () => {
  // Fino al 24/12/2026 «Kit e pacchetti» offriva le schede «Prodotti» e «Manodopera e servizi», che da telefono non si
  // aprono: a toccarle si finiva all'elenco delle impostazioni.
  it("«Kit e pacchetti» ha il suo nome e nessuna scheda che rimanda via", () => {
    expect(apri("/azienda/impostazioni/bundle")).toBe("Listino");
    expect(screen.getByRole("link", { name: "Prodotti" })).toBeInTheDocument();
    cleanup();
    schermo.telefono = true;
    expect(apri("/azienda/impostazioni/bundle")).toBe("Kit e pacchetti");
    expect(screen.queryByText("Prodotti")).toBeNull();
    expect(screen.queryByText("Manodopera e servizi")).toBeNull();
  });
});

it("mostra il caricamento della nuova sezione senza lasciare il contenuto precedente sotto il nuovo titolo", async () => {
  let carica!: (value: {default: () => React.JSX.Element}) => void;
  const Attesa = lazy(() => new Promise<{default: () => React.JSX.Element}>(resolve => {carica = resolve;}));
  render(<QueryClientProvider client={new QueryClient({defaultOptions:{queries:{retry:false}}})}><MemoryRouter initialEntries={["/azienda/impostazioni/notifiche"]}><Link to="/azienda/impostazioni/crediti">Cambia sezione</Link><Routes><Route path="/azienda/impostazioni" element={<SettingsLayout/>}><Route path="notifiche" element={<p>Contenuto precedente</p>}/><Route path="crediti" element={<Attesa/>}/></Route></Routes></MemoryRouter></QueryClientProvider>);
  fireEvent.click(screen.getByRole("link",{name:"Cambia sezione"}));
  expect(await screen.findByText("Caricamento della sezione…")).toBeInTheDocument();
  expect(screen.queryByText("Contenuto precedente")).not.toBeInTheDocument();
  await act(async()=>carica({default:()=> <p>Contenuto crediti</p>}));
  expect(await screen.findByText("Contenuto crediti")).toBeInTheDocument();
});
