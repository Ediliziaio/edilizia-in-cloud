/**
 * «Primi passi»: la guida del titolare alla prima volta (rifatta il 25/12/2026). Cinque passi riconosciuti dai dati, uno
 * solo proposto alla volta. Da computer una riga con i cinque passi; da telefono e tablet una riga che si apre.
 *
 * Sta in Attività, la prima pagina dopo l'accesso, e nel Cruscotto. Prima stava solo nel Cruscotto, e chi entrava per la
 * prima volta non la incontrava mai. Si mostra nei primi due mesi; si chiude, e si riapre da Impostazioni.
 */
import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Check, ChevronDown, ListChecks, X } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { useOnboardingAutoComplete } from "@/hooks/useOnboardingAutoComplete";
import { useSubscriptionLimits } from "@/hooks/useSubscriptionLimits";
import { useFeatureFlags } from "@/hooks/useFeatureFlags";
import { useIsMobile } from "@/hooks/use-mobile";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
import { aziendaNuova, leggiScelta, PASSI, ricordaScelta, statoGuida, type PassoModello, type SceltaGuida } from "@/lib/onboarding/primiPassi";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { cn } from "@/lib/utils";

const CHIAVI = PASSI.map((p) => p.controllo);
const NESSUNO: PassoModello[] = [];
const FUOCO = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary";

export function OnboardingChecklist() {
  const { effectiveCompany } = useAuth();
  const { isAdmin, isLoading } = usePermissions();
  const [parametri, setParametri] = useSearchParams();
  const companyId = effectiveCompany?.id;
  const chiesta = parametri.get("guida") === "1";
  const [scelta, setScelta] = useState<{ di?: string; vale: SceltaGuida }>(() => ({ di: companyId, vale: companyId ? leggiScelta(companyId) : null }));
  if (companyId && chiesta && (scelta.di !== companyId || scelta.vale !== "aperta")) setScelta({ di: companyId, vale: "aperta" });
  else if (companyId && scelta.di !== companyId) setScelta({ di: companyId, vale: leggiScelta(companyId) });

  useEffect(() => {
    if (!chiesta || !companyId) return;
    ricordaScelta(companyId, "aperta");
    setParametri((p) => { const n = new URLSearchParams(p); n.delete("guida"); return n; }, { replace: true });
  }, [chiesta, companyId, setParametri]);

  if (!companyId || isLoading || !isAdmin) return null;
  const riaperta = scelta.vale === "aperta";
  if (scelta.vale === "chiusa" || (!riaperta && !aziendaNuova(effectiveCompany?.created_at))) return null;
  return <Guida key={companyId} companyId={companyId} riaperta={riaperta} onChiudi={() => { ricordaScelta(companyId, "chiusa"); setScelta({ di: companyId, vale: "chiusa" }); }} />;
}

function Guida({ companyId, riaperta, onChiudi }: { companyId: string; riaperta: boolean; onChiudi: () => void }) {
  const t = useT();
  const stretto = useIsMobile(1024);
  const [aperta, setAperta] = useState(riaperta);
  const { isModuleEnabled, isLoading: leggeLimiti } = useSubscriptionLimits({ includeUsageCounts: false });
  const { getFeatureAccessLevel, isLoading: leggeFunzioni } = useFeatureFlags();

  const { data: avvio, isLoading: leggeAvvio } = useQuery({
    queryKey: ["onboarding-completions", companyId],
    retry: false,
    queryFn: async () => {
      const { data: assegnato } = await supabase.from("company_onboarding").select("template_id").eq("company_id", companyId).maybeSingle();
      const [passi, segnati] = await Promise.all([
        assegnato?.template_id
          ? supabase.from("onboarding_steps").select("id, title, auto_check_key, action_url").eq("template_id", assegnato.template_id).order("sort_order")
          : null,
        supabase.from("company_onboarding_completions").select("step_id").eq("company_id", companyId),
      ]);
      return { passi: (passi?.data ?? []) as PassoModello[], segnati: (segnati.data ?? []).map((s) => s.step_id) };
    },
  });
  const modello = avvio?.passi ?? NESSUNO;
  const segnati = new Set(avvio?.segnati ?? []);
  const { controlli, inLettura } = useOnboardingAutoComplete(modello, segnati, { attivo: !leggeAvvio, chiavi: CHIAVI });

  // Un passo che il piano non ha non si propone: porterebbe a una pagina chiusa.
  const spenta = (k: string) => getFeatureAccessLevel(k) === "disabled";
  const raggiungibile = (url: string) => {
    if (url.includes("/ordini")) return isModuleEnabled("orders");
    if (url.includes("/magazzino")) return isModuleEnabled("warehouse");
    if (url.includes("/clienti")) return isModuleEnabled("customers");
    if (url.includes("preventiv")) return !spenta("preventivi_crm");
    if (url.includes("fatturazione") || url.includes("/documenti")) return !(spenta("fatturazione") && spenta("documenti"));
    if (url.includes("/personale") || url.includes("/formazione")) return !spenta("hr_personale");
    return true;
  };

  // Il posto è tenuto finché si legge: quando la guida arriva, le attività sotto non si muovono.
  if (leggeAvvio || inLettura || leggeLimiti || leggeFunzioni)
    return <div aria-hidden="true" className="h-14 space-y-3 rounded-2xl border bg-card px-5 py-4 shadow-sm lg:h-[121px]"><Skeleton className="h-6 w-48" /><Skeleton className="hidden h-9 w-full lg:block" /></div>;

  const { passi, fatti, prossimo, altri } = statoGuida(modello, segnati, controlli, raggiungibile);
  if (passi.length === 0 || (!prossimo && !riaperta)) return null;

  const conto = t("{fatti} di {totale} fatti", { fatti, totale: passi.length });
  const adesso = prossimo ? t(prossimo.titolo) : t("Hai fatto tutto: l'azienda è pronta");
  const chiudi = () => {
    onChiudi();
    toast(t("Guida chiusa"), { description: t("La ritrovi in Impostazioni, alla voce «Primi passi».") });
  };
  const bottoneChiudi = (
    <button type="button" onClick={chiudi} aria-label={t("Chiudi la guida")} title={t("Chiudi la guida")} className={cn("flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground", FUOCO)}>
      <X aria-hidden="true" className="h-4 w-4" />
    </button>
  );
  const quandoVuoi = altri.length > 0 && (
    <p className={cn("min-w-0 text-xs text-muted-foreground", !stretto && "truncate")}>{t("Quando vuoi:")} {altri.map((a, i) => <span key={a.id}>{i > 0 && ", "}<Link to={a.to} className="underline underline-offset-2 hover:text-foreground">{t(a.titolo)}</Link></span>)}</p>
  );
  const segno = (fatto: boolean, n: number, tocca: boolean) => (
    <span aria-hidden="true" className={cn("flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold tabular-nums",
      fatto ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300"
        : tocca ? "bg-orange-50 text-orange-700 ring-1 ring-orange-300 dark:bg-orange-500/15 dark:text-orange-300 dark:ring-orange-500/50"
          : "bg-muted text-muted-foreground")}>
      {fatto ? <Check className="h-4 w-4" /> : n}
    </span>
  );

  if (stretto) return (
    <section aria-label={t("Primi passi")} className="overflow-hidden rounded-2xl border bg-card shadow-sm">
      <button type="button" aria-expanded={aperta} onClick={() => setAperta((v) => !v)} className={cn("flex h-14 w-full items-center gap-3 px-4 text-left", FUOCO)}>
        {segno(!prossimo, prossimo ? passi.indexOf(prossimo) + 1 : 0, true)}
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-bold text-[color:var(--testo-titolo)]">{prossimo ? t("Adesso: {passo}", { passo: adesso }) : adesso}</span>
          <span className="block text-xs text-muted-foreground">{t("Primi passi")} · {conto}</span>
        </span>
        <ChevronDown aria-hidden="true" className={cn("h-4 w-4 shrink-0 text-muted-foreground", aperta && "rotate-180")} />
      </button>
      <div hidden={!aperta} className="border-t">
        <ol className="divide-y">
          {passi.map((p, i) => {
            const righe = <>
              {segno(p.fatto, i + 1, p === prossimo)}
              <span className="min-w-0 flex-1"><span className={cn("block text-sm font-semibold leading-snug", p.fatto && "font-medium text-muted-foreground")}>{t(p.titolo)}{p.fatto && <span className="sr-only"> · {t("Fatto")}</span>}</span>
                {!p.fatto && <span className="block text-xs leading-snug text-muted-foreground">{t(p.perche)}</span>}</span>
            </>;
            return <li key={p.chiave}>{p.fatto
              ? <div className="flex min-h-11 items-center gap-3 px-4 py-1.5">{righe}</div>
              : <Link to={p.to} className={cn("flex min-h-14 items-center gap-3 px-4 py-2 hover:bg-muted", FUOCO)}>{righe}<ChevronDown aria-hidden="true" className="h-4 w-4 shrink-0 -rotate-90 text-muted-foreground" /></Link>}</li>;
          })}
        </ol>
        <div className="flex min-h-11 items-center gap-3 border-t py-1 pl-4 pr-2">
          <span className="min-w-0 flex-1">{quandoVuoi}</span>
          <Button type="button" variant="ghost" size="sm" className="h-11 shrink-0 text-xs" onClick={chiudi}>{t("Chiudi la guida")}</Button>
        </div>
      </div>
    </section>
  );

  return (
    <section aria-label={t("Primi passi")} className="overflow-hidden rounded-2xl border bg-card shadow-sm">
      <div className="flex h-[52px] items-center gap-3 pl-5 pr-3">
        <ListChecks aria-hidden="true" className="h-[18px] w-[18px] shrink-0 text-orange-600 dark:text-orange-300" />
        <h2 className="shrink-0 text-[15px] font-bold text-[color:var(--testo-titolo)]">{t("Primi passi")}</h2>
        <span className="shrink-0 text-xs text-muted-foreground">{conto}</span>
        <span className="min-w-0 flex-1">{quandoVuoi}</span>
        {prossimo
          ? <Button asChild size="sm" variant="outline" className={cn(BOTTONE_SECONDARIO, "shrink-0")}><Link to={prossimo.to}>{t(prossimo.azione)}</Link></Button>
          : <span className="shrink-0 text-xs font-semibold text-emerald-700 dark:text-emerald-400">{adesso}</span>}
        {bottoneChiudi}
      </div>
      <ol className="grid divide-x border-t" style={{ gridTemplateColumns: `repeat(${passi.length}, minmax(0, 1fr))` }}>
        {passi.map((p, i) => {
          const dentro = <>
            {segno(p.fatto, i + 1, p === prossimo)}
            <span className="min-w-0"><span className={cn("block truncate text-[13px] font-semibold", p.fatto && "font-medium text-muted-foreground")}>{t(p.titolo)}</span>
              <span className="line-clamp-2 text-xs leading-tight text-muted-foreground">{p.fatto ? t("Fatto") : t(p.perche)}</span></span>
          </>;
          return <li key={p.chiave} className="min-w-0">{p.fatto
            ? <div className="flex h-[66px] items-center gap-2.5 px-4">{dentro}</div>
            : <Link to={p.to} className={cn("flex h-[66px] items-center gap-2.5 px-4 hover:bg-muted", FUOCO)}>{dentro}</Link>}</li>;
        })}
      </ol>
    </section>
  );
}
