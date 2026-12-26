import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { formatDistanceToNow } from "date-fns";
import { it } from "date-fns/locale";
import { ArrowRight, CheckCircle2, KeyRound, Mail, Plug, Webhook, type LucideIcon } from "lucide-react";
import { Stato } from "@/components/admin/ai-shared/Pezzi";
import { ElencoTabella, type ColonnaElenco } from "@/components/admin/ai-shared/ElencoTabella";
import { BottoneAggiorna } from "@/components/admin/BottoneAggiorna";
import { NumeriPagina } from "@/components/admin/NumeriPagina";
import { AvvisoInRiga } from "@/components/shared/AvvisoInRiga";
import { PaginaAzienda } from "@/components/shared/PaginaAzienda";
import { useIsMobile } from "@/hooks/use-mobile";
import { RigaGuasto } from "@/components/admin/RigaGuasto";
import { BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
import { Button } from "@/components/ui/button";
import { dataSalute } from "@/components/admin/platform-health/data";
import { guastiConnessioni, isSana, nomeStato, servizio, spiegaErrore } from "@/lib/admin/connessioniProblemi";
import { supabase } from "@/integrations/supabase/client";
import { cn } from "@/lib/utils";
import { Card, CardContent } from "@/components/ui/card";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";

interface Integrazione {
  integrazione: string;
  controlli_7g: number;
  errori_7g: number;
  ultimo_controllo: string | null;
  stato_attuale: string | null;
  ultimo_errore: string | null;
  latenza_media_ms: number | null;
  controllo_fermo: boolean;
}

interface ChiaveApi {
  id: string;
  nome: string | null;
  prefisso: string | null;
  azienda: string | null;
  ambiti: string[] | null;
  attiva: boolean | null;
  revocata_il: string | null;
  scade_il: string | null;
  ultimo_uso: string | null;
  limite_minuto: number | null;
  chiamate_7g: number;
  errori_7g: number;
}

interface WebhookRiga {
  id: string;
  nome: string | null;
  url: string;
  ambito: string;
  azienda: string | null;
  attivo: boolean | null;
  fallimenti_consecutivi: number | null;
  ultimo_invio: string | null;
  in_pausa_dal: string | null;
  fallite_7g: number;
}

interface CasellaEmail {
  id: string;
  casella: string;
  provider: string;
  servizio: string | null;
  azienda: string | null;
  persona: string | null;
  stato: string;
  errori_di_fila: number | null;
  ultimo_scambio: string | null;
  ultimo_errore: string | null;
  giorni_ferma: number | null;
}

interface Connessioni {
  riepilogo: {
    integrazioni_monitorate: number;
    integrazioni_in_errore: number;
    integrazioni_senza_controlli: number;
    chiavi_totali: number;
    chiavi_attive: number;
    chiavi_dormienti: number;
    chiavi_in_scadenza_30g: number;
    webhook_totali: number;
    webhook_in_pausa: number;
    chiamate_api_7g: number;
    caselle_email_totali: number;
    caselle_email_ferme: number;
  };
  integrazioni: Integrazione[];
  chiavi_api: ChiaveApi[];
  webhook: WebhookRiga[];
  caselle_email?: CasellaEmail[];
  calcolato_il: string;
}

// Divise per tipo si legge subito «i pagamenti vanno, la telefonia no». Il gruppo lo dice il servizio;
// per uno che non conosciamo si prova dal nome tecnico.
const GRUPPI_CANALE = [
  { id: "pagamenti", etichetta: "Pagamenti", match: /stripe|paypal|sdi|fattur|openapi|zucchetti/ },
  { id: "banche", etichetta: "Banche", match: /banc|bank|fabrick|salt|tink|nordigen|gocardless|psd2/ },
  { id: "email", etichetta: "Email", match: /email|mail|smtp|imap|resend|sendgrid|brevo/ },
  { id: "telefonia", etichetta: "Telefonia e SMS", match: /telnyx|twilio|sms|voip|voce|eleven/ },
  { id: "meta", etichetta: "Meta (WhatsApp, Facebook, Instagram)", match: /meta|whatsapp|facebook|instagram/ },
  { id: "ai", etichetta: "Intelligenza artificiale", match: /openai|gemini|anthropic|claude|openrouter|mistral|replicate|fal|ai_/ },
  { id: "infrastruttura", etichetta: "Infrastruttura e mappe", match: /.*/ },
] as const;

function gruppoCanale(nome: string): (typeof GRUPPI_CANALE)[number] {
  const noto = servizio(nome).gruppo;
  return GRUPPI_CANALE.find((g) => g.id === noto) ?? GRUPPI_CANALE.find((g) => g.match.test(nome.toLowerCase())) ?? GRUPPI_CANALE[GRUPPI_CANALE.length - 1];
}

function quando(iso: string | null): string {
  if (!iso) return "mai";
  return formatDistanceToNow(new Date(iso), { addSuffix: true, locale: it });
}

/** Una sezione della pagina: titolo e tabella. */
function Sezione({ titolo, icona: Icona, children }: { titolo: string; icona: LucideIcon; children: ReactNode }) {
  return (
    <Card className="overflow-hidden">
      <h2 className="flex items-center gap-2 border-b px-3 py-2.5 text-sm font-semibold sm:px-4"><Icona aria-hidden="true" className="h-4 w-4 text-orange-600" /> {titolo}</h2>
      <CardContent className="p-0">{children}</CardContent>
    </Card>
  );
}

const Vuoto = ({ children }: { children: ReactNode }) => <p className="px-3 py-6 text-center text-sm text-muted-foreground">{children}</p>;
const funzionanti = (righe: Integrazione[]) => `${righe.filter((i) => isSana(i.stato_attuale)).length}/${righe.length} funzionanti`;
const ferma = (c: CasellaEmail) => c.giorni_ferma !== null;

const COLONNE_INTEGRAZIONI: ColonnaElenco<Integrazione>[] = [
  { titolo: "Servizio", suggerimento: (i) => i.integrazione, cella: (i) => servizio(i.integrazione).nome },
  { titolo: "A chi serve", soloLargo: true, cella: (i) => <span className="text-muted-foreground">{servizio(i.integrazione).serve}</span> },
  { titolo: "Stato", telefono: "destra", cella: (i) => <Stato tono={isSana(i.stato_attuale) ? "buono" : i.stato_attuale === "degraded" ? "attenzione" : "critico"}>{nomeStato(i.stato_attuale)}</Stato> },
  { titolo: "Errori in 7 giorni", numero: true, cella: (i) => <span className={i.errori_7g > 0 ? "font-semibold text-destructive" : "text-muted-foreground"}>{i.errori_7g}</span> },
  { titolo: "Risponde in", numero: true, cella: (i) => (i.latenza_media_ms ? `${i.latenza_media_ms} ms` : "—") },
  { titolo: "Ultimo controllo", cella: (i) => <span className={i.controllo_fermo ? "text-orange-700 dark:text-orange-300" : "text-muted-foreground"}>{quando(i.ultimo_controllo)}</span> },
  { titolo: "Ultimo errore", classe: "max-w-xs truncate", suggerimento: (i) => i.ultimo_errore, cella: (i) => spiegaErrore(i.ultimo_errore)?.motivo ?? i.ultimo_errore ?? "—" },
];

const COLONNE_CASELLE: ColonnaElenco<CasellaEmail>[] = [
  { titolo: "Casella", cella: (c) => c.casella },
  { titolo: "Persona", cella: (c) => c.persona ?? "—" },
  { titolo: "Azienda", cella: (c) => c.azienda ?? "—" },
  { titolo: "Servizio", classe: "capitalize", cella: (c) => (c.provider === "imap" ? (c.servizio ?? "IMAP") : c.provider) },
  { titolo: "Stato", telefono: "destra", cella: (c) => ferma(c) ? <Stato tono="critico">ferma da {c.giorni_ferma} {c.giorni_ferma === 1 ? "giorno" : "giorni"}</Stato> : <Stato tono="buono">attiva</Stato> },
  { titolo: "Ultimo scambio", cella: (c) => quando(c.ultimo_scambio) },
  { titolo: "Motivo", suggerimento: (c) => c.ultimo_errore, cella: (c) => (!ferma(c) ? "—" : c.provider === "imap" ? "Credenziali rifiutate dal server" : "Autorizzazione revocata o scaduta") },
];

const COLONNE_CHIAVI: ColonnaElenco<ChiaveApi>[] = [
  { titolo: "Chiave", cella: (k) => k.nome ?? "senza nome" },
  { titolo: "Prefisso", classe: "font-mono text-xs", cella: (k) => k.prefisso ?? "—" },
  { titolo: "Azienda", cella: (k) => k.azienda ?? "piattaforma" },
  { titolo: "Stato", telefono: "destra", cella: (k) => k.revocata_il ? <Stato tono="spento">revocata</Stato> : k.attiva ? <Stato tono="buono">attiva</Stato> : <Stato tono="spento">disattivata</Stato> },
  { titolo: "Chiamate in 7 giorni", numero: true, cella: (k) => k.chiamate_7g },
  { titolo: "Errori in 7 giorni", numero: true, cella: (k) => <span className={k.errori_7g > 0 ? "font-semibold text-destructive" : "text-muted-foreground"}>{k.errori_7g}</span> },
  { titolo: "Ultimo uso", cella: (k) => quando(k.ultimo_uso) },
  { titolo: "Scadenza", cella: (k) => (k.scade_il ? quando(k.scade_il) : "nessuna") },
];

const COLONNE_WEBHOOK: ColonnaElenco<WebhookRiga>[] = [
  { titolo: "Webhook", cella: (w) => w.nome ?? "senza nome" },
  { titolo: "Indirizzo", telefono: "intera", classe: "max-w-xs truncate font-mono text-xs", suggerimento: (w) => w.url, cella: (w) => <span className="font-mono text-xs text-muted-foreground">{w.url}</span> },
  { titolo: "Ambito", cella: (w) => (w.ambito === "azienda" ? (w.azienda ?? "azienda") : "piattaforma") },
  { titolo: "Stato", telefono: "destra", cella: (w) => w.in_pausa_dal ? <Stato tono="critico">in pausa</Stato> : w.attivo ? <Stato tono="buono">attivo</Stato> : <Stato tono="spento">disattivato</Stato> },
  { titolo: "Fallite in 7 giorni", numero: true, cella: (w) => <span className={w.fallite_7g > 0 ? "font-semibold text-destructive" : "text-muted-foreground"}>{w.fallite_7g}</span> },
  { titolo: "Di fila", numero: true, cella: (w) => w.fallimenti_consecutivi || "—" },
  { titolo: "Ultimo invio", cella: (w) => quando(w.ultimo_invio) },
];

/**
 * Connessioni (F3-06 · F3-08).
 *
 * Tre cose che erano invisibili: quale integrazione sta funzionando e quale ha
 * smesso, chi usa le chiavi API e quali andrebbero revocate, quali webhook
 * stanno fallendo la consegna. Le tabelle esistevano già tutte; mancava chi le
 * leggesse insieme.
 */
export default function ConnessioniPage() {
  const telefono = useIsMobile();
  const { data, isLoading, isFetching, error, refetch } = useQuery({
    queryKey: ["admin-stato-connessioni"],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("admin_stato_connessioni" as never);
      if (error) throw error;
      return data as unknown as Connessioni;
    },
    staleTime: 120_000,
  });

  const r = data?.riepilogo;
  const integrazioni = data?.integrazioni ?? [];
  const chiavi = data?.chiavi_api ?? [];
  const webhook = data?.webhook ?? [];
  const caselle = data?.caselle_email ?? [];
  const gruppiIntegrazioni = GRUPPI_CANALE.map((g) => ({
    ...g,
    righe: integrazioni.filter((i) => gruppoCanale(i.integrazione).id === g.id),
  })).filter((g) => g.righe.length > 0);
  // Se il database non ha ancora la migrazione che le conta, la sezione
  // semplicemente non compare invece di mostrare «NaN/undefined».
  const casellePresenti = typeof r?.caselle_email_totali === "number";
  const caselleFerme = r?.caselle_email_ferme ?? 0;
  const guasti = guastiConnessioni({ integrazioni, caselle, webhook });

  return (
    <PaginaAzienda titolo="Connessioni" icona={Plug} azioni={<BottoneAggiorna inCorso={isFetching} onClick={() => void refetch()} />}>
      {error && (
        <Alert variant="destructive">
          <AlertDescription className="space-y-1">
            <p>{data ? "Aggiornamento non riuscito: sotto ci sono gli ultimi dati letti." : "Non riesco a leggere lo stato delle connessioni. Premi Aggiorna per riprovare."}</p>
            <details className="text-xs"><summary className="w-fit cursor-pointer underline">Dettagli tecnici</summary><p className="mt-1 break-words">{(error as Error).message}</p></details>
          </AlertDescription>
        </Alert>
      )}

      {isLoading && [...Array(3)].map((_, i) => <Skeleton key={i} className="h-20 w-full" />)}

      {r && (
        <>
          {/* Prima quello che non va, poi gli elenchi completi. */}
          <section aria-labelledby="connessioni-guasti" className="overflow-hidden rounded-xl border bg-card">
            <h2 id="connessioni-guasti" className="flex items-center gap-3 px-3 py-2.5 text-sm font-semibold sm:px-4">
              {guasti.length || !integrazioni.length ? <Plug aria-hidden="true" className={cn("h-5 w-5 shrink-0", guasti.some((g) => g.grave) ? "text-destructive" : "text-orange-600")} />
                : <CheckCircle2 aria-hidden="true" className="h-5 w-5 shrink-0 text-emerald-600" />}
              {guasti.length ? (guasti.length === 1 ? "1 collegamento da sistemare" : `${guasti.length} collegamenti da sistemare`)
                : integrazioni.length ? "Tutti i collegamenti funzionano" : "I servizi non vengono controllati da 7 giorni"}
            </h2>
            {guasti.length > 0 && (
              <ul className="divide-y border-t" aria-label="Collegamenti da sistemare">
                {guasti.map((g) => (
                  <RigaGuasto key={g.id} peso={g.grave ? "urgente" : "da-sistemare"} titolo={g.titolo} chi={g.chi} rimedio={g.rimedio} tecnico={g.tecnico} codice={g.id.split("-")[0]}
                    nomeQuando={g.quando?.testo} quando={g.quando && `${dataSalute(g.quando.data, "d MMM · HH:mm")} (${quando(g.quando.data)})`}
                    copia={[g.titolo, `Chi ne risente: ${g.chi}`, g.quando && `${g.quando.testo}: ${dataSalute(g.quando.data)}`, g.tecnico].filter(Boolean).join("\n")}
                    azioni={g.vai && (
                      <Button asChild size="sm" variant="outline" className={cn(BOTTONE_SECONDARIO, "max-sm:flex-auto")}>
                        <Link to={g.vai.to}>{g.vai.testo}<ArrowRight aria-hidden="true" className="h-4 w-4" /></Link>
                      </Button>
                    )} />
                ))}
              </ul>
            )}
          </section>

          <NumeriPagina
            destra={r.integrazioni_senza_controlli > 0 && (
              <AvvisoInRiga testo={`${r.integrazioni_senza_controlli} integrazioni non controllate`}>
                <p><strong>{r.integrazioni_senza_controlli} integrazioni non vengono controllate da più di 36 ore.</strong></p>
                <p>Il controllo è ora pianificato due volte al giorno: se il dato resta fermo, la funzione che lo scrive non sta rispondendo.</p>
              </AvvisoInRiga>
            )}
            numeri={[
              { nome: "Integrazioni in errore", valore: r.integrazioni_monitorate ? `${r.integrazioni_in_errore}/${r.integrazioni_monitorate}` : "—", spiega: "Negli ultimi 7 giorni", tono: r.integrazioni_in_errore > 0 ? "attenzione" : undefined },
              ...(casellePresenti ? [{ nome: "Caselle email", valore: `${r.caselle_email_totali - caselleFerme}/${r.caselle_email_totali}`, dettaglio: caselleFerme > 0 ? `${caselleFerme} da ricollegare` : "tutte collegate", tono: caselleFerme > 0 ? "attenzione" as const : undefined }] : []),
              { nome: "Chiavi API attive", valore: `${r.chiavi_attive}/${r.chiavi_totali}`, dettaglio: `${r.chiamate_api_7g} chiamate in 7 giorni` },
              { nome: "Chiavi dormienti", valore: r.chiavi_dormienti, spiega: "Vive ma inutilizzate da 90 giorni", tono: r.chiavi_dormienti > 0 ? "attenzione" : undefined },
              { nome: "Webhook in pausa", valore: r.webhook_in_pausa, dettaglio: `${r.webhook_totali} configurati`, tono: r.webhook_in_pausa > 0 ? "attenzione" : undefined },
            ]}
          />

          <Sezione titolo="Integrazioni" icona={Plug}>
            {gruppiIntegrazioni.length === 0
              ? <Vuoto>Nessun controllo negli ultimi 7 giorni: il lavoro automatico che verifica i servizi non sta scrivendo.</Vuoto>
              : telefono ? gruppiIntegrazioni.map((g) => (
                <section key={g.id}>
                  <h3 className="border-b bg-muted/40 px-3 py-1.5 text-xs font-semibold">{g.etichetta} <span className="font-normal text-muted-foreground">{funzionanti(g.righe)}</span></h3>
                  <ElencoTabella nome={g.etichetta} colonne={COLONNE_INTEGRAZIONI} righe={g.righe} chiave={(i) => i.integrazione} />
                </section>
              )) : (
                <Table>
                  <TableHeader>
                    <TableRow>{COLONNE_INTEGRAZIONI.map((c) => <TableHead key={c.titolo} className={cn(c.numero && "text-right", c.soloLargo && "max-xl:hidden")}>{c.titolo}</TableHead>)}</TableRow>
                  </TableHeader>
                  {gruppiIntegrazioni.map((g) => (
                    <TableBody key={g.id}>
                      <TableRow className="bg-muted/40 hover:bg-muted/40">
                        <TableCell colSpan={COLONNE_INTEGRAZIONI.length} className="py-1.5 text-xs font-semibold">{g.etichetta} <span className="ml-1 font-normal text-muted-foreground">{funzionanti(g.righe)}</span></TableCell>
                      </TableRow>
                      {g.righe.map((i) => (
                        <TableRow key={i.integrazione} className="whitespace-nowrap">
                          {COLONNE_INTEGRAZIONI.map((c) => <TableCell key={c.titolo} title={c.suggerimento?.(i) ?? undefined} className={cn("py-2 first:font-medium", c.numero && "text-right tabular-nums", c.classe, c.soloLargo && "max-xl:hidden")}>{c.cella(i)}</TableCell>)}
                        </TableRow>
                      ))}
                    </TableBody>
                  ))}
                </Table>
              )}
          </Sezione>

          {caselle.length > 0 && (
            <Sezione titolo="Caselle email collegate" icona={Mail}>
              <ElencoTabella nome="Caselle email collegate" colonne={COLONNE_CASELLE} righe={caselle} chiave={(c) => c.id} />
            </Sezione>
          )}

          <Sezione titolo="Chiavi API" icona={KeyRound}>
            {chiavi.length === 0
              ? <Vuoto>Nessuna chiave API configurata.</Vuoto>
              : <ElencoTabella nome="Chiavi API" colonne={COLONNE_CHIAVI} righe={chiavi} chiave={(k) => k.id} />}
          </Sezione>

          <Sezione titolo="Webhook" icona={Webhook}>
            {webhook.length === 0
              ? <Vuoto>Nessun webhook configurato, né di piattaforma né di azienda.</Vuoto>
              : <ElencoTabella nome="Webhook" colonne={COLONNE_WEBHOOK} righe={webhook} chiave={(w) => w.id} />}
          </Sezione>
        </>
      )}
    </PaginaAzienda>
  );
}
