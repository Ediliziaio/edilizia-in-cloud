/**
 * Dove ha lavorato il mezzo (26/09/2026): negli ultimi 90 giorni, cantiere per
 * cantiere e persona per persona, con i giorni lavorativi e — per i mezzi che
 * guidano fino al cantiere — i km stimati dalla sede, andata e ritorno.
 * Viene dallo storico delle assegnazioni che il database scrive da solo.
 */
import { useMemo } from "react";
import { Link } from "react-router-dom";
import { Loader2, MapPin, User } from "lucide-react";
import { useMezzoAssegnazioni } from "@/hooks/useMezzi";
import { useDistanzeCantieri } from "@/hooks/useDistanzaCantieri";
import { TimelineUso, type RigaTimeline } from "@/components/mezzi/TimelineUso";
import { TIPI_CHE_VIAGGIANO, formatKm, giorniLavorativiSovrapposti, kmStimati } from "@/lib/manodopera/km";
import { aggiungiGiorni, giornoItaliano, oggiIso } from "@/types/mezzi";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

const RIQUADRO = "min-w-0 space-y-2 rounded-xl border bg-card p-3";
const GIORNI = 90;
const COLORI = ["#EA580C", "#2563EB", "#16A34A", "#9333EA", "#DB2777", "#0891B2", "#CA8A04", "#475569"];

export function MezzoUsoCantieri({ mezzoId, tipo }: { mezzoId: string; tipo: string }) {
  const tr = useT();
  const { data: periodi = [], isLoading } = useMezzoAssegnazioni(mezzoId);
  const oggi = oggiIso();
  const da = aggiungiGiorni(oggi, -(GIORNI - 1));
  const viaggia = TIPI_CHE_VIAGGIANO.has(tipo);

  const nelPeriodo = useMemo(
    () => periodi.filter((p) => !p.al || giornoItaliano(p.al) >= da),
    [periodi, da],
  );
  const orderIds = useMemo(() => [...new Set(nelPeriodo.map((p) => p.order_id).filter((x): x is string => !!x))], [nelPeriodo]);
  const { data: distanze } = useDistanzeCantieri(viaggia ? orderIds : []);

  const cantieri = useMemo(() => {
    const per = new Map<string, { etichetta: string; periodi: { dal: string; al: string | null }[]; giorni: number }>();
    for (const p of nelPeriodo) {
      if (!p.order_id) continue;
      const r = per.get(p.order_id) ?? { etichetta: p.commessa ?? tr("Commessa"), periodi: [], giorni: 0 };
      r.periodi.push({ dal: giornoItaliano(p.dal), al: p.al ? giornoItaliano(p.al) : null });
      r.giorni += giorniLavorativiSovrapposti(p.dal, p.al, da, oggi);
      per.set(p.order_id, r);
    }
    return [...per.entries()].map(([id, r], i) => {
      const km = viaggia ? kmStimati(r.giorni, distanze?.[id]?.km) : null;
      return { id, ...r, km, colore: COLORI[i % COLORI.length] };
    });
  }, [nelPeriodo, da, oggi, viaggia, distanze]);

  const persone = useMemo(() => {
    const per = new Map<string, { periodi: { dal: string; al: string | null }[]; giorni: number }>();
    for (const p of nelPeriodo) {
      if (!p.persona) continue;
      const r = per.get(p.persona) ?? { periodi: [], giorni: 0 };
      r.periodi.push({ dal: giornoItaliano(p.dal), al: p.al ? giornoItaliano(p.al) : null });
      r.giorni += giorniLavorativiSovrapposti(p.dal, p.al, da, oggi);
      per.set(p.persona, r);
    }
    return [...per.entries()];
  }, [nelPeriodo, da, oggi]);

  if (isLoading) {
    return <div className="flex justify-center py-6"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>;
  }

  const giorniTot = cantieri.reduce((t, c) => t + c.giorni, 0);
  const kmTot = cantieri.reduce((t, c) => t + (c.km ?? 0), 0);

  const righeCantieri: RigaTimeline[] = cantieri.map((c) => ({
    id: c.id,
    etichetta: c.etichetta,
    colore: c.colore,
    periodi: c.periodi,
    dettaglio: [c.giorni === 1 ? tr("1 giorno") : tr("{n} giorni", { n: c.giorni }), c.km != null ? formatKm(c.km) : null].filter(Boolean).join(" · "),
  }));
  const righePersone: RigaTimeline[] = persone.map(([nome, r]) => ({
    id: nome,
    etichetta: nome,
    colore: "#64748B",
    periodi: r.periodi,
    dettaglio: r.giorni === 1 ? tr("1 giorno") : tr("{n} giorni", { n: r.giorni }),
  }));

  return (
    <div className="space-y-3">
      {cantieri.length > 0 && (
        <p className="text-sm text-muted-foreground">
          {tr("Negli ultimi {GIORNI} giorni:", { GIORNI })}{" "}
          <span className="font-semibold text-foreground">
            {cantieri.length === 1 ? tr("1 cantiere") : tr("{n} cantieri", { n: cantieri.length })} · {giorniTot === 1 ? tr("1 giorno lavorativo") : tr("{giorniTot} giorni lavorativi", { giorniTot: String(giorniTot ?? "") })}
          </span>
          {viaggia && kmTot > 0 && <> {tr("· circa")} <span className="font-semibold text-foreground">{formatKm(kmTot)}</span> {tr("fra andata e ritorno dalla sede")}</>}
          .
          {viaggia && orderIds.length > 0 && kmTot === 0 && <span className="block text-xs">{tr("I km compaiono quando il cantiere ha l'indirizzo con la posizione e la sede è impostata.")}</span>}
        </p>
      )}

      <div className={cn("grid items-start gap-3", cantieri.length > 0 && righePersone.length > 0 && "lg:grid-cols-2")}>
      {cantieri.length === 0 ? (
        <p className="rounded-xl border border-dashed px-4 py-6 text-center text-sm text-muted-foreground">{tr("Negli ultimi {GIORNI} giorni non è stato su nessun cantiere.", { GIORNI: String(GIORNI ?? "") })}</p>
      ) : (
        <section className={RIQUADRO} aria-label={tr("Cantieri")}>
          <h3 className="flex items-center gap-1.5 text-sm font-semibold"><MapPin className="h-4 w-4 text-muted-foreground" aria-hidden="true" />{tr("Cantieri")}</h3>
          <TimelineUso righe={righeCantieri} da={da} a={oggi} />
          <ul className="grid gap-1.5 pt-1 text-xs text-slate-600 sm:grid-cols-2 dark:text-muted-foreground">
            {cantieri.map((c) => (
              <li key={c.id} className="flex items-center gap-2">
                <span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ backgroundColor: c.colore }} aria-hidden="true" />
                <Link to={`/azienda/ordini/${c.id}`} className="truncate hover:text-orange-700 hover:underline dark:hover:text-orange-300">{c.etichetta}</Link>
                {viaggia && distanze?.[c.id] && <span className="shrink-0 text-muted-foreground">{tr("· {km} dalla sede", { km: formatKm(distanze[c.id].km) })}</span>}
              </li>
            ))}
          </ul>
        </section>
      )}

      {righePersone.length > 0 && (
        <section className={RIQUADRO} aria-label={tr("Chi l'ha avuto")}>
          <h3 className="flex items-center gap-1.5 text-sm font-semibold"><User className="h-4 w-4 text-muted-foreground" aria-hidden="true" />{tr("Chi l'ha avuto")}</h3>
          <TimelineUso righe={righePersone} da={da} a={oggi} />
        </section>
      )}
      </div>
    </div>
  );
}
