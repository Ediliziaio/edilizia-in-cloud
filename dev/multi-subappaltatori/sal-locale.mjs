// Dati sintetici della prova SAL nell'interfaccia: una ditta senza accesso, due commesse, tre contratti.
import { databaseSal, conOrigine, conAcconto, id, az, ordine, ordine2, scheda } from './database-sal.mjs';
export async function preparaSal() {
  const db = await databaseSal();
  await conOrigine(db);
  await conAcconto(db);
  await db.exec(`reset role; alter table orders add order_code text, add description text;
    update orders set order_code='C-2027-014',description='Villa Bianchi' where id='${ordine}';
    update orders set order_code='C-2027-021',description='Condominio Aurora' where id='${ordine2}';
    alter table subappaltatori_sicurezza add durc_scadenza date;
    update subappaltatori_sicurezza set ragione_sociale='Impresa Alfa',durc_scadenza=current_date+120;
    insert into contratti_subappalto(id,company_id,order_id,subappaltatore_id,numero_contratto,descrizione_lavori,importo_contrattuale,ritenuta_garanzia_pct) values
      ('${id(40)}','${az}','${ordine}','${scheda}','SUB-01','Intonaci (con quadro lavori)',1320,5),
      ('${id(47)}','${az}','${ordine}','${scheda}','SUB-02','Assistenze murarie',1000,5),
      ('${id(48)}','${az}','${ordine2}','${scheda}','SUB-03','Ripristini facciata',500,5);
    set role authenticated;`);
  const voci = [{ id: id(42), descrizione: 'Intonaco', base: 'misura', unita: 'm²', quantita: 60, prezzo: 22 }];
  await db.query(`select subappalto_quadro_registra($1,$2,$3,$4::jsonb,'sal_periodici',30,'Quadro lavori di prova',1320)`, [az, id(40), id(41), JSON.stringify(voci)]);
  return db;
}
const nome = s => {
  if (!/^[a-z_0-9]+$/.test(s)) throw new Error('Nome non valido');
  return s;
};
async function chiama(db, q) {
  const args = q.args ?? {}, chiavi = Object.keys(args).map(nome);
  const c = await db.query('select 1 from pg_proc where proname=$1', [nome(q.fn)]);
  if (!c.rows.length) throw Object.assign(new Error('Funzione assente nella prova: ' + q.fn), { code: 'PGRST202' });
  const testi = x => Array.isArray(x) && x.every(y => typeof y === 'string');
  const valori = chiavi.map(k => (args[k] && typeof args[k] === 'object' && !testi(args[k]) ? JSON.stringify(args[k]) : args[k]));
  const elenco = chiavi.map((k, i) => `${k}=>$${i + 1}`).join(',');
  return (await db.query(`select public.${q.fn}(${elenco}) r`, valori)).rows[0].r;
}
export async function rispondiSal(db, q) {
  if (q.fn) return chiama(db, q);
  const t = nome(q.table);
  const colonne = (await db.query(`select column_name c from information_schema.columns where table_schema='public' and table_name=$1`, [t])).rows.map(r => r.c);
  if (!colonne.length) return [];
  const f = (q.filters ?? []).filter(([k]) => colonne.includes(k));
  const dove = da => {
    if (!f.length) return '';
    return ' where ' + f.map(([k, v], i) => `${nome(k)}::text=any($${da + i}::text[])`).join(' and ');
  };
  const filtri = f.map(([, v]) => (Array.isArray(v) ? v : [v]).map(String));
  if (q.update) {
    const k = Object.keys(q.update).map(nome);
    const campi = k.map((c, i) => `${c}=$${i + 1}`).join(',');
    return (await db.query(`update public.${t} set ${campi}${dove(k.length + 1)} returning *`, [...Object.values(q.update), ...filtri])).rows;
  }
  const ordine = colonne.includes('numero_sal') ? ' order by numero_sal' : '';
  // to_jsonb: date e numeri nella stessa forma che manda il server vero.
  const righe = (await db.query(`select to_jsonb(x) r from public.${t} x${dove(1)}${ordine}`, filtri)).rows.map(x => x.r);
  if (t !== 'contratti_subappalto') return righe;
  const ordini = (await db.query('select * from orders')).rows;
  return righe.map(r => ({ ...r, commessa: ordini.find(o => o.id === r.order_id) ?? null }));
}
