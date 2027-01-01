import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { ComponentProps } from "react";
import { SubappaltoLavorazioni } from "@/components/orders/SubappaltoLavorazioni";
import type { AffidaContrattoDaCommessa } from "@/components/orders/AffidaContrattoDialog";
import type { AffidamentoChiFaCosa } from "@/lib/subappaltatori/affidamentiCommessa";
import type { ContrattoFlusso } from "@/lib/subappaltatori/flussoCommessa";
import type { OperazioneSubappalto, RichiestaDaLavorazioni } from "@/lib/subappaltatori/richiesteDaLavorazioni";

const stubs = vi.hoisted(() => ({
  quote: [] as unknown[],
  listino: { listino: new Map<string, number>(), stima: new Map<string, number>() },
  richieste: [] as RichiestaDaLavorazioni[],
  annullate: [] as RichiestaDaLavorazioni[],
  aggiorna: vi.fn(),
  editor: vi.fn(),
  rpc: vi.fn(async (_nome: string, _p: Record<string, string>) => ({ data: "g".repeat(64), error: null as null })),
  invoke: vi.fn(async (_nome: string, _o: unknown) => ({ data: null as null, error: { context: null as null } })),
}));

vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "utente" }, effectiveCompany: { id: "azienda", name: "Impresa test" } }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: stubs.rpc, functions: { invoke: stubs.invoke }, from: () => {
  const builder = { select: () => builder, eq: () => builder, maybeSingle: async () => ({data: null as null,error: null as null}), single: async () => ({ data: { email: "preventivi@example.invalid" }, error: null as null }) };
  return builder;
} } }));
vi.mock("@/pages/azienda/email/components/EmailComposeDialog", () => ({
  EmailComposeDialog: ({context, onSent}: {context: {initialTo: string[], documentiDaAllegare: File[]}, onSent: () => void}) =>
    <section aria-label="Posta simulata">
      <span>{context.initialTo.join(",")}</span>
      {context.documentiDaAllegare.filter(file => file.size > 0).map(file => <p key={file.name}>{file.name}</p>)}
      <button onClick={onSent}>Simula consegna</button>
    </section>
}));
vi.mock("@/components/orders/InviaRichiesteDialog", () => ({
  InviaRichiesteDialog: ({ richieste }: { richieste: { ditta: string }[] }) => <section aria-label="Invio simulato">{richieste.map((r) => r.ditta).join(", ")}</section>,
}));
vi.mock("@/hooks/useVociPrevisteFasi", () => ({ useVociPrevisteFasi: () => ({ data: [{ id: "scavo", quantita: 10, unita: "m³" }, { id: "altra-fase", quantita: 9, unita: "m" }] }) }));
vi.mock("@/hooks/useDatiAffidaContratto", () => ({ useDatiAffidaContratto: () => ({ data: { contratti: [] as ContrattoFlusso[] } }) }));
vi.mock("@/hooks/useListinoDittaVoci", () => ({ useListinoDittaVoci: () => ({ prezzi: stubs.listino, inCorso: false, errore: false, riprova: vi.fn() }) }));
vi.mock("@/hooks/useAffidamentiCommessa", () => ({ useAffidamentiCommessa: () => ({ data: stubs.quote as AffidamentoChiFaCosa[], refetch: vi.fn() }), }));
vi.mock("@/components/orders/AffidaVociDialog", () => ({
  AffidaVociDialog: ({ voci }: { voci: { id: string }[] }) => <p>Ripartizione {voci.map(v => v.id).join(", ")}</p>,
}));
vi.mock("@/hooks/useRegistroSubappaltoLocale", async () => {
  const { useState } = await import("react");
  return { useRegistroSubappaltoLocale: () => {
    const [richieste, setRichieste] = useState(stubs.richieste);
    return {
      disponibile: true, registro: { richieste, interne: [] as string[] }, annullate: stubs.annullate, annullabili: true,
      aggiorna: async (op: OperazioneSubappalto) => {
        stubs.aggiorna(op);
        if (op.tipo === "crea") setRichieste((precedenti) => [op.richiesta, ...precedenti]);
        if (op.tipo === "offerta") setRichieste((precedenti) => precedenti.map((r) => r.id === op.id ? { ...r, offerta: op.offerta } : r));
      },
    };
  } };
});
vi.mock("@/components/orders/AffidaContrattoDialog", () => ({
  AffidaContrattoDaCommessa: ({ partenza, suRichiesta }: ComponentProps<typeof AffidaContrattoDaCommessa>) => {
    stubs.editor(partenza);
    return <><button onClick={() => void suRichiesta?.(richiesta)}>Salva bozza</button>
      <button onClick={() => void suRichiesta?.(richiesta, [], true)}>Continua all’invio</button></>;
  },
}));
vi.mock("@/components/orders/ComputoSubappaltoAnteprima", () => ({
  ComputoSubappaltoAnteprima: () => <p>Anteprima della richiesta</p>,
}));
vi.mock("@/components/orders/ContrattiSubappaltoCommessa", () => ({
  ContrattiSubappaltoCommessa: ({ contrattoAperto }: { contrattoAperto?: string }) => <p>Contratto aperto {contrattoAperto}</p>,
}));

const fase = { id: "demolizioni", nome: "Demolizioni", faseId: "demolizioni" };
const voce = { id: "v:scavo", nome: "Scavo", faseId: fase.id, voceId: "scavo" };
const richiesta: RichiestaDaLavorazioni = {
  id: "preventivo-1", dittaId: "alfa", ditta: "Impresa Alfa", creataIl: "2026-01-02T09:00:00Z",
  periodo: { dal: null, al: null },
  righe: [
    { id: "scavo", ambito: voce.id, faseId: fase.id, fase: fase.nome, descrizione: voce.nome, quantita: 10, unita: "m³", comprende: "posa" },
    { id: "trasporto", ambito: "v:trasporto", faseId: fase.id, fase: fase.nome, descrizione: "Trasporto", quantita: 2, unita: "viaggi", comprende: "posa" },
  ],
};
const disegna = (apertura?: ComponentProps<typeof SubappaltoLavorazioni>["apertura"], chiuse?: ReadonlySet<string>) =>
  render(<SubappaltoLavorazioni chiuse={chiuse} companyId="azienda" orderId="commessa" ambiti={[fase]} albero={[fase, voce]} apertura={apertura} />);

beforeEach(() => {
  stubs.quote = [];
  stubs.richieste = [];
  stubs.annullate = [];
  stubs.listino = { listino: new Map<string, number>(), stima: new Map<string, number>() };
  stubs.aggiorna.mockClear();
  stubs.editor.mockClear();
});
afterEach(cleanup);

it("avvia la richiesta dalle lavorazioni selezionate e dopo il salvataggio mostra la bozza pronta per l’email", async () => {
  disegna("nuova-richiesta");
  expect(screen.getByRole("heading", { name: "Nuova richiesta di preventivo" })).toBeVisible();
  expect(stubs.editor).toHaveBeenLastCalledWith(expect.objectContaining({ soloRichiesta: true, voci: ["scavo"] }));
  fireEvent.click(screen.getByRole("button", { name: "Salva bozza" }));
  const scheda = await screen.findByRole("article", { name: "Richiesta per Impresa Alfa" });
  expect(screen.getByRole("tab", { name: /Richieste d’offerta/, selected: true })).toBeVisible();
  expect(within(scheda).getByRole("heading", { name: "Impresa Alfa" })).toHaveFocus();
  expect(within(scheda).getByRole("button", { name: "Invia" })).toBeEnabled();
  expect(stubs.aggiorna).toHaveBeenCalledExactlyOnceWith({ tipo: "crea", richiesta });
});

it("mostra lo storico della commessa anche cambiando la fase selezionata", () => {
  stubs.richieste = [{ ...richiesta, righe: [{ ...richiesta.righe[0], ambito: "v:muro", faseId: "murature" }] }];
  disegna();
  expect(screen.getByRole("article", { name: "Richiesta per Impresa Alfa" })).toBeVisible();
  fireEvent.click(screen.getByRole("checkbox", { name: "Solo le lavorazioni selezionate" }));
  expect(screen.getByText("Nessuna richiesta per le lavorazioni selezionate.")).toBeVisible();
  fireEvent.click(screen.getByRole("checkbox", { name: "Solo le lavorazioni selezionate" }));
  expect(screen.getByRole("article", { name: "Richiesta per Impresa Alfa" })).toBeVisible();
});

it("registra anche un’offerta parziale e prepara il contratto con le sole voci quotate", async () => {
  stubs.richieste = [{ ...richiesta, inviataIl: "2026-01-03T10:00:00Z" }];
  disegna();
  const scheda = screen.getByRole("article", { name: "Richiesta per Impresa Alfa" });
  fireEvent.click(within(scheda).getByRole("button", { name: "Registra offerta" }));
  fireEvent.change(within(scheda).getByRole("textbox", { name: "Prezzo offerto per Scavo" }), { target: { value: "18,75" } });
  fireEvent.click(within(scheda).getByRole("button", { name: "Salva offerta parziale" }));
  fireEvent.click(await within(scheda).findByRole("button", { name: "Prepara contratto" }));
  expect(stubs.editor).toHaveBeenLastCalledWith(expect.objectContaining({
    voci: ["scavo"],
    offerta: expect.objectContaining({ offerta: expect.objectContaining({ prezzi: { scavo: 18.75 } }) }),
  }));
});

it("apre il contratto collegato dalla richiesta", () => {
  stubs.richieste = [{ ...richiesta, contrattoId: "c1" }];
  disegna();
  fireEvent.click(screen.getByRole("button", { name: "Apri contratto" }));
  expect(screen.getByRole("tab", { name: "Contratti e SAL", selected: true })).toBeVisible();
  expect(screen.getByText("Contratto aperto c1")).toBeVisible();
});

it("una casella precompilata dal listino e poi svuotata resta vuota: la voce torna da quotare", () => {
  // Il prezzo del listino si mostra, non sta nello stato: solo una stringa vuota scritta a mano
  // può coprirlo. Senza questo, svuotare il campo lo farebbe ricomparire al render dopo.
  stubs.listino = { listino: new Map([["scavo", 17.5]]), stima: new Map() };
  stubs.richieste = [{ ...richiesta, inviataIl: "2026-01-03T10:00:00Z" }];
  disegna();
  const scheda = screen.getByRole("article", { name: "Richiesta per Impresa Alfa" });
  fireEvent.click(within(scheda).getByRole("button", { name: "Registra offerta" }));
  const scavo = within(scheda).getByRole("textbox", { name: "Prezzo offerto per Scavo" });
  fireEvent.change(scavo, { target: { value: "" } });
  expect(scavo).toHaveValue("");
  expect(within(scheda).getByText(/2 voci restano da quotare/)).toBeVisible();
  expect(within(scheda).getByRole("button", { name: "Salva offerta" })).toBeDisabled();
});

it("precompila dal listino della ditta, dichiara la fonte e non tocca quello che abbiamo scritto a mano", async () => {
  stubs.listino = { listino: new Map([["scavo", 17.5]]), stima: new Map([["trasporto", 40]]) };
  stubs.richieste = [{ ...richiesta, inviataIl: "2026-01-03T10:00:00Z" }];
  disegna();
  const scheda = screen.getByRole("article", { name: "Richiesta per Impresa Alfa" });
  fireEvent.click(within(scheda).getByRole("button", { name: "Registra offerta" }));
  const scavo = within(scheda).getByRole("textbox", { name: "Prezzo offerto per Scavo" });
  expect(scavo).toHaveValue("17,5");
  expect(within(scheda).getByText("dal listino di Impresa Alfa")).toBeVisible();
  // La stima nostra non riempie niente: la voce resta da quotare e lo dice.
  expect(within(scheda).getByRole("textbox", { name: "Prezzo offerto per Trasporto" })).toHaveValue("");
  expect(within(scheda).getByText(/Prezzo da definire · stima nostra/)).toBeVisible();

  // Scritto a mano sopra il listino: la fonte cambia e lo scarto dal listino si vede.
  fireEvent.change(scavo, { target: { value: "19,25" } });
  expect(within(scheda).getByText("scritto a mano")).toBeVisible();
  expect(within(scheda).getByText(/a listino 17,50 €/)).toBeVisible();
  expect(within(scheda).getByText(/1 voce resta da quotare/)).toBeVisible();

  // Si chiude anche così: la voce senza prezzo non entra nei prezzi salvati.
  fireEvent.click(within(scheda).getByRole("button", { name: "Salva offerta parziale" }));
  expect(stubs.aggiorna).toHaveBeenCalledWith(expect.objectContaining({
    tipo: "offerta", offerta: expect.objectContaining({ prezzi: { scavo: 19.25 } }),
  }));
  const dopo = await screen.findByRole("article", { name: "Richiesta per Impresa Alfa" });
  expect(within(dopo).getByText("Offerta parziale")).toBeVisible();
  expect(within(dopo).getByText("1 voce senza prezzo: resta da quotare.")).toBeVisible();
  expect(within(dopo).getByRole("button", { name: "Completa i prezzi" })).toBeEnabled();
});

it("quando un prezzo non si legge lo dice nella riga, non solo spegnendo il bottone", () => {
  stubs.richieste = [{ ...richiesta, inviataIl: "2026-01-03T10:00:00Z" }];
  disegna();
  const scheda = screen.getByRole("article", { name: "Richiesta per Impresa Alfa" });
  fireEvent.click(within(scheda).getByRole("button", { name: "Registra offerta" }));
  const scavo = within(scheda).getByRole("textbox", { name: "Prezzo offerto per Scavo" });
  fireEvent.change(scavo, { target: { value: "12,5,3" } });
  expect(within(scheda).getByText("Questo prezzo non si legge: scrivilo come 12,50.")).toBeVisible();
  expect(scavo).toHaveAttribute("aria-invalid", "true");
  expect(within(scheda).getByText("1 prezzo da sistemare per salvare.")).toBeVisible();
  expect(within(scheda).getByRole("button", { name: "Salva offerta" })).toBeDisabled();
  // Svuotare il campo è la via d'uscita: il vuoto è legittimo (voce da quotare), l'illeggibile no.
  fireEvent.change(scavo, { target: { value: "" } });
  expect(within(scheda).queryByText(/non si legge/)).toBeNull();
  expect(within(scheda).getAllByText("Prezzo da definire")).toHaveLength(2);
  expect(within(scheda).getByRole("button", { name: "Salva offerta" })).toBeDisabled();
  // Anche uno zero scritto a mano blocca, ma con la sua via d'uscita: lasciarlo in bianco.
  fireEvent.change(scavo, { target: { value: "0" } });
  expect(within(scheda).getByText("Zero non è un prezzo: se il lavoro è compreso in un’altra voce lascia il campo in bianco, resta da quotare.")).toBeVisible();
  expect(within(scheda).getByText("1 prezzo da sistemare per salvare.")).toBeVisible();
  fireEvent.change(scavo, { target: { value: "12,50" } });
  expect(within(scheda).queryByText(/non si legge/)).toBeNull();
  expect(within(scheda).getByRole("button", { name: "Salva offerta parziale" })).toBeEnabled();
});

it("ripartisce tra ditte solo le voci della fase scelta", () => {
  disegna();
  fireEvent.click(screen.getByRole("button", { name: "Assegna lavorazioni" }));
  expect(screen.getByText("Ripartizione scavo")).toBeVisible();
});

it("dalla singola voce si vede chi la fa e si assegna senza cambiare scheda", () => {
  const apri = vi.fn();
  const quota = { id: "q", voce_id: "scavo", subappaltatore_id: "d", quantita: 6, prezzo_unitario: 22, origine_prezzo: "manuale", comprende: "posa", stato: "bozza", ditta: { ragione_sociale: "Intonaci Alfa" } };
  stubs.quote = [quota];
  const vista = () => <SubappaltoLavorazioni companyId="azienda" orderId="commessa" ambiti={[voce]} albero={[fase, voce]} apri={apri} />;
  const { rerender } = render(vista());
  expect(screen.getByText("Intonaci Alfa 6 m³")).toBeVisible();
  // Una voce sola: il pulsante è il suo, senza un doppione in alto.
  expect(screen.queryByRole("button", { name: "Assegna lavorazioni" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: /^Assegna ditta: / }));
  expect(screen.getByText("Ripartizione scavo")).toBeVisible();
  expect(apri).not.toHaveBeenCalled();
  stubs.quote = [{ ...quota, quantita: 10 }];
  rerender(vista());
  expect(screen.getByRole("button", { name: /^Modifica: / })).toBeVisible();
});

it("registra prezzi manuali senza inviare una richiesta", async()=>{
  disegna();
  fireEvent.click(screen.getByRole("button",{name:"Inserisci offerta ricevuta"}));
  fireEvent.click(screen.getByRole("button",{name:"Salva bozza"}));
  expect(await screen.findByRole("textbox",{name:"Prezzo offerto per Scavo"})).toBeVisible();
  expect(stubs.aggiorna).toHaveBeenCalledTimes(1);
});

it("trova la bozza per ditta e lavorazione e apre i prezzi senza preparare un invio", () => {
  stubs.richieste = [richiesta, { ...richiesta, id: "altra", ditta: "Ditta Beta", inviataIl: "2026-01-03T09:00:00Z" }];
  disegna();
  const cerca = screen.getByRole("searchbox", {name:"Cerca richieste"});
  fireEvent.change(cerca, {target:{value:"alfa TRASPORTO"}});
  expect(screen.queryByText("Ditta Beta")).toBeNull();
  fireEvent.click(screen.getByRole("button", {name:"In attesa"}));
  expect(screen.getByText("Nessuna richiesta corrisponde ai filtri.")).toBeVisible();
  fireEvent.click(screen.getByRole("button", {name:"Azzera filtri"}));
  expect(screen.getByText("Ditta Beta")).toBeVisible();
  fireEvent.click(screen.getByRole("button", {name:"Bozze"}));
  fireEvent.click(screen.getByRole("button", {name:"Registra offerta"}));
  expect(screen.getByRole("textbox", {name:"Prezzo offerto per Scavo"})).toBeVisible();
  expect(stubs.aggiorna).not.toHaveBeenCalled();
});

it("prepara PDF ed Excel per la ditta e registra l'invio solo dopo la consegna simulata", async () => {
  stubs.richieste = [richiesta];
  disegna();
  fireEvent.keyDown(screen.getByRole("button", {name:"Altre azioni per Impresa Alfa"}), {key:"Enter"});
  fireEvent.click(await screen.findByRole("menuitem", {name:"Scrivi l’email a mano"}));
  const mail = within(await screen.findByRole("region", {name:"Posta simulata"}, {timeout:8000}));
  expect(mail.getByText("preventivi@example.invalid")).toBeVisible();
  expect(mail.getByText(/\.pdf$/i)).toBeVisible();
  expect(mail.getByText(/\.xlsx$/i)).toBeVisible();
  expect(stubs.aggiorna).not.toHaveBeenCalled();
  fireEvent.click(mail.getByText("Simula consegna"));
  expect(stubs.aggiorna).toHaveBeenCalledExactlyOnceWith({tipo:"invia",id:richiesta.id});
}, 12000);

it("genera gli allegati della richiesta senza invio", async () => {
  const {fileComputoRichiesta} = await import("@/lib/subappaltatori/richiestaOffertaPdf");
  const {fileFoglioRichiesta} = await import("@/lib/subappaltatori/richiestaOffertaExcel");
  const azienda = {id:"azienda",name:"Ditta esempio"};
  expect((await fileComputoRichiesta(richiesta, azienda)).size).toBeGreaterThan(500);
  expect((await fileFoglioRichiesta(richiesta, azienda)).size).toBeGreaterThan(500);
}, 15000);

it("mantiene in sola lettura i prezzi dell’offerta collegata al contratto", () => {
  stubs.richieste = [{ ...richiesta, offerta: { data:"2026-01-03", riferimento:"R1", prezzi:{scavo:15}, contrattoId:"c2" } }];
  disegna();
  const scheda = within(screen.getByRole("article", {name:"Richiesta per Impresa Alfa"}));
  expect(scheda.getByRole("button",{name:"Apri contratto"})).toBeEnabled();
  expect(scheda.queryByRole("button",{name:"Completa i prezzi"})).toBeNull();
  expect(scheda.queryByRole("button",{name:"Altre azioni per Impresa Alfa"})).toBeNull();
});

it("dal modulo passa all’invio, e più bozze si inviano con un pulsante", async () => {
  stubs.richieste = [{ ...richiesta, id: "altra", ditta: "Ditta Beta" }];
  disegna("nuova-richiesta");
  fireEvent.click(screen.getByRole("button", { name: "Continua all’invio" }));
  expect(await screen.findByRole("region", { name: "Invio simulato" })).toHaveTextContent(/^Impresa Alfa$/);
  fireEvent.click(screen.getByRole("button", { name: "Invia a tutte" }));
  expect(screen.getByRole("region", { name: "Invio simulato" })).toHaveTextContent("Impresa Alfa, Ditta Beta");
});

it("elimina una bozza, annulla una richiesta inviata col motivo e la riapre", async () => {
  stubs.richieste = [richiesta, { ...richiesta, id: "altra", ditta: "Ditta Beta", inviataIl: "2026-01-03T09:00:00Z" }];
  stubs.annullate = [{ ...richiesta, id: "vecchia", ditta: "Ditta Gamma", annullataIl: "2026-01-05T09:00:00Z", motivoAnnullo: "Lavoro rinviato" }];
  disegna();
  const scegli = async (ditta: string, voce: string) => {
    fireEvent.keyDown(screen.getByRole("button", { name: `Altre azioni per ${ditta}` }), { key: "Enter" });
    fireEvent.click(await screen.findByRole("menuitem", { name: voce }));
  };
  await scegli("Impresa Alfa", "Elimina bozza");
  expect(stubs.aggiorna).not.toHaveBeenCalled();
  fireEvent.click(await screen.findByRole("button", { name: "Elimina bozza" }));
  expect(stubs.aggiorna).toHaveBeenLastCalledWith({ tipo: "elimina", id: richiesta.id });
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  await scegli("Ditta Beta", "Annulla richiesta");
  fireEvent.change(await screen.findByLabelText("Motivo (facoltativo)"), { target: { value: "Sbagliata" } });
  fireEvent.click(screen.getByRole("button", { name: "Annulla richiesta" }));
  expect(stubs.aggiorna).toHaveBeenLastCalledWith({ tipo: "annulla", id: "altra", motivo: "Sbagliata" });
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(screen.getByText(/Lavoro rinviato/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Riapri", hidden: true }));
  expect(stubs.aggiorna).toHaveBeenLastCalledWith({ tipo: "riapri", id: "vecchia" });
});

it("su una fase chiusa non propone preventivi, ma lascia fare il contratto", () => {
  disegna("lavorazioni", new Set(["demolizioni"]));
  expect(screen.getByRole("button", { name: "Nuova richiesta" })).toBeDisabled();
  expect(screen.queryByRole("button", { name: "Chiedi preventivo" })).toBeNull();
  expect(screen.getByText("Fase chiusa")).toBeVisible();
  expect(screen.getByRole("button", { name: "Prepara contratto" })).toBeEnabled();
});

const conRisposta: RichiestaDaLavorazioni = { ...richiesta, inviataIl: "2026-01-03T09:00:00Z",
  offerta: { data: "2026-01-05", riferimento: "Risposta online", prezzi: { [richiesta.righe[0].id]: 10 } },
  risposta: { il: "2026-01-05T10:00:00Z", da: "link", prezzi: { [richiesta.righe[0].id]: 10 }, note: { [richiesta.righe[0].id]: "ponteggio escluso" }, escluse: [], messaggio: "Da febbraio", allegato: { percorso: "a/b", nome: "nostra.pdf" } } };

it("mostra cosa ha scritto la ditta e apre il suo allegato", async () => {
  stubs.richieste = [conRisposta];
  disegna();
  expect(await screen.findByText(/Compilata dalla ditta online il 05\/01\/2026/)).toHaveTextContent("con note");
  expect(screen.getByText("«Da febbraio»")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "nostra.pdf" }));
  await waitFor(() => expect(stubs.invoke).toHaveBeenCalledWith("preventivo-ditta", { body: expect.objectContaining({ azione: "scarica", richiesta: richiesta.id }) }));
});

it("una ditta che non partecipa non è più «in attesa», e la voce torna da chiedere", async () => {
  const rifiutata: RichiestaDaLavorazioni = { ...richiesta, inviataIl: "2026-01-03T09:00:00Z", rifiuto: { il: "2026-01-04T10:00:00Z", da: "link", motivo: "Siamo pieni" } };
  stubs.richieste = [rifiutata];
  disegna();
  expect(await screen.findByText("Ha rinunciato il 04/01/2026: Siamo pieni")).toBeVisible();
  expect(screen.queryByText("In attesa di offerta")).toBeNull();
});

it("nei dettagli dell’offerta mostra le versioni precedenti, dalla più recente", () => {
  stubs.richieste = [{ ...richiesta, inviataIl: "2026-01-03", offerta: { data: "2026-01-10", riferimento: "tel.", prezzi: { scavo: 22, trasporto: 50 } },
    revisioni: [
      { offerta: { data: "2026-01-05", riferimento: "mail", prezzi: { scavo: 30 } }, il: "2026-01-08T09:00:00Z" },
      { offerta: { data: "2026-01-08", riferimento: "", prezzi: { scavo: 25, trasporto: 50 } }, il: "2026-01-10T09:00:00Z", chi: "Ada Bianchi" },
    ] }];
  disegna();
  fireEvent.click(screen.getByRole("tab", { name: /Richieste d’offerta/ }));
  expect(screen.queryByText("Versioni precedenti")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Dettagli" }));
  const versioni = within(screen.getByRole("region", { name: "Versioni precedenti" })).getAllByRole("group");
  expect(versioni).toHaveLength(2);
  expect(versioni[0]).toHaveTextContent("Sostituita il 10/01/2026 da Ada Bianchi");
  expect(versioni[0]).toHaveTextContent(/350,00/);
  expect(versioni[1]).toHaveTextContent("1 di 2 voci quotate");
  expect(versioni[1]).toHaveTextContent(/Trasporto—/);
});
