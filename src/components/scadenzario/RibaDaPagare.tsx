import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, FileSpreadsheet, FileText, Landmark, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import type { Scadenza, ScadenzarioFilters } from "@/hooks/useScadenzario";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import { oggiIso } from "@/lib/finance/collegamentiFinanza";
import { giornoPrima } from "@/lib/finance/riepilogoPeriodoScadenzario";
import { formatCurrency } from "@/lib/formatters";
import { dataIt, generaPdf, generaXlsx, MIME_PDF, MIME_XLSX, scaricaBuffer, type MetaExport } from "@/lib/scadenzario/esportaScadenzario";
import { colonneRiba, meseRibaCorrente, perScadenza, periodoRiba, righeRiba, spostaMeseRiba, totaleRiba, type MeseRiba } from "@/lib/scadenzario/ribaFineMese";

interface Props {
  companyId: string;
  azienda?: string;
  /** La stessa lettura dell'esportazione: qui cambiano solo i filtri. */
  carica: (filtri: ScadenzarioFilters) => Promise<Scadenza[]>;
  onApri: (s: Scadenza) => void;
}

const RIBA_APERTE: ScadenzarioFilters = { direction: "uscita", soloAperte: true, metodo: "riba" };

/**
 * «Ri.Ba. da pagare» (22/12/2026): un clic e l'elenco del giro di fine mese è pronto, un altro e
 * c'è il file. Prima servivano sei passaggi (periodo personalizzato, due date, linguetta,
 * modalità, colonne, formato) e bastava saltarne uno per avere un elenco sbagliato.
 */
export function RibaDaPagare(props: Props) {
  const t = useT();
  const [aperto, setAperto] = useState(false);
  return <>
    <Button type="button" variant="outline" size="sm" className="h-8 shrink-0 gap-1.5 px-2.5 text-xs max-lg:h-10" onClick={() => setAperto(true)} aria-label={t("Ri.Ba. da pagare")}>
      <Landmark aria-hidden="true" className="h-3.5 w-3.5" /><span>Ri.Ba.<span className="max-sm:hidden"> {t("da pagare")}</span></span>
    </Button>
    <Dialog open={aperto} onOpenChange={setAperto}>
      <DialogContent className="flex max-h-[92dvh] max-w-3xl flex-col gap-3 overflow-hidden">
        <DialogHeader>
          <DialogTitle>{t("Ri.Ba. da pagare")}</DialogTitle>
          <DialogDescription>{t("Le Ri.Ba. dei fornitori di fine mese, fino al 10 del mese dopo.")}</DialogDescription>
        </DialogHeader>
        {aperto && <Contenuto {...props} />}
      </DialogContent>
    </Dialog>
  </>;
}

function Contenuto({ companyId, azienda, carica, onApri }: Props) {
  const t = useT();
  const oggi = oggiIso();
  const [mese, setMese] = useState<MeseRiba>(() => meseRibaCorrente(oggi));
  const [date, setDate] = useState(() => periodoRiba(mese));
  const [conArretrate, setConArretrate] = useState(false);
  const [inCorso, setInCorso] = useState<"xlsx" | "pdf" | null>(null);
  const { dal, al } = date;
  const dateValide = !!dal && !!al && dal <= al;

  const vai = (passo: number) => { const m = spostaMeseRiba(mese, passo); setMese(m); setDate(periodoRiba(m)); };

  const periodo = useQuery({
    queryKey: ["scadenzario", "riba-da-pagare", companyId, dal, al],
    enabled: dateValide,
    staleTime: 30_000,
    queryFn: () => carica({ ...RIBA_APERTE, dateFrom: dal, dateTo: al }),
  });
  const prima = useQuery({
    queryKey: ["scadenzario", "riba-da-pagare", companyId, "prima", dal],
    enabled: dateValide,
    staleTime: 30_000,
    // Già scadute: spostandosi avanti di un mese le scadenze future del giro in corso non sono arretrati.
    queryFn: () => carica({ ...RIBA_APERTE, dateFrom: null, dateTo: giornoPrima(dal < oggi ? dal : oggi) }),
  });

  const nelPeriodo = useMemo(() => righeRiba(periodo.data ?? [], oggi), [periodo.data, oggi]);
  const arretrate = useMemo(() => righeRiba(prima.data ?? [], oggi).filter(r => r.data && r.data < dal), [prima.data, oggi, dal]);
  const righe = useMemo(() => conArretrate ? [...arretrate, ...nelPeriodo] : nelPeriodo, [conArretrate, arretrate, nelPeriodo]);
  const gruppi = useMemo(() => perScadenza(righe), [righe]);
  const daRegistrare = righe.filter(r => r.daRegistrare).length;
  const nomeMese = new Date(mese.anno, mese.mese - 1, 1).toLocaleDateString(intlCampo(), { month: "long", year: "numeric" });

  const esporta = async (formato: "xlsx" | "pdf") => {
    if (inCorso) return;
    setInCorso(formato);
    try {
      const meta: MetaExport = {
        titolo: "Ri.Ba. da pagare", azienda, periodo: `${dataIt(dal)} - ${dataIt(al)}`, ordine: "data", dataStampa: new Date(), soloPagamenti: true,
        filtri: ["Ri.Ba. fornitori ancora da pagare", ...(conArretrate && arretrate.length ? ["comprese le scadute prima"] : [])],
      };
      const nome = `riba_da_pagare_${dal}_${al}`;
      if (formato === "xlsx") scaricaBuffer(await generaXlsx(righe, meta, colonneRiba(righe)), `${nome}.xlsx`, MIME_XLSX);
      else scaricaBuffer(await generaPdf(righe, meta, colonneRiba(righe)), `${nome}.pdf`, MIME_PDF);
      toast.success(`${righe.length} ${t("scadenze esportate")}`);
    } catch {
      toast.error(t("Errore durante l'export"));
    } finally {
      setInCorso(null);
    }
  };

  return <>
    <div className="flex flex-wrap items-center gap-2">
      <div role="group" aria-label={t("Mese delle Ri.Ba.")} className="flex items-center gap-0.5 max-sm:w-full">
        <Button type="button" variant="outline" size="icon" className="size-9 shrink-0" aria-label={t("Mese prima")} onClick={() => vai(-1)}><ChevronLeft className="h-4 w-4" /></Button>
        <span className="min-w-[9rem] flex-1 text-center text-sm font-semibold first-letter:uppercase" aria-live="polite">{nomeMese}</span>
        <Button type="button" variant="outline" size="icon" className="size-9 shrink-0" aria-label={t("Mese dopo")} onClick={() => vai(1)}><ChevronRight className="h-4 w-4" /></Button>
      </div>
      <div className="flex items-center gap-1.5 max-sm:w-full">
        <Input type="date" aria-label={t("Da")} value={dal} max={al || undefined} onChange={e => setDate({ dal: e.target.value, al })} className="h-9 min-w-0 px-2 text-sm sm:w-[140px]" />
        <span className="text-muted-foreground">–</span>
        <Input type="date" aria-label={t("A")} value={al} min={dal || undefined} onChange={e => setDate({ dal, al: e.target.value })} className="h-9 min-w-0 px-2 text-sm sm:w-[140px]" />
      </div>
    </div>

    {!dateValide ? <p role="alert" className="text-sm text-destructive">{t("La data finale deve essere uguale o successiva a quella iniziale.")}</p>
      : periodo.isError ? <div role="alert" className="flex flex-wrap items-center gap-3 rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm">
        {t("Non riesco a caricare le scadenze. Riprova senza modificare i filtri.")}
        <Button size="sm" variant="outline" onClick={() => void periodo.refetch()}>{t("Riprova scadenze")}</Button>
      </div>
      : periodo.isLoading ? <div role="status" aria-label={t("Caricamento scadenze")} className="flex justify-center py-12"><Loader2 className="h-7 w-7 animate-spin text-muted-foreground" /></div>
      : <>
        {arretrate.length > 0 && <label className="flex min-h-9 cursor-pointer items-center gap-2 text-sm">
          <Checkbox checked={conArretrate} onCheckedChange={c => setConArretrate(c === true)} />
          <span>{t("Aggiungi le scadute prima, ancora da pagare")}: <span className="font-medium tabular-nums">{arretrate.length} · {formatCurrency(totaleRiba(arretrate))}</span></span>
        </label>}
        {prima.isError && <p role="alert" className="text-sm text-amber-700 dark:text-amber-300">{t("Non riesco a controllare se ce ne sono di già scadute.")}</p>}

        <div className="min-h-0 flex-1 overflow-y-auto rounded-lg border">
          {righe.length === 0 && <p className="px-3 py-10 text-center text-sm text-muted-foreground">{t("Nessuna Ri.Ba. da pagare in queste date.")}</p>}
          {gruppi.map(g => <section key={g.data} aria-label={dataIt(g.data)}>
            <h3 className="sticky top-0 z-10 flex items-center justify-between gap-2 border-b bg-muted px-3 py-1.5 text-sm font-semibold">
              <span>{dataIt(g.data)} <span className="font-normal text-muted-foreground">({g.righe.length})</span></span>
              <span className="tabular-nums">{formatCurrency(g.totale)}</span>
            </h3>
            <ul className="divide-y">
              {g.righe.map(r => <li key={r.id}>
                <button type="button" onClick={() => onApri(r.scadenza)} className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-muted/50 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2">
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{r.controparte || t("Senza fornitore")}</span>
                    <span className="block truncate text-xs text-muted-foreground">{[r.numero && t("Fattura {numero}", { numero: r.numero }), r.cantiere].filter(Boolean).join(" · ") || r.lavorazione}</span>
                  </span>
                  <span className="shrink-0 text-right">
                    <span className="block tabular-nums">{formatCurrency(r.residuo)}</span>
                    {r.daRegistrare && <Badge variant="outline" className="border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-900 dark:bg-amber-900/30 dark:text-amber-300">{t("Da registrare")}</Badge>}
                  </span>
                </button>
              </li>)}
            </ul>
          </section>)}
        </div>
        {daRegistrare > 0 && <p className="text-xs text-muted-foreground">{t("{n} «Da registrare»: sono comprese nel totale e nel file. La fattura non è ancora tra i costi: aprila per registrarla.", { n: daRegistrare })}</p>}

        <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3">
          <p className="text-sm">{t("Totale da pagare")} <span className="text-muted-foreground">({righe.length})</span> <strong className="ml-1 text-base tabular-nums">{formatCurrency(totaleRiba(righe))}</strong></p>
          <div className="flex gap-2 max-sm:w-full">
            <Button type="button" className="gap-1.5 max-sm:flex-1" disabled={!righe.length || !!inCorso || periodo.isFetching} onClick={() => void esporta("xlsx")}>
              {inCorso === "xlsx" ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileSpreadsheet className="h-4 w-4" />}{t("Scarica Excel")}</Button>
            <Button type="button" variant="secondary" className="gap-1.5 max-sm:flex-1" disabled={!righe.length || !!inCorso || periodo.isFetching} onClick={() => void esporta("pdf")}>
              {inCorso === "pdf" ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileText className="h-4 w-4" />}{t("Scarica PDF")}</Button>
          </div>
        </div>
      </>}
  </>;
}
