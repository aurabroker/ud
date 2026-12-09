-- Testy SQL statystyk według źródła leada: public.ud_leady_statystyki_zrodla
-- (migracja 20261120110000_statystyki_zrodla.sql, zastąpiona w etapie 1b przez
-- …_statystyki_zrodla_strony.sql — odsyłacz w grupach i tablica `strony`;
-- testy etapu 1b stoją w osobnym bloku na końcu). Uruchamia je
-- apps/panel/scripts/test-leady-sql.mjs po leady.sql, na tym samym klastrze.
--
-- Całość w jednej transakcji wycofywanej na końcu: czyścimy tabele leadów
-- i kartotekę, wstawiamy własne dane z policzonymi na papierze liczbami,
-- a po testach baza wraca do stanu po leady.sql (testy współbieżności
-- w runnerze jadą dalej na nim).
--
-- Funkcja oddaje SUROWE grupy (platne, utm_source, utm_medium, link_agenta,
-- ma_zrodlo, kampania) — rodzaj „Google Ads / Link agenta / Inne / Brak danych"
-- liczy apps/panel/src/lib/zrodlo.js i tam jest testowany.

begin;

truncate public.ud_leady_widok_uzytkownika, public.ud_leady_notatki, public.ud_leady_historia, public.ud_leady_pliki,
         public.ud_leady, public.ud_offers, public.ud_clients cascade;

update public.ud_user_profiles
   set role = case when id = tt.id_adm() then 'admin' else 'user' end,
       active = (id <> tt.id_ines()),
       prowizja_procent = case when id = tt.id_adm() then 20 when id = tt.id_ula() then 15 end
 where id in (tt.id_adm(), tt.id_ula(), tt.id_olek(), tt.id_ines());

-- Klient z leadem. Sprzedaż: etap „Wygrany", data sprzedaży, składka, opcjonalnie
-- stawka zapisana przy sprzedaży i sprzedawca inny niż opiekun.
create function pg_temp.k(p_nr int, p_nazwa text, p_source text, p_utworzono timestamptz, p_form jsonb, p_kod text,
                          p_opiekun uuid, p_sprzedano timestamptz default null, p_skladka numeric default null,
                          p_stawka numeric default null, p_sprzedawca uuid default null, p_lead boolean default true,
                          p_etap_od timestamptz default null, p_wygrany boolean default null)
returns void language plpgsql as $$
declare
  v_klient uuid := ('c1000000-0000-0000-0000-' || lpad(p_nr::text, 12, '0'))::uuid;
begin
  insert into public.ud_clients (id, created_at, full_name, source, form_data, affiliate_code_used)
  values (v_klient, p_utworzono, p_nazwa, p_source, p_form, p_kod);
  if p_lead then
    insert into public.ud_leady (pipeline_id, etap_id, klient_id, opiekun_id, etap_od,
                                 skladka_roczna, sprzedano_at, prowizja_procent, sprzedawca_id)
    values (tt.pipeline(), tt.etap(case when p_sprzedano is not null or p_wygrany then 'wygrany' else 'nowy' end), v_klient, p_opiekun,
            coalesce(p_etap_od, p_sprzedano, p_utworzono), p_skladka, p_sprzedano, p_stawka, p_sprzedawca);
  end if;
end $$;

-- Grupa o dokładnie tych kluczach (null = brak wartości) albo null. Odsyłacz
-- (etap 1b) jest siódmym kluczem grupy: bez niego dwie grupy różniące się tylko
-- odsyłaczem pasowałyby naraz i funkcja oddałaby przypadkową.
create function pg_temp.g(w jsonb, p boolean, s text, m text, l boolean, z boolean, kamp text, o text default null) returns jsonb language sql as $$
  select x from jsonb_array_elements(w -> 'grupy') x
   where (x ->> 'platne')::boolean = p and x ->> 'utm_source' is not distinct from s and x ->> 'utm_medium' is not distinct from m
     and (x ->> 'link_agenta')::boolean = l and (x ->> 'ma_zrodlo')::boolean = z and x ->> 'kampania' is not distinct from kamp
     and x ->> 'odsylacz' is not distinct from o $$;
-- Miary grupy jako „wnioski/sprzedaże/składki/prowizja/bez stawki" (bez zer po przecinku).
create function pg_temp.m(x jsonb) returns text language sql as $$
  select format('%s/%s/%s/%s/%s', x ->> 'wnioski', x ->> 'sprzedaze', trim_scale((x ->> 'skladka_roczna_suma')::numeric),
                trim_scale((x ->> 'prowizja_suma')::numeric), x ->> 'bez_stawki') $$;
create function pg_temp.suma(w jsonb, pole text) returns numeric language sql as $$
  select coalesce(sum((x ->> pole)::numeric), 0) from jsonb_array_elements(w -> 'grupy') x $$;
-- To samo po tablicy `strony` (etap 1b) i wiersz tej tablicy o podanych kluczach.
create function pg_temp.suma_s(w jsonb, pole text) returns numeric language sql as $$
  select coalesce(sum((x ->> pole)::numeric), 0) from jsonb_array_elements(w -> 'strony') x $$;
create function pg_temp.s(w jsonb, utm text, o text, strona text, z boolean default true) returns jsonb language sql as $$
  select x from jsonb_array_elements(w -> 'strony') x
   where x ->> 'utm_source' is not distinct from utm and x ->> 'odsylacz' is not distinct from o
     and x ->> 'strona_wejscia' is not distinct from strona and (x ->> 'ma_zrodlo')::boolean = z
     and (x ->> 'platne')::boolean = false and (x ->> 'link_agenta')::boolean = false $$;
-- Sprzedaże, składki i prowizja po wszystkich grupach = podsumowanie ud_leady_statystyki.
create function pg_temp.zgodne(p_user uuid, p_od timestamptz, p_do timestamptz, p_agent uuid) returns boolean language sql as $$
  select pg_temp.suma(z, 'sprzedaze') = (s -> 'podsumowanie' ->> 'sprzedaze')::numeric
     and pg_temp.suma(z, 'z_danymi') = (s -> 'podsumowanie' ->> 'z_danymi')::numeric
     and pg_temp.suma(z, 'skladka_roczna_suma') = (s -> 'podsumowanie' ->> 'skladka_roczna_suma')::numeric
     and pg_temp.suma(z, 'prowizja_suma') = (s -> 'podsumowanie' ->> 'prowizja_suma')::numeric
     and pg_temp.suma(z, 'bez_stawki') = (s -> 'podsumowanie' ->> 'bez_stawki')::numeric
     and (s -> 'podsumowanie' ->> 'sprzedaze')::int > 0
    from (select public.ud_leady_statystyki_zrodla(p_user, p_od, p_do, p_agent) z,
                 public.ud_leady_statystyki(p_user, p_od, p_do, p_agent) s) q $$;

-- ─── Dane (stawki: Ada 20%, Ula 15%, Olek bez stawki) ──────────────────────
select pg_temp.k(1, 'Ads Jeden', 'form', '2026-03-10 12:00+01',
  '{"zrodlo": {"utm_source": "ads", "utm_medium": "internet", "utm_campaign": "jesien26", "utm_term": "utrata",
               "platne": true, "zgoda_marketing": true, "gclid": "GCLID-SEKRET-123"}}', null,
  tt.id_ula(), '2026-03-20 12:00+01', 3000);                                         -- 15% → 450
select pg_temp.k(2, 'Ads Dwa', 'form', '2026-03-12 12:00+01',
  '{"zrodlo": {"utm_source": "  Google ", "utm_medium": "CPC", "utm_campaign": "jesien26", "platne": false, "zgoda_marketing": false}}',
  null, tt.id_olek());
select pg_temp.k(3, 'Ads Trzy', 'form', '2026-04-02 12:00+02',
  '{"zrodlo": {"gad_source": "1", "gad_campaignid": "998877", "platne": true, "zgoda_marketing": false}}', null,
  tt.id_ula(), '2026-04-05 12:00+02', 1200, 10);                                     -- stawka z chwili sprzedaży 10% → 120
select pg_temp.k(4, 'Agent Link', 'form', '2026-03-11 12:00+01', '{}', ' AG7 ',
  tt.id_ula(), '2026-03-25 12:00+01', 2000);                                         -- 300
select pg_temp.k(5, 'Agent z FB', 'form', '2026-03-13 12:00+01',
  '{"zrodlo": {"utm_source": "facebook", "platne": false, "zgoda_marketing": false}}', 'AG7', tt.id_olek());
select pg_temp.k(6, 'Inne FB', 'form', '2026-03-14 12:00+01',
  '{"zrodlo": {"utm_source": "FaceBook", "utm_medium": "social", "platne": false, "zgoda_marketing": true}}', null,
  tt.id_olek(), '2026-03-28 12:00+01', 1000);                                        -- Olek bez stawki → bez_stawki
select pg_temp.k(7, 'Inne fb małe', 'form', '2026-03-15 12:00+01',
  '{"zrodlo": {"utm_source": "facebook ", "utm_medium": "Social", "platne": false, "zgoda_marketing": false}}', null, tt.id_olek());
select pg_temp.k(8, 'Inne bez source', 'form', '2026-03-16 12:00+01',
  '{"zrodlo": {"utm_campaign": "x", "platne": false, "zgoda_marketing": false}}', null, null);
select pg_temp.k(9, 'Stary', 'direct', '2026-03-01 10:00+01', '{}', null,
  tt.id_ula(), '2026-03-05 12:00+01', 500);                                          -- 75
select pg_temp.k(10, 'Ręczny', 'manual', '2026-03-02 12:00+01', '{}', null,
  tt.id_ula(), '2026-03-06 12:00+01', 800);                                          -- 120, nie wniosek
select pg_temp.k(11, 'Polisa', 'polisa', '2026-03-03 12:00+01', '{"dodano_z": "polisa"}', null,
  tt.id_olek(), '2026-03-07 12:00+01', 900, 20, tt.id_olek(),
  p_etap_od => '2026-04-10 12:00+02');            -- 180, nie wniosek; do „Wygrany” weszła w kwietniu
select pg_temp.k(12, 'Zły form_data', 'form', '2026-03-17 12:00+01', '"tekst"', null, tt.id_ula());
select pg_temp.k(13, 'Tablica', 'form', '2026-03-18 12:00+01', '[1, 2]', null, tt.id_ula());
select pg_temp.k(14, 'Napis zamiast źródła', 'form', '2026-03-19 12:00+01', '{"zrodlo": "ads"}', null, tt.id_ula());
select pg_temp.k(15, 'Płatne napisem', 'form', '2026-03-20 12:00+01',
  '{"zrodlo": {"platne": "true", "utm_source": "mail"}}', null, tt.id_ula());
select pg_temp.k(16, 'Luty', 'form', '2026-02-20 12:00+01',
  '{"zrodlo": {"utm_campaign": "zima", "platne": true, "zgoda_marketing": true, "gclid": "GCLID-SEKRET-456"}}', null,
  tt.id_olek(), '2026-03-18 12:00+01', 600, null, tt.id_ula(),
  p_etap_od => '2026-02-25 12:00+01');            -- opiekun Olek, sprzedała Ula: 90; do „Wygrany” weszła w lutym
select pg_temp.k(17, 'Bez source', null, '2026-03-21 12:00+01', null, null, null);
select pg_temp.k(18, 'Bez leada', 'form', '2026-03-22 12:00+01',
  '{"zrodlo": {"utm_campaign": "jesien26", "platne": true, "zgoda_marketing": false}}', null, null, p_lead => false);
-- Sprzedaż bez zapisanej daty sprzedaży: okres po dacie wejścia do „Wygrany” (jak w ud_leady_statystyki).
select pg_temp.k(19, 'Bez daty sprzedaży', 'form', '2026-01-15 12:00+01',
  '{"zrodlo": {"utm_source": "partner", "platne": false, "zgoda_marketing": false}}', null,
  tt.id_ula(), null, 400, p_wygrany => true, p_etap_od => '2026-03-26 12:00+01');    -- 60

-- ─── Testy ──────────────────────────────────────────────────────────────────
do $$
declare
  w jsonb; s jsonb; marzec_od timestamptz := '2026-03-01 00:00 Europe/Warsaw'; marzec_do timestamptz := '2026-04-01 00:00 Europe/Warsaw';
  wyjatek boolean;
begin
  -- Administrator, cały czas.
  w := public.ud_leady_statystyki_zrodla(tt.id_adm());
  perform tt.t('źródła admin: rola i agent', w ->> 'rola' = 'admin' and w -> 'agent' = 'null'::jsonb);
  perform tt.t('źródła admin: wnioski = klienci z wniosku (bez manual i polisa) = 17',
    pg_temp.suma(w, 'wnioski') = 17);
  perform tt.t('źródła admin: sprzedaże 9, składki 10400, prowizja 1395, 1 bez stawki',
    pg_temp.suma(w, 'sprzedaze') = 9 and pg_temp.suma(w, 'skladka_roczna_suma') = 10400
    and pg_temp.suma(w, 'prowizja_suma') = 1395 and pg_temp.suma(w, 'bez_stawki') = 1);
  perform tt.t('źródła admin: 12 grup, grup_wszystkich = długość listy',
    jsonb_array_length(w -> 'grupy') = 12 and (w ->> 'grup_wszystkich')::int = 12);
  perform tt.t('grupa: sprzedaż bez daty sprzedaży', pg_temp.m(pg_temp.g(w, false, 'partner', null, false, true, null)) = '1/1/400/60/0');

  perform tt.t('grupa: platne + ads/internet + kampania jesien26 (z gclid w danych)',
    pg_temp.m(pg_temp.g(w, true, 'ads', 'internet', false, true, 'jesien26')) = '1/1/3000/450/0');
  perform tt.t('grupa: utm_source i utm_medium małymi literami i przycięte („  Google " / „CPC")',
    pg_temp.m(pg_temp.g(w, false, 'google', 'cpc', false, true, 'jesien26')) = '1/0/0/0/0');
  perform tt.t('grupa: kampania z gad_campaignid, gdy brak utm_campaign; stawka z chwili sprzedaży (10%)',
    pg_temp.m(pg_temp.g(w, true, null, null, false, true, '998877')) = '1/1/1200/120/0');
  perform tt.t('grupa: link agenta (kod z odstępami) bez źródła',
    pg_temp.m(pg_temp.g(w, false, null, null, true, false, null)) = '1/1/2000/300/0');
  perform tt.t('grupa: link agenta i utm_source osobno od samego utm_source (rodzaj rozstrzyga zrodlo.js)',
    pg_temp.m(pg_temp.g(w, false, 'facebook', null, true, true, null)) = '1/0/0/0/0');
  perform tt.t('grupa: „FaceBook" i „facebook " to jedna grupa (wielkość liter, odstępy); sprzedaż bez stawki',
    pg_temp.m(pg_temp.g(w, false, 'facebook', 'social', false, true, null)) = '2/1/1000/0/1');
  perform tt.t('grupa: zrodlo bez utm_source — ma_zrodlo, kampania x',
    pg_temp.m(pg_temp.g(w, false, null, null, false, true, 'x')) = '1/0/0/0/0');
  perform tt.t('grupa: platne jako napis "true" NIE jest płatne (jak platne === true w zrodlo.js)',
    pg_temp.m(pg_temp.g(w, false, 'mail', null, false, true, null)) = '1/0/0/0/0'
    and pg_temp.g(w, true, 'mail', null, false, true, null) is null);
  perform tt.t('grupa bez źródła: stare wnioski, form_data napis/tablica, zrodlo napis, source null — ma_zrodlo false',
    pg_temp.m(pg_temp.g(w, false, null, null, false, false, null)) = '5/3/2200/375/0');
  perform tt.t('manual i polisa: nie są wnioskami, ich sprzedaże się liczą (w grupie bez źródła)',
    (pg_temp.g(w, false, null, null, false, false, null) ->> 'sprzedaze')::int = 3
    and (pg_temp.g(w, false, null, null, false, false, null) ->> 'wnioski')::int = 5);
  perform tt.t('klient bez leada: administrator liczy jego wniosek',
    pg_temp.m(pg_temp.g(w, true, null, null, false, true, 'jesien26')) = '1/0/0/0/0');
  perform tt.t('kolejność: najwięcej wniosków + sprzedaży pierwsze (grupa bez źródła: 5 + 3)',
    (w -> 'grupy' -> 0 ->> 'wnioski')::int = 5 and (w -> 'grupy' -> 0 ->> 'ma_zrodlo')::boolean = false);
  perform tt.t('identyfikatorów kliknięcia w wyniku nie ma (ani wartości, ani nazwy pola)',
    w::text not like '%SEKRET%' and w::text not like '%gclid%' and w::text not like '%gbraid%' and w::text not like '%wbraid%');
  perform tt.t('źródła = ud_leady_statystyki: admin, cały czas', pg_temp.zgodne(tt.id_adm(), null, null, null));

  -- Okres: wnioski po dacie utworzenia klienta, sprzedaże po dacie sprzedaży.
  w := public.ud_leady_statystyki_zrodla(tt.id_adm(), marzec_od, marzec_do);
  perform tt.t('okres marzec: 14 wniosków (bez kwietniowego, lutowego i styczniowego), 8 sprzedaży, 9200 zł, prowizja 1275',
    pg_temp.suma(w, 'wnioski') = 14 and pg_temp.suma(w, 'sprzedaze') = 8
    and pg_temp.suma(w, 'skladka_roczna_suma') = 9200 and pg_temp.suma(w, 'prowizja_suma') = 1275);
  perform tt.t('okres marzec: klient z lutego sprzedany w marcu (do „Wygrany” w lutym) — tylko sprzedaż, po dacie sprzedaży',
    pg_temp.m(pg_temp.g(w, true, null, null, false, true, 'zima')) = '0/1/600/90/0');
  perform tt.t('okres marzec: sprzedaż bez daty sprzedaży liczy się po wejściu do „Wygrany”',
    pg_temp.m(pg_temp.g(w, false, 'partner', null, false, true, null)) = '0/1/400/60/0');
  perform tt.t('okres marzec: wniosek i sprzedaż z kwietnia poza okresem (grupy nie ma)',
    pg_temp.g(w, true, null, null, false, true, '998877') is null);
  perform tt.t('okres: granica p_do wyłączna, p_od włączna',
    pg_temp.suma(public.ud_leady_statystyki_zrodla(tt.id_adm(), '2026-03-10 12:00+01', '2026-03-11 12:00+01'), 'wnioski') = 1);
  perform tt.t('źródła = ud_leady_statystyki: admin, marzec', pg_temp.zgodne(tt.id_adm(), marzec_od, marzec_do, null));
  perform tt.t('okres w przyszłości: pusto',
    public.ud_leady_statystyki_zrodla(tt.id_adm(), now() + interval '1 day', null) -> 'grupy' = '[]'::jsonb);

  -- Widoczność.
  w := public.ud_leady_statystyki_zrodla(tt.id_ula(), null, null, tt.id_olek());
  perform tt.t('agent (Ula) z cudzym agentem w parametrze: wyłącznie swoje',
    w ->> 'rola' = 'user' and w ->> 'agent' = tt.id_ula()::text);
  perform tt.t('agent: wnioski klientów, których lead prowadzi (9), sprzedaże, w których jest sprzedawcą (7)',
    pg_temp.suma(w, 'wnioski') = 9 and pg_temp.suma(w, 'sprzedaze') = 7
    and pg_temp.suma(w, 'skladka_roczna_suma') = 8500 and pg_temp.suma(w, 'prowizja_suma') = 1215);
  perform tt.t('agent: sprzedaż klienta Olka, którą zamknęła Ula — u Uli jako sprzedaż, bez wniosku',
    pg_temp.m(pg_temp.g(w, true, null, null, false, true, 'zima')) = '0/1/600/90/0');
  perform tt.t('agent: nic z leadów Olka ani wolnych',
    pg_temp.g(w, false, 'facebook', 'social', false, true, null) is null
    and pg_temp.g(w, false, null, null, false, true, 'x') is null
    and pg_temp.g(w, true, null, null, false, true, 'jesien26') is null);
  perform tt.t('źródła = ud_leady_statystyki: agent z cudzym parametrem', pg_temp.zgodne(tt.id_ula(), null, null, tt.id_olek()));

  w := public.ud_leady_statystyki_zrodla(tt.id_adm(), null, null, tt.id_olek());
  perform tt.t('administrator dla wybranego agenta (Olek): 5 wniosków, 2 sprzedaże, 1900 zł, prowizja 180',
    w ->> 'agent' = tt.id_olek()::text and pg_temp.suma(w, 'wnioski') = 5 and pg_temp.suma(w, 'sprzedaze') = 2
    and pg_temp.suma(w, 'skladka_roczna_suma') = 1900 and pg_temp.suma(w, 'prowizja_suma') = 180
    and pg_temp.suma(w, 'bez_stawki') = 1);
  perform tt.t('agent Olek sam = administrator dla Olka',
    (public.ud_leady_statystyki_zrodla(tt.id_olek()) - 'rola') = (w - 'rola'));
  perform tt.t('źródła = ud_leady_statystyki: administrator dla Olka', pg_temp.zgodne(tt.id_adm(), null, null, tt.id_olek()));
  perform tt.t('źródła = ud_leady_statystyki: Olek sam', pg_temp.zgodne(tt.id_olek(), null, null, null));
  perform tt.t('nieaktywne konto i obcy uuid → null (jak ud_leady_statystyki)',
    public.ud_leady_statystyki_zrodla(tt.id_ines()) is null and public.ud_leady_statystyki_zrodla(gen_random_uuid()) is null
    and public.ud_leady_statystyki_zrodla(null) is null);

  -- Uprawnienia.
  perform tt.t('uprawnienia: ud_leady_statystyki_zrodla tylko dla service_role',
    (select not has_function_privilege('anon', p.oid, 'execute') and not has_function_privilege('authenticated', p.oid, 'execute')
            and has_function_privilege('service_role', p.oid, 'execute')
       from pg_proc p where p.proname = 'ud_leady_statystyki_zrodla' and p.pronamespace = 'public'::regnamespace));
  perform tt.t('funkcja: security definer, pusty search_path',
    (select p.prosecdef and p.proconfig = array['search_path=""']
       from pg_proc p where p.proname = 'ud_leady_statystyki_zrodla' and p.pronamespace = 'public'::regnamespace));
  wyjatek := false;
  begin
    execute 'set local role anon';
    perform public.ud_leady_statystyki_zrodla(tt.id_adm());
  exception when insufficient_privilege then wyjatek := true;
  end;
  execute 'reset role';
  perform tt.t('uprawnienia: anon dostaje odmowę przy wywołaniu', wyjatek);
end $$;

-- Limit 500 grup: zalew różnych kampanii z cudzych linków nie rozdyma odpowiedzi.
insert into public.ud_clients (created_at, full_name, source, form_data)
select '2026-03-23 12:00+01', 'Zalew ' || n, 'form',
       jsonb_build_object('zrodlo', jsonb_build_object('platne', true, 'zgoda_marketing', false, 'utm_campaign', 'k' || lpad(n::text, 3, '0')))
  from generate_series(1, 510) n;
do $$
declare
  w jsonb := public.ud_leady_statystyki_zrodla(tt.id_adm());
begin
  perform tt.t('limit: 500 grup w odpowiedzi, grup_wszystkich = 522',
    jsonb_array_length(w -> 'grupy') = 500 and (w ->> 'grup_wszystkich')::int = 522);
  perform tt.t('limit: ucięte są najmniejsze grupy — największa (5 + 3) zostaje na początku',
    (w -> 'grupy' -> 0 ->> 'wnioski')::int = 5 and (w -> 'grupy' -> 0 ->> 'sprzedaze')::int = 3);
end $$;

-- Wartości ponad 100 znaków: portal ich nie przepuszcza, ale form-submit kopiuje
-- ciało żądania do form_data bez limitu. Spreparowany wniosek z 200 000 znaków
-- w utm_campaign / utm_source / utm_medium nie może jechać w całości w danych strony.
-- Bez zalewu z poprzedniego bloku: limit 500 grup uciąłby te, o które pytamy.
delete from public.ud_clients where full_name like 'Zalew %';
insert into public.ud_clients (created_at, full_name, source, form_data)
values ('2026-03-24 12:00+01', 'Długie kampania', 'form', jsonb_build_object('zrodlo', jsonb_build_object(
          'platne', true, 'utm_campaign', '  ' || repeat('K', 200000)))),
       ('2026-03-24 12:00+01', 'Długie źródło', 'form', jsonb_build_object('zrodlo', jsonb_build_object(
          'platne', false, 'utm_source', repeat('S', 200000), 'utm_medium', repeat('M', 200000)))),
       ('2026-03-24 12:00+01', 'Długie gad', 'form', jsonb_build_object('zrodlo', jsonb_build_object(
          'platne', true, 'gad_campaignid', repeat('9', 200000))));
do $$
declare
  w jsonb := public.ud_leady_statystyki_zrodla(tt.id_adm());
begin
  perform tt.t('długie wartości: kampania (utm_campaign po btrim) ucięta do 100 znaków',
    pg_temp.g(w, true, null, null, false, true, repeat('K', 100)) is not null);
  perform tt.t('długie wartości: utm_source i utm_medium małymi literami, ucięte do 100 znaków',
    pg_temp.g(w, false, repeat('s', 100), repeat('m', 100), false, true, null) is not null);
  perform tt.t('długie wartości: kampania z gad_campaignid też ucięta do 100',
    pg_temp.g(w, true, null, null, false, true, repeat('9', 100)) is not null);
  perform tt.t('długie wartości: żadne pole grupy nie ma więcej niż 100 znaków',
    not exists (select 1 from jsonb_array_elements(w -> 'grupy') x
                 where char_length(x ->> 'utm_source') > 100 or char_length(x ->> 'utm_medium') > 100
                    or char_length(x ->> 'kampania') > 100));
end $$;

-- ─── Etap 1b: odsyłacz i strony wejścia ────────────────────────────────────
-- Osobny blok i osobny miesiąc (maj 2026), żeby liczby z bloków wyżej zostały
-- nietknięte. Stawki jak wyżej: Ula 15%, Olek bez stawki.
delete from public.ud_clients where full_name like 'Długie %';

select pg_temp.k(101, 'AI z utm', 'form', '2026-05-04 12:00+02',
  '{"zrodlo": {"utm_source": "chatgpt.com", "strona_wejscia": "/blog/a/", "platne": false, "zgoda_marketing": false}}', null,
  tt.id_ula(), '2026-05-20 12:00+02', 1000);                                         -- 150
select pg_temp.k(102, 'AI z utm dwa', 'form', '2026-05-05 12:00+02',
  '{"zrodlo": {"utm_source": "ChatGPT.com", "strona_wejscia": "/blog/a/", "platne": false, "zgoda_marketing": true}}', null, tt.id_ula());
select pg_temp.k(103, 'AI z odsyłacza', 'form', '2026-05-06 12:00+02',
  '{"zrodlo": {"odsylacz": "www.perplexity.ai", "strona_wejscia": "/blog/b/", "platne": false, "zgoda_marketing": false}}', null, tt.id_olek());
select pg_temp.k(104, 'Szukaj', 'form', '2026-05-07 12:00+02',
  '{"zrodlo": {"odsylacz": "www.google.com", "strona_wejscia": "/", "platne": false, "zgoda_marketing": false}}', null, tt.id_olek());
select pg_temp.k(105, 'Szukaj bez strony', 'form', '2026-05-08 12:00+02',
  '{"zrodlo": {"odsylacz": "www.google.com", "platne": false, "zgoda_marketing": false}}', null, tt.id_ula());
-- Wartości, których portal nigdy nie zapisze (wniosek spreparowany): mają się liczyć jak brak.
select pg_temp.k(106, 'Wielkie litery', 'form', '2026-05-09 12:00+02',
  '{"zrodlo": {"odsylacz": "WWW.Perplexity.AI", "strona_wejscia": "/Blog/X/", "platne": false}}', null, tt.id_ula());
select pg_temp.k(107, 'Spacje', 'form', '2026-05-09 12:00+02',
  '{"zrodlo": {"odsylacz": " www.perplexity.ai ", "strona_wejscia": " /blog/a/ ", "platne": false}}', null, tt.id_ula());
select pg_temp.k(108, 'Tabulator i nowa linia', 'form', '2026-05-09 12:00+02',
  '{"zrodlo": {"odsylacz": "www.perplexity.ai\t", "strona_wejscia": "/blog/a/\n", "platne": false}}', null, tt.id_ula());
select pg_temp.k(109, 'Za długie', 'form', '2026-05-09 12:00+02',
  jsonb_build_object('zrodlo', jsonb_build_object('platne', false, 'odsylacz', repeat('a', 101), 'strona_wejscia', '/' || repeat('a', 151))),
  null, tt.id_ula());
select pg_temp.k(110, 'Nie napisy', 'form', '2026-05-09 12:00+02',
  '{"zrodlo": {"odsylacz": 5, "strona_wejscia": ["/blog/a/"], "platne": false}}', null, tt.id_ula());
select pg_temp.k(111, 'Obcy host w ścieżce', 'form', '2026-05-09 12:00+02',
  '{"zrodlo": {"odsylacz": "https://evil.example/x?q=TAJNE", "strona_wejscia": "//evil/", "platne": false}}', null, tt.id_ula());
-- Ta sama strona i to samo źródło, inna kampania: w `grupy` osobna grupa, w `strony` TEN SAM wiersz.
select pg_temp.k(115, 'AI z kampanią', 'form', '2026-05-11 12:00+02',
  '{"zrodlo": {"utm_source": "chatgpt.com", "utm_campaign": "wiosna", "strona_wejscia": "/blog/a/", "platne": false}}', null, tt.id_ula());
-- Na granicy wzorców: 100 i 151 znaków przechodzą.
select pg_temp.k(112, 'Na granicy', 'form', '2026-05-10 12:00+02',
  jsonb_build_object('zrodlo', jsonb_build_object('platne', false, 'odsylacz', repeat('b', 100), 'strona_wejscia', '/' || repeat('c', 150))),
  null, tt.id_olek());
-- Wniosek z kwietnia sprzedany w maju: w maju strona ma 0 wniosków i 1 polisę.
select pg_temp.k(113, 'Kwiecień → maj', 'form', '2026-04-15 12:00+02',
  '{"zrodlo": {"odsylacz": "www.bing.com", "strona_wejscia": "/kalkulator/", "platne": false, "zgoda_marketing": false}}', null,
  tt.id_ula(), '2026-05-25 12:00+02', 800);                                          -- 120
-- Klient dodany w panelu, sprzedany w maju: nie wniosek, sprzedaż w wierszu bez źródła.
select pg_temp.k(114, 'Ręczny maj', 'manual', '2026-05-02 12:00+02', '{}', null,
  tt.id_ula(), '2026-05-26 12:00+02', 600);                                          -- 90

do $$
declare
  w jsonb; maj_od timestamptz := '2026-05-01 00:00 Europe/Warsaw'; maj_do timestamptz := '2026-06-01 00:00 Europe/Warsaw';
  pole text;
begin
  w := public.ud_leady_statystyki_zrodla(tt.id_adm(), maj_od, maj_do);

  perform tt.t('1b: wynik ma tablicę strony i licznik stron_wszystkich',
    jsonb_typeof(w -> 'strony') = 'array' and (w ->> 'stron_wszystkich')::int = jsonb_array_length(w -> 'strony'));
  perform tt.t('1b maj: 13 wniosków (bez kwietniowego i ręcznego), 3 sprzedaże, 2400 zł, prowizja 360',
    pg_temp.suma(w, 'wnioski') = 13 and pg_temp.suma(w, 'sprzedaze') = 3
    and pg_temp.suma(w, 'skladka_roczna_suma') = 2400 and pg_temp.suma(w, 'prowizja_suma') = 360);

  -- Grupy: odsyłacz jest kluczem, utm_source jak dotąd (małe litery).
  perform tt.t('1b grupa: utm_source asystenta („ChatGPT.com" i „chatgpt.com" razem), bez odsyłacza',
    pg_temp.m(pg_temp.g(w, false, 'chatgpt.com', null, false, true, null)) = '2/1/1000/150/0');
  perform tt.t('1b grupa: odsyłacz jako klucz — www.perplexity.ai',
    pg_temp.m(pg_temp.g(w, false, null, null, false, true, null, 'www.perplexity.ai')) = '1/0/0/0/0');
  perform tt.t('1b grupa: dwa wnioski z www.google.com (ze stroną wejścia i bez) to jedna grupa',
    pg_temp.m(pg_temp.g(w, false, null, null, false, true, null, 'www.google.com')) = '2/0/0/0/0');
  perform tt.t('1b grupa: odsyłacz 100 znaków przechodzi',
    pg_temp.m(pg_temp.g(w, false, null, null, false, true, null, repeat('b', 100))) = '1/0/0/0/0');
  perform tt.t('1b grupa: wartości spreparowane (wielkie litery, spacje, tabulator, 101 znaków, liczba, pełny adres) → bez odsyłacza',
    pg_temp.m(pg_temp.g(w, false, null, null, false, true, null)) = '6/0/0/0/0');
  perform tt.t('1b grupa: sprzedaż majowa wniosku z kwietnia — po odsyłaczu, bez wniosku',
    pg_temp.m(pg_temp.g(w, false, null, null, false, true, null, 'www.bing.com')) = '0/1/800/120/0');

  -- Strony: te same wiersze pocięte po stronie wejścia.
  perform tt.t('1b grupa: ta sama strona z inną kampanią to osobna GRUPA',
    pg_temp.m(pg_temp.g(w, false, 'chatgpt.com', null, false, true, 'wiosna')) = '1/0/0/0/0');
  perform tt.t('1b strona: /blog/a/ z ChatGPT — 3 wnioski (dwie kampanie razem), 1 polisa, prowizja 150',
    pg_temp.m(pg_temp.s(w, 'chatgpt.com', null, '/blog/a/')) = '3/1/1000/150/0'
    and (select count(*) from jsonb_array_elements(w -> 'strony') x where x ->> 'strona_wejscia' = '/blog/a/') = 1);
  perform tt.t('1b strona: /blog/b/ z odsyłacza Perplexity',
    pg_temp.m(pg_temp.s(w, null, 'www.perplexity.ai', '/blog/b/')) = '1/0/0/0/0');
  perform tt.t('1b strona: ten sam odsyłacz ze stroną wejścia „/" i bez strony to dwa wiersze',
    pg_temp.m(pg_temp.s(w, null, 'www.google.com', '/')) = '1/0/0/0/0'
    and pg_temp.m(pg_temp.s(w, null, 'www.google.com', null)) = '1/0/0/0/0');
  perform tt.t('1b strona: 151 znaków przechodzi',
    pg_temp.m(pg_temp.s(w, null, repeat('b', 100), '/' || repeat('c', 150))) = '1/0/0/0/0');
  perform tt.t('1b strona: wartości spreparowane (wielkie litery, spacje, nowa linia na końcu, 152 znaki, tablica, „//") → bez strony',
    pg_temp.m(pg_temp.s(w, null, null, null)) = '6/0/0/0/0');
  perform tt.t('1b strona: sprzedaż majowa wniosku z kwietnia trafia do JEGO strony wejścia (0 wniosków, 1 polisa)',
    pg_temp.m(pg_temp.s(w, null, 'www.bing.com', '/kalkulator/')) = '0/1/800/120/0');
  perform tt.t('1b strona: sprzedaż klienta dodanego w panelu — wiersz bez źródła i bez strony',
    pg_temp.m(pg_temp.s(w, null, null, null, false)) = '0/1/600/90/0');
  perform tt.t('1b: żadna wartość spreparowana nie wychodzi z funkcji',
    w::text not like '%WWW%' and w::text not like '%Blog%' and w::text not like '%evil%' and w::text not like '%TAJNE%'
    and not exists (select 1 from jsonb_array_elements((w -> 'strony') || (w -> 'grupy')) x
                     where x ->> 'odsylacz' !~ '^[a-z0-9.-]{1,100}$'
                        or x ->> 'strona_wejscia' !~ '^/[a-z0-9/_-]{0,150}$' or x ->> 'strona_wejscia' like '%//%'));
  perform tt.t('1b: w tablicy strony nie ma kampanii ani identyfikatorów kliknięcia',
    not exists (select 1 from jsonb_array_elements(w -> 'strony') x where x ? 'kampania')
    and w::text not like '%gclid%');

  -- Suma po stronach = suma po grupach = ud_leady_statystyki, miara po mierze.
  foreach pole in array array['wnioski', 'sprzedaze', 'z_danymi', 'skladka_roczna_suma', 'prowizja_suma', 'bez_stawki'] loop
    perform tt.t('1b: Σ ' || pole || ' po stronach = Σ po grupach (maj)', pg_temp.suma_s(w, pole) = pg_temp.suma(w, pole));
  end loop;
  perform tt.t('1b: źródła = ud_leady_statystyki — maj', pg_temp.zgodne(tt.id_adm(), maj_od, maj_do, null));
  w := public.ud_leady_statystyki_zrodla(tt.id_adm());
  perform tt.t('1b: Σ po stronach = Σ po grupach — cały czas',
    pg_temp.suma_s(w, 'wnioski') = pg_temp.suma(w, 'wnioski') and pg_temp.suma_s(w, 'sprzedaze') = pg_temp.suma(w, 'sprzedaze')
    and pg_temp.suma_s(w, 'prowizja_suma') = pg_temp.suma(w, 'prowizja_suma') and pg_temp.suma_s(w, 'bez_stawki') = pg_temp.suma(w, 'bez_stawki'));
  perform tt.t('1b: źródła = ud_leady_statystyki — cały czas', pg_temp.zgodne(tt.id_adm(), null, null, null));

  -- Pusty okres: `strony` to nadal tablica (JSON null udawałby bazę sprzed migracji).
  w := public.ud_leady_statystyki_zrodla(tt.id_adm(), now() + interval '1 day', null);
  perform tt.t('1b: pusty okres — strony to pusta tablica, nie null',
    w -> 'strony' = '[]'::jsonb and (w ->> 'stron_wszystkich')::int = 0);

  -- Widoczność: agent widzi strony wyłącznie swoich klientów.
  w := public.ud_leady_statystyki_zrodla(tt.id_ula(), maj_od, maj_do, tt.id_olek());
  perform tt.t('1b agent (Ula): strona jej klientów jest, stron klientów Olka nie ma',
    pg_temp.m(pg_temp.s(w, 'chatgpt.com', null, '/blog/a/')) = '3/1/1000/150/0'
    and pg_temp.s(w, null, 'www.perplexity.ai', '/blog/b/') is null and pg_temp.s(w, null, 'www.google.com', '/') is null
    and pg_temp.s(w, null, repeat('b', 100), '/' || repeat('c', 150)) is null);
  perform tt.t('1b agent: Σ po stronach = Σ po grupach = ud_leady_statystyki',
    pg_temp.suma_s(w, 'wnioski') = pg_temp.suma(w, 'wnioski') and pg_temp.suma_s(w, 'sprzedaze') = pg_temp.suma(w, 'sprzedaze')
    and pg_temp.zgodne(tt.id_ula(), maj_od, maj_do, tt.id_olek()));
  perform tt.t('1b: nieaktywne konto nadal dostaje null', public.ud_leady_statystyki_zrodla(tt.id_ines(), maj_od, maj_do) is null);
end $$;

-- Zalew różnych stron wejścia przy jednym źródle: `grupy` zostają całe (jedna
-- grupa), `strony` są ucięte do 500, a licznik mówi, ile było.
insert into public.ud_clients (created_at, full_name, source, form_data)
select '2026-05-12 12:00+02', 'Zalew stron ' || n, 'form',
       jsonb_build_object('zrodlo', jsonb_build_object('platne', false, 'odsylacz', 'zalew.example', 'strona_wejscia', '/z/' || n || '/'))
  from generate_series(1, 510) n;
do $$
declare
  w jsonb := public.ud_leady_statystyki_zrodla(tt.id_adm(), '2026-05-01 00:00 Europe/Warsaw', '2026-06-01 00:00 Europe/Warsaw');
begin
  perform tt.t('1b limit: 500 stron w odpowiedzi, stron_wszystkich mówi, ile było',
    jsonb_array_length(w -> 'strony') = 500 and (w ->> 'stron_wszystkich')::int > 510);
  perform tt.t('1b limit: grupy nie są cięte przez strony — jedna grupa z 510 wnioskami',
    pg_temp.m(pg_temp.g(w, false, null, null, false, true, null, 'zalew.example')) = '510/0/0/0/0'
    and (w ->> 'grup_wszystkich')::int = jsonb_array_length(w -> 'grupy'));
  perform tt.t('1b limit: ucięte są najmniejsze wiersze — największy (6 wniosków bez strony) pierwszy, /blog/a/ zostaje',
    (w -> 'strony' -> 0 ->> 'wnioski')::int = 6 and (w -> 'strony' -> 0 -> 'strona_wejscia') = 'null'::jsonb
    and pg_temp.m(pg_temp.s(w, 'chatgpt.com', null, '/blog/a/')) = '3/1/1000/150/0');
  perform tt.t('1b limit: kolejność cięcia jest wyznaczona do końca (strona_wejscia w porządku bajtów)',
    (select bool_and(a <= b) from (
       select x ->> 'strona_wejscia' as a, lead(x ->> 'strona_wejscia') over (order by nr) as b
         from jsonb_array_elements(w -> 'strony') with ordinality t(x, nr)
        where x ->> 'odsylacz' = 'zalew.example') q where b is not null));
end $$;

rollback;
