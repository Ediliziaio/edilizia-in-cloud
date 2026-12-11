import { useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";
import { retryAuthorizedRead } from "@/lib/retryAuthorizedRead";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Loader2, Trash2 } from "lucide-react";
const impactSchema = z.object({ record_totali: z.number().int().nonnegative(), tabelle_coinvolte: z.number().int().nonnegative(), dettaglio: z.array(z.object({ tabella: z.string(), record: z.number().int().nonnegative(), comportamento: z.string() })).nullable() });
export function CompanyDeleteDialog({ companyId, companyName, open, onOpenChange, onDelete }: { companyId: string; companyName: string; open: boolean; onOpenChange: (open: boolean) => void; onDelete: () => Promise<void> }) {
  const [confirmation, setConfirmation] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const busy = useRef(false);
  const impact = useQuery({
    queryKey: ["impatto-cancellazione", companyId], enabled: open, staleTime: 300_000, retry: retryAuthorizedRead,
    queryFn: async ({ signal }) => {
      const { data, error } = await supabase.rpc("admin_impatto_cancellazione" as never, { p_company_id: companyId } as never).abortSignal(signal);
      if (error) throw error;
      return impactSchema.parse(data);
    },
  });
  const matches = companyName.trim().length > 0 && confirmation.trim().toLocaleLowerCase("it") === companyName.trim().toLocaleLowerCase("it");
  const changeOpen = (value: boolean) => {
    if (busy.current) return;
    if (!value) { setConfirmation(""); setError(null); }
    onOpenChange(value);
  };
  const submit = async () => {
    if (!matches || busy.current) return;
    busy.current = true; setPending(true); setError(null);
    try {
      await onDelete();
      setConfirmation(""); onOpenChange(false);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Cancellazione non confermata. Verifica l’elenco prima di riprovare.");
    } finally { busy.current = false; setPending(false); }
  };
  return <AlertDialog open={open} onOpenChange={changeOpen}>
    <AlertDialogContent onClick={event => event.stopPropagation()} onEscapeKeyDown={event => { if (pending) event.preventDefault(); }}>
      <AlertDialogHeader><AlertDialogTitle>Sposta {companyName} nel cestino?</AlertDialogTitle><AlertDialogDescription>
        L’azienda viene rimossa dall’elenco operativo e i suoi utenti non possono più accedere. I dati restano ripristinabili per 30 giorni. Il server verifica un export completo prima di procedere: se il backup fallisce, l’azienda non viene cancellata.
      </AlertDialogDescription></AlertDialogHeader>
      {impact.isLoading && <p className="text-xs text-muted-foreground">Calcolo dei dati coinvolti…</p>}
      {impact.error ? <p role="status" className="text-xs text-muted-foreground">Conteggio non disponibile. La verifica obbligatoria del backup resta attiva.</p> : impact.data && <p className="text-sm text-muted-foreground">{impact.data.record_totali.toLocaleString("it-IT")} record in {impact.data.tabelle_coinvolte} tabelle.</p>}
      <label className="space-y-2 text-sm"><span>Per confermare, digita <strong>{companyName}</strong></span><Input aria-label="Nome azienda per confermare la cancellazione" value={confirmation} onChange={event => setConfirmation(event.target.value)} disabled={pending} autoComplete="off" /></label>
      {pending && <p role="status" aria-live="polite" className="text-sm text-muted-foreground">Backup e spostamento nel cestino in corso…</p>}
      {error && <p role="alert" className="rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">{error}</p>}
      <AlertDialogFooter><AlertDialogCancel disabled={pending}>Annulla</AlertDialogCancel><Button type="button" variant="destructive" disabled={!matches || pending} onClick={() => void submit()}>{pending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" /> : <Trash2 className="mr-2 h-4 w-4" aria-hidden="true" />}{pending ? "Operazione in corso" : "Sposta nel cestino"}</Button></AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>;
}
