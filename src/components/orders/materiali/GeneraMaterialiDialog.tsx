/**
 * «Genera materiali dal computo e dalle tavole»: anteprima prima di salvare.
 * Mostra cosa entra (per fase), cosa è escluso e perché, gli avvisi e le voci
 * che non sanno ancora diventare materiali (con la proposta dell'AI). Il
 * capitolo del computo va nella fase proposta; l'utente la cambia o fa creare
 * la fase. Salvando, i materiali diventano righe della commessa «da ordinare».
 *
 * Dal 31/10/2026 il computo si carica da qui: la scheda «Computo metrico» fra
 * i materiali non c'è più. Senza computo il popup chiede il file, lo legge e
 * passa all'anteprima; il computo completo (libretto, lavoro pubblico,
 * contabilità) si apre da «Apri il computo».
 *
 * Dal 14/11/2026 il file si legge con la finestra di «Importa voci»
 * (ImportaVociDialog, la stessa del computo: trascinamento, formati, lettura
 * a fasi, revisione delle voci). Confermate le voci, diventano il computo
 * della commessa (useSalvaComputoImportato: lo stesso file una seconda volta
 * riusa quello già caricato) e qui si vedono i materiali proposti, ciascuno
 * con la voce da cui viene, la fonte, la sicurezza e l'articolo o il listino
 * dell'azienda a cui è collegato. Le proposte dell'AI da approvare restano
 * spente finché non le si accende.
 */
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Check, FileText, Loader2, Sparkles, Upload } from "lucide-react";
import { cn } from "@/lib/utils";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";
import { formatCurrency } from "@/lib/formatters";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";
import { computoInLettura, computoLetto, useComputiCommessa, useRiprovaLetturaComputo, useSalvaComputoImportato, useVociComputo } from "@/hooks/useComputoCommessa";
import { useBomAuthorization } from "@/hooks/useBomAuthorization";
import { bomCommand,bomDecompositions } from "@/lib/authorization/bomCommands";
import { usePermissions } from "@/hooks/usePermissions";
import { ImportaVociDialog } from "@/components/computo/ImportaVociDialog";
import { chiaviMateriali } from "@/hooks/useMaterialiPerFase";
import { generaDistinta, type ConteggioConfermato, type Scomposizione } from "@/lib/distinta/generaDistinta";
import { catalogoComeScomposizioni } from "@/lib/distinta/scomposizioniStandard";
import { proposteAiUnaPerCodice } from "@/lib/distinta/proposteAiUnaPerCodice";
import {
  aliasDaRicordare, articoloDaMateriale, collegaMateriali, prezzoRiga, rigaDaSalvare,
  type AliasMateriale, type ArticoloCatalogo, type DatiCatalogo, type MaterialeCollegato, type MaterialeGiaUsato, type SceltaArticolo, type VoceMagazzino,
} from "@/lib/distinta/collegaArticoli";
import { MaterialiProposti } from "./MaterialiProposti";
import { VociComputoEditor } from "./VociComputoEditor";
import { PianoAcquistiComputo } from "./PianoAcquistiComputo";
import { pianoAcquisti } from "@/lib/distinta/pianoAcquisti";
import { usePianoAcquistiComputo } from "@/hooks/usePianoAcquistiComputo";
import { computoDelPreventivo } from "@/lib/distinta/computoDelPreventivo";
import { controllaComputo, importoInGioco, voceDaCommessa } from "@/lib/computo/controlloComputo";
import { ETICHETTA_SERVIZIO, serviziDelComputo } from "@/lib/distinta/serviziComputo";
import { ETICHETTA_NATURA, interpretaComputo } from "@/lib/distinta/interpretaVoce";
import { confrontaRevisione } from "@/lib/distinta/revisioneComputo";
import { mezziPerNolo } from "@/lib/distinta/mezziPerNolo";
import { archivioRisorseComputo } from "@/hooks/usePianoRisorseComputo";
import { leggiRettificheFabbisogno, salvaRettificheFabbisogno } from "@/lib/distinta/salvaRettificheFabbisogno";
import { applicaCorrezioniFabbisogno, improntaOriginiFabbisogno, type CorrezioneFabbisogno } from "@/lib/distinta/rettificheFabbisogno";
import { cancellaSospeso, leggiCorrezioneFabbisogno, chiaveSospeso, depositoLocale, leggiSospeso, scriviSospeso } from "@/lib/distinta/scelteInSospeso";
import { useMezziPerNolo } from "@/hooks/useMezziPerNolo";
import { avvisiCosto as calcolaAvvisiCosto, type VoceConImporto } from "@/lib/distinta/controlloCostiVoci";
import { capitoloVoce, faseDaTesto, fasiDaCreare, propostaFasi } from "@/lib/distinta/fasiMateriali";
import { eNonLavoro } from "@/lib/computo/vociNonLavori";
import { sceltePerRicordare, testoRicordi, type SceltePerRicordare } from "@/lib/distinta/ricordaScelte";
import { capitoliIncerti, fondiProposte, leggiSuggerimentiFase, VALORE_NUOVA, VALORE_SENZA, type SuggerimentoFase } from "@/lib/distinta/faseProposta";

const OrderComputoTab = lazy(() => import("@/components/computo/commessa/OrderComputoTab"));

const NUOVA = VALORE_NUOVA;
const SENZA = VALORE_SENZA;

/** Le scomposizioni attive dell'azienda e, a parte, quelle proposte dall'AI e non ancora approvate. */
async function caricaScomposizioni(companyId: string,finiteApproval=false): Promise<{ attive: Scomposizione[]; proposteAI: Scomposizione[] }> {
  const { data, error } = finiteApproval?{data:await bomDecompositions(companyId),error:null as {message:string}|null}:await supabase
    .from("scomposizioni_voce")
    .select("id, created_at, nome, codice_prezzario, codice_standard, parole_chiave, unita_misura, categoria, attiva, origine, componenti:scomposizioni_voce_componenti(descrizione, specifiche, unita_misura, quantita_per_unita, sfrido_percentuale, categoria, article_template_id, supplier_id, ordine)")
    .eq("company_id", companyId)
    .or("attiva.eq.true,origine.eq.ai");
  if (error) throw error;
  const tutte = (data ?? []).map((s) => ({
    ...s,
    componenti: [...((s as { componenti?: { ordine: number }[] }).componenti ?? [])].sort((a, b) => a.ordine - b.ordine),
  })) as unknown as (Scomposizione & { origine?: string | null })[];
  const spente = tutte.filter((s) => !s.attiva && s.origine === "ai");
  return { attive: tutte.filter((s) => s.attiva), proposteAI: proposteAiUnaPerCodice(spente) };
}

/**
 * Scrive le scelte da ricordare (14/11/2026): proposte dell'AI approvate, scomposizioni
 * della libreria senza i materiali tolti. Se l'azienda ha già quella scomposizione
 * standard (importata e non approvata), si aggiorna quella: il codice è unico per azienda.
 */
async function ricordaScelte(companyId: string, r: SceltePerRicordare, alias: AliasMateriale[] = [], approval?: {allowed:boolean;explicit:boolean}): Promise<number> {
  let fatte = 0;
  if (alias.length) {
    const { error } = await supabase.from("product_aliases").insert(alias.map((a) => ({
      // alias_normalized lo calcola il database (colonna generata).
      company_id: companyId, alias_text: a.alias_text,
      article_template_id: a.article_template_id, learned_from: "voce_computo", confidence: 0.9,
    })));
    if (error) throw error;
    fatte += alias.length;
  }
  if (r.approvaAI.length) {
    if (approval && !approval.allowed) throw Error("Approvazione della scomposizione non autorizzata.");
    if (approval?.explicit) {
      const {data,error}=await supabase.from("scomposizioni_voce").select("id,updated_at").eq("company_id",companyId).in("id",r.approvaAI.map(a=>a.id));
      if(error)throw error;
      if(data?.length!==r.approvaAI.length)throw Error("Proposte cambiate. Rileggi prima di procedere.");
      for(const proposal of data)await bomCommand("decomposition",proposal.id,"approva",proposal.updated_at);
    } else {
    const { error } = await supabase.from("scomposizioni_voce").update({ attiva: true })
      .eq("company_id", companyId).in("id", r.approvaAI.map((a) => a.id));
    if (error) throw error;
    }
    fatte += r.approvaAI.length;
  }
  for (const l of r.libreria) {
    const s = l.standard;
    const testata = {
      company_id: companyId, nome: s.nome, codice_standard: s.id, parole_chiave: s.parole_chiave ?? [],
      unita_misura: s.unita_misura ?? null, categoria: s.categoria ?? null, attiva: true,
      note: `Dalla libreria standard, senza ${l.tolti.join(", ")}: scelta in «Genera dal computo» il ${new Date().toLocaleDateString("it-IT")}.`,
    };
    const { data: gia, error: errGia } = await supabase.from("scomposizioni_voce").select("id")
      .eq("company_id", companyId).eq("codice_standard", s.id).limit(1);
    if (errGia) throw errGia;
    let id = gia?.[0]?.id as string | undefined;
    if (id) {
      const { error } = await supabase.from("scomposizioni_voce").update(testata).eq("id", id);
      if (error) throw error;
      const { error: e2 } = await supabase.from("scomposizioni_voce_componenti").delete().eq("scomposizione_id", id);
      if (e2) throw e2;
    } else {
      const { data, error } = await supabase.from("scomposizioni_voce").insert({ ...testata, origine: "manuale" }).select("id").single();
      if (error) throw error;
      id = data.id;
    }
    const { error: e3 } = await supabase.from("scomposizioni_voce_componenti").insert(l.tenuti.map((c, i) => ({
      scomposizione_id: id!, company_id: companyId, ordine: i, descrizione: c.descrizione, specifiche: c.specifiche ?? null,
      unita_misura: c.unita_misura || "pz", quantita_per_unita: Number(c.quantita_per_unita), sfrido_percentuale: Number(c.sfrido_percentuale ?? 0),
      categoria: c.categoria ?? null,
    })));
    if (e3) throw e3;
    fatte++;
  }
  return fatte;
}

/** Articoli, voci dei listini in corso e materiali già comprati: per collegare i materiali proposti. */
type Catalogo = DatiCatalogo & { fornitori: Map<string, string>; incompleto?: boolean };

/** Gli errori di Supabase sono oggetti, non Error: si legge il loro messaggio. */
const messaggioErrore = (e: unknown) => e instanceof Error ? e.message
  : typeof e === "object" && e && "message" in e ? String((e as { message: unknown }).message) : String(e);

async function caricaCatalogo(companyId: string, orderId: string): Promise<Catalogo> {
  const oggi = new Date().toLocaleDateString("en-CA");
  const [articoli, listini, usati, alias, magazzino, fornitori] = await Promise.all([
    supabase.from("article_templates").select("id, name, sku, unit_of_measure, supplier_id, prezzo_acquisto_netto, standard_cost, attivo, marca, modello")
      .eq("company_id", companyId).limit(5000),
    supabase.from("listino_fornitore_voci").select("id, codice, descrizione, unita, prezzo, sconto_pct, listino:listini_fornitore!inner(nome, supplier_id, attivo, valido_dal, valido_al)")
      .eq("company_id", companyId).limit(5000),
    supabase.from("order_items").select("name, unita_misura, article_template_id, supplier_id, orders!inner(company_id)")
      .eq("orders.company_id", companyId).eq("natura_riga", "materiale").not("article_template_id", "is", null)
      // Le altre commesse: quelle di questa le ha generate la stessa proposta, e si ripeterebbero da sole.
      .neq("order_id", orderId)
      .order("created_at", { ascending: false }).limit(2000),
    // I nomi abbinati a mano a un articolo (14/11/2026): la prossima volta si ricollegano da soli.
    supabase.from("product_aliases").select("alias_text, article_template_id").eq("company_id", companyId).not("article_template_id", "is", null).limit(5000),
    supabase.from("warehouse_stock").select("id, name, internal_code, unita_misura, quantity_available").eq("company_id", companyId).gt("quantity_available", 0).limit(5000),
    supabase.from("suppliers").select("id, name").eq("company_id", companyId).limit(5000),
  ]);
  // Il catalogo aiuta ma non è indispensabile: se una lettura non riesce, si propone senza collegamenti.
  type RigaListino = { id: string; codice: string | null; descrizione: string; unita: string | null; prezzo: number | null; sconto_pct: number | null;
    listino: { nome: string | null; supplier_id: string | null; attivo: boolean | null; valido_dal: string | null; valido_al: string | null } | null };
  const incompleto = [articoli, listini, usati, alias, magazzino, fornitori].some(r => !!r.error || r.data == null)
    || [articoli, listini, alias, magazzino, fornitori].some(r => (r.data?.length ?? 0) >= 5000)
    || (usati.data?.length ?? 0) >= 2000;
  return {
    incompleto,
    articoli: ((articoli.data ?? []) as (ArticoloCatalogo & { attivo?: boolean | null })[]).filter((a) => a.attivo !== false),
    listini: ((listini.data ?? []) as unknown as RigaListino[])
      .filter((v) => v.listino && v.listino.attivo !== false && (!v.listino.valido_dal || v.listino.valido_dal <= oggi) && (!v.listino.valido_al || v.listino.valido_al >= oggi))
      .map((v) => ({ id: v.id, codice: v.codice, descrizione: v.descrizione, unita: v.unita, prezzo: v.prezzo, sconto_pct: v.sconto_pct, supplier_id: v.listino?.supplier_id ?? null, listino: v.listino?.nome ?? null })),
    giaUsati: (usati.data ?? []) as unknown as MaterialeGiaUsato[],
    alias: (alias.data ?? []) as AliasMateriale[],
    magazzino: (magazzino.data ?? []) as VoceMagazzino[],
    fornitori: new Map(((fornitori.data ?? []) as { id: string; name: string }[]).map((f) => [f.id, f.name])),
  };
}

const RISERVA = catalogoComeScomposizioni();

type Passo = "voci" | "controllo" | "fasi" | "noli" | "materiali" | "acquisti";
const euro = (n: number) => formatCurrency(n);

/** «ECO · ISOLAMENTO TERMICO SU STRUTTURE OPACHE» → etichetta «ECO» e «Isolamento termico su strutture opache». */
function capitoloLeggibile(c: string): { tag: string | null; nome: string } {
  const m = /^([A-Z0-9]{2,8})\s*[·•-]\s*(.+)$/.exec(c.trim());
  const tag = m ? m[1] : null;
  const resto = (m ? m[2] : c).trim();
  return { tag, nome: resto === resto.toUpperCase() && /[A-ZÀ-Ý]{3}/.test(resto) ? resto.charAt(0) + resto.slice(1).toLowerCase() : resto };
}

/** «ONERI DELLA SICUREZZA» → «Oneri della sicurezza»: il nome di una fase non si grida. */
function nomeLeggibile(nome: string): string {
  const t = nome.trim();
  return t && t === t.toUpperCase() && /[A-ZÀ-Ý]{3}/.test(t) ? t.charAt(0) + t.slice(1).toLowerCase() : t;
}

const stessaSceltaRettifica = (a: CorrezioneFabbisogno, b: CorrezioneFabbisogno) =>
  JSON.stringify([a.quantita_netta ?? null, a.sfrido_percentuale ?? null, a.fornitura ?? "impresa", a.motivazione.trim(), a.fonte_tecnica?.trim() ?? ""]) ===
  JSON.stringify([b.quantita_netta ?? null, b.sfrido_percentuale ?? null, b.fornitura ?? "impresa", b.motivazione.trim(), b.fonte_tecnica?.trim() ?? ""]);
type ConflittoRettifica = { locale: CorrezioneFabbisogno; salvata: CorrezioneFabbisogno };

/** Le fonti si copiano sulle voci di lettura senza mutare la cache del computo. */
function reidrataProvenienze(voci: ReturnType<typeof useVociComputo>["data"], provenienzeJSON: string) {
  const provenienzeImportate: NonNullable<import("@/hooks/useComputoCommessa").ComputoCommessa["provenienze_importazione"]> = JSON.parse(provenienzeJSON);
  return (voci ?? []).filter((v) => !eNonLavoro([v.super_categoria, v.categoria, v.sotto_categoria], v.descrizione_breve)).map(v => {
    const p = provenienzeImportate.find(p => p.ordine === v.ordine);
    return p ? { ...v, documento_ref: p.documento_ref, posizione_ref: p.posizione_ref,
      provenienza_documentale: p.provenienza_documentale ? { ...p.provenienza_documentale,
        versione: p.provenienza_documentale.versione == null ? undefined : String(p.provenienza_documentale.versione) } : undefined } : v;
  });

}

function useVociConProvenienze(voci: ReturnType<typeof useVociComputo>["data"], provenienzeJSON: string) {
  return useMemo(() => reidrataProvenienze(voci, provenienzeJSON), [voci, provenienzeJSON]);
}

export default function GeneraMaterialiDialog({ orderId, orderCode, computoIniziale, open, onOpenChange, onProposti }: {
  orderId: string; orderCode?: string | null; open: boolean; onOpenChange: (o: boolean) => void;
  computoIniziale?: string;
  /** Dopo il salvataggio: apre la scelta dei materiali proposti. */
  onProposti?: () => void;
}) {
  const tr = useT();
  const { effectiveCompany, user } = useAuth();
  const permessi = usePermissions();
  const authorization = useBomAuthorization();
  const [apriComputo, setApriComputo] = useState(false);
  const companyId = effectiveCompany?.id ?? "";
  const qc = useQueryClient();
  const computi = useComputiCommessa(orderId, companyId);
  const letti = (computi.data ?? []).filter(c => computoLetto(c) && !c.ripartito);
  const soloOriginaliRipartiti = !letti.length && (computi.data ?? []).some(c => c.ripartito);
  const [computoId, setComputoId] = useState<string | null>(computoIniziale ?? null);
  const preferito = letti.find((c) => c.stato === "contrattuale") ?? letti.find((c) => c.stato === "verificato") ?? letti[0];
  const scelto = letti.find((c) => c.id === computoId) ?? preferito;
  const voci = useVociComputo(scelto?.id, open);
  const chiaveRettifiche = ["rettifiche-fabbisogno", companyId, orderId, scelto?.id];
  const rettifiche = useQuery({ queryKey: chiaveRettifiche, enabled: open && !!companyId && !!scelto?.id, retry: false,
    queryFn: async () => {
      const ambito = { companyId, orderId, computoId: scelto!.id };
      return leggiRettificheFabbisogno((await archivioRisorseComputo(companyId, orderId, scelto!.id).leggi()).raw, ambito);
    },
  });
  const inLettura = (computi.data ?? []).find(computoInLettura);
  const nonLetto = !letti.length && !inLettura ? (computi.data ?? []).find((c) => c.extraction_status === "failed") : undefined;
  const riprova = useRiprovaLetturaComputo(orderId, companyId);
  const salvaComputo = useSalvaComputoImportato(orderId, companyId, user?.id);

  const dati = useQuery({
    queryKey: ["genera-materiali", orderId, companyId],
    enabled: open && !!companyId,
    queryFn: async () => {
      const [scomposizioni, fasi, conteggi, catalogo, previste, proposteSalvate] = await Promise.all([
        caricaScomposizioni(companyId,authorization.explicit("approveDecomposition")),
        supabase.from("order_work_phases").select("id, name, position").eq("order_id", orderId).order("position"),
        supabase.from("planimetrie_conteggi").select("id, simbolo, descrizione_legenda, locale, quantita, documento_id, documento_nome, scomposizione_id, phase_id, unita, metodo, pagina, updated_at")
          .eq("order_id", orderId).eq("confermato", true),
        caricaCatalogo(companyId, orderId).catch((): Catalogo => ({ articoli: [], listini: [], giaUsati: [], fornitori: new Map(), incompleto: true })),
        // Le lavorazioni previste della commessa: senza, dal computo si creano anche quelle.
        supabase.from("order_work_phase_voci").select("id", { count: "exact", head: true }).eq("order_id", orderId),
        supabase.rpc("materiali_proposti_elenco", { p_order: orderId }),
      ]);
      if (fasi.error) throw fasi.error;
      if (conteggi.error) throw conteggi.error;
      return { scomposizioni, rettificheNonLette: !!proposteSalvate?.error, correzioniSalvate: (proposteSalvate?.data ?? []).flatMap(p => Array.isArray(p.origini) ? p.origini.flatMap(o => {
        const c = o && typeof o === "object" && !Array.isArray(o) ? leggiCorrezioneFabbisogno(o.rettifica_fabbisogno) : null; return c ? [c] : []; }) : []), fasi: fasi.data ?? [], conteggi: (conteggi.data ?? []) as ConteggioConfermato[], catalogo,
        senzaLavorazioni: !previste.error && (previste.count ?? 0) === 0 };
    },
  });

  // ── La lettura del file: la finestra di «Importa voci» ─────────────────────
  // Si apre da sola quando la commessa non ha ancora un computo (né tavole contate),
  // o con «Carica un altro». Confermate le voci, diventano il computo della commessa.
  const [importa, setImporta] = useState(false);
  const [rinunciato, setRinunciato] = useState(false);
  const confermato = useRef(false);

  // Non si aspettano le tavole: senza computo la finestra si apre subito (le tavole contate sono rare,
  // e se ci sono si torna all'anteprima appena lette).
  const senzaComputo = !computi.isLoading && !!companyId && !letti.length && !inLettura && !soloOriginaliRipartiti;
  // La commessa nata da un preventivo con computo ha già le voci: si prendono da lì, senza
  // ricaricare il file (17/11/2026). Solo se non c'è ancora un computo nella commessa.
  const dalPreventivo = useQuery({
    queryKey: ["computo-del-preventivo", orderId, companyId],
    enabled: open && senzaComputo,
    staleTime: 60_000,
    queryFn: () => computoDelPreventivo(companyId, orderId),
  });
  const presoDalPreventivo = useRef(false);
  useEffect(() => {
    const c = dalPreventivo.data;
    if (!open || !senzaComputo || !c?.voci.length || presoDalPreventivo.current || salvaComputo.isPending) return;
    presoDalPreventivo.current = true;
    salvaComputo.mutate(
      { voci: c.voci, file: [], totaleDocumento: null, titolo: c.titolo, origine: "preventivo" },
      {
        onSuccess: ({ id }) => { setComputoId(id); toast.info(c.quoteNumber ? tr("Uso il computo del preventivo {numero}", { numero: c.quoteNumber }) : tr("Uso il computo del preventivo"), { description: tr("{n} voci, con misure e capitoli: il file non serve.", { n: c.voci.length }) }); },
        onError: (e) => toast.error(tr("Computo del preventivo non copiato"), { description: messaggioErrore(e) }),
      },
    );
  }, [open, senzaComputo, dalPreventivo.data, salvaComputo, tr]);
  const attendoPreventivo = senzaComputo && (dalPreventivo.isLoading || !!dalPreventivo.data?.voci.length);
  const senzaNiente = senzaComputo && !attendoPreventivo && !(dati.data?.conteggi.length);
  const importaAperta = open && !salvaComputo.isPending && (importa || (senzaNiente && !rinunciato));
  const caricamento = computi.isLoading || voci.isLoading || dati.isLoading || (attendoPreventivo && !letti.length);

  const chiudiImporta = () => {
    if (confermato.current) { confermato.current = false; return; }
    if (importa) { setImporta(false); return; }
    // Aperta da sola e chiusa senza leggere niente: si chiude tutto.
    setRinunciato(true);
    onOpenChange(false);
  };
  const daImporta: Parameters<typeof ImportaVociDialog>[0]["onAggiungi"] = (vociLette, esito, file) => {
    confermato.current = true;
    setImporta(false);
    // Questo dialogo non offre la galleria del progetto: ogni file letto ha un File vero.
    const fileConOriginale = file.filter((f): f is { file: File; formato: string; via: "browser" | "server" } => !!f.file);
    salvaComputo.mutate(
      { voci: vociLette, file: fileConOriginale, totaleDocumento: esito?.totaleDocumento ?? null, sostituisce: importa && scelto ? structuredClone(scelto) : null },
      {
        onSuccess: ({ id, riusato, nonArchiviati }) => {
          setComputoId(id);
          setScelte({});
          if (nonArchiviati.length) toast.info(tr("Computo salvato con le sue voci"), { description: tr("Il file originale ({file}) non è archiviato: si conservano PDF, Excel, PriMus e foto.", { file: nonArchiviati.join(", ") }) });
          if (riusato) toast.info(tr("Questo computo è già nella commessa: uso quello"), { description: tr("Nessun doppione: i materiali generati prima e non ordinati si aggiornano quando salvi.") });
        },
        onError: (e) => toast.error(tr("Computo non salvato"), { description: messaggioErrore(e) }),
      },
    );
  };

  // Onorari, casse e IVA dei computi dei bonus non sono lavori: né fasi né materiali (17/11/2026).
  const vociComputo = useVociConProvenienze(voci.data, JSON.stringify(scelto?.provenienze_importazione ?? []));
  // La proposta automatica; le scelte dell'utente la sovrascrivono capitolo per capitolo.
  const proposta = useMemo(() => {
    const iniziale: Record<string, string> = {};
    if (!dati.data) return iniziale;
    for (const [capitolo, fase] of propostaFasi(vociComputo, dati.data.fasi)) {
      iniziale[capitolo] = fase ?? (capitolo === "Senza capitolo" ? SENZA : NUOVA + capitolo);
    }
    return iniziale;
  }, [dati.data, vociComputo]);
  // I capitoli che le parole non sanno mettere in una fase: li propone l'AI
  // (fase esistente o nuova, col motivo). Resta un suggerimento modificabile;
  // se l'AI non risponde vale la proposta per parole.
  const perParole = useMemo(() => (dati.data ? propostaFasi(vociComputo, dati.data.fasi) : new Map<string, string | null>()), [dati.data, vociComputo]);
  const sicuri = useMemo(() => new Set([...perParole].filter(([, f]) => !!f).map(([c]) => c)), [perParole]);
  const incerti = useMemo(() => capitoliIncerti(vociComputo, perParole), [vociComputo, perParole]);
  const contestoFasiAI = JSON.stringify([open, companyId, user?.id, permessi.canEditOrders, orderId, scelto?.id,
    incerti.slice(0, 40), (dati.data?.fasi ?? []).map(f => [f.id, f.name])]);
  const [richiestaFasiAI, setRichiestaFasiAI] = useState<{ contesto: string; richiesta: boolean }>({ contesto: contestoFasiAI, richiesta: false });
  if (richiestaFasiAI.contesto !== contestoFasiAI) setRichiestaFasiAI({ contesto: contestoFasiAI, richiesta: false });
  const fasiAiRichieste = richiestaFasiAI.contesto === contestoFasiAI && richiestaFasiAI.richiesta;
  const suggerimentiAI = useQuery({
    queryKey: ["genera-materiali-fasi-ai", companyId, orderId, contestoFasiAI],
    enabled: open && fasiAiRichieste && !!dati.data && incerti.length > 0 && !!companyId && !!user?.id && permessi.canEditOrders,
    staleTime: Infinity,
    retry: false,
    queryFn: async ({ signal }): Promise<SuggerimentoFase[]> => {
      const { data, error } = await supabase.functions.invoke("distinta-proponi-fasi", {
        body: { company_id: companyId, order_id: orderId, capitoli: incerti.slice(0, 40) }, signal,
      });
      if (error) throw error;
      if (signal.aborted) throw new Error("Richiesta non più attiva");
      return leggiSuggerimentiFase(data, incerti.map((c) => c.nome), dati.data?.fasi ?? []);
    },
  });
  const suggerimenti = useMemo(() => fasiAiRichieste && open ? suggerimentiAI.data ?? [] : [], [suggerimentiAI.data, fasiAiRichieste, open]);
  const [scelte, setScelte] = useState<Record<string, string>>({});
  const mappa = useMemo(() => fondiProposte(proposta, suggerimenti, sicuri, scelte), [proposta, suggerimenti, sicuri, scelte]);
  const setMappa = (m: Record<string, string>) => setScelte(m);

  const risultato = useMemo(() => {
    if (!dati.data) return null;
    const fasi = dati.data.fasi;
    // Il capitolo decide; se non porta a una fase (e l'utente non l'ha scelta), la decide il testo della voce.
    const faseVoce = (v: Parameters<typeof capitoloVoce>[0]) => {
      const c = capitoloVoce(v);
      const valore = mappa[c];
      // Un capitolo senza fase che gli somigli diventerebbe una fase nuova: prima si
      // prova la fase del mestiere della voce. Un computo senza capitoli li ha tutti in
      // «Opere edili» (il nome di riserva dell'import): senza questo, 30 materiali
      // finivano in una fase «Opere edili» da creare (prova su Demo Azienda 2, 14/11/2026).
      // Vale lo stesso per la fase che l'AI indovina per un capitolo generico: decide il
      // capitolo solo quando il suo nome somiglia a una fase o quando l'ha scelto l'utente.
      if (scelte[c] === undefined && !sicuri.has(c)) {
        const delMestiere = faseDaTesto(v, fasi);
        if (delMestiere) return delMestiere;
      }
      if (valore && valore !== SENZA) return valore;
      return scelte[c] === SENZA && c !== "Senza capitolo" ? null : faseDaTesto(v, fasi);
    };
    return generaDistinta({
      voci: vociComputo,
      scomposizioni: dati.data.scomposizioni.attive,
      riserva: RISERVA,
      proposteAI: dati.data.scomposizioni.proposteAI,
      conteggi: dati.data.conteggi,
      faseVoce,
    });
  }, [dati.data, vociComputo, mappa, scelte, sicuri]);
  // L'articolo scelto a mano nella finestra, per materiale (chiave): vince sulla proposta.
  const [sceltaArticolo, setSceltaArticolo] = useState<Record<string, SceltaArticolo>>({});
  const [correzioni, setCorrezioni] = useState<Record<string, CorrezioneFabbisogno>>({});
  const [conflittiRettifiche, setConflittiRettifiche] = useState<Record<string, ConflittoRettifica>>({});
  const materiali = useMemo<MaterialeCollegato[]>(
    () => (risultato && dati.data ? collegaMateriali(applicaCorrezioniFabbisogno(risultato.righe, correzioni), dati.data.catalogo, sceltaArticolo) : []),
    [risultato, dati.data, sceltaArticolo, correzioni],
  );
  // Righe spente: le proposte dell'AI da approvare partono spente, le altre si spengono a mano.
  const [accese, setAccese] = useState<Record<string, boolean>>({});
  const accesa = (m: MaterialeCollegato) => m.quantita_calcolata > 0 && m.rettifica_fabbisogno?.stato !== "sospesa" && (accese[m.chiave] ?? (!m.rettifica_fabbisogno && !m.proposta_ai && m.verifica_acquisto?.stato !== "da_verificare"));
  // Materiali che costano più della loro voce nel computo: quantità o resa da controllare.
  const avvisiCosto = useMemo(() => calcolaAvvisiCosto(materiali, vociComputo as unknown as VoceConImporto[]), [materiali, vociComputo]);
  const daSalvare = materiali.filter(accesa);
  // Quello che le scelte di questa commessa insegnano per i prossimi computi.
  const ricordi = useMemo(
    () => sceltePerRicordare(materiali.filter(m => !m.rettifica_fabbisogno), (m) => accese[m.chiave] ?? !m.proposta_ai, RISERVA, dati.data?.scomposizioni.proposteAI ?? []),
    [materiali, accese, dati.data],
  );
  // Gli articoli scelti a mano: il nome del materiale si ricorda (product_aliases).
  const aliasNuovi = useMemo(() => {
    const gia = new Set((dati.data?.catalogo.alias ?? []).map((a) => `${a.alias_text.trim().toLowerCase()}|${a.article_template_id}`));
    return aliasDaRicordare(materiali, sceltaArticolo).filter((a) => !gia.has(`${a.alias_text.trim().toLowerCase()}|${a.article_template_id}`));
  }, [materiali, sceltaArticolo, dati.data]);
  const righeRicordi = [
    ...testoRicordi(ricordi),
    ...aliasNuovi.map((a) => `«${a.alias_text}» → ${dati.data?.catalogo.articoli.find((x) => x.id === a.article_template_id)?.name ?? tr("articolo")}`),
  ];
  // Ripresa dopo un'interruzione (23/11/2026): le scelte non salvate restano su questo dispositivo,
  // per commessa e computo, e si ritrovano alla riapertura.
  const chiaveScelte = scelto && companyId && user?.id ? chiaveSospeso(companyId, user.id, orderId, scelto.id) : null;
  const deposito = depositoLocale();
  const [sospesoCaricato, setSospesoCaricato] = useState<string | null>(null);
  const [ripreseDal, setRipreseDal] = useState<string | null>(null);
  // Alla prima apertura di questo computo si leggono le scelte lasciate (durante il render: nessun giro in più).
  if (open && chiaveScelte && sospesoCaricato !== chiaveScelte) {
    setSospesoCaricato(chiaveScelte);
    const s = leggiSospeso(deposito, chiaveScelte);
    setScelte(s?.scelte ?? {}); setAccese(s?.accese ?? {}); setSceltaArticolo(s?.sceltaArticolo ?? {}); setCorrezioni(s?.correzioni ?? {}); setConflittiRettifiche({});
    setRipreseDal(s?.salvato_il ?? null);
  }
  useEffect(() => {
    // Si scrive solo dopo aver letto: altrimenti la prima apertura cancellerebbe ciò che c'era.
    if (!open || !chiaveScelte || sospesoCaricato !== chiaveScelte) return;
    scriviSospeso(deposito, chiaveScelte, { scelte, accese, sceltaArticolo, correzioni });
  }, [open, chiaveScelte, deposito, sospesoCaricato, scelte, accese, sceltaArticolo, correzioni]);
  const ricomincia = () => { setCorrezioni(rettifiche.data?.correzioni ?? {}); setConflittiRettifiche({}); setScelte({}); setAccese({}); setSceltaArticolo({}); setRipreseDal(null); if (chiaveScelte) cancellaSospeso(deposito, chiaveScelte); };
  const [correzioniRiprese, setCorrezioniRiprese] = useState<string | null>(null);
  const revisioneRipresa = JSON.stringify([chiaveScelte, rettifiche.data?.revisione ?? 0]);
  if (open && chiaveScelte && dati.data && rettifiche.isSuccess && sospesoCaricato === chiaveScelte && correzioniRiprese !== revisioneRipresa) {
    setCorrezioniRiprese(revisioneRipresa);
    const riprese = rettifiche.data?.correzioni ?? Object.fromEntries(dati.data.correzioniSalvate.map(r => [r.chiave, r]));
    setConflittiRettifiche(Object.fromEntries(Object.entries(riprese).flatMap(([k, salvata]) => correzioni[k] && !stessaSceltaRettifica(correzioni[k], salvata)
      ? [[k, { locale: correzioni[k], salvata }]] : [])));
    setCorrezioni(c => ({ ...riprese, ...c }));
    setAccese(a => ({ ...a, ...Object.fromEntries(Object.keys(riprese).map(k => [k, false])) }));
  }
  const [ricorda, setRicorda] = useState(true);
  const [conLavorazioni, setConLavorazioni] = useState(true);
  const [passo, setPasso] = useState<Passo | null>(null);
  const [voceInRevisione, setVoceInRevisione] = useState<string | null>(null);
  const [bozzaVoce, setBozzaVoce] = useState(false);
  const disponibilita = usePianoAcquistiComputo(companyId, orderId, open && passo === "acquisti");
  const piano = useMemo(() => disponibilita.data ? pianoAcquisti(daSalvare, {
    ...disponibilita.data,
    codiciArticoli: Object.fromEntries((dati.data?.catalogo.articoli ?? []).map(a => [a.id, a.sku])),
  }) : [], [disponibilita.data, daSalvare, dati.data]);
  // Revisione del computo (23/11/2026): gli articoli già confermati non si toccano, ma si dice che cosa è cambiato.
  const variazioni = useMemo(() => (disponibilita.data && risultato ? confrontaRevisione(risultato.righe, disponibilita.data.esistenti) : []), [disponibilita.data, risultato]);
  const [vediSenza, setVediSenza] = useState(false);

  const nomeFase = (id: string | null) => {
    if (!id) return tr("Senza fase");
    if (id.startsWith(NUOVA)) return tr("{nome} (nuova)", { nome: id.slice(NUOVA.length) });
    return dati.data?.fasi.find((f) => f.id === id)?.name ?? tr("Fase");
  };
  const perFase = useMemo(() => {
    const m = new Map<string, MaterialeCollegato[]>();
    for (const r of materiali) {
      const k = r.phase_id ?? SENZA;
      m.set(k, [...(m.get(k) ?? []), r]);
    }
    return [...m.entries()];
  }, [materiali]);
  const stima = useMemo(() => {
    const conPrezzo = daSalvare.map(prezzoRiga).filter((p): p is NonNullable<typeof p> => !!p);
    return { totale: conPrezzo.reduce((t, p) => t + p.totale, 0), senzaPrezzo: daSalvare.length - conPrezzo.length };
  }, [daSalvare]);
  const mostraPrezzi = !!(permessi.canViewCosts || permessi.canViewOrderAmounts);

  const [proponendo, setProponendo] = useState(false);
  const [datiDaChiedere, setDatiDaChiedere] = useState<Array<{ voce_id: string; dati_mancanti: string[] }>>([]);
  const proponiAI = async () => {
    if (!risultato?.senzaScomposizione.length) return;
    setProponendo(true);
    setDatiDaChiedere([]);
    try {
      let create = 0, soloLavoro = 0, daVerificare = 0;
      const mancanti: Array<{ voce_id: string; dati_mancanti: string[] }> = [];
      const voci = risultato.senzaScomposizione;
      for (let i = 0; i < voci.length; i += 12) {
        const { data, error } = await supabase.functions.invoke("distinta-proponi-scomposizioni", {
          body: {
            company_id: companyId,
            voci: voci.slice(i, i + 12).map((v) => ({ id: v.id, codice_prezzario: v.codice_prezzario, descrizione_breve: v.descrizione_breve, descrizione_estesa: v.descrizione_estesa, unita_misura: v.unita_misura })),
          },
        });
        if (error) throw error;
        create += Number((data as { create?: number })?.create ?? 0);
        soloLavoro += ((data as { senza_materiali?: unknown[] })?.senza_materiali ?? []).length;
        daVerificare += ((data as { da_verificare?: unknown[] })?.da_verificare ?? []).length;
        const richiesti = (data as { da_verificare?: Array<{ voce_id: string; dati_mancanti: string[] }> })?.da_verificare;
        if (Array.isArray(richiesti)) mancanti.push(...richiesti);
      }
      // L'AI può dire che una voce è solo lavoro (nolo, manodopera, oneri): va detto, non «0 proposte».
      const lavoro = soloLavoro ? tr(soloLavoro === 1 ? "{n} voce è solo lavoro, senza materiali da comprare." : "{n} voci sono solo lavoro, senza materiali da comprare.", { n: soloLavoro }) : "";
      if (create) toast.success(tr(create === 1 ? "L'AI ha proposto i materiali di {n} voce" : "L'AI ha proposto i materiali di {n} voci", { n: create }), { description: `${tr("Compaiono qui sotto spenti, «Da controllare»: accendili per salvarli.")} ${lavoro}`.trim() });
      else toast.info(soloLavoro ? tr("Nessun materiale da comprare") : tr("L'AI non ha proposto materiali"), { description: lavoro || tr("Riprova, o aggiungi i materiali a mano.") });
      if (daVerificare) toast.warning(tr("{n} voci richiedono altri dati", { n: daVerificare }), { description: tr("Non sono voci senza materiali: completa specifiche e misure prima di calcolare gli acquisti.") });
      setDatiDaChiedere(mancanti);
      qc.invalidateQueries({ queryKey: ["scomposizioni"] });
      qc.invalidateQueries({ queryKey: ["genera-materiali", orderId, companyId] });
    } catch (e) {
      toast.error(tr("Proposta non riuscita"), { description: messaggioErrore(e) });
    } finally {
      setProponendo(false);
    }
  };

  // «Aggiungi al catalogo» (14/11/2026): il materiale senza articolo diventa un articolo,
  // come da «Aggiungi articolo» nella commessa; poi si collega e, con «Ricorda», si ritrova.
  const aggiungiAlCatalogo = async (m: MaterialeCollegato): Promise<string | null> => {
    const a = articoloDaMateriale(m);
    const { data, error } = await supabase.from("article_templates")
      .insert({ company_id: companyId, name: a.name, unit_of_measure: a.unit_of_measure, description: a.description, supplier_id: a.supplier_id, vat_rate: 22 })
      .select("id, name, sku, unit_of_measure, supplier_id, prezzo_acquisto_netto, standard_cost, marca, modello").single();
    if (error || !data) { toast.error(tr("Articolo non aggiunto al catalogo"), { description: messaggioErrore(error) }); return null; }
    // Subito nel catalogo della finestra, senza aspettare la rilettura.
    qc.setQueryData(["genera-materiali", orderId, companyId], (d: typeof dati.data) => d ? { ...d, catalogo: { ...d.catalogo, articoli: [...d.catalogo.articoli, data as ArticoloCatalogo] } } : d);
    qc.invalidateQueries({ queryKey: ["article-templates"] });
    toast.success(tr("«{nome}» aggiunto al catalogo", { nome: a.name }), { description: tr("Il prezzo d'acquisto lo scrivi nel catalogo, o arriva dal primo ordine.") });
    return data.id;
  };
  const [salvando, setSalvando] = useState(false);
  const salva = async () => {
    if (!user?.id || !risultato || !materiali.length || bozzaVoce || dati.data?.rettificheNonLette || (scelto && !rettifiche.isSuccess) || Object.keys(conflittiRettifiche).length) return;
    setSalvando(true);
    let rettificheSalvate = false;
    try {
      // Anche le esclusioni dagli acquisti devono sopravvivere al dispositivo e alle proposte a zero.
      if (scelto && user?.id) {
        const piano = await salvaRettificheFabbisogno(archivioRisorseComputo(companyId, orderId, scelto.id),
          { companyId, orderId, computoId: scelto.id, userId: user.id }, rettifiche.data?.revisione ?? 0, correzioni);
        qc.setQueryData(chiaveRettifiche, piano);
        rettificheSalvate = !!piano;
      }
      // Le fasi nuove si creano prima, in fondo all'elenco, nell'ordine del computo.
      const daCreare = [...new Set(materiali.filter(m => m.quantita_calcolata > 0).map((r) => r.phase_id).filter((v): v is string => !!v?.startsWith(NUOVA)).map((v) => v.slice(NUOVA.length)))];
      const create = new Map<string, string>();
      if (daCreare.length) {
        const base = Math.max(0, ...(dati.data?.fasi ?? []).map((f) => f.position ?? 0)) + 1;
        const { data, error } = await supabase.from("order_work_phases")
          .insert(daCreare.map((name, i) => ({ company_id: companyId, order_id: orderId, name, position: base + i })))
          .select("id, name");
        if (error) throw error;
        for (const f of data ?? []) create.set(NUOVA + f.name, f.id);
      }
      // Dal 17/11/2026 i materiali non entrano subito negli articoli: diventano PROPOSTE, che si
      // confermano nella scheda Articoli («Dal computo: N materiali da confermare»). Quelli spenti
      // qui (le proposte dell'AI da controllare) arrivano senza spunta.
      const righe = materiali.filter(m => m.quantita_calcolata > 0).map((m) => {
        const r = rigaDaSalvare(m);
        return { ...r, consigliata: accesa(m), phase_id: r.phase_id?.startsWith(NUOVA) ? create.get(r.phase_id) ?? null : r.phase_id };
      });
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (supabase as any).rpc("materiali_proponi", { p_order: orderId, p_righe: righe, p_computo: scelto?.id ?? null });
      if (error) throw error;
      const esito = data as { proposti: number; gia_decisi: number; gia_articoli: number };
      toast.success(tr("{n} materiali da confermare in Articoli", { n: esito.proposti }), {
        description: [esito.gia_articoli ? tr("{n} erano già negli articoli", { n: esito.gia_articoli }) : null,
          esito.gia_decisi ? tr("{n} già confermati o scartati prima", { n: esito.gia_decisi }) : null].filter(Boolean).join(" · ")
          || tr("Spunta, fase per fase, quelli da comprare e premi «Inserisci negli articoli»."),
      });
      // Commessa nata senza preventivo: dal computo anche le lavorazioni (fasi, sottofasi, importi), 17/11/2026.
      if (conLavorazioni && dati.data?.senzaLavorazioni && scelto?.id) {
        const fasiScelte: Record<string, { id?: string; nome?: string }> = {};
        for (const c of capitoli) {
          const m = mappa[c];
          // Senza fase scelta, la funzione crea la fase del capitolo: col nome leggibile, non tutto maiuscolo.
          if (!m || m === SENZA) { fasiScelte[c] = { nome: nomeLeggibile(capitoloLeggibile(c).nome) }; continue; }
          if (m.startsWith(NUOVA)) { const id = create.get(m); fasiScelte[c] = id ? { id } : { nome: nomeLeggibile(m.slice(NUOVA.length)) }; }
          else fasiScelte[c] = { id: m };
        }
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const { data: lav, error: errLav } = await (supabase as any).rpc("commessa_lavorazioni_dal_computo", { p_order_id: orderId, p_computo_id: scelto.id, p_fasi: fasiScelte });
        if (errLav) toast.warning(tr("Materiali salvati, lavorazioni non create"), { description: messaggioErrore(errLav) });
        else {
          const l = lav as { fasi: number; fasi_nuove: number; voci: number; voci_con_costo: number };
          toast.success(tr("{voci} lavorazioni in {fasi} fasi, con gli importi del computo", { voci: l.voci, fasi: l.fasi }), {
            description: l.voci_con_costo ? tr("{n} con il costo dal listino aziendale.", { n: l.voci_con_costo }) : tr("Nessuna voce ha un costo nel listino aziendale: il costo previsto resta da scrivere."),
          });
          qc.invalidateQueries({ queryKey: ["genera-materiali", orderId, companyId] });
          // Le voci e le sottofasi nuove: costo previsto, margine e lavorazioni si rileggono.
          qc.invalidateQueries({ queryKey: ["voci-previste-fasi"] });
          qc.invalidateQueries({ queryKey: ["order_work_subphases"] });
        }
      }
      qc.invalidateQueries({ queryKey: chiaviMateriali.commessa(orderId) });
      qc.invalidateQueries({ queryKey: ["order-work-phases"] });
      // I materiali sono salvati: le scelte da ricordare non devono più fermarli.
      if (ricorda && righeRicordi.length && (!authorization.hasOverride || !ricordi.approvaAI.length || authorization.approveDecomposition)) {
        try {
          const n = await ricordaScelte(companyId, ricordi, aliasNuovi,authorization.hasOverride?{allowed:authorization.approveDecomposition,explicit:authorization.explicit("approveDecomposition")}:undefined);
          toast.success(tr("Ricordato per i prossimi computi ({n})", { n }), {
            description: righeRicordi.length > 3 ? `${righeRicordi.slice(0, 2).join(" · ")} · ${tr("e altre {n}", { n: righeRicordi.length - 2 })}` : righeRicordi.join(" · "),
          });
          qc.invalidateQueries({ queryKey: ["scomposizioni"] });
          qc.invalidateQueries({ queryKey: ["genera-materiali", orderId, companyId] });
        } catch (e) {
          toast.error(tr("Scelte non ricordate"), { description: messaggioErrore(e) });
        }
      }
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["materiali-proposti", orderId] }),
        qc.invalidateQueries({ queryKey: ["generale-materiali-operazione", "proposte"] }),
      ]);
      // Salvato: le scelte in sospeso non servono più.
      if (chiaveScelte) cancellaSospeso(deposito, chiaveScelte);
      setScelte({}); setAccese({}); setSceltaArticolo({}); setRipreseDal(null);
      onOpenChange(false);
      if (esito.proposti > 0) onProposti?.();
    } catch (e) {
      toast.error(tr("Materiali non salvati"), { description: [rettificheSalvate ? tr("Le rettifiche restano salvate nel computo. Le proposte materiali non sono state completate: puoi riprovare.") : null, messaggioErrore(e)].filter(Boolean).join(" ") });
    } finally {
      setSalvando(false);
    }
  };

  const capitoli = [...new Set(vociComputo.map((v) => capitoloVoce(v as never)))];
  // Il controllo del computo (17/11/2026): gli errori che diventerebbero ordini sbagliati.
  const incongruenze = useMemo(() => controllaComputo(vociComputo.map((v) => voceDaCommessa(v as never))), [vociComputo]);
  const daVerificare = incongruenze.filter((x) => x.gravita === "verifica");
  // Noli, ore e prestazioni: non materiali, ma da contrattare (17/11/2026).
  const servizi = useMemo(() => serviziDelComputo(vociComputo as never).filter((x) => x.tipo !== "trasferimento"), [vociComputo]);
  // Prima di noleggiare: i mezzi e le attrezzature che l'azienda ha già (23/11/2026).
  const mezziAzienda = useMezziPerNolo(companyId, open && servizi.some((x) => x.tipo === "nolo"));
  const importoServizio = (id: string) => {
    const v = vociComputo.find((x) => x.id === id) as { quantita?: number | null; prezzo_unitario_computo?: number | null } | undefined;
    return v?.quantita && v.prezzo_unitario_computo ? Math.round(v.quantita * v.prezzo_unitario_computo * 100) / 100 : null;
  };
  // Voce per voce (23/11/2026): la natura di ognuna, che cosa ne nasce, che cosa va chiarito prima di comprare.
  const letto = useMemo(() => (dati.data && risultato ? interpretaComputo({
    voci: vociComputo as never, scomposizioni: dati.data.scomposizioni.attive, riserva: RISERVA,
    proposteAI: dati.data.scomposizioni.proposteAI, distinta: risultato,
  }) : null), [dati.data, risultato, vociComputo]);
  const vociDaChiarire = letto?.daChiarire ?? [];
  // Le voci senza scomposizione hanno il loro elenco: negli avvisi resterebbero due volte.
  const avvisiAltri = (risultato?.avvisi ?? []).filter((a) => a.tipo !== "senza_scomposizione");
  const totaleComputo = vociComputo.reduce((t, v) => t + (Number((v as { importo_computo?: number | null }).importo_computo) || 0) * ((v as { is_detrazione?: boolean | null }).is_detrazione ? -1 : 1), 0);
  const controlliRichiesti = daVerificare.length + vociDaChiarire.length + (letto?.sommeDaControllare.length ?? 0);
  const passiVisibili: { id: Passo; etichetta: string; conteggio: number | null; tono: "attenzione" | "ok" | null }[] = [
    ...(scelto ? [{ id: "voci" as const, etichetta: tr("Voci"), conteggio: voci.data?.length ?? 0, tono: null }] : []),
    { id: "controllo" as const, etichetta: tr("Controllo"), conteggio: controlliRichiesti, tono: controlliRichiesti ? "attenzione" as const : "ok" as const },
    ...(capitoli.length ? [{ id: "fasi" as const, etichetta: tr("Fasi"), conteggio: capitoli.length, tono: null }] : []),
    ...(servizi.length ? [{ id: "noli" as const, etichetta: tr("Noli e servizi"), conteggio: servizi.length, tono: null }] : []),
    { id: "materiali" as const, etichetta: tr("Materiali"), conteggio: daSalvare.length, tono: risultato?.senzaScomposizione.length ? "attenzione" as const : null },
    { id: "acquisti" as const, etichetta: tr("Piano acquisti"), conteggio: null, tono: null },
  ];
  // Si apre sul primo passo che chiede attenzione: il controllo se qualcosa non torna, se no i materiali.
  const passoAttivo: Passo = passo && passiVisibili.some((p) => p.id === passo) ? passo : controlliRichiesti ? "controllo" : "materiali";
  const passoDopo = passiVisibili[passiVisibili.findIndex((p) => p.id === passoAttivo) + 1] ?? null;
  const nienteDaLeggere = !caricamento && !letti.length && !(dati.data?.conteggi.length);
  const fasiNuove = dati.data ? fasiDaCreare(vociComputo, propostaFasi(vociComputo, dati.data.fasi)) : [];

  const riprovaUltimo = nonLetto && (
    <div role="alert" className="flex flex-wrap items-center gap-2 rounded-md border border-rose-200 bg-rose-50/60 p-2 text-xs text-rose-700">
      <span className="min-w-0 flex-1">{tr("L'ultimo file («{file}») non si è letto: {motivo}.", { file: nonLetto.file_name, motivo: nonLetto.extraction_error || tr("riprova con il PDF di PriMus o l'XPWE") })}</span>
      <Button type="button" size="sm" variant="outline" className="h-7 bg-white" disabled={riprova.isPending}
        onClick={() => riprova.mutate(nonLetto.id, { onError: (e) => toast.error(e instanceof Error ? e.message : tr("Lettura non riuscita.")) })}>
        {riprova.isPending && <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" aria-hidden />}{tr("Riprova la lettura")}
      </Button>
    </div>
  );

  if (importaAperta) {
    return (
      <ImportaVociDialog
        open
        onOpenChange={(o) => { if (!o) chiudiImporta(); }}
        onAggiungi={daImporta}
        vociPresenti={0}
        consentiAi
        titolo={tr("Genera dal computo")}
        notaDestinazione={tr("Le voci diventano il computo della commessa.")}
        descrizione={scelto
          ? tr("Carica un altro computo: le voci si leggono da sole, le rivedi e poi vedi i materiali da comprare. «{nome}» resta archiviato, non cancellato.", { nome: scelto.titolo || scelto.file_name })
          : tr("Carica il computo della commessa: le voci si leggono da sole, le rivedi e poi vedi i materiali da comprare, divisi per fase. I materiali arrivano come proposte da confermare nella scheda Articoli.")}
        etichettaConferma={(n) => tr(n === 1 ? "Avanti: materiali da {n} voce" : "Avanti: materiali da {n} voci", { n })}
        altreFonti={<div className="space-y-2">
          {riprovaUltimo}
          <p className="text-xs text-muted-foreground">{tr("Senza computo puoi partire dalle tavole: «Tavole» nella barra degli articoli.")}</p>
        </div>}
      />
    );
  }

  return (
    <Dialog open={open} onOpenChange={(o) => {
      if (!o && bozzaVoce) { setPasso("voci"); toast.info(tr("Salva o annulla la modifica della voce prima di chiudere.")); return; }
      onOpenChange(o);
    }}>
      <DialogContent className="flex max-h-[92vh] max-w-6xl flex-col gap-0 overflow-hidden p-0">
        {/* Testata in una riga: titolo, il computo e le sue azioni. La spiegazione è nel suggerimento. */}
        <DialogHeader className="space-y-1 border-b px-5 pb-3 pt-4 text-left">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pr-8 max-sm:flex-col max-sm:items-start">
            <DialogTitle className="text-base">{tr("Genera dal computo")}</DialogTitle>
            {salvaComputo.isPending ? (
              <span className="flex items-center gap-1.5 text-xs text-slate-600"><Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />{tr("Salvo il computo nella commessa…")}</span>
            ) : inLettura ? (
              <span className="flex items-center gap-1.5 text-xs text-slate-600"><Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
                {tr("Sto leggendo «{nome}»", { nome: inLettura.titolo || inLettura.file_name })}{inLettura.progresso ? ` (${inLettura.progresso})` : ""}</span>
            ) : scelto ? (
              <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5 text-xs max-sm:w-full">
                <FileText className="h-3.5 w-3.5 shrink-0 text-slate-500" aria-hidden />
                {letti.length > 1 ? (
                  <Select value={scelto.id} onValueChange={(id) => { setComputoId(id); setScelte({}); setAccese({}); setSceltaArticolo({}); }}>
                    <SelectTrigger disabled={bozzaVoce} className="h-7 w-auto max-w-xs gap-1 border-slate-200 px-2 text-xs" aria-label={tr("Computo")}><SelectValue /></SelectTrigger>
                    <SelectContent>{letti.map((c) => <SelectItem key={c.id} value={c.id}>{c.titolo || c.file_name} · {c.stato}</SelectItem>)}</SelectContent>
                  </Select>
                ) : <span className="min-w-0 truncate font-medium text-slate-800">{scelto.titolo || scelto.file_name}</span>}
                <span className="text-slate-500">{scelto.stato}{voci.data ? ` · ${tr("{n} voci", { n: voci.data.length })}` : ""}</span>
                <Button type="button" size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => { setVoceInRevisione(null); setPasso("voci"); }}>{scelto.ripartizione_origine_id ? tr("Vedi voci") : tr("Modifica voci")}</Button>
                <Button type="button" size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => setApriComputo(true)}>{tr("Documento e misure")}</Button>
                <Button type="button" size="sm" variant="ghost" className="h-7 px-2 text-xs" disabled={bozzaVoce} onClick={() => setImporta(true)}><Upload className="mr-1 h-3.5 w-3.5" aria-hidden />{tr("Carica un altro")}</Button>
              </div>
            ) : !computi.isLoading && companyId ? (
              <div className="flex flex-1 items-center gap-2 text-xs text-slate-600">
                <span>{soloOriginaliRipartiti ? tr("Il computo è ripartito. Assegna una quota a questa commessa per usarlo qui.") : tr("Nessun computo: i materiali vengono dalle tavole contate.")}</span>
                <Button type="button" size="sm" variant="outline" className="h-7 text-xs" onClick={() => setImporta(true)}><Upload className="mr-1 h-3.5 w-3.5" aria-hidden />{tr("Carica il computo")}</Button>
              </div>
            ) : null}
          </div>
          <DialogDescription className="text-xs">
            {tr("Rivedi le voci, collega le fasi e prepara i materiali. Le quantità stimate restano da confermare prima dell'acquisto.")}
          </DialogDescription>
          {riprovaUltimo}
        </DialogHeader>

        {ripreseDal && !caricamento && risultato && (
          <p role="status" className="flex shrink-0 flex-wrap items-center gap-2 border-b bg-sky-50 px-4 py-1.5 text-xs text-sky-950">
            {tr("Riprese le scelte che avevi lasciato il {data}: fasi, righe spente e articoli abbinati.", { data: new Date(ripreseDal).toLocaleString(intlCampo(), { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) })}
            <button type="button" className="font-medium underline underline-offset-2" onClick={ricomincia}>{tr("Ricomincia da capo")}</button>
          </p>
        )}

        {/* I passi (17/11/2026): una cosa per volta, coi numeri in vista. Si salta liberamente fra i passi. */}
        {!caricamento && risultato && !nienteDaLeggere && (
          <nav aria-label={tr("Passi")} role="tablist" className="flex shrink-0 gap-1 overflow-x-auto border-b bg-slate-50/70 px-4 py-1.5">
            {passiVisibili.map((p, i) => {
              const attivo = p.id === passoAttivo;
              return (
                <button key={p.id} type="button" role="tab" aria-selected={attivo} onClick={() => setPasso(p.id)}
                  className={cn("flex shrink-0 items-center gap-2 rounded-md px-3 py-1.5 text-xs transition-colors",
                    attivo ? "bg-white font-semibold text-slate-900 shadow-sm ring-1 ring-slate-200" : "text-slate-600 hover:bg-white/70")}>
                  <span className={cn("flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-semibold",
                    attivo ? "bg-primary text-primary-foreground" : "bg-slate-200 text-slate-700")}>{i + 1}</span>
                  {p.etichetta}
                  {p.conteggio != null && (
                    <span className={cn("rounded-full px-1.5 tabular-nums text-[11px]", p.tono === "attenzione" ? "bg-amber-100 text-amber-900" : p.tono === "ok" ? "bg-emerald-100 text-emerald-800" : "bg-slate-200/70 text-slate-700")}>
                      {p.tono === "ok" ? <Check className="h-3 w-3" aria-label={tr("Niente da controllare")} /> : p.conteggio}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        )}

        {rettifiche.isError && <div role="alert" className="border-b border-amber-200 bg-amber-50 px-4 py-2 text-xs">
          <p>{tr("Le rettifiche salvate non sono state lette. Riprova prima di sostituire le proposte.")}</p>
          <Button type="button" size="sm" variant="outline" disabled={rettifiche.isFetching} onClick={() => void rettifiche.refetch()}>{tr("Riprova la lettura")}</Button>
        </div>}
        {dati.data?.rettificheNonLette && <div role="alert" className="border-b border-amber-200 bg-amber-50 px-4 py-2 text-xs">
          <p>{tr("Le rettifiche salvate non sono state lette. Riprova prima di sostituire le proposte.")}</p>
          <Button type="button" size="sm" variant="outline" disabled={dati.isFetching} onClick={() => void dati.refetch()}>{tr("Riprova la lettura")}</Button>
        </div>}
        {dati.data?.catalogo.incompleto && <div role="alert" className="shrink-0 border-b border-amber-200 bg-amber-50 px-4 py-2 text-xs text-amber-950">
          <p>{tr("Il catalogo è incompleto: alcuni dati non sono stati letti. I materiali restano proposte e le corrispondenze potrebbero mancare.")}</p>
          <Button type="button" size="sm" variant="outline" className="mt-1" disabled={dati.isFetching} onClick={() => void dati.refetch()}>{tr("Riprova catalogo")}</Button>
        </div>}
        <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-4">
          {Object.keys(conflittiRettifiche).length > 0 && <section aria-label={tr("Rettifiche diverse tra dispositivo e computo")} className="mb-3 rounded border border-amber-300 bg-amber-50 p-3 text-xs">
            <h3 className="font-semibold">{tr("Rettifiche diverse tra dispositivo e computo")}</h3>
            <p>{tr("Confronta le due scelte prima di salvare. Nessuna rettifica salvata è stata sovrascritta.")}</p>
            <div className="mt-2 max-h-80 space-y-3 overflow-y-auto">
              {Object.entries(conflittiRettifiche).map(([chiave, c]) => <div key={chiave} className="rounded border bg-white p-2">
                <p className="font-medium">{risultato?.righe.find(r => r.chiave === chiave)?.descrizione ?? chiave}</p>
                <div className="mt-1 grid gap-2 sm:grid-cols-2">
                  {([['locale', c.locale], ['salvata', c.salvata]] as const).map(([tipo, r]) => <div key={tipo}>
                    <p className="font-semibold">{tipo === "locale" ? tr("Bozza locale") : tr("Rettifica salvata")}</p>
                    <p>{tr("Quantità tecnica netta")}: {r.quantita_netta ?? "—"}; {tr("Sfrido")}: {r.sfrido_percentuale ?? "—"}%</p>
                    <p>{tr("Responsabile della fornitura")}: {tr(r.fornitura === "committente" ? "Committente" : r.fornitura === "altra_impresa" ? "Altra impresa" : r.fornitura === "recupero" ? "Materiale di recupero" : "Impresa")}</p>
                    <p>{tr("Motivazione della rettifica")}: {r.motivazione}</p><p>{tr("Fonte tecnica della rettifica")}: {r.fonte_tecnica || "—"}</p>
                  </div>)}
                </div>
                <div className="mt-2 flex flex-wrap gap-2">
                  {([['salvata', c.salvata], ['locale', c.locale]] as const).map(([tipo, r]) => <Button key={tipo} type="button" size="sm" variant="outline" onClick={() => {
                    setCorrezioni(a => ({ ...a, [chiave]: r })); setAccese(a => ({ ...a, [chiave]: false }));
                    setConflittiRettifiche(a => { const copia = { ...a }; delete copia[chiave]; return copia; });
                  }}>{tipo === "salvata" ? tr("Usa rettifica salvata") : tr("Usa bozza locale")}</Button>)}
                </div>
              </div>)}
            </div>
          </section>}
          {caricamento && <p className="py-6 text-sm text-slate-500">{tr("Leggo computo, scomposizioni, catalogo e magazzino…")}</p>}

          {!caricamento && risultato && !nienteDaLeggere && (
            <div className="space-y-3 pt-3 text-sm">
              {scelto && <div hidden={passoAttivo !== "voci"}>
                <VociComputoEditor key={scelto.id} voci={voci.data ?? []} computoId={scelto.id} companyId={companyId}
                  puoModificare={!!permessi.canEditOrders && !scelto.ripartizione_origine_id && ["bozza", "verificato"].includes(scelto.stato)} mostraPrezzi={mostraPrezzi}
                  selezionata={voceInRevisione} onMostraTutte={() => setVoceInRevisione(null)} onBozza={setBozzaVoce}
                  onSalvata={() => { setAccese({}); setVoceInRevisione(null); }} />
              </div>}
              {passoAttivo === "controllo" && (
                <section aria-label={tr("Controllo del computo")} className="space-y-2">
                  <p className="flex flex-wrap items-baseline gap-x-2 text-xs text-slate-600">
                    <span className="font-semibold text-slate-900">{tr("{n} voci lette", { n: vociComputo.length })}</span>
                    {mostraPrezzi && totaleComputo > 0 && <span>· {euro(totaleComputo)}</span>}
                    <span>· {tr("{n} capitoli", { n: capitoli.length })}</span>
                    {servizi.length > 0 && <span>· {tr("{n} noli e servizi", { n: servizi.length })}</span>}
                  </p>
                  {daVerificare.length > 0 ? (
                    <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                      <span className="font-semibold">{tr("{n} voci con quantità o unità che non tornano", { n: daVerificare.length })}</span>
                      {mostraPrezzi && importoInGioco(incongruenze) > 0 && <> · {tr("{importo} in gioco", { importo: euro(importoInGioco(incongruenze)) })}</>}
                      {" "}{tr("— apri la voce e correggila, oppure verifica il dato con il progettista. Le proposte incomplete restano da confermare.")}
                    </p>
                  ) : (
                    <p className="flex items-center gap-2 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-900">
                      <Check className="h-3.5 w-3.5" aria-hidden />{tr("Nei numeri del computo non c'è niente che non torni.")}
                    </p>
                  )}
                  {incongruenze.length > 0 && (
                    <ul className="divide-y rounded-md border bg-white text-xs">
                      {incongruenze.map((x, i) => (
                        <li key={`${x.voce_id}-${x.regola}-${i}`} className="grid grid-cols-[4.5rem_1fr_auto] gap-3 px-3 py-2">
                          <span className="tabular-nums text-slate-500">{tr("voce {n}", { n: x.numero.length > 12 ? tr("varie") : x.numero })}</span>
                          <span className="min-w-0">
                            <span className={cn("font-medium", x.gravita === "verifica" ? "text-amber-900" : "text-slate-700")}>{x.titolo}</span>
                            <span className="block text-slate-600">{x.messaggio}</span>
                            {vociComputo.some(v => v.id === x.voce_id) && <button type="button" className="mt-1 font-medium text-primary underline underline-offset-2"
                              onClick={() => { setVoceInRevisione(x.voce_id); setPasso("voci"); }}>{tr("Apri voce {n}", { n: x.numero })}</button>}
                          </span>
                          <span className="tabular-nums text-slate-700">{mostraPrezzi && x.importo ? euro(x.importo) : ""}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              )}

              {passoAttivo === "controllo" && letto && (vociDaChiarire.length > 0 || letto.sommeDaControllare.length > 0) && (
                <section aria-label={tr("Voci da chiarire")} className="space-y-1">
                  <p className="text-xs font-semibold text-slate-900">{tr("Da chiarire prima di comprare ({n})", { n: vociDaChiarire.length + letto.sommeDaControllare.length })}</p>
                  <ul className="divide-y rounded-md border bg-white text-xs">
                    {vociDaChiarire.map((v) => (
                      <li key={v.voce_id} className="grid grid-cols-[4.5rem_1fr] gap-3 px-3 py-2">
                        <span className="tabular-nums text-slate-500">{tr("voce")} {v.numero ?? "—"}</span>
                        <span className="min-w-0">
                          <span className="font-medium text-slate-800">{v.descrizione}</span>
                          <span className="ml-2 text-slate-500">{v.quantita != null && v.quantita > 0 ? `${v.quantita.toLocaleString(intlCampo())} ${v.unita ?? ""}` : tr("senza quantità")}</span>
                          {v.daChiarire.map((d) => <span key={d} className="block text-slate-600">{d}</span>)}
                          <button type="button" className="mt-1 font-medium text-primary underline underline-offset-2"
                            onClick={() => { setVoceInRevisione(v.voce_id); setPasso("voci"); }}>{tr("Apri voce")} {v.numero ?? ""}</button>
                        </span>
                      </li>
                    ))}
                    {letto.sommeDaControllare.map((x) => (
                      <li key={x.chiave} className="grid grid-cols-[4.5rem_1fr] gap-3 px-3 py-2">
                        <span className="tabular-nums text-slate-500">{tr("voci {numeri}", { numeri: x.voci.map((v) => v.numero ?? "—").join(", ") })}</span>
                        <span className="min-w-0">
                          <span className="font-medium text-slate-800">{x.materiale}</span>
                          <span className="block text-slate-600">{tr("Sommato da voci con caratteristiche diverse ({caratteristiche}): se sono articoli diversi, cambia il nome di una delle voci.", { caratteristiche: x.voci.map((v) => v.caratteristiche.join(" · ") || tr("nessuna")).join(" / ") })}</span>
                        </span>
                      </li>
                    ))}
                  </ul>
                </section>
              )}

              {passoAttivo === "fasi" && (
                <section aria-label={tr("Capitoli e fasi")} className="space-y-2">
                  <p className="text-xs text-slate-600">
                    {fasiNuove.length > 0 && !(dati.data?.fasi.length) ? tr("La commessa non ha fasi: ogni capitolo ne diventa una.") : tr("Ogni capitolo va in una fase della commessa.")}{" "}
                    {tr("Le voci di un altro mestiere vanno comunque nella loro fase.")}
                    {suggerimentiAI.isFetching && <span className="ml-2 inline-flex items-center gap-1 text-violet-700"><Loader2 className="h-3 w-3 animate-spin" aria-hidden />{tr("l'AI propone {n}", { n: incerti.length })}</span>}
                    {suggerimentiAI.isError && <span className="ml-2 text-amber-800">{tr("Proposta dell'AI non disponibile: scegli tu la fase.")}</span>}
                  </p>
                  {incerti.length > 0 && permessi.canEditOrders && <Button type="button" size="sm" variant="outline" disabled={!user?.id || suggerimentiAI.isFetching}
                    onClick={() => { if (fasiAiRichieste) void suggerimentiAI.refetch(); else setRichiestaFasiAI({ contesto: contestoFasiAI, richiesta: true }); }}>
                    <Sparkles className="mr-1.5 h-3.5 w-3.5" aria-hidden />{tr("Proponi fasi con l’AI")}
                  </Button>}
                  <ul className="divide-y rounded-md border bg-white">
                    {capitoli.map((c) => {
                      const s = suggerimenti.find((x) => x.capitolo === c);
                      const nuovaAI = s?.nuova_fase && s.nuova_fase !== c ? s.nuova_fase : null;
                      const { tag, nome } = capitoloLeggibile(c);
                      const quante = vociComputo.filter((v) => capitoloVoce(v as never) === c).length;
                      return (
                        <li key={c} className="grid grid-cols-1 items-center gap-2 px-3 py-2 sm:grid-cols-[1fr_auto_20rem]">
                          <span className="min-w-0" title={c}>
                            <span className="flex items-center gap-1.5">
                              {tag && <span className="rounded bg-slate-100 px-1.5 text-[10px] font-semibold text-slate-600">{tag}</span>}
                              <span className="truncate font-medium text-slate-900">{nome}</span>
                            </span>
                            <span className="text-xs text-slate-500">{tr(quante === 1 ? "{n} voce" : "{n} voci", { n: quante })}</span>
                          </span>
                          <span className="text-[11px]">
                            {s && !sicuri.has(c) && (
                              <span className="inline-flex items-center gap-1 rounded-full bg-violet-50 px-2 py-0.5 text-violet-800" title={tr("Suggerimento dell'AI: {motivo}", { motivo: s.motivo })}>
                                <Sparkles className="h-3 w-3" aria-hidden />AI {Math.round(s.confidenza * 100)}%
                              </span>
                            )}
                          </span>
                          <Select value={mappa[c] ?? SENZA} onValueChange={(v) => setMappa({ ...mappa, [c]: v })}>
                            <SelectTrigger className="h-8 text-xs" aria-label={tr("Fase per {capitolo}", { capitolo: c })}><SelectValue /></SelectTrigger>
                            <SelectContent>
                              {(dati.data?.fasi ?? []).map((f) => <SelectItem key={f.id} value={f.id}>{f.name}</SelectItem>)}
                              {nuovaAI && <SelectItem value={NUOVA + nuovaAI}>{tr("Nuova fase «{nome}» (AI)", { nome: nuovaAI })}</SelectItem>}
                              {c !== "Senza capitolo" && <SelectItem value={NUOVA + c}>{tr("Nuova fase «{nome}»", { nome })}</SelectItem>}
                              <SelectItem value={SENZA}>{c === "Senza capitolo" ? tr("Dal testo della voce") : tr("Senza fase")}</SelectItem>
                            </SelectContent>
                          </Select>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              )}

              {passoAttivo === "noli" && (
                <section aria-label={tr("Noli, servizi e ore")} className="space-y-2">
                  <p className="text-xs text-slate-600">{tr("Non sono materiali da ordinare: si contrattano con noleggiatori, imprese e professionisti, per la durata del cantiere.")}</p>
                  <ul className="divide-y rounded-md border bg-white text-xs">
                    {servizi.map((x) => (
                      <li key={x.voce_id} className="grid grid-cols-[7.5rem_1fr_auto] gap-3 px-3 py-2">
                        <span className="font-medium text-slate-700">{tr(ETICHETTA_SERVIZIO[x.tipo])}{x.mesi ? ` · ${tr("{n} mesi", { n: x.mesi.toLocaleString(intlCampo()) })}` : ""}</span>
                        <span className="min-w-0">
                          <span className="block truncate text-slate-800" title={x.descrizione}>{x.numero ? `${x.numero} · ` : ""}{x.descrizione}</span>
                          <span className="block text-slate-500">{x.nota}</span>
                          {x.tipo === "nolo" && mezziPerNolo(x.descrizione, mezziAzienda.data ?? [], orderId).map((m) => (
                            <span key={m.mezzo.id} className={cn("block", m.libero ? "text-emerald-800" : "text-slate-500")}>
                              {m.libero ? tr("L'azienda ce l'ha: {motivo} — assegnalo da Cantiere → Mezzi invece di noleggiare.", { motivo: m.motivo }) : tr("L'azienda ce l'ha, ma: {motivo}", { motivo: m.motivo })}
                            </span>
                          ))}
                        </span>
                        <span className="tabular-nums text-slate-700">{mostraPrezzi && importoServizio(x.voce_id) ? euro(importoServizio(x.voce_id)!) : ""}</span>
                      </li>
                    ))}
                  </ul>
                </section>
              )}

              {passoAttivo === "acquisti" && (
                disponibilita.isError ? <div role="alert" className="rounded-md border border-amber-200 p-3 text-xs">
                  <p>{tr("Non riesco a verificare magazzino e ordini. Il fabbisogno netto non è disponibile.")}</p>
                  <Button type="button" variant="outline" size="sm" className="mt-2" onClick={() => disponibilita.refetch()}>{tr("Riprova la verifica")}</Button>
                </div> : !disponibilita.data ? <p role="status">{tr("Verifico giacenze disponibili, ordini e date delle fasi…")}</p> :
                  <>
                    {variazioni.length > 0 && (
                      <section aria-label={tr("Cambiato rispetto agli articoli confermati")} className="mb-2 rounded-md border border-amber-200 bg-amber-50/70 px-3 py-2 text-xs text-amber-950">
                        <p className="font-semibold">{tr(variazioni.length === 1 ? "Il computo è cambiato su {n} articolo già confermato: restano come li hai confermati, decidi tu se correggerli." : "Il computo è cambiato su {n} articoli già confermati: restano come li hai confermati, decidi tu se correggerli.", { n: variazioni.length })}</p>
                        <ul className="mt-1 max-h-32 space-y-0.5 overflow-auto">
                          {variazioni.map((x) => (
                            <li key={x.order_item_id} className="flex justify-between gap-3">
                              <span className="min-w-0 truncate" title={x.nome}>{x.nome}</span>
                              <span className="shrink-0 tabular-nums">
                                {x.tipo === "non_piu_nel_computo" ? tr("non è più nel computo")
                                  : `${Number(x.prima).toLocaleString(intlCampo())} → ${Number(x.ora).toLocaleString(intlCampo())} ${x.unita ?? ""}`}
                              </span>
                            </li>
                          ))}
                        </ul>
                      </section>
                    )}
                    <PianoAcquistiComputo righe={piano} nomeFase={nomeFase} vociDaScomporre={risultato.senzaScomposizione.length} />
                  </>
              )}

              {passoAttivo === "materiali" && (
                <>
                  {risultato.senzaScomposizione.length > 0 && (
                    <section aria-label={tr("Voci da scomporre")} className="rounded-md border border-violet-200 bg-violet-50/60 text-xs text-violet-950">
                      <div className="flex flex-wrap items-center gap-2 px-3 py-2">
                        <Sparkles className="h-3.5 w-3.5 text-violet-700" aria-hidden />
                        <span className="font-semibold">{tr(risultato.senzaScomposizione.length === 1 ? "{n} voce da scomporre" : "{n} voci da scomporre", { n: risultato.senzaScomposizione.length })}</span>
                        <span className="text-violet-900/80">{tr("le regole non le riconoscono: l'AI propone, tu accendi.")}</span>
                        <button type="button" className="text-violet-800 underline underline-offset-2" onClick={() => setVediSenza((v) => !v)}>{vediSenza ? tr("Nascondi") : tr("Quali")}</button>
                        <Button size="sm" className="ml-auto h-7 text-xs" disabled={proponendo} onClick={proponiAI}>
                          {proponendo ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" aria-hidden /> : <Sparkles className="mr-1.5 h-3.5 w-3.5" aria-hidden />}
                          {proponendo ? tr("L'AI sta proponendo…") : tr("Proponi con l'AI")}
                        </Button>
                      </div>
                      {datiDaChiedere.length > 0 && <ul aria-label={tr("Dati necessari per i materiali")} className="space-y-1 border-t border-amber-200 bg-amber-50 p-3 text-amber-900">
                        {datiDaChiedere.map(d => <li key={d.voce_id}><strong>{vociComputo.find(v => v.id === d.voce_id)?.descrizione_breve.slice(0, 100) ?? d.voce_id}</strong>: {Array.isArray(d.dati_mancanti) ? d.dati_mancanti.join("; ") : tr("Completa le specifiche della voce")}</li>)}
                      </ul>}
                      {vediSenza && (
                        <ul className="max-h-40 divide-y divide-violet-100 overflow-auto border-t border-violet-100 bg-white">
                          {risultato.senzaScomposizione.map((v) => (
                            <li key={v.id} className="flex justify-between gap-2 px-3 py-1">
                              <span className="min-w-0 truncate" title={v.descrizione_breve}>{v.codice_prezzario || v.codice_voce ? `${v.codice_prezzario || v.codice_voce} · ` : ""}{v.descrizione_breve}</span>
                              <span className="shrink-0 tabular-nums text-slate-500">{v.quantita != null ? `${Number(v.quantita).toLocaleString(intlCampo(), { maximumFractionDigits: 2 })} ${v.unita_misura ?? ""}` : ""}</span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </section>
                  )}

              <MaterialiProposti
                materiali={materiali}
                onRettifica={permessi.canEditOrders && user?.id ? (chiave, valori) => {
                  const base = risultato.righe.find(r => r.chiave === chiave); if (!base) return;
                  const c: CorrezioneFabbisogno = { ...valori, chiave, impronta_origini: improntaOriginiFabbisogno(base), utente: user.id, data: new Date().toISOString() };
                  try { applicaCorrezioniFabbisogno([base], { [chiave]: c }); setCorrezioni(a => ({ ...a, [chiave]: c })); setAccese(a => ({ ...a, [chiave]: false })); }
                  catch (e) { toast.error(tr("Rettifica non applicata"), { description: messaggioErrore(e) }); }
                } : undefined}
                onResetRettifica={chiave => { setCorrezioni(a => { const copia = { ...a }; delete copia[chiave]; return copia; }); setAccese(a => ({ ...a, [chiave]: false })); }}
                accesa={accesa}
                setAccese={setAccese}
                perFase={perFase}
                nomeFase={(id) => nomeFase(id === SENZA ? null : id)}
                articoli={dati.data?.catalogo.articoli ?? []}
                listini={dati.data?.catalogo.listini ?? []}
                fornitori={dati.data?.catalogo.fornitori ?? new Map()}
                mostraPrezzi={mostraPrezzi}
                onScegliArticolo={(chiave, sc) => setSceltaArticolo((a) => ({ ...a, [chiave]: sc }))}
                // Il catalogo lo scrive solo chi ha il permesso del listino (RLS at_scrittura: can_edit_settings_pricing).
                onAggiungiAlCatalogo={permessi.canEditSettingsPricing ? aggiungiAlCatalogo : undefined}
                avvisiCosto={mostraPrezzi ? avvisiCosto : undefined}
              />

                  {avvisiAltri.length > 0 && (
                    <section aria-label={tr("Avvisi")} className="rounded-md border border-amber-200 bg-amber-50/70 px-3 py-2 text-xs text-amber-900">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold">{tr("Da guardare ({n})", { n: avvisiAltri.length })}</span>
                      </div>
                      <ul className="mt-1 max-h-32 list-disc space-y-0.5 overflow-auto pl-5">
                        {avvisiAltri.map((a, i) => <li key={i}>{a.messaggio}</li>)}
                      </ul>
                    </section>
                  )}

                  {letto && letto.voci.length > 0 && (
                    <details className="rounded-md border text-xs">
                      <summary className="cursor-pointer px-3 py-1.5 font-medium">{tr("Voce per voce: che cosa nasce da ognuna ({n} senza materiali)", { n: risultato.escluse.length })}</summary>
                      <ul className="max-h-64 divide-y overflow-auto border-t">
                        {letto.voci.map((v) => (
                          <li key={v.voce_id} className="grid grid-cols-[2.5rem_1fr_auto] items-baseline gap-2 px-3 py-1">
                            <span className="tabular-nums text-slate-500">{v.numero ?? ""}</span>
                            <span className="min-w-0">
                              <span className="block truncate" title={v.descrizione}>{v.descrizione}</span>
                              <span className="block truncate text-slate-500" title={v.motivo}>{v.motivo}</span>
                            </span>
                            <span className={cn("shrink-0", v.esito === "da_chiarire" ? "text-amber-800" : v.esito === "materiali" ? "text-emerald-800" : "text-slate-600")}>
                              {v.nature.map((n) => ETICHETTA_NATURA[n]).join(" + ")}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </details>
                  )}
                </>
              )}
            </div>
          )}
        </div>

        {/* Piede fisso: quanti, quanto costano, cosa si ricorda, salva. */}
        <DialogFooter style={{ marginInline: 0, marginBottom: 0, bottom: 0 }} className="flex-row flex-wrap items-center gap-2 border-t bg-slate-50/80 px-5 py-2.5 sm:space-x-0">
          <div style={{ flex: "none" }} className="flex min-w-0 flex-1 flex-wrap items-center gap-x-4 gap-y-1 max-sm:w-full sm:flex-1">
          {risultato && (
            <span className="text-xs tabular-nums text-slate-700">
              <span className="font-semibold text-slate-900">{tr("{proposte} proposte · {preselezionate} preselezionate", { proposte: materiali.length, preselezionate: daSalvare.length })}</span>
              {mostraPrezzi && stima.totale > 0 && <> · {tr("stima")} <span className="font-semibold text-slate-900">{stima.totale.toLocaleString(intlCampo(), { style: "currency", currency: "EUR" })}</span></>}
              {mostraPrezzi && stima.senzaPrezzo > 0 && <span className="text-slate-500"> ({tr("{n} senza prezzo", { n: stima.senzaPrezzo })})</span>}
            </span>
          )}
          {risultato && !!scelto && dati.data?.senzaLavorazioni && (
            <label className="flex items-center gap-2 text-xs text-slate-600">
              <Checkbox checked={conLavorazioni} onCheckedChange={(v) => setConLavorazioni(!!v)} aria-label={tr("Crea anche le lavorazioni dal computo")} />
              <span><span className="font-medium text-slate-800">{tr("Crea anche le lavorazioni")}</span> · {tr("fasi, voci e importi del computo")}</span>
            </label>
          )}
          {righeRicordi.length > 0 && risultato && (
            <label className="flex min-w-0 max-w-md items-center gap-2 text-xs text-slate-600">
              <Checkbox checked={ricorda && (!authorization.hasOverride || !ricordi.approvaAI.length || authorization.approveDecomposition)} disabled={authorization.hasOverride && !!ricordi.approvaAI.length && !authorization.approveDecomposition} onCheckedChange={(v) => setRicorda(!!v)} aria-label={tr("Ricorda per i prossimi computi")} />
              <span className="min-w-0 truncate" title={righeRicordi.join("\n")}>
                <span className="font-medium text-slate-800">{tr("Ricorda per i prossimi computi")}</span> · {righeRicordi.join(" · ")}
              </span>
            </label>
          )}
          </div>
          {bozzaVoce && <button type="button" className="text-xs font-medium text-amber-800 underline" onClick={() => setPasso("voci")}>{tr("Modifica della voce da salvare o annullare")}</button>}
          <div style={{ flex: "none" }} className="flex shrink-0 gap-2 max-sm:w-full max-sm:flex-wrap max-sm:justify-end">
            <Button variant="ghost" size="sm" onClick={() => { if (bozzaVoce) { setPasso("voci"); toast.info(tr("Salva o annulla la modifica della voce.")); } else onOpenChange(false); }}>{tr("Chiudi")}</Button>
            {passoDopo && (
              <Button size="sm" onClick={() => setPasso(passoDopo.id)}>{tr("Avanti: {passo}", { passo: passoDopo.etichetta })}</Button>
            )}
            <Button size="sm" variant={passoDopo ? "outline" : "default"} disabled={!user?.id || !materiali.length || salvando || salvaComputo.isPending || bozzaVoce || dati.data?.rettificheNonLette || (!!scelto && !rettifiche.isSuccess) || !!Object.keys(conflittiRettifiche).length} onClick={salva}>
              {salvando ? tr("Salvo…") : tr("Salva le proposte ({n})", { n: materiali.length })}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
      {apriComputo && companyId && (
        <Dialog open={apriComputo} onOpenChange={setApriComputo}>
          <DialogContent className="max-h-[94vh] max-w-6xl overflow-y-auto">
            <DialogHeader>
              <DialogTitle>{tr("Computo metrico")}</DialogTitle>
              <DialogDescription>{tr("Voci, misure, controllo dei totali, lavoro pubblico e contabilità dei lavori.")}</DialogDescription>
            </DialogHeader>
            <Suspense fallback={<p className="p-4 text-sm text-slate-600">{tr("Carico il computo…")}</p>}>
              <OrderComputoTab orderId={orderId} companyId={companyId} canEdit={permessi.canEditOrders && !scelto?.ripartizione_origine_id}
                canViewAmounts={permessi.canViewOrderAmounts} orderLabel={orderCode} computoInizialeId={scelto?.id} />
            </Suspense>
          </DialogContent>
        </Dialog>
      )}
    </Dialog>
  );
}
