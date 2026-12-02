/**
 * «La riga appena creata non esiste ancora»: la creazione non deve tornare a rompersi.
 *
 * Il client scrive con `insert(...).select(...)`, cioè INSERT ... RETURNING, e la RETURNING
 * passa dalle regole di SELECT (il WITH CHECK di una regola FOR ALL vale anche sull'INSERT
 * puro). Se la regola passa l'`id` della riga a una funzione STABLE SECURITY DEFINER che
 * rilegge la riga per id, quella rilettura torna vuota — la riga inserita dallo stesso
 * comando non è nello snapshot della funzione — e la creazione viene rifiutata con 42501 per
 * tutti, titolari e super admin compresi. Lo stesso INSERT senza RETURNING passa, ed è per
 * questo che il difetto non si vede nelle prove SQL scritte a mano.
 *
 * Successo tre volte il 02/12/2026: opportunità (20290801124000), gli undici preventivatori
 * (20290801150000, «Preventivo non creato» su renova solution srl) e le automazioni
 * (20290801150100, rifiutate anche senza RETURNING).
 *
 * Questo controllo tiene ferme le tre correzioni sull'ULTIMA definizione nelle migrazioni:
 * una `CREATE OR REPLACE` successiva che riporta il corpo vecchio rimette il difetto senza
 * che nessuno se ne accorga.
 *
 * Il censimento vivo sta nel database: `v_regole_che_pretendono_la_riga` deve restare vuota
 * e `regole_riga_appena_creata_consentite` tiene le regole verificate col loro motivo.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const CARTELLA = join(__dirname, "../../../supabase/migrations");
const MIGRAZIONI = readdirSync(CARTELLA)
  .filter((f) => /^\d{14}_.+\.sql$/.test(f))
  .sort();

/** Il corpo dell'ultima `CREATE OR REPLACE FUNCTION <schema>.<nome>`, fino al suo `$function$;`. */
function ultimaDefinizione(qualificato: string): { file: string; corpo: string } {
  const inizio = new RegExp(`create\\s+or\\s+replace\\s+function\\s+${qualificato.replace(".", "\\.")}\\s*\\(`, "i");
  for (const file of [...MIGRAZIONI].reverse()) {
    const testo = readFileSync(join(CARTELLA, file), "utf8");
    const trovato = inizio.exec(testo);
    if (!trovato) continue;
    const fine = testo.indexOf("$function$;", trovato.index);
    return { file, corpo: testo.slice(trovato.index, fine === -1 ? undefined : fine) };
  }
  throw new Error(`nessuna migrazione definisce ${qualificato}`);
}

/** L'ultima migrazione che nomina `testo`, col suo contenuto. */
function ultimoFileCon(testo: string): { file: string; sql: string } {
  for (const file of [...MIGRAZIONI].reverse()) {
    const sql = readFileSync(join(CARTELLA, file), "utf8");
    if (sql.includes(testo)) return { file, sql };
  }
  throw new Error(`nessuna migrazione nomina ${testo}`);
}

describe("la riga appena creata non è «inesistente, quindi vietata»", () => {
  it("le regole dei preventivatori accettano la riga del proprio INSERT", () => {
    // Undici tabelle (fv, sr, rst, bagni, tetti, clm, ele, idr, pav, pis, bozze di computo):
    // la restrittiva di lettura passa da commercial_document_access, che rilegge la riga.
    const { sql } = ultimoFileCon("CREATE POLICY commercial_document_source_select");
    expect(sql).toContain("commercial_source_riga_non_nello_snapshot");
  });

  it("la scappatoia guarda solo se la riga c'è, non chi può leggerla", () => {
    const { corpo } = ultimaDefinizione("private.commercial_source_riga_non_nello_snapshot");
    // Deve restare un semplice EXISTS per id: è vera solo per la riga che non è nello
    // snapshot del comando, e in una SELECT normale ogni riga restituita ci è dentro.
    expect(corpo).toMatch(/SELECT EXISTS\(SELECT 1 FROM public\.%I x WHERE x\.id=\$1\)/i);
    expect(corpo).toContain("RETURN NOT esiste");
  });

  it("commercial_resource_exists vieta solo la risorsa di un'altra azienda", () => {
    const { corpo } = ultimaDefinizione("private.commercial_resource_exists");
    // Prima il controllo vero (stessa azienda), poi: se la risorsa non si vede da nessuna
    // parte non è «mancante», è in corso di inserimento.
    expect(corpo).toContain("WHERE id=$1 AND company_id=$2");
    expect(corpo).toMatch(/altrove/);
    expect(corpo).toContain("RETURN NOT altrove");
  });

  it("commercial_actor_scope_allowed vieta solo l'opportunità di un'altra azienda", () => {
    const { corpo } = ultimaDefinizione("private.commercial_actor_scope_allowed");
    // Il controllo deve essere «esiste E non è mia», non «non esiste come mia».
    expect(corpo).toContain("EXISTS(SELECT 1 FROM public.marketing_opportunities WHERE id=p_opportunity_id)");
  });

  it("il guardiano vive nel database, e ogni regola classificata ha il suo motivo", () => {
    const { sql } = ultimoFileCon("v_regole_che_pretendono_la_riga");
    expect(sql).toContain("regole_riga_appena_creata_consentite");
    const righe = [...sql.matchAll(/\n \('([a-z0-9_]+)','([a-z0-9_]+)','((?:[^']|'')+)'\)/g)];
    expect(righe.length).toBeGreaterThanOrEqual(14);
    for (const [, tabella, regola, motivo] of righe) {
      expect(motivo.length, `${tabella}.${regola} senza motivo`).toBeGreaterThan(40);
    }
  });
});
