import { memo } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { MapPin, Camera, CloudRain, Sun, Cloud, Snowflake, Wind } from "lucide-react";
import { format, parseISO } from "date-fns";
import { dateFnsCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import { CELLA_VUOTA, StatoPill, TabellaCommessa } from "./TabellaCommessa";

const METEO_CONFIG: Record<string, { label: string; icon: React.ElementType; color: string }> = {
  soleggiato: { label: "Soleggiato", icon: Sun, color: "text-yellow-500" },
  nuvoloso: { label: "Nuvoloso", icon: Cloud, color: "text-slate-500" },
  pioggia: { label: "Pioggia", icon: CloudRain, color: "text-blue-500" },
  neve: { label: "Neve", icon: Snowflake, color: "text-sky-400" },
  "vento forte": { label: "Vento forte", icon: Wind, color: "text-teal-500" },
};

interface GiornaleEntry {
  id: string;
  data_lavori: string;
  condizioni_meteo: string;
  lavorazioni_eseguite: string;
  materiali_utilizzati?: string;
  personale_presente: number;
  note?: string;
  avanzamento_percentuale?: number;
  latitude?: number;
  longitude?: number;
  firma_capocantiere?: string;
  firmato_da?: string;
  /** bozza | firmata: la firmata non si modifica più. */
  stato?: string | null;
  giornale_foto?: { id: string; url: string; storage_path?: string | null }[];
}

interface GiornaleCardProps {
  entry: GiornaleEntry;
  onClick?: () => void;
  compact?: boolean;
}

export const GiornaleCard = memo(function GiornaleCard({ entry, onClick, compact = false }: GiornaleCardProps) {
  const t = useT();
  const meteo = METEO_CONFIG[entry.condizioni_meteo] || METEO_CONFIG.soleggiato;
  const MeteoIcon = meteo.icon;
  const fotoCount = entry.giornale_foto?.length || 0;
  const firmata = entry.stato === "firmata";

  return (
    <Card
      className={`${onClick ? "cursor-pointer hover:shadow-md transition-shadow" : ""}`}
      onClick={onClick}
    >
      <CardContent className={`${compact ? "p-3" : "p-4"} space-y-2`}>
        {/* Header row */}
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2">
            <MeteoIcon className={`h-4 w-4 shrink-0 ${meteo.color}`} />
            <div>
              <p className="font-semibold text-sm">
                {entry.data_lavori && !Number.isNaN(parseISO(entry.data_lavori).getTime())
                  ? format(parseISO(entry.data_lavori), "EEEE d MMMM", { locale: dateFnsCampo() })
                  : "—"}
              </p>
              <p className="text-xs text-muted-foreground">{entry.condizioni_meteo ? t(meteo.label) : t("Meteo non indicato")} · {t("{n} operai", { n: entry.personale_presente ?? 0 })}</p>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {fotoCount > 0 && (
              <Badge variant="outline" className="text-xs gap-1">
                <Camera className="h-3 w-3" />{fotoCount}
              </Badge>
            )}
            {firmata ? (
              <Badge variant="secondary" className="text-xs bg-green-100 text-green-700">
                ✓ {t("Firmata")}
              </Badge>
            ) : (
              <Badge variant="outline" className="text-xs text-muted-foreground">
                {t("Bozza")}
              </Badge>
            )}
          </div>
        </div>

        {/* Lavorazioni */}
        <p className={`text-sm ${compact ? "line-clamp-2" : ""} text-foreground`}>
          {entry.lavorazioni_eseguite}
        </p>

        {/* Avanzamento */}
        {entry.avanzamento_percentuale !== undefined && entry.avanzamento_percentuale !== null && (
          <div className="space-y-1">
            <div className="flex items-center justify-between text-xs">
              <span className="text-muted-foreground">{t("Avanzamento")}</span>
              <span className="font-medium">{entry.avanzamento_percentuale}%</span>
            </div>
            <Progress value={entry.avanzamento_percentuale} className="h-1.5" />
          </div>
        )}

        {/* GPS coords */}
        {entry.latitude && entry.longitude && !compact && (
          <div className="flex items-center gap-1 text-xs text-muted-foreground">
            <MapPin className="h-3 w-3" />
            <span>{entry.latitude.toFixed(4)}, {entry.longitude.toFixed(4)}</span>
          </div>
        )}

        {/* Note */}
        {entry.note && !compact && (
          <p className="text-xs text-muted-foreground italic">{entry.note}</p>
        )}
      </CardContent>
    </Card>
  );
});

/**
 * Il giornale dentro una commessa (24/12/2026): una riga per giorno, come le altre schede. Prima ogni giorno era un
 * riquadro alto quanto quattro righe, con una barra larga tutta la pagina.
 */
export function GiornaleTabella({ righe, onApri }: { righe: GiornaleEntry[]; onApri: (riga: GiornaleEntry) => void }) {
  const t = useT();
  return (
    <TabellaCommessa etichetta={t("Giornale lavori")} righe={righe} chiave={(r) => r.id} onRiga={onApri} colonne={[
      { titolo: t("Giorno"), principale: true, cella: (r) => {
        const giorno = r.data_lavori ? parseISO(r.data_lavori) : null;
        return <button type="button" className="whitespace-nowrap text-left font-medium text-primary hover:underline" onClick={() => onApri(r)}>
          {giorno && !Number.isNaN(giorno.getTime()) ? format(giorno, "EEEE d MMMM", { locale: dateFnsCampo() }) : "—"}
        </button>;
      } },
      { titolo: t("Meteo"), cella: (r) => {
        if (!r.condizioni_meteo) return CELLA_VUOTA;
        const meteo = METEO_CONFIG[r.condizioni_meteo] || METEO_CONFIG.soleggiato;
        const Icona = meteo.icon;
        return <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs text-muted-foreground"><Icona className={`size-4 shrink-0 ${meteo.color}`} aria-hidden="true" />{t(meteo.label)}</span>;
      } },
      { titolo: t("Operai"), destra: true, cella: (r) => r.personale_presente ?? 0 },
      { titolo: t("Lavori"), cella: (r) => <span dir="auto" className="block sm:max-w-[26rem] sm:truncate" title={r.lavorazioni_eseguite}>{r.lavorazioni_eseguite}</span> },
      { titolo: t("Avanzamento"), soloSePiena: true, cella: (r) => r.avanzamento_percentuale == null ? "—" : (
        <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs">
          <span className="h-1.5 w-12 overflow-hidden rounded-full bg-muted"><span className="block h-full rounded-full bg-primary" style={{ width: `${r.avanzamento_percentuale}%` }} /></span>
          <span className="tabular-nums">{r.avanzamento_percentuale}%</span>
        </span>
      ) },
      { titolo: t("Foto"), destra: true, soloSePiena: true, cella: (r) => r.giornale_foto?.length || "—" },
      { titolo: t("Stato"), cella: (r) => r.stato === "firmata" ? <StatoPill tono="verde">{t("Firmata")}</StatoPill> : <StatoPill tono="grigio">{t("Bozza")}</StatoPill> },
    ]} />
  );
}
