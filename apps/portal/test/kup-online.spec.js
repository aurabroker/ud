import { test, expect } from '@playwright/test';
import { readFileSync, readdirSync } from 'node:fs';
import { onRequest, CEL, zrodlo, reklama, wizyta } from '../functions/kup-online/[[reszta]].js';
import { onRequest as middleware } from '../functions/_middleware.js';
import { KUP_ONLINE, KUP_ONLINE_MIEJSCE, KUP_ONLINE_NA_STRONIE } from '../src/lib/kupOnline.ts';
import { FIRMA } from '../src/lib/firma.ts';

/**
 * /kup-online — przekierowanie na stronę sprzedaży Leadenhall z naszym kodem
 * pośrednika i licznik kliknięć (functions/kup-online/[[reszta]].js).
 *
 * Czego pilnuje: link Leadenhall wychodzi BEZ ZMIAN (inaczej przepada
 * przypisanie polisy), przekierowanie nie czeka na bazę i nie trafia do
 * bufora, liczą się tylko kliknięcia ludzi, a do bazy idą wyłącznie czas,
 * cel i źródło z białej listy oraz (od 20.11.2026) flaga „z reklamy”
 * z nazwą kampanii — nigdy identyfikator kliknięcia, IP ani User-Agent.
 * Od etapu 1b (09.12.2026) także strona wejścia, SAM host odsyłacza
 * i `utm_source` — wyłącznie z parametrów adresu, które dokleił skrypt strony;
 * nagłówek Referer żądania źródłem nie jest. Sieć jest podstawiona.
 */

const PRZEGLADARKA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const FACEBOOK_ANDROID = 'Mozilla/5.0 (Linux; Android 14; SM-S918B Build/UP1A.231005.007; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/129.0.6668.100 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/485.0.0.40.94;]';
const KLUCZ = 'klucz-serwisowy-testowy';
const TABELA = 'https://kukvgsjrmrqtzhkszzum.supabase.co/rest/v1/ud_klikniecia';
const BLEDY = 'https://kukvgsjrmrqtzhkszzum.supabase.co/rest/v1/ud_errors';

async function wejscie(sciezka, {
  metoda = 'GET', naglowki = { 'user-agent': PRZEGLADARKA }, env = { SUPABASE_SERVICE_ROLE_KEY: KLUCZ },
  siec = () => new Response(null, { status: 201 }), host = 'utratadochodu.pl', reszta,
} = {}) {
  const wolane = [];
  const prawdziwy = globalThis.fetch;
  globalThis.fetch = async (adres, init = {}) => {
    wolane.push({ adres: String(adres), naglowki: new Headers(init.headers), cialo: init.body ? JSON.parse(init.body) : null });
    return siec(String(adres));
  };
  const czekaj = [];
  try {
    const url = new URL(`https://${host}${sciezka}`);
    const odp = await onRequest({
      request: new Request(url, { method: metoda, headers: naglowki }),
      params: { reszta: reszta ?? url.pathname.replace(/^\/kup-online\/?/, '').split('/').filter(Boolean) },
      env,
      waitUntil: (p) => czekaj.push(p),
    });
    await Promise.all(czekaj);
    return { odp, wolane };
  } finally {
    globalThis.fetch = prawdziwy;
  }
}

test('przekierowanie na link Leadenhall bez żadnej zmiany, bez bufora i bez indeksu', async () => {
  expect(CEL).toBe('https://utratadochodu.leadenhall.com/?employeeCode=CVRZSKkHi7');
  for (const sciezka of ['/kup-online', '/kup-online/', '/kup-online?z=kalkulator', '/kup-online/?z=blog&utm_source=x']) {
    const { odp } = await wejscie(sciezka);
    expect(odp.status, sciezka).toBe(302);
    // Ani `?z=`, ani UTM-y nie mogą dokleić się do adresu Leadenhall.
    expect(odp.headers.get('location'), sciezka).toBe(CEL);
    expect(odp.headers.get('cache-control')).toBe('no-store');
    expect(odp.headers.get('x-robots-tag')).toBe('noindex, nofollow');
  }
});

test('kliknięcie człowieka idzie do ud_klikniecia: tylko cel, źródło i flaga reklamy, klucz w nagłówkach', async () => {
  const { wolane } = await wejscie('/kup-online?z=Kalkulator');
  expect(wolane).toHaveLength(1);
  expect(wolane[0].adres).toBe(TABELA);
  expect(wolane[0].cialo).toEqual({ cel: 'leadenhall', zrodlo: 'kalkulator', platne: false });
  expect(wolane[0].naglowki.get('apikey')).toBe(KLUCZ);
  expect(wolane[0].naglowki.get('authorization')).toBe(`Bearer ${KLUCZ}`);
  expect(wolane[0].adres).not.toContain(KLUCZ);
});

test('stuknięcie w aplikacji Facebooka (bez X-Purpose) liczy się jak kliknięcie', async () => {
  const { wolane } = await wejscie('/kup-online?z=facebook', {
    naglowki: { 'user-agent': FACEBOOK_ANDROID, 'x-fb-http-engine': 'Liger' },
  });
  expect(wolane.map((w) => w.cialo)).toEqual([{ cel: 'leadenhall', zrodlo: 'facebook', platne: false }]);
});

/**
 * Wejście z reklamy (od 20.11.2026): public/zrodlo.js dokleja parametry
 * kampanii do odnośnika /kup-online. Zapisujemy `platne`, `utm_campaign`
 * i `gad_campaignid` — sam identyfikator kliknięcia nie, bo tu nie znamy
 * zgody na marketing. Do Leadenhall nic z tego nie przechodzi.
 */
const DOZWOLONE_KOLUMNY = ['cel', 'zrodlo', 'platne', 'utm_campaign', 'gad_campaignid', 'wejscie', 'odsylacz', 'utm_source'];

test('kliknięcie z reklamy: platne, kampania i gad_campaignid w wierszu — bez gclid, IP i User-Agenta', async () => {
  const { odp, wolane } = await wejscie('/kup-online?z=wniosek&gclid=Cj0KCQiA_x-1&utm_campaign=jesien26&gad_campaignid=123'
    + '&utm_source=ads&gad_source=1&gbraid=GB1&wbraid=WB1', {
    naglowki: {
      'user-agent': PRZEGLADARKA, 'cf-connecting-ip': '203.0.113.7', 'x-forwarded-for': '203.0.113.7',
      referer: 'https://utratadochodu.pl/wniosek/?gclid=Cj0KCQiA_x-1',
    },
  });
  expect(odp.status).toBe(302);
  expect(odp.headers.get('location'), 'parametry reklamy przeszły do Leadenhall').toBe(CEL);
  expect(odp.headers.get('cache-control')).toBe('no-store');
  expect(odp.headers.get('x-robots-tag')).toBe('noindex, nofollow');
  expect(wolane).toHaveLength(1);
  // Od etapu 1b `utm_source` jest zapisywane (do 09.12.2026 stało na liście zakazanych niżej):
  // bez niego kliknięcia z ChatGPT, który odsyłacza nie wysyła, nie dałoby się odróżnić od wejścia bezpośredniego.
  expect(wolane[0].cialo).toEqual({
    cel: 'leadenhall', zrodlo: 'wniosek', platne: true, utm_campaign: 'jesien26', gad_campaignid: '123', utm_source: 'ads',
  });
  const zapis = JSON.stringify(wolane[0].cialo);
  // Nagłówek Referer żądania (tu: nasza strona z gclid w adresie) nie trafia do wiersza w żadnej postaci.
  for (const zakazane of ['Cj0KCQiA_x-1', 'GB1', 'WB1', '203.0.113.7', 'Mozilla', 'gclid', 'gbraid', 'wbraid', 'utratadochodu.pl', 'odsylacz', 'wejscie']) {
    expect(zapis, `w wierszu jest ${zakazane}`).not.toContain(zakazane);
  }
  for (const klucz of Object.keys(wolane[0].cialo)) expect(DOZWOLONE_KOLUMNY).toContain(klucz);
});

test('kliknięcie z reklamy: niepoprawna kampania pominięta, reszta zapisana', async () => {
  const przypadki = [
    // [adres, oczekiwany wiersz bez celu]
    [`/kup-online?z=blog&gclid=abc&utm_campaign=${'k'.repeat(101)}`, { zrodlo: 'blog', platne: true }],
    [`/kup-online?z=blog&gclid=abc&utm_campaign=${'k'.repeat(100)}`, { zrodlo: 'blog', platne: true, utm_campaign: 'k'.repeat(100) }],
    ['/kup-online?utm_campaign=a%09b&gad_campaignid=1%202', { zrodlo: 'bezposrednio', platne: false }],
    ['/kup-online?utm_campaign=%20&gad_campaignid=', { zrodlo: 'bezposrednio', platne: false }],
    ['/kup-online?utm_campaign=%20jesien26%20', { zrodlo: 'bezposrednio', platne: false, utm_campaign: 'jesien26' }],
    [`/kup-online?gad_campaignid=${'9'.repeat(33)}`, { zrodlo: 'bezposrednio', platne: false }],
    ['/kup-online?gclid=%3Cscript%3E', { zrodlo: 'bezposrednio', platne: false }],
    ['/kup-online?gad_source=1', { zrodlo: 'bezposrednio', platne: true }],
    ['/kup-online?gbraid=x', { zrodlo: 'bezposrednio', platne: true }],
    ['/kup-online?wbraid=x', { zrodlo: 'bezposrednio', platne: true }],
    ['/kup-online?gad_campaignid=123', { zrodlo: 'bezposrednio', platne: false, gad_campaignid: '123' }],
    ['/kup-online?utm_campaign=pierwsza&utm_campaign=druga', { zrodlo: 'bezposrednio', platne: false, utm_campaign: 'pierwsza' }],
    // Kampania bez identyfikatora kliknięcia (Safari go wycina) — reklama według tej samej reguły co
    // „Google Ads" w panelu: utm_source ads/google przy utm_medium cpc/internet/paid.
    ['/kup-online?z=wniosek&utm_source=ads&utm_medium=internet&utm_campaign=UD_2026',
      { zrodlo: 'wniosek', platne: true, utm_campaign: 'UD_2026', utm_source: 'ads' }],
    // `utm_source` idzie do wiersza po trim, z zachowaną wielkością liter (jak utm_campaign).
    ['/kup-online?utm_source=%20Google%20&utm_medium=CPC', { zrodlo: 'bezposrednio', platne: true, utm_source: 'Google' }],
    ['/kup-online?utm_source=ads&utm_medium=paid', { zrodlo: 'bezposrednio', platne: true, utm_source: 'ads' }],
    ['/kup-online?utm_source=ads&utm_medium=organic', { zrodlo: 'bezposrednio', platne: false, utm_source: 'ads' }],
    ['/kup-online?utm_source=bing&utm_medium=cpc', { zrodlo: 'bezposrednio', platne: false, utm_source: 'bing' }],
    ['/kup-online?utm_source=ads', { zrodlo: 'bezposrednio', platne: false, utm_source: 'ads' }],
    [`/kup-online?utm_source=ads&utm_medium=${'c'.repeat(101)}`, { zrodlo: 'bezposrednio', platne: false, utm_source: 'ads' }],
    [`/kup-online?utm_source=${'s'.repeat(101)}`, { zrodlo: 'bezposrednio', platne: false }],
    ['/kup-online?utm_source=a%09b', { zrodlo: 'bezposrednio', platne: false }],
    ['/kup-online?utm_source=%20', { zrodlo: 'bezposrednio', platne: false }],
  ];
  for (const [adres, wiersz] of przypadki) {
    const { odp, wolane } = await wejscie(adres);
    expect(odp.headers.get('location'), adres).toBe(CEL);
    expect(wolane.map((w) => w.cialo), adres).toEqual([{ cel: 'leadenhall', ...wiersz }]);
  }
});

test('bez parametrów reklamy: platne false i żadnych kluczy kampanii', async () => {
  for (const adres of ['/kup-online', '/kup-online?z=kalkulator', '/kup-online?utm_source=newsletter&utm_medium=email']) {
    const { wolane } = await wejscie(adres);
    expect(wolane).toHaveLength(1);
    expect(wolane[0].cialo.platne, adres).toBe(false);
    expect(wolane[0].cialo, adres).not.toHaveProperty('utm_campaign');
    expect(wolane[0].cialo, adres).not.toHaveProperty('gad_campaignid');
  }
});

test('reklama() nie rzuca — licznik nie może zatrzymać przekierowania', () => {
  for (const zle of [null, undefined, {}, { get() { throw new Error('x'); } }]) {
    expect(reklama(zle)).toEqual({ platne: false });
    expect(wizyta(zle)).toEqual({});
  }
});

/**
 * Etap 1b (09.12.2026): skrypt strony dokleja do odnośnika /kup-online stronę
 * wejścia i host odsyłacza (`wejscie`, `odsylacz`). Funkcja zapisuje je razem
 * z `utm_source` — po tych samych regułach co pakiet (zgodność: zrodlo.spec.js).
 */
test('strona wejścia i odsyłacz: do wiersza idą tylko wartości z adresu, po normalizacji; link Leadenhall bez zmian', async () => {
  const przypadki = [
    ['/kup-online?z=blog&odsylacz=www.perplexity.ai&wejscie=%2Fblog%2Fx%2F',
      { zrodlo: 'blog', platne: false, wejscie: '/blog/x/', odsylacz: 'www.perplexity.ai' }],
    ['/kup-online?z=wniosek&utm_source=chatgpt.com&wejscie=%2Fblog%2Fx%2F',
      { zrodlo: 'wniosek', platne: false, wejscie: '/blog/x/', utm_source: 'chatgpt.com' }],
    ['/kup-online?gclid=abc&utm_campaign=jesien26&odsylacz=www.google.com&wejscie=%2F',
      { zrodlo: 'bezposrednio', platne: true, utm_campaign: 'jesien26', wejscie: '/', odsylacz: 'www.google.com' }],
    // Małe litery i trim — jak w pakiecie; aplikacja Google na Androidzie to nazwa pakietu, nie domena.
    ['/kup-online?odsylacz=%20WWW.Perplexity.AI%20&wejscie=%20%2FBlog%2FX%2F%20',
      { zrodlo: 'bezposrednio', platne: false, wejscie: '/blog/x/', odsylacz: 'www.perplexity.ai' }],
    ['/kup-online?odsylacz=com.google.android.googlequicksearchbox',
      { zrodlo: 'bezposrednio', platne: false, odsylacz: 'com.google.android.googlequicksearchbox' }],
    [`/kup-online?wejscie=%2F${'a'.repeat(150)}&odsylacz=${'a'.repeat(100)}`,
      { zrodlo: 'bezposrednio', platne: false, wejscie: `/${'a'.repeat(150)}`, odsylacz: 'a'.repeat(100) }],
    // Pierwsze wystąpienie, jak przy pozostałych parametrach.
    ['/kup-online?wejscie=%2Fa%2F&wejscie=%2Fb%2F', { zrodlo: 'bezposrednio', platne: false, wejscie: '/a/' }],
    // Poza wzorcem — pominięte, reszta wiersza zapisana.
    [`/kup-online?wejscie=%2F${'a'.repeat(151)}&odsylacz=${'a'.repeat(101)}`, { zrodlo: 'bezposrednio', platne: false }],
    ['/kup-online?wejscie=%2F%2Fevil.example%2F', { zrodlo: 'bezposrednio', platne: false }],
    ['/kup-online?wejscie=%2Fa%2F%2Fb%2F', { zrodlo: 'bezposrednio', platne: false }],
    ['/kup-online?wejscie=blog%2Fx%2F', { zrodlo: 'bezposrednio', platne: false }],
    ['/kup-online?wejscie=%2Fa.pdf', { zrodlo: 'bezposrednio', platne: false }],
    ['/kup-online?wejscie=%2Fa%3Fgclid%3Dabc', { zrodlo: 'bezposrednio', platne: false }],
    ['/kup-online?wejscie=https%3A%2F%2Futratadochodu.pl%2F', { zrodlo: 'bezposrednio', platne: false }],
    ['/kup-online?wejscie=&odsylacz=', { zrodlo: 'bezposrednio', platne: false }],
    ['/kup-online?odsylacz=https%3A%2F%2Fwww.perplexity.ai%2Fsearch%3Fq%3Dtajne', { zrodlo: 'bezposrednio', platne: false }],
    ['/kup-online?odsylacz=www.perplexity.ai%2Fsearch', { zrodlo: 'bezposrednio', platne: false }],
    ['/kup-online?odsylacz=x.pl%3A8443', { zrodlo: 'bezposrednio', platne: false }],
    ['/kup-online?odsylacz=jan%40x.pl', { zrodlo: 'bezposrednio', platne: false }],
    ["/kup-online?odsylacz=x.pl';drop%20table", { zrodlo: 'bezposrednio', platne: false }],
  ];
  for (const [adres, wiersz] of przypadki) {
    const { odp, wolane } = await wejscie(adres);
    expect(odp.status, adres).toBe(302);
    expect(odp.headers.get('location'), adres).toBe(CEL);
    expect(odp.headers.get('cache-control'), adres).toBe('no-store');
    expect(wolane.map((w) => w.cialo), adres).toEqual([{ cel: 'leadenhall', ...wiersz }]);
    expect(JSON.stringify(wolane[0].cialo), adres).not.toMatch(/tajne|\/search|gclid/);
    for (const klucz of Object.keys(wolane[0].cialo)) expect(DOZWOLONE_KOLUMNY, adres).toContain(klucz);
  }
});

test('nagłówek Referer żądania nie jest źródłem: bez parametrów w adresie wiersz nie ma strony wejścia ani odsyłacza', async () => {
  for (const referer of ['https://www.perplexity.ai/search?q=tajne', 'https://utratadochodu.pl/blog/x/?q=tajne', 'https://chatgpt.com/']) {
    const { odp, wolane } = await wejscie('/kup-online?z=blog', { naglowki: { 'user-agent': PRZEGLADARKA, referer } });
    expect(odp.headers.get('location')).toBe(CEL);
    expect(wolane.map((w) => w.cialo), referer).toEqual([{ cel: 'leadenhall', zrodlo: 'blog', platne: false }]);
  }
});

test('źródło: biała lista znaków, reszta to „inne", brak to „bezposrednio"', () => {
  expect(zrodlo(null)).toBe('bezposrednio');
  expect(zrodlo('')).toBe('bezposrednio');
  expect(zrodlo('mail-2026-11')).toBe('mail-2026-11');
  expect(zrodlo(' BLOG ')).toBe('blog');
  for (const zle of ['<script>', 'a b', 'ź', 'x'.repeat(33), "kalkulator';drop table"]) {
    expect(zrodlo(zle), zle).toBe('inne');
  }
  // Ta sama reguła stoi w CHECK tabeli.
  const migracja = readFileSync('../../supabase/migrations/20261111101126_klikniecia.sql', 'utf8');
  expect(migracja).toContain("check (zrodlo ~ '^[a-z0-9-]{1,32}$')");
});

test('nie liczą się: HEAD, prefetch, roboty, podglądy linków, pusty User-Agent, podgląd pages.dev', async () => {
  const przypadki = {
    HEAD: { metoda: 'HEAD' },
    'prefetch Chrome': { naglowki: { 'user-agent': PRZEGLADARKA, 'sec-purpose': 'prefetch;prerender' } },
    'prefetch Safari': { naglowki: { 'user-agent': PRZEGLADARKA, purpose: 'prefetch' } },
    'podgląd w aplikacji Facebooka (post na ekranie)': {
      naglowki: { 'user-agent': FACEBOOK_ANDROID, 'x-purpose': 'preview', 'x-fb-http-engine': 'Liger' },
    },
    Googlebot: { naglowki: { 'user-agent': 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)' } },
    bingbot: { naglowki: { 'user-agent': 'Mozilla/5.0 (compatible; bingbot/2.0)' } },
    WhatsApp: { naglowki: { 'user-agent': 'WhatsApp/2.23.20.0' } },
    Messenger: { naglowki: { 'user-agent': 'facebookexternalhit/1.1' } },
    Slack: { naglowki: { 'user-agent': 'Slackbot-LinkExpanding 1.0' } },
    curl: { naglowki: { 'user-agent': 'curl/8.5.0' } },
    'bez User-Agenta': { naglowki: {} },
    'pages.dev': { host: 'abc123.utratadochodu.pages.dev' },
  };
  for (const [nazwa, opcje] of Object.entries(przypadki)) {
    const { odp, wolane } = await wejscie('/kup-online?z=blog', opcje);
    expect(odp.status, nazwa).toBe(302);
    expect(odp.headers.get('location'), nazwa).toBe(CEL);
    expect(wolane, `${nazwa} — liczy się jak kliknięcie`).toEqual([]);
  }
});

test('awaria bazy nie zatrzymuje klienta, a zostawia ślad w ud_errors', async () => {
  const awarie = {
    '500': () => new Response('awaria', { status: 500 }),
    'brak tabeli (404)': () => new Response('{}', { status: 404 }),
    'zerwane połączenie': () => { throw new TypeError('fetch failed'); },
  };
  for (const [nazwa, awaria] of Object.entries(awarie)) {
    const siec = (adres) => (adres === TABELA ? awaria() : new Response(null, { status: 201 }));
    const { odp, wolane } = await wejscie('/kup-online', { siec });
    expect(odp.status, nazwa).toBe(302);
    expect(odp.headers.get('location'), nazwa).toBe(CEL);
    expect(wolane.map((w) => w.adres), nazwa).toEqual([TABELA, BLEDY]);
    expect(wolane[1].cialo.source).toBe('kup-online');
    expect(wolane[1].cialo.message).toMatch(/^Kliknięcie nie zapisane: /);
  }
  // Także gdy i dziennik błędów nie odpowiada — nic nie wybucha.
  const { odp } = await wejscie('/kup-online', { siec: () => { throw new TypeError('fetch failed'); } });
  expect(odp.status).toBe(302);
});

/**
 * Portal wdrożony przed migracją 20261120100000 (push wdraża go od razu): baza
 * nie zna `platne`, `utm_campaign`, `gad_campaignid` i odrzuca CAŁY wiersz
 * kodem PGRST204. Bez ponowienia przepadałoby każde kliknięcie, nie tylko
 * z reklamy — licznik stałby, a ud_errors dostawałby wpis na kliknięcie.
 */
const BRAK_KOLUMNY = () => new Response(JSON.stringify({
  code: 'PGRST204', details: null, hint: null, message: "Could not find the 'platne' column of 'ud_klikniecia' in the schema cache",
}), { status: 400, headers: { 'Content-Type': 'application/json' } });

test('baza bez nowych kolumn (PGRST204): drugi zapis samym celem i źródłem, bez wpisu w ud_errors', async () => {
  for (const adres of ['/kup-online?z=kalkulator', '/kup-online?z=wniosek&gclid=abc&utm_campaign=jesien26&gad_campaignid=123']) {
    let proby = 0;
    const siec = (url) => (url === TABELA && (proby += 1) === 1 ? BRAK_KOLUMNY() : new Response(null, { status: 201 }));
    const { odp, wolane } = await wejscie(adres, { siec });
    expect(odp.status, adres).toBe(302);
    expect(odp.headers.get('location'), adres).toBe(CEL);
    expect(wolane.map((w) => w.adres), adres).toEqual([TABELA, TABELA]);
    expect(Object.keys(wolane[0].cialo), adres).toContain('platne');
    expect(wolane[1].cialo, adres).toEqual({ cel: 'leadenhall', zrodlo: adres.includes('wniosek') ? 'wniosek' : 'kalkulator' });
    expect(wolane[1].naglowki.get('apikey')).toBe(KLUCZ);
  }
});

test('ponowienie tylko przy PGRST204: inny błąd 400 i porażka drugiego zapisu idą do ud_errors', async () => {
  // CHECK tabeli (23514) to nie brak kolumny — ponowienie ukryłoby rozjazd reguł z bazą.
  const check = () => new Response(JSON.stringify({ code: '23514', message: 'violates check constraint' }), { status: 400 });
  let r = await wejscie('/kup-online?z=blog', { siec: (url) => (url === TABELA ? check() : new Response(null, { status: 201 })) });
  expect(r.wolane.map((w) => w.adres)).toEqual([TABELA, BLEDY]);
  expect(r.wolane[1].cialo.message).toBe('Kliknięcie nie zapisane: HTTP 400');
  // 400 bez JSON-a też nie jest brakiem kolumny.
  r = await wejscie('/kup-online?z=blog', { siec: (url) => (url === TABELA ? new Response('<html>', { status: 400 }) : new Response(null, { status: 201 })) });
  expect(r.wolane.map((w) => w.adres)).toEqual([TABELA, BLEDY]);
  // Drugi zapis też pada — ślad w ud_errors z jego statusem.
  let proby = 0;
  r = await wejscie('/kup-online?z=blog', {
    siec: (url) => (url !== TABELA ? new Response(null, { status: 201 })
      : (proby += 1) === 1 ? BRAK_KOLUMNY() : new Response('awaria', { status: 503 })),
  });
  expect(r.odp.status).toBe(302);
  expect(r.wolane.map((w) => w.adres)).toEqual([TABELA, TABELA, BLEDY]);
  expect(r.wolane[2].cialo.message).toBe('Kliknięcie nie zapisane: HTTP 503');
});

/**
 * Etap 1b: zapis schodzi po stopniach. Portal bywa wdrożony przed migracją
 * (etap 1: pięć dni), a strona wejścia i odsyłacz są przy większości kliknięć —
 * ani baza bez nowych kolumn, ani rozjazd naszej reguły z CHECK-iem nie może
 * zatrzymać licznika.
 */
const Z_WIZYTA = '/kup-online?z=blog&gclid=abc&utm_campaign=jesien26&utm_source=ads&odsylacz=www.perplexity.ai&wejscie=%2Fblog%2Fx%2F';
const PELNY = {
  cel: 'leadenhall', zrodlo: 'blog', platne: true, utm_campaign: 'jesien26',
  wejscie: '/blog/x/', odsylacz: 'www.perplexity.ai', utm_source: 'ads',
};
const BEZ_WIZYTY = { cel: 'leadenhall', zrodlo: 'blog', platne: true, utm_campaign: 'jesien26' };
const odmowa = (kod, status = 400) => () => new Response(JSON.stringify({ code: kod, message: 'x' }), {
  status, headers: { 'Content-Type': 'application/json' },
});
/** Sieć, która na kolejne zapisy do ud_klikniecia odpowiada kolejnymi pozycjami listy (potem 201). */
const kolejno = (...odpowiedzi) => {
  let i = 0;
  return (url) => (url === TABELA && i < odpowiedzi.length ? odpowiedzi[i++]() : new Response(null, { status: 201 }));
};

test('baza po migracji 1b: jeden zapis pełnym wierszem', async () => {
  const { wolane } = await wejscie(Z_WIZYTA);
  expect(wolane.map((w) => w.adres)).toEqual([TABELA]);
  expect(wolane[0].cialo).toEqual(PELNY);
});

test('baza bez kolumn etapu 1b (PGRST204): drugi zapis bez strony wejścia, odsyłacza i utm_source — bez wpisu w ud_errors', async () => {
  const { odp, wolane } = await wejscie(Z_WIZYTA, { siec: kolejno(BRAK_KOLUMNY) });
  expect(odp.status).toBe(302);
  expect(odp.headers.get('location')).toBe(CEL);
  expect(wolane.map((w) => w.adres)).toEqual([TABELA, TABELA]);
  expect(wolane[0].cialo).toEqual(PELNY);
  // Kolumny etapu 1 zostają: „z reklamy" liczy się dalej.
  expect(wolane[1].cialo).toEqual(BEZ_WIZYTY);
});

test('baza sprzed obu migracji: trzeci zapis samym celem i źródłem — bez wpisu w ud_errors', async () => {
  const { wolane } = await wejscie(Z_WIZYTA, { siec: kolejno(BRAK_KOLUMNY, BRAK_KOLUMNY) });
  expect(wolane.map((w) => w.adres)).toEqual([TABELA, TABELA, TABELA]);
  expect(wolane.map((w) => w.cialo)).toEqual([PELNY, BEZ_WIZYTY, { cel: 'leadenhall', zrodlo: 'blog' }]);
});

test('CHECK odrzuca wiersz ze stroną wejścia: kliknięcie zapisane bez niej, a rozjazd reguł widać w ud_errors', async () => {
  let r = await wejscie(Z_WIZYTA, { siec: kolejno(odmowa('23514')) });
  expect(r.odp.headers.get('location')).toBe(CEL);
  expect(r.wolane.map((w) => w.adres)).toEqual([TABELA, TABELA, BLEDY]);
  expect(r.wolane[1].cialo).toEqual(BEZ_WIZYTY);
  expect(r.wolane[2].cialo).toEqual({
    source: 'kup-online', level: 'error', message: 'Kliknięcie zapisane bez strony wejścia i odsyłacza: HTTP 400 (23514)',
  });
  // 400 bez JSON-a: też próbujemy bez nowych kolumn, też zostaje ślad.
  r = await wejscie(Z_WIZYTA, { siec: kolejno(() => new Response('<html>', { status: 400 })) });
  expect(r.wolane.map((w) => w.adres)).toEqual([TABELA, TABELA, BLEDY]);
  expect(r.wolane[2].cialo.message).toBe('Kliknięcie zapisane bez strony wejścia i odsyłacza: HTTP 400');
  // Ślad nie niesie wartości z adresu (te wpisuje odwiedzający).
  expect(JSON.stringify(r.wolane[2].cialo)).not.toMatch(/perplexity|blog|jesien26/);
});

test('stopnie zapisu nie ukrywają awarii: drugi zapis też odrzucony, 5xx i brak odpowiedzi idą do ud_errors', async () => {
  // Wiersz bez nowych kolumn też łamie CHECK — to już nie jest sprawa etapu 1b.
  let r = await wejscie(Z_WIZYTA, { siec: kolejno(odmowa('23514'), odmowa('23514')) });
  expect(r.wolane.map((w) => w.adres)).toEqual([TABELA, TABELA, BLEDY]);
  expect(r.wolane[2].cialo.message).toBe('Kliknięcie nie zapisane: HTTP 400');
  // Brak kolumn 1b, a potem awaria: ślad ze statusem drugiego zapisu.
  r = await wejscie(Z_WIZYTA, { siec: kolejno(BRAK_KOLUMNY, () => new Response('awaria', { status: 503 })) });
  expect(r.wolane.map((w) => w.adres)).toEqual([TABELA, TABELA, BLEDY]);
  expect(r.wolane[2].cialo.message).toBe('Kliknięcie nie zapisane: HTTP 503');
  // 5xx, 401 i 404 na pierwszym zapisie to nie odmowa wiersza — bez ponowienia.
  for (const status of [500, 503, 401, 404]) {
    r = await wejscie(Z_WIZYTA, { siec: kolejno(() => new Response('{}', { status })) });
    expect(r.wolane.map((w) => w.adres), String(status)).toEqual([TABELA, BLEDY]);
    expect(r.wolane[1].cialo.message, String(status)).toBe(`Kliknięcie nie zapisane: HTTP ${status}`);
  }
  // Zerwane połączenie: też bez ponowienia (kliknięcie mogło się zapisać).
  r = await wejscie(Z_WIZYTA, { siec: kolejno(() => { throw new TypeError('fetch failed'); }) });
  expect(r.odp.status).toBe(302);
  expect(r.wolane.map((w) => w.adres)).toEqual([TABELA, BLEDY]);
  expect(r.wolane[1].cialo.message).toBe('Kliknięcie nie zapisane: fetch failed');
});

test('przekierowanie nie czeka na zapis w bazie', async () => {
  // Baza, która nie odpowiada nigdy: odpowiedź musi wyjść mimo to.
  const prawdziwy = globalThis.fetch;
  globalThis.fetch = () => new Promise(() => {});
  try {
    const odp = await Promise.race([
      onRequest({
        request: new Request('https://utratadochodu.pl/kup-online', { headers: { 'user-agent': PRZEGLADARKA } }),
        params: {}, env: { SUPABASE_SERVICE_ROLE_KEY: KLUCZ }, waitUntil: () => {},
      }),
      new Promise((_, nie) => setTimeout(() => nie(new Error('przekierowanie czeka na bazę')), 1000)),
    ]);
    expect(odp.status).toBe(302);
  } finally {
    globalThis.fetch = prawdziwy;
  }
});

test('bez klucza serwisowego: przekierowanie działa, nic nie idzie do bazy', async () => {
  const { odp, wolane } = await wejscie('/kup-online', { env: {} });
  expect(odp.status).toBe(302);
  expect(wolane).toEqual([]);
});

test('inne metody i dalsze człony adresu', async () => {
  for (const metoda of ['POST', 'PUT', 'DELETE']) {
    const { odp, wolane } = await wejscie('/kup-online', { metoda });
    expect(odp.status, metoda).toBe(405);
    expect(odp.headers.get('allow')).toBe('GET, HEAD');
    expect(wolane).toEqual([]);
  }
  const { odp, wolane } = await wejscie('/kup-online/cokolwiek');
  expect(odp.status).toBe(404);
  expect(wolane).toEqual([]);
});

test('middleware przepuszcza przekierowanie bez zmian', async () => {
  const { odp } = await wejscie('/kup-online');
  const wynik = await middleware({
    request: new Request('https://utratadochodu.pl/kup-online', { headers: { Accept: 'text/html' } }),
    next: async () => odp,
  });
  expect(wynik.status).toBe(302);
  expect(wynik.headers.get('location')).toBe(CEL);
  expect(wynik.headers.get('link')).toBeNull();
});

/**
 * Ramka „Zakup online” na /wniosek/ (src/lib/kupOnline.ts, wariant A z 12.11.2026):
 * statyczna, w bocznej kolumnie, POZA kreatorem — link nie może trafić do wyspy
 * ani formularza (ścieżka, którą wpływają pieniądze). Przełącznik
 * KUP_ONLINE_NA_STRONIE czeka na akceptację tekstu przez prawnika: przy `false`
 * linku nie ma w buildzie, przy `true` ramka jest sprawdzana w całości.
 */
test.describe('ramka „Zakup online” na /wniosek/', () => {
  const html = () => readFileSync('dist/wniosek/index.html', 'utf8');

  test('miejsce w liczniku przechodzi białą listę i nie zlewa się z „inne” ani „bezposrednio”', () => {
    expect(zrodlo(KUP_ONLINE_MIEJSCE)).toBe(KUP_ONLINE_MIEJSCE);
    expect(['inne', 'bezposrednio']).not.toContain(KUP_ONLINE_MIEJSCE);
    expect(KUP_ONLINE.adres).toBe(`/kup-online?z=${KUP_ONLINE_MIEJSCE}`);
  });

  test('tekst: Leadenhall to coverholder Lloyd’s, a online to inne warunki niż oferta', () => {
    expect(KUP_ONLINE.opis).toContain(FIRMA.coverholderzyWg.leadenhall);
    expect(KUP_ONLINE.opis).toContain('(coverholder) Lloyd’s');
    expect(KUP_ONLINE.opis).not.toMatch(/ubezpieczyciel/i);
    expect(KUP_ONLINE.opis).toContain('Mogą się różnić od wariantów z oferty');
    // Zakres: online WYŁĄCZNIE okresowa niezdolność (OWU LW050/LW051 TTD), reszta tylko we wniosku.
    expect(KUP_ONLINE.zakres.online).toBe('tylko okresowa niezdolność do pracy (miesięczne świadczenie)');
    expect(KUP_ONLINE.zakres.tylkoWOfercie).toContain('trwała niezdolność do pracy');
    expect(KUP_ONLINE.zakres.tylkoWOfercie).toContain('śmierć / inwalidztwo');
    expect(KUP_ONLINE.zakres.online).not.toMatch(/trwał|śmier/);
    // Bez obietnicy zachowania wniosku: w przeglądarkach aplikacji link otwiera się w tym samym widoku.
    expect(KUP_ONLINE.dopisek).not.toMatch(/zostanie otwarty|pozostanie/);
  });

  test('kreator nie ma linku na żadnym kroku — źródła i bundel, nie tylko HTML z SSR', () => {
    // SSR wyspy pokazuje tylko krok „kontakt”; pozostałe kroki powstają po hydratacji,
    // więc sam HTML nie wystarcza. Link w kreatorze = wyjście ze ścieżki pieniędzy.
    const zakazane = /kup-online|kupOnline|KUP_ONLINE/;
    expect(readFileSync('src/components/Wniosek.svelte', 'utf8')).not.toMatch(zakazane);
    const katalog = '../../packages/wniosek/src';
    for (const plik of readdirSync(katalog)) {
      expect(readFileSync(`${katalog}/${plik}`, 'utf8'), plik).not.toMatch(zakazane);
    }
    const bundle = readdirSync('dist/_astro').filter((f) => /^Wniosek\..*\.js$/.test(f));
    expect(bundle.length).toBeGreaterThan(0);
    for (const plik of bundle) expect(readFileSync(`dist/_astro/${plik}`, 'utf8'), plik).not.toContain('/kup-online');
  });

  test('przełącznik: wyłączony — linku nie ma; włączony — jedna ramka w <aside>, poza kreatorem', () => {
    const h = html();
    const linki = h.match(/href="\/kup-online[^"]*"/g) ?? [];
    if (!KUP_ONLINE_NA_STRONIE) {
      expect(linki, 'ramka wyłączona, a link jest w buildzie').toEqual([]);
      expect(h).not.toContain('data-kup-online');
      expect(h, 'ślad ramki w HTML-u (komentarz, tekst) mimo wyłączonego przełącznika').not.toMatch(/Zakup online|Leadenhall:/);
      return;
    }
    expect(linki).toEqual([`href="${KUP_ONLINE.adres}"`]);
    const aside = h.slice(h.indexOf('<aside'), h.indexOf('</aside>'));
    expect(aside).toContain(`href="${KUP_ONLINE.adres}"`);
    expect(aside).toContain(FIRMA.coverholderzyWg.leadenhall);
    expect(aside, 'zakres online nie jest wyróżniony w ramce').toContain('data-kup-online-zakres');
    expect(aside).toContain(KUP_ONLINE.zakres.online);
    const wyspa = h.slice(h.indexOf('<astro-island'), h.indexOf('</astro-island>'));
    expect(wyspa, 'link w wyspie kreatora').not.toContain('/kup-online');
    const a = aside.match(/<a[^>]*href="\/kup-online[^"]*"[^>]*>/)[0];
    expect(a).toMatch(/target="_blank"/);
    expect(a).toMatch(/rel="[^"]*noopener[^"]*"/);
    expect(a).toMatch(/rel="[^"]*nofollow[^"]*"/);
  });

  test('układ: obok kreatora przy 1440 px, pod „Dalej” przy 390 px, ukryta przy linku agenta', async ({ page }) => {
    test.skip(!KUP_ONLINE_NA_STRONIE, 'ramka wyłączona przełącznikiem KUP_ONLINE_NA_STRONIE');
    // Atrapa zamiast prawdziwego Turnstile — wynik nie zależy od sieci (jak w podmioty.spec.js).
    await page.route('**/turnstile/v0/api.js', (r) => r.fulfill({
      contentType: 'application/javascript',
      body: 'window.turnstile={render(){return "w1"},remove(){},getResponse(){return ""},reset(){}};',
    }));
    const ramka = page.locator('[data-kup-online]');
    const dalej = page.getByRole('button', { name: 'Dalej' });

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/wniosek/');
    await expect(ramka).toBeVisible();
    const [r, d] = [await ramka.boundingBox(), await dalej.boundingBox()];
    expect(r.x, 'ramka ma stać w prawej kolumnie').toBeGreaterThan(d.x + d.width);

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/wniosek/');
    const [r2, d2] = [await ramka.boundingBox(), await dalej.boundingBox()];
    expect(r2.y, 'na telefonie ramka ma być pod kreatorem').toBeGreaterThan(d2.y + d2.height);
    const szerokosc = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(szerokosc).toBeLessThanOrEqual(390);

    // Link agenta: klient zostaje przy agencie, ramki nie ma.
    await page.goto('/wniosek/?agent=7');
    await expect(dalej).toBeVisible();
    await expect(ramka).toHaveCount(0);
  });
});
