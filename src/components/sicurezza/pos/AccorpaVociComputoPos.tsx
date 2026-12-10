import { useId, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";
import { creaAccorpamentoPos, verificaAccorpamentoPos, type ContestoAccorpamentoPos } from "@/lib/sicurezza/posAccorpamento";
import type { SelezioneFontePos } from "@/lib/sicurezza/proposteLavorazioniPos";
import { testoIntegraleVoceComputoPos } from "../../../../supabase/functions/_shared/posFontiScheda";
import type { Lavorazione } from "../../../../supabase/functions/_shared/posModello";
import { SCHEDE_STANDARD_POS } from "../../../../supabase/functions/_shared/posSchedeStandard";

export interface AccorpaVociComputoPosProps {
  selezioni: SelezioneFontePos[];
  lavorazioni: Lavorazione[];
  ditte: string[];
  onConferma: (lavorazione: Lavorazione) => void;
  onAnnulla: () => void;
}

/** Each changed source/context starts a new confirmation. Returning A→B→A
 * cannot resurrect a checkbox confirmed for an earlier source snapshot. */
export function AccorpaVociComputoPos(props: AccorpaVociComputoPosProps) {
  const identita = useMemo(() => JSON.stringify([props.selezioni, props.lavorazioni, props.ditte]), [props.selezioni, props.lavorazioni, props.ditte]);
  return <ContestoAccorpa key={identita} {...props} />;
}

function ContestoAccorpa({ selezioni, lavorazioni, ditte, onConferma, onAnnulla }: AccorpaVociComputoPosProps) {
  const t = useT(), id = useId();
  const lingua = intlCampo();
  const numeri = useMemo(() => new Intl.NumberFormat(lingua, { maximumFractionDigits: 20 }), [lingua]);
  const [contesto, setContesto] = useState<Omit<ContestoAccorpamentoPos, "confermato">>({ titolo: "", fase: "", zona: "", modalita: "" });
  let errore: string | null;
  try { errore = verificaAccorpamentoPos(selezioni, lavorazioni, ditte).errore; }
  catch (e) { errore = e instanceof Error ? e.message : "Impossibile verificare le voci selezionate."; }
  const completo = Object.values(contesto).every(v => !!v.trim());
  const standard = SCHEDE_STANDARD_POS.find(s => s.id === selezioni[0]?.standardId);
  const impresa = (scelta?: string) => scelta === "diretto" ? t("Impresa di questo POS") : scelta?.startsWith("ditta:") ? scelta.slice(6) : t("Da assegnare");
  const campo = (nome: keyof typeof contesto, titolo: string, massimo: number, area = false) => <div className="space-y-1">
    <Label htmlFor={`${id}-${nome}`}>{t(titolo)}</Label>
    {area ? <Textarea id={`${id}-${nome}`} rows={3} maxLength={massimo} required value={contesto[nome]} onChange={e => setContesto(v => ({ ...v, [nome]: e.target.value }))} /> :
      <Input id={`${id}-${nome}`} maxLength={massimo} required value={contesto[nome]} onChange={e => setContesto(v => ({ ...v, [nome]: e.target.value }))} />}
  </div>;

  return <section aria-label={t("Anteprima della scheda accorpata")} className="min-h-0 space-y-4 overflow-y-auto px-5 py-4">
    <div className="space-y-1">
      <h3 className="text-base font-semibold">{t("Accorpa voci del computo")}</h3>
      <p className="text-sm text-muted-foreground">{t("Controlla tutte le righe originali e dichiara il contesto comune. Le quantità restano separate, senza totali o conversioni.")}</p>
      <p className="text-xs text-muted-foreground">{t("Da 2 a 20 voci dello stesso computo. La nuova scheda resta una bozza da verificare.")}</p>
    </div>
    {errore && <p role="alert" className="rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">{t(errore)}</p>}
    <div className="grid gap-3 rounded-lg border p-3 sm:grid-cols-2">
      {campo("titolo", "Titolo della scheda accorpata", 200)}
      {campo("fase", "Fase operativa comune", 200)}
      {campo("zona", "Zona di esecuzione comune", 500)}
      {campo("modalita", "Modalità operative comuni", 500, true)}
    </div>
    <section aria-label={t("Righe originali da accorpare")} className="rounded-lg border">
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b px-3 py-2">
        <h4 className="text-sm font-semibold">{t("Righe originali da accorpare")}</h4>
        <span className="text-xs text-muted-foreground">{t("{n} selezioni · limite 20", { n: selezioni.length })}</span>
      </div>
      {standard && <p className="border-b bg-muted/30 px-3 py-2 text-xs">{t("Scheda standard")}: {t(standard.titolo)}</p>}
      <ol className="divide-y">
        {selezioni.map((s, indice) => <li key={`${s.voce.chiave}-${indice}`} className="space-y-2 px-3 py-3 text-sm">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <p className="font-medium">{t("Voce selezionata {n}", { n: indice + 1 })}</p>
            <p className="text-xs text-muted-foreground">{t("Impresa")}: {impresa(s.assegnazione)}</p>
          </div>
          <p className="break-words text-xs text-muted-foreground">{t("Fonte")}: {s.voce.computo?.titolo || s.voce.titolo}</p>
          {!s.voce.computo?.voci.length && <p className="whitespace-pre-wrap break-words">{s.voce.titolo}</p>}
          {s.voce.computo?.voci.map((v, i) => <div key={`${v.id}-${i}`} className="space-y-1">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <p className="break-words text-xs font-medium">{[v.codice, v.capitolo].filter(Boolean).join(" · ") || v.titolo}</p>
              <p className="text-xs">{t("Quantità")}: {typeof v.quantita === "number" && Number.isFinite(v.quantita) ? numeri.format(v.quantita) : "—"} {v.unita || "—"}</p>
            </div>
            {typeof v.descrizione_integrale === "string" && testoIntegraleVoceComputoPos(v) !== null ? <p className="whitespace-pre-wrap break-words">{testoIntegraleVoceComputoPos(v)}</p> :
              <p className="text-sm text-destructive">{t("Descrizione integrale non disponibile per questa riga.")}</p>}
          </div>)}
        </li>)}
      </ol>
    </section>
    <ConfermaAccorpa key={JSON.stringify(contesto)} selezioni={selezioni} lavorazioni={lavorazioni} ditte={ditte} contesto={contesto}
      completo={completo && !errore} onConferma={onConferma} onAnnulla={onAnnulla} />
  </section>;
}

function ConfermaAccorpa({ selezioni, lavorazioni, ditte, contesto, completo, onConferma, onAnnulla }: AccorpaVociComputoPosProps & {
  contesto: Omit<ContestoAccorpamentoPos, "confermato">; completo: boolean;
}) {
  const t = useT();
  const [confermato, setConfermato] = useState(false);
  const [errore, setErrore] = useState<string | null>(null);
  const [eseguito, setEseguito] = useState(false);
  const lock = useRef(false);
  const conferma = () => {
    if (!completo || !confermato || lock.current) return;
    lock.current = true; setErrore(null);
    try {
      const lavoro = creaAccorpamentoPos(selezioni, lavorazioni, ditte, { ...contesto, confermato });
      onConferma(lavoro); setEseguito(true);
    } catch (e) {
      lock.current = false; setConfermato(false);
      setErrore(e instanceof Error ? e.message : "Impossibile preparare la scheda accorpata.");
    }
  };
  return <div className="space-y-3">
    <label className="flex items-start gap-2 text-sm">
      <Checkbox checked={confermato} disabled={!completo || eseguito} onCheckedChange={v => setConfermato(v === true)} />
      <span>{t("Ho verificato che queste righe riguardano la stessa lavorazione, nella stessa fase e zona, con modalità operative compatibili.")}</span>
    </label>
    <p className="text-xs text-muted-foreground">{t("La conferma riguarda l’accorpamento delle fonti. Non approva rischi, misure o contenuti del POS.")}</p>
    {errore && <p role="alert" className="text-sm text-destructive">{t(errore)}</p>}
    <div className="flex flex-wrap justify-end gap-2 border-t pt-3">
      <Button type="button" variant="outline" onClick={onAnnulla}>{t("Indietro")}</Button>
      <Button type="button" disabled={!completo || !confermato || eseguito} onClick={conferma}>{t("Conferma accorpamento")}</Button>
    </div>
  </div>;
}
