import {
  createContext,
  useContext,
  useRef,
  useState,
  useCallback,
  useEffect,
  type ComponentType,
  type ReactNode,
} from "react";
import { supabase } from "@/integrations/supabase/client";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { toast } from "sonner";
import { createPortal } from "react-dom";
import { Phone, Mic, MicOff, Pause, Play, Grid3X3 } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { PillIslandProps } from "@/components/ui/pill-island";
import { useLivelloVoce } from "./useLivelloVoce";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

import { useQueryClient } from "@tanstack/react-query";
import { normalizzaTelefono } from "@/lib/sms-utils";
import { useVoiceLines, type VoiceLine } from "@/lib/centralinoLines";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
type CallOptions = { name?: string; contactId?: string };
type Status =
  "idle" | "incoming" | "connecting" | "ringing" | "active" | "ending";

const NOTE: Partial<Record<Status, string>> = {
  incoming: "Chiamata in arrivo",
  connecting: "Connessione…",
  ringing: "Sta squillando…",
  ending: "Chiusura…",
};

interface SoftphoneApi {
  status: Status;
  session?: { id: string; contactId?: string; name?: string };
  audioStreams: () => MediaStream[];
  held: boolean;
  chosen: string;
  listening: boolean;
  choose: (id: string) => void;
  listen: (source: VoiceLine) => void;
  stop: () => void;
  startCall: (
    number: string,
    opts?: { name?: string; contactId?: string },
  ) => void;
}

const SoftphoneContext = createContext<SoftphoneApi | null>(null);

/** Hook tollerante: ritorna null se non c'è il provider (es. fuori dal CompanyLayout). */
export function useSoftphoneOptional(): SoftphoneApi | null {
  return useContext(SoftphoneContext);
}

/**
 * Se il pezzo dell'isola non si carica (rete debole, versione appena cambiata)
 * la telefonata deve restare governabile: nome, stato, rispondi e riaggancia.
 */
function PannelloEssenziale({
  call,
  onAccept,
  onHangup,
  labels,
}: PillIslandProps) {
  if (!call) return null;
  const arrivo = call.phase === "incoming";
  return (
    <div className="flex w-72 items-center gap-2 rounded-2xl bg-zinc-950 p-3 text-white shadow-xl">
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold">{call.name}</p>
        <p className="text-xs">{call.time ?? call.note}</p>
      </div>
      {arrivo && (
        <Button size="sm" onClick={onAccept}>
          {labels.accept}
        </Button>
      )}
      <Button size="sm" variant="destructive" onClick={onHangup}>
        {arrivo ? labels.decline : labels.hangup}
      </Button>
    </div>
  );
}

const REMOTE_AUDIO_ID = "telnyx-remote-audio";

function fmt(s: number) {
  const m = Math.floor(s / 60);
  const sec = s % 60;
  return `${m}:${String(sec).padStart(2, "0")}`;
}

export function SoftphoneProvider({ children }: { children: ReactNode }) {
  const tr = useT();
  const [status, setStatus] = useState<Status>("idle");
  const [peer, setPeer] = useState<{ number: string; name?: string } | null>(
    null,
  );
  const [sessionInfo, setSessionInfo] = useState<SoftphoneApi["session"]>();
  const [held, setHeld] = useState(false);
  const [holding, setHolding] = useState(false);
  const [pad, setPad] = useState(false);
  const [muted, setMuted] = useState(false);
  const [seconds, setSeconds] = useState(0);

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const clientRef = useRef<any>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const callRef = useRef<any>(null);
  const timerRef = useRef<number | null>(null);
  const [listening, setListening] = useState(false);
  const [chosen, setChosen] = useState("");
  const [pending, setPending] = useState<{
    number: string;
    opts?: CallOptions;
  } | null>(null);
  const [needsLines, setNeedsLines] = useState(false);
  const inventory = useVoiceLines(needsLines);
  const lines = (inventory.data || []).filter((l) => l.browser);
  const line = lines.find((l) => l.line_id === chosen);
  const companyId = useEffectiveCompanyId();
  const generation = useRef(0);
  const busy = useRef(false);
  const finishLog = useRef<(() => void) | null>(null);
  const cache = useQueryClient();
  const end = useCallback((disconnect = true) => {
    if (timerRef.current) clearInterval(timerRef.current);
    timerRef.current = null;
    const call = callRef.current;
    callRef.current = null;
    finishLog.current?.();
    finishLog.current = null;
    if (disconnect) {
      generation.current++;
      const client = clientRef.current;
      clientRef.current = null;
      busy.current = false;
      setListening(false);
      try {
        client?.disconnect();
      } catch {
        /* già disconnesso */
      }
    }
    try {
      if (call && !["destroy", "hangup", "purge"].includes(call.state))
        call.hangup();
    } catch {
      /* già chiusa */
    }
    setHeld(false);
    setHolding(false);
    setPad(false);
    setSeconds(0);
    setMuted(false);
    setPeer(null);
    setStatus("idle");
  }, []);
  useEffect(
    () => () => {
      end();
      setSessionInfo(undefined);
      setChosen("");
      setPending(null);
      setNeedsLines(false);
    },
    [companyId, end],
  );

  async function connect(
    source: VoiceLine,
    target?: { number: string; opts?: CallOptions },
  ) {
    if (busy.current || !companyId) return;
    setSessionInfo(undefined);
    busy.current = true;
    const session = ++generation.current;
    const current = () => session === generation.current;
    setStatus("connecting");
    setPeer({
      number: target?.number || source.numero,
      name: target?.opts?.name,
    });
    const fail = (message: string) => {
      if (current()) {
        toast.error(message);
        end();
      }
    };
    try {
      const ms = await navigator.mediaDevices.getUserMedia({ audio: true });
      ms.getTracks().forEach((track) => track.stop());
      if (!current()) return;
      const { data, error } = await supabase.functions.invoke(
        "telnyx-webrtc-token",
        {
          body: {
            company_id: companyId,
            line_id: source.line_id,
            caller_number: source.numero,
          },
        },
      );
      if (error || !data?.login_token || data.caller_number !== source.numero)
        throw new Error(
          tr("Linea non autorizzata o centralino non configurato."),
        );
      const { TelnyxRTC } = await import("@telnyx/webrtc");
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!current()) return;
      if (!user) throw new Error(tr("Sessione scaduta"));
      const client = new TelnyxRTC({ login_token: data.login_token });
      clientRef.current = client;
      client.remoteElement = REMOTE_AUDIO_ID;
      let ready = false;
      const timeout = window.setTimeout(() => {
        if (!ready) fail(tr("Il telefono non si è collegato. Riprova."));
      }, 20000);
      client.on("telnyx.ready", () => {
        if (!current() || ready) return;
        ready = true;
        clearTimeout(timeout);
        if (!target) {
          setStatus("idle");
          setListening(true);
          return;
        }
        try {
          callRef.current = client.newCall({
            destinationNumber: target.number,
            callerNumber: source.numero,
            audio: true,
            video: false,
            remoteElement: REMOTE_AUDIO_ID,
          });
        } catch {
          fail(tr("Impossibile avviare la chiamata"));
        }
      });
      client.on("telnyx.error", () =>
        fail(tr("Errore di connessione alla centralina")),
      );
      client.on("telnyx.socket.close", () =>
        fail(tr("Telefono disconnesso. Ricollega il browser.")),
      );
      client.on("telnyx.notification", (n) => {
        if (!current() || n.type !== "callUpdate" || !n.call) return;
        const call = n.call;
        const st = String(call.state);
        if (
          !target &&
          callRef.current &&
          callRef.current !== call &&
          st === "ringing"
        ) {
          void call.hangup();
          return;
        }
        if (!target && !callRef.current && st === "ringing") {
          setSessionInfo(undefined);
          callRef.current = call;
          setPeer({
            number: call.options.remoteCallerNumber || tr("Numero privato"),
          });
          setStatus("incoming");
        }
        if (callRef.current !== call) return;
        if (target && ["ringing", "trying", "requesting", "early"].includes(st))
          setStatus("ringing");
        if (st === "active" && !timerRef.current) {
          setStatus("active");
          timerRef.current = window.setInterval(
            () => setSeconds((s) => s + 1),
            1000,
          );
          const started = Date.now();
          const log = supabase
            .from("human_call_logs")
            .insert({
              company_id: companyId,
              user_id: user.id,
              user_name: user.user_metadata?.full_name || null,
              contact_id: target?.opts?.contactId,
              contact_name: target?.opts?.name,
              direction: target ? "outbound" : "inbound",
              to_number: target?.number || source.numero,
              from_number: target
                ? source.numero
                : call.options.remoteCallerNumber || null,
              telnyx_session_id: call.telnyxIDs?.telnyxSessionId || call.id,
              status: "active",
            })
            .select("id")
            .single()
            .then((r) => {
              if (r.data?.id && current() && callRef.current === call)
                setSessionInfo({
                  id: r.data.id,
                  contactId: target?.opts?.contactId,
                  name: target?.opts?.name,
                });
              return r.data?.id;
            });
          finishLog.current = async () => {
            const ended = Date.now();
            const id = await log;
            if (id)
              await supabase
                .from("human_call_logs")
                .update({
                  status: "completed",
                  ended_at: new Date(ended).toISOString(),
                  duration_seconds: Math.round((ended - started) / 1000),
                })
                .eq("id", id)
                .eq("company_id", companyId);
            void cache.invalidateQueries({
              queryKey: ["centralino-calls", companyId],
            });
          };
        }
        if (["hangup", "destroy", "purge"].includes(st)) {
          if (!target && !finishLog.current)
            void supabase
              .from("human_call_logs")
              .insert({
                company_id: companyId,
                user_id: user.id,
                direction: "inbound",
                to_number: source.numero,
                from_number: call.options.remoteCallerNumber || null,
                status: "no_answer",
                telnyx_session_id: call.telnyxIDs?.telnyxSessionId || call.id,
                ended_at: new Date().toISOString(),
              })
              .then(() =>
                cache.invalidateQueries({
                  queryKey: ["centralino-calls", companyId],
                }),
              );
          end(!!target);
        }
      });
      await client.connect();
    } catch (error) {
      fail(
        error instanceof DOMException
          ? tr("Controlla il permesso del microfono.")
          : error instanceof Error
            ? error.message
            : tr("Impossibile collegare il telefono"),
      );
    }
  }
  function startCall(number: string, opts?: CallOptions) {
    if (status !== "idle" || busy.current) {
      toast.error(
        tr("Disattiva la ricezione o termina la chiamata prima di chiamare."),
      );
      return;
    }
    const target = normalizzaTelefono(number.trim().replace(/^00/, "+"));
    if (
      !target.valido ||
      !/^\+[1-9]\d{6,14}$/.test(target.e164) ||
      /[#*]/.test(number)
    ) {
      toast.error(tr("Controlla il numero di telefono."));
      return;
    }
    setNeedsLines(true);
    if (line) void connect(line, { number: target.e164, opts });
    else setPending({ number: target.e164, opts });
  }
  const answerLock = useRef(false);
  async function answer() {
    if (!callRef.current || answerLock.current) return;
    const call = callRef.current;
    answerLock.current = true;
    try {
      setStatus("connecting");
      await call.answer();
    } catch {
      if (callRef.current === call) {
        toast.error(tr("Risposta non riuscita"));
        end();
      }
    } finally {
      answerLock.current = false;
    }
  }
  const toggleMute = useCallback(() => {
    const call = callRef.current;
    if (!call) return;
    try {
      if (typeof call.toggleAudioMute === "function") call.toggleAudioMute();
      else if (muted && typeof call.unmuteAudio === "function")
        call.unmuteAudio();
      else if (!muted && typeof call.muteAudio === "function") call.muteAudio();
      setMuted((m) => !m);
    } catch {
      /* noop */
    }
  }, [muted]);

  async function toggleHold() {
    const call = callRef.current;
    if (!call || holding) return;
    setHolding(true);
    try {
      if (held) await call.unhold();
      else await call.hold();
      if (callRef.current === call) setHeld(!held);
    } catch {
      toast.error(tr("Operazione non riuscita"));
    } finally {
      setHolding(false);
    }
  }

  const hangup = useCallback(() => {
    setStatus("ending");
    if (listening && callRef.current) {
      try {
        callRef.current.hangup();
      } catch {
        end();
      }
    } else end();
  }, [end, listening]);

  // L'isola (con le sue animazioni) si scarica quando il telefono serve davvero:
  // alla scelta della linea o quando il browser si mette in ricezione.
  const [Isola, setIsola] =
    useState<ComponentType<PillIslandProps>>(() => PannelloEssenziale);
  const serve = needsLines || listening || status !== "idle";
  useEffect(() => {
    if (!serve) return;
    let vivo = true;
    import("@/components/ui/pill-island")
      .then((m) => {
        if (vivo) setIsola(() => m.PillIsland);
      })
      .catch(() => {
        /* resta il pannello essenziale */
      });
    return () => {
      vivo = false;
    };
  }, [serve]);
  const nome = peer?.name || peer?.number || tr("Numero privato");
  const livello = useLivelloVoce(
    status === "active" && !held,
    () => callRef.current?.remoteStream,
  );

  return (
    <SoftphoneContext.Provider
      value={{
        status,
        session: sessionInfo,
        held,
        audioStreams: () =>
          [callRef.current?.remoteStream, callRef.current?.localStream].filter(
            Boolean,
          ),
        startCall,
        chosen,
        listening,
        choose: (id) => {
          setChosen(id);
          setNeedsLines(true);
        },
        listen: (source) => void connect(source),
        stop: () => end(),
      }}
    >
      {children}
      <Dialog
        open={!!pending}
        onOpenChange={(open) => {
          if (!open) setPending(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {tr("Chiama")} {pending?.number}
            </DialogTitle>
          </DialogHeader>
          <p>{tr("Scegli il numero da mostrare al destinatario")}</p>
          {inventory.isPending
            ? tr("Carico le linee…")
            : inventory.isError
              ? tr("Verifica linee non riuscita")
              : !lines.length
                ? tr(
                    "Nessuna linea voce abilitata per il browser. Apri Numeri e collegamenti.",
                  )
                : lines.map((l) => (
                    <Button
                      key={l.line_id}
                      onClick={() => {
                        if (pending) {
                          setChosen(l.line_id);
                          void connect(l, pending);
                          setPending(null);
                        }
                      }}
                    >
                      {l.numero}
                    </Button>
                  ))}
        </DialogContent>
      </Dialog>
      {/* elemento audio remoto: la voce dell'interlocutore esce da qui */}
      <audio id={REMOTE_AUDIO_ID} autoPlay />

      {createPortal(
        <div className="pointer-events-none fixed inset-x-0 top-[calc(env(safe-area-inset-top)+0.5rem)] z-[100] flex justify-center">
          <Isola
            call={
              status === "idle"
                ? null
                : {
                    name: nome,
                    phase: status,
                    note: held ? tr("In attesa") : NOTE[status] && tr(NOTE[status]),
                    time: status === "active" ? fmt(seconds) : undefined,
                  }
            }
            level={livello}
            compactIcon={muted ? <MicOff /> : held ? <Pause /> : <Phone />}
            onAccept={() => void answer()}
            onHangup={hangup}
            labels={{
              accept: tr("Rispondi"),
              decline: tr("Rifiuta"),
              hangup: tr("Riaggancia"),
              minimize: tr("Riduci"),
              expand: tr("Espandi"),
              status:
                status === "active"
                  ? tr("In chiamata · {seconds}", { seconds: nome })
                  : [nome, NOTE[status] && tr(NOTE[status])]
                      .filter(Boolean)
                      .join(" · "),
            }}
            actions={[
              {
                id: "muto",
                label: tr("Muto"),
                ariaLabel: muted ? tr("Riattiva microfono") : tr("Muto"),
                icon: muted ? <MicOff /> : <Mic />,
                on: muted,
                onPress: toggleMute,
              },
              {
                id: "attesa",
                label: tr(held ? "Riprendi" : "In attesa"),
                icon: held ? <Play /> : <Pause />,
                on: held,
                disabled: holding,
                onPress: () => void toggleHold(),
              },
              {
                id: "tastierino",
                label: tr("Tastierino"),
                icon: <Grid3X3 />,
                on: pad,
                expanded: pad,
                onPress: () => setPad(!pad),
              },
            ]}
            panel={
              pad && (
                <div className="grid grid-cols-3 gap-1.5">
                  {[..."123456789*0#"].map((d) => (
                    <button
                      type="button"
                      key={d}
                      disabled={held}
                      onClick={() => callRef.current?.dtmf(d)}
                      className="h-11 w-16 rounded-full bg-white/10 text-lg font-medium outline-none transition-colors hover:bg-white/20 focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-40 dark:bg-zinc-950/10 dark:hover:bg-zinc-950/20"
                    >
                      {d}
                    </button>
                  ))}
                </div>
              )
            }
          />
        </div>,
        document.body,
      )}
    </SoftphoneContext.Provider>
  );
}
