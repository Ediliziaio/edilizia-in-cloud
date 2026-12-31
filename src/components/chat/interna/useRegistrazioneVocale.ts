/** Il messaggio dettato dall'ufficio: registra, trascrive e consegna il testo. Spostato da InternalChat.tsx. */
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { messaggioErrore } from "@/lib/messaggioErrore";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export function useRegistrazioneVocale(onTesto: (testo: string) => void) {
  const t = useT();
  const registratore = useRef<MediaRecorder | null>(null);
  const pezzi = useRef<Blob[]>([]);
  const consegna = useRef(onTesto);
  useEffect(() => { consegna.current = onTesto; });
  // Cambiando conversazione la registrazione si butta: finirebbe scritta in quella sbagliata.
  const viva = useRef(true);
  const scartata = useRef(false);
  const [registra, setRegistra] = useState(false);
  const [secondi, setSecondi] = useState(0);
  const [trascrive, setTrascrive] = useState(false);

  useEffect(() => {
    viva.current = true;
    return () => {
      viva.current = false;
      if (registratore.current && registratore.current.state !== "inactive") registratore.current.stop();
    };
  }, []);

  useEffect(() => {
    if (!registra) return;
    const da = Date.now();
    const orologio = window.setInterval(() => setSecondi(Math.floor((Date.now() - da) / 1000)), 250);
    return () => window.clearInterval(orologio);
  }, [registra]);

  const inizia = useCallback(async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!viva.current) { stream.getTracks().forEach((x) => x.stop()); return; }
      const mr = new MediaRecorder(stream, { mimeType: "audio/webm" });
      pezzi.current = [];
      mr.ondataavailable = (e) => { if (e.data.size > 0) pezzi.current.push(e.data); };
      mr.onstop = async () => {
        stream.getTracks().forEach((x) => x.stop());
        if (!viva.current || scartata.current) return;
        const blob = new Blob(pezzi.current, { type: "audio/webm" });
        if (blob.size < 1000) { toast.error(t("Registrazione troppo breve")); return; }
        setTrascrive(true);
        try {
          const fd = new FormData();
          fd.append("audio", blob, "voice.webm");
          const { data, error } = await supabase.functions.invoke("silvio-transcribe-audio", { body: fd });
          if (error) {
            const ctx = (error as { context?: unknown }).context;
            let body: { error?: string } = {};
            try { if (ctx instanceof Response) body = await ctx.json(); } catch { /* resta il messaggio di base */ }
            throw new Error(body.error ?? error.message);
          }
          const testo = ((data as { text?: string | null } | null)?.text ?? "").trim();
          if (!viva.current) return;
          if (!testo) { toast.error(t("Nessun testo trascritto")); return; }
          consegna.current(testo);
        } catch (e) {
          toast.error(t("Trascrizione fallita: {errore}", { errore: messaggioErrore(e) }));
        } finally {
          setTrascrive(false);
        }
      };
      registratore.current = mr;
      scartata.current = false;
      mr.start();
      setSecondi(0);
      setRegistra(true);
    } catch (e) {
      toast.error(t("Impossibile accedere al microfono: {errore}", { errore: e instanceof Error ? e.message : t("permesso negato") }));
    }
  }, [t]);

  const ferma = useCallback(() => {
    if (registratore.current && registratore.current.state !== "inactive") {
      registratore.current.stop();
      setRegistra(false);
    }
  }, []);
  /** Butta via la registrazione: niente trascrizione, quindi nessun consumo. */
  const scarta = useCallback(() => { scartata.current = true; ferma(); }, [ferma]);
  const flusso = useCallback(() => registratore.current?.stream, []);
  return { registra, secondi, trascrive, inizia, ferma, scarta, flusso };
}
