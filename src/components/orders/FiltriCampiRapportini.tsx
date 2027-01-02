/**
 * «Filtra per campo» nell'elenco dei rapportini (08/12/2026, Lotto 6).
 *
 * Fatto come il pannello Filtri dei Contatti, che è il più maturo: una riga per regola, un
 * campo, un operatore, il valore; gli operatori li decide il tipo del campo (uguale/diverso
 * per le scelte e i sì/no, contiene per il testo, intervallo per i numeri e le date), e una
 * regola a metà non filtra e non si conta. Differenze volute: lì i confronti li fa il
 * database su centomila contatti, qui le righe della commessa sono già tutte in mano
 * all'elenco, quindi non c'è niente da mandare al server e nessun bottone «Applica» — il
 * risultato cambia mentre si scrive.
 *
 * Sta in un Popover e non in un DropdownMenu: lo stesso motivo del pannellino delle colonne
 * (un menu di Radix si prende i movimenti del puntatore e i campi dentro non si usano).
 */
import { UniformSelect } from "@/components/ui/uniform-select";
import { Filter, Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import {
  operatoreSenzaValore,
  operatoriDelTipo,
  regolaCampoCompleta,
  regolaVuota,
  type CampoElenco,
  type OperatoreCampo,
  type RegolaCampo,
} from "@/lib/campo/campiElenco";

interface Props {
  campi: readonly CampoElenco[];
  regole: readonly RegolaCampo[];
  onCambia: (regole: RegolaCampo[]) => void;
}

const CLASSE_SELECT = "h-8 min-w-0 rounded-md border bg-white px-2 text-sm";

/**
 * Il nome dell'operatore, scritto per esteso e non preso da `ETICHETTA_OPERATORE`: il
 * controllo delle lingue (`ufficioLingua.test.ts`) legge le chiamate a `t` scritte per esteso nel codice, e una
 * `t(MAPPA[x])` gli sfugge — la frase resterebbe in italiano per chi legge in un'altra lingua
 * senza che nessun controllo lo dica.
 */
function etichettaOperatore(o: OperatoreCampo, t: ReturnType<typeof useT>): string {
  switch (o) {
    case "uguale": return t("è");
    case "diverso": return t("non è");
    case "contiene": return t("contiene");
    case "non_contiene": return t("non contiene");
    case "tra": return t("tra");
    case "vuoto": return t("non compilato");
    case "non_vuoto": return t("compilato");
  }
}

export function FiltriCampiRapportini({ campi, regole, onCambia }: Props) {
  const t = useT();
  if (campi.length === 0) return null;

  const campoDi = (chiave: string) => campi.find((c) => c.chiave === chiave);
  const complete = regole.filter((r) => {
    const c = campoDi(r.chiave);
    return !!c && regolaCampoCompleta(r, c.tipo);
  }).length;

  const cambia = (i: number, patch: Partial<RegolaCampo>) =>
    onCambia(regole.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="outline" size="sm" className="h-8 text-xs">
          <Filter className="mr-1.5 h-3.5 w-3.5" />
          {t("Filtra per campo")}
          {complete > 0 && <span className="ml-1.5 rounded-full bg-orange-50 text-orange-700 dark:bg-orange-500/15 dark:text-orange-300 px-1.5 text-[10px] font-semibold tabular-nums">{complete}</span>}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[min(32rem,calc(100vw-2rem))] space-y-2">
        <p className="text-xs text-muted-foreground">
          {t("I campi che la tua azienda ha aggiunto al rapportino. Una regola incompleta non filtra.")}
        </p>
        {regole.length === 0 && <p className="text-sm text-muted-foreground">{t("Nessun filtro sui campi.")}</p>}
        {regole.map((regola, i) => {
          const campo = campoDi(regola.chiave);
          const tipo = campo?.tipo ?? "text";
          const operatori = operatoriDelTipo(tipo);
          const conOpzioni = (campo?.opzioni ?? []).filter((o) => o.trim());
          return (
            <div key={i} className="flex flex-wrap items-center gap-1.5">
              <UniformSelect
                className={`${CLASSE_SELECT} flex-1`}
                aria-label={t("Campo da filtrare")}
                value={regola.chiave}
                onChange={(e) => {
                  const nuovo = campoDi(e.target.value);
                  onCambia(regole.map((r, j) => (j === i ? regolaVuota(e.target.value, nuovo?.tipo ?? "text") : r)));
                }}
              >
                {campi.map((c) => (
                  <option key={c.chiave} value={c.chiave}>
                    {c.etichetta}{c.archiviato || c.fuoriModulo ? ` ${t("(archiviato)")}` : ""}
                  </option>
                ))}
              </UniformSelect>
              <UniformSelect
                className={CLASSE_SELECT}
                aria-label={t("Confronto")}
                value={regola.operatore}
                onChange={(e) => cambia(i, { operatore: e.target.value as OperatoreCampo, valore: "", valore2: "" })}
              >
                {operatori.map((o) => <option key={o} value={o}>{etichettaOperatore(o, t)}</option>)}
              </UniformSelect>
              {!operatoreSenzaValore(regola.operatore) && (
                regola.operatore === "tra" ? (
                  <span className="flex items-center gap-1">
                    <Input
                      className="h-8 w-28 text-sm"
                      type={tipo === "date" ? "date" : "text"}
                      inputMode={tipo === "date" ? undefined : "decimal"}
                      aria-label={t("Da")}
                      placeholder={t("da")}
                      value={regola.valore}
                      onChange={(e) => cambia(i, { valore: e.target.value })}
                    />
                    <span className="text-xs text-muted-foreground">{t("e")}</span>
                    <Input
                      className="h-8 w-28 text-sm"
                      type={tipo === "date" ? "date" : "text"}
                      inputMode={tipo === "date" ? undefined : "decimal"}
                      aria-label={t("A")}
                      placeholder={t("a")}
                      value={regola.valore2 ?? ""}
                      onChange={(e) => cambia(i, { valore2: e.target.value })}
                    />
                  </span>
                ) : tipo === "boolean" ? (
                  <UniformSelect className={CLASSE_SELECT} aria-label={t("Valore")} value={regola.valore} onChange={(e) => cambia(i, { valore: e.target.value })}>
                    <option value="">{t("scegli…")}</option>
                    <option value="si">{t("Sì")}</option>
                    <option value="no">{t("No")}</option>
                  </UniformSelect>
                ) : conOpzioni.length > 0 ? (
                  <UniformSelect className={`${CLASSE_SELECT} flex-1`} aria-label={t("Valore")} value={regola.valore} onChange={(e) => cambia(i, { valore: e.target.value })}>
                    <option value="">{t("scegli…")}</option>
                    {conOpzioni.map((o) => <option key={o} value={o}>{o}</option>)}
                  </UniformSelect>
                ) : (
                  <Input
                    className="h-8 flex-1 text-sm"
                    aria-label={t("Valore")}
                    value={regola.valore}
                    onChange={(e) => cambia(i, { valore: e.target.value })}
                  />
                )
              )}
              <Button
                variant="ghost"
                size="icon"
                className="h-7 w-7 shrink-0"
                aria-label={t("Togli questa regola")}
                onClick={() => onCambia(regole.filter((_, j) => j !== i))}
              >
                <X className="h-3.5 w-3.5" />
              </Button>
            </div>
          );
        })}
        <div className="flex items-center gap-2 pt-1">
          <Button
            variant="outline"
            size="sm"
            className="h-8 text-xs"
            onClick={() => onCambia([...regole, regolaVuota(campi[0].chiave, campi[0].tipo)])}
          >
            <Plus className="mr-1 h-3.5 w-3.5" />{t("Aggiungi un filtro")}
          </Button>
          {regole.length > 0 && (
            <Button variant="ghost" size="sm" className="h-8 text-xs" onClick={() => onCambia([])}>{t("Togli tutti")}</Button>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
