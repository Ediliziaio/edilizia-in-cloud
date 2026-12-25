import {AndamentoAI} from "./AndamentoAI";
import {csvVoce,periodoVoce,previsioneVoce} from "@/lib/agentVoiceCosts";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { CreditCard, Wallet, Clock, ShieldAlert } from "lucide-react";
import { toast } from "sonner";
import { format } from "date-fns";
import { formatEur, formatMinutes, estimateConversationsRemaining } from "@/modules/ai-agents/lib/creditCalculator";
import { useAgentCredits, useCreditTopups, useUsageByAgent } from "@/modules/ai-agents/hooks/useAgentCredits";
import { humanTaskLabel,euroBreve,scaricaDatiAI,movimentoAI,importoAI,riepilogoAI } from "@/lib/agentMeasures";
import { queryKeys } from "@/lib/queryKeys";
import { useCompanyAiSpendStats } from "@/hooks/ai-provider";
import { useAuth } from "@/contexts/AuthContext";
import { Link } from "react-router-dom";
import { useT, dateFnsCampo } from "@/lib/campo/lingua/LinguaCampo";

interface CreditTransaction {
  id: string;
  tipo: string;
  crediti: number;
  saldo_prima: number;
  saldo_dopo: number;
  descrizione: string | null;
  creato_il: string;
}

const TOPUP_OPTIONS = [
  { amount: 10, label: "€10" },
  { amount: 20, label: "€20", popular: true },
  { amount: 50, label: "€50" },
  { amount: 100, label: "€100" },
];

export function CreditiTab({days,periodo}:{days:number;periodo:(n:number)=>void}) {
  const tr = useT();
  const companyId = useEffectiveCompanyId();
  const queryClient = useQueryClient();
  const { role } = useAuth();
  // La ricarica manuale non passa da un pagamento: la fa lo staff di
  // piattaforma (topup-credits risponde 403 agli altri, dal 26/09/2026).
  // Le aziende ricaricano da Impostazioni → Crediti, con Stripe.
  const isSuperAdmin = role === "super_admin";
  const { data: credits, isLoading, isError: erroreSaldo, refetch: rileggiSaldo } = useAgentCredits();
  const { data: topups,refetch:ricaricaStorico,isError:erroreRicariche } = useCreditTopups();

  const { data: usageByAgent, isLoading:attesaVoce,isError:erroreVoce,refetch:ricaricaVoce } = useUsageByAgent();
  // MP05-FIX: breakdown spesa AI 30gg (NO modello esposto, NO costi reali)

  const { data: aiSpend, isError: erroreConsumi,isLoading:attesaConsumi,refetch:ricaricaConsumi } = useCompanyAiSpendStats({ days });

  const [selectedAmount, setSelectedAmount] = useState<number | null>(20);
  const [customAmount, setCustomAmount] = useState("");
  const [showConfirmDialog, setShowConfirmDialog] = useState(false);
  const [isTopupLoading, setIsTopupLoading] = useState(false);

  // Auto-recharge state
  const [draftEnabled, setAutoRechargeEnabled] = useState<boolean>();
  const autoRechargeEnabled=draftEnabled ?? credits?.auto_recharge_enabled ?? false;
  const [draftThreshold, setAutoRechargeThreshold] = useState<string>();
  const autoRechargeThreshold=draftThreshold ?? String(credits?.auto_recharge_threshold ?? 5);
  const [draftAmount, setAutoRechargeAmount] = useState<string>();
  const autoRechargeAmount=draftAmount ?? String(credits?.auto_recharge_amount ?? 20);
  const [isSavingAutoRecharge, setIsSavingAutoRecharge] = useState(false);

  // Credit transactions from new table
  const [pagina,vai]=useState(0);
  const [fino,aggiornaFino]=useState(()=>new Date().toISOString());
  const { data: righe = [], isError: erroreStorico, isLoading: attesaStorico,refetch: rileggi } = useQuery({
    queryKey: ["ai-credit-transactions", companyId, pagina, fino],
    enabled: !!companyId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("ai_credit_transactions" as never)
        .select("*")
        .eq("company_id", companyId!)
        .order("creato_il", { ascending: false })
        .lte("creato_il",fino).order("id",{ascending:false}).range(pagina*50,pagina*50+50);
      if (error) throw error;
      return (data ?? []) as unknown as CreditTransaction[];
    },
  });

  function aggiorna() {
    vai(0);
    aggiornaFino(new Date().toISOString());
    void rileggiSaldo();
    void ricaricaVoce();
    void ricaricaConsumi();
    void ricaricaStorico();
  }
  const transactions=righe.slice(0,50);
  const estratto=riepilogoAI(transactions);
  const balance = credits?.balance_eur ?? 0;
  const spent = credits?.total_spent_eur ?? 0;
  const recharged = credits?.total_recharged_eur ?? 0;
  const blocked = credits?.calls_blocked ?? false;

  const haCampione = !!usageByAgent?.some(u=>u.minutes>0 && u.cost>0);
  const avgCostPerMin = usageByAgent && haCampione
    ? usageByAgent.reduce((s, u) => s + u.cost, 0) / usageByAgent.reduce((s, u) => s + u.minutes, 0)
    : 0.04;

  const estConversations = estimateConversationsRemaining(balance, avgCostPerMin, 5);

  const balanceColor = blocked || balance <= 0 ? "text-destructive"
    : balance <= (credits?.alert_threshold_eur ?? 5) ? "text-orange-500"
    : "text-primary";

  const borderColor = blocked || balance <= 0 ? "border-destructive"
    : balance <= (credits?.alert_threshold_eur ?? 5) ? "border-orange-500"
    : "border-primary";

  const topupAmount = selectedAmount ?? (customAmount ? parseFloat(customAmount) : 0);

  const handleTopup = async () => {
    if (topupAmount < 5) { toast.error(tr("Importo minimo €5.00")); return; }
    setIsTopupLoading(true);
    try {
      const { data, error } = await supabase.functions.invoke("topup-credits", {
        body: { companyId: credits?.company_id, amountEur: topupAmount, service: "ai_agents", paymentMethod: "manual_admin" },
      });
      if (error) throw error;
      if (data?.error) throw new Error(data.error);
      toast.success(tr("Ricarica di {topupAmount} completata!", { topupAmount: formatEur(topupAmount) }));
      queryClient.invalidateQueries({ queryKey: queryKeys.aiCredits.all });
      aggiorna();
      setShowConfirmDialog(false);
    } catch {
      toast.error(tr("Errore durante la ricarica"));
    } finally {
      setIsTopupLoading(false);
    }
  };

  const handleSaveAutoRecharge = async () => {
    if(autoRechargeEnabled && !(Number(autoRechargeThreshold)>=1 && Number(autoRechargeAmount)>=5 && Number(autoRechargeAmount)%5===0)) {
      toast.error(tr("Inserisci una soglia di almeno 1 € e una ricarica multipla di 5 €."));
      return;
    }
    setIsSavingAutoRecharge(true);
    try {
      const cId = credits?.company_id;
      if (!cId) throw new Error("company_id mancante");
      const { data: salvate, error } = await supabase
        .from("ai_credits" as never)
        .update({
          auto_recharge_enabled: autoRechargeEnabled,
          ...(autoRechargeEnabled ? {auto_recharge_threshold: Number(autoRechargeThreshold),
          auto_recharge_amount: Number(autoRechargeAmount)} : {}),
          updated_at: new Date().toISOString(),
        } as never)
        .eq("company_id" as never, cId as never)
        .select("company_id");
      if (error) throw error;
      // Una UPDATE che la RLS filtra non dà errore: senza righe non si è salvato nulla.
      if (!salvate || (salvate as unknown[]).length === 0) {
        throw new Error(tr("La ricarica automatica la cambia lo staff di piattaforma"));
      }
      queryClient.invalidateQueries({ queryKey: queryKeys.aiCredits.all });
      toast.success(tr("Impostazioni ricarica automatica salvate"));
    } catch (e) {
      toast.error(e instanceof Error && e.message ? e.message : tr("Errore nel salvataggio"));
    } finally {
      setIsSavingAutoRecharge(false);
    }
  };

  if(erroreSaldo) return <p role="alert">{tr("Saldo non disponibile.")} <Button onClick={()=>void rileggiSaldo()}>{tr("Riprova")}</Button></p>;
  if (isLoading) return <div className="space-y-4"><Skeleton className="h-8 w-48" /><Skeleton className="h-[200px]" /></div>;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="mr-auto text-xl font-bold text-foreground">{tr("Crediti e consumi")}</h2>
        <Button size="sm" variant="outline" onClick={aggiorna}>{tr("Aggiorna")}</Button>
        {!isSuperAdmin && <Button asChild size="sm"><Link to="/azienda/impostazioni/abbonamento?tab=portafoglio"><CreditCard className="size-4 mr-2"/>{tr("Ricarica i crediti")}</Link></Button>}
      </div>

      {/* Hero Card — Balance */}
      <Card className={`border-l-4 ${credits?borderColor:"border-muted"}`}>
        <CardContent className="p-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div>
              <p className="text-sm font-semibold text-muted-foreground">{tr("Saldo Disponibile")}</p>
              <p className={`text-3xl break-words font-extrabold mt-1 ${balanceColor}`}>{credits ? euroBreve(balance) : tr("Non disponibile")}</p>
              <div className="mt-4">
                <div className="flex flex-wrap gap-3 text-sm">
                  <span>{tr("Ricariche registrate")} <b>{credits?euroBreve(recharged):"—"}</b></span>
                  <span>{tr("Spesa registrata")} <b>{credits?euroBreve(spent):"—"}</b></span>
                </div>
                <p className="mt-1 text-xs text-muted-foreground">{tr("Totali storici. Il saldo può comprendere anche crediti iniziali e rettifiche.")}</p>
              </div>
              {credits && haCampione && !blocked && <p className="text-xs text-muted-foreground mt-3">
                {tr("Stima in base ai consumi vocali")} · <span className="font-mono font-medium text-foreground">{tr("~{estConversations} conversazioni da 5 min", { estConversations: estConversations?.toLocaleString("it-IT") ?? "—" })}</span>
              </p>}
              {blocked && (
                <Card className="bg-destructive/10 border-destructive/30 mt-4">
                  <CardContent className="p-3 flex items-center gap-2">
                    <ShieldAlert className="h-4 w-4 text-destructive" />
                    <div>
                      <p className="text-sm font-semibold text-destructive">{tr("Chiamate bloccate")}</p>
                      <p className="text-xs text-destructive/80">{tr(balance<=0?"Saldo esaurito. Verifica la ricarica.":"Contatta l’assistenza per verificare il blocco.")}</p>
                    </div>
                  </CardContent>
                </Card>
              )}
            </div>
            <div>
              <p className="text-sm font-semibold text-foreground">{tr("Ricarica Automatica")}</p>
              {!credits ? <p>{tr("Non disponibile")}</p> : !isSuperAdmin ? <div className="mt-2 space-y-2 text-sm">
                <Badge variant="secondary">{tr(credits.auto_recharge_enabled?"Attiva":"Disattivata")}</Badge>
                {credits.auto_recharge_enabled && <p>{tr("Soglia")} {importoAI(credits.auto_recharge_threshold)} · {tr("Ricarica")} {importoAI(credits.auto_recharge_amount)}</p>}
                <p className="text-xs text-muted-foreground">{tr("Per modificare la ricarica automatica contatta l’assistenza. Puoi ricaricare il saldo con carta dal portafoglio.")}</p>
              </div> : <>
              <div className="flex items-center gap-2 mt-2">
                <Switch aria-label={tr("Ricarica automatica")} checked={autoRechargeEnabled} onCheckedChange={setAutoRechargeEnabled} />
                <span className="text-sm text-muted-foreground">{autoRechargeEnabled ? tr("Attiva") : tr("Disattivata")}</span>
              </div>
              {autoRechargeEnabled && (
                <div className="mt-3 space-y-3">
                  <div className="space-y-1">
                    <Label className="text-xs">{tr("Soglia (€)")}</Label>
                    <Input type="number" min={1} value={autoRechargeThreshold} onChange={(e) => setAutoRechargeThreshold(e.target.value)} className="w-24 font-mono" />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">{tr("Importo ricarica (€)")}</Label>
                    <Input type="number" min={5} step={5} value={autoRechargeAmount} onChange={(e) => setAutoRechargeAmount(e.target.value)} className="w-24 font-mono" />
                  </div>
                </div>
              )}
                  <Button className="mt-3" size="sm" onClick={handleSaveAutoRecharge} disabled={isSavingAutoRecharge}>
                    {isSavingAutoRecharge ? tr("Salvataggio...") : tr("Salva")}
                  </Button>
              </>}
            </div>
          </div>
        </CardContent>
      </Card>

      {/* MP05-FIX: AI spesa 30gg (solo cost_billed, no modello esposto) */}
      <div className="flex items-center flex-wrap gap-2">
        <h3 className="mr-auto font-semibold">{tr("Operazioni AI aziendali")}</h3>
        <select className="border rounded-md p-2 text-sm bg-background" aria-label={tr("Periodo dei consumi")} value={days} onChange={e=>periodo(Number(e.target.value))}>
          {[7,30,90].map(d=><option key={d} value={d}>{tr("Ultimi {n} giorni",{n:String(d)})}</option>)}
        </select>
        <Button size="sm" variant="outline" disabled={!aiSpend?.by_task.length} onClick={()=>aiSpend && scaricaDatiAI("operazioni-ai-"+days+"gg",[["Categoria","Operazioni","Spesa EUR"],...aiSpend.by_task.map(r=>[humanTaskLabel(r.task_kind),r.n_calls,r.total_spent_eur])])}>{tr("Esporta CSV")}</Button>
      </div>
      {attesaConsumi && <Skeleton className="h-24"/>}
      {erroreConsumi && <p role="alert">{tr("Consumi aziendali non disponibili.")} <Button size="sm" variant="outline" onClick={()=>void ricaricaConsumi()}>{tr("Riprova")}</Button></p>}
      {!erroreConsumi && aiSpend && <AndamentoAI key={days} dati={aiSpend} giorni={days} costi/>}

      {/* Manual Topup */}
      {!isSuperAdmin ? (
        null
      ) : (
      <div>
        <h3 className="text-lg font-bold text-foreground">{tr("Ricarica Manuale")}</h3>
        <div className="grid grid-cols-2 md:grid-cols-5 gap-4 mt-4">
          {TOPUP_OPTIONS.map((opt) => (
            <Card
              key={opt.amount}
              className={`cursor-pointer transition hover:shadow-md ${selectedAmount === opt.amount ? "border-2 border-orange-300 bg-orange-50 dark:border-orange-900 dark:bg-orange-950/40" : "border"}`}
              onClick={() => { setSelectedAmount(opt.amount); setCustomAmount(""); }}
            >
              <CardContent className="p-5 text-center relative">
                {opt.popular && <Badge className="absolute top-2 right-2 text-[10px]">{tr("Popolare")}</Badge>}
                <p className="text-3xl font-extrabold">{opt.label}</p>
                <p className="text-xs text-muted-foreground mt-1 font-mono">{tr("~{amount} conv.", { amount: String(estimateConversationsRemaining(opt.amount, avgCostPerMin, 5) ?? "") })}</p>
              </CardContent>
            </Card>
          ))}
          <Card
            className={`cursor-pointer transition hover:shadow-md ${selectedAmount === null && customAmount ? "border-2 border-orange-300 bg-orange-50 dark:border-orange-900 dark:bg-orange-950/40" : "border border-dashed"}`}
            onClick={() => setSelectedAmount(null)}
          >
            <CardContent className="p-5 text-center space-y-2">
              <p className="text-sm text-muted-foreground">{tr("Personalizzato")}</p>
              <Input type="number" min={5} max={500} placeholder="€" value={customAmount} onChange={(e) => { setCustomAmount(e.target.value); setSelectedAmount(null); }} className="text-center text-lg font-mono" />
            </CardContent>
          </Card>
        </div>
        <Button className="w-full mt-4" size="lg" disabled={topupAmount < 5} onClick={() => setShowConfirmDialog(true)}>
          <CreditCard className="h-4 w-4 mr-2" /> {tr("Ricarica")} {topupAmount >= 5 ? formatEur(topupAmount) : ""}
        </Button>
      </div>
      )}

      {attesaVoce && <Skeleton className="h-20"/>}
      {!erroreVoce && usageByAgent?.length===0 && <Card className="p-4 text-sm"><h3 className="font-semibold">{tr("Telefonate per agente · mese corrente")}</h3><p className="mt-1 text-muted-foreground">{tr("Nessun consumo vocale registrato questo mese. I costi per agente compariranno dopo il primo addebito.")}</p></Card>}
      {erroreVoce && <p role="alert">{tr("Consumi vocali non disponibili.")} <Button onClick={()=>void ricaricaVoce()}>{tr("Riprova")}</Button></p>}
      {/* Usage by Agent */}
      {usageByAgent && usageByAgent.length > 0 && (
        <Card>
          <CardHeader><CardTitle className="text-base flex items-center gap-2"><Clock className="h-4 w-4" /> {tr("Telefonate per agente · mese corrente")}</CardTitle>
            <p className="text-xs text-muted-foreground">{tr("La proiezione usa la media dei giorni trascorsi, incluso oggi. Le soglie avvisano su questo browser e non bloccano le chiamate.")}</p>
            <Button className="w-fit" variant="outline" size="sm" onClick={()=>{
              const a=document.createElement("a");
              a.href=URL.createObjectURL(new Blob(["\uFEFF",csvVoce(usageByAgent)],{type:"text/csv;charset=utf-8"}));
              a.download="costi-voce-"+periodoVoce(new Date()).oggi+".csv";
              a.click();
              setTimeout(()=>URL.revokeObjectURL(a.href),1000);
            }}>{tr("Esporta CSV per Excel")}</Button>
          </CardHeader>
          <CardContent>
            <div className="rounded-md border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{tr("Agente")}</TableHead>

                    <TableHead>{tr("Chiamate")}</TableHead>
                    <TableHead>{tr("Minuti")}</TableHead>
                    <TableHead>{tr("Costo medio")}</TableHead>
                    <TableHead>{tr("Oggi")}</TableHead>
                    <TableHead>{tr("Mese")}</TableHead>
                    <TableHead>{tr("Proiezione")}</TableHead>
                    <TableHead>{tr("Soglie in euro")}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {usageByAgent.map((u) => (
                    <TableRow key={u.agent_id}>
                      <TableCell className="font-medium">{u.name}</TableCell>

                      <TableCell>{u.calls}</TableCell>
                      <TableCell className="font-mono">{formatMinutes(u.minutes)}</TableCell>
                      <TableCell>{importoAI(u.cost/u.calls)}</TableCell>
                      <TableCell>{importoAI(u.oggi)}</TableCell>
                      <TableCell className="font-semibold">{importoAI(u.cost)}</TableCell>
                      <TableCell>{formatEur(previsioneVoce(u.cost,periodoVoce(new Date()).oggi))}</TableCell>
                      <TableCell>
                        {companyId && ["Giorno","Mese"].map(periodo=><SogliaVoce key={companyId+periodo+u.agent_id} id={companyId+":"+u.agent_id+":"+periodo} nome={u.name} periodo={periodo} spesa={periodo==="Mese"?u.cost:u.oggi}/>)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Credit Transactions */}
      {erroreStorico && <p role="alert">{tr("Movimenti non disponibili.")} <Button onClick={()=>void rileggi()}>{tr("Riprova")}</Button></p>}
      {attesaStorico && <Skeleton className="h-16"/>}
      {!erroreStorico && !attesaStorico && transactions.length===0 && <p className="rounded-lg border p-4 text-sm">{tr("Nessun movimento del credito disponibile.")}</p>}
      {transactions.length > 0 && (
        <Card>
          <CardHeader><CardTitle className="flex flex-wrap gap-2 items-center justify-between text-base">{tr("Movimenti del credito")}
            <Button size="sm" variant="outline" onClick={()=>scaricaDatiAI("movimenti-ai-pagina-"+(pagina+1),[["Data UTC","Tipo","Variazione EUR","Saldo dopo EUR","Descrizione"],...transactions.map(r=>[new Date(r.creato_il).toISOString(),r.tipo,movimentoAI(r.saldo_prima,r.saldo_dopo),r.saldo_dopo,r.descrizione])])}>{tr("Esporta pagina CSV")}</Button></CardTitle>
            <p className="text-xs text-muted-foreground">{tr("Solo movimenti della pagina, dal più recente. Il segno indica la variazione del saldo.")}</p>
            {estratto && <div className="flex flex-wrap gap-4 text-sm">
              <span>{tr("Saldo iniziale")} <b>{importoAI(estratto.inizio)}</b></span>
              <span>{tr("Entrate")} <b>{importoAI(estratto.entrate)}</b></span>
              <span>{tr("Uscite")} <b>{importoAI(estratto.uscite)}</b></span>
              <span>{tr("Saldo finale")} <b>{importoAI(estratto.fine)}</b></span>
            </div>}
            {!estratto?.continuo && <p className="text-xs text-orange-700">{tr("Saldi non consecutivi. Verifica l’ordine dei movimenti e le eventuali rettifiche.")}</p>}
            <div className="flex items-center gap-2"><Button variant="outline" size="sm" disabled={!pagina} onClick={()=>vai(pagina-1)}>{tr("Precedente")}</Button>{pagina+1}<Button variant="outline" size="sm" disabled={righe.length<=50} onClick={()=>vai(pagina+1)}>{tr("Successiva")}</Button></div>
          </CardHeader>
          <CardContent>
            <div className="rounded-md border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{tr("Data")}</TableHead>
                    <TableHead>{tr("Tipo")}</TableHead>
                    <TableHead>{tr("Variazione")}</TableHead>
                    <TableHead>{tr("Saldo dopo")}</TableHead>
                    <TableHead>{tr("Descrizione")}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {transactions.map((t) => (
                    <TableRow key={t.id}>
                      <TableCell className="font-mono text-xs">{format(new Date(t.creato_il), "dd/MM/yy HH:mm", { locale: dateFnsCampo() })}</TableCell>
                      <TableCell>
                        <Badge variant={t.tipo.startsWith("consumo") ? "destructive" : "default"} className="text-[10px]">
                          {t.tipo.startsWith("consumo") ? tr("Consumo") : t.tipo === "ricarica" ? tr("Ricarica") : t.tipo}
                        </Badge>
                      </TableCell>
                      <TableCell className="font-mono">
                        <span className={(movimentoAI(t.saldo_prima,t.saldo_dopo)??0) < 0 ? "text-destructive" : "text-primary"}>
                          {importoAI(movimentoAI(t.saldo_prima,t.saldo_dopo),true)}
                        </span>
                      </TableCell>
                      <TableCell className="font-mono text-muted-foreground">{importoAI(t.saldo_dopo)}</TableCell>
                      <TableCell className="text-xs text-muted-foreground max-w-[300px] whitespace-normal break-words">{t.descrizione || "—"}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Topup History from legacy table */}
      {erroreRicariche && <p role="alert">{tr("Storico ricariche non disponibile.")}</p>}
      {topups && topups.length > 0 && (
        <Card>
          <CardHeader><CardTitle className="text-base flex items-center gap-2"><Wallet className="h-4 w-4" /> {tr("Storico Ricariche")}</CardTitle></CardHeader>
          <CardContent>
            <div className="rounded-md border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{tr("Data")}</TableHead>
                    <TableHead>{tr("Tipo")}</TableHead>
                    <TableHead>{tr("Importo")}</TableHead>
                    <TableHead>{tr("N. Fattura")}</TableHead>
                    <TableHead>{tr("Stato")}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {topups.map((t) => (
                    <TableRow key={t.id}>
                      <TableCell className="font-mono text-xs">{format(new Date(t.created_at), "dd/MM/yy HH:mm", { locale: dateFnsCampo() })}</TableCell>
                      <TableCell><Badge variant="secondary" className="text-[10px]">{t.type === "manual" ? tr("Manuale") : t.type === "auto" ? tr("Automatica") : t.type}</Badge></TableCell>
                      <TableCell className="font-mono font-semibold">{formatEur(t.amount_eur)}</TableCell>
                      <TableCell className="font-mono text-xs">{t.invoice_number || "—"}</TableCell>
                      <TableCell><Badge variant={t.status === "completed" ? "default" : "secondary"} className="text-[10px]">{t.status}</Badge></TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Confirm Dialog */}
      <Dialog open={showConfirmDialog} onOpenChange={setShowConfirmDialog}>
        <DialogContent className="eic-tinta sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>{tr("Conferma Ricarica")}</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">{tr("Stai per ricaricare")} <span className="font-bold text-foreground">{formatEur(topupAmount)}</span>.</p>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowConfirmDialog(false)}>{tr("Annulla")}</Button>
            <Button onClick={handleTopup} disabled={isTopupLoading}>
              {isTopupLoading ? tr("Elaborazione...") : tr("Conferma")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function SogliaVoce({id,nome,periodo,spesa}:{id:string;nome:string;periodo:string;spesa:number}) {
  const tr=useT(),chiave="eic:credito-voce:"+id;
  const [valore,modifica]=useState(()=>{try{return localStorage.getItem(chiave)??""}catch{return ""}});
  const [errore,segnala]=useState(false);
  const quota=Number(valore)>0?spesa/Number(valore):0;
  return <div className="my-1 flex items-center gap-2 text-xs">
    <label className="flex items-center gap-1">{tr(periodo)}
      <input className="w-20 rounded border bg-background p-1" aria-label={nome+" · "+tr(periodo)} type="number" step="0.01" min="0.01" placeholder="—" value={valore} onChange={e=>{
        const v=e.target.value;
        modifica(v);
        try{
          if(!e.target.validity.valid) { segnala(true); return; }
          if(v) localStorage.setItem(chiave,v);
          else localStorage.removeItem(chiave);
          segnala(false);
        } catch {segnala(true)}
      }}/>
    </label>
    {errore && <span>{tr("Non salvata")}</span>}
    {quota>=0.8 && <span role="status" className={quota>=1?"text-destructive":"text-orange-700"}>{Math.floor(quota*100)}% · {tr(quota>=1?"Soglia raggiunta":"Attenzione")}</span>}
  </div>;
}
