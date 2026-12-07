import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import PreparaIntervento from "@/components/programmazione/PreparaIntervento";
import type { Intervento, MezzoGiorno, PersonaGiorno } from "@/lib/programmazione/giornata";

const persona = (id: string, nome: string, assenza: string | null = null): PersonaGiorno => ({ id, nome, cognome: "Demo", assenza, colore: null, mansione: null, operaio: true, ruolo: "operaio", squadraId: null, previstoOrderId: null });
const persone = [persona("p1", "Anna"), persona("p2", "Luca"), persona("p3", "Mario", "In ferie")];
const mezzi: MezzoGiorno[] = [{ id: "m1", nome: "Furgone Demo", targa: null, orderId: null }];
const intervento = (extra: Partial<Intervento> = {}): Intervento => ({ id: "draft", tipo: "commessa", orderId: "order", codice: "C1", titolo: "Posa materiali", indirizzo: null, faseId: null, inizio: null, fine: null, persone: [], mezzi: [], capoId: null, note: "Nota da conservare dal chiamante", ...extra });
const props = (i = intervento()) => ({ intervento: i, giorno: "2026-12-02", persone, mezzi, presenti: [] as Intervento[], onConferma: vi.fn(), onIndietro: vi.fn() });
afterEach(cleanup);
const conferma = () => fireEvent.click(screen.getByRole("button", { name: "Aggiungi alla giornata", exact: true }));
const seleziona = (nome: string) => fireEvent.click(screen.getByRole("checkbox", { name: nome, exact: true }));

it("scegliere orari e risorse non inserisce finché non viene confermato", () => {
  const p = props(); render(<PreparaIntervento {...p} />);
  fireEvent.change(screen.getByLabelText("Inizio"), { target: { value: "08:00" } }); fireEvent.change(screen.getByLabelText("Fine"), { target: { value: "10:00" } });
  seleziona("Anna Demo"); seleziona("Furgone Demo"); expect(p.onConferma).not.toHaveBeenCalled(); conferma();
  expect(p.onConferma).toHaveBeenCalledWith({ inizio: "08:00", fine: "10:00", persone: ["p1"], mezzi: ["m1"], capoId: null, momento: null });
  expect(Object.keys(p.onConferma.mock.calls[0][0]).sort()).toEqual(["capoId", "fine", "inizio", "mezzi", "momento", "persone"]);
});
it("si può confermare una bozza senza orario o risorse", () => {
  const p = props(); render(<PreparaIntervento {...p} />); conferma();
  expect(p.onConferma).toHaveBeenCalledWith({ inizio: null, fine: null, persone: [], mezzi: [], capoId: null, momento: null });
});
it.each([["10:00", "09:00"], ["10:00", "10:00"], [null, "10:00"], ["bad", null], ["24:00", null], ["08:00", "99:99"]])("blocca l’intervallo non valido %s–%s", (inizio, fine) => {
  const p = props(intervento({ inizio, fine })); render(<PreparaIntervento {...p} />);
  expect(screen.getByRole("alert")).toBeVisible(); expect(screen.getByRole("button", { name: "Aggiungi alla giornata" })).toBeDisabled();
  fireEvent.submit(screen.getByRole("form", { name: "Prepara intervento" })); expect(p.onConferma).not.toHaveBeenCalled();
});
it("l’ora d’inizio da sola è consentita, e toglie il momento relativo", () => {
  const p = props(intervento({ tipo: "commissione", momento: "dopo" })); render(<PreparaIntervento {...p} />);
  fireEvent.change(screen.getByLabelText("Inizio"), { target: { value: "17:15" } }); conferma();
  expect(p.onConferma).toHaveBeenCalledWith(expect.objectContaining({ inizio: "17:15", fine: null, momento: null }));
});
it("conserva il momento relativo senza inventare un orario", () => {
  const p = props(intervento({ tipo: "commissione", momento: "dopo" })); render(<PreparaIntervento {...p} />); conferma();
  expect(p.onConferma).toHaveBeenCalledWith(expect.objectContaining({ inizio: null, fine: null, momento: "dopo" }));
});
it("non consente di selezionare persone assenti", () => {
  const p = props(); render(<PreparaIntervento {...p} />); expect(screen.getByRole("checkbox", { name: "Mario Demo · In ferie" })).toBeDisabled();
  seleziona("Anna Demo"); conferma(); expect(p.onConferma.mock.calls[0][0].persone).toEqual(["p1"]);
});
it("una persona diventata assente blocca la conferma finché rimossa", () => {
  const p = props(); const app = render(<PreparaIntervento {...p} />); seleziona("Anna Demo");
  app.rerender(<PreparaIntervento {...p} persone={[persona("p1", "Anna", "A riposo"), persone[1]]} />);
  expect(screen.getByRole("button", { name: "Aggiungi alla giornata" })).toBeDisabled();
  fireEvent.submit(screen.getByRole("form", { name: "Prepara intervento" })); expect(p.onConferma).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Rimuovi selezioni non disponibili" })); conferma(); expect(p.onConferma.mock.calls[0][0].persone).toEqual([]);
});
it("non invia persone o mezzi rimossi dal catalogo aggiornato", () => {
  const p = props(); const app = render(<PreparaIntervento {...p} />); seleziona("Anna Demo"); seleziona("Furgone Demo");
  app.rerender(<PreparaIntervento {...p} persone={[]} mezzi={[]} />);
  expect(screen.getByRole("button", { name: "Aggiungi alla giornata" })).toBeDisabled();
  expect(screen.queryByText("p1")).toBeNull(); expect(screen.queryByText("m1")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Rimuovi selezioni non disponibili" })); conferma();
  expect(p.onConferma.mock.calls[0][0]).toMatchObject({ persone: [], mezzi: [], capoId: null });
});
it("selezioni iniziali duplici vengono normalizzate e il capo rimosso non è inviato", () => {
  const p = props(intervento({ persone: ["p1", "p1"], mezzi: ["m1", "m1"], capoId: "p1" })); render(<PreparaIntervento {...p} />);
  expect(screen.getByRole("checkbox", { name: "Anna Demo" })).toBeChecked(); seleziona("Anna Demo"); conferma();
  expect(p.onConferma.mock.calls[0][0]).toMatchObject({ persone: [], mezzi: ["m1"], capoId: null });
});
it("un capo iniziale ancora selezionato viene conservato", () => {
  const p = props(intervento({ persone: ["p1"], capoId: "p1" })); render(<PreparaIntervento {...p} />); conferma(); expect(p.onConferma.mock.calls[0][0].capoId).toBe("p1");
});
it("riutilizza gli avvisi di sovrapposizione senza dichiarare una disponibilità certa", () => {
  const p = props(intervento({ inizio: "09:00", fine: "10:00" })); p.presenti = [intervento({ id: "existing", inizio: "09:30", fine: "11:00", persone: ["p1"], mezzi: ["m1"] })];
  render(<PreparaIntervento {...p} />); seleziona("Anna Demo In 1 intervento del programma"); seleziona("Furgone Demo");
  expect(screen.getByRole("status")).toHaveTextContent("Possibili sovrapposizioni nel programma: 1 persona, 1 mezzo");
  expect(screen.getByText(/non certificano la disponibilità/)).toBeVisible();
});
it("annullare torna alla scelta senza inviare modifiche", () => {
  const p = props(); render(<PreparaIntervento {...p} />); seleziona("Anna Demo"); fireEvent.click(screen.getByRole("button", { name: "Torna alla scelta" }));
  expect(p.onIndietro).toHaveBeenCalledOnce(); expect(p.onConferma).not.toHaveBeenCalled();
});
it("il doppio submit inserisce una sola volta", () => {
  const p = props(); render(<PreparaIntervento {...p} />); const form = screen.getByRole("form", { name: "Prepara intervento" });
  fireEvent.submit(form); fireEvent.submit(form); expect(p.onConferma).toHaveBeenCalledOnce();
});
it("cambiare giorno o intervento elimina le selezioni della preparazione precedente", () => {
  const p = props(); const app = render(<PreparaIntervento {...p} />); seleziona("Anna Demo");
  app.rerender(<PreparaIntervento {...p} giorno="2026-12-03" intervento={intervento({ id: "other" })} />); conferma(); expect(p.onConferma.mock.calls[0][0].persone).toEqual([]);
});

it("distingue mezzi omonimi usando la targa già disponibile", () => {
 const p = props(); render(<PreparaIntervento {...p} mezzi={[{...mezzi[0],targa:"AA123BB"},{...mezzi[0],id:"m2",targa:"CC456DD"}]} />);
 seleziona("Furgone Demo AA123BB"); conferma(); expect(p.onConferma.mock.calls[0][0].mezzi).toEqual(["m1"]);
});
it("cancellare un orario non reintroduce un momento precedente invisibile", () => {
 const p = props(intervento({tipo:"commissione",momento:"prima"})); render(<PreparaIntervento {...p} />);
 fireEvent.change(screen.getByLabelText("Inizio"),{target:{value:"08:00"}}); fireEvent.change(screen.getByLabelText("Inizio"),{target:{value:""}});
 expect(screen.getByRole("button",{name:"In giornata",exact:true})).toHaveAttribute("aria-pressed","true"); conferma();expect(p.onConferma.mock.calls[0][0].momento).toBeNull();
});

it("il nuovo passo porta il focus al titolo senza attivare il campo orario", () => {
 const p=props(); const app=render(<PreparaIntervento {...p}/>);
 expect(screen.getByRole("heading",{name:"Posa materiali"})).toHaveFocus();
 expect(screen.getByLabelText("Inizio")).not.toHaveFocus();
 app.rerender(<PreparaIntervento {...p} giorno="2026-12-03" intervento={intervento({id:"nuovo",titolo:"Secondo intervento"})}/>);
 expect(screen.getByRole("heading",{name:"Secondo intervento"})).toHaveFocus();
});
it("un rifiuto esplicito del chiamante riabilita senza dichiarare aggiunto l’intervento", () => {
 const p=props(); const onConferma=vi.fn().mockReturnValueOnce(false).mockReturnValueOnce(undefined);
 render(<PreparaIntervento {...p} onConferma={onConferma}/>);conferma();
 expect(screen.getByRole("alert")).toHaveTextContent("L’intervento non è stato aggiunto");
 expect(screen.getByRole("button",{name:"Aggiungi alla giornata"})).toBeEnabled();
 expect(screen.queryByRole("button",{name:"Intervento aggiunto"})).toBeNull();
 conferma();expect(onConferma).toHaveBeenCalledTimes(2);
});
