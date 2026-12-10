import { test, expect } from '@playwright/test';
import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';
import {
  parametryZrodla, wartoscZrodlaPoprawna, zrodloZAdresu, paryWizyty, wartoscWizyty,
} from '@ud/wniosek';
import { reklama, wizyta } from '../functions/kup-online/[[reszta]].js';
// Jedna tabela przypadków reguły wizyty dla pakietu i dla skryptu strony.
import {
  WZORCOWE, iloczyn, BEZ_WEJSCIA, PERPLEXITY,
} from '../../../packages/wniosek/test/przypadki-wizyty.js';
// Reguła „Google Ads" z panelu — jedna dla listy klientów, statystyk i licznika
// /kup-online. Czysty JS bez importów, więc da się go wziąć i stąd.
import { rodzajZrodla } from '../../panel/src/lib/zrodlo.js';

// Parser JS w trybie ES5 — z zależności Svelte'a (portal nie ma go wprost;
// nowa zależność wymagałaby instalacji). Sprawdza składnię naprawdę, nie wzorcem.
const acorn = createRequire(createRequire(import.meta.url).resolve('svelte/package.json'))('acorn');

/**
 * Źródło leada — parametry kampanii w adresie, nie w urządzeniu.
 *
 * public/zrodlo.js dokleja gclid / gbraid / wbraid / gad_* / utm_* do
 * odnośników wewnętrznych w chwili kliknięcia, kreator wysyła je do
 * form-submit jako `zrodlo` (zrodloZAdresu w @ud/wniosek, gclid tylko przy
 * zgodzie na marketing), a funkcja /kup-online zapisuje z nich `platne`,
 * `utm_campaign` i `gad_campaignid`.
 *
 * Reguły wartości stoją w czterech miejscach, których nie da się połączyć
 * importem (samodzielny skrypt, pakiet, funkcja Pages, CHECK w migracji).
 * Pierwsza część pliku sprawdza, że się zgadzają — na tabeli trudnych
 * wejść, zachowaniem, nie porównaniem tekstu. Druga — przeglądarkę: adresy
 * po kliknięciu, ciało wniosku i to, że w urządzeniu nic nie zostaje.
 *
 * Etap 1b (09.12.2026): do adresu dochodzą `odsylacz` (sam host strony,
 * z której klient przyszedł) i `wejscie` (ścieżka strony, na którą wszedł).
 * Skrypt strony jest kopią `paryWizyty` z pakietu — zgodność sprawdzamy na
 * pełnym iloczynie przypadków (zapytania × odsyłacze × ścieżki × hosty), bo
 * rozjazd kopii wychodzi tam, gdzie adres spotyka się z odsyłaczem. Kreator
 * zapisuje je w `zrodlo` jako `odsylacz` i `strona_wejscia`.
 */

const ZRODLO_JS = readFileSync('public/zrodlo.js', 'utf8');
const MIGRACJA = readFileSync('../../supabase/migrations/20261120100000_klikniecia_zrodlo_reklamy.sql', 'utf8');
// Migracje etapu 1b szukamy po końcówce nazwy: numer wersji zmienia się, gdy
// baza nada własny (plik jest wtedy przemianowywany).
const migracja = (nazwa) => {
  const pliki = readdirSync('../../supabase/migrations').filter((p) => p.endsWith(`_${nazwa}.sql`));
  expect(pliki, `dokładnie jedna migracja *_${nazwa}.sql`).toHaveLength(1);
  return readFileSync(`../../supabase/migrations/${pliki[0]}`, 'utf8');
};
const MIGRACJA_WIZYTY = migracja('klikniecia_wejscie_odsylacz');
const MIGRACJA_STRON = migracja('statystyki_zrodla_strony');
const GCLID = 'Cj0KCQiA_gclid-TEST_123';
const REKLAMA = `?gclid=${GCLID}&utm_source=ads&utm_medium=internet&utm_campaign=jesien26&utm_term=utratadochodu`;

/* ── Uruchomienie samodzielnego skryptu poza przeglądarką ───────────────── */

/**
 * Wykonuje public/zrodlo.js w osobnym kontekście z podstawionym `location`
 * i `document`. Zwraca API (window.UDZrodlo) i zarejestrowane nasłuchy.
 */
function skrypt(search, {
  origin = 'https://utratadochodu.pl', kontekst = {}, sciezka = '/', odsylacz = '', host, bezPixela,
} = {}) {
  const sluchacze = [];
  // Bez UD_TAGI skrypt bierze wbudowaną listę ścieżek bez Pixela; z nim — tę z okna (jak na stronie).
  const okno = bezPixela === undefined ? {} : { UD_TAGI: { bezPixela } };
  const ctx = {
    window: okno,
    location: {
      search, origin, href: `${origin}${sciezka}${search}`, pathname: sciezka, hostname: host ?? new URL(origin).hostname,
    },
    document: {
      baseURI: `${origin}/`,
      referrer: odsylacz,
      addEventListener: (typ, fn, przechwytywanie) => sluchacze.push({ typ, fn, przechwytywanie }),
    },
    URL,
    URLSearchParams,
  };
  // Deskryptory, nie rozwinięcie `...`: getter, który ma rzucić w skrypcie,
  // rzuciłby już tutaj, przy kopiowaniu.
  Object.defineProperties(ctx, Object.getOwnPropertyDescriptors(kontekst));
  vm.createContext(ctx);
  vm.runInContext(ZRODLO_JS, ctx);
  return { api: ctx.window.UDZrodlo, sluchacze, ctx };
}

/** Pary [klucz, wartość], które skrypt dokleił do odnośnika na /wniosek/. */
function doklejone(search, opcje = {}) {
  const origin = opcje.origin ?? 'https://utratadochodu.pl';
  const { api } = skrypt(search, opcje);
  return [...new URL(api.adres(`${origin}/wniosek/`)).searchParams];
}

/**
 * To samo co doklejone(), ale w jednym kontekście i ze skryptem skompilowanym raz —
 * do tabel na ponad sto tysięcy wierszy (nowy kontekst na wiersz liczyłby się minutami).
 * Skrypt jest funkcją wywołaną w miejscu i niczego nie zostawia w zakresie globalnym,
 * więc wystarczy podmienić `window`, `location` i `document`. Że to nie zmienia wyniku,
 * pilnuje test iloczynu: co kilkaset wierszy porównuje z doklejone().
 */
const SKRYPT = new vm.Script(ZRODLO_JS);
const WSPOLNY = vm.createContext({ URL, URLSearchParams });
function doklejoneSzybko(search, { origin, sciezka, odsylacz, host, bezPixela }) {
  WSPOLNY.window = bezPixela === undefined ? {} : { UD_TAGI: { bezPixela } };
  WSPOLNY.location = { search, origin, href: `${origin}${sciezka}${search}`, pathname: sciezka, hostname: host };
  WSPOLNY.document = { baseURI: `${origin}/`, referrer: odsylacz, addEventListener() {} };
  SKRYPT.runInContext(WSPOLNY);
  return [...new URL(WSPOLNY.window.UDZrodlo.adres(`${origin}/wniosek/`)).searchParams];
}

/** Domyślny kontekst atrapy: strona główna, bez odsyłacza, wbudowana lista ścieżek bez Pixela. */
const DOMYSLNY = { sciezka: '/', odsylacz: '', host: 'utratadochodu.pl', bezWejscia: BEZ_WEJSCIA };

/** Trudne wejścia — wspólne dla wszystkich kopii reguł. */
const TRUDNE = [
  '', '?', '?agent=0004', '?z=blog', '?fbclid=x&msclkid=y', '?UTM_SOURCE=ads', '?utm_id=1',
  REKLAMA,
  '?utm_source=ads&utm_medium=internet&utm_campaign=jesien26&utm_content=reklama&utm_term=utratadochodu'
    + '&gad_source=1&gad_campaignid=22334455667&gbraid=GB_1&wbraid=WB-2',
  '?gclid=abc', '?gclid=%3Cscript%3E', `?gclid=${'x'.repeat(200)}`, `?gclid=${'x'.repeat(201)}`,
  '?gclid=%20abc%20', '?gclid=a%20b', '?gclid=a.b', '?gclid=a%2Bb', '?gclid=abc&gclid=def', '?gclid=&gclid=abc',
  '?gclid=%3C&gclid=abc', '?gbraid=GB_1', '?wbraid=WB-2',
  '?gad_source=1', '?gad_source=1%202', '?gad_source=', `?gad_campaignid=${'9'.repeat(32)}`,
  `?gad_campaignid=${'9'.repeat(33)}`, '?gad_campaignid=123', "?gad_campaignid=1';--",
  `?utm_campaign=${'k'.repeat(100)}`, `?utm_campaign=${'k'.repeat(101)}`, '?utm_campaign=%20jesien26%20',
  '?utm_campaign=', '?utm_campaign=%20%20', '?utm_campaign=pierwsza&utm_campaign=druga',
  '?utm_source=a%09b', '?utm_source=a%0Ab', '?utm_source=a%7Fb', '?utm_source=a%00b', '?utm_source=a%1Fb',
  '?utm_source=a%C2%85b', '?utm_source=%EF%BB%BFads', '?utm_source=%E2%80%A9ads%E2%80%A8',
  '?utm_term=utrata+dochodu', '?utm_term=utrata%2Bdochodu', '?utm_content=%C5%BC%C3%B3%C5%82w%20%26%20s%C3%B3l',
  `?utm_campaign=${encodeURIComponent('ą'.repeat(100))}`, `?utm_campaign=${encodeURIComponent('😀'.repeat(50))}`,
  `?utm_campaign=${encodeURIComponent('😀'.repeat(51))}`, '?utm_source=%E0%A4%A', '?utm_source=%FF',
  // Kampania bez identyfikatora kliknięcia (np. wycięty przez Safari) — reguła „Google Ads" z panelu.
  '?utm_source=ads&utm_medium=internet&utm_campaign=UD_2026', '?utm_source=Google&utm_medium=CPC',
  '?utm_source=%20ads%20&utm_medium=paid%09', '?utm_source=ads&utm_medium=organic', '?utm_source=bing&utm_medium=cpc',
  '?utm_source=ads', '?utm_medium=cpc', `?utm_source=ads&utm_medium=${'c'.repeat(101)}`, '?utm_source=ads%0A&utm_medium=cpc',
  '?utm_source=adsx&utm_medium=cpc', '?utm_source=google&utm_medium=cpc&utm_source=bing',
  '?utm_source=<script>alert(1)</script>', '?utm_source=%22%3E%3Cimg%20src%3Dx%3E', '?utm_source=a#gclid=b',
  '?&&&=&=', '???gclid=abc', '?=gclid', '?gclid', '?__proto__=x&constructor=y&utm_source=ok',
  // Etap 1b: parametry wizyty — poprawne, na granicy, spoza wzorców, duplikaty.
  '?wejscie=%2Fblog%2Fx%2F&odsylacz=www.perplexity.ai', '?utm_source=chatgpt.com&wejscie=%2Fblog%2Fx%2F',
  '?gclid=abc&odsylacz=www.google.com&wejscie=%2F', '?odsylacz=WWW.Perplexity.AI&wejscie=%2FBlog%2FX%2F&utm_source=x',
  '?wejscie=%2F%2Fevil%2F&utm_source=x', '?wejscie=%2Fa.b&utm_source=x', '?wejscie=%2Fa%3Fb%3D1&utm_source=x', '?wejscie=blog&utm_source=x',
  `?wejscie=%2F${'a'.repeat(150)}&utm_source=x`, `?wejscie=%2F${'a'.repeat(151)}&utm_source=x`,
  `?odsylacz=${'a'.repeat(100)}`, `?odsylacz=${'a'.repeat(101)}&utm_source=x`, '?odsylacz=a%2Fb&utm_source=x', '?odsylacz=x.pl%3A8443&utm_source=x',
  '?odsylacz=https%3A%2F%2Fwww.perplexity.ai%2Fsearch%3Fq%3Dtajne&utm_source=x', '?odsylacz=&wejscie=&utm_source=x',
  '?odsylacz=zly%20host&odsylacz=dobry.pl&utm_source=x', '?wejscie=%2Fa%2F&wejscie=%2Fb%2F&utm_campaign=k',
  '?utm_source=%20ChatGPT.com%20&odsylacz=%20l.messenger.com%20&wejscie=%20%2Fblog%2Fx%2F%20',
];

/* ── CHECK-i z migracji jako funkcje JS (z tekstu pliku) ────────────────── */

function regulaZMigracji(wzor, opis) {
  const m = MIGRACJA.match(wzor);
  expect(m, `w migracji nie ma: ${opis}`).not.toBeNull();
  return m;
}

const checkUtm = (() => {
  const [, min, max] = regulaZMigracji(/char_length\(utm_campaign\) between (\d+) and (\d+)/, 'długość utm_campaign');
  regulaZMigracji(/utm_campaign = btrim\(utm_campaign\)/, 'utm_campaign bez odstępów na brzegach');
  const [, sterujace] = regulaZMigracji(/utm_campaign !~ '([^']+)'/, 'utm_campaign bez znaków sterujących');
  const zakazane = new RegExp(sterujace);
  // Postgres liczy znaki (punkty kodowe), btrim() bez drugiego argumentu zdejmuje tylko spacje.
  return (v) => [...v].length >= Number(min) && [...v].length <= Number(max)
    && v === v.replace(/^ +| +$/g, '') && !zakazane.test(v);
})();

const checkGad = (() => {
  const [, wzor] = regulaZMigracji(/gad_campaignid ~ '([^']+)'/, 'kształt gad_campaignid');
  return (v) => new RegExp(wzor).test(v);
})();

test.describe('jedna reguła w czterech miejscach', () => {
  test('skrypt strony dokleja dokładnie to, co pakiet uznaje za poprawne — na każdym trudnym wejściu', () => {
    let zKampania = 0;
    for (const search of TRUDNE) {
      // Atrapa: strona główna bez odsyłacza, czyli nowe wejście — do kampanii dochodzi `wejscie=/`.
      const pary = paryWizyty(search, DOMYSLNY);
      expect(doklejone(search), search).toEqual(pary);
      // Parametry kampanii jadą bez zmian (jak przed etapem 1b), parametry wizyty po nich.
      expect(pary.filter(([k]) => k !== 'odsylacz' && k !== 'wejscie'), search).toEqual(parametryZrodla(search));
      if (pary.length > 0) zKampania += 1;
    }
    expect(zKampania).toBeGreaterThan(40);
  });

  test('skrypt strony = paryWizyty z pakietu: wiersze wzorcowe (wynik policzony na papierze)', () => {
    for (const [opis, search, odsylacz, sciezka, host, bezWejscia, wynik] of WZORCOWE) {
      // Kreator nie podaje listy ścieżek bez Pixela (undefined); skryptowi odpowiada wtedy pusta lista w UD_TAGI.
      const pary = doklejone(search, { origin: `https://${host}`, sciezka, odsylacz, host, bezPixela: bezWejscia ?? [] });
      expect(pary, opis).toEqual(wynik);
    }
  });

  test('skrypt strony = paryWizyty z pakietu: pełny iloczyn zapytań, odsyłaczy, ścieżek i hostów', () => {
    // Rozjazd kopii wychodzi tam, gdzie adres spotyka się z odsyłaczem, ścieżką albo hostem —
    // dlatego wszystko ze wszystkim, a nie kilka wybranych wierszy.
    test.setTimeout(180_000);
    let ile = 0;
    let niepuste = 0;
    let zOsobnegoKontekstu = 0;
    const roznice = [];
    const tajne = /tajne|\/search|haslo|jan:/;
    for (const p of iloczyn()) {
      ile += 1;
      const oczekiwane = JSON.stringify(paryWizyty(p.search, p));
      const origin = `https://${p.host.toLowerCase()}`;
      // Trzy sposoby podania listy skryptowi: brak UD_TAGI (wbudowana kopia), UD_TAGI z listą, UD_TAGI z pustą.
      const warianty = p.bezWejscia === undefined ? [{ bezPixela: [] }] : [{ bezPixela: p.bezWejscia }, {}];
      for (const wariant of warianty) {
        const opcje = { origin, sciezka: p.sciezka, odsylacz: p.odsylacz, host: p.host, ...wariant };
        const pary = JSON.stringify(doklejoneSzybko(p.search, opcje));
        if (pary !== oczekiwane && roznice.length < 5) roznice.push({ ...p, wariant, skrypt: pary, pakiet: oczekiwane });
        // Co kilkaset wierszy to samo w świeżym kontekście: wspólny kontekst nie może zmieniać wyniku.
        if (ile % 397 === 0) {
          zOsobnegoKontekstu += 1;
          expect(JSON.stringify(doklejone(p.search, opcje)), JSON.stringify(p)).toBe(pary);
        }
      }
      if (oczekiwane !== '[]') niepuste += 1;
      // Pełny odsyłacz nie wychodzi poza funkcję: w adresie jest najwyżej jego host.
      if (!p.search.includes('tajne') && tajne.test(oczekiwane)) roznice.push({ ...p, wyciek: oczekiwane });
    }
    expect(roznice, 'skrypt strony i pakiet dają różne pary').toEqual([]);
    expect(ile).toBeGreaterThan(100_000);
    expect(niepuste, 'tabela bez par do niesienia nic nie sprawdza').toBeGreaterThan(30_000);
    expect(zOsobnegoKontekstu).toBeGreaterThan(300);
  });

  test('wbudowana lista ścieżek bez Pixela w skrypcie = TAGI.bezPixela', () => {
    const tagi = readFileSync('src/lib/analityka.ts', 'utf8').match(/bezPixela: \[([^\]]+)\]/);
    expect(tagi, 'TAGI.bezPixela w analityka.ts').not.toBeNull();
    const zTagow = [...tagi[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
    expect(zTagow).toEqual(BEZ_WEJSCIA);
    const wSkrypcie = ZRODLO_JS.match(/var BEZ_WEJSCIA = \[([^\]]+)\]/);
    expect(wSkrypcie, 'BEZ_WEJSCIA w public/zrodlo.js').not.toBeNull();
    expect([...wSkrypcie[1].matchAll(/'([^']+)'/g)].map((m) => m[1])).toEqual(zTagow);
    // I działa: te same ścieżki z UD_TAGI i bez niego nie dają `wejscie`.
    for (const sciezka of zTagow) {
      for (const opcje of [{}, { bezPixela: zTagow }]) {
        expect(doklejone('?utm_source=x', { sciezka, ...opcje }), sciezka).toEqual([['utm_source', 'x']]);
      }
      // UD_TAGI bez tablicy (zepsute) → wbudowana kopia, nie „bez listy".
      const { api } = skrypt('?utm_source=x', { sciezka, kontekst: { window: { UD_TAGI: { bezPixela: 'nie-tablica' } } } });
      expect(api.adres('https://utratadochodu.pl/o-nas/')).toBe('https://utratadochodu.pl/o-nas/?utm_source=x');
    }
  });

  test('funkcja /kup-online zapisuje platne, utm_campaign i gad_campaignid zgodnie z pakietem i regułą panelu', () => {
    // `platne` w liczniku = „Google Ads" w panelu (rodzajZrodla na tym, co
    // kreator wysłałby z tego adresu) — inaczej „z reklamy" na Niedokończonych
    // i „Google Ads" w Statystykach liczyłyby dwie różne rzeczy.
    let reklam = 0;
    for (const search of TRUDNE) {
      const pary = Object.fromEntries(parametryZrodla(search));
      const oczekiwane = { platne: rodzajZrodla(zrodloZAdresu(search, false)).klucz === 'ads' };
      if (oczekiwane.platne) reklam += 1;
      if (pary.utm_campaign !== undefined) oczekiwane.utm_campaign = pary.utm_campaign;
      if (pary.gad_campaignid !== undefined) oczekiwane.gad_campaignid = pary.gad_campaignid;
      expect(reklama(new URL(`https://utratadochodu.pl/kup-online${search}`).searchParams), search).toEqual(oczekiwane);
    }
    expect(reklam, 'tabela bez przypadków „z reklamy" nic nie sprawdza').toBeGreaterThan(10);
  });

  test('CHECK w migracji przepuszcza każdą wartość, którą zapisze funkcja, i nie jest pozorny', () => {
    for (const search of TRUDNE) {
      const wiersz = reklama(new URL(`https://utratadochodu.pl/kup-online${search}`).searchParams);
      if (wiersz.utm_campaign !== undefined) expect(checkUtm(wiersz.utm_campaign), search).toBe(true);
      if (wiersz.gad_campaignid !== undefined) expect(checkGad(wiersz.gad_campaignid), search).toBe(true);
    }
    // gad_campaignid: ten sam wzorzec w obie strony.
    for (const v of ['1', '22334455667', '9'.repeat(32), '9'.repeat(33), '', '1 2', "1';--", 'a_b-C', 'ą']) {
      expect(checkGad(v), v).toBe(wartoscZrodlaPoprawna('gad_campaignid', v));
    }
    // CHECK nie przepuszcza tego, czego funkcja nigdy nie zapisze.
    for (const zle of ['', ' a', 'a ', 'k'.repeat(101), 'a\tb', 'a\nb', 'a\u007Fb', 'a\u0001b']) {
      expect(checkUtm(zle), JSON.stringify(zle)).toBe(false);
    }
    // `platne` bez wartości domyślnej i z NULL-em: kliknięcia sprzed pomiaru to NULL, nie false
    // (false wyglądałoby w panelu jak „z reklamy: 0").
    expect(MIGRACJA).toMatch(/add column if not exists platne boolean,/);
    expect(MIGRACJA).not.toMatch(/platne boolean (not null|default)/);
    expect(MIGRACJA).toMatch(/add column if not exists utm_campaign text,/);
    expect(MIGRACJA).toMatch(/add column if not exists gad_campaignid text;/);
  });

  test('funkcja /kup-online zapisuje wejscie, odsylacz i utm_source zgodnie z pakietem; CHECK-i migracji 1b to ten sam wzorzec', () => {
    // CHECK-i z tekstu migracji jako predykaty JS.
    const wzor = (kolumna) => {
      const m = MIGRACJA_WIZYTY.match(new RegExp(`${kolumna} is null or \\(?${kolumna} ~ '([^']+)'`));
      expect(m, `w migracji 1b nie ma wzorca ${kolumna}`).not.toBeNull();
      return new RegExp(m[1]);
    };
    expect(MIGRACJA_WIZYTY).toContain("position('//' in wejscie) = 0");
    const checkWejscie = (v) => wzor('wejscie').test(v) && !v.includes('//');
    const checkOdsylacz = (v) => wzor('odsylacz').test(v);
    const [, min, max] = MIGRACJA_WIZYTY.match(/char_length\(utm_source\) between (\d+) and (\d+)/) ?? [];
    expect([min, max]).toEqual(['1', '100']);
    expect(MIGRACJA_WIZYTY).toContain('utm_source = btrim(utm_source)');
    const [, sterujace] = MIGRACJA_WIZYTY.match(/utm_source !~ '([^']+)'/) ?? [];
    expect(sterujace, 'ten sam zakres znaków sterujących co przy utm_campaign').toBe(MIGRACJA.match(/utm_campaign !~ '([^']+)'/)[1]);
    const checkUtmSource = (v) => [...v].length >= 1 && [...v].length <= 100 && v === v.replace(/^ +| +$/g, '') && !new RegExp(sterujace).test(v);

    // Funkcja = pakiet, na każdym trudnym zapytaniu; wszystko, co zapisze, przechodzi CHECK.
    let zapisanych = 0;
    for (const search of TRUDNE) {
      // Jak w teście reklama(): surowe zapytanie, bez przejścia przez URL (ten uciąłby wszystko po „#").
      const p = new URLSearchParams(search);
      const oczekiwane = {};
      const wejscie = wartoscWizyty('wejscie', p.get('wejscie'));
      const odsylacz = wartoscWizyty('odsylacz', p.get('odsylacz'));
      const utm = Object.fromEntries(parametryZrodla(search)).utm_source;
      if (wejscie !== null) oczekiwane.wejscie = wejscie;
      if (odsylacz !== null) oczekiwane.odsylacz = odsylacz;
      if (utm !== undefined) oczekiwane.utm_source = utm;
      const wiersz = wizyta(p);
      expect(wiersz, search).toEqual(oczekiwane);
      if (wiersz.wejscie !== undefined) expect(checkWejscie(wiersz.wejscie), search).toBe(true);
      if (wiersz.odsylacz !== undefined) expect(checkOdsylacz(wiersz.odsylacz), search).toBe(true);
      if (wiersz.utm_source !== undefined) expect(checkUtmSource(wiersz.utm_source), search).toBe(true);
      zapisanych += Object.keys(wiersz).length;
    }
    expect(zapisanych, 'tabela bez zapisywanych wartości nic nie sprawdza').toBeGreaterThan(40);
    for (const zle of [null, undefined, {}, { get() { throw new Error('x'); } }]) expect(wizyta(zle)).toEqual({});

    // Ten sam wzorzec w obie strony: wartość jest poprawna dla pakietu wtedy i tylko wtedy, gdy przyjmie ją CHECK.
    const sciezki = ['/', '/blog/x/', '/uk/wniosek/', '/a_b-c/1', `/${'a'.repeat(150)}`, `/${'a'.repeat(151)}`, '', 'blog/x/', '/A/', '//x/',
      '/a//b/', '/a.b', '/a?b=1', '/a#b', '/a b', '/ą/', '/a\n', 'javascript:alert(1)', 'https://utratadochodu.pl/'];
    for (const v of sciezki) expect(checkWejscie(v), JSON.stringify(v)).toBe(wartoscWizyty('wejscie', v) === v);
    const hosty = ['chatgpt.com', 'www.perplexity.ai', 'com.google.android.googlequicksearchbox', 'a', 'a'.repeat(100), 'a'.repeat(101), '',
      'WWW.x.pl', 'a/b', 'https://www.perplexity.ai/', 'a b', 'a_b.pl', '[::1]', 'x.pl:8443', 'ż.pl', 'a.pl\n'];
    for (const v of hosty) expect(checkOdsylacz(v), JSON.stringify(v)).toBe(wartoscWizyty('odsylacz', v) === v);

    // Statystyki wniosków walidują te same pola tym samym wzorcem, co do znaku (bez lower/btrim).
    for (const [pole, klucz] of [['odsylacz', 'odsylacz'], ['strona_wejscia', 'wejscie']]) {
      const m = MIGRACJA_STRON.match(new RegExp(`\\(k\\.z ->> '${pole}'\\) ~ '([^']+)'`));
      expect(m, `wzorzec ${pole} w migracji statystyk`).not.toBeNull();
      const zakaz = pole === 'strona_wejscia';
      if (zakaz) expect(MIGRACJA_STRON).toContain("position('//' in (k.z ->> 'strona_wejscia')) = 0");
      for (const v of klucz === 'wejscie' ? sciezki : hosty) {
        expect(new RegExp(m[1]).test(v) && !(zakaz && v.includes('//')), `${pole} ${JSON.stringify(v)}`).toBe(wartoscWizyty(klucz, v) === v);
      }
    }
    expect(MIGRACJA_STRON).not.toMatch(/lower\(btrim\(k\.z ->> '(odsylacz|strona_wejscia)'/);
  });

  test('migracja 1b: trzy kolumny bez wartości domyślnej, niczego nie usuwa, bez pełnego odsyłacza i danych urządzenia', () => {
    for (const kolumna of ['wejscie', 'odsylacz', 'utm_source']) {
      expect(MIGRACJA_WIZYTY).toMatch(new RegExp(`add column if not exists ${kolumna} text\\s+constraint ud_klikniecia_${kolumna}_ksztalt check`));
    }
    const polecenia = MIGRACJA_WIZYTY.replace(/--.*$/gm, '');
    expect(polecenia).not.toMatch(/\b(drop|delete|truncate|update)\b/i);
    expect(polecenia).not.toMatch(/add column[^;]*\b(gclid|gbraid|wbraid|ip|user_agent|referer|referrer|url|adres)\b/i);
    expect(polecenia).not.toMatch(/\bdefault\b(?! 20\b)/i);
    expect(MIGRACJA_WIZYTY).toContain('returns table (wejscie text, odsylacz text, utm_source text, platne boolean, klikniec int, grup_wszystkich int)');
    expect(MIGRACJA_WIZYTY).toMatch(/security invoker\s+set search_path = ''/);
    expect(MIGRACJA_WIZYTY).toContain('revoke all on function public.ud_klikniecia_wejscia(date, int) from public, anon, authenticated;');
    expect(MIGRACJA_WIZYTY).toContain('grant execute on function public.ud_klikniecia_wejscia(date, int) to service_role;');
    // Migracja statystyk: ta sama sygnatura i typ wyniku, bez usuwania funkcji.
    const statystyki = MIGRACJA_STRON.replace(/--.*$/gm, '');
    expect(statystyki).toContain('create or replace function public.ud_leady_statystyki_zrodla(');
    expect(statystyki).not.toMatch(/\bdrop\b/i);
    expect(statystyki).not.toMatch(/gclid|gbraid|wbraid/);
  });

  test('migracja: z_reklamy i zmierzonych na końcu widoku i wyniku funkcji, uprawnienia jak dotąd', () => {
    expect(MIGRACJA).toMatch(/count\(\*\)::int as klikniec,\s*\(count\(\*\) filter \(where platne\)\)::int as z_reklamy,\s*count\(platne\)::int as zmierzonych\s*from public\.ud_klikniecia/);
    expect(MIGRACJA).toContain('drop function if exists public.ud_klikniecia_tabela(date, int);');
    expect(MIGRACJA).toContain('returns table (tydzien date, zrodlo text, klikniec int, miejsc_wszystkich int, z_reklamy int, zmierzonych int)');
    expect(MIGRACJA).toMatch(/security invoker\s+set search_path = ''/);
    expect(MIGRACJA).toContain('revoke all on function public.ud_klikniecia_tabela(date, int) from public, anon, authenticated;');
    expect(MIGRACJA).toContain('grant execute on function public.ud_klikniecia_tabela(date, int) to service_role;');
    expect(MIGRACJA).toContain('with (security_invoker = true)');
    // Identyfikatora kliknięcia ani adresu IP w tabeli nie ma i nie będzie.
    expect(MIGRACJA).not.toMatch(/add column[^;]*\b(gclid|gbraid|wbraid|ip|user_agent)\b/i);
  });
});

/* ── Samodzielny skrypt: zachowanie bez przeglądarki ────────────────────── */

test.describe('public/zrodlo.js poza przeglądarką', () => {
  const STRONA = 'https://utratadochodu.pl';

  test('bez parametrów nie słucha kliknięć, a adres() oddaje wejście bez zmian', () => {
    for (const search of ['', '?agent=7', '?gclid=%3C']) {
      const { api, sluchacze } = skrypt(search);
      expect(sluchacze, search).toEqual([]);
      expect(api.adres('/wniosek/')).toBe('/wniosek/');
    }
  });

  test('etap 1b: sam obcy odsyłacz włącza niesienie; własny, pusty i nienazwany — nie', () => {
    // Obcy odsyłacz bez żadnych parametrów: nasłuchy są, do odnośnika idzie SAM host i bieżąca ścieżka.
    const obcy = skrypt('', { sciezka: '/blog/x/', odsylacz: PERPLEXITY });
    expect(obcy.sluchacze.map((s) => s.typ)).toEqual(['click', 'auxclick']);
    const adres = obcy.api.adres('/kalkulator/');
    expect(adres).toBe(`${STRONA}/kalkulator/?odsylacz=www.perplexity.ai&wejscie=%2Fblog%2Fx%2F`);
    expect(adres).not.toMatch(/tajne|search/);
    // Parametr, który odnośnik już ma, nie jest nadpisywany — także nowe.
    expect(obcy.api.adres('/wniosek/?wejscie=%2Finne%2F&odsylacz=x.pl')).toBe('/wniosek/?wejscie=%2Finne%2F&odsylacz=x.pl');
    expect(obcy.api.adres('/kup-online?z=wniosek')).toBe(`${STRONA}/kup-online?z=wniosek&odsylacz=www.perplexity.ai&wejscie=%2Fblog%2Fx%2F`);

    // Odsyłacz z naszego hosta, pusty albo taki, którego nie nazywamy: zero nasłuchów, adresy czyste.
    for (const odsylacz of ['', `${STRONA}/blog/x/`, 'https://www.utratadochodu.pl/', 'http://192.168.0.5/', 'http://intranet/',
      'nie-adres', 'about:blank', 'ios-app://544007664/x', 'javascript:alert(1)']) {
      const { api, sluchacze } = skrypt('', { sciezka: '/blog/x/', odsylacz });
      expect(sluchacze, odsylacz).toEqual([]);
      expect(api.adres('/wniosek/'), odsylacz).toBe('/wniosek/');
    }
    // Samo `wejscie` w adresie (bez kampanii i bez odsyłacza) też niczego nie włącza.
    for (const odsylacz of ['', `${STRONA}/blog/x/`]) {
      expect(skrypt('?wejscie=%2Fblog%2Fx%2F', { sciezka: '/kalkulator/', odsylacz }).sluchacze, odsylacz).toEqual([]);
    }
    // Cudze wartości w adresie otwartym bez odsyłacza (skopiowany link, zakładka) nie jadą dalej.
    expect(skrypt('?odsylacz=www.google.com&wejscie=%2Fblog%2Fx%2F', { sciezka: '/kalkulator/' }).sluchacze).toEqual([]);
    // W środku wizyty (odsyłacz własny) te same wartości jadą dalej bez zmian.
    expect(doklejone('?odsylacz=www.google.com&wejscie=%2Fblog%2Fx%2F', { sciezka: '/kalkulator/', odsylacz: `${STRONA}/blog/x/` }))
      .toEqual([['odsylacz', 'www.google.com'], ['wejscie', '/blog/x/']]);
  });

  test('z parametrami: click i auxclick w fazie przechwytywania', () => {
    const { sluchacze } = skrypt(REKLAMA);
    expect(sluchacze.map((s) => [s.typ, s.przechwytywanie])).toEqual([['click', true], ['auxclick', true]]);
  });

  test('adres(): co dekoruje, czego nie rusza', () => {
    const { api } = skrypt(REKLAMA);
    // Atrapa to strona główna bez odsyłacza — nowe wejście, więc za kampanią idzie `wejscie=/`.
    const dopisek = `gclid=${GCLID}&utm_source=ads&utm_medium=internet&utm_campaign=jesien26&utm_term=utratadochodu&wejscie=%2F`;
    expect(api.adres('/wniosek/')).toBe(`${STRONA}/wniosek/?${dopisek}`);
    expect(api.adres('/kup-online?z=blog')).toBe(`${STRONA}/kup-online?z=blog&${dopisek}`);
    // Parametry odnośnika zostają bajt w bajt, fragment też; istniejących nie nadpisujemy.
    expect(api.adres('/kalkulator/?dochod=12500&zawod=Lekarz%20rodzinny#odkladanie'))
      .toBe(`${STRONA}/kalkulator/?dochod=12500&zawod=Lekarz%20rodzinny&${dopisek}#odkladanie`);
    expect(api.adres('/wniosek/?agent=0004&utm_campaign=z-linku'))
      .toBe(`${STRONA}/wniosek/?agent=0004&utm_campaign=z-linku&gclid=${GCLID}&utm_source=ads&utm_medium=internet&utm_term=utratadochodu&wejscie=%2F`);
    expect(api.adres('/wniosek/?')).toBe(`${STRONA}/wniosek/?${dopisek}`);
    // Odnośnik, który ma już wszystko, zostaje jak był.
    expect(api.adres(`/wniosek/?${dopisek}`)).toBe(`/wniosek/?${dopisek}`);

    for (const nietykalny of [
      'https://example.com/wniosek/', 'http://utratadochodu.pl/wniosek/', '//example.com/x', 'mailto:info@utratadochodu.pl',
      'tel:+48504400901', 'javascript:void(0)', 'data:text/html,x', '#', '#odkladanie', '  #kotwica',
      '/owu/leadenhall-utrata-dochodu.pdf', '/owu/', '/media/a-cover-800.webp', '/pobierz/12',
      '/podziekowanie/', '/podziekowanie', '/index.md', '/wniosek/index.md', '/llms.txt', '/blog/rss.xml',
      '/sitemap-index.xml', '/owu-adresy.json', '/og-domyslny.jpg', '/favicon.svg', '/zrodlo.js', '/plik.ZIP',
      '', 'http://[::1', 123, null, undefined,
    ]) {
      expect(api.adres(nietykalny), String(nietykalny)).toBe(nietykalny);
    }
  });

  test('obsługa kliknięcia: dekoruje <a href>, pomija download, prawy przycisk i dziwne cele — bez wyjątku', () => {
    const { sluchacze } = skrypt(REKLAMA);
    const [klik, aux] = [sluchacze[0].fn, sluchacze[1].fn];
    const odnosnik = (href, { download = false } = {}) => {
      const a = {
        nodeType: 1, href,
        hasAttribute: (n) => n === 'download' && download,
        getAttribute: () => a.href,
        setAttribute: (n, v) => { if (n === 'href') a.href = v; },
      };
      return a;
    };
    const cel = (a) => ({ nodeType: 1, closest: (s) => (s === 'a[href]' ? a : null) });

    const zwykly = odnosnik('/wniosek/');
    klik({ target: cel(zwykly) });
    expect(zwykly.href).toContain(`gclid=${GCLID}`);

    // Kliknięty węzeł tekstowy — liczy się jego rodzic.
    const wTekscie = odnosnik('/kalkulator/');
    klik({ target: { nodeType: 3, parentElement: cel(wTekscie) } });
    expect(wTekscie.href).toContain('utm_campaign=jesien26');

    const doPobrania = odnosnik('/wniosek/', { download: true });
    klik({ target: cel(doPobrania) });
    expect(doPobrania.href).toBe('/wniosek/');

    const srodkowy = odnosnik('/wniosek/');
    aux({ button: 1, target: cel(srodkowy) });
    expect(srodkowy.href).toContain('utm_source=ads');

    const prawy = odnosnik('/wniosek/');
    aux({ button: 2, target: cel(prawy) });
    expect(prawy.href, 'prawy przycisk („Kopiuj adres linku") nie może wynosić gclid').toBe('/wniosek/');

    for (const dziwne of [
      undefined, null, {}, { target: null }, { target: { nodeType: 3, parentElement: null } },
      { target: { nodeType: 9 } }, { target: { nodeType: 1, closest: () => { throw new Error('x'); } } },
      { target: cel(odnosnik('http://[::1')) }, { target: cel({ nodeType: 1, hasAttribute: () => { throw new Error('y'); } }) },
    ]) {
      expect(() => klik(dziwne)).not.toThrow();
      expect(() => aux(dziwne)).not.toThrow();
    }
  });

  test('wrogie środowisko: skrypt nigdy nie rzuca, a window.UDZrodlo zawsze jest', () => {
    const wrogie = {
      'brak URL i URLSearchParams': { URL: undefined, URLSearchParams: undefined },
      'location rzuca': { get location() { throw new Error('zablokowane'); } },
      'addEventListener rzuca': { document: { baseURI: 'https://utratadochodu.pl/', addEventListener() { throw new Error('x'); } } },
      'brak document': { document: undefined },
      'search nie jest tekstem': { location: { search: 42, origin: 'https://utratadochodu.pl' } },
    };
    for (const [nazwa, kontekst] of Object.entries(wrogie)) {
      let wynik;
      expect(() => { wynik = skrypt(REKLAMA, { kontekst }); }, nazwa).not.toThrow();
      expect(typeof wynik.api?.adres, nazwa).toBe('function');
      expect(() => wynik.api.adres('/wniosek/'), nazwa).not.toThrow();
    }
    // Etap 1b: nowe odczyty (odsyłacz, ścieżka, host, UD_TAGI). Każdy może być zablokowany albo
    // śmieciem — skrypt nie rzuca, a parametry kampanii jadą dalej.
    const lokalizacja = (nadpisz) => ({
      search: '?utm_source=x', origin: 'https://utratadochodu.pl', href: 'https://utratadochodu.pl/blog/x/?utm_source=x',
      pathname: '/blog/x/', hostname: 'utratadochodu.pl', ...nadpisz,
    });
    const dokument = (opis) => Object.defineProperties({
      baseURI: 'https://utratadochodu.pl/', addEventListener() {},
    }, { referrer: opis });
    const rzuca = { get() { throw new Error('zablokowane'); } };
    const wrogieWizyty = {
      // Odsyłacz nie do odczytania = brak odsyłacza, czyli nowe wejście: ścieżka atrapy to „/".
      'document.referrer rzuca': [{ document: dokument(rzuca) }, 'utm_source=x&wejscie=%2F'],
      'document.referrer nie jest tekstem': [{ document: dokument({ value: 42 }) }, 'utm_source=x&wejscie=%2F'],
      'document.referrer to obiekt': [{ document: dokument({ value: { toString() { throw new Error('x'); } } }) }, 'utm_source=x&wejscie=%2F'],
      'location.pathname rzuca': [{ location: Object.defineProperty(lokalizacja(), 'pathname', rzuca) }, 'utm_source=x'],
      'location.pathname nie jest tekstem': [{ location: lokalizacja({ pathname: 42 }) }, 'utm_source=x'],
      'location.hostname rzuca': [{ location: Object.defineProperty(lokalizacja(), 'hostname', rzuca) }, 'utm_source=x'],
      'location.hostname pusty': [{ location: lokalizacja({ hostname: '' }) }, 'utm_source=x'],
      'location.hostname nie jest tekstem': [{ location: lokalizacja({ hostname: 42 }) }, 'utm_source=x'],
      'UD_TAGI rzuca': [{ window: Object.defineProperty({}, 'UD_TAGI', rzuca) }, 'utm_source=x&wejscie=%2F'],
      'UD_TAGI.bezPixela rzuca': [{ window: { UD_TAGI: Object.defineProperty({}, 'bezPixela', rzuca) } }, 'utm_source=x&wejscie=%2F'],
      'UD_TAGI.bezPixela ze śmieciami': [{ window: { UD_TAGI: { bezPixela: [null, 5, {}, '', '/nie-ta/'] } } }, 'utm_source=x&wejscie=%2F'],
    };
    for (const [nazwa, [kontekst, oczekiwane]] of Object.entries(wrogieWizyty)) {
      let wynik;
      expect(() => { wynik = skrypt('?utm_source=x', { kontekst, odsylacz: PERPLEXITY }); }, nazwa).not.toThrow();
      expect(typeof wynik.api?.adres, nazwa).toBe('function');
      const adres = wynik.api.adres('https://utratadochodu.pl/wniosek/');
      // Odsyłacz z atrapy jest obcy tam, gdzie da się go odczytać — wtedy dochodzi `odsylacz`.
      const bezOdsylacza = new URL(adres).searchParams;
      bezOdsylacza.delete('odsylacz');
      expect(bezOdsylacza.toString(), nazwa).toBe(oczekiwane);
      expect(adres, nazwa).not.toMatch(/tajne|search/);
    }
    // Zamrożone okno: przypisanie UDZrodlo rzuciłoby w trybie ścisłym.
    expect(() => skrypt(REKLAMA, { kontekst: { window: Object.freeze({}) } })).not.toThrow();
  });

  test('skrypt niczego nie zapisuje w urządzeniu i jest w ES5 (błąd składni byłby nie do złapania)', () => {
    const kod = ZRODLO_JS.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"\\])\/\/.*$/gm, '$1');
    expect(kod).not.toMatch(/localStorage|sessionStorage|indexedDB|document\.cookie|cookieStore/);
    // Składnia sprawdzana parserem w trybie ES5, nie wzorcem: wzorzec przepuszczał
    // `?.`, `??`, metody skrócone, spread, destrukturyzację, parametry domyślne
    // i for…of — a SyntaxError w starej przeglądarce to okno awarii na każdej stronie.
    expect(() => acorn.parse(ZRODLO_JS, { ecmaVersion: 5, sourceType: 'script' })).not.toThrow();
    // Strażnik nie jest pozorny: każda z tych konstrukcji w ES5 się nie parsuje.
    for (const nowsze of ['a?.b', 'a ?? b', 'var o = { f(x) {} };', 'f(...a);', 'var [a] = b;', 'function f(a = 1) {}',
      'for (var x of y) {}', 'var f = () => 1;', 'let a = 1;', 'const a = 1;', 'class A {}', 'var s = `x`;']) {
      expect(() => acorn.parse(nowsze, { ecmaVersion: 5, sourceType: 'script' }), nowsze).toThrow();
    }
    expect(kod.trim().startsWith('(function () {')).toBe(true);
  });

  test('żaden odnośnik do naszej domeny nie ma rel=noreferrer ani adresu http:// (zgubiłby źródło wizyty)', () => {
    // noreferrer zeruje document.referrer następnej strony, a http:// ma inne pochodzenie niż strona
    // (skrypt takiego odnośnika nie dekoruje). Skan całego builda, nie tylko wpisów.
    const pliki = [];
    const zbierz = (katalog) => {
      for (const w of readdirSync(katalog, { withFileTypes: true })) {
        if (w.isDirectory()) zbierz(`${katalog}/${w.name}`);
        else if (w.name.endsWith('.html')) pliki.push(`${katalog}/${w.name}`);
      }
    };
    zbierz('dist');
    expect(pliki.length).toBeGreaterThan(200);
    const nasz = /^(?:https?:)?\/\/(?:www\.)?utratadochodu\.pl(?=[/?#]|$)/i;
    const zle = [];
    let wlasnych = 0;
    for (const plik of pliki) {
      for (const [a] of readFileSync(plik, 'utf8').matchAll(/<a\s[^>]*>/g)) {
        const href = a.match(/\shref="([^"]*)"/)?.[1];
        if (href === undefined) continue;
        const wlasny = nasz.test(href) || /^\/(?!\/)/.test(href);
        if (!wlasny) continue;
        wlasnych += 1;
        if (/\srel="[^"]*\bnoreferrer\b/i.test(a) || /^http:/i.test(href)) zle.push(`${plik}: ${a}`);
      }
    }
    expect(wlasnych, 'skan nie znalazł odnośników wewnętrznych — test jest pozorny').toBeGreaterThan(5000);
    expect(zle).toEqual([]);
    // Wpis, od którego się zaczęło: trzy odnośniki z treści są względne, w nowej karcie, bez noreferrer.
    const wpis = readFileSync(`dist/blog/${WPIS_Z_ODNOSNIKIEM}/index.html`, 'utf8');
    const zTresci = [...wpis.matchAll(/<a\s[^>]*target="_blank"[^>]*>/g)].map((m) => m[0]).filter((a) => /\shref="\/"/.test(a));
    expect(zTresci).toHaveLength(3);
    for (const a of zTresci) expect(a).toMatch(/\srel="noopener nofollow"/);
    // Odnośniki wychodzące w nowej karcie dalej mają noopener (i noreferrer, gdy redakcja nie podała rel).
    const obce = [...readFileSync(`dist/blog/${WPIS_Z_ODNOSNIKIEM}/index.html`, 'utf8').matchAll(/<a\s[^>]*target="_blank"[^>]*>/g)]
      .map((m) => m[0]).filter((a) => /\shref="https?:\/\/(?!(?:www\.)?utratadochodu\.pl)/.test(a));
    for (const a of obce) expect(a, a).toMatch(/\srel="[^"]*\bnoopener\b/);
  });

  test('ładuje go każda strona, zaraz po zgody.js, z defer; statyk poza funkcjami', () => {
    const html = readFileSync('dist/index.html', 'utf8');
    expect(html).toMatch(/<script src="\/zgody\.js"><\/script><script src="\/zrodlo\.js" defer><\/script>/);
    for (const strona of ['wniosek/index.html', 'kalkulator/index.html', 'blog/index.html', '404.html']) {
      expect(readFileSync(`dist/${strona}`, 'utf8'), strona).toContain('<script src="/zrodlo.js" defer></script>');
      // <meta charset> nadal w pierwszym kilobajcie.
      const bajty = readFileSync(`dist/${strona}`);
      expect(bajty.indexOf('<meta charset'), strona).toBeGreaterThanOrEqual(0);
      expect(bajty.indexOf('<meta charset'), strona).toBeLessThan(1024);
    }
    expect(readFileSync('dist/zrodlo.js', 'utf8')).toBe(ZRODLO_JS);
    expect(JSON.parse(readFileSync('public/_routes.json', 'utf8')).exclude).toContain('/zrodlo.js');
    // CSP: skrypty z 'self' — zrodlo.js nie potrzebuje żadnego nowego hosta.
    expect(readFileSync('public/_headers', 'utf8')).toMatch(/script-src 'self'/);
  });
});

/* ── Przeglądarka ───────────────────────────────────────────────────────── */

const ATRAPA_TURNSTILE = 'window.turnstile={render:function(){return "w1"},getResponse:function(){return "token-testowy"},'
  + 'reset:function(){},remove:function(){}};window.onloadTurnstileCallback&&window.onloadTurnstileCallback();';
const ID_SZKICU = '22222222-2222-4222-8222-222222222222';
const PESEL = '90010112349';
/** Wpis, w którego treści redakcja wstawiła odnośniki do naszej domeny (http://, nowa karta, rel=noreferrer). */
const WPIS_Z_ODNOSNIKIEM = 'chron-swoj-dochod-niezaleznie-od-losu-poznaj-utratadochodupl';
/** Ścieżka najnowszego wpisu bloga — strona, na którą trafia się z odpowiedzi asystenta. */
const WPIS = `/blog/${JSON.parse(readFileSync('src/dane/artykuly.json', 'utf8')).artykuly[0].slug}/`;

/**
 * Wspólne atrapy: Turnstile przez page.route (nie addInitScript — CLAUDE.md),
 * tagi Google i Meta jako puste skrypty (nic nie wychodzi z sandboksa), szkic
 * odpowiada jak funkcja, /kup-online (funkcja Pages, serwer testowy jej nie ma)
 * — zwykłą stroną. Zbiera błędy skryptów strony.
 */
async function przygotuj(page) {
  const bledy = [];
  page.on('pageerror', (e) => bledy.push(String(e?.stack ?? e)));
  const ctx = page.context();
  await ctx.route('https://challenges.cloudflare.com/turnstile/v0/api.js*', (r) => r.fulfill({
    contentType: 'application/javascript', body: ATRAPA_TURNSTILE,
  }));
  await ctx.route(/googletagmanager\.com|google-analytics\.com|connect\.facebook\.net|doubleclick\.net|googleadservices\.com/,
    (r) => r.fulfill({ contentType: 'application/javascript', body: '' }));
  const szkice = [];
  await ctx.route('**/functions/v1/wniosek-szkic', async (r) => {
    szkice.push(r.request().postDataJSON());
    await r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ status: 'success', id: ID_SZKICU }) });
  });
  const kupOnline = [];
  await ctx.route(/\/kup-online(\?|$)/, async (r) => {
    kupOnline.push(r.request().url());
    await r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: '<!doctype html><title>kup</title>' });
  });
  return { bledy, szkice, kupOnline };
}

/** Na koniec: żadnego błędu skryptu i żadnego okienka awarii. */
async function bezAwarii(page, bledy) {
  expect(bledy, 'błąd skryptu na stronie (awaria.js pokazałby okienko)').toEqual([]);
  expect(await page.locator('#ud-awaria').count()).toBe(0);
}

/** Wstawia na górę strony odnośniki testowe, ponad banerem zgód. */
async function wstaw(page, odnosniki) {
  await page.evaluate((lista) => {
    const box = document.createElement('div');
    box.id = 'test-linki';
    box.style.cssText = 'position:fixed;top:0;left:0;z-index:2147483600;background:#fff;display:flex;flex-wrap:wrap;gap:8px;padding:8px';
    for (const [id, href, atrybuty] of lista) {
      const a = document.createElement('a');
      a.id = id;
      if (href !== null) a.setAttribute('href', href);
      for (const [k, v] of Object.entries(atrybuty ?? {})) a.setAttribute(k, v);
      a.textContent = id;
      box.appendChild(a);
    }
    document.body.prepend(box);
  }, odnosniki);
}

const parametry = (adres) => Object.fromEntries(new URL(adres).searchParams);

test.describe('w przeglądarce', () => {
  test('wejście z reklamy → klik w „Policz składkę” w nagłówku → /wniosek/ niesie parametry', async ({ page }) => {
    const { bledy } = await przygotuj(page);
    await page.goto(`/${REKLAMA}`);
    await page.locator('header a[href="/wniosek/"]').click();
    await page.waitForURL('**/wniosek/**');
    // Wejście bez odsyłacza na stronę główną: do kampanii dochodzi strona wejścia.
    expect(parametry(page.url())).toEqual({
      gclid: GCLID, utm_source: 'ads', utm_medium: 'internet', utm_campaign: 'jesien26', utm_term: 'utratadochodu', wejscie: '/',
    });
    // I dalej: z wniosku na kalkulator parametry jadą kolejny raz — strona wejścia zostaje ta pierwsza.
    await page.locator('header a[href="/kalkulator/"]').first().click();
    await page.waitForURL('**/kalkulator/**');
    expect(parametry(page.url())).toEqual({
      gclid: GCLID, utm_source: 'ads', utm_medium: 'internet', utm_campaign: 'jesien26', utm_term: 'utratadochodu', wejscie: '/',
    });
    await bezAwarii(page, bledy);
  });

  test('odnośnik dodany po wczytaniu (jak z wyspy Svelte): dekorowany, ?dochod= i #fragment zostają', async ({ page }) => {
    const { bledy } = await przygotuj(page);
    await page.goto(`/o-nas/${REKLAMA}`);
    // Nic nie przepisuje DOM-u przy wczytaniu: odnośniki strony są czyste.
    const zParametrami = await page.evaluate(() => [...document.querySelectorAll('a[href]')]
      .filter((a) => /gclid|utm_|wejscie|odsylacz/.test(a.getAttribute('href'))).length);
    expect(zParametrami).toBe(0);

    await wstaw(page, [['pozniej', '/kalkulator/?dochod=12500#odkladanie']]);
    await page.click('#pozniej');
    await page.waitForURL('**/kalkulator/**');
    const u = new URL(page.url());
    expect(u.hash).toBe('#odkladanie');
    expect(u.searchParams.get('dochod')).toBe('12500');
    expect(u.searchParams.get('gclid')).toBe(GCLID);
    expect(u.searchParams.get('wejscie')).toBe('/o-nas/');
    expect(u.search.startsWith('?dochod=12500&')).toBe(true);
    await bezAwarii(page, bledy);
  });

  test('?agent= i parametr, który odnośnik już ma, nie są nadpisywane', async ({ page }) => {
    const { bledy } = await przygotuj(page);
    await page.goto(`/${REKLAMA}`);
    await wstaw(page, [['agent', '/wniosek/?agent=0004&utm_campaign=z-linku']]);
    await page.click('#agent');
    await page.waitForURL('**/wniosek/**');
    const p = new URL(page.url()).searchParams;
    expect(p.get('agent')).toBe('0004');
    expect(p.getAll('utm_campaign')).toEqual(['z-linku']);
    expect(p.get('gclid')).toBe(GCLID);
    expect(p.get('utm_source')).toBe('ads');
    await bezAwarii(page, bledy);
  });

  test('niepoprawna wartość odpada, poprawne jadą dalej', async ({ page }) => {
    const { bledy } = await przygotuj(page);
    await page.goto(`/?gclid=%3Cscript%3E&utm_campaign=${'k'.repeat(101)}&utm_source=ads&gbraid=GB_1&utm_medium=a%09b`);
    await page.locator('header a[href="/wniosek/"]').click();
    await page.waitForURL('**/wniosek/**');
    expect(parametry(page.url())).toEqual({ gbraid: 'GB_1', utm_source: 'ads', wejscie: '/' });
    await bezAwarii(page, bledy);
  });

  test('obce, mailto:, tel:, #, /owu/…pdf, /index.md, download i /podziekowanie/ zostają nietknięte', async ({ page }) => {
    const { bledy } = await przygotuj(page);
    await page.goto(`/o-nas/${REKLAMA}`);
    const nietykalne = [
      ['obcy', 'https://example.com/wniosek/'], ['mail', 'mailto:info@utratadochodu.pl'], ['tel', 'tel:+48504400901'],
      ['kotwica', '#tresc'], ['owu', '/owu/leadenhall-utrata-dochodu.pdf'], ['md', '/index.md'],
      ['pobierz', '/wniosek/', { download: '' }], ['dzieki', '/podziekowanie/'], ['media', '/media/x-cover-800.webp'],
      ['zly', 'http://[::1'],
    ];
    await wstaw(page, [...nietykalne, ['kontrolny', '/wniosek/']]);
    // Każde kliknięcie zatrzymujemy na samym odnośniku: skrypt (faza przechwytywania
    // na document) zdąży zadziałać, a strona zostaje.
    await page.evaluate(() => document.querySelectorAll('#test-linki a')
      .forEach((a) => a.addEventListener('click', (e) => e.preventDefault())));
    for (const [id, href] of nietykalne) {
      await page.click(`#${id}`);
      expect(await page.getAttribute(`#${id}`, 'href'), id).toBe(href);
    }
    await page.click('#kontrolny');
    expect(await page.getAttribute('#kontrolny', 'href'), 'odnośnik kontrolny nie został udekorowany — test jest pozorny')
      .toContain(`gclid=${GCLID}`);
    await bezAwarii(page, bledy);
  });

  test('środkowy przycisk (auxclick) dekoruje i nowa karta dostaje parametry; prawy — nie', async ({ page, context }) => {
    const { bledy } = await przygotuj(page);
    await page.goto(`/o-nas/${REKLAMA}`);
    await wstaw(page, [['srodkowy', '/kalkulator/'], ['prawy', '/wniosek/']]);
    const [karta] = await Promise.all([
      context.waitForEvent('page'),
      page.click('#srodkowy', { button: 'middle' }),
    ]);
    await karta.waitForLoadState('domcontentloaded');
    expect(new URL(karta.url()).pathname).toBe('/kalkulator/');
    expect(parametry(karta.url())).toMatchObject({ gclid: GCLID, utm_campaign: 'jesien26' });
    await karta.close();

    await page.click('#prawy', { button: 'right' });
    expect(await page.getAttribute('#prawy', 'href')).toBe('/wniosek/');
    await bezAwarii(page, bledy);
  });

  test('odnośnik /kup-online w nowej karcie dostaje parametry (funkcja zapisze z nich „z reklamy”)', async ({ page, context }) => {
    const { bledy, kupOnline } = await przygotuj(page);
    await page.goto(`/wniosek/${REKLAMA}&gad_campaignid=123`);
    await wstaw(page, [['kup', '/kup-online?z=test', { target: '_blank', rel: 'noopener nofollow' }]]);
    const [karta] = await Promise.all([context.waitForEvent('page'), page.click('#kup')]);
    await karta.waitForLoadState('domcontentloaded');
    expect(kupOnline).toHaveLength(1);
    const p = parametry(kupOnline[0]);
    expect(p).toMatchObject({ z: 'test', gclid: GCLID, utm_campaign: 'jesien26', gad_campaignid: '123' });
    expect(kupOnline[0].indexOf('z=test')).toBeLessThan(kupOnline[0].indexOf('gclid='));
    // Wejście wprost na /wniosek/ (ścieżka bez Pixela): skrypt nie wpisuje jej do adresu jako strony wejścia.
    expect(p).not.toHaveProperty('wejscie');
    await bezAwarii(page, bledy);
  });

  test('etap 1b: wejście z Perplexity na wpis bloga → odnośniki niosą SAM host odsyłacza i stronę wejścia', async ({ page, context }) => {
    const { bledy, kupOnline } = await przygotuj(page);
    await page.goto(WPIS, { referer: PERPLEXITY });
    // Warunek wstępny: przeglądarka naprawdę podała stronie pełny adres z zapytaniem — inaczej test nic nie mówi.
    expect(await page.evaluate(() => document.referrer)).toContain('tajne');
    // Nic nie przepisuje DOM-u przy wczytaniu i nic nie trafia do urządzenia.
    expect(await page.evaluate(() => [...document.querySelectorAll('a[href]')]
      .filter((a) => /wejscie|odsylacz|perplexity/.test(a.getAttribute('href'))).length)).toBe(0);

    await wstaw(page, [['kup', '/kup-online?z=blog', { target: '_blank', rel: 'noopener nofollow' }]]);
    const [karta] = await Promise.all([context.waitForEvent('page'), page.click('#kup')]);
    await karta.waitForLoadState('domcontentloaded');
    await karta.close();
    expect(kupOnline).toHaveLength(1);
    expect(parametry(kupOnline[0])).toEqual({ z: 'blog', odsylacz: 'www.perplexity.ai', wejscie: WPIS });
    expect(kupOnline[0]).not.toMatch(/tajne|search/);

    await page.locator('header a[href="/kalkulator/"]').first().click();
    await page.waitForURL('**/kalkulator/**');
    expect(parametry(page.url())).toEqual({ odsylacz: 'www.perplexity.ai', wejscie: WPIS });
    // Druga strona wizyty: odsyłacz jest już nasz, wartości jadą z adresu bez zmian.
    await page.locator('header a[href="/wniosek/"]').click();
    await page.waitForURL('**/wniosek/**');
    expect(parametry(page.url())).toEqual({ odsylacz: 'www.perplexity.ai', wejscie: WPIS });
    expect(page.url()).not.toMatch(/tajne|search/);
    // Odświeżenie i „wstecz" niczego nie zmieniają (przeglądarka zachowuje odsyłacz strony).
    await page.reload();
    await page.locator('header a[href="/kalkulator/"]').first().click();
    await page.waitForURL('**/kalkulator/**');
    expect(parametry(page.url())).toEqual({ odsylacz: 'www.perplexity.ai', wejscie: WPIS });

    const [lokalne, sesyjne] = await page.evaluate(() => [Object.keys(localStorage), Object.keys(sessionStorage)]);
    expect(lokalne.filter((k) => k !== 'ud_zgody')).toEqual([]);
    expect(sesyjne).toEqual([]);
    expect(await context.cookies()).toEqual([]);
    await bezAwarii(page, bledy);
  });

  test('etap 1b: odnośnik do własnej domeny w treści wpisu (nowa karta) nie gubi źródła wizyty', async ({ page, context }) => {
    // Edytor CMS-a wstawia własne odnośniki jako http://utratadochodu.pl z target=_blank i rel=noreferrer.
    // normalizuj() robi z nich adres względny bez noreferrer — inaczej nowa karta ma pusty odsyłacz,
    // środek wizyty wygląda jak nowe wejście i klient z odpowiedzi asystenta gubi stronę wejścia.
    const { bledy } = await przygotuj(page);
    const sciezka = `/blog/${WPIS_Z_ODNOSNIKIEM}/`;
    await page.goto(`${sciezka}?utm_source=chatgpt.com`, { referer: PERPLEXITY });
    const odnosnik = page.locator('main article a[target="_blank"][href="/"]').first();
    await expect(odnosnik, 'wpis nie ma już odnośnika do strony głównej w nowej karcie — wybierz inny wpis').toHaveCount(1);
    expect(await odnosnik.getAttribute('rel')).not.toMatch(/noreferrer/);
    const [karta] = await Promise.all([context.waitForEvent('page'), odnosnik.click()]);
    await karta.waitForLoadState('domcontentloaded');
    expect(new URL(karta.url()).pathname).toBe('/');
    expect(parametry(karta.url())).toEqual({ utm_source: 'chatgpt.com', odsylacz: 'www.perplexity.ai', wejscie: sciezka });
    // Nowa karta wie, że przyszła z naszej strony — i niesie źródło dalej bez zmian.
    expect(await karta.evaluate(() => new URL(document.referrer).hostname === location.hostname)).toBe(true);
    await karta.locator('header a[href="/kalkulator/"]').first().click();
    await karta.waitForURL('**/kalkulator/**');
    expect(parametry(karta.url())).toEqual({ utm_source: 'chatgpt.com', odsylacz: 'www.perplexity.ai', wejscie: sciezka });
    await karta.close();
    await bezAwarii(page, bledy);
  });

  test('etap 1b: wizyta bez parametrów i z odsyłaczem z naszej strony — adresy zostają czyste', async ({ page }) => {
    const { bledy } = await przygotuj(page);
    await page.goto('/');
    await page.locator('header a[href="/kalkulator/"]').first().click();
    await page.waitForURL('**/kalkulator/');
    expect(new URL(page.url()).search).toBe('');
    expect(await page.evaluate(() => new URL(document.referrer).hostname === location.hostname)).toBe(true);
    await page.locator('header a[href="/wniosek/"]').click();
    await page.waitForURL('**/wniosek/');
    expect(new URL(page.url()).search).toBe('');
    // Wejście z naszej własnej domeny (odsyłacz = ten sam host) niczego nie zaczyna.
    await page.goto(WPIS, { referer: `${new URL(page.url()).origin}/o-nas/?q=tajne` });
    await page.locator('header a[href="/wniosek/"]').click();
    await page.waitForURL('**/wniosek/');
    expect(new URL(page.url()).search).toBe('');
    await bezAwarii(page, bledy);
  });

  test('etap 1b: skopiowany adres otwarty bez odsyłacza nie niesie cudzej strony wejścia ani odsyłacza', async ({ page }) => {
    const { bledy } = await przygotuj(page);
    // Sam odsyłacz i strona wejścia z cudzej wizyty: nic nie jedzie dalej.
    await page.goto('/kalkulator/?odsylacz=www.google.com&wejscie=%2Fblog%2Fcudzy%2F');
    await page.locator('header a[href="/wniosek/"]').click();
    await page.waitForURL('**/wniosek/');
    expect(new URL(page.url()).search).toBe('');
    // Z kampanią: kampania jedzie, a strona wejścia i odsyłacz liczą się od nowa (tu: brak odsyłacza).
    await page.goto('/kalkulator/?utm_source=chatgpt.com&odsylacz=www.google.com&wejscie=%2Fblog%2Fcudzy%2F');
    await page.locator('header a[href="/wniosek/"]').click();
    await page.waitForURL('**/wniosek/**');
    expect(parametry(page.url())).toEqual({ utm_source: 'chatgpt.com', wejscie: '/kalkulator/' });
    await bezAwarii(page, bledy);
  });

  test('etap 1b: wejście z odsyłaczem na /wniosek/ → dalej jedzie odsyłacz, strony wejścia skrypt nie wpisuje', async ({ page }) => {
    const { bledy } = await przygotuj(page);
    await page.goto('/wniosek/', { referer: PERPLEXITY });
    expect(await page.evaluate(() => document.referrer)).toContain('tajne');
    await page.locator('header a[href="/kalkulator/"]').first().click();
    await page.waitForURL('**/kalkulator/**');
    // Adres strony z ankietą medyczną nie trafia do adresów kolejnych stron (tam działa Pixel).
    expect(parametry(page.url())).toEqual({ odsylacz: 'www.perplexity.ai' });
    await bezAwarii(page, bledy);
  });

  test('window.UDZrodlo.adres() — z parametrami i bez', async ({ page }) => {
    const { bledy } = await przygotuj(page);
    await page.goto(`/${REKLAMA}`);
    const wynik = await page.evaluate(() => ({
      wniosek: window.UDZrodlo.adres('/wniosek/'),
      kotwica: window.UDZrodlo.adres('/kalkulator/?dochod=1#odkladanie'),
      obcy: window.UDZrodlo.adres('https://example.com/'),
      pdf: window.UDZrodlo.adres('/owu/a.pdf'),
      liczba: window.UDZrodlo.adres(5),
    }));
    expect(parametry(wynik.wniosek)).toMatchObject({ gclid: GCLID, utm_term: 'utratadochodu' });
    expect(wynik.kotwica).toMatch(/\?dochod=1&gclid=.*#odkladanie$/);
    expect(wynik).toMatchObject({ obcy: 'https://example.com/', pdf: '/owu/a.pdf', liczba: 5 });

    await page.goto('/');
    expect(await page.evaluate(() => window.UDZrodlo.adres('/wniosek/'))).toBe('/wniosek/');
    await bezAwarii(page, bledy);
  });

  test('w urządzeniu nic nie zostaje: bez nowych kluczy w localStorage, sessionStorage i bez ciasteczek', async ({ page, context }) => {
    const { bledy } = await przygotuj(page);
    await page.goto(`/${REKLAMA}`);
    const przed = await page.evaluate(() => [Object.keys(localStorage), Object.keys(sessionStorage)]);
    await wstaw(page, [['a', '/wniosek/'], ['b', '/kalkulator/']]);
    await page.evaluate(() => document.querySelectorAll('#test-linki a')
      .forEach((a) => a.addEventListener('click', (e) => e.preventDefault())));
    await page.click('#a');
    await page.click('#b', { button: 'middle' }).catch(() => {});
    await page.evaluate(() => window.UDZrodlo.adres('/wniosek/'));
    expect(await page.evaluate(() => [Object.keys(localStorage), Object.keys(sessionStorage)])).toEqual(przed);

    // Przez kilka stron: dozwolone są tylko istniejące klucze serwisu.
    await page.locator('header a[href="/wniosek/"]').click();
    await page.waitForURL('**/wniosek/**');
    await page.locator('header a[href="/kalkulator/"]').first().click();
    await page.waitForURL('**/kalkulator/**');
    const [lokalne, sesyjne, ciastka] = await page.evaluate(() => [
      Object.keys(localStorage), Object.keys(sessionStorage), document.cookie,
    ]);
    expect(lokalne.filter((k) => k !== 'ud_zgody')).toEqual([]);
    expect(sesyjne.filter((k) => k !== 'ud:wniosek')).toEqual([]);
    expect(ciastka).toBe('');
    expect(await context.cookies()).toEqual([]);
    await bezAwarii(page, bledy);
  });
});

/* ── Kreator: zrodlo w ciele żądania do form-submit ─────────────────────── */

test.describe('kreator wysyła źródło', () => {
  /** Wypełnia kreator na bieżącej stronie /wniosek/ i zwraca ciało żądania do form-submit. */
  async function wyslijWniosek(page) {
    const wnioski = [];
    await page.context().route('**/functions/v1/form-submit', async (r) => {
      wnioski.push(r.request().postDataJSON());
      await r.fulfill({ status: 200, contentType: 'application/json', body: '{"status":"success"}' });
    });
    await expect(page.locator('input[name="fullName"]')).toBeVisible();
    await page.fill('input[name="fullName"]', 'Jan Kowalski');
    await page.fill('input[name="email"]', 'jan@example.com');
    await page.fill('input[name="phone"]', '504400901');
    await page.getByRole('button', { name: 'Dalej' }).click();
    await page.fill('input[name="profession"]', 'Lekarz');
    await page.fill('input[name="pesel"]', PESEL);
    await page.getByRole('button', { name: 'Dalej' }).click();
    await page.fill('input[name="tempIncapacitySum"]', '10000');
    await page.getByRole('button', { name: 'Dalej' }).click();
    await expect(page.locator('input[name="med_heart"][value="no"]')).toBeVisible();
    await page.getByRole('button', { name: 'Dalej' }).click();
    await page.check('input[name="exclusions_accepted"]');
    await page.check('input[name="informedAccepted"]');
    await page.getByRole('button', { name: 'Wyślij wniosek' }).click();
    await page.waitForURL('**/podziekowanie/');
    expect(wnioski).toHaveLength(1);
    return wnioski[0];
  }

  test('bez zgody na marketing: zrodlo z UTM-ami i platne, ale BEZ gclid', async ({ page }) => {
    const { bledy, szkice } = await przygotuj(page);
    await page.goto(`/${REKLAMA}&gad_source=1&gad_campaignid=22334455667`);
    await page.getByRole('button', { name: 'Odrzucam wszystkie' }).click();
    await page.locator('header a[href="/wniosek/"]').click();
    await page.waitForURL('**/wniosek/**');

    const wniosek = await wyslijWniosek(page);
    expect(wniosek.zrodlo).toEqual({
      gad_source: '1', gad_campaignid: '22334455667',
      utm_source: 'ads', utm_medium: 'internet', utm_campaign: 'jesien26', utm_term: 'utratadochodu',
      strona_wejscia: '/', platne: true, zgoda_marketing: false,
    });
    expect(JSON.stringify(wniosek), 'identyfikator kliknięcia bez zgody').not.toContain(GCLID);
    expect(wniosek.pesel).toBe(PESEL);                         // reszta wniosku bez zmian
    expect(wniosek['cf-turnstile-response']).toBe('token-testowy');
    // Szkic źródła nie dostaje.
    expect(szkice.length, 'szkic nie został wysłany — test jest pozorny').toBeGreaterThan(0);
    expect(JSON.stringify(szkice)).not.toMatch(/zrodlo|gclid|utm_|jesien26|wejscie|odsylacz/);
    // Przekierowanie po wysyłce idzie bez parametrów, a w sesji jest tylko znacznik wniosku.
    expect(new URL(page.url()).search).toBe('');
    expect(await page.evaluate(() => Object.keys(sessionStorage))).toEqual(['ud:wniosek']);
    await bezAwarii(page, bledy);
  });

  test('ze zgodą na marketing (baner „Akceptuję wszystkie”): gclid w zrodlo', async ({ page }) => {
    const { bledy } = await przygotuj(page);
    await page.goto(`/${REKLAMA}`);
    await page.getByRole('button', { name: 'Akceptuję wszystkie' }).click();
    expect(await page.evaluate(() => window.UDCookies.stan().marketing)).toBe(true);
    await page.locator('header a[href="/wniosek/"]').click();
    await page.waitForURL('**/wniosek/**');

    const wniosek = await wyslijWniosek(page);
    expect(wniosek.zrodlo).toEqual({
      utm_source: 'ads', utm_medium: 'internet', utm_campaign: 'jesien26', utm_term: 'utratadochodu',
      strona_wejscia: '/', platne: true, zgoda_marketing: true, gclid: GCLID,
    });
    await bezAwarii(page, bledy);
  });

  test('zgoda zapisana wcześniej (ud_zgody w localStorage), wejście wprost na /wniosek/ z reklamy', async ({ page }) => {
    const { bledy } = await przygotuj(page);
    await page.addInitScript(() => {
      localStorage.setItem('ud_zgody', JSON.stringify({ wersja: 2, analityka: false, marketing: true, data: new Date().toISOString() }));
    });
    await page.goto(`/wniosek/?gbraid=GB_1&utm_campaign=jesien26`);
    const wniosek = await wyslijWniosek(page);
    // Wejście wprost na wniosek: kreator sam wpisuje stronę wejścia (skrypt strony jej tu nie liczy).
    expect(wniosek.zrodlo).toEqual({
      utm_campaign: 'jesien26', strona_wejscia: '/wniosek/', platne: true, zgoda_marketing: true, gbraid: 'GB_1',
    });
    await bezAwarii(page, bledy);
  });

  test('bez parametrów w adresie: ciało wniosku nie ma klucza zrodlo', async ({ page }) => {
    const { bledy } = await przygotuj(page);
    await page.goto('/wniosek/?agent=0004');
    const wniosek = await wyslijWniosek(page);
    expect(wniosek).not.toHaveProperty('zrodlo');
    expect(wniosek.affiliateCode).toBe('0004');
    await bezAwarii(page, bledy);
  });

  test('etap 1b: wpis bloga z ChatGPT (utm_source) → kalkulator → wniosek ma stronę wejścia; w panelu „Asystent AI"', async ({ page }) => {
    const { bledy, szkice } = await przygotuj(page);
    await page.goto(`${WPIS}?utm_source=chatgpt.com`);
    await page.locator('header a[href="/kalkulator/"]').first().click();
    await page.waitForURL('**/kalkulator/**');
    await page.locator('header a[href="/wniosek/"]').click();
    await page.waitForURL('**/wniosek/**');
    expect(parametry(page.url())).toEqual({ utm_source: 'chatgpt.com', wejscie: WPIS });

    const wniosek = await wyslijWniosek(page);
    expect(wniosek.zrodlo).toEqual({ utm_source: 'chatgpt.com', strona_wejscia: WPIS, platne: false, zgoda_marketing: false });
    // Ta sama reguła co w panelu: lista klientów pokaże „Asystent AI: chatgpt.com".
    const rodzaj = rodzajZrodla({ zrodlo: wniosek.zrodlo });
    expect(rodzaj.klucz).toBe('ai');
    expect(rodzaj.etykieta).toBe('Asystent AI: chatgpt.com');
    expect(szkice.length).toBeGreaterThan(0);
    expect(JSON.stringify(szkice)).not.toMatch(/zrodlo|chatgpt|wejscie|strona_wejscia|odsylacz/);
    expect(new URL(page.url()).search).toBe('');
    expect(await page.evaluate(() => Object.keys(sessionStorage))).toEqual(['ud:wniosek']);
    await bezAwarii(page, bledy);
  });

  test('etap 1b: wejście z Perplexity (sam odsyłacz, bez parametrów) → we wniosku tylko host i strona wejścia', async ({ page }) => {
    const { bledy, szkice } = await przygotuj(page);
    await page.goto(WPIS, { referer: PERPLEXITY });
    expect(await page.evaluate(() => document.referrer)).toContain('tajne');
    await page.locator('header a[href="/wniosek/"]').click();
    await page.waitForURL('**/wniosek/**');

    const wniosek = await wyslijWniosek(page);
    expect(wniosek.zrodlo).toEqual({ odsylacz: 'www.perplexity.ai', strona_wejscia: WPIS, platne: false, zgoda_marketing: false });
    expect(rodzajZrodla({ zrodlo: wniosek.zrodlo }).klucz).toBe('ai');
    // Pełny adres odsyłacza (ścieżka, zapytanie) nie wychodzi z przeglądarki nigdzie.
    expect(JSON.stringify(wniosek)).not.toMatch(/tajne|perplexity\.ai\//);
    expect(JSON.stringify(szkice)).not.toMatch(/tajne|perplexity|wejscie|odsylacz/);
    await bezAwarii(page, bledy);
  });

  test('etap 1b: wejście wprost na /wniosek/ z odsyłaczem — całe zrodlo to host, strona wejścia i dwa znaczniki', async ({ page }) => {
    const { bledy } = await przygotuj(page);
    await page.goto('/wniosek/', { referer: PERPLEXITY });
    expect(await page.evaluate(() => document.referrer)).toContain('tajne');
    const wniosek = await wyslijWniosek(page);
    expect(wniosek.zrodlo).toEqual({ odsylacz: 'www.perplexity.ai', strona_wejscia: '/wniosek/', platne: false, zgoda_marketing: false });
    expect(JSON.stringify(wniosek)).not.toContain('tajne');
    await bezAwarii(page, bledy);
  });

  test('etap 1b: wejście wprost na /wniosek/ z ChatGPT (bez odsyłacza) — strona wejścia to /wniosek/', async ({ page }) => {
    const { bledy } = await przygotuj(page);
    await page.goto('/wniosek/?utm_source=chatgpt.com');
    const wniosek = await wyslijWniosek(page);
    expect(wniosek.zrodlo).toEqual({ utm_source: 'chatgpt.com', strona_wejscia: '/wniosek/', platne: false, zgoda_marketing: false });
    await bezAwarii(page, bledy);
  });

  test('etap 1b: skopiowany adres wniosku bez odsyłacza — cudza strona wejścia i odsyłacz nie trafiają do wniosku', async ({ page }) => {
    const { bledy } = await przygotuj(page);
    await page.goto('/wniosek/?odsylacz=www.google.com&wejscie=%2Fblog%2Fcudzy%2F');
    let wniosek = await wyslijWniosek(page);
    expect(wniosek).not.toHaveProperty('zrodlo');

    await page.goto('/wniosek/?utm_source=chatgpt.com&odsylacz=www.google.com&wejscie=%2Fblog%2Fcudzy%2F');
    wniosek = await wyslijWniosek(page);
    expect(wniosek.zrodlo).toEqual({ utm_source: 'chatgpt.com', strona_wejscia: '/wniosek/', platne: false, zgoda_marketing: false });
    await bezAwarii(page, bledy);
  });

  test('etap 1b: w środku wizyty wartości spoza wzorców odpadają, poprawne są sprowadzane do małych liter', async ({ page }) => {
    const { bledy } = await przygotuj(page);
    await page.goto('/o-nas/');
    // Odnośnik z naszej strony (odsyłacz własny) z wartościami, których skrypt by nie wpisał.
    await wstaw(page, [['zly', '/wniosek/?utm_source=x&wejscie=%2F%2Fevil%2F&odsylacz=a%2Fb']]);
    await page.click('#zly');
    await page.waitForURL('**/wniosek/**');
    let wniosek = await wyslijWniosek(page);
    expect(wniosek.zrodlo).toEqual({ utm_source: 'x', platne: false, zgoda_marketing: false });

    await page.goto('/o-nas/');
    await wstaw(page, [['duze', '/wniosek/?wejscie=%2FBlog%2FX%2F&odsylacz=WWW.Perplexity.AI']]);
    await page.click('#duze');
    await page.waitForURL('**/wniosek/**');
    wniosek = await wyslijWniosek(page);
    expect(wniosek.zrodlo).toEqual({ odsylacz: 'www.perplexity.ai', strona_wejscia: '/blog/x/', platne: false, zgoda_marketing: false });
    await bezAwarii(page, bledy);
  });

  test('zepsute UDCookies nie zatrzymuje wniosku — idzie bez gclid', async ({ page }) => {
    const { bledy } = await przygotuj(page);
    await page.goto(`/wniosek/${REKLAMA}`);
    await page.evaluate(() => { window.UDCookies = { stan() { throw new Error('zepsute'); } }; });
    const wniosek = await wyslijWniosek(page);
    // zrodloWizyty() łapie wyjątek — wniosek idzie bez źródła, ale idzie.
    expect(wniosek).not.toHaveProperty('zrodlo');
    expect(wniosek.pesel).toBe(PESEL);
    await bezAwarii(page, bledy);
  });
});
