import { usePermissions } from "@/hooks/usePermissions";
import { azioneNegata } from "@/lib/authorization/consultazioniAccess";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { CampoNumeroIT } from "@/components/ui/campo-numero-it";
import { Input } from "@/components/ui/input";
import { numeroScritto } from "@/lib/parseDecimalIT";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Plus, Trash2, Upload, ArrowDownLeft, ArrowUpRight } from "lucide-react";
import { userErrorMessage } from "@/lib/userErrorMessage";
import { formatCurrency } from "@/lib/formatters";
import { format } from "date-fns";
import { useManualTreasury, type ManualAccount } from "@/hooks/useManualTreasury";
import { BankStatementImportDialog } from "./BankStatementImportDialog";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { useT, dateFnsCampo } from "@/lib/campo/lingua/LinguaCampo";

interface Row {
  id: string; booking_date: string; description: string | null; amount: number;
  category: string | null; counterparty_name: string | null; source: string | null;
}

export function ManualTransactionsSheet({ account, open, onOpenChange }: {
  account: ManualAccount | null; open: boolean; onOpenChange: (v: boolean) => void;
}) {
  const t = useT();
  const { upsertTx, deleteTx } = useManualTreasury();
  const confirm = useConfirm();
  const [importOpen, setImportOpen] = useState(false);
  const permessi = usePermissions();
  const { canViewBankBalances } = permessi;
  // 20300131025800: registrare un movimento è tesoreria .3 (il database fa lo stesso).
  const canReconcileBankTransactions = permessi.canReconcileBankTransactions && !azioneNegata(permessi, "can_view_tesoreria.3");
  const [adding, setAdding] = useState(false);
  const [erroreSalvataggio, setErroreSalvataggio] = useState<string | null>(null);
  const [form, setForm] = useState({ date: new Date().toLocaleDateString("en-CA"), desc: "", amount: "", verso: "uscita" as "entrata" | "uscita" });

  const txQuery = useQuery({
    queryKey: ["manual-treasury", "tx", account?.id],
    enabled: !!account?.id && open,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("bank_transactions")
        .select("id, booking_date, description, amount, category, counterparty_name, source")
        .eq("account_id", account!.id)
        .order("booking_date", { ascending: false })
        .order("created_at", { ascending: false })
        .limit(500);
      if (error) throw error;
      return (data ?? []) as Row[];
    },
  });

  async function handleAdd() {
    setErroreSalvataggio(null);
    const raw = numeroScritto(form.amount) ?? NaN;
    if (!account?.id || !form.date || !isFinite(raw) || raw === 0) {
      setErroreSalvataggio(t("Indica una data e un importo diverso da zero."));
      return;
    }
    const signed = form.verso === "uscita" ? -Math.abs(raw) : Math.abs(raw);
    try {
      await upsertTx.mutateAsync({ account_id: account.id, booking_date: form.date, description: form.desc, amount: signed, source: "manuale" });
      setForm((f) => ({ ...f, desc: "", amount: "" }));
      setAdding(false);
      void txQuery.refetch();
    } catch (error) {
      setErroreSalvataggio(t("Movimento non salvato: {errore}", { errore: userErrorMessage(error, t("Impossibile completare l’operazione. Riprova.")) }));
    }
  }

  const rows = txQuery.data ?? [];

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="w-full sm:max-w-xl overflow-y-auto">
        <SheetHeader>
          <SheetTitle>{account?.display_name || account?.account_name || t("Conto manuale")}</SheetTitle>
          <SheetDescription>
            {canViewBankBalances ? <>{t("Saldo attuale:")} <strong>{formatCurrency(Number(account?.current_balance ?? 0))}</strong></> : t("Saldo riservato")}
            {canViewBankBalances && <>{" "}{t("· apertura {valore}", { valore: formatCurrency(Number(account?.opening_balance ?? 0)) })}</>}
          </SheetDescription>
        </SheetHeader>

        <div className="mt-4 flex gap-2">
          <Button size="sm" disabled={!canReconcileBankTransactions} onClick={() => setAdding((v) => !v)}><Plus className="h-4 w-4 mr-1" /> {t("Movimento")}</Button>
          {/* Mobile no: niente importazioni da telefono. */}
          <Button size="sm" variant="outline" disabled={!canReconcileBankTransactions} onClick={() => setImportOpen(true)} className="max-sm:hidden"><Upload className="h-4 w-4 mr-1" /> {t("Importa estratto conto")}</Button>
        </div>

        {adding && (
          <div className="mt-3 rounded-lg border p-3 space-y-3 bg-muted/30">
            <div className="grid grid-cols-2 gap-2">
              <div><Label className="text-xs">{t("Data")}</Label><Input type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} /></div>
              <div>
                <Label className="text-xs">{t("Tipo")}</Label>
                <div className="flex gap-1">
                  <Button type="button" size="sm" variant={form.verso === "entrata" ? "scelta" : "outline"} className="flex-1" onClick={() => setForm({ ...form, verso: "entrata" })}>{t("Entrata")}</Button>
                  <Button type="button" size="sm" variant={form.verso === "uscita" ? "scelta" : "outline"} className="flex-1" onClick={() => setForm({ ...form, verso: "uscita" })}>{t("Uscita")}</Button>
                </div>
              </div>
            </div>
            <div><Label className="text-xs">{t("Descrizione")}</Label><Input value={form.desc} onChange={(e) => setForm({ ...form, desc: e.target.value })} placeholder={t("Es. Pagamento fornitore X")} /></div>
            <div><Label className="text-xs">{t("Importo €")}</Label><CampoNumeroIT aria-label={t("Importo €")} testo={form.amount} onTesto={(testo) => setForm((f) => ({ ...f, amount: testo }))} placeholder="0,00" /></div>
            {erroreSalvataggio && <p role="alert" className="text-sm text-destructive">{erroreSalvataggio}</p>}
            <div className="flex justify-end gap-2">
              <Button size="sm" variant="ghost" disabled={!canReconcileBankTransactions} onClick={() => setAdding(false)}>{t("Annulla")}</Button>
              <Button size="sm" onClick={handleAdd} disabled={upsertTx.isPending}>{t("Salva")}</Button>
            </div>
          </div>
        )}

        <div className="mt-4 space-y-1">
          {txQuery.isLoading ? (
            Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-12 w-full rounded-lg" />)
          ) : txQuery.isError ? (
            <p role="alert" className="text-sm text-destructive">{t("Impossibile caricare i movimenti. Riapri il conto per riprovare.")}</p>
          ) : rows.length === 0 ? (
            <p className="text-sm text-muted-foreground py-8 text-center max-sm:py-3 max-sm:text-xs">{t("Nessun movimento.")}<span className="max-sm:hidden"> {t("Aggiungine uno o importa l'estratto conto.")}</span></p>
          ) : rows.map((r) => (
            <div key={r.id} className="flex items-center gap-3 rounded-lg border px-3 py-2 max-sm:gap-2">
              <div className={`max-sm:hidden ${r.amount >= 0 ? "text-green-700" : "text-destructive"}`}>
                {r.amount >= 0 ? <ArrowDownLeft className="h-4 w-4" /> : <ArrowUpRight className="h-4 w-4" />}
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium truncate max-sm:text-[13px]">{r.description || t("Movimento")}</p>
                <p className="text-xs text-muted-foreground max-sm:text-[11px]">
                  {format(new Date(r.booking_date), "dd/MM/yyyy", { locale: dateFnsCampo() })}
                  {r.source && r.source !== "manuale" ? ` · ${r.source === "import_ai" ? "AI" : "import"}` : ""}
                </p>
              </div>
              <p className={`font-mono text-sm max-sm:font-sans max-sm:text-[13px] max-sm:font-semibold ${r.amount >= 0 ? "text-green-700" : "text-destructive"}`}>
                {r.amount >= 0 ? "+" : "−"}{formatCurrency(Math.abs(r.amount))}
              </p>
              <button
                className="text-muted-foreground hover:text-destructive"
                aria-label={t("Elimina movimento")}
                onClick={async () => {
                  if (await confirm({ title: t("Eliminare il movimento?"), description: t("L'operazione non può essere annullata."), confirmLabel: t("Elimina"), variant: "destructive" })) {
                    // Il motivo del rifiuto (movimento abbinato) lo dice già l'avviso della mutazione.
                    await deleteTx.mutateAsync(r.id).catch((): undefined => undefined); void txQuery.refetch();
                  }
                }}
              ><Trash2 className="h-4 w-4" /></button>
            </div>
          ))}
        </div>

        {account && (
          <BankStatementImportDialog
            account={account}
            open={importOpen}
            onOpenChange={setImportOpen}
            onImported={() => txQuery.refetch()}
          />
        )}
      </SheetContent>
    </Sheet>
  );
}
