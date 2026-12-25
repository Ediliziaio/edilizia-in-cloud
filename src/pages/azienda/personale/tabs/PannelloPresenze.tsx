import { OperationalSummary, OperationalSummaryMetric } from "@/components/shared/OperationalSummary";
import { KpiMobili } from "@/components/mobile/FiltriMobile";
import { useIsMobile } from "@/hooks/use-mobile";
import { useMemo, useState, type ReactNode } from "react";
import { Clock, Phone, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { AvatarPersona } from "@/components/hr/AvatarPersona";
import { HrPager } from "@/components/hr/HrPager";
import { ETICHETTA_GRUPPO, GRUPPI_OGGI, type GruppoOggi, type PersonaOggi } from "@/lib/personale/attesiOggi";
import { valoriDistinti } from "@/lib/personale/timbrature";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

const TUTTI = "__tutti__";
const PER_PAGINA = 10;
/** Chi non c'è, e perché: è la prima cosa da sapere. Dopo, tutti gli altri; il numero in alto ne isola uno. */
const PRIMA: GruppoOggi[] = ["manca", "assente", "altrove", "piu_tardi", "non_timbra", "in_azienda", "in_pausa", "uscito", "senza_orario", "riposo"];
const SPIEGA: Partial<Record<GruppoOggi, string>> = {
  manca: "Di solito timbrano, l'orario è iniziato da almeno un quarto d'ora e non risulta un'assenza.",
  non_timbra: "Secondo l'orario oggi lavorano, ma nell'ultimo mese non hanno timbrato con regolarità.",
  senza_orario: "Con giorni e orario nella scheda si può dire se manca qualcuno.",
};

/**
 * «Chi c'è oggi»: un numero per gruppo e, sotto, chi manca e chi è assente col motivo; da qui si chiama e si registra.
 * Fino al 22/12/2026 diceva solo chi aveva timbrato: chi era di riposo, in ferie o non timbra mai finiva in «Non ha timbrato».
 */
export function PannelloPresenze({ persone, onRegistra, onRegistraPiu, onApri, accanto }: {
  persone: PersonaOggi[];
  /** Solo per chi può modificare. */
  onRegistra?: (profiloId: string) => void;
  /** Più persone insieme, solo per chi può modificare. */
  onRegistraPiu?: (persone: PersonaOggi[]) => void;
  /** Apre la scheda della persona. */
  onApri?: (profiloId: string) => void;
  /** Di fianco alle persone; sul telefono sotto. */
  accanto?: ReactNode;
}) {
  const t = useT();
  const telefono = useIsMobile(640);
  const [reparto, setReparto] = useState(TUTTI);
  const [scelto, setScelto] = useState<GruppoOggi | null>(null);
  const [paging, setPaging] = useState({ key: "", page: 0 });

  const reparti = useMemo(() => valoriDistinti(persone, "reparto"), [persone]);
  const visibili = useMemo(() => persone.filter((p) => reparto === TUTTI || ((p.reparto ?? "").trim() || "(non indicato)") === reparto), [persone, reparto]);
  const perGruppo = useMemo(() => {
    const m = new Map<GruppoOggi, PersonaOggi[]>();
    for (const p of visibili) m.set(p.gruppo, [...(m.get(p.gruppo) ?? []), p]);
    return m;
  }, [visibili]);

  const gruppi = GRUPPI_OGGI.filter((g) => perGruppo.has(g));
  const attivo = scelto && perGruppo.has(scelto) ? scelto : null;
  const mostrati = attivo ? [attivo] : PRIMA.filter((g) => perGruppo.has(g));
  const righe = mostrati.flatMap((g) => perGruppo.get(g)!);
  // Chi risulta già registrato (ha una nota) non si registra due volte.
  const daRegistrare = (g: GruppoOggi) => g === "manca" || g === "non_timbra" ? perGruppo.get(g)!.filter((p) => !p.nota) : [];
  const key = `${reparto}:${attivo}`;
  const page = Math.min(paging.key === key ? paging.page : 0, Math.max(0, Math.ceil(righe.length / PER_PAGINA) - 1));
  const inPagina = new Set(righe.slice(page * PER_PAGINA, (page + 1) * PER_PAGINA).map((p) => p.id));
  const scegli = (g: GruppoOggi) => setScelto(attivo === g ? null : g);

  const dettaglio = (p: PersonaOggi) => {
    if (p.nota) return t(p.nota);
    if (!p.ora) return t(ETICHETTA_GRUPPO[p.gruppo]);
    if (p.gruppo === "manca") return t("Doveva entrare alle {ora}", { ora: p.ora });
    if (p.gruppo === "piu_tardi" || p.gruppo === "non_timbra") return t("Inizia alle {ora}", { ora: p.ora });
    return t("dalle {ora}", { ora: p.ora });
  };

  const sceltaReparto = reparti.length > 1 && (
    <Select value={reparto} onValueChange={setReparto}>
      <SelectTrigger className="h-8 w-auto max-w-[180px] gap-1 text-xs" aria-label={t("Reparto")}><SelectValue /></SelectTrigger>
      <SelectContent>
        <SelectItem value={TUTTI}>{t("Tutti i reparti")}</SelectItem>
        {reparti.map((r) => <SelectItem key={r} value={r}>{r}</SelectItem>)}
      </SelectContent>
    </Select>
  );

  const riga = (p: PersonaOggi) => {
    const nome = `${p.nome} ${p.cognome}`;
    return (
      <li key={p.id} className="flex min-h-12 items-center gap-3 px-3 py-1.5">
        <AvatarPersona nome={p.nome} cognome={p.cognome} colore={p.colore} foto={p.foto} />
        <div className="min-w-0 flex-1">
          {onApri
            ? <button type="button" className="tap-compact block max-w-full truncate text-left text-sm font-medium hover:underline" onClick={() => onApri(p.id)}>{nome}</button>
            : <p className="truncate text-sm font-medium">{nome}</p>}
          <p className="truncate text-xs text-muted-foreground">
            <span className={p.gruppo === "manca" ? "font-medium text-orange-700 dark:text-orange-300" : undefined}>{dettaglio(p)}</span>{p.mansione && <span className="max-sm:hidden"> · {p.mansione}</span>}
          </p>
        </div>
        {p.telefono && <Button asChild size="icon" variant="ghost" className="h-9 w-9 shrink-0 max-sm:h-11 max-sm:w-11">
          <a href={`tel:${p.telefono.replace(/[^\d+]/g, "")}`} aria-label={t("Chiama {nome}", { nome })}><Phone className="h-4 w-4" aria-hidden="true" /></a>
        </Button>}
        {p.gruppo === "manca" && onRegistra && <Button size="sm" variant="outline" className="h-8 shrink-0 text-xs max-sm:h-11" aria-label={`${t("Registra")}: ${nome}`} onClick={() => onRegistra(p.id)}>{t("Registra")}</Button>}
      </li>
    );
  };

  return (
    <div className="space-y-3">
      {telefono ? (
        <KpiMobili voci={gruppi.map((g) => ({
          label: t(ETICHETTA_GRUPPO[g]), valore: perGruppo.get(g)!.length, attivo: attivo === g, onClick: () => scegli(g),
          tono: g === "manca" ? "text-orange-700 dark:text-orange-300" : "text-[color:var(--blu)]",
        }))} />
      ) : (
        <OperationalSummary label={t("Stato delle persone")} title={t("Chi c'è oggi")} icon={Clock} destra={sceltaReparto || undefined}>
          {gruppi.map((g) => <OperationalSummaryMetric key={g} tone={g === "manca" ? "orange" : "blue"} label={t(ETICHETTA_GRUPPO[g])} value={perGruppo.get(g)!.length}
            active={attivo === g} onClick={() => scegli(g)} />)}
        </OperationalSummary>
      )}
      <div className={accanto ? "grid items-start gap-3 lg:grid-cols-2" : undefined}>
        <div className="overflow-hidden rounded-xl border bg-card">
          {!mostrati.length ? <p className="px-3 py-6 text-center text-sm text-muted-foreground">{t("Nessun profilo HR attivo")}</p> : mostrati.map((g) => {
            const delGruppo = perGruppo.get(g)!, qui = delGruppo.filter((p) => inPagina.has(p.id)), insieme = daRegistrare(g);
            if (!qui.length) return null;
            return (
              <section key={g} aria-label={t(ETICHETTA_GRUPPO[g])} className="border-b last:border-b-0">
                <div className="flex min-h-10 items-center justify-between gap-2 border-b bg-muted/40 px-3">
                  <h2 className="text-xs font-semibold" title={SPIEGA[g] && t(SPIEGA[g]!)}>{t(ETICHETTA_GRUPPO[g])} · {delGruppo.length}</h2>
                  {onRegistraPiu && insieme.length > 1 && <Button size="sm" variant="ghost" className="h-8 gap-1.5 px-2 text-xs" onClick={() => onRegistraPiu(insieme)}><Users className="h-3.5 w-3.5" aria-hidden="true" />{t("Registra più persone")}</Button>}
                </div>
                <ul className="divide-y">{qui.map(riga)}</ul>
                {attivo && SPIEGA[g] && <p className="border-t px-3 py-2 text-xs text-muted-foreground">{t(SPIEGA[g]!)}</p>}
              </section>
            );
          })}
          {righe.length > PER_PAGINA && <div className="border-t px-3 py-1.5"><HrPager total={righe.length} pageSize={PER_PAGINA} page={page} onPage={(value) => setPaging({ key, page: value })} /></div>}
        </div>
        {accanto}
      </div>
    </div>
  );
}
