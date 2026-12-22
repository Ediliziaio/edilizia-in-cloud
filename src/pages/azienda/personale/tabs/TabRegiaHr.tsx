/**
 * Regia: che cosa c'è da fare sul personale, in ordine. Ogni riga dice quante e chi, e «Apri» porta proprio a quelle.
 * Fino al 22/12/2026 c'erano un voto «51/100» ed etichette alta/media che non dicevano da dove cominciare.
 */
import { lazy, Suspense, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { AlarmClock, Building2, CalendarClock, CalendarCheck, CheckCircle2, ClipboardCheck, ClipboardList, ClipboardX, Clock, FileWarning, FileClock, History, Network, Scale, UserRoundCheck, UserRoundX, Users, type LucideIcon } from "lucide-react";
import { formatDistanceToNow } from "date-fns";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { UniformSelect } from "@/components/ui/uniform-select";
import { NavyStatCard } from "@/components/costi/KpiCard";
import { HrQueryError } from "@/components/hr/HrQueryError";
import { RapportiniPerSettimana } from "@/components/orders/ApprovaPerSettimana";
import { useAttesiOggi, useGiornateDiOggi } from "@/hooks/useAttesiOggi";
import { useDatiRichiesti } from "@/hooks/useDatiRichiesti";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { useHrScadenzeAzienda } from "@/hooks/useHrDocumenti";
import { oggiRoma } from "@/hooks/useOperai";
import { useAllHrProfili } from "@/hooks/useOrganigramma";
import { usePermissions } from "@/hooks/usePermissions";
import { usePuoApprovareRapportini } from "@/hooks/usePuoApprovareRapportini";
import { useRapportiniSenzaPresenza } from "@/hooks/useRapportiniSenzaPresenza";
import { useRegolePersonale } from "@/hooks/useRegolePersonale";
import { useRichieste } from "@/hooks/useRichieste";
import { useLiveStatus } from "@/hooks/useTimbratura";
import { useUsciteDimenticate } from "@/hooks/useUsciteDimenticate";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import { formatDateShort } from "@/lib/formatters";
import { datiMancanti } from "@/lib/personale/datiMancanti";
import { mancaDataAssunzione } from "@/lib/personale/hrAnagraficheControllo";
import { buildOrgTree, orgLinksToReview } from "@/lib/personale/organizzazione";
import { contrattoInScadenza, contrattoSenzaFine, saldoSottoZero, senzaOrario } from "@/lib/personale/regolePersonale";
import { spostaMese } from "@/lib/personale/presenze";
import { useT, dateFnsCampo, intlCampo } from "@/lib/campo/lingua/LinguaCampo";

const PresenzeAutomaticheDialog = lazy(() => import("@/components/personale/PresenzeAutomaticheDialog").then((m) => ({ default: m.PresenzeAutomaticheDialog })));

type Vai = (tab: string, parametri?: Record<string, string>) => void;
type Registro = Pick<Tables<"company_activity_log">, "id" | "created_at" | "event_type" | "action" | "description" | "actor_name" | "target_label">;
interface Cosa { chiave: string; titolo: string; nomi: string[]; quante: number; icona: LucideIcon; tab: string; parametri?: Record<string, string>; /** Pagina fuori dal personale. */ percorso?: string; }
const PREAVVISI = [15, 30, 45, 60, 90, 120];
const PRESENTE = new Set(["presente", "smart_working", "trasferta", "missione"]);
const ASSENTE = new Set(["assente", "ferie", "malattia", "infortunio", "maternita", "paternita", "lutto"]);
const nomeDi = (p: { nome?: string | null; cognome?: string | null }) => [p.nome, p.cognome].filter(Boolean).join(" ") || "—";

export function TabRegiaHr({ onNavigate }: { onNavigate?: Vai }) {
  const t = useT();
  const companyId = useEffectiveCompanyId();
  const oggi = oggiRoma();
  const permessi = usePermissions();
  const scrive = !permessi.isLoading && !!permessi.canEditPersone && !permessi.solaLettura;
  const profiliQ = useAllHrProfili();
  const richiesteQ = useRichieste({ stato: "in_attesa" });
  const liveQ = useLiveStatus();
  const documentiQ = useHrScadenzeAzienda();
  const usciteQ = useUsciteDimenticate();
  const { richiesti } = useDatiRichiesti(companyId);
  const regola = useRegolePersonale(companyId);
  const [presenzeAperte, setPresenzeAperte] = useState(false);
  const { canApprove: approva } = usePuoApprovareRapportini();
  const [rapportiniAperti, setRapportiniAperti] = useState(false);
  const [registroAperto, setRegistroAperto] = useState(false);

  const naviga = useNavigate();
  const rapportiniQ = useRapportiniSenzaPresenza(!permessi.isLoading && !!permessi.canViewOrders);
  const giornateQ = useGiornateDiOggi();
  const attesiQ = useAttesiOggi();
  // Il mese scorso ancora aperto si ricorda solo a chi usa le presenze: se non ce n'è nessuna, non c'è niente da chiudere.
  const meseScorso = spostaMese(oggi.slice(0, 7), -1);
  const daChiudereQ = useQuery({
    queryKey: ["hr-month-closure", companyId, meseScorso, "da-chiudere"],
    enabled: !!companyId && scrive && !!permessi.isAdmin,
    staleTime: 5 * 60 * 1000,
    queryFn: async () => {
      const [giornate, chiusura] = await Promise.all([
        supabase.from("hr_giornate").select("id").eq("company_id", companyId!).gte("data", `${meseScorso}-01`).lt("data", `${oggi.slice(0, 7)}-01`).limit(1),
        supabase.from("hr_chiusure_mensili" as never).select("stato").eq("company_id", companyId!).eq("mese", `${meseScorso}-01`).eq("stato", "chiuso").limit(1),
      ]);
      if (giornate.error) throw giornate.error;
      if (chiusura.error) throw chiusura.error;
      return !!giornate.data?.length && !(chiusura.data as unknown[] | null)?.length;
    },
  });
  const sediQ = useQuery({
    queryKey: ["hr-regia-sedi", companyId],
    enabled: !!companyId,
    staleTime: 5 * 60 * 1000,
    queryFn: async () => {
      const { data, error } = await supabase.from("hr_sedi").select("id, attiva").eq("company_id", companyId!);
      if (error) throw error;
      return data ?? [];
    },
  });
  const registroQ = useQuery<Registro[]>({
    queryKey: ["hr-regia-activity", companyId],
    enabled: !!companyId && registroAperto,
    staleTime: 30 * 1000,
    queryFn: async () => {
      const { data, error } = await supabase.from("company_activity_log")
        .select("id, created_at, event_type, action, description, actor_name, target_label")
        .eq("company_id", companyId!)
        .or("target_table.eq.hr_richieste,target_table.eq.hr_giornate,target_table.eq.hr_profili,event_type.ilike.hr.%")
        .order("created_at", { ascending: false }).limit(10);
      if (error) throw error;
      return (data ?? []) as Registro[];
    },
  });

  const profili = profiliQ.data, richieste = richiesteQ.data, documenti = documentiQ.data;
  const fermi = rapportiniQ.data;
  const preavviso = regola.regole.contratti_giorni_preavviso;
  const daOrario = !!regola.regole.presenze_da_orario_dal;
  const attivi = useMemo(() => (profili ?? []).filter((p) => p.attivo), [profili]);

  const { presenti, assenti } = useMemo(() => {
    const ids = new Set(attivi.map((p) => p.id));
    const p = new Set((liveQ.data ?? []).filter((x) => x.last_tipo).map((x) => x.id));
    const a = new Set<string>();
    for (const g of giornateQ.data ?? []) if (ids.has(g.profilo_id)) (PRESENTE.has(g.stato) ? p : ASSENTE.has(g.stato) ? a : new Set<string>()).add(g.profilo_id);
    for (const id of p) a.delete(id);
    return { presenti: p.size, assenti: a.size };
  }, [attivi, liveQ.data, giornateQ.data]);

  const [daFare, daCompletare] = useMemo(() => {
    const cosa = (chiave: string, titolo: string, nomi: string[], icona: LucideIcon, tab: string, parametri?: Record<string, string>): Cosa =>
      ({ chiave, titolo, nomi: [...new Set(nomi)].filter((n) => n !== "—"), quante: nomi.length, icona, tab, parametri });
    const persone = (chiave: string, titolo: string, icona: LucideIcon, elenco: { nome?: string | null; cognome?: string | null }[]) =>
      // Una riga per persona, anche se due hanno lo stesso nome: il conto deve tornare.
      ({ chiave, titolo, nomi: elenco.map(nomeDi), quante: elenco.length, icona, tab: "profili", parametri: { filtro: chiave } });
    const docs = (documenti ?? []).filter((d) => d.attivo !== false);
    const conSedi = (sediQ.data ?? []).some((s) => s.attiva !== false);
    const ultimo = fermi?.daApprovare.at(-1)?.data_lavoro;
    const pieni = (elenco: Cosa[]) => elenco.filter((x) => x.quante > 0);
    return [pieni([
      { ...persone("mancano", t("Attesi, non hanno ancora timbrato"), UserRoundX, attesiQ.persone.filter((p) => p.gruppo === "manca")), tab: "timbrature", parametri: undefined },
      cosa("richieste", t("Richieste da decidere"), (richieste ?? []).map((r) => nomeDi(r.profilo ?? {})), CalendarCheck, "richieste"),
      // Finché non sono approvati, quelle ore non entrano in Presenze né nel file per il consulente.
      { ...cosa("rapportini", t("Rapportini da approvare: ore non ancora in Presenze"), fermi?.nomi ?? [], ClipboardCheck, "presenze"), quante: fermi?.daApprovare.length ?? 0,
        // Solo il periodo che serve: «tutti» rilegge anni di rapportini.
        percorso: `/azienda/ordini?tab=rapportini&rap_periodo=personalizzato&rap_da=${fermi?.daApprovare[0]?.data_lavoro ?? oggi}&rap_a=${ultimo && ultimo > oggi ? ultimo : oggi}&rap_stato=inviato` },
      { ...cosa("rapportiniVuoti", t("Rapportini senza le ore delle persone"), (fermi?.senzaOre ?? []).map((r) => formatDateShort(r.data_lavoro)), ClipboardX, "presenze"), quante: fermi?.senzaOre.length ?? 0,
        percorso: `/azienda/ordini?tab=rapportini&rap_periodo=mese&rap_mese=${(fermi?.senzaOre[0]?.data_lavoro ?? oggi).slice(0, 7)}&rap_id=${encodeURIComponent(fermi?.senzaOre[0]?.id ?? "")}` },
      cosa("uscite", t("Uscite non timbrate"), usciteQ.uscite.map((u) => u.nome), AlarmClock, "timbrature", { filtro: "uscite" }),
      ...(daChiudereQ.data ? [{ chiave: "mese", titolo: t("Mese da chiudere"), quante: 1, icona: CalendarCheck, tab: "presenze", parametri: { chiudi_mese: meseScorso },
        nomi: [new Date(`${meseScorso}-15T12:00:00`).toLocaleDateString(intlCampo(), { month: "long", year: "numeric" })] }] : []),
      cosa("scaduti", t("Documenti scaduti"), docs.filter((d) => d.stato === "scaduto").map((d) => d.persona), FileWarning, "documenti", { filtro: "scaduto" }),
      persone("contratti", t("Contratti in scadenza"), CalendarClock, attivi.filter((p) => contrattoInScadenza(p, oggi, preavviso)).sort((a, b) => a.data_cessazione!.localeCompare(b.data_cessazione!))),
      cosa("in_scadenza", t("Documenti in scadenza"), docs.filter((d) => d.stato === "in_scadenza").map((d) => d.persona), FileClock, "documenti", { filtro: "in_scadenza" }),
      persone("saldi", t("Ferie, permessi o ROL sotto zero"), Scale, attivi.filter(saldoSottoZero)),
    ]), pieni([
      persone("contrattiSenzaFine", t("Contratti a termine senza la data di fine"), CalendarClock, attivi.filter(contrattoSenzaFine)),
      persone("senzaAssunzione", t("Senza data di assunzione"), ClipboardList, attivi.filter(mancaDataAssunzione)),
      persone("senzaOrario", daOrario ? t("Senza orario di lavoro: non risultano presenti") : t("Senza orario di lavoro"), Clock, attivi.filter(senzaOrario)),
      persone("incomplete", t("Schede incomplete"), ClipboardList, attivi.filter((p) => datiMancanti(p, richiesti).length > 0)),
      ...(conSedi ? [persone("senzaSede", t("Senza sede"), Building2, attivi.filter((p) => !p.sede_id))] : []),
      cosa("organigramma", t("Responsabile da rivedere"), orgLinksToReview(attivi, buildOrgTree(attivi)).map(nomeDi), Network, "organigramma", { filtro: "responsabili" }),
    ])];
  }, [t, richieste, attesiQ.persone, daChiudereQ.data, meseScorso, usciteQ.uscite, documenti, attivi, oggi, preavviso, richiesti, daOrario, sediQ.data, fermi]);

  const letture = [profiliQ, richiesteQ, liveQ, documentiQ, usciteQ, giornateQ, sediQ, attesiQ, daChiudereQ, rapportiniQ];
  const errore = letture.some((q) => q.isError);
  const carica = !companyId || letture.some((q) => q.isLoading);
  const num = (n: number, q: { isLoading: boolean; isError: boolean }[]) => !companyId || q.some((x) => x.isLoading || x.isError) ? "—" : n;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-3 gap-2 rounded-2xl bg-eic-navy-deep p-3 sm:gap-3">
        <NavyStatCard label={t("Persone attive")} value={num(attivi.length, [profiliQ])} icon={Users} onClick={() => onNavigate?.("profili")} />
        <NavyStatCard label={t("Presenti oggi")} value={num(presenti, [profiliQ, liveQ, giornateQ])} icon={UserRoundCheck} tone="text-emerald-300"
          onClick={() => onNavigate?.("presenze", { vista_presenze: "hr", periodo_presenze: "giorno", presenze_giorno: oggi, mese: oggi.slice(0, 7) })} />
        <NavyStatCard label={t("Assenti oggi")} value={num(assenti, [profiliQ, liveQ, giornateQ])} icon={UserRoundX}
          onClick={() => onNavigate?.("presenze", { vista_presenze: "hr", periodo_presenze: "giorno", presenze_giorno: oggi, mese: oggi.slice(0, 7) })} />
      </div>

      {errore && <HrQueryError label={t("Elenco incompleto")} onRetry={() => Promise.all(letture.filter((q) => q.isError).map((q) => q.refetch()))} />}
      {carica ? <div className="space-y-2" role="status" aria-label={t("Caricamento...")}>{[1, 2, 3].map((i) => <Skeleton key={i} className="h-14 w-full rounded-lg" />)}</div> : <>
        {!errore && daFare.length === 0 && (
          <p className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm font-medium text-emerald-900">
            <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />{t("Niente da fare oggi.")}
          </p>
        )}
        <Elenco titolo={t("Da fare")} cose={daFare} vai={onNavigate} naviga={naviga} popup={approva ? { rapportini: () => setRapportiniAperti(true) } : undefined} />
        <Elenco titolo={t("Dati da completare")} cose={daCompletare} vai={onNavigate} />
      </>}

      {regola.disponibile && scrive && (
        <section className="space-y-2">
          <h2 className="text-sm font-semibold">{t("Regole dell'azienda")}</h2>
          <div className="divide-y rounded-lg border bg-card">
            <div className="flex flex-wrap items-center gap-3 px-3 py-2.5">
              <div className="min-w-0 flex-1 basis-52">
                <p className="text-sm font-medium">{t("Presenze di chi non timbra")}</p>
                <p className="text-xs text-muted-foreground">{daOrario ? t("Segnate da sole secondo l'orario, dal {data}.", { data: formatDateShort(regola.regole.presenze_da_orario_dal!) }) : t("Spente: contano solo timbrature, rapportini e registrazioni a mano.")}</p>
              </div>
              <Button size="sm" variant="outline" disabled={!profili} onClick={() => setPresenzeAperte(true)}>{daOrario ? t("Modifica") : t("Accendi")}</Button>
            </div>
            <div className="flex flex-wrap items-center gap-3 px-3 py-2.5">
              <div className="min-w-0 flex-1 basis-52">
                <p className="text-sm font-medium">{t("Avviso prima della fine di un contratto")}</p>
                <p className="text-xs text-muted-foreground">{t("Arriva agli amministratori, e di nuovo a 7 giorni dalla fine.")}</p>
              </div>
              <UniformSelect aria-label={t("Avviso prima della fine di un contratto")} value={String(preavviso)} disabled={regola.salva.isPending}
                onChange={(e) => regola.salva.mutate({ contratti_giorni_preavviso: Number(e.target.value) })}>
                {[...new Set([...PREAVVISI, preavviso])].sort((a, b) => a - b).map((n) => <option key={n} value={n}>{t("{n} giorni", { n })}</option>)}
              </UniformSelect>
            </div>
          </div>
        </section>
      )}

      <details className="rounded-lg border bg-card" onToggle={(e) => setRegistroAperto(e.currentTarget.open)}>
        <summary className="flex min-h-11 cursor-pointer items-center gap-2 px-3 text-sm font-medium"><History className="h-4 w-4" aria-hidden="true" />{t("Ultime modifiche")}</summary>
        <div className="border-t px-3 py-2">
          {registroQ.isError ? <HrQueryError label={t("Registro HR non disponibile")} onRetry={registroQ.refetch} /> : !registroQ.data ? <Skeleton className="h-12 w-full" />
            : registroQ.data.length === 0 ? <p className="text-sm text-muted-foreground">{t("Nessuna modifica registrata.")}</p>
            : <ul className="divide-y">{registroQ.data.map((r) => (
              <li key={r.id} className="py-2">
                <p className="text-sm">{r.description || t("Modifica al personale")}{r.target_label ? ` · ${r.target_label}` : ""}</p>
                <p className="text-xs text-muted-foreground">{r.actor_name || t("Sistema")} · {formatDistanceToNow(new Date(r.created_at), { addSuffix: true, locale: dateFnsCampo() })}</p>
              </li>
            ))}</ul>}
        </div>
      </details>
      {rapportiniAperti && <Suspense fallback={null}><RapportiniPerSettimana onClose={() => setRapportiniAperti(false)} /></Suspense>}
      {presenzeAperte && profili && <Suspense fallback={null}><PresenzeAutomaticheDialog regola={regola} profili={profili} onClose={() => setPresenzeAperte(false)} /></Suspense>}
    </div>
  );
}

function Elenco({ titolo, cose, vai, naviga, popup }: { titolo: string; cose: Cosa[]; vai?: Vai; naviga?: (percorso: string) => void; /** Le righe che aprono un pop-up invece di una pagina. */ popup?: Record<string, () => void> }) {
  const t = useT();
  if (!cose.length) return null;
  return (
    <section className="space-y-2">
      <h2 className="text-sm font-semibold">{titolo}</h2>
      <ul className="divide-y rounded-lg border bg-card">
        {cose.map(({ chiave, titolo: nome, nomi, quante, icona: Icona, tab, parametri, percorso }) => {
          const primi = nomi.filter(Boolean).slice(0, 3), altri = nomi.filter(Boolean).length - primi.length;
          return (
            <li key={chiave} className="flex items-center gap-3 px-3 py-2.5">
              <Icona className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              <span className="w-8 shrink-0 text-right text-lg font-semibold tabular-nums">{quante}</span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium">{nome}</p>
                {primi.length > 0 && <p className="truncate text-xs text-muted-foreground">{primi.join(", ")}{altri > 0 ? ` ${t("e altri {n}", { n: altri })}` : ""}</p>}
              </div>
              <Button variant="outline" size="sm" aria-label={`${t("Apri")}: ${nome}`} onClick={() => popup?.[chiave] ? popup[chiave]() : percorso ? naviga?.(percorso) : vai?.(tab, parametri)}>{t("Apri")}</Button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
