import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CampoIndirizzo } from "@/components/shared/CampoIndirizzo";
import { Textarea } from "@/components/ui/textarea";
import { Plus, Trash2, Building2, Pencil, Play, Pause, X } from "lucide-react";
import { isMissingTableError, MigrationGate } from "./_shared";
import { FieldLabel } from "./deliverabilityUi";
import { Conferma } from "./ConfermaAzione";
import { dataBreve, giorniDa } from "./casellePool";
import {
  FINESTRA_PREDEFINITA, FRASE_USCITA_DEFAULT, GIORNI, chiusuraSabato, descriviFinestra,
  brandFermo, motivoNonEliminabile, riassuntoFirma, validaBrand, valoriDaBrand,
  type Finestra, type ValoriBrand,
} from "./brandOutreach";

/**
 * Brand = pool isolati di domini + caselle per il cold multi-brand. Ogni sequenza
 * sceglie un brand e spedisce solo dai suoi domini (reputazione separata).
 *
 * Una riga per brand, con quanto pesa (domini, caselle, sequenze) e cosa esce
 * davvero nelle email. Prima: una scheda grande per brand, e mittente, reply-to,
 * firma e footer si potevano scrivere solo alla creazione — il footer, che la
 * scheda segnalava «manca», non si poteva più aggiungere. L'eliminazione partiva
 * al primo clic e scollegava domini, caselle e sequenze (FK SET NULL).
 */

const T = "outreach_brands";
interface Brand {
  id: string; name: string; from_name: string | null; reply_to: string | null; status: string;
  signature: string | null; footer_address: string | null;
  send_window?: Finestra | null;
  tracking_base_url?: string | null;
  new_per_day?: number | null;
  stile_umano?: boolean | null;
  frase_uscita_automatica?: boolean | null;
  frase_uscita?: string | null;
}
interface Peso {
  domini: number; caselle: number; caselleConFirma: number; sequenze: number; sequenzeAttive: number;
  /** l'ultima email di outreach partita da una casella del brand (il warm-up non la aggiorna) */
  ultimoInvio: string | null;
}
const PESO_VUOTO: Peso = { domini: 0, caselle: 0, caselleConFirma: 0, sequenze: 0, sequenzeAttive: 0, ultimoInvio: null };

const COLONNE = "lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,1.1fr)_minmax(0,1.2fr)_5.5rem]";

function FinestraEditor({ value, onChange }: { value: Finestra | null; onChange: (v: Finestra | null) => void }) {
  const f = value ?? FINESTRA_PREDEFINITA;
  const attiva = value != null;
  return (
    <div className="space-y-1.5">
      <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={attiva} onChange={(e) => onChange(e.target.checked ? f : null)} /> Orari propri del brand (altrimenti lun–ven 8–19)</label>
      {attiva && (
        <div className="flex flex-wrap items-center gap-2">
          <Input type="number" min={0} max={23} value={f.startHour} onChange={(e) => onChange({ ...f, startHour: Number(e.target.value) })} className="h-7 w-16 text-xs" aria-label="Dalle" />
          <span className="text-xs text-muted-foreground">-</span>
          <Input type="number" min={1} max={24} value={f.endHour} onChange={(e) => onChange({ ...f, endHour: Number(e.target.value) })} className="h-7 w-16 text-xs" aria-label="Alle" />
          {GIORNI.map(([n, l]) => (
            <button key={n} type="button" aria-pressed={f.days.includes(n)}
              onClick={() => onChange({ ...f, days: f.days.includes(n) ? f.days.filter((x) => x !== n) : [...f.days, n] })}
              className={`rounded border px-1.5 py-0.5 text-[11px] ${f.days.includes(n) ? "bg-primary text-primary-foreground" : "bg-muted hover:bg-accent"}`}>{l}</button>
          ))}
          {f.days.includes(6) && (
            <label className="flex items-center gap-1 text-xs text-muted-foreground">
              sabato fino alle
              <Input type="number" min={f.startHour + 1} max={f.endHour - 1} placeholder={String(f.endHour)}
                value={chiusuraSabato(f) ?? ""}
                onChange={(e) => {
                  const h = e.target.value === "" ? null : Number(e.target.value);
                  const resto = { ...(f.endHourByDay ?? {}) };
                  delete resto["6"];
                  onChange({ ...f, endHourByDay: h ? { ...resto, "6": h } : resto });
                }}
                className="h-7 w-16 text-xs" aria-label="Il sabato fino alle" />
            </label>
          )}
        </div>
      )}
    </div>
  );
}

/** Lo stesso modulo per creare e per modificare: tutto ciò che il motore legge dal brand. */
function BrandForm({ iniziale, salvando, etichetta, onSalva, onAnnulla }: {
  iniziale: ValoriBrand; salvando: boolean; etichetta: string;
  onSalva: (v: ValoriBrand) => void; onAnnulla: () => void;
}) {
  const [v, setV] = useState<ValoriBrand>(iniziale);
  const set = <K extends keyof ValoriBrand>(k: K, x: ValoriBrand[K]) => setV((p) => ({ ...p, [k]: x }));
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-6">
      <div className="space-y-1 sm:col-span-2"><FieldLabel>Nome brand</FieldLabel>
        <Input value={v.name} onChange={(e) => set("name", e.target.value)} placeholder="Edilizia in Cloud — cold" className="h-8 text-sm" /></div>
      <div className="space-y-1 sm:col-span-2"><FieldLabel>Mittente (from name)</FieldLabel>
        <Input value={v.fromName} onChange={(e) => set("fromName", e.target.value)} placeholder="vuoto = nome della casella" className="h-8 text-sm" /></div>
      <div className="space-y-1 sm:col-span-2"><FieldLabel>Reply-to</FieldLabel>
        <Input value={v.replyTo} onChange={(e) => set("replyTo", e.target.value)} placeholder="vuoto = si risponde alla casella" className="h-8 font-mono text-sm" /></div>

      <div className="space-y-1 sm:col-span-3"><FieldLabel>Firma del brand</FieldLabel>
        <Textarea value={v.signature} onChange={(e) => set("signature", e.target.value)} placeholder={"Cordiali saluti,\n{{first_name}}\nEdilizia in Cloud"} rows={3} className="text-sm" />
        <p className="text-[11px] text-muted-foreground">Usata solo dalle caselle senza una firma propria. Supporta {"{{first_name}}"} e spintax.</p></div>
      <div className="space-y-1 sm:col-span-3"><FieldLabel>Indirizzo nel footer</FieldLabel>
        <CampoIndirizzo aria-label="Indirizzo nel footer" value={v.footerAddress} onChange={(x) => set("footerAddress", x)} placeholder="Via Roma 1, 20100 Milano (MI)" className="h-8" />
        <p className="text-[11px] text-muted-foreground">Riga grigia in fondo a ogni email, anche in stile umano.</p></div>

      <div className="space-y-1 sm:col-span-4"><FieldLabel>Link su dominio del brand</FieldLabel>
        <Input value={v.trackingBase} onChange={(e) => set("trackingBase", e.target.value)} placeholder="https://link.tuodominio.it/l" className="h-8 font-mono text-sm" />
        <p className="text-[11px] text-muted-foreground">Base dei link tracciati e di disiscrizione. Vuoto = dominio di piattaforma, estraneo al mittente.</p></div>
      <div className="space-y-1 sm:col-span-2"><FieldLabel>Nuovi al giorno per casella</FieldLabel>
        <Input value={v.nuoviAlGiorno} onChange={(e) => set("nuoviAlGiorno", e.target.value)} placeholder="es. 5" inputMode="numeric" className="h-8 text-sm" />
        <p className="text-[11px] text-muted-foreground">Solo primi contatti; i follow-up restano nel tetto della casella.</p></div>

      <div className="space-y-1.5 sm:col-span-6">
        <label className="flex cursor-pointer items-center gap-2 text-sm">
          <input type="checkbox" checked={v.stileUmano} onChange={(e) => set("stileUmano", e.target.checked)} className="h-4 w-4" />
          <span>Stile umano: niente List-Unsubscribe, link o pixel; ci si disiscrive rispondendo «no»; i follow-up citano il precedente</span>
        </label>
        {v.stileUmano && (
          <div className="flex flex-wrap items-center gap-2 pl-6">
            <label className="flex cursor-pointer items-center gap-1.5 text-xs">
              <input type="checkbox" checked={v.fraseAutomatica} onChange={(e) => set("fraseAutomatica", e.target.checked)} className="h-3.5 w-3.5" />
              se l'email non ha già una via d'uscita, aggiungi in fondo:
            </label>
            <Input value={v.frase} onChange={(e) => set("frase", e.target.value)} placeholder={FRASE_USCITA_DEFAULT} disabled={!v.fraseAutomatica}
              className="h-7 min-w-[260px] flex-1 text-xs" aria-label="Frase d'uscita" />
          </div>
        )}
      </div>
      <div className="space-y-1 sm:col-span-6"><FieldLabel>Orari di invio</FieldLabel>
        <FinestraEditor value={v.finestra} onChange={(f) => set("finestra", f)} /></div>

      <div className="flex justify-end gap-2 sm:col-span-6">
        <Button size="sm" variant="ghost" className="h-8" onClick={onAnnulla}>Annulla</Button>
        <Button size="sm" className="h-8" disabled={salvando} onClick={() => onSalva(v)}>{salvando ? "…" : etichetta}</Button>
      </div>
    </div>
  );
}

export function OutreachBrands({ companyId }: { companyId: string }) {
  const qc = useQueryClient();
  const [nuovo, setNuovo] = useState(false);
  const [aperto, setAperto] = useState<string | null>(null);
  const [daEliminare, setDaEliminare] = useState<Brand | null>(null);
  const [daFermare, setDaFermare] = useState<Brand | null>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const db = supabase as any;

  const q = useQuery({
    queryKey: ["outreach-brands", companyId],
    retry: false,
    queryFn: async () => {
      const { data, error } = await db.from(T).select("*").eq("company_id", companyId).order("created_at");
      if (error) throw error;
      return (data ?? []) as Brand[];
    },
  });

  // Quanto pesa ogni brand: serve a decidere se metterlo in pausa o eliminarlo.
  const pesi = useQuery({
    queryKey: ["outreach-brands-peso", "v2", companyId],
    enabled: !!q.data,
    staleTime: 30_000,
    queryFn: async () => {
      const [d, c, s] = await Promise.all([
        db.from("outreach_sending_domains").select("brand_id").eq("company_id", companyId),
        db.from("outreach_sender_accounts").select("brand_id,signature,last_sent_at").eq("company_id", companyId),
        db.from("outreach_sequences").select("brand_id,status").eq("company_id", companyId),
      ]);
      for (const r of [d, c, s]) if (r.error) throw r.error;
      const out: Record<string, Peso> = {};
      const di = (id: string | null) => (id ? (out[id] ??= { ...PESO_VUOTO }) : null);
      for (const r of d.data ?? []) { const p = di(r.brand_id); if (p) p.domini++; }
      for (const r of c.data ?? []) { const p = di(r.brand_id); if (p) {
        p.caselle++;
        if (r.signature?.trim()) p.caselleConFirma++;
        if (r.last_sent_at && (!p.ultimoInvio || r.last_sent_at > p.ultimoInvio)) p.ultimoInvio = r.last_sent_at;
      } }
      for (const r of s.data ?? []) { const p = di(r.brand_id); if (p) { p.sequenze++; if (r.status === "active") p.sequenzeAttive++; } }
      return out;
    },
  });

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ["outreach-brands", companyId] });
    qc.invalidateQueries({ queryKey: ["outreach-brands-peso"] });
  };

  /** Una scrittura che non tocca righe (regole, id sparito) non è un salvataggio: lo diciamo. */
  const almenoUna = (data: unknown[] | null) => {
    if (!data || data.length === 0) throw new Error("Nessuna modifica salvata: il brand non c'è più o non hai i permessi");
  };

  const nomiTranne = (id?: string) => (q.data ?? []).filter((b) => b.id !== id).map((b) => b.name);

  const crea = useMutation({
    mutationFn: async (v: ValoriBrand) => {
      const r = validaBrand(v, nomiTranne());
      if ("errore" in r) throw new Error(r.errore);
      const { data, error } = await db.from(T).insert({ company_id: companyId, ...r.patch }).select("id");
      if (error) throw error;
      almenoUna(data);
    },
    onSuccess: () => { toast.success("Brand creato"); setNuovo(false); invalidate(); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Errore"),
  });

  const salva = useMutation({
    mutationFn: async ({ id, v }: { id: string; v: ValoriBrand }) => {
      const r = validaBrand(v, nomiTranne(id));
      if ("errore" in r) throw new Error(r.errore);
      const { data, error } = await db.from(T).update(r.patch).eq("id", id).select("id");
      if (error) throw error;
      almenoUna(data);
    },
    onSuccess: () => { toast.success("Brand salvato"); setAperto(null); invalidate(); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Errore"),
  });

  // In pausa il dispatcher non spedisce nulla per il brand: sequenze e caselle
  // restano come sono, e riattivandolo si riparte da dove si era.
  const cambiaStato = useMutation({
    mutationFn: async ({ id, attivo }: { id: string; attivo: boolean }) => {
      const { data, error } = await db.from(T).update({ status: attivo ? "active" : "paused" }).eq("id", id).select("id");
      if (error) throw error;
      almenoUna(data);
    },
    onSuccess: (_d, v) => {
      toast.success(v.attivo ? "Brand attivo: il dispatcher può spedire" : "Brand in pausa: nessun invio finché non lo riattivi");
      invalidate();
      qc.invalidateQueries({ queryKey: ["outreach-readiness"] });
      qc.invalidateQueries({ queryKey: ["outreach-warmup-dash"] });
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Errore"),
  });

  const elimina = useMutation({
    mutationFn: async (id: string) => {
      const { data, error } = await db.from(T).delete().eq("id", id).select("id");
      if (error) throw error;
      almenoUna(data);
    },
    onSuccess: () => {
      toast.success("Brand eliminato");
      invalidate();
      qc.invalidateQueries({ queryKey: ["outreach-pool", companyId] });
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Errore"),
  });

  if (q.isLoading) {
    return <section className="rounded-xl border border-border bg-muted/30 p-4"><div className="h-24 animate-pulse rounded-lg bg-muted/70" /></section>;
  }
  if (q.error && isMissingTableError(q.error)) {
    return <MigrationGate title="Brand (pool mittenti) — pronto" unlocks={[
      "Raggruppa domini e caselle per brand (es. 5 domini per ogni marchio).",
      "Ogni sequenza spedisce solo dal pool del suo brand: reputazione separata.",
      "From-name e reply-to dedicati per brand.",
    ]} />;
  }
  if (q.error) return <Card><CardContent className="p-4 text-sm text-red-600">Errore: {q.error instanceof Error ? q.error.message : "imprevisto"}</CardContent></Card>;

  const brands = q.data ?? [];
  const attivi = brands.filter((b) => b.status === "active").length;
  const pesoDi = (id: string) => pesi.data?.[id] ?? PESO_VUOTO;
  const pesoFermare = daFermare ? pesoDi(daFermare.id) : PESO_VUOTO;
  const pesoEliminare = daEliminare ? pesoDi(daEliminare.id) : PESO_VUOTO;

  return (
    <section className="space-y-3 rounded-xl border border-border bg-muted/30 p-4 shadow-sm sm:p-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="flex items-center gap-2 text-base font-semibold text-foreground">
            <Building2 className="h-4 w-4 text-primary" /> Brand · pool mittenti
            {brands.length > 0 && <span className="text-xs font-normal text-muted-foreground">{brands.length} · {attivi} attivi</span>}
          </h3>
          <p className="mt-0.5 max-w-2xl text-xs text-muted-foreground">
            Ogni brand è un pool isolato di domini e caselle: le sequenze scelgono il brand e spediscono solo da lì, così la reputazione resta separata per marchio.
          </p>
        </div>
        {!nuovo && <Button size="sm" variant="outline" className="h-8 gap-1.5 bg-card" onClick={() => { setNuovo(true); setAperto(null); }}><Plus className="h-3.5 w-3.5" /> Brand</Button>}
      </header>

      {nuovo && (
        <div className="rounded-xl border border-border bg-card p-4 shadow-sm">
          <p className="mb-3 text-sm font-semibold text-foreground">Nuovo brand</p>
          <BrandForm iniziale={valoriDaBrand()} salvando={crea.isPending} etichetta="Crea brand"
            onSalva={(v) => crea.mutate(v)} onAnnulla={() => setNuovo(false)} />
        </div>
      )}

      {brands.length === 0 ? (
        !nuovo && (
          <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-border bg-card px-6 py-8 text-center">
            <p className="text-sm font-semibold text-foreground">Nessun brand</p>
            <p className="mt-1 max-w-sm text-xs text-muted-foreground">Creane uno per ogni marchio (es. «EIC cold», «Marketing edile»): domini, firma e identità mittente dedicate.</p>
            <Button size="sm" className="mt-3 gap-1.5" onClick={() => setNuovo(true)}><Plus className="h-3.5 w-3.5" /> Crea brand</Button>
          </div>
        )
      ) : (
        <div className="overflow-hidden rounded-xl border border-border bg-card">
          <div className={`hidden gap-3 border-b border-border bg-muted/30 px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground lg:grid ${COLONNE}`}>
            <span>Brand</span><span>Pool</span><span>Mittente · firma</span><span>Orari · ritmo</span><span>Stile</span><span>Link · footer</span><span className="text-right">Azioni</span>
          </div>
          {brands.map((b) => (
            <RigaBrand key={b.id} brand={b} peso={pesoDi(b.id)} pesoNoto={!!pesi.data}
              aperta={aperto === b.id}
              onApri={() => { setAperto(aperto === b.id ? null : b.id); setNuovo(false); }}
              onSalva={(v) => salva.mutate({ id: b.id, v })} salvando={salva.isPending}
              onAttiva={() => cambiaStato.mutate({ id: b.id, attivo: true })}
              onPausa={() => setDaFermare(b)}
              onElimina={() => setDaEliminare(b)}
              occupato={cambiaStato.isPending || elimina.isPending} />
          ))}
        </div>
      )}

      <Conferma
        aperta={!!daFermare} onChiudi={() => setDaFermare(null)} distruttiva={false}
        titolo={`Mettere in pausa ${daFermare?.name ?? ""}?`}
        testo={pesoFermare.sequenzeAttive > 0
          ? `Si fermano gli invii di ${pesoFermare.sequenzeAttive} ${pesoFermare.sequenzeAttive === 1 ? "sequenza attiva" : "sequenze attive"} da ${pesoFermare.caselle} caselle. Sequenze e caselle restano come sono: riattivando il brand si riparte da dove si era.`
          : "Il motore non spedirà nulla da questo brand finché non lo riattivi. Sequenze e caselle restano come sono."}
        conferma="Metti in pausa"
        onConferma={() => { if (daFermare) cambiaStato.mutate({ id: daFermare.id, attivo: false }); }}
      />
      <Conferma
        aperta={!!daEliminare} onChiudi={() => setDaEliminare(null)}
        titolo={`Eliminare ${daEliminare?.name ?? ""}?`}
        testo={`${pesoEliminare.domini} domini e ${pesoEliminare.caselle} caselle restano senza brand, ${pesoEliminare.sequenze} ${pesoEliminare.sequenze === 1 ? "sequenza resta" : "sequenze restano"} senza pool. Email spedite e risposte restano, senza il nome del brand. Se vuoi solo fermarlo, mettilo in pausa.`}
        conferma="Elimina brand"
        onConferma={() => { if (daEliminare) elimina.mutate(daEliminare.id); }}
      />
    </section>
  );
}

function RigaBrand({ brand: b, peso, pesoNoto, aperta, onApri, onSalva, salvando, onAttiva, onPausa, onElimina, occupato }: {
  brand: Brand; peso: Peso; pesoNoto: boolean; aperta: boolean; onApri: () => void;
  onSalva: (v: ValoriBrand) => void; salvando: boolean;
  onAttiva: () => void; onPausa: () => void; onElimina: () => void; occupato: boolean;
}) {
  const attivo = b.status === "active";
  const firma = riassuntoFirma(b.signature, peso.caselle, peso.caselleConFirma);
  const umano = b.stile_umano !== false;
  const bloccoElimina = pesoNoto ? motivoNonEliminabile(peso.sequenzeAttive) : "Sto contando le sequenze del brand…";
  const ambra = "text-amber-700";
  const muto = "text-muted-foreground/70";

  return (
    <div className={`border-b border-border/70 last:border-0 ${attivo ? "" : "bg-muted/20"}`}>
      {/* Telefono: nome e azioni in alto, i dati su due colonne sotto. Da lg una riga sola. */}
      <div className={`grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-1 px-3 py-2 text-xs lg:items-center ${COLONNE}`}>
        {/* Brand e stato */}
        <div className="flex min-w-0 items-start gap-2 max-lg:row-start-1">
          <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${attivo ? "bg-emerald-500" : "bg-muted-foreground/40"}`} aria-hidden />
          <div className="min-w-0">
            <button type="button" onClick={onApri} className="block max-w-full truncate text-left text-sm font-semibold text-foreground hover:underline" title={`Modifica ${b.name}`}>{b.name}</button>
            <span className={`block text-[11px] ${attivo ? "text-emerald-700" : "text-muted-foreground"}`}>
              {attivo ? "attivo" : b.status === "paused" ? "in pausa: non spedisce" : b.status === "archived" ? "archiviato" : b.status}
            </span>
          </div>
        </div>
        <div className="col-span-2 grid grid-cols-2 gap-x-3 gap-y-1.5 lg:contents">
        {/* Pool */}
        <div className="text-muted-foreground">
          <span className="lg:hidden">Pool: </span>
          {peso.domini === 0 && peso.caselle === 0
            ? <span className={muto}>nessun dominio</span>
            : <span className="text-foreground">{peso.domini} domini · {peso.caselle} caselle</span>}
          <span className="block">{peso.sequenze === 0 ? "nessuna sequenza" : `${peso.sequenzeAttive}/${peso.sequenze} sequenze attive`}</span>
          {pesoNoto && peso.caselle > 0 && (() => {
            // Attivo non vuol dire che spedisca: la data dell'ultima email lo dice.
            const fermo = brandFermo(b, peso.sequenzeAttive, peso.ultimoInvio);
            const quando = peso.ultimoInvio
              ? `ultimo invio ${dataBreve(peso.ultimoInvio)}${giorniDa(peso.ultimoInvio) ? ` · ${giorniDa(peso.ultimoInvio)} gg fa` : " · oggi"}`
              : "mai spedito";
            return (
              <span className={`block ${fermo ? `font-medium ${ambra}` : ""}`}
                title={fermo ? "Il brand è attivo e ha sequenze attive, ma da più di una settimana non parte niente dalle sue caselle: guarda freni e iscritti delle sequenze in «Sequenze»." : "L'ultima email di outreach partita da una casella del brand (il warm-up non conta)"}>
                {quando}
              </span>
            );
          })()}
        </div>
        {/* Mittente e firma */}
        <div className="min-w-0">
          <span className="block truncate text-foreground" title={b.from_name ?? undefined}>{b.from_name || <span className={muto}>nome della casella</span>}</span>
          <span className="block truncate text-muted-foreground" title={b.reply_to ? `Le risposte vanno a ${b.reply_to}` : "Nessun reply-to: si risponde alla casella che ha scritto"}>
            firma <span className={firma.tono === "attenzione" ? ambra : ""}>{firma.testo}</span>
            {b.reply_to && <> · <span className="font-mono">↩ {b.reply_to}</span></>}
          </span>
        </div>
        {/* Orari e ritmo */}
        <div className="min-w-0">
          <span className="block text-foreground lg:truncate" title={descriviFinestra(b.send_window)}>{descriviFinestra(b.send_window)}</span>
          {b.new_per_day != null
            ? <span className="block text-muted-foreground">{b.new_per_day} nuovi/g per casella</span>
            : <span className={`block ${ambra}`} title="Senza tetto ai primi contatti i nuovi si mangiano il posto dei follow-up">nessun tetto ai nuovi</span>}
        </div>
        {/* Stile */}
        <div className="min-w-0">
          {umano
            ? <span className="block text-emerald-700">stile umano</span>
            : <span className={`block ${ambra}`} title="List-Unsubscribe, link tracciati e pixel">stile mailer</span>}
          {umano && (
            <span className="block truncate text-muted-foreground" title={b.frase_uscita ?? FRASE_USCITA_DEFAULT}>
              {b.frase_uscita_automatica === false ? "senza frase «no»" : b.frase_uscita ? "frase «no» propria" : "frase «no» standard"}
            </span>
          )}
        </div>
        {/* Link e footer */}
        <div className="min-w-0">
          {umano
            ? <span className={`block ${muto}`}>link non tracciati</span>
            : b.tracking_base_url
              ? <span className="block truncate font-mono text-foreground" title={b.tracking_base_url}>{b.tracking_base_url}</span>
              : <span className={`block ${ambra}`}>link su dominio di piattaforma</span>}
          {b.footer_address
            ? <span className="block truncate text-muted-foreground" title={b.footer_address}>{b.footer_address}</span>
            : <span className={`block ${ambra}`}>footer senza indirizzo</span>}
        </div>
        </div>
        {/* Azioni */}
        <div className="flex items-center gap-0.5 justify-end max-lg:col-start-2 max-lg:row-start-1">
          <Button size="sm" variant="ghost" className="h-7 w-7 p-0" onClick={onApri} title={aperta ? "Chiudi" : "Modifica"} aria-label={`${aperta ? "Chiudi" : "Modifica"} ${b.name}`}>
            {aperta ? <X className="h-3.5 w-3.5" /> : <Pencil className="h-3.5 w-3.5" />}
          </Button>
          {attivo ? (
            <Button size="sm" variant="ghost" className="h-7 w-7 p-0" disabled={occupato} onClick={onPausa} title="Metti in pausa" aria-label={`Metti in pausa ${b.name}`}><Pause className="h-3.5 w-3.5" /></Button>
          ) : (
            <Button size="sm" variant="ghost" className="h-7 w-7 p-0" disabled={occupato} onClick={onAttiva} title="Attiva" aria-label={`Attiva ${b.name}`}><Play className="h-3.5 w-3.5" /></Button>
          )}
          {/* Il title sta sullo span: su un bottone disabilitato non compare. */}
          <span title={bloccoElimina ?? "Elimina"}>
            <Button size="sm" variant="ghost" className="h-7 w-7 p-0 text-muted-foreground hover:text-destructive" disabled={occupato || !!bloccoElimina} onClick={onElimina} aria-label={`Elimina ${b.name}`}>
              <Trash2 className="h-3.5 w-3.5" />
            </Button>
          </span>
        </div>
      </div>
      {aperta && (
        <div className="border-t border-border/70 bg-muted/20 p-3">
          <BrandForm iniziale={valoriDaBrand(b)} salvando={salvando} etichetta="Salva" onSalva={onSalva} onAnnulla={onApri} />
        </div>
      )}
    </div>
  );
}
