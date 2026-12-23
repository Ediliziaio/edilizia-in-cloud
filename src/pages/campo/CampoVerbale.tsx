import { UniformSelect } from "@/components/ui/uniform-select";
/**
 * Il verbale di collaudo dal telefono del capocantiere: compila dal modello dell'azienda, mostra il PDF al cliente e lo
 * fa firmare sullo schermo. Se il cliente non c'è, resta la bozza e la chiude l'ufficio.
 * Lo vede solo il capocantiere interno della commessa, se il modello lo permette (verbale_capo_autorizzato).
 */
import { useEffect, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, FileText, Loader2, Plus } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { useModelliCapo, type ModelloCapo } from "@/components/campo/BottoneCollaudo";
import { soloModelloScelto, useModuloVerbale } from "@/hooks/useModuliCantiere";
import { CampiModulo } from "@/components/campo/CampiModulo";
import { FirmaVerbaleDialog, type FirmaVerbale } from "@/components/orders/FirmaVerbaleDialog";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { useTestiDaSchemi } from "@/lib/campo/lingua/TestiModulo";
import { useNetworkStatus } from "@/hooks/campo/useNetworkStatus";
import { apriDocumentoDaRichiesta } from "@/lib/campo/apriDocumento";
import { DocumentFileLink } from "@/components/shared/DocumentFileLink";
import {
  cancellaVerbaleSulTelefono, erroreDiRete, leggiVerbaleSulTelefono, scriviVerbaleSulTelefono, type VerbaleSulTelefono,
} from "@/lib/campo/verbaleSulTelefono";
import {
  acceptanceDaModello, outcomes, results, validateAcceptance, type AcceptanceContent, type CheckResult,
} from "../../../supabase/functions/collaudo-commessa/model";
import { componiValori, leggiSchema, leggiValori, valoriInBozza } from "../../../supabase/functions/_shared/moduliCantiere";

interface Verbale {
  id: string; status: "draft" | "finalized"; version: number; pdf_path?: string | null; document_hash?: string | null;
  content: AcceptanceContent; created_at?: string; firma_cliente_nome?: string | null; modificabile?: boolean;
}
const ETICHETTE: Array<[CheckResult, string]> = [["ok", results.ok], ["reserve", results.reserve], ["na", results.na], ["pending", results.pending]];

async function chiama<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke("collaudo-commessa", { body });
  if (error) {
    let messaggio = error.message;
    try { messaggio = (await error.context?.json())?.error ?? messaggio; } catch { /* resta il messaggio dell'invocazione */ }
    throw new Error(messaggio);
  }
  if (data?.error) throw new Error(data.error);
  return data as T;
}

export default function CampoVerbale() {
  const { orderId } = useParams<{ orderId: string }>();
  const navigate = useNavigate();
  const t = useT();
  const qc = useQueryClient();
  const { profile, user } = useAuth();
  const online = useNetworkStatus();
  // La bozza compilata e non ancora salvata sul server (rete assente): sopravvive anche alla chiusura dell'app.
  const [sulTelefono, setSulTelefono] = useState<VerbaleSulTelefono | null>(() => leggiVerbaleSulTelefono(user?.id, orderId));
  const [attesaRete, setAttesaRete] = useState(false);
  // L'utente arriva dopo il primo disegno: si rilegge quando c'è.
  // eslint-disable-next-line react-hooks/set-state-in-effect -- rilettura dalla memoria del telefono quando arriva l'utente
  useEffect(() => { setSulTelefono(leggiVerbaleSulTelefono(user?.id, orderId)); }, [user?.id, orderId]);
  const modelliQuery = useModelliCapo(orderId);
  // Il modello che l'azienda ha scelto per questa commessa (predefinito o assegnazione): se c'è, ed è fra quelli che il
  // capo può usare, in cantiere si compila solo quello. Senza scelta restano tutti, come prima del 08/12/2026.
  const { data: moduloScelto } = useModuloVerbale(orderId);
  const modelliCapo = modelliQuery.data ?? [];
  const modelli = useMemo(() => soloModelloScelto(modelliCapo, moduloScelto), [modelliCapo, moduloScelto]);
  /**
   * Titolo e voci del verbale nella lingua del capocantiere. Il documento resta scritto in italiano: è quello che
   * il cliente firma e che va nel PDF; qui si traduce solo ciò che si legge sullo schermo.
   * Si traducono i modelli che restano dopo la scelta per commessa: sono gli unici compilabili.
   */
  const testoModulo = useTestiDaSchemi(useMemo(() => modelli.map(m => leggiSchema(m.schema)), [modelli]));
  const elenco = useQuery<Verbale[]>({
    queryKey: ["verbali-capo", orderId],
    enabled: !!orderId,
    // Ogni anteprima cambia la versione: una bozza riaperta deve avere sempre quella giusta.
    staleTime: 0,
    queryFn: async () => (await chiama<{ reports: Verbale[] }>({ action: "list", order_id: orderId })).reports ?? [],
  });
  const [report, setReport] = useState<Verbale | null>(null);
  const [content, setContent] = useState<AcceptanceContent | null>(null);
  const [valoriCampi, setValoriCampi] = useState<Record<string, unknown>>({});
  const [modificato, setModificato] = useState(false);
  const [anteprima, setAnteprima] = useState<string | null>(null);
  const [visto, setVisto] = useState(false);
  const [firma, setFirma] = useState(false);
  const [occupato, setOccupato] = useState(false);
  const [errori, setErrori] = useState<string[]>([]);
  const [firmato, setFirmato] = useState<string | null>(null);

  const oggi = new Date().toLocaleDateString("en-CA");
  const verificatore = [profile?.first_name, profile?.last_name].filter(Boolean).join(" ");
  const nuovo = (m: ModelloCapo) => {
    setReport(null); setFirmato(null); setErrori([]); setAnteprima(null); setVisto(false);
    setContent({ ...acceptanceDaModello(oggi, leggiSchema(m.schema), m.id), inspector: verificatore });
    setValoriCampi({});
    setModificato(true);
  };
  const riprendi = (r: Verbale) => {
    setReport(r); setFirmato(null); setErrori([]); setAnteprima(null); setVisto(false);
    setContent(r.content);
    setValoriCampi(valoriInBozza(leggiValori(r.content.valori)));
    setModificato(false);
  };
  const cambia = (parte: Partial<AcceptanceContent>) => {
    setContent(c => c && { ...c, ...parte });
    setModificato(true); setAnteprima(null); setVisto(false); setErrori([]);
  };
  const conErrore = async (fn: () => Promise<void>) => {
    if (occupato) return;
    setOccupato(true);
    try { await fn(); } catch (e) {
      if (erroreDiRete(e)) {
        // Senza rete non si perde niente: la bozza è già sul telefono e parte da sola al ritorno del segnale.
        if (modificato) setAttesaRete(true);
        toast.error(t("Senza rete. Il verbale resta sul telefono e si salva da solo appena torna il segnale. Per il PDF e la firma serve la rete."));
        return;
      }
      toast.error(e instanceof Error ? e.message : t("Operazione non riuscita. Riprova."));
      // Un altro può aver cambiato il verbale: riaprendolo si deve avere la versione nuova.
      void qc.invalidateQueries({ queryKey: ["verbali-capo", orderId] });
    } finally { setOccupato(false); }
  };
  const salvaBozza = async (): Promise<Verbale> => {
    const { report: r } = await chiama<{ report: Verbale }>({ action: "save", order_id: orderId, id: report?.id, version: report?.version, content });
    setReport(r); setModificato(false); setAttesaRete(false);
    cancellaVerbaleSulTelefono(user?.id, orderId); setSulTelefono(null);
    void qc.invalidateQueries({ queryKey: ["verbali-capo", orderId] });
    return r;
  };
  const mostraPdf = () => {
    if (!content) return;
    const problemi = validateAcceptance(content, true);
    if (problemi.length) { setErrori(problemi); return; }
    if (!online) { toast.error(t("Per mostrare il PDF al cliente serve la rete. Il verbale intanto resta sul telefono.")); return; }
    void conErrore(() => apriDocumentoDaRichiesta(async () => {
      const r = modificato || !report ? await salvaBozza() : report;
      const { report: aggiornato, url } = await chiama<{ report: Verbale; url: string }>({ action: "preview", order_id: orderId, id: r.id, version: r.version });
      setReport(aggiornato);
      setAnteprima(url);
      void qc.invalidateQueries({ queryKey: ["verbali-capo", orderId] });
      return url;
    }, "Verbale.pdf"));
  };
  const fattaFirma = (f: FirmaVerbale) => conErrore(async () => {
    if (!report) return;
    const { report: r, avvisato } = await chiama<{ report: Verbale; avvisato?: boolean }>({
      action: "sign", order_id: orderId, id: report.id, version: report.version, document_hash: report.document_hash, reviewed: visto, firma: f,
    });
    setReport(r); setFirma(false); setFirmato(r.firma_cliente_nome ?? f.nome);
    cancellaVerbaleSulTelefono(user?.id, orderId); setSulTelefono(null);
    toast.success(avvisato ? t("Verbale firmato. L’ufficio è stato avvisato.") : t("Verbale firmato. Avvisa tu l’ufficio: l’avviso non è partito."));
    void qc.invalidateQueries({ queryKey: ["verbali-capo", orderId] });
  });
  const apriChiuso = (r: Verbale): void => void conErrore(() => apriDocumentoDaRichiesta(async () => {
    const { url } = await chiama<{ url: string }>({ action: "open", order_id: orderId, id: r.id });
    return url;
  }, "Verbale.pdf"));
  // Ogni modifica finisce anche sul telefono: se la rete cade o l'app si chiude, il lavoro non si perde.
  useEffect(() => {
    if (!content || !modificato || firmato) return;
    const v = { content, valori: valoriCampi, reportId: report?.id ?? null, version: report?.version ?? null };
    scriviVerbaleSulTelefono(user?.id, orderId, v);
  }, [content, valoriCampi, modificato, firmato, report?.id, report?.version, user?.id, orderId]);
  // Torna il segnale: la bozza rimasta in attesa si salva da sola.
  useEffect(() => {
    if (!online || !attesaRete || !content || !modificato || occupato) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- il salvataggio parte al ritorno della rete, dentro una chiamata asincrona
    void conErrore(async () => { await salvaBozza(); toast.success(t("Tornata la rete: bozza del verbale salvata.")); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [online, attesaRete]);
  const riprendiDalTelefono = (v: VerbaleSulTelefono) => {
    const sulServer = (elenco.data ?? []).find(r => r.id === v.reportId);
    setReport(sulServer ? { ...sulServer, version: v.version ?? sulServer.version } : null);
    setFirmato(null); setErrori([]); setAnteprima(null); setVisto(false);
    setContent(v.content); setValoriCampi(v.valori); setModificato(true); setAttesaRete(true);
  };
  const conferma = useConfirm();
  const indietro = async () => {
    if (content && !firmato) {
      if (modificato && !(await conferma({ title: t("Uscire senza salvare?"), description: t("Le modifiche al verbale non salvate si perdono."), confirmLabel: t("Esci senza salvare"), cancelLabel: t("Resta"), variant: "destructive" }))) return;
      if (modificato) { cancellaVerbaleSulTelefono(user?.id, orderId); setSulTelefono(null); setAttesaRete(false); }
      setContent(null); setReport(null);
    } else if (content) { setContent(null); setReport(null); setFirmato(null); } else navigate(`/campo/lavoro/${orderId}`);
  };

  return (
    <div className="mx-auto w-full max-w-2xl space-y-3 md:p-3 md:pb-24">
      <div className="flex items-center gap-2">
        <Button type="button" variant="ghost" size="icon" className="h-10 w-10" aria-label={t("Indietro")} onClick={() => void indietro()}><ArrowLeft className="h-5 w-5" /></Button>
        <h1 className="min-w-0 truncate text-[17px] font-black md:text-lg">{content ? testoModulo(content.title) : t("Collaudo")}</h1>
        {occupato && <Loader2 className="ml-auto h-4 w-4 animate-spin" aria-label={t("Operazione in corso")} />}
      </div>

      {firmato && (
        <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm font-semibold text-emerald-900">{t("Firmato da {nome}", { nome: firmato })}</p>
      )}

      {!content && sulTelefono && (
        <div role="status" className="space-y-2 rounded-2xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
          <p className="font-semibold">{t("Hai un verbale non ancora salvato")}</p>
          <p>{t("«{titolo}», compilato senza rete. Riprendilo: si salva appena c'è segnale.", { titolo: sulTelefono.content.title ? testoModulo(sulTelefono.content.title) : t("Verbale") })}</p>
          <div className="flex gap-2">
            <Button type="button" className="h-10" onClick={() => riprendiDalTelefono(sulTelefono)}>{t("Riprendi")}</Button>
            <Button type="button" variant="ghost" className="h-10" onClick={() => void (async () => {
              if (!(await conferma({ title: t("Buttare il verbale non salvato?"), description: t("Quello che hai scritto si perde."), confirmLabel: t("Butta"), cancelLabel: t("Tieni"), variant: "destructive" }))) return;
              cancellaVerbaleSulTelefono(user?.id, orderId); setSulTelefono(null);
            })()}>{t("Butta")}</Button>
          </div>
        </div>
      )}

      {!content && (
        <div className="space-y-2">
          {modelli.map(m => (
            <Button key={m.id} type="button" variant="outline" className="h-11 w-full justify-start" aria-label={t("Nuovo: {nome}", { nome: m.nome })} onClick={() => nuovo(m)}>
              <Plus className="mr-2 h-4 w-4" />{m.nome}
            </Button>
          ))}
          {(elenco.data ?? []).map(r => (
            <button key={r.id} type="button" disabled={r.status !== "finalized" && r.modificabile === false} onClick={() => r.status === "finalized" ? apriChiuso(r) : riprendi(r)}
              className="flex min-h-11 w-full items-center justify-between gap-2 rounded-xl border bg-background px-3 py-2 text-left text-sm disabled:opacity-60">
              <span className="min-w-0 truncate font-medium">{r.content?.title ? testoModulo(r.content.title) : t("Verbale")}</span>
              <span className="shrink-0 text-xs text-muted-foreground">
                {r.status !== "finalized" ? (r.modificabile === false ? t("La chiude l'ufficio") : t("Bozza")) : r.firma_cliente_nome ? t("Firmato da {nome}", { nome: r.firma_cliente_nome }) : t("Non firmato")}
              </span>
            </button>
          ))}
          {/* Collaudo 23/11: senza modelli né verbali la pagina restava bianca sotto il titolo, anche
              durante il caricamento o con un errore. Ora dice sempre cosa succede. */}
          {(elenco.isLoading || modelliQuery.isLoading) && <p role="status" className="py-6 text-center text-sm text-muted-foreground">{t("Carico i collaudi…")}</p>}
          {(elenco.isError || modelliQuery.isError) && (
            <div role="alert" className="rounded-xl border border-destructive/30 p-3 text-sm">
              {/* 403 del server = non è il capocantiere di questa commessa: non è un problema di rete. */}
              <p>{/non autorizzat|non disponibile/i.test(elenco.error instanceof Error ? elenco.error.message : "")
                ? t("Il collaudo di questo cantiere lo fa il capocantiere. Se tocca a te, chiedi all’ufficio di assegnartelo.")
                : t("Non riesco a leggere i collaudi di questo cantiere. Controlla la rete.")}</p>
              <button type="button" className="min-h-11 font-semibold text-primary underline"
                onClick={() => { void elenco.refetch(); void modelliQuery.refetch(); }}>{t("Riprova")}</button>
            </div>
          )}
          {!elenco.isLoading && !modelliQuery.isLoading && !elenco.isError && !modelliQuery.isError && modelli.length === 0 && (elenco.data ?? []).length === 0 && (
            <div role="status" className="rounded-xl border bg-background p-4 text-sm">
              <p className="font-semibold">{t("Nessun collaudo da fare qui")}</p>
              <p className="mt-1 text-muted-foreground">{t("Per questo cantiere non c’è ancora un modulo di collaudo pronto: lo prepara l’ufficio, poi lo compila il capocantiere col cliente.")}</p>
            </div>
          )}
        </div>
      )}

      {content && !firmato && (!online || attesaRete) && (
        <p role="status" className="rounded-xl border border-amber-300 bg-amber-50 p-2.5 text-xs font-medium text-amber-950">
          {online ? t("Salvo la bozza…") : t("Senza rete: quello che scrivi resta sul telefono. Per il PDF e la firma serve il segnale.")}
        </p>
      )}

      {content && !firmato && (
        <fieldset disabled={occupato} className="m-0 min-w-0 space-y-3 border-0 p-0">
          <div className="grid gap-2 rounded-2xl border bg-background p-3">
            <div className="grid gap-1"><Label htmlFor="v-scope">{t("Lavori verificati")}</Label>
              <Textarea id="v-scope" rows={2} value={content.scope} onChange={e => cambia({ scope: e.target.value })} /></div>
            <div className="grid grid-cols-2 gap-2">
              <div className="grid gap-1"><Label htmlFor="v-cliente">{t("Cliente")}</Label>
                <Input id="v-cliente" value={content.customer} maxLength={200} onChange={e => cambia({ customer: e.target.value })} /></div>
              <div className="grid gap-1"><Label htmlFor="v-verificatore">{t("Verificatore")}</Label>
                <Input id="v-verificatore" value={content.inspector} maxLength={200} onChange={e => cambia({ inspector: e.target.value })} /></div>
            </div>
          </div>

          <div className="divide-y rounded-2xl border bg-background">
            {content.checks.map((v, i) => (
              <div key={i} className="space-y-1.5 p-3">
                <p className="text-sm font-semibold">{testoModulo(v.label)}</p>
                <div className="grid grid-cols-2 gap-1.5">
                  {ETICHETTE.map(([valore, etichetta]) => (
                    <button key={valore} type="button" aria-pressed={v.result === valore} aria-label={t("{esito}: {voce}", { esito: t(etichetta), voce: testoModulo(v.label) })}
                      onClick={() => cambia({ checks: content.checks.map((x, k) => k === i ? { ...x, result: valore } : x) })}
                      className={cn("min-h-10 rounded-lg border px-2 text-xs font-medium", v.result === valore ? "border-primary bg-primary/10 text-primary" : "text-muted-foreground")}>
                      {t(etichetta)}
                    </button>
                  ))}
                </div>
                {(v.result === "reserve" || v.result === "na") && (
                  <Input aria-label={t("Motivo: {voce}", { voce: testoModulo(v.label) })} placeholder={t("Motivo")} value={v.note} maxLength={2000}
                    onChange={e => cambia({ checks: content.checks.map((x, k) => k === i ? { ...x, note: e.target.value } : x) })} />
                )}
              </div>
            ))}
          </div>

          {(content.campi?.length ?? 0) > 0 && (
            <div className="rounded-2xl border bg-background p-3">
              <CampiModulo campi={content.campi ?? []} valori={valoriCampi} mostraErrori={errori.length > 0}
                onChange={(k, v) => {
                  const prossimi = { ...valoriCampi, [k]: v };
                  setValoriCampi(prossimi);
                  cambia({ valori: componiValori(content.campi ?? [], prossimi) });
                }} />
            </div>
          )}

          <div className="grid gap-2 rounded-2xl border bg-background p-3">
            <div className="grid gap-1"><Label htmlFor="v-esito">{t("Esito")}</Label>
              <UniformSelect id="v-esito" className="h-10 w-full rounded-md border bg-background px-3 text-sm" value={content.outcome}
                onChange={e => cambia({ outcome: e.target.value as AcceptanceContent["outcome"] })}>
                {Object.entries(outcomes).map(([k, l]) => <option key={k} value={k}>{t(l)}</option>)}
              </UniformSelect></div>
            <div className="grid gap-1"><Label htmlFor="v-riserve">{t("Riserve")}</Label>
              <Textarea id="v-riserve" rows={2} value={content.reservations} onChange={e => cambia({ reservations: e.target.value })} /></div>
            {(content.outcome === "reserves" || content.outcome === "negative" || content.actions.length > 0) && (
              <div className="space-y-2">
                {content.actions.map((a, i) => (
                  <div key={i} className="grid gap-1.5 rounded-lg border p-2">
                    <Input aria-label={t("Intervento {n}", { n: i + 1 })} placeholder={t("Cosa fare")} value={a.work} maxLength={2000}
                      onChange={e => cambia({ actions: content.actions.map((x, k) => k === i ? { ...x, work: e.target.value } : x) })} />
                    <div className="grid grid-cols-2 gap-1.5">
                      <Input aria-label={t("Responsabile {n}", { n: i + 1 })} placeholder={t("Chi")} value={a.owner} maxLength={200}
                        onChange={e => cambia({ actions: content.actions.map((x, k) => k === i ? { ...x, owner: e.target.value } : x) })} />
                      <Input aria-label={t("Entro {n}", { n: i + 1 })} type="date" value={a.due}
                        onChange={e => cambia({ actions: content.actions.map((x, k) => k === i ? { ...x, due: e.target.value } : x) })} />
                    </div>
                    <Button type="button" variant="ghost" size="sm" className="h-8 justify-self-end text-rose-600"
                      onClick={() => cambia({ actions: content.actions.filter((_, k) => k !== i) })}>{t("Togli")}</Button>
                  </div>
                ))}
                <Button type="button" variant="outline" size="sm" onClick={() => cambia({ actions: [...content.actions, { work: "", owner: "", due: "" }] })}>
                  <Plus className="mr-1.5 h-4 w-4" />{t("Aggiungi un intervento")}
                </Button>
              </div>
            )}
            <div className="grid gap-1"><Label htmlFor="v-documenti">{t("Documenti consegnati")}</Label>
              <Input id="v-documenti" value={content.documents} onChange={e => cambia({ documents: e.target.value })} /></div>
          </div>

          {errori.length > 0 && <ul role="alert" className="list-disc rounded-xl border border-destructive/30 p-3 pl-6 text-sm">{errori.map(e => <li key={e}>{e}</li>)}</ul>}

          {anteprima && (
            <div className="space-y-2 rounded-2xl border bg-background p-3">
              <DocumentFileLink href={anteprima} target="_blank" rel="noreferrer" className="flex min-h-11 items-center gap-1.5 text-sm font-semibold text-primary"><FileText className="h-4 w-4" />{t("Apri il PDF")}</DocumentFileLink>
              <label className="flex min-h-10 items-center gap-2 text-sm">
                <input type="checkbox" checked={visto} onChange={e => setVisto(e.target.checked)} />{t("Il cliente ha visto il documento")}
              </label>
            </div>
          )}

          <div className="grid grid-cols-2 gap-2">
            <Button type="button" variant="outline" className="h-11" disabled={!modificato} onClick={() => void conErrore(async () => { await salvaBozza(); toast.success(t("Bozza salvata")); })}>{t("Salva bozza")}</Button>
            {anteprima
              ? <Button type="button" className="h-11" disabled={!visto} onClick={() => setFirma(true)}>{t("Fai firmare al cliente")}</Button>
              : <Button type="button" className="h-11" onClick={mostraPdf}>{t("Mostra il PDF")}</Button>}
          </div>
        </fieldset>
      )}

      {firma && content && (
        <FirmaVerbaleDialog aperto nomeIniziale={content.customer} occupato={occupato} onChiudi={() => setFirma(false)} onConferma={fattaFirma} />
      )}
    </div>
  );
}
