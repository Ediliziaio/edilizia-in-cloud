/**
 * Tab "Documenti" in PersonalePage.
 *
 * Leggeva `documenti_operai`, mentre il badge scadenze della lista Profili e la
 * scheda del dipendente leggevano `hr_documenti`: due tabelle diverse nella
 * stessa pagina, per giunta con l'upload rotto (il bucket `documenti-operai`
 * non è mai esistito, quindi ogni caricamento falliva). Ora la fonte è una
 * sola, `hr_documenti`: la stessa dei badge, della scheda profilo, degli avvisi
 * di scadenza e di quello che l'operaio vede sul telefono.
 *
 * Sezione 1: scadenze di tutta l'azienda.
 * Sezione 2: documenti della singola persona (stesso editor della scheda).
 */
import { AccantoPagina } from "@/components/shared/PaginaAzienda";
import { BarraElenco, RICERCA_ELENCO, VisteElenco } from "@/components/orders/BarraElenco";
import { OperationalSummary, OperationalSummaryMetric } from "@/components/shared/OperationalSummary";
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { useHrScadenzeAzienda, type ScadenzaAzienda } from "@/hooks/useHrDocumenti";
import { STATO_BADGE, categoriaLabel } from "@/types/hrDocumenti";
import { FileText, AlertTriangle, ArrowLeft, CheckCircle2, Search } from "lucide-react";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import { HrDocumentiSection } from "@/components/hr/HrDocumentiSection";
import { RinnovoDocumento } from "@/components/hr/RinnovoDocumento";
import { PushConsentBanner } from "@/components/hr/PushConsentBanner";
import { Skeleton } from "@/components/ui/skeleton";
import { HrQueryError } from "@/components/hr/HrQueryError";
import { HrPager } from "@/components/hr/HrPager";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

interface ProfiloOption {
  id: string;
  nome: string;
  cognome: string;
  mansione: string | null;
  reparto: string | null;
  attivo: boolean;
}

const PER_PAGINA = 20;
const nomeDi = (p: ProfiloOption) => [p.nome, p.cognome].filter(Boolean).join(" ") || p.id.slice(0, 8);

function fmt(d: string | null): string {
  if (!d) return "—";
  const [y, m, g] = d.split("-");
  return `${g}/${m}/${y}`;
}

type Filtro = "da_gestire" | "scaduto" | "in_scadenza" | "senza_data" | "sostituito";

export function TabDocumenti({ filtroIniziale }: { filtroIniziale?: string | null } = {}) {
  const t = useT();
  const companyId = useEffectiveCompanyId();
  const [selectedProfilo, setSelectedProfilo] = useState<string>("");
  const [view, setView] = useState("scadenze");
  const [page, setPage] = useState(0);
  const [filtro, setFiltro] = useState<Filtro>(() => (["scaduto", "in_scadenza", "senza_data"] as const).find((f) => f === filtroIniziale) ?? "da_gestire");
  const [cercaDoc, setCercaDoc] = useState("");
  const [cerca, setCerca] = useState("");
  const [paginaPersone, setPaginaPersone] = useState(0);
  const [pushBannerDismissed, setPushBannerDismissed] = useState(false);

  // Niente più filtro `user_id IS NOT NULL`: i documenti stanno sul profilo HR,
  // quindi anche chi non ha (ancora) un accesso alla piattaforma è gestibile.
  const { data: profili = [], isLoading: loadingProfili, isError: errorProfili, refetch: retryProfili } = useQuery<ProfiloOption[]>({
    // Stesso inizio dell'elenco Profili: chi salva una scheda aggiorna anche questo.
    queryKey: ["hr-profili-all", companyId, "documenti"],
    queryFn: async ({ signal }) => {
      const rows: ProfiloOption[] = [];
      for (let from = 0; ; from += 500) {
      const { data, error } = await supabase
        .from("hr_profili")
        .select("id, nome, cognome, mansione, reparto, attivo")
        .eq("company_id", companyId!)
        .order("attivo", { ascending: false })
        .order("cognome", { ascending: true }).order("id")
        .range(from, from + 499).abortSignal(signal);
      if (error) throw error;
      rows.push(...(data ?? []));
      if (!data || data.length < 500) break;
      }
      return rows;
    },
    enabled: !!companyId,
  });

  const { data: documenti = [], isLoading: loadingScadenze, isError: errorScadenze, refetch: retryScadenze } = useHrScadenzeAzienda();
  const conScadenza = useMemo(() => documenti.filter((d) => d.data_scadenza && d.attivo !== false), [documenti]);
  const daControllare = useMemo(() => documenti.filter((d) => d.senzaData && d.attivo !== false), [documenti]);
  const scaduti = conScadenza.filter((s) => s.stato === "scaduto").length;
  const inScadenza = conScadenza.filter((s) => s.stato === "in_scadenza").length;
  const sostituiti = conScadenza.filter((s) => s.stato === "sostituito").length;
  const senzaData = filtro === "senza_data";
  const daMostrare = useMemo(
    () => senzaData ? daControllare : conScadenza.filter((s) => filtro === "da_gestire" ? s.stato === "scaduto" || s.stato === "in_scadenza" : s.stato === filtro),
    [filtro, senzaData, daControllare, conScadenza],
  );
  const elenco = useMemo(() => {
    const testo = cercaDoc.trim().toLocaleLowerCase("it-IT");
    return testo ? daMostrare.filter((d) => `${d.persona} ${d.mansione ?? ""} ${d.titolo ?? ""} ${categoriaLabel(d.categoria)}`.toLocaleLowerCase("it-IT").includes(testo)) : daMostrare;
  }, [daMostrare, cercaDoc]);
  const corrente = Math.min(page, Math.max(0, Math.ceil(elenco.length / PER_PAGINA) - 1));
  // Un secondo tocco sullo stesso riquadro torna a scaduti e in scadenza insieme.
  const mostra = (v: typeof filtro) => { setFiltro((f) => f === v ? "da_gestire" : v); setPage(0); };
  const apriPersona = (id: string) => { setSelectedProfilo(id); setView("per-persona"); };

  // Una riga per persona con i suoi documenti: prima chi ha qualcosa da sistemare.
  const persone = useMemo(() => {
    const perPersona = new Map<string, ScadenzaAzienda[]>();
    for (const d of documenti) perPersona.set(d.hr_profilo_id, [...(perPersona.get(d.hr_profilo_id) ?? []), d]);
    const testo = cerca.trim().toLocaleLowerCase("it-IT");
    return profili
      .filter((p) => !testo || `${nomeDi(p)} ${p.mansione ?? ""}`.toLocaleLowerCase("it-IT").includes(testo))
      .map((p) => {
        const suoi = perPersona.get(p.id) ?? [];
        const quanti = (stato: ScadenzaAzienda["stato"]) => suoi.filter((d) => d.stato === stato).length;
        return { p, totale: suoi.length, scaduti: quanti("scaduto"), inScadenza: quanti("in_scadenza"), senzaData: suoi.filter((d) => d.senzaData).length };
      })
      .sort((a, b) => Number(b.p.attivo) - Number(a.p.attivo) || b.scaduti - a.scaduti || b.inScadenza - a.inScadenza || b.senzaData - a.senzaData);
  }, [documenti, profili, cerca]);
  const correntePersone = Math.min(paginaPersone, Math.max(0, Math.ceil(persone.length / PER_PAGINA) - 1));

  return (
    <div className="space-y-3">
      {!pushBannerDismissed && (
        <PushConsentBanner onDismiss={() => setPushBannerDismissed(true)} />
      )}

      <AccantoPagina>
        <VisteElenco label={t("Documenti da mostrare")} valore={view} onCambia={setView} viste={[
          { id: "scadenze", nome: t("Scadenze globali"), icona: AlertTriangle },
          { id: "per-persona", nome: t("Per persona"), icona: FileText },
        ]} />
      </AccantoPagina>

      {/* I numeri di tutta l'azienda: dalla scheda «Per persona» un tocco porta all'elenco di quei documenti. */}
      {!errorScadenze && (
        <OperationalSummary compatto fascia label={t("Documenti da mostrare")} title={t("Riepilogo")} icon={FileText}>
          {([
            [t("Scaduti"), scaduti, "scaduto"],
            [t("In scadenza"), inScadenza, "in_scadenza"],
            [t("Senza data di scadenza"), daControllare.length, "senza_data"],
          ] as const).map(([nome, n, quale]) => (
            <OperationalSummaryMetric key={nome} tone="orange" label={nome} value={n} isLoading={loadingScadenze} active={view === "scadenze" && filtro === quale}
              onClick={() => { if (view === "scadenze") mostra(quale); else { setView("scadenze"); setFiltro(quale); setPage(0); } }} />
          ))}
          <OperationalSummaryMetric tone="blue" label={t("Documenti in tutto")} value={documenti.length} isLoading={loadingScadenze} />
        </OperationalSummary>
      )}

      {view === "scadenze" ? <>
        {/* ── Scadenze di tutta l'azienda ───────────────────────────────────── */}
          {!errorScadenze && !loadingScadenze && senzaData && elenco.length > 0 && (
            <p className="text-xs text-muted-foreground">{t("Per questi documenti non arriva nessun avviso. Apri la persona: scrivi la data oppure indica che la scadenza non è prevista.")}</p>
          )}

          {!errorScadenze && !loadingScadenze && (daMostrare.length > 0 || cercaDoc || sostituiti > 0) && (
            <BarraElenco label={t("Filtri")}>
              <div className={RICERCA_ELENCO}>
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                <Input type="search" className="h-8 pl-8 text-xs" value={cercaDoc} aria-label={t("Cerca persona o documento")} placeholder={t("Cerca persona o documento")}
                  onChange={(e) => { setCercaDoc(e.target.value); setPage(0); }} />
              </div>
              {/* Quelli già rinnovati non contano fra gli scaduti, ma si possono sempre rivedere. */}
              {sostituiti > 0 && <Button type="button" size="sm" variant={filtro === "sostituito" ? "secondary" : "ghost"} className="h-8 shrink-0 text-xs text-muted-foreground" aria-pressed={filtro === "sostituito"} onClick={() => mostra("sostituito")}>
                {sostituiti === 1 ? t("1 già rinnovato") : t("{n} già rinnovati", { n: sostituiti })}
              </Button>}
            </BarraElenco>
          )}

          {loadingScadenze ? (
            <Skeleton className="h-40 w-full rounded-xl" />
          ) : errorScadenze ? <HrQueryError label={t("Scadenze non disponibili")} onRetry={retryScadenze} /> : elenco.length === 0 && (cercaDoc.trim() || filtro === "scaduto" || filtro === "in_scadenza" || filtro === "sostituito") ? (
            <p className="rounded-xl border border-dashed p-6 text-sm text-muted-foreground">{t("Nessun documento trovato.")}</p>
          ) : elenco.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-xl border border-dashed p-12 text-center">
              <CheckCircle2 className="mb-3 h-10 w-10 text-emerald-500/60" />
              <p className="text-sm font-medium">{t("Nessuna scadenza da gestire")}</p>
              <p className="mt-1 text-xs text-muted-foreground">
                {senzaData
                  ? t("Ogni documento ha la sua data o è segnato come senza scadenza.")
                  : conScadenza.length === 0
                    ? t("Non ci sono ancora documenti con una data di scadenza.")
                    : t("Tutti i {n} documenti con scadenza sono in regola.", { n: conScadenza.length })}
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto rounded-xl border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t("Persona")}</TableHead>
                    <TableHead>{t("Documento")}</TableHead>
                    <TableHead>{t("Scadenza")}</TableHead>
                    <TableHead>{t("Stato")}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {elenco.slice(corrente * PER_PAGINA, (corrente + 1) * PER_PAGINA).map((s) => {
                    const badge = STATO_BADGE[s.senzaData ? "da_verificare" : s.stato];
                    return (
                      <TableRow
                        key={s.id}
                        className="cursor-pointer"
                        onClick={() => apriPersona(s.hr_profilo_id)}
                      >
                        <TableCell className="text-sm font-medium">
                          <button type="button" className="text-left underline-offset-4 hover:underline" onClick={(event) => { event.stopPropagation(); apriPersona(s.hr_profilo_id); }}>{s.persona}</button>
                          {s.mansione && (
                            <span className="block text-xs font-normal text-muted-foreground">{s.mansione}</span>
                          )}
                        </TableCell>
                        <TableCell className="text-sm">
                          {s.titolo || categoriaLabel(s.categoria)}
                          {s.titolo && (
                            <span className="block text-xs text-muted-foreground">{categoriaLabel(s.categoria)}</span>
                          )}
                          {s.rinnovo && <RinnovoDocumento rinnovo={s.rinnovo} certo={s.stato === "sostituito"} />}
                        </TableCell>
                        <TableCell className="text-sm">{fmt(s.data_scadenza)}</TableCell>
                        <TableCell>
                          <Badge variant="outline" className={badge.cls}>{t(badge.label)}</Badge>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          )}
          {!errorScadenze && <HrPager total={elenco.length} page={page} onPage={setPage} />}
      </> : <>
        {/* ── Documenti della singola persona ───────────────────────────────── */}
          {errorProfili ? <HrQueryError label={t("Elenco persone non disponibile")} onRetry={retryProfili} /> : loadingProfili ? (
            <Skeleton className="h-40 w-full rounded-xl" />
          ) : selectedProfilo && companyId ? (
            <>
              <BarraElenco label={t("Persona")}>
                <Button size="sm" variant="outline" className="h-8 shrink-0 gap-1.5 text-xs" onClick={() => setSelectedProfilo("")}>
                  <ArrowLeft className="h-4 w-4" aria-hidden="true" />{t("Tutte le persone")}
                </Button>
                <Select value={selectedProfilo} onValueChange={setSelectedProfilo}>
                  <SelectTrigger className="h-8 w-auto min-w-0 max-w-64 gap-1 text-xs" aria-label={t("Persona")}>
                    <SelectValue placeholder={t("Seleziona persona…")} />
                  </SelectTrigger>
                  <SelectContent>
                    {profili.map((p) => (
                      <SelectItem key={p.id} value={p.id}>
                        {nomeDi(p)}{p.mansione ? ` · ${p.mansione}` : ""}{!p.attivo ? ` ${t("· Cessato")}` : ""}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </BarraElenco>
              <HrDocumentiSection key={selectedProfilo} profiloId={selectedProfilo} companyId={companyId} />
            </>
          ) : (
            <>
              <BarraElenco label={t("Filtri")}>
                <div className={RICERCA_ELENCO}>
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                  <Input type="search" className="h-8 pl-8 text-xs" value={cerca} aria-label={t("Cerca persona o mansione")} placeholder={t("Cerca persona o mansione…")}
                    onChange={(e) => { setCerca(e.target.value); setPaginaPersone(0); }} />
                </div>
              </BarraElenco>
              {errorScadenze && <HrQueryError label={t("Scadenze non disponibili")} onRetry={retryScadenze} />}
              {persone.length === 0 ? <p className="rounded-xl border border-dashed p-6 text-sm text-muted-foreground">{t("Nessuna persona trovata.")}</p> : (
                <ul className="divide-y rounded-xl border">
                  {persone.slice(correntePersone * PER_PAGINA, (correntePersone + 1) * PER_PAGINA).map(({ p, ...n }) => (
                    <li key={p.id}>
                      <button type="button" onClick={() => setSelectedProfilo(p.id)}
                        className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2.5 text-left hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary sm:px-4">
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-medium">{nomeDi(p)}{!p.attivo ? ` ${t("· Cessato")}` : ""}</span>
                          {p.mansione && <span className="block truncate text-xs text-muted-foreground">{p.mansione}</span>}
                        </span>
                        {!errorScadenze && !loadingScadenze && <>
                          {n.scaduti > 0 && <Badge variant="outline" className={STATO_BADGE.scaduto.cls}>{t("Scaduti")}: {n.scaduti}</Badge>}
                          {n.inScadenza > 0 && <Badge variant="outline" className={STATO_BADGE.in_scadenza.cls}>{t("In scadenza")}: {n.inScadenza}</Badge>}
                          {n.senzaData > 0 && <Badge variant="outline" className={STATO_BADGE.da_verificare.cls}>{t("Senza data")}: {n.senzaData}</Badge>}
                          <span className="text-xs text-muted-foreground">{n.totale === 0 ? t("Nessun documento") : n.totale === 1 ? t("1 documento") : t("{n} documenti", { n: n.totale })}</span>
                        </>}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              <HrPager total={persone.length} page={correntePersone} onPage={setPaginaPersone} />
            </>
          )}
      </>}
    </div>
  );
}
