/**
 * «Oggi»: chi c'è, chi manca e perché, e accanto che cosa c'è da fare. Ogni riga dice quante e chi, e il pulsante porta proprio a quelle.
 * Fino al 22/12/2026 c'erano un voto «51/100» ed etichette alta/media che non dicevano da dove cominciare.
 */
import { lazy, Suspense, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { AlarmClock, Banknote, Building2, CalendarClock, CalendarCheck, CheckCircle2, ClipboardCheck, ClipboardList, ClipboardX, Clock, FileWarning, FileClock, History, Network, Scale, type LucideIcon } from "lucide-react";
import { formatDistanceToNow } from "date-fns";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { UniformSelect } from "@/components/ui/uniform-select";
import { HrQueryError } from "@/components/hr/HrQueryError";
import { RapportiniPerSettimana } from "@/components/orders/ApprovaPerSettimana";
import { useAttesiOggi } from "@/hooks/useAttesiOggi";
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
import { useUsciteDimenticate } from "@/hooks/useUsciteDimenticate";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import { formatDateShort } from "@/lib/formatters";
import { datiMancanti } from "@/lib/personale/datiMancanti";
import { mancaDataAssunzione } from "@/lib/personale/hrAnagraficheControllo";
import { useHrSiteReferences } from "@/hooks/useHrSiteReferences";
import { useHrSiteAuthorization } from "@/hooks/useHrSedi";
import { buildOrgTree, orgLinksToReview } from "@/lib/personale/organizzazione";
import { contrattoInScadenza, contrattoSenzaFine, saldoSottoZero, senzaOrario } from "@/lib/personale/regolePersonale";
import { readAllPages } from "@/lib/personale/readAllPages";
import type { PersonaOggi } from "@/lib/personale/attesiOggi";
import { spostaMese } from "@/lib/personale/presenze";
import { PannelloPresenze } from "./PannelloPresenze";
import { useT, dateFnsCampo, intlCampo } from "@/lib/campo/lingua/LinguaCampo";

const PresenzeAutomaticheDialog = lazy(() => import("@/components/personale/PresenzeAutomaticheDialog").then((m) => ({ default: m.PresenzeAutomaticheDialog })));

const RegistraPiuPersoneDialog = lazy(() => import("@/components/personale/RegistraPiuPersoneDialog").then((m) => ({ default: m.RegistraPiuPersoneDialog })));
const RegistraPresenzaDialog = lazy(() => import("@/components/personale/RegistraPresenzaDialog").then((m) => ({ default: m.RegistraPresenzaDialog })));

type Vai = (tab: string, parametri?: Record<string, string>) => void;
type Registro = Pick<Tables<"company_activity_log">, "id" | "created_at" | "event_type" | "action" | "description" | "actor_name" | "target_label">;
interface Cosa { chiave: string; titolo: string; nomi: string[]; quante: number; icona: LucideIcon; tab: string; parametri?: Record<string, string>; /** Che cosa si fa: la scritta del pulsante. */ verbo?: string; /** Pagina fuori dal personale. */ percorso?: string; }
const NESSUNO: { id: string; anno: number; mese: number }[] = [];
const PREAVVISI = [15, 30, 45, 60, 90, 120];
const nomeDi = (p: { nome?: string | null; cognome?: string | null }) => [p.nome, p.cognome].filter(Boolean).join(" ") || "—";

export function TabRegiaHr({ onNavigate }: { onNavigate?: Vai }) {
  const t = useT();
  const companyId = useEffectiveCompanyId();
  const oggi = oggiRoma();
  const permessi = usePermissions();
  const scrive = !permessi.isLoading && !!permessi.canEditPersone && !permessi.solaLettura;
  const profiliQ = useAllHrProfili();
  const richiesteQ = useRichieste({ stato: "in_attesa" });
  const documentiQ = useHrScadenzeAzienda();
  const usciteQ = useUsciteDimenticate();
  const { richiesti } = useDatiRichiesti(companyId);
  const regola = useRegolePersonale(companyId);
  const [presenzeAperte, setPresenzeAperte] = useState(false);
  const { canApprove: approva } = usePuoApprovareRapportini();
  const [rapportiniAperti, setRapportiniAperti] = useState(false);
  const [daRegistrare, setDaRegistrare] = useState<string | null>(null);
  const [insieme, setInsieme] = useState<PersonaOggi[] | null>(null);
  const [registroAperto, setRegistroAperto] = useState(false);

  const naviga = useNavigate();
  const rapportiniQ = useRapportiniSenzaPresenza(!permessi.isLoading && !!permessi.canViewOrders);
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
  // Emessi e non ancora pagati: li vede solo chi vede già i cedolini.
  const stipendiQ = useQuery({
    queryKey: ["cedolini", companyId, "da-pagare"],
    enabled: !!companyId && !permessi.isLoading && (!!permessi.isAdmin || !!permessi.canViewBilling),
    staleTime: 60 * 1000,
    queryFn: ({ signal }) => readAllPages<{ id: string; anno: number; mese: number }>((da, a) => supabase.from("cedolini").select("id, anno, mese")
      .eq("company_id", companyId!).eq("stato", "emesso").order("anno").order("mese").order("id").range(da, a).abortSignal(signal)),
  });
  const stipendi = stipendiQ.data ?? NESSUNO;
  const siteAccess = useHrSiteAuthorization();
  const sediQ = useHrSiteReferences("hr", {companyId, enabled: siteAccess.view, revision: siteAccess.revision});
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

  const [daFare, daCompletare] = useMemo(() => {
    const cosa = (chiave: string, titolo: string, nomi: string[], icona: LucideIcon, tab: string, parametri?: Record<string, string>): Cosa =>
      ({ chiave, titolo, nomi: [...new Set(nomi)].filter((n) => n !== "—"), quante: nomi.length, icona, tab, parametri });
    const persone = (chiave: string, titolo: string, icona: LucideIcon, elenco: { nome?: string | null; cognome?: string | null }[]) =>
      // Una riga per persona, anche se due hanno lo stesso nome: il conto deve tornare.
      ({ chiave, titolo, nomi: elenco.map(nomeDi), quante: elenco.length, icona, tab: "profili", parametri: { filtro: chiave } });
    const docs = (documenti ?? []).filter((d) => d.attivo !== false);
    const conSedi = siteAccess.view && (sediQ.data ?? []).some((s) => s.attiva !== false);
    const ultimo = fermi?.daApprovare.at(-1)?.data_lavoro;
    const pieni = (elenco: Cosa[]) => elenco.filter((x) => x.quante > 0);
    return [pieni([
      { ...cosa("richieste", t("Ferie e permessi da decidere"), (richieste ?? []).map((r) => nomeDi(r.profilo ?? {})), CalendarCheck, "richieste"), verbo: "Decidi" },
      // Finché non sono approvati, quelle ore non entrano in Presenze né nel file per il consulente.
      { ...cosa("rapportini", t("Rapportini da approvare: ore non ancora in Presenze"), fermi?.nomi ?? [], ClipboardCheck, "presenze"), verbo: "Approva", quante: fermi?.daApprovare.length ?? 0,
        // Solo il periodo che serve: «tutti» rilegge anni di rapportini.
        percorso: `/azienda/ordini?tab=rapportini&rap_periodo=personalizzato&rap_da=${fermi?.daApprovare[0]?.data_lavoro ?? oggi}&rap_a=${ultimo && ultimo > oggi ? ultimo : oggi}&rap_stato=inviato` },
      { ...cosa("rapportiniVuoti", t("Rapportini senza le ore delle persone"), (fermi?.senzaOre ?? []).map((r) => formatDateShort(r.data_lavoro)), ClipboardX, "presenze"), verbo: "Completa", quante: fermi?.senzaOre.length ?? 0,
        percorso: `/azienda/ordini?tab=rapportini&rap_periodo=mese&rap_mese=${(fermi?.senzaOre[0]?.data_lavoro ?? oggi).slice(0, 7)}&rap_id=${encodeURIComponent(fermi?.senzaOre[0]?.id ?? "")}` },
      { ...cosa("uscite", t("Uscite non timbrate"), usciteQ.uscite.map((u) => u.nome), AlarmClock, "timbrature", { filtro: "uscite" }), verbo: "Completa" },
      ...(daChiudereQ.data ? [{ chiave: "mese", titolo: t("Mese da chiudere"), verbo: "Chiudi", quante: 1, icona: CalendarCheck, tab: "presenze", parametri: { chiudi_mese: meseScorso },
        nomi: [new Date(`${meseScorso}-15T12:00:00`).toLocaleDateString(intlCampo(), { month: "long", year: "numeric" })] }] : []),
      ...(stipendi.length ? [{ chiave: "stipendi", titolo: t("Stipendi da pagare"), verbo: "Paga", quante: stipendi.length, icona: Banknote, tab: "cedolini",
        parametri: { anno: String(stipendi[0].anno), mese: String(stipendi[0].mese) },
        nomi: [...new Set(stipendi.map((c) => new Date(c.anno, c.mese - 1, 15).toLocaleDateString(intlCampo(), { month: "long", year: "numeric" })))] }] : []),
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
  }, [t, richieste, daChiudereQ.data, meseScorso, usciteQ.uscite, documenti, stipendi, attivi, oggi, preavviso, richiesti, daOrario, siteAccess.view, sediQ.data, fermi]);

  const letture = [profiliQ, richiesteQ, documentiQ, usciteQ, sediQ, attesiQ, daChiudereQ, rapportiniQ, stipendiQ];
  const errore = letture.some((q) => q.isError);
  const carica = !companyId || letture.some((q) => q !== attesiQ && q.isLoading);

  const cose = (
    <div className="space-y-3">
      {carica ? <div className="space-y-2" role="status" aria-label={t("Caricamento...")}>{[1, 2, 3].map((i) => <Skeleton key={i} className="h-12 w-full rounded-lg" />)}</div> : <>
        {!errore && daFare.length === 0 && (
          <p className="flex items-center gap-2 rounded-xl border bg-card px-3 py-3 text-sm font-medium">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />{t("Niente da fare oggi.")}
          </p>
        )}
        <Elenco titolo={t("Da fare")} cose={daFare} vai={onNavigate} naviga={naviga} popup={approva ? { rapportini: () => setRapportiniAperti(true) } : undefined} />
        <Elenco titolo={t("Dati da completare")} cose={daCompletare} vai={onNavigate} />
      </>}
    </div>
  );

  return (
    <div className="space-y-3">
      {letture.some((q) => q !== attesiQ && q.isError) && <HrQueryError label={t("Elenco incompleto")} onRetry={() => Promise.all(letture.filter((q) => q.isError).map((q) => q.refetch()))} />}
      {attesiQ.isError ? <><HrQueryError label={t("Presenze di oggi non disponibili")} onRetry={attesiQ.refetch} />{cose}</>
        : attesiQ.isLoading ? <><div role="status" aria-label={t("Aggiornamento presenze…")} className="space-y-3"><Skeleton className="h-[46px] w-full rounded-xl" /><Skeleton className="h-40 w-full rounded-xl" /></div>{cose}</>
        : <PannelloPresenze persone={attesiQ.persone} onApri={(id) => onNavigate?.("profili", { hr_profilo: id })}
            onRegistra={scrive ? setDaRegistrare : undefined} onRegistraPiu={scrive ? setInsieme : undefined} accanto={cose} />}

      {regola.disponibile && scrive && (
        <section className="overflow-hidden rounded-xl border bg-card">
          <h2 className="flex min-h-10 items-center border-b bg-muted/40 px-3 text-xs font-semibold">{t("Regole dell'azienda")}</h2>
          <div className="grid divide-y lg:grid-cols-2 lg:divide-x lg:divide-y-0">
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

      <details className="rounded-xl border bg-card" onToggle={(e) => setRegistroAperto(e.currentTarget.open)}>
        <summary className="flex min-h-11 cursor-pointer items-center gap-2 px-3 text-sm font-medium"><History className="h-4 w-4" aria-hidden="true" />{t("Ultime modifiche")}</summary>
        {registroAperto && (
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
        )}
      </details>
      {daRegistrare && <Suspense fallback={null}>
        <RegistraPresenzaDialog personaIniziale={daRegistrare} modoIniziale="assenza" dataIniziale={oggi} oggi={oggi} onClose={() => setDaRegistrare(null)} onSaved={() => setDaRegistrare(null)} />
      </Suspense>}
      {insieme && <Suspense fallback={null}><RegistraPiuPersoneDialog persone={insieme} giorno={oggi} onClose={() => setInsieme(null)} /></Suspense>}
      {rapportiniAperti && <Suspense fallback={null}><RapportiniPerSettimana onClose={() => setRapportiniAperti(false)} /></Suspense>}
      {presenzeAperte && profili && <Suspense fallback={null}><PresenzeAutomaticheDialog regola={regola} profili={profili} onClose={() => setPresenzeAperte(false)} /></Suspense>}
    </div>
  );
}

function Elenco({ titolo, cose, vai, naviga, popup }: { titolo: string; cose: Cosa[]; vai?: Vai; naviga?: (percorso: string) => void; /** Le righe che aprono un pop-up invece di una pagina. */ popup?: Record<string, () => void> }) {
  const t = useT();
  if (!cose.length) return null;
  return (
    <section aria-label={titolo} className="overflow-hidden rounded-xl border bg-card">
      <h2 className="flex min-h-10 items-center border-b bg-muted/40 px-3 text-xs font-semibold">{titolo}</h2>
      <ul className="divide-y">
        {cose.map(({ chiave, titolo: nome, nomi, quante, icona: Icona, tab, parametri, percorso, verbo }) => {
          const primi = nomi.filter(Boolean).slice(0, 3), altri = nomi.filter(Boolean).length - primi.length;
          const fai = t(chiave === "rapportini" && !popup?.rapportini ? "Apri" : verbo ?? "Apri");
          return (
            <li key={chiave} className="flex min-h-12 items-center gap-3 px-3 py-1.5">
              <Icona className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium">{nome}</p>
                {primi.length > 0 && <p className="truncate text-xs text-muted-foreground">{primi.join(", ")}{altri > 0 ? ` ${t("e altri {n}", { n: altri })}` : ""}</p>}
              </div>
              <span className="shrink-0 text-right text-base font-semibold tabular-nums">{quante}</span>
              <Button variant="outline" size="sm" className="h-8 min-w-20 shrink-0 text-xs max-sm:h-11" aria-label={`${fai}: ${nome}`} onClick={() => popup?.[chiave] ? popup[chiave]() : percorso ? naviga?.(percorso) : vai?.(tab, parametri)}>{fai}</Button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
