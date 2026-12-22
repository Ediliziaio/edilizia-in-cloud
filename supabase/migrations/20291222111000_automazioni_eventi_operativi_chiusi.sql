-- Le funzioni di trigger dei segnali dal cantiere (20291222110000) non devono essere
-- eseguibili da nessuno: allo scatto il privilegio non viene controllato.
-- Senza questa chiusura comparivano «NON CLASSIFICATA» in v_funzioni_aperte_ad_anon.
revoke all on function public.fire_hr_richiesta_automation() from public, anon, authenticated;
revoke all on function public.fire_hr_assenza_automation() from public, anon, authenticated;
revoke all on function public.fire_campo_rapportino_automation() from public, anon, authenticated;
revoke all on function public.fire_rapportino_corretto_automation() from public, anon, authenticated;
revoke all on function public.fire_ordine_variazione_automation() from public, anon, authenticated;
revoke all on function public.fire_misure_cambiate_automation() from public, anon, authenticated;
revoke all on function public.fire_collaudo_automation() from public, anon, authenticated;
revoke all on function public.fire_mezzo_segnalazione_automation() from public, anon, authenticated;
revoke all on function public.fire_sottofase_ritardo_automation() from public, anon, authenticated;
