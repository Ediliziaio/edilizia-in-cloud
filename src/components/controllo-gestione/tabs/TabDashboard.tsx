/**
 * Tab Dashboard — Stato Azienda sintetico.
 *
 * Schermata di apertura: 6 KPI macro con la variazione, cassa prevista,
 * obiettivo (budget o pareggio), cantieri, ricavi e costi mese per mese, alert.
 * Pensata per dare un colpo d'occhio "salute aziendale" all'imprenditore.
 */

import { Dato, FasciaNumeri } from "@/components/shared/FasciaNumeri";
import { EsportaMenu } from "@/components/controllo-gestione/ui/EsportaMenu";
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { ErrorBlock } from "@/components/controllo-gestione/ui/ErrorBlock";
import { useCEriclassificato, useBEP, useCEMensileDettaglio } from "@/hooks/controlloGestione/useCEriclassificato";
import { useStatoPatrimoniale, useRating } from "@/hooks/controlloGestione/useStatoPatrimoniale";
import { useCashFlow } from "@/hooks/controlloGestione/useCashFlow";
import { serieRicaviCosti, CODICE_NON_CLASSIFICATI } from "@/lib/controlloGestione/serieMensile";
import { usePFN } from "@/hooks/controlloGestione/usePFN";
import { useIndiciAvanzati } from "@/hooks/controlloGestione/useIndiciAvanzati";
import { useMarginalitaCommesse } from "@/hooks/controlloGestione/useMarginalitaCommesse";
import { useBudgetConfronto } from "@/hooks/controlloGestione/useBudget";
import { formatEuroRiquadro, formatImportiNelTesto, formatNumero, formatPct } from "@/lib/controlloGestione/formatCG";
import { CogestEmptyState } from "@/components/controllo-gestione/CogestEmptyState";
import { formatCurrency, formatDate } from "@/lib/formatters";
import { cn } from "@/lib/utils";
import { AlertTriangle, ArrowRight,
  Banknote, BarChart3, Bot, Building, Briefcase, CheckCircle2,
  ChevronDown, ChevronUp, ClipboardList, Send, Target,
} from "lucide-react";
import { GraficoAndamento } from "@/components/charts/grafici/GraficoAndamento";
import { GraficoRicaviCosti } from "@/components/charts/grafici/GraficoRicaviCosti";
import { Comparsa, PillolaVariazione, StatGrafico } from "@/components/charts/grafici/comune";
import { useIsMobile } from "@/hooks/use-mobile";
import { useGraficiRicordati } from "@/hooks/useGraficiRicordati";
import { BottoneGrafici } from "@/components/shared/BottoneGrafici";
import { useT, sostituisci } from "@/lib/campo/lingua/LinguaCampo";
import { RispostaGrande, type DatiRisposta } from "@/components/controllo-gestione/ui/Risposta";
import { Button, Card, CardContent, CardHeader, CardTitle, StrisciaNumeri } from "@/components/controllo-gestione/ui/stile";
// Nei testi il mese per intero: «la cassa di ottobre», non «di Ott».
const MESI_INTERI = ["gennaio", "febbraio", "marzo", "aprile", "maggio", "giugno", "luglio", "agosto", "settembre", "ottobre", "novembre", "dicembre"];

interface Props {
  anno: number;
}

const MESI_LABELS = ["Gen", "Feb", "Mar", "Apr", "Mag", "Giu", "Lug", "Ago", "Set", "Ott", "Nov", "Dic"];

type ActionPriority = "alta" | "media" | "bassa";

interface RecommendedAction {
  id: string;
  priority: ActionPriority;
  title: string;
  reason: string;
  impact: string;
  owner: string;
  due: string;
  href: string;
  cta: string;
}

interface CfoContext {
  anno: number;
  ricavi: number;
  /** Valore della Produzione (voce "A" del CE) — denominatore ufficiale dei margini. */
  pil: number;
  ebitda: number;
  utile: number;
  saldoChiusura: number | null;
  saldoMinimo: number | null;
  meseSaldoMinimo: string | null;
  pfn: number | null;
  ratingClasse: string | null;
  ratingScore: number | null;
  commesseInPerdita: number;
  margineAttesoCommesse: number | null;
  budgetRicaviVariancePct: number | null;
  bilancioQuadrato: boolean | null;
  azioni: RecommendedAction[];
}

interface CfoAnswer {
  title: string;
  summary: string;
  focus: string[];
  nextActions: string[];
  links: Array<{ label: string; href: string }>;
}

/** La prima dipende dai conti: chiedere «perché va sotto zero» quando non ci va spaventa per niente. */
const DOMANDA_CASSA_SOTTO = "Perché la cassa va sotto zero?";
const DOMANDA_CASSA = "Come va la cassa fino a fine anno?";
const CFO_QUICK_PROMPTS = [
  "Come miglioro il rating bancario?",
  "Dove sto perdendo margine?",
  "Fammi una sintesi per la direzione",
] as const;

const ACTION_PRIORITY_ORDER: Record<ActionPriority, number> = {
  alta: 0,
  media: 1,
  bassa: 2,
};

const ACTION_PRIORITY_STYLES: Record<ActionPriority, string> = {
  alta: "text-red-700 dark:text-red-400",
  media: "text-orange-700 dark:text-orange-400",
  bassa: "text-muted-foreground",
};

const AZIONI_GIA_NEGLI_AVVISI = new Set(["cassa-negativa", "commesse-in-perdita", "budget-ricavi"]);

export function TabDashboard({ anno }: Props) {
  const t = useT();
  const isMobile = useIsMobile();
  // Cassa e ricavi/costi si aprono col bottone «Grafici» (25/11/2026), chiusi di serie.
  const [graficiAperti, setGraficiAperti] = useGraficiRicordati("controllo-gestione-dashboard");
  const ce  = useCEriclassificato(anno, 1, 12);
  // Prima i KPI del CE. Il previsionale apre molte letture e gli indici
  // ricalcolano il bilancio. Una fonte fallita non blocca le successive.
  const dettagli = !!ce.data;
  const sp  = useStatoPatrimoniale(anno, dettagli);
  const analisi = dettagli && (!!sp.data || sp.isError);
  const cf  = useCashFlow(anno, 1, 12, dettagli);
  const pfn = usePFN(anno, analisi);
  const idx = useIndiciAvanzati(anno, analisi);
  const com = useMarginalitaCommesse(anno, null, dettagli);
  const bep = useBEP(anno, dettagli);
  const bdg = useBudgetConfronto(anno, true);
  const rt  = useRating(anno, analisi);
  // Confronto con l'anno prima sullo stesso periodo: per l'anno in corso
  // gennaio → mese di oggi, altrimenti l'anno intero. EBITDA e utile dell'anno
  // in corso contano anche i costi programmati: lì il confronto non regge.
  const oggiData = new Date();
  const annoChiuso = anno < oggiData.getFullYear();
  const meseConfronto = annoChiuso ? 12 : oggiData.getMonth() + 1;
  const quotaMese = annoChiuso
    ? 1
    : oggiData.getDate() / new Date(oggiData.getFullYear(), oggiData.getMonth() + 1, 0).getDate();
  // Il confronto può aspettare i dati dell'anno selezionato. Nessun secondo
  // consuntivo se gennaio non ha mesi precedenti o il mese è già completo.
  const confronta = dettagli && (!!bep.data || bep.isError) && anno <= oggiData.getFullYear();
  const servonoMesiInteri = confronta && meseConfronto > 1 && quotaMese < 1;
  const cePrec = useCEriclassificato(anno - 1, 1, meseConfronto, confronta);
  const cePrecMesiInteri = useCEriclassificato(anno - 1, 1, Math.max(1, meseConfronto - 1), servonoMesiInteri);
  const mensile = useCEMensileDettaglio(anno, dettagli && !isMobile && graficiAperti);
  const righeMensili = useMemo(() => serieRicaviCosti(mensile.data?.mesi ?? []).map((r) => ({ mese: r.mese, ricavi: r.ricavi, costi_var: 0, costi_fissi: r.costi })), [mensile.data]);
  const [cfoQuestion, setCfoQuestion] = useState<string>("");
  const [cfoAnswer, setCfoAnswer] = useState<CfoAnswer | null>(null);

  const isPreparingDashboard =
    ce.isLoading || sp.isLoading || cf.isLoading || pfn.isLoading
    || idx.isLoading || com.isLoading || bep.isLoading || bdg.isLoading || rt.isLoading;
  const comparisonError = (confronta && cePrec.isError) || (servonoMesiInteri && cePrecMesiInteri.isError);
  const cassaParziale = (cf.data?.meta.fonti_non_lette?.length ?? 0) > 0;
  const daVerificare = sp.data?.quadratura.quadrato === false || (rt.data != null && rt.data.attendibile !== true);
  const hasPartialDataError = comparisonError || cassaParziale ||
    sp.isError || cf.isError || pfn.isError || idx.isError
    || com.isError || bep.isError || bdg.isError || rt.isError;

  // Estrai voci CE
  const findCe = (codice: string) =>
    ce.data?.voci.find((v) => v.codice === codice)?.valore ?? 0;
  const ricavi = findCe("01");
  const daClassificare = findCe(CODICE_NON_CLASSIFICATI);
  // Denominatore margini = PIL (Valore della Produzione, voce "A") come nel tab
  // CE: con rimanenze/LIC a zero coincide coi ricavi, ma appena si popolano i
  // due tab divergerebbero. Fallback ai ricavi se il PIL non c'è ancora.
  const pil    = ce.data?.voci.find(v => v.codice === "A")?.valore ?? ricavi;
  const ebitda = findCe("E");
  const ebit   = findCe("F");
  const utile  = findCe("L");
  const valorePrec = (codice: string) => {
    if (!confronta) return undefined;
    const finoAlMese = cePrec.data?.voci.find((v) => v.codice === codice)?.valore;
    if (finoAlMese == null || quotaMese >= 1) return finoAlMese;
    const mesiInteri = meseConfronto > 1 ? cePrecMesiInteri.data?.voci.find((v) => v.codice === codice)?.valore : 0;
    if (mesiInteri == null) return undefined;
    return mesiInteri + (finoAlMese - mesiInteri) * quotaMese;
  };
  const varPct = (attuale: number, prec: number | undefined) =>
    !ce.data || prec == null || prec === 0 ? null : ((attuale - prec) / Math.abs(prec)) * 100;
  const notaConfronto = annoChiuso
    ? t("Rispetto al {anno}", { anno: anno - 1 })
    : t("Rispetto al 1° gennaio–{giorno} {mese} {anno}", { giorno: oggiData.getDate(), mese: t(MESI_INTERI[meseConfronto - 1]), anno: anno - 1 });

  const obiettivo = useMemo<Obiettivo | null>(() => {
    if (bdg.data?.haBudget && bdg.data.ricavi.budget > 0) {
      return {
        titolo: t("Obiettivo ricavi {anno}", { anno: String(anno ?? "") }),
        fatto: ricavi,
        meta: bdg.data.ricavi.budget,
        nota: t("Con il passo di oggi a fine anno: {previsione}.", { previsione: formatEuroRiquadro(bdg.data.ricavi.previsione) }),
        href: "/azienda/controllo-gestione/budget",
        cta: t("Budget"),
      };
    }
    const b = bep.data;
    if (b && b.bep_fatturato_minimo != null && b.bep_fatturato_minimo > 0) {
      return {
        titolo: t("Fatturato per andare in pari"),
        fatto: b.ricavi_consuntivi,
        meta: b.bep_fatturato_minimo,
        nota: daClassificare > 0
          ? t("Stima: {importo} di costi sono senza una voce e contano come fissi.", { importo: formatEuroRiquadro(daClassificare) })
          : b.gia_raggiunto
          ? b.bep_data ? t("Pareggio raggiunto il {data}: da qui in poi i ricavi lasciano margine.", { data: formatDate(b.bep_data) }) : t("Pareggio raggiunto: da qui in poi i ricavi lasciano margine.")
          : b.bep_data
            ? t("Pareggio previsto il {bep_data}.", { bep_data: formatDate(b.bep_data) })
            : t("Con il passo di oggi il pareggio non arriva entro l'anno."),
        href: `/azienda/controllo-gestione/ce?anno=${anno}&ceView=bep`,
        cta: t("Dettaglio"),
      };
    }
    return null;
  }, [bdg.data, bep.data, anno, ricavi, daClassificare, t]);

  // Mini chart andamento ricavi mensile YTD
  const chartData = useMemo(() => {
    if (!cf.data) return [];
    // Il previsionale parte da oggi: a ottobre sono tre mesi. Il punto «Oggi»
    // (saldo dei conti adesso) dà l'inizio della linea.
    return [
      { mese: t("Oggi"), saldo: cf.data.meta.saldo_apertura },
      ...cf.data.mesi.map((m) => ({
        mese: t("Fine {mese}", { mese: t(MESI_LABELS[m.mese - 1]).toLowerCase() }),
        saldo: m.saldo_fine,
      })),
    ];
  }, [cf.data, t]);

  const worstCashMonth = useMemo(() => {
    const mesi = cf.data?.mesi ?? [];
    if (mesi.length === 0) return null;
    return mesi.reduce((worst, month) =>
      month.saldo_fine < worst.saldo_fine ? month : worst,
    );
  }, [cf.data]);

  const budgetRicavi = useMemo(
    // Solo se il budget c'è: senza, ogni confronto sarebbe contro zero.
    () => (bdg.data?.haBudget ? bdg.data.righe.find((v) => v.codice === "01") ?? null : null),
    [bdg.data],
  );

  // Alerts
  const alerts = useMemo(() => {
    const out: Array<{ severity: "rosso" | "giallo" | "verde"; testo: string; href?: string }> = [];

    if (cf.data) {
      const sottoZeroMonths = cf.data.mesi.filter((m) => m.sotto_zero);
      if (sottoZeroMonths.length > 0) {
        const primo = sottoZeroMonths[0];
        out.push({
          severity: "rosso",
          testo: t("Cassa sotto zero a {mese} ({saldo_fine}). Verifica scadenze ed entrate previste.", { mese: t(MESI_INTERI[primo.mese - 1]), saldo_fine: formatCurrency(primo.saldo_fine) }),
          href: "/azienda/controllo-gestione/cash-flow",
        });
      }
    }

    if (com.data && com.data.kpi.n_in_perdita > 0) {
      out.push({
        severity: "rosso",
        testo: (com.data.kpi.n_in_perdita === 1 ? t("{n} commessa stimata in perdita a fine lavori (margine atteso sotto zero, aperte e chiuse).", { n: com.data.kpi.n_in_perdita }) : t("{n} commesse stimate in perdita a fine lavori (margine atteso sotto zero, aperte e chiuse).", { n: com.data.kpi.n_in_perdita })),
        href: "/azienda/controllo-gestione/commesse",
      });
    }

    if (bep.data && bep.data.bep_data && !bep.data.gia_raggiunto) {
      out.push({
        severity: "giallo",
        testo: t("Break Even Point previsto per il {bep_data} ({giorni_residui} giorni residui).", { bep_data: formatDate(bep.data.bep_data), giorni_residui: bep.data.giorni_residui }),
      });
    }

    if (idx.data?.altman.classe === "distress") {
      out.push({
        severity: "rosso",
        testo: t("Punteggio di solidità (Z-score di Altman) in zona di pericolo: {z_score}. Rischio di insolvenza elevato.", { z_score: formatNumero(idx.data.altman.z_score, 2) }),
        href: "/azienda/controllo-gestione/indici",
      });
    } else if (idx.data?.altman.classe === "grey") {
      out.push({
        severity: "giallo",
        testo: t("Punteggio di solidità (Z-score di Altman) in zona grigia: {z_score}. Da tenere d'occhio.", { z_score: formatNumero(idx.data.altman.z_score, 2) }),
        href: "/azienda/controllo-gestione/indici",
      });
    }

    if (idx.data?.dscr.valore != null && idx.data.dscr.valore < 1.2 && idx.data.dscr.classe !== "na") {
      out.push({
        severity: "giallo",
        testo: t("Copertura delle rate (DSCR) {valore}: sotto la soglia delle banche (1,20). Rinnovare o ottenere mutui sarà difficile.", { valore: formatNumero(idx.data.dscr.valore, 2) }),
        href: "/azienda/controllo-gestione/indici",
      });
    }

    // Variance budget critica
    if (budgetRicavi) {
      if (budgetRicavi.semaforo === "rosso") {
        out.push({
          severity: "rosso",
          testo: t("Ricavi previsti a fine anno {scostamentoPct} rispetto al budget: sotto l'obiettivo.", { scostamentoPct: formatPct(budgetRicavi.scostamentoPct, 0, true) }),
          href: "/azienda/controllo-gestione/budget",
        });
      }
    }

    if (out.length === 0 && isPreparingDashboard) {
      out.push({
        severity: "giallo",
        testo: t("Indicatori in aggiornamento: le segnalazioni si ricalcolano appena arrivano tutti i dati."),
      });
    } else if (out.length === 0 && hasPartialDataError) {
      out.push({ severity: "giallo", testo: t("Alcuni indicatori non sono aggiornati") });
    } else if (out.length === 0 && daVerificare) {
      out.push({ severity: "giallo", testo: t("Dati da riconciliare."), href: "/azienda/controllo-gestione/health" });
    } else if (out.length === 0) {
      out.push({ severity: "verde", testo: t("Nessuna criticità rilevata. Tutti gli indicatori in range.") });
    }
    return out;
  }, [cf.data, com.data, bep.data, idx.data, budgetRicavi, isPreparingDashboard, hasPartialDataError, daVerificare, t]);

  const recommendedActions = useMemo<RecommendedAction[]>(() => {
    const out: RecommendedAction[] = [];

    if (isPreparingDashboard) {
      out.push({
        id: "dati-in-aggiornamento",
        priority: "bassa",
        title: t("Sto aggiornando gli indicatori direzionali"),
        reason: t("Alcuni dati potrebbero ancora arrivare: le priorità si aggiornano automaticamente."),
        impact: t("Evita una pagina vuota e mantiene leggibile lo stato del modulo."),
        owner: t("Sistema"),
        due: t("Ora"),
        href: "/azienda/controllo-gestione/health",
        cta: t("Vedi controllo dei dati"),
      });
    }

    if (sp.data && !sp.data.quadratura.quadrato) {
      out.push({
        id: "quadratura-bilancio",
        priority: "alta",
        title: t("Riconcilia il bilancio prima di usarlo per decisioni"),
        reason: t("Attivo e passivo differiscono di {valore}: nella scheda Stato patrimoniale trovi le voci che mancano.", { valore: formatCurrency(Math.abs(sp.data.quadratura.differenza)) }),
        impact: t("Evita analisi e report banca basati su dati non quadrati."),
        owner: t("Amministrazione"),
        due: t("Oggi"),
        href: "/azienda/controllo-gestione/sp",
        cta: t("Apri stato patrimoniale"),
      });
    }

    if (worstCashMonth?.sotto_zero) {
      out.push({
        id: "cassa-negativa",
        priority: "alta",
        title: t("Metti in sicurezza la cassa di {mese}", { mese: t(MESI_INTERI[worstCashMonth.mese - 1]) }),
        reason: t("Il saldo previsto scende a {saldo_fine}.", { saldo_fine: formatCurrency(worstCashMonth.saldo_fine) }),
        impact: t("Priorità a incassi, scadenze fornitori e uscite rinviabili."),
        owner: t("Titolare + amministrazione"),
        due: t("Entro 48h"),
        href: "/azienda/controllo-gestione/cash-flow",
        cta: t("Apri cash flow"),
      });
    }

    if ((com.data?.kpi.n_in_perdita ?? 0) > 0) {
      out.push({
        id: "commesse-in-perdita",
        priority: "alta",
        title: t("Rivedi subito le commesse in perdita"),
        reason: t("{valore} commesse stanno erodendo margine.", { valore: com.data?.kpi.n_in_perdita ?? 0 }),
        impact: t("Margine atteso totale: {valore}.", { valore: formatCurrency(com.data?.kpi.margine_atteso_totale ?? 0) }),
        owner: t("Responsabile commesse"),
        due: t("Questa settimana"),
        href: "/azienda/controllo-gestione/commesse",
        cta: t("Apri commesse"),
      });
    }

    if (budgetRicavi?.semaforo === "rosso") {
      out.push({
        id: "budget-ricavi",
        priority: "media",
        title: t("Riallinea forecast ricavi e piano commerciale"),
        reason: t("Ricavi previsti a fine anno {scostamentoPct} rispetto al budget.", { scostamentoPct: formatPct(budgetRicavi.scostamentoPct, 0, true) }),
        impact: t("Serve una decisione: recupero vendite, revisione target o taglio costi."),
        owner: t("Direzione commerciale"),
        due: t("Entro 7 giorni"),
        href: "/azienda/controllo-gestione/budget",
        cta: t("Apri budget"),
      });
    }

    if (rt.data && !isRatingAtLeast(rt.data.classe, "BBB")) {
      out.push({
        id: "rating-bancario",
        priority: "media",
        title: t("Prepara un piano per migliorare il rating bancario"),
        reason: t("Classe attuale {classe}, punteggio {score}.", { classe: rt.data.classe, score: formatNumero(rt.data.score, 1) }),
        impact: t("Migliora negoziazione bancaria e accesso a nuove linee."),
        owner: t("Direzione + consulente"),
        due: t("Entro mese"),
        href: "/azienda/controllo-gestione/rating",
        cta: t("Apri rating"),
      });
    }

    if (pfn.data && ebitda > 0 && pfn.data.pfn / ebitda > 1.5) {
      out.push({
        id: "pfn-ebitda",
        priority: "media",
        title: t("Riduci l'indebitamento rispetto alla marginalità"),
        reason: t("Debiti finanziari netti pari a {valore} anni di margine (PFN/EBITDA): le banche guardano con attenzione sopra 1,5.", { valore: formatNumero(pfn.data.pfn / ebitda, 1) }),
        impact: t("Riduce pressione su cassa, rating e rinnovo fidi."),
        owner: t("Direzione finanziaria"),
        due: t("Prossimi 30 giorni"),
        href: "/azienda/controllo-gestione/pfn-debiti",
        cta: t("Apri PFN"),
      });
    }

    if (out.length === 0 && !hasPartialDataError) {
      out.push({
        id: "nessuna-criticita",
        priority: "bassa",
        title: t("Mantieni il ritmo e consolida i dati"),
        reason: t("Gli indicatori principali non mostrano blocchi immediati."),
        impact: t("Usa il mese per migliorare forecast, note e classificazioni."),
        owner: t("Direzione"),
        due: t("Mensile"),
        href: "/azienda/controllo-gestione/health",
        cta: t("Controlla dati"),
      });
    }

    return out
      .sort((a, b) => ACTION_PRIORITY_ORDER[a.priority] - ACTION_PRIORITY_ORDER[b.priority])
      .slice(0, 4);
  }, [isPreparingDashboard, hasPartialDataError, sp.data, worstCashMonth, com.data, budgetRicavi, rt.data, pfn.data, ebitda, t]);

  const cfoContext: CfoContext = useMemo(() => ({
    anno,
    ricavi,
    pil,
    ebitda,
    utile,
    saldoChiusura: cf.data?.meta.saldo_chiusura ?? null,
    saldoMinimo: worstCashMonth?.saldo_fine ?? null,
    meseSaldoMinimo: worstCashMonth ? MESI_LABELS[worstCashMonth.mese - 1] : null,
    pfn: pfn.data?.pfn ?? null,
    ratingClasse: rt.data?.attendibile === true ? rt.data.classe : null,
    ratingScore: rt.data?.attendibile === true ? rt.data.score : null,
    commesseInPerdita: com.data?.kpi.n_in_perdita ?? 0,
    margineAttesoCommesse: com.data?.kpi.margine_atteso_totale ?? null,
    budgetRicaviVariancePct: budgetRicavi?.scostamentoPct ?? null,
    bilancioQuadrato: sp.data?.quadratura.quadrato ?? null,
    azioni: recommendedActions,
  }), [
    anno,
    ricavi,
    pil,
    ebitda,
    utile,
    cf.data,
    worstCashMonth,
    pfn.data,
    rt.data,
    com.data,
    budgetRicavi,
    sp.data,
    recommendedActions,
  ]);

  const handleCfoQuestion = (question = cfoQuestion) => {
    const cleanQuestion = question.trim();
    if (!cleanQuestion) return;
    setCfoQuestion(cleanQuestion);
    setCfoAnswer(buildCfoAnswer(cleanQuestion, cfoContext, t));
  };

  if (ce.isError) {
    return (
      <ErrorBlock
        onRetry={() => {
          void ce.refetch();
        }}
      />
    );
  }

  const fonti = [
    { nome: t("Conto economico"), q: ce, pagina: "ce" },
    { nome: t("Stato patrimoniale"), q: sp, pagina: "sp", verifica: sp.data?.quadratura.quadrato === false },
    { nome: t("Commesse"), q: com, pagina: "commesse" },
    { nome: t("Punto di pareggio"), q: bep, pagina: "ce" },
    { nome: t("Budget"), q: bdg, pagina: "budget" },
    { nome: t("Rating bancario"), q: rt, pagina: "rating", verifica: rt.data && rt.data.attendibile !== true },
    { nome: t("Indici avanzati"), q: idx, pagina: "indici" },
    { nome: t("PFN & Debiti"), q: pfn, pagina: "pfn-debiti" },
    ...(!annoChiuso ? [{ nome: t("Cassa"), q: cf, pagina: "cash-flow", parziale: cassaParziale }] : []),
    ...(confronta ? [{ nome: t("Confronto") + " · " + (anno - 1), q: cePrec, pagina: "ce" }] : []),
    ...(servonoMesiInteri ? [{ nome: t("Confronto") + " · 01–" + (meseConfronto - 1) + "/" + (anno - 1), q: cePrecMesiInteri, pagina: "ce" }] : []),
    ...(!isMobile && graficiAperti ? [{ nome: t("Mensile"), q: mensile, pagina: "ce" }] : []),
  ];
  const inCorso = fonti.some(({ q }) => q.isFetching || q.isLoading);
  const parziale = hasPartialDataError || fonti.some(({ q }) => q.isError);
  const statoFonti = fonti.some(({ q }) => q.isLoading) ? t("Aggiornamento in corso") : parziale ? t("Dati parziali")
    : daVerificare ? t("Dati da riconciliare.") : t("Fonti caricate");

  // MP-DIR-001 Fase 2.1 — Empty state quando la company ha la feature attiva
  // ma nessun dato classificato. Riconosciamo "empty" se le 4 voci principali
  // del CE riclassificato sono tutte a zero (no ricavi, no ebitda, no ebit,
  // no utile) E il cash flow non ha mesi popolati.
  const isCogestEmpty =
    ricavi === 0 && ebitda === 0 && ebit === 0 && utile === 0
    && (cf.data?.mesi?.length ?? 0) === 0
    && (com.data?.righe?.length ?? 0) === 0;

  if (ce.data && !cf.isLoading && !com.isLoading && !hasPartialDataError && !isPreparingDashboard && !daVerificare && isCogestEmpty) {
    return <CogestEmptyState />;
  }

  // Da 640 prima i numeri, poi cassa e obiettivo, poi ricavi/costi e avvisi,
  // in fondo regia e assistente. Sul telefono l'ordine resta quello del codice.
  const datiCassa = chartData.map((p, i) => ({
    etichetta: p.mese,
    etichettaLunga: i === 0 ? "oggi" : p.mese.toLowerCase(),
    valore: p.saldo,
  }));
  const minimoCassa = datiCassa.length > 0 ? datiCassa.reduce((a, b) => (b.valore < a.valore ? b : a)) : null;
  // 15/11/2026: niente percentuale su una cassa di partenza negativa (+433% da −48.514 €).
  const pctCassa = cf.data && cf.data.meta.saldo_apertura > 0
    ? ((cf.data.meta.saldo_chiusura - cf.data.meta.saldo_apertura) / Math.abs(cf.data.meta.saldo_apertura)) * 100
    : null;

  // Le tre risposte in testa: solo dati già letti qui sopra, nessuna lettura in più.
  const conto = "/azienda/controllo-gestione/ce", cassa = "/azienda/controllo-gestione/cash-flow", cantieri = "/azienda/controllo-gestione/commesse";
  const guadagno: DatiRisposta | null = !ce.data ? null
    : ricavi === 0 && utile === 0
      ? { tono: "manca", frase: t("Nel {anno} non ci sono ancora ricavi né costi.", { anno }), perche: t("Registra le fatture e qui trovi quanto guadagni."), to: "/azienda/documenti", cta: t("Vai alle fatture") }
      : {
          // Con dati ancora da riconciliare l'utile è una stima: niente segno verde, come nel Conto economico.
          tono: utile < 0 ? "male" : rt.data && rt.data.attendibile !== true ? "attenzione" : "bene",
          frase: annoChiuso
            ? utile >= 0 ? t("Sì: nel {anno} l'utile è di {importo}.", { anno, importo: formatEuroRiquadro(utile) }) : t("No: il {anno} è in perdita di {importo}.", { anno, importo: formatEuroRiquadro(-utile) })
            : utile >= 0 ? t("Sì: per il {anno} l'utile previsto è di {importo}.", { anno, importo: formatEuroRiquadro(utile) }) : t("No: per il {anno} è prevista una perdita di {importo}.", { anno, importo: formatEuroRiquadro(-utile) }),
          perche: pil > 0
            ? utile >= 0 ? t("Ogni 100 € di ricavi te ne restano {n}, tolti tutti i costi e le tasse stimate.", { n: formatNumero((utile / pil) * 100, 0) }) : t("Ogni 100 € di ricavi ne perdi {n}.", { n: formatNumero((-utile / pil) * 100, 0) })
            : t("Ci sono costi ma ancora nessun ricavo."),
          to: isMobile ? undefined : conto, cta: t("Vedi da cosa dipende"),
        };
  const soldi: DatiRisposta | null = annoChiuso
    ? { tono: "manca", frase: t("La previsione di cassa vale solo da oggi in avanti."), perche: t("Per il {anno} trovi i movimenti già registrati.", { anno }), to: cassa, cta: t("Vedi la cassa") }
    : cf.isError && !cf.data ? { tono: "manca", frase: t("La cassa non è stata letta."), perche: t("Premi «Riprova indicatori» qui sotto.") }
    : !cf.data ? null
    : {
        tono: cf.data.meta.saldo_apertura < 0 || worstCashMonth?.sotto_zero ? "male" : cassaParziale ? "attenzione" : "bene",
        frase: cf.data.meta.saldo_apertura < 0
          ? t("No: oggi i conti sono sotto di {importo}.", { importo: formatEuroRiquadro(-cf.data.meta.saldo_apertura) })
          : worstCashMonth?.sotto_zero
            ? t("Oggi hai {importo}, ma a fine {mese} vai sotto di {sotto}.", { importo: formatEuroRiquadro(cf.data.meta.saldo_apertura), mese: t(MESI_INTERI[worstCashMonth.mese - 1]), sotto: formatEuroRiquadro(-worstCashMonth.saldo_fine) })
            : t("Sì: oggi hai {importo} sui conti.", { importo: formatEuroRiquadro(cf.data.meta.saldo_apertura) }),
        perche: [
          t("A fine anno ne prevedi {importo}.", { importo: formatEuroRiquadro(cf.data.meta.saldo_chiusura) }),
          cassaParziale ? t("Il numero è parziale: alcune fonti non sono state lette.") : "",
        ].filter(Boolean).join(" "),
        to: cassa, cta: t("Vedi entrate e uscite"),
      };
  const righeCantieri = com.data?.righe ?? [];
  const peggiori = righeCantieri.filter((r) => r.margine_atteso != null && r.margine_atteso < 0)
    .sort((a, b) => (a.margine_atteso ?? 0) - (b.margine_atteso ?? 0));
  const nonValutabili = righeCantieri.filter((r) => r.semaforo === "grigio").length;
  const inPerdita = com.data?.kpi.n_in_perdita ?? 0;
  const lavori: DatiRisposta | null = com.isError && !com.data ? { tono: "manca", frase: t("I cantieri non sono stati letti."), perche: t("Premi «Riprova indicatori» qui sotto.") }
    : !com.data ? null
    : righeCantieri.length === 0 ? { tono: "manca", frase: t("Nel {anno} non c'è ancora nessuna commessa.", { anno }), to: "/azienda/ordini", cta: t("Vai alle commesse") }
    : {
        tono: inPerdita > 0 ? "male" : nonValutabili === righeCantieri.length ? "manca" : "bene",
        frase: inPerdita > 0
          ? inPerdita === 1 ? t("Un cantiere su {tot} finirà in perdita, di questo passo.", { tot: righeCantieri.length }) : t("{n} cantieri su {tot} finiranno in perdita, di questo passo.", { n: inPerdita, tot: righeCantieri.length })
          : nonValutabili === righeCantieri.length ? t("Non si può ancora dire: mancano i costi o i lavori sono appena iniziati.")
          : t("Nessuno: non ci sono cantieri previsti in perdita."),
        perche: [
          peggiori[0] ? t("Il peggiore è {nome}: {importo}.", { nome: peggiori[0].description || peggiori[0].order_code || "—", importo: formatEuroRiquadro(peggiori[0].margine_atteso ?? 0) }) : "",
          nonValutabili > 0 && nonValutabili < righeCantieri.length ? (nonValutabili === 1 ? t("Uno non si può ancora valutare.") : t("Altri {n} non si possono ancora valutare.", { n: nonValutabili })) : "",
        ].filter(Boolean).join(" "),
        to: inPerdita > 0 ? `${cantieri}?ordina=perdita` : cantieri, cta: t("Vedi i cantieri"),
      };

  // I riquadri della parte bassa, messi in fila in un modo al telefono e in un altro da tablet.
  const cardCassa = (
    <Comparsa indice={6} className="min-w-0">
    <Card className={CARD_CG}>
      <CardHeader className="flex-row items-center justify-between gap-2 space-y-0 p-4 pb-3">
        <CardTitle className="flex items-center gap-2 text-sm">
          <IconaTitolo><Banknote className="h-3.5 w-3.5" /></IconaTitolo>
          {t("Cassa prevista da oggi a fine {anno}", { anno })}
        </CardTitle>
        <Link to="/azienda/controllo-gestione/cash-flow" className="shrink-0 text-xs font-medium text-primary underline-offset-2 hover:underline">
          {t("Cassa →")}
        </Link>
      </CardHeader>
      <CardContent>
        {(cf.isLoading || (!annoChiuso && !dettagli)) && !cf.data ? (
          <div className="flex h-56 items-center justify-center rounded-xl border border-dashed text-sm text-muted-foreground">
            {t("Dati cassa in aggiornamento...")}
          </div>
        ) : anno < new Date().getFullYear() ? (
          <p className="text-sm text-muted-foreground">{t("Per il {anno} consulta i movimenti registrati. Il previsionale parte dal mese corrente.", { anno: String(anno ?? "") })}</p>
        ) : cf.isError && !cf.data ? (
          <ErrorBlock onRetry={() => void cf.refetch()} />
        ) : datiCassa.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("Nessun dato di cassa.")}</p>
        ) : isMobile ? (
          // Telefono: niente grafico (illeggibile a 375px e pesante da
          // montare), i tre numeri che contano.
          <FasciaNumeri>
            <StatGrafico etichetta={t("Oggi")} valore={formatEuroRiquadro(datiCassa[0].valore)} />
            <StatGrafico
              etichetta={t("Più bassa")}
              valore={formatEuroRiquadro(minimoCassa?.valore ?? 0)}
              nota={minimoCassa?.etichettaLunga}
              tono={(minimoCassa?.valore ?? 0) < 0 ? "cattivo" : "neutro"}
            />
            <StatGrafico
              etichetta={t("Fine anno")}
              valore={formatEuroRiquadro(datiCassa[datiCassa.length - 1].valore)}
              tono={datiCassa[datiCassa.length - 1].valore < 0 ? "cattivo" : "neutro"}
            />
          </FasciaNumeri>
        ) : (
          <GraficoAndamento
            dati={datiCassa}
            nomeSerie={t("Saldo")}
            lineaZero
            notaVariazione={t("da oggi a fine anno")}
            altezza={180}
          />
        )}
      </CardContent>
    </Card>
    </Comparsa>
  );
  const colonnaLato = (
    <div className="grid content-start gap-3 sm:grid-cols-2 lg:grid-cols-1">
      <Comparsa indice={7}>
        <CardObiettivo obiettivo={obiettivo} anno={anno} caricamento={bdg.isLoading || bep.isLoading || ce.isLoading} />
      </Comparsa>
      {/* Mobile no: ripete i numeri della scheda Commesse, accanto. */}
      <Comparsa indice={8} className="max-sm:hidden">
        <CardCantieri com={com} />
      </Comparsa>
    </div>
  );
  const cardRicaviCosti = (
    <Comparsa indice={9} className="min-w-0">
    <Card className={CARD_CG}>
      <CardHeader className="flex-row items-center justify-between gap-2 space-y-0 p-4 pb-3">
        <CardTitle className="flex items-center gap-2">
          <IconaTitolo><BarChart3 className="h-3.5 w-3.5" /></IconaTitolo>
          {t("Ricavi e costi mese per mese")}
        </CardTitle>
        <Link to="/azienda/controllo-gestione/ce" className="shrink-0 text-xs font-medium text-primary underline-offset-2 hover:underline">
          {t("Conto economico →")}
        </Link>
      </CardHeader>
      <CardContent>
        {mensile.isLoading && !mensile.data ? (
          <div className="flex h-56 items-center justify-center rounded-xl border border-dashed text-sm text-muted-foreground">
            {t("Dati mensili in aggiornamento...")}
          </div>
        ) : mensile.isError ? (
          <ErrorBlock title={t("Dati mensili non disponibili.")} onRetry={() => void mensile.refetch()} />
        ) : (
          <GraficoRicaviCosti righe={righeMensili} />
        )}
      </CardContent>
    </Card>
    </Comparsa>
  );
  const cardAvvisi = (
    <Comparsa indice={10} className="min-w-0">
    <Card className={CARD_CG}>
      <CardHeader className="flex-row items-center justify-between gap-2 space-y-0 p-4 pb-3">
        <CardTitle className="flex items-center gap-2 text-sm">
          <IconaTitolo><AlertTriangle className="h-3.5 w-3.5" /></IconaTitolo>
          {t("Da guardare adesso")}
        </CardTitle>
        <Badge variant="outline" className="shrink-0 tabular-nums">{alerts.filter((a) => a.severity !== "verde").length}</Badge>
      </CardHeader>
      <CardContent>
        <ul className="divide-y">
          {alerts.map((a, i) => (
            <li
              key={i}
              className={cn(
                "flex items-start gap-2.5 py-2.5 text-[13px] leading-snug first:pt-0 last:pb-0",
              )}
            >
              <span
                className={cn(
                  "mt-1.5 inline-block h-1.5 w-1.5 shrink-0 rounded-full",
                  a.severity === "rosso"  && "bg-red-600",
                  a.severity === "giallo" && "bg-orange-500",
                  a.severity === "verde"  && "bg-emerald-500",
                )}
              />
              <div className="min-w-0 flex-1 sm:flex sm:items-start sm:justify-between sm:gap-4">
                <p>{a.testo}</p>
                {a.href && (!isMobile || /cash-flow|commesse/.test(a.href)) && (
                  <Link to={a.href} className="mt-0.5 inline-block shrink-0 text-xs font-medium text-primary underline-offset-2 hover:underline sm:mt-0">
                    {t("Vedi →")}
                  </Link>
                )}
              </div>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
    </Comparsa>
  );

  const cardPeggiori = peggiori.length > 0 && (
    <Card className={CARD_CG}>
      <CardHeader className="flex-row items-center justify-between gap-2 space-y-0 p-4 pb-2">
        <CardTitle>{t("I cantieri che perdono di più")}</CardTitle>
        <Link to={`${cantieri}?ordina=perdita`} className="shrink-0 text-xs font-medium text-primary underline-offset-2 hover:underline">{t("Vedi tutti →")}</Link>
      </CardHeader>
      <CardContent className="pb-2">
        <ul className="divide-y">
          {peggiori.slice(0, 5).map((r) => (
            <li key={r.id}>
              <Link to={`/azienda/ordini/${r.id}`} className="flex items-center gap-3 py-2 text-[13px] hover:underline">
                <span className="min-w-0 flex-1 truncate" title={r.description ?? undefined}><span className="mr-1.5 text-xs text-muted-foreground">{r.order_code}</span>{r.description}</span>
                <span className="w-40 shrink-0 truncate text-muted-foreground max-lg:hidden">{r.cliente ?? "—"}</span>
                <span className="w-24 shrink-0 text-right font-semibold tabular-nums text-red-700 dark:text-red-400">{formatEuroRiquadro(r.margine_atteso ?? 0)}</span>
                <span className="w-14 shrink-0 text-right tabular-nums text-muted-foreground">{r.margine_atteso_perc != null ? formatPct(r.margine_atteso_perc, 0) : "—"}</span>
              </Link>
            </li>
          ))}
        </ul>
        <p className="border-t py-2 text-[11px] text-muted-foreground">{t("Stima a fine lavori: contratto meno costi, se si continua a spendere come finora.")}</p>
      </CardContent>
    </Card>
  );
  const regia = (parte: "tutto" | "regia" | "assistente") => (
        <DashboardActionCenter
          parte={parte}
          pronto={!isPreparingDashboard && !hasPartialDataError}
          // 14/11/2026: cassa sotto zero, commesse in perdita e budget stanno già negli
          // avvisi, con il loro link: qui non si ripetono (l'assistente li riceve lo stesso).
          // La quadratura è già nell'avviso «Dati da riconciliare», quando c'è.
          actions={recommendedActions.filter((a) => !AZIONI_GIA_NEGLI_AVVISI.has(a.id) && !(a.id === "quadratura-bilancio" && rt.data && rt.data.attendibile !== true))}
          cassaSotto={!!cf.data && (cf.data.meta.saldo_apertura < 0 || cf.data.mesi.some((m) => m.sotto_zero))}
          cfoQuestion={cfoQuestion}
          cfoAnswer={cfoAnswer}
          onQuestionChange={setCfoQuestion}
          onAsk={handleCfoQuestion}
        />
  );
  const comandi = (
    <>
      {!isMobile && <BottoneGrafici aperti={graficiAperti} onCambia={setGraficiAperti} />}
      <EsportaMenu anno={anno} sezioni={["ce", "sp", "pfn", "indici", "rating", "bep", "commesse"]} titolo="Riepilogo del controllo di gestione" label={isMobile ? "Scarica" : "Scarica il riepilogo"} />
    </>
  );

  return (
    <div className="space-y-3 sm:flex sm:flex-col sm:gap-3 sm:space-y-0">
      <div className="grid grid-cols-1 gap-3 sm:order-first lg:grid-cols-3">
        <RispostaGrande domanda={t("Sto guadagnando?")} risposta={guadagno} />
        <RispostaGrande domanda={t("Ho soldi?")} risposta={soldi} />
        <RispostaGrande domanda={t("Quali cantieri vanno male?")} risposta={lavori} />
      </div>
      <div className="flex flex-col-reverse gap-3 empty:hidden sm:order-3 sm:flex-row sm:items-start sm:has-[>div:only-child:empty]:hidden">
        <div className="min-w-0 flex-1 space-y-2 empty:hidden">
          {hasPartialDataError && (
            <PartialDataWarning
              onRetry={() => {
                for (const q of [sp, pfn, idx, com, bep, bdg, rt]) {
                  if (q.isError) void q.refetch();
                }
                if ((cf.isError || cassaParziale) && anno >= oggiData.getFullYear()) void cf.refetch();
                if (confronta && cePrec.isError) void cePrec.refetch();
                if (servonoMesiInteri && cePrecMesiInteri.isError) void cePrecMesiInteri.refetch();
              }}
            />
          )}
          {rt.data && rt.data.attendibile !== true && (
            <div role="alert" className="rounded-xl border bg-card px-3 py-2 text-sm">
              <strong>{t("Dati da riconciliare.")}</strong> {t("Il rating è provvisorio.")} {(rt.data.motivi ?? []).map(formatImportiNelTesto).join(" · ")}{" "}
              <Link className="underline" to="/azienda/controllo-gestione/health">{t("Apri controlli dei dati")}</Link>
            </div>
          )}
        </div>
      </div>
      {/* Top: 6 KPI macro (tre per riga da 768, sei da 1280) con la variazione */}
      <StrisciaNumeri className="shrink-0 sm:order-2">
        <KPIMacro
          label={t("Ricavi")}
          value={ce.data ? ricavi : null}
          sub={t("Fatturato {anno}, IVA esclusa", { anno: anno })}
          spiegazione={t("Fatture emesse nell'anno, senza IVA.")}
          tone="blue"
          href="/azienda/controllo-gestione/ce"
          variazione={varPct(ricavi, valorePrec("01"))}
          notaVariazione={notaConfronto}
        />
        <KPIMacro
          label={t("Margine operativo (EBITDA)")}
          value={ce.data ? ebitda : null}
          sub={ce.data && pil > 0 ? t("Margine {valore}", { valore: formatPct((ebitda / pil) * 100) }) : "—"}
          spiegazione={t("EBITDA (MOL): quanto resta dei ricavi dopo materiali, lavorazioni, personale e spese generali, prima di ammortamenti, interessi e tasse.")}
          tone={ebitda >= 0 ? "green" : "red"}
          href="/azienda/controllo-gestione/ce"
          variazione={annoChiuso ? varPct(ebitda, valorePrec("E")) : null}
          notaVariazione={notaConfronto}
        />
        <KPIMacro
          label={t("Utile previsto")}
          value={ce.data ? utile : null}
          sub={ce.data && pil > 0 ? t("Margine {valore}", { valore: formatPct((utile / pil) * 100) }) : "—"}
          spiegazione={t("Utile dopo ammortamenti, interessi e imposte stimate. Per l'anno in corso comprende i costi già programmati.")}
          tone={utile >= 0 ? "green" : "red"}
          href="/azienda/controllo-gestione/ce"
          variazione={annoChiuso ? varPct(utile, valorePrec("L")) : null}
          notaVariazione={notaConfronto}
        />
        <KPIMacro
          label={t("Cassa fine anno prevista")}
          value={cf.data ? cf.data.meta.saldo_chiusura : null}
          sub={cf.data ? t("Oggi {saldo_apertura}", { saldo_apertura: formatEuroRiquadro(cf.data.meta.saldo_apertura) }) : anno < new Date().getFullYear() ? t("Per gli anni chiusi vedi Cash Flow") : "—"}
          spiegazione={t("Saldo dei conti a fine anno: saldo di oggi più incassi attesi meno pagamenti in scadenza.")}
          tone={!cf.data ? "neutral" : cf.data.meta.saldo_chiusura >= 0 ? "green" : "red"}
          href="/azienda/controllo-gestione/cash-flow"
          variazione={pctCassa}
          notaVariazione={t("rispetto al saldo di oggi")}
        />
        <KPIMacro
          label={t("Debiti netti (PFN)")}
          value={pfn.data ? pfn.data.pfn : null}
          sub={pfn.data ? (pfn.data.pfn > 0 ? t("Più debiti che liquidità") : t("Più liquidità che debiti")) : "—"}
          spiegazione={t("PFN (posizione finanziaria netta): mutui e scoperti meno soldi in banca. Sotto zero vuol dire che la liquidità copre i debiti.")}
          tone={!pfn.data ? "neutral" : pfn.data.pfn > 0 ? "amber" : "green"}
          href="/azienda/controllo-gestione/pfn-debiti"
        />
        <KPIMacro
          label={t("Rating bancario")}
          value={rt.data ? rt.data.attendibile === true ? rt.data.classe : t("Provvisorio") : "—"}
          sub={rt.data ? rt.data.attendibile === true ? t("Punteggio {score} · stima interna", { score: formatNumero(rt.data.score, 1) }) : t("Stima {classe}, dati da riconciliare", { classe: rt.data.classe }) : "—"}
          spiegazione={t("Stima interna di come una banca giudica l'azienda, da AAA (ottimo) a CCC. Non è il rating ufficiale della banca.")}
          tone={!rt.data ? "neutral" : rt.data.attendibile !== true ? "amber"
                : (rt.data.classe === "AAA" || rt.data.classe === "AA" || rt.data.classe === "A") ? "green"
                : (rt.data.classe === "BBB" || rt.data.classe === "BB") ? "blue"
                : "red"}
          href="/azienda/controllo-gestione/rating"
        />
      </StrisciaNumeri>

      {isMobile ? (
        <>
          {/* Telefono: com'era — cassa (i tre numeri) e obiettivo, poi gli avvisi. */}
          <div className="grid grid-cols-1 gap-3">
            {cardCassa}
            {colonnaLato}
          </div>
          <div className="grid grid-cols-1 gap-3">
            {cardAvvisi}
            {regia("tutto")}
          </div>
        </>
      ) : (
        <>
          {/* 25/11/2026: da tablet gli avvisi salgono subito sotto i numeri, accanto a
              obiettivo e cantieri; i due grafici si aprono col bottone «Grafici». */}
          <div className="grid grid-cols-1 gap-3 sm:order-4 lg:grid-cols-[minmax(0,1fr)_300px] xl:grid-cols-[minmax(0,1fr)_340px]">
            <div className="grid content-start gap-3">
              {cardAvvisi}
              {cardPeggiori}
              {regia("regia")}
              {regia("assistente")}
            </div>
            {colonnaLato}
          </div>
          {graficiAperti && (
            <div className="grid grid-cols-1 gap-3 sm:order-last xl:grid-cols-2">
              {cardCassa}
              {cardRicaviCosti}
            </div>
          )}
        </>
      )}
      <div className="flex items-start gap-2 sm:order-5">
      <div className="flex min-w-0 flex-1 items-start gap-2 rounded-md border bg-card px-3">
        <details className="min-w-0 flex-1 text-sm">
          <summary className="cursor-pointer py-2 text-xs font-medium leading-4">
            {t("Fonti e aggiornamenti")} · <span role="status" className={parziale || daVerificare ? "text-orange-700 dark:text-orange-300" : "text-muted-foreground"}>{statoFonti}</span>
          </summary>
          <div className="mt-2 grid gap-x-6 text-xs md:grid-cols-2">
            {fonti.map(f => (
              <div key={f.nome} className="flex flex-wrap items-center justify-between gap-2 border-t py-2">
                <Link className="hover:underline" to={`/azienda/controllo-gestione/${f.pagina}`}>{f.nome}</Link>
                <span className="text-muted-foreground">
                  {f.q.isLoading || ("isPending" in f.q && f.q.isPending) ? t("Aggiornamento in corso")
                    : f.q.isError ? t("Non disponibile")
                    : "parziale" in f && f.parziale ? t("Dati parziali")
                    : "verifica" in f && f.verifica ? t("Dati da riconciliare.") : ""}
                  {f.q.dataUpdatedAt ? " " + new Date(f.q.dataUpdatedAt).toLocaleString("it-IT", { dateStyle: "short", timeStyle: "short" }) : ""}
                </span>
              </div>
            ))}
          </div>
        </details>
        <button type="button" className="py-1.5 text-xs font-medium text-primary hover:underline disabled:opacity-50"
          disabled={inCorso} onClick={() => {
            setCfoAnswer(null);
            for (const { q } of fonti) void q.refetch({ cancelRefetch: false });
          }}>{t("Aggiorna")}</button>
      </div>
      {!isMobile && <div className="flex shrink-0 items-center gap-2">{comandi}</div>}
      </div>
      {isMobile && <div className="flex justify-end">{comandi}</div>}
    </div>
  );
}

/** Cornice comune dei riquadri della dashboard. */
const CARD_CG = "rounded-xl border bg-card";

function IconaTitolo({ children }: { children: React.ReactNode }) {
  return (
    <span
      className={cn(
        "flex shrink-0 items-center justify-center text-muted-foreground",
      )}
    >
      {children}
    </span>
  );
}

interface Obiettivo {
  titolo: string;
  fatto: number;
  meta: number;
  nota: string;
  href: string;
  cta: string;
}

/**
 * Riquadro dell'obiettivo: il budget dei ricavi se c'è, altrimenti il
 * fatturato che serve per andare in pari (BEP). Barra che cresce all'apertura.
 */
function CardObiettivo({ obiettivo, anno, caricamento }: { obiettivo: Obiettivo | null; anno: number; caricamento: boolean }) {
  const t = useT();
  const scura = cn(CARD_CG, "p-4");
  if (!obiettivo) {
    return (
      <div className={scura}>
        <p className="flex items-center gap-2 text-sm font-semibold [&_svg]:text-muted-foreground">
          <Target className="h-3.5 w-3.5" /> {t("Obiettivo {anno}", { anno })}
        </p>
        <p className="mt-2 text-sm text-muted-foreground">
          {caricamento ? t("Sto calcolando l'obiettivo…") : t("Nessun budget dei ricavi e nessun punto di pareggio calcolabile.")}
        </p>
        {!caricamento && (
          <Link to="/azienda/controllo-gestione/budget" className="mt-3 inline-block text-xs font-medium text-primary underline-offset-2 hover:underline">
            {t("Imposta il budget →")}
          </Link>
        )}
      </div>
    );
  }
  const pct = obiettivo.meta > 0 ? (obiettivo.fatto / obiettivo.meta) * 100 : 0;
  const raggiunto = pct >= 100;
  const manca = Math.max(0, obiettivo.meta - obiettivo.fatto);
  return (
    <div className={scura}>
      <div className="flex items-center justify-between gap-2">
        <p className="flex items-center gap-2 text-sm font-semibold [&_svg]:text-muted-foreground">
          <Target className="h-3.5 w-3.5" /> {obiettivo.titolo}
        </p>
        <Link to={obiettivo.href} className="shrink-0 text-xs font-medium text-primary underline-offset-2 hover:underline">
          {obiettivo.cta} →
        </Link>
      </div>
      <div className="mt-2 flex items-baseline gap-2">
        <span className="text-2xl font-semibold tabular-nums tracking-tight">{formatNumero(Math.min(pct, 999), 0)}%</span>
        <span className="text-xs text-muted-foreground">{raggiunto ? t("raggiunto") : t("fatto")}</span>
      </div>
      <div
        className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(Math.min(pct, 100))}
        aria-label={obiettivo.titolo}
      >
        <div
          className={cn(
            "cg-barra-cresce h-full rounded-full",
            raggiunto ? "bg-emerald-600" : "bg-primary",
          )}
          style={{ width: `${Math.max(2, Math.min(pct, 100))}%` }}
        />
      </div>
      <dl className="mt-2 grid grid-cols-3 gap-2 text-[11px]">
        <div><dt className="text-muted-foreground">{t("Fatto")}</dt><dd className="font-semibold tabular-nums" title={formatCurrency(obiettivo.fatto)}>{formatEuroRiquadro(obiettivo.fatto)}</dd></div>
        <div><dt className="text-muted-foreground">{t("Obiettivo")}</dt><dd className="font-semibold tabular-nums" title={formatCurrency(obiettivo.meta)}>{formatEuroRiquadro(obiettivo.meta)}</dd></div>
        <div><dt className="text-muted-foreground">{t("Manca")}</dt><dd className={cn("font-semibold tabular-nums", manca === 0 && "text-emerald-700 dark:text-emerald-400")}>{manca === 0 ? t("niente") : formatEuroRiquadro(manca)}</dd></div>
      </dl>
      <p className="mt-2 border-t pt-2 text-[11px] text-muted-foreground">{obiettivo.nota}</p>
    </div>
  );
}

/** Riquadro chiaro dei cantieri: conteggi e una barra divisa per stato. */
function CardCantieri({ com }: { com: ReturnType<typeof useMarginalitaCommesse> }) {
  const t = useT();
  const k = com.data?.kpi;
  const totale = k ? k.n_in_corso + k.n_completate : 0;
  return (
    <div className={cn(CARD_CG, "p-4")}>
      <div className="flex items-center justify-between gap-2">
        <p className="flex items-center gap-2 text-sm font-semibold">
          <IconaTitolo><Building className="h-3.5 w-3.5" /></IconaTitolo>
          {t("Cantieri attivi")}
        </p>
        <Link to="/azienda/controllo-gestione/commesse" className="shrink-0 text-xs font-medium text-primary underline-offset-2 hover:underline">
          {t("Commesse →")}
        </Link>
      </div>
      {com.isPending && !com.data ? (
        <p className="mt-3 text-sm text-muted-foreground">{t("Dati cantieri in aggiornamento...")}</p>
      ) : com.isError && !com.data ? (
        <ErrorBlock onRetry={() => void com.refetch()} />
      ) : k ? (
        <>
          {totale > 0 && (
            <div className="mt-3 flex h-1.5 gap-px overflow-hidden rounded-full bg-muted" aria-hidden>
              <div className="cg-barra-cresce bg-primary" style={{ width: `${(k.n_in_corso / totale) * 100}%` }} />
              <div className="cg-barra-cresce bg-muted-foreground/40" style={{ width: `${(k.n_completate / totale) * 100}%` }} />
            </div>
          )}
          <ul className="mt-3 grid grid-cols-3 gap-2">
            <li>
              <p className="text-lg font-semibold tabular-nums leading-none">{k.n_in_corso}</p>
              <p className="mt-1 text-[11px] text-muted-foreground">{t("Da completare")}</p>
            </li>
            <li>
              <p className="text-lg font-semibold tabular-nums leading-none text-emerald-700 dark:text-emerald-700 dark:text-emerald-400">{k.n_completate}</p>
              <p className="mt-1 text-[11px] text-muted-foreground">{t("Completate")}</p>
            </li>
            <li>
              <p className={cn("text-lg font-semibold tabular-nums leading-none", k.n_in_perdita > 0 && "text-red-700 dark:text-red-400")}>{k.n_in_perdita}</p>
              <p className="mt-1 text-[11px] text-muted-foreground">{t("In perdita")}</p>
            </li>
          </ul>
          <p className="mt-2 flex items-center justify-between border-t pt-2 text-xs text-muted-foreground">
            {t("Margine atteso totale")}
            <strong className={cn("tabular-nums", k.margine_atteso_totale < 0 ? "text-red-600 dark:text-red-400" : "text-foreground")}>
              {formatCurrency(k.margine_atteso_totale)}
            </strong>
          </p>
        </>
      ) : (
        <p className="mt-3 text-sm text-muted-foreground">{t("Nessun dato.")}</p>
      )}
    </div>
  );
}

function PartialDataWarning({ onRetry }: { onRetry: () => void }) {
  const t = useT();
  return (
    <div className="flex flex-col gap-2 rounded-xl border bg-card px-3 py-2 text-sm sm:flex-row sm:items-center sm:justify-between">
      <div className="flex items-start gap-2">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-orange-600" />
        <div>
          <p className="font-medium">{t("Alcuni indicatori non sono aggiornati")}</p>
        </div>
      </div>
      <Button type="button" variant="outline" size="sm" onClick={onRetry}>
        {t("Riprova indicatori")}
      </Button>
    </div>
  );
}

function DashboardActionCenter({
  parte = "tutto",
  pronto,
  actions,
  cassaSotto,
  cfoQuestion,
  cfoAnswer,
  onQuestionChange,
  onAsk,
}: {
  /** Da computer la regia sta sotto gli avvisi e l'assistente in fondo, a tutta larghezza. */
  parte?: "tutto" | "regia" | "assistente";
  actions: RecommendedAction[];
  pronto: boolean;
  cassaSotto: boolean;
  cfoQuestion: string;
  cfoAnswer: CfoAnswer | null;
  onQuestionChange: (value: string) => void;
  onAsk: (question?: string) => void;
}) {
  const t = useT();
  const isMobile = useIsMobile();
  const [openActionIds, setOpenActionIds] = useState<Set<string>>(() => new Set());
  const toggleAction = (actionId: string) => {
    setOpenActionIds((current) => {
      const next = new Set(current);
      if (next.has(actionId)) {
        next.delete(actionId);
      } else {
        next.add(actionId);
      }
      return next;
    });
  };

  return (
    <div className={parte === "tutto" ? "grid grid-cols-1 gap-3" : undefined}>
      {parte !== "assistente" && actions.length > 0 && (
      <Card className="border">
        <CardHeader className="max-sm:p-3 max-sm:pb-2">
          <div className="flex items-start justify-between gap-3 max-sm:items-center">
            <div>
              <CardTitle className="flex items-center gap-2">
                <ClipboardList className="h-4 w-4" />
                {t("Cosa fare")}
              </CardTitle>
            </div>
            <Badge variant="outline" className="shrink-0">
              {(actions.length === 1 ? t("{n} azione", { n: actions.length }) : t("{n} azioni", { n: actions.length }))}
            </Badge>
          </div>
        </CardHeader>
        <CardContent className="divide-y">
          {actions.map((action, index) => (
            <RecommendedActionRow
              key={action.id}
              action={action}
              index={index}
              isOpen={openActionIds.has(action.id)}
              onToggle={() => toggleAction(action.id)}
            />
          ))}
        </CardContent>
      </Card>
      )}

      {/* Assistente CFO (textarea + prompt): strumento da scrivania,
          ingombrante su mobile → solo da tablet in su. */}
      {!isMobile && pronto && parte !== "regia" && (
      <Card >
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Bot className="h-4 w-4" />
            {t("Chiedi ai tuoi numeri")}
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex flex-wrap gap-2">
            {[cassaSotto ? DOMANDA_CASSA_SOTTO : DOMANDA_CASSA, ...CFO_QUICK_PROMPTS].map((prompt) => (
              <Button
                key={prompt}
                type="button"
                variant="outline"
                size="sm"
                onClick={() => onAsk(prompt)}
              >
                {t(prompt)}
              </Button>
            ))}
          </div>

          <div className="space-y-2">
            <Textarea
              value={cfoQuestion}
              onChange={(event) => onQuestionChange(event.target.value)}
              onKeyDown={(event) => {
                if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
                  event.preventDefault();
                  onAsk();
                }
              }}
              className="min-h-[40px] resize-none" rows={1}
              placeholder={t("Es. spiegami cosa fare nei prossimi 7 giorni per migliorare cassa e rating")}
            />
            {/* Senza le frasi di spiegazione: i suggerimenti e il campo bastano. */}
            <div className="flex items-center justify-end gap-3">
              <Button
                type="button"
                size="sm"
                onClick={() => onAsk()}
                disabled={!cfoQuestion.trim()}
              >
                <Send className="h-4 w-4" />
                {t("Analizza")}
              </Button>
            </div>
          </div>

          <CfoAnswerPanel answer={cfoAnswer} />
        </CardContent>
      </Card>
      )}
    </div>
  );
}

function RecommendedActionRow({
  action,
  index,
  isOpen,
  onToggle,
}: {
  action: RecommendedAction;
  index: number;
  isOpen: boolean;
  onToggle: () => void;
}) {
  const t = useT();
  return (
    <div className="py-2.5 first:pt-0 last:pb-0">
      {/* Mobile: tutta la riga apre il dettaglio, non solo la freccina. */}
      <div
        className="flex items-center gap-3 max-sm:gap-2 max-sm:cursor-pointer"
        onClick={(e) => { if (window.matchMedia("(max-width: 639px)").matches && !(e.target as HTMLElement).closest("button,a")) onToggle(); }}
      >
        <div className={cn(
          "mt-0.5 w-4 shrink-0 text-sm font-semibold tabular-nums max-sm:mt-0",
          ACTION_PRIORITY_STYLES[action.priority],
        )}>
          {index + 1}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            {/* Mobile 14px: a 16-17px in grassetto ogni azione prendeva tre righe. */}
            <p className="text-sm font-medium leading-snug">{action.title}</p>
            {/* Mobile no: la priorità la dice già il colore del numero, e il
                badge andava su una riga sua. */}
            <Badge
              variant="outline"
              className={cn("h-5 border-0 px-0 text-xs font-medium max-sm:hidden", ACTION_PRIORITY_STYLES[action.priority])}
            >
              {t(action.priority)}
            </Badge>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <Button asChild variant="ghost" size="sm" className="hidden sm:inline-flex">
            <Link to={action.href}>
              {action.cta}
              <ArrowRight className="h-4 w-4" />
            </Link>
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="tap-compact h-8 w-8"
            aria-label={isOpen ? t("Chiudi dettagli azione") : t("Apri dettagli azione")}
            aria-expanded={isOpen}
            onClick={onToggle}
          >
            {isOpen ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
          </Button>
        </div>
      </div>

      {isOpen && (
        <div className="mt-3 border-t pt-3 text-sm text-muted-foreground sm:ml-7">
          <p>{action.reason}</p>
          <p className="mt-2 flex items-start gap-1.5 text-xs">
            <Target className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>
              <span className="font-medium text-foreground">{t("Impatto:")}</span> {action.impact}
            </span>
          </p>
          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs">
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
              <Briefcase className="h-3.5 w-3.5" />
              {action.owner}
            </span>
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
              <CheckCircle2 className="h-3.5 w-3.5" />
              {action.due}
            </span>
          </div>
          <Button asChild variant="outline" size="sm" className="mt-3 bg-background sm:hidden">
            <Link to={action.href}>
              {action.cta}
              <ArrowRight className="h-4 w-4" />
            </Link>
          </Button>
        </div>
      )}
    </div>
  );
}

function CfoAnswerPanel({ answer }: { answer: CfoAnswer | null }) {
  const t = useT();
  // Senza risposta niente riquadro «Pronto per analizzare»: ripeteva a parole
  // i suggerimenti e il campo che stanno subito sopra.
  if (!answer) return null;

  return (
    <div className="rounded-lg border p-3">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <p className="font-semibold">{answer.title}</p>
          <p className="mt-1 text-sm text-muted-foreground">{answer.summary}</p>
        </div>
      </div>

      <div className="mt-3 grid gap-3 md:grid-cols-2">
        <div>
          <p className="mb-1 text-xs font-medium text-muted-foreground">
            {t("Lettura CFO")}
          </p>
          <ul className="space-y-1.5 text-sm">
            {answer.focus.map((item) => (
              <li key={item} className="flex gap-2">
                <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-muted-foreground/50" />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </div>
        <div>
          <p className="mb-1 text-xs font-medium text-muted-foreground">
            {t("Prossime mosse")}
          </p>
          <ul className="space-y-1.5 text-sm">
            {answer.nextActions.map((item) => (
              <li key={item} className="flex gap-2">
                <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-primary" />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>

      {answer.links.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-2">
          {answer.links.map((link) => (
            <Button key={link.href} asChild variant="outline" size="sm" className="h-8">
              <Link to={link.href}>
                {link.label}
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </Button>
          ))}
        </div>
      )}
    </div>
  );
}

function KPIMacro({
  label, value, sub, tone, href, spiegazione, variazione, notaVariazione,
}: {
  label: string;
  /** Numero in euro (mostrato compatto, pieno nel tooltip) o testo già pronto. */
  value: number | string | null;
  sub: string;
  spiegazione?: string;
  tone: "blue" | "green" | "red" | "amber" | "neutral";
  href?: string;
  /** Variazione percentuale da mostrare nella pillola (null = niente pillola). */
  variazione?: number | null;
  notaVariazione?: string;
}) {
  // Mobile: nome e numero; il collegamento solo verso le schede che il
  // telefono mostra (cassa, commesse): le altre riaprivano il riepilogo.
  const isMobile = useIsMobile();
  const linkAttivo = href && (!isMobile || /cash-flow|commesse/.test(href)) ? href : undefined;

  return (
    <Dato
      nome={label}
      valore={typeof value === "number" ? formatEuroRiquadro(value) : value ?? "—"}
      spiega={[typeof value === "number" ? formatCurrency(value) : "", spiegazione, sub].filter(Boolean).join(" · ")}
      extra={variazione != null && <PillolaVariazione pct={variazione} titolo={notaVariazione} />}
      nota={isMobile ? undefined : sub}
      tono={tone === "red" ? "urgente" : undefined}
      to={linkAttivo}
    />
  );
}

function buildCfoAnswer(question: string, context: CfoContext, t: (testo: string, valori?: Record<string, string | number>) => string = sostituisci): CfoAnswer {
  const q = question.toLowerCase();
  // Margini sul PIL (Valore della Produzione), come nel tab CE.
  const ebitdaMargin = context.pil > 0 ? (context.ebitda / context.pil) * 100 : null;
  const utileMargin = context.pil > 0 ? (context.utile / context.pil) * 100 : null;
  const primaryAction = context.azioni[0];

  if (q.includes("cassa") || q.includes("cash") || q.includes("liquid")) {
    return {
      title: t("Diagnosi liquidità"),
      summary: context.saldoMinimo !== null && context.saldoMinimo < 0
        ? t("Il punto critico è {meseSaldoMinimo}: saldo previsto {saldoMinimo}.", { meseSaldoMinimo: context.meseSaldoMinimo ? t(context.meseSaldoMinimo) : "", saldoMinimo: formatCurrency(context.saldoMinimo) })
        : t("La cassa non mostra un minimo negativo evidente, ma va comunque collegata a incassi e PFN."),
      focus: [
        t("Saldo fine anno: {valore}.", { valore: context.saldoChiusura !== null ? formatCurrency(context.saldoChiusura) : "n.d." }),
        `PFN: ${context.pfn !== null ? formatCurrency(context.pfn) : "n.d."}.`,
        context.commesseInPerdita > 0
          ? t("{commesseInPerdita} commesse in perdita possono peggiorare la cassa nei prossimi mesi.", { commesseInPerdita: context.commesseInPerdita })
          : t("Le commesse non mostrano perdite immediate rilevanti."),
      ],
      nextActions: [
        t("Ordina gli incassi per scadenza e sollecita quelli che coprono il mese peggiore."),
        t("Rimanda uscite non essenziali e verifica F24, fornitori e rate mutui."),
        t("Aggiorna le voci manuali del Cash Flow per vedere subito l'effetto."),
      ],
      links: [
        { label: t("Apri cash flow"), href: "/azienda/controllo-gestione/cash-flow" },
        { label: t("Apri PFN"), href: "/azienda/controllo-gestione/pfn-debiti" },
      ],
    };
  }

  if (q.includes("rating") || q.includes("banca") || q.includes("finanziamento")) {
    return {
      title: t("Piano rating banca"),
      summary: t("Classe attuale {classe}{punteggio}.", { classe: context.ratingClasse ?? t("non disponibile (dati da riconciliare)"), punteggio: context.ratingScore !== null ? t(", punteggio {valore}", { valore: formatNumero(context.ratingScore, 1) }) : "" }),
      focus: [
        context.bilancioQuadrato === false
          ? t("Il bilancio non è quadrato: prima va riconciliato, altrimenti il pacchetto banca perde credibilità.")
          : t("La quadratura non segnala blocchi prioritari."),
        `PFN: ${context.pfn !== null ? formatCurrency(context.pfn) : "n.d."}.`,
        ebitdaMargin !== null
          ? t("Margine EBITDA: {ebitdaMargin}.", { ebitdaMargin: formatPct(ebitdaMargin) })
          : t("Margine EBITDA non calcolabile perché mancano ricavi."),
      ],
      nextActions: [
        t("Riconcilia le voci patrimoniali e aggiorna classificazioni contabili."),
        t("Riduci esposizione bancaria o dimostra rientri certi nel cash flow."),
        t("Genera il pacchetto banca solo dopo aver risolto le anomalie principali."),
      ],
      links: [
        { label: t("Apri rating"), href: "/azienda/controllo-gestione/rating" },
        { label: t("Pacchetto banca"), href: "/azienda/controllo-gestione/pacchetto-banca" },
      ],
    };
  }

  if (q.includes("margine") || q.includes("commess") || q.includes("perd")) {
    return {
      title: t("Analisi margini e commesse"),
      summary: context.commesseInPerdita > 0
        ? t("{commesseInPerdita} commesse sono in perdita: qui c'è il primo recupero operativo.", { commesseInPerdita: context.commesseInPerdita })
        : t("Non emergono commesse in perdita, conviene lavorare su forecast e costo atteso."),
      focus: [
        t("Margine atteso commesse: {valore}.", { valore: context.margineAttesoCommesse !== null ? formatCurrency(context.margineAttesoCommesse) : "n.d." }),
        ebitdaMargin !== null ? t("Margine EBITDA: {ebitdaMargin}.", { ebitdaMargin: formatPct(ebitdaMargin) }) : t("EBITDA non valutabile."),
        context.budgetRicaviVariancePct !== null
          ? t("Ricavi previsti rispetto al budget: {budgetRicaviVariancePct}.", { budgetRicaviVariancePct: formatPct(context.budgetRicaviVariancePct, 1, true) })
          : t("Budget ricavi non confrontabile."),
      ],
      nextActions: [
        t("Apri le commesse rosse e separa errori, acquisti extra e variazioni non fatturate."),
        t("Blocca nuove attività non preventivate senza approvazione economica."),
        t("Aggiorna il costo atteso a fine cantiere per evitare margini finti."),
      ],
      links: [
        { label: t("Apri commesse"), href: "/azienda/controllo-gestione/commesse" },
        { label: t("Apri budget"), href: "/azienda/controllo-gestione/budget" },
      ],
    };
  }

  if (q.includes("sintesi") || q.includes("direzione") || q.includes("report")) {
    return {
      title: t("Sintesi direzionale {anno}", { anno: context.anno }),
      summary: primaryAction
        ? t("Priorità numero uno: {valore}.", { valore: primaryAction.title.toLowerCase() })
        : t("La situazione è leggibile: consolidare dati e monitorare cassa."),
      focus: [
        t("Ricavi: {ricavi}.", { ricavi: formatCurrency(context.ricavi) }),
        t("Utile previsto: {utile}{valore}.", { utile: formatCurrency(context.utile), valore: utileMargin !== null ? ` (${formatPct(utileMargin)})` : "" }),
        t("Rating: {valore}.", { valore: context.ratingClasse ?? "n.d." }),
      ],
      nextActions: context.azioni.slice(0, 3).map((action) => `${action.owner}: ${action.title}.`),
      links: [
        { label: t("Controllo dei dati"), href: "/azienda/controllo-gestione/health" },
        { label: t("Pacchetto banca"), href: "/azienda/controllo-gestione/pacchetto-banca" },
      ],
    };
  }

  return {
    title: t("Lettura CFO generale"),
    summary: primaryAction
      ? t("Partirei da questa priorità: {valore}.", { valore: primaryAction.title.toLowerCase() })
      : t("Non vedo criticità immediate forti: la priorità è mantenere qualità dati e forecast."),
    focus: [
      t("Ricavi {ricavi}, EBITDA {ebitda}.", { ricavi: formatCurrency(context.ricavi), ebitda: formatCurrency(context.ebitda) }),
      t("Cassa finale {valore}, PFN {valore2}.", { valore: context.saldoChiusura !== null ? formatCurrency(context.saldoChiusura) : "n.d.", valore2: context.pfn !== null ? formatCurrency(context.pfn) : "n.d." }),
      t("Commesse in perdita: {commesseInPerdita}.", { commesseInPerdita: context.commesseInPerdita }),
    ],
    nextActions: context.azioni.slice(0, 3).map((action) => `${action.cta}: ${action.reason}`),
    links: context.azioni.slice(0, 2).map((action) => ({ label: action.cta, href: action.href })),
  };
}

function isRatingAtLeast(current: string, threshold: string) {
  const order = ["CCC", "B", "BB", "BBB", "A", "AA", "AAA"];
  return order.indexOf(current) >= order.indexOf(threshold);
}


