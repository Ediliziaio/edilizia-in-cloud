import { usePermissions } from "@/hooks/usePermissions";
import { useEffect, useState, useRef } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { CreditCard, Eye, EyeOff, Pencil, Check, X } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { formatDistanceToNow } from "date-fns";
import { formatTreasuryCurrency, sumTreasuryByCurrency } from "@/lib/treasury";
import { useT, dateFnsCampo } from "@/lib/campo/lingua/LinguaCampo";

function maskIban(iban: string | null) {
  if (!iban || iban.length < 8) return iban || "—";
  return iban.slice(0, 4) + " •••• •••• •••• •••• " + iban.slice(-4);
}

const accountTypes: Record<string, string> = {
  checking: "Conto Corrente",
  savings: "Risparmio",
  credit: "Credito",
  business: "Business",
};

interface Props {
  companyId: string;
  refreshKey?: number;
}

/**
 * Annotata `string` di proposito: con i tipi del database generati, far dedurre a
 * TypeScript la forma dell'embed `bank_connections(...)` fa esplodere l'inferenza
 * (TS2589). Le righe sono già trattate come `any[]` qui sotto.
 */
const SELECT_CONTI: string = "*, bank_connections(institution_name, institution_logo)";

export default function BankAccountsList({ companyId, refreshKey = 0 }: Props) {
  const tr = useT();
  const { canViewBankBalances } = usePermissions();
  const requestVersion=useRef(0);
  const [accounts, setAccounts] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [showAllIban, setShowAllIban] = useState(false);
  const [shownIbans, setShownIbans] = useState<Set<string>>(new Set());
  const [editingName, setEditingName] = useState<string | null>(null);
  const [editValue, setEditValue] = useState("");
  const [savingNameId, setSavingNameId] = useState<string | null>(null);

  useEffect(() => {
    if (companyId) void loadAccounts();
    else {
      requestVersion.current++;
      setAccounts([]);
      setLoading(false);
    }
  }, [companyId, refreshKey, canViewBankBalances]);

  async function loadAccounts() {
    const version=++requestVersion.current;
    setLoading(true);
    setLoadError(null);
    try {
      const { data, error } = await supabase
        .from("bank_accounts_operativi")
        .select(SELECT_CONTI)
        .eq("company_id", companyId)
        .eq("is_active", true)
        .neq("is_manual", true) // i conti manuali hanno il loro pannello dedicato
        .order("created_at");
      if(version!==requestVersion.current)return;
      if (error) throw error;
      setAccounts(data || []);
    } catch (e: any) {
      if(version!==requestVersion.current)return;
      setLoadError(e.message || tr("Impossibile caricare i conti"));
      toast.error(tr("Errore caricamento conti bancari"));
    } finally {
      if(version===requestVersion.current)setLoading(false);
    }
  }

  async function saveName(accountId: string) {
    const displayName = editValue.trim();
    if (!displayName) {
      toast.error(tr("Il nome del conto non può essere vuoto"));
      return;
    }

    setSavingNameId(accountId);
    try {
      const { error } = await supabase
        .from("bank_accounts")
        .update({ display_name: displayName })
        .eq("id", accountId)
        .eq("company_id", companyId);
      if (error) throw error;
      toast.success(tr("Nome aggiornato"));
      setAccounts((prev) =>
        prev.map((a) => (a.id === accountId ? { ...a, display_name: displayName } : a))
      );
      setEditingName(null);
    } catch (e: any) {
      toast.error(e.message || tr("Aggiornamento non riuscito"));
    } finally {
      setSavingNameId(null);
    }
  }

  const totals = sumTreasuryByCurrency(accounts, a => a.current_balance);
  const bankCount = new Set(accounts.map((a) => a.connection_id)).size;

  if (loading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-16 w-full" />
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {[1, 2, 3].map((i) => <Skeleton key={i} className="h-48" />)}
        </div>
      </div>
    );
  }

  if (loadError) {
    return (
      <Card className="border-destructive/30">
        <CardContent className="flex flex-col gap-3 py-6 text-center sm:flex-row sm:items-center sm:justify-between sm:text-left">
          <p className="text-sm text-destructive">{loadError}</p>
          <Button variant="outline" size="sm" onClick={() => loadAccounts()}>{tr("Riprova")}</Button>
        </CardContent>
      </Card>
    );
  }

  if (accounts.length === 0) {
    return (
      // Mobile: una riga di testo (la scheda Connessioni è solo al desktop).
      <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed bg-muted/20 py-5 text-center max-sm:h-auto max-sm:py-3">
        <CreditCard className="h-7 w-7 text-muted-foreground max-sm:hidden" />
        <h2 className="text-xl font-semibold max-sm:text-xs max-sm:font-normal max-sm:text-muted-foreground">{tr("Nessun conto collegato")}</h2>
        <p className="text-muted-foreground max-sm:hidden">{tr("Scegli i conti disponibili nella sezione sopra oppure collega una banca.")}</p>
      </div>
    );
  }

  return (
    <div className="space-y-3 max-sm:space-y-2">
      {/* Header — mobile: totale 18px, via «Mostra IBAN». */}
      <div className="flex items-center justify-between flex-wrap gap-4">
        <div>
          <div className="flex flex-wrap gap-x-5 gap-y-1">{canViewBankBalances && totals.map(t => <p key={t.currency} className="text-3xl font-bold max-sm:text-lg max-sm:leading-tight">{formatTreasuryCurrency(t.total, "—", t.currency)}</p>)}</div>
          <p className="text-sm text-muted-foreground max-sm:text-[11px]">{tr("{n} conti su {banche} banche", { n: accounts.length, banche: String(bankCount ?? "") })}</p>
        </div>
        <div className="flex items-center gap-2 max-sm:hidden">
          <Switch checked={showAllIban} onCheckedChange={setShowAllIban} id="show-iban" />
          <Label htmlFor="show-iban" className="text-sm">{tr("Mostra IBAN")}</Label>
        </div>
      </div>

      {/* Mobile: un conto per riga (banca, nome, saldo), senza IBAN, matita e
          badge del tipo. */}
      <div className="elenco-telefono divide-y divide-border overflow-hidden rounded-lg border bg-card sm:hidden">
        {accounts.map((account) => {
          const conn = account.bank_connections;
          return (
            <div key={account.id} className="flex items-center gap-2.5 px-3 py-2.5">
              {conn?.institution_logo ? (
                <img width={20} height={20} src={conn.institution_logo} alt="" className="h-5 w-5 shrink-0 rounded" loading="lazy" />
              ) : (
                <CreditCard className="h-4 w-4 shrink-0 text-muted-foreground" />
              )}
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13px] font-semibold leading-tight">{account.display_name || account.account_name || tr("Conto")}</p>
                <p className="mt-0.5 truncate text-[11px] leading-tight text-muted-foreground">
                  {conn?.institution_name || tr("Banca")}
                  {account.balance_updated_at ? ` · ${formatDistanceToNow(new Date(account.balance_updated_at), { addSuffix: true, locale: dateFnsCampo() })}` : ""}
                </p>
              </div>
              <p className="shrink-0 text-[13px] font-semibold tabular-nums">{canViewBankBalances ? formatTreasuryCurrency(account.available_balance ?? account.current_balance, "—", account.currency) : tr("Saldo riservato")}</p>
            </div>
          );
        })}
      </div>

      {/* Cards Grid */}
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3 max-sm:hidden">
        {accounts.map((account) => {
          const isIbanVisible = showAllIban || shownIbans.has(account.id);
          const conn = account.bank_connections;

          return (
            <Card key={account.id}>
              <CardContent className="pt-6 space-y-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    {conn?.institution_logo ? (
                      <img width={24} height={24} src={conn.institution_logo} alt="" className="h-6 w-6 rounded" loading="lazy" />
                    ) : (
                      <CreditCard className="h-5 w-5 text-muted-foreground" />
                    )}
                    <span className="text-xs text-muted-foreground">{conn?.institution_name || tr("Banca")}</span>
                  </div>
                  <Badge variant="outline" className="text-xs">
                    {accountTypes[account.account_type] || account.account_type}
                  </Badge>
                </div>

                {/* Name */}
                <div className="flex items-center gap-2">
                  {editingName === account.id ? (
                    <>
                      <Input
                        value={editValue}
                        onChange={(e) => setEditValue(e.target.value)}
                        className="h-7 text-sm"
                        autoFocus
                      />
                      <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => saveName(account.id)}>
                        {savingNameId === account.id ? (
                          <span className="h-3 w-3 rounded-full border-2 border-current border-t-transparent animate-spin" />
                        ) : (
                          <Check className="h-3 w-3" />
                        )}
                      </Button>
                      <Button variant="ghost" size="icon" className="h-7 w-7" disabled={savingNameId === account.id} onClick={() => setEditingName(null)}>
                        <X className="h-3 w-3" />
                      </Button>
                    </>
                  ) : (
                    <>
                      <p className="font-medium text-sm">
                        {account.display_name || account.account_name || tr("Conto")}
                      </p>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-6 w-6"
                        onClick={() => {
                          setEditingName(account.id);
                          setEditValue(account.display_name || account.account_name || "");
                        }}
                      >
                        <Pencil className="h-3 w-3" />
                      </Button>
                    </>
                  )}
                </div>

                {/* IBAN */}
                <div className="flex items-center gap-2">
                  <code className="text-xs text-muted-foreground font-mono">
                    {isIbanVisible ? account.iban : maskIban(account.iban)}
                  </code>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-5 w-5"
                    onClick={() => {
                      setShownIbans((prev) => {
                        const next = new Set(prev);
                        if (next.has(account.id)) next.delete(account.id); else next.add(account.id);
                        return next;
                      });
                    }}
                  >
                    {isIbanVisible ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
                  </Button>
                </div>

                {/* Balances */}
                <div>
                  <p className="text-2xl font-bold">
                    {canViewBankBalances ? formatTreasuryCurrency(account.available_balance ?? account.current_balance, "—", account.currency) : tr("Saldo riservato")}
                  </p>
                  {canViewBankBalances && account.available_balance != null && account.current_balance != null && account.available_balance !== account.current_balance && (
                    <p className="text-xs text-muted-foreground">{tr("Saldo corrente: {importo}", { importo: formatTreasuryCurrency(account.current_balance, "—", account.currency) })}</p>
                  )}
                </div>

                {account.balance_updated_at && (
                  <p className="text-xs text-muted-foreground">{tr("Aggiornato: {quando}", { quando: formatDistanceToNow(new Date(account.balance_updated_at), { addSuffix: true, locale: dateFnsCampo() }) })}</p>
                )}
              </CardContent>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
