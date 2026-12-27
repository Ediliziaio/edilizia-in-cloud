import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Bot, Check, Copy, ExternalLink, KeyRound, Loader2, RefreshCw, ShieldCheck, Sparkles, Unlink } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import { useApiKeys, useCreateApiKey, useRevokeApiKey } from "@/hooks/useApiKeys";
import { useOAuthGrants, useRevokeOAuthGrant, type OAuthGrant } from "@/hooks/useOAuthGrants";
import { Button } from "@/components/ui/button";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";
import {
  LIVELLI,
  MCP_ENDPOINT,
  statoCollegamentoAi,
  assistenteDelClient,
  chiaveAssistenteAttiva,
  comandoClaudeCode,
  configClaudeDesktop,
  scopePerLivello,
  type AssistenteAi,
  type LivelloConnettore,
} from "@/lib/aiConnector";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";
import { AssistenteAiPersonale, InterruttoreDipendenti, usePermessoAssistente } from "./AssistenteAiDipendenti";

/** Nome e indirizzo di ogni assistente: i nomi propri non si traducono. */
const ASSISTENTI: Record<AssistenteAi, { nome: string; sito: string; aggiungi: string }> = {
  claude: { nome: "Claude", sito: "https://claude.ai/", aggiungi: "https://claude.ai/" },
  chatgpt: { nome: "ChatGPT", sito: "https://chatgpt.com/", aggiungi: "https://chatgpt.com/plugins" },
  gemini: { nome: "Gemini", sito: "https://gemini.google.com/", aggiungi: "https://gemini.google.com/" },
};

export function BloccoCopia({ testo, etichetta }: { testo: string; etichetta?: string }) {
  const t = useT();
  const [fatto, setFatto] = useState(false);
  const copia = async () => {
    try {
      await navigator.clipboard.writeText(testo);
      setFatto(true);
      setTimeout(() => setFatto(false), 1500);
    } catch {
      toast.error(t("Copia non riuscita: selezionala a mano."));
    }
  };
  return (
    <div className="relative min-w-0">
      {etichetta && <p className="mb-1 text-xs font-medium text-muted-foreground">{etichetta}</p>}
      <pre className="max-h-56 overflow-auto rounded-lg border bg-muted/50 p-3 pr-11 text-xs leading-relaxed whitespace-pre-wrap break-all">
        {testo}
      </pre>
      <Button
        type="button"
        size="icon"
        variant="ghost"
        className="tap-compact absolute right-1.5 bottom-1.5 h-8 w-8"
        onClick={copia}
        aria-label={t("Copia")}
      >
        {fatto ? <Check className="h-4 w-4 text-emerald-600" /> : <Copy className="h-4 w-4" />}
      </Button>
    </div>
  );
}

/** Azienda corrente e se l'utente può collegare e revocare (gli amministratori). */
function useGestioneAzienda() {
  const { effectiveCompany, profile, role } = useAuth();
  const companyId = effectiveCompany?.id ?? profile?.company_id ?? undefined;
  const puoGestire = role === "company_admin" || role === "super_admin";
  return { companyId, puoGestire };
}

/** I collegamenti OAuth di QUESTO assistente, ognuno revocabile. */
function CollegamentiAttivi({ assistente }: { assistente: AssistenteAi }) {
  const t = useT();
  const { companyId, puoGestire } = useGestioneAzienda();
  const { data: tutti = [], isError: erroreAccessi } = useOAuthGrants(companyId);
  const revoca = useRevokeOAuthGrant(companyId);
  // Le chiavi di Claude Code e Desktop contano nello stato della card: si devono
  // poter revocare da qui, non solo da Impostazioni → API (prima la card restava
  // «da sistemare» per una chiave mai usata e il popup non offriva come toglierla).
  const { data: chiavi = [], isError: erroreChiavi } = useApiKeys(assistente === "claude" ? companyId : undefined);
  const revocaChiave = useRevokeApiKey(companyId);
  const chiaviAttive = useMemo(
    () => (assistente === "claude" ? chiavi.filter((k) => chiaveAssistenteAttiva(k)) : []),
    [chiavi, assistente],
  );
  const collegati = useMemo(
    () => tutti.filter((g) => assistenteDelClient(g.client_name) === assistente
      || (assistente === "claude" && assistenteDelClient(g.client_name) === null)),
    [tutti, assistente],
  );
  if (erroreAccessi || (assistente === "claude" && erroreChiavi)) return <p role="alert">{t("Stato non disponibile")}</p>;
  if (collegati.length === 0 && chiaviAttive.length === 0) return null;

  const nomeDiRiserva = assistente === "claude" ? t("Assistente AI") : ASSISTENTI[assistente].nome;
  const revocaCollegamento = async (g: OAuthGrant) => {
    if (!puoGestire || !window.confirm(t("Revocare l’accesso di {nome} per {persona}?", { nome: g.client_name ?? nomeDiRiserva, persona: g.intestatario ?? g.user_id }))) return;
    try {
      const outcome = await revoca.mutateAsync(g.id);
      toast.success(t("Collegamento revocato: {nome}", { nome: String(g.client_name ?? nomeDiRiserva) }));
      if (outcome.needsProviderRevocation) toast.info(t("MCP è bloccato. Per ricollegare, il titolare deve revocare anche il consenso dell'app nel proprio account e avviare una nuova connessione."));
    } catch (e) {
      toast.error(t("Revoca non riuscita"), {
        description: e instanceof Error ? e.message : t("Riprova tra qualche secondo."),
      });
    }
  };
  const revocaLaChiave = async (id: string, nome: string) => {
    if (!puoGestire || !window.confirm(t("Revocare la chiave {nome}? Le configurazioni che la usano smetteranno di funzionare.", { nome }))) return;
    try {
      await revocaChiave.mutateAsync(id);
      toast.success(t("Chiave revocata: {nome}", { nome }));
    } catch (e) {
      toast.error(t("Revoca non riuscita"), {
        description: e instanceof Error ? e.message : t("Riprova tra qualche secondo."),
      });
    }
  };

  return (
    <div data-guide-id={`integrazioni-${assistente}-attivi`} className="rounded-xl border p-2">
      <p className="px-1 pb-1 text-xs font-medium text-muted-foreground">{t("Collegamenti attivi")} {assistente === "claude" ? t("(Claude e altri client MCP)") : `(${ASSISTENTI[assistente].nome})`} · {collegati.length + chiaviAttive.length}</p>
      <ul className="space-y-1">
        {collegati.map((g) => (
          <li key={g.id} className="flex items-center gap-2 rounded-lg bg-muted/40 px-2 py-1.5">
            <Sparkles className="h-4 w-4 shrink-0 text-primary" />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium">{g.client_name ?? nomeDiRiserva} · {g.intestatario}</span>
              <span className="block text-[11px] text-muted-foreground">
                {g.livello === "operativo" ? t("Operativo") : g.livello === "proponi" ? t("Proponi") : t("Consulente")}
                {g.invii ? t(" · invii abilitati") : t(" · invii disattivati")}
                {g.last_used_at ? ` ${t("· usato il {valore}", { valore: new Date(g.last_used_at).toLocaleDateString(intlCampo()) })}` : ` ${t("· mai usato")}`}
              </span>
            </span>
            {puoGestire && (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="tap-compact h-8 shrink-0 gap-1 text-destructive hover:text-destructive"
                data-guide-id={collegati.length === 1 ? `integrazioni-${assistente}-revoca` : undefined}
                onClick={() => revocaCollegamento(g)}
                disabled={revoca.isPending}
              >
                <Unlink className="h-3.5 w-3.5" /> {t("Revoca")}
              </Button>
            )}
          </li>
        ))}
        {chiaviAttive.map((k) => (
          <li key={k.id} className="flex items-center gap-2 rounded-lg bg-muted/40 px-2 py-1.5">
            <KeyRound className="h-4 w-4 shrink-0 text-primary" />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium">{k.name} · {t("chiave per Claude Code e Desktop")}</span>
              <span className="block text-[11px] text-muted-foreground">
                {k.last_used_at
                  ? t("usata il {valore}", { valore: new Date(k.last_used_at).toLocaleDateString(intlCampo()) })
                  : t("mai usata: se non ti serve, revocala")}
              </span>
            </span>
            {puoGestire && (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="tap-compact h-8 shrink-0 gap-1 text-destructive hover:text-destructive"
                data-guide-id={chiaviAttive.length === 1 ? "integrazioni-claude-revoca-chiave" : undefined}
                onClick={() => revocaLaChiave(k.id, k.name)}
                disabled={revocaChiave.isPending}
              >
                <Unlink className="h-3.5 w-3.5" /> {t("Revoca")}
              </Button>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}



function CopiaTesto({ valore, label }: { valore: string; label: string }) {
  const t = useT();
  const [esito, setEsito] = useState<"ok" | "errore" | null>(null);
  return (
    <div className="mt-2 flex min-w-0 flex-wrap items-center gap-2 rounded-lg border bg-background p-2">
      <span className="min-w-[10rem] flex-1 select-all [overflow-wrap:anywhere] px-1 text-xs leading-5">{valore}</span>
      <Button type="button" size="sm" variant="outline" className="gap-1.5" onClick={async () => {
        try {
          await navigator.clipboard.writeText(valore);
          setEsito("ok");
        } catch { setEsito("errore"); }
      }}>
        {esito === "ok" ? <Check className="size-4" /> : <Copy className="size-4" />}
        {label}
      </Button>
      <span role="status" className={esito ? "basis-full px-1 text-xs" : "sr-only"}>
        {esito === "ok" ? t("Copiato negli appunti") : esito === "errore" ? t("Seleziona il testo e copialo manualmente.") : null}
      </span>
    </div>
  );
}

/** I tre passi del collegamento web. `consenso` cambia l'ultimo: nel superadmin non si sceglie un'azienda. */
export function PercorsoCollegamentoAi({ assistente, azienda = "", consenso }: { assistente: AssistenteAi; azienda?: string; consenso?: string }) {
  const t = useT();
  const { aggiungi } = ASSISTENTI[assistente];
  const apri = { claude: t("Apri Claude"), chatgpt: t("Apri Plugin di ChatGPT"), gemini: t("Apri Gemini") }[assistente];
  const aggiunta = {
    claude: {
      titolo: t("Aggiungi il connettore in Claude"),
      testo: t("Apri Impostazioni → Connettori → Aggiungi connettore personalizzato. Inserisci Edilizia in Cloud, incolla l’indirizzo e scegli Connetti."),
    },
    chatgpt: {
      titolo: t("Aggiungi il plugin in ChatGPT"),
      testo: t("In Plugin scegli Aggiungi → Aggiungi un server MCP personalizzato. Inserisci Edilizia in Cloud, incolla l’indirizzo e scegli OAuth, poi Crea come plugin e Connetti."),
    },
    gemini: {
      titolo: t("Aggiungi l’app in Gemini"),
      testo: t("Dal computer apri Settings → Connected Apps. In Custom apps incolla l’indirizzo e scegli Next. Dopo funziona anche sul telefono."),
    },
  }[assistente];
  const passi = [
    { titolo: t("Copia l’indirizzo del connettore"), testo: t("Per il sito e l’app basta il tuo account.") },
    aggiunta,
    { titolo: t("Autorizza l’accesso e torna qui"),
      testo: consenso ?? t("Seleziona {azienda}. Consulente permette di leggere, Operativo anche di agire. Gli invii sono facoltativi.", { azienda: azienda.replace(/\.$/, "") }) },
  ];
  return (
    <>
    {assistente === "gemini" && (
      <p role="note" className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-amber-950 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-100">
        {t("Per ora Google permette questo collegamento solo negli Stati Uniti, con un account Google personale e Gemini in inglese.")}
      </p>
    )}
    <ol className="space-y-4">
      {passi.map(({ titolo, testo }, i) => (
        <li key={titolo} className="flex items-start gap-3">
          <span className="grid size-6 shrink-0 place-items-center rounded-full bg-primary/10 text-xs font-semibold text-primary">{i + 1}</span>
          <div className="min-w-0 flex-1">
            <h4 className="font-medium leading-6">{titolo}</h4>
            <p className="text-sm leading-5 text-muted-foreground">{testo}</p>
            {i === 0 && <CopiaTesto valore={MCP_ENDPOINT} label={t("Copia indirizzo")} />}
            {i === 1 && (
              <Button asChild size="sm" className="mt-2 gap-2">
                <a data-guide-id={`integrazioni-${assistente}-aggiungi`} target="_blank" rel="noopener noreferrer" href={aggiungi}>
                  {apri} <ExternalLink className="size-4" />
                </a>
              </Button>
            )}
          </div>
        </li>
      ))}
    </ol>
    </>
  );
}

function Collegamento({ assistente, onClose }: { assistente: AssistenteAi; onClose: () => void }) {
  const t = useT();
  const { companyId, puoGestire } = useGestioneAzienda();
  const { effectiveCompany, user } = useAuth();
  const azienda = effectiveCompany?.name || t("la tua azienda");
  const oauth = useOAuthGrants(companyId);
  const claude = assistente === "claude";
  const keys = useApiKeys(claude && puoGestire ? companyId : undefined);
  const { negato } = usePermessoAssistente();
  const [manuale, setManuale] = useState(false);
  const [verificato, setVerificato] = useState(false);
  const [oggi, setOggi] = useState(() => Date.now());
  const miei = (oauth.data ?? []).filter(g => user?.id && g.user_id === user.id && assistenteDelClient(g.client_name) === assistente);
  const stato = statoCollegamentoAi(assistente, miei, [], oggi);
  const collegato = miei.length > 0;
  const recente = stato.status === "connected";
  const errore = oauth.isError || !companyId || !user?.id;
  const busy = oauth.isFetching || (claude && puoGestire && keys.isFetching);
  const verifica = async () => {
    setVerificato(false);
    await Promise.all([oauth.refetch(), ...(claude && puoGestire ? [keys.refetch()] : [])]);
    setOggi(Date.now());
    setVerificato(true);
  };
  if (manuale && claude && puoGestire && companyId) {
    return <ChiaveClaude onClose={onClose} indietro={() => setManuale(false)} />;
  }
  return (
    <div className="min-w-0 space-y-4 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-muted/50 px-3 py-2.5">
        <div className="min-w-0">
          <p className="text-xs text-muted-foreground">{t("Il tuo collegamento web")}</p>
          <p className="break-words font-semibold">{azienda}</p>
        </div>
        <span role="status" className={cn("rounded-full border bg-background px-2.5 py-1 text-xs font-medium",
          !errore && recente && "border-emerald-500/30 text-emerald-700 dark:text-emerald-400")}>
          {errore ? t("Stato non disponibile") : oauth.isLoading ? t("Verifica in corso") : recente ? t("Collegato") : collegato ? t("Da verificare") : t("Non collegato")}
        </span>
      </div>
      {errore ? <p role="alert">{t("Impossibile verificare il collegamento. Controlla l’azienda selezionata e riprova.")}</p>
        : oauth.isLoading ? <Loader2 className="size-5 animate-spin" />
        : collegato ? (
          <>
            {miei.map(g => (
              <div data-guide-id={miei.length === 1 ? `integrazioni-${assistente}-livello` : undefined} key={g.id} className="space-y-1">
                <p className="font-medium">{g.client_name} · {g.livello === "operativo" ? t("Operativo") : g.livello === "proponi" ? t("Proponi") : t("Consulente")}</p>
                <p className="text-sm text-muted-foreground">
                  <span className={g.invii ? "font-medium text-amber-700 dark:text-amber-400" : ""}>{g.invii ? t("Invii esterni abilitati") : t("Invii esterni disattivati")}</span>
                  {" · "}{g.last_used_at ? t("Ultimo utilizzo {data}", { data: new Date(g.last_used_at).toLocaleString(intlCampo()) }) : t("Mai usato")}
                </p>
              </div>
            ))}
            <section data-guide-id={`integrazioni-${assistente}-prova`} className="rounded-xl border bg-muted/20 p-3">
              <h4 className="font-semibold">{t("Prova in sola lettura")}</h4>
              <p className="mt-1 text-muted-foreground">{t("Incolla il messaggio nella chat con il connettore attivo, poi aggiorna lo stato.")}</p>
              <CopiaTesto valore={t("Edilizia in Cloud, verifica azienda, livello e invii in sola lettura. Non eseguire azioni.")} label={t("Copia messaggio")} />
              <Button asChild size="sm" className="mt-3 gap-2">
                <a target="_blank" rel="noopener noreferrer" href={ASSISTENTI[assistente].sito}>
                  {{ claude: t("Apri Claude"), chatgpt: t("Apri ChatGPT"), gemini: t("Apri Gemini") }[assistente]} <ExternalLink className="size-4" />
                </a>
              </Button>
            </section>
          </>
        ) : negato && !puoGestire ? null : <PercorsoCollegamentoAi assistente={assistente} azienda={azienda} />}
      {!errore && verificato && !busy && (
        <p role="status" className="text-xs text-muted-foreground">{collegato
          ? t("Stato aggiornato dal gestionale. Verifica la risposta anche nella chat.")
          : t("Completa il collegamento nell’altra scheda e riprova.")}</p>
      )}
      <div className="flex flex-wrap justify-between gap-2">
        <Button type="button" variant="outline" className="gap-2" onClick={verifica} disabled={busy || !companyId || !user?.id}>
          <RefreshCw className={cn("size-4", busy && "animate-spin")} />
          {collegato ? t("Aggiorna stato") : t("Verifica collegamento")}
        </Button>
        <Button type="button" variant="ghost" onClick={onClose}>{t("Chiudi")}</Button>
      </div>
      <div className="divide-y border-t text-sm">
        <details className="py-3">
          <summary data-guide-id={collegato ? `integrazioni-${assistente}-permessi` : undefined} className="cursor-pointer font-medium">{collegato ? t("Ricollega o modifica i permessi") : t("Hai bisogno di aiuto?")}</summary>
          <p className="my-2 text-muted-foreground">{t("Se hai già il connettore, scegli Riconnetti. Se manca il menu, contatta l’amministratore.")}</p>
          {collegato && <PercorsoCollegamentoAi assistente={assistente} azienda={azienda} />}
        </details>
        {!puoGestire && companyId && <AssistenteAiPersonale assistente={assistente} />}
        {puoGestire && companyId && (
          <>
            <details className="space-y-2 py-3">
              <summary data-guide-id={`integrazioni-${assistente}-accessi`} className="cursor-pointer font-medium">{t("Accessi aziendali e dipendenti")}</summary>
              <CollegamentiAttivi assistente={assistente} />
              <InterruttoreDipendenti />
            </details>
            {claude && <button type="button" className="flex w-full items-center gap-2 py-3 text-left font-medium" onClick={() => setManuale(true)}>
              <KeyRound className="size-4 shrink-0" /> {t("Configurazione manuale con chiave API")}
            </button>}
          </>
        )}
      </div>
    </div>
  );
}

export function ConnettoreChatGptPopup({ onClose }: { onClose: () => void }) {
  return <Collegamento assistente="chatgpt" onClose={onClose} />;
}
export function ConnettoreGeminiPopup({ onClose }: { onClose: () => void }) {
  return <Collegamento assistente="gemini" onClose={onClose} />;
}
export function ConnettoreClaudePopup({ onClose }: { onClose: () => void }) {
  return <Collegamento assistente="claude" onClose={onClose} />;
}

function ChiaveClaude({ onClose, indietro }: { onClose: () => void; indietro: () => void }) {
  const t = useT();
  const { companyId, puoGestire } = useGestioneAzienda();
  const navigate = useNavigate();
  const { data: chiavi = [], isLoading, isError } = useApiKeys(companyId);
  const creaChiave = useCreateApiKey(companyId);

  const [apertura] = useState(() => Date.now());
  const [livello, setLivello] = useState<LivelloConnettore>("consulente");
  const [invii, setInvii] = useState(false);
  const [chiaveNuova, setChiaveNuova] = useState<string | null>(null);

  const chiaviAttive = useMemo(
    () => chiavi.filter((k) => k.is_active && /claude|assistente ai/i.test(k.name)
      && (!k.expires_at || new Date(k.expires_at) > new Date())),
    [chiavi],
  );

  // Promemoria di rotazione: se la chiave più vecchia è attiva da oltre 90
  // giorni, conviene crearne una nuova e revocare la vecchia. Mesi interi, per
  // un messaggio leggibile.
  const mesiChiavePiuVecchia = useMemo(() => {
    if (chiaviAttive.length === 0) return 0;
    const piuVecchia = Math.min(...chiaviAttive.map((k) => new Date(k.created_at).getTime()));
    return Math.floor((apertura - piuVecchia) / (30 * 24 * 60 * 60 * 1000));
  }, [chiaviAttive, apertura]);
  const consigliaRotazione = mesiChiavePiuVecchia >= 3;

  const vaiAdApi = () => {
    onClose();
    navigate("/azienda/impostazioni/api");
  };

  const creaLaChiave = async () => {
    if (!puoGestire) return;
    // Un nome riconoscibile e unico: il vincolo del database è per nome attivo.
    const base = livello === "operativo" ? "Claude (operativo)" : "Claude (consulente)";
    let nome = base;
    let suffix = 2;
    while (chiaviAttive.some(k => k.name.toLowerCase() === nome.toLowerCase())) nome = `${base} ${suffix++}`;
    try {
      const raw = await creaChiave.mutateAsync({ name: nome, scopes: scopePerLivello(livello, invii), expiryOption: "90d" });
      setChiaveNuova(raw);
    } catch (e) {
      toast.error(t("Chiave non creata"), {
        description: e instanceof Error ? e.message : t("Riprova tra qualche secondo."),
      });
    }
  };

  // ── Chiave appena creata: come incollarla in Claude Code / Claude Desktop ──
  if (chiaveNuova) {
    return (
      <div className="min-w-0 space-y-4">
        <Alert className="border-emerald-200 bg-emerald-50/60 dark:bg-emerald-950/20">
          <ShieldCheck className="h-4 w-4 text-emerald-600" />
          <AlertDescription className="text-xs text-emerald-900 dark:text-emerald-200">
            {t("Chiave creata e limitata alla tua azienda.")} <strong>{t("Copiala ora")}</strong>{t(": dopo la chiusura non sarà più visibile (potrai sempre crearne un'altra).")}
          </AlertDescription>
        </Alert>

        <BloccoCopia testo={chiaveNuova} etichetta={t("La tua chiave")} />

        <Tabs defaultValue="code">
          <TabsList className="grid w-full grid-cols-2">
            <TabsTrigger value="code" className="text-xs sm:text-sm">Claude Code</TabsTrigger>
            <TabsTrigger value="desktop" className="text-xs sm:text-sm">Claude Desktop</TabsTrigger>
          </TabsList>

          <TabsContent value="code" className="mt-3 space-y-2">
            <p className="text-xs text-muted-foreground">{t("Incolla questo comando nel terminale (una volta):")}</p>
            <BloccoCopia testo={comandoClaudeCode(chiaveNuova)} />
          </TabsContent>

          <TabsContent value="desktop" className="mt-3 space-y-2">
            <p className="text-xs text-muted-foreground">
              {t("Claude Desktop → Impostazioni → Sviluppatore → Modifica config. Aggiungi (serve Node.js sul computer):")}
            </p>
            <BloccoCopia testo={configClaudeDesktop(chiaveNuova)} />
          </TabsContent>
        </Tabs>

        <div className="flex justify-end">
          <Button onClick={onClose}>{t("Ho copiato la chiave")}</Button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-w-0 space-y-4">
      <Button type="button" variant="outline" onClick={indietro} disabled={creaChiave.isPending}>{t("Torna al collegamento web")}</Button>
      <section className="space-y-3">
        <h4 className="font-semibold">{t("Chiave API per Claude Code o Desktop")}</h4>
        <p className="text-sm text-muted-foreground">{t("La chiave scade dopo 90 giorni. Per il sito e l’app usa il collegamento web.")}</p>

        {isError && <p role="alert">{t("Stato non disponibile")}</p>}
        {chiaviAttive.length > 0 && (
          <Alert>
            <KeyRound className="h-4 w-4" />
            <AlertDescription className="text-xs">
              {chiaviAttive.length === 1
                ? t("Hai già una chiave attiva. Puoi crearne un'altra qui sotto, oppure gestirle (revoca, rinnovo) in")
                : t("Hai già {n} chiavi attive. Puoi crearne un'altra qui sotto, oppure gestirle (revoca, rinnovo) in", { n: chiaviAttive.length })}{" "}
              <button className="underline" onClick={vaiAdApi}>{t("Impostazioni → API")}</button>.
            </AlertDescription>
          </Alert>
        )}

        {consigliaRotazione && (
          <Alert className="border-amber-200 bg-amber-50/60 dark:bg-amber-950/20">
            <RefreshCw className="h-4 w-4 text-amber-600" />
            <AlertDescription className="text-xs text-amber-900 dark:text-amber-200">
              {t("Una chiave è attiva da oltre {mesi} mesi. Per sicurezza conviene ogni tanto crearne una nuova e revocare la vecchia in", { mesi: mesiChiavePiuVecchia })} <button className="underline" onClick={vaiAdApi}>{t("Impostazioni → API")}</button>.
            </AlertDescription>
          </Alert>
        )}

        <div className="grid gap-2">
          {LIVELLI.filter(l => l.id !== "proponi").map((l) => {
            const attivo = livello === l.id;
            return (
              <button
                key={l.id}
                type="button"
                onClick={() => { if (!attivo) setInvii(false); setLivello(l.id); }}
                className={cn(
                  "rounded-xl border p-3 text-left transition-colors",
                  attivo ? "border-primary bg-primary/5 ring-1 ring-primary/30" : "hover:bg-muted/50",
                )}
                aria-pressed={attivo}
              >
                <div className="flex items-center gap-2">
                  {l.id === "operativo" ? <Sparkles className="h-4 w-4 text-primary" /> : <Bot className="h-4 w-4 text-primary" />}
                  <span className="text-sm font-semibold">{l.titolo}</span>
                </div>
                <p className="mt-0.5 text-xs text-muted-foreground">{t(l.descrizione)}</p>
              </button>
            );
          })}
        </div>

        {/* Invii reali / strumenti a pagamento: solo se lo attiva, e solo su «operativo». */}
        {livello === "operativo" && (
          <label className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50/60 p-3 dark:bg-amber-950/20">
            <input
              type="checkbox"
              className="mt-0.5 h-4 w-4 accent-amber-600"
              checked={invii}
              onChange={(e) => setInvii(e.target.checked)}
            />
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-medium">{t("Permetti invii reali e strumenti a pagamento")}</span>
              <span className="block text-xs text-muted-foreground">
                {t("Consente email, solleciti, automazioni e strumenti a pagamento.")}
              </span>
            </span>
          </label>
        )}

        {puoGestire && (
          <div className="flex justify-end">
            <Button onClick={creaLaChiave} disabled={creaChiave.isPending || isLoading || isError} className="gap-2">
              {creaChiave.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <KeyRound className="h-4 w-4" />}
              {t("Crea la chiave")}
            </Button>
          </div>
        )}
      </section>

      <div className="flex justify-end">
        <Button variant="ghost" onClick={onClose}>{t("Chiudi")}</Button>
      </div>
    </div>
  );
}
