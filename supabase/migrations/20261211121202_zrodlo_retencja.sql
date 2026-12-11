-- Retencja źródła wizyty: 3 lata (decyzja prawnika, 11.12.2026).
--
-- Źródło leada (etap 1 od 20.11.2026, etap 1b od 10.12.2026) leży w dwóch
-- miejscach i do tej migracji nic go nie usuwało:
--
--  * ud_clients.form_data.zrodlo — oznaczenia kampanii, identyfikator kliknięcia
--    reklamy (tylko za zgodą marketingową), domena odsyłacza, strona wejścia;
--    zapisany przy wniosku. Po 3 latach od złożenia wniosku znika SAMO pole
--    `zrodlo` — reszta wniosku żyje według zasad kartoteki (umowa, archiwizacja),
--    a nie według tej reguły.
--  * ud_klikniecia — kliknięcia „Kup online u Leadenhall" (czas, miejsce, kampania,
--    strona wejścia, domena odsyłacza). Po 3 latach od kliknięcia wiersz znika.
--
-- Bez tej funkcji zdanie „przechowujemy 3 lata" w polityce prywatności byłoby
-- nieprawdą. Najstarsze dane w chwili pisania: kliknięcie z 11.11.2026, wniosek
-- ze źródłem z 22.11.2026 — pierwsze usunięcia w listopadzie 2029, dlatego
-- zadanie powstaje WŁĄCZONE (wyłączone zostałoby zapomniane).
--
-- Rzeczy, których nie upraszczaj:
--  * UPDATE ustawia wyłącznie form_data. Na ud_clients stoi wyzwalacz CRM
--    `crm_ud_klient_do_crm` (AFTER INSERT OR UPDATE OF full_name, email, phone)
--    — nie odpala się, dopóki SET nie dotyka tych kolumn. Nie dopisuj do tego
--    UPDATE-u niczego „przy okazji" (np. updated_at).
--  * jsonb_typeof = 'object' przed `?` i `-`: na skalarze tekstowym `?` zwraca
--    prawdę ('"zrodlo"'::jsonb ? 'zrodlo'), a `-` rzuca wyjątek — jeden taki
--    wiersz zatrzymałby retencję dla wszystkich.
--  * lock_timeout 5 s: wiersz klienta zablokowany przez panel nie trzyma
--    zadania w nieskończoność; przebieg odpada i powtarza się następnej nocy.
--  * Granica ostra (`<`): wniosek złożony dokładnie 3 lata temu jeszcze zostaje.
--  * Wniosek bez created_at (kolumna dopuszcza NULL) nie jest ruszany —
--    nie wiadomo, kiedy minęły 3 lata.

create or replace function public.ud_zrodlo_retencja()
returns jsonb
language plpgsql
security invoker
set search_path = ''
set lock_timeout = '5s'
as $$
declare
  v_klikniecia integer;
  v_wnioski integer;
begin
  delete from public.ud_klikniecia
   where czas < now() - interval '3 years';
  get diagnostics v_klikniecia = row_count;

  update public.ud_clients
     set form_data = form_data - 'zrodlo'
   where created_at < now() - interval '3 years'
     and jsonb_typeof(form_data) = 'object'
     and form_data ? 'zrodlo';
  get diagnostics v_wnioski = row_count;

  return jsonb_build_object('klikniecia', v_klikniecia, 'wnioski', v_wnioski);
end;
$$;

revoke all on function public.ud_zrodlo_retencja() from public, anon, authenticated;
grant execute on function public.ud_zrodlo_retencja() to service_role;

-- Codziennie 02:40 UTC, po retencji szkiców (02:20).
do $$
begin
  if not exists (select 1 from cron.job where jobname = 'zrodlo-retencja') then
    perform cron.schedule(
      'zrodlo-retencja',
      '40 2 * * *',
      'select public.ud_zrodlo_retencja()'
    );
  end if;
end $$;
