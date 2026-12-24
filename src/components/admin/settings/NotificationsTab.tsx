import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { AvvisoArancio } from "@/components/admin/settings/AvvisoArancio";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Building2, Clock, MessageSquare, CreditCard, Pause, Users, Loader2, Info, AlertTriangle, type LucideIcon } from "lucide-react";
import { toast } from "sonner";

interface Prefs {
  new_company: boolean;
  trial_expiring: boolean;
  new_ticket: boolean;
  payment_failed_alert: boolean;
  company_suspended_alert: boolean;
  new_referral_signup: boolean;
  new_company_email: boolean;
  trial_expiring_email: boolean;
  new_ticket_email: boolean;
  payment_failed_alert_email: boolean;
  company_suspended_alert_email: boolean;
  new_referral_signup_email: boolean;
}

const defaults: Prefs = {
  new_company: true,
  trial_expiring: true,
  new_ticket: true,
  payment_failed_alert: true,
  company_suspended_alert: true,
  new_referral_signup: false,
  new_company_email: true,
  trial_expiring_email: true,
  new_ticket_email: true,
  payment_failed_alert_email: true,
  company_suspended_alert_email: true,
  new_referral_signup_email: false,
};

const SELECT_COLS = "new_company, trial_expiring, new_ticket, payment_failed_alert, company_suspended_alert, new_referral_signup, new_company_email, trial_expiring_email, new_ticket_email, payment_failed_alert_email, company_suspended_alert_email, new_referral_signup_email";

type EventKey = "new_company" | "trial_expiring" | "new_ticket" | "payment_failed_alert" | "company_suspended_alert" | "new_referral_signup";

interface NotifItem {
  key: EventKey;
  icon: LucideIcon;
  label: string;
  desc: string;
}

const items: NotifItem[] = [
  { key: "new_company", icon: Building2, label: "Nuova azienda registrata", desc: "Quando una nuova azienda si registra sulla piattaforma" },
  { key: "trial_expiring", icon: Clock, label: "Trial in scadenza", desc: "Quando un periodo di prova sta per scadere" },
  { key: "new_ticket", icon: MessageSquare, label: "Nuovo ticket di supporto", desc: "Per ogni nuovo ticket di assistenza aperto" },
  { key: "payment_failed_alert", icon: CreditCard, label: "Pagamento fallito", desc: "Quando un'azienda ha un pagamento non riuscito" },
  { key: "company_suspended_alert", icon: Pause, label: "Azienda sospesa", desc: "Quando un'azienda viene sospesa automaticamente" },
  { key: "new_referral_signup", icon: Users, label: "Nuovo referral", desc: "Quando un referrer porta una nuova registrazione" },
];

/**
 * Preferenze notifiche del super admin (tabella `admin_notification_prefs`).
 *
 * ONESTÀ (30/10/2026): nessuna edge function né funzione del database legge `admin_notification_prefs`:
 * gli avvisi partono (o non partono) a prescindere da questi interruttori. La pagina lo dice in alto.
 */
function AvvisoNonUsate() {
  return (
    <AvvisoArancio icona={Info} titolo="Queste preferenze non sono ancora usate dagli avvisi">
      Le scelte si salvano, ma oggi nessun avviso le legge: accenderle o spegnerle non cambia cosa ricevi.
    </AvvisoArancio>
  );
}

export default function NotificationsTab() {
  const { user } = useAuth();
  const queryClient = useQueryClient();

  const { data: prefs = defaults, isLoading, isError, refetch } = useQuery({
    queryKey: ["admin-notification-prefs"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("admin_notification_prefs")
        .select(SELECT_COLS)
        .eq("user_id", user!.id)
        .maybeSingle();
      if (error) throw error;
      if (!data) return defaults;
      return data as unknown as Prefs;
    },
    enabled: !!user,
  });

  const mutation = useMutation({
    mutationFn: async (updated: Prefs) => {
      const { error } = await supabase
        .from("admin_notification_prefs")
        .upsert({ user_id: user!.id, ...updated }, { onConflict: "user_id" });
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-notification-prefs"] });
      toast.success("Preferenze aggiornate");
    },
    onError: () => toast.error("Errore nel salvataggio"),
  });

  const toggle = (key: keyof Prefs) => {
    const updated = { ...prefs, [key]: !prefs[key] };
    mutation.mutate(updated);
  };

  if (isError) {
    // Un errore non va mostrato come «tutto acceso»: i valori di partenza sembrerebbero quelli salvati.
    return (
      <div className="space-y-3">
        <AvvisoNonUsate />
        <Alert variant="destructive">
          <AlertTriangle className="h-4 w-4" />
          <AlertDescription className="flex flex-wrap items-center gap-3">
            Non riesco a leggere le preferenze.
            <Button size="sm" variant="outline" onClick={() => void refetch()}>Riprova</Button>
          </AlertDescription>
        </Alert>
      </div>
    );
  }

  if (isLoading) {
    return (
      <Card>
        <CardContent className="flex justify-center py-8">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-3">
      <AvvisoNonUsate />
      <Card className="overflow-hidden">
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="max-sm:pl-3 max-sm:pr-1">Avviso</TableHead>
                <TableHead className="max-md:hidden">Quando arriva</TableHead>
                <TableHead className="w-28 text-center max-sm:w-16 max-sm:px-2">In-app</TableHead>
                <TableHead className="w-28 text-center max-sm:w-16 max-sm:px-2">Email</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map(({ key, icon: Icon, label, desc }) => {
                const emailKey = `${key}_email` as keyof Prefs;
                return (
                  <TableRow key={key}>
                    <TableCell className="font-medium max-sm:py-3 max-sm:pl-3 max-sm:pr-1">
                      <span className="flex items-center gap-2"><Icon aria-hidden="true" className="h-4 w-4 shrink-0 text-muted-foreground" />{label}</span>
                    </TableCell>
                    <TableCell className="text-muted-foreground max-md:hidden">{desc}</TableCell>
                    <TableCell className="text-center max-sm:px-2">
                      <Switch aria-label={`${label}: nell'app`} checked={prefs[key]} onCheckedChange={() => toggle(key)} disabled={mutation.isPending} />
                    </TableCell>
                    <TableCell className="text-center max-sm:px-2">
                      <Switch aria-label={`${label}: per email`} checked={prefs[emailKey]} onCheckedChange={() => toggle(emailKey)} disabled={mutation.isPending} />
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}
