-- Kliknięcia /kup-online: strona wejścia, domena odsyłacza i utm_source
-- (źródło leada, etap 1b — 09.12.2026).
--
-- Pytanie właściciela: które podstrony polecają asystenci AI. Przy wniosku
-- odpowiada na nie `ud_clients.form_data.zrodlo` (pola `strona_wejscia`
-- i `odsylacz`). Klient może jednak kupić online u Leadenhall i wniosku nie
-- złożyć — wtedy jedynym śladem jest kliknięcie. Portal niesie dwa nowe
-- parametry w adresie między podstronami (apps/portal/public/zrodlo.js dokleja
-- je też do odnośnika /kup-online), a funkcja Pages
-- `apps/portal/functions/kup-online/[[reszta]].js` zapisuje z zapytania:
--
--   wejscie     — ścieżka pierwszej strony wizyty w naszym serwisie
--                 („/blog/<wpis>/"). NULL = nieznana: kliknięcie sprzed tej
--                 zmiany, wizyta bez parametrów i bez zewnętrznego odsyłacza,
--                 link spoza portalu (?z=facebook) albo wejście prosto na
--                 /wniosek/ (tam skrypt strony wejścia nie wytwarza — ścieżka
--                 bez Pixela, patrz CLAUDE.md),
--   odsylacz    — SAMA NAZWA HOSTA strony, z której klient przyszedł
--                 („www.perplexity.ai", „www.google.com"; dla aplikacji na
--                 Androidzie nazwa pakietu, np.
--                 „com.google.android.googlequicksearchbox"). Nigdy pełny adres:
--                 ścieżka i zapytanie odsyłacza mogą nieść cudze dane, a do
--                 funkcji i tak dociera tylko host policzony w przeglądarce.
--                 Nagłówka Referer funkcja nie czyta,
--   utm_source  — oznaczenie źródła z adresu (jak `utm_campaign`, które tabela
--                 ma od 20.11.2026). Bez niego kliknięć klientów z ChatGPT nie
--                 dałoby się nazwać: ChatGPT oznacza się przez
--                 `utm_source=chatgpt.com` i odsyłacza zwykle nie podaje.
--
-- Rodzaju źródła („Asystent AI", „Wyszukiwarka"…) baza NIE liczy — reguła stoi
-- w jednym miejscu, apps/panel/src/lib/zrodlo.js, i panel stosuje ją do
-- surowych wartości z tej tabeli tak samo jak do wniosków.
--
-- Dalej bez IP, User-Agenta, ciasteczek i identyfikatora kliknięcia. Czy odczyt
-- odsyłacza w przeglądarce wymaga zgody (art. 399 PKE) i jak długo trzymać te
-- kolumny — pytania do prawnika (PLAN-STRONA-WEJSCIA.md, Zadanie 11); tabela
-- nie ma dziś retencji.
--
-- CHECK-i powtarzają reguły funkcji i packages/wniosek/src/zrodlo.js. Zgodność
-- pilnuje apps/portal/test/zrodlo.spec.js, który czyta ten plik jako tekst
-- (szuka go po końcówce nazwy — numer wersji zmieni się po zastosowaniu).
--   wejscie:  ^/[a-z0-9/_-]{0,150}$ i bez „//" („//host" użyte jako adres
--             względny wskazuje obcy serwer, a panel robi z tej wartości odnośnik)
--   odsylacz: ^[a-z0-9.-]{1,100}$
--   utm_source: 1–100 znaków, bez odstępów na brzegach i znaków sterujących —
--             ten sam kształt co `ud_klikniecia_utm_campaign_ksztalt`.
--
-- NICZEGO NIE USUWA: ograniczenia są kolumnowe, w `add column if not exists`,
-- a tabela do panelu to NOWA funkcja (`ud_klikniecia_tabela` i widok tygodniowy
-- zostają nietknięte). MCP wstrzymuje każde polecenie usuwające do potwierdzenia,
-- które nie dociera — przy etapie 1 migracja czekała przez to pięć dni. Uwaga: gdyby
-- kolumna już istniała, `if not exists` pomija ją RAZEM z ograniczeniem —
-- po wdrożeniu sprawdź trzy CHECK-i zapytaniem z końca tego nagłówka.
--
-- KOLEJNOŚĆ WDROŻENIA: ta migracja PRZED pushem portalu. Nowa funkcja Pages
-- wstawia `wejscie`, `odsylacz` i `utm_source`, gdy są w adresie; baza bez nich
-- odpowiada 400 PGRST204. Funkcja to przeżyje — zapisuje wtedy wiersz bez tych
-- trzech kolumn (z `platne` i kampanią, które baza zna od 26.11.2026), a gdyby
-- i to nie przeszło, sam cel i źródło — ale strona wejścia i odsyłacz z tego
-- okresu przepadają bez śladu. Stara funkcja po migracji działa bez zmian.
--
-- Po wdrożeniu:
--   select conname, pg_get_constraintdef(oid) from pg_constraint
--    where conrelid = 'public.ud_klikniecia'::regclass and conname like 'ud_klikniecia_%_ksztalt' order by 1;
--   select has_function_privilege('anon', 'public.ud_klikniecia_wejscia(date, int)', 'execute'),
--          has_function_privilege('service_role', 'public.ud_klikniecia_wejscia(date, int)', 'execute');
--
-- Skąd przychodzą klikający, ostatnie 12 tygodni:
--   select * from public.ud_klikniecia_wejscia((current_date - 84)::date);

-- alter table bierze wyłączną blokadę tabeli, do której funkcja Pages pisze
-- z limitem 5 s. Lepiej, żeby migracja odpadła, niż żeby kliknięcia czekały.
set local lock_timeout = '5s';

alter table public.ud_klikniecia
  add column if not exists wejscie text
    constraint ud_klikniecia_wejscie_ksztalt check (
      wejscie is null or (wejscie ~ '^/[a-z0-9/_-]{0,150}$' and position('//' in wejscie) = 0)
    ),
  add column if not exists odsylacz text
    constraint ud_klikniecia_odsylacz_ksztalt check (
      odsylacz is null or odsylacz ~ '^[a-z0-9.-]{1,100}$'
    ),
  add column if not exists utm_source text
    constraint ud_klikniecia_utm_source_ksztalt check (
      utm_source is null or (
        char_length(utm_source) between 1 and 100
        and utm_source = btrim(utm_source)
        and utm_source !~ '[\x01-\x1f\x7f]'
      )
    );

-- Skąd przyszli klikający — do drugiej tabeli na stronie Niedokończone.
--
-- Zwija baza, nie przeglądarka (jak `ud_klikniecia_tabela`): `wejscie`,
-- `odsylacz` i `utm_source` wpisuje każdy, kto zna adres, więc zalew różnych
-- wartości wypchnąłby prawdziwe wiersze za limit 1000 PostgREST. Wynik ma
-- najwyżej p_ile + 2 wiersze:
--   • do p_ile grup (p_ile w granicach 1–100) o największej liczbie kliknięć;
--     przy remisie porządek bajtów kluczy, żeby tabela nie skakała,
--   • '__pozostale' w polu `wejscie` — suma grup spoza rankingu,
--   • '__brak' w polu `wejscie` — kliknięcia bez żadnej z trzech wartości i nie
--     z reklamy (kliknięcia sprzed pomiaru, wizyty bez parametrów, linki spoza
--     portalu). Kliknięcie z reklamy bez strony wejścia zostaje zwykłą grupą:
--     panel nazwie je „Google Ads", strona nieznana.
-- Znaczniki nie kolidują z prawdziwą wartością: `wejscie` musi zaczynać się od
-- ukośnika. Wiersze specjalne nie liczą się do p_ile ani do `grup_wszystkich`.
-- Klucz grupy: wejscie, odsylacz, utm_source małymi literami (jak w statystykach
-- wniosków) i `platne is true` — tyle potrzebuje reguła rodzaju w panelu.
-- Okno i strefa czasu jak w `ud_klikniecia_tydzien`, więc suma kliknięć równa
-- się sumie z `ud_klikniecia_tabela` dla tego samego p_od.
create or replace function public.ud_klikniecia_wejscia(p_od date, p_ile int default 20)
returns table (wejscie text, odsylacz text, utm_source text, platne boolean, klikniec int, grup_wszystkich int)
language sql
stable
security invoker
set search_path = ''
as $$
  with okno as (
    select k.wejscie, k.odsylacz, lower(k.utm_source) as utm_source, (k.platne is true) as platne
      from public.ud_klikniecia k
     where k.cel = 'leadenhall'
       and date_trunc('week', k.czas at time zone 'Europe/Warsaw')::date >= p_od
  ), grupy as (
    select o.wejscie, o.odsylacz, o.utm_source, o.platne, count(*)::int as klikniec,
           (o.wejscie is null and o.odsylacz is null and o.utm_source is null and not o.platne) as brak
      from okno o
     group by o.wejscie, o.odsylacz, o.utm_source, o.platne
  ), ranking as (
    select g.*,
           row_number() over (order by g.klikniec desc, g.wejscie collate "C" nulls last, g.odsylacz collate "C" nulls last,
                                       g.utm_source collate "C" nulls last, g.platne desc) as nr,
           count(*) over ()::int as wszystkich
      from grupy g
     where not g.brak
  ), limit_grup as (
    select least(greatest(coalesce(p_ile, 20), 1), 100) as ile
  )
  select r.wejscie, r.odsylacz, r.utm_source, r.platne, r.klikniec, r.wszystkich
    from ranking r, limit_grup l
   where r.nr <= l.ile
  union all
  select '__pozostale', null, null, false, sum(r.klikniec)::int, max(r.wszystkich)
    from ranking r, limit_grup l
   where r.nr > l.ile
  having count(*) > 0
  union all
  select '__brak', null, null, false, g.klikniec, coalesce((select max(r.wszystkich) from ranking r), 0)
    from grupy g
   where g.brak
$$;

revoke all on function public.ud_klikniecia_wejscia(date, int) from public, anon, authenticated;
grant execute on function public.ud_klikniecia_wejscia(date, int) to service_role;

notify pgrst, 'reload schema';
