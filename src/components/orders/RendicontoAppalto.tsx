import { righeInPerdita } from "@/lib/rendiconti/controlliRighe";
/**
 * RendicontoAppalto — quello che hai fatto, tradotto in quello che devi fatturare.
 * ────────────────────────────────────────────────────────────────────────────
 * Vive nella scheda Finanza di una commessa `order_type='appaltatore_lavoro'`.
 * Una riga = un fatto fatturabile al committente: tre uomini per otto ore,
 * quattro viaggi, 120 m² di posa. Il prezzo NON lo decide questa pagina: lo
 * riscrive il database dalla tariffa del contratto, applicando l'eccezione di
 * cantiere se c'è (trigger `appalto_rendiconto_prepara`). Qui si scelgono la
 * tariffa, la quantità e la data; il resto arriva da sotto.
 *
 * Su una commessa a misura questo è l'unico posto che conosce il valore vero
 * della commessa: `total_amount` lì è una stima.
 *
 * Le righe nascono in BOZZA e l'ufficio le conferma. Dalla Fase 4 arrivano anche
 * da sole: un rapportino di campo approvato diventa una riga (ore × tariffa
 * della qualifica), e i rapportini che NON ci sono riusciti si vedono qui sotto
 * col motivo — un rapportino saltato in silenzio è una giornata non fatturata.
 *
 * Fasi 3 e 4 del Modulo Appaltatori (28/10/2026) — vedi docs/piano-commessa-appalto.md.
 */
import { useMemo, useState } from "react";
import { useTabellaAScelta } from "@/components/tabelle/useTabellaAScelta";
import { SceltaColonne } from "@/components/tabelle/SceltaColonne";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Plus, Pencil, Trash2, Loader2, CheckCircle2, Circle, AlertTriangle,
  Euro, Lock, Tags, Search,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { usePermissions } from "@/hooks/usePermissions";
import { Link } from "react-router-dom";
import { useToast } from "@/hooks/use-toast";
import { logger } from "@/utils/logger";
import { parseDecimalITStrict, formatDecimalIT } from "@/lib/parseDecimalIT";
import { euro } from "@/lib/clienti/schedaCliente";
import { righePerGiorno, tariffaUsabileIl, totaliCommessaAppalto } from "@/lib/appalto/rendiconto";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Table, TableBody, TableCell, TableHeader, TableRow,
} from "@/components/ui/table";
import { QuoteCard } from "@/components/marketing/preventivi/ui/builderUI";
import { SalAppalto } from "@/components/orders/SalAppalto";
import { DaDoveViene } from "@/components/orders/DaDoveViene";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

/* ─── Tipi ─────────────────────────────────────────────────────────── */

interface Riga {
  /** Riga di un rendiconto giornaliero: si modifica solo da Cantiere → Rapportini → Rendiconti (27/11/2026). */
  rendiconto_giornaliero_id?: string | null;
  id: string; data: string; tariffa_id: string | null;
  descrizione: string; unita_misura: string; prezzo_unitario: number;
  quantita: number; maggiorazione_pct: number; importo: number;
  costo_interno: number | null; margine: number | null;
  employee_id: string | null; fase_id: string | null;
  origine: string; extra_contratto: boolean; stato: string; note: string | null;
}

interface TariffaListino {
  id: string; tipo: string; codice: string | null; descrizione: string;
  unita_misura: string; prezzo_unitario: number;
  valido_dal: string | null; valido_al: string | null; attivo: boolean;
  maggiorazione_straordinario_pct: number | null;
  maggiorazione_festivo_pct: number | null;
}

interface Override { id: string; tariffa_id: string; prezzo_unitario: number; nota: string | null }
interface Fase { id: string; name: string | null }
interface Operaio { id: string; nome: string }

interface Props {
  orderId: string;
  contrattoId: string | null;
  committenteId?: string | null;
  modoFatturazione?: "per_commessa" | "mensile_cumulativa" | null;
  valorizzazione: "a_corpo" | "a_misura" | null | undefined;
  tettoImporto: number | null | undefined;
  importoCommessa: number | null | undefined;
  puoModificare: boolean;
  vedeImporti: boolean;
}

const etichettaUnita = (v: string) => ({
  // Lo stesso lavoro scritto in due modi («h» nel listino generale, «ora» in quello del
  // committente) usciva in due modi nella stessa tabella: qui si legge sempre allo stesso modo.
  ora: "ora", ore: "ora", h: "ora", hh: "ora",
  giornata: "giornata", giorni: "giornata", gg: "giornata", uomo_giorno: "uomo/giorno",
  viaggio: "viaggio", km: "km", mq: "m²", m2: "m²", ml: "m", mc: "m³", m3: "m³",
  kg: "kg", cad: "cad", pz: "cad", nr: "cad", corpo: "a corpo",
}[v?.toLowerCase?.() ?? v] ?? v);

const giornoIT = (iso: string) => {
  const [a, m, g] = iso.split("-");
  return g && m && a ? `${g}/${m}/${a.slice(2)}` : iso;
};

/* ─── Componente ───────────────────────────────────────────────────── */

export function RendicontoAppalto({
  orderId, contrattoId, committenteId, modoFatturazione, valorizzazione,
  tettoImporto, importoCommessa, puoModificare, vedeImporti,
}: Props) {
  const tr = useT();
  const { toast } = useToast();
  const queryClient = useQueryClient();

  // Costi e margini hanno due permessi loro, distinti da «Importi delle
  // commesse»: un commerciale può vedere i costi e non i margini.
  const permessi = usePermissions();
  const vedeCosti = permessi.canViewCosts;
  const vedeMargini = permessi.canViewMargins;

  const [form, setForm] = useState<Partial<Riga> | null>(null);
  const [qtaGrezza, setQtaGrezza] = useState("");
  const [prezzoGrezzo, setPrezzoGrezzo] = useState("");
  const [costoGrezzo, setCostoGrezzo] = useState("");
  const [daEliminare, setDaEliminare] = useState<Riga | null>(null);
  const [overrideForm, setOverrideForm] = useState<{ tariffa_id: string; prezzo: string; nota: string } | null>(null);
  const [eccezioniAperte, setEccezioniAperte] = useState(false);
  const [verificaAperta, setVerificaAperta] = useState(false);

  const chiaveRighe = ["appalto-rendiconto", orderId, vedeCosti, vedeMargini];

  const righe = useQuery({
    queryKey: chiaveRighe,
    enabled: vedeImporti,
    queryFn: async (): Promise<Riga[]> => {
      const { data, error } = await (supabase as any)
        .from("appalto_rendiconto_righe_visibili")
        .select("*")
        .eq("order_id", orderId)
        .order("data", { ascending: false })
        .order("created_at", { ascending: false });
      if (error) throw error;
      return (data ?? []) as Riga[];
    },
  });

  const listino = useQuery({
    queryKey: ["appalto-listino-commessa", contrattoId],
    enabled: vedeImporti && !!contrattoId,
    queryFn: async (): Promise<TariffaListino[]> => {
      const { data, error } = await (supabase as any)
        .from("appalto_tariffe")
        .select("id, tipo, codice, descrizione, unita_misura, prezzo_unitario, valido_dal, valido_al, attivo, maggiorazione_straordinario_pct, maggiorazione_festivo_pct")
        .eq("contratto_id", contrattoId)
        .order("ordine", { ascending: true });
      if (error) throw error;
      return (data ?? []) as TariffaListino[];
    },
  });

  const eccezioni = useQuery({
    queryKey: ["appalto-eccezioni", orderId],
    enabled: vedeImporti,
    queryFn: async (): Promise<Override[]> => {
      const { data, error } = await (supabase as any)
        .from("appalto_tariffe_commessa")
        .select("id, tariffa_id, prezzo_unitario, nota")
        .eq("order_id", orderId);
      if (error) throw error;
      return (data ?? []) as Override[];
    },
  });

  const fasi = useQuery({
    queryKey: ["appalto-fasi", orderId],
    queryFn: async (): Promise<Fase[]> => {
      const { data, error } = await supabase
        .from("order_work_phases")
        .select("id, name")
        .eq("order_id", orderId)
        .order("position", { ascending: true });
      if (error) throw error;
      return (data ?? []) as unknown as Fase[];
    },
  });

  const operai = useQuery({
    queryKey: ["appalto-operai-commessa", orderId],
    queryFn: async (): Promise<Operaio[]> => {
      const { data, error } = await supabase
        .from("order_employees")
        .select("employee_id, employees(id, first_name, last_name)")
        .eq("order_id", orderId);
      if (error) throw error;
      type Riga = { employees: { id: string; first_name: string | null; last_name: string | null } | null };
      return ((data ?? []) as unknown as Riga[])
        .map((r) => r.employees)
        .filter((e): e is NonNullable<typeof e> => !!e)
        .map((e) => ({ id: e.id, nome: [e.first_name, e.last_name].filter(Boolean).join(" ") || "Operaio" }));
    },
  });

  const mappaEccezioni = useMemo(
    () => new Map((eccezioni.data ?? []).map((o) => [o.tariffa_id, o])),
    [eccezioni.data],
  );
  const mappaFasi = useMemo(() => new Map((fasi.data ?? []).map((f) => [f.id, f.name ?? tr("Fase")])), [fasi.data, tr]);
  const mappaOperai = useMemo(() => new Map((operai.data ?? []).map((o) => [o.id, o.nome])), [operai.data]);
  const mappaTariffe = useMemo(() => new Map((listino.data ?? []).map((t) => [t.id, t])), [listino.data]);


  const tariffaScelta = form?.tariffa_id ? mappaTariffe.get(form.tariffa_id) ?? null : null;
  const giornoForm = form?.data ?? new Date().toLocaleDateString("en-CA");
  const tariffeDisponibili = useMemo(
    () => (listino.data ?? []).filter((t) => tariffaUsabileIl(t, giornoForm)),
    [listino.data, giornoForm],
  );

  /** L'anteprima dell'importo: le stesse tre regole che applicherà il database. */
  const anteprima = useMemo(() => {
    const q = parseDecimalITStrict(qtaGrezza);
    if (!Number.isFinite(q) || q <= 0) return null;
    const magg = Number(form?.maggiorazione_pct ?? 0);
    const prezzo = tariffaScelta
      ? Number(mappaEccezioni.get(tariffaScelta.id)?.prezzo_unitario ?? tariffaScelta.prezzo_unitario)
      : parseDecimalITStrict(prezzoGrezzo);
    if (!Number.isFinite(prezzo) || prezzo <= 0) return null;
    return { prezzo, importo: Math.round(q * prezzo * (1 + magg / 100) * 100) / 100 };
  }, [qtaGrezza, prezzoGrezzo, form?.maggiorazione_pct, tariffaScelta, mappaEccezioni]);

  const costoNumero = costoGrezzo.trim() ? parseDecimalITStrict(costoGrezzo) : null;
  const quantitaNumero = parseDecimalITStrict(qtaGrezza);
  const prezzoNumero = parseDecimalITStrict(prezzoGrezzo);
  const maggiorazioneNumero = Number(form?.maggiorazione_pct ?? 0);
  const erroreRiga = !Number.isFinite(quantitaNumero) || quantitaNumero <= 0
    ? tr("Inserisci una quantità valida, maggiore di zero.")
    : !form?.tariffa_id && (!form?.descrizione?.trim() || !Number.isFinite(prezzoNumero) || prezzoNumero <= 0)
      ? tr("Compila descrizione e prezzo unitario, maggiore di zero.")
      : costoNumero !== null && (!Number.isFinite(costoNumero) || costoNumero < 0)
        ? tr("Il costo deve essere un numero maggiore o uguale a zero. Lascia vuoto se non lo conosci.")
        : !Number.isFinite(maggiorazioneNumero) || maggiorazioneNumero < -100 || maggiorazioneNumero > 200
          ? tr("La maggiorazione deve essere tra −100 e 200%.") : null;

  /* ── Scritture ── */

  const salva = useMutation({
    mutationFn: async (f: Partial<Riga>) => {
      if (erroreRiga) throw new Error(erroreRiga);
      const riga = {
        order_id: orderId,
        data: f.data || new Date().toLocaleDateString("en-CA"),
        tariffa_id: f.tariffa_id || null,
        // Con una tariffa questi tre li riscrive il trigger dal listino: li
        // mandiamo solo perché sono NOT NULL.
        descrizione: f.tariffa_id ? "—" : (f.descrizione ?? "").trim(),
        unita_misura: f.tariffa_id ? "cad" : (f.unita_misura || "cad"),
        prezzo_unitario: f.tariffa_id ? 0 : parseDecimalITStrict(prezzoGrezzo),
        quantita: parseDecimalITStrict(qtaGrezza),
        maggiorazione_pct: Number(f.maggiorazione_pct ?? 0),
        // Con una riga libera lo mette il trigger a true: qui vale per le righe
        // a listino, dove è una scelta di chi era in cantiere.
        extra_contratto: !!f.extra_contratto,
        employee_id: f.employee_id || null,
        fase_id: f.fase_id || null,
        note: f.note || null,
        /* Il costo si scrive anche sulle righe a listino: era il buco piu'
           grosso del modulo. Il listino dice quanto INCASSI, non quanto ti
           costa, e senza costo il margine resta NULL — cioe' la pagina «quale
           committente mi conviene» non ha niente da dire. Dove la voce e'
           agganciata a una tariffa aziendale il trigger riscrive comunque il
           costo vero dell'azienda: li' questo campo non vince, e va bene cosi'.
           Vuoto = null esplicito, altrimenti svuotarlo non lo cancellerebbe. */
        costo_interno: costoGrezzo.trim() ? parseDecimalITStrict(costoGrezzo) : null,
      };
      if (f.id) {
        const { error } = await (supabase as any).from("appalto_rendiconto_righe").update(riga).eq("id", f.id);
        if (error) throw error;
        return;
      }
      const { error } = await (supabase as any).from("appalto_rendiconto_righe").insert(riga);
      if (error) throw error;
    },
    onSuccess: () => {
      setForm(null); setQtaGrezza(""); setPrezzoGrezzo(""); setCostoGrezzo("");
      queryClient.invalidateQueries({ queryKey: ["appalto-rendiconto"] });
      void queryClient.invalidateQueries({ queryKey: ["hr-commessa-ore"] });
      toast({ title: tr("Riga salvata") });
    },
    onError: (e) => {
      logger.error("rendiconto salva", e);
      toast({ title: tr("Riga non salvata"), description: e instanceof Error ? e.message : tr("Riprova"), variant: "destructive" });
    },
  });

  const cambiaStato = useMutation({
    mutationFn: async ({ id, stato }: { id: string; stato: string }) => {
      const { error } = await (supabase as any).from("appalto_rendiconto_righe").update({ stato }).eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["appalto-rendiconto"] });
      void queryClient.invalidateQueries({ queryKey: ["hr-commessa-ore", orderId] });
    },
    onError: (e) => toast({ title: tr("Stato non cambiato"), description: e instanceof Error ? e.message : tr("Riprova"), variant: "destructive" }),
  });

  const elimina = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await (supabase as any).from("appalto_rendiconto_righe").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      setDaEliminare(null);
      queryClient.invalidateQueries({ queryKey: ["appalto-rendiconto"] });
      void queryClient.invalidateQueries({ queryKey: ["hr-commessa-ore"] });
      toast({ title: tr("Riga eliminata") });
    },
    onError: (e) => toast({ title: tr("Non eliminata"), description: e instanceof Error ? e.message : tr("Riprova"), variant: "destructive" }),
  });

  const salvaEccezione = useMutation({
    mutationFn: async (x: { tariffa_id: string; prezzo: string; nota: string }) => {
      const { error } = await (supabase as any)
        .from("appalto_tariffe_commessa")
        .upsert({
          order_id: orderId, tariffa_id: x.tariffa_id,
          prezzo_unitario: parseDecimalITStrict(x.prezzo), nota: x.nota.trim() || null,
        }, { onConflict: "order_id,tariffa_id" });
      if (error) throw error;
    },
    onSuccess: () => {
      setOverrideForm(null);
      queryClient.invalidateQueries({ queryKey: ["appalto-eccezioni", orderId] });
      toast({ title: tr("Prezzo di cantiere salvato"), description: tr("Vale per le righe nuove, non per quelle già inserite.") });
    },
    onError: (e) => toast({ title: tr("Non salvato"), description: e instanceof Error ? e.message : tr("Riprova"), variant: "destructive" }),
  });

  const togliEccezione = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await (supabase as any).from("appalto_tariffe_commessa").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["appalto-eccezioni", orderId] });
      toast({ title: tr("Torna al prezzo di listino") });
    },
  });

  /* ── Render ── */

  // Colonne a scelta e ordinamento col clic sulla testa, dentro ogni giornata (07/12/2026).
  const tab = useTabellaAScelta<Riga>("rendiconto_appalto", [
    { chiave: "data", titolo: tr("Data"), prima: true, classe: "w-20" },
    { chiave: "voce", titolo: tr("Voce"), valore: (r) => r.descrizione },
    { chiave: "qta", titolo: tr("Q.tà"), valore: (r) => r.quantita, destra: true },
    { chiave: "prezzo", titolo: tr("Prezzo"), valore: (r) => r.prezzo_unitario, destra: true },
    { chiave: "importo", titolo: tr("Importo"), valore: (r) => r.importo, destra: true },
    { chiave: "margine", titolo: tr("Margine"), valore: (r) => (vedeMargini ? r.margine : null), destra: true },
    { chiave: "azioni", titolo: tr("Azioni"), ultima: true, nascosta: true, classe: "w-28" },
  ]);

  if (!vedeImporti) {
    return (
      <QuoteCard title={tr("Rendiconto")} icon={<Euro className="h-4 w-4" />}>
        <p className="flex items-center gap-2 text-sm text-slate-500">
          <Lock className="h-4 w-4 shrink-0" />
          {tr("Il rendiconto sono importi: lo vede chi ha il permesso «Importi delle commesse».")}
        </p>
      </QuoteCard>
    );
  }

  const aMisura = valorizzazione === "a_misura";
  const perdite = righeInPerdita(righe.data ?? [], vedeMargini);
  const contiCompleti = totaliCommessaAppalto(righe.data ?? []);
  const totaleRendicontato = contiCompleti.rendicontato + contiCompleti.inBozza;
  const oltreIlTetto = typeof tettoImporto === "number" && tettoImporto > 0 && totaleRendicontato > tettoImporto;

  return (
    <div className="space-y-4">
      <QuoteCard
        title={tr("Rendiconto")}
        icon={<Euro className="h-4 w-4" />}
        subtitle={aMisura ? tr("Qui sta il valore vero di questa commessa.") : tr("Quello che hai fatto, oltre o dentro l'importo concordato.")}
        action={
          <div className="flex items-center gap-2">
            {/* «Da dove viene»: si apre anche in sola lettura, perché
                verificare non è modificare. */}
            <Button variant="outline" size="sm" onClick={() => setVerificaAperta(true)}>
              <Search className="mr-1.5 h-3.5 w-3.5" /> {tr("Verifica")}
            </Button>
            {puoModificare && (
              <Button size="sm" onClick={() => { setForm({ data: new Date().toLocaleDateString("en-CA"), maggiorazione_pct: 0 }); setQtaGrezza(""); setPrezzoGrezzo(""); setCostoGrezzo(""); }}>
                <Plus className="mr-1.5 h-3.5 w-3.5" /> {tr("Riga")}
              </Button>
            )}
          </div>
        }
      >
        {/* I quattro numeri raccontano TUTTA la commessa (29/11/2026): prima guardavano le sole
            righe ancora da chiudere, così appena il rendiconto partiva per il committente la
            scheda diceva «Confermato 0,00 · Costo — · Margine —» con sotto venti righe a prezzo.
            Il lavoro fatto non sparisce perché è stato mandato: cambia posto, e il riquadro lo
            dice. Le bozze restano fuori — una riga che nessuno ha guardato non è un soldo — e si
            contano nel riquadro accanto. */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Totale
            t={tr("Rendicontato")}
            v={euro(contiCompleti.rendicontato, true)}
            forte
            nota={contiCompleti.chiuso > 0
              ? tr("di cui {importo} nei documenti", { importo: euro(contiCompleti.chiuso, true) })
              : tr("ancora tutto da mandare")}
          />
          <Totale
            t={tr("Da mandare")}
            v={euro(contiCompleti.daRendicontare, true)}
            nota={contiCompleti.inBozza > 0
              ? tr("+ {importo} in bozza, da controllare", { importo: euro(contiCompleti.inBozza, true) })
              : contiCompleti.daRendicontare === 0 && contiCompleti.rendicontato > 0
                ? tr("niente in attesa")
                : undefined}
          />
          {/* Costi e margini non si vedono con il permesso sugli importi: sono
              due permessi loro, e un commerciale può avere l'uno e non l'altro. */}
          <Totale
            t={tr("Costo")}
            v={!vedeCosti ? tr("riservato") : contiCompleti.costo === null ? "—" : euro(contiCompleti.costo, true)}
            nota={!vedeCosti ? tr("serve il permesso «Costi»") : contiCompleti.costo === null ? tr("nessun costo noto") : undefined}
          />
          <Totale
            t={tr("Margine")}
            v={!vedeMargini ? tr("riservato") : contiCompleti.margine === null ? "—" : euro(contiCompleti.margine, true)}
            nota={
              !vedeMargini
                ? tr("serve il permesso «Margini»")
                : contiCompleti.margine === null
                  ? ((righe.data ?? []).length === 0 ? tr("nessuna riga") : tr("nessun costo noto"))
                  // La percentuale sul ricavo di cui si conosce il costo: sul
                  // rendicontato intero uscirebbe più bassa del vero.
                  : contiCompleti.marginePct !== null
                    ? `${formatDecimalIT(contiCompleti.marginePct, { minDecimals: 0, maxDecimals: 1 })} %`
                    : undefined
            }
          />
        </div>

        {perdite.length > 0 && (
          <details className="mt-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-950">
            <summary className="cursor-pointer font-medium">{tr("Margine negativo")} ({perdite.length})</summary>
            {perdite.map(r => <div key={r.id} className="flex justify-between gap-3 py-1 text-xs">
              <span>{r.descrizione} · {r.stato === "bozza" ? tr("Bozza") : r.data}</span>
              <span className="whitespace-nowrap tabular-nums">{euro(Number(r.margine), true)}</span>
            </div>)}
          </details>
        )}
        {vedeMargini && contiCompleti.righeSenzaCosto > 0 && contiCompleti.margine !== null && (
          <p className="mt-2 text-xs text-muted-foreground">
            {tr("Il margine copre solo le righe di cui si conosce il costo:")}{" "}
            {tr(contiCompleti.righeSenzaCosto === 1 ? "{n} riga non lo ha." : "{n} righe non lo hanno.", { n: contiCompleti.righeSenzaCosto })}
          </p>
        )}

        {oltreIlTetto && (
          <Alert variant="destructive" className="mt-3">
            <AlertTriangle className="h-4 w-4" />
            <AlertDescription className="text-xs">
              {tr("Rendicontato {rendicontato} su un tetto concordato di {tetto}.", { rendicontato: euro(totaleRendicontato, true), tetto: euro(tettoImporto!, true) })}{" "}
              {tr("Oltre il tetto il committente può rifiutare: va rinegoziato prima di fatturare.")}
            </AlertDescription>
          </Alert>
        )}

        {aMisura && typeof importoCommessa === "number" && importoCommessa > 0 && (
          <p className="mt-2 text-xs text-muted-foreground">
            {tr("Stima iniziale {stima} · rendicontato finora {rendicontato}.", { stima: euro(importoCommessa, true), rendicontato: euro(totaleRendicontato, true) })}
          </p>
        )}

        {contiCompleti.extra > 0 && (
          <p className="mt-2 text-xs text-amber-700">
            {tr("Di cui {importo} fuori contratto: sono le righe che si discutono a fine lavori.", { importo: euro(contiCompleti.extra, true) })}
          </p>
        )}

        {/* Le righe */}
        <div className="mt-4">
          {righe.isLoading ? (
            <Skeleton className="h-24 w-full" />
          ) : (righe.data ?? []).length === 0 ? (
            <p className="text-sm text-slate-500">
              {contrattoId
                ? tr("Nessuna riga. Aggiungi quello che hai fatto: le giornate, i viaggi, le misure.")
                : tr("Questa commessa non ha un contratto agganciato, quindi non ha un listino da cui prendere i prezzi. Puoi comunque inserire righe libere, che nascono fuori contratto.")}
            </p>
          ) : (
            <div className="overflow-x-auto">
              <div className="flex justify-end pb-2"><SceltaColonne colonne={tab.scelta} compatto /></div>
              <Table>
                <TableHeader>
                  <TableRow>
                    {tab.teste("h-12 px-4 align-middle font-medium text-muted-foreground")}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {/* Una giornata alla volta, con la sua somma in testa (29/11/2026): prima la
                      data si ripeteva su ogni riga e il totale del giorno — la prima cosa che si
                      cerca quando chiama il committente — non c'era. */}
                  {righePerGiorno(righe.data ?? []).flatMap((g) => [
                    <TableRow key={`giorno-${g.giorno}`} className="border-b-0 bg-slate-50/70 hover:bg-slate-50/70">
                      <TableCell colSpan={Math.max(1, tab.quante - 2)} className="py-1.5 text-xs font-semibold text-slate-700">
                        {giornoIT(g.giorno)}
                        <span className="ml-2 font-normal text-slate-500">
                          {tr(g.quante === 1 ? "{n} voce" : "{n} voci", { n: g.quante })}
                        </span>
                      </TableCell>
                      <TableCell colSpan={2} className="py-1.5 text-right text-xs font-semibold tabular-nums text-slate-700">
                        {euro(g.totale, true)}
                      </TableCell>
                    </TableRow>,
                    ...tab.ordina(g.righe).map((r) => (
                    <TableRow key={r.id} className={cn(r.stato === "bozza" && "bg-amber-50/40")}>
                      {/* La data è già nell'intestazione del giorno: qui resta lo spazio alla voce. */}
                      {tab.celle({
                        data: (
                      <TableCell />
                        ),
                        voce: (
                      <TableCell>
                        <span className="font-medium">{r.descrizione}</span>
                        {/* Sotto il nome solo quello che aggiunge qualcosa: il nome dell'operaio
                            ripetuto sotto sé stesso era rumore (29/11/2026). */}
                        {(() => {
                          const operaio = r.employee_id ? mappaOperai.get(r.employee_id) : null;
                          const sotto = [
                            r.fase_id ? mappaFasi.get(r.fase_id) : null,
                            operaio && operaio !== r.descrizione ? operaio : null,
                            r.maggiorazione_pct ? `+${formatDecimalIT(r.maggiorazione_pct, { minDecimals: 0 })}% ${tr("straord.")}` : null,
                            r.origine !== "manuale" ? r.origine : null,
                          ].filter(Boolean).join(" · ");
                          return sotto ? <span className="block text-xs text-slate-500">{sotto}</span> : null;
                        })()}
                        {r.extra_contratto && <Badge variant="outline" className="mt-1 text-[10px]">{tr("fuori contratto")}</Badge>}
                      </TableCell>
                        ),
                        qta: (
                      <TableCell className="text-right tabular-nums">
                        {formatDecimalIT(r.quantita, { minDecimals: 0, maxDecimals: 2 })}
                        <span className="ml-1 text-xs text-slate-500">{tr(etichettaUnita(r.unita_misura))}</span>
                      </TableCell>
                        ),
                        prezzo: (
                      <TableCell className="text-right tabular-nums">{euro(r.prezzo_unitario, true)}</TableCell>
                        ),
                        importo: (
                      <TableCell className="text-right font-semibold tabular-nums">{euro(r.importo, true)}</TableCell>
                        ),
                        margine: (
                      <TableCell className="text-right tabular-nums text-slate-600">
                        {!vedeMargini
                          ? <span className="text-slate-400">{tr("riservato")}</span>
                          : r.margine === null ? <span className="text-slate-400">—</span> : euro(r.margine, true)}
                      </TableCell>
                        ),
                        azioni: (
                      <TableCell>
                        <div className="flex items-center justify-end gap-1">
                          {puoModificare && r.stato !== "in_sal" && !r.rendiconto_giornaliero_id ? (
                            <Button
                              variant="ghost" size="icon"
                              aria-label={r.stato === "confermata" ? tr("Riporta in bozza") : tr("Conferma la riga")}
                              onClick={() => cambiaStato.mutate({ id: r.id, stato: r.stato === "confermata" ? "bozza" : "confermata" })}
                            >
                              {r.stato === "confermata"
                                ? <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                                : <Circle className="h-4 w-4 text-slate-300" />}
                            </Button>
                          ) : (
                            (r.stato === "confermata" || r.stato === "in_sal") &&
                              <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                          )}
                          {puoModificare && r.stato === "in_sal" && (
                            <span title={tr("È in un rendiconto al committente: si libera solo annullando una bozza")}>
                              <Lock className="h-3.5 w-3.5 text-slate-400" />
                            </span>
                          )}
                          {puoModificare && r.rendiconto_giornaliero_id && r.stato !== "in_sal" && (
                            <span title={tr("Fa parte di un rendiconto giornaliero: si modifica da Cantiere → Rendiconti")}>
                              <Lock className="h-3.5 w-3.5 text-slate-400" />
                            </span>
                          )}
                          {puoModificare && r.stato !== "in_sal" && !r.rendiconto_giornaliero_id && (
                            <>
                              <Button variant="ghost" size="icon" aria-label={tr("Modifica la riga")}
                                onClick={() => {
                                  setForm(r);
                                  setQtaGrezza(formatDecimalIT(r.quantita, { minDecimals: 0, maxDecimals: 2 }));
                                  setPrezzoGrezzo(formatDecimalIT(r.prezzo_unitario));
                                  setCostoGrezzo(r.costo_interno === null ? "" : formatDecimalIT(r.costo_interno));
                                }}>
                                <Pencil className="h-3.5 w-3.5" />
                              </Button>
                              <Button variant="ghost" size="icon" aria-label={tr("Elimina la riga")} onClick={() => setDaEliminare(r)}>
                                <Trash2 className="h-3.5 w-3.5 text-destructive" />
                              </Button>
                            </>
                          )}
                        </div>
                      </TableCell>
                        ),
                      })}
                    </TableRow>
                    )),
                  ])}
                </TableBody>
              </Table>
            </div>
          )}
        </div>
      </QuoteCard>

      {/* Dal 27/11/2026 il rapportino non scrive più nel rendiconto: il foglio per il committente è il
          rendiconto giornaliero (Cantiere → Rendiconti), e i confermati finiscono qui sopra. */}
      <p className="text-xs text-muted-foreground">
        {tr("Le righe di ogni giorno si scrivono in")}{" "}
        <Link className="font-medium underline underline-offset-2" to="?tab=cantiere&vista_cantiere=diario&sezione=rendiconti">{tr("Cantiere → Rendiconti")}</Link>
        {". "}{tr("Quelli confermati entrano in questo rendiconto.")}
      </p>

      {/* Eccezioni di prezzo di questo cantiere */}
      {contrattoId && (
        <QuoteCard
          title={tr("Prezzi diversi su questo cantiere")}
          icon={<Tags className="h-4 w-4" />}
          action={
            <Button variant="outline" size="sm" onClick={() => setEccezioniAperte((v) => !v)}>
              {eccezioniAperte ? tr("Chiudi") : `${tr("Apri")}${(eccezioni.data ?? []).length > 0 ? ` (${(eccezioni.data ?? []).length})` : ""}`}
            </Button>
          }
        >
          {!eccezioniAperte ? (
            <p className="text-sm text-slate-500">
              {(eccezioni.data ?? []).length === 0
                ? tr("Nessuna: si usa il listino del contratto.")
                : tr((eccezioni.data ?? []).length === 1 ? "{n} tariffa con un prezzo diverso solo qui." : "{n} tariffe con un prezzo diverso solo qui.", { n: (eccezioni.data ?? []).length })}
            </p>
          ) : (
            <div className="space-y-3">
              <p className="text-xs text-muted-foreground">
                {tr("«Su questo lavoro il trasporto me lo paga 80». Vale solo per questa commessa e solo per le righe che inserirai da adesso: quelle già scritte tengono il prezzo che avevano.")}
              </p>
              {(eccezioni.data ?? []).map((o) => {
                const t = mappaTariffe.get(o.tariffa_id);
                return (
                  <div key={o.id} className="flex items-center justify-between gap-3 rounded-lg border p-2.5">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium">{t?.descrizione ?? tr("Tariffa")}</p>
                      <p className="text-xs text-slate-500">
                        {tr("Listino {prezzo} → qui", { prezzo: t ? euro(t.prezzo_unitario, true) : "—" })}{" "}
                        <strong>{euro(o.prezzo_unitario, true)}</strong>
                        {o.nota ? ` · ${o.nota}` : ""}
                      </p>
                    </div>
                    {puoModificare && (
                      <Button variant="ghost" size="icon" aria-label={tr("Torna al prezzo di listino")} onClick={() => togliEccezione.mutate(o.id)}>
                        <Trash2 className="h-3.5 w-3.5 text-destructive" />
                      </Button>
                    )}
                  </div>
                );
              })}
              {puoModificare && (
                <Button variant="outline" size="sm" onClick={() => setOverrideForm({ tariffa_id: "", prezzo: "", nota: "" })}>
                  <Plus className="mr-1.5 h-3.5 w-3.5" /> {tr("Prezzo diverso")}
                </Button>
              )}
            </div>
          )}
        </QuoteCard>
      )}

      {/* I rendiconti al committente: è qui che le righe confermate diventano
          un documento, e da quel momento si congelano. */}
      <SalAppalto
        committenteId={committenteId ?? null}
        orderId={orderId}
        modoFatturazione={modoFatturazione}
        puoModificare={puoModificare}
        vedeImporti={vedeImporti}
      />

      {/* Il pannello di verifica: le giornate che hanno prodotto questo
          rendiconto, col confronto col listino. */}
      <DaDoveViene
        orderId={orderId}
        open={verificaAperta}
        onOpenChange={setVerificaAperta}
        puoModificare={puoModificare}
        vedeCosti={vedeCosti}
      />

      {/* ─── Dialogo riga ─── */}
      <Dialog open={!!form} onOpenChange={(o) => !o && setForm(null)}>
        <DialogContent ampiezza="modulo" struttura="scorrevole">
          <DialogHeader>
            <DialogTitle>{form?.id ? tr("Modifica riga") : tr("Nuova riga di rendiconto")}</DialogTitle>
            <DialogDescription>
              {tr("Il prezzo lo prende il sistema dal listino del contratto, con l'eventuale prezzo di questo cantiere.")}
            </DialogDescription>
          </DialogHeader>
          {form && (
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <Label htmlFor="r-data">{tr("Giorno")}</Label>
                <Input id="r-data" type="date" value={form.data ?? ""} onChange={(e) => setForm({ ...form, data: e.target.value })} />
              </div>
              <div>
                <Label htmlFor="r-qta">{tr("Quantità")}</Label>
                <Input id="r-qta" inputMode="decimal" value={qtaGrezza}
                  onChange={(e) => setQtaGrezza(e.target.value)}
                  onBlur={() => { const v = parseDecimalITStrict(qtaGrezza); if (Number.isFinite(v) && v > 0) setQtaGrezza(formatDecimalIT(v, { minDecimals: 0, maxDecimals: 2 })); }}
                  placeholder="3" />
              </div>
              <div className="sm:col-span-2">
                <Label htmlFor="r-tariffa">{tr("Voce di listino")}</Label>
                <Select
                  value={form.tariffa_id ?? "libera"}
                  onValueChange={(v) => setForm({ ...form, tariffa_id: v === "libera" ? null : v })}
                >
                  <SelectTrigger id="r-tariffa"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {tariffeDisponibili.map((t) => {
                      const ecc = mappaEccezioni.get(t.id);
                      return (
                        <SelectItem key={t.id} value={t.id}>
                          {t.descrizione} · {euro(ecc?.prezzo_unitario ?? t.prezzo_unitario, true)}/{tr(etichettaUnita(t.unita_misura))}
                          {ecc ? ` (${tr("prezzo di questo cantiere")})` : ""}
                        </SelectItem>
                      );
                    })}
                    <SelectItem value="libera">{tr("Riga libera — fuori contratto")}</SelectItem>
                  </SelectContent>
                </Select>
                {!contrattoId && (
                  <p className="mt-1 text-[11px] text-amber-700">
                    {tr("Senza contratto agganciato si possono scrivere solo righe libere.")}
                  </p>
                )}
                {contrattoId && tariffeDisponibili.length === 0 && (
                  <p className="mt-1 text-[11px] text-amber-700">
                    {tr("Nessuna tariffa del listino è in vigore il giorno scelto.")}
                  </p>
                )}
              </div>

              {/* Riga libera: descrizione, unità e prezzo li scrive chi inserisce. */}
              {!form.tariffa_id && (
                <>
                  <div className="sm:col-span-2">
                    <Label htmlFor="r-desc">{tr("Descrizione")}</Label>
                    <Input id="r-desc" value={form.descrizione ?? ""} onChange={(e) => setForm({ ...form, descrizione: e.target.value })}
                      placeholder={tr("Smaltimento non previsto")} />
                  </div>
                  <div>
                    <Label htmlFor="r-um">{tr("Unità")}</Label>
                    <Input id="r-um" value={form.unita_misura ?? "cad"} onChange={(e) => setForm({ ...form, unita_misura: e.target.value })} />
                  </div>
                  <div>
                    <Label htmlFor="r-prezzo">{tr("Prezzo unitario")}</Label>
                    <Input id="r-prezzo" inputMode="decimal" value={prezzoGrezzo}
                      onChange={(e) => setPrezzoGrezzo(e.target.value)}
                      onBlur={() => { const v = parseDecimalITStrict(prezzoGrezzo); if (Number.isFinite(v) && v > 0) setPrezzoGrezzo(formatDecimalIT(v)); }}
                      placeholder="50,00" />
                  </div>
                </>
              )}

              {/* Il costo vale per TUTTE le righe, non solo per quelle libere:
                  il listino e' il prezzo del committente, il costo e' tuo. */}
              <div className="sm:col-span-2">
                <Label htmlFor="r-costo">{tr("Costo tuo (facoltativo)")}</Label>
                <Input id="r-costo" inputMode="decimal" value={costoGrezzo}
                  onChange={(e) => setCostoGrezzo(e.target.value)}
                  onBlur={() => { const v = parseDecimalITStrict(costoGrezzo); if (Number.isFinite(v) && v >= 0) setCostoGrezzo(formatDecimalIT(v)); }}
                  placeholder="0,00" />
                <p className="mt-1 text-[11px] text-muted-foreground">
                  {tr("Quanto ti costa questa riga in tutto, non al pezzo.")}{" "}
                  {tr("Senza costo il margine resta vuoto, invece di sembrare pari all'incasso.")}
                  {form.tariffa_id ? ` ${tr("Se la voce è agganciata a una tariffa aziendale, vale il costo di quella.")}` : ""}
                </p>
              </div>

              <div>
                <Label htmlFor="r-magg">{tr("Maggiorazione %")}</Label>
                <Input id="r-magg" type="number" step="0.01" min={-100} max={200}
                  value={form.maggiorazione_pct ?? 0}
                  onChange={(e) => setForm({ ...form, maggiorazione_pct: Number(e.target.value) })} />
                {tariffaScelta?.maggiorazione_straordinario_pct != null && (
                  <p className="mt-1 text-[11px] text-muted-foreground">
                    {tr("Straordinario su questa voce: +{pct} %", { pct: formatDecimalIT(tariffaScelta.maggiorazione_straordinario_pct, { minDecimals: 0 }) })}
                  </p>
                )}
              </div>
              {/* Un lavoro pagato a listino può comunque essere fuori
                  dall'accordo: lo smaltimento che nessuno aveva previsto si
                  paga con la giornata uomo del contratto, ma non era ordinato —
                  ed è la riga che si discute a fine lavori. */}
              {form.tariffa_id && (
                <div className="flex items-center justify-between rounded-lg border p-3 sm:col-span-2">
                  <div className="min-w-0 pr-3">
                    <Label className="cursor-pointer">{tr("Fuori contratto")}</Label>
                    <p className="text-xs text-slate-500">
                      {tr("Il prezzo resta quello del listino, ma la riga si vede a parte: è lavoro che il committente non aveva ordinato.")}
                    </p>
                  </div>
                  <Switch checked={!!form.extra_contratto}
                    onCheckedChange={(v) => setForm({ ...form, extra_contratto: v })} />
                </div>
              )}

              <div>
                <Label htmlFor="r-fase">{tr("Fase")}</Label>
                <Select value={form.fase_id ?? "nessuna"} onValueChange={(v) => setForm({ ...form, fase_id: v === "nessuna" ? null : v })}>
                  <SelectTrigger id="r-fase"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="nessuna">{tr("Nessuna")}</SelectItem>
                    {(fasi.data ?? []).map((f) => <SelectItem key={f.id} value={f.id}>{f.name ?? tr("Fase")}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="sm:col-span-2">
                <Label htmlFor="r-operaio">{tr("Chi ha lavorato")}</Label>
                <Select value={form.employee_id ?? "nessuno"} onValueChange={(v) => setForm({ ...form, employee_id: v === "nessuno" ? null : v })}>
                  <SelectTrigger id="r-operaio"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="nessuno">{tr("Non specificato")}</SelectItem>
                    {(operai.data ?? []).map((o) => <SelectItem key={o.id} value={o.id}>{o.nome}</SelectItem>)}
                  </SelectContent>
                </Select>
                {(operai.data ?? []).length === 0 && (
                  <p className="mt-1 text-[11px] text-muted-foreground">
                    {tr("Nessun operaio assegnato a questa commessa: si assegnano dalla scheda Cantiere.")}
                  </p>
                )}
              </div>
              <div className="sm:col-span-2">
                <Label htmlFor="r-note">{tr("Note")}</Label>
                <Textarea id="r-note" rows={2} value={form.note ?? ""} onChange={(e) => setForm({ ...form, note: e.target.value })} />
              </div>

              {erroreRiga && <p role="alert" className="sm:col-span-2 text-sm text-destructive">{erroreRiga}</p>}
              {anteprima && (
                <div className="sm:col-span-2 rounded-lg border bg-slate-50 p-3 text-sm">
                  <span className="text-slate-500">{tr("Importo della riga:")} </span>
                  <strong className="tabular-nums">{euro(anteprima.importo, true)}</strong>
                  <span className="text-xs text-slate-500">
                    {" "}({formatDecimalIT(parseDecimalITStrict(qtaGrezza), { minDecimals: 0, maxDecimals: 2 })} × {euro(anteprima.prezzo, true)}
                    {Number(form.maggiorazione_pct ?? 0) !== 0 ? ` + ${formatDecimalIT(Number(form.maggiorazione_pct), { minDecimals: 0 })}%` : ""})
                  </span>
                </div>
              )}
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setForm(null)}>{tr("Annulla")}</Button>
            <Button
              disabled={
                salva.isPending
                || !!erroreRiga
              }
              onClick={() => form && salva.mutate(form)}
            >
              {salva.isPending && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
              {tr("Salva")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ─── Dialogo prezzo di cantiere ─── */}
      <Dialog open={!!overrideForm} onOpenChange={(o) => !o && setOverrideForm(null)}>
        <DialogContent ampiezza="modulo" struttura="scorrevole">
          <DialogHeader>
            <DialogTitle>{tr("Prezzo diverso su questo cantiere")}</DialogTitle>
            <DialogDescription>{tr("Il listino del contratto non cambia: cambia solo qui.")}</DialogDescription>
          </DialogHeader>
          {overrideForm && (
            <div className="space-y-3">
              <div>
                <Label htmlFor="o-tariffa">{tr("Tariffa")}</Label>
                <Select value={overrideForm.tariffa_id} onValueChange={(v) => setOverrideForm({ ...overrideForm, tariffa_id: v })}>
                  <SelectTrigger id="o-tariffa"><SelectValue placeholder={tr("Scegli la tariffa")} /></SelectTrigger>
                  <SelectContent>
                    {/* Solo le voci in uso: dopo una sostituzione del listino i nomi comparirebbero doppi. */}
                    {(listino.data ?? []).filter((t) => t.attivo).map((t) => (
                      <SelectItem key={t.id} value={t.id}>
                        {t.descrizione} · {tr("listino {prezzo}", { prezzo: euro(t.prezzo_unitario, true) })}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label htmlFor="o-prezzo">{tr("Prezzo su questo cantiere")}</Label>
                <Input id="o-prezzo" inputMode="decimal" value={overrideForm.prezzo}
                  onChange={(e) => setOverrideForm({ ...overrideForm, prezzo: e.target.value })}
                  onBlur={() => { const v = parseDecimalITStrict(overrideForm.prezzo); if (Number.isFinite(v) && v > 0) setOverrideForm({ ...overrideForm, prezzo: formatDecimalIT(v) }); }}
                  placeholder="80,00" />
              </div>
              <div>
                <Label htmlFor="o-nota">{tr("Perché")}</Label>
                <Input id="o-nota" value={overrideForm.nota} onChange={(e) => setOverrideForm({ ...overrideForm, nota: e.target.value })}
                  placeholder={tr("Concordato col capocantiere il 12/10")} />
              </div>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setOverrideForm(null)}>{tr("Annulla")}</Button>
            <Button
              disabled={!overrideForm?.tariffa_id || !(parseDecimalITStrict(overrideForm?.prezzo ?? "") > 0) || salvaEccezione.isPending}
              onClick={() => overrideForm && salvaEccezione.mutate(overrideForm)}
            >
              {salvaEccezione.isPending && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
              {tr("Salva")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ─── Conferma eliminazione ─── */}
      <AlertDialog open={!!daEliminare} onOpenChange={(o) => !o && setDaEliminare(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{tr("Eliminare questa riga?")}</AlertDialogTitle>
            <AlertDialogDescription>
              {daEliminare && tr("{descrizione} — {importo} del {giorno}.", { descrizione: daEliminare.descrizione, importo: euro(daEliminare.importo, true), giorno: giornoIT(daEliminare.data) })}
              {daEliminare?.stato === "confermata" && ` ${tr("La riga era confermata.")}`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tr("Annulla")}</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => daEliminare && elimina.mutate(daEliminare.id)}
            >
              {tr("Elimina")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function Totale({ t, v, nota, forte }: { t: string; v: string; nota?: string; forte?: boolean }) {
  return (
    <div className="rounded-lg border bg-white p-2.5">
      <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">{t}</p>
      <p className={cn("tabular-nums", forte ? "text-lg font-bold text-slate-900" : "text-sm font-semibold text-slate-800")}>{v}</p>
      {nota && <p className="text-[11px] text-slate-500">{nota}</p>}
    </div>
  );
}

export default RendicontoAppalto;
