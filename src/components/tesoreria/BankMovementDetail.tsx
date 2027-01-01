import { useVerificaBancaria } from "./VerificaBancaria";
import { AvvisiAbbinamento } from "@/components/tesoreria/AvvisiAbbinamento";
import { coincideImporto } from "@/lib/finance/reconciliationAnalysis";
import { useCandidatiBanca } from "./useCandidatiBanca";
import { Fragment, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import {
  ArrowDownLeft,
  ArrowUpRight,
  Loader2,
  Unlink,
  X,
  BadgeCheck,
  FileText,
  Link2,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogCancel,
  AlertDialogAction,
} from "@/components/ui/alert-dialog";
import { Checkbox } from "@/components/ui/checkbox";
import { toast } from "sonner";
import { usePermissions } from "@/hooks/usePermissions";
import { supabase } from "@/integrations/supabase/client";
import { formatDateIt } from "@/lib/formatters";
import { formatTreasuryCurrency as money } from "@/lib/treasury";
import {
  bankRpc,
  bankCausale,
  bankVisibilityKey,
  bankState,
  type BankMovement,
  type BankLink,
  type BankTarget,
  type ContextKind,
} from "@/lib/finance/bankWorkspace";
import { refreshFinancialQueries } from "@/lib/orders/financialRefresh";
import { CHIUSURE_CASSA, chiaveQueryCassa, rpcCassa } from "@/lib/cassaInCloud";
import type { AccreditoCassa } from "../../../shared/cassaInCloud";
import { syncBankExternalPayments } from "@/lib/finance/bankExternalPayments";
import { BankContextEditor } from "./BankContextEditor";
import {
  RIGHE_SUBITO,
  RipartizioneMovimento,
  dateItaliane,
  type CandidatoRipartizione,
  type RigaRipartizione,
} from "./RipartizioneMovimento";
import { TendinaRicerca } from "./TendinaRicerca";
import "@/components/fatturazione/riepilogo-ricevuta.css";
import { MovimentoSenzaFattura } from "./MovimentoSenzaFattura";
import NewEntryDialog from "@/components/prima-nota/NewEntryDialog";
import { prettyTxDesc } from "./txLabel";
import { AllegatiFattura } from "@/components/fatturazione/AllegatiFattura";
import { CategoriaMovimento } from "./CategoriaMovimento";
import { DistintaDalMovimento } from "./DistintaDalMovimento";
import { useVociMovimenti } from "@/lib/finance/cassaVoci";
import { ControparteRiconosciuta, SuggerimentiAbbinamento, useSuggerimentiMovimento } from "./MovimentoSuggerimenti";
import { AlternativeEsito, BadgeEsito, RigaEsitoMovimento, useEsitoMovimento } from "./EsitoMovimento";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { messaggioErrore } from "@/lib/messaggioErrore";
import { cercaMovimentiSimili } from "@/lib/finance/movimentiSimili";

/** Tutto quello che non è commessa o mezzo: si sceglie il tipo e poi si cerca. */
const ALTRI_RIFERIMENTI: ContextKind[] = ["fornitore", "oda", "f24", "cespite", "dipendente", "cedolino"];

export type BankDetailSection = "documents" | "contexts";

export function BankMovementDetail({
  company,
  id,
  onClose,
  initialSection,
  onSuccessivo,
  onRiconciliaSimili,
}: {
  company: string;
  id: string;
  onClose: () => void;
  initialSection?: BankDetailSection;
  onSuccessivo?: () => void;
  /** «Fai lo stesso per i simili»: apre la conferma in blocco con questi movimenti. Senza, l'avviso non compare. */
  onRiconciliaSimili?: (ids: string[]) => void;
}) {
  const t = useT();
  const permissions = usePermissions();
  const [dirty, setDirty] = useState(false);
  const [discard, setDiscard] = useState(false);
  // Simili da aprire dopo la conferma di «Chiudi senza salvare» (note o categoria non salvate).
  const simiDaAprire = useRef<string[] | null>(null);
  const apriSimili = onRiconciliaSimili
    ? (ids: string[]) => {
        if (dirty) {
          simiDaAprire.current = ids;
          setDiscard(true);
        } else onRiconciliaSimili(ids);
      }
    : undefined;
  const q = useQuery({
    queryKey: ["bank-movimento", company, id, bankVisibilityKey(permissions)],
    queryFn: () =>
      bankRpc<BankMovement>("bank_movimento_dettaglio", {
        p_company: company,
        p_tx: id,
      }),
    retry: false,
  });
  return (
    <Dialog
      open
      onOpenChange={(v) => {
        if (!v) {
          if (dirty) setDiscard(true);
          else onClose();
        }
      }}
    >
      <DialogContent
        struttura="scorrevole"
        ampiezza="spazio"
        className="ricevuta-riepilogo max-h-[92dvh]"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          (event.target as HTMLElement | null)?.focus({ preventScroll: true });
        }}
      >
        <DialogHeader className="ricevuta-testata space-y-2 text-left">
          <DialogTitle className={q.data ? "text-sm font-medium text-muted-foreground" : undefined}>{t("Dettaglio movimento")}</DialogTitle>
          <DialogDescription className="sr-only">
            {t("Dati bancari, abbinamenti, quote e note interne.")}
          </DialogDescription>
          {q.data && <TestataMovimento movement={q.data} company={company} />}
        </DialogHeader>
        {q.isPending ? (
          <p role="status">{t("Caricamento movimento…")}</p>
        ) : q.isError ? (
          <div role="alert">
            <p>{t("Movimento non disponibile: {errore}", { errore: String(q.error.message ?? "") })}</p>
            <Button variant="outline" onClick={() => void q.refetch()}>
              {t("Riprova")}
            </Button>
          </div>
        ) : (
          <Detail
            key={company+":"+id}
            movement={q.data}
            company={company}
            onDirtyChange={setDirty}
            initialSection={initialSection}
            onSuccessivo={onSuccessivo}
            onRiconciliaSimili={apriSimili}
          />
        )}
      </DialogContent>
      <AlertDialog open={discard} onOpenChange={(v) => { setDiscard(v); if (!v) simiDaAprire.current = null; }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("Chiudere senza salvare?")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("Ci sono note o collegamenti modificati che non hai ancora salvato.")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("Continua a modificare")}</AlertDialogCancel>
            <AlertDialogAction onClick={() => {
              const ids = simiDaAprire.current;
              if (ids && onRiconciliaSimili) onRiconciliaSimili(ids);
              else onClose();
            }}>
              {t("Chiudi senza salvare")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Dialog>
  );
}
function useAccreditoPos(company: string, m: BankMovement) {
  return useQuery({
    queryKey: [...chiaveQueryCassa(company), "pos-da-banca", m.id],
    enabled: m.transaction_type === "credit" && m.chiuso_senza_documento === "nessun_costo",
    queryFn: () => rpcCassa<AccreditoCassa | null>("cassa_in_cloud_accredito_pos", { p_company_id: company, p_id: null, p_tx: m.id }),
  }).data;
}

/** Quanto, per cosa, quando e su quale conto: resta ferma in alto come nella fattura ricevuta. */
function TestataMovimento({ movement: m, company }: { movement: BankMovement; company: string }) {
  const tr = useT();
  const pos = useAccreditoPos(company, m);
  const esito = useEsitoMovimento(company, m.id);
  const state = bankState(m);
  const dati = ([
    ["Conto", m.account_name],
    ["Data operazione", formatDateIt(m.booking_date)],
    ["Data valuta", formatDateIt(m.value_date)],
    ["Stato in banca", m.status === "booked" ? tr("Contabilizzato") : tr("In attesa")],
    ["IBAN controparte", (m.transaction_type === "credit" ? m.debtor_iban : m.creditor_iban) || m.counterparty_iban],
    ["Riferimento", m.reference],
  ] as const).filter(([, v]) => Boolean(v));
  return <>
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 pr-6">
      {m.transaction_type === "credit" ? <ArrowDownLeft className="text-emerald-600" aria-hidden /> : <ArrowUpRight className="text-red-600" aria-hidden />}
      <span className={`text-2xl font-semibold tabular-nums ${m.amount >= 0 ? "text-emerald-700 dark:text-emerald-400" : "text-red-700 dark:text-red-400"}`}>{money(m.amount, "—", m.currency)}</span>
      <Badge variant="outline" className={state.className}>{pos ? tr("Accredito POS") : tr(state.label)}</Badge>
      {!pos && <BadgeEsito esito={esito.data} />}
    </div>
    <p className="max-h-24 overflow-y-auto whitespace-pre-wrap text-sm font-medium [overflow-wrap:anywhere]">{bankCausale(m)}</p>
    <dl className="flex flex-wrap gap-x-5 gap-y-1 text-sm">
      {dati.map(([k, v]) => <div key={k} className="flex min-w-0 flex-wrap gap-x-1.5">
        <dt className="text-muted-foreground">{tr(k)}</dt>
        <dd className="[overflow-wrap:anywhere]">{v}</dd>
      </div>)}
    </dl>
  </>;
}

function Detail({
  movement: m,
  company,
  onDirtyChange,
  initialSection,
  onSuccessivo,
  onRiconciliaSimili,
}: {
  movement: BankMovement;
  company: string;
  onDirtyChange: (dirty: boolean) => void;
  initialSection?: BankDetailSection;
  onSuccessivo?: () => void;
  onRiconciliaSimili?: (ids: string[]) => void;
}) {
  const tr = useT();
  const perms = usePermissions();
  const client = useQueryClient();
  const write = perms.canReconcileBankTransactions;
  const [note, setNote] = useState(m.note ?? "");
  const [category, setCategory] = useState(m.category ?? "");
  const [revision, setRevision] = useState(m.links.revision);
  const [busy, setBusy] = useState(false);
  // Quale collegamento si sta modificando: si apre sotto la sua riga, uno per volta.
  const [editContexts, setEditContexts] = useState<ContextKind | "altro" | null>(initialSection === "contexts" ? "commessa" : null);
  const [mode, setMode] = useState<"new" | "existing" | "none" | null>(
    initialSection === "documents" ? "new" : null,
  );
  const [remove, setRemove] = useState<BankLink | null>(null);
  const [savedAnnotation, setSavedAnnotation] = useState({
    note: m.note ?? "",
    category: m.category ?? "",
  });
  const [contextDirty, setContextDirty] = useState(false);
  // Bozza dei selettori «Fatture e scadenze» / «Pagamenti già registrati»: scelte e quote scritte.
  const [avanza,setAvanza]=useState(false);
  const [pickerDirty, setPickerDirty] = useState(false);
  const [dividi, setDividi] = useState(false);
  // «dividi» (28/11/2026): anche «Dividi in quote» chiude il selettore, e con lui la bozza.
  const [modoRichiesto, setModoRichiesto] = useState<"new" | "existing" | "none" | "dividi" | null | undefined>(undefined);
  const cambiaModo = (next: "new" | "existing" | "none" | "dividi" | null) => {
    if (next === mode) return;
    if (pickerDirty) setModoRichiesto(next);
    else if (next === "dividi") setDividi(true);
    else setMode(next);
  };
  const startSection = useRef<HTMLElement | null>(null);
  // «Fai lo stesso per i simili» (lotto D): dopo una conferma a mano, gli altri movimenti aperti della
  // stessa controparte con una proposta forte. Solo un avviso: la conferma resta nella conferma in blocco.
  const [simili, setSimili] = useState<string[]>([]);
  const cercaSimili = () => {
    if (!onRiconciliaSimili) return;
    // Un suggerimento che non arriva non è un errore da mostrare: la conferma è già fatta.
    void cercaMovimentiSimili(company, m.id).then(setSimili, () => setSimili([]));
  };
  const voce = useVociMovimenti(company, [m.id]);
  useEffect(() => {
    startSection.current?.scrollIntoView?.({ block: "start" });
  }, [initialSection]);
  // Il dialogo deve conoscere le modifiche residue già al primo clic dopo il saldo.
  useLayoutEffect(
    () =>
      onDirtyChange(
        note !== savedAnnotation.note ||
          category !== savedAnnotation.category ||
          contextDirty ||
          pickerDirty,
      ),
    [note, category, savedAnnotation, contextDirty, pickerDirty, onDirtyChange],
  );
  const refresh = () => {
    void client.invalidateQueries({ queryKey: ["tesoreria-esito", company] });
    return refreshFinancialQueries(client);
  };
  const esito = useEsitoMovimento(company, m.id);
  const pos = useAccreditoPos(company, m);
  const [ricercaQuote, cercaQuote] = useState("");
  const [tutteQuote, setTutteQuote] = useState(false);
  const filtro = ricercaQuote.trim().toLowerCase();
  const quote = m.links.financial.filter(f => m.links.financial.length <= 5 || !filtro || coincideImporto(filtro, f.amount) || [f.label, f.note, monetaryQuota(f.amount), ...(f.jobs ?? []).map(j => j.label)]
    .some(v => v?.toLowerCase().includes(filtro)));
  function monetaryQuota(n: unknown) { return money(n, "—", m.currency); }
  const conEsito = !!esito.data && esito.data.natura !== "gia_riconciliato";
  async function act(action: () => Promise<void>, message: string) {
    if (busy) return;
    setBusy(true);
    try {
      await action();
      toast.success(tr(message));
      refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : tr("Operazione non riuscita"));
    } finally {
      setBusy(false);
    }
  }
  const validMatch =
    write &&
    m.status === "booked" &&
    m.currency === "EUR" &&
    m.links.remaining > 0 &&
    !m.chiuso_senza_documento &&
    m.reconciliation_status !== "ignored";
  const monetary = (n: number) => money(n, "—", m.currency);
  const natura = esito.data?.natura ?? "";
  const prove = useQuery({
    queryKey: ["bank-movimento", company, m.id, bankVisibilityKey(perms), "riscontri", natura, perms.isAdmin, m.links.revision],
    enabled: validMatch && (perms.isAdmin || !["stipendi","spesa_carta"].includes(natura)) && !esito.data?.scartato_at && ["stipendi","spesa_carta","anticipo_fatture","spesa_bancaria","addebito_diretto"].includes(natura),
    retry: false,
    queryFn: () => bankRpc<{ natura:string; precedenti:number; cedolini?:number; spese?:number; opposti:number; simili?:number }>(
      "tesoreria_riscontri", {p_company:company,p_tx:m.id}),
  });
  const riscontro = validMatch && !esito.data?.scartato_at && prove.data?.natura === natura ? prove.data : undefined;
  const s = useSuggerimentiMovimento(company, m, validMatch, refresh);
  // Dividi in quote (23/11/2026): lo stesso popup della Prima Nota, col movimento già dentro.
  const commesse = new Map<string, BankTarget & { amount?: number }>();
  for (const f of m.links.financial) for (const j of f.jobs ?? []) commesse.set(j.id, j);
  for (const c of m.links.contexts) if (c.kind === "commessa") commesse.set(c.id, c);
  const contesti = (tipi: string[]) => m.links.contexts.filter((c) => tipi.includes(c.kind));
  const puoContesti = write && !m.links.restricted_contexts;
  const apriContesti = (tipo: ContextKind | "altro") => puoContesti ? () => { setEditContexts(tipo); setContextDirty(false); } : undefined;
  const chiudiContesti = () => { setEditContexts(null); setContextDirty(false); };
  const editor = (tipi: ContextKind[]) => (
    <dd ref={(el) => { if (initialSection === "contexts") startSection.current = el; }} className="col-span-2 min-w-0 scroll-mt-4 rounded-lg border border-primary/30 bg-muted/20 p-3">
      <BankContextEditor
        company={company}
        movement={m}
        revision={revision}
        tipi={tipi}
        tipoIniziale={editContexts && editContexts !== "altro" ? editContexts : undefined}
        canPersonnel={perms.isAdmin}
        canMezzi={perms.canViewMezzi}
        onDirty={() => setContextDirty(true)}
        onAnnulla={chiudiContesti}
        onSaved={(r) => { setRevision(r); chiudiContesti(); refresh(); }}
      />
    </dd>
  );
  const ultimaQuota = m.links.financial.filter(f=>f.id && f.split && f.matched_at)
    .sort((a,b)=>Date.parse(b.matched_at!)-Date.parse(a.matched_at!))[0];
  const noteCambiata = note !== savedAnnotation.note;
  // L'ODA letto nella causale si collega con un clic, per l'intero importo, tenendo gli altri collegamenti.
  const collegaOda = (odaId: string): void =>
    void act(async () => {
      const righe = m.links.contexts.map((c) => ({ kind: c.kind, target_id: c.id, amount: c.amount, note: c.note ?? null }));
      righe.push({ kind: "oda", target_id: odaId, amount: Math.abs(m.amount), note: null });
      const r = await bankRpc<number>("bank_context_save", { p_company: company, p_tx: m.id, p_revision: revision, p_rows: righe });
      setRevision(r);
    }, "Ordine d'acquisto collegato");
  const riga = (titolo: string, contenuto: ReactNode, sotto?: ReactNode) => (
    <>
      <dt className="pt-0.5 text-muted-foreground">{titolo ? tr(titolo) : null}</dt>
      <dd className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5">{contenuto}{sotto}</dd>
    </>
  );
  return (
    <div className="space-y-4">
      {dividi && (
        <NewEntryDialog open onOpenChange={(v) => { if (!v) { setDividi(false); setMode(null); refresh(); } }}
          onConfirm={() => {}} isPending={false}
          movimentoBanca={{
            id: m.id, direction: m.transaction_type === "credit" ? "entrata" : "uscita",
            importo: m.links.remaining, data: m.booking_date ?? new Date().toLocaleDateString("en-CA"),
            descrizione: prettyTxDesc(m),
          }} />
      )}
      {prove.isError && validMatch && <p role="status" className="text-sm text-muted-foreground">{tr("Confronto con lo storico non disponibile")}</p>}
      {riscontro && <aside className="rounded-xl border bg-muted/30 p-3 text-sm">
        <strong>{tr("Verifiche sul movimento")}</strong>
        {perms.isAdmin && riscontro.cedolini != null && <p>{tr("Cedolini con lo stesso netto e beneficiario nel mese o in quello precedente")} · {riscontro.cedolini}</p>}
        {perms.isAdmin && riscontro.spese != null && <p>{tr("Voci di nota spese con lo stesso importo negli ultimi tre giorni prima dell’addebito, giorno incluso")} · {riscontro.spese}</p>}
        {riscontro.simili != null && <p>{tr(natura === "anticipo_fatture" ? "Riferimento assente o incompleto. Importi uguali di segno opposto entro 180 giorni" : "IBAN assente o incompleto. Giorni con causale simile sul conto negli ultimi 365 giorni")} · {riscontro.simili}. {tr("Verifica i documenti prima di abbinare.")}</p>}
        {riscontro.simili == null && natura === "anticipo_fatture" && <p>{tr("Movimenti di segno opposto con lo stesso riferimento entro 180 giorni")} · {riscontro.opposti}. {tr("Verifica il rientro e la fattura prima di registrare un incasso.")}</p>}
        {riscontro.simili == null && ["addebito_diretto","spesa_bancaria"].includes(natura) && <p>{tr("Giorni con addebiti riconciliati dello stesso importo negli ultimi 365 giorni")} · {riscontro.precedenti} · {tr(natura === "spesa_bancaria" ? "Stessa causale bancaria" : "Stesso IBAN del creditore")}</p>}
        {natura === "stipendi" && perms.isAdmin && !editContexts && puoContesti && <Button variant="link" size="sm" onClick={apriContesti("cedolino")}>{tr("Verifica e collega il cedolino")}</Button>}
        <p className="text-xs text-muted-foreground">{tr("Questi riscontri non registrano pagamenti.")}</p>
      </aside>}
      {/* La distinta, prima di tutto il resto: su un addebito Ri.Ba. le rate non si
          cercano una per una, le ha già scelte la banca. Sugli altri movimenti
          questo riquadro non c'è. */}
      <DistintaDalMovimento companyId={company} movimentoId={m.id} uscita={m.transaction_type === "debit"} />

      {/* Un posto solo: ogni legame ha la sua riga, e quel che serve per cambiarlo si apre lì sotto. */}
      <div className="ricevuta-overview">
      <section className="ricevuta-collegamenti space-y-2 rounded-lg border p-3" aria-labelledby="collegato-a">
        <h3 id="collegato-a" className="flex items-center gap-1.5 text-sm font-semibold">
          <Link2 className="h-4 w-4" /> {tr("A cosa è collegato")}
        </h3>
        <dl className="grid grid-cols-[6.5rem_1fr] items-baseline gap-x-3 gap-y-2.5 text-sm sm:grid-cols-[8.5rem_1fr]">
          {conEsito && !pos && riga("Esito", <RigaEsitoMovimento company={company} movement={m} esito={esito.data!} puoScrivere={write} onCambiato={refresh} />)}
          {pos && riga("Cassa in Cloud", <>
            <span>{tr(pos.chiusure === 1 ? "{n} chiusura" : "{n} chiusure", { n: pos.chiusure })} · {tr("Lordo {importo}", { importo: monetary(pos.lordo) })} · {tr("Commissioni {importo}", { importo: monetary(pos.commissioni) })}</span>
            {perms.canViewBilling && <Link className="font-medium text-primary hover:underline"
              to={`${CHIUSURE_CASSA}&dal=${pos.dal_chiusure ?? ""}&al=${pos.al_chiusure ?? ""}`}>{tr("Apri chiusure")}</Link>}
          </>)}
          {riga("Controparte", <ControparteRiconosciuta s={s} onCollegaOda={puoContesti && !editContexts ? collegaOda : undefined} odaCollegate={contesti(["oda"]).map((c) => c.id)} />)}
          {riga(
            "Categoria",
            <CategoriaMovimento
              company={company}
              tx={m.id}
              importo={m.amount}
              revisione={revision}
              voce={voce.data?.[m.id]}
              testoVecchio={category || null}
              puoModificare={write && m.status === "booked"}
              onSalvata={(rev, nome) => {
                setRevision(rev);
                if (nome) {
                  setCategory(nome);
                  setSavedAnnotation((a) => ({ ...a, category: nome }));
                }
              }}
            />,
          )}
          {riga(
            "Commesse",
            <>
              {commesse.size ? [...commesse.values()].map((j) => <Pastiglia valuta={monetary} key={j.id} t={j} importo={(j as { amount?: number }).amount} />) : <Nessuno />}
              {!editContexts && <Azione onClick={apriContesti("commessa")} label={tr("Collega una commessa")}>{commesse.size ? tr("Modifica") : tr("Collega")}</Azione>}
            </>,
          )}
          {editContexts === "commessa" && puoContesti && editor(["commessa"])}
          {riga(
            "Mezzi",
            <>
              {contesti(["mezzo"]).length ? contesti(["mezzo"]).map((c) => <Pastiglia valuta={monetary} key={c.context_id ?? c.id} t={c} importo={c.amount} />) : <Nessuno />}
              {!editContexts && perms.canViewMezzi && <Azione onClick={apriContesti("mezzo")} label={tr("Collega un mezzo")}>{contesti(["mezzo"]).length ? tr("Modifica") : tr("Collega")}</Azione>}
            </>,
          )}
          {editContexts === "mezzo" && puoContesti && editor(["mezzo"])}
          {contesti(["fornitore"]).length > 0 &&
            riga("Fornitori", contesti(["fornitore"]).map((c) => <Pastiglia valuta={monetary} key={c.context_id ?? c.id} t={c} importo={c.amount} />))}
          {contesti(["dipendente", "cedolino"]).length > 0 &&
            riga("Personale", contesti(["dipendente", "cedolino"]).map((c) => <Pastiglia valuta={monetary} key={c.context_id ?? c.id} t={c} importo={c.amount} />))}
          {([["oda", "Ordini d'acquisto"], ["f24", "F24"], ["cespite", "Cespiti"]] as const).map(([tipo, titolo]) =>
            contesti([tipo]).length > 0 ? (
              <Fragment key={tipo}>
                {riga(titolo, <>
                  {contesti([tipo]).map((c) => <Pastiglia valuta={monetary} key={c.context_id ?? c.id} t={c} importo={c.amount} />)}
                  {!editContexts && <Azione onClick={apriContesti(tipo)} label={tr("Modifica {titolo}", { titolo: tr(titolo) })}>{tr("Modifica")}</Azione>}
                </>)}
              </Fragment>
            ) : null,
          )}
          {puoContesti && editContexts !== "commessa" && editContexts !== "mezzo" && riga(
            "Altro",
            !editContexts && <span className="text-xs text-muted-foreground">
              {tr("Fornitore, ordine d'acquisto, F24, cespite o personale:")}{" "}
              <Azione onClick={apriContesti("altro")} label={tr("Collega un altro riferimento")}>{tr("Collega")}</Azione>
            </span>,
          )}
          {puoContesti && editContexts && editContexts !== "commessa" && editContexts !== "mezzo" && editor(ALTRI_RIFERIMENTI)}
          {m.links.restricted_contexts && riga("", <span className="text-xs text-muted-foreground">{tr("Alcuni riferimenti sono riservati: li modifica un amministratore.")}</span>)}
          {perms.canViewBilling && riga(
            "Allegati",
            // Contabile del bonifico, ricevuta, F24 quietanzato: stessi allegati di fatture e costi.
            <div className="w-full min-w-0">
              <AllegatiFattura companyId={company} madre={{ movimentoId: m.id }} titolo="" scegliTipo={false} sola_lettura={!write} />
            </div>,
          )}
          {riga(
            "Note interne",
            <div className="w-full space-y-1.5">
              <Label htmlFor="bank-note" className="sr-only">{tr("Note interne")}</Label>
              <Textarea
                id="bank-note"
                rows={2}
                maxLength={10000}
                value={note}
                readOnly={!write}
                onChange={(e) => setNote(e.target.value)}
                placeholder={write ? tr("Annotazioni per il tuo team: restano nel gestionale, non vanno alla banca né in fattura") : tr("Nessuna nota")}
                className="min-h-[2.75rem] text-sm"
              />
              {write && noteCambiata && (
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    disabled={busy}
                    onClick={() =>
                      void act(async () => {
                        const r = await bankRpc<number>("bank_movimento_note", {
                          p_company: company,
                          p_tx: m.id,
                          p_note: note,
                          p_category: category,
                          p_revision: revision,
                        });
                        setRevision(r);
                        setSavedAnnotation({ note, category });
                      }, "Nota salvata")
                    }
                  >
                    {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}{tr("Salva nota")}
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setNote(savedAnnotation.note)}>{tr("Annulla")}</Button>
                </div>
              )}
            </div>,
          )}
        </dl>
      </section>
        <section className="ricevuta-pagamenti space-y-3 rounded-lg border p-3 text-sm" aria-labelledby="fatture-e-pagamenti">
          <div className="flex items-center justify-between gap-2">
            <h3 id="fatture-e-pagamenti" className="flex items-center gap-1.5 text-sm font-semibold"><FileText className="h-4 w-4" /> {tr("Fatture e pagamenti")}</h3>
              {validMatch && (
                <Button size="sm" variant={mode ? "ghost" : "default"} onClick={() => cambiaModo(mode ? null : "new")} aria-label={tr("Collega fatture e pagamenti")}>
                  {mode ? tr("Chiudi") : m.links.financial.length ? tr("Aggiungi") : tr("Collega")}
                </Button>
              )}
          </div>
              {write && ultimaQuota && <Button type="button" variant="outline" disabled={busy} onClick={()=>setRemove(ultimaQuota)}>
                {tr("Rivedi e annulla ultima quota")} · {monetaryQuota(ultimaQuota.amount)}
              </Button>}
          <dl aria-label={tr("Quota abbinata")} className="commessa-payment-summary grid grid-cols-3 gap-2">
            {([["Importo", Math.abs(m.amount)], ["Abbinato", pos ? pos.netto : m.links.matched], ["Da abbinare", m.links.remaining]] as const).map(([nome, valore]) => (
              <div key={nome} className="min-w-0 rounded-lg border p-3">
                <dt className="text-xs text-muted-foreground">{tr(nome)}</dt>
                <dd className={`mt-1 break-words font-semibold tabular-nums ${nome === "Da abbinare" && valore > 0 ? "text-orange-700 dark:text-orange-400" : ""}`}>{monetary(valore)}</dd>
              </div>
            ))}
          </dl>
          {!pos && m.links.matched > 0 && m.links.remaining > 0 && (
            <progress aria-label={tr("Quota abbinata")} className="block h-1.5 w-full overflow-hidden rounded-full accent-emerald-600"
              max={Number(m.links.matched) + Number(m.links.remaining)} value={m.links.matched} />
          )}
          {validMatch && mode && (
            <div
              ref={(el) => { if (initialSection === "documents") startSection.current = el; }}
              className="min-w-0 scroll-mt-4 space-y-3 border-t pt-3"
            >
              <div className="flex flex-wrap gap-1.5" role="group" aria-label={tr("Come collegare")}>
                <Button size="sm" variant={mode === "new" ? "scelta" : "outline"} aria-label={tr("Collega fatture e scadenze")} onClick={() => cambiaModo("new")}>
                  <FileText className="mr-1 h-3.5 w-3.5" />{tr("Fatture e scadenze")}
                </Button>
                {perms.canViewPrimaNota && (
                  <Button size="sm" variant={mode === "existing" ? "scelta" : "outline"} aria-label={tr("Collega pagamenti già registrati")} onClick={() => cambiaModo("existing")}>
                    <Link2 className="mr-1 h-3.5 w-3.5" />{tr("Pagamenti già registrati")}
                  </Button>
                )}
                {perms.canViewPrimaNota && (
                  <Button size="sm" variant="outline" aria-label={tr("Dividi in quote")} onClick={() => cambiaModo("dividi")}>
                    {tr("Dividi in quote")}
                  </Button>
                )}
                {m.links.matched === 0 && (
                  <Button size="sm" variant={mode === "none" ? "scelta" : "outline"} aria-label={tr("Senza fattura")} onClick={() => cambiaModo("none")}>
                    {tr("Senza fattura")}
                  </Button>
                )}
              </div>
              {mode === "new" && (
                <>
                {onSuccessivo && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={avanza} onChange={e=>setAvanza(e.target.checked)}/>{tr("Dopo la conferma apri il prossimo movimento")}</label>}
                <FinancialPicker key={m.id} company={company} movement={m} onDirtyChange={setPickerDirty} onDone={(completo) => { setPickerDirty(false); setMode(null); refresh(); if(completo && avanza && onSuccessivo && !noteCambiata && category===savedAnnotation.category && !contextDirty) onSuccessivo(); else cercaSimili(); }} /></>
              )}
              {mode === "existing" && (
                <ExistingPicker key="existing" company={company} movement={m} onDirtyChange={setPickerDirty} onDone={() => { setPickerDirty(false); setMode(null); refresh(); }} />
              )}
              {mode === "none" && (
                <MovimentoSenzaFattura key={m.id} esito={esito.data ?? undefined} companyId={company} tx={m} onFatto={() => { setMode(null); refresh(); }} />
              )}
            </div>
          )}
              {m.links.financial.length > 5 && <div className="flex w-full items-center gap-3">
                <input type="search" aria-label={tr("Cerca nelle quote")} placeholder={tr("Cerca documento, importo o commessa")}
                  className="min-w-0 flex-1 rounded-lg border bg-background px-3 py-2" value={ricercaQuote} onChange={e => cercaQuote(e.target.value)} />
                <span role="status" className="text-xs tabular-nums">{quote.length} / {m.links.financial.length}</span>
              </div>}
              {m.links.financial.length > 0 && (
                <ul className="w-full min-w-0 basis-full divide-y rounded-lg border">
                  {(tutteQuote ? quote : quote.slice(0, RIGHE_SUBITO)).map((f, i) => (
                    <li key={f.id ?? `legacy-${i}`} className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 px-2.5 py-1.5">
                      <span className="shrink-0 text-xs text-muted-foreground">
                        {f.existing_payment ? tr("Pagamento registrato") : f.kind === "quota_fornitore" ? tr("Quota pagata") : f.kind === "scadenza" ? tr("Scadenza") : tr("Documento")}
                      </span>
                      <span className="min-w-0 flex-1 truncate max-sm:basis-full max-sm:order-first" title={f.note ?? f.label}>
                        {f.url ? (
                          <Link to={f.url} className="font-medium text-primary hover:underline">{f.label}</Link>
                        ) : (
                          <span className="font-medium">{f.label}</span>
                        )}
                        {f.jobs?.map((j) => (
                          <Link key={j.id} to={j.url!} className="ml-2 text-xs text-muted-foreground hover:underline">{j.label}</Link>
                        ))}
                      </span>
                      <span className="shrink-0 font-semibold tabular-nums">{monetary(f.amount)}</span>
                      {f.id && f.kind === "documento" && !f.existing_payment && <RateIncasso company={company} riconciliazione={f.id} visibility={bankVisibilityKey(perms)} />}
                      {/* Su un incasso già collegato a una fattura: l'IBAN dell'ordinante diventa la prova
                          che identifica quel cliente negli incassi futuri (tesoreria_ricorda_iban_da_quota). */}
                      {write && f.id && m.amount > 0 && (m.debtor_iban || m.counterparty_iban) && (f.kind === "documento" || f.kind === "invoice") && (
                        <Button size="icon" variant="ghost" className="h-7 w-7 text-muted-foreground" disabled={busy}
                          title={tr("Ricorda questo IBAN per il cliente della fattura")} aria-label={tr("Ricorda questo IBAN per il cliente della fattura")}
                          onClick={() => void act(async () => {
                            await bankRpc("tesoreria_ricorda_iban_da_quota", { p_company: company, p_riconciliazione: f.id });
                          }, "IBAN ricordato: identificherà i prossimi bonifici di questo cliente")}>
                          <BadgeCheck className="h-3.5 w-3.5" />
                        </Button>
                      )}
                      {write && f.id && f.split && (
                        <Button size="icon" variant="ghost" className="h-7 w-7 text-muted-foreground" onClick={() => setRemove(f)} disabled={busy}
                          title={f.existing_payment ? tr("Scollega prova bancaria") : tr("Annulla abbinamento")}
                          aria-label={f.existing_payment ? tr("Scollega prova bancaria") : tr("Annulla abbinamento")}>
                          <Unlink className="h-3.5 w-3.5" />
                        </Button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
              {!tutteQuote && quote.length > RIGHE_SUBITO && (
                <Button type="button" size="sm" variant="outline" onClick={() => setTutteQuote(true)}>{tr("Mostra tutte ({n})", { n: quote.length })}</Button>
              )}
              {simili.length > 0 && onRiconciliaSimili && (
                <div role="status" className="flex basis-full flex-wrap items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-xs text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200">
                  <span className="min-w-0 flex-1">
                    {tr(simili.length === 1
                      ? "C'è un movimento simile: riconciliarlo allo stesso modo?"
                      : "Ci sono {n} movimenti simili: riconciliarli allo stesso modo?", { n: simili.length })}
                  </span>
                  <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => onRiconciliaSimili(simili)}>
                    {tr("Apri la conferma in blocco")}
                  </Button>
                  <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={() => setSimili([])}>
                    {tr("No, grazie")}
                  </Button>
                </div>
              )}
              {m.reconciliation_status === "suggestion" && (
                <p className="basis-full rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-1.5 text-xs text-sky-900">
                  {tr("Proposta da verificare: c'è una possibile corrispondenza, ma il suggerimento non registra pagamenti.")}
                  {write && (
                    <Button variant="link" size="sm" className="ml-1 h-auto p-0 text-xs" disabled={busy}
                      onClick={() => void act(async () => { await bankRpc("bank_scarta_suggerimento", { p_company: company, p_tx: m.id }); }, "Proposta scartata")}>
                      {tr("Scarta proposta")}
                    </Button>
                  )}
                </p>
              )}
              {/* Le alternative del motore degli esiti; i suggerimenti calcolati qui solo se il motore non risponde. */}
              {!m.chiuso_senza_documento && !mode && (esito.isError
                ? <SuggerimentiAbbinamento s={s} resto={m.links.remaining} />
                : conEsito && <AlternativeEsito company={company} movement={m} esito={esito.data!} puoAbbinare={validMatch} onAbbinato={refresh} />)}
              {write && !validMatch && !m.chiuso_senza_documento && m.links.remaining > 0 && (
                <p className="basis-full text-xs text-muted-foreground">
                  {m.status !== "booked"
                    ? tr("Attendi che la banca contabilizzi il movimento prima di abbinarlo.")
                    : m.currency !== "EUR"
                      ? tr("Movimento in valuta estera: occorre verificare il cambio prima di registrare pagamenti in euro.")
                      : tr("Questo movimento richiede la verifica degli abbinamenti precedenti.")}
                </p>
              )}
        </section>
      </div>
      {m.links.history.length > 0 && (
        <details className="rounded-xl border p-4">
          <summary className="cursor-pointer text-sm font-medium">{tr("Storico abbinamenti rimossi ({n})", { n: m.links.history.length })}</summary>
          {m.links.history.map((h) => (
            <div key={h.id} className="mt-3 border-t pt-2 text-sm">
              <p>
                {h.label} · {monetary(h.amount)}
              </p>
              <p className="text-xs text-muted-foreground">{tr("Rimosso il {data}", { data: formatDateIt(h.unmatched_at) })}</p>
            </div>
          ))}
        </details>
      )}
      <AlertDialog open={modoRichiesto !== undefined} onOpenChange={(v) => { if (!v) setModoRichiesto(undefined); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{tr("Scartare le scelte fatte?")}</AlertDialogTitle>
            <AlertDialogDescription>
              {tr("Hai spuntato documenti o scritto importi che non hai ancora confermato. Cambiando modo li perdi.")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tr("Resta")}</AlertDialogCancel>
            <AlertDialogAction onClick={() => { if (modoRichiesto === "dividi") { setMode(null); setDividi(true); } else setMode(modoRichiesto ?? null); setModoRichiesto(undefined); }}>
              {tr("Scarta e cambia")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog
        open={!!remove}
        onOpenChange={(v) => {
          if (!v) setRemove(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {remove?.existing_payment
                ? tr("Scollegare la prova bancaria?")
                : tr("Annullare questo abbinamento?")}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {remove?.adjustment
                ? tr("Verrà annullato l’abbinamento e stornato il pagamento della differenza creato da questa riconciliazione. Gli altri pagamenti restano invariati.")
                : remove?.existing_payment
                ? tr("Il pagamento già registrato verrà conservato. Sarà rimossa soltanto l’associazione a questo movimento bancario.")
                : remove?.kind === "quota_fornitore"
                ? tr("La quota tornerà da pagare sulla fattura o sulla rata.")
                : tr("L’abbinamento sarà annullato con le regole del documento: gli incassi creati dalla riconciliazione possono essere stornati. Le altre quote del bonifico restano collegate.")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tr("Annulla")}</AlertDialogCancel>
            <AlertDialogAction
              disabled={busy}
              onClick={() => {
                const f = remove!;
                setRemove(null);
                void act(async () => {
                  const result = await bankRpc<{
                    tipo?: string;
                    provider?: string;
                    invoice_id?: string;
                    importo?: number;
                    allinea?: boolean;
                  }>(
                    f.existing_payment ? "bank_scollega_pagamento"
                      : f.match_type === "bonifico_parlante" || (f.split === false && f.kind === "documento") ? "scollega_bonifico_fattura"
                      : f.split === false ? "scollega_uscita_scadenza" : "scollega_riga_ripartita",
                    f.match_type === "bonifico_parlante" || (f.split === false && f.kind === "documento") ? { p_reconciliation_id: f.id } : { p_riconciliazione: f.id },
                  );
                  if (
                    result?.tipo === "invoice" &&
                    result.provider === "fattureincloud"
                  ) {
                    try {
                      const { data, error } = await supabase.functions.invoke(
                        "billing-payment-push",
                        {
                          body: {
                            invoice_id: result.invoice_id,
                            azione: result.allinea ? "allinea_banca" : "annulla",
                            importo: result.importo,
                          },
                        },
                      );
                      if (error || !data?.ok)
                        toast.warning(
                          tr("Abbinamento annullato. Aggiornamento su Fatture in Cloud da riprovare."),
                        );
                    } catch {
                      toast.warning(
                        tr("Abbinamento annullato. Aggiornamento su Fatture in Cloud da riprovare."),
                      );
                    }
                  }
                }, "Abbinamento rimosso");
              }}
            >
              {tr("Conferma scollegamento")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function useCandidates(company: string, id: string, existing: boolean) {
  const [search, setSearch] = useState("");
  const [term, setTerm] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setTerm(search), 400);
    return () => clearTimeout(timer);
  }, [search]);
  const query = useCandidatiBanca(company, id, existing, term);
  const t = useT();
  const altre = query.hasNextPage && (
    <Button size="sm" variant="outline" disabled={query.isFetching || search !== term}
      onClick={() => void query.fetchNextPage({ cancelRefetch: false })}>
      {t("Mostra altri risultati")}
    </Button>
  );
  return { query, search, setSearch, altre };
}
function FinancialPicker({
  company,
  movement: m,
  onDone,
  onDirtyChange,
}: {
  company: string;
  movement: BankMovement;
  onDone: (completo:boolean) => void;
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const t = useT();
  const { query, setSearch, altre } = useCandidates(company, m.id, false);
  const [busy, setBusy] = useState(false);
  // Il ref chiude la porta subito: due clic nello stesso istante vedono ancora busy=false.
  const inVolo = useRef(false);
  const [incerto, setIncerto] = useState(false);
  const verifica = useVerificaBancaria(m);
  async function confirm(rows: RigaRipartizione[], note: string, titoli: string[]) {
    if (inVolo.current || incerto) return;
    const serve = rows.some(r => r.tipo !== "prova_fattura");
    const prova = serve ? await verifica.chiedi(rows.map((r, i) => {
      return titoli[i] + " · " + r.importo.toLocaleString("it-IT", {style:"currency",currency:"EUR"});
    }).join(" + ")) : null;
    if (serve && !prova) return;
    inVolo.current = true;
    setBusy(true);
    let committed = false;
    let completo = false;
    try {
      const result = await bankRpc<{
        esterne?: {
          invoice_id: string;
          provider: string;
          saldata: boolean;
          importo: number;
          numero: string;
        }[];
      }>(prova ? "tes_conferma_verificata" : "bank_conferma_ripartizione", {
        ...prova,
        p_company: company,
        p_tx: m.id,
        p_rows: rows,
        p_note: note || null,
      });
      committed = true;
      const failed = await syncBankExternalPayments([{ id: m.id, booking_date: m.booking_date, result }]);
      completo = !failed.length && rows.reduce((tot, r) => tot + Math.round(r.importo * 100), 0) === Math.round(m.links.remaining * 100);
      toast.success(rows.every((r) => r.tipo === "prova_fattura") ? t("Prove bancarie collegate: nessun nuovo incasso") : t("Abbinamenti e pagamenti registrati"));
      if (failed.length)
        toast.warning(
          t("Pagamenti salvati, aggiornamento esterno da riprovare: {elenco}", { elenco: failed.join(", ") }),
        );
    } catch (e) {
      if (committed) {
        toast.warning(t("Pagamenti salvati. Verifica la sincronizzazione esterna."));
      } else {
        // Un altro utente può aver impegnato il movimento. Il residuo non è una ricevuta.
        const aggiornato = await bankRpc<BankMovement>("bank_movimento_dettaglio", {
          p_company: company, p_tx: m.id,
        }).catch((): null => null);
        const residuo = aggiornato?.links?.remaining;
        if (residuo == null || Math.round(Number(residuo) * 100) !== Math.round(m.links.remaining * 100)) {
          setIncerto(true);
        }
        toast.error(messaggioErrore(e, t("Abbinamento non riuscito")));
      }
    } finally {
      inVolo.current = false;
      setBusy(false);
      if (committed) onDone(completo);
    }
  }
  return (
    <div className="space-y-3">
      {/* L'errore sta sopra, senza smontare la ripartizione: le scadenze già spuntate e
          gli importi scritti vivono lì dentro, e un timeout della ricerca li cancellava
          tutti (distinta RiBa da 94.856 €, 27/11/2026). */}
      {query.isError && (
        <p role="alert" className="text-sm text-destructive">
          {query.error.message}{" "}
          <button className="underline" onClick={() => void query.refetch()}>
            {t("Riprova")}
          </button>{" "}
          {t("Le scadenze già selezionate restano selezionate.")}
        </p>
      )}
      {incerto && (
        <div role="alert" className="rounded border p-3 text-sm">
          {t("Esito incerto. Verifica gli abbinamenti prima di riprovare.")}
        </div>
      )}
      {verifica.dialogo}
      <RipartizioneMovimento
        contesto={{company,m}}
        resto={m.links.remaining}
        candidati={(query.data ?? []) as CandidatoRipartizione[]}
        caricando={query.isFetching}
        onSearch={setSearch}
        inCorso={busy}
        bloccato={incerto}
        etichettaDocumenti={
          m.transaction_type === "credit" ? "fatture" : "scadenze"
        }
        onConferma={(r, n, titoli) => void confirm(r, n, titoli)}
        onModificata={onDirtyChange}
        altre={altre}
        avvisi={(scelti) => <AvvisiAbbinamento company={company} movimento={m} documenti={scelti} />}
      />
      <p className="text-xs text-muted-foreground">
        {m.transaction_type === "credit"
          ? t("Per le fatture aperte si registra il pagamento; per quelle già incassate si collega soltanto la prova bancaria. Per gli altri pagamenti presenti in Prima nota usa «Pagamenti già registrati».")
          : t("Questa conferma registra nuovi pagamenti. Se sono già presenti in Prima nota, usa «Pagamenti già registrati».")}
      </p>
      {query.data?.length === 100 && !query.data[99].cursore && (
        <p className="text-xs text-muted-foreground">
          {t("Primi 100 risultati. Usa la ricerca per trovare gli altri documenti.")}
        </p>
      )}
    </div>
  );
}
function ExistingPicker({
  company,
  movement: m,
  onDone,
  onDirtyChange,
}: {
  company: string;
  movement: BankMovement;
  onDone: () => void;
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const t = useT();
  const { query, search, setSearch, altre } = useCandidates(company, m.id, true);
  const [selected, setSelected] = useState<
    Record<string, CandidatoRipartizione>
  >({});
  const [busy, setBusy] = useState(false);
  const inVolo = useRef(false);
  const haScelte = Object.keys(selected).length > 0;
  useEffect(() => { onDirtyChange?.(haScelte); }, [haScelte, onDirtyChange]);
  useEffect(() => () => onDirtyChange?.(false), [onDirtyChange]);
  const total =
    Math.round(
      Object.values(selected).reduce((s, r) => s + Number(r.residuo), 0) * 100,
    ) / 100;
  const rows = [
    ...new Map(
      [...Object.values(selected), ...(query.data ?? [])].map((c) => [c.id, c]),
    ).values(),
  ];
  // Movimenti divisi in Prima Nota (23/11/2026): le quote dello stesso bonifico si collegano insieme.
  const idsRighe = rows.map((r) => r.id).sort().join(",");
  const gruppi = useQuery({
    queryKey: ["bank-candidati-gruppi", company, idsRighe],
    enabled: rows.length > 0,
    staleTime: 60_000,
    queryFn: async () => {
      const ids = idsRighe.split(",");
      const quote = [];
      for (let i = 0; i < ids.length; i += 100) {
        const { data, error } = await supabase.from("prima_nota_entries")
        // Annotata `string` di proposito: l'embed su `prima_nota_entries` fa esplodere
        // l'inferenza coi tipi generati (TS2589); le righe si rileggono qui sotto.
        .select("id, gruppo_id, prima_nota_gruppi(descrizione, importo)" as string)
        .eq("company_id", company).in("id", ids.slice(i, i + 100));
        if (error) throw error;
        quote.push(...(data ?? []));
      }
      return new Map((quote as unknown as { id: string; gruppo_id: string | null; prima_nota_gruppi: { descrizione: string; importo: number } | null }[])
        .filter((r) => r.gruppo_id).map((r) => [r.id, { gruppo: r.gruppo_id!, ...r.prima_nota_gruppi! }]));
    },
  });
  const gruppoDi = (id: string) => gruppi.data?.get(id);
  const quoteDelGruppo = (g: string) => rows.filter((r) => gruppoDi(r.id)?.gruppo === g);
  // Se un movimento diviso fa esattamente quanto resta del bonifico, si propone.
  const proposti = [...new Set([...(gruppi.data?.values() ?? [])].map((g) => g.gruppo))]
    .map((g) => ({ gruppo: g, quote: quoteDelGruppo(g), info: [...gruppi.data!.values()].find((x) => x.gruppo === g)! }))
    .filter((p) => p.quote.every((r) => !selected[r.id])
      && Math.abs(p.quote.reduce((s, r) => s + Number(r.residuo), 0) - m.links.remaining) < 0.005
      && Math.abs(Number(p.info.importo) - m.links.remaining) < 0.005);
  const seleziona = (rs: CandidatoRipartizione[], v: boolean) =>
    setSelected((old) => {
      const next = { ...old };
      for (const r of rs) { if (v) next[r.id] = r; else delete next[r.id]; }
      return next;
    });
  async function confirm() {
    if (inVolo.current) return;
    inVolo.current = true;
    setBusy(true);
    try {
      await bankRpc("bank_associa_pagamenti", {
        p_company: company,
        p_tx: m.id,
        p_ids: Object.keys(selected),
      });
      toast.success(t("Prove bancarie collegate: nessun pagamento duplicato"));
      onDone();
    } catch (e) {
      toast.error(messaggioErrore(e, t("Collegamento non riuscito")));
    } finally {
      inVolo.current = false;
      setBusy(false);
    }
  }
  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">
        {t("Seleziona gli incassi o pagamenti già registrati che compongono questo bonifico. Saranno collegati per il loro intero importo, senza registrare altri movimenti di cassa.")}
      </p>
      {query.isError && (
        <p role="alert" className="text-sm text-destructive">
          {query.error.message}
        </p>
      )}
      {proposti.map((p) => (
        <button key={p.gruppo} type="button" disabled={busy} onClick={() => seleziona(p.quote, true)}
          className="w-full rounded-lg border border-dashed border-primary/40 bg-primary/5 p-3 text-left text-sm hover:bg-primary/10">
          <span className="font-medium">{t("«{descrizione}» fa esattamente {remaining}", { descrizione: String(p.info.descrizione ?? ""), remaining: String(money(m.links.remaining) ?? "") })}</span>
          <span className="block text-xs text-muted-foreground">{t("{n} quote registrate in Prima Nota: toccalo per selezionarle tutte.", { n: p.quote.length })}</span>
        </button>
      ))}
      <TendinaRicerca testo={t("Cerca descrizione, riferimento o data…")} etichettaCampo={t("Cerca pagamenti già registrati")} segnaposto={t("Cerca descrizione, riferimento o data…")}
        cerca={search} onCerca={setSearch} caricando={query.isFetching}
        piede={haScelte && <p className="text-xs tabular-nums text-muted-foreground">{t("{n} selezionati", { n: Object.keys(selected).length })} · {money(total)} / {money(m.links.remaining)}</p>}>
        {rows.map((r) => (
          <label
            key={r.id}
            className="flex cursor-pointer items-start gap-2 rounded-md px-2 py-2 hover:bg-muted"
          >
            <Checkbox
              checked={!!selected[r.id]}
              disabled={busy}
              onCheckedChange={(v) => {
                const g = gruppoDi(r.id);
                seleziona(g ? quoteDelGruppo(g.gruppo) : [r], v === true);
              }}
              aria-label={t("Collega {titolo}", { titolo: String(r.titolo ?? "") })}
            />
            <span className="min-w-0 flex-1 text-sm">
              <span className="block break-words font-medium">{r.titolo}</span>
              <span className="text-xs text-muted-foreground">
                {dateItaliane(r.sottotitolo)}
              </span>
              {gruppoDi(r.id) && (
                <span className="block text-xs text-primary">{t("Quota di «{descrizione}»: si collega insieme alle altre", { descrizione: String(gruppoDi(r.id)!.descrizione ?? "") })}</span>
              )}
            </span>
            <span className="shrink-0 text-sm font-semibold">
              {money(r.residuo)}
            </span>
          </label>
        ))}
        {!query.isFetching && !rows.length && !query.isError && (
          <p className="text-sm text-muted-foreground">
            {t("Nessun pagamento disponibile: verifica che sia già registrato in Prima nota e non sia collegato a un’altra prova bancaria.")}
          </p>
        )}
        {altre && <div className="p-2">{altre}</div>}
      </TendinaRicerca>
      {haScelte && (
        <ul className="divide-y rounded-lg border bg-background">
          {Object.values(selected).map((r) => (
            <li key={r.id} className="flex items-center gap-3 px-3 py-2 text-sm">
              <span className="min-w-0 flex-1 font-medium [overflow-wrap:anywhere]">{r.titolo}</span>
              <span className="shrink-0 font-semibold tabular-nums">{money(r.residuo)}</span>
              <Button type="button" size="icon" variant="ghost" className="h-8 w-8 text-muted-foreground" disabled={busy} aria-label={t("Rimuovi {nome}", { nome: String(r.titolo ?? "") })}
                onClick={() => { const g = gruppoDi(r.id); seleziona(g ? quoteDelGruppo(g.gruppo) : [r], false); }}><X className="h-4 w-4" /></Button>
            </li>
          ))}
        </ul>
      )}
      <div className="sticky bottom-0 z-10 flex flex-wrap items-center justify-between gap-3 border-t bg-background py-3">
        <p
          className={`text-sm ${total > m.links.remaining + 0.004 ? "text-destructive" : "text-muted-foreground"}`}
        >{t("Selezionati {selezionati} · disponibili {disponibili}", { selezionati: String(money(total) ?? ""), disponibili: String(money(m.links.remaining) ?? "") })}</p>
        <Button
          disabled={
            busy ||
            !Object.keys(selected).length ||
            total > m.links.remaining + 0.004 ||
            query.isError
          }
          onClick={() => void confirm()}
        >
          {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}{t("Conferma collegamento")}
        </Button>
      </div>
    </div>
  );
}

function Azione({ children, onClick, label }: { children: string; onClick?: () => void; label: string }) {
  return onClick ? (
    <Button variant="link" size="sm" className="h-auto min-h-0 p-0 text-xs" onClick={onClick} aria-label={label}>
      {children}
    </Button>
  ) : null;
}

function Pastiglia({ t, importo, valuta }: { t: BankTarget; importo?: number; valuta: (n: number) => string }) {
  return (
    <span className="inline-flex max-w-full items-center gap-1 rounded-full border px-2 py-0.5 text-xs">
      {t.url ? (
        <Link to={t.url} className="truncate font-medium hover:underline">
          {t.label}
        </Link>
      ) : (
        <span className="truncate font-medium">{t.label}</span>
      )}
      {importo != null && <span className="shrink-0 text-muted-foreground">{valuta(importo)}</span>}
    </span>
  );
}

export function RateIncasso({ company, riconciliazione, visibility = "" }: { company: string; riconciliazione: string; visibility?: string }) {
  const t = useT();
  const [aperto, setAperto] = useState(false);
  const query = useQuery({
    queryKey: ["banca-rate-incasso", company, riconciliazione, visibility],
    enabled: aperto,
    gcTime: 0,
    queryFn: () => bankRpc<{ verificabile: boolean; senza_scadenza?: number; rate: { id: string; data_scadenza: string | null; importo: number }[] }>("banca_rate_incasso", { p_company: company, p_riconciliazione: riconciliazione }),
  });
  return <div className="w-full text-xs">
    <Button type="button" variant="link" size="sm" className="h-auto p-0 text-xs" onClick={() => setAperto(!aperto)} aria-expanded={aperto}>{aperto ? t("Nascondi") : t("Rate")}</Button>
    {aperto && (query.isLoading ? <p>{t("Caricamento…")}</p> : query.isError || !query.data?.verificabile ? <p role="status">{t("Da verificare")}</p> :
      <ul className="mt-1 space-y-1">{query.data.rate.map((rata) => <li key={rata.id}>{rata.data_scadenza ? formatDateIt(rata.data_scadenza) : "—"} · {money(Number(rata.importo))}</li>)}{Number(query.data.senza_scadenza || 0) > 0 && <li>{t("Incasso senza scadenza")} · {money(Number(query.data.senza_scadenza))}</li>}</ul>)}
  </div>;
}

function Nessuno() {
  const t = useT();
  return <span className="text-muted-foreground">{t("Nessuno")}</span>;
}
