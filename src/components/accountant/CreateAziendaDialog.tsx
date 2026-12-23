import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Building2, Loader2, Plus, Info } from "lucide-react";
import { accountantKeys } from "@/hooks/accountant/useAccountantPortalData";
import { sectors } from "@/lib/companyUtils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

/**
 * Dialog del COMMERCIALISTA per creare una nuova azienda cliente, auto-associata
 * allo studio (delega operativa). key-remount dal parent per resettare lo stato.
 * La chiave del tentativo resta la stessa finché la finestra è aperta: ripremere «Crea» dopo un
 * errore di rete ritrova l'azienda già creata invece di farne una seconda. Una partita IVA già in uso
 * non crea un doppione: la risposta lo dice qui, senza chiudere la finestra.
 */
type EsitoInvito = "senza_email" | "inviato" | "utente_esistente" | "errore" | "utente_altra_azienda";
type RispostaCrea = { success?: boolean; error?: string; codice?: string; invito?: EsitoInvito; ripresa?: boolean };

async function corpoErrore(error: unknown): Promise<RispostaCrea | null> {
  try {
    const ctx = (error as { context?: Response }).context;
    if (ctx && typeof ctx.json === "function") return (await ctx.json()) as RispostaCrea;
  } catch { /* corpo non leggibile */ }
  return null;
}
export function CreateAziendaDialog({
  open, onOpenChange, firmId,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  firmId: string | null;
}) {
  const t = useT();
  const qc = useQueryClient();
  const [nome, setNome] = useState("");
  const [piva, setPiva] = useState("");
  const [cf, setCf] = useState("");
  const [email, setEmail] = useState("");
  const [settore, setSettore] = useState("");
  const [chiave] = useState(() => crypto.randomUUID());
  const [avviso, setAvviso] = useState<string | null>(null);
  const esitoInvito = (e: EsitoInvito | undefined) => e === "inviato" ? t("Il titolare ha ricevuto l'invito.")
    : e === "utente_esistente" ? t("Quell'email ha già un account: per sicurezza non è stata collegata all'azienda senza il suo consenso.")
    : e === "utente_altra_azienda" ? t("Quell'email appartiene a un'altra azienda: l'invito non è partito.")
    : e === "errore" ? t("L'invito non è partito: puoi rifarlo dall'elenco clienti.")
    : t("Senza email del titolare la gestisci solo tu.");

  const crea = useMutation({
    mutationFn: async () => {
      const n = nome.trim();
      if (!n) throw new Error(t("Inserisci il nome dell'azienda"));
      if (!settore) throw new Error(t("Scegli il settore dell'azienda"));
      const e = email.trim().toLowerCase();
      if (e && !/^\S+@\S+\.\S+$/.test(e)) throw new Error(t("Email admin non valida"));
      setAvviso(null);
      const { data, error } = await supabase.functions.invoke("create-accountant-company", {
        body: { name: n, vat_number: piva.trim() || null, fiscal_code: cf.trim() || null, admin_email: e || null, chiave, firm_id: firmId, sector: settore },
      });
      const r = (error ? await corpoErrore(error) : data) as RispostaCrea | null;
      if (r?.codice === "partita_iva_in_uso" || r?.codice === "gia_cliente") return { avviso: r.error ?? "" };
      if (error || r?.success === false) throw new Error(r?.error ?? error?.message ?? t("Creazione fallita"));
      return { invito: r?.invito, ripresa: !!r?.ripresa };
    },
    onSuccess: (esito) => {
      if ("avviso" in esito) { setAvviso(esito.avviso ?? ""); return; }
      toast.success(esito.ripresa ? t("Azienda già creata con questo tentativo") : t("Azienda creata"), { description: `${t("È stata associata al tuo studio.")} ${esitoInvito(esito.invito)}` });
      onOpenChange(false);
      qc.invalidateQueries({ queryKey: accountantKeys.companies(firmId) });
    },
    onError: (e) => toast.error(t("Creazione fallita"), { description: (e as Error).message }),
  });

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!crea.isPending) onOpenChange(v); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Building2 className="h-5 w-5" /> {t("Nuova azienda cliente")}
          </DialogTitle>
          <DialogDescription>
            {t("Crea un'azienda e associala subito al tuo studio, con accesso operativo.")}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="a-nome">{t("Nome azienda")}</Label>
            <Input id="a-nome" value={nome} onChange={(e) => setNome(e.target.value)} maxLength={120} placeholder={t("Es. Rossi Costruzioni S.r.l.")} />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1.5">
              <Label htmlFor="a-piva">P.IVA <span className="text-muted-foreground">{t("(opz.)")}</span></Label>
              <Input id="a-piva" value={piva} onChange={(e) => setPiva(e.target.value)} placeholder="IT01234567890" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="a-cf">{t("Cod. Fiscale")} <span className="text-muted-foreground">{t("(opz.)")}</span></Label>
              <Input id="a-cf" value={cf} onChange={(e) => setCf(e.target.value)} placeholder="RSSMRA…" />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="a-settore">{t("Settore")}</Label>
            <select id="a-settore" value={settore} onChange={(e) => setSettore(e.target.value)} className="h-9 w-full rounded-md border bg-background px-2 text-sm">
              <option value="" disabled>{t("Scegli…")}</option>
              {sectors.map((s) => <option key={s.value} value={s.value}>{t(s.label)}</option>)}
            </select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="a-email">{t("Email admin cliente")} <span className="text-muted-foreground">{t("(opz.)")}</span></Label>
            <Input id="a-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="titolare@azienda.it" />
          </div>
          <div className="flex gap-2 rounded-lg border border-blue-200 bg-blue-50 p-2.5 text-xs text-blue-800">
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>
              {t("L'azienda nasce in")} <strong>{t("prova")}</strong> {t("con il tuo")} <strong>{t("accesso operativo")}</strong>{t(". Se inserisci un'email, il titolare riceve un invito per accedere; altrimenti la gestisci solo tu.")}
              {" "}{t("Al primo accesso il titolare conferma la delega e può cambiarne il livello.")}
            </span>
          </div>
          {avviso && <p role="status" className="rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-900">{avviso}</p>}
        </div>

        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={crea.isPending}>{t("Annulla")}</Button>
          <Button onClick={() => crea.mutate()} disabled={crea.isPending || !nome.trim() || !settore} className="gap-1.5">
            {crea.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
            {t("Crea azienda")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
