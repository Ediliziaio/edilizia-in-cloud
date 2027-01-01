import { useIsMobile } from "@/hooks/use-mobile";
import { TestataScheda } from "@/components/orders/TestataScheda";
import { useRef, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { FirmaDigitaleCanvas } from "@/components/firma/FirmaDigitaleCanvas";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import {
  ArrowLeft,
  MapPin,
  User,
  FileText,
  CheckCircle2,
  Loader2,
  AlertCircle,
  PenTool,
  ClipboardList,
  Info,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { useManutenzioneAuthorization } from "@/hooks/useManutenzioneAuthorization";
import { useTicketsAuthorization } from "@/hooks/useTicketsAuthorization";
import { useInterventiAuthorization } from "@/hooks/useInterventiAuthorization";

// ─── Types ───────────────────────────────────────────────────────────────────

type Step = "riepilogo" | "note" | "firma";

type StatoChiusura = "completato" | "in_lavorazione";

interface TicketData {
  piano_visita_id?: string | null;
  id: string;
  subject: string;
  company_id: string;
  customer_id: string | null;
  assigned_to: string | null;
  impianto_id: string | null;
  indirizzo_intervento: string | null;
  tipo?: string | null;
  customer?: { first_name: string | null; last_name: string | null } | null;
}

interface GpsCoords {
  lat: number;
  lng: number;
  accuracy: number;
}

// ─── Helper ───────────────────────────────────────────────────────────────────

function getGpsPosition(): Promise<GpsCoords | null> {
  return new Promise((resolve) => {
    if (!navigator.geolocation) {
      resolve(null);
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        resolve({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracy: pos.coords.accuracy,
        });
      },
      () => resolve(null),
      { timeout: 5000, maximumAge: 60000 }
    );
  });
}

// ─── Step indicator ───────────────────────────────────────────────────────────

const STEPS: { key: Step; label: string; icon: React.ReactNode }[] = [
  { key: "riepilogo", label: "Riepilogo", icon: <Info className="h-4 w-4" /> },
  { key: "note", label: "Note chiusura", icon: <ClipboardList className="h-4 w-4" /> },
  { key: "firma", label: "Firma", icon: <PenTool className="h-4 w-4" /> },
];

function StepIndicator({ current }: { current: Step }) {
  const t = useT();
  const currentIdx = STEPS.findIndex((s) => s.key === current);
  return (
    <div className="flex items-center gap-0">
      {STEPS.map((step, idx) => {
        const isActive = step.key === current;
        const isDone = idx < currentIdx;
        return (
          <div key={step.key} className="flex items-center">
            <div
              className={cn(
                "flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium transition-colors",
                isActive
                  ? "bg-orange-50 text-orange-700 dark:bg-orange-500/15 dark:text-orange-300"
                  : isDone
                  ? "bg-green-100 text-green-700"
                  : "bg-gray-100 text-gray-400"
              )}
            >
              {isDone ? <CheckCircle2 className="h-3.5 w-3.5" /> : step.icon}
              {t(step.label)}
            </div>
            {idx < STEPS.length - 1 && (
              <div
                className={cn(
                  "h-0.5 w-6 mx-1",
                  isDone ? "bg-green-300" : "bg-gray-200"
                )}
              />
            )}
          </div>
        );
      })}
    </div>
  );
}

// ─── Main component ───────────────────────────────────────────────────────────

export default function ChiusuraIntervento() {
  const t = useT();
  const telefono = useIsMobile();
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { user, effectiveCompany } = useAuth();
  const queryClient = useQueryClient();

  // Step state
  const [step, setStep] = useState<Step>("riepilogo");

  // Form state
  const [noteChiusura, setNoteChiusura] = useState("");
  const [oreLavoro, setOreLavoro] = useState<string>("");
  const [materiali, setMateriali] = useState<Array<{ nome: string; quantita: string; unita: string }>>([]);
  const [statoChiusura, setStatoChiusura] = useState<StatoChiusura>("completato");
  const [firmaDataUrl, setFirmaDataUrl] = useState<string | null>(null);
  const [pianoCompletato, setPianoCompletato] = useState("");
  // Completato = chiudere (ticket e intervento); «in corso» = modificare il
  // ticket ed eseguire l'intervento; la visita periodica = programmare la
  // manutenzione (20300131022300, 071000, 081000).
  const azioniTicket = useTicketsAuthorization();
  const azioniIntervento = useInterventiAuthorization();
  const azioniManutenzione = useManutenzioneAuthorization();
  const rapportinoCreato = useRef<string | null>(null);
  // Se la firma è stata salvata ma l'aggiornamento del ticket fallisce, il
  // nuovo tentativo deve riprendere dalla chiusura senza riscrivere il PDF firmato.
  const uploadFirma = useRef<{id:string; firma:string; url:string} | null>(null);


  // ── Query ticket ──────────────────────────────────────────────────────────
  const { data: ticket, isLoading } = useQuery({
    queryKey: ["ticket-chiusura", id, effectiveCompany?.id, user?.id],
    queryFn: async () => {
      if (!id) throw new Error("ID mancante");
      const { data, error } = await supabase
        .from("tickets")
        .select(
          "id, piano_visita_id, subject, company_id, customer_id, assigned_to, impianto_id, indirizzo_intervento, tipo, customer:profiles!tickets_customer_id_fkey(first_name, last_name)"
        )
        .eq("id", id).eq("company_id",effectiveCompany!.id)
        .single();
      if (error) throw error;
      return data as TicketData;
    },
    enabled: !!id && !!effectiveCompany?.id,
  });

  // ── Query existing rapportino ─────────────────────────────────────────────
  const rapportini = useQuery({
    queryKey: ["rapportini-chiusura", id, effectiveCompany?.id, user?.id],
    queryFn: async () => {
      const { data, error } = await (supabase as any)
        .from("rapportini_intervento")
        .select("id, numero, stato, firma_tecnico_url, impianto_id, materiali_usati")
        .eq("ticket_id", id!).eq("company_id",effectiveCompany!.id)
        .order("created_at", { ascending: false });
      if (error) throw error;
      if (!Array.isArray(data)) throw new Error(t("Rapportini non disponibili"));
      return data as Array<{
        id: string;
        numero: number;
        stato: string;
        firma_tecnico_url: string | null;
        impianto_id: string | null;
        materiali_usati: Array<{ nome: string; quantita: number; unita?: string }> | null;
      }>;
    },
    enabled: !!id && !!effectiveCompany?.id,
  });

  const rapportiniEsistenti = rapportini.data ?? [];
  const rapportiniPronti = !!rapportini.data && !rapportini.isPlaceholderData &&
    !rapportini.isLoading && !rapportini.isFetching && !rapportini.isError;

  const piani = useQuery({
    queryKey: ["piani-chiusura-intervento", effectiveCompany?.id, ticket?.impianto_id],
    enabled: !!ticket?.impianto_id && !!effectiveCompany?.id,
    queryFn: async () => {
      const { data, error } = await supabase.from("piani_manutenzione").select("id,titolo,prossima_scadenza")
        .eq("company_id", effectiveCompany!.id).eq("impianto_id", ticket!.impianto_id!).eq("attivo",true);
      if (error) throw error;
      return data ?? [];
    },
  });

  // ── Submit mutation ───────────────────────────────────────────────────────
  const submitMutation = useMutation({
    mutationFn: async () => {
      if (!rapportiniPronti) throw new Error("Impossibile verificare i rapportini esistenti. Ricarica e riprova.");
      if (!firmaDataUrl) throw new Error("Firma non presente");
      if (!id) throw new Error("ID intervento mancante");
      if (oreLavoro.trim() && (!Number.isFinite(Number(oreLavoro)) || Number(oreLavoro) < 0)) {
        throw new Error("Indica un numero di ore valido e non negativo.");
      }
      if (materiali.some((m) => !m.nome.trim() || !Number.isFinite(Number(m.quantita)) || Number(m.quantita) <= 0)) {
        throw new Error("Indica descrizione e quantità positiva per ogni materiale, oppure rimuovi la riga.");
      }
      const companyId = effectiveCompany?.id ?? ticket?.company_id;
      if (!companyId) throw new Error("Azienda non trovata");

      // 1. GPS (non bloccante)
      const gps = await getGpsPosition();

      // 2. Determine or create rapportino
      let rapportinoId: string;
      const nextNumero = Math.max(0, ...rapportiniEsistenti.map((r) => r.numero ?? 0)) + 1;
      const bozza = rapportiniEsistenti.find((r) => r.stato === "bozza");

      if (rapportinoCreato.current || bozza) {
        // Un documento firmato non viene mai sovrascritto; il retry riprende la bozza.
        rapportinoId = rapportinoCreato.current ?? bozza!.id;
      } else {
        // Insert new rapportino
        const { data: newRap, error: insErr } = await (supabase as any)
          .from("rapportini_intervento")
          .insert({
            ticket_id: id,
            impianto_id: ticket?.impianto_id ?? null,
            company_id: companyId,
            tecnico_id: user?.id ?? null,
            numero: nextNumero,
            data_intervento: new Date().toISOString(),
            descrizione: noteChiusura.trim() || "Intervento completato",
            ore_lavoro: parseFloat(oreLavoro) || 0,
            stato: "bozza",
          })
          .select("id")
          .single();
        if (insErr) throw insErr;
        rapportinoId = newRap.id;
        rapportinoCreato.current = rapportinoId;
      }

      if (uploadFirma.current?.id !== rapportinoId || uploadFirma.current.firma !== firmaDataUrl) {
      // 3. Upload firma to Supabase Storage
      // Ogni tentativo usa un oggetto nuovo: il bucket privato permette INSERT
      // ma non UPDATE, quindi l'upsert falliva al primo tentativo ripetuto.
      const fileName = `${id}-${rapportinoId}-${crypto.randomUUID()}.png`;
      const base64Data = firmaDataUrl.replace(/^data:image\/png;base64,/, "");
      const byteCharacters = atob(base64Data);
      const byteNumbers = new Array(byteCharacters.length);
      for (let i = 0; i < byteCharacters.length; i++) {
        byteNumbers[i] = byteCharacters.charCodeAt(i);
      }
      const byteArray = new Uint8Array(byteNumbers);
      const blob = new Blob([byteArray], { type: "image/png" });

      const { error: uploadError } = await supabase.storage
        .from("firme-tecnici")
        .upload(fileName, blob, { upsert: false, contentType: "image/png" });

      if (uploadError) throw uploadError;

      const { data: urlData } = supabase.storage
        .from("firme-tecnici")
        .getPublicUrl(fileName);

      uploadFirma.current = {id:rapportinoId, firma:firmaDataUrl, url:urlData.publicUrl};
      }

      const { error } = await supabase.rpc("firma_visita", {
        p_azienda: companyId, p_ticket:id, p_rapporto:rapportinoId,
        p_completo: statoChiusura === "completato",
        p_piano: statoChiusura === "completato" ? ticket?.piano_visita_id || (azioniManutenzione.programma ? pianoCompletato : null) || null : null,
        p_dati: {
          firma_tecnico_url: uploadFirma.current.url,
          materiali_usati: materiali.map(m => ({nome:m.nome.trim(),quantita:Number(m.quantita),unita:m.unita.trim() || "pz"})),
          note_chiusura: noteChiusura.trim() || null,
          ore_lavoro_effettive: oreLavoro.trim() ? Number(oreLavoro) : null,
          coordinatore_gps: gps ? {...gps} : null,
        },
      });
      if (error) throw new Error(t("Chiusura non confermata. Riprova senza uscire per riutilizzare la firma."));
    },
    onSuccess: () => {
      for (const key of ["company-tickets","ticket-chiusura","storico-rapportini-impianto","piani-attivi","cal-manutenzioni","rapportini-chiusura","visite-pianificate"])
        void queryClient.invalidateQueries({queryKey:[key]});
      void queryClient.invalidateQueries({ queryKey: ["admin-ticket", id] });
      void queryClient.invalidateQueries({ queryKey: ["rapportini-intervento"] });
      void queryClient.invalidateQueries({ queryKey: ["materiali-manutenzione"] });
      void queryClient.invalidateQueries({ queryKey: ["ticket-materiali-usati"] });
      void queryClient.invalidateQueries({ queryKey: ["ticket-ore-rapportini"] });
      void queryClient.invalidateQueries({ queryKey: ["rendiconto-assistenza-rapportini"] });
      void queryClient.invalidateQueries({ queryKey: ["interventi-impianto"] });
      void queryClient.invalidateQueries({ queryKey: ["programmazione", "uscite"] });
      void queryClient.invalidateQueries({ queryKey: ["piani-impianto"] });
      void queryClient.invalidateQueries({ queryKey: ["esecuzioni-impianto"] });
      toast.success(t("Intervento firmato con successo"));
      navigate(`/azienda/assistenza/${id}`);
    },
    onError: (err: Error) => {
      toast.error(err.message || t("Errore durante il salvataggio della firma"));
    },
  });

  // ── Loading / error states ────────────────────────────────────────────────

  const eIntervento = ["intervento", "emergenza"].includes(ticket?.tipo ?? "");
  const puoSalvareChiusura = statoChiusura === "completato"
    ? azioniTicket.chiudi && (!eIntervento || azioniIntervento.chiudi)
    : azioniTicket.modifica && (!eIntervento || azioniIntervento.esegui);

  if (isLoading) {
    return (
      <div className="p-6 space-y-4 max-w-2xl">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-32 w-full rounded-lg" />
        <Skeleton className="h-48 w-full rounded-lg" />
      </div>
    );
  }

  if (!ticket) {
    return (
      <div className="p-6 text-center py-20">
        <AlertCircle className="h-12 w-12 text-gray-300 mx-auto mb-3" />
        <p className="text-gray-500">{t("Intervento non trovato")}</p>
        <Button variant="outline" className="mt-4" onClick={() => navigate("/azienda/assistenza?tipo=intervento")}>
          {t("Torna agli interventi")}
        </Button>
      </div>
    );
  }

  const customerName = ticket.customer
    ? [ticket.customer.first_name, ticket.customer.last_name].filter(Boolean).join(" ")
    : null;

  // ── Navigation helpers ─────────────────────────────────────────────────────

  const goNext = () => {
    if (!rapportiniPronti) return;
    if (step === "riepilogo") setStep("note");
    else if (step === "note") setStep("firma");
  };

  const goBack = () => {
    if (step === "note") setStep("riepilogo");
    else if (step === "firma") setStep("note");
    else navigate(`/azienda/assistenza/${id}`);
  };

  // ── Render ─────────────────────────────────────────────────────────────────

  return (
    <div className="p-6 space-y-6 max-w-2xl max-md:space-y-3 max-md:p-0">
      {/* Header */}
      {telefono ? <TestataScheda titolo={t("Chiusura Intervento")} icona={ClipboardList} indietro={{ etichetta: t("Indietro"), onClick: goBack }} sotto={ticket.subject} /> : <div className="flex items-start gap-3">
        <Button aria-label={t("Torna indietro")}
          variant="ghost"
          size="sm"
          onClick={goBack}
          className="mt-0.5 -ml-2"
        >
          <ArrowLeft className="h-4 w-4" />
        </Button>
        <div className="flex-1">
          <h1 className="text-xl font-bold text-foreground">{t("Chiusura Intervento")}</h1>
          <p className="text-sm text-gray-500 mt-0.5 line-clamp-1">{ticket.subject}</p>
        </div>
      </div>}

      {/* Step indicator */}
      <div className="overflow-x-auto">
        <StepIndicator current={step} />
      </div>

      {!rapportiniPronti && (rapportini.isError && !rapportini.isFetching ? (
        <div role="alert" className="flex items-center gap-2 text-sm text-destructive">
          {t("Rapportini non disponibili")}
          <Button type="button" variant="link" size="sm" onClick={() => void rapportini.refetch()}>
            {t("Riprova")}
          </Button>
        </div>
      ) : (
        <p role="status" className="text-sm text-muted-foreground">{t("Caricamento rapportini…")}</p>
      ))}

      {/* ── Step 1: Riepilogo ── */}
      {step === "riepilogo" && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base flex items-center gap-2">
              <Info className="h-4 w-4 text-primary" />
              {t("Riepilogo Intervento")}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-3 text-sm">
              <div className="bg-gray-50 rounded-lg p-4 space-y-2.5">
                <div>
                  <p className="text-xs text-gray-400 uppercase tracking-wide mb-0.5">{t("Oggetto")}</p>
                  <p className="font-medium text-gray-800">{ticket.subject}</p>
                </div>
                {customerName && (
                  <div className="flex items-center gap-2">
                    <User className="h-4 w-4 text-gray-400 shrink-0" />
                    <p className="text-gray-700">{customerName}</p>
                  </div>
                )}
                {ticket.indirizzo_intervento && (
                  <div className="flex items-start gap-2">
                    <MapPin className="h-4 w-4 text-gray-400 shrink-0 mt-0.5" />
                    <p className="text-gray-700">{ticket.indirizzo_intervento}</p>
                  </div>
                )}
                {rapportiniPronti && <div className="flex items-center gap-2">
                  <FileText className="h-4 w-4 text-gray-400 shrink-0" />
                  <p className="text-gray-700">
                    {rapportiniEsistenti.length > 0
                      ? t(rapportiniEsistenti.length === 1 ? "{n} rapportino esistente" : "{n} rapportini esistenti", { n: rapportiniEsistenti.length })
                      : t("Nessun rapportino — verrà creato automaticamente")}
                  </p>
                </div>}
              </div>

              {rapportiniPronti && rapportiniEsistenti.length > 0 && (
                <div className="space-y-2">
                  <p className="text-xs text-gray-400 uppercase tracking-wide">{t("Rapportini")}</p>
                  {rapportiniEsistenti.map((r) => (
                    <div
                      key={r.id}
                      className="flex items-center justify-between py-2 px-3 bg-white border rounded-lg"
                    >
                      <span className="text-sm font-medium text-gray-700">{t("Rapportino #{numero}", { numero: String(r.numero ?? "") })}</span>
                      <div className="flex items-center gap-2">
                        {r.firma_tecnico_url && (
                          <Badge className="bg-green-100 text-green-700 text-xs">
                            {t("Già firmato")}
                          </Badge>
                        )}
                        <Badge
                          className={cn(
                            "text-xs",
                            r.stato === "firmato"
                              ? "bg-green-100 text-green-700"
                              : r.stato === "fatturato"
                              ? "bg-purple-100 text-purple-700"
                              : "bg-gray-100 text-gray-600"
                          )}
                        >
                          {r.stato}
                        </Badge>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="flex justify-end pt-2">
              <Button disabled={!rapportiniPronti} onClick={goNext} className="gap-2">
                {t("Avanti")}
                <ArrowLeft className="h-4 w-4 rotate-180" />
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {/* ── Step 2: Note chiusura ── */}
      {step === "note" && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base flex items-center gap-2">
              <ClipboardList className="h-4 w-4 text-primary" />
              {t("Note di Chiusura")}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-5">
            {/* Note */}
            <div className="space-y-1.5">
              <Label htmlFor="note_chiusura">{t("Note di chiusura")}</Label>
              <Textarea
                id="note_chiusura"
                value={noteChiusura}
                onChange={(e) => setNoteChiusura(e.target.value)}
                placeholder={t("Descrivi i lavori eseguiti, problemi riscontrati, raccomandazioni...")}
                rows={4}
              />
            </div>

            {/* Ore effettive */}
            <div className="space-y-1.5">
              <Label htmlFor="ore_lavoro_effettive">{t("Ore di lavoro effettive")}</Label>
              <Input
                id="ore_lavoro_effettive"
                type="number"
                min="0"
                step="0.5"
                value={oreLavoro}
                onChange={(e) => setOreLavoro(e.target.value)}
                placeholder={t("es. 2.5")}
                className="w-36"
              />
            </div>

            {/* Stato chiusura */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <Label>{t("Materiali usati")}</Label>
                <Button type="button" size="sm" variant="outline" onClick={() => setMateriali((righe) => [...righe, { nome: "", quantita: "", unita: "pz" }])}>{t("Aggiungi materiale")}</Button>
              </div>
              {materiali.map((materiale, indice) => (
                <div key={indice} className="grid grid-cols-[minmax(0,1fr)_5rem_4rem_auto] items-end gap-2">
                  <div><Label htmlFor={`materiale-${indice}`}>{t("Descrizione")}</Label><Input id={`materiale-${indice}`} value={materiale.nome} onChange={(e) => setMateriali((righe) => righe.map((r, i) => i === indice ? { ...r, nome: e.target.value } : r))} /></div>
                  <div><Label htmlFor={`quantita-${indice}`}>{t("Quantità")}</Label><Input id={`quantita-${indice}`} type="number" min="0" step="any" value={materiale.quantita} onChange={(e) => setMateriali((righe) => righe.map((r, i) => i === indice ? { ...r, quantita: e.target.value } : r))} /></div>
                  <div><Label htmlFor={`unita-${indice}`}>{t("Unità")}</Label><Input id={`unita-${indice}`} value={materiale.unita} onChange={(e) => setMateriali((righe) => righe.map((r, i) => i === indice ? { ...r, unita: e.target.value } : r))} /></div>
                  <Button type="button" variant="ghost" aria-label={t("Rimuovi materiale {n}", { n: indice + 1 })} onClick={() => setMateriali((righe) => righe.filter((_, i) => i !== indice))}>×</Button>
                </div>
              ))}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="stato_chiusura">{t("Stato chiusura")}</Label>
              <Select
                value={statoChiusura}
                onValueChange={(v) => setStatoChiusura(v as StatoChiusura)}
              >
                <SelectTrigger className="w-56" id="stato_chiusura">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="completato">{t("Completato")}</SelectItem>
                  <SelectItem value="in_lavorazione">{t("In lavorazione")}</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {ticket?.piano_visita_id && <p className="rounded-lg bg-blue-50 p-3 text-sm text-blue-950">{t("Il piano collegato si aggiorna solo a intervento completato.")}</p>}
            {ticket?.impianto_id && statoChiusura === "completato" && <div className="space-y-2 rounded-lg border border-blue-100 bg-blue-50/50 p-3">
              <Label htmlFor="piano-manutenzione-chiusura">{t("Collega alla visita periodica (facoltativo)")}</Label>
              {piani.isLoading ? <p className="text-sm text-muted-foreground">{t("Caricamento piani…")}</p> : piani.isError ? <p role="alert" className="text-sm text-amber-700">{t("Piani non disponibili. Puoi registrare la visita dalla manutenzione.")} <button type="button" className="underline" onClick={() => void piani.refetch()}>{t("Riprova")}</button></p> : <select id="piano-manutenzione-chiusura" disabled={!azioniManutenzione.programma || !!ticket.piano_visita_id} value={ticket.piano_visita_id || (azioniManutenzione.programma ? pianoCompletato : "")} onChange={(e) => setPianoCompletato(e.target.value)} className="h-10 w-full rounded-md border bg-white px-3 text-sm"><option value="">{t("Non registrare una visita periodica")}</option>{(piani.data ?? []).map((piano) => <option key={piano.id} value={piano.id}>{piano.titolo}{piano.prossima_scadenza ? ` · ${piano.prossima_scadenza}` : ""}</option>)}</select>}
              <p className="text-xs text-muted-foreground">{t("Selezionando un piano confermi che la visita è stata eseguita con esito regolare: saranno aggiornati lo storico e la prossima scadenza.")}</p>
            </div>}

            <div className="flex justify-between pt-2">
              <Button variant="outline" onClick={goBack}>
                <ArrowLeft className="h-4 w-4 mr-2" />
                {t("Indietro")}
              </Button>
              <Button disabled={!rapportiniPronti} onClick={goNext} className="gap-2">
                {t("Avanti — Firma")}
                <PenTool className="h-4 w-4" />
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {/* ── Step 3: Firma ── */}
      {step === "firma" && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base flex items-center gap-2">
              <PenTool className="h-4 w-4 text-primary" />
              {t("Firma Tecnico Digitale")}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {firmaDataUrl ? (
              // Firma completata — show preview + conferma finale
              <div className="space-y-4">
                <div className="text-center space-y-2">
                  <CheckCircle2 className="h-10 w-10 text-green-500 mx-auto" />
                  <p className="font-medium text-gray-800">{t("Firma acquisita")}</p>
                </div>
                <div className="border rounded-lg overflow-hidden bg-gray-50 p-2">
                  <img loading="lazy"
                    src={firmaDataUrl}
                    alt={t("Anteprima firma")}
                    className="max-h-28 mx-auto object-contain"
                  />
                </div>
                <div className="flex justify-between">
                  <Button
                    variant="outline"
                    disabled={submitMutation.isPending} onClick={() => setFirmaDataUrl(null)}
                    className="text-red-600 border-red-200 hover:bg-red-50"
                  >
                    {t("Rifirma")}
                  </Button>
                  <Button
                    onClick={() => submitMutation.mutate()}
                    disabled={submitMutation.isPending || !puoSalvareChiusura || !rapportiniPronti}
                    className="gap-2 bg-green-600 hover:bg-green-700"
                  >
                    {submitMutation.isPending ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <CheckCircle2 className="h-4 w-4" />
                    )}
                    {t("Conferma e salva")}
                  </Button>
                </div>
              </div>
            ) : (
              <FirmaDigitaleCanvas
                onFirmaCompleta={(dataUrl) => setFirmaDataUrl(dataUrl)}
                onAnnulla={goBack}
                interventoId={id}
              />
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
