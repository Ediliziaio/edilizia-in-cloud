/**
 * La ditta scrive i suoi prezzi: lo stesso modulo dal link personale e dal portale con accesso.
 *
 * Una voce può restare senza prezzo («la definiamo dopo») o essere esclusa («non la faccio»): sono due cose diverse,
 * e l'impresa le vede distinte. Quello che si scrive resta su questo dispositivo finché non si invia.
 */
import { useEffect, useState, type ReactNode } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { formatCurrency } from "@/lib/formatters";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import { parseAssignmentAmount } from "@/lib/orders/assignmentAmounts";
import type { RichiestaPerDitta, RispostaDitta } from "@/lib/subappaltatori/rispostaDitta";

type Bozza = { prezzi: Record<string, string>; note: Record<string, string>; escluse: string[]; messaggio: string };
const vuota: Bozza = { prezzi: {}, note: {}, escluse: [], messaggio: "" };

function leggiBozza(chiave: string): Bozza {
  try {
    const b = JSON.parse(localStorage.getItem(chiave) ?? "null") as Partial<Bozza> | null;
    return b && typeof b === "object" ? { ...vuota, ...b, escluse: Array.isArray(b.escluse) ? b.escluse : [] } : vuota;
  } catch { return vuota; }
}

export function ModuloPrezziDitta({ richiesta, parziali, invia, allegato }: {
  richiesta: RichiestaPerDitta;
  /** Falso solo dove il database pretende ancora un prezzo per ogni voce. */
  parziali: boolean;
  invia: (risposta: RispostaDitta) => Promise<unknown>;
  allegato?: ReactNode;
}) {
  const t = useT();
  const chiave = `preventivo-ditta:${richiesta.id}`;
  const [bozza, setBozza] = useState(() => leggiBozza(chiave));
  const [passo, setPasso] = useState<"prezzi" | "conferma" | "rifiuto">("prezzi");
  const [inCorso, setInCorso] = useState(false);
  const [errore, setErrore] = useState<string>();
  useEffect(() => {
    try { localStorage.setItem(chiave, JSON.stringify(bozza)); } catch { /* Senza memoria locale si compila lo stesso. */ }
  }, [chiave, bozza]);

  const escluse = new Set(bozza.escluse);
  const prezzi: Record<string, number> = {};
  const errate = new Set<string>();
  let centesimi = 0;
  for (const r of richiesta.righe) {
    const scritto = bozza.prezzi[r.id]?.trim();
    if (!scritto || escluse.has(r.id)) continue;
    const prezzo = parseAssignmentAmount(scritto, 2);
    if (prezzo == null || !(prezzo > 0) || prezzo >= 1e9) { errate.add(r.id); continue; }
    prezzi[r.id] = prezzo;
    centesimi += Math.round(prezzo * r.quantita * 100);
  }
  const quotate = Object.keys(prezzi).length;
  const daDefinire = richiesta.righe.filter((r) => prezzi[r.id] == null && !escluse.has(r.id)).length;
  const pronta = quotate > 0 && !errate.size && (parziali || quotate === richiesta.righe.length);
  const misura = (n: number) => new Intl.NumberFormat(intlCampo(), { maximumFractionDigits: 3 }).format(n);

  const spedisci = async (risposta: RispostaDitta) => {
    if (inCorso) return;
    setInCorso(true); setErrore(undefined);
    try {
      await invia(risposta);
      try { localStorage.removeItem(chiave); } catch { /* niente da togliere */ }
    } catch (e) {
      setErrore(e instanceof Error ? e.message : t("Offerta non registrata."));
      setInCorso(false);
    }
  };
  const messaggio = bozza.messaggio.trim() || undefined;
  const offerta = (): RispostaDitta => ({
    prezzi, messaggio, escluse: richiesta.righe.filter((r) => escluse.has(r.id)).map((r) => r.id),
    note: Object.fromEntries(richiesta.righe.flatMap((r) => bozza.note[r.id]?.trim() ? [[r.id, bozza.note[r.id].trim()]] : [])),
  });
  const avviso = errore && <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">{errore}</p>;

  if (passo === "rifiuto") return <div className="space-y-3">
    <h2 className="text-base font-semibold">{t("Non partecipate a questa richiesta?")}</h2>
    <p className="text-sm text-muted-foreground">{t("L’impresa lo saprà subito. Fino alla scadenza potete ancora cambiare idea.")}</p>
    <label className="block space-y-1 text-sm">{t("Motivo (facoltativo)")}
      <Textarea rows={3} maxLength={1000} disabled={inCorso} value={bozza.messaggio} onChange={(e) => setBozza((b) => ({ ...b, messaggio: e.target.value }))} /></label>
    {avviso}
    <div className="flex flex-wrap gap-2">
      <Button variant="outline" className="h-11 flex-1" disabled={inCorso} onClick={() => setPasso("prezzi")}>{t("Indietro")}</Button>
      <Button className="h-11 flex-1" disabled={inCorso} onClick={() => void spedisci({ rifiuto: true, messaggio })}>
        {inCorso && <Loader2 className="size-4 animate-spin" aria-hidden="true" />}{t("Non partecipo")}</Button>
    </div>
  </div>;

  if (passo === "conferma") return <div className="space-y-3">
    <h2 className="text-base font-semibold">{t("Controllate e inviate")}</h2>
    <dl className="divide-y rounded-xl border text-sm">
      <div className="flex justify-between gap-3 px-3 py-2.5"><dt>{t("Totale IVA esclusa")}</dt><dd className="text-base font-semibold tabular-nums">{formatCurrency(centesimi / 100)}</dd></div>
      <div className="flex justify-between gap-3 px-3 py-2.5"><dt>{t("Voci con prezzo")}</dt><dd className="tabular-nums">{quotate}/{richiesta.righe.length}</dd></div>
      {escluse.size > 0 && <div className="flex justify-between gap-3 px-3 py-2.5"><dt>{t("Voci che non fate")}</dt><dd className="tabular-nums">{escluse.size}</dd></div>}
      {daDefinire > 0 && <div className="flex justify-between gap-3 px-3 py-2.5 text-orange-800"><dt>{t("Voci ancora senza prezzo")}</dt><dd className="tabular-nums">{daDefinire}</dd></div>}
    </dl>
    <p className="text-sm text-muted-foreground">{t("Dopo l’invio i prezzi non si possono più cambiare da qui.")}</p>
    {avviso}
    <div className="flex flex-wrap gap-2">
      <Button variant="outline" className="h-11 flex-1" disabled={inCorso} onClick={() => setPasso("prezzi")}>{t("Correggi")}</Button>
      <Button className="h-11 flex-1" disabled={inCorso} onClick={() => void spedisci(offerta())}>
        {inCorso && <Loader2 className="size-4 animate-spin" aria-hidden="true" />}{t("Invia offerta")}</Button>
    </div>
  </div>;

  return <div className="space-y-3">
    <p className="text-sm text-muted-foreground">{t("Inserisci i prezzi unitari in euro, IVA esclusa.")}{parziali && <> {t("Le voci lasciate vuote restano da definire.")}</>}</p>
    <ul className="divide-y rounded-xl border">
      {richiesta.righe.map((r, i) => {
        const esclusa = escluse.has(r.id);
        const nota = bozza.note[r.id];
        return <li key={r.id} className="space-y-2 px-3 py-3">
          {r.fase && r.fase !== richiesta.righe[i - 1]?.fase && <p className="text-xs font-semibold text-primary">{r.fase}</p>}
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 flex-1 text-sm">
              <p className={esclusa ? "break-words text-muted-foreground line-through" : "break-words"}>{r.descrizione}</p>
              <p className="mt-0.5 text-xs text-muted-foreground">{misura(r.quantita)} {r.unita} · {richiesta.attivita || t(r.comprende === "fornitura_e_posa" ? "Fornitura e posa" : "Solo posa")}</p>
            </div>
            {!esclusa && <div className="w-32 shrink-0">
              <Input inputMode="decimal" className="h-11 text-right text-base tabular-nums" aria-label={t("Prezzo offerto per {voce}", { voce: r.descrizione })}
                placeholder={`€ / ${r.unita || t("unità")}`} aria-invalid={errate.has(r.id) || undefined} value={bozza.prezzi[r.id] ?? ""}
                onChange={(e) => setBozza((b) => ({ ...b, prezzi: { ...b.prezzi, [r.id]: e.target.value } }))} />
              {prezzi[r.id] != null && <p className="mt-0.5 text-right text-xs tabular-nums text-muted-foreground">{formatCurrency(Math.round(prezzi[r.id] * r.quantita * 100) / 100)}</p>}
            </div>}
          </div>
          {errate.has(r.id) && <p role="alert" className="text-xs text-destructive">{t("Questo prezzo non si legge: scrivilo come 12,50.")}</p>}
          {parziali && <div className="flex flex-wrap items-center gap-x-4 text-sm">
            <label className="inline-flex min-h-9 items-center gap-2"><input type="checkbox" className="size-4 accent-primary" checked={esclusa}
              aria-label={t("Non facciamo: {voce}", { voce: r.descrizione })}
              onChange={() => setBozza((b) => ({ ...b, escluse: esclusa ? b.escluse.filter((id) => id !== r.id) : [...b.escluse, r.id] }))} />{t("Non la facciamo")}</label>
            {nota === undefined && <button type="button" className="min-h-9 text-primary underline-offset-2 hover:underline" aria-label={t("Aggiungi una nota a {voce}", { voce: r.descrizione })}
              onClick={() => setBozza((b) => ({ ...b, note: { ...b.note, [r.id]: "" } }))}>{t("Aggiungi una nota")}</button>}
          </div>}
          {parziali && nota !== undefined && <Input className="h-11" maxLength={500} aria-label={t("Nota su {voce}", { voce: r.descrizione })} placeholder={t("Nota per l’impresa")}
            value={nota} onChange={(e) => setBozza((b) => ({ ...b, note: { ...b.note, [r.id]: e.target.value } }))} />}
        </li>;
      })}
    </ul>
    {parziali && <label className="block space-y-1 text-sm">{t("Messaggio per l’impresa (facoltativo)")}
      <Textarea rows={2} maxLength={1000} value={bozza.messaggio} onChange={(e) => setBozza((b) => ({ ...b, messaggio: e.target.value }))} /></label>}
    {allegato}
    <div className="sticky bottom-0 -mx-1 space-y-2 border-t bg-background px-1 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3">
      <p className="flex items-baseline justify-between gap-3 text-sm"><span>{t("{n} di {totale} voci quotate", { n: quotate, totale: richiesta.righe.length })}</span>
        <strong className="text-base tabular-nums">{formatCurrency(centesimi / 100)}</strong></p>
      <div className="flex gap-2">
        {parziali && <Button variant="outline" className="h-11" onClick={() => setPasso("rifiuto")}>{t("Non partecipo")}</Button>}
        <Button className="h-11 flex-1" disabled={!pronta} onClick={() => setPasso("conferma")}>{t("Rivedi offerta")}</Button>
      </div>
    </div>
  </div>;
}
