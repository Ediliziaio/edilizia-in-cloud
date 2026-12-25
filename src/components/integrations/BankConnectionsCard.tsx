import { NuovoInTestata } from "@/components/orders/TestataScheda";
import {raggruppaBanche,ritardoBanca,guidaBanca,intervalliVuoti} from "@/lib/banking/diagnostica";
import { FreeUpgrade } from "@/components/billing/FreeUpgrade";
import { blocksBankConnection } from "../../../shared/freemium";
import { useAuth as useCompanyAuth } from "@/contexts/AuthContext";
import { BankConsentScreen } from "./BankConsentScreen";
import { isNative } from "@/lib/mobile/platform";
/** Collegamento, recupero e sincronizzazione dei conti tramite Distyra. */
import BankAccountSelection from "@/components/tesoreria/BankAccountSelection";
import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useDistyraReturn } from "@/hooks/useDistyraReturn";
import { supabase } from "@/integrations/supabase/client";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { usePermissions } from "@/hooks/usePermissions";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { formatTreasuryCurrency } from "@/lib/treasury";
import { toast } from "sonner";
import { BANKING_QUERY_KEYS } from "@/lib/banking/queryKeys";
import { invokeDistyra, ricordaTentativo, validDistyraUrl } from "@/lib/banking/distyra";
import { aggiornaConnessioneBanca } from "@/lib/banking/sincronizzazione";
import { Circle, Landmark, Plus, RefreshCw, Loader2, CheckCircle2, Unlink, Trash2, AlertTriangle } from "lucide-react";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";

interface BankConnection {
  id: string;
  institution_name: string | null;
  status: string | null;
  accounts_count: number | null;
  last_sync_at: string | null;
  expires_at: string | null;
  error_message: string | null;
  provider_slug?: string;
  created_at?: string;
}
interface BankAccount {
  id: string;
  connection_id: string | null;
  account_name: string | null;
  iban: string | null;
  currency: string | null;
  current_balance: number | null;
}

const STATUS_LABEL: Record<string, { label: string; cls: string }> = {
  pending: { label: "In attesa di conferma", cls: "bg-amber-100 text-amber-700" },
  created: { label: "In attesa di consenso", cls: "bg-amber-100 text-amber-700" },
  linked: { label: "Collegato", cls: "bg-emerald-100 text-emerald-700" },
  expired: { label: "Scaduto — ricollega", cls: "bg-rose-100 text-rose-700" },
  error: { label: "Da verificare", cls: "bg-rose-100 text-rose-700" },
  disconnected: { label: "Disconnesso", cls: "bg-muted text-muted-foreground" },
};

interface BankConnectionsCardProps {
  /** Destinazione dopo il consenso, limitata sul server alle due pagine bancarie. */
  redirectPath?: string;
  /** Chiamato dopo un collegamento/sync riuscito, per far aggiornare la pagina che ospita la card. */
  onChanged?: () => void;
  /** Senza Card attorno: per stare in un popup (Integrazioni). */
  senzaCornice?: boolean;
  /** Tesoreria finalizza il ritorno anche quando la scheda non e' montata. */
  handleReturn?: boolean;
}

/** Giorni al termine del consenso comunicato dal provider. */
export function giorniAllaScadenza(c: { expires_at: string | null; created_at?: string; provider_slug?: string }): number {
  if (!c.expires_at) return Infinity;
  // Le vecchie righe Distyra conservavano la durata del link (72 ore), non quella del consenso.
  const fine = Date.parse(c.expires_at);
  if (c.provider_slug==="distyra" && c.created_at && Math.abs(fine-Date.parse(c.created_at)-72*3600000)<60000) return Infinity;
  return Math.ceil((fine - Date.now()) / 864e5);
}

/** Va ricollegato: consenso scaduto, errore, o scadenza entro 7 giorni (lo stesso caso del pulsante «Ricollega»). */
export function contoDaRicollegare(c: BankConnection): boolean {
  return c.status !== "pending" && (c.status === "expired" || c.status === "error" || giorniAllaScadenza(c) <= 7);
}

export type { BankConnection };

/** Le banche collegate dall'azienda: stessa chiave per la card e per la pagina Integrazioni. */
export function useConnessioniBanca(abilitato = true) {
  const companyId = useEffectiveCompanyId();
  return useQuery({
    queryKey: ["bank-connections", companyId],
    enabled: abilitato && !!companyId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("bank_connections")
        .select("id, institution_name, status, accounts_count, last_sync_at, expires_at, error_message, provider_slug, created_at")
        .eq("company_id", companyId!)
        .eq("provider_slug", "distyra")
        .neq("status", "disconnected")
        .order("created_at", { ascending: false });
      if (error) throw error;
      return (data ?? []) as BankConnection[];
    },
    select: rows => rows.filter(c => c.provider_slug === "distyra"),
    refetchInterval: query => query.state.data?.some(c => c.provider_slug === "distyra" && c.status === "pending" && c.created_at && Date.now() - Date.parse(c.created_at) < 15 * 60000) ? 5000 : 300000,
  });
}

/**
 * Il nome di un conto da mostrare. Alcune banche danno come nome un codice
 * («nome-azienda-s-r-l-5980-bank-account-3»): quello no, meglio l'IBAN
 * accorciato (IT60 ···· 1234).
 */
function nomeConto(a: BankAccount): string {
  const nomeLeggibile = a.account_name && !/^[a-z0-9]+(?:-[a-z0-9]+)+$/.test(a.account_name) ? a.account_name : null;
  const iban = a.iban ? a.iban.replace(/\s+/g, "") : null;
  const ibanBreve = iban && iban.length > 8 ? `${iban.slice(0, 4)} ···· ${iban.slice(-4)}` : iban;
  return [nomeLeggibile, ibanBreve].filter(Boolean).join(" · ") || a.account_name || "Conto";
}

export default function BankConnectionsCard(props: BankConnectionsCardProps = {}) {
  const companyId = useEffectiveCompanyId();
  const { effectiveCompany } = useCompanyAuth();
  if (blocksBankConnection(effectiveCompany)) return <FreeUpgrade feature="bank_psd2" />;
  return <CompanyBankConnections key={companyId} {...props} />;
}

function CompanyBankConnections({
  onChanged,
  senzaCornice = false,
  handleReturn = true,
}: BankConnectionsCardProps = {}) {
  const tr = useT();
  const companyId = useEffectiveCompanyId();
  const { canViewTesoreria, canViewBankBalances, canEditSettingsIntegrations, isLoading: permsLoading } = usePermissions();
  const qc = useQueryClient();
  const [connecting, setConnecting] = useState(false);
  const [renewBank, setRenewBank] = useState<BankConnection | null>(null);
  const [starting,setStarting]=useState(false);
  const [retryBank,setRetryBank]=useState<string>();
  const [external,setExternal]=useState<{url:string;id:string;renewal:boolean;company:string}|null>(null);
  const startingRef=useRef(false);
  const currentCompany=useRef(companyId);
  useEffect(()=>{
    currentCompany.current=companyId;
    return ()=>{currentCompany.current=null;};
  },[companyId]);
  const [syncingId, setSyncingId] = useState<string | null>(null);
  const [daRimuovere, scegli] = useState<BankConnection | null>(null);
  const tentativo = daRimuovere?.status === "pending";
  const [disconnecting, setDisconnecting] = useState(false);
  const [svuota, setSvuota] = useState(false);
  const observedSync = useRef<string | null>(null);
  const invalidateBanking = () => {
    BANKING_QUERY_KEYS.forEach(key => qc.invalidateQueries({ queryKey: [key] }));
    onChanged?.();
  };

  const elencoBanche = useConnessioniBanca(canViewTesoreria);
  const connections = useMemo(() => elencoBanche.data ?? [], [elencoBanche.data]);
  const [ora,aggiornaOra]=useState(()=>Date.now());
  useEffect(()=>{
    const scadenze=connections.flatMap(c=>{
      if(c.status!=="pending" || !c.created_at)return [];
      const avvio=Date.parse(c.created_at);
      return [avvio+60000,avvio+900000].filter(t=>t>ora);
    });
    if(!scadenze.length)return;
    const timer=window.setTimeout(()=>aggiornaOra(Date.now()),Math.max(1,Math.min(...scadenze)-Date.now()));
    return ()=>window.clearTimeout(timer);
  },[connections,ora]);
  useEffect(()=>{
    const timer=window.setInterval(()=>aggiornaOra(Date.now()),300000);
    return ()=>window.clearInterval(timer);
  },[]);
  const syncVersion = connections.map(c => `${c.id}:${c.status}:${c.last_sync_at}`).join("|");
  useEffect(() => {
    if (observedSync.current !== null && observedSync.current !== syncVersion) {
      BANKING_QUERY_KEYS.filter(key => key !== "bank-connections").forEach(key => qc.invalidateQueries({ queryKey: [key] }));
      onChanged?.();
    }
    observedSync.current = syncVersion;
    // The version, not the callback identity, drives external callback updates.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [syncVersion, companyId]);

  const { data: accounts = [] } = useQuery({
    queryKey: ["bank-accounts", companyId, canViewBankBalances],
    enabled: !!companyId && canViewTesoreria,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("bank_accounts_operativi")
        .select("id, connection_id, account_name, iban, currency, current_balance")
        .eq("company_id", companyId!)
        .eq("is_active", true);
      if (error) throw error;
      return (data ?? []) as BankAccount[];
    },
  });

  // L'aggiornamento delle 7 e delle 18 vale per tutti (`bank_sync_automatico`), salvo chi ce l'ha spento:
  // quello deve saperlo, altrimenti aspetta movimenti che non arriveranno.
  const conBanca = connections.some(c => c.status === "linked");
  const automatico = useQuery({
    queryKey: ["bank-sync-automatico", companyId],
    enabled: !!companyId && canViewTesoreria && conBanca,
    retry: false,
    queryFn: async () => {
      const { data, error } = await supabase.from("bank_sync_settings").select("automatic_sync").eq("company_id", companyId!).maybeSingle();
      if (error) throw error;
      // Con la riga gli orari li mostra già la scelta dei conti, qui sopra.
      return !data ? "tutti" as const : data.automatic_sync ? "scelti" as const : "spento" as const;
    },
  });

  useDistyraReturn(companyId, onChanged, handleReturn && canEditSettingsIntegrations && canViewBankBalances);

  const syncNow = async (connectionId: string) => {
    setSyncingId(connectionId);
    const t = toast.loading(tr("Sincronizzazione movimenti…"));
    try {
      const connessione = connections.find(c => c.id === connectionId);
      const esito = await aggiornaConnessioneBanca(companyId!, { ...connessione, id: connectionId, provider_slug: "distyra" }, canEditSettingsIntegrations && canViewBankBalances);
      if (esito.avviso) toast.info(esito.avviso, { id: t });
      else toast.success(tr("Sincronizzati {movimenti} movimenti", { movimenti: String(esito.movimenti ?? "") }), { id: t });
      invalidateBanking();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : tr("Errore sincronizzazione"), { id: t });
      void qc.invalidateQueries({queryKey:["bank-connections",companyId]});
    } finally {
      setSyncingId(null);
    }
  };

  // Uno alla volta: il server controlla su ognuno che non ci sia un consenso già dato.
  const svuotaCronologia = async (vecchi: BankConnection[]) => {
    setDisconnecting(true);
    let tolti = 0;
    let motivo: string | null = null;
    for (const c of vecchi) {
      try {
        await invokeDistyra(companyId, { action: "discard-attempt", connection_id: c.id });
        tolti++;
      } catch (e) {
        motivo ??= e instanceof Error ? e.message : tr("Tentativo non rimosso");
      }
    }
    if (motivo) toast.error(tr("Rimossi {n} tentativi su {tot}. {motivo}", { n: tolti, tot: vecchi.length, motivo }));
    else toast.success(tr("Tentativi rimossi: {n}", { n: tolti }));
    invalidateBanking();
    setDisconnecting(false);
    setSvuota(false);
  };

  const disconnectConnection = async () => {
    if (!daRimuovere) return;
    setDisconnecting(true);
    try {
      await invokeDistyra(companyId, { action: tentativo ? "discard-attempt" : "disconnect", connection_id: daRimuovere.id });
      toast.success(tentativo ? tr("Tentativo rimosso") : tr("Conto disconnesso"));
      invalidateBanking();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : tr("Errore disconnessione"));
    } finally {
      setDisconnecting(false);
      scegli(null);
    }
  };

  // Sicurezza: solo admin o utenti col permesso Tesoreria possono vedere/gestire
  // i conti bancari. La RLS + l'edge function bank-distyra applicano lo stesso vincolo
  // lato server; qui nascondiamo la card a chi non è autorizzato.
  if (permsLoading) return null;
  if (!canViewTesoreria) return null;

  async function collegaConDistyra(bank?: BankConnection) {
    if (startingRef.current || !companyId || !canEditSettingsIntegrations || !canViewBankBalances) return;
    startingRef.current=true;
    setConnecting(true);
    try {
      const data = await invokeDistyra(companyId, bank ? {action:"renew", connection_id:bank.id,screen:"v1"} : {action:"start-link"});
      if (currentCompany.current!==companyId) return;
      if (!validDistyraUrl(data?.url,data?.direct===true) || !data.connection_id)
        throw new Error("Il servizio non ha restituito un indirizzo di collegamento valido.");
      setStarting(false);
      setRenewBank(null);
      const standalone = window.matchMedia?.("(display-mode: standalone)").matches ||
        (navigator as Navigator & {standalone?:boolean}).standalone || window.top!==window.self;
      if (standalone && !isNative) {
        // Un vero clic su un link fuori dallo scope della PWA, senza popup asincrono.
        setExternal({url:data.url,id:data.connection_id,company:companyId,renewal:!!bank});
      } else {
        // Capacitor delega le navigazioni esterne al sistema (ACTION_VIEW / UIApplication.open).
        ricordaTentativo(companyId, data.connection_id, !!bank);
        window.location.assign(data.url);
      }
    } catch (e) {
      if (currentCompany.current===companyId) toast.error(e instanceof Error ? e.message : tr("Collegamento non avviato"));
    } finally {
      startingRef.current=false;
      setConnecting(false);
      void qc.invalidateQueries({queryKey:["bank-connections",companyId]});
    }
  }

  // Un unico canale attivo per tutti i pulsanti: Distyra.
  const tentativi = connections.filter(c=>c.status==="pending");
  const recente = tentativi.some(c=>c.created_at && ora-Date.parse(c.created_at)<60000);
  const nuovoCollegamento = {
    etichetta: recente ? tr("Tentativo appena avviato") : tr("Collega conto"), onClick: () => {setRetryBank(undefined);setStarting(true);},
    disabled: connecting || recente || !canEditSettingsIntegrations || !canViewBankBalances,
  };
  const pulsanteCollega = (
    <NuovoInTestata dati={nuovoCollegamento}>
      <Button size="sm" onClick={nuovoCollegamento.onClick} disabled={nuovoCollegamento.disabled} className="shrink-0">
        <Plus className="h-4 w-4 mr-1" /> {nuovoCollegamento.etichetta}
      </Button>
    </NuovoInTestata>
  );

  const {principali,storico}=raggruppaBanche(connections,ora);
  const attesaAttuali = principali.filter(c=>c.status==="pending").length;
  const mostraBanca=(c:BankConnection, inCronologia=false)=>{
      const attesa = c.status === "pending";
      const st = STATUS_LABEL[c.status==="linked" && giorniAllaScadenza(c)<=0 ? "expired" : c.status ?? ""] ?? { label: c.status ?? "—", cls: "bg-muted text-muted-foreground" };
      const accs = accounts.filter((a) => a.connection_id === c.id);
      return (
        <div key={c.id} className="rounded-lg border p-3 space-y-2">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex flex-wrap items-center gap-2">
              <Circle aria-hidden="true" className={`h-2.5 w-2.5 fill-current ${c.status==="linked"&&!contoDaRicollegare(c)?"text-emerald-500":c.status==="disconnected"?"text-red-500":"text-amber-500"}`} /><span className="font-medium text-sm">{attesa && c.institution_name==="Banca da scegliere" ? tr("Collegamento bancario") : c.institution_name ?? tr("Banca")}</span>
              {!inCronologia && <Badge className={`text-[10px] px-1.5 py-0 border-0 ${st.cls}`}>{tr(st.label)}</Badge>}
              {attesa && c.created_at && <time className="text-xs text-muted-foreground" dateTime={c.created_at}>{new Date(c.created_at).toLocaleString(intlCampo())}</time>}
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {canEditSettingsIntegrations && canViewBankBalances && c.provider_slug==="distyra" &&
                ["linked","expired","error"].includes(c.status ?? "") && (
                <Button size="sm" variant={contoDaRicollegare(c) ? "default" : "outline"}
                  disabled={connecting || syncingId===c.id} onClick={()=>setRenewBank(c)}>
                  {tr("Rinnova consenso")}
                </Button>
              )}
              {c.provider_slug === "distyra" && (!attesa || (canEditSettingsIntegrations && canViewBankBalances)) && (
                <Button size="sm" variant="outline" onClick={() => syncNow(c.id)} disabled={syncingId === c.id}>
                  {syncingId === c.id ? <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5 mr-1" />}
                  {c.status === "pending" ? tr("Verifica collegamento") : tr("Aggiorna movimenti")}
                </Button>
              )}
              {canEditSettingsIntegrations && canViewBankBalances && c.provider_slug === "distyra" && <Button size="sm" variant="ghost" className="text-muted-foreground hover:text-rose-600" disabled={syncingId===c.id} onClick={() => scegli(c)} aria-label={attesa ? tr("Rimuovi tentativo") : tr("Disconnetti conto")}>
                {attesa ? <><Trash2 className="mr-1 h-3.5 w-3.5" />{tr("Rimuovi")}</> : <Unlink className="h-3.5 w-3.5" />}
              </Button>}

            </div>
          </div>
          {attesa && /banco\s*bpm/i.test(c.institution_name??"") && <div className="rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950 space-y-2">
            <strong>{tr("Banco BPM · Controlla YouApp")}</strong>
            <p>{tr("Apri YouApp manualmente. Per i movimenti oltre 90 giorni potrebbe esserci una seconda autorizzazione. Torna nella scheda della banca e attendi la conferma.")}</p>
            {c.created_at && ora-Date.parse(c.created_at)>=900000 && <p>{tr("Verifica automatica terminata. Controlla il collegamento prima di riprovare.")}</p>}
            <p className="text-xs">{tr("Per l’assistenza indica l’orario del tentativo e l’ultima schermata, oscurando dati e codici bancari.")}</p>
            {canEditSettingsIntegrations && canViewBankBalances && !recente && tentativi.find(t=>/banco\s*bpm/i.test(t.institution_name??""))?.id===c.id &&
              <Button size="sm" variant="outline" disabled={connecting||!!syncingId} onClick={()=>{setRetryBank(c.institution_name ?? undefined);setStarting(true);}}>{tr("Riprova collegamento")}</Button>}
          </div>}
          {c.status==="linked" && canViewBankBalances && companyId && accs.length>0 && <StoricoBanca azienda={companyId} conti={accs.map(a=>a.id)} sync={c.last_sync_at}/>}
          {attesa && !inCronologia && !/banco\s*bpm/i.test(c.institution_name??"") && <p className="text-sm">{tr(guidaBanca(c.institution_name))}</p>}
          {ritardoBanca(c,ora) && <p role="status" className="rounded-md bg-amber-50 p-2 text-sm text-amber-950">{tr(c.last_sync_at?"Nessun aggiornamento da almeno 24 ore. Aggiorna i movimenti e verifica il consenso se il problema continua.":"Prima importazione non confermata. Controlla i conti selezionati e aggiorna i movimenti.")}</p>}
          {c.status==="error" && <p className="text-sm">{tr("Verifica il consenso esistente prima di creare un nuovo collegamento.")}</p>}
          {c.error_message && (
            <p className="flex items-start gap-1.5 text-[11px] text-rose-600">
              <AlertTriangle className="h-3 w-3 mt-0.5 shrink-0" />
              {c.error_message}
            </p>
          )}
          {c.status === "linked" && c.expires_at && giorniAllaScadenza(c) <= 7 && (
            <p className="flex items-start gap-1.5 text-[11px] text-amber-700">
              <AlertTriangle className="h-3 w-3 mt-0.5 shrink-0" />
              {giorniAllaScadenza(c) <= 0
                ? tr("Scaduto il {data}", { data: new Date(c.expires_at).toLocaleDateString(intlCampo()) })
                : tr("Il consenso scade il {data} (fra {giorni} giorni): ricollega il conto prima, così i movimenti non si fermano.", { data: new Date(c.expires_at).toLocaleDateString(intlCampo()), giorni: giorniAllaScadenza(c) })}
            </p>
          )}
          {accs.length > 0 && (
            <details className="space-y-1"><summary className="cursor-pointer text-xs text-muted-foreground">{tr("{n} conti utilizzati · dettagli", { n: accs.length })}</summary>
              {accs.map((a) => (
                <div key={a.id} className="flex items-center justify-between gap-3 text-xs text-muted-foreground">
                  <span className="flex min-w-0 items-center gap-1.5" title={a.account_name ?? undefined}>
                    <CheckCircle2 className="h-3 w-3 shrink-0 text-emerald-500" />
                    <span className="truncate">{nomeConto(a)}</span>
                  </span>
                  {canViewBankBalances && a.current_balance != null && (
                    <span className="tabular-nums">{formatTreasuryCurrency(a.current_balance, "—", a.currency)}</span>
                  )}
                </div>
              ))}
            </details>
          )}
          {c.last_sync_at && (
            <p className="text-[10px] text-muted-foreground">{tr("Ultima importazione movimenti: {valore}", { valore: new Date(c.last_sync_at).toLocaleString(intlCampo()) })}</p>
          )}
        </div>
      );
  };
  const puoGestire = canEditSettingsIntegrations && canViewBankBalances;
  // Prima di dire «nessun conto collegato» l'elenco deve essere stato letto davvero.
  const elenco = elencoBanche.isError && !elencoBanche.data ? (
    <div role="alert" className="flex flex-wrap items-center gap-2 text-sm text-destructive">
      {tr("Non riesco a leggere le banche collegate. I collegamenti non sono stati toccati.")}
      <Button size="sm" variant="outline" onClick={() => void elencoBanche.refetch()}>{tr("Riprova")}</Button>
    </div>
  ) : elencoBanche.isLoading ? (
    <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> {tr("Leggo le banche collegate…")}
    </p>
  ) : (
    <>{principali.length === 0 && <p className="text-sm text-muted-foreground">
      {senzaCornice
        ? tr("Nessun conto collegato.")
        : tr("Nessuna banca collegata. Collega il conto corrente dell'azienda per importare i movimenti e riconciliarli con fatture e costi.")}
    </p>}
    {automatico.data === "tutti" && <p className="text-xs text-muted-foreground">{tr("Aggiornamento automatico alle 7:00 e alle 18:00 · ora italiana.")}</p>}
    {automatico.data === "spento" && <p className="rounded-md bg-muted/50 p-2 text-sm">
      {tr("Per questa azienda l'aggiornamento automatico non è attivo: i movimenti nuovi arrivano quando premi «Aggiorna movimenti».")}
    </p>}
    {attesaAttuali>1 && <p className="text-sm text-muted-foreground">{tr("{n} collegamenti da completare. Verifica il più recente della tua banca prima di iniziarne un altro.", { n: attesaAttuali })}</p>}
    {[...principali].sort((a,b)=>Number(a.status==="pending")-Number(b.status==="pending")).map(c=>mostraBanca(c))}
    {storico.length>0 && <details className="space-y-2 rounded-lg border p-3">
      <summary className="cursor-pointer text-sm font-medium">{tr("Tentativi non completati")} · {storico.length}</summary>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">{tr("Collegamenti iniziati e mai conclusi. Non importano nulla: se non ti servono puoi toglierli.")}</p>
        {puoGestire && storico.length>1 && <Button size="sm" variant="outline" disabled={disconnecting || !!syncingId} onClick={()=>setSvuota(true)}>
          <Trash2 className="mr-1 h-3.5 w-3.5" />{tr("Rimuovi tutti")}
        </Button>}
      </div>
      {storico.map(c=>mostraBanca(c,true))}
    </details>}</>
  );

  const dialoghi = (
    <>
      {(starting || renewBank) && <BankConsentScreen retryBank={starting ? retryBank : undefined} bank={renewBank?.institution_name ?? undefined}
        busy={connecting} retry={starting && attesaAttuali>0}
        onClose={()=>{setStarting(false);setRenewBank(null);}}
        onContinue={()=>void collegaConDistyra(renewBank ?? undefined)} />}
      {external && external.company===companyId && canEditSettingsIntegrations && canViewBankBalances &&
        <AlertDialog open onOpenChange={open=>{if(!open)setExternal(null);}}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>{tr("Continua nel browser")}</AlertDialogTitle>
              <AlertDialogDescription>{tr("Completa la procedura nella scheda esterna. Al rientro verificheremo il consenso. Se il browser non si apre, usa «Verifica collegamento» prima di riprovare.")}</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>{tr("Annulla")}</AlertDialogCancel>
              <AlertDialogAction asChild>
                <a href={external.url} target="_blank" rel="noopener noreferrer"
                  onClick={()=>ricordaTentativo(external.company,external.id,external.renewal)}>{tr("Apri nel browser")}</a>
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>}
      <AlertDialog open={svuota} onOpenChange={(o) => { if (!o && !disconnecting) setSvuota(false); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{tr("Rimuovere i {n} tentativi non completati?", { n: storico.length })}</AlertDialogTitle>
            <AlertDialogDescription>{tr("Si tolgono solo dal gestionale. Le banche già collegate e i movimenti restano come sono; un tentativo che risulta autorizzato dalla banca non viene rimosso.")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={disconnecting}>{tr("Annulla")}</AlertDialogCancel>
            <AlertDialogAction disabled={disconnecting} onClick={(e) => { e.preventDefault(); void svuotaCronologia(storico); }}>
              {disconnecting ? tr("Rimozione…") : tr("Rimuovi tutti")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog open={!!daRimuovere} onOpenChange={(o) => { if (!o && !disconnecting) scegli(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{tentativo ? tr("Rimuovi tentativo") : tr("Disconnettere il conto?")}</AlertDialogTitle>
            <AlertDialogDescription>
              {tentativo ? tr("Rimuovi solo il tentativo dal gestionale. I conti e i consensi bancari restano invariati.") : tr("Il consenso PSD2 viene revocato e il conto disattivato. I movimenti già importati restano salvati. Potrai ricollegarlo quando vuoi.")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={disconnecting}>{tr("Annulla")}</AlertDialogCancel>
            <AlertDialogAction onClick={(e) => { e.preventDefault(); disconnectConnection(); }} disabled={disconnecting}>
              {tentativo ? tr("Rimuovi") : disconnecting ? tr("Disconnessione…") : tr("Disconnetti")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );

  if (senzaCornice) {
    return (
      <div className="space-y-3">
        <div className="flex items-start justify-between gap-3">
          <p className="text-sm text-muted-foreground">
            {tr("Conti in sola lettura, con il consenso della banca. I movimenti disponibili alimentano la riconciliazione con fatture e costi.")}
          </p>
          {pulsanteCollega}
        </div>
        {companyId && <BankAccountSelection companyId={companyId} onChanged={onChanged} />}
        {elenco}
        {dialoghi}
      </div>
    );
  }

  return (
    <Card className="overflow-hidden rounded-xl shadow-sm">
      <CardHeader className="flex flex-row items-center justify-between gap-2 bg-muted/20 px-4 py-3">
        <CardTitle className="flex items-center gap-2 text-base">
          <Landmark className="h-4 w-4 text-blue-600" />
          {tr("Conti e banche")} <span className="text-xs font-normal text-muted-foreground max-sm:hidden">{tr("· collegamento sicuro")}</span>
        </CardTitle>
        {pulsanteCollega}
      </CardHeader>
      <CardContent className="space-y-3 p-4">
        {companyId && <BankAccountSelection companyId={companyId} onChanged={onChanged} />}
        {elenco}
      </CardContent>
      {dialoghi}
    </Card>
  );
}

function StoricoBanca({azienda,conti,sync}:{azienda:string;conti:string[];sync:string|null}){
  const tr=useT();
  const [aperto,mostra]=useState(false);
  const storico=useQuery({
    queryKey:["bank-coverage",azienda,conti,sync], enabled:aperto, retry:false,
    queryFn:async()=>{
      const estremi=await Promise.all([true,false].map(ascending=>supabase.from("bank_transactions")
        .select("booking_date").eq("company_id",azienda).in("account_id",conti).not("booking_date","is",null)
        .order("booking_date",{ascending}).limit(1)));
      if(estremi.some(r=>r.error))throw Error("Storico non disponibile");
      return estremi.map(r=>r.data?.[0]?.booking_date?.slice(0,10).split("-").reverse().join("/"));
    }
  });
  return <details onToggle={e=>mostra(e.currentTarget.open)} className="text-xs text-muted-foreground">
    <summary className="cursor-pointer">{tr("Periodo dei movimenti presenti")}</summary>
    {aperto && conti.map((id,i)=><PeriodiConto key={id} azienda={azienda} id={id} indice={i+1} sync={sync}/>)}
    {aperto && (storico.isError?tr("Storico non disponibile"):!storico.data?tr("Caricamento…"):storico.data[0]?
      tr("Dal {dal} al {al}. Le date non garantiscono la continuità dello storico.",{dal:storico.data[0],al:storico.data[1]??""}):tr("Nessun movimento datato."))}
  </details>;
}

function PeriodiConto({azienda,id,indice,sync}:{azienda:string;id:string;indice:number;sync:string|null}){
  const tr=useT();
  const controllo=useQuery({
    queryKey:["bank-gap-check",azienda,id,sync],retry:false,staleTime:300000,
    queryFn:async({signal})=>{
      const date:string[]=[];
      const inizio=new Date(Date.now()-365*86400000).toISOString().slice(0,10);
      let dopo="";
      for(;;){
        let q=supabase.from("bank_transactions").select("booking_date").eq("company_id",azienda)
          .eq("account_id",id).gte("booking_date",inizio).order("booking_date").limit(500);
        if(dopo)q=q.gt("booking_date",dopo);
        const {data,error}=await q.abortSignal(signal);
        if(error)throw error;
        for(const row of data??[])if(row.booking_date)date.push(row.booking_date);
        if(!data?.length||data.length<500)break;
        const ultima=date.at(-1);
        if(!ultima||ultima<=dopo)throw Error("Pagina non valida");
        dopo=ultima;
      }
      return {giorni:new Set(date).size,vuoti:intervalliVuoti(date)};
    }
  });
  const dati=controllo.data;
  return <div className="my-2 rounded-md border p-2">
    <strong>{tr("Conto")} {indice} · {tr("Ultimi 365 giorni")}</strong>
    <p>{controllo.isError?tr("Verifica non disponibile"):!dati?tr("Verifica in corso…"):dati.giorni<2?tr("Dati insufficienti per confrontare le date."):dati.vuoti.length?
      tr("Almeno 14 giorni senza movimenti tra due registrazioni. Confronta con l’estratto conto, potrebbe essere normale inattività."):tr("Nessuna pausa interna di almeno 14 giorni.")}</p>
    {dati?.vuoti.map(v=><p key={v}>{v}</p>)}
  </div>;
}
