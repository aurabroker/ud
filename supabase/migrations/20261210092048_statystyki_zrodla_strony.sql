-- Statystyki według źródła leada, etap 1b: odsyłacz i strony wejścia
-- (panel v.0.81, Statystyki → „Według źródła" i „Strony wejścia"; 09.12.2026).
--
-- Pytanie właściciela: które podstrony polecają asystenci AI. Kreator zapisuje
-- od etapu 1b w ud_clients.form_data.zrodlo dwa nowe pola: `odsylacz` (sama
-- nazwa hosta strony, z której klient przyszedł) i `strona_wejscia` (ścieżka
-- pierwszej strony wizyty). Ta migracja zastępuje ud_leady_statystyki_zrodla
-- (20261120110000) wersją, która oddaje je panelowi:
--
--   grupy[].odsylacz   — nowy klucz grupy. Bez niego reguła w panelu nie
--                        rozpozna „Asystent AI / Wyszukiwarka / Inne: host" dla
--                        wniosków bez utm_source i ten sam klient miałby inny
--                        rodzaj na liście niż w Statystykach.
--   strony[]           — NOWA tablica: te same wnioski i sprzedaże pocięte po
--                        (platne, utm_source, utm_medium, link_agenta, ma_zrodlo,
--                        odsylacz, strona_wejscia) — bez kampanii — z tymi
--                        samymi sześcioma miarami; najwyżej 500 wierszy.
--                        Wiersze bez strony wejścia zostają w tablicy.
--   stron_wszystkich   — ile wierszy było przed limitem.
--
-- TA SAMA SYGNATURA I TEN SAM TYP WYNIKU (jsonb): `create or replace`, bez
-- usuwania czegokolwiek i bez drugiego przeciążenia. Panel v.0.80 działa z nową
-- funkcją (nieznane klucze pomija), panel v.0.81 działa ze starą (brak tablicy
-- `strony` = zdanie w sekcji zamiast podziału na strony).
--
-- FUNKCJA NADAL ODDAJE SUROWE WARTOŚCI, NIE RODZAJ ŹRÓDŁA — reguła stoi
-- w apps/panel/src/lib/zrodlo.js. `odsylacz` i `strona_wejscia` są jednak
-- WALIDOWANE, nie przycinane: napis pasujący do wzorca co do znaku albo NULL
--   odsylacz:        ^[a-z0-9.-]{1,100}$
--   strona_wejscia:  ^/[a-z0-9/_-]{0,150}$ i bez „//"
-- — bez lower/btrim/left, dokładnie tak samo jak w zrodlo.js (panel czyta
-- form_data także wprost, na liście klientów). Portal zapisuje wartości już
-- znormalizowane; wszystko inne to wniosek spreparowany (form-submit kopiuje
-- ciało żądania bez limitu) i liczy się jak brak wartości. Zgodność wzorców
-- z pakietem @ud/wniosek pilnuje apps/portal/test/zrodlo.spec.js.
--
-- Reszta bez zmian względem 20261120110000: miary, okres, widoczność (agent —
-- wyłącznie swoje), limit 500 grup, identyfikatorów kliknięcia funkcja nie czyta.
-- Suma sprzedaży, składek i prowizji po `grupy` i po `strony` = podsumowanie
-- ud_leady_statystyki dla tych samych parametrów, dopóki nic nie ucięto
-- (test SQL to porównuje).
--
-- KOLEJNOŚĆ WDROŻENIA: baza przed panelem v.0.81. Odwrotnie nic się nie
-- wywraca, ale do czasu migracji źródła rozpoznawane po odsyłaczu są
-- w Statystykach liczone jako „Inne" (lista klientów nazywa je już po nowemu).
--
-- Po wdrożeniu (po SQL Editorze końce linii bywają CRLF — stąd replace):
--   select md5(replace(prosrc, chr(13), '')) from pg_proc where proname = 'ud_leady_statystyki_zrodla';
--   select jsonb_typeof(public.ud_leady_statystyki_zrodla((select id from public.ud_user_profiles
--            where role = 'admin' and active limit 1)) -> 'strony');   -- 'array'

create or replace function public.ud_leady_statystyki_zrodla(
  p_user  uuid,
  p_od    timestamptz default null,
  p_do    timestamptz default null,
  p_agent uuid default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  v_rola  text := public.ud_leady_rola(p_user);
  v_agent uuid;
  v_wynik jsonb;
begin
  if v_rola is null then
    return null;
  end if;
  v_agent := case when v_rola = 'admin' then p_agent else p_user end;

  with k as (
    -- form_data bywa czymkolwiek (stare wiersze, ręczne wstawki) — tylko obiekt.
    select c.id, c.created_at, coalesce(c.source, '') as source, c.affiliate_code_used,
           case when jsonb_typeof(c.form_data) = 'object' and jsonb_typeof(c.form_data -> 'zrodlo') = 'object'
                then c.form_data -> 'zrodlo' end as z
      from public.ud_clients c
  ), g as (
    select k.id, k.created_at, k.source,
           k.z is not null                                              as ma_zrodlo,
           coalesce(k.z -> 'platne' = 'true'::jsonb, false)             as platne,
           case when jsonb_typeof(k.z -> 'utm_source') = 'string'
                then left(nullif(lower(btrim(k.z ->> 'utm_source')), ''), 100) end as utm_source,
           case when jsonb_typeof(k.z -> 'utm_medium') = 'string'
                then left(nullif(lower(btrim(k.z ->> 'utm_medium')), ''), 100) end as utm_medium,
           left(coalesce(
             case when jsonb_typeof(k.z -> 'utm_campaign') = 'string' then nullif(btrim(k.z ->> 'utm_campaign'), '') end,
             case when jsonb_typeof(k.z -> 'gad_campaignid') = 'string' then nullif(btrim(k.z ->> 'gad_campaignid'), '') end
           ), 100)                                                      as kampania,
           nullif(btrim(k.affiliate_code_used), '') is not null         as link_agenta,
           -- Odsyłacz i strona wejścia (etap 1b): napis pasujący do wzorca CO DO ZNAKU,
           -- bez lower/btrim/left — tak samo waliduje je apps/panel/src/lib/zrodlo.js.
           -- Normalizacja po jednej stronie dałaby temu samemu klientowi inny rodzaj
           -- na liście (form_data wprost) i w Statystykach.
           case when jsonb_typeof(k.z -> 'odsylacz') = 'string' and (k.z ->> 'odsylacz') ~ '^[a-z0-9.-]{1,100}$'
                then k.z ->> 'odsylacz' end                             as odsylacz,
           case when jsonb_typeof(k.z -> 'strona_wejscia') = 'string'
                 and (k.z ->> 'strona_wejscia') ~ '^/[a-z0-9/_-]{0,150}$'
                 and position('//' in (k.z ->> 'strona_wejscia')) = 0
                then k.z ->> 'strona_wejscia' end                       as strona_wejscia
      from k
  ), wnioski as (
    select g.platne, g.utm_source, g.utm_medium, g.link_agenta, g.ma_zrodlo, g.kampania, g.odsylacz, g.strona_wejscia
      from g
     where g.source not in ('manual', 'polisa')
       and (p_od is null or g.created_at >= p_od)
       and (p_do is null or g.created_at < p_do)
       and (v_agent is null
            or exists (select 1 from public.ud_leady l where l.klient_id = g.id and l.opiekun_id = v_agent))
  ), sprzedaze as (
    -- Ten sam zbiór i ta sama prowizja co w ud_leady_statystyki.
    select l.klient_id,
           l.skladka_roczna as rok,
           round(l.skladka_roczna * coalesce(l.prowizja_procent, ps.prowizja_procent) / 100, 2) as prow
      from public.ud_leady l
      join public.ud_leady_etap e on e.id = l.etap_id and e.rodzaj = 'wygrany'
      left join public.ud_user_profiles ps on ps.id = coalesce(l.sprzedawca_id, l.opiekun_id)
     where l.klient_id is not null
       and (v_agent is null or coalesce(l.sprzedawca_id, l.opiekun_id) = v_agent)
       and (p_od is null or coalesce(l.sprzedano_at, l.etap_od) >= p_od)
       and (p_do is null or coalesce(l.sprzedano_at, l.etap_od) < p_do)
  ), r as (
    select w.platne, w.utm_source, w.utm_medium, w.link_agenta, w.ma_zrodlo, w.kampania, w.odsylacz, w.strona_wejscia,
           1 as wniosek, 0 as sprzedaz, null::numeric as rok, null::numeric as prow
      from wnioski w
    union all
    select coalesce(g.platne, false), g.utm_source, g.utm_medium, coalesce(g.link_agenta, false),
           coalesce(g.ma_zrodlo, false), g.kampania, g.odsylacz, g.strona_wejscia,
           0, 1, s.rok, s.prow
      from sprzedaze s
      left join g on g.id = s.klient_id
  ), grupy as (
    select r.platne, r.utm_source, r.utm_medium, r.link_agenta, r.ma_zrodlo, r.kampania, r.odsylacz,
           sum(r.wniosek)::int                                                    as wnioski,
           sum(r.sprzedaz)::int                                                   as sprzedaze,
           count(r.rok)::int                                                      as z_danymi,
           coalesce(sum(r.rok), 0)                                                as skladka_roczna_suma,
           coalesce(sum(r.prow), 0)                                               as prowizja_suma,
           -- Sprzedaż z kwotami, ale bez stawki sprzedawcy: prowizji nie da się policzyć.
           count(*) filter (where r.sprzedaz = 1 and r.rok is not null and r.prow is null)::int as bez_stawki
      from r
     group by r.platne, r.utm_source, r.utm_medium, r.link_agenta, r.ma_zrodlo, r.kampania, r.odsylacz
  ), pierwsze as (
    select g2.*
      from grupy g2
     order by g2.wnioski + g2.sprzedaze desc, g2.platne desc, g2.link_agenta desc, g2.ma_zrodlo desc,
              g2.utm_source collate "C" nulls last, g2.utm_medium collate "C" nulls last, g2.kampania collate "C" nulls last,
              g2.odsylacz collate "C" nulls last
     limit 500
  ), strony as (
    -- Ten sam zbiór wierszy co `grupy`, pocięty inaczej: klucze potrzebne regule
    -- rodzaju + strona wejścia, BEZ kampanii (mnożyłaby wiersze bez potrzeby).
    -- Wiersze bez strony wejścia zostają — panel liczy z tej tablicy wszystko
    -- („top 10", „pozostałe", „bez strony") i niczego nie odejmuje od `grupy`.
    select r.platne, r.utm_source, r.utm_medium, r.link_agenta, r.ma_zrodlo, r.odsylacz, r.strona_wejscia,
           sum(r.wniosek)::int                                                    as wnioski,
           sum(r.sprzedaz)::int                                                   as sprzedaze,
           count(r.rok)::int                                                      as z_danymi,
           coalesce(sum(r.rok), 0)                                                as skladka_roczna_suma,
           coalesce(sum(r.prow), 0)                                               as prowizja_suma,
           count(*) filter (where r.sprzedaz = 1 and r.rok is not null and r.prow is null)::int as bez_stawki
      from r
     group by r.platne, r.utm_source, r.utm_medium, r.link_agenta, r.ma_zrodlo, r.odsylacz, r.strona_wejscia
  ), pierwsze_strony as (
    select s2.*
      from strony s2
     order by s2.wnioski + s2.sprzedaze desc, s2.platne desc, s2.link_agenta desc, s2.ma_zrodlo desc,
              s2.utm_source collate "C" nulls last, s2.utm_medium collate "C" nulls last,
              s2.odsylacz collate "C" nulls last, s2.strona_wejscia collate "C" nulls last
     limit 500
  )
  select jsonb_build_object(
    'rola',  v_rola,
    'agent', v_agent,
    'grupy', coalesce((
      select jsonb_agg(jsonb_build_object(
               'platne', p.platne, 'utm_source', p.utm_source, 'utm_medium', p.utm_medium,
               'link_agenta', p.link_agenta, 'ma_zrodlo', p.ma_zrodlo, 'kampania', p.kampania,
               'odsylacz', p.odsylacz,
               'wnioski', p.wnioski, 'sprzedaze', p.sprzedaze, 'z_danymi', p.z_danymi,
               'skladka_roczna_suma', p.skladka_roczna_suma, 'prowizja_suma', p.prowizja_suma,
               'bez_stawki', p.bez_stawki)
             order by p.wnioski + p.sprzedaze desc, p.platne desc, p.link_agenta desc, p.ma_zrodlo desc,
                      p.utm_source collate "C" nulls last, p.utm_medium collate "C" nulls last, p.kampania collate "C" nulls last,
                      p.odsylacz collate "C" nulls last)
        from pierwsze p), '[]'::jsonb),
    'grup_wszystkich', (select count(*) from grupy),
    -- Zawsze tablica (także pusta): po niej panel poznaje, że baza zna etap 1b.
    'strony', coalesce((
      select jsonb_agg(jsonb_build_object(
               'platne', p.platne, 'utm_source', p.utm_source, 'utm_medium', p.utm_medium,
               'link_agenta', p.link_agenta, 'ma_zrodlo', p.ma_zrodlo,
               'odsylacz', p.odsylacz, 'strona_wejscia', p.strona_wejscia,
               'wnioski', p.wnioski, 'sprzedaze', p.sprzedaze, 'z_danymi', p.z_danymi,
               'skladka_roczna_suma', p.skladka_roczna_suma, 'prowizja_suma', p.prowizja_suma,
               'bez_stawki', p.bez_stawki)
             order by p.wnioski + p.sprzedaze desc, p.platne desc, p.link_agenta desc, p.ma_zrodlo desc,
                      p.utm_source collate "C" nulls last, p.utm_medium collate "C" nulls last,
                      p.odsylacz collate "C" nulls last, p.strona_wejscia collate "C" nulls last)
        from pierwsze_strony p), '[]'::jsonb),
    'stron_wszystkich', (select count(*) from strony)
  ) into v_wynik;

  return v_wynik;
end
$fn$;

-- Tylko klucz serwisowy (panel przez createAdminClient), jak reszta funkcji tablicy.
revoke all on function public.ud_leady_statystyki_zrodla(uuid, timestamptz, timestamptz, uuid) from public, anon, authenticated;
grant execute on function public.ud_leady_statystyki_zrodla(uuid, timestamptz, timestamptz, uuid) to service_role;

notify pgrst, 'reload schema';
