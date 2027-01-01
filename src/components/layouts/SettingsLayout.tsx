import { CollegamentiImpostazioni } from "@/components/impostazioni/CollegamentiImpostazioni";
import { Suspense } from "react";
import "@/styles/impostazioni.css";
import { Link, Outlet, useLocation, useNavigate } from "react-router-dom";
import { SettingsSearch } from "@/components/layouts/SettingsSearch";
import { Settings } from "lucide-react";
import { useSidebarFacoltativa } from "@/components/ui/sidebar";
import { TestataConSezioni } from "@/components/orders/TestataScheda";
import { useIsMobile } from "@/hooks/use-mobile";
import { cn } from "@/lib/utils";
import { usePermissions } from "@/hooks/usePermissions";
import { useStatoPiano } from "@/hooks/useStatoPiano";
import { impostazioneNelPiano, nomiRequisito } from "@/lib/impostazioni/pianoImpostazioni";
import { NonNelPiano } from "@/components/settings/NonNelPiano";
import { isIOS as isIOSNativePlatform } from "@/lib/mobile/platform";
import { BarraGruppo } from "@/components/impostazioni/BarraImpostazioni";
import { iconaDellaSezione } from "@/lib/impostazioni/iconeImpostazioni";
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
  // Una ricerca sola: col menu di sinistra in vista è la sua, altrimenti (tablet, menu ridotto) sta in testata.
  const barra = useSidebarFacoltativa();
  const ricercaNelMenu = Boolean(barra && !barra.isMobile && barra.state === "expanded");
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

  // Da telefono la testata di tutte le altre pagine (24/12/2026): freccia, titolo, «⋯» e «+» sempre negli stessi punti.
  // I pannelli mandano su il loro «Nuovo…» con `NuovoInTestata`. Le schede del gruppo non ci sono: del Listino da
  // telefono si apre solo «Kit e pacchetti» (le altre due rimandavano alle Impostazioni) e «Modelli preventivi e
  // contratti» si usa da tablet o computer. Quindi il titolo è quello della pagina, non del gruppo.
  // Un albero solo per telefono e computer: girando il telefono (o aprendo un pieghevole) la pagina resta la stessa e non
  // si perde ciò che si stava scrivendo. Con due alberi separati il modulo ripartiva dai dati salvati (01/01/2027).
  const pagina = <div className={cn("settings-content min-w-0 flex-1", !telefono && "space-y-3")}>{contenuto}</div>;
  // Da computer e tablet la testata di tutte le altre pagine (25/12/2026): icona, titolo, comandi della pagina e, dove il
  // menu non è in vista, la ricerca all'estrema destra. La fascia bianca squadrata di prima non c'è più.
  return (
    <div className="settings-workspace eic-workspace eic-pagina flex min-h-full min-w-0 flex-col gap-3">
      {telefono && haTestataPropria ? contenuto : (
        <TestataConSezioni pagina
          titolo={t(telefono && gruppo?.id === "listino" && schedaAttiva ? schedaAttiva.etichetta : title)}
          icona={telefono ? Settings : iconaDellaSezione(sezione)}
          indietro={isHubRoot ? undefined : { etichetta: t("Torna a tutte le impostazioni"), onClick: () => naviga("/azienda/impostazioni") }}
          inFondo={ricercaNelMenu ? undefined : <SettingsSearch />}>
          {!telefono && <p className="sr-only">{t(description)}</p>}
          {!telefono && teamEntry.data===true&&<Link className="mb-2 inline-block text-sm text-primary underline" to="/azienda/impostazioni/permessi-team">{t('Permessi del mio team')}</Link>}
          {schede.length > 1
            ? <BarraGruppo nascosta={telefono} label={t("Schede di {titolo}", { titolo: t(title) })} voci={schede.map((s) => ({ to: s.to, label: t(s.etichetta), attiva: s === schedaAttiva }))}>{pagina}</BarraGruppo>
            : pagina}
        </TestataConSezioni>
      )}
    </div>
  );
}

export default SettingsLayout;
