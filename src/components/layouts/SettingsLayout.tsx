import { CollegamentiImpostazioni } from "@/components/impostazioni/CollegamentiImpostazioni";
import { Suspense } from "react";
import "@/styles/impostazioni.css";
import { Outlet, useLocation, useNavigate, Link } from "react-router-dom";
import { SettingsSearch } from "@/components/layouts/SettingsSearch";
import { Settings } from "lucide-react";
import { TestataConSezioni } from "@/components/orders/TestataScheda";
import { Tabs } from "@/components/ui/tabs";
import { WorkspaceTabs } from "@/components/ui/workspace-tabs";
import { useIsMobile } from "@/hooks/use-mobile";
import { usePermissions } from "@/hooks/usePermissions";
import { useStatoPiano } from "@/hooks/useStatoPiano";
import { impostazioneNelPiano, nomiRequisito } from "@/lib/impostazioni/pianoImpostazioni";
import { NonNelPiano } from "@/components/settings/NonNelPiano";
import { isIOS as isIOSNativePlatform } from "@/lib/mobile/platform";
import { cn } from "@/lib/utils";
import {
  gruppoDellaSezione,
  schedaDellaSezione,
  schedeVisibili,
  sezioneDaPercorso,
} from "@/lib/impostazioni/gruppiImpostazioni";
import { titoloDaPercorso } from "@/lib/impostazioni/titoliImpostazioni";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { useAuth } from '@/contexts/AuthContext';
import { useQuery } from '@tanstack/react-query';
import { fetchAuthorizationTeamEntry } from '@/lib/authorization/api';

// Il titolo e la frase di ogni pagina stanno in titoliImpostazioni.ts (con un test che li controlla);
// le pagine con le schede hanno il titolo del loro gruppo.

// v8.6.69 — MOBILE_SETTINGS_GROUPS rimosso: il dropdown "Vai a una sezione"
// che usava questa lista è stato eliminato. La navigazione mobile delle
// impostazioni avviene ora via rotellina nell'header CompanyLayout.

// ─── Layout wrapper per tutte le route /azienda/impostazioni/* ───────────────
export function SettingsLayout() {
  const { pathname } = useLocation();
  const t = useT();
  const naviga = useNavigate();
  const telefono = useIsMobile();
  const permissions = usePermissions();
  const {effectiveCompany,user}=useAuth();
  const teamEntry=useQuery({queryKey:['authorization-team-entry',user?.id,effectiveCompany?.id],
    queryFn:({signal})=>fetchAuthorizationTeamEntry(effectiveCompany!.id,signal),
    enabled:!!user?.id&&!!effectiveCompany?.id&&!permissions.isLoading&&!permissions.isAdmin,staleTime:30_000,retry:1});
  const { stato: piano } = useStatoPiano();
  // Pagine raggruppate (Listino, Modelli preventivi e contratti, Firma e condizioni): titolo
  // del gruppo e schede per passare da una pagina all'altra. Le schede fuori
  // dal piano dell'azienda non compaiono.
  const sezione = sezioneDaPercorso(pathname);
  const gruppo = gruppoDellaSezione(sezione);
  const schede = gruppo
    ? schedeVisibili(gruppo, permissions.isAdmin, permissions).filter((s) => impostazioneNelPiano(s.to, piano))
    : [];
  // Le impostazioni seguono il piano (21/09/2026): una pagina che il piano non
  // comprende non si apre nemmeno dall'indirizzo. Vedi pianoImpostazioni.ts.
  const nelPiano = impostazioneNelPiano(pathname, piano);
  const schedaAttiva = gruppo ? schedaDellaSezione(gruppo, sezione) : null;
  const { title, description } = titoloDaPercorso(pathname);

  // v8.6.71 — Sull'hub (/azienda/impostazioni senza sub-segmento) non mostriamo
  // il back arrow (è la pagina root). Su tutte le sotto-pagine sì.
  const isHubRoot = pathname === "/azienda/impostazioni" || pathname === "/azienda/impostazioni/";
  // La scheda di un utente ha già il suo titolo (il nome) con la freccia che torna alla lista.
  const haTestataPropria = pathname.startsWith("/azienda/impostazioni/utenti/");

  const contenuto = nelPiano ? (
    <Suspense key={pathname} fallback={<p role="status" aria-busy="true">{t("Caricamento della sezione…")}</p>}>
      <Outlet />
      <CollegamentiImpostazioni sezione={sezione} />
    </Suspense>
  ) : (
    <NonNelPiano
      titolo={t(title)}
      serve={nomiRequisito(pathname)}
      puoCambiarePiano={permissions.isAdmin && !isIOSNativePlatform}
    />
  );

  const apriScheda = (sezione: string) => {
    const scheda = schede.find((s) => s.sezione === sezione);
    if (scheda) naviga(scheda.to);
  };
  // Da telefono la testata di tutte le altre pagine (24/12/2026): freccia, titolo, «⋯» e «+» sempre negli stessi punti,
  // e le schede del gruppo nella barra di vetro. I pannelli mandano su il loro «Nuovo…» con `NuovoInTestata`.
  // Su telefono «Modelli preventivi e contratti» non ha le sue schede: quelle pagine si usano da tablet o computer.
  if (telefono) return (
    <div className="settings-workspace eic-workspace eic-pagina flex min-h-full min-w-0 flex-col gap-3">
      {haTestataPropria ? contenuto : (
        <TestataConSezioni pagina titolo={t(title)} icona={Settings}
          indietro={isHubRoot ? undefined : { etichetta: t("Torna a tutte le impostazioni"), onClick: () => naviga("/azienda/impostazioni") }}>
          {schede.length > 1 && gruppo?.id !== "modelli" && (
            <Tabs value={schedaAttiva?.sezione} onValueChange={apriScheda} className="eic-barra-fissa">
              <WorkspaceTabs label={t("Schede di {titolo}", { titolo: t(title) })} selected={schedaAttiva?.sezione ?? ""} onCambia={apriScheda}
                items={schede.map((s) => ({ id: s.sezione, label: t(s.etichetta) }))} />
            </Tabs>
          )}
          <div className="settings-content min-w-0 flex-1">{contenuto}</div>
        </TestataConSezioni>
      )}
    </div>
  );

  return (
    <div className="settings-workspace flex min-w-0 flex-col min-h-full">
      {/* Header contestuale — titolo + descrizione derivati dall'URL corrente. */}
      <div className="border-b bg-background px-4 py-2.5">
        <div className="flex items-start gap-3">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 flex-1 min-w-0">
            <div className="min-w-0">
              <h1 className="text-xl font-semibold tracking-tight break-words">{t(title)}</h1>
              {/* 25/11/2026: anche da computer la frase resta solo per i lettori di schermo, come nelle
                  testate di tutte le altre pagine. */}
              <p className="sr-only">{t(description)}</p>
              {teamEntry.data===true&&<Link className="mt-1 inline-block text-sm text-primary underline" to="/azienda/impostazioni/permessi-team">{t('Permessi del mio team')}</Link>}
            </div>
            {/* v8.6.71 — Search settings: nascosta su mobile (richiesto), resta su desktop */}
            <div className="hidden md:block">
              <SettingsSearch />
            </div>
          </div>
        </div>
        {schede.length > 1 && (
          <nav
            aria-label={t("Schede di {titolo}", { titolo: t(title) })}
            className="mt-2 flex w-fit max-w-full gap-1 overflow-x-auto rounded-xl border bg-card p-1"
          >
            {schede.map((scheda) => {
              const attiva = scheda === schedaAttiva;
              return (
                <Link
                  key={scheda.sezione}
                  to={scheda.to}
                  aria-current={attiva ? "page" : undefined}
                  className={cn(
                    "whitespace-nowrap rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors",
                    attiva
                      ? "border-orange-200 bg-orange-50 text-[color:var(--blu)] dark:border-orange-500/40 dark:bg-orange-500/15 dark:text-white"
                      : "border-transparent text-muted-foreground hover:bg-muted hover:text-foreground",
                  )}
                >
                  {t(scheda.etichetta)}
                </Link>
              );
            })}
          </nav>
        )}
      </div>

      {/* Contenuto della pagina figlia — larghezza piena */}
      <div className="settings-content min-w-0 flex-1 px-4 py-3">
        {contenuto}
      </div>
    </div>
  );
}

export default SettingsLayout;
