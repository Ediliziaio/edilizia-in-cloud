import { Hourglass } from "lucide-react";
import { ApriPagina, BarreConfronto, DatoNonLetto, Pannello } from "@/components/dashboard/PezziCruscotti";
import { Skeleton } from "@/components/ui/skeleton";
import { formatEuroRiquadro } from "@/lib/controlloGestione/formatCG";
import type { ScadutoPerEta } from "@/hooks/useCruscottoData";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { TINTA_DI } from "@/lib/cruscotto/tinte";

/**
 * Dal 08/11/2026 le voci sono quelle del Previsionale (rate, scadenze e fatture,
 * una volta sola): lo stesso numero della sua pagina, «Incassi scaduti».
 *
 * Lo scaduto da incassare (lo stesso numero in cima alla pagina) diviso per
 * età. 325.000 € scaduti da una settimana e scaduti da sei mesi sono due
 * problemi diversi: il primo è un sollecito, il secondo un credito a rischio.
 */
// Un rosso solo, più pieno quanto più il credito è vecchio.
const INTENSITA = [0.35, 0.55, 0.78, 1];

export function ScadutoPerEtaWidget({ scaduto, isLoading, nonDisponibile = false, onRiprova, url }: {
  scaduto: ScadutoPerEta;
  isLoading: boolean;
  /** La lettura del Previsionale è fallita: lo scaduto non è zero, non si sa. */
  nonDisponibile?: boolean;
  onRiprova?: () => void;
  /** Il Previsionale, se chi guarda lo può aprire. */
  url?: string;
}) {
  const t = useT();
  if (isLoading) return <Skeleton className="h-52 w-full rounded-xl" />;
  // 18/12/2026: prima, con la lettura fallita, arrivava uno scaduto vuoto e il riquadro
  // spariva come quando non c'è niente di scaduto. Un errore non è uno zero.
  if (nonDisponibile) {
    return (
      <Pannello icona={Hourglass} tinta={TINTA_DI.scaduto} titolo={t("Scaduto per età")}>
        <DatoNonLetto testo={t("Il Previsionale non risponde: dato non disponibile. Non vuol dire che non ci sia niente di scaduto.")} onRiprova={onRiprova} />
      </Pannello>
    );
  }
  if (scaduto.rate === 0) return null;

  return (
    <Pannello
      icona={Hourglass}
      tinta={TINTA_DI.scaduto}
      titolo={t("Scaduto per età")}
      nota={scaduto.ritardoMedio !== null ? t("ritardo medio {n} giorni", { n: scaduto.ritardoMedio }) : t("a oggi")}
      azione={url && <ApriPagina to={url}>{t("Incassi scaduti")}</ApriPagina>}
    >
      <div className="flex flex-1 flex-col justify-center">
        <BarreConfronto
          righe={scaduto.fasce.map((f, i) => ({
            id: f.etichetta,
            nome: t(f.etichetta),
            valore: f.importo,
            testo: formatEuroRiquadro(f.importo),
            nota: f.rate > 0 ? t(f.rate === 1 ? "{n} incasso" : "{n} incassi", { n: f.rate }) : undefined,
            colore: `hsl(var(--chart-5) / ${INTENSITA[i]})`,
          }))}
        />
      </div>
    </Pannello>
  );
}
