/**
 * La pagina iniziale delle Impostazioni (25/12/2026): cosa manca da completare, se manca qualcosa, e tutte le voci nei
 * cinque gruppi del menu. Da computer e tablet sono tutte in vista e la ricerca è quella del menu o della testata; da
 * telefono i gruppi si aprono con un tocco, la ricerca sta in cima e in fondo c'è l'uscita dall'account.
 */
import { Link } from "react-router-dom";
import { createElement, useContext, useEffect, useMemo, useState } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { GRUPPO_AVANZATE, type SettingsNavGroup, type SettingsNavItem } from "@/lib/impostazioni/navigazioneImpostazioni";
import { cercaImpostazioni } from "@/lib/impostazioni/indiceImpostazioni";
import { iconaDelGruppo } from "@/lib/impostazioni/iconeImpostazioni";
import { usePermissions } from "@/hooks/usePermissions";
import { useIsMobile } from "@/hooks/use-mobile";
import { useVociImpostazioni } from "@/hooks/useVociImpostazioni";
import { useGruppiImpostazioni } from "@/hooks/useGruppiImpostazioni";
import { useCosaManca } from "@/hooks/useCosaManca";
import { CosaManca } from "@/components/impostazioni/CosaManca";
import { CampoRicercaImpostazioni } from "@/components/impostazioni/CampoRicercaImpostazioni";
import { RisultatiImpostazioni } from "@/components/impostazioni/RisultatiImpostazioni";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { ChevronDown, Headphones, ListChecks, Loader2, LogOut } from "lucide-react";
import { RIAPRI_GUIDA } from "@/lib/onboarding/primiPassi";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { AssistenzaApp } from "@/lib/navigazione/assistenzaApp";
import { cn } from "@/lib/utils";

// Sezioni NASCOSTE nell'hub mobile: configurazioni avanzate/desktop che sul
// telefono sono solo rumore (si gestiscono da desktop). Le rotte restano
// raggiungibili da desktop e via ricerca/URL diretto — qui le togliamo solo
// dalla griglia mobile.
const HIDDEN_ON_MOBILE = new Set<string>([
  "/azienda/impostazioni/branding",           // White-Label
  "/azienda/impostazioni/stati-ordine",       // Stati ordine
  "/azienda/impostazioni/cartelle-documenti", // Cartelle documenti
  "/azienda/impostazioni/categorie-costi",    // Categorie costi
  "/azienda/impostazioni/fornitori",          // Fornitori
  "/azienda/impostazioni/listino",            // Listino prodotti
  "/azienda/impostazioni/margini",            // Modelli preventivi e contratti · Prezzo e margini
  "/azienda/impostazioni/catalogo-render",    // Catalogo render
  "/azienda/impostazioni/condizioni-firma",   // Firma e condizioni
  "/azienda/impostazioni/finanziamenti",      // Finanziamenti
  "/azienda/impostazioni/integrazioni",       // Integrazioni
  "/azienda/impostazioni/lead-forms",         // Lead Facebook
  "/azienda/impostazioni/ai-memoria",         // AI Personas
  "/azienda/impostazioni/ai-automazioni",     // AI Automazioni
  // Configurazioni da fare una volta, al computer (25/09/2026).
  "/azienda/impostazioni/sedi",               // Sedi
  "/azienda/impostazioni/fatturazione",       // Fatturazione (sistema e provider)
  "/azienda/impostazioni/sopralluoghi",       // Modelli dei sopralluoghi
  // I calendari su telefono si consultano, non si configurano (25/09/2026).
  "/azienda/impostazioni/calendari-lavori",   // Calendari lavori
  "/azienda/impostazioni/rapportini-cantiere",// Rapportini e presenze (si sceglie una volta, al computer)
  "/azienda/impostazioni/modelli-fasi",       // Modelli di fasi (si preparano una volta, al computer)
  "/azienda/impostazioni/modelli-pagamento",  // Modelli di pagamento (si preparano una volta, al computer)
  "/azienda/impostazioni/commesse-generali",  // Tipi di commessa (si accendono una volta, al computer)
  "/azienda/impostazioni/calendari",          // Calendari marketing
]);

/**
 * Una voce è nascosta da telefono se lo è uno qualsiasi dei suoi indirizzi. Le voci con le schede (Listino,
 * Modelli preventivi e contratti, Firma e condizioni) aprono la prima scheda che l'utente può vedere: guardare solo quella
 * lasciava sul telefono «Modelli preventivi e contratti» a chi ha il solo permesso degli Sconti, e lo nascondeva
 * all'amministratore.
 */
const nascostaDaTelefono = (voce: SettingsNavItem): boolean => (voce.indirizzi ?? [voce.to]).some((a) => HIDDEN_ON_MOBILE.has(a));

const SCHEDA = "rounded-2xl border bg-card shadow-sm";
const TITOLO = "font-bold text-[color:var(--testo-titolo)]";
const VOCE = "rounded-md text-[13px] hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary";

function IconaGruppo({ nome }: { nome: string }) {
  return <span aria-hidden="true" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary dark:text-foreground">{createElement(iconaDelGruppo(nome), { className: "h-4 w-4" })}</span>;
}

/** Da telefono un gruppo è una riga che si apre; gli altri restano com'erano. */
function GruppoTelefono({ gruppo }: { gruppo: SettingsNavGroup }) {
  const t = useT();
  const [aperto, setAperto] = useState(false);
  return (
    <section className={cn(SCHEDA, "overflow-hidden")}>
      <h2>
        <button type="button" aria-expanded={aperto} onClick={() => setAperto((v) => !v)} className="flex min-h-14 w-full items-center gap-3 px-4 text-left">
          <IconaGruppo nome={gruppo.label} />
          <span className={cn(TITOLO, "min-w-0 flex-1 text-[15px]")}>{t(gruppo.label)}</span>
          <ChevronDown aria-hidden="true" className={cn("h-4 w-4 shrink-0 text-muted-foreground", aperto && "rotate-180")} />
        </button>
      </h2>
      <ul hidden={!aperto} className="border-t px-2 py-1">
        {gruppo.items.map((v) => <li key={v.to}><Link to={v.to} className={cn(VOCE, "flex min-h-11 items-center px-3 text-sm")}>{t(v.label)}</Link></li>)}
      </ul>
    </section>
  );
}

export default function SettingsMobileHub() {
  const t = useT();
  const { signOut, user, profile } = useAuth();
  const permissions = usePermissions();
  const isMobile = useIsMobile();
  const assistenza = useContext(AssistenzaApp);
  const [logoutOpen, setLogoutOpen] = useState(false);
  const [filtro, setFiltro] = useState("");
  const q = filtro.trim();
  const { voci, vociDaComputer } = useVociImpostazioni(q !== "");
  const apribili = useGruppiImpostazioni();
  const gruppi = useMemo(
    () => (isMobile ? apribili.map((g) => ({ ...g, items: g.items.filter((v) => !nascostaDaTelefono(v)) })).filter((g) => g.items.length > 0) : apribili),
    [apribili, isMobile],
  );
  const { punti, mancano, inAttesa } = useCosaManca(gruppi);
  // Si aspetta un attimo di sapere cosa manca, così la riga in cima non sposta l'elenco sotto il dito; non oltre un secondo.
  const [scaduta, setScaduta] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setScaduta(true), 1000);
    return () => window.clearTimeout(timer);
  }, []);

  // Cosa si vede nei risultati: le voci che il telefono mostra.
  const risultati = useMemo(() => {
    if (!q) return [];
    const mostrate = new Set(gruppi.flatMap((g) => g.items.map((i) => i.to)));
    return cercaImpostazioni(voci, q).filter((v) => !isMobile || v.madre === null || mostrate.has(v.madre));
  }, [q, voci, isMobile, gruppi]);
  // Niente da mostrare qui, ma da computer sì: meglio dirlo che far credere che l'impostazione non ci sia.
  const soloDaComputer = Boolean(q) && risultati.length === 0 && cercaImpostazioni(vociDaComputer, q).length > 0;

  if (permissions.isLoading || (inAttesa && !scaduta)) {
    return <div role="status" className="flex items-center gap-2 py-8 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />{t("Caricamento impostazioni…")}</div>;
  }

  const colonne = gruppi.filter((g) => g.label !== GRUPPO_AVANZATE);
  const avanzate = gruppi.find((g) => g.label === GRUPPO_AVANZATE);
  return (
    <div className="space-y-3 pb-4">
      {isMobile && <CampoRicercaImpostazioni comodo valore={filtro} onCambia={setFiltro} primo={risultati[0]?.url} />}

      {q && (risultati.length === 0 ? (
        <p role="status" className="px-1 text-sm text-muted-foreground">
          {soloDaComputer
            ? t("Le impostazioni per «{q}» si cambiano da computer o tablet.", { q })
            : t("Nessuna impostazione trovata per «{q}». Prova con un'altra parola, per esempio «password» o «logo».", { q })}
        </p>
      ) : <div className={cn(SCHEDA, "p-2")}><RisultatiImpostazioni comodi voci={risultati} /></div>)}

      {!q && <CosaManca mancano={mancano} totale={punti.length} telefono={isMobile} />}

      {!q && isMobile && gruppi.map((g) => <GruppoTelefono key={g.label} gruppo={g} />)}

      {!q && !isMobile && <>
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
          {colonne.map((g) => (
            <section key={g.label} className={cn(SCHEDA, "p-4")}>
              <h2 className="flex items-center gap-2.5"><IconaGruppo nome={g.label} /><span className={cn(TITOLO, "text-sm")}>{t(g.label)}</span></h2>
              <ul className="mt-2">
                {g.items.map((v) => <li key={v.to}><Link to={v.to} className={cn(VOCE, "-mx-2 flex min-h-8 items-center px-2 py-1 max-xl:min-h-10")}>{t(v.label)}</Link></li>)}
              </ul>
            </section>
          ))}
        </div>
        {avanzate && (
          <section className={cn(SCHEDA, "flex items-center gap-4 px-4 py-3 max-lg:flex-col max-lg:items-start max-lg:gap-2")}>
            <h2 className="flex shrink-0 items-center gap-2.5"><IconaGruppo nome={avanzate.label} /><span className={cn(TITOLO, "text-sm")}>{t(avanzate.label)}</span></h2>
            <ul className="flex min-w-0 flex-wrap max-lg:-mx-2">
              {avanzate.items.map((v) => <li key={v.to}><Link to={v.to} className={cn(VOCE, "flex min-h-8 items-center px-2 max-xl:min-h-10")}>{t(v.label)}</Link></li>)}
            </ul>
          </section>
        )}
      </>}

      {/* La guida chiusa si ritrova qui. */}
      {!q && permissions.isAdmin && (
        <Link to={RIAPRI_GUIDA} className={cn(SCHEDA, "flex min-h-11 items-center gap-3 px-4 py-2 text-sm hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary")}>
          <ListChecks aria-hidden="true" className="h-4 w-4 shrink-0 text-muted-foreground" />
          <span className="min-w-0"><span className="font-medium">{t("Primi passi")}</span> <span className="text-xs text-muted-foreground">{t("Riapri la guida per cominciare")}</span></span>
        </Link>
      )}

      {/* Da telefono l'assistenza si chiede da qui; da tablet in su ha il suo pulsante in testata. */}
      {!q && isMobile && assistenza && (
        <button type="button" onClick={assistenza.apri} className={cn(SCHEDA, "flex min-h-14 w-full items-center gap-3 px-4 py-2 text-start text-sm active:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary")}>
          <Headphones aria-hidden="true" className="h-4 w-4 shrink-0 text-muted-foreground" />
          <span className="min-w-0 flex-1"><span className="block font-medium">{t("Assistenza")}</span><span className="block text-xs text-muted-foreground">{t("Scrivi o chiama Edilizia in Cloud")}</span></span>
          {assistenza.daLeggere > 0 && <span className="grid h-5 min-w-5 place-items-center rounded-full bg-destructive px-1 text-xs font-semibold text-destructive-foreground">{assistenza.daLeggere}</span>}
        </button>
      )}

      {/* Da telefono è l'unico punto da cui uscire: il menu con l'utente c'è solo da tablet in su. */}
      <section aria-label={t("Account corrente")} className={cn(SCHEDA, "flex items-center gap-3 px-4 py-2 md:pr-20")}>
        <div aria-hidden="true" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary dark:text-foreground">
          {(profile?.first_name?.[0] ?? "") + (profile?.last_name?.[0] ?? "") || user?.email?.[0]?.toUpperCase() || "?"}
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium">{profile?.first_name ? `${profile.first_name} ${profile.last_name ?? ""}`.trim() : t("Utente")}</p>
          <p className="truncate text-xs text-muted-foreground">{user?.email}</p>
        </div>
        <button type="button" onClick={() => setLogoutOpen(true)} className="flex min-h-11 shrink-0 items-center gap-2 rounded-md px-2 text-sm font-medium text-destructive hover:bg-muted">
          <LogOut className="h-4 w-4" aria-hidden="true" />{t("Esci dall'account")}
        </button>
      </section>

      {/* Dialog conferma logout */}
      <AlertDialog open={logoutOpen} onOpenChange={setLogoutOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("Uscire dall'account?")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("Verrai disconnesso e dovrai inserire di nuovo le credenziali per tornare.")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("Annulla")}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => { void signOut(); }}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {t("Esci")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
