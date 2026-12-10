import { Button } from "@/components/ui/button";
import type { DDTRigaNuova } from "@/hooks/useDDTRicezione";
import type { TestataBolla } from "@/lib/ddt/righeBolla";
import { preparaProposta, revisioneLettura } from "@/lib/ddt/revisioneLettura";
import { indiceFonteRiga, normalizzaEvidenze, type EvidenzaDocumento } from "@/lib/ddt/evidenzeLettura";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";

type Oggetto = Record<string, unknown>;
const oggetto = (value: unknown): Oggetto => value && typeof value === "object" && !Array.isArray(value) ? value as Oggetto : {};

/** Informazioni della stessa merce: non cambiano la quantità scelta nell'editor. */
function alternativeRiga(lettura: unknown, riga: DDTRigaNuova, fonti: EvidenzaDocumento[]) {
  const originale = oggetto(riga.ai_originale), indice = indiceFonteRiga(lettura, riga);
  const righe = oggetto(lettura).righe_merce;
  const elenco = Array.isArray(righe) ? righe.map(oggetto) : [];
  const corrispondenze = indice === null ? [] : elenco.filter(r => r._indice_ocr === indice);
  // La posizione attuale dell'editor e l'ordine del JSON non identificano la riga originale.
  const grezza = corrispondenze.length === 1 ? corrispondenze[0] : {};
  const alternative = Array.isArray(originale.quantita_alternative) ? originale.quantita_alternative : grezza.quantita_alternative;
  if (!Array.isArray(alternative)) return [];
  return alternative.slice(0, 8).flatMap((value, i) => {
    const a = oggetto(value);
    const quantita = typeof a.quantita === "number" && Number.isFinite(a.quantita) ? a.quantita : null;
    const unita = typeof a.unita_misura === "string" ? a.unita_misura.trim().slice(0, 40) : "";
    const testo = typeof a.testo === "string" ? a.testo.trim().slice(0, 800) : "";
    if (quantita === null && !unita && !testo) return [];
    const campo = indice === null ? null : `righe_merce.${indice}.quantita_alternative.${i}`;
    // Non attribuire all'alternativa la fonte della sola quantità primaria.
    const fonte = campo ? fonti.find(f => f.campo === campo || ["quantita", "unita_misura", "testo"].some(k => f.campo === `${campo}.${k}`)) : undefined;
    return [{ indice: i, quantita, unita, testo, fonte }];
  });
}

export function RevisioneLetturaBolla({lettura, testata, righe, onTestataChange, onRigheChange, onFonte, disabled}: {
  lettura: unknown; testata: TestataBolla; righe: DDTRigaNuova[];
  onTestataChange: (p: Partial<TestataBolla>) => void; onRigheChange: (r: DDTRigaNuova[]) => void;
  onFonte: (e: EvidenzaDocumento) => void; disabled?: boolean;
}) {
  const t = useT(), revisione = revisioneLettura(lettura);
  const fonti = normalizzaEvidenze(oggetto(lettura).evidenze);
  const alternative = righe.flatMap((riga, i) => {
    const valori = alternativeRiga(lettura, riga, fonti);
    return valori.length ? [{ numero: i + 1, valori }] : [];
  });
  const incompleta = oggetto(oggetto(lettura).revisione).completa === false;
  const daControllare = incompleta || revisione.rilettura || revisione.problemi.length > 0 || revisione.proposte.length > 0;
  if (!daControllare && !alternative.length) return null;
  return <section className={`space-y-2 rounded-lg border p-3 text-sm ${daControllare ? "border-amber-200 bg-amber-50/50" : "border-border bg-muted/20"}`} aria-label={t("Controllo della lettura")}>
    <p className="font-medium">{t("Controllo della lettura")}</p>
    {incompleta && <p className="text-xs">{t("Lettura incompleta: confronta pagine e dati con l'originale prima di confermare.")}</p>}
    {revisione.rilettura && <p className="text-xs text-muted-foreground">{t("È stata eseguita una seconda lettura. Controlla le proposte sull'originale prima di applicarle.")}</p>}
    {revisione.problemi.length > 0 && <ul className="list-disc space-y-1 pl-4 text-xs">{revisione.problemi.map((p, i) => <li key={i}>{p.messaggio}</li>)}</ul>}
    {alternative.map(riga => <div key={riga.numero} role="group" aria-label={t("Quantità alternative riga {n}", { n: riga.numero })} className="rounded-md border bg-background p-2">
      <p className="text-xs font-medium">{t("Riga {n} · Quantità riportate anche in {unita}", { n: riga.numero,
        unita: [...new Set(riga.valori.map(v => v.unita).filter(Boolean))].join(", ") || t("altre unità") })}</p>
      <ul className="mt-1 space-y-1">{riga.valori.map(a => <li key={a.indice} className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="tabular-nums">{a.quantita === null ? "—" : a.quantita.toLocaleString(intlCampo(), { maximumFractionDigits: 20 })}{a.unita ? ` ${a.unita}` : ""}</span>
        {a.testo && <span className="break-words text-xs text-muted-foreground">{a.testo}</span>}
        {a.fonte && <Button type="button" size="sm" variant="outline" onClick={() => onFonte(a.fonte!)}>{t("Vedi fonte")}</Button>}
      </li>)}</ul>
    </div>)}
    {revisione.proposte.map((p, i) => {
      const modifica = preparaProposta(p, lettura, testata, righe);
      const nomi: Record<string, string> = {
        numero_ddt: t("Numero"), data_ddt: t("Data"), descrizione: t("Descrizione"),
        codice_articolo: t("Codice"), unita_misura: t("Unità di misura"), quantita: t("Quantità"),
        prezzo_unitario_eur: t("Prezzo unitario"), importo_eur: t("Importo"), iva_percentuale: t("IVA"),
        partita_iva: t("Partita IVA"), ragione_sociale: t("Ragione sociale"), indirizzo: t("Indirizzo"),
        note_libere: t("Note"), note: t("Note"),
      };
      const riga = /^righe_merce\.(\d+)\./.exec(p.campo);
      const nome = nomi[p.campo.split(".").at(-1) ?? ""] ?? t("Da verificare");
      const correnti = riga ? righe.flatMap((r, i) => indiceFonteRiga(lettura, r) === Number(riga[1]) ? [i + 1] : []) : [];
      const etichetta = riga ? `${correnti.length === 1 ? `${t("Riga")} ${correnti[0]}` : t("Riga originale {n}", { n: Number(riga[1]) + 1 })} · ${nome}` : nome;
      return <div key={i} className="rounded-md border bg-background p-2">
        <p className="text-xs font-medium">{etichetta}</p>
        <p className="break-words text-sm"><span className="text-muted-foreground">{String(p.prima ?? "—")}</span> → <strong>{String(p.dopo ?? "—")}</strong></p>
        <div className="mt-1 flex flex-wrap items-center gap-2">
          <Button type="button" size="sm" variant="outline" onClick={() => onFonte(p.fonte)}>{t("Vedi fonte")}</Button>
          <Button type="button" size="sm" disabled={disabled || !modifica} onClick={() => {
            // Ricalcolo al clic: un aggiornamento dell'editor non va sovrascritto.
            const attuale = preparaProposta(p, lettura, testata, righe);
            if (attuale?.testata) onTestataChange(attuale.testata);
            if (attuale?.righe) onRigheChange(attuale.righe);
          }}>{t("Applica proposta")}</Button>
          {!modifica && <span className="text-xs text-muted-foreground">{t("Campo modificato o da verificare manualmente")}</span>}
        </div>
      </div>;
    })}
  </section>;
}
