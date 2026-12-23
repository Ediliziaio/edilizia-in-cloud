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
    const fine = Math.min(...["$function$;", "$fn$;"].map((t) => { const i = testo.indexOf(t, trovato.index); return i === -1 ? Number.POSITIVE_INFINITY : i; }));
    return { file, corpo: testo.slice(trovato.index, Number.isFinite(fine) ? fine : undefined) };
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
    // Due correzioni dello stesso giorno si sono annullate a vicenda: 20290801150100 ha
    // aggiunto la tolleranza, 20290801180000 ha riscritto la funzione con query statiche
    // (per i 9,5 s sulle opportunità di BeMade) riportando il «non la vedo → vietata», e le
    // automazioni si sono rotte di nuovo. 20290802120000 tiene insieme le due. Qui si
    // controlla l'INTENZIONE, non la forma, così regge anche alla prossima riscrittura.
    const { corpo, file } = ultimaDefinizione("private.commercial_resource_exists");
    const piatto = corpo.replace(/\s+/g, " ");
    // 1. la risorsa dell'azienda che chiede resta ammessa;
    expect(piatto, `${file}: manca il controllo sull'azienda`).toMatch(/company_id\s*=\s*p_company/);
    // 2. e quella che non si vede DA NESSUNA PARTE non è «mancante, quindi vietata»: è la
    //    riga in corso di inserimento, che una funzione STABLE non può vedere.
    expect(piatto, `${file}: manca la tolleranza per la riga appena creata`).toMatch(/RETURN NOT\s*\(?\s*EXISTS|RETURN NOT altrove/);
  });

  it("commercial_actor_scope_allowed vieta solo l'opportunità di un'altra azienda", () => {
    const { corpo } = ultimaDefinizione("private.commercial_actor_scope_allowed");
    // Il controllo deve essere «esiste E non è mia», non «non esiste come mia».
    expect(corpo).toContain("EXISTS(SELECT 1 FROM public.marketing_opportunities WHERE id=p_opportunity_id)");
  });

  it("il registro dei file non rivendica la grafica di piattaforma", () => {
    // 02/12/2026: lo snapshot del modello cita `pdf-stock/…` e `module-art/…`, che più
    // aziende usano di proposito. La prima che le citava se le intestava e le toglieva
    // alle altre: «Storage reference company mismatch» alla creazione del preventivo.
    const { corpo } = ultimaDefinizione("private.commercial_storage_register");
    expect(corpo).toContain("commercial_storage_grafica_condivisa");
    // E la quarantena non deve più vietare a un'azienda la propria grafica: si vieta solo
    // il riferimento di un'ALTRA azienda.
    expect(corpo).not.toMatch(/source_type='__quarantine'\)\)\s*OR\s*EXISTS/i);
  });

  it("il file appena caricato non è «non citato, quindi vietato»", () => {
    // Il caricamento avviene prima della riga in order_attachments: la RETURNING
    // dell'INSERT in storage.objects passava da una regola che pretendeva l'allegato.
    const { sql } = ultimoFileCon("ALTER POLICY office_attachment_file_read");
    expect(sql).toContain("office_attachment_file_in_arrivo");
    const { corpo } = ultimaDefinizione("private.office_attachment_file_in_arrivo");
    // Solo la finestra prima dell'allegato, e solo a chi potrebbe comunque crearlo.
    expect(corpo).toContain("not exists (select 1 from public.order_attachments a");
    expect(corpo).toContain("can_edit_orders");
  });

  it("le viste nate da proprietario non tornano invoker", () => {
    // Lo specchio dell'incidente del 10/11: `security_invoker` su una vista che filtra da
    // sé e legge tabelle senza GRANT per chi chiama non fa trapelare niente, la rende
    // illeggibile a tutti. Il 02/12 erano cinque, rapportini e prenotazioni comprese.
    const { sql } = ultimoFileCon("RESET (security_invoker)");
    for (const vista of [
      "campo_rapportini_visibili",
      "public_appointment_slots",
      "public_booking_calendars",
      "public_calendar_busy_slots",
      "public_calendar_owner_prefs",
    ]) {
      expect(sql, `${vista} deve restare da proprietario`).toContain(vista);
    }
  });

  it("la pagina pubblica di prenotazione non passa dalle viste invoker", () => {
    // `impegni_interni_persona` e `outlook_calendar_busy_slots` restano invoker, perché le
    // leggono anche gli utenti interni: da visitatore la prima dava 42501
    // (`aziende_con_permesso`) e la seconda zero righe in silenzio, cioè uno slot occupato
    // mostrato libero. La vista pubblica legge due copie da proprietario in `private`.
    const { sql } = ultimoFileCon("CREATE OR REPLACE VIEW public.public_calendar_busy_slots");
    expect(sql).toContain("private.impegni_titolari_pubblici");
    expect(sql).toContain("private.outlook_impegni_titolari_pubblici");
    expect(sql).not.toMatch(/FROM\s+(public\.)?impegni_interni_persona/i);
    expect(sql).not.toMatch(/FROM\s+(public\.)?outlook_calendar_busy_slots/i);
    // Le copie restano irraggiungibili da fuori: ci si arriva solo dalla vista pubblica.
    expect(sql).toContain("REVOKE ALL ON private.impegni_titolari_pubblici FROM PUBLIC, anon, authenticated");
  });

  it("il guardiano vive nel database, e ogni regola classificata ha il suo motivo", () => {
    // La definizione, non una citazione: una migrazione che nomina il guardiano in un commento non lo ridefinisce.
    const { sql } = ultimoFileCon("CREATE OR REPLACE VIEW public.v_regole_che_pretendono_la_riga");
    expect(sql).toContain("regole_riga_appena_creata_consentite");
    const righe = [...sql.matchAll(/\n \('([a-z0-9_]+)','([a-z0-9_]+)','((?:[^']|'')+)'\)/g)];
    expect(righe.length).toBeGreaterThanOrEqual(14);
    for (const [, tabella, regola, motivo] of righe) {
      expect(motivo.length, `${tabella}.${regola} senza motivo`).toBeGreaterThan(40);
    }
  });
});

/**
 * Due funzioni confrontano alla lettera il testo delle regole di lettura (e di due viste) e, se una sola parola è
 * diversa, fermano Scadenzario e fatture ricevute per tutte le aziende. Chi cambia una di quelle regole aggiorna
 * il controllo e lo esegue nella stessa migrazione: così, se non torna, si annulla la migrazione e non la pagina.
 */
describe("chi cambia una regola confrontata alla lettera rilancia il controllo nella stessa migrazione", () => {
  const CONTROLLI = [
    {
      funzione: "private.scadenze_saldi_policy_contract",
      tabelle: "scadenze|invoices",
      viste: "documenti_fiscali_elenco_con_importate|scadenze_incassi_canonici",
      // L'ultima volta che regole e controllo sono stati rimessi pari.
      dopo: "20290901420000",
    },
    {
      funzione: "private.ricevute_reader_policy_contract",
      tabelle: "fatture_ricevute|company_costs|rate_fornitori",
      viste: null,
      dopo: "20290811190000",
    },
  ];
  const tocca = (sql: string, { tabelle, viste }: { tabelle: string; viste: string | null }) =>
    new RegExp(`(create|alter|drop)\\s+policy\\s+(if\\s+exists\\s+)?("[^"]+"|\\S+)\\s+on\\s+(public\\.)?(${tabelle})(?!\\w)`, "i").test(sql)
    || (!!viste && new RegExp(`create\\s+(or\\s+replace\\s+)?view\\s+(public\\.)?(${viste})(?!\\w)`, "i").test(sql));

  it.each(CONTROLLI)("$funzione", (controllo) => {
    const richiamo = `perform ${controllo.funzione}()`;
    const dimenticate = MIGRAZIONI.filter((f) => f.slice(0, 14) > controllo.dopo)
      .map((f) => ({ f, sql: readFileSync(join(CARTELLA, f), "utf8").replace(/--[^\n]*/g, "") }))
      .filter(({ sql }) => tocca(sql, controllo) && !sql.toLowerCase().includes(richiamo))
      .map(({ f }) => f);
    expect(dimenticate, `aggiungi «${richiamo};» in fondo, dopo aver aggiornato il testo atteso`).toEqual([]);
  });

  it("riconosce una regola cambiata senza richiamo", () => {
    const [scadenze] = CONTROLLI;
    expect(tocca("create policy prova on public.scadenze for select using (true);", scadenze)).toBe(true);
    expect(tocca('drop policy if exists "Una regola" on invoices;', scadenze)).toBe(true);
    expect(tocca("create policy prova on public.scadenze_date_concordate for select using (true);", scadenze)).toBe(false);
  });
});
