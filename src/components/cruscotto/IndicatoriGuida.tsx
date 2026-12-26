// ============================================================================
// IndicatoriGuida — "I numeri che comandano" (tab Sintesi del Cruscotto)
// ============================================================================
// Cinque indicatori-guida con soglie di allarme, tutti calcolati da dati REALI
// già inseriti in piattaforma (vedi src/lib/indicatoriGuida.ts). Quando un
// dato manca la card non mostra un numero finto: dice cosa inserire e porta
// nel punto giusto dell'app con un link. DSCR e ciclo di cassa vivono nel
// Controllo di Gestione (una fonte sola): la scheda che ci portava era solo un
// link, e il suo posto l'ha preso «Lavoro in portafoglio».
//
// Erano otto fino all'08/11/2026. Tolti i tre che non parlano di soldi:
// «Cantieri chiusi nei tempi» e «Saturazione squadra» sono numeri di cantiere
// (la Dashboard Operativa), «Apertura → primo ordine» un ritmo d'acquisto. Il
// Cruscotto Economico tiene solo i numeri economici. I valori li calcola
// ancora cruscotto_indicatori: rimetterli è aggiungere una riga qui.
//
// Dal 23/12/2026 è un elenco: i peggiori in cima, una riga ciascuno, che porta
// nell'area che spiega il numero. Quelli senza dati non occupano una riga: in
// fondo c'è solo il loro nome, con il collegamento a dove si mette il dato.
// ============================================================================
import { Link } from "react-router-dom";
import { ApriDettaglio, DatoNonLetto, Pannello } from "@/components/dashboard/PezziCruscotti";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { CircleGauge } from "lucide-react";
import { useIndicatoriGuida, type IndicatoriGuidaData } from "@/hooks/useIndicatoriGuida";
import { SOGLIE_INDICATORI, type Indicatore, type StatoIndicatore } from "@/lib/indicatoriGuida";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";
import { TINTA_DI } from "@/lib/cruscotto/tinte";

type StatoLetto = Exclude<StatoIndicatore, "nd">;
const URGENZA: Record<StatoLetto, number> = { allarme: 0, attenzione: 1, ok: 2 };
/** Il colore è solo dei numeri fuori soglia, e lo stato è anche scritto. */
const STATO: Record<StatoLetto, { punto: string; valore: string; nome?: string }> = {
  allarme: { punto: "bg-red-500", valore: "text-red-700 dark:text-red-400", nome: "Allarme" },
  attenzione: { punto: "bg-orange-500", valore: "text-orange-700 dark:text-orange-400", nome: "Attenzione" },
  ok: { punto: "bg-emerald-500", valore: "text-foreground" },
};

// Definizione di ogni indicatore: dove porta la riga e come si spiega il calcolo.
interface DefIndicatore {
  chiave: keyof Omit<IndicatoriGuidaData, "isLoading" | "errore">;
  titolo: string;
  unita: string;
  decimali?: number;
  /** Frase con {n}: la soglia d'allarme, tradotta dove si mostra. */
  soglia: string;
  sogliaValore: number;
  href: string;
  comeSiCalcola: string;
}

const s = SOGLIE_INDICATORI;
const DEFINIZIONI: DefIndicatore[] = [
  {
    chiave: "copertura",
    titolo: "Giorni di copertura",
    unita: " gg",
    soglia: "allarme < {n}",
    sogliaValore: s.coperturaGiorniAllarme,
    href: "/azienda/prima-nota",
    comeSiCalcola:
      "Saldo di Prima Nota ÷ (costi fissi mensili ÷ 30). Stima la copertura dei costi fissi mensili a partire dal saldo registrato, assumendo mesi di 30 giorni.",
  },
  {
    chiave: "portafoglio",
    titolo: "Lavoro in portafoglio",
    unita: " mesi",
    decimali: 1,
    soglia: "allarme < {n} mesi",
    sogliaValore: s.portafoglioMesiAllarme,
    href: "/azienda/ordini",
    comeSiCalcola:
      "Venduto ancora da fare sulle commesse aperte (preventivo con le variazioni approvate, per la parte non ancora avanzata, IVA esclusa) ÷ venduto medio mensile degli ultimi 12 mesi. Esprime il portafoglio in mesi equivalenti alla media storica di venduto.",
  },
  {
    chiave: "accontiSuSaldi",
    titolo: "Acconti ÷ saldi (90 gg)",
    unita: "×",
    decimali: 2,
    soglia: "allarme > {n}",
    sogliaValore: s.accontiSuSaldiAllarme,
    href: "/azienda/ordini",
    comeSiCalcola:
      "Acconti incassati ÷ saldi incassati negli ultimi 90 giorni. Confronta il valore degli acconti con quello dei saldi registrati come incassati nel periodo.",
  },
  {
    chiave: "quotaPrimoCliente",
    titolo: "Quota primo cliente",
    unita: "%",
    soglia: "allarme > {n}%",
    sogliaValore: s.quotaPrimoClienteAllarme,
    href: "/azienda/documenti",
    comeSiCalcola:
      "Fatturato del cliente più grande ÷ fatturato totale degli ultimi 12 mesi, IVA esclusa e al netto delle note di credito (fatture emesse dall'app e importate, senza contarle due volte). Misura la concentrazione dei ricavi sul cliente principale.",
  },
  {
    chiave: "margineSicurezza",
    titolo: "Margine di sicurezza",
    unita: "%",
    soglia: "allarme < {n}%",
    sogliaValore: s.margineSicurezzaAllarme,
    href: "/azienda/costi",
    comeSiCalcola:
      "(Acquisito medio al mese − punto di pareggio) ÷ acquisito medio: gli stessi due numeri del riquadro «Punto di pareggio». Dice di quanto può scendere l'acquisito prima di non coprire più i costi fissi.",
  },
];

function formattaValore(ind: Indicatore, unita: string, decimali = 0): string {
  if (ind.valore === null) {
    // Caso speciale: allarme senza valore calcolabile (es. solo acconti, ∞).
    return ind.stato === "allarme" && !ind.valoreAssente ? "∞" : "—";
  }
  return `${ind.valore.toLocaleString(intlCampo(), { maximumFractionDigits: decimali })}${unita}`;
}

function RigaIndicatore({ def, indicatore }: { def: DefIndicatore; indicatore: Indicatore }) {
  const t = useT();
  const stato = STATO[indicatore.stato as StatoLetto];
  const unita = def.unita === " gg" ? ` ${t("gg")}` : def.unita === " mesi" ? ` ${t("mesi")}` : def.unita;
  return (
    <li data-stato={indicatore.stato} className="flex items-center gap-2 py-2">
      <span aria-hidden="true" className={cn("h-2 w-2 shrink-0 rounded-full", stato.punto)} />
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1">
          <Link to={def.href} title={indicatore.dettaglio} className="min-w-0 truncate rounded text-sm font-semibold text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            {t(def.titolo)}
          </Link>
          <ApriDettaglio nome={t("Come si calcola: {titolo}", { titolo: t(def.titolo) })}>{t(def.comeSiCalcola)}</ApriDettaglio>
        </span>
        {indicatore.dettaglio && <span className="block truncate text-xs text-muted-foreground" title={indicatore.dettaglio}>{indicatore.dettaglio}</span>}
      </span>
      <span className="shrink-0 text-right">
        <span className={cn("block text-base font-bold leading-tight tabular-nums", stato.valore)}>{formattaValore(indicatore, unita, def.decimali)}</span>
        <span className="block text-xs text-muted-foreground">
          {stato.nome && <span className={cn("font-semibold", stato.valore)}>{t(stato.nome)}</span>}
          {stato.nome && " · "}
          {t(def.soglia, { n: def.sogliaValore.toLocaleString(intlCampo()) })}
        </span>
      </span>
    </li>
  );
}

export function IndicatoriGuida() {
  const t = useT();
  const dati = useIndicatoriGuida();
  const titolo = t("I numeri che comandano");

  // Una lettura fallita (un timeout) non è un'azienda senza dati: prima ogni
  // indicatore finiva «da attivare», con consigli come «emetti le fatture».
  if (dati.errore) {
    return (
      <Pannello icona={CircleGauge} tinta={TINTA_DI.indicatori} titolo={titolo}>
        <DatoNonLetto testo={t("Gli indicatori non sono disponibili in questo momento. Riprova tra poco.")} />
      </Pannello>
    );
  }
  if (dati.isLoading) {
    return (
      <Pannello icona={CircleGauge} tinta={TINTA_DI.indicatori} titolo={titolo}>
        <div className="space-y-2">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-11 rounded-lg" />)}</div>
      </Pannello>
    );
  }

  const letti = DEFINIZIONI
    .filter((d) => dati[d.chiave].stato !== "nd")
    .sort((a, b) => URGENZA[dati[a.chiave].stato as StatoLetto] - URGENZA[dati[b.chiave].stato as StatoLetto]);
  const daAttivare = DEFINIZIONI.filter((d) => dati[d.chiave].stato === "nd" && !dati[d.chiave].riservato);
  // Senza il permesso sugli importi non manca niente da inserire: si dice perché il numero non c'è.
  const riservati = DEFINIZIONI.filter((d) => dati[d.chiave].riservato);

  return (
    <Pannello icona={CircleGauge} tinta={TINTA_DI.indicatori} titolo={titolo}>
      {letti.length > 0 && (
        <ul aria-label={titolo} className="-mt-1 divide-y divide-border/60">
          {letti.map((def) => <RigaIndicatore key={def.chiave} def={def} indicatore={dati[def.chiave]} />)}
        </ul>
      )}
      {daAttivare.length > 0 && (
        <p className={cn("text-xs leading-5 text-muted-foreground", letti.length > 0 && "mt-1 border-t border-border/60 pt-2")}>
          {t("Si accendono inserendo i dati:")}{" "}
          {daAttivare.map((def, i) => {
            const m = dati[def.chiave].mancanti?.[0];
            return (
              <span key={def.chiave}>
                {i > 0 && ", "}
                {m
                  ? <Link to={m.link} title={m.azione} className="font-semibold text-foreground hover:underline">{t(def.titolo)}</Link>
                  : t(def.titolo)}
              </span>
            );
          })}
        </p>
      )}
      {riservati.length > 0 && (
        <p className={cn("text-xs leading-5 text-muted-foreground", letti.length + daAttivare.length > 0 && "mt-1 border-t border-border/60 pt-2")}>
          {t("Importi non visibili con i tuoi permessi")}: {riservati.map((def) => t(def.titolo)).join(", ")}
        </p>
      )}
    </Pannello>
  );
}
