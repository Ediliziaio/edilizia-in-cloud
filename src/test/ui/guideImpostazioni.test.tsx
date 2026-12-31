import { beforeAll, afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { GuideAzienda, PulsanteGuide } from "@/components/guide/Guide";
import { istruzioniImpostazioni } from "@/components/guide/istruzioniImpostazioni";
import SettingsMobileHub from "@/pages/azienda/settings/SettingsMobileHub";
beforeAll(async () => {
  await Promise.all([import("@/components/guide/GuideImpostazioni"), import("@/components/guide/RisposteGuide")]);
}, 30000);

const profilo = vi.hoisted(() => ({
  mobile: false,
  permessi: { isAdmin: true } as Record<string, boolean>,
}));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: null as null }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => profilo.permessi }));
vi.mock("@/hooks/useStatoPiano", () => ({ useStatoPiano: () => ({ stato: { tuttoVisibile: true } }) }));
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => profilo.mobile }));
vi.mock("@/contexts/BillingModeContext", () => ({ useBillingMode: () => ({ isNative: true }) }));
vi.mock("@/hooks/useCosaManca", () => ({ useCosaManca: () => ({ punti: [] as never[], mancano: [] as never[] }) }));

const archivio = {
  versione: "prova",
  guide: [
    { id: "9", titolo: "Come cambio la sede legale e il numero civico?", percorso: "/azienda/impostazioni/profilo", verificata: true, blocco: 0 },
    { id: "10", titolo: "Come indico che l’ufficio si trova alla sede legale?", percorso: "/azienda/impostazioni/profilo", verificata: true, blocco: 0 },
    { id: "fatt-scartata-sdi", titolo: "Lo SDI mi ha scartato la fattura: cosa faccio?", percorso: "/azienda/documenti?tab=sdi", principale: true, verificata: true, blocco: 0 },
  ],
};
const testi = Object.fromEntries(archivio.guide.map(g => [g.id, {
  passi: ["Apri «Dati».", "Scrivi il nuovo indirizzo.", "Premi «Salva dati aziendali»."], attenzione: "Controlla il CAP.", verifica: "Riapri la pagina.",
  esempio: "La ditta si trasferisce.", errori: [["Il pulsante è spento", "Completa la città."]], faq: [] as [string, string][], correlate: ["10"].filter(x => x !== g.id),
}]));
beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn(async (url: string) => new Response(JSON.stringify(url.includes("indice") ? archivio : testi), { headers: { "content-type": "application/json" } })));
});

function Indirizzo() {
  const { pathname, search, hash } = useLocation();
  return <output>{pathname + search + hash}</output>;
}
function Pannello({ hub = false, accesso = true }) {
  return <MemoryRouter initialEntries={["/azienda/impostazioni"]}>
    <GuideAzienda scope="azienda" accesso={{ impostazioni: accesso, formazione: true, corsi: false, assistenza: false }}
      assistenzaAperta={false} apriCanali={vi.fn()}>
      {hub ? <SettingsMobileHub /> : <PulsanteGuide />}
      <Indirizzo />
    </GuideAzienda>
  </MemoryRouter>;
}
async function apri(hub = false) {
  const view = render(<Pannello hub={hub} />);
  fireEvent.click(screen.getByRole("button", { name: hub ? "Guide delle impostazioni" : "Guide" }));
  await screen.findByLabelText("Guide delle impostazioni", { selector: "section" }, { timeout: 15000 });
  return view;
}
const cerca = (value: string) => fireEvent.change(screen.getByLabelText("Cerca nelle guide"), { target: { value } });
afterEach(() => {
  cleanup();
  profilo.mobile = false;
  profilo.permessi = { isAdmin: true };
});

it("apre le guide dalla panoramica desktop con percorso, passaggi e schede reali", async () => {
  await apri(true);
  const pannello = within(screen.getByRole("dialog"));
  expect(pannello.queryByText("Riprendere un corso")).toBeNull();
  fireEvent.click(pannello.getByText("Il mio profilo"));
  expect(pannello.getByText(/Impostazioni › Azienda e persone › Il mio profilo/)).toBeTruthy();
  const passi = istruzioniImpostazioni["/azienda/impostazioni/mio-profilo"];
  expect(passi.length).toBeGreaterThan(1);
  expect(pannello.getAllByRole("listitem").slice(0, passi.length).map(i => i.textContent)).toEqual(passi);
  expect(pannello.getByRole("link", { name: /Sicurezza profilo/ })).toHaveAttribute("href", "/azienda/impostazioni/mio-profilo?tab=sicurezza");
  expect(pannello.getByRole("link", { name: "Apri Il mio profilo" })).toHaveAttribute("href", "/azienda/impostazioni/mio-profilo");
}, 15000);

it("cerca con sinonimi e conserva scheda e ancora all'apertura", async () => {
  await apri();
  cerca("impostazioni tentativi sbagliati");
  fireEvent.click(screen.getByText("Regole di sicurezza dell'azienda", { selector: "strong" }));
  fireEvent.click(screen.getByRole("link", { name: /Apri Regole di sicurezza/ }));
  expect(screen.getByText("/azienda/impostazioni/sicurezza-privacy?tab=regole#regole-azienda")).toBeTruthy();
  expect(screen.queryByRole("dialog")).toBeNull();
});

it("ritira la sottovoce riservata al cambio permesso e mantiene quelle ammesse", async () => {
  const view = await apri();
  cerca("Commercialista");
  fireEvent.click(screen.getByText("Commercialista"));
  expect(screen.getByRole("link", { name: "Apri Commercialista" })).toBeTruthy();
  profilo.permessi = { canViewSettingsPeople: true };
  view.rerender(<Pannello />);
  expect(screen.queryByText("Commercialista")).toBeNull();
  expect(screen.queryByRole("link", { name: "Apri Commercialista" })).toBeNull();
  cerca("dipendenti");
  expect(screen.getByText("Dipendenti e operai")).toBeTruthy();
  cerca("Logo aziendale");
  expect(screen.getByText("Mostra tutte")).toBeTruthy();
  fireEvent.click(screen.getByText("Mostra tutte"));
  expect(screen.getByText("Riprendere un corso")).toBeTruthy();
});

it("esclude le pagine nascoste nell'hub mobile e le schede da computer", async () => {
  profilo.mobile = true;
  await apri();
  expect(screen.queryByText("Finanziamenti")).toBeNull();
  cerca("firma email");
  expect(screen.queryByText("Il mio profilo · Posta e firma email")).toBeNull();
  cerca("password");
  expect(screen.getByText("Sicurezza profilo")).toBeTruthy();
});


it("trova una guida dal testo di un passaggio e non la propone senza accesso", async () => {
  const view = await apri();
  cerca("sede operativa coincide");
  expect(screen.getByText("Profilo aziendale")).toBeTruthy();
  view.rerender(<Pannello accesso={false} />);
  expect(screen.queryByText("Profilo aziendale")).toBeNull();
  expect(screen.getByText("Mostra tutte")).toBeTruthy();
});

it("rende raggiungibili le istruzioni di ogni pagina del catalogo per un amministratore da computer", async () => {
  await apri();
  const sezione = screen.getByRole("region", { name: "Guide delle impostazioni" });
  const raggiunte = new Set<string>();
  for (const pulsante of within(sezione).getAllByRole("button")) {
    fireEvent.click(pulsante);
    const link = within(pulsante.parentElement!).getByRole("link", { name: /^Apri / });
    const url = link.getAttribute("href")!;
    raggiunte.add(url);
    const passi = istruzioniImpostazioni[url];
    if (passi) {
      expect(Array.from(pulsante.parentElement!.querySelectorAll("ol li"), li => li.textContent)).toEqual(passi);
    }
  }
  expect(Object.keys(istruzioniImpostazioni).filter(url => !raggiunte.has(url))).toEqual([]);
}, 60000);

it("trova la risposta a parole proprie e avvia la guida sullo schermo", async () => {
  await apri();
  cerca("cambiare la sede legale");
  fireEvent.click(await screen.findByRole("button", { name: "Come cambio la sede legale e il numero civico?" }));
  const guida = within(await screen.findByRole("article", { name: "Come cambio la sede legale e il numero civico?" }));
  expect(await guida.findByText("Scrivi il nuovo indirizzo.")).toBeTruthy();
  expect(guida.getByText("Il pulsante è spento")).toBeTruthy();
  expect(guida.getByRole("link", { name: "Apri la pagina" })).toHaveAttribute("href", "/azienda/impostazioni/profilo");
  fireEvent.click(guida.getByRole("button", { name: "Guidami sullo schermo" }));
  const riquadro = await screen.findByLabelText("Guida passo per passo", {}, { timeout: 15000 });
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(screen.getByText("/azienda/impostazioni/profilo")).toBeTruthy();
  const passi = within(riquadro);
  fireEvent.click(passi.getByText("Avanti"));
  expect(passi.getByText(/Passaggio 2 di/)).toBeTruthy();
  fireEvent.click(passi.getByText("Riduci"));
  fireEvent.click(passi.getByText("Riprendi"));
  expect(passi.getByText(/Passaggio 2 di/)).toBeTruthy();
  fireEvent.keyDown(window, { key: "Escape" });
  expect(screen.queryByLabelText("Guida passo per passo")).toBeNull();
});

it("ritira la guida sullo schermo quando l'amministratore perde i permessi", async () => {
  const view = await apri();
  cerca("cambiare la sede legale");
  fireEvent.click(await screen.findByRole("button", { name: "Come cambio la sede legale e il numero civico?" }));
  fireEvent.click(await screen.findByRole("button", { name: "Guidami sullo schermo" }));
  await screen.findByLabelText("Guida passo per passo");
  profilo.permessi = { isAdmin: false };
  view.rerender(<Pannello />);
  expect(screen.queryByLabelText("Guida passo per passo")).toBeNull();
});

it("non mostra guide di pagine che la persona non può aprire", async () => {
  await apri();
  cerca("fattura scartata");
  // Il menu di questa prova non ha la Fatturazione.
  await screen.findByText(/una pagina che il tuo accesso non apre/);
  expect(screen.queryByText(/Lo SDI mi ha scartato/)).toBeNull();
});
