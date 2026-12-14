import { CalendarBrand } from "@/components/integrations/CalendarBrand";
import { useState } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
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
import {
  CheckCircle2,
  AlertTriangle,
  CalendarDays,
  Trash2,
  RefreshCw,
  ExternalLink,
} from "lucide-react";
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
  const [editingPrimary, setEditingPrimary] = useState(false);

  const getAccessToken = async () => {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session?.access_token) throw new Error(t("Sessione scaduta: accedi di nuovo."));
    return session.access_token;
  };

  // Connection status
  const { data: connection, isLoading: loadingConn, isError: connectionError, error: connectionLoadError, refetch: refetchConnection, isFetching: connectionFetching } = useQuery({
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
      toast.error(t("Inserisci Apple ID e App-Specific Password"));
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(appleId.trim())) {
      toast.error(t("Inserisci un Apple ID email valido"));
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
        toast.error(res.data?.error || t("Connessione fallita"));
        return;
      }
      toast.success(t("Apple Calendar collegato con successo!"));
      setAppleId("");
      setAppPassword("");
      void queryClient.invalidateQueries({ queryKey: ["team-calendars"] });
      queryClient.invalidateQueries({ queryKey: ["apple-calendar-connection"] });
      queryClient.invalidateQueries({ queryKey: ["apple-calendar-settings"] });
      queryClient.invalidateQueries({ queryKey: ["apple-calendars-list"] });
    } catch (e: any) {
      toast.error(e.message || t("Errore di connessione"));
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
      toast.success(t("Apple Calendar disconnesso"));
      void queryClient.invalidateQueries({ queryKey: ["team-calendars"] });
      queryClient.invalidateQueries({ queryKey: ["apple-calendar-connection"] });
      queryClient.invalidateQueries({ queryKey: ["apple-calendar-settings"] });
      queryClient.invalidateQueries({ queryKey: ["apple-calendars-list"] });
    },
    onError: (e: Error) => toast.error(e.message),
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
    onError: (e: Error) => toast.error(e.message),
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
        toast.error(res.data?.error || t("Errore durante la sincronizzazione"));
        return;
      }
      toast.success(t("Sincronizzazione completata"), {
        description: `${res.data?.pulled ?? 0} eventi importati`,
      });
      queryClient.invalidateQueries({ queryKey: ["apple-busy-slots"] });
    } catch (e: any) {
      toast.error(e.message || t("Errore sincronizzazione"));
    } finally {
      setSyncing(false);
    }
  };

  if (loadingConn) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-3 text-base"><CalendarBrand provider="apple"/>{t("Apple Calendar (iCloud)")}</CardTitle>
          <CardDescription>{t("Controllo lo stato del collegamento Apple Calendar...")}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-20 w-full" />
        </CardContent>
      </Card>
    );
  }

  if (connectionError) {
    return (
      <Card className="border-destructive/30">
        <CardHeader>
          <CardTitle className="flex items-center gap-3 text-base"><CalendarBrand provider="apple"/>{t("Apple Calendar (iCloud)")}</CardTitle>
          <CardDescription>{t("Non riesco a controllare Apple Calendar in questo momento.")}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex gap-2 rounded-lg bg-destructive/5 p-3 text-sm text-destructive">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{connectionLoadError instanceof Error ? connectionLoadError.message : t("Controllo collegamento non riuscito.")}</span>
          </div>
          <Button variant="outline" onClick={() => refetchConnection()} disabled={connectionFetching}>
            {connectionFetching ? <RefreshCw className="mr-2 h-4 w-4 animate-spin" /> : null}
            {t("Riprova")}
          </Button>
        </CardContent>
      </Card>
    );
  }

  // NOT CONNECTED
  if (!isConnected) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-3 text-base"><CalendarBrand provider="apple"/>{t("Apple Calendar (iCloud)")}</CardTitle>
          <CardDescription>
            {t("Collega Apple Calendar tramite CalDAV per sincronizzare gli appuntamenti e bloccare gli slot occupati.")}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          <div className="rounded-lg border bg-muted/30 p-4 text-sm space-y-2">
            <p className="font-medium">{t("Come ottenere una App-Specific Password:")}</p>
            <ol className="list-decimal list-inside space-y-1 text-muted-foreground">
              <li>
                {t("Vai su")}{" "}
                <a
                  href="https://appleid.apple.com/account/manage"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-primary underline inline-flex items-center gap-1"
                >
                  appleid.apple.com <ExternalLink className="h-3 w-3" />
                </a>
              </li>
              <li>{t("Accedi e vai su \"Sicurezza dell'account\"")}</li>
              <li>{t("Clicca \"Genera password\" sotto \"Password specifiche per app\"")}</li>
              <li>{t("Dai un nome (es. \"Edilizia in Cloud\") e copia la password generata")}</li>
            </ol>
          </div>

          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="apple-id">{t("Apple ID (email)")}</Label>
              <Input
                id="apple-id"
                type="email"
                placeholder="tuoemail@icloud.com"
                value={appleId}
                onChange={(e) => setAppleId(e.target.value)}
                autoComplete="username"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="app-password">{t("App-Specific Password")}</Label>
              <Input
                id="app-password"
                type="password"
                placeholder="xxxx-xxxx-xxxx-xxxx"
                value={appPassword}
                onChange={(e) => setAppPassword(e.target.value)}
                autoComplete="current-password"
              />
            </div>
            <Button
              onClick={handleConnect}
              disabled={connecting || !appleId || !appPassword}
              className="w-full"
            >
              {connecting ? (
                <>
                  <RefreshCw className="h-4 w-4 mr-2 animate-spin" />
                  {t("Connessione in corso...")}
                </>
              ) : (
                <>
                  <CalendarDays className="h-4 w-4 mr-2" />
                  {t("Connetti Apple Calendar")}
                </>
              )}
            </Button>
          </div>
        </CardContent>
      </Card>
    );
  }

  // CONNECTED
  const primaryCal = appleCalendars.find((c) => c.url === settings?.primary_calendar_url);
  const statusBadge =
    connection?.status === "connected" ? (
      <Badge variant="default" className="bg-green-500 hover:bg-green-600 text-white gap-1">
        <CheckCircle2 className="h-3 w-3" />
        {t("Connesso")}
      </Badge>
    ) : connection?.status === "auth_failed" ? (
      <Badge variant="destructive" className="gap-1">
        <AlertTriangle className="h-3 w-3" />
        {t("Errore autenticazione")}
      </Badge>
    ) : (
      <Badge variant="secondary" className="gap-1">{t("Disconnesso")}</Badge>
    );

  return (
    <div className="space-y-4">
      {/* Connected account card */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-3 text-base"><CalendarBrand provider="apple"/>{t("Apple Calendar (iCloud)")}</CardTitle>
          <CardDescription>{t("Il tuo account Apple Calendar è collegato via CalDAV.")}</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="flex items-center justify-between p-3 rounded-lg border bg-muted/30">
            <div className="flex items-center gap-3">
              <div className="h-10 w-10 rounded-lg bg-primary/10 flex items-center justify-center">
                <CalendarDays className="h-5 w-5 text-primary" />
              </div>
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-medium text-sm">{t("Apple Calendar")}</span>
                  {statusBadge}
                </div>
                <p className="text-xs text-muted-foreground">
                  {connection?.apple_id_email || t("Account collegato")}
                </p>
                {connection?.last_sync_at && (
                  <p className="text-xs text-muted-foreground">{t("Ultima sync: {valore}", { valore: new Date(connection.last_sync_at).toLocaleString(intlCampo()) })}</p>
                )}
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={handleSync}
                disabled={syncing}
                className="gap-1.5"
              >
                <RefreshCw className={`h-4 w-4 ${syncing ? "animate-spin" : ""}`} />
                <span className="hidden sm:inline">{t("Sincronizza")}</span>
              </Button>
              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="text-destructive hover:text-destructive"
                    disabled={disconnectMut.isPending}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>{t("Disconnetti Apple Calendar?")}</AlertDialogTitle>
                    <AlertDialogDescription>
                      {t("Questa azione rimuoverà tutte le sincronizzazioni e gli slot occupati di Apple Calendar dal CRM. Gli appuntamenti originali in Apple Calendar non verranno eliminati.")}
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>{t("Annulla")}</AlertDialogCancel>
                    <AlertDialogAction
                      onClick={() => disconnectMut.mutate()}
                      className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                    >
                      {t("Disconnetti")}
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            </div>
          </div>

          {connection?.last_error && (
            <div className="flex items-center gap-2 mt-3 p-2 rounded bg-destructive/10 text-destructive text-xs">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>{connection.last_error}</span>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Calendar configuration */}
      <Card>
        <CardHeader>
          <CardTitle>{t("Configurazione del calendario")}</CardTitle>
          <CardDescription>{t("Seleziona il calendario principale su cui sincronizzare gli appuntamenti CRM")}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex items-center justify-between py-2">
            <div className="flex-1">
              <p className="font-medium text-sm">{t("Calendario principale")}</p>
              <p className="text-sm text-muted-foreground">
                {primaryCal ? primaryCal.name : t("Nessun calendario selezionato")}
              </p>
            </div>
            {editingPrimary ? (
              <div className="flex items-center gap-2">
                {loadingCals ? (
                  <Skeleton className="h-9 w-[220px]" />
                ) : (
                  <Select
                    value={settings?.primary_calendar_url || ""}
                    onValueChange={(val) => {
                      const cal = appleCalendars.find((c) => c.url === val);
                      updateSettings.mutate({
                        primary_calendar_url: val,
                        primary_calendar_name: cal?.name || null,
                      });
                      setEditingPrimary(false);
                    }}
                  >
                    <SelectTrigger className="w-[220px]">
                      <SelectValue placeholder={t("Seleziona calendario")} />
                    </SelectTrigger>
                    <SelectContent>
                      {appleCalendars.map((c) => (
                        <SelectItem key={c.url} value={c.url}>
                          {c.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
                <Button variant="ghost" size="sm" onClick={() => setEditingPrimary(false)}>
                  {t("Annulla")}
                </Button>
              </div>
            ) : (
              <Button variant="outline" size="sm" onClick={() => setEditingPrimary(true)}>
                {primaryCal ? t("Modifica") : t("Seleziona")}
              </Button>
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
