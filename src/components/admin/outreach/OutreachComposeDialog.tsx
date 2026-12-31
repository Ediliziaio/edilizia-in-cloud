import { edgeErrorMessage } from "@/lib/edgeFunctionError";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter } from "@/components/ui/dialog";
import { BOTTONE_NUOVO } from "@/components/orders/TestataScheda";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { TestoCheCresce } from "@/components/ui/testo-che-cresce";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { PenLine, Send, Loader2, Sparkles } from "lucide-react";
import { isMissingTableError } from "./_shared";

/**
 * Componi e invia UNA email al volo da una casella del pool cold.
 * Chiama l'edge function outreach-send-single (gated super_admin). Le caselle
 * arrivano dal pool (outreach_sender_accounts): se la migrazione non è applicata
 * o non ci sono caselle, mostra un suggerimento invece del form.
 */

interface SenderOpt { id: string; email: string; display_name: string | null; status: string; }

export function OutreachComposeDialog({ companyId }: { companyId: string }) {
  const [open, setOpen] = useState(false);
  const [senderId, setSenderId] = useState("");
  const [to, setTo] = useState("");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [sending, setSending] = useState(false);
  const [contactId, setContactId] = useState("");
  const [aiBusy, setAiBusy] = useState(false);

  const contacts = useQuery({
    queryKey: ["compose-contacts", companyId],
    enabled: open,
    queryFn: async () => {
      const { data } = await supabase.from("marketing_contacts")
        .select("id,first_name,last_name,company_name,email").eq("company_id", companyId)
        .order("last_activity_at", { ascending: false, nullsFirst: false }).limit(100);
      return (data ?? []) as { id: string; first_name: string; last_name: string | null; company_name: string | null; email: string | null }[];
    },
  });

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const db = supabase as any;
  const senders = useQuery({
    queryKey: ["outreach-senders-min", companyId],
    enabled: open,
    retry: false,
    queryFn: async () => {
      const { data, error } = await db.from("outreach_sender_accounts")
        .select("id,email,display_name,status").eq("company_id", companyId)
        .in("status", ["active", "warming"]).order("email");
      if (error) throw error;
      return (data ?? []) as SenderOpt[];
    },
  });

  const gated = !!senders.error && isMissingTableError(senders.error);
  const noSenders = !gated && !senders.isLoading && !senders.error && (senders.data?.length ?? 0) === 0;
  const blocked = gated || noSenders;

  async function send() {
    if (!senderId || !to.trim() || !body.trim()) { toast.error("Compila casella, destinatario e testo"); return; }
    setSending(true);
    try {
      const { data, error } = await supabase.functions.invoke("outreach-send-single", {
        body: { sender_account_id: senderId, to: to.trim(), subject, html: body },
      });
      if (error) throw new Error(await edgeErrorMessage(error, "Invio non riuscito"));
      if (data?.error) throw new Error(data.error);
      toast.success("Email inviata");
      setOpen(false); setTo(""); setSubject(""); setBody(""); setContactId("");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Errore invio");
    } finally {
      setSending(false);
    }
  }

  async function generateAI() {
    setAiBusy(true);
    try {
      const payload: Record<string, unknown> = {};
      if (contactId) payload.contact_id = contactId;
      else if (to.trim()) payload.contact = { email: to.trim() };
      const { data, error } = await supabase.functions.invoke("outreach-ai-email", { body: payload });
      if (error) throw error;
      if (data?.error) throw new Error(data.error);
      if (data?.body) { if (data.subject) setSubject(data.subject); setBody(data.body); toast.success("Email generata con AI"); }
      else throw new Error("Nessuna email generata");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Errore AI");
    } finally {
      setAiBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm" className={BOTTONE_NUOVO}><PenLine className="h-3.5 w-3.5" aria-hidden="true" /> Componi email</Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader><DialogTitle>Componi email singola</DialogTitle></DialogHeader>

        {blocked ? (
          <p className="py-4 text-sm text-muted-foreground">
            Configura prima almeno una casella mittente nella scheda <strong>Deliverability</strong>
            {gated && " (richiede la migrazione del motore applicata)"}.
          </p>
        ) : (
          <div className="space-y-3">
            <div className="space-y-1">
              <Label className="text-xs">Da (casella del pool)</Label>
              <Select value={senderId} onValueChange={setSenderId}>
                <SelectTrigger className="h-9"><SelectValue placeholder={senders.isLoading ? "Carico…" : "Scegli casella"} /></SelectTrigger>
                <SelectContent>
                  {(senders.data ?? []).map((s) => (
                    <SelectItem key={s.id} value={s.id}>{s.display_name ? `${s.display_name} · ${s.email}` : s.email}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Contatto (per personalizzare + AI)</Label>
              <Select value={contactId || "__none__"} onValueChange={(v) => { const id = v === "__none__" ? "" : v; setContactId(id); const c = contacts.data?.find((x) => x.id === id); if (c?.email) setTo(c.email); }}>
                <SelectTrigger className="h-9"><SelectValue placeholder="— nessuno, scrivi l'indirizzo sotto —" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="__none__">— nessuno —</SelectItem>
                  {(contacts.data ?? []).map((c) => <SelectItem key={c.id} value={c.id}>{c.first_name} {c.last_name ?? ""}{c.company_name ? ` · ${c.company_name}` : ""}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1"><Label className="text-xs">A</Label><Input value={to} onChange={(e) => setTo(e.target.value)} placeholder="destinatario@azienda.it" className="h-9" /></div>
            <div className="space-y-1"><Label className="text-xs">Oggetto</Label><Input value={subject} onChange={(e) => setSubject(e.target.value)} className="h-9" /></div>
            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <Label className="text-xs">Messaggio</Label>
                <Button type="button" size="sm" variant="ghost" className="h-7 gap-1 text-xs" disabled={aiBusy} onClick={generateAI}>
                  {aiBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />} Genera con AI
                </Button>
              </div>
              <TestoCheCresce value={body} onChange={(e) => setBody(e.target.value)} minRighe={7} maxAltezza={420} placeholder="Ciao, …" />
            </div>
          </div>
        )}

        <DialogFooter>
          <Button variant="ghost" onClick={() => setOpen(false)}>Annulla</Button>
          <Button onClick={send} disabled={sending || blocked} className="gap-2">
            {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />} Invia
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
