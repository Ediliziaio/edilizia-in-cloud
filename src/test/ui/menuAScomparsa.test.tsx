/** Il menu laterale a scomparsa: si apre al passaggio del mouse coi suoi tempi, si chiude da solo, e lo spillo lo tiene aperto. */
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Link, MemoryRouter, useLocation } from "react-router-dom";
import { Sidebar, SidebarProvider, SidebarSpillo, SidebarTrigger, useSidebar } from "@/components/ui/sidebar";
import { ATTESA_APERTURA, ATTESA_CHIUSURA } from "@/hooks/useMenuAlPassaggio";

let disegni = 0;
function Voci() {
  disegni++;
  useSidebar();
  return <>
    <Link to="/clienti">Clienti</Link>
    <button type="button" aria-expanded="true" onClick={sezione}>Cantieri</button>
    <button type="button" aria-haspopup="dialog" aria-expanded="false">Cambia azienda</button>
    <input aria-label="Cerca" />
  </>;
}
const sezione = vi.fn();
const elementi = <><SidebarSpillo /><Voci /></>;

function App({ chi = "anna", stretto = false }: { chi?: string; stretto?: boolean }) {
  return (
    <SidebarProvider aScomparsa chi={chi} stretto={stretto} pannelloSotto={1280}>
      <Menu />
      <main><SidebarTrigger />pagina</main>
    </SidebarProvider>
  );
}
const Menu = () => <Sidebar collapsible="icon" pagina={useLocation().pathname}>{elementi}</Sidebar>;
const albero = (p: Parameters<typeof App>[0] = {}) => <MemoryRouter initialEntries={["/"]}><App {...p} /></MemoryRouter>;

const guscio = () => document.querySelector<HTMLElement>(".menu-passaggio")!;
const pannello = () => document.querySelector<HTMLElement>(".menu-passaggio-pannello")!;
const largo = () => guscio().dataset.stretto === undefined;
const fisso = () => guscio().dataset.fisso !== undefined;
const passa = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });
const mouse = (x: number, y = 100, altro = {}) => ({ pointerType: "mouse", clientX: x, clientY: y, buttons: 0, ...altro });
const entra = (x = 30, y = 100, altro = {}) => fireEvent.pointerEnter(pannello(), mouse(x, y, altro));
const muovi = (x: number, y = 100) => fireEvent.pointerMove(pannello(), mouse(x, y));
const esci = () => fireEvent.pointerLeave(pannello(), mouse(600));
const apriColMouse = () => { entra(); passa(ATTESA_APERTURA); };

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  disegni = 0;
  sezione.mockClear();
  Object.defineProperty(window, "innerWidth", { value: 1440, configurable: true, writable: true });
  vi.stubGlobal("matchMedia", (q: string) => {
    const max = /max-width:\s*(\d+)/.exec(q);
    return { matches: max ? window.innerWidth <= +max[1] : false, media: q, addEventListener: () => {}, removeEventListener: () => {} };
  });
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });

describe("col mouse", () => {
  it("parte stretto, si apre dopo 120 ms e si chiude 250 ms dopo l'uscita", () => {
    render(albero());
    expect(largo()).toBe(false);
    entra(); passa(ATTESA_APERTURA - 1);
    expect(largo()).toBe(false);
    passa(1);
    expect(largo()).toBe(true);
    expect(fisso()).toBe(false);
    esci(); passa(ATTESA_CHIUSURA - 1);
    expect(largo()).toBe(true);
    passa(1);
    expect(largo()).toBe(false);
  });

  it("chi lo attraversa, o ci passa trascinando, non lo apre; chi rientra subito lo tiene aperto", () => {
    render(albero());
    entra(); passa(60); esci(); passa(1000);
    expect(largo()).toBe(false);
    entra(30, 100, { buttons: 1 }); passa(1000);
    expect(largo()).toBe(false);
    esci(); apriColMouse(); esci(); passa(100); entra(); passa(1000);
    expect(largo()).toBe(true);
  });

  it("aprirsi e chiudersi non ridisegna le voci, né tocca `data-state` (farebbe ricalcolare lo stile di tutta la pagina)", () => {
    render(albero());
    const prima = disegni;
    apriColMouse(); esci(); passa(ATTESA_CHIUSURA);
    expect(disegni).toBe(prima);
    expect(guscio()).not.toHaveAttribute("data-state");
  });

  it("scelta una pagina si chiude, e sotto il mouse fermo non si riapre", () => {
    render(albero());
    apriColMouse(); muovi(35);
    fireEvent.click(screen.getByText("Clienti"));
    expect(largo()).toBe(false);
    muovi(35); muovi(45, 110); passa(1000);
    expect(largo()).toBe(false);
    muovi(35, 200); passa(ATTESA_APERTURA);
    expect(largo()).toBe(true);
  });

  it("resta aperto finché una sua tendina è aperta", () => {
    render(albero());
    apriColMouse();
    const tendina = screen.getByText("Cambia azienda");
    tendina.setAttribute("aria-expanded", "true");
    // La tendina è disegnata fuori dal pannello: per la pagina il mouse è uscito.
    fireEvent.pointerOver(document.body, mouse(300)); passa(2000);
    expect(largo()).toBe(true);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(largo()).toBe(true);
    tendina.setAttribute("aria-expanded", "false"); passa(ATTESA_CHIUSURA);
    expect(largo()).toBe(false);
  });
});

describe("lo spillo", () => {
  it("tiene aperto, e la scelta è di quella persona", () => {
    const { rerender } = render(albero());
    apriColMouse();
    fireEvent.click(screen.getByRole("button", { name: "Tieni aperto" }));
    expect(fisso()).toBe(true);
    esci(); passa(2000);
    expect(largo()).toBe(true);
    rerender(albero({ chi: "bruno" }));
    expect(fisso()).toBe(false);
    rerender(albero({ chi: "anna" }));
    expect(fisso()).toBe(true);
    cleanup(); render(albero());
    expect(fisso()).toBe(true);
  });

  it("«Chiudi da solo» non chiude sotto il mouse: aspetta che esca", () => {
    localStorage.setItem("eic-menu-laterale:v1:anna", "fisso");
    render(albero());
    entra();
    fireEvent.click(screen.getByRole("button", { name: "Chiudi da solo" }));
    expect([fisso(), largo()]).toEqual([false, true]);
    esci(); passa(ATTESA_CHIUSURA);
    expect(largo()).toBe(false);
    expect(localStorage.getItem("eic-menu-laterale:v1:anna")).toBe("scomparsa");
  });

  it("una pagina che lo vuole stretto non cambia la scelta", () => {
    localStorage.setItem("eic-menu-laterale:v1:anna", "fisso");
    const { rerender } = render(albero());
    rerender(albero({ stretto: true }));
    expect(fisso()).toBe(false);
    fireEvent.keyDown(window, { key: "b", metaKey: true });
    expect(fisso()).toBe(true);
    fireEvent.keyDown(window, { key: "b", metaKey: true });
    expect(localStorage.getItem("eic-menu-laterale:v1:anna")).toBe("fisso");
    rerender(albero());
    expect(fisso()).toBe(true);
  });
});

describe("tastiera", () => {
  it("il fuoco lo apre, Esc lo chiude, uscendo si chiude da solo", () => {
    render(albero());
    fireEvent.keyDown(document.body, { key: "Tab" });
    act(() => screen.getByText("Clienti").focus());
    expect(largo()).toBe(true);
    passa(2000);
    expect(largo()).toBe(true);
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(largo()).toBe(false);
    act(() => screen.getByText("Cantieri").focus());
    expect(largo()).toBe(true);
    act(() => document.querySelector<HTMLElement>("main button")!.focus()); passa(ATTESA_CHIUSURA);
    expect(largo()).toBe(false);
  });

  it("⌘B passa da a scomparsa a fisso, e il pulsante lo dice", () => {
    render(albero());
    const pulsante = document.querySelector("main button")!;
    expect(pulsante).toHaveAttribute("aria-expanded", "false");
    fireEvent.keyDown(window, { key: "b", metaKey: true });
    expect(fisso()).toBe(true);
    expect(pulsante).toHaveAttribute("aria-expanded", "true");
    expect(pulsante.getAttribute("title")).toContain("Chiudi da solo");
  });

  it("chi scrive nella ricerca non se lo vede chiudere", () => {
    render(albero());
    apriColMouse();
    fireEvent.pointerDown(screen.getByLabelText("Cerca"));
    act(() => screen.getByLabelText("Cerca").focus());
    esci(); passa(2000);
    expect(largo()).toBe(true);
    fireEvent.pointerDown(document.body);
    expect(largo()).toBe(false);
  });
});

describe("il fuoco che non è di chi usa la tastiera", () => {
  it("tornando da un'altra finestra non si apre da solo", () => {
    render(albero());
    fireEvent.keyDown(document.body, { key: "Tab" });
    fireEvent.keyDown(document.body, { key: "Meta", metaKey: true });
    fireEvent.blur(window);
    act(() => screen.getByText("Clienti").focus()); passa(1000);
    expect(largo()).toBe(false);
  });

  it("scrivere nella pagina non conta come arrivarci con Tab", () => {
    render(albero());
    fireEvent.keyDown(document.body, { key: "a" });
    act(() => screen.getByText("Clienti").focus()); passa(1000);
    expect(largo()).toBe(false);
  });

  it("se la riga col fuoco sparisce, uscendo col mouse si chiude lo stesso", () => {
    render(albero());
    fireEvent.keyDown(document.body, { key: "Tab" });
    const riga = document.createElement("button");
    pannello().append(riga);
    act(() => riga.focus());
    entra(); riga.remove(); esci(); passa(ATTESA_CHIUSURA);
    expect(largo()).toBe(false);
  });
});

describe("col dito e sugli schermi piccoli", () => {
  it("il passaggio non lo apre; un tocco su una sezione sì, senza chiuderla; un tocco fuori lo richiude", () => {
    render(albero());
    entra(30, 100, { pointerType: "touch" }); passa(1000);
    expect(largo()).toBe(false);
    fireEvent.click(screen.getByText("Cantieri"));
    expect(largo()).toBe(true);
    expect(sezione).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText("Cantieri"));
    expect(sezione).toHaveBeenCalledTimes(1);
    fireEvent.pointerDown(document.body, { pointerType: "touch" });
    expect(largo()).toBe(false);
    fireEvent.click(document.querySelector("main button")!);
    expect(fisso()).toBe(true);
  });

  it("sotto i 1280 px resta il pannello di prima", () => {
    window.innerWidth = 1100;
    render(albero());
    expect(guscio()).toBeNull();
    fireEvent.click(document.querySelector("main button")!);
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Tieni aperto" })).toBeNull();
  });
});
