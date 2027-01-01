import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { TrendingUp, TriangleAlert } from "lucide-react";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";
import { formatCurrency } from "@/lib/formatters";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { supabase } from "@/integrations/supabase/client";
import { useStimeAFinire } from "@/hooks/useStimeAFinire";
import { useCompanyStructure } from "@/hooks/controlloGestione/useCompanyStructure";
import { strutturaResidua } from "@/lib/controlloGestione/strutturaCommessa";
import type { Fotografia } from "@/hooks/useFotografiaConto";
import { riconcilia } from "@/lib/orders/consumoAcquisto";
import { residuoSubappaltiNetto } from "@/lib/orders/quadroPagamenti";
import { flussiCommessa, proietta, simulaMargine } from "@/lib/orders/proiezioneCommessa";
import { useConsumiOrdine } from "@/hooks/useConsumiOrdine";

export interface ContestoProiezione {
  azienda: string;
  inizio: string | null;
  fine: string | null;
  cassa: boolean;
}

interface Props extends ContestoProiezione {
  ordine: string;
  ambito: string;
  foto: Fotografia;
  avanzamento: number | null;
  ricavo: number;
  registrati: number;
  budget: number | null;
  saldo: number | null;
  consumi: boolean;
  parziale: boolean;
}

function Storico({ azienda, ordine, ambito }: Pick<Props, "azienda" | "ordine" | "ambito">) {
  const t = useT();
  const q = useQuery({
    queryKey: ["commessa-margini-settimana", azienda, ordine, ambito],
    staleTime: 60_000, gcTime: 0, retry: 1,
    queryFn: async ({ signal }) => {
      const { data, error } = await supabase.rpc("commessa_margini_settimanali" as never,
        { p_company: azienda, p_order: ordine } as never).setHeader("x-azienda-scheda", azienda).abortSignal(signal);
      if (error) throw error;
      return data as unknown as {giorno: string; margine: number | null}[];
    },
  });
  if (q.isError) return <Button variant="outline" type="button" onClick={() => void q.refetch()}>{t("Storico")} · {t("Riprova")}</Button>;
  if (q.isPending) return <p role="status">{t("Aggiornamento in corso…")}</p>;
  return <div>
    <p className="text-muted-foreground">{t("Contratto meno costi e impegni")}</p>
    {!q.data.length && <p>{t("Nessun dato")}</p>}
    <dl className="grid gap-x-5 sm:grid-cols-2 lg:grid-cols-3">{q.data.map(r =>
      <div key={r.giorno} className="flex items-center justify-between gap-2 border-b py-2">
        <dt>{new Date(r.giorno + "T12:00:00").toLocaleDateString(intlCampo())}</dt>
        <dd className="font-medium tabular-nums">{r.margine == null ? "—" : formatCurrency(r.margine)}</dd>
      </div>)}</dl>
  </div>;
}

const iniziali = { ricavi: "", costi: "", risparmio: "", ritardo: "" };
const leggi = (s: string) => /^\d{1,10}([.,]\d{1,2})?$/.test(s) ? Number(s.replace(",", ".")) : s === "" ? 0 : NaN;
const euro = (n: number | null) => n == null ? "—" : formatCurrency(n);

export function ProiezioneCommessa(p: Props) {
  const t = useT();
  const [aperto, apri] = useState(false);
  const [input, imposta] = useState(iniziali);
  const [storico, mostra] = useState(false);
  const { acquisti, quadro } = p.foto;
  const struttura = useCompanyStructure(true);
  const dati = struttura.isSuccess && !struttura.isFetching ? struttura.data : null;
  const maturata = dati?.storico?.perOrdine.get(p.ordine)?.totale ?? null;
  const futura = strutturaResidua(p.inizio, p.fine, dati?.today ?? "", dati?.monthlyPerActiveOrder ?? null, p.avanzamento === 100);
  const quota = maturata == null || futura == null ? null : Math.round((maturata + futura) * 100) / 100;
  const { attivo, lettura } = useConsumiOrdine(p.ordine, p.consumi && acquisti.dettaglio.length > 0 && !acquisti.rientri);
  const fonti = attivo && lettura.isSuccess && !lettura.isFetching && !lettura.isPaused ? lettura.data : null;
  // Se manca anche una sola attribuzione, lascia visibile solo la base registrata.
  const rettifica = !acquisti.dettaglio.length || p.avanzamento === 100 ? null : acquisti.dettaglio.reduce<number | null>((somma,o) => {
    if (somma == null || !fonti) return null;
    const r = riconcilia(o, fonti);
    return r ? somma + r.consumato - o.registrato : null;
  }, 0);
  const stime = useStimeAFinire(p.ordine);
  const libere = stime.data?.companyId === p.azienda && stime.isSuccess && !stime.isFetching
    ? Object.values(stime.data.stime).reduce((somma,n) => somma + n, 0) : null;
  const stima = libere == null ? null : proietta({ ricavo: p.ricavo, registrati: p.registrati, progresso: p.avanzamento,
    libero: libere, ordini: acquisti.impegno, subappalti: residuoSubappaltiNetto(quadro.uscite), struttura: quota, budget: p.budget, rettifica });
  const base = stima?.dopo ?? stima?.diretto ?? null;
  const risparmio = leggi(input.risparmio);
  const simulato = base == null || !stima || risparmio > stima.comprimibile
    ? null : simulaMargine(base, leggi(input.ricavi), leggi(input.costi), risparmio);
  const saldo = p.cassa ? p.saldo : null;
  const flussi = saldo == null ? null : flussiCommessa(quadro, saldo);
  const scenario = saldo == null ? null : flussiCommessa(quadro, saldo, leggi(input.ritardo));
  const rischio = stima?.perdita || !!flussi?.fabbisogno;
  const campi = [["ricavi",t("Ricavi")],["costi",t("Costi")],["risparmio",t("Risparmio")],["ritardo",t("Ritardo incassi")]] as const;
  const parziale = p.parziale || p.budget == null || quota == null ||
    (rettifica == null && acquisti.dettaglio.length > 0 && p.avanzamento !== 100) || !!dati?.storico?.esclusi;
  return <section className="mt-3 min-w-0 border-t pt-3 text-sm">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex flex-wrap items-center gap-2 font-semibold">
        {rischio ? <TriangleAlert className="size-4 text-amber-600" aria-hidden /> : <TrendingUp className="size-4" aria-hidden />}
        {t("Previsione a fine lavori")}
        {stima && <span className={stima.perdita ? "text-red-700 dark:text-red-300" : "text-primary"}>≈ {euro(base)} · {stima.dopo == null ? t("Margine diretto") : t("Dopo struttura")}</span>}
      </div>
      <Button type="button" variant="outline" size="sm" aria-expanded={aperto} onClick={() => apri(!aperto)}>{t("Simulazione")} · {t("Storico")}</Button>
    </div>
    <div role="status" className="mt-1 flex flex-wrap gap-x-4 text-xs leading-6">
      {stima?.perdita && <b className="text-red-700 dark:text-red-300">{t("Rischio di perdita")}</b>}
      {stima?.sforamento && <span>{t("Oltre il budget")} · {euro(stima.costo - p.budget!)}</span>}
      {!!flussi?.fabbisogno && <b className="text-red-700 dark:text-red-300">{t("Fabbisogno")} · 90 {t("giorni")} · {euro(flussi.fabbisogno)}</b>}
      {stima?.margineConsumo != null && <span>{t("Margine sui consumi")} ≈ {euro(stima.margineConsumo)}</span>}
      {libere == null ? stime.isPending || stime.isFetching
        ? <span>{t("Aggiornamento in corso…")}</span>
        : <button type="button" className="underline" onClick={() => void stime.refetch()}>{t("Stime non disponibili. Previsione sospesa.")} {t("Riprova")}</button>
        : (!stima || parziale) && <span className="text-muted-foreground">{stima ? t("Dati parziali") : t("Verifica i dati economici")}</span>}
    </div>
    {aperto && <div className="mt-2 space-y-4 rounded-lg bg-muted/40 p-3">
      {stima && <>
        <p className="text-xs text-muted-foreground">{p.avanzamento !== 100 && <>{t("Proiezione al ritmo attuale, con budget e impegni come minimo")} · </>}{rettifica == null ? t("Costi registrati") : t("Consumo")} · {t("Senza IVA")}</p>
        <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {([[t("Costo finale"),stima.costo],[t("Margine diretto"),stima.diretto],[t("Struttura"),quota],[t("Dopo struttura"),stima.dopo]] as const).map(([label,n]) =>
            <div key={label}><dt className="text-xs text-muted-foreground">{label}</dt><dd className="break-words font-semibold tabular-nums">{euro(n)}</dd></div>)}
        </dl>
        <p className="text-xs">{t("Costi a finire")} ≈ {euro(stima.costo - p.registrati)} · {t("Risparmio")} ≤ {euro(stima.comprimibile)}</p>
      </>}
      {(stima || flussi) && <fieldset className="space-y-2">
        <legend className="font-medium">{t("Simulazione")} · {t("Variazioni")}</legend>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {campi.map(([id,nome]) => (id === "ritardo" ? !!flussi : !!stima) && <label key={id} className="text-xs">{nome} ({id === "ritardo" ? t("giorni") : "€"})
            <Input className="mt-1 bg-background" inputMode={id === "ritardo" ? "numeric" : "decimal"} value={input[id]} placeholder="0"
              onChange={ev => imposta({...input,[id]:ev.target.value})} />
          </label>)}
        </div>
        <div className="flex flex-wrap items-center gap-3" aria-live="polite">
          {stima && <b className={simulato != null && simulato < 0 ? "text-red-700 dark:text-red-300" : ""}>{stima.dopo == null ? t("Margine diretto") : t("Dopo struttura")} · {simulato == null ? t("Importo non valido") : euro(simulato)}</b>}
          <Button type="button" variant="ghost" size="sm" onClick={() => imposta(iniziali)}>{t("Azzera")}</Button>
        </div>
        <p className="text-xs text-muted-foreground">{t("Stai simulando: le stime scritte qui non sono salvate.")}</p>
      </fieldset>}
      {flussi && <div>
        <b>{t("Cassa")} · {t("Scadenze")}</b>
        <div className="grid gap-2 py-2 sm:grid-cols-3">{flussi.saldi.map((n,i) => <div key={i} className="flex flex-wrap items-baseline justify-between gap-1 rounded-md border bg-card p-2 sm:block">
          <div className="text-xs">{(i+1)*30} {t("giorni")}</div><b className={n<0?"text-red-700 dark:text-red-300":""}>{euro(n)}</b>
          {!!input.ritardo && <p>{t("Simulazione")} · {scenario ? euro(scenario.saldi[i]) : t("Importo non valido")}</p>}
        </div>)}</div>
        {scenario && !!input.ritardo && <p>{t("Fabbisogno")} · {t("Simulazione")} · {euro(scenario.fabbisogno)}</p>}
        <p className="text-xs text-muted-foreground">{t("Esclusi incassi scaduti o senza data")} · {euro(flussi.incerti)} · {t("Uscite")} · {t("Senza data")} · {euro(flussi.daDatare)}</p>
      </div>}
      <details onToggle={ev => mostra(ev.currentTarget.open)}>
        <summary className="cursor-pointer py-2 font-medium">{t("Storico settimanale")}</summary>
        {storico && <Storico azienda={p.azienda} ordine={p.ordine} ambito={p.ambito} />}
      </details>
    </div>}
  </section>;
}
