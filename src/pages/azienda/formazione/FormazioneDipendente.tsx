import { PassoGuida } from "@/components/guide/Guide";
import GuideContenuto from "@/components/guide/GuideContenuto";
import ManualeCorso from "@/components/guide/ManualeCorso";
import { SchedaCorso } from "@/components/guide/SchedaCorso";
import SchedaManuale from "@/components/guide/SchedaManuale";
/**
 * «La mia formazione»: i corsi da seguire, per chiunque in azienda (anche chi li crea).
 *
 * È l'unico posto dove si seguono i corsi: mostra quelli pubblicati e l'avanzamento
 * vero della persona (portal_course_enrollments). Si creano in «Crea corsi».
 *
 * Nessuna migration: usa solo tabelle/funzioni esistenti in portalLearningApi.
 * - listPortalCourses(companyId)            → catalogo (filtro: pubblicato)
 * - listPortalCourseEnrollments(co, userId) → mie iscrizioni (progresso reale)
 * - savePortalCourseEnrollment(...)         → salva % + stato
 * - logPortalCourseActivity(...)            → traccia eventi
 * - createPortalMaterialSignedUrl(path)     → apre materiali su storage
 */
import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { parseISO } from "date-fns";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Circle,
  Download,
  ExternalLink,
  Eye,
  FileQuestion,
  FileText,
  GraduationCap,
  Image as ImageIcon,
  Link2,
  Loader2,
  PlayCircle,
  Search,
  CalendarClock,
  AlertTriangle,
  RefreshCw,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { oggiLocale } from "@/hooks/useStatisticheIscrizioniCorsi";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useAuth } from "@/contexts/AuthContext";
import { cn } from "@/lib/utils";
import { RICERCA_BARRA, TestataScheda } from "@/components/orders/TestataScheda";
import { useIsMobile } from "@/hooks/use-mobile";
import {
  avanzamentoCorso,
  chiaveModuliSpuntati,
  leggiModuliSpuntati,
  moduliDaMostrare,
  salvaModuliSpuntati,
} from "@/lib/formazione/avanzamentoCorsi";
import {
  createPortalMaterialSignedUrl,
  listPortalCourseEnrollments,
  listPortalCourses,
  logPortalCourseActivity,
  savePortalCourseEnrollment,
  type PortalArea,
  type PortalAssetType,
  type PortalLearningAsset,
  type PortalLearningCourse,
  type PortalLearningEnrollment,
} from "@/lib/portalLearningApi";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";
import { useSpunteAccount } from "@/hooks/useSpunteAccount";
import { salvaSpunteAccount } from "@/lib/formazione/spunteAccount";
import { VisoreContenuto } from "@/components/formazione/VisoreContenuto";
import { usePermissions } from "@/hooks/usePermissions";
import { supabase } from "@/integrations/supabase/client";
import { TIPI_CONTENUTO, contenutiGenerali, corsoVisibile, gruppoPersona, haFile, siApre, tipoVero } from "@/lib/formazione/corsi";

// ─── Helpers locali ──────────────────────────────────────────────────────────

const AREA_META: Record<PortalArea, { label: string; className: string }> = {
  sicurezza: { label: "Sicurezza", className: "border-red-200 bg-red-50 text-red-700" },
  procedure: { label: "Procedure", className: "border-orange-200 dark:border-orange-500/30 bg-orange-50 dark:bg-orange-500/10 text-orange-800 dark:text-orange-300" },
  commerciale: { label: "Commerciale", className: "border-sky-200 bg-sky-50 text-sky-700" },
  onboarding: { label: "Nuovi assunti", className: "border-blue-200 bg-blue-50 text-blue-700" },
  tecnica: { label: "Tecnica", className: "border-emerald-200 bg-emerald-50 text-emerald-700" },
};

/** In edilizia i corsi di sicurezza/procedure sono di fatto obbligatori
 *  (stessa regola della pagina utente del Superadmin). */
function isMandatoryArea(area: PortalArea): boolean {
  return area === "sicurezza" || area === "procedure";
}

function AssetTypeIcon({ type, className }: { type: PortalAssetType; className?: string }) {
  switch (type) {
    case "video":
      return <PlayCircle className={className} />;
    case "quiz":
      return <FileQuestion className={className} />;
    case "link":
      return <Link2 className={className} />;
    case "immagine":
      return <ImageIcon className={className} />;
    case "pdf":
    case "documento":
    case "procedura":
    case "testo":
    default:
      return <FileText className={className} />;
  }
}

// Moduli spuntati e avanzamento: regola e chiave del browser stanno in
// lib/formazione/avanzamentoCorsi.
const lsKey = chiaveModuliSpuntati;

/** Materiali "visti" del corso (per auto-completamento modulo). */
function loadViewed(companyId: string | null, userId: string | null, courseId: string): string[] {
  if (!companyId || !userId || typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(`${lsKey(companyId, userId, courseId)}:viewed`);
    const parsed = raw ? (JSON.parse(raw) as unknown) : null;
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

function saveViewed(companyId: string | null, userId: string | null, courseId: string, ids: string[]) {
  if (!companyId || !userId || typeof window === "undefined") return;
  try {
    window.localStorage.setItem(`${lsKey(companyId, userId, courseId)}:viewed`, JSON.stringify(ids));
  } catch {
    /* ignora */
  }
}

function ctaLabel(progress: number): string {
  if (progress >= 100) return "Rivedi";
  if (progress > 0) return "Riprendi";
  return "Inizia";
}

// ─── Pagina ──────────────────────────────────────────────────────────────────

export default function FormazioneDipendente() {
  const t = useT();
  const telefono = useIsMobile();
  const [parametri, setParametri] = useSearchParams();
  const vista = parametri.get("vista") === "guide" ? "guide" : parametri.get("vista") === "manuale" ? "manuale" : "corsi";
  const { effectiveCompany, user } = useAuth();
  const companyId = effectiveCompany?.id ?? null;
  const userId = user?.id ?? null;
  const qc = useQueryClient();

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [search, setSearch] = useState("");

  const coursesQuery = useQuery({
    queryKey: ["formazione-courses", companyId],
    queryFn: () => listPortalCourses(companyId as string),
    enabled: !!companyId,
    staleTime: 60_000,
  });

  const enrollmentsQuery = useQuery({
    queryKey: ["formazione-enrollments", companyId, userId],
    queryFn: () => listPortalCourseEnrollments(companyId as string, userId as string),
    enabled: !!companyId && !!userId,
    staleTime: 30_000,
  });

  const enrollmentByCourse = useMemo(() => {
    const map = new Map<string, PortalLearningEnrollment>();
    for (const e of enrollmentsQuery.data ?? []) map.set(e.courseId, e);
    return map;
  }, [enrollmentsQuery.data]);

  // «Per chi» di un corso (operai, ufficio…) prima si sceglieva ma non cambiava niente: ognuno vedeva tutto. La propria
  // mansione ognuno la può leggere; se manca, o se la lettura fallisce, non si nasconde nulla.
  const { canManagePortal, canCreateCourses, canViewPersone } = usePermissions();
  const gestisce = canManagePortal || canCreateCourses;
  const gruppoQuery = useQuery({
    queryKey: ["formazione-gruppo", companyId, userId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("hr_profili")
        .select("mansione, reparto")
        .eq("company_id", companyId as string)
        .eq("user_id", userId as string)
        .limit(1)
        .maybeSingle();
      if (error) throw error;
      return data ? gruppoPersona(data) : null;
    },
    enabled: !!companyId && !!userId && !gestisce,
    staleTime: 5 * 60_000,
  });
  const gruppo = gruppoQuery.data ?? null;

  const published = useMemo(
    () => (coursesQuery.data ?? []).filter((c) =>
      c.status === "pubblicato" && corsoVisibile(c, { gruppo, iscritto: enrollmentByCourse.has(c.id), gestisce })),
    [coursesQuery.data, enrollmentByCourse, gruppo, gestisce],
  );

  const versioneSpunte = useSpunteAccount(companyId, userId);

  // Regola comune (lib/formazione/avanzamentoCorsi): il massimo tra
  // i moduli spuntati su questo dispositivo e l'avanzamento salvato. `selectedId`
  // tra le dipendenze: tornando dal corso i moduli spuntati sono cambiati.
  const avanzamentoPerCorso = useMemo(() => {
    const map = new Map<string, number>();
    for (const c of published) {
      const salvato = enrollmentByCourse.get(c.id)?.progressPercent ?? 0;
      const idModuli = c.modules.map((m) => m.id);
      const mostrati = moduliDaMostrare(leggiModuliSpuntati(companyId, userId, c.id), salvato, idModuli);
      map.set(c.id, avanzamentoCorso(idModuli.length, mostrati.length, salvato));
    }
    return map;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- selectedId: rilettura dopo il player
  }, [published, enrollmentByCourse, companyId, userId, selectedId, versioneSpunte]);
  const avanzamentoDi = (courseId: string) => avanzamentoPerCorso.get(courseId) ?? 0;

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return published;
    return published.filter(
      (c) =>
        c.title.toLowerCase().includes(q) ||
        c.description.toLowerCase().includes(q) ||
        AREA_META[c.area]?.label.toLowerCase().includes(q),
    );
  }, [published, search]);

  const selected = selectedId ? published.find((c) => c.id === selectedId) ?? null : null;

  const onProgressSaved = () => {
    void qc.invalidateQueries({ queryKey: ["formazione-enrollments", companyId, userId] });
  };

  if (selected) {
    return (
      <div className="mx-auto w-full max-w-5xl">
        <CoursePlayer
          key={selected.id}
          course={selected}
          companyId={companyId}
          userId={userId}
          enrollment={enrollmentByCourse.get(selected.id)}
          onBack={() => setSelectedId(null)}
          onSaved={onProgressSaved}
        />
      </div>
    );
  }

  const loading = coursesQuery.isLoading || (!!userId && enrollmentsQuery.isLoading) || gruppoQuery.isLoading;

  const problema = coursesQuery.isError || enrollmentsQuery.isError
    ? "Premi Riprova. Se il caricamento fallisce ancora, segnala l’errore al responsabile."
    : !published.length ? "Non ci sono corsi visibili. Chiedi al responsabile di verificare pubblicazione e destinatari."
    : !filtered.length ? "Cancella il testo in Cerca corso o procedura per rivedere tutti i corsi." : null;

  // "Assegnati a te": corsi che un admin ti ha assegnato (enrollment.assignedBy)
  // e non ancora completati → priorità massima, ordinati per scadenza.
  const assignedTodo = filtered
    .filter((c) => {
      const e = enrollmentByCourse.get(c.id);
      return !!e?.assignedBy && avanzamentoDi(c.id) < 100;
    })
    .sort((a, b) => {
      const ad = enrollmentByCourse.get(a.id)?.dueAt ?? null;
      const bd = enrollmentByCourse.get(b.id)?.dueAt ?? null;
      if (ad && bd) return ad.localeCompare(bd);
      if (ad) return -1;
      if (bd) return 1;
      return a.title.localeCompare(b.title);
    });
  const assignedIds = new Set(assignedTodo.map((c) => c.id));

  // Obbligatori incompleti (esclusi quelli già in "Assegnati a te"); il resto ordinato.
  const mandatoryTodo = filtered.filter(
    (c) =>
      !assignedIds.has(c.id) &&
      isMandatoryArea(c.area) &&
      avanzamentoDi(c.id) < 100,
  );
  const mandatoryTodoIds = new Set(mandatoryTodo.map((c) => c.id));
  const rest = filtered
    .filter((c) => !assignedIds.has(c.id) && !mandatoryTodoIds.has(c.id))
    .sort((a, b) => {
      const aDone = avanzamentoDi(a.id) >= 100 ? 1 : 0;
      const bDone = avanzamentoDi(b.id) >= 100 ? 1 : 0;
      if (aDone !== bDone) return aDone - bDone;
      return a.title.localeCompare(b.title);
    });

  // Una cosa per volta: prima quella assegnata che scade prima, poi un corso già cominciato, poi un obbligatorio.
  const daFare = [...assignedTodo, ...rest.filter((c) => { const n = avanzamentoDi(c.id); return n > 0 && n < 100; }), ...mandatoryTodo];
  const adesso = search.trim() ? null : daFare[0] ?? null;
  const finiti = rest.filter((c) => avanzamentoDi(c.id) >= 100);
  const senza = (corsi: PortalLearningCourse[]) => corsi.filter((c) => c.id !== adesso?.id);
  const inRitardo = daFare.filter((c) => c.id !== adesso?.id && scaduto(enrollmentByCourse.get(c.id)?.dueAt, avanzamentoDi(c.id))).length;

  if (vista === "manuale") {
    return <div className="mx-auto w-full max-w-5xl"><ManualeCorso chiudi={() => setParametri({}, { replace: true })} /></div>;
  }

  return (
    <div className="mx-auto w-full max-w-6xl space-y-4 max-sm:space-y-3">
      {telefono && <TestataScheda titolo={t("La mia formazione")} icona={BookOpen} />}
      <div role="tablist" aria-label={t("La mia formazione")} className="flex gap-1 rounded-xl border bg-card p-1">
        {([["corsi", t("I miei corsi")], ["guide", t("Guide e video del gestionale")]] as const).map(([v, nome]) => (
          <button key={v} type="button" role="tab" aria-selected={vista === v} onClick={() => setParametri(v === "guide" ? { vista: v } : {}, { replace: true })}
            className={cn("min-h-10 flex-1 rounded-lg px-3 text-sm font-medium", vista === v ? "bg-primary text-primary-foreground" : "hover:bg-muted")}>{nome}</button>
        ))}
      </div>
      {vista === "guide" ? <GuideContenuto /> : <>
      <SchedaManuale />
      <header className="flex flex-wrap items-center gap-2">
        {!telefono && <h1 className="mr-auto text-xl font-bold">{t("La mia formazione")}</h1>}
        <Button asChild variant="outline" size="sm" className="h-8 text-xs">
          <Link to="/azienda/guide"><BookOpen className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />{t("Guide e video del gestionale")}</Link>
        </Button>
        {published.length > 0 && (
          <div className={cn(RICERCA_BARRA, "max-md:w-full")}>
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t("Cerca corso o procedura")}
              aria-label={t("Cerca corso o procedura")}
              className="h-8 pl-8 text-xs"
            />
          </div>
        )}
      </header>

      {!loading && <PassoGuida testi={{
          riprendi: problema ?? "Cerca il titolo e apri il corso. Se è in evidenza e già iniziato, premi Riprendi.",
          vuoto: problema ?? "L’elenco contiene corsi. Se manca il tuo, cancella la ricerca e verifica con il responsabile a chi è destinato.",
      }} />}
      {loading ? (
        <div className="flex items-center justify-center rounded-2xl border border-slate-200 bg-white py-16 text-slate-500">
          <Loader2 className="mr-2 h-5 w-5 animate-spin" /> {t("Caricamento corsi…")}
        </div>
      ) : coursesQuery.isError || enrollmentsQuery.isError ? (
        // Errore reale (rete/RLS): NON mostrare "nessun corso" — sarebbe una
        // bugia e, peggio, l'utente entrerebbe in un corso con enrollment a 0%
        // rischiando di sovrascrivere il proprio avanzamento reale.
        <div className="rounded-2xl border border-red-200 bg-red-50/50 py-16 text-center">
          <AlertTriangle className="mx-auto h-10 w-10 text-red-400" />
          <p className="mt-3 text-sm font-semibold text-slate-700">
            {t("Impossibile caricare i corsi")}
          </p>
          <p className="mx-auto mt-1 max-w-md text-sm text-slate-500">
            {t("C'è stato un problema di connessione. Riprova tra un momento.")}
          </p>
          <Button
            variant="outline"
            size="sm"
            className="mt-4"
            onClick={() => {
              void coursesQuery.refetch();
              void enrollmentsQuery.refetch();
            }}
          >
            <RefreshCw className="mr-1.5 h-3.5 w-3.5" /> {t("Riprova")}
          </Button>
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white py-16 text-center max-sm:py-6">
          <GraduationCap className="mx-auto h-10 w-10 text-slate-300 max-sm:hidden" />
          <p className="mt-3 text-sm font-semibold text-slate-700">
            {published.length === 0 ? t("Nessun corso pubblicato") : t("Nessun corso trovato")}
          </p>
          <p className="mx-auto mt-1 max-w-md text-sm text-slate-500 max-sm:hidden">
            {published.length === 0
              ? t("Quando l'azienda pubblica un corso lo troverai qui, con il tuo avanzamento.")
              : t("Prova a modificare la ricerca.")}
          </p>
        </div>
      ) : (
        <div className="space-y-5 max-sm:space-y-4">
          {adesso ? (
            <CorsoAdesso course={adesso} enrollment={enrollmentByCourse.get(adesso.id)} progress={avanzamentoDi(adesso.id)}
              altri={daFare.length - 1} inRitardo={inRitardo} onOpen={() => setSelectedId(adesso.id)} />
          ) : !search.trim() && finiti.length > 0 && daFare.length === 0 && (
            <p className="flex items-center gap-2 rounded-xl border bg-card px-4 py-3 text-sm">
              <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600" aria-hidden="true" /> {t("Non hai corsi da finire.")}
            </p>
          )}
          {[
            { titolo: t("Assegnati a te"), corsi: senza(assignedTodo) },
            { titolo: t("Obbligatori da completare"), corsi: senza(mandatoryTodo) },
            { titolo: t("Altri corsi"), corsi: senza(rest.filter((c) => avanzamentoDi(c.id) < 100)) },
            { titolo: t("Finiti"), corsi: finiti },
          ].filter((sezione) => sezione.corsi.length > 0).map((sezione) => (
            <section key={sezione.titolo ?? "corsi"}>
              {sezione.titolo && (
                <h2 className="mb-1.5 text-sm font-semibold">
                  {sezione.titolo} <span className="font-normal text-muted-foreground">{sezione.corsi.length}</span>
                </h2>
              )}
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {sezione.corsi.map((course) => (
                  <CourseCard
                    key={course.id}
                    course={course}
                    enrollment={enrollmentByCourse.get(course.id)}
                    progress={avanzamentoDi(course.id)}
                    onOpen={() => setSelectedId(course.id)}
                  />
                ))}
              </div>
            </section>
          ))}
          {canViewPersone && (
            <p className="text-xs text-muted-foreground">
              {t("Gli attestati dei corsi di legge (sicurezza, primo soccorso, antincendio) stanno nei documenti delle persone.")}{" "}
              <Link to="/azienda/personale?tab=documenti" className="font-medium text-primary underline-offset-2 hover:underline">{t("Apri gli attestati")}</Link>
            </p>
          )}
        </div>
      )}
      </>}
    </div>
  );
}

// ─── Sotto-componenti ─────────────────────────────────────────────────────────

/** Scaduto dal giorno dopo, come in «Crea corsi»: il giorno della scadenza c'è ancora tempo. */
const scaduto = (dueAt: string | null | undefined, progress: number) => !!dueAt && progress < 100 && dueAt.slice(0, 10) < oggiLocale();

function Scadenza({ dueAt, progress }: { dueAt: string | null; progress: number }) {
  const t = useT();
  if (!dueAt || progress >= 100) return null;
  const tardi = scaduto(dueAt, progress);
  const data = parseISO(dueAt.slice(0, 10)).toLocaleDateString(intlCampo(), { day: "numeric", month: "short", year: "numeric" });
  return (
    <span className={cn("inline-flex items-center gap-1 whitespace-nowrap", tardi ? "font-medium text-red-700 dark:text-red-300" : "text-orange-800 dark:text-orange-300")}>
      <CalendarClock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      {tardi ? t("era da finire entro il {data}", { data }) : t("entro il {data}", { data })}
    </span>
  );
}

/** Il corso da guardare adesso: uno solo, col punto in cui si è arrivati. È l'unico bottone pieno della pagina. */
function CorsoAdesso({ course, enrollment, progress, altri, inRitardo, onOpen }: {
  course: PortalLearningCourse; enrollment?: PortalLearningEnrollment; progress: number; altri: number; inRitardo: number; onOpen: () => void;
}) {
  const t = useT();
  return (
    <section aria-label={t("Da guardare adesso")}>
      <div className="mb-1.5 flex flex-wrap items-baseline justify-between gap-x-3">
        <h2 className="text-sm font-semibold">{t("Da guardare adesso")}</h2>
        {altri > 0 && <p className="text-xs text-muted-foreground">
          {altri === 1 ? t("poi ancora 1 corso") : t("poi ancora {n} corsi", { n: altri })}
          {inRitardo > 0 && <span className="text-red-700 dark:text-red-300"> · {t("{n} in ritardo", { n: inRitardo })}</span>}
        </p>}
      </div>
      <div className="flex items-center gap-4 rounded-xl border bg-card p-4 max-sm:flex-col max-sm:items-stretch max-sm:gap-3 max-sm:p-3">
        <span className="min-w-0 flex-1 space-y-1.5">
          <h3 className="text-base font-semibold leading-snug">{course.title}</h3>
          <span className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
            <span>{t(AREA_META[course.area]?.label ?? course.area)}</span>
            <span>{course.modules.length === 1 ? t("1 modulo") : t("{n} moduli", { n: course.modules.length })}</span>
            <Scadenza dueAt={enrollment?.dueAt ?? null} progress={progress} />
          </span>
          <span className="flex items-center gap-2 text-xs tabular-nums text-muted-foreground">
            <Progress value={progress} className="h-2 max-w-sm flex-1" aria-label={t("Avanzamento")} />{progress}%
          </span>
        </span>
        <Button type="button" className="shrink-0" onClick={onOpen}>{t(ctaLabel(progress))}</Button>
      </div>
    </section>
  );
}

/** La tinta della copertina segue l'argomento del corso. */
const TINTA_AREA: Record<PortalArea, string> = {
  sicurezza: "bg-red-700", procedure: "bg-orange-600", commerciale: "bg-sky-700", onboarding: "bg-blue-900", tecnica: "bg-emerald-700",
};

/** La scheda di un corso: titolo, a che punto è, entro quando. */
function CourseCard({ course, enrollment, progress, onOpen }: {
  course: PortalLearningCourse;
  enrollment?: PortalLearningEnrollment;
  /** Avanzamento con la regola comune (avanzamentoCorso), non solo il database. */
  progress: number;
  onOpen: () => void;
}) {
  const t = useT();
  const finito = progress >= 100;
  return (
    <SchedaCorso titolo={course.title} testo={course.description} tinta={TINTA_AREA[course.area] ?? "bg-blue-900"} icona={finito ? CheckCircle2 : GraduationCap}
      avanzamento={progress} invito={t(ctaLabel(progress))} onApri={onOpen}
      dettagli={<span className="flex flex-wrap items-center gap-x-3">
        <span>{t(AREA_META[course.area]?.label ?? course.area)}</span>
        <span>{finito ? enrollment?.completedAt ? t("Finito il {data}", { data: new Date(enrollment.completedAt).toLocaleDateString(intlCampo(), { day: "numeric", month: "short", year: "numeric" }) }) : t("Finito")
          : progress > 0 ? t("Fatto al {n}%", { n: progress }) : t("Da iniziare")}</span>
        <Scadenza dueAt={enrollment?.dueAt ?? null} progress={progress} />
      </span>} />
  );
}

function CoursePlayer({
  course,
  companyId,
  userId,
  enrollment,
  onBack,
  onSaved,
}: {
  course: PortalLearningCourse;
  companyId: string | null;
  userId: string | null;
  enrollment?: PortalLearningEnrollment;
  onBack: () => void;
  onSaved: () => void;
}) {
  const t = useT();
  const totalModules = course.modules.length;

  const avanzamentoSalvato = enrollment?.progressPercent ?? 0;
  // I moduli spuntati stanno nel browser: su un altro dispositivo (il
  // telefono) non ci sono, e il corso nell'elenco al 67% si apriva a «0/3 ·
  // 0%». Si riparte dall'avanzamento salvato, coi primi moduli spuntati (regola
  // comune: moduliDaMostrare).
  const [completed, setCompleted] = useState<string[]>(() =>
    moduliDaMostrare(
      leggiModuliSpuntati(companyId, userId, course.id),
      avanzamentoSalvato,
      course.modules.map((m) => m.id),
    ),
  );
  const [saving, setSaving] = useState(false);
  const [viewed, setViewed] = useState<string[]>(() => loadViewed(companyId, userId, course.id));
  // Le spunte fatte su un altro dispositivo arrivano dall'account anche a corso già aperto.
  const versioneSpunte = useSpunteAccount(companyId, userId);
  useEffect(() => {
    setViewed(loadViewed(companyId, userId, course.id));
    setCompleted(moduliDaMostrare(
      leggiModuliSpuntati(companyId, userId, course.id),
      avanzamentoSalvato,
      course.modules.map((m) => m.id),
    ));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- si rilegge solo quando arriva l'account
  }, [versioneSpunte]);
  const [viewer, setViewer] = useState<{
    asset: PortalLearningAsset;
    url: string | null;
    siblings: PortalLearningAsset[];
    index: number;
  } | null>(null);

  // Come il database (savePortalCourseEnrollment tiene il massimo): la
  // percentuale non scende sotto quella salvata, che è quella dell'elenco.
  const progress = avanzamentoCorso(totalModules, completed.length, avanzamentoSalvato);

  const area = AREA_META[course.area];
  const courseAssets = contenutiGenerali(course);

  // Da dove si riprende: il primo materiale non visto del primo modulo non fatto.
  const moduloAdesso = course.modules.find((m) => !completed.includes(m.id)) ?? null;
  const daVedere = moduloAdesso ? course.assets.filter((a) => a.moduleId === moduloAdesso.id) : totalModules === 0 && progress < 100 ? courseAssets : [];
  const prossimo = daVedere.find((a) => !viewed.includes(a.id) && siApre(a)) ?? null;

  const persist = async (ids: string[]) => {
    salvaModuliSpuntati(companyId, userId, course.id, ids);
    if (!companyId || !userId) return;
    void salvaSpunteAccount(companyId, userId, course.id);
    const pct = avanzamentoCorso(totalModules, ids.length);
    setSaving(true);
    try {
      await savePortalCourseEnrollment(companyId, userId, course.id, pct);
      await logPortalCourseActivity(companyId, course.id, pct >= 100 ? "course_completed" : "module_progress", {
        progress: pct,
        modules: ids.length,
      });
      onSaved();
    } catch {
      toast.error(t("Avanzamento non salvato. Riprova."));
    } finally {
      setSaving(false);
    }
  };

  const toggleModule = (id: string) => {
    const next = completed.includes(id) ? completed.filter((x) => x !== id) : [...completed, id];
    setCompleted(next);
    void persist(next);
  };

  const completeCourse = () => {
    const ids = totalModules === 0 ? ["__corso__"] : course.modules.map((m) => m.id);
    setCompleted(ids);
    void persist(ids);
    toast.success(t("Corso segnato come completato."));
  };

  // Segna un materiale come "visto"; se tutti i materiali del modulo sono visti → modulo completato.
  const markViewed = (asset: PortalLearningAsset) => {
    if (viewed.includes(asset.id)) return;
    const nextViewed = [...viewed, asset.id];
    setViewed(nextViewed);
    saveViewed(companyId, userId, course.id, nextViewed);
    void salvaSpunteAccount(companyId, userId, course.id);
    const mod = course.modules.find((m) => m.id === asset.moduleId);
    if (mod) {
      const modAssets = course.assets.filter((a) => a.moduleId === mod.id);
      const allViewed = modAssets.length > 0 && modAssets.every((a) => nextViewed.includes(a.id));
      if (allViewed && !completed.includes(mod.id)) {
        const nextCompleted = [...completed, mod.id];
        setCompleted(nextCompleted);
        void persist(nextCompleted);
        toast.success(t("Modulo «{title}» completato.", { title: String(mod.title ?? "") }));
      }
    }
  };

  const openAsset = async (asset: PortalLearningAsset, siblings: PortalLearningAsset[] = [asset]) => {
    const index = Math.max(0, siblings.findIndex((a) => a.id === asset.id));
    const raw = haFile(asset) ? asset.downloadUrl || asset.source || "" : "";
    // Nessun file: si legge il testo scritto nel corso, qualunque sia il tipo (procedura, domande, testo).
    if (!raw) {
      if (!siApre(asset)) {
        toast.error(t("Materiale non ancora disponibile."));
        return;
      }
      markViewed(asset);
      setViewer({ asset, url: null, siblings, index });
      if (companyId) {
        void logPortalCourseActivity(companyId, course.id, "asset_open", { assetId: asset.id, title: asset.title });
      }
      return;
    }
    let url: string | null = raw;
    if (!raw.startsWith("http")) {
      try {
        url = await createPortalMaterialSignedUrl(raw);
      } catch {
        url = null;
      }
    }
    if (!url) {
      toast.error(t("Impossibile aprire il materiale."));
      return;
    }
    // Apertura IN-PLACE (video/PDF/immagine embeddati nel visore), niente nuova scheda.
    markViewed(asset);
    setViewer({ asset, url, siblings, index });
    if (companyId) {
      void logPortalCourseActivity(companyId, course.id, "asset_open", { assetId: asset.id, title: asset.title });
    }
  };

  return (
    <div className="space-y-5 max-sm:space-y-3">
      <PassoGuida testi={{
        riprendi: prossimo && progress < 100
          ? "Premi Continua con… per aprire il prossimo materiale. Controlla il titolo e l’avanzamento del corso."
          : progress >= 100 ? "Hai già completato il corso. Puoi riaprire i materiali disponibili."
          : "Controlla i materiali del corso. Se manca il contenuto atteso, avvisa il responsabile.",
        vuoto: "Hai aperto un corso. Torna all’elenco per controllare la ricerca.",
      }} />
      <button
        type="button"
        onClick={onBack}
        className="tap-compact inline-flex items-center gap-2 text-sm font-medium text-slate-600 transition hover:text-slate-900 max-sm:py-1"
      >
        <ArrowLeft className="h-4 w-4" /> {t("Tutti i corsi")}
      </button>

      <header className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6 max-sm:rounded-xl max-sm:p-3">
        {/* Mobile: titolo e avanzamento; area e descrizione no. */}
        <div className="flex flex-wrap items-center gap-2 max-sm:hidden">
          <Badge variant="outline" className={cn("w-fit", area?.className)}>
            {area?.label ? t(area.label) : course.area}
          </Badge>
          {progress >= 100 && (
            <Badge variant="outline" className="border-emerald-200 bg-emerald-50 text-emerald-700">
              {t("Completato")}
            </Badge>
          )}
        </div>
        <h1 className="mt-3 text-2xl font-bold text-slate-950 max-sm:mt-0 max-sm:text-lg">{course.title}</h1>
        {course.description && <p className="mt-1 text-sm text-slate-600 max-sm:hidden">{course.description}</p>}

        <div className="mt-4 max-sm:mt-2">
          <div className="mb-1 flex items-center justify-between text-sm">
            <span className="font-medium text-slate-700">
              {totalModules === 0
                ? progress >= 100
                  ? t("Completato")
                  : t("Da completare")
                : t("{n}/{totalModules} moduli completati", { n: completed.length, totalModules: String(totalModules ?? "") })}
            </span>
            <span className="flex items-center gap-2 text-slate-500">
              {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              {progress}%
            </span>
          </div>
          <Progress value={progress} className="h-2.5 bg-slate-200" />
        </div>
        {prossimo && progress < 100 && (
          <Button type="button" className="mt-3 max-w-full max-sm:w-full" onClick={() => void openAsset(prossimo, daVedere)}>
            <PlayCircle className="mr-2 h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="truncate">{t("Continua con «{titolo}»", { titolo: prossimo.title })}</span>
          </Button>
        )}
      </header>

      {totalModules === 0 ? (
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="text-lg font-bold text-slate-950">{t("Materiali del corso")}</h2>
          {courseAssets.length === 0 ? (
            <p className="mt-2 text-sm text-slate-500">{t("Questo corso non ha ancora materiali strutturati.")}</p>
          ) : (
            <div className="mt-3 space-y-2">
              {courseAssets.map((asset) => (
                <AssetRow
                  key={asset.id}
                  asset={asset}
                  viewed={viewed.includes(asset.id)}
                  onOpen={() => openAsset(asset, courseAssets)}
                />
              ))}
            </div>
          )}
        </section>
      ) : (
        <div className="space-y-4 max-sm:space-y-3">
          {course.modules.map((module, idx) => {
            const done = completed.includes(module.id);
            const moduleAssets = course.assets.filter((a) => a.moduleId === module.id);
            const moduleViewed = moduleAssets.filter((a) => viewed.includes(a.id)).length;
            return (
              <section
                key={module.id}
                className={cn(
                  "rounded-2xl border bg-white p-5 shadow-sm transition max-sm:rounded-xl max-sm:p-3",
                  module.id === moduloAdesso?.id ? "border-orange-300 dark:border-orange-500/40" : done ? "border-emerald-200" : "border-slate-200",
                )}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-muted-foreground max-sm:hidden">{t("Modulo {index}", { index: idx + 1 })}</p>
                    <h3 className="mt-0.5 font-bold text-slate-950 max-sm:mt-0 max-sm:text-sm">
                      <span className="sm:hidden">{idx + 1}. </span>
                      {module.title}
                    </h3>
                    {module.description && <p className="mt-1 text-sm text-slate-500 max-sm:hidden">{module.description}</p>}
                    {(module.duration || moduleAssets.length > 0) && (
                      <div className="mt-2 flex flex-wrap items-center gap-3 text-xs text-slate-400 max-sm:mt-0.5">
                        {module.duration && <span>{module.duration}</span>}
                        {moduleAssets.length > 0 && (
                          <span
                            className={
                              moduleViewed === moduleAssets.length
                                ? "font-medium text-emerald-600"
                                : undefined
                            }
                          >{t("{moduleViewed}/{n} materiali visti", { moduleViewed: String(moduleViewed ?? ""), n: moduleAssets.length })}</span>
                        )}
                      </div>
                    )}
                  </div>
                  <Button
                    type="button"
                    variant={!done && module.id === moduloAdesso?.id && !prossimo ? "default" : "outline"}
                    size="sm"
                    onClick={() => toggleModule(module.id)}
                    className={cn("tap-compact shrink-0 gap-2", done && "border-emerald-200 text-emerald-700")}
                  >
                    {done ? <CheckCircle2 className="h-4 w-4" /> : <Circle className="h-4 w-4" />}
                    <span className="max-sm:hidden">{done ? t("Completato") : t("Segna fatto")}</span>
                    <span className="sm:hidden">{done ? t("Fatto") : t("Segna")}</span>
                  </Button>
                </div>

                {moduleAssets.length > 0 && (
                  <div className="mt-4 space-y-2 border-t border-slate-100 pt-4 max-sm:mt-2 max-sm:space-y-1.5 max-sm:pt-2">
                    {moduleAssets.map((asset) => (
                      <AssetRow
                        key={asset.id}
                        asset={asset}
                        viewed={viewed.includes(asset.id)}
                        onOpen={() => openAsset(asset, moduleAssets)}
                      />
                    ))}
                  </div>
                )}
              </section>
            );
          })}
          {/* I materiali fuori dai moduli: prima si vedevano solo nei corsi senza moduli, cioè mai. */}
          {courseAssets.length > 0 && (
            <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm max-sm:rounded-xl max-sm:p-3">
              <h3 className="font-bold text-slate-950 max-sm:text-sm">{t("Materiali del corso")}</h3>
              <div className="mt-3 space-y-2 max-sm:mt-2 max-sm:space-y-1.5">
                {courseAssets.map((asset) => (
                  <AssetRow key={asset.id} asset={asset} viewed={viewed.includes(asset.id)} onOpen={() => openAsset(asset, courseAssets)} />
                ))}
              </div>
            </section>
          )}
        </div>
      )}

      <div className="flex items-center justify-end gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm max-sm:border-0 max-sm:bg-transparent max-sm:p-0 max-sm:shadow-none">
        {progress >= 100 ? (
          <span className="inline-flex items-center gap-2 text-sm font-medium text-emerald-700">
            <CheckCircle2 className="h-4 w-4" /> {t("Corso completato — ottimo lavoro!")}
          </span>
        ) : (
          <Button type="button" variant={totalModules === 0 && !prossimo ? "default" : "outline"} onClick={completeCourse} className="gap-2 max-sm:flex-1">
            <CheckCircle2 className="h-4 w-4" /> {t("Segna corso come completato")}
          </Button>
        )}
      </div>

      <Dialog open={!!viewer} onOpenChange={(o) => !o && setViewer(null)}>
        <DialogContent className="max-w-4xl">
          {viewer && (
            <>
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2 text-base">
                  <AssetTypeIcon type={viewer.asset.type} className="h-4 w-4 shrink-0 text-primary" />
                  <span className="truncate">{viewer.asset.title}</span>
                </DialogTitle>
              </DialogHeader>
              <VisoreContenuto asset={viewer.asset} url={viewer.url} />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  {viewer.siblings.length > 1 && (
                    <>
                      <Button
                        variant="outline"
                        size="sm"
                        className="gap-1"
                        disabled={viewer.index <= 0}
                        onClick={() => {
                          const prev = viewer.siblings[viewer.index - 1];
                          if (prev) void openAsset(prev, viewer.siblings);
                        }}
                      >
                        <ArrowLeft className="h-4 w-4" /> {t("Precedente")}
                      </Button>
                      <span className="px-1 text-xs text-slate-500">
                        {viewer.index + 1} / {viewer.siblings.length}
                      </span>
                      <Button
                        variant="outline"
                        size="sm"
                        className="gap-1"
                        disabled={viewer.index >= viewer.siblings.length - 1}
                        onClick={() => {
                          const next = viewer.siblings[viewer.index + 1];
                          if (next) void openAsset(next, viewer.siblings);
                        }}
                      >
                        {t("Successivo")} <ArrowRight className="h-4 w-4" />
                      </Button>
                    </>
                  )}
                </div>
                {viewer.url && (
                  <div className="flex flex-wrap gap-2">
                    {viewer.asset.downloadable && (
                      <a href={viewer.url} download target="_blank" rel="noopener noreferrer">
                        <Button variant="outline" size="sm" className="gap-2">
                          <Download className="h-4 w-4" /> {t("Scarica")}
                        </Button>
                      </a>
                    )}
                    <a href={viewer.url} target="_blank" rel="noopener noreferrer">
                      <Button variant="outline" size="sm" className="gap-2">
                        <ExternalLink className="h-4 w-4" /> {t("Apri")}
                      </Button>
                    </a>
                  </div>
                )}
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function AssetRow({
  asset,
  viewed,
  onOpen,
}: {
  asset: PortalLearningAsset;
  viewed?: boolean;
  onOpen: () => void;
}) {
  const t = useT();
  const canOpen = siApre(asset), type = tipoVero(asset);
  return (
    <button
      type="button"
      disabled={!canOpen}
      onClick={canOpen ? onOpen : undefined}
      className={cn(
        "flex w-full items-center gap-3 rounded-lg border px-3 py-2 text-left transition",
        viewed ? "border-emerald-200 bg-emerald-50/40" : "border-slate-200 bg-slate-50/60",
        canOpen ? "hover:border-primary/40 hover:bg-muted" : "cursor-default opacity-80",
      )}
    >
      {viewed ? (
        <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
      ) : (
        <AssetTypeIcon type={type} className="h-4 w-4 shrink-0 text-primary" />
      )}
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium text-slate-900">{asset.title}</p>
        <p className="text-xs text-slate-500">
          {t(TIPI_CONTENUTO[type])}
          {/* «12 pagine» o «18 min» su un contenuto che ha solo un testo non è vero. */}
          {asset.duration && type === asset.type ? ` · ${asset.duration}` : ""}
          {viewed ? ` ${t("· visto")}` : ""}
        </p>
      </div>
      {canOpen && (
        <span className="inline-flex shrink-0 items-center gap-1.5 text-sm font-medium text-primary">
          {type === "video" ? <PlayCircle className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          {viewed ? t("Rivedi") : type === "video" ? t("Guarda") : t("Apri")}
        </span>
      )}
    </button>
  );
}
