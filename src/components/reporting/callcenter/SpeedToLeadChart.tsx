/** Dopo quanto si chiama un contatto nuovo: una riga per fascia, dalla più rapida. */
import { Timer } from "lucide-react";
import { Attesa, BarreConfronto, Pannello, Vuoto } from "@/components/dashboard/PezziCruscotti";
import { numeroReport, percentoReport } from "@/components/reporting/PezziReport";
import type { SpeedBucket } from "@/hooks/useCallCenterReport";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

/** Entro un'ora blu, dopo arancio, mai chiamati grigio: il colore dice solo se si è in tempo. */
const colore = (ordine: number) => ordine <= 3 ? "var(--tinta-blu)" : ordine <= 6 ? "var(--tinta-arancio)" : "hsl(var(--muted-foreground) / 0.5)";

/** Le fasce hanno un numero d'ordine nel database: il nome per esteso si decide qui. */
const FASCE = ["", "Entro 5 minuti", "Da 5 a 30 minuti", "Da 30 a 60 minuti", "Da 1 a 4 ore", "Da 4 a 24 ore", "Oltre un giorno", "Mai chiamati"];

export function SpeedToLeadChart({ data, isLoading }: { data: SpeedBucket[]; isLoading: boolean }) {
  const t = useT();
  return (
    <Pannello icona={Timer} titolo={t("Dopo quanto arriva la prima chiamata")} tinta="arancio">
      {isLoading ? <Attesa righe={6} /> : data.length === 0 ? <Vuoto>{t("Nessun contatto nel periodo.")}</Vuoto> : (
        <BarreConfronto righe={[...data].sort((a, b) => a.bucket_ordine - b.bucket_ordine).map((d) => ({
          id: String(d.bucket_ordine), nome: t(FASCE[d.bucket_ordine] ?? d.bucket), valore: d.nr_lead ?? 0, testo: percentoReport(d.pct),
          nota: t("{n} contatti", { n: numeroReport(d.nr_lead ?? 0) }), colore: colore(d.bucket_ordine),
        }))} />
      )}
    </Pannello>
  );
}
