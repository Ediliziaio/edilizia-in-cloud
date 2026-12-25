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
import { Banknote, FileText, Hourglass, Percent, TrendingUp, ArrowUpRight, type LucideIcon } from "lucide-react";
import { Link } from "react-router-dom";
import { euro } from "@/lib/clienti/schedaCliente";
import { accordoCommessa, margineCommessa, type TotaliCommessaAppalto } from "@/lib/appalto/rendiconto";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";
import { PannelloNumeri, EtichettaRiquadro, NotaRiquadro, RiquadroNumero, type DatiCerchio, type Vuoto } from "@/components/orders/RiquadroNumero";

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
  /** Fuori dalla Panoramica: una riga sola, che si apre con un clic. */
  suUnaRiga?: boolean;
}

/** Lo stesso riquadro di «La commessa in numeri»; da telefono resta senza nota, come prima. */
function Riquadro({ label, value, vuoto, hint, icon, tone, cerchio, secondario, onClick }: {
  label: string; value: string; vuoto?: Vuoto; hint?: string; icon: LucideIcon; tone?: string; cerchio?: DatiCerchio; secondario?: boolean; onClick?: () => void;
}) {
  return (
    <RiquadroNumero icona={icon} label={label} value={value} vuoto={vuoto} tono={tone} cerchio={cerchio} dettaglio={hint} secondario={secondario} onClick={onClick}>
      {hint && <span className="max-sm:hidden"><NotaRiquadro>{hint}</NotaRiquadro></span>}
    </RiquadroNumero>
  );
}

export function RiepilogoAppaltoCommessa({
  totali, valorizzazione, totalAmount, tettoImporto, committenteId,
  canViewAmounts, canViewMargins, caricamento, onApriRendiconto, suUnaRiga,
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
      : totali.righeSenzaCosto > 0 ? "text-orange-800 dark:text-orange-300" : "text-emerald-700 dark:text-emerald-300";

  // Il margine non c'è ancora: si dice, invece di un trattino. Il perché sta nella nota sotto. Coi SAL invece
  // qui non arriverà mai (i costi non ci passano): resta il trattino.
  const ignoto = (n: number | null): Vuoto | undefined => !caricamento && !daSal && n === null ? { testo: t("Da calcolare") } : undefined;

  return (
    <PannelloNumeri label={t("Riepilogo economico della commessa in appalto")} className="commessa-appalto-overview" suUnaRiga={suUnaRiga}
      testata={(riduci) => (
        <div className={`mb-2 flex flex-wrap items-center justify-between gap-2 ${riduci ? "" : "max-sm:hidden"}`}>
          <h2 className="text-sm font-semibold">{t("Il cantiere in appalto, in numeri")}</h2>
          <span className="flex items-center gap-2"><span className="hidden text-xs text-muted-foreground sm:block">{accordo.etichetta}</span>{riduci}</span>
        </div>
      )}>
      <div className={`numeri-riga grid grid-cols-2 gap-1.5 sm:gap-2 ${canViewAmounts && canViewMargins ? "md:grid-cols-4" : "sm:grid-cols-2"}`}>
        {canViewAmounts && <>
          <Riquadro
            label={daSal ? t("Maturato nei SAL") : t("Rendicontato")}
            value={caricamento ? "…" : euro(totali.rendicontato, true)}
            hint={accordo.nota}
            icon={FileText}
            tone={accordo.allarme ? "text-orange-800 dark:text-orange-300" : undefined}
            onClick={onApriRendiconto}
          />
          <Riquadro
            label={daSal ? t("SAL in bozza") : t("Da rendicontare")}
            value={caricamento ? "…" : euro(daSal ? totali.inBozza : totali.daRendicontare, true)}
            hint={daSal
              ? (totali.inBozza > 0 ? t("Quota nuova, non ancora emessa") : t("Nessuna bozza aperta"))
              : totali.inBozza > 0 ? t("{importo} ancora in bozza", { importo: euro(totali.inBozza, true) }) : t("Lavoro fatto che il committente non ha visto")}
            icon={Hourglass}
            tone={(daSal ? totali.inBozza : totali.daRendicontare) > 0 ? "text-orange-800 dark:text-orange-300" : undefined}
            onClick={onApriRendiconto}
          />
        </>}
        {canViewMargins && <>
          <Riquadro
            label={totali.righeSenzaCosto > 0 ? t("Margine parziale €") : t("Margine €")}
            value={caricamento ? "…" : marg.margine === null ? "—" : euro(marg.margine, true)}
            vuoto={ignoto(marg.margine)}
            hint={daSal && marg.margine === null ? notaMargineSal : marg.nota}
            icon={TrendingUp}
            tone={tonoMargine}
            onClick={onApriRendiconto}
          />
          <Riquadro
            label={totali.righeSenzaCosto > 0 ? t("Margine parziale %") : t("Margine %")}
            secondario
            vuoto={ignoto(marg.marginePct)}
            value={caricamento ? "…" : marg.marginePct === null ? "—" : `${marg.marginePct.toLocaleString(intlCampo(), { maximumFractionDigits: 1 })}%`}
            hint={daSal && marg.marginePct === null ? notaMargineSal : marg.notaPct}
            icon={Percent}
            cerchio={{ nome: t("Margine %"), valore: caricamento ? null : marg.marginePct, colore: (marg.marginePct ?? 0) < 0 ? "rosso" : totali.righeSenzaCosto > 0 ? "ambra" : "verde" }}
            tone={tonoMargine}
            onClick={onApriRendiconto}
          />
        </>}
        {canViewAmounts && (
          <div className={`col-span-2 min-w-0 ${canViewMargins ? "md:col-span-4" : ""} riquadro-riepilogo commessa-counterparty-summary numeri-solo-aperto`}>
            <EtichettaRiquadro icona={Banknote}>{t("Verso il committente")}</EtichettaRiquadro>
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
    </PannelloNumeri>
  );
}
