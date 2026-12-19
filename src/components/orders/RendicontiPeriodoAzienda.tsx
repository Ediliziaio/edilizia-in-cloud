/**
 * Commesse → Rapportini → Rendiconti → Da fatturare: il rendiconto di periodo (quello che somma i
 * giornalieri e diventa la fattura) senza entrare in una commessa. In alto i committenti con qualcosa
 * da fatturare; sotto, per quello scelto, `SalAppalto` su tutte le sue commesse.
 */
import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import SalAppalto from "@/components/orders/SalAppalto";
import { RendicontoGiornalieroEditor } from "@/components/orders/RendicontoGiornalieroEditor";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { supabase } from "@/integrations/supabase/client";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { formatCurrency } from "@/lib/formatters";
import { messaggioErrore } from "@/lib/messaggioErrore";
import { cn } from "@/lib/utils";
import { elencoRendicontiAzienda } from "@/lib/rendiconti/rendicontiAzienda";
import { riassuntoTestata } from "@/lib/rendiconti/rendicontiGiornalieri";
import { committentiDaFatturare } from "@/lib/rendiconti/periodoAzienda";

const giornoIT = (iso: string | null) => {
  if (!iso) return "";
  const [a, m, g] = iso.split("-");
  return g && m && a ? `${g}/${m}/${a.slice(2)}` : iso;
};

export default function RendicontiPeriodoAzienda() {
  const tr = useT();
  const qc = useQueryClient();
  const { effectiveCompany } = useAuth();
  const companyId = effectiveCompany?.id;
  const { canViewOrderAmounts, canEditOrders } = usePermissions();
  const [scelto, setScelto] = useState<string | null>(null);
  const [aperto, setAperto] = useState<{ id: string; orderId: string } | null>(null);
  const [tutte, setTutte] = useState(false);
  // 19/12/2026 (Impresa Vulcano): un committente con più commesse (Techbau: Alessandria, San Pietro
  // Mosezzo…) vuole un rendiconto per ogni commessa, non uno solo con tutto dentro. Si sceglie qui.
  const [modo, setModo] = useState<"commessa" | "unico" | null>(null);
  const [commessa, setCommessa] = useState<string | null>(null);

  // La chiave comincia con «appalto-rendiconto»: quando SalAppalto compone o collega, si ricarica da sola.
  const lettura = useQuery({
    queryKey: ["appalto-rendiconto", "azienda-giornalieri", companyId],
    enabled: !!companyId && canViewOrderAmounts,
    queryFn: () => elencoRendicontiAzienda(companyId!, null, null),
    staleTime: 0,
    refetchOnMount: "always",
  });
  const aperti = useQuery({
    queryKey: ["appalto-sal", "aperti-azienda", companyId],
    enabled: !!companyId && canViewOrderAmounts,
    queryFn: async () => {
      const db = supabase as unknown as { from: (t: string) => { select: (c: string) => { eq: (c: string, v: string) => { neq: (c: string, v: string) => PromiseLike<{ data: Array<{ committente_id: string | null }> | null; error: unknown }> } } } };
      const { data, error } = await db.from("appalto_sal").select("committente_id, stato")
        .eq("company_id", companyId!).neq("stato", "fatturato");
      if (error) throw error;
      const m = new Map<string, number>();
      for (const s of data ?? []) if (s.committente_id) m.set(s.committente_id, (m.get(s.committente_id) ?? 0) + 1);
      return m;
    },
    staleTime: 0,
    refetchOnMount: "always",
  });

  // Il riepilogo «per committente» degli altri elenchi vive sotto ["rendiconti-azienda"]: si tiene allineato.
  useEffect(() => { void qc.invalidateQueries({ queryKey: ["rendiconti-azienda"] }); }, [qc, lettura.dataUpdatedAt, aperti.dataUpdatedAt]);

  const righe = useMemo(
    () => committentiDaFatturare(lettura.data ?? [], aperti.data ?? new Map()),
    [lettura.data, aperti.data],
  );

  if (!canViewOrderAmounts) {
    return <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
      {tr("I rendiconti hanno i prezzi: per vederli serve il permesso «Venduto e importi». Chiedilo al titolare.")}
    </p>;
  }
  if (lettura.isLoading || aperti.isLoading) return <Skeleton className="h-64 w-full rounded-xl" />;
  const errore = lettura.error ?? aperti.error;
  if (errore) {
    return <div role="alert" className="flex flex-wrap items-center gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
      {messaggioErrore(errore, tr("Elenco non caricato"))}
      <Button size="sm" variant="outline" onClick={() => { void lettura.refetch(); void aperti.refetch(); }}>{tr("Riprova")}</Button>
    </div>;
  }

  const attivo = righe.find((x) => x.chiave === scelto) ?? null;
  const totale = righe.reduce((s, x) => s + x.importo, 0);

  return (
    <div className="space-y-3">
      <p className="text-xs text-slate-600">
        {tr("Le giornate confermate non si fatturano una per una: si raccolgono in un rendiconto di periodo, che poi diventa la fattura. Qui vedi chi ne ha in attesa, cosa ci finirà dentro e lo componi.")}
      </p>
      <dl className="flex flex-wrap items-baseline gap-x-6 gap-y-1 text-xs">
        <div className="flex items-baseline gap-1.5"><dt className="text-slate-500">{tr("Committenti da fatturare")}</dt><dd className="font-semibold tabular-nums text-slate-900">{righe.filter((x) => x.giornate > 0).length}</dd></div>
        <div className="flex items-baseline gap-1.5"><dt className="text-slate-500">{tr("Giornate in attesa")}</dt><dd className="font-semibold tabular-nums text-slate-900">{righe.reduce((s, x) => s + x.giornate, 0)}</dd></div>
        <div className="flex items-baseline gap-1.5"><dt className="text-slate-500">{tr("Valgono")}</dt><dd className="font-semibold tabular-nums text-slate-900">{formatCurrency(totale)}</dd></div>
      </dl>

      {righe.length === 0 ? (
        <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">{tr("Niente da fatturare: nessuna giornata confermata in attesa e nessun rendiconto di periodo aperto.")}</p>
      ) : (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <p className="border-b border-slate-100 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-900">
            <span className="mr-1.5 inline-flex h-4 w-4 items-center justify-center rounded-full bg-slate-900 text-[10px] font-bold text-white">1</span>
            {tr("Scegli il committente")}
          </p>
          <table className="w-full text-xs">
            <caption className="sr-only">{tr("Committenti con giornate da fatturare")}</caption>
            <thead className="text-left text-slate-500">
              <tr>
                <th scope="col" className="px-3 py-2 font-medium">{tr("Committente")}</th>
                <th scope="col" className="px-3 py-2 text-right font-medium">{tr("Giornate in attesa")}</th>
                <th scope="col" className="px-3 py-2 text-right font-medium">{tr("Valgono")}</th>
                <th scope="col" className="px-3 py-2 font-medium">{tr("Dal primo all'ultimo giorno")}</th>
                <th scope="col" className="px-3 py-2 text-right font-medium">{tr("Rendiconti già aperti")}</th>
                <th scope="col" className="px-3 py-2" />
              </tr>
            </thead>
            <tbody>
              {righe.map((x) => (
                <tr key={x.chiave}
                  className={cn("border-t border-slate-100", x.committenteId && "hover:bg-slate-50", scelto === x.chiave && "bg-slate-100")}>
                  <td className="px-3 py-2 font-medium text-slate-900">
                    {x.committenteId
                      ? <button type="button" className="text-left underline-offset-2 hover:underline" aria-pressed={scelto === x.chiave}
                          onClick={() => { setScelto(x.chiave === scelto ? null : x.chiave); setTutte(false); setModo(null); setCommessa(null); }}>{x.nome}</button>
                      : <span title={tr("Senza scheda cliente: non si può comporre il rendiconto di periodo")}>{x.nome}</span>}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">{x.giornate}</td>
                  <td className="px-3 py-2 text-right font-semibold tabular-nums">{formatCurrency(x.importo)}</td>
                  <td className="px-3 py-2 tabular-nums text-slate-600">{x.primaData ? `${giornoIT(x.primaData)} – ${giornoIT(x.ultimaData)}` : "—"}</td>
                  <td className={cn("px-3 py-2 text-right tabular-nums", x.aperti > 0 && "font-semibold text-amber-700")}>{x.aperti}</td>
                  <td className="px-3 py-2 text-right">
                    {x.committenteId
                      ? <button type="button" aria-pressed={scelto === x.chiave} onClick={() => { setScelto(x.chiave === scelto ? null : x.chiave); setTutte(false); setModo(null); setCommessa(null); }}
                          className={cn("rounded px-1.5 py-0.5 text-[10px] font-medium", scelto === x.chiave ? "bg-slate-900 text-white" : "text-slate-500 hover:text-slate-900 hover:underline")}>{scelto === x.chiave ? tr("Scelto") : tr("Scegli")}</button>
                      : <span className="text-[10px] text-slate-400">{tr("Senza scheda")}</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {attivo?.committenteId && attivo.inAttesa.length > 0 && (() => {
        const visibili = tutte ? attivo.inAttesa : attivo.inAttesa.slice(0, 20);
        const senzaPrezzo = attivo.inAttesa.filter((r) => r.senza_prezzo > 0).length;
        return (
          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <div className="flex flex-wrap items-baseline gap-x-5 gap-y-1 border-b border-slate-100 bg-slate-50 px-3 py-2 text-xs">
              <span className="font-semibold text-slate-900">
                <span className="mr-1.5 inline-flex h-4 w-4 items-center justify-center rounded-full bg-slate-900 text-[10px] font-bold text-white">2</span>
                {tr("Controlla le giornate che ci finiranno dentro")}
              </span>
              <span className="text-slate-500">{tr("Giornate")} <b className="tabular-nums text-slate-900">{attivo.giornate}</b></span>
              <span className="tabular-nums text-slate-500">{giornoIT(attivo.primaData)} – {giornoIT(attivo.ultimaData)}</span>
              <span className="text-slate-500">{tr("Totale")} <b className="tabular-nums text-slate-900">{formatCurrency(attivo.importo)}</b></span>
              {senzaPrezzo > 0 && <span className="font-medium text-amber-700">{tr("Con righe senza prezzo")}: {senzaPrezzo}</span>}
            </div>
            <table className="w-full text-xs">
              <thead className="text-left text-slate-500">
                <tr>
                  <th className="px-3 py-2 font-medium">{tr("Giorno")}</th>
                  <th className="px-3 py-2 font-medium">{tr("N.")}</th>
                  <th className="px-3 py-2 font-medium">{tr("Commessa")}</th>
                  <th className="px-3 py-2 font-medium">{tr("Contenuto")}</th>
                  <th className="px-3 py-2 text-right font-medium">{tr("Righe")}</th>
                  <th className="px-3 py-2 text-right font-medium">{tr("Totale")}</th>
                  <th className="px-3 py-2" />
                </tr>
              </thead>
              <tbody>
                {visibili.map((r) => (
                  <tr key={r.id} className={cn("border-t border-slate-100", r.senza_prezzo > 0 && "bg-amber-50/60")}>
                    <td className="px-3 py-2 tabular-nums">{giornoIT(r.data)}</td>
                    <td className="px-3 py-2 tabular-nums text-slate-600">{r.numero ?? "—"}</td>
                    <td className="px-3 py-2">{r.commessa_codice ? `${r.commessa_codice} · ` : ""}{r.commessa_nome}</td>
                    <td className="px-3 py-2 text-slate-600">{riassuntoTestata(r, tr)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">
                      {r.righe}
                      {r.senza_prezzo > 0 && <span className="ml-1 text-amber-700" title={tr("Righe senza prezzo: entrano nel rendiconto a zero")}>({r.senza_prezzo} {tr("senza prezzo")})</span>}
                    </td>
                    <td className="px-3 py-2 text-right font-semibold tabular-nums">{formatCurrency(Number(r.totale) || 0)}</td>
                    <td className="px-3 py-2 text-right">
                      <Button size="sm" variant="ghost" className="h-6 px-2 text-xs" onClick={() => setAperto({ id: r.id, orderId: r.order_id })}>{tr("Apri")}</Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {attivo.inAttesa.length > 20 && (
              <div className="border-t border-slate-100 px-3 py-2 text-center">
                <Button size="sm" variant="ghost" className="h-6 text-xs" onClick={() => setTutte((v) => !v)}>
                  {tutte ? tr("Mostra solo le prime 20") : `${tr("Vedi tutte")} (${attivo.inAttesa.length})`}
                </Button>
              </div>
            )}
          </div>
        );
      })()}

      {aperto && (
        <RendicontoGiornalieroEditor key={aperto.id} orderId={aperto.orderId} rendicontoId={aperto.id} puoModificare={canEditOrders}
          onClose={() => {
            setAperto(null);
            for (const k of ["appalto-rendiconto", "appalto-sal", "rendiconti-azienda"]) void qc.invalidateQueries({ queryKey: [k] });
          }} />
      )}

      {attivo?.committenteId ? (() => {
        const perCommessa = new Map<string, { id: string; nome: string; giornate: number; importo: number }>();
        for (const r of attivo.inAttesa) {
          const c = perCommessa.get(r.order_id) ?? { id: r.order_id, nome: [r.commessa_codice, r.commessa_nome].filter(Boolean).join(" · ") || r.order_id, giornate: 0, importo: 0 };
          c.giornate += 1; c.importo += Number(r.totale) || 0;
          perCommessa.set(r.order_id, c);
        }
        const commesse = [...perCommessa.values()].sort((a, b) => a.nome.localeCompare(b.nome));
        const modoAttivo = modo ?? (commesse.length > 1 ? "commessa" : "unico");
        const sceltaCommessa = commesse.find((c) => c.id === commessa) ?? commesse[0] ?? null;
        return (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <p className="border-b border-slate-100 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-900">
            <span className="mr-1.5 inline-flex h-4 w-4 items-center justify-center rounded-full bg-slate-900 text-[10px] font-bold text-white">3</span>
            {tr("Componi il rendiconto di {nome} e mandalo", { nome: attivo.nome })}
          </p>
          <div className="flex flex-wrap items-center gap-2 px-3 pt-2 text-xs">
            <div role="group" aria-label={tr("Come dividere il rendiconto")} className="flex gap-1 rounded-lg bg-slate-100 p-0.5">
              {([["commessa", tr("Un rendiconto per commessa")], ["unico", tr("Uno unico per tutte le commesse")]] as const).map(([id, etichetta]) => (
                <button key={id} type="button" aria-pressed={modoAttivo === id} onClick={() => setModo(id)}
                  className={cn("rounded-md px-2.5 py-1", modoAttivo === id ? "bg-white font-semibold text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-900")}>{etichetta}</button>
              ))}
            </div>
            {modoAttivo === "commessa" && commesse.length > 0 && (
              <label className="flex min-w-0 items-center gap-2">
                <span className="text-slate-500">{tr("Commessa")}</span>
                <select className="h-8 min-w-0 max-w-[28rem] rounded-md border border-slate-200 bg-white px-2 text-xs" value={sceltaCommessa?.id ?? ""}
                  onChange={(e) => setCommessa(e.target.value)}>
                  {commesse.map((c) => <option key={c.id} value={c.id}>{c.nome} · {c.giornate} · {formatCurrency(c.importo)}</option>)}
                </select>
              </label>
            )}
          </div>
          <p className="px-3 pt-2 text-xs text-slate-600">
            {modoAttivo === "commessa"
              ? tr("«Prepara» raccoglie le giornate della sola commessa scelta: ogni commessa ha il suo rendiconto, numerato, da mandare e fatturare. Fatta una, scegli la successiva.")
              : tr("«Componi» raccoglie le giornate del periodo che scegli in un unico documento. Da lì lo mandi al committente e lo colleghi alla fattura.")}
          </p>
          <div className="p-2">
            {modoAttivo === "commessa" && sceltaCommessa ? (
              <SalAppalto
                key={`${attivo.committenteId}-${sceltaCommessa.id}`}
                committenteId={attivo.committenteId}
                orderId={sceltaCommessa.id}
                puoModificare={canEditOrders}
                vedeImporti={canViewOrderAmounts}
                senzaCornice
              />
            ) : (
              <SalAppalto
                key={attivo.committenteId}
                committenteId={attivo.committenteId}
                puoModificare={canEditOrders}
                vedeImporti={canViewOrderAmounts}
                senzaCornice
              />
            )}
          </div>
        </div>
        );
      })() : righe.length > 0 ? (
        <p className="rounded-xl border border-dashed border-slate-300 px-4 py-6 text-center text-xs text-slate-500">
          {tr("Scegli un committente qui sopra: vedrai le sue giornate in attesa e potrai comporre il rendiconto da fatturare.")}
        </p>
      ) : null}
    </div>
  );
}
