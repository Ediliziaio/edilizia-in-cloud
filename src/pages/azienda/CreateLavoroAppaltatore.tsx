/**
 * CreateLavoroAppaltatore — "Nuovo lavoro in appalto"
 * ─────────────────────────────────────────────────────────────────
 * Pagina sbloccata dal Modulo Appaltatori (`appaltatore_module`). Usa lo stesso
 * store `orders` con `order_type='appaltatore_lavoro'`, cosi' la commessa
 * d'appalto eredita fasi, operai, calendario, materiali, allegati e permessi
 * della commessa normale.
 *
 * Fase 2 (28/10/2026) — la pagina non chiede piu' un importo dato per certo.
 * Prima si scelgono committente e contratto, poi il modo di valorizzazione, che
 * decide tutto quello che viene dopo:
 *
 *   A CORPO    importo concordato prima → rate, come una commessa privata.
 *   A MISURA   importo noto alla fine   → una stima e un tetto; le rate
 *              nasceranno dal rendiconto, non da qui.
 *
 * Il contratto e' obbligatorio solo per le commesse a misura: senza il listino
 * del committente non c'e' modo di trasformare giornate e viaggi in un importo.
 *
 * Vedi docs/piano-commessa-appalto.md.
 */
import { lazy, Suspense, useMemo, useState, useEffect, useRef } from "react";
import { lavoroDaContratto } from "@/lib/orders/contrattiDestinazioni";
import { convertiPreventivoInCantiere } from "@/lib/quotes/convertiPreventivoInCantiere";
import { ImportFromQuotePicker } from "@/components/orders/ImportFromQuotePicker";
import { contractInstallmentWarning, type ContractExtract } from "@/lib/orders/contractExtract";
import type { StoredContractFile } from "@/lib/orders/contractPreparation";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft, HardHat, Loader2, MapPin, FileText, Package,
  CalendarDays, Wallet, Save, CheckCircle2, Circle, AlertTriangle,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { parseDecimalITStrict, formatDecimalIT } from "@/lib/parseDecimalIT";
import { etichettaValidita, listinoInVigore } from "@/lib/listino/validitaListino";
import { oggiInItalia } from "../../../shared/silvio-commessa/date";
import { salvaLavoroConRate, recuperaScritturaLavoro, conservaScritturaLavoro, completaScritturaLavoro, type ScritturaLavoro } from "@/lib/appalto/creaLavoro";
import { geocodeBestEffort } from "@/lib/geo/geocodeBestEffort";
import { CampoIndirizzo } from "@/components/shared/CampoIndirizzo";
import { useToast } from "@/hooks/use-toast";
import { useAppaltatoreModuleEnabled } from "@/hooks/useAppaltatoreModule";
import { logger } from "@/utils/logger";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  QuotePageHeader, QuoteCard, QuotePrimaryButton,
} from "@/components/marketing/preventivi/ui/builderUI";
import {
  type Installment,
  createDefaultInstallments,
  installmentsToLegacyColumns,
} from "@/lib/orderUtils";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";
import { messaggioErrore } from "@/lib/messaggioErrore";

type LavoroPaymentMode = "single" | "installments";
type Valorizzazione = "a_corpo" | "a_misura";
const ContractImportDialog = lazy(() => import("@/components/orders/ContractImportDialog").then(m => ({ default: m.ContractImportDialog })));

/** Le date si scrivono come le legge chi le legge: 01/10/2026, non 2026-10-01. */
const giornoIT = (iso: string | null | undefined): string => {
  if (!iso) return "—";
  const [a, m, g] = iso.slice(0, 10).split("-");
  return g && m && a ? `${g}/${m}/${a}` : iso;
};

interface AppaltatoreOption {
  id: string;
  business_name: string | null;
  fiscal_code: string | null;
}

interface ContrattoOption {
  id: string;
  nome: string;
  valido_dal: string;
  valido_al: string | null;
  attivo: boolean;
  giorni_pagamento: number;
  modo_fatturazione: "per_commessa" | "mensile_cumulativa";
  include_fornitura: boolean;
  riferimento_committente: string | null;
}



const toIsoDate = (d: string) => (d ? d : null);

export default function CreateLavoroAppaltatore() {
  const { effectiveCompany, user } = useAuth();
  return <ModuloLavoroAppaltatore key={`${effectiveCompany?.id ?? ""}:${user?.id ?? ""}`} />;
}

function ModuloLavoroAppaltatore() {
  const t = useT();
  const navigate = useNavigate();
  const { effectiveCompany, user } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const featureEnabled = useAppaltatoreModuleEnabled();

  const companyId = effectiveCompany?.id ?? null;
  const [scritturaIniziale] = useState(() => recuperaScritturaLavoro(companyId, user?.id));
  const scritturaRef = useRef<ScritturaLavoro | null>(scritturaIniziale);
  const invioInCorso = useRef(false);
  const iniziale = (campo: string, fallback = "") => String(scritturaIniziale?.ordine[campo] ?? fallback);

  // ── Form state (skeleton — niente RHF per la prima iterazione) ──
  /* `?committente=…`: ci si arriva dall'avviso di «Nuova Commessa», quando il
     cliente scelto li' e' un committente. Arrivare con la scelta gia' fatta
     evita di ricercarlo in un menu di centocinquanta nomi. */
  const [parametri] = useSearchParams();
  const [customerId, setCustomerId] = useState<string>(iniziale("customer_id", parametri.get("committente") ?? ""));
  const [orderCode, setOrderCode] = useState(iniziale("order_code"));
  const [description, setDescription] = useState(iniziale("description"));
  const [workAddress, setWorkAddress] = useState(iniziale("work_address"));
  // Le coordinate dell'indirizzo scelto tra i suggerimenti: valgono finché il testo resta quello scelto.
  const [workCoords, setWorkCoords] = useState<{ testo: string; lat: number; lng: number } | null>(null);
  const [workDescription, setWorkDescription] = useState(iniziale("work_description"));
  const [materialsLocation, setMaterialsLocation] = useState(iniziale("materials_location"));
  const [workStartDate, setWorkStartDate] = useState(iniziale("work_start_date"));
  const [workEndDate, setWorkEndDate] = useState(iniziale("work_end_date"));
  const [totalAmount, setTotalAmount] = useState(iniziale("total_amount"));
  const [vatRate, setVatRate] = useState(iniziale("vat_rate", "22"));
  const [internalNotes, setInternalNotes] = useState(iniziale("internal_notes"));
  const [salvataggioIniziato, setSalvataggioIniziato] = useState(!!scritturaIniziale);
  const [importAi, setImportAi] = useState(false);
  const daPreventivo = useMutation({
    mutationFn: async (quoteId: string) => convertiPreventivoInCantiere(quoteId),
    onSuccess: (esito) => {
      if (esito.avviso) toast({ title: t("Commessa creata, ma non completa"), description: esito.avviso });
      else toast({ title: t("Commessa creata dal preventivo") });
      navigate(`/azienda/ordini/${esito.orderId}`);
    },
    onError: (e) => toast({ title: t("Commessa non creata"), description: messaggioErrore(e), variant: "destructive" }),
  });
  const [originaleAi, setOriginaleAi] = useState<StoredContractFile | null>(scritturaIniziale?.documento ?? null);
  const [avvisiAi, setAvvisiAi] = useState<string[]>([]);
  const [scelteAiConfermate, setScelteAiConfermate] = useState(!scritturaIniziale?.documento);
  const [statoImportAi, setStatoImportAi] = useState("");
  const saltaStrutturaRate = useRef(false);
  const { data: statiImportAi = [] } = useQuery({
    queryKey: ["stati-import-appaltatore", companyId], enabled: !!companyId && !!originaleAi,
    queryFn: async () => { const { data, error } = await supabase.from("order_statuses").select("id, name").eq("company_id", companyId!).order("position"); if (error) throw error; return data ?? []; },
  });

  // ── Il contratto del committente e il modo di valorizzazione ────
  /**
   * Quello che l'utente ha scelto a mano. Il contratto EFFETTIVO si deriva
   * (vedi `contrattoId` sotto): cambiato committente, una scelta che non
   * appartiene al nuovo elenco smette da sola di valere. Prima era un effetto
   * che riscriveva lo stato, cioè un render in più e un errore eslint.
   */
  const [contrattoManuale, setContrattoManuale] = useState<string>(iniziale("appalto_contratto_id"));
  const [valorizzazione, setValorizzazione] = useState<Valorizzazione>(iniziale("valorizzazione") === "a_misura" ? "a_misura" : "a_corpo");
  const [tetto, setTetto] = useState(iniziale("tetto_importo"));
  const [rifCommittente, setRifCommittente] = useState(iniziale("riferimento_committente"));

  // ── Pagamenti: rate / unica / acconto+saldo ─────────────────────
  const [paymentMode, setPaymentMode] = useState<LavoroPaymentMode>((scritturaIniziale?.rate.length ?? 0) > 1 ? "installments" : "single");
  const [numInstallments, setNumInstallments] = useState<number>(Math.max(2, scritturaIniziale?.rate.length ?? 2)); // 2=acconto+saldo, 3=acconto1+acconto2+saldo
  const [installments, setInstallments] = useState<Installment[]>(
    scritturaIniziale ? scritturaIniziale.rate as unknown as Installment[] : createDefaultInstallments("standard", 1) // default: solo saldo
  );

  /**
   * Testo grezzo dei campi importo rata (2026-07-25).
   *
   * Prima il campo mostrava `String(inst.amount)` e parsava a ogni tasto:
   * il numero riscritto nel campo cancellava il separatore appena digitato,
   * quindi "1,5" diventava prima "1" e poi 15. Ora si digita libero e il
   * parse avviene all'uscita dal campo, che restituisce a video il valore
   * interpretato in formato italiano.
   */
  const [rawInstallmentAmounts, setRawInstallmentAmounts] = useState<Record<number, string>>({});

  // Sincronizza la struttura delle rate quando cambia mode/numero rate
  useEffect(() => {
    if (scritturaRef.current) return;
    if (saltaStrutturaRate.current) { saltaStrutturaRate.current = false; return; }
    const target = paymentMode === "single" ? 1 : numInstallments;
    setInstallments((prev) => {
      const next = createDefaultInstallments("standard", target);
      // Riusa importi/date esistenti dove possibile
      const existingDeposits = prev.filter((i) => i.type === "deposit");
      const existingBalance = prev.find((i) => i.type === "balance");
      return next.map((inst) => {
        if (inst.type === "deposit") {
          const match = existingDeposits[inst.position];
          if (match) {
            return {
              ...inst,
              amount: match.amount,
              expected_date: match.expected_date,
              is_paid: match.is_paid,
              paid_date: match.paid_date,
            };
          }
        }
        if (inst.type === "balance" && existingBalance) {
          return {
            ...inst,
            expected_date: existingBalance.expected_date,
            is_paid: existingBalance.is_paid,
            paid_date: existingBalance.paid_date,
          };
        }
        return inst;
      });
    });
    // Il testo grezzo è indicizzato per posizione: se la struttura cambia
    // resterebbe appiccicato a una rata diversa (o a una azzerata). Si
    // svuota e i campi tornano a leggere l'importo effettivo della rata.
    setRawInstallmentAmounts({});
  }, [paymentMode, numInstallments]);

  // Helper update rata
  const updateInstallment = (position: number, patch: Partial<Installment>) => {
    setInstallments((prev) =>
      prev.map((i) => (i.position === position ? { ...i, ...patch } : i))
    );
  };

  const handleInstallmentAmountBlur = (position: number) => {
    const testo = rawInstallmentAmounts[position] ?? "";
    const v = testo.trim() ? parseDecimalITStrict(testo) : 0;
    updateInstallment(position, { amount: v });
    setRawInstallmentAmounts((prev) => ({
      ...prev,
      [position]: Number.isNaN(v) ? testo : v > 0 ? formatDecimalIT(v) : "",
    }));
  };

  /**
   * Il codice del lavoro: il riepilogo diceva «Auto» e poi non lo generava
   * nessuno, cosi' il lavoro nasceva senza codice e in elenco, sul rendiconto e
   * sulla scheda del committente si leggeva «—». Stessa RPC della commessa
   * normale (`prossimo_numero_commessa`), stesso patto: il campo resta
   * modificabile e quello scritto a mano vince.
   */
  const codiceSuggerito = useQuery({
    queryKey: ["prossimo-numero-commessa", companyId],
    enabled: !!companyId,
    staleTime: 0,
    queryFn: async (): Promise<string | null> => {
      const { data, error } = await supabase.rpc("prossimo_numero_commessa", { p_company_id: companyId });
      if (error) return null;
      return (data as string | null) ?? null;
    },
  });
  const codicePrecompilato = useRef(false);
  useEffect(() => {
    // Solo una stringa: un suggerimento storto non deve poter mandare in
    // errore il campo (`orderCode.trim()` sta anche nel riepilogo).
    const suggerito = typeof codiceSuggerito.data === "string" ? codiceSuggerito.data.trim() : "";
    if (scritturaRef.current || codicePrecompilato.current || !suggerito) return;
    codicePrecompilato.current = true;
    setOrderCode((attuale) => (attuale.trim() ? attuale : suggerito));
  }, [codiceSuggerito.data]);

  // ── Lista appaltatori già censiti per la company corrente ─────
  const { data: appaltatori = [], isLoading: loadingAppaltatori } = useQuery({
    queryKey: ["appaltatori-list", companyId],
    queryFn: async (): Promise<AppaltatoreOption[]> => {
      if (!companyId) return [];
      const { data, error } = await supabase
        .from("profiles")
        .select("id, business_name, fiscal_code")
        .eq("customer_type", "appaltatore")
        .eq("company_id", companyId)
        .order("business_name", { ascending: true });
      if (error) throw error;
      return (data || []) as AppaltatoreOption[];
    },
    enabled: !!companyId && featureEnabled,
  });

  // ── Contratti del committente scelto ───────────────────────────
  const { data: contratti = [], isLoading: loadingContratti } = useQuery({
    queryKey: ["appalto-contratti-committente", companyId, customerId],
    queryFn: async (): Promise<ContrattoOption[]> => {
      if (!companyId || !customerId) return [];
      const { data, error } = await supabase
        .from("appalto_contratti")
        .select("id, nome, valido_dal, valido_al, attivo, giorni_pagamento, modo_fatturazione, include_fornitura, riferimento_committente")
        .eq("company_id", companyId)
        .eq("committente_id", customerId)
        .order("valido_dal", { ascending: false });
      if (error) throw error;
      return (data ?? []) as ContrattoOption[];
    },
    enabled: !!companyId && !!customerId && featureEnabled,
  });

  /**
   * Il contratto su cui la commessa nasce: quello scelto a mano se appartiene
   * ancora a questo committente, altrimenti quello valido oggi.
   */
  const giornoListino = oggiInItalia();
  const contrattoId = useMemo(() => {
    if (contrattoManuale && contratti.some((c) => c.id === contrattoManuale)) return contrattoManuale;
    return contratti.find(c => listinoInVigore(c, giornoListino))?.id ?? "";
  }, [contrattoManuale, contratti, giornoListino]);

  const contrattoScelto = useMemo(
    () => contratti.find((c) => c.id === contrattoId) ?? null,
    [contratti, contrattoId],
  );

  // ── Validazione date (soft) ────────────────────────────────────
  const dateError = useMemo(() => {
    if (workStartDate && workEndDate && workEndDate < workStartDate) {
      return t("La data di fine lavori non può precedere quella di inizio.");
    }
    return null;
  }, [workStartDate, workEndDate, t]);

  // ── Importi pagamento (saldo = totale - somma acconti) ──────────
  const totalNum = useMemo(() => {
    const v = totalAmount ? parseDecimalITStrict(totalAmount) : 0;
    return Number.isNaN(v) ? 0 : v;
  }, [totalAmount]);

  // Anche Invio dalla tastiera deve usare il testo corrente, senza attendere il blur.
  const rateCorrenti = useMemo(() => installments.map(i => {
    const raw = rawInstallmentAmounts[i.position];
    return i.type === "deposit" && raw !== undefined
      ? { ...i, amount: raw.trim() ? parseDecimalITStrict(raw) : 0 } : i;
  }), [installments, rawInstallmentAmounts]);

  const depositsSum = useMemo(
    () =>
      rateCorrenti
        .filter((i) => i.type === "deposit")
        .reduce((acc, i) => acc + (Number.isFinite(i.amount) ? i.amount : 0), 0),
    [rateCorrenti]
  );

  const totalGross = Math.round(totalNum * (1 + Number(vatRate) / 100) * 100) / 100;
  const saldoDichiarato = rateCorrenti.find(i => i.type === "balance" && i.amount_from_contract);
  const balanceComputed = saldoDichiarato?.amount ?? Math.max(0, Math.round((totalGross - depositsSum) * 100) / 100);

  const paymentError = useMemo(() => {
    if (rateCorrenti.some(i => !Number.isFinite(i.amount) || i.amount < 0)) return t("Controlla gli importi delle rate: devono essere numeri non negativi.");
    if (totalNum > 0 && depositsSum > totalGross + 0.005) {
      return t("La somma degli acconti supera l'importo totale.");
    }
    if (originaleAi) return contractInstallmentWarning(rateCorrenti.map(i => ({ amount: i.type === "balance" ? balanceComputed : i.amount })), totalGross);
    return null;
  }, [totalNum, totalGross, depositsSum, rateCorrenti, originaleAi, balanceComputed, t]);

  const aMisura = valorizzazione === "a_misura";

  const importiError = totalAmount.trim() && (!Number.isFinite(parseDecimalITStrict(totalAmount)) || parseDecimalITStrict(totalAmount) < 0)
    ? t("Inserisci un importo valido, per esempio 1.000,50.")
    : aMisura && tetto.trim() && (!Number.isFinite(parseDecimalITStrict(tetto)) || parseDecimalITStrict(tetto) < 0)
      ? t("Inserisci un tetto valido, maggiore o uguale a zero.") : null;

  /**
   * A misura il contratto serve davvero: l'importo nasce dalle tariffe del
   * committente, e senza listino non c'e' niente da cui farlo nascere. A corpo
   * no: un importo concordato a voce resta una commessa valida.
   */
  const contrattoMancante = aMisura && !contrattoId;

  const canSubmit =
    !!companyId &&
    !!customerId &&
    (!originaleAi || (scelteAiConfermate && !!vatRate.trim() && !!statoImportAi)) &&
    description.trim().length > 0 &&
    !dateError &&
    !importiError &&
    !contrattoMancante &&
    (aMisura || !paymentError);

  // ── Mutation: insert orders + installments + redirect ──────────
  const createMutation = useMutation({
    mutationFn: async () => {
      if (!companyId || !user?.id) throw new Error(t("Sessione o azienda non disponibile."));
      if (scritturaRef.current) {
        return { id: await salvaLavoroConRate(supabase, scritturaRef.current) };
      }
      if (!customerId) throw new Error(t("Seleziona un appaltatore."));
      if (originaleAi && (!scelteAiConfermate || !vatRate.trim() || !statoImportAi || (!aMisura && paymentError))) throw new Error(paymentError || t("Conferma committente, contratto/listino, modalità, IVA e stato iniziale letti dal documento."));

      const totalVal = totalAmount ? parseDecimalITStrict(totalAmount) : 0;
      if (Number.isNaN(totalVal) || totalVal < 0) {
        throw new Error(t("Importo non valido."));
      }

      /**
       * A misura non si scrivono rate: l'importo non c'e' ancora, e una rata
       * sull'importo stimato diventerebbe una scadenza finta nel previsionale
       * di cassa. La scadenza vera nasce sulla FATTURA del rendiconto, dai
       * giorni di pagamento del contratto: metterla anche qui farebbe contare
       * lo stesso incasso due volte.
       */
      const installmentsForSave: Installment[] = aMisura
        ? []
        : rateCorrenti.map((i): Installment => ({ ...i, amount: i.type === "balance" ? balanceComputed : i.amount, is_paid: false, paid_date: null }));
      const legacy = aMisura ? {} : installmentsToLegacyColumns(installmentsForSave);
      const coordinateScelte = workCoords && workCoords.testo === workAddress.trim()
        ? { work_lat: workCoords.lat, work_lng: workCoords.lng }
        : null;

      const payload = {
        company_id: companyId,
        customer_id: customerId,
        order_code: orderCode.trim() || null,
        description: description.trim(),
        total_amount: totalVal,
        ...legacy,
        vat_rate: Number(vatRate),
        payment_type: aMisura ? "balance" : paymentMode === "single" ? "balance" : "standard",
        // Campi specifici Modulo Appaltatori
        order_type: "appaltatore_lavoro",
        valorizzazione,
        appalto_contratto_id: contrattoId || null,
        tetto_importo: aMisura && tetto ? parseDecimalITStrict(tetto) : null,
        riferimento_committente: rifCommittente.trim() || null,
        work_address: workAddress.trim() || null,
        ...coordinateScelte,
        work_description: workDescription.trim() || null,
        materials_location: materialsLocation.trim() || null,
        work_start_date: toIsoDate(workStartDate),
        work_end_date: toIsoDate(workEndDate),
        internal_notes: internalNotes.trim() || null,
      };

      if (!scritturaRef.current) {
        let queryStato = supabase.from("order_statuses").select("id").eq("company_id", companyId);
        if (originaleAi) queryStato = queryStato.eq("id", statoImportAi);
        const stato = await queryStato.order("is_default", { ascending: false, nullsFirst: false }).order("position", { ascending: true }).limit(1).maybeSingle();
        if (stato.error) throw stato.error;
        if (!stato.data) throw new Error(t("Configura almeno uno stato commessa prima di creare il lavoro."));
        const orderId = crypto.randomUUID();
        scritturaRef.current = {
          ordine: { ...payload, id: orderId, current_status_id: stato.data.id, created_by: user?.id },
          rate: installmentsForSave.map((i) => ({
            id: crypto.randomUUID(), order_id: orderId,
            position: i.position, label: i.label, type: i.type, amount: i.amount,
            is_paid: i.is_paid, paid_date: i.paid_date || null,
            expected_date: i.expected_date || null,
          })),
          documento: originaleAi,
        };
        setSalvataggioIniziato(true);
      }
      try {
        conservaScritturaLavoro(scritturaRef.current, user.id);
      } catch {
        scritturaRef.current = null;
        setSalvataggioIniziato(false);
        throw new Error(t("Non riesco a conservare il tentativo in questo browser. Il lavoro non è stato inviato: abilita il salvataggio locale e riprova."));
      }
      const orderId = await salvaLavoroConRate(supabase, scritturaRef.current);

      // Geocoding automatico cantiere (best-effort, in background):
      // popola work_lat/lng senza bloccare la creazione del lavoro. Non serve
      // se l'indirizzo è stato scelto tra i suggerimenti: le coordinate ci sono già.
      if (workAddress.trim() && !coordinateScelte) {
        void geocodeBestEffort([workAddress]).then((coords) => {
          if (!coords) return;
          return supabase
            .from("orders")
            .update({ work_lat: coords.lat, work_lng: coords.lng } as never)
            .eq("id", orderId);
        }).catch(() => { /* geocoding best-effort: non bloccante */ });
      }

      return { id: orderId } as { id: string };
    },
    onSuccess: (order) => {
      if (scritturaRef.current && user?.id) {
        try { completaScritturaLavoro(scritturaRef.current, user.id); }
        catch { logger.warn("Creazione completata; tentativo locale ancora conservato."); }
      }
      queryClient.invalidateQueries({ queryKey: ["orders"] });
      toast({
        title: t("Lavoro creato"),
        description: t("Il lavoro per appaltatore è stato registrato."),
      });
      navigate(`/azienda/ordini/${order.id}`);
    },
    onSettled: () => { invioInCorso.current = false; },
    onError: (err) => {
      // Una risposta SQL esplicita conferma il rollback: si può correggere il modulo.
      // Con errori di rete l'esito resta incerto e conserviamo lo stesso tentativo.
      if (/^[0-9A-Z]{5}$/.test(String((err as {code?: string})?.code ?? "")) && scritturaRef.current && user?.id) {
        try {
          completaScritturaLavoro(scritturaRef.current, user.id);
          scritturaRef.current = null;
          setSalvataggioIniziato(false);
        } catch { /* Conserva il recupero se il browser non consente di cancellarlo. */ }
      }
      logger.error("Create lavoro appaltatore error:", err);
      toast({
        title: t("Errore"),
        description: (err as { message?: string })?.message || t("Errore durante la creazione. Riprova per completare lo stesso lavoro."),
        variant: "destructive",
      });
    },
  });

  const invia = () => {
    if (invioInCorso.current || (!canSubmit && !scritturaRef.current)) return;
    invioInCorso.current = true;
    createMutation.mutate();
  };

  const applicaContratto = (ex: ContractExtract, _file?: File | null, source?: StoredContractFile | null) => {
    if (ex.valuta && ex.valuta !== "EUR") { toast({ title: t("Valuta da convertire"), description: t("Converti il documento in euro prima di applicarlo."), variant: "destructive" }); return; }
    const proposta = lavoroDaContratto(ex, valorizzazione);
    const modo = proposta.rate.length > 1 ? "installments" : "single";
    const numero = Math.max(2, proposta.rate.length);
    saltaStrutturaRate.current = modo !== paymentMode || numero !== numInstallments;
    setPaymentMode(modo); setNumInstallments(numero);
    setInstallments(proposta.rate.length ? proposta.rate : createDefaultInstallments("standard", 1));
    setRawInstallmentAmounts({}); setValorizzazione(proposta.valorizzazione);
    setDescription(ex.descrizione_lavori); setWorkDescription(ex.descrizione_lavori);
    setWorkAddress(ex.indirizzo_cantiere ?? ""); setWorkCoords(null);
    setWorkStartDate(ex.data_inizio_lavori ?? ""); setWorkEndDate(ex.data_fine_lavori ?? "");
    setTotalAmount(proposta.importo == null ? "" : formatDecimalIT(proposta.importo));
    setVatRate(proposta.aliquota == null ? "" : String(proposta.aliquota));
    setTetto(proposta.tetto == null ? "" : formatDecimalIT(proposta.tetto));
    setRifCommittente(proposta.riferimento); setOriginaleAi(source ?? null); setScelteAiConfermate(false); setStatoImportAi("");
    setAvvisiAi(proposta.avvisi);
    setInternalNotes(n => [n, `IMPORT AI — ${source?.name ?? "contratto"}. Committente letto: ${ex.cliente.nome_completo || "da confermare"}.`, ex.summary, ...proposta.avvisi].filter(Boolean).join("\n"));
  };

  // ── Riepilogo live (DEVE stare prima di ogni early return per
  //     rispettare le rules-of-hooks di React) ────────────────────
  const selectedAppaltatore = appaltatori.find((a) => a.id === customerId);
  const totalForSummary = totalAmount
    ? parseDecimalITStrict(totalAmount)
    : 0;
  const formattedTotal = !Number.isNaN(totalForSummary) && totalForSummary > 0
    ? new Intl.NumberFormat(intlCampo(), { style: "currency", currency: "EUR", useGrouping: "always" }).format(totalForSummary)
    : null;
  const durationDays = useMemo(() => {
    if (!workStartDate || !workEndDate || dateError) return null;
    const start = new Date(workStartDate);
    const end = new Date(workEndDate);
    const diff = Math.round((end.getTime() - start.getTime()) / 86400000) + 1;
    return diff > 0 ? diff : null;
  }, [workStartDate, workEndDate, dateError]);

  // ── Guard: feature disattivata → redirect alla lista commesse ────
  if (!featureEnabled) {
    return (
      <div className="space-y-4 max-w-xl">
        <Alert variant="destructive">
          <AlertDescription>
            {t("Il Modulo Appaltatori non è attivo per questa azienda. Chiedi al superadmin di abilitarlo dal pannello feature flag.")}
          </AlertDescription>
        </Alert>
        <Button variant="outline" onClick={() => navigate("/azienda/ordini")}>
          <ArrowLeft className="h-4 w-4 mr-2" />
          {t("Torna alle commesse")}
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <QuotePageHeader
        icon={<HardHat className="h-5 w-5" />}
        title={t("Nuovo lavoro in appalto")}
        subtitle={t("Il lavoro che un'impresa committente ti passa.")}
        chips={
          <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 text-amber-800 px-2 py-0.5 max-md:hidden text-[11px] font-semibold uppercase tracking-wide">
            <HardHat className="h-3 w-3" />
            {t("Modulo Appaltatori")}
          </span>
        }
        actions={
          <Button variant="outline" size="sm" className="max-md:hidden" onClick={() => navigate(-1)}>
            <ArrowLeft className="h-4 w-4 mr-2" />
            {t("Annulla")}
          </Button>
        }
      />

      <div className="space-y-3 rounded-lg border bg-card p-4">
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" disabled={salvataggioIniziato} onClick={() => setImportAi(true)}>{t("Carica contratto (AI)")}</Button>
          {/* Da un preventivo accettato del committente (14/11/2026): la commessa nasce dal preventivo come dalla sua
              scheda, in appalto a corpo col contratto in corso (converti-preventivo-cantiere). */}
          <ImportFromQuotePicker customerId={customerId || null} disabled={salvataggioIniziato || !customerId || daPreventivo.isPending}
            onSelect={(qid) => daPreventivo.mutate(qid)} />
          {!customerId && <span className="self-center text-xs text-muted-foreground">{t("Scegli il committente per importare un suo preventivo.")}</span>}
          {daPreventivo.isPending && <span role="status" className="self-center text-xs text-muted-foreground">{t("Creo la commessa dal preventivo…")}</span>}
        </div>
        {originaleAi && <><p className="text-sm">{t("Originale da conservare:")} <strong>{originaleAi.name}</strong></p><ul className="list-disc pl-5 text-sm text-muted-foreground">{avvisiAi.map(a => <li key={a}>{a}</li>)}</ul><label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={scelteAiConfermate} disabled={salvataggioIniziato} onChange={e => setScelteAiConfermate(e.target.checked)} className="mt-1"/>{t("Ho verificato committente, contratto/listino, corpo o misura e regime IVA nel modulo.")}</label></>}
      </div>
      {originaleAi && <div className="max-w-md space-y-1"><Label htmlFor="stato-import-ai">{t("Stato iniziale da confermare")}</Label><Select value={statoImportAi} onValueChange={setStatoImportAi} disabled={salvataggioIniziato}><SelectTrigger id="stato-import-ai"><SelectValue placeholder={t("Scegli lo stato del lavoro")}/></SelectTrigger><SelectContent>{statiImportAi.map(s => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}</SelectContent></Select><p className="text-xs text-muted-foreground">{t("La data del documento non prova la firma. Nessuno stato viene scelto automaticamente dall’importazione.")}</p></div>}
      {importAi && <Suspense fallback={<p role="status">{t("Apertura lettore…")}</p>}><ContractImportDialog open companyId={companyId} destinazione="appaltatore" onOpenChange={setImportAi} onApply={applicaContratto}/></Suspense>}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          invia();
        }}
        className="grid grid-cols-1 lg:grid-cols-12 gap-6"
      >
        <div className="lg:col-span-8 space-y-6">
        {importiError && <Alert variant="destructive" role="alert"><AlertDescription>{importiError}</AlertDescription></Alert>}
        {salvataggioIniziato && !createMutation.isPending && <Alert><AlertDescription>{t("È conservato un tentativo per questo lavoro. Premi «Verifica e completa» per recuperare la commessa già creata o completare il salvataggio con le sue rate, senza duplicarla.")}</AlertDescription></Alert>}
        <fieldset disabled={salvataggioIniziato} className="min-w-0 space-y-6">
        {/* ── Cliente appaltatore ────────────────────────────────── */}
        <QuoteCard
          title={t("Committente")}
          icon={<HardHat className="h-4 w-4" />}
          subtitle={t("L'impresa che ti passa il lavoro, e il contratto da cui scendono listino e condizioni.")}
        >
          <div className="space-y-3">
            <Label htmlFor="customer">{t("Committente *")}</Label>
            <Select value={customerId} onValueChange={setCustomerId}>
              <SelectTrigger id="customer" disabled={loadingAppaltatori}>
                <SelectValue placeholder={
                  loadingAppaltatori
                    ? t("Caricamento...")
                    : appaltatori.length === 0
                      ? t("Nessun appaltatore in anagrafica")
                      : t("Seleziona un appaltatore")
                } />
              </SelectTrigger>
              <SelectContent>
                {appaltatori.map((a) => (
                  <SelectItem key={a.id} value={a.id}>
                    {a.business_name || t("(senza ragione sociale)")}
                    {a.fiscal_code ? ` · ${a.fiscal_code}` : ""}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {/* Il contratto: da qui la commessa prende il listino concordato.
                Si presenta quello valido oggi, non si impone. */}
            {customerId && (
              <div className="space-y-2 pt-2">
                <Label htmlFor="contratto">
                  {t("Contratto")} {aMisura ? "*" : <span className="text-muted-foreground font-normal">{t("(consigliato)")}</span>}
                </Label>
                {loadingContratti ? (
                  <p className="text-xs text-muted-foreground">{t("Caricamento contratti…")}</p>
                ) : contratti.length === 0 ? (
                  <Alert>
                    <AlertDescription className="text-xs">
                      {t("Questo committente non ha ancora un contratto con il suo listino.")}
                      <Button variant="link" className="px-1 h-auto"
                        onClick={() => navigate(`/azienda/committenti/${customerId}`)}>
                        {t("Aprine uno dalla sua scheda")}
                      </Button>
                      {t("— a misura serve, perché l'importo nasce dalle tariffe.")}
                    </AlertDescription>
                  </Alert>
                ) : (
                  <>
                    <Select value={contrattoId} onValueChange={setContrattoManuale}>
                      <SelectTrigger id="contratto">
                        <SelectValue placeholder={t("Seleziona il contratto")} />
                      </SelectTrigger>
                      <SelectContent>
                        {contratti.map((k) => (
                          <SelectItem key={k.id} value={k.id}>
                            {k.nome} {t("· dal")} {giornoIT(k.valido_dal)} {etichettaValidita(k, giornoListino)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    {(!contrattoScelto || !listinoInVigore(contrattoScelto, giornoListino)) && (
                      <p role="status" className="text-sm text-amber-800">{t("Nessun contratto in vigore selezionato. Verifica la validità dei prezzi.")}</p>
                    )}
                    {contrattoScelto && (
                      <p className="text-[11px] text-muted-foreground">
                        {t("Pagamento a {n} giorni ·", { n: String(contrattoScelto.giorni_pagamento ?? "") })}{" "}
                        {contrattoScelto.modo_fatturazione === "mensile_cumulativa"
                          ? t("fattura mensile con le altre commesse")
                          : t("fattura per commessa")}{" "}
                        · {contrattoScelto.include_fornitura ? t("fornitura compresa") : t("sola manodopera")}
                      </p>
                    )}
                  </>
                )}
              </div>
            )}

            {appaltatori.length === 0 && !loadingAppaltatori && (
              <Alert>
                <AlertDescription className="text-xs">
                  {t("Per creare un lavoro in appalto serve almeno un")}
                  <strong> {t("committente")} </strong>{t("in anagrafica. Vai su")}
                  <Button
                    variant="link"
                    className="px-1 h-auto"
                    onClick={() => navigate("/azienda/clienti/nuovo?tipo=committente")}
                  >
                    {t("Nuovo committente")}
                  </Button>
                  .
                </AlertDescription>
              </Alert>
            )}
          </div>
        </QuoteCard>

        {/* ── Come si valorizza: la scelta che decide tutto il resto ── */}
        <QuoteCard
          title={t("Come viene pagato questo lavoro")}
          icon={<Wallet className="h-4 w-4" />}
          subtitle={t("Da qui cambia il resto della pagina: non si può dedurre dopo.")}
        >
          <div className="grid gap-3 sm:grid-cols-2">
            {([
              {
                v: "a_corpo" as const,
                titolo: t("A corpo"),
                riga: t("L'importo è concordato: 1.450 € e basta."),
                sotto: t("Importo certo e rate. Il lavoro in più si rendiconta a parte."),
              },
              {
                v: "a_misura" as const,
                titolo: t("A misura"),
                riga: t("A giornata, al km, al metro quadro: si sa alla fine."),
                sotto: t("Una stima, un tetto, e l'importo dal rendiconto."),
              },
            ]).map((opz) => (
              <button
                key={opz.v}
                type="button"
                aria-pressed={valorizzazione === opz.v}
                onClick={() => setValorizzazione(opz.v)}
                className={`rounded-xl border p-3 text-left transition-colors ${
                  valorizzazione === opz.v
                    ? "border-orange-400 bg-orange-50/60 ring-1 ring-orange-200"
                    : "border-slate-200 bg-white hover:bg-slate-50"
                }`}
              >
                <span className="flex items-center gap-2 font-semibold text-slate-900">
                  {valorizzazione === opz.v
                    ? <CheckCircle2 className="h-4 w-4 text-orange-500" />
                    : <Circle className="h-4 w-4 text-slate-300" />}
                  {opz.titolo}
                </span>
                <span className="mt-1 block text-xs text-slate-600">{opz.riga}</span>
                <span className="mt-0.5 block text-[11px] text-muted-foreground">{opz.sotto}</span>
              </button>
            ))}
          </div>
          {aMisura ? (
            <p className="mt-3 text-xs text-muted-foreground">
              {t("L'importo che inserisci sotto resta una")} <strong>{t("stima")}</strong>{t(": serve a te per sapere se il lavoro conviene, non è quello che fatturerai. Quello che fatturi esce dal rendiconto: le giornate, i viaggi, i chilometri, i metri quadri che hai segnato, ai prezzi del listino concordato.")}
            </p>
          ) : (
            /* Il caso misto non e' una terza scelta: e' questa, piu' le righe
               fuori contratto. Senza dirlo, chi prende un lavoro a corpo con
               degli extra non sa dove metterli e li perde. */
            <p className="mt-3 text-xs text-muted-foreground">
              {t("L'importo concordato resta quello. Il lavoro")} <strong>{t("in più")}</strong> {t("— la giornata non prevista, il viaggio in più, l'imprevisto sotto il massetto — si aggiunge nel rendiconto segnato")} <strong>{t("fuori contratto")}</strong>{t(": è quello che si discute a fine lavori, e così resta scritto con la sua data.")}
            </p>
          )}
        </QuoteCard>

        {/* ── Identificazione lavoro ─────────────────────────────── */}
        <QuoteCard title={t("Identificazione")} icon={<FileText className="h-4 w-4" />}>
          <div className="grid sm:grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="orderCode">{t("Codice lavoro")}</Label>
              <Input
                id="orderCode"
                value={orderCode}
                onChange={(e) => setOrderCode(e.target.value)}
                placeholder="LAV-2026-001"
                maxLength={50}
              />
            </div>
            <div className="space-y-2 sm:col-span-2">
              <Label htmlFor="description">{t("Descrizione breve *")}</Label>
              <Input
                id="description"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder={t("Es. Posa serramenti palazzo via Roma — lotto 3")}
                maxLength={200}
                required
              />
            </div>
          </div>
        </QuoteCard>

        {/* ── Dettagli operativi del cantiere ─────────────────────── */}
        <QuoteCard title={t("Cantiere e materiali")} icon={<MapPin className="h-4 w-4" />}>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="workAddress" className="flex items-center gap-1.5">
                <MapPin className="h-3.5 w-3.5" />
                {t("Indirizzo del cantiere")}
              </Label>
              <CampoIndirizzo
                id="workAddress"
                value={workAddress}
                onChange={setWorkAddress}
                onScegli={(a) => {
                  setWorkAddress(a.testo);
                  setWorkCoords(a.lat != null && a.lng != null ? { testo: a.testo, lat: a.lat, lng: a.lng } : null);
                }}
                placeholder={t("Via del cantiere, 5 — 20100 Milano")}
                maxLength={250}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="workDescription" className="flex items-center gap-1.5">
                <FileText className="h-3.5 w-3.5" />
                {t("Cosa va fatto (briefing operativo)")}
              </Label>
              <Textarea
                id="workDescription"
                value={workDescription}
                onChange={(e) => setWorkDescription(e.target.value)}
                placeholder={t("Smontaggio infissi vecchi, posa nuovi serramenti PVC, sigillature, ripristino imbotti...")}
                rows={4}
                maxLength={2000}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="materialsLocation" className="flex items-center gap-1.5">
                <Package className="h-3.5 w-3.5" />
                {t("Posizione materiali")}
              </Label>
              <Input
                id="materialsLocation"
                value={materialsLocation}
                onChange={(e) => setMaterialsLocation(e.target.value)}
                placeholder={t("Magazzino appaltatore in via X / cantiere stesso / deposito Y")}
                maxLength={200}
              />
              <p className="text-xs text-muted-foreground">
                {t("Da dove prelevare la merce: deposito dell'appaltatore, cantiere stesso, magazzino esterno.")}
              </p>
            </div>
          </div>
        </QuoteCard>

        {/* ── Tempistiche ─────────────────────────────────────────── */}
        <QuoteCard title={t("Tempistiche")} icon={<CalendarDays className="h-4 w-4" />}>
          <div className="grid sm:grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="workStartDate">{t("Data inizio lavori")}</Label>
              <Input
                id="workStartDate"
                type="date"
                value={workStartDate}
                onChange={(e) => setWorkStartDate(e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="workEndDate">{t("Data fine lavori")}</Label>
              <Input
                id="workEndDate"
                type="date"
                value={workEndDate}
                onChange={(e) => setWorkEndDate(e.target.value)}
                aria-invalid={!!dateError}
              />
              {dateError && (
                <p className="text-xs text-destructive">{dateError}</p>
              )}
            </div>
          </div>
          <p className="text-xs text-muted-foreground mt-3">
            {t("Le date alimentano il calendario lavori e l'assegnazione operai (gestibili dal dettaglio del lavoro dopo la creazione).")}
          </p>
        </QuoteCard>

        {/* ── Compenso pattuito + piano pagamenti ─────────────────── */}
        <QuoteCard
          title={aMisura ? t("Stima e tetto") : t("Compenso e pagamenti")}
          icon={<Wallet className="h-4 w-4" />}
        >
          <div className="space-y-5">
            {/* Importo totale */}
            <div className="grid sm:grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="totalAmount">
                  {aMisura ? t("Importo stimato (€)") : t("Importo totale (€) — netto")}
                </Label>
                <Input
                  id="totalAmount"
                  type="text"
                  inputMode="decimal"
                  value={totalAmount}
                  onChange={(e) => setTotalAmount(e.target.value)}
                  // Eco al blur: chi scrive "1.500" deve vedere "1.500,00"
                  // (millecinquecento) prima che l'importo entri nel lavoro.
                  onBlur={() => {
                    const v = parseDecimalITStrict(totalAmount);
                    if (Number.isFinite(v) && v >= 0) setTotalAmount(formatDecimalIT(v));
                  }}
                  placeholder="0,00"
                />
                <p className="text-[11px] text-muted-foreground">
                  {aMisura
                    ? t("Quanto pensi di fare. Non è quello che fatturerai: quello esce dal rendiconto.")
                    : t("Compenso pattuito con il committente (IVA esclusa).")}
                </p>
              </div>

              {/* Il tetto: la cifra oltre la quale il rendicontato deve
                  avvisare. Senza, si lavora oltre l'accordo in silenzio. */}
              {aMisura && (
                <div className="space-y-2">
                  <Label htmlFor="tetto">{t("Tetto concordato (€)")}</Label>
                  <Input
                    id="tetto"
                    type="text"
                    inputMode="decimal"
                    value={tetto}
                    onChange={(e) => setTetto(e.target.value)}
                    onBlur={() => {
                      const v = parseDecimalITStrict(tetto);
                      if (Number.isFinite(v) && v >= 0) setTetto(formatDecimalIT(v));
                    }}
                    placeholder="0,00"
                  />
                  <p className="text-[11px] text-muted-foreground">
                    {t("Oltre questa cifra la commessa avvisa. Lascialo vuoto se non c'è un limite.")}
                  </p>
                </div>
              )}

              <div className="space-y-2">
                <Label htmlFor="lavoro-iva">{t("Aliquota IVA")}</Label>
                <Select value={vatRate} onValueChange={setVatRate}>
                  <SelectTrigger id="lavoro-iva"><SelectValue /></SelectTrigger>
                  <SelectContent>{["0", "4", "10", "22"].map((v) => <SelectItem key={v} value={v}>{v}%</SelectItem>)}</SelectContent>
                </Select>
                <p className="text-[11px] text-muted-foreground">{t("Conferma l'aliquota applicabile. Rate e incassi includono l'IVA; il compenso resta netto.")}</p>
              </div>
              <div className="space-y-2 sm:col-span-2">
                <Label htmlFor="rifCommittente">{t("Loro numero d'ordine")}</Label>
                <Input
                  id="rifCommittente"
                  value={rifCommittente}
                  onChange={(e) => setRifCommittente(e.target.value)}
                  placeholder="ORD/2026/4471"
                  maxLength={100}
                />
                <p className="text-[11px] text-muted-foreground">
                  {t("Va in testa alla fattura. Molti committenti senza il loro riferimento non pagano.")}
                  {contrattoScelto?.riferimento_committente && (
                    <> {t("Sul contratto c'è")} <strong>{contrattoScelto.riferimento_committente}</strong>{t(": se questo cantiere ha un ordine suo, scrivi quello.")}</>
                  )}
                </p>
              </div>
            </div>

            {aMisura ? (
              <Alert>
                <AlertDescription className="text-xs">
                  {t("Niente rate adesso: su una commessa a misura una scadenza sull'importo stimato diventerebbe una previsione di incasso falsa. La scadenza arriva con la fattura del rendiconto, calcolata sui giorni di pagamento del contratto.")}
                </AlertDescription>
              </Alert>
            ) : (<>
            {/* Modalità pagamento */}
            <div className="space-y-2">
              <Label className="text-xs uppercase tracking-wide text-muted-foreground">
                {t("Modalità di pagamento")}
              </Label>
              <Tabs
                value={paymentMode}
                onValueChange={(v) => setPaymentMode(v as LavoroPaymentMode)}
              >
                <TabsList className="grid grid-cols-2 w-full sm:max-w-md">
                  <TabsTrigger value="single">
                    <Wallet className="h-3.5 w-3.5 mr-1.5" />
                    {t("Unica rata (saldo)")}
                  </TabsTrigger>
                  <TabsTrigger value="installments">
                    <CalendarDays className="h-3.5 w-3.5 mr-1.5" />
                    {t("Rateale")}
                  </TabsTrigger>
                </TabsList>
              </Tabs>

              {paymentMode === "installments" && (
                <div className="flex items-center gap-3 pt-2">
                  <Label htmlFor="numInstallments" className="text-xs text-muted-foreground shrink-0">
                    {t("Numero rate")}
                  </Label>
                  <Select
                    value={String(numInstallments)}
                    onValueChange={(v) => setNumInstallments(parseInt(v, 10))}
                  >
                    <SelectTrigger id="numInstallments" className="w-32 h-8 text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="2">{t("2 (acconto + saldo)")}</SelectItem>
                      <SelectItem value="3">{t("3 (2 acconti + saldo)")}</SelectItem>
                      <SelectItem value="4">{t("4 (3 acconti + saldo)")}</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              )}
            </div>

            {/* Lista rate */}
            <div className="space-y-2">
              {installments.map((inst) => {
                const isBalance = inst.type === "balance";
                const displayAmount = isBalance ? balanceComputed : inst.amount;
                return (
                  <div
                    key={inst.position}
                    className={`rounded-lg border p-3 sm:p-4 transition-colors ${
                      inst.is_paid
                        ? "border-emerald-200 bg-emerald-50/40"
                        : "border-slate-200 bg-white"
                    }`}
                  >
                    <div className="flex items-start gap-3 mb-3">
                      <div className="mt-0.5 shrink-0">
                        <Circle className="h-4 w-4 text-slate-300" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <span className="font-semibold text-sm text-slate-800">
                            {inst.label}
                            {isBalance && (
                              <span className="ml-2 text-[10px] uppercase tracking-wider text-muted-foreground font-medium">
                                {t("Calcolato")}
                              </span>
                            )}
                          </span>

                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 ml-7">
                      <div className="space-y-1">
                        <Label htmlFor={`rata-importo-${inst.position}`} className="text-[11px] text-muted-foreground">
                          {t("Importo IVA inclusa (€)")}
                        </Label>
                        <Input
                          id={`rata-importo-${inst.position}`}
                          type="text"
                          inputMode="decimal"
                          value={
                            isBalance
                              ? (displayAmount > 0 ? formatDecimalIT(displayAmount) : "")
                              : (rawInstallmentAmounts[inst.position] ??
                                 (inst.amount > 0 ? formatDecimalIT(inst.amount) : ""))
                          }
                          onChange={(e) => {
                            if (isBalance) return; // saldo è calcolato
                            setRawInstallmentAmounts((prev) => ({
                              ...prev,
                              [inst.position]: e.target.value,
                            }));
                          }}
                          onBlur={() => {
                            if (isBalance) return;
                            handleInstallmentAmountBlur(inst.position);
                          }}
                          placeholder="0,00"
                          disabled={isBalance}
                          className={isBalance ? "bg-slate-50 text-slate-700 font-semibold" : ""}
                        />
                      </div>
                      <div className="space-y-1">
                        <Label className="text-[11px] text-muted-foreground">
                          {t("Data prevista")}
                        </Label>
                        <Input
                          aria-label={t("Data prevista")}
                          type="date"
                          value={inst.expected_date || ""}
                          onChange={(e) =>
                            updateInstallment(inst.position, {
                              expected_date: e.target.value || null,
                            })
                          }
                        />
                      </div>

                    </div>
                  </div>
                );
              })}
            </div>

            <p className="text-sm text-muted-foreground">{t("Qui pianifichi le scadenze. Registra gli incassi dal dettaglio della commessa e conferma il collegamento alla prima nota.")}</p>
            {/* Validation banner */}
            {paymentError && (
              <Alert variant="destructive" className="py-2">
                <AlertTriangle className="h-4 w-4" />
                <AlertDescription className="text-xs">{paymentError}</AlertDescription>
              </Alert>
            )}

            {/* Sintesi rapida */}
            {totalNum > 0 && (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 pt-2 border-t border-slate-100 text-xs">
                <div>
                  <div className="text-slate-500">{t("Totale IVA inclusa")}</div>
                  <div className="font-semibold text-slate-800">
                    {new Intl.NumberFormat(intlCampo(), { style: "currency", currency: "EUR", useGrouping: "always" }).format(totalGross)}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">{t("Acconti")}</div>
                  <div className="font-semibold text-slate-800">
                    {new Intl.NumberFormat(intlCampo(), { style: "currency", currency: "EUR", useGrouping: "always" }).format(depositsSum)}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">{t("Saldo residuo")}</div>
                  <div className="font-semibold text-orange-600">
                    {new Intl.NumberFormat(intlCampo(), { style: "currency", currency: "EUR", useGrouping: "always" }).format(balanceComputed)}
                  </div>
                </div>

              </div>
            )}
            </>)}
          </div>
        </QuoteCard>

        {/* ── Note interne ────────────────────────────────────────── */}
        <QuoteCard title={t("Note interne")} icon={<FileText className="h-4 w-4" />}>
          <Textarea
            id="internalNotes"
            value={internalNotes}
            onChange={(e) => setInternalNotes(e.target.value)}
            placeholder={t("Riferimenti, contatti del responsabile cantiere, vincoli operativi...")}
            rows={3}
            maxLength={1000}
          />
        </QuoteCard>
        </fieldset>
        </div>

        {/* ── Sidebar: riepilogo + actions (sticky su desktop) ─────── */}
        <aside className="lg:col-span-4 space-y-4 lg:sticky lg:top-6 lg:self-start">
          <QuoteCard title={t("Riepilogo lavoro")} icon={<HardHat className="h-4 w-4" />} compact>
            <dl className="space-y-2.5 text-xs">
              <div className="flex items-start justify-between gap-3">
                <dt className="text-slate-500 shrink-0">{t("Committente")}</dt>
                <dd className="font-medium text-right text-slate-800 truncate max-w-[60%]">
                  {selectedAppaltatore?.business_name || <em className="text-muted-foreground font-normal">{t("Da selezionare")}</em>}
                </dd>
              </div>
              <div className="flex items-start justify-between gap-3">
                <dt className="text-slate-500 shrink-0">{t("Contratto")}</dt>
                <dd className="font-medium text-right text-slate-800 truncate max-w-[60%]">
                  {contrattoScelto?.nome || <em className="text-muted-foreground font-normal">{t("Nessuno")}</em>}
                </dd>
              </div>
              <div className="flex items-start justify-between gap-3">
                <dt className="text-slate-500 shrink-0">{t("Valorizzazione")}</dt>
                <dd className="font-medium text-right text-slate-800">
                  {aMisura ? t("A misura") : t("A corpo")}
                </dd>
              </div>
              <div className="flex items-start justify-between gap-3">
                <dt className="text-slate-500 shrink-0">{t("Codice")}</dt>
                <dd className="font-medium text-right text-slate-800 truncate font-mono text-[11px]">
                  {orderCode.trim() || <em className="text-muted-foreground font-normal font-sans">{t("Auto")}</em>}
                </dd>
              </div>
              <div className="flex items-start justify-between gap-3">
                <dt className="text-slate-500 shrink-0">{t("Descrizione")}</dt>
                <dd className="font-medium text-right text-slate-800 truncate max-w-[60%]">
                  {description.trim() || <em className="text-slate-400 font-normal">—</em>}
                </dd>
              </div>
              {workAddress.trim() && (
                <div className="flex items-start justify-between gap-3">
                  <dt className="text-slate-500 shrink-0">{t("Cantiere")}</dt>
                  <dd className="font-medium text-right text-slate-800 truncate max-w-[60%]">
                    {workAddress.trim()}
                  </dd>
                </div>
              )}
              {durationDays !== null && (
                <div className="flex items-start justify-between gap-3">
                  <dt className="text-slate-500 shrink-0">{t("Durata")}</dt>
                  <dd className="font-medium text-right text-slate-800">
                    {t(durationDays === 1 ? "{n} giorno" : "{n} giorni", { n: durationDays })}
                  </dd>
                </div>
              )}
              {formattedTotal && (
                <div className="flex items-start justify-between gap-3 pt-2 border-t border-slate-100">
                  <dt className="text-slate-500 shrink-0">{aMisura ? t("Stima") : t("Compenso")}</dt>
                  <dd className="font-bold text-right text-orange-600">
                    {formattedTotal}
                    {aMisura && (
                      <span className="ml-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                        {t("stimato")}
                      </span>
                    )}
                  </dd>
                </div>
              )}
              {!aMisura && totalNum > 0 && (
                <div className="flex items-start justify-between gap-3">
                  <dt className="text-slate-500 shrink-0">{t("Pagamento")}</dt>
                  <dd className="font-medium text-right text-slate-800">
                    {paymentMode === "single"
                      ? t("Unica rata")
                      : t("{n} rate", { n: String(numInstallments ?? "") })}
                  </dd>
                </div>
              )}
            </dl>

            {/* Mini-plan rate */}
            {!aMisura && totalNum > 0 && installments.length > 0 && (
              <div className="mt-3 pt-3 border-t border-slate-100 space-y-1.5">
                {installments.map((inst) => {
                  const amt = inst.type === "balance" ? balanceComputed : inst.amount;
                  if (amt <= 0 && inst.type !== "balance") return null;
                  return (
                    <div key={inst.position} className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="flex items-center gap-1.5 text-slate-600 truncate">
                        {inst.is_paid ? (
                          <CheckCircle2 className="h-3 w-3 text-emerald-500 shrink-0" />
                        ) : (
                          <Circle className="h-3 w-3 text-slate-300 shrink-0" />
                        )}
                        <span className="truncate">{inst.label}</span>
                        {inst.expected_date && (
                          <span className="text-slate-400 hidden sm:inline">
                            · {new Date(inst.expected_date).toLocaleDateString(intlCampo(), { day: "2-digit", month: "short" })}
                          </span>
                        )}
                      </span>
                      <span className="font-medium text-slate-800 shrink-0">
                        {new Intl.NumberFormat(intlCampo(), { style: "currency", currency: "EUR", useGrouping: "always" }).format(amt)}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </QuoteCard>

          <QuoteCard noHeader compact className="bg-slate-50/60">
            <div className="space-y-2">
              <QuotePrimaryButton
                type="submit"
                disabled={(!canSubmit && !salvataggioIniziato) || createMutation.isPending}
                className="w-full justify-center"
              >
                {createMutation.isPending ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin mr-2" />
                    {t("Creazione...")}
                  </>
                ) : (
                  <>
                    <Save className="h-4 w-4 mr-2" />
                    {salvataggioIniziato ? t("Verifica e completa") : t("Crea il lavoro")}
                  </>
                )}
              </QuotePrimaryButton>
              <Button
                type="button"
                variant="outline"
                onClick={() => navigate("/azienda/ordini")}
                disabled={createMutation.isPending}
                className="w-full"
              >
                {t("Annulla")}
              </Button>
              {!canSubmit && !createMutation.isPending && (
                <p className="text-[11px] text-slate-500 text-center pt-1">
                  {!customerId
                    ? t("Scegli il committente per continuare.")
                    : contrattoMancante
                      ? t("A misura serve il contratto: l'importo nasce dalle sue tariffe.")
                      : !description.trim()
                        ? t("Inserisci una descrizione breve.")
                        : dateError
                          ? t("Correggi le date dei lavori.")
                          : paymentError
                            ? t("Acconti superiori al totale.")
                            : t("Compila i campi obbligatori.")}
                </p>
              )}
            </div>
          </QuoteCard>
        </aside>
      </form>
    </div>
  );
}
