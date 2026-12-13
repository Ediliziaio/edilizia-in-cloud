"""Segnala voci da riconciliare nella proiezione locale. Non propone rettifiche."""
from collections import Counter, defaultdict
from decimal import Decimal
import hashlib
import json
from pathlib import Path
import tempfile
from demo2_snapshot import cartella

def elenco():
    root=cartella()
    manifest=json.loads((root/'verifica.json').read_text())
    def rows(table):
        raw=(root/(table+'.json')).read_bytes()
        if hashlib.sha256(raw).hexdigest()!=manifest[table]['sha256']:
            raise ValueError('Impronta inattesa '+table)
        return json.loads(raw)
    orders={r['id'] for r in rows('orders') if r['deleted_at'] is None}
    items={r['id']:r for r in rows('order_items') if r['order_id'] in orders}
    supplied={r['order_item_id'] for r in rows('warehouse_movements') if r['movement_type']=='scarico'}
    supplied.update(r['order_item_id'] for r in rows('ddt_consegne'))
    evidence=defaultdict(list)
    for r in rows('campo_rapportini'):
        if r['stato']!='approvato' or r['annullato_at'] or r['order_id'] not in orders:
            continue
        for position,m in enumerate(r['materiali_usati'],1):
            key=m.get('order_item_id')
            item=items.get(key)
            if not item or key in supplied or item['order_id']!=r['order_id'] or item['unita_misura']=='a corpo':
                continue
            evidence[key].append(dict(rapportino=r['id'],data=r['data_lavoro'],posizione=position,
                unita=m.get('unita') or m.get('unita_misura'),quantita=m.get('quantita')))
    cases=[]
    for key,details in sorted(evidence.items()):
        item=items[key]
        unit=item['unita_misura']
        cases.append(dict(commessa=item['order_id'],riga=key,stato=item['status'],
            unita=unit,unita_differente=any(e['unita']!=unit for e in details),
            ricevuta=item['quantity_received'],articolo=item['stock_item_id'],voci=details))
    with tempfile.NamedTemporaryFile(mode='w',dir=root,delete=False) as f:
        json.dump(cases,f,indent=2)
    Path(f.name).replace(root/'da-verificare.json')
    print('Righe senza DDT abbinato o scarico di deposito',len(cases))
    for unit,diff in sorted({(x['unita'],x['unita_differente']) for x in cases},key=str):
        group=[x for x in cases if (x['unita'],x['unita_differente'])==(unit,diff)]
        lines=[l for x in group for l in x['voci']]
        print('UM',unit,'stati',dict(Counter(x['stato'] for x in group)),'voci',dict(Counter(l['unita'] for l in lines)))
        if not diff and unit and all(l['quantita'] is not None for l in lines):
            print('Quantità dichiarata',sum(Decimal(str(l['quantita']).replace(',','.')) for l in lines),unit)

if __name__=='__main__': elenco()
