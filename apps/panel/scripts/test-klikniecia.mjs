/**
 * Test tabeli „Kup online u Leadenhall" na stronie Niedokończone —
 * czysta logika z src/lib/klikniecia.js.
 *
 *   node scripts/test-klikniecia.mjs
 *
 * Liczby policzone na papierze. Błąd tu nic nie wywala — daje złą liczbę
 * wejść i złą decyzję, gdzie stawiać link do zakupu online.
 */
import assert from 'node:assert/strict';
import {
  klikniecia, odTygodnia, dzisWPolsce, etykietaMiejsca, opisReklamy, wejsciaKlikniec, MIEJSC, POZOSTALE, BRAK_WEJSCIA, STRONA_NIEZNANA, WEJSC,
} from '../src/lib/klikniecia.js';
import { kliknieciaWejscia } from '../src/lib/server/klikniecia.js';
import { rodzajZrodla } from '../src/lib/zrodlo.js';

// Nieudany test nie przerywa pozostałych (widać wszystkie czerwone naraz), ale wynik jest wtedy czerwony.
let ok = 0;
const bledy = [];
const test = async (nazwa, fn) => {
  try { await fn(); ok += 1; console.log(`  ✓ ${nazwa}`); } catch (e) {
    bledy.push(nazwa);
    console.log(`  ✘ ${nazwa}\n    ${String(e?.message ?? e).split('\n').slice(0, 8).join('\n    ')}`);
  }
};

await test('pusty widok: bez tygodni, kolumn i kliknięć', () => {
  const k = klikniecia([]);
  assert.deepEqual(k.rzedy, []);
  assert.deepEqual(k.kolumny, []);
  assert.equal(k.wszystkie, 0);
});

await test('tydzień × miejsce, sumy w wierszach i w kolumnach', () => {
  const k = klikniecia([
    { tydzien: '2026-11-09', zrodlo: 'kalkulator', klikniec: 5 },
    { tydzien: '2026-11-09', zrodlo: 'facebook', klikniec: 2 },
    { tydzien: '2026-11-02', zrodlo: 'kalkulator', klikniec: 1 },
    { tydzien: '2026-11-02', zrodlo: 'bezposrednio', klikniec: 3 },
  ]);
  assert.deepEqual(k.kolumny, ['kalkulator', 'bezposrednio', 'facebook']);
  assert.deepEqual(k.rzedy.map((r) => r.tydzien), ['2026-11-09', '2026-11-02'], 'najnowszy tydzień na górze');
  assert.deepEqual(k.rzedy[0].liczby, { kalkulator: 5, bezposrednio: 0, facebook: 2 }, 'brak kliknięć to zero, nie undefined');
  assert.equal(k.rzedy[0].razem, 7);
  assert.equal(k.rzedy[1].razem, 4);
  assert.deepEqual(k.razem, { kalkulator: 6, bezposrednio: 3, facebook: 2 });
  assert.equal(k.wszystkie, 11);
});

await test('ten sam tydzień i miejsce w dwóch wierszach się sumuje', () => {
  const k = klikniecia([
    { tydzien: '2026-11-09', zrodlo: 'blog', klikniec: 2 },
    { tydzien: '2026-11-09', zrodlo: 'blog', klikniec: 3 },
  ]);
  assert.equal(k.rzedy[0].liczby.blog, 5);
});

await test(`ponad ${MIEJSC} miejsc: reszta w „pozostałe", suma się zgadza`, () => {
  const wiersze = Array.from({ length: MIEJSC + 3 }, (_, i) => ({
    tydzien: '2026-11-09', zrodlo: `m${String(i).padStart(2, '0')}`, klikniec: 20 - i,
  }));
  const k = klikniecia(wiersze);
  assert.equal(k.kolumny.length, MIEJSC + 1);
  assert.equal(k.kolumny.at(-1), POZOSTALE);
  assert.deepEqual(k.kolumny.slice(0, MIEJSC), wiersze.slice(0, MIEJSC).map((w) => w.zrodlo), 'najwięcej kliknięć pierwsze');
  const reszta = wiersze.slice(MIEJSC).reduce((s, w) => s + w.klikniec, 0);
  assert.equal(k.razem[POZOSTALE], reszta);
  assert.equal(k.wszystkie, wiersze.reduce((s, w) => s + w.klikniec, 0), 'nic nie ginie przy zwijaniu');
  assert.equal(k.miejscWszystkich, MIEJSC + 3);
});

await test(`dokładnie ${MIEJSC} miejsc: bez kolumny „pozostałe"; ${MIEJSC + 1} — zwinięte dokładnie jedno`, () => {
  const ile = (n) => Array.from({ length: n }, (_, i) => ({ tydzien: '2026-11-09', zrodlo: `m${i}`, klikniec: 10 - i }));
  const rowno = klikniecia(ile(MIEJSC));
  assert.equal(rowno.kolumny.length, MIEJSC);
  assert.ok(!rowno.kolumny.includes(POZOSTALE), 'pusta kolumna „pozostałe" przy równo sześciu miejscach');
  const jedno = klikniecia(ile(MIEJSC + 1));
  assert.deepEqual(jedno.kolumny, [...ile(MIEJSC).map((w) => w.zrodlo), POZOSTALE]);
  assert.equal(jedno.razem[POZOSTALE], 10 - MIEJSC, 'zwinięte jest tylko najmniejsze miejsce');
});

await test('wiersze zwinięte już w bazie: „pozostałe" zawsze na końcu, liczba miejsc z bazy', () => {
  // Tak oddaje je ud_klikniecia_tabela: najczęstsze miejsca + suma reszty pod POZOSTALE.
  const k = klikniecia([
    { tydzien: '2026-11-09', zrodlo: POZOSTALE, klikniec: 40, miejsc_wszystkich: 25 },
    { tydzien: '2026-11-09', zrodlo: 'facebook', klikniec: 3, miejsc_wszystkich: 25 },
    { tydzien: '2026-11-02', zrodlo: 'mail', klikniec: 2, miejsc_wszystkich: 25 },
  ]);
  assert.deepEqual(k.kolumny, ['facebook', 'mail', POZOSTALE], 'największa suma nie wypycha „pozostałe" na początek');
  assert.equal(k.razem[POZOSTALE], 40);
  assert.equal(k.miejscWszystkich, 25);
  assert.equal(k.wszystkie, 45);
});

await test('kolumna miejsca idzie za sumą z CAŁEGO okresu, nie z jednego tygodnia', () => {
  // „mail" ma w sumie więcej, choć w najnowszym tygodniu prowadzi „blog".
  const k = klikniecia([
    { tydzien: '2026-11-09', zrodlo: 'blog', klikniec: 2 },
    { tydzien: '2026-11-09', zrodlo: 'mail', klikniec: 1 },
    { tydzien: '2026-11-02', zrodlo: 'mail', klikniec: 9 },
  ]);
  assert.deepEqual(k.kolumny, ['mail', 'blog']);
});

await test('remis: kolejność alfabetyczna, stała między odświeżeniami', () => {
  const a = klikniecia([
    { tydzien: '2026-11-09', zrodlo: 'zeta', klikniec: 1 },
    { tydzien: '2026-11-09', zrodlo: 'alfa', klikniec: 1 },
  ]);
  const b = klikniecia([
    { tydzien: '2026-11-09', zrodlo: 'alfa', klikniec: 1 },
    { tydzien: '2026-11-09', zrodlo: 'zeta', klikniec: 1 },
  ]);
  assert.deepEqual(a.kolumny, ['alfa', 'zeta']);
  assert.deepEqual(b.kolumny, a.kolumny);
});

await test('etykiety: brak ?z= i nieczytelne ?z= po polsku, reszta bez zmian', () => {
  assert.equal(etykietaMiejsca('bezposrednio'), 'bez oznaczenia');
  assert.equal(etykietaMiejsca('inne'), 'inne lub nieczytelne');
  assert.equal(etykietaMiejsca(POZOSTALE), 'pozostałe');
  assert.equal(etykietaMiejsca('kalkulator'), 'kalkulator');
  // Przechodzi białą listę źródeł; nie może sięgnąć do prototypu obiektu.
  assert.equal(etykietaMiejsca('constructor'), 'constructor');
});

await test('bez kolumny z_reklamy (panel przed migracją): o reklamie nic — null, nie zera', () => {
  const k = klikniecia([
    { tydzien: '2026-11-09', zrodlo: 'kalkulator', klikniec: 5 },
    { tydzien: '2026-11-02', zrodlo: 'facebook', klikniec: 2 },
  ]);
  assert.equal(k.zReklamy, null);
  for (const r of k.rzedy) assert.ok(!('zReklamy' in r), 'wiersz tygodnia bez pola zReklamy');
  assert.equal(k.wszystkie, 7, 'reszta tabeli bez zmian');
  assert.equal(klikniecia([]).zReklamy, null, 'pusty widok: nic o reklamie');
});

await test('z_reklamy: suma na tydzień (po wszystkich miejscach, także zwiniętych) i razem', () => {
  const k = klikniecia([
    { tydzien: '2026-11-09', zrodlo: 'kalkulator', klikniec: 5, z_reklamy: 3, zmierzonych: 5, miejsc_wszystkich: 9 },
    { tydzien: '2026-11-09', zrodlo: POZOSTALE, klikniec: 4, z_reklamy: 1, zmierzonych: 4, miejsc_wszystkich: 9 },
    { tydzien: '2026-11-02', zrodlo: 'facebook', klikniec: 2, z_reklamy: 0, zmierzonych: 2, miejsc_wszystkich: 9 },
    { tydzien: '2026-11-02', zrodlo: 'kalkulator', klikniec: 1, z_reklamy: 1, zmierzonych: 1, miejsc_wszystkich: 9 },
  ]);
  assert.deepEqual(k.rzedy.map((r) => [r.tydzien, r.razem, r.zReklamy, r.reklamy]), [['2026-11-09', 9, 4, '4'], ['2026-11-02', 3, 1, '1']]);
  assert.equal(k.zReklamy, 5);
  assert.equal(k.reklamy, '5');
  assert.equal(k.niezmierzone, false);
  assert.equal(k.wszystkie, 12);
});

await test('z_reklamy = 0 przy zmierzonych kliknięciach: pokazujemy zera (baza je podała), nie chowamy kolumny', () => {
  const k = klikniecia([{ tydzien: '2026-11-09', zrodlo: 'mail', klikniec: 2, z_reklamy: 0, zmierzonych: 2 }]);
  assert.equal(k.zReklamy, 0);
  assert.equal(k.rzedy[0].reklamy, '0');
  assert.equal(k.reklamy, '0');
});

await test('kliknięcia sprzed pomiaru (platne NULL): „—" zamiast 0, tydzień częściowy „≥ N", suma też „≥"', () => {
  // 09.11: 5 kliknięć sprzed migracji; 16.11: 6 sprzed i 3 po (2 z reklamy); 23.11: wszystko zmierzone.
  const k = klikniecia([
    { tydzien: '2026-11-09', zrodlo: 'kalkulator', klikniec: 5, z_reklamy: 0, zmierzonych: 0 },
    { tydzien: '2026-11-16', zrodlo: 'kalkulator', klikniec: 9, z_reklamy: 2, zmierzonych: 3 },
    { tydzien: '2026-11-23', zrodlo: 'wniosek', klikniec: 4, z_reklamy: 1, zmierzonych: 4 },
  ]);
  assert.deepEqual(k.rzedy.map((r) => [r.tydzien, r.reklamy]), [['2026-11-23', '1'], ['2026-11-16', '≥ 2'], ['2026-11-09', '—']]);
  assert.equal(k.reklamy, '≥ 3');
  assert.equal(k.niezmierzone, true);
  // Same niezmierzone tygodnie: kolumna jest, ale bez jednego fałszywego zera.
  const stare = klikniecia([{ tydzien: '2026-11-09', zrodlo: 'mail', klikniec: 5, z_reklamy: 0, zmierzonych: 0 }]);
  assert.deepEqual([stare.rzedy[0].reklamy, stare.reklamy, stare.niezmierzone], ['—', '—', true]);
});

await test('opisReklamy: —, ≥ N, N', () => {
  assert.equal(opisReklamy(0, 0, 5), '—');
  assert.equal(opisReklamy(2, 3, 9), '≥ 2');
  assert.equal(opisReklamy(0, 3, 9), '≥ 0');
  assert.equal(opisReklamy(1, 4, 4), '1');
  assert.equal(opisReklamy(0, 4, 4), '0');
});

await test('z_reklamy albo zmierzonych tylko w części wierszy albo śmieci: o reklamie nic (nie zgadujemy)', () => {
  for (const zly of [undefined, null, '3', -1, 1.5, NaN]) {
    for (const [kol, inna] of [['z_reklamy', 'zmierzonych'], ['zmierzonych', 'z_reklamy']]) {
      const k = klikniecia([
        { tydzien: '2026-11-09', zrodlo: 'mail', klikniec: 2, z_reklamy: 1, zmierzonych: 2 },
        { tydzien: '2026-11-09', zrodlo: 'blog', klikniec: 2, [inna]: 1, [kol]: zly },
      ]);
      assert.equal(k.zReklamy, null, `${kol}=${String(zly)}`);
      assert.equal(k.reklamy, null);
      assert.ok(!('zReklamy' in k.rzedy[0]));
    }
  }
  // Wiersz z samym z_reklamy (bez zmierzonych) — kolumny nie ma.
  assert.equal(klikniecia([{ tydzien: '2026-11-09', zrodlo: 'mail', klikniec: 2, z_reklamy: 1 }]).zReklamy, null);
});

await test('odTygodnia: poniedziałek sprzed 11 tygodni (12 tygodni razem z bieżącym)', () => {
  assert.equal(odTygodnia('2026-11-11'), '2026-08-24'); // środa → pn 09.11 − 77 dni
  assert.equal(odTygodnia('2026-11-09'), '2026-08-24'); // poniedziałek
  assert.equal(odTygodnia('2026-11-15'), '2026-08-24'); // niedziela tego samego tygodnia
  assert.equal(odTygodnia('2026-11-16'), '2026-08-31'); // następny poniedziałek
  assert.equal(odTygodnia('2026-11-11', 1), '2026-11-09');
  assert.equal(odTygodnia('2027-01-01', 1), '2026-12-28', 'przez koniec roku');
});

await test('dzisWPolsce: data w Warszawie, nie w UTC', () => {
  // 23:30 UTC 11.11 to już 12.11 w Polsce (CET, UTC+1).
  assert.equal(dzisWPolsce(new Date('2026-11-11T23:30:00Z')), '2026-11-12');
  assert.equal(dzisWPolsce(new Date('2026-11-11T22:30:00Z')), '2026-11-11');
  // Czas letni (UTC+2): 22:30 UTC 30.06 to 01.07.
  assert.equal(dzisWPolsce(new Date('2026-06-30T22:30:00Z')), '2026-07-01');
});

// ── Etap 1b: druga tabela — skąd przyszli klikający (strona wejścia × źródło × odsyłacz) ──
// Wiersze tak, jak oddaje je ud_klikniecia_wejscia (utm_source małymi literami, platne zawsze true/false).
const w = (wejscie, odsylacz, utm_source, platne, klikniec, grup_wszystkich = 0) => ({ wejscie, odsylacz, utm_source, platne, klikniec, grup_wszystkich });

await test('wejścia: pusto, nie-tablica i same śmieci → pusta tabela z zerami', () => {
  for (const nic of [[], null, undefined, 'wiersze', 7, {}, [null, 'x', 5, [], {}]]) {
    assert.deepEqual(wejsciaKlikniec(nic), { wiersze: [], pozostale: 0, brak: 0, razem: 0, grupWszystkich: 0 }, JSON.stringify(nic));
  }
});

await test('wejścia: same kliknięcia bez danych („__brak") → zero wierszy rankingu, liczba w „bez danych"', () => {
  const k = wejsciaKlikniec([w(BRAK_WEJSCIA, null, null, false, 33, 0)]);
  assert.deepEqual(k, { wiersze: [], pozostale: 0, brak: 33, razem: 33, grupWszystkich: 0 });
});

await test('wejścia: „__pozostale" i „__brak" stoją poza rankingiem — nigdy jako strona wejścia ani odnośnik', () => {
  const k = wejsciaKlikniec([
    w(POZOSTALE, null, null, false, 500, 25),          // więcej niż jakakolwiek grupa — i tak nie wchodzi do rankingu
    w(BRAK_WEJSCIA, null, null, false, 40, 25),
    w('/blog/a/', null, 'chatgpt.com', false, 3, 25),
    w('/blog/b/', 'www.perplexity.ai', null, false, 2, 25),
  ]);
  assert.deepEqual(k.wiersze.map((x) => [x.strona, x.etykieta, x.klikniec]),
    [['/blog/a/', 'Asystent AI: chatgpt.com', 3], ['/blog/b/', 'Asystent AI: perplexity.ai', 2]]);
  assert.deepEqual([k.pozostale, k.brak, k.razem, k.grupWszystkich], [500, 40, 545, 25]);
  assert.ok(!JSON.stringify(k.wiersze).includes('__'), 'znacznik w wierszu rankingu');
});

await test('wejścia: rodzaj z rodzajZrodla na { platne, utm_source, odsylacz } — ta sama reguła co w Statystykach', () => {
  const dane = [
    w('/blog/a/', null, 'chatgpt.com', false, 9),
    w('/blog/b/', 'www.perplexity.ai', null, false, 8),
    w('/', 'www.google.com', 'ads', true, 7),                       // reklama wygrywa z odsyłaczem Google
    w('/kalkulator/', 'www.bing.com', null, false, 6),
    w('/zawody/', 'l.messenger.com', 'chatgpt.com', false, 5),      // link podany dalej, nie asystent
    w('/wylaczenia/', 'www.google.pl', 'chatgpt.com', false, 4),    // zaindeksowany link → wyszukiwarka
    w('/o-nas/', null, 'newsletter', false, 3),
    w('/dokumenty/', null, null, false, 2),                         // sama strona wejścia (nie od portalu) → „Inne"
  ];
  const k = wejsciaKlikniec(dane);
  assert.deepEqual(k.wiersze.map((x) => [x.strona, x.klucz, x.etykieta]), [
    ['/blog/a/', 'ai', 'Asystent AI: chatgpt.com'],
    ['/blog/b/', 'ai', 'Asystent AI: perplexity.ai'],
    ['/', 'ads', 'Google Ads'],
    ['/kalkulator/', 'wyszukiwarka', 'Wyszukiwarka: Bing'],
    ['/zawody/', 'inne', 'Inne: l.messenger.com'],
    ['/wylaczenia/', 'wyszukiwarka', 'Wyszukiwarka: Google'],
    ['/o-nas/', 'inne', 'Inne: newsletter'],
    ['/dokumenty/', 'inne', 'Inne'],
  ]);
  for (const [i, d] of dane.entries()) {
    assert.deepEqual({ klucz: k.wiersze[i].klucz, etykieta: k.wiersze[i].etykieta },
      rodzajZrodla({ zrodlo: { platne: d.platne, utm_source: d.utm_source ?? undefined, odsylacz: d.odsylacz ?? undefined } }), d.wejscie);
  }
  // platne liczy się tylko jako prawdziwe true (jak w regule).
  assert.equal(wejsciaKlikniec([w('/', 'www.google.com', null, 'true', 1)]).wiersze[0].klucz, 'wyszukiwarka');
});

await test('wejścia: źródło bez strony wejścia jest opisane słowami, nie pustą komórką; strona to odnośnik tylko z adresWejscia()', () => {
  const k = wejsciaKlikniec([
    w(null, null, 'chatgpt.com', false, 4),             // prosto na /wniosek/ z ChatGPT → klik w „Kup online"
    w(null, null, null, true, 3),                       // z reklamy, strona nieznana
    w(null, 'www.bing.com', null, false, 2),
    w('/blog/a/', 'www.google.com', null, false, 1),
  ]);
  assert.equal(STRONA_NIEZNANA, 'nieznana — np. wejście prosto na wniosek');
  assert.deepEqual(k.wiersze.map((x) => [x.strona, x.wejscie, x.adres, x.etykieta, x.odsylacz]), [
    [STRONA_NIEZNANA, null, null, 'Asystent AI: chatgpt.com', null],
    [STRONA_NIEZNANA, null, null, 'Google Ads', null],
    [STRONA_NIEZNANA, null, null, 'Wyszukiwarka: Bing', 'www.bing.com'],
    ['/blog/a/', '/blog/a/', 'https://utratadochodu.pl/blog/a/', 'Wyszukiwarka: Google', 'www.google.com'],
  ]);
  assert.equal(k.brak, 0, 'wiersz ze źródłem bez strony NIE trafia do „bez danych"');
});

await test('wejścia: `constructor` jako odsyłacz i jako utm_source to zwykłe wartości (żadnych kluczy z prototypu)', () => {
  const k = wejsciaKlikniec([
    w('/constructor/', 'constructor', null, false, 2),
    w('/blog/a/', null, 'constructor', false, 1),
    w('/blog/a/', 'tostring', 'hasownproperty', false, 1),
  ]);
  assert.deepEqual(k.wiersze.map((x) => [x.strona, x.etykieta, x.odsylacz, x.klikniec]), [
    ['/constructor/', 'Inne: constructor', 'constructor', 2],
    ['/blog/a/', 'Inne: constructor', null, 1],
    ['/blog/a/', 'Inne: hasownproperty', 'tostring', 1],
  ]);
  assert.equal(k.razem, 4);
});

await test('wejścia: wiersze o tym samym wyglądzie (ta sama strona, rodzaj i odsyłacz) sumują się; kolejność: kliknięcia, potem strona', () => {
  const k = wejsciaKlikniec([
    w('/blog/b/', null, 'openai', false, 2),             // ten sam asystent co chatgpt.com
    w('/blog/b/', null, 'chatgpt.com', false, 3),
    w('/blog/c/', null, 'chatgpt.com', false, 5),
    w('/blog/a/', null, 'chatgpt.com', false, 5),
    w(null, null, 'chatgpt.com', false, 5),              // strona nieznana — przy remisie po znanych stronach
  ]);
  assert.deepEqual(k.wiersze.map((x) => [x.strona, x.klikniec]),
    [['/blog/a/', 5], ['/blog/b/', 5], ['/blog/c/', 5], [STRONA_NIEZNANA, 5]]);
});

await test('wejścia: wartości spoza wzorców (baza ich nie przepuści, ale panel i tak sprawdza) nie stają się odnośnikiem ani tekstem', () => {
  const k = wejsciaKlikniec([
    w('//evil.example/x', 'https://evil.example/TAJNE', null, false, 2),
    w('javascript:alert(1)', 'EVIL.example', null, false, 1),
    w('/kup-online', 'www.google.com', null, false, 1),  // pasuje do wzorca, ale to licznik z przekierowaniem: tekst bez odnośnika
    w('/A/', null, 'x', false, 1),
  ]);
  assert.ok(!/evil|TAJNE|javascript/i.test(JSON.stringify(k)), JSON.stringify(k));
  assert.deepEqual(k.wiersze.map((x) => [x.strona, x.adres, x.etykieta, x.odsylacz, x.klikniec]), [
    [STRONA_NIEZNANA, null, 'Inne', null, 3],
    ['/kup-online', null, 'Wyszukiwarka: Google', 'www.google.com', 1],
    [STRONA_NIEZNANA, null, 'Inne: x', null, 1],
  ]);
  for (const x of k.wiersze) assert.ok(x.adres === null || x.adres.startsWith('https://utratadochodu.pl/'));
});

await test('wejścia: suma drugiej tabeli = wiersze + pozostałe + bez danych (ma się równać „Razem" pierwszej tabeli); liczby-śmieci się nie liczą', () => {
  const k = wejsciaKlikniec([
    w('/blog/a/', null, 'chatgpt.com', false, 3, 7),
    w(POZOSTALE, null, null, false, 11, 7),
    w(BRAK_WEJSCIA, null, null, false, 20, 7),
    w('/blog/x/', null, null, false, 'pięć', 7), w('/blog/y/', null, null, false, -2, 7), w('/blog/z/', null, null, false, 1.5, 7),
    w('/blog/q/', null, null, false, 0, 7),
  ]);
  assert.equal(k.razem, 34);
  assert.equal(k.wiersze.reduce((s, x) => s + x.klikniec, 0) + k.pozostale + k.brak, k.razem);
  assert.deepEqual(k.wiersze.map((x) => x.strona), ['/blog/a/']);
  assert.equal(k.grupWszystkich, 7);
  assert.equal(WEJSC, 20);
});

// ── Zapytanie (src/lib/server/klikniecia.js): nazwy argumentów, brak funkcji w bazie, awaria ──
await test('kliknieciaWejscia: woła ud_klikniecia_wejscia po nazwach p_od i p_ile; okno to te same 12 tygodni co pierwsza tabela', async () => {
  const wolane = [];
  const sb = { rpc: async (nazwa, argumenty) => { wolane.push([nazwa, argumenty]); return { data: [w('/blog/a/', null, 'chatgpt.com', false, 3, 1)], error: null }; } };
  const wynik = await kliknieciaWejscia(sb, '2026-11-11');
  assert.deepEqual(wolane, [['ud_klikniecia_wejscia', { p_od: odTygodnia('2026-11-11'), p_ile: WEJSC }]]);
  assert.equal(wynik.stan, 'ok');
  assert.equal(wynik.komunikat, '');
  assert.deepEqual(wynik.wejscia.wiersze.map((x) => [x.strona, x.etykieta, x.klikniec]), [['/blog/a/', 'Asystent AI: chatgpt.com', 3]]);
});

await test('kliknieciaWejscia: brak funkcji w bazie (PGRST202, panel przed migracją) → zdanie do sekcji, bez wyjątku i bez danych', async () => {
  for (const error of [{ code: 'PGRST202', message: 'Could not find the function public.ud_klikniecia_wejscia(p_ile, p_od) in the schema cache' },
    { message: 'Could not find the function public.ud_klikniecia_wejscia' }]) {
    const wynik = await kliknieciaWejscia({ rpc: async () => ({ data: null, error }) }, '2026-11-11');
    assert.deepEqual(wynik, { wejscia: null, stan: 'brak-w-bazie',
      komunikat: 'Tabela „Skąd przyszli klikający” pojawi się po aktualizacji bazy — kliknięcia liczą się bez zmian.' });
  }
});

await test('kliknieciaWejscia: inny błąd, wyjątek transportu i śmieci zamiast odpowiedzi → komunikat w sekcji, nigdy wyjątek ani szczegóły bazy', async () => {
  const zle = [
    { rpc: async () => ({ data: null, error: { code: '57014', message: 'canceling statement due to statement timeout (sekret: 10.0.0.5)' } }) },
    { rpc: async () => { throw new Error('fetch failed: sekret'); } },
    { rpc: () => { throw new Error('sekret'); } },
    { rpc: async () => undefined },
    {},
  ];
  for (const sb of zle) {
    const wynik = await kliknieciaWejscia(sb, '2026-11-11');
    assert.equal(wynik.stan, 'blad');
    assert.equal(wynik.wejscia, null);
    assert.equal(wynik.komunikat, 'Nie udało się wczytać tabeli „Skąd przyszli klikający”. Odśwież stronę za chwilę.');
    assert.ok(!JSON.stringify(wynik).includes('sekret'));
  }
  // Odpowiedź bez błędu, ale nie tablica (np. null) — pusta tabela, nie awaria.
  const puste = await kliknieciaWejscia({ rpc: async () => ({ data: null, error: null }) }, '2026-11-11');
  assert.equal(puste.stan, 'ok');
  assert.equal(puste.wejscia.razem, 0);
});

console.log(`\n${ok} testów zaliczonych${bledy.length ? `, ${bledy.length} CZERWONYCH` : ''}.`);
if (bledy.length || ok === 0) process.exit(1);
