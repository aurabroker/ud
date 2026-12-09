# Źródło leada, etap 1b: strona wejścia i domena odsyłacza — plan wdrożenia

> Wersja 2 (09.12.2026), po przeglądzie czterech niezależnych recenzentów
> (reguła i przeglądarki, prywatność, formularz i wdrożenie, panel i SQL).
> Każde zadanie idzie metodą TDD — najpierw czerwony test, potem kod.
> **Push na gałąź produkcyjną dopiero po słowie właściciela „wypychaj"**;
> praca leży na gałęzi roboczej `claude/strona-wejscia-1b`.

**Cel:** przy każdym wniosku (i kliknięciu `/kup-online`) wiadomo, na którą
podstronę klient wszedł i z jakiej domeny przyszedł — żeby właściciel widział,
które podstrony polecają asystenci AI.

**Architektura:** dwa nowe parametry w adresie, `odsylacz` i `wejscie`, jadą
między podstronami tą samą drogą co `utm_*` (doklejane w chwili kliknięcia przez
`public/zrodlo.js`, bez zapisu w magazynach przeglądarki). Kreator zapisuje je
w `form_data.zrodlo` jako `odsylacz` i `strona_wejscia`; `form-submit` się nie
zmienia. Jedna czysta funkcja w `@ud/wniosek` (`paryWizyty`) mówi, co jedzie —
skrypt strony jest jej kopią, kreator woła ją wprost. Rodzaj źródła
(„Asystent AI", „Wyszukiwarka") liczy nadal wyłącznie
`apps/panel/src/lib/zrodlo.js`.

**Specyfikacja:** prompt właściciela „Strona wejścia i źródło z odsyłacza".

---

## Ograniczenia globalne

- **Bez cookies, `localStorage`, `sessionStorage`, IndexedDB.** Dozwolone
  klucze po całym przejściu: `ud_zgody`, `ud:wniosek`. Czy sam odczyt
  `document.referrer` wymaga zgody (art. 399 PKE) — **pytanie do prawnika**,
  nie fakt; w dokumentacji i panelu piszemy „bez zapisu w urządzeniu", nie
  „nie wymaga zgody".
- **`public/zrodlo.js`: składnia ES5, nigdy nie rzuca**, `window.UDZrodlo.adres`
  istnieje zawsze.
- **Tylko host odsyłacza.** Pełny `document.referrer` istnieje wyłącznie jako
  argument funkcji wyciągającej host; nie trafia do adresu, ciała żądania,
  bazy ani logu.
- **`form-submit` i `wniosek-szkic` bez zmian.** Źródło nie idzie do szkicu
  i nigdy nie zatrzymuje wniosku (`try/catch` → `{}`; w `zrodlo` wyłącznie
  napisy i wartości logiczne).
- **Przekierowanie `/kup-online` bez zmian:** 302, `Location` równe `CEL`,
  `no-store`; zapis w tle; źródłem wyłącznie zapytanie, nigdy nagłówek
  `Referer`.
- **Wizyta bez parametrów źródła i bez zewnętrznego odsyłacza ma czyste
  adresy** (zero nasłuchów kliknięć).
- **Reguła rodzaju źródła w jednym miejscu:** `apps/panel/src/lib/zrodlo.js`.
  SQL oddaje surowe wartości.
- **Panel i SQL nie normalizują `odsylacz` ani `strona_wejscia`**: wartość
  jest napisem pasującym do wzorca co do znaku albo jej nie ma. Inaczej ten
  sam klient miałby inny rodzaj na liście i w Statystykach.
- **Widoczność bez zmian** (`ud_leady_widzi`, `klienciWidoczni`); zapytania
  z jawną listą kolumn.
- **Ścisłych porównań w testach nie luzujemy** — zmienia się oczekiwana
  wartość, nie rodzaj asercji.
- **W `Wniosek.svelte` i `packages/wniosek/src/**` nie pada ciąg
  `kup-online` / `kupOnline` / `KUP_ONLINE`.**
- **Treści polityki prywatności i klauzuli nie zmieniamy** — powstaje
  propozycja i lista pytań dla prawnika.
- Na końcu `cd apps/portal && node test/obciazenie-formularza.mjs` — zielono
  łącznie z częścią D.

## Kontrakt — nazwy i wartości

| Rzecz | Nazwa | Reguła wartości |
|---|---|---|
| parametr adresu | `odsylacz` | `trim` → małe litery → `^[a-z0-9.-]{1,100}$` |
| parametr adresu | `wejscie` | `trim` → małe litery → `^/[a-z0-9/_-]{0,150}$` **i bez `//`** |
| pole wniosku | `zrodlo.odsylacz`, `zrodlo.strona_wejscia` | te same wzorce |
| kolumny `ud_klikniecia` | `odsylacz`, `wejscie`, `utm_source` | CHECK jak wyżej; `utm_source` jak `utm_campaign` |

Kolejność par niesionych w adresie: dziesięć parametrów kampanii (bez zmian),
potem `odsylacz`, potem `wejscie`.

### Dwa stany odsyłacza (sedno reguły)

| Stan | Kiedy | `odsylacz` | `wejscie` |
|---|---|---|---|
| **własny** | odsyłacz http(s) z naszego hosta (bez wiodącego `www.` po obu stronach) — środek wizyty | z adresu albo brak | z adresu albo brak |
| **nowe wejście** | każdy inny: obcy, pusty, nie-adres | host obcego odsyłacza, jeśli da się go nazwać; inaczej brak. Wartość z adresu **pomijana** | bieżąca ścieżka. Wartość z adresu **pomijana** |

„Da się nazwać": schemat `http:`, `https:` albo `android-app:` (wtedy „host" to
nazwa pakietu aplikacji), host ma kropkę i literę (nie IP, nie nazwa sieci
wewnętrznej) i pasuje do wzorca. Porównanie z naszym hostem idzie **pierwsze**
(serwer testów stoi na `127.0.0.1`).

Na końcu: jeśli nie ma ani jednego poprawnego parametru kampanii **i** nie ma
`odsylacz` → nic nie jedzie (samo `wejscie` nie jest źródłem). Bieżąca ścieżka
spoza wzorca albo zaczynająca się (po zamianie na małe litery) od prefiksu
z listy `bezWejscia` → `wejscie` nie powstaje. Wartość niepoprawna w adresie =
parametru nie ma. Bez hosta strony w kontekście niczego nie liczymy na miejscu
(tylko wartości z adresu) — tak działa wywołanie dwuargumentowe.

### Odstępstwa od specyfikacji — każde do weta właściciela

1. **Wartościom `odsylacz` i `wejscie` z adresu ufamy tylko w środku wizyty
   (odsyłacz własny); każde inne wejście liczy je od nowa.** Specyfikacja:
   „tylko gdy bieżący adres nie ma jeszcze `wejscie`". Powód: adres skopiowany
   z paska, zapisany w zakładce albo zacytowany przez asystenta niesie cudzą
   stronę wejścia i cudzy odsyłacz — przy wniosku z nazwiskiem stałyby
   nieprawdziwe dane, a ranking „Strony wejścia" liczyłby nie te strony.
2. **Przy odsyłaczu własnym brakujące `wejscie` nie jest dopisywane** (kreator
   wtedy nie zapisuje `strona_wejscia`). Powód: `/zrodlo.js` ma `max-age=14400`,
   więc przez 4 h po wdrożeniu stary skrypt nie niesie `wejscie`, a nowy
   kreator wpisałby każdemu `/wniosek/`. Wejście prosto na `/wniosek/` daje
   `'/wniosek/'`, jak w specyfikacji.
3. **`odsylacz` powstaje także wtedy, gdy adres ma `utm_source`**
   (specyfikacja: tylko bez `utm_source`), a reguła panelu traktuje
   `utm_source` asystenta z odsyłaczem spoza asystentów jako wejście z tego
   odsyłacza. Powód: ChatGPT nie podaje odsyłacza (`rel="noreferrer"`), więc
   `utm_source=chatgpt.com` z odsyłaczem Messengera albo Google to link podany
   dalej albo zaindeksowany, nie polecenie asystenta. Inaczej jeden taki
   wniosek zmienia ranking stron poleconych przez AI.
4. **Skrypt strony nie wytwarza `wejscie` na ścieżkach bez Pixela**
   (`/wniosek/`, `/podziekowanie/`, `/wycofaj-zgode/`). Powód: inaczej
   `/kalkulator/?wejscie=%2Fwniosek%2F` poszłoby do Pixela. Kreator liczy
   `strona_wejscia` sam. Koszt: kliknięcie „Kup online" po wejściu prosto na
   wniosek nie ma strony wejścia, a wniosek po wyjściu z `/wniosek/` i powrocie
   — też nie.
5. **Zakaz `//` w `wejscie`** — `//host` jako adres względny wskazuje obcy
   serwer, a panel robi z tej wartości odnośnik.
6. **`odsylacz` też małymi literami** — jedna kolejność normalizacji w portalu.
7. **Odsyłacze http/https i `android-app:`; bez adresów IP i hostów bez
   kropki.** Aplikacja Google na Androidzie podaje
   `android-app://com.google.android.googlequicksearchbox/` — bez tego
   wyszukiwarka na telefonach byłaby zaniżona.
8. **Trzecia kolumna `utm_source` w `ud_klikniecia`** — bez niej kliknięć
   klientów z ChatGPT nie da się nazwać „Asystent AI".

## Na co patrzeć przy przeglądzie

1. **Wizyta bez odsyłacza i bez parametrów przestaje mieć czyste adresy.**
2. **Pełny odsyłacz wycieka** — test z odsyłaczem
   `https://www.perplexity.ai/search/x?q=tajne`; warunek wstępny:
   `document.referrer` **zawiera** „tajne" (inaczej asercja „nie ma »tajne«"
   jest pusta).
3. **Podrobione `strona_wejscia` staje się żywym odnośnikiem w panelu**
   (`//evil`, `javascript:`, `/kup-online`).
4. **`gemini.google.com` policzone jako wyszukiwarka, `evil-chatgpt.com` jako
   asystent, `mail.yahoo.com` jako wyszukiwarka.**
5. **Ten sam klient ma inny rodzaj na liście i w Statystykach** (normalizacja
   po jednej stronie; baza bez migracji).
6. **Po zgodzie na cookies GA4, Ads i Pixel widzą `odsylacz` i `wejscie`
   w adresach kolejnych stron** — także artykuł o chorobie jako strona wejścia.
   To skutek uboczny do decyzji właściciela i pytanie do prawnika, nie błąd
   do naprawienia w tym etapie.

---

## Zadanie 1 — Migracje i testy SQL

**Pliki:** `supabase/migrations/20261209100000_klikniecia_wejscie_odsylacz.sql`,
`supabase/migrations/20261209110000_statystyki_zrodla_strony.sql` (nazwy
tymczasowe — po zastosowaniu przez MCP plik dostaje wersję z bazy, dlatego
loader i testy szukają pliku **po końcówce nazwy**),
`apps/panel/scripts/lib/pg-tymczasowy.mjs`,
`apps/panel/scripts/test-klikniecia-sql.mjs`,
`supabase/tests/statystyki-zrodla.sql`.

- `ud_klikniecia`: kolumny `wejscie`, `odsylacz`, `utm_source` z nazwanymi
  CHECK-ami (`wejscie ~ '^/[a-z0-9/_-]{0,150}$'` i `position('//' in wejscie) = 0`;
  `odsylacz ~ '^[a-z0-9.-]{1,100}$'`; `utm_source` w kształcie CHECK-a
  `utm_campaign`). Bez DROP; `set local lock_timeout = '5s'`.
- `public.ud_klikniecia_wejscia(p_od date, p_ile int default 20) returns table
  (wejscie text, odsylacz text, utm_source text, platne boolean, klikniec int,
  grup_wszystkich int)`: okno i filtr jak `ud_klikniecia_tabela`; grupy po
  czterech kluczach (`utm_source` małymi literami, `platne is true`); wiersz
  `'__brak'` = trzy pola NULL i `platne is not true`; najwyżej
  `least(greatest(coalesce(p_ile, 20), 1), 100)` grup w rankingu (kliknięcia
  malejąco, remis po kluczach `collate "C"`), reszta w wierszu `'__pozostale'`;
  wiersze specjalne poza limitem i poza `grup_wszystkich`. `security invoker`,
  `search_path = ''`, tylko `service_role`.
- `ud_leady_statystyki_zrodla` — ta sama sygnatura i `returns jsonb`
  (`create or replace`): w `grupy` nowy klucz `odsylacz`; nowa tablica `strony`
  (zawsze tablica) z kluczem `platne, utm_source, utm_medium, link_agenta,
  ma_zrodlo, odsylacz, strona_wejscia` — **bez kampanii**, wiersze bez strony
  zostają — te same sześć miar, limit 500, `stron_wszystkich`. `odsylacz`
  i `strona_wejscia`: napis pasujący do wzorca co do znaku, inaczej NULL.
  Nowe klucze w `ORDER BY`.

- [ ] `test-klikniecia-sql.mjs`: przed migracją 1b `alter default privileges …
  grant execute on functions to anon, authenticated, service_role` (inaczej
  brak `revoke` przechodzi na zielono); migracja zastosowana dwa razy →
  dokładnie trzy nowe ograniczenia; CHECK-i przyjmują `'/'`, `'/blog/x/'`,
  151 znaków, `'www.perplexity.ai'` i odrzucają `'/A/'`, `'//x/'`, `'/a.b'`,
  152 znaki, `'a/b'`, `'WWW.x.pl'`, 101 znaków; Σ `ud_klikniecia_wejscia` =
  Σ `klikniec` z `ud_klikniecia_tabela` dla tego samego `p_od` (kliknięcia na
  granicy tygodnia w czasie polskim); zwijanie ponad limit; `anon`
  i `authenticated` bez EXECUTE; `ud_klikniecia_tabela` bez zmian liczb.
- [ ] `statystyki-zrodla.sql`: `pg_temp.g` z opcjonalnym `odsylacz`; nowe dane
  w osobnym bloku na końcu; wartości trudne (wielkie litery, spacje, tabulator,
  101 znaków, liczba, tablica) → NULL; Σ po `strony` = Σ po `grupy` =
  `ud_leady_statystyki`; `strony` jest tablicą także dla pustego okresu;
  limit i `stron_wszystkich`; brak `gclid`.
- [ ] Po zadaniu zielone: `pnpm test:klikniecia`, `test:leady-sql`,
  `test:leady-api` i Playwright panelu (loader podaje nową funkcję wszystkim).

## Zadanie 2 — Pakiet `@ud/wniosek`: jedna reguła wizyty

**Pliki:** `packages/wniosek/src/zrodlo.js`, `src/index.js`, `src/index.d.ts`,
`test/zrodlo.test.js`, `test/przypadki-wizyty.js` (wspólna tabela przypadków —
bierze ją też test zgodności w portalu).

```js
export const PARAMETRY_WIZYTY = Object.freeze(['odsylacz', 'wejscie']);
export function wartoscWizyty(klucz, surowa)        // wartość po normalizacji albo null
export function hostOdsylacza(odsylacz, hostStrony) // nazwany host obcego odsyłacza albo null; nie rzuca
export function odsylaczWlasny(odsylacz, hostStrony)// true tylko dla http(s) z naszego hosta; nie rzuca
export function paryWizyty(search, wizyta)          // pary [klucz, wartość] w kolejności kontraktu albo []
// wizyta = { sciezka?, odsylacz?, host?, bezWejscia?: string[] } — brak, null albo śmieć = nic nie liczymy na miejscu
export function zrodloZAdresu(search, zgodaMarketing, wizyta)   // trzeci argument opcjonalny
```

`PARAMETRY_ZRODLA`, `parametryZrodla`, `wartoscZrodlaPoprawna` bez zmian.
`zrodloZAdresu`: `odsylacz` → `zrodlo.odsylacz`, `wejscie` →
`zrodlo.strona_wejscia`; `platne` i identyfikatory jak dotąd; brak par → `{}`.

- [ ] Tabela przypadków jako iloczyn: zapytania × odsyłacze × ścieżki × hosty ×
  `bezWejscia`, z wynikiem policzonym na papierze dla wierszy wzorcowych
  (host `utratadochodu.pl`, ścieżka `/blog/x/`):

| adres | odsyłacz | wynik |
|---|---|---|
| `''` | `''`, własny, `www.` własnego | `[]` |
| `''` | `https://www.perplexity.ai/search?q=tajne` | `odsylacz=www.perplexity.ai`, `wejscie=/blog/x/` |
| `?utm_source=chatgpt.com` | `''` | `utm_source`, `wejscie=/blog/x/` |
| `?utm_source=chatgpt.com` | `https://l.messenger.com/` | `utm_source`, `odsylacz=l.messenger.com`, `wejscie=/blog/x/` |
| `?utm_source=chatgpt.com` | własny | samo `utm_source` |
| `?odsylacz=www.google.com&wejscie=%2Fa%2F` | własny | oba z adresu |
| `?odsylacz=www.google.com&wejscie=%2Fa%2F` | `''`, `http://192.168.0.5/`, `http://intranet/`, `nie-adres` | `[]` |
| `?odsylacz=www.google.com&wejscie=%2Fa%2F` | `https://www.bing.com/` | `odsylacz=www.bing.com`, `wejscie=/blog/x/` |
| `?utm_source=x&wejscie=%2Fa%2F` | `''` | `utm_source=x`, `wejscie=/blog/x/` |
| `?wejscie=%2Fa%2F` | własny | `[]` |
| `?gclid=abc` | `https://www.google.com/` | `gclid`, `odsylacz=www.google.com`, `wejscie=/blog/x/` |
| `''` | `android-app://com.google.android.googlequicksearchbox/https/www.google.com` | `odsylacz=com.google.android.googlequicksearchbox`, `wejscie=/blog/x/` |
| `''` | `https://utratadochodu.pl.evil.com/` | `odsylacz=utratadochodu.pl.evil.com`, `wejscie=/blog/x/` |
| `?utm_source=x` (host `127.0.0.1`) | `http://127.0.0.1:4321/a/` | samo `utm_source` |
| `''` | `https://WWW.Perplexity.AI:8443/s` | `odsylacz=www.perplexity.ai`, `wejscie=/blog/x/` |

  Ścieżki: `/Blog/X/` → `/blog/x/`; `/llms.txt`, `//x/`, 152 znaki → bez
  `wejscie`; `bezWejscia: ['/wniosek/']` × `/wniosek/`, `/wniosek/x/`,
  `/Wniosek/` → bez `wejscie`, `/uk/wniosek/` → z `wejscie`; stan „nowe
  wejście" przy ścieżce spoza wzorca → `wejscie` z adresu też odpada.
- [ ] Własność: dla każdego przypadku i każdego kontekstu-śmiecia wynik
  `zrodloZAdresu` to `{}` albo `{ zrodlo }` z samymi napisami i wartościami
  logicznymi, `JSON.stringify` nie rzuca, nigdzie nie ma „search" ani „tajne".
- [ ] 38 dotychczasowych testów bez zmian oczekiwań.

## Zadanie 3 — Skrypt strony `public/zrodlo.js`

**Pliki:** `apps/portal/public/zrodlo.js`, `apps/portal/test/zrodlo.spec.js`.

Kopia reguły z Zadania 2 w ES5. Kontekst: `location.pathname`,
`document.referrer`, `location.hostname`, `bezWejscia` z
`window.UD_TAGI.bezPixela` (gdy nie jest tablicą — wbudowana kopia). Wszystko
liczone raz, przy starcie; każdy odczyt w osobnym `try` (rzucający
`document.referrer` nie wyłącza niesienia `utm_*`). `udekorowany()` bez zmian.

- [ ] Zgodność kopii: na **całej** tabeli z Zadania 2 i na `TRUDNE` to, co
  skrypt dokleja, równa się `paryWizyty(...)`. Kryterium: test czerwony na
  mutacjach — `utm_source` sprawdzane po obecności zamiast poprawności, `host`
  zamiast `hostname`, `bezWejscia` dokładnie zamiast prefiksem, `wejscie`
  policzone przed warunkiem pustych par, wartości z adresu przyjęte przy
  nowym wejściu.
- [ ] Decyzja w vm, wrogie środowisko, wbudowana lista = `TAGI.bezPixela`.
- [ ] Przeglądarka: `page.goto(adres, { referer: 'https://www.perplexity.ai/search/x?q=tajne' })`
  (sprawdzone: `document.referrer` dostaje pełny adres); istniejące `toEqual`
  dostają `wejscie: '/'`; czysty DOM po wczytaniu; magazyny; wejście z obcym
  odsyłaczem na `/wniosek/` → klik do `/kalkulator/` → jest `odsylacz`, nie ma
  `wejscie`; `/wniosek/?utm_source=chatgpt.com` → dwa kliknięcia dalej →
  nigdzie nie ma `wejscie`.

## Zadanie 4 — Kreator i brama

**Pliki:** `apps/portal/src/components/Wniosek.svelte` (tylko `zrodloWizyty()`),
`apps/portal/test/zrodlo.spec.js`, `apps/portal/test/wniosek-granice.spec.js`,
`apps/portal/test/obciazenie-formularza.mjs` (nowy scenariusz C4).

- [ ] Testy ze specyfikacji (pkt 6): wpis bloga z `utm_source=chatgpt.com` →
  kalkulator → wniosek (`strona_wejscia`, rodzaj `ai`); odsyłacz Perplexity
  bez parametrów (`odsylacz === 'www.perplexity.ai'`); odsyłacz z naszego hosta
  (adresy czyste, brak `zrodlo`); prosto `/wniosek/?utm_source=chatgpt.com`
  (`'/wniosek/'`); wartości spoza wzorców; magazyny.
- [ ] Prosto `/wniosek/` z odsyłaczem Perplexity: `toEqual` na całym `zrodlo` =
  `{ odsylacz: 'www.perplexity.ai', strona_wejscia: '/wniosek/', platne: false,
  zgoda_marketing: false }`; JSON wniosku i żądań szkicu bez „tajne".
- [ ] Adres z cudzymi `odsylacz` i `wejscie` otwarty bez odsyłacza → wniosek
  ich nie niesie.
- [ ] `wniosek-granice.spec.js`: prawdziwe `form-submit` przenosi `zrodlo`
  z nowymi polami do `form_data.zrodlo`.
- [ ] Brama, scenariusz **C4**: wejście z parametrami źródła i odsyłaczem →
  jedno żądanie `form-submit`, `/podziekowanie/` bez zapytania, znacznik
  `ud:wniosek`, zero `pageerror` (17 wyników zamiast 16).

## Zadanie 5 — `/kup-online`

Nowa `wizyta(parametry)` → `{ wejscie?, odsylacz?, utm_source? }` obok
niezmienionej `reklama()`. Zapis stopniowany: pełny wiersz → (tylko gdy niesie
nowe klucze, po każdym 400) wiersz bez nich → (tylko po `PGRST204`)
`{ cel, zrodlo }`. Gdy pierwsza odmowa nie była `PGRST204`, udany drugi zapis
zostawia wpis w `ud_errors` — kliknięcie policzone, rozjazd reguł widoczny.

- [ ] Testy: `DOZWOLONE_KOLUMNY`; poprawne i złe wartości; `Location` = `CEL`;
  nagłówek `Referer` nie tworzy `odsylacz`; baza zna wszystko / nie zna kolumn
  1b / nie zna niczego / odrzuca CHECK-iem; wiersz bez nowych parametrów ma
  dzisiejsze klucze. Asercja „w wierszu nie ma `ads`" zmienia się świadomie:
  `utm_source` jest teraz zapisywane.
- [ ] `zrodlo.spec.js`: CHECK-i nowej migracji i wzorce z migracji statystyk
  oraz z panelu porównane w obie strony z `wartoscWizyty`.

## Zadanie 7 — Panel: reguła rodzaju

```js
KLUCZE_ZRODLA = ['ads', 'agent', 'ai', 'wyszukiwarka', 'inne', 'brak']
ETYKIETY_ZRODLA = { …, ai: 'Asystent AI', wyszukiwarka: 'Wyszukiwarka' }
KLASY_ZRODLA    = { ads: 'badge-chosen', agent: 'badge-sent', ai: 'badge-ai',
                    wyszukiwarka: 'badge-szukaj', inne: 'badge-viewed', brak: 'badge-draft' }
OPIS_BRAKU      // jedno zdanie „Brak danych" dla karty i Statystyk
rodzajZrodla(klient)  → { klucz, etykieta }
opisZrodla(klient)    → { klucz, etykieta, kampania, slowo, wejscie, odsylacz }
adresWejscia(wejscie) → 'https://utratadochodu.pl' + wejscie | null
```

Kolejność reguły: (a) Google Ads; (b) link agenta; (c) `utm_source` asystenta
— chyba że jest poprawny `odsylacz` spoza asystentów (wtedy dalej, do e);
(d) inny `utm_source` → „Inne: <utm_source>"; (e) poprawny `odsylacz`:
asystent → `ai`, wyszukiwarka → `wyszukiwarka`, reszta → „Inne: <host bez
www., do 40 znaków>"; (f) obiekt `zrodlo` bez obu → „Inne"; (g) „Brak danych".
Dopasowanie domeny: `host === d || host.endsWith('.' + d)`, po zdjęciu kropki
końcowej. `adresWejscia` → null dla `/kup-online`, `/pobierz/`, `/owu/`,
`/media/`.

**Asystenci** (etykieta = domena kanoniczna):

| Etykieta | Domeny odsyłacza | `utm_source` (dokładnie) |
|---|---|---|
| `chatgpt.com` | `chatgpt.com`, `chat.openai.com`, pakiet `com.openai.chatgpt` | `chatgpt.com`, `openai` |
| `perplexity.ai` | `perplexity.ai` | `perplexity`, `perplexity.ai` |
| `gemini.google.com` | `gemini.google.com`, `bard.google.com` | `gemini`, `geminiforbusiness` |
| `copilot.microsoft.com` | `copilot.microsoft.com`, `copilot.com`, `copilot.cloud.microsoft`, `m365.cloud.microsoft` | zaczyna się od `copilot.com` |
| `claude.ai` | `claude.ai` | — |
| `grok.com`, `chat.deepseek.com`, `meta.ai`, `chat.mistral.ai`, `duck.ai`, `you.com` | te same | — |

`utm_source` w postaci hosta pasującego do którejś domeny też daje asystenta.

**Wyszukiwarki** (etykieta = nazwa): Google — tylko `google.<tld>`
i `www.google.<tld>` oraz pakiet `com.google.android.googlequicksearchbox`
(„Google (aplikacja)"); Bing `bing.com`; DuckDuckGo `duckduckgo.com`; Yahoo
`search.yahoo.com`; Ecosia `ecosia.org`; Startpage `startpage.com`; Qwant
`qwant.com`; Brave `search.brave.com`; Yandex `yandex.<tld>`, `ya.ru`; Seznam
`search.seznam.cz`; Kagi `kagi.com`. Tylko hosty wyszukiwania, nigdy domena
portalu (`yahoo.com`, `wp.pl`).

- [ ] Test na każdą gałąź i każdy wiersz obu tabel; pułapki:
  `evil-chatgpt.com`, `chatgpt.com.evil.example`, `notgoogle.com`,
  `notbing.com`, `mail.google.com`, `mail.yahoo.com`, `poczta.wp.pl`,
  `outlook.live.com` → `inne`; `utm_source=chatgpt.com` + odsyłacz
  `l.messenger.com` → „Inne: l.messenger.com"; + odsyłacz `www.google.com` →
  „Wyszukiwarka: Google"; + odsyłacz `chatgpt.com` → `ai`; `utm_source=newsletter`
  + odsyłacz ChatGPT → „Inne: newsletter"; `app.utratadochodu.pl`,
  `utratadochodu.leadenhall.com` → „Inne: <host>"; wartości trudne (wielkie
  litery, spacje, 101 znaków, liczba, tablica) → jak bez odsyłacza;
  `opisZrodla.wejscie` dla `//evil`, `javascript:alert(1)`, `/a?b=1`, `/A/`,
  152 znaków → null.
- [ ] Poprawić testy z wyliczonymi rodzajami (`const [ads, , inne]` →
  wyszukanie po kluczu; `test-leady-api.mjs:557`; `test-leady-model.mjs`).

## Zadanie 8 — Panel: lista i karta klienta

`src/routes/panel/klienci/+page.svelte`, `[id]/+page.svelte`, `app.css`
(`.badge-ai` `#ede9fe`/`#5b21b6`, `.badge-szukaj` `#ccfbf1`/`#115e59`),
`src/lib/server/klienci.js` (kopia `form_data.zrodlo` dla przeglądarki niesie
tylko zwalidowane `odsylacz`/`strona_wejscia`), `test/leady/klienci.spec.js`.

Lista: nowe plakietki i liczniki z `KLUCZE_ZRODLA`; **bez** strony wejścia
w podpowiedzi i w wyszukiwaniu (specyfikacja wymaga jej tylko na karcie).
Karta: wiersze „Strona wejścia" (odnośnik `adresWejscia()`, `target="_blank"`,
`rel="noopener noreferrer"`) i „Odsyłacz" (tekst, nigdy odnośnik), wartości
wyłącznie z `data.zrodlo`; akapit „Brak danych" z `OPIS_BRAKU`.

- [ ] SSR: liczniki i filtr `?zrodlo=ai`, `?zrodlo=wyszukiwarka`; odnośnik
  i `rel`; podrobione wartości nie dają wiersza ani `href` i nie jadą
  w danych strony; `klienci.spec.js:217` i `:238` — nowe wartości.
- [ ] Kontrast klas z `KLASY_ZRODLA` ≥ 4,5:1 policzony z `app.css`; 390 px.

## Zadanie 9 — Panel: Statystyki → „Strony wejścia"

`zrodlaWStatystykach(grupy, strony)`: rodzaj z `odsylacz` grupy; podwiersz
niesie typ (`kampania` | `utm_source` | `odsylacz`), klucz `typ:wartość`;
trzy zapisy jednego asystenta → jeden podwiersz. `strony`: liczone wyłącznie
z tablicy `strony` (bez odejmowania): do 10 ścieżek po (wnioski + sprzedaże),
potem „pozostałe strony", potem „bez strony wejścia". Brak tablicy `strony`
(stara baza) → `strony: null` i zdanie w sekcji **oraz** w przypisie głównej
tabeli („źródła z odsyłacza są liczone jako »Inne« do aktualizacji bazy").

Strona: osobna sekcja `data-strony-wejscia`, „Asystent AI" pierwszy; kolumny:
strona wejścia, wnioski, sprzedane polisy, prowizja. Przypis: „Asystent AI to
dolna granica: aplikacje bez odsyłacza są w »Brak danych«, odpowiedzi AI
w wynikach Google i Bing — w »Wyszukiwarka«".

- [ ] `test-zrodlo`, `test-leady-api` (tabela wartości trudnych: rodzaj
  z `opisZrodla` = wiersz `statystykiZrodel` dla każdej), SSR (blok stron,
  tryb starej bazy); `statystyki.spec.js:171`, `:189` — nowe wartości.

## Zadanie 10 — Panel: kliknięcia `/kup-online` i wersja

`src/lib/server/klikniecia.js` (zapytanie i zwijanie poza `+page.server.js`),
`src/lib/klikniecia.js`, strona Niedokończone, `version.js` → `v.0.81`.

- [ ] Czysta funkcja: pusto, same NULL-e, `'__pozostale'` i `'__brak'` poza
  rankingiem, `constructor` jako odsyłacz, wiersz ze źródłem bez strony
  („nieznana — np. wejście prosto na wniosek"), rodzaj z `rodzajZrodla` na
  `{ platne, utm_source, odsylacz }`, Σ drugiej tabeli = `wszystkie`
  z pierwszej.
- [ ] Na prawdziwym SQL przez atrapę RPC dopasowującą nazwy argumentów;
  brak funkcji (PGRST202) → zdanie w sekcji, pierwsza tabela i lista osób do
  kontaktu bez zmian.

## Zadanie 11 — Dokumentacja i materiał dla prawnika

- `CLAUDE.md`: podsekcja o `wejscie` i `odsylacz` (dlaczego tylko host,
  dlaczego tylko przy nowym wejściu, jak reguła traktuje asystentów,
  odstępstwa, ograniczenia) i poprawka zdań, które przestają być prawdą.
- Nagłówki czterech plików z regułą.
- **Propozycja tekstu** (w raporcie, nie na stronie) i **pytania do prawnika**:
  art. 399 PKE a odczyt odsyłacza i oznaczenia w adresie; czy „Odrzucam
  wszystkie" ma wyłączać własny pomiar źródła; cel i podstawa z art. 6 RODO
  i prawo sprzeciwu; strona wejścia będąca artykułem o chorobie przy wniosku
  z ankietą zdrowia i kto ją widzi (agent na karcie klienta); domena odsyłacza
  wskazująca pracodawcę; polityka i klauzula — obie; okres przechowywania
  `form_data.zrodlo` i wierszy `ud_klikniecia`; adres z parametrami u Google
  i Meta po zgodzie; czy zdanie klauzuli „Niczego nie zapisujemy na Twoim
  urządzeniu" zostaje prawdziwe.

## Kolejność commitów (gałąź robocza)

1. **migracja** — dwie migracje, testy SQL, loader;
2. **panel** — Zadania 7–10 (v.0.81);
3. **portal** — Zadania 2–5;
4. **dokumentacja**.

## Wdrożenie (po „wypychaj")

0. **Decyzja właściciela: przed akceptacją prawnika czy po.** Etap 1 działa
   bez zdania w polityce od 21.11.2026, ale 1b rozszerza zbieranie z części
   wnioskodawców (4 z 8 wniosków od 21.11) na prawie wszystkich. Commity
   „migracja" i „panel" można wdrożyć bez commitu „portal": reguła „Asystent
   AI" działa na danych już zebranych, a nowe zbieranie siedzi w portalu.
1. Migracje; zapytanie kontrolne (trzy kolumny, trzy CHECK-i przez
   `pg_get_constraintdef`, obie funkcje, uprawnienia, md5 treści); `git mv` na
   wersje z bazy i ponownie testy SQL. Bez wyniku nie ma pushu.
2. Push.
3. Na żywej stronie: `/zrodlo.js` zawiera `odsylacz`; jedno kliknięcie
   `/kup-online` z parametrami testowymi i `select` ostatniego wiersza (puste
   kolumny = PostgREST ich nie widzi); wejście z parametrem → kalkulator →
   wniosek do ostatniego kroku bez okienka awarii; pierwszy prawdziwy wniosek:
   `form_data->'zrodlo'`; po jednym wejściu z każdego asystenta i z aplikacji
   Google na Androidzie — zapisać, jaki host przychodzi; w Security → Events
   liczba wyzwań Cloudflare dla ludzi (po wyzwaniu odsyłacz jest nasz i źródło
   przepada).
4. **Cofnięcie portalu** (rollback wdrożenia w Pages albo `git revert`
   commitu „portal"; migracje zostają — są addytywne), gdy: okienko awarii
   albo błąd skryptu na dowolnej stronie, kreator nie dochodzi do wysyłki,
   nowy wpis `form-submit` w `ud_errors`, albo przez dzień roboczy przybywają
   szkice, a nie przybywa `ud_clients`.

Kod przed bazą: `/kup-online` zapisuje bez nowych kolumn (strona wejścia
i odsyłacz kliknięć giną bez śladu), a Statystyki liczą źródła z odsyłacza
jako „Inne", choć lista klientów nazywa je już „Asystent AI" — do czasu
migracji mówi to zdanie w sekcji.

## Czego ten etap nie robi

- Wejścia bez odsyłacza i bez oznaczenia (aplikacje Gemini i Claude, poczta,
  komunikatory) zostają „Brak danych"; odpowiedzi AI w wynikach Google i Bing
  są „Wyszukiwarką". „Asystent AI" to dolna granica.
- Adres z `utm_source` skopiowany i otwarty bez odsyłacza nadal liczy się
  na cudze `utm_source` (jak `gclid` od etapu 1).
- Prawy przycisk → „Otwórz w nowej karcie" i długie przytrzymanie nie wysyłają
  `click` — nowa karta ma czysty adres.
- Po wyzwaniu Cloudflare odsyłacz jest nasz — źródło takiej wizyty przepada.
- Odnośnik ze strony Leadenhall albo z `app.utratadochodu.pl` to nowe wejście
  („Inne: <host>").
- Nie czyta nagłówka `Referer` w `/kup-online`; nie poprawia `canonical`
  w nagłówku `Link` dla wynegocjowanego Markdownu; nie zmienia tego, co
  `zgody.js` podaje tagom Google i Meta; nie ustawia retencji `ud_klikniecia`.
