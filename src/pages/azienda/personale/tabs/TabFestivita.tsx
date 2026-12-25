import { ComandiPagina } from "@/components/shared/PaginaAzienda";
import { BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
import { BarraElenco } from "@/components/orders/BarraElenco";
import { useIsMobile } from "@/hooks/use-mobile";
import { useMemo, useState } from "react";
import { format, parseISO } from "date-fns";
import { azioneNegata } from "@/lib/authorization/consultazioniAccess";
import { ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { HrQueryError } from "@/components/hr/HrQueryError";
import { ChiusuraDialog } from "@/components/personale/festivita/ChiusuraDialog";
import { ChiusuraFerieDialog } from "@/components/personale/festivita/ChiusuraFerieDialog";
import { FestaDialog, type FestaDaAggiungere } from "@/components/personale/festivita/FestaDialog";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { useAuthCompany } from "@/contexts/AuthContext";
import { useHrFestivita, useImportHrFestivita } from "@/hooks/useHrFestivita";
import { usePermissions } from "@/hooks/usePermissions";
import { useRichieste } from "@/hooks/useRichieste";
import { useRegolePersonale } from "@/hooks/useRegolePersonale";
import { dateFnsCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import { calendarioAnno, giorniFra, haPatrono, type VoceCalendario } from "@/lib/personale/calendarioAziendale";
import { vociFerie, type VoceFerie } from "@/lib/personale/chiusuraFerie";
import { missingItalianHolidays } from "@/lib/personale/calendarioLavorativo";
import { patronoDi } from "@/lib/personale/santiPatroni";
import { cn } from "@/lib/utils";

type Voce = VoceCalendario | VoceFerie;
type Finestra = { tipo: "voce"; voce: Voce } | { tipo: "nuova"; festa: FestaDaAggiungere } | { tipo: "chiusura" };

export function TabFestivita() {
  const t = useT();
  const { data, isLoading, isError, refetch } = useHrFestivita();
  const { effectiveCompany } = useAuthCompany();
  const { disponibile: automatiche, isLoading: leggeRegole } = useRegolePersonale(effectiveCompany?.id);
  const richieste = useRichieste();
  const importa = useImportHrFestivita();
  const permessi = usePermissions();
  const puoModificare = !permessi.isLoading && !permessi.solaLettura && (permessi.isAdmin || (permessi.canEditPersone && !azioneNegata(permessi, "can_view_persone.3"))) && !isLoading && !isError;
  const telefono = useIsMobile(640);
  const [mese, setMese] = useState(() => new Date());
  const [finestra, setFinestra] = useState<Finestra | null>(null);

  const festivita = useMemo(() => data ?? [], [data]);
  const anno = mese.getFullYear(), oggi = format(new Date(), "yyyy-MM-dd"), annoOggi = Number(oggi.slice(0, 4));
  const voci = useMemo<Voce[]>(() => [...calendarioAnno(festivita, anno), ...vociFerie(richieste.data ?? [], anno)].sort((a, b) => a.dal.localeCompare(b.dal) || b.al.localeCompare(a.al)), [festivita, richieste.data, anno]);
  const giorni = useMemo(() => voci.flatMap((v) => giorniFra(v.dal, v.al)).map((g) => parseISO(g)), [voci]);
  // Quando le regole del personale sono nel database le feste nazionali arrivano da sole: chi ne ha tolta una non deve vedersela riproporre.
  const mancano = automatiche || leggeRegole || anno < annoOggi || anno > annoOggi + 1 ? 0 : missingItalianHolidays(festivita, anno).length;

  const citta = effectiveCompany?.operational_city || effectiveCompany?.legal_city || null, patrono = patronoDi(citta);
  const nuovoPatrono = (): FestaDaAggiungere => ({
    data: patrono ? `${anno}-${patrono.giorno}` : "", descrizione: patrono ? `Santo patrono · ${patrono.nome}` : "Santo patrono", patrono: { citta: patrono && citta },
  });
  const quando = (v: Voce) => {
    const giorno = (d: string) => format(parseISO(d), d.startsWith(String(anno)) ? "EEE d MMM" : "EEE d MMM yyyy", { locale: dateFnsCampo() });
    return v.dal === v.al ? giorno(v.dal) : `${giorno(v.dal)} – ${giorno(v.al)}`;
  };
  const apriGiorno = (g: Date) => {
    const giorno = format(g, "yyyy-MM-dd"), voce = voci.find((v) => v.dal <= giorno && v.al >= giorno);
    setFinestra(voce ? { tipo: "voce", voce } : { tipo: "nuova", festa: { data: giorno, descrizione: "" } });
  };
  const chiudi = () => setFinestra(null);

  return <div className="space-y-3">
    <ComandiPagina
      azioni={puoModificare ? <Button size="sm" variant="outline" className={`${BOTTONE_SECONDARIO} max-sm:hidden`} onClick={() => setFinestra({ tipo: "nuova", festa: { data: "", descrizione: "" } })}>{t("Altra festa")}</Button> : undefined}
      altre={puoModificare ? [
        ...(telefono ? [{ etichetta: t("Altra festa"), icona: Plus, onSelect: () => setFinestra({ tipo: "nuova", festa: { data: "", descrizione: "" } }) }] : []),
        ...(!haPatrono(voci) ? [{ etichetta: t("Santo patrono"), icona: Plus, onSelect: () => setFinestra({ tipo: "nuova", festa: nuovoPatrono() }) }] : []),
      ] : undefined}
      nuovo={puoModificare ? { etichetta: t("Chiusura aziendale"), breve: t("Chiusura"), onClick: () => setFinestra({ tipo: "chiusura" }) } : undefined}
    />
    {isError && <HrQueryError label={t("Calendario non disponibile")} onRetry={refetch} />}
    <BarraElenco label={t("Filtri")}>
      <div className="flex items-center">
        <Button size="icon" variant="ghost" className="h-8 w-8" aria-label={t("Anno precedente")} onClick={() => setMese(new Date(anno - 1, mese.getMonth(), 1))}><ChevronLeft className="h-4 w-4" /></Button>
        <span className="min-w-12 text-center text-sm font-semibold tabular-nums" aria-live="polite">{anno}</span>
        <Button size="icon" variant="ghost" className="h-8 w-8" aria-label={t("Anno successivo")} onClick={() => setMese(new Date(anno + 1, mese.getMonth(), 1))}><ChevronRight className="h-4 w-4" /></Button>
      </div>
      {puoModificare && mancano > 0 && <Button size="sm" variant="outline" className="h-8 text-xs" disabled={importa.isPending} onClick={() => importa.mutate(anno)}>{mancano === 1 ? t("Aggiungi la festa nazionale che manca") : t("Aggiungi {n} feste nazionali", { n: mancano })}</Button>}
    </BarraElenco>

    {!isError && <div className="grid items-start gap-3 lg:grid-cols-[auto_1fr]">
      <Calendar className="hidden rounded-xl border bg-card lg:block" mode="multiple" selected={giorni} month={mese} onMonthChange={setMese} onSelect={() => undefined} onDayClick={puoModificare ? apriGiorno : undefined} />
      <div className="overflow-hidden rounded-xl border bg-card">
        {isLoading ? <p className="py-12 text-center text-sm text-muted-foreground">{t("Caricamento...")}</p>
          : !voci.length ? <p className="py-12 text-center text-sm text-muted-foreground">{t("Nessuna festa nel {anno}", { anno })}</p>
          : <ul className="divide-y">{voci.map((v) => {
            const riga = <>
              <span className="w-28 shrink-0 text-sm tabular-nums text-muted-foreground sm:w-56">{quando(v)}</span>
              <span className="min-w-0 flex-1 text-sm font-medium">{v.descrizione}</span>
              {v.tipo === "chiusura" ? <span className="shrink-0 text-xs text-muted-foreground">{t("{n} giorni", { n: v.righe.length })}</span>
                : "richieste" in v ? <span className="shrink-0 text-xs text-muted-foreground">{v.richieste.length === 1 ? t("ferie scalate a 1 persona") : t("ferie scalate a {n} persone", { n: v.richieste.length })}</span>
                : v.tipo === "una_volta" && <span className="shrink-0 text-xs text-muted-foreground">{t("solo nel {anno}", { anno })}</span>}
            </>, stile = cn("flex min-h-11 w-full items-center gap-3 px-4 py-2 text-left", v.al < oggi && "opacity-60");
            return <li key={v.chiave}>{puoModificare
              ? <button type="button" className={cn(stile, "hover:bg-muted/50 focus-visible:bg-muted/50 focus-visible:outline-none")} onClick={() => setFinestra({ tipo: "voce", voce: v })}>{riga}</button>
              : <div className={stile}>{riga}</div>}</li>;
          })}</ul>}
      </div>
    </div>}

    {finestra?.tipo === "chiusura" && <ChiusuraDialog tutte={festivita} onClose={chiudi} />}
    {finestra?.tipo === "nuova" && <FestaDialog nuova={finestra.festa} voci={voci} onClose={chiudi} />}
    {finestra?.tipo === "voce" && ("richieste" in finestra.voce ? <ChiusuraFerieDialog voce={finestra.voce} quando={quando(finestra.voce)} onClose={chiudi} />
      : finestra.voce.tipo === "chiusura" ? <ChiusuraDialog voce={finestra.voce} tutte={festivita} onClose={chiudi} />
      : <FestaDialog voce={finestra.voce} voci={voci} onClose={chiudi} />)}
  </div>;
}
