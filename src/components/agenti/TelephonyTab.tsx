import {useFishNumberConnectionStatus} from "@/hooks/useFishNumberConnectionStatus";
import {usePermissions} from "@/hooks/usePermissions";
import {useAuth} from "@/contexts/AuthContext";
import {connectionStatusLabel} from "@/lib/fishOnboarding";
import type {UnifiedAgent} from "@/types/unifiedAgent.types";
import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { useAiAgentsBasePath } from "@/hooks/useAiAgentsBasePath";
import { callElevenLabsProxy, requireAgentProxyV2 } from "@/modules/ai-agents/hooks/useElevenLabsProxy";
import { useUnifiedAgents } from "@/hooks/useUnifiedAgents";
import { NumberConnectionGuide } from "@/components/telephony/NumberConnectionGuide";
import { FishConnectionRequestsQueue } from "./FishConnectionRequestsQueue";
import { Link, useLocation } from "react-router-dom";
import {
  Phone,
  RefreshCw,
  Loader2,
  Link2,
  Unlink,
  Bot,
  CheckCircle,
  XCircle,
  Settings2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { toast } from "sonner";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

interface PhoneNumberV2 {
  id: string;
  company_id: string;
  numero: string;
  nome_etichetta: string | null;
  agent_id: string | null;
  provider: string | null;
  elevenlabs_phone_id: string | null;
  attivo: boolean;
  capacita: string[] | null;
  creato_il: string;
}

export function TelephonyTab() {
  const t = useT();
  const isAdminContext = useLocation().pathname.startsWith("/admin");
  const settingsUrl = isAdminContext ? "/admin/ai?section=config" : "/azienda/impostazioni/numeri-telefono";
  const companyId = useEffectiveCompanyId();
  const agentsPath = useAiAgentsBasePath();
  const queryClient = useQueryClient();
  const [syncing, setSyncing] = useState(false);

  const { data: numbers = [], isLoading, isError, refetch } = useQuery({
    queryKey: ["ai-phone-numbers-v2", companyId],
    enabled: !!companyId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("ai_phone_numbers_v2" as never)
        .select("*")
        .eq("company_id", companyId!)
        .order("creato_il", { ascending: false });
      if (error) throw error;
      return (data ?? []) as unknown as PhoneNumberV2[];
    },
  });

  const { data: allAgentsRaw = [], isError:erroreAgenti, refetch:rileggiAgenti } = useUnifiedAgents();
  const allAgents = allAgentsRaw.filter(a => a.tipo === "vocale" || a.tipo === "campagna");
  const fishAgents = allAgents.filter(agent => agent.tools_config?.voice_provider === "fish_audio");

  const assignAgent = useMutation({
    mutationFn: async ({ numberId, agentId }: { numberId: string; agentId: string | null }) => {
      if (!companyId) throw new Error("Nessuna azienda associata");
      if (agentId && !allAgents.some(a => a.id === agentId)) throw new Error("Agente non disponibile per questa azienda");
      if (allAgents.find(a => a.id === agentId)?.tools_config?.voice_provider === "fish_audio") throw new Error(t("Per assegnare una linea a Fish usa la configurazione Fish dell'agente."));
      const number = numbers.find(n => n.id === numberId);
      if (!number) throw new Error("Numero non disponibile");
      if (number.elevenlabs_phone_id) {
        const agent = allAgents.find(a => a.id === agentId);
        if (agentId && !agent?.elevenlabs_agent_id) throw new Error("Collega prima l'agente a ElevenLabs");
        await requireAgentProxyV2(companyId);
        await callElevenLabsProxy({ action: "assign_phone_agent", company_id: companyId,
          agent_id: agent?.elevenlabs_agent_id ?? null, payload: { local_phone_id: numberId } });
        return;
      }
      const { data: saved, error } = await supabase
        .from("ai_phone_numbers_v2" as never)
        .update({ agent_id: agentId } as never)
        .eq("company_id", companyId).eq("id", numberId).select("id").single();
      if (error || !saved) throw error || new Error("Numero non aggiornato");
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["ai-phone-numbers-v2"] });
      toast.success(t("Agente assegnato"));
    },
    onError: (err: Error) => toast.error(err.message),
  });

  // Collega il numero a ElevenLabs (provisioning sullo stesso account Telnyx):
  // dopo questo passaggio l'agente vocale può effettuare chiamate da quel numero.
  const linkToEL = useMutation({
    mutationFn: async (num: PhoneNumberV2) => {
      const agent = allAgents.find((a) => a.id === num.agent_id) as
        | { id: string; nome: string; elevenlabs_agent_id?: string | null }
        | undefined;
      if (!agent) throw new Error("Assegna prima un agente vocale al numero");
      if (!agent.elevenlabs_agent_id) throw new Error("L'agente non è ancora collegato a ElevenLabs");
      if (!companyId) throw new Error("Nessuna azienda associata");
      await requireAgentProxyV2(companyId);
      const res = await callElevenLabsProxy<{ elevenlabs_phone_number_id?: string; inbound_assigned?: boolean }>({
        action: "link_phone_number",
        company_id: companyId!,
        agent_id: agent.elevenlabs_agent_id,
        payload: { phone_number: num.numero },
      });
      const elPhoneId = res?.elevenlabs_phone_number_id;
      if (!elPhoneId) throw new Error("ElevenLabs non ha restituito un ID per il numero");
      return res.inbound_assigned === true;
    },
    onSuccess: (inboundAssigned) => {
      queryClient.invalidateQueries({ queryKey: ["ai-phone-numbers-v2"] });
      if (inboundAssigned) toast.success(t("Numero collegato: chiamate in entrata assegnate all'agente"));
      else toast.warning(t("Numero registrato, ma chiamate in entrata non assegnate. Riprova il collegamento."));
    },
    onError: (e: unknown) => toast.error(e instanceof Error ? e.message : t("Errore collegamento ElevenLabs")),
  });

  const syncFromEL = async () => {
    setSyncing(true);
    try {
      const result = await callElevenLabsProxy<{ phone_numbers?: { phone_number_id: string; phone_number: string; agent_id: string | null }[] }>({
        action: "get_phone_numbers",
        company_id: companyId!,
      });
      const elNumbers = result?.phone_numbers || [];
      toast.success(t("{n} numeri trovati su ElevenLabs", { n: elNumbers.length }));
      queryClient.invalidateQueries({ queryKey: ["ai-phone-numbers-v2"] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t("Errore nella sincronizzazione"));
    } finally {
      setSyncing(false);
    }
  };

  return (
    <div className="space-y-6">
      <p className="rounded-lg border bg-muted/40 p-3 text-sm">{t("Verifica la richiesta nella scheda dell’assistente, poi controlla l’assegnazione della linea. Una richiesta inviata non rende attivo il numero.")}</p>
      <NumberConnectionGuide />
      {erroreAgenti && <p role="alert">{t("Elenco assistenti non disponibile.")} <Button onClick={()=>void rileggiAgenti()}>{t("Riprova")}</Button></p>}
      {fishAgents.length > 0 && (
        <section className="rounded-xl border bg-card p-4">
          <h2 className="text-sm font-semibold">{t("Collega un numero a un assistente Fish")}</h2>
          <ul className="mt-3 divide-y">
            {fishAgents.map(agent => (
              <li key={agent.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                {companyId && <StatoLinea key={companyId+agent.id} agente={agent} azienda={companyId}/>}
                <Button asChild size="sm" variant="outline">
                  <Link to={agentsPath + "/" + agent.id + "?tab=telefonia&origine=telefonia"} aria-label={t("Collegamento numero per {nome}", { nome: String(agent.nome ?? "") })}>
                    {t("Collegamento numero")}
                  </Link>
                </Button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {companyId && <FishConnectionRequestsQueue companyId={companyId}/>}
      {/* Solo le azioni, a destra: il titolo «Numeri Telefonici» ripeteva la
          scheda e la frase su Impostazioni → Telefonia la ripete il riquadro
          vuoto qui sotto (con il suo bottone). */}
      <div className="flex items-center justify-end">
        <div className="flex items-center gap-2">
          <Button asChild variant="outline" size="sm">
            <Link to={settingsUrl}><Settings2 className="h-4 w-4 mr-1.5" /> {isAdminContext ? t("Configurazione AI") : t("Gestisci numeri")}</Link>
          </Button>
          <Button variant="outline" size="sm" onClick={syncFromEL} disabled={syncing || !companyId} title={t("Verifica i numeri dell'azienda su ElevenLabs")}>
            {syncing ? <Loader2 className="h-4 w-4 animate-spin mr-1.5" /> : <RefreshCw className="h-4 w-4 mr-1.5" />}
            {/* «Sync» all'inglese: il nome del servizio resta nel suggerimento. */}
            {t("Verifica ElevenLabs")}
          </Button>
        </div>
      </div>

      {/* Table */}
      {isLoading ? (
        <div className="flex items-center justify-center py-16">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      ) : isError ? (
        <div role="alert" className="rounded-lg border p-4"><p>{t("Impossibile caricare i numeri telefonici.")}</p>
          <Button variant="outline" className="mt-2" onClick={() => refetch()}>{t("Riprova")}</Button></div>
      ) : numbers.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-14 text-center">
          <div className="w-14 h-14 rounded-xl bg-primary/10 flex items-center justify-center mb-3">
            <Phone className="h-7 w-7 text-primary" />
          </div>
          <p className="text-foreground font-medium">{t(fishAgents.length?"Nessun numero nella rubrica telefonica AI":"Nessun numero configurato")}</p>
          <p className="text-sm text-muted-foreground mt-1 max-w-sm">
            {isAdminContext
              ? t("Per le chiamate AI occorre un numero della piattaforma configurato nel provider e assegnato a un agente. Le impostazioni dei numeri aziendali non gestiscono i numeri del superadmin.")
              : <>{t("I numeri per le chiamate AI si aggiungono in")} <strong>{t("Impostazioni → Telefonia")}</strong> {t("(sezione \"Numeri per chiamate AI\"). Poi qui li assegni a un agente vocale.")}</>}
          </p>
          <Button asChild variant="default" size="sm" className="mt-4">
            <Link to={settingsUrl}><Settings2 className="h-4 w-4 mr-1.5" /> {isAdminContext ? t("Apri configurazione piattaforma") : t("Vai a Telefonia")}</Link>
          </Button>
        </div>
      ) : (
        <div className="border rounded-lg overflow-hidden">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t("Numero")}</TableHead>
                <TableHead>{t("Etichetta")}</TableHead>
                <TableHead>{t("Provider")}</TableHead>
                <TableHead>{t("Agente Assegnato")}</TableHead>
                <TableHead>{t("EL Sync")}</TableHead>
                <TableHead>{t("Stato")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {numbers.map((num) => {
                const assignedAgent = allAgents.find((a) => a.id === num.agent_id);
                return (
                  <TableRow key={num.id}>
                    <TableCell className="font-mono text-sm font-medium">{num.numero}</TableCell>
                    <TableCell className="text-sm text-muted-foreground">
                      {num.nome_etichetta || "—"}
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline" className="text-xs">
                        {num.provider || "telnyx"}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      <Select
                        disabled={assignedAgent?.tools_config?.voice_provider === "fish_audio"}
                        value={num.agent_id || "none"}
                        onValueChange={(v) =>
                          assignAgent.mutate({ numberId: num.id, agentId: v === "none" ? null : v })
                        }
                      >
                        <SelectTrigger className="w-48 h-8 text-xs">
                          <SelectValue placeholder={t("Nessun agente")} />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="none">
                            <span className="flex items-center gap-1.5">
                              <Unlink className="h-3 w-3" /> {t("Nessuno")}
                            </span>
                          </SelectItem>
                          {allAgents.map((ag) => (
                            <SelectItem key={ag.id} value={ag.id}>
                              <span className="flex items-center gap-1.5">
                                <Bot className="h-3 w-3" /> {ag.nome}
                              </span>
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </TableCell>
                    <TableCell>
                      {assignedAgent?.tools_config?.voice_provider === "fish_audio" ? <Badge variant="outline">{t("Gestito da Fish")}</Badge> : num.elevenlabs_phone_id ? (
                        <div className="space-y-1"><span className="flex items-center gap-1 text-xs text-primary">
                          <Link2 className="h-3 w-3" /> {t("Collegato")}
                        </span>{num.agent_id && <Button size="sm" variant="outline" className="h-7 text-xs"
                          disabled={linkToEL.isPending || assignAgent.isPending}
                          onClick={() => linkToEL.mutate(num)}>{t("Verifica e riassegna")}</Button>}</div>
                      ) : num.agent_id ? (
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-7 text-xs"
                          onClick={() => linkToEL.mutate(num)}
                          disabled={linkToEL.isPending && linkToEL.variables?.id === num.id}
                        >
                          {linkToEL.isPending && linkToEL.variables?.id === num.id ? (
                            <Loader2 className="h-3 w-3 animate-spin mr-1" />
                          ) : (
                            <Link2 className="h-3 w-3 mr-1" />
                          )}
                          {t("Collega per chiamate")}
                        </Button>
                      ) : (
                        <span className="flex items-center gap-1 text-xs text-muted-foreground">
                          <Unlink className="h-3 w-3" /> {t("Assegna un agente")}
                        </span>
                      )}
                    </TableCell>
                    <TableCell>
                      {num.attivo ? (
                        <span className="flex items-center gap-1 text-xs text-primary">
                          <CheckCircle className="h-3.5 w-3.5" /> {t("Attivo")}
                        </span>
                      ) : (
                        <span className="flex items-center gap-1 text-xs text-destructive">
                          <XCircle className="h-3.5 w-3.5" /> {t("Disattivo")}
                        </span>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}

function StatoLinea({agente,azienda}:{agente:UnifiedAgent;azienda:string}) {
  const t=useT(), {isAdmin}=usePermissions(), auth=useAuth(), path=useAiAgentsBasePath();
  const gestore=isAdmin || (auth.role==="super_admin" && !auth.viewAsRole);
  const stato=useFishNumberConnectionStatus(azienda,agente.id,gestore);
  const linea=stato.data?.line, richiesta=stato.data?.request;
  const cfg=agente.tools_config as {fish?:{calendar_id?:string;routing_hours?:{enabled?:boolean;start?:string;end?:string}};edilizia_tools?:{create_appointment?:{enabled?:boolean}}}|null;
  const ore=cfg?.fish?.routing_hours;
  const messaggio=linea ? (linea.outbound?"Entrata e uscita configurate":"Solo entrata configurata")
    : richiesta?.status==="ready"?"Collegamento da verificare":richiesta && richiesta.status!=="cancelled" ? connectionStatusLabel[richiesta.status]||"Richiesta in corso" : "Da collegare";
  return <div className="min-w-0 flex-1 space-y-2">
    <p className="font-semibold">{agente.nome} · {t(agente.stato==="attivo"?"Agente attivo":agente.stato==="pausa"?"In pausa":"Non attivo")}</p>
    {gestore ? <div className="flex flex-wrap items-center gap-2 text-xs">
      <span className="rounded-md bg-muted px-2 py-1">{t(stato.isError?"Stato non disponibile":stato.isPending?"Controllo linea…":messaggio)}</span>
      {richiesta && !linea && richiesta.status!=="cancelled" && <span>{new Date(richiesta.created_at).toLocaleDateString("it-IT")}</span>}
      <button className="text-primary underline" disabled={stato.isFetching} onClick={()=>void stato.refetch()}>{t("Aggiorna stato")}</button>
    </div>:<p>{t("Linea gestita dall’amministratore")}</p>}
    <div className="flex flex-wrap gap-3 text-xs">
      {cfg?.edilizia_tools?.create_appointment?.enabled && <Link className="underline" to={path+"/"+agente.id}>{t(cfg?.fish?.calendar_id?"Agenda selezionata":"Seleziona un calendario")}</Link>}
      <Link to={path+"/"+agente.id+"?tab=strumenti"} className="underline">{t("Passaggio a operatore")} {ore?.enabled?ore.start+" – "+ore.end:t("· verifica orari")}</Link>
      <Link to={path+"/"+agente.id+"?tab=simulazioni"} className="text-primary underline">{t("Prova il flusso")}</Link>
    </div>
  </div>;
}
