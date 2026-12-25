/** La colonna delle conversazioni: ricerca, scelta rapida e righe con i non letti in evidenza. */
import { memo, useMemo, useState } from "react";
import { format, isToday, isYesterday } from "date-fns";
import { AlertCircle, Loader2, MessageSquarePlus, Pin, RefreshCw, Search, X } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { cn } from "@/lib/utils";
import { AvatarConversazione, AvatarPersona } from "./AvatarChat";
import { eSilvio, profileName, soloAllegato, testoInRiga, type Channel, type GenereConversazione, type Message, type Profile } from "./tipi";

export interface RigaConversazione {
  canale: Channel;
  genere: GenereConversazione;
  titolo: string;
  /** Altre parole con cui si può cercare: codice, cliente, descrizione. */
  cercaAnche: string;
  persona?: Profile;
  nonLetti: number;
  fissata: boolean;
  ultimo?: Message;
  bozza: string;
  /** Un messaggio di questa conversazione non è partito. */
  daRiprovare: boolean;
}

type Filtro = "tutte" | "nonlette" | "persona" | "gruppo" | "commessa";

function oraElenco(iso: string, t: ReturnType<typeof useT>) {
  const d = new Date(iso);
  return isToday(d) ? format(d, "HH:mm") : isYesterday(d) ? t("Ieri") : format(d, "dd/MM/yy");
}

const Riga = memo(function Riga({ riga, attiva, mittente, io, onApri, onFissa }: {
  riga: RigaConversazione; attiva: boolean; mittente?: string; io?: string; onApri: (id: string) => void; onFissa: (id: string) => void;
}) {
  const t = useT();
  const { ultimo, nonLetti } = riga;
  const testo = !ultimo ? "" : soloAllegato(ultimo) ? `📎 ${ultimo.attachment_name}` : testoInRiga(ultimo.content);
  const chi = !ultimo ? "" : ultimo.sender_id === io ? t("Tu: ") : eSilvio(ultimo.sender_id) ? "Silvio: " : riga.genere === "persona" ? "" : mittente ? `${mittente}: ` : "";
  return (
    <div className={cn("group/riga relative flex items-center border-b border-border/60", attiva ? "bg-orange-50 dark:bg-orange-500/15" : "hover:bg-muted/60")}>
      <button type="button" onClick={() => onApri(riga.canale.id)} aria-current={attiva ? "true" : undefined}
        aria-label={nonLetti > 0 ? t("{nome}, {n} da leggere", { nome: riga.titolo, n: nonLetti }) : t("Apri chat {nome}", { nome: riga.titolo })}
        className="flex min-w-0 flex-1 items-center gap-2.5 px-3 py-2.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
        <AvatarConversazione genere={riga.genere} profilo={riga.persona} id={riga.canale.id} />
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline gap-2">
            <span className={cn("min-w-0 flex-1 truncate text-sm", nonLetti > 0 ? "font-bold text-foreground" : "font-medium text-foreground")}>{riga.titolo}</span>
            {riga.fissata && <Pin className="h-3 w-3 shrink-0 self-center fill-current text-muted-foreground" aria-label={t("Fissata in alto")} />}
            {ultimo && <span className={cn("shrink-0 text-xs tabular-nums", nonLetti > 0 ? "font-semibold text-orange-700" : "text-muted-foreground")}>{oraElenco(ultimo.created_at, t)}</span>}
          </span>
          <span className="mt-0.5 flex min-h-5 items-center gap-2">
            <span className={cn("min-w-0 flex-1 truncate text-[13px]", nonLetti > 0 ? "font-medium text-foreground" : "text-muted-foreground")}>
              {riga.daRiprovare ? <span className="font-medium text-red-700 dark:text-red-300">{t("Messaggio non inviato")}</span>
                : riga.bozza ? <><span className="font-medium text-orange-700">{t("Bozza:")}</span> {riga.bozza}</>
                : ultimo ? <>{chi}{testo}</>
                // Con dei non letti non si scrive «Nessun messaggio»: l'anteprima può mancare, i messaggi no.
                : nonLetti > 0 ? t("Nuovi messaggi") : t("Nessun messaggio")}
            </span>
            {nonLetti > 0 && <span aria-hidden="true" className="flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-orange-600 px-1.5 text-[11px] font-bold tabular-nums text-white">{nonLetti > 99 ? "99+" : nonLetti}</span>}
          </span>
        </span>
      </button>
      {/* Col mouse si fissa da qui; sul telefono dalle informazioni della conversazione. */}
      <button type="button" onClick={() => onFissa(riga.canale.id)} aria-label={riga.fissata ? t("Togli dall'alto") : t("Fissa in alto")} title={riga.fissata ? t("Togli dall'alto") : t("Fissa in alto")}
        className="tap-compact absolute bottom-1.5 right-2 hidden rounded-md border bg-card p-1 text-muted-foreground hover:text-foreground focus-visible:block [@media(hover:hover)]:group-hover/riga:block">
        <Pin className={cn("h-3.5 w-3.5", riga.fissata && "fill-current")} />
      </button>
    </div>
  );
});

export function ElencoConversazioni({ righe, profili, colleghi, io, attiva, caricamento, lento, errore, soloConsultazione, onApri, onApriPersona, onFissa, onNuova, onRiprova }: {
  righe: RigaConversazione[];
  profili: Map<string, Profile>;
  /** Le persone dell'azienda a cui si può scrivere. */
  colleghi: Profile[];
  io?: string;
  attiva: string | null;
  caricamento: boolean;
  lento: boolean;
  errore: boolean;
  soloConsultazione: boolean;
  onApri: (id: string) => void;
  onApriPersona: (id: string) => void;
  onFissa: (id: string) => void;
  onNuova: () => void;
  onRiprova: () => void;
}) {
  const t = useT();
  const [cerca, setCerca] = useState("");
  const [filtro, setFiltro] = useState<Filtro>("tutte");
  const testo = cerca.trim().toLowerCase();

  const daLeggere = righe.filter((r) => r.nonLetti > 0).length;
  const filtri: { key: Filtro; nome: string }[] = [
    { key: "tutte", nome: t("Tutte") },
    { key: "nonlette", nome: daLeggere ? `${t("Non lette")} ${daLeggere}` : t("Non lette") },
    { key: "persona", nome: t("Persone") },
    { key: "gruppo", nome: t("Gruppi") },
    { key: "commessa", nome: t("Commesse") },
  ];

  const mostrate = useMemo(() => righe.filter((r) => {
    // Chi cerca un nome lo vuole trovare comunque, qualunque scelta sia accesa.
    if (testo) return `${r.titolo} ${r.cercaAnche}`.toLowerCase().includes(testo);
    // Leggendo l'ultima «non letta» la riga aperta non sparisce sotto le dita.
    if (filtro === "nonlette") return r.nonLetti > 0 || r.canale.id === attiva;
    return filtro === "tutte" || r.genere === filtro;
  }), [righe, testo, filtro, attiva]);

  // Chi non ha ancora una conversazione con te compare lo stesso: un tocco e gli scrivi.
  const persone = useMemo(() => {
    if (!testo) return [];
    const gia = new Set(righe.flatMap((r) => (r.persona ? [r.persona.id] : [])));
    return colleghi.filter((p) => p.id !== io && !gia.has(p.id) && `${profileName(p)} ${p.email ?? ""}`.toLowerCase().includes(testo)).slice(0, 8);
  }, [testo, righe, colleghi, io]);

  return (
    <>
      <div className="flex h-14 shrink-0 items-center justify-between gap-2 px-3">
        <h2 className="text-base font-semibold">{t("Chat")}</h2>
        <Button variant="outline" size="sm" className="h-9 gap-1.5" onClick={onNuova} aria-label={t("Nuova conversazione")}>
          <MessageSquarePlus className="h-4 w-4" /> {t("Nuova")}
        </Button>
      </div>
      <div className="relative shrink-0 px-3">
        <Search className="pointer-events-none absolute left-5 top-1/2 ml-1 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input value={cerca} onChange={(e) => setCerca(e.target.value)} onKeyDown={(e) => { if (e.key === "Escape") setCerca(""); }}
          placeholder={t("Cerca chat o persona")} aria-label={t("Cerca chat o persona")} inputMode="search" enterKeyHint="search" className="h-10 pl-9 pr-9 md:h-9" />
        {cerca && <button type="button" onClick={() => setCerca("")} aria-label={t("Cancella ricerca")} className="tap-compact absolute right-4 top-1/2 -translate-y-1/2 rounded p-1.5 text-muted-foreground hover:text-foreground"><X className="h-4 w-4" /></button>}
      </div>
      <div className="flex shrink-0 gap-0.5 overflow-x-auto border-b px-2 py-2 scrollbar-hide" role="group" aria-label={t("Mostra")}>
        {filtri.map((f) => (
          <button key={f.key} type="button" aria-pressed={!testo && filtro === f.key} onClick={() => { setCerca(""); setFiltro(f.key); }}
            className={cn("tap-compact inline-flex h-9 shrink-0 items-center rounded-lg border px-2 text-xs font-medium md:h-7 md:px-1.5",
              !testo && filtro === f.key ? "border-orange-200 bg-orange-50 text-orange-700" : "border-transparent text-muted-foreground hover:bg-muted")}>
            {f.nome}
          </button>
        ))}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        {caricamento ? (
          <div className="p-3">
            {lento && (
              <div role="status" className="mb-3 text-[13px] text-muted-foreground">
                <p className="flex items-center gap-2"><Loader2 className="h-3.5 w-3.5 animate-spin" />{t("Il caricamento della chat sta impiegando più del previsto")}</p>
                <Button type="button" size="sm" variant="outline" className="mt-2 h-8" onClick={onRiprova}><RefreshCw className="mr-2 h-3.5 w-3.5" />{t("Riprova caricamento")}</Button>
              </div>
            )}
            {Array.from({ length: 6 }, (_, i) => (
              <div key={i} className="flex animate-pulse items-center gap-3 py-2.5">
                <div className="h-10 w-10 rounded-full bg-muted" />
                <div className="flex-1 space-y-2"><div className="h-3 w-2/3 rounded bg-muted" /><div className="h-3 w-5/6 rounded bg-muted" /></div>
              </div>
            ))}
          </div>
        ) : errore ? (
          <div className="p-3">
            <Alert variant="destructive">
              <AlertCircle className="h-4 w-4" />
              <AlertTitle>{t("Chat non caricata")}</AlertTitle>
              <AlertDescription>{t("Non riesco a recuperare conversazioni e partecipanti. Riprova tra poco.")}</AlertDescription>
            </Alert>
            <Button size="sm" variant="outline" className="mt-3 w-full" onClick={onRiprova}><RefreshCw className="mr-2 h-4 w-4" />{t("Riprova")}</Button>
          </div>
        ) : (
          <>
            {mostrate.map((r) => (
              <Riga key={r.canale.id} riga={r} attiva={r.canale.id === attiva} io={io} onApri={onApri} onFissa={onFissa}
                mittente={r.ultimo ? profili.get(r.ultimo.sender_id)?.first_name : undefined} />
            ))}
            {persone.length > 0 && (
              <section aria-label={t("Scrivi a")}>
                <h3 className="px-3 pb-1 pt-3 text-xs font-medium text-muted-foreground">{t("Scrivi a")}</h3>
                {persone.map((p) => (
                  <button key={p.id} type="button" onClick={() => { setCerca(""); onApriPersona(p.id); }} aria-label={t("Apri chat con {nome}", { nome: profileName(p) })}
                    className="flex w-full items-center gap-2.5 px-3 py-2 text-left hover:bg-muted/60">
                    <AvatarPersona profilo={p} misura="lg" />
                    <span className="min-w-0 flex-1 truncate text-sm font-medium">{profileName(p)}</span>
                  </button>
                ))}
              </section>
            )}
            {mostrate.length === 0 && persone.length === 0 && (
              <div className="px-5 py-12 text-center">
                <p className="text-sm font-medium">{testo ? t("Nessun risultato") : filtro === "nonlette" ? t("Hai letto tutto") : t("Nessuna chat")}</p>
                <p className="mt-1 text-[13px] text-muted-foreground">
                  {testo ? t("Prova con il nome di una persona, di un gruppo o di una commessa.")
                    : filtro === "nonlette" ? t("I messaggi nuovi compaiono qui.")
                    : filtro === "commessa" ? t("La chat di una commessa nasce dalla sua scheda.")
                    : soloConsultazione ? t("Vedi le chat del tuo account. Le conversazioni private dei colleghi restano visibili ai partecipanti.")
                    : t("Inizia una conversazione con una persona dell'azienda")}
                </p>
                {!testo && filtro !== "nonlette" && filtro !== "commessa" && <Button size="sm" variant="outline" className="mt-4" onClick={onNuova}>{t("Nuova conversazione")}</Button>}
              </div>
            )}
          </>
        )}
      </div>
    </>
  );
}
