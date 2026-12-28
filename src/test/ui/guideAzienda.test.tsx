import { useState } from "react";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import { GuideAzienda, PulsanteGuide, PassoGuida } from "@/components/guide/Guide";
import SupportChannelDialog from "@/components/layouts/SupportChannelDialog";

vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "io" }, effectiveCompany: { id: "demo" } }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke: async () => ({ data: { reply: "Serve il team", suggest_escalation: true } }) } } }));

function Demo({ staff = false, scope = "demo" }) {
  const [open, setOpen] = useState(false);
  const { pathname } = useLocation();
  return <GuideAzienda scope={scope} accesso={{ formazione: true, corsi: staff, assistenza: staff }}
    assistenzaAperta={open} apriCanali={() => setOpen(true)}>
    <PulsanteGuide mobile={!staff} />
    <output>{pathname}</output>
    <PassoGuida testi={{ riprendi: "Apri un corso", vuoto: "Controlla i filtri", gestisci: "Cerca per titolo" }} />
    <SupportChannelDialog open={open} onOpenChange={setOpen} onOpenChat={() => setOpen(false)} />
  </GuideAzienda>;
}
function apri(staff = false) {
  render(<MemoryRouter><Demo staff={staff} /></MemoryRouter>);
  fireEvent.click(screen.getByText("Guide"));
}
afterEach(cleanup);

it("filtra le guide per accesso e permette di azzerare la ricerca", () => {
  apri();
  expect(screen.queryByText("Scrivere al team")).toBeNull();
  expect(screen.queryByText("Trovare un corso da gestire")).toBeNull();
  fireEvent.change(screen.getByLabelText("Cerca nelle guide"), { target: { value: "xyz" } });
  fireEvent.click(screen.getByText("Mostra tutte"));
  fireEvent.click(screen.getByText("Riprendere un corso"));
  expect(screen.getByText("/azienda/formazione")).toBeTruthy();
  expect(screen.getByText("Apri un corso")).toBeTruthy();
  fireEvent.click(screen.getByLabelText("Chiudi guida"));
  expect(screen.queryByText("Apri un corso")).toBeNull();
  expect(screen.getByText("/azienda/formazione")).toBeTruthy();
});

it.each([
  ["Trovare un corso da gestire", "Cerca per titolo"],
  ["Non vedo i miei corsi", "Controlla i filtri"],
  ["Scrivere al team", /Scegli Chat con il team/],
  ["Aprire un ticket con Silvio", /Evita password/],
])("apre il percorso %s", (titolo, testo) => {
  apri(true);
  fireEvent.click(screen.getByText(titolo as string));
  expect(screen.getByText(testo)).toBeTruthy();
});

it("segue il modulo di richiamata senza inviare richieste", () => {
  apri(true);
  fireEvent.click(screen.getByText("Richiedere una telefonata"));
  fireEvent.click(screen.getByText("Richiamata"));
  expect(screen.getByText(/Inserisci il numero/)).toBeTruthy();
  expect(screen.getByRole("button", { name: "Invia richiesta" }).hasAttribute("disabled")).toBe(true);
});

it("ritira la guida al cambio azienda", () => {
  const view = render(<MemoryRouter><Demo /></MemoryRouter>);
  fireEvent.click(screen.getByText("Guide"));
  fireEvent.click(screen.getByText("Riprendere un corso"));
  expect(screen.getByText("Apri un corso")).toBeTruthy();
  view.rerender(<MemoryRouter><Demo scope="altra" /></MemoryRouter>);
  expect(screen.queryByText("Apri un corso")).toBeNull();
});

it("propone il ticket solo quando il comando è disponibile", async () => {
  const original = HTMLElement.prototype.scrollIntoView;
  HTMLElement.prototype.scrollIntoView = vi.fn();
  try {
    apri(true);
    fireEvent.click(screen.getByText("Aprire un ticket con Silvio"));
    fireEvent.click(screen.getByText("Silvio Assistente AI"));
    expect(screen.queryByRole("button", { name: "Apri ticket al supporto" })).toBeNull();
    const campo = screen.getByPlaceholderText("Scrivi a Silvio...");
    fireEvent.change(campo, { target: { value: "Non trovo il corso" } });
    fireEvent.keyDown(campo, { key: "Enter" });
    fireEvent.click(await screen.findByRole("button", { name: "Apri ticket al supporto" }));
    expect(screen.getByText(/seleziona i messaggi da allegare/)).toBeTruthy();
  } finally {
    HTMLElement.prototype.scrollIntoView = original;
  }
});

const cerca = (value: string) => fireEvent.change(screen.getByLabelText("Cerca nelle guide"), { target: { value } });
const conteggio = (nome: string) => screen.getByText(nome).nextElementSibling?.textContent;

it("propone le guide della pagina e trova un sinonimo senza accenti", () => {
  render(<MemoryRouter initialEntries={["/azienda/corsi?test=riservato"]}><Demo staff /></MemoryRouter>);
  fireEvent.click(screen.getByText("Guide"));
  expect(screen.getAllByRole("heading", { level: 3 })[0]).toHaveTextContent("Crea corsi · In questa pagina");
  cerca("Come posso contattare un operatóre?");
  expect(screen.getByText("Scrivere al team")).toBeTruthy();
  expect(screen.queryByText("Richiedere una telefonata")).toBeNull();
  expect(screen.queryByText(/riservato/)).toBeNull();
});

it("consente di cercare prima della chat e tornare ai canali senza inviare il testo", () => {
  apri(true);
  cerca("testo privato di esempio");
  fireEvent.click(screen.getByText("Apri assistenza"));
  expect(screen.getByText("Chat con il team")).toBeVisible();
  expect(screen.getByText("Silvio Assistente AI")).toBeVisible();
  fireEvent.click(screen.getByText("Guide e video del gestionale"));
  expect(screen.getByLabelText("Cerca nelle guide")).toHaveValue("");
  expect(screen.queryByText("Silvio Assistente AI")).toBeNull();
  expect(conteggio("Passaggi dalle guide all’assistenza")).toBe("1");
  expect(conteggio("Aperture della chat con il team")).toBe("0");
  fireEvent.click(screen.getByText("Apri assistenza"));
  fireEvent.click(screen.getByText("Chat con il team"));
  fireEvent.click(screen.getByText("Guide"));
  expect(conteggio("Aperture della chat con il team")).toBe("1");
});

it("ritira la scorciatoia con la funzione spenta e conserva i canali", () => {
  vi.stubEnv("VITE_EIC_GUIDE_ASSISTENZA", "false");
  try {
    apri(true);
    fireEvent.click(screen.getByText("Apri assistenza"));
    expect(screen.queryByText("Guide e video del gestionale")).toBeNull();
    expect(screen.getByText("Chat con il team")).toBeVisible();
  } finally {
    vi.unstubAllEnvs();
  }
});

it("conta un giudizio una volta e permette di chiedere aiuto dopo un no", () => {
  apri(true);
  fireEvent.click(screen.getByText("Riprendere un corso"));
  fireEvent.click(screen.getByText("No"));
  expect(screen.queryByText("Sì")).toBeNull();
  fireEvent.click(screen.getByText("Apri assistenza"));
  fireEvent.click(screen.getByText("Guide e video del gestionale"));
  expect(conteggio("Guide aperte")).toBe("1");
  expect(conteggio("Giudizi negativi")).toBe("1");
  expect(conteggio("Giudizi positivi")).toBe("0");
  expect(conteggio("Ticket confermati")).toBe("0");
});

it("esclude il team senza permesso e azzera dati e ricerca al cambio azienda", () => {
  const view = render(<MemoryRouter><Demo /></MemoryRouter>);
  fireEvent.click(screen.getByText("Guide"));
  cerca("telefonare");
  expect(screen.queryByText("Apri assistenza")).toBeNull();
  expect(screen.queryByText("Richiedere una telefonata")).toBeNull();
  cerca("telefonare subito");
  expect(conteggio("Ricerche iniziate")).toBe("1");
  view.rerender(<MemoryRouter><Demo scope="altra" /></MemoryRouter>);
  fireEvent.click(screen.getByText("Guide"));
  expect(conteggio("Ricerche iniziate")).toBe("0");
  expect(screen.getByLabelText("Cerca nelle guide")).toHaveValue("");
  fireEvent.click(screen.getByText("Riprendere un corso"));
  fireEvent.click(screen.getByText("No"));
  expect(screen.queryByText("Apri assistenza")).toBeNull();
});

it("la disattivazione elimina i conteggi e scarta gli eventi successivi", () => {
  apri();
  cerca("lezione");
  expect(conteggio("Ricerche iniziate")).toBe("1");
  fireEvent.click(screen.getByText("Disattiva e cancella i conteggi"));
  fireEvent.click(screen.getByText("Riprendere un corso"));
  fireEvent.click(screen.getByText("Sì"));
  fireEvent.click(screen.getByText("Guide"));
  fireEvent.click(screen.getByText("Riattiva i conteggi"));
  expect(conteggio("Ricerche iniziate")).toBe("0");
  expect(conteggio("Guide aperte")).toBe("0");
  expect(conteggio("Giudizi positivi")).toBe("0");
});
