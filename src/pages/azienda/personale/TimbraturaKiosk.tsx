import { useState, useEffect, useLayoutEffect, useRef } from "react";
import { useMyHrProfilo, useMyTodayTimbrature, useTimbra } from "@/hooks/useTimbratura";
import { useGPS } from "@/hooks/useGPS";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import { LogIn, LogOut, Coffee, Play, MapPin, Loader2, Clock, AlertTriangle } from "lucide-react";
import { toast } from "sonner";
import { minutiTimbrati } from "@/lib/personale/minutiTimbrati";
import type { TimbraturaTipo } from "@/types/hr";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";

function LiveClock() {
  const [now, setNow] = useState(new Date());
  useEffect(() => {
    const interval = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(interval);
  }, []);

  const time = now.toLocaleTimeString(intlCampo(), { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  const date = now.toLocaleDateString(intlCampo(), { weekday: "long", day: "numeric", month: "long" });

  return (
    <div className="text-center">
      <p className="text-4xl font-semibold tabular-nums">{time}</p>
      <p className="text-sm text-muted-foreground first-letter:uppercase mt-1">{date}</p>
    </div>
  );
}

const NOMI: Record<string, string> = {
  entrata: "Entrata", uscita: "Uscita", pausa_inizio: "Inizio pausa", inizio_pausa: "Inizio pausa", pausa_fine: "Fine pausa", fine_pausa: "Fine pausa",
};

type KioskState = "not_clocked" | "working" | "on_break";

export default function TimbraturaKiosk() {
  const tr = useT();
  const companyId = useEffectiveCompanyId();
  const { data: profilo, isLoading: loadingProfilo } = useMyHrProfilo();
  const registro = useMyTodayTimbrature(profilo?.id);
  const timbrature = registro.data ?? [];
  const nonDisponibile = registro.isError || registro.failureCount > 0 || registro.isPaused || !registro.data;
  const bloccato = nonDisponibile || registro.isFetching;
  const gps = useGPS(companyId);
  const timbraMutation = useTimbra();
  // Il GPS può impiegare secondi: due tocchi non devono fare due timbrature.
  const invio = useRef(false);
  const [inCorso, setInCorso] = useState(false);

  // Determine state from today's timbrature
  const lastTimbratura = timbrature[timbrature.length - 1];
  const state: KioskState = !lastTimbratura
    ? "not_clocked"
    : lastTimbratura.tipo === "uscita"
    ? "not_clocked"
    : lastTimbratura.tipo === "pausa_inizio" || lastTimbratura.tipo === "inizio_pausa"
    ? "on_break"
    : "working";

  const firstEntry = timbrature.find((t) => t.tipo === "entrata");

  // Mentre si lavora l'ora avanza ogni minuto; a giornata chiusa i tratti sono finiti e il totale resta fermo.
  const [adesso, setAdesso] = useState(() => Date.now());
  useEffect(() => {
    if (state === "not_clocked") return;
    const interval = setInterval(() => setAdesso(Date.now()), 60000);
    return () => clearInterval(interval);
  }, [timbrature.length, state]);

  // Scarta la lettura GPS se nel frattempo cambia il profilo, cambia l’ultimo evento
  // o il registro diventa indisponibile, anche se una successiva riprova riesce.
  const versione = useRef(0);
  useLayoutEffect(() => () => { versione.current++; }, [companyId, profilo?.id, lastTimbratura?.id, nonDisponibile]);

  const handleTimbra = async (tipo: TimbraturaTipo) => {
    if (!profilo || !companyId || bloccato) return;
    const iniziale = versione.current;

    if (invio.current) return;
    invio.current = true;
    setInCorso(true);
    try {
      // La posizione di adesso, non quella dell'ultimo disegno: prima la prima timbratura partiva sempre senza.
      const letta = await gps.requestPosition();
      if (iniziale !== versione.current) return;
      const posizione = letta?.status === "success" ? letta : null;
      await timbraMutation.mutateAsync({
        companyId,
        profiloId: profilo.id,
        tipo,
        gps: letta,
      });

      // Feedback
      const labels: Record<string, string> = {
        entrata: tr("Entrata registrata"),
        uscita: tr("Uscita registrata"),
        pausa_inizio: tr("Pausa iniziata"),
        inizio_pausa: tr("Pausa iniziata"),
        pausa_fine: tr("Pausa terminata"),
        fine_pausa: tr("Pausa terminata"),
      };
      toast.success(labels[tipo] || tr("Timbratura registrata"), {
        description: posizione?.in_sede
          ? posizione.sede_nome
          : posizione?.sede_verificata
          ? tr("Posizione fuori sede")
          : undefined,
      });

      if ("vibrate" in navigator) navigator.vibrate([100, 50, 100]);
    } catch { /* il messaggio lo mostra la timbratura */ } finally { invio.current = false; setInCorso(false); }
  };

  const minuti = minutiTimbrati(timbrature, adesso);
  const hoursStr = `${Math.floor(minuti / 60)}h ${minuti % 60}m`;

  if (loadingProfilo || registro.isLoading) {
    return (
      <div className="mx-auto w-full max-w-md space-y-4 py-6">
        <div className="flex flex-col items-center gap-3">
          <Skeleton className="h-16 w-16 rounded-full" />
          <Skeleton className="h-5 w-40" />
          <Skeleton className="h-4 w-28" />
        </div>
        <Skeleton className="h-24 w-full rounded-xl" />
        <Skeleton className="h-14 w-full rounded-xl" />
      </div>
    );
  }

  if (!profilo) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] text-center space-y-3">
        <AlertTriangle className="h-12 w-12 text-orange-500" />
        <h2 className="text-lg font-semibold">{tr("Profilo HR non trovato")}</h2>
        <p className="text-sm text-muted-foreground">{tr("Il tuo account non è collegato a un profilo HR attivo.")}</p>
      </div>
    );
  }

  if (nonDisponibile) {
    return (
      <div className="mx-auto flex max-w-md flex-col items-center gap-3 py-6 text-center">
        <p role="alert" className="font-semibold">{tr("Timbrature non caricate")}</p>
        <Button variant="outline" disabled={registro.isFetching} onClick={() => void registro.refetch()}>
          {tr("Riprova")}
        </Button>
      </div>
    );
  }

  return (
    <div className="max-w-md mx-auto space-y-6 py-4">
      {/* Header */}
      <div className="flex items-center gap-3">
        <div
          className="w-12 h-12 rounded-full flex items-center justify-center text-white font-bold text-lg"
          style={{ backgroundColor: (profilo as any).colore_avatar || "#0EA5E9" }}
        >
          {(profilo as any).nome?.[0]}{(profilo as any).cognome?.[0]}
        </div>
        <div>
          <p className="font-semibold">{tr("Ciao, {nome}!", { nome: String((profilo as any).nome ?? "") })}</p>
          <p className="text-sm text-muted-foreground">{(profilo as any).mansione || tr("Dipendente")}</p>
        </div>
      </div>

      {/* Clock */}
      <Card>
        <CardContent className="py-8">
          <LiveClock />
        </CardContent>
      </Card>

      {/* Main Action Card */}
      <Card>
        <CardContent className="py-6 space-y-4">
          {state === "not_clocked" && (
            <>
              <div className="text-center space-y-2">
                <Clock className="h-12 w-12 mx-auto text-muted-foreground/50" />
                {firstEntry ? (
                  <p className="text-sm text-muted-foreground">
                    {tr("Giornata completata — Ore lavorate:")} <strong>{hoursStr}</strong>
                  </p>
                ) : (
                  <p className="text-sm text-muted-foreground">{tr("Pronto per iniziare la giornata")}</p>
                )}
              </div>
              <Button
                className="h-24 w-full text-xl [&_svg]:size-7"
                size="lg"
                onClick={() => handleTimbra("entrata")}
                disabled={inCorso || bloccato}
              >
                {inCorso ? (
                  <Loader2 className="h-6 w-6 mr-2 animate-spin" />
                ) : (
                  <LogIn className="h-6 w-6 mr-2" />
                )}
                {tr("Timbra Entrata")}
              </Button>
            </>
          )}

          {state === "working" && (
            <>
              <div className="text-center space-y-1">
                <Badge variant="outline" className="text-emerald-600 border-emerald-300">
                  <span className="mr-1.5 h-2 w-2 rounded-full bg-emerald-500" />
                  {tr("In Lavoro")}
                </Badge>
                {firstEntry && (
                  <p className="text-sm text-muted-foreground">{tr("Entrata alle {ora_evento}", { ora_evento: firstEntry.ora_evento?.slice(0, 5) })}</p>
                )}
                <p className="text-3xl font-bold">{hoursStr}</p>
                <p className="text-xs text-muted-foreground">
                  {tr("su {ore}h previste", { ore: (profilo as any).ore_giornaliere || 8 })}
                </p>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <Button
                  variant="destructive"
                  className="col-span-2 h-24 w-full text-xl [&_svg]:size-7"
                  onClick={() => handleTimbra("uscita")}
                  disabled={inCorso || bloccato}
                >
                  <LogOut className="h-5 w-5 mr-2" />
                  {tr("Timbra Uscita")}
                </Button>
                <Button
                  variant="outline"
                  className="col-span-2 h-16 w-full text-lg [&_svg]:size-6"
                  onClick={() => handleTimbra("pausa_inizio")}
                  disabled={inCorso || bloccato}
                >
                  <Coffee className="h-5 w-5 mr-2" />
                  {tr("Inizia Pausa")}
                </Button>
              </div>
            </>
          )}

          {state === "on_break" && (
            <>
              <div className="text-center space-y-1">
                <Badge variant="outline" className="text-orange-600 border-orange-300">
                  <Coffee className="h-3 w-3 mr-1" />
                  {tr("In Pausa")}
                </Badge>
                <p className="text-sm text-muted-foreground mt-2">
                  {tr("Pausa iniziata alle")}{" "}
                  {timbrature
                    .filter((t) => t.tipo === "pausa_inizio" || t.tipo === "inizio_pausa")
                    .pop()
                    ?.ora_evento?.slice(0, 5)}
                </p>
              </div>
              <Button
                className="h-24 w-full text-xl [&_svg]:size-7"
                onClick={() => handleTimbra("pausa_fine")}
                disabled={inCorso || bloccato}
              >
                <Play className="h-5 w-5 mr-2" />
                {tr("Fine Pausa — Riprendi")}
              </Button>
            </>
          )}
        </CardContent>
      </Card>

      {/* GPS Status */}
      <div className="flex items-center justify-center gap-2 text-xs text-muted-foreground">
        <MapPin className="h-3 w-3" />
        {(gps.status === "loading" || gps.dettagli_in_arrivo) && tr("Rilevazione GPS in corso...")}
        {gps.status === "success" && gps.in_sede && gps.sede_nome}
        {gps.status === "success" && gps.sede_verificata && !gps.in_sede && `${tr("Fuori sede")}${gps.address ? ` · ${gps.address}` : ""}`}
        {gps.status === "success" && !gps.dettagli_in_arrivo && !gps.sede_verificata && tr("Posizione rilevata; verifica sede non disponibile")}
        {gps.status === "denied" && tr("GPS non disponibile")}
        {gps.status === "error" && tr("Errore GPS")}
        {gps.status === "idle" && tr("GPS pronto")}
      </div>

      {/* Today Summary */}
      {timbrature.length > 0 && (
        <Card>
          <CardContent className="py-3">
            <p className="text-xs font-semibold text-muted-foreground mb-2">{tr("Timbrature di oggi")}</p>
            <div className="space-y-1">
              {timbrature.map((t) => (
                <div key={t.id} className="flex items-center justify-between text-sm">
                  <span>{tr(NOMI[t.tipo] ?? t.tipo.replace("_", " "))}</span>
                  <span className="text-muted-foreground">{t.ora_evento?.slice(0, 5)}</span>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
