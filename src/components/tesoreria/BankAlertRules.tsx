import { useEffect, useState } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { Bell, Plus, Trash2, AlertTriangle, Wallet, CreditCard, Clock } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { parsePositiveAmount } from "@/lib/treasury";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

const ruleTypeLabels: Record<string, { label: string; icon: any; unit: string }> = {
  balance_below: { label: "Saldo sotto soglia", icon: Wallet, unit: "€" },
  large_debit: { label: "Addebito superiore a", icon: CreditCard, unit: "€" },
  unreconciled_days: { label: "Transazioni non riconciliate da", icon: AlertTriangle, unit: "giorni" },
  connection_expiring: { label: "Connessione in scadenza entro", icon: Clock, unit: "giorni" },
};

interface Props {
  companyId: string;
}

export default function BankAlertRules({ companyId }: Props) {
  const t = useT();
  const [rules, setRules] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [showAdd, setShowAdd] = useState(false);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [pendingActionId, setPendingActionId] = useState<string | null>(null);
  const [newRule, setNewRule] = useState({
    rule_type: "balance_below",
    threshold: "",
    days_threshold: "",
    notify_email: false,
    notify_inapp: true,
  });

  useEffect(() => {
    if (companyId) void loadRules();
    else {
      setRules([]);
      setLoading(false);
    }
  }, [companyId]);

  async function loadRules() {
    setLoading(true);
    setLoadError(null);
    try {
      const { data, error } = await supabase
        .from("bank_alert_rules")
        .select("*")
        .eq("company_id", companyId)
        .order("created_at", { ascending: false });
      if (error) throw error;
      setRules(data || []);
    } catch (e: any) {
      setLoadError(e.message || t("Impossibile caricare gli alert"));
      toast.error(t("Errore caricamento alert finanziari"));
    } finally {
      setLoading(false);
    }
  }

  async function handleAdd() {
    if (!companyId) {
      toast.error(t("Azienda non disponibile"));
      return;
    }

    const isDateBased = ["unreconciled_days", "connection_expiring"].includes(newRule.rule_type);
    const thresholdValue = isDateBased
      ? Number.parseInt(newRule.days_threshold, 10)
      : parsePositiveAmount(newRule.threshold);

    if (!thresholdValue || thresholdValue <= 0) {
      toast.error(isDateBased ? t("Inserisci un numero di giorni valido") : t("Inserisci una soglia maggiore di zero"));
      return;
    }

    const payload: any = {
      company_id: companyId,
      rule_type: newRule.rule_type,
      notify_email: false, // disabilitato: funzionalità email non ancora attiva
      notify_inapp: newRule.notify_inapp,
      is_active: true,
    };

    if (isDateBased) {
      payload.days_threshold = thresholdValue;
    } else {
      payload.threshold = thresholdValue;
    }

    setSaving(true);
    try {
      const { error } = await supabase.from("bank_alert_rules").insert(payload);
      if (error) throw error;
      toast.success(t("Alert creato"));
      setShowAdd(false);
      setNewRule({ rule_type: "balance_below", threshold: "", days_threshold: "", notify_email: false, notify_inapp: true });
      await loadRules();
    } catch (e: any) {
      toast.error("Errore: " + e.message);
    } finally {
      setSaving(false);
    }
  }

  async function handleToggle(id: string, isActive: boolean) {
    setPendingActionId(id);
    try {
      const { error } = await supabase
        .from("bank_alert_rules")
        .update({ is_active: !isActive })
        .eq("id", id)
        .eq("company_id", companyId);
      if (error) throw error;
      await loadRules();
    } catch (e: any) {
      toast.error("Errore: " + e.message);
    } finally {
      setPendingActionId(null);
    }
  }

  async function handleDelete() {
    if (!deleteId) return;
    setPendingActionId(deleteId);
    try {
      const { error } = await supabase
        .from("bank_alert_rules")
        .delete()
        .eq("id", deleteId)
        .eq("company_id", companyId);
      if (error) throw error;
      toast.success(t("Alert eliminato"));
      setDeleteId(null);
      await loadRules();
    } catch (e: any) {
      toast.error("Errore: " + e.message);
    } finally {
      setPendingActionId(null);
    }
  }

  if (loading) {
    return <div className="space-y-3">{[1, 2].map((i) => <Skeleton key={i} className="h-20" />)}</div>;
  }

  return (
    <div className="space-y-4">
      <div className="flex justify-between items-center">
        <h3 className="font-semibold flex items-center gap-2">
          <Bell className="h-4 w-4" /> {t("Alert Finanziari")}
        </h3>
        <Button size="sm" onClick={() => setShowAdd(true)}>
          <Plus className="h-4 w-4 mr-1" /> {t("Nuovo Alert")}
        </Button>
      </div>

      {loadError && (
        <Card className="border-destructive/30">
          <CardContent className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm text-destructive">{loadError}</p>
            <Button variant="outline" size="sm" onClick={() => loadRules()}>{t("Riprova")}</Button>
          </CardContent>
        </Card>
      )}

      {rules.length === 0 ? (
        <Card>
          <CardContent className="py-8 text-center text-muted-foreground">
            {t("Nessun alert configurato. Crea un alert per ricevere notifiche automatiche.")}
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-2">
          {rules.map((rule) => {
            const info = ruleTypeLabels[rule.rule_type] || { label: rule.rule_type, icon: Bell, unit: "" };
            const Icon = info.icon;
            const isDateBased = ["unreconciled_days", "connection_expiring"].includes(rule.rule_type);
            const value = isDateBased ? rule.days_threshold : rule.threshold;
            return (
              <Card key={rule.id} className={!rule.is_active ? "opacity-50" : ""}>
                <CardContent className="flex items-center justify-between py-3">
                  <div className="flex items-center gap-3">
                    <Icon className="h-5 w-5 text-muted-foreground" />
                    <div>
                      <p className="text-sm font-medium">{t(info.label)}: {value} {info.unit === "giorni" ? t("giorni") : info.unit}</p>
                      <div className="flex gap-2 mt-1">
                        {rule.notify_email && <Badge variant="outline" className="text-xs">Email</Badge>}
                        {rule.notify_inapp && <Badge variant="outline" className="text-xs">{t("In-app")}</Badge>}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <Switch checked={rule.is_active} disabled={pendingActionId === rule.id} onCheckedChange={() => handleToggle(rule.id, rule.is_active)} />
                    <Button aria-label={t("Elimina")} variant="ghost" size="icon" disabled={pendingActionId === rule.id} onClick={() => setDeleteId(rule.id)}>
                      <Trash2 className="h-4 w-4 text-destructive" />
                    </Button>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {/* Add Dialog */}
      <Dialog open={showAdd} onOpenChange={setShowAdd}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("Nuovo Alert Finanziario")}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div>
              <Label>{t("Tipo di alert")}</Label>
              <Select value={newRule.rule_type} onValueChange={(v) => setNewRule({ ...newRule, rule_type: v })}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {Object.entries(ruleTypeLabels).map(([key, val]) => (
                    <SelectItem key={key} value={key}>{t(val.label)}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label>
                {t("Soglia ({unita})", { unita: ruleTypeLabels[newRule.rule_type]?.unit === "giorni" ? t("giorni") : ruleTypeLabels[newRule.rule_type]?.unit || "" })}
              </Label>
              {["unreconciled_days", "connection_expiring"].includes(newRule.rule_type) ? (
                <Input
                  type="number"
                  min="1"
                  placeholder={t("Es: 7")}
                  value={newRule.days_threshold}
                  onChange={(e) => setNewRule({ ...newRule, days_threshold: e.target.value })}
                />
              ) : (
                <Input
                  type="number"
                  min="0.01"
                  step="0.01"
                  placeholder={t("Es: 5000")}
                  value={newRule.threshold}
                  onChange={(e) => setNewRule({ ...newRule, threshold: e.target.value })}
                />
              )}
            </div>
            <div className="flex items-center gap-4">
              <TooltipProvider>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <div className="flex items-center gap-2 opacity-50 cursor-not-allowed">
                      <Switch disabled={true} checked={false} />
                      <span className="text-sm text-muted-foreground">{t("Notifica via email (prossimamente)")}</span>
                    </div>
                  </TooltipTrigger>
                  <TooltipContent>
                    <p>{t("L'invio email sarà disponibile nei prossimi aggiornamenti.")}</p>
                  </TooltipContent>
                </Tooltip>
              </TooltipProvider>
              <div className="flex items-center gap-2">
                <Switch checked={newRule.notify_inapp} onCheckedChange={(v) => setNewRule({ ...newRule, notify_inapp: v })} />
                <Label>{t("In-app")}</Label>
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowAdd(false)} disabled={saving}>{t("Annulla")}</Button>
            <Button onClick={handleAdd} disabled={saving}>{saving ? t("Creazione...") : t("Crea Alert")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete confirm */}
      <AlertDialog open={!!deleteId} onOpenChange={() => setDeleteId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("Elimina alert")}</AlertDialogTitle>
            <AlertDialogDescription>{t("L'alert verrà eliminato definitivamente.")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("Annulla")}</AlertDialogCancel>
            <AlertDialogAction onClick={handleDelete} disabled={!!pendingActionId}>
              {pendingActionId ? t("Eliminazione...") : t("Elimina")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
