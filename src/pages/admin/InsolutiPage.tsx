/**
 * Insoluti degli abbonamenti: chi non ha pagato, quanto deve, da quando, cosa è già partito e cosa succede adesso.
 * Le posizioni sono raggruppate per ultimo tentativo, per motivo o per importo.
 */
import { useMemo, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { format } from "date-fns";
import { it } from "date-fns/locale";
import { Link } from "react-router-dom";
import { AlertTriangle, Ban, CheckCircle2, Clock, Gift, Mail, Search, Wallet } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useSuperAdminPermissions } from "@/hooks/useSuperAdminPermissions";
import { isSuperAdminEmailAllowed } from "@/config/superAdmin";
import {
  GIORNI_TOLLERANZA, fasciaImporto, formatInsolutiEuro as euro, giornoSospensione, nomeSollecito, paymentFailureLabel, paymentStatusLabel, plannedRecoveryAction,
} from "@/lib/adminInsoluti";
import { BottoneAggiorna } from "@/components/admin/BottoneAggiorna";
import { NumeriPagina } from "@/components/admin/NumeriPagina";
import { ElencoTabella } from "@/components/admin/ai-shared/ElencoTabella";
import { Stato } from "@/components/admin/ai-shared/Pezzi";
import { StatoVuoto } from "@/components/admin/fatturato/AreaUI";
import { BarraElenco, RICERCA_ELENCO, VisteElenco } from "@/components/orders/BarraElenco";
import { BOTTONE_SECONDARIO, TENDINA_STATO_BARRA } from "@/components/orders/TestataScheda";
import { PaginaAzienda } from "@/components/shared/PaginaAzienda";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";

interface RigaInsoluto {
  azienda_id: string;
  azienda: string;
  email: string | null;
  stato_azienda: string;
  piano: string | null;
  canone_mensile: number | null;
  stato_stripe: string | null;
  pagamenti_falliti: number | null;
  /** Il nome della vista inganna: è l'ULTIMO pagamento non riuscito (last_payment_failure_at). */
  primo_fallimento: string | null;
  motivo_fallimento: string | null;
  giorni_scaduto: number | null;
  fascia_anzianita: string;
  fatture_aperte: number;
  importo_dovuto: number | null;
  prossima_azione: string;
  in_omaggio: boolean | null;
}
interface Sollecito { id: string; company_id: string; dunning_day: string; status: string; sent_at: string | null; created_at: string; error_message: string | null }
interface Storia { inizio: Map<string, string | null>; solleciti: Map<string, Sollecito[]> }

type Raggruppa = "tentativo" | "motivo" | "importo";
const ORDINE_FASCE = ["oltre 30 giorni", "15-30 giorni", "8-14 giorni", "0-7 giorni"];
const OLTRE_30 = "oltre 30 giorni";

const giorno = (d: string | Date) => format(new Date(d), "d MMM", { locale: it });
const giorniDa = (d: string) => Math.max(0, Math.round((new Date().setHours(0, 0, 0, 0) - new Date(d).setHours(0, 0, 0, 0)) / 86_400_000));
const quanti = (n: number, uno: string, tanti: string) => `${n} ${n === 1 ? uno : tanti}`;
const canone = (r: RigaInsoluto) => r.canone_mensile != null ? Number(r.canone_mensile).toLocaleString("it-IT", { style: "currency", currency: "EUR" }) : null;
const sommaDi = (rs: RigaInsoluto[]) => rs.reduce((s, r) => s + (r.importo_dovuto ?? 0), 0);

/** Il motivo, in parole semplici: carta rifiutata (col perché) o fatture aperte. */
function motivoDi(r: RigaInsoluto): string {
  if (r.motivo_fallimento) return paymentFailureLabel(r.motivo_fallimento);
  if (r.fatture_aperte > 0) return "Fattura aperta, nessun addebito fallito";
  return "Abbonamento non in regola";
}
function gruppoDi(r: RigaInsoluto, per: Raggruppa): string {
  if (r.in_omaggio) return "In omaggio, fuori dal recupero";
  if (per === "motivo") return motivoDi(r);
  if (per === "importo") return fasciaImporto(r.importo_dovuto);
  return ORDINE_FASCE.includes(r.fascia_anzianita) ? `Ultimo tentativo: ${r.fascia_anzianita} fa` : "Nessun tentativo non riuscito";
}

/** Cosa succede adesso, con la data quando è prevista. */
function prossimoPasso(r: RigaInsoluto): { testo: string; tono: "critico" | "attenzione" | "spento" | "neutro"; spiega?: string } {
  if (r.in_omaggio) return { testo: "Niente: è in omaggio", tono: "spento" };
  if (r.stato_azienda === "suspended") return { testo: "Già sospesa: da sentire", tono: "critico", spiega: "L'accesso è chiuso. Si riapre dalla scheda azienda" };
  if (r.prossima_azione?.startsWith("sospensione")) return { testo: "Si sospende stanotte", tono: "critico", spiega: plannedRecoveryAction(r.prossima_azione) };
  const quando = r.prossima_azione?.startsWith("in tolleranza") ? giornoSospensione(r.primo_fallimento) : null;
  if (quando) return { testo: `Si sospende dopo il ${giorno(quando)}`, tono: "attenzione", spiega: `${GIORNI_TOLLERANZA} giorni dall'ultimo tentativo: se si ritenta la carta e non va, la data si sposta` };
  return { testo: plannedRecoveryAction(r.prossima_azione), tono: "neutro" };
}

const TONO_SOLLECITO = (s: Sollecito) => (s.status === "sent" ? "buono" as const : s.status === "failed" ? "critico" as const : "spento" as const);
const esitoSollecito = (s: Sollecito) => (s.status === "sent" ? "mandato" : s.status === "failed" ? "non partito" : "saltato");

export default function InsolutiPage() {
  const { user, role } = useAuth();
  const { permissions } = useSuperAdminPermissions();
  // La scheda dell'azienda la apre solo il super admin (stessa regola di RequireSuperAdmin).
  const puoAprireScheda = role === "super_admin" && isSuperAdminEmailAllowed(user?.email);
  const [per, setPer] = useState<Raggruppa>("tentativo");
  const [fascia, setFascia] = useState<string | null>(null);
  const [cerca, setCerca] = useState("");
  const { data, isLoading, error, refetch, isFetching } = useQuery({
    queryKey: ["admin-insoluti", "readable-v2"],
    queryFn: async () => {
      const { data, error } = await supabase.from("v_insoluti" as never).select("*").order("giorni_scaduto", { ascending: false, nullsFirst: false });
      if (error) throw error;
      return (data ?? []) as unknown as RigaInsoluto[];
    },
    staleTime: 60_000,
  });
  const righe = useMemo(() => data ?? [], [data]);
  const ids = useMemo(() => righe.map((r) => r.azienda_id).sort(), [righe]);

  // Da quando non pagano davvero e cosa è già partito: la vista non li dice.
  const storia = useQuery({
    queryKey: ["admin-insoluti", "storia", ids],
    enabled: ids.length > 0,
    staleTime: 60_000,
    queryFn: async (): Promise<Storia> => {
      const [aziende, tentativi] = await Promise.all([
        supabase.from("companies").select("id, dunning_started_at").in("id", ids),
        supabase.from("dunning_attempts" as never).select("id, company_id, dunning_day, status, sent_at, created_at, error_message").in("company_id" as never, ids as never).order("created_at", { ascending: false }).limit(500),
      ]);
      if (aziende.error) throw aziende.error;
      if (tentativi.error) throw tentativi.error;
      const solleciti = new Map<string, Sollecito[]>();
      for (const s of (tentativi.data ?? []) as unknown as Sollecito[]) solleciti.set(s.company_id, [...(solleciti.get(s.company_id) ?? []), s]);
      return { inizio: new Map((aziende.data ?? []).map((a) => [a.id, a.dunning_started_at])), solleciti };
    },
  });
  const storiaLetta = storia.data;

  const daRecuperare = righe.filter((r) => !r.in_omaggio);
  const inSospensione = daRecuperare.filter((r) => r.prossima_azione?.startsWith("sospensione automatica")).length;
  const sospese = daRecuperare.filter((r) => r.stato_azienda === "suspended").length;
  const perFascia = (f: string) => daRecuperare.filter((r) => r.fascia_anzianita === f);

  const visibili = useMemo(() => {
    const testo = cerca.trim().toLowerCase();
    return righe.filter((r) => (!fascia || (!r.in_omaggio && r.fascia_anzianita === fascia))
      && (!testo || [r.azienda, r.email, r.piano].some((v) => v?.toLowerCase().includes(testo))));
  }, [righe, fascia, cerca]);

  // Per tentativo dal più vecchio, per motivo e importo dal più pesante; gli omaggi sempre in fondo.
  const gruppi = useMemo(() => {
    const m = new Map<string, RigaInsoluto[]>();
    for (const r of visibili) { const g = gruppoDi(r, per); m.set(g, [...(m.get(g) ?? []), r]); }
    const pos = (rs: RigaInsoluto[]) => { const i = ORDINE_FASCE.indexOf(rs[0].fascia_anzianita); return i < 0 ? 98 : i; };
    return [...m.entries()].map(([nome, rs]) => ({ nome, righe: rs, totale: sommaDi(rs) }))
      .sort((a, b) => Number(!!a.righe[0].in_omaggio) - Number(!!b.righe[0].in_omaggio) || (per === "tentativo" ? pos(a.righe) - pos(b.righe) : b.totale - a.totale));
  }, [visibili, per]);

  const caricoOErrore = (v: ReactNode) => (isLoading ? "…" : error ? "—" : v);

  const daQuando = (r: RigaInsoluto) => {
    const inizio = storiaLetta?.inizio.get(r.azienda_id);
    if (inizio) return <>{giorno(inizio)} <span className="text-muted-foreground">· {quanti(giorniDa(inizio), "giorno", "giorni")}</span></>;
    if (r.primo_fallimento && storiaLetta) return <span title="L'inizio non è registrato: questo è l'ultimo tentativo">almeno dal {giorno(r.primo_fallimento)}</span>;
    return storia.isLoading ? "…" : "—";
  };
  const giaFatto = (r: RigaInsoluto) => {
    if (r.in_omaggio) return "—";
    if (!storiaLetta) return storia.isLoading ? "…" : <span className="text-muted-foreground">Non disponibile</span>;
    const s = (storiaLetta.solleciti.get(r.azienda_id) ?? []).find((x) => !x.dunning_day.startsWith("dunning_admin"));
    if (!s) return "Nessuna email";
    return <span className={s.status === "failed" ? "text-destructive" : undefined}>{nomeSollecito(s.dunning_day)} {esitoSollecito(s)} · {giorno(s.sent_at ?? s.created_at)}</span>;
  };
  const passo = (r: RigaInsoluto) => { const p = prossimoPasso(r); return <Stato tono={p.tono} title={p.spiega}>{p.testo}</Stato>; };

  const dettaglio = (r: RigaInsoluto) => {
    const solleciti = storiaLetta?.solleciti.get(r.azienda_id) ?? [];
    return (
      <div className="grid gap-x-8 gap-y-3 p-3 text-xs md:grid-cols-2">
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] content-start gap-x-4 gap-y-1">
          {([
            ["Email", r.email ? <a href={`mailto:${r.email}`} className="underline underline-offset-2">{r.email}</a> : "—"],
            ["Piano", `${r.piano ?? "—"}${canone(r) ? ` · ${canone(r)} al mese` : ""}`],
            ["Fatture aperte", r.fatture_aperte],
            ["Su Stripe", paymentStatusLabel(r.stato_stripe)],
            ["Addebiti non riusciti", r.pagamenti_falliti ?? "—"],
            ["Ultimo tentativo", r.primo_fallimento ? giorno(r.primo_fallimento) : "—"],
          ] as [string, ReactNode][]).map(([nome, valore]) => <div key={nome} className="contents"><dt className="text-muted-foreground">{nome}</dt><dd className="min-w-0 break-words">{valore}</dd></div>)}
        </dl>
        <div>
          <p className="mb-1 font-semibold">Cosa è già partito</p>
          {!storiaLetta ? <p className="text-muted-foreground">{storia.isLoading ? "Lettura in corso…" : "Non disponibile"}</p>
            : solleciti.length === 0 ? <p className="text-muted-foreground">Nessuna email registrata.</p>
            : <ul className="space-y-1">{solleciti.slice(0, 8).map((s) => (
              <li key={s.id} className="flex flex-wrap gap-x-2"><span className="w-12 tabular-nums text-muted-foreground">{giorno(s.sent_at ?? s.created_at)}</span><span>{nomeSollecito(s.dunning_day)}</span><Stato tono={TONO_SOLLECITO(s)}>{esitoSollecito(s)}</Stato>{s.error_message && <span className="text-muted-foreground">{s.error_message}</span>}</li>
            ))}</ul>}
        </div>
      </div>
    );
  };

  return (
    <PaginaAzienda titolo="Insoluti" icona={AlertTriangle} azioni={<>
      {permissions?.billing_write && <Button asChild variant="outline" size="sm" className={BOTTONE_SECONDARIO}><Link to="/admin/fatturato?tab=dunning"><Mail />Solleciti</Link></Button>}
      <BottoneAggiorna inCorso={isFetching} onClick={() => { void refetch(); if (ids.length) void storia.refetch(); }} />
    </>}>
      <NumeriPagina titolo="Crediti da recuperare" inAttesa={isLoading} numeri={[
        {
          nome: "Da recuperare", icona: Wallet, valore: caricoOErrore(euro(sommaDi(daRecuperare))),
          dettaglio: isLoading ? undefined : error ? "Dati non disponibili" : quanti(daRecuperare.length, "azienda", "aziende"),
          tono: daRecuperare.length > 0 ? "critico" : "neutro", onClick: fascia ? () => setFascia(null) : undefined,
          spiega: "Somma delle fatture di abbonamento aperte, omaggi esclusi",
        },
        { nome: "Sospese stanotte", icona: Ban, valore: caricoOErrore(inSospensione), spiega: `Oltre ${GIORNI_TOLLERANZA} giorni dall'ultimo tentativo: il controllo delle 4 chiude l'accesso`, tono: inSospensione > 0 ? "critico" : "neutro" },
        { nome: "Già sospese", valore: caricoOErrore(sospese), spiega: "Non entrano più: si recuperano solo sentendole", tono: sospese > 0 ? "attenzione" : "neutro" },
        {
          nome: "Ferme da oltre 30 giorni", icona: Clock, valore: caricoOErrore(perFascia(OLTRE_30).length),
          dettaglio: isLoading || error ? undefined : euro(sommaDi(perFascia(OLTRE_30))), spiega: "Dall'ultimo tentativo di addebito",
          tono: perFascia(OLTRE_30).length > 0 ? "critico" : "neutro",
          onClick: () => setFascia((f) => (f === OLTRE_30 ? null : OLTRE_30)), attivo: fascia === OLTRE_30,
        },
        { nome: "In omaggio", icona: Gift, valore: caricoOErrore(righe.filter((r) => r.in_omaggio).length), spiega: "Hanno una fattura aperta ma non si sollecitano" },
      ]} />

      <BarraElenco label="Cerca e filtra gli insoluti" destra={
        <VisteElenco label="Raggruppa per" valore={per} onCambia={setPer} viste={[{ id: "tentativo", nome: "Per tentativo" }, { id: "motivo", nome: "Per motivo" }, { id: "importo", nome: "Per importo" }]} />
      }>
        <div className={RICERCA_ELENCO}>
          <Search aria-hidden="true" className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input aria-label="Cerca azienda" placeholder="Cerca azienda, email o piano…" value={cerca} onChange={(e) => setCerca(e.target.value)} className="h-8 pl-8 text-xs" />
        </div>
        <Select value={fascia ?? "tutte"} onValueChange={(v) => setFascia(v === "tutte" ? null : v)}>
          <SelectTrigger aria-label="Ultimo tentativo" className={TENDINA_STATO_BARRA}><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="tutte">Tutte le aziende</SelectItem>
            {ORDINE_FASCE.map((f) => <SelectItem key={f} value={f}>{f} fa ({perFascia(f).length})</SelectItem>)}
          </SelectContent>
        </Select>
      </BarraElenco>

      <Card className="overflow-hidden"><CardContent className="p-0">
        {error && (
          <div role="alert" className="space-y-3 p-6"><p className="text-sm text-destructive">Impossibile caricare le posizioni insolute.</p><Button variant="outline" size="sm" onClick={() => refetch()} disabled={isFetching}>Riprova</Button></div>
        )}
        {isLoading && <div className="space-y-2 p-4">{[...Array(4)].map((_, i) => <Skeleton key={i} className="h-10 w-full" />)}</div>}
        {!isLoading && !error && data && righe.length === 0 && (
          <StatoVuoto icona={CheckCircle2} titolo="Nessuna posizione insoluta" testo="Tutti gli abbonamenti risultano pagati. Se un pagamento non va a buon fine, la posizione compare qui da sola." />
        )}
        {!isLoading && !error && righe.length > 0 && visibili.length === 0 && (
          <StatoVuoto icona={Search} titolo="Nessuna azienda con questi filtri" azione={<Button variant="outline" size="sm" onClick={() => { setCerca(""); setFascia(null); }}>Mostra tutte</Button>} />
        )}
        {!isLoading && !error && visibili.length > 0 && (
          <ElencoTabella
            nome="Aziende che non hanno pagato" righe={gruppi.flatMap((g) => g.righe)} chiave={(r) => r.azienda_id} dettaglio={dettaglio}
            gruppo={(r) => { const g = gruppi.find((x) => x.righe.includes(r)); return { nome: `${g?.nome} · ${g?.righe.length}`, totale: euro(g?.totale) }; }}
            classeRiga={(r) => !!r.in_omaggio && "opacity-60"}
            colonne={[
              { titolo: "Azienda", classe: "max-w-72 truncate", suggerimento: (r) => r.azienda, cella: (r) => puoAprireScheda ? <Link to={`/admin/aziende/${r.azienda_id}`} className="hover:underline">{r.azienda}</Link> : r.azienda },
              { titolo: "Deve", numero: true, telefono: "destra", cella: (r) => <span className="text-sm font-semibold tabular-nums">{euro(r.importo_dovuto)}</span> },
              { titolo: "Non paga dal", cella: daQuando },
              { titolo: "Adesso", telefono: "intera", cella: passo },
              { titolo: "Perché", classe: "max-w-52 truncate", suggerimento: motivoDi, cella: motivoDi },
              { titolo: "Già fatto", classe: "max-w-64 truncate", cella: giaFatto },
            ]}
          />
        )}
      </CardContent></Card>

      {storia.isError && <p className="text-xs text-destructive">Le email già partite e la data d'inizio non sono state lette: usa «Aggiorna» per riprovare.</p>}
      <p className="text-xs text-muted-foreground">
        Se accesa, la sospensione automatica conta {GIORNI_TOLLERANZA} giorni dall'ultimo tentativo di addebito, non dal primo: chi ha la carta ritentata spesso resta attivo più a lungo.
      </p>
    </PaginaAzienda>
  );
}
