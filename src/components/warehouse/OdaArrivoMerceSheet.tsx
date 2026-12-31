import { merceGiaCaricata } from "@/lib/ddt/bollaDaCarico";
import { AltraConsegna } from "./AltraConsegna";
import { format } from "date-fns";
import { aggiornaSaldi } from "@/lib/magazzino/aggiornaSaldi";
/**
 * «Arrivata merce» — registrare un arrivo in un gesto solo.
 *
 * Prima c'erano due sole strade e nessuna copriva il caso normale:
 *   - la scansione dei codici a barre, che pretende il barcode su ogni articolo;
 *   - il bottone «ricevuto», che chiude tutto in blocco e non sa dire che di 10
 *     pezzi ne sono arrivati 7.
 * Qui le righe arrivano già compilate col residuo: se è arrivato tutto basta
 * confermare, se manca qualcosa si corregge solo la riga che non torna. Chi ha
 * la bolla in mano può farla leggere dall'AI invece di digitare.
 *
 * La ricezione senza DDT usa una richiesta idempotente verso il magazzino.
 * Per una bolla effettiva si usa il flusso documentale dedicato.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Loader2, PackageCheck, Camera, RotateCcw, Warehouse, X } from "lucide-react";
import { toast } from "sonner";
import { Link } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useElencoArrivo } from "@/hooks/useArrivoPosizioni";
import { ArrivoPosizioniPanel } from "@/components/ddt/ArrivoPosizioniPanel";
import { edgeErrorMessage } from "@/lib/edgeFunctionError";
import { Sheet, SheetHeader, SheetTitle, SheetDescription } from "@/components/ui/sheet";
import { Dialog, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { DialogContentOperativo, SheetContentOperativo as SheetContent } from "@/components/orders/generali/design/ContestoOperativo";
import { Button } from "@/components/ui/button";
import { RigaApribile } from "@/components/ui/riga-apribile";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { userErrorMessage } from "@/lib/userErrorMessage";
import { queryKeys } from "@/lib/queryKeys";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { abbinaArticoliArrivo, proponiQuantitaEstratte } from "@/lib/orders/proposteArrivoOda";
import { preparaRichiestaRicezione, completaRichiestaRicezione, leggiRichiestaRicezione } from "@/lib/orders/richiestaRicezioneOda";
import { useMagazzinoAuthorization } from "@/hooks/useMagazzinoAuthorization";
import { useAuth } from "@/contexts/AuthContext";
import { NewDDTDialog } from "@/components/ddt/NewDDTDialog";
import { CollegaRicezioneDdt } from "@/components/warehouse/CollegaRicezioneDdt";
import { quantitaConUnita, quantitaLeggibile } from "@/lib/distinta/statoMateriale";
import { numeroScritto, testoDelNumero } from "@/lib/parseDecimalIT";

interface ArticoloMagazzino {
  id: string;
  name: string | null;
  internal_code: string | null;
  barcode: string | null;
}

interface RigaOda {
  id: string;
  description: string | null;
  sku: string | null;
  unit_of_measure: string | null;
  quantity: number;
  quantity_received: number | null;
  stock_item_id: string | null;
}

/** «62,5», non «62.5»: la quantità da sola, scritta come nel resto dell'app. */
const cifra = (n: number) => quantitaLeggibile(n, null).numero;

function oggiIso(): string {
  return format(new Date(), "yyyy-MM-dd");
}

export function OdaArrivoMerceSheet({
  open,
  onOpenChange,
  odaId,
  companyId,
  warehouseId = null,
  inline = false,
  popup = false,
  onOpenDdt,
  onShowDdt,
  mostraDocumento = true,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  odaId: string;
  companyId: string;
  /** Se l'azienda tiene il magazzino, le righe abbinate a un articolo lo caricano. */
  warehouseId?: string | null;
  /** Dentro la pagina dell'ordine invece del pannello laterale. */
  inline?: boolean;
  popup?: boolean;
  onOpenDdt?: () => void;
  onShowDdt?: () => void;
  mostraDocumento?: boolean;
}) {
  const t = useT();
  const magazzino = useMagazzinoAuthorization();
  const { user } = useAuth();
  const queryClient = useQueryClient();
  // «subito»: la bolla è l'unica strada, quindi si parte da lì e chiuderla chiude la finestra.
  const [modalitaDdt, setModalitaDdt] = useState<false | "scelta" | "subito">(false);
  const [quantita, setQuantita] = useState<Record<string, string>>({});
  const [numeroBolla, setNumeroBolla] = useState("");
  const [dataBolla, setDataBolla] = useState(oggiIso());
  const [note, setNote] = useState("");
  const [altraConsegna, setAltraConsegna] = useState(false);
  const [analisiInCorso, setAnalisiInCorso] = useState(false);
  const [magazzinoScelto, setMagazzinoScelto] = useState<string | null>(null);
  const [richiestaPendente, setRichiestaPendente] = useState(true);
  const fileRef = useRef<HTMLInputElement>(null);
  const chiaveRichiesta = `eic:ricezione-oda:${companyId}:${odaId}:${user?.id ?? "senza-utente"}`;
  useEffect(() => {
    const timer = setTimeout(() => {
      try { setRichiestaPendente(!!sessionStorage.getItem(chiaveRichiesta)); }
      catch { setRichiestaPendente(true); }
    }, 0);
    return () => clearTimeout(timer);
  }, [chiaveRichiesta, open]);

  const { data: righe = [], isLoading } = useQuery({
    queryKey: ["oda-arrivo-righe", odaId],
    enabled: open && !!odaId,
    queryFn: async (): Promise<RigaOda[]> => {
      const { data, error } = await supabase
        .from("purchase_order_items")
        .select("id, description, sku, unit_of_measure, quantity, quantity_received, stock_item_id")
        .eq("purchase_order_id", odaId)
        .order("sort_order", { ascending: true });
      if (error) throw error;
      return (data ?? []) as RigaOda[];
    },
  });

  // Contesto dell'ordine. Serve a due cose: chi apre dal magazzino non ha visto
  // l'intestazione e deve sapere di che ordine sta parlando; e dopo il
  // salvataggio bisogna aggiornare la cache della commessa e del ticket, che la
  // RPC tocca da sola.
  const { data: testata } = useQuery({
    queryKey: ["oda-arrivo-testata", odaId],
    enabled: open && !!odaId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("purchase_orders")
        .select(
          "oda_number, order_id, ticket_id, " +
            "supplier:suppliers!purchase_orders_supplier_id_fkey(name), " +
            "commessa:orders!purchase_orders_order_id_fkey(order_code)",
        )
        .eq("id", odaId)
        .maybeSingle();
      if (error) throw error;
      return (data ?? null) as unknown as {
        oda_number: string | null;
        order_id: string | null;
        ticket_id: string | null;
        supplier: { name: string | null } | null;
        commessa: { order_code: string | null } | null;
      } | null;
    },
  });

  // Il carico di magazzino resta facoltativo (Ke Bei e altri non tengono il
  // magazzino), ma quando gli articoli ci sono abbinarli è l'unico modo perché
  // il movimento porti con sé la commessa invece di essere un carico anonimo.
  const { data: magazzini = [], isLoading: magazziniInLettura, isSuccess: magazziniLetti } = useQuery({
    queryKey: ["oda-arrivo-magazzini", companyId],
    enabled: open && !!companyId && !warehouseId,
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("warehouses")
        .select("id, name, is_default")
        .eq("company_id", companyId)
        .eq("is_active", true)
        .order("is_default", { ascending: false })
        .order("name");
      if (error) throw error;
      return (data ?? []) as Array<{ id: string; name: string | null; is_default: boolean | null }>;
    },
  });

  const magazzinoId = warehouseId ?? magazzinoScelto ?? magazzini[0]?.id ?? null;

  const { data: articoli = [], isLoading: articoliInLettura, isSuccess: articoliLetti } = useQuery({
    queryKey: ["oda-arrivo-articoli", companyId, magazzinoId],
    enabled: open && !!companyId && !!magazzinoId,
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<ArticoloMagazzino[]> => {
      const { data, error } = await supabase
        .from("warehouse_stock")
        .select("id, name, internal_code, barcode")
        .eq("company_id", companyId)
        .eq("warehouse_id", magazzinoId!)
        .limit(2000);
      if (error) throw error;
      return (data ?? []) as ArticoloMagazzino[];
    },
  });

  const residuo = useMemo(() => {
    const m: Record<string, number> = {};
    for (const r of righe) m[r.id] = Math.max(Number(r.quantity ?? 0) - Number(r.quantity_received ?? 0), 0);
    return m;
  }, [righe]);

  // Il su misura non passa da questo foglio: si spunta posizione per posizione.
  const elencoSuMisura = useElencoArrivo(open ? odaId : null);
  const suMisura = useMemo(() => new Set((elencoSuMisura.data?.posizioni ?? []).map((p) => p.poi_id)), [elencoSuMisura.data]);
  const daRicevere = useMemo(() => righe.filter((r) => (residuo[r.id] ?? 0) > 0 && !suMisura.has(r.id)), [righe, residuo, suMisura]);

  // Abbinamento per codice (interno o barcode) e, in seconda battuta, per nome
  // esatto: nessuna somiglianza approssimativa, un carico sull'articolo
  // sbagliato è peggio di nessun carico.
  const abbinamenti = useMemo(() => {
    const proposte = abbinaArticoliArrivo(daRicevere, articoli);
    for (const r of daRicevere) if (r.stock_item_id) {
      const esplicito = articoli.find(a => a.id === r.stock_item_id);
      if (esplicito) proposte[r.id] = esplicito; else delete proposte[r.id];
    }
    return proposte;
  }, [articoli, daRicevere]);

  const righeAbbinate = useMemo(
    () => daRicevere.filter((r) => abbinamenti[r.id]).length,
    [daRicevere, abbinamenti],
  );

  // La ricezione senza DDT carica solo articoli già collegati al magazzino scelto. Senza magazzino, o
  // senza un articolo collegato, il modulo era un vicolo cieco: si compilava tutto e l'invio falliva.
  // La strada che c'è sempre è la bolla, che va anche in cantiere (23/12/2026).
  const inLettura = isLoading || magazziniInLettura || articoliInLettura || elencoSuMisura.isLoading;
  const collegate = daRicevere.filter((r) => !!r.stock_item_id && abbinamenti[r.id]?.id === r.stock_item_id).length;
  const forseInAltroMagazzino = !warehouseId && magazzini.length > 1 && daRicevere.some((r) => !!r.stock_item_id);
  const soloBolla = !inLettura && daRicevere.length > 0
    && (magazzinoId ? articoliLetti && collegate === 0 && !forseInAltroMagazzino : magazziniLetti);
  // Dentro la finestra si arriva subito alla bolla, senza un passaggio in più. Deciso una volta: una
  // rilettura in sottofondo non deve smontare la bolla mentre la si compila.
  if (open && popup && soloBolla && !!onOpenDdt && elencoSuMisura.isSuccess && suMisura.size === 0 && !richiestaPendente && !modalitaDdt) setModalitaDdt("subito");

  // Nessuna inizializzazione via effect: finché una riga non viene toccata il
  // campo mostra il residuo, che è il caso normale («è arrivato tutto»).
  const valoreRiga = (id: string) => quantita[id] ?? testoDelNumero(residuo[id] ?? 0);
  /** `NaN` se quello che c'è scritto non si legge. */
  const arrivati = (id: string) => numeroScritto(valoreRiga(id)) ?? 0;

  const chiudi = (v: boolean) => {
    if (!v) {
      setModalitaDdt(false);
      setQuantita({});
      setNumeroBolla("");
      setDataBolla(oggiIso());
      setNote("");
      setAltraConsegna(false);
    }
    onOpenChange(v);
  };

  const righeSelezionate = daRicevere.filter((r) => arrivati(r.id) > 0).length;
  const mancaQualcosa = daRicevere.some((r) => arrivati(r.id) < (residuo[r.id] ?? 0));

  const tuttoArrivato = () =>
    setQuantita(Object.fromEntries(daRicevere.map((r) => [r.id, testoDelNumero(residuo[r.id] ?? 0)])));
  const azzera = () => setQuantita(Object.fromEntries(daRicevere.map((r) => [r.id, "0"])));

  /** Legge la bolla e riempie le quantità che riesce ad abbinare. */
  const leggiBolla = async (file: File) => {
    setAnalisiInCorso(true);
    try {
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
        reader.onerror = () => reject(reader.error ?? new Error(t("Lettura file non riuscita")));
        reader.readAsDataURL(file);
      });
      const { data, error } = await supabase.functions.invoke("ai-ddt-analyzer", {
        body: { file_name: file.name, file_base64: base64, mime: file.type || "image/jpeg", company_id: companyId },
      });
      if (error) throw new Error(await edgeErrorMessage(error, t("Non sono riuscito a leggere la bolla")));
      const payload = data as {
        success?: boolean;
        error?: string;
        extracted?: {
          ddt_number?: string | null;
          ddt_date?: string | null;
          document_number?: string | null;
          document_date?: string | null;
          items?: Array<{ description?: string | null; quantity?: number | string | null; code?: string | null }>;
        };
      };
      if (!payload?.success) throw new Error(payload?.error ?? t("Non sono riuscito a leggere la bolla"));

      const estratte = payload.extracted?.items ?? [];
      // L'estrazione non prova che le altre righe siano arrivate. La nuova
      // proposta parte da zero, anche se il modulo mostrava il residuo.
      const { quantita: prossime, abbinate } = proponiQuantitaEstratte(daRicevere, residuo, estratte);
      setQuantita(prossime);
      const numeroLetto = payload.extracted?.ddt_number || payload.extracted?.document_number;
      const dataLetta = payload.extracted?.ddt_date || payload.extracted?.document_date;
      if (numeroLetto && !numeroBolla) setNumeroBolla(numeroLetto);
      if (dataLetta) setDataBolla(dataLetta.slice(0, 10));

      toast.success(
        abbinate > 0 ? t("Bolla letta: {abbinate} righe compilate", { abbinate: String(abbinate ?? "") }) : t("Bolla letta, ma nessuna riga riconosciuta"),
        { description: abbinate > 0 ? t("Controlla le quantità prima di confermare.") : t("Scrivi le quantità a mano.") },
      );
    } catch (e) {
      // Il messaggio del server (credito, file illeggibile…) è già scritto per l'utente: userErrorMessage lo coprirebbe col generico.
      toast.error(t("Lettura non riuscita"), { description: userErrorMessage(e, (e instanceof Error && e.message) || undefined) });
    } finally {
      setAnalisiInCorso(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const registra = useMutation({
    mutationFn: async () => {
      if (richiestaPendente || sessionStorage.getItem(chiaveRichiesta)) throw new Error(t("Verifica prima la ricezione precedente."));
      if (!user?.id || !magazzino.carico) throw new Error(t("Non hai il permesso di registrare carichi in magazzino."));
      if (!magazzinoId) throw new Error(t("Seleziona il magazzino di destinazione"));
      if (daRicevere.some((r) => {
        const n = arrivati(r.id);
        return !Number.isFinite(n) || n < 0 || n > (residuo[r.id] ?? 0);
      })) throw new Error("Controlla le quantità: non possono essere negative o superare il residuo dell'ordine.");
      const payload = daRicevere
        .map((r) => ({
          item_id: r.id,
          quantity: arrivati(r.id) || 0,
          // Solo se c'è un magazzino e la riga è stata riconosciuta: la RPC
          // carica la giacenza e attribuisce il movimento alla commessa.
          stock_item_id: magazzinoId ? abbinamenti[r.id]?.id ?? null : null,
        }))
        .filter((r) => r.quantity > 0);
      if (payload.length === 0) throw new Error(t("Non hai indicato nessuna quantità arrivata."));
      if (payload.some((r) => !r.stock_item_id)) throw new Error("Una o più righe non sono abbinate in modo univoco a un articolo del magazzino scelto. Verifica gli articoli prima di registrare.");
      if (numeroBolla.trim()) throw new Error("Per ricevere con una bolla usa Documenti in ingresso: questo pannello registra solo ricezioni senza bolla.");
      {
        if (payload.some((r) => daRicevere.find(item => item.id === r.item_id)?.stock_item_id !== r.stock_item_id)) {
          throw new Error("Collega prima ogni riga dell'ordine all'articolo del magazzino scelto: la proposta per nome o codice va verificata.");
        }
        if (!dataBolla) throw new Error("Indica la data effettiva di ricezione.");
        const scans = payload.map(r => ({ oda_item_id: r.item_id, stock_item_id: r.stock_item_id, quantity: r.quantity, expected_received: Number(daRicevere.find(item => item.id === r.item_id)?.quantity_received ?? 0), serial_numbers: [] as string[], arrivo_distinto: altraConsegna }));
        const contenuto = JSON.stringify({ companyId, odaId, warehouseId: magazzinoId, scans, data: dataBolla, note: note.trim() || null });
        const requestId = preparaRichiestaRicezione(sessionStorage, chiaveRichiesta, contenuto, () => crypto.randomUUID());
        setRichiestaPendente(true);
        const { data, error } = await supabase.rpc("warehouse_receive_oda_autonoma" as never, {
          p_oda_id: odaId, p_warehouse_id: magazzinoId, p_scans: scans, p_received_date: dataBolla, p_request_id: requestId, p_notes: note.trim() || null,
        } as never);
        if (error) {
          // Questi codici sono risposte definitive del database/PostgREST:
          // la transazione è stata annullata. Un timeout resta invece dubbio.
          if (["22023", "42501", "PT409", "PGRST202"].includes(error.code)) {
            completaRichiestaRicezione(sessionStorage, chiaveRichiesta, requestId);
            setRichiestaPendente(false);
          }
          if (error.code === "PGRST202") throw new Error("Il servizio di ricezione senza bolla non è disponibile. Aggiorna il database locale prima di riprovare.");
          throw error;
        }
        completaRichiestaRicezione(sessionStorage, chiaveRichiesta, requestId);
        setRichiestaPendente(false);
        const esito = data as unknown as { shipped_items: number; oda_now_complete: boolean } | null;
        return { righe_registrate: esito?.shipped_items ?? 0, quantita_totale: 0, oda_completo: !!esito?.oda_now_complete };
      }

    },
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: queryKeys.purchaseOrders.detail(odaId) });
      queryClient.invalidateQueries({ queryKey: queryKeys.purchaseOrders.all });
      queryClient.invalidateQueries({ queryKey: queryKeys.purchaseOrders.items(odaId) });
      queryClient.invalidateQueries({ queryKey: ["oda-arrivo-righe", odaId] });
      queryClient.invalidateQueries({ queryKey: ["ddt-ricezione", odaId] });
      aggiornaSaldi(queryClient, companyId);
      if (testata?.order_id) {
        queryClient.invalidateQueries({ queryKey: queryKeys.orders.detail(testata.order_id) });
      }
      if (testata?.ticket_id) {
        queryClient.invalidateQueries({ queryKey: queryKeys.adminTicket.detail(testata.ticket_id) });
        queryClient.invalidateQueries({ queryKey: queryKeys.companyTickets.all });
      }
      toast.success(
        res?.oda_completo ? t("Arrivo registrato: ordine completo") : t("Arrivo registrato: ordine ancora parziale"),
        {
          description: [
            res?.oda_completo ? t("Tutte le righe sono arrivate.") : t("Il residuo resta in attesa sull'ordine."),
            testata?.ticket_id ? t("Ticket di assistenza aggiornato.") : null,
            magazzinoId && righeAbbinate > 0
              ? t(righeAbbinate === 1 ? "{n} riga caricata in magazzino." : "{n} righe caricate in magazzino.", { n: righeAbbinate })
              : null,
          ]
            .filter(Boolean)
            .join(" "),
        },
      );
      chiudi(false);
    },
    onError: (e) => toast.error(t("Arrivo non registrato"), { description: userErrorMessage(e, e instanceof Error ? e.message : undefined) }),
  });

  const riprendi = useMutation({
    mutationFn: async () => {
      if (!user?.id || !magazzino.carico) throw new Error("Non hai il permesso di registrare carichi in magazzino.");
      const richiesta = leggiRichiestaRicezione(sessionStorage, chiaveRichiesta);
      if (!richiesta) throw new Error("Nessuna richiesta precedente da verificare.");
      const precedente = JSON.parse(richiesta.contenuto) as { companyId: string; odaId: string; warehouseId: string; scans: unknown[]; data: string; note: string | null };
      if (precedente.companyId !== companyId || precedente.odaId !== odaId || !Array.isArray(precedente.scans)) throw new Error("Richiesta precedente non valida: controlla l'ordine.");
      const { error } = await supabase.rpc("warehouse_receive_oda_autonoma" as never, {
        p_oda_id: odaId, p_warehouse_id: precedente.warehouseId, p_scans: precedente.scans,
        p_received_date: precedente.data, p_request_id: richiesta.id, p_notes: precedente.note,
      } as never);
      if (error) throw error;
      completaRichiestaRicezione(sessionStorage, chiaveRichiesta, richiesta.id);
    },
    onSuccess: () => {
      setRichiestaPendente(false);
      void queryClient.invalidateQueries({ queryKey: ["oda-arrivo-righe", odaId] });
      void queryClient.invalidateQueries({ queryKey: queryKeys.purchaseOrders.all });
      aggiornaSaldi(queryClient, companyId);
      toast.success("Ricezione precedente verificata. L'ordine e il magazzino sono stati aggiornati.");
      chiudi(false);
    },
    onError: (e) => toast.error("Ricezione non verificata", { description: userErrorMessage(e, e instanceof Error ? e.message : undefined) }),
  });

  const avviso = soloBolla
    ? t("L'arrivo di questi articoli si registra dalla bolla: parte con le righe già pronte.")
    : daRicevere.length > 0
    ? t("Le quantità sono già quelle che mancavano. Se è arrivato tutto conferma, altrimenti correggi solo la riga che non torna.")
    : null;
  const azioneRegistra = <Button className="w-full min-h-11" disabled={registra.isPending || richiestaPendente || !!numeroBolla.trim() || righeSelezionate === 0 || !user?.id || !magazzino.carico} onClick={()=>registra.mutate()}>{registra.isPending && <Loader2 className="h-4 w-4 animate-spin" />}{mancaQualcosa ? t("Conferma ricezione parziale senza bolla") : t("Conferma ricezione senza bolla")}</Button>;
  const sceltaAltraConsegna = (altraConsegna || merceGiaCaricata(registra.error instanceof Error ? registra.error.message : (registra.error as { message?: string } | null)?.message))
    && <AltraConsegna checked={altraConsegna} onChange={setAltraConsegna} disabled={registra.isPending} />;
  const apriBolla = !onOpenDdt ? null : popup ? () => setModalitaDdt("scelta") : onOpenDdt;
  const azioneBolla = apriBolla
    ? <Button className="w-full min-h-11" onClick={apriBolla}>{t("Registra la bolla")}</Button>
    : popup
      ? <p className="text-xs text-muted-foreground">{t("Per registrarla serve il permesso di caricare le bolle.")}</p>
      : <Button asChild className="w-full min-h-11"><Link to={`/azienda/ordini-acquisto/${odaId}?arrivo=1`}>{t("Registra la bolla")}</Link></Button>;
  const azione = inLettura || daRicevere.length === 0 ? null : soloBolla ? azioneBolla : <div className="w-full space-y-2">{sceltaAltraConsegna}{azioneRegistra}</div>;
  const corpo = (
    <>
        {richiestaPendente && <div role="alert" className="mt-3 space-y-2 rounded-lg border border-orange-200 bg-card p-3 text-sm"><p>{t("Una ricezione precedente non ha un esito confermato. Riprendi la stessa richiesta per verificare senza registrarla due volte.")}</p><Button type="button" variant="outline" disabled={riprendi.isPending || !magazzino.carico} onClick={() => riprendi.mutate()}>{t("Verifica la ricezione precedente")}</Button></div>}
        {elencoSuMisura.isError && (
          <p role="alert" className="mt-3 rounded-lg border border-orange-200 bg-card p-3 text-sm">
            {t("Non riesco a leggere quali posizioni sono su misura: quelle si spuntano una per una, non da qui.")}{" "}
            <button type="button" className="font-medium underline" onClick={() => void elencoSuMisura.refetch()}>{t("Riprova")}</button>
          </p>
        )}
        {inline && suMisura.size > 0 && <div className="mt-3"><ArrivoPosizioniPanel odaId={odaId} compatto /></div>}
        {!inline && suMisura.size > 0 && (
          <div className="mt-3 space-y-2 rounded-lg border p-3 text-sm">
            <p>{suMisura.size === 1 ? t("1 posizione è su misura: va al cantiere, non in magazzino.") : t("{size} posizioni sono su misura: va al cantiere, non in magazzino.", { size: suMisura.size })}</p>
            <Button asChild size="sm" className="w-full">
              <Link to={`/azienda/ordini-acquisto/${odaId}/arrivo`}>{t("Spunta per posizione")}</Link>
            </Button>
          </div>
        )}

        {inLettura ? (
          <div className="flex justify-center py-10">
            <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
          </div>
        ) : daRicevere.length === 0 ? (
          suMisura.size > 0 ? null : (
            <p className="py-10 text-center text-sm text-muted-foreground">
              {righe.length === 0
                ? t("Questo ordine non ha righe: aggiungile dall'ordine per poter registrare l'arrivo.")
                : t("Su questo ordine è già arrivato tutto.")}
            </p>
          )
        ) : soloBolla ? (
          <div className="mt-4 space-y-2">
            {suMisura.size > 0 && <h3 className="text-sm font-semibold">{t("Gli altri articoli")}</h3>}
            <ul className="divide-y rounded-lg border text-sm">
              {daRicevere.map((r) => (
                <li key={r.id} className="flex items-baseline justify-between gap-3 px-3 py-2">
                  <span className="min-w-0">{r.description || t("Riga senza descrizione")}</span>
                  <span className="shrink-0 whitespace-nowrap tabular-nums text-muted-foreground">
                    {t("mancano {quantita}", { quantita: quantitaConUnita(residuo[r.id] ?? 0, r.unit_of_measure) })}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <div className="mt-4 space-y-4">
            {!mostraDocumento && <div className="rounded-lg border border-blue-100 bg-blue-50/50 p-3 text-sm">
              <p className="font-semibold text-slate-900">{t("Hai ricevuto anche una bolla?")}</p>
              <p className="mt-1 text-xs text-slate-600">{popup ? t("Carica o compila la bolla collegata a questo ordine, poi verifica e conferma le quantità arrivate.") : t("Registra la bolla oppure apri le bolle già collegate. Se la merce è già stata registrata, collega la ricezione senza creare un altro carico.")}</p>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                {onOpenDdt && <Button type="button" size="sm" variant="outline" onClick={popup ? () => setModalitaDdt("scelta") : onOpenDdt}>{popup ? t("Carica o compila bolla") : t("Registra bolla")}</Button>}
                {!popup && onShowDdt && <Button type="button" size="sm" variant="ghost" onClick={onShowDdt}>{t("Vedi bolle collegate")}</Button>}
              </div>
            </div>}
            <div className="space-y-1">
              <p className="text-sm font-semibold text-slate-900">{t("Ricezione senza bolla")}</p>
              <p className="text-xs text-muted-foreground">{t("Usa questo modulo se la merce arriva senza bolla. Registra solo articoli già collegati all’ordine nel magazzino selezionato; per consegne in cantiere o articoli con matricola usa il relativo percorso dedicato.")}</p>
            </div>
            {numeroBolla.trim() && <p role="alert" className="rounded-lg border border-orange-200 bg-card p-3 text-sm">{t("Per registrare una bolla usa Documenti in ingresso. Questo pannello registra solo ricezioni senza bolla.")}</p>}
            {inline && suMisura.size > 0 && <h3 className="text-sm font-semibold">{t("Gli altri articoli")}</h3>}
            <div className="flex flex-wrap items-center gap-2">
              {mancaQualcosa && <Button size="sm" variant="outline" onClick={tuttoArrivato}>
                {t("È arrivato tutto")}
              </Button>}
              {daRicevere.length > 1 && <Button size="sm" variant="ghost" onClick={azzera}>
                <RotateCcw className="h-3.5 w-3.5" /> {t("Azzera")}
              </Button>}
            </div>


            <div className="space-y-2">
              {daRicevere.map((r) => {
                const res = residuo[r.id] ?? 0;
                const val = arrivati(r.id) || 0;
                const parziale = val > 0 && val < res;
                return (
                  <div
                    key={r.id}
                    className={`rounded-lg border p-3 ${parziale ? "border-blue-200 bg-blue-50/50" : "border-border"}`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium">{r.description || t("Riga senza descrizione")}</p>
                        <p className="text-xs text-muted-foreground">
                          {t("Ordinati {quantita} {unita}", { quantita: cifra(Number(r.quantity)), unita: r.unit_of_measure || t("pz") })}
                          {Number(r.quantity_received ?? 0) > 0 && <>{" "}{t("· già arrivati {valore}", { valore: cifra(Number(r.quantity_received)) })}</>}
                          {` ${t("· mancano")} `}
                          <strong>{cifra(res)}</strong>
                        </p>
                      </div>
                      <Input
                        type="text"
                        inputMode="decimal"
                        aria-label={t("Quantità arrivata di {description}", { description: String(r.description ?? "") })}
                        aria-invalid={Number.isNaN(arrivati(r.id)) || arrivati(r.id) > res}
                        className="h-9 w-24 shrink-0 text-right tabular-nums aria-[invalid=true]:border-destructive"
                        value={valoreRiga(r.id)}
                        onChange={(e) => setQuantita((p) => ({ ...p, [r.id]: e.target.value }))}
                      />
                    </div>
                    {magazzinoId && abbinamenti[r.id] && (
                      <p className="mt-1 flex items-center gap-1 text-xs text-muted-foreground">
                        <Warehouse className="h-3 w-3" aria-hidden="true" />
                        {t("Carico su {articolo}", { articolo: abbinamenti[r.id].name || t("articolo di magazzino") })}
                      </p>
                    )}
                    {val > 0 && val <= res && (
                      <p className="mt-2 text-xs font-medium text-slate-700">
                        {t("Dopo questa ricezione: {ricevuti} {unita} ricevuti · {residuo} {unita} da ricevere", {
                          ricevuti: cifra(Number(r.quantity_received ?? 0) + val),
                          residuo: cifra(res - val),
                          unita: r.unit_of_measure || t("pz"),
                        })}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>

            {mostraDocumento && <details className="rounded-lg border border-slate-200 px-3 py-2 text-sm">
              <RigaApribile className="font-medium text-slate-700">{t("Hai una bolla?")}</RigaApribile>
              <div className="mt-3 space-y-3">
              <p className="text-xs text-muted-foreground">{t("Registra la bolla nel flusso documentale. Se la merce è già stata registrata, potrai collegarla senza creare un altro carico.")}</p>
              {onOpenDdt ? <Button type="button" size="sm" variant="outline" onClick={onOpenDdt}>{t("Registra bolla")}</Button> : <Button asChild size="sm" variant="outline"><Link to={`/azienda/ordini-acquisto/${odaId}`}>{t("Apri l'ordine per registrare la bolla")}</Link></Button>}
              <Button
                size="sm"
                variant="outline"
                disabled={analisiInCorso}
                onClick={() => fileRef.current?.click()}
              >
                {analisiInCorso ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Camera className="h-3.5 w-3.5" />
                )}
                {t("Foto bolla")}
              </Button>
              <input
                ref={fileRef}
                type="file"
                accept="image/*,application/pdf"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void leggiBolla(f);
                }}
              />
              <div className="space-y-1">
                <Label htmlFor={`arrivo-numero-${odaId}`} className="text-xs">{t("Numero bolla")}</Label>
                <Input id={`arrivo-numero-${odaId}`} value={numeroBolla} onChange={(e) => setNumeroBolla(e.target.value)} placeholder={t("Se non ce l'hai, lascia vuoto")} />
              </div>
              </div>
            </details>}

            {!warehouseId && magazzini.length > 1 && (
              <div className="space-y-1">
                <Label className="text-xs">{t("Magazzino di destinazione")}</Label>
                <Select value={magazzinoId ?? undefined} onValueChange={setMagazzinoScelto}>
                  <SelectTrigger>
                    <SelectValue placeholder={t("Scegli il magazzino")} />
                  </SelectTrigger>
                  <SelectContent>
                    {magazzini.map((m) => (
                      <SelectItem key={m.id} value={m.id}>
                        {m.name || t("Magazzino")}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}

            {magazzinoId && righeAbbinate === 0 && articoli.length > 0 && (
              <p className="text-xs text-muted-foreground">
                {t("Nessuna riga è abbinata in modo univoco a un articolo del magazzino scelto. Verifica gli articoli prima di registrare.")}
              </p>
            )}

            <details className="rounded-lg border border-slate-200 px-3 py-2 text-sm">
              <RigaApribile className="font-medium text-slate-700">{t("Data e note")}: {dataBolla.split("-").reverse().join("/")}</RigaApribile>
              <div className="mt-3 space-y-3">
              <div className="space-y-1">
                <Label htmlFor={`arrivo-data-${odaId}`} className="text-xs">{t("Data")}</Label>
                <Input id={`arrivo-data-${odaId}`} type="date" value={dataBolla} onChange={(e) => setDataBolla(e.target.value)} />
              </div>

            <div className="space-y-1">
              <Label htmlFor={`arrivo-note-${odaId}`} className="text-xs">{t("Note (facoltative)")}</Label>
              <Textarea
                id={`arrivo-note-${odaId}`}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                rows={2}
                placeholder={t("Es. imballo danneggiato, mancano le viti")}
              />
            </div>
              </div>
            </details>

            <div className="flex items-center justify-between rounded-lg bg-muted/60 px-3 py-2 text-sm">
              <span>{t("In arrivo ora")}</span>
              <span className="flex items-center gap-2 font-semibold">
                {daRicevere.length === 1 ? t("1 riga") : t("{n} di {tot} righe", { n: righeSelezionate, tot: daRicevere.length })}
                {mancaQualcosa && <Badge className="bg-blue-100 text-blue-800">{t("arrivo parziale")}</Badge>}
              </span>
            </div>

          </div>
        )}
        {mostraDocumento && <CollegaRicezioneDdt key={`${companyId}:${odaId}:${user?.id ?? ""}`} odaId={odaId} companyId={companyId} userId={user?.id} abilitato={magazzino.carico} />}
    </>
  );

  if (popup) {
    return <Dialog open={open} onOpenChange={chiudi}>
      <DialogContentOperativo struttura="contenuta" ampiezza="modulo" onInteractOutside={(e) => e.preventDefault()}>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><PackageCheck className="h-5 w-5 text-primary" aria-hidden="true" />{t("Registra arrivo merce")}</DialogTitle>
          <DialogDescription>{modalitaDdt ? t("Carica la bolla e verifica gli articoli prima di registrarla.") : avviso}</DialogDescription>
        </DialogHeader>
        <div className="commessa-modal-body">{modalitaDdt ? <NewDDTDialog incorporata open prefillPurchaseOrderId={odaId} restaQui merceArrivata onOpenChange={(v) => { if (v) return; if (modalitaDdt === "subito") chiudi(false); else setModalitaDdt(false); }} onCreated={() => {
          void queryClient.invalidateQueries({ queryKey: queryKeys.purchaseOrders.detail(odaId) });
          void queryClient.invalidateQueries({ queryKey: queryKeys.purchaseOrders.items(odaId) });
          void queryClient.invalidateQueries({ queryKey: ["ddt-ricezione", odaId] });
          void queryClient.invalidateQueries({ queryKey: queryKeys.purchaseOrders.all });
          aggiornaSaldi(queryClient, companyId);
          chiudi(false);
        }} /> : corpo}</div>
        {!modalitaDdt && azione && <div className="shrink-0 border-t pt-3">{azione}</div>}
      </DialogContentOperativo>
    </Dialog>;
  }

  if (inline) {
    return (
      <section aria-label={t("Arrivo merce")} className="flex max-h-[72dvh] min-h-0 flex-col gap-4 overflow-hidden rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:px-6">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="flex items-center gap-2 text-base font-bold text-slate-900">
              <PackageCheck className="h-5 w-5 text-primary" aria-hidden="true" /> {t("Arrivo merce")}
            </h2>
            {avviso && <p className="mt-0.5 text-xs text-muted-foreground">{avviso}</p>}
          </div>
          <Button type="button" variant="ghost" size="icon" className="h-8 w-8 shrink-0" aria-label={t("Chiudi arrivo merce")} onClick={() => chiudi(false)}>
            <X className="h-4 w-4" aria-hidden="true" />
          </Button>
        </div>
        <div className="commessa-modal-body">{corpo}</div>
        {azione && <div className="shrink-0 border-t pt-3">{azione}</div>}
      </section>
    );
  }

  return (
    <Sheet open={open} onOpenChange={chiudi}>
      <SheetContent side="right" className="commessa-sheet-layout w-full sm:max-w-lg" onInteractOutside={(e) => e.preventDefault()}>
        <SheetHeader className="shrink-0 pr-8">
          <SheetTitle className="flex items-center gap-2">
            <PackageCheck className="h-5 w-5" /> {t("Arrivata merce")}
          </SheetTitle>
          <SheetDescription>
            {testata?.oda_number ? (
              <span className="mb-1 block font-medium text-foreground">
                {testata.oda_number}
                {testata.supplier?.name && <> · {testata.supplier.name}</>}
                {testata.commessa?.order_code && <>{" "}{t("· commessa {order_code}", { order_code: String(testata.commessa.order_code ?? "") })}</>}
                {testata.ticket_id && <> {t("· assistenza")}</>}
              </span>
            ) : null}
            {avviso}
          </SheetDescription>
        </SheetHeader>

        <div className="commessa-modal-body">{corpo}</div>
        {azione && <div className="shrink-0 border-t pt-3">{azione}</div>}
      </SheetContent>
    </Sheet>
  );
}
