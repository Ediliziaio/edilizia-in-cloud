import { useState } from "react";
import type { useCostoPrevistoCommessa } from "@/hooks/useCostoPrevistoCommessa";
import { useCostiMaterialiFasi } from "@/hooks/useCostiMaterialiFasi";
import { useCostiDirettiFasi } from "@/hooks/useCostiDirettiFasi";
import { economiaFasi } from "@/lib/orders/economiaFasi";
import { ripartisciCostiDiretti } from "@/lib/orders/costiDirettiFasi";
import { consumiPerArticolo, posaPerFaseDi } from "@/lib/distinta/consumiMateriali";
import { formatCurrency as euro } from "@/lib/formatters";

type Fonti = ReturnType<typeof useCostoPrevistoCommessa>["fonti"];
const numero = (x: number) => x.toLocaleString("it-IT", { maximumFractionDigits: 4 });
function Griglia({ titoli, righe }: { titoli: string[]; righe: { id: string; valori: string[] }[] }) {
  if (!righe.length) return <p className="text-xs text-muted-foreground">Nessuna riga disponibile.</p>;
  return (
    <div className="max-h-72 overflow-auto">
      <table className="w-full whitespace-nowrap text-right text-xs tabular-nums">
        <thead className="sticky top-0 bg-background text-muted-foreground">
          <tr>
            {titoli.map((c) => (
              <th key={c} className="p-2 text-right first:text-left">
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {righe.map((r) => (
            <tr key={r.id} className="border-t">
              {r.valori.map((v, i) => (
                <td key={i} className="p-2 first:text-left">
                  {v}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function OreFasi({ fonti }: { fonti: Fonti }) {
  const gruppi = new Map<string, { ore: number; costo: number; piano: number | null; completo: boolean }>();
  const nomi = new Map(fonti.phases.map((p) => [p.id, p.name]));
  for (const a of fonti.allAssignments) {
    if (a.source !== "employee") continue;
    const id = a.phase_id || "";
    const g = gruppi.get(id) ?? { ore: 0, costo: 0, piano: 0, completo: true };
    g.ore += a.hours ?? 0;
    g.costo += a.cost_consuntivo;
    g.completo &&= a.hours != null && !(a.hours > 0 && !a.cost_consuntivo);
    g.piano = g.piano == null || a.planned_hours == null ? null : g.piano + a.planned_hours;
    gruppi.set(id, g);
  }
  return (
    <Griglia
      titoli={["Fase", "Ore pianificate", "Ore registrate", "Δ ore", "Costo medio / h"]}
      righe={Array.from(gruppi, ([id, g]) => ({
        id,
        valori: [
          nomi.get(id) || "Senza fase",
          g.piano == null ? "—" : numero(g.piano),
          numero(g.ore),
          g.piano == null || !g.completo ? "—" : numero(g.ore - g.piano),
          g.ore > 0 && g.completo ? euro(g.costo / g.ore) : "—",
        ],
      }))}
    />
  );
}

export function ConsumiCantiere({ orderId, fonti }: { orderId: string; fonti: Fonti }) {
  const q = useCostiMaterialiFasi(orderId, true);
  if (q.isError)
    return (
      <button type="button" onClick={() => void q.refetch()}>
        Consumi non disponibili · Riprova
      </button>
    );
  if (!q.data) return <p role="status">Lettura dei consumi…</p>;
  const consumi = consumiPerArticolo(
    q.data.rapportini,
    new Map(fonti.materials.map((r) => [r.id, { unita: r.unita_misura, stock: r.stock_item_id }])),
  );
  const mov = new Map<string, { scarichi: number; resi: number }>();
  for (const m of q.data.movimenti) {
    if (!m.order_item_id) continue;
    const r = mov.get(m.order_item_id) ?? { scarichi: 0, resi: 0 };
    if (m.movement_type === "scarico") r.scarichi += m.quantity;
    else if (m.rientro_commessa && m.notes?.startsWith("Divisione tra le fasi:")) r.scarichi -= m.quantity;
    else if (m.rientro_commessa) r.resi += m.quantity;
    mov.set(m.order_item_id, r);
  }
  return (
    <>
      <p className="text-xs text-muted-foreground">
        Articoli collegati · scarichi e posa da rapportini approvati sono due letture dello stesso flusso.
      </p>
      <Griglia
        titoli={["Articolo", "U.M.", "Previsti", "Scarichi", "Posati", "Resi"]}
        righe={fonti.materials.map((r) => {
          const c = consumi.get(r.id),
            m = mov.get(r.id);
          return {
            id: r.id,
            valori: [
              r.name,
              r.unita_misura || "—",
              numero(r.quantity),
              m ? numero(m.scarichi) : "—",
              c?.altreUnita.size ? "Verifica U.M." : c ? numero(c.posati) : "—",
              m ? numero(m.resi) : "—",
            ],
          };
        })}
      />
    </>
  );
}

export function FasiConto({ orderId, fonti, totale }: { orderId: string; fonti: Fonti; totale: number }) {
  const [aperto, apri] = useState(false);
  const a = useCostiMaterialiFasi(orderId, aperto);
  const b = useCostiDirettiFasi(orderId, aperto);
  const dettaglio = () => {
    if (a.isError || b.isError)
      return (
        <button
          type="button"
          onClick={() => {
            void a.refetch();
            void b.refetch();
          }}
        >
          Dati incompleti · Riprova
        </button>
      );
    if (!a.data || !b.data) return <p role="status">Lettura delle fasi…</p>;
    const { phases, materials, allAssignments, vociPreviste } = fonti;
    const f = economiaFasi({
      fasi: phases,
      righe: materials,
      assegnazioni: allAssignments,
      acquisti: a.data.acquisti,
      movimenti: a.data.movimenti,
      posaPerFase: posaPerFaseDi(a.data.rapportini, materials),
      vociPreviste,
      costiDiretti: ripartisciCostiDiretti({ fasi: phases, ...b.data }),
    });
    const righe = [
      ...phases.map((p) => ({ id: p.id, nome: p.name, d: f.perFase.get(p.id)! })),
      { id: "senza", nome: "Senza fase", d: f.senzaFase },
    ];
    const residuo =
      (Math.round(totale * 100) - righe.reduce((s, r) => s + Math.round(r.d.costoConsuntivo * 100), 0)) / 100;
    return (
      <>
        <p className="text-xs text-muted-foreground">
          Dati delle lavorazioni, inclusi gli ordini emessi. Le attribuzioni per ditta possono essere stimate.
        </p>
        <Griglia
          titoli={["Fase", "Venduto", "Materiali", "Personale", "Ditte", "Altri", "Totale fase"]}
          righe={righe.map(({ id, nome, d }) => ({
            id,
            valori: [
              nome,
              d.fonteVenduto ? euro(d.venduto) : "—",
              euro(d.consuntivo.materiali),
              euro(d.consuntivo.manodopera),
              euro(d.consuntivo.ditte),
              euro(d.consuntivo.altri),
              euro(d.costoConsuntivo),
            ],
          }))}
        />
        {residuo !== 0 && (
          <p className="text-xs text-amber-800" role="status">
            Differenza fra costi maturati e fasi {euro(residuo)} · verifica ordini aperti, SAL e costi non
            attribuiti.
          </p>
        )}
      </>
    );
  };
  return (
    <div className="space-y-2">
      <button
        type="button"
        className="text-xs font-medium text-primary"
        aria-expanded={aperto}
        onClick={() => apri(!aperto)}
      >
        Costi per fase
      </button>
      {aperto && dettaglio()}
    </div>
  );
}
