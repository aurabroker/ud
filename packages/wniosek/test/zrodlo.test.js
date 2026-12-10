/**
 * Źródło wizyty (src/zrodlo.js) — reguły białej listy i kształt
 * `form_data.zrodlo`. Najważniejsze: identyfikator kliknięcia wychodzi
 * WYŁĄCZNIE przy zgodzie na marketing, a funkcja nigdy nie rzuca — źródło nie
 * może zatrzymać wniosku.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  PARAMETRY_ZRODLA, parametryZrodla, wartoscZrodlaPoprawna, zrodloZAdresu,
} from '../src/zrodlo.js';
import * as pakiet from '../src/index.js';

const GCLID = 'Cj0KCQiA_example-GCLID_123';

test('biała lista: dokładnie dziesięć parametrów z kontraktu', () => {
  assert.deepEqual([...PARAMETRY_ZRODLA].sort(), [
    'gad_campaignid', 'gad_source', 'gbraid', 'gclid',
    'utm_campaign', 'utm_content', 'utm_medium', 'utm_source', 'utm_term', 'wbraid',
  ]);
  assert.throws(() => { PARAMETRY_ZRODLA.push('fbclid'); }, 'lista jest zamrożona');
});

test('eksport z pakietu i ścieżki @ud/wniosek/zrodlo', async () => {
  assert.equal(pakiet.zrodloZAdresu, zrodloZAdresu);
  assert.equal(pakiet.parametryZrodla, parametryZrodla);
  // Samoodwołanie pakietu po nazwie — ta sama ścieżka, którą weźmie panel.
  const sciezka = await import('@ud/wniosek/zrodlo');
  assert.equal(sciezka.zrodloZAdresu, zrodloZAdresu);
});

test('kampania z reklamy UD_2026: UTM-y, gclid i gad_* — bez zgody', () => {
  const adres = '?utm_source=ads&utm_medium=internet&utm_campaign=jesien26&utm_content=reklama'
    + `&utm_term=utratadochodu&gad_source=1&gad_campaignid=22334455667&gclid=${GCLID}`;
  assert.deepEqual(zrodloZAdresu(adres, false), {
    zrodlo: {
      gad_source: '1', gad_campaignid: '22334455667',
      utm_source: 'ads', utm_medium: 'internet', utm_campaign: 'jesien26',
      utm_term: 'utratadochodu', utm_content: 'reklama',
      platne: true, zgoda_marketing: false,
    },
  });
});

test('identyfikator kliknięcia tylko przy zgodzie na marketing (true, nie „truthy”)', () => {
  const adres = `?gclid=${GCLID}&gbraid=GB_1&wbraid=WB-2`;
  const bez = zrodloZAdresu(adres, false).zrodlo;
  assert.deepEqual(bez, { platne: true, zgoda_marketing: false });
  for (const k of ['gclid', 'gbraid', 'wbraid']) assert.equal(k in bez, false, k);

  assert.deepEqual(zrodloZAdresu(adres, true).zrodlo, {
    platne: true, zgoda_marketing: true, gclid: GCLID, gbraid: 'GB_1', wbraid: 'WB-2',
  });
  // Coś, co tylko wygląda na zgodę, zgodą nie jest.
  for (const nieZgoda of [undefined, null, 1, 'true', {}, []]) {
    const z = zrodloZAdresu(adres, nieZgoda).zrodlo;
    assert.equal(z.zgoda_marketing, false, String(nieZgoda));
    assert.equal('gclid' in z, false, String(nieZgoda));
  }
});

test('platne: gclid / gbraid / wbraid / gad_source — tak; samo gad_campaignid i UTM-y — nie', () => {
  for (const adres of [`?gclid=${GCLID}`, '?gbraid=abc', '?wbraid=abc', '?gad_source=1']) {
    assert.equal(zrodloZAdresu(adres, false).zrodlo.platne, true, adres);
  }
  assert.deepEqual(zrodloZAdresu('?gad_source=5', false), {
    zrodlo: { gad_source: '5', platne: true, zgoda_marketing: false },
  });
  assert.deepEqual(zrodloZAdresu('?gad_campaignid=123', false), {
    zrodlo: { gad_campaignid: '123', platne: false, zgoda_marketing: false },
  });
  assert.equal(zrodloZAdresu('?utm_source=ads&utm_medium=cpc', true).zrodlo.platne, false);
  // Niepoprawny gclid nie robi kliknięcia płatnym.
  assert.equal(zrodloZAdresu('?gclid=%3Cscript%3E&utm_source=x', true).zrodlo.platne, false);
});

test('brak poprawnych parametrów z białej listy → {} (także sam ?agent= i inne klucze)', () => {
  for (const adres of [
    '', '?', '?agent=0004', '?dochod=12500&odkladam=250', '?z=blog', '?fbclid=abc&msclkid=x',
    '?UTM_SOURCE=ads', '?utm_source=', '?utm_source=%20%20', '?gclid=', '?gclid=a%20b',
    '?utm_id=1&utm_source_platform=x', '#gclid=abc',
  ]) {
    assert.deepEqual(zrodloZAdresu(adres, true), {}, adres);
  }
});

test('trim: odstępy z brzegów znikają, wartość po trim idzie dalej', () => {
  assert.deepEqual(parametryZrodla('?utm_campaign=%20jesien26%20&gclid=%20abc%20'), [
    ['gclid', 'abc'], ['utm_campaign', 'jesien26'],
  ]);
  // Odstęp w środku identyfikatora — niepoprawny; w UTM-ie — dozwolony.
  assert.deepEqual(parametryZrodla('?gclid=a%20b&utm_term=utrata+dochodu'), [['utm_term', 'utrata dochodu']]);
  // „+” w adresie to spacja (URLSearchParams), więc „+a+” po trim daje „a”.
  assert.deepEqual(parametryZrodla('?utm_source=+a+'), [['utm_source', 'a']]);
});

test('duplikaty: liczy się pierwsze wystąpienie, także gdy jest niepoprawne', () => {
  assert.deepEqual(parametryZrodla('?utm_source=pierwszy&utm_source=drugi'), [['utm_source', 'pierwszy']]);
  assert.deepEqual(parametryZrodla('?gclid=%3C&gclid=dobry'), []);
  assert.deepEqual(parametryZrodla('?gclid=dobry&gclid=%3C'), [['gclid', 'dobry']]);
});

test('identyfikatory: znaki base64url, 1–200', () => {
  const ok = (k, v) => assert.equal(wartoscZrodlaPoprawna(k, v), true, `${k}=${v}`);
  const zle = (k, v) => assert.equal(wartoscZrodlaPoprawna(k, v), false, `${k}=${v}`);
  for (const k of ['gclid', 'gbraid', 'wbraid']) {
    ok(k, 'a'); ok(k, 'A-z_09'); ok(k, 'x'.repeat(200));
    zle(k, ''); zle(k, 'x'.repeat(201)); zle(k, 'a.b'); zle(k, 'a=b'); zle(k, 'a b');
    zle(k, '<script>'); zle(k, 'ąę'); zle(k, 'a\nb'); zle(k, 'a/b'); zle(k, 'a+b');
  }
});

test('gad_source i gad_campaignid: te same znaki, 1–32', () => {
  for (const k of ['gad_source', 'gad_campaignid']) {
    assert.equal(wartoscZrodlaPoprawna(k, '1'), true);
    assert.equal(wartoscZrodlaPoprawna(k, '22334455667'), true);
    assert.equal(wartoscZrodlaPoprawna(k, 'x'.repeat(32)), true);
    assert.equal(wartoscZrodlaPoprawna(k, 'x'.repeat(33)), false);
    assert.equal(wartoscZrodlaPoprawna(k, ''), false);
    assert.equal(wartoscZrodlaPoprawna(k, '1 2'), false);
    assert.equal(wartoscZrodlaPoprawna(k, "1';--"), false);
  }
});

test('utm_*: 1–100 znaków bez znaków sterujących; polskie litery i spacje w środku wolno', () => {
  for (const k of ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content']) {
    assert.equal(wartoscZrodlaPoprawna(k, 'x'.repeat(100)), true, `${k} 100`);
    assert.equal(wartoscZrodlaPoprawna(k, 'x'.repeat(101)), false, `${k} 101`);
    assert.equal(wartoscZrodlaPoprawna(k, 'utrata dochodu — jesień'), true);
    assert.equal(wartoscZrodlaPoprawna(k, ''), false);
    for (const c of ['\u0000', '\u0001', '\t', '\n', '\r', '\u001F', '\u007F']) {
      assert.equal(wartoscZrodlaPoprawna(k, `a${c}b`), false, `${k} z U+${c.charCodeAt(0).toString(16)}`);
    }
  }
  // Przez adres: 100 znaków przechodzi, 101 odpada, reszta zostaje.
  assert.deepEqual(parametryZrodla(`?utm_campaign=${'k'.repeat(100)}`), [['utm_campaign', 'k'.repeat(100)]]);
  assert.deepEqual(parametryZrodla(`?utm_campaign=${'k'.repeat(101)}&utm_source=ads`), [['utm_source', 'ads']]);
  assert.deepEqual(parametryZrodla('?utm_source=a%09b&utm_medium=a%7Fb&utm_term=ok'), [['utm_term', 'ok']]);
});

test('klucze spoza białej listy są ignorowane, także podobne', () => {
  for (const k of ['fbclid', 'msclkid', 'utm_id', 'utm_x', 'gad', 'gclsrc', 'agent', 'GCLID', '__proto__', 'constructor']) {
    assert.equal(wartoscZrodlaPoprawna(k, 'abc'), false, k);
  }
  assert.deepEqual(parametryZrodla('?__proto__=x&constructor=y&utm_source=ads'), [['utm_source', 'ads']]);
});

test('śmieci w adresie nie rzucają i nie przechodzą', () => {
  for (const adres of [
    '%', '?%E0%A4%A', '?gclid=%FF%FE', '?&&&=&=', '?utm_source=%00', '?=gclid', '???gclid=abc',
    'gclid', '?gclid', `?${'a'.repeat(100_000)}`, '?utm_source=\uD800',
  ]) {
    assert.doesNotThrow(() => zrodloZAdresu(adres, true), adres);
    const wynik = zrodloZAdresu(adres, true);
    assert.equal(typeof wynik, 'object', adres);
    if (wynik.zrodlo) for (const v of Object.values(wynik.zrodlo)) assert.notEqual(v, '', adres);
  }
  // Bez „?” też działa — URLSearchParams przyjmuje oba zapisy.
  assert.deepEqual(parametryZrodla('utm_source=ads'), [['utm_source', 'ads']]);
});

test('nigdy nie rzuca: null, undefined, liczba, obiekt, tablica', () => {
  for (const wejscie of [null, undefined, 5, NaN, {}, [], { gclid: 'abc' }, [['gclid', 'abc']], true, Symbol('x')]) {
    assert.deepEqual(zrodloZAdresu(wejscie, true), {}, String(wejscie?.toString?.() ?? wejscie));
    assert.deepEqual(parametryZrodla(wejscie), []);
  }
});

test('wynik nie dzieli stanu między wywołaniami', () => {
  const a = zrodloZAdresu('?utm_source=a', false);
  a.zrodlo.utm_source = 'zmienione';
  assert.equal(zrodloZAdresu('?utm_source=a', false).zrodlo.utm_source, 'a');
});

/* ── Etap 1b: strona wejścia i domena odsyłacza ─────────────────────────── */

const {
  PARAMETRY_WIZYTY, wartoscWizyty, hostOdsylacza, odsylaczWlasny, paryWizyty,
} = await import('../src/zrodlo.js');
const { WZORCOWE, iloczyn, NASZ, PERPLEXITY, BEZ_WEJSCIA } = await import('./przypadki-wizyty.js');

test('parametry wizyty: osobna lista, kampania zostaje przy dziesięciu', () => {
  assert.deepEqual([...PARAMETRY_WIZYTY], ['odsylacz', 'wejscie']);
  assert.throws(() => { PARAMETRY_WIZYTY.push('x'); }, 'lista jest zamrożona');
  for (const k of PARAMETRY_WIZYTY) assert.equal(PARAMETRY_ZRODLA.includes(k), false, k);
  // Reguła utm_* nie obejmuje nowych kluczy: dowolny tekst do 100 znaków to nie host ani ścieżka.
  assert.equal(wartoscZrodlaPoprawna('wejscie', '/blog/x/'), false);
  assert.equal(wartoscZrodlaPoprawna('odsylacz', 'chatgpt.com'), false);
  assert.deepEqual(parametryZrodla('?odsylacz=www.google.com&wejscie=%2Fa%2F'), []);
  assert.equal(pakiet.paryWizyty, paryWizyty);
  assert.equal(pakiet.wartoscWizyty, wartoscWizyty);
  assert.equal(pakiet.hostOdsylacza, hostOdsylacza);
  assert.equal(pakiet.odsylaczWlasny, odsylaczWlasny);
});

test('wartoscWizyty — wejscie: trim, małe litery, ^/[a-z0-9/_-]{0,150}$ i bez „//"', () => {
  const w = (v) => wartoscWizyty('wejscie', v);
  for (const [surowa, wynik] of [
    ['/', '/'], ['/blog/x/', '/blog/x/'], [' /Blog/X/ ', '/blog/x/'], ['/a_b-c/1', '/a_b-c/1'], ['/uk/wniosek/', '/uk/wniosek/'],
    [`/${'a'.repeat(150)}`, `/${'a'.repeat(150)}`],
  ]) assert.equal(w(surowa), wynik, surowa);
  for (const zle of ['', ' ', 'blog/x/', '//x/', '/a//b/', '/a.b', '/a?b=1', '/a#b', '/a b', '/zażółć/', '/a%2Fb', `/${'a'.repeat(151)}`,
    'https://utratadochodu.pl/blog/', 'javascript:alert(1)', '/a\nb', '/\\evil', null, undefined, 5, ['/a/'], {}]) {
    assert.equal(w(zle), null, JSON.stringify(zle));
  }
});

test('wartoscWizyty — odsylacz: trim, małe litery, ^[a-z0-9.-]{1,100}$; inne klucze → null', () => {
  const o = (v) => wartoscWizyty('odsylacz', v);
  for (const [surowa, wynik] of [
    ['chatgpt.com', 'chatgpt.com'], [' WWW.Perplexity.AI ', 'www.perplexity.ai'], ['a', 'a'], ['a'.repeat(100), 'a'.repeat(100)],
    ['com.google.android.googlequicksearchbox', 'com.google.android.googlequicksearchbox'], ['xn--bcher-kva.example', 'xn--bcher-kva.example'],
  ]) assert.equal(o(surowa), wynik, surowa);
  for (const zle of ['', ' ', 'a/b', 'https://www.perplexity.ai/', 'www.perplexity.ai/search?q=tajne', 'a b', 'a_b.pl', '[::1]', 'x.pl:8443',
    'ż.pl', 'a'.repeat(101), null, undefined, 5, ['a.pl'], {}]) {
    assert.equal(o(zle), null, JSON.stringify(zle));
  }
  for (const k of ['utm_source', 'gclid', 'strona_wejscia', '__proto__', 'constructor', '']) assert.equal(wartoscWizyty(k, '/a/'), null, k);
});

test('hostOdsylacza: sam host obcego odsyłacza — bez ścieżki, zapytania, portu i danych logowania', () => {
  const h = (o, nasz = NASZ) => hostOdsylacza(o, nasz);
  assert.equal(h(PERPLEXITY), 'www.perplexity.ai');
  assert.equal(h('https://WWW.Perplexity.AI:8443/s?q=1#x'), 'www.perplexity.ai');
  assert.equal(h('https://jan:haslo@www.perplexity.ai/x'), 'www.perplexity.ai');
  assert.equal(h('http://chatgpt.com'), 'chatgpt.com');
  assert.equal(h('android-app://com.google.android.googlequicksearchbox/https/www.google.com'), 'com.google.android.googlequicksearchbox');
  assert.equal(h('https://utratadochodu.pl.evil.com/'), 'utratadochodu.pl.evil.com');
  assert.equal(h('https://evil-utratadochodu.pl/'), 'evil-utratadochodu.pl');
  assert.equal(h('https://app.utratadochodu.pl/'), 'app.utratadochodu.pl', 'subdomena to inny host');
  // Nazwa pakietu aplikacji małymi literami (parser adresów nie zmienia jej sam); kropka końcowa odpada.
  assert.equal(h('android-app://com.Slack/'), 'com.slack');
  assert.equal(h('android-app://jan:haslo@com.google.android.gm:99/x?token=tajne#f'), 'com.google.android.gm');
  assert.equal(h('android-app://utratadochodu.pl/'), 'utratadochodu.pl', 'android-app nie jest odsyłaczem własnym');
  assert.equal(h('https://www.google.com./'), 'www.google.com');
  assert.equal(h('https://www.perplexity.ai/', 'utratadochodu.pl.'), 'www.perplexity.ai');
  // Własny mimo kropki końcowej po którejkolwiek stronie; inne schematy z nazywalnym hostem; nazwy bez kropki z kropką końcową.
  for (const [zle, nasz] of [['https://UtrataDochodu.pl./blog/x/', NASZ], ['https://utratadochodu.pl/a/', 'utratadochodu.pl.'],
    ['https://www.utratadochodu.pl./', 'utratadochodu.pl.'], ['ios-app://com.apple.mobilesafari/x', NASZ], ['ftp://ftp.example.com/x', NASZ],
    ['ws://ws.example.com/', NASZ], ['http://intranet./wiki', NASZ], ['http://localhost.:3000/', NASZ], ['https://./', NASZ]]) {
    assert.equal(h(zle, nasz), null, zle);
  }
  // Własny, pusty, nie-adres, inny schemat, IP, host bez kropki, host spoza wzorca — null.
  for (const zle of ['', '   ', 'https://utratadochodu.pl/a/', 'https://www.utratadochodu.pl/', 'http://UTRATADOCHODU.PL/', 'nie-adres',
    'about:blank', 'ios-app://544007664/x', 'javascript:alert(1)', 'data:text/html,x', 'file:///etc/passwd', 'mailto:a@b.pl',
    'http://192.168.0.5/', 'http://intranet/', 'http://localhost:3000/', 'http://[::1]/', 'https://my_site.example.com/',
    `https://${'a'.repeat(101)}.pl/`, null, undefined, 5, {}, ['https://chatgpt.com/']]) {
    assert.equal(h(zle), null, JSON.stringify(zle));
  }
  // Bez hosta strony nie wiemy, co jest „nasze" — niczego nie nazywamy (nigdy własna domena jako źródło).
  for (const brak of [undefined, null, '', '  ', 5, {}]) assert.equal(hostOdsylacza(PERPLEXITY, brak), null, String(brak));
  // Nasz host może być adresem IP albo nazwą bez kropki (serwer testów, brama): porównanie idzie pierwsze.
  assert.equal(hostOdsylacza('http://127.0.0.1:4321/a/', '127.0.0.1'), null);
  assert.equal(hostOdsylacza('http://www.perplexity.ai/', '127.0.0.1'), 'www.perplexity.ai');
});

test('odsylaczWlasny: tylko http(s) z naszego hosta (www. po obu stronach bez znaczenia)', () => {
  for (const [o, nasz] of [
    ['https://utratadochodu.pl/a/', NASZ], ['https://www.utratadochodu.pl/', NASZ], ['http://utratadochodu.pl/', 'www.utratadochodu.pl'],
    ['https://UTRATADOCHODU.pl/x?y=1', NASZ], ['http://127.0.0.1:4321/a/', '127.0.0.1'], ['http://localhost:4488/', 'localhost'],
    ['https://UtrataDochodu.pl./blog/x/', NASZ], ['https://utratadochodu.pl/a/', 'utratadochodu.pl.'], ['https://www.utratadochodu.pl./', 'utratadochodu.pl.'],
  ]) assert.equal(odsylaczWlasny(o, nasz), true, o);
  assert.equal(odsylaczWlasny('android-app://utratadochodu.pl/', NASZ), false, 'android-app nigdy nie jest własny');
  for (const [o, nasz] of [
    ['', NASZ], [PERPLEXITY, NASZ], ['https://app.utratadochodu.pl/', NASZ], ['https://utratadochodu.pl.evil.com/', NASZ],
    ['https://evil-utratadochodu.pl/', NASZ], ['android-app://utratadochodu.pl/', NASZ], ['nie-adres', NASZ],
    ['https://utratadochodu.pl/', ''], ['https://utratadochodu.pl/', undefined], [null, NASZ], [5, NASZ],
  ]) assert.equal(odsylaczWlasny(o, nasz), false, `${o} / ${nasz}`);
});

test('paryWizyty: wiersze wzorcowe — policzone na papierze', () => {
  for (const [opis, search, odsylacz, sciezka, host, bezWejscia, wynik] of WZORCOWE) {
    assert.deepEqual(paryWizyty(search, { sciezka, odsylacz, host, bezWejscia }), wynik, opis);
  }
});

test('paryWizyty bez kontekstu (wywołanie jednoargumentowe): tylko wartości z adresu, nic liczonego na miejscu', () => {
  for (const brak of [undefined, null, 5, 'tekst', [], {}, { sciezka: '/blog/x/', odsylacz: PERPLEXITY }, { host: '' }, { host: 5 }]) {
    assert.deepEqual(paryWizyty('', brak), [], JSON.stringify(brak));
    assert.deepEqual(paryWizyty('?utm_source=x', brak), [['utm_source', 'x']]);
    assert.deepEqual(paryWizyty('?utm_source=x&odsylacz=www.google.com&wejscie=%2Fa%2F', brak),
      [['utm_source', 'x'], ['odsylacz', 'www.google.com'], ['wejscie', '/a/']]);
    assert.deepEqual(paryWizyty('?wejscie=%2Fa%2F', brak), []);
  }
});

test('paryWizyty: kontekst-śmieć i rzucające gettery nie rzucają i nie gubią kampanii', () => {
  const rzuca = (pole) => Object.defineProperty({ sciezka: '/blog/x/', odsylacz: PERPLEXITY, host: NASZ }, pole, {
    get() { throw new Error('zablokowane'); }, enumerable: true,
  });
  for (const pole of ['sciezka', 'odsylacz', 'host', 'bezWejscia']) {
    let wynik;
    assert.doesNotThrow(() => { wynik = paryWizyty('?utm_source=x', rzuca(pole)); }, pole);
    assert.deepEqual(wynik[0], ['utm_source', 'x'], pole);
  }
  // Odsyłacz nie do odczytania = brak odsyłacza (nowe wejście); host nie do odczytania = nic liczonego na miejscu.
  assert.deepEqual(paryWizyty('?utm_source=x', rzuca('odsylacz')), [['utm_source', 'x'], ['wejscie', '/blog/x/']]);
  assert.deepEqual(paryWizyty('?utm_source=x', rzuca('host')), [['utm_source', 'x']]);
  assert.deepEqual(paryWizyty('?utm_source=x', rzuca('sciezka')), [['utm_source', 'x'], ['odsylacz', 'www.perplexity.ai']]);
  for (const lista of ['/wniosek/', 5, {}, [null, 5, '', {}], ['']]) {
    assert.deepEqual(paryWizyty('?utm_source=x', { sciezka: '/wniosek/', odsylacz: '', host: NASZ, bezWejscia: lista }),
      [['utm_source', 'x'], ['wejscie', '/wniosek/']], `bezWejscia = ${JSON.stringify(lista)} nie jest listą prefiksów`);
  }
  for (const search of [null, undefined, 5, {}, ['?utm_source=x']]) {
    assert.deepEqual(paryWizyty(search, { sciezka: '/blog/x/', odsylacz: '', host: NASZ }), [], String(search));
  }
});

test('własności na całym iloczynie przypadków: kształt, kolejność, wzorce, nic z pełnego odsyłacza', () => {
  let ile = 0;
  let zOdsylaczem = 0;
  for (const p of iloczyn()) {
    ile += 1;
    const pary = paryWizyty(p.search, p);
    const klucze = pary.map(([k]) => k);
    const opis = JSON.stringify(p);
    // Kolejność kontraktu: kampania, potem odsylacz, potem wejscie; każdy klucz najwyżej raz.
    assert.equal(new Set(klucze).size, klucze.length, opis);
    const kolejnosc = [...PARAMETRY_ZRODLA, 'odsylacz', 'wejscie'];
    assert.deepEqual(klucze, [...klucze].sort((a, b) => kolejnosc.indexOf(a) - kolejnosc.indexOf(b)), opis);
    for (const [k, v] of pary) {
      if (k === 'odsylacz' || k === 'wejscie') assert.equal(wartoscWizyty(k, v), v, `${opis} → ${k}=${v}`);
      else assert.equal(wartoscZrodlaPoprawna(k, v), true, `${opis} → ${k}=${v}`);
    }
    // Samo wejscie nigdy nie jedzie: musi być kampania albo odsyłacz.
    if (klucze.includes('wejscie')) assert.ok(klucze.length > 1, opis);
    if (klucze.includes('odsylacz')) zOdsylaczem += 1;
    // Wniosek: {} albo { zrodlo } z samymi napisami i wartościami logicznymi; da się zserializować.
    for (const zgoda of [false, true]) {
      const wynik = zrodloZAdresu(p.search, zgoda, p);
      assert.ok(Object.keys(wynik).every((k) => k === 'zrodlo'), opis);
      for (const v of Object.values(wynik.zrodlo ?? {})) assert.ok(typeof v === 'string' || typeof v === 'boolean', opis);
      const json = JSON.stringify(wynik);
      // Z pełnego odsyłacza nie wychodzi nic poza hostem (zapytania testowe niosą „tajne" tylko w jednym, niepoprawnym parametrze).
      // („/search", nie „search": nazwa pakietu aplikacji Google zawiera „searchbox" i jest hostem.)
      if (!p.search.includes('tajne')) assert.equal(/tajne|\/search|haslo|jan:|https\/www|:8443|x=1/.test(json), false, `${opis} → ${json}`);
      assert.equal(pary.length === 0, wynik.zrodlo === undefined, opis);
    }
  }
  assert.ok(ile > 20_000, `iloczyn ma ${ile} przypadków`);
  assert.ok(zOdsylaczem > 1000, 'tabela bez odsyłaczy nic nie sprawdza');
});

test('zrodloZAdresu z kontekstem wizyty: strona_wejscia i odsylacz w zrodlo', () => {
  const kreator = { sciezka: '/wniosek/', host: NASZ };
  // Wejście prosto na wniosek z oznaczeniem asystenta, bez odsyłacza (ChatGPT go nie podaje).
  assert.deepEqual(zrodloZAdresu('?utm_source=chatgpt.com', false, { ...kreator, odsylacz: '' }), {
    zrodlo: { utm_source: 'chatgpt.com', strona_wejscia: '/wniosek/', platne: false, zgoda_marketing: false },
  });
  // Wejście prosto na wniosek z odsyłaczem i bez parametrów: odsyłacz liczony na miejscu, sam host.
  assert.deepEqual(zrodloZAdresu('', false, { ...kreator, odsylacz: PERPLEXITY }), {
    zrodlo: { odsylacz: 'www.perplexity.ai', strona_wejscia: '/wniosek/', platne: false, zgoda_marketing: false },
  });
  // Środek wizyty: wartości przyniesione w adresie.
  assert.deepEqual(zrodloZAdresu('?utm_source=chatgpt.com&wejscie=%2Fblog%2Fx%2F', true, { ...kreator, odsylacz: 'https://utratadochodu.pl/kalkulator/' }), {
    zrodlo: { utm_source: 'chatgpt.com', strona_wejscia: '/blog/x/', platne: false, zgoda_marketing: true },
  });
  assert.deepEqual(zrodloZAdresu('?odsylacz=www.google.com&wejscie=%2F', false, { ...kreator, odsylacz: 'https://utratadochodu.pl/' }), {
    zrodlo: { odsylacz: 'www.google.com', strona_wejscia: '/', platne: false, zgoda_marketing: false },
  });
  // Środek wizyty bez wejscie w adresie (np. stary skrypt w pamięci przeglądarki): strony wejścia nie zgadujemy.
  assert.deepEqual(zrodloZAdresu('?utm_source=chatgpt.com', false, { ...kreator, odsylacz: 'https://utratadochodu.pl/kalkulator/' }), {
    zrodlo: { utm_source: 'chatgpt.com', platne: false, zgoda_marketing: false },
  });
  // Reklama: identyfikator dalej tylko przy zgodzie; platne liczone wyłącznie z parametrów kampanii.
  assert.deepEqual(zrodloZAdresu(`?gclid=${GCLID}`, false, { ...kreator, odsylacz: 'https://www.google.com/' }), {
    zrodlo: { odsylacz: 'www.google.com', strona_wejscia: '/wniosek/', platne: true, zgoda_marketing: false },
  });
  assert.deepEqual(zrodloZAdresu(`?gclid=${GCLID}`, true, { ...kreator, odsylacz: 'https://www.google.com/' }), {
    zrodlo: { odsylacz: 'www.google.com', strona_wejscia: '/wniosek/', platne: true, zgoda_marketing: true, gclid: GCLID },
  });
  // Bez źródła: nic. Samo wejscie, sam ?agent=, odsyłacz własny, cudze wartości bez odsyłacza.
  for (const [adres, odsylacz] of [
    ['', ''], ['?agent=0004', ''], ['?wejscie=%2Fa%2F', 'https://utratadochodu.pl/a/'], ['', 'https://utratadochodu.pl/a/'],
    ['?odsylacz=www.google.com&wejscie=%2Fa%2F', ''], ['', 'http://192.168.0.5/'], ['', 'nie-adres'],
  ]) assert.deepEqual(zrodloZAdresu(adres, true, { ...kreator, odsylacz }), {}, `${adres} / ${odsylacz}`);
  // Kreator nie podaje listy ścieżek bez Pixela, skrypt strony — tak; ta sama wizyta, różny wynik tylko w `wejscie`.
  assert.deepEqual(paryWizyty('', { ...kreator, odsylacz: PERPLEXITY, bezWejscia: BEZ_WEJSCIA }), [['odsylacz', 'www.perplexity.ai']]);
});

test('zrodloZAdresu: trzeci argument-śmieć niczego nie psuje, wywołanie dwuargumentowe jak dotąd', () => {
  const adres = '?utm_source=ads&utm_medium=internet&gad_source=1';
  const dotad = { zrodlo: { gad_source: '1', utm_source: 'ads', utm_medium: 'internet', platne: true, zgoda_marketing: false } };
  assert.deepEqual(zrodloZAdresu(adres, false), dotad);
  for (const smiec of [null, undefined, 5, 'x', [], {}, { host: null }, Symbol('x'), () => {}]) {
    assert.doesNotThrow(() => zrodloZAdresu(adres, false, smiec));
    assert.deepEqual(zrodloZAdresu(adres, false, smiec), dotad);
  }
  const wrogi = new Proxy({}, { get() { throw new Error('zablokowane'); }, has() { throw new Error('zablokowane'); } });
  assert.doesNotThrow(() => zrodloZAdresu(adres, false, wrogi));
  assert.deepEqual(zrodloZAdresu(adres, false, wrogi), dotad);
});
