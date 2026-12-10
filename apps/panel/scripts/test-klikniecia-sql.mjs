/**
 * Kontrakt panelu z bazą dla tabeli „Kup online u Leadenhall — kliknięcia"
 * (Niedokończone): prawdziwe migracje kliknięć na jednorazowym Postgresie,
 * wynik `ud_klikniecia_tabela` tak, jak oddałby go PostgREST, i ta sama
 * funkcja `klikniecia()` co na stronie.
 *
 *   node scripts/test-klikniecia-sql.mjs   (część pnpm test:klikniecia)
 *
 * Dwa stany bazy, oba możliwe na produkcji:
 *  1. przed migracją 20261120100000 (panel v.0.80 wdrożony wcześniej) — wiersze
 *     bez `z_reklamy`: strona nie może pokazać zer „z reklamy";
 *  2. po niej — `z_reklamy` i `zmierzonych` na tydzień i razem, także
 *     w zwiniętych miejscach; kliknięcia sprzed migracji (`platne` NULL) to
 *     „—", nie zero.
 *
 * Etap 1b (migracja …_klikniecia_wejscie_odsylacz.sql): trzeci stan — kolumny
 * `wejscie`, `odsylacz`, `utm_source` z CHECK-ami sprawdzonymi na prawdziwym
 * Postgresie (test portalu czyta je tylko jako tekst) i funkcja
 * `ud_klikniecia_wejscia` do drugiej tabeli na stronie. Panel woła ją przez
 * `kliknieciaWejscia` (src/lib/server/klikniecia.js) — tu na atrapie RPC, która
 * jak PostgREST dopasowuje argumenty po NAZWACH (literówka w `p_od` / `p_ile`
 * dałaby PGRST202, czyli „funkcji nie ma w bazie" — na stałe i po cichu).
 *
 * Wymaga binariów Postgresa (lib/pg-tymczasowy.mjs) — bez nich kończy się
 * błędem, nie zielonym wynikiem.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { uruchomKlaster, wczytaj, migracja } from './lib/pg-tymczasowy.mjs';
import { klikniecia, odTygodnia, dzisWPolsce, MIEJSC, POZOSTALE, STRONA_NIEZNANA, WEJSC } from '../src/lib/klikniecia.js';
import { kliknieciaWejscia } from '../src/lib/server/klikniecia.js';

const PRZED = [
  'supabase/migrations/20261111101126_klikniecia.sql',
  'supabase/migrations/20261111130054_klikniecia_tydzien.sql',
  'supabase/migrations/20261111130946_klikniecia_tabela.sql',
];
const MIGRACJA_REKLAMY = 'supabase/migrations/20261120100000_klikniecia_zrodlo_reklamy.sql';
// Po końcówce nazwy: numer wersji zmieni się, gdy baza nada własny.
// KLIKNIECIA_MIGRACJA podmienia plik (testy mutacyjne: pogorszona migracja = czerwono).
const MIGRACJA_WEJSCIA = process.env.KLIKNIECIA_MIGRACJA
  ? readFileSync(resolve(process.env.KLIKNIECIA_MIGRACJA), 'utf8')
  : wczytaj(migracja('klikniecia_wejscie_odsylacz'));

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
// Jak PostgREST: zbiór wierszy funkcji jako tablica obiektów JSON.
const tabela = (od = odTygodnia(dzisWPolsce())) => JSON.parse(sql(`select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb)
  from public.ud_klikniecia_tabela('${od}'::date, ${MIEJSC}) t`));
const wejscia = (ile = 20, od = odTygodnia(dzisWPolsce())) => JSON.parse(sql(`select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb)
  from public.ud_klikniecia_wejscia('${od}'::date, ${ile}) t`));
/** Czy baza przyjmie wiersz z taką wartością kolumny (CHECK na prawdziwym Postgresie). */
const przyjmie = (kolumna, wartosc) => klaster.psql(
  `begin; insert into public.ud_klikniecia (cel, zrodlo, ${kolumna}) values ('leadenhall', 'check', ${
    wartosc === null ? 'null' : `'${wartosc.replace(/'/g, "''")}'`}); rollback;`).status === 0;
const suma = (wiersze) => wiersze.reduce((s, w) => s + w.klikniec, 0);

// Transport jak PostgREST: funkcja musi istnieć, a KAŻDY podany argument musi być
// nazwą z jej sygnatury — inaczej PGRST202. Sygnatura czytana z pg_proc za każdym
// razem (funkcja pojawia się w trakcie testu).
const sbSql = {
  /** @type {Array<[string, any]>} */
  wywolania: [],
  async rpc(nazwa, argumenty = {}) {
    this.wywolania.push([nazwa, argumenty]);
    const opis = sql(`select coalesce((select json_agg(json_build_object('n', n, 't', format_type(t, null)) order by o)
                         from unnest((p.proargnames)[1:p.pronargs], p.proargtypes::oid[]) with ordinality as x(n, t, o))::text, '')
                        from pg_proc p where p.proname = '${nazwa}' and p.pronamespace = 'public'::regnamespace`);
    const sygnatura = opis ? JSON.parse(opis) : null;
    if (!sygnatura || Object.keys(argumenty).some((k) => !sygnatura.some((a) => a.n === k))) {
      return { data: null, error: { code: 'PGRST202', message: `Could not find the function public.${nazwa}(${Object.keys(argumenty).join(', ')}) in the schema cache` } };
    }
    const lista = Object.entries(argumenty).map(([k, v]) => {
      const typ = sygnatura.find((a) => a.n === k).t;
      return v === null || v === undefined ? `${k} => null::${typ}` : `${k} => '${String(v).replace(/'/g, "''")}'::${typ}`;
    }).join(', ');
    const r = klaster.psql(`select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) from public.${nazwa}(${lista}) t`);
    if (r.status !== 0) return { data: null, error: { code: 'XX000', message: r.stderr } };
    return { data: JSON.parse(r.stdout.trim()), error: null };
  },
};

let ok = 0;
const bledy = [];
async function test(nazwa, fn) {
  try { await fn(); ok += 1; console.log(`  ✓ ${nazwa}`); } catch (e) { bledy.push(`  ✘ ${nazwa}\n    ${e.message}`); console.log(`  ✘ ${nazwa}`); }
}

try {
  for (const m of PRZED) sql(wczytaj(m));
  // Bieżący tydzień: 3 × kalkulator, 1 × facebook; tydzień wcześniej: 2 × mail.
  sql(`insert into public.ud_klikniecia (czas, cel, zrodlo) values
         (now(), 'leadenhall', 'kalkulator'), (now(), 'leadenhall', 'kalkulator'), (now(), 'leadenhall', 'kalkulator'),
         (now(), 'leadenhall', 'facebook'),
         (now() - interval '7 days', 'leadenhall', 'mail'), (now() - interval '7 days', 'leadenhall', 'mail')`);

  await test('przed migracją reklamy: wiersze bez z_reklamy → strona milczy o reklamie (null, nie zera)', () => {
    const w = tabela();
    assert.ok(w.length > 0);
    assert.ok(w.every((x) => !('z_reklamy' in x) && !('zmierzonych' in x)), JSON.stringify(w));
    const k = klikniecia(w);
    assert.equal(k.zReklamy, null);
    assert.equal(k.wszystkie, 6);
  });

  sql(wczytaj(MIGRACJA_REKLAMY));

  await test('po migracji: stare kliknięcia mają platne NULL — niezmierzone, „—" zamiast fałszywego 0', () => {
    assert.equal(sql(`select count(*) from public.ud_klikniecia where platne is null`), '6');
    assert.equal(sql(`select column_default is null and is_nullable = 'YES' from information_schema.columns
                       where table_name = 'ud_klikniecia' and column_name = 'platne'`), 't');
    const w = tabela();
    assert.ok(w.every((x) => x.z_reklamy === 0 && x.zmierzonych === 0), JSON.stringify(w));
    const k = klikniecia(w);
    assert.equal(k.zReklamy, 0);
    assert.deepEqual(k.rzedy.map((r) => r.reklamy), ['—', '—']);
    assert.equal(k.reklamy, '—');
    assert.equal(k.niezmierzone, true);
  });

  // Po migracji: nowa funkcja portalu (zawsze true/false) i zapis awaryjny samym celem i źródłem (NULL).
  sql(`insert into public.ud_klikniecia (czas, cel, zrodlo, platne, utm_campaign, gad_campaignid) values
         (now(), 'leadenhall', 'kalkulator', true, 'jesien26', null),
         (now(), 'leadenhall', 'wniosek', true, null, '998877'),
         (now(), 'leadenhall', 'wniosek', false, null, null),
         (now() - interval '7 days', 'leadenhall', 'mail', true, 'jesien26', null)`);
  sql(`insert into public.ud_klikniecia (czas, cel, zrodlo) values (now(), 'leadenhall', 'blog')`);

  await test('po migracji: „w tym z reklamy" na tydzień i razem, tydzień częściowo zmierzony jako „≥"', () => {
    const k = klikniecia(tabela());
    // Bieżący: 4 stare + 3 nowe (2 z reklamy) + 1 awaryjny; poprzedni: 2 stare + 1 nowy z reklamy.
    assert.deepEqual(k.rzedy.map((r) => [r.razem, r.zReklamy, r.zmierzonych, r.reklamy]), [[8, 2, 3, '≥ 2'], [3, 1, 1, '≥ 1']]);
    assert.equal(k.zReklamy, 3);
    assert.equal(k.reklamy, '≥ 3');
    assert.equal(k.wszystkie, 11);
  });

  // Więcej miejsc niż kolumn: z_reklamy z miejsc zwiniętych w bazie pod „pozostałe" się nie gubi.
  sql(`insert into public.ud_klikniecia (czas, cel, zrodlo, platne)
       select now(), 'leadenhall', 'm' || n, n % 2 = 0 from generate_series(1, ${MIEJSC + 2}) n`);

  await test('zwinięte miejsca: z_reklamy i zmierzonych sumują się razem z kliknięciami', () => {
    const w = tabela();
    assert.ok(w.some((x) => x.zrodlo === POZOSTALE), 'baza zwinęła miejsca');
    const k = klikniecia(w);
    const reklamyWBazie = Number(sql(`select count(*) filter (where platne) from public.ud_klikniecia`));
    assert.equal(k.zReklamy, reklamyWBazie);
    assert.equal(k.zmierzonych, Number(sql(`select count(platne) from public.ud_klikniecia`)));
    assert.equal(k.wszystkie, Number(sql('select count(*) from public.ud_klikniecia')));
  });

  await test('tydzień w całości po migracji: sama liczba, bez „≥"', () => {
    sql(`delete from public.ud_klikniecia where platne is null`);
    const k = klikniecia(tabela());
    assert.equal(k.niezmierzone, false);
    assert.ok(k.rzedy.every((r) => !r.reklamy.startsWith('≥') && r.reklamy !== '—'), JSON.stringify(k.rzedy));
    assert.equal(k.reklamy, String(k.zReklamy));
  });

  /* ── Etap 1b: strona wejścia, domena odsyłacza, utm_source ─────────────── */

  // Jak w Supabase: nowe funkcje w public dostają EXECUTE dla anon i authenticated
  // wprost. Bez tego `revoke … from public` wyglądałoby na wystarczające.
  sql('alter default privileges in schema public grant execute on functions to anon, authenticated, service_role');
  const przedMigracja = tabela();

  await test('przed migracją 1b: funkcji ud_klikniecia_wejscia nie ma, kolumn też nie', () => {
    assert.equal(sql(`select count(*) from pg_proc where proname = 'ud_klikniecia_wejscia'`), '0');
    assert.equal(sql(`select count(*) from information_schema.columns where table_name = 'ud_klikniecia'
                       and column_name in ('wejscie', 'odsylacz', 'utm_source')`), '0');
  });

  await test('panel przed migracją 1b: kliknieciaWejscia → „brak w bazie" (zdanie do sekcji), pierwsza tabela bez zmian', async () => {
    const wynik = await kliknieciaWejscia(sbSql, dzisWPolsce());
    assert.equal(wynik.stan, 'brak-w-bazie');
    assert.equal(wynik.wejscia, null);
    assert.match(wynik.komunikat, /pojawi się po aktualizacji bazy/);
    // Pierwsza tabela (tydzień × miejsce) nie zależy od nowej funkcji.
    assert.deepEqual(klikniecia(tabela()), klikniecia(przedMigracja));
    assert.ok(klikniecia(tabela()).wszystkie > 0);
  });

  sql(`begin; ${MIGRACJA_WEJSCIA} commit;`);
  // Drugi raz: migracja jest idempotentna (supabase db push może ją powtórzyć).
  sql(`begin; ${MIGRACJA_WEJSCIA} commit;`);

  await test('migracja 1b: trzy kolumny z NULL-em, dokładnie trzy nowe CHECK-i (także po drugim zastosowaniu)', () => {
    assert.equal(sql(`select string_agg(column_name || ':' || is_nullable || ':' || coalesce(column_default, '-'), ',' order by column_name)
                        from information_schema.columns where table_name = 'ud_klikniecia'
                         and column_name in ('wejscie', 'odsylacz', 'utm_source')`),
    'odsylacz:YES:-,utm_source:YES:-,wejscie:YES:-');
    assert.equal(sql(`select string_agg(conname, ',' order by conname) from pg_constraint
                       where conrelid = 'public.ud_klikniecia'::regclass and contype = 'c'
                         and conname in ('ud_klikniecia_wejscie_ksztalt', 'ud_klikniecia_odsylacz_ksztalt', 'ud_klikniecia_utm_source_ksztalt')`),
    'ud_klikniecia_odsylacz_ksztalt,ud_klikniecia_utm_source_ksztalt,ud_klikniecia_wejscie_ksztalt');
    assert.equal(sql(`select count(*) from public.ud_klikniecia where wejscie is not null or odsylacz is not null or utm_source is not null`), '0');
  });

  await test('migracja 1b: tabela tydzień × miejsce daje te same liczby co przed nią', () => {
    assert.deepEqual(klikniecia(tabela()), klikniecia(przedMigracja));
  });

  await test('CHECK wejscie: ścieżka małymi literami, do 151 znaków, bez „//" — na prawdziwym Postgresie', () => {
    for (const ok of ['/', '/blog/x/', '/uk/wniosek/', '/a_b-c/1', `/${'a'.repeat(150)}`, null]) {
      assert.equal(przyjmie('wejscie', ok), true, `powinno przejść: ${ok}`);
    }
    for (const zle of ['', 'blog/x/', '/A/', '/Blog/x/', '//x/', '/a//b/', '/a.b', '/a?b=1', '/a#b', '/a b', '/ą/',
      `/${'a'.repeat(151)}`, '/a\nb', 'https://utratadochodu.pl/blog/', 'javascript:alert(1)', '/a\n']) {
      assert.equal(przyjmie('wejscie', zle.replace(/\\n/g, '\n')), false, `powinno odpaść: ${JSON.stringify(zle)}`);
    }
  });

  await test('CHECK odsylacz: sam host małymi literami, do 100 znaków', () => {
    for (const ok of ['chatgpt.com', 'www.perplexity.ai', 'com.google.android.googlequicksearchbox', 'xn--bcher-kva.example',
      'a', 'a'.repeat(100), null]) {
      assert.equal(przyjmie('odsylacz', ok), true, `powinno przejść: ${ok}`);
    }
    for (const zle of ['', 'WWW.x.pl', 'a/b', 'https://www.perplexity.ai/', 'www.perplexity.ai/search?q=tajne', 'a b', 'a_b.pl',
      '[::1]', 'x.pl:8443', 'ż.pl', 'a'.repeat(101)]) {
      assert.equal(przyjmie('odsylacz', zle), false, `powinno odpaść: ${zle}`);
    }
  });

  await test('CHECK utm_source: jak utm_campaign — 1–100 znaków, bez odstępów na brzegach i znaków sterujących', () => {
    for (const ok of ['chatgpt.com', 'Newsletter Jesień', 'k'.repeat(100), null]) {
      assert.equal(przyjmie('utm_source', ok), true, `powinno przejść: ${ok}`);
    }
    for (const zle of ['', ' a', 'a ', 'k'.repeat(101)]) {
      assert.equal(przyjmie('utm_source', zle), false, `powinno odpaść: ${JSON.stringify(zle)}`);
    }
    assert.equal(klaster.psql(`begin; insert into public.ud_klikniecia (cel, zrodlo, utm_source) values ('leadenhall', 'check', E'a\tb'); rollback;`).status !== 0, true);
  });

  await test('ud_klikniecia_wejscia: kliknięcia sprzed pomiaru to jeden wiersz „__brak", poza rankingiem', () => {
    const w = wejscia();
    const wszystkie = Number(sql('select count(*) from public.ud_klikniecia'));
    const zReklamy = Number(sql('select count(*) from public.ud_klikniecia where platne'));
    // Z reklamy bez strony wejścia: zwykła grupa (panel nazwie ją „Google Ads"); reszta — „bez danych".
    assert.deepEqual(w.map((x) => [x.wejscie, x.odsylacz, x.utm_source, x.platne, x.klikniec]).sort(), [
      ['__brak', null, null, false, wszystkie - zReklamy],
      [null, null, null, true, zReklamy],
    ].sort());
    assert.ok(w.every((x) => x.grup_wszystkich === 1), JSON.stringify(w));
  });

  // Wejścia: 3 × ChatGPT na wpis A (utm_source, różna wielkość liter), 2 × Perplexity na wpis B,
  // 1 × Google na stronę główną z reklamy, 1 × sam odsyłacz bez strony wejścia.
  sql(`insert into public.ud_klikniecia (czas, cel, zrodlo, platne, wejscie, odsylacz, utm_source) values
         (now(), 'leadenhall', 'wniosek', false, '/blog/a/', null, 'chatgpt.com'),
         (now(), 'leadenhall', 'wniosek', false, '/blog/a/', null, 'ChatGPT.com'),
         (now(), 'leadenhall', 'wniosek', false, '/blog/a/', null, 'chatgpt.com'),
         (now(), 'leadenhall', 'wniosek', false, '/blog/b/', 'www.perplexity.ai', null),
         (now(), 'leadenhall', 'wniosek', false, '/blog/b/', 'www.perplexity.ai', null),
         (now(), 'leadenhall', 'wniosek', true,  '/',        'www.google.com', 'ads'),
         (now(), 'leadenhall', 'wniosek', false, null,       'www.bing.com', null)`);

  await test('ud_klikniecia_wejscia: grupy po czterech kluczach, utm_source małymi literami, suma = tabela tydzień × miejsce', () => {
    const w = wejscia();
    const grupa = (wej, ods, utm, platne) => w.find((x) => x.wejscie === wej && x.odsylacz === ods && x.utm_source === utm && x.platne === platne);
    assert.equal(grupa('/blog/a/', null, 'chatgpt.com', false)?.klikniec, 3);
    assert.equal(grupa('/blog/b/', 'www.perplexity.ai', null, false)?.klikniec, 2);
    assert.equal(grupa('/', 'www.google.com', 'ads', true)?.klikniec, 1);
    assert.equal(grupa(null, 'www.bing.com', null, false)?.klikniec, 1, 'źródło bez strony wejścia to zwykła grupa, nie „bez danych"');
    assert.equal(w.filter((x) => x.wejscie === '__brak').length, 1);
    assert.equal(w.filter((x) => x.wejscie === '__pozostale').length, 0);
    assert.ok(w.every((x) => x.grup_wszystkich === 5), JSON.stringify(w.map((x) => x.grup_wszystkich)));
    assert.equal(suma(w), klikniecia(tabela()).wszystkie, 'obie tabele na stronie muszą mieć tę samą sumę');
  });

  await test('panel na prawdziwej funkcji: kliknieciaWejscia woła ją po nazwach argumentów; rodzaje z reguły panelu, suma = pierwsza tabela', async () => {
    sbSql.wywolania.length = 0;
    const wynik = await kliknieciaWejscia(sbSql, dzisWPolsce());
    assert.equal(wynik.stan, 'ok', wynik.komunikat);
    assert.deepEqual(sbSql.wywolania, [['ud_klikniecia_wejscia', { p_od: odTygodnia(dzisWPolsce()), p_ile: WEJSC }]]);
    // Atrapa naprawdę odrzuca literówkę w nazwie argumentu (inaczej ten test niczego by nie pilnował).
    assert.equal((await sbSql.rpc('ud_klikniecia_wejscia', { p_od: odTygodnia(dzisWPolsce()), p_limit: 5 })).error?.code, 'PGRST202');
    assert.equal((await sbSql.rpc('ud_klikniecia_wejscia', { od: odTygodnia(dzisWPolsce()) })).error?.code, 'PGRST202');

    const w = wynik.wejscia;
    const zReklamyBezStrony = Number(sql(`select count(*) from public.ud_klikniecia where platne and wejscie is null and odsylacz is null and utm_source is null`));
    const bezDanych = Number(sql(`select count(*) from public.ud_klikniecia where platne is not true and wejscie is null and odsylacz is null and utm_source is null`));
    // „ChatGPT.com" i „chatgpt.com" to jedna grupa już w bazie; reszta — rodzaj z rodzajZrodla.
    assert.deepEqual(w.wiersze.map((x) => [x.strona, x.etykieta, x.odsylacz, x.klikniec]), [
      [STRONA_NIEZNANA, 'Google Ads', null, zReklamyBezStrony],
      ['/blog/a/', 'Asystent AI: chatgpt.com', null, 3],
      ['/blog/b/', 'Asystent AI: perplexity.ai', 'www.perplexity.ai', 2],
      ['/', 'Google Ads', 'www.google.com', 1],
      [STRONA_NIEZNANA, 'Wyszukiwarka: Bing', 'www.bing.com', 1],
    ]);
    assert.ok(zReklamyBezStrony > 3, 'dane testu: grupa „z reklamy bez strony" ma być największa');
    assert.deepEqual(w.wiersze.map((x) => x.adres), [null, 'https://utratadochodu.pl/blog/a/', 'https://utratadochodu.pl/blog/b/', 'https://utratadochodu.pl/', null]);
    assert.deepEqual([w.pozostale, w.brak, w.grupWszystkich], [0, bezDanych, 5]);
    assert.equal(w.razem, klikniecia(tabela()).wszystkie, 'Σ drugiej tabeli = „Razem" pierwszej');
  });

  await test('panel na prawdziwej funkcji: zalew różnych wejść → 20 wierszy i „pozostałe"; suma dalej = pierwsza tabela', async () => {
    sql(`insert into public.ud_klikniecia (czas, cel, zrodlo, platne, wejscie)
         select now(), 'leadenhall', 'zalew2', false, '/zalew/' || n || '/' from generate_series(1, 40) n`);
    const w = (await kliknieciaWejscia(sbSql, dzisWPolsce())).wejscia;
    assert.equal(w.wiersze.length, WEJSC);
    assert.equal(w.pozostale, 40 + 5 - WEJSC);
    assert.equal(w.grupWszystkich, 45);
    assert.equal(w.razem, klikniecia(tabela()).wszystkie);
    sql(`delete from public.ud_klikniecia where zrodlo = 'zalew2'`);
  });

  await test('ud_klikniecia_wejscia: ponad limit → jeden wiersz „__pozostale"; wiersze specjalne poza limitem', () => {
    sql(`insert into public.ud_klikniecia (czas, cel, zrodlo, platne, wejscie)
         select now(), 'leadenhall', 'zalew', false, '/zalew/' || n || '/' from generate_series(1, 130) n`);
    const w = wejscia(3);
    const zwykle = w.filter((x) => x.wejscie !== '__pozostale' && x.wejscie !== '__brak');
    assert.equal(zwykle.length, 3);
    // Największe grupy zostają: z reklamy bez strony wejścia (z wcześniejszych testów), 3 × ChatGPT, 2 × Perplexity.
    const zReklamyBezStrony = Number(sql(`select count(*) from public.ud_klikniecia where platne and wejscie is null and odsylacz is null and utm_source is null`));
    assert.deepEqual(zwykle.map((x) => x.klikniec).sort((a, b) => b - a), [zReklamyBezStrony, 3, 2]);
    assert.ok(zReklamyBezStrony > 3, 'dane testu: grupa „z reklamy bez strony" ma być największa');
    assert.equal(w.filter((x) => x.wejscie === '__pozostale').length, 1);
    assert.equal(w.filter((x) => x.wejscie === '__brak').length, 1);
    assert.ok(w.every((x) => x.grup_wszystkich === 135), JSON.stringify(w[0]));
    assert.equal(suma(w), klikniecia(tabela()).wszystkie);
    // Limit jest zaciśnięty: null, zero i liczba ujemna nie dają „bez limitu", a duża — najwyżej 100 grup.
    for (const ile of ['null', '0', '-5']) assert.ok(wejscia(ile).length <= 22, `p_ile = ${ile}`);
    assert.equal(wejscia(100000).filter((x) => x.wejscie !== '__pozostale' && x.wejscie !== '__brak').length, 100);
    assert.equal(suma(wejscia(100000)), klikniecia(tabela()).wszystkie);
    sql(`delete from public.ud_klikniecia where zrodlo = 'zalew'`);
  });

  await test('ud_klikniecia_wejscia: to samo okno co tabela tydzień × miejsce — granica tygodnia w czasie polskim', () => {
    // Poniedziałek 00:30 i niedziela 23:30 czasu polskiego po obu stronach granicy okna.
    const od = sql(`select (date_trunc('week', now() at time zone 'Europe/Warsaw') - interval '14 days')::date`);
    sql(`insert into public.ud_klikniecia (czas, cel, zrodlo, platne, wejscie) values
           ((('${od}'::date)::timestamp + interval '30 minutes') at time zone 'Europe/Warsaw', 'leadenhall', 'granica', false, '/w-oknie/'),
           ((('${od}'::date)::timestamp - interval '30 minutes') at time zone 'Europe/Warsaw', 'leadenhall', 'granica', false, '/przed-oknem/')`);
    const w = wejscia(20, od);
    assert.equal(w.some((x) => x.wejscie === '/w-oknie/'), true);
    assert.equal(w.some((x) => x.wejscie === '/przed-oknem/'), false);
    assert.equal(suma(w), klikniecia(tabela(od)).wszystkie);
    sql(`delete from public.ud_klikniecia where zrodlo = 'granica'`);
  });

  await test('ud_klikniecia_wejscia: pusta tabela → zero wierszy; inny cel się nie liczy', () => {
    assert.deepEqual(wejscia(20, '2999-01-01'), []);
    assert.match(sql(`select prosrc from pg_proc where proname = 'ud_klikniecia_wejscia'`), /k\.cel = 'leadenhall'/);
  });

  await test('uprawnienia: ud_klikniecia_wejscia tylko dla service_role, security invoker, pusty search_path', () => {
    assert.equal(sql(`select has_function_privilege('anon', p.oid, 'execute') || ',' || has_function_privilege('authenticated', p.oid, 'execute')
                        || ',' || has_function_privilege('service_role', p.oid, 'execute') || ',' || p.prosecdef || ',' || p.proconfig::text
                        from pg_proc p where p.proname = 'ud_klikniecia_wejscia'`), 'false,false,true,false,{"search_path=\\"\\""}');
    assert.notEqual(klaster.psql(`set role anon; select * from public.ud_klikniecia_wejscia(current_date);`).status, 0);
  });
} catch (e) {
  bledy.push(`  ✘ przygotowanie: ${e.message}`);
} finally {
  klaster.stop();
}

for (const b of bledy) console.log(b);
console.log(`\nKliknięcia SQL: ${ok} PASS, ${bledy.length} FAIL`);
process.exit(bledy.length === 0 && ok > 0 ? 0 : 1);
