import {
  richiesteNelRegistro,
  type RichiestaFonte,
} from "../../src/lib/personale/richiesteNelRegistro.ts";
import type { DatabaseSync } from "node:sqlite";
import {
  dataValida,
  validaCassa,
  validaMovimento,
  ultimeVersioni,
  saldiEdili,
  verificaSovrapposizioni,
  type RigaRegistro,
  type MovimentoEdile,
  type CassaConfigurata,
} from "../../src/lib/personale/registroEdile.ts";
export interface ComandoRegistro {
  tipo: "cassa" | "movimento" | "export" | "documento" | "regole";
  entita: string;
  attesa: number;
  richiesta: string;
  dati: Record<string, unknown>;
}
const stable = (v: unknown): string =>
  Array.isArray(v)
    ? "[" + v.map(stable).join(",") + "]"
    : v && typeof v === "object"
      ? "{" +
        Object.entries(v)
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([k, x]) => JSON.stringify(k) + ":" + stable(x))
          .join(",") +
        "}"
      : JSON.stringify(v);
export function registroStore(db: DatabaseSync) {
  db.exec(
    `create table if not exists registro_personale(id text primary key,company_id text not null,profilo_id text,tipo text not null,entita_id text not null,revisione integer not null,dati text not null,richiesta_id text not null,created_at text not null,created_by text not null,comando text not null,unique(company_id,richiesta_id),unique(company_id,entita_id,revisione));`,
  );
  const decode = (r: Record<string, unknown>) =>
    ({ ...r, dati: JSON.parse(String(r.dati)) }) as unknown as RigaRegistro;
  const elenco = (company: string, profile: string | null) =>
    db
      .prepare(
        "select * from registro_personale where company_id=? and (profilo_id is null or profilo_id=?) order by created_at desc,revisione desc",
      )
      .all(company, profile)
      .map(decode);
  return {
    elenco,
    documenti: (company: string) =>
      db
        .prepare(
          "select * from registro_personale where company_id=? and tipo='documento' order by revisione",
        )
        .all(company)
        .map(decode),
    scrivi(
      company: string,
      profile: string | null,
      cmd: ComandoRegistro,
      actor: string,
      contratti: unknown[] = [],
      fonti: {
        personaNome?: string;
        aziendaNome?: string;
        presenzeHr?: unknown[];
        richiesteHr?: unknown[];
        richiesteFonte?: RichiestaFonte[];
        avvisi?: string[];
        movimenti?: RigaRegistro<MovimentoEdile>[];
      } = {},
    ) {
      db.exec("begin immediate");
      try {
        const old = db
          .prepare(
            "select * from registro_personale where company_id=? and richiesta_id=?",
          )
          .get(company, cmd.richiesta);
        if (old) {
          if (old.comando !== stable({ profile, ...cmd }))
            throw new Error("Richiesta già usata con dati diversi");
          db.exec("commit");
          return decode(old);
        }
        const previous = db
          .prepare(
            "select * from registro_personale where company_id=? and entita_id=? order by revisione desc limit 1",
          )
          .get(company, cmd.entita);
        if (
          previous &&
          (previous.profilo_id !== profile || previous.tipo !== cmd.tipo)
        )
          throw new Error("Il registro non può cambiare persona o tipologia");
        if ((previous ? Number(previous.revisione) : 0) !== cmd.attesa)
          throw new Error("Registro aggiornato da un altro utente: ricarica");
        if (cmd.tipo === "export" && previous)
          throw new Error("Esportazione storica immutabile");
        const all = elenco(company, profile);
        const projected = richiesteNelRegistro(
          all,
          fonti.richiesteFonte ?? [],
          contratti,
          company,
          profile,
        );
        let dati: unknown = cmd.dati;
        if (cmd.tipo === "regole") {
          if (
            typeof cmd.dati.consentiSaldoNegativo !== "boolean" ||
            typeof cmd.dati.nota !== "string" ||
            !cmd.dati.nota.trim()
          )
            throw new Error("Completa le regole aziendali");
        }
        if (cmd.tipo === "cassa") {
          const c = cmd.dati as unknown as CassaConfigurata;
          validaCassa(c);
          const others = ultimeVersioni(
            all.filter(
              (r) =>
                r.tipo === "cassa" &&
                r.profilo_id === profile &&
                r.entita_id !== cmd.entita,
            ) as RigaRegistro<CassaConfigurata>[],
          );
          if (
            others.some(
              (r) =>
                r.dati.orderId === c.orderId &&
                r.dati.dal <= (c.al ?? "9999-12-31") &&
                c.dal <= (r.dati.al ?? "9999-12-31"),
            )
          )
            throw new Error(
              "Destinazioni Cassa sovrapposte: modifica il periodo esistente",
            );
        }
        const row = {
          id: crypto.randomUUID(),
          company_id: company,
          profilo_id: profile,
          tipo: cmd.tipo,
          entita_id: cmd.entita,
          revisione: cmd.attesa + 1,
          dati,
          richiesta_id: cmd.richiesta,
          created_at: new Date().toISOString(),
          created_by: actor,
        } as unknown as RigaRegistro;
        if (cmd.tipo === "movimento") {
          if (!profile) throw new Error("Scegli una persona");
          const m = cmd.dati as unknown as MovimentoEdile;
          validaMovimento(m);
          if (!previous && m.origine?.startsWith("hr_richieste:")) {
            const source = projected.find(
              (r) =>
                r.tipo === "movimento" &&
                r.revisione === 0 &&
                (r.dati as MovimentoEdile).origine === m.origine,
            );
            if (
              !source ||
              m.stato !== "consuntivata" ||
              stable({
                ...(source.dati as MovimentoEdile),
                stato: "consuntivata",
              }) !== stable(m)
            )
              throw new Error(
                "Richiesta HR aggiornata: ricarica prima di consuntivare",
              );
          }
          const ledger = all.filter(
            (r) => r.tipo === "movimento",
          ) as RigaRegistro<MovimentoEdile>[];
          if (previous) {
            const oldData = JSON.parse(String(previous.dati));
            const { stato: oldState, ...oldRest } = oldData;
            const { stato: newState, ...newRest } = m;
            void oldState;
            void newState;
            if (stable(oldRest) !== stable(newRest))
              throw new Error(
                "Per correggere gli importi registra una rettifica",
              );
          }
          if (
            m.tipo === "saldo_iniziale" &&
            m.stato !== "annullata" &&
            ultimeVersioni(ledger).some(
              (r) =>
                r.entita_id !== cmd.entita &&
                r.dati.tipo === "saldo_iniziale" &&
                r.dati.causale === m.causale &&
                r.dati.stato !== "annullata",
            )
          )
            throw new Error("Saldo iniziale già registrato: usa una rettifica");
          if (
            m.origine &&
            ultimeVersioni(ledger).some(
              (r) =>
                r.entita_id !== cmd.entita &&
                r.dati.origine === m.origine &&
                r.dati.stato !== "annullata",
            )
          )
            throw new Error("Questa origine è già presente nel registro");
          const updated = richiesteNelRegistro(
            [...all, row],
            fonti.richiesteFonte ?? [],
            contratti,
            company,
            profile,
          ).filter(
            (r) => r.tipo === "movimento",
          ) as RigaRegistro<MovimentoEdile>[];
          verificaSovrapposizioni(updated);
          const rules = ultimeVersioni(
            all.filter((r) => r.tipo === "regole"),
          ).sort(
            (a, b) =>
              Number(b.profilo_id !== null) - Number(a.profilo_id !== null) ||
              b.created_at.localeCompare(a.created_at),
          )[0]?.dati as { consentiSaldoNegativo?: boolean } | undefined;
          const dates = [
            ...new Set(
              ultimeVersioni(updated).flatMap((r) =>
                r.dati.giorni.map((g) => g.data),
              ),
            ),
          ].sort();
          if (!rules?.consentiSaldoNegativo)
            for (const d of dates) {
              const saldo = saldiEdili(updated, d).find(
                (s) => s.causale === m.causale,
              );
              if (saldo?.residuo !== null && saldo && saldo.residuo < 0)
                throw new Error(
                  "Saldo insufficiente. Registra il maturato o configura i saldi negativi",
                );
            }
        }
        if (cmd.tipo === "export") {
          if (
            !profile ||
            typeof cmd.dati.mese !== "string" ||
            !/^\d{4}-(0[1-9]|1[0-2])$/.test(cmd.dati.mese)
          )
            throw new Error("Persona o mese non valido");
          dati = {
            versione: 1,
            mese: cmd.dati.mese,
            persona: profile,
            personaNome: fonti.personaNome,
            aziendaNome: fonti.aziendaNome,
            presenzeHr: fonti.presenzeHr,
            richiesteHr: fonti.richiesteHr,
            avvisi: projected
              .filter((r) => r.tipo === "avviso")
              .map((r) => (r.dati as { nota: string }).nota),
            movimenti: projected.filter((r) => r.tipo === "movimento"),
            casse: all.filter((r) => r.tipo === "cassa"),
            contratti,
            generatoIl: row.created_at,
          };
          row.dati = dati;
        }
        if (cmd.tipo === "documento") {
          if (
            !profile ||
            cmd.dati.hr_profilo_id !== profile ||
            cmd.dati.company_id !== company
          )
            throw new Error("Documento non valido per la persona");
          for (const field of ["data_rilascio", "data_scadenza"])
            if (cmd.dati[field]) dataValida(String(cmd.dati[field]));
          if (cmd.dati.file_path && typeof cmd.dati.file_path !== "string")
            throw new Error("Percorso documento non valido");
          if (
            !Number.isSafeInteger(cmd.dati.alert_giorni_prima) ||
            Number(cmd.dati.alert_giorni_prima) < 0
          )
            throw new Error("Preavviso non valido");
          if (
            cmd.dati.scadenza_tipo === "non_prevista" &&
            !String(cmd.dati.note ?? "").trim()
          )
            throw new Error("Motiva la scadenza non prevista");
        }
        db.prepare(
          "insert into registro_personale values(?,?,?,?,?,?,?,?,?,?,?)",
        ).run(
          row.id,
          company,
          profile,
          cmd.tipo,
          cmd.entita,
          row.revisione,
          JSON.stringify(dati),
          cmd.richiesta,
          row.created_at,
          actor,
          stable({ profile, ...cmd }),
        );
        db.exec("commit");
        return row;
      } catch (e) {
        db.exec("rollback");
        throw e;
      }
    },
  };
}
