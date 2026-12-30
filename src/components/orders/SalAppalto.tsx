/**
 * SalAppalto — il rendiconto che mandi al committente.
 * ────────────────────────────────────────────────────────────────────────────
 * Prende le righe CONFERMATE di un periodo e le chiude in un documento con un
 * numero progressivo per committente. Dal momento in cui il documento non è più
 * in bozza, quelle righe non si toccano più: è quello che lo rende una prova e
 * non un appunto. Finché il committente non l'ha accettato si può riportare in
 * bozza, scrivendo il motivo; le righe si liberano annullando la bozza.
 *
 * Due modi, scelti sul contratto: per commessa, o un documento al mese con
 * tutte le commesse di quel committente. Lo stesso componente serve i due casi:
 * con `orderId` lavora su una commessa, senza lavora su tutto il committente.
 *
 * La composizione la fa il database in un colpo solo (`appalto_sal_crea`):
 * numero sotto lock e righe agganciate nella stessa transazione, così due
 * persone che compongono nello stesso momento non prendono lo stesso numero.
 *
 * Fase 5 del Modulo Appaltatori (28/10/2026) — vedi docs/piano-commessa-appalto.md.
 */
import type { anteprimaPeriodo } from "@/lib/rendiconti/anteprimaPeriodo";
import { bloccoBozza } from "@/lib/rendiconti/controlliBozza";
import { useState, useEffect, useRef } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  FileText, Plus, Loader2, Trash2, Send, CheckCircle2, Receipt, Lock,
  CalendarPlus, Printer, Link2, Undo2, Unlink, ExternalLink, ShieldCheck,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { useRendicontoAppaltoPDF } from "@/hooks/useRendicontoAppaltoPDF";
import { MandaFirmaDialog, SegnaAccettatoDialog, StatoAccettazione, useRichiesteFirmaRendiconti } from "@/components/orders/AccettazioneRendiconto";
import { AggiungiGiornateDialog } from "@/components/orders/AggiungiGiornate";
import { NotaRiapertura, RiportaInBozzaDialog, useRiapertureRendiconti } from "@/components/orders/RiportaInBozza";
import { raggruppaPerCantiere, prefillFatturaDaRendiconto } from "@/lib/appalto/fattura";
import { leggiCantieriSal, leggiRigheSal } from "@/lib/appalto/righeSal";
import { useToast } from "@/hooks/use-toast";
import { logger } from "@/utils/logger";
import { euro } from "@/lib/clienti/schedaCliente";
import { periodoDaRendicontare, periodoDaRigheInAttesa, STATI_SAL } from "@/lib/appalto/rendiconto";
import { useBillingMode } from "@/contexts/BillingModeContext";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { QuoteCard } from "@/components/marketing/preventivi/ui/builderUI";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export interface Sal {
  id: string; numero: number; stato: string;
  /** L'azienda: serve per creare l'anagrafica del committente alla fattura. */
  company_id?: string | null;
  periodo_dal: string; periodo_al: string;
  totale: number; ritenuta_pct: number; ritenuta: number; netto: number; righe_contate: number;
  order_id: string | null; note: string | null;
  contratto_id: string | null;
  documento_fiscale_id: string | null;
  /** La fattura agganciata, se c'è: serve per dire «quale» e non solo «sì». */
  documenti_fiscali?: { id: string; numero: string; stato: string; imponibile_totale?: number | null; appalto_sal?: QuotaSal[] } | null;
  accettato_da_nome?: string | null;
  accettato_il?: string | null;
  accettato_come?: string | null;
  accettato_nota?: string | null;
  accettato_allegato_path?: string | null;
  /** Il cantiere, quando il rendiconto è di uno solo: con la fatturazione per
      commessa, sulla scheda del committente, senza questo non si capisce a
      quale dei suoi cantieri si riferisca il documento. */
  orders?: { order_code: string | null; description: string | null } | null;
}

interface QuotaSal { id: string; netto: number; numero: number }

function scartoImponibile(imponibile: number | null | undefined, quote: QuotaSal[] | undefined, aggiunta?: Sal) {
  if (imponibile == null || !Array.isArray(quote)) return null;
  const righe = aggiunta ? [...quote.filter(q => q.id !== aggiunta.id), aggiunta] : quote;
  return (Math.round(imponibile * 100) - righe.reduce((s, q) => s + Math.round(q.netto * 100), 0)) / 100;
}

/** Un documento che si può agganciare a un rendiconto. */
interface DocumentoCollegabile {
  id: string; numero: string; tipo: string; stato: string;
  data_emissione: string; totale_documento: number; imponibile_totale: number | null; appalto_sal: QuotaSal[];
}

type Anteprima = ReturnType<typeof anteprimaPeriodo> & {
  gruppi?: { contratto: string | null; righe: number; importo: number; commesse: number; codici: string[] }[];
  separabile?: boolean;
  prima: string | null;
  ultima: string | null;
  versione: string | null;
  senzaPrezzo: number;
  commesse: number;
};

async function leggiAnteprima(cliente: string, ordine: string | null, dal: string | null, al: string | null, signal: AbortSignal) {
  const { data, error } = await supabase.rpc("appalto_sal_anteprima", {
    p_committente_id: cliente, p_order_id: ordine, p_dal: dal, p_al: al,
  }).abortSignal(signal);
  if (error) throw error;
  if (!data) throw new Error("Anteprima non disponibile");
  return data as Anteprima;
}

interface Props {
  committenteId: string | null;
  /** Se c'è, il blocco lavora su questa commessa; se manca, su tutto il committente. */
  orderId?: string | null;
  modoFatturazione?: "per_commessa" | "mensile_cumulativa" | null;
  puoModificare: boolean;
  vedeImporti: boolean;
  /** Dentro un pannello che ha già la sua cornice. */
  senzaCornice?: boolean;
  /** Mostra solo questo rendiconto di periodo (dallo storico), con «Mostra tutti» per gli altri. */
  soloSalId?: string | null;
  /** Ogni volta che cresce apre «Componi il rendiconto»: lo usa la finestra di «Da fatturare»,
   *  che ha il pulsante principale in testa (19/12/2026). Con questa prop il pulsante del blocco sparisce. */
  richiestaComponi?: number;
}

const giornoIT = (iso: string) => {
  const [a, m, g] = iso.split("-");
  return g && m && a ? `${g}/${m}/${a.slice(2)}` : iso;
};

export function SalAppalto({ committenteId, orderId, modoFatturazione, puoModificare, vedeImporti, senzaCornice = false, soloSalId = null, richiestaComponi }: Props) {
  const t = useT();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const permessi = usePermissions();
  const companyId = useAuth().effectiveCompany?.id;
  const blocco = bloccoBozza(permessi);
  const autorizzato = !blocco && puoModificare && vedeImporti;
  const [create, mostraCreate] = useState<string[]>([]);
  const documentoCreato = useRef<HTMLDivElement>(null);
  const fatturazioneEsterna = useBillingMode({ facoltativo: true })?.isExternal ?? false;
  const { stampa, isGenerating } = useRendicontoAppaltoPDF();
  const cumulativoModo = modoFatturazione === "mensile_cumulativa";
  const ordineIniziale = cumulativoModo ? null : orderId ?? null;
  const inAttesa = useQuery({
    queryKey: ["appalto-rendiconto", "estremi", committenteId, ordineIniziale],
    enabled: !!committenteId && autorizzato,
    queryFn: ({signal}) => leggiAnteprima(committenteId!, ordineIniziale, null, null, signal),
  });
  const proposto = inAttesa.data?.prima && inAttesa.data.ultima
    ? periodoDaRigheInAttesa([inAttesa.data.prima, inAttesa.data.ultima])
    : periodoDaRendicontare();

  const [form, setForm] = useState<{ dal: string; al: string; soloQuesta: boolean; note: string } | null>(null);
  // Richiesta dalla finestra che contiene il blocco: si apre il modulo col periodo delle giornate in attesa.
  const [ultimaRichiesta, setUltimaRichiesta] = useState(richiestaComponi ?? 0);
  if (inAttesa.isSuccess && !inAttesa.isFetching && (richiestaComponi ?? 0) !== ultimaRichiesta) {
    setUltimaRichiesta(richiestaComponi ?? 0);
    if (richiestaComponi && autorizzato) setForm({ dal: proposto.dal, al: proposto.al, soloQuesta: !cumulativoModo && !!orderId, note: "" });
  }
  const ordineAnteprima = form?.soloQuesta ? orderId ?? null : null;
  const periodoValido = !!form?.dal && !!form.al && form.dal <= form.al;
  const anteprima = useQuery({
    queryKey: ["appalto-sal-anteprima", "anteprima", committenteId, ordineAnteprima, form?.dal, form?.al],
    enabled: periodoValido && autorizzato && !!committenteId,
    // Nessun aggiornamento silenzioso del documento mentre l'operatore lo verifica.
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    queryFn: ({signal}) => leggiAnteprima(committenteId!, ordineAnteprima, form!.dal, form!.al, signal),
  });
  const gruppi = anteprima.data?.gruppi ?? [];
  const multiplo = !ordineAnteprima && gruppi.length > 1;
  const limitato = multiplo && anteprima.data?.separabile !== true;
  const [daAnnullare, setDaAnnullare] = useState<Sal | null>(null);
  const [daMandare, setDaMandare] = useState<Sal | null>(null);
  const [daAccettare, setDaAccettare] = useState<Sal | null>(null);
  const [daFirmare, setDaFirmare] = useState<Sal | null>(null);
  const [daRiportare, setDaRiportare] = useState<Sal | null>(null);
  const [daRiaprire, setDaRiaprire] = useState<Sal | null>(null);
  const [daAllungare, setDaAllungare] = useState<Sal | null>(null);
  const [daCollegare, setDaCollegare] = useState<Sal | null>(null);
  const [daStaccare, setDaStaccare] = useState<Sal | null>(null);

  const chiave = ["appalto-sal", committenteId, orderId ?? "tutti"];

  const sal = useQuery({
    queryKey: chiave,
    enabled: vedeImporti && !!committenteId,
    queryFn: async (): Promise<Sal[]> => {
      let q = (supabase as any)
        .from("appalto_sal")
        .select(
          "id, company_id, numero, stato, periodo_dal, periodo_al, totale, ritenuta_pct, ritenuta, netto, righe_contate, order_id, note, contratto_id, documento_fiscale_id, accettato_da_nome, accettato_il, accettato_come, accettato_nota, accettato_allegato_path, documenti_fiscali(id, numero, stato, imponibile_totale, appalto_sal!appalto_sal_documento_fiscale_id_fkey(id, numero, netto)), orders(order_code, description)",
        )
        .eq("committente_id", committenteId);
      // Su una commessa interessano i documenti che la riguardano: i suoi, e
      // quelli cumulativi, che possono contenere le sue righe.
      if (orderId) q = q.or(`order_id.eq.${orderId},order_id.is.null`);
      const { data, error } = await q.order("numero", { ascending: false });
      if (error) throw error;
      return (data ?? []) as Sal[];
    },
  });

  const [tuttiSal, setTuttiSal] = useState(false);
  // I rendiconti già fatturati sono archivio: con gli anni diventano decine di schede e nascondono
  // quelli da lavorare. Si vedono a richiesta (19/12/2026); lo storico completo sta in «Storico mensili».
  const tantiSal = (sal.data ?? []).length > 3;
  const elencoSal = create.length ? (sal.data ?? []).filter(s => create.includes(s.id)) : (sal.data ?? []).filter((s) => tuttiSal || (soloSalId ? s.id === soloSalId : !tantiSal || s.stato !== "fatturato"));
  const pronta = create.length > 0 && elencoSal.length === create.length;
  useEffect(() => {
    if (!pronta) return;
    documentoCreato.current?.focus({ preventScroll: true });
    documentoCreato.current?.scrollIntoView?.({ block: "nearest" });
  }, [pronta, create]);
  const nascosti = (sal.data ?? []).length - elencoSal.length;
  const firme = useRichiesteFirmaRendiconti((sal.data ?? []).filter((s) => s.stato === "inviato").map((s) => s.id));
  const riaperture = useRiapertureRendiconti((sal.data ?? []).filter((s) => s.stato === "bozza" || s.stato === "inviato").map((s) => s.id));

  // I rendiconti la cui ritenuta è già nel registro «Ritenute a garanzia» (29/11/2026). Senza,
  // la trattenuta resta solo sul documento e nessuno ricorda di farsela restituire.
  // Solo i rendiconti mostrati qui: senza, si leggevano le ritenute di tutte le aziende visibili.
  const salMostrati = (sal.data ?? []).map((s) => s.id);
  const nelRegistro = useQuery({
    queryKey: ["appalto-sal-ritenute-registro", committenteId, orderId, companyId, salMostrati],
    enabled: !!companyId && vedeImporti && !!committenteId && !!permessi.isAdmin && salMostrati.length > 0,
    queryFn: async (): Promise<Set<string>> => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (supabase as any).from("ritenute_garanzia")
        .select("appalto_sal_id").eq("company_id", companyId).in("appalto_sal_id", salMostrati);
      if (error) throw error;
      return new Set(((data ?? []) as Array<{ appalto_sal_id: string }>).map((r) => r.appalto_sal_id));
    },
  });
  const registraRitenuta = useMutation({
    mutationFn: async (salId: string) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (supabase as any).rpc("appalto_sal_ritenuta_nel_registro", { p_sal: salId });
      if (error) throw new Error(error.message);
      if (!data) throw new Error(t("Niente da registrare: questo rendiconto non trattiene nulla."));
    },
    onSuccess: () => {
      toast({ title: t("Ritenuta registrata: la trovi in Ritenute a garanzia, da svincolare.") });
      void queryClient.invalidateQueries({ queryKey: ["appalto-sal-ritenute-registro"] });
    },
    onError: (e: Error) => toast({ title: t("Ritenuta non registrata"), description: e.message, variant: "destructive" }),
  });

  const componi = useMutation({
    mutationFn: async (f: { dal: string; al: string; soloQuesta: boolean; note: string }) => {
      if (!autorizzato || limitato || !periodoValido || !anteprima.data?.confermate || !anteprima.data.versione || anteprima.data.senzaPrezzo || anteprima.isFetching || anteprima.isError) {
        throw new Error(t("Verifica i dati prima di salvare."));
      }
      const args = {
        p_versione: anteprima.data.versione,
        p_committente_id: committenteId!,
        p_dal: f.dal, p_al: f.al, p_note: f.note.trim() || null,
      };
      if (multiplo) {
        const { data, error } = await supabase.rpc("appalto_sal_crea_per_contratto", args);
        if (error) throw error;
        if (!data?.length) throw new Error(t("Controllo non riuscito"));
        return data;
      }
      const { data, error } = await supabase.rpc("appalto_sal_crea_verificato", {
        ...args, p_order_id: f.soloQuesta && orderId ? orderId : null,
      });
      if (error) throw error;
      if (!data) throw new Error(t("Controllo non riuscito"));
      return [data];
    },
    onSuccess: (ids) => {
      setForm(null);
      mostraCreate(ids);
      setTuttiSal(false);
      queryClient.invalidateQueries({ queryKey: ["appalto-sal"] });
      queryClient.invalidateQueries({ queryKey: ["appalto-rendiconto"] });
      toast({ title: t(ids.length > 1 ? "Bozze salvate" : "Bozza salvata"), description: t("Le righe sono raccolte nella bozza. Si congelano quando segni il rendiconto come mandato.") });
    },
    onError: (e) => {
      logger.error(multiplo ? "appalto_sal_crea_per_contratto" : "appalto_sal_crea_verificato", e);
      void anteprima.refetch();
      void queryClient.invalidateQueries({ queryKey: ["appalto-rendiconto", "azienda-giornalieri"] });
      toast({ title: t("Rendiconto non composto"), description: e && typeof e === "object" && "message" in e ? String(e.message) : t("Riprova"), variant: "destructive" });
    },
  });

  const cambiaStato = useMutation({
    mutationFn: async ({ id, stato }: { id: string; stato: string }) => {
      const { error } = await (supabase as any).from("appalto_sal").update({ stato }).eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["appalto-sal"] });
      queryClient.invalidateQueries({ queryKey: ["appalto-rendiconto"] });
    },
    onError: (e) => toast({ title: t("Stato non cambiato"), description: e instanceof Error ? e.message : t("Riprova"), variant: "destructive" }),
  });

  const annulla = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await (supabase as any).from("appalto_sal").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      mostraCreate([]);
      setDaAnnullare(null);
      queryClient.invalidateQueries({ queryKey: ["appalto-sal"] });
      queryClient.invalidateQueries({ queryKey: ["appalto-rendiconto"] });
      toast({ title: t("Rendiconto annullato"), description: t("Le righe sono tornate libere.") });
    },
    onError: (e) => toast({ title: t("Non annullato"), description: e instanceof Error ? e.message : t("Riprova"), variant: "destructive" }),
  });

  /**
   * La bozza di fattura che nasce dal rendiconto.
   *
   * Non la scrive qui: prepara i dati e li passa all'editor dei documenti, che
   * sa già fare numerazione, riepilogo IVA ed emissione. Duplicare quella
   * logica vorrebbe dire due posti che col tempo dicono numeri diversi.
   */
  const preparaFattura = useMutation({
    mutationFn: async (s: Sal) => {
      const [righe, contrattoRes, committenteRes] = await Promise.all([
        leggiRigheSal(s),
        // Un rendiconto di una commessa senza contratto non ha un contratto da
        // leggere (dal 27/11/2026 il rendiconto vale anche fuori dall'appalto):
        // senza questa guardia la lettura partirebbe con id nullo.
        s.contratto_id
          ? (supabase as any)
              .from("appalto_contratti")
              .select("regime_iva, riferimento_committente, giorni_pagamento")
              .eq("id", s.contratto_id)
              .maybeSingle()
          : Promise.resolve({ data: null, error: null }),
        supabase
          .from("profiles")
          .select("business_name, first_name, last_name, vat_number, fiscal_code, address, city, postal_code, province")
          .eq("id", committenteId!)
          .maybeSingle(),
      ]);
      if (contrattoRes.error) throw contrattoRes.error;
      if (committenteRes.error) throw committenteRes.error;

      const orderIds = [...new Set(righe.map((r) => r.order_id))];
      const cantieriData = await leggiCantieriSal(orderIds);

      const contratto = (contrattoRes.data ?? {}) as {
        regime_iva?: string;
        riferimento_committente?: string | null; giorni_pagamento?: number | null;
      };

      /* L'anagrafica del committente: la fattura deve nascere agganciata a lei,
         non solo col suo nome scritto sopra. Stessa regola dell'editor quando
         si scrive un cliente nuovo: si cerca per P.IVA o codice fiscale dentro
         l'azienda, e se non c'e' si crea. Se qualcosa va storto non si blocca
         la fattura: si va avanti senza, e il cliente si sceglie a mano. */
      const comm = (committenteRes.data ?? {}) as Record<string, string | null>;
      let anagraficaId: string | null = null;
      let anagrafica: Record<string, unknown> | null = null;
      try {
        for (const [colonna, valore] of [
          ["partita_iva", comm.vat_number],
          ["codice_fiscale", comm.fiscal_code],
        ] as Array<[string, string | null | undefined]>) {
          if (!valore || anagraficaId || !s.company_id) continue;
          const { data } = await (supabase as any)
            .from("anagrafiche_native").select("*")
            .eq("company_id", s.company_id!).eq(colonna, valore).eq("attivo", true).limit(1);
          anagrafica = ((data ?? [])[0] as Record<string, unknown> | undefined) ?? null;
          anagraficaId = (anagrafica?.id as string | undefined) ?? null;
        }
        if (!anagraficaId && s.company_id) {
          const nome = (comm.business_name ?? "").trim()
            || [comm.first_name, comm.last_name].filter(Boolean).join(" ").trim();
          const { data } = await (supabase as any)
            .from("anagrafiche_native")
            .insert({
              company_id: s.company_id,
              tipo: "cliente",
              tipo_cliente: "B2B",
              ragione_sociale: nome || "Committente",
              partita_iva: comm.vat_number ?? null,
              codice_fiscale: comm.fiscal_code ?? null,
              indirizzo_via: comm.address ?? null,
              indirizzo_comune: comm.city ?? null,
              indirizzo_cap: comm.postal_code ?? null,
              indirizzo_provincia: comm.province ?? null,
              indirizzo_nazione: "IT",
              cliente_id: committenteId,
              attivo: true,
            })
            .select("id").single();
          anagraficaId = (data?.id as string | undefined) ?? null;
        }
      } catch (e) {
        logger.error("preparaFattura anagrafica", e);
      }

      const proposta = prefillFatturaDaRendiconto({
        anagraficaId,
        anagrafica,
        numero: s.numero,
        periodoDal: s.periodo_dal,
        periodoAl: s.periodo_al,
        cantieri: raggruppaPerCantiere(righe, cantieriData),
        committente: (committenteRes.data ?? {}) as Record<string, string | null>,
        riferimentoCommittente: contratto.riferimento_committente ?? null,
        regimeIva: contratto.regime_iva === "reverse_charge" ? "reverse_charge" : "ordinaria",
        ritenutaPct: Number(s.ritenuta_pct),
        trattenutaSal: Number(s.ritenuta),
        giorniPagamento: contratto.giorni_pagamento ?? null,
      });
      if (Math.round(Number(proposta.imponibile_totale) * 100) !== Math.round(s.netto * 100)) {
        throw new Error("Imponibile diverso dal netto del rendiconto. Verifica gli importi.");
      }
      return proposta;
    },
    onSuccess: (prefilled, s) => {
      // L'aggancio lo chiude l'editor appena il documento esiste: è lì che
      // nasce il suo id. Vedi EditorDocumento, parametro `appalto_sal`.
      navigate(`/azienda/documenti/nuovo?tipo=fattura&appalto_sal=${s.id}`, { state: { prefilled } });
    },
    onError: (e) => {
      logger.error("preparaFattura", e);
      toast({ title: t("Fattura non preparata"), description: e instanceof Error ? e.message : t("Riprova"), variant: "destructive" });
    },
  });

  /**
   * I documenti che si possono ancora agganciare: SOLO quelli di questo
   * committente.
   *
   * Prima l'elenco era di tutte le fatture dell'azienda, comprese quelle di
   * altri clienti: si agganciava al rendiconto di un committente la fattura di
   * un condominio, e il suo incasso finiva nei conti di chi non l'aveva mai
   * ricevuta. Il database adesso lo rifiuta (`appalto_sal_collega_fattura`);
   * qui non si offre nemmeno, perche' un errore che non si puo' tentare e'
   * meglio di un errore spiegato bene.
   *
   * Il filtro passa dall'anagrafica (`cliente_id`), che e' il legame vero; i
   * documenti vecchi senza anagrafica restano fuori dall'elenco e si agganciano
   * dalla fattura, non da qui.
   */
  const collegabili = useQuery({
    queryKey: ["appalto-sal-collegabili", companyId, daCollegare?.id, committenteId],
    enabled: !!daCollegare && !!companyId,
    queryFn: async (): Promise<DocumentoCollegabile[]> => {
      const { data: anagrafiche, error: erroreCliente } = await supabase
        .from("anagrafiche_native").select("id").eq("company_id", companyId!).eq("cliente_id", committenteId);
      if (erroreCliente) throw erroreCliente;
      const ids = ((anagrafiche ?? []) as Array<{ id: string }>).map((a) => a.id);
      if (ids.length === 0) return [];
      const { data, error } = await supabase
        .from("documenti_fiscali")
        .select("id, numero, tipo, stato, data_emissione, totale_documento, imponibile_totale, appalto_sal!appalto_sal_documento_fiscale_id_fkey(id, numero, netto)")
        .eq("company_id", companyId!)
        .is("deleted_at", null)
        .in("anagrafica_id", ids)
        .in("tipo", ["fattura", "fattura_pa", "fattura_riepilogativa", "parcella", "reverse_charge_interno"])
        .not("stato", "in", "(annullata,stornata)")
        .order("data_emissione", { ascending: false })
        .limit(50);
      if (error) throw error;
      return (data ?? []) as DocumentoCollegabile[];
    },
  });

  function avvisoScarto(scarto: number | null) {
    if (!scarto) return null;
    return scarto > 0
      ? t("Imponibile superiore ai rendiconti visibili di {somma}. Verifica se mancano altri collegamenti.", { somma: euro(scarto, true) })
      : t("I rendiconti visibili superano l’imponibile di {somma}. Verifica gli importi.", { somma: euro(-scarto, true) });
  }

  const collega = useMutation({
    mutationFn: async ({ salId, documentoId }: { salId: string; documentoId: string }) => {
      const { error } = await (supabase as any).rpc("appalto_sal_collega_fattura", {
        p_sal_id: salId, p_documento_id: documentoId,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      setDaCollegare(null);
      queryClient.invalidateQueries({ queryKey: ["appalto-sal"] });
      void queryClient.invalidateQueries({ queryKey: ["appalto-conti", companyId] });
      void queryClient.invalidateQueries({ queryKey: ["appalto-sal-collegabili", companyId] });
      toast({ title: t("Fattura agganciata"), description: t("Per includere altri cantieri, collega la stessa fattura ai rispettivi rendiconti.") });
    },
    onError: (e) => toast({ title: t("Non agganciata"), description: e instanceof Error ? e.message : t("Riprova"), variant: "destructive" }),
  });

  const scollega = useMutation({
    mutationFn: async (salId: string) => {
      const { error } = await (supabase as any).rpc("appalto_sal_scollega_fattura", { p_sal_id: salId });
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["appalto-sal"] });
      void queryClient.invalidateQueries({ queryKey: ["appalto-conti", companyId] });
      void queryClient.invalidateQueries({ queryKey: ["appalto-sal-collegabili", companyId] });
      toast({ title: t("Fattura staccata"), description: t("Lo stato del rendiconto resta invariato. La fattura rimane collegata agli eventuali altri rendiconti.") });
    },
    onError: (e) => toast({ title: t("Non staccata"), description: e instanceof Error ? e.message : t("Riprova"), variant: "destructive" }),
  });

  if (!vedeImporti || !committenteId) return null;

  const cumulativo = modoFatturazione === "mensile_cumulativa";

  return (
    <QuoteCard
      className={senzaCornice ? "border-0 p-1 shadow-none hover:shadow-none sm:p-1" : undefined}
      title={t("Rendiconti al committente")}
      icon={<FileText className="h-4 w-4" />}
      subtitle={
        cumulativo
          ? t("Una bozza per contratto")
          : t("Il contratto prevede un rendiconto per commessa.")
      }
      action={autorizzato && !soloSalId && richiestaComponi === undefined ? (
        <Button size="sm" variant="outline" disabled={!inAttesa.isSuccess || inAttesa.isFetching}
          onClick={() => setForm({ dal: proposto.dal, al: proposto.al, soloQuesta: !cumulativo && !!orderId, note: "" })}>
          <Plus className="h-3.5 w-3.5" /> {t("Prepara")} {t("Rendiconto").toLocaleLowerCase()}
        </Button>
      ) : undefined}
    >
      {blocco && !soloSalId && <p role="status" className="mb-2 text-sm font-medium">{t(blocco)}</p>}
      {create.length > 0 && <div tabIndex={-1} ref={documentoCreato} className="mb-2 flex items-center justify-between gap-2 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-900">
        <strong role="status">{t(create.length === 1 ? "Bozza salvata" : "Bozze salvate")} · {create.length}</strong>
        <Button size="sm" variant="outline" onClick={() => mostraCreate([])}>{t("Torna all’elenco")}</Button>
      </div>}
      {create.length > 0 && !pronta ? (
        sal.isFetching ? <Skeleton className="h-20 w-full" /> :
          <p role="alert">{t("Salvataggio riuscito. Ricarica per vedere le bozze.")} <button className="underline" onClick={() => void sal.refetch()}>{t("Riprova")}</button></p>
      ) : sal.isLoading ? (
        <Skeleton className="h-20 w-full" />
      ) : elencoSal.length === 0 && nascosti > 0 ? (
        <p className="text-sm text-slate-500">
          {t("Nessun rendiconto da lavorare: sono tutti fatturati.")}{" "}
          <button type="button" className="underline-offset-2 hover:text-slate-900 hover:underline" onClick={() => setTuttiSal(true)}>
            {t("Mostra anche i {n} già fatturati", { n: nascosti })}
          </button>
        </p>
      ) : elencoSal.length === 0 ? (
        <p className="text-sm text-slate-500">
          {richiestaComponi !== undefined
            ? t("Ancora nessun rendiconto: componilo dal pulsante qui sopra.")
            : t("Nessun rendiconto. Si compone da quello che è già confermato: le righe in bozza restano fuori finché non le guardi.")}
        </p>
      ) : (
        <div className="space-y-2">
          {elencoSal.map((s) => {
            const info = STATI_SAL[s.stato] ?? { etichetta: s.stato, spiega: "" };
            return (
              <div key={s.id} className={cn(
                "rounded-lg border p-3",
                s.stato === "bozza" ? "border-orange-200 bg-card" : "border-slate-200 bg-white",
              )}>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    {/* Un <div>, non un <p>: i Badge sono div e dentro un
                        paragrafo il browser chiude il paragrafo da solo. */}
                    <div className="flex flex-wrap items-center gap-2 font-semibold text-slate-900">
                      {t("N. {numero}", { numero: s.numero })}
                      <Badge variant={s.stato === "bozza" ? "outline" : "secondary"}>{t(info.etichetta)}</Badge>
                      {s.order_id === null
                        ? <Badge variant="outline" className="text-[10px]">{t("Cumulativo")} · {s.contratto_id?.slice(0,8) ?? t("Senza contratto")}</Badge>
                        : <Badge variant="outline" className="max-w-[16rem] truncate text-[10px]"
                                 title={s.orders?.description ?? undefined}>
                            {s.orders?.order_code ?? t("una sola commessa")}
                          </Badge>}
                      {s.stato !== "bozza" && <Lock className="h-3 w-3 text-slate-400" />}
                    </div>
                    <p className="text-xs text-slate-500">
                      {giornoIT(s.periodo_dal)} → {giornoIT(s.periodo_al)} · {t(s.righe_contate === 1 ? "{n} riga" : "{n} righe", { n: s.righe_contate })} · {info.spiega ? t(info.spiega) : ""}
                    </p>
                    {s.note && <p className="mt-0.5 text-xs text-slate-600">{s.note}</p>}
                    {riaperture.get(s.id)?.evento === (s.stato === "inviato" ? "accettazione" : "bozza") && <NotaRiapertura riapertura={riaperture.get(s.id)} />}
                  </div>
                  <div className="text-right">
                    <p className="font-bold tabular-nums text-slate-900">{euro(s.netto, true)}</p>
                    {Number(s.ritenuta) > 0 && (
                      <p className="text-[11px] text-slate-500 tabular-nums">
                        {t("{totale} − {ritenuta} di ritenuta", { totale: euro(s.totale, true), ritenuta: euro(s.ritenuta, true) })}
                      </p>
                    )}
                  </div>
                </div>

                {/* La ritenuta trattenuta su questo rendiconto: finché non è nel registro, nessuno
                    ricorda di farsela restituire (29/11/2026). */}
                {Number(s.ritenuta) > 0 && s.stato !== "bozza" && permessi.isAdmin && nelRegistro.data && (
                  nelRegistro.data.has(s.id)
                    ? (
                      <p className="mt-2 flex items-center gap-1.5 text-xs text-slate-500">
                        <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-emerald-600" aria-hidden="true" />
                        {t("{importo} di ritenuta nel registro: tornano allo svincolo.", { importo: euro(s.ritenuta, true) })}
                      </p>
                    )
                    : (
                      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-md border border-orange-200 bg-card px-2 py-1.5 text-xs">
                        <span>{t("{importo} di ritenuta non sono nel registro: senza, nessuno ricorda di farseli restituire.", { importo: euro(s.ritenuta, true) })}</span>
                        <Button type="button" size="sm" variant="outline" className="h-7 bg-background px-2 text-[11px]"
                          disabled={registraRitenuta.isPending} onClick={() => registraRitenuta.mutate(s.id)}>
                          {registraRitenuta.isPending ? <Loader2 className="h-3 w-3 animate-spin" /> : null}
                          {t("Registra la ritenuta")}
                        </Button>
                      </div>
                    )
                )}

                {/* Fatturato ma senza fattura agganciata. Due strade portano
                    qui e il sistema non le distingue: l'autofattura del
                    committente («L'ha fatturato lui») e uno «Stacca». In
                    entrambi i casi lo stato non torna indietro, e senza una
                    riga come questa la scheda direbbe «è diventato una
                    fattura» indicando il nulla. */}
                {!s.documento_fiscale_id && s.stato === "fatturato" && (
                  <div className="mt-2 rounded-md border border-orange-200 bg-card px-2 py-1.5 text-xs">
                    {t("Nessuna fattura agganciata: o l'ha emessa il committente, o quella che c'era è stata staccata. Lo stato «fatturato» non torna indietro; se la fattura è tua, collegala.")}
                  </div>
                )}

                {/* La fattura agganciata: si dice QUALE, non solo che c'è. */}
                {s.documento_fiscale_id && (
                  <div className="mt-2 flex flex-wrap items-center gap-2 rounded-md bg-slate-50 px-2 py-1.5 text-xs">
                    <Receipt className="h-3.5 w-3.5 text-slate-500" />
                    <Link
                      to={`/azienda/documenti/${s.documento_fiscale_id}/dettaglio`}
                      className="font-medium text-blue-700 underline-offset-2 hover:underline"
                    >
                      {s.documenti_fiscali?.numero ? t("Fattura {numero}", { numero: s.documenti_fiscali.numero }) : t("Fattura collegata")}
                      <ExternalLink className="ml-1 inline h-3 w-3" />
                    </Link>
                    <span className="text-amber-800 dark:text-amber-300">
                      {avvisoScarto(scartoImponibile(s.documenti_fiscali?.imponibile_totale, s.documenti_fiscali?.appalto_sal))}
                    </span>
                    {s.documenti_fiscali?.stato === "bozza" && (
                      <span className="text-slate-500">
                        {t("è ancora una bozza: il rendiconto passa a «fatturato» quando la emetti")}
                      </span>
                    )}
                    {puoModificare && (
                      <Button size="sm" variant="ghost" className="ml-auto h-6 px-2"
                        onClick={() => {
                          /* Su una bozza si stacca e basta. Su una fattura gia'
                             emessa no: il rendiconto resta «fatturato» per
                             sempre — lo stato non torna indietro — e si
                             ritroverebbe senza fattura senza sapere perche'. */
                          if (s.documenti_fiscali?.stato === "bozza") { scollega.mutate(s.id); return; }
                          setDaStaccare(s);
                        }}>
                        <Unlink className="h-3 w-3" /> {t("Stacca")}
                      </Button>
                    )}
                  </div>
                )}

                <div className="mt-2"><StatoAccettazione sal={s} richiesta={firme.get(s.id)} puoModificare={puoModificare} /></div>

                <div className="mt-2 flex flex-wrap gap-2 border-t border-slate-100 pt-2">
                  {/* La stampa è il documento che il committente riceve: c'è
                      sempre, anche su una bozza e anche su un rendiconto chiuso. */}
                  <Button size="sm" variant="outline" disabled={isGenerating} onClick={() => stampa(s.id)}>
                    {isGenerating
                      ? <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      : <Printer className="h-3.5 w-3.5" />}
                    {t("Stampa")}
                  </Button>

                  {puoModificare && s.stato === "bozza" && (
                    <>
                      <Button size="sm" variant="outline" onClick={() => setDaMandare(s)}>
                        <Send className="h-3.5 w-3.5" /> {t("Mandato al committente")}
                      </Button>
                      <Button size="sm" variant="outline" onClick={() => setDaAllungare(s)}>
                        <CalendarPlus className="h-3.5 w-3.5" /> {t("Aggiungi giornate")}
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => setDaAnnullare(s)}>
                        <Trash2 className="h-3.5 w-3.5 text-destructive" /> {t("Annulla")}
                      </Button>
                    </>
                  )}
                  {puoModificare && s.stato === "approvato" && !s.documento_fiscale_id && s.accettato_come !== "firma_elettronica" && (
                    <Button size="sm" variant="ghost" onClick={() => setDaRiaprire(s)}>
                      <Undo2 className="h-3.5 w-3.5" /> {t("Annulla accettazione")}
                    </Button>
                  )}
                  {puoModificare && s.stato === "inviato" && (
                    <>
                      <Button size="sm" variant="outline" onClick={() => setDaAccettare(s)}>
                        <CheckCircle2 className="h-3.5 w-3.5" /> {t("Segna accettato")}
                      </Button>
                      <Button size="sm" variant="outline" onClick={() => setDaFirmare(s)}>
                        <Send className="h-3.5 w-3.5" /> {t("Manda da firmare")}
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => setDaRiportare(s)}>
                        <Undo2 className="h-3.5 w-3.5" /> {t("Riporta in bozza")}
                      </Button>
                    </>
                  )}

                  {/* Fatturare. Due strade, perché i due casi esistono
                      entrambi: la fattura la emetti tu, oppure l'autofattura la
                      fa il committente e tu segni che è andata. */}
                  {puoModificare && s.stato !== "bozza" && !s.documento_fiscale_id && (
                    <>
                      {/* Una fattura da preparare ha senso finché il rendiconto
                          non è già dichiarato fatturato: dopo, quello che manca
                          è il documento da agganciare, non uno nuovo. */}
                      {permessi.canViewBilling && s.stato !== "fatturato" && (
                        <Button size="sm" variant="outline" disabled={preparaFattura.isPending || fatturazioneEsterna}
                          onClick={() => preparaFattura.mutate(s)}>
                          {preparaFattura.isPending
                            ? <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            : <Receipt className="h-3.5 w-3.5" />}
                          {t("Prepara la fattura")}
                        </Button>
                      )}
                      {permessi.canViewBilling && fatturazioneEsterna && s.stato !== "fatturato" && <p className="text-xs text-orange-800">{t("Per usare l'editor serve la")} <Link className="underline" to="/azienda/impostazioni/fatturazione">{t("fatturazione nativa")}</Link>. {t("La modalità attuale è esterna.")}</p>}
                      <Button size="sm" variant="ghost" onClick={() => setDaCollegare(s)}>
                        <Link2 className="h-3.5 w-3.5" /> {t("Collega una fattura già fatta")}
                      </Button>
                      {s.stato === "approvato" && (
                        <Button size="sm" variant="ghost"
                          onClick={() => cambiaStato.mutate({ id: s.id, stato: "fatturato" })}>
                          <CheckCircle2 className="h-3.5 w-3.5" /> {t("L'ha fatturato lui")}
                        </Button>
                      )}
                    </>
                  )}
                </div>
              </div>
            );
          })}
          {!create.length && nascosti > 0 && (
            <button type="button" className="text-xs text-slate-500 underline-offset-2 hover:text-slate-900 hover:underline" onClick={() => setTuttiSal(true)}>
              {soloSalId
                ? t("Mostra anche gli altri {n} rendiconti di questo committente", { n: nascosti })
                : t("Mostra anche i {n} già fatturati", { n: nascosti })}
            </button>
          )}
        </div>
      )}

      {inAttesa.isError && <p role="alert">{t("Controllo non riuscito")} <button className="underline" onClick={() => void inAttesa.refetch()}>{t("Riprova")}</button></p>}
      {richiestaComponi !== ultimaRichiesta && inAttesa.isFetching && <p role="status">{t("Caricamento…")}</p>}
      {/* ─── Comporre ─── */}
      <Dialog open={!!form && autorizzato} onOpenChange={(o) => !o && !componi.isPending && setForm(null)}>
        <DialogContent ampiezza="modulo" struttura="scorrevole">
          <DialogHeader>
            <DialogTitle>{t("Componi il rendiconto")}</DialogTitle>
            <DialogDescription>
              {t("Entrano le righe confermate del periodo che non sono già in un altro rendiconto. Le righe si congelano quando il rendiconto è segnato come mandato.")}
            </DialogDescription>
          </DialogHeader>
          {form && (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label htmlFor="s-dal">{t("Dal")}</Label>
                  <Input id="s-dal" type="date" disabled={componi.isPending} value={form.dal} onChange={(e) => setForm({ ...form, dal: e.target.value })} />
                </div>
                <div>
                  <Label htmlFor="s-al">{t("Al")}</Label>
                  <Input id="s-al" type="date" disabled={componi.isPending} value={form.al} onChange={(e) => setForm({ ...form, al: e.target.value })} />
                </div>
              </div>
              {orderId && (
                <div className="flex items-center justify-between rounded-lg border p-3">
                  <div className="min-w-0 pr-3">
                    <Label className="cursor-pointer">{t("Solo questa commessa")}</Label>
                    <p className="text-xs text-slate-500">
                      {t("Spento, il rendiconto prende tutte le commesse di questo committente nel periodo.")} {t("Una bozza per contratto")}
                    </p>
                  </div>
                  <Switch aria-label={t("Solo questa commessa")} disabled={componi.isPending} checked={form.soloQuesta} onCheckedChange={(v) => setForm({ ...form, soloQuesta: v })} />
                </div>
              )}
              <div role="status" className="space-y-1 rounded-lg bg-muted/50 p-3 text-sm">
                {!periodoValido ? t("Verifica i dati prima di salvare.") :
                  anteprima.isFetching ? t("Caricamento…") :
                  anteprima.isError ? <button type="button" className="underline" onClick={() => void anteprima.refetch()}>{t("Controllo non riuscito")} · {t("Riprova")}</button> :
                  anteprima.data && <>
                    <div className="flex justify-between font-semibold">
                      <span>{t("Anteprima")} · {t("Confermate")} {anteprima.data.confermate}</span>
                      <span>{euro(anteprima.data.importo, true)}</span>
                    </div>
                    <div>{t("Commesse")} · {anteprima.data.commesse}</div>
                    {multiplo && <div className="space-y-1 border-t pt-2">
                      <strong>{t("Bozze separate per contratto")} · {gruppi.length}</strong>
                      {gruppi.map(g => <div key={g.contratto ?? "nessuno"} className="rounded border bg-white p-2">
                        <div className="flex justify-between gap-2">
                          <span>{g.contratto ? t("Contratto") + " · " + g.contratto.slice(0,8) : t("Senza contratto")} · {g.righe} {t("righe")}</span>
                          <strong>{euro(g.importo,true)}</strong>
                        </div>
                        <small>{g.codici.join(" · ")}</small>
                      </div>)}
                      {limitato && <p role="alert">{t("Il profilo consente solo la preparazione per singola commessa. Seleziona Prepara sulla commessa.")}</p>}
                    </div>}
                    {!anteprima.data.confermate && <p>{t("Nessuna riga confermata nel periodo.")}</p>}
                    {anteprima.data.senzaPrezzo > 0 && <p role="alert" className="text-orange-800">
                      {anteprima.data.senzaPrezzo} {t("senza prezzo")} · {t("Apri il giornaliero o la commessa e completa i prezzi.")}
                    </p>}
                    {anteprima.data.categorie.map(c => <div key={c.categoria} className="flex justify-between text-xs text-muted-foreground">
                      <span className="capitalize">{c.categoria}</span><span>{euro(c.importo, true)}</span>
                    </div>)}
                    {anteprima.data.bozze > 0 && <p className="text-orange-800">{t("In bozza")} · {anteprima.data.bozze}</p>}
                  </>}
              </div>
              <div>
                <Label htmlFor="s-note">{t("Note per il committente")}</Label>
                <Textarea disabled={componi.isPending} id="s-note" rows={2} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
              </div>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" disabled={componi.isPending} onClick={() => setForm(null)}>{t("Annulla")}</Button>
            <Button disabled={!autorizzato || limitato || !periodoValido || anteprima.isFetching || anteprima.isError || !anteprima.data?.confermate || !anteprima.data.versione || anteprima.data.senzaPrezzo > 0 || componi.isPending} onClick={() => form && componi.mutate(form)}>
              {componi.isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              {multiplo ? t("Crea e salva le bozze") + " (" + gruppi.length + ")" : t("Crea e salva bozza")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ─── Collegare una fattura già fatta ─── */}
      <Dialog open={!!daCollegare} onOpenChange={(o) => !o && setDaCollegare(null)}>
        <DialogContent ampiezza="spazio" struttura="scorrevole">
          <DialogHeader>
            <DialogTitle>{t("Collega una fattura al rendiconto n. {numero}", { numero: daCollegare?.numero ?? "" })}</DialogTitle>
            <DialogDescription>
              {t("Puoi collegare la stessa fattura a più rendiconti dello stesso committente, anche di cantieri diversi. Ripeti il collegamento per ogni rendiconto. Se la fattura è in bozza, i rendiconti passeranno a «fatturato» quando la emetti.")}
            </DialogDescription>
          </DialogHeader>
          {collegabili.isLoading ? (
            <Skeleton className="h-28 w-full" />
          ) : collegabili.isError ? (
            <p role="alert">{t("Non riesco a leggere le fatture. Riprova prima di crearne un’altra.")}</p>
          ) : (collegabili.data ?? []).length === 0 ? (
            <p className="text-sm text-slate-500">
              {t("Nessuna fattura di questo committente da collegare. Usa")}{" "}
              <strong>{t("Prepara la fattura")}</strong>: {t("nasce già con le righe del rendiconto e intestata a lui.")}
            </p>
          ) : (
            <div className="max-h-80 space-y-1 overflow-y-auto">
              {(collegabili.data ?? []).map((d) => {
                const avviso = avvisoScarto(scartoImponibile(d.imponibile_totale, d.appalto_sal, daCollegare ?? undefined));
                return (
                <button
                  key={d.id}
                  type="button"
                  disabled={collega.isPending || collegabili.isFetching}
                  onClick={() => {
                    if (!daCollegare || (avviso && !window.confirm(avviso + " " + t("Collegare comunque la fattura?")))) return;
                    collega.mutate({ salId: daCollegare.id, documentoId: d.id });
                  }}
                  className="flex w-full items-center justify-between gap-3 rounded-md border border-slate-200 px-3 py-2 text-left hover:bg-slate-50 disabled:opacity-60"
                >
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium text-slate-900">{d.numero}</span>
                    <span className="block text-xs text-slate-500">
                      {giornoIT(d.data_emissione)} · {d.tipo.replace(/_/g, " ")} · {d.stato}
                    </span>
                    {!!d.appalto_sal?.length && <span className="block text-xs">
                      {t("Rendiconti già collegati: {numeri}", { numeri: d.appalto_sal.map(q => q.numero).join(", ") })}
                    </span>}
                    {avviso && <span className="block text-xs text-amber-800 dark:text-amber-300">{avviso}</span>}
                  </span>
                  <span className="shrink-0 text-sm font-semibold tabular-nums text-slate-900">
                    {euro(d.totale_documento, true)}
                  </span>
                </button>
                );
              })}
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setDaCollegare(null)}>{t("Chiudi")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ─── Segnare mandato al committente ───
          Prima bastava un clic: le righe si congelavano e non c'era modo di
          tornare indietro. E il nome del pulsante faceva pensare a un invio,
          che non c'è: lo stato cambia e basta. */}
      <AlertDialog open={!!daMandare} onOpenChange={(o) => !o && setDaMandare(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("Segnare il rendiconto n. {numero} come mandato al committente?", { numero: daMandare?.numero ?? "" })}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("Le {righe} righe restano legate a questo rendiconto e non si modificano. Finché il committente non l'ha accettato puoi riportarlo in bozza. Non parte nessuna email: il documento lo mandi tu, da «Stampa». Dopo potrai segnarlo accettato o mandarlo da firmare.", { righe: daMandare?.righe_contate ?? "" })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("Lascia stare")}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (daMandare) cambiaStato.mutate({ id: daMandare.id, stato: "inviato" });
                setDaMandare(null);
              }}
            >
              {t("Segna mandato")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* ─── Annullare una bozza ─── */}
      <AlertDialog open={!!daAnnullare} onOpenChange={(o) => !o && setDaAnnullare(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("Annullare il rendiconto n. {numero}?", { numero: daAnnullare?.numero ?? "" })}</AlertDialogTitle>
            <AlertDialogDescription>
              {/* Il progressivo è max(numero)+1 per committente: annullando l'ultimo il numero si
                  riprende, annullandone uno in mezzo resta il buco. Qui non si promette quale. */}
              {t("Le {righe} righe tornano libere e modificabili. Il prossimo rendiconto di questo committente prenderà il numero dopo l'ultimo in uso.", { righe: daAnnullare?.righe_contate ?? "" })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("Lascia stare")}</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => daAnnullare && annulla.mutate(daAnnullare.id)}
            >
              {t("Annulla il rendiconto")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* ─── Staccare una fattura gia' emessa ─── */}
      <AlertDialog open={!!daStaccare} onOpenChange={(o) => !o && setDaStaccare(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t("Staccare la fattura {fattura} dal rendiconto n. {numero}?", { fattura: daStaccare?.documenti_fiscali?.numero ?? "", numero: daStaccare?.numero ?? "" })}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t("La fattura non viene toccata: resta emessa, col suo numero e la sua data. Si stacca solo il legame. Il rendiconto però resta «fatturato» — uno stato non torna indietro — e finché non ne colleghi un'altra risulterà fatturato senza fattura. Fallo se hai agganciato quella sbagliata.")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("Lascia stare")}</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => daStaccare && scollega.mutate(daStaccare.id)}
            >
              {t("Stacca la fattura")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      {daAccettare && <SegnaAccettatoDialog sal={daAccettare} onChiudi={() => setDaAccettare(null)} />}
      {daRiportare && <RiportaInBozzaDialog sal={daRiportare} richiesta={firme.get(daRiportare.id)} onChiudi={() => setDaRiportare(null)} />}
      {daRiaprire && <RiportaInBozzaDialog evento="accettazione" sal={daRiaprire} onChiudi={() => setDaRiaprire(null)} />}
      {daAllungare && <AggiungiGiornateDialog sal={daAllungare} onChiudi={() => setDaAllungare(null)} />}
      {daFirmare && <MandaFirmaDialog sal={daFirmare} committenteId={committenteId} onChiudi={() => setDaFirmare(null)} />}
    </QuoteCard>
  );
}

export default SalAppalto;
