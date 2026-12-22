import { beforeEach, describe, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({
  righe: [] as { document_type: string; config: Record<string, unknown>; updated_at: string }[],
  scritture: [] as { modo: string; tipo?: unknown; versione?: unknown; config: Record<string, unknown> }[],
  rifiuta: "" as string,
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: () => {
      const filtri: Record<string, unknown> = {};
      let scrittura: { modo: string; valori: Record<string, unknown> } | null = null;
      const esito = (): { data: unknown; error: Error | null } => {
        if (!scrittura) return { data: m.righe, error: null };
        const tipo = (scrittura.valori.document_type ?? filtri.document_type) as string;
        m.scritture.push({ modo: scrittura.modo, tipo, versione: filtri.updated_at, config: scrittura.valori.config as Record<string, unknown> });
        return tipo === m.rifiuta
          ? { data: null, error: null }
          : { data: { document_type: tipo, config: scrittura.valori.config, updated_at: "nuova" }, error: null };
      };
      const b: Record<string, unknown> = {};
      b.select = () => b;
      b.eq = (campo: string, valore: unknown) => { filtri[campo] = valore; return b; };
      b.insert = (valori: Record<string, unknown>) => { scrittura = { modo: "insert", valori }; return b; };
      b.update = (valori: Record<string, unknown>) => { scrittura = { modo: "update", valori }; return b; };
      b.single = b.maybeSingle = async () => esito();
      b.then = (ok: (v: unknown) => unknown) => ok(esito());
      return b;
    },
  },
}));
import { applicaAspettoATutti } from "@/lib/modelliPdf/repository";
import { TIPI_MODELLI_PDF, aspettoDelModello, modelloPdfStandard } from "@/lib/modelliPdf/catalogo";

const aspetto = aspettoDelModello({ ...modelloPdfStandard("materiali"), carattere: "times", margine: 18, titolo: "SOLO MIO" });
beforeEach(() => { m.righe = []; m.scritture = []; m.rifiuta = ""; });

describe("Stesso aspetto su tutti i documenti", () => {
  it("scrive sugli altri nove e non su quello di partenza", async () => {
    const { aggiornati, falliti } = await applicaAspettoATutti("azienda-a", "materiali", aspetto);
    expect(aggiornati).toEqual(TIPI_MODELLI_PDF.filter((t) => t !== "materiali"));
    expect(falliti).toEqual([]);
    expect(m.scritture.every((s) => s.config.carattere === "times" && s.config.margine === 18)).toBe(true);
  });
  it("lascia a ogni documento i suoi testi e porta la sua versione", async () => {
    m.righe = [{ document_type: "richiesta", updated_at: "v7", config: { titolo: "RICHIESTA MIA", introduzione: "Gentili," } }];
    await applicaAspettoATutti("azienda-a", "materiali", aspetto);
    const richiesta = m.scritture.find((s) => s.tipo === "richiesta");
    expect(richiesta).toMatchObject({ modo: "update", versione: "v7", config: { titolo: "RICHIESTA MIA", introduzione: "Gentili,", carattere: "times" } });
    expect(m.scritture.some((s) => s.config.titolo === "SOLO MIO")).toBe(false);
  });
  it("chi ha già quell'aspetto non viene riscritto", async () => {
    m.righe = [{ document_type: "servizi", updated_at: "v1", config: { ...modelloPdfStandard("servizi"), ...aspetto } }];
    const { aggiornati } = await applicaAspettoATutti("azienda-a", "materiali", aspetto);
    expect(aggiornati).not.toContain("servizi");
  });
  it("un documento cambiato da un collega resta suo, e viene nominato", async () => {
    m.righe = [{ document_type: "economia", updated_at: "v1", config: {} }];
    m.rifiuta = "economia";
    const { aggiornati, falliti } = await applicaAspettoATutti("azienda-a", "materiali", aspetto);
    expect(falliti).toEqual(["economia"]);
    expect(aggiornati).toHaveLength(8);
  });
});
