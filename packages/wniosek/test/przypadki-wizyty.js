/**
 * Przypadki reguły wizyty (etap 1b: `odsylacz` i `wejscie`) — JEDNA tabela dla
 * dwóch testów: test/zrodlo.test.js (pakiet) i apps/portal/test/zrodlo.spec.js
 * (skrypt strony public/zrodlo.js, który jest kopią reguły w ES5). Rozjazd kopii
 * wychodzi tam, gdzie adres spotyka się z odsyłaczem, ścieżką albo hostem —
 * dlatego obok wierszy z wynikiem policzonym na papierze (WZORCOWE) stoi
 * iloczyn wszystkiego ze wszystkim (iloczyn()), na którym oba testy porównują
 * skrypt z pakietem.
 */

export const NASZ = 'utratadochodu.pl';
/** Ścieżki bez Pixela — tak je podaje skrypt strony (TAGI.bezPixela). */
export const BEZ_WEJSCIA = ['/wniosek/', '/podziekowanie/', '/wycofaj-zgode/'];

/** Odsyłacz z pełnym adresem: ścieżka i zapytanie nie mogą wyjść poza funkcję. */
export const PERPLEXITY = 'https://www.perplexity.ai/search/x?q=tajne';

/**
 * Wiersze wzorcowe: [opis, zapytanie, odsyłacz, ścieżka, host, bezWejscia, wynik].
 * Wynik to pary [klucz, wartość] w kolejności kontraktu.
 */
export const WZORCOWE = [
  // Bez parametrów: czyste adresy, chyba że odsyłacz jest obcy.
  ['nic', '', '', '/blog/x/', NASZ, undefined, []],
  ['odsyłacz własny', '', 'https://utratadochodu.pl/a/?x=1', '/blog/x/', NASZ, undefined, []],
  ['odsyłacz własny z www.', '', 'https://www.utratadochodu.pl/a/', '/blog/x/', NASZ, undefined, []],
  ['strona z www., odsyłacz bez', '', 'https://utratadochodu.pl/a/', '/blog/x/', 'www.utratadochodu.pl', undefined, []],
  ['odsyłacz własny po http', '', 'http://utratadochodu.pl/a/', '/blog/x/', NASZ, undefined, []],
  ['obcy: sam host, bez ścieżki i zapytania', '', PERPLEXITY, '/blog/x/', NASZ, undefined,
    [['odsylacz', 'www.perplexity.ai'], ['wejscie', '/blog/x/']]],
  ['obcy: wielkie litery i port', '', 'https://WWW.Perplexity.AI:8443/s', '/blog/x/', NASZ, undefined,
    [['odsylacz', 'www.perplexity.ai'], ['wejscie', '/blog/x/']]],
  ['obcy: dane logowania w adresie', '', 'https://jan:haslo@www.perplexity.ai/x', '/blog/x/', NASZ, undefined,
    [['odsylacz', 'www.perplexity.ai'], ['wejscie', '/blog/x/']]],
  ['obcy: host tylko podobny do naszego', '', 'https://utratadochodu.pl.evil.com/', '/blog/x/', NASZ, undefined,
    [['odsylacz', 'utratadochodu.pl.evil.com'], ['wejscie', '/blog/x/']]],
  ['obcy: subdomena naszej domeny (panel ofert)', '', 'https://app.utratadochodu.pl/offer/abc', '/blog/x/', NASZ, undefined,
    [['odsylacz', 'app.utratadochodu.pl'], ['wejscie', '/blog/x/']]],
  ['obcy: aplikacja Google na Androidzie — nazwa pakietu', '',
    'android-app://com.google.android.googlequicksearchbox/https/www.google.com', '/blog/x/', NASZ, undefined,
    [['odsylacz', 'com.google.android.googlequicksearchbox'], ['wejscie', '/blog/x/']]],
  ['obcy bez nazwy: IP', '', 'http://192.168.0.5/intranet', '/blog/x/', NASZ, undefined, []],
  ['obcy bez nazwy: host bez kropki', '', 'http://intranet/', '/blog/x/', NASZ, undefined, []],
  ['obcy bez nazwy: IPv6', '', 'http://[::1]:8080/', '/blog/x/', NASZ, undefined, []],
  ['obcy bez nazwy: podkreślnik w hoście', '', 'https://my_site.example.com/', '/blog/x/', NASZ, undefined, []],
  ['nie-adres', '', 'nie-adres', '/blog/x/', NASZ, undefined, []],
  ['about:blank', '', 'about:blank', '/blog/x/', NASZ, undefined, []],
  ['inny schemat', '', 'ios-app://544007664/x', '/blog/x/', NASZ, undefined, []],

  // Kampania w adresie.
  ['utm bez odsyłacza: strona wejścia = bieżąca', '?utm_source=chatgpt.com', '', '/blog/x/', NASZ, undefined,
    [['utm_source', 'chatgpt.com'], ['wejscie', '/blog/x/']]],
  ['utm + odsyłacz obcy: odsyłacz zapisany mimo utm_source', '?utm_source=chatgpt.com', 'https://l.messenger.com/', '/blog/x/', NASZ, undefined,
    [['utm_source', 'chatgpt.com'], ['odsylacz', 'l.messenger.com'], ['wejscie', '/blog/x/']]],
  ['utm + odsyłacz własny, bez wejscie: nic nie dopisujemy', '?utm_source=chatgpt.com', 'https://utratadochodu.pl/blog/x/', '/kalkulator/', NASZ, undefined,
    [['utm_source', 'chatgpt.com']]],
  ['gclid + Google', '?gclid=abc', 'https://www.google.com/', '/blog/x/', NASZ, undefined,
    [['gclid', 'abc'], ['odsylacz', 'www.google.com'], ['wejscie', '/blog/x/']]],
  ['niepoprawne utm_source nie jest kampanią', `?utm_source=${'k'.repeat(101)}`, '', '/blog/x/', NASZ, undefined, []],
  ['niepoprawne utm_source + obcy odsyłacz', `?utm_source=${'k'.repeat(101)}`, PERPLEXITY, '/blog/x/', NASZ, undefined,
    [['odsylacz', 'www.perplexity.ai'], ['wejscie', '/blog/x/']]],

  // Parametry wizyty w adresie: ufamy im tylko w środku wizyty.
  ['środek wizyty: oba z adresu', '?odsylacz=www.google.com&wejscie=%2Fa%2F', 'https://utratadochodu.pl/a/', '/kalkulator/', NASZ, undefined,
    [['odsylacz', 'www.google.com'], ['wejscie', '/a/']]],
  ['środek wizyty: kampania i oba z adresu, w kolejności kontraktu',
    '?wejscie=%2Fa%2F&odsylacz=www.google.com&utm_campaign=k&gclid=abc', 'https://utratadochodu.pl/a/', '/kalkulator/', NASZ, undefined,
    [['gclid', 'abc'], ['utm_campaign', 'k'], ['odsylacz', 'www.google.com'], ['wejscie', '/a/']]],
  ['środek wizyty: normalizacja wartości z adresu', '?odsylacz=%20WWW.Google.COM%20&wejscie=%20%2FBlog%2FA%2F', 'https://utratadochodu.pl/a/', '/kalkulator/', NASZ, undefined,
    [['odsylacz', 'www.google.com'], ['wejscie', '/blog/a/']]],
  ['środek wizyty: samo wejscie nie jest źródłem', '?wejscie=%2Fa%2F', 'https://utratadochodu.pl/a/', '/kalkulator/', NASZ, undefined, []],
  ['środek wizyty: niepoprawne wartości odpadają', '?utm_source=x&odsylacz=a%2Fb&wejscie=%2F%2Fevil%2F', 'https://utratadochodu.pl/a/', '/kalkulator/', NASZ, undefined,
    [['utm_source', 'x']]],
  ['środek wizyty: pierwsze wystąpienie niepoprawne = brak', '?utm_source=x&wejscie=%2Fa.b&wejscie=%2Fa%2F', 'https://utratadochodu.pl/a/', '/kalkulator/', NASZ, undefined,
    [['utm_source', 'x']]],
  ['nowe wejście bez odsyłacza: cudze wartości z adresu odpadają', '?odsylacz=www.google.com&wejscie=%2Fa%2F', '', '/kalkulator/', NASZ, undefined, []],
  ['nowe wejście bez odsyłacza: kampania zostaje, strona wejścia = bieżąca', '?utm_source=x&odsylacz=www.google.com&wejscie=%2Fa%2F', '', '/kalkulator/', NASZ, undefined,
    [['utm_source', 'x'], ['wejscie', '/kalkulator/']]],
  ['nowe wejście z obcym odsyłaczem: oba liczone od nowa', '?odsylacz=www.google.com&wejscie=%2Fa%2F', 'https://www.bing.com/search?q=x', '/kalkulator/', NASZ, undefined,
    [['odsylacz', 'www.bing.com'], ['wejscie', '/kalkulator/']]],
  ['nowe wejście z odsyłaczem bez nazwy: cudze wartości odpadają', '?odsylacz=www.google.com&wejscie=%2Fa%2F', 'http://192.168.0.5/', '/kalkulator/', NASZ, undefined, []],
  ['nowe wejście z odsyłaczem bez nazwy + kampania', '?utm_source=x&wejscie=%2Fa%2F', 'http://intranet/', '/kalkulator/', NASZ, undefined,
    [['utm_source', 'x'], ['wejscie', '/kalkulator/']]],

  // Bieżąca ścieżka.
  ['ścieżka małymi literami', '?utm_source=x', '', '/Blog/X/', NASZ, undefined, [['utm_source', 'x'], ['wejscie', '/blog/x/']]],
  ['strona główna', '?utm_source=x', '', '/', NASZ, undefined, [['utm_source', 'x'], ['wejscie', '/']]],
  ['ścieżka z kropką', '?utm_source=x', '', '/llms.txt', NASZ, undefined, [['utm_source', 'x']]],
  ['ścieżka z „//"', '?utm_source=x', '', '//x/', NASZ, undefined, [['utm_source', 'x']]],
  ['ścieżka 151 znaków', '?utm_source=x', '', `/${'a'.repeat(150)}`, NASZ, undefined, [['utm_source', 'x'], ['wejscie', `/${'a'.repeat(150)}`]]],
  ['ścieżka 152 znaki', '?utm_source=x', '', `/${'a'.repeat(151)}`, NASZ, undefined, [['utm_source', 'x']]],
  ['nowe wejście, ścieżka spoza wzorca: wejscie z adresu też odpada', '?utm_source=x&wejscie=%2Fa%2F', '', '/a.b', NASZ, undefined, [['utm_source', 'x']]],

  // Ścieżki bez Pixela: skrypt strony nie wytwarza na nich wejscie.
  ['bez Pixela: /wniosek/', '', PERPLEXITY, '/wniosek/', NASZ, BEZ_WEJSCIA, [['odsylacz', 'www.perplexity.ai']]],
  ['bez Pixela: prefiks', '?utm_source=x', '', '/wniosek/x/', NASZ, BEZ_WEJSCIA, [['utm_source', 'x']]],
  ['bez Pixela: wielkie litery', '?utm_source=x', '', '/Wniosek/', NASZ, BEZ_WEJSCIA, [['utm_source', 'x']]],
  ['bez Pixela: /uk/wniosek/ to inna ścieżka', '?utm_source=x', '', '/uk/wniosek/', NASZ, BEZ_WEJSCIA, [['utm_source', 'x'], ['wejscie', '/uk/wniosek/']]],
  ['bez Pixela: środek wizyty — wejscie z adresu jedzie dalej', '?utm_source=x&wejscie=%2Fblog%2Fx%2F', 'https://utratadochodu.pl/blog/x/', '/wniosek/', NASZ, BEZ_WEJSCIA,
    [['utm_source', 'x'], ['wejscie', '/blog/x/']]],
  ['kreator (bez listy): wejście prosto na wniosek', '?utm_source=chatgpt.com', '', '/wniosek/', NASZ, undefined,
    [['utm_source', 'chatgpt.com'], ['wejscie', '/wniosek/']]],

  // Serwer testów stoi na adresie IP: porównanie z naszym hostem idzie PRZED filtrem IP.
  ['nasz host to IP: odsyłacz własny', '?utm_source=x', 'http://127.0.0.1:4321/a/', '/kalkulator/', '127.0.0.1', undefined, [['utm_source', 'x']]],
  ['nasz host to IP: obcy odsyłacz', '', 'http://www.perplexity.ai/', '/', '127.0.0.1', undefined, [['odsylacz', 'www.perplexity.ai'], ['wejscie', '/']]],
  ['nasz host bez kropki (brama): odsyłacz własny', '?utm_source=x', 'http://localhost:4488/', '/wniosek/', 'localhost', undefined, [['utm_source', 'x']]],

  // Kropka końcowa („utratadochodu.pl." to ten sam host) — po obu stronach porównania i przed testem
  // „ma kropkę": inaczej własna domena trafia do `odsylacz`, a nazwa sieci wewnętrznej przechodzi filtr.
  ['kropka końcowa w odsyłaczu własnym: środek wizyty', '?odsylacz=www.perplexity.ai&wejscie=%2Fblog%2Fx%2F', 'https://UtrataDochodu.pl./blog/x/',
    '/kalkulator/', NASZ, undefined, [['odsylacz', 'www.perplexity.ai'], ['wejscie', '/blog/x/']]],
  ['kropka końcowa w hoście strony: środek wizyty', '?odsylacz=www.perplexity.ai&wejscie=%2Fblog%2Fx%2F', 'https://utratadochodu.pl/blog/x/',
    '/kalkulator/', 'utratadochodu.pl.', undefined, [['odsylacz', 'www.perplexity.ai'], ['wejscie', '/blog/x/']]],
  ['kropka końcowa w obcym odsyłaczu: host bez niej', '', 'https://www.google.com./', '/blog/x/', NASZ, undefined,
    [['odsylacz', 'www.google.com'], ['wejscie', '/blog/x/']]],
  ['nazwa sieci wewnętrznej z kropką końcową', '', 'http://intranet./wiki?q=tajne', '/blog/x/', NASZ, undefined, []],
  ['localhost z kropką końcową', '', 'http://localhost.:3000/', '/blog/x/', NASZ, undefined, []],

  // Schematy: tylko http, https i android-app. Nazwa pakietu małymi literami; android-app nigdy nie jest „własny".
  ['aplikacja na Androidzie: wielkie litery w nazwie pakietu', '', 'android-app://com.Slack/', '/blog/x/', NASZ, undefined,
    [['odsylacz', 'com.slack'], ['wejscie', '/blog/x/']]],
  ['android-app z nazwą jak nasz host to nie środek wizyty', '?odsylacz=www.google.com&wejscie=%2Fa%2F', 'android-app://utratadochodu.pl/',
    '/blog/x/', NASZ, undefined, [['odsylacz', 'utratadochodu.pl'], ['wejscie', '/blog/x/']]],
  ['inny schemat z nazywalnym hostem: ios-app', '', 'ios-app://com.apple.mobilesafari/x?q=tajne', '/blog/x/', NASZ, undefined, []],
  ['inny schemat z nazywalnym hostem: ftp', '', 'ftp://ftp.example.com/pub/tajne', '/blog/x/', NASZ, undefined, []],
];

/* ── Iloczyn: wszystko ze wszystkim (bez oczekiwań — do porównania kopii) ── */

export const ZAPYTANIA = [
  '', '?agent=0004', '?utm_source=chatgpt.com', '?utm_source=', `?utm_source=${'k'.repeat(101)}`, '?gclid=abc', '?utm_campaign=k&utm_medium=cpc',
  '?odsylacz=www.google.com', '?wejscie=%2Fa%2F', '?odsylacz=www.google.com&wejscie=%2Fa%2F',
  '?utm_source=x&odsylacz=www.google.com&wejscie=%2Fa%2F', '?utm_source=x&wejscie=%2Fa%2F',
  '?odsylacz=WWW.Google.COM&wejscie=%2FA%2F', '?odsylacz=a%2Fb&wejscie=%2F%2Fevil%2F', '?odsylacz=&wejscie=',
  `?odsylacz=${'a'.repeat(100)}&wejscie=%2F${'a'.repeat(150)}`, `?odsylacz=${'a'.repeat(101)}&wejscie=%2F${'a'.repeat(151)}`,
  '?odsylacz=x.pl%3A8443&wejscie=%2Fa.b', '?odsylacz=zly%20host&odsylacz=dobry.pl&utm_source=x', '?wejscie=%2Fa%2F&wejscie=%2Fb%2F&gclid=abc',
  '?odsylacz=https%3A%2F%2Fwww.perplexity.ai%2Fsearch%3Fq%3Dtajne&utm_source=x', '?wejscie=%2Fa%3Fb%3D1&utm_source=x',
  '?ODSYLACZ=www.google.com&WEJSCIE=%2Fa%2F&utm_source=x', '?odsylacz=%20www.google.com%20&wejscie=%09%2Fa%2F%0A&utm_source=x',
];

export const ODSYLACZE = [
  '', PERPLEXITY, 'https://chatgpt.com/', 'https://l.messenger.com/', 'https://WWW.Perplexity.AI:8443/s',
  'https://utratadochodu.pl/a/?x=1', 'https://www.utratadochodu.pl/', 'http://utratadochodu.pl/', 'http://127.0.0.1:4321/a/', 'http://localhost:4488/x',
  'https://utratadochodu.pl.evil.com/', 'https://evil-utratadochodu.pl/', 'https://app.utratadochodu.pl/', 'https://utratadochodu.pages.dev/',
  'android-app://com.google.android.googlequicksearchbox/https/www.google.com', 'android-app://com.google.android.gm/',
  'http://192.168.0.5/', 'http://intranet/', 'http://[::1]/', 'https://my_site.example.com/', 'https://xn--bcher-kva.example/',
  'https://www.google.com./', 'nie-adres', 'about:blank', 'ios-app://544007664/x', 'javascript:alert(1)', 'data:text/html,x', 'file:///etc/passwd',
  `https://${'a'.repeat(95)}.example/`, 'https://jan:haslo@www.perplexity.ai/x', '   ',
  // Po przeglądzie z 10.12.2026: kropka końcowa i schematy z nazywalnym hostem.
  'https://UtrataDochodu.pl./blog/x/', 'http://intranet./wiki?q=tajne', 'http://localhost.:3000/', 'https://a.b../',
  'android-app://com.Slack/', 'android-app://utratadochodu.pl/', 'ios-app://com.apple.mobilesafari/x?q=tajne', 'ftp://ftp.example.com/pub/tajne',
];

export const SCIEZKI = [
  '/', '/blog/x/', '/Blog/X/', '/wniosek/', '/wniosek/x/', '/Wniosek/', '/uk/wniosek/', '/podziekowanie/', '/wycofaj-zgode/',
  '/llms.txt', '//x/', '/a//b/', `/${'a'.repeat(150)}`, `/${'a'.repeat(151)}`, '/zażółć/', '/a b/', '', 'blog/x/',
];

export const HOSTY = [NASZ, 'www.utratadochodu.pl', '127.0.0.1', 'localhost', 'UTRATADOCHODU.PL', 'utratadochodu.pl.'];

export const LISTY_BEZ_WEJSCIA = [undefined, BEZ_WEJSCIA];

/** Wszystkie kombinacje: { search, odsylacz, sciezka, host, bezWejscia }. */
export function* iloczyn() {
  for (const search of ZAPYTANIA) {
    for (const odsylacz of ODSYLACZE) {
      for (const sciezka of SCIEZKI) {
        for (const host of HOSTY) {
          for (const bezWejscia of LISTY_BEZ_WEJSCIA) yield { search, odsylacz, sciezka, host, bezWejscia };
        }
      }
    }
  }
}
