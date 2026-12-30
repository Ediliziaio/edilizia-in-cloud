import { memo } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { CheckCircle2, ChevronRight, MapPin, Camera, CloudRain, Sun, Cloud, Snowflake, Wind } from "lucide-react";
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
  giornale_foto?: { id: string; url?: string; storage_path?: string | null }[];
}

interface GiornaleCardProps {
  entry: GiornaleEntry;
  onClick?: () => void;
  compact?: boolean;
  commessa?: string;
}

export const GiornaleCard = memo(function GiornaleCard({ entry, onClick, compact = false, commessa }: GiornaleCardProps) {
  const t = useT();
  const meteo = METEO_CONFIG[entry.condizioni_meteo];
  const MeteoIcon = meteo?.icon;
  const fotoCount = entry.giornale_foto?.length || 0;
  const firmata = entry.stato === "firmata";

  const data = entry.data_lavori ? parseISO(entry.data_lavori) : null;
  const giorno = data && !Number.isNaN(data.getTime())
    ? format(data, "EEEE d MMMM yyyy", { locale: dateFnsCampo() }) : "—";

  return (
    <Card
      className={`relative rounded-xl shadow-none ${onClick ? "hover:border-orange-300 focus-within:ring-2 focus-within:ring-orange-500" : ""}`}
    >
      <CardContent className={`${compact ? "p-3" : "p-4"} space-y-2`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0 flex-auto basis-40 break-words">
            <p className="text-sm font-semibold text-[color:var(--blu)] dark:text-white">
              {onClick ? (
                <button type="button" onClick={onClick} aria-label={[commessa, giorno].filter(Boolean).join(" · ")}
                  className="text-left after:absolute after:inset-0 after:z-10 after:rounded-xl focus-visible:outline-none">
                  {commessa || giorno}
                </button>
              ) : commessa || giorno}
            </p>
            {commessa && <p className="text-xs text-muted-foreground">{giorno}</p>}
          </div>
          <div className="ml-auto flex items-center gap-1.5">
            {fotoCount > 0 && (
              <Badge variant="outline" className="gap-1 text-xs">
                <Camera aria-hidden className="size-3" /><span className="sr-only">{t("Foto")}</span>{fotoCount}
              </Badge>
            )}
            <Badge variant="secondary" className={firmata ? "gap-1 bg-emerald-50 text-emerald-800" : "bg-amber-50 text-amber-900"}>
              {firmata && <CheckCircle2 aria-hidden className="size-3" />}
              {firmata ? t("Firmata") : t("Bozza")}
            </Badge>
            {onClick && <ChevronRight aria-hidden className="size-4 text-slate-400" />}
          </div>
        </div>
        <p className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
          {MeteoIcon && <MeteoIcon aria-hidden className={`size-4 ${meteo.color}`} />}
          {meteo ? t(meteo.label) : entry.condizioni_meteo || t("Meteo non indicato")} · {entry.personale_presente === 1 ? t("1 operaio") : t("{n} operai", { n: entry.personale_presente ?? 0 })}
        </p>

        {/* Lavorazioni */}
        <p className={`break-words text-sm ${compact ? "line-clamp-2" : ""} text-foreground`}>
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
        {entry.latitude != null && entry.longitude != null && !compact && (
          <div className="flex items-center gap-1 text-xs text-muted-foreground">
            <MapPin className="h-3 w-3" />
            <span>{entry.latitude.toFixed(4)}, {entry.longitude.toFixed(4)}</span>
          </div>
        )}

        {/* Note */}
        {entry.note && !compact && (
          <p className="break-words text-xs text-muted-foreground italic">{entry.note}</p>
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
        const meteo = METEO_CONFIG[r.condizioni_meteo];
        if (!meteo) return r.condizioni_meteo;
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
