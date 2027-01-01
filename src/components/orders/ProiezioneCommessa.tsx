import { useId, type ReactNode } from "react";
import { campiVuoti as iniziali, useProvaCommessa } from "@/hooks/useProvaCommessa";
import { useQuery } from "@tanstack/react-query";
import { Calculator, ChartNoAxesCombined, ChevronDown, RotateCcw, SlidersHorizontal, TrendingUp, Wallet } from "lucide-react";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";
import { formatCurrency } from "@/lib/formatters";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { NotaRiquadro, RiquadroNumero } from "./RiquadroNumero";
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
  sessione?: ReturnType<typeof useProvaCommessa>;
  maturato?: ReactNode;
  azioni?: ReactNode;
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

const leggi = (s: string) => /^\d{1,10}([.,]\d{1,2})?$/.test(s) ? Number(s.replace(",", ".")) : s === "" ? 0 : NaN;
const euro = (n: number | null) => n == null ? "—" : formatCurrency(n);

export function ProiezioneCommessa(p: Props) {
  const t = useT();
  const locale = useProvaCommessa();
  const [{input, aperto, dialogo, scheda}, aggiorna] = p.sessione ?? locale;
  const imposta = (valori: typeof iniziali) => aggiorna(s => ({...s, input: valori}));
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
  const parziale = p.parziale || p.budget == null || quota == null ||
    (rettifica == null && acquisti.dettaglio.length > 0 && p.avanzamento !== 100) || !!dati?.storico?.esclusi;
  const titoloMargine = stima?.dopo == null ? t("Margine diretto") : t("Dopo struttura");
  const tono = (n: number | null) => n != null && n < 0 ? "text-red-700 dark:text-red-300" : undefined;
  const campo = (id: keyof typeof iniziali, nome: string) => (
    <label className="block min-w-0 text-xs font-medium">
      {nome}
      <span className="relative mt-1 block">
        <Input className="h-10 bg-background pe-14 tabular-nums" inputMode={id === "ritardo" ? "numeric" : "decimal"}
          value={input[id]} placeholder="0" onChange={ev => imposta({...input,[id]:ev.target.value})} />
        <span className="pointer-events-none absolute end-3 top-1/2 -translate-y-1/2 text-muted-foreground">{id === "ritardo" ? t("giorni") : "€"}</span>
      </span>
    </label>
  );
  const azzera = (cassa: boolean) => (
    <Button type="button" variant="ghost" size="sm" className="h-8 gap-1.5 px-2 text-xs"
      onClick={() => imposta(cassa ? {...input,ritardo:""} : {...iniziali,ritardo:input.ritardo})}>
      <RotateCcw className="size-3.5" aria-hidden />{t("Azzera")}
    </Button>
  );
  const differenza = simulato != null && base != null ? Math.round((simulato - base) * 100) / 100 : null;
  const attiva = scheda === "storico" || (scheda === "cassa" && flussi) || (scheda === "margine" && stima)
    ? scheda : stima ? "margine" : flussi ? "cassa" : "storico";
  const id = useId();
  return <Dialog open={dialogo} onOpenChange={open => aggiorna(s => ({...s, dialogo: open, scheda: ""}))}>
    <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 pt-1.5">
      <button type="button" aria-expanded={aperto} aria-controls={id} onClick={() => aggiorna(s => ({...s, aperto: !s.aperto}))}
        className="flex min-h-9 flex-1 flex-wrap items-center gap-x-2 gap-y-1 rounded-md text-start text-xs font-semibold text-[color:var(--blu)] hover:underline">
        <span className="inline-flex items-center gap-1">
          <ChevronDown aria-hidden className={aperto ? "size-4 rotate-180" : "size-4"} />
          {t("Previsione a fine lavori")}
        </span>
        {stima?.perdita ? <strong className="rounded-md bg-red-50 px-2 py-1 text-[11px] text-red-700 dark:bg-red-950 dark:text-red-300">{t("Rischio di perdita")}</strong>
          : stima?.sforamento ? <span className="text-amber-800 dark:text-amber-300">{t("Oltre il budget")}</span>
          : !stima && !stime.isPending && !stime.isFetching ? <span>{t("Verifica i dati economici")}</span> : null}
      </button>
      <DialogTrigger asChild>
        <Button type="button" variant="outline" size="sm" className="h-9 gap-2 rounded-lg text-xs">
          <SlidersHorizontal aria-hidden className="size-3.5" />{t("Simulazione")}
        </Button>
      </DialogTrigger>
    </div>
    <div id={id} hidden={!aperto}>
      <div className="mt-2 grid gap-2 sm:grid-cols-[repeat(auto-fit,minmax(min(100%,15rem),1fr))]">
        {p.maturato}
        {stima && <div className="min-w-0">
          <RiquadroNumero icona={ChartNoAxesCombined} label={t("Previsione a fine lavori")} value={`≈ ${euro(base)}`}
            tono={tono(base)} aside={titoloMargine}>
            <NotaRiquadro>
              {stima.sforamento && p.budget != null ? <>{t("Oltre il budget")} {euro(stima.costo - p.budget)}</> : <>{t("Costo finale")} {euro(stima.costo)}</>}
              {parziale && <> · {t("Dati parziali")}</>}
            </NotaRiquadro>
          </RiquadroNumero>
        </div>}
        {stima?.margineConsumo != null && <div className="min-w-0">
          <RiquadroNumero icona={Calculator} label={t("Margine sui consumi")} value={`≈ ${euro(stima.margineConsumo)}`} tono={tono(stima.margineConsumo)}>
            <NotaRiquadro>{t("Senza IVA")}</NotaRiquadro>
          </RiquadroNumero>
        </div>}
        {!!flussi?.fabbisogno && <div className="min-w-0">
          <RiquadroNumero icona={Wallet} label={t("Fabbisogno")} value={euro(flussi.fabbisogno)} tono="text-amber-800 dark:text-amber-300">
            <NotaRiquadro>{t("Cassa")} · 90 {t("giorni")}</NotaRiquadro>
          </RiquadroNumero>
        </div>}
        {!stima && <div role="status" className="flex-1 text-xs text-muted-foreground">
          {libere != null ? t("Verifica i dati economici") : stime.isPending || stime.isFetching ? t("Aggiornamento in corso…")
            : <button type="button" className="underline" onClick={() => void stime.refetch()}>{t("Stime non disponibili. Previsione sospesa.")} {t("Riprova")}</button>}
        </div>}
      </div>
      {p.azioni}
    </div>
    <DialogContent className="sm:max-w-2xl" overlayClassName="bg-black/40">
      <DialogHeader className="text-start">
        <DialogTitle className="flex items-center gap-2 pe-6">
          <SlidersHorizontal aria-hidden className="size-5 shrink-0 text-orange-500" />{t("Simulazione")}
        </DialogTitle>
        <DialogDescription>{t("Stai simulando: le stime scritte qui non sono salvate.")}</DialogDescription>
      </DialogHeader>
      <Tabs value={attiva} onValueChange={v => aggiorna(s => ({...s, scheda: v}))}>
        <TabsList aria-label={t("Simulazione")}>
          {stima && <TabsTrigger value="margine">{t("Margine")}</TabsTrigger>}
          {flussi && <TabsTrigger value="cassa">{t("Cassa")}</TabsTrigger>}
          <TabsTrigger value="storico">{t("Storico")}</TabsTrigger>
        </TabsList>
        {stima && <TabsContent value="margine" className="mt-4 space-y-4">
          <div className="grid grid-cols-2 gap-2" aria-live="polite">
            <RiquadroNumero icona={ChartNoAxesCombined} label={t("Previsione")} value={euro(base)} tono={tono(base)}>
              <NotaRiquadro>{titoloMargine}</NotaRiquadro>
            </RiquadroNumero>
            <RiquadroNumero icona={TrendingUp} label={t("Simulazione")} value={simulato == null ? "—" : euro(simulato)}
              tono={simulato != null && simulato > 0 ? "text-emerald-700 dark:text-emerald-300" : tono(simulato)}>
              <NotaRiquadro>{differenza == null ? t("Importo non valido") : <>{t("Differenza")} {differenza > 0 ? "+" : ""}{euro(differenza)}</>}</NotaRiquadro>
            </RiquadroNumero>
          </div>
          <div>
            <div className="mb-1 flex items-center justify-between">
              <h3 className="text-sm font-semibold">{t("Variazioni")} · {t("Senza IVA")}</h3>{azzera(false)}
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {campo("ricavi",t("Ricavi"))}{campo("costi",t("Costi"))}
              <div className="col-span-2 sm:col-span-1">
                {campo("risparmio",t("Risparmio"))}
                <p className="mt-1 text-xs text-muted-foreground">{t("Risparmio")} ≤ {euro(stima.comprimibile)}</p>
              </div>
            </div>
          </div>
          <div className="border-t pt-3">
            <h3 className="mb-1 text-sm font-semibold">{t("Previsione a fine lavori")}</h3>
            <dl className="divide-y text-sm">
              {([[t("Costi a finire"),stima.costo - p.registrati],[t("Costo finale"),stima.costo],[t("Margine diretto"),stima.diretto],[t("Struttura"),quota],[t("Dopo struttura"),stima.dopo]] as const).map(([label,n]) =>
                <div key={label} className="flex flex-wrap justify-between gap-x-3 py-1.5 last:font-semibold">
                  <dt>{label}</dt><dd className={`tabular-nums ${tono(n) ?? ""}`}>{euro(n)}</dd>
                </div>)}
            </dl>
            <p className="mt-2 text-xs text-muted-foreground">{parziale && <>{t("Dati parziali")} · </>}{p.avanzamento !== 100 && <>{t("Proiezione al ritmo attuale, con budget e impegni come minimo")} · </>}{rettifica == null ? t("Costi registrati") : t("Consumo")}</p>
          </div>
        </TabsContent>}
        {flussi && <TabsContent value="cassa" className="mt-4 space-y-4">
          <div className="flex items-end gap-3"><div className="w-48">{campo("ritardo",t("Ritardo incassi"))}</div>{azzera(true)}</div>
          <table className="w-full text-right text-sm tabular-nums max-sm:text-xs">
            <thead className="text-xs text-muted-foreground"><tr>
              <th scope="col" className="py-2 text-start">{t("Scadenze")}</th><th scope="col">{t("Previsione")}</th><th scope="col">{t("Simulazione")}</th>
            </tr></thead>
            <tbody>{flussi.saldi.map((n,i) => <tr key={i} className="border-t">
              <th className="py-3 text-start font-normal" scope="row">{(i+1)*30} {t("giorni")}</th>
              <td className={tono(n)}>{euro(n)}</td><td className={tono(scenario?.saldi[i] ?? null)}>{euro(scenario?.saldi[i] ?? null)}</td>
            </tr>)}</tbody>
            <tfoot className="border-t font-semibold"><tr><th className="py-3 text-start" scope="row">{t("Fabbisogno")}</th><td>{euro(flussi.fabbisogno)}</td><td>{euro(scenario?.fabbisogno ?? null)}</td></tr></tfoot>
          </table>
          {!scenario && <p role="alert" className="text-sm text-destructive">{t("Importo non valido")}</p>}
          <p className="text-xs text-muted-foreground">{t("Esclusi incassi scaduti o senza data")} · {euro(flussi.incerti)}<br/>{t("Uscite")} · {t("Senza data")} · {euro(flussi.daDatare)}</p>
        </TabsContent>}
        <TabsContent value="storico" className="mt-4 text-sm">
          <h3 className="mb-2 font-semibold">{t("Storico settimanale")}</h3>
          <Storico azienda={p.azienda} ordine={p.ordine} ambito={p.ambito} />
        </TabsContent>
      </Tabs>
    </DialogContent>
  </Dialog>;
}
