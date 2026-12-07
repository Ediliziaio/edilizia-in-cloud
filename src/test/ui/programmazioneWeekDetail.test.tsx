import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import DettaglioInterventoSettimana from "@/components/programmazione/DettaglioInterventoSettimana";
import type { FaseGiorno } from "@/hooks/useProgrammazioneGiornata";
import type { Intervento, PersonaGiorno, SquadraGiorno } from "@/lib/programmazione/giornata";

const m = vi.hoisted(() => ({
  auth: { user: { id: "actor" }, effectiveCompany: { id: "company" } },
  permissions: { canViewOrders: true, canViewTickets: true, canEditOrders: true, solaLettura: false, isLoading: false, loadError: null as string | null },
  commesse: { data: [] as FaseGiorno[], isFetching: false, isPending: false, error: null as Error | null },
  assistenze: { data: [] as (FaseGiorno & { ticketId: string })[], isFetching: false, isPending: false, error: null as Error | null },
  readOrders: vi.fn(), readTickets: vi.fn(),
}));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => m.auth }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => m.permissions }));
vi.mock("@/hooks/useProgrammazioneGiornata", () => ({
  useFasiCommesse: (...args: unknown[]) => { m.readOrders(...args); return m.commesse; },
  useFasiAssistenze: (...args: unknown[]) => { m.readTickets(...args); return m.assistenze; },
}));
const intervento: Intervento = { id: "intervention", tipo: "commessa", orderId: "order", codice: "CANTIERE A", titolo: "Controllo superfici", indirizzo: "Luogo dimostrativo", faseId: "selected", inizio: "08:00", fine: "10:00", persone: ["person", "missing-person"], capoId: "person", mezzi: ["vehicle", "missing-vehicle"], note: "Prima riga\nSeconda riga" };
const persona: PersonaGiorno = { id: "person", nome: "Mario", cognome: "Demo", colore: null, mansione: null, operaio: true, ruolo: "operaio", squadraId: null, previstoOrderId: null, assenza: null };
const squadra: SquadraGiorno = { id: "team", nome: "Squadra Demo", colore: null, responsabileId: null, componenti: [] };
const fase = (id: string, extra: Partial<FaseGiorno> = {}): FaseGiorno => ({ id, orderId: "order", nome: "Lavorazione " + id, stato: "da_iniziare", attivaOggi: false, percentuale: 25, dal: null, al: null, note: null, ...extra });
const defaults = () => ({ companyId: "company", giorno: "2026-12-02", intervento, persone: [persona], mezzi: [{ id: "vehicle", nome: "Furgone Demo", targa: null, orderId: null }], squadraDellaPersona: new Map([["person", squadra]]), onChiudi: vi.fn(), onApriGiorno: vi.fn() });
beforeEach(() => {
  m.auth.effectiveCompany.id = "company";
  Object.assign(m.permissions, { canViewOrders: true, canViewTickets: true, canEditOrders: true, solaLettura: false, isLoading: false, loadError: null });
  Object.assign(m.commesse, { data: [], isFetching: false, isPending: false, error: null });
  Object.assign(m.assistenze, { data: [], isFetching: false, isPending: false, error: null });
  m.readOrders.mockClear(); m.readTickets.mockClear();
});
afterEach(cleanup);

it("legge solo la commessa selezionata e il giorno dell’intervento", () => {
  render(<DettaglioInterventoSettimana {...defaults()} />);
  expect(m.readOrders).toHaveBeenLastCalledWith("company", "2026-12-02", ["order"]);
  expect(m.readTickets).toHaveBeenLastCalledWith("company", "2026-12-02", [], true);
  expect(screen.getByText(/mercoledì 2 dicembre 2026/)).toBeInTheDocument();
  expect(screen.getByText("08:00–10:00")).toBeInTheDocument();
});
it("apre il dettaglio dal titolo, senza spostare il focus al comando in fondo alle note", () => {
  render(<DettaglioInterventoSettimana {...defaults()} intervento={{ ...intervento, note: "Nota lunga\n".repeat(150) }} />);
  expect(screen.getByRole("heading", { name: "Controllo superfici" })).toHaveFocus();
  expect(screen.getByRole("button", { name: "Apri giornata" })).not.toHaveFocus();
});
it("non precarica lavorazioni senza intervento selezionato", () => {
  render(<DettaglioInterventoSettimana {...defaults()} intervento={null} />);
  expect(m.readOrders).toHaveBeenLastCalledWith("company", "2026-12-02", []);
  expect(m.readTickets).toHaveBeenLastCalledWith("company", "2026-12-02", [], true);
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});
it("mostra note complete, persone con capo e squadra, mezzi e fallback senza ID grezzi", () => {
  render(<DettaglioInterventoSettimana {...defaults()} />);
  expect(screen.getByLabelText("Note dell’intervento").textContent).toContain("Prima riga\nSeconda riga");
  expect(screen.getByLabelText("Persone dell’intervento")).toHaveTextContent("Mario DemoCapocantiere");
  expect(screen.getByText("Squadra Demo")).toBeInTheDocument();
  expect(screen.getByText("Persona non disponibile")).toBeInTheDocument();
  expect(screen.getByText("Furgone Demo")).toBeInTheDocument();
  expect(screen.getByText("Mezzo non disponibile")).toBeInTheDocument();
  expect(screen.getByRole("dialog")).not.toHaveTextContent("missing-person");
  expect(screen.getByRole("dialog")).not.toHaveTextContent("missing-vehicle");
});
it("mostra le fasi attive aperte e quella selezionata fuori data, senza altre lavorazioni", () => {
  m.commesse.data = [fase("selected"), fase("today", { attivaOggi: true }), fase("future"), fase("done", { stato: "completata", attivaOggi: true }), fase("foreign", { orderId: "other", attivaOggi: true })];
  render(<DettaglioInterventoSettimana {...defaults()} />);
  expect(screen.getByText("Lavorazione selected")).toBeInTheDocument();
  expect(screen.getByText("Lavorazione today")).toBeInTheDocument();
  for (const id of ["future", "done", "foreign"]) expect(screen.queryByText("Lavorazione " + id)).not.toBeInTheDocument();
});
it.each(["isFetching", "isPending"] as const)("durante %s nasconde lavorazioni precedenti", key => {
  m.commesse.data = [fase("selected")]; m.commesse[key] = true;
  render(<DettaglioInterventoSettimana {...defaults()} />);
  expect(screen.getByText("Caricamento delle lavorazioni…")).toBeInTheDocument();
  expect(screen.queryByText("Lavorazione selected")).not.toBeInTheDocument();
});
it("un errore non presenta il dato precedente come lavorazione verificata", () => {
  m.commesse.data = [fase("selected")]; m.commesse.error = new Error("revoked");
  render(<DettaglioInterventoSettimana {...defaults()} />);
  expect(screen.getByRole("alert")).toHaveTextContent("Lavorazioni da verificare");
  expect(screen.queryByText("Lavorazione selected")).not.toBeInTheDocument();
});
it("se la fase scelta non è più disponibile lo dichiara senza mostrare il suo ID", () => {
  render(<DettaglioInterventoSettimana {...defaults()} />);
  expect(screen.getByText(/La lavorazione selezionata non è disponibile/)).toBeInTheDocument();
  expect(screen.getByLabelText("Lavorazioni dell’intervento")).not.toHaveTextContent("selected");
});
it("le assistenze usano soltanto il ticket corrente e conservano la fase legacy selezionata", () => {
  m.commesse.data = [fase("selected"), fase("other-order-phase", { attivaOggi: true })];
  m.assistenze.data = [{ ...fase("own", { attivaOggi: true }), ticketId: "ticket" }, { ...fase("foreign-ticket", { attivaOggi: true }), ticketId: "other-ticket" }];
  render(<DettaglioInterventoSettimana {...defaults()} intervento={{ ...intervento, tipo: "manutenzione", fonteId: "ticket" }} />);
  expect(m.readTickets).toHaveBeenLastCalledWith("company", "2026-12-02", ["ticket"], true);
  expect(screen.getByText("Lavorazione own")).toBeInTheDocument();
  expect(screen.getByText("Lavorazione selected")).toBeInTheDocument();
  expect(screen.queryByText("Lavorazione foreign-ticket")).not.toBeInTheDocument();
  expect(screen.queryByText("Lavorazione other-order-phase")).not.toBeInTheDocument();
});
it("il permesso assistenze negato segnala la fonte senza mostrarne vecchie fasi", () => {
  m.permissions.canViewTickets = false;
  m.assistenze.data = [{ ...fase("old", { attivaOggi: true }), ticketId: "ticket" }];
  render(<DettaglioInterventoSettimana {...defaults()} intervento={{ ...intervento, tipo: "manutenzione", fonteId: "ticket" }} />);
  expect(m.readTickets).toHaveBeenLastCalledWith("company", "2026-12-02", ["ticket"], false);
  expect(screen.getByRole("alert")).toHaveTextContent("permessi attuali");
  expect(screen.queryByText("Lavorazione old")).not.toBeInTheDocument();
});
it.each(["tenant", "permission", "pending", "error"])("maschera note e risorse con autorità non valida: %s", cause => {
  const props = defaults(); const app = render(<DettaglioInterventoSettimana {...props} />);
  if (cause === "tenant") m.auth.effectiveCompany.id = "other";
  if (cause === "permission") m.permissions.canViewOrders = false;
  if (cause === "pending") m.permissions.isLoading = true;
  if (cause === "error") m.permissions.loadError = "revoked";
  app.rerender(<DettaglioInterventoSettimana {...props} />);
  expect(screen.queryByText("Controllo superfici")).not.toBeInTheDocument();
  expect(screen.queryByText("Furgone Demo")).not.toBeInTheDocument();
  expect(screen.queryByLabelText("Note dell’intervento")).not.toBeInTheDocument();
  expect(m.readOrders).toHaveBeenLastCalledWith(null, "2026-12-02", []);
});
it("apre la giornata soltanto tramite il comando esplicito, dopo avere chiuso il pannello", () => {
  const props = defaults(); render(<DettaglioInterventoSettimana {...props} />);
  expect(props.onApriGiorno).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Apri giornata" }));
  expect(props.onChiudi).toHaveBeenCalledOnce(); expect(props.onApriGiorno).toHaveBeenCalledWith("2026-12-02");
  expect(props.onChiudi.mock.invocationCallOrder[0]).toBeLessThan(props.onApriGiorno.mock.invocationCallOrder[0]);
});
it("la chiusura del pannello non naviga né invia effetti business", () => {
  const props = defaults(); render(<DettaglioInterventoSettimana {...props} />);
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Chiudi" }));
  expect(props.onChiudi).toHaveBeenCalledOnce(); expect(props.onApriGiorno).not.toHaveBeenCalled();
});
it("in sola lettura mostra il dettaglio e apre la giornata senza promettere modifiche", () => {
  m.permissions.canEditOrders = false; m.permissions.solaLettura = true;
  const props = defaults(); render(<DettaglioInterventoSettimana {...props} />);
  expect(screen.getByText("Controllo superfici")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /modificare/ })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Apri giornata" }));
  expect(props.onApriGiorno).toHaveBeenCalledWith("2026-12-02");
});
it("ripristina il focus tramite il pulsante originario quando si chiude con Esc", async () => {
  const props = defaults(), opener = document.createElement("button");
  opener.textContent = "Intervento in griglia"; document.body.append(opener); opener.focus();
  const onRipristinaFocus = vi.fn(() => opener.focus({ preventScroll: true }));
  const app = render(<DettaglioInterventoSettimana {...props} onRipristinaFocus={onRipristinaFocus} />);
  fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
  expect(props.onChiudi).toHaveBeenCalledOnce();
  app.rerender(<DettaglioInterventoSettimana {...props} intervento={null} onRipristinaFocus={onRipristinaFocus} />);
  await waitFor(() => expect(opener).toHaveFocus());
  expect(onRipristinaFocus).toHaveBeenCalledOnce(); opener.remove();
});
it("quando il focus passa a un controllo esterno non lo ruba per tornare all’intervento", async () => {
  const props = defaults(), outside = document.createElement("input");
  outside.setAttribute("aria-label", "Ricerca nella griglia"); document.body.append(outside);
  const onRipristinaFocus = vi.fn();
  const app = render(<DettaglioInterventoSettimana {...props} onRipristinaFocus={onRipristinaFocus} />);
  act(() => outside.focus());
  await waitFor(() => expect(props.onChiudi).toHaveBeenCalledOnce());
  app.rerender(<DettaglioInterventoSettimana {...props} intervento={null} onRipristinaFocus={onRipristinaFocus} />);
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  expect(outside).toHaveFocus(); expect(onRipristinaFocus).not.toHaveBeenCalled(); outside.remove();
});
