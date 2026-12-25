import { CalendarBrand } from "@/components/integrations/CalendarBrand";
/**
 * OutlookCalendarConnectionTab — UI tab per collegare Outlook Calendar (Microsoft 365)
 *
 * Pattern identico a GoogleCalendarConnectionTab: OAuth popup → postMessage,
 * sync manuale, disconnect con AlertDialog. Mostra calendari disponibili e
 * permette di scegliere quale(i) sincronizzare.
 *
 * Wired in MarketingCalendarsConfig.tsx → tab "Collegamenti".
 */
import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { AvvisoDaSistemare, EtichettaStato, SchedaCollegamento } from "./SchedaCollegamento";
import { Checkbox } from "@/components/ui/checkbox";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Loader2, RefreshCw } from "lucide-react";
import { MessaggioPerUtente, motivoDelRifiuto } from "@/lib/impostazioni/erroriPerUtente";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";

type OutlookConnection = {
  id: string;
  microsoft_account_email: string | null;
  status: string;
  primary_calendar_id: string | null;
  primary_calendar_name: string | null;
  synced_calendar_ids: string[] | null;
  last_sync_at: string | null;
  last_sync_event_count: number | null;
  last_error: string | null;
};

type OutlookCalendar = {
  outlook_calendar_id: string;
  name: string | null;
  color: string | null;
  is_default_calendar: boolean | null;
  can_edit: boolean | null;
  owner_name: string | null;
};

const POPUP_POLL_INTERVAL_MS = 800;
const POPUP_MAX_WAIT_MS = 5 * 60_000;

export default function OutlookCalendarConnectionTab() {
  const t = useT();
  const { effectiveCompany, user } = useAuth();
  const userId = user?.id;
  const companyId = effectiveCompany?.id;
  const queryClient = useQueryClient();
  const [connecting, setConnecting] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [disconnectOpen, setDisconnectOpen] = useState(false);
  const popupRef = useRef<Window | null>(null);
  const pollRef = useRef<number | null>(null);
  const maxWaitRef = useRef<number | null>(null);

  const getAccessToken = useCallback(async () => {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session?.access_token) throw new Error(t("Sessione scaduta"));
    return session.access_token;
  }, [t]);

  const { data: connection, refetch: refetchConnection, isLoading: caricamentoStato, isError: statoNonLetto } = useQuery({
    queryKey: ["outlook-calendar-connection", companyId, userId],
    queryFn: async () => {
      if (!userId) return null;
      const { data, error } = await supabase
        .from("outlook_calendar_connections")
        .select("id, microsoft_account_email, status, primary_calendar_id, primary_calendar_name, synced_calendar_ids, last_sync_at, last_sync_event_count, last_error")
        .eq("user_id", userId)
        .eq("company_id", companyId!)
        .maybeSingle();
      if (error) throw error;
      return data as OutlookConnection | null;
    },
    // Un collegamento per azienda: senza il filtro, con più aziende la
    // scheda mostrava quello di un'altra.
    enabled: !!userId && !!companyId,
  });

  const isConnected = connection?.status === "connected";

  const { data: calendars = [] } = useQuery({
    queryKey: ["outlook-calendars-cache", connection?.id],
    queryFn: async () => {
      if (!connection?.id) return [];
      const { data, error } = await supabase
        .from("outlook_calendars_cache")
        .select("outlook_calendar_id, name, color, is_default_calendar, can_edit, owner_name")
        .eq("connection_id", connection.id)
        .order("is_default_calendar", { ascending: false });
      if (error) throw error;
      return (data ?? []) as OutlookCalendar[];
    },
    enabled: isConnected,
  });

  const syncedIds = useMemo(
    () => new Set(Array.isArray(connection?.synced_calendar_ids) ? connection.synced_calendar_ids : []),
    [connection],
  );

  // ── OAuth popup ───────────────────────────────────────────────────────────
  const cleanupPopup = useCallback(() => {
    if (pollRef.current) { window.clearInterval(pollRef.current); pollRef.current = null; }
    if (maxWaitRef.current) { window.clearTimeout(maxWaitRef.current); maxWaitRef.current = null; }
    if (popupRef.current && !popupRef.current.closed) popupRef.current.close();
    popupRef.current = null;
    setConnecting(false);
  }, []);

  // ── Sync ──────────────────────────────────────────────────────────────────
  const syncMutation = useMutation({
    mutationFn: async () => {
      setSyncing(true);
      const { data, error } = await supabase.functions.invoke("outlook-calendar-sync", {
        body: { companyId },
      });
      if (error) throw error;
      return data;
    },
    onSuccess: () => {
      toast.success(t("Calendario aggiornato"));
      void queryClient.invalidateQueries({ queryKey: ["team-calendars"] });
      queryClient.invalidateQueries({ queryKey: ["outlook-calendar-connection"] });
      setSyncing(false);
    },
    onError: (e: Error) => {
      toast.error(t("Calendario non aggiornato"), { description: motivoDelRifiuto(e, t("Riprova tra qualche secondo.")) });
      setSyncing(false);
    },
  });

  const syncAfterConnect = syncMutation.mutate;

  useEffect(() => () => cleanupPopup(), [cleanupPopup]);

  useEffect(() => {
    const handler = (ev: MessageEvent) => {
      // Il popup atterra su /oauth-done della NOSTRA origin (302 dal callback
      // edge): accettiamo solo messaggi same-origin, mai da terzi.
      if (ev.origin !== window.location.origin) return;
      const data = ev.data;
      if (!data || data.source !== "outlook-calendar-oauth") return;
      if (data.status === "ok") {
        toast.success(t("Outlook Calendar collegato"));
        void queryClient.invalidateQueries({ queryKey: ["team-calendars"] });
        queryClient.invalidateQueries({ queryKey: ["outlook-calendar-connection"] });
        // Prima sync subito: senza, dopo il collegamento il calendario restava
        // vuoto finche' qualcuno non premeva "Sincronizza".
        syncAfterConnect();
      } else {
        toast.error(t("Collegamento non completato"), { description: t("Riprova tra qualche secondo.") });
      }
      cleanupPopup();
    };
    window.addEventListener("message", handler);
    return () => window.removeEventListener("message", handler);
  }, [cleanupPopup, queryClient, syncAfterConnect, t]);

  const handleConnect = useCallback(async () => {
    if (!userId) return;
    setConnecting(true);
    try {
      const accessToken = await getAccessToken();
      const supabaseUrl = (import.meta.env.VITE_SUPABASE_URL as string) || "";
      const res = await fetch(`${supabaseUrl}/functions/v1/outlook-calendar-auth?action=start`, {
        method: "POST",
        headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({ companyId }),
      });
      const json = await res.json();
      if (!res.ok || !json.url) throw new Error(json.error ?? t("Impossibile avviare OAuth"));

      const w = 520, h = 640;
      const left = window.screenX + (window.outerWidth - w) / 2;
      const top = window.screenY + (window.outerHeight - h) / 2;
      popupRef.current = window.open(json.url, "outlook_oauth", `width=${w},height=${h},left=${left},top=${top}`);
      if (!popupRef.current) throw new MessaggioPerUtente(t("Abilita i popup per questo sito nelle impostazioni del browser e riprova."));

      pollRef.current = window.setInterval(() => {
        if (popupRef.current?.closed) { cleanupPopup(); refetchConnection(); }
      }, POPUP_POLL_INTERVAL_MS);
      maxWaitRef.current = window.setTimeout(cleanupPopup, POPUP_MAX_WAIT_MS);
    } catch (e) {
      toast.error(t("Collegamento non completato"), { description: motivoDelRifiuto(e, t("Riprova tra qualche secondo.")) });
      setConnecting(false);
    }
  }, [userId, companyId, getAccessToken, cleanupPopup, refetchConnection, t]);

  // ── Toggle calendar in synced list ────────────────────────────────────────
  const toggleSyncedMutation = useMutation({
    mutationFn: async (calendarId: string) => {
      if (!connection?.id) throw new Error(t("Nessuna connection"));
      const newIds = new Set(syncedIds);
      if (newIds.has(calendarId)) newIds.delete(calendarId);
      else newIds.add(calendarId);
      const { error } = await supabase
        .from("outlook_calendar_connections")
        .update({ synced_calendar_ids: Array.from(newIds) })
        .eq("id", connection.id);
      if (error) throw error;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["team-calendars"] });
      queryClient.invalidateQueries({ queryKey: ["outlook-calendar-connection"] });
    },
    onError: (e: Error) => toast.error(t("Preferenze non salvate"), { description: motivoDelRifiuto(e, t("Riprova tra qualche secondo.")) }),
  });

  // ── Disconnect ────────────────────────────────────────────────────────────
  const disconnectMutation = useMutation({
    mutationFn: async () => {
      const accessToken = await getAccessToken();
      const supabaseUrl = (import.meta.env.VITE_SUPABASE_URL as string) || "";
      const res = await fetch(`${supabaseUrl}/functions/v1/outlook-calendar-auth?action=disconnect`, {
        method: "POST",
        headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({ companyId }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? t("Errore disconnessione"));
      return json;
    },
    onSuccess: () => {
      toast.success(t("Outlook Calendar scollegato"));
      void queryClient.invalidateQueries({ queryKey: ["team-calendars"] });
      queryClient.invalidateQueries({ queryKey: ["outlook-calendar-connection"] });
      setDisconnectOpen(false);
    },
    onError: (e: Error) => toast.error(t("Scollegamento non riuscito"), { description: motivoDelRifiuto(e, t("Riprova tra qualche secondo.")) }),
  });

  const lastSyncText = useMemo(() => {
    if (!connection?.last_sync_at) return null;
    return new Date(connection.last_sync_at).toLocaleString(intlCampo(), { dateStyle: "short", timeStyle: "short" });
  }, [connection]);

  if (!userId || !companyId) return null;

  const daRicollegare = !!connection && !isConnected;
  const pulsanteCollega = (
    <Button variant="outline" onClick={handleConnect} disabled={connecting}>
      {connecting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
      {connecting ? t("Connessione in corso...") : daRicollegare ? t("Ricollega") : t("Collega")}
    </Button>
  );

  return (
    <>
      <SchedaCollegamento
        icona={<CalendarBrand provider="outlook" />}
        titolo="Outlook Calendar"
        descrizione={connection?.microsoft_account_email || t("Per chi usa Outlook o Microsoft 365.")}
        caricamento={caricamentoStato}
        stato={statoNonLetto
          ? <EtichettaStato tono="attenzione">{t("Stato non disponibile")}</EtichettaStato>
          : isConnected
            ? <EtichettaStato tono="attivo">{t("Collegato")}</EtichettaStato>
            : daRicollegare
              ? <EtichettaStato tono="attenzione">{t("Da ricollegare")}</EtichettaStato>
              : <EtichettaStato tono="spento">{t("Non collegato")}</EtichettaStato>}
        azione={statoNonLetto
          ? <Button variant="outline" onClick={() => refetchConnection()}>{t("Riprova")}</Button>
          : isConnected
            ? (
              <>
                <Button variant="outline" onClick={() => syncMutation.mutate()} disabled={syncing || syncedIds.size === 0}>
                  <RefreshCw className={`mr-2 h-4 w-4 ${syncing ? "animate-spin" : ""}`} />
                  {t("Aggiorna ora")}
                </Button>
                <Button variant="ghost" className="text-muted-foreground" onClick={() => setDisconnectOpen(true)}>{t("Scollega")}</Button>
              </>
            )
            : pulsanteCollega}
      >
        {isConnected && (
          <>
            {connection?.last_error && (
              <AvvisoDaSistemare titolo={t("L'ultimo aggiornamento non è riuscito.")} azione={<Button variant="outline" onClick={handleConnect} disabled={connecting}>{t("Ricollega")}</Button>}>
                {t("Premi «Aggiorna ora»; se succede ancora, ricollega il calendario.")}
              </AvvisoDaSistemare>
            )}
            {calendars.length > 0 && (
              <fieldset className="space-y-1">
                <legend className="mb-1 text-sm font-medium">{t("Calendari da sincronizzare")}</legend>
                {calendars.map((cal) => (
                  <label
                    key={cal.outlook_calendar_id}
                    className="flex min-h-9 cursor-pointer items-center gap-3 rounded-md px-2 hover:bg-muted/50"
                  >
                    <Checkbox
                      checked={syncedIds.has(cal.outlook_calendar_id)}
                      onCheckedChange={() => toggleSyncedMutation.mutate(cal.outlook_calendar_id)}
                      disabled={toggleSyncedMutation.isPending}
                    />
                    {cal.color?.startsWith("#") && (
                      <span aria-hidden="true" className="h-3 w-3 shrink-0 rounded-full" style={{ backgroundColor: cal.color }} />
                    )}
                    <span className="min-w-0 truncate text-sm">{cal.name ?? t("Senza nome")}</span>
                    {cal.is_default_calendar && <span className="text-xs text-muted-foreground">{t("Principale")}</span>}
                  </label>
                ))}
              </fieldset>
            )}
            {lastSyncText && (
              <p className="text-sm text-muted-foreground">{t("Ultimo aggiornamento: {data}", { data: lastSyncText })}</p>
            )}
          </>
        )}
      </SchedaCollegamento>

      <AlertDialog open={disconnectOpen} onOpenChange={setDisconnectOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("Scollegare Outlook Calendar?")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("Gli impegni di Outlook non si aggiorneranno più. Quelli nel tuo Outlook restano dove sono e puoi ricollegarlo quando vuoi.")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={disconnectMutation.isPending}>{t("Annulla")}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => disconnectMutation.mutate()}
              disabled={disconnectMutation.isPending}
            >
              {t("Scollega")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
