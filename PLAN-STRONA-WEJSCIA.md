# Źródło leada, etap 1b: strona wejścia i domena odsyłacza — plan wdrożenia

> **Dla wykonawców (agentów):** każde zadanie robisz metodą TDD — najpierw
> test, który jest czerwony, potem kod. Nie commitujesz i nie pushujesz:
> commity składa prowadzący na końcu, a push czeka na słowo właściciela
> „wypychaj". Obowiązuje `CLAUDE.md` w całości.

**Cel:** przy każdym wniosku (i kliknięciu `/kup-online`) wiadomo, na którą
podstronę klient wszedł i z jakiej domeny przyszedł — żeby właściciel widział,
które podstrony polecają asystenci AI.

**Architektura:** dwa nowe parametry w adresie, `odsylacz` i `wejscie`, jadą
między podstronami tą samą drogą co `utm_*` (doklejane w chwili kliknięcia przez
`public/zrodlo.js`, nic w urządzeniu). Kreator zapisuje je w
`form_data.zrodlo` jako `odsylacz` i `strona_wejscia`; `form-submit` się nie
zmienia. Jedna czysta funkcja w `@ud/wniosek` (`paryWizyty`) mówi, co jedzie —
skrypt strony jest jej kopią, kreator woła ją wprost. Rodzaj źródła
(„Asystent AI", „Wyszukiwarka") liczy nadal wyłącznie
`apps/panel/src/lib/zrodlo.js`.

**Stos:** Astro + Svelte (portal), SvelteKit (panel), funkcje Pages,
Postgres/Supabase (dwie migracje), Playwright, `node --test`.

**Specyfikacja:** prompt właściciela „Strona wejścia i źródło z odsyłacza"
(kopia: `/tmp/claude-0/s/407425286221/scratchpad/spec-strona-wejscia.md`).
Mapy kodu etapu 1, na których stoi ten plan:
`/tmp/claude-0/s/407425286221/scratchpad/mapy/*.md`.

---

## Ograniczenia globalne

- **Bez cookies, `localStorage`, `sessionStorage`, IndexedDB** (art. 399 PKE).
  Dozwolone klucze w przeglądarce po całym przejściu: `ud_zgody`, `ud:wniosek`.
- **`public/zrodlo.js`: składnia ES5, nigdy nie rzuca**, `window.UDZrodlo.adres`
  istnieje zawsze. Błąd z naszej domeny to okienko awarii na każdej stronie.
- **Tylko host odsyłacza.** Pełny `document.referrer` istnieje wyłącznie jako
  argument funkcji wyciągającej host; nie trafia do adresu, ciała żądania,
  bazy ani logu.
- **`form-submit` i `wniosek-szkic` bez zmian.** Źródło nie idzie do szkicu
  i nigdy nie zatrzymuje wniosku (`try/catch` → `{}`).
- **Przekierowanie `/kup-online` bez zmian:** 302, `Location` równe `CEL`,
  `no-store`; zapis w tle.
- **Wizyta bez parametrów źródła i bez zewnętrznego odsyłacza ma czyste
  adresy** (zero nasłuchów kliknięć).
- **Reguła rodzaju źródła w jednym miejscu:** `apps/panel/src/lib/zrodlo.js`.
  SQL oddaje surowe wartości.
- **Widoczność bez zmian** (`ud_leady_widzi`, `klienciWidoczni`); zapytania
  z jawną listą kolumn.
- **Ścisłych porównań w testach nie luzujemy.** Tam, gdzie etap 1b zmienia
  oczekiwaną wartość, zmienia się wartość, nie rodzaj asercji
  (`toEqual` zostaje `toEqual`).
- **W `Wniosek.svelte` i `packages/wniosek/src/**` nie pada ciąg
  `kup-online` / `kupOnline` / `KUP_ONLINE`** (także w komentarzach).
- **Treści polityki prywatności i klauzuli nie zmieniamy** — powstaje tylko
  propozycja dla prawnika.
- **Bez pusha.** Migracje na produkcję i push dopiero po „wypychaj";
  kolejność: baza, potem kod.
- Na końcu `cd apps/portal && node test/obciazenie-formularza.mjs` — zielono
  łącznie z częścią D.

## Kontrakt — nazwy i wartości (wspólne dla wszystkich zadań)

| Rzecz | Nazwa | Reguła wartości |
|---|---|---|
| parametr adresu | `odsylacz` | `trim` → małe litery → `^[a-z0-9.-]{1,100}$` |
| parametr adresu | `wejscie` | `trim` → małe litery → `^/[a-z0-9/_-]{0,150}$` **i bez `//`** |
| pole wniosku | `zrodlo.odsylacz`, `zrodlo.strona_wejscia` | jak wyżej |
| kolumny `ud_klikniecia` | `odsylacz`, `wejscie`, `utm_source` | CHECK jak wyżej; `utm_source` jak `utm_campaign` |

Kolejność par niesionych w adresie: dziesięć parametrów kampanii (bez zmian),
potem `odsylacz`, potem `wejscie`.

### Trzy stany odsyłacza (sedno reguły)

Z `document.referrer` i hosta strony wynika jeden z trzech stanów:

| Stan | Kiedy | `odsylacz` | `wejscie` |
|---|---|---|---|
| **obcy** | http(s), host inny niż nasz, z kropką i literą (nie IP, nie nazwa sieci wewnętrznej), pasuje do wzorca | host — chyba że adres ma poprawne `utm_source` (wtedy brak) | bieżąca ścieżka |
| **własny** | host równy naszemu (bez wiodącego `www.` po obu stronach) | z adresu albo brak | z adresu albo brak |
| **brak** | pusty, nie-adres, `android-app://`, IP, host bez kropki | z adresu albo brak | z adresu, a bez niego bieżąca ścieżka |

Na końcu: jeśli nie ma ani jednego poprawnego parametru kampanii **i** nie ma
`odsylacz` → nic nie jedzie (samo `wejscie` nie jest źródłem). Bieżąca ścieżka
spoza wzorca (`/llms.txt`, ponad 151 znaków, `//`) → `wejscie` nie powstaje.
Wartość niepoprawna w adresie = parametru nie ma (jak dotąd: pierwsze
wystąpienie, po normalizacji).

„Nasz host" to host strony podany z zewnątrz (`location.hostname`) — testy
jadą na `127.0.0.1`, produkcja na `utratadochodu.pl`. Bez hosta strony niczego
nie liczymy na miejscu (tylko wartości z adresu).

### Odstępstwa od specyfikacji — każde do weta właściciela

1. **Stan „obcy" liczy `odsylacz` i `wejscie` od nowa, także gdy adres już je
   ma.** Specyfikacja: „tylko gdy bieżący adres nie ma jeszcze `wejscie`".
   Powód: adres skopiowany z paska albo zacytowany przez asystenta niesie cudzą
   stronę wejścia; w środku wizyty odsyłacz jest zawsze nasz, więc zewnętrzny
   odsyłacz jednoznacznie znaczy nowe wejście. Bez tego psuje się dokładnie ta
   miara, o którą chodzi.
2. **Przy odsyłaczu własnym brakujące `wejscie` nie jest dopisywane** (także
   w kreatorze: wtedy bez `strona_wejscia`, zamiast `'/wniosek/'`). Powód:
   `/zrodlo.js` ma na produkcji `max-age=14400`, więc przez 4 h po wdrożeniu
   stary skrypt nie niesie `wejscie`, a nowy kreator wpisałby każdemu
   `/wniosek/`. Brak danych jest lepszy niż nieprawda. Wejście prosto na
   `/wniosek/` (odsyłacz obcy albo brak) daje `'/wniosek/'`, jak w specyfikacji.
3. **Skrypt strony nie wytwarza `wejscie` na ścieżkach bez Pixela**
   (`/wniosek/`, `/podziekowanie/`, `/wycofaj-zgode/` — `TAGI.bezPixela`).
   Powód: inaczej `/kalkulator/?wejscie=%2Fwniosek%2F` poszłoby do Pixela, a ta
   lista istnieje po to, żeby Meta nie widziała adresu strony z ankietą.
   Kreator liczy `strona_wejscia` sam, więc wejście prosto na wniosek nic nie
   traci.
4. **Zakaz `//` w `wejscie`** (ponad wzorzec ze specyfikacji) — `//host` użyte
   jako adres względny wskazuje obcy serwer, a panel robi z tej wartości
   odnośnik.
5. **`odsylacz` też małymi literami** (specyfikacja mówi o tym tylko przy
   `wejscie`) — jedna kolejność normalizacji we wszystkich kopiach.
6. **Tylko odsyłacze http/https; bez adresów IP i hostów bez kropki.**
   `android-app://com.google…` dałoby „domenę", która nią nie jest; IP i nazwa
   intranetu nic nie mówią o źródle, a mówią coś o osobie.
7. **Trzecia kolumna `utm_source` w `ud_klikniecia`.** Specyfikacja wymienia
   dwie. Powód: ChatGPT oznacza się przez `utm_source=chatgpt.com`, a wtedy
   `odsylacz` z definicji nie powstaje — bez `utm_source` kliknięcia klientów
   z ChatGPT nie dałoby się nazwać „Asystent AI".

## Na co patrzeć przy przeglądzie

Pięć rzeczy, których żaden test ze specyfikacji nie wymusza, a które
najpewniej ugryzą:

1. **Wizyta bez odsyłacza i bez parametrów przestaje mieć czyste adresy**
   (pusty odsyłacz potraktowany jak obcy; `wejscie` policzone przed warunkiem
   „nic do niesienia"). Test: Zadanie 3, krok 1 i cały dotychczasowy zestaw
   portalu ma zostać zielony bez zmian.
2. **Pełny odsyłacz wycieka** (ścieżka albo zapytanie z `document.referrer`
   w adresie, ciele wniosku, szkicu, wierszu kliknięcia). Test: Zadania 2–5,
   odsyłacz `https://www.perplexity.ai/search?q=tajne` i zakaz „search",
   „tajne" wszędzie.
3. **Podrobione `strona_wejscia` staje się żywym odnośnikiem w panelu**
   (`//evil`, `javascript:`). Test: Zadanie 7 i 8.
4. **`gemini.google.com` policzone jako wyszukiwarka, `evil-chatgpt.com` jako
   asystent.** Test: Zadanie 7.
5. **Panel albo portal wdrożony przed migracją gubi dane albo wywraca stronę.**
   Test: Zadanie 5 (trzy stopnie zapisu), Zadanie 9 i 10 (stary kształt
   odpowiedzi bazy).

---

## Zadanie 1 — Migracje i testy SQL

**Pliki:**
- Nowy: `supabase/migrations/20261209100000_klikniecia_wejscie_odsylacz.sql`
- Nowy: `supabase/migrations/20261209110000_statystyki_zrodla_strony.sql`
- Zmiana: `apps/panel/scripts/lib/pg-tymczasowy.mjs` (ładuje nową migrację
  statystyk po `20261120110000`; `ZRODLA_MIGRACJA` podmienia najnowszą)
- Zmiana: `apps/panel/scripts/test-klikniecia-sql.mjs`,
  `supabase/tests/statystyki-zrodla.sql`

**Daje innym zadaniom:**
- kolumny `ud_klikniecia.wejscie`, `.odsylacz`, `.utm_source` z nazwanymi
  CHECK-ami zapisanymi tak, żeby test portalu wyjął wzorzec z tekstu:
  `wejscie ~ '^/[a-z0-9/_-]{0,150}$'` (plus `position('//' in wejscie) = 0`),
  `odsylacz ~ '^[a-z0-9.-]{1,100}$'`; `utm_source` — ten sam kształt CHECK-a
  co `utm_campaign` w `20261120100000`;
- `public.ud_klikniecia_wejscia(p_od date, p_ile int default 20) returns table
  (wejscie text, odsylacz text, utm_source text, platne boolean, klikniec int,
  grup_wszystkich int)` — grupy po czterech kluczach (`utm_source` małymi
  literami, `platne` jako `platne is true`), najwyżej `p_ile` grup, reszta
  w jednym wierszu ze znacznikiem `'__pozostale'` w polu `wejscie`, wiersz
  „bez danych" (wszystkie trzy pola NULL) osobno; okno i strefa czasu jak
  `ud_klikniecia_tabela`. `security invoker`, `search_path = ''`, tylko
  `service_role`;
- `ud_leady_statystyki_zrodla` — **ta sama sygnatura i `returns jsonb`**
  (`create or replace`, bez DROP): w `grupy` nowy klucz `odsylacz`
  (`left(nullif(lower(btrim(…)), ''), 100)`, tylko napis), nowa tablica
  `strony` (klucze grupy + `odsylacz` + `strona_wejscia`, te same sześć miar,
  limit 500, kolejność jak `grupy`) i `stron_wszystkich`. `strona_wejscia`
  w SQL: `lower(btrim())`, wzorzec kontraktu i zakaz `//`, inaczej NULL.

Obie migracje **bez żadnego DROP** (CHECK-i jako ograniczenia kolumnowe
w `add column if not exists`), z nagłówkiem wzorem `20261120100000` (po co,
decyzje, kolejność wdrożenia, przykładowe zapytanie), `revoke`/`grant`,
`notify pgrst, 'reload schema'`. `ud_klikniecia_tabela` i widok zostają
nietknięte.

- [ ] Testy najpierw. `test-klikniecia-sql.mjs`: trzeci stan bazy (po migracji
  1b) — stare wiersze mają NULL-e; CHECK-i na prawdziwym Postgresie przyjmują
  `'/'`, `'/blog/x/'`, 151 znaków, `'www.perplexity.ai'` i odrzucają `'/A/'`,
  `'//x/'`, `'/a.b'`, 152 znaki, `'a/b'`, `'WWW.x.pl'`, 101 znaków;
  `ud_klikniecia_wejscia`: więcej grup niż limit → jeden wiersz
  `'__pozostale'`, Σ `klikniec` = `count(*)` z okna; `ud_klikniecia_tabela`
  daje te same liczby co przed migracją; `anon` bez EXECUTE.
- [ ] `statystyki-zrodla.sql`: pomocnik `pg_temp.g` dostaje opcjonalny
  `odsylacz` (`is not distinct from`); nowe dane w osobnym bloku na końcu
  (istniejące liczby 17/9/12… zostają); asercje: `odsylacz` małymi literami
  i przycięty, nie-napis → null; `strona_wejscia` spoza wzorca → null;
  Σ miar po `strony` = Σ po `grupy` = `ud_leady_statystyki`; limit
  i `stron_wszystkich` przy zalewie ścieżek; brak `gclid` w wyniku;
  klucz `strony` obecny (na starej funkcji czerwone).
- [ ] Uruchom: `cd apps/panel && pnpm test:klikniecia && pnpm test:leady-sql`
  — czerwone z właściwego powodu, potem migracje, potem zielone. Bez binariów
  Postgresa to błąd, nie zielony wynik.

## Zadanie 2 — Pakiet `@ud/wniosek`: jedna reguła wizyty

**Pliki:** `packages/wniosek/src/zrodlo.js`, `src/index.js`, `src/index.d.ts`,
`test/zrodlo.test.js`.

**Daje innym zadaniom** (nazwy wiążące):

```js
export const PARAMETRY_WIZYTY = Object.freeze(['odsylacz', 'wejscie']);
/** Wartość po normalizacji albo null. */
export function wartoscWizyty(klucz, surowa)            // 'odsylacz' | 'wejscie'
/** Host obcego odsyłacza albo null (własny, pusty, nie-http, IP, bez kropki). Nie rzuca. */
export function hostOdsylacza(odsylacz, hostStrony)
/** true tylko gdy odsyłacz jest adresem http(s) z naszego hosta. Nie rzuca. */
export function odsylaczWlasny(odsylacz, hostStrony)
/** Co jedzie w adresie: pary [klucz, wartość] w kolejności kontraktu albo []. Nie rzuca. */
export function paryWizyty(search, wizyta)
// wizyta = { sciezka?, odsylacz?, host?, bezWejscia?: string[] } — brak, null albo śmieć = nic nie liczymy na miejscu
export function zrodloZAdresu(search, zgodaMarketing, wizyta)   // trzeci argument opcjonalny
```

`PARAMETRY_ZRODLA`, `parametryZrodla` i `wartoscZrodlaPoprawna` zostają bez
zmian (dziesięć parametrów kampanii). `zrodloZAdresu` buduje obiekt z
`paryWizyty`: `odsylacz` → `zrodlo.odsylacz`, `wejscie` →
`zrodlo.strona_wejscia`; `platne` i identyfikatory jak dotąd; brak par → `{}`.
Wywołanie dwuargumentowe dla adresu bez nowych parametrów daje wynik
identyczny jak dziś.

- [ ] Test najpierw — tabela decyzji `paryWizyty` (host `utratadochodu.pl`,
  ścieżka `/blog/x/`):

| adres | odsyłacz | wynik |
|---|---|---|
| `''` | `''` | `[]` |
| `''` | `https://utratadochodu.pl/a/` | `[]` |
| `''` | `https://www.utratadochodu.pl/a/` | `[]` |
| `''` | `https://www.perplexity.ai/search?q=tajne` | `odsylacz=www.perplexity.ai`, `wejscie=/blog/x/` |
| `?utm_source=chatgpt.com` | `https://chatgpt.com/` albo `''` | `utm_source`, `wejscie=/blog/x/` |
| `?utm_source=chatgpt.com` | własny | samo `utm_source` |
| `?odsylacz=www.google.com&wejscie=%2Fa%2F` | własny albo `''` | oba z adresu |
| `?odsylacz=www.google.com&wejscie=%2Fa%2F` | `https://www.bing.com/` | `odsylacz=www.bing.com`, `wejscie=/blog/x/` |
| `?wejscie=%2Fa%2F` | własny albo `''` | `[]` |
| `?gclid=abc` | `https://www.google.com/` | `gclid`, `odsylacz=www.google.com`, `wejscie=/blog/x/` |
| `''` | `android-app://com.google.android.gm/`, `http://192.168.0.5/`, `http://intranet/`, `about:blank`, `nie-adres` | `[]` |
| `''` | `https://utratadochodu.pl.evil.com/` | `odsylacz=utratadochodu.pl.evil.com`, `wejscie=/blog/x/` |

  Do tego: ścieżka `/Blog/X/` → `/blog/x/`; `/llms.txt`, `//x/`, 152 znaki →
  bez `wejscie`; `bezWejscia: ['/wniosek/']` przy ścieżce `/wniosek/` → bez
  `wejscie`; granice wzorców (151/152 i 100/101 znaków, wielkie litery, port,
  `[::1]`, `_`); brak `host` w kontekście → tylko wartości z adresu; kontekst-
  śmieć (null, liczba, obiekt z getterem, który rzuca) nie rzuca; w żadnym
  wyniku nie ma „search" ani „tajne".
- [ ] Test `zrodloZAdresu`: wejście prosto na wniosek
  (`?utm_source=chatgpt.com`, ścieżka `/wniosek/`, odsyłacz pusty) →
  `strona_wejscia: '/wniosek/'`; odsyłacz obcy bez parametrów →
  `{ odsylacz: 'www.perplexity.ai', strona_wejscia: '/wniosek/', platne: false,
  zgoda_marketing }`; samo `?wejscie=` → `{}`; samo `?agent=` → `{}`;
  identyfikator kliknięcia dalej tylko przy zgodzie.
- [ ] `cd packages/wniosek && pnpm test` — czerwone, kod, zielone; 38
  dotychczasowych testów bez zmian oczekiwań.

## Zadanie 3 — Skrypt strony `public/zrodlo.js`

**Pliki:** `apps/portal/public/zrodlo.js`, `apps/portal/test/zrodlo.spec.js`.

**Bierze:** regułę z Zadania 2 — skrypt jest jej kopią w ES5. Kontekst:
`location.pathname`, `document.referrer`, `location.hostname`, a `bezWejscia`
z `window.UD_TAGI.bezPixela` (gdy nie jest tablicą — wbudowana kopia tej
listy). Wszystko liczone raz, przy starcie, każdy odczyt w osobnym `try`.
`udekorowany()` i wyjątki bez zmian.

- [ ] Test najpierw: atrapa `skrypt()` dostaje `pathname`, `hostname`,
  `referrer` (domyślnie `'/'`, host z `origin`, `''`).
  **Zgodność kopii:** dla każdego wiersza tabeli z Zadania 2 i dla całej
  tabeli `TRUDNE` (rozszerzonej o `wejscie`/`odsylacz`: wielkie litery,
  `%2F`, `//`, kropka, 151/152 znaki, port, duplikaty, puste) to, co skrypt
  dokleja, równa się `paryWizyty(search, { sciezka, odsylacz, host,
  bezWejscia })` — tablice par, z kolejnością.
- [ ] Testy decyzji w vm: bez parametrów i bez odsyłacza / z odsyłaczem
  własnym → zero nasłuchów; z obcym → nasłuchy i `odsylacz` + `wejscie`;
  wrogie środowisko dla nowych odczytów (`document.referrer` rzuca, nie-napis,
  brak `location.pathname`, brak `UD_TAGI`); wbudowana lista ścieżek bez
  Pixela równa `TAGI.bezPixela` z `src/lib/analityka.ts`.
- [ ] Strażniki bez zmian i zielone: ES5 przez acorn, brak słów magazynów,
  kod zaczyna się od `(function () {`.
- [ ] Przeglądarka: istniejące `toEqual` na parametrach adresu dostają
  `wejscie: '/'` (linie ok. 385–387 i 433); wzorzec „czysty DOM po wczytaniu"
  rozszerzony o `wejscie|odsylacz`; nowy przebieg magazynów dla wejścia
  z samym obcym odsyłaczem; wejście z obcym odsyłaczem na `/wniosek/`, klik do
  `/kalkulator/` → w adresie jest `odsylacz`, nie ma `wejscie`.
  Odsyłacz w przeglądarce — sprawdzone próbą 09.12.2026 na Chromium z obrazu:
  `page.goto(adres, { referer: 'https://www.perplexity.ai/search/x?q=tajne' })`
  daje w `document.referrer` **pełny adres ze ścieżką i zapytaniem** (ostrzej
  niż prawdziwa przeglądarka, która z innej domeny poda sam origin) — to jest
  podstawowy sposób: dowodzi, że ścieżka i zapytanie odpadają. Do tego jeden
  test z prawdziwą nawigacją: `page.route` na `http://www.perplexity.ai/**`
  (http — z https na `http://127.0.0.1` Chromium nie wysyła odsyłacza wcale)
  z odnośnikiem do serwera testów; odsyłacz to wtedy `http://www.perplexity.ai/`.
  Przed asercjami zawsze sprawdzenie, że `document.referrer` nie jest pusty.
  Wstecz na stronę wejścia i odświeżenie zachowują odsyłacz; nowa karta
  z `rel="noopener"` ma odsyłacz z naszego hosta.
- [ ] `cd apps/portal && pnpm build && NODE_NO_WARNINGS=1 npx playwright test
  test/zrodlo.spec.js --trace off`.

## Zadanie 4 — Kreator

**Pliki:** `apps/portal/src/components/Wniosek.svelte` (tylko
`zrodloWizyty()`), `apps/portal/test/zrodlo.spec.js` (blok „kreator wysyła
źródło"), `apps/portal/test/wniosek-granice.spec.js`.

`zrodloWizyty()` przekazuje `{ sciezka: window.location.pathname, odsylacz:
document.referrer, host: window.location.hostname }` — bez `bezWejscia`.
Jeden `try/catch` zostaje. Ciała szkicu, przekierowanie i reszta `wyslij()`
nietknięte.

- [ ] Testy ze specyfikacji (pkt 6), w przeglądarce:
  - `/blog/<wpis>/?utm_source=chatgpt.com` → kalkulator → wniosek: ciało ma
    `zrodlo.strona_wejscia === '/blog/<wpis>/'`, a `rodzajZrodla` z panelu daje
    klucz `ai` (ten krok wymaga Zadania 7);
  - wejście z odsyłaczem Perplexity bez parametrów → na wniosku
    `odsylacz === 'www.perplexity.ai'`; „search" i „tajne" nie występują
    w ciele wniosku, w żądaniach szkicu ani w adresach;
  - wejście bez parametrów z odsyłaczem z naszego hosta → adresy czyste, ciało
    bez `zrodlo`;
  - prosto `/wniosek/?utm_source=chatgpt.com` → `strona_wejscia === '/wniosek/'`;
  - wartości spoza wzorców odpadają; magazyny bez nowych kluczy;
  - `document.referrer` podmieniony getterem, który rzuca → wniosek idzie.
- [ ] Istniejące `toEqual` na `wniosek.zrodlo` dostają `strona_wejscia`
  (`'/'` w dwóch, `'/wniosek/'` w trzecim); wzorzec zakazany w szkicu
  rozszerzony o `wejscie|odsylacz|strona_wejscia|perplexity`.
- [ ] `wniosek-granice.spec.js`: prawdziwe źródło `form-submit` przenosi
  `zrodlo` z nowymi polami do `form_data.zrodlo` bez zmian (dziś nic tego nie
  sprawdza, a 1b na tym stoi).
- [ ] Cały zestaw portalu zielony: `npx playwright test --trace off`.

## Zadanie 5 — `/kup-online`

**Pliki:** `apps/portal/functions/kup-online/[[reszta]].js`,
`apps/portal/test/kup-online.spec.js`, `apps/portal/test/zrodlo.spec.js`
(zgodność z CHECK-ami nowej migracji).

Nowa eksportowana funkcja obok `reklama()` (ta zostaje bez zmian):
`wizyta(parametry)` → `{ wejscie?, odsylacz?, utm_source? }` — wyłącznie
z zapytania, klucz tylko przy poprawnej wartości, nie rzuca. Nagłówek
`Referer` nie jest źródłem. Zapis trójstopniowy: pełny wiersz → (tylko gdy
niesie nowe klucze) wiersz bez `wejscie`, `odsylacz`, `utm_source` →
`{ cel, zrodlo }`; następny stopień wyłącznie po 400 `PGRST204`.

- [ ] Testy najpierw: `DOZWOLONE_KOLUMNY` + trzy nowe; poprawne i złe
  wartości (wielkie litery, pełny adres w `odsylacz`, `//`, 151/152 znaki);
  `Location` nadal równe `CEL`; nagłówek `Referer` z obcej strony nie tworzy
  `odsylacz`; trzy scenariusze bazy (zna wszystko / nie zna kolumn 1b — drugi
  zapis zachowuje `platne` i kampanię / nie zna niczego — trzeci zapis),
  porażka ostatniego → `ud_errors`; wiersz bez nowych parametrów ma dokładnie
  dzisiejsze klucze.
- [ ] `zrodlo.spec.js`: predykaty `checkWejscie`, `checkOdsylacz` zbudowane
  z tekstu nowej migracji, porównane w obie strony z `wartoscWizyty` na
  listach wartości; `wizyta()` z funkcji = to, co pakiet uznaje za poprawne,
  na tabeli `TRUDNE`; w tabeli nie ma kolumn na pełny odsyłacz, IP,
  User-Agent, identyfikator kliknięcia.

## Zadanie 6 — (zarezerwowane: przegląd portalu po Zadaniach 2–5)

Niezależny przegląd całej zmiany portalu względem „Na co patrzeć" i ograniczeń
globalnych, zanim ruszy dokumentacja.

## Zadanie 7 — Panel: reguła rodzaju

**Pliki:** `apps/panel/src/lib/zrodlo.js`, `apps/panel/scripts/test-zrodlo.mjs`,
`apps/panel/scripts/test-leady-model.mjs`, `apps/panel/src/lib/klienci/lista.js`
(komentarze).

**Daje innym zadaniom:**

```js
KLUCZE_ZRODLA = ['ads', 'agent', 'ai', 'wyszukiwarka', 'inne', 'brak']
ETYKIETY_ZRODLA = { …, ai: 'Asystent AI', wyszukiwarka: 'Wyszukiwarka' }
KLASY_ZRODLA    = { ads: 'badge-chosen', agent: 'badge-sent', ai: 'badge-ai',
                    wyszukiwarka: 'badge-szukaj', inne: 'badge-viewed', brak: 'badge-draft' }
OPIS_BRAKU      // jedno zdanie „Brak danych" dla karty i Statystyk
rodzajZrodla(klient)  → { klucz, etykieta }                       // kształt bez zmian
opisZrodla(klient)    → { klucz, etykieta, kampania, slowo, wejscie, odsylacz }
adresWejscia(wejscie) → 'https://utratadochodu.pl' + wejscie | null   // sklejenie, nigdy new URL(wartość, baza)
```

Kolejność reguły: (a) Google Ads — bez zmian; (b) link agenta — bez zmian;
(c) `utm_source` rozpoznany jako asystent → `ai`, „Asystent AI: <domena
z listy>"; (d) inny `utm_source` → „Inne: <utm_source>" jak dziś;
(e) bez `utm_source`, z poprawnym `odsylacz`: asystent → `ai`; wyszukiwarka →
`wyszukiwarka`, „Wyszukiwarka: <host bez www.>"; reszta → `inne`, „Inne:
<host bez www.>"; (f) obiekt `zrodlo` bez obu → „Inne"; (g) brak → „Brak
danych". Dopasowanie domeny: `host === d || host.endsWith('.' + d)`, po
zdjęciu kropki końcowej. Asystenci przed wyszukiwarkami. Google jako
wyszukiwarka tylko `google.<tld>` i `www.google.<tld>` (pozostałe subdomeny
Google → „Inne"). Listy domen: sześć asystentów ze specyfikacji plus pozycje
potwierdzone źródłem (wynik agenta „fakty" — dopisać przed implementacją);
`utm_source` bez kropki (`chatgpt`, `perplexity`, …) tylko z tej samej
potwierdzonej listy. `wejscie` i `odsylacz` w `opisZrodla` walidowane
kontraktem (panel nie zamienia wielkości liter: wielka litera = wartość nie
od nas → null).

- [ ] Test na każdą gałąź: sześć hostów AI + `www.` + subdomena;
  `utm_source=chatgpt.com` / `ChatGPT.com`; `gemini.google.com` → `ai`,
  `www.google.pl`, `google.co.uk` → `wyszukiwarka`, `mail.google.com` →
  `inne`; pułapki `evil-chatgpt.com`, `chatgpt.com.evil.example`,
  `notgoogle.com`; pierwszeństwa (`platne` + odsyłacz Google → `ads`; kod
  agenta + odsyłacz ChatGPT → `agent`; `utm_source=newsletter` + odsyłacz
  ChatGPT → „Inne: newsletter"); odsyłacz niepoprawny (ścieżka, wielkie
  litery, liczba, tablica, 101 znaków) → jak bez odsyłacza; `opisZrodla.wejscie`
  dla `//evil`, `//evil.example`, `javascript:alert(1)`, `/a?b=1`, `/A/`,
  152 znaków, nie-napisu → null.
- [ ] Poprawić testy z wyliczonymi rodzajami: `const [ads, , inne]` na
  wyszukanie po kluczu (inaczej po cichu sprawdza zły wiersz), oczekiwane
  obiekty z nowymi kluczami, kształt `opisZrodla`.
- [ ] `pnpm test:zrodlo && pnpm test:leady-model`.

## Zadanie 8 — Panel: lista i karta klienta

**Pliki:** `src/routes/panel/klienci/+page.svelte`,
`src/routes/panel/klienci/[id]/+page.svelte`, `src/routes/app.css`
(`.badge-ai`, `.badge-szukaj` — kontrast tekst/tło ≥ 4,5:1),
`test/leady/klienci.spec.js`.

Obie strony biorą klasy z `KLASY_ZRODLA` (koniec dwóch kopii mapy). Lista:
plakietki filtra i liczniki powstają z `KLUCZE_ZRODLA` same; strona wejścia
i odsyłacz w podpowiedzi odznaki i w polach przeszukiwanych, bez nowej
kolumny. Karta, sekcja „Źródło": warunkowe wiersze „Strona wejścia" (odnośnik
`adresWejscia()`, `target="_blank"`, `rel="noopener noreferrer"` — bez
odsyłacza, żeby otwarcie strony z panelu nie udawało wejścia z zewnątrz)
i „Odsyłacz" (tekst, nigdy odnośnik). Wartości wyłącznie z `data.zrodlo`,
nigdy z `data.client.form_data`. Akapit „Brak danych" z `OPIS_BRAKU`.

- [ ] Testy SSR: liczniki i filtr `?zrodlo=ai`, `?zrodlo=wyszukiwarka`; karta:
  href `https://utratadochodu.pl/blog/<wpis>/`, `rel`, odsyłacz bez `<a>`;
  podrobione wartości (`//evil.example`, `javascript:…`, ścieżka z `?`, host
  z `/`) nie dają wiersza i nie występują w żadnym `href` w HTML-u strony;
  dotychczasowe liczniki `inne`/`brak` policzone od nowa z danych testowych.
- [ ] `klienci-menu.spec.js` zielony przy 390 px (sześć plakietek filtra).

## Zadanie 9 — Panel: Statystyki → „Strony wejścia"

**Pliki:** `src/lib/zrodlo.js` (`zrodlaWStatystykach`), `src/lib/server/leady.js`
(`statystykiZrodel`), `src/routes/panel/statystyki/+page.svelte`,
`scripts/test-zrodlo.mjs`, `scripts/test-leady-api.mjs`,
`test/leady/statystyki.spec.js`, `test/leady/serwer.mjs` (tryb „stara baza").

`zrodlaWStatystykach(grupy, strony)` przekazuje regule `odsylacz` grupy;
podwiersze: `ai` i `wyszukiwarka` po domenie z etykiety, `inne` po
`utm_source`, a bez niego po hoście. Nowa część wyniku `strony`: dla każdego
rodzaju do 10 ścieżek po (wnioski + sprzedaże) malejąco, potem ścieżka; wiersz
„pozostałe strony" i „bez strony wejścia" tak, żeby suma równała się wierszowi
rodzaju. Odpowiedź bazy bez tablicy `strony` (stara funkcja) → `strony: null`
i jedno zdanie w sekcji, reszta bez zmian.

Strona: osobna sekcja `data-strony-wejscia` pod tabelą „Według źródła" (własne
atrybuty — istniejące lokatory testów liczą nagłówki i wiersze w
`section[data-zrodla]`); „Asystent AI" pierwszy; kolumny: strona wejścia
(odnośnik jak na karcie), wnioski, sprzedane polisy, prowizja. Przypis
o „Brak danych" z `OPIS_BRAKU`.

- [ ] Testy: `test-zrodlo` (top 10 z 11+ stron, remisy, „pozostałe", „bez
  strony", stary kształt, trzy zapisy jednego asystenta → jeden podwiersz,
  rozmiar danych strony przy wartościach spreparowanych); `test-leady-api`
  (klient z `odsylacz` + `strona_wejscia` → rodzaj i strony; Razem =
  podsumowanie; ten sam klient ma ten sam rodzaj na liście i w Statystykach);
  SSR (blok stron, odnośnik, agent widzi swoje, tryb starej bazy).

## Zadanie 10 — Panel: kliknięcia `/kup-online` i wersja

**Pliki:** `src/lib/klikniecia.js`, `src/routes/panel/niedokonczone/+page.server.js`,
`+page.svelte`, `scripts/test-klikniecia.mjs`, `src/lib/version.js` (`v.0.81`).

Czwarte zapytanie w `Promise.all` (`ud_klikniecia_wejscia`) z własnym błędem;
brak funkcji w bazie → sekcja ukryta, tabela tydzień × miejsce działa jak
dziś. Druga tabela w tej samej karcie: Strona wejścia | Źródło (rodzaj
z `rodzajZrodla` na `{ platne, utm_source, odsylacz }`) | Kliknięć; wiersze
„pozostałe" i „bez danych" poza rankingiem; zdanie, od kiedy mierzymy i że
zapisujemy samą domenę.

## Zadanie 11 — Dokumentacja i propozycja dla prawnika (prowadzący)

- `CLAUDE.md`, sekcja „Źródło leada": podsekcja o `wejscie` i `odsylacz`
  (dlaczego tylko host, dlaczego tylko na stronie wejścia — trzy stany, jak
  reguła traktuje asystentów AI, odstępstwa, skutki uboczne) i poprawka zdań,
  które przestają być prawdą (lista parametrów, definicja „Brak danych",
  „Inne: chatgpt.com", filtr `?zrodlo=`, `/kup-online`, newsletter).
- Nagłówki `public/zrodlo.js`, `packages/wniosek/src/zrodlo.js`, funkcji
  `/kup-online`, `apps/panel/src/lib/zrodlo.js`.
- Propozycja tekstu do polityki prywatności i klauzuli — w raporcie, nie na
  stronie. Tamtej z 20.11.2026 w repozytorium nie ma, więc powstaje komplet.

## Kolejność commitów (lokalnie, bez pusha)

1. **migracja** — dwie migracje, testy SQL, loader klastra testowego;
2. **panel** — Zadania 7–10 (v.0.81);
3. **portal** — Zadania 2–5;
4. **dokumentacja** — `CLAUDE.md`, ten plan.

Każdy commit zostawia testy swojego zakresu zielone; test portalu „rodzaj
Asystent AI" importuje regułę panelu, dlatego panel idzie przed portalem.

## Wdrożenie (po „wypychaj")

1. Migracje (bez DROP, więc MCP powinien je przyjąć; inaczej SQL Editor),
   md5 treści funkcji, uprawnienia, nazwy plików = wersje w bazie.
2. Push — portal i panel wychodzą razem.
3. `sprawdz-wdrozenie.sh`, potem w przeglądarce jedno wejście z każdego
   asystenta i sprawdzenie, jaki host faktycznie przychodzi.

Odwrotna kolejność niczego nie wywraca: `/kup-online` schodzi stopień niżej,
panel pokazuje zdanie zamiast bloku stron.

## Czego ten etap nie robi

- Nie rozpoznaje wejść z aplikacji, które odsyłacza nie podają — zostają
  „Brak danych".
- Nie czyta nagłówka `Referer` w `/kup-online`.
- Nie poprawia `canonical` w nagłówku `Link` dla wynegocjowanego Markdownu
  (dziś zawiera zapytanie) — osobny commit po decyzji właściciela.
- Nie publikuje niczego w polityce prywatności.
