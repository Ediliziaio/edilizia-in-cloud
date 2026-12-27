import { useEmailSettingsAction } from "@/hooks/useEmailSettingsAction";
import { useState, type ReactNode } from "react";
import { Link, useLocation } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Skeleton } from "@/components/ui/skeleton";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter,
  DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { AvvisoSolaLettura } from "@/components/common/AvvisoSolaLettura";
import { EtichettaStato, SchedaCollegamento, type TonoStato } from "@/components/settings/SchedaCollegamento";
import { puoModificareEmail } from "@/lib/permessi/modificaSegueVisibilita";

import { AlertTriangle, CheckCircle2, ChevronDown, Copy, Globe, Loader2, Mail, Plus, Send, Trash2 } from "lucide-react";
import { ProviderGuideAccordion } from "@/components/email/ProviderGuideAccordion";
import { eDominioGratuito } from "@/lib/email/dominiGratuiti";
import { nomeBreve } from "@/lib/email/nomiDns";
import { dominioValido, eDominioPec, pulisciDominio } from "@/lib/email/pulisciDominio";
import { indirizzoSingoloValido } from "../../../../supabase/functions/_shared/emailDiProva";
import { cn } from "@/lib/utils";
import { captureVelocityError } from "@/lib/velocity/sentry";
import { edgeErrorMessage } from "@/lib/edgeFunctionError";
import {
  type CanaleEmail,
  type MittenteDelCanale,
  prefissoMittente,
  provenienzaCanale,
  type ProvenienzaCanale,
  verificatoPer,
} from "../../../../supabase/functions/_shared/dominioEmailAzienda";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

interface DnsRecord {
  type: "TXT" | "CNAME" | "MX";
  host: string;
  value: string;
  priority?: number;
  /** Dal 07/11/2026 solo Elastic Email: il dominio serve alle campagne. */
  provider: "elastic_email";
  purpose: string;
  verified: boolean;
  /** Una riga in più dal server (es. «hai già un SPF: non aggiungerne un secondo»). */
  nota?: string;
  /** Perche' il record non risulta ancora verificato (controllo sul DNS pubblico, lato server). */
  diagnosi?: { stato: "ok" | "non_trovato" | "nome_doppio" | "valore_diverso" | "non_leggibile"; messaggio: string };
}

interface DomainStatus {
  id: string;
  domain: string;
  from_email: string;
  from_name: string | null;
  // Elastic Email (marketing)
  ee_domain_added: boolean;
  ee_spf_verified: boolean;
  ee_dkim_verified: boolean;
  ee_tracking_verified: boolean;
  // Stato aggregato. is_verified chiede anche i messaggi di servizio, che dal
  // 07/11/2026 non escono più dal dominio aziendale: la pagina guarda le campagne.
  is_verified: boolean;
  is_active: boolean;
  verified_at: string | null;
}

/**
 * Il mittente vero delle campagne, calcolato dal server con resolveSender (get_status).
 * Solo il marketing: i messaggi di servizio partono sempre dalla piattaforma (07/11/2026).
 */
type Mittenti = { marketing?: MittenteDelCanale | null };

interface DomainResponse {
  domain: DomainStatus | null;
  dnsRecords: DnsRecord[];
  /** Tutti i domini dell'azienda (due marchi = due domini): `domain` è quello mostrato. */
  tutti?: Array<{ domain: DomainStatus; dnsRecords: DnsRecord[] }>;
  /** Errori del provider durante add/verify (non i record non ancora propagati). */
  providerErrors?: Record<string, string | null>;
  /** Da dove partono davvero le campagne (get_status). */
  mittenti?: Mittenti;
  /** I canali di cui il dominio è diventato il mittente con questa verifica (verify). */
  collegati?: CanaleEmail[];
}

/** Perché un canale non esce dal dominio mostrato: la riga sotto il mittente. */
function notaProvenienza(provenienza: ProvenienzaCanale, vaiAlMittente: string, t: (testo: string) => string): ReactNode {
  const link = <Link to={vaiAlMittente} className="font-medium text-primary underline underline-offset-2">{t("Mittente e aspetto")}</Link>;
  switch (provenienza) {
    case "dal_dominio":
      return null;
    case "altro_dominio":
      return <>{t("È un altro tuo dominio, scelto in")} {link}.</>;
    case "canale_non_verificato":
      return t("Passeranno al tuo dominio quando le righe qui sotto risultano attive.");
    case "dominio_non_attivo":
      return t("Le righe sono a posto: premi «Controlla adesso» per accendere il dominio.");
    case "non_scelto":
      return <>{t("Il dominio è pronto: per usarlo sceglilo in")} {link}.</>;
    default:
      return null;
  }
}

/**
 * L'app aggiunge un avviso generico («Operazione non riuscita») a ogni scrittura fallita (MutationCache in App.tsx):
 * qui il motivo vero lo dice già la pagina, e se ne vedevano due.
 */
const ERRORE_DETTO_QUI = { silent: true } as const;
const AZIONE_DOMINIO = "azione-dominio-email";
/** «silent» salta anche il registro degli errori: qui si scrive a mano. */
const registraErrore = (errore: unknown, azione: string) => captureVelocityError("mutation", errore, { mutationKey: `${AZIONE_DOMINIO}:${azione}` });

/** Le campagne della pagina: verificate quando lo sono SPF e DKIM di Elastic Email. */
const campagneVerificate = (d: DomainStatus) => verificatoPer(d, "marketing");

/**
 * Il testo che il server scrive nel campo `purpose` è pensato per un log
 * tecnico (SPF/DKIM/DMARC). Qui si traduce in una riga che un titolare
 * capisce, tenendo la sigla solo come nota piccola: non cambia se il server
 * riformula la frase, perché guarda solo le parole chiave. (21/09/2026: la
 * pagina mostrava le sigle come titolo, e col tracking/DMARC/transazionali
 * tutti sullo stesso piano sembrava — parole del titolare — "un casino".)
 */
function etichettaRecord(purpose: string): { titolo: string; dettaglio?: string; facoltativo: boolean } {
  const p = purpose.toLowerCase();
  if (p.includes("spf")) return { titolo: "Autorizzazione a spedire", dettaglio: "SPF", facoltativo: false };
  if (p.includes("dkim")) return { titolo: "Firma di sicurezza delle email", dettaglio: "DKIM", facoltativo: false };
  if (p.includes("dmarc")) return { titolo: "Protezione anti-spam in più", dettaglio: "DMARC · consigliata", facoltativo: true };
  if (p.includes("tracking")) return { titolo: "Conteggio di chi apre e clicca", dettaglio: undefined, facoltativo: true };
  return { titolo: purpose, dettaglio: undefined, facoltativo: false };
}

/**
 * Adatta le risposte di manage-email-domain alla forma attesa dalla UI.
 * La funzione ritorna shape diverse per azione:
 *   get_status    → { domains: [{ ...row, dns_records }] }
 *   add/verify    → { domain_row, dns_records }
 * Prima la pagina leggeva `resp.domain`/`resp.dnsRecords` (inesistenti) →
 * lo stato non si caricava mai e il form "aggiungi" restava sempre visibile.
 */
function normalizeDomainResponse(resp: unknown): DomainResponse {
  const r = resp as {
    domains?: Array<DomainStatus & { dns_records?: DnsRecord[] }>;
    domain_row?: DomainStatus;
    dns_records?: DnsRecord[];
    provider_errors?: Record<string, string | null>;
    mittenti?: Mittenti;
    collegati?: CanaleEmail[];
  } | null;
  if (Array.isArray(r?.domains)) {
    const first = r.domains[0] ?? null;
    return {
      domain: first,
      dnsRecords: first?.dns_records ?? [],
      tutti: r.domains.map((d) => ({ domain: d, dnsRecords: d.dns_records ?? [] })),
      mittenti: r.mittenti,
    };
  }
  if (r?.domain_row) {
    return {
      domain: r.domain_row,
      dnsRecords: r.dns_records ?? [],
      providerErrors: r.provider_errors,
      collegati: r.collegati,
    };
  }
  return { domain: null, dnsRecords: [], mittenti: r?.mittenti };
}

/** Il pulsante che copia, col segno di fatto per un secondo e mezzo. */
function CopiaValore({ testo, etichetta, onFallito }: { testo: string; etichetta: string; onFallito: () => void }) {
  const t = useT();
  const [copiato, setCopiato] = useState(false);
  async function copia() {
    try {
      await navigator.clipboard.writeText(testo);
      setCopiato(true);
      setTimeout(() => setCopiato(false), 1500);
    } catch {
      onFallito();
      toast.error(t("Non sono riuscito a copiare: selezionalo e copialo a mano."));
    }
  }
  return (
    <Button variant="outline" size="sm" onClick={copia} className="h-11 w-11 shrink-0 p-0 sm:h-8 sm:w-8" aria-label={etichetta} title={etichetta}>
      {copiato ? <CheckCircle2 className="h-4 w-4 text-emerald-600" /> : <Copy className="h-4 w-4" />}
    </Button>
  );
}

// ─── Una riga da copiare: tipo, nome e valore ─────────────────────────────
// Quella già a posto si chiude in una riga sola: davanti resta quello che manca.
function DnsRow({ record, dominio }: { record: DnsRecord; dominio: string }) {
  const t = useT();
  const [apertaAMano, setApertaAMano] = useState(false);
  const [perIntero, setPerIntero] = useState(false);
  const etichetta = etichettaRecord(record.purpose);
  const titolo = t(etichetta.titolo);
  const aperta = !record.verified || apertaAMano;
  // Molti pannelli (OVH, Aruba…) aggiungono da soli il dominio al nome: da incollare e' la parte breve.
  const breve = nomeBreve(record.host, dominio);
  // Per SPF e DMARC il server guarda solo se sul nome c'è un testo qualsiasi: il suo «ok» non prova che la riga ci sia.
  const soloPresenza = /SPF|DMARC/i.test(record.purpose);
  const diagnosi = record.verified || !record.diagnosi || (soloPresenza && record.diagnosi.stato === "ok")
    ? null
    : spiegaDiagnosi(record.diagnosi, breve, t);
  const daCorreggere = record.diagnosi?.stato === "nome_doppio" || record.diagnosi?.stato === "valore_diverso";

  const intestazione = (
    <>
      <span className="min-w-0 flex-1 text-left">
        <span className="text-sm font-medium">{titolo}</span>
        {etichetta.dettaglio && <span className="ml-1.5 text-xs text-muted-foreground">{t(etichetta.dettaglio)}</span>}
      </span>
      <EtichettaStato tono={record.verified ? "attivo" : daCorreggere ? "attenzione" : "spento"}>
        {record.verified ? t("A posto") : daCorreggere ? t("Da correggere") : etichetta.facoltativo ? t("Facoltativa") : t("In attesa")}
      </EtichettaStato>
    </>
  );

  return (
    <li className="py-3 first:pt-0 last:pb-0">
      {record.verified ? (
        <button
          type="button"
          onClick={() => setApertaAMano((v) => !v)}
          aria-expanded={aperta}
          className="flex min-h-11 w-full items-center gap-2 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:min-h-0"
        >
          {intestazione}
          <ChevronDown aria-hidden="true" className={cn("h-4 w-4 shrink-0 text-muted-foreground transition-transform", aperta && "rotate-180")} />
        </button>
      ) : (
        <div className="flex items-center gap-2">{intestazione}</div>
      )}

      {diagnosi && (
        <p className={cn("mt-1 text-sm", daCorreggere ? "text-orange-800 dark:text-orange-300" : "text-muted-foreground")}>{diagnosi}</p>
      )}
      {record.nota && !record.verified && (
        <p className="mt-1 text-sm text-orange-800 dark:text-orange-300">{record.nota}</p>
      )}

      {aperta && (
        <dl className="mt-2 grid gap-x-4 gap-y-2 text-sm md:grid-cols-[4rem_minmax(11rem,1fr)_minmax(0,3fr)]">
          <div className="flex items-center gap-2 md:block">
            <dt className="text-xs text-muted-foreground max-md:w-14">{t("Tipo")}</dt>
            <dd className="font-mono text-[13px] md:flex md:min-h-8 md:items-center">{record.type}</dd>
          </div>
          <div className="min-w-0 max-md:flex max-md:items-center max-md:gap-2">
            <dt className="shrink-0 text-xs text-muted-foreground max-md:w-14">{t("Nome")}</dt>
            <dd className="flex min-w-0 flex-1 items-center gap-2">
              <code className="min-w-0 flex-1 break-all rounded bg-muted px-2 py-1.5 font-mono text-[13px]" title={record.host}>{breve}</code>
              <CopiaValore testo={breve} etichetta={t("Copia il nome: {titolo}", { titolo: String(titolo) })} onFallito={() => setPerIntero(true)} />
            </dd>
          </div>
          {record.value && (
            <div className="min-w-0 max-md:flex max-md:items-center max-md:gap-2">
              <dt className="shrink-0 text-xs text-muted-foreground max-md:w-14">{t("Valore")}</dt>
              <dd className="flex min-w-0 flex-1 items-center gap-2">
                <code className="min-w-0 flex-1 rounded bg-muted px-2 py-1.5 font-mono text-[13px]">
                  <span className={cn("break-all", !perIntero && "line-clamp-2")}>{record.value}</span>
                </code>
                <CopiaValore testo={record.value} etichetta={t("Copia il valore: {titolo}", { titolo: String(titolo) })} onFallito={() => setPerIntero(true)} />
              </dd>
            </div>
          )}
        </dl>
      )}
      {aperta && breve !== record.host && (
        <p className="mt-1.5 break-words text-xs text-muted-foreground">
          {breve === "@"
            ? t("«@» vuol dire il dominio stesso, {completo}.", { completo: record.host })
            : t("Il pannello aggiunge da solo il resto del nome: {completo}", { completo: record.host })}
        </p>
      )}
      {aperta && typeof record.priority === "number" && (
        <p className="mt-1 text-xs text-muted-foreground">{t("Priorità {livello}", { livello: String(record.priority) })}</p>
      )}
    </li>
  );
}

/** Perché la riga non risulta ancora: le parole del server parlano di «record» e «registrar», qui no. */
function spiegaDiagnosi(
  diagnosi: NonNullable<DnsRecord["diagnosi"]>,
  nome: string,
  t: (testo: string, valori?: Record<string, string>) => string,
): string {
  switch (diagnosi.stato) {
    case "ok":
      return t("La riga c'è: premi «Controlla adesso». Se resta in attesa, riprova fra qualche minuto.");
    case "nome_doppio":
      return t("Il dominio nel nome è scritto due volte. Nel pannello lascia solo «{nome}».", { nome });
    case "valore_diverso":
      return t("La riga c'è, ma il valore è diverso. Sostituiscilo con quello qui sotto.");
    case "non_trovato":
      return t("Non la troviamo ancora. Se l'hai appena aggiunta aspetta qualche minuto, altrimenti controlla che il nome sia «{nome}».", { nome });
    case "non_leggibile":
      return t("Adesso non riusciamo a controllarla: riprova fra poco.");
    default:
      return diagnosi.messaggio;
  }
}

// ─── Finestra «Invia email di prova» (la stessa con e senza un dominio tuo) ───────
function DialogProvaEmail({ open, onOpenChange, to, onToChange, mittente, inCorso, onInvia }: {
  open: boolean;
  onOpenChange: (aperto: boolean) => void;
  to: string;
  onToChange: (valore: string) => void;
  mittente?: string;
  inCorso: boolean;
  onInvia: () => void;
}) {
  const t = useT();
  const valido = indirizzoSingoloValido(to.trim());
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-md">
        <form
          className="space-y-4"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            if (valido && !inCorso) onInvia();
          }}
        >
          <DialogHeader>
            <DialogTitle>{t("Invia email di prova")}</DialogTitle>
            <DialogDescription>
              {t("Arriva a te o a un collega, dallo stesso mittente delle campagne. Non consuma crediti.")}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="prova-destinatario">{t("A chi la mandiamo")}</Label>
            <Input
              data-guide-id="integrazioni-dominio-destinatario"
              id="prova-destinatario"
              type="email"
              autoComplete="email"
              value={to}
              onChange={(e) => onToChange(e.target.value)}
              aria-invalid={to.trim() !== "" && !valido}
              aria-describedby="prova-aiuto"
            />
            <p id="prova-aiuto" className={cn("text-xs", to.trim() !== "" && !valido ? "text-destructive" : "text-muted-foreground")}>
              {to.trim() !== "" && !valido ? t("L'indirizzo email non è valido") : t("Se non la vedi entro un minuto, guarda nello spam.")}
            </p>
          </div>
          {/* La prova è sempre una campagna: la scelta del tipo non c'è più (07/11/2026). */}
          {mittente && (
            <p className="break-words text-xs text-muted-foreground">{t("Mittente:")} {mittente}</p>
          )}
          <DialogFooter className="gap-2 sm:gap-0">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>{t("Annulla")}</Button>
            <Button type="submit" disabled={inCorso || !valido}>
              {inCorso && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {t("Invia prova")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ─── Main page ────────────────────────────────────────────────────────────
export default function SettingsEmailDomain({
  linkPreferenze,
}: {
  /** Dove stanno «Mittente e aspetto» quando questa pagina è montata altrove (es. la scheda «Dominio» della pagina Email admin). */
  linkPreferenze?: string;
} = {}) {
  const t = useT();
  const { effectiveCompany, user } = useAuth();
  const companyId = effectiveCompany?.id;
  const qc = useQueryClient();
  const permissions = usePermissions();
  // Registrare, controllare e togliere un dominio lo fa chi amministra l'azienda o chi ha «Email Marketing» e non è in
  // «sola lettura»: la regola del database e di `manage-email-domain`. Prima i pulsanti erano attivi per tutti e il
  // rifiuto («Non autorizzato») arrivava solo dopo il clic. Mandare un'email di prova a sé non cambia niente: resta per tutti.
  const puoModificare = useEmailSettingsAction("email_caselle.5", !permissions.isLoading && puoModificareEmail(permissions));
  // La stessa pagina vive in /azienda/impostazioni e in /admin/impostazioni:
  // Preferenze email è la pagina accanto.
  const { pathname } = useLocation();
  const percorsoPreferenze = linkPreferenze ?? pathname.replace(/dominio-email\/?$/, "preferenze-email");
  const notaDelCanale = (p: ProvenienzaCanale) => notaProvenienza(p, percorsoPreferenze, t);

  const [inputDomain, setInputDomain] = useState("");

  // Test email dialog
  const [testDialogOpen, setTestDialogOpen] = useState(false);
  const [testEmailTo, setTestEmailTo] = useState("");
  function apriTest() {
    setTestEmailTo(user?.email ?? "");
    setTestDialogOpen(true);
  }

  // Le righe facoltative restano chiuse (21/09/2026: tutte sullo stesso piano, non si capiva quali servissero).
  const [mostraAltriRecord, setMostraAltriRecord] = useState(false);
  // A dominio attivo le righe non servono più: stanno chiuse.
  const [mostraRighe, setMostraRighe] = useState(false);

  // Più domini per azienda (20/09/2026): chi ha due marchi spedisce da due
  // domini. La pagina ne mostra uno alla volta; «Aggiungi un altro dominio»
  // riapre il modulo del primo passo.
  const [dominioScelto, setDominioScelto] = useState<string | null>(null);
  const [aggiungeUnAltro, setAggiungeUnAltro] = useState(false);
  // Dopo «Annulla» il cursore torna sul pulsante da cui si era partiti.
  const [haAnnullato, setHaAnnullato] = useState(false);

  // Con un dominio da completare la lettura si ripete ogni 30 secondi: aggiorna il perché di ogni riga in attesa.
  // Accenderlo tocca a «Controlla adesso» (verify_domain); l'interruttore «Controlla da solo» prometteva il contrario.
  const { data: risposta, isLoading, isError, error: erroreLettura, refetch, isFetching } = useQuery<DomainResponse>({
    queryKey: ["company-email-domain", companyId],
    enabled: !!companyId,
    refetchInterval: (query) => {
      const r = query.state.data as DomainResponse | undefined;
      const daVerificare = (r?.tutti ?? []).some((d) => !campagneVerificate(d.domain));
      return daVerificare ? 30_000 : false;
    },
    queryFn: async () => {
      const { data: resp, error } = await supabase.functions.invoke("manage-email-domain", {
        body: { action: "get_status", company_id: companyId },
      });
      if (error) throw new Error(await edgeErrorMessage(error, t("Impossibile caricare il dominio email")));
      return normalizeDomainResponse(resp);
    },
  });

  const tuttiIDomini = risposta?.tutti ?? [];
  const mostrato = aggiungeUnAltro
    ? null
    : tuttiIDomini.find((d) => d.domain.domain === dominioScelto) ?? tuttiIDomini[0] ?? null;
  // Stessa forma di prima (un dominio e i suoi record): il resto della pagina non cambia.
  const data: DomainResponse | undefined = risposta
    ? { ...risposta, domain: mostrato?.domain ?? null, dnsRecords: mostrato?.dnsRecords ?? [] }
    : undefined;
  // Il mittente vero delle campagne (resolveSender, dal server): la pagina
  // non lo ricostruisce più da from_email, che nessuno scrive.
  const mittenti = risposta?.mittenti;
  const prefisso = prefissoMittente(mittenti?.marketing) || "no-reply";

  // Un doppio clic arriva prima che il pulsante risulti spento, e il controllo partiva due volte.
  // Vale per la STESSA azione: fermare anche le altre le perderebbe in silenzio.
  const seLibero = (azione: "prova" | "aggiungi" | "controlla" | "rimuovi", fai: () => void) => {
    if (qc.isMutating({ mutationKey: [AZIONE_DOMINIO, azione] }) === 0) fai();
  };

  const testEmailMutation = useMutation({
    mutationKey: [AZIONE_DOMINIO, "prova"],
    meta: ERRORE_DETTO_QUI,
    // Solo campagne: i messaggi di servizio non escono dal dominio aziendale (07/11/2026).
    mutationFn: async (input: { to: string }) => {
      // company_id: la prova parte dal mittente di QUESTA azienda, come le
      // email vere. Senza, partiva da quello della piattaforma, che per il
      // marketing Elastic rifiuta: la prova falliva anche col dominio verificato.
      const { data: resp, error } = await supabase.functions.invoke("send-test-email", {
        body: {
          testMode: true,
          company_id: companyId,
          to: input.to,
          stream: "marketing",
          subject: `[TEST] Email di verifica · ${data?.domain?.domain ?? "EdiliziaInCloud"}`,
          html: `<html><body style="font-family:system-ui,sans-serif;padding:24px;background:#f8fafc;">
            <div style="max-width:540px;margin:0 auto;background:white;padding:24px;border-radius:12px;border:1px solid #e2e8f0;">
              <h2 style="color:#0f172a;margin:0 0 12px 0;">✅ Email di prova riuscita</h2>
              <p style="color:#334155;line-height:1.6;">
                Questa è una email di prova delle campagne.
                Il mittente che vedi è quello da cui partono le campagne della tua azienda.
              </p>
              <p style="color:#334155;line-height:1.6;">
                Se ricevi questa email l'invio funziona e le prossime campagne dell'azienda partiranno regolarmente.
              </p>
              ${!data?.domain ? `<p style="color:#64748b;font-size:13px;background:#f1f5f9;padding:12px;border-radius:8px;margin-top:16px;">💡 Con un dominio tuo il mittente delle campagne è il tuo e finiscono meno spesso in spam: lo registri in <strong>Impostazioni → Dominio email</strong>.</p>` : ""}
              <p style="color:#64748b;font-size:12px;margin-top:24px;">
                Inviata il ${new Date().toLocaleString("it-IT")} · EdiliziaInCloud
              </p>
            </div>
          </body></html>`,
        },
      });
      // Il motivo vero (destinatario non ammesso, mittente rifiutato…) sta nel body.
      if (error) throw new Error(await edgeErrorMessage(error, "Errore invio email di test"));
      return resp;
    },
    onSuccess: () => {
      toast.success(t("Email di prova inviata a {testEmailTo}. Controlla la casella (anche lo spam).", { testEmailTo: String(testEmailTo ?? "") }));
      setTestDialogOpen(false);
    },
    onError: (err: unknown) => {
      registraErrore(err, "prova");
      const msg = err instanceof Error ? err.message : t("Errore invio email di test");
      toast.error(msg);
    },
  });

  const addMutation = useMutation({
    mutationKey: [AZIONE_DOMINIO, "aggiungi"],
    meta: ERRORE_DETTO_QUI,
    // Il nome e la parte prima della @ non si mandano: add_domain non li ha
    // mai salvati. Si scelgono in Preferenze email e valgono per ogni dominio.
    mutationFn: async (params: { domain: string }) => {
      const { data: resp, error } = await supabase.functions.invoke("manage-email-domain", {
        body: { action: "add_domain", company_id: companyId, domain: params.domain },
      });
      if (error) throw new Error(await edgeErrorMessage(error, "Errore durante l'aggiunta del dominio"));
      return normalizeDomainResponse(resp);
    },
    onSuccess: (resp) => {
      toast.success(t("Dominio registrato. Ora copia le righe nel pannello del dominio."));
      setDominioScelto(resp.domain?.domain ?? null);
      setAggiungeUnAltro(false);
      setInputDomain("");
      qc.invalidateQueries({ queryKey: ["company-email-domain", companyId] });
    },
    // L'errore sta sotto il campo (addMutation.error), con quello che si è scritto ancora lì.
    onError: (err: unknown) => registraErrore(err, "aggiungi"),
  });

  const verifyMutation = useMutation({
    mutationKey: [AZIONE_DOMINIO, "controlla"],
    meta: ERRORE_DETTO_QUI,
    mutationFn: async (currentDomain: string) => {
      const { data: resp, error } = await supabase.functions.invoke("manage-email-domain", {
        body: { action: "verify_domain", company_id: companyId, domain: currentDomain },
      });
      if (error) throw new Error(await edgeErrorMessage(error, t("Errore durante la verifica")));
      return normalizeDomainResponse(resp);
    },
    onSuccess: (resp) => {
      const d = resp.domain;
      const marketingOk = Boolean(d?.ee_spf_verified && d?.ee_dkim_verified);
      // Si dice solo quello che la verifica ha cambiato davvero: da dove
      // escono le campagne lo mostra la casella, dopo il ricaricamento.
      const collegati = resp.collegati ?? [];
      if (collegati.includes("marketing")) {
        toast.success(t("Da adesso le campagne escono dal tuo dominio."));
      } else if (marketingOk && d?.is_active && !resp.providerErrors?.elastic_email) {
        toast.success(t("Dominio verificato: le campagne possono partire dal tuo dominio."));
      }
      // Se manca ancora qualcosa lo dice la riga accanto al pulsante (esitoControllo), che non sparisce.
      qc.invalidateQueries({ queryKey: ["company-email-domain", companyId] });
    },
    onError: (err: unknown) => registraErrore(err, "controlla"),
  });

  const removeMutation = useMutation({
    mutationKey: [AZIONE_DOMINIO, "rimuovi"],
    meta: ERRORE_DETTO_QUI,
    mutationFn: async () => {
      // BUGFIX: anche remove_domain richiede il dominio nel body.
      const currentDomain = data?.domain?.domain;
      if (!currentDomain) throw new Error(t("Non c'è nessun dominio da rimuovere"));
      const { data: resp, error } = await supabase.functions.invoke("manage-email-domain", {
        body: { action: "remove_domain", company_id: companyId, domain: currentDomain },
      });
      if (error) throw new Error(await edgeErrorMessage(error, t("Errore durante la rimozione")));
      return resp;
    },
    onSuccess: () => {
      toast.success(t("Dominio rimosso"));
      setDominioScelto(null);
      qc.invalidateQueries({ queryKey: ["company-email-domain", companyId] });
    },
    onError: (err: unknown) => {
      registraErrore(err, "rimuovi");
      const msg = err instanceof Error ? err.message : t("Errore durante la rimozione");
      toast.error(msg);
    },
  });

  if (!companyId) {
    return (
      <Alert variant="destructive">
        <AlertTriangle className="h-4 w-4" />
        <AlertDescription>{t("Seleziona un'azienda per registrare un dominio email.")}</AlertDescription>
      </Alert>
    );
  }

  if (isLoading) {
    return (
      <div className="space-y-4" role="status" aria-label={t("Caricamento…")}>
        <Skeleton className="h-24 w-full rounded-lg" />
        <Skeleton className="h-40 w-full rounded-lg" />
      </div>
    );
  }

  if (isError && !risposta) {
    return (
      <Alert variant="destructive" role="alert">
        <AlertTriangle className="h-4 w-4" />
        <AlertDescription>
          <p>{t("Dominio email non caricato")}</p>
          <p>{erroreLettura instanceof Error ? erroreLettura.message : t("Riprova fra poco.")}</p>
          <Button variant="outline" className="mt-3" disabled={isFetching} onClick={() => void refetch()}>{t("Riprova")}</Button>
        </AlertDescription>
      </Alert>
    );
  }

  const domain = data?.domain;
  const records = data?.dnsRecords ?? [];

  const mittenteCampagne = mittenti?.marketing?.from;
  const avvisoConsulta = !puoModificare && (
    <AvvisoSolaLettura>
      {t("Stai solo consultando: per registrare o cambiare il dominio serve il permesso «Email Marketing» (o essere amministratore).")}
    </AvvisoSolaLettura>
  );
  const pulsanteProva = (
    <Button variant="outline" size="sm" className="max-sm:h-11" data-guide-id="integrazioni-dominio-prova" onClick={apriTest}>
      <Send className="mr-1.5 h-3.5 w-3.5" />
      {t("Invia una prova")}
    </Button>
  );
  const pulsanteMittente = (
    <Button variant="outline" size="sm" className="max-sm:h-11 max-sm:flex-1" asChild>
      <Link data-guide-id="integrazioni-dominio-mittente" to={percorsoPreferenze}>{t("Mittente e aspetto")}</Link>
    </Button>
  );
  const finestraProva = (
    <DialogProvaEmail
      open={testDialogOpen}
      onOpenChange={setTestDialogOpen}
      to={testEmailTo}
      onToChange={setTestEmailTo}
      mittente={mittenteCampagne}
      inCorso={testEmailMutation.isPending}
      onInvia={() => seLibero("prova", () => testEmailMutation.mutate({ to: testEmailTo.trim() }))}
    />
  );

  // ── Nessun dominio, oppure se ne aggiunge un altro ───────────────────────
  if (!domain) {
    const scritto = inputDomain.trim() !== "";
    const pulito = pulisciDominio(inputDomain);
    const gratuito = eDominioGratuito(pulito) || eDominioPec(pulito);
    const giaPresente = tuttiIDomini.some((d) => d.domain.domain === pulito);
    const domainValid = dominioValido(pulito) && !gratuito && !giaPresente;
    const problema = gratuito
      ? t("{dominio} non è un dominio tuo: serve quello della tua azienda, per esempio tuaazienda.it", { dominio: pulito })
      : giaPresente
        ? t("Questo dominio c'è già.")
        : addMutation.error instanceof Error
          ? addMutation.error.message
          : null;

    return (
      <div className="space-y-4">
        {avvisoConsulta}
        {!aggiungeUnAltro && (
          <SchedaCollegamento
            icona={<Mail className="h-5 w-5 text-slate-600" />}
            titolo={t("Le email funzionano già.")}
            descrizione={mittenteCampagne
              ? <>{t("Le campagne partono come")} <span className="font-medium text-foreground">{mittenteCampagne}</span></>
              : t("Le campagne partono dall'indirizzo di EdiliziaInCloud.")}
            azione={<>{pulsanteProva}{pulsanteMittente}</>}
          />
        )}

        <Card className="p-4 sm:p-5">
          <form
            className="grid gap-x-10 gap-y-4 lg:grid-cols-2 lg:items-center"
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              if (puoModificare && domainValid) seLibero("aggiungi", () => addMutation.mutate({ domain: pulito }));
            }}
          >
            <div>
              <h3 className="text-base font-semibold leading-6">
                {aggiungeUnAltro ? t("Aggiungi un altro dominio") : t("Usa il tuo dominio (facoltativo)")}
              </h3>
              <p className="mt-0.5 text-sm text-muted-foreground">
                {aggiungeUnAltro
                  ? t("Quelli già collegati restano come sono.")
                  : t("Il cliente vede il tuo indirizzo e le email finiscono meno spesso nello spam.")}
                {" "}
                {t("Ti daremo due righe da copiare nel sito dove hai comprato il dominio (Aruba, Register.it…).")}
              </p>
            </div>
            <div className="space-y-2">
              <Label htmlFor="domain">{t("Il tuo dominio")}</Label>
              <div className="flex flex-wrap gap-2">
                <Input
                  data-guide-id="integrazioni-dominio-nome"
                  id="domain"
                  className="min-w-0 flex-1 basis-52 max-sm:h-11"
                  placeholder="tuaazienda.it"
                  autoFocus={aggiungeUnAltro}
                  inputMode="url"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  value={inputDomain}
                  onChange={(e) => {
                    setInputDomain(e.target.value);
                    if (addMutation.isError) addMutation.reset();
                  }}
                  disabled={!puoModificare}
                  // Non «disabled» mentre si aspetta: farebbe uscire il cursore dal campo, e dopo un errore si riprova da lì.
                  readOnly={addMutation.isPending}
                  aria-invalid={Boolean(problema)}
                  aria-describedby="domain-aiuto"
                />
                <div className="flex gap-2 max-sm:w-full max-sm:[&>button]:h-11 max-sm:[&>button]:flex-1">
                  {aggiungeUnAltro && (
                    <Button
                      type="button"
                      variant="outline"
                      disabled={addMutation.isPending}
                      onClick={() => {
                        setHaAnnullato(true);
                        setAggiungeUnAltro(false);
                        setInputDomain("");
                        addMutation.reset();
                      }}
                    >
                      {t("Annulla")}
                    </Button>
                  )}
                  <Button data-guide-id="integrazioni-dominio-continua" type="submit" disabled={!puoModificare || !domainValid || addMutation.isPending}>
                    {addMutation.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                    {t("Continua")}
                  </Button>
                </div>
              </div>
              <div id="domain-aiuto" className="break-words text-xs text-muted-foreground">
                <p role="alert" className="text-destructive">{problema}</p>
                {!problema && (domainValid
                  ? aggiungeUnAltro
                    // Il mittente già scelto non cambia da solo (canaliDaCollegare).
                    ? <p>{t("Quando è attivo, per usarlo sceglilo in «Mittente e aspetto».")}</p>
                    : <p>{t("Le campagne partiranno da")} <span className="font-medium text-foreground">{prefisso}@{pulito}</span></p>
                  : <p>{scritto ? t("Scrivi un dominio valido, per esempio azienda.it") : t("È l'indirizzo del tuo sito, senza www.")}</p>)}
              </div>
            </div>
          </form>
        </Card>
        {finestraProva}
      </div>
    );
  }

  // ── Dominio registrato: a che punto è, e le righe che mancano ────────────
  // Contano solo le righe che servono: con le facoltative un dominio pronto restava a «2/4».
  const righe = records.filter((r) => !etichettaRecord(r.purpose).facoltativo);
  const facoltative = records.filter((r) => etichettaRecord(r.purpose).facoltativo);
  const aPosto = righe.filter((r) => r.verified).length;
  // Da dove escono le campagne rispetto a questo dominio: «Attivo» solo quando escono davvero da qui.
  const campagneOk = campagneVerificate(domain);
  const provenienzaCampagne = provenienzaCanale(domain, "marketing", mittenti?.marketing);
  const campagneDaQui = provenienzaCampagne === "dal_dominio";
  const completo = campagneOk && domain.is_active;
  const stato: { tono: TonoStato; testo: string } = !completo
    ? { tono: "attenzione", testo: righe.length ? t("{fatte} di {tutte} righe a posto", { fatte: String(aPosto), tutte: String(righe.length) }) : t("Da completare") }
    // Senza `mittenti` (funzione vecchia) si sa solo che il dominio è acceso.
    : campagneDaQui || !mittenti?.marketing
      ? { tono: "attivo", testo: t("Attivo") }
      : { tono: "spento", testo: t("Pronto, non in uso") };
  const righeVisibili = !completo || mostraRighe;

  // L'ultimo «Controlla adesso» su QUESTO dominio, se non è bastato: resta scritto accanto al pulsante.
  const controllato = verifyMutation.variables === domain.domain ? verifyMutation : null;
  const erroreControllo = controllato?.error instanceof Error
    ? controllato.error.message
    // Non sono le righe: è il controllo che non è riuscito. Prima si aspettavano 48 ore per niente.
    : controllato?.data?.providerErrors?.elastic_email
      ? t("Il controllo del dominio per le campagne non è riuscito: {elastic_email}", { elastic_email: String(controllato.data.providerErrors.elastic_email) })
      : null;
  const inControllo = verifyMutation.isPending && verifyMutation.variables === domain.domain;
  const esitoControllo = verifyMutation.isPending
    ? null
    : erroreControllo ?? (!completo && controllato?.isSuccess ? t("Controllato: manca ancora qualcosa. Guarda le righe in attesa e riprova più tardi.") : null);

  return (
    <div className="space-y-4 [&_h3]:[overflow-wrap:anywhere]">
      {avvisoConsulta}
      {tuttiIDomini.length > 1 && (
        <div className="flex flex-wrap gap-2" role="group" data-guide-id="integrazioni-dominio-elenco" aria-label={t("I tuoi domini")}>
          {tuttiIDomini.map((d) => (
            <Button
              key={d.domain.id}
              size="sm"
              variant={d.domain.domain === domain.domain ? "scelta" : "outline"}
              aria-pressed={d.domain.domain === domain.domain}
              className="h-auto min-h-9 max-w-full whitespace-normal break-all py-1.5 text-left max-sm:min-h-11"
              onClick={() => {
                setDominioScelto(d.domain.domain);
                setMostraRighe(false);
                setMostraAltriRecord(false);
              }}
            >
              {d.domain.domain}
            </Button>
          ))}
        </div>
      )}

      <SchedaCollegamento
        icona={<Globe className="h-5 w-5 text-slate-600" />}
        titolo={domain.domain}
        stato={<EtichettaStato tono={stato.tono}>{stato.testo}</EtichettaStato>}
        descrizione={mittenti?.marketing ? (
          <>
            {campagneDaQui ? t("Le campagne partono come") : t("Per ora le campagne partono come")}{" "}
            <span className="font-medium text-foreground">{mittenti.marketing.from}</span>
            {!campagneDaQui && <>. {notaDelCanale(provenienzaCampagne)}</>}
          </>
        ) : completo ? t("Il dominio è pronto per le campagne.") : t("Per accenderlo servono le righe qui sotto.")}
        azione={
          <>
            {completo && pulsanteProva}
            {pulsanteMittente}
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-11 w-11 p-0 max-sm:!flex-none sm:h-9 sm:w-9"
                  disabled={!puoModificare || removeMutation.isPending}
                  data-guide-id="integrazioni-dominio-rimuovi"
                  aria-label={t("Rimuovi il dominio {domain}", { domain: domain.domain })}
                  title={t("Rimuovi il dominio")}
                >
                  {removeMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle data-guide-id="integrazioni-dominio-avviso">{t("Rimuovere il dominio?")}</AlertDialogTitle>
                  <AlertDialogDescription>
                    {!mittenti?.marketing
                      ? t("Le campagne non partiranno più da questo dominio. Potrai registrarlo di nuovo quando vuoi.")
                      : campagneDaQui
                      ? t("Le campagne torneranno a partire dal dominio della piattaforma. Potrai registrarlo di nuovo quando vuoi.")
                      : t("Le campagne continuano a partire come adesso. Potrai registrarlo di nuovo quando vuoi.")}
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>{t("Annulla")}</AlertDialogCancel>
                  <AlertDialogAction onClick={() => seLibero("rimuovi", () => removeMutation.mutate())}>{t("Rimuovi")}</AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          </>
        }
      />

      {righeVisibili && (
        <Card className="p-4 sm:p-5">
          <h3 className="text-base font-semibold leading-6">
            {completo ? t("Le righe del dominio") : t("Copia queste righe nel sito dove hai comprato il dominio")}
          </h3>
          <p className="mt-0.5 text-sm text-muted-foreground">
            {completo
              ? t("Non toglierle dal pannello del dominio: servono per spedire.")
              : t("Poi torna qui e premi «Controlla adesso». Per attivarsi possono servire da pochi minuti a 48 ore.")}
          </p>
          {!completo && <div data-guide-id="integrazioni-dominio-provider" className="mt-3"><ProviderGuideAccordion /></div>}

          <ul data-guide-id="integrazioni-dominio-record" className="mt-4 divide-y border-t pt-4">
            {righe.map((r) => <DnsRow key={`${domain.id}-${r.type}-${r.host}`} record={r} dominio={domain.domain} />)}
            {mostraAltriRecord && facoltative.map((r) => (
              <DnsRow key={`${domain.id}-${r.type}-${r.host}`} record={r} dominio={domain.domain} />
            ))}
          </ul>
          {facoltative.length > 0 && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              aria-expanded={mostraAltriRecord}
              className="-ml-3 mt-2 text-muted-foreground max-sm:h-11"
              data-guide-id="integrazioni-dominio-opzionali"
              onClick={() => setMostraAltriRecord((v) => !v)}
            >
              {mostraAltriRecord ? t("Nascondi le righe facoltative") : t("Mostra anche le righe facoltative")}
            </Button>
          )}

          <div className="mt-3 flex flex-wrap items-center justify-end gap-3 border-t pt-4">
            <p role="status" className={cn("min-w-0 flex-1 basis-60 text-sm", erroreControllo ? "text-destructive" : "text-muted-foreground", !esitoControllo && "max-sm:sr-only")}>
              {esitoControllo}
            </p>
            <Button
              className="max-sm:h-11 max-sm:w-full"
              variant={completo ? "outline" : "default"}
              data-guide-id="integrazioni-dominio-verifica"
              onClick={() => seLibero("controlla", () => verifyMutation.mutate(domain.domain))}
              disabled={!puoModificare || verifyMutation.isPending}
            >
              {inControllo && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {inControllo ? t("Controllo…") : t("Controlla adesso")}
            </Button>
          </div>
        </Card>
      )}

      <div className="flex flex-wrap gap-x-2">
        {completo && records.length > 0 && (
          <Button variant="ghost" size="sm" data-guide-id="integrazioni-dominio-vedi-dns" aria-expanded={mostraRighe} className="text-muted-foreground max-sm:h-11" onClick={() => setMostraRighe((v) => !v)}>
            <ChevronDown aria-hidden="true" className={cn("mr-1.5 h-4 w-4 transition-transform", mostraRighe && "rotate-180")} />
            {mostraRighe ? t("Nascondi le righe del dominio") : t("Vedi le righe del dominio")}
          </Button>
        )}
        <Button variant="ghost" size="sm" className="text-muted-foreground max-sm:h-11" autoFocus={haAnnullato} data-guide-id="integrazioni-dominio-aggiungi" onClick={() => setAggiungeUnAltro(true)} disabled={!puoModificare}>
          <Plus className="mr-1.5 h-4 w-4" />
          {t("Aggiungi un altro dominio")}
        </Button>
      </div>
      {finestraProva}
    </div>
  );
}
