/**
 * Źródło wizyty — skąd przyszedł klient, który składa wniosek.
 *
 * Kampania Google Ads kieruje na stronę główną z UTM-ami, a Google dokleja
 * identyfikator kliknięcia (`gclid`, czasem `gbraid` / `wbraid`) i `gad_*`.
 * Do 20.11.2026 te parametry ginęły przy pierwszym kliknięciu w odnośnik
 * i w `ud_clients` nie było śladu, ile wniosków dała reklama.
 *
 * Parametry jadą między podstronami W ADRESIE (public/zrodlo.js dokleja je do
 * odnośników w chwili kliknięcia), a nie w urządzeniu: bez ciasteczek,
 * localStorage i sessionStorage — ta sama zasada co przy linku agenta
 * (zapis w urządzeniu wymagałby zgody, art. 399 PKE). Kreator czyta je
 * z `location.search` w chwili wysyłki.
 *
 * Do wniosku idą w polu `zrodlo`; form-submit kopiuje całe ciało żądania do
 * `ud_clients.form_data`, więc źródło żyje w `form_data.zrodlo`, nie
 * w kolumnie. Kształt:
 *
 *   { utm_source?, utm_medium?, utm_campaign?, utm_term?, utm_content?,
 *     gad_source?, gad_campaignid?,
 *     odsylacz?,                  // etap 1b: SAM HOST strony, z której klient przyszedł
 *     strona_wejscia?,            // etap 1b: ścieżka pierwszej strony wizyty („/blog/<wpis>/")
 *     platne: boolean,            // w adresie był poprawny gclid / gbraid / wbraid / gad_source
 *     zgoda_marketing: boolean,
 *     gclid? / gbraid? / wbraid?  // WYŁĄCZNIE przy zgoda_marketing === true }
 *
 * Dlaczego identyfikator kliknięcia tylko przy zgodzie na marketing: osoba,
 * która cookies marketingowe odrzuciła, wyraźnie odmówiła pomiaru
 * skuteczności reklam, a `gclid` to dokładnie klucz, po którym Google łączy
 * kliknięcie z konwersją. Bez zgody zostaje sama flaga `platne` — „przyszedł
 * z płatnego kliknięcia", bez identyfikatora.
 *
 * TE SAME REGUŁY stoją w trzech miejscach, których nie da się połączyć
 * importem: tutaj, w apps/portal/public/zrodlo.js (samodzielny skrypt bez
 * importów) i w funkcji Pages licznika kliknięć (funkcje Pages nie importują
 * pakietów workspace'u). Do tego CHECK-i tabeli `ud_klikniecia` w migracjach
 * 20261120100000 i …_klikniecia_wejscie_odsylacz. Zgodność całej czwórki
 * pilnuje apps/portal/test/zrodlo.spec.js — zmiana reguły tutaj bez zmiany tam
 * robi go czerwonym.
 *
 * ETAP 1B (09.12.2026) — STRONA WEJŚCIA I DOMENA ODSYŁACZA. Właściciel chce
 * wiedzieć, które podstrony polecają asystenci AI. Dwa nowe parametry jadą
 * w adresie tą samą drogą co utm_*: `odsylacz` (host strony, z której klient
 * przyszedł) i `wejscie` (ścieżka strony, na którą wszedł). Jedna funkcja,
 * `paryWizyty`, mówi, co jedzie — skrypt strony jest jej kopią, kreator woła
 * ją przez `zrodloZAdresu`. Sedno reguły to stan odsyłacza przeglądarki:
 *
 *   • WŁASNY (odsyłacz http/https z naszego hosta) — środek wizyty: wartości
 *     `odsylacz` i `wejscie` bierzemy z adresu, niczego nie liczymy. Gdy ich
 *     w adresie nie ma, nie zgadujemy (stary skrypt w pamięci przeglądarki
 *     niesie same utm_* — wpisanie wtedy bieżącej strony byłoby nieprawdą).
 *   • KAŻDY INNY (obcy, pusty, nie-adres) — NOWE WEJŚCIE: wartości z adresu
 *     pomijamy i liczymy od nowa. `wejscie` = bieżąca ścieżka; `odsylacz` =
 *     host obcego odsyłacza, jeśli da się go nazwać. Adres skopiowany z paska,
 *     zapisany w zakładce albo zacytowany przez asystenta nie przenosi więc
 *     cudzej strony wejścia do cudzego wniosku.
 *
 * Tylko HOST odsyłacza — nigdy ścieżka ani zapytanie (mogą nieść cudze dane):
 * pełny adres istnieje wyłącznie jako argument `stanOdsylacza`. Nazywamy
 * odsyłacze http/https oraz `android-app:` (aplikacja Google na Androidzie
 * podaje nazwę pakietu zamiast domeny), z kropką i literą w nazwie — nie adres
 * IP i nie nazwę sieci wewnętrznej. `odsylacz` powstaje także przy `utm_source`:
 * ChatGPT odsyłacza nie podaje, więc jego oznaczenie z odsyłaczem Messengera
 * albo Google znaczy link podany dalej, nie polecenie asystenta — rozstrzyga
 * to reguła rodzaju w panelu. Samo `wejscie` źródłem nie jest: bez kampanii
 * i bez odsyłacza nic nie jedzie i wniosek nie dostaje `zrodlo`.
 *
 * Niczego nie zapisujemy w urządzeniu. Czy sam odczyt odsyłacza wymaga zgody
 * (art. 399 PKE), rozstrzyga prawnik — patrz CLAUDE.md, „Źródło leada".
 */

/** Biała lista parametrów źródła — nic poza nią nie jest przenoszone ani zapisywane. */
export const PARAMETRY_ZRODLA = Object.freeze([
  'gclid', 'gbraid', 'wbraid',
  'gad_source', 'gad_campaignid',
  'utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content',
]);

/** Identyfikatory kliknięcia Google — zapisywane tylko przy zgodzie na marketing. */
export const IDENTYFIKATORY_KLIKNIECIA = Object.freeze(['gclid', 'gbraid', 'wbraid']);

/** Parametry, których poprawna obecność znaczy „płatne kliknięcie”. */
export const PARAMETRY_PLATNE = Object.freeze(['gclid', 'gbraid', 'wbraid', 'gad_source']);

const IDENTYFIKATOR = /^[A-Za-z0-9_-]{1,200}$/;
const GAD = /^[A-Za-z0-9_-]{1,32}$/;
const UTM_MAKS = 100;
// eslint-disable-next-line no-control-regex
const ZNAK_STERUJACY = /[\u0000-\u001F\u007F]/;

/**
 * Czy wartość (już po `trim`) jest poprawna dla danego parametru.
 * Identyfikatory: znaki base64url, do 200; `gad_*`: te same znaki, do 32
 * (Google wpisuje tam cyfry albo krótkie tokeny); `utm_*`: 1–100 znaków bez
 * znaków sterujących. Parametr spoza białej listy — zawsze `false`.
 * @param {string} klucz
 * @param {string} wartosc
 * @returns {boolean}
 */
export function wartoscZrodlaPoprawna(klucz, wartosc) {
  if (typeof wartosc !== 'string' || !PARAMETRY_ZRODLA.includes(klucz)) return false;
  if (IDENTYFIKATORY_KLIKNIECIA.includes(klucz)) return IDENTYFIKATOR.test(wartosc);
  if (klucz === 'gad_source' || klucz === 'gad_campaignid') return GAD.test(wartosc);
  // Zostają utm_*. Długość w jednostkach UTF-16 — nigdy nie więcej znaków niż
  // liczy char_length() w Postgresie, więc CHECK tabeli zawsze przepuści.
  return wartosc.length >= 1 && wartosc.length <= UTM_MAKS && !ZNAK_STERUJACY.test(wartosc);
}

/**
 * Poprawne parametry źródła z adresu, w kolejności PARAMETRY_ZRODLA, jako
 * pary [klucz, wartość po trim]. Liczy się PIERWSZE wystąpienie
 * (`URLSearchParams.get`) — gdy ono jest niepoprawne, parametru nie ma,
 * nawet jeśli dalej stoi poprawny duplikat. Nigdy nie rzuca.
 * @param {string} search location.search (z „?” albo bez)
 * @returns {[string, string][]}
 */
export function parametryZrodla(search) {
  try {
    if (typeof search !== 'string' || search === '') return [];
    const p = new URLSearchParams(search);
    const wynik = [];
    for (const klucz of PARAMETRY_ZRODLA) {
      const surowa = p.get(klucz);
      if (surowa === null) continue;
      const wartosc = surowa.trim();
      if (wartoscZrodlaPoprawna(klucz, wartosc)) wynik.push([klucz, wartosc]);
    }
    return wynik;
  } catch {
    return [];
  }
}

/* ── Etap 1b: strona wejścia i domena odsyłacza ─────────────────────────── */

/**
 * Parametry wizyty niesione w adresie obok parametrów kampanii — w tej
 * kolejności, po nich. Osobna lista: mają własne wzorce (reguła utm_* przyjęłaby
 * dowolny tekst), a do wniosku idą pod innymi nazwami (`wejscie` →
 * `strona_wejscia`).
 */
export const PARAMETRY_WIZYTY = Object.freeze(['odsylacz', 'wejscie']);

const ODSYLACZ = /^[a-z0-9.-]{1,100}$/;
const WEJSCIE = /^\/[a-z0-9/_-]{0,150}$/;

/**
 * Wartość parametru wizyty po normalizacji (trim, małe litery) albo null, gdy
 * nie pasuje do wzorca. `odsylacz`: sam host, 1–100 znaków. `wejscie`: ścieżka
 * od ukośnika, do 151 znaków, bez „//" („//host" jako adres względny wskazuje
 * obcy serwer, a panel robi z tej wartości odnośnik). Inny klucz — null.
 * @param {string} klucz 'odsylacz' | 'wejscie'
 * @param {unknown} surowa
 * @returns {string | null}
 */
export function wartoscWizyty(klucz, surowa) {
  if (typeof surowa !== 'string') return null;
  const v = surowa.trim().toLowerCase();
  if (klucz === 'odsylacz') return ODSYLACZ.test(v) ? v : null;
  if (klucz === 'wejscie') return WEJSCIE.test(v) && v.indexOf('//') === -1 ? v : null;
  return null;
}

const bezWww = (host) => (host.indexOf('www.') === 0 ? host.slice(4) : host);
/** „utratadochodu.pl." to ten sam host co „utratadochodu.pl" — kropki końcowe zdejmujemy przed każdym porównaniem. */
const bezKropki = (host) => host.replace(/\.+$/, '');

/**
 * Stan odsyłacza przeglądarki względem hosta strony. `wlasny` — odsyłacz
 * http(s) z naszego hosta (środek wizyty). `host` — nazwa hosta obcego
 * odsyłacza, którą wolno zapisać, albo null. Porównanie z naszym hostem idzie
 * PIERWSZE: serwer testów stoi na adresie IP, brama na `localhost`. Bez hosta
 * strony nie wiemy, co jest nasze — niczego nie nazywamy. Nie rzuca.
 * @param {unknown} odsylacz document.referrer — pełny adres; poza tę funkcję wychodzi tylko host
 * @param {unknown} hostStrony location.hostname
 * @returns {{ wlasny: boolean, host: string | null }}
 */
function stanOdsylacza(odsylacz, hostStrony) {
  const BRAK = { wlasny: false, host: null };
  try {
    if (typeof odsylacz !== 'string' || odsylacz === '') return BRAK;
    const nasz = typeof hostStrony === 'string' ? bezKropki(hostStrony.trim().toLowerCase()) : '';
    if (nasz === '') return BRAK;
    const u = new URL(odsylacz);
    const http = u.protocol === 'http:' || u.protocol === 'https:';
    if (!http && u.protocol !== 'android-app:') return BRAK;
    // Małe litery sami: przy android-app parser adresów nie rusza nazwy pakietu („com.Slack").
    const host = bezKropki(String(u.hostname).toLowerCase());
    if (http && bezWww(host) === bezWww(nasz)) return { wlasny: true, host: null };
    // Adres IP, nazwa sieci wewnętrznej, host spoza wzorca: wejście z zewnątrz,
    // którego nie nazywamy (nic nie mówi o źródle, a mówi coś o osobie).
    if (!ODSYLACZ.test(host) || host.indexOf('.') === -1 || !/[a-z]/.test(host)) return BRAK;
    return { wlasny: false, host };
  } catch {
    return BRAK;
  }
}

/**
 * Host obcego odsyłacza do zapisania albo null (własny, pusty, nie-adres, inny
 * schemat niż http/https/android-app, adres IP, host bez kropki). Nie rzuca.
 * @param {unknown} odsylacz pełny document.referrer
 * @param {unknown} hostStrony location.hostname
 * @returns {string | null}
 */
export function hostOdsylacza(odsylacz, hostStrony) {
  return stanOdsylacza(odsylacz, hostStrony).host;
}

/**
 * Czy odsyłacz pochodzi z naszego hosta (http/https; `www.` po obu stronach
 * bez znaczenia) — czyli czy to środek wizyty. Nie rzuca.
 * @param {unknown} odsylacz
 * @param {unknown} hostStrony
 * @returns {boolean}
 */
export function odsylaczWlasny(odsylacz, hostStrony) {
  return stanOdsylacza(odsylacz, hostStrony).wlasny;
}

/** Pole kontekstu; getter, który rzuca, to brak pola. */
function pole(obiekt, nazwa) {
  try { return obiekt[nazwa]; } catch { return undefined; }
}

/**
 * Bieżąca ścieżka jako strona wejścia albo null: spoza wzorca albo — po
 * zamianie na małe litery — zaczynająca się od prefiksu z listy `bezWejscia`
 * (ścieżki bez Pixela; podaje ją tylko skrypt strony).
 */
function sciezkaWejscia(sciezka, bezWejscia) {
  const v = wartoscWizyty('wejscie', sciezka);
  if (v === null) return null;
  if (Array.isArray(bezWejscia)) {
    for (const prefiks of bezWejscia) {
      if (typeof prefiks === 'string' && prefiks !== '' && v.indexOf(prefiks.toLowerCase()) === 0) return null;
    }
  }
  return v;
}

/**
 * Co jedzie w adresie między podstronami: pary [klucz, wartość] — parametry
 * kampanii (jak `parametryZrodla`), potem `odsylacz`, potem `wejscie` — albo
 * [] gdy nie ma ani kampanii, ani odsyłacza. Reguła dwóch stanów odsyłacza —
 * patrz nagłówek pliku. Nie rzuca.
 *
 * Bez kontekstu albo bez hosta strony (wywołanie jednoargumentowe, kontekst-
 * śmieć) niczego nie liczymy na miejscu: zostają poprawne wartości z adresu.
 *
 * @param {unknown} search location.search
 * @param {{ sciezka?: unknown, odsylacz?: unknown, host?: unknown, bezWejscia?: unknown } | null} [wizyta]
 *   sciezka = location.pathname, odsylacz = document.referrer (pełny), host =
 *   location.hostname, bezWejscia = prefiksy ścieżek, na których strona wejścia
 *   nie powstaje
 * @returns {[string, string][]}
 */
export function paryWizyty(search, wizyta) {
  try {
    const kampania = parametryZrodla(search);
    const p = new URLSearchParams(typeof search === 'string' ? search : '');
    let odsylacz = wartoscWizyty('odsylacz', p.get('odsylacz'));
    let wejscie = wartoscWizyty('wejscie', p.get('wejscie'));

    const jestKontekst = wizyta !== null && typeof wizyta === 'object';
    const host = jestKontekst ? pole(wizyta, 'host') : undefined;
    if (typeof host === 'string' && host.trim() !== '') {
      const stan = stanOdsylacza(pole(wizyta, 'odsylacz'), host);
      if (!stan.wlasny) {
        // Nowe wejście: wartości z adresu nie są nasze (skopiowany link, zakładka).
        odsylacz = stan.host;
        wejscie = sciezkaWejscia(pole(wizyta, 'sciezka'), pole(wizyta, 'bezWejscia'));
      }
    }

    if (kampania.length === 0 && odsylacz === null) return [];
    const pary = kampania.slice();
    if (odsylacz !== null) pary.push(['odsylacz', odsylacz]);
    if (wejscie !== null) pary.push(['wejscie', wejscie]);
    return pary;
  } catch {
    return [];
  }
}

/**
 * Źródło wizyty do wniosku: `{ zrodlo: {...} }` albo `{}`, gdy nie ma ani
 * poprawnego parametru kampanii, ani odsyłacza (także przy samym ?agent= i przy
 * samym ?wejscie=). Nigdy nie rzuca — źródło nie może zatrzymać wniosku —
 * a w `zrodlo` są wyłącznie napisy i wartości logiczne (ciało żądania musi dać
 * się zserializować).
 * @param {unknown} search location.search
 * @param {unknown} zgodaMarketing zgoda na cookies marketingowe w chwili wysyłki
 * @param {{ sciezka?: unknown, odsylacz?: unknown, host?: unknown } | null} [wizyta] kontekst strony
 *   z kreatorem (jak w `paryWizyty`); bez niego liczą się tylko wartości z adresu
 * @returns {{ zrodlo?: Record<string, string | boolean> }}
 */
export function zrodloZAdresu(search, zgodaMarketing, wizyta) {
  try {
    const pary = paryWizyty(search, wizyta);
    if (pary.length === 0) return {};
    const zgoda = zgodaMarketing === true;
    const zrodlo = {};
    // Najpierw kampania, potem wizyta i flagi, na końcu identyfikator — kolejność
    // tylko dla czytelności form_data w panelu; JSON jej nie wymaga.
    for (const [k, v] of pary) {
      if (PARAMETRY_ZRODLA.includes(k) && !IDENTYFIKATORY_KLIKNIECIA.includes(k)) zrodlo[k] = v;
    }
    for (const [k, v] of pary) {
      if (k === 'odsylacz') zrodlo.odsylacz = v;
      if (k === 'wejscie') zrodlo.strona_wejscia = v;
    }
    zrodlo.platne = pary.some(([k]) => PARAMETRY_PLATNE.includes(k));
    zrodlo.zgoda_marketing = zgoda;
    if (zgoda) for (const [k, v] of pary) if (IDENTYFIKATORY_KLIKNIECIA.includes(k)) zrodlo[k] = v;
    return { zrodlo };
  } catch {
    return {};
  }
}
