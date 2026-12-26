/** Un messaggio: chi, quando, a cosa risponde, l'allegato e le azioni. */
import { memo } from "react";
import { format } from "date-fns";
import { AlertCircle, Clock, Copy, CornerUpLeft, Pin, PinOff, Smile, Trash2 } from "lucide-react";
import { AIRunFooter } from "@/components/ai/AIRunFooter";
import { AiMessageMetaBottom, AiMessageMetaTop } from "@/components/silvio/AiMessageMeta";
import { SilvioAnswer } from "@/components/silvio/SilvioAnswer";
import { SilvioAvatar } from "@/components/silvio/SilvioAvatar";
import { SilvioRatingButtons } from "@/components/silvio/SilvioRatingButtons";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { pezziDiTesto } from "@/lib/chat/flussoMessaggi";
import type { MessaggioInUscita } from "@/lib/chat/postaInUscita";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { cn } from "@/lib/utils";
import { AllegatoMessaggio } from "./AllegatoMessaggio";
import { AvatarPersona } from "./AvatarChat";
import { SILVIO_ADMIN_SENDER_ID, eSilvio, profileName, soloAllegato, testoInRiga, type Message, type Profile } from "./tipi";

const REAZIONI = ["👍", "❤️", "😂", "🙏", "👏", "🔥", "✅", "😮"];

function Testo({ testo, nomi }: { testo: string; nomi: string[] }) {
  return <>{pezziDiTesto(testo, nomi).map((p, i) => (
    p.tipo === "menzione" ? <span key={i} className="font-semibold text-blue-700 dark:text-blue-300">{p.testo}</span>
      : p.tipo === "link" ? <a key={i} href={p.testo} target="_blank" rel="noopener noreferrer" className="break-all text-blue-700 underline underline-offset-2 dark:text-blue-300">{p.testo}</a>
      : <span key={i}>{p.testo}</span>
  ))}</>;
}

/** Il testo citato: un tocco porta al messaggio di partenza. */
export function Citazione({ messaggio, chi, onVai }: { messaggio: Pick<Message, "content" | "attachment_name">; chi: string; onVai?: () => void }) {
  const t = useT();
  const dentro = <>
    <span className="block truncate text-xs font-semibold">{chi}</span>
    <span className="block truncate text-xs text-muted-foreground">{testoInRiga(messaggio.content) || messaggio.attachment_name}</span>
  </>;
  const classe = "block w-full min-w-0 rounded-md bg-foreground/5 px-2 py-1 text-left";
  return onVai ? <button type="button" onClick={onVai} aria-label={t("Vai al messaggio citato")} className={cn("tap-compact mb-1 hover:bg-foreground/10", classe)}>{dentro}</button> : <span className={classe}>{dentro}</span>;
}

export interface AzioniMessaggio {
  onRispondi: (m: Message) => void;
  onCopia: (m: Message) => void;
  onFissa: (m: Message) => void;
  onReazione: (m: Message, emoji: string) => void;
  onElimina: (m: Message) => void;
  onVai: (m: Message) => void;
  onAskFollowup?: (testo: string) => void;
}

export const Messaggio = memo(function Messaggio({ msg, mio, mittente, primoDelGruppo, aDue, citato, nomeCitato, nomi, io, puoSegnare, evidenziato, mostraCosti, azioni }: {
  msg: Message;
  mio: boolean;
  mittente?: Profile;
  primoDelGruppo: boolean;
  /** Conversazione a due: chi scrive si capisce dal lato, nome e foto non servono. */
  aDue: boolean;
  citato: Message | null;
  nomeCitato: string;
  nomi: string[];
  io?: string;
  /** Fissare e reagire: il database lo permette sui propri messaggi, e su tutti solo nella chat della piattaforma. */
  puoSegnare: boolean;
  evidenziato: boolean;
  mostraCosti: boolean;
  azioni: AzioniMessaggio;
}) {
  const t = useT();
  const silvio = eSilvio(msg.sender_id);
  const nome = silvio ? "Silvio" : t(profileName(mittente));
  const ora = format(new Date(msg.created_at), "HH:mm");
  const conNome = !mio && (!aDue || silvio);
  const reazioni = Object.entries(msg.reactions ?? {}).filter(([, chi]) => chi.length > 0);
  const meta = { ai_confidence: msg.ai_confidence, ai_requires_human_review: msg.ai_requires_human_review, followup_suggestions: msg.followup_suggestions, council_data: msg.council_data };
  const bottone = "tap-compact inline-flex h-9 w-9 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:h-7 md:w-7";

  return (
    // tabIndex: sul telefono un tocco sul messaggio gli dà il fuoco e le azioni compaiono.
    <div id={`msg-${msg.id}`} tabIndex={0} aria-label={`${mio ? t("Tu") : nome}, ${ora}`}
      className={cn("group flex scroll-mt-16 gap-2 rounded-lg outline-none", mio ? "justify-end" : "justify-start", primoDelGruppo ? "mt-3" : "mt-0.5", evidenziato && "bg-orange-100/70 ring-4 ring-orange-100/70 dark:bg-orange-500/20 dark:ring-orange-500/20")}>
      {conNome && (
        <div className="w-8 shrink-0">
          {primoDelGruppo && (silvio ? <SilvioAvatar size={32} bg="white" /> : <AvatarPersona profilo={mittente} id={msg.sender_id} />)}
        </div>
      )}
      <div className={cn("relative flex min-w-0 max-w-[85%] flex-col md:max-w-[75%]", mio ? "items-end" : "items-start")}>
        {conNome && primoDelGruppo && <p className="mb-0.5 max-w-full truncate px-0.5 text-[13px] font-semibold">{nome}</p>}
        <div className={cn("relative max-w-full rounded-xl border px-2.5 py-1.5 text-foreground",
          mio ? "border-blue-100 bg-blue-50 dark:border-blue-400/30 dark:bg-blue-400/15" : "border-border bg-card")}>
          {msg.is_pinned && <p className="mb-0.5 flex items-center gap-1 text-[11px] font-medium text-orange-700"><Pin className="h-3 w-3 fill-current" />{t("Fissato")}</p>}
          {citato && <Citazione messaggio={citato} chi={nomeCitato} onVai={() => azioni.onVai(citato)} />}
          {msg.attachment_url && <div className={cn(!soloAllegato(msg) && "mb-1.5")}><AllegatoMessaggio msg={msg} /></div>}
          {silvio && <AiMessageMetaTop meta={meta} />}
          {msg.content && !soloAllegato(msg) && (silvio ? (
            <div className="break-words text-sm"><SilvioAnswer content={msg.content} streaming={msg.streaming === true} sources={msg.rag_sources ?? undefined} /></div>
          ) : (
            <p className="whitespace-pre-wrap break-words text-[15px] leading-snug md:text-sm md:leading-relaxed">
              <Testo testo={msg.content} nomi={nomi} />
              {/* Tiene il posto dell'ora in fondo all'ultima riga. */}
              <span aria-hidden="true" className={cn("inline-block", msg.is_edited ? "w-24" : "w-11")} />
            </p>
          ))}
          {silvio && <AiMessageMetaBottom meta={meta} onAskFollowup={azioni.onAskFollowup} />}
          {mostraCosti && silvio && msg.last_model_id && (
            <AIRunFooter meta={{ model_id: msg.last_model_id, latency_ms: msg.last_latency_ms, cost_usd: msg.last_cost_usd, input_tokens: msg.last_input_tokens, output_tokens: msg.last_output_tokens, requested_model_id: msg.requested_model_id }} />
          )}
          {msg.sender_id === SILVIO_ADMIN_SENDER_ID && <SilvioRatingButtons messageId={msg.id} />}
          <span className={cn("text-[11px] tabular-nums text-muted-foreground", silvio || soloAllegato(msg) ? "mt-0.5 block text-right" : "absolute bottom-1 right-2.5")}>
            {msg.is_edited && <span className="mr-1">{t("modificato")}</span>}{ora}
          </span>
        </div>

        {reazioni.length > 0 && (
          <div className="mt-1 flex flex-wrap gap-1">
            {reazioni.map(([emoji, chi]) => (
              <button key={emoji} type="button" disabled={!puoSegnare} onClick={() => azioni.onReazione(msg, emoji)} aria-label={t("Reazione {emoji}, {n} utenti", { emoji, n: chi.length })}
                className={cn("tap-compact inline-flex h-6 items-center gap-1 rounded-full border px-2 text-xs", chi.includes(io ?? "") ? "border-orange-200 bg-orange-50 text-orange-700" : "bg-card")}>
                <span>{emoji}</span><span className="font-medium tabular-nums">{chi.length}</span>
              </button>
            ))}
          </div>
        )}

        {/* Col mouse stanno di fianco al messaggio e non lo coprono; sul telefono sopra, dopo un tocco. */}
        <div className={cn("pointer-events-none absolute -top-8 z-10 flex items-center rounded-lg border bg-card p-0.5 opacity-0 group-focus-within:pointer-events-auto group-focus-within:opacity-100 md:top-0 md:group-hover:pointer-events-auto md:group-hover:opacity-100",
          mio ? "right-0 md:right-full md:mr-1.5" : "left-0 md:left-full md:ml-1.5")}>
          <button type="button" onClick={() => azioni.onRispondi(msg)} className={bottone} title={t("Rispondi")} aria-label={t("Rispondi al messaggio")}><CornerUpLeft className="h-4 w-4" /></button>
          {!soloAllegato(msg) && <button type="button" onClick={() => azioni.onCopia(msg)} className={bottone} title={t("Copia testo")} aria-label={t("Copia testo")}><Copy className="h-4 w-4" /></button>}
          {puoSegnare && (
            <Popover>
              <PopoverTrigger asChild><button type="button" className={bottone} title={t("Reagisci")} aria-label={t("Reagisci al messaggio")}><Smile className="h-4 w-4" /></button></PopoverTrigger>
              <PopoverContent side="top" className="flex w-auto gap-0.5 p-1">
                {REAZIONI.map((e) => <button key={e} type="button" onClick={() => azioni.onReazione(msg, e)} aria-label={t("Reagisci con {emoji}", { emoji: e })} className="tap-compact h-9 w-9 rounded-md text-lg hover:bg-muted">{e}</button>)}
              </PopoverContent>
            </Popover>
          )}
          {puoSegnare && <button type="button" onClick={() => azioni.onFissa(msg)} className={bottone} title={msg.is_pinned ? t("Non fissare più") : t("Fissa")} aria-label={msg.is_pinned ? t("Non fissare più") : t("Fissa messaggio")}>{msg.is_pinned ? <PinOff className="h-4 w-4" /> : <Pin className="h-4 w-4" />}</button>}
          {mio && <button type="button" onClick={() => azioni.onElimina(msg)} className={cn(bottone, "hover:text-red-700 dark:hover:text-red-300")} title={t("Elimina messaggio")} aria-label={t("Elimina messaggio")}><Trash2 className="h-4 w-4" /></button>}
        </div>
      </div>
    </div>
  );
});

/** Un messaggio appena scritto: in viaggio, oppure non partito. */
export function MessaggioInViaggio({ m, primoDelGruppo, onRiprova, onElimina }: { m: MessaggioInUscita; primoDelGruppo: boolean; onRiprova: () => void; onElimina: () => void }) {
  const t = useT();
  const fallito = m.stato === "fallito";
  // Il file di un messaggio ripreso dopo un ricaricamento non c'è più: si può solo togliere.
  const riprovabile = !m.nomeFile || !!m.file || !!m.allegato;
  return (
    <div className={cn("flex justify-end", primoDelGruppo ? "mt-3" : "mt-0.5")}>
      <div className="flex min-w-0 max-w-[85%] flex-col items-end md:max-w-[75%]">
        <div className={cn("relative max-w-full rounded-xl border px-2.5 py-1.5", fallito ? "border-red-200 bg-red-50 dark:border-red-500/40 dark:bg-red-500/15" : "border-blue-100 bg-blue-50 dark:border-blue-400/30 dark:bg-blue-400/15")}>
          {m.nomeFile && <p className="truncate pr-8 text-[13px] font-medium">📎 {m.nomeFile}</p>}
          {m.testo && m.testo !== `📎 ${m.nomeFile}` && <p className="whitespace-pre-wrap break-words text-[15px] leading-snug md:text-sm md:leading-relaxed">{m.testo}<span aria-hidden="true" className="inline-block w-11" /></p>}
          {/* Allo stesso posto dell'ora: quando il messaggio parte non si sposta niente. */}
          {!fallito && <span role="status" aria-label={m.stato === "invio" ? t("Invio…") : t("Inviato")} className="absolute bottom-1.5 right-2.5 text-muted-foreground">{m.stato === "invio" ? <Clock className="h-3 w-3" /> : <span className="text-[11px] tabular-nums">{format(new Date(m.creato), "HH:mm")}</span>}</span>}
        </div>
        {fallito && (
          <div role="alert" className="mt-0.5 flex flex-wrap items-center justify-end gap-x-3 text-xs">
            <span className="inline-flex items-center gap-1 font-medium text-red-700 dark:text-red-300"><AlertCircle className="h-3.5 w-3.5" />{t("Non inviato")}</span>
            {riprovabile && <button type="button" onClick={onRiprova} className="tap-compact min-h-9 font-semibold underline underline-offset-2 md:min-h-6">{t("Riprova")}</button>}
            <button type="button" onClick={onElimina} className="tap-compact min-h-9 text-muted-foreground underline underline-offset-2 md:min-h-6">{t("Elimina")}</button>
          </div>
        )}
      </div>
    </div>
  );
}
