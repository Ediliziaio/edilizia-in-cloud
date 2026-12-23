/**
 * Autenticazione dei domini delle caselle collegate (SPF / DKIM / DMARC).
 *
 * Nel popup della scheda «Caselle email» in Integrazioni, sezione «Dominio»:
 * controllo AUTOMATICO al primo accesso alla pagina (poi in cache 6 ore) su
 * OGNI dominio collegato, non su richiesta. Dice tre cose per record:
 * configurato, mancante, o presente-ma-sbagliato — e per gli sbagliati elenca
 * il perché e il record da mettere.
 *
 * Dal 05/10/2026 salta i domini delle caselle gratuite (gmail.com, libero.it…):
 * i loro record li gestisce il fornitore, e chiedere di aggiungerne uno su
 * gmail.com non aveva senso. I domini PEC si mostrano ma non contano come
 * «da sistemare»: anche lì i record sono del gestore.
 */
import { useMemo } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import { PLATFORM_ADMIN_COMPANY_ID } from "@/lib/adminConstants";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { ShieldCheck, ShieldAlert, ShieldX, RefreshCw, Copy } from "lucide-react";
import { useCaselleDelTeam } from "./CompanyEmailsOverview";
import { eDominioGratuito } from "@/lib/email/dominiGratuiti";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

type Stato = "ok" | "assente" | "errato" | "debole";
interface RecordSuggerito { tipo: string; host: string; valore: string; nota: string }
export interface EsitoDominio {
  dominio: string;
  provider_label: string;
  pec: boolean;
  caselle: string[];
  stati: { spf: Stato; dkim: Stato; dmarc: Stato };
  mx_ok?: boolean;
  punteggio?: number;
  rischio_spam?: "basso" | "medio" | "alto";
  problemi: string[];
  suggeriti: { spf: RecordSuggerito | null; dkim: RecordSuggerito | null; dmarc: RecordSuggerito | null };
}

const VERDE = "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300";
const GIALLO = "border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-300";
const ROSSO = "border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300";

const STILE: Record<Stato, { label: string; classe: string; Icona: typeof ShieldCheck }> = {
  ok:      { label: "Configurato",   classe: VERDE,  Icona: ShieldCheck },
  debole:  { label: "Da rafforzare", classe: GIALLO, Icona: ShieldAlert },
  errato:  { label: "Da correggere", classe: ROSSO,  Icona: ShieldX },
  assente: { label: "Mancante",      classe: ROSSO,  Icona: ShieldX },
};

const RISCHIO: Record<"basso" | "medio" | "alto", string> = { basso: VERDE, medio: GIALLO, alto: ROSSO };

/** Un dominio aziendale con record da sistemare (i PEC no: li gestisce il gestore). */
export function dominioDaSistemare(d: EsitoDominio): boolean {
  return d.problemi.length > 0 && !d.pec;
}

/**
 * L'esito del controllo, già senza i domini delle caselle gratuite. Usato dal
 * popup e dalla pagina (stato della scheda, riquadro «Da sistemare»): stessa
 * chiave, una sola chiamata.
 *
 * La funzione guarda tutte le caselle che l'utente può leggere, anche le proprie collegate in un'altra azienda: a chi
 * vede l'elenco dell'azienda si mostrano solo i domini delle caselle di quell'elenco. Nell'area superadmin guarda le
 * caselle di tutto il team della piattaforma.
 */
export function useAutenticazioneDomini(abilitato = true) {
  const qc = useQueryClient();
  const { effectiveCompany } = useAuth();
  const piattaforma = effectiveCompany?.id === PLATFORM_ADMIN_COMPANY_ID;
  const query = useQuery({
    queryKey: ["email-domain-auth", piattaforma],
    enabled: abilitato,
    staleTime: 6 * 60 * 60 * 1000,
    retry: 1,
    queryFn: async () => {
      const { data, error } = await supabase.functions.invoke("email-ai-deliverability", { body: piattaforma ? { all: true, piattaforma: true } : { all: true } });
      // Nessuna casella collegata → la edge risponde 400 "domain_richiesto":
      // non è un errore, è "niente da controllare".
      const ctx = (error as { context?: Response } | null)?.context;
      if (error && ctx?.status === 400) return [] as EsitoDominio[];
      if (error) throw error;
      if (data?.error === "domain_richiesto") return [] as EsitoDominio[];
      if (data?.error) throw new Error(data.reason ?? data.error);
      return (data?.domini ?? []) as EsitoDominio[];
    },
  });
  const { isAdmin, isLoading: caselleInLettura, isError: caselleIllegibili, righe } = useCaselleDelTeam();
  const divisi = useMemo(() => {
    const mie = new Set(righe.map((r) => r.email_address.toLowerCase()));
    const tutti = (query.data ?? []).filter(
      (d) => !isAdmin || caselleIllegibili || (!caselleInLettura && d.caselle.some((c) => mie.has(c.toLowerCase()))),
    );
    const domini = tutti.filter((d) => !eDominioGratuito(d.dominio));
    return {
      domini,
      gratuiti: tutti.filter((d) => eDominioGratuito(d.dominio)).map((d) => d.dominio),
      daSistemare: domini.filter(dominioDaSistemare),
    };
  }, [query.data, isAdmin, caselleInLettura, caselleIllegibili, righe]);
  return {
    isLoading: query.isLoading,
    isError: query.isError,
    isFetching: query.isFetching,
    ...divisi,
    ricontrolla: () => qc.invalidateQueries({ queryKey: ["email-domain-auth"] }),
  };
}

function Semaforo({ nome, stato, descr }: { nome: string; stato: Stato; descr: string }) {
  const t = useT();
  const s = STILE[stato];
  return (
    <div className="flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5">
      <div className="min-w-0">
        <span className="text-xs font-semibold">{nome}</span>
        <span className="ml-2 text-[11px] text-muted-foreground">{descr}</span>
      </div>
      <Badge variant="outline" className={`shrink-0 gap-1 text-[10px] ${s.classe}`}>
        <s.Icona className="h-3 w-3" /> {t(s.label)}
      </Badge>
    </div>
  );
}

function RecordDaMettere({ r }: { r: RecordSuggerito }) {
  const t = useT();
  return (
    <div className="rounded-md border border-amber-200 bg-amber-50/60 p-2.5 text-xs dark:border-amber-900 dark:bg-amber-950/20">
      <div className="mb-1 flex flex-wrap items-center gap-2 font-mono text-[11px]">
        <span className="rounded bg-background px-1.5 py-0.5">{r.tipo}</span>
        <span className="text-muted-foreground">{t("host:")}</span> <b>{r.host}</b>
      </div>
      <div className="flex items-start gap-2">
        <code className="flex-1 break-all rounded bg-background px-2 py-1 text-[11px]">{r.valore}</code>
        <Button size="icon" variant="ghost" className="h-6 w-6 shrink-0" aria-label={t("Copia")}
          onClick={() => { navigator.clipboard?.writeText(r.valore); toast.success(t("Copiato")); }}>
          <Copy className="h-3.5 w-3.5" />
        </Button>
      </div>
      <p className="mt-1 text-[11px] text-amber-800 dark:text-amber-300">{r.nota}</p>
    </div>
  );
}

/** Il controllo dei domini, senza cornice: sta nel popup «Caselle email». */
export function AutenticazioneDomini() {
  const t = useT();
  const { domini, gratuiti, daSistemare, isLoading, isError, isFetching, ricontrolla } = useAutenticazioneDomini();

  return (
    <div className="space-y-3">
      <div className="flex items-start justify-between gap-3">
        <p className="text-xs text-muted-foreground">
          {t("Controllo automatico sui domini delle caselle collegate: se questi record mancano o sono sbagliati, le tue email possono finire in spam o essere falsificate. Questo controllo riguarda le caselle collegate, non il dominio mittente delle email inviate dalla piattaforma, configurato in Dominio Email.")}
        </p>
        <Button size="sm" variant="outline" className="h-8 gap-1 shrink-0" disabled={isFetching} onClick={ricontrolla}>
          <RefreshCw className={`h-3.5 w-3.5 ${isFetching ? "animate-spin" : ""}`} /> {t("Ricontrolla")}
        </Button>
      </div>
      {isLoading ? (
        <Skeleton className="h-24 w-full" />
      ) : isError ? (
        <p className="text-sm text-rose-600">{t("Controllo non riuscito: riprova tra poco.")}</p>
      ) : domini.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("Nessun dominio aziendale da controllare.")}</p>
      ) : (
        <>
          {daSistemare.length > 0 && (
            <div className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-sm ${ROSSO}`}>
              <ShieldAlert className="h-4 w-4 shrink-0" />
              {daSistemare.length === 1
                ? t("1 dominio ha problemi di autenticazione: qui sotto cosa sistemare.")
                : t("{n} domini hanno problemi di autenticazione: qui sotto cosa sistemare.", { n: daSistemare.length })}
            </div>
          )}
          {domini.map((d) => (
            <div key={d.dominio} className="rounded-xl border p-3 space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                {typeof d.punteggio === "number" && (
                  <div
                    className={`flex h-11 w-11 shrink-0 flex-col items-center justify-center rounded-lg border text-center ${RISCHIO[d.rischio_spam ?? "alto"]}`}
                    title={t("Punteggio autenticazione: SPF 35, DKIM 30, DMARC 20, MX 15")}
                  >
                    <span className="text-sm font-bold leading-none tabular-nums">{d.punteggio}</span>
                    <span className="text-[9px] leading-none">/100</span>
                  </div>
                )}
                <span className="font-mono text-sm font-semibold">{d.dominio}</span>
                <Badge variant="outline" className="text-[10px]">{d.provider_label}</Badge>
                {d.rischio_spam && (
                  <Badge variant="outline" className={`text-[10px] ${RISCHIO[d.rischio_spam]}`}>{t("Rischio spam {rischio_spam}", { rischio_spam: String(d.rischio_spam ?? "") })}</Badge>
                )}
                {d.pec && <Badge variant="outline" className="text-[10px] border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-900 dark:bg-blue-950/40 dark:text-blue-300">{t("PEC: record gestiti dal gestore")}</Badge>}
                <span className="ml-auto text-[11px] text-muted-foreground truncate">{d.caselle.join(", ")}</span>
              </div>
              <div className="grid gap-1.5 sm:grid-cols-2">
                <Semaforo nome="MX" stato={d.mx_ok === false ? "assente" : "ok"} descr={t("il dominio riceve posta")} />
                <Semaforo nome="SPF" stato={d.stati.spf} descr={t("chi può spedire per te")} />
                <Semaforo nome="DKIM" stato={d.stati.dkim} descr={t("firma anti-falsificazione")} />
                <Semaforo nome="DMARC" stato={d.stati.dmarc} descr={t("cosa fare se ti falsificano")} />
              </div>
              {d.problemi.length > 0 && (
                <ul className="list-disc space-y-0.5 pl-5 text-xs text-foreground/80">
                  {d.problemi.map((p, i) => <li key={i}>{p}</li>)}
                </ul>
              )}
              {(d.suggeriti.spf || d.suggeriti.dkim || d.suggeriti.dmarc) && (
                <div className="space-y-1.5">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{t("Record da mettere nel DNS del dominio")}</p>
                  {d.suggeriti.spf && <RecordDaMettere r={d.suggeriti.spf} />}
                  {d.suggeriti.dkim && <RecordDaMettere r={d.suggeriti.dkim} />}
                  {d.suggeriti.dmarc && <RecordDaMettere r={d.suggeriti.dmarc} />}
                </div>
              )}
            </div>
          ))}
        </>
      )}
      {gratuiti.length > 0 && (
        <p className="text-xs text-muted-foreground">
          {gratuiti.length === 1
            ? t("{domini}: è il dominio del fornitore di posta, che ne gestisce già i record. Non devi fare niente.", { domini: gratuiti.join(", ") })
            : t("{domini}: sono i domini del fornitore di posta, che ne gestisce già i record. Non devi fare niente.", { domini: gratuiti.join(", ") })}
        </p>
      )}
    </div>
  );
}
