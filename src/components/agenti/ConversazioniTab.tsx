import { useState, useRef, useCallback, useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { callElevenLabsProxy } from "@/modules/ai-agents/hooks/useElevenLabsProxy";
import { useUnifiedAgents } from "@/hooks/useUnifiedAgents";
import {
  MessageSquare,
  Loader2,
  Play,
  Pause,
  Clock,
  PhoneIncoming,
  PhoneOutgoing,
  ChevronLeft,
  Bot,
  User,
  Volume2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { toast } from "sonner";
import { format } from "date-fns";
import { useT, dateFnsCampo } from "@/lib/campo/lingua/LinguaCampo";

interface ConversationV2 {
  id: string;
  agent_id: string;
  company_id: string;
  elevenlabs_conversation_id: string | null;
  voice_provider?: string | null;
  contact_id: string | null;
  stato: string;
  canale: string;
  direzione: string | null;
  durata_secondi: number | null;
  riassunto: string | null;
  trascrizione_json: { role?: string; message?: string; time?: number }[] | null;
  numero_chiamante: string | null;
  numero_chiamato: string | null;
  sentiment: string | null;
  costo_crediti: number | null;
  creato_il: string;
  iniziata_il: string | null;
  terminata_il: string | null;
  audio_url: string | null;
}

interface ConversazioniTabProps {
  agentIdFilter?: string;
}

export function ConversazioniTab({ agentIdFilter }: ConversazioniTabProps = {}) {
  const t = useT();
  const companyId = useEffectiveCompanyId();
  const [agentFilter, setAgentFilter] = useState(agentIdFilter || "tutti");

  // Sync agentIdFilter prop changes
  useEffect(() => {
    setAgentFilter(agentIdFilter || "tutti");
  }, [agentIdFilter]);
  const [selectedConv, setSelectedConv] = useState<ConversationV2 | null>(null);
  useEffect(() => { setSelectedConv(null); }, [companyId]);

  const { data: agents = [] } = useUnifiedAgents();

  const { data: conversations = [], isLoading, isError, refetch } = useQuery({
    queryKey: ["ai-conversations-v2", companyId, agentFilter],
    enabled: !!companyId,
    queryFn: async () => {
      let q = supabase
        .from("ai_conversations_v2" as never)
        .select("*")
        .eq("company_id", companyId!)
        .eq("canale", "voce")
        .order("creato_il", { ascending: false })
        .limit(100);

      if (agentFilter !== "tutti") {
        q = q.eq("agent_id", agentFilter);
      }

      const { data, error } = await q;
      if (error) throw error;
      return (data ?? []) as unknown as ConversationV2[];
    },
  });

  if (selectedConv && selectedConv.company_id === companyId) {
    return (
      <ConversazioneDetail
        conv={selectedConv}
        agentName={agents.find((a) => a.id === selectedConv.agent_id)?.nome || t("Agente")}
        onBack={() => setSelectedConv(null)}
      />
    );
  }

  return (
    // Telefono: il filtro agente a tutta larghezza (il titolo lo dice la scheda),
    // righe più basse, stato vuoto in una riga.
    <div className="space-y-6 max-md:space-y-3">
      {/* Header — solo il filtro, anche da tablet: il titolo «Conversazioni»
          (la scheda si chiama «Chiamate») e la frase sul telefono erano già via. */}
      <div className="flex items-center justify-between">
        <Select value={agentFilter} onValueChange={setAgentFilter}>
          <SelectTrigger className="w-52 h-8 text-sm max-md:h-9 max-md:w-full">
            <SelectValue placeholder={t("Filtra per agente")} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="tutti">{t("Tutti gli agenti")}</SelectItem>
            {agents.map((a) => (
              <SelectItem key={a.id} value={a.id}>
                {a.nome}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {/* List */}
      {isLoading ? (
        <div className="flex items-center justify-center py-16">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      ) : isError ? (
        <div role="alert" className="rounded-lg border p-4"><p>{t("Impossibile caricare le chiamate.")}</p>
          <Button variant="outline" className="mt-2" onClick={() => refetch()}>{t("Riprova")}</Button></div>
      ) : conversations.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-16 text-center max-md:py-4">
          <div className="w-14 h-14 rounded-xl bg-primary/10 flex items-center justify-center mb-3 max-md:hidden">
            <MessageSquare className="h-7 w-7 text-primary" />
          </div>
          <p className="text-foreground font-medium max-md:text-[13px]">{t("Nessuna conversazione")}</p>
          <p className="text-sm text-muted-foreground mt-1 max-md:hidden">
            {t("Le conversazioni appariranno qui dopo che gli agenti gestiscono le prime chiamate o chat.")}
          </p>
          {/* Audit AI 2026-06: senza il webhook eventi del provider vocale i
              dati non arrivano MAI — dirlo evita di scambiare il vuoto per
              "nessuna attività". */}
          <p className="mt-3 rounded-lg border border-orange-200 bg-orange-50 px-3 py-1.5 text-xs text-orange-800 max-md:mt-1.5 max-md:border-0 max-md:bg-transparent max-md:p-0 max-md:text-[11px]">
            {t("Qui compaiono le chiamate effettive ricevute dal backend. Le prove vocali e le simulazioni sono separate dallo storico reale.")}
          </p>
        </div>
      ) : (
        <div className="space-y-2">
          {conversations.map((conv) => {
            const agente = agents.find((a) => a.id === conv.agent_id);
            const dur = conv.durata_secondi || 0;
            const mins = Math.floor(dur / 60);
            const secs = dur % 60;

            return (
              <button
                key={conv.id}
                onClick={() => setSelectedConv(conv)}
                className="w-full rounded-lg border border-slate-200 bg-white p-4 text-left shadow-sm transition-all hover:border-primary/50 hover:bg-slate-50 hover:shadow max-md:px-3 max-md:py-2.5 max-md:shadow-none"
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-lg bg-primary/10 flex items-center justify-center max-md:hidden">
                      {conv.direzione === "outbound" ? (
                        <PhoneOutgoing className="h-4 w-4 text-primary" />
                      ) : (
                        <PhoneIncoming className="h-4 w-4 text-primary" />
                      )}
                    </div>
                    <div>
                      <p className="text-sm font-medium text-foreground">
                        {agente?.nome || t("Agente sconosciuto")}
                        {conv.voice_provider === "fish_audio" && <Badge variant="outline" className="ml-2 text-[10px]">Fish Audio</Badge>}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {conv.numero_chiamante || conv.elevenlabs_conversation_id?.slice(0, 12) || conv.id.slice(0, 8)}
                        {conv.numero_chiamato && ` → ${conv.numero_chiamato}`}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-3 text-right">
                    <div>
                      <div className="flex items-center gap-1.5 justify-end">
                        <Clock className="h-3 w-3 text-muted-foreground" />
                        <span className="text-xs text-muted-foreground">
                          {mins}:{secs.toString().padStart(2, "0")}
                        </span>
                      </div>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        {format(new Date(conv.creato_il), "dd MMM HH:mm", { locale: dateFnsCampo() })}
                      </p>
                    </div>
                    <Badge
                      variant={conv.stato === "completata" ? "default" : "secondary"}
                      className="text-[10px]"
                    >
                      {conv.stato}
                    </Badge>
                    {conv.sentiment && (
                      <Badge
                        variant="outline"
                        className={`text-[10px] max-md:hidden ${
                          conv.sentiment === "positivo"
                            ? "border-green-300 text-green-600"
                            : conv.sentiment === "negativo"
                              ? "border-red-300 text-red-600"
                              : ""
                        }`}
                      >
                        {conv.sentiment}
                      </Badge>
                    )}
                  </div>
                </div>
                {conv.riassunto && (
                  <p className="text-xs text-muted-foreground mt-2 line-clamp-1">{conv.riassunto}</p>
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

// ─── Detail view with audio player + transcription ───
function ConversazioneDetail({
  conv,
  agentName,
  onBack,
}: {
  conv: ConversationV2;
  agentName: string;
  onBack: () => void;
}) {
  const t = useT();
  const companyId = useEffectiveCompanyId();
  const audioRef = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [audioSrc, setAudioSrc] = useState<string | null>(conv.audio_url);
  const [loadingAudio, setLoadingAudio] = useState(false);

  const transcript = (conv.trascrizione_json || []) as { role?: string; message?: string; time?: number }[];
  const dur = conv.durata_secondi || 0;

  // Cleanup blob URLs to prevent memory leaks
  useEffect(() => {
    return () => {
      if (audioSrc && audioSrc.startsWith("blob:")) {
        URL.revokeObjectURL(audioSrc);
      }
    };
  }, [audioSrc]);

  const fetchAudio = useCallback(async () => {
    if (audioSrc) return audioSrc;
    if (!companyId || !conv.elevenlabs_conversation_id) return null;
    setLoadingAudio(true);
    try {
      const result = await callElevenLabsProxy<{ audio_base64: string; content_type: string }>({
        action: "get_conversation_audio",
        company_id: companyId!,
        payload: { conversation_id: conv.elevenlabs_conversation_id },
      });
      if (!result?.audio_base64) throw new Error(t("Registrazione non disponibile"));
      const source = `data:${result.content_type};base64,${result.audio_base64}`;
      setAudioSrc(source);
      return source;
    } catch (e: any) {
      toast.error(t("Impossibile caricare l'audio"));
      return null;
    } finally {
      setLoadingAudio(false);
    }
  }, [conv.elevenlabs_conversation_id, audioSrc, companyId]);

  const togglePlay = async () => {
    try {
      if (playing) { audioRef.current?.pause(); return; }
      const source = audioSrc || await fetchAudio();
      const audio = audioRef.current;
      if (!audio || !source) return;
      // The first click precedes React's next render: set src before play().
      if (audio.src !== source) audio.src = source;
      await audio.play();
    } catch { setPlaying(false); toast.error(t("Impossibile riprodurre la registrazione")); }
  };

  const seekTo = (time: number) => {
    if (audioRef.current) {
      audioRef.current.currentTime = time;
      setCurrentTime(time);
      if (!playing) {
        audioRef.current.play().catch(() => toast.error(t("Impossibile riprodurre la registrazione")));
      }
    }
  };

  return (
    <div className="space-y-6">
      {/* Back + Header */}
      <div className="flex items-center gap-3">
        <Button variant="ghost" size="sm" onClick={onBack}>
          <ChevronLeft className="h-4 w-4 mr-1" /> {t("Indietro")}
        </Button>
        <div className="flex-1">
          <h2 className="text-lg font-semibold text-foreground">{agentName}</h2>
          <p className="text-xs text-muted-foreground">
            {format(new Date(conv.creato_il), "dd MMMM yyyy, HH:mm", { locale: dateFnsCampo() })}
            {" · "}
            {Math.floor(dur / 60)}:{(dur % 60).toString().padStart(2, "0")} {t("min")}
            {conv.direzione && ` · ${conv.direzione === "inbound" ? t("In entrata") : t("In uscita")}`}
          </p>
        </div>
        <Badge variant={conv.stato === "completata" ? "default" : "secondary"}>{conv.stato}</Badge>
      </div>

      {/* Audio Player */}
      {(conv.elevenlabs_conversation_id || audioSrc) && (
        <Card>
          <CardContent className="py-4">
            <div className="flex items-center gap-3">
              <Button
                variant="outline"
                size="icon"
                className="h-10 w-10 rounded-full"
                onClick={togglePlay}
                disabled={loadingAudio}
              >
                {loadingAudio ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : playing ? (
                  <Pause className="h-4 w-4" />
                ) : (
                  <Play className="h-4 w-4 ml-0.5" />
                )}
              </Button>
              <div className="flex-1">
                <div className="w-full bg-muted rounded-full h-1.5">
                  <div
                    className="bg-primary h-1.5 rounded-full transition-all"
                    style={{ width: dur > 0 ? `${(currentTime / dur) * 100}%` : "0%" }}
                  />
                </div>
                <div className="flex justify-between mt-1">
                  <span className="text-[10px] text-muted-foreground">
                    {Math.floor(currentTime / 60)}:{Math.floor(currentTime % 60).toString().padStart(2, "0")}
                  </span>
                  <span className="text-[10px] text-muted-foreground">
                    {Math.floor(dur / 60)}:{(dur % 60).toString().padStart(2, "0")}
                  </span>
                </div>
              </div>
              <Volume2 className="h-4 w-4 text-muted-foreground" />
            </div>
              <audio
                ref={audioRef}
                src={audioSrc}
                onPlay={() => setPlaying(true)}
                onPause={() => setPlaying(false)}
                onTimeUpdate={() => setCurrentTime(audioRef.current?.currentTime || 0)}
                onEnded={() => setPlaying(false)}
                className="hidden"
              />
          </CardContent>
        </Card>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Transcription */}
        <Card className="lg:col-span-2">
          <CardHeader className="pb-3">
            <CardTitle className="text-sm">{t("Trascrizione")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 max-h-[500px] overflow-y-auto">
            {transcript.length === 0 ? (
              <p className="text-sm text-muted-foreground text-center py-8">
                {t("Nessuna trascrizione disponibile")}
              </p>
            ) : (
              transcript.map((msg, i) => {
                const isAgent = msg.role === "agent";
                return (
                  <button
                    key={i}
                    onClick={() => msg.time != null && seekTo(msg.time)}
                    className={`flex gap-2.5 w-full text-left rounded-lg p-2.5 transition-colors hover:bg-accent/50 ${
                      msg.time != null && currentTime >= msg.time && (transcript[i + 1]?.time == null || currentTime < (transcript[i + 1]?.time ?? Infinity))
                        ? "bg-primary/5 border border-primary/20"
                        : ""
                    }`}
                  >
                    <div
                      className={`w-7 h-7 rounded-full flex items-center justify-center flex-shrink-0 ${
                        isAgent ? "bg-primary/10 text-primary" : "bg-muted text-muted-foreground"
                      }`}
                    >
                      {isAgent ? <Bot className="h-3.5 w-3.5" /> : <User className="h-3.5 w-3.5" />}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-medium text-foreground">
                          {isAgent ? t("Agente") : t("Utente")}
                        </span>
                        {msg.time != null && (
                          <span className="text-[10px] text-muted-foreground">
                            {Math.floor(msg.time / 60)}:{Math.floor(msg.time % 60).toString().padStart(2, "0")}
                          </span>
                        )}
                      </div>
                      <p className="text-sm text-muted-foreground mt-0.5">{msg.message}</p>
                    </div>
                  </button>
                );
              })
            )}
          </CardContent>
        </Card>

        {/* Info panel */}
        <div className="space-y-4">
          {conv.riassunto && (
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm">{t("Riassunto")}</CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-sm text-muted-foreground leading-relaxed">{conv.riassunto}</p>
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">{t("Dettagli")}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-sm">
              {conv.numero_chiamante && (
                <div className="flex justify-between">
                  <span className="text-muted-foreground">{t("Chiamante")}</span>
                  <span className="font-mono text-foreground">{conv.numero_chiamante}</span>
                </div>
              )}
              {conv.numero_chiamato && (
                <div className="flex justify-between">
                  <span className="text-muted-foreground">{t("Chiamato")}</span>
                  <span className="font-mono text-foreground">{conv.numero_chiamato}</span>
                </div>
              )}
              {conv.costo_crediti != null && (
                <div className="flex justify-between">
                  <span className="text-muted-foreground">{t("Costo")}</span>
                  <span className="text-foreground">€{conv.costo_crediti.toFixed(4)}</span>
                </div>
              )}
              {conv.sentiment && (
                <div className="flex justify-between">
                  <span className="text-muted-foreground">{t("Sentiment")}</span>
                  <Badge variant="outline" className="text-xs">{conv.sentiment}</Badge>
                </div>
              )}
              <div className="flex justify-between">
                <span className="text-muted-foreground">{t("Canale")}</span>
                <span className="text-foreground capitalize">{conv.canale}</span>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
