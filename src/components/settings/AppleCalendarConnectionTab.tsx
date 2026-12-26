import { CalendarBrand } from "@/components/integrations/CalendarBrand";
import { useState } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AvvisoDaSistemare, EtichettaStato, SchedaCollegamento } from "./SchedaCollegamento";
import { motivoDelRifiuto } from "@/lib/impostazioni/erroriPerUtente";
import { Skeleton } from "@/components/ui/skeleton";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ExternalLink, RefreshCw } from "lucide-react";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";

type AppleCalendar = {
  url: string;
  name: string;
  color: string;
  ctag: string;
};

const CONNECTION_TIMEOUT_MS = 8_000;

function withConnectionTimeout<T>(promise: PromiseLike<T>, label: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const timeoutId = window.setTimeout(() => reject(new Error(`${label}: controllo collegamento troppo lento.`)), CONNECTION_TIMEOUT_MS);
    promise.then(
      (value) => {
        window.clearTimeout(timeoutId);
        resolve(value);
      },
      (error) => {
        window.clearTimeout(timeoutId);
        reject(error);
      },
    );
  });
}

export default function AppleCalendarConnectionTab() {
  const t = useT();
  const { effectiveCompany, user } = useAuth();
  const companyId = effectiveCompany?.id;
  const userId = user?.id;
  const queryClient = useQueryClient();

  const [appleId, setAppleId] = useState("");
  const [appPassword, setAppPassword] = useState("");
  const [connecting, setConnecting] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [moduloRichiesto, setModuloRichiesto] = useState(false);

  const getAccessToken = async () => {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session?.access_token) throw new Error(t("Sessione scaduta: accedi di nuovo."));
    return session.access_token;
  };

  // Connection status
  const { data: connection, isLoading: loadingConn, isError: connectionError, refetch: refetchConnection, isFetching: connectionFetching } = useQuery({
    queryKey: ["apple-calendar-connection", companyId, userId],
    queryFn: async () => {
      if (!companyId || !userId) return null;
      const { data, error } = await withConnectionTimeout(
        supabase
          .from("apple_calendar_connections")
          // Mai la password cifrata: il database non la concede più al browser.
          .select("id, company_id, user_id, apple_id_email, caldav_principal_url, caldav_home_url, status, last_sync_at, last_error, ctag, created_at, updated_at")
          .eq("company_id", companyId)
          .eq("user_id", userId)
          .maybeSingle(),
        "Apple Calendar",
      );
      if (error) throw error;
      return data;
    },
    enabled: !!companyId && !!userId,
    retry: false,
  });

  // Settings
  const { data: settings } = useQuery({
    queryKey: ["apple-calendar-settings", companyId, userId],
    queryFn: async () => {
      if (!companyId || !userId) return null;
      const { data } = await supabase
        .from("apple_calendar_settings")
        .select("*")
        .eq("company_id", companyId)
        .eq("user_id", userId)
        .maybeSingle();
      return data;
    },
    enabled: !!companyId && !!userId,
  });

  // Available calendars (only when connected)
  const { data: appleCalendars = [], isLoading: loadingCals } = useQuery({
    queryKey: ["apple-calendars-list", companyId, userId],
    queryFn: async () => {
      if (!companyId) return [];
      const token = await getAccessToken();
      const res = await supabase.functions.invoke("apple-calendar-auth", {
        body: { action: "list-calendars", companyId },
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.error) throw new Error(res.error.message);
      return (res.data?.calendars || []) as AppleCalendar[];
    },
    enabled: !!companyId && connection?.status === "connected",
  });

  const isConnected = connection?.status === "connected";

  // Connect
  const handleConnect = async () => {
    if (!appleId || !appPassword) {
      toast.error(t("Scrivi l'email e la password dedicata."));
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(appleId.trim())) {
      toast.error(t("L'indirizzo email non è valido."));
      return;
    }
    setConnecting(true);
    try {
      const token = await getAccessToken();
      const res = await supabase.functions.invoke("apple-calendar-auth", {
        body: { action: "connect", companyId, appleId: appleId.trim(), appPassword },
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.error || res.data?.error) {
        toast.error(t("Collegamento non completato"), { description: t("Controlla l'email e la password dedicata, poi riprova.") });
        return;
      }
      toast.success(t("Apple Calendar collegato"));
      setAppleId("");
      setAppPassword("");
      setModuloRichiesto(false);
      void queryClient.invalidateQueries({ queryKey: ["team-calendars"] });
      queryClient.invalidateQueries({ queryKey: ["apple-calendar-connection"] });
      queryClient.invalidateQueries({ queryKey: ["apple-calendar-settings"] });
      queryClient.invalidateQueries({ queryKey: ["apple-calendars-list"] });
    } catch (e: unknown) {
      toast.error(t("Collegamento non completato"), { description: motivoDelRifiuto(e, t("Riprova tra qualche secondo.")) });
    } finally {
      setConnecting(false);
    }
  };

  // Disconnect mutation
  const disconnectMut = useMutation({
    mutationFn: async () => {
      const token = await getAccessToken();
      const res = await supabase.functions.invoke("apple-calendar-auth", {
        body: { action: "disconnect", companyId },
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.error) throw new Error(res.error.message);
    },
    onSuccess: () => {
      toast.success(t("Apple Calendar scollegato"));
      void queryClient.invalidateQueries({ queryKey: ["team-calendars"] });
      queryClient.invalidateQueries({ queryKey: ["apple-calendar-connection"] });
      queryClient.invalidateQueries({ queryKey: ["apple-calendar-settings"] });
      queryClient.invalidateQueries({ queryKey: ["apple-calendars-list"] });
    },
    onError: (e: Error) => toast.error(t("Scollegamento non riuscito"), { description: motivoDelRifiuto(e, t("Riprova tra qualche secondo.")) }),
  });

  // Update settings
  const updateSettings = useMutation({
    mutationFn: async (updates: import("@/integrations/supabase/types").Database["public"]["Tables"]["apple_calendar_settings"]["Update"]) => {
      if (!companyId || !userId) throw new Error("Missing context");
      const { error } = await supabase
        .from("apple_calendar_settings")
        .update(updates)
        .eq("company_id", companyId)
        .eq("user_id", userId);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success(t("Impostazioni salvate"));
      void queryClient.invalidateQueries({ queryKey: ["team-calendars"] });
      queryClient.invalidateQueries({ queryKey: ["apple-calendar-settings"] });
    },
    onError: (e: Error) => toast.error(t("Preferenze non salvate"), { description: motivoDelRifiuto(e, t("Riprova tra qualche secondo.")) }),
  });

  // Manual sync
  const handleSync = async () => {
    if (!companyId) return;
    setSyncing(true);
    try {
      const token = await getAccessToken();
      const res = await supabase.functions.invoke("apple-calendar-sync", {
        body: { action: "pull-busy-slots", companyId },
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.error || res.data?.error) {
        toast.error(t("Calendario non aggiornato"), { description: t("Riprova tra qualche secondo.") });
        return;
      }
      toast.success(t("Calendario aggiornato"));
      queryClient.invalidateQueries({ queryKey: ["apple-busy-slots"] });
    } catch (e: unknown) {
      toast.error(t("Calendario non aggiornato"), { description: motivoDelRifiuto(e, t("Riprova tra qualche secondo.")) });
    } finally {
      setSyncing(false);
    }
  };

  if (!companyId || !userId) return null;

  const daRicollegare = !!connection && !isConnected;
  const moduloAperto = moduloRichiesto && !isConnected;
  const primaryCal = appleCalendars.find((c) => c.url === settings?.primary_calendar_url);

  return (
    <SchedaCollegamento
      icona={<CalendarBrand provider="apple" />}
      titolo="Apple Calendar"
      descrizione={connection?.apple_id_email || t("Per chi usa il calendario di iPhone, iPad o Mac.")}
      caricamento={loadingConn}
      stato={connectionError
        ? <EtichettaStato tono="attenzione">{t("Stato non disponibile")}</EtichettaStato>
        : isConnected
          ? <EtichettaStato tono="attivo">{t("Collegato")}</EtichettaStato>
          : daRicollegare
            ? <EtichettaStato tono="attenzione">{t("Da ricollegare")}</EtichettaStato>
            : <EtichettaStato tono="spento">{t("Non collegato")}</EtichettaStato>}
      azione={connectionError
        ? (
          <Button variant="outline" onClick={() => refetchConnection()} disabled={connectionFetching}>
            {connectionFetching && <RefreshCw className="mr-2 h-4 w-4 animate-spin" />}
            {t("Riprova")}
          </Button>
        )
        : isConnected
          ? (
            <>
              <Button variant="outline" onClick={handleSync} disabled={syncing}>
                <RefreshCw className={`mr-2 h-4 w-4 ${syncing ? "animate-spin" : ""}`} />
                {t("Aggiorna ora")}
              </Button>
              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <Button variant="ghost" className="text-muted-foreground" disabled={disconnectMut.isPending}>{t("Scollega")}</Button>
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>{t("Scollegare Apple Calendar?")}</AlertDialogTitle>
                    <AlertDialogDescription>
                      {t("Gli impegni di Apple non bloccheranno più i tuoi orari. Gli appuntamenti su iPhone e Mac restano dove sono.")}
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>{t("Annulla")}</AlertDialogCancel>
                    <AlertDialogAction onClick={() => disconnectMut.mutate()}>{t("Scollega")}</AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            </>
          )
          : !moduloAperto && (
            <Button variant="outline" onClick={() => setModuloRichiesto(true)}>{daRicollegare ? t("Ricollega") : t("Collega")}</Button>
          )}
    >
      {moduloAperto && !connectionError && (
        <form
          className="grid gap-6 grid-cols-[repeat(auto-fit,minmax(min(100%,18rem),1fr))]"
          onSubmit={(e) => { e.preventDefault(); void handleConnect(); }}
        >
          <div className="text-sm">
            <p className="font-medium">{t("Prima crea una password dedicata")}</p>
            <p className="mt-1 text-muted-foreground">{t("Apple non accetta la tua password normale: ne serve una solo per Edilizia in Cloud.")}</p>
            <ol className="mt-3 list-inside list-decimal space-y-1.5 text-muted-foreground">
              <li>
                {t("Vai su")}{" "}
                <a
                  href="https://account.apple.com/account/manage"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-primary underline underline-offset-2"
                >
                  account.apple.com <ExternalLink className="h-3 w-3" aria-hidden="true" />
                </a>
              </li>
              <li>{t("Apri «Password specifiche per le app» e creane una nuova.")}</li>
              <li>{t("Copiala e incollala qui.")}</li>
            </ol>
          </div>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="apple-id">{t("Email del tuo account Apple")}</Label>
              <Input
                id="apple-id"
                type="email"
                placeholder="nome@icloud.com"
                value={appleId}
                onChange={(e) => setAppleId(e.target.value)}
                autoComplete="off"
                autoFocus
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="app-password">{t("Password dedicata")}</Label>
              <Input
                id="app-password"
                type="password"
                placeholder="xxxx-xxxx-xxxx-xxxx"
                value={appPassword}
                onChange={(e) => setAppPassword(e.target.value)}
                autoComplete="off"
              />
            </div>
            <div className="flex flex-wrap justify-end gap-2">
              <Button
                type="button"
                variant="ghost"
                disabled={connecting}
                onClick={() => { setModuloRichiesto(false); setAppleId(""); setAppPassword(""); }}
              >
                {t("Annulla")}
              </Button>
              <Button type="submit" disabled={connecting || !appleId || !appPassword}>
                {connecting && <RefreshCw className="mr-2 h-4 w-4 animate-spin" />}
                {connecting ? t("Connessione in corso...") : t("Collega")}
              </Button>
            </div>
          </div>
        </form>
      )}

      {isConnected && (
        <>
          {connection?.last_error && (
            <AvvisoDaSistemare titolo={t("L'ultimo aggiornamento non è riuscito.")}>
              {t("Premi «Aggiorna ora»; se succede ancora, ricollega il calendario.")}
            </AvvisoDaSistemare>
          )}
          <div className="grid items-end gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="apple-calendario">{t("Calendario principale")}</Label>
              {loadingCals ? (
                <Skeleton className="h-10 w-full" />
              ) : (
                <Select
                  value={primaryCal?.url ?? ""}
                  onValueChange={(val) => updateSettings.mutate({
                    primary_calendar_url: val,
                    primary_calendar_name: appleCalendars.find((c) => c.url === val)?.name || null,
                  })}
                >
                  <SelectTrigger id="apple-calendario"><SelectValue placeholder={t("Seleziona calendario")} /></SelectTrigger>
                  <SelectContent>
                    {appleCalendars.map((c) => <SelectItem key={c.url} value={c.url}>{c.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              )}
            </div>
            {connection?.last_sync_at && (
              <p className="text-sm text-muted-foreground sm:pb-2.5">
                {t("Ultimo aggiornamento: {data}", { data: new Date(connection.last_sync_at).toLocaleString(intlCampo(), { dateStyle: "short", timeStyle: "short" }) })}
              </p>
            )}
          </div>
        </>
      )}
    </SchedaCollegamento>
  );
}
