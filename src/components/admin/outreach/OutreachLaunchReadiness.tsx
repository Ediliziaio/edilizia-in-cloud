import { Fragment, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dato, RigaScheda, Riquadro } from "@/components/admin/crm-dashboard/Riquadro";
import { AlertTriangle, ChevronDown, ShieldCheck, ShieldAlert, Rocket } from "lucide-react";
import { cn } from "@/lib/utils";
import { isMissingTableError } from "./_shared";
import { numero } from "./campagne/campagneFasi";

/**
 * Prontezza al lancio, per brand.
 *
 * Perché esiste: prima del lancio la domanda vera è una sola — "questo brand
 * può spedire oggi, e se no cosa gli manca?". Le informazioni per rispondere
 * c'erano tutte ma sparse su tre pannelli diversi (Brand, Domini, Caselle), e
 * nessuno diceva il numero che conta davvero: quante email al giorno quel
 * brand riesce effettivamente a mandare adesso.
 *
 * Legge la vista v_outreach_infrastruttura (brand → dominio → casella con
 * SPF/DKIM/DMARC, connessione, SMTP/IMAP, warm-up e cap del giorno). Il flag
 * `pronta` è calcolato in SQL: è true solo se TUTTA la catena regge.
 *
 * Sola lettura. Non tocca niente, dice solo la verità.
 */

type Riga = {
  provider?: string | null;
  brand_id: string;
  brand: string;
  brand_status: string | null;
  ha_reply_to: boolean | null;
  ha_firma: boolean | null;
  ha_indirizzo: boolean | null;
  dominio_id: string | null;
  dominio: string | null;
  dominio_status: string | null;
  spf_verified: boolean | null;
  dkim_verified: boolean | null;
  dmarc_verified: boolean | null;
  casella_id: string | null;
  casella: string | null;
  casella_status: string | null;
  connection_status: string | null;
  ha_smtp: boolean | null;
  ha_imap: boolean | null;
  warmup_day: number | null;
  cap_oggi: number | null;
  pronta: boolean | null;
};

type Blocco = { gravita: "stop" | "attenzione"; testo: string };

type BrandStato = {
  id: string;
  nome: string;
  domini: number;
  dominiOk: number;
  caselle: number;
  casellePronte: number;
  capacitaOggi: number;
  /** brand in pausa o archiviato: il dispatcher lo salta */
  fermo: boolean;
  blocchi: Blocco[];
};

function aggrega(righe: Riga[], tettiDominio: Map<string, number>): BrandStato[] {
  const perDominio = new Map<string, { brand: string; somma: number }>();
  const per = new Map<string, BrandStato>();
  const dominiVisti = new Map<string, Set<string>>();
  const caselleViste = new Map<string, Set<string>>();

  for (const r of righe) {
    let b = per.get(r.brand_id);
    if (!b) {
      b = {
        id: r.brand_id, nome: r.brand, domini: 0, dominiOk: 0,
        caselle: 0, casellePronte: 0, capacitaOggi: 0, blocchi: [],
        fermo: r.brand_status === "paused" || r.brand_status === "archived",
      };
      per.set(r.brand_id, b);
      dominiVisti.set(r.brand_id, new Set());
      caselleViste.set(r.brand_id, new Set());

      // Identità del brand: senza firma e indirizzo l'email è un segnale spam
      // e manca l'appiglio per l'informativa privacy.
      if (b.fermo)
        b.blocchi.push({ gravita: "stop", testo: "Brand in pausa: non spedisce finché non lo riattivi da Deliverability" });
      if (!r.ha_reply_to)
        b.blocchi.push({ gravita: "attenzione", testo: "Nessun Reply-To: le risposte vanno all'indirizzo della casella, non a una inbox presidiata" });
      if (!r.ha_firma)
        b.blocchi.push({ gravita: "attenzione", testo: "Firma mancante" });
      if (!r.ha_indirizzo)
        b.blocchi.push({ gravita: "attenzione", testo: "Indirizzo postale mancante: le email partono lo stesso, ma senza in fondo l'indirizzo di chi scrive" });
    }

    if (r.dominio_id && !dominiVisti.get(r.brand_id)!.has(r.dominio_id)) {
      dominiVisti.get(r.brand_id)!.add(r.dominio_id);
      b.domini++;
      const dnsOk = !!(r.spf_verified && r.dkim_verified && r.dmarc_verified);
      if (dnsOk && r.dominio_status === "active") b.dominiOk++;
      const mancanti = [
        !r.spf_verified && "SPF",
        !r.dkim_verified && "DKIM",
        !r.dmarc_verified && "DMARC",
      ].filter(Boolean) as string[];
      if (mancanti.length)
        b.blocchi.push({ gravita: "stop", testo: `${r.dominio}: manca ${mancanti.join(", ")}` });
      else if (r.dominio_status !== "active")
        b.blocchi.push({ gravita: "attenzione", testo: `${r.dominio}: DNS a posto ma dominio in stato "${r.dominio_status}"` });
    }

    if (r.casella_id && !caselleViste.get(r.brand_id)!.has(r.casella_id)) {
      caselleViste.get(r.brand_id)!.add(r.casella_id);
      b.caselle++;
      if (r.pronta) {
        b.casellePronte++;
        const k = r.dominio_id ?? `casella:${r.casella_id}`;
        const d = perDominio.get(k) ?? { brand: r.brand_id, somma: 0 };
        d.somma += r.cap_oggi ?? 0;
        perDominio.set(k, d);
      }
      if (r.connection_status === "error")
        b.blocchi.push({ gravita: "stop", testo: `${r.casella}: connessione in errore` });
      else if (!r.ha_smtp && r.provider === "smtp")
        b.blocchi.push({ gravita: "stop", testo: `${r.casella}: SMTP non collegato` });
      // Le caselle Gmail/Outlook (OAuth) leggono le risposte dalla posta gia'
      // scaricata; quelle Elastic Email dal webhook: l'IMAP serve solo alle SMTP.
      if (!r.ha_imap && r.provider === "smtp")
        b.blocchi.push({ gravita: "stop", testo: `${r.casella}: IMAP non collegato — le risposte non verrebbero lette` });
      if ((r.warmup_day ?? 0) === 0 && r.casella_status === "warming")
        b.blocchi.push({ gravita: "attenzione", testo: `${r.casella}: warm-up non ancora avviato` });
    }
  }

  // Le caselle di un dominio si dividono il tetto del dominio; un brand fermo
  // non spedisce niente, per quante caselle pronte abbia.
  for (const [dominio, { brand, somma }] of perDominio) {
    const b = per.get(brand)!;
    const tetto = tettiDominio.get(dominio);
    if (!b.fermo) b.capacitaOggi += tetto && tetto > 0 ? Math.min(somma, tetto) : somma;
  }

  for (const b of per.values()) {
    if (b.domini === 0) b.blocchi.unshift({ gravita: "stop", testo: "Nessun dominio di invio collegato al brand" });
    else if (b.caselle === 0) b.blocchi.unshift({ gravita: "stop", testo: "Domini presenti ma nessuna casella collegata" });
  }
  return [...per.values()].sort((a, b) => b.capacitaOggi - a.capacitaOggi || a.nome.localeCompare(b.nome));
}

function semaforo(b: BrandStato): { label: string; classe: string } {
  if (b.fermo) return { label: "In pausa", classe: "text-muted-foreground" };
  // Una casella guasta non ferma il brand: le altre continuano a spedire.
  if (b.casellePronte > 0) return { label: "Pronto", classe: "text-emerald-700 dark:text-emerald-400" };
  if (b.domini > 0 || b.caselle > 0) return { label: "Da completare", classe: "font-medium text-orange-700 dark:text-orange-300" };
  return { label: "Fermo", classe: "text-muted-foreground" };
}

export function OutreachLaunchReadiness({ companyId }: { companyId: string }) {
  const [aperto, setAperto] = useState<string | null>(null);

  const q = useQuery({
    queryKey: ["outreach-readiness", companyId],
    staleTime: 30_000,
    queryFn: async (): Promise<BrandStato[] | null> => {
      const { data, error } = await supabase
        .from("v_outreach_infrastruttura" as never)
        .select("*");
      if (error) {
        if (isMissingTableError(error)) return null; // vista non ancora applicata
        throw error;
      }
      const { data: domini, error: erroreDomini } = await supabase
        .from("outreach_sending_domains").select("id, daily_cap").eq("company_id", companyId);
      if (erroreDomini) throw erroreDomini;
      return aggrega(
        (data ?? []) as unknown as Riga[],
        new Map((domini ?? []).map((d) => [d.id, d.daily_cap ?? 0])),
      );
    },
  });

  if (q.isLoading) return <div className="h-24 animate-pulse rounded-xl border bg-card" />;
  if (!q.data || q.data.length === 0) return null;

  const brands = q.data;
  const capacitaTotale = brands.reduce((s, b) => s + b.capacitaOggi, 0);
  const pronti = brands.filter((b) => semaforo(b).label === "Pronto").length;

  return (
    <Riquadro titolo="Prontezza al lancio" icona={Rocket} nota={`Brand e caselle in grado di spedire: ${pronti} su ${brands.length}`} tabella
      destra={<span className="text-xs text-muted-foreground"><strong className="text-sm tabular-nums text-foreground">{numero(capacitaTotale)}</strong> email al giorno al massimo</span>}>
      <Table>
        <TableHeader className="max-md:sr-only">
          <TableRow>
            <TableHead>Brand</TableHead>
            <TableHead>Stato</TableHead>
            <TableHead className="text-right" title="domini con SPF+DKIM+DMARC / totali">Domini a posto</TableHead>
            <TableHead className="text-right" title="caselle pronte / totali">Caselle pronte</TableHead>
            <TableHead className="text-right" title="email al giorno che questo brand può davvero mandare">Email al giorno</TableHead>
            <TableHead className="text-right">Da risolvere</TableHead>
            <TableHead><span className="sr-only">Dettaglio</span></TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {brands.map((b) => {
            const s = semaforo(b);
            const stop = b.blocchi.filter((x) => x.gravita === "stop").length;
            const isOpen = aperto === b.id;
            return (
              <Fragment key={b.id}>
                <RigaScheda className="cursor-pointer" onClick={() => setAperto(isOpen ? null : b.id)}>
                  <TableCell className="max-w-72 truncate font-medium max-md:col-span-2" title={b.nome}>{b.nome}</TableCell>
                  <Dato nome="Stato" className={cn("whitespace-nowrap", s.classe)}>{s.label}</Dato>
                  <Dato nome="Domini a posto" className="text-right tabular-nums">{b.dominiOk}/{b.domini}</Dato>
                  <Dato nome="Caselle pronte" className="text-right tabular-nums">{b.casellePronte}/{b.caselle}</Dato>
                  <Dato nome="Email al giorno" className="text-right tabular-nums">{numero(b.capacitaOggi)}</Dato>
                  <Dato nome="Da risolvere" className={cn("text-right tabular-nums", stop > 0 && "font-semibold text-red-700 dark:text-red-400")}>{stop || "—"}</Dato>
                  <TableCell className="!py-1 text-right">
                    <button type="button" aria-expanded={isOpen} aria-label={`Cosa manca a ${b.nome}`} className="rounded p-1 text-muted-foreground hover:text-foreground" onClick={(e) => { e.stopPropagation(); setAperto(isOpen ? null : b.id); }}>
                      <ChevronDown className={cn("h-4 w-4 transition-transform", isOpen && "rotate-180")} aria-hidden="true" />
                    </button>
                  </TableCell>
                </RigaScheda>
                {isOpen && (
                  <TableRow className="bg-muted/20 hover:bg-muted/20">
                    <TableCell colSpan={7}>
                      {b.blocchi.length === 0 ? (
                        <p className="flex items-center gap-2 text-emerald-700 dark:text-emerald-400"><ShieldCheck className="h-4 w-4" aria-hidden="true" /> Catena completa: brand, dominio e casella a posto.</p>
                      ) : (
                        <ul className="space-y-1">
                          {b.blocchi.map((x) => (
                            <li key={x.testo} className="flex items-start gap-2">
                              {x.gravita === "stop"
                                ? <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-600" aria-hidden="true" />
                                : <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-orange-600" aria-hidden="true" />}
                              <span className={x.gravita === "stop" ? "" : "text-muted-foreground"}>{x.testo}</span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </TableCell>
                  </TableRow>
                )}
              </Fragment>
            );
          })}
        </TableBody>
      </Table>
    </Riquadro>
  );
}
