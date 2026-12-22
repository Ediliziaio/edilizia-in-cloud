import { useState } from "react";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { supabase } from "@/integrations/supabase/client";
import { readAllPages } from "@/lib/personale/readAllPages";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  type verificaPersonale,
  operaiConto,
  mesiPaga,
  type OperaioConto,
  type StatoPaga,
} from "@/lib/orders/operaiConto";
import type { useCostoPrevistoCommessa } from "@/hooks/useCostoPrevistoCommessa";
import { formatCurrency as euro } from "@/lib/formatters";

const ore = (n: number | null) =>
  n == null ? "—" : n.toLocaleString("it-IT", { maximumFractionDigits: 4 }) + " h";
const delta = (n: number | null) => (n != null && n > 0 ? "+" : "") + ore(n);

function Cedolini({ r }: { r: OperaioConto }) {
  const company = useEffectiveCompanyId();
  const { user } = useAuth();
  const { dipendente, dal, al } = r;
  const valido = !!company && !!user?.id && !!dipendente && !!dal && !!al && dal <= al;
  const q = useQuery({
    queryKey: ["ce-stato-cedolini", company, user?.id, dipendente, dal, al],
    enabled: valido,
    gcTime: 0,
    queryFn: () =>
      readAllPages<StatoPaga>((from, to) =>
        supabase
          .from("hr_cedolini")
          .select("anno,mese,stato,data_pagamento,netto")
          .eq("company_id", company!)
          .eq("employee_id", dipendente!)
          .gte("anno", Number(dal!.slice(0, 4)))
          .lte("anno", Number(al!.slice(0, 4)))
          .or("anno.gt." + dal!.slice(0, 4) + ",mese.gte." + Number(dal!.slice(5, 7)))
          .or("anno.lt." + al!.slice(0, 4) + ",mese.lte." + Number(al!.slice(5, 7)))
          .order("anno")
          .order("mese")
          .range(from, to),
      ),
  });
  if (!valido) return <p>Per verificare i cedolini servono il dipendente e le date della fase.</p>;
  if (q.isError)
    return (
      <button type="button" className="text-primary" onClick={() => void q.refetch()}>
        Cedolini non disponibili · Riprova
      </button>
    );
  if (!q.data) return <p role="status">Verifica cedolini…</p>;
  return (
    <section>
      <h4 className="font-semibold">Cedolini dei mesi della fase</h4>
      <dl className="my-2 max-h-48 divide-y overflow-auto rounded-md border">
        {mesiPaga(dal!, al!, q.data).map((m) => (
          <div key={m.periodo} className="flex items-center justify-between gap-3 p-3">
            <dt>{m.periodo}</dt>
            {m.netto != null && <dd className="tabular-nums">Netto {euro(m.netto)}</dd>}
            <dd className={m.stato === "Pagato" ? "font-semibold text-emerald-700" : ""}>
              {m.stato}
              {m.data && " il " + m.data}
            </dd>
          </div>
        ))}
      </dl>
      <p className="text-xs text-muted-foreground">
        Lo stato riguarda l’intero mese del dipendente. Il pagamento non aggiunge costi alle ore di questa
        commessa.
      </p>
    </section>
  );
}

type Props = {
  fonti: ReturnType<typeof useCostoPrevistoCommessa>["fonti"];
  totale: number;
  personale: number;
  verifiche?: ReturnType<typeof verificaPersonale>;
  mostraCedolini: boolean;
};
export function OperaiConto({ fonti, totale, personale, verifiche, mostraCedolini }: Props) {
  const t = useT();
  const [id, setId] = useState<string | null>(null);
  const dati = operaiConto(fonti.allAssignments, fonti.phases, totale, personale);
  const attivo = dati.righe.find((r) => r.id === id);
  const budgetOre = dati.righe.some(r=>r.budget==null) ? null : dati.righe.reduce((s,r)=>s+Math.round((r.budget??0)*100),0)/100;
  if (!dati.righe.length && !totale && !personale && !verifiche?.length) return <p className="text-xs text-muted-foreground">Nessun operaio o costo interno registrato.</p>;
  return (
    <div className="space-y-2 text-xs">
      {mostraCedolini && dati.righe.length > 0 && <p className="text-muted-foreground">Apri un operaio per vedere ore, costi e stato dei cedolini mensili.</p>}
      {dati.righe.length > 0 && (
        <div className="max-h-80 overflow-auto rounded-lg border bg-background">
          <table aria-label="Operai per fase" className="w-full whitespace-nowrap text-right tabular-nums">
            <thead className="sticky top-0 z-10 bg-muted text-muted-foreground">
              <tr>
                {[
                  "Operaio",
                  "Fase",
                  "Ore pianificate",
                  "Ore registrate",
                  "Δ ore",
                  "Costo medio / h",
                  "Budget",
                  "Costo ad oggi",
                  "Δ costo",
                ].map((t, i) => (
                  <th
                    className={
                      i === 0 ? "sticky left-0 bg-muted p-2 text-left" : i < 2 ? "p-2 text-left" : "p-2 text-right"
                    }
                    key={t}
                  >
                    {t}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {dati.righe.map((r) => (
                <tr key={r.id} className="border-t hover:bg-muted/30">
                  <th scope="row" className="sticky left-0 bg-background p-2 text-left">
                    <button
                      type="button"
                      aria-haspopup="dialog"
                      className="max-w-40 truncate align-middle text-primary hover:underline"
                      title={r.nome}
                      onClick={() => setId(r.id)}
                    >
                      {r.nome}
                    </button>
                  </th>
                  <td className="p-2 text-left">
                    <button
                      type="button"
                      aria-haspopup="dialog"
                      className="hover:text-primary hover:underline"
                      onClick={() => setId(r.id)}
                    >
                      {r.fase}
                    </button>
                  </td>
                  <td className="p-2">{ore(r.piano)}</td>
                  <td className="p-2">{ore(r.ore)}</td>
                  <td className="p-2">{delta(r.delta)}</td>
                  <td className="p-2">{r.media == null ? "—" : euro(r.media)}</td>
                  <td className="p-2">{r.budget == null ? "—" : euro(r.budget)}</td>
                  <td className="p-2 font-semibold">{r.daVerificare ? "Da verificare" : euro(r.costo)}</td>
                  <td className="p-2">{r.daVerificare || r.budget == null ? "—" : euro(r.costo-r.budget)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot className="border-t bg-muted/40 font-semibold">
              <tr>
                <th className="p-2 text-left" colSpan={2}>
                  Totale assegnazioni
                </th>
                <td className="p-2">{ore(dati.piano)}</td>
                <td className="p-2">{ore(dati.ore)}</td>
                <td className="p-2">{delta(dati.delta)}</td>
                <td />
                <td className="p-2">{budgetOre == null ? "—" : euro(budgetOre)}</td>
                <td className="p-2">{euro(dati.costo)}</td>
                <td className="p-2">{budgetOre == null || dati.righe.some(r=>r.daVerificare) ? "—" : euro(dati.costo-budgetOre)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}
      {(personale !== 0 || !!verifiche?.length) && (
        <div>
          <p className="font-semibold">Altri costi imputati al personale · {euro(personale)}</p>
          <ul className="divide-y">
            {verifiche?.map((q, i) => (
              <li className="flex flex-wrap justify-between gap-2 py-2" key={q.id + "-" + i}>
                <span>
                  {q.conto || "Personale"} · {q.nomeFase} · {q.mese ?? "Mese non indicato"} · Rif.{" "}
                  {q.id.slice(0, 8)}
                </span>
                <span className={q.verifica ? "text-amber-800" : ""}>
                  {q.esito} · {euro(q.importo)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {dati.differenza !== 0 && (
        <p role="alert" className="text-amber-800">
          Differenza da riconciliare con la manodopera · {euro(dati.differenza)}
        </p>
      )}
      {attivo && (
        <Dialog
          open
          onOpenChange={(v) => {
            if (!v) setId(null);
          }}
        >
          <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-xl">
            <DialogHeader>
              <DialogTitle>{attivo.nome}</DialogTitle>
              <DialogDescription>{attivo.fase} · Manodopera interna</DialogDescription>
            </DialogHeader>
            <dl className="grid grid-cols-2 gap-3 rounded-lg bg-muted/40 p-4 text-sm sm:grid-cols-3">
              {[
                ["Ore pianificate", ore(attivo.piano)],
                ["Ore registrate", ore(attivo.ore)],
                ["Scarto ore", delta(attivo.delta)],
                ["Costo previsto", euro(attivo.budget)],
                ["Costo medio / h", attivo.media == null ? "—" : euro(attivo.media)],
                ["Costo ad oggi", attivo.daVerificare ? "Da verificare" : euro(attivo.costo)],
              ].map(([label, val]) => (
                <div key={label}>
                  <dt className="text-xs text-muted-foreground">{label}</dt>
                  <dd className="font-semibold tabular-nums">{val}</dd>
                </div>
              ))}
            </dl>
            {attivo.piano == null && (
              <p className="text-sm text-muted-foreground">{t("Ore pianificate assenti. Lo scarto resta indeterminato.")}</p>
            )}
            {attivo.daVerificare && (
              <p role="alert" className="text-sm text-amber-800 dark:text-amber-300">
                {t("Verifica le ore e il costo del periodo. Il totale non comprende il costo di queste ore.")}
              </p>
            )}
            {mostraCedolini && <Cedolini r={attivo} />}
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
