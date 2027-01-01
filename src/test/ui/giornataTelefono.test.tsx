/** Il telefono come ce lo si aspetta: si tocca un lavoro e si apre a pagina intera, «indietro» torna alla giornata, un dito di lato cambia giorno. */
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, useNavigate } from "react-router-dom";
import { useEffect } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GiornataTelefono } from "@/components/programmazione/telefono/GiornataTelefono";
import { usePaginaLavoro } from "@/components/programmazione/telefono/usePaginaLavoro";
import { nomeLavoro, titoloLavoro } from "@/components/programmazione/telefono/titoloLavoro";
import type { CommessaGiorno, Intervento, PersonaGiorno } from "@/lib/programmazione/giornata";

const lavoro = { id: "i1", tipo: "commessa", orderId: "o1", codice: "C-456", titolo: "Famiglia Verdi", indirizzo: "Via Roma 5, Bergamo", faseId: null, inizio: "08:00", fine: "12:00", persone: ["p1"], capoId: null, mezzi: [], note: null } as unknown as Intervento;
const persona = { id: "p1", nome: "Andrea", cognome: "Colombo", ruolo: "operaio", assenza: null } as unknown as PersonaGiorno;
const commessa = { id: "o1", codice: "C-456", cliente: "Famiglia Verdi", descrizione: "Serramenti", indirizzo: "Via Roma 5, Bergamo", telefono: "035123" } as unknown as CommessaGiorno;
const f = { giorno: vi.fn(), sposta: vi.fn(), togli: vi.fn(), ripeti: vi.fn(), dettagli: vi.fn() };
let pagina: ReturnType<typeof usePaginaLavoro>, indietro: () => void;

function Prova({ modificabile = true }) {
  const qui = usePaginaLavoro(), naviga = useNavigate();
  useEffect(() => { pagina = qui; indietro = () => naviga(-1); });
  return <GiornataTelefono giorno="2027-01-07" oggi="2027-01-06" onGiorno={f.giorno} giornata={{ giorno: "2027-01-07", interventi: [lavoro] }} lavori={[lavoro]} persone={[persona]} personaDi={new Map([["p1", persona]])}
    mezzoDi={new Map()} esternoDi={new Map()} commessaDi={new Map([["o1", commessa]])} avvisi={[]} modificabile={modificabile} evidenzia={null} stato={null} pubblica={null} prossimi={["2027-01-08"]} fineLavori={() => null}
    aperto={qui.aperto?.id ?? null} onApri={qui.apri} onChiudi={qui.chiudi} onProgramma={vi.fn()} onCopia={vi.fn()} onCambia={qui.apri} onSposta={f.sposta} onRipeti={f.ripeti} onDettagli={f.dettagli} onTogli={f.togli} />;
}
const monta = (modificabile = true) => render(<MemoryRouter><Prova modificabile={modificabile} /></MemoryRouter>);
const apri = async () => { fireEvent.click(screen.getByRole("button", { name: /Famiglia Verdi/ })); return within(await screen.findByRole("dialog", { name: "Famiglia Verdi" })); };
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe("giornata sul telefono", () => {
  it("si tocca il lavoro: pagina intera con chiamata, strada e valori attuali; indietro torna alla giornata", async () => {
    monta(); const p = await apri();
    expect(p.getByRole("link", { name: "Chiama" })).toHaveAttribute("href", "tel:035123");
    expect(p.getByRole("link", { name: "Commessa" })).toHaveAttribute("href", "/azienda/ordini/o1");
    expect(p.getByRole("button", { name: /Chi ci va\s*Andrea/ })).toBeVisible();
    fireEvent.click(p.getByRole("button", { name: /Orario/ }));
    await waitFor(() => expect(pagina.aperto).toEqual({ id: "i1", cosa: "quando" }));
    indietro(); await waitFor(() => expect(pagina.aperto).toEqual({ id: "i1", cosa: undefined }));
    indietro(); await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });
  it("togliere e spostare chiudono prima la pagina del lavoro", async () => {
    monta(); fireEvent.click((await apri()).getByRole("button", { name: "Togli dalla giornata" }));
    expect(f.togli).toHaveBeenCalledWith(lavoro); await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    fireEvent.click((await apri()).getByRole("button", { name: /^Giorno/ }));
    expect(f.sposta).toHaveBeenCalledWith("i1"); await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });
  it("chi può solo guardare non trova comandi per cambiare", async () => {
    monta(false); const p = await apri();
    expect(p.queryByRole("button", { name: /Chi ci va|Orario|Togli|^Giorno/ })).toBeNull();
    expect(p.getByText("Andrea")).toBeVisible();
  });
  it("un dito di lato cambia giorno; in verticale, corto o dal bordo no", () => {
    monta(); const qui = screen.getByRole("button", { name: /Famiglia Verdi/ });
    const scorri = (da: [number, number], a: [number, number]) => { fireEvent.touchStart(qui, { touches: [{ clientX: da[0], clientY: da[1] }] }); fireEvent.touchEnd(qui, { changedTouches: [{ clientX: a[0], clientY: a[1] }] }); };
    scorri([200, 300], [190, 100]); scorri([200, 300], [160, 300]); scorri([10, 300], [200, 300]); scorri([200, 300], [100, 400]);
    expect(f.giorno).not.toHaveBeenCalled();
    scorri([250, 300], [120, 310]); expect(f.giorno).toHaveBeenLastCalledWith("2027-01-08");
    scorri([120, 300], [250, 310]); expect(f.giorno).toHaveBeenLastCalledWith("2027-01-06");
  });
  it("prima il nome, poi il codice", () => {
    expect(nomeLavoro("C-1 · Rossi", "C-1")).toBe("Rossi");
    expect(titoloLavoro("C-1 · Rossi", "C-1")).toBe("Rossi · C-1");
    expect(titoloLavoro("C-1", "C-1")).toBe("C-1");
    expect(titoloLavoro("Ritiro", null)).toBe("Ritiro");
  });
});
