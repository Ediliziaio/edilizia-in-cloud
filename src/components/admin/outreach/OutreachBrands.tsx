import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Avviso, Dato, RigaScheda, Riquadro } from "@/components/admin/crm-dashboard/Riquadro";
import { BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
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
    return <div className="h-24 animate-pulse rounded-xl border bg-card" />;
  }
  if (q.error && isMissingTableError(q.error)) {
    return <MigrationGate title="Brand (pool mittenti) — pronto" unlocks={[
      "Raggruppa domini e caselle per brand (es. 5 domini per ogni marchio).",
      "Ogni sequenza spedisce solo dal pool del suo brand: reputazione separata.",
      "From-name e reply-to dedicati per brand.",
    ]} />;
  }
  if (q.error) return <Avviso ruolo="alert">Errore: {q.error instanceof Error ? q.error.message : "imprevisto"}</Avviso>;

  const brands = q.data ?? [];
  const attivi = brands.filter((b) => b.status === "active").length;
  const pesoDi = (id: string) => pesi.data?.[id] ?? PESO_VUOTO;
  const pesoFermare = daFermare ? pesoDi(daFermare.id) : PESO_VUOTO;
  const pesoEliminare = daEliminare ? pesoDi(daEliminare.id) : PESO_VUOTO;

  return (
    <Riquadro titolo="Brand · pool mittenti" icona={Building2} tabella={brands.length > 0}
      nota={brands.length > 0 && `${brands.length} · ${attivi} attivi`}
      destra={!nuovo && <Button size="sm" variant="outline" className={BOTTONE_SECONDARIO} onClick={() => { setNuovo(true); setAperto(null); }}><Plus aria-hidden="true" /> Brand</Button>}>
      {nuovo && (
        <div className={brands.length > 0 ? "border-b p-3" : ""}>
          <p className="mb-3 text-[13px] font-medium">Nuovo brand</p>
          <BrandForm iniziale={valoriDaBrand()} salvando={crea.isPending} etichetta="Crea brand"
            onSalva={(v) => crea.mutate(v)} onAnnulla={() => setNuovo(false)} />
        </div>
      )}
      {brands.length === 0 ? (
        !nuovo && <p className="text-sm text-muted-foreground"><strong className="font-medium text-foreground">Nessun brand.</strong> Creane uno per ogni marchio (es. «EIC cold», «Marketing edile»): domini, firma e identità mittente dedicate.</p>
      ) : (
        <Table>
          <TableHeader className="max-md:sr-only">
            <TableRow>
              <TableHead>Brand</TableHead><TableHead>Stato</TableHead><TableHead className="text-right">Domini</TableHead><TableHead className="text-right">Caselle</TableHead>
              <TableHead className="text-right" title="Sequenze attive su quelle del brand">Sequenze attive</TableHead><TableHead>Ultimo invio</TableHead><TableHead>Mittente</TableHead><TableHead>Risposte a</TableHead>
              <TableHead>Firma</TableHead><TableHead>Orari</TableHead><TableHead title="Primi contatti al giorno per casella">Nuovi al giorno</TableHead><TableHead>Stile</TableHead><TableHead title="La frase che invita a rispondere no">Frase «no»</TableHead>
              <TableHead>Link</TableHead><TableHead>Footer</TableHead><TableHead><span className="sr-only">Azioni</span></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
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
          </TableBody>
        </Table>
      )}
      <p className={brands.length > 0 ? "border-t px-3 py-2 text-xs text-muted-foreground" : "mt-1 text-xs text-muted-foreground"}>
        Ogni brand è un pool isolato di domini e caselle: le sequenze scelgono il brand e spediscono solo da lì, così la reputazione resta separata per marchio.
      </p>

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
    </Riquadro>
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
  const daSistemare = "text-orange-700 dark:text-orange-300";
  const TESTO = "max-w-48 truncate";
  // Attivo non vuol dire che spedisca: la data dell'ultima email lo dice.
  const contate = pesoNoto && peso.caselle > 0;
  const fermo = contate && brandFermo(b, peso.sequenzeAttive, peso.ultimoInvio);
  const giorni = peso.ultimoInvio ? giorniDa(peso.ultimoInvio) : 0;

  return (
    <>
      <RigaScheda className={attivo ? "" : "bg-muted/20"}>
        <TableCell className={`${TESTO} font-medium`}>
          <button type="button" onClick={onApri} className="max-w-full truncate text-left hover:text-primary hover:underline" title={`Modifica ${b.name}`}>{b.name}</button>
        </TableCell>
        <TableCell title={b.status === "paused" ? "In pausa: non spedisce" : undefined}>
          <span aria-hidden="true" className={`mr-1.5 inline-block h-2 w-2 rounded-full ${attivo ? "bg-emerald-500" : "bg-muted-foreground/40"}`} />
          {attivo ? "Attivo" : b.status === "paused" ? "In pausa" : b.status === "archived" ? "Archiviato" : b.status}
        </TableCell>
        <Dato nome="Domini" className="text-right tabular-nums">{peso.domini}</Dato>
        <Dato nome="Caselle" className="text-right tabular-nums">{peso.caselle}</Dato>
        <Dato nome="Sequenze attive" className="text-right tabular-nums">{peso.sequenzeAttive}/{peso.sequenze}</Dato>
        <Dato nome="Ultimo invio" className={fermo ? `font-medium ${daSistemare}` : ""}
          title={fermo ? "Il brand è attivo e ha sequenze attive, ma da più di una settimana non parte niente dalle sue caselle: guarda freni e iscritti delle sequenze in «Sequenze»." : "L'ultima email di outreach partita da una casella del brand (il warm-up non conta)"}>
          {!contate ? "—" : !peso.ultimoInvio ? "mai spedito" : `${dataBreve(peso.ultimoInvio)}${giorni ? ` · ${giorni} gg fa` : " · oggi"}`}
        </Dato>
        <Dato nome="Mittente" className={TESTO} title={b.from_name ?? undefined}>{b.from_name || <span className="text-muted-foreground">nome della casella</span>}</Dato>
        <Dato nome="Risposte a" className={TESTO} title={b.reply_to ? `Le risposte vanno a ${b.reply_to}` : "Nessun reply-to: si risponde alla casella che ha scritto"}>{b.reply_to || <span className="text-muted-foreground">chi ha scritto</span>}</Dato>
        <Dato nome="Firma" className={firma.tono === "attenzione" ? daSistemare : ""}>{firma.testo}</Dato>
        <Dato nome="Orari" className={TESTO} title={descriviFinestra(b.send_window)}>{descriviFinestra(b.send_window)}</Dato>
        <Dato nome="Nuovi al giorno" className={b.new_per_day != null ? "tabular-nums" : daSistemare} title={b.new_per_day != null ? "Per casella" : "Senza tetto ai primi contatti i nuovi si mangiano il posto dei follow-up"}>{b.new_per_day ?? "nessun tetto"}</Dato>
        <Dato nome="Stile" className={umano ? "" : daSistemare} title={umano ? undefined : "List-Unsubscribe, link tracciati e pixel"}>{umano ? "umano" : "mailer"}</Dato>
        <Dato nome="Frase «no»" title={umano ? b.frase_uscita ?? FRASE_USCITA_DEFAULT : undefined}>{!umano ? "—" : b.frase_uscita_automatica === false ? "senza" : b.frase_uscita ? "propria" : "standard"}</Dato>
        <Dato nome="Link" className={umano || b.tracking_base_url ? TESTO : daSistemare} title={b.tracking_base_url ?? undefined}>{umano ? "non tracciati" : b.tracking_base_url || "su dominio di piattaforma"}</Dato>
        <Dato nome="Footer" className={b.footer_address ? TESTO : daSistemare} title={b.footer_address ?? undefined}>{b.footer_address || "senza indirizzo"}</Dato>
        <TableCell className="!py-1 text-right max-md:col-span-2">
          <span className="inline-flex items-center gap-0.5 max-md:-ml-1.5">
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
          </span>
        </TableCell>
      </RigaScheda>
      {aperta && (
        <TableRow className="bg-muted/20 hover:bg-muted/20">
          <TableCell colSpan={16} className="!p-3">
            <BrandForm iniziale={valoriDaBrand(b)} salvando={salvando} etichetta="Salva" onSalva={onSalva} onAnnulla={onApri} />
          </TableCell>
        </TableRow>
      )}
    </>
  );
}
