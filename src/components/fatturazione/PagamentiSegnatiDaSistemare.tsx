/**
 * «Segnate pagate, ma i soldi non risultano usciti» (26/11/2026, Impresa Vulcano).
 *
 * Una fattura può risultare pagata mentre il calcolo del residuo dice che quei soldi si
 * devono ancora: succede quando le bandierine vengono accese senza passare da
 * `registra_pagamento_costo`, che è quello che scrive il pagamento in prima nota. Finché
 * la riga sta in quello stato il pagamento vero, quando arriva in banca, non ha più niente
 * a cui attaccarsi — ed è il muro contro cui si è fermata la riconciliazione di una
 * distinta RiBa da 94.198 €.
 *
 * 30/11/2026: l'elenco comprende anche le fatture dove la data di pagamento sta solo sulla
 * fattura e dietro non c'è niente — nessuna scrittura, nessuna quota di banca, nessuna rata
 * pagata (riga senza rata: si passa come `p_costi`). Erano 507 in un'azienda, invisibili a
 * tutti e tre i modi di togliere un pagamento (migrazione 20290717100000).
 *
 * Con cinquecento righe l'elenco a fisarmonica dentro l'avviso non bastava più: un solo
 * pulsante apre una finestra grande con TUTTE le fatture, la procedura scritta in tre righe,
 * la ricerca per fornitore o numero e le caselle già tutte spuntate. Niente passaggi che si
 * rifiutano: il pulsante dice quante ne riapre e per quanto, e le riapre. Si passano sempre
 * gli id di quelle scelte — mai «tutte» al buio — e con la ricerca accesa il comando lavora
 * solo sulle righe mostrate: non si riapre niente che non si stia vedendo.
 */
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Loader2, Search } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import {
  Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { formatCurrency, formatDateIt } from "@/lib/formatters";
import { refreshFinancialQueries } from "@/lib/orders/financialRefresh";
import { toast } from "sonner";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export interface RigaDaSistemare {
  costo_id: string;
  fattura_id: string | null;
  numero_fattura: string | null;
  fornitore: string | null;
  scadenza: string | null;
  residuo: number;
  rata_id?: string | null;
  rata_numero?: number | null;
}

const chiamata = async (fn: string, args: Record<string, unknown>) => {
  const { data, error } = await (supabase.rpc.bind(supabase) as unknown as (
    f: string, a: Record<string, unknown>,
  ) => Promise<{ data: unknown; error: { message: string } | null }>)(fn, args);
  if (error) throw new Error(error.message);
  return data;
};

/** Chiave della riga: la rata; il costo solo se la rata manca (fattura segnata pagata da sola). */
const chiave = (r: RigaDaSistemare) => r.rata_id ?? `costo:${r.costo_id}:${r.scadenza ?? ""}`;

export function PagamentiSegnatiDaSistemare({ companyId }: { companyId?: string }) {
  const t = useT();
  const qc = useQueryClient();
  const [aperto, setAperto] = useState(false);
  const [cerca, setCerca] = useState("");
  // `null` = non ancora toccate: valgono tutte. Appena si spunta qualcosa comanda l'insieme.
  const [scelte, setScelte] = useState<Set<string> | null>(null);

  const elenco = useQuery({
    queryKey: ["pagamenti-segnati-da-sistemare", companyId],
    enabled: !!companyId,
    staleTime: 60_000,
    queryFn: async () =>
      ((await chiamata("pagamenti_segnati_da_sistemare", { p_company: companyId })) ??
        []) as RigaDaSistemare[],
  });

  const riapri = useMutation({
    mutationFn: async (righe: RigaDaSistemare[]) => {
      const rate = righe.map((r) => r.rata_id).filter((x): x is string => !!x);
      const costi = righe.filter((r) => !r.rata_id).map((r) => r.costo_id);
      return (await chiamata("riapri_pagamenti_segnati", {
        p_company: companyId,
        p_costi: costi.length > 0 ? costi : null,
        ...(rate.length > 0 ? { p_rate: rate } : {}),
      })) as number;
    },
    onSuccess: (quanti) => {
      toast.success(
        quanti === 1
          ? t("Un pagamento riaperto: è tornato fra quelli da pagare")
          : t("{n} pagamenti riaperti: sono tornati fra quelli da pagare", { n: quanti }),
      );
      refreshFinancialQueries(qc);
      void qc.invalidateQueries({ queryKey: ["pagamenti-segnati-da-sistemare"] });
      setScelte(null);
      setCerca("");
      setAperto(false);
    },
    onError: (e: Error) => toast.error(t("Non sono riuscito a riaprirli"), { description: e.message }),
  });

  const righe = useMemo(() => elenco.data ?? [], [elenco.data]);
  const somma = (rr: RigaDaSistemare[]) => rr.reduce((n, r) => n + Number(r.residuo || 0), 0);
  const selezionate = useMemo(
    () => (scelte ? righe.filter((r) => scelte.has(chiave(r))) : righe),
    [righe, scelte],
  );
  const filtrate = useMemo(() => {
    const q = cerca.trim().toLowerCase();
    if (!q) return righe;
    return righe.filter((r) =>
      `${r.numero_fattura ?? ""} ${r.fornitore ?? ""}`.toLowerCase().includes(q));
  }, [righe, cerca]);

  if (!companyId || elenco.isLoading || righe.length === 0) return null;
  const totale = somma(righe);
  // Le righe sono rate o fatture: una fattura a due rate conta una volta sola nel titolo.
  const fatture = new Set(righe.map((r) => r.fattura_id ?? `costo:${r.costo_id}`)).size;
  const scelta = (r: RigaDaSistemare) => (scelte ? scelte.has(chiave(r)) : true);
  // Con la ricerca accesa si riapre solo ciò che si vede: una riga nascosta dal filtro non si tocca.
  const azione = filtrate.filter(scelta);

  const cambia = (r: RigaDaSistemare, si: boolean) =>
    setScelte((prima) => {
      const dopo = new Set(prima ?? righe.map(chiave));
      if (si) dopo.add(chiave(r)); else dopo.delete(chiave(r));
      return dopo;
    });

  return (
    <div role="status" className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm dark:border-amber-800 dark:bg-amber-950/30">
      <div className="flex flex-wrap items-start gap-2">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700 dark:text-amber-400" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <p className="font-medium text-amber-900 dark:text-amber-200">
            {fatture === 1
              ? t("Una fattura risulta pagata, ma il pagamento non è registrato")
              : t("{n} fatture risultano pagate, ma il pagamento non è registrato", { n: fatture })}
            {" · "}
            {formatCurrency(totale)}
          </p>
          <p className="mt-0.5 text-xs text-amber-900/80 dark:text-amber-200/80">
            {t("Finché restano così non si possono riconciliare con il movimento della banca. Apri l'elenco: le scegli una per una e le riporti fra quelle da pagare.")}
          </p>
        </div>
        <Button size="sm" variant="outline" className="shrink-0" onClick={() => setAperto(true)}>
          {t("Mostra l'elenco")} {t("({n})", { n: righe.length })}
        </Button>
      </div>

      <Dialog open={aperto} onOpenChange={(o) => { setAperto(o); if (!o) { setScelte(null); setCerca(""); } }}>
        <DialogContent className="flex max-h-[90vh] max-w-5xl flex-col gap-0 p-0">
          <DialogHeader className="px-4 pb-2 pt-4">
            <DialogTitle>
              {t("Risultano pagate, ma il pagamento non è registrato")}
              {" · "}
              {formatCurrency(totale)}
            </DialogTitle>
            <DialogDescription asChild>
              <div className="space-y-1 text-left text-xs max-sm:text-[11px] max-sm:leading-snug">
                <p>
                  {t("1. Scegli le fatture (sono già spuntate tutte). 2. «Riapri» toglie il pagamento che non risulta da nessuna parte e le riporta fra quelle da pagare. 3. Poi le abbini al movimento della banca, oppure usi «Segna pagata» sulla fattura, che la scrittura la registra davvero.")}
                </p>
                <p>
                  {t("Non si cancella niente: le fatture restano dove sono, e chi ha pagato davvero può risegnarle pagate in un clic. Le utenze e gli addebiti automatici sono spesso pagati sul serio: quelli conviene toglierli dalla scelta e abbinarli al movimento della banca.")}
                </p>
              </div>
            </DialogDescription>
          </DialogHeader>

          <div className="flex flex-wrap items-center gap-2 border-y bg-muted/30 px-4 py-2 max-sm:gap-1 max-sm:px-2">
            <div className="relative min-w-[12rem] flex-1">
              <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
              <Input
                value={cerca}
                onChange={(e) => setCerca(e.target.value)}
                placeholder={t("Cerca fornitore o numero")}
                aria-label={t("Cerca fornitore o numero")}
                className="h-8 pl-7 text-xs"
              />
            </div>
            <Button size="sm" variant="ghost" className="h-8 max-sm:px-2 max-sm:text-xs" onClick={() => setScelte(new Set(righe.map(chiave)))}>
              {t("Seleziona tutto")}
            </Button>
            <Button size="sm" variant="ghost" className="h-8 max-sm:px-2 max-sm:text-xs" onClick={() => setScelte(new Set())}>
              {t("Nessuna")}
            </Button>
          </div>

          <DialogBody className="min-h-0 flex-1 overflow-auto p-0">
            <table className="w-full text-xs tabular-nums">
              <thead className="sticky top-0 z-10 bg-muted/90 text-left text-[11px] text-muted-foreground backdrop-blur">
                <tr>
                  <th className="w-8 px-3 py-1.5" />
                  <th className="px-2 py-1.5 font-medium">{t("Fattura")}</th>
                  <th className="px-2 py-1.5 font-medium">{t("Fornitore")}</th>
                  <th className="px-2 py-1.5 font-medium max-sm:hidden">{t("Scadenza")}</th>
                  <th className="px-3 py-1.5 text-right font-medium">{t("Residuo")}</th>
                </tr>
              </thead>
              <tbody>
                {filtrate.map((r) => {
                  const k = chiave(r);
                  const numero = r.numero_fattura ?? "—";
                  return (
                    <tr key={k} className="border-t border-border/60 hover:bg-muted/40">
                      <td className="px-3 py-1">
                        <Checkbox
                          aria-label={t("Seleziona {numero}", { numero })}
                          checked={scelta(r)}
                          onCheckedChange={(v) => cambia(r, v === true)}
                        />
                      </td>
                      <td className="whitespace-nowrap px-2 py-1">
                        {r.fattura_id ? (
                          <Link
                            to={`/azienda/documenti/fatture-ricevute?fattura=${r.fattura_id}`}
                            className="inline-block max-w-[7rem] truncate align-bottom font-medium text-primary hover:underline sm:max-w-none"
                            title={t("Apri la fattura")}
                          >
                            {numero}
                          </Link>
                        ) : numero}
                        {r.rata_numero && r.rata_numero > 1 ? (
                          <span className="ml-1 text-muted-foreground">· {t("Rata {n}", { n: r.rata_numero })}</span>
                        ) : null}
                      </td>
                      <td className="max-w-[18rem] truncate px-2 py-1 max-sm:max-w-[7rem]" title={r.fornitore ?? undefined}>{r.fornitore ?? "—"}</td>
                      <td className="whitespace-nowrap px-2 py-1 max-sm:hidden">{formatDateIt(r.scadenza)}</td>
                      <td className="whitespace-nowrap px-3 py-1 text-right">{formatCurrency(Number(r.residuo || 0))}</td>
                    </tr>
                  );
                })}
                {filtrate.length === 0 && (
                  <tr><td colSpan={5} className="p-4 text-center text-muted-foreground">{t("Nessuna fattura con questo testo")}</td></tr>
                )}
              </tbody>
            </table>
          </DialogBody>

          <DialogFooter className="flex-row flex-wrap items-center gap-2 border-t px-4 py-2.5">
            <span className="mr-auto text-xs text-muted-foreground tabular-nums">
              {t("{n} scelte su {tot}", { n: selezionate.length, tot: righe.length })}
              {cerca.trim() ? ` · ${t("con la ricerca accesa si riaprono solo le {n} mostrate", { n: azione.length })}` : ""}
            </span>
            <Button variant="ghost" size="sm" className="max-sm:hidden" onClick={() => setAperto(false)}>{t("Chiudi")}</Button>
            <Button
              size="sm"
              className="max-sm:w-full"
              disabled={riapri.isPending || azione.length === 0}
              onClick={() => riapri.mutate(azione)}
            >
              {riapri.isPending ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : null}
              {azione.length === 1
                ? t("Riapri una fattura · {importo}", { importo: formatCurrency(somma(azione)) })
                : t("Riapri {n} fatture · {importo}", { n: azione.length, importo: formatCurrency(somma(azione)) })}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
