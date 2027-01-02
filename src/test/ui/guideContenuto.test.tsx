import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import GuideContenuto from "@/components/guide/GuideContenuto";

vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ isAdmin: true }) }));
vi.mock("@/hooks/useVociImpostazioni", () => ({ useVociImpostazioni: () => ({ voci: [] as never[], isMobile: false }) }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "u1" } }) }));
vi.mock("@/lib/guide/archivio", async originale => ({
  ...(await originale<typeof import("@/lib/guide/archivio")>()),
  filtroPermessi: () => () => true,
  caricaArchivio: async () => ({
    guide: [{ id: "fatt-registra-incasso", titolo: "Come registro un incasso?", percorso: "/azienda/documenti", domande: [] as string[], faq: [] as never[], testo: "incasso", verificata: true, blocco: 0, video: true }, { id: "fatt-sollecito-cliente", titolo: "Come sollecito un cliente?", percorso: "/azienda/documenti", domande: [] as string[], faq: [] as never[], testo: "sollecito", verificata: true, blocco: 0 }],
    dettaglio: async () => ({ passi: ["Apri la fattura."], errori: [] as never[], faq: [] as never[], correlate: [] as never[] }),
  }),
}));

describe("guide divise per argomento", () => {
  it("dal corso si arriva alla lezione, che si segna come fatta", async () => {
    render(<MemoryRouter><GuideContenuto /></MemoryRouter>);
    fireEvent.click(await screen.findByRole("button", { name: /Fatture e pagamenti/ }));
    expect(screen.getByLabelText("Con video")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Come registro un incasso/ }));
    expect(await screen.findByText("Apri la fattura.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Fatta, vai avanti/ }));
    expect(screen.getByText("1 lezione fatta su 2")).toBeTruthy();
    // Uscendo dal corso, la pagina propone di riprenderlo dalla lezione dopo.
    fireEvent.click(screen.getByRole("button", { name: /Tutte le lezioni del corso/ }));
    fireEvent.click(screen.getByRole("button", { name: /Tutti i corsi/ }));
    fireEvent.click(screen.getByRole("button", { name: /Riprendi il corso/ }));
    fireEvent.click(await screen.findByRole("button", { name: /Fatta, finisci/ }));
    expect(screen.getByText("2 lezioni fatte su 2")).toBeTruthy();
  });

  it("la ricerca trova una frase scritta dentro la guida e la apre in quel punto", async () => {
    const scorre = vi.fn();
    Element.prototype.scrollIntoView = scorre;
    render(<MemoryRouter><GuideContenuto /></MemoryRouter>);
    fireEvent.change(await screen.findByLabelText("Cerca nelle guide"), { target: { value: "apri la fattura" } });
    const trovate = await screen.findByRole("region", { name: "Trovato dentro le guide" }, { timeout: 20_000 });
    fireEvent.click(within(trovate).getAllByRole("button")[0]);
    await waitFor(() => expect(document.querySelector('[data-dove="passo-0"]')?.getAttribute("data-trovato")).toBe("si"));
    // Immediato: con lo scorrimento animato le schermate in arrivo lo interrompevano.
    expect(scorre).toHaveBeenCalledWith({ block: "center", behavior: "instant" });
    fireEvent.click(screen.getByRole("button", { name: /Torna ai risultati/ }));
    expect(screen.getByRole("region", { name: "Trovato dentro le guide" })).toBeTruthy();
  });
});

it("un collegamento non disponibile non apre una lezione diversa", async () => {
  render(<MemoryRouter initialEntries={["/?guida=revocata"]}><GuideContenuto /></MemoryRouter>);
  expect(await screen.findByText(/link non è disponibile/)).toBeTruthy();
  fireEvent.click(screen.getByText("Tutte le guide"));
  expect(screen.getByText("Cosa vuoi fare?")).toBeTruthy();
});

it("mantiene la domanda ambigua senza mostrare altri incassi", async () => {
  render(<MemoryRouter><GuideContenuto /></MemoryRouter>);
  const q = "ha preso la fattura sbagliata come la tolgo";
  const input = screen.getByLabelText("Cerca nelle guide");
  fireEvent.change(input, { target: { value: q } });
  expect(await screen.findByText(/Fermati prima di confermare/)).toBeTruthy();
  expect(screen.queryByText("Come registro un incasso?")).toBeNull();
  expect(input).toHaveValue(q);
});

it("salva una guida, la riapre dal manuale e la rimuove senza perdere il corso", async () => {
  const view = render(<MemoryRouter initialEntries={["/?guida=fatt-registra-incasso"]}><GuideContenuto /></MemoryRouter>);
  fireEvent.click(await screen.findByRole("button", { name: "Salva guida" }));
  view.unmount();
  render(<MemoryRouter><GuideContenuto /></MemoryRouter>);
  const elenco = within(await screen.findByRole("region", { name: "Guide salvate" }));
  fireEvent.click(elenco.getByRole("button", { name: "Come registro un incasso?" }));
  fireEvent.click(await screen.findByRole("button", { name: "Salvata su questo dispositivo" }));
  fireEvent.click(screen.getByRole("button", { name: "Tutte le guide" }));
  expect(screen.queryByRole("region", { name: "Guide salvate" })).toBeNull();
});

it("filtra le lezioni nel corso e permette di estendere la ricerca", async () => {
  render(<MemoryRouter><GuideContenuto /></MemoryRouter>);
  fireEvent.click(await screen.findByRole("button", { name: "Argomenti" }));
  fireEvent.click(screen.getByRole("button", { name: /Fatture e pagamenti/ }));
  const campo = screen.getByLabelText("Cerca nel corso");
  fireEvent.change(campo, { target: { value: "sollecito" } });
  expect(screen.getByText("Come sollecito un cliente?")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Con video" }));
  expect(screen.queryByText("Come sollecito un cliente?")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: /Cerca in tutte le guide/ }));
  expect(screen.getByLabelText("Cerca nelle guide")).toHaveValue("sollecito");
});
