"""Indice offline delle prove browser e delle esportazioni."""
import html
import json
import sys
from pathlib import Path

root = Path(sys.argv[1])
rows = json.loads((root / "verifica.json").read_text())
pages = json.loads((root / "Pagine.json").read_text())
assert len(rows) == 60 and len({r["file"] for r in rows}) == 60
assert all(not r["overflow"] and (root / (r["file"] + ".pdf")).is_file() for r in rows)
assert len(pages) == 262 and not any(p["anomalie"] for p in pages)
cards = []
for r in rows:
    amount = f'{r["total"]:,.2f}'.translate(str.maketrans(",.", ".,"))
    cards.append(f'''<a href="{html.escape(r["file"])}.pdf"><small>{r["file"][:2]} · {r["width"]} px</small>
    <strong>{html.escape(r["name"])}</strong><span>{amount} € IVA inclusa ↗</span></a>''')
links = " ".join(f'<a href="Prova-{n}.pdf">{n} {"voce" if n == 1 else "voci"} ↗</a>' for n in [1,10,50,100])
(root / "Indice.html").write_text(f'''<!doctype html><html lang="it"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>Demo Azienda 2 · Collaudo</title>
<style>body{{margin:0 auto;padding:4vw;max-width:1120px;font:16px/1.5 system-ui;background:#f2f6f5;color:#103c3f}}
header{{background:#103c3f;color:white;padding:clamp(20px,4vw,48px);border-radius:18px}}
p{{max-width:74ch}}h1{{line-height:1.13;font-size:clamp(28px,4vw,48px);margin:14px 0}}
main{{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(275px,100%),1fr));gap:12px}}
nav{{display:flex;flex-wrap:wrap;gap:12px;margin:16px 0 32px}}a{{color:inherit;text-decoration:none;background:white;padding:18px;border-radius:12px;display:grid;gap:8px;border:1px solid #d5e4df}}
a:hover,a:focus{{border-color:#008779}}strong{{font-size:18px}}span,small{{color:#176757}}small{{font-variant-numeric:tabular-nums}}</style>
<header>EDILIZIA IN CLOUD &nbsp; / &nbsp; DEMO AZIENDA 2<h1>60 proposte in 30 settori</h1>
<p>Due prove per settore con prezzi fittizi. Ogni PDF usa una sola lavorazione di base per confrontare il totale dopo il salvataggio e la riapertura. I tre livelli hanno quindi lo stesso importo.</p>
<p>Le larghezze indicano la finestra Chromium usata per il test. Le bozze sono locali e non sono state inviate.</p></header>
<h2>Prove con descrizioni lunghe</h2><nav>{links}</nav>
<h2>Preventivi di esempio</h2><main>{"".join(cards)}</main>
<h2>Verifica del catalogo</h2><p>{sum(p["pagine"] for p in pages)} pagine in {len(pages)} PDF esaminate con controlli automatici su testo e margini. La revisione visiva è stata effettuata a campione.</p>
<nav><a href="Pagine.json">Esiti del catalogo</a><a href="verifica.json">Esiti del browser</a></nav></html>''')
