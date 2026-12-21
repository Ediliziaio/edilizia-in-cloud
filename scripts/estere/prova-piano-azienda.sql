begin;
do $$
declare c uuid:='d3000000-0000-4000-a000-000000000001'; p jsonb; f uuid;
begin
 select id into strict f from public.fatture_ricevute where company_id=c and numero_fattura='TEST-150';
 perform set_config('request.jwt.claim.sub','d3000000-0000-4000-a000-000000000011',true);
 set local role authenticated;
 p:=public.estere_conti(c);
 begin
 perform public.estere_conti(gen_random_uuid());
 raise exception 'Visibile fuori azienda';
 exception when raise_exception then if sqlerrm<>'Accesso negato' then raise;end if;end;
 begin
 perform public.estere_conti(c,p->'conti',0);
 raise exception 'Versione obsoleta accettata';
 exception when raise_exception then if sqlerrm not like 'Piano modificato%' then raise;end if;end;
 reset role;
 update public.contabilita_conti set attivo=false where company_id=c and id=(p->'conti'->>'banca')::uuid;
 set local role authenticated;
 begin
 perform public.estere_chiusura_demo(f,'cambi');
 raise exception 'Conto disattivato utilizzato';
 exception when raise_exception then if sqlerrm<>'Verifica i conti aziendali' then raise;end if;end;
end $$;
rollback;
