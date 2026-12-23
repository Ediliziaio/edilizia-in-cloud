/**
 * L'intestazione economica di una commessa in appalto.
 *
 * L'intestazione normale (`OrderFinancialOverview`) legge `total_amount`, il
 * piano incassi e le scadenze: su un lavoro per un appaltatore quei campi sono
 * vuoti per costruzione, e il titolare si trovava davanti cinque riquadri a
 * «0,00 €» e «Importo da definire» su un cantiere con cinquemila euro di
 * lavoro rendicontato. Un numero sbagliato e' peggio di nessun numero: qui il
 * cantiere vale quello che hai rendicontato.
 *
 * Quello che NON c'e', di proposito: fatturato e incassato in euro. Con la
 * fatturazione mensile cumulativa una fattura copre piu' cantieri, e spalmarla
 * su uno solo sarebbe inventare. La parte gia' diventata fattura si legge
 * dalle righe; il resto sta nei conti del committente, a un clic da qui.
 */
import { Banknote, FileText, LayoutDashboard, Percent, TrendingUp, ArrowUpRight } from "lucide-react";
import { Link } from "react-router-dom";
import { euro } from "@/lib/clienti/schedaCliente";
import { accordoCommessa, margineCommessa, type TotaliCommessaAppalto } from "@/lib/appalto/rendiconto";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";

interface Props {
  totali: TotaliCommessaAppalto;
  /** 'a_corpo' | 'a_misura' */
  valorizzazione: string | null;
  /** A corpo e' questa la cifra concordata, non il tetto. */
  totalAmount: number | null;
  tettoImporto: number | null;
  committenteId: string | null;
  canViewAmounts: boolean;
  canViewMargins: boolean;
  caricamento?: boolean;
  onApriRendiconto: () => void;
}

function Riquadro({ label, value, hint, icon, tone, onClick }: {
  label: string; value: string; hint?: string; icon: React.ReactNode; tone?: string; onClick?: () => void;
}) {
  const Tag = onClick ? "button" : "div";
  return (
    <Tag
      {...(onClick ? { type: "button" as const, onClick } : {})}
      className="commessa-summary-card min-w-0 rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50/70 dark:bg-white/5 p-3 text-left  transition-colors hover:bg-orange-50/60 dark:hover:bg-white/10 max-sm:px-2.5 max-sm:py-2 sm:p-4"
    >
      <span className="flex items-center gap-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
        <span aria-hidden="true" className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-orange-200 dark:border-orange-500/30 bg-orange-50 dark:bg-orange-500/15 text-orange-700 dark:text-orange-300 max-sm:hidden">{icon}</span>
        {label}
      </span>
      <span className={`commessa-summary-value mt-2 block text-base font-semibold tabular-nums max-sm:mt-1 max-sm:text-sm ${tone ?? "text-[color:var(--blu)]"}`}>{value}</span>
      {hint && <span className="commessa-summary-note mt-1 block text-xs text-muted-foreground max-sm:hidden">{hint}</span>}
    </Tag>
  );
}

export function RiepilogoAppaltoCommessa({
  totali, valorizzazione, totalAmount, tettoImporto, committenteId,
  canViewAmounts, canViewMargins, caricamento, onApriRendiconto,
}: Props) {
  const t = useT();
  if (!canViewAmounts && !canViewMargins) return null;

  /* La cifra di riferimento e cosa dire quando la si supera: a corpo e a
     misura non vogliono dire la stessa cosa. Vedi `accordoCommessa`. */
  const accordo = accordoCommessa({
    valorizzazione,
    totalAmount,
    tettoImporto,
    rendicontato: totali.rendicontato,
    extra: totali.extra,
    euro: (v) => euro(v, true),
  });

  /* A corpo il ricavo e' il concordato, non il rendiconto: sommare i margini
     delle righe sovrastima esattamente dello sforamento. Vedi `margineCommessa`. */
  const marg = margineCommessa({
    valorizzazione,
    riferimento: accordo.riferimento,
    totali,
    euro: (v) => euro(v, true),
  });

  // Commessa in appalto che va avanti coi SAL classici: stessi riquadri, parole dei SAL.
  const daSal = totali.fonte === "sal";
  const notaMargineSal = t("I SAL non portano i costi: li trovi in Margini e costi");

  const tonoMargine = marg.margine === null ? "text-[color:var(--blu)]"
    : marg.margine < 0 ? "text-red-700 dark:text-red-300"
      : totali.righeSenzaCosto > 0 ? "text-amber-700 dark:text-amber-300" : "text-emerald-700 dark:text-emerald-300";

  return (
    <section aria-label={t("Riepilogo economico della commessa in appalto")} className="commessa-appalto-overview overflow-hidden rounded-2xl eic-riepilogo dark:bg-card p-3 max-sm:p-2 sm:p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 max-sm:hidden">
        <div className="flex items-center gap-3">
          <span aria-hidden="true" className="commessa-summary-icon flex h-9 w-9 shrink-0 items-center justify-center rounded-lg"><LayoutDashboard className="h-4 w-4" /></span>
          <h2 className="text-xs font-semibold uppercase tracking-[0.14em] text-orange-700 dark:text-orange-300">{t("Il cantiere in appalto, in numeri")}</h2>
        </div>
        <span className="hidden text-xs text-muted-foreground sm:block">{accordo.etichetta}</span>
      </div>

      <div className={`grid grid-cols-2 gap-2 sm:gap-3 ${canViewAmounts && canViewMargins ? "md:grid-cols-4" : "sm:grid-cols-2"}`}>
        {canViewAmounts && <>
          <Riquadro
            label={daSal ? t("Maturato nei SAL") : t("Rendicontato")}
            value={caricamento ? "…" : euro(totali.rendicontato, true)}
            hint={accordo.nota}
            icon={<FileText className="h-3.5 w-3.5" />}
            tone={accordo.allarme ? "text-amber-700 dark:text-amber-300" : undefined}
            onClick={onApriRendiconto}
          />
          <Riquadro
            label={daSal ? t("SAL in bozza") : t("Da rendicontare")}
            value={caricamento ? "…" : euro(daSal ? totali.inBozza : totali.daRendicontare, true)}
            hint={daSal
              ? (totali.inBozza > 0 ? t("Quota nuova, non ancora emessa") : t("Nessuna bozza aperta"))
              : totali.inBozza > 0 ? t("{importo} ancora in bozza", { importo: euro(totali.inBozza, true) }) : t("Lavoro fatto che il committente non ha visto")}
            icon={<Banknote className="h-3.5 w-3.5" />}
            tone={(daSal ? totali.inBozza : totali.daRendicontare) > 0 ? "text-amber-700 dark:text-amber-300" : undefined}
            onClick={onApriRendiconto}
          />
        </>}
        {canViewMargins && <>
          <Riquadro
            label={totali.righeSenzaCosto > 0 ? t("Margine parziale €") : t("Margine €")}
            value={caricamento ? "…" : marg.margine === null ? "—" : euro(marg.margine, true)}
            hint={daSal && marg.margine === null ? notaMargineSal : marg.nota}
            icon={<TrendingUp className="h-3.5 w-3.5" />}
            tone={tonoMargine}
            onClick={onApriRendiconto}
          />
          <Riquadro
            label={totali.righeSenzaCosto > 0 ? t("Margine parziale %") : t("Margine %")}
            value={caricamento ? "…" : marg.marginePct === null ? "—" : `${marg.marginePct.toLocaleString(intlCampo(), { maximumFractionDigits: 1 })}%`}
            hint={daSal && marg.marginePct === null ? notaMargineSal : marg.notaPct}
            icon={<Percent className="h-3.5 w-3.5" />}
            tone={tonoMargine}
            onClick={onApriRendiconto}
          />
        </>}
        {canViewAmounts && (
          <div className={`col-span-2 min-w-0 ${canViewMargins ? "md:col-span-4" : ""} commessa-counterparty-summary rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50/70 dark:bg-white/5 p-3  max-sm:px-2.5 max-sm:py-2 sm:p-4`}>
            <span className="flex items-center gap-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
              <span aria-hidden="true" className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-orange-200 dark:border-orange-500/30 bg-orange-50 dark:bg-orange-500/15 text-orange-700 dark:text-orange-300 max-sm:hidden"><Banknote className="h-3.5 w-3.5" /></span>
              {t("Verso il committente")}
            </span>
            <span className="mt-2 flex flex-wrap justify-between gap-x-3 gap-y-1 text-xs text-muted-foreground">
              {daSal ? <>
                {/* Le fatture dei SAL passano dalle rate: qui non si sommano, e uno 0 sarebbe falso. */}
                <span>{t(totali.salEmessi === 1 ? "Nell'unico SAL emesso" : "Nei {n} SAL emessi", { n: totali.salEmessi ?? 0 })} <strong className="text-foreground tabular-nums">{euro(totali.chiuso, true)}</strong></span>
              </> : <>
                <span>{t("Chiuso nei rendiconti")} <strong className="text-foreground tabular-nums">{euro(totali.chiuso, true)}</strong></span>
                <span>{t("Già fatturato")} <strong className="text-foreground tabular-nums">{euro(totali.fatturato, true)}</strong></span>
              </>}
            </span>
            <span className="mt-1.5 block text-xs text-muted-foreground">
              {/* Gli incassi non si spezzano per cantiere: con la fatturazione
                  cumulativa una fattura ne copre piu' d'uno. */}
              {t("Incassi e ritenute si leggono sul committente.")}
            </span>
            {committenteId && (
              <Link
                to={`/azienda/committenti/${committenteId}`}
                className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-orange-700 dark:text-orange-300 underline-offset-2 hover:underline"
              >
                {t("I conti del committente")} <ArrowUpRight className="h-3 w-3" />
              </Link>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
