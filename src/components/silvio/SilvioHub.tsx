import { Link } from "react-router-dom";
import { SilvioAssistanceActivities } from "./SilvioAssistanceActivities";
/**
 * SilvioHub — vista unica dell'agente operativo Silvio (per-azienda).
 * Sotto-sezioni: Azioni (cosa può fare) · Da approvare (coda conferme, MP-06) ·
 * In corso (task, MP-04) · Storico (audit, MP-06) · Procedure (playbook, MP-05).
 * Integra nel flusso ciò che Silvio fa; non blocca nulla (viste + approva/rifiuta).
 */
import { useState } from "react";
import { useMemo } from "react";
import { Bot, ShieldCheck, ListChecks, History, BookOpen, MailWarning, CheckCircle2, XCircle, Clock, Play, Send, Loader2, Undo2, MessageCircle } from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SilvioAzioniSettings } from "./SilvioAzioniSettings";
import { SilvioCanaliSettings } from "./SilvioCanaliSettings";
import {
  useSilvioCodaConferme, useRisolviConferma, useSilvioAudit, useSilvioTaskAttivi, useSilvioPlaybook, useAvviaPlaybook,
  useChiediSilvio, useSilvioUndo,
} from "@/lib/silvio/hooks";
import { etichettaEsito, etichettaOrigine, anteprimaParametri, annullabileInverso } from "@/lib/silvio/fiducia";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";

/** «fatture.invia_sollecito» → «Fatture: invia sollecito»: la chiave tecnica non dice niente a chi legge. */
function nomeAzione(chiave: string): string {
  const testo = chiave.replace(/\./g, ": ").replace(/_/g, " ").trim();
  return testo.charAt(0).toUpperCase() + testo.slice(1);
}

function Vuoto({ icon: Icon, testo }: { icon: typeof Clock; testo: string }) {
  return (
    <div className="rounded-md border border-dashed bg-slate-50/50 p-5 text-center">
      <Icon className="mx-auto mb-1 h-5 w-5 text-slate-400" />
      <p className="text-xs text-muted-foreground">{testo}</p>
    </div>
  );
}

function DaApprovare() {
  const t = useT();
  const { data, isLoading } = useSilvioCodaConferme();
  const risolvi = useRisolviConferma();
  if (isLoading) return <p className="text-xs text-muted-foreground">{t("Caricamento…")}</p>;
  if ((data?.length ?? 0) === 0) return <Vuoto icon={CheckCircle2} testo={t("Nessuna azione in attesa. Quando Silvio prepara qualcosa di sensibile, lo trovi qui da approvare.")} />;
  return (
    <div className="space-y-2">
      {(data!.length > 1) && (
        <div className="flex justify-end">
          <Button size="sm" variant="outline" className="h-8 gap-1.5" disabled={risolvi.isPending}
            onClick={() => { for (const v of data!) risolvi.mutate({ id: v.id, azione: "approvata" }); }}>
            <CheckCircle2 className="h-3.5 w-3.5" /> {t("Approva tutte ({n})", { n: data!.length })}
          </Button>
        </div>
      )}
      {data!.map((v) => (
        <div key={v.id} className="rounded-md border border-slate-200 bg-white p-3">
          <p className="text-sm font-medium text-slate-800">{nomeAzione(v.azione_chiave)}</p>
          <p className="mt-0.5 text-[11px] text-muted-foreground">{v.anteprima || anteprimaParametri(v.parametri)}</p>
          <div className="mt-2 flex gap-2">
            <Button size="sm" className="h-8 gap-1.5" disabled={risolvi.isPending}
              onClick={() => risolvi.mutate({ id: v.id, azione: "approvata" })}>
              <CheckCircle2 className="h-3.5 w-3.5" /> {t("Approva")}
            </Button>
            <Button size="sm" variant="outline" className="h-8 gap-1.5" disabled={risolvi.isPending}
              onClick={() => risolvi.mutate({ id: v.id, azione: "rifiutata" })}>
              <XCircle className="h-3.5 w-3.5" /> {t("Rifiuta")}
            </Button>
          </div>
        </div>
      ))}
    </div>
  );
}

function InCorso() {
  const tr = useT();
  const { data, isLoading } = useSilvioTaskAttivi();
  if (isLoading) return <p className="text-xs text-muted-foreground">{tr("Caricamento…")}</p>;
  if ((data?.length ?? 0) === 0) return <Vuoto icon={ListChecks} testo={tr("Nessun compito in corso. Qui vedrai cosa Silvio sta gestendo per te, passo per passo.")} />;
  return (
    <div className="space-y-1.5">
      {data!.map((t) => (
        <div key={t.id} className="flex items-center gap-2 rounded-md border bg-white px-3 py-2">
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm text-slate-800">{t.titolo || tr("(compito)")}</p>
            {t.contesto.source==="fish_assistance" && <Link className="text-xs text-emerald-800 underline" to="/azienda/silvio-ai/attivita">{tr("Apri il percorso di assistenza")}</Link>}
            <p className="text-[11px] text-muted-foreground">{tr("{origine} · passo {n}", { origine: etichettaOrigine(t.origine), n: t.passo_corrente + 1 })}</p>
          </div>
          <Badge variant="outline" className="shrink-0 text-[10px]">{t.stato}</Badge>
        </div>
      ))}
    </div>
  );
}

function Storico() {
  const t = useT();
  const { data, isLoading } = useSilvioAudit(50);
  const undo = useSilvioUndo();
  // voci già annullate: hanno una voce 'annullata' che le referenzia (ref_audit_id)
  const giaAnnullate = useMemo(() => {
    const s = new Set<string>();
    for (const a of data ?? []) if (a.esito === "annullata" && a.ref_audit_id) s.add(a.ref_audit_id);
    return s;
  }, [data]);
  if (isLoading) return <p className="text-xs text-muted-foreground">{t("Caricamento…")}</p>;
  if ((data?.length ?? 0) === 0) return <Vuoto icon={History} testo={t("Ancora nessuna azione registrata. Ogni cosa che Silvio fa finirà qui, con il perché.")} />;
  return (
    <div className="space-y-1">
      {data!.map((a) => {
        const annullabile = annullabileInverso(a.oggetto_tipo, a.oggetto_id, a.reversibile, a.esito, giaAnnullate.has(a.id));
        return (
          <div key={a.id} className="flex items-center gap-2 rounded-md border bg-white px-3 py-1.5">
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm text-slate-800">{nomeAzione(a.azione_chiave)}</p>
              <p className="text-[11px] text-muted-foreground">
                {etichettaOrigine(a.origine)}{a.motivo ? ` · ${a.motivo}` : ""} · {new Intl.DateTimeFormat(intlCampo(), { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(a.created_at))}
              </p>
            </div>
            {annullabile && (
              <Button size="sm" variant="ghost" className="h-7 shrink-0 gap-1 px-2 text-[11px] text-slate-600" disabled={undo.isPending}
                onClick={() => undo.mutate(a.id)}>
                <Undo2 className="h-3.5 w-3.5" /> {t("Annulla")}
              </Button>
            )}
            <Badge variant="outline" className={`shrink-0 text-[10px] ${a.esito === "eseguita" ? "border-emerald-200 bg-emerald-50 text-emerald-700" : a.esito === "annullata" ? "border-slate-200 bg-slate-50 text-slate-500" : "border-rose-200 bg-rose-50 text-rose-700"}`}>
              {etichettaEsito(a.esito)}
            </Badge>
          </div>
        );
      })}
    </div>
  );
}

function Procedure() {
  const t = useT();
  const { data, isLoading } = useSilvioPlaybook();
  const avvia = useAvviaPlaybook();
  if (isLoading) return <p className="text-xs text-muted-foreground">{t("Caricamento…")}</p>;
  if ((data?.length ?? 0) === 0) return <Vuoto icon={BookOpen} testo={t("Nessuna procedura.")} />;
  return (
    <div className="space-y-2">
      <p className="text-xs text-muted-foreground">{t("Le \"ricette\" che Silvio segue quando scatta un evento (es. arriva una fattura). Passi deterministici, conferme dove serve. \"Avvia\" la esegue ora: i passi sicuri partono, quelli sensibili vanno in")} <b>{t("Da approvare")}</b>.</p>
      {data!.map((p) => (
        <div key={p.id} className="flex items-center gap-2 rounded-md border bg-white px-3 py-2">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <span className="text-sm font-medium text-slate-800">{p.nome}</span>
              {p.company_id === null && <Badge variant="outline" className="text-[10px]">{t("predefinita")}</Badge>}
              {!p.attivo && <Badge variant="outline" className="text-[10px] text-slate-400">{t("disattivata")}</Badge>}
            </div>
            <p className="mt-0.5 text-[11px] text-muted-foreground">{t("quando: {innesco} · {n} passi", { innesco: String(p.innesco ?? ""), n: p.passi.filter((s) => s.azione_chiave).length })}</p>
          </div>
          {p.attivo && (
            <Button size="sm" variant="outline" className="h-8 shrink-0 gap-1.5" disabled={avvia.isPending}
              onClick={() => avvia.mutate({ playbook_chiave: p.chiave })}>
              <Play className="h-3.5 w-3.5" /> {t("Avvia")}
            </Button>
          )}
        </div>
      ))}
    </div>
  );
}

export function SilvioHub({ defaultTab="approvare" }: {defaultTab?:string}={}) {
  const t = useT();
  const [richiesta, setRichiesta] = useState("");
  const chiedi = useChiediSilvio();
  const invia = () => {
    const r = richiesta.trim();
    if (!r) return;
    chiedi.mutate({ richiesta: r }, { onSuccess: () => setRichiesta("") });
  };
  return (
    <div className="space-y-3">
      <div className="flex items-start gap-2 rounded-lg border border-blue-100 bg-blue-50/50 p-3 dark:border-blue-900 dark:bg-blue-950/30">
        <Bot className="mt-0.5 h-5 w-5 shrink-0 text-blue-600 dark:text-blue-400" />
        <p className="text-xs text-blue-900 dark:text-blue-100">
          {t("Silvio è il tuo assistente operativo: prepara bozze, propone azioni e segue le procedure —")}
          <b> {t("da solo sul sicuro, con la tua conferma sul sensibile")}</b>{t(". Qui governi cosa fa e vedi tutto ciò che ha fatto.")}
        </p>
      </div>

      {/* MP-02: chiedi a Silvio in linguaggio naturale */}
      <div className="flex items-center gap-2">
        <Input
          value={richiesta}
          onChange={(e) => setRichiesta(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") invia(); }}
          placeholder={t("Chiedi a Silvio… (es. apri un'opportunità da questa richiesta)")}
          className="h-9 flex-1 text-sm"
          disabled={chiedi.isPending}
        />
        <Button size="sm" className="h-9 gap-1.5" disabled={chiedi.isPending || !richiesta.trim()} onClick={invia}>
          {chiedi.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
          {t("Chiedi")}
        </Button>
      </div>
      <Tabs defaultValue={defaultTab} className="w-full">
        <TabsList className="grid h-auto w-full grid-cols-2 gap-1 sm:grid-cols-4 xl:grid-cols-7">
          <TabsTrigger value="assistenza" className="gap-1 text-xs"><Bot className="h-3.5 w-3.5" /> {t("Assistenza")}</TabsTrigger>
          <TabsTrigger value="approvare" className="gap-1 text-xs"><MailWarning className="h-3.5 w-3.5" /> {t("Da approvare")}</TabsTrigger>
          <TabsTrigger value="corso" className="gap-1 text-xs"><ListChecks className="h-3.5 w-3.5" /> {t("In corso")}</TabsTrigger>
          <TabsTrigger value="storico" className="gap-1 text-xs"><History className="h-3.5 w-3.5" /> {t("Storico")}</TabsTrigger>
          <TabsTrigger value="procedure" className="gap-1 text-xs"><BookOpen className="h-3.5 w-3.5" /> {t("Procedure")}</TabsTrigger>
          <TabsTrigger value="azioni" className="gap-1 text-xs"><ShieldCheck className="h-3.5 w-3.5" /> {t("Permessi")}</TabsTrigger>
          <TabsTrigger value="canali" className="gap-1 text-xs"><MessageCircle className="h-3.5 w-3.5" /> {t("Canali")}</TabsTrigger>
        </TabsList>
        <TabsContent value="assistenza" className="mt-4"><SilvioAssistanceActivities /></TabsContent>
        <TabsContent value="approvare" className="mt-3"><DaApprovare /></TabsContent>
        <TabsContent value="corso" className="mt-3"><InCorso /></TabsContent>
        <TabsContent value="storico" className="mt-3"><Storico /></TabsContent>
        <TabsContent value="procedure" className="mt-3"><Procedure /></TabsContent>
        <TabsContent value="azioni" className="mt-3"><SilvioAzioniSettings /></TabsContent>
        <TabsContent value="canali" className="mt-3"><SilvioCanaliSettings /></TabsContent>
      </Tabs>
    </div>
  );
}
