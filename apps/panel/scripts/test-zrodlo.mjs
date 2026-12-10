/**
 * Test reguły źródła klienta — src/lib/zrodlo.js.
 *
 *   pnpm test:zrodlo
 *
 * Reguła decyduje, ile wniosków i ile składek właściciel przypisze reklamie.
 * Pomyłka nic nie wywala: daje złą liczbę i złą decyzję o budżecie kampanii.
 * Do tego pilnujemy, żeby identyfikator kliknięcia (gclid, gbraid, wbraid)
 * nigdy nie wyszedł z funkcji, które karmią przeglądarkę agenta.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  BEZ_KAMPANII, BEZ_UTM_SOURCE, ETYKIETY_ZRODLA, KLASY_ZRODLA, KLUCZE_ZRODLA, OPIS_BRAKU, adresWejscia, bezIdentyfikatorow,
  BEZ_STRONY, POZOSTALE_STRONY, STRON_NA_RODZAJ, doPrzegladarki, opisZrodla, rodzajZrodla, zrodlaWStatystykach,
} from '../src/lib/zrodlo.js';

import { APP_VERSION } from '../src/lib/version.js';

const ZRODLO_JS = readFileSync(new URL('../src/lib/zrodlo.js', import.meta.url), 'utf8');
const APP_CSS = readFileSync(new URL('../src/routes/app.css', import.meta.url), 'utf8');

// Nieudany test nie przerywa pozostałych (widać wszystkie czerwone naraz), ale wynik jest wtedy czerwony.
let ok = 0;
const bledy = [];
const test = (nazwa, fn) => {
  try { fn(); ok += 1; console.log(`  ✓ ${nazwa}`); } catch (e) {
    bledy.push(nazwa);
    console.log(`  ✘ ${nazwa}\n    ${String(e?.message ?? e).split('\n').slice(0, 8).join('\n    ')}`);
  }
};
const klucz = (k) => rodzajZrodla(k).klucz;

// Adres kampanii UD_2026 z dokumentacji + gclid, który dokleja Google.
const KAMPANIA = {
  utm_source: 'ads', utm_medium: 'internet', utm_campaign: 'jesien26', utm_content: 'reklama', utm_term: 'utratadochodu',
  platne: true, zgoda_marketing: true, gclid: 'Cj0KCQiA-SEKRET_gclid',
};

test('a) platne === true → Google Ads (także bez utm)', () => {
  assert.deepEqual(rodzajZrodla({ zrodlo: KAMPANIA }), { klucz: 'ads', etykieta: 'Google Ads' });
  assert.equal(klucz({ zrodlo: { platne: true, zgoda_marketing: false } }), 'ads');
  assert.equal(klucz({ zrodlo: { platne: true, zgoda_marketing: false, gad_source: '1' } }), 'ads');
});

test('a) utm_source ads/google przy medium cpc/internet/paid → Google Ads, także bez platne', () => {
  for (const s of ['ads', 'google']) {
    for (const m of ['cpc', 'internet', 'paid']) {
      assert.equal(klucz({ zrodlo: { utm_source: s, utm_medium: m, platne: false, zgoda_marketing: false } }), 'ads', `${s}/${m}`);
    }
  }
});

test('a) wielkość liter i odstępy w utm_source/utm_medium nie mają znaczenia', () => {
  assert.equal(klucz({ zrodlo: { utm_source: '  Google ', utm_medium: 'CPC\t', platne: false } }), 'ads');
  assert.equal(klucz({ zrodlo: { utm_source: 'ADS', utm_medium: ' Internet', platne: false } }), 'ads');
});

test('a) ads/google przy innym medium albo bez medium to NIE reklama płatna', () => {
  assert.deepEqual(rodzajZrodla({ zrodlo: { utm_source: 'google', utm_medium: 'organic', platne: false } }),
    { klucz: 'inne', etykieta: 'Inne: google' });
  assert.deepEqual(rodzajZrodla({ zrodlo: { utm_source: 'ads', platne: false } }), { klucz: 'inne', etykieta: 'Inne: ads' });
  assert.equal(klucz({ zrodlo: { utm_source: 'bing', utm_medium: 'cpc', platne: false } }), 'inne');
});

test('a) platne tylko jako prawdziwe true — "true", 1, "tak" się nie liczą', () => {
  for (const p of ['true', 1, 'tak', 'yes', {}]) {
    assert.equal(klucz({ zrodlo: { platne: p, utm_source: 'newsletter' } }), 'inne', JSON.stringify(p));
  }
});

test('b) link agenta (affiliate_code_used) → Link agenta', () => {
  assert.deepEqual(rodzajZrodla({ zrodlo: null, affiliate_code_used: 'AG7' }), { klucz: 'agent', etykieta: 'Link agenta' });
  assert.equal(klucz({ affiliate_code_used: '  7 ' }), 'agent');
});

test('b) pusty, biały albo nie-napis kod agenta się nie liczy', () => {
  for (const kod of ['', '   ', null, undefined, 7, ['AG7'], { kod: 'AG7' }]) {
    assert.equal(klucz({ affiliate_code_used: kod }), 'brak', JSON.stringify(kod));
  }
});

test('pierwszeństwo: reklama wygrywa z linkiem agenta', () => {
  assert.equal(klucz({ zrodlo: { platne: true }, affiliate_code_used: 'AG7' }), 'ads');
  assert.equal(klucz({ zrodlo: { utm_source: 'google', utm_medium: 'cpc', platne: false }, affiliate_code_used: 'AG7' }), 'ads');
});

test('pierwszeństwo: link agenta wygrywa z innym utm_source i z „Inne" bez utm_source', () => {
  assert.equal(klucz({ zrodlo: { utm_source: 'facebook', platne: false }, affiliate_code_used: 'AG7' }), 'agent');
  assert.equal(klucz({ zrodlo: { utm_campaign: 'x', platne: false }, affiliate_code_used: 'AG7' }), 'agent');
});

test('c) inny utm_source → „Inne: <utm_source>", przycięty, wielkość liter zachowana, najwyżej 40 znaków', () => {
  assert.deepEqual(rodzajZrodla({ zrodlo: { utm_source: '  Newsletter ', platne: false } }),
    { klucz: 'inne', etykieta: 'Inne: Newsletter' });
  const dlugi = 'x'.repeat(100);
  const e = rodzajZrodla({ zrodlo: { utm_source: dlugi } }).etykieta;
  assert.equal(Array.from(e.replace('Inne: ', '')).length, 40);
  assert.ok(e.endsWith('…'));
  // Emoji nie rozpada się na pół (skracanie po punktach kodowych).
  const emoji = rodzajZrodla({ zrodlo: { utm_source: '😀'.repeat(50) } }).etykieta;
  assert.ok(!/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(emoji), 'samotny surogat');
});

test('d) zrodlo bez utm_source → „Inne" (wizyta oznaczona, tylko nie wiadomo skąd)', () => {
  assert.deepEqual(rodzajZrodla({ zrodlo: { utm_campaign: 'jesien26', platne: false, zgoda_marketing: false } }),
    { klucz: 'inne', etykieta: 'Inne' });
  assert.deepEqual(rodzajZrodla({ zrodlo: { gad_campaignid: '123', platne: false } }), { klucz: 'inne', etykieta: 'Inne' });
  assert.deepEqual(rodzajZrodla({ zrodlo: { utm_source: '   ', platne: false } }), { klucz: 'inne', etykieta: 'Inne' });
  assert.deepEqual(rodzajZrodla({ zrodlo: { utm_source: 42, platne: false } }), { klucz: 'inne', etykieta: 'Inne' });
});

test('e) bez zrodlo → „Brak danych"', () => {
  assert.deepEqual(rodzajZrodla({}), { klucz: 'brak', etykieta: 'Brak danych' });
  assert.deepEqual(rodzajZrodla({ zrodlo: null, affiliate_code_used: null }), { klucz: 'brak', etykieta: 'Brak danych' });
});

test('śmieci zamiast zrodlo (napis, tablica, liczba) → jak brak; śmieci zamiast klienta nie rzucają', () => {
  for (const z of ['ads', '{"platne":true}', ['platne'], [{ platne: true }], 1, true, 0]) {
    assert.equal(klucz({ zrodlo: z }), 'brak', JSON.stringify(z));
  }
  for (const k of [null, undefined, 'klient', 5, [], true]) {
    assert.deepEqual(rodzajZrodla(k), { klucz: 'brak', etykieta: 'Brak danych' }, JSON.stringify(k));
    assert.equal(opisZrodla(k).klucz, 'brak');
  }
});

test('zrodlo z form_data (karta klienta czyta cały wiersz) — ta sama reguła', () => {
  assert.equal(klucz({ form_data: { zrodlo: KAMPANIA } }), 'ads');
  assert.equal(klucz({ form_data: { zrodlo: { utm_source: 'mail', platne: false } }, affiliate_code_used: '' }), 'inne');
  assert.equal(klucz({ form_data: 'tekst' }), 'brak');
  assert.equal(klucz({ form_data: [1, 2] }), 'brak');
  assert.equal(klucz({ form_data: null, affiliate_code_used: 'AG' }), 'agent');
  // Pole `zrodlo` (z PostgREST) ma pierwszeństwo przed form_data — także gdy jest null.
  assert.equal(klucz({ zrodlo: null, form_data: { zrodlo: KAMPANIA } }), 'brak');
});

test('opisZrodla: kampania = utm_campaign, bez niej gad_campaignid; słowo = utm_term', () => {
  assert.deepEqual(opisZrodla({ zrodlo: KAMPANIA }),
    { klucz: 'ads', etykieta: 'Google Ads', kampania: 'jesien26', slowo: 'utratadochodu', wejscie: null, odsylacz: null });
  assert.deepEqual(opisZrodla({ zrodlo: { platne: true, gad_source: '1', gad_campaignid: '23071977' } }),
    { klucz: 'ads', etykieta: 'Google Ads', kampania: '23071977', slowo: null, wejscie: null, odsylacz: null });
  assert.equal(opisZrodla({ zrodlo: { platne: true, utm_campaign: '  ', gad_campaignid: '5' } }).kampania, '5',
    'pusta kampania utm nie zasłania gad_campaignid');
  assert.deepEqual(opisZrodla({ affiliate_code_used: 'AG7' }),
    { klucz: 'agent', etykieta: 'Link agenta', kampania: null, slowo: null, wejscie: null, odsylacz: null });
  assert.deepEqual(opisZrodla({}), { klucz: 'brak', etykieta: 'Brak danych', kampania: null, slowo: null, wejscie: null, odsylacz: null });
  assert.equal(opisZrodla({ zrodlo: { utm_campaign: 12, utm_term: ['x'] } }).kampania, null);
  assert.equal(opisZrodla({ zrodlo: { utm_campaign: 12, utm_term: ['x'] } }).slowo, null);
});

test('identyfikatory kliknięcia nigdy nie wychodzą z rodzajZrodla ani opisZrodla', () => {
  const z = { ...KAMPANIA, gbraid: 'GBRAID-SEKRET', wbraid: 'WBRAID-SEKRET' };
  for (const wynik of [rodzajZrodla({ zrodlo: z }), opisZrodla({ zrodlo: z }), opisZrodla({ form_data: { zrodlo: z } })]) {
    const tekst = JSON.stringify(wynik);
    assert.ok(!/SEKRET|gclid|gbraid|wbraid/.test(tekst), tekst);
  }
});

test('bezIdentyfikatorow: wycina gclid/gbraid/wbraid z zrodlo i z wierzchu, resztę zostawia, oryginału nie rusza', () => {
  const fd = { full_name: 'Anna', gclid: 'WIERZCH', zrodlo: { ...KAMPANIA, gbraid: 'G', wbraid: 'W' }, med_heart: 'no' };
  const czysty = bezIdentyfikatorow(fd);
  assert.deepEqual(czysty, {
    full_name: 'Anna', med_heart: 'no',
    zrodlo: { utm_source: 'ads', utm_medium: 'internet', utm_campaign: 'jesien26', utm_content: 'reklama',
              utm_term: 'utratadochodu', platne: true, zgoda_marketing: true },
  });
  assert.ok(!JSON.stringify(czysty).includes('SEKRET'));
  assert.equal(fd.zrodlo.gclid, KAMPANIA.gclid, 'oryginał nietknięty');
  assert.equal(fd.gclid, 'WIERZCH');
});

test('bezIdentyfikatorow: dziwne form_data przechodzi bez zmian i bez wyjątku', () => {
  for (const fd of [null, undefined, 'tekst', 5, [1, 2]]) assert.deepEqual(bezIdentyfikatorow(fd), fd);
  assert.deepEqual(bezIdentyfikatorow({ zrodlo: 'ads' }), { zrodlo: 'ads' });
  assert.deepEqual(bezIdentyfikatorow({}), {});
});

// ── Etap 1b: odsyłacz i strona wejścia (Asystent AI, Wyszukiwarka) ───────────
// Reguła decyduje, które podstrony właściciel uzna za „polecane przez AI".
// Tabele domen są zamknięte — każdy wiersz ma tu swój przypadek.
const zOds = (odsylacz, reszta = {}) => ({ zrodlo: { platne: false, zgoda_marketing: false, odsylacz, ...reszta } });
const zUtm = (utm_source, reszta = {}) => ({ zrodlo: { platne: false, zgoda_marketing: false, utm_source, ...reszta } });
const ai = (domena) => ({ klucz: 'ai', etykieta: `Asystent AI: ${domena}` });
const szukaj = (nazwa) => ({ klucz: 'wyszukiwarka', etykieta: `Wyszukiwarka: ${nazwa}` });
const inne = (co) => ({ klucz: 'inne', etykieta: co === undefined ? 'Inne' : `Inne: ${co}` });

test('1b: sześć rodzajów w stałej kolejności, etykiety i klasy plakietek dla każdego', () => {
  assert.deepEqual(KLUCZE_ZRODLA, ['ads', 'agent', 'ai', 'wyszukiwarka', 'inne', 'brak']);
  assert.deepEqual(ETYKIETY_ZRODLA, { ads: 'Google Ads', agent: 'Link agenta', ai: 'Asystent AI', wyszukiwarka: 'Wyszukiwarka',
    inne: 'Inne', brak: 'Brak danych' });
  assert.deepEqual(KLASY_ZRODLA, { ads: 'badge-chosen', agent: 'badge-sent', ai: 'badge-ai', wyszukiwarka: 'badge-szukaj',
    inne: 'badge-viewed', brak: 'badge-draft' });
});

// Asystenci: [domena kanoniczna (etykieta), hosty odsyłacza, wartości utm_source].
const ASYSTENCI = [
  ['chatgpt.com', ['chatgpt.com', 'www.chatgpt.com', 'chat.openai.com', 'com.openai.chatgpt'], ['chatgpt.com', 'openai']],
  ['perplexity.ai', ['perplexity.ai', 'www.perplexity.ai'], ['perplexity', 'perplexity.ai']],
  ['gemini.google.com', ['gemini.google.com', 'bard.google.com'], ['gemini', 'geminiforbusiness']],
  ['copilot.microsoft.com', ['copilot.microsoft.com', 'copilot.com', 'www.copilot.com', 'copilot.cloud.microsoft', 'm365.cloud.microsoft'],
    ['copilot.com', 'copilot.com-chat']],
  ['claude.ai', ['claude.ai', 'www.claude.ai'], []],
  ['grok.com', ['grok.com', 'www.grok.com'], []],
  ['chat.deepseek.com', ['chat.deepseek.com'], []],
  ['meta.ai', ['meta.ai', 'www.meta.ai'], []],
  ['chat.mistral.ai', ['chat.mistral.ai'], []],
  ['duck.ai', ['duck.ai'], []],
  ['you.com', ['you.com', 'www.you.com'], []],
];

test('1b e) odsyłacz asystenta → „Asystent AI: <domena kanoniczna>" — każdy wiersz tabeli, także www., subdomena i kropka na końcu', () => {
  for (const [kanon, hosty] of ASYSTENCI) {
    for (const h of hosty) {
      assert.deepEqual(rodzajZrodla(zOds(h)), ai(kanon), h);
      assert.deepEqual(rodzajZrodla(zOds(`${h}.`)), ai(kanon), `${h}. (kropka końcowa)`);
    }
  }
  // Subdomena domeny z tabeli to ten sam asystent; nazwa pakietu aplikacji — tylko dokładnie.
  assert.deepEqual(rodzajZrodla(zOds('labs.perplexity.ai')), ai('perplexity.ai'));
  assert.deepEqual(rodzajZrodla(zOds('x.com.openai.chatgpt')), inne('x.com.openai.chatgpt'));
});

test('1b c) utm_source asystenta → „Asystent AI" — dokładne wartości z tabeli i postać hosta; wielkość liter i odstępy bez znaczenia', () => {
  for (const [kanon, hosty, utm] of ASYSTENCI) {
    for (const u of utm) {
      assert.deepEqual(rodzajZrodla(zUtm(u)), ai(kanon), u);
      assert.deepEqual(rodzajZrodla(zUtm(`  ${u.toUpperCase()}\t`)), ai(kanon), `${u} wielkimi literami`);
    }
    // utm_source w postaci hosta pasującego do domeny asystenta (tak oznacza się ChatGPT: utm_source=chatgpt.com).
    for (const h of hosty) assert.deepEqual(rodzajZrodla(zUtm(h)), ai(kanon), `utm_source=${h}`);
  }
  assert.deepEqual(rodzajZrodla(zUtm('ChatGPT.com')), ai('chatgpt.com'));
  assert.deepEqual(rodzajZrodla({ form_data: { zrodlo: { utm_source: 'chatgpt.com', platne: false, zgoda_marketing: false } } }), ai('chatgpt.com'),
    'trzy wnioski sprzed 1b (samo utm_source=chatgpt.com) przechodzą z „Inne" do „Asystent AI"');
});

test('1b c/d) utm_source spoza tabeli zostaje „Inne: <utm_source>" — także nazwy bez kropki, których tabela nie wymienia', () => {
  // Zamknięta tabela: „chatgpt", „claude", „copilot" (bez .com) NIE są w niej — wynik zapisany wprost.
  assert.deepEqual(rodzajZrodla(zUtm('ChatGPT')), inne('ChatGPT'));
  assert.deepEqual(rodzajZrodla(zUtm('chatgpt-ads')), inne('chatgpt-ads'));
  assert.deepEqual(rodzajZrodla(zUtm('claude')), inne('claude'));
  assert.deepEqual(rodzajZrodla(zUtm('copilot')), inne('copilot'));
  assert.deepEqual(rodzajZrodla(zUtm('evil-chatgpt.com')), inne('evil-chatgpt.com'));
  assert.deepEqual(rodzajZrodla(zUtm('chatgpt.com.evil.example')), inne('chatgpt.com.evil.example'));
  assert.deepEqual(rodzajZrodla(zUtm('notperplexity')), inne('notperplexity'));
  // utm_source wyszukiwarki to nie odsyłacz: zostaje „Inne" (wyszukiwarkę poznajemy wyłącznie po odsyłaczu).
  assert.deepEqual(rodzajZrodla(zUtm('google')), inne('google'));
  assert.deepEqual(rodzajZrodla(zUtm('www.google.com')), inne('www.google.com'));
  assert.deepEqual(rodzajZrodla(zUtm('bing', { utm_medium: 'organic' })), inne('bing'));
});

// Wyszukiwarki: [nazwa (etykieta), hosty].
const WYSZUKIWARKI = [
  ['Google', ['google.com', 'www.google.com', 'www.google.pl', 'google.pl', 'google.co.uk', 'www.google.co.uk', 'www.google.com.ua', 'www.google.de']],
  ['Google (aplikacja)', ['com.google.android.googlequicksearchbox']],
  ['Bing', ['bing.com', 'www.bing.com', 'cn.bing.com']],
  ['DuckDuckGo', ['duckduckgo.com', 'html.duckduckgo.com']],
  ['Yahoo', ['search.yahoo.com', 'pl.search.yahoo.com', 'r.search.yahoo.com']],
  ['Ecosia', ['ecosia.org', 'www.ecosia.org']],
  ['Startpage', ['startpage.com', 'www.startpage.com']],
  ['Qwant', ['qwant.com', 'www.qwant.com']],
  ['Brave', ['search.brave.com']],
  ['Yandex', ['yandex.ru', 'www.yandex.ru', 'yandex.com', 'yandex.com.tr', 'ya.ru']],
  ['Seznam', ['search.seznam.cz']],
  ['Kagi', ['kagi.com', 'www.kagi.com']],
];

test('1b e) odsyłacz wyszukiwarki → „Wyszukiwarka: <nazwa>" — każdy wiersz tabeli; Google tylko google.<tld> i www.google.<tld>', () => {
  for (const [nazwa, hosty] of WYSZUKIWARKI) {
    for (const h of hosty) {
      assert.deepEqual(rodzajZrodla(zOds(h)), szukaj(nazwa), h);
      assert.deepEqual(rodzajZrodla(zOds(`${h}.`)), szukaj(nazwa), `${h}. (kropka końcowa)`);
    }
  }
});

test('1b pułapki: cudze domeny, poczta i portale to „Inne: <host>", nie asystent i nie wyszukiwarka', () => {
  for (const h of ['evil-chatgpt.com', 'chatgpt.com.evil.example', 'notclaude.ai', 'notgoogle.com', 'notbing.com', 'mail.google.com',
    'news.google.com', 'docs.google.com', 'google.com.evil.example', 'google.evil.example', 'bing.com.evil.example', 'mail.yahoo.com',
    'yahoo.com', 'poczta.wp.pl', 'wp.pl', 'outlook.live.com', 'mail.yandex.ru', 'brave.com', 'seznam.cz', 'openai.com',
    'microsoft.com', 'app.utratadochodu.pl', 'utratadochodu.leadenhall.com', 'l.messenger.com', 'l.facebook.com',
    'com.google.android.gm', 'googlequicksearchbox', 'localhost', '192.168.0.5']) {
    assert.deepEqual(rodzajZrodla(zOds(h)), inne(h), h);
  }
  // Gemini to asystent, choć stoi pod google.com — asystenci są sprawdzani przed wyszukiwarkami.
  assert.deepEqual(rodzajZrodla(zOds('gemini.google.com')), ai('gemini.google.com'));
  // „www." z przodu nie należy do nazwy: jeden zapis hosta w etykiecie.
  assert.deepEqual(rodzajZrodla(zOds('www.onet.pl')), inne('onet.pl'));
  assert.deepEqual(rodzajZrodla(zOds('onet.pl.')), inne('onet.pl'));
});

test('1b etykieta z hosta: najwyżej 40 znaków po „Inne: " (odznaka na liście nie łamie wiersza)', () => {
  const dlugi = `${'a'.repeat(96)}.com`;                      // 100 znaków — najdłuższy poprawny odsyłacz
  const e = rodzajZrodla(zOds(dlugi)).etykieta;
  assert.ok(e.startsWith('Inne: a') && e.endsWith('…'), e);
  assert.equal(Array.from(e.replace('Inne: ', '')).length, 40);
  // Najdłuższa etykieta asystenta z tabeli mieści się bez skracania.
  assert.equal(rodzajZrodla(zOds('copilot.microsoft.com')).etykieta, 'Asystent AI: copilot.microsoft.com');
});

test('1b kolejność: utm_source asystenta z poprawnym odsyłaczem SPOZA asystentów → rodzaj według odsyłacza', () => {
  // ChatGPT odsyłacza nie podaje; link z utm_source=chatgpt.com otwarty z Messengera albo z Google
  // to link podany dalej albo zaindeksowany, nie polecenie asystenta.
  assert.deepEqual(rodzajZrodla(zUtm('chatgpt.com', { odsylacz: 'l.messenger.com' })), inne('l.messenger.com'));
  assert.deepEqual(rodzajZrodla(zUtm('chatgpt.com', { odsylacz: 'www.google.com' })), szukaj('Google'));
  assert.deepEqual(rodzajZrodla(zUtm('perplexity', { odsylacz: 'www.bing.com' })), szukaj('Bing'));
  // Odsyłacz asystenta (także innego) niczego nie zmienia: zostaje asystent z utm_source.
  assert.deepEqual(rodzajZrodla(zUtm('chatgpt.com', { odsylacz: 'chatgpt.com' })), ai('chatgpt.com'));
  assert.deepEqual(rodzajZrodla(zUtm('chatgpt.com', { odsylacz: 'www.perplexity.ai' })), ai('chatgpt.com'));
  // Odsyłacz niepoprawny = brak odsyłacza: utm_source asystenta dalej daje asystenta.
  for (const zly of ['WWW.Google.com', ' www.google.com', 42, ['www.google.com'], '', 'https://www.google.com/']) {
    assert.deepEqual(rodzajZrodla(zUtm('chatgpt.com', { odsylacz: zly })), ai('chatgpt.com'), JSON.stringify(zly));
  }
});

test('1b kolejność: inny utm_source wygrywa z odsyłaczem; reklama i link agenta wygrywają ze wszystkim', () => {
  assert.deepEqual(rodzajZrodla(zUtm('newsletter', { odsylacz: 'chatgpt.com' })), inne('newsletter'));
  assert.deepEqual(rodzajZrodla(zUtm('newsletter', { odsylacz: 'www.google.com' })), inne('newsletter'));
  assert.deepEqual(rodzajZrodla(zUtm('facebook', { odsylacz: 'l.facebook.com' })), inne('facebook'));
  assert.equal(klucz({ zrodlo: { platne: true, odsylacz: 'www.google.com' } }), 'ads');
  assert.equal(klucz({ zrodlo: { platne: true, odsylacz: 'chatgpt.com', utm_source: 'chatgpt.com' } }), 'ads');
  assert.equal(klucz({ zrodlo: { utm_source: 'ads', utm_medium: 'internet', platne: false, odsylacz: 'chatgpt.com' } }), 'ads');
  assert.equal(klucz({ ...zOds('chatgpt.com'), affiliate_code_used: 'AG7' }), 'agent');
  assert.equal(klucz({ ...zUtm('chatgpt.com'), affiliate_code_used: 'AG7' }), 'agent');
  assert.equal(klucz({ ...zOds('www.google.com'), affiliate_code_used: 'AG7' }), 'agent');
});

test('1b zbiór wejść dających „Google Ads" nie zmienił się ani o jeden przypadek (licznik /kup-online liczy `platne` tą samą regułą)', () => {
  // Reguła sprzed 1b, zapisana tu niezależnie: platne === true albo utm ads/google przy medium cpc/internet/paid.
  const staraReklama = (z) => z.platne === true
    || (['ads', 'google'].includes(String(typeof z.utm_source === 'string' ? z.utm_source : '').trim().toLowerCase())
      && ['cpc', 'internet', 'paid'].includes(String(typeof z.utm_medium === 'string' ? z.utm_medium : '').trim().toLowerCase()));
  let przypadkow = 0;
  let reklam = 0;
  for (const utm_source of [undefined, 'ads', 'Google', ' google ', 'chatgpt.com', 'openai', 'newsletter', 'bing', '', 42]) {
    for (const utm_medium of [undefined, 'cpc', 'Internet', 'paid', 'organic', 'email', '']) {
      for (const platne of [true, false, 'true', undefined]) {
        for (const odsylacz of [undefined, 'www.google.com', 'chatgpt.com', 'l.messenger.com', 'WWW.X.PL', 7]) {
          for (const strona_wejscia of [undefined, '/blog/x/', '//evil']) {
            for (const affiliate_code_used of [null, 'AG7']) {
              const z = { utm_source, utm_medium, platne, odsylacz, strona_wejscia, zgoda_marketing: false };
              const jest = klucz({ zrodlo: z, affiliate_code_used }) === 'ads';
              assert.equal(jest, staraReklama(z), JSON.stringify({ z, affiliate_code_used }));
              przypadkow += 1;
              if (jest) reklam += 1;
            }
          }
        }
      }
    }
  }
  assert.ok(przypadkow > 5000 && reklam > 1000 && reklam < przypadkow, `${reklam} z ${przypadkow}`);
});

// Wartości, które form-submit przepuści (kopiuje ciało żądania), a które nie są hostem
// zapisanym przez portal: liczą się jak brak odsyłacza. BEZ trim i BEZ zamiany wielkości
// liter — dokładnie tak waliduje je SQL statystyk (inaczej lista i Statystyki się rozjadą).
const ZLE_ODSYLACZE = ['WWW.Perplexity.AI', 'Chatgpt.com', ' www.perplexity.ai', 'www.perplexity.ai ', 'www.perplexity.ai\t',
  'www.perplexity.ai\n', '\nwww.perplexity.ai', `${'a'.repeat(89)}.chatgpt.com`, 'https://chatgpt.com/', 'chatgpt.com/x', 'chatgpt.com:443',
  'chat gpt.com', 'ćhatgpt.com', 'chatgpt_x.com', '', 42, 0, true, null, ['chatgpt.com'], { host: 'chatgpt.com' }];

test('1b wartości trudne w `odsylacz` (wielkie litery, spacje, tabulator, 101 znaków, liczba, tablica) → jak bez odsyłacza', () => {
  for (const zly of ZLE_ODSYLACZE) {
    assert.deepEqual(rodzajZrodla(zOds(zly)), inne(), `rodzaj: ${JSON.stringify(zly)}`);
    assert.equal(opisZrodla(zOds(zly)).odsylacz, null, `opis: ${JSON.stringify(zly)}`);
    assert.deepEqual(rodzajZrodla(zUtm('newsletter', { odsylacz: zly })), inne('newsletter'));
  }
  // Granica długości: 100 znaków przechodzi, 101 nie.
  const sto = `${'a'.repeat(88)}.chatgpt.com`;
  assert.equal(sto.length, 100);
  assert.deepEqual(rodzajZrodla(zOds(sto)), ai('chatgpt.com'));
  assert.equal(opisZrodla(zOds(sto)).odsylacz, sto);
  // Same kropki pasują do wzorca (SQL też je przepuści), ale hosta nie nazywają: rodzaj jak bez odsyłacza.
  for (const kropki of ['.', '..']) {
    assert.deepEqual(rodzajZrodla(zOds(kropki)), inne(), kropki);
    assert.deepEqual(rodzajZrodla(zUtm('chatgpt.com', { odsylacz: kropki })), ai('chatgpt.com'), kropki);
    assert.equal(opisZrodla(zOds(kropki)).odsylacz, kropki, 'wartość pasuje do wzorca co do znaku');
  }
  // Nazwy pól, których portal nie zapisuje, nie są odsyłaczem.
  assert.deepEqual(rodzajZrodla({ zrodlo: { platne: false, referrer: 'chatgpt.com', odsylacz_host: 'chatgpt.com' } }), inne());
});

test('1b f) `zrodlo` bez utm_source i bez poprawnego odsyłacza → „Inne" — także z samą stroną wejścia', () => {
  assert.deepEqual(rodzajZrodla({ zrodlo: { strona_wejscia: '/blog/x/', platne: false, zgoda_marketing: false } }), inne());
  assert.deepEqual(rodzajZrodla({ zrodlo: { utm_campaign: 'x', strona_wejscia: '/blog/x/', platne: false } }), inne());
});

const DOBRE_WEJSCIA = ['/', '/blog/x/', '/uk/wniosek/', '/a_b-c/1', '/wniosek/', `/${'a'.repeat(150)}`];
const ZLE_WEJSCIA = ['//evil', '//evil.example', '//evil/x/', '/a//b/', '/a/b//', 'javascript:alert(1)', '/a?b=1', '/a#b', '/A/', '/Blog/x/',
  '/a b/', ' /a/', '/a/ ', '/a/\n', '\n/a/', '/a/\t', `/${'a'.repeat(151)}`, 'blog/x/', 'https://utratadochodu.pl/blog/x/', '/a.b', '/llms.txt',
  '/\\evil', '/ą/', '/%2f%2fevil', '', 42, 0, true, null, ['/a/'], { sciezka: '/a/' }];

test('1b opisZrodla: `wejscie` i `odsylacz` tylko jako napis pasujący do wzorca CO DO ZNAKU; reszta → null', () => {
  assert.deepEqual(opisZrodla(zOds('www.perplexity.ai', { strona_wejscia: '/blog/nowotwory-utrata-dochodu-b2b/' })),
    { klucz: 'ai', etykieta: 'Asystent AI: perplexity.ai', kampania: null, slowo: null,
      wejscie: '/blog/nowotwory-utrata-dochodu-b2b/', odsylacz: 'www.perplexity.ai' });
  assert.deepEqual(opisZrodla(zUtm('chatgpt.com', { strona_wejscia: '/kalkulator/', utm_campaign: 'k', utm_term: 's' })),
    { klucz: 'ai', etykieta: 'Asystent AI: chatgpt.com', kampania: 'k', slowo: 's', wejscie: '/kalkulator/', odsylacz: null });
  for (const dobre of DOBRE_WEJSCIA) assert.equal(opisZrodla(zOds('www.google.com', { strona_wejscia: dobre })).wejscie, dobre, dobre);
  for (const zle of ZLE_WEJSCIA) {
    assert.equal(opisZrodla(zOds('www.google.com', { strona_wejscia: zle })).wejscie, null, JSON.stringify(zle));
    // Zła strona wejścia nie psuje rodzaju ani odsyłacza.
    assert.equal(opisZrodla(zOds('www.google.com', { strona_wejscia: zle })).odsylacz, 'www.google.com');
  }
  // Reklama i link agenta też niosą stronę wejścia i odsyłacz (karta je pokazuje).
  assert.deepEqual(opisZrodla({ zrodlo: { platne: true, odsylacz: 'www.google.com', strona_wejscia: '/' }, affiliate_code_used: 'AG7' }),
    { klucz: 'ads', etykieta: 'Google Ads', kampania: null, slowo: null, wejscie: '/', odsylacz: 'www.google.com' });
  // Parametr adresu nazywa się `wejscie`, pole wniosku — `strona_wejscia`; panel czyta tylko pole wniosku.
  assert.equal(opisZrodla({ zrodlo: { platne: false, wejscie: '/blog/x/' } }).wejscie, null);
});

test('1b adresWejscia: stały początek https://utratadochodu.pl + zwalidowana ścieżka; nic innego nie staje się odnośnikiem', () => {
  assert.equal(adresWejscia('/blog/x/'), 'https://utratadochodu.pl/blog/x/');
  assert.equal(adresWejscia('/'), 'https://utratadochodu.pl/');
  for (const dobre of DOBRE_WEJSCIA) {
    const adres = adresWejscia(dobre);
    assert.equal(adres, `https://utratadochodu.pl${dobre}`);
    const u = new URL(adres);
    assert.deepEqual([u.origin, u.pathname, u.search, u.hash], ['https://utratadochodu.pl', dobre, '', ''], dobre);
  }
  for (const zle of [...ZLE_WEJSCIA, undefined]) assert.equal(adresWejscia(zle), null, JSON.stringify(zle));
  // Licznik z przekierowaniem i pliki: tekst zostaje, odnośnika nie ma (kliknięcie właściciela
  // w /kup-online dopisałoby wiersz do licznika i przeniosło go do Leadenhall).
  for (const bez of ['/kup-online', '/kup-online/', '/kup-online/x', '/pobierz/abc', '/owu/leadenhall-utrata-dochodu', '/media/x-cover-800']) {
    assert.equal(adresWejscia(bez), null, bez);
    assert.equal(opisZrodla(zOds('www.google.com', { strona_wejscia: bez })).wejscie, bez, 'tekst zostaje w opisie');
  }
  assert.equal(adresWejscia('/pobierzmy/'), 'https://utratadochodu.pl/pobierzmy/');
  // Odnośnik składa się wyłącznie przez sklejenie — w pliku reguły nie ma parsera adresów.
  assert.ok(!/new URL\(/.test(ZRODLO_JS), 'zrodlo.js nie może budować adresu przez new URL(wartość, baza)');
});

test('1b zrodlo.js zostaje czystym plikiem bez importów (importuje go też test portalu)', () => {
  assert.ok(!/^\s*import\s/m.test(ZRODLO_JS), 'instrukcja import w zrodlo.js');
  assert.ok(!/\bimport\(/.test(ZRODLO_JS), 'import() w zrodlo.js');
  assert.ok(!/\brequire\(/.test(ZRODLO_JS));
});

test('1b rodzajZrodla zwraca DOKŁADNIE { klucz, etykieta } — dla każdej gałęzi', () => {
  for (const k of [{ zrodlo: KAMPANIA }, { affiliate_code_used: 'AG7' }, zUtm('chatgpt.com'), zOds('www.perplexity.ai'), zOds('www.google.com'),
    zOds('onet.pl'), zUtm('newsletter'), { zrodlo: { platne: false } }, {}, null]) {
    assert.deepEqual(Object.keys(rodzajZrodla(k)), ['klucz', 'etykieta'], JSON.stringify(k));
    assert.deepEqual(Object.keys(opisZrodla(k)), ['klucz', 'etykieta', 'kampania', 'slowo', 'wejscie', 'odsylacz'], JSON.stringify(k));
    assert.ok(KLUCZE_ZRODLA.includes(rodzajZrodla(k).klucz));
  }
});

test('1b doPrzegladarki: form_data dla karty bez identyfikatorów kliknięcia i bez niezwalidowanych odsylacz/strona_wejscia', () => {
  const fd = { full_name: 'Anna', gclid: 'WIERZCH', med_heart: 'no',
    zrodlo: { ...KAMPANIA, odsylacz: 'www.google.com', strona_wejscia: '/blog/x/' } };
  assert.deepEqual(doPrzegladarki(fd), { full_name: 'Anna', med_heart: 'no',
    zrodlo: { utm_source: 'ads', utm_medium: 'internet', utm_campaign: 'jesien26', utm_content: 'reklama', utm_term: 'utratadochodu',
      platne: true, zgoda_marketing: true, odsylacz: 'www.google.com', strona_wejscia: '/blog/x/' } });
  assert.equal(fd.zrodlo.gclid, KAMPANIA.gclid, 'oryginał nietknięty');
  // Podrobione wartości (pełny adres z cudzym zapytaniem, „//host", skrypt) nie jadą do przeglądarki agenta.
  const podrobione = doPrzegladarki({ zrodlo: { platne: false, odsylacz: 'https://www.perplexity.ai/search?q=TAJNE-PYTANIE',
    strona_wejscia: '//evil.example/TAJNE', utm_source: 'x' } });
  assert.deepEqual(podrobione, { zrodlo: { platne: false, utm_source: 'x' } });
  assert.ok(!JSON.stringify(podrobione).includes('TAJNE'));
  for (const zly of ZLE_ODSYLACZE) assert.ok(!('odsylacz' in doPrzegladarki({ zrodlo: { odsylacz: zly } }).zrodlo), JSON.stringify(zly));
  for (const zle of ZLE_WEJSCIA) assert.ok(!('strona_wejscia' in doPrzegladarki({ zrodlo: { strona_wejscia: zle } }).zrodlo), JSON.stringify(zle));
  for (const smiec of [null, undefined, 'tekst', 5, [1, 2]]) assert.deepEqual(doPrzegladarki(smiec), smiec);
  assert.deepEqual(doPrzegladarki({ zrodlo: 'ads' }), { zrodlo: 'ads' });
});

test('1b OPIS_BRAKU: jedno zdanie o „Brak danych" — bez wyszukiwarki (ma własny rodzaj) i z aplikacjami bez odsyłacza', () => {
  assert.equal(typeof OPIS_BRAKU, 'string');
  assert.ok(OPIS_BRAKU.length > 60 && OPIS_BRAKU.length < 400, String(OPIS_BRAKU.length));
  assert.ok(!/wyszukiwark/i.test(OPIS_BRAKU), 'wejście z wyszukiwarki z odsyłaczem ma własny rodzaj');
  assert.match(OPIS_BRAKU, /Brak danych/);
  assert.match(OPIS_BRAKU, /odsyłacz/);
  assert.match(OPIS_BRAKU, /20\.11\.2026/);
  assert.match(OPIS_BRAKU, /\.$/);
});

// Kontrast WCAG tekst/tło plakietek rodzaju źródła, policzony z app.css (odznaka ma 0,72 rem).
const kolorCss = (wartosc) => {
  const v = wartosc.trim();
  const zmienna = /^var\((--[a-z0-9-]+)\)$/.exec(v);
  const hex = zmienna ? new RegExp(`${zmienna[1]}:\\s*(#[0-9a-fA-F]{3,6})`).exec(APP_CSS)?.[1] : v;
  assert.match(String(hex), /^#[0-9a-fA-F]{6}$/, `kolor „${wartosc}" nieczytelny`);
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
};
const luminancja = ([r, g, b]) => [r, g, b].map((c) => c / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
  .reduce((s, c, i) => s + c * [0.2126, 0.7152, 0.0722][i], 0);
const kontrast = (a, b) => { const [x, y] = [luminancja(a), luminancja(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

test('1b plakietki rodzaju: każda klasa z KLASY_ZRODLA jest w app.css i ma kontrast tekst/tło ≥ 4,5:1; nowe kolory różnią się od zajętych', () => {
  const tla = new Map();
  for (const [k, klasa] of Object.entries(KLASY_ZRODLA)) {
    const regula = new RegExp(`\\.${klasa}\\s*\\{([^}]*)\\}`).exec(APP_CSS)?.[1];
    assert.ok(regula, `brak .${klasa} w app.css`);
    const tlo = /background:\s*([^;]+);/.exec(regula)?.[1];
    const tekst = /(?:^|;|\s)color:\s*([^;]+);/.exec(regula)?.[1];
    assert.ok(tlo && tekst, `.${klasa}: ${regula}`);
    const wsp = kontrast(kolorCss(tlo), kolorCss(tekst));
    assert.ok(wsp >= 4.5, `.${klasa} (${k}): kontrast ${wsp.toFixed(2)}:1`);
    tla.set(k, kolorCss(tlo).join(','));
  }
  assert.equal(new Set(tla.values()).size, KLUCZE_ZRODLA.length, 'każdy rodzaj ma własny kolor tła');
});

// ── Statystyki według źródła ─────────────────────────────────────────────────
// Grupy tak, jak oddaje je ud_leady_statystyki_zrodla (utm_* już małymi literami).
const g = (klucze, miary) => ({
  platne: false, utm_source: null, utm_medium: null, link_agenta: false, ma_zrodlo: false, kampania: null, odsylacz: null,
  wnioski: 0, sprzedaze: 0, z_danymi: 0, skladka_roczna_suma: 0, prowizja_suma: 0, bez_stawki: 0, ...klucze, ...miary,
});

test('statystyki: sześć wierszy zawsze w kolejności Google Ads, Link agenta, Asystent AI, Wyszukiwarka, Inne, Brak danych — także z zerami', () => {
  const { wiersze, razem } = zrodlaWStatystykach([]);
  assert.deepEqual(wiersze.map((w) => w.klucz), ['ads', 'agent', 'ai', 'wyszukiwarka', 'inne', 'brak']);
  assert.deepEqual(wiersze.map((w) => w.klucz), KLUCZE_ZRODLA);
  assert.deepEqual(wiersze.map((w) => w.etykieta), KLUCZE_ZRODLA.map((k) => ETYKIETY_ZRODLA[k]));
  for (const w of wiersze) assert.equal(w.wnioski + w.sprzedaze, 0);
  assert.equal(razem.wnioski, 0);
  assert.deepEqual(zrodlaWStatystykach(null).razem, razem);
});

test('statystyki: rodzaj z tej samej reguły, sumy w wierszach, podwiersze kampanii i utm_source, Razem', () => {
  const { wiersze, razem } = zrodlaWStatystykach([
    g({ ma_zrodlo: true, platne: true, utm_source: 'ads', utm_medium: 'internet', kampania: 'jesien26' },
      { wnioski: 3, sprzedaze: 1, z_danymi: 1, skladka_roczna_suma: 3000.1, prowizja_suma: 450.2 }),
    g({ ma_zrodlo: true, platne: false, utm_source: 'google', utm_medium: 'cpc', kampania: 'jesien26' },
      { wnioski: 1, sprzedaze: 1, z_danymi: 1, skladka_roczna_suma: 1000.2, prowizja_suma: 0, bez_stawki: 1 }),
    g({ ma_zrodlo: true, platne: true, kampania: null }, { wnioski: 1 }),
    g({ ma_zrodlo: true, platne: true, link_agenta: true, kampania: '998877' }, { wnioski: 1, sprzedaze: 1, z_danymi: 1, skladka_roczna_suma: 500, prowizja_suma: 50 }),
    g({ link_agenta: true }, { wnioski: 2, sprzedaze: 1, z_danymi: 1, skladka_roczna_suma: 2000, prowizja_suma: 300 }),
    g({ ma_zrodlo: true, link_agenta: true, utm_source: 'facebook' }, { wnioski: 1 }),
    g({ ma_zrodlo: true, utm_source: 'facebook', utm_medium: 'social' }, { wnioski: 2, sprzedaze: 1, z_danymi: 1, skladka_roczna_suma: 1000, bez_stawki: 1 }),
    g({ ma_zrodlo: true, utm_source: 'newsletter' }, { wnioski: 3 }),
    g({ ma_zrodlo: true, kampania: 'x' }, { wnioski: 1 }),
    g({}, { wnioski: 4, sprzedaze: 3, z_danymi: 2, skladka_roczna_suma: 2200, prowizja_suma: 160 }),
  ]);
  const w = Object.fromEntries(wiersze.map((x) => [x.klucz, x]));
  assert.deepEqual([w.ads.wnioski, w.ads.sprzedaze, w.ads.skladka_roczna_suma, w.ads.prowizja_suma, w.ads.bez_stawki], [6, 3, 4500.3, 500.2, 1]);
  assert.deepEqual(w.ads.pod.map((p) => [p.etykieta, p.wnioski, p.sprzedaze]),
    [['jesien26', 4, 2], ['998877', 1, 1], [BEZ_KAMPANII, 1, 0]], 'kampanie: najwięcej wniosków + sprzedaży pierwsze');
  assert.deepEqual([w.agent.wnioski, w.agent.sprzedaze, w.agent.skladka_roczna_suma], [3, 1, 2000]);
  assert.deepEqual(w.agent.pod, [], 'link agenta bez podwierszy');
  assert.deepEqual([w.inne.wnioski, w.inne.sprzedaze, w.inne.bez_stawki], [6, 1, 1]);
  // facebook 2 + 1 sprzedaż = newsletter 3 + 0 → remis, alfabetycznie; FaceBook z linkiem agenta jest w „Link agenta".
  assert.deepEqual(w.inne.pod.map((p) => [p.etykieta, p.wnioski]), [['facebook', 2], ['newsletter', 3], [BEZ_UTM_SOURCE, 1]]);
  assert.deepEqual([w.brak.wnioski, w.brak.sprzedaze, w.brak.z_danymi], [4, 3, 2]);
  assert.deepEqual(w.brak.pod, []);
  // Razem = suma wszystkich grup; grosze bez ogona zmiennoprzecinkowego.
  assert.deepEqual([razem.wnioski, razem.sprzedaze, razem.z_danymi, razem.skladka_roczna_suma, razem.prowizja_suma, razem.bez_stawki],
    [19, 8, 7, 9700.3, 960.2, 2]);
  assert.equal(wiersze.reduce((s, x) => s + x.wnioski, 0), razem.wnioski, 'wiersze sumują się do Razem');
});

test('statystyki: dwie długie kampanie o tym samym początku to dwa podwiersze z unikalnym kluczem', () => {
  const a = `${'k'.repeat(70)}-A`;
  const b = `${'k'.repeat(70)}-B`;
  const { wiersze } = zrodlaWStatystykach([
    g({ ma_zrodlo: true, platne: true, kampania: a }, { wnioski: 1 }),
    g({ ma_zrodlo: true, platne: true, kampania: b }, { wnioski: 1 }),
    g({ ma_zrodlo: true, platne: true, kampania: BEZ_KAMPANII }, { wnioski: 1 }),
    g({ ma_zrodlo: true, platne: true }, { wnioski: 1 }),
  ]);
  const pod = wiersze.find((w) => w.klucz === 'ads').pod;
  assert.equal(pod.length, 4, 'prawdziwa kampania o nazwie „bez nazwy kampanii" nie zlewa się z brakiem nazwy');
  assert.equal(new Set(pod.map((p) => p.klucz)).size, 4);
  assert.ok(pod.every((p) => Array.from(p.etykieta).length <= 60));
});

test('statystyki: wartość ponad 100 znaków (spreparowany wniosek) nie jedzie w całości w danych strony', () => {
  // form-submit kopiuje ciało żądania do form_data bez limitu; SQL tnie do 100, a tu klucz
  // podwiersza też — gdyby SQL tego nie zrobił (stara wersja funkcji), 2 MB nie trafia do przeglądarki.
  const wielkie = 'K'.repeat(2_000_000);
  const wynik = zrodlaWStatystykach([
    g({ ma_zrodlo: true, platne: true, kampania: wielkie }, { wnioski: 1 }),
    g({ ma_zrodlo: true, utm_source: 'ź'.repeat(2_000_000) }, { wnioski: 1 }),
  ]);
  const ads = wynik.wiersze.find((w) => w.klucz === 'ads');
  const inne = wynik.wiersze.find((w) => w.klucz === 'inne');
  assert.equal(ads.pod.length, 1);
  assert.equal(inne.pod.length, 1);
  for (const p of [...ads.pod, ...inne.pod]) {
    assert.ok(Array.from(p.klucz).length <= 100, `klucz ma ${p.klucz.length} znaków`);
    assert.ok(Array.from(p.etykieta).length <= 60);
  }
  assert.ok(JSON.stringify(wynik).length < 2_000, `dane strony: ${JSON.stringify(wynik).length} znaków`);
  // Do 100 znaków klucz to cała wartość (tyle przepuszcza portal) — bez „…".
  const sto = 'k'.repeat(100);
  assert.equal(zrodlaWStatystykach([g({ ma_zrodlo: true, platne: true, kampania: sto }, { wnioski: 1 })])
    .wiersze.find((w) => w.klucz === 'ads').pod[0].klucz, sto);
});

test('statystyki: kwoty jako napisy (numeric z bazy) i śmieci w grupach', () => {
  const { wiersze, razem } = zrodlaWStatystykach([
    g({ ma_zrodlo: true, platne: true }, { sprzedaze: 1, skladka_roczna_suma: '1200.50', prowizja_suma: '120.05' }),
    null, 'grupa', 7, [],
    g({}, { wnioski: 'abc', skladka_roczna_suma: null }),
  ]);
  assert.equal(wiersze.find((w) => w.klucz === 'ads').skladka_roczna_suma, 1200.5);
  assert.equal(razem.prowizja_suma, 120.05);
  assert.equal(razem.wnioski, 0);
});

test('statystyki: link_agenta i platne tylko jako prawdziwe true (jak w regule)', () => {
  const { wiersze } = zrodlaWStatystykach([
    g({ link_agenta: 'true' }, { wnioski: 1 }),
    g({ ma_zrodlo: true, platne: 'true', utm_source: 'mail' }, { wnioski: 1 }),
    g({ ma_zrodlo: 'true', platne: true }, { wnioski: 1 }),
  ]);
  const w = Object.fromEntries(wiersze.map((x) => [x.klucz, x.wnioski]));
  assert.deepEqual(w, { ads: 0, agent: 0, ai: 0, wyszukiwarka: 0, inne: 1, brak: 2 });
});

// ── Etap 1b w Statystykach: rodzaj z odsyłacza, typ podwiersza, „Strony wejścia" ──
const pod = (wiersze, k) => wiersze.find((w) => w.klucz === k).pod;

test('statystyki 1b: rodzaj z odsyłacza grupy — ta sama reguła co na liście klientów', () => {
  const { wiersze, razem } = zrodlaWStatystykach([
    g({ ma_zrodlo: true, odsylacz: 'www.perplexity.ai' }, { wnioski: 2, sprzedaze: 1, z_danymi: 1, skladka_roczna_suma: 1200, prowizja_suma: 120 }),
    g({ ma_zrodlo: true, utm_source: 'chatgpt.com' }, { wnioski: 3 }),
    g({ ma_zrodlo: true, odsylacz: 'www.google.com' }, { wnioski: 4 }),
    g({ ma_zrodlo: true, odsylacz: 'l.messenger.com' }, { wnioski: 1 }),
    g({ ma_zrodlo: true, utm_source: 'chatgpt.com', odsylacz: 'www.google.com' }, { wnioski: 1 }),
    g({ ma_zrodlo: true, utm_source: 'chatgpt.com', odsylacz: 'l.messenger.com' }, { wnioski: 1 }),
    g({ ma_zrodlo: true, platne: true, odsylacz: 'www.google.com', kampania: 'jesien26' }, { wnioski: 1 }),
    g({ ma_zrodlo: true, link_agenta: true, odsylacz: 'chatgpt.com' }, { wnioski: 1 }),
    // ma_zrodlo fałszywe (klient bez `zrodlo`) — odsyłacza być nie może; gdyby był, i tak „Brak danych".
    g({ odsylacz: 'chatgpt.com' }, { wnioski: 1 }),
  ]);
  const w = Object.fromEntries(wiersze.map((x) => [x.klucz, x.wnioski]));
  assert.deepEqual(w, { ads: 1, agent: 1, ai: 5, wyszukiwarka: 5, inne: 2, brak: 1 });
  assert.equal(razem.wnioski, 15);
  assert.equal(wiersze.find((x) => x.klucz === 'ai').prowizja_suma, 120);
});

test('statystyki 1b: podwiersz niesie typ (kampania | utm_source | odsylacz); trzy zapisy jednego asystenta → jeden podwiersz', () => {
  const { wiersze } = zrodlaWStatystykach([
    g({ ma_zrodlo: true, utm_source: 'chatgpt.com' }, { wnioski: 3 }),
    g({ ma_zrodlo: true, odsylacz: 'chatgpt.com' }, { wnioski: 1 }),
    g({ ma_zrodlo: true, odsylacz: 'chat.openai.com' }, { wnioski: 1, sprzedaze: 1 }),
    g({ ma_zrodlo: true, utm_source: 'openai', odsylacz: 'www.chatgpt.com' }, { wnioski: 1 }),
    g({ ma_zrodlo: true, odsylacz: 'www.perplexity.ai' }, { wnioski: 2 }),
    g({ ma_zrodlo: true, odsylacz: 'www.google.com' }, { wnioski: 2 }),
    g({ ma_zrodlo: true, odsylacz: 'www.google.pl' }, { wnioski: 1 }),
    g({ ma_zrodlo: true, odsylacz: 'google.co.uk' }, { wnioski: 1 }),
    g({ ma_zrodlo: true, odsylacz: 'www.bing.com' }, { wnioski: 1 }),
    g({ ma_zrodlo: true, platne: true, kampania: 'jesien26' }, { wnioski: 1 }),
    g({ ma_zrodlo: true, utm_source: 'newsletter' }, { wnioski: 5 }),
    g({ ma_zrodlo: true, kampania: 'x' }, { wnioski: 1 }),
  ]);
  assert.deepEqual(pod(wiersze, 'ai').map((p) => [p.typ, p.klucz, p.etykieta, p.wnioski, p.sprzedaze]),
    [['odsylacz', 'chatgpt.com', 'chatgpt.com', 6, 1], ['odsylacz', 'perplexity.ai', 'perplexity.ai', 2, 0]]);
  assert.deepEqual(pod(wiersze, 'wyszukiwarka').map((p) => [p.typ, p.klucz, p.etykieta, p.wnioski]),
    [['odsylacz', 'Google', 'Google', 4], ['odsylacz', 'Bing', 'Bing', 1]], 'Google pod jedną nazwą niezależnie od domeny kraju');
  assert.deepEqual(pod(wiersze, 'ads').map((p) => [p.typ, p.klucz]), [['kampania', 'jesien26']]);
  assert.deepEqual(pod(wiersze, 'inne').map((p) => [p.typ, p.klucz, p.etykieta]),
    [['utm_source', 'newsletter', 'newsletter'], ['utm_source', '', BEZ_UTM_SOURCE]]);
  assert.deepEqual(pod(wiersze, 'agent'), []);
  assert.deepEqual(pod(wiersze, 'brak'), []);
});

test('statystyki 1b: „Inne" — utm_source i host o tej samej nazwie to dwa podwiersze (klucz typ:wartość); www. i kropka końcowa to jeden host', () => {
  const { wiersze } = zrodlaWStatystykach([
    g({ ma_zrodlo: true, utm_source: 'facebook.com' }, { wnioski: 2 }),
    g({ ma_zrodlo: true, odsylacz: 'facebook.com' }, { wnioski: 1 }),
    g({ ma_zrodlo: true, odsylacz: 'www.facebook.com' }, { wnioski: 1 }),
    g({ ma_zrodlo: true, odsylacz: 'facebook.com.' }, { wnioski: 1 }),
    g({ ma_zrodlo: true, odsylacz: 'l.messenger.com' }, { wnioski: 1 }),
    g({ ma_zrodlo: true, utm_source: 'chatgpt.com', odsylacz: 'l.messenger.com' }, { wnioski: 1 }),
  ]);
  const inneWiersze = pod(wiersze, 'inne');
  assert.deepEqual(inneWiersze.map((p) => [p.typ, p.klucz, p.etykieta, p.wnioski]), [
    ['odsylacz', 'facebook.com', 'facebook.com', 3],
    // remis 2 : 2 — jak dotąd rozstrzyga etykieta („facebook.com" przed „l.messenger.com")
    ['utm_source', 'facebook.com', 'facebook.com', 2],
    ['odsylacz', 'l.messenger.com', 'l.messenger.com', 2],
  ]);
  const klucze = inneWiersze.map((p) => `${p.typ}:${p.klucz}`);
  assert.equal(new Set(klucze).size, klucze.length, 'klucz {#each} na stronie: typ:wartość');
  assert.equal(wiersze.find((w) => w.klucz === 'ai').wnioski, 0, 'utm_source=chatgpt.com z odsyłaczem Messengera to nie asystent');
});

test('statystyki 1b: stara baza (grupy bez `odsylacz`, brak tablicy `strony`) → strony: null, wiersze jak dotąd', () => {
  const stare = [
    { platne: true, utm_source: 'ads', utm_medium: 'internet', link_agenta: false, ma_zrodlo: true, kampania: 'jesien26', wnioski: 2, sprzedaze: 1,
      z_danymi: 1, skladka_roczna_suma: 1000, prowizja_suma: 100, bez_stawki: 0 },
    { platne: false, utm_source: 'chatgpt.com', utm_medium: null, link_agenta: false, ma_zrodlo: true, kampania: null, wnioski: 3, sprzedaze: 0,
      z_danymi: 0, skladka_roczna_suma: 0, prowizja_suma: 0, bez_stawki: 0 },
    // Wniosek z samym odsyłaczem: stara funkcja odsyłacza nie oddaje, więc do aktualizacji bazy liczy się jako „Inne".
    { platne: false, utm_source: null, utm_medium: null, link_agenta: false, ma_zrodlo: true, kampania: null, wnioski: 1, sprzedaze: 0,
      z_danymi: 0, skladka_roczna_suma: 0, prowizja_suma: 0, bez_stawki: 0 },
  ];
  for (const brakStron of [undefined, null, 'tak', {}, 7]) {
    const wynik = zrodlaWStatystykach(stare, brakStron);
    assert.equal(wynik.strony, null, `strony dla ${JSON.stringify(brakStron)}`);
    assert.deepEqual(Object.fromEntries(wynik.wiersze.map((x) => [x.klucz, x.wnioski])), { ads: 2, agent: 0, ai: 3, wyszukiwarka: 0, inne: 1, brak: 0 });
  }
  // Pusta tablica to NIE stara baza: baza zna etap 1b, tylko w okresie nic nie ma.
  assert.deepEqual(zrodlaWStatystykach([], []).strony.map((b) => [b.klucz, b.wiersze.length]), [['ai', 0]]);
});

// Wiersz tablicy `strony` z SQL: klucze reguły + strona wejścia, bez kampanii.
const s = (klucze, miary) => ({
  platne: false, utm_source: null, utm_medium: null, link_agenta: false, ma_zrodlo: true, odsylacz: null, strona_wejscia: null,
  wnioski: 0, sprzedaze: 0, z_danymi: 0, skladka_roczna_suma: 0, prowizja_suma: 0, bez_stawki: 0, ...klucze, ...miary,
});
const blok = (wynik, k) => wynik.strony.find((b) => b.klucz === k);
const liczby = (b) => b.wiersze.map((w) => [w.typ, w.etykieta, w.wnioski, w.sprzedaze]);

test('strony wejścia: „Asystent AI" pierwszy i zawsze; pozostałe rodzaje tylko z choć jedną stroną; „Brak danych" nigdy', () => {
  const wynik = zrodlaWStatystykach([], [
    s({ odsylacz: 'www.google.com', strona_wejscia: '/kalkulator/' }, { wnioski: 2 }),
    s({ utm_source: 'chatgpt.com', strona_wejscia: '/blog/a/' }, { wnioski: 3, sprzedaze: 1, z_danymi: 1, skladka_roczna_suma: 2400, prowizja_suma: 480.1 }),
    s({ odsylacz: 'chatgpt.com', strona_wejscia: '/blog/a/' }, { wnioski: 1, prowizja_suma: 0.2 }),
    s({ odsylacz: 'www.perplexity.ai', strona_wejscia: '/blog/b/' }, { wnioski: 2 }),
    s({ utm_source: 'chatgpt.com' }, { wnioski: 3 }),                      // wnioski sprzed 1b: bez strony wejścia
    s({ platne: true, strona_wejscia: '/' }, { wnioski: 5 }),
    s({ utm_source: 'newsletter' }, { wnioski: 4 }),                       // „Inne" bez żadnej strony → bloku nie ma
    s({ link_agenta: true, strona_wejscia: '/wniosek/' }, { wnioski: 1 }),
    s({ ma_zrodlo: false }, { wnioski: 9, sprzedaze: 2 }),                 // „Brak danych": strony wejścia nie ma z definicji
  ]);
  assert.deepEqual(wynik.strony.map((b) => [b.klucz, b.etykieta]),
    [['ai', 'Asystent AI'], ['wyszukiwarka', 'Wyszukiwarka'], ['ads', 'Google Ads'], ['agent', 'Link agenta']]);
  // Ta sama strona z utm_source i z odsyłacza tego samego rodzaju to jeden wiersz; sumy bez ogona zmiennoprzecinkowego.
  assert.deepEqual(liczby(blok(wynik, 'ai')), [['strona', '/blog/a/', 4, 1], ['strona', '/blog/b/', 2, 0], ['brak', BEZ_STRONY, 3, 0]]);
  assert.equal(blok(wynik, 'ai').wiersze[0].prowizja_suma, 480.3);
  assert.equal(blok(wynik, 'ai').wiersze[0].adres, 'https://utratadochodu.pl/blog/a/');
  assert.equal(blok(wynik, 'ai').wiersze[0].sciezka, '/blog/a/');
  assert.deepEqual([blok(wynik, 'ai').wiersze[2].adres, blok(wynik, 'ai').wiersze[2].sciezka], [null, null]);
  assert.equal(blok(wynik, 'ai').stron, 2);
  assert.deepEqual([blok(wynik, 'ai').razem.wnioski, blok(wynik, 'ai').razem.sprzedaze], [9, 1]);
  assert.deepEqual(liczby(blok(wynik, 'ads')), [['strona', '/', 5, 0]]);
  // Sam asystent bez żadnego wiersza: blok jest (pytanie właściciela), pusty.
  assert.deepEqual(zrodlaWStatystykach([], [s({ odsylacz: 'www.google.com', strona_wejscia: '/' }, { wnioski: 1 })]).strony.map((b) => [b.klucz, b.wiersze.length]),
    [['ai', 0], ['wyszukiwarka', 1]]);
});

test('strony wejścia: do kolejności liczą się sprzedaże — strona z samymi sprzedażami wchodzi do dziesiątki, a nie do „pozostałych"', () => {
  // Polisa sprzedana z wniosku z innego okresu: 0 wniosków w okresie, 30 sprzedaży. Przy rankingu po samych
  // wnioskach wylądowałaby za dwunastoma stronami z pięcioma wnioskami, w „pozostałych".
  const wiele = Array.from({ length: 12 }, (_, i) => s({ odsylacz: 'chatgpt.com', strona_wejscia: `/blog/w${String(i).padStart(2, '0')}/` }, { wnioski: 5 }));
  const b = blok(zrodlaWStatystykach([], [
    ...wiele,
    s({ odsylacz: 'chatgpt.com', strona_wejscia: '/blog/same-sprzedaze/' }, { sprzedaze: 30, z_danymi: 30, skladka_roczna_suma: 90000, prowizja_suma: 9000 }),
  ]), 'ai');
  assert.deepEqual([b.wiersze[0].typ, b.wiersze[0].etykieta, b.wiersze[0].wnioski, b.wiersze[0].sprzedaze], ['strona', '/blog/same-sprzedaze/', 0, 30]);
  assert.equal(b.wiersze.filter((w) => w.typ === 'strona').length, STRON_NA_RODZAJ);
  assert.deepEqual(b.wiersze.filter((w) => w.typ === 'pozostale').map((w) => [w.stron, w.wnioski, w.sprzedaze]), [[3, 15, 0]]);
});

test(`strony wejścia: najwyżej ${STRON_NA_RODZAJ} stron po (wnioski + sprzedaże), remis po ścieżce; potem „pozostałe strony", potem „bez strony wejścia"`, () => {
  const wiele = Array.from({ length: 13 }, (_, i) => s({ odsylacz: 'chatgpt.com', strona_wejscia: `/blog/s${String(i).padStart(2, '0')}/` }, { wnioski: 20 - i }));
  const wynik = zrodlaWStatystykach([], [
    ...wiele,
    // Sprzedana polisa z wniosku z innego okresu: 0 wniosków, 1 sprzedaż — liczy się do kolejności jak wniosek.
    s({ odsylacz: 'chatgpt.com', strona_wejscia: '/blog/sprzedana/' }, { sprzedaze: 1, z_danymi: 1, skladka_roczna_suma: 3600, prowizja_suma: 540 }),
    s({ odsylacz: 'chatgpt.com', strona_wejscia: '/blog/remis-b/' }, { wnioski: 11 }),
    s({ odsylacz: 'chatgpt.com', strona_wejscia: '/blog/remis-a/' }, { wnioski: 11 }),
    s({ odsylacz: 'chatgpt.com' }, { wnioski: 7 }),
  ]);
  const b = blok(wynik, 'ai');
  assert.equal(b.wiersze.filter((w) => w.typ === 'strona').length, STRON_NA_RODZAJ);
  assert.deepEqual(b.wiersze.map((w) => [w.typ, w.etykieta, w.wnioski + w.sprzedaze]), [
    ['strona', '/blog/s00/', 20], ['strona', '/blog/s01/', 19], ['strona', '/blog/s02/', 18], ['strona', '/blog/s03/', 17],
    ['strona', '/blog/s04/', 16], ['strona', '/blog/s05/', 15], ['strona', '/blog/s06/', 14], ['strona', '/blog/s07/', 13],
    ['strona', '/blog/s08/', 12], ['strona', '/blog/remis-a/', 11],
    // poza dziesiątką: remis-b (11), s09 (11), s10 (10), s11 (9), s12 (8), sprzedana (1) = 50 w 6 stronach
    ['pozostale', POZOSTALE_STRONY, 50],
    ['brak', BEZ_STRONY, 7],
  ]);
  assert.equal(b.wiersze.find((w) => w.typ === 'pozostale').stron, 6);
  assert.equal(b.wiersze.find((w) => w.typ === 'pozostale').prowizja_suma, 540);
  assert.equal(b.stron, 16);
  // Dziesiątka + pozostałe + bez strony = wszystko, co baza oddała dla rodzaju.
  assert.equal(b.wiersze.reduce((x, w) => x + w.wnioski + w.sprzedaze, 0), b.razem.wnioski + b.razem.sprzedaze);
  assert.equal(b.razem.wnioski + b.razem.sprzedaze, 20 * 13 - (12 * 13) / 2 + 1 + 22 + 7);
  // Dokładnie dziesięć stron: bez wiersza „pozostałe".
  const rowno = zrodlaWStatystykach([], wiele.slice(0, 10));
  assert.deepEqual(blok(rowno, 'ai').wiersze.map((w) => w.typ), Array(10).fill('strona'));
});

test('strony wejścia: liczone WYŁĄCZNIE z tablicy `strony` — ucięte albo puste `grupy` nie dają liczb ujemnych ani zer', () => {
  // Kontrprzykład z przeglądu planu: `grupy` ucięte (asystenta w nich nie ma), a w `strony` jest.
  const wynik = zrodlaWStatystykach(
    [g({ ma_zrodlo: true, utm_source: 'newsletter' }, { wnioski: 3 })],
    [s({ odsylacz: 'chatgpt.com', strona_wejscia: '/blog/a/' }, { wnioski: 2 }), s({ odsylacz: 'chatgpt.com' }, { wnioski: 1 })],
  );
  assert.equal(wynik.wiersze.find((w) => w.klucz === 'ai').wnioski, 0, 'wiersz rodzaju z `grupy`');
  assert.deepEqual(liczby(blok(wynik, 'ai')), [['strona', '/blog/a/', 2, 0], ['brak', BEZ_STRONY, 1, 0]]);
  for (const b of wynik.strony) {
    for (const w of [...b.wiersze, b.razem]) {
      for (const m of ['wnioski', 'sprzedaze', 'z_danymi', 'skladka_roczna_suma', 'prowizja_suma', 'bez_stawki']) assert.ok(w[m] >= 0, `${b.klucz} ${m}`);
    }
  }
});

test('strony wejścia: wartość spoza wzorca (stara funkcja, spreparowany wniosek) to „bez strony wejścia", nigdy odnośnik', () => {
  const zle = ['//evil', '//evil.example/x/', 'javascript:alert(1)', '/A/', '/a?b=1', ' /a/', '/a/ ', `/${'a'.repeat(151)}`, 42, ['/a/'], '', null, undefined];
  const wynik = zrodlaWStatystykach([], [
    ...zle.map((strona_wejscia) => s({ odsylacz: 'chatgpt.com', strona_wejscia }, { wnioski: 1 })),
    s({ odsylacz: 'chatgpt.com', strona_wejscia: '/kup-online' }, { wnioski: 2 }),
    s({ odsylacz: 'chatgpt.com', strona_wejscia: '/blog/x/' }, { wnioski: 1 }),
    null, 'wiersz', 7, [],
  ]);
  const b = blok(wynik, 'ai');
  assert.deepEqual(liczby(b), [['strona', '/kup-online', 2, 0], ['strona', '/blog/x/', 1, 0], ['brak', BEZ_STRONY, zle.length, 0]]);
  // /kup-online pasuje do wzorca, ale to licznik z przekierowaniem: tekst jest, odnośnika nie ma.
  assert.deepEqual(b.wiersze.map((w) => w.adres), [null, 'https://utratadochodu.pl/blog/x/', null]);
  const tekst = JSON.stringify(wynik);
  assert.ok(!/evil|javascript/.test(tekst), tekst);
  for (const w of b.wiersze) assert.ok(w.adres === null || w.adres.startsWith('https://utratadochodu.pl/'));
  // Zalew spreparowanych wartości nie rozdyma danych strony: wiersze stron są ograniczone, wartości też.
  const zalew = zrodlaWStatystykach([], Array.from({ length: 500 }, (_, i) => s({ odsylacz: `h${i}.example`, strona_wejscia: `/z/${i}/${'x'.repeat(140)}` }, { wnioski: 1 })));
  assert.equal(blok(zalew, 'inne').wiersze.length, STRON_NA_RODZAJ + 1);
  assert.ok(JSON.stringify(zalew.strony).length < 8_000, `dane stron: ${JSON.stringify(zalew.strony).length} znaków`);
});

test('strony wejścia: platne i link_agenta tylko jako prawdziwe true; ma_zrodlo fałszywe nie ma strony', () => {
  const wynik = zrodlaWStatystykach([], [
    s({ platne: 'true', odsylacz: 'www.google.com', strona_wejscia: '/' }, { wnioski: 1 }),
    s({ link_agenta: 'true', odsylacz: 'www.google.com', strona_wejscia: '/' }, { wnioski: 1 }),
    s({ ma_zrodlo: 'true', odsylacz: 'www.google.com', strona_wejscia: '/' }, { wnioski: 1 }),
    s({ ma_zrodlo: false, strona_wejscia: '/blog/x/' }, { wnioski: 1 }),
  ]);
  assert.deepEqual(wynik.strony.map((b) => [b.klucz, b.razem.wnioski]), [['ai', 0], ['wyszukiwarka', 2]]);
});

test('wersja panelu z etapem 1b to v.0.81 (widać ją pod nazwą konta, na stronie logowania i w /health)', () => {
  assert.equal(APP_VERSION, 'v.0.81');
});

console.log(`\n${ok} testów zaliczonych${bledy.length ? `, ${bledy.length} CZERWONYCH` : ''}.`);
if (bledy.length || ok === 0) process.exit(1);
