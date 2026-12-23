import { it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { PrimaNotaMese } from "@/components/personale/PrimaNotaMese";
import { readFileSync } from "node:fs";
import { leggiPrimaNota } from "@/lib/paghe/primaNotaConsulente";
import { modelloPrimaNota, type NotaPaghe } from "@/lib/paghe/modelloPrimaNota";
const chiamate: string[] = [];
let conBozza = false;
let solaLettura = true;
let gruppo = false;
let f24Elenco: unknown[] = [];
let confrontoF24: Record<string, unknown> = {};
const creaGruppo = vi.fn();
const creaConto = vi.fn();
const prova = vi.fn();
const anteprima = vi.fn();
const mastri = [
  {
    id: "c",
    codice: "30",
    descrizione: "Costi personale",
    sezione_cee: "CE",
    natura: "costo",
    attivo: true,
    movimentabile: false,
  },
  {
    id: "p",
    codice: "13",
    descrizione: "Debiti personale",
    natura: "passivo",
    attivo: true,
    movimentabile: false,
  },
];
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: (nome: string, args: { p_azione: string }) => {
      chiamate.push(args.p_azione || nome);
      if (nome === "paghe_crea_conti_standard") {
        creaGruppo(args);
        return { data: { "30.14": "conto-edile" } };
      }
      if (nome === "contabilita_crea_conto") {
        creaConto(args);
        return { data: "conto-test" };
      }
      if (nome === "paghe_mese" && args.p_azione === "prova") {
        prova(args);
        return {
          data: {
            ok: true,
            giaRegistrata: false,
            documentazioneSimulata: true,
            righe: [
              { conto: "30.14", descrizione: "Contributi Cassa Edile", voce: "Salari e stipendi", dare: 60000, avere: 0 },
              { conto: "13.01", descrizione: "Debiti verso dipendenti", voce: "Debiti verso dipendenti", dare: 0, avere: 60000 },
            ],
            storno: null as unknown,
            saldi: [{ conto: "30.14", descrizione: "Contributi Cassa Edile", prima: 0, dopo: 60000 }],
            contiSimulati: [{ catalogo: "30.14", conto: "30.14", descrizione: "Contributi Cassa Edile" }],
          },
        };
      }
      if (nome === "paghe_mese" && args.p_azione === "anteprima") {
        anteprima(args);
        return {
          data: {
            voci: [
              {
                key: gruppo ? "edile" : "salari",
                nome: "Salari e stipendi",
                cent: 6000000,
                natura: "costo",
              },
              {
                key: "debiti",
                nome: "Debiti verso dipendenti",
                cent: -6000000,
                natura: "passivo",
              },
            ],
            scarto: 0,
            blocchi: [] as string[],
            coerente: true,
            ...confrontoF24,
          },
        };
      }
      if (nome === "paghe_mese")
        return {
          data: {
            // L'F24 della bozza non c'è più: ne è stato caricato uno corretto.
            bozza: conBozza ? { hash: "abc", nota: { netto: 6000000 }, f24: "f24-sostituito" } : null,
            fonte: "cedolini",
            solaLettura,
            versione: {},
            f24: f24Elenco,
            storico: [] as unknown[],
            accessi: [] as unknown[],
            mappa: {},
            invertite: [] as unknown[],
            netti: 6000000,
            diagnosi: {
              totale: 50,
              aperte: 50,
              mancanti: 1,
              difformi: 1,
              pagato: 500,
            },
          },
        };
      return {
        abortSignal: () => ({
          data: { occupati: [] as string[], gestiti: [] as string[] },
        }),
      };
    },
    from: (table: string) => {
      chiamate.push(table);
      const data = Array.from({ length: 50 }, (_, i) => ({
        id: String(i),
        employee_id: String(i),
        first_name: "Persona",
        last_name: "Nome" + i,
        netto: 1200,
        ore_lavorate: 160,
        scadenza_id: i ? String(i) : null,
        amount: 1200,
        paid_amount: i === 1 ? 500 : 0,
        due_date: "2026-10-12",
        status: "aperta",
        stato: "emesso",
      }));
      const result = {
        data:
          table === "contabilita_conti"
            ? mastri
            : ["employees", "hr_cedolini", "scadenze"].includes(table)
              ? data
              : [],
        error: null as Error | null,
      };
      const q: Record<string, unknown> = {
        select: () => q,
        eq: () => q,
        order: () => q,
        or: () => q,
        is: () => q,
        lt: () => q,
        gte: () => q,
        lte: () => q,
        limit: () => q,
        range: () => q,
        in: () => q,
        abortSignal: () => q,
        single: () =>
          Promise.resolve({
            data: table === "companies" ? { fiscal_code: "00000000000" } : null,
            error: null,
          }),
        overrideTypes: () => result,
        then: (resolve: (r: typeof result) => void) => resolve(result),
      };
      return q;
    },
  },
}));
vi.mock("@/lib/campo/colonneRapportino", () => ({
  leggiCostiRapportini: async () => [] as unknown[],
}));
afterEach(() => {
  cleanup();
  chiamate.length = 0;
  gruppo = false;
  f24Elenco = [];
  confrontoF24 = {};
  creaGruppo.mockClear();
  prova.mockClear();
  anteprima.mockClear();
  conBozza = false;
  solaLettura = true;
});
function apri() {
  render(
    <MemoryRouter>
      <QueryClientProvider client={new QueryClient()}>
        <PrimaNotaMese company="azienda" anno={2026} mese={9} />
      </QueryClientProvider>
    </MemoryRouter>,
  );
}
async function apriPasso(nome: RegExp) {
  fireEvent.click(await screen.findByRole("button", { name: nome }));
}
async function apriFunzione(value: string) {
  fireEvent.change(await screen.findByLabelText("Altre funzioni"), {
    target: { value },
  });
}
it("dal PDF alle scadenze, senza leggere i cantieri", async () => {
  apri();
  await apriFunzione("Scadenze e banca");
  fireEvent.click(await screen.findByText(/Parziali · 1/));
  expect(screen.getByText("Persona Nome1")).toBeTruthy();
  expect(screen.queryByText("Persona Nome2")).toBeNull();
  fireEvent.click(screen.getByText(/Scadenza da verificare · 1/));
  expect(screen.getByText("Persona Nome0")).toBeTruthy();
  expect(chiamate).not.toContain("campo_rapportini");
  expect(chiamate).not.toContain("conferma");
});
it("dal PDF alle ore senza interrogare la banca", async () => {
  apri();
  await apriFunzione("Commesse");
  expect(await screen.findByText(/50 persone/)).toBeTruthy();
  expect(chiamate).not.toContain("bank_transactions");
  expect(chiamate).not.toContain("paghe_riscontri");
});
vi.mock("@/lib/paghe/apriDocumentoPaghe", () => ({
  apriDocumentoPaghe: vi.fn(),
}));

it("guida alle distinte e allo storico senza salvare in assistenza", async () => {
  apri();
  await apriFunzione("Riepilogo");
  fireEvent.click(
    await screen.findByText(/Verifica i pagamenti e le distinte/),
  );
  fireEvent.click(await screen.findByText("Verifica bonifico cumulativo"));
  expect(screen.getByText("Modello CSV di esempio")).toBeTruthy();
  await apriFunzione("Storico");
  expect(await screen.findByText("4/2026")).toBeTruthy();
  expect(chiamate).not.toContain("paghe_collega_distinta");
});

it("il PDF del consulente è raggiungibile senza applicare una fonte o registrare", async () => {
  apri();
  expect(
    await screen.findByText("Carica la prima nota del consulente"),
  ).toBeTruthy();
  expect(screen.getByText("Scarica il modello Excel")).toBeTruthy();
  expect(
    screen.queryByRole("navigation", { name: "Dettagli paghe" }),
  ).toBeNull();
  expect(screen.queryByLabelText("Versamento F24")).toBeNull();
  expect(chiamate).not.toContain("contabilita_conti");
  await apriFunzione("Scrittura");
  fireEvent.click(await screen.findByText("Torna al PDF"));
  expect(
    await screen.findByLabelText(
      "Prima nota del consulente: PDF STPRIM o modello Excel/CSV",
    ),
  ).toBeTruthy();
  expect(screen.getByText(/Assistenza in sola lettura/)).toBeTruthy();
  expect(screen.queryByText("Salva bozza")).toBeNull();
  expect(chiamate).not.toContain("conferma");
  expect(chiamate).not.toContain("fonte");
});

it("apre una bozza direttamente sulle voci Dare e Avere, senza confermare", async () => {
  conBozza = true;
  apri();
  expect(await screen.findByText("Salari e stipendi")).toBeTruthy();
  expect(screen.getByText("Debiti verso dipendenti")).toBeTruthy();
  expect(screen.getByText("Dare")).toBeTruthy();
  expect(screen.getByText("Avere")).toBeTruthy();
  expect(screen.queryByText("Vai alla conferma")).toBeNull();
  expect(screen.queryByLabelText(/Crea conto per/)).toBeNull();
  expect(chiamate).toContain("anteprima");
  expect(chiamate).not.toContain("conferma");
});

it("con IVA e paghe in due F24 sceglie quello delle paghe, e mostra a parte gli altri tributi", async () => {
  conBozza = true;
  f24Elenco = [
    { id: "iva", saldo: 900, ok: true, personale: false },
    { id: "paghe", saldo: 5000, ok: true, personale: true },
  ];
  confrontoF24 = {
    attesi: { "1001": 100000, DM10: 400000 },
    tributi: { "1001": 90000, DM10: 400000 },
    diverse: ["1001"],
    altri: [
      { sezione: "erario", codice: "6009", causale: null, mese: null, anno: 2026, cent: 120000 },
      { sezione: "inps", codice: "5100", causale: "CF", mese: 9, anno: 2026, cent: 105025 },
      { sezione: "erario", codice: "6099", causale: null, mese: null, anno: 2025, cent: -5000 },
    ],
  };
  apri();
  const riquadro = (await screen.findByText("Altri tributi di questo F24")).closest("div")!;
  expect([...riquadro.querySelectorAll("li")].map((x) => x.textContent!.replace(/\s/g, " "))).toEqual([
    expect.stringContaining("6009 · IVA mensile · 2026"),
    expect.stringContaining("INPS CF · 09/2026"),
    expect.stringContaining("6099 · credito compensato · 2025"),
  ]);
  expect(riquadro.textContent).toContain("si registrano quando paghi");
  expect(screen.getByText("1001", { selector: "td" }).closest("tr")!.className).toContain("amber");
  expect(screen.getByText("DM10", { selector: "td" }).closest("tr")!.className).not.toContain("amber");
  expect(anteprima.mock.calls.at(-1)![0].p_input.f24).toBe("paghe");
});

it("due F24 delle paghe nello stesso mese: non sceglie al posto tuo", async () => {
  conBozza = true;
  f24Elenco = [{ id: "a", saldo: 5000, ok: true, personale: true }, { id: "b", saldo: 5200, ok: true, personale: true }];
  apri();
  await vi.waitFor(() => expect(anteprima).toHaveBeenCalled());
  expect(anteprima.mock.calls.at(-1)![0].p_input.f24).toBeNull();
});

it("consente di preparare i conti anche con fonte cedolini, senza registrare la bozza", async () => {
  conBozza = true;
  solaLettura = false;
  apri();
  await apriPasso(/Associa i conti/);
  fireEvent.click(
    await screen.findByLabelText("Crea conto per Salari e stipendi"),
  );
  expect(await screen.findByRole("dialog")).toBeTruthy();
  expect(screen.getByText("Salari e stipendi · costo")).toBeTruthy();
  expect(chiamate).not.toContain("contabilita_crea_conto");
  const mastro = await screen.findByText(
    "Costi personale",
    {},
    { timeout: 10000 },
  );
  expect(screen.queryByText("Debiti personale")).toBeNull();
  fireEvent.click(mastro);
  const codice = screen.getByDisplayValue(/^30.+/);
  fireEvent.change(codice, { target: { value: "13" } });
  const crea = screen.getByText("Crea e usa");
  expect(crea.closest("button")?.disabled).toBe(true);
  fireEvent.change(codice, { target: { value: "30.13" } });
  fireEvent.click(crea);
  await vi.waitFor(() => expect(creaConto).toHaveBeenCalled());
  expect(creaConto).toHaveBeenCalledWith(
    expect.objectContaining({
      p_company: "azienda",
      p_codice: "30.13",
      p_natura: "costo",
      p_mastro: "c",
    }),
  );
  expect(chiamate).not.toContain("conferma");
});

it("il gruppo richiede conferma esplicita e non registra il mese", async () => {
  gruppo = true;
  conBozza = true;
  solaLettura = false;
  apri();
  await apriPasso(/Associa i conti/);
  fireEvent.click(await screen.findByText("Crea conti mancanti (1)"));
  const scelta = await screen.findByRole("checkbox", { name: /30.14/ });
  fireEvent.click(scelta);
  expect(
    screen.getByText("Crea e assegna (0)").closest("button")?.disabled,
  ).toBe(true);
  expect(creaGruppo).not.toHaveBeenCalled();
  fireEvent.click(scelta);
  fireEvent.click(screen.getByText("Crea e assegna (1)"));
  await vi.waitFor(() =>
    expect(creaGruppo).toHaveBeenCalledWith({
      p_company: "azienda",
      p_codici: ["30.14"],
    }),
  );
  expect(chiamate).not.toContain("conferma");
});
it("in assistenza si possono vedere le proposte ma non creare il gruppo", async () => {
  gruppo = true;
  conBozza = true;
  apri();
  await apriPasso(/Associa i conti/);
  fireEvent.click(await screen.findByText("Anteprima conti (1)"));
  expect(await screen.findByText(/Solo anteprima/)).toBeTruthy();
  expect(screen.queryByText(/Crea e assegna/)).toBeNull();
  expect(creaGruppo).not.toHaveBeenCalled();
});

it("in assistenza l'anteprima è calcolata nel browser, dichiarata, senza chiamare la prova", async () => {
  gruppo = true;
  conBozza = true;
  apri();
  await apriPasso(/Anteprima dei mastrini/);
  expect(screen.getByText("SIMULAZIONE — nulla è registrato")).toBeTruthy();
  expect(screen.getByText(/in sola lettura il server non esegue la prova/)).toBeTruthy();
  expect(
    screen.getByText(/30.14 · Contributi Cassa Edile \(simulato\)/),
  ).toBeTruthy();
  expect(prova).not.toHaveBeenCalled();
  expect(creaGruppo).not.toHaveBeenCalled();
  expect(chiamate).not.toContain("conferma");
});

it("per l'amministratore l'anteprima la fa il server, con i conti da creare simulati", async () => {
  gruppo = true;
  conBozza = true;
  solaLettura = false;
  apri();
  await apriPasso(/Anteprima dei mastrini/);
  expect(await screen.findByText("Nuova scrittura · 2 righe")).toBeTruthy();
  expect(screen.getByText("SIMULAZIONE — nulla è registrato")).toBeTruthy();
  expect(screen.getByText(/Conti che verrebbero creati: 30.14/)).toBeTruthy();
  expect(prova).toHaveBeenCalledWith(
    expect.objectContaining({
      p_azione: "prova",
      p_input: expect.objectContaining({
        mappa: expect.objectContaining({ edile: "simulazione:30.14" }),
      }),
    }),
  );
  expect(creaGruppo).not.toHaveBeenCalled();
  expect(chiamate).not.toContain("conferma");
});

async function caricaModello(modifica?: (n: NotaPaghe) => void) {
  const pagine = JSON.parse(
    readFileSync("src/test/fixtures/paghe/stprim-settembre-anonimo.json", "utf8"),
  ) as string[][];
  const nota: NotaPaghe = leggiPrimaNota(pagine, "00000000000", 2026, 9);
  modifica?.(nota);
  const buffer = (await modelloPrimaNota("00000000000", 2026, 9, nota)) as ArrayBuffer;
  const file = new File([buffer], "modello.xlsx");
  fireEvent.change(
    await screen.findByLabelText(
      "Prima nota del consulente: PDF STPRIM o modello Excel/CSV",
    ),
    { target: { files: [file] } },
  );
}

it("con un altro programma paghe la prima nota arriva dal modello Excel", async () => {
  apri();
  await caricaModello();
  expect(await screen.findByText("Dal modello Excel del consulente")).toBeTruthy();
  const nota = anteprima.mock.calls.at(-1)?.[0].p_input.nota;
  expect(nota.formato).toBe("modello");
  expect(nota.attesi.DM10).toBe(437100);
  expect(screen.queryByText("Mostra il PDF a fianco")).toBeNull();
  expect(screen.queryByLabelText("Righe del modello da controllare")).toBeNull();
  expect(chiamate).not.toContain("conferma");
});

it("un modello che non quadra dice quale riga correggere", async () => {
  apri();
  await caricaModello((n) => {
    n.attesi.DM10 += 100;
  });
  const riquadro = await screen.findByLabelText("Righe del modello da controllare");
  expect(riquadro.textContent).toMatch(/DM10 = contributi azienda/);
  expect(riquadro.textContent).toMatch(/Dare = Avere/);
});
