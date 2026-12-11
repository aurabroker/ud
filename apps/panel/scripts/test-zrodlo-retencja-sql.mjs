/**
 * Retencja źródła wizyty (3 lata) — `ud_zrodlo_retencja()` i zadanie cron
 * z migracji …_zrodlo_retencja.sql, na jednorazowym Postgresie.
 *
 *   node scripts/test-zrodlo-retencja-sql.mjs   (pnpm test:zrodlo-retencja)
 *
 * Sprawdza zachowaniem, nie treścią pliku:
 *  - kliknięcia „Kup online" starsze niż 3 lata znikają, młodsze i równo
 *    3-letnie zostają;
 *  - z wniosku starszego niż 3 lata znika SAMO pole `zrodlo` (reszta form_data
 *    i kolumny klienta bez zmian), młodszy i bez daty — nietknięty;
 *  - form_data inne niż obiekt (napis "zrodlo", tablica, NULL) nie zatrzymuje
 *    przebiegu;
 *  - wyzwalacz jak produkcyjny `crm_ud_klient_do_crm` (UPDATE OF full_name,
 *    email, phone) się nie odpala;
 *  - wiersz zablokowany przez inną sesję: przebieg odpada po ~5 s, zamiast czekać;
 *  - wykonanie tylko service_role, SECURITY INVOKER, pusty search_path;
 *  - zadanie `zrodlo-retencja` jedno (migracja dwa razy), włączone, 02:40 UTC.
 *
 * ZRODLO_RETENCJA_MIGRACJA=plik.sql podmienia migrację (testy mutacyjne).
 * Bez binariów Postgresa kończy się błędem, nie zielonym wynikiem.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { uruchomKlaster, wczytaj, migracja } from './lib/pg-tymczasowy.mjs';

const KLIKNIECIA = [
  'supabase/migrations/20261111101126_klikniecia.sql',
  'supabase/migrations/20261111130054_klikniecia_tydzien.sql',
  'supabase/migrations/20261111130946_klikniecia_tabela.sql',
  'supabase/migrations/20261120100000_klikniecia_zrodlo_reklamy.sql',
  migracja('klikniecia_wejscie_odsylacz'),
];
const RETENCJA = process.env.ZRODLO_RETENCJA_MIGRACJA
  ? readFileSync(resolve(process.env.ZRODLO_RETENCJA_MIGRACJA), 'utf8')
  : wczytaj(migracja('zrodlo_retencja'));

let klaster;
try {
  klaster = await uruchomKlaster();
} catch (e) {
  console.error(e.message);
  process.exit(2);
}
const sql = (q) => {
  const r = klaster.psql(q);
  if (r.status !== 0) throw new Error(r.stderr);
  return r.stdout.trim();
};

let bledow = 0;
const test = async (nazwa, fn) => {
  try {
    await fn();
    console.log(`  ✓ ${nazwa}`);
  } catch (e) {
    bledow++;
    console.log(`  ✗ ${nazwa}\n    ${String(e.message).split('\n').join('\n    ')}`);
  }
};

try {
  for (const plik of KLIKNIECIA) sql(wczytaj(plik));
  // Wyzwalacz jak na produkcji (crm_ud_klient_do_crm): odpala się tylko przy
  // UPDATE-cie, którego SET dotyka imienia, e-maila albo telefonu.
  sql(`
    create table public.crm_log (klient uuid, czas timestamptz default clock_timestamp());
    create function public.crm_atrapa() returns trigger language plpgsql as
      $$ begin insert into public.crm_log (klient) values (new.id); return new; end $$;
    create trigger crm_ud_klient_do_crm after insert or update of full_name, email, phone
      on public.ud_clients for each row execute function public.crm_atrapa();`);
  // Domyślne uprawnienia jak w Supabase: każda nowa funkcja w public dostaje
  // EXECUTE dla anon i authenticated. Bez tego migracja z samym
  // `revoke … from public` przechodziła tu na zielono, a na produkcji funkcja
  // byłaby do wywołania przez /rest/v1/rpc (przegląd z 11.12.2026).
  sql('alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;');
  // Dwa razy: druga migracja nie może dołożyć drugiego zadania ani się wywalić.
  sql(RETENCJA);
  sql(RETENCJA);

  const ZRODLO = `jsonb_build_object('utm_source', 'google', 'platne', true, 'gclid', 'ABC',
                     'odsylacz', 'www.perplexity.ai', 'strona_wejscia', '/blog/x/')`;

  // Jeden scenariusz = jedna transakcja: now() w funkcji = now() przy wstawianiu,
  // więc granica „równo 3 lata" jest dokładna. Wszystko wycofane na końcu.
  const scenariusz = (wstaw, odczyt) => {
    const wynik = sql(`begin;
      delete from public.crm_log;
      ${wstaw}
      delete from public.crm_log;
      select 'WYNIK=' || public.ud_zrodlo_retencja()::text;
      ${odczyt}
      rollback;`);
    const linie = wynik.split('\n');
    const w = linie.find((l) => l.startsWith('WYNIK='));
    return { wynik: JSON.parse(w.slice(6)), reszta: linie.filter((l) => !l.startsWith('WYNIK=')) };
  };

  await test('kliknięcia: starsze niż 3 lata znikają, młodsze i równo 3-letnie zostają', () => {
    const { wynik, reszta } = scenariusz(`
      insert into public.ud_klikniecia (cel, zrodlo, czas) values
        ('leadenhall', 'stare',   now() - interval '3 years' - interval '1 second'),
        ('leadenhall', 'bardzo',  now() - interval '5 years'),
        ('leadenhall', 'rowno',   now() - interval '3 years'),
        ('leadenhall', 'mlode',   now() - interval '3 years' + interval '1 day'),
        ('leadenhall', 'dzis',    now());`,
      `select string_agg(zrodlo, ',' order by zrodlo) from public.ud_klikniecia;`);
    assert.equal(wynik.klikniecia, 2);
    assert.deepEqual(reszta, ['dzis,mlode,rowno']);
  });

  await test('wniosek starszy niż 3 lata traci SAMO pole zrodlo; reszta klienta bez zmian', () => {
    const { wynik, reszta } = scenariusz(`
      insert into public.ud_clients (id, full_name, email, phone, created_at, form_data) values
        ('00000000-0000-0000-0000-000000000001', 'Stary', 's@x.pl', '500100100',
          now() - interval '3 years' - interval '1 second',
          jsonb_build_object('pesel_ok', true, 'kwota', 8000, 'zrodlo', ${ZRODLO})),
        ('00000000-0000-0000-0000-000000000002', 'Rowno', 'r@x.pl', '500100101',
          now() - interval '3 years', jsonb_build_object('zrodlo', ${ZRODLO})),
        ('00000000-0000-0000-0000-000000000003', 'Mlody', 'm@x.pl', '500100102',
          now() - interval '1 year', jsonb_build_object('zrodlo', ${ZRODLO})),
        ('00000000-0000-0000-0000-000000000004', 'BezDaty', null, null,
          null, jsonb_build_object('zrodlo', ${ZRODLO})),
        ('00000000-0000-0000-0000-000000000005', 'StaryBezZrodla', null, null,
          now() - interval '4 years', jsonb_build_object('kwota', 1));`,
      `select full_name || '|' || coalesce(email, '-') || '|' || coalesce(phone, '-') || '|'
              || (form_data ? 'zrodlo')::text || '|' || (form_data - 'zrodlo')::text
         from public.ud_clients order by id;
       select 'CRM=' || count(*) from public.crm_log;`);
    assert.equal(wynik.wnioski, 1, 'liczba wniosków w wyniku');
    assert.deepEqual(reszta, [
      'Stary|s@x.pl|500100100|false|{"kwota": 8000, "pesel_ok": true}',
      'Rowno|r@x.pl|500100101|true|{}',
      'Mlody|m@x.pl|500100102|true|{}',
      'BezDaty|-|-|true|{}',
      'StaryBezZrodla|-|-|false|{"kwota": 1}',
      'CRM=0',
    ]);
  });

  await test('form_data, które nie jest obiektem, nie zatrzymuje przebiegu', () => {
    const { wynik, reszta } = scenariusz(`
      insert into public.ud_clients (full_name, created_at, form_data) values
        ('Napis',   now() - interval '4 years', '"zrodlo"'::jsonb),
        ('Tablica', now() - interval '4 years', '["zrodlo"]'::jsonb),
        ('Null',    now() - interval '4 years', null),
        ('Obiekt',  now() - interval '4 years', jsonb_build_object('zrodlo', ${ZRODLO}));`,
      `select full_name || '=' || coalesce(form_data::text, 'NULL') from public.ud_clients order by full_name;`);
    assert.equal(wynik.wnioski, 1);
    assert.deepEqual(reszta, ['Napis="zrodlo"', 'Null=NULL', 'Obiekt={}', 'Tablica=["zrodlo"]']);
  });

  await test('wyzwalacz CRM (UPDATE OF full_name, email, phone) się nie odpala', () => {
    const { reszta } = scenariusz(`
      insert into public.ud_clients (full_name, email, phone, created_at, form_data)
      select 'K' || g, 'k' || g || '@x.pl', '50010' || g, now() - interval '4 years',
             jsonb_build_object('zrodlo', ${ZRODLO})
        from generate_series(1000, 1009) g;`,
      `select 'CRM=' || count(*) from public.crm_log;
       select 'ZOSTALO=' || count(*) from public.ud_clients where form_data ? 'zrodlo';`);
    assert.deepEqual(reszta, ['CRM=0', 'ZOSTALO=0']);
  });

  await test('wiersz zablokowany przez inną sesję: przebieg odpada w ok. 5 s, nie czeka', async () => {
    sql(`insert into public.ud_clients (id, full_name, created_at, form_data) values
      ('00000000-0000-0000-0000-0000000000aa', 'Zablokowany', now() - interval '4 years',
       jsonb_build_object('zrodlo', jsonb_build_object('utm_source', 'x')));`);
    try {
      const blokada = klaster.sesja(`begin;
        select 1 from public.ud_clients where id = '00000000-0000-0000-0000-0000000000aa' for update;
        select pg_sleep(12); commit;`);
      const retencja = await klaster.sesja('select public.ud_zrodlo_retencja();', 700);
      await blokada;
      assert.notEqual(retencja.kod, 0, 'przebieg miał odpaść na blokadzie');
      assert.match(retencja.err, /lock timeout/i);
      assert.ok(retencja.ms < 9000, `czekał ${retencja.ms} ms`);
    } finally {
      sql(`delete from public.ud_clients where id = '00000000-0000-0000-0000-0000000000aa';`);
    }
  });

  await test('wykonanie tylko service_role; SECURITY INVOKER, pusty search_path, lock_timeout', () => {
    const w = sql(`select has_function_privilege('anon', 'public.ud_zrodlo_retencja()', 'execute')
                     || ',' || has_function_privilege('authenticated', 'public.ud_zrodlo_retencja()', 'execute')
                     || ',' || has_function_privilege('service_role', 'public.ud_zrodlo_retencja()', 'execute')
                     || ',' || p.prosecdef || ',' || array_to_string(p.proconfig, ';')
                    from pg_proc p where p.oid = 'public.ud_zrodlo_retencja()'::regprocedure`);
    assert.equal(w, 'false,false,true,false,search_path="";lock_timeout=5s');
  });

  await test('zadanie zrodlo-retencja: jedno, włączone, codziennie 02:40 UTC', () => {
    const w = sql(`select count(*) || '|' || min(schedule) || '|' || bool_and(active) || '|' || min(command)
                     from cron.job where jobname = 'zrodlo-retencja'`);
    assert.equal(w, '1|40 2 * * *|true|select public.ud_zrodlo_retencja()');
  });
} finally {
  klaster.stop();
}

if (bledow) {
  console.log(`\n${bledow} test(ów) nie przeszło.`);
  process.exit(1);
}
console.log('\nRetencja źródła wizyty: wszystko zielone.');
