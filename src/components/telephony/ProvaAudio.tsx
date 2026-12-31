import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { useLivelloVoce } from "@/hooks/useLivelloVoce";
export function ProvaAudio() {
  const request = useRef(0);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [message, setMessage] = useState("");
  const [pending, setPending] = useState(false);
  const level = useLivelloVoce(!!stream, () => stream);
  useEffect(
    () => () => {
      request.current++;
    },
    [],
  );
  useEffect(() => {
    if (!stream) return;
    let peak = 0;
    const tick = setInterval(() => {
      peak = Math.max(peak, level());
    }, 100);
    const finish = setTimeout(() => {
      setMessage(
        peak > 0.03
          ? "Segnale audio rilevato. Verifica ora la linea con una prova reale."
          : "Nessun segnale rilevato. Controlla ingresso e volume.",
      );
      setStream(null);
    }, 5000);
    return () => {
      clearTimeout(finish);
      clearInterval(tick);
      stream.getTracks().forEach((t) => t.stop());
    };
  }, [stream, level]);
  async function start() {
    if (stream || pending) {
      request.current++;
      setPending(false);
      setStream(null);
      setMessage("Prova interrotta.");
      return;
    }
    const id = ++request.current;
    setPending(true);
    setMessage("Consenti l’accesso al microfono.");
    try {
      const audio = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (request.current !== id) {
        audio.getTracks().forEach((t) => t.stop());
        return;
      }
      setStream(audio);
      setMessage("Parla per cinque secondi. L’audio resta sul dispositivo.");
    } catch {
      if (request.current === id)
        setMessage(
          "Microfono non disponibile. Controlla i permessi del browser.",
        );
    } finally {
      if (request.current === id) setPending(false);
    }
  }
  return (
    <div className="space-y-1">
      <Button
        size="sm"
        variant="outline"
        type="button"
        onClick={() => void start()}
      >
        {stream || pending ? "Interrompi prova" : "Prova microfono · 5 s"}
      </Button>
      <p role="status" className="text-xs">
        {message}
      </p>
    </div>
  );
}
