/**
 * Il prezzo del preventivo scritto a mano, nella fase Economia dei moduli edili
 * (ristrutturazione, bagni, tetti…). Nei serramenti ha il suo riquadro in
 * StepEconomia, con la stessa regola.
 *
 * È il prezzo pieno IVA esclusa: prende il posto della somma delle righe del
 * computo, e sopra lavorano sconto e IVA come sempre, così nell'offerta si
 * vedono prezzo, sconto e totale. Serve a chi usa il preventivatore per il
 * documento ma non carica i prezzi: le righe possono restare a 0 €.
 *
 * Compare se l'azienda l'ha acceso (Impostazioni → Modelli preventivi e contratti →
 * Prezzo e margini → «Prezzo del preventivo»), e resta visibile su un preventivo che ha già un prezzo scritto,
 * così lo si può togliere anche dopo che l'opzione è stata spenta.
 */
import { useState } from "react";
import { CampoNumeroIT } from "@/components/ui/campo-numero-it";
import { Label } from "@/components/ui/label";
import { formatCurrency } from "@/lib/formatters";
import { usePrezzoFinaleAMano } from "@/hooks/usePrezzoFinaleAMano";
import { numeroScritto, testoDelNumero } from "@/lib/parseDecimalIT";
import { prezzoDaTesto } from "@/lib/preventivi/prezzoAMano";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

interface Props {
  id: string;
  /** L'azienda del preventivo: si leggono le sue regole, non quelle dell'utente. */
  companyId: string | null | undefined;
  value: number | null | undefined;
  /** La somma delle righe del computo, prima dello sconto globale. */
  sommaVoci: number;
  /** null = torna alla somma delle righe. */
  onCommit: (valore: number | null) => void;
  /** Nel classico l'opzione deve essere individuabile anche se non abilitata. */
  showDisabledHint?: boolean;
  /** Il modello lo chiede comunque (Conto Termico: il prezzo si scrive a mano). */
  sempre?: boolean;
}

/** Il testo resta com'è finché si scrive. Se non si legge resta anche uscendo, e il prezzo di prima non cambia. */
function CampoPrezzo({ id, salvato, placeholder, onCommit }: { id: string; salvato: number | null | undefined; placeholder: string; onCommit: Props["onCommit"] }) {
  const [testo, setTesto] = useState(() => testoDelNumero(salvato));
  return (
    <CampoNumeroIT
      id={id}
      testo={testo}
      onTesto={setTesto}
      placeholder={placeholder}
      onBlur={() => { if (!Number.isNaN(numeroScritto(testo))) onCommit(prezzoDaTesto(testo)); }}
      onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
      className="mt-1 h-8 bg-white text-sm tabular-nums"
    />
  );
}

export function PrezzoPreventivoAMano({ id, companyId, value, sommaVoci, onCommit, showDisabledHint = false, sempre = false }: Props) {
  const t = useT();
  const { data: attivo = false, isLoading, isError } = usePrezzoFinaleAMano(companyId);
  const scritto = Number(value ?? 0) > 0;
  // Telefono no: un riquadro che spiega una funzione spenta e manda alle impostazioni.
  if (!attivo && !scritto && !sempre) return showDisabledHint ? (
    <div className="rounded-lg border border-dashed p-3 text-sm max-sm:hidden">
      <p className="font-medium">{t("Prezzo manuale dell'offerta")}</p>
      <p className="mt-1 text-xs text-muted-foreground">
        {isLoading ? t("Verifica delle impostazioni aziendali…") : isError
          ? t("Impossibile verificare l'abilitazione. Riprova prima di impostare un prezzo manuale.")
          : t("Disponibile quando l'azienda abilita «Scrivi a mano il prezzo del preventivo» in Impostazioni → Modelli preventivi e contratti → Prezzo e margini. Per ora il totale segue i prezzi delle righe.")}
      </p>
      {!isLoading && !isError && <a href="/azienda/impostazioni/margini#prezzo" target="_blank" rel="noopener noreferrer" className="mt-2 inline-block text-xs font-medium text-orange-700 underline">{t("Apri impostazioni in nuova scheda")}</a>}
    </div>
  ) : null;

  return (
    <div className="rounded-lg border border-orange-200 bg-orange-50/50 p-2.5">
      <Label htmlFor={id} className="text-xs font-semibold text-orange-900">
        {t("Prezzo manuale dell'offerta (IVA esclusa)")}
      </Label>
      <CampoPrezzo
        id={id}
        // Col key il campo riparte dal valore salvato, anche quando lo si toglie.
        key={`${id}-${value ?? ""}`}
        salvato={value}
        placeholder={sommaVoci > 0 ? t("Somma delle righe: {importo}", { importo: formatCurrency(sommaVoci) }) : t("Scrivi il prezzo")}
        onCommit={onCommit}
      />
      {/* Telefono: resta solo «Torna alla somma delle righe», la spiegazione è da scrivania. */}
      <p className={`mt-1 text-xs leading-snug text-orange-900/80 ${scritto ? "" : "max-sm:hidden"}`}>
        <span className="max-sm:hidden">{t("Applica con Invio o uscendo dal campo.")} {" "}</span>
        {scritto ? (
          <>
            <span className="max-sm:hidden">
            {sommaVoci > 0 ? t("Prende il posto della somma delle righe ({importo}).", { importo: formatCurrency(sommaVoci) }) : t("Prende il posto della somma delle righe.")}{" "}
            {t("Sconto e IVA si calcolano su questo prezzo.")}{" "}
            </span>
            <button type="button" className="underline hover:no-underline" onClick={() => onCommit(null)}>
              {t("Torna alla somma delle righe")}
            </button>
          </>
        ) : (
          <>
            {t("Vuoto: il prezzo è la somma delle righe ({importo}). Scrivilo se non usi i prezzi del listino: sconto e IVA si calcolano sopra.", { importo: formatCurrency(sommaVoci) })}
          </>
        )}
      </p>
    </div>
  );
}
