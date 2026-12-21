import { UniformSelect } from "@/components/ui/uniform-select";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import type { ControlloConferma, Decisioni } from "@/lib/paghe/controlliConferma";
import type { PassoPrimaNota } from "@/lib/paghe/spiegaBlocchi";
import { campo, primario, type Doc } from "./tipi";

const ETICHETTE: Record<ControlloConferma["chiave"], [string, string]> = {
  compenso: [
    "Qualifica del compenso coerente con il conto",
    "Scegli la qualifica del compenso; per l’amministratore il conto deve stare in B.7",
  ],
  tfr: ["TFR e ratei: scelta indicata", "Indica chi registra TFR e ratei"],
  inail: ["INAIL: scelta indicata", "Indica chi registra l’INAIL"],
  pagamenti: [
    "F24 coerente con il prospetto, codice per codice",
    "L’F24 non quadra con il prospetto",
  ],
  cassa: [
    "Cassa Edile, anticipi e PREVEDI senza duplicazioni",
    "Cassa Edile, anticipi e PREVEDI senza duplicazioni",
  ],
  commesse: [
    "Costi di commessa distinti dalle registrazioni generali",
    "Costi di commessa distinti dalle registrazioni generali",
  ],
};

/**
 * Passo 5: chi registra dice le tre scelte di competenza, il riferimento e il motivo. Gli altri
 * controlli sono esiti calcolati, non caselle: due soli restano da dichiarare, perché non c'è un
 * dato da cui dedurli (vedi `controlliConferma`).
 */
export function PassoConferma({
  file,
  decisioni,
  onDecisione,
  controlli,
  onManuale,
  riferimento,
  onRiferimento,
  motivo,
  onMotivo,
  verificato,
  onVerificato,
  numeroPrecedente,
  insoliti,
  sostituisci,
  onSostituisci,
  pronto,
  onPasso,
  onBozza,
  onRegistra,
}: {
  file: Doc;
  decisioni: Decisioni;
  onDecisione: (chiave: keyof Decisioni, valore: string) => void;
  controlli: ControlloConferma[];
  onManuale: (chiave: string, valore: boolean) => void;
  riferimento: string;
  onRiferimento: (v: string) => void;
  motivo: string;
  onMotivo: (v: string) => void;
  verificato: boolean;
  onVerificato: (v: boolean) => void;
  /** Numero della scrittura già registrata per il mese, se c'è. */
  numeroPrecedente: number | null;
  /** Voci su un conto lontano da quello di solito: non bloccano, si fanno vedere prima di registrare. */
  insoliti: { voce: string; conto: string; atteso: string }[];
  sostituisci: boolean;
  onSostituisci: (v: boolean) => void;
  /** Niente blocca la registrazione, salvo quel che si compila qui. */
  pronto: { ok: boolean; motivo?: string; passo?: PassoPrimaNota };
  onPasso: (passo: PassoPrimaNota) => void;
  onBozza: () => void;
  onRegistra: () => void;
}) {
  const t = useT();
  const importi = {
    compenso: Number(file.nota.contabilita?.compensi ?? 0),
    tfr: Number(file.nota.ratei ?? 0),
    inail: Number(file.nota.inail ?? 0),
  };
  const superati = controlli.filter((c) => c.automatico && c.ok);
  const completo =
    pronto.ok &&
    verificato &&
    controlli.every((c) => c.ok) &&
    riferimento.trim().length >= 5 &&
    motivo.trim().length >= 5 &&
    (numeroPrecedente == null || sostituisci);
  return (
    <section aria-label={t("Conferma")} className="space-y-3">
      {!pronto.ok && (
        <p role="alert" className="flex flex-wrap items-center gap-2 text-amber-900">
          {t(pronto.motivo ?? "Completa i passi precedenti prima di registrare.")}
          {pronto.passo && (
            <button
              type="button"
              className="font-medium text-primary underline"
              onClick={() => onPasso(pronto.passo!)}
            >
              {t("Vai al passo")}
            </button>
          )}
        </p>
      )}
      {insoliti.map((x) => (
        <p
          key={x.voce}
          className="flex flex-wrap items-center gap-2 rounded-md bg-amber-50 px-3 py-1.5 text-sm text-amber-900"
        >
          {t("{voce} va su «{conto}»: di solito {codice}.", {
            voce: x.voce,
            conto: x.conto,
            codice: x.atteso,
          })}
          <button
            type="button"
            className="font-medium text-primary underline"
            onClick={() => onPasso("Conti")}
          >
            {t("Controlla il conto")}
          </button>
        </p>
      ))}
      <div className="grid gap-3 md:grid-cols-3">
        {(["tfr", "inail", "compenso"] as const).map((k) => (
          <label key={k} className="space-y-1">
            <span className="block">
              {k === "compenso"
                ? t("Qualifica del compenso")
                : k === "tfr"
                  ? t("TFR e ratei · chi li registra")
                  : t("INAIL · chi la registra")}
            </span>
            <UniformSelect
              value={decisioni[k] ?? ""}
              className={campo + " w-full"}
              onChange={(e) => onDecisione(k, e.target.value)}
            >
              <option value="">{t("Da verificare")}</option>
              {k === "compenso" ? (
                <>
                  <option value="amministratore">{t("Amministratore · B7")}</option>
                  <option value="collaboratore">{t("Collaboratore")}</option>
                  <option value="altro">{t("Altro documentato")}</option>
                </>
              ) : (
                <>
                  <option value="chiusura">
                    {t("Li registra il consulente a fine anno")}
                  </option>
                  <option value="periodica">
                    {t("Ratei mensili registrati a parte")}
                  </option>
                </>
              )}
              <option disabled={importi[k] > 0} value="assente">
                {t("Voce assente")}
              </option>
            </UniformSelect>
          </label>
        ))}
      </div>
      <p className="text-xs text-muted-foreground">
        {t("Questa prima nota non registra TFR, ratei e INAIL: la scelta dice chi lo fa, e resta nello storico del mese.")}
      </p>
      <ul className="divide-y rounded-lg border" aria-label={t("Controlli")}>
        {superati.length > 0 && (
          <li
            className="flex items-center gap-3 px-3 py-1.5 text-sm"
            title={superati.map((c) => t(ETICHETTE[c.chiave][0])).join(" · ")}
          >
            <span
              aria-hidden="true"
              className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-xs text-white"
            >
              ✓
            </span>
            {t("Controlli automatici superati · {n}", { n: String(superati.length) })}
          </li>
        )}
        {/* Una scelta ancora vuota è già detta dalla sua tendina: qui solo ciò che le tendine non dicono. */}
        {controlli
          .filter(
            (c) =>
              !c.automatico ||
              (!c.ok &&
                (c.chiave === "pagamenti" ||
                  (c.chiave === "compenso" && !!decisioni.compenso))),
          )
          .map((c) => {
          const [bene, male] = ETICHETTE[c.chiave];
          return (
            <li key={c.chiave} className="flex items-center gap-3 px-3 py-1.5 text-sm">
              {c.automatico ? (
                <span
                  aria-hidden="true"
                  className={
                    "flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-xs text-white " +
                    (c.ok ? "bg-emerald-600" : "bg-amber-600")
                  }
                >
                  {c.ok ? "✓" : "!"}
                </span>
              ) : (
                <input
                  type="checkbox"
                  className="h-5 w-5 shrink-0"
                  checked={c.ok}
                  aria-label={t(bene)}
                  onChange={(e) => onManuale(c.chiave, e.target.checked)}
                />
              )}
              <span
                className="min-w-0 flex-1"
                title={
                  c.automatico
                    ? t("Controllo automatico da risolvere")
                    : t("Da dichiarare: non c’è un dato da cui verificarlo in automatico")
                }
              >
                {t(c.ok ? bene : male)}
              </span>
              {c.chiave === "pagamenti" && !c.ok && (
                <button
                  type="button"
                  className="text-primary underline"
                  onClick={() => onPasso("Voci")}
                >
                  {t("Controlla l’F24 scelto")}
                </button>
              )}
            </li>
          );
        })}
      </ul>
      <div className="grid gap-3 md:grid-cols-2">
      <input
        className={campo + " w-full"}
        aria-label={t("Data e riferimento della verifica del consulente")}
        placeholder={t("Data e riferimento della verifica del consulente")}
        value={riferimento}
        onChange={(e) => onRiferimento(e.target.value)}
      />
      <textarea
        rows={1}
        className={campo + " w-full"}
        aria-label={t("Differenze e verifiche concordate con il consulente")}
        placeholder={t("Documenta le differenze e le verifiche concordate con il consulente")}
        value={motivo}
        onChange={(e) => onMotivo(e.target.value)}
      />
      </div>
      <label className="flex items-start gap-2">
        <input
          type="checkbox"
          className="mt-1"
          checked={verificato}
          onChange={(e) => onVerificato(e.target.checked)}
        />
        {t("Ho verificato conti, scostamenti, ratei e contributi con il consulente")}
      </label>
      {numeroPrecedente != null && (
        <label className="flex items-start gap-2">
          <input
            type="checkbox"
            className="mt-1"
            checked={sostituisci}
            onChange={(e) => onSostituisci(e.target.checked)}
          />
          {t("Autorizzo lo storno della scrittura n. {n} e la sostituzione con questa prima nota", {
            n: String(numeroPrecedente),
          })}
        </label>
      )}
      <div className="flex flex-wrap gap-3">
        <button type="button" className={campo} onClick={onBozza}>
          {t("Salva bozza")}
        </button>
        <button
          type="button"
          className={primario}
          disabled={!completo}
          onClick={onRegistra}
        >
          {t("Registra prima nota")}
        </button>
      </div>
    </section>
  );
}
