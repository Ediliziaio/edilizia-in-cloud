// «ok procedi» sul piano del cantiere (07/12/2026): date sulle fasi non finite e
// persone proposte non ancora assegnate, come «Assegna le persone proposte».
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { pianoDaApplicare } from "../../../supabase/functions/_shared/silvioPianoCantiere";
import { sottofasiSpostate } from "../../../shared/piano-cantiere/sottofasiSpostate";
import { calendarioAzienda } from "../../../shared/silvio-commessa/calendario";

const piano = {
  piano: {
    fasi: [
      { id: "f-finita", nome: "Opere murarie", dal: "2026-01-22", al: "2026-01-29", giorni: 0, ore: 0, operaiNecessari: 0 },
      { id: "f-massetti", nome: "Massetti", dal: "2026-12-07", al: "2026-12-15", giorni: 6, ore: 4.6, operaiNecessari: 2 },
      { id: null, nome: "Fase senza riga", dal: "2026-12-16", al: "2026-12-20", giorni: 3, ore: 10, operaiNecessari: 1 },
    ],
  },
  risorse: {
    persone: [
      { employee_id: "e-marco", nome: "Marco", fase: "Massetti", faseId: "f-massetti", gia: true },
      { employee_id: "e-luca", nome: "Luca", fase: "Massetti", faseId: "f-massetti" },
    ],
  },
} as never;

describe("applica piano del cantiere", () => {
  it("sposta solo le fasi non finite che esistono sulla commessa", () => {
    expect(pianoDaApplicare(piano).fasi).toEqual([{ fase_id: "f-massetti", dal: "2026-12-07", al: "2026-12-15" }]);
  });
  it("assegna solo chi non c'è già, con le ore della fase divise per gli operai", () => {
    expect(pianoDaApplicare(piano).persone).toEqual([{ employee_id: "e-luca", fase_id: "f-massetti", ore: 2.3 }]);
  });
  it("la funzione del database agisce a nome di chi scrive, con i suoi permessi, solo dal server", () => {
    const sql = readFileSync("supabase/migrations/20290818100000_bot_applica_piano_cantiere.sql", "utf8");
    expect(sql).toMatch(/set_config\('request\.jwt\.claims'/);
    expect(sql).toMatch(/has_permission_for_company\(p_user, 'can_edit_orders'/);
    expect(sql).toMatch(/utente_sola_lettura/);
    expect(sql).toMatch(/NOT IN \('completata', 'completed'\)/);
    expect(sql).toMatch(/REVOKE ALL ON FUNCTION public\.bot_applica_piano_cantiere\(uuid, uuid, jsonb, jsonb\) FROM PUBLIC, anon, authenticated/);
    expect(sql).toMatch(/GRANT EXECUTE ON FUNCTION public\.bot_applica_piano_cantiere\(uuid, uuid, jsonb, jsonb\) TO service_role/);
  });
});

describe("le sottofasi seguono la loro fase (giorni lavorativi)", () => {
  const cal = calendarioAzienda(null);
  const fase = { id: "f", prima: "2026-02-16", dal: "2026-12-14", al: "2026-12-23" };
  it("si spostano degli stessi giorni lavorativi della fase", () => {
    // 16/02 lunedì → 14/12 lunedì: la sottofase lun-mar resta lun-mar.
    expect(sottofasiSpostate([fase], [{ id: "s", fase: "f", inizio: "2026-02-16", fine: "2026-02-17", iniziata: false }], cal))
      .toEqual([{ id: "s", inizio: "2026-12-14", fine: "2026-12-15" }]);
  });
  it("restano dentro la fase", () => {
    const [s] = sottofasiSpostate([fase], [{ id: "s", fase: "f", inizio: "2026-03-02", fine: "2026-03-20", iniziata: false }], cal);
    expect(s.fine <= fase.al && s.inizio >= fase.dal).toBe(true);
  });
  it("non toccano quelle iniziate, senza date o di altre fasi", () => {
    expect(sottofasiSpostate([fase], [
      { id: "a", fase: "f", inizio: "2026-02-16", fine: "2026-02-17", iniziata: true },
      { id: "b", fase: "f", inizio: null, fine: null, iniziata: false },
      { id: "c", fase: "altra", inizio: "2026-02-16", fine: "2026-02-17", iniziata: false },
    ], cal)).toEqual([]);
  });
});

describe("la funzione del bot usa solo nomi stabili del database", () => {
  it("l'ultima versione non richiama funzioni dal nome generato (commercial_*_rpc_<numero>)", () => {
    const sql = readFileSync("supabase/migrations/20290818120000_bot_applica_piano_senza_funzione_interna.sql", "utf8");
    const corpo = sql.slice(sql.indexOf("CREATE OR REPLACE FUNCTION"));
    expect(corpo).not.toMatch(/commercial_[a-z_]*rpc_\d+/);
    expect(corpo).toMatch(/costo_orario_calcolato/);
  });
});
