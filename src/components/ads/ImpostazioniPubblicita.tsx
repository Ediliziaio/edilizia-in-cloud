/**
 * Le impostazioni della Pubblicità (25/12/2026): cosa è collegato, quanto si può spendere al massimo, il collegamento col sito.
 * Prima erano quattro riquadri colorati uno dentro l'altro, con parole come «Spend Guard», «Cap» e «Conversions API».
 */
import { useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { Loader2, Search, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { StatoPill } from "@/components/orders/TabellaCommessa";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { useAdAutomationRules } from "@/hooks/useAdAutomationRules";
import { useAdSpendGuard, type AdSpendGuardConfig } from "@/hooks/useAdSpendGuard";
import { useMetaPixelConfig } from "@/hooks/useMetaPixelConfig";
import { supabase } from "@/integrations/supabase/client";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import { messaggioErrore } from "@/lib/messaggioErrore";

const COLLEGA = "/azienda/impostazioni/lead-forms";
const LINK = "h-8 px-3 text-xs";

function Sezione({ id, titolo, aiuto, a_destra, children }: { id?: string; titolo: string; aiuto: string; a_destra?: ReactNode; children: ReactNode }) {
  return (
    <section id={id} aria-label={titolo} className="rounded-xl border bg-card px-4 py-3 text-sm sm:px-5 sm:py-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0"><h2 className="font-semibold">{titolo}</h2><p className="mt-0.5 max-w-2xl text-xs text-muted-foreground">{aiuto}</p></div>
        {a_destra}
      </div>
      <div className="mt-3">{children}</div>
    </section>
  );
}

function NonLetto({ testo, onRiprova }: { testo: string; onRiprova: () => void }) {
  const t = useT();
  return <div role="alert" className="flex flex-wrap items-center gap-2 text-sm"><span className="font-medium text-red-700 dark:text-red-300">{testo}</span><Button size="sm" variant="outline" className={LINK} onClick={onRiprova}>{t("Riprova")}</Button></div>;
}

export interface StatoCollegamenti {
  facebook: "si" | "scaduto" | "no";
  /** Nome del conto scelto; `null` se manca o ce n'è più di uno. */
  conto: string | null;
  contiTrovati: number;
  pagine: string[];
  google: { collegato: boolean; numeroCliente: string | null; daRicollegare?: boolean; inAttesa?: boolean; nonLetto?: boolean; riprova?: () => void };
  integrationId?: string;
  inAttesa?: boolean;
  nonLetto?: boolean;
  riprova: () => void;
}

function Collegamenti({ s, onScegliConto }: { s: StatoCollegamenti; onScegliConto?: () => void }) {
  const t = useT();
  const scegli = onScegliConto && s.facebook === "si" ? { etichetta: t("Scegli"), onClick: onScegliConto } : { etichetta: t("Scegli"), to: COLLEGA };
  const righe: { nome: string; ok: boolean; stato: string; dettaglio: string; azione?: { etichetta: string; to?: string; onClick?: () => void } }[] = [
    { nome: t("Facebook e Instagram"), ok: s.facebook === "si", stato: s.facebook === "si" ? t("Collegato") : s.facebook === "scaduto" ? t("Scaduto") : t("Non collegato"),
      dettaglio: t("Serve per creare le campagne e leggere quanto spendono."), azione: { etichetta: s.facebook === "si" ? t("Vedi") : s.facebook === "scaduto" ? t("Ricollega") : t("Collega"), to: COLLEGA } },
    { nome: t("Conto pubblicitario"), ok: !!s.conto, stato: s.conto ? t("Scelto") : t("Da scegliere"),
      dettaglio: s.conto ?? (s.contiTrovati ? t("{n} conti trovati: scegli quello della tua azienda.", { n: s.contiTrovati }) : t("È quello da cui Facebook prende i soldi.")), azione: s.conto ? { ...scegli, etichetta: t("Cambia") } : scegli },
    { nome: t("Pagina Facebook"), ok: s.pagine.length > 0, stato: s.pagine.length ? t("Collegata") : t("Manca"), dettaglio: s.pagine.join(", ") || t("Gli annunci escono a nome della tua pagina."), azione: s.pagine.length ? undefined : scegli },
    s.google.nonLetto
      ? { nome: t("Google Ads"), ok: false, stato: t("Non disponibile"), dettaglio: t("Non riesco a controllare i collegamenti."), azione: { etichetta: t("Riprova"), onClick: s.google.riprova } }
      : s.google.inAttesa
      ? { nome: t("Google Ads"), ok: false, stato: t("Verifica in corso"), dettaglio: t("Carico i collegamenti…") }
      : s.google.daRicollegare
      ? { nome: t("Google Ads"), ok: false, stato: t("Non collegato"), dettaglio: t("Ricollega"), azione: { etichetta: t("Ricollega"), to: "/azienda/impostazioni/integrazioni" } }
      : { nome: t("Google Ads"), ok: s.google.collegato && !!s.google.numeroCliente,
          stato: !s.google.collegato ? t("Facoltativo") : s.google.numeroCliente ? t("Collegato") : t("Da scegliere"),
          dettaglio: s.google.numeroCliente ? t("Conto numero {n}", { n: s.google.numeroCliente }) : s.google.collegato ? t("Scegli il conto pubblicitario") : t("Serve solo se fai pubblicità anche su Google."),
          azione: { etichetta: s.google.collegato ? t("Vedi") : t("Collega"), to: "/azienda/impostazioni/integrazioni" } },
  ];
  return (
    <Sezione titolo={t("Collegamenti")} aiuto={t("I primi tre servono per creare una campagna su Facebook e Instagram.")}>
      {s.nonLetto ? <NonLetto testo={t("Non riesco a controllare i collegamenti.")} onRiprova={s.riprova} />
        : s.inAttesa ? <div role="status" className="h-32 animate-pulse rounded-lg bg-muted/50"><span className="sr-only">{t("Carico i collegamenti…")}</span></div>
          : <ul className="-my-2 divide-y">{righe.map((r) => (
            <li key={r.nome} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
              <div className="min-w-0 flex-1"><p className="font-medium">{r.nome}</p><p className="truncate text-xs text-muted-foreground" title={r.dettaglio}>{r.dettaglio}</p></div>
              <StatoPill tono={r.ok ? "verde" : r.stato === t("Facoltativo") ? "grigio" : "ambra"}>{r.stato}</StatoPill>
              <div className="w-24 text-right">{r.azione && (r.azione.to
                ? <Button asChild size="sm" variant="outline" className={LINK}><Link to={r.azione.to} aria-label={`${r.azione.etichetta}: ${r.nome}`}>{r.azione.etichetta}</Link></Button>
                : <Button size="sm" variant="outline" className={LINK} aria-label={`${r.azione.etichetta}: ${r.nome}`} onClick={r.azione.onClick}>{r.azione.etichetta}</Button>)}</div>
            </li>
          ))}</ul>}
    </Sezione>
  );
}

const CAMPI_LIMITE = ["monthly_cap_cents", "daily_cap_cents", "campaign_approval_threshold_cents"] as const;

function Limiti({ companyId, puoCambiare }: { companyId?: string; puoCambiare: boolean }) {
  const t = useT();
  const { config, isLoading, isError, riprova, update, isUpdating } = useAdSpendGuard(companyId);
  // Solo ciò che si è toccato: il resto resta quello salvato, anche se arriva dopo.
  const [mod, setMod] = useState<Partial<AdSpendGuardConfig>>({});
  const v = { ...config, ...mod }, cambiato = Object.keys(mod).length > 0;
  const set = <K extends keyof AdSpendGuardConfig>(k: K, x: AdSpendGuardConfig[K]) => setMod((p) => ({ ...p, [k]: x }));
  const salva = async () => {
    // L'errore lo mostra già il gancio: qui si tengono i valori scritti.
    try {
      await update({
        monthly_cap_cents: v.monthly_cap_cents, daily_cap_cents: v.daily_cap_cents, campaign_approval_threshold_cents: v.campaign_approval_threshold_cents,
        alert_threshold_pct: v.alert_threshold_pct, autopause_on_daily_cap: v.autopause_on_daily_cap, autopause_on_monthly_cap: v.autopause_on_monthly_cap,
        alert_email: v.alert_email, is_active: v.is_active,
      });
      setMod({});
    } catch { /* già detto */ }
  };
  const testi: Record<(typeof CAMPI_LIMITE)[number], { nome: string; aiuto: string }> = {
    monthly_cap_cents: { nome: t("Al massimo in un mese"), aiuto: t("La somma di tutte le campagne.") },
    daily_cap_cents: { nome: t("Al massimo in un giorno"), aiuto: t("La somma di tutte le campagne.") },
    campaign_approval_threshold_cents: { nome: t("Ok del titolare sopra"), aiuto: t("Al giorno, per una campagna. Con 0 non serve mai.") },
  };
  return (
    <Sezione titolo={t("Limiti di spesa")} aiuto={t("Se vengono superati, le campagne si mettono in pausa da sole. Il controllo passa a intervalli: qualche euro in più può scappare.")}>
      {isError ? <NonLetto testo={t("I limiti non si sono caricati.")} onRiprova={riprova} /> : <fieldset disabled={!puoCambiare || isLoading || isUpdating} className="space-y-4">
        {!puoCambiare && <p className="text-xs text-muted-foreground">{t("Li cambia solo il titolare.")}</p>}
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {CAMPI_LIMITE.map((k) => <label key={k} className="space-y-1"><span className="block text-xs font-medium">{testi[k].nome}</span>
            <span className="flex items-center gap-2"><Input type="number" inputMode="numeric" min={0} step={k === "monthly_cap_cents" ? 50 : 5} value={v[k] / 100} onChange={(e) => set(k, Math.round(Math.max(0, Number(e.target.value || 0)) * 100))} />€</span>
            <span className="block text-xs text-muted-foreground">{testi[k].aiuto}</span></label>)}
          <label className="space-y-1"><span className="block text-xs font-medium">{t("Avvisami quando arrivo al")}</span>
            <span className="flex items-center gap-2"><Input type="number" inputMode="numeric" min={0} max={100} value={v.alert_threshold_pct} onChange={(e) => set("alert_threshold_pct", Math.max(0, Math.min(100, Number(e.target.value || 0))))} />%</span>
            <span className="block text-xs text-muted-foreground">{t("Del limite del mese, con un'email.")}</span></label>
        </div>
        <div className="space-y-2">
          {([["autopause_on_monthly_cap", t("Metti in pausa se supero il limite del mese")], ["autopause_on_daily_cap", t("Metti in pausa se supero il limite del giorno")]] as const).map(([k, nome]) =>
            <label key={k} className="flex items-center gap-3"><Switch checked={v[k]} onCheckedChange={(x) => set(k, x)} disabled={!puoCambiare} aria-label={nome} />{nome}</label>)}
          {(!v.autopause_on_monthly_cap || !v.autopause_on_daily_cap) && <p className="text-xs font-medium text-orange-800 dark:text-orange-300">{t("Con la pausa spenta il limite avvisa soltanto: la spesa continua.")}</p>}
        </div>
        <label className="block max-w-sm space-y-1"><span className="block text-xs font-medium">{t("Email per gli avvisi")}</span>
          <Input type="email" value={v.alert_email ?? ""} onChange={(e) => set("alert_email", e.target.value || null)} placeholder={t("Se la lasci vuota, scriviamo al titolare")} /></label>
        {config.last_autopause_at && <p className="text-xs text-muted-foreground">{t("Ultima pausa automatica: {quando}.", { quando: new Date(config.last_autopause_at).toLocaleString(intlCampo(), { dateStyle: "medium", timeStyle: "short" }) })} {config.last_autopause_reason}</p>}
        {cambiato && <div className="flex justify-end gap-2 border-t pt-3">
          <Button variant="outline" size="sm" onClick={() => setMod({})}>{t("Annulla")}</Button>
          <Button size="sm" onClick={() => void salva()}>{isUpdating && <Loader2 className="h-3 w-3 animate-spin" />}{t("Salva i limiti")}</Button>
        </div>}
      </fieldset>}
    </Sezione>
  );
}

interface PixelTrovato { id: string; name: string; last_fired_time: string | null }

function CollegamentoSito({ companyId, integrationId, puoCambiare }: { companyId?: string; integrationId?: string; puoCambiare: boolean }) {
  const t = useT();
  const { config, isLoading, isError, riprova, save, isSaving } = useMetaPixelConfig(companyId);
  const [aperto, setAperto] = useState(false);
  const [trovati, setTrovati] = useState<PixelTrovato[] | null>(null);
  const [cerco, setCerco] = useState(false);
  const [codice, setCodice] = useState<string | null>(null);
  const [nome, setNome] = useState<string | null>(null);
  const [chiave, setChiave] = useState("");
  const [errore, setErrore] = useState("");
  const [codiceProva, setCodiceProva] = useState("");
  const [provo, setProvo] = useState(false);
  const messo = !!config?.pixel_id;
  const riceve = !!(config?.last_event_at || (config?.pixel_events_last_24h ?? 0) > 0 || (config?.capi_events_last_24h ?? 0) > 0);
  const id = codice ?? config?.pixel_id ?? "";

  const cerca = async () => {
    if (!companyId || !integrationId) { toast.error(t("Collega prima Facebook")); return; }
    setCerco(true);
    try {
      const { data, error } = await supabase.functions.invoke<{ pixels?: PixelTrovato[]; needs_account?: boolean; error?: string }>("meta-api-proxy", { body: { action: "list-pixels", company_id: companyId, integration_id: integrationId } });
      if (error) throw error;
      if (data?.error) throw new Error(data.error);
      if (data?.needs_account) { toast.error(t("Scegli prima il conto pubblicitario")); return; }
      setTrovati(data?.pixels ?? []);
    } catch (e) { toast.error(t("La ricerca non è riuscita"), { description: messaggioErrore(e) }); } finally { setCerco(false); }
  };
  const salva = async () => {
    if (!/^\d{10,20}$/.test(id.trim())) { setErrore(t("Il codice è fatto solo di cifre, da 10 a 20.")); return; }
    try {
      await save({ pixel_id: id.trim(), pixel_name: (nome ?? config?.pixel_name ?? "").trim() || undefined, capi_token: chiave.trim() || undefined });
      setChiave(""); setCodice(null); setNome(null); setAperto(false);
    } catch { /* lo dice il gancio */ }
  };
  // Con il codice di prova Facebook tiene l'evento fuori dai dati veri; la funzione accetta solo quello.
  const prova = async () => {
    if (!companyId || !codiceProva.trim()) return;
    setProvo(true);
    try {
      const { data, error } = await supabase.functions.invoke("meta-capi-send-event", { body: {
        company_id: companyId, event_name: "Lead", event_id: `test-${crypto.randomUUID()}`, test_event_code: codiceProva.trim(), action_source: "system_generated",
        user_data: { email: "test@ediliziaincloud.it", phone: "+39 320 0000000", first_name: "Test", last_name: "EiC", city: "Udine", country: "it" },
        custom_data: { content_name: "Test CAPI Edilizia in Cloud" },
      } });
      if (error) throw error;
      if (!data?.success) throw new Error(data?.detail ?? data?.error ?? t("Invio non riuscito"));
      toast.success(t("Prova inviata"), { description: t("La trovi su Facebook, in Gestione eventi, scheda «Eventi di test».") });
    } catch (e) { toast.error(t("La prova non è arrivata"), { description: messaggioErrore(e) }); } finally { setProvo(false); }
  };

  return (
    <Sezione id="pixel-config" titolo={t("Pixel: il collegamento col tuo sito")} aiuto={t("Dice a Facebook chi apre il tuo sito dopo aver visto l'annuncio, così lo mostra alle persone giuste. Serve per le campagne che portano al sito.")}
      a_destra={!isLoading && !isError && <StatoPill tono={messo && riceve ? "verde" : "ambra"}>{!messo ? t("Da collegare") : riceve ? t("Funziona") : t("Mai ricevuto niente")}</StatoPill>}>
      {isError ? <NonLetto testo={t("Il collegamento col sito non si è caricato.")} onRiprova={riprova} />
        : isLoading ? <div role="status" className="h-16 animate-pulse rounded-lg bg-muted/50"><span className="sr-only">{t("Carico…")}</span></div> : <div className="space-y-4">
          {messo && <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <span>{config?.pixel_name || t("Codice")} <span className="tabular-nums text-muted-foreground">{config?.pixel_id}</span></span>
            <span className="text-muted-foreground">{config?.last_event_at ? t("Ultimo segnale: {quando}", { quando: new Date(config.last_event_at).toLocaleString(intlCampo(), { dateStyle: "medium", timeStyle: "short" }) }) : t("Apri il tuo sito dal telefono: entro qualche minuto deve arrivare il primo segnale.")}</span>
            {puoCambiare && <Button size="sm" variant="outline" className={`${LINK} ml-auto`} aria-expanded={aperto} onClick={() => setAperto((x) => !x)}>{aperto ? t("Chiudi") : t("Cambia")}</Button>}
          </div>}
          {!puoCambiare && !messo && <p className="text-xs text-muted-foreground">{t("Lo collega il titolare.")}</p>}
          {puoCambiare && (!messo || aperto) && <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-3">
              <Button size="sm" variant="outline" className={`${LINK} gap-1.5`} disabled={cerco} onClick={() => void cerca()}>{cerco ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Search className="h-3.5 w-3.5" />}{t("Cercalo su Facebook")}</Button>
              <span className="text-xs text-muted-foreground">{t("Così non devi copiare niente.")}</span>
            </div>
            {trovati && (trovati.length ? <ul className="divide-y">{trovati.map((p) => <li key={p.id} className="flex items-center gap-3 py-2">
              <span className="min-w-0 flex-1 truncate">{p.name} <span className="tabular-nums text-muted-foreground">{p.id}</span></span>
              <span className="text-xs text-muted-foreground">{p.last_fired_time ? t("già in uso") : t("mai usato")}</span>
              <Button size="sm" variant="outline" className={LINK} aria-pressed={id === p.id} onClick={() => { setCodice(p.id); setNome(p.name); setErrore(""); }}>{id === p.id ? t("Scelto") : t("Scegli")}</Button>
            </li>)}</ul> : <p className="text-xs text-muted-foreground">{t("Non ce n'è nessuno sul conto pubblicitario. Si crea da Facebook, in Gestione eventi.")}</p>)}
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="space-y-1"><span className="block text-xs font-medium">{t("Codice del Pixel")}</span>
                <Input inputMode="numeric" value={id} onChange={(e) => { setCodice(e.target.value.replace(/\D/g, "")); setErrore(""); }} placeholder="1234567890123456" aria-invalid={!!errore} />
                {errore && <span role="alert" className="block text-xs text-red-700 dark:text-red-300">{errore}</span>}</label>
              <label className="space-y-1"><span className="block text-xs font-medium">{t("Chiave per i risultati (facoltativa)")}</span>
                <Input type="password" autoComplete="off" value={chiave} onChange={(e) => setChiave(e.target.value)} placeholder={messo ? t("Lascia vuoto per tenere quella salvata") : ""} />
                <span className="block text-xs text-muted-foreground">{t("Si genera in Gestione eventi, Impostazioni. Fa sapere a Facebook quali contatti sono diventati lavori. La salviamo cifrata.")}</span></label>
            </div>
            <Button size="sm" disabled={isSaving || !id.trim()} onClick={() => void salva()}>{isSaving && <Loader2 className="h-3 w-3 animate-spin" />}{t("Salva il Pixel")}</Button>
          </div>}
          {messo && puoCambiare && aperto && <div className="flex flex-wrap items-end gap-2 border-t pt-3">
            <label className="space-y-1"><span className="block text-xs font-medium">{t("Codice di prova, da «Eventi di test»")}</span><Input className="w-56" value={codiceProva} onChange={(e) => setCodiceProva(e.target.value)} placeholder="TEST12345" /></label>
            <Button size="sm" variant="outline" disabled={provo || !codiceProva.trim()} onClick={() => void prova()}>{provo && <Loader2 className="h-3 w-3 animate-spin" />}{t("Manda una prova")}</Button>
          </div>}
        </div>}
    </Sezione>
  );
}

/**
 * Le regole «se… allora…» create prima del 25/12/2026. Nessun programma le esegue: né una funzione né un lavoro programmato
 * legge `ad_automation_rules`. Finché è così non se ne creano di nuove, e chi ne ha deve sapere che non lo proteggono.
 */
function RegoleFerme({ companyId, puoCambiare }: { companyId?: string; puoCambiare: boolean }) {
  const t = useT();
  const { rules, remove, isMutating } = useAdAutomationRules(companyId);
  if (!rules.length) return null;
  return (
    <Sezione titolo={t("Regole automatiche: oggi non funzionano")} aiuto={t("Nessuno le controlla, quindi non mettono in pausa niente. Per non spendere troppo valgono i limiti qui sopra.")}>
      <ul className="-my-2 divide-y">{rules.map((r) => <li key={r.id} className="flex items-center gap-3 py-2"><span className="min-w-0 flex-1 truncate">{r.name}</span>
        {puoCambiare && <Button size="icon" variant="ghost" className="h-8 w-8" disabled={isMutating} aria-label={t("Elimina «{nome}»", { nome: r.name })} onClick={() => void remove(r.id).catch((): void => undefined)}><Trash2 className="h-4 w-4" /></Button>}</li>)}</ul>
    </Sezione>
  );
}

export function ImpostazioniPubblicita({ companyId, collegamenti, puoCambiare, onScegliConto }: { companyId?: string; collegamenti: StatoCollegamenti; puoCambiare: boolean; onScegliConto?: () => void }) {
  return (
    <div className="space-y-3">
      <Collegamenti s={collegamenti} onScegliConto={onScegliConto} />
      <Limiti companyId={companyId} puoCambiare={puoCambiare} />
      <CollegamentoSito companyId={companyId} integrationId={collegamenti.integrationId} puoCambiare={puoCambiare} />
      <RegoleFerme companyId={companyId} puoCambiare={puoCambiare} />
    </div>
  );
}
