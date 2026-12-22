/** Il registro delle timbrature: una riga per persona e giorno, le singole timbrature si aprono sulla riga. */
import { Fragment, useState } from "react";
import { Link } from "react-router-dom";
import { ChevronRight, MapPin } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHeader, TableRow } from "@/components/ui/table";
import { HrPager } from "@/components/hr/HrPager";
import { useTabellaAScelta } from "@/components/tabelle/useTabellaAScelta";
import type { EventoRegistro } from "@/hooks/useRegistroGiornate";
import { useIsMobile } from "@/hooks/use-mobile";
import { ETICHETTA_TIPO } from "@/lib/personale/esportaTimbrature";
import type { GiornataRegistro } from "@/lib/personale/registroGiornate";
import { hhmm, oreMinuti, tipoNormalizzato } from "@/lib/personale/timbrature";
import { cn } from "@/lib/utils";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";

type Giornata = GiornataRegistro<EventoRegistro>;
const PER_PAGINA = 50;

export function useColonneRegistro() {
  const t = useT();
  return useTabellaAScelta<Giornata>("timbrature_giornate", [
    { chiave: "giorno", titolo: t("Giorno"), valore: (g) => g.data, prima: true },
    { chiave: "persona", titolo: t("Dipendente"), valore: (g) => g.persona },
    { chiave: "entrata", titolo: t("Entrata"), valore: (g) => g.entrata },
    { chiave: "uscita", titolo: t("Uscita"), valore: (g) => g.uscita },
    { chiave: "pausa", titolo: t("Pausa"), valore: (g) => g.pausaMin },
    { chiave: "ore", titolo: t("Ore"), valore: (g) => g.lavoratiMin },
    { chiave: "cantiere", titolo: t("Cantiere"), valore: (g) => g.cantieri.join(", ") },
    { chiave: "controllo", titolo: t("Da controllare"), valore: (g) => g.segnali.length },
  ]);
}

function useTesti() {
  const t = useT();
  const oggi = new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Rome" });
  return {
    t,
    giorno: (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString(intlCampo(), { weekday: "short", day: "numeric", month: "short", ...(d.slice(0, 4) !== oggi.slice(0, 4) && { year: "numeric" as const }) }),
    ore: (g: Giornata) => g.lavoratiMin != null ? `${oreMinuti(g.lavoratiMin)} h` : g.inCorso ? t("in corso") : "—",
    uscita: (g: Giornata) => g.uscita && !g.inCorso ? `${g.uscita}${g.notte ? ` (${t("giorno dopo")})` : ""}` : "—",
  };
}

function Segnali({ g }: { g: Giornata }) {
  const { t } = useTesti();
  return <>
    {g.segnali.map((s) => <Badge key={s.testo} variant="outline" className="border-amber-300 bg-amber-50 font-normal text-amber-950">{t(s.testo, s.valori)}</Badge>)}
    {g.corretta && !g.segnali.length && <span className="text-xs text-muted-foreground">{t("Corretta a mano")}</span>}
  </>;
}

function Dettaglio({ g }: { g: Giornata }) {
  const { t } = useTesti();
  return <div className="space-y-2">
    <ul className="space-y-1.5">
      {g.eventi.map((e) => <li key={e.id} className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-sm">
        <span className="w-12 font-medium tabular-nums">{hhmm(e.ora_evento) ?? "—"}</span>
        <span className="min-w-24">{t(ETICHETTA_TIPO[tipoNormalizzato(e.tipo)] ?? e.tipo)}</span>
        <span className="flex min-w-0 flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
          {e.cantiere_codice && <span>{e.cantiere_codice}</span>}
          {e.fonte && <span>{e.fonte === "manuale" ? t("a mano") : e.fonte}</span>}
          {e.lat != null && e.lng != null && <span className="inline-flex items-center gap-1"><MapPin className="h-3.5 w-3.5" aria-hidden="true" />{e.sede_id ? t("in sede") : t("posizione registrata")}</span>}
          {e.note && <span className="break-words">{e.note}</span>}
        </span>
      </li>)}
    </ul>
    <Button asChild size="sm" variant="outline" className="max-sm:min-h-11">
      <Link to={`/azienda/personale?tab=presenze&vista_presenze=hr&periodo_presenze=giorno&mese=${g.data.slice(0, 7)}&presenze_giorno=${g.data}`}>{t("Apri la giornata in Presenze")}</Link>
    </Button>
  </div>;
}

export function RegistroGiornate({ giornate, tab, chiave }: { giornate: Giornata[]; tab: ReturnType<typeof useColonneRegistro>; /** Cambia coi filtri: si riparte dalla prima pagina. */ chiave: string }) {
  const { t, giorno, ore, uscita } = useTesti();
  const mobile = useIsMobile();
  const [aperta, setAperta] = useState<string | null>(null);
  const [pagina, setPagina] = useState({ chiave, n: 0 });
  const n = Math.min(pagina.chiave === chiave ? pagina.n : 0, Math.max(0, Math.ceil(giornate.length / PER_PAGINA) - 1));
  const viste = (mobile ? giornate : tab.ordina(giornate)).slice(n * PER_PAGINA, (n + 1) * PER_PAGINA);
  const apri = (k: string) => setAperta((v) => (v === k ? null : k));
  const pager = <HrPager total={giornate.length} pageSize={PER_PAGINA} page={n} onPage={(p) => { setPagina({ chiave, n: p }); setAperta(null); }} />;

  if (mobile) return <div>
    <ul className="divide-y overflow-hidden rounded-lg border bg-card">
      {viste.map((g) => <li key={g.chiave}>
        <button type="button" aria-expanded={aperta === g.chiave} className="flex min-h-12 w-full items-center gap-2.5 px-3 py-2.5 text-left" onClick={() => apri(g.chiave)}>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[13px] font-semibold leading-tight">{g.persona}</span>
            <span className="mt-0.5 block text-[11px] text-muted-foreground tabular-nums">{giorno(g.data)} · {g.entrata ?? "—"}–{uscita(g)}</span>
            {(g.segnali.length > 0 || g.corretta) && <span className="mt-1 flex flex-wrap gap-1"><Segnali g={g} /></span>}
          </span>
          <span className="shrink-0 text-[13px] font-semibold tabular-nums">{ore(g)}</span>
        </button>
        {aperta === g.chiave && <div className="border-t bg-muted/30 px-3 py-3"><Dettaglio g={g} /></div>}
      </li>)}
    </ul>
    {pager}
  </div>;

  return <div>
    <div className="rounded-lg border bg-card">
      <Table>
        <TableHeader><TableRow>{tab.teste("h-11 px-4 align-middle font-medium text-muted-foreground")}</TableRow></TableHeader>
        <TableBody>
          {viste.map((g) => <Fragment key={g.chiave}>
            <TableRow className="cursor-pointer" onClick={() => apri(g.chiave)}>
              {tab.celle({
                giorno: <TableCell className="whitespace-nowrap py-2.5">
                  <button type="button" aria-expanded={aperta === g.chiave} aria-label={t("Timbrature di {nome}, {giorno}", { nome: g.persona, giorno: giorno(g.data) })} className="inline-flex items-center gap-2 text-sm">
                    <ChevronRight className={cn("h-4 w-4 text-muted-foreground transition-transform", aperta === g.chiave && "rotate-90")} aria-hidden="true" />{giorno(g.data)}
                  </button>
                </TableCell>,
                persona: <TableCell className="py-2.5 text-sm font-medium">{g.persona}</TableCell>,
                entrata: <TableCell className="py-2.5 text-sm tabular-nums">{g.entrata ?? "—"}</TableCell>,
                uscita: <TableCell className="whitespace-nowrap py-2.5 text-sm tabular-nums">{uscita(g)}</TableCell>,
                pausa: <TableCell className="whitespace-nowrap py-2.5 text-sm tabular-nums text-muted-foreground">{g.pausaMin ? `${oreMinuti(g.pausaMin)} h` : "—"}</TableCell>,
                ore: <TableCell className="whitespace-nowrap py-2.5 text-sm font-semibold tabular-nums">{ore(g)}</TableCell>,
                cantiere: <TableCell className="max-w-[180px] truncate py-2.5 text-sm text-muted-foreground">{g.cantieri.join(", ") || "—"}</TableCell>,
                controllo: <TableCell className="py-2.5"><div className="flex flex-wrap gap-1 xl:flex-nowrap xl:whitespace-nowrap"><Segnali g={g} /></div></TableCell>,
              })}
            </TableRow>
            {aperta === g.chiave && <TableRow className="bg-muted/30 hover:bg-muted/30"><TableCell colSpan={tab.quante} className="py-3 pl-11"><Dettaglio g={g} /></TableCell></TableRow>}
          </Fragment>)}
        </TableBody>
      </Table>
    </div>
    {pager}
  </div>;
}
