/* UtrataDochodu — zrodlo.js
   Źródło wizyty jedzie z klientem między podstronami — w ADRESIE, nie
   w urządzeniu.

   Kampania Google Ads kieruje na stronę główną z UTM-ami, a Google dokleja
   identyfikator kliknięcia (gclid, czasem gbraid / wbraid) i gad_*. Do
   20.11.2026 te parametry ginęły przy pierwszym kliknięciu w odnośnik, więc
   wniosek złożony dwie strony dalej nie wiedział, że klient przyszedł
   z reklamy. Ten skrypt dokleja je do odnośników wewnętrznych w chwili
   kliknięcia, a kreator wniosku czyta je z location.search przy wysyłce
   (zrodloZAdresu w @ud/wniosek → form_data.zrodlo).

   Dlaczego adres, a nie sessionStorage ani ciasteczko: zapis w urządzeniu na
   potrzeby pomiaru wymagałby zgody (art. 399 PKE) — ta sama zasada co przy
   linku agenta (?agent=). Skrypt NICZEGO nie zapisuje: bez cookies,
   localStorage, sessionStorage i IndexedDB.

   Dlaczego w chwili kliknięcia, a nie przepisanie odnośników przy wczytaniu:
   odnośniki z wysp Svelte powstają po hydratacji, a kalkulator przepisuje
   swoje przy każdej zmianie kwoty. Delegacja `click` i `auxclick` (środkowy
   przycisk — nowa karta) na document łapie je wszystkie, także te dodane
   później. Roboty nie klikają, więc w HTML-u, który czytają, adresy są
   czyste.

   Czego nie ruszamy: obce domeny, mailto:/tel:/javascript:, same kotwice #,
   odnośniki z `download`, pliki (/owu/, /media/, /pobierz/, .pdf, .md, .txt,
   .xml i inne), /podziekowanie/. Parametru, który odnośnik już ma (?agent=,
   ?dochod=, ?odkladam=, ?z=), nie nadpisujemy, a fragment #… zostaje.

   Reguły wartości to KOPIA reguł z packages/wniosek/src/zrodlo.js — skrypt
   jest samodzielny (bez importów), bo ładuje go każda strona z Baza.astro
   bez bundlera. Zgodność kopii pilnuje test/zrodlo.spec.js.

   Skrypt NIGDY nie rzuca: awaria.js zamienia nieobsłużony błąd z naszej
   domeny w okienko awarii, a źródło wizyty nie jest warte straszenia
   klienta. Stąd try/catch wszędzie, także w obsłudze zdarzeń, i składnia
   ES5 (błąd składni w starej przeglądarce byłby nie do złapania).

   Nawigacje programowe: window.UDZrodlo.adres('/wniosek/') zwraca adres
   z doklejonymi parametrami (albo wejście bez zmian). Przekierowanie na
   /podziekowanie/ po wysyłce wniosku celowo idzie bez nich.

   Skutek uboczny, o którym trzeba wiedzieć przy czytaniu Ads i GA4: sam
   skrypt nic nikomu nie wysyła, ale istniejące tagi (GA4, Ads, Pixel —
   tylko po zgodzie, zgody.js) widzą teraz gclid i utm_* także w adresach
   podstron, nie tylko strony wejścia. Kto zgodzi się na cookies dopiero na
   /wniosek/, ma tam gclid w adresie, więc łącznik konwersji Ads go złapie —
   liczba konwersji z Ads i atrybucja w GA4 mogą po wdrożeniu wzrosnąć (jak
   przy url_passthrough w Consent Mode). Pixel poza TAGI.bezPixela (np.
   /kalkulator/) dostaje w adresie strony identyfikator kliknięcia Google.

   Adres podstrony skopiowany z paska i wysłany dalej niesie gclid i UTM-y
   pierwszej osoby (portal nie ma przycisku „Udostępnij", a arkusze
   udostępniania Safari i Chrome wysyłają canonical, więc tylko ręczne
   kopiowanie). Wniosek odbiorcy będzie wtedy „Google Ads" z cudzym gclid —
   import konwersji offline (etap 2, jeszcze go nie ma) musi wysłać jeden
   gclid najwyżej raz, a ten sam gclid u różnych klientów pominąć.

   ETAP 1B (09.12.2026) — STRONA WEJŚCIA I DOMENA ODSYŁACZA. Właściciel chce
   wiedzieć, które podstrony polecają asystenci AI, a Perplexity, Gemini,
   Copilot i wyszukiwarki nie doklejają żadnego utm_source — przeglądarka
   podaje za to odsyłacz. Dwa nowe parametry jadą tą samą drogą co utm_*:
   `odsylacz` (SAM HOST strony, z której klient przyszedł — nigdy ścieżka ani
   zapytanie, bo mogą nieść cudze dane) i `wejscie` (ścieżka strony, na którą
   wszedł). O tym, skąd się biorą, decyduje odsyłacz przeglądarki:

     • z naszego hosta — środek wizyty: bierzemy to, co przyjechało w adresie,
       i niczego nie liczymy (brakującego `wejscie` nie zgadujemy);
     • każdy inny (obcy, pusty) — NOWE WEJŚCIE: wartości z adresu pomijamy
       i liczymy od nowa. `wejscie` = bieżąca ścieżka, `odsylacz` = host obcego
       odsyłacza, jeśli da się go nazwać (http, https albo android-app; z kropką
       i literą, więc nie adres IP ani nazwa sieci wewnętrznej). Adres
       skopiowany z paska albo zapisany w zakładce nie przenosi więc cudzej
       strony wejścia.

   Samo `wejscie` niczego nie uruchamia: wizyta bez parametrów kampanii i bez
   zewnętrznego odsyłacza ma dalej czyste adresy i zero nasłuchów. Na ścieżkach
   bez Pixela (/wniosek/, /podziekowanie/, /wycofaj-zgode/ — window.UD_TAGI.
   bezPixela) `wejscie` nie powstaje: adres następnej strony poszedłby do
   Pixela z informacją, że wizyta zaczęła się od strony z ankietą medyczną.
   Kreator liczy stronę wejścia sam, z tej samej reguły (paryWizyty w
   @ud/wniosek), której ten fragment jest kopią; zgodność na wspólnej tabeli
   przypadków pilnuje test/zrodlo.spec.js.

   Skutek uboczny: od tego etapu adresy z parametrami ma KAŻDA wizyta z innej
   strony (większość ruchu z wyszukiwarek), nie tylko ruch z kampanii — po
   zgodzie na cookies GA4, Ads i Pixel widzą `odsylacz` i `wejscie` w adresach
   kolejnych stron. Nadal niczego nie zapisujemy w urządzeniu; czy sam odczyt
   document.referrer wymaga zgody (art. 399 PKE), rozstrzyga prawnik.
*/
(function () {
  'use strict';

  var api = { adres: function (href) { return href; } };
  try { window.UDZrodlo = api; } catch (e) { /* nic */ }

  try {
    /* ── reguły (kopia packages/wniosek/src/zrodlo.js) ─────── */

    var PARAMETRY = [
      'gclid', 'gbraid', 'wbraid',
      'gad_source', 'gad_campaignid',
      'utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content'
    ];
    var IDENTYFIKATORY = ['gclid', 'gbraid', 'wbraid'];
    var IDENTYFIKATOR = /^[A-Za-z0-9_-]{1,200}$/;
    var GAD = /^[A-Za-z0-9_-]{1,32}$/;
    var UTM_MAKS = 100;
    var STERUJACY = /[\u0000-\u001F\u007F]/;

    var poprawna = function (klucz, wartosc) {
      if (typeof wartosc !== 'string') return false;
      if (IDENTYFIKATORY.indexOf(klucz) !== -1) return IDENTYFIKATOR.test(wartosc);
      if (klucz === 'gad_source' || klucz === 'gad_campaignid') return GAD.test(wartosc);
      if (PARAMETRY.indexOf(klucz) === -1) return false;
      return wartosc.length >= 1 && wartosc.length <= UTM_MAKS && !STERUJACY.test(wartosc);
    };

    /* Pierwsze wystąpienie (URLSearchParams.get), po trim, w kolejności PARAMETRY. */
    var zAdresu = function (search) {
      var p = new URLSearchParams(typeof search === 'string' ? search : '');
      var wynik = [];
      for (var i = 0; i < PARAMETRY.length; i++) {
        var surowa = p.get(PARAMETRY[i]);
        if (surowa === null) continue;
        var wartosc = surowa.trim();
        if (poprawna(PARAMETRY[i], wartosc)) wynik.push([PARAMETRY[i], wartosc]);
      }
      return wynik;
    };

    /* ── strona wejścia i domena odsyłacza (kopia paryWizyty z pakietu) ── */

    var ODSYLACZ = /^[a-z0-9.-]{1,100}$/;
    var WEJSCIE = /^\/[a-z0-9\/_-]{0,150}$/;
    /* Ścieżki bez Pixela — kopia TAGI.bezPixela (src/lib/analityka.ts) na wypadek,
       gdyby window.UD_TAGI nie było; zgodność z TAGI sprawdza test. */
    var BEZ_WEJSCIA = ['/wniosek/', '/podziekowanie/', '/wycofaj-zgode/'];

    /* Wartość po normalizacji (trim, małe litery) albo null. */
    var wizyty = function (klucz, surowa) {
      if (typeof surowa !== 'string') return null;
      var v = surowa.trim().toLowerCase();
      if (klucz === 'odsylacz') return ODSYLACZ.test(v) ? v : null;
      if (klucz === 'wejscie') return WEJSCIE.test(v) && v.indexOf('//') === -1 ? v : null;
      return null;
    };

    var bezWww = function (host) { return host.indexOf('www.') === 0 ? host.slice(4) : host; };
    /* „utratadochodu.pl." to ten sam host — kropki końcowe zdejmujemy przed każdym porównaniem. */
    var bezKropki = function (host) { return host.replace(/\.+$/, ''); };

    /* wlasny — odsyłacz http(s) z naszego hosta; host — nazwa hosta obcego
       odsyłacza do zapisania albo null. Pełny adres odsyłacza nie wychodzi poza
       tę funkcję. Porównanie z naszym hostem idzie pierwsze. */
    var stanOdsylacza = function (odsylacz, hostStrony) {
      var BRAK = { wlasny: false, host: null };
      try {
        if (typeof odsylacz !== 'string' || odsylacz === '') return BRAK;
        var nasz = typeof hostStrony === 'string' ? bezKropki(hostStrony.trim().toLowerCase()) : '';
        if (nasz === '') return BRAK;
        var u = new URL(odsylacz);
        var http = u.protocol === 'http:' || u.protocol === 'https:';
        if (!http && u.protocol !== 'android-app:') return BRAK;
        var host = bezKropki(String(u.hostname).toLowerCase());
        if (http && bezWww(host) === bezWww(nasz)) return { wlasny: true, host: null };
        if (!ODSYLACZ.test(host) || host.indexOf('.') === -1 || !/[a-z]/.test(host)) return BRAK;
        return { wlasny: false, host: host };
      } catch (e) {
        return BRAK;
      }
    };

    var sciezkaWejscia = function (sciezka, bezWejscia) {
      var v = wizyty('wejscie', sciezka);
      if (v === null) return null;
      if (Array.isArray(bezWejscia)) {
        for (var i = 0; i < bezWejscia.length; i++) {
          var prefiks = bezWejscia[i];
          if (typeof prefiks === 'string' && prefiks !== '' && v.indexOf(prefiks.toLowerCase()) === 0) return null;
        }
      }
      return v;
    };

    /* Wszystko liczone RAZ, przy starcie (portal nie ma nawigacji bez
       przeładowania), a każdy odczyt w osobnym try: zablokowany
       document.referrer nie może wyłączyć niesienia utm_*. */
    var search = '';
    try { search = location.search; } catch (e) { search = ''; }
    var pary = [];
    try { pary = zAdresu(search); } catch (e) { pary = []; }

    var odsylacz = null;
    var wejscie = null;
    try {
      var zapytanie = new URLSearchParams(typeof search === 'string' ? search : '');
      odsylacz = wizyty('odsylacz', zapytanie.get('odsylacz'));
      wejscie = wizyty('wejscie', zapytanie.get('wejscie'));
    } catch (e) { odsylacz = null; wejscie = null; }

    var hostStrony;
    try { hostStrony = location.hostname; } catch (e) { hostStrony = undefined; }
    if (typeof hostStrony === 'string' && hostStrony.trim() !== '') {
      var odsylaczStrony;
      try { odsylaczStrony = document.referrer; } catch (e) { odsylaczStrony = undefined; }
      var stan = stanOdsylacza(odsylaczStrony, hostStrony);
      if (!stan.wlasny) {
        // Nowe wejście: wartości z adresu nie są nasze (skopiowany link, zakładka).
        odsylacz = stan.host;
        var sciezka;
        try { sciezka = location.pathname; } catch (e) { sciezka = undefined; }
        var bezWejscia = BEZ_WEJSCIA;
        try {
          if (window.UD_TAGI && Array.isArray(window.UD_TAGI.bezPixela)) bezWejscia = window.UD_TAGI.bezPixela;
        } catch (e) { bezWejscia = BEZ_WEJSCIA; }
        wejscie = sciezkaWejscia(sciezka, bezWejscia);
      }
    }

    // Ani kampanii, ani odsyłacza — nic do niesienia, nie słuchamy kliknięć.
    // Samo `wejscie` źródłem nie jest, więc dopisujemy je dopiero po tym warunku.
    if (pary.length === 0 && odsylacz === null) return;
    if (odsylacz !== null) pary.push(['odsylacz', odsylacz]);
    if (wejscie !== null) pary.push(['wejscie', wejscie]);

    /* ── co dekorujemy ─────────────────────────────────────── */

    /* Pliki i adresy plików: robot czy agent, który je zapisze, nie ma
       z kampanią nic wspólnego, a /owu/ i /media/ są buforowane po adresie. */
    var BEZ_PREFIKSU = ['/owu/', '/media/', '/pobierz/', '/podziekowanie/'];
    var PLIK = /\.(?:pdf|md|txt|xml|json|jpe?g|png|gif|webp|avif|svg|ico|js|mjs|css|zip|csv)$/i;

    /** Adres z doklejonymi parametrami albo null, gdy nie dekorujemy. */
    var udekorowany = function (surowy) {
      if (typeof surowy !== 'string') return null;
      var s = surowy.replace(/^\s+|\s+$/g, '');
      if (s === '' || s.charAt(0) === '#') return null;
      var url = new URL(s, document.baseURI);
      if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
      if (url.origin !== location.origin) return null;
      var sciezka = url.pathname;
      if (sciezka === '/podziekowanie') return null;
      for (var i = 0; i < BEZ_PREFIKSU.length; i++) {
        if (sciezka.indexOf(BEZ_PREFIKSU[i]) === 0) return null;
      }
      if (PLIK.test(sciezka)) return null;

      // Dopisujemy na końcu zapytania zamiast przez searchParams.append:
      // to ostatnie przepisałoby całe istniejące zapytanie (np. %20 → +),
      // a parametry odnośnika mają zostać bajt w bajt.
      var dopisek = [];
      for (var j = 0; j < pary.length; j++) {
        if (url.searchParams.has(pary[j][0])) continue;   // tego nie nadpisujemy
        dopisek.push(encodeURIComponent(pary[j][0]) + '=' + encodeURIComponent(pary[j][1]));
      }
      if (dopisek.length === 0) return null;
      url.search = (url.search ? url.search + '&' : '?') + dopisek.join('&');
      return url.href;                                       // fragment #… zostaje
    };

    api.adres = function (href) {
      try {
        var nowy = udekorowany(href);
        return nowy === null ? href : nowy;
      } catch (e) {
        return href;
      }
    };

    /* ── kliknięcia ────────────────────────────────────────── */

    var naKlik = function (e) {
      try {
        var el = e && e.target;
        if (el && el.nodeType !== 1) el = el.parentElement;    // kliknięty tekst
        if (!el || typeof el.closest !== 'function') return;
        var a = el.closest('a[href]');
        if (!a || a.hasAttribute('download')) return;
        var nowy = udekorowany(a.getAttribute('href'));
        if (nowy !== null) a.setAttribute('href', nowy);
      } catch (err) { /* źródło nie może zepsuć kliknięcia */ }
    };

    // Faza przechwytywania: zanim cokolwiek innego obsłuży kliknięcie, a przed
    // domyślną akcją (przejście), która czyta href dopiero po zdarzeniu.
    document.addEventListener('click', naKlik, true);
    // Środkowy przycisk otwiera nową kartę bez zdarzenia `click`. Prawego nie
    // ruszamy — „Kopiuj adres linku” nie powinien wynosić cudzego gclid.
    document.addEventListener('auxclick', function (e) {
      try { if (e.button === 1) naKlik(e); } catch (err) { /* j.w. */ }
    }, true);
  } catch (e) { /* bez źródła strona działa dalej */ }
})();
