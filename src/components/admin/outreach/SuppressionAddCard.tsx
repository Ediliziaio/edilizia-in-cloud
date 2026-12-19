import { useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ShieldBan, Plus } from "lucide-react";
import { leggiIndirizzi, righeDaBloccare, type AmbitoAggiunta } from "./blocklistOutreach";

/**
 * Aggiunta a mano alla blocklist (email_suppressions): richieste di rimozione,
 * reclami, concorrenti. «manual» e «legal» bloccano marketing e transazionale
 * (_shared/emailSuppression.ts). email_normalized è GENERATA: non si scrive.
 * Il vincolo (company_id, email_normalized, reason) è NULLS NOT DISTINCT: anche
 * le righe globali non si duplicano.
 *
 * L'ambito «ovunque» scrive DUE righe, la globale e quella di piattaforma: il
 * motore dell'outreach legge solo la seconda (vedi blocklistOutreach.ts).
 */
export function SuppressionAddCard({ companyId }: { companyId: string }) {
  const qc = useQueryClient();
  const [raw, setRaw] = useState("");
  const [reason, setReason] = useState<"manual" | "legal">("manual");
  const [ambito, setAmbito] = useState<AmbitoAggiunta>("outreach");
  const [busy, setBusy] = useState(false);

  const { validi, scartati } = useMemo(() => leggiIndirizzi(raw), [raw]);

  async function add() {
    if (!validi.length) return;
    setBusy(true);
    try {
      const rows = righeDaBloccare(validi, reason, ambito, companyId, new Date().toISOString());
      // ignoreDuplicates + select: tornano solo le righe scritte davvero, così si sa
      // quanti indirizzi erano già bloccati.
      const { data, error } = await supabase
        .from("email_suppressions")
        .upsert(rows as never, { onConflict: "company_id,email_normalized,reason", ignoreDuplicates: true })
        .select("email,company_id");
      if (error) throw error;
      const nuovi = new Set(((data ?? []) as Array<{ email: string; company_id: string | null }>)
        .filter((r) => r.company_id === companyId).map((r) => r.email.toLowerCase())).size;
      const gia = validi.length - nuovi;
      toast.success(
        nuovi === 0
          ? `${validi.length === 1 ? "L'indirizzo era" : "Gli indirizzi erano"} già in blocklist`
          : `${nuovi} ${nuovi === 1 ? "indirizzo bloccato" : "indirizzi bloccati"}${gia > 0 ? ` · ${gia} già in lista` : ""}`,
      );
      setRaw("");
      qc.invalidateQueries({ queryKey: ["admin-email-suppressions"] });
      qc.invalidateQueries({ queryKey: ["admin-email-suppressions-kpi"] });
      qc.invalidateQueries({ queryKey: ["outreach-count", "suppressed"] });
    } catch (e) {
      toast.error(`Errore: ${e instanceof Error ? e.message : "imprevisto"}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rounded-xl border border-border bg-card p-3 shadow-sm">
      <div className="flex flex-col gap-2 lg:flex-row lg:items-start">
        <div className="min-w-0 flex-1 space-y-1">
          <p className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
            <ShieldBan className="h-4 w-4 text-amber-500" /> Blocca indirizzi
            <span className="text-xs font-normal text-muted-foreground">— non partono più, nemmeno se già in una sequenza</span>
          </p>
          <Textarea
            value={raw}
            onChange={(e) => setRaw(e.target.value)}
            rows={2}
            placeholder="Incolla le email, una per riga o separate da virgola"
            className="min-h-[56px] font-mono text-xs"
            aria-label="Indirizzi da bloccare"
          />
          {(validi.length > 0 || scartati.length > 0) && (
            <p className="text-xs text-muted-foreground">
              {validi.length} {validi.length === 1 ? "indirizzo" : "indirizzi"}
              {scartati.length > 0 && (
                <span className="text-amber-600" title={scartati.slice(0, 20).join("\n")}> · {scartati.length} non sono email e verranno ignorati</span>
              )}
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2 lg:pt-6">
          <Select value={reason} onValueChange={(v) => setReason(v as "manual" | "legal")}>
            <SelectTrigger className="h-8 w-[150px] text-xs" aria-label="Motivo"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="manual">A mano</SelectItem>
              <SelectItem value="legal">Legale / GDPR</SelectItem>
            </SelectContent>
          </Select>
          <Select value={ambito} onValueChange={(v) => setAmbito(v as AmbitoAggiunta)}>
            <SelectTrigger className="h-8 w-[220px] text-xs" aria-label="Dove bloccarli"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="outreach">Solo outreach</SelectItem>
              <SelectItem value="ovunque">Outreach e tutte le aziende</SelectItem>
            </SelectContent>
          </Select>
          <Button size="sm" onClick={add} disabled={busy || !validi.length} className="h-8 gap-1.5">
            <Plus className="h-3.5 w-3.5" />
            {busy ? "Blocco…" : validi.length ? `Blocca ${validi.length}` : "Blocca"}
          </Button>
        </div>
      </div>
    </div>
  );
}
