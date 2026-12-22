import { verificaRipartoFasi } from "@/lib/orders/verificheMargine";
import { useState } from "react";
import type { useCostoPrevistoCommessa } from "@/hooks/useCostoPrevistoCommessa";
import { useCostiMaterialiFasi } from "@/hooks/useCostiMaterialiFasi";
import { useCostiDirettiFasi } from "@/hooks/useCostiDirettiFasi";
import { economiaFasi, valorizzaRighe } from "@/lib/orders/economiaFasi";
import { ripartisciCostiDiretti } from "@/lib/orders/costiDirettiFasi";
import { posaPerFaseDi } from "@/lib/distinta/consumiMateriali";
import { formatCurrency as euro } from "@/lib/formatters";

type Fonti = ReturnType<typeof useCostoPrevistoCommessa>["fonti"];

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

export function FasiConto({ orderId, fonti, totale, contratto }: { contratto: number; orderId: string; fonti: Fonti; totale: number }) {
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
    const riparto = verificaRipartoFasi(contratto, phases.map(p => f.perFase.get(p.id)!.venduto));
    const residuo =
      (Math.round(totale * 100) - righe.reduce((s, r) => s + Math.round(r.d.costoConsuntivo * 100), 0)) / 100;
    return (
      <>
        <p className="text-xs text-muted-foreground">
          Dati delle lavorazioni, inclusi gli ordini emessi. Le attribuzioni per ditta possono essere stimate.
        </p>
        {riparto.eccesso > 0 && (
          <p role="status" className="text-xs text-amber-800">
            Riparto da verificare · {euro(riparto.dichiarato)} indicati nelle fasi.
            Il contratto di {euro(riparto.daRipartire)} resta da ripartire.
            Gli importi dichiarati sono esclusi dal calcolo dei ricavi.
          </p>
        )}
        <Griglia
          titoli={["Fase", riparto.eccesso ? "Dichiarato" : "Venduto", "Materiali", "Personale", "Ditte", "Altri", "Totale fase"]}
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
