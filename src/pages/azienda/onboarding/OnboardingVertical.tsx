import { useState, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { useMutation } from "@tanstack/react-query";
import {
  Bath,
  Construction,
  Building,
  Zap,
  Paintbrush,
  Layers3,
  Sun,
  Blinds,
  Droplets,
  Wrench,
  Package,
  Hammer,
  Home,
  AppWindow,
  DoorOpen,
  Check,
  Lock,
  Clock,
  AlertCircle,
  Loader2,
  type LucideIcon,
} from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import { puoScegliereSettore } from "@/lib/auth/ruoloAzienda";
import { useAllBusinessVerticals } from "@/hooks/useBusinessVertical";
import { useModuliVendita, type ModuloVendutaSlug } from "@/lib/moduli-vendita";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { COMPANY_APP_HOME } from "@/lib/auth/appHome";
import type { CompanySector } from "@/types/auth";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { captureVelocityError } from "@/lib/velocity/sentry";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

/**
 * Onboarding di scelta settore (vertical) aziendale.
 *
 * FONTE: catalogo `business_verticals` (useAllBusinessVerticals) — 15 verticali
 * tutti abilitati, ordinati per sort_order. Sostituisce la vecchia lista
 * hardcoded (9 voci, quasi tutte "Prossimamente").
 *
 * On submit scrive DUE campi su companies:
 *  - `vertical_key`  → moderno (FK business_verticals, guida personas/KB/render);
 *  - `vertical`      → legacy mappato, per retro-compat con i consumatori
 *                      `useVertical` (CompanyLayout, tariffe, listino manutenzione).
 * + `onboarding_vertical_completed = true`. Poi refresh auth e redirect.
 */

// Icona business_verticals (stringa lowercase/kebab) → componente lucide.
const ICON_MAP: Record<string, LucideIcon> = {
  bath: Bath,
  construction: Construction,
  building: Building,
  zap: Zap,
  paintbrush: Paintbrush,
  "layers-3": Layers3,
  sun: Sun,
  blinds: Blinds,
  droplets: Droplets,
  wrench: Wrench,
  package: Package,
  hammer: Hammer,
  home: Home,
  window: AppWindow,
  "door-open": DoorOpen,
};

/**
 * Mappa vertical_key (moderno) → vertical legacy (vincolo companies_vertical_check).
 * I key senza un equivalente legacy preciso ricadono su "generico" (default):
 * il modulo moderno (vertical_key) resta corretto, il legacy dà l'esperienza base.
 */
const VERTICAL_KEY_TO_LEGACY: Record<string, string> = {
  serramentisti: "serramentista",
  tettisti: "tetti",
  bagnisti: "bagno",
  ristrutturatori_interni: "ristrutturazione",
  fotovoltaico: "fotovoltaico",
  pergolisti: "tende_da_sole",
  persianisti: "serramentista",
  porte_blindate: "serramentista",
  porte_interne: "serramentista",
  edili_generaliste: "generico",
};
function toLegacyVertical(key: string): string {
  return VERTICAL_KEY_TO_LEGACY[key] ?? "generico";
}

/**
 * Mappa vertical_key → modulo verticale di vendita (lib/moduli-vendita).
 * Serve a mostrare nell'onboarding se il settore scelto ha uno strumento dedicato
 * e in che stato è (incluso nel piano / da attivare / in arrivo) — SENZA attivarlo
 * (i moduli sono add-on a pagamento gated da piano: rispettiamo il paywall).
 * I key senza modulo dedicato (pergole, piscine, giardini, pavimenti…) non mostrano nulla.
 */
const VERTICAL_KEY_TO_MODULE_SLUG: Record<string, ModuloVendutaSlug> = {
  serramentisti: "serramenti",
  persianisti: "serramenti",
  porte_blindate: "serramenti",
  porte_interne: "serramenti",
  fotovoltaico: "fotovoltaico",
  tettisti: "tetti",
  bagnisti: "bagni",
  facciatisti: "ristrutturazione",
};

/** Il settore scritto quando l'azienda è stata creata: si propone quello, così di solito basta confermare. */
const SETTORE_GIA_SCRITTO: Partial<Record<CompanySector, string>> = {
  serramenti: "serramentisti",
  infissi: "serramentisti",
  bagni: "bagnisti",
  tetti: "tettisti",
  fotovoltaico: "fotovoltaico",
  ristrutturazioni: "ristrutturatori_interni",
};

const GRIGLIA = "grid grid-cols-2 gap-2 lg:grid-cols-3 sm:gap-3";

export default function OnboardingVertical() {
  const t = useT();
  const navigate = useNavigate();
  const { effectiveCompany, refreshAuth, role, userRoles, isImpersonating } = useAuth();
  // Il settore lo sceglie il titolare o l'amministratore. Chi arriva qui da
  // un link o da una versione vecchia dell'app vede perché non può salvarlo,
  // e il database comunque rifiuterebbe la modifica.
  const puoScegliere = isImpersonating || puoScegliereSettore(role, userRoles);
  const { data: catalogo = [], isLoading, isError, isRefetching, refetch } = useAllBusinessVerticals();
  const { moduli } = useModuliVendita();
  const [scelto, setSelected] = useState<string | null>(null); // vertical_key
  const proposto = SETTORE_GIA_SCRITTO[effectiveCompany?.sector ?? "altro"] ?? null;
  // Il settore proposto sta per primo: in fondo all'elenco, sul telefono, si confermava senza vederlo.
  const verticals = useMemo(
    () => [...catalogo].sort((x, y) => Number(y.vertical_key === proposto) - Number(x.vertical_key === proposto)),
    [catalogo, proposto],
  );
  const selected = scelto ?? (verticals.some((v) => v.vertical_key === proposto) ? proposto : null);
  // Dopo save di un verticale con catalogo pronto (serramenti) proponiamo l'install.
  const [installDialogOpen, setInstallDialogOpen] = useState(false);
  const [savedLegacy, setSavedLegacy] = useState<string | null>(null);
  // Si arriva dove c'è la guida «Primi passi», non nel Cruscotto ancora vuoto.
  const entra = () => navigate(COMPANY_APP_HOME, { replace: true });

  const companyId = effectiveCompany?.id ?? null;

  // Modulo verticale legato al settore selezionato (se esiste): mostriamo lo
  // stato (incluso nel piano / da attivare / in arrivo) — paywall rispettato,
  // nessuna attivazione automatica.
  const selectedModule = useMemo(() => {
    if (!selected) return null;
    const slug = VERTICAL_KEY_TO_MODULE_SLUG[selected];
    if (!slug) return null;
    return moduli.find((m) => m.modulo.slug === slug) ?? null;
  }, [selected, moduli]);

  const saveVertical = useMutation({
    mutationFn: async (verticalKey: string) => {
      if (!companyId) {
        throw new Error("Azienda non identificata");
      }
      if (!puoScegliere) {
        throw new Error("Il settore lo sceglie il titolare o l'amministratore dell'azienda");
      }
      const legacy = toLegacyVertical(verticalKey);
      const { error } = await supabase
        .from("companies")
        .update({
          vertical_key: verticalKey,
          vertical: legacy,
          onboarding_vertical_completed: true,
        })
        .eq("id", companyId);
      if (error) throw new Error(error.message);
      return { verticalKey, legacy };
    },
    onSuccess: async ({ legacy }) => {
      toast.success(t("Settore salvato"));
      await refreshAuth();
      // Catalogo di esempio disponibile per i serramentisti.
      if (legacy === "serramentista") {
        setSavedLegacy(legacy);
        setInstallDialogOpen(true);
      } else {
        entra();
      }
    },
    onError: (err: Error) => {
      captureVelocityError("onboarding.vertical.save", err, { companyId });
      toast.error(t("Errore salvataggio settore"), { description: err.message });
    },
  });

  // Installazione template catalogo (serramenti) — invariata.
  const installCatalog = useMutation({
    mutationFn: async () => {
      if (!companyId || !savedLegacy) {
        throw new Error("Dati azienda mancanti");
      }
      const { data, error } = await supabase.functions.invoke<{
        ok?: boolean;
        categorie_create?: number;
        famiglie_create?: number;
        error?: string;
      }>("installa-template-vertical", {
        body: { company_id: companyId, vertical: savedLegacy },
      });
      if (error) throw new Error(error.message);
      if (!data || data.ok !== true) {
        throw new Error(data?.error ?? "Installazione non riuscita");
      }
      return data;
    },
    onSuccess: (data) => {
      const cats = data.categorie_create ?? 0;
      const fams = data.famiglie_create ?? 0;
      toast.success(t("Catalogo installato"), {
        description: t("{cats} categorie, {fams} famiglie create.", { cats: String(cats ?? ""), fams: String(fams ?? "") }),
      });
      setInstallDialogOpen(false);
      entra();
    },
    onError: (err: Error) => {
      captureVelocityError("onboarding.vertical.install_catalog", err, { companyId });
      toast.error(t("Errore installazione catalogo"), { description: err.message });
    },
  });

  const canSubmit = useMemo(
    () => puoScegliere && selected !== null && !saveVertical.isPending,
    [puoScegliere, selected, saveVertical.isPending],
  );

  if (!puoScegliere) {
    return (
      <div className="min-h-screen bg-muted/30 py-10 px-4">
        <Card className="mx-auto max-w-lg">
          <CardHeader>
            <CardTitle>{t("Il settore lo sceglie l'amministratore")}</CardTitle>
            <CardDescription>
              {t("Il settore principale dell'azienda lo imposta il titolare o l'amministratore. Tu puoi lavorare normalmente: quando lo avranno scelto, lo vedrai applicato.")}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Button onClick={entra}>{t("Vai alla tua area")}</Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl px-1 pt-2 sm:px-4 sm:pt-6">
        <header className="mb-4">
          <h1 className="text-xl font-bold tracking-tight text-[color:var(--testo-titolo)] sm:text-2xl">{t("Di cosa si occupa la tua azienda?")}</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {t("Scegli il lavoro principale: prepariamo gli strumenti adatti. Si cambia quando vuoi dalle impostazioni.")}
          </p>
        </header>

        {isLoading ? (
          <div className={GRIGLIA}>
            {Array.from({ length: 15 }).map((_, i) => (
              <Skeleton key={i} className="h-16 w-full rounded-xl" />
            ))}
          </div>
        ) : isError ? (
          <Card className="border-red-200 dark:border-red-900/40">
            <CardContent className="py-12 text-center">
              <AlertCircle className="h-10 w-10 mx-auto mb-3 text-red-500/70" aria-hidden="true" />
              <p className="text-sm font-medium mb-1">{t("Impossibile caricare i settori")}</p>
              <p className="text-xs text-muted-foreground mb-4">
                {t("Si è verificato un errore nel recupero dei settori. Controlla la connessione e riprova.")}
              </p>
              <Button variant="outline" size="sm" onClick={() => refetch()} className="gap-1.5">
                <Loader2 className={cn("h-3.5 w-3.5", isRefetching && "animate-spin")} aria-hidden="true" /> {t("Riprova")}
              </Button>
            </CardContent>
          </Card>
        ) : verticals.length === 0 ? (
          <Card>
            <CardContent className="py-12 text-center text-sm text-muted-foreground">
              {t("Nessun settore disponibile al momento. Riprova più tardi o contatta il supporto.")}
            </CardContent>
          </Card>
        ) : (
          <div role="radiogroup" aria-label={t("Settore")} className={GRIGLIA}>
            {verticals.map((v, i) => {
              const Icon = ICON_MAP[v.icon ?? ""] ?? Building;
              const isSelected = selected === v.vertical_key;
              return (
                <button
                  key={v.vertical_key}
                  type="button"
                  role="radio"
                  aria-checked={isSelected}
                  tabIndex={isSelected || (!selected && i === 0) ? 0 : -1}
                  onClick={() => setSelected(v.vertical_key)}
                  onKeyDown={(e) => {
                    const passo = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
                    if (!passo) return;
                    e.preventDefault();
                    const j = (i + passo + verticals.length) % verticals.length;
                    setSelected(verticals[j].vertical_key);
                    (e.currentTarget.parentElement?.children[j] as HTMLElement | undefined)?.focus();
                  }}
                  className={cn(
                    "flex h-16 items-center gap-2.5 rounded-xl border bg-card px-3 text-left shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2",
                    isSelected ? "border-primary ring-1 ring-primary" : "hover:border-primary/50",
                  )}
                >
                  <span aria-hidden="true" className={cn("flex h-9 w-9 shrink-0 items-center justify-center rounded-lg", isSelected ? "bg-primary text-primary-foreground" : "bg-muted text-foreground/80")}>
                    {isSelected ? <Check className="h-[18px] w-[18px]" /> : <Icon className="h-[18px] w-[18px]" />}
                  </span>
                  <span className="min-w-0">
                    <span className="line-clamp-2 text-[13px] font-semibold leading-tight sm:line-clamp-1 sm:text-sm">{v.display_name}</span>
                    {v.description && <span className="line-clamp-1 text-xs text-muted-foreground max-sm:hidden" title={v.description}>{v.description}</span>}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {/* Sempre in vista: con quindici settori, da telefono la conferma stava in fondo a sei schermate. */}
        <div className="sticky bottom-0 z-10 -mx-1 mt-3 border-t bg-background/95 px-1 py-3 backdrop-blur lg:static lg:border-0 lg:bg-transparent lg:backdrop-blur-none">
        {selectedModule && !selectedModule.isLoading && (
          <div
            className={cn(
              "mb-3 flex items-start gap-2 text-xs sm:text-sm",
              "text-muted-foreground",
            )}
          >
            <span className="mt-0.5 shrink-0">
              {selectedModule.stato === "attivo" ? (
                <Check className="h-4 w-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
              ) : selectedModule.stato === "coming_soon" ? (
                <Clock className="h-4 w-4 text-blue-600 dark:text-blue-400" aria-hidden="true" />
              ) : (
                <Lock className="h-4 w-4 text-orange-600 dark:text-orange-300" aria-hidden="true" />
              )}
            </span>
            <p className="leading-relaxed">
              {selectedModule.stato === "attivo" && (
                <>
                  <strong>{t("Modulo {nome} incluso nel tuo piano.", { nome: String(selectedModule.modulo.nome ?? "") })}</strong>{" "}
                  {t("Lo strumento dedicato sarà subito disponibile dopo l'accesso.")}
                </>
              )}
              {selectedModule.stato === "bloccato" && (
                <>
                  <strong>{t("Questo settore usa il modulo {nome}", { nome: String(selectedModule.modulo.nome ?? "") })}</strong> (€
                  {selectedModule.modulo.prezzoMensile}{t("/mese, incluso nei piani Pro ed Enterprise). Potrai attivarlo dalla sezione")} <em>{t("Moduli")}</em> {t("dopo l'accesso — il settore resta salvato.")}
                </>
              )}
              {selectedModule.stato === "coming_soon" && (
                <>
                  <strong>{t("Il modulo {nome} è in arrivo.", { nome: String(selectedModule.modulo.nome ?? "") })}</strong> {t("Per ora avrai gli strumenti generali; ti avviseremo al rilascio.")}
                </>
              )}
            </p>
          </div>
        )}

        <footer className="flex items-center justify-end gap-2 sm:gap-3">
          <Button
            variant="ghost"
            onClick={() => {
              setSelected("edili_generaliste");
              saveVertical.mutate("edili_generaliste");
            }}
            disabled={saveVertical.isPending}
            className="h-11 max-sm:flex-1 sm:h-10"
          >
            {t("Salta per ora")}
          </Button>
          <Button
            onClick={() => selected && saveVertical.mutate(selected)}
            disabled={!canSubmit}
            className="h-11 max-sm:flex-1 sm:h-10"
          >
            {saveVertical.isPending ? (
              <>
                <Loader2 className="h-4 w-4 mr-2 animate-spin" aria-hidden="true" />
                {t("Salvataggio…")}
              </>
            ) : (
              t("Conferma settore")
            )}
          </Button>
        </footer>
        </div>

      {/* Dialog post-save: proposta installazione catalogo serramenti */}
      <Dialog
        open={installDialogOpen}
        onOpenChange={(open) => {
          if (installCatalog.isPending || open) return;
          // Il settore è già salvato: chiudere vuol dire partire da zero, non restare fermi qui.
          setInstallDialogOpen(false);
          entra();
        }}
      >
        <DialogContent className="w-[96vw] sm:w-full sm:max-w-md max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-base sm:text-lg">{t("Installa il catalogo di esempio")}</DialogTitle>
            <DialogDescription className="text-xs sm:text-sm">
              {t("Vuoi installare il catalogo di esempio serramenti? Troverai 11 categorie e oltre 30 famiglie (finestre, porte finestre, scorrevoli, persiane, tapparelle, zanzariere…) già strutturate con assi e varianti —")} <strong>{t("senza prezzi")}</strong>{t(". Potrai modificarlo liberamente.")}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="flex flex-col-reverse gap-2 sm:flex-row sm:gap-2">
            <Button
              variant="ghost"
              onClick={() => {
                setInstallDialogOpen(false);
                entra();
              }}
              disabled={installCatalog.isPending}
              className="h-10 w-full sm:w-auto"
            >
              {t("Parti da zero")}
            </Button>
            <Button
              onClick={() => installCatalog.mutate()}
              disabled={installCatalog.isPending}
              className="h-10 w-full sm:w-auto"
            >
              {installCatalog.isPending ? (
                <>
                  <Loader2 className="h-4 w-4 mr-2 animate-spin" aria-hidden="true" />
                  {t("Installazione…")}
                </>
              ) : (
                t("Installa catalogo")
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
