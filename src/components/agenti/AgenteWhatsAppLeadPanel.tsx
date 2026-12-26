/**
 * Configurazione dell'agente WhatsApp dei lead (25/09/2026).
 *
 * Collega l'agente a un numero WhatsApp «lead» e sceglie dove prenota e cosa
 * sposta: calendario delle chiamate, pipeline e tre fasi (prenotato, fuori
 * zona, operatore), chi avvisare. Facoltativi gli showroom: se il cliente
 * chiede di venire di persona, l'agente fissa lì (sui calendari dei
 * consulenti di quello showroom) invece della telefonata. Scrive
 * ai_agents_v2.tools_config.lead_whatsapp (lo legge la edge
 * lead-agente-whatsapp) e ai_whatsapp_numbers.agent_id.
 */
import { agentiAiAuthorization } from "@/lib/authorization/commercialiAccess";
import { usePermissions } from "@/hooks/usePermissions";
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CampoIndirizzo } from "@/components/shared/CampoIndirizzo";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Loader2, MessageCircle, Plus, Save, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

interface Props {
  agentId: string;
  companyId: string;
  toolsConfig: unknown;
  /** Stato dell'agente: finché non è «attivo» chi scrive al numero non riceve risposta. */
  stato: string | null;
}

interface LeadWhatsAppCfg {
  calendario_id?: string;
  pipeline_id?: string;
  fase_prenotato_id?: string;
  fase_fuori_zona_id?: string;
  fase_operatore_id?: string;
  utenti_da_avvisare?: string[];
  giorni_proposta?: number;
  tag_prenotato?: string;
  solo_feriali?: boolean;
  showroom?: ShowroomCfg[];
  fase_showroom_id?: string;
}

interface ShowroomCfg {
  nome: string;
  indirizzo?: string | null;
  calendari: string[];
}

const NESSUNA = "__nessuna__";
const SCOLLEGA = "__scollega__";

function leggiCfg(toolsConfig: unknown): LeadWhatsAppCfg {
  const r = toolsConfig && typeof toolsConfig === "object" ? (toolsConfig as Record<string, unknown>) : {};
  return r.lead_whatsapp && typeof r.lead_whatsapp === "object" ? (r.lead_whatsapp as LeadWhatsAppCfg) : {};
}

export function AgenteWhatsAppLeadPanel({ agentId, companyId, toolsConfig, stato }: Props) {
  const t = useT();
  const qc = useQueryClient();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const db = supabase as any;

  const [cercaUtente, cerca] = useState("");
  const { data: dati, isLoading, isError, refetch } = useQuery({
    queryKey: ["agente-whatsapp-lead-opzioni", companyId],
    enabled: !!companyId,
    queryFn: async () => {
      const [numeri, calendari, pipeline, fasi, utenti, sedi] = await Promise.all([
        db.from("ai_whatsapp_numbers").select("id, numero, display_name, purpose, agent_id").eq("company_id", companyId).is("deleted_at", null),
        db.from("marketing_calendars").select("id, name").eq("company_id", companyId).eq("is_active", true).order("name"),
        db.from("marketing_pipelines").select("id, name").eq("company_id", companyId).order("position"),
        db.from("marketing_pipeline_stages").select("id, name, pipeline_id, position").eq("company_id", companyId).order("position"),
        db.from("profiles").select("id, first_name, last_name, email").eq("company_id", companyId).order("first_name"),
        db.from("company_sedi").select("id, nome, indirizzo").eq("company_id", companyId).eq("attiva", true).order("nome"),
      ]);
      if ([numeri,calendari,pipeline,fasi,utenti,sedi].some(x => x.error)) throw new Error("Impossibile leggere le opzioni");
      return {
        numeri: (numeri.data ?? []) as Array<{ id: string; numero: string | null; display_name: string | null; purpose: string | null; agent_id: string | null }>,
        calendari: (calendari.data ?? []) as Array<{ id: string; name: string }>,
        pipeline: (pipeline.data ?? []) as Array<{ id: string; name: string }>,
        fasi: (fasi.data ?? []) as Array<{ id: string; name: string; pipeline_id: string }>,
        utenti: (utenti.data ?? []) as Array<{ id: string; first_name: string | null; last_name: string | null; email: string | null }>,
        sedi: (sedi.data ?? []) as Array<{ id: string; nome: string; indirizzo: string | null }>,
      };
    },
  });

  const iniziale = useMemo(() => leggiCfg(toolsConfig), [toolsConfig]);
  const [versione,setVersione]=useState((toolsConfig as {lead_whatsapp?:unknown}|null)?.lead_whatsapp ?? null);
  // "" finché l'utente non sceglie: vale il numero già collegato all'agente.
  const [numeroScritto, setNumeroId] = useState<string>("");
  const [calendarioId, setCalendarioId] = useState<string>(iniziale.calendario_id ?? "");
  const [pipelineId, setPipelineId] = useState<string>(iniziale.pipeline_id ?? "");
  const [fasePrenotato, setFasePrenotato] = useState<string>(iniziale.fase_prenotato_id ?? "");
  const [faseFuoriZona, setFaseFuoriZona] = useState<string>(iniziale.fase_fuori_zona_id ?? "");
  const [faseOperatore, setFaseOperatore] = useState<string>(iniziale.fase_operatore_id ?? "");
  const [utenti, setUtenti] = useState<string[]>(iniziale.utenti_da_avvisare ?? []);
  const [giorni, setGiorni] = useState<number>(iniziale.giorni_proposta ?? 7);
  const [tag, setTag] = useState<string>(iniziale.tag_prenotato ?? "");
  const [soloFeriali, setSoloFeriali] = useState<boolean>(iniziale.solo_feriali === true);
  const [showroom, setShowroom] = useState<ShowroomCfg[]>(
    Array.isArray(iniziale.showroom) ? iniziale.showroom.map((x) => ({ nome: x.nome ?? "", indirizzo: x.indirizzo ?? "", calendari: x.calendari ?? [] })) : [],
  );
  const [faseShowroom, setFaseShowroom] = useState<string>(iniziale.fase_showroom_id ?? "");
  const cambiaShowroom = (i: number, patch: Partial<ShowroomCfg>) =>
    setShowroom((prev) => prev.map((x, j) => (j === i ? { ...x, ...patch } : x)));

  const numeroCollegato = dati?.numeri.find((n) => n.agent_id === agentId)?.id || "";
  // SCOLLEGA = l'utente ha scelto di togliere il numero dall'agente.
  const numeroId = numeroScritto === SCOLLEGA ? "" : (numeroScritto || numeroCollegato);

  const fasiPipeline = (dati?.fasi ?? []).filter((f) => f.pipeline_id === pipelineId);
  const numeroScelto = dati?.numeri.find((n) => n.id === numeroId);

  const agentiAi = agentiAiAuthorization(usePermissions());
  const attiva = useMutation({
    mutationFn: async () => {
      if (!agentiAi.attiva) throw new Error(t("Non ti è consentito attivare o sospendere agenti AI."));
      const { data: agg, error } = await db.from("ai_agents_v2").update({ stato: "attivo" })
        .eq("id", agentId).eq("company_id", companyId).select("id");
      if (error) throw new Error(error.message);
      if (!agg?.length) throw new Error(t("Non hai il permesso di attivare questo agente."));
    },
    onSuccess: () => {
      toast.success(t("Agente attivo: risponde ai messaggi WhatsApp"));
      qc.invalidateQueries({ queryKey: ["agent-detail", companyId, agentId] });
      qc.invalidateQueries({ queryKey: ["unified-ai-agents"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const salva = useMutation({
    mutationFn: async () => {
      if (!agentiAi.configura) throw new Error(t("Non ti è consentito creare o configurare agenti AI."));
      if (!numeroId && numeroScritto !== SCOLLEGA) throw new Error(t("Scegli il numero WhatsApp su cui risponde l'agente."));
      if (numeroId && !calendarioId) throw new Error(t("Scegli il calendario su cui l'agente fissa le chiamate."));
      if (numeroScelto?.agent_id && numeroScelto.agent_id !== agentId) {
        throw new Error(t("Questo numero è già collegato a un altro agente: scollegalo prima da quello."));
      }
      // tools_config fresco dal database: gli altri rami (voce, strumenti) restano com'erano.
      const showroomValidi = showroom
        .map((x) => ({ nome: x.nome.trim(), indirizzo: (x.indirizzo ?? "").trim() || null, calendari: x.calendari }))
        .filter((x) => x.nome || x.calendari.length);
      const senzaCalendario = showroomValidi.find((x) => !x.nome || !x.calendari.length);
      if (senzaCalendario) {
        throw new Error(senzaCalendario.nome
          ? t("Scegli almeno un calendario per lo showroom «{nome}».", { nome: senzaCalendario.nome })
          : t("Ogni showroom ha bisogno di un nome."));
      }
      const lead_whatsapp: LeadWhatsAppCfg = {
        calendario_id: calendarioId,
        pipeline_id: pipelineId || undefined,
        fase_prenotato_id: fasePrenotato || undefined,
        fase_fuori_zona_id: faseFuoriZona || undefined,
        fase_operatore_id: faseOperatore || undefined,
        utenti_da_avvisare: utenti,
        giorni_proposta: Math.min(21, Math.max(1, Math.round(giorni || 7))),
        tag_prenotato: tag.trim() || undefined,
        solo_feriali: soloFeriali,
        showroom: showroomValidi,
        fase_showroom_id: faseShowroom || undefined,
      };
      // .select("id"): senza permesso l'update non dà errore ma non tocca righe,
      // e il messaggio «salvato» sarebbe falso.
      const { error } = await db.rpc("save_agent_lead_line", {
        p_company: companyId, p_agent: agentId, p_previous: numeroCollegato || null,
        p_number: numeroId || null, p_config: lead_whatsapp,
        p_expected: versione,
      });
      if (error) throw new Error(error.code === "PGRST202" || error.code === "42883"
        ? t("Il salvataggio richiede l’aggiornamento del server. Nessun numero modificato.") : error.message);
      return numeroId ? lead_whatsapp : versione;
    },
    onSuccess: (salvata) => {
      setVersione(salvata);
      setNumeroId("");
      toast.success(t("Agente WhatsApp configurato"));
      qc.invalidateQueries({ queryKey: ["agente-whatsapp-lead-opzioni", companyId] });
      qc.invalidateQueries({ queryKey: ["attivita-numero-ai", companyId,agentId] });
      qc.invalidateQueries({ queryKey: ["agent-detail", companyId, agentId] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const sceltaFase = (valore: string, cambia: (v: string) => void, etichetta: string) => (
    <div>
      <label className="text-xs font-medium mb-1 block">{t(etichetta)}</label>
      <Select value={valore || NESSUNA} onValueChange={(v) => cambia(v === NESSUNA ? "" : v)} disabled={!pipelineId}>
        <SelectTrigger className="h-9"><SelectValue placeholder={t("Nessuna")} /></SelectTrigger>
        <SelectContent>
          <SelectItem value={NESSUNA}>{t("Non spostare")}</SelectItem>
          {fasiPipeline.map((f) => <SelectItem key={f.id} value={f.id}>{f.name}</SelectItem>)}
        </SelectContent>
      </Select>
    </div>
  );

  if (isError) return <p role="alert">{t("Impossibile leggere numeri e calendari.")} <Button onClick={()=>void refetch()}>{t("Riprova")}</Button></p>;
  const collegati = dati?.numeri.filter(n=>n.agent_id===agentId) ?? [];
  if (collegati.length>1 || collegati.some(n=>n.purpose!=="lead")) return (
    <Card className="space-y-2 border-orange-200 p-4 text-sm">
      <strong>{t(collegati.length>1?"Più numeri collegati":"WhatsApp operativo")}</strong>
      {collegati.map(n=><p key={n.id}>{n.display_name} · {n.numero}</p>)}
      <p>{t("Le regole per i lead commerciali si applicano solo a un numero dedicato ai lead. Gestisci la destinazione del numero in WhatsApp.")}</p>
    </Card>
  );
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-sm flex items-center gap-1.5">
          <MessageCircle className="h-4 w-4" /> {t("Risposte su WhatsApp ai lead")}
        </CardTitle>
        <p className="text-xs text-muted-foreground">
          {t("Chi scrive al numero scelto parla con questo agente: fa le domande del prompt, propone gli orari liberi del calendario, fissa la chiamata (o lo showroom, se il cliente lo chiede), sposta l'opportunità e scrive negli appunti il riepilogo della chat. Se un collega mette in pausa la conversazione, l'agente tace.")}
        </p>
      </CardHeader>
      <CardContent className="space-y-3">
        {stato !== "attivo" && (
          <div className="rounded-md border border-orange-200 bg-orange-50 p-3 text-xs text-orange-800 flex items-center justify-between gap-3">
            <span>{t("Prima di attivare, salva un numero per i lead e un calendario attivo.")}</span>
            <Button size="sm" variant="outline" onClick={() => attiva.mutate()} disabled={attiva.isPending || !numeroCollegato || !iniziale.calendario_id || !dati?.calendari.some(c=>c.id===iniziale.calendario_id)}>
              {attiva.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : t("Attiva l'agente")}
            </Button>
          </div>
        )}
        {isLoading ? (
          <div className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> {t("Caricamento…")}</div>
        ) : (
          <>
            <div>
              <label className="text-xs font-medium mb-1 block">{t("Numero WhatsApp")}</label>
              <Select value={numeroScritto === SCOLLEGA ? SCOLLEGA : (numeroId || NESSUNA)} onValueChange={(v) => setNumeroId(v === NESSUNA ? "" : v)}>
                <SelectTrigger className="h-9"><SelectValue placeholder={t("Scegli il numero")} /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={NESSUNA}>{t("Scegli il numero")}</SelectItem>
                  {numeroCollegato && <SelectItem value={SCOLLEGA}>{t("Nessun numero (scollega l'agente)")}</SelectItem>}
                  {(dati?.numeri ?? []).filter(n=>n.purpose==="lead").map((n) => (
                    <SelectItem disabled={!!n.agent_id && n.agent_id!==agentId} key={n.id} value={n.id}>
                      {(n.display_name || t("Numero")).trim()} · {n.numero ?? ""}{n.agent_id && n.agent_id !== agentId ? ` ${t("(collegato a un altro agente)")}` : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {numeroScelto && numeroScelto.purpose !== "lead" && (
                <p className="text-xs text-orange-700 mt-1">
                  {t("Questo numero non è impostato come «Lead»: l'agente risponde solo sui numeri lead.")}
                </p>
              )}
            </div>
            <div>
              <label className="text-xs font-medium mb-1 block">{t("Calendario delle chiamate")}</label>
              <Select value={calendarioId || NESSUNA} onValueChange={(v) => setCalendarioId(v === NESSUNA ? "" : v)}>
                <SelectTrigger className="h-9"><SelectValue placeholder={t("Scegli il calendario")} /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={NESSUNA}>{t("Scegli il calendario")}</SelectItem>
                  {(dati?.calendari ?? []).map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground mt-1">{t("L'agente propone solo gli orari liberi di questo calendario: fasce, margini, preavviso e impegni su Google.")}</p>
            </div>
            <div>
              <label className="text-xs font-medium mb-1 block">{t("Pipeline")}</label>
              <Select value={pipelineId || NESSUNA} onValueChange={(v) => { setPipelineId(v === NESSUNA ? "" : v); setFasePrenotato(""); setFaseFuoriZona(""); setFaseOperatore(""); setFaseShowroom(""); }}>
                <SelectTrigger className="h-9"><SelectValue placeholder={t("Nessuna")} /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={NESSUNA}>{t("Nessuna")}</SelectItem>
                  {(dati?.pipeline ?? []).map((p) => <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              {sceltaFase(fasePrenotato, setFasePrenotato, "Quando fissa la chiamata")}
              {sceltaFase(faseFuoriZona, setFaseFuoriZona, "Se è fuori zona")}
              {sceltaFase(faseOperatore, setFaseOperatore, "Se passa a una persona")}
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="text-xs font-medium mb-1 block">{t("Tag quando prenota (facoltativo)")}</label>
                <Input value={tag} onChange={(e) => setTag(e.target.value)} placeholder={t("es. appuntamento fissato")} className="h-9" />
              </div>
              <div>
                <label className="text-xs font-medium mb-1 block">{t("Giorni in cui cercare orari")}</label>
                <Input type="number" min={1} max={21} value={giorni} onChange={(e) => setGiorni(Number(e.target.value))} className="h-9 w-24" />
              </div>
            </div>
            <label className="flex items-center gap-2 text-sm cursor-pointer">
              <Checkbox checked={soloFeriali} onCheckedChange={(v) => setSoloFeriali(v === true)} />
              {t("Proponi solo orari dal lunedì al venerdì")}
            </label>
            <div className="rounded-md border p-3 space-y-3">
              <div>
                <p className="text-sm font-medium">{t("Appuntamenti in showroom (facoltativo)")}</p>
                <p className="text-xs text-muted-foreground">
                  {t("Se il cliente chiede di venire di persona, l'agente gli fa scegliere lo showroom e fissa sul primo calendario libero dei suoi consulenti. Senza showroom l'agente fissa solo telefonate.")}
                </p>
              </div>
              {showroom.map((x, i) => (
                <div key={i} className="rounded-md border bg-muted/30 p-2 space-y-2">
                  <div className="grid gap-2 sm:grid-cols-[1fr_2fr_auto]">
                    <Input value={x.nome} onChange={(e) => cambiaShowroom(i, { nome: e.target.value })} placeholder={t("Nome (es. Lissone)")} className="h-9" />
                    <CampoIndirizzo
                      aria-label={t("Indirizzo dello showroom")}
                      value={x.indirizzo ?? ""}
                      onChange={(v) => cambiaShowroom(i, { indirizzo: v })}
                      placeholder={t("Indirizzo che l'agente scrive al cliente")}
                      className="h-9"
                    />
                    <Button type="button" variant="ghost" size="icon" aria-label={t("Togli lo showroom")} onClick={() => setShowroom((prev) => prev.filter((_, j) => j !== i))}>
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                  <div className="max-h-32 overflow-y-auto rounded-md border bg-background p-2 grid gap-1 sm:grid-cols-2">
                    {(dati?.calendari ?? []).map((c) => (
                      <label key={c.id} className="flex items-center gap-2 text-sm cursor-pointer">
                        <Checkbox
                          checked={x.calendari.includes(c.id)}
                          onCheckedChange={(v) => cambiaShowroom(i, { calendari: v ? [...x.calendari, c.id] : x.calendari.filter((id) => id !== c.id) })}
                        />
                        {c.name}
                      </label>
                    ))}
                  </div>
                </div>
              ))}
              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="outline" size="sm" onClick={() => setShowroom((prev) => [...prev, { nome: "", indirizzo: "", calendari: [] }])}>
                  <Plus className="h-4 w-4 mr-1" /> {t("Aggiungi showroom")}
                </Button>
                {showroom.length === 0 && (dati?.sedi.length ?? 0) > 0 && (
                  <Button type="button" variant="outline" size="sm" onClick={() => setShowroom((dati?.sedi ?? []).map((s) => ({ nome: s.nome, indirizzo: s.indirizzo ?? "", calendari: [] as string[] })))}>
                    {t("Parti dalle sedi dell'azienda")}
                  </Button>
                )}
              </div>
              {showroom.length > 0 && sceltaFase(faseShowroom, setFaseShowroom, "Quando fissa in showroom (se vuoto, come la chiamata)")}
            </div>
            <div>
              <label className="text-xs font-medium mb-1 block">{t("Chi avvisare (prenotazioni e passaggi a una persona)")}</label>
              <Input aria-label={t("Cerca collega")} placeholder={t("Cerca per nome o email")} value={cercaUtente} onChange={e=>cerca(e.target.value)}/>
              <div className="max-h-40 overflow-y-auto rounded-md border p-2 space-y-1">
                {(dati?.utenti ?? []).filter(u=>[u.first_name,u.last_name,u.email].join(" ").toLowerCase().includes(cercaUtente.trim().toLowerCase())).map((u) => {
                  const nome = [u.first_name, u.last_name].filter(Boolean).join(" ") || u.email || t("Utente");
                  const scelto = utenti.includes(u.id);
                  return (
                    <label key={u.id} className="flex items-center gap-2 text-sm cursor-pointer">
                      <Checkbox
                        checked={scelto}
                        onCheckedChange={(v) => setUtenti((prev) => v ? [...prev, u.id] : prev.filter((x) => x !== u.id))}
                      />
                      {nome}
                    </label>
                  );
                })}
              </div>
            </div>
            <Button onClick={() => salva.mutate()} disabled={salva.isPending || (numeroScritto!==SCOLLEGA && (!calendarioId || numeroScelto?.purpose!=="lead"))}>
              {salva.isPending ? <Loader2 className="h-4 w-4 animate-spin mr-1.5" /> : <Save className="h-4 w-4 mr-1.5" />}
              {t("Salva il collegamento WhatsApp")}
            </Button>
          </>
        )}
      </CardContent>
    </Card>
  );
}
