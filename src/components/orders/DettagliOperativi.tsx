import { useState } from "react";
import type { useCostoPrevistoCommessa } from "@/hooks/useCostoPrevistoCommessa";
import { useCostiMaterialiFasi } from "@/hooks/useCostiMaterialiFasi";
import { useCostiDirettiFasi } from "@/hooks/useCostiDirettiFasi";
import { economiaFasi, extraDaConsegna, valorizzaRighe } from "@/lib/orders/economiaFasi";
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

export function RiepilogoAcquisti({ orderId, netto, registrato, impegno }: {
  orderId: string; netto: number; registrato: number; impegno: number;
}) {
  const q = useCostiMaterialiFasi(orderId, true);
  if (!q.data) return q.isError ? <p role="alert">Resi da verificare.</p> : null;
  const { resiAcquisti } = valorizzaRighe(q.data.acquisti, q.data.movimenti);
  const lordo = Math.round(registrato * 100) + Math.round(impegno * 100);
  const differenza = Math.round(netto * 100) - (lordo - Math.round(resiAcquisti * 100));
  if (!resiAcquisti && !differenza && !impegno) return null;
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 py-1 text-xs tabular-nums">
      <span>Acquisti prima dei resi <strong>{euro(lordo / 100)}</strong></span>
      {impegno > 0 && <span>di cui ordini aperti {euro(impegno)}</span>}
      <span>− Resi su acquisti <strong>{euro(resiAcquisti)}</strong></span>
      {differenza !== 0 && <span className="text-amber-800">Differenza da verificare {euro(differenza / 100)}</span>}
      <span>= Acquisti netti <strong>{euro(netto)}</strong></span>
    </div>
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
  type Lotto = { scarichi: number; resi: number; nome: string; articolo: string | null };
  const mov = new Map<string, Map<string, Lotto>>();
  for (const m of q.data.movimenti) {
    if (!m.order_item_id) continue;
    const lotti = mov.get(m.order_item_id) ?? new Map<string, Lotto>();
    const id = JSON.stringify([m.stock_item_id, m.lot_number]);
    const r = lotti.get(id) ?? { scarichi: 0, resi: 0, nome: m.lot_number || "—", articolo: m.stock_item_id ?? null };
    if (m.movement_type === "scarico") r.scarichi += m.quantity;
    else if (m.rientro_commessa && m.notes?.startsWith("Divisione tra le fasi:")) r.scarichi -= m.quantity;
    else if (m.rientro_commessa) r.resi += m.quantity;
    lotti.set(id, r);
    mov.set(m.order_item_id, lotti);
  }
  if (fonti.materials.length === 0) return null;
  return (
    <details className="mt-1 text-xs">
      <summary className="cursor-pointer py-1 font-medium text-primary">Quantità, lotti e resi</summary>
      <p className="pb-1 text-muted-foreground">
        Scarichi e posa nei rapportini approvati si riferiscono agli stessi materiali.
      </p>
      <Griglia
        titoli={["Articolo", "U.M.", "Previsti", "Scarichi", "Posati", "Resi"]}
        righe={fonti.materials.flatMap((r) => {
          const c = consumi.get(r.id);
          const lotti = Array.from(mov.get(r.id)?.values() ?? []).sort((a, b) => a.nome.localeCompare(b.nome, "it", { numeric: true }));
          const misto = new Set(lotti.map(l => l.articolo)).size > 1;
          const quantita = (campo: "scarichi" | "resi") => !lotti.length || misto ? "—"
            : numero(lotti.reduce((s, l) => s + l[campo], 0));
          const totale = {
            id: r.id,
            valori: [r.name, r.unita_misura || "—", extraDaConsegna(r) ? "Extra da DDT" : numero(r.quantity), quantita("scarichi"),
              c?.altreUnita.size ? "Verifica U.M." : c ? numero(c.posati) : "—", quantita("resi")],
          };
          return misto ? [totale, ...lotti.map((l, i) => ({
            id: r.id + "-" + i,
            valori: ["↳ Lotto " + l.nome, "—", "—", numero(l.scarichi), "—", numero(l.resi)],
          }))] : [totale];
        })}
      />
    </details>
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
      registrazioniOda: a.data.registrazioniOda,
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
