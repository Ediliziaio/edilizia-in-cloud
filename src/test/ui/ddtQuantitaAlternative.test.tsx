import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { DDTRigaNuova } from "@/hooks/useDDTRicezione";
import type { TestataBolla } from "@/lib/ddt/righeBolla";
import { RevisioneLetturaBolla } from "@/components/ddt/RevisioneLetturaBolla";
import { normalizeDdtPayload } from "../../../supabase/functions/_shared/estrazioneDdt";

vi.mock("@/lib/campo/lingua/LinguaCampo", () => ({
  useT: () => (s: string, valori?: Record<string, string | number>) => s.replace(/\{(\w+)\}/g, (match, nome: string) => String(valori?.[nome] ?? match)),
  intlCampo: () => "it-IT",
}));

afterEach(cleanup);
const testata: TestataBolla = { numero: "TEST-01", data: "2026-11-30", supplierId: null, orderId: null, destinazione: "magazzino" };
type OriginaleRiga = Record<string, unknown> & { quantita_alternative: Array<{ quantita: number | null; unita_misura: string | null; testo: string | null } | null> };
const prima = (): OriginaleRiga => ({ _indice_ocr: 0, codice_articolo: "A", descrizione: "Blocchi", quantita: 38, unita_misura: "pal", quantita_alternative: [{ quantita: 2280, unita_misura: "pz", testo: "2.280 PZ" }] });
const seconda = (): OriginaleRiga => ({ _indice_ocr: 1, codice_articolo: "B", descrizione: "Pannelli", quantita: 3, unita_misura: "conf", quantita_alternative: [{ quantita: 7.5, unita_misura: "mq", testo: "7,50 MQ" }] });
function editor(originale: Record<string, unknown>, posizione = 1): DDTRigaNuova {
  return { posizione, codice_articolo: String(originale.codice_articolo), descrizione: String(originale.descrizione), quantita: Number(originale.quantita),
    unita_misura: String(originale.unita_misura), prezzo_unitario: null, importo: null, iva_percentuale: null,
    ai_originale: originale, origine: "ai", testo_grezzo: null, note: null, order_item_id: null };
}
function monta(lettura: unknown, righe: DDTRigaNuova[], disabled = false) {
  const callbacks = { onFonte: vi.fn(), onTestataChange: vi.fn(), onRigheChange: vi.fn() };
  return { ...render(<RevisioneLetturaBolla lettura={lettura} righe={righe} testata={testata} disabled={disabled} {...callbacks} />), ...callbacks };
}

describe("Quantità alternative della bolla: informazioni, non conversioni", () => {
  it("mostra la lettura esplicitamente incompleta anche senza elenco problemi; i legacy senza revisione restano neutri", () => {
    const r = monta({ revisione: { completa: false, problemi: [], proposte: [] } }, []);
    expect(screen.getByText("Lettura incompleta: confronta pagine e dati con l'originale prima di confermare.")).toBeInTheDocument();
    expect(r.onRigheChange).not.toHaveBeenCalled(); expect(r.onTestataChange).not.toHaveBeenCalled();
    cleanup();
    expect(monta({}, []).container).toBeEmptyDOMElement();
  });

  it("la proposta nomina la riga attuale dopo un riordino, mantenendo la fonte originale", () => {
    const a: OriginaleRiga = {...prima(), quantita_alternative: [] as NonNullable<OriginaleRiga["quantita_alternative"]>}, b: OriginaleRiga = {...seconda(), quantita_alternative: [] as NonNullable<OriginaleRiga["quantita_alternative"]>};
    const fonte = { campo: "righe_merce.0.quantita", pagina: 2, testo: "Quantità 39" };
    const raw = { righe_merce: [a, b], revisione: { completa: true, proposte: [{ campo: fonte.campo, prima: 38, dopo: 39, fonte }] } };
    const r = monta(raw, [editor(b, 1), editor(a, 2)]);
    expect(screen.getByText("Riga 2 · Quantità")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", {name: "Vedi fonte"}));
    expect(r.onFonte).toHaveBeenCalledExactlyOnceWith(fonte);
    fireEvent.click(screen.getByRole("button", {name: "Applica proposta"}));
    expect(r.onRigheChange.mock.calls[0][0].map((riga: DDTRigaNuova) => riga.quantita)).toEqual([3, 39]);
  });

  it("una proposta di una riga eliminata resta indicata come originale e non viene applicata a un'altra riga", () => {
    const a: OriginaleRiga = {...prima(), quantita_alternative: [] as NonNullable<OriginaleRiga["quantita_alternative"]>}, b: OriginaleRiga = {...seconda(), quantita_alternative: [] as NonNullable<OriginaleRiga["quantita_alternative"]>};
    const fonte = { campo: "righe_merce.0.quantita", pagina: 2, testo: "Quantità 39" };
    const r = monta({ righe_merce: [a, b], revisione: { completa: true, proposte: [{ campo: fonte.campo, prima: 38, dopo: 39, fonte }] } }, [editor(b)]);
    expect(screen.getByText("Riga originale 1 · Quantità")).toBeInTheDocument();
    expect(screen.getByRole("button", {name: "Applica proposta"})).toBeDisabled();
    expect(r.onRigheChange).not.toHaveBeenCalled();
  });

  it("mostra le quantità aggiuntive anche senza problemi e non modifica la quantità primaria", () => {
    const originale = prima(), righe = [editor(originale)], primaDelRender = JSON.stringify(righe);
    const r = monta({ righe_merce: [originale], revisione: { completa: true, problemi: [] } }, righe);
    expect(screen.getByText("Riga 1 · Quantità riportate anche in pz")).toBeInTheDocument();
    expect(screen.getByText(/^(?:2\.280|2280) pz$/)).toBeInTheDocument();
    expect(screen.getByText("2.280 PZ")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Applica proposta" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Vedi fonte" })).not.toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(r.onRigheChange).not.toHaveBeenCalled(); expect(r.onTestataChange).not.toHaveBeenCalled();
    expect(JSON.stringify(righe)).toBe(primaDelRender); expect(righe[0].quantita).toBe(38);
  });

  it("mostra la fonte soltanto quando è riferita all’alternativa, anche in sola lettura", () => {
    const originale = prima();
    const fonte = { campo: "righe_merce.0.quantita_alternative.0.quantita", pagina: 2, testo: "2.280 PZ" };
    const r = monta({ righe_merce: [originale], evidenze: [fonte] }, [editor(originale)], true);
    fireEvent.click(screen.getByRole("button", { name: "Vedi fonte" }));
    expect(r.onFonte).toHaveBeenCalledExactlyOnceWith(fonte);
    expect(r.onRigheChange).not.toHaveBeenCalled(); expect(r.onTestataChange).not.toHaveBeenCalled();
  });

  it("non ricicla come fonte dell’alternativa la citazione della quantità primaria", () => {
    const originale = prima();
    monta({ righe_merce: [originale], evidenze: [{ campo: "righe_merce.0.quantita", pagina: 1, testo: "38 PAL" }] }, [editor(originale)]);
    expect(screen.getByText(/^(?:2\.280|2280) pz$/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Vedi fonte" })).not.toBeInTheDocument();
  });

  it("mantiene la fonte della riga originale quando le righe sono riordinate e rinumerate", () => {
    const a = prima(), b = seconda();
    const fonte = { campo: "righe_merce.1.quantita_alternative.0", pagina: 3, testo: "7,50 MQ" };
    const r = monta({ righe_merce: [a, b], evidenze: [fonte] }, [editor(b, 1), editor(a, 2)]);
    const primaRiga = screen.getByRole("group", { name: "Quantità alternative riga 1" });
    expect(within(primaRiga).getByText("7,5 mq")).toBeInTheDocument();
    fireEvent.click(within(primaRiga).getByRole("button", { name: "Vedi fonte" }));
    expect(r.onFonte).toHaveBeenCalledExactlyOnceWith(fonte);
    expect(within(screen.getByRole("group", { name: "Quantità alternative riga 2" })).getByText(/^(?:2\.280|2280) pz$/)).toBeInTheDocument();
  });

  it("non ripropone quantità di una riga rimossa né le assegna a una riga nuova nella stessa posizione", () => {
    const a = prima(), b: OriginaleRiga = { ...seconda(), quantita_alternative: [] as NonNullable<OriginaleRiga["quantita_alternative"]> };
    const manuale: DDTRigaNuova = { ...editor(a), ai_originale: null, origine: "manuale" };
    const { container } = monta({ righe_merce: [a, b] }, [editor(b, 1), manuale]);
    expect(container).toBeEmptyDOMElement();
  });

  it("usa il contratto originale se la riga dell’editor conserva solo l’indice OCR, senza dedurre dalla posizione", () => {
    const a = prima(), b = seconda();
    const riga = { ...editor(b, 1), quantita: 99, ai_originale: { _indice_ocr: 1 } };
    const r = monta({ righe_merce: [a, b] }, [riga]);
    expect(screen.getByText("7,5 mq")).toBeInTheDocument();
    expect(screen.queryByText(/^(?:2\.280|2280) pz$/)).not.toBeInTheDocument();
    expect(riga.quantita).toBe(99); expect(r.onRigheChange).not.toHaveBeenCalled();
  });

  it("non collega l’alternativa di una riga diversa se il contratto grezzo è stato riordinato", () => {
    const a = prima(), b = seconda();
    monta({ righe_merce: [b, a] }, [{ ...editor(a), ai_originale: { _indice_ocr: 0 } }]);
    expect(screen.getByText(/^(?:2\.280|2280) pz$/)).toBeInTheDocument();
    expect(screen.queryByText("7,5 mq")).not.toBeInTheDocument();
  });

  it("ignora alternative malformate e conserva l’indice della fonte dopo quelle scartate", () => {
    const a: OriginaleRiga = { ...prima(), quantita_alternative: [null, { quantita: 2280, unita_misura: "pz", testo: null }] };
    const fonte = { campo: "righe_merce.0.quantita_alternative.1.testo", pagina: 1, testo: "2.280 PZ" };
    const r = monta({ righe_merce: [a], evidenze: [fonte, { ...fonte, campo: "righe_merce.0.quantita_alternative.1.segreto" }] }, [editor(a)]);
    expect(screen.getAllByRole("listitem")).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Vedi fonte" }));
    expect(r.onFonte).toHaveBeenCalledExactlyOnceWith(fonte);
  });

  it("conserva l’identità delle alternative attraverso normalizzazione e UI quando uno slot è nullo", () => {
    const a = { quantita: 2280, unita_misura: "pz", testo: "2.280 PZ" };
    const b = { quantita: 1140, unita_misura: "kg", testo: "1.140 KG" };
    const fonte = { campo: "righe_merce.0.quantita_alternative.1.quantita", pagina: 2, testo: "2.280 PZ" };
    const lettura = normalizeDdtPayload({
      intestazione: { numero_ddt: "TEST-01", data_ddt: "2026-11-30" },
      mittente: { ragione_sociale: "Fornitore di prova" }, destinatario: { ragione_sociale: "Impresa di prova" },
      righe_merce: [{ ...prima(), quantita_alternative: [null, a, b] }], evidenze: [fonte],
    });
    const righeOriginali = lettura.righe_merce as Record<string, unknown>[];
    const r = monta(lettura, [editor(righeOriginali[0])]);
    const alternative = within(screen.getByRole("group", { name: "Quantità alternative riga 1" })).getAllByRole("listitem");
    expect(alternative).toHaveLength(2);
    expect(alternative[0]).toHaveTextContent(/(?:2\.280|2280) pz/);
    expect(alternative[1]).toHaveTextContent(/(?:1\.140|1140) kg/);
    expect(within(alternative[1]).queryByRole("button", { name: "Vedi fonte" })).not.toBeInTheDocument();
    fireEvent.click(within(alternative[0]).getByRole("button", { name: "Vedi fonte" }));
    expect(r.onFonte).toHaveBeenCalledExactlyOnceWith(fonte);
    expect(righeOriginali[0].quantita_alternative).toEqual([null, a, b]);
    expect(r.onRigheChange).not.toHaveBeenCalled(); expect(r.onTestataChange).not.toHaveBeenCalled();
  });

  it("mantiene fino a otto alternative, senza arrotondare una piccola quantità a zero", () => {
    const a: OriginaleRiga = { ...prima(), quantita_alternative: Array.from({ length: 10 }, (_, i) => ({ quantita: i ? i : 0.00014, unita_misura: "kg", testo: null as string | null })) };
    monta({ righe_merce: [a] }, [editor(a)]);
    expect(screen.getByText("0,00014 kg")).toBeInTheDocument();
    expect(screen.getAllByRole("listitem")).toHaveLength(8);
    expect(screen.queryByText("8 kg")).not.toBeInTheDocument();
  });

  it("non genera un nuovo avviso o una conversione quando la quantità alternativa è equivalente alla primaria", () => {
    const a: OriginaleRiga = { ...prima(), quantita_alternative: [{ quantita: 38, unita_misura: "pal", testo: null }] };
    const r = monta({ righe_merce: [a], revisione: { completa: true, problemi: [] } }, [editor(a)]);
    expect(screen.getByText("38 pal")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(r.onRigheChange).not.toHaveBeenCalled();
  });

  it("conserva il comportamento delle proposte di correzione già esistenti", () => {
    const a: OriginaleRiga = { ...prima(), quantita_alternative: [] as NonNullable<OriginaleRiga["quantita_alternative"]> };
    const fonte = { campo: "intestazione.numero_ddt", pagina: 1, testo: "TEST-02" };
    const r = monta({ righe_merce: [a], revisione: { rilettura: true, proposte: [{ campo: fonte.campo, prima: "TEST-01", dopo: "TEST-02", fonte }] } }, [editor(a)]);
    fireEvent.click(screen.getByRole("button", { name: "Applica proposta" }));
    expect(r.onTestataChange).toHaveBeenCalledExactlyOnceWith({ numero: "TEST-02" });
    expect(r.onRigheChange).not.toHaveBeenCalled();
  });
});
