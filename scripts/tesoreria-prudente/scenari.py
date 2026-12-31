"""Interrogazioni comuni ai due collaudi, solo identificativi sintetici."""
c="'af310000-0000-4000-a000-000000000001'"
m="'af310000-0000-4000-a000-000000000044'"
args=c+','+m
rows="""'[{"tipo":"invoice","id":"af310000-0000-4000-a000-000000000030","importo":100}]'"""
auth="""
set local request.headers='{"x-azienda-scheda":"af310000-0000-4000-a000-000000000001"}';
set local request.jwt.claim.role='authenticated';
set local request.jwt.claim.sub='af310000-0000-4000-a000-000000000010';
set local request.jwt.claims='{"sub":"af310000-0000-4000-a000-000000000010","role":"authenticated"}';
set local role authenticated;
"""
rev=f"(public.bank_movimento_dettaglio({args})#>>'{{links,revision}}')::int"
work=[f"select public.tes_quadro({c},true)->>'totale';",
      f"select public.tes_ricerca_commessa({c},'Z89')#>>'{{0,titolo}}';",
      f"select public.tes_bozza({args},'salva',{rev},{rows})->0->>'importo';",
      f"select public.bank_movimento_dettaglio({args})#>>'{{links,remaining}}';"]
