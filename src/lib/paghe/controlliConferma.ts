/**
 * I sei controlli che la conferma della prima nota paghe registra nello storico del mese.
 *
 * Quattro hanno un esito automatico, perché il dato per deciderli c'è: le tre scelte di competenza
 * (che il server controlla di nuovo contro il PDF) e l'F24, che deve quadrare codice per codice.
 * Gli altri due — Cassa Edile senza duplicazioni e costi di commessa separati — non hanno un dato
 * da cui dedurli: restano una dichiarazione esplicita di chi registra, non una spunta finta.
 */
export type Decisioni = { tfr?: string; inail?: string; compenso?: string };
export type ControlloConferma = {
  chiave: "compenso" | "tfr" | "inail" | "pagamenti" | "cassa" | "commesse";
  automatico: boolean;
  ok: boolean;
};

export const CONTROLLI_MANUALI = ["cassa", "commesse"] as const;

export function controlliConferma({
  decisioni,
  compensoB7,
  f24Coerente,
  manuali,
}: {
  decisioni: Decisioni;
  /** Il conto scelto per i compensi ha voce di bilancio B.7. */
  compensoB7: boolean;
  f24Coerente: boolean;
  manuali: Partial<Record<(typeof CONTROLLI_MANUALI)[number], boolean>>;
}): ControlloConferma[] {
  return [
    {
      chiave: "compenso",
      automatico: true,
      ok:
        !!decisioni.compenso &&
        (decisioni.compenso !== "amministratore" || compensoB7),
    },
    { chiave: "tfr", automatico: true, ok: !!decisioni.tfr },
    { chiave: "inail", automatico: true, ok: !!decisioni.inail },
    { chiave: "pagamenti", automatico: true, ok: f24Coerente },
    { chiave: "cassa", automatico: false, ok: !!manuali.cassa },
    { chiave: "commesse", automatico: false, ok: !!manuali.commesse },
  ];
}

/** Il formato che la conferma si aspetta: `{compenso: true, …}`. */
export const controlliPerServer = (c: ControlloConferma[]) =>
  Object.fromEntries(c.map((x) => [x.chiave, x.ok]));
