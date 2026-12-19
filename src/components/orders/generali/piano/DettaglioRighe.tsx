// src/components/orders/generali/piano/DettaglioRighe.tsx
// «Ogni numero dice da dove viene» (piano §3.1 punto 2): le righe che compongono un numero
// del fatturato — spese, ordini d'acquisto, ore, squadre, fatture — con la commessa di ognuna,
// quanto è già pagato (o incassato) e quando.
import { Link } from "react-router-dom";
import { Dialog, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DialogContentOperativo as DialogContent } from "../design/ContestoOperativo";
import { dataBreve, euro } from "@/components/orders/generali/piano/formato";
import { FONTI_REALI } from "@/lib/orders/generali/pianoCategorie";
import type { RigaReale } from "@/lib/orders/generali/pianoConti";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { useTabellaAScelta } from "@/components/tabelle/useTabellaAScelta";
import { SceltaColonne } from "@/components/tabelle/SceltaColonne";

export interface DettaglioAperto { titolo: string; righe: RigaReale[] }

export function DettaglioRighe({ dettaglio, onClose, commesse, generaleId }: {
  dettaglio: DettaglioAperto | null;
  onClose: () => void;
  /** id → «C-101 · Appartamento A1». */
  commesse: Map<string, string>;
  generaleId: string;
}) {
  const tr = useT();
  const nomeCommessa = (r: RigaReale) => (r.orderId === generaleId ? tr("Generale (costo comune)") : commesse.get(r.orderId) ?? tr("Commessa"));
  const tab = useTabellaAScelta<RigaReale>("piano_dettaglio_righe", [
    { chiave: "data", titolo: tr("Data"), classe: "px-3 py-2 font-medium", valore: (r) => r.data ?? null },
    { chiave: "descrizione", titolo: tr("Descrizione"), valore: (r) => r.descrizione || null },
    { chiave: "commessa", titolo: tr("Commessa"), valore: nomeCommessa },
    { chiave: "fonte", titolo: tr("Da dove"), valore: (r) => FONTI_REALI[r.fonte] ?? r.fonte },
    { chiave: "importo", titolo: tr("Importo"), destra: true, classe: "px-3 py-2 font-medium", valore: (r) => r.importo },
    { chiave: "pagato", titolo: tr("Pagato"), destra: true, valore: (r) => r.pagato ?? null },
    { chiave: "pagato_il", titolo: tr("Pagato il"), valore: (r) => r.pagatoIl ?? null },
  ]);
  const pagatoNoto = (dettaglio?.righe ?? []).some((r) => r.pagato !== undefined);
  const righe = tab.ordina([...(dettaglio?.righe ?? [])].sort((a, b) => (b.data ?? "").localeCompare(a.data ?? "")));
  const totale = righe.reduce((t, r) => t + r.importo, 0);
  const pagato = righe.reduce((t, r) => t + (r.pagato ?? 0), 0);
  return (
    <Dialog open={!!dettaglio} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle>{dettaglio?.titolo}</DialogTitle>
          <DialogDescription>
            {tr(righe.length === 1 ? "1 riga · {importo} al netto dell'IVA" : "{n} righe · {importo} al netto dell'IVA", { n: righe.length, importo: euro(totale) })}
            {pagatoNoto && <> · {tr("di cui pagati {importo}", { importo: euro(pagato) })}</>}
          </DialogDescription>
        </DialogHeader>
        <div className="flex justify-end"><SceltaColonne colonne={tab.scelta} compatto /></div>
        <div className="max-h-[60vh] overflow-auto rounded-md border">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-card">
              <tr className="border-b text-left text-xs text-muted-foreground">{tab.teste("px-2 py-2 font-medium")}</tr>
            </thead>
            <tbody className="divide-y">
              {righe.map((r) => (
                <tr key={r.id}>{tab.celle({
                  data: <td className="whitespace-nowrap px-3 py-1.5 tabular-nums text-muted-foreground">{dataBreve(r.data)}</td>,
                  descrizione: <td className="px-2 py-1.5">{r.rifId && (r.fonte === "spesa" || r.fonte === "spesa_divisa")
                    ? <Link className="text-primary underline-offset-2 hover:underline" to={`/azienda/costi?costo=${encodeURIComponent(r.rifId)}`}><span>{r.descrizione || tr("Costo")}</span> <span aria-hidden="true">↗</span></Link>
                    : r.descrizione || "—"}</td>,
                  commessa: <td className="max-w-[14rem] truncate px-2 py-1.5">
                    {r.orderId === generaleId ? (
                      <span className="text-muted-foreground">{tr("Generale (costo comune)")}</span>
                    ) : (
                      <Link to={`/azienda/ordini/${r.orderId}`} className="hover:underline">{commesse.get(r.orderId) ?? tr("Commessa")}</Link>
                    )}
                  </td>,
                  fonte: <td className="whitespace-nowrap px-2 py-1.5 text-xs text-muted-foreground">{FONTI_REALI[r.fonte] ?? r.fonte}</td>,
                  importo: <td className="whitespace-nowrap px-3 py-1.5 text-right tabular-nums">{euro(r.importo)}</td>,
                  pagato: <td className="whitespace-nowrap px-2 py-1.5 text-right tabular-nums">{r.pagato === undefined ? "—" : euro(r.pagato)}</td>,
                  pagato_il: <td className="whitespace-nowrap px-2 py-1.5 tabular-nums text-muted-foreground">{dataBreve(r.pagatoIl)}</td>,
                })}</tr>
              ))}
            </tbody>
          </table>
        </div>
      </DialogContent>
    </Dialog>
  );
}
