/**
 * La scelta delle colonne dell'Excel dei rapportini (08/12/2026, Lotto 6): che cosa esce di
 * serie, che cosa si può togliere, e che un campo che il modulo non manda al cliente non
 * finisca nel foglio per il committente.
 */
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EsportaRapportiniExcel } from "@/components/orders/EsportaRapportiniExcel";
import type { RigaRapportino } from "@/lib/campo/esportaRapportini";

const stato = vi.hoisted(() => ({ mobile: false, chiamate: [] as unknown[][] }));
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => stato.mobile }));
vi.mock("sonner", () => ({ toast: { error: vi.fn() } }));
vi.mock("@/lib/campo/esportaRapportini", async (vero) => {
  const modulo = await vero<typeof import("@/lib/campo/esportaRapportini")>();
  return { ...modulo, esportaRapportini: (...a: unknown[]) => { stato.chiamate.push(a); return Promise.resolve(); } };
});

const RIGHE: RigaRapportino[] = [{
  data_lavoro: "2026-12-04", stato: "approvato", ore_lavorate: 8, descrizione_lavori: "Posa",
  autore: { first_name: "Chiara", last_name: "V" },
  campi_extra: [
    { chiave: "a", etichetta: "Nota interna", tipo: "text", valore: "x", stampa: "interno" },
    { chiave: "b", etichetta: "Mq per il cliente", tipo: "number", valore: 10, stampa: "cliente" },
  ],
}];

const mostra = (comeElenco?: string[]) => render(<EsportaRapportiniExcel orderId="commessa" rapportini={RIGHE} comeElenco={comeElenco} />);
const apri = () => fireEvent.click(screen.getByRole("button", { name: "Esporta Excel" }));
const scelta = () => (stato.chiamate.at(-1)?.[2] as { colonne: string[]; destinatario: string });

beforeEach(() => { stato.mobile = false; stato.chiamate = []; });
afterEach(cleanup);

describe("EsportaRapportiniExcel", () => {
  it("da telefono e senza rapportini non c'è", () => {
    const vuoto = render(<EsportaRapportiniExcel orderId="c" rapportini={[]} />);
    expect(vuoto.container).toBeEmptyDOMElement();
    vuoto.unmount();
    stato.mobile = true;
    expect(mostra().container).toBeEmptyDOMElement();
  });

  it("di serie esporta le cinque colonne di sempre più i campi", () => {
    mostra();
    apri();
    expect(screen.getByText("Cosa mettere nel foglio (7 colonne)")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Scarica" }));
    expect(scelta().colonne).toEqual(["data", "autore", "stato", "ore", "descrizione", "campo:a", "campo:b"]);
    expect(scelta().destinatario).toBe("noi");
  });

  it("una colonna si toglie e il conto scende", () => {
    mostra();
    apri();
    fireEvent.click(screen.getByLabelText("Autore"));
    expect(screen.getByText("Cosa mettere nel foglio (6 colonne)")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Scarica" }));
    expect(scelta().colonne).not.toContain("autore");
  });

  it("«Per il committente» lascia fuori il campo interno, e lo dice", () => {
    mostra();
    apri();
    fireEvent.click(screen.getByText("Foglio per il committente"));
    expect(screen.getByText("Cosa mettere nel foglio (6 colonne)")).toBeInTheDocument();
    expect(screen.getByLabelText("Nota interna")).toBeDisabled();
    expect(screen.getAllByText("solo interno")).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Scarica" }));
    expect(scelta().destinatario).toBe("committente");
  });

  it("«Come l'elenco» prende le colonne della schermata, e «Come sempre» torna indietro", () => {
    mostra(["giorno", "ore", "campo:b"].map((k) => ({ giorno: "data", ore: "ore" } as Record<string, string>)[k] ?? k));
    apri();
    fireEvent.click(screen.getByRole("button", { name: "Come l'elenco" }));
    fireEvent.click(screen.getByRole("button", { name: "Scarica" }));
    expect(scelta().colonne).toEqual(["data", "ore", "campo:b"]);
    // «Come sempre» torna al foglio di sempre e sparisce: non c'è più niente da ripristinare.
    fireEvent.click(screen.getByRole("button", { name: "Come sempre" }));
    expect(screen.getByText("Cosa mettere nel foglio (7 colonne)")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Come sempre" })).toBeNull();
  });
});
