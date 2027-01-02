import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { PianificaAssegnazione } from "@/components/orders/PianificaAssegnazione";
import type { Squadra } from "@/hooks/useOperai";

vi.mock("@/hooks/useAssignmentHourlyCost", () => ({
  useDipendentiDeiProfili: () => legami,
  useCostiOrariPrevisione: () => ({ allowed: true, data: new Map([["mario", 25]]), isPending: false }),
}));
afterEach(cleanup);

it("conserva l'esito parziale e riprende dalla prima operazione non confermata", async () => {
  const date = vi.fn().mockResolvedValue(undefined);
  const assegna = vi.fn().mockRejectedValueOnce(new Error("Connessione interrotta")).mockResolvedValue(undefined);
  const occupato = vi.fn();
  const onPassaggi = vi.fn(() => [{ nome: "date della fase", esegui: date }, { nome: "operaio", esegui: assegna }]);
  render(<PianificaAssegnazione
    ambiti={[{ id: "fase", nome: "Serramenti", faseId: "fase", dal: "2026-11-23", al: "2026-11-25" }]}
    persone={[{ id: "mario", label: "Mario Rossi" }]} squadre={[]} calendario={{ lavorativo: () => true, sabato: false }}
    puoPersone puoSquadre puoVoci puoDate onPassaggi={onPassaggi} onOccupato={occupato}
  />);
  fireEvent.click(screen.getByRole("checkbox", { name: "Mario Rossi" }));
  fireEvent.click(screen.getByRole("button", { name: "Salva assegnazione" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("1 di 2 operazioni confermate");
  expect(occupato).toHaveBeenLastCalledWith(true);
  expect(onPassaggi).toHaveBeenCalledWith(expect.objectContaining({ ore: [24], personeConTariffa: new Set(["mario"]) }));
  fireEvent.click(screen.getByRole("button", { name: "Completa il salvataggio" }));
  await waitFor(() => expect(occupato).toHaveBeenLastCalledWith(false));
  expect(date).toHaveBeenCalledTimes(1);
  expect(assegna).toHaveBeenCalledTimes(2);
  expect(onPassaggi).toHaveBeenCalledTimes(1);
});

it("permette di cambiare la quota di ogni voce e salva soltanto un totale completo", async () => {
  const salva = vi.fn().mockResolvedValue(undefined);
  const squadra: Squadra = { id: "sq", nome: "Squadra demo", colore: null, responsabile: null, componenti: [], commesse: [] };
  render(<PianificaAssegnazione
    ambiti={[
      { id: "v1", nome: "Esecuzione", faseId: "fase", sottofaseId: "v1" },
      { id: "v2", nome: "Verifica", faseId: "fase", sottofaseId: "v2" },
    ]}
    persone={[{ id: "mario", label: "Mario Rossi" }]} squadre={[squadra]}
    calendario={{ lavorativo: () => true, sabato: false }} puoPersone puoSquadre puoVoci puoDate
    previsionale={{ salva }} onOccupato={vi.fn()}
  />);
  fireEvent.click(screen.getByRole("checkbox", { name: "Mario Rossi" }));
  fireEvent.change(screen.getByLabelText("Dal"), { target: { value: "2026-11-23" } });
  fireEvent.change(screen.getByLabelText("Al"), { target: { value: "2026-11-24" } });
  const submit = screen.getByRole("button", { name: "Salva previsionale" });
  expect(screen.getByLabelText("Ore giornaliere per Esecuzione")).toHaveValue("4");
  fireEvent.change(screen.getByLabelText("Ore giornaliere per Esecuzione"), { target: { value: "6" } });
  expect(submit).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Ore giornaliere per Verifica"), { target: { value: "2" } });
  expect(submit).toBeEnabled();
  fireEvent.click(submit);
  await waitFor(() => expect(salva).toHaveBeenCalledWith(expect.objectContaining({
    oreGiorno: 8, microOrePerAmbito: [6_000_000, 2_000_000], dal: "2026-11-23", al: "2026-11-24",
  }), expect.any(String)));
});

it("porta la proposta dalla mappa al salvataggio esistente dopo la conferma", async () => {
  const assegna = vi.fn().mockResolvedValue(undefined);
  const onPassaggi = vi.fn(() => [{ nome: "operaio", esegui: assegna }]);
  render(<PianificaAssegnazione
    ambiti={[{ id: "fase", nome: "Serramenti", faseId: "fase", dal: "2026-11-23", al: "2026-11-25" }]}
    persone={[{ id: "mario", label: "Mario Rossi", campoUserId: "profilo-mario" }]} squadre={[]}
    calendario={{ lavorativo: () => true, sabato: false }} puoPersone puoSquadre puoVoci puoDate
    proposta={{ id: "profilo-mario", nome: "Mario Rossi", tipo: "operai", giorno: "2026-11-24",
      inizio: "10:00", fine: "11:00", company: "azienda", orderId: "commessa" }}
    onPassaggi={onPassaggi} onOccupato={vi.fn()}
  />);
  expect(screen.getByText(/Proposta dalla mappa.*10:00–11:00/)).toBeVisible();
  expect(screen.getByRole("checkbox", { name: "Mario Rossi" })).toBeChecked();
  expect(onPassaggi).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Salva assegnazione" }));
  await waitFor(() => expect(assegna).toHaveBeenCalledOnce());
  expect(onPassaggi).toHaveBeenCalledWith(expect.objectContaining({ persone: ["mario"], periodo: null }));
});

const legami = { isLoading: false, isError: false, data: new Map<string, string>() };
afterEach(() => {
  legami.isLoading = false;
  legami.isError = false;
  legami.data.clear();
});

it("attende il profilo e non aggiunge una seconda volta un operaio compreso in squadra", async () => {
  const onPassaggi = vi.fn(() => [{ nome: "squadra", esegui: async (): Promise<void> => undefined }]);
  const squadra: Squadra = { id: "sq", nome: "Posatori", colore: null, responsabile: null, commesse: [],
    componenti: [{ id: "profilo", nome: "Mario", cognome: "Rossi", colore_avatar: null, mansione: null, ha_accesso_app: true }] };
  const form = <PianificaAssegnazione ambiti={[{ id: "f", nome: "Posa", faseId: "f" }]}
    persone={[{ id: "mario", label: "Mario Rossi" }]} squadre={[squadra]} calendario={{ lavorativo: () => true, sabato: false }}
    puoPersone puoSquadre puoVoci puoDate onPassaggi={onPassaggi} onOccupato={vi.fn()} />;
  legami.isLoading = true;
  const ui = render(form);
  fireEvent.click(screen.getByRole("checkbox", { name: "Mario Rossi" }));
  fireEvent.click(screen.getByRole("checkbox", { name: /Posatori/ }));
  const salva = screen.getByRole("button", { name: "Salva assegnazione" });
  expect(salva).toBeDisabled();
  legami.isLoading = false;
  legami.isError = true;
  ui.rerender(<PianificaAssegnazione {...form.props} />);
  expect(salva).toBeDisabled();
  expect(screen.getByRole("alert")).toHaveTextContent("componenti");
  legami.isError = false;
  legami.data.set("profilo", "mario");
  ui.rerender(<PianificaAssegnazione {...form.props} />);
  fireEvent.click(salva);
  await waitFor(() => expect(onPassaggi).toHaveBeenCalledWith(expect.objectContaining({ persone: [], squadre: ["sq"] })));
});

it("non ignora una data inserita a metà", () => {
  render(<PianificaAssegnazione ambiti={[{ id: "f", nome: "Posa", faseId: "f" }]}
    persone={[{ id: "m", label: "Mario" }]} squadre={[]} calendario={{ lavorativo: () => true, sabato: false }}
    puoPersone puoSquadre puoVoci puoDate onPassaggi={vi.fn()} onOccupato={vi.fn()} />);
  fireEvent.click(screen.getByRole("checkbox", { name: "Mario" }));
  fireEvent.change(screen.getByLabelText("Dal"), { target: { value: "2026-12-17" } });
  expect(screen.getByRole("button", { name: "Salva assegnazione" })).toBeDisabled();
  expect(screen.getByText(/Completa la data/)).toBeVisible();
});

it("anticipa le assegnazioni parziali e le date sovrascritte prima della conferma", () => {
  const salva = vi.fn();
  render(<PianificaAssegnazione ambiti={[{ id: "a", nome: "Posa", faseId: "a", dal: "2026-12-01" }, { id: "b", nome: "Scavi", faseId: "b" }]}
    persone={[{ id: "mario", label: "Mario" }]} squadre={[]} calendario={{ lavorativo: () => true, sabato: false }}
    puoPersone puoSquadre puoVoci puoDate doveAssegnato={() => 1} onPassaggi={salva} onOccupato={vi.fn()} />);
  fireEvent.click(screen.getByRole("checkbox", { name: /Mario/ }));
  const riepilogo = screen.getByRole("region", { name: "Riepilogo assegnazione" });
  expect(riepilogo).toHaveTextContent("Nuovi incarichi 1 · Già presenti 1");
  fireEvent.change(screen.getByLabelText("Dal"), { target: { value: "2026-12-17" } });
  fireEvent.change(screen.getByLabelText("Al"), { target: { value: "2026-12-18" } });
  expect(riepilogo).not.toHaveTextContent("Date esistenti");
  fireEvent.click(screen.getByRole("checkbox", { name: /Applica il periodo/ }));
  expect(riepilogo).toHaveTextContent("Periodi da aggiornare 2");
  expect(riepilogo).toHaveTextContent("Date esistenti da sostituire (1)");
  expect(salva).not.toHaveBeenCalled();
});

it("distingue il costo del nuovo incarico dalla stima totale e invia soltanto la quota mancante", async () => {
  const passo = vi.fn().mockResolvedValue(true);
  const salva = vi.fn(() => [{ nome: "assegnazione", esegui: passo }]);
  render(<PianificaAssegnazione ambiti={[{ id: "a", nome: "Posa", faseId: "a" }, { id: "b", nome: "Scavi", faseId: "b" }]}
    persone={[{ id: "mario", label: "Mario" }]} squadre={[]} calendario={{ lavorativo: () => true, sabato: false }}
    puoPersone puoSquadre puoVoci puoDate doveAssegnato={(_id, _tipo, ambiti) => ambiti.filter(a => a.id === "a").length}
    onPassaggi={salva} onOccupato={vi.fn()} />);
  fireEvent.click(screen.getByRole("checkbox", { name: /Mario/ }));
  for (const nome of ["Dal", "Al"]) fireEvent.change(screen.getByLabelText(nome), { target: { value: "2026-12-17" } });
  expect(screen.getByRole("region", {name: "Riepilogo assegnazione"})).toHaveTextContent(/4 h · 100,00/);
  fireEvent.click(screen.getByRole("button", { name: "Salva assegnazione" }));
  await waitFor(() => expect(passo).toHaveBeenCalledOnce());
  expect(salva).toHaveBeenCalledWith(expect.objectContaining({ diretti: [
    { persona: "mario", ambito: expect.objectContaining({ id: "b" }), ore: 4 },
  ] }));
});

it("non esegue scritture separate dopo un timeout o quando manca la funzione senza una nuova conferma", async () => {
  const prima = vi.fn().mockRejectedValueOnce(new Error("Timeout")).mockResolvedValueOnce(false);
  const singola = vi.fn().mockResolvedValue(undefined);
  render(<PianificaAssegnazione ambiti={[{ id: "a", nome: "Posa", faseId: "a" }]}
    persone={[{ id: "mario", label: "Mario" }]} squadre={[]} calendario={{ lavorativo: () => true, sabato: false }}
    puoPersone puoSquadre puoVoci puoDate onOccupato={vi.fn()}
    onPassaggi={() => [{ nome: "blocco", esegui: prima, compatibilita: [{ nome: "fase", esegui: singola }] }]} />);
  fireEvent.click(screen.getByRole("checkbox", { name: /Mario/ }));
  fireEvent.click(screen.getByRole("button", { name: "Salva assegnazione" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Timeout");
  fireEvent.click(screen.getByRole("button", { name: "Completa il salvataggio" }));
  await screen.findByText(/Salvataggio unico non disponibile/);
  expect(singola).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Completa il salvataggio" }));
  await waitFor(() => expect(singola).toHaveBeenCalledOnce());
});

it("personalizza le ore di febbraio senza toccare gennaio e salva le date lavorative", async () => {
  const salva = vi.fn().mockResolvedValue(undefined);
  render(<PianificaAssegnazione ambiti={[{id:"f",nome:"Posa",faseId:"f",dal:"2027-01-31",al:"2027-02-02"}]}
    persone={[{id:"mario",label:"Mario Rossi"}]} squadre={[]} calendario={{lavorativo:()=>true,sabato:false}}
    puoPersone puoSquadre puoVoci puoDate previsionale={{salva}} onOccupato={vi.fn()} />);
  fireEvent.click(screen.getByRole("checkbox",{name:"Mario Rossi"}));
  fireEvent.click(screen.getByText(/Pianifica per mese e persona/));
  fireEvent.click(screen.getByRole("button",{name:"febbraio 2027"}));
  const campo=screen.getByLabelText("Mario Rossi · 2027-02 · ore");
  fireEvent.change(campo,{target:{value:"2,5"}});
  fireEvent.blur(campo);
  expect(screen.getByText(/Calendario personalizzato · 10,5 h/)).toBeVisible();
  fireEvent.click(screen.getByRole("button",{name:"Salva previsionale"}));
  await waitFor(()=>expect(salva).toHaveBeenCalledWith(expect.objectContaining({eccezioni:{mario:{"2027-02-01":2500000,"2027-02-02":0}}}),expect.any(String)));
});
