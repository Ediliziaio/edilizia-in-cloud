import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import Percorso from "@/components/guide/Procedura";
import { creaMetricheGuide, ContestoStatistiche } from "@/components/guide/statisticheGuide";

vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ isAdmin: true }) }));
vi.mock("@/hooks/useVociImpostazioni", () => ({
  useVociImpostazioni: () => ({ voci: [{ url: "/azienda/impostazioni/profilo" }, {url:"/azienda/impostazioni/fatturazione"}], isMobile: false }),
}));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  Reflect.deleteProperty(document, "elementFromPoint");
});

it("segue il clic volontario, nasconde il bersaglio coperto e distingue le conferme", async () => {
  const guida = {"numero": 1, "percorso": "/azienda/impostazioni/profilo", "titolo": "Come cambio la denominazione della società nel profilo aziendale?", "passi": ["Nel «Profilo aziendale» scegli «Dati» o scorri fino a «Dati dell’azienda».", "In «Dati generali» sostituisci il contenuto di «Ragione sociale» con la denominazione completa, inclusa la forma societaria.", "Rileggi il nome e premi «Salva dati aziendali»."], "attenzione": "Ti serve il permesso di modifica del profilo aziendale. Per correggere i dati indicati come bloccati nella riga «Account» contatta l’assistenza.", "verifica": "Dopo «Dati aziendali salvati», riapri la pagina e confronta la ragione sociale con quella riportata nei documenti dell’impresa."};
  const metriche = creaMetricheGuide();
  const salva = vi.fn();
  const chiudi = vi.fn();
  render(<MemoryRouter initialEntries={[guida.percorso]}>
    <ContestoStatistiche.Provider value={metriche}>
      <button role="tab" data-guide-id="profilo-scheda-dati">Dati</button>
      <input aria-label="Ragione sociale" data-guide-id="profilo-ragione-sociale"/>
      <button onClick={salva} data-guide-id="profilo-salva">Salva</button>
      <Percorso guida={guida} chiudi={chiudi} />
    </ContestoStatistiche.Provider>
  </MemoryRouter>);
  const tab = screen.getByRole("tab");
  const campo = screen.getByLabelText("Ragione sociale");
  let visibile: Element = tab;
  Object.defineProperty(document, "elementFromPoint", { configurable: true, value: () => visibile });
  for (const el of [tab, campo]) {
    vi.spyOn(el, "getClientRects").mockReturnValue([el.getBoundingClientRect()] as unknown as DOMRectList);
  }
  const pointer = () => document.querySelector(".ring-orange-500");
  await waitFor(() => expect(pointer()).toBeTruthy());
  expect(metriche.leggi().conteggi.azioneOsservata).toBeUndefined();
  fireEvent.click(tab);
  expect(screen.getByText("Passaggio 2 di 3")).toBeTruthy();
  visibile = campo;
  fireEvent.scroll(window);
  await waitFor(() => expect(pointer()).toBeTruthy());
  visibile = document.body;
  fireEvent.scroll(window);
  expect(pointer()).toBeNull();
  fireEvent.click(screen.getByText("Avanti"));
  fireEvent.click(screen.getByText("Avanti"));
  expect(metriche.leggi().conteggi).toMatchObject({ passoLetto: 3, azioneOsservata: 1 });
  expect(metriche.leggi().conteggi.esitoConfermato).toBeUndefined();
  fireEvent.click(screen.getByText("Ho verificato il risultato"));
  expect(chiudi).toHaveBeenCalledOnce();
  expect(metriche.leggi().conteggi.esitoConfermato).toBe(1);
  expect(salva).not.toHaveBeenCalled();
});

it("distingue la prima scelta dal comando Cambia mancante", async () => {
  const guida = {"numero": 360, "percorso": "/azienda/impostazioni/fatturazione", "titolo": "Dove vedo quale programma usa l’azienda per emettere le fatture?", "passi": ["Apri «Impostazioni» e scegli «Fatturazione». Leggi la fascia in alto. Se trovi già «Come fatturi?» senza una spunta, la scelta è ancora da registrare.", "Se la fascia riporta il sistema in uso, premi «Cambia». In «Come fatturi?» individua la spunta su «Con un altro programma» o «Con Edilizia in Cloud».", "Premi «Chiudi» se presente e confronta la fascia con il testo iniziale. Se è la prima configurazione, esci senza selezionare una scheda."], "attenzione": "Per una semplice verifica non premere le due opzioni. Alla prima configurazione una scelta può essere registrata anche senza ulteriore conferma.", "verifica": "Riaprendo «Fatturazione» devi ritrovare la stessa indicazione iniziale. Nella demo è rimasta «Fatturi con Edilizia in Cloud»."};
  render(<MemoryRouter initialEntries={[guida.percorso]}>
    <div data-guide-id="fatt-prima-scelta">Come fatturi?</div>
    <Percorso guida={guida} chiudi={vi.fn()} />
  </MemoryRouter>);
  const el = screen.getByText("Come fatturi?");
  vi.spyOn(el, "getClientRects").mockReturnValue([el.getBoundingClientRect()] as unknown as DOMRectList);
  await screen.findByText(/Chiudi la guida senza scegliere un programma/);
  expect(screen.queryByText(/Comando non visibile/)).toBeNull();
});
