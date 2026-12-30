/**
 * «Importa le fasi» della commessa (14/11/2026): computi e preventivi del gestionale in un
 * elenco solo, con la ricerca; il documento scelto passa dalla stessa schermata di scelta dei
 * file, e l'import manda solo le fasi nuove con le righe per i SAL.
 */
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { voceVuota } from "@/lib/computo/editorNativo";

const m = vi.hoisted(() => ({ rpc: vi.fn(), ok: vi.fn(), err: vi.fn(), warn: vi.fn(), info: vi.fn(), from: vi.fn() }));
vi.mock("sonner", () => ({ toast: { success: m.ok, error: m.err, warning: m.warn, info: m.info } }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: m.rpc, from: m.from } }));
vi.mock("@/lib/computo/cloudComputo", () => ({
  elencaComputiCloud: async () => [{ id: "k1", titolo: "Computo villa Rossi", committente: "Rossi", numeroVoci: 2, updatedAt: "2026-11-10T10:00:00Z", totale: 5000 }],
  leggiComputoCloud: async () => ({ bozza: { titolo: "Computo villa Rossi", voci: [
    { ...voceVuota(), capitolo: "Demolizioni", descrizione: "Demolizione tramezze", unita: "mq", quantita: "120", prezzo: "20" },
    { ...voceVuota(), capitolo: "Murature", descrizione: "Tramezza", unita: "mq", quantita: "80", prezzo: "40" },
  ] } }),
}));

import { DocumentiDelGestionale } from "@/components/computo/DocumentiDelGestionale";
import { avvisaEsitoImport, importaFasiNelDatabase } from "@/components/orders/ImportaFasiDaComputo";
import { useVendutoOltreContratto } from "@/components/orders/VendutoOltreContratto";
import { messaggioErrore } from "@/lib/messaggioErrore";
import { limiteDaErrore } from "@/lib/orders/limiteVenduto";
import { filtraDocumenti, vociDaPreventivo, type DocumentoGestionale } from "@/lib/orders/fasiDaComputo";

function catena(risultato: unknown) {
  const c: Record<string, unknown> = {};
  for (const k of ["select", "eq", "is", "order", "limit", "range"]) c[k] = () => c;
  c.then = (ok: (v: unknown) => unknown) => Promise.resolve(risultato).then(ok);
  return c;
}

beforeEach(() => {
  vi.clearAllMocks();
  m.from.mockImplementation((t: string) => t === "quotes"
    ? catena({ data: [{ id: "q1", quote_number: "P-12", title: "Bagno Bianchi", client_name: "Bianchi", status: "accepted", total: 9000, updated_at: "2026-11-12T10:00:00Z" }], error: null })
    : catena({ data: [
      { name: "Piastrelle", description: null, quantity: 20, unit_of_measure: "mq", unit_price: 50, line_total: 1000, is_optional: false, custom_field_values: null },
      { name: "Box doccia", description: null, quantity: 1, unit_of_measure: "pz", unit_price: null, line_total: 800, is_optional: true, custom_field_values: null },
    ], error: null }));
});
afterEach(cleanup);

function apri(mostraImporti = true) {
  const onScelto = vi.fn();
  render(<QueryClientProvider client={new QueryClient()}>
    <DocumentiDelGestionale companyId="c1" mostraImporti={mostraImporti} onScelto={onScelto} />
  </QueryClientProvider>);
  return onScelto;
}

describe("Computi e preventivi in un elenco solo", () => {
  it("li mostra insieme, il più recente prima, con tipo, cliente e totale", async () => {
    apri();
    const elenco = await screen.findByRole("list", { name: "Computi e preventivi" });
    const righe = await screen.findAllByRole("button", { name: /^Importa da / });
    expect(righe.map((r) => r.getAttribute("aria-label"))).toEqual(["Importa da preventivo Bagno Bianchi", "Importa da computo Computo villa Rossi"]);
    expect(elenco).toHaveTextContent("Accettato");
    expect(elenco).toHaveTextContent(/9\.000,00/);
  });

  it("senza «Venduto e importi» i totali non si vedono", async () => {
    apri(false);
    await screen.findAllByRole("button", { name: /^Importa da / });
    expect(screen.queryByText(/9\.000,00/)).toBeNull();
  });

  it("la ricerca e il filtro per tipo restringono l'elenco", async () => {
    apri();
    await screen.findAllByRole("button", { name: /^Importa da / });
    fireEvent.change(screen.getByLabelText("Cerca un computo o un preventivo"), { target: { value: "rossi" } });
    expect(screen.getAllByRole("button", { name: /^Importa da / })).toHaveLength(1);
    fireEvent.change(screen.getByLabelText("Cerca un computo o un preventivo"), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "Preventivi 1" }));
    expect(screen.getAllByRole("button", { name: /^Importa da / })).toHaveLength(1);
  });

  it("scelto un computo, le sue voci vanno alla schermata di scelta", async () => {
    const onScelto = apri();
    fireEvent.click(await screen.findByRole("button", { name: "Importa da computo Computo villa Rossi" }));
    await waitFor(() => expect(onScelto).toHaveBeenCalled());
    const [voci, fonte] = onScelto.mock.calls[0];
    expect(fonte).toEqual({ nome: "Computo villa Rossi", tipo: "computo", id: "k1" });
    expect(voci.map((v: { descrizione: string }) => v.descrizione)).toEqual(["Demolizione tramezze", "Tramezza"]);
  });

  it("scelto un preventivo, le righe opzionali restano fuori", async () => {
    const onScelto = apri();
    fireEvent.click(await screen.findByRole("button", { name: "Importa da preventivo Bagno Bianchi" }));
    await waitFor(() => expect(onScelto).toHaveBeenCalled());
    const [voci, fonte] = onScelto.mock.calls[0];
    expect(fonte).toEqual({ nome: "Preventivo P-12", tipo: "preventivo", id: "q1" });
    expect(voci).toHaveLength(1);
    expect(voci[0]).toMatchObject({ capitolo: "Bagno Bianchi", descrizione: "Piastrelle", unita: "mq", quantita: "20", prezzo: "50" });
  });
});

describe("Voci di un preventivo", () => {
  it("senza prezzo unitario lo ricava dal totale; il capitolo del computo d'origine resta", () => {
    const [v] = vociDaPreventivo([{ name: "Massetto", description: "spessore 5 cm", quantity: 4, unit_of_measure: "mq", line_total: 90, unit_price: null, custom_field_values: { computo: { capitolo: "Sottofondi" } } }], "P");
    expect(v).toMatchObject({ capitolo: "Sottofondi", descrizione: "Massetto\nspessore 5 cm", quantita: "4", prezzo: "22,5" });
  });

  it("la ricerca vuole tutte le parole", () => {
    const d = (titolo: string, cliente: string): DocumentoGestionale => ({ id: titolo, tipo: "computo", titolo, cliente, numero: null, stato: null, voci: null, totale: null, aggiornato: null });
    expect(filtraDocumenti([d("Bagno", "Rossi"), d("Cucina", "Rossi")], "rossi bagno", "tutti").map((x) => x.titolo)).toEqual(["Bagno"]);
  });
});

describe("Scrittura nel database", () => {
  const tr = (testo: string, v: Record<string, string | number> = {}) => testo.replace(/\{(\w+)\}/g, (_, k) => String(v[k]));
  const fasi = (importo: number) => [{ nome: "Fase", voci: [{ descrizione: "Lavoro", unita: "pz", quantita: 1, importo }] }];
  const oltre = { code: "EC001", message: "Il venduto delle fasi (161.563,93 €) supera contratto e varianti approvate (20.396,00 €) di 141.167,93 €.", details: '{"limite": 20396.00, "venduto": 161563.93, "eccedenza": 141167.93}' };

  it("il limite lo decide il database: una chiamata sola, e il suo rifiuto arriva com'è", async () => {
    m.rpc.mockResolvedValueOnce({ data: null, error: oltre });
    await expect(importaFasiNelDatabase("o", fasi(161563.93), "computo", null, tr)).rejects.toEqual(oltre);
    expect(m.rpc).toHaveBeenCalledTimes(1);
    expect(m.rpc.mock.calls[0][0]).toBe("commessa_importa_fasi");
    // Il messaggio leggibile non si porta dietro il JSON coi numeri.
    expect(messaggioErrore(oltre)).toBe(oltre.message);
    expect(limiteDaErrore(oltre)).toEqual({ limite: 20396, venduto: 161563.93, eccedenza: 141167.93 });
  });
  it("col database di prima dice che non è ancora attivo", async () => {
    m.rpc.mockResolvedValue({ data: null, error: { code: "PGRST202", message: "not found" } });
    await expect(importaFasiNelDatabase("o1", fasi(1), "computo", null, tr)).rejects.toThrow(/non è ancora attivo/);
  });
  it("chi non vede gli importi riceve un avviso, non un «fatto»", () => {
    avvisaEsitoImport({ aggiunte: 1, saltate: 0, voci: 2, con_importi: false, importi_omessi: true }, tr);
    expect(m.ok).not.toHaveBeenCalled();
    expect(m.warn).toHaveBeenCalledWith("Importate solo le quantità, senza importi", expect.objectContaining({ description: expect.stringContaining("Venduto e importi") }));
  });
  it("stesso computo di nuovo: dice che non c'è niente di nuovo; se ne entra una parte dice quante c'erano", () => {
    avvisaEsitoImport({ aggiunte: 0, saltate: 1, voci: 0, con_importi: true, righe_presenti: 4 }, tr);
    expect(m.info).toHaveBeenCalledWith("Niente di nuovo da importare", expect.anything());
    avvisaEsitoImport({ aggiunte: 1, saltate: 0, voci: 1, con_importi: true, righe_presenti: 3 }, tr);
    expect(m.ok).toHaveBeenCalledWith("Fasi aggiunte: 1 · righe: 1 · righe già presenti: 3");
  });
});

describe("Venduto a mano oltre il contratto", () => {
  const oltre = { code: "EC001", message: "x", details: '{"limite": 100, "venduto": 150, "eccedenza": 50}' };
  function Prova({ scrivi, esito }: { scrivi: () => Promise<unknown>; esito: (v: boolean) => void }) {
    const v = useVendutoOltreContratto({ orderId: "o", companyId: "c", scrivi, nomeFase: () => "Murature" });
    return <><button onClick={() => void v.salva("f1", 150).then(esito)}>Salva</button>{v.finestra}</>;
  }
  const monta = (scrivi: () => Promise<unknown>) => {
    const esito = vi.fn();
    render(<QueryClientProvider client={new QueryClient()}><Prova scrivi={scrivi} esito={esito} /></QueryClientProvider>);
    fireEvent.click(screen.getByText("Salva"));
    return esito;
  };

  it("entro il limite salva senza chiedere niente", async () => {
    const esito = monta(async () => undefined);
    await waitFor(() => expect(esito).toHaveBeenCalledWith(true));
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });
  it("oltre il limite mostra le cifre e vuole un motivo prima di scrivere", async () => {
    const esito = monta(() => Promise.reject(oltre));
    const finestra = await screen.findByRole("alertdialog");
    expect(finestra).toHaveTextContent(/50,00/);
    const conferma = screen.getByRole("button", { name: "Conferma e salva" });
    expect(conferma).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Motivo del superamento"), { target: { value: " Ordinati a voce " } });
    m.rpc.mockResolvedValueOnce({ data: { eccedenza: 50 }, error: null });
    fireEvent.click(conferma);
    await waitFor(() => expect(esito).toHaveBeenCalledWith(true));
    expect(m.rpc).toHaveBeenCalledWith("fase_venduto_oltre_contratto", { p_fase_id: "f1", p_importo: 150, p_motivo: "Ordinati a voce" });
  });
  it("annullata, non scrive; se il database rifiuta, il motivo resta e l'errore si legge", async () => {
    const esito = monta(() => Promise.reject(oltre));
    fireEvent.change(await screen.findByLabelText("Motivo del superamento"), { target: { value: "Prova" } });
    m.rpc.mockResolvedValueOnce({ data: null, error: { code: "42501", message: "Il venduto oltre contratto lo conferma solo chi ha i permessi." } });
    fireEvent.click(screen.getByRole("button", { name: "Conferma e salva" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("lo conferma solo chi ha i permessi");
    expect(screen.getByLabelText("Motivo del superamento")).toHaveValue("Prova");
    fireEvent.click(screen.getByRole("button", { name: "Annulla" }));
    await waitFor(() => expect(esito).toHaveBeenCalledWith(false));
  });
  it("un altro errore non apre la finestra", async () => {
    const esito = monta(() => Promise.reject({ code: "42501", message: "no" }));
    await waitFor(() => expect(esito).toHaveBeenCalledWith(false));
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });
});

describe("Dove si trova", () => {
  it("«Importa» accanto ad «Aggiungi fasi» apre la finestra di «Importa voci» con i documenti del gestionale", async () => {
    const { readFileSync } = await import("node:fs");
    const f = readFileSync("src/components/orders/OrderWorkPhases.tsx", "utf8");
    // Le scritte possono essere tradotte: "X" oppure tr("X") / t("X").
    expect(f).toMatch(/\{paginaLavorazioni \? (?:"Importa fasi"|tr?\("Importa fasi"\)) : (?:"Importa"|tr?\("Importa"\))\}/);
    expect(f).toContain("onClick={() => setImportaAperto(true)}");
    expect(f).toContain("<ImportaVociDialog");
    expect(f).toMatch(/titolo=(?:"Importa le fasi"|\{tr?\("Importa le fasi"\)\})/);
    expect(f).toContain("onScelto={carica}");
    expect(f).toContain('fonte?.tipo === "preventivo"');
  });
});

it("trova un preventivo oltre il limite storico e riparte dalla prima pagina dopo un filtro",async()=>{
  const righe=Array.from({length:425},(_,i)=>({id:String(i),title:"Lotto "+i,updated_at:i===424?"2022-01-02":"2026-12-01",quote_number:"P-"+i}));
  m.from.mockImplementation(()=>{
    const c=catena({data:[]});
    c.range=(da:number,a:number)=>Promise.resolve({data:righe.slice(da,a+1),error:null});
    return c;
  });
  apri();
  fireEvent.click(await screen.findByRole("button",{name:"Successiva"}));
  expect(screen.getByText("2 / 22")).toBeVisible();
  fireEvent.change(screen.getByLabelText("Anno di aggiornamento"),{target:{value:"2022"}});
  expect(screen.getByText("Lotto 424")).toBeVisible();
  fireEvent.click(screen.getByText("Azzera filtri"));
  expect(screen.getByText("1 / 22")).toBeVisible();
  fireEvent.change(screen.getByLabelText("Cerca un computo o un preventivo"),{target:{value:"P-424"}});
  expect(screen.getByText("Lotto 424")).toBeVisible();
});

it.each([false, true])("legge tutte le righe senza importare documenti parziali (errore seconda pagina %s)", async errore => {
  const origine = m.from.getMockImplementation()!;
  const righe = Array.from({length: 1001}, (_, i) => ({
    name: "Riga " + i, quantity: 1, unit_price: 10, line_total: 10, unit_of_measure: "mq",
  }));
  m.from.mockImplementation((t: string) => {
    if (t !== "quote_items") return origine(t);
    const c = catena({data: []});
    c.range = (da: number, a: number) => Promise.resolve(errore && da === 200
      ? {data: null, error: new Error("Rete assente")}
      : {data: righe.slice(da, a + 1), error: null});
    return c;
  });
  const scelto = apri();
  fireEvent.click(await screen.findByRole("button", {name: "Importa da preventivo Bagno Bianchi"}));
  if (errore) {
    await waitFor(() => expect(m.err).toHaveBeenCalled());
    expect(scelto).not.toHaveBeenCalled();
  } else {
    await waitFor(() => expect(scelto).toHaveBeenCalledTimes(1));
    expect(scelto.mock.calls[0][0]).toHaveLength(1001);
    expect(scelto.mock.calls[0][0][1000].descrizione).toBe("Riga 1000");
  }
});
