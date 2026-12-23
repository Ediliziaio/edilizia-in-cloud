/**
 * «Complementi su tutte le finestre» aggiunge importi a più righe in un colpo: deve toccare solo le finestre.
 *
 * Il 23/12/2026, provandolo, la tapparella finiva anche su «Davanzale in marmo», una voce scritta a mano: al cliente
 * sarebbe arrivata una tapparella in più.
 */
import { act, renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { useComplementiFinestre } from "@/components/serramenti/useComplementiFinestre";
import { articoloEsempio } from "@/lib/listino/esempiListino";
import type { MacroListino } from "@/lib/listino/lineeListino";
import type { SrAccessorioRow, SrSerramentoRow } from "@/types/serramenti";

vi.mock("sonner", () => ({ toast: { warning: vi.fn(), error: vi.fn(), success: vi.fn(), info: vi.fn() } }));

const macro = (id: string, nome: string, categoria_tipo: "principale" | "accessorio") =>
  ({ id, nome, verticali_abilitati: ["serramentista"], categoria_tipo, attivo: true }) as MacroListino;
const famiglie = [
  articoloEsempio("fin", "Finestra 2 ante", { macrocategoria_id: "m-ser", modalita_prezzo_base: "mq", prezzo_base_vendita: 600 }),
  articoloEsempio("tap", "Tapparella PVC", { macrocategoria_id: "m-tap", modalita_prezzo_base: "mq", prezzo_base_vendita: 90 }),
];
const voce = (id: string, tipologia: string, tipologia_label: string, family_id: string | null) =>
  ({ id, tipologia, tipologia_label, family_id, larghezza_mm: 1200, altezza_mm: 1400, quantita: 1 }) as SrSerramentoRow;

function monta(serramenti: SrSerramentoRow[]) {
  const aggiungi = vi.fn(async (_righe: Partial<SrAccessorioRow>[]) => {});
  const qc = new QueryClient();
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
  const { result } = renderHook(() => useComplementiFinestre({
    serramenti, accessori: [], famiglie, macrocategorie: [macro("m-ser", "Serramenti", "principale"), macro("m-tap", "Tapparelle", "accessorio")],
    categorie: [], tariffePrezzi: new Map(), supplierLineMap: new Map(),
    salvataggi: { aggiungi, aggiorna: vi.fn(), elimina: vi.fn(), inCorso: false },
  }), { wrapper });
  return { result, aggiungi };
}

describe("Complementi su tutte le finestre", () => {
  it("la tapparella va sulle finestre, del listino e scritte a mano, non sul davanzale", async () => {
    const { result, aggiungi } = monta([
      voce("f1", "finestra_2ante", "Finestra 2 ante", "fin"),
      voce("dav", "voce_manuale", "Davanzale in marmo", null),
      voce("f2", "voce_manuale", "Finestra su misura", null),
    ]);
    const barra = result.current.barraTutte!;
    await act(async () => { barra.onAggiungi(barra.tipologie[0]); });
    expect(aggiungi).toHaveBeenCalledTimes(1);
    expect(aggiungi.mock.calls[0][0].map((r) => r.serramento_id)).toEqual(["f1", "f2"]);
  });

  it("una finestra sola e un davanzale: la barra «su tutte» non serve; sul davanzale si può ancora aggiungere a mano", () => {
    const righe = [voce("f1", "finestra_2ante", "Finestra 2 ante", "fin"), voce("dav", "voce_manuale", "Davanzale in marmo", null)];
    const { result } = monta(righe);
    expect(result.current.barraTutte).toBeNull();
    expect(result.current.blocco(righe[1], 1)).not.toBeNull();
  });
});
