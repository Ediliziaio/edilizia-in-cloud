import { UniformSelect } from "@/components/ui/uniform-select";
// src/components/orders/generali/moduli/DatiScheda.tsx
// Scheda «Dati» della commessa generale (piano 2026-11-14-macro-commessa-per-tipologia, T1).
// Un posto solo per i dati dell'operazione: cliente, indirizzo, inizio e fine lavori, chi la segue,
// e le sezioni proprie della tipologia (figure dell'appalto; area, acquisto, titolo edilizio e
// tecnici dello sviluppo; immobile acquistato, ristrutturazione e rivendita della compravendita).
//
// 07/12/2026: un solo «Salva modifiche» per tutta la scheda. Prima ogni riquadro aveva il suo, e
// chi compilava due riquadri e ne salvava uno perdeva l'altro senza accorgersene. La barra
// compare appena si cambia qualcosa, e il browser avvisa se si esce con modifiche non salvate.
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, ArrowDownRight, ClipboardList, Loader2, Mail, Phone } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CampoIndirizzo } from "@/components/shared/CampoIndirizzo";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { ScegliCliente } from "@/components/orders/generali/ScegliCliente";
import type { ModuloScheda, PropsScheda } from "@/components/orders/generali/tipiScheda";
import { messaggioGenerale, useSalvaDatiGenerale } from "@/hooks/useCommesseGenerali";
import { useUnitaGenerale } from "@/hooks/useGeneraleUnita";
import { trovaFornitore, useFornitoriAnagrafica, type FornitoreContatti } from "@/hooks/useFornitoriAnagrafica";
import { leggiImporto } from "@/lib/controlloGestione/formatCG";
import { eImmobiliare, DEFINIZIONI_MODELLI } from "@/lib/orders/commesseGenerali";
import {
  SEZIONI_ACCANTO,
  SEZIONI_PER_MODELLO,
  datiMancanti,
  type CampoDati,
  type SezioneDati,
  type SezioneId,
} from "@/lib/orders/generali/datiOperazione";
import { unitaVive } from "@/lib/orders/generali/unita";
import { impreseDaSalvare } from "@/lib/orders/generali/imprese";
import { CampoImprese } from "@/components/orders/generali/moduli/CampoImprese";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

type Valori = Record<string, string>;

const testoDi = (v: unknown, tipo: CampoDati["tipo"]): string => {
  if (v === null || v === undefined) return "";
  if (typeof v === "number") return tipo === "importo" ? v.toLocaleString("it-IT", { maximumFractionDigits: 2 }) : String(v).replace(".", ",");
  return String(v);
};

/** Il valore da mandare al database: testo, data, numero; vuoto = null. Un numero illeggibile è un errore. */
function valoreDi(testo: string, tipo: CampoDati["tipo"]): { ok: true; valore: string | number | null } | { ok: false } {
  const t = testo.trim();
  if (!t) return { ok: true, valore: null };
  if (tipo === "importo") {
    const n = leggiImporto(t);
    return n === null || n < 0 ? { ok: false } : { ok: true, valore: n };
  }
  if (tipo === "numero") {
    const n = Number(t.replace(/\./g, "").replace(",", "."));
    return Number.isFinite(n) && n >= 0 ? { ok: true, valore: n } : { ok: false };
  }
  return { ok: true, valore: t };
}

function Riquadro({ titolo, descrizione, children, cambiato }: {
  titolo: string;
  descrizione: string;
  children: React.ReactNode;
  cambiato: boolean;
}) {
  const t = useT();
  return (
    <section aria-label={titolo} className={cn("generale-panel generale-dati-card", cambiato && "ring-1 ring-orange-300 dark:ring-orange-500/40")}>
      <div className="generale-dati-card-header">
        <div className="min-w-0">
          <h3 className="text-sm font-semibold">{titolo}</h3>
          {descrizione && <p className="text-xs text-muted-foreground">{descrizione}</p>}
        </div>
        {cambiato && <span className="text-xs text-orange-800 dark:text-orange-200">{t("Modificato")}</span>}
      </div>
      <div className="generale-dati-campi">{children}</div>
    </section>
  );
}

function Campo({ id, campo, valore, onCambia, disabilitato, nota, fornitori }: {
  id: string; campo: CampoDati; valore: string; onCambia: (v: string) => void; disabilitato: boolean;
  /** Una riga di spiegazione sotto al campo. */
  nota?: React.ReactNode;
  /** Per i campi «dai fornitori»: i suggerimenti e i contatti del fornitore scelto. */
  fornitori?: readonly FornitoreContatti[];
}) {
  const t = useT();
  const fornitore = campo.daFornitori ? trovaFornitore(fornitori, valore) : null;
  return (
    <div className="space-y-1">
      <Label htmlFor={id} className="text-xs">
        {campo.etichetta}
        {campo.unita && <span className="font-normal text-muted-foreground"> ({campo.unita})</span>}
        {/* «(€, al netto dell'IVA)» andava su due righe e disallineava la colonna (07/12/2026):
            l'IVA ora è scritta dentro il campo vuoto. */}
        {campo.tipo === "importo" && <span className="font-normal text-muted-foreground"> (€)</span>}
      </Label>
      {campo.tipo === "scelta" ? (
        <UniformSelect
          id={id}
          value={valore}
          disabled={disabilitato}
          onChange={(e) => onCambia(e.target.value)}
          className="h-9 w-full rounded-md border bg-background px-2 text-sm"
        >
          <option value="">—</option>
          {campo.opzioni?.map((o) => <option key={o} value={o}>{o}</option>)}
        </UniformSelect>
      ) : (
        <Input
          id={id}
          type={campo.tipo === "data" ? "date" : "text"}
          inputMode={campo.tipo === "importo" || campo.tipo === "numero" ? "decimal" : undefined}
          value={valore}
          placeholder={campo.daFornitori && !campo.esempio ? t("Scegli fra i fornitori o scrivi")
            : campo.tipo === "importo" && !campo.esempio ? t("al netto dell'IVA") : campo.esempio && t(campo.esempio)}
          disabled={disabilitato}
          list={campo.daFornitori && fornitori?.length ? "dati-fornitori" : undefined}
          autoComplete={campo.daFornitori ? "off" : undefined}
          onChange={(e) => onCambia(e.target.value)}
          className="h-9"
        />
      )}
      {fornitore && (fornitore.telefono || fornitore.email) && (
        <p className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs">
          {fornitore.referente && <span className="text-muted-foreground">{fornitore.referente}</span>}
          {fornitore.telefono && <a className="inline-flex items-center gap-1 text-primary hover:underline" href={`tel:${fornitore.telefono.replace(/\s/g, "")}`}><Phone className="size-3" aria-hidden="true" />{fornitore.telefono}</a>}
          {fornitore.email && <a className="inline-flex items-center gap-1 text-primary hover:underline" href={`mailto:${fornitore.email}`}><Mail className="size-3" aria-hidden="true" />{fornitore.email}</a>}
        </p>
      )}
      {nota && <p className="text-xs text-muted-foreground">{nota}</p>}
    </div>
  );
}

const valoriSezione = (sezione: SezioneDati, iniziali: Record<string, unknown>): Valori =>
  Object.fromEntries(sezione.campi.map((c) => [c.chiave, testoDi(iniziali[c.chiave], c.tipo)]));

function ModuloDati({ riepilogo, puoModificare }: PropsScheda) {
  const t = useT();
  const g = riepilogo.generale;
  const def = DEFINIZIONI_MODELLI[g.modello];
  const sezioni = SEZIONI_PER_MODELLO[g.modello];
  const salva = useSalvaDatiGenerale(g.id);

  const comuneIniziale = useMemo(() => ({
    cliente: g.clienteId ?? null,
    indirizzo: g.indirizzo ?? "",
    inizio: g.inizio?.slice(0, 10) ?? "",
    fine: g.fine?.slice(0, 10) ?? "",
    responsabile: g.dati?.responsabile ?? "",
    note: g.dati?.note ?? "",
  }), [g]);
  const sezioniIniziali = useMemo(() => Object.fromEntries(
    sezioni.map((s) => [s.id, valoriSezione(s, (g.dati?.[s.id] ?? {}) as Record<string, unknown>)]),
  ) as Record<SezioneId, Valori>, [g, sezioni]);
  const [comune, setComune] = useState(comuneIniziale);
  const [valoriSez, setValoriSez] = useState(sezioniIniziali);

  const comuneCambiati = (Object.keys(comuneIniziale) as (keyof typeof comuneIniziale)[]).filter((k) => (comune[k] ?? "") !== (comuneIniziale[k] ?? ""));
  const sezioniCambiate = sezioni.filter((s) => s.campi.some((c) => (valoriSez[s.id]?.[c.chiave] ?? "") !== (sezioniIniziali[s.id]?.[c.chiave] ?? "")));
  const modifiche = comuneCambiati.length + sezioniCambiate.length;
  const dateSbagliate = !!comune.inizio && !!comune.fine && comune.fine < comune.inizio;

  // Uscire con modifiche non salvate: il browser chiede conferma.
  useEffect(() => {
    if (!modifiche) return;
    const avvisa = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", avvisa);
    return () => window.removeEventListener("beforeunload", avvisa);
  }, [modifiche]);

  // La superficie vendibile: vale la somma dei m² delle unità, quando ce l'hanno (superficieOperazione).
  const conArea = sezioni.some((s) => s.id === "area");
  const unita = useUnitaGenerale(conArea && riepilogo.figlie.length > 0 ? g.id : undefined);
  const vive = unita.data ? unitaVive(unita.data.unita) : [];
  const mqUnita = vive.reduce((s, u) => s + (u.mq ?? 0), 0);
  const notaSuperficie = !conArea || vive.length === 0 ? undefined
    : mqUnita > 0 && vive.some(u => !(u.mq && u.mq > 0))
      ? "Superfici incomplete. La panoramica usa il totale vendibile inserito qui, se disponibile."
      : mqUnita > 0
      ? t("Si usa la somma delle unità: {mq} m². Questo campo conta solo se le unità non hanno i m².", { mq: mqUnita.toLocaleString("it-IT", { maximumFractionDigits: 2 }) })
      // Il cartello «le unità non hanno i m²» sta in Unità e vendite (07/12/2026): qui un rimando solo.
      : <Link className="text-primary underline" to="?scheda=unita&vista-unita=tabella">{t("Scrivi i m² delle unità")}</Link>;

  const conFornitori = puoModificare && sezioni.some((s) => s.campi.some((c) => c.daFornitori));
  const fornitori = useFornitoriAnagrafica(conFornitori);

  const annulla = () => { setComune(comuneIniziale); setValoriSez(sezioniIniziali); };
  const conferma = () => {
    if (dateSbagliate) {
      toast.error(t("La fine dei lavori viene prima dell'inizio."));
      return;
    }
    const fuori: Record<string, unknown> = {};
    for (const k of comuneCambiati) {
      const x = typeof comune[k] === "string" ? (comune[k] as string).trim() : comune[k];
      fuori[k === "cliente" ? "cliente_id" : k] = x === "" ? null : x;
    }
    for (const s of sezioniCambiate) {
      const sezione: Record<string, string | number | null> = {};
      for (const c of s.campi) {
        const scritto = valoriSez[s.id]?.[c.chiave] ?? "";
        const imprese = c.tipo === "imprese" ? impreseDaSalvare(scritto) : scritto;
        if (imprese === null) { toast.error(t("Altre imprese: a ognuna serve il nome, e la quota è un numero fino a 100.")); return; }
        const v = valoreDi(imprese, c.tipo);
        if (!v.ok) {
          toast.error(t("{campo}: scrivi un numero, ad esempio 250 o 1.250,50.", { campo: c.etichetta }));
          document.getElementById(`dati-${s.id}-${c.chiave}`)?.focus();
          return;
        }
        sezione[c.chiave] = v.valore;
      }
      fuori[s.id] = sezione;
    }
    salva.mutate(fuori, {
      onSuccess: () => toast.success(t("Dati salvati")),
      onError: (e) => toast.error(messaggioGenerale(e, "i dati")),
    });
  };

  const disab = !puoModificare || salva.isPending;
  const luogo = g.modello === "compravendita" ? t("Indirizzo dell'immobile") : g.modello === "sviluppo" ? t("Indirizzo dell'area") : t("Indirizzo del cantiere");

  const commessa = (
    <Riquadro titolo={t("La commessa")} descrizione="" cambiato={comuneCambiati.length > 0}>
      <div className="space-y-1">
        <Label htmlFor="dati-cliente" className="text-xs">{t(def.cliente.etichetta)}</Label>
        {puoModificare ? (
          <>
            <ScegliCliente id="dati-cliente" valore={comune.cliente} onCambia={(c) => setComune((x) => ({ ...x, cliente: c }))} />
            {!comune.cliente && g.cliente && <p className="text-xs text-muted-foreground">{t("{cliente} · da collegare alla rubrica", { cliente: String(g.cliente ?? "") })}</p>}
            {!comune.cliente && eImmobiliare(g.modello) && <p className="text-xs text-muted-foreground">{t("La società che compra e vende: si sceglie dalla rubrica, dove servono partita IVA e dati per fatturare.")}</p>}
          </>
        ) : <p id="dati-cliente" className="text-sm">{g.cliente ?? "—"}</p>}
      </div>
      <div className="generale-dati-indirizzo space-y-1">
        <Label htmlFor="dati-indirizzo" className="text-xs">{luogo}</Label>
        <CampoIndirizzo id="dati-indirizzo" className="h-9" value={comune.indirizzo} disabled={disab} placeholder={t("Via, numero, comune")} onChange={(v) => setComune((x) => ({ ...x, indirizzo: v }))} />
      </div>
      <div className="space-y-1">
        <Label htmlFor="dati-inizio" className="text-xs">{t("Inizio lavori")}</Label>
        <Input id="dati-inizio" type="date" className="h-9" value={comune.inizio} disabled={disab} onChange={(e) => setComune((x) => ({ ...x, inizio: e.target.value }))} />
      </div>
      <div className="space-y-1">
        <Label htmlFor="dati-fine" className="text-xs">{t("Fine lavori prevista")}</Label>
        <Input id="dati-fine" type="date" className="h-9" value={comune.fine} disabled={disab} aria-invalid={dateSbagliate || undefined} onChange={(e) => setComune((x) => ({ ...x, fine: e.target.value }))} />
        {dateSbagliate && <p className="text-xs text-destructive">{t("Viene prima dell'inizio.")}</p>}
      </div>
      <div className="space-y-1">
        <Label htmlFor="dati-responsabile" className="text-xs">{t("Chi la segue")}</Label>
        <Input id="dati-responsabile" className="h-9" value={comune.responsabile} disabled={disab} placeholder={t("es. Mario Rossi")} onChange={(e) => setComune((x) => ({ ...x, responsabile: e.target.value }))} />
      </div>
      <div className="generale-dati-note space-y-1">
        <Label htmlFor="dati-note" className="text-xs">{t("Note")}</Label>
        <Textarea id="dati-note" rows={2} className="min-h-12 resize-y" value={comune.note} disabled={disab} onChange={(e) => setComune((x) => ({ ...x, note: e.target.value }))} />
      </div>
    </Riquadro>
  );

  const riquadroSezione = (s: SezioneDati) => (
    <Riquadro key={s.id} titolo={s.titolo} descrizione={s.descrizione} cambiato={sezioniCambiate.includes(s)}>
      {s.campi.map((c) => c.tipo === "imprese" ? <CampoImprese key={c.chiave} valore={valoriSez[s.id]?.[c.chiave] ?? ""} nostra={valoriSez[s.id]?.quota_pct ?? ""} disabilitato={disab}
        onCambia={(v) => setValoriSez((x) => ({ ...x, [s.id]: { ...x[s.id], [c.chiave]: v } }))} /> : (
        <Campo
          key={c.chiave}
          id={`dati-${s.id}-${c.chiave}`}
          campo={c}
          valore={valoriSez[s.id]?.[c.chiave] ?? ""}
          onCambia={(v) => setValoriSez((x) => ({ ...x, [s.id]: { ...x[s.id], [c.chiave]: v } }))}
          disabilitato={disab}
          nota={s.id === "area" && c.chiave === "mq_vendibili" ? notaSuperficie : undefined}
          fornitori={fornitori.data}
        />
      ))}
    </Riquadro>
  );

  const accanto = sezioni.filter((s) => SEZIONI_ACCANTO[g.modello].includes(s.id));
  const sotto = sezioni.filter((s) => !SEZIONI_ACCANTO[g.modello].includes(s.id));

  return (
    <>
      {/* La commessa a sinistra, accanto le sezioni corte; sotto le altre, alla stessa altezza. */}
      <div className="grid items-start gap-2.5 lg:grid-cols-2">
        {commessa}
        {accanto.length > 0 && <div className="space-y-2.5">{accanto.map(riquadroSezione)}</div>}
      </div>
      {sotto.length > 0 && <div className="grid items-stretch gap-2.5 lg:grid-cols-2 [&>section]:h-full">{sotto.map(riquadroSezione)}</div>}
      {conFornitori && fornitori.data && fornitori.data.length > 0 && (
        <datalist id="dati-fornitori">
          {fornitori.data.map((f) => <option key={f.id} value={f.nome} />)}
        </datalist>
      )}
      {puoModificare && modifiche > 0 && (
        <div role="region" aria-label={t("Modifiche da salvare")}
          className="sticky bottom-2 z-10 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-orange-300 bg-orange-50 px-3 py-2 shadow-md dark:border-orange-500/40 dark:bg-orange-950">
          <span className="text-sm font-medium text-orange-900 dark:text-orange-100">
            {modifiche === 1 ? t("1 riquadro modificato") : t("{n} riquadri modificati", { n: modifiche })}
          </span>
          <div className="flex gap-2">
            <Button type="button" size="sm" variant="outline" onClick={annulla} disabled={salva.isPending}>{t("Annulla modifiche")}</Button>
            <Button type="button" size="sm" onClick={conferma} disabled={salva.isPending}>
              {salva.isPending && <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />}
              {salva.isPending ? t("Salvataggio…") : t("Salva modifiche")}
            </Button>
          </div>
        </div>
      )}
    </>
  );
}

export function SchedaDati(props: PropsScheda) {
  const t = useT();
  const g = props.riepilogo.generale;
  const mancanti = datiMancanti({
    modello: g.modello,
    clienteId: g.clienteId,
    indirizzo: g.indirizzo ?? null,
    inizio: g.inizio ?? null,
    fine: g.fine ?? null,
    dati: g.dati ?? {},
  });
  const campiMancanti: Record<string, { id: string; etichetta: string }> = {
    cliente: { id: "dati-cliente", etichetta: g.cliente ? t("Collega il committente alla rubrica") : t("Committente") },
    tipo: { id: "dati-appalto-tipo", etichetta: t("Appalto pubblico o privato") },
    indirizzo: { id: "dati-indirizzo", etichetta: g.modello === "sviluppo" ? t("Indirizzo dell’area") : g.modello === "compravendita" ? t("Indirizzo dell’immobile") : t("Indirizzo del cantiere") },
    inizio: { id: "dati-inizio", etichetta: t("Inizio lavori") },
    titolo: { id: "dati-titolo-tipo", etichetta: t("Titolo edilizio") },
    immobile: {
      id: g.dati?.immobile?.prezzo == null ? "dati-immobile-prezzo" : "dati-immobile-data_rogito",
      etichetta: g.dati?.immobile?.prezzo == null && !g.dati?.immobile?.data_rogito ? t("Prezzo e data del rogito") : g.dati?.immobile?.prezzo == null ? t("Prezzo d’acquisto") : t("Data del rogito"),
    },
  };
  const vaiAlCampo = (id: string) => {
    const campo = document.getElementById(id);
    campo?.scrollIntoView?.({ block: "center" });
    campo?.focus({ preventScroll: true });
  };

  return (
    <section aria-labelledby="generale-dati-titolo" className="generale-dati space-y-2.5">
      <h2 id="generale-dati-titolo" className="flex items-center gap-2 text-sm font-semibold">
        <span className="generale-section-icon"><ClipboardList className="size-4" aria-hidden="true" /></span>
        {g.modello === "appalto" ? t("Dati dell’appalto") : t("Dati dell’operazione")}
      </h2>
      {mancanti.length > 0 && (
        <div className="generale-dati-mancanti">
          <p role="status" className="flex shrink-0 items-center gap-1.5 text-xs font-semibold">
            <AlertTriangle className="size-3.5" aria-hidden="true" /> {t("Da completare · {n}", { n: mancanti.length })}
          </p>
          <ul className="flex flex-wrap gap-1.5">
            {mancanti.map(m => {
              const campo = campiMancanti[m.id];
              return (
                <li key={m.id}>
                  {campo && props.puoModificare ? (
                    <button type="button" className="generale-dati-salto" onClick={() => vaiAlCampo(campo.id)}>
                      {campo.etichetta} <ArrowDownRight className="size-3" aria-hidden="true" />
                    </button>
                  ) : <span className="generale-dati-salto">{campo?.etichetta ?? m.testo}</span>}
                </li>
              );
            })}
          </ul>
        </div>
      )}
      {/* Dopo un salvataggio il riepilogo cambia e il modulo riparte dai valori salvati. */}
      <ModuloDati key={JSON.stringify([g.clienteId, g.indirizzo, g.inizio, g.fine, g.dati ?? {}])} {...props} />
    </section>
  );
}

export const modulo: ModuloScheda = {
  pronto: true,
  titolo: "Dati",
  // Da telefono si leggono: indirizzo e figure servono anche in cantiere.
  telefono: true,
  Scheda: SchedaDati,
};
