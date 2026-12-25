import { toast } from "sonner";
import { usePermissions } from "@/hooks/usePermissions";
import { useState } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { Wallet, Plus, ListOrdered, Pencil } from "lucide-react";
import { formatCurrency, formatDateIt } from "@/lib/formatters";
import { parseImportoIt } from "@/lib/controlloGestione/indiciBanca";
import { useManualTreasury, type ManualAccount } from "@/hooks/useManualTreasury";
import { ManualTransactionsSheet } from "./ManualTransactionsSheet";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export function ManualTreasuryPanel({ autoOpenCreate = false, onAfterCreate }: { autoOpenCreate?: boolean; onAfterCreate?: () => void }) {
  const t = useT();
  const { canViewBankBalances, solaLettura } = usePermissions();
  const { accounts, isLoading, createAccount, updateAccount } = useManualTreasury();
  const [createOpen, setCreateOpen] = useState(autoOpenCreate && canViewBankBalances && !solaLettura);
  const [editing, setEditing] = useState<ManualAccount | null>(null);
  const [sheetAccount, setSheetAccount] = useState<ManualAccount | null>(null);
  const [form, setForm] = useState({ name: "", iban: "", opening: "" });

  function resetForm() { setForm({ name: "", iban: "", opening: "" }); }

  async function submitCreate() {
    if (!form.name.trim() || !canViewBankBalances || solaLettura) return;
    const opening = parseImportoIt(form.opening) ?? 0;
    if (!Number.isFinite(opening)) {
      toast.error(t("Inserisci un saldo di apertura valido."));
      return;
    }
    await createAccount.mutateAsync({ name: form.name.trim(), iban: form.iban, opening_balance: opening });
    resetForm(); setCreateOpen(false); onAfterCreate?.();
  }
  async function submitEdit() {
    if (!editing || !canViewBankBalances || solaLettura || !form.name.trim()) return;
    const opening = parseImportoIt(form.opening) ?? 0;
    if (!Number.isFinite(opening)) {
      toast.error(t("Inserisci un saldo di apertura valido."));
      return;
    }
    const name = form.name.trim();
    const iban = form.iban.trim();
    try {
      await updateAccount.mutateAsync({
        id: editing.id,
        name: name !== (editing.display_name || editing.account_name || "") ? name : undefined,
        iban: iban !== (editing.iban ?? "") ? iban : undefined,
        opening_balance: opening !== Number(editing.opening_balance ?? 0) ? opening : undefined,
      });
      setEditing(null);
      resetForm();
    } catch {
      // La mutazione mostra l'errore e il dialog mantiene i dati digitati.
    }
  }

  return (
    <div className="space-y-3 max-sm:space-y-2">
      {/* Mobile: titolo corto e «+» a sola icona. */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Wallet className="h-4 w-4 text-muted-foreground max-sm:hidden" />
          <h3 className="text-sm font-semibold max-sm:text-[13px]">{t("Conti / casse manuali")}</h3>
          <span className="text-xs text-muted-foreground max-sm:hidden">{t("(senza collegamento bancario)")}</span>
        </div>
        <Button size="sm" variant="outline" onClick={() => { resetForm(); setCreateOpen(true); }} aria-label={t("Aggiungi conto/cassa")} className="tap-compact max-sm:h-8 max-sm:w-8 max-sm:px-0">
          <Plus className="h-4 w-4 mr-1 max-sm:mr-0" /> <span className="max-sm:hidden">{t("Aggiungi conto/cassa")}</span>
        </Button>
      </div>

      {isLoading ? (
        <Skeleton className="h-24 rounded-xl" />
      ) : accounts.length === 0 ? (
        <Card className="max-sm:border-0 max-sm:bg-transparent max-sm:shadow-none"><CardContent className="py-6 text-center text-sm text-muted-foreground max-sm:p-0 max-sm:text-left max-sm:text-xs">
          {t("Nessun conto manuale.")}<span className="max-sm:hidden"> {t("Creane uno per gestire saldo e movimenti senza collegare la banca — alimenta previsionali, tesoreria e controllo di gestione.")}</span>
        </CardContent></Card>
      ) : (
        <>
        {/* Mobile: un conto per riga, si tocca per i movimenti (via matita e bottone). */}
        <div className="elenco-telefono divide-y divide-border overflow-hidden rounded-lg border bg-card sm:hidden">
          {accounts.map((a) => (
            <button
              key={a.id}
              type="button"
              onClick={() => setSheetAccount(a)}
              className="tap-compact flex w-full items-center gap-2.5 px-3 py-2.5 text-left active:bg-muted"
            >
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13px] font-semibold leading-tight">{a.display_name || a.account_name || t("Conto")}</p>
                {a.iban && <p className="mt-0.5 truncate text-[11px] leading-tight text-muted-foreground">{a.iban}</p>}
              </div>
              <p className={`shrink-0 text-[13px] font-semibold tabular-nums ${Number(a.current_balance) >= 0 ? "" : "text-destructive"}`}>{canViewBankBalances ? formatCurrency(Number(a.current_balance ?? 0)) : t("Saldo riservato")}</p>
            </button>
          ))}
        </div>
        {/* Un conto per riga: nome, quando è stato aggiornato, saldo e cosa ci si fa. */}
        <div className="overflow-x-auto rounded-xl border bg-card max-sm:hidden">
          <table className="w-full text-sm [&_td]:whitespace-nowrap [&_td]:px-3 [&_td]:py-1.5 [&_th]:px-3 [&_th]:py-2 [&_th]:font-medium">
            <thead className="border-b bg-muted/40 text-xs text-muted-foreground">
              <tr><th className="text-left">{t("Conto")}</th><th className="text-left">{t("IBAN")}</th><th className="text-left">{t("Aggiornato")}</th><th className="text-right">{t("Saldo")}</th><th><span className="sr-only">{t("Azioni")}</span></th></tr>
            </thead>
            <tbody className="divide-y">
              {accounts.map((a) => (
                <tr key={a.id} className="hover:bg-muted/30">
                  <td className="max-w-72 truncate font-medium">{a.display_name || a.account_name || t("Conto")}</td>
                  <td className="text-xs text-muted-foreground">{a.iban || "—"}</td>
                  <td className="text-xs text-muted-foreground">{a.balance_updated_at ? formatDateIt(a.balance_updated_at) : t("a ogni movimento inserito")}</td>
                  <td className={`text-right font-semibold tabular-nums ${Number(a.current_balance) >= 0 ? "" : "text-destructive"}`}>{canViewBankBalances ? formatCurrency(Number(a.current_balance ?? 0)) : t("Saldo riservato")}</td>
                  <td className="w-px">
                    <div className="flex items-center justify-end gap-1">
                      <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => setSheetAccount(a)}>
                        <ListOrdered className="mr-1 h-3.5 w-3.5" /> {t("Movimenti")}
                      </Button>
                      <Button size="icon" variant="ghost" className="h-7 w-7" aria-label={t("Modifica conto")} title={t("Modifica conto")}
                        disabled={!canViewBankBalances || solaLettura} onClick={() => { setEditing(a); setForm({ name: a.display_name || a.account_name || "", iban: a.iban || "", opening: String(a.opening_balance ?? 0).replace(".", ",") }); }}>
                        <Pencil className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        </>
      )}

      {/* Crea / Modifica */}
      <Dialog open={createOpen || !!editing} onOpenChange={(v) => { if (!v) { setCreateOpen(false); setEditing(null); resetForm(); } }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{editing ? t("Modifica conto/cassa") : t("Nuovo conto/cassa manuale")}</DialogTitle>
            <DialogDescription className="max-sm:sr-only">{t("Il saldo si aggiorna da apertura + movimenti e alimenta tesoreria, previsionali e controllo di gestione.")}</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div><Label className="text-xs">{t("Nome *")}</Label><Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder={t("Es. Banca Intesa c/c oppure Cassa contanti")} /></div>
            <div><Label className="text-xs">{t("IBAN (opzionale)")}</Label><Input value={form.iban} onChange={(e) => setForm({ ...form, iban: e.target.value })} placeholder="IT.." /></div>
            <div><Label className="text-xs">{t("Saldo di apertura €")}</Label><Input inputMode="decimal" value={form.opening} onChange={(e) => setForm({ ...form, opening: e.target.value })} placeholder="0,00" /></div>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => { setCreateOpen(false); setEditing(null); resetForm(); }} className="max-sm:hidden">{t("Annulla")}</Button>
            <Button onClick={editing ? submitEdit : submitCreate} disabled={createAccount.isPending || updateAccount.isPending || !form.name.trim()}>
              {editing ? t("Salva") : t("Crea conto")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ManualTransactionsSheet account={accounts.find((a) => a.id === sheetAccount?.id) ?? sheetAccount} open={!!sheetAccount} onOpenChange={(v) => !v && setSheetAccount(null)} />
    </div>
  );
}
