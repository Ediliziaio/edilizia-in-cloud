/**
 * «Leggi la foto del prospetto»: il foglio della parete con le quote a penna diventa
 * una lista di punti proposti per la parete aperta. Niente entra in pianta da solo:
 * ogni riga si spunta o si toglie, e ciò che non era scritto sul foglio è segnato «~».
 */
import { useRef, useState } from "react";
import { toast } from "sonner";
import { Camera, Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { inBase64, preparaImmagine } from "@/components/planimetrie/editor/generazione";
import { proposteDaProspetto, type EsitoDaProspetto } from "@/lib/planimetrie/prospettoDaLettura";
import type { PareteLocale } from "@/lib/planimetrie/prospettoInterno";
import { leggiLetturaProspetto, type LetturaProspetto } from "../../../shared/planimetrie/letturaProspetto.ts";
import type { Elemento } from "../../../shared/planimetrie/modello.ts";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { messaggioErrore } from "@/lib/messaggioErrore";

const numero = (v: number) => (Math.round(v * 10) / 10).toString().replace(".", ",");

export interface LeggiFotoProspettoProps {
  companyId: string;
  parete: PareteLocale;
  localeId: string;
  esistenti: readonly Elemento[];
  /** Altezza del rivestimento scritta in pianta, per dire se il foglio ne porta un'altra. */
  rivestimentoInPianta?: number;
  onAggiungi: (elemento: Elemento) => void;
}

export function LeggiFotoProspetto({ companyId, parete, localeId, esistenti, rivestimentoInPianta, onAggiungi }: LeggiFotoProspettoProps) {
  const t = useT();
  const file = useRef<HTMLInputElement>(null);
  const [inCorso, setInCorso] = useState(false);
  const [letto, setLetto] = useState<{ lettura: LetturaProspetto; esito: EsitoDaProspetto; parete: string } | null>(null);
  const [scelti, setScelti] = useState<Set<string>>(new Set());
  // Il motivo di una lettura fallita resta scritto sotto il pulsante: l'avviso a comparsa sparisce in pochi secondi.
  const [errore, setErrore] = useState<{ testo: string; parete: string } | null>(null);

  const leggi = async (foto: File | undefined) => {
    if (!foto || inCorso) return;
    setInCorso(true);
    setErrore(null);
    const fallita = (testo: string) => { toast.error(testo); setErrore({ testo, parete: parete.lettera }); };
    try {
      const pronta = await preparaImmagine(foto);
      if (!pronta) { fallita(t("Serve una foto (JPG o PNG) del prospetto.")); return; }
      const { data, error } = await supabase.functions.invoke("planimetria-genera", {
        body: { company_id: companyId, ingresso: "prospetto", mime: pronta.mime, file_base64: await inBase64(pronta.file), larghezza: pronta.larghezza, altezza: pronta.altezza },
      });
      let corpo: unknown = data;
      const risposta = (error as { context?: Response } | null)?.context;
      if (error && risposta && typeof risposta.json === "function") corpo = await risposta.json().catch((): unknown => null);
      const r = corpo as { success?: boolean; prospetto?: unknown; messaggio?: string; stato_credito?: string } | null;
      if (!r?.success || !r.prospetto) {
        const credito = r?.stato_credito === "rimborsato" ? t("Il credito è stato rimborsato.") : r?.stato_credito === "non_addebitato" ? t("Nessun credito è stato addebitato.") : "";
        fallita(`${r?.messaggio ?? t("La foto non è stata letta.")} ${credito}`.trim());
        return;
      }
      const lettura = leggiLetturaProspetto(r.prospetto);
      const esito = proposteDaProspetto(lettura, parete, localeId, esistenti, `pr${Date.now().toString(36)}`);
      setLetto({ lettura, esito, parete: parete.lettera });
      setScelti(new Set(esito.proposte.filter(x => !x.giaPresente).map(x => x.elemento.id)));
    } catch (e) {
      fallita(messaggioErrore(e, t("La foto non è stata letta.")));
    } finally {
      setInCorso(false);
      if (file.current) file.current.value = "";
    }
  };

  const aggiungi = () => {
    if (!letto) return;
    const daMettere = letto.esito.proposte.filter(x => scelti.has(x.elemento.id));
    daMettere.forEach(x => onAggiungi(x.elemento));
    toast.success(t(daMettere.length === 1 ? "{n} elemento aggiunto alla parete" : "{n} elementi aggiunti alla parete", { n: daMettere.length }));
    setLetto(null);
  };

  const mostra = letto && letto.parete === parete.lettera ? letto : null;
  const scarto = mostra?.esito.scartoLarghezzaCm ?? null;
  const rivestimento = mostra?.esito.altezzaRivestimentoCm ?? null;
  const note = mostra ? [...mostra.lettura.avvisi, ...mostra.lettura.dubbi.map(d => `${d.descrizione}${d.valori_cm.length > 1 ? ` (${d.valori_cm.map(numero).join(" / ")})` : ""}`), ...mostra.esito.scartati] : [];

  return (
    <section className="space-y-1.5">
      <input ref={file} type="file" accept="image/*" className="hidden" onChange={ev => void leggi(ev.target.files?.[0])} />
      <Button size="sm" variant="outline" className="h-9 w-full justify-start gap-1.5 px-2 text-xs" disabled={inCorso} onClick={() => file.current?.click()}
        title={t("Costa 1 credito, rimborsato se la foto non si legge")}>
        {inCorso ? <Loader2 className="h-4 w-4 animate-spin" /> : <Camera className="h-4 w-4" />}
        {inCorso ? t("Leggo le quote del foglio…") : t("Leggi la foto del prospetto di questa parete")}
      </Button>
      {errore && errore.parete === parete.lettera && !inCorso && <p role="alert" className="text-xs text-destructive">{errore.testo}</p>}
      {mostra && (
        <div className="space-y-1.5 rounded-md border p-2">
          <p className="text-xs font-medium">{mostra.lettura.titolo ?? t("Prospetto letto")} · {t("parete")} {parete.lettera}</p>
          {scarto !== null && Math.abs(scarto) > 2 && (
            <p className="text-xs text-amber-700">{t("Sul foglio la parete è larga {a} cm, in pianta {b} cm: controlla di aver scelto la parete giusta.", { a: numero(parete.lunghezza + scarto), b: numero(parete.lunghezza) })}</p>
          )}
          {rivestimento !== null && rivestimentoInPianta !== undefined && Math.abs(rivestimento - rivestimentoInPianta) > 0.5 && (
            <p className="text-xs text-amber-700">{t("Sul foglio il rivestimento arriva a H {a}, in pianta a H {b}.", { a: numero(rivestimento), b: numero(rivestimentoInPianta) })}</p>
          )}
          {mostra.esito.proposte.length === 0 && <p className="text-xs text-muted-foreground">{t("Sul foglio non ho trovato punti da mettere su questa parete.")}</p>}
          <ul className="max-h-56 space-y-1 overflow-y-auto">
            {mostra.esito.proposte.map(x => (
              <li key={x.elemento.id}>
                <label className="flex cursor-pointer items-center gap-2 text-sm">
                  <Checkbox checked={scelti.has(x.elemento.id)} onCheckedChange={v => setScelti(s => { const n = new Set(s); if (v === true) n.add(x.elemento.id); else n.delete(x.elemento.id); return n; })} />
                  <span className="min-w-0 flex-1 truncate">{x.nome}{x.giaPresente ? ` · ${t("già in pianta")}` : ""}</span>
                  <span className="shrink-0 tabular-nums text-xs text-muted-foreground">{x.stimata ? "~" : ""}{numero(x.u)}{x.z !== null ? ` · H ${numero(x.z)}` : ""}</span>
                </label>
              </li>
            ))}
          </ul>
          {note.length > 0 && (
            <details className="text-xs text-muted-foreground">
              <summary className="cursor-pointer">{t(note.length === 1 ? "{n} cosa da controllare" : "{n} cose da controllare", { n: note.length })}</summary>
              <ul className="mt-1 list-inside list-disc space-y-0.5">{note.map(n => <li key={n}>{n}</li>)}</ul>
            </details>
          )}
          <p className="text-[11px] text-muted-foreground">{t("«~» = misura non scritta sul foglio, stimata dal disegno. Dopo l'aggiunta ogni punto si sposta e si corregge come gli altri.")}</p>
          <div className="flex gap-1.5">
            <Button size="sm" className="h-9 flex-1" disabled={scelti.size === 0} onClick={aggiungi}>{t(scelti.size === 1 ? "Aggiungi {n} elemento" : "Aggiungi {n} elementi", { n: scelti.size })}</Button>
            <Button size="sm" variant="ghost" className="h-9" onClick={() => setLetto(null)}>{t("Scarta")}</Button>
          </div>
        </div>
      )}
    </section>
  );
}
