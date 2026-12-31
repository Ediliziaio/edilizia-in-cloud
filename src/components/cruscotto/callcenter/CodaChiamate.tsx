/**
 * «Da chiamare adesso»: un elenco solo, dal più urgente, con il motivo e il numero pronto da comporre
 * (23/12/2026). Prima erano quattro elenchi da cinquanta righe, uno sotto l'altro.
 */
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { useState, useRef } from "react";
import { Link } from "react-router-dom";
import { format, isToday, parseISO } from "date-fns";
import { CalendarPlus, Phone, PhoneCall } from "lucide-react";
import { Attesa, DaGuardare, DatoNonLetto, Pannello, Vuoto } from "@/components/dashboard/PezziCruscotti";
import { CALL_OUTCOMES, LogCallButton } from "@/components/marketing/LogCallButton";
import { tempo } from "@/components/marketing/dashboard/PercorsoLead";
import { fmt } from "@/components/marketing/dashboard/utils";
import { Button } from "@/components/ui/button";
import { useIsMobile } from "@/hooks/use-mobile";
import type { CategoriaCoda, CodaCallCenter, NumeriCallCenter, RigaCoda } from "@/hooks/useCallCenterDashboard";
import { dateFnsCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import { TINTA_DI } from "@/lib/cruscotto/tinte";
import type { Traduttore } from "@/lib/campo/lingua/traduttore";
import { DI_NESSUNO } from "@/lib/marketing/presetContatti";

const GRUPPI: ReadonlyArray<{ id: CategoriaCoda; nome: string; spiega: string }> = [
  { id: "richiamo", nome: "Richiami", spiega: "Scaduti o fissati per oggi" },
  { id: "nuovo", nome: "Lead nuovi", spiega: "Mai chiamati, arrivati negli ultimi 30 giorni" },
  { id: "ritentare", nome: "Da ritentare", spiega: "Non hanno risposto: ultimo tentativo da almeno 4 ore" },
  { id: "arretrato", nome: "Arretrato", spiega: "Mai chiamati, arrivati da più di 30 giorni" },
];

export const nomeInCoda = (r: Pick<RigaCoda, "nome" | "azienda" | "telefono">) => r.nome || r.azienda || r.telefono;

/** Le fasi che dicono da sole perché si chiama. Le altre si leggono fermandosi col mouse. */
const FASE_CHE_SPIEGA = /(ri|da )fissare/i;

/** Perché chiamarlo, in una riga: il motivo, i tentativi già fatti, da dove arriva. */
function motivo(r: RigaCoda, t: Traduttore, conFase: boolean): string {
  const giorno = (d: string) => format(parseISO(d), "d MMM", { locale: dateFnsCampo() });
  const esito = CALL_OUTCOMES.find((o) => o.value === r.ultimo_esito)?.label ?? "Non risposto";
  const oreFa = (Date.now() - parseISO(r.arrivato_il).getTime()) / 3_600_000;
  const daQuanto = oreFa < 24 ? tempo(oreFa) : t(oreFa < 48 ? "{n} g" : "{n} gg", { n: Math.floor(oreFa / 24) });
  const perche: Record<CategoriaCoda, () => string> = {
    richiamo: () => (!r.richiamo_il ? t("Da richiamare") : isToday(parseISO(r.richiamo_il)) ? t("Da richiamare oggi") : t("Da richiamare dal {data}", { data: giorno(r.richiamo_il) })),
    nuovo: () => t("Nuovo, arrivato {tempo} fa", { tempo: daQuanto }),
    ritentare: () => (r.ultima_chiamata_at ? t("{esito} il {data}", { esito: t(esito), data: giorno(r.ultima_chiamata_at) }) : t(esito)),
    arretrato: () => t("Mai chiamato, arrivato il {data}", { data: giorno(r.arrivato_il) }),
  };
  return [
    perche[r.categoria](),
    r.tentativi > 0 ? t(r.tentativi === 1 ? "{n} tentativo" : "{n} tentativi", { n: r.tentativi }) : r.fonte,
    (conFase || FASE_CHE_SPIEGA.test(r.fase ?? "")) && r.fase,
  ].filter(Boolean).join(" · ");
}

export function CodaChiamate({ filtro, coda, attesa, oggi, operatori, companyId, userId, apreIContatti, registra, diNessuno, onFissa, onRegistrata }: {
  filtro?: string | null;
  coda: CodaCallCenter | undefined;
  attesa: boolean;
  /** Quanto si è già chiamato oggi. */
  oggi: NumeriCallCenter | undefined;
  /** I nomi, per dire di chi è ogni contatto quando la lista è di più persone. */
  operatori: ReadonlyMap<string, string>;
  companyId: string;
  userId: string | undefined;
  apreIContatti: boolean;
  /** Falso per chi può solo guardare: il database rifiuterebbe la chiamata e l'appuntamento. */
  registra: boolean;
  /** Lead nuovi senza commerciale né operatore. */
  diNessuno: number;
  onFissa: (r: RigaCoda) => void;
  onRegistrata: () => void;
}) {
  const t = useT();
  const telefono = useIsMobile();
  const [scelta, setScelta] = useState<string | null>(null);
  const [tutte, setTutte] = useState(false);

  const [presa, setPresa] = useState<RigaCoda | null>(null);
  const pending = useRef(false);
  async function prenota(r: RigaCoda, release=false) {
    const {data,error} = await supabase.rpc("centralino_prendi" as never, {
      p_company:companyId,p_contact:r.contact_id,p_operator:filtro ?? null,p_phone:r.telefono,p_release:release
    } as never);
    if(error) throw error;
    return Boolean(data);
  }
  async function libera(r: RigaCoda) {
    setPresa(null);
    try { await prenota(r,true); }
    catch { toast.warning(t("La prenotazione scadrà automaticamente entro 15 minuti.")); }
    onRegistrata();
  }
  async function chiama(r: RigaCoda) {
    if(pending.current || presa || !registra) return;
    const numero = r.telefono.replace(/[\s()./-]/g,"");
    if(!/^\+?\d{5,15}$/.test(numero)) return toast.error(t("Verifica il numero nella scheda."));
    pending.current = true;
    try {
      if(!await prenota(r)) {
        toast.warning(t("Contatto già preso o uscito dalla coda. Lista aggiornata."));
        onRegistrata();
        return;
      }
      setPresa(r);
      window.location.assign("tel:"+numero);
    } catch {toast.error(t("Verifica o composizione non riuscita. Riprova."));}
    finally {pending.current=false;}
  }

  const quanti = (id: CategoriaCoda) => coda?.conteggi[id] ?? 0;
  const conQualcuno = GRUPPI.filter((g) => quanti(g.id) > 0);
  const urgenti = conQualcuno.filter((g) => g.id !== "arretrato");
  // Si parte da tutto quello che è urgente insieme; l'arretrato aspetta il suo clic.
  const viste = [
    ...(urgenti.length > 1 ? [{ id: "adesso", nome: "Adesso", spiega: undefined as string | undefined, gruppi: urgenti.map((g) => g.id) }] : []),
    ...conQualcuno.map((g) => ({ ...g, gruppi: [g.id] })),
  ].map((v) => ({ ...v, totale: v.gruppi.reduce((somma, id) => somma + quanti(id), 0) }));
  const vista = viste.find((v) => v.id === scelta) ?? viste[0];
  const righe = vista ? (coda?.righe ?? []).filter((r) => vista.gruppi.includes(r.categoria)) : [];
  const inVista = telefono ? 4 : 6;
  const mostrate = tutte ? righe : righe.slice(0, inVista);
  const diPiuPersone = new Set((coda?.righe ?? []).map((r) => r.operatore_id)).size > 1;

  const fatte = oggi && [
    oggi.chiamate === 0 ? t("oggi nessuna chiamata") : t(oggi.chiamate === 1 ? "oggi {n} chiamata" : "oggi {n} chiamate", { n: fmt(oggi.chiamate) }),
    oggi.appuntamenti_fissati > 0 ? t(oggi.appuntamenti_fissati === 1 ? "{n} appuntamento fissato" : "{n} appuntamenti fissati", { n: fmt(oggi.appuntamenti_fissati) }) : "",
  ].filter(Boolean).join(", ");

  return (
    <Pannello icona={PhoneCall} tinta={TINTA_DI.chiamate} titolo={t("Da chiamare adesso")} nota={fatte}>
      {attesa ? <Attesa righe={5} /> : !coda ? (
        <DatoNonLetto giaDetto testo={t("La lista di chi chiamare non è stata letta.")} />
      ) : (
        <>
          {registra && (presa ? (
            <section className="mb-2 space-y-2 rounded-lg border p-3 text-sm">
              <strong>{nomeInCoda(presa)}</strong> · {presa.telefono}
              <p>{t("Prenotazione di 15 minuti. Registra l’esito prima di passare al prossimo contatto.")}</p>
              <div className="flex flex-wrap gap-2">
                <LogCallButton companyId={companyId} contactId={presa.contact_id} userId={userId} opportunityId={presa.opportunita_id} onLogged={()=>void libera(presa)} />
                <Button size="sm" variant="outline" onClick={()=>onFissa(presa)}>{t("Fissa appuntamento")}</Button>
                <Button size="sm" variant="ghost" onClick={()=>void libera(presa)}>{t("Libera contatto")}</Button>
              </div>
            </section>
          ) : righe.length>0 && <Button className="mb-2" size="sm" onClick={()=>void chiama(righe[0])}>{t("Chiama il prossimo")} · {nomeInCoda(righe[0])}</Button>)}
          {viste.length > 1 && (
            <div role="group" aria-label={t("Chi mostrare")} className="scrollbar-none mb-1.5 flex gap-1 max-sm:-mx-1 max-sm:overflow-x-auto max-sm:px-1 sm:flex-wrap">
              {viste.map((v) => (
                <Button
                  key={v.id} type="button" size="sm" className="h-7 shrink-0 gap-1 px-2.5 text-xs max-sm:px-2" variant={v === vista ? "scelta" : "ghost"}
                  aria-pressed={v === vista} title={v.spiega && t(v.spiega)} onClick={() => { setScelta(v.id); setTutte(false); }}
                >
                  {t(v.nome)} <strong className="tabular-nums">{fmt(v.totale)}</strong>
                </Button>
              ))}
            </div>
          )}
          {righe.length === 0 ? <Vuoto>{t("Nessuno da chiamare adesso.")}</Vuoto> : (
            <ul aria-label={t("Da chiamare adesso")} className="divide-y divide-border/60">
              {mostrate.map((r, i) => {
                const nome = nomeInCoda(r);
                const riassunto = (conFase: boolean) => [motivo(r, t, conFase), diPiuPersone && operatori.get(r.operatore_id)].filter(Boolean).join(" · ");
                return (
                  <li key={r.contact_id} className="flex items-center gap-1.5 py-2">
                    {/* Tutto il blocco porta alla scheda: da telefono il solo nome sarebbe piccolo da toccare. */}
                    <div className="relative mr-1 min-w-0 flex-1" title={riassunto(true)}>
                      {apreIContatti
                        ? <Link data-nome to={`/azienda/marketing/contatti/${r.contact_id}`} className="tap-compact block truncate rounded text-sm font-semibold leading-snug text-foreground after:absolute after:inset-0 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{nome}</Link>
                        : <p data-nome className="truncate text-sm font-semibold leading-snug text-foreground">{nome}</p>}
                      <p className="truncate text-xs leading-4 text-muted-foreground">{riassunto(false)}</p>
                    </div>
                    {/* Pieno solo il primo: è il prossimo da chiamare. */}
                    <Button asChild size="sm" variant={i === 0 ? "default" : "outline"} className="h-8 gap-1.5 px-2.5 text-xs">
                      <a aria-disabled={!registra || !!presa} onClick={e=>{e.preventDefault(); void chiama(r);}} href={`tel:${r.telefono.replace(/[^\d+]/g, "")}`} aria-label={t("Chiama {nome}", { nome })}>
                        <Phone aria-hidden="true" className="h-3.5 w-3.5" />
                        <span className="tabular-nums max-sm:hidden">{r.telefono}</span>
                      </a>
                    </Button>
                    {registra && !presa && (
                      <>
                        <LogCallButton
                          companyId={companyId} contactId={r.contact_id} userId={userId} opportunityId={r.opportunita_id} onLogged={onRegistrata}
                          className="h-8 w-8 shrink-0 p-0 [&>span]:hidden [&>svg]:!mr-0"
                        />
                        <Button type="button" variant="outline" size="icon" className="h-8 w-8 shrink-0" title={t("Fissa appuntamento")} aria-label={t("Fissa appuntamento con {nome}", { nome })} onClick={() => onFissa(r)}>
                          <CalendarPlus aria-hidden="true" className="h-4 w-4" />
                        </Button>
                      </>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          {!tutte && righe.length > inVista ? (
            <Button type="button" variant="ghost" size="sm" className="mt-1 self-center text-xs print:hidden" onClick={() => setTutte(true)}>
              {vista && vista.totale > righe.length ? t("Mostra i primi {n}", { n: righe.length }) : t("Mostra tutti ({n})", { n: righe.length })}
            </Button>
          ) : vista && vista.totale > righe.length && (
            <p className="mt-1 text-center text-xs text-muted-foreground">{t("Mostrati i primi {n} su {totale}.", { n: righe.length, totale: fmt(vista.totale) })}</p>
          )}
          {diNessuno > 0 && (
            <div className="mt-auto border-t pt-1.5">
              <DaGuardare
                voci={[{
                  id: "di-nessuno", gravita: "attenzione", url: `/azienda/marketing/contatti?filter=mai_contattati&assegnati=${DI_NESSUNO}`,
                  titolo: t(diNessuno === 1 ? "{n} lead nuovo non è di nessuno" : "{n} lead nuovi non sono di nessuno", { n: fmt(diNessuno) }),
                  dettaglio: t("Finché non li assegni non entrano in questa lista"),
                }]}
              />
            </div>
          )}
        </>
      )}
    </Pannello>
  );
}
