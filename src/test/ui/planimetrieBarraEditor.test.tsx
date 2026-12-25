import { beforeEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const schermo = vi.hoisted(() => ({ telefono: false }));
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => schermo.telefono }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "azienda-test" }, user: null as unknown }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({}) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
import EditorPlanimetria from "@/components/planimetrie/editor/EditorPlanimetria";
import { aPlanimetria } from "@/components/planimetrie/editor/adattatore";
import { piantaEsempio } from "@/components/planimetrie/editor/esempio";
import { bagnoConSigla, bagnoDaVerificare } from "../fixtures/bagnoDaVerificare";
import trilocale from "../../../shared/planimetrie/esempi/trilocale.json";
import { controlloPrimaDellUso } from "../../../shared/planimetrie/verificaDocumento.ts";
import type { Planimetria } from "../../../shared/planimetrie/modello.ts";

const monta = () => render(<QueryClientProvider client={new QueryClient()}><MemoryRouter>
  <EditorPlanimetria piantaIniziale={structuredClone(trilocale) as unknown as Planimetria} /></MemoryRouter></QueryClientProvider>);
const apri = (nome: string) => fireEvent.click(screen.getByRole("button", { name: nome }));
beforeEach(() => {
  schermo.telefono = false;
  // Da computer il pannello delle stanze è aperto sopra i 1280 px; jsdom parte da 1024.
  Object.defineProperty(window, "innerWidth", { configurable: true, writable: true, value: 1440 });
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
});

it.each([
  ["Stanza", ["Scrivi le misure", "Trascina un rettangolo", "Stanza libera", "Stanza dai muri"]],
  ["Ritocca pareti", ["Taglia", "Estendi", "Parete parallela", "Segna demolizioni", "Aggancia ai punti", "Posizione precisa"]],
  ["Misure", ["Quota", "Testo", "Rilievo guidato", "Controlla completezza"]],
  ["Lavori", ["Fraziona", "Superfici e strati", "Battiscopa"]],
  ["Impianti", ["Linee impianti", "Pavimento radiante"]],
  ["Tavole", ["Prospetti e sezioni", "Le pareti una per una", "Finestre", "Pavimenti", "Nord del progetto"]],
])("il gruppo %s contiene tutti i suoi comandi", (gruppo, comandi) => {
  monta();
  expect(screen.queryByRole("button", { name: comandi[0] })).not.toBeInTheDocument();
  apri(gruppo);
  for (const nome of comandi) expect(screen.getByRole("button", { name: nome })).toBeInTheDocument();
});

it("scelto un comando il menu si chiude e lo strumento resta acceso", () => {
  monta();
  apri("Stanza");
  apri("Stanza libera");
  expect(screen.queryByRole("button", { name: "Trascina un rettangolo" })).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Seleziona" })).toHaveAttribute("aria-pressed", "false");
  apri("Stanza");
  expect(screen.getByRole("button", { name: "Stanza libera" })).toHaveAttribute("aria-pressed", "true");
});

it("sul telefono gli strumenti compaiono con «Modifica» e si vedono tutti", () => {
  schermo.telefono = true;
  monta();
  expect(screen.queryByRole("group", { name: "Strumenti di disegno" })).not.toBeInTheDocument();
  apri("Modifica");
  expect(screen.getAllByRole("group", { name: "Strumenti di disegno" })).toHaveLength(1);
  for (const nome of ["Seleziona", "Stanza", "Parete", "Porta", "Finestra", "Arredi", "Esterni"]) expect(screen.getByRole("button", { name: nome })).toBeInTheDocument();
});

it("sul telefono il pannello di ciò che si tocca ha «Chiudi» e, dopo una modifica, «Annulla» a portata", () => {
  const pagina = () => <QueryClientProvider client={client}><MemoryRouter><EditorPlanimetria piantaIniziale={documento} /></MemoryRouter></QueryClientProvider>;
  const client = new QueryClient(), documento = structuredClone(trilocale) as unknown as Planimetria;
  const { rerender } = render(pagina());
  // La stanza si sceglie dall'elenco, che c'è solo da computer: poi lo schermo diventa quello di un telefono.
  fireEvent.click(screen.getByRole("button", { name: /^Soggiorno/ }));
  schermo.telefono = true;
  rerender(pagina());
  apri("Modifica");
  const nome = () => screen.getByLabelText("Nome della stanza");
  const pannello = () => nome().closest<HTMLElement>(".overflow-y-auto")!;
  expect(within(pannello()).queryByRole("group", { name: "Cronologia" })).not.toBeInTheDocument();
  fireEvent.change(nome(), { target: { value: "Sala" } });
  fireEvent.blur(nome());
  expect(nome()).toHaveValue("Sala");
  fireEvent.click(within(within(pannello()).getByRole("group", { name: "Cronologia" })).getByRole("button", { name: /^Annulla/ }));
  expect(nome()).toHaveValue("Soggiorno");
  fireEvent.click(within(pannello()).getByRole("button", { name: "Chiudi" }));
  expect(screen.queryByLabelText("Nome della stanza")).not.toBeInTheDocument();
});

it("sul telefono i percorsi degli impianti chiudono la fila dei comandi: la pianta resta in vista", () => {
  schermo.telefono = true;
  monta();
  apri("Modifica");
  const altri = screen.getByRole("button", { name: "Altri comandi" });
  fireEvent.click(altri);
  expect(altri).toHaveAttribute("aria-expanded", "true");
  apri("Impianti");
  apri("Pavimento radiante");
  expect(screen.getByRole("complementary", { name: "Pavimento radiante" })).toBeInTheDocument();
  expect(altri).toHaveAttribute("aria-expanded", "false");
  expect(screen.queryByRole("group", { name: "Strumenti di disegno" })).not.toBeInTheDocument();
  apri("Chiudi tracciati impianti");
  expect(screen.getByRole("group", { name: "Strumenti di disegno" })).toBeInTheDocument();
});

it("«Misure controllate» sta subito sotto le misure da controllare, non in fondo al pannello", () => {
  render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><EditorPlanimetria piantaIniziale={aPlanimetria(piantaEsempio())} /></MemoryRouter></QueryClientProvider>);
  fireEvent.click(screen.getByRole("button", { name: /^Bagno/ }));
  const controllate = screen.getByRole("button", { name: "Misure controllate" });
  const viene = (prima: Element, dopo: Element) => !!(prima.compareDocumentPosition(dopo) & Node.DOCUMENT_POSITION_FOLLOWING);
  const lati = screen.getAllByLabelText(/^Lato \d/);
  expect(viene(lati[lati.length - 1], controllate)).toBe(true);
  expect(viene(controllate, screen.getByText("Finiture della stanza"))).toBe(true);
  fireEvent.click(controllate);
  expect(screen.queryByRole("button", { name: "Misure controllate" })).not.toBeInTheDocument();
});

it("due lati di fronte uguali: una misura sola, tutte e quattro scegliendo la stanza", () => {
  const { container } = monta();
  const lati = (id: string) => new Set([...container.querySelectorAll(`[data-tipo="lato"][data-id="${id}"]`)].map(e => e.getAttribute("data-lato")));
  const id = (trilocale as unknown as Planimetria).livelli[0].fatto.locali.find(l => l.nome === "Soggiorno")!.id;
  expect(lati(id).size).toBeLessThanOrEqual(2);
  fireEvent.click(screen.getByRole("button", { name: /^Soggiorno/ }));
  expect(lati(id).size).toBe(4);
});

it("pianta letta da un foglio: la foto parte accanto al disegno e segue la stanza toccata", () => {
  const doc = structuredClone(trilocale) as unknown as Planimetria;
  const piano = doc.livelli[0];
  const verifica = (nome: string) => ({ id: `misura-${nome}`, tipo: "quota" as const, descrizione: `${nome} letto sul foglio`, valoriLettiCm: [200],
    riferimento: { livelloId: piano.id, tipo: "locale" as const, oggettoId: piano.fatto.locali.find(l => l.nome === nome)!.id, campo: "larghezza" as const } });
  doc.letturaDocumento = { protocolloVerifica: 1, avvisiIniziali: [], superficiScritteMq: {}, verifiche: [verifica("Bagno"), verifica("Cucina")] };
  const editor = () => <QueryClientProvider client={new QueryClient()}><MemoryRouter><EditorPlanimetria piantaIniziale={doc} /></MemoryRouter></QueryClientProvider>;
  const { unmount } = render(editor());
  expect(screen.getByRole("region", { name: "Bagno letto sul foglio" })).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: /^Cucina/ }));
  expect(screen.getByRole("region", { name: "Cucina letto sul foglio" })).toBeInTheDocument();
  apri("Foto e verifiche");
  expect(screen.queryByRole("complementary", { name: "Confronto foto e pianta" })).not.toBeInTheDocument();
  unmount();
  schermo.telefono = true;
  render(editor());
  expect(screen.queryByRole("complementary", { name: "Confronto foto e pianta" })).not.toBeInTheDocument();
  apri("Foto e verifiche");
  expect(screen.getByRole("complementary", { name: "Confronto foto e pianta" })).toBeInTheDocument();
});

it("sul telefono nessuna stanza resta senza nome", () => {
  schermo.telefono = true;
  const { container } = monta();
  for (const l of (trilocale as unknown as Planimetria).livelli[0].fatto.locali) {
    const scritte = [...container.querySelectorAll(`text[data-tipo="locale"][data-id="${l.id}"]`)].map(e => e.textContent ?? "");
    expect(scritte.some(s => s && !s.includes("mq")), l.nome).toBe(true);
  }
});

it("bottone e pannello contano gli stessi controlli, scala compresa, e la scala si chiede una volta sola", () => {
  const doc = structuredClone(trilocale) as unknown as Planimetria;
  doc.livelli[0].riscontroScala = { stato: "da_verificare" };
  doc.letturaDocumento = { protocolloVerifica: 1, avvisiIniziali: [], superficiScritteMq: {}, verifiche: [] };
  render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><EditorPlanimetria piantaIniziale={doc} /></MemoryRouter></QueryClientProvider>);
  const pannello = screen.getByRole("complementary", { name: "Confronto foto e pianta" });
  const attesi = controlloPrimaDellUso(doc, "computo");
  const n = attesi.daVerificare.length + attesi.problemi.length;
  expect(attesi.problemi.length).toBeGreaterThan(0);
  expect(pannello).toHaveTextContent(`0/${n}`);
  expect(screen.getByRole("button", { name: "Foto e verifiche" })).toHaveTextContent(new RegExp(`^\\s*Verifiche\\s*${n}$`));
  expect(screen.queryByText("Documento originale")).not.toBeInTheDocument();
  expect(screen.getAllByRole("region", { name: "Prima cosa: la scala" })).toHaveLength(1);
  expect(screen.queryByRole("button", { name: "Verifica scala del modello" })).not.toBeInTheDocument();
  apri("Foto e verifiche");
  expect(screen.getAllByRole("button", { name: "Verifica scala del modello" })).toHaveLength(1);
});

it("in una stanza piena di rientranze le misure non si coprono tra loro", () => {
  const doc = structuredClone(trilocale) as unknown as Planimetria;
  const piano = doc.livelli[0];
  const base = piano.fatto.locali[0];
  piano.proposte = [];
  piano.fatto = { ...piano.fatto, muri: [], aperture: [], elementi: [], locali: [{ ...base, contorno: [
    { x: 0, y: 0 }, { x: 150, y: 0 }, { x: 150, y: 70 }, { x: 210, y: 70 }, { x: 210, y: 140 }, { x: 140, y: 140 },
    { x: 140, y: 210 }, { x: 80, y: 210 }, { x: 80, y: 280 }, { x: 0, y: 280 }] }] };
  const { container } = render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><EditorPlanimetria piantaIniziale={doc} /></MemoryRouter></QueryClientProvider>);
  const riquadri = [...container.querySelectorAll('[data-tipo="lato"][transform], [data-tipo="locale"][transform]')].map(g => {
    const [x, y, angolo] = g.getAttribute("transform")!.match(/-?[\d.]+(?:e-?\d+)?/g)!.map(Number);
    const r = g.querySelector("rect")!, w = Number(r.getAttribute("width")), h = Number(r.getAttribute("height"));
    const [mx, my] = Math.abs(Math.round(angolo)) === 90 ? [h / 2, w / 2] : [w / 2, h / 2];
    return { x, y, mx, my };
  });
  expect(riquadri.length).toBeGreaterThan(3);
  riquadri.forEach((a, i) => riquadri.slice(i + 1).forEach(b =>
    expect(Math.abs(a.x - b.x) >= a.mx + b.mx - 0.01 || Math.abs(a.y - b.y) >= a.my + b.my - 0.01).toBe(true)));
});

it.each([["da computer", false], ["sul telefono", true]])("%s: il riquadro con una lettera sola è tratteggiato e un tocco apre la sua domanda", (_dove, telefono) => {
  schermo.telefono = telefono;
  const { container } = render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><EditorPlanimetria piantaIniziale={bagnoConSigla()} /></MemoryRouter></QueryClientProvider>);
  const riquadro = () => container.querySelector('[data-tipo="sigla"]');
  const oggetti = () => new Set([...container.querySelectorAll('[data-tipo="elemento"]')].map(e => e.getAttribute("data-id"))).size;
  expect(riquadro()).toHaveTextContent("D.?");
  expect(oggetti()).toBe(1);
  // il nome della stanza si sposta: sotto il riquadro non si leggerebbe
  const angoli = riquadro()!.querySelector("polygon")!.getAttribute("points")!.split(" ").map(p => p.split(",").map(Number));
  const nome = [...container.querySelectorAll('text[data-tipo="locale"]')].find(e => e.textContent === "Bagno")!;
  const dentro = (v: number, i: number) => v > Math.min(...angoli.map(p => p[i])) && v < Math.max(...angoli.map(p => p[i]));
  expect(dentro(Number(nome.getAttribute("x")), 0) && dentro(Number(nome.getAttribute("y")), 1)).toBe(false);
  if (!telefono) apri("Foto e verifiche");
  expect(screen.queryByRole("complementary", { name: "Confronto foto e pianta" })).not.toBeInTheDocument();
  const tocco = { button: 0, pointerId: 1, clientX: 300, clientY: 300 };
  fireEvent.pointerDown(riquadro()!, tocco);
  fireEvent.pointerUp(riquadro()!, tocco);
  const domanda = () => within(screen.getByRole("region", { name: /Sul foglio c'è scritto solo «D\.»/ }));
  expect(domanda().getByRole("button", { name: "Doccia" })).toBeEnabled();
  // si apre solo la domanda: la scheda della stanza, sul telefono, coprirebbe la pianta
  expect(screen.queryByLabelText("Nome della stanza")).not.toBeInTheDocument();
  expect(screen.getByRole("img", { name: /^Quota evidenziata sulla pianta: Sul foglio c'è scritto solo «D\.»/ })).toBeInTheDocument();
  fireEvent.click(domanda().getByRole("button", { name: "Doccia" }));
  expect(riquadro()).toBeNull();
  expect(oggetti()).toBe(2);
  // «Annulla» toglie l'oggetto e riapre la domanda
  if (telefono) apri("Modifica");
  fireEvent.click(screen.getAllByRole("button", { name: /^Annulla/ })[0]);
  expect(riquadro()).toHaveTextContent("D.?");
  expect(oggetti()).toBe(1);
});

it("sotto i 1024 px la scheda delle verifiche non si stringe mai: il pannello dell'oggetto non copre la domanda e il disegno ha il suo posto", () => {
  schermo.telefono = true;
  const { container } = render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><EditorPlanimetria piantaIniziale={bagnoDaVerificare()} /></MemoryRouter></QueryClientProvider>);
  const scheda = container.querySelector<HTMLElement>(".rounded-xl.shadow-sm")!;
  const posto = () => container.querySelector("svg[data-tipo=sfondo]")!.closest('[class*="[contain:size]"]');
  const libera = ["max-lg:!h-auto", "max-lg:!flex-[1_0_auto]"];
  // a verifiche chiuse l'editor riempie lo spazio che ha
  for (const c of libera) expect(scheda).not.toHaveClass(c);
  expect(posto()).toBeNull();
  apri("Foto e verifiche");
  expect(screen.queryByRole("button", { name: "Chiudi" })).not.toBeInTheDocument();
  expect(scheda).toHaveClass(...libera);
  expect(posto()).toHaveClass("max-lg:min-h-[280px]", "max-lg:[contain:size]");
  // la domanda sceglie il suo oggetto e sotto si apre il pannello, alto fino al 42% dello schermo: con un'altezza fissa finiva sopra la risposta
  apri("Voce successiva");
  expect(screen.getByRole("button", { name: "Chiudi" }).closest(".overflow-y-auto")).toHaveClass("max-h-[42vh]");
  expect(scheda).toHaveClass(...libera);
  expect(scheda.className).not.toMatch(/max-lg:!?min-h-/);
  apri("Chiudi");
  expect(scheda).toHaveClass(...libera);
  expect(screen.getByRole("complementary", { name: "Confronto foto e pianta" })).toBeInTheDocument();
});
