import { TestoCheCresce } from "@/components/ui/testo-che-cresce";
import { UniformSelect } from "@/components/ui/uniform-select";
/**
 * Segnalare un problema dal cantiere (02/11/2026): una frase, scritta o detta, e una foto.
 * All'ufficio arriva come ticket con fonte='campo': il titolo sono le prime parole.
 * Il cantiere è già scelto se si arriva da /campo/ticket/nuovo/:orderId.
 * 24/11: «Manca materiale» (?tipo=materiale) arriva con la merce da ordinare; «Serve entro» dice quando;
 * sotto, le mie ultime segnalazioni con lo stato (l'operaio non legge i ticket: campo_mie_segnalazioni).
 */
import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { RapportinoSiteContext } from "@/components/campo/RapportinoSiteContext";
import { useCampoAssignments } from "@/hooks/campo/useCampoAssignments";
import { useMutation } from "@tanstack/react-query";
import { ArrowLeft, Camera, CheckCircle, Loader2, Mic, ShieldAlert, X } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { toast } from "sonner";
import CampoAudioRecorder from "@/components/campo/CampoAudioRecorder";
import { useRapportinoVocale } from "@/hooks/campo/useRapportinoVocale";
import { useNetworkStatus } from "@/hooks/campo/useNetworkStatus";
import { senzaRete } from "@/lib/campo/timbra";
import { syncQueue } from "@/lib/campo/sync-queue";
import type { SegnalazioneInCoda } from "@/lib/campo/spese";
import type { TablesInsert } from "@/integrations/supabase/types";
import { MASSIMO_FOTO_SEGNALAZIONE, SERVE_ENTRO, dataServeEntro, segnalazioneDaTesto, type ServeEntro } from "@/lib/campo/segnalazione";
import { MieSegnalazioni } from "@/components/campo/MieSegnalazioni";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

function AnteprimaFoto({ file, numero }: { file: File; numero: number }) {
  const imageRef = useRef<HTMLImageElement>(null);
  const t = useT();

  useEffect(() => {
    const image = imageRef.current;
    if (!image) return;
    const url = URL.createObjectURL(file);
    image.src = url;
    return () => URL.revokeObjectURL(url);
  }, [file]);

  return <img ref={imageRef} alt={t("Foto {n}", { n: numero })} className="aspect-square w-full rounded-xl object-cover" />;
}

export default function CampoTicketNuovo() {
  const { orderId } = useParams<{ orderId?: string }>();
  const { user, profile, effectiveCompany } = useAuth();
  const companyId = effectiveCompany?.id ?? profile?.company_id ?? null;
  // La selezione, le foto e la conferma appartengono alla stessa azienda e persona.
  return <ModuloSegnalazione key={JSON.stringify([companyId, user?.id, orderId])} companyId={companyId} orderId={orderId} />;
}

function ModuloSegnalazione({ companyId, orderId }: { companyId: string | null; orderId?: string }) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const t = useT();

  // «Chiedi una correzione» dal rapportino arriva con il testo già iniziato (?testo=…): l'operaio aggiunge cosa cambiare.
  const [parametri] = useSearchParams();
  const [testo, setTesto] = useState(() => (parametri.get("testo") ?? "").slice(0, 500));
  const [urgente, setUrgente] = useState(false);
  const [materiale, setMateriale] = useState(() => parametri.get("tipo") === "materiale");
  // «?entro=domani» dalle richieste per domani della squadra (piano campo completo 2.2).
  const [entro, setEntro] = useState<ServeEntro | null>(() => SERVE_ENTRO.find(s => s.value === parametri.get("entro"))?.value ?? null);
  const [selectedOrderId, setSelectedOrderId] = useState(orderId ?? "");
  const [foto, setFoto] = useState<{ file: File; bytes: ArrayBuffer; id: string }[]>([]);
  const [letturaFoto, setLetturaFoto] = useState(false);
  const [voceAperta, setVoceAperta] = useState(false);
  const online = useNetworkStatus();
  const invioAttivo = useRef(false);
  const [esito, setEsito] = useState<"inviata" | "accodata" | null>(null);
  const [erroreInvio, setErroreInvio] = useState("");
  const { processAudio, uploading, transcribing, error: erroreVoce } = useRapportinoVocale();

  const assegnazioni = useCampoAssignments(!orderId, companyId);
  const cantieri = (assegnazioni.data ?? []).map(({order_id, order}) => ({...order, id: order_id}));
  const selezionato = cantieri.find(c => c.id === selectedOrderId);
  const selezioneScaduta = !!selectedOrderId && !orderId && !selezionato;

  const submitMutation = useMutation({
    // La scrittura in IndexedDB deve partire anche se React Query è offline.
    networkMode: "always",
    mutationFn: async (): Promise<{ fotoPerse: number; inCoda?: boolean }> => {
      // company_id è NOT NULL: senza guardia un profilo non ancora caricato
      // produceva un errore criptico invece di un messaggio chiaro.
      if (!companyId || !user?.id) throw new Error(t("Azienda non disponibile, riprova tra un istante"));
      // «Serve oggi» è urgente anche senza la spunta: l'ufficio lo vede in cima.
      if (selezioneScaduta) throw new Error(t("Seleziona di nuovo il cantiere prima di inviare."));
      const s = segnalazioneDaTesto(testo, urgente || entro === "oggi");
      if (!s) throw new Error(materiale ? t("Scrivi cosa manca") : t("Scrivi cosa succede"));
      const serveEntro = entro ? dataServeEntro(entro, new Date()) : null;
      // L'id nasce qui: l'operaio non può rileggere i ticket, e la foto si attacca a questo.
      const ticketId = crypto.randomUUID();
      const riga: TablesInsert<"tickets"> = {
        id: ticketId,
        company_id: companyId,
        order_id: selectedOrderId || null,
        created_by: user!.id,
        // customer_id resta null: i ticket dal campo non hanno un cliente
        // (la colonna è stata resa nullable proprio per questo); metterci
        // l'operaio lo faceva comparire come "cliente" in ufficio.
        customer_id: null,
        subject: s.titolo,
        titolo: s.titolo,
        descrizione: s.descrizione,
        priorita: s.priorita,
        // `priority` è la colonna che l'ufficio legge: `priorita` è quella vecchia.
        priority: s.priority,
        status: "aperto",
        fonte: "campo",
        serve_entro: serveEntro,
        // Cosa manca sta nel testo: `merce_mancante` il database la tiene solo per l'arrivo parziale.
        ...(materiale ? { category: "materiale_mancante", merce_stato: "da_ordinare" } : {}),
      };
      // Senza rete la segnalazione va in coda con le foto e parte da sola (piano campo completo 1.7).
      if (senzaRete()) {
        const payload: SegnalazioneInCoda = {
          company_id: companyId, user_id: user!.id, riga: { ...riga, id: ticketId },
          // WebKit può rifiutare i File del selettore in IndexedDB.
          foto: foto.map(({file, bytes}) => ({ path: `${ticketId}/${crypto.randomUUID()}-${file.name.replace(/[^a-zA-Z0-9._-]/g, "_")}`, bytes, contentType: file.type, nome: file.name })),
        };
        await syncQueue.enqueue<SegnalazioneInCoda>({ type: "segnalazione", dedupKey: ticketId, operationId: ticketId, payload });
        return { fotoPerse: 0, inCoda: true };
      }
      const { error } = await supabase.from("tickets").insert(riga);
      if (error) throw error;

      let fotoPerse = 0;
      for (const {file} of foto) {
        try {
          const path = `${ticketId}/${crypto.randomUUID()}-${file.name.replace(/[^a-zA-Z0-9._-]/g, "_")}`;
          const { error: upErr } = await supabase.storage.from("ticket-attachments").upload(path, file, { contentType: file.type });
          if (upErr) throw upErr;
          const { error: msgErr } = await supabase.from("ticket_messages").insert({
            ticket_id: ticketId,
            sender_id: user!.id,
            message: `📎 ${file.name}`,
            attachment_url: path,
          });
          if (msgErr) throw msgErr;
        } catch (e) {
          console.warn("[CampoTicketNuovo] foto non allegata:", e);
          fotoPerse += 1;
        }
      }
      return { fotoPerse };
    },
    onSuccess: ({ fotoPerse, inCoda }) => {
      if (inCoda) {
        setEsito("accodata");
        return;
      }
      if (fotoPerse > 0) toast.warning(t("Segnalazione inviata, ma una foto non è partita: mandala in chat."));
      setEsito("inviata");
      // Da link diretto/notifica la history è vuota: -1 uscirebbe dall'app.
      setTimeout(() => {
        if (window.history.length > 2) navigate(-1);
        else navigate("/campo", { replace: true });
      }, 1500);
    },
    onError: (err: unknown) => {
      invioAttivo.current = false;
      setErroreInvio(senzaRete()
        ? t("Non riesco a salvare la segnalazione sul dispositivo. Mantieni aperta la pagina e riprova.")
        : err instanceof Error && err.message ? err.message : t("Non sono riuscito a inviare. Riprova."));
    },
  });

  if (esito === "accodata") {
    return (
      <section className="mx-auto max-w-lg space-y-3 rounded-xl border bg-card p-4">
        <div role="status" className="space-y-2">
          <h1 className="text-xl font-bold">{t("Segnalazione in coda")}</h1>
          <p>{t("Salvata sul dispositivo. In attesa di invio all’ufficio.")}</p>
          {orderId ? <RapportinoSiteContext orderId={orderId} companyId={companyId} compatto /> :
            <p className="break-words font-semibold">{selezionato ? [selezionato.order_code, selezionato.description].filter(Boolean).join(" · ") : t("Nessun cantiere specifico")}</p>}
          <p className="break-words text-sm font-medium">{testo}</p>
          <p className="text-sm">{t("{n} foto", { n: foto.length })}</p>
        </div>
        <Link className="flex min-h-12 items-center justify-center rounded-full bg-primary font-semibold text-primary-foreground" to="/campo/invii?vista=tutti" replace>
          {t("Invii e bozze")}
        </Link>
      </section>
    );
  }
  if (esito === "inviata") {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 py-16">
        <CheckCircle className="h-14 w-14 text-green-600" aria-hidden="true" />
        <p role="status" className="text-lg font-bold text-foreground">{t("Inviata all'ufficio")}</p>
      </div>
    );
  }

  const cantiereVoce = selezioneScaduta ? null : selectedOrderId || null;

  // Niente h-full + scroll interno: il <main> della shell è l'unico scroller mobile.
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-3">
      {/* Un infortunio o un pericolo non è un ticket: va nel registro sicurezza e avvisa subito chi la segue. */}
      <Link to={selectedOrderId ? `/campo/sicurezza/segnala/${selectedOrderId}` : "/campo/sicurezza/segnala"}
        className="flex min-h-12 items-center gap-2 rounded-xl border border-red-300 bg-red-50 px-3 py-2 text-sm font-semibold text-red-900 dark:bg-red-950/40 dark:text-red-200">
        <ShieldAlert className="size-5 shrink-0 text-red-600" aria-hidden="true" />
        {t("Infortunio o pericolo? Usa la segnalazione sicurezza")}
      </Link>
      <div className="flex items-center gap-3">
        <button
          type="button"
          aria-label={t("Indietro")}
          onClick={() => navigate(-1)}
          className="w-9 h-9 flex items-center justify-center rounded-xl bg-muted active:bg-muted shrink-0 max-md:hidden"
        >
          <ArrowLeft className="w-5 h-5 text-foreground" />
        </button>
        <div className="min-w-0">
          <h1 className="text-lg font-bold">{materiale ? t("Manca materiale") : t("Segnala un problema")}</h1>
          {/* Arrivando da un cantiere si vede per quale (collaudo 23/11): prima non lo diceva da nessuna parte. */}
          {orderId && <RapportinoSiteContext orderId={orderId} companyId={companyId} compatto />}
        </div>
      </div>

      {selezioneScaduta && <p role="alert">{t("Seleziona di nuovo il cantiere prima di inviare.")}</p>}
      {!orderId && (cantieri.length > 0 || selezioneScaduta) && (
        <UniformSelect
          aria-label={t("Cantiere")}
          value={selectedOrderId}
          onChange={(e) => { setVoceAperta(false); setSelectedOrderId(e.target.value); }}
          className="h-11 w-full rounded-xl border bg-background px-3 text-sm"
        >
          <option value="">{t("Nessun cantiere specifico")}</option>
          {cantieri.map((c) => (
            <option key={c.id} value={c.id}>{c.order_code} — {c.description?.slice(0, 40)}</option>
          ))}
        </UniformSelect>
      )}

      <div className="grid grid-cols-2 gap-1 rounded-full border bg-muted/50 p-1" role="radiogroup" aria-label={t("Cosa vuoi segnalare")}>
        {([[false, "Un problema"], [true, "Manca materiale"]] as const).map(([v, l]) => (
          <button key={l} type="button" role="radio" aria-checked={materiale === v} onClick={() => setMateriale(v)}
            className={cn("!min-h-11 rounded-full text-sm font-semibold", materiale === v ? "bg-background shadow-sm" : "text-slate-700 dark:text-slate-200")}>
            {t(l)}
          </button>
        ))}
      </div>

      <label htmlFor="testo-segnalazione" className="text-sm font-semibold">
        {materiale ? t("Cosa manca") : t("Cosa succede")}
      </label>
      <TestoCheCresce
        id="testo-segnalazione"
        aria-label={materiale ? t("Cosa manca") : t("Cosa succede")}
        value={testo}
        onChange={(e) => setTesto(e.target.value)}
        placeholder={materiale ? t("Cosa manca e quanto? Es: 20 sacchi di collante, 2 rotoli di rete") : t("Cosa succede? Es: mancano i tasselli per il secondo piano")}
        minRighe={4} maxAltezza={320}
        className="w-full rounded-2xl border bg-muted/60 px-4 py-3 text-base md:text-base text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/20"
      />

      <div className="grid grid-cols-2 gap-2">
        <label className="flex min-h-12 cursor-pointer items-center justify-center gap-2 rounded-xl border text-sm font-semibold">
          <input
            type="file"
            accept="image/*"
            capture="environment"
            aria-label={t("Scatta una foto del problema")}
            className="sr-only"
            disabled={letturaFoto || submitMutation.isPending || foto.length >= MASSIMO_FOTO_SEGNALAZIONE}
            onChange={async (e) => {
              const scelta = e.target.files?.[0];
              if (!scelta) return;
              const input = e.currentTarget;
              setLetturaFoto(true);
              setErroreInvio("");
              try {
                const bytes = await scelta.arrayBuffer();
                if (!bytes.byteLength) throw new Error();
                const allegato = { file: scelta, bytes, id: crypto.randomUUID() };
                setFoto((prima) => [...prima, allegato].slice(0, MASSIMO_FOTO_SEGNALAZIONE));
              } catch {
                setErroreInvio(t("Foto non leggibile. Scegli un’altra foto prima di inviare."));
              } finally {
                input.value = "";
                setLetturaFoto(false);
              }
            }}
          />
          <Camera className="h-4 w-4" aria-hidden="true" />{t("Foto")}
        </label>
        <button
          type="button"
          disabled={!cantiereVoce || uploading || transcribing}
          onClick={() => setVoceAperta((v) => !v)}
          className="flex min-h-12 items-center justify-center gap-2 rounded-xl border text-sm font-semibold disabled:opacity-50"
        >
          {uploading || transcribing ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Mic className="h-4 w-4" aria-hidden="true" />}{t("Parla")}
        </button>
      </div>

      {!cantiereVoce && <p className="text-sm">{t("Per dettare, seleziona un cantiere.")}</p>}
      {voceAperta && cantiereVoce && (
        <CampoAudioRecorder
          disabled={uploading || transcribing}
          onConfirm={async (blob, durata, mime) => {
            const proposta = await processAudio(blob, durata, mime, cantiereVoce);
            if (proposta?.trascrizione) {
              setTesto((t) => [t.trim(), proposta.trascrizione.trim()].filter(Boolean).join(" "));
              setVoceAperta(false);
            }
          }}
        />
      )}
      {erroreVoce && <p role="alert" className="text-sm text-destructive">{erroreVoce}</p>}

      {foto.length > 0 && (
        <div className="grid grid-cols-3 gap-3">
          {foto.map(({file, id}, i) => (
            <div key={id} className="relative">
              <AnteprimaFoto file={file} numero={i + 1} />
              <button
                type="button"
                aria-label={t("Togli la foto {n}", { n: i + 1 })}
                onClick={() => setFoto((prima) => prima.filter((_, idx) => idx !== i))}
                className="absolute right-0 top-0 flex h-11 w-11 items-center justify-center rounded-full border-2 border-background bg-red-700 text-white"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>
          ))}
        </div>
      )}

      <div>
        <p className="mb-1.5 text-xs font-semibold text-muted-foreground">{t("Serve entro")}</p>
        <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={t("Serve entro")}>
          {SERVE_ENTRO.map(q => (
            <button key={q.value} type="button" role="radio" aria-checked={entro === q.value} onClick={() => setEntro(entro === q.value ? null : q.value)}
              className={cn("!min-h-11 rounded-full border px-4 text-sm font-semibold", entro === q.value ? "border-primary bg-primary text-primary-foreground" : "bg-background")}>
              {t(q.label)}
            </button>
          ))}
        </div>
      </div>

      <label className="relative flex min-h-11 items-center gap-2 text-sm font-semibold">
        <input type="checkbox" checked={urgente || entro === "oggi"} disabled={entro === "oggi"} onChange={(e) => setUrgente(e.target.checked)} className="h-5 w-5" />
        {t("È urgente")}
      </label>

      {erroreInvio && <p role="alert" className="text-sm text-red-800 dark:text-red-200">{erroreInvio}</p>}
      <div className="max-md:sticky max-md:bottom-[calc(env(safe-area-inset-bottom)-1.25rem)] max-md:z-30 max-md:rounded-2xl max-md:bg-background">
        <button
          type="button"
          onClick={() => {
            if (invioAttivo.current) return;
            invioAttivo.current = true;
            setErroreInvio("");
            submitMutation.mutate();
          }}
          disabled={selezioneScaduta || letturaFoto || !testo.trim() || submitMutation.isPending}
          className="flex min-h-14 w-full items-center justify-center gap-2 rounded-2xl bg-primary text-base font-bold text-primary-foreground disabled:opacity-50"
        >
          {submitMutation.isPending && <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />}
          {letturaFoto ? t("Lettura foto…") : submitMutation.isPending ? t(online ? "Invio in corso…" : "Salvataggio in corso…")
            : t(online ? "Invia all'ufficio" : "Metti in coda")}
        </button>
      </div>

      <MieSegnalazioni />
    </div>
  );
}
