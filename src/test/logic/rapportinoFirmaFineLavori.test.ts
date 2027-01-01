/**
 * Test contratto — Firma cliente su rapporto di fine lavori (Fase B spec
 * docs/superpowers/specs/2026-07-03-rapportino-flow-design.md).
 * Verifica il wiring statico: FirmaPad riusabile, step firme in CampoRapportino,
 * notifica al responsabile e badge "Fine lavori" nel tab Campo di OrderDetail.
 */
import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

const r = (p: string) => resolve(process.cwd(), p);

const FIRMA_PAD = r("src/components/campo/FirmaPad.tsx");
const CAMPO_RAPPORTINO = r("src/pages/campo/CampoRapportino.tsx");
const ORDINE_RAPPORTINI = r("src/components/orders/OrdineRapportiniCampo.tsx");

describe("Fine lavori — FirmaPad riusabile", () => {
  it("FirmaPad.tsx esiste con canvas touch/mouse, onChange e Cancella", () => {
    expect(existsSync(FIRMA_PAD)).toBe(true);
    const src = readFileSync(FIRMA_PAD, "utf8");
    expect(src).toContain("onChange: (dataUrl: string | null) => void");
    expect(src).toContain("toDataURL");
    // Dito, penna e mouse li segue il tratto comune a tutte le firme.
    expect(src).toContain("useFirma(");
    expect(src).toContain("touch-none");
    expect(src).toContain("Cancella");
  });
});

describe("Fine lavori — step firme in CampoRapportino", () => {
  it("monta FirmaPad e salva firma cliente (nome + url + at) e firma operaio", () => {
    const src = readFileSync(CAMPO_RAPPORTINO, "utf8");
    expect(src).toContain("FirmaPad");
    expect(src).toContain("Firma del cliente");
    expect(src).toContain("firma_cliente_nome");
    expect(src).toContain("firma_cliente_url");
    expect(src).toContain("firma_cliente_at");
    expect(src).toContain("firma_operaio_url");
  });

  it("il flusso è 2 step (+ firma cliente solo con lavoro_completato) e carica le firme sul bucket", () => {
    const src = readFileSync(CAMPO_RAPPORTINO, "utf8");
    // Redesign 2026-08-09: giornaliero in 2 step; il fine lavori aggiunge lo
    // step Firma cliente. La firma dell'autore vale su OGNI rapportino.
    expect(src).toContain("const TOTAL_STEPS = 2;");
    expect(src).toContain("lavoro_completato ? 3 : semplice ? 1 : TOTAL_STEPS");
    expect(src).not.toContain("setLavoroCompletato");
    expect(src).toContain('tipo === "client"');
    // La firma dell'operaio parte con gli altri allegati del rapportino (aggiungiFirma), solo se c'è.
    expect(src).toContain('aggiungiFirma(firmaOperaio, "operaio")');
    expect(src).toContain("/firme/");
    // Il caricamento sul bucket lo fa la coda dei rapporti (rapportoInCoda), per foto e firme insieme.
    expect(src).toContain("riferimentoAllegatoRapportino(percorso)");
    expect(readFileSync(resolve(process.cwd(), "src/lib/campo/rapportoInCoda.ts"), "utf8")).toContain('"campo-rapportini"');
  });

  it("l'avviso all'ufficio lo manda il database, non il telefono", () => {
    const src = readFileSync(CAMPO_RAPPORTINO, "utf8");
    expect(src).not.toContain('rpc("create_notification"');
    const migrazione = readFileSync("supabase/migrations/20281018230000_avvisi_cantiere_dal_database.sql", "utf8");
    expect(migrazione).toContain("campo_rapportino_da_approvare");
    expect(migrazione).toContain("Collaudo firmato dal cliente");
    expect(migrazione).toContain("Nuovo rapportino da approvare");
    expect(migrazione).toContain("campo_destinatari_ufficio");
  });
});

describe("Fine lavori — badge in OrdineRapportiniCampo", () => {
  it("mostra Fine lavori, le icone accessibili e le immagini delle firme", () => {
    const src = readFileSync(ORDINE_RAPPORTINI, "utf8");
    expect(src).toContain("Fine lavori");
    expect(src).toContain('aria-label={t("Firma del cliente")}');
    expect(src).toContain('src={r.firma_cliente_url} alt={t("Firma cliente")}');
    expect(src).toContain('src={r.firma_operaio_url} alt={t("Firma operaio")}');
    expect(src).toContain("lavoro_completato");
    expect(src).toContain("firma_cliente_url");
    expect(src).toContain("firma_operaio_url");
  });
});
