import { useState } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BrowserRouter, Link, MemoryRouter, Route, Routes, useNavigate } from "react-router-dom";
import { useUscitaPos } from "@/components/sicurezza/pos/useUscitaPos";

function Editor({ protetto = true, indipendente = true }: { protetto?: boolean; indipendente?: boolean }) {
  const [testo, setTesto] = useState("");
  const [salvato, setSalvato] = useState(false);
  const navigate = useNavigate();
  const uscita = useUscitaPos(protetto && !!testo && !salvato, indipendente);
  return <>
    <label>Bozza<input aria-label="Bozza" value={testo} onChange={event => setTesto(event.target.value)} /></label>
    <Link to="/elenco">Torna all’elenco</Link>
    <button onClick={() => navigate("/elenco", { replace: true })}>Sidebar</button>
    <button onClick={() => navigate(-1)}>Indietro</button>
    <button onClick={() => setSalvato(true)}>Salva</button>
    {uscita.richiesta && <div role="dialog"><p>Modifiche non salvate</p>
      <button disabled={!uscita.pronta} onClick={uscita.annulla}>Continua</button>
      <button disabled={!uscita.pronta} onClick={uscita.esci}>Esci</button>
    </div>}
  </>;
}
function Albero({ protetto = true, indipendente = true }: { protetto?: boolean; indipendente?: boolean }) {
  return <Routes><Route path="/pos" element={<Editor protetto={protetto} indipendente={indipendente} />} /><Route path="/elenco" element={<p>Elenco POS</p>} /></Routes>;
}
const modifica = () => fireEvent.change(screen.getByLabelText("Bozza"), { target: { value: "Modifica importante" } });
afterEach(() => { cleanup(); vi.restoreAllMocks(); window.history.replaceState(null, "", "/"); });

describe("uscita dalla bozza POS", () => {
  it("il link verso l’elenco non scarta la bozza; annullando si conserva il testo, uscendo si naviga", () => {
    render(<MemoryRouter initialEntries={["/pos"]}><Albero /></MemoryRouter>);
    modifica();
    fireEvent.click(screen.getByRole("link", { name: "Torna all’elenco" }));
    expect(screen.getByRole("dialog")).toBeVisible();
    expect(screen.queryByText("Elenco POS")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Continua" }));
    expect(screen.getByLabelText("Bozza")).toHaveValue("Modifica importante");
    fireEvent.click(screen.getByRole("link", { name: "Torna all’elenco" }));
    fireEvent.click(screen.getByRole("button", { name: "Esci" }));
    expect(screen.getByText("Elenco POS")).toBeVisible();
  });
  it("chiude la conferma se il salvataggio termina mentre è aperta, senza uscire", () => {
    render(<MemoryRouter initialEntries={["/pos"]}><Albero /></MemoryRouter>);
    modifica(); fireEvent.click(screen.getByRole("link", { name: "Torna all’elenco" }));
    expect(screen.getByRole("dialog")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Salva" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByLabelText("Bozza")).toHaveValue("Modifica importante");
    fireEvent.click(screen.getByRole("link", { name: "Torna all’elenco" }));
    expect(screen.getByText("Elenco POS")).toBeVisible();
  });
  it("attende il ripristino della cronologia se il salvataggio termina durante Indietro", async () => {
    window.history.replaceState({idx:0}, "", "/elenco"); window.history.pushState({idx:1}, "", "/pos");
    render(<BrowserRouter><Albero /></BrowserRouter>); modifica();
    act(() => window.history.back());
    await waitFor(() => expect(screen.getByRole("dialog")).toBeVisible());
    fireEvent.click(screen.getByRole("button", {name:"Salva"}));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(window.location.pathname).toBe("/pos");
    expect(screen.getByLabelText("Bozza")).toHaveValue("Modifica importante");
    act(() => window.history.back()); await screen.findByText("Elenco POS");
    expect(window.location.pathname).toBe("/elenco");
  });
  it("protegge anche la navigazione programmatica replace della sidebar", () => {
    render(<MemoryRouter initialEntries={["/pos"]}><Albero /></MemoryRouter>);
    modifica();
    fireEvent.click(screen.getByRole("button", { name: "Sidebar" }));
    expect(screen.getByRole("dialog")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Esci" }));
    expect(screen.getByText("Elenco POS")).toBeVisible();
  });
  it("protegge navigate(-1) senza creare nuove voci nella cronologia", () => {
    render(<MemoryRouter initialEntries={["/elenco", "/pos"]} initialIndex={1}><Albero /></MemoryRouter>);
    modifica();
    fireEvent.click(screen.getByRole("button", { name: "Indietro" }));
    expect(screen.getByRole("dialog")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Esci" }));
    expect(screen.getByText("Elenco POS")).toBeVisible();
  });
  it.each([false, true])("non ostacola la lettura o la bozza già salvata (protetto=%s)", protetto => {
    render(<MemoryRouter initialEntries={["/pos"]}><Albero protetto={protetto} /></MemoryRouter>);
    modifica();
    if (protetto) fireEvent.click(screen.getByRole("button", { name: "Salva" }));
    fireEvent.click(screen.getByRole("link", { name: "Torna all’elenco" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByText("Elenco POS")).toBeVisible();
  });
  it("nel contenitore SchedaCommessa lascia la navigazione al guard già esistente", () => {
    render(<MemoryRouter initialEntries={["/pos"]}><Albero indipendente={false} /></MemoryRouter>);
    modifica();
    fireEvent.click(screen.getByRole("link", { name: "Torna all’elenco" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByText("Elenco POS")).toBeVisible();
  });
  it("Indietro del browser ripristina URL e bozza prima della scelta, e conferma solo la traversata richiesta", async () => {
    window.history.replaceState({ idx: 0 }, "", "/elenco");
    window.history.pushState({ idx: 1 }, "", "/pos");
    render(<BrowserRouter><Albero /></BrowserRouter>);
    modifica();
    act(() => window.history.back());
    await waitFor(() => expect(screen.getByRole("dialog")).toBeVisible());
    await waitFor(() => expect(screen.getByRole("button", { name: "Continua" })).toBeEnabled());
    expect(window.location.pathname).toBe("/pos");
    expect(screen.getByLabelText("Bozza")).toHaveValue("Modifica importante");
    fireEvent.click(screen.getByRole("button", { name: "Continua" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    act(() => window.history.back());
    await waitFor(() => expect(screen.getByRole("button", { name: "Esci" })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: "Esci" }));
    await waitFor(() => expect(screen.getByText("Elenco POS")).toBeVisible());
    expect(window.location.pathname).toBe("/elenco");
  });
  it("due «indietro» insieme: bozza, indirizzo e conferma restano d'accordo", async () => {
    window.history.replaceState({ idx: 0 }, "", "/inizio");
    window.history.pushState({ idx: 1 }, "", "/elenco");
    window.history.pushState({ idx: 2 }, "", "/pos");
    render(<BrowserRouter><Albero /></BrowserRouter>);
    modifica();
    act(() => { window.history.back(); window.history.back(); });
    await waitFor(() => expect(screen.getByRole("button", { name: "Continua" })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: "Continua" }));
    await act(() => new Promise((r) => setTimeout(r, 400)));
    expect(window.location.pathname).toBe("/pos");
    expect(screen.getByLabelText("Bozza")).toHaveValue("Modifica importante");
  });
  it("se il browser scarta il ritorno, si riprova e la conferma non resta bloccata", async () => {
    window.history.replaceState({ idx: 0 }, "", "/elenco");
    window.history.pushState({ idx: 1 }, "", "/pos");
    render(<BrowserRouter><Albero /></BrowserRouter>);
    modifica();
    const go = vi.spyOn(window.history, "go").mockImplementationOnce(() => undefined);
    act(() => window.history.back());
    await waitFor(() => expect(screen.getByRole("button", { name: "Continua" })).toBeEnabled(), { timeout: 2000 });
    expect(go).toHaveBeenCalledTimes(2);
    expect(window.location.pathname).toBe("/pos");
    expect(screen.getByLabelText("Bozza")).toHaveValue("Modifica importante");
  });
});
