import { casellaCaricamento } from "@/components/shared/caricamento/areaCaricamento";
import { useState, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { CommessaCombobox } from "@/components/orders/CommessaCombobox";
import { AllegatoPrimaNota } from "./AllegatoPrimaNota";
import { Button } from "@/components/ui/button";
import { CampoNumeroIT, CON_MOTIVO_SOTTO } from "@/components/ui/campo-numero-it";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { ChevronsUpDown, Check, Paperclip, X } from "lucide-react";
import { logger } from "@/utils/logger";
import { cn } from "@/lib/utils";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useContabilitaPuoScrivere } from "@/hooks/useContabilitaPuoScrivere";
import { toast } from "sonner";
import type { DatiRegistrazione, PrimaNotaEntry } from "@/hooks/usePrimaNota";
import { useContiPrimaNota } from "@/hooks/useContiPrimaNota";
import { useQuery } from "@tanstack/react-query";
import { Checkbox } from "@/components/ui/checkbox";
import { QuoteMovimento } from "./QuoteMovimento";
import { useRegistraDivisa } from "@/hooks/useRegistraDivisa";
import { numeroScritto, testoDelNumero } from "@/lib/parseDecimalIT";
import { problemaQuote, type Quota } from "@/lib/primaNota/quoteMovimento";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";
import { inviaRegistrazioneManuale, leggiEsitoRegistrazioneManuale, ErroreRegistrazioneManuale,
  type PossibileDuplicato, type RichiestaRegistrazioneManuale, type EsitoRegistrazioneManuale, type VerificaRegistrazioneManuale } from "@/lib/primaNota/possibiliDuplicati";
import { conservaRichiesta, leggiRichiestaInSospeso, pulisciAltriAttori, rimuoviRichiesta } from "@/lib/primaNota/richiestaManualeInSospeso";

const CATEGORIES = [
  { value: "incasso", label: "Incasso cliente" },
  { value: "fornitore", label: "Pagamento fornitore" },
  { value: "costo", label: "Costo aziendale" },
  { value: "fiscale", label: "Tasse / Fiscale" },
  { value: "stipendi", label: "Stipendi" },
  { value: "utenze", label: "Utenze" },
  { value: "affitto", label: "Affitto" },
  { value: "altro", label: "Altro" },
];

interface SupplierOption { id: string; name: string }
interface SessioneControllo { firma: string; attachmentFile: File | null }
interface RecuperoManuale {
  richiesta: RichiestaRegistrazioneManuale;
  stato: "invio" | "incerta" | "verifica";
  giaIncerta: boolean;
  scadeIl: number;
  scaduta?: boolean;
  verifica?: VerificaRegistrazioneManuale;
}
/** Fattura emessa con qualcosa ancora da incassare. */
interface FatturaAperta {
  id: string;
  invoice_number: string | null;
  issue_date: string | null;
  client_company_name: string | null;
  total: number | null;
  paid_amount: number | null;
  order_id: string | null;
}
const residuo = (f: FatturaAperta) => Math.max(0, Math.round(((f.total ?? 0) - (f.paid_amount ?? 0)) * 100) / 100);
const euro = (n: number) => new Intl.NumberFormat(intlCampo(), { style: "currency", currency: "EUR" }).format(n);
const dataIt = (d: string | null) => (d ? d.split("-").reverse().join("/") : "");

const METODI = [
  { value: "bonifico", label: "Bonifico" },
  { value: "rid", label: "RID / SDD · addebito diretto" },
  { value: "contanti", label: "Contanti" },
  { value: "carta", label: "Carta" },
  { value: "assegno", label: "Assegno" },
  { value: "ri.ba", label: "Ri.Ba." },
  { value: "altro", label: "Altro" },
];
/** Il verso del movimento tinge il segno e l'importo: si legge prima di leggere le parole. */
const VERSO = {
  entrata: { etichetta: "↓ Entrata", segno: "+", testo: "text-emerald-700", bordo: "border-emerald-300", pieno: "bg-emerald-600 text-white" },
  uscita: { etichetta: "↑ Uscita", segno: "−", testo: "text-rose-700", bordo: "border-rose-300", pieno: "bg-rose-600 text-white" },
} as const;

interface Props {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  onConfirm: (params: DatiRegistrazione, richiesta?: RichiestaRegistrazioneManuale) => void | Promise<EsitoRegistrazioneManuale>;
  isPending: boolean;
  scopedAuthorization?: boolean;
  /** La registrazione da modificare: il modulo si apre già compilato. Assente = nuova registrazione. */
  mostraAllegato?: boolean;
  entry?: PrimaNotaEntry | null;
  /**
   * Un movimento di banca da dividere (Tesoreria, 23/11/2026): verso, importo e data sono quelli
   * della banca e non si cambiano; le quote si salvano già collegate al movimento.
   */
  movimentoBanca?: MovimentoBancaDaDividere | null;
}

export interface MovimentoBancaDaDividere {
  id: string;
  direction: "entrata" | "uscita";
  /** Quanto resta da abbinare del movimento. */
  importo: number;
  data: string;
  descrizione: string;
}

export default function NewEntryDialog({ open, onOpenChange, onConfirm, isPending, mostraAllegato = false, entry = null, movimentoBanca = null, scopedAuthorization = false }: Props) {
  const t = useT();
  const { effectiveCompany, user } = useAuth();
  const companyId = effectiveCompany?.id;
  const puoScritture = useContabilitaPuoScrivere(companyId);
  const rataCollegata = !!entry?.installment_id && !entry.invoice_id && !entry.bank_transaction_id;
  const conti = useContiPrimaNota(companyId, open);
  const metodiAzienda = useQuery({
    queryKey: ["prima-nota-metodi", companyId], enabled: open && !!companyId,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("prima_nota_metodi_pagamento" as never, { p_company: companyId } as never);
      if (error) throw error;
      return ((data ?? []) as { metodo: string }[]).map(r => r.metodo).filter(m => !METODI.some(s => s.value === m));
    }, staleTime: 0,
  });

  const [direction, setDirection] = useState<"entrata" | "uscita">("uscita");
  const [category, setCategory] = useState("altro");
  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState("");
  const [entryDate, setEntryDate] = useState(new Date().toLocaleDateString("en-CA"));
  const [method, setMethod] = useState("bonifico");
  const [metodoPersonalizzato, setMetodoPersonalizzato] = useState(false);
  const [reference, setReference] = useState("");
  const [accountLabel, setAccountLabel] = useState("banca");
  const contoScelto = conti.data?.find(c => c.valore === accountLabel);
  const [contoPiano, setContoPiano] = useState("");
  const contiPiano = conti.data?.filter(c => c.conto_liquidita_id && !c.bank_account_id) ?? [];
  const [notes, setNotes] = useState("");
  const [supplierId, setSupplierId] = useState("");
  const [orderId, setOrderId] = useState("");
  const [invoiceId, setInvoiceId] = useState("");
  const [fatture, setFatture] = useState<FatturaAperta[]>([]);
  const [fatturaOpen, setFatturaOpen] = useState(false);
  const [attachmentFile, setAttachmentFile] = useState<File | null>(null);
  const [uploadSessione, setUploadSessione] = useState<SessioneControllo | null>(null);
  const isUploading = uploadSessione !== null;
  // Riferimento, note e allegato stanno piegati: si aprono da soli se la registrazione ne ha già.
  const [dettagliAperti, setDettagliAperti] = useState(false);
  // Movimento diviso (23/11/2026): un bonifico su più fatture, commesse o voci. Solo nuove registrazioni.
  const [diviso, setDiviso] = useState(false);
  const [quote, setQuote] = useState<Quota[]>([]);
  const attore = user?.id ?? "";
  const registraDivisa = useRegistraDivisa(companyId, attore, movimentoBanca?.id);
  const [controllo, setControllo] = useState<{ sessione: SessioneControllo; righe: PossibileDuplicato[]; impronta?: string; accettate: boolean; errore?: boolean } | null>(null);
  const [controlloInCorso, setControlloInCorso] = useState<SessioneControllo | null>(null);
  const [inviato, setInviato] = useState(false);
  const scope = JSON.stringify([attore, companyId]);
  const [recuperi, setRecuperi] = useState<Record<string, RecuperoManuale>>({});
  const [deposito, setDeposito] = useState<{ scope: string; errore: boolean } | null>(null);
  const recupero = recuperi[scope];
  const preparata = useRef<{ sessione: SessioneControllo; id: string; allegato?: { url: string; nome: string } } | null>(null);
  const scopeAttivo = useRef(scope);
  const attoreAttivo = useRef(attore);
  const inviiInCorso = useRef(new Set<string>());
  useLayoutEffect(() => { scopeAttivo.current = scope; attoreAttivo.current = attore; }, [scope, attore]);
  useEffect(() => {
    let attivo = true;
    // La pulizia dell'account precedente è sincrona; l'idratazione del deposito esterno
    // viene applicata solo se il componente conserva ancora lo stesso contesto.
    let errore = false;
    let record: ReturnType<typeof leggiRichiestaInSospeso> = null;
    try {
      pulisciAltriAttori(attore || null);
      if (attore && companyId) record = leggiRichiestaInSospeso(attore, companyId);
    } catch { errore = true; }
    queueMicrotask(() => {
      if (!attivo) return;
      setRecuperi(current => {
        const next = Object.fromEntries(Object.entries(current).filter(([key]) => JSON.parse(key)[0] === attore));
        if (record && !next[scope]) next[scope] = { richiesta: record.richiesta, stato: "incerta", giaIncerta: true,
          scadeIl: record.scadeIl, scaduta: record.scadeIl < Date.now() };
        return next;
      });
      setDeposito({ scope, errore });
    });
    return () => { attivo = false; };
  }, [scope, attore, companyId, open]);
  const consegnato = useRef(false);
  const attesaSalvataggio = useRef(false);
  const sessioneAttiva = useRef<SessioneControllo | null>(null);
  const sessioneOccupata = useRef<SessioneControllo | null>(null);
  const firma = JSON.stringify([open, companyId, entry?.id, movimentoBanca?.id, diviso, direction, category,
    description, amount, entryDate, method, reference, accountLabel, contoPiano,
    contoScelto?.bank_account_id, contoScelto?.conto_liquidita_id, contoScelto?.account_label,
    supplierId, orderId, invoiceId, notes, quote, attachmentFile?.name, attachmentFile?.size, attachmentFile?.lastModified]);
  const sessione = useMemo(() => ({ firma, attachmentFile }), [firma, attachmentFile]);
  useLayoutEffect(() => {
    sessioneAttiva.current = open ? sessione : null;
    return () => { if (sessioneAttiva.current === sessione) sessioneAttiva.current = null; };
  }, [sessione, open]);
  useEffect(() => {
    if (isPending || registraDivisa.isPending) attesaSalvataggio.current = true;
    if (!open || (attesaSalvataggio.current && !isPending && !registraDivisa.isPending)) {
      consegnato.current = false;
      attesaSalvataggio.current = false;
      setInviato(false);
      setControllo(null);
    }
  }, [open, isPending, registraDivisa.isPending]);
  const cambiaApertura = (value: boolean) => {
    if (!value) sessioneAttiva.current = null;
    onOpenChange(value);
  };
  // Le fatture di un verso non valgono nell'altro: cambiando verso le quote si svuotano.
  const cambiaVerso = (v: "entrata" | "uscita") => { if (v !== direction) setQuote([]); setDirection(v); };

  // Combobox data
  const [suppliers, setSuppliers] = useState<SupplierOption[]>([]);
  const [supplierOpen, setSupplierOpen] = useState(false);

  useEffect(() => {
    if (!open || !companyId) return;
    // v8.6.114 — race-condition safe: flag `alive` evita setState dopo unmount
    // o dopo cambio companyId. Prima 2 fetch in volo potevano scrivere sopra
    // entries di companyId diverso.
    let alive = true;
    supabase.from("suppliers").select("id, name").eq("company_id", companyId).order("name").then(({ data, error }) => {
      if (!alive) return;
      if (error) {
        console.warn("[NewEntryDialog] suppliers fetch error:", error.message);
        return;
      }
      if (data) setSuppliers(data);
    });
    // Le fatture emesse ancora da incassare: dall'incasso si sceglie la fattura,
    // e la fattura porta con sé cliente, commessa e importo.
    supabase.from("invoices")
      .select("id, invoice_number, issue_date, client_company_name, total, paid_amount, order_id")
      .eq("company_id", companyId)
      .eq("document_type", "invoice")
      .not("status", "in", "(paid,cancelled,credited,draft)")
      .is("deleted_at", null)
      .order("issue_date", { ascending: false })
      .limit(1000)
      .then(({ data, error }) => {
        if (!alive) return;
        if (error) {
          console.warn("[NewEntryDialog] invoices fetch error:", error.message);
          return;
        }
        const aperte = ((data ?? []) as FatturaAperta[]).filter((f) => residuo(f) > 0);
        // In modifica la fattura già collegata resta nell'elenco anche se risulta pagata: il
        // pagamento è proprio quello di questa registrazione.
        const collegata = entry?.invoice_id;
        if (!collegata || aperte.some((f) => f.id === collegata)) { setFatture(aperte); return; }
        supabase.from("invoices").select("id, invoice_number, issue_date, client_company_name, total, paid_amount, order_id")
          .eq("id", collegata).maybeSingle()
          .then(({ data: f }) => { if (alive) setFatture(f ? [f as FatturaAperta, ...aperte] : aperte); });
      });
    return () => { alive = false; };
  }, [open, companyId, entry?.invoice_id]);

  const reset = () => {
    setDirection("uscita");
    setCategory("altro");
    setDescription("");
    setAmount("");
    setEntryDate(new Date().toLocaleDateString("en-CA"));
    setMethod("bonifico");
    setMetodoPersonalizzato(false);
    setReference("");
    setAccountLabel("banca");
    setContoPiano("");
    setNotes("");
    setSupplierId("");
    setOrderId("");
    setInvoiceId("");
    setAttachmentFile(null);
    setDettagliAperti(false);
    setDiviso(false);
    setQuote([]);
  };

  // In modifica, quello che questa registrazione ha già messo sulla sua fattura torna disponibile.
  const residuoPer = (f: FatturaAperta) =>
    Math.round((residuo(f) + (entry && entry.invoice_id === f.id ? Number(entry.amount) || 0 : 0)) * 100) / 100;

  // La categoria decide il verso: un incasso entra, un pagamento esce.
  const scegliCategoria = (v: string) => {
    setCategory(v);
    if (v === "incasso") cambiaVerso("entrata");
    else if (v === "fornitore") cambiaVerso("uscita");
    if (v !== "incasso") setInvoiceId("");
  };

  const scegliFattura = (f: FatturaAperta) => {
    setInvoiceId(f.id);
    setAmount(String(residuoPer(f)));
    if (f.order_id) setOrderId(f.order_id);
    setDescription(`Incasso fattura ${f.invoice_number ?? ""}${f.client_company_name ? ` - ${f.client_company_name}` : ""}`.trim());
    setReference(`Fatt. ${f.invoice_number ?? ""}`.trim());
    setFatturaOpen(false);
    // Scegliere la fattura riscrive anche il riferimento: si apre, così si vede cosa è cambiato.
    setDettagliAperti(true);
  };

  // Reset all'APERTURA: con dialog controllato Radix non invoca onOpenChange quando il
  // parent setta open=true → il vecchio handleOpen non scattava e la registrazione
  // precedente restava nel form (rischio doppioni/valori sbagliati).
  useEffect(() => {
    if (!open) return;
    // Il modulo si reinizializza quando viene aperta una registrazione diversa.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    reset();
    if (movimentoBanca) {
      setDiviso(true);
      setDirection(movimentoBanca.direction);
      setAmount(testoDelNumero(movimentoBanca.importo));
      setEntryDate(movimentoBanca.data);
      setDescription(movimentoBanca.descrizione);
    }
    if (entry) {
      setDirection(entry.direction);
      setCategory(entry.category || "altro");
      setDescription(entry.description ?? "");
      setAmount(testoDelNumero(entry.amount));
      setEntryDate(entry.entry_date);
      setMethod(entry.payment_method || "");
      setMetodoPersonalizzato(!!entry.payment_method && !METODI.some(m => m.value === entry.payment_method));
      setReference(entry.reference_number ?? "");
      setAccountLabel(entry.bank_account_id ? `banca:${entry.bank_account_id}` : entry.conto_liquidita_id ? `conto:${entry.conto_liquidita_id}` : entry.account_label || "banca");
      setContoPiano(entry.conto_liquidita_id ?? "");
      setNotes(entry.notes ?? "");
      setSupplierId(entry.supplier_id ?? "");
      setOrderId(entry.order_id ?? "");
      setInvoiceId(entry.invoice_id ?? "");
      // Quello che la registrazione ha già scritto non si nasconde dietro un «Altri dettagli».
      setDettagliAperti(Boolean(mostraAllegato || entry.notes || entry.reference_number || entry.attachment_url));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, entry?.id, mostraAllegato, movimentoBanca?.id, companyId, attore]);

  const showSupplier = category === "fornitore" && !diviso;
  const showOrder = category === "incasso" && !diviso;
  const problemaDiviso = diviso ? problemaQuote(amount, quote) : null;
  // 0 se manca, NaN se non si legge.
  const importo = numeroScritto(amount) ?? 0;

  const selectedSupplier = suppliers.find((s) => s.id === supplierId);
  const fatturaScelta = fatture.find((f) => f.id === invoiceId);
  // Più del residuo non si incassa: l'eccedenza farebbe risultare pagata una fattura
  // con un importo che non torna, e il cliente in credito senza che nessuno lo sappia.
  const oltreResiduo = !!fatturaScelta && importo > residuoPer(fatturaScelta) + 0.005;
  // Un solo posto decide se si può salvare, e sa dire perché: il pulsante spento senza
  // motivo lasciava l'utente a indovinare quale campo mancasse.
  const blocco: { testo: string; errore: boolean } | null =
    oltreResiduo ? { testo: t("L’importo supera quanto resta da incassare su questa fattura."), errore: true }
    : invoiceId && direction !== "entrata" ? { testo: t("L’incasso di una fattura è un’entrata: cambia il verso o togli la fattura."), errore: true }
    : !description.trim() && !diviso ? { testo: t("Manca la descrizione."), errore: false }
    : Number.isNaN(importo) ? { testo: t("Numero non valido"), errore: true }
    : !(importo > 0) ? { testo: t("Manca l’importo."), errore: false }
    : !entryDate ? { testo: t("Manca la data."), errore: false }
    : metodoPersonalizzato && !method.trim() ? { testo: t("Indica il nome della modalità di pagamento."), errore: false }
    : movimentoBanca ? (problemaDiviso ? { testo: problemaDiviso, errore: false } : null)
    : accountLabel === "banca" && conti.isPending ? { testo: t("Caricamento dei conti bancari…"), errore: false }
    : accountLabel === "banca" && conti.isError ? { testo: t("Ricarica i conti bancari prima di registrare."), errore: true }
    : !entry && accountLabel === "banca" && !!conti.data?.length ? { testo: t("Scegli il conto bancario effettivo."), errore: false }
    : /^(banca|conto):/.test(accountLabel) && !contoScelto && !entry ? { testo: t("Il conto scelto non è più disponibile: selezionalo di nuovo."), errore: true }
    : contoScelto?.bank_account_id && contiPiano.length > 0 && !contoPiano && !contoScelto.conto_liquidita_id ? { testo: t("Associa la banca al conto di liquidità del piano contabile."), errore: false }
    : problemaDiviso ? { testo: problemaDiviso, errore: false }
    : null;
  const isValid = !blocco;
  const verso = VERSO[direction];

  const controlloVisibile = controllo?.sessione === sessione ? controllo : null;
  const verificaInCorso = controlloInCorso === sessione;
  const depositoNonDisponibile = !entry && !diviso && (deposito?.scope !== scope || deposito.errore || !attore);
  const inCorso = isPending || isUploading || registraDivisa.isPending || verificaInCorso || inviato || (!entry && !!recupero);
  const movimentoDivisoDaVerificare = !entry && !diviso && registraDivisa.pendente;
  const dimenticaRecupero = (scopeRichiesta: string, id: string) => setRecuperi(current => {
    if (current[scopeRichiesta]?.richiesta.id !== id) return current;
    const next = { ...current }; delete next[scopeRichiesta]; return next;
  });
  const datiModulo = (): DatiRegistrazione => ({
    direction, category, description: description.trim(), amount: importo, entry_date: entryDate,
    payment_method: method.trim() || undefined, reference_number: reference || undefined,
    account_label: contoScelto?.account_label ?? (entry && /^(banca|conto):/.test(accountLabel) ? entry.account_label ?? "banca" : accountLabel),
    bank_account_id: contoScelto?.bank_account_id ?? (entry && accountLabel === `banca:${entry.bank_account_id}` ? entry.bank_account_id : null),
    conto_liquidita_id: contoScelto?.bank_account_id && contoPiano ? contoPiano : contoScelto?.conto_liquidita_id ?? (entry && accountLabel === `conto:${entry.conto_liquidita_id}` ? entry.conto_liquidita_id : null),
    supplier_id: supplierId || null, order_id: orderId || null, invoice_id: invoiceId || null,
    notes: entry ? notes : notes || undefined,
  });
  const inviaTentativo = async (richiesta: RichiestaRegistrazioneManuale, giaIncerta = false) => {
    // Prima di inviare denaro/registrazioni, il replay deve essere recuperabile anche dopo reload.
    if (inviiInCorso.current.has(scope)) return;
    let conservata;
    try { conservata = conservaRichiesta(attore, richiesta); }
    catch {
      setDeposito({ scope, errore: true });
      consegnato.current = false; setInviato(false);
      return;
    }
    const snapshot = conservata.richiesta;
    inviiInCorso.current.add(scope);
    let completata = false;
    setRecuperi(current => ({ ...current, [scope]: { richiesta: snapshot, stato: "invio", giaIncerta, scadeIl: conservata.scadeIl } }));
    try {
      const esito = leggiEsitoRegistrazioneManuale(await onConfirm(snapshot.dati, snapshot));
      if (esito.esito === "anteprima") throw new ErroreRegistrazioneManuale("Ricevuta finale non valida");
      try { rimuoviRichiesta(attore, snapshot.companyId, snapshot.id); } catch { /* Il replay del residuo deposito resta innocuo. */ }
      if (attoreAttivo.current !== attore) return;
      if (esito.esito === "da_verificare") {
        setRecuperi(current => ({ ...current, [scope]: { richiesta: { ...snapshot, impronta: esito.impronta, conferma: false },
          stato: "verifica", giaIncerta: false, scadeIl: conservata.scadeIl, verifica: esito } }));
      } else {
        completata = true;
        dimenticaRecupero(scope, snapshot.id);
        if (scopeAttivo.current === scope && sessioneAttiva.current === sessione) cambiaApertura(false);
      }
    } catch (error) {
      if (attoreAttivo.current !== attore) return;
      if (!giaIncerta && error instanceof ErroreRegistrazioneManuale && error.definitivo) {
        try { rimuoviRichiesta(attore, snapshot.companyId, snapshot.id); } catch { setDeposito({ scope, errore: true }); }
        dimenticaRecupero(scope, snapshot.id);
      } else {
        setRecuperi(current => ({ ...current, [scope]: { richiesta: snapshot, stato: "incerta", giaIncerta: true, scadeIl: conservata.scadeIl } }));
      }
    } finally {
      inviiInCorso.current.delete(scope);
      if (!completata) { consegnato.current = false; setInviato(false); }
    }
  };
  const handleConfirm = async () => {
    if (!isValid || inCorso || movimentoDivisoDaVerificare || depositoNonDisponibile || sessioneOccupata.current === sessione || sessioneAttiva.current !== sessione || consegnato.current) return;
    if (!companyId) { toast.error(t("Azienda non disponibile: riapri la registrazione prima di caricare l’allegato.")); return; }
    sessioneOccupata.current = sessione;
    try {
      let richiesta: RichiestaRegistrazioneManuale | null = null;
      if (!entry && !diviso) {
        if (preparata.current?.sessione !== sessione) preparata.current = { sessione, id: crypto.randomUUID() };
        richiesta = { companyId, id: preparata.current.id, dati: datiModulo(), impronta: null, conferma: false };
        setControlloInCorso(sessione);
        let verifica: EsitoRegistrazioneManuale;
        try { verifica = scopedAuthorization ? await inviaRegistrazioneManuale(richiesta, true, true) : await inviaRegistrazioneManuale(richiesta, true); }
        catch {
          if (sessioneAttiva.current === sessione) setControllo({ sessione, righe: [], accettate: false, errore: true });
          return;
        } finally { setControlloInCorso(current => current === sessione ? null : current); }
        if (sessioneAttiva.current !== sessione || verifica.esito !== "anteprima") return;
        const giaAccettati = controlloVisibile?.accettate && controlloVisibile.impronta === verifica.impronta;
        if (verifica.candidati.length && !giaAccettati) {
          setControllo({ sessione, righe: verifica.candidati, impronta: verifica.impronta, accettate: false }); return;
        }
        richiesta = { ...richiesta, impronta: verifica.impronta, conferma: !!giaAccettati };
        setControllo(null);
      }
      if (diviso && attachmentFile && preparata.current?.sessione !== sessione) preparata.current = { sessione, id: crypto.randomUUID() };
      let attachmentUrl = !entry && preparata.current?.sessione === sessione ? preparata.current.allegato?.url : undefined;
      let attachmentName = !entry && preparata.current?.sessione === sessione ? preparata.current.allegato?.nome : undefined;
      if (attachmentFile && companyId && !attachmentUrl) {
        setUploadSessione(sessione);
        try {
          const ext = attachmentFile.name.split(".").pop();
          const path = `${companyId}/${Date.now()}.${ext}`;
          const { error } = await supabase.storage.from("prima-nota-attachments").upload(path, attachmentFile);
          if (error) throw error;
          if (sessioneAttiva.current !== sessione) return;
          attachmentUrl = `prima-nota-attachments/${path}`; attachmentName = attachmentFile.name;
          if (preparata.current?.sessione === sessione) preparata.current.allegato = { url: attachmentUrl, nome: attachmentName };
        } catch (error) {
          logger.warn("Upload allegato fallito", error);
          toast.error(t("Allegato non caricato: la registrazione non è stata salvata. Riprova o rimuovi il file.")); return;
        } finally { setUploadSessione(current => current === sessione ? null : current); }
      }
      if (sessioneAttiva.current !== sessione) return;
      if (diviso) {
        consegnato.current = true; setInviato(true);
        registraDivisa.mutate({ testata: {
          direction, data: entryDate, importo, descrizione: description.trim(), metodo: method.trim() || undefined,
          riferimento: reference || undefined, account_label: contoScelto?.account_label ?? accountLabel,
          bank_account_id: contoScelto?.bank_account_id ?? null,
          conto_liquidita_id: contoScelto?.bank_account_id && contoPiano ? contoPiano : contoScelto?.conto_liquidita_id ?? null,
          note: notes || undefined, attachment_url: attachmentUrl, attachment_name: attachmentName,
        }, quote }, { onSuccess: () => { if (sessioneAttiva.current === sessione) cambiaApertura(false); } }); return;
      }
      const dati = { ...datiModulo(), ...(attachmentUrl ? { attachment_url: attachmentUrl, attachment_name: attachmentName } : {}) };
      consegnato.current = true; setInviato(true);
      if (richiesta) await inviaTentativo({ ...richiesta, dati });
      else onConfirm(dati);
    } finally { if (sessioneOccupata.current === sessione) sessioneOccupata.current = null; }
  };

  return (
    <Dialog open={open} onOpenChange={cambiaApertura}>
      {/* Un filo più largo di prima (lg): la descrizione e le voci delle tendine si leggono intere. */}
      <DialogContent className="sm:max-w-xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{entry ? t("Modifica registrazione") : movimentoBanca ? t("Dividi il movimento di banca") : t("Nuova Registrazione")}</DialogTitle>
          <DialogDescription>
            {entry
              ? rataCollegata
                ? t("Incasso collegato a una rata. La data si aggiorna anche nella commessa. L’importo deve corrispondere all’intera rata.")
                : (entry.is_auto
                  ? t("Registrata il {data} dal programma. Le modifiche valgono subito in Prima nota.", { data: dataIt(entry.entry_date) })
                  : t("Registrata il {data} a mano. Le modifiche valgono subito in Prima nota.", { data: dataIt(entry.entry_date) }))
              : movimentoBanca
                ? (movimentoBanca.direction === "entrata"
                  ? t("Accredito del {data}: le quote si collegano a questo movimento.", { data: dataIt(movimentoBanca.data) })
                  : t("Addebito del {data}: le quote si collegano a questo movimento.", { data: dataIt(movimentoBanca.data) }))
                : t("Un movimento di cassa o banca scritto a mano.")}
          </DialogDescription>
        </DialogHeader>
        <fieldset disabled={!entry && !!recupero} className="space-y-4 max-sm:space-y-3">
          {/* La categoria decide il verso e quali campi servono: viene prima. */}
          <div className="grid grid-cols-2 gap-3 max-sm:gap-2">
            <div className={cn("space-y-2", diviso && "invisible")} aria-hidden={diviso}>
              <Label htmlFor="pn-categoria">{t("Categoria")}</Label>
              <Select value={category} onValueChange={scegliCategoria} disabled={rataCollegata}>
                <SelectTrigger id="pn-categoria"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {CATEGORIES.map((c) => (
                    <SelectItem key={c.value} value={c.value}>{t(c.label)}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label asChild><span>{t("Entra o esce")}</span></Label>
              <div role="group" aria-label={t("Entra o esce")} className="grid grid-cols-2 gap-1 rounded-md border bg-muted/40 p-1">
                {(["entrata", "uscita"] as const).map((v) => (
                  <button
                    key={v}
                    type="button"
                    aria-pressed={direction === v}
                    disabled={rataCollegata || !!movimentoBanca}
                    onClick={() => cambiaVerso(v)}
                    className={cn(
                      "h-8 rounded text-sm font-medium transition-colors",
                      direction === v ? VERSO[v].pieno : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {t(VERSO[v].etichetta)}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {!entry && !movimentoBanca && (
            <label className="flex cursor-pointer items-start gap-2 rounded-md border bg-muted/30 px-3 py-2 text-sm">
              <Checkbox checked={diviso} onCheckedChange={v => { setDiviso(v === true); setQuote([]); }} className="mt-0.5" />
              <span>
                <span className="font-medium">{t("Divido su più fatture, commesse o voci")}</span>
                <span className="block text-xs text-muted-foreground">{t("Un bonifico che paga o incassa più fatture, una RiBa, una spesa su più commesse.")}</span>
              </span>
            </label>
          )}

          {/* Supplier combobox */}
          {showSupplier && (
            <div className="space-y-2">
              <Label>{t("Fornitore")}</Label>
              <Popover open={supplierOpen} onOpenChange={setSupplierOpen}>
                <PopoverTrigger asChild>
                  <Button variant="outline" role="combobox" className="w-full justify-between font-normal">
                    {selectedSupplier?.name || t("Seleziona fornitore...")}
                    <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                  </Button>
                </PopoverTrigger>
                <PopoverContent className="w-full p-0" align="start">
                  <Command>
                    <CommandInput placeholder={t("Cerca fornitore...")} />
                    <CommandList>
                      <CommandEmpty>{t("Nessun fornitore trovato.")}</CommandEmpty>
                      <CommandGroup>
                        {suppliers.map((s) => (
                          <CommandItem key={s.id} value={s.name} onSelect={() => { setSupplierId(s.id); setSupplierOpen(false); }}>
                            <Check className={cn("mr-2 h-4 w-4", supplierId === s.id ? "opacity-100" : "opacity-0")} />
                            {s.name}
                          </CommandItem>
                        ))}
                      </CommandGroup>
                    </CommandList>
                  </Command>
                </PopoverContent>
              </Popover>
            </div>
          )}

          {/* Fattura da incassare: porta cliente, commessa e importo */}
          {showOrder && !rataCollegata && (
            <div className="space-y-2">
              <Label>{t("Fattura incassata")}</Label>
              <Popover open={fatturaOpen} onOpenChange={setFatturaOpen}>
                <PopoverTrigger asChild>
                  <Button variant="outline" role="combobox" className="w-full justify-between font-normal">
                    <span className="truncate">
                      {fatturaScelta
                        ? `${fatturaScelta.invoice_number ?? "—"} · ${fatturaScelta.client_company_name ?? t("cliente non indicato")}`
                        : fatture.length > 0 ? t("Scegli cliente e fattura...") : t("Nessuna fattura da incassare")}
                    </span>
                    <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                  </Button>
                </PopoverTrigger>
                <PopoverContent className="w-[min(32rem,90vw)] p-0" align="start">
                  <Command>
                    <CommandInput placeholder={t("Cerca cliente o numero...")} />
                    <CommandList>
                      <CommandEmpty>{t("Nessuna fattura trovata.")}</CommandEmpty>
                      <CommandGroup>
                        {fatture.map((f) => (
                          <CommandItem key={f.id} value={`${f.invoice_number ?? ""} ${f.client_company_name ?? ""} ${f.id}`} onSelect={() => scegliFattura(f)}>
                            <Check className={cn("mr-2 h-4 w-4 shrink-0", invoiceId === f.id ? "opacity-100" : "opacity-0")} />
                            <span className="min-w-0 flex-1 truncate">
                              <span className="font-mono text-xs mr-2">{f.invoice_number}</span>
                              {f.client_company_name}
                              <span className="text-muted-foreground"> · {dataIt(f.issue_date)}</span>
                            </span>
                            <span className="ml-2 shrink-0 tabular-nums text-xs">{euro(residuoPer(f))}</span>
                          </CommandItem>
                        ))}
                      </CommandGroup>
                    </CommandList>
                  </Command>
                </PopoverContent>
              </Popover>
              {fatturaScelta ? (
                <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                  <span>{t("Cliente:")} <span className="text-foreground">{fatturaScelta.client_company_name ?? t("non indicato")}</span> · {t("da incassare {importo}", { importo: euro(residuoPer(fatturaScelta)) })}</span>
                  <button type="button" className="underline" onClick={() => setInvoiceId("")}>{t("Togli")}</button>
                </div>
              ) : (
                <p className="text-xs text-muted-foreground">{t("Senza fattura l'incasso resta solo in Prima nota: non chiude né la fattura né la scadenza.")}</p>
              )}
              {/* I due errori di questa fattura li dice una volta sola il messaggio sopra il pulsante. */}
            </div>
          )}

          {!diviso && <div className="space-y-2">
            <Label>{t("Commessa o macrocommessa")}</Label>
            {rataCollegata ? <p className="text-sm font-medium">{entry.orders?.order_code || t("Commessa della rata")}</p>
              : <CommessaCombobox value={orderId || null} onChange={id => setOrderId(id ?? "")}
                ariaLabel={t("Commessa o macrocommessa")} nessunaLabel={t("Nessuna commessa collegata")} />}
          </div>}

          <div className="space-y-2">
            <Label htmlFor="pn-descrizione">{t("Descrizione")}{diviso && <span className="font-normal text-muted-foreground"> {t("(facoltativa)")}</span>}</Label>
            <Input id="pn-descrizione" value={description} onChange={(e) => setDescription(e.target.value)}
              placeholder={diviso ? (direction === "entrata" ? t("es. Bonifico cliente ABC") : t("es. RiBa fornitore ABC")) : t("es. Pagamento fornitore ABC")} />
          </div>

          {/* L'importo è il dato che si legge per primo: grande, col segno del verso.
              Con la larghezza nuova data, metodo e conto gli stanno accanto su una riga sola. */}
          <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-3 max-sm:gap-2 sm:grid-cols-[minmax(11rem,1.1fr)_minmax(0,1fr)]">
            <div className="space-y-2">
              <Label htmlFor="pn-importo">{t("Importo")}</Label>
              <div className={cn(CON_MOTIVO_SOTTO, "min-h-12 gap-x-2 rounded-md border bg-background px-3 focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-2", verso.bordo)}>
                <span aria-hidden className={cn("text-xl font-semibold tabular-nums", verso.testo)}>{verso.segno}</span>
                <CampoNumeroIT
                  id="pn-importo"
                  readOnly={!!movimentoBanca}
                  testo={amount}
                  onTesto={setAmount}
                  placeholder="0,00"
                  className={cn("h-10 w-auto min-w-0 flex-1 border-0 px-0 text-xl font-semibold tabular-nums shadow-none focus-visible:ring-0 focus-visible:ring-offset-0", verso.testo)}
                />
                <span aria-hidden className="text-base text-muted-foreground">€</span>
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="pn-data">{t("Data")}</Label>
              <Input id="pn-data" type="date" value={entryDate} readOnly={!!movimentoBanca} onChange={(e) => setEntryDate(e.target.value)} className="h-12" />
            </div>
          </div>

          {diviso && <QuoteMovimento companyId={companyId} direction={direction} importo={amount} quote={quote} onQuote={setQuote} />}

          {/* Dal movimento di banca metodo e conto sono quelli della banca. */}
          {!movimentoBanca && <>
          <div className="grid grid-cols-2 gap-3 max-sm:gap-2">
            <div className="space-y-2">
              <Label htmlFor="pn-metodo">{t("Metodo")}</Label>
              <Select value={metodoPersonalizzato ? "__personalizzato" : method} onValueChange={v => { setMetodoPersonalizzato(v === "__personalizzato"); setMethod(v === "__personalizzato" ? "" : v); }}>
                <SelectTrigger id="pn-metodo"><SelectValue placeholder={t("Non indicato")} /></SelectTrigger>
                <SelectContent>
                  {METODI.map((m) => <SelectItem key={m.value} value={m.value}>{t(m.label)}</SelectItem>)}
                  {metodiAzienda.data?.map(m => <SelectItem key={m} value={m}>{m}</SelectItem>)}
                  <SelectItem value="__personalizzato">{t("Nuova modalità…")}</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="pn-conto">{t("Conto")}</Label>
              <Select value={accountLabel} onValueChange={v => { setAccountLabel(v); setContoPiano(""); }}>
                <SelectTrigger id="pn-conto"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="banca">{t("Banca · conto non specificato")}</SelectItem>
                  <SelectItem value="cassa">{t("Cassa")}</SelectItem>
                  {conti.data?.map(c => <SelectItem key={c.valore} value={c.valore}>{c.etichetta}</SelectItem>)}
                  {entry && !["banca", "cassa"].includes(accountLabel) && !contoScelto && <SelectItem value={accountLabel}>{t("{account_label} · registrato", { account_label: entry.account_label ?? "" })}</SelectItem>}
                </SelectContent>
              </Select>
            </div>
          </div>
          {metodoPersonalizzato && <div className="space-y-2"><Label htmlFor="pn-metodo-personalizzato">{t("Modalità di pagamento personalizzata")}</Label><Input id="pn-metodo-personalizzato" value={method} maxLength={120} placeholder={t("Es. POS SumUp")} onChange={e => setMethod(e.target.value)} /><p className="text-xs text-muted-foreground">{t("Dopo il salvataggio sarà disponibile nelle registrazioni della stessa azienda.")}</p></div>}
          {contoScelto?.bank_account_id && contiPiano.length > 0 && <div className="space-y-2">
            <Label htmlFor="pn-conto-piano">{t("Conto di liquidità nel piano contabile")}</Label>
            <Select value={contoPiano || contoScelto.conto_liquidita_id || ""} onValueChange={setContoPiano}>
              <SelectTrigger id="pn-conto-piano"><SelectValue placeholder={t("Associa il conto della banca")} /></SelectTrigger>
              <SelectContent>{contiPiano.map(c => <SelectItem key={c.valore} value={c.conto_liquidita_id!}>{c.etichetta}</SelectItem>)}</SelectContent>
            </Select>
          </div>}
          {conti.isError && <p role="alert" className="text-sm text-destructive">{t("Conti non caricati.")} <button type="button" className="underline" onClick={() => void conti.refetch()}>{t("Riprova")}</button></p>}
          <p className="text-xs text-muted-foreground">
            <a className="underline" href="/azienda/impostazioni/banca?tab=manuali">{t("Gestisci i conti manuali")}</a>
            {conti.data?.some((c) => c.bancaCollegata) && <> · <a className="underline" href="/azienda/tesoreria?tab=conti">{t("Conti collegati in Tesoreria")}</a></>}
          </p>
          {puoScritture && <div className="rounded-lg border p-3 text-sm">
            <p>{t("Per un pagamento con commissioni, arrotondamenti o sconti usa una scrittura con più righe Dare/Avere.")}</p>
            <a className="mt-1 inline-block text-primary underline" href="/azienda/contabilita-generale?vista=scritture&nuova=scrittura">{t("Apri scrittura con più conti")}</a>
          </div>}
          </>}

          {/* Riferimento, allegato e note: ci sono anche sul telefono, ma piegati. */}
          <details
            open={dettagliAperti}
            onToggle={(e) => setDettagliAperti(e.currentTarget.open)}
            className="rounded-lg border bg-muted/20 px-3 py-2"
          >
            <summary className="cursor-pointer text-sm font-medium">{t("Riferimento, allegato e note")}</summary>
            <div className="mt-3 space-y-3">
              <div className="space-y-2">
                <Label htmlFor="pn-riferimento">{t("Riferimento")}</Label>
                <Input id="pn-riferimento" value={reference} onChange={(e) => setReference(e.target.value)} placeholder={t("es. Fatt. 2025/001")} />
              </div>
              <div className="space-y-2">
                <Label asChild><span>{t("Allegato")}</span></Label>
                {entry?.attachment_url && !attachmentFile && (
                  <div className="flex items-center justify-between gap-2 rounded-md border bg-background px-2 py-1">
                    <AllegatoPrimaNota url={entry.attachment_url} nome={entry.attachment_name} />
                    <span className="shrink-0 text-xs text-muted-foreground">{t("già allegato")}</span>
                  </div>
                )}
                {attachmentFile ? (
                  <div className="flex items-center gap-2 rounded-md border bg-background p-2">
                    <Paperclip className="h-4 w-4 shrink-0 text-muted-foreground" />
                    <span className="flex-1 truncate text-sm">{attachmentFile.name}</span>
                    <Button variant="ghost" size="sm" className="h-6 w-6 shrink-0 p-0" aria-label={t("Togli il file scelto")} onClick={() => setAttachmentFile(null)}>
                      <X className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                ) : (
                  <label className={casellaCaricamento("flex items-center gap-2 px-3 py-2 text-sm")}>
                    <Paperclip className="h-4 w-4 shrink-0" />
                    <span className="truncate">
                      {entry?.attachment_url ? t("Scegli un file per sostituirlo") : t("Scegli un file — PDF, immagine, Word o Excel, max 10 MB")}
                    </span>
                    <input
                      type="file"
                      className="sr-only"
                      accept=".pdf,.jpg,.jpeg,.png,.doc,.docx,.xls,.xlsx"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (!file) return;
                        if (file.size > 10 * 1024 * 1024) {
                          toast.error(t("File troppo grande: il massimo è 10 MB."));
                          e.currentTarget.value = "";
                          return;
                        }
                        setAttachmentFile(file);
                      }}
                    />
                  </label>
                )}
              </div>
              <div className="space-y-2">
                <Label htmlFor="pn-note">{t("Note")}</Label>
                <Textarea id="pn-note" value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} />
              </div>
            </div>
          </details>
        </fieldset>

        {depositoNonDisponibile && <p role="alert" className="text-sm text-destructive">{t("Non posso conservare la richiesta in questa scheda. Riabilita lo spazio di sessione prima di registrare.")}</p>}
        {!entry && registraDivisa.pendente && <section role="status" className="space-y-2 rounded-md border p-3 text-sm">
          <p>{t("L’esito del movimento diviso precedente è ancora da verificare.")}</p>
          <Button type="button" variant="outline" disabled={registraDivisa.isPending} onClick={() => registraDivisa.mutate({ recupera: true }, {
            onSuccess: risultato => { if (risultato.recupero === "registrato" && sessioneAttiva.current === sessione) cambiaApertura(false); },
          })}>{t("Verifica il movimento precedente")}</Button>
        </section>}
        {!!recupero && !entry && <section role="alert" className="space-y-2 rounded-md border p-3 text-sm">
          <p>{t("Questa richiesta resta conservata in questa scheda per evitare registrazioni doppie. Non crearne un’altra finché l’esito non è verificato.")}</p>
          <p>{recupero.richiesta.dati.description}{" · "}{euro(recupero.richiesta.dati.amount)}{" · "}{dataIt(recupero.richiesta.dati.entry_date)}</p>
          {recupero.scaduta && <p>{t("La richiesta è in sospeso da oltre 24 ore: verifica lo stesso invio prima di proseguire.")}</p>}
          {recupero.stato === "incerta" && <p>{t("La risposta non conferma l’esito. Riprova la stessa richiesta: non verrà creato un secondo pagamento.")}</p>}
          {recupero.stato === "verifica" && <>
            <p className="font-medium">{t("Possibile registrazione già presente")}</p>
            <ul>{recupero.verifica?.candidati.map(r => <li key={r.id}>{r.description}{" · "}{euro(r.amount)}{" · "}{dataIt(r.entry_date)}{" · "}{r.is_auto ? t("Automatica") : t("Manuale")}</li>)}</ul>
            {!recupero.richiesta.conferma && <Button type="button" variant="outline" onClick={() => setRecuperi(current => ({ ...current, [scope]: { ...recupero, richiesta: { ...recupero.richiesta, conferma: true } } }))}>{t("È un’operazione diversa")}</Button>}
            <Button type="button" variant="ghost" onClick={() => dimenticaRecupero(scope, recupero.richiesta.id)}>{t("Torna a verificare")}</Button>
          </>}
          <Button type="button" disabled={recupero.stato === "invio" || (recupero.stato === "verifica" && !recupero.richiesta.conferma)} onClick={() => void inviaTentativo(recupero.richiesta, recupero.giaIncerta)}>{t("Riprova la stessa richiesta")}</Button>
        </section>}
        {controlloVisibile?.errore && <p role="alert" className="text-sm text-destructive">
          {t("Controllo delle registrazioni non riuscito. Riprova prima di salvare.")}
        </p>}
        {!!controlloVisibile?.righe.length && <section role="alert" className="space-y-2 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
          <p className="font-medium">{t("Possibile registrazione già presente")}</p>
          <p>{t("Controlla queste registrazioni prima di aggiungerne un’altra. Importo e data uguali non dimostrano che sia la stessa operazione.")}</p>
          <ul className="space-y-1">{controlloVisibile.righe.map(r => <li key={r.id}>
            <span className="font-medium">{r.description}</span>{" · "}{euro(r.amount)}{" · "}{dataIt(r.entry_date)}{" · "}
            {r.is_auto ? t("Automatica") : t("Manuale")}{r.bank_transaction_id ? ` · ${t("Collegata alla banca")}` : ""}
          </li>)}</ul>
          {controlloVisibile.accettate ? <p>{t("Hai indicato che è un’operazione diversa. Premi Registra per ricontrollare e proseguire.")}</p> :
            <Button variant="outline" type="button" onClick={() => setControllo({ ...controlloVisibile, accettate: true })}>{t("È un’operazione diversa")}</Button>}
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="ghost" type="button" onClick={() => { setControllo(null); cambiaApertura(false); }}>{t("Torna a verificare")}</Button>
            <a href="/azienda/prima-nota" target="_blank" rel="noopener noreferrer" className="underline">{t("Apri Prima nota in un’altra scheda")}</a>
          </div>
        </section>}
        {verificaInCorso && <p role="status" className="text-sm text-muted-foreground">{t("Controllo le registrazioni già presenti…")}</p>}
        {/* Perché il pulsante è spento, sopra il pulsante stesso e su una riga sua. */}
        {blocco && (
          <p role={blocco.errore ? "alert" : undefined} className={cn("text-xs", blocco.errore ? "text-destructive" : "text-muted-foreground")}>
            {blocco.testo}
          </p>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={() => cambiaApertura(false)} className="max-sm:hidden">{t("Annulla")}</Button>
          <Button
            disabled={inCorso || !isValid || depositoNonDisponibile || movimentoDivisoDaVerificare}
            onClick={handleConfirm}
          >
            {inCorso ? t("Salvataggio...") : entry ? t("Salva modifiche") : diviso && quote.length > 1 ? t("Registra {n} quote", { n: quote.length }) : t("Registra")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
