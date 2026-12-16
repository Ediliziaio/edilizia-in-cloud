import { UniformSelect } from "@/components/ui/uniform-select";
import { useVoiceLines } from "@/lib/centralinoLines";
import { useState, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { Button, type ButtonProps } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Bot, Phone, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

interface VoiceAgent {
  id: string;
  nome: string;
  tipo: string;
  tools_config?: {voice_provider?:string;fish?:{flow_id?:string}};
  stato: string;
  elevenlabs_agent_id: string | null;
}

interface AiCallButtonProps {
  callback?: {id:string; updated_at:string};
  /** Numero da chiamare (E.164 o nazionale). Obbligatorio se manca contactId. */
  phone?: string | null;
  /** Se passato, l'edge function risolve il numero dal contatto e rispetta l'opt-out. */
  contactId?: string | null;
  contactName?: string | null;
  label?: string;
  variant?: ButtonProps["variant"];
  size?: ButtonProps["size"];
  className?: string;
  iconOnly?: boolean;
  /** Niente pulsante: il dialogo lo apre chi usa il componente, per esempio da un menu. */
  senzaPulsante?: boolean;
  aperto?: boolean;
  onAperto?: (aperto: boolean) => void;
}

/**
 * Pulsante riutilizzabile "Chiama con AI": apre un dialog per scegliere un agente
 * vocale e avvia la chiamata tramite initiate-outbound-call (ElevenLabs + Telnyx).
 * Usato sia in Contatti che nella scheda Cliente. Legge gli agenti dal nuovo modello
 * ai_agents_v2 (quelli creati dalla pagina Agenti AI).
 */
export function AiCallButton({
  callback,
  phone,
  contactId,
  contactName,
  label = "Chiama con AI",
  variant = "outline",
  size = "sm",
  className,
  iconOnly = false,
  senzaPulsante = false,
  aperto,
  onAperto,
}: AiCallButtonProps) {
  const t = useT();
  const companyId = useEffectiveCompanyId();
  const [apertoQui, setApertoQui] = useState(false);
  const open = aperto ?? apertoQui;
  const setOpen = onAperto ?? setApertoQui;
  const [agentId, setAgentId] = useState("");
  const [calling, setCalling] = useState(false);
  const attempt = useRef<{ target: string; key: string } | null>(null);

  const { data: available = [], isLoading } = useQuery({
    queryKey: ["voice-agents-for-call", companyId],
    enabled: !!companyId && open,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("ai_agents_v2" as never)
        .select("id, nome, tipo, stato, elevenlabs_agent_id, tools_config")
        .eq("company_id", companyId!)
        .in("tipo", ["vocale", "campagna"])
        .eq("stato", "attivo")
        .order("nome");
      if (error) throw error;
      return (data ?? []) as unknown as VoiceAgent[];
    },
  });

  const agents=callback ? available.filter(a=>a.tools_config?.voice_provider==="fish_audio" && a.tools_config?.fish?.flow_id==="sales_outbound") : available;
  const [lineId,setLineId]=useState("");
  const lines=useVoiceLines(open && !!agentId);
  const fish=agents.find(a=>a.id===agentId)?.tools_config?.voice_provider==="fish_audio";
  const choices=(lines.data||[]).filter(l=>l.agent_id===agentId && (fish?l.fish:l.eleven));
  const selected=choices.find(l=>l.line_id===lineId) || (!lineId && choices.length===1 ? choices[0] : undefined);
  const noTarget = !phone && !contactId;

  const handleCall = async () => {
    if (!agentId) {
      toast.error(t("Seleziona un agente vocale"));
      return;
    }
    setCalling(true);
    try {
      const body: Record<string, unknown> = { agent_id: agentId };
      if(selected) body.line_id=selected.line_id;
      if(callback){
        body.callback_id=callback.id;
        body.callback_version=callback.updated_at;
        body.expected_phone=phone;
      }
      const target = JSON.stringify([companyId, agentId, contactId, phone,selected?.line_id]);
      if (attempt.current?.target !== target) attempt.current = { target, key: crypto.randomUUID() };
      body.idempotency_key = attempt.current.key;
      body.company_id = companyId;
      if (contactId) body.contact_id = contactId;
      else if (phone) body.phone_number = phone;
      // Pre-check crediti: check-credits-before-call esisteva ma nessuno la
      // chiamava. Meglio un "ti mancano 0,10 €" prima, che un 402 muto dopo.
      const pre = await supabase.functions.invoke("check-credits-before-call", { body: { agentId } });
      const esito = pre.data as { allowed?: boolean; reason?: string; balance_eur?: number; min_required_eur?: number } | null;
      if (esito && esito.allowed === false) {
        const saldo = typeof esito.balance_eur === "number" ? esito.balance_eur.toFixed(2) : "?";
        const minimo = typeof esito.min_required_eur === "number" ? esito.min_required_eur.toFixed(2) : "0.10";
        throw new Error(
          esito.reason === "insufficient_balance"
            ? t("Crediti AI insufficienti: saldo {saldo} €, servono almeno {minimo} €. Ricarica per chiamare.", { saldo, minimo })
            : t("Chiamate AI bloccate per questa azienda (credito esaurito). Ricarica per riattivarle."),
        );
      }
      const { data, error } = await supabase.functions.invoke("initiate-outbound-call", { body });
      if (error) {
        const response=error.context;
        const reason=response instanceof Response ? await response.clone().json().catch(():null=>null) : null;
        throw new Error(reason?.error || t("Errore nell'avvio della chiamata"));
      }
      if ((data as { error?: string })?.error) throw new Error((data as { error?: string }).error);
      toast.success((data as { message?: string })?.message || t("Chiamata AI avviata"));
      attempt.current = null;
      setOpen(false);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : t("Errore nell'avvio della chiamata"));
    } finally {
      setCalling(false);
    }
  };

  return (
    <>
      {!senzaPulsante && (
        <Button
          variant={variant}
          size={size}
          className={className}
          disabled={noTarget}
          onClick={() => setOpen(true)}
          title={noTarget ? t("Numero mancante") : t(label)}
        >
          <Phone className={iconOnly ? "h-4 w-4" : "h-3.5 w-3.5 mr-2"} />
          {!iconOnly && t(label)}
        </Button>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Bot className="h-5 w-5 text-primary" />
              {t("Chiama con Agente AI")}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <p className="text-sm text-muted-foreground">
              {t("Seleziona un agente vocale per chiamare")}
              {contactName ? <strong> {contactName}</strong> : ""}
              {phone ? <span className="font-mono"> ({phone})</span> : ""}.
            </p>
            {isLoading ? (
              <div className="flex items-center gap-2 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" /> {t("Caricamento agenti…")}
              </div>
            ) : agents.length === 0 ? (
              <p className="rounded-md border border-dashed p-3 text-sm text-muted-foreground">
                {callback?t("Richiami commerciali e opportunità")+" · "+t("Crea assistente"):t("Nessun agente vocale attivo. Creane uno in Agenti AI e collega un numero nella tab Telefonia.")}
              </p>
            ) : (
              <><Select value={agentId} onValueChange={id=>{setAgentId(id);setLineId("")}}>
                <SelectTrigger><SelectValue placeholder={t("Seleziona agente…")} /></SelectTrigger>
                <SelectContent>
                  {agents.map((a) => (
                    <SelectItem key={a.id} value={a.id}>{a.nome}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {agentId && (lines.isError ? <p role="alert">{t("Verifica linee non riuscita")}</p> :
                choices.length ? <UniformSelect aria-label={t("Numero di uscita AI")} className="mt-2 h-11 w-full rounded-md border bg-background px-2" value={selected?.line_id || ""} onChange={e=>setLineId(e.target.value)}>
                <option value="">{t("Scegli la linea di uscita")}</option>
                {choices.map(l=><option key={l.line_id} value={l.line_id}>{l.numero}</option>)}</UniformSelect>
                : <p className="text-sm">{lines.isPending?t("Verifico le linee…"):fish?t("Nessuna linea abilitata in uscita"):t("Verifica della linea precedente alla chiamata")}</p>)}</>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>{t("Annulla")}</Button>
            <Button onClick={handleCall} disabled={calling || (callback && !selected) || lines.isError || lines.isPending || (!selected && (fish || !!lineId || choices.length>0)) || !agentId || agents.length === 0}>
              {calling && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              {t("Avvia chiamata")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
