/**
 * Il menu delle impostazioni (25/12/2026): cinque gruppi che si aprono sul posto, quello della pagina aperta già aperto,
 * e la ricerca in cima. Dove il menu è un pannello a scomparsa o è ridotto alle icone la ricerca sta in testata
 * (`SettingsSearch`): in vista ce n'è sempre una sola.
 */
import { useEffect, useId, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { ArrowLeft, ChevronDown, Settings } from "lucide-react";
import { useSidebar } from "@/components/ui/sidebar";
import { VOCE_MENU, VOCE_MENU_ATTIVA } from "@/components/layouts/stileMenu";
import { CampoRicercaImpostazioni } from "@/components/impostazioni/CampoRicercaImpostazioni";
import { RisultatiImpostazioni } from "@/components/impostazioni/RisultatiImpostazioni";
import { useCosaManca } from "@/hooks/useCosaManca";
import { useGruppiImpostazioni } from "@/hooks/useGruppiImpostazioni";
import { useVociImpostazioni } from "@/hooks/useVociImpostazioni";
import { sezioneDaPercorso } from "@/lib/impostazioni/gruppiImpostazioni";
import { iconaDelGruppo } from "@/lib/impostazioni/iconeImpostazioni";
import { cercaImpostazioni } from "@/lib/impostazioni/indiceImpostazioni";
import { voceAperta } from "@/lib/impostazioni/navigazioneImpostazioni";
import { CAMPO_RICERCA_MENU, tastoRicerca } from "@/lib/impostazioni/tastoRicerca";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { cn } from "@/lib/utils";

const RIGA = cn(VOCE_MENU, "h-9 w-full gap-2.5 text-left [&>svg]:h-4 [&>svg]:w-4 [&>svg]:shrink-0");
const FUOCO = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary";

export function MenuImpostazioni() {
  const t = useT();
  const id = useId();
  const { pathname } = useLocation();
  const { state, isMobile: aPannello, setOpen } = useSidebar();
  const gruppi = useGruppiImpostazioni();
  const { mancano } = useCosaManca(gruppi);
  const [domanda, setDomanda] = useState("");
  const { voci } = useVociImpostazioni(domanda.trim() !== "");
  const risultati = domanda.trim() ? cercaImpostazioni(voci, domanda) : [];

  // Il gruppo della pagina aperta è aperto; cambiando pagina si apre il suo, e quello che l'utente apre a mano resta.
  const suo = gruppi.find((g) => g.items.some((v) => voceAperta(v, pathname)))?.label ?? "";
  const [ultimo, setUltimo] = useState(suo);
  const [aperto, setAperto] = useState(suo);
  if (suo !== ultimo) { setUltimo(suo); setAperto(suo); }

  const ridotto = state === "collapsed" && !aPannello;
  // ⌘K porta alla casella del menu, quando c'è; altrimenti ci pensa la ricerca della testata.
  const conRicerca = !aPannello && !ridotto;
  useEffect(() => {
    if (!conRicerca) return;
    const tasto = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== "k" || !(e.metaKey || e.ctrlKey)) return;
      e.preventDefault();
      const campo = document.getElementById(CAMPO_RICERCA_MENU) as HTMLInputElement | null;
      campo?.focus();
      campo?.select();
    };
    document.addEventListener("keydown", tasto);
    return () => document.removeEventListener("keydown", tasto);
  }, [conRicerca]);

  const panoramica = sezioneDaPercorso(pathname) === null;
  if (ridotto) return (
    <nav aria-label={t("Impostazioni")} className="settings-sidebar flex flex-col items-center gap-1 py-3">
      <Link to="/azienda/attivita" title={t("Torna indietro")} aria-label={t("Torna indietro")} className={cn(VOCE_MENU, FUOCO, "h-8 w-8 justify-center px-0")}><ArrowLeft className="h-4 w-4 shrink-0" /></Link>
      <Link to="/azienda/impostazioni" title={t("Panoramica")} aria-label={t("Panoramica")} className={cn(VOCE_MENU, FUOCO, "h-8 w-8 justify-center px-0", panoramica && VOCE_MENU_ATTIVA)}><Settings className="h-4 w-4 shrink-0" /></Link>
      {gruppi.map((g) => {
        const Icona = iconaDelGruppo(g.label);
        return <button key={g.label} type="button" title={t(g.label)} aria-label={t(g.label)} onClick={() => { setAperto(g.label); setOpen(true); }}
          className={cn(VOCE_MENU, FUOCO, "h-8 w-8 justify-center px-0", g.label === suo && VOCE_MENU_ATTIVA)}><Icona className="h-4 w-4 shrink-0" /></button>;
      })}
    </nav>
  );

  return (
    <nav aria-label={t("Impostazioni")} className="settings-sidebar space-y-2 px-3 py-3">
      {/* Uscendo dalle impostazioni si torna sempre ad Attività (richiesta del 25/11/2026). */}
      <Link to="/azienda/attivita" className={cn("flex h-7 items-center gap-2 rounded-md px-2 text-xs text-muted-foreground hover:text-foreground", FUOCO)}>
        <ArrowLeft className="h-3.5 w-3.5" />{t("Torna indietro")}
      </Link>
      <h2 className="px-2 text-base font-semibold">{t("Impostazioni")}</h2>
      {conRicerca && <CampoRicercaImpostazioni id={CAMPO_RICERCA_MENU} valore={domanda} onCambia={setDomanda} primo={risultati[0]?.url} tasto={tastoRicerca()} />}

      {domanda.trim() ? (
        risultati.length > 0
          ? <RisultatiImpostazioni voci={risultati} onScelta={() => setDomanda("")} />
          : <p role="status" className="px-3 py-2 text-[13px] text-muted-foreground">{t("Nessun risultato per \"{testo}\"", { testo: domanda.trim() })}</p>
      ) : (
        <div className="space-y-0.5">
          <Link to="/azienda/impostazioni" aria-current={panoramica ? "page" : undefined} className={cn(RIGA, FUOCO, panoramica && VOCE_MENU_ATTIVA)}><Settings /><span>{t("Panoramica")}</span></Link>
          {gruppi.map((g, i) => {
            const si = aperto === g.label;
            const Icona = iconaDelGruppo(g.label);
            const daSistemare = mancano.some((p) => g.items.some((v) => (v.indirizzi ?? [v.to]).some((a) => sezioneDaPercorso(a) === p.sezione)));
            return (
              <div key={g.label}>
                <button type="button" aria-expanded={si} aria-controls={`${id}-${i}`} onClick={() => setAperto(si ? "" : g.label)} className={cn(RIGA, FUOCO, si && "font-semibold text-foreground")}>
                  <Icona /><span className="truncate">{t(g.label)}</span>
                  {daSistemare && !si && <span role="img" aria-label={t("Qualcosa da sistemare")} title={t("Qualcosa da sistemare")} className="-ml-1 h-2 w-2 shrink-0 rounded-full bg-orange-500" />}
                  <ChevronDown className={cn("-mr-1 ml-auto", si && "rotate-180")} />
                </button>
                <ul id={`${id}-${i}`} hidden={!si} className="mb-1 ml-[19px] border-l pl-2">
                  {g.items.map((v) => {
                    const qui = voceAperta(v, pathname);
                    return <li key={v.to}><Link to={v.to} aria-current={qui ? "page" : undefined}
                      className={cn("flex min-h-8 items-center rounded-md px-2.5 py-1 text-[13px] leading-snug text-muted-foreground hover:bg-muted hover:text-foreground max-xl:min-h-10", FUOCO, qui && "bg-orange-50 font-semibold text-foreground dark:bg-orange-500/15")}>{t(v.label)}</Link></li>;
                  })}
                </ul>
              </div>
            );
          })}
        </div>
      )}
    </nav>
  );
}
