import { useMemo, useState, type ReactNode } from "react";
import { Clock, Phone, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { HrPager } from "@/components/hr/HrPager";
import { ETICHETTA_GRUPPO, GRUPPI_OGGI, type GruppoOggi, type PersonaOggi } from "@/lib/personale/attesiOggi";
import { valoriDistinti } from "@/lib/personale/timbrature";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

const PUNTO: Record<GruppoOggi, string> = {
  manca: "bg-red-500", in_azienda: "bg-emerald-500", in_pausa: "bg-amber-500", uscito: "bg-slate-400", piu_tardi: "bg-violet-500",
  non_timbra: "bg-blue-500", altrove: "bg-indigo-500", assente: "bg-sky-500", riposo: "bg-slate-300", senza_orario: "bg-slate-300",
};
const TUTTI = "__tutti__";
/** Due righe da tre: la pagina serve anche a guardare il registro qui sotto. */
const PER_PAGINA = 6;

/**
 * «Chi è atteso oggi»: per primi quelli che mancano, col telefono e la registrazione a portata di mano.
 * Fino al 22/12/2026 diceva solo chi aveva timbrato: chi era di riposo, in ferie o non timbra mai finiva in «Non ha timbrato».
 */
export function PannelloPresenze({ persone, onRegistra, onRegistraPiu, azioni }: { /** Più persone insieme, solo per chi può modificare. */ onRegistraPiu?: (persone: PersonaOggi[]) => void; persone: PersonaOggi[]; /** Accanto al titolo. */ azioni?: ReactNode; /** Solo per chi può modificare. */ onRegistra?: (profiloId: string) => void }) {
  const t = useT();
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
  const attivo = scelto && perGruppo.has(scelto) ? scelto : gruppi[0];
  const elenco = attivo ? perGruppo.get(attivo)! : [];
  // Chi risulta già registrato (ha una nota) non si registra due volte.
  const insieme = attivo === "manca" || attivo === "non_timbra" ? elenco.filter((p) => !p.nota) : [];
  const dentro = (perGruppo.get("in_azienda")?.length ?? 0) + (perGruppo.get("in_pausa")?.length ?? 0);
  const key = `${reparto}:${attivo}`;
  const page = Math.min(paging.key === key ? paging.page : 0, Math.max(0, Math.ceil(elenco.length / PER_PAGINA) - 1));

  const dettaglio = (p: PersonaOggi) => {
    if (p.nota) return t(p.nota);
    if (!p.ora) return t(ETICHETTA_GRUPPO[p.gruppo]);
    if (p.gruppo === "manca") return t("Doveva entrare alle {ora}", { ora: p.ora });
    if (p.gruppo === "piu_tardi" || p.gruppo === "non_timbra") return t("Inizia alle {ora}", { ora: p.ora });
    return t("dalle {ora}", { ora: p.ora });
  };

  return (
    <Card>
      <CardHeader className="pb-3 max-sm:p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="flex items-center gap-2 text-base">
            <Clock className="h-4 w-4" aria-hidden="true" />
            {t("Chi è atteso oggi")}
            <span className="text-sm font-normal text-muted-foreground tabular-nums">{t("{n} in azienda ora", { n: dentro })}</span>
          </CardTitle>
          <div className="flex flex-wrap items-center gap-2 max-sm:-ml-3">
          {azioni}
          {reparti.length > 1 && (
            <Select value={reparto} onValueChange={setReparto}>
              <SelectTrigger className="h-8 w-[180px] text-xs max-sm:hidden" aria-label={t("Reparto")}><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={TUTTI}>{t("Tutti i reparti")}</SelectItem>
                {reparti.map((r) => <SelectItem key={r} value={r}>{r}</SelectItem>)}
              </SelectContent>
            </Select>
          )}
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-3 max-sm:p-3 max-sm:pt-0">
        {!attivo ? <p className="text-sm text-muted-foreground">{t("Nessun profilo HR attivo")}</p> : <>
          <div className="flex flex-wrap gap-2 max-sm:gap-1.5" role="group" aria-label={t("Stato delle persone")}>
            {gruppi.map((g) => (
              <button key={g} type="button" aria-pressed={attivo === g} onClick={() => setScelto(g)}
                className={cn("flex min-h-10 items-center gap-2 rounded-lg border px-3 py-1.5 text-left transition-colors hover:bg-muted/50 max-sm:px-2", attivo === g && "border-primary bg-primary/5", g === "manca" && "border-red-300")}>
                <span className={cn("h-2.5 w-2.5 rounded-full", PUNTO[g])} aria-hidden="true" />
                <span className="text-lg font-semibold leading-none tabular-nums">{perGruppo.get(g)!.length}</span>
                <span className="text-xs text-muted-foreground">{t(ETICHETTA_GRUPPO[g])}</span>
              </button>
            ))}
            {onRegistraPiu && insieme.length > 1 && <Button size="sm" variant="ghost" className="min-h-10 gap-2 sm:ml-auto" onClick={() => onRegistraPiu(insieme)}><Users className="h-4 w-4" aria-hidden="true" />{t("Registra più persone")}</Button>}
          </div>
          <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {elenco.slice(page * PER_PAGINA, (page + 1) * PER_PAGINA).map((p) => (
              <li key={p.id} className="flex items-center gap-2 rounded-lg border p-2">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white" style={{ backgroundColor: p.colore || "#0EA5E9" }} aria-hidden="true">
                  {p.nome?.[0]}{p.cognome?.[0]}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{p.nome} {p.cognome}</p>
                  <p className="text-xs sm:truncate text-muted-foreground">{dettaglio(p)}{p.gruppo !== "manca" && p.mansione ? ` · ${p.mansione}` : ""}</p>
                </div>
                {p.gruppo === "manca" && <>
                  {p.telefono && <Button asChild size="icon" variant="outline" className="h-10 w-10 shrink-0">
                    <a href={`tel:${p.telefono.replace(/[^\d+]/g, "")}`} aria-label={t("Chiama {nome}", { nome: `${p.nome} ${p.cognome}` })}><Phone className="h-4 w-4" aria-hidden="true" /></a>
                  </Button>}
                  {onRegistra && <Button size="sm" variant="outline" className="h-10 shrink-0" aria-label={`${t("Registra")}: ${p.nome} ${p.cognome}`} onClick={() => onRegistra(p.id)}>{t("Registra")}</Button>}
                </>}
              </li>
            ))}
          </ul>
        </>}
        <HrPager total={elenco.length} pageSize={PER_PAGINA} page={page} onPage={(value) => setPaging({ key, page: value })} />
        {attivo === "manca" && <p className="text-xs text-muted-foreground">{t("Di solito timbrano, l'orario è iniziato da almeno un quarto d'ora e non risulta un'assenza.")}</p>}
        {attivo === "non_timbra" && <p className="text-xs text-muted-foreground">{t("Secondo l'orario oggi lavorano, ma nell'ultimo mese non hanno timbrato con regolarità.")}</p>}
        {attivo === "senza_orario" && <p className="text-xs text-muted-foreground">{t("Con giorni e orario nella scheda si può dire se manca qualcuno.")}</p>}
      </CardContent>
    </Card>
  );
}
