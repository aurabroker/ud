/**
 * zrodlo.js — skąd przyszedł klient. JEDNO miejsce z regułą rodzaju źródła.
 *
 * Kreator wniosku (portal, `zrodloZAdresu` w @ud/wniosek) wysyła z wnioskiem
 * pole `zrodlo` z parametrami kampanii z adresu; `form-submit` kopiuje ciało
 * żądania do `ud_clients.form_data` bez zmian, więc źródło żyje w
 * `form_data.zrodlo`, nie w osobnej kolumnie. Kształt (umowa z portalem):
 *
 *   { utm_source?, utm_medium?, utm_campaign?, utm_term?, utm_content?,
 *     gad_source?, gad_campaignid?, platne: boolean, zgoda_marketing: boolean,
 *     gclid? | gbraid? | wbraid?   ← tylko przy zgodzie na cookies marketingowe
 *     odsylacz?, strona_wejscia?   ← etap 1b (panel v.0.81) }
 *
 * `odsylacz` to SAMA NAZWA HOSTA strony, z której klient przyszedł
 * („www.perplexity.ai"; dla aplikacji na Androidzie nazwa pakietu) — nigdy
 * pełny adres. `strona_wejscia` to ścieżka pierwszej strony wizyty w naszym
 * serwisie („/blog/<wpis>/"). Portal zapisuje je już znormalizowane (małe
 * litery, wzorce niżej).
 *
 * `form_data` DA SIĘ PODROBIĆ (form-submit kopiuje ciało żądania każdego, kto
 * przejdzie Turnstile), więc panel waliduje obie wartości jeszcze raz:
 *   odsylacz        ^[a-z0-9.-]{1,100}$
 *   strona_wejscia  ^/[a-z0-9/_-]{0,150}$  i bez „//"
 * — napis pasujący do wzorca CO DO ZNAKU, bez `trim` i bez zamiany wielkości
 * liter; cokolwiek innego liczy się jak brak wartości. Dokładnie tak samo
 * waliduje je SQL `ud_leady_statystyki_zrodla` (migracja
 * …_statystyki_zrodla_strony.sql). Normalizacja po jednej stronie dałaby temu
 * samemu klientowi inny rodzaj na liście (form_data wprost) niż w Statystykach.
 *
 * Wnioski sprzed wdrożenia, klienci dodani w panelu i wnioski z wejścia bez
 * oznaczenia kampanii i bez odsyłacza z innej strony nie mają `zrodlo` wcale.
 *
 * Czysty JS bez SvelteKita i BEZ IMPORTÓW (importuje go też test portalu): tę
 * samą regułę biorą lista klientów, karta klienta, statystyki i tabela
 * kliknięć /kup-online (SQL oddaje SUROWE wartości — reguła nie jest powielana
 * w bazie, żeby nie rozjechały się dwie prawdy). Test: scripts/test-zrodlo.mjs.
 *
 * IDENTYFIKATORY KLIKNIĘCIA (gclid, gbraid, wbraid) NIGDY nie wychodzą z tego
 * pliku i nie trafiają do przeglądarki agenta. Zapisujemy je wyłącznie na
 * potrzeby przyszłego importu konwersji (za zgodą klienta); agentowi do niczego
 * nie służą, a to identyfikator kliknięcia konkretnej osoby.
 */

/** @typedef {'ads' | 'agent' | 'ai' | 'wyszukiwarka' | 'inne' | 'brak'} KluczZrodla */

/**
 * Jedyna lista rodzajów: z niej biorą się wartości filtra `?zrodlo=` na liście
 * klientów, plakietki z licznikami i wiersze Statystyk — w tej kolejności.
 * @type {KluczZrodla[]}
 */
export const KLUCZE_ZRODLA = ['ads', 'agent', 'ai', 'wyszukiwarka', 'inne', 'brak'];

/** @type {Record<string, string>} */
export const ETYKIETY_ZRODLA = {
  ads: 'Google Ads',
  agent: 'Link agenta',
  ai: 'Asystent AI',
  wyszukiwarka: 'Wyszukiwarka',
  inne: 'Inne',
  brak: 'Brak danych',
};

/**
 * Klasa plakietki rodzaju (src/routes/app.css) — jedna mapa dla listy i karty.
 * Kontrast tekst/tło każdej z nich liczy scripts/test-zrodlo.mjs (≥ 4,5:1).
 * @type {Record<string, string>}
 */
export const KLASY_ZRODLA = {
  ads: 'badge-chosen',
  agent: 'badge-sent',
  ai: 'badge-ai',
  wyszukiwarka: 'badge-szukaj',
  inne: 'badge-viewed',
  brak: 'badge-draft',
};

/**
 * Co znaczy „Brak danych" — JEDNO zdanie dla karty klienta i Statystyk.
 * Wyszukiwarki tu nie ma: wejście z wyszukiwarki, która podaje odsyłacz, ma od
 * etapu 1b własny rodzaj. Źródło (parametry kampanii) zapisujemy od 20.11.2026.
 */
export const OPIS_BRAKU = '„Brak danych” to wejście bez oznaczenia kampanii i bez odsyłacza z innej strony (adres wpisany ręcznie, '
  + 'zakładka, poczta, komunikator, aplikacja, która odsyłacza nie podaje), wejście sprzed zapisywania odsyłacza, '
  + 'wniosek sprzed 20.11.2026 albo klient dodany w panelu.';

/** Identyfikatory kliknięcia Google — do wycinania, nigdy do pokazywania. */
export const IDENTYFIKATORY_KLIKNIECIA = ['gclid', 'gbraid', 'wbraid'];

// utm_source i utm_medium kampanii UD_2026 (…?utm_source=ads&utm_medium=internet…).
// Bez `platne` (np. klient bez gclid, bo Google go nie dokleił) to nadal reklama.
// Tę samą regułę stosuje licznik /kup-online (portal, functions/kup-online —
// kopia, bo funkcja Pages nie importuje panelu); apps/portal/test/zrodlo.spec.js
// porównuje obie zachowaniem. Zmiana tutaj = zmiana tam.
const ZRODLA_REKLAMY = new Set(['ads', 'google']);
const MEDIA_REKLAMY = new Set(['cpc', 'internet', 'paid']);

const MAKS_ETYKIETY = 40;
/** Najdłuższa wartość źródła, jaką przepuszcza portal (utm_* do 100 znaków). */
const MAKS_KLUCZA = 100;

// ── Odsyłacz i strona wejścia (etap 1b) ──────────────────────────────────────
// Te same wzorce co w portalu (packages/wniosek/src/zrodlo.js), w CHECK-ach
// `ud_klikniecia` i w SQL statystyk. Zmiana tutaj = zmiana tam.
const WZORZEC_ODSYLACZA = /^[a-z0-9.-]{1,100}$/;
const WZORZEC_WEJSCIA = /^\/[a-z0-9/_-]{0,150}$/;

/** Adres portalu — stały początek odnośnika strony wejścia. */
const ADRES_PORTALU = 'https://utratadochodu.pl';

// Ścieżki, które pasują do wzorca, ale nie mogą być odnośnikiem w panelu:
// /kup-online liczy kliknięcie i przenosi do Leadenhall, pozostałe podają pliki.
const BEZ_ODNOSNIKA = ['/kup-online', '/pobierz/', '/owu/', '/media/'];

/**
 * Asystenci AI — tabela ZAMKNIĘTA (PLAN-STRONA-WEJSCIA.md, Zadanie 7). Etykietą
 * jest domena kanoniczna (`nazwa`): „Asystent AI: chatgpt.com" niezależnie od
 * tego, czy klient przyszedł z chatgpt.com, chat.openai.com czy z oznaczeniem
 * utm_source=chatgpt.com — w Statystykach to jeden podwiersz.
 *   domeny   — host odsyłacza: dokładnie ta domena albo jej subdomena,
 *   pakiety  — nazwa pakietu aplikacji na Androidzie (odsyłacz android-app://), dokładnie,
 *   utm      — wartość utm_source małymi literami, dokładnie,
 *   utmOd    — utm_source zaczyna się od tego napisu.
 * utm_source w postaci hosta pasującego do `domeny`/`pakiety` też daje asystenta.
 */
const ASYSTENCI = [
  { nazwa: 'chatgpt.com', domeny: ['chatgpt.com', 'chat.openai.com'], pakiety: ['com.openai.chatgpt'], utm: ['chatgpt.com', 'openai'] },
  { nazwa: 'perplexity.ai', domeny: ['perplexity.ai'], utm: ['perplexity', 'perplexity.ai'] },
  { nazwa: 'gemini.google.com', domeny: ['gemini.google.com', 'bard.google.com'], utm: ['gemini', 'geminiforbusiness'] },
  { nazwa: 'copilot.microsoft.com', domeny: ['copilot.microsoft.com', 'copilot.com', 'copilot.cloud.microsoft', 'm365.cloud.microsoft'],
    utmOd: ['copilot.com'] },
  { nazwa: 'claude.ai', domeny: ['claude.ai'] },
  { nazwa: 'grok.com', domeny: ['grok.com'] },
  { nazwa: 'chat.deepseek.com', domeny: ['chat.deepseek.com'] },
  { nazwa: 'meta.ai', domeny: ['meta.ai'] },
  { nazwa: 'chat.mistral.ai', domeny: ['chat.mistral.ai'] },
  { nazwa: 'duck.ai', domeny: ['duck.ai'] },
  { nazwa: 'you.com', domeny: ['you.com'] },
];

// Końcówka domeny wyszukiwarki z wersjami krajowymi: google.com, google.pl,
// google.co.uk, google.com.ua. Wzorzec jest zakotwiczony — „google.com.evil.example"
// ani „mail.google.com" do niego nie pasują.
const TLD = '(?:com|[a-z]{2}|com?\\.[a-z]{2})';

/**
 * Wyszukiwarki — tabela ZAMKNIĘTA; etykietą jest nazwa. TYLKO hosty
 * wyszukiwania, nigdy domena portalu: `mail.yahoo.com`, `poczta.wp.pl`
 * i `mail.google.com` to poczta, nie wyszukiwarka („Inne: <host>").
 *   wzorzec  — cały host musi do niego pasować (Google i Yandex: tylko
 *              domena główna i www., bo ich subdomeny to inne usługi),
 *   domeny   — dokładnie ta domena albo jej subdomena,
 *   pakiety  — nazwa pakietu aplikacji na Androidzie, dokładnie.
 * Sprawdzane PO asystentach (gemini.google.com to asystent).
 */
const WYSZUKIWARKI = [
  { nazwa: 'Google', wzorzec: new RegExp(`^(?:www\\.)?google\\.${TLD}$`) },
  { nazwa: 'Google (aplikacja)', pakiety: ['com.google.android.googlequicksearchbox'] },
  { nazwa: 'Bing', domeny: ['bing.com'] },
  { nazwa: 'DuckDuckGo', domeny: ['duckduckgo.com'] },
  { nazwa: 'Yahoo', domeny: ['search.yahoo.com'] },
  { nazwa: 'Ecosia', domeny: ['ecosia.org'] },
  { nazwa: 'Startpage', domeny: ['startpage.com'] },
  { nazwa: 'Qwant', domeny: ['qwant.com'] },
  { nazwa: 'Brave', domeny: ['search.brave.com'] },
  { nazwa: 'Yandex', wzorzec: new RegExp(`^(?:www\\.)?yandex\\.${TLD}$`), domeny: ['ya.ru'] },
  { nazwa: 'Seznam', domeny: ['search.seznam.cz'] },
  { nazwa: 'Kagi', domeny: ['kagi.com'] },
];

/**
 * Zwykły obiekt JSON — nie tablica, nie null, nie napis.
 * @param {unknown} v
 * @returns {v is Record<string, any>}
 */
export const jestObiektem = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** Napis po `trim()`, albo '' dla wszystkiego, co napisem nie jest. @param {unknown} v */
const napis = (v) => (typeof v === 'string' ? v.trim() : '');

/**
 * Wartość utm_source / utm_medium DO PORÓWNAŃ — liczona tak samo jak w SQL
 * statystyk (`left(nullif(lower(btrim(x)), ''), 100)`): z brzegów schodzą same
 * spacje, potem małe litery, potem pierwsze 100 znaków; pełny `trim` dopiero na
 * końcu. „İ" (U+0130) zamieniamy sami — `lower()` w Postgresie robi z niego
 * zwykłe „i", a `toLowerCase()` „i" z kropką składaną. Inna kolejność albo
 * inne małe litery dawały temu samemu klientowi inny rodzaj na liście niż
 * w Statystykach (przegląd z 10.12.2026: „GEMİNİ", sto tabulatorów przed „ads").
 * Etykieta „Inne: …" dalej bierze się z `napis()`.
 * @param {unknown} v
 */
const doPorownania = (v) => (typeof v === 'string'
  ? Array.from(v.replace(/^ +| +$/g, '').replace(/\u0130/g, 'i').toLowerCase()).slice(0, MAKS_KLUCZA).join('').trim()
  : '');

/** Skraca do `max` znaków (po punktach kodowych — emoji nie rozpada się na pół). @param {string} s @param {number} max */
const skroc = (s, max) => {
  const znaki = Array.from(s);
  return znaki.length > max ? `${znaki.slice(0, max - 1).join('')}…` : s;
};

/**
 * `zrodlo` klienta: pole `zrodlo` (lista czyta je z PostgREST jako
 * `zrodlo:form_data->zrodlo`), a bez niego — `form_data.zrodlo` (karta klienta
 * czyta cały wiersz).
 * @param {unknown} klient
 */
function zrodloZ(klient) {
  if (!jestObiektem(klient)) return undefined;
  if ('zrodlo' in klient) return klient.zrodlo;
  return jestObiektem(klient.form_data) ? klient.form_data.zrodlo : undefined;
}

/**
 * Odsyłacz z `zrodlo`: napis pasujący do wzorca co do znaku albo null.
 * Bez `trim` i bez zamiany wielkości liter — tak samo jak SQL statystyk.
 * @param {unknown} v @returns {string | null}
 */
const odsylaczPoprawny = (v) => (typeof v === 'string' && WZORZEC_ODSYLACZA.test(v) ? v : null);

/**
 * Strona wejścia z `zrodlo`: ścieżka pasująca do wzorca co do znaku i bez „//"
 * („//host" jako adres względny wskazuje obcy serwer) albo null.
 * @param {unknown} v @returns {string | null}
 */
const wejsciePoprawne = (v) => (typeof v === 'string' && WZORZEC_WEJSCIA.test(v) && !v.includes('//') ? v : null);

/** @param {string} host @param {string} domena */
const wDomenie = (host, domena) => host === domena || host.endsWith(`.${domena}`);

/** @param {string} host @param {{ wzorzec?: RegExp, domeny?: string[], pakiety?: string[] }} wpis */
const hostPasuje = (host, wpis) => Boolean(wpis.wzorzec?.test(host))
  || (wpis.domeny ?? []).some((d) => wDomenie(host, d))
  || (wpis.pakiety ?? []).includes(host);

/** Asystent, do którego należy host (bez kropki końcowej), albo undefined. @param {string} host */
const asystentZHosta = (host) => ASYSTENCI.find((a) => hostPasuje(host, a));

/**
 * Asystent z utm_source: dokładna wartość z tabeli, początek z tabeli albo
 * utm_source w postaci hosta asystenta. Na wartości z `doPorownania()` —
 * liczonej jak w SQL statystyk, więc lista (surowa wartość) i Statystyki
 * (wartość z bazy) widzą to samo.
 * @param {unknown} utm  surowe zrodlo.utm_source
 */
function asystentZUtm(utm) {
  const u = doPorownania(utm);
  if (!u) return undefined;
  return ASYSTENCI.find((a) => (a.utm ?? []).includes(u) || (a.utmOd ?? []).some((p) => u.startsWith(p)))
    ?? (WZORZEC_ODSYLACZA.test(u) ? asystentZHosta(u.replace(/\.+$/, '')) : undefined);
}

/**
 * Wynik reguły ze szczegółami, których potrzebują Statystyki (podwiersze):
 * `typ` mówi, czym jest `nazwa` — wartością utm_source ('utm_source') czy nazwą
 * tego, kto odesłał ('odsylacz': domena kanoniczna asystenta, nazwa
 * wyszukiwarki, host bez „www."); null = rodzaj bez podwierszy z tej reguły
 * (kampanie Google Ads dokłada zrodlaWStatystykach). Na zewnątrz wychodzi
 * przez `rodzajZrodla` jako samo { klucz, etykieta }.
 *
 * @param {unknown} klient
 * @returns {{ klucz: KluczZrodla, etykieta: string, typ: 'utm_source' | 'odsylacz' | null, nazwa: string }}
 */
function rozpoznaj(klient) {
  const z = zrodloZ(klient);
  const obiekt = jestObiektem(z);
  // Do reguły idą wartości liczone jak w SQL (doPorownania); `zrodlo` to napis do etykiety „Inne: …"
  // i jest pusty wtedy, gdy SQL też uznałby utm_source za pusty.
  const zrodloK = obiekt ? doPorownania(z.utm_source) : '';
  const zrodlo = zrodloK ? napis(z.utm_source) : '';
  const medium = obiekt ? doPorownania(z.utm_medium) : '';

  // a) Google Ads — zbiór wejść bez zmian od etapu 1 (licznik /kup-online liczy `platne` tą samą regułą).
  if (obiekt && (z.platne === true
      || (ZRODLA_REKLAMY.has(zrodloK) && MEDIA_REKLAMY.has(medium)))) {
    return { klucz: 'ads', etykieta: ETYKIETY_ZRODLA.ads, typ: null, nazwa: '' };
  }
  // b) link agenta
  if (napis(jestObiektem(klient) ? klient.affiliate_code_used : '')) {
    return { klucz: 'agent', etykieta: ETYKIETY_ZRODLA.agent, typ: null, nazwa: '' };
  }
  if (!obiekt) return { klucz: 'brak', etykieta: ETYKIETY_ZRODLA.brak, typ: null, nazwa: '' };   // g)

  // Host odsyłacza do nazwania: bez kropki końcowej („chatgpt.com." to ten sam host).
  // Same kropki pasują do wzorca, ale niczego nie nazywają — jak brak odsyłacza.
  const host = (odsylaczPoprawny(z.odsylacz) ?? '').replace(/\.+$/, '');
  const asystentHosta = host ? asystentZHosta(host) : undefined;

  if (zrodlo) {
    const asystentUtm = asystentZUtm(z.utm_source);
    // d) inny utm_source
    if (!asystentUtm) return { klucz: 'inne', etykieta: `Inne: ${skroc(zrodlo, MAKS_ETYKIETY)}`, typ: 'utm_source', nazwa: zrodlo };
    // c) utm_source asystenta — chyba że jest poprawny odsyłacz SPOZA asystentów: wtedy
    //    rodzaj według odsyłacza (niżej, e).
    if (!host || asystentHosta) {
      return { klucz: 'ai', etykieta: `${ETYKIETY_ZRODLA.ai}: ${asystentUtm.nazwa}`, typ: 'odsylacz', nazwa: asystentUtm.nazwa };
    }
  }

  // e) poprawny odsyłacz: asystenci PRZED wyszukiwarkami, reszta to „Inne: <host>".
  if (host) {
    if (asystentHosta) {
      return { klucz: 'ai', etykieta: `${ETYKIETY_ZRODLA.ai}: ${asystentHosta.nazwa}`, typ: 'odsylacz', nazwa: asystentHosta.nazwa };
    }
    const wyszukiwarka = WYSZUKIWARKI.find((w) => hostPasuje(host, w));
    if (wyszukiwarka) {
      return { klucz: 'wyszukiwarka', etykieta: `${ETYKIETY_ZRODLA.wyszukiwarka}: ${wyszukiwarka.nazwa}`, typ: 'odsylacz', nazwa: wyszukiwarka.nazwa };
    }
    const bezWww = host.replace(/^www\./, '') || host;
    return { klucz: 'inne', etykieta: `Inne: ${skroc(bezWww, MAKS_ETYKIETY)}`, typ: 'odsylacz', nazwa: bezWww };
  }

  // f) wizyta oznaczona, tylko nie wiadomo skąd
  return { klucz: 'inne', etykieta: ETYKIETY_ZRODLA.inne, typ: 'utm_source', nazwa: '' };
}

/**
 * Rodzaj źródła. Kolejność reguł ma znaczenie:
 *
 *  a) płatne kliknięcie (`platne === true`) albo utm_source ads/google przy
 *     medium cpc/internet/paid → „Google Ads". Reklama wygrywa z linkiem agenta:
 *     klient z reklamy, który dostał potem link od agenta, i tak przyszedł
 *     z pieniędzy wydanych na reklamę — o to właściciel pyta.
 *  b) kod agenta w `affiliate_code_used` → „Link agenta". Wygrywa z innym
 *     utm_source i z odsyłaczem: link agenta to konkretna osoba.
 *  c) utm_source asystenta AI (tabela ASYSTENCI) → „Asystent AI: <domena>" —
 *     CHYBA ŻE jest poprawny `odsylacz` spoza asystentów: wtedy rodzaj według
 *     odsyłacza (e). ChatGPT odsyłacza nie podaje, więc utm_source=chatgpt.com
 *     z odsyłaczem Messengera albo Google to link podany dalej albo
 *     zaindeksowany, nie polecenie asystenta.
 *  d) inny utm_source → „Inne: <utm_source>" (także przy odsyłaczu: oznaczenie
 *     kampanii mówi więcej niż strona, z której kliknięto).
 *  e) poprawny `odsylacz`: asystent → „Asystent AI: <domena>", wyszukiwarka
 *     (tabela WYSZUKIWARKI, sprawdzana PO asystentach — gemini.google.com to
 *     asystent) → „Wyszukiwarka: <nazwa>", każdy inny host → „Inne: <host bez
 *     www., do 40 znaków>".
 *  f) `zrodlo` bez utm_source i bez poprawnego odsyłacza → „Inne". Kreator
 *     zapisuje `zrodlo` tylko wtedy, gdy było co zapisać — więc to wizyta
 *     oznaczona (np. samo utm_campaign albo gad_campaignid bez gad_source),
 *     tylko nie wiadomo skąd. „Brak danych" byłoby nieprawdą.
 *  g) bez `zrodlo` → „Brak danych" (OPIS_BRAKU).
 *
 * „Asystent AI" to dolna granica: aplikacje, które nie podają odsyłacza ani
 * oznaczenia, wpadają w „Brak danych", a odpowiedzi AI w wynikach Google
 * i Bing — w „Wyszukiwarka".
 *
 * Wynik to DOKŁADNIE { klucz, etykieta } — strona wejścia i odsyłacz idą przez
 * `opisZrodla`.
 *
 * @param {unknown} klient  { zrodlo?, form_data?, affiliate_code_used? } — cokolwiek innego to „Brak danych"
 * @returns {{ klucz: KluczZrodla, etykieta: string }}
 */
export function rodzajZrodla(klient) {
  const { klucz, etykieta } = rozpoznaj(klient);
  return { klucz, etykieta };
}

/**
 * Opis źródła do listy i karty klienta: rodzaj, kampania (utm_campaign, a bez
 * niej gad_campaignid — numer kampanii z automatycznego tagowania), słowo
 * kluczowe (utm_term) oraz — od etapu 1b — strona wejścia i odsyłacz, każde
 * ZWALIDOWANE (napis pasujący do wzorca co do znaku) albo null. Komponenty
 * czytają te dwie wartości wyłącznie stąd, nigdy z `form_data`. Bez
 * identyfikatorów kliknięcia — zawsze.
 *
 * @param {unknown} klient
 * @returns {{ klucz: KluczZrodla, etykieta: string, kampania: string | null, slowo: string | null,
 *             wejscie: string | null, odsylacz: string | null }}
 */
export function opisZrodla(klient) {
  const { klucz, etykieta } = rodzajZrodla(klient);
  const z = zrodloZ(klient);
  const obiekt = jestObiektem(z);
  /** @param {string} k */
  const pole = (k) => (obiekt ? skroc(napis(z[k]), 100) || null : null);
  return {
    klucz, etykieta, kampania: pole('utm_campaign') ?? pole('gad_campaignid'), slowo: pole('utm_term'),
    wejscie: obiekt ? wejsciePoprawne(z.strona_wejscia) : null,
    odsylacz: obiekt ? odsylaczPoprawny(z.odsylacz) : null,
  };
}

/**
 * Adres strony wejścia w portalu — JEDYNA droga, którą ścieżka z bazy staje
 * się odnośnikiem w panelu: stały początek `https://utratadochodu.pl` + ścieżka
 * zwalidowana wzorcem, sklejone jak napisy. Nigdy parser adresów z wartością
 * jako adresem względnym („//host" wskazałoby obcy serwer) i nigdy wartość
 * wprost w `href` (ścieżka względna otworzyłaby adres w domenie PANELU).
 * null = bez odnośnika: wartość spoza wzorca albo ścieżka z BEZ_ODNOSNIKA
 * (tekst na stronie zostaje).
 *
 * @param {unknown} wejscie @returns {string | null}
 */
export function adresWejscia(wejscie) {
  const sciezka = wejsciePoprawne(wejscie);
  if (sciezka === null || BEZ_ODNOSNIKA.some((p) => sciezka.startsWith(p))) return null;
  return ADRES_PORTALU + sciezka;
}

/**
 * Płytka kopia `form_data` bez identyfikatorów kliknięcia — w `zrodlo` i na
 * wierzchu (kreator kładzie je tylko w `zrodlo`, ale `form-submit` kopiuje
 * całe ciało żądania, więc ktoś mógł je wysłać obok). Karta klienta oddaje
 * wiersz klienta przeglądarce agenta; tego tam być nie może.
 * @param {any} formData
 * @returns {any}
 */
export function bezIdentyfikatorow(formData) {
  if (!jestObiektem(formData)) return formData;
  const kopia = { ...formData };
  for (const k of IDENTYFIKATORY_KLIKNIECIA) delete kopia[k];
  if (jestObiektem(kopia.zrodlo)) {
    const z = { ...kopia.zrodlo };
    for (const k of IDENTYFIKATORY_KLIKNIECIA) delete z[k];
    kopia.zrodlo = z;
  }
  return kopia;
}

/**
 * `form_data` do przeglądarki agenta (karta klienta): bez identyfikatorów
 * kliknięcia, a `zrodlo.odsylacz` i `zrodlo.strona_wejscia` tylko zwalidowane —
 * wartość spoza wzorca (pełny adres z cudzym zapytaniem, „//host", skrypt
 * z podrobionego wniosku) jest usuwana, jak identyfikator. Karta i tak rysuje
 * je wyłącznie z `opisZrodla`; to pilnuje, żeby surowa wartość nie pojechała
 * nawet w danych strony.
 * @param {any} formData
 * @returns {any}
 */
export function doPrzegladarki(formData) {
  const kopia = bezIdentyfikatorow(formData);
  if (!jestObiektem(kopia) || !jestObiektem(kopia.zrodlo)) return kopia;
  if ('odsylacz' in kopia.zrodlo && odsylaczPoprawny(kopia.zrodlo.odsylacz) === null) delete kopia.zrodlo.odsylacz;
  if ('strona_wejscia' in kopia.zrodlo && wejsciePoprawne(kopia.zrodlo.strona_wejscia) === null) delete kopia.zrodlo.strona_wejscia;
  return kopia;
}

const MIARY = ['wnioski', 'sprzedaze', 'z_danymi', 'skladka_roczna_suma', 'prowizja_suma', 'bez_stawki'];
/**
 * @typedef {{ wnioski: number, sprzedaze: number, z_danymi: number, skladka_roczna_suma: number,
 *             prowizja_suma: number, bez_stawki: number }} Miary
 */
/** @returns {Miary} */
const zero = () => ({ wnioski: 0, sprzedaze: 0, z_danymi: 0, skladka_roczna_suma: 0, prowizja_suma: 0, bez_stawki: 0 });
/** @param {Record<string, any>} cel @param {Record<string, any>} g */
const dodaj = (cel, g) => {
  for (const m of MIARY) {
    const n = Number(g?.[m]);
    if (Number.isFinite(n)) cel[m] += n;
  }
};
// Kwoty z bazy to numeric → w JSON-ie liczba z groszami; sumowanie w JS
// zostawia ogon zmiennoprzecinkowy (0.1 + 0.2), więc zaokrąglamy do groszy.
/** @template {Miary} T @param {T} w @returns {T} */
const grosze = (w) => ({ ...w, skladka_roczna_suma: Math.round(w.skladka_roczna_suma * 100) / 100,
  prowizja_suma: Math.round(w.prowizja_suma * 100) / 100 });

export const BEZ_KAMPANII = 'bez nazwy kampanii';
export const BEZ_UTM_SOURCE = 'bez utm_source';

/** Ile stron wejścia pokazujemy na rodzaj źródła; reszta idzie do „pozostałe strony". */
export const STRON_NA_RODZAJ = 10;
export const POZOSTALE_STRONY = 'pozostałe strony';
export const BEZ_STRONY = 'bez strony wejścia';

// Kolejność bloków „Strony wejścia": asystenci pierwsi (o nich pyta właściciel)
// i zawsze, także bez wierszy; pozostałe rodzaje tylko wtedy, gdy mają choć
// jedną stronę. „Brak danych" nie ma `zrodlo`, więc strony wejścia mieć nie może.
/** @type {KluczZrodla[]} */
const BLOKI_STRON = ['ai', 'wyszukiwarka', 'ads', 'inne', 'agent'];

/**
 * Sztuczny klient z kluczy grupy SQL — do tej samej reguły co lista klientów.
 * @param {Record<string, any>} g
 */
const klientZGrupy = (g) => ({
  zrodlo: g.ma_zrodlo === true
    ? { platne: g.platne === true, utm_source: g.utm_source ?? undefined, utm_medium: g.utm_medium ?? undefined,
        odsylacz: g.odsylacz ?? undefined }
    : undefined,
  affiliate_code_used: g.link_agenta === true ? 'tak' : null,
});

/**
 * „Strony wejścia" na rodzaj źródła — WYŁĄCZNIE z tablicy `strony` funkcji SQL
 * (te same wnioski i sprzedaże co `grupy`, pocięte po stronie wejścia). Niczego
 * nie odejmujemy od wierszy rodzajów: `grupy` i `strony` są cięte limitem
 * osobno, więc odejmowanie dawałoby liczby ujemne.
 *
 * Na rodzaj: do STRON_NA_RODZAJ stron po (wnioski + sprzedaże) malejąco, remis
 * po ścieżce; potem „pozostałe strony" (z liczbą stron), potem „bez strony
 * wejścia" (wnioski sprzed etapu 1b, wejście prosto z odsyłacza własnego,
 * wartość spoza wzorca). Ścieżkę walidujemy jeszcze raz — stara funkcja SQL
 * albo cokolwiek innego niż napis ze wzorca to „bez strony".
 *
 * @param {unknown[]} strony
 */
function stronyWejscia(strony) {
  /** @typedef {Miary & { sciezka: string }} Strona */
  /** @type {Map<string, { strony: Map<string, Strona>, brak: Miary, razem: Miary }>} */
  const naRodzaj = new Map(BLOKI_STRON.map((k) => [k, { strony: new Map(), brak: zero(), razem: zero() }]));

  for (const g of strony) {
    if (!jestObiektem(g)) continue;
    const r = naRodzaj.get(rozpoznaj(klientZGrupy(g)).klucz);
    if (!r) continue;
    dodaj(r.razem, g);
    const sciezka = g.ma_zrodlo === true ? wejsciePoprawne(g.strona_wejscia) : null;
    if (sciezka === null) { dodaj(r.brak, g); continue; }
    const s = r.strony.get(sciezka) ?? { sciezka, ...zero() };
    dodaj(s, g);
    r.strony.set(sciezka, s);
  }

  /** @param {Miary} m */
  const ile = (m) => m.wnioski + m.sprzedaze;
  return BLOKI_STRON.filter((k) => k === 'ai' || /** @type {any} */ (naRodzaj.get(k)).strony.size > 0).map((k) => {
    const r = /** @type {NonNullable<ReturnType<typeof naRodzaj.get>>} */ (naRodzaj.get(k));
    const wgLiczby = [...r.strony.values()].sort((a, b) => ile(b) - ile(a) || (a.sciezka < b.sciezka ? -1 : 1));
    /** @type {Array<Miary & { typ: 'strona' | 'pozostale' | 'brak', etykieta: string, sciezka: string | null, adres: string | null, stron?: number }>} */
    const wiersze = wgLiczby.slice(0, STRON_NA_RODZAJ).map((s) => grosze({
      typ: /** @type {const} */ ('strona'), etykieta: s.sciezka, sciezka: s.sciezka, adres: adresWejscia(s.sciezka),
      wnioski: s.wnioski, sprzedaze: s.sprzedaze, z_danymi: s.z_danymi, skladka_roczna_suma: s.skladka_roczna_suma,
      prowizja_suma: s.prowizja_suma, bez_stawki: s.bez_stawki,
    }));
    const reszta = wgLiczby.slice(STRON_NA_RODZAJ);
    if (reszta.length) {
      const suma = zero();
      for (const s of reszta) dodaj(suma, s);
      wiersze.push(grosze({ typ: 'pozostale', etykieta: POZOSTALE_STRONY, sciezka: null, adres: null, stron: reszta.length, ...suma }));
    }
    if (ile(r.brak) > 0) wiersze.push(grosze({ typ: 'brak', etykieta: BEZ_STRONY, sciezka: null, adres: null, ...r.brak }));
    return { klucz: k, etykieta: ETYKIETY_ZRODLA[k], stron: r.strony.size, wiersze, razem: grosze(r.razem) };
  });
}

/**
 * Zwija surowe grupy z `ud_leady_statystyki_zrodla` w wiersze tabeli
 * „Według źródła": po jednym na rodzaj (zawsze w kolejności KLUCZE_ZRODLA —
 * także z zerami, żeby było widać, że reklama nic nie dała), z podwierszami.
 *
 * Grupa z SQL: { platne, utm_source, utm_medium, link_agenta, ma_zrodlo,
 * kampania, odsylacz, wnioski, sprzedaze, z_danymi, skladka_roczna_suma,
 * prowizja_suma, bez_stawki } — utm_source i utm_medium już małymi literami
 * i przycięte, `odsylacz` zwalidowany wzorcem (albo null). Rodzaj liczy ta sama
 * reguła co na liście klientów.
 *
 * Podwiersz niesie `typ` — czym jest jego wartość:
 *   'kampania'    Google Ads: nazwa kampanii,
 *   'utm_source'  Inne: wartość utm_source (albo jej brak),
 *   'odsylacz'    kto odesłał — Asystent AI: domena kanoniczna (jeden podwiersz
 *                 na asystenta, czy przyszedł z utm_source, czy z odsyłacza),
 *                 Wyszukiwarka: nazwa (Google pod jedną nazwą niezależnie od
 *                 domeny kraju), Inne: host odsyłacza bez „www.".
 * `klucz` podwiersza to sama wartość; unikalny w wierszu jest dopiero
 * `typ:klucz` (utm_source=facebook.com i host facebook.com to dwa podwiersze)
 * — tak strona kluczuje {#each}.
 *
 * `strony` — tablica `strony` z tej samej funkcji SQL (panel v.0.81); wynik
 * `strony` to bloki „Stron wejścia" (stronyWejscia). Gdy baza jej nie oddaje
 * (panel wdrożony przed migracją etapu 1b), `strony: null`: strona mówi wtedy,
 * że podziału jeszcze nie ma, a źródła z odsyłacza są do aktualizacji bazy
 * liczone jako „Inne" (stara funkcja nie oddaje `odsylacz`).
 *
 * @param {unknown} grupy
 * @param {unknown} [strony]
 */
export function zrodlaWStatystykach(grupy, strony) {
  /** @typedef {'kampania' | 'utm_source' | 'odsylacz'} TypPodwiersza */
  /** @typedef {Miary & { typ: TypPodwiersza, klucz: string, etykieta: string }} Podwiersz */
  /** @type {Map<string, Miary & { klucz: KluczZrodla, etykieta: string, pod: Map<string, Podwiersz> }>} */
  const wiersze = new Map(KLUCZE_ZRODLA.map((k) => [k, { klucz: k, etykieta: ETYKIETY_ZRODLA[k], ...zero(), pod: new Map() }]));
  const razem = zero();

  for (const g of Array.isArray(grupy) ? grupy : []) {
    if (!jestObiektem(g)) continue;
    const { klucz, typ, nazwa } = rozpoznaj(klientZGrupy(g));
    const w = wiersze.get(klucz);
    if (!w) continue;
    dodaj(w, g);
    dodaj(razem, g);

    // Wartość podwiersza ('' = brak) do 100 znaków — tyle przepuszcza portal
    // i tyle oddaje SQL: dwie długie kampanie o tym samym początku nie zleją
    // się po skróceniu etykiety, a wartość z ręcznie spreparowanego wniosku
    // (form_data bez limitu) nie pojedzie w danych strony w całości.
    /** @type {TypPodwiersza | null} */
    const typPod = klucz === 'ads' ? 'kampania' : typ;
    if (typPod !== null) {
      const wartosc = skroc(klucz === 'ads' ? napis(g.kampania) : nazwa, MAKS_KLUCZA);
      const mapKlucz = `${typPod}:${wartosc}`;
      const etykieta = wartosc ? skroc(wartosc, 60) : klucz === 'ads' ? BEZ_KAMPANII : BEZ_UTM_SOURCE;
      const p = w.pod.get(mapKlucz) ?? { typ: typPod, klucz: wartosc, etykieta, ...zero() };
      dodaj(p, g);
      w.pod.set(mapKlucz, p);
    }
  }

  /** @param {Podwiersz} a @param {Podwiersz} b */
  const kolejnosc = (a, b) => (b.wnioski + b.sprzedaze) - (a.wnioski + a.sprzedaze)
    || (a.etykieta < b.etykieta ? -1 : a.etykieta > b.etykieta ? 1 : a.typ < b.typ ? -1 : 1);
  return {
    wiersze: [...wiersze.values()].map((w) => grosze({ ...w, pod: [...w.pod.values()].map(grosze).sort(kolejnosc) })),
    razem: grosze(razem),
    strony: Array.isArray(strony) ? stronyWejscia(strony) : null,
  };
}
