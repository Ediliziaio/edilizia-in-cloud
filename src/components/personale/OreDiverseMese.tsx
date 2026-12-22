/**
 * In «Chiudi il mese»: le sole giornate in cui il rapportino dice un'ora e la presenza un'altra (22/12/2026). Al
 * consulente vanno quelle della presenza, al costo della commessa quelle del rapportino: si vedono insieme e si
 * correggono qui, con lo stesso modulo della giornata. Non ferma la chiusura: a volte sono diverse apposta.
 */
import { useMemo, useState } from "react";
import { ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { HrMensileRettifica } from "@/components/personale/HrMensileRettifica";
import { useDailyHours } from "@/hooks/useDailyHours";
import { useGiornate } from "@/hooks/useGiornate";
import { useAllHrProfili } from "@/hooks/useOrganigramma";
import { usePermissions } from "@/hooks/usePermissions";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import { giornateDiverse } from "@/lib/personale/chiusuraMese";
import { periodoMensile } from "@/lib/personale/hrMensile";
import { orePresenze } from "@/lib/personale/presenze";
import { cn } from "@/lib/utils";

const PRIME = 8;

export function OreDiverseMese({ mese, onPendingChange }: { mese: string; onPendingChange?: (pending: boolean) => void }) {
  const t = useT();
  const permessi = usePermissions();
  const corregge = !permessi.isLoading && !permessi.solaLettura && !!permessi.canEditPersone;
  const { inizio, fine } = periodoMensile(mese);
  const periodo = useMemo(() => ({ da: inizio, a: fine }), [inizio, fine]);
  const { data: profili } = useAllHrProfili();
  const cantiere = useDailyHours(undefined, periodo, { enabled: corregge });
  const giornate = useGiornate(inizio, fine, { enabled: corregge && cantiere.allowed });
  const [aperto, setAperto] = useState(false);
  const [tutte, setTutte] = useState(false);
  const [riga, setRiga] = useState<string | null>(null);
  const diverse = useMemo(() => (cantiere.data && giornate.data && profili ? giornateDiverse(cantiere.data.lines, profili, giornate.data) : []), [cantiere.data, giornate.data, profili]);
  const nomi = useMemo(() => new Map((profili ?? []).map((p) => [p.id, `${p.nome} ${p.cognome}`.trim()])), [profili]);
  const cantieri = useMemo(() => ({ nomi: new Map((cantiere.data?.orders ?? []).map((o) => [o.id, o.name])), modificabili: cantiere.canEdit }), [cantiere.data?.orders, cantiere.canEdit]);
  if (!corregge || !cantiere.allowed) return null;
  if (cantiere.error || giornate.isError) return <p role="alert" className="text-xs text-muted-foreground">{t("Il confronto fra ore di cantiere e presenze non si legge.")}{" "}
    <button type="button" className="font-medium underline" onClick={() => { cantiere.retry(); void giornate.refetch(); }}>{t("Riprova")}</button></p>;
  if (!diverse.length) return null;
  const giorno = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString(intlCampo(), { weekday: "short", day: "numeric", month: "short" });

  return (
    <section className="rounded-lg border" aria-label={t("Ore diverse fra cantiere e presenza")}>
      <button type="button" className="flex min-h-12 w-full items-center gap-3 px-3 py-2 text-left" aria-expanded={aperto} onClick={() => setAperto((v) => !v)}>
        <span className="min-w-0 flex-1 text-sm font-medium">{t("Ore diverse fra cantiere e presenza")}</span>
        <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{diverse.length === 1 ? t("1 giornata") : t("{n} giornate", { n: diverse.length })}</span>
        <ChevronDown className={cn("h-4 w-4 shrink-0 transition-transform", aperto && "rotate-180")} aria-hidden="true" />
      </button>
      {aperto && <div className="space-y-2 px-3 pb-3">
        <p className="text-xs text-muted-foreground">{t("Al consulente vanno le ore della presenza, sul costo del cantiere quelle del rapportino. Se vanno bene così, il mese si chiude lo stesso.")}</p>
        <ul className="divide-y rounded-md border">
          {(tutte ? diverse : diverse.slice(0, PRIME)).map((d) => {
            const k = `${d.profilo}|${d.data}`, nome = nomi.get(d.profilo) ?? t("Persona non trovata");
            const giornata = giornate.data?.find((g) => g.profilo_id === d.profilo && g.data === d.data);
            return (
              <li key={k} className="space-y-2 px-2 py-1.5">
                <div className="flex min-h-10 items-center gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm">{nome} · {giorno(d.data)}</p>
                    <p className="text-xs text-muted-foreground tabular-nums">{t("Cantiere {cantiere} · Presenza {presenza}", { cantiere: orePresenze(d.cantiere), presenza: orePresenze(d.presenza) })}</p>
                  </div>
                  {riga !== k && <Button size="sm" variant="ghost" className="h-10 shrink-0" aria-label={`${t("Correggi")}: ${nome}, ${giorno(d.data)}`} onClick={() => setRiga(k)}>{t("Correggi")}</Button>}
                </div>
                {riga === k && <HrMensileRettifica key={giornata?.updated_at ?? k} profiloId={d.profilo} giorno={d.data} inizialmenteAperto cantieri={cantieri}
                  cella={{ giornata, timbrature: [], richieste: [], oreCantiere: d.linee }} onPendingChange={onPendingChange} onCancel={() => setRiga(null)} onSaved={() => setRiga(null)} />}
              </li>
            );
          })}
        </ul>
        {diverse.length > PRIME && <Button size="sm" variant="ghost" onClick={() => setTutte((v) => !v)}>{tutte ? t("Mostra meno") : t("Mostra tutte ({n})", { n: diverse.length })}</Button>}
      </div>}
    </section>
  );
}
