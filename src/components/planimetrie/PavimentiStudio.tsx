import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { leggiPrezzoEuro } from "@/lib/planimetrie/preventivoDaPianta";
import {
  configuraPavimento,
  mqConSfrido,
} from "@/lib/planimetrie/fornituraPavimento";
import {
  importiLavorazioni,
  type RigaStudio,
} from "@/lib/planimetrie/studioImmobiliare";
import type { Planimetria } from "../../../shared/planimetrie/modello";
const euro = new Intl.NumberFormat("it-IT", {
  style: "currency",
  currency: "EUR",
});
const mostra = (n?: number) =>
  n === undefined ? "" : String(n).replace(".", ",");
type Props = {
  documento: Planimetria;
  variante: string;
  righe: RigaStudio[];
  /** Le stesse righe coi prezzi proposti: servono al totale della variante, che così è quello del resto della pagina. */
  quotate?: RigaStudio[];
  salva: (doc: Planimetria, r: RigaStudio) => Promise<void>;
};

export function PavimentiStudio(props: Props) {
  const t = useT();
  const pose = props.righe.filter((r) => r.pavimento?.tipo === "posa");
  const [indice, setIndice] = useState(0);
  const [budget, setBudget] = useState("");
  const r = pose[indice] ?? pose[0];
  if (!r) return null;
  const fornitura = props.righe.find(
    (l) =>
      l.livelloId === r.livelloId &&
      l.riferimento?.id === r.riferimento?.id &&
      l.pavimento?.tipo === "fornitura",
  );
  return (
    <details className="rounded-xl border bg-card p-4">
      <summary className="cursor-pointer font-semibold">
        {t("Pavimenti · fornitura, posa e budget")}
      </summary>
      <p className="my-2 text-sm text-muted-foreground">
        {t(
          "Separa la fornitura dalla posa. Inserisci solo il costo della manodopera nella posa. Lascia vuoti i prezzi da definire.",
        )}
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-sm">
          {t("Piano e ambiente")}
          <select
            className="block h-10 w-full rounded-md border bg-background px-2"
            value={indice}
            onChange={(e) => setIndice(Number(e.target.value))}
          >
            {pose.map((l, i) => (
              <option key={i} value={i}>
                {l.piano} · {l.descrizione}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm">
          {t("Budget variante senza IVA (€) · simulazione")}
          <Input
            inputMode="decimal"
            value={budget}
            placeholder={t("Facoltativo")}
            onChange={(e) => setBudget(e.target.value)}
          />
        </label>
      </div>
      <Dettaglio
        key={JSON.stringify([r.livelloId, r.id])}
        {...props}
        r={r}
        fornitura={fornitura}
        budget={budget}
      />
    </details>
  );
}
function Dettaglio({
  documento,
  variante,
  righe,
  quotate = righe,
  salva,
  r,
  fornitura,
  budget,
}: Props & { r: RigaStudio; fornitura?: RigaStudio; budget: string }) {
  const t = useT();
  const [s, setS] = useState(mostra(r.pavimento?.sfrido ?? 10));
  const [m, setM] = useState(mostra(fornitura?.prezzo?.importo));
  const [p, setP] = useState(mostra(r.prezzo?.importo));
  const [alternativa, setAlternativa] = useState("");
  const [busy, setBusy] = useState(false);
  const [errore, setErrore] = useState("");
  const [conferma, setConferma] = useState(false);
  const esistente = !!(
    r.prezzo ||
    fornitura?.prezzo ||
    r.pavimento?.cambiato ||
    fornitura?.misuraConfermata ||
    fornitura?.riscontroScaduto
  );
  const sfrido = leggiPrezzoEuro(s),
    materiale = leggiPrezzoEuro(m),
    posa = leggiPrezzoEuro(p),
    limite = leggiPrezzoEuro(budget);
  if (r.quantita === null || r.riscontroScaduto || r.quantificazioneSospesa)
    return (
      <p className="mt-3 text-orange-800">
        {t("Verifica prima la misura di posa.")}
      </p>
    );
  const mq = r.quantita;
  const valido =
    sfrido !== null &&
    sfrido <= 100 &&
    (!m.trim() || materiale !== null) &&
    (!p.trim() || posa !== null);
  const conservaMisura = !!fornitura?.misuraConfermata && sfrido === r.pavimento?.sfrido && !r.pavimento?.cambiato;
  const quantita = !valido ? null : conservaMisura ? fornitura!.quantita : mqConSfrido(mq, sfrido!);
  const acquisto =
    quantita !== null && materiale !== null
      ? Math.round(quantita * materiale * 100) / 100
      : null;
  const lavoro = posa === null ? null : Math.round(mq * posa * 100) / 100;
  const altre = importiLavorazioni(
    quotate.filter((l) => ![r, fornitura].some((x) => x?.id === l.id && x.livelloId === l.livelloId) && !l.aParte),
  );
  const totale = Math.round(((altre.importo ?? 0) + (acquisto ?? 0) + (lavoro ?? 0)) * 100) / 100;
  const quotato = altre.importo !== null || acquisto !== null || lavoro !== null;
  const prezzoAlternativo = leggiPrezzoEuro(alternativa);
  const nuovaFornitura = prezzoAlternativo !== null && quantita !== null
    ? Math.round(quantita * prezzoAlternativo * 100) : null;
  const variazione = nuovaFornitura !== null && acquisto !== null
    ? (nuovaFornitura - Math.round(acquisto * 100)) / 100 : null;
  const parziale =
    altre.daQuotare > 0 ||
    altre.daMisurare > 0 ||
    acquisto === null ||
    lavoro === null;
  const prezzo = (n: number | null) =>
    n === null ? t("Da definire") : euro.format(n);
  return (
    <div className="mt-3 space-y-3 text-sm">
      <div className="flex items-center justify-between gap-2">
        <strong className="break-words">{r.pavimento?.materiale}</strong>
        <span className="shrink-0 rounded-full bg-primary/10 px-2 py-1 font-medium text-primary">
          {mostra(mq)} m²
        </span>
      </div>
      {r.pavimento?.cambiato && (
        <p role="alert">
          {t("Materiale cambiato. I prezzi precedenti sono sospesi.")}
        </p>
      )}
      <div className="grid gap-2 sm:grid-cols-3">
        <label>
          {t("Sfrido (%)")}
          <Input
            inputMode="decimal"
            value={s}
            onChange={(e) => { setS(e.target.value); setConferma(false); }}
          />
        </label>
        <label>
          {t("Fornitura (€/m²)")}
          <Input
            inputMode="decimal"
            value={m}
            onChange={(e) => { setM(e.target.value); setConferma(false); }}
          />
        </label>
        <label>
          {t("Sola posa (€/m²)")}
          <Input
            inputMode="decimal"
            value={p}
            onChange={(e) => { setP(e.target.value); setConferma(false); }}
          />
        </label>
      </div>
      {valido && !conservaMisura && quantita !== null && <p className="text-xs text-muted-foreground">
        {t("Lo sfrido è il materiale in più per tagli e scarti. Si applica solo all’acquisto.")}{" "}
        {mostra(mq)} m² + {mostra(sfrido!)}% = {mostra(quantita)} m².
      </p>}
      {(fornitura?.misuraConfermata || fornitura?.riscontroScaduto) && <p className="text-xs text-orange-800">{conservaMisura
        ? t("La fornitura usa la quantità confermata manualmente.")
        : t("La quantità manuale resta nello storico. Verifica la nuova quantità calcolata prima di emettere il preventivo.")}</p>}
      {!valido ? (
        <p role="alert">
          {t(
            "Controlla i prezzi e lo sfrido tra 0 e 100%. Usa al massimo due decimali.",
          )}
        </p>
      ) : (
        <div
          aria-live="polite"
          className="grid gap-3 rounded-lg border bg-muted/40 p-3 tabular-nums sm:grid-cols-3"
        >
          <div>
            {t("Fornitura")} · {mostra(quantita!)} m²
            <strong className="block text-lg tracking-tight">
              {prezzo(acquisto)}
            </strong>
          </div>
          <div>
            {t("Posa")} · {mostra(mq)} m²
            <strong className="block text-lg tracking-tight">
              {prezzo(lavoro)}
            </strong>
          </div>
          <div>
            {parziale ? t("Variante · parziale") : t("Variante")}
            <strong className="block text-lg tracking-tight">
              {prezzo(quotato ? totale : null)}
            </strong>
          </div>
          {limite !== null && quotato && (
            <p
              className={`border-t pt-2 font-medium sm:col-span-3 ${totale > limite ? "text-orange-800 dark:text-orange-300" : "text-foreground"}`}
            >
              {totale > limite
                ? t("Oltre budget di")
                : t("Residuo sul quotato")}{" "}
              {euro.format(Math.abs(limite - totale))}
            </p>
          )}
          {limite === null && budget && (
            <p role="alert">{t("Budget non valido")}</p>
          )}
        </div>
      )}
      {valido && quantita !== null && quantita > 0 && acquisto !== null && (
        <details className="rounded-lg border p-3">
          <summary className="cursor-pointer font-medium">{t("Confronta un altro prezzo di acquisto")}</summary>
          <p className="my-2 text-xs text-muted-foreground">
            {t("Confronto a parità di quantità e posa. Il prezzo salvato resta invariato finché non salvi la variante.")}
          </p>
          <label>{t("Prezzo alternativo (€/m²)")}
            <Input inputMode="decimal" value={alternativa} onChange={e => setAlternativa(e.target.value)} />
          </label>
          {alternativa.trim() && prezzoAlternativo === null && <p role="alert">{t("Usa un prezzo positivo o zero con al massimo due decimali.")}</p>}
          {variazione !== null && nuovaFornitura !== null && <div className="mt-3 space-y-2">
            <div className="space-y-1 tabular-nums" role="status">
              <p>{t("Nuova fornitura")} · {prezzo(nuovaFornitura / 100)}</p>
              <p className="font-semibold">{variazione < 0 ? t("Risparmio") : t("Aumento")} · {prezzo(Math.abs(variazione))}</p>
              <p>{parziale ? t("Nuovo totale parziale") : t("Nuovo totale")} · {prezzo(totale + variazione)}</p>
              {limite !== null && <p>{totale + variazione > limite ? t("Oltre budget di") : t("Residuo sul quotato")} {prezzo(Math.abs(limite - totale - variazione))}</p>}
            </div>
            <Button type="button" size="sm" variant="outline" disabled={busy || prezzoAlternativo === materiale}
              onClick={() => { setM(mostra(prezzoAlternativo!)); setAlternativa(m); setConferma(false); }}>
              {t("Usa questo prezzo nella prova")}
            </Button>
          </div>}
        </details>
      )}
      {parziale && (
        <p className="text-xs text-orange-800 dark:text-orange-300">
          {t("Il totale è incompleto.")} {acquisto === null && t("Manca il prezzo del materiale.")}{" "}
          {lavoro === null && t("Manca il prezzo della posa.")}{" "}
          {t("Altre voci da quotare")} · {altre.daQuotare} · {t("Da misurare")}{" "}
          · {altre.daMisurare}
        </p>
      )}
      <p className="text-xs text-muted-foreground">
        {t(
          "La simulazione considera solo prezzi salvati e importi inseriti, senza opzioni, oneri aggiuntivi o IVA. Il budget resta temporaneo.",
        )}
      </p>
      {esistente && (
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={conferma}
            onChange={(e) => setConferma(e.target.checked)}
          />
          {t(
            "Confermo i prezzi separati e la verifica delle eventuali misure manuali.",
          )}
        </label>
      )}
      {errore && <p role="alert">{errore}</p>}
      <Button
        size="sm"
        disabled={busy || !valido || (esistente && !conferma)}
        onClick={async () => {
          setBusy(true);
          setErrore("");
          try {
            await salva(
              configuraPavimento(documento, variante, r, {
                sfrido: sfrido!,
                materiale,
                posa,
              }),
              r,
            );
          } catch (e) {
            setErrore(
              e instanceof Error ? e.message : t("Salvataggio non riuscito"),
            );
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy ? t("Salvataggio…") : t("Salva nella variante")}
      </Button>
    </div>
  );
}
