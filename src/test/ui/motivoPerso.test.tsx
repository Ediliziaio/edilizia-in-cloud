import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Chiamata = { tabella: string; op: string; valori?: unknown; filtri: unknown[][] };
const db = vi.hoisted(() => ({ chiamate: [] as unknown[], risposta: (_c: unknown) => ({ data: [{ id: "1" }] as unknown, error: null as null | { message: string } }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: (tabella: string) => {
  const c: Chiamata = { tabella, op: "select", filtri: [] };
  const q: Record<string, unknown> = {};
  for (const m of ["eq", "is", "in", "not", "order"]) q[m] = (...a: unknown[]) => { c.filtri.push([m, ...a]); return q; };
  q.update = (v: unknown) => { c.op = "update"; c.valori = v; return q; };
  q.insert = (v: unknown) => { c.op = "insert"; c.valori = v; return q; };
  q.select = () => q; q.single = () => q; q.range = () => q;
  q.then = (ok: (v: unknown) => unknown, no: (e: unknown) => unknown) => { db.chiamate.push(c); return Promise.resolve(db.risposta(c)).then(ok, no); };
  return q;
} } }));
vi.mock("@/hooks/useLossReasons", () => ({ useLossReasons: () => ({ motivi: [
  { value: "prezzo", label: "Prezzo troppo alto", predefinito: true }, { value: "Misure sbagliate", label: "Misure sbagliate", predefinito: false },
] }) }));

import { MotivoPersoDialog } from "@/components/marketing/preventivi/MotivoPerso";
import { PreventiviPipeline } from "@/components/marketing/preventivi/PreventiviPipeline";
import { segnaComePersi } from "@/components/marketing/preventivi/UnifiedBulkToolbar";
import type { UnifiedRow } from "@/components/marketing/preventivi/UnifiedPreventiviList";
import { salvaMotivoPerdita } from "@/lib/preventivi/motivoPerdita";
import { salvaSpostamentoPreventivo } from "@/lib/preventivi/salvaSpostamentoPipeline";

const riga = (campi: Partial<UnifiedRow> = {}): UnifiedRow => ({ id: "1", tipo: "bagni", numero: "B-1", cliente: "Demo", commerciale_id: null, commerciale_nome: null, stato_unif: "in_corso", stato_raw: "consegnato", totale: 100, data: "2026-12-01", href: "/x", ...campi });
const chiamate = () => db.chiamate as Chiamata[];
const fasi = () => chiamate().filter((c) => c.tabella === "preventivi_fasi");
beforeEach(() => { db.chiamate = []; db.risposta = () => ({ data: [{ id: "1" }], error: null }); });
afterEach(cleanup);

describe("la domanda", () => {
  it("senza un motivo non si conferma; col motivo passa anche la nota", () => {
    const conferma = vi.fn();
    render(<MotivoPersoDialog onAnnulla={vi.fn()} onConferma={conferma} />);
    expect(screen.getByRole("button", { name: "Segna come perso" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Misure sbagliate" }));
    fireEvent.change(screen.getByLabelText("Nota (facoltativa)"), { target: { value: " rilievo rifatto " } });
    fireEvent.click(screen.getByRole("button", { name: "Segna come perso" }));
    expect(conferma).toHaveBeenCalledWith({ motivo: "Misure sbagliate", dettaglio: "rilievo rifatto" });
  });
  it("nella pipeline si chiede prima di spostare in «Perso»", async () => {
    const sposta = vi.fn().mockResolvedValue(undefined);
    const r = riga();
    render(<MemoryRouter><PreventiviPipeline righe={[r]} selezionata={() => false} alterna={() => {}} correlati={() => {}} puoModificare puoEliminare puoDuplicare={() => false} inDuplicazione={null} duplica={() => {}} cestina={() => {}} sposta={sposta} /></MemoryRouter>);
    fireEvent.pointerDown(screen.getByRole("button", { name: "Sposta B-1" }), { button: 0, ctrlKey: false });
    fireEvent.click(await screen.findByRole("menuitem", { name: "Perso" }));
    fireEvent.click(await screen.findByRole("button", { name: "Prezzo troppo alto" }));
    expect(sposta).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Segna come perso" }));
    await waitFor(() => expect(sposta).toHaveBeenCalledWith(r, "perso", undefined, { motivo: "prezzo", dettaglio: null }));
  });
});

describe("il salvataggio", () => {
  it("prima lo stato, poi il motivo; la fase già scelta non si tocca", async () => {
    expect(await salvaSpostamentoPreventivo("a", riga(), "perso", undefined, { motivo: "prezzo" })).toBe(true);
    expect(chiamate().map((c) => [c.tabella, c.op])).toEqual([["bgn_progetti", "update"], ["preventivi_fasi", "update"]]);
    expect(fasi()[0].valori).toEqual({ motivo_perdita: "prezzo", dettaglio_perdita: null });
  });
  it("senza una riga della fase la crea nella colonna del suo mestiere", async () => {
    for (const [tipo, colonna] of [["bagni", "bagni_id"], ["serramenti", "sr_id"], ["fotovoltaico", "fv_id"], ["classico", "quote_id"]] as const) {
      db.chiamate = [];
      db.risposta = (c) => ({ data: (c as Chiamata).op === "update" ? [] : {}, error: null });
      await salvaMotivoPerdita("a", { tipo, id: "9" }, { motivo: "prezzo", dettaglio: "" });
      expect(fasi()[1]).toMatchObject({ op: "insert", valori: { company_id: "a", [colonna]: "9", fase: "automatico", motivo_perdita: "prezzo" } });
    }
  });
  it("stato rifiutato dal server: nessun motivo scritto", async () => {
    db.risposta = () => ({ data: [], error: null });
    await expect(salvaSpostamentoPreventivo("a", riga(), "perso", undefined, { motivo: "prezzo" })).rejects.toThrow();
    expect(fasi()).toHaveLength(0);
  });
  it("motivo non salvato: il preventivo è perso lo stesso, e lo si dice", async () => {
    db.risposta = (c) => (c as Chiamata).tabella === "preventivi_fasi" ? { data: null, error: { message: "no" } } : { data: [{ id: "1" }], error: null };
    expect(await salvaSpostamentoPreventivo("a", riga(), "perso", undefined, { motivo: "prezzo" })).toBe(false);
  });
  it("in blocco scrive il motivo solo sui preventivi cambiati davvero", async () => {
    const esito = await segnaComePersi([riga(), riga({ id: "2" })], "a", { motivo: "prezzo" });
    expect(esito).toEqual({ aggiornati: 1, errors: [], senzaMotivo: 0 });
    expect(fasi().map((c) => c.filtri.find((f) => f[1] === "documento_id")?.[2])).toEqual(["1"]);
  });
});
