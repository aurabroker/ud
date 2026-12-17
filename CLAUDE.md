# CLAUDE.md — Wytyczne projektu UtrataDochodu.pl

---

## ABSOLUTE_RULE — formularz zgłoszeniowy sprawdzasz na końcu KAŻDEJ pracy

**Formularz wniosku (`/wniosek/` → funkcja brzegowa `form-submit`) to jedyna
ścieżka, którą wpływają pieniądze. Nie wolno go zepsuć i nie wolno zakładać,
że jest sprawny.**

Każda praca — bez wyjątku, także taka, która formularza nie dotyka —
kończy się uruchomieniem:

```
cd apps/portal && node test/obciazenie-formularza.mjs
```

Dopiero zielony wynik pozwala uznać robotę za skończoną. Czerwony wynik
zatrzymuje wszystko inne, aż do naprawy.

Dlaczego „także taka, która formularza nie dotyka": kreator jest wyspą
Svelte na stronie zbudowanej przez Astro, bierze schemat z `@ud/wniosek`
i woła funkcję brzegową spoza repozytorium. Zmiana w układzie, w zależności,
w zmiennej środowiskowej albo we współdzielonym pakiecie potrafi go wyłączyć
bez jednej linii różnicy w jego własnym pliku. Zmiana, która „nie mogła tego
ruszyć", jest dokładnie tą, po której nikt nie sprawdza.

Co test mierzy i czego NIE mierzy — patrz nagłówek samego skryptu. Jedna
rzecz wymaga podkreślenia tutaj: **część sieciowa (D) potrzebuje wyjścia do
`kukvgsjrmrqtzhkszzum.supabase.co`**. Od 25.09.2026 środowisko agenta ma ten
host na liście dozwolonych, a skrypt sam włącza `NODE_USE_ENV_PROXY`, bo
wbudowany `fetch` Node'a nie czyta `HTTPS_PROXY` — bez tego sonda padała
i test ogłaszał brak sieci mimo dozwolonego hosta. Gdy sieci naprawdę nie ma,
skrypt mówi wprost, że części D nie wykonał. **Pominięta część sieciowa to nie
jest wynik zielony** — trzeba ją uruchomić tam, gdzie jest wyjście do sieci.

---

## Supabase — pobieranie danych

### Zawsze jawnie wymieniaj kolumny w SELECT

Nigdy nie używaj `.select('*')` w widokach publicznych (wydajność, bezpieczeństwo).
Zamiast tego wypisuj każdą potrzebną kolumnę z osobna.

### Kolumny z obrazkami w tabeli `aura_articles`

Tabela ma pięć pól opisujących zdjęcie. Dwa pierwsze wypełnia CMS, trzy
kolejne — funkcja brzegowa `normalize-article-images`:

| Kolumna | Kto wypełnia | Co w niej jest |
|---|---|---|
| `preview_image_url` | CMS | Oryginał prosto z wysyłki — od 300 kB do 15,9 MB |
| `thumbnail_url` | CMS | Zapasowy oryginał, w praktyce zawsze pusty |
| `preview_image_800` | normalizacja | WebP 800 px — do kafelka i listy |
| `preview_image_1600` | normalizacja | WebP 1600 px — do nagłówka artykułu |
| `images_status` | normalizacja | `pending`, `ready` albo `error` |

**Do przeglądarki wysyłaj wyłącznie `preview_image_800` / `preview_image_1600`.**
Adresy z dwóch pierwszych kolumn to pliki z aparatu; jeden z nich waży 15,9 MB
i na łączu komórkowym wczytuje się kilkanaście sekund. Adres surowy nadaje się
najwyżej na wyjście awaryjne, gdy `images_status` to jeszcze `pending`.

`images_status = 'ready'` przy pustym `preview_image_800` znaczy „ten artykuł
naprawdę nie ma zdjęcia" — wtedy renderuj kafelek zastępczy, a nie czekaj.

```js
.select('id, slug, title, excerpt, tags, published_at, created_at, '
      + 'preview_image_800, preview_image_1600, images_status, '
      + 'preview_image_url, thumbnail_url')
```

### W portalu zdjęcia bloga idą przez `/media/`, nie z kubełka

Supabase Storage dokleja do **każdej** odpowiedzi `x-robots-tag: none`, więc
zdjęcia podane wprost z `supabase.co` nie trafiały do Grafiki Google
(sprawdzone 21.10.2026). Nagłówka nie wyłączymy — kubełek obsługuje jedenaście
serwisów. Portal podaje warianty spod `/media/<plik>`
(`functions/media/[plik].js` strumieniuje plik, jak `/owu/`); adres przepisuje
build (`przezMedia()` w `src/lib/artykuly.ts`), a `artykuly.json` i pliki
treści zostają z adresami z bazy. Funkcja przepuszcza tylko nazwy z
normalizacji (`<slug>-cover|contentN-800|1600.webp`); ten sam warunek
(`dozwolony()`) stosuje `przezMedia()`. Funkcja odpowiada 304 na
`If-None-Match` z ETagiem pliku, a adres z zapytaniem (`?v=…`) dostaje 301 na
czysty — bufor strefy ma zapytanie w kluczu i `?v=` wołałoby Supabase przy
każdym żądaniu. Pilnuje tego `test/media.spec.js`.

**Nowa okładka pod tą samą nazwą — `/media/` czyta kubełek kluczem
serwisowym (od 28.10.2026, zgoda właściciela).** Normalizacja zapisuje warianty
z `max-age` na rok, a CDN Supabase nie unieważnia kopii po nadpisaniu.
Zapytanie nie wchodzi do klucza ich bufora: `?d=2026-10-27`, o który nikt
wcześniej nie pytał, i losowe `?x=…` dawały od razu `HIT` — dlatego znacznik
`?d=<dzień>` z 28.10 cofnięto (po podmianie okładki
„przychodzi-lekarz-do-lekarza” `/media/` podawał stary wariant 1600 także po
wyczyszczeniu naszego bufora). Teraz `pobierz()` w funkcji idzie prywatną
ścieżką `/storage/v1/object/article-images/normalized/<plik>` z
`SUPABASE_SERVICE_ROLE_KEY` (ten sam sekret co `/owu/`; `private, no-cache`,
`cf-cache-status: DYNAMIC` — omija ich bufor). Bez sekretu albo przy odmowie
Storage (4xx/5xx, wyjątek) idzie publicznym adresem, żeby zdjęcia nie znikły
z całego bloga; klucz siedzi tylko w nagłówkach zapytania do Supabase.
Po podmianie okładki zostaje NASZ bufor (doba w przeglądarce, tydzień na
krawędzi): czyścisz go przez konektor Cloudflare, `POST
/zones/<strefa>/purge_cache` z adresami `/media/…`. Token środowiska
(`CF_API`) tego nie umie (Authentication error). Sprawdzasz po `etag` i `age`
z `curl -sI https://utratadochodu.pl/media/<plik>` — `etag` ma się równać
`etag` pliku z prywatnej ścieżki, a `utratadochodu.pages.dev/media/<plik>`
(bez bufora strefy) pokazuje, co daje sama funkcja.

**Funkcja nie trzyma niczego w Cache API (`caches.default`) i ma tak zostać.**
Do 28.10.2026 trzymała: po wdrożeniu klucza serwisowego i wyczyszczeniu
bufora po adresie, a potem po prefiksie, domena dalej podawała stary wariant
1600 lekarzy (`age` 49 486 s, `last-modified` 26.10), a pages.dev ten sam kod
z nowym plikiem. Wpisów Cache API nie usuwa czyszczenie po adresie ani po
prefiksie (dokumentacja Cloudflare: tylko „Purge Everything” albo Cache-Tag),
więc stara kopia żyła do 7 dni (`s-maxage`) osobno w każdym węźle. Bufor
strefy domyślnie trzyma `.webp` i wystarcza.

**Znana słabość:** `normalized/` trzyma warianty wszystkich jedenastu serwisów,
a funkcja sprawdza tylko kształt nazwy — wariant cudzego wpisu wyjdzie spod
naszej domeny, jeśli ktoś zna jego nazwę. Listy slugów nie da się w funkcji
zaimportować (akapit niżej); droga na później to lista generowana w buildzie
jako plik statyczny, czytany jak `owu-adresy.json`.

**W `functions/` nie ma atrybutów importu (`with`/`assert { type: 'json' }`).**
Funkcje kompiluje wrangler z obrazu budowania Pages — 21.10.2026 wrangler 3
z esbuildem 0.17, który atrybutów nie zna. Import `artykuly.json` przeszedł
lokalnie (Astro, Node 22, nawet wrangler 4), a build Pages padł na
„Expected ";" but found "with"" i produkcja została na poprzedniej wersji.
Node 22 z kolei nie wczyta JSON-a bez atrybutu, więc funkcja nie importuje
JSON-a wcale. Sprawdzaj bundel `npx wrangler@3 pages functions build`
(wranglera nie ma w repozytorium); skan składni: `test/funkcje-skladnia.spec.js`.
Wynik budowania Pages widać w statusach commita na GitHubie
(`/repos/aurabroker/ud/commits/<sha>/check-runs`, „Cloudflare Pages: utratadochodu")
— API Pages jest stąd niedostępne.

Domyślny `og:image` to `public/og-domyslny.jpg` (1200×630, odtwarzany
`node scripts/og-domyslny.mjs`), wpisy mają `og:type article` i największy
wariant okładki (`obrazDuzy`, nominalnie 1600 px). Normalizacja nie powiększa,
więc wpis z wąskim źródłem dostaje pod nazwą -1600 plik węższy
(w-pracy-duzo-wypadkow: 800×600 — za mało na dużą miniaturę w Discover). Do 21.10.2026 karta OG wskazywała plik, którego nie było, na 34
stronach. Pilnuje tego `test/og.spec.js`.

**`/og-image.png` i ikony rastrowe — dla Facebooka (od 16.12.2026).** Stary
serwis miał na stronie głównej `og:image` `/og-image.png`. Facebook trzyma
kartę strony głównej w pamięci i jeszcze w grudniu pobierał ten adres 4–8 razy
dziennie, dostawał 404 i przy wklejonym linku pokazywał ikonę zastępczą zamiast
zdjęcia. Pytał też o `/favicon.ico`, `/favicon.png` i `/apple-touch-icon.png`
(portal miał tylko SVG, którego Facebook nie czyta). Wszystkie cztery robi
`node scripts/ikony.mjs` z `favicon.svg` i `og-domyslny.jpg` — **nazwy
`og-image.png` nie usuwaj**, a po nowej karcie uruchom skrypt ponownie
(`og.spec.js` porównuje piksele obu plików). Odświeżenie tytułu i opisu karty
w pamięci Facebooka robi tylko właściciel: Sharing Debugger → adres → „Scrape
Again”. `/formularz`, `/thankyou`, `/opinia` (stare adresy bez `.html`)
przekierowują jak ich wersje `.html`.

**Przed domeną stoją dwa workery spoza repozytorium** (sprawdzone 16.12.2026
przez konektor Cloudflare): trasa `utratadochodu.pl/*` →
`aura-analytics-collector` (pomiar odsłon do Analytics Engine, wstrzykuje
`<script src="/__vitals.js" defer>` do każdej strony HTML i obsługuje
`/__vitals`), a `hub.utratadochodu.pl` → `utratadochodu-linki` (krótkie linki
`/l/<slug>` z HUB-a, 302 na stronę z UTM-ami; każdy inny adres 301 na stronę
główną). Testy portalu ich nie widzą — zmiana w nich nie przechodzi przez
build ani bramę.

**Profile w mediach społecznościowych — `PROFILE` w `src/lib/firma.ts`** (od
17.12.2026): Facebook, TikTok, LinkedIn i YouTube jako ikony w stopce każdej
strony (PL i UK) i te same adresy w `sameAs` węzła firmy. Adresy wzięte ze
źródła, nie zgadnięte: Facebook, TikTok i YouTube — `externalLink` kanałów
w Buffer (konto serwisu; YouTube pod identyfikatorem kanału `UC…`, nie pod
zmienną nazwą `@`), LinkedIn — strona „Ubezpieczenie utraty dochodu dla wymagających!”
(showcase Aura Expert), na którą przekierowuje linkedin.com/company/utratadochodu.
**`facebook.com/utratadochodu` to INNA strona** („Kalety”, 2 obserwujących,
kto ją prowadzi — nie wiadomo), choć stary serwis miał ją w `sameAs`; strona,
na której serwis publikuje, ma numer `108001474896149` i nie ma nazwy
w adresie. Zapytanie z serwera bez logowania Facebook przekierował pod tym
numerem na ekran logowania — sprawdza to właściciel w oknie prywatnym; gdy
strona dostanie nazwę, wpisz ją w `PROFILE`. Nowa sieć albo nowy adres = wpis
w `PROFILE`. Ikona to atrybut `d` z `package/icons/<sieć>.svg` paczki
`npm pack simple-icons@<wersja>` (LinkedIn jest w paczkach do 13.x), wycięty
programem i przypięty skrótem SHA-256 w teście — nie przepisuj ścieżki ręcznie
(przy pierwszym podejściu ręczna kopia TikToka zgubiła dwie kropki). Pilnuje
tego `test/profile.spec.js`.

**Węzeł firmy w JSON-LD ma `logo`** (od 29.11.2026, po audycie Ahrefs
„Organization schema missing or incomplete"): `LOGO` w `src/lib/seo.ts` to
ten sam PNG co w mailach, `public/email/logo-utratadochodu.png` (621 × 132,
białe tło) — nazwy plików w `public/email/` się nie zmienia, więc adres
w danych strukturalnych nie zestarzeje się. Nowe logo = `scripts/email-logo.mjs`
i wymiary w `LOGO`; `og.spec.js` porównuje je z plikiem.

**„Czytaj dalej" pod wpisem (`powiazane()` w `src/lib/artykuly.ts`) ma na
ostatnim miejscu sąsiada w kolejności dat** (najstarszy wpis wskazuje
najnowszy). Do 29.11.2026 reguła brała wspólne tagi, a przy remisie najnowsze
wpisy — 14 z 22 nie było polecanych pod żadnym innym, a sześć z nich miało
w całym serwisie jeden link wewnętrzny, z `/blog/` (audyt Ahrefs z 28.11).
Pozostałe miejsca: wspólne tagi, przy remisie wpis najbliższy w czasie.
`artykuly.spec.js` pilnuje, żeby każdy wpis był polecany co najmniej raz.
Między tytułem a zajawką w karcie stoi `{' '}` — bez niego w `.md` wszystkie
66 odnośników sklejało w „…czy ZUS?Sprawdź…" (ten sam test).

**Audyt Ahrefs (28.11.2026) — co jest szumem, a nie błędem:** 376 adresów
`/wniosek/?zawod=…` (strony zawodów linkują dwoma: slug z szablonu i dopełniacz
z `Kalkulator.svelte`; kreator parametru NIE czyta, kopie mają canonical na
`/wniosek/`) mnoży „links to redirect", „nofollow internal links" i „only one
incoming link" — przez link „Kup online" (`nofollow`, 302). „Redirected
JavaScript" na 379 stronach to `turnstile/v0/api.js`, które Cloudflare
przekierowuje na wersjonowany adres — ładujemy go spod stałego, jak każe
dokumentacja. Właściciel 29.11 nie zdecydował się na zmianę linków do wniosku.

### Renderowanie zdjęcia — wzorzec obowiązkowy

Nie używaj statycznych emoji ani placeholderów, gdy dostępne są URL-e zdjęć.
Dwie szerokości idą do `srcset` — bez tego ekran gęsty dostaje 800 px
rozciągnięte do 1600 i zdjęcie wygląda na rozmyte.

```js
${art.preview_image_800
  ? `<img src="${art.preview_image_800}"
          srcset="${art.preview_image_800} 800w, ${art.preview_image_1600} 1600w"
          sizes="(max-width: 640px) 100vw, 33vw"
          alt="${art.title}" loading="lazy" decoding="async"
          class="w-full h-full object-cover">`
  : `<span class="text-6xl">${style.emoji}</span>`}
```

Kontener obrazka musi mieć `overflow-hidden`, żeby `object-cover` działał
poprawnie:

```html
<div class="h-48 overflow-hidden ...">
  <!-- img albo kafelek zastępczy -->
</div>
```

`alt` to tytuł artykułu, nigdy pusty ciąg: kafelek jest odnośnikiem, a czytnik
ekranu przeczyta wtedy sam adres.

### Normalizacja zdjęć — jak to działa

Funkcja brzegowa `normalize-article-images` (kod: `supabase/functions/`) robi
przy publikacji trzy rzeczy:

1. Zapisuje okładkę jako WebP 800 i 1600 px w `article-images/normalized/`.
2. Wyciąga z `content` obrazki wklejone jako `data:` URI i podmienia je na
   adresy plików. Jeden taki artykuł miał 1,3 mln znaków HTML-a; po podmianie
   ma 5,5 tysiąca.
3. Gdy artykuł nie ma okładki, ale ma zdjęcie w treści — bierze pierwsze
   z treści. To nie jest podstawianie cudzego zdjęcia: ono w tym artykule jest,
   tylko redakcja nie wypełniła pola.

Kolejkę pilnuje wyzwalacz `aura_articles_images_pending`: zmiana zdjęcia albo
treści przestawia `images_status` na `pending`, a `pg_cron` co dziesięć minut
woła `public.aura_normalize_article_images()`.

**Nie wołaj funkcji brzegowej z gołym `net.http_post`** — token siedzi w Vault
i wyciąga go tamta funkcja SQL-owa. Wpisanie tokenu do zadania cron oznacza, że
przeczyta go każdy z dostępem do bazy.

Dwa ograniczenia, o których warto wiedzieć, zanim ktoś zacznie to zmieniać:

- **Worker ma około dwóch sekund czasu procesora na żądanie.** Rozpakowanie
  JPEG-a z aparatu się w tym nie mieści — pierwsza wersja ginęła z komunikatem
  „CPU Time exceeded”. Dlatego pliki powyżej 1,5 MB idą przez usługę skalowania
  Supabase (`/render/image/`), a nie przez ImageMagick w funkcji. Jedno
  wywołanie bierze jeden artykuł; nie podnoś tego bez ponownego sprawdzenia.
- **`sharp` w Edge Functions nie działa** (biblioteka natywna). Jedyne, co tam
  liczy obrazki, to magick-wasm.

Oryginał treści sprzed podmiany leży w `aura_article_content_backup` — jeden
wiersz na artykuł, zapisywany tylko przy pierwszym przepisaniu.

### Kubełek `article-images` ma limity

`file_size_limit` 5 MB i `allowed_mime_types` ograniczone do jpeg/png/webp/avif.
Wcześniej oba były puste i stąd wzięło się 68 MB w trzynastu plikach. Limit
działa na nowe wysyłki — pliki, które już leżą, zostają.

### Nowy artykuł w portalu — dokładaj pojedynczo, nie pełną synchronizacją

Portal nie pyta bazy w trakcie builda: artykuły leżą w
`apps/portal/src/dane/artykuly.json` i `src/dane/artykuly/<slug>.html`.

**Nie uruchamiaj pełnego `scripts/synchronizuj.mjs`.** Trzy artykuły mają
w repozytorium poprawki redakcyjne z importu (commit ed4ddea, 27.08), których
w bazie nie ma — „w-pracy-duzo-wypadkow" („irreversible" → „nieodwracalna"),
„wypadek-przy-pracy-a-dlugie-l4-…" i „kto-placi-za-l4-w-2026-…". Pełny zrzut
cofnąłby je po cichu, bez jednego czerwonego testu. (Wcześniej stało tu
d410f70 — ten commit treści artykułów nie ruszał; sprawdzone 30.09 przez
porównanie treści z bazą, siedem pozostałych jest identycznych.) Do tego skrypt
zapisuje okładki lokalnie do `public/blog/`, a repozytorium wskazuje już
warianty `normalized/*-cover-800/1600.webp` z kubełka.

Nowy artykuł idzie tak:

0. **Treść sprawdzasz z OWU i przepisami, zanim cokolwiek opublikujesz.**
   Poprawiasz tylko zdania niezgodne z OWU, ofertami albo prawem, resztę
   zostawiasz słowo w słowo, a listę zmian pokazujesz właścicielowi.
   **Zdjęcie generujesz zawsze** — każdy artykuł dostaje okładkę z Artlista,
   bez pytania o zgodę (decyzja właściciela z 30.09.2026). Styl i ograniczenia:
   „Okładki artykułów bloga" na końcu tego pliku.
1. Wiersz w `aura_articles`: `platforms` z `UtrataDochodu.pl`,
   `status = 'published'` (normalizacja nie bierze szkiców), okładka
   w `preview_image_url` — może to być adres z generatora, funkcja sama
   go pobierze.
2. `select public.aura_normalize_article_images('{"slug": "<slug>"}'::jsonb);`
   zamiast czekać na cron; potem sprawdź `images_status = 'ready'`.
3. Jeden wpis na początku `artykuly.json`, w formacie pozostałych, z adresami
   800/1600 w `obraz`/`obrazDuzy`, i plik `artykuly/<slug>.html` z treścią.
   **Tagi: gdy pierwszy to „ZUS", ostatni ma wyróżniać wpis** („kierowcy",
   „wypadek przy pracy"). Kafel na `/blog/` pokazuje wtedy „ZUS · <ostatni
   tag>" (`etykietaKafla()` w `artykuly.ts`, decyzja właściciela z 28.10.2026)
   — sam „ZUS" stał nad sześcioma wpisami i nic o nich nie mówił. Ten sam tag
   dopisz w `aura_articles.tags`, żeby baza i repo się nie rozjechały.
   Pilnuje tego `artykuly.spec.js` (etykiety „ZUS · …" różne od siebie).
   **Każdy obrazek w treści ma `alt` z opisem** — edytor CMS-a go nie
   wymaga, a Bing (08.11.2026) zgłosił trzy takie wpisy. Opis dopisz w pliku
   treści i tym samym `replace` w `aura_articles.content` (zmiana treści
   przestawia wpis na `pending`; `aura_normalize_article_images` oddaje go
   jako `ready` bez zmian). Pusty `alt=""` tylko dla ozdób (`ol.ikony`).
   Pilnuje tego `test/obrazki-alt.spec.js`.

**Obrazek w treści (infografika, wykres) — z sandboksa nie wyślesz go do
kubełka**, bo `article-images` przyjmuje wysyłki tylko od zalogowanych. Droga,
która działa (09.10.2026, „zawal-udar-utrata-dochodu"): plik źródłowy do
repozytorium obok treści (`artykuly/<slug>-<nazwa>.png`), push, a potem
w SQL `net.http_get` na
`https://api.github.com/repos/aurabroker/ud/contents/<ścieżka>?ref=<sha>`.
Odpowiedź niesie plik w base64; wklejasz go do `content` jako
`data:image/png;base64,…` i normalizacja robi z niego
`<slug>-content1-1600.webp`, jak z obrazka wklejonego w CMS-ie. Zanim zapiszesz,
porównaj `md5(decode(…, 'base64'))` z lokalną sumą pliku. Przepisywanie base64
przez narzędzie odpada — 35 kB to dziesiątki tysięcy znaków, w których jedna
pomyłka psuje obraz. Działa, bo repozytorium jest publiczne.

Tą samą drogą idzie sama treść: plik `artykuly/<slug>.html` pchasz do repo
od razu z docelowym adresem obrazka (`normalized/<slug>-content1-1600.webp` —
nazwy są przewidywalne, patrz `nazwaPliku()` w funkcji), a w SQL podmieniasz
ten adres na data URI. Po normalizacji `md5(content)` w bazie ma się równać
sumie pliku w repo. Bez wpisu w `artykuly.json` portal pliku nie buduje, więc
może wyprzedzić wpis.

Okładka i infografika w jednym wywołaniu przekroczyły limit workera
(546 `WORKER_RESOURCE_LIMIT`). Drugie wywołanie zrobiło resztę, bo okładka była
już w `aura_article_images` — przy dwóch obrazkach licz się z dwoma wywołaniami.

**Więcej niż trzy obrazki (z okładką) — kilka wywołań, nic nie przywracasz.**
Funkcja robi trzy nowe zdjęcia na wywołanie (`MAKS_ZDJEC`). Do 26.10.2026
przebieg przerwany na tym limicie przepisywał treść częściowo i stawiał
`ready`: cron już artykułu nie brał, a ręczne wywołanie numerowało pozostałe
obrazki od 1 i nadpisywało pliki `content1…` innym obrazkiem
(„przychodzi-lekarz-do-lekarza": okładka i sześć ikon — wtedy obchodzone
przywracaniem treści z `aura_article_content_backup` przed każdym
wywołaniem). Od wersji z 26.10.2026:

- **numer obrazka z treści bierze się z rejestru**, nie z kolejności:
  obrazek już przemielony poznajemy po sumie (pod dowolnym numerem), nowy
  dostaje 1 + największy numer z rejestru i z adresów `<slug>-contentN-` w treści
  (`kolejnyNumer()`). Świeży artykuł dostaje dalej 1, 2, 3… w kolejności
  z treści; obrazek dopisany do znormalizowanego artykułu — kolejny wolny numer;
  ten sam obrazek wklejony dwa razy — jeden plik;
- **przebieg przerwany na limicie zostaje `pending`** i cron (co 10 minut) bierze
  następne trzy. Przebieg z postępem (treść się zmieniła) oddaje próbę:
  `images_attempts` wraca do wartości sprzed wywołania, najwyżej `MAKS_PROB − 1`
  — inaczej artykuł z szesnastoma obrazkami utknąłby na limicie, a ręczne
  wywołanie artykułu po pięciu nieudanych nie oddałoby go cronowi. Przebieg bez
  postępu próbę zużywa i po pięciu kończy się `error` („przerwane po 5
  próbach…"). Sama okładka postępem nie jest — okładka spod adresu, który za
  każdym razem daje inne bajty, kręciłaby się w cronie bez końca. Odpowiedź
  niesie `zostalo` i `stan`;
- **kafelek artykułu bez okładki to pierwszy obrazek w kolejności z treści**
  (`pierwszyWTresci()`), nie plik nr 1 — numer mówi, kiedy obrazek przemielono,
  a nr 1 mógł z treści zniknąć albo nie powstać;
- **błąd odczytu rejestru przerywa przebieg** — bez rejestru numer wziąłby się
  z samej treści;
- **wywołanie nie zaczyna kolejnego artykułu bez budżetu** (dawniej przy
  `limit` > 1 albo `wszystkie` taki artykuł dostawał `ready` bez obejrzenia).

Artykuł z wieloma obrazkami: jedno `aura_normalize_article_images('{"slug": …}')`
i albo czekasz na cron, albo wołasz dalej, dopóki `images_status` nie będzie
`ready`. Pilnuje tego `test/normalizacja-zdjec.spec.js` — prawdziwe źródło
funkcji na atrapach bazy (z wyzwalaczem `aura_articles_images_pending`),
kubełka i ImageMagick; 15 przypadków, na wersji sprzed poprawki 9 z pierwszych
10 czerwonych. Przed wdrożeniem poprawka przeszła przegląd czterech niezależnych
agentów (numeracja, stan i wyzwalacz, środowisko Deno, testy) — z niego kafelek,
limit prób i okładka bez postępu.

**Stan na 26.10.2026: WDROŻONE jako v10** (`verify_jwt = false`, jeden plik
`index.ts`, `ezbr_sha256` `b1269eba…`). Osobny agent pobrał treść przez
`get_edge_function`: md5 `4008ebeabcae1ae2031b8d85d7ece806`, równe
repozytorium. Sondy: POST bez tokenu → 401, zły token → 401. Wywołanie przez
`aura_normalize_article_images('{}')` (token z Vaulta) → 200, „nic nie czeka”
(wszystkie 18 artykułów `ready`).

**Lista z ikonami w treści:** `<ol class="ikony" role="list">`, w każdym `<li>`
najpierw `<img … alt="" width="256" height="256">` (ikona jest ozdobą, treść
niesie tekst obok), potem `<p>`. Style stoją w `blog/[slug]/index.astro` —
bez nich ikona rozciąga się na całą szerokość jak infografika. Źródło ikony
ma 256 px, więc warianty `-800`/`-1600` też mają 256 px (normalizacja nie
powiększa).

**Źródła, których sandbox nie otwiera** (money.pl, NIL, PDF-y izb lekarskich —
proxy odpowiada 403), czyta się przez bazę:
`net.http_get('https://r.jina.ai/<adres>')` oddaje tekst strony albo PDF-a do
`net._http_response`, a stamtąd `regexp_matches` wyciąga zdania z liczbami.
Tylko dokumenty publiczne — adres idzie przez cudzą usługę.

**Tabele w treści** `normalizuj()` owija w kontener przewijany w poziomie
(`.tabela`). Bez niego tabela z pięcioma kolumnami rozpychała stronę na
telefonie. Pilnuje tego `artykuly.spec.js`, także przy szerokości 390 px.

**Poprawiasz treść opublikowanego artykułu — dopisz mu `zmieniono`** (ISO,
jak `opublikowano`). Z tego pola, a bez niego z daty publikacji, bierze się
`dateModified` na stronie i `<lastmod>` w mapie strony. Datę w mapie mają
**tylko** artykuły i lista bloga: data builda przy wszystkich stronach
zmieniałaby się z każdym wdrożeniem i Google przestałby ufać naszym datom,
także tym prawdziwym. Pilnuje tego `test/mapa-strony.spec.js`.

---

## Znaczniki Google — nie dotykać

> **Zakres: stary serwis w katalogu głównym repozytorium** (`index.html`,
> `formularz.html`, `thankyou.html`, `opinia.html`, `style.js`, `app.js`) —
> ten, który obsługuje domenę do chwili przepięcia. Nowy portal
> (`apps/portal`) liczy konwersje inaczej, z Consent Mode v2 w trybie basic,
> decyzją właściciela z września 2026 — patrz „Zgody na cookies" i „Konwersja
> Ads liczy WNIOSKI". Obie zasady są prawdziwe, każda dla swojego serwisu.

**Zakaz modyfikowania, przenoszenia i usuwania znaczników Google przy okazji innej
pracy.** Dotyczy bloku `<!-- Google tag -->` w `<head>` każdej strony, wywołań
`gtag(...)`, `dataLayer`, identyfikatorów `AW-18020137303` i `G-MGB0RBTCC9`,
etykiety konwersji `_uZeCOTG_KwcENfy1ZBD` oraz przekierowania na `/thankyou.html`
po udanej wysyłce wniosku.

Zmiana w tych miejscach wymaga **wyraźnej zgody właściciela strony** i osobnego
commita, który nie robi nic innego. Nie „przy okazji” refaktoru, porządków w
`<head>`, migracji CSS czy zmian w CSP.

Powód: konwersje z Google Ads zamarły na trzy miesiące (09.06–09.09.2026), bo
kolejne zmiany poboczne po kolei rozbrajały tę ścieżkę. Pełna analiza w
`DIAGNOSTYKA_KONWERSJI.md`. Nikt tego nie zauważył, bo nic się nie wysypuje —
strona wygląda normalnie, po prostu przestają spływać leady.

### Czego pilnować przy każdej zmianie w `<head>`

| Element | Gdzie | Czego nie wolno |
|---|---|---|
| `gtag('config', 'AW-18020137303')` | każda strona | usunąć, zakomentować, przenieść za inne skrypty |
| `gtag('config', 'G-MGB0RBTCC9')` | `index.html`, `formularz.html`, `thankyou.html` | jw. |
| `gtag('event', 'conversion', …)` | tylko `thankyou.html` | usunąć, przenieść na inną stronę, odpalić warunkowo |
| `window.location.href = '/thankyou.html'` | `style.js`, gałąź sukcesu | zamienić z powrotem na modal — to jedyny wyzwalacz konwersji |

### Nie dodawaj bramek przed wysyłką bez sprawdzenia wszystkich stron

`style.js` obsługuje formularz `#insurance-form` na **dwóch** stronach:
`index.html` i `formularz.html`. `app.js` obsługuje `#quick-form` na `index.html`.
Każdy nowy warunek, który potrafi przerwać `submit`, trzeba wprowadzić razem
z odpowiednim markupem na **wszystkich** stronach korzystających z danego pliku.
Dokładnie na tym poległ Turnstile 07.06.2026: bramka trafiła do `style.js`,
a widget tylko do `formularz.html`.

Warunek, który przerywa wysyłkę z powodu brakującego elementu strony, ma zgłaszać
awarię przez `Awaria.pokaz()` (kod `TURNSTILE_BRAK_WIDGETU`), a nie pokazywać
użytkownikowi prośbę o kliknięcie w coś, czego nie ma.

### Test

```
NODE_PATH=$(npm root -g) node tests/wniosek-konwersja-test.js
```

Sprawdza całą ścieżkę: wysyłka → redirect → event konwersji z poprawną etykietą,
plus rozróżnienie braku widgetu od nierozwiązanego widgetu. Uruchom po każdej
zmianie w `style.js`, `app.js`, `thankyou.html` i w CSP.

### Consent Mode

W starym serwisie nie jest zaimplementowany i **nie wolno go tam wprowadzać bez
decyzji właściciela** — włączenie zmienia wolumen raportowanych konwersji. Temat
jest świadomie odłożony, nie jest to przeoczenie do „naprawienia” przy okazji.

Decyzja dla nowego portalu zapadła osobno: tam Consent Mode v2 jest, a spadek
liczby konwersji po przepięciu jest oczekiwany (patrz „Zgody na cookies").

---

## Formularze — wysyłka zawsze przez Edge Function

Żaden formularz publiczny nie strzela z przeglądarki prosto do PostgREST
(`/rest/v1/<tabela>`). Wysyłka idzie do Edge Function, która weryfikuje token
Turnstile i dopiero wtedy zapisuje rekord kluczem `service_role`.

| Formularz | Endpoint | Tabela |
|---|---|---|
| Szybki kontakt (`index.html`) | `/functions/v1/contact-submit` | `udochodu_contacts` |
| Pełny wniosek (`index.html`, `formularz.html`) | `/functions/v1/form-submit` | `ud_clients` |
| Opinia (`opinia.html`) | `/functions/v1/review-submit` | `ud_review` |

Dwa powody — oba wynikają z realnej awarii (formularz szybkiego kontaktu był
martwy od 15.06.2026 do 09.09.2026, zero leadów przez trzy miesiące):

1. **Token nie jest kolumną.** Payload z polem `cf-turnstile-response` leci do
   PostgREST jako nieistniejąca kolumna i cały INSERT wraca błędem 400
   (`PGRST204`). Do bazy wolno wysyłać wyłącznie kolumny, które w niej są.
2. **Tokenu nie ma kto sprawdzić.** PostgREST nie rozmawia z Cloudflare, więc
   widget bez Edge Function jest wyłącznie dekoracją — bot i tak wejdzie
   bezpośrednio na REST API.

### Po nieudanej wysyłce zresetuj widget Turnstile

Token jest jednorazowy. Bez `turnstile.reset(widget)` druga próba poleci ze
zużytym tokenem i też się wywali. Resetuj wskazując element kontenera
(`form.querySelector('.cf-turnstile')`) — na `index.html` są dwa widgety
(szybki kontakt i wniosek), więc gołe `reset()` bez argumentu trafi
w niewłaściwy.

### Test

```
NODE_PATH=$(npm root -g) node tests/quick-form-test.js
```

### Portal: skrypt Turnstile na KAŻDEJ stronie z formularzem

Komponenty portalu (`Opinia.svelte`, `SzybkiKontakt.svelte`, `Wniosek.svelte`)
montują widżet przez `window.turnstile` — bez
`<script … turnstile/v0/api.js?render=explicit&onload=onloadTurnstileCallback>`
na stronie token idzie pusty, a funkcja odpowiada 400. Skrypt stał tylko na
`/wniosek/`, więc **od 14.10 do 21.10.2026 `/opinie/` i `/pracuj-z-nami/` nie
przyjęły ani jednego zgłoszenia**, bez śladu w `ud_errors`. Nowa strona
z takim formularzem dostaje ten sam tag przed `</Baza>`. Pilnuje tego
`test/turnstile.spec.js` (każda strona z wyspą `kluczTurnstile` w dist ma
skrypt) — testy formularzy podają atrapę **zamiast** api.js przez
`page.route`, nie `addInitScript`: tamta wersja przechodziła na stronie bez
skryptu.

---

## CSP (Content-Security-Policy)

Zdjęcia z Supabase Storage są serwowane z domeny:

```
https://kukvgsjrmrqtzhkszzum.supabase.co
```

Dyrektywa `img-src` w `<meta http-equiv="Content-Security-Policy">` musi zawierać `https:` (lub jawnie tę domenę), inaczej obrazki zostaną zablokowane przez przeglądarkę.

Obecna konfiguracja w `blog.html` (poprawna):
```
img-src 'self' data: https:;
```

### Gdzie żyje polityka CSP

Polityka jest zdefiniowana w **dwóch miejscach i musi być w nich identyczna** —
przeglądarka egzekwuje **część wspólną** wszystkich polityk, więc brak domeny
w którymkolwiek z nich = zablokowany zasób:

1. `_headers` — nagłówek dla całej domeny (jedyna polityka na podstronach zawodów,
   `formularz.html`, `opinia.html`).
2. `<meta http-equiv="Content-Security-Policy">` w: `index.html`, `blog.html`,
   `polityka-cookies.html`, `regulamin.html`.

Różnica: `frame-ancestors` działa tylko w nagłówku (w `<meta>` jest ignorowane
i generuje ostrzeżenie w konsoli) — dlatego występuje wyłącznie w `_headers`.

Domeny wymagane przez zewnętrzne skrypty:

| Usługa | Dyrektywy |
|---|---|
| Cloudflare Turnstile | `script-src` + `frame-src` + `connect-src`: `https://challenges.cloudflare.com` |
| GTM / GA4 / Google Ads | `script-src`: `https://*.googletagmanager.com`, `https://*.googleadservices.com`, `https://*.doubleclick.net`; `connect-src`: dodatkowo `https://*.analytics.google.com`, `https://*.doubleclick.net`, `https://google.com`, `https://*.google.com`, `https://google.pl`, `https://*.google.pl` |
| Meta Pixel | `script-src` + `connect-src`: `https://connect.facebook.net`, `https://*.facebook.com` |
| Cloudflare Insights | `script-src` + `connect-src`: `https://*.cloudflareinsights.com`, `https://cloudflareinsights.com` |
| Tailwind CDN / AOS | `script-src` + `style-src`: `https://cdn.tailwindcss.com`, `https://unpkg.com`, `https://cdn.jsdelivr.net` |

Uwaga: `https://*.google.com` **nie** obejmuje gołej domeny `https://google.com` —
obie muszą być wymienione osobno.

---

## Struktura Supabase

- **Projekt:** `kukvgsjrmrqtzhkszzum`
- **Tabela artykułów:** `aura_articles` — **wspólna dla jedenastu serwisów**
- **Rejestr wariantów zdjęć:** `aura_article_images` (zapisuje tylko funkcja brzegowa)
- **Kopia treści sprzed przepisania:** `aura_article_content_backup`
- **Storage bucket:** `article-images`, podkatalog `normalized/` na warianty
- **Filtr platformy:** `.contains('platforms', ['UtrataDochodu.pl'])`
- **Filtr statusu:** `.eq('status', 'published')`

`aura_articles` obsługuje AuraBenefits, AuraConsulting.pl, Grupowe.pro,
Gwarancje.pro, Idzik.org.pl, Zarzad, cztery serwisy rozwodowe
i UtrataDochodu.pl. Zmiana schematu tej tabeli dotyka ich wszystkich —
dokładaj kolumny, nie zmieniaj znaczenia istniejących.

Migracje z 2026-09-03 leżą w `supabase/migrations/`. Starsze są wyłącznie
w panelu Supabase.

---

## Funkcje brzegowe — kto może je wołać

Trzynaście z szesnastu funkcji ma `verify_jwt = false` (stan na 20.10.2026; do
01.10.2026 dziewięć z dwunastu — dołożyły `wniosek-szkic`, `wniosek-przypomnienie`,
20.10 `kalibrator`, a 08.10 `send-payment-reminders`, której kodu w tym
repozytorium nie ma i której bramki nikt stąd nie sprawdzał), więc platforma wpuszcza
do nich każdego, kto zna adres — a roboty te adresy znajdują (17.09 SemrushBot
zapukał GET-em do `div-send-email`). Bramka musi siedzieć w kodzie funkcji.
Stan po audycie z 24.09.2026:

| Funkcja | Kto woła | Bramka |
|---|---|---|
| `form-submit`, `contact-submit`, `review-submit` | formularze publiczne | Turnstile; bez sekretu 503 + wpis w `ud_errors` |
| `wniosek-szkic` | kreator wniosku (szkic) i link wycofania zgody | Turnstile przy `start` i przy udzielaniu zgody; reszta po `id` (uuid) lub podpisie HMAC; tylko POST; bez sekretów 503 + `ud_errors` |
| `wniosek-przypomnienie` | pg_cron (zadanie włączone od 01.10.2026) | nagłówek `x-cron-token` z Vaulta, sprawdzany przed odczytem kandydatów |
| `send-digest-email`, `sync-beauty-companies` | pg_cron | nagłówek `x-cron-token` z Vaulta |
| `normalize-article-images` | pg_cron | nagłówek `x-blog-token` z Vaulta |
| `review-admin` | panel opinii | JWT + `profiles.rola = 'admin'` |
| `kalibrator` | pg_cron (zadanie `kalibracja-stawek`) — wdrożona 20.10.2026 (v1), zadanie **włączone 23.10.2026**, tryb `na_sucho` | nagłówek `x-cron-token` z Vaulta, sprawdzany przed pierwszym odczytem; `verify_jwt = false` |
| `send-offer-email` | stary `js/client.js` w udapp — w praktyce nikt | treść wyłącznie z bazy, wysyłka tylko do 30 min po wyborze |
| `div-send-email` | formularz kancelarii (rozwod.waw.pl) | **żadna** — patrz niżej |
| pozostałe trzy | — | `verify_jwt = true` |

### Funkcja wołana przez cron dostaje token z Vaulta, nie z treści zadania

Wzorzec z migracji `20260924191031_edge_cron_token.sql`: sekret
`edge_cron_token` powstaje w Vaulcie i bazy nie opuszcza, zadanie cron woła
funkcję SQL-ową (`ud_send_digest_email()`, `aura_sync_beauty_companies()`),
a ta dokłada nagłówek. Funkcja brzegowa sprawdza go przez
`edge_cron_token_matches()` **przed** pierwszym odczytem. Nową funkcję
cronową podpinaj tak samo — nie gołym `net.http_post` i nigdy z tokenem
wpisanym w treść zadania.

Do przeniesienia na ten wzorzec: oba wyzwalacze `send-confirmation-email-*`
(na `ud_clients` i `udochodu_contacts`) mają w definicji jawnym tekstem JWT
z rolą `service_role`. Z zewnątrz tego nie widać, ale główny klucz projektu
trafia do każdego zrzutu schematu — **nie commituj zrzutów schematu**.

### Turnstile: sekret z tego samego widżetu, co klucz na stronie

Do 24.09.2026 `TURNSTILE_SECRET_KEY` w projekcie nie było, a funkcje miały
`if (!secret) return true` — CAPTCHA była dekoracją i nic tego nie zgłaszało.
Teraz brak sekretu kończy się odmową 503 z telefonem i wpisem w `ud_errors`.

Sekret musi pochodzić z widżetu o kluczu `0x4AAAAAADgSxo_FfjvXKO29` (ten stoi
na stronach i w `uslugi.ts` portalu). Sekret z innego widżetu też odrzuci
fałszywy token, ale odrzuci i prawdziwych klientów — dlatego po każdej zmianie
sekretu potrzebne są dwa sprawdzenia:

1. sonda przez `net.http_post` z fałszywym tokenem i bez danych (nic nie
   zapisuje) → ma wrócić „Weryfikacja bezpieczeństwa nie powiodła się",
2. **jedno prawdziwe zgłoszenie z żywej strony** — tylko ono dowodzi, że
   sekret pasuje do widżetu.

### Co zostało otwarte świadomie

- **`div-send-email`** — formularz kancelarii: bez Turnstile, bez limitu,
  a adres odbiorcy potwierdzenia bierze z żądania, czyli rozsyła list
  z `no-reply@rozwod.waw.pl` na dowolny adres. Zamknięcie wymaga widżetu na
  stronach kancelarii, których nie ma w tym repozytorium.
- **`review-admin` w repozytorium jest starszy i słabszy od wdrożonego**
  (wspólne hasło w ciele żądania zamiast JWT + roli, inna tabela). Nie wdrażaj
  go z repo.
- **`sync-beauty-companies` od czerwca nie przenosi osób kontaktowych**:
  `crm_client_contacts` nie ma unikalnego ograniczenia na
  `(tenant_id, beauty_id)`, więc każda paczka kończy się błędem 42P10, który
  trafia tylko do logu funkcji.
- **Ta sama synchronizacja codziennie nadpisuje `crm_clients.rodo_zgoda`**
  wartością z BEAUTY — tam pole jest puste, więc wszędzie ląduje `false`.
  Zgoda wpisana ręcznie w CRM przetrwa tylko do najbliższej synchronizacji
  (9:00); trzeba ją zapisywać w BEAUTY albo wyłączyć pola RODO z upsertu.

### Wdrażanie przez MCP

Funkcja z `import … from '../_shared/logger.ts'` idzie jako dwa pliki:
`source/index.ts` i `_shared/logger.ts`, z `entrypoint_path: source/index.ts`.
Treść do wdrożenia generuj skryptem (`json.dumps`) z pliku w repo, zamiast
przepisywać — w `form-submit` stoi twarda spacja (U+00A0) w `parseAmount()`,
która przy przepisywaniu znika bez śladu.

**Nie zamieniaj takich znaków na `\u00a0` „dla bezpieczeństwa".** 20.10.2026
(`kalibrator`) zapis `\u00a0` / `\u202f` / `\u2009` jako tekst w treści
wdrożenia doszedł na produkcję jako prawdziwe znaki — droga przez MCP dekoduje
o jeden poziom więcej. Znaki wpisane wprost przeszły bez zmian, więc wdrożona
treść zgadza się z repozytorium tylko wtedy, gdy repozytorium ma je wprost.

**Po wdrożeniu porównaj treść z repozytorium (md5), i to cudzymi rękami.**
Osobny agent, który pliku w repo nie czytał, pobiera funkcję przez
`get_edge_function`, zapisuje treść przez `json.loads` i liczy md5 — kopia
robiona przez kogoś, kto zna oryginał, potrafi po cichu „poprawić" właśnie
ten błąd, którego szukamy. Tak sprawdzony `kalibrator` v1: `index.ts`
md5 `3a0a236aaac70add811cb0247983c62b`, `logger.ts`
`41dc46f97766499da5d4b07588bbf1b3` — oba równe repozytorium.

Pilnuje tego `test/funkcje-brzegowe.spec.js` — czyta źródła i sprawdza, że
bramki stoją przed pierwszym odczytem. Na wersjach sprzed 24.09 wywala się
w dziewięciu z dziesięciu testów.

---

## Modal awarii (`awaria.js`)

Gdy coś się wysypie, użytkownik dostaje modal z prośbą o telefon
(**504 400 901**) i o zgłoszenie błędu e-mailem na `info@utratadochodu.pl`.

Zasady:

- Skrypt jest **samodzielny** — własny CSS, zero zależności od Tailwinda.
  To celowe: ma działać także wtedy, gdy awaria polega na niewczytaniu CDN-a.
- Ładowany **jako pierwszy w `<head>`, bez `defer`** — inaczej nie złapie błędu
  skryptu, który wysypie się wcześniej.
- Ręcznie: `Awaria.pokaz({ kod: 'MOJ_KOD', szczegoly: err })`.
- Automatycznie: nieobsłużone błędy skryptów **z naszej domeny** (raz na
  wczytanie strony). Błędy z GTM-a, Pixela czy Turnstile'a są ignorowane —
  nie psują strony użytkownikowi, a modal tylko by straszył.
- Podpięty w: `style.js` (wniosek), `app.js` (szybki kontakt),
  `opinia.html` (opinie). Nową ścieżkę wysyłki podpinaj tak samo.
- **Portal (`apps/portal/public/awaria.js`) przemilcza kod wstrzyknięty przez
  przeglądarki w aplikacjach** (Facebook, Instagram, Chrome i Edge na iOS):
  znane nazwy (`_AutofillCallbackHandler`, `webkit.messageHandlers`…) albo błąd
  z „plikiem" = adres strony w linii 1. 25.10.2026 klient z Facebooka na iPhonie
  dostał okienko awarii przez „Can't find variable: _AutofillCallbackHandler".
  Reguła linii 1 działa, bo w pierwszej linii naszego HTML-a nie ma skryptu —
  pilnuje tego `test/awaria.spec.js` (portal).
- Test: `NODE_PATH=$(npm root -g) node tests/awaria-test.js`.

## Ikona strony (favicon)

Zakres: stary serwis w katalogu głównym. Nowy portal ma własną ikonę:
`apps/portal/public/favicon.svg`.

Master to **`favicon.svg`** — zwykły plik tekstowy, edytowalny ręcznie. Rastry są
z niego odtwarzane:

```
python3 build_favicon.py
```

Nie poprawiaj `favicon.png`, `favicon.ico` ani `apple-touch-icon.png` w edytorze
graficznym — przy następnym uruchomieniu skryptu zmiany przepadną. Popraw SVG.

| Plik | Rozmiar | Do czego |
|---|---|---|
| `favicon.svg` | wektor | główna ikona nowoczesnych przeglądarek |
| `favicon.ico` | 16 / 32 / 48 | starsze przeglądarki i automatyczne zapytanie o `/favicon.ico` |
| `favicon.png` | 32 | fallback dla `type="image/png"` |
| `apple-touch-icon.png` | 180 | ekran główny iOS, **musi być nieprzezroczysty** i bez zaokrąglonych rogów |

Linki są w `index.html`, `formularz.html` i `opinia.html`. Pozostałe 235 podstron
nie ma tagów i nie potrzebuje ich — przeglądarka sama pyta o `/favicon.ico`
w katalogu głównym i go znajduje.

Kolejność linków ma znaczenie: przeglądarka bierze **ostatni** format, który zna,
więc SVG idzie na końcu.

Test CSP liczy odpowiedzi 404, więc usunięcie któregokolwiek z tych plików
wywali `tests/csp-test.js`.

---

## `<meta charset>` musi być w pierwszym 1 KB pliku

Przeglądarka skanuje w poszukiwaniu deklaracji kodowania tylko pierwszy
1024 bajty. W `index.html` i `formularz.html` wpis wylądował za długim
skryptem Meta Pixela (bajt 1812 / 1162) i był ignorowany — polskie znaki
ratował wyłącznie nagłówek `charset=utf-8` od Cloudflare.

`thankyou.html` miał ten sam problem w wersji utajonej: deklaracja siedziała na
bajcie **1020**, czyli cztery bajty przed limitem. Dopisanie jednej linijki do
bloku gtag wypchnęłoby ją poza 1 KB. Naprawione 09.09.2026 — wszystkie trzy pliki
mają teraz `charset` na bajcie 62.

**`<meta charset="UTF-8">` ma być pierwszą linią po `<head>`.** Przy dodawaniu
czegokolwiek na początek `<head>` sprawdź, czy nie wypycha deklaracji poza 1 KB:

```
for f in index.html formularz.html thankyou.html; do
  python3 -c "import re,sys;d=open('$f','rb').read();print('$f', re.search(rb'<meta[^>]*charset',d).start())"
done
```

---

## Zgody na cookies — analityka NIE startuje przed zgodą

W starym serwisie baner zgód był atrapą i nie wolno tego powtórzyć:

- Meta Pixel, GA4 (`G-MGB0RBTCC9`) i Google Ads (`AW-18020137303`) ładowały się
  **bezwarunkowo w `<head>`**, zanim baner zdążył się wyrenderować.
- `cookie-consent.js` gatował **inną** właściwość GA4 (`G-D9XHPWP5DE`), z której
  nic innego nie korzystało.
- Baner był wpięty tylko w `index.html` i `blog.html`. W `formularz.html` —
  z ankietą medyczną — nie było go wcale, a Pixel i GA4 działały.
- Treść banera („analityka uruchamiana wyłącznie po Twojej zgodzie") była
  nieprawdziwa, na serwisie zbierającym dane o zdrowiu.

Nowy portal (`apps/portal`):

- `public/zgody.js` — ładowany **jako drugi w `<head>`, bez `defer`**, zaraz po
  `awaria.js`. Uruchomiony później oznacza, że pierwsza odsłona leci do Google,
  zanim ktokolwiek się zgodzi.
- Consent Mode v2: `gtag('consent','default', …)` ze wszystkim `denied` przed
  jakimkolwiek tagiem.
- Tryb **basic** — przed zgodą nie leci żadne żądanie do Google ani Meta.
  Przełącznik: stała `TRYB` w `zgody.js`. Zmiana na `advanced` daje modelowanie
  konwersji w Ads kosztem odsłony wysyłanej do Google od każdego odwiedzającego.
- Zgoda granularna: analityka i marketing osobno.
- **Odrzucenie musi być jednym kliknięciem, o tym samym ciężarze wizualnym co
  akceptacja.** Brak tego jest najczęstszym powodem kar za bannery cookie.
- Pixel nie startuje na ścieżkach z `TAGI.bezPixela` (`/wniosek/`,
  `/podziekowanie/`) nawet przy zgodzie na marketing — Meta zabrania danych
  wrażliwych, a sam adres strony z ankietą medyczną już nim jest.
- Konwersje wysyłaj przez `window.UDCookies.konwersja(etykieta)`, nigdy przez
  gołe `gtag('event','conversion', …)` — ta pierwsza sama sprawdza zgodę.

Test: `npx playwright test test/zgody.spec.js`. Sprawdza ruch sieciowy, a nie
obecność banera — atrapa przechodzi każdy test oparty na DOM-ie.

Do zamknięcia po stronie klienta: druga właściwość GA4 (`G-D9XHPWP5DE`) —
inaczej historia ruchu zostaje rozbita na dwie niepełne właściwości.

### Cloudflare Zaraz — GA4 WYŁĄCZONY 23.11.2026, nie włączaj z powrotem

Strefa `utratadochodu.pl` miała w Zaraz narzędzie „Google Analytics 4”
(`G-MGB0RBTCC9`, ta sama właściwość co portal) **bez modułu zgody**: Cloudflare
wstrzykiwał `/cdn-cgi/zaraz/s.js` do każdej strony, stawiał ciasteczka
`cf_zaraz_client`, `cfz_google-analytics_v4` i `cfzs_google-analytics_v4`
i liczył odsłony w GA4 po stronie serwera — **zanim ktokolwiek kliknął
w baner**, obok całego Consent Mode z `zgody.js`. Osobom ze zgodą odsłony
liczyły się dwa razy (Zaraz + `gtag`). Testy portalu tego nie widziały: Zaraz
dokłada skrypt na krawędzi, nie w buildzie. Znalezione 21.11.2026 przy
sprawdzaniu źródła leada na żywej stronie, wyłączone 23.11.2026 decyzją
właściciela („wyłącz ten ZARAZ G4”) — `tools.<id>.enabled = false` przez API
(konektor Cloudflare; token środowiska `CF_API` Zaraz nie czyta). Narzędzie
zostało w konfiguracji, wyłączone; bez włączonych narzędzi Zaraz nie wstrzykuje
niczego. Po wyłączeniu: przed zgodą zero żądań do Google i zero ciasteczek poza
`cf_clearance`, po „Akceptuję wszystkie” — `gtag/js?id=G-MGB0RBTCC9` z portalu.
**Liczba odsłon w GA4 spadnie** (koniec liczenia bez zgody i podwójnego
liczenia) — to poprawne. Sprawdzasz Chromium z nagłówkami przeglądarki
(goły `curl` nie dostaje wstrzykniętych skryptów strefy): po wejściu na `/`
nie ma `window.zaraz` ani ciasteczek `cfz_*`.

### Konwersja Ads liczy WNIOSKI, nie odsłony podziękowania

Stary `thankyou.html` miał w treści goły strzał:

```js
gtag('event', 'conversion', {'send_to': 'AW-18020137303/_uZeCOTG_KwcENfy1ZBD'});
```

Bez `transaction_id` i bez żadnego warunku, więc konwersję liczyło **każde
wczytanie strony**: odświeżenie, powrót przyciskiem wstecz, adres wklejony
z zakładki. Liczba w Ads znaczyła „tyle razy ktoś zobaczył tę stronę" i nie
dało się odczytać, o ile jest zawyżona.

Nowy portal ma trzy zabezpieczenia i **każde jest potrzebne**:

1. **Zgoda.** Zdarzenie idzie przez `UDCookies.konwersja()`, więc leci wyłącznie
   przy zgodzie na marketing.
2. **Znacznik wniosku.** Kreator zapisuje do `sessionStorage` klucz
   `ud:wniosek` (UUID) tuż przed przekierowaniem, a `/podziekowanie/` **bez
   tego znacznika nie zgłasza nic**. To wycina odsłony bez złożonego wniosku.
3. **`transaction_id`.** Znacznik idzie w zdarzeniu jako klucz deduplikacji —
   odświeżenie strony i zgoda udzielona dopiero na niej dają Ads **tę samą**
   konwersję.

**Znacznika nie kasuj po wysłaniu zdarzenia.** Klient, który zgodzi się na
cookies dopiero na stronie podziękowania, musi zostać policzony; przed
podwójnym liczeniem broni `transaction_id`, nie skasowanie klucza. Znacznik
znika razem z sesją karty.

Etykieta `konwersjaWniosek` w `analityka.ts` należy do akcji **„Przesłanie
formularza kontaktowego"** (kategoria `SUBMIT_LEAD_FORM`) — sprawdzone przez
`tag_snippets` w Ads. Nazwa akcji kłamie: liczy złożone wnioski, nie formularze
kontaktowe. Szybki kontakt nie zgłasza konwersji w ogóle, ani w starym
serwisie, ani w nowym.

W koncie Ads licytowalne są tylko dwie kategorie: `SUBMIT_LEAD_FORM`
i `PHONE_CALL_LEAD`. `REQUEST_QUOTE` i `ENGAGEMENT` mają `biddable: false`,
więc nic z importów GA4 nie steruje stawkami — to dlatego zamknięcie drugiej
właściwości jest bezpieczne. Sprawdzić to potrafi `narzedzia/ads-konwersje-ga4.js`.

**Po przepięciu domeny liczba konwersji spadnie i to jest poprawne** — stary
baner zgód był atrapą i tagi startowały bezwarunkowo.

Pilnują tego trzy testy w `test/zgody.spec.js` (zgoda, brak znacznika,
odświeżenie) i scenariusz C2 w bramie obciążeniowej, który przechodzi kreator
do końca i sprawdza, że znacznik faktycznie się zapisał. Bez C2 mielibyśmy
awarię niewidoczną: formularz działa, baza się zapełnia, a kampania wygląda,
jakby nie sprzedawała.

---

## Markdown dla agentów — negocjacja nagłówkiem Accept

Każda z 227 podstron ma bliźniaczy plik `.md` z tą samą treścią bez nawigacji,
stopki, skryptów i wysp Svelte. Podstrona zawodu schodzi z 38 kB HTML-a do
5,8 kB tekstu; cały serwis z 8,0 MB do 1,1 MB.

Dwie drogi do tego samego:

| Sposób | Adres | Kiedy |
|---|---|---|
| Nagłówek `Accept: text/markdown` | adres strony | agent negocjuje treść |
| Adres wprost | `/<slug>/index.md` | gdy negocjacja jest niewygodna |

Odpowiedź w Markdownie niesie `Content-Type: text/markdown; charset=utf-8`,
`Vary: Accept` i `x-markdown-tokens` z liczbą tokenów (kodowanie o200k_base).

### Trzy pliki, każdy z inną robotą

| Plik | Co robi |
|---|---|
| `integracje/markdown.mjs` | po buildzie konwertuje `<main id="tresc">` na `index.md` i liczy tokeny do `tokeny-markdown.json` |
| `functions/_middleware.js` | czyta Accept i podaje wariant, który klient chce bardziej |
| `public/_routes.json` | wyłącza zasoby statyczne spod funkcji, żeby nie wołać workera po każdy plik |

Konwersja idzie z **gotowego HTML-a, nie z osobnych szablonów**. Ręcznie pisany
wariant markdownowy rozjechałby się przy pierwszej edycji, której ktoś nie
powtórzy w dwóch miejscach.

To nie zastępuje `llms.txt`: tamten plik jest indeksem i streszczeniem serwisu
w formacie llmstxt.org, ten — wierną kopią jednej podstrony.

### Rzeczy, o które łatwo się potknąć

- **`Accept: */*` ma dostać HTML.** Markdown wychodzi tylko wtedy, gdy klient
  chce go *bardziej* niż HTML-a — porównujemy wagi `q`, a przy remisie wygrywa
  typ wymieniony imiennie. Naiwne „czy nagłówek zawiera markdown" wysłałoby
  Markdown przeglądarce, bo jej Accept kończy się typem zbiorczym.
- **Kropka `·` w `<span aria-hidden="true">` zostaje w `.md` tekstem** — inaczej
  linia wpisu sklejała się w „26 października 20267 min czytaniaZUS".
- **Obrazek z `alt=""` do `.md` nie idzie** (`DO_USUNIECIA` w
  `integracje/markdown.mjs`). Ozdoba nic agentowi nie mówi, a ikona przy
  punkcie listy dawała `1. ![](…)` i wypychała treść punktu poza listę.
  Obrazek z opisem (infografika) zostaje.
- **Brak pliku `.md` nie daje 404.** Warstwa zasobów Pages podaje wtedy stronę
  główną ze statusem 200. Samo `response.ok` tego nie odsiewa, więc middleware
  sprawdza typ MIME odpowiedzi — inaczej agent dostaje HTML opisany jako
  `text/markdown`. Sprawdzone na wranglerze, nie zgadnięte.
- **`Vary: Accept` musi być na KAŻDEJ odpowiedzi HTML**, nie tylko na
  wynegocjowanej — inaczej bufor pośredni poda przeglądarce zapisany wcześniej
  Markdown.
- **Pliki `.md` mają `X-Robots-Tag: noindex`**, bo pod adresem strony stoi ta
  sama treść. Wynegocjowana odpowiedź tego nagłówka **nie** dziedziczy —
  przeszedłby wtedy na adres, pod którym indeksowana jest wersja HTML.
- **Middleware odpala się przy każdym żądaniu strony.** Statyki są wyłączone
  w `_routes.json`, ale każda odsłona HTML to jedno wywołanie funkcji.
- **`llms.txt` to Markdown, mimo rozszerzenia `.txt`.** Format llmstxt.org
  narzuca nazwę pliku, ale treść to nagłówki, listy i odnośniki. Warstwa
  zasobów Pages przypisuje typ po rozszerzeniu i wysyłała `text/plain`.
  Deklaracja `Content-Type` w `src/pages/llms.txt.ts` tego **nie ratuje**:
  build jest statyczny, endpoint jest prerenderowany do pliku na dysku
  i nagłówki ustawione w jego `Response` nigdy nie wychodzą. Typ stawia
  middleware dla każdej ścieżki kończącej się na `/llms.txt`, a `/llms.txt`
  został **wypisany z `_routes.json`** — inaczej korzeniowy plik omijałby
  funkcję i jako jedyny zostawałby przy `text/plain`. `_headers` tu nie
  wystarczy, bo nie dotyczy odpowiedzi generowanych przez funkcje, a pliki
  zawodów przez funkcję przechodzą.

Cloudflare ma to samo jako przełącznik na poziomie strefy („Markdown for
Agents") — konwertuje HTML w locie. Robimy to u siebie, bo konwersja z builda
widzi semantyczny HTML zamiast wyniku po CSS-ie i wchodzi do repozytorium razem
z testami. Włączenie przełącznika obok niczego nie psuje.

Pilnuje tego `test/markdown.spec.js` — piętnaście testów, wołających `onRequest`
wprost, bo serwer testowy podaje statyki i nie uruchamia funkcji brzegowych.
Najważniejszy jest ten porównujący `<h1>` ze strony z treścią pliku `.md`:
gdyby konwersja przestała łapać treść, pliki zostałyby z samą nawigacją
i nikt by tego nie zauważył.

### Dokumenty OWU pod stałym adresem `/owu/<slug>.pdf`

Pliki leżą w prywatnym kubełku `ud-owu`, ale wychodzą spod stałego adresu
na naszej domenie. Funkcja `functions/owu/[plik].js` **strumieniuje** plik
z kubełka kluczem serwisowym.

**Strumieniuje, nie przekierowuje — i to jest sedno.** Wcześniej
`/pobierz/<id>` przekierowywał na adres podpisany na 300 sekund. Człowiekowi
to wystarcza, robotowi nie: zaindeksować treść PDF-a można tylko pod adresem,
który będzie żył jutro. Przekierowanie ma jeszcze drugą wadę — oddaje adres
końcowy domenie `supabase.co`, więc do indeksu trafia cudzy host z naszą
treścią. Warunki ubezpieczenia to najbardziej merytoryczna rzecz, jaką serwis
ma; były niewidoczne dla wyszukiwarek i modeli językowych.

**Slug bierze się z TYTUŁU, nie z symbolu.** Symbol niesie numer wersji
(`LW044/AD_D_TTD_PTD/PL/5`), więc adres umierałby przy każdej nowej wersji
razem z zaindeksowanym odnośnikiem. Tytuł zostaje ten sam, więc
`/owu/leadenhall-utrata-dochodu.pdf` zawsze podaje warunki **obowiązujące** —
i o to w publicznej bibliotece chodzi. Numer wersji stoi na stronie i w samym
dokumencie.

Skutek uboczny jest pożądany: gdyby w bibliotece zostały aktywne dwie wersje
tego samego OWU, dwa wiersze dałyby ten sam adres, a generator mapy
(`src/pages/owu-adresy.json.ts`) **wywala build** z nazwami obu. To jest
ta pomyłka, którą trzeba złapać przed wdrożeniem.

Trzy rzeczy, których nie upraszczaj:

- **Dwa zapytania, nie jedno.** Mapa slug → id pochodzi z builda, ale `active`
  sprawdzamy na żywo w bazie. Gdyby aktywność brać z mapy, wycofane OWU byłoby
  serwowane aż do następnego wdrożenia portalu.
- **Bufor liczy się w minutach** (`s-maxage=600`), nie w godzinach. Dłuższy
  oszczędziłby wywołań, ale wycofany dokument wisiałby pod publicznym adresem
  tyle, ile trwa wpis w buforze — a to dokument, na który klient się powołuje.
- **`Content-Disposition: inline`**, nie `attachment`. Plik ma się otworzyć,
  a nie spaść na dysk; nazwa idzie w dwóch zapisach (ASCII + RFC 5987), bo
  w nazwach CEU są polskie znaki i spacje.

`/pobierz/<id>` został jako **301** na nowy adres — siedzi w cudzych zakładkach
i w wysłanych e-mailach. 301, nie 302: wartość starego adresu ma przejść na
nowy, a nie żyć obok.

**Do mapy sitemap tych plików nie dodajemy.** Strona `/dokumenty/` jest
zaindeksowana i linkuje do wszystkich trzynastu z opisowym tekstem odnośnika —
to wystarczająca ścieżka odkrycia, a wpis w mapie zestarzałby się przy zmianie
tytułu i zostawił w niej adres dający 404. `robots.txt` niczego tu nie blokuje.

Pilnuje tego `test/owu.spec.js` — jedenaście testów z podstawionym `fetch`,
bez ruchu sieciowego. Najważniejsze: że odpowiedź ma status 200 i typ
`application/pdf`, a nie przekierowanie, i że zapytanie do bazy niesie filtr
`active=is.true`.

### Nagłówek Link — co wskazujemy, czego nie

Każda odpowiedź HTML niesie `Link` (RFC 8288) z zasobami maszynowymi serwisu:
`describedby` na `llms.txt`, `alternate` na kanał RSS i na wariant markdownowy
tej podstrony, `privacy-policy`, `terms-of-service`, `author`. Lista siedzi
w stałej `ZASOBY` w `functions/_middleware.js`.

**Nie ma tam `api-catalog`, `service-desc` ani `service-doc` i nie mają wrócić.**
Serwis nie wystawia publicznego API. Odnośnik do katalogu, którego nie ma,
kosztuje agenta jedno żądanie i kończy się błędem zamiast odpowiedzią — jest
więc gorszy niż jego brak. Skanery zgodności lubią te trzy relacje, ale
wpisanie ich na sucho oznaczałoby, że dokument opisuje interfejs nieistniejący.
Gdyby kiedyś powstało prawdziwe API, katalog RFC 9727 i te relacje mają sens —
wcześniej nie. Test na to jest.

Mapy strony w nagłówku nie ma, bo deklaruje ją `robots.txt` — ten mechanizm
rozumie każdy robot i nie ma powodu mówić tego samego dwa razy.

---

### IndexNow — zgłoszenia z builda produkcyjnego (od 08.11.2026)

Bing Webmaster Tools zgłaszał „Protokół IndexNow nie został wdrożony" —
o nowym wpisie dowiadywał się z mapy strony, kiedy sam do niej zajrzał.
Teraz robi to integracja `ud:indexnow` (`integracje/indexnow.mjs`), na końcu
builda, po sitemap i `ud:markdown`:

1. Zapisuje `dist/indexnow.json`: dla każdego adresu z mapy strony SHA-256
   jego pliku `.md`. **Skrót z `.md`, nie z HTML-a** — HTML ma nazwy plików
   z `/_astro/`, więc każda zmiana CSS-u zmieniałaby skrót wszystkich stron
   i każde wdrożenie zgłaszałoby cały serwis. Dwa buildy tego samego kodu
   dają identyczny manifest (sprawdzone).
2. **Tylko build produkcyjny** (`CF_PAGES=1` i `CF_PAGES_BRANCH` =
   `GALAZ_PRODUKCYJNA`) pobiera `https://utratadochodu.pl/indexnow.json` —
   manifest wdrożenia, które ten build zastąpi — i wysyła do
   `api.indexnow.org` adresy nowe, zmienione i usunięte. Zmiana gałęzi
   produkcyjnej w Pages = zmiana tej stałej, inaczej zgłoszenia po cichu
   ustaną.
3. 404 na manifeście = pierwsze wdrożenie, zgłaszamy wszystko. **Każda inna
   niepewność (5xx, sieć, zepsuty plik) = nic nie zgłaszamy** — zgłaszanie
   całego serwisu przy każdej awarii uczyłoby Binga ignorować zgłoszenia.
   Pusta mapa strony też nic nie zgłasza (to awaria builda, nie usunięcie).
4. **Nic nie przerywa builda.** Wynik leży w polu `zgloszenie` manifestu na
   żywej stronie: `curl -s https://utratadochodu.pl/indexnow.json | jq
   .zgloszenie` (`zgloszono` + `status` 200/202, `bez-zmian`, `pominiete`
   z powodem, `odmowa`). API Pages, a więc i logu builda, stąd nie widać.
5. **Porażka nie przepada.** Różnica liczy się względem pola `zgloszone`
   (skróty z ostatniego UDANEGO zgłoszenia; manifest z wersji 1 — `strony`).
   Po odmowie albo braku odpowiedzi manifest niesie stare `zgloszone` dalej,
   więc następne wdrożenie zgłasza te same adresy jeszcze raz. Do 10.11.2026
   tak nie było: build `bfb2168` dostał od `api.indexnow.org` „brak
   odpowiedzi" po 10 s i 16 adresów przepadło. Dlatego też limit 20 s
   i zapasowy punkt: przy braku odpowiedzi albo 5xx zgłoszenie idzie do
   `www.bing.com/indexnow` (`punkt` w manifeście mówi, który przyjął); 4xx
   nie idzie drugi raz, bo drugi punkt sprawdza ten sam klucz. Przepada tylko
   to, co zmieniło się we wdrożeniu, przy którym nie dało się odczytać
   manifestu z żywej strony.

Ręczne zgłoszenie przez bazę (z sandboksa IndexNow jest zablokowany):
`net.http_post(url := 'https://api.indexnow.org/indexnow', body := jsonb_build_object('host', 'utratadochodu.pl', 'key', <KLUCZ>, 'keyLocation', …, 'urlList', …), headers := '{"Content-Type": "application/json"}', timeout_milliseconds := 30000)`
— nagłówek dokładnie `application/json`, z `charset` pg_net odmawia.
10.11.2026 tak poszło całe 235 adresów: HTTP 200, klucz przyjęty.

Klucz (`KLUCZ` w integracji) leży w `public/<klucz>.txt` — sam klucz, bez
nowej linii; nie jest sekretem, protokół każe go wystawić. Plik klucza
i manifest są wypisane z `_routes.json`. Wymiana klucza: nowa stała, nowy
plik, stary plik usunąć, nowy wpis w `_routes.json` (test pilnuje jednego
pliku klucza).

Zgłoszenie idzie kilkadziesiąt sekund **przed** tym, jak wdrożenie zacznie
odpowiadać — Bing nie pobiera stron w tej samej minucie. `api.indexnow.org`
i `www.bing.com` są z sandboksa zablokowane (proxy), więc ręcznego zgłoszenia
stąd nie wyślesz; w razie potrzeby przez `net.http_post` w bazie albo
`submit_indexnow_urls` konektora OpenSEO. **Crawler Hints w Cloudflare tego
nie zastąpi**: zgłasza zmiany po `MISS` w buforze, a nasze strony HTML idą
przez funkcję (`DYNAMIC`). Google IndexNow nie czyta.

Pilnuje tego `test/indexnow.spec.js` (plik klucza, `_routes.json`, manifest
z builda, cały przebieg na podstawionej sieci: podgląd bez sieci, pierwsze
wdrożenie, różnica, awarie, odmowa IndexNow, zapasowy punkt, ponowienie
przy kolejnym wdrożeniu, hook bez wyjątku).

### `/kup-online` — link sprzedażowy Leadenhall z licznikiem (od 11.11.2026)

Klient, który woli kupić sam, przez internet, idzie na stronę sprzedaży
Leadenhall z naszym kodem pośrednika — Leadenhall przypisuje nam polisę po
`employeeCode` w adresie (potwierdzone przez właściciela). Leadenhall
raportuje sprzedaż, nie wejścia, więc ruch liczymy sami:
`https://utratadochodu.pl/kup-online?z=<miejsce>` (`functions/kup-online/[[reszta]].js`)
odpowiada 302 na `CEL` i w tle zapisuje kliknięcie w `ud_klikniecia`
(migracja `20261111101126_klikniecia.sql`, wdrożona przez MCP 11.11.2026).

- **Link Leadenhall wychodzi bez zmian** — `?z=` ani UTM-y do niego nie
  przechodzą. Ich strona (Webflow, `utratadochodu.leadenhall.com`) czyta kod
  z adresu i zapisuje go w `localStorage` („URL → localStorage → domyślny”,
  sprawdzone przez `net.http_get` 11.11.2026). Nowy link = nowa stała `CEL`.
- **W bazie: czas, cel, źródło** — a od migracji `20261120100000` także
  `platne` (wejście z reklamy) i nazwa kampanii (`utm_campaign`,
  `gad_campaignid`), patrz „Źródło leada" niżej; od etapu 1b (migracja
  `…_klikniecia_wejscie_odsylacz`) także strona wejścia, sam host odsyłacza
  i `utm_source` — wyłącznie z parametrów adresu, **nigdy z nagłówka
  `Referer` żądania**. Bez IP, User-Agenta,
  ciasteczek i identyfikatora kliknięcia, więc licznik nie potrzebuje zgody
  i liczy wszystkich. Źródło z `?z=` przechodzi
  białą listę `^[a-z0-9-]{1,32}$` (inne → `inne`, brak → `bezposrednio`);
  ta sama reguła stoi w CHECK tabeli. RLS bez polityk, tylko `service_role`.
- **Nie liczą się:** HEAD, prefetch (`Sec-Purpose`/`Purpose`, a od
  11.11.2026 także `X-Purpose: preview` — aplikacja Facebooka na Androidzie
  pobiera stronę, gdy post tylko pojawi się na ekranie), roboty,
  podglądy linków (WhatsApp, Messenger, Slack pobierają adres przy samym
  wklejeniu), pusty User-Agent i wejścia na `*.pages.dev`. Liczby
  z Facebooka mogą być więc zaniżone: stuknięcie podane z pobranej
  wcześniej kopii do nas nie dochodzi.
- **Link na Facebooku — przed pierwszym postem test.** Robot Facebooka
  idzie za naszym 302 i czyta `<link rel="canonical">` Leadenhall
  (`og:url` tam nie ma), więc karta posta (tytuł, zdjęcie, domena) i liczniki
  udostępnień będą z ich `/info/?employeeCode=trcVyBxTrw`. Dokąd prowadzi
  stuknięcie w kartę, Meta nie dokumentuje: badanie NDSS 2020 widziało adres
  wklejony, starsze relacje — canonical (przegląd 11.11.2026, dziewięciu
  agentów, bez rozstrzygnięcia). Test: Sharing Debugger („Canonical URL”,
  „Redirect Path”) i post „Tylko ja” — w `l.facebook.com/l.php?u=…` ma stać
  `kup-online` albo `CVRZSKkHi7`, nie `trcVyBxTrw`. Adres zostaw w treści
  posta (zwykły link w tekście prowadzi tam, gdzie wpisano). **Nie podawaj
  robotowi Facebooka innej strony niż ludziom** (200 z naszym `og:url`,
  302 dla reszty): karta z naszą domeną i automatyczne przejście na
  leadenhall.com to u Mety „zwodnicze przekierowanie”, przy reklamie grozi
  blokadą konta. Pewna droga to zwykła strona na naszej domenie, ta sama dla
  wszystkich, z przyciskiem do `/kup-online`.
- **Przycisk „Udostępnij” w Safari na iOS i Chrome na Androidzie wysyła
  canonical**, czyli adres z `trcVyBxTrw` — klient, który na ich stronie
  udostępni ją dalej, wysyła kod domowy Leadenhall. Naprawić to może tylko
  Leadenhall: canonical z kodem z adresu. Sam canonical bez kodu nie
  wystarczy — nowy odwiedzający bez kodu dostaje kod domowy z ich skryptu;
  chroniłby tylko kod zapamiętany wcześniej w tej przeglądarce.
- **Przekierowanie nie czeka na bazę** (`waitUntil`) i ma `no-store` — wpis
  w buforze albo zapamiętane przekierowanie omijałyby licznik. Nieudany zapis
  idzie do `ud_errors` (źródło `kup-online`); licznik, który po cichu stoi,
  wygląda jak brak zainteresowania. Bez `SUPABASE_SERVICE_ROLE_KEY`
  przekierowanie działa, tylko nic się nie liczy.
- **Nie w ramce.** Leadenhall ramek nie zabrania (brak `X-Frame-Options`
  i CSP), ale kod pośrednika siedzi w `localStorage`, a w ramce z cudzej
  domeny przeglądarki trzymają go osobno od zwykłej wizyty u Leadenhall —
  klient, który wróci do nich wprost (mail, inna karta, telefon), mógłby
  przyjść bez naszego kodu. Do tego ankieta zdrowotna i płatność pod naszym
  adresem.
- **Do wiedzy przy tekstach:** online Leadenhall sprzedaje LW050 TTD UNIPRO
  i LW051 MULTIPRO (OWU na tej stronie), nie LW044 z naszych ofert —
  **wyłącznie okresową niezdolność do pracy** (TTD w nazwach plików OWU;
  potwierdzenie właściciela 12.11.2026). Trwałej niezdolności i NW online nie
  ma — te są tylko w ofercie po wniosku. Przy linku na naszej stronie:
  Leadenhall to coverholder Lloyd's (`firma.ts`), nie ubezpieczyciel.
- **`utratadochodu.leadenhall.com` to WŁASNY serwis sprzedaży Leadenhall**
  (nazwa produktu w subdomenie, nie strona zrobiona pod nas). Kod
  `trcVyBxTrw` z ich `<link rel="canonical">` to ich kod domowy
  (`DEFAULT_EMPLOYEE_CODE_PROD`, w EIS pracownik Leadenhall z tagiem
  `LH_INTERNAL`) — wpisywany każdemu, kto przyjdzie bez kodu; sprawdzone
  11.11.2026 przez `net.http_get` na
  `/iau_live/bts/api/employee-code/<kod>/employee`. Nasz `CVRZSKkHi7` to
  Aura Expert bez tagów, więc klient z naszego linku trafia do ich
  „przestrzeni partnera" (`/partner`). Przypisanie to ostatni kod z adresu:
  adres z `trcVyBxTrw` (udostępnienie strony — serwisy społecznościowe biorą
  canonical) nadpisuje nasz kod w `localStorage`; adres bez kodu go zostawia.
  Inna przeglądarka albo telefon zaczynają bez naszego kodu.

**Ramka „Zakup online” na `/wniosek/` (wariant A, decyzja właściciela
12.11.2026) — przełącznik `KUP_ONLINE_NA_STRONIE` w `src/lib/kupOnline.ts`,
WŁĄCZONY 12.11.2026 decyzją właściciela („włącz”); tekst ramki
zaakceptował prawnik tego samego dnia (potwierdzenie właściciela)**.
Wyłączenie = `false`, build, testy, brama, push. **Każda zmiana tekstu
(`KUP_ONLINE`) wymaga ponownej akceptacji prawnika** — tak jak klauzula
i polityka prywatności. Tekst, etykieta i adres (`?z=wniosek`) stoją
w jednym pliku; nazwa Leadenhall z `firma.ts`.

- **Statyczna ramka w bocznej kolumnie, POZA kreatorem** — nie w kroku
  kontakt i nie „dopiero po e-mailu i telefonie”. Bez zaznaczonej zgody
  kontakt ze szkicu i tak nie jest zapisywany (ok. 45% szkiców), więc bramka
  nie dawała leada, tylko przeszkodę; zgoda nie może odblokowywać linku
  (RODO art. 7 ust. 4); kreator to ścieżka, którą wpływają pieniądze.
  Przegląd z 11.11.2026: trzy niezależne oceny (sprzedaż, prawo, technika)
  i sceptyk.
- **Na telefonie kolumna stoi pod kreatorem** (za przyciskiem „Dalej” kroku
  kontakt), na komputerze — w kolumnie obok kreatora, widoczna u góry każdego
  kroku (kolumna nie jest przyklejona; przy przewijaniu długiego kroku znika,
  „Dalej” przewija z powrotem do góry). Tak ma być: najpierw wniosek, link
  jest wyjściem dla kogoś, kto i tak by odszedł.
- **Przypomnień nie wyciszamy** i nie oznaczamy szkicu „poszedł do
  Leadenhall” (kolumna z datą przy e-mailu to nowe dane osobowe i nowa
  klauzula). Osoba ze zgodą, którą Leadenhall odrzuci (np. na ankiecie
  zdrowotnej), wraca do nas tylko przez przypomnienie i „Niedokończone” —
  zgoda v1-2026-10 to obejmuje.
- **Nowa karta** (`target="_blank"`, w nazwie odnośnika dla czytnika ekranu
  „otworzy się w nowej karcie”). Tekst nie obiecuje, że wniosek zostanie
  otwarty: przeglądarki wbudowane w aplikacje (Facebook, Instagram) ładują
  link w tym samym widoku, a stan kreatora żyje tylko w pamięci.
- **Przy linku agenta (`?agent=`) ramki nie ma** — usuwa ją wbudowany skrypt
  zaraz za nią (nic nie zapisuje w urządzeniu, działa przed malowaniem).
  Klient agenta, który kupiłby online, poszedłby na kod firmy.
- **Zakres stoi na wierzchu ramki** (prośba właściciela z 12.11.2026):
  „✓ Online: tylko okresowa niezdolność do pracy (miesięczne świadczenie)”
  i „✗ Tylko w ofercie po wniosku: trwała niezdolność do pracy, śmierć /
  inwalidztwo w wyniku nieszczęśliwego wypadku”. Nazwy ryzyk idą z `RYZYKA`
  w `@ud/wniosek` — te same co w kreatorze.
- **Tekst: „ich warunki mogą się różnić”, nie „to inne warunki”** — LW050
  („Beauty”) bywa też w naszych polisach. `asystent/instrukcja.md` mówi
  ostrzej („nie te same warianty”) i nie mówi, że online jest tylko okresowa
  niezdolność; do wyrównania przy następnej zmianie instrukcji (wymaga
  ponownych testów asystentki).
- Przy `false` HTML jest jak przed zmianą (komentarz w szablonie stoi
  w wyrażeniu `{/* */}`, nie trafia do strony), ale cztery klasy ramki
  zostają w CSS (Tailwind skanuje źródło) — plik CSS ma nowy skrót.
- Ramka trafia też do `/wniosek/index.md` (część `<main>`).

Pilnuje tego `test/kup-online.spec.js`: kreator nie ma linku na żadnym kroku
(źródła `Wniosek.svelte`, `packages/wniosek/src` i bundel — SSR pokazuje tylko
krok kontakt); przy `false` linku ani śladu ramki nie ma w HTML-u; przy `true`
jedna ramka w `<aside>`, `target="_blank"` z `noopener nofollow`, Leadenhall
jako coverholder, a w przeglądarce — obok kreatora przy 1440 px, pod „Dalej”
przy 390 px, bez poziomego przewijania i bez ramki przy `?agent=` (ten test
jest pomijany, gdy przełącznik jest wyłączony).

**W panelu (od v.0.75):** Niedokończone → „Kup online u Leadenhall —
kliknięcia", pod lejkiem: tydzień × miejsce z ostatnich 12 tygodni, sześć
najczęstszych miejsc, reszta w „pozostałe" (`?z=` wpisuje każdy, kto ma
link). **Zwija baza, nie przeglądarka** (v.0.76): `ud_klikniecia_tabela(p_od,
p_miejsc)` (migracja `20261111130946`) oddaje najwyżej 12 × 7 wierszy
z widoku `ud_klikniecia_tydzien` (`20261111130054`) — w v.0.75 zwijał panel
PO limicie 1000 wierszy PostgREST, więc zalew różnych `?z=` wypchnąłby
prawdziwe tygodnie (przegląd z 11.11.2026). Obie rzeczy `security_invoker`,
tylko `service_role`. Rachunek w `src/lib/klikniecia.js`, test
`pnpm test:klikniecia`. Błąd tego zapytania pokazuje się w samej tabeli —
nie zasłania listy osób do kontaktu. **Nie oznaczaj linków `?z=inne` ani
`?z=bezposrednio`** — tak funkcja portalu zapisuje `?z=` nieczytelne i brak
`?z=`, więc w tabeli to się zleje.

**Od v.0.80 komórka ma też „w tym z reklamy"** (kolumny `z_reklamy`
i `zmierzonych` z widoku i z `ud_klikniecia_tabela`, migracja
`20261120100000`). „—" = tydzień sprzed pomiaru (`platne` NULL — kliknięć
sprzed 20.11.2026 nikt nie sprawdzał pod kątem reklamy, więc to nie jest
zero), „≥ N" = tydzień zmierzony w części. Panel bez tej migracji (cztery
kolumny wyniku) tej części po prostu nie pokazuje. „Z reklamy" liczy się tą
samą regułą co „Google Ads" w Statystykach — patrz „Źródło leada".

**API Leadenhall, które woła ich strona (11.11.2026), i nic więcej:**
`GET /iau_live/bts/api/employee-code/<kod>/employee` — publicznie, bez
logowania: imię, nazwisko, e-mail, telefon, nazwa agencji i tagi pośrednika
(stąd ich stopka); `POST /iau_live/b2c/api/tracking/PA-MISC-B2C/events/<zdarzenie>`
— ich własny pomiar (`landing-page`, `page`, `industry-seen`,
`industry-confirmed`, z `employeeCode`), z przeglądarki tylko zapis. Raport
wejść i wybranych zawodów dla naszego kodu może dać tylko Leadenhall.
Innych adresów ich API nie sprawdzamy — to cudzy system.

Wejścia tygodniowo z podziałem na miejsca:

```sql
select date_trunc('week', czas at time zone 'Europe/Warsaw')::date as tydzien,
       zrodlo, count(*)
from public.ud_klikniecia where cel = 'leadenhall'
group by 1, 2 order by 1 desc, 3 desc;
```

Pilnuje tego `test/kup-online.spec.js` (link bez zmian, `no-store`
i `noindex`, zapis celu, źródła i — bez identyfikatora kliknięcia — znacznika
reklamy z kampanią, biała lista źródła zgodna z CHECK, czego nie liczymy,
awaria bazy → `ud_errors`, baza bez nowych kolumn → zapis samym celem
i źródłem, przekierowanie nie czeka na bazę, middleware przepuszcza 302).

## Źródło leada — parametry w adresie, nie w urządzeniu (etap 1 od 20.11.2026, etap 1b od 09.12.2026)

Pytanie właściciela: ile wniosków, sprzedanych polis i składek przyszło
z Google Ads. Kampania kieruje na stronę główną z UTM-ami, Google dokleja
`gclid` (czasem `gbraid`/`wbraid`) i `gad_*` — i do 20.11.2026 wszystko to
ginęło przy pierwszym kliknięciu w odnośnik. Teraz każdy nowy wniosek z
parametrami kampanii ma `ud_clients.form_data.zrodlo`, a panel go pokazuje.
**Etap 1 niczego nie wysyła do Google Ads ani GA4.**

**Stan na 26.11.2026: WDROŻONE w całości.** Portal i panel v.0.80 — push
`79f4cad` 21.11.2026 po „wypychaj"; migracje — 26.11.2026, wklejone przez
właściciela w SQL Editor (MCP poprosił o potwierdzenie, bo pierwsza ma
`DROP FUNCTION`, i nikt nie odpowiedział), wersje `20261120100000`
i `20261120110000` odnotowane w `schema_migrations` ręcznie, pliki w repo
noszą te same nazwy. Sprawdzone na produkcji: trzy nowe kolumny
`ud_klikniecia` (`platne` bez wartości domyślnej, NULL dozwolony) z dwoma
CHECK-ami, widok z `z_reklamy` i `zmierzonych` (`security_invoker`),
`ud_klikniecia_tabela` z sześcioma kolumnami wyniku; treść obu funkcji =
repozytorium (md5 `e6b84d0d…` i `226a00f7…`), wykonanie tylko
`service_role`. Kolejność odwrotna zadziałała jak zaplanowano: przez 21–26.11
`/kup-online` zapisał 4 kliknięcia samym celem i źródłem (`platne` NULL,
w panelu „—"), zero wpisów w `ud_errors`. Pierwszy wniosek ze źródłem przyszedł
z ChatGPT (`utm_source=chatgpt.com` — ChatGPT sam dokleja ten parametr do
podawanych linków), więc w Statystykach to „Inne: chatgpt.com". Na żywej
stronie: parametry jadą w adresie przez kalkulator do wniosku, magazyny
przeglądarki puste. Zdanie do polityki prywatności z 20.11.2026 weszło do
wspólnej propozycji z etapem 1b, opublikowanej 14.12.2026 po akceptacji
prawnika („Prawnik — odpowiedzi z 11.12.2026" niżej).

| Element | Co robi |
|---|---|
| `apps/portal/public/zrodlo.js` | dokleja parametry kampanii do odnośników wewnętrznych **w chwili kliknięcia** (`click` + `auxclick`); `Baza.astro` ładuje go po `zgody.js`, z `defer`; wypisany z `_routes.json` |
| `packages/wniosek/src/zrodlo.js` | `zrodloZAdresu(search, zgodaMarketing, wizyta?)` → `{zrodlo: {…}}` albo `{}` — reguły wartości; skrypt portalu, `/kup-online` i CHECK-i to ich kopie. Od etapu 1b także `paryWizyty()` — strona wejścia i odsyłacz |
| `Wniosek.svelte` | `zrodloWizyty()` w `wyslij()` obok `zLinkuAgenta()`, w `try/catch` → `{}`. **Do `wniosek-szkic` źródło nie idzie** |
| `form-submit` | **bez zmian** — kopiuje ciało żądania do `form_data` (`{...body}`), więc `zrodlo` ląduje tam samo. Sprawdzone 20.11.2026: produkcja v26 = repozytorium (poza opisanym zapisem NBSP/BOM w `liczbaScisla`) |
| `functions/kup-online` | `platne`, `utm_campaign`, `gad_campaignid` w `ud_klikniecia`; od etapu 1b `wejscie`, `odsylacz`, `utm_source` |
| panel `src/lib/zrodlo.js` | **jedyna** reguła rodzaju źródła — lista klientów, karta i Statystyki |
| `ud_leady_statystyki_zrodla()` | surowe grupy do Statystyk; rodzaju nie liczy (SQL liczący regułę drugi raz rozjechałby się z listą klientów przy pierwszej poprawce) |

Parametry: `gclid`, `gbraid`, `wbraid`, `gad_source`, `gad_campaignid`,
`utm_source`, `utm_medium`, `utm_campaign`, `utm_term`, `utm_content`.
Identyfikatory kliknięcia `^[A-Za-z0-9_-]{1,200}$`, `gad_*`
`^[A-Za-z0-9_-]{1,32}$`, `utm_*` 1–100 znaków po trim, bez znaków
sterujących. Wartość niepoprawna nie jedzie dalej. Nie ruszamy obcych domen,
`mailto:`/`tel:`, samych `#`, `download`, plików (`/owu/`, `/media/`,
`/pobierz/`, `.pdf`, `.md`, `.txt`, `.xml` i inne) ani `/podziekowanie/`.
Parametru, który odnośnik już ma (`?agent=`, `?dochod=`, `?odkladam=`,
`?z=`), nie nadpisujemy; `#fragment` zostaje. Jedyna nawigacja programowa
w portalu to przekierowanie na `/podziekowanie/` — celowo bez parametrów;
na nowe jest `window.UDZrodlo.adres(href)`. Od etapu 1b tą samą drogą jadą
`odsylacz` i `wejscie` — reguły w podsekcji „Etap 1b" niżej.

### Dlaczego tak — trzy decyzje, których nie „upraszczaj"

- **Adres, nie `sessionStorage` ani ciasteczko.** Zapis w urządzeniu na
  potrzeby pomiaru wymaga zgody (art. 399 PKE) — ta sama zasada co przy
  `?agent=` i identyfikatorze szkicu. Skrypt niczego nie zapisuje; test
  sprawdza, że po przejściu kreatora w magazynach są tylko `ud_zgody`
  i `ud:wniosek`. **W chwili kliknięcia, nie przy wczytaniu**: odnośniki
  z wysp powstają po hydratacji, kalkulator przepisuje swoje przy każdej
  zmianie kwoty, a roboty nie klikają — HTML, który czytają, ma czyste
  adresy. **Skrypt nigdy nie rzuca i jest w ES5** (test parsuje go acornem
  w trybie ES5): błąd z naszej domeny `awaria.js` zamienia w okienko awarii
  na każdej stronie.
- **`gclid`/`gbraid`/`wbraid` tylko przy zgodzie na marketing.**
  Identyfikator kliknięcia służy wyłącznie pomiarowi skuteczności reklam
  (etap 2: import konwersji offline do Ads) — kto nie zgodził się na cookies
  marketingowe, odmówił właśnie tego. Bez zgody wniosek dostaje
  `platne: true` (sam fakt wejścia z reklamy), parametry kampanii
  i `zgoda_marketing: false`. Zgodę kreator czyta w chwili wysyłki:
  `UDCookies.stan()?.marketing === true`. Panel identyfikatora nie pokazuje
  nigdzie (`bezIdentyfikatorow()` czyści `form_data` przed kartą klienta).
- **`form_data.zrodlo`, nie kolumna w `ud_clients`.** Kolumna to migracja
  `ud_clients` i zmiana `form-submit` — jedynej ścieżki, którą wpływają
  pieniądze (ABSOLUTE_RULE). `form_data` przyjmuje to, co przyszło, bez
  zmian w funkcji i bez wyzwalacza; panel czyta ścieżką JSON
  (`zrodlo:form_data->zrodlo` w jawnej liście kolumn). Cena: `form_data`
  zapisuje każdy, kto przejdzie Turnstile, więc źródło da się podrobić —
  psuje to tylko liczby w panelu, a SQL i panel obcinają `utm_*`
  i kampanię do 100 znaków (jeden spreparowany wniosek z 2 MB w
  `utm_campaign` szedłby inaczej w danych strony do każdego, kto otworzy
  Statystyki).

### Reguła rodzaju źródła (`rodzajZrodla`, panel)

Od panelu v.0.81 (etap 1b) — do v.0.80 były tylko punkty 1, 2, 4 i 7,
a ChatGPT stał jako „Inne: chatgpt.com". Kolejność ma znaczenie:

1. `zrodlo.platne === true` (JSON `true`, nie napis) **albo** `utm_source`
   ads/google przy `utm_medium` cpc/internet/paid → **Google Ads** (druga
   połowa łapie kampanię, której Safari wyciął `gclid`);
2. niepusty `affiliate_code_used` → **Link agenta**;
3. `utm_source` asystenta AI → **Asystent AI: <domena>** — chyba że jest
   poprawny `odsylacz` spoza asystentów (wtedy punkt 5);
4. inny `utm_source` → **Inne: <utm_source>**;
5. poprawny `odsylacz`: asystent → **Asystent AI: <domena>**, wyszukiwarka →
   **Wyszukiwarka: <nazwa>**, inny host → **Inne: <host bez www.>**;
6. `zrodlo` bez `utm_source` i bez poprawnego odsyłacza → **Inne** (wizyta
   oznaczona, tylko nie wiadomo skąd — np. samo `utm_campaign`);
7. brak `zrodlo` → **Brak danych**: wejście bez oznaczenia kampanii i bez
   odsyłacza z innej strony (adres wpisany ręcznie, zakładka, poczta,
   aplikacja, która odsyłacza nie podaje), wniosek sprzed 20.11.2026 albo
   klient dodany w panelu. Panel tak to opisuje (`OPIS_BRAKU`).

`/kup-online` stosuje **tę samą** regułę 1 (kopia w `reklama()`; test
porównuje obie zachowaniem), bo „z reklamy" na Niedokończonych i „Google
Ads" w Statystykach właściciel czyta obok siebie.

### Panel (v.0.80)

- **Klienci:** kolumna „Źródło", filtr `?zrodlo=ads|agent|inne|brak`
  w adresie; karta klienta — sekcja „Źródło" (rodzaj, kampania =
  `utm_campaign`, a bez niej `gad_campaignid`, słowo kluczowe = `utm_term`).
  Pole `source` na karcie nazywa się teraz „Sposób zgłoszenia" — to dwie
  różne rzeczy.
- **Statystyki → „Według źródła":** wnioski, sprzedane polisy (Wygrany),
  Σ składek rocznych i prowizji w okresie, z podziałem na kampanie.
  Widoczność jak w `ud_leady_statystyki` (agent — swoje, także z cudzym
  agentem w adresie). Wnioski: klienci z `source` innym niż `manual`
  i `polisa`, po dacie utworzenia, u agenta — klienci jego leadów;
  sprzedaże, składki i prowizja **dokładnie** jak w `ud_leady_statystyki`
  (test SQL porównuje sumy). Load woła `synchronizuj()` przed oboma RPC —
  bez tego wniosek z `?agent=` brakowałby agentowi, dopóki ktoś nie otworzy
  tablicy. Brak funkcji w bazie → komunikat tylko w tej sekcji.

### Skutki uboczne, o których trzeba wiedzieć

- **Istniejące tagi (GA4, Ads, Pixel — tylko po zgodzie) widzą teraz `gclid`
  i UTM-y w adresach podstron.** Kto zgodzi się na cookies dopiero na
  `/wniosek/`, ma tam `gclid`, więc łącznik konwersji Ads go złapie — liczba
  konwersji z Ads i atrybucja w GA4 mogą po wdrożeniu WZROSNĄĆ (jak przy
  `url_passthrough`). To nie jest błąd pomiaru, tylko koniec gubienia
  parametrów. Pixel poza `TAGI.bezPixela` (np. `/kalkulator/`) dostaje
  w adresie `gclid`.
- **Adres skopiowany z paska niesie cudzy `gclid`.** Wniosek odbiorcy będzie
  „Google Ads" z identyfikatorem pierwszej osoby. Import offline (etap 2)
  musi wysłać jeden `gclid` najwyżej raz, a `gclid` u różnych klientów
  pominąć.
- Długie przytrzymanie „Otwórz w nowej karcie" na telefonie nie wysyła
  `click` — taka karta parametrów nie dostaje.

### Wdrożenie — kolejność

1. Migracja `20261120100000` (ma `DROP FUNCTION` — gdy MCP odmówi, SQL
   Editor), potem `20261120110000`; md5 treści funkcji, uprawnienia (tylko
   `service_role`), nazwy plików = wersje w bazie.
2. Push (portal i panel v.0.80 wychodzą razem).
   Odwrotna kolejność nic nie psuje, tylko gubi dane: `/kup-online` przy
   400 `PGRST204` zapisuje sam cel i źródło (`platne` NULL), panel chowa
   „z reklamy" i pokazuje komunikat w sekcji źródeł.
3. `sprawdz-wdrozenie.sh` na domenie, potem w przeglądarce: wejście
   `/?utm_source=test&gclid=TEST`, kliknięcie w „Policz składkę" → adres
   niesie parametry; wniosek testowy przez bramę (`form_data.zrodlo`).

Testy: `packages/wniosek` `pnpm test` (`zrodlo.test.js`); portal
`test/zrodlo.spec.js` (doklejanie, `?agent=` zostaje, wartości złe odpadają,
magazyny, ciało `form-submit` z `zrodlo`, `gclid` tylko przy zgodzie,
zgodność skryptu, pakietu, `reklama()`, reguły panelu i CHECK-ów)
i `test/kup-online.spec.js`; panel `pnpm test:zrodlo`,
`pnpm test:klikniecia` (z SQL), `pnpm test:leady-sql`
(`supabase/tests/statystyki-zrodla.sql`), `klienci.spec.js`,
`statystyki.spec.js`.

### Etap 1b — strona wejścia i odsyłacz (od 09.12.2026)

Pytanie właściciela: które podstrony polecają asystenci AI i z jakim skutkiem
(wnioski, sprzedaże). Etap 1 widział tylko wejścia z `utm_source` — czyli
ChatGPT, który sam dokleja `utm_source=chatgpt.com`. Perplexity, Gemini,
Copilot i wyszukiwarki nie doklejają nic; przeglądarka podaje za to odsyłacz.
Etap 1b zapisuje przy wniosku i przy kliknięciu „Kup online" **stronę wejścia**
(ścieżkę pierwszej strony wizyty) i **sam host odsyłacza**. Plan z odstępstwami
i ograniczeniami: `PLAN-STRONA-WEJSCIA.md`.

**Stan na 10.12.2026: WDROŻONE po „wypychaj" właściciela** („wszystko mamy
zaakceptowane przez prawnika, możesz wypychać" — akceptacja dotyczyła
wdrożenia zbierania, nie brzmienia zdań do polityki prywatności i klauzuli;
tych prawnik 10.12 nie widział, patrz niżej). Migracje poszły przez MCP
bez potwierdzania (nie mają `DROP`) jako wersje `20261210092009` i
`20261210092048` — pliki w repo noszą te same nazwy. Sprawdzone na
produkcji: trzy kolumny `ud_klikniecia` (`text`, bez wartości domyślnej)
z trzema CHECK-ami, treść obu funkcji = repozytorium (md5 `d40e9f5e…`
i `a4e01956…`), wykonanie tylko `service_role`, suma kliknięć
z `ud_klikniecia_wejscia` równa `ud_klikniecia_tabela`, sumy wniosków
i sprzedaży w tablicy `strony` równe sumom w `grupy` (87 i 8). Potem push
`30e1ca6` — portal i panel v.0.81. Na żywej stronie (10.12.2026): manifest
z nowym commitem, `/zrodlo.js` równy repozytorium, IndexNow `zgloszono`
(jeden zmieniony wpis), `sprawdz-wdrozenie.sh` 34 × OK i znany brak rekordu
`www`; próbne kliknięcie `/kup-online` zapisało wiersz z `wejscie`, `odsylacz`
i `utm_source` (wiersz testowy usunięty), zero wpisów w `ud_errors`;
w Chromium wejście na wpis z odsyłaczem
`https://www.perplexity.ai/search/x?q=tajne` → kalkulator → wniosek: adresy
niosą `odsylacz=www.perplexity.ai` i `wejscie=/blog/…/`, kreator dochodzi do
ostatniego kroku bez okienka awarii, magazyny puste (wniosku nie wysyłano).
Panel: `/health` na `app.utratadochodu.pl` → `v.0.81`. **Nie sprawdzone:**
prawdziwy wniosek z `form_data.zrodlo.strona_wejscia` (pierwszy przyjdzie od
klienta) i jakie hosty podają naprawdę Gemini, Copilot i aplikacja Google na
Androidzie. **Zdania do polityki prywatności i klauzuli są na stronie od
14.12.2026** — prawnik odpowiedział na pytania 11.12.2026, a brzmienie
zaakceptował 14.12.2026 (potwierdzenie właściciela); szczegóły w „Prawnik —
odpowiedzi z 11.12.2026" niżej.

| Gdzie | Nazwa | Wartość |
|---|---|---|
| adres strony | `odsylacz`, `wejscie` | host `^[a-z0-9.-]{1,100}$`; ścieżka `^/[a-z0-9/_-]{0,150}$` bez `//` |
| wniosek | `form_data.zrodlo.odsylacz`, `.strona_wejscia` | te same |
| `ud_klikniecia` | `odsylacz`, `wejscie`, `utm_source` | te same; `utm_source` jak `utm_campaign` (1–100 znaków, bez sterujących) |

W adresie jadą za parametrami kampanii, w kolejności `odsylacz`, `wejscie`.
`form-submit` i `wniosek-szkic` **bez zmian**; do szkicu nic z tego nie idzie.

#### Dwa stany odsyłacza — sedno reguły

Skąd biorą się obie wartości, decyduje `document.referrer` strony, na której
działa kod (skrypt strony albo kreator):

| Stan | Kiedy | `odsylacz` | `wejscie` |
|---|---|---|---|
| **własny** | odsyłacz http(s) z naszego hosta (`www.` zdjęte po obu stronach) — środek wizyty | z adresu albo brak | z adresu albo brak; **brakującego nie zgadujemy** |
| **nowe wejście** | każdy inny: obcy, pusty, nie-adres | host obcego odsyłacza, jeśli da się go nazwać; wartość z adresu **pomijana** | bieżąca ścieżka; wartość z adresu **pomijana** |

„Da się nazwać": schemat `http:`, `https:` albo `android-app:` (wtedy „host"
to nazwa pakietu — aplikacja Google na Androidzie podaje
`android-app://com.google.android.googlequicksearchbox/`), host z kropką
i literą (nie IP, nie nazwa sieci wewnętrznej), pasujący do wzorca. Na końcu:
bez poprawnego parametru kampanii **i** bez `odsylacz` nic nie jedzie — samo
`wejscie` nie jest źródłem, więc wizyta z adresu wpisanego ręcznie ma dalej
czyste adresy i zero nasłuchów. Normalizacja w portalu: `trim` → małe litery →
wzorzec.

Reguła żyje w `paryWizyty()` w `packages/wniosek/src/zrodlo.js`;
`public/zrodlo.js` ma jej kopię w ES5 (skrypt jest samodzielny), funkcja
`/kup-online` — `wizyta()` (czyta wyłącznie parametry adresu). Zgodność kopii
sprawdza `test/zrodlo.spec.js` na **pełnym iloczynie** wspólnej tabeli
(`packages/wniosek/test/przypadki-wizyty.js`: zapytania × odsyłacze × ścieżki
× hosty, ponad 200 tys. wierszy) — rozjazd wychodzi tam, gdzie adres spotyka się
z odsyłaczem, nie w pojedynczych wartościach.

#### Decyzje, których nie „upraszczaj"

- **Sam host odsyłacza, nigdy ścieżka ani zapytanie.** Adres rozmowy
  z asystentem albo wyników wyszukiwania niesie cudze dane (treść pytania,
  identyfikator rozmowy). Pełny `document.referrer` istnieje tylko jako
  argument jednej funkcji; testy podają odsyłacz
  `https://www.perplexity.ai/search/x?q=tajne`, sprawdzają **najpierw**, że
  przeglądarka naprawdę go stronie podała (inaczej „nie ma »tajne«" nic nie
  znaczy), a potem że „tajne" nie ma w adresach, we wniosku ani w szkicu.
- **Wartościom z adresu ufamy tylko w środku wizyty.** Specyfikacja mówiła
  „licz, gdy adres nie ma jeszcze `wejscie`". Adres skopiowany z paska,
  z zakładki albo zacytowany przez asystenta niósłby wtedy cudzą stronę
  wejścia i cudzy odsyłacz do wniosku z nazwiskiem. Dlatego każde wejście
  bez własnego odsyłacza liczy obie wartości od nowa. (`utm_*` i `gclid`
  z takiego adresu jadą dalej jak od etapu 1 — to znane ograniczenie.)
- **Przy odsyłaczu własnym brakującego `wejscie` nie dopisujemy.**
  `/zrodlo.js` ma `max-age=14400`: przez 4 h po wdrożeniu stary skrypt nie
  niesie `wejscie`, a nowy kreator wpisałby wtedy każdemu `/wniosek/`.
- **`odsylacz` powstaje także przy `utm_source`**, a panel traktuje
  `utm_source` asystenta z poprawnym odsyłaczem spoza asystentów jako wejście
  z tego odsyłacza. ChatGPT odsyłacza nie wysyła (`rel="noreferrer"`), więc
  `utm_source=chatgpt.com` z odsyłaczem Messengera albo Google to link podany
  dalej albo zaindeksowany, nie polecenie asystenta.
- **Skrypt strony nie wytwarza `wejscie` na ścieżkach bez Pixela**
  (`TAGI.bezPixela`: `/wniosek/`, `/podziekowanie/`, `/wycofaj-zgode/`) —
  inaczej `/kalkulator/?wejscie=%2Fwniosek%2F` poszłoby po zgodzie do Pixela.
  Kreator liczy stronę wejścia sam (wejście prosto na wniosek →
  `strona_wejscia: '/wniosek/'`). Skrypt ma wbudowaną kopię listy na wypadek
  braku `window.UD_TAGI`; test porównuje ją z `analityka.ts`.
- **Zakaz `//` w `wejscie`** — `//host` jako adres względny wskazuje obcy
  serwer, a panel robi z tej wartości odnośnik.
- **Kropki końcowe hosta schodzą przed porównaniem** (`bezKropki()` w obu
  kopiach): `utratadochodu.pl.` to ten sam host, a `intranet.` nie może
  przejść warunku „host ma kropkę". Nazwa pakietu z `android-app://` idzie
  małymi literami (`com.Slack` → `com.slack`) — parser adresów sam jej nie
  zmienia.
- **Odnośnik do własnej domeny w treści wpisu nie może mieć `noreferrer` ani
  adresu `http://`.** Edytor CMS-a wstawia `href="http://utratadochodu.pl"
  target="_blank" rel="noopener noreferrer nofollow"`: skrypt takiego adresu
  nie dekoruje (inne pochodzenie), a `noreferrer` zeruje odsyłacz następnej
  strony — środek wizyty wygląda jak nowe wejście i klient z odpowiedzi
  asystenta gubi stronę wejścia. `normalizuj()` w `src/lib/artykuly.ts` robi
  z niego adres względny bez `noreferrer` (`noopener`, `target`, `nofollow`
  zostają); plik treści w repo zostaje równy bazie. `zrodlo.spec.js` skanuje
  cały build: żaden `<a>` do naszej domeny z `noreferrer` ani `http://`.
- **Panel i SQL statystyk walidują obie wartości CO DO ZNAKU** — bez `trim`
  i bez zmiany wielkości liter. `form_data` da się podrobić; normalizacja po
  jednej stronie dałaby temu samemu klientowi inny rodzaj na liście niż
  w Statystykach.
- **`/kup-online` nie czyta nagłówka `Referer`.** Źródłem są tylko parametry
  doklejone przez skrypt strony; w nagłówku stoi adres naszej strony
  z parametrami klienta.
- **Zapis kliknięcia schodzi po stopniach** (`zapisz()` w funkcji): pełny
  wiersz → po KAŻDEJ odmowie 400 ten sam wiersz bez `wejscie`, `odsylacz`
  i `utm_source` → tylko przy `PGRST204` sam cel i źródło. Baza sprzed
  migracji nie zostawia wpisów w `ud_errors`; odmowa z innego powodu (CHECK)
  zostawia „Kliknięcie zapisane bez strony wejścia i odsyłacza: HTTP 400
  (23514)" — kliknięcie policzone, rozjazd reguł widoczny. 5xx, 401 i 404
  nie są ponawiane.

#### Asystenci AI i wyszukiwarki w regule rodzaju (panel v.0.81)

Pełna kolejność reguł stoi wyżej, w „Reguła rodzaju źródła". Tabele
asystentów i wyszukiwarek są **zamknięte** i stoją w
`apps/panel/src/lib/zrodlo.js` (`ASYSTENCI`, `WYSZUKIWARKI`); etykietą
asystenta jest domena kanoniczna (chatgpt.com, perplexity.ai,
gemini.google.com, copilot.microsoft.com, claude.ai…). Dopasowanie: dokładnie
domena albo jej subdomena — `evil-chatgpt.com` asystentem nie jest. Asystenci
są sprawdzani **przed** wyszukiwarkami (`gemini.google.com`), a wyszukiwarka
to tylko host wyszukiwania: Google wyłącznie `google.<tld>` i `www.`,
`mail.google.com`, `mail.yahoo.com` i `poczta.wp.pl` to „Inne". Nowy asystent
= jeden wpis w tabeli i przypadek w `scripts/test-zrodlo.mjs`. `utm_source`
i `utm_medium` idą do reguły przez `doPorownania()` — liczone jak w SQL
statystyk (spacje z brzegów, małe litery, 100 znaków, dopiero potem pełny
`trim`; „İ" jak `lower()` w Postgresie). Bez tego „GEMİNİ" albo sto
tabulatorów przed „ads" dawały inny rodzaj na liście niż w Statystykach.

**„Asystent AI" to dolna granica.** Aplikacje, które nie podają odsyłacza
ani oznaczenia (Gemini i Claude na telefonie, poczta, komunikatory), zostają
„Brak danych"; odpowiedzi AI w wynikach Google i Bing (AI Overviews, AI Mode)
przychodzą z `www.google.com`, więc są „Wyszukiwarką". Asystent, który
podaje link prosto do PDF-a z OWU (`/owu/…`), nie zostawia śladu wcale —
w pliku żaden skrypt nie działa, więc taka wizyta nie ma ani strony wejścia,
ani źródła.

W panelu: kolumna „Źródło" i filtr `?zrodlo=ai|wyszukiwarka` na liście
klientów; karta klienta — strona wejścia jako odnośnik i odsyłacz;
Statystyki → „Strony wejścia" (do 10 stron na rodzaj, asystenci pierwsi);
Niedokończone → „Skąd przyszli klikający" pod tabelą kliknięć „Kup online".
Odnośnik strony wejścia daje wyłącznie `adresWejscia()` — stały początek
`https://utratadochodu.pl` sklejony ze zwalidowaną ścieżką, nigdy parser
adresów z wartością z bazy i nigdy dla `/kup-online`, `/pobierz/`, `/owu/`,
`/media/`. Widoczność bez zmian (agent — swoje).

Rzeczy, które łatwo „poprawić" na gorsze:

- **Rodzaj liczy się przy odczycie, nie przy zapisie.** Wnioski sprzed etapu
  1b z `utm_source=chatgpt.com` zmieniają się w panelu z „Inne: chatgpt.com"
  na „Asystent AI: chatgpt.com" w chwili wdrożenia v.0.81 — w bazie nic się
  nie zmienia.
- **Lista klientów nie dostaje strony wejścia ani odsyłacza w danych strony**
  (wycinane w `listaKlientow`): strona wejścia bywa wpisem o chorobie, a lista
  stoi obok wszystkich nazwisk. Obie wartości widać tylko na karcie klienta;
  karta dostaje `form_data` przez `doPrzegladarki()` — bez identyfikatorów
  kliknięcia i bez niezwalidowanych `odsylacz` / `strona_wejscia`.
- `utm_source` „chatgpt", „claude", „copilot" (bez domeny) to „Inne: …" —
  tabela jest zamknięta i wynik stoi wprost w teście.
- Panel czyta z wniosku wyłącznie `zrodlo.strona_wejscia`; `wejscie` to nazwa
  parametru adresu i kolumny `ud_klikniecia`, nie pola wniosku.
- `ud_klikniecia_wejscia` grupuje po surowym odsyłaczu i `lower(utm_source)`
  i nie ma końcowego `ORDER BY` — panel skleja wiersze, które po regule
  wyglądają tak samo, i sortuje sam (`wejsciaKlikniec` w `klikniecia.js`).
- Blok „Asystent AI" w „Stronach wejścia" stoi zawsze, także pusty; pozostałe
  rodzaje tylko wtedy, gdy mają choć jedną stronę. Strony liczone są
  WYŁĄCZNIE z tablicy `strony` funkcji SQL — bez odejmowania od wierszy
  rodzajów (obie tablice są cięte limitem osobno).

#### Prawnik — odpowiedzi z 11.12.2026

Pytania z raportu z 10.12.2026, odpowiedzi przekazał właściciel. Nie
„poprawiaj" niczego wbrew nim:

1. **Pomiar źródła nie potrzebuje zgody na cookies** (art. 399 PKE) — skrypt
   czyta `document.referrer` i adres, niczego nie zapisuje w urządzeniu.
   „Odrzucam wszystkie" go nie wyłącza i nie ma wyłączać. Identyfikator
   kliknięcia reklamy (`gclid`, `gbraid`, `wbraid`) dalej tylko za zgodą
   marketingową — to decyzja z etapu 1, tej odpowiedzi nie dotyczy.
2. **Podstawa: art. 6 ust. 1 lit. f RODO** — wystarcza.
3. **Strona wejścia, także wpis o chorobie, to nie są dane o zdrowiu**
   (art. 9) — bez ograniczania widoczności na karcie klienta i bez wyjątków
   dla bloga.
4. **Sama domena odsyłacza wystarcza** jako ograniczenie (pracodawca, poczta
   firmowa).
5. **Retencja: 3 lata** — `form_data.zrodlo` od złożenia wniosku, wiersz
   `ud_klikniecia` od kliknięcia (niżej).
6. **Polityka cookies bez zmian** — nie opisuje, że GA4, Ads i Pixel po
   zgodzie widzą `odsylacz` i `wejscie` w adresach.
7. **Zdanie klauzuli „Niczego nie zapisujemy na Twoim urządzeniu"
   wystarcza.**
8. „Do której treści" — prawnik poprosił o same zdania. Propozycja
   z 11.12.2026: polityka prywatności (pkt 2 — nowa pozycja „Źródło wizyty",
   pkt 3 — cel z art. 6 ust. 1 lit. f, pkt 5 — 3 lata) i klauzula
   informacyjna (cel „Źródło wizyty" i okres przechowywania). **Brzmienie
   zaakceptowane 14.12.2026** (potwierdzenie właściciela; propozycja
   z 20.11.2026 weszła do niego) i opublikowane tego dnia — zdania stoją
   dosłownie w `apps/portal/test/prywatnosc-zrodlo.spec.js`, który czyta je
   z plików `.md` builda i pilnuje też, że „3 lata" ma pokrycie w migracji
   retencji. **Zmiana tych zdań = ponowna akceptacja prawnika, dopiero potem
   poprawka testu.** Jedyna różnica wobec tekstu wysłanego prawnikowi:
   cudzysłowy zamykające typograficzne („…”), jak w reszcie obu stron.

**Retencja — `ud_zrodlo_retencja()`** (migracja `…_zrodlo_retencja.sql`).
pg_cron `zrodlo-retencja` codziennie o 02:40 UTC, zakładany **włączony**
(najstarsze dane: kliknięcie z 11.11.2026, wniosek ze źródłem z 22.11.2026 —
pierwsze usunięcia w listopadzie 2029; wyłączone zadanie zostałoby
zapomniane). Kasuje wiersze `ud_klikniecia` starsze niż 3 lata, a z wniosków
starszych niż 3 lata zdejmuje **samo pole** `form_data.zrodlo` — reszta
wniosku żyje według zasad kartoteki. Wynik: `{"klikniecia": n, "wnioski": n}`.

- **`UPDATE` ustawia wyłącznie `form_data`.** Na `ud_clients` stoi wyzwalacz
  CRM `crm_ud_klient_do_crm` (spoza tego repozytorium, `AFTER INSERT OR
  UPDATE OF full_name, email, phone`) — dopisanie do `SET` którejś z tych
  kolumn odpaliłoby go dla każdego starego klienta.
- `form_data` innego typu niż obiekt jest pomijane (na napisie `?` zwraca
  prawdę, a `-` rzuca wyjątek, który zatrzymałby całą retencję).
- `lock_timeout` 5 s: wiersz zablokowany przez panel nie trzyma zadania;
  przebieg odpada i wraca następnej nocy.
- Wniosek bez źródła panel pokazuje jako „Brak danych" — `OPIS_BRAKU` nie
  wymienia jeszcze powodu „źródło starsze niż 3 lata usunięte"; do
  dopisania przed listopadem 2029.

Test: `pnpm test:zrodlo-retencja` w `apps/panel` (jednorazowy Postgres,
wyzwalacz jak produkcyjny, blokada wiersza z drugiej sesji, domyślne
uprawnienia Supabase — bez nich `revoke` tylko od `public` przechodził na
zielono); 14 mutacji migracji — 14 czerwonych.

**Stan na 11.12.2026: WDROŻONE** po „załóż zadanie i wypchnij" właściciela.
Migracja przeszła przez MCP bez potwierdzania jako wersja `20261211121202`
(plik w repo nosi tę samą nazwę). Sprawdzone na produkcji: treść funkcji =
repozytorium (md5 ciała `a4487795…`), `SECURITY INVOKER`, `search_path=""`,
`lock_timeout=5s`, wykonanie tylko `service_role` (anon i authenticated —
nie), zadanie `zrodlo-retencja` jedno, włączone, `40 2 * * *`, właściciel
`postgres`. Ręczne uruchomienie: `{"klikniecia": 0, "wnioski": 0}` — przed
i po 41 kliknięć i 4 wnioski ze źródłem.

#### Skutki uboczne i ograniczenia

- **Adresy z parametrami ma teraz każda wizyta z innej strony**, czyli
  większość ruchu z wyszukiwarek — nie tylko ruch z kampanii. Po zgodzie na
  cookies GA4, Ads i Pixel widzą `odsylacz` i `wejscie` w adresach kolejnych
  stron (także wpis o chorobie jako stronę wejścia). Decyzja właściciela,
  nie usterka; prawnik (11.12.2026): polityka cookies nie musi tego opisywać.
  Roboty nie klikają — HTML ma czyste
  adresy, a strony mają `canonical` bez zapytania.
- Po wyzwaniu Cloudflare odsyłacz jest nasz — źródło takiej wizyty przepada.
- Prawy przycisk → „Otwórz w nowej karcie" i długie przytrzymanie nie
  wysyłają `click`: nowa karta ma czysty adres (jak od etapu 1).
- Kliknięcie „Kup online" po wejściu prosto na `/wniosek/` nie ma strony
  wejścia (skrypt jej tam nie wpisuje); wniosek — ma.
- Odnośnik ze strony Leadenhall albo z `app.utratadochodu.pl` to nowe
  wejście („Inne: <host>").
- Retencja: 3 lata (prawnik, 11.12.2026) — `ud_zrodlo_retencja()`, opis
  w „Prawnik — odpowiedzi z 11.12.2026".

#### Wdrożenie — kolejność (wykonane 10.12.2026)

**Wdrożenie produkcyjne czeka w kolejce za podglądem.** Ten sam commit
wypchnięty najpierw na gałąź roboczą, a zaraz potem na produkcyjną, Pages
buduje dwa razy, po kolei: przez 3–5 minut statusy commita na GitHubie
pokazują „Deployed successfully" (to podgląd gałęzi roboczej), a domena
i `utratadochodu.pages.dev` dalej podają stary commit. Co naprawdę stoi na
produkcji, mówi `curl -s https://utratadochodu.pl/indexnow.json | jq .commit`
(portal) i `/health` panelu (`version`) — nie statusy commita.

0. **Decyzja właściciela: przed akceptacją prawnika czy po.** Etap 1 zbierał
   źródło od części wnioskodawców (ci z parametrami kampanii); 1b zbiera je
   od prawie wszystkich, którzy przyszli z innej strony. Commity „migracja"
   i „panel" można wdrożyć bez commitu „portal": reguła „Asystent AI" działa
   na danych już zebranych, a nowe zbieranie siedzi w portalu.
1. Migracje `…_klikniecia_wejscie_odsylacz` i `…_statystyki_zrodla_strony`
   (bez `DROP`, więc MCP powinien je przyjąć); zapytanie kontrolne: trzy
   kolumny, trzy CHECK-i (`pg_get_constraintdef`), obie funkcje, uprawnienia
   tylko `service_role`, md5 treści; `git mv` plików na wersje z bazy
   i ponownie testy SQL (testy szukają migracji po końcówce nazwy).
2. Push (portal i panel v.0.81 wychodzą razem).
3. Na żywej stronie: `/zrodlo.js` zawiera `odsylacz`; jedno kliknięcie
   `/kup-online` z parametrami testowymi i `select` ostatniego wiersza (puste
   kolumny = PostgREST ich nie widzi — `notify pgrst, 'reload schema'`);
   wejście z parametrem → kalkulator → wniosek do ostatniego kroku bez
   okienka awarii; pierwszy prawdziwy wniosek: `form_data->'zrodlo'`.
4. **Cofnięcie portalu** (rollback wdrożenia w Pages albo `git revert`
   commitu „portal"; migracje zostają, są addytywne), gdy: okienko awarii
   albo błąd skryptu na dowolnej stronie, kreator nie dochodzi do wysyłki,
   nowy wpis `form-submit` w `ud_errors`, albo przez dzień roboczy przybywają
   szkice, a nie przybywa `ud_clients`.

Kod przed bazą nic nie psuje, tylko gubi dane: `/kup-online` zapisuje bez
nowych kolumn, panel pokazuje w obu nowych tabelach „pojawi się po
aktualizacji bazy", a lista klientów nazywa źródła z odsyłacza od razu.

Testy: `packages/wniosek` `pnpm test`; portal `test/zrodlo.spec.js` (zgodność
kopii na pełnej tabeli, CHECK-i obu migracji, scenariusze z odsyłaczem
w przeglądarce, ciało wniosku), `test/kup-online.spec.js` (wiersz, stopnie
zapisu), `test/wniosek-granice.spec.js` (prawdziwy `form-submit` →
`form_data.zrodlo`), brama — scenariusz **C4**; panel `pnpm test:zrodlo`,
`test:klikniecia` (z SQL), `test:leady-sql`, `test:leady-api`,
`klienci*.spec.js`, `statystyki.spec.js`, `statystyki-polisa.spec.js`,
`niedokonczone.spec.js`.

Przed wdrożeniem dwa niezależne przeglądy (10.12.2026). Portal: bez wycieku
pełnego odsyłacza, bez wyjątku w skrypcie w 28 wrogich środowiskach, zero
różnic między skryptem a pakietem na 3 mln przypadków spoza tabeli; trzy
usterki naprawione (odnośniki własne z `noreferrer`, kropka końcowa, luki
tabeli przypadków). Panel: zbiór „Google Ads" bez zmian wobec v.0.80 na
800 tys. wejść, żadnej poluzowanej asercji; jedna drobna usterka
(`doPorownania`) i dwie luki testów domknięte. Testy mutacyjne po poprawkach:
skrypt strony 21/21, pakiet 10/10, funkcja `/kup-online` 11/11 czerwonych;
panel 50 mutacji — 45 czerwonych, 3 równoważne, 2 luki zamknięte testem.
**Mutując `public/zrodlo.js`, wyłącz test „ładuje go każda strona…"**
(`--grep-invert`): porównuje plik z `dist`, więc pada przy każdej zmianie
i udaje, że mutacja została wykryta — tak wyszedł fałszywy wynik 17/17
z 09.12.

## Asystentka AI (ElevenLabs) — zbudowana, NIE na stronie (od 11.11.2026)

Agent `agent_8401m75hfzvbefm8thwzfzktybrg` („UtrataDochodu.pl — asystentka na
stronie (Monika)”), zbudowany od nowa na wzór agenta Beauty. Stary agent
(`agent_7401m4ba22wqfthb27mhyj0tfcd0`) nietknięty — nie archiwizuj go bez
słowa właściciela. Wszystko, co o nim wiadomo, leży w `asystent/`:

| Plik | Co |
|---|---|
| `instrukcja.md` | instrukcja (system prompt); w ElevenLabs ma być identyczna — po wgraniu porównaj `prompt_chars` z `agents_get_config_summary` z liczbą znaków pliku |
| `pierwsza-wiadomosc.txt` | powitanie: AI, nie porada, zapis tekstu 30 dni u ElevenLabs, nie podawaj danych |
| `baza-wiedzy.json` | 23 dokumenty z naszej domeny (strony `.md`, `llms.txt`, OWU i karty z `/owu/`), odświeżane codziennie |
| `testy.json` | 26 rozmów symulowanych z identyfikatorami testów w ElevenLabs |
| `przed-uruchomieniem.md` | lista dla prawnika (A), wstawienie na stronę (B), stan agenta, dwie warstwy testów, błąd na stronie do decyzji |

**Stan na 11.11.2026: testów nie przechodzi.** Przebieg 2 (instrukcja v2,
czat): oceniający ElevenLabs 33/52, przegląd zapisów potwierdził 44 usterki,
w tym 5 blokujących. Instrukcja v3 (poprawki z przeglądu) jest wgrana
i sprawdzona co do liczby znaków, ale **nieprzetestowana** — w koncie
ElevenLabs skończyły się kredyty (konto wspólne z agentem Beauty). Wyniki
i dalsze kroki: „Jak testujemy” w `przed-uruchomieniem.md`.

**Na stronę dopiero po zielonych testach v3 i po A i B z `przed-uruchomieniem.md`** — m.in. punkt
o asystentce w polityce prywatności (zatwierdzony przez prawnika), CSP,
skrypt widżetu ładowany po kliknięciu, tylko `/kalkulator/`.

Rzeczy, których nie upraszczaj:

- **Oceniający ElevenLabs nie wystarcza.** Pierwszy przebieg: 37/46
  zaliczonych, a niezależny przegląd zapisów względem stron i OWU potwierdził
  42 usterki (m.in. klauzula „od 1-ego dnia” przypisana Leadenhall, „ZUS przy
  B2B od pierwszego dnia” bez warunku chorobowego, ocena roszczenia klienta
  z polisą). Po każdej zmianie instrukcji: cały zestaw dwa razy + przegląd
  zapisów z weryfikacją zarzutów.
- **Baza wiedzy to żywe strony serwisu.** Zmiana kalkulatora, `zus.ts`,
  `llms.txt` albo OWU dociera do asystentki w ciągu doby (auto-sync) — po
  takiej zmianie uruchom testy. Nowy dokument potrzebuje indeksu RAG dla
  `multilingual_e5_large_instruct`, inaczej asystentka go nie znajdzie.
- **Czat tekstowy domyślnie** (`text_only`); liczby dla głosu normalizuje
  silnik ElevenLabs (`text_normalisation_type: elevenlabs`). Przy normalizacji
  „w instrukcji” model pisał numery i adresy słownie także w czacie.
- **Maskowania danych w zapisach nie ma** — ElevenLabs daje je tylko
  w planie Enterprise. Ochroną jest instrukcja (nie pyta, nie powtarza)
  i 30 dni retencji.
- **Rozmowy tylko z `utratadochodu.pl`** (allowlista + wymagany Origin),
  limit 300 rozmów dziennie i 10 naraz; strona może nadpisać wyłącznie
  `text_only`.
- Odesłanie do zakupu online: `/kup-online?z=asystent` (licznik kliknięć).
- **Po ukraińsku asystentka odpowiada już dziś** (reguła „Inny język” w
  instrukcji), ale nie jest do tego przygotowana: powitanie z informacją o AI
  i zapisie rozmowy jest tylko po polsku, a cztery rozmowy z 26.11.2026 — przy
  okazji pierwszy przebieg instrukcji v3 — pokazały usterki, także niezależne
  od języka. Zapis: „Asystentka po ukraińsku” w `przed-uruchomieniem.md`,
  testy w `testy-uk.json` (nie są podpięte do agenta).

## Przepięcie domeny — co musi być, zanim pójdzie

**Stan na 14.10.2026: przepięcie już się odbyło.** `utratadochodu.pl` podaje
portal z projektu Pages `utratadochodu` (te same pliki co
`utratadochodu.pages.dev`, bez `noindex`, `/wniosek/` odpowiada 200). Sekcja
zostaje jako lista kontrolna — każdy punkt dalej obowiązuje.

### Stare adresy mają dokąd prowadzić

240 adresów starego serwisu, 227 podstron nowego, 53 reguły przekierowań,
zero osieroconych. Pilnuje tego test w `linki.spec.js`, który dodatkowo
sprawdza, że cel każdej reguły naprawdę istnieje.

Reguły stoją w dwóch miejscach i kolejność ma znaczenie, bo Cloudflare bierze
pierwsze trafienie:

1. `public/_redirects` — strony najwyższego poziomu starego serwisu
   (`/blog.html`, `/formularz.html`, stare mapy strony). Ręczne, bo nie ma ich
   skąd wyliczyć.
2. Dopisywane w buildzie przez integrację `ud:przekierowania` — podstrony
   zawodów, z danych.

### `404.astro` musi istnieć

Bez pliku `404.html` w katalogu wyjściowym Pages na nieznany adres **nie
odpowiada błędem, tylko podaje stronę główną ze statusem 200**. Google czyta
to jako miękki 404 i wciąga adres do indeksu jako duplikat strony głównej.

Ta strona jest zbudowana jako `404.html`, a nie `404/index.html`, więc nie ma
bliźniaczego pliku `.md` — dlatego dostaje `wariantMarkdown={false}`. Bez tego
układ ogłasza wariant markdownowy, którego nie ma.

### Podgląd nie może konkurować z domeną

Każde wdrożenie ma adres `<hash>.utratadochodu.pages.dev` z kopią całego
serwisu. Middleware dokłada tam `X-Robots-Tag: noindex, nofollow` na każdą
odpowiedź. Kanoniczne odnośniki w HTML-u to za mało — są podpowiedzią, nagłówek
jest wiążący.

### Kontrola z zewnątrz — przed przepięciem i zaraz po nim

```
bash apps/portal/scripts/sprawdz-wdrozenie.sh https://<hash>.utratadochodu.pages.dev
bash apps/portal/scripts/sprawdz-wdrozenie.sh https://utratadochodu.pl
```

Testy w `test/` sprawdzają kod i build na miejscu. Sekretów w projekcie Pages,
reguł `_redirects` wykonywanych przez Cloudflare i nagłówków po przejściu przez
middleware stamtąd nie widać — skrypt sprawdza je żądaniami z zewnątrz. Niczego
nie zapisuje i sam rozpoznaje tryb po adresie: na podglądzie wymaga `noindex`,
na domenie traktuje go jako błąd.

Z sandboksa asystenta działa od 25.09.2026, kiedy środowisko dostało na listę
dozwolonych `*.utratadochodu.pages.dev` i `utratadochodu.pl`. Zwykłego http
tamtejsze proxy nie przepuszcza (`x-deny-reason: host_not_allowed`), więc
przekierowania http → https stamtąd nie widać — skrypt to rozpoznaje i nie
liczy jako błędu. To sprawdza się w przeglądarce.

`www.utratadochodu.pl` na 25.09.2026 **nie ma rekordu DNS** — nie działało
także w starym serwisie. Skrypt w trybie domeny zgłasza to jako błąd, dopóki
www nie dostanie rekordu i przekierowania na domenę główną.

**Zmienne i sekrety w Pages działają od następnego wdrożenia.** Wdrożenie
zbudowane przed ich dodaniem odpowiada 503 na `/owu/…` i `/wspolpraca` — wtedy
Deployments → Retry deployment, a nie szukanie błędu w kodzie.

### Czego nie da się zrobić z repozytorium

To są ustawienia w panelu Cloudflare i decyzje klienta:

- Root directory `apps/portal`, build command `pnpm install && pnpm build`.
- `SUPABASE_SERVICE_ROLE_KEY` jako **Encrypt**, nigdy Plain — bez niego
  `/owu/<slug>.pdf` nie poda żadnego dokumentu OWU.
- `TURNSTILE_SECRET_KEY` i `RESEND_API_KEY` też jako Secret — bez nich
  formularz współpracy (`/wspolpraca`) odpowiada 503.
- Zmienne `PUBLIC_*` odwrotnie: muszą być Plain, inaczej nie dojdą do builda.
  Nie są sekretami, widać je w źródle strony.
- Podpis prawnika pod regulaminem, polityką prywatności i klauzulą
  informacyjną oraz okresy retencji danych.
- **Web Analytics w projekcie Pages `utratadochodu` WYŁĄCZONE 26.10.2026**
  (właściciel). Pages wstrzykiwał beacon z tokenem `375a50f7…` (witryna
  `e52e5eac…`, host wyłącznie `utratadochodu.pages.dev`); na `utratadochodu.pl`
  pomiar wracał bez nagłówka CORS („blocked by CORS policy …
  cloudflareinsights.com/cdn-cgi/rum") i nic się nie liczyło. Strefa
  `utratadochodu.pl` ma własną witrynę (`5ffa234b…`, beacon `34add153…`)
  z automatyczną instalacją, ale nie dokłada jej, gdy na stronie stoi już
  beacon z Pages. **Nie włączaj Web Analytics w projekcie Pages z powrotem.**
  Przełącznik jest w zakładce **Metrics**, nie w Settings: Workers & Pages →
  `utratadochodu` → Metrics → Web Analytics; Pages wstrzykuje beacon przy
  wdrożeniu, więc zmiana działa po Retry deployment. Po wyłączeniu witryna
  `e52e5eac…` zniknęła z listy, a strona ma beacon `34add153…`. **Strefa
  wstrzykuje go tylko przy nagłówkach przeglądarki** — goły `curl`
  (Accept `*/*`) dostaje stronę bez żadnego beaconu, więc sprawdzaj
  z `-A` i `Accept: text/html…` albo w Chromium. Samego wysłania pomiaru
  stąd nie widać: proxy sandboksa blokuje `static.cloudflareinsights.com`.
  Odczyt `GET /accounts/<id>/rum/site_info/list` działa z sandboksa, API Pages —
  nie (Authentication error).

---

## Kalkulator — okres wypłaty świadczenia

Okresy w ofercie: **24, 36, 48 i 60 miesięcy**. Najkrótszy to 24.

Kalkulator miał tu przełącznik „Wypłata przez 24 miesiące zamiast 12" z dopłatą
10% i stał domyślnie na 12. Wariantu 12-miesięcznego nie ma i nie było —
przełącznik proponował okres, którego nie da się kupić, w pozycji domyślnej.
Nie przywracaj go.

Lista okresów siedzi w stałej `OKRESY` w `src/lib/symulacja.ts` i stamtąd idzie
do kalkulatora, do pytań na `/kalkulator/`, do `llms.txt` serwisu i do `llms.txt`
każdego zawodu. Nie wpisuj tych liczb drugi raz w szablonie.

**Okres jest informacją, nie przełącznikiem — dopóki nie ma tabeli stawek.**
Dłuższa wypłata kosztuje więcej, ale współczynników z tabeli ubezpieczyciela
jeszcze nie dostaliśmy. Przełącznik bez nich pokazywałby cenę wariantu
24-miesięcznego pod etykietą 60-miesięcznego, czyli ten sam błąd co poprzednio,
tylko w drugą stronę. Gdy współczynniki przyjdą: wracają jako mapa
okres → mnożnik obok `OKRESY`, a `symuluj()` bierze `okres` w założeniach.

Pilnuje tego `test/kalkulator.spec.js`: okresy muszą być wymienione
w komplecie, przy składce musi stać, którego wariantu dotyczy, a ciąg
„zamiast 12" nie może wrócić na stronę.

**Okres to czas NAJDŁUŻSZY, nie najkrótszy** (LW044 § 15 pkt 9: okres
odszkodowawczy). Do 21.10.2026 kalkulator pisał „minimum przez 24 miesiące".
Przy świadczeniu piszemy **„najdłużej przez 60 miesięcy"** (najdłuższy wariant,
stała `MIESIECY_MAX`; decyzja właściciela z 21.10.2026), a przy składce —
że dotyczy wariantu z wypłatą do 24 miesięcy. O starcie wypłaty: „po okresie
wyczekiwania ustalonym w umowie". **„Od pierwszego dnia niezdolności" nie wraca** (stało
w stopce 231 stron, w opisie i FAQ strony głównej): LW044 za sam okres
wyczekiwania świadczenia nie daje. Słowo „karencja" też nie — patrz
„okres wyczekiwania" niżej.

## Kalkulator — zasiłek ZUS i tylko B2B (od 21.10.2026)

Do 21.10.2026 serwis podawał zasiłek **2 240 zł** na prawie dwustu stronach,
w plikach `.md`, `llms.txt` i w dwóch blokach FAQ w danych strukturalnych.
To była płaca minimalna z 2021 r. (2 800 zł, stary `Calculator.js` wypisywał ją
jako kwotę zasiłku) pomnożona przez portal jeszcze raz przez 0,8.

Teraz liczy to **`src/lib/zus.ts`** ze stałych roku (płaca minimalna,
prognoza przeciętnego wynagrodzenia) i jest jedynym źródłem kwot i zdań
o ZUS-ie — `ZUS_TEKST` idzie do kalkulatora, stron, `llms.txt` i FAQ.
Decyzje właściciela z 21.10.2026:

| Co | Jak |
|---|---|
| Kwota główna | duży ZUS z najniższą podstawą (60% prognozy) **i** dobrowolnym chorobowym: 3 902 zł (2026) |
| Dopiski przy kwocie | preferencyjny ZUS około 995 zł, bez chorobowego 0 zł |
| Wzór | 80% podstawy po odliczeniu 13,71%; najdłużej 182 dni; przedsiębiorca po 90 dniach nieprzerwanego ubezpieczenia chorobowego — wcześniejsze, np. z etatu, się wlicza przy przerwie do 30 dni |
| Etat | **kalkulator go nie liczy** — jedno zdanie opisu bez kwot (`ZUS_TEKST.etat`); na etacie zasiłek zależy od pensji, a przełącznik pokazywał przy nim zasiłek przedsiębiorcy |
| Limit 80% B2B / 65% etat | zostaje („jest dobrze"); od 28.10.2026 tam, gdzie tekst podaje limit jako regułę, stoi też `LIMIT_CEU_ZDANIE` — w CEU „Utrata dochodu" 65% także na B2B (OWU v9.8 § 6 ust. 2 pkt 2, § 10 ust. 3; decyzja właściciela) |
| Najwyższe świadczenie | 50 000 zł/mies. — podawane publicznie; liczba z `RYZYKA` w `@ud/wniosek` (`SWIADCZENIE_MAX`), nie wpisana drugi raz |

Zasiłek to kwota **brutto**, a dochód w kalkulatorze — netto. Dlatego tabele
pokazują zasiłek i świadczenie z polisy **obok siebie, bez sumy „ZUS +
polisa"**: suma brutto z netto przekraczała dochód i przeczyła zdaniu, że
ubezpieczenie nie może być korzystniejsze niż praca. Składka jest opisana jako
kwota **razem z opłatą dystrybucyjną** (tak liczy kalibracja, `premium_total`).

**Co rok w styczniu `test/zus.spec.js` robi się czerwony** (`ROK` starszy niż
bieżący). To test, nie bramka w buildzie — nowe kwoty wpisuje się w `zus.ts`
(płaca minimalna, prognoza przeciętnego wynagrodzenia), test sprawdza, że
podstawy wynikają z nich, i skanuje cały build (bez wpisów bloga) na „2 240 zł",
„2 800 zł", „od pierwszego dnia niezdolności", „karencj", „minimum przez N
miesięcy" i „zł / dzień".

### Odkładanie obok składki — „Gdyby odkładać samodzielnie" (od 22.10.2026)

Ile miesięcy odkładania daje równowartość jednego i dwóch miesięcy
świadczenia (pomysł właściciela: klientka uznała 250 zł składki za dużo przy
świadczeniu 10 000 zł). Od 23.10.2026 (decyzja właściciela: „strona ciągnie się
do dołu w nieskończoność") to **druga kolumna karty kalkulatora na
`/kalkulator/`**, nie osobna sekcja: tekst wstępu 1/3, karta 2/3
(`xl:grid-cols-[1fr_2fr]`), w karcie składka | odkładanie, przypisy pod obiema
kolumnami. Obok siebie od 1280 px — przy 1024 px kolumny miały po 290 px
i wyniki łamały się na dwie linie. Na telefonie odkładanie stoi zaraz pod
przyciskiem wniosku.

- `Kalkulator.svelte` z `zOdkladaniem` (tylko `/kalkulator/`) renderuje
  `Odkladanie.svelte` ze świadczeniem i górną granicą składki. Rachunek:
  `src/lib/odkladanie.ts`; pytanie w FAQ strony liczone tym samym kodem.
- **Oprocentowanie stałe: 3% rocznie** (`OPROCENTOWANIE`), bez pola — decyzja
  właściciela. Przy wyniku stoi „przyjmujemy oprocentowanie oszczędności 3%
  rocznie, wpłatę na koniec każdego miesiąca, bez inflacji".
- **Kwota odkładana idzie za GÓRNĄ granicą składki** (w dziesiątkach złotych),
  dopóki klient nie wpisze własnej; „Odkładaj tyle co składka" wraca do niej.
  Górna, nie dolna: z nią odkładanie wychodzi najkrócej, więc porównanie nie
  jest ustawione pod polisę.
- Adresy: `?dochod=30000` ustawia dochód, `?odkladam=250` kwotę (link od
  agenta: `https://utratadochodu.pl/kalkulator/?dochod=12500&odkladam=250#odkladanie`),
  dawne `?swiadczenie=10000` daje dochód 12 500 zł. Czytane tylko z adresu.
  Kalkulator na innych stronach linkuje tu z `?dochod=`.
- **Zdanie „odłożone pieniądze zostają Twoje — składka nie wraca" zostaje**
  przy wyniku, razem z okresem wyczekiwania i wyłączeniami. Bez niego to
  reklama, a nie porównanie. Nie pisz przy świadczeniu „za każdy miesiąc
  niezdolności" (to „od pierwszego dnia" innymi słowami) — przegląd z 22.10.
- Pole i suwak to jedna wartość: wyczyszczone albo przekroczone pole nie
  przestawia wyniku ani suwaka, po wyjściu z pola wraca do liczby, z której
  liczony jest wynik.
- **Nie dopisuj „ile lat na całe 24/60 miesięcy świadczenia".** Przy takim
  horyzoncie o wyniku decyduje założenie o odsetkach, nie rachunek (240 000 zł
  po 250 zł: 80 lat bez odsetek, 36 przy 4% rocznie).
- `liczebnik` żyje w `@ud/zawody/liczebnik` — osobny eksport, żeby wyspa nie
  wciągała do przeglądarki danych wszystkich zawodów.

Pilnuje tego `test/odkladanie.spec.js` (rachunek miesiąc po miesiącu, kwota za
składką i własna, adresy, układ 1/3–2/3 przy 1440 px i kolejność na 390 px,
treść w `.md` i w FAQPage). Kalibrator dalej czyta przedział składki dla
14 400 zł z `kalkulator/index.md` — karta startuje od dochodu 18 000 zł.

### Astro gubi spację przy łamaniu linii obok `{wyrażenia}`

W szablonie `.astro` odstęp z przełamaniem linii **tuż przed albo tuż po
wyrażeniu albo znaczniku** znika: `przez {MIESIECY_WYPLATY}⏎miesiące` dało
„24miesiące", `stawki⏎{OPIS_KALIBRACJI}` — „stawkiz ofert",
`.⏎{ZUS_TEKST.brutto}` — „0 zł.Zasiłek", a `</a>⏎<span>` wychodzi jako
`</a><span>`. Łam linię między dwoma zwykłymi słowami albo dopisz `{' '}`.
Svelte tego nie robi. Na ekranie bloki stoją jeden pod drugim i nic nie
widać, ale w `.md` i w nazwie odnośnika (czytnik ekranu, robot) słowa się
sklejają — stąd „Alergologświadczenie do 500 zł / dzień" na stronach kategorii.

### Dane zawodów: dochód przykładowy, nie limit dzienny

Pole `swiadczenieDzienne` (250–600 zł) przyszło ze starego serwisu i stało na
każdym kafelku stron kategorii jako „świadczenie do 500 zł / dzień". **Limitu
dziennego w ofercie nie ma.** Od 21.10.2026 w `zawody.json` jest
`dochodPrzykladowy` — miesięczny dochód, dla którego strona zawodu liczy
przykład (wartości przeliczone tak, żeby przykłady się nie zmieniły). Na
kafelku stoi pierwsze ryzyko zawodu. Nie przywracaj kwot dziennych.

Pomocniki w `@ud/zawody` (test: `packages/zawody/test/pomocnicy.test.js`):

- `liczebnik(n, [1, 2–4, 5+])` — „43 zawody", nie „43 zawodów".
- `malymi()` zamiast `toLowerCase()` na odmianach i nazwach grup —
  „specjalisty HR", „AI engineera", „IT / tech" zamiast „hr", „ai", „it".
- `pokrewne()` bierze kolejne zawody po bieżącym, z zawinięciem. Pierwsze
  z alfabetu zostawiały 61 ze 188 stron bez odnośnika z tej sekcji.
- `przekierowania()` daje każdą regułę także bez ukośnika na końcu — Pages
  dopasowuje `_redirects` dosłownie i `/stary-adres` kończył się 404.

## Kalkulator — stawka pochodzi z ofert, nie z sufitu

Stawka 1,5% ze starego `Calculator.js` leżała **poniżej najtańszej oferty,
jaką realnie wystawiliśmy**. Przy sumie 14 400 zł serwis obiecywał 216 zł,
podczas gdy faktyczne oferty dawały 291–351 zł. Nie przywracaj jej i nie
wpisuj żadnej stawki „na oko" — na stronie sprzedażowej zaniżona cena to
najgorszy możliwy kierunek błędu.

Liczby siedzą w **`src/lib/kalibracja.json`** i tylko tam. `symulacja.ts` je
importuje, reszta serwisu bierze je z `symulacja.ts`. Ten plik jest pomyślany
tak, żeby dało się go przeliczyć maszynowo — nie wpisuj wartości bezpośrednio
w kodzie.

Od 14.10.2026 liczy je funkcja SQL `ud_kalibracja_stawek()` metodą
**osoby-v1** (sekcja „Kalibrator stawek" niżej, pełny opis
w MODEL-SKLADKI.md). Jednostką jest **osoba** (PESEL), nie wariant — jedna
oferta z sześcioma wariantami ważyłaby inaczej sześć razy więcej niż druga.

| Pole | Skąd |
|---|---|
| `stawka.dol` / `stawka.gora` | najtańsza i najdroższa **osoba** z ofert z 12 miesięcy, w górę do 0,01 p.p. (14.10: 2,02% / 3,22%) |
| `stawka.srodek` | mediana osób, w górę do 0,1 p.p., nie wyżej niż `gora` (2,2%) — żadna strona go dziś nie pokazuje |
| `okresy` | mnożniki z par w jednej ofercie, ≥ 3 osoby, rozrzut ≤ 1,05: 24 → 1,00, 36 → 1,25 |
| `zrodlo` | metoda, okno dat, liczba osób, ofert, wariantów i par — metryczka kalibracji, nie treść strony |

Do bazy stawek wchodzi tylko wariant porównywalny z kalkulatorem: Leadenhall,
samo świadczenie okresowe (bez trwałej i śmierci), 12 rat, okres wyczekiwania
do 21 dni, bez płatnych dodatków (LW144 dozwolony) i **bez klauzuli HIV/WZW** —
ta ma własny mnożnik 1,07, więc wariant z nią zawyżałby górę (stare „2,44%"
było właśnie takim wariantem). Składka **brutto** (`premium_total`, z opłatą
dystrybucyjną) — tyle płaci klient; `ud_skladka_netto` z panelu to podstawa
prowizji, nie cena.

**Składka jest przedziałem, nie liczbą.** Rozrzut 2,02–3,22% jest prawdziwy
i bierze się z wieku, klasy ryzyka i okresu wyczekiwania, o które kalkulator
nie pyta (góra to dziś jedyna osoba po pięćdziesiątce w próbie). Jedna liczba
udawałaby precyzję, której w tym produkcie nie ma.

`kalibracja.json` jest sprawdzany przy imporcie (`sprawdzKalibracje()`
w `symulacja.ts`): brak pola, napis zamiast liczby albo stawka spoza 1–5%
**wywala build**, a Pages zostawia poprzednie wdrożenie. Bez tego zła wartość
budowała się do „NaN zł" na blisko dwustu podstronach. Testy liczą kwoty
z pliku (`kalkulator.spec.js`) — nie wpisuj kwot do testów, bo pierwsza
zmiana stawek zrobi je czerwonymi, a następna sesja „naprawi" je cofnięciem
pliku.

**W treści na stronie nie ma liczby ofert ani wariantów.** Opis metody stoi
w jednej stałej, `OPIS_KALIBRACJI` w `symulacja.ts` („z ofert wystawionych
w ostatnich 12 miesiącach, w wariancie porównywalnym z kalkulatorem: …"),
i stamtąd idzie do kalkulatora, podstron zawodów i ich `llms.txt` (decyzja
właściciela z 14.10.2026: tekst ma opisywać metodę). Konkretna liczba
zestarzałaby się przy pierwszej nowej ofercie, a wtedy kalibrator musiałby
przepisywać treść zamiast samych stawek. Pola `zrodlo` używaj w dokumentacji
i w bramkach kalibratora, nie w zdaniu na stronie.

Na stronie mówimy **„okres wyczekiwania"**, nie „karencja" — w kolumnach bazy
(`wait_accident`, `wait_illness`) i w MODEL-SKLADKI.md termin techniczny
zostaje, ale w treści dla klienta ma być jedno słowo i to właśnie to.

Metoda, dane źródłowe i — ważniejsze — **czego z tych danych policzyć się nie
da** (współczynnika klasy ryzyka, współczynnika wieku, mnożników dla 48 i 60
miesięcy) siedzą w `apps/portal/MODEL-SKLADKI.md`. Zanim ktoś dopisze
któryś z tych współczynników, ma tam przeczytać, dlaczego go nie ma.

Mnożnik klauzuli HIV/WZW to **1,07** (od 28.09.2026, decyzją właściciela;
wcześniej 1,2 z relacji 1,8/1,5 ze starego kalkulatora, niczym niepotwierdzone).
Stoi za nim jedna czysta para z bazy — ten sam wariant z klauzulą LW049 i bez:
składka bazowa 1500 zł wobec 1404 zł. Druga oferta z klauzulą nie rozstrzyga,
bo jej dwa warianty bez klauzuli różnią się ceną przy identycznych widocznych
parametrach (+3% albo +13%). Mnożnik siedzi w `symulacja.ts`, nie
w `kalibracja.json` — jedna para to za mało na przeliczanie maszynowe
i kalibrator go nie rusza.

## Kalibrator stawek — funkcja brzegowa `kalibrator` (od 14.10.2026)

Opis metody i bramek: `apps/portal/MODEL-SKLADKI.md`, część „Kalibrator".
Tu tylko to, co trzeba wiedzieć, zanim się go dotknie.

**Stan na 23.10.2026: WDROŻONE, zadanie cron WŁĄCZONE, tryb `na_sucho`.**
Cron włączony 23.10.2026 decyzją właściciela („włącz cron"); pierwszy przebieg
w poniedziałek 26.10 o 05:40 UTC (6:40 czasu polskiego). Od tego dnia co dzień
roboczy mail z porównaniem na `biuro@utratadochodu.com`, zero zapisów do
GitHuba. Po „wypychaj" właściciela (20.10):

- push `14547bd` — portal z nowymi stawkami na żywej stronie (14 400 zł:
  291–464 zł zamiast 291–351 zł);
- migracja przez MCP jako wersja `20261020104145` (plik w repo przemianowany
  na tę nazwę); md5 treści `ud_kalibracja_stawek` i `ud_kalibracja_uruchom`
  = repozytorium, wykonanie tylko `service_role`, obie tabele z RLS, zadanie
  `kalibracja-stawek` **wyłączone**, tryb `na_sucho`;
- funkcja `kalibrator` v1, `verify_jwt = false`, treść = repozytorium (md5,
  patrz „Wdrażanie przez MCP"); sondy: GET → 405, POST bez tokenu → 401,
  zły token → 401;
- `select public.ud_kalibracja_uruchom();` → HTTP 200, „na sucho: bez zmian",
  strona pokazuje przedział z pliku, mail na `biuro@utratadochodu.com` wyszedł,
  `ud_errors` pusty.

Stawki z żywych danych 20.10 = plik (2,02% / 2,2% / 3,22%, 36 mies. × 1,25),
tylko metryczka urosła: 13 osób, 14 ofert, 29 wariantów, 7 par (w pliku 10 /
11 / 22 / 5 z 14.10). Sama metryczka nie jest zmianą — `zrodlo` w pliku
odświeży się przy pierwszej propozycji ze zmienionymi stawkami.

**Zostaje po stronie właściciela:** około dwóch tygodni na sucho (od
26.10.2026), potem token GitHuba i tryb `propozycja`.

Przepływ: pg_cron `kalibracja-stawek` (pn–pt 05:40 UTC, **powstaje
wyłączone**) → `ud_kalibracja_uruchom()` (token z Vaulta) → funkcja
`kalibrator` → RPC `ud_kalibracja_stawek()` → porównanie z `kalibracja.json`
z gałęzi produkcyjnej. Tryb w `ud_kalibracja_ustawienia.tryb`:

| Tryb | Co robi |
|---|---|
| `wylaczony` | wpis w `ud_kalibracja_przebiegi` i koniec |
| `na_sucho` (domyślny) | codzienny mail z porównaniem na `biuro@utratadochodu.com`; **zero zapisów do GitHuba** |
| `propozycja` | zmiana stawek jako PR z gałęzi `kalibrator/propozycja` do produkcyjnej; **scala właściciel** |

Decyzje właściciela z 14.10.2026: **każda zmiana stawek przez jego
kliknięcie** (nigdy commit prosto na produkcję), góra = najdroższa osoba,
klauzula HIV/WZW poza bazą, tekst na stronie opisuje metodę. Około dwóch
tygodni na sucho przed przełączeniem na `propozycja`.

Rzeczy, których nie upraszczaj:

- **Twarda lista zapisów do GitHuba (`zapisDozwolony()`).** Drzewo z jednym
  wpisem (`kalibracja.json`), commit z jednym rodzicem, gałąź bota, PR z niej
  do produkcyjnej, tytuł i opis PR. Ani scalenia, ani zamknięcia, ani zapisu
  na gałąź produkcyjną, ani Contents API. Test to sprawdza dla każdej drogi.
- **Commit najpierw, gałąź raz.** Propozycja to commit z rodzicem = HEAD
  produkcyjnej i drzewem HEAD z podmienionym plikiem; gałąź bota przestawiana
  jednym ruchem wprost na niego. **Nigdy „reset gałęzi bota na HEAD, potem
  zapis pliku"** — w tej chwili GitHub mógł uznać otwarty PR za scalony, choć
  nic nie weszło (przegląd z 14.10.2026). Scalenie nie cofa niczego innego.
  Otwarty PR na czas aktualizacji dostaje `[NIEAKTUALNE]` i opis bez skrótu;
  końcowy opis dopiero po przestawieniu gałęzi.
- **Nieaktualny PR jest oznaczany.** Gdy dane przestają dawać liczby z
  otwartego PR (bez zmian albo odmowa), tytuł dostaje `[NIEAKTUALNE]`, opis —
  „nie scalaj", a mail — alarm. Nie scalaj PR kalibratora z tym przedrostkiem.
  Ręczne poprawki na gałęzi bota przepadają przy następnej propozycji.
- **Odrzucona propozycja nie wraca.** Skrót stawek i okresów stoi w opisie PR;
  PR zamknięty bez scalenia wycisza te same liczby. Nowe dane — nowy skrót.
  Zamknięcie PR z `[NIEAKTUALNE]` niczego nie wycisza (skrótu w nim nie ma).
- **Dziennik `ud_kalibracja_przebiegi` steruje mailami.** Powtórka odmowy
  i błędu to cały ciąg identycznych wpisów, nie ostatni wpis; mail o
  propozycji liczy się od ostatniego zapisu PR (ten sam numer bywa
  przepisywany); znaczniki uwag lądują w `powod` tylko z wysłanym mailem.
  Nie czyść dziennika ręcznie — kalibrator wyśle wtedy maile od nowa.
- **Nowych okresów (48, 60) kalibrator nie dopisuje** — zgłasza je mailem
  „do decyzji". `MNOZNIK_HIV_WZW` nie jest w pliku i tak ma zostać.
- **Ręczna zmiana stawek w `kalibracja.json` wróci jako PR** do wartości
  z danych przy najbliższym przebiegu w trybie `propozycja`. Zamknięcie tego
  PR bez scalenia ją wycisza.
- **Funkcja SQL wykonywalna tylko przez `service_role`** (`SECURITY INVOKER`,
  `revoke` od anon/authenticated). Plan z 17.09 zakładał `SECURITY DEFINER`
  i klucz anonimowy — to byłby odczyt bazy ofert kluczem z każdego źródła
  strony.

**Push z sesji po scalonym PR kalibratora:** scalenie to commit na gałęzi
produkcyjnej, którego lokalna kopia nie ma — przed pushem dociągnij gałąź
(`git pull --rebase origin claude/portal-rebuild-seo-llm-yz2x4t`), inaczej
push zostanie odrzucony. Nigdy `--force` na tej gałęzi.

### Wdrożenie — kolejność (dopiero po „wypychaj")

Kroki 1–4 wykonane 20.10.2026, krok 5 — 23.10.2026 (stan wyżej).

1. Push (portal z nowymi stawkami, migracja i funkcja w repo).
2. Migracja przez MCP (funkcje bez UPDATE/DELETE w ciele, więc przejdzie);
   sprawdzenie md5 treści funkcji, uprawnień i crona (wyłączony).
3. Wdrożenie `kalibrator` przez MCP: `verify_jwt: false`, pliki
   `source/index.ts` + `_shared/logger.ts`, treść generowana skryptem z repo.
4. Sondy: GET → 405, POST bez tokenu → 401; potem
   `select public.ud_kalibracja_uruchom();` i mail na sucho.
5. Cron włączany za zgodą właściciela:
   `select cron.alter_job((select jobid from cron.job where jobname =
   'kalibracja-stawek'), active := true);`.

Po stronie właściciela: potwierdzić w Cloudflare „Production branch"
projektów `utratadochodu` i `udappnew` (ślady z GitHuba wskazują
`claude/portal-rebuild-seo-llm-yz2x4t`, API Pages jest stąd niedostępne);
opcjonalnie Build watch paths, żeby scalenie samego `kalibracja.json` nie
przebudowywało panelu; po okresie na sucho — token GitHuba (fine-grained,
tylko `aurabroker/ud`, Contents i Pull requests: write) jako sekret
`GITHUB_KALIBRATOR_TOKEN` w Edge Functions → Secrets i przełączenie trybu:
`update public.ud_kalibracja_ustawienia set tryb = 'propozycja';`.

Testy:

```
cd apps/panel && pnpm test:kalibracja-sql      # metoda SQL, 58 przypadków
cd apps/portal && pnpm build && NODE_NO_WARNINGS=1 npx playwright test \
  test/kalibrator.spec.js test/kalkulator.spec.js test/funkcje-brzegowe.spec.js
```

`kalibracja.sql` sprawdza metodę na zamrożonym, zanonimizowanym zestawie
z produkcji (127 wariantów, `kalibracja-fixture.sql`) — oczekiwane liczby
policzyła niezależna implementacja, nie sama funkcja. Każda z 44 mutacji
migracji (każdy filtr z osobna, osoba po kliencie zamiast PESEL-u, składka
netto, zaokrąglenie do najbliższej, środek ponad górę, progi, `SECURITY
DEFINER`, brak `revoke`, stan crona) daje czerwony wynik. Bez binariów Postgresa test
kończy się błędem, nie zielonym wynikiem.

---

## Kto jest kim: ubezpieczyciel, coverholderzy, agent (od 21.10.2026)

**Ubezpieczycielem jest Lloyd’s Insurance Company S.A.** (Bruksela).
**Leadenhall Insurance S.A. i CEU sp. z o.o. to coverholderzy Lloyd’s** —
przedstawiciele ubezpieczyciela w sprawach zawarcia i wykonania umowy
(OWU LW044 § 1 ust. 3, OWU CEU § 1, karty produktu). Aura Expert sp. z o.o. to
agent ubezpieczeniowy (RPU 11229690/A). Do 21.10.2026 serwis nazywał
Leadenhall i CEU ubezpieczycielami — na stronie głównej, w `/jak-to-dziala/`,
w `llms.txt` i w klauzuli RODO. Poprawki w klauzuli i polityce prywatności
zatwierdził prawnik (21.10.2026).

- Nazwy bierz z `firma.ts`: `FIRMA.ubezpieczyciel`, `COVERHOLDERZY`,
  `OPIS_PODMIOTOW`. Stary eksport `UBEZPIECZYCIELE` (lista coverholderów pod
  błędną nazwą) został usunięty i test pilnuje, żeby nie wrócił.
- Szkody w CEU likwiduje WAGAS S.A. w imieniu ubezpieczyciela, nie CEU.
- Nazwa kończąca się na „S.A." albo „sp. z o.o." nie dostaje drugiej kropki.

Pilnuje tego `test/podmioty.spec.js` (także na `/` i `/jak-to-dziala/`).

### Opinie — tylko od potwierdzonych klientów

21.10.2026 zdjęte obie opinie ze strony (właściciel: „nie klienci"); w bazie
mają `ud_review.approved = false`, wiersze zostały. `/opinie/` pokazuje
**wyłącznie** wpisy z polem `potwierdzonoKlienta` (data ISO) w
`src/dane/opinie.json`, dopisywanym ręcznie po sprawdzeniu, że autor zawarł
polisę za naszym pośrednictwem. Strona tak to opisuje — przy formularzu, który
zbiera tylko imię, miasto i zawód, potwierdzenie wymaga dopasowania
w kartotece. `scripts/synchronizuj.mjs` przepisuje opinie z `approved = true`
bez pola `potwierdzonoKlienta` — przed jego użyciem trzeba to obsłużyć
(i tak nie uruchamiaj go w całości, patrz „Nowy artykuł w portalu").

### Ekspert serwisu

`src/lib/ekspert.ts`: „Marek Cieśla — broker ubezpieczeniowy od 2009 roku,
ekspert w zakresie ubezpieczeń utraty dochodu" — słowo w słowo od właściciela
(21.10.2026). Nie dopisuj tytułów, uprawnień ani zdjęcia, których właściciel
nie podał. Ten sam węzeł `Person` (`ekspert()` w `seo.ts`) jest autorem
`BlogPosting` każdego wpisu i stoi w JSON-LD `/o-nas/` pod `#ekspert`; ramka
pod wpisem linkuje do `/o-nas/#ekspert`. **Do potwierdzenia u prawnika:**
„broker" przy osobie obok spółki działającej jako agent.

## Zakażenie HIV/WZW nie jest wyłączeniem

OWU LW044, LW046 i LW047 zakażenia HIV ani WZW **nie wyłączają** —
niezdolność do pracy, do której doprowadzi, ocenia się na zasadach ogólnych.
Warunki szczególne LW048 (MEDICA) i LW049 (MEDICARE) nie są warunkiem
ochrony, tylko dokładają osobne świadczenie za samo zakażenie po
niezamierzonym kontakcie z krwią lub płynami ustrojowymi w pracy albo przy
ratowaniu życia:

- jednorazowa wypłata — przy HIV, gdy test po 6 miesiącach od kontaktu
  potwierdzi zakażenie; przy WZW typu B lub C po 12-miesięcznym okresie
  wyczekiwania, liczonym od dodatniego testu,
- zwrot kosztów leków antyretrowirusowych do 5 000 zł i konsultacji
  z badaniami do 2 000 zł,
- warunek: niezwłocznie wdrożona procedura poekspozycyjna.

Do 28.09.2026 serwis twierdził odwrotnie — lista na `/wylaczenia/`,
`llms.txt` i opisy 24 zawodów w `packages/zawody/data/tresci.json`
(„bez klauzuli zakażenie jest wyłączone"). Pilnuje tego
`test/wylaczenia.spec.js`, który czyta z builda wszystkie pliki `.md`
i `llms.txt`; na starych tekstach wywala się na szesnastu zdaniach.

W panelu pozycja „zakażenia wirusem HIV lub WZW podczas pracy" w „Istotnych
informacjach o warunkach oferty" (strona oferty i PDF podsumowania) stoi
tylko wtedy, gdy któryś wariant ma `parsed_raw.covers_hiv_wzw` albo objętą
pozycję `hiv_wzw` w `extras` — `coversHivWzw()` w `offerConditions.js`.
Wcześniej stała w każdej ofercie, także w 18 z 20 bez klauzuli. Test:
`node scripts/test-extras.mjs` w `apps/panel`.

### Lista `/wylaczenia/` sprawdzona z sześcioma OWU

28.09.2026 lista została porównana z OWU Leadenhall (LW044, LW046, LW047)
i CEU (Utrata Dochodu, LOI Premium, dla zatrudniających). Wypadły dwie
pozycje, których nie wyłącza żadne z nich: „Następstwa wad wrodzonych"
(CEU wymienia wady wrodzone tylko przy klauzuli wypłaty od pierwszego dnia —
wtedy okres oczekiwania wraca do 30 dni) i „Zabiegi medycyny estetycznej".

Psychiatria różni się między towarzystwami i strona mówi to wprost:
Leadenhall wyłącza niezdolność, gdy zaburzenie jest **jedyną** przyczyną,
CEU — gdy jej przyczyną była depresja albo podobne rozpoznanie, bez tego
zastrzeżenia. Wcześniej stało, że wyłączenie obejmuje też zaburzenie wtórne
wobec choroby somatycznej, czyli odwrotnie niż w Leadenhall.

Przed dopisaniem pozycji do tej listy sprawdź ją w tekście OWU — strona jest
pisana pod cytowanie przez modele językowe, więc błąd wychodzi poza serwis.
Pilnuje tego `test/wylaczenia.spec.js`.

**23.11.2026 — druga weryfikacja, po pytaniu właściciela „dlaczego nie ma
informacji o ciąży?”.** Na liście brakowało **ciąży i porodu**, wyłączonych we
wszystkich sześciu OWU (Leadenhall § 11 ust. 1 lit. g z powikłaniami innymi niż
uszkodzenia ciała; CEU § 18 pkt 7, LOI Premium § 13 pkt 7 — wyłączenie
bezwzględne), **zwyrodnień** w Leadenhall (§ 9 ust. 3–4, § 7 ust. 2; MEDICA
i MEDICARE 30% przez 12 miesięcy) i **pracy na wysokości > 2 m, pod ziemią, pod
wodą, na morzu i w służbach ratowniczych** w CEU (§ 18 pkt 2). Poprawione też:
terroryzm (wyłączony tylko z bronią jądrową, chemiczną albo biologiczną),
depresja w Leadenhall (OWU jej nie wymieniają z nazwy — lista z § 9 ust. 5),
krok wniosku z aktywnościami (`zdrowie`, nie „zakres”) i dwa zdania bez źródła
(„najczęstsza przyczyna odmowy”, „zgłoszenie zwykle kończy się zwyżką”).
**Lista żyje teraz w `src/lib/wylaczenia.ts`** — każda pozycja ma pole `zrodla`
z paragrafami, strona je pokazuje, a `llms.txt` bierze z tego pliku
`WYLACZENIA_KROTKO`. Pozycja bez paragrafu nie wchodzi. „Wyłączenia” są od
23.11.2026 w menu głównym (od 1024 px; na telefonie menu nie ma, został przycisk
„Zobacz, co nie jest objęte” na stronie głównej) i w stopce (kolumna
„Ubezpieczenie” i dolny pasek — decyzja właściciela). OWU „dla zatrudniających”
2.6 ma w § 18 pkt 2 „2 metrów nad poziomem morza” (w pozostałych: „gruntu na
zewnątrz budynku”), a definicja niebezpiecznej aktywności odsyła do § 20 zamiast
§ 19 — to błędy w samym OWU, zgłoszone właścicielowi.

---

## Granice wniosku — waga, wzrost, sumy (od 12.10.2026)

11.10.2026 przez kreator przeszedł wniosek z wagą **1000 kg**, świadczeniem
**500 000 000 zł miesięcznie** i sumą śmierci **99 999 999 zł** (do tego
telefon `123123123`). Nikt tego nie zatrzymał: `min`/`max` w HTML-u działają
tylko przy natywnej wysyłce formularza, a kreator wysyła sam i swoją walidacją
wagi ani wzrostu nie dotykał; `form-submit` zapisywał, co przyszło.

Granice ustalił właściciel:

| Pole | Granica |
|---|---|
| wzrost | 100–250 cm (minimum z dawnego atrybutu `min`) |
| waga | 30–200 kg (j.w.) |
| świadczenie miesięczne (okresowa niezdolność) | do 50 000 zł |
| trwała niezdolność | do 10 000 000 zł |
| śmierć / inwalidztwo (NW) | do 10 000 000 zł |

Granica jest dozwolona, złotówka wyżej — nie. Waga i wzrost zostają
**nieobowiązkowe**; wpisane muszą się mieścić.

Liczby stoją w **dwóch miejscach**: `packages/wniosek/src/schemat.js`
(`RYZYKA[].max`, `GRANICE_CIALA`) i `supabase/functions/form-submit/index.ts`
(`GRANICE_SUM`, `GRANICE_CIALA`). Decyduje funkcja — kreator da się obejść.
`test/wniosek-granice.spec.js` ładuje prawdziwe źródło funkcji i sprawdza
**zachowaniem**, że każda granica ze schematu jest po tamtej stronie ta sama
(na granicy 200, złotówkę wyżej 400). Zmiana granicy = obie strony w jednym
commicie i wdrożenie funkcji.

Rzeczy, których nie upraszczaj:

- **Funkcja czyta liczby ściśle (`liczbaScisla`), nie przez `parseAmount`.**
  Ten bierze PIERWSZĄ liczbę z napisu: „5e8" czyta jako 5, „50000abc" jako
  50 000 — oba przeszłyby granicę i trafiły do bazy w tej postaci. Przyjmuje
  tylko liczbę albo napis: tablica `[1, 500000000]` po `String()` to
  „1,500000000", czyli 1,5.
- **Do kolumny idzie odczytana liczba, nie napis z żądania.** Inaczej
  przechodzą BOM, odstępy w środku czy „50000.000…0001" (po odczycie równe
  granicy, w bazie dłuższe). Pole z samymi odstępami idzie jako puste.
- **Kwota przy niewybranym ryzyku nie idzie do kolumny** (zostaje
  w `form_data`). Pole w kreatorze zostaje wypełnione, gdy ktoś wpisze sumę
  i odznaczy ryzyko — bez tego taki wniosek dostawałby 400 za kwotę, której
  klient nie chce.
- Odmowa za granice zapisuje wpis w `ud_errors` („Wniosek poza granicami: …",
  z IP). Kreator nie przepuszcza takich wartości, więc każdy taki wpis to
  obejście kreatora albo stara wersja strony w czyjejś karcie.
- Brama obciążeniowa (`obciazenie-formularza.mjs`) wypełnia pola wartościami
  realistycznymi (80 kg, 180 cm, 10 000 zł/mies.). Wcześniej wpisywała 15 000
  do wagi i 300 000 zł jako świadczenie miesięczne — i przechodziła.

**Stan na 12.10.2026:** funkcja wdrożona jako `form-submit` **v25** (treść
z repozytorium; sonda z fałszywym tokenem → 400, brama obciążeniowa 16/16
przeciw v25). Kreator z granicami wchodzi razem z portalem — do tego czasu
żywa strona przepuszcza takie wartości do funkcji, a ta odpowiada 400
z komunikatem. W `liczbaScisla` produkcja ma NBSP i BOM wpisane jako znaki,
repozytorium — jako `\u00A0\uFEFF`; to ten sam wzorzec, nie różnica w kodzie.

Czego granice NIE obejmują (świadomie, do osobnej decyzji): kwot klauzul NW
(w kreatorze z listy, funkcja ich nie sprawdza), pól B2B, długości pól
tekstowych i numerów telefonu typu `123123123`.

---

## Ankieta rozszerzona — kontrakt z funkcją brzegową to `hs_<klucz>`

Przy sumie „trwałej niezdolności" **powyżej 1 000 000 zł** kreator pokazuje
dodatkowe dwadzieścia pytań (`HEALTH_SURVEY_GROUPS` w `packages/wniosek/src/ankieta.js`).

**Funkcja brzegowa czyta je WYŁĄCZNIE z pól `hs_<klucz>` o wartości `tak`/`nie`,
a szczegóły z `hsd_<klucz>`.** Inne nazwy są dla niej niewidzialne. Tak samo
wysyła ankietę panel przy ręcznym wprowadzaniu klienta — to jeden kontrakt,
nie dwa.

Co się dzieje, gdy kreator wyśle gołe `weight_change: 'yes'`:

1. `form-submit` zbiera ankietę po prefiksie `hs_` → zero trafień.
2. Bramka „suma powyżej progu i pusta ankieta" → **HTTP 400** z komunikatem
   „wymagana jest pełna ankieta medyczna. Odśwież formularz i wypełnij
   wszystkie pytania".
3. Klient, który właśnie wypełnił dwadzieścia pytań, dostaje polecenie
   wypełnienia ich jeszcze raz. **Wniosku nie da się złożyć** — i to przy
   najwyższych sumach, czyli najdroższych wnioskach.

Formularz wygląda przy tym na sprawny na każdym ekranie, więc żaden test
oparty na DOM-ie tego nie łapie. Pilnuje tego `test/wniosek-ankieta.spec.js`,
który czyta kontrakt **z pliku funkcji brzegowej**, a nie z przepisanej kopii —
kopia rozjechałaby się przy pierwszej zmianie po tamtej stronie i test
pilnowałby własnego wyobrażenia zamiast produkcji.

### Czego nie wolno dopisać do `POLA_LOGICZNE`

Ośmiu nazw ze starego formularza: `weightChange`, `takesMeds`,
`pendingDiagnosis`, `disabilityCongenital`, `smoker`, `eventHospitalization`,
`eventSickLeave30`, `eventFurtherDiagnosis`.

Nowy kreator nie ma pól o tych nazwach — pyta o to samo pod kluczami
`weight_change`, `takes_meds` i tak dalej. Dopóki stały w `POLA_LOGICZNE`,
normalizacja w `doWysylki()` wpisywała im `"No"`, bo pola o takiej nazwie
w stanie kreatora nie ma. Funkcja czyta `body.weightChange ?? body.weight_change`,
a `??` przepuszcza `"No"` — to nie jest `null` ani `undefined` — i po prawdziwą
odpowiedź nigdy nie sięgała. Klient zaznaczał „tak" przy hospitalizacji,
a do bazy szło „nie".

**Fałszywe „nie" na deklaracji zdrowotnej jest gorsze niż puste pole.** Puste
underwriter dopyta; „nie" przyjmie, a przy szkodzie zrobi się z niego zarzut
zatajenia.

Z tego samego powodu pozycje ankiety **startują puste, nie na „nie"**,
a walidacja wymaga świadomej odpowiedzi na każdą z dwudziestu. Wyjątkiem są
cztery klucze wspólne z podstawową siódemką (`med_heart`, `med_diabetes`,
`med_stomach`, `med_neuro`) — to jedno pytanie zadane w dwóch miejscach,
związane jednym stanem, więc dziedziczy domyślne „no" stamtąd i nie zbiera
drugiego opisu.

### Siedem pozycji bez własnej kolumny — to nie jest brak

`med_thyroid`, `med_urinary`, `med_respiratory`, `med_oncology`,
`med_spine_degenerative`, `med_allergy`, `med_other` nie mają kolumny boolean
i mieć nie muszą. Komplet dwudziestu odpowiedzi razem z opisami ląduje
w `ud_clients.form_data.health_survey`; kolumny płaskie to skrót dla
underwritera na trzynaście pozycji, które miały je wcześniej.

Mapa `HEALTH_SURVEY_COLUMNS` w funkcji brzegowej trzyma jeden wyjątek:
`med_locomotor` → `med_bones`. **Nie zmieniaj klucza `med_locomotor`
w `ankieta.js` na `med_bones`** — mapa go wtedy nie rozpozna i ankieta straci
pierwszeństwo nad odpowiedzią z podstawowej siódemki.

### Funkcja brzegowa w repozytorium bywa starsza niż wdrożona

Zanim cokolwiek wdrożysz z `supabase/functions/`, porównaj z produkcją przez
`get_edge_function` — **treść, nie numer wersji**. W repozytorium leżała kopia
`form-submit` sprzed v20, bez `form_data`, bez zbiórki `hs_*`, bez obu bramek
walidacyjnych i z `yesNo()`, który nie przyjmował małych liter. Jej wdrożenie
skasowałoby to wszystko na produkcji. To samo dotyczy dziś `review-admin`
(patrz „Funkcje brzegowe — kto może je wołać").

Numer wersji rośnie także wtedy, gdy nikt nie wdraża kodu: wpisanie sekretu
w Edge Functions → Secrets podbiło 24.09 licznik **wszystkim** funkcjom o jeden,
przy identycznym `ezbr_sha256`. Od 12.10: `form-submit` v25 — granice wniosku
(sekcja „Granice wniosku"); v24 to v23 podbita sekretem. Stan na 28.09: `form-submit` v23 — od tej wersji
bez „Okresowej niezdolności" i jej kwoty wniosek dostaje 400 (wcześniej blokowana
była tylko sama „Trwała", więc przechodził wniosek z samą śmiercią / inwalidztwem).
Kreator ma tę samą regułę: okresowa jest zaznaczona na stałe (`podstawowe: true`
w `RYZYKA`).

---

## Szkice wniosków — lejek bez danych osobowych, kontakt tylko za zgodą

Plan: `PLAN-NIEDOKONCZONE-WNIOSKI.md`. Dziś (01.10.2026) e-mail i telefon są
w **pierwszym** kroku kreatora (`kontakt`), a nie w ostatnim — kto odpadnie
w środku, zostawia kontakt. Kroki: `kontakt` → `dane` → `zakres` → `zdrowie` →
`zgody`. Liczbę kroków w tekstach bierz z `krokiSlownie()` (`@ud/wniosek`),
nie wpisuj słowem.

**Szkic** (`ud_wnioski_szkice`) powstaje po zaliczeniu kroku `kontakt` i rośnie
o krok po każdym kolejnym. `ostatni_krok` to ostatni **zaliczony** krok:
`kontakt` tuż po utworzeniu, `zgody` wyłącznie po udanej wysyłce wniosku.
Odpadnięcie „na kroku dane" to więc szkic z `ostatni_krok = 'kontakt'`.

### Co wolno zapisać w szkicu, a czego NIGDY

| Zawsze | Tylko za zgodą | Nigdy |
|---|---|---|
| numer kroku, daty, skrót IP (do 24 h) | imię, e-mail, telefon | PESEL, `med_*`, `hs_*`, `hsd_*`, jakiekolwiek odpowiedzi z ankiety |

Dane o zdrowiu z wniosku, którego ktoś nie wysłał, nie mają podstawy prawnej —
zgoda z art. 9 RODO pada dopiero w ostatnim kroku. Dlatego tabela **nie ma
kolumn** na PESEL ani ankietę, a ograniczenie `szkic_kontakt_tylko_za_zgoda`
w bazie odrzuca wiersz z e-mailem bez zgody — nie tylko kod funkcji. Funkcja
`wniosek-szkic` czyta z żądania wyłącznie pola z nagłówka pliku; reszta ciała
jest ignorowana. Nie dopisuj tam odczytu `pesel` ani `med_*` (test to łapie).

- **Zgoda** to osobny checkbox w kroku `kontakt`: **niezaznaczony**, nie
  warunkuje dalszej części wniosku. Treść: `ZGODA_KONTAKT` w `schemat.js`
  (wersja + tekst). Przeglądarka wysyła tylko **wersję**, a treść do bazy
  dopisuje funkcja z własnej mapy `ZGODY` — rozliczalność (art. 7 ust. 1 RODO)
  opiera się na tym, co zna serwer. Zmiana treści = nowa wersja w obu miejscach;
  `szkice.spec.js` pilnuje, żeby tekst się zgadzał.
- **E-mail zachęcający do dokończenia wniosku to marketing bezpośredni**
  (art. 398 Prawa komunikacji elektronicznej) — bez zgody nie piszemy i nie
  dzwonimy. Zostaje anonimowy lejek.
- **Identyfikator szkicu żyje w pamięci komponentu**, nie w `sessionStorage` ani
  w ciasteczku: zapis w urządzeniu na potrzeby lejka wymagałby zgody
  (art. 399 PKE). Przeładowanie strony zaczyna nowy szkic.
- **Retencja:** `ud_wnioski_szkice_retencja()` (pg_cron 02:20 UTC) usuwa szkice
  nieaktywne od 30 dni, zostawiając sumę tydzień × krok w
  `ud_lejek_wniosku_archiwum`, żeby lejek nie urywał się po miesiącu.
  Po wysłaniu wniosku dane kontaktowe znikają ze szkicu od razu.

### Szkice NIE są leadami (od 02.10.2026)

Przez jeden dzień tablica Kanban pokazywała szkic ze zgodą jako lead. Decyzja
właściciela z 02.10.2026: porzucone wnioski nie wpadają do kolumn — zostają na
liście „Niedokończone", a zakładka w menu miga na czerwono, dopóki czeka tam
kontakt bez „Obsłużony". Wyzwalacz na `ud_wnioski_szkice` został zdjęty
(migracja `…_leady_kanban_3_sprzedaz.sql`), więc **ani `ud_clients`, ani
`ud_wnioski_szkice` nie mają wyzwalaczy od tablicy** — test SQL tego pilnuje.
Nie dokładaj go z powrotem „żeby lead przeszedł na klienta": klient staje się
leadem przy najbliższej synchronizacji.

### „Wystrzel i zapomnij" — szkic nigdy nie zatrzymuje wniosku

Wniosek to jedyna ścieżka, którą wpływają pieniądze (patrz ABSOLUTE_RULE). Każde
wywołanie `wniosek-szkic` z kreatora: bez `await` na ścieżce przejścia dalej,
limit 3 s (`AbortController`), błąd połykany. Kolejność przy wysyłce bez zmian:
`form-submit` → znacznik `ud:wniosek` → `/podziekowanie/`; oznaczenie szkicu
jako ukończonego idzie z `keepalive` **po** znaczniku i nigdy nie jest warunkiem
przekierowania. Pilnuje tego scenariusz **C3** w `obciazenie-formularza.mjs`
(szkic: 500 / zerwane połączenie / brak odpowiedzi → wniosek i tak przechodzi).

**Nie dokładaj `await` na szkicu, nie wiąż przejścia do kolejnego kroku z jego
odpowiedzią i nie wołaj go z `form-submit`.** `form-submit` nie ma w tym planie
żadnej zmiany i tak ma zostać.

### Turnstile: dwa widgety, każdy ze swoim cyklem życia

Krok `kontakt` ma własny widget (`appearance: 'interaction-only'` — niewidoczny,
dopóki Cloudflare nie zażąda kliknięcia) z tokenem na **szkic**; krok `zgody`
ma drugi, z tokenem na **wniosek**. Token jest jednorazowy, więc jeden widget
z `reset()` w środku kreatora mógłby zostawić końcówkę bez świeżego tokenu.

Widget jest montowany przy wejściu w krok i **zdejmowany przy wyjściu**
(sprzątanie w `$effect`). Wcześniej uchwyt zostawał w pamięci i po
`Wstecz` → `Dalej` kontener ostatniego kroku był pusty — po wygaśnięciu starego
tokenu (300 s) przycisk „Wyślij" odpowiadał „Potwierdź, że nie jesteś robotem",
choć nie było czego kliknąć. Test: `wniosek.spec.js`, „widżet ostatniego kroku
montuje się przy KAŻDYM wejściu".

### Wycofanie zgody

Link w mailu prowadzi na `/wycofaj-zgode/#id=…&sig=…` — **fragment, nie
zapytanie**: nie wychodzi do serwera ani do `page_location` w analityce.
Strona sama woła `wniosek-szkic` (`akcja: 'wycofaj'`, podpis HMAC SHA-256 z
`SZKIC_HMAC_SECRET`). GET na funkcji niczego nie robi (skaner linków w skrzynce
nie wycofa zgody za klienta); mail ma też `List-Unsubscribe` + `List-Unsubscribe-Post`
(RFC 8058) wskazujące POST na funkcję.

### Przypomnienie e-mailem — czego w liście NIE MA

`wniosek-przypomnienie`: jeden mail, 3 h po ostatniej aktywności, szkice
z ostatnich 7 dni, **jeden mail na adres na 30 dni** (egzekwuje funkcja SQL
`ud_wnioski_do_przypomnienia`, która przy okazji zamyka szkice z e-mailem
istniejącym już w `ud_clients`). Szkic jest „zajmowany" przed wysyłką; przy
porażce Resend wraca do puli, a funkcja kończy po pierwszym błędzie.

W liście **nie ma imienia z formularza** (pole wpisuje odwiedzający — bez filtra
to kanał do rozsyłania cudzych treści naszym nadawcą, por. `div-send-email`)
i **nie ma informacji, na którym kroku klient przerwał** („zatrzymałeś się na
ankiecie zdrowotnej" to już informacja o zdrowiu). Nie dopisuj ani jednego,
ani drugiego — `przypomnienie.spec.js` sprawdza treść z imieniem
`<script>…` i krokiem `zdrowie`.

Nadawca: `UtrataDochodu <info@utratadochodu.pl>`, reply-to `info@utratadochodu.pl`
(decyzja właściciela 01.10.2026). **Domena `utratadochodu.pl` musi być
zweryfikowana w Resend** (SPF/DKIM) — pozostałe funkcje wysyłają z
`utratadochodu.com`. Bez tego Resend odmówi, a w `ud_errors` pojawi się wpis
`Resend odmówił wysyłki (HTTP 403)`.

### Wdrożenie i włączenie — kolejność

**Stan na 01.10.2026:** kroki 1–3 wykonane na produkcji. Migracja zastosowana
jako wersja `20261001101112` (plik w repo nosi tę samą nazwę), `SZKIC_HMAC_SECRET`
wpisany, `wniosek-szkic` i `wniosek-przypomnienie` wdrożone (v1, `verify_jwt =
false`), domena `utratadochodu.pl` zweryfikowana w Resend. Sondy z zewnątrz:
GET → 405, `wycofaj` ze złym podpisem → 403 (dowód, że sekret jest; bez niego
byłoby 503), `start` z fałszywym tokenem → 400, przypomnienie bez tokenu → 401,
pełna ścieżka crona przez `ud_wnioski_przypomnienia()` → `200 {"ok":true,
"kandydatow":0,"wyslano":0}`. Treść zgody `v1-2026-10` zaakceptowana
przez prawnika bez zmian (01.10.2026), zadanie `wnioski-przypomnienia` **włączone**
(co godzinę o :10), `ZGODA_ZATWIERDZONA = true` w panelu. **Zostają:** portal
(krok 4) i prawdziwy przebieg z żywej strony (krok 6). Klauzula informacyjna
i polityka prywatności (nowe cele, 30 dni, skrót IP) też zaakceptowane przez
prawnika (potwierdzenie właściciela, 01.10.2026) — zmiana którejkolwiek z tych
treści wymaga ponownej akceptacji.

1. Migracja `20261001101112_wnioski_szkice.sql` (zadanie `wnioski-przypomnienia`
   powstaje **wyłączone**).
2. Sekret `SZKIC_HMAC_SECRET` w Edge Functions → Secrets (dowolny losowy ciąg,
   np. 32 bajty hex). **Bez niego `wniosek-szkic` odmawia** (503 + `ud_errors`):
   zgoda, której nie da się cofnąć linkiem, nie jest zbierana. Do przypomnień
   potrzebny jest też klucz Resend (`RESEND_API_KEY` albo `RESEND2_API_KEY`).
3. Wdrożenie `wniosek-szkic` (`verify_jwt = false`, razem z `_shared/logger.ts`
   i `_shared/szkic-podpis.ts`) i `wniosek-przypomnienie` (`verify_jwt = false`) —
   treść generuj skryptem z pliku w repo (patrz „Wdrażanie przez MCP").
4. Dopiero potem portal. Kreator wołający nieistniejącą funkcję nic nie psuje
   (szkic jest dodatkiem), ale lejek zacznie się zbierać dopiero po kroku 3.
5. **Przypomnienia włączone 01.10.2026 po akceptacji treści zgody przez prawnika**
   (wykonane; przy zmianie treści zgody wyłącz je z powrotem tą samą funkcją,
   `active := false`, do czasu nowej akceptacji):
   `select cron.alter_job((select jobid from cron.job where jobname =
   'wnioski-przypomnienia'), active := true);` oraz `ZGODA_ZATWIERDZONA = true`
   w `apps/panel/src/routes/panel/niedokonczone/+page.server.js` (do tego czasu
   panel pokazuje ostrzeżenie, że z listy nie wolno kontaktować).
6. Po wdrożeniu **jeden prawdziwy przebieg z żywej strony** (sonda z fałszywym
   tokenem nie dowodzi, że sekret Turnstile pasuje do widżetu): porzucić na
   kroku 3 i sprawdzić wiersz w `ud_wnioski_szkice`; po włączeniu przypomnień —
   mail po 3 h, link wycofania usuwa dane.

### Testy

```
cd apps/portal && pnpm build
NODE_NO_WARNINGS=1 npx playwright test test/szkice.spec.js test/przypomnienie.spec.js \
  test/wniosek.spec.js test/funkcje-brzegowe.spec.js
node test/obciazenie-formularza.mjs          # 17/17 (A:3, B:2, C:4, C2:1, C3:3, C4:1, D:3)
cd ../../packages/wniosek && pnpm test
cd ../../apps/panel && pnpm test:lejek
```

`szkice.spec.js` i `przypomnienie.spec.js` ładują **prawdziwe źródło** funkcji
brzegowych (zdejmują typy, wycinają importy) i uruchamiają je z atrapami
Supabase i Resend; atrapa bazy odtwarza ograniczenia tabeli. Pomocniki:
`test/pomocnicy-funkcji.js`.

---

## Panel — kod dostępu do oferty to 4 ostatnie cyfry PESEL-u

**Kodu SMS-em nie wysyłamy.** Klient dostaje e-mail z linkiem, a hasłem są
cztery ostatnie cyfry jego PESEL-u — ten sam ciąg, którym Leadenhall szyfruje
pliki oferty. Klient zna go z dowodu, więc nie ma czego dowozić drugim kanałem.
(SMS, który od 12.10.2026 idzie po e-mailu, jest samym zawiadomieniem — patrz
niżej.)
Sprawdzone na danych: wszystkie 17 ofert z ustawionym kodem miało go równy
`right(pesel, 4)`, zero wyjątków.

Wcześniej `sendOfferToClient()` przy braku kodu losowało PIN i wysyłało go
SMS-em. Bez SMS-a losowy kod to oferta, której klient nie ma jak otworzyć,
a e-mail obiecujący PESEL byłby nieprawdą — dlatego zamiast fallbacku są dwie
bramki i **wysyłka się nie odbywa**, gdy:

- klient nie ma PESEL-u w kartotece (`ud_clients.pesel`),
- kod przy ofercie jest inny niż `right(pesel, 4)`.

Obie rzucają wyjątek z instrukcją dla agenta; `+page.server.js` pokazuje go
jako `fail(400)`. To jest celowe: lepiej, żeby agent poprawił kartotekę, niż
żeby klient dostał list z hasłem, którego nie zna.

Treść mówiąca o haśle stoi w **trzech miejscach i musi być zgodna**:

| Plik | Co tam jest |
|---|---|
| `src/lib/server/templates.js` | e-mail do klienta — wersja HTML i tekstowa, obie |
| `src/routes/offer/[token]/+page.svelte` | podpowiedź nad polem na stronie oferty |
| `src/routes/panel/offer/[id]/+page.svelte` | opis kodu dla agenta |

### SMS „wysłaliśmy do Ciebie ofertę" (panel v.0.68, 12.10.2026)

Panel v.0.67 tego SMS-a nie ma — numer wersji mówi, czy wdrożenie już go
niesie (widać go pod nazwą konta w nagłówku, na stronie logowania i w `/health`). Decyzja właściciela: po **wysłanym** e-mailu z ofertą klient dostaje SMS
`SMS_OFERTA` z `src/lib/server/smsOferta.js` — „Wlasnie wyslalismy do Ciebie
oferte. Sprawdz maila (takze folder Spam)" i telefon. Przez SMSAPI
(`lib/server/sms.js`), numer z oferty, a bez niego z kartoteki klienta.

- **Bez linku i bez kodu.** Kod to PESEL (wyżej), a link w SMS-ie od
  nieznanego nadawcy uczy klikać w linki z SMS-ów — na tym nawyku żerują
  oszuści. Dlatego podpis „UtrataDochodu:", nie „UtrataDochodu.pl:" — telefon
  robi odnośnik także z gołej domeny. Test to sprawdza.
- **Bez polskich znaków.** Z nimi SMS przechodzi na UCS-2 (70 znaków na część
  zamiast 160) i ta sama treść kosztuje dwa SMS-y. Test pilnuje jednej części.
- **Tylko po `email.sent`** — „wysłaliśmy ofertę" przy odrzuconym mailu byłoby
  nieprawdą. SMS nie decyduje o statusie „Wysłana": porażka SMSAPI nie cofa
  wysyłki, trafia do `ud_send_log` (kanał `sms`) i na stronę oferty.
- Numer tylko polski (`numerDoSms`, 9 cyfr z opcjonalnym 48/+48/0048).
  Zły numer przy ofercie nie zasłania dobrego z kartoteki. Zagraniczny albo
  ucięty — SMS się nie wysyła i strona oferty mówi dlaczego.
- **Nadawca to `SMSAPI_SENDER`**, a bez niej domyślne „Info". W `wrangler.toml`
  panelu tej zmiennej nie ma, a przy sekcji `[vars]` zmienne jawne z panelu
  Cloudflare są pomijane — sprawdź w Ustawieniach → SMS, kto jest nadawcą
  i czy jest na liście zatwierdzonych w SMSAPI.
- W trybie `SMSAPI_TEST=1` SMSAPI odpowiada jak przy wysyłce, więc strona
  oferty i `ud_send_log` pokazują „wysłany", choć nic nie wyszło.

Test: `pnpm test:sms` w `apps/panel`. Diagnostyka SMSAPI (test wysyłki
w Ustawieniach, sonda w `health.js`) i filtr kanału w Wysyłkach znów obsługują
żywą ścieżkę — nie kasuj ich.

### Przypomnienie SMS o ofercie bez odpowiedzi (panel v.0.69, 12.10.2026)

Decyzja właściciela: „ludzie, co dostali ofertę i cisza — musimy się
przypomnieć". Jeden SMS `SMS_PRZYPOMNIENIE` („Kilka dni temu wyslalismy Ci
oferte ubezpieczenia na e-mail. Masz pytania? Chetnie pomozemy: 504 400 901"),
te same zasady co przy SMS-ie o ofercie: bez linku, kodu i polskich znaków.

Podział pracy:

| Kto | Co |
|---|---|
| `ud_oferty_do_przypomnienia(3, 30)` (SQL, tylko odczyt) | kogo: oferta `sent`/`viewed` przypięta do klienta, 3–30 dni po wysyłce, bez wyboru wariantu i bez pytania klienta po wysyłce (przy którejkolwiek jego ofercie), nie w archiwum, najnowsza oferta klienta, klient nic nie kupił ani nie wybrał w **innej** ofercie, lead nie w Wygrany/Przegrany i niezarchiwizowany, o tej **wersji** jeszcze nie przypominaliśmy |
| `POST /api/cron/przypomnienia-ofert` (panel) | wysyłka przez SMSAPI — token SMSAPI jest tylko w panelu |
| `ud_oferty_przypomnienia()` + pg_cron `oferty-przypomnienia-sms` (`25 * * * *`) | woła panel z nagłówkiem `x-cron-token` z Vaulta (wzorzec `edge_cron_token`) |

Listę „na sucho" — kto dostałby SMS teraz — daje
`select * from public.ud_oferty_do_przypomnienia();` (nic nie wysyła).

**Zasada nadrzędna: dwa SMS-y są gorsze niż żaden.** Gdy nie wiadomo, czy SMS
wyszedł, oferta zostaje zajęta i nikt nie próbuje drugi raz. Rzeczy, których
nie upraszczaj (`przypomnieniaOfert.js`):

- **Token z Vaulta sprawdzany przed czymkolwiek** (`edge_cron_token_matches`).
  Endpoint nie ma sesji agenta — bez tokenu każdy znający adres rozsyłałby
  SMS-y naszym nadawcą.
- **Oferta jest zajmowana warunkowym UPDATE-em przed wysłaniem**
  (`przypomnienie_wersja`), więc dwa nakładające się wywołania nie wyślą
  dwóch SMS-ów. Nowa wersja oferty (ponowna wysyłka) może dostać własne
  przypomnienie, ta sama — nigdy drugie. Zajęcie **sprawdza jeszcze raz**
  wersję, status, wybór, decyzję i archiwum: lista kandydatów jest sprzed
  kilku sekund, a „Kilka dni temu wysłaliśmy" minutę po ponownej wysyłce
  oferty byłoby nieprawdą.
- **Przed SMS-em w `ud_send_log` staje wpis `pending`; bez niego SMS nie
  wychodzi.** Wywołanie, które padnie po wysłaniu, zostawia `pending` — ten
  blokuje ponowienie i liczy się do limitu na numer. Zajęcie bez wpisu
  z TEGO zajęcia (padło przed wpisem) baza po godzinie oddaje do puli —
  wpisy z wcześniejszych, już zwolnionych prób się nie liczą (migracje
  `…162649_…_2.sql` i `…172729_…_3.sql`). W „Wysyłkach" taki wpis ma etykietę
  „Bez wyniku".
- **Jeden numer — jeden SMS na 7 dni** (liczą się `sent` i `pending`), także
  przy dwóch klientach z tym samym telefonem. Odczyt idzie z `.retry(false)` —
  automatyczne ponowienia postgrest-js (do trzech, 1–4 s odstępu) zjadłyby
  budżet zapytań i czasu.
- **Odmowa SMSAPI z kodem błędu zwalnia ofertę i kończy wywołanie** (brak
  punktów, zły token, filtr IP — każda następna próba skończyłaby się tak
  samo; nieudane zwolnienie trafia do `ud_errors`). Tak samo **brak tokenu
  (stub)** — inaczej „zużyłby" przypomnienia wszystkich klientów bez jednego
  SMS-a. Wyjątki: **odrzucony numer (SMSAPI 13)** — oferta zostaje zajęta,
  idziemy dalej; **wynik nieznany** — oferta zostaje zajęta, wpis zostaje
  `pending`, wywołanie się kończy. Nieznany to brak odpowiedzi (limit 8 s
  w `sms.js`, zerwane połączenie), błąd bramy 5xx/408 bez kodu SMSAPI (strona
  HTML zamiast JSON-a) i błąd wewnętrzny SMSAPI 201 — w każdym z nich SMS mógł
  już wyjść (`sms.js` ustawia wtedy `nieznany`). **SMSAPI 105 to filtr adresów
  IP konta, nie zły numer** — do 12.10 opis w `sms.js` mówił odwrotnie.
- **`SMSAPI_TEST=1` wstrzymuje przypomnienia.** SMSAPI odpowiada wtedy jak przy
  wysyłce, więc każde wywołanie zużyłoby przypomnienia bez SMS-a.
- **Godziny: dni robocze 9:00–18:59 czasu polskiego** (`wOknieWysylki`, przez
  Intl, nie przesunięcie UTC) — bez sobót, niedziel i świąt ustawowych
  (`swietoWPolsce`: stałe, poniedziałek wielkanocny, Boże Ciało, Wigilia od
  2025). Poza nimi wywołanie kończy się bez odczytu.
- **Limity jednego wywołania:** 6 prób (`PRZYPOMNIENIA_NA_RAZ`), 40 zapytań
  (`BUDZET_ZAPYTAN` — darmowy plan Workers przerywa wywołanie po 50
  podżądaniach, a przerwanie w środku wysyłki to wynik nieznany) i 15 s
  (`CZAS_MS` — pg_net czeka 30 s). Reszta czeka na następną godzinę: do 60
  SMS-ów w dniu roboczym.
- **Każde przerwanie, wyjątek i brak bazy przy sprawdzaniu tokenu trafia do
  `ud_errors`** (źródło `przypomnienia-ofert`). Odpowiedź crona czyta tylko
  pg_net, więc bez tego przypomnienia mogłyby nie działać tygodniami. **Zły
  token — nie:** cron bierze token z tego samego Vaulta, z którym go
  porównujemy, więc zły token to zawsze ktoś z zewnątrz, a wpis za każde jego
  żądanie pozwoliłby mu zapchać dziennik.
- Ślad w `ud_send_log` (kanał `sms_przypomnienie`) — widać go w „Wysyłkach"
  pod filtrem SMS i na stronie oferty.

Czego reguła świadomie nie robi: nie przypomina o ofercie wysłanej ponownie
po decyzji klienta (oferta z `decided_at` nie jest kandydatem, także w nowej
wersji) — taką sprawę prowadzi agent. Gdy SMSAPI odrzuci numer z oferty
(kod 13, np. stacjonarny), numer z kartoteki nie jest próbowany — ta wersja
zostaje bez przypomnienia.

**Zadanie crona WŁĄCZONE 13.10.2026 ok. 14:35** decyzją właściciela
(powstało wyłączone w migracji `20261012123157_oferty_przypomnienia_sms.sql`).
Pierwsze uruchomienie 13.10 o 15:25: 15 kandydatów, 6 SMS-ów przyjętych przez
SMSAPI, 0 błędów. Wyłączenie:
`select cron.alter_job((select jobid from cron.job where jobname =
'oferty-przypomnienia-sms'), active := false);` (włączenie — `true`).

Do 13.10.2026 projekt `udappnew` (panel) **nie miał `SMSAPI_TOKEN`
ani `SMSAPI_SENDER`** — ostatni prawdziwy SMS wyszedł 20.09 jeszcze ze starego
projektu `udapp`, a SMS „wysłaliśmy ofertę" z v.0.68 szedł w trybie bez tokenu
(`stub`). Gdy `/health` pokaże `SMSAPI_TOKEN: MISSING`, żaden SMS nie wychodzi
— ani o ofercie, ani przypomnienie (to drugie zapisze wtedy `ud_errors`).

Podstawa prawna: kontakt w sprawie oferty, o którą klient sam prosił
(klauzula informacyjna: „Przygotowanie oferty i obsługa wniosku", art. 6 ust.
1 lit. b RODO). SMS ma pomagać w tej sprawie, nie sprzedawać — rabaty,
„ostatnia szansa" i podobne zwroty zrobiłyby z niego marketing bezpośredni
(art. 398 PKE), na który zgody nie zbieramy.

Testy w `apps/panel`: `pnpm test:przypomnienia` — wysyłka na atrapie bazy
i SMSAPI (bez sieci: zajęcie, `pending`, błędy SMSAPI, limity, awarie
dziennika) **i reguły wyboru w SQL** na jednorazowym Postgresie
(`test:przypomnienia-sql`, `supabase/tests/przypomnienia.sql`, 40 przypadków;
każda migracja bez kolejnych poprawek wywala się na przypadkach, które te
poprawiają; atrapa ma domyślne uprawnienia Supabase, więc brak `revoke` od
`anon`/`authenticated` też wychodzi na czerwono). `sms.js` sprawdzany jest
zachowaniem — prawdziwy plik z podstawionym `fetch` (502 z HTML-em, limit
czasu, kody 103/105/201). Bez binariów Postgresa część SQL kończy się
błędem, nie zielonym wynikiem.

---

## Panel — cykl życia oferty

Statusy: `draft` → `sent` → `viewed` → `chosen` → **`bought`** / `rejected`.

**`chosen` to nie sprzedaż.** Znaczy „klient wskazał wariant w portalu";
`bought` znaczy „umowa podpisana". Mieszanie ich sprawiało, że z panelu nie
dało się odczytać, ile ofert faktycznie się sprzedało — dlatego `bought` ma
na liście mocniejszą plakietkę niż `chosen`.

**Archiwum to `archived_at`, nie status.** Kupiona oferta ma zostać kupiona
także w archiwum; gdyby archiwizacja nadpisywała status, statystyka sprzedaży
kasowałaby się przy sprzątaniu listy. Lista bieżąca filtruje
`archived_at is null` i ma na to indeks częściowy.

**Wersję podbija wysyłka, nie dokładanie dokumentów.** `ud_offers.wersja`
rośnie wyłącznie w `sendOfferToClient()` i tylko wtedy, gdy `sent_at` już
jest — liczy się to, co klient faktycznie zobaczył. Każdy wpis
w `ud_send_log` niesie `wersja`, więc widać, którą wersję klient dostał
którego dnia. Daty były tam od początku (`created_at` zapisuje też nieudane
próby); brakowało samego numeru.

Nieudana wysyłka **nie** przepala numeru: wersja zapisuje się przy ofercie
dopiero po `email.sent`, a w logu zostaje ślad próby z tym numerem.

Migracja: `supabase/migrations/20260917200000_oferty_archiwum_wersje.sql`.

### Wybór klienta widać na górze oferty i karty klienta (panel v.0.72, 20.10.2026)

Klientka wybrała w portalu jeden z czterech wariantów, a panel pokazywał
„Wybrano: Utrata dochodu (Leadenhall)" — nazwę produktu, wspólną dla
wszystkich wariantów oferty. Wybór był zapisany poprawnie
(`ud_offers.client_choice.document_id`), tylko nikt go nie pokazywał.

- **Opis wariantu** stoi w jednym miejscu, `src/lib/wybranyWariant.js`
  (numer, świadczenie, okres odszkodowawczy, wyczekiwanie, trwała, śmierć,
  składki — etykiety jak w tabeli porównania). Korzystają z niego strona
  oferty, karta klienta i mail do agenta. Nie wracaj do samej nazwy produktu.
- **Strona oferty, od góry:** kontakt z klientem (telefon, e-mail, zawód,
  karta klienta) → „Klient wybrał wariant nr …" ze wszystkimi parametrami →
  „Link dla klienta" i „Wersja N" **obok siebie** (`.of-para`, na wąskim
  ekranie jedna pod drugą) → porównanie wariantów.
- **Karta klienta:** „Oferty klienta" na samej górze, z kolumną „Wybór
  klienta" i linkiem do oferty.
- **Tabela porównania** (`OfferComparison.svelte`, wspólna dla panelu
  i strony klienta) po decyzji ma wiersz ze znaczkiem „✓ Wybrany" i zieloną
  kolumnę. Wcześniej znaczek stał tylko w wierszu przycisków „Wybieram ten",
  który po wyborze znika — klient też nie widział, co wybrał.
- **Mail „Decyzja klienta" do agenta** niesie numer wariantu, kwoty i link do
  oferty w panelu; wartości są escape'owane.
- **Zawód w karcie kontaktu (v.0.73)** to ten, który wskazał klient
  (`ud_clients.profession`). Zawodu z oferty ubezpieczyciela
  (`ud_offer_documents.profession`) obok **nie** pokazujemy — v.0.73 dopisywał
  „· w ofercie ubezpieczyciela: Kosmetyczka", a v.0.74 to zdjął decyzją
  właściciela z 21.10.2026: „stylistka paznokci to to samo co kosmetyczka".
  Ubezpieczyciel ma własną listę zawodów i agent sam wybiera z niej pozycję,
  więc różnica nazw to nie rozjazd do wyjaśniania. Nie przywracaj dopisku.
  Zawód z oferty pokazuje się tylko wtedy, gdy klient żadnego nie podał
  (z dopiskiem „z oferty ubezpieczyciela"). `src/lib/zawodKlienta.js`; loader
  czyta zawód tylko przypiętego klienta, nie całej listy wyboru.

Test: `pnpm test:wybor` w `apps/panel` (na kodzie sprzed zmiany 16 czerwonych).

### Link do oferty wygasa (panel v.0.77–0.78, od 13.11.2026)

`ud_offers.share_expires_at` to koniec ważności linku `/offer/<share_token>`.
Nowa oferta dostaje w bazie **60 dni od utworzenia**, a udana wysyłka do
klienta przedłuża termin do co najmniej 60 dni od wysyłki (`waznoscPoWysylce`
w `src/lib/server/linkOferty.js`, nigdy nie skraca). Wygasły link: strona
oferty 410 „Link do oferty wygasł", a `unlock`, `choice`, `question`
i `download` odmawiają **przed** sprawdzeniem hasła (wygasły link nie zużywa
prób PIN-u i nie zakłada nowego).

**Od 19.11.2026 `share_expires_at` jest `NOT NULL`** (migracja
`20261119204221_oferty_waznosc_starych_linkow.sql`, decyzja właściciela „60 dni
od ostatniej wysyłki + C”, zastosowana przez MCP przed panelem v.0.78 — push na
gałąź produkcyjną wdraża `udappnew` od razu). Linki sprzed 13.11.2026 dostały termin: oferta zamknięta
(kupiona, odrzucona, w archiwum) — nieważny od razu; pozostałe — `sent_at` + 60
dni, a nigdy niewysłana — `created_at` + 60 dni. Bez dolnej granicy „nie krócej
niż N dni od dziś” (właściciel jej nie chciał): z 53 starych linków 24 wygasły od
razu, 29 zostało ważnych (najdłużej do 18.01.2027). Ta sama reguła poszła na kopie
w `ud_offers_kosz` — przywrócenie wstawia ofertę z JSON-a przez
`jsonb_populate_record` i kopia bez klucza padłaby na `NOT NULL`. Panel od
v.0.78 nie ma gałęzi „NULL = bez terminu”: brak daty = link nieważny,
a `waznoscPoWysylce(null)` daje pełny termin od teraz. **Kolejność była: najpierw
migracja, potem panel v.0.78** — odwrotnie stare linki byłyby przez chwilę
nieważne. Dodając kolumnę `NOT NULL` do tabel ofert, uzupełnij też kopie
w koszu (sekcja „Kosz ofert”).

**Agent widzi termin na stronie oferty** (karta „Link dla klienta"): „Link
ważny do …" albo czerwone „Link wygasł …", i przycisk „Ustaw ważność: 60 dni
od dziś" / „Odnów link: 60 dni od dziś" (akcja `przedluzLink`, ta sama reguła
co wysyłka: `waznoscPoWysylce` — termin = później z dwóch: obecny albo dziś +
60 dni, więc NIE dodaje 60 dni i nigdy nie skraca; stąd etykieta „od dziś”, nie
„przedłuż o”). Bez tego „Kopiuj" podawał po cichu link, który klient zobaczy
jako wygasły. Nieudany zapis statusu i terminu po
wysłanym mailu pokazuje się agentowi (`zapisPoWysylce`) — mail już wyszedł,
więc wysyłka się nie cofa, ale wygasły link poszedłby do klienta jako 410.

**Brak daty w obiekcie oferty (`null` albo brak pola, gdy zapytanie zapomni
dobrać kolumnę) = link nieaktywny** — zamyka link zamiast go po cichu
otwierać.

**Nowa trasa pod `/offer/[token]` musi dobrać `share_expires_at` i zawołać
`linkOfertyAktywny(offer)` przed hasłem i danymi** — pilnuje tego
`scripts/test-link-oferty.mjs` (czyta źródła wszystkich tras).

`ud_offer_by_token` (SQL) nie jest używana przez panel. Do 13.11 zwracała
anonimowo cały wiersz oferty (e-mail, telefon, kod dostępu) z pominięciem PIN-u;
teraz zwraca tylko nazwę, numer, status i termin, wyłącznie dla ważnego linku
poza archiwum, i tylko `service_role`. Licznika otwarć nie ma — świadomie:
stronę chroni hasło z limitem prób.

Kolejność wdrożenia: **migracja `…_oferty_wygasanie_linku.sql`, potem panel**
— panel czyta `share_expires_at`; bez kolumny zapytanie o ofertę zwróci błąd
i strona oferty odpowie 404 każdemu klientowi. **Migracja zastosowana na
produkcji 16.11.2026** (wersja `20261116170158`; testy na produkcji 15/15),
więc panel z tą zmianą można wdrożyć w dowolnej chwili.

Testy w `apps/panel`: `pnpm test:link-oferty` (helper i strażnik tras bez bazy +
SQL na jednorazowym Postgresie: `supabase/tests/link-oferty.sql`, ten sam plik
idzie na produkcji jako jedno zapytanie i wszystko wycofuje).

### Oferta CEU LOI PREMIUM — czytnik sprawdzony na prawdziwej ofercie (panel v.0.79, 20.11.2026)

`parseCEU.js` powstał na próbce i do 20.11.2026 nie przeczytał żadnej
prawdziwej oferty CEU — pierwsza (`LOIP/2026/001093`, oferta UD/2026/CE/00052)
wyszła z dziurami, które klient widział w tabeli porównania. Układ tej oferty:
nazwa klauzuli i jej status w **osobnych liniach**, nazwy z punktorem „l "
(znak z czcionki symboli), „4. Ubezpieczony Imię Nazwisko" w osobnej linii,
**jeden** „Okres oczekiwania 30 dni" dla wypadku i choroby, a klauzula wypłaty
od 1. dnia — zdaniem w pozycji 12 („Klauzula wypłaty od 1-ego dnia włączona do
ubezpieczenia."), nie na liście klauzul opcjonalnych.

- **Okres oczekiwania CEU idzie do obu kolumn** (`wait_accident` =
  `wait_illness`; OWU LOI PREMIUM § 2 pkt 4 nie rozróżnia wypadku i choroby).
  Wcześniej tabela pokazywała „—".
- **Zakażenie HIV/WZW z CEU ma wspólny klucz `hiv_wzw`** — ten sam wiersz co
  Leadenhall i ta sama reguła `coversHivWzw()`. Wcześniej punktor robił z niego
  klucz techniczny `ceu_l_zakazenie_hiv_wzw`.
- **Wypłata od 1. dnia (`first_day`) ma warunki pod tabelą** (`EXTRA_NOTES`
  w `comparisonRows.js`, treść i tytuł liczone z pozycji): niezdolność
  nieprzerwanie ≥ 30 dni **i** średni miesięczny przychód z 12 miesięcy przed
  umową co najmniej **20 000 zł (LOI PREMIUM, klauzula 2)** albo **15 000 zł
  (Utrata Dochodu, klauzula 13)**; nie dotyczy kręgosłupa, wad wrodzonych
  i zwyrodnień (wtedy 30 dni okresu oczekiwania) ani niebezpiecznych
  aktywności. Sprawdzone w OWU z 01.04.2026 (LOI PREMIUM v1.2, Utrata Dochodu
  v9.8). Dla OWU „dla zatrudniających" próg nie jest wpisany (nie sprawdzony) —
  notatka mówi „kwotę określoną w klauzuli". Sam wiersz „TAK" bez tej notatki
  obiecywałby wypłatę od pierwszego dnia bez warunków — nie zdejmuj jej.
- **Oferty już zapisane poprawia „Odśwież"** na stronie oferty
  (`refreshOfferDocuments`: ponowny odczyt PDF-ów, brakujące OWU, nowe
  podsumowanie) — bez migracji.
- „Istotne informacje o warunkach oferty" (`offerConditions.js`) są pisane pod
  Leadenhall (śmierć i inwalidztwo NW, rozszerzenia LW…) i pokazują się także
  przy wariancie CEU — LOI PREMIUM śmierci nie obejmuje. Do osobnej decyzji.

Test: `pnpm test:extras` (układ tej oferty z wymyślonymi danymi; na kodzie
sprzed zmiany 16 czerwonych).

### Podmiana wersji OWU — co wolno, a co urywa dostęp

Na stronie pokazujemy **tylko aktualne OWU**. Wgląd w wersje historyczne idzie
przez oferty: `createOfferFromPdfs`, `addDocumentsToOffer`
i `refreshOfferDocuments` kopiują `storage_bucket` i `storage_path`
do `ud_offer_files` w chwili wystawienia. Oferta trzyma wskaźnik na **plik**,
nie odpytuje biblioteki przy otwarciu — więc dezaktywacja starej wersji nie
rusza ofert historycznych.

**Wycofuje się przełącznikiem `active`, nigdy przyciskiem usuwania.** Akcja
`delete` w Panel → OWU kasuje obiekt z kubełka, a wtedy urywa się każda oferta
wskazująca na ten plik. To jest cała podstawa modelu opisanego wyżej.

**Nowa wersja i dezaktywacja starej idą razem, nie w dwóch podejściach.**
`resolveOwus()` dopasowuje po prefiksie bazowym (`LW044`), nie po pełnym
symbolu z numerem wersji — przy dwóch aktywnych wersjach podpina do wariantu
obie i klient dostaje OWU w dwóch wersjach bez wskazówki, która go dotyczy.

`bezInnychWersji()` w `owuMatch.js` pilnuje, żeby odświeżanie dokumentów nie
dokładało ofercie innej wersji bazy, którą już ma. Bez tego jedno kliknięcie
„odśwież wszystkie" (pętla po dwustu ofertach) dołożyłoby po podmianie każdej
historycznej ofercie wersję, która jej nie dotyczy — obok tej, która dotyczy.
Nic by nie zginęło i nic by się nie zapaliło; klient dostałby dwa OWU i sam
musiałby zgadnąć.

Rozróżnienie, na którym to stoi: **OWU i karta produktu tej samej wersji mają
w bibliotece identyczny `symbol`** (oba `LW046/MEDICA/PL/4`), a kolejna wersja
tego samego OWU różni się ostatnim członem (`…/PL/5`). Po samej bazie te dwa
przypadki wyglądają jednakowo — kartę produktu wolno dołożyć, nowej wersji OWU
nie. Dlatego filtr porównuje symbole w obrębie bazy, a pokrycie liczone jest
**raz, przed pętlą**: aktualizowane w trakcie kasowałoby kartę produktu zaraz
po podpięciu OWU o tym samym symbolu.

Bibliotekę do ustalenia pokrycia pytamy **bez filtra `active`** — wycofane OWU
nadal obowiązuje polisy zawarte na jego warunkach, więc jego baza ma się liczyć
jako pokryta.

Test: `pnpm test:owu` w `apps/panel`. `test:parser` z tego samego katalogu to
narzędzie ręczne — bierze dwa pliki PDF jako argumenty i bez nich się wywala;
to nie jest regres.


### Kosz ofert — 30 dni na przywrócenie (panel v.0.70, 13.10.2026)

Decyzja właściciela po przypadkowym usunięciu oferty UD/2026/CE/00034:
„Usuń" kasowało ofertę na stałe razem z wariantami, PDF-ami w kubełku,
PIN-ami, pytaniami klienta i historią wysyłek. Odtworzenie szło z maila
w Resend (link z tokenem) i PDF-ów z Dysku — bez kosza nie ma innej drogi,
bo kopia bazy przywraca całą bazę naraz.

Od v.0.70 oba przyciski „Usuń" (lista ofert i strona oferty) wołają
`ud_oferta_do_kosza()` (migracja `…_oferty_kosz.sql`):

- **W `ud_offers_kosz` zostaje komplet**: wiersz oferty i wszystkie wiersze
  zależne jako JSON (warianty, pliki, PIN-y, pytania, wysyłki) oraz leady, przy
  których ten wariant był sprzedany. **Potem oferta jest usuwana jak dotąd.**
  To jest sedno: żadne miejsce czytające `ud_offers` — lista, strona klienta
  pod linkiem, tablica leadów, statystyki, przypomnienia SMS — nie musi wiedzieć
  o koszu. Oferty w koszu po prostu nie ma, klient traci dostęp od razu.
  Nie zamieniaj tego na kolumnę „usunięto" w `ud_offers` — trzeba by dopisać
  filtr w kilkudziesięciu zapytaniach, a jedno przeoczone zostawia klientowi
  otwarty link do „usuniętej" oferty.
- **Pliki PDF zostają w kubełku** przez 30 dni (adresy podpisuje panel tylko
  dla istniejących ofert, więc nikt ich nie widzi).
- **Przywrócenie** (`/panel/kosz` → „Przywróć", `ud_oferta_z_kosza()`) wstawia
  wszystko z powrotem z **tym samym id i `share_token`** — link z maila do
  klienta znowu działa, numer, status, wersja, stan przypomnienia i historia
  wysyłek też wracają. Sprzedany wariant wraca do leada tylko wtedy, gdy lead
  dalej jest w „Wygrany" i nikt nie wpisał innego; wersja leada rośnie.
- **Usuwa** właściciel oferty albo administrator (`ud_leady_widzi`, jak RLS
  na `ud_offers`). Do v.0.69 panel kasował kluczem serwisowym, więc każdy
  zalogowany agent mógł usunąć cudzą ofertę po id — kosz to zamknął.
  **Widzi i przywraca**: ci sami oraz osoba, która ofertę usunęła. Konto
  nieaktywne — nic.
- **Po 30 dniach wpis jest nie do przywrócenia i znika z listy**, a cron
  `kosz-ofert-czyszczenie` (co godzinę o :17, włączony; najwyżej 20 wpisów
  naraz) woła `POST /api/cron/kosz-ofert` (token z Vaulta). SQL **zajmuje**
  wpisy (`czyszczenie_od`, `FOR UPDATE SKIP LOCKED`), dopiero potem panel usuwa
  pliki z kubełka — tylko ścieżki `<offer_id>/…` — i wpis. Zajęty albo po
  terminie wpis `ud_oferta_z_kosza` odrzuca (`po_terminie`): przywrócenie nie
  może się wcisnąć między usunięcie plików a usunięcie wpisu i oddać oferty
  z martwymi odnośnikami do PDF-ów. Najpierw pliki, potem wpis: wpis bez
  plików da się powtórzyć za godzinę, pliki bez wpisu zostałyby w kubełku na
  zawsze. To jest usunięcie danych osobowych na dobre.
- Twarde `deleteOffer()` zostało wyłącznie do sprzątania po nieudanym
  utworzeniu oferty (PDF nie dał się odczytać). „Usuń wariant" na stronie
  oferty nadal kasuje wariant na stałe — kosz go nie obejmuje.

**„Anuluj" w okienku potwierdzenia nie działał** (do v.0.69): przy
`use:enhance` SvelteKit ignoruje `preventDefault()` z `onsubmit`, więc
`onsubmit={(e) => { if (!confirm(…)) e.preventDefault(); }}` wysyłało formularz
mimo „Anuluj". Tak najpewniej poszła do usunięcia oferta 00034; tak samo
działały „Usuń OWU" (kasuje plik z kubełka na stałe), „Usuń logo", „Usuń plik"
dystrybutora i „Odśwież wszystkie". Od v.0.70 jedyny wzorzec to
`use:enhance={potwierdz('…', dalej)}` z `src/lib/potwierdz.js` — `cancel()`
wewnątrz funkcji enhance. `test:kosz` pilnuje, żeby `onsubmit` z `confirm(`
nie wrócił w żadnym pliku `.svelte`.

Dodając do tabel ofert kolumnę NOT NULL, pamiętaj o koszu: przywrócenie
wstawia wiersze przez `jsonb_populate_record(set)`, więc kopia sprzed zmiany
dostanie w nowej kolumnie NULL i przywrócenie się nie uda.

Dwa przypadki brzegowe, które migracja obsługuje (przegląd z 13.10.2026 na
schemacie produkcji):

- **Konto właściciela usunięte w panelu Supabase**, gdy oferta leży w koszu:
  `ud_offers.user_id` ma na produkcji klucz do `auth.users` z `ON DELETE SET
  NULL`, więc przywrócenie zeruje `user_id`, jak baza zrobiłaby to żywej
  ofercie — zamiast padać na kluczu obcym. Ofertę bez właściciela widzi
  administrator.
- **Oferta wstawiona ręcznie z powrotem z tym samym id** (SQL Editor), gdy jej
  wpis wciąż jest w koszu: ponowne „Usuń" zastępuje stary wpis nowym i dopisuje
  jego pliki do listy czyszczenia. Wcześniej `unique(offer_id)` blokował
  usunięcie, a stary wpis z danymi klienta nie znikał nigdy.

**Stan na 14.10.2026: WDROŻONE.** Migracja wklejona przez właściciela w SQL
Editor (wersja `20261013150000` odnotowana ręcznie), panel v.0.71. Sprawdzone
na produkcji: treść 5 funkcji = repozytorium (md5), uprawnienia tylko
`service_role`, tabela z RLS bez polityk i bez dostępu dla anon/authenticated,
cron `kosz-ofert-czyszczenie` włączony (`17 * * * *`). Przebieg „do kosza →
lista → przywrócenie" na prawdziwym schemacie w wycofanej transakcji: `ok`,
oferta na liście, `ok`, wiersze „bit w bit", wpis z kosza znika.

**Panel v.0.70 poszedł na produkcję przed migracją** (13.10.2026): push na
gałąź roboczą wdrożył `udappnew` od razu, a migracja czekała na wklejenie.
Bez funkcji w bazie „Usuń" kończy się błędem i nic nie znika — od v.0.71 po
polsku („Kosz ofert nie jest jeszcze włączony w bazie — nic nie zostało
usunięte…"), wcześniej surowym `PGRST202`. Kolejność „baza, potem panel"
trzeba pilnować **przed pushem**, nie przed scaleniem.

Testy: `pnpm test:kosz` w `apps/panel` — warstwa panelu na atrapie (komunikaty,
także brak funkcji w bazie, kolejność czyszczenia, tylko pliki z katalogu
oferty, źródła: oba „Usuń" idą do kosza, użytkownik z sesji, token crona przed
czymkolwiek) i funkcje SQL na jednorazowym Postgresie (`supabase/tests/kosz.sql`,
51 przypadków: przeniesienie, przywrócenie „bit w bit", kto usuwa i kto widzi,
termin 30 dni, zajęcie przez czyszczenie, konflikt linku, usunięty właściciel,
ponowne usunięcie odtworzonej oferty, uprawnienia). Atrapa
(`supabase/tests/kosz-stub.sql`) ma klucz `user_id → auth.users` i domyślne
uprawnienia do nowych tabel jak produkcja — bez nich brak `revoke` w migracji
przechodził na zielono. Bramka tokenu crona jest wspólna
(`src/lib/server/cronBramka.js`, przypomnienia i kosz) i sprawdzana zachowaniem:
przepuszcza tylko `true` z bazy.

---

## Panel — tablica leadów (Kanban)

Wytyczne i scenariusze odbiorcze K01–K25: `KANBAN-CRM-WYTYCZNE.md` (v1.0,
01.10.2026). Strona: `/panel/leady`, zakładka „Leady" w panelu.

**Stan na 02.10.2026: WDROŻONE w wersji 2.** Wersja 1 weszła 01.10 (panel
v.0.58, części 1 i 2 migracji: `20261001151739_leady_kanban_1_tabele` przez MCP,
`20261001180000_leady_kanban_2_funkcje` przez SQL Editor). Zmiany z 02.10
(sekcja niżej) to część 3, `20261002120000_leady_kanban_3_sprzedaz` — wklejona
przez właściciela w SQL Editor (funkcje z UPDATE/DELETE i DROP), wersja
odnotowana w bazie ręcznie; potem panel v.0.59. Sprawdzone na produkcji: treść
15 funkcji = repozytorium, uprawnienia tylko `service_role`, wyzwalacz na
szkicach zdjęty (na `ud_clients` stoi tylko stary `send-confirmation-email-full`,
niezwiązany z tablicą), Kontakt wyłączony, jego 4 leady w Nowym z wpisem
w historii, 3 leady ze szkiców usunięte — 52 leady, wszystkie z kartoteki.
Panel v.0.59 bez części 3 w bazie nie zadziała na `/panel/leady` (woła nowe
kolumny i funkcje) — kolejność zawsze: baza, potem panel.

**Wersja 3 WDROŻONA 04.10.2026 (zmiany z 02.10, sekcja „Widoczność, polisy
i link agenta")**: część 4, `20261002160000_leady_kanban_4_widocznosc` —
wklejona przez właściciela w SQL Editor (DROP starej sygnatury
`ud_lead_szczegoly`, funkcje z UPDATE), wersja odnotowana ręcznie; potem panel
v.0.60 i portal (kreator wysyła kod agenta, `Wniosek.*.js` z `affiliateCode`).
Sprawdzone na produkcji: treść 21 funkcji = repozytorium, uprawnienia tylko
`service_role`, `ud_leady_pliki` z RLS bez polityk, kubełek `ud-polisy`
prywatny (PDF, 10 MB), wyzwalaczy bez zmian; agent bez przydziału (Andrzej Cur)
widzi 0 leadów i 0 klientów, administrator wszystkie. Panel v.0.60 bez części 4
nie otworzy szczegółów leada (woła `ud_lead_szczegoly(p_lead, p_user)`).
Wklejając plik w SQL Editor, kopiuj go przyciskiem „Copy raw file" na GitHubie:
04.10 zaznaczenie strony zabrało ze sobą datę i całość padła na linii 1
(bez skutków — błąd składni nie wykonuje niczego).

**Wersja 4 WDROŻONA 04.10.2026 (sekcja „Statystyki: prowizja, składka bez
opłaty, polisa spoza formularza")**: część 5,
`20261004200000_leady_kanban_5_prowizja_polisy` — wklejona przez właściciela
w SQL Editor, wersja odnotowana ręcznie; potem panel v.0.61. Sprawdzone na
produkcji: treść 7 funkcji = repozytorium, uprawnienia tylko `service_role`,
wyzwalaczy bez zmian, Centrala 20%, pozostali agenci bez stawki; korekta objęła
jedną sprzedaż skopiowaną z wariantu (7 176 / 598 → 6 528 / 544, wpis
w historii). Druga sprzedaż z tamtego dnia (3 876 zł, odczytana z polisy przed
zmianą) czeka na „Odczytaj kwoty z polisy" — pliku w prywatnym kubełku stąd
odczytać się nie da.

**Wersja 5 WDROŻONA 05.10.2026 (sekcja „Wykaz polis")**: część 6,
`20261005090000_leady_kanban_6_wykaz_polis` — wklejona przez właściciela
w SQL Editor, wersja odnotowana ręcznie; potem panel v.0.62 (zakładka
„Polisy"). Sprawdzone na produkcji: treść 5 funkcji = repozytorium,
uprawnienia tylko `service_role`, ograniczenie `lead_ochrona_kolejnosc`,
wyzwalaczy bez zmian. Sprzedaże sprzed tej wersji nie mają numeru ani dat —
wykaz pokazuje je jako „Bez dat ochrony", do uzupełnienia w „Dane sprzedaży".

**Wersja 6 WDROŻONA 05.10.2026 (sekcje „Odczyt polis z PDF", „Data sprzedaży
= dzień przed początkiem ochrony", „Status polisy to kolor ramki dat")**:
panel v.0.63 (odczyt numeru i okresu z PDF, „Uzupełnij z plików PDF" — bez
migracji; właściciel uruchomił go na pięciu polisach), potem część 7,
`20261005140000_leady_kanban_7_data_sprzedazy` — wklejona przez właściciela
w SQL Editor, wersja odnotowana ręcznie — i panel v.0.64. Sprawdzone na
produkcji: treść 3 funkcji = repozytorium, uprawnienia tylko `service_role`,
wyzwalaczy bez zmian (na `ud_clients` tylko `send-confirmation-email-full`),
sześć sprzedaży z datą ochrony ma datę sprzedaży = dzień przed nią, każda
z wpisem „Korekta…" i poprzednią datą w historii.

SQL Editor zapisał treść funkcji z końcami linii CRLF. Porównując `prosrc`
z repozytorium, licz skrót z `replace(prosrc, chr(13), '')` — inaczej każda
funkcja z części 2 wygląda na inną niż w repo, choć nie jest.

### Czym jest lead — decyzje właściciela z 01 i 02.10.2026

Lead to **klient z `ud_clients`** (złożony wniosek albo klient dodany w panelu).
01.10 leadem był też porzucony wniosek ze zgodą; 02.10 właściciel to cofnął:
„Niedokończone wnioski nie wpadają do kolumny." Zostają na liście
„Niedokończone", a ograniczenie `lead_tylko_klient` (`szkic_id is null`) nie
wpuści leada ze szkicu nawet przy bezpośrednim zapisie. Kolumna `szkic_id`
została, żeby nie przebudowywać widoku i wszystkich funkcji naraz.

### Zmiany z 02.10.2026 — czego nie „poprawiać" z powrotem

- **Nowy i Kontakt to jeden etap.** Kontakt jest WYŁĄCZONY (`aktywny = false`),
  nie usunięty — historia na niego wskazuje. Jego leady przeszły do Nowego bez
  zerowania `etap_od`. Oferta robocza przy synchronizacji też daje Nowy.
- **Kolor wieku karty** (`wiekKarty` w `model.js`): pierwsza otwarta kolumna od
  zieleni (dzień 0) przez żółć do pomarańczu (dzień 5), **ponad 5 dni w etapie —
  czerwień w każdej otwartej kolumnie**. Wygrany i Przegrany nie świecą. Licznik
  zeruje tylko przeniesienie do innego etapu; notatka ani zaplanowany telefon
  nie. Obok koloru zawsze stoi napis „N dni w etapie" — sam kolor nic nie znaczy.
- **Administrator jako opiekun nie jest pokazywany na karcie** (`opiekun_admin`
  z widoku, `opiekunNaKarcie`). W szczegółach jest — z dopiskiem „(administrator)".
- **Przegrany**: karty zwinięte do samej nazwy; kliknięcie rozwija kartę
  w miejscu, „▴" zwija.
- **Wygrany wymaga składki rocznej** (`wymagane_pola = {skladka_roczna}`).
  Żadna oferta nie ma zapisanego wyboru klienta, więc to agent wskazuje
  sprzedany wariant w oknie „Dane sprzedaży" (warianty z JEGO ofert — RLS;
  administrator widzi wszystkie) albo wpisuje kwoty ręcznie. Kwoty: składka
  roczna i miesięczna, świadczenie okresowe (zł/mies.), sumy trwałej
  niezdolności i zgonu. Wyjście z Wygrany zeruje dane sprzedaży (historia je
  pamięta); operacja `sprzedaz` poprawia je bez zmiany etapu.
- **Sprzedawca** to opiekun w chwili wygrania, a bez opiekuna — ten, kto
  przeniósł. Nie zmienia się razem z opiekunem: statystyka pamięta, kto sprzedał.
- **Nagłówek Wygrany pokazuje Σ składek rocznych**, nie Σ świadczeń (Przegrany
  nie pokazuje żadnej sumy).
- **Statystyki** (`/panel/statystyki`, `ud_leady_statystyki`): administrator —
  wszyscy z podziałem na agentów i wybór agenta; agent — wyłącznie swoje, także
  gdy poda cudzy identyfikator w adresie. Sprzedaż = lead w Wygrany, także
  zarchiwizowany. Składka miesięczna bez zapisanej wartości = 1/12 rocznej
  i strona mówi, ile takich jest (raty bywają droższe niż 1/12).
- **Zakładka „Niedokończone" miga** (layout panelu, odpytywanie co minutę),
  dopóki na liście jest kontakt bez „Obsłużony". Przy ograniczonych animacjach
  w systemie — stała czerwień.

### Widoczność, polisy i link agenta (część 4, decyzje z 02.10.2026)

- **Agent widzi i obsługuje wyłącznie leady, których jest opiekunem.** Starych
  ani wolnych nie widzi; dopiero przydział przez administratora daje dostęp.
  Opiekuna zmienia **tylko administrator** (agent nie przejmuje wolnych i nie
  zwalnia własnych). Jedno źródło reguły: `ud_leady_widzi(p_user, p_opiekun)`
  — używają jej filtr tablicy, liczniki (także „wszystkich", żeby nie zdradzać
  liczby cudzych), szczegóły, zmiany, notatki i pliki. Dla agenta cudzy lead
  „nie istnieje" (`brak_leada` / 404), także pod linkiem `?lead=`. Konto
  nieaktywne nie widzi nic, nawet leada, którego jest opiekunem.
- **Ta sama reguła w zakładce „Klienci", na stronie klienta i w wyborze
  klienta na stronie oferty** (`ud_klienci_widoczni`, `ud_klient_widoczny`,
  `src/lib/server/widocznosc.js`). Te strony czytają klientów kluczem
  serwisowym, więc bez filtra nowy agent widziałby wszystkich z pełnymi danymi.
  Klient już przypięty do oferty zostaje w wyborze — inaczej zapis formularza
  odpiąłby go po cichu. **Sama strona `/panel/offer/<id>` nadal otwiera każdą
  ofertę każdemu zalogowanemu** — to osobna, starsza dziura do zamknięcia.
- **„Niedokończone" widzi każdy agent** (decyzja z 01.10 bez zmian) — porzucone
  wnioski nie mają opiekuna.
- **Okno „Dane sprzedaży"**: wariant opisany numerem dokumentu ubezpieczyciela
  i składkami (bez nazwy produktu). Klient bez ofert w panelu — dwa przyciski:
  „Wgraj polisę (PDF)" i „Dodaj ręcznie"; pola kwot dopiero po wyborze.
- **Polisa** idzie jako sam plik (`application/pdf`, nie multipart — typ
  „prosty" przeszedłby z cudzej strony bez preflightu CORS), do 10 MB, do
  prywatnego kubełka `ud-polisy` (`<lead>/<uuid>.pdf`), wiersz w
  `ud_leady_pliki` i wpis „plik" w historii. Kwoty czyta ten sam czytnik co
  oferty (Leadenhall/CEU); Leadenhall szyfruje PDF 4 ostatnimi cyframi
  PESEL-u — serwer próbuje ich sam, PESEL nie wychodzi do przeglądarki.
  Polisa w innym układzie zapisuje się bez kwot, agent wpisuje je ręcznie.
  Pobranie: `/panel/leady/api/plik/<id>` → adres podpisany na minutę, tylko
  dla kogoś, kto widzi lead. Nie ma usuwania plików (świadomie).
- **Kwota 0 w danych sprzedaży = brak tego ryzyka** (np. sprzedana sama
  okresowa niezdolność), nie błąd — w formularzu i w `ud_leady_liczba`.
  Składka roczna dalej musi być większa od zera.
- **Link agenta do wniosku: `https://utratadochodu.pl/wniosek/?agent=<kod>`.**
  Przycisk „Mój link do wniosku" na tablicy; kod nadaje `ud_agent_kod()`
  (istniejący `ud_user_profiles.affiliate_code` albo kolejny wolny numer).
  Kreator czyta kod **wyłącznie z adresu** (`zLinkuAgenta` w `@ud/wniosek`,
  bez ciasteczek i sessionStorage — art. 399 PKE) i wysyła go jako
  `affiliateCode`; `form-submit` zapisywał go już wcześniej do
  `ud_clients.affiliate_code_used` — **funkcja brzegowa się nie zmieniła**.
  Synchronizacja tablicy ustawia opiekuna: dodany w panelu (`referred_by`) →
  kod z linku → autor oferty; nieaktywny albo nieznany kod — lead bez opiekuna,
  czeka na przydział. Link prowadzi wprost na `/wniosek/`: kod nie przechodzi
  przez inne strony portalu.
- Konto „Marek Cieśla" (administrator) nazywa się od 02.10.2026 **„Centrala"**.
  Inicjały w numerach nowych ofert z tego konta to więc `CE`
  (`UD/2026/CE/00025/…`), nie `MC` — numeracja jest globalna, bez kolizji.

### Statystyki: prowizja, składka bez opłaty, polisa spoza formularza (część 5, decyzje z 04.10.2026)

- **Prowizja = składka roczna × stawka sprzedawcy.** Stawka jest cechą AGENTA
  (`ud_user_profiles.prowizja_procent`, % składki rocznej), ustawia ją
  administrator w Panelu Admina — przy dodawaniu konta albo w kolumnie
  „Prowizja". **Centrala: 20%.** Agent widzi w Statystykach tylko swoją
  prowizję i stawkę. Stawka zapisuje się przy sprzedaży
  (`ud_leady.prowizja_procent`: wejście do „Wygrany", „Dodaj polisę",
  synchronizacja kupionej oferty), więc późniejsza zmiana stawki nie
  przepisuje historii; sprzedaż sprzed ustawienia stawki liczy się stawką
  aktualną, a bez żadnej — „bez stawki" (kafel to mówi). Poprawka danych
  sprzedaży stawki nie zmienia; wyjście z „Wygrany" ją zeruje.
- **Opłata dystrybucyjna NIE jest prowizją i nie wchodzi do składki.**
  Leadenhall: „Składka 2 760 zł, Opłata dystrybucyjna 276 zł, razem 3 036 zł
  w 12 ratach po 253". Czytnik PDF zapisuje w `premium_total` kwotę DO ZAPŁATY
  i tak zostaje (oferta pokazuje, ile płaci klient); w danych sprzedaży jest
  2 760 / 230. Ta sama reguła w JS (`kwotyZDokumentu`) i SQL (`ud_skladka_netto`,
  `ud_skladka_mies_netto`) — rata × netto / razem. Migracja skorygowała
  sprzedaże skopiowane wprost z wariantu (wpis w historii). Kwot wpisanych
  ręcznie albo odczytanych z polisy przed tą zmianą baza nie rozpozna — te
  poprawia się w „Dane sprzedaży" → **„Odczytaj kwoty z polisy"** (ponowny
  odczyt pliku już wgranego przy leadzie, z hasłem z PESEL-u klienta).
- **„Dodaj polisę"** (przycisk na Statystykach): klient, który nie składał
  wniosku, trafia do kartoteki (`source = 'polisa'`) i od razu do „Wygrany"
  (`ud_lead_polisa_reczna`). Agent dodaje sobie; administrator — sobie albo
  wybranemu agentowi (ten zostaje opiekunem i sprzedawcą). Data sprzedaży może
  być z przeszłości (zapis w południe czasu polskiego). Ten sam PESEL drugi raz
  → `klient_istnieje` z odnośnikiem do leada, jeśli użytkownik go widzi.
  Odczyt PDF przed zapisem: `/panel/statystyki/api/odczyt`, hasło = 4 ostatnie
  cyfry z pola PESEL (nagłówek `x-haslo`, do przeglądarki nic nie wraca);
  wpisanie PESEL-u po pliku czyta go ponownie. Plik idzie do nowego leada tą
  samą drogą co na tablicy, PO zapisie sprzedaży — gdy się nie uda, sprzedaż
  już jest, a okno ma „Wgraj plik ponownie".
- **E-mail klienta z polisą zapisuje się osobnym UPDATE-em, nie w INSERT-cie.**
  Stary wyzwalacz `send-confirmation-email-full` (tylko INSERT na `ud_clients`)
  wysłałby mu „Twój kompletny wniosek ubezpieczeniowy dotarł…" i SMS do doradcy
  „nowy wniosek" — klientowi, który żadnego wniosku nie składał. Nie „upraszczaj"
  tego do jednego INSERT-a. (Ręczne „Nowy klient" w panelu nadal wstawia z
  e-mailem i list wychodzi — to stare zachowanie, osobna decyzja.)
- Ryzyka w Statystykach: „Okresowa", „Trwała · suma ubezpieczenia",
  „Zgon · suma ubezpieczenia" — bez „niezdolność do pracy" i „świadczenie
  miesięczne"; miesięczność mówi jednostka „/ mies." przy kwocie.

### Wykaz polis (część 6, decyzja z 05.10.2026)

Zakładka „Polisy" (`/panel/polisy`, `ud_leady_polisy`): każda sprzedaż (lead
w „Wygrany", także zarchiwizowany) z numerem polisy, okresem ochrony, datą
sprzedaży, składką miesięczną i roczną, prowizją, agentem i plikiem PDF.
Widoczność jak w Statystykach (administrator — wszyscy, z wyborem agenta;
agent — swoje sprzedaże, także z cudzym agentem w adresie). Okres w filtrze to
**data sprzedaży**; status, szukanie, sortowanie, sumy i CSV liczy przeglądarka
z całego wczytanego wykazu (`src/lib/polisy/model.js`), więc sumy dotyczą
dokładnie tego, co widać.

- **Numer polisy i daty ochrony** stoją w „Dane sprzedaży" i „Dodaj polisę"
  (wspólne pola `PolaPolisy.svelte`). Od v.0.63 **wgrany PDF polisy wpisuje je
  sam** — patrz „Odczyt polis z PDF" niżej; czego czytnik nie znajdzie, agent
  przepisuje z polisy. Dat nie zgadujemy: zła data końca ochrony to
  przegapione wznowienie. Przycisk „Ochrona na rok" jest jawnym skrótem
  (od + rok − 1 dzień; 29.02 → 28.02), nie domyślną wartością.
- **Status** liczy się od „dziś" w czasie polskim, które podaje serwer
  (`dzis` z `ud_leady_polisy`), nie z zegara przeglądarki: bez dat ochrony,
  przyszła, aktywna, **wygasa (≤ 30 dni)**, wygasła. Polisa bez dat ma swój
  chip i przypomnienie pod tabelą — bez nich wykaz nie pokaże wznowień.
- **Składka miesięczna**: zapisana, a bez niej 1/12 rocznej ze znakiem „≈"
  i przypisem (raty bywają droższe).
- **CSV dla Excela**: BOM, średnik, przecinek dziesiętny; tylko widoczne
  wiersze. Nazwa klienta zaczynająca się od `=`, `+`, `-`, `@` dostaje
  apostrof — inaczej arkusz wykonałby ją jako formułę.
- Koniec ochrony nie przed początkiem: pilnuje przeglądarka, `ud_lead_zmien`
  / `ud_lead_polisa_reczna` (`bledne_dane` z polem) i ograniczenie
  `lead_ochrona_kolejnosc` w bazie. Wyjście z „Wygrany" zeruje numer i daty
  razem z kwotami (historia je pamięta).
- Filtry okresu i agenta są wspólne ze Statystykami
  (`src/lib/statystyki/Filtry.svelte`, `filtr.js`).

### Odczyt polis z PDF (v.0.63, 05.10.2026)

Pytanie właściciela: „nie odczytasz z polis numerów polis???". Zmapowane na
pięciu prawdziwych polisach Leadenhall z produkcji (kopie na Dysku Google,
`Nazwisko_LHC…[_PIN].pdf`): LW044/AD_D_TTD_PTD, LW047/MEDICARE i
LW050/TTD/UNIPRO („Beauty"). Wszystkie mają ten sam zapis:

```
Polisa nr LHC3100906
4. Okres ubezpieczenia 5 lutego 2026 - 4 lutego 2027      (Beauty: pozycja 3)
Składka 3 432 zł / Opłata dystrybucyjna 336 zł / 3 768 zł płatne w 12 ratach
Świadczenie 7 000 zł miesięcznie                          (tylko Beauty)
```

- **Kwoty z polisy czyta zwykły czytnik ofert** (`parseLeadenhall`) — działał
  na polisach od początku. Brakowało numeru, okresu i świadczenia z polisy
  „Beauty" — to robi `src/lib/pdf/polisa.js` (`daneZPolisy`), wołany
  z `czytnik-polis.js` na tym samym tekście. Dokument, którego czytnik ofert
  nie rozpozna, nadal oddaje numer i daty.
- **Numer awaryjnie z nazwy pliku** — tylko wzorzec `LHC` + 6–8 cyfr
  (`numerZNazwy`), tylko gdy w treści go nie ma (np. skan bez warstwy tekstu).
- **Data niepewna = pusta.** Jedna data bez drugiej, koniec przed początkiem
  albo nieistniejący dzień — obie zostają puste.
- **Polisy CEU nie widzieliśmy** (na Dysku są tylko oferty `LOIP/…`) — wzorce
  są ogólne („Polisa nr / Numer polisy", „od … do …", DD-MM-RRRR i DD.MM.RRRR).
  Przy pierwszej polisie CEU sprawdź, co wyszło, i dopisz jej układ do testu.
- Odczyt przy wgraniu („Dane sprzedaży", „Dodaj polisę") **wypełnia pola do
  sprawdzenia** — zapis dopiero przyciskiem agenta, jak przy kwotach.
- **Wykaz polis → „Uzupełnij z plików PDF (N)"** — dla polis z plikiem, którym
  brakuje numeru albo dat (bez zarchiwizowanych). Po jednym leadzie na żądanie
  (`POST /panel/polisy/api/uzupelnij`, `uzupelnijZPolisy`) — PDF polisy ma
  ~25 stron, a strona pokazuje postęp. Serwer czyta NAJNOWSZY plik przy leadzie
  (hasło z PESEL-u klienta) i wpisuje **tylko puste pola**: numer, okres,
  a sprzedaży bez kwot — kwoty. Jedno nadpisanie jest celowe: składka roczna
  równa kwocie DO ZAPŁATY z polisy to sprzedaż zapisana z opłatą
  dystrybucyjną (sprzed 04.10.2026) — dostaje składki bez opłaty. Zapis idzie
  operacją `sprzedaz` (`ud_lead_zmien`: wersja, uprawnienia, historia
  z poprzednimi wartościami) — **bez migracji**.
- **Data wystawienia z polisy NIE jest czytana** („Warszawa, 4 lutego 2026").
  Data sprzedaży bierze się z początku ochrony — patrz niżej.

### Data sprzedaży = dzień przed początkiem ochrony (część 7, decyzja z 05.10.2026)

„Data sprzedaży to zawsze dzień przed początkiem ochrony." Regułę trzyma SQL
(`ud_data_sprzedazy(ochrona_od)` — południe czasu polskiego dnia przed
ochroną, jak „Dodaj polisę"), więc działa w każdej ścieżce zapisu:

- wejście do „Wygrany" i „Dane sprzedaży" (`ud_lead_zmien`) z datą początku
  ochrony ustawiają z niej datę sprzedaży; bez daty ochrony — jak dawniej
  (chwila wejścia do „Wygrany", poprawka jej nie rusza). Zapis z tymi samymi
  danymi, ale złą datą sprzedaży, ją naprawia (nie kończy się `bez_zmiany`),
  a poprzednia data idzie do historii;
- „Dodaj polisę" (`ud_lead_polisa_reczna`): z datą ochrony pole „Data
  sprzedaży" jest tylko do odczytu i pokazuje dzień przed ochroną — także
  w przyszłości, gdy polisa jest wystawiona z wyprzedzeniem (wtedy nie
  obowiązuje zakaz przyszłej daty). „Ochrona na rok" bez daty ochrony liczy
  ją od dnia PO dacie sprzedaży;
- „Uzupełnij z plików PDF" wpisuje datę ochrony, więc przestawia też datę
  sprzedaży.

Okno „Dane sprzedaży" pokazuje pod datami podpowiedź „Data sprzedaży: … —
dzień przed początkiem ochrony" (`PolaPolisy.svelte`, `dataSprzedazyZOchrony`
w `src/lib/polisy/model.js` — tylko do pokazania, zapisuje baza). Prowizji
i składek reguła nie rusza; zmienia okres, do którego sprzedaż wpada
w statystykach i w wykazie. Migracja poprawiła sprzedaże już zapisane z datą
ochrony (wpis „Korekta: data sprzedaży = dzień przed początkiem ochrony").

### Status polisy to kolor ramki dat (05.10.2026)

W wykazie zamiast słowa pod datą cały okres ochrony stoi w ramce: **zielona**
— aktywna, **pomarańczowa** — wygasa w ciągu 30 dni, **czerwona** — wygasła,
**niebieska** — ochrona jeszcze się nie zaczęła. Bez dat — szara przerywana
ramka „Bez dat ochrony". Słowo zostaje w podpowiedzi (`title`) i w tekście dla
czytnika ekranu (sam kolor nic by mu nie powiedział); nad tabelą stoi legenda.
Krawędzie mają ≥ 3:1 do bieli, tekst ≥ 7:1 do swojego tła.

Uruchomione przez właściciela 05.10.2026: pięć polis dostało numer i okres
ochrony, Iwona Buza składkę 3 528 / 294 zamiast 3 876 / 323 (z opłatą 348 zł).

### Klienci → kolumna „Akcja" zamiast „Zawód" (v.0.65, 05.10.2026)

Zakładka „Klienci" pokazuje, gdzie klient jest w procesie — **z etapu jego
leada na tablicy** (jeden lead na klienta), nie ze statusów ofert. Tablica to
jedno miejsce prowadzenia sprawy, a synchronizacja i tak ustawia etap z ofert;
dwa źródła dawałyby dwie prawdy. Mapa w `src/lib/klienci/akcja.js`:
Nowy → „Do kontaktu", Oferta → „Oferta wysłana", Decyzja klienta → „Czeka na
decyzję klienta", Wygrany → „Klient ubezpieczony" (po końcu ochrony —
„Polisa wygasła"), Przegrany → „Klient zrezygnował" (powód w podpowiedzi);
etap spoza mapy — jego nazwa. Odznaka prowadzi do leada na tablicy. Lista
(`listaKlientow` w `src/lib/server/klienci.js`) woła przy wejściu tę samą
synchronizację co tablica, więc nowy klient od razu ma etap. Widoczność bez
zmian (`klienciWidoczni`). Test: `klienci.spec.js` (SSR na prawdziwym SQL,
`/__test/ssr-klienci`) i `test:leady-model`.

**Archiwum tablicy = archiwum Klientów (v.0.67, decyzja z 05.10.2026).**
Klient, którego lead zarchiwizowano na tablicy, znika z listy i stoi
w widoku „Archiwum" (`/panel/klienci?widok=archiwum`, przełącznik z licznikami
nad tabelą). Widok idzie przez adres, nie przez stan komponentu — da się go
zapisać w zakładce i sprawdzić w SSR. W archiwum etap zostaje (np. „Klient
ubezpieczony"), ale bez odnośnika: zarchiwizowanego leada nie ma na tablicy.
Klient bez leada zostaje na liście. Karta klienta otwiera się z obu widoków.

### Klienci: świadczenie, stan oferty, menu, sąsiedzi na karcie (v.0.80, 20.11.2026)

Prośba właściciela z 20.11.2026. Kolumny: Klient (nazwisko, pod nim telefon
jako `tel:`), **Świadczenie**, Akcja, Źródło, Przypisany do, Dodano —
kolumny „Kontakt" już nie ma (e-mail jest w wyszukiwaniu i w menu).

- **Świadczenie** = miesięczne świadczenie z okresowej niezdolności,
  `ud_clients.temp_incapacity_sum`. Kolumna jest na produkcji **tekstem**
  (20.11: 73 z 83 to same cyfry, 10 pustych) — czyta ją `kwotaZTekstu` jak
  SQL-owe `ud_kwota`; do przeglądarki idzie liczba, śmieci dają „—", nigdy
  NaN. Format „8000 zł/mies." — polski zapis nie grupuje liczb czterocyfrowych.
- **Pod odznaką Akcja — stan najnowszej WYSŁANEJ oferty** (`sent_at`, także
  w archiwum — archiwizacja to porządek na liście, nie koniec sprawy; wtedy
  „· w archiwum"): `src/lib/klienci/oferta.js`. „Otwarta" znaczy, że klient
  wpisał kod i zobaczył ofertę **po ostatniej wysyłce**: `viewed_at` ustawia
  tylko pierwsze otwarcie w statusie `sent`, a ponowna wysyłka podbija
  `sent_at` i `wersja`, więc `viewed_at` < `sent_at` to otwarcie poprzedniej
  wersji (20.11: 6 z 18 ofert `sent`). Brzmienie:
  „wysłana 10.11 · otwarta 12.11", „wysłana 15.11 · nieotwarta",
  „wysłana ponownie 16.11 · nieotwarta (poprzednia wersja otwarta 12.11)",
  na końcu decyzja („· wariant wybrany 07.11" / „· rezygnacja 08.11"); wybór
  bez otwarcia po ostatniej wysyłce (karta otwarta wcześniej) nie twierdzi
  ani „otwarta", ani „nieotwarta". Wyszukiwanie dokładnie „otwarta",
  „nieotwarta" albo „decyzja" filtruje po stanie, nie po tekście —
  „nieotwarta" i „poprzednia wersja otwarta" zawierają słowo „otwarta".
- **Menu wiersza na lewy przycisk** (decyzja właściciela): kliknięcie
  w wiersz poza odnośnikiem, przyciskiem i polem otwiera menu: Otwórz kartę
  klienta, Utwórz ofertę, Pokaż na tablicy (gdy lead jest na tablicy),
  Zadzwoń, Napisz e-mail, Kopiuj telefon. Nazwisko dalej prowadzi wprost do
  karty. Lewy klik nie otwiera menu przy zaznaczonym tekście, drugim
  kliknięciu podwójnego i z klawiszem modyfikującym; prawy klik — te same
  wyjątki co na tablicy (Shift, odnośniki, pola, zaznaczenie zostawiają menu
  przeglądarki; `src/lib/menuKontekstowe.js`, wspólne z `Tablica.svelte`).
  Z klawiatury: przycisk „⋯" w pierwszej komórce. Komunikat „Skopiowano
  telefon" idzie przez stały region `role="status"` (region dodany razem
  z tekstem czytniki często przemilczają).
- **`Menu.svelte` (wspólne z tablicą): Enter/Spacja na pozycji-odnośniku
  klika odnośnik** — wcześniej Enter tylko zamykał menu i „Zadzwoń" na
  tablicy nie dzwonił. Po `tel:`/`mailto:` fokus wraca na przycisk menu
  (strona zostaje); po odnośniku wewnętrznym — nie.
- **Karta klienta: „← Poprzedni klient" / „Następny klient →" i „N z M"**
  w kolejności i z filtrami listy (`?widok=`, `?zrodlo=` jadą w odnośnikach
  i w „Wróć do listy"). Kolejność i filtry są w JEDNYM module,
  `src/lib/klienci/lista.js` (`created_at` malejąco, remis po `id`) —
  `klienciWKolejnosci()` w `server/klienci.js` służy i liście, i strzałkom,
  więc nie mogą się rozjechać. Strzałki liczą tylko widocznych klientów
  (`klienciWidoczni`) i nie wołają synchronizacji tablicy. Gdy wyliczenie
  sąsiadów się nie uda, karta i tak się pokazuje, ze strzałkami nieaktywnymi.
  Dane karty są `$derived` — zwykłe `const` zostawiało po przejściu do
  sąsiada poprzedniego klienta pod nowym adresem.
- Lista i strzałki czytają wszystkich widocznych klientów, więc obie podlegają
  limitowi 1000 wierszy PostgREST (lista podlegała mu już wcześniej).

Testy: `klienci.spec.js` (SSR), `klienci-menu.spec.js` i
`klienci-karta.spec.js` (przeglądarka, harnessy `test/leady/klienci.html`
i `karta.html` z prawdziwymi stronami), `menu.spec.js`, `test:leady-model`.
Panelowy `playwright.config.js` ma na sztywno `chromium-1194`; w obrazie bez
niego: `PLAYWRIGHT_CHROMIUM=/opt/pw-browsers/chromium-<wersja>/chrome-linux64/chrome`.

### Nagłówek: „Ustawienia" zamiast trzech zakładek (v.0.66, 05.10.2026)

Wysyłki, Panel Admina i dawne Ustawienia są jedną pozycją **„Ustawienia"
w prawej części nagłówka, tuż przed nazwą konta** (decyzja właściciela).
Strony zostały pod swoimi adresami (`/panel/logi`, `/panel/admin`,
`/panel/ustawienia`) — siedzą w zakładkach przeglądarki, w odnośnikach
i w akcjach formularzy; łączy je pasek sekcji `UstawieniaNav.svelte`
(Wysyłki · Panel Admina · Ustawienia systemu). Lista sekcji i reguła
podświetlenia: `src/lib/ustawienia.js`. Agent ma tylko Wysyłki, więc
przycisk prowadzi go tam, a pasek z jedną pozycją się nie pokazuje.
Nagłówek zawija się na telefonie (`.header` z `flex-wrap`) — wcześniej nazwa
konta i „Wyloguj" wychodziły poza ekran. Test: `ustawienia.spec.js`.

### Model danych (tylko stan procesu — dane osobowe czytamy ze źródła)

| Obiekt | Rola |
|---|---|
| `ud_leady` | etap, opiekun, następne działanie, **wersja**, `etap_od`, dane sprzedaży (`skladka_roczna`, `skladka_mies`, świadczenia, `sprzedaz_wariant_id`, `sprzedawca_id`, `sprzedano_at`); zawsze `klient_id` |
| `ud_leady_historia` | wpis przy każdej zmianie + **dziennik idempotencji** (`unique (lead_id, klucz)`) |
| `ud_leady_notatki`, `ud_leady_widok_uzytkownika` | notatki; osobisty stan zwinięcia etapów (per użytkownik × pipeline) |
| `ud_leady_pipeline`, `ud_leady_etap` | jeden pipeline „Sprzedaż": Nowy → Oferta → Decyzja klienta → Wygrany (składka roczna wymagana) / Przegrany (powód utraty wymagany); Kontakt wyłączony |
| `ud_leady_baza` | widok z imieniem/e-mailem/telefonem z kartoteki klienta, `opiekun_admin` i danymi sprzedaży; tylko leady klientów |
| `ud_leady_pliki` | polisy przy leadzie: kubełek `ud-polisy`, ścieżka `<lead>/<uuid>.pdf`, nazwa, kto dodał; kasowane razem z leadem (obiekt w kubełku zostaje) |
| `ud_user_profiles.prowizja_procent` | stawka prowizji agenta (% składki rocznej); `ud_leady.prowizja_procent` — jej migawka z chwili sprzedaży |
| `ud_leady.polisa_numer`, `ochrona_od`, `ochrona_do` | numer polisy i okres ochrony sprzedaży — wykaz polis (`ud_leady_polisy`) |

Dostęp: RLS bez polityk, wszystko tylko dla `service_role` (panel przez
`createAdminClient`). `ud_leady` **nie ma kolumn z danymi osobowymi** — test SQL
tego pilnuje.

**Nie ma wyzwalacza na `ud_clients` i nie wolno go dodawać.** Wniosek to jedyna
ścieżka, którą wpływają pieniądze (ABSOLUTE_RULE). Leady powstają w
`ud_leady_synchronizuj()`, wołanej przy otwarciu tablicy: dokłada klientów
(etap startowy z ofert: kupiona → Wygrany, wybrana → Decyzja, wysłana albo
obejrzana → Oferta, odrzucona → Przegrany, robocza albo brak → Nowy). Kupiona
z zapisanym wyborem wariantu wnosi od razu dane sprzedaży. Tablica nie ma
**żadnego** wyzwalacza (od 02.10 także na szkicach).

Zamknięcie sprawy (Wygrany / Przegrany) kasuje zaplanowane działanie (zostaje w
historii) — inaczej przeterminowane „zadzwoń" krzyczałoby w nieskończoność.

### Jedna ścieżka zmiany stanu

Przeciąganie, menu, lista „Przenieś do…" i pole etapu w szczegółach wołają to
samo: `POST /panel/leady/api/zmien` → `ud_lead_zmien()` w SQL. Tam, atomowo i pod
blokadą wiersza: sprawdzenie aktywnego agenta, **wersji** (`expectedVersion`,
konflikt zamiast cichego nadpisania), **klucza idempotencji** (ponowienie →
ten sam wynik bez drugiego skutku; ten sam klucz do innej operacji →
`klucz_uzyty`), etapu (z innego pipeline'u / wyłączony → `niedozwolony`; FK w bazie
też go nie przepuści), pól wymaganych (`brak_danych`) i reguł opiekuna
(od 02.10 opiekuna zmienia wyłącznie administrator; agent działa tylko na
swoich leadach — cudzy i wolny to dla niego `brak_leada`).
Tożsamość wykonawcy bierze serwer z sesji — pola `userId`/`wykonawca` w ciele
żądania są ignorowane, do SQL idą tylko pola z białej listy.

Klient (`src/lib/leady/api.js`) po zerwanej odpowiedzi **ponawia tym samym
kluczem**; po wyczerpaniu prób nie zakłada, że zapis się nie odbył — pyta o stan
leada, a gdy i to się nie uda, oznacza kartę „Stan nieznany" z przyciskiem
„Spróbuj ponownie". Rollback optymistycznej zmiany tylko wtedy, gdy nic nowszego
nie zastąpiło karty; inaczej pobranie stanu serwera.

### Decyzje, które łatwo „poprawić" na gorsze

- **Wartość na karcie to MIESIĘCZNE świadczenie z okresowej niezdolności
  (zł/mies.)** — jedyna jednoznaczna kwota z wniosku. To nie składka ani
  przychód; etykiety mówią to wprost, suma kolumny też. Nie podpisuj jej „wartość
  leada". Wyjątek: w Wygrany karta i nagłówek pokazują **składkę roczną**
  sprzedanego wariantu.
- **Liczniki i sumy liczy SQL dla całego zbioru po filtrze** (`ud_leady_liczniki`),
  nie przeglądarka z załadowanych kart (K23). Filtr jest zdefiniowany w jednym
  miejscu (`ud_leady_dopasowane`); wyszukiwanie przez `strpos`, nie `ilike` —
  `_` i `%` są poprawnymi znakami w adresie e-mail.
- **Karta nie niesie e-maila ani PESEL-u**; szczegóły pokazują e-mail, zawód i
  kwoty, nigdy PESEL. Oferty w szczegółach czyta klient **z sesją agenta**, nie
  serwisowy — panel ma własne reguły dostępu do ofert.
- **Prawy klik**: `preventDefault` tylko gdy otwieramy własne menu. Natywne zostaje
  na linkach, polach, zaznaczonym tekście i przy Shift. Przycisk „…" i prawy klik
  czytają jeden model akcji (`akcjeLeada` w `model.js`).
- **Własny kontroler przeciągania** (`przeciaganie.js`), bez biblioteki: próg 7 px
  (zwykły klik otwiera szczegóły), Esc / puszczenie poza celem / utrata fokusu
  anulują, autoprzewijanie przy krawędziach, tymczasowy podgląd zwiniętego etapu
  po 600 ms (nakładka, bez przesuwania układu), kliknięcie po upuszczeniu połykane
  tylko na tej karcie. Na telefonie nie ma uchwytu — podstawą jest menu.
- Uprawnienia w menu to **podpowiedź**; decyduje SQL. Pozycja niedostępna zostaje
  widoczna z przyczyną (`aria-disabled` + opis), nie znika.

### Czego nie ma (poza MVP z wytycznych, świadomie)

Masowe przenoszenie i zaznaczanie, ręczna kolejność kart (sortowanie: działanie /
data / wartość), tagi na karcie, duplikowanie, trwałe usuwanie, „Konfiguruj etap…" (administrator
zmienia etapy w bazie), automatyzacje na zdarzeniach z historii, wysyłka e-maili
i SMS z tablicy. „Dodaj lead" prowadzi do formularza nowego klienta — lead
pojawia się w etapie Nowy po jego zapisaniu.

### Testy — `apps/panel`

```
pnpm test:leady-model     # logika widoku + klient API (Node, bez bazy)
pnpm test:leady-sql       # funkcje SQL na jednorazowym Postgresie (+ współbieżność)
pnpm test:leady-api       # warstwa serwerowa na PRAWDZIWYM SQL (kontrakt nazw argumentów)
npx playwright test       # K01–K25 i reszta, w przeglądarce
```

Testy SQL i przeglądarkowe stawiają własny klaster Postgresa (`initdb`; jako root
przez `runuser -u postgres`). **Bez binariów Postgresa kończą się błędem, nie
zielonym wynikiem.** Przeglądarkowe jadą po prawdziwych komponentach i prawdziwych
funkcjach serwerowych; zastąpione są tylko sesja (nagłówek `x-test-user`) i
transport do bazy (psql zamiast PostgREST). Awarie sieci są wstrzykiwane w
`test/leady/serwer.mjs` (zgubiona odpowiedź, 502 po wykonaniu, zerwane połączenie).
Wszystkie warstwy przeszły testy mutacyjne — celowo zepsuty kod (brak kontroli
wersji, brak blokady wiersza, tożsamość z ciała, brak formularza powodu, brak
zapisu zwinięcia…) daje czerwony wynik.

Testy przeglądarkowe działają domyślnie jako administrator (`otworz()` bez
`u`), bo on widzi wszystkie leady; reguły agenta mają własne scenariusze
(`polisy-widocznosc.spec.js`, K19 jako Olek). Czytnik PDF w serwerze testowym
rozpoznaje znaczniki w treści pliku (`UD-TEST-KWOTY`, `UD-TEST-HASLO`,
`UD-TEST-OPLATA`, `UD-TEST-POLISA`) — prawdziwej polisy w repozytorium nie ma
(dane osobowe), więc **odczytu z prawdziwego pliku Leadenhall testy nie
sprawdzają**. Układ tekstu polis pilnuje `test:leady-model` na fragmentach
przepisanych z prawdziwych polis (z wymyślonymi danymi); sam odczyt pięciu
prawdziwych plików sprawdzono ręcznie 05.10.2026 (numer, okres, kwoty — 5/5).

Strona statystyk i menu panelu (migająca zakładka) nie siedzą w harnessie
tablicy — `statystyki.spec.js` renderuje je po stronie serwera z prawdziwych
komponentów (`/__test/ssr-statystyki`, `/__test/ssr-uklad`), z danymi z tych
samych funkcji co ich `load`. `$app/stores` i `$app/navigation` podmienia
`test/leady/app-zaslepka.js`. Odpytywania co minutę w przeglądarce to nie
sprawdza — tylko to, co pokazuje świeżo wczytana strona. Okno „Dodaj polisę"
jedzie w przeglądarce na własnym harnessie (`test/leady/statystyki.html`,
`statystyki-polisa.spec.js`): prawdziwa strona, prawdziwe funkcje serwera i SQL;
`invalidateAll` z zaślepki pobiera dane strony ponownie. Ten sam harness
podaje wykaz polis (`statystyki.html?strona=polisy`, `polisy.spec.js`, także
test szerokości 390 px). Panelu Admina (pole stawki) harness nie ma — parser
stawki sprawdza `test:leady-model`.

**Czego testy NIE pokazują:** Firefoksa i Safari (K24 sprawdzono na Chromium —
w Firefoksie Shift + prawy klik zwykle nie wysyła `contextmenu` w ogóle, wtedy
aplikacja nie ma czego obsłużyć), dotyku na prawdziwym telefonie, czytnika
ekranu (są role, nazwy, regiony `status`/`alert` i zarządzanie fokusem, ale nikt
nie słuchał), schematu produkcji (atrapa ma tylko potrzebne kolumny) i PostgREST.

### Wdrożenie — kolejność (dopiero po wyraźnym słowie właściciela)

1. Migracja na produkcję **przed** panelem. Dodaje FK z `ud_leady` do `ud_clients`
   i wyzwalacz na `ud_wnioski_szkice` — na ułamek sekundy blokuje te tabele
   (wstawianie wniosku też). Rób to poza godzinami ruchu. Część 2 ma
   `lock_timeout` 5 s: przy zajętej tabeli odpada, zamiast trzymać wnioski
   w kolejce. **MCP nie przyjmie części 2** (funkcje z `UPDATE`/`DELETE` czekają
   na potwierdzenie, które nie dociera) — idzie przez SQL Editor.
2. Nazwa pliku migracji = wersja odnotowana przez bazę.
3. Panel (`REBUILD`, projekt `udappnew`, root `apps/panel`). Panel wdrożony przed
   migracją pokaże na `/panel/leady` komunikat o błędzie, reszta działa.
4. Pierwsze otwarcie tablicy utworzy leady dla wszystkich klientów i szkiców ze
   zgodą (etap startowy z ofert) — sprawdź to oczami.
5. Po wdrożeniu `cd apps/portal && node test/obciazenie-formularza.mjs` jak po
   każdej pracy.

---

## Newsletter — HTML do wklejenia w Resend

Wydanie opisuje `apps/portal/newsletter/<rrrr-mm>.json` (temat, preheader,
wstęp, artykuł wiodący, dwa „Warto przeczytać", ramka kalkulatora). HTML
buduje:

```
cd apps/portal && node scripts/newsletter.mjs 2026-10
```

Tytuły, adresy i okładki bierze z `artykuly.json`, dane spółki z `firma.ts` —
w pliku wydania są tylko zajawki i kolejność. Wynik, `newsletter/<wydanie>.html`,
właściciel wkleja w Resend Broadcasts (decyzja z 10.10.2026: kopiuje cały HTML
sam, skryptu wysyłki nie ma). Link do wypisu to `{{{RESEND_UNSUBSCRIBE_URL}}}` —
Resend podstawia go per odbiorca. Nadawca jak przy przypomnieniach:
`UtrataDochodu <info@utratadochodu.pl>` (domena zweryfikowana w Resend).

Stopka to dane spółki z `firma.ts` i zdanie z wypisem („Możesz się wypisać
z newslettera, ale po co?" — treść właściciela, 10.10.2026). Sekcji „Nasze
serwisy" nie ma, decyzją właściciela z tego samego dnia.

**Zajawki piszesz z treści artykułu, nie z pamięci.** Liczba w zajawce, której
nie ma w artykule, to nowe twierdzenie bez sprawdzenia z OWU i źródłami.

### Obrazki: JPEG w `public/email/`, na zawsze

- **Nie WebP z kubełka** — Outlook na Windowsie WebP-a nie pokazuje. Generator
  robi z wariantu 1600 px JPEG-i 1200 i 600 px
  (`public/email/artykuly/<slug>-<szer>.jpg`) i nie nadpisuje istniejących.
- **Nie `/_astro/`** — tam nazwa zmienia się z każdym buildem, a wysłany mail
  wskazuje adres latami. To jest ten jeden przypadek, w którym zdjęcie idzie do
  `public/` (zasada „src/, nigdy public/" dotyczy zdjęć na stronach).
- **Nie kasuj i nie przemianowuj** niczego w `public/email/` — każdy wysłany
  mail straciłby obrazek. Pilnuje tego `test/newsletter.spec.js`, który
  sprawdza KAŻDE wydanie w `newsletter/`, także stare.
- Logo: `scripts/email-logo.mjs` (znak z `Znak.astro` + napis krojem Public
  Sans, PNG 3×, białe tło — przezroczyste znikałoby w trybie ciemnym).
- `/email/*` jest wypisane z `_routes.json` — inaczej każde otwarcie maila to
  kilka wywołań funkcji brzegowej.

### UTM-y

`utm_source=newsletter`, `utm_medium=email`, `utm_campaign` z pliku wydania
(`newsletter_2026_10`), `utm_content` = miejsce w mailu (`temat-numeru`,
`artykul-2`, `kalkulator`, `logo`…). Bez UTM-ów wizyty z poczty lądują w GA4 jako ruch bezpośredni albo jako
odesłanie z `mail.google.com`, wymieszane z resztą.

UTM-y czyta wyłącznie GA4 (`G-MGB0RBTCC9`) i tylko u tych, którzy zgodzą się
na analitykę (Consent Mode w trybie basic). Zgoda musi paść **na stronie, na
którą prowadzi link** — tag startuje dopiero po niej i bierze adres bieżącej
strony; kto przejdzie dalej przed kliknięciem w baner, wpada do ruchu
bezpośredniego. Wniosek z newslettera widać w GA4 tylko jako odsłonę
`/podziekowanie/` w takiej sesji: portal nie wysyła do GA4 osobnego zdarzenia,
a konwersja Ads idzie wyłącznie do Ads.

**Resend nie liczy dziś niczego poza doręczeniem.** Na 11.10.2026 domena
`utratadochodu.pl` ma w Resend wyłączone i śledzenie kliknięć, i otwarć.
Włącza się je dla całej domeny, więc obejmie też przypomnienia
z `wniosek-przypomnienie` (link wycofania zgody pójdzie przez przekierowanie
Resend — po włączeniu sprawdź, że fragment `#id=…&sig=…` dochodzi). Piksel
otwarć i linki z identyfikatorem odbiorcy to dostęp do urządzenia odbiorcy
(art. 399 PKE), więc ich mierzenie powinno stać w treści zgody na newsletter.

Od 21.11.2026 UTM-y trafiają też do wniosku (`form_data.zrodlo`, sekcja
„Źródło leada"): kto kliknie w newsletterze i złoży wniosek w tej samej
wizycie, jest w panelu „Inne: newsletter" — niezależnie od zgody na cookies,
bo to nasz własny zapis przy wniosku, nie GA4.

### Komu wolno wysłać

**Newsletter to informacja handlowa — tylko do osób, które zgodziły się na nią
e-mailem (art. 398 Prawa komunikacji elektronicznej).** Na 10.10.2026 serwis
takiej zgody nie zbiera nigdzie: zgoda w kreatorze dotyczy wyłącznie kontaktu
w sprawie niedokończonego wniosku, a `ud_clients` i `udochodu_contacts` nie
mają pola zgody marketingowej. Lista w Resend musi więc pochodzić ze źródła,
które zgodę ma — nie z kartoteki klientów.

---

## Język klienta: „prywatne L4” i odpowiedź pod H1 (na produkcji od 15.12.2026)

Zadanie właściciela: `PROMPT_ClaudeCode_jezyk_klienta_UD.md`. Dane z analityki
z 8.12.2026: wejścia z ChatGPT rosną, lądują na OWU (ok. 35%), stronie głównej,
wniosku i stronach zawodów, a na blogu — zero. Klienci szukają „prywatne L4”
(Semrush, baza `pl`: 2 400 wyszukiwań miesięcznie wobec 1 600 dla
„ubezpieczenie od utraty dochodu”). Indeks OpenAI bierze fragment zakotwiczony
w H1, więc o cytowaniu decyduje ok. 200 znaków pod H1.

**Stan na 15.12.2026: WDROŻONE** po „puszczamy wszytko” właściciela: strona
`/prywatne-l4/`, zdania-odpowiedzi pod H1 (także na stronach `/uk/`), odnośniki
ze strony głównej i kalkulatora oraz osiem omówień OWU — te ostatnie
właściciel zaznaczył wprost w pytaniu o zakres. Przed wypchnięciem: pełny
zestaw Playwright 839/839, brama 14/0/1, część D przez bazę (60 ×
`net.http_post`).

- **Pod H1 stoi odpowiedź, nie instrukcja.** Akapit `data-odpowiedz` zaraz po
  `</h1>` (ten sam selektor co `speakable` w `seo.ts`) na `/`, `/kalkulator/`,
  `/jak-to-dziala/`, `/dokumenty/`, `/wylaczenia/`, `/prywatne-l4/` i stronach
  zawodów: co to jest (polisa od utraty dochodu, potocznie „prywatne L4”), ile
  kosztuje i ile wypłaca — kwoty z `symuluj()`. Kwota świadczenia zawsze z „do”
  (to górna granica). Pilnuje tego `test/odpowiedz.spec.js` (pierwsze 200 znaków
  po H1: „prywatne L4” albo kwota, bez trybu rozkazującego na początku).
- **`DOCHOD_PRZYKLADOWY` w `symulacja.ts`** (18 000 zł) to jedno źródło dla
  karty kalkulatora i zdań-odpowiedzi na stronie głównej i w kalkulatorze.
- **`/prywatne-l4/`** — strona pod frazę klienta: przedział składki, zasiłek
  z ZUS obok świadczenia (bez sumy), okres wyczekiwania z wyjątkiem szpitalnym,
  wyłączenia z `wylaczenia.ts`, ramka zakupu online z tekstem `KUP_ONLINE`
  (`?z=prywatne-l4`), FAQPage, wpis w `llms.txt`, link w stopce, ze strony
  głównej i z kalkulatora. Test: `test/prywatne-l4.spec.js`.
- **`<title>` i H1 starych stron zostały** — przynoszą ruch z ChatGPT.
  Propozycje nowych tytułów czekają na decyzję właściciela (raport z 11.12.2026),
  tak samo propozycje tytułów i zajawek 22 wpisów bloga (zajawka wpisu jest
  pierwszym akapitem pod H1 i ma być odpowiedzią). Slugi zostają; zmieniony wpis
  dostaje `zmieniono`, a zmianę trzeba powtórzyć w `aura_articles`.
- **Przekład ukraiński** zdań-odpowiedzi: «приватний лікарняний (prywatne L4)»
  przy pierwszym użyciu; nowe zdania czekają na sprawdzenie przez człowieka.
- **Omówienia OWU `/dokumenty/<slug>/`** — na produkcji od 15.12.2026
  (akceptacja właściciela; prawnik ich nie czytał). Zmiana treści omówienia =
  ponowne sprawdzenie z tekstem OWU i zgoda właściciela. Treść w
  `src/dane/omowienia/<slug>.json`, każdy punkt z paragrafem, sprawdzona przez
  autora i osobnego weryfikatora w tekście OWU. PDF-y zostają pod tym samym
  adresem, bez przekierowania i bez canonical na omówienie.

## Wersja ukraińska (`/uk/`) — na produkcji od 27.11.2026

**Scalona do gałęzi produkcyjnej 27.11.2026 decyzją właściciela („puszczaj
to").** Powstała na gałęzi `claude/wersja-ukrainska`; dalsze zmiany idą jak
każda praca nad portalem — od gałęzi produkcyjnej. Co zostało otwarte po
publikacji: „Po publikacji — co zostało otwarte" niżej.

**Stan na 27.11.2026: WDROŻONE.** PR #23 scalony (commit `8667855`), budowanie
Pages `utratadochodu` i `udappnew` — success. Z sandboksa tej sesji domena nie
odpowiadała, więc żywą stronę sprawdzono przez bazę (`net.http_get`): `/uk/`
i `/uk/wniosek/` 200 z `lang="uk"`, pary `hreflang` i flaga na `/`, `/wniosek/`
i `/uk/`, 7 adresów `/uk/` w mapie strony, IndexNow `zgloszono` (7 adresów,
HTTP 200), bundel kreatora na żywo niesie nowe zdanie o aktywnościach. Brama
formularza: 13 zaliczonych, 0 upadłych; część D pominięta w sandboksie
i powtórzona z bazy — 60 × `net.http_post` na `form-submit` z niepoprawnym
tokenem (to samo ciało co w skrypcie) → 60 × 400 „Weryfikacja bezpieczeństwa
nie powiodła się", zero 5xx, zero wpisów w `ud_errors`. Czasu odpowiedzi (p95)
tą drogą nie widać. **Nie sprawdzone:** wygląd w przeglądarce na żywej domenie
i `sprawdz-wdrozenie.sh`.

Od 26.11.2026 część portalu ma odpowiednik po ukraińsku: strona główna,
„Jak to działa", wyłączenia, przewodnik po wniosku i trzy zawody (programista,
fryzjer, kosmetyczka). Powód: w latach 2022–2025 Ukraińcy założyli w Polsce
109 tys. jednoosobowych firm (PIE), a po ukraińsku polskiej polisy od utraty
dochodu nie opisywał nikt.

**Gałąź odchodzi od `claude/portal-rebuild-seo-llm-yz2x4t` (produkcyjnej),
nie od `main`.** Pierwsza wersja (commit `01d60f2`) powstała z `main`, który
stoi od 12.10.2026 — czyli była przekładem polszczyzny sprzed sześciu tygodni
(zasiłek 2 240 zł, „od pierwszego dnia", Leadenhall i CEU jako
ubezpieczyciele, stara lista wyłączeń). 26.11.2026 gałąź produkcyjna została
do niej scalona, a przekład wyrównany z obecną treścią. **`main` nie jest
gałęzią produkcyjną** — pracę nad portalem zaczynaj od produkcyjnej, a PR
z wersją ukraińską kieruj do niej. Scalenie do produkcyjnej = wdrożenie.

| Co | Gdzie |
|---|---|
| lista par PL ↔ UK, `hreflang`, przełącznik | `src/lib/jezyki.ts` |
| strony | `src/pages/uk/` |
| treść trzech zawodów | `src/dane/uk/zawody.ts` |
| lista wyłączeń (przekład `src/lib/wylaczenia.ts`) | `src/dane/uk/wylaczenia.ts` |
| nazwy kroków wniosku, granice wieku, zdania o ZUS-ie i kalibracji | `src/lib/uk.ts` |
| napisy kalkulatora | `NAPISY` w `Kalkulator.svelte` |
| napisy banera cookies | `NAPISY` w `public/zgody.js` |

### Zasady, które łatwo złamać

- **Kod języka to `uk`, nie `ua`.** `ua` jest kodem kraju; jako `lang` albo
  `hreflang` jest błędny i wyszukiwarka go pomija.
- **Podkatalog, nie domena `.ua`.** Klienci prowadzą firmy w Polsce, a końcówka
  `.ua` kieruje wyszukiwarkę na Ukrainę i zaczyna od zera. Domena ukraińska
  może najwyżej przekierowywać na `/uk/`.
- **Formularz wniosku zostaje po polsku.** Zgody mają numer wersji i treść
  zatwierdzoną przez prawnika, zapisaną też w funkcji brzegowej; odpowiedzi
  w ankiecie medycznej są oświadczeniem klienta, a błąd przekładu obciążyłby
  jego. `/uk/wniosek/` jest przewodnikiem po polskim kreatorze, nie jego
  przekładem — dlatego nie ma pary `hreflang` z `/wniosek/`. Tłumaczenie
  kreatora to osobna decyzja właściciela i prawnika, nie ciąg dalszy tej pracy.
- **Treść ukraińska to przekład polskiej, zdanie w zdanie.** Polskie teksty
  były sprawdzane z OWU; zdanie dopisane tylko po ukraińsku jest nowym
  twierdzeniem o produkcie. Wyjątkiem jest sekcja „Якщо ви з України" na
  `/uk/` — tam każda pozycja ma w komentarzu źródło (polska treść sprawdzona
  z OWU, schemat wniosku, potwierdzenie właściciela albo przepis), a dwie
  odczytane tylko ze streszczenia OWU są oznaczone „DO SPRAWDZENIA".
- **Wyłączenia: przekład pozycja w pozycję, paragrafy z polskiego pliku.**
  `polaczone()` w `src/dane/uk/wylaczenia.ts` spina przekład z `GRUPY`
  z `src/lib/wylaczenia.ts` po numerze grupy i pozycji i bierze stamtąd
  `zrodla` (stoją na stronie w zapisie polskim, `lang="pl"`). Rozjazd liczby
  grup albo pozycji **przerywa build** — lepiej nie wdrożyć, niż postawić
  przekład przy cudzym paragrafie. Dodajesz pozycję po polsku — dodaj jej
  przekład w tym samym miejscu listy.
- **Kwot, limitów i okresów nie wpisuj.** Idą z `symulacja.ts`, `zus.ts`,
  `granice.ts` i ze schematu wniosku, tak jak po polsku. Zdania z kwotami
  (`ZUS_TEKST_UK`, `OPIS_KALIBRACJI_UK`, `LIMIT_CEU_ZDANIE_UK` w `uk.ts`) są
  przekładem polskich stałych, pole w pole, złożonym z tych samych liczb.
- **Te same zakazy co po polsku:** bez „od pierwszego dnia" (`першого дня`),
  okres wypłaty to czas NAJDŁUŻSZY (`щонайдовше`), zasiłek i świadczenie obok
  siebie bez sumy, „період очікування" (nie „каренція"). Ubezpieczyciel jest
  jeden — Lloyd’s Insurance Company S.A.; Leadenhall i CEU to „ковергольдери
  Lloyd’s", nigdy „страховики". Zdanie nie kończy się nazwą z „S.A." ani
  „sp. z o.o." (druga kropka).
- **Poprawiasz polski tekst — popraw ukraiński.** Dotyczy wyłączeń, pytań,
  etapów, treści trzech zawodów, `ZUS_TEKST`, `OPIS_KALIBRACJI`, napisów
  kalkulatora i banera cookies.
- **Zdania z `{wyrażeniem}` składaj w frontmatterze strony**, nie w szablonie
  (patrz „Astro gubi spację…") — strony ukraińskie tak robią.
- **Strona ukraińska nie ładuje Newsreadera ani Public Sans** — nie mają
  cyrylicy. `Baza.astro` podstawia tam kroje systemowe pod te same zmienne.
- **Odnośnik z ukraińskiej strony do polskiej ma `hreflang="pl"`** i polską
  nazwę (dokumenty, strony prawne, lista zawodów, artykuł o ciąży,
  odkładanie na `/kalkulator/`).
- **Przełącznik języka to flaga w pasku, na każdej szerokości od 340 px**
  (prośba właściciela z 26.11.2026). Flaga i nazwa należą do języka, NA KTÓRY
  się przełącza: na stronie polskiej ukraińska, na ukraińskiej polska.
  `Flaga.astro` to SVG, nie emoji (Windows nie ma flag w kroju systemowym),
  z ramką — biała i żółta połowa zlewałyby się z białym paskiem — i z
  `aria-hidden`; nazwę niesie `aria-label` odnośnika. Skrót „UA"/„PL" obok
  flagi stoi od 640 px, a na stronie polskiej znika jeszcze od 1024 do
  1279 px. **Szerokości paska są policzone, nie dobrane na oko** (komentarz
  w `Nawigacja.astro`): poniżej 390 px logo ma 18 px, przycisk 14 px i węższe
  marginesy (357,8 px z 360), od 390 px rozmiary pełne (386,5 px), a menu
  strony polskiej od 1024 do 1279 px ma odstępy 16 zamiast 20 px. Przy okazji
  zniknęło przewijanie w poziomie paska strony polskiej przy 360 px (było
  12 px poza ekranem, także na produkcji). Poniżej 340 px flagi nie ma —
  zostaje odnośnik „Українською" w stopce. Zmieniasz napis przycisku albo
  dokładasz pozycję menu — przelicz; pilnuje tego test „pasek z flagą mieści
  się w ekranie" (dziewięć szerokości, cztery strony).
- **Obsługa jest po polsku i strona mówi to wprost** przy każdym telefonie.
  Jeśli pojawi się obsługa po ukraińsku, zmień te zdania — nie wcześniej.
- **Polskie strony nie mogą się przez to zmienić.** Sprawdzone 26.11.2026:
  wszystkie 242 pliki `.md` polskich stron, `llms.txt`, `_redirects`,
  `_routes.json` i `_headers` z builda tej gałęzi są bajt w bajt takie jak
  z gałęzi produkcyjnej; w HTML-u polskich stron doszły tylko odnośniki
  `hreflang`, przełącznik w pasku i odnośnik w stopce. Po kolejnym scaleniu
  produkcyjnej powtórz to porównanie (dwa buildy, `diff` po `.md`).
  Wyjątek, świadomy: pasek nawigacji (punkt o fladze wyżej) wygląda na
  telefonie inaczej także na stronach polskich.

### Pliki dla sprawdzających przekład

```
cd apps/portal && pnpm build && node scripts/przeklad-do-weryfikacji.mjs
```

Zapisuje do `apps/portal/przeklad-do-weryfikacji/` (katalog w `.gitignore` —
wynik starzeje się przy każdej zmianie treści) instrukcję dla modelu
sprawdzającego ze słownikiem, po jednym pliku na stronę ukraińską, plik
z napisami wspólnymi (pasek, stopka, baner cookies) i `przeklad-uk-komplet.md`
ze wszystkim naraz. Właściciel wrzuca je do innych modeli językowych
(26.11.2026) — poprawki z ich odpowiedzi wprowadzasz w źródłach, potem build
i skrypt jeszcze raz.

- **Treść idzie z builda, nie ze źródeł** — segmenty to gotowe zdania
  z kwotami, nie szablony z `${…}`. Pary stron skrypt bierze z `hreflang`,
  więc nowy zawód po ukraińsku trafia do zestawienia sam.
- **Skrypt nie zgaduje.** Sekcje zestawia po nagłówkach, akapity — tylko gdy
  jest ich tyle samo; inaczej sekcja stoi „w całości" z uwagą. Inny układ
  nagłówków albo termin ze słownika, którego nie ma w tekście, to ostrzeżenie
  i kod wyjścia 2.
- **Akapit dopisany tylko po ukraińsku wpisujesz w skrypcie świadomie**:
  `DOPISKI_UK` (pojedynczy akapit), `TYLKO_UK` (cała sekcja, z zamierzoną
  treścią po polsku) albo `ROZNE_CELOWO` (sekcja celowo inna). Test
  „zestawienie do weryfikacji…" uruchamia skrypt i robi się czerwony, gdy
  jakakolwiek sekcja ma po polsku i po ukraińsku inną liczbę akapitów —
  26.11.2026 tak wyszedł akapit wstępu do ryzyk („Ryzyko w tym zawodzie różni
  się od biurowego…"), którego strony zawodów po ukraińsku nie miały.
- Zmieniasz słownik przekładu — zmień `SLOWNIK` w skrypcie; idzie do
  instrukcji dla sprawdzającego.

### Pierwsza weryfikacja przekładu — trzy modele, 27.11.2026

Żaden z trzech nie znalazł różnicy w kwotach ani zakazanej obietnicy. Każdy
zarzut był sprawdzony z polskim źródłem, zanim cokolwiek się zmieniło —
opinia modelu to materiał, nie polecenie (dwa z trzech proponowały np.
„дохід" za „przychód"). Lista spraw zamkniętych stoi też w instrukcji dla
sprawdzającego („Rozstrzygnięte po pierwszej weryfikacji").

**Słownik po weryfikacji — tych słów nie przywracaj:**

| Było | Jest | Dlaczego |
|---|---|---|
| симуляція (внеску) | орієнтовний розрахунок | po ukraińsku „симуляція" to przede wszystkim udawanie choroby |
| контрактники | фахівці на контракті | „контрактник" to żołnierz kontraktowy |
| дистрибуційна оплата | плата за дистрибуцію (opłata dystrybucyjna) | wszyscy trzej: sztuczne; nie „комісія" ani „винагорода агента" — to nie prowizja |
| кошти (świadczenie) | виплата | jedno słowo na świadczenie; „повернення коштів" (zwrot) zostaje |
| на трудовому договорі | за трудовим договором | kalka z „na umowie o pracę" |
| Строк розірвання | Строк попередження про розірвання | okres wypowiedzenia, nie termin rozwiązania |
| операція (za „zabieg") | медичне втручання | „zabieg" nie musi być operacją |
| понад десять | кільканадцять | „kilkanaście" to 11–19 |
| Перейти до змісту | Перейти до вмісту | „зміст" to spis treści |

Przy pierwszym użyciu stoi pełna nazwa: „страховий внесок", „страхова
виплата", „пільговий ZUS (preferencyjny ZUS)", „Косметолог (kosmetyczka)".

**Zostało, mimo zarzutów — z powodem:**

- **„допомога по хворобі" i „страхування на випадок хвороби"** — tak pisze
  sam ZUS po ukraińsku („Базові виплати на випадок хвороби" na zus.pl
  i gov.pl); dwa modele chciały „допомога по тимчасовій непрацездатності",
  czyli nazwy świadczenia ukraińskiego.
- **„варіант із виплатою до 24 місяців"** — wierne polskiemu „do 24 miesięcy"
  (decyzja właściciela z 21.10.2026). Zmiana na „щонайдовше" wymagałaby
  zmiany polskiego.
- **„поліс завжди його охоплює"** — przekład zdania z formularza („Ryzyko
  podstawowe — polisa zawsze je obejmuje").
- **„ковергольдери Lloyd’s (coverholders)" bez dopisku „upoważnieni
  przedstawiciele"** — to brzmienie ma tylko LW044 § 1 ust. 3; w CEU rola
  jest inna (komentarz w `firma.ts`).
- **„клаузула"** przy nazwach klauzul z oferty; przy RODO — „інформація про
  обробку персональних даних".
- **„виручка" za „przychód"** — „дохід" to dochód; w CEU liczy się przychód.

**Wiersz „Джерело:" ma przetłumaczony wstęp**, gdy polskie źródło zaczyna
się zdaniem („Wynika z definicji niezdolności: …"): `WSTEPY_ZRODEL`
w `src/dane/uk/wylaczenia.ts`. Paragrafy zostają po polsku. Nowe polskie
źródło-zdanie bez przekładu **przerywa build**.

**Zdanie pod „Aktywności podwyższonego ryzyka" w polskim formularzu —
zmienione 27.11.2026 decyzją właściciela.** Do tego dnia kreator mówił:
„Zaznacz, co uprawiasz regularnie. Nie wyklucza to z ochrony — wpływa na ocenę
ryzyka." Dwa z trzech modeli przeczytały przekład tego zdania jako obietnicę
ochrony (jeden jako błąd krytyczny), wbrew liście wyłączeń: aktywność z listy
jest objęta tylko wtedy, gdy potwierdzi to polisa, a CEU liczy także
jednorazowe uczestnictwo. Teraz w `Wniosek.svelte` stoi: „Zaznacz, co
uprawiasz regularnie. Zaznaczenie nie oznacza odmowy — wpływa na ocenę ryzyka.
Aktywność z listy jest objęta, jeśli potwierdzi to polisa." Przewodnik
`/uk/wniosek/` mówi to samo („позначка не означає відмови у страхуванні…").
**„Nie wyklucza to z ochrony" nie wraca** — pilnuje tego test w `uk.spec.js`
(formularz, lista wyłączeń i przewodnik). To podpowiedź pod polem, nie treść
zgody: nie ma numeru wersji i nie idzie do funkcji brzegowej.

### Nowy zawód po ukraińsku

Wpis w `ZAWODY_UK` (`src/dane/uk/zawody.ts`) z przekładem treści z
`packages/zawody/data/tresci.json`. Strona, para `hreflang`, kafelek na `/uk/`
i odnośnik w stopce powstają same.

### Sprawdzone z pełnym tekstem OWU przed publikacją (27.11.2026)

Dwa zdania sekcji „Якщо ви з України" były odczytane ze streszczenia PDF-ów.
27.11.2026 sprawdzone z pełnym tekstem sześciu OWU spod `/owu/<slug>.pdf`,
pobranym przez bazę (`net.http_get('https://r.jina.ai/<adres>')`, potem
`regexp_matches` po `net._http_response`):

- **Obywatelstwo — potwierdzone.** LW044, LW046 i LW047 § 15 ust. 18:
  „Ubezpieczony oznacza osobę fizyczną określoną w pozycji 3 Polisy"; CEU
  Utrata dochodu § 29 pkt 12, LOI Premium pkt 11, „dla zatrudniających" —
  „określoną w Polisie osobę fizyczną objętą ochroną ubezpieczeniową" plus
  warunki co do formy pracy. W żadnym z sześciu tekstów nie pada obywatelstwo,
  rezydencja ani prawo pobytu („miejsce zamieszkania" tylko przy właściwości
  sądu i w klauzulach dodatkowych). PESEL to wymóg wniosku (właściciel,
  26.11.2026), nie OWU.
- **Dokumenty do wypłaty w CEU — potwierdzone, zdanie doprecyzowane.** § 11
  ust. 2 (LOI Premium § 10 ust. 2): niezdolność trzeba udokumentować drukiem
  ZUS ZLA, a bez prawa do niego — zaświadczeniem o stanie zdrowia od lekarza
  prowadzącego. Ust. 3: samo zaświadczenie „nie będzie wystarczające", komisja
  lekarska powołana przez ubezpieczyciela może orzec inaczej — dlatego na
  stronie stoi „потрібно задокументувати" (nie „підтверджує") i zdanie
  o komisji. Język dokumentów też się zgadza: LW044 „w języku polskim lub
  angielskim", CEU „w języku polskim".

Tekst z konwertera ma w plikach Leadenhall spacje przed polskimi znakami
(„osob ę fizyczn ą") — szukaj wzorcem, który je dopuszcza (`osob ?[aęy]
+fizyczn`), inaczej wyjdzie fałszywe „nie ma".

### Po publikacji — co zostało otwarte

1. Przekład przeczytany przez osobę znającą ukraiński i polski. 27.11.2026
   sprawdziły go trzy modele językowe (sekcja wyżej) — człowiek jeszcze nie.
   Zdanie o komisji lekarskiej w „Документи для виплати" dopisane po tej
   weryfikacji — żaden model go nie czytał.
2. Baner cookies po ukraińsku — przekład 1:1 polskiego; akceptacja prawnika
   tak jak przy treści polskiej — jeszcze jej nie ma.
3. **Kto odpowiada na zapytanie po ukraińsku.** Właściciel (26.11.2026):
   asystentka z ElevenLabs. Stan i czego brakuje: „Asystentka po ukraińsku"
   w `asystent/przed-uruchomieniem.md`. Dopóki asystentki nie ma na stronie,
   zdania „Розмова — польською мовою" zostają.
4. Strony `/uk/` trafiają do mapy strony i do zgłoszenia IndexNow przy
   pierwszym wdrożeniu produkcyjnym — w Search Console warto sprawdzić pary
   `hreflang` po kilku dniach.

### Testy

`test/uk.spec.js` — 30 testów. Większość sprawdza zgodność z wersją polską
(te same kwoty, tyle samo wyłączeń, etapów, pytań, ryzyk i akapitów w każdej
sekcji, te same paragrafy przy wyłączeniach, te same pola w zdaniach o ZUS-ie
i w napisach kalkulatora), a nie samą wersję ukraińską; do tego zakazane
zwroty, nazwy podmiotów, `hreflang` w obie strony, flaga w przełączniku,
etykiety przewodnika porównane ze źródłem kreatora, zdanie o aktywnościach
podwyższonego ryzyka w formularzu i przewodniku, baner cookies po ruchu
sieciowym i szerokość paska od 360 do 1440 px. Kwoty w testach liczone
z tych samych plików co strona, nie wpisane. Jakości przekładu testy nie
sprawdzają.

---

## Serwis jest jasny — bez trybu ciemnego

Decyzja klienta, 2026-08-28. Nie proponuj ponownie i nie dokładaj wariantu
ciemnego „przy okazji".

Paleta w `apps/portal/src/styles/global.css` to jeden zestaw tokenów bez
odpowiedników dla `prefers-color-scheme: dark`. Ciemny bywa tylko tekst.
Dodanie drugiego zestawu to nie jest zmiana kosmetyczna: wymaga ponownego
sprawdzenia kontrastów wszystkich par kolor–tło, bo wartości policzone dla
bieli nie przenoszą się na ciemne tło.

Kontrasty, które już policzyliśmy dla tła białego:

| Token | Na bieli | Wymóg WCAG |
|---|---|---|
| `--color-linia-pole` (krawędź pola) | 3,09:1 | 3:1 dla elementów interfejsu |
| `--color-tekst-drugi` | 5,52:1 | 4,5:1 dla drobnego tekstu |
| `--color-tekst-trzeci` | 2,65:1 | **za mało na tekst** — tylko do ozdobników |
| `--color-alarm` (kwoty ZUS, błędy formularzy) | 5,98:1 | 4,5:1 — do 22.10.2026 #D6453D, 4,40:1 |
| `--color-akcent-ciemny` (linki, kwoty świadczenia, tło przycisków z białym napisem) | 5,97:1 | 4,5:1 — do 23.10.2026 #0E96D0, 3,34:1 |
| `--color-akcent-hover` | 7,65:1 | 4,5:1 — do 23.10.2026 #0B7CAF, 4,65:1 na bieli, 4,45:1 na `tlo-jasne` |
| `--color-akcent` (#1BAEE5) | 2,55:1 | **tylko ozdoby, obramowania i znak marki** — nie tekst |

Tekst stoi także na cyjanowych tłach (`tlo-jasne`, `tlo-cyjan`, `tlo-mocne`) —
`test/kontrast.spec.js` liczy kontrast tokenów tekstu z `global.css` na każdym
z nich, biały napis na przyciskach i kolory w samodzielnym CSS banera zgód
(`zgody.js`) i okienka awarii (`awaria.js`) — tych tokeny z `global.css` nie
obejmują, więc zmiana palety idzie też tam. Nowy kolor tekstu dopisz do tego
testu.

`--color-tekst-trzeci` nie nadaje się na treść, którą ktoś ma przeczytać.
Etykiety typu „Jednorazowe świadczenie" trafiły tam przez pomyłkę i wróciły
na `--color-tekst-drugi`.

---

## Zdjęcia — nazwa pliku to slug adresu, który ma je pokazać

Dwie warstwy, obie w `src/lib/obrazy.ts`:

| Katalog | Nazwa pliku | Widać na |
|---|---|---|
| `src/obrazy/zawody/` | `<slug-zawodu>` | `/<slug>/` |
| `src/obrazy/kategorie/` | `<slug-kategorii>` | `/zawody/<slug>/`, kafelki na `/`, oraz `/<slug>/` gdy zawód nie ma własnego |

Rozszerzenie nie ma znaczenia — `jpg`, `jpeg`, `png` i `webp` działają tak samo,
bo zestaw powstaje w różnych narzędziach i wymuszanie konwersji przed wrzuceniem
kończyło się plikiem, którego strona nie widzi. Serwowany jest i tak WebP,
niezależnie od formatu źródła. Ten sam slug w dwóch formatach naraz to błąd —
test go wyłapuje, bo `obrazy.ts` wybrałby jeden po kolejności rozszerzeń.

**Pliki idą do `src/`, nigdy do `public/`.** Tylko `src/` przechodzi przez
optymalizację; z `public/` plik leci do przeglądarki taki, jaki jest.

Podstrona zawodu bierze `zdjecieZawodu()`: własne zdjęcie, jeśli plik istnieje,
w przeciwnym razie zdjęcie kategorii. Dzięki temu zestaw zawodowy można
uzupełniać zawód po zawodzie — nie ma etapu, w którym część podstron stoi
pusta. Opis alternatywny idzie za tym, co widać: własne zdjęcie opisujemy
zawodem, odziedziczone — branżą.

Strona kategorii i kafelki na stronie głównej biorą **wyłącznie** zdjęcie
kategorii. Nigdy nie pożyczaj kategorii zdjęcia od któregoś z jej zawodów —
to była dokładnie ta pomyłka, którą opisuje akapit niżej.

Brak pliku to `null` i szablon po prostu nie renderuje pasa ze zdjęciem.

Wcześniej zdjęcie wisiało przy **każdym zawodzie z osobna** (pole `obraz`
w `zawody.json`), a strona kategorii brała je od pierwszego zawodu
alfabetycznie. Skutki: Budownictwo ilustrował biurowiec (bo Architekt),
Transport też biurowiec (bo Agent Celny), a dwóch prawników i informatyk
dostali `bezpieczenstwo.jpg` — zdjęcie mężczyzny z niemowlęciem na białym tle.
Pole `obraz` zostało usunięte z danych; nie przywracaj go.

Pilnuje tego `test/linki.spec.js`:
- żaden plik w żadnym z katalogów nie może mieć nazwy spoza slugów (kategorii
  albo zawodów — zależnie od katalogu),
- zawód z własnym plikiem faktycznie go pokazuje; test sprawdza to po opisie
  alternatywnym, bo Vite scala pliki o identycznej zawartości pod jedną nazwą
  assetu i sama nazwa nie rozstrzyga, którą gałęzią poszedł szablon,
- każda kategoria poza wymienionymi w `BEZ_ZDJECIA` musi mieć plik,
- **`BEZ_ZDJECIA` sprząta po sobie** — gdy plik się pojawi, test wywala się na
  nieaktualnym wpisie.

### Zdjęcie strony głównej ma inny układ niż reszta serii

Plik: `src/obrazy/hero.<jpg|jpeg|png|webp>`, wczytywany przez `obrazHero()`.
Brak pliku to sam gradient — pas nie renderuje ani obrazu, ani zasłony.

**Nie zamawiaj go według wzorca „bohater po prawej".** W pasie strony głównej
po prawej stoi karta kalkulatora (`lg:w-[26em]`, nieprzezroczysta) i zasłania
dokładnie ten fragment kadru, w którym na podstronach zawodu siedzi bohater.
Po lewej jest nagłówek i lead.

**Bohater ma stać na lewo od środka — jego prawa krawędź najdalej na 55%
szerokości kadru.** Wcześniej stało tu „mniej więcej na 58%" i to była pomyłka:
58% kadru to dokładnie miejsce, w którym stoi lewa krawędź karty.

Arytmetyka, bo bez niej ta wytyczna wygląda na widzimisię. Wysokość pasa
dyktuje karta kalkulatora — **1355 px, niezależnie od szerokości okna**. Lewa
krawędź karty to `szerokość/2 + 164` px, więc im szersze okno, tym bliżej
środka ekranu:

| Okno | Lewa krawędź karty | Zapas poziomy przy kadrze 3:2 |
|---|---|---|
| 1280 px | 63% | 753 px |
| 1440 px | 61% | 593 px |
| 1920 px | 59% | **113 px — za mało przy każdym `object-position`** |
| 2560 px | 56% | **0 — kadr skaluje się po szerokości, `object-position` bezczynne** |

Dlatego **przesunięcie `object-position` tego nie naprawia** i nie próbuj tego
drugi raz: powyżej okna `1355 × proporcje kadru` zdjęcie skaluje się po
szerokości i pozioma składowa `object-position` nie robi już nic.

Proporcje: **węższe niż 3:2, docelowo około 1,1:1**. Plik w repo ma 2808×2496
(1,125:1) — to oryginał 3744×2496 z Artlista przycięty o 25% z lewej, bo
bohaterka stała na 56% i karta ucinała jej pół głowy. Przy proporcjach ≤ 1,2:1
całą szerokość zdjęcia widać już od okna 1626 px, więc pozycja bohatera
przestaje zależeć od szerokości okna.

Kadr z generatora przychodzi szeroki (3:2 albo 21:9) i **trzeba go przyciąć
z lewej przed wrzuceniem do repo** — albo od razu zamówić bohatera po lewej.

Skutek uboczny, o którym warto wiedzieć: przesunięcie bohatera w lewo wsuwa go
pod mocniejszą część `.zaslona-hero` (95% bieli do 46% szerokości), więc zdjęcie
czyta się bardziej jako tło niż jako portret. To jest wymuszone układem —
między prawą krawędzią tekstu a lewą krawędzią karty jest zawsze 56 px
(`gap-14`), a głowa ma na ekranie ze 250 px. Nie ma pozycji, w której bohater
omija i tekst, i kartę. Rozjaśnienie zasłony wymaga przeliczenia kontrastów
z tabeli wyżej — lead ma 4,6:1 przy wymaganych 4,5:1, czyli zero zapasu.

Pilnuje tego `test/linki.spec.js`:
- bez pliku pas nie może mieć `zaslona-hero` (zasłona bez zdjęcia to ciemna
  plama, przez którą nie prześwituje nic),
- z plikiem pas musi mieć zasłonę i `object-[50%_25%]`,
- kadr źródłowy mieści się w 0,9–1,2:1; test czyta wymiary z `width`/`height`
  w zbudowanym znaczniku. **Nie sprawdza, gdzie w kadrze stoi bohater** — tego
  z pliku odczytać się nie da, więc po podmianie zdjęcia obejrzyj pas przy
  1440 i 1920 px,
- kafelki kategorii na stronie głównej liczone są **po opisie alternatywnym**,
  nie po wszystkich `<img>` — zdjęcie nagłówka też jest `<img>`, tylko z pustym
  `alt`, bo znaczenie niesie nagłówek leżący na nim.

### Kadr i tekst na zdjęciu

Nagłówek podstrony zawodu i kategorii leży **na zdjęciu**, nie pod nim. To nie
jest wybór estetyczny: gdy zdjęcie było osobnym pasem nad nagłówkiem, musiało
być niskie, żeby nie spychać treści poniżej ekranu — i ucinało bohatera w pół.
Przy tekście na wierzchu pas ma `min-h: clamp(26rem, 34vw, 38rem)`, więc kadr
21:9 traci w pionie ok. jednej piątej zamiast połowy.

Kadruj z zapasem nad i pod bohaterem, a lewą tercję zostaw spokojną — tam stoi
tekst.

**Pas przycina kadr od 25% wysokości, nie od środka** (`object-[50%_25%]`).
Domyślne `object-cover` tnie symetrycznie, a zdjęcia w tym zestawie mają twarz
w górnej tercji — przy oknie 1440 px widoczny fragment farmacji zaczynał się
na y≈346, podczas gdy oczy są na y≈300. Na stronie zostawał sam uśmiech.
Medycyna (oczy 270, kadr od 314) i budownictwo (oczy 350, kadr od 408) miały
to samo, tylko nikt tam nie zajrzał.

Zanim zmienisz tę wartość, przelicz, który fragment oryginału zostaje przy
oknie 1440 i 1920 px — wysokość pasa to `clamp(26rem, 34vw, 38rem)`, więc
nadmiar do przycięcia zmienia się razem z szerokością okna. Ta sama klasa
stoi na pasie zawodu, pasie kategorii, pasie strony głównej i na kafelkach
kategorii; test w `linki.spec.js` sprawdza trzy pierwsze.

Czytelność trzyma `.zaslona-hero` w `global.css`. Policzone nad najciemniejszym
możliwym zdjęciem (czerń pod spodem), w obrębie kolumny tekstu:

| Element | Kontrast | Wymóg |
|---|---|---|
| `h1` (`--color-tekst`) | 11,8–13,7:1 | 3:1 (duży tekst) |
| lead (`--color-tekst-drugi`) | 4,6–5,4:1 | 4,5:1 |
| etykieta (`--color-akcent-tekst`) | 5,0–5,8:1 | 4,5:1 |

Dwie rzeczy, których nie ruszaj bez ponownego przeliczenia:

- **Etykieta mono stoi na `--color-akcent-tekst`** (#0A6A96, 5,97:1). Do
  23.10.2026 `--color-akcent-ciemny` był jaśniejszy (#0E96D0, 3,34:1 na bieli
  — za mało dla 12 px); od tego dnia oba mają tę samą wartość. Nie rozjaśniaj
  `--color-akcent-ciemny` z powrotem — stoi na nim tekst i biały napis każdego
  przycisku „Policz składkę".
- **Wersja mobilna zasłony liczy stopnie w pikselach, nie w procentach.**
  Wysokość pasa zależy od długości tekstu, a ten jest inny na każdej ze 188
  podstron; przy procentach tekst potrafiłby wypaść tam, gdzie zasłona jeszcze
  przepuszcza zdjęcie. Szablon odsuwa tekst o 17 rem od góry, zasłona osiąga
  pełną siłę na 260 px.

Pilnuje tego `test/linki.spec.js` — sprawdza, że obraz, zasłona i `h1` siedzą
w jednym bloku, i że bez zdjęcia nie ma ani zasłony, ani odsunięcia od góry.

### Styl serii — i pułapka w style kicie na Artliście

Zestaw, który faktycznie leży w repo, wygląda tak: jasne, wysokie światło,
chłodna cyjanowa paleta pod tło serwisu, bohater **po prawej stronie kadru,
patrzący w obiektyw, z naturalnym ciepłym uśmiechem**, tło miękko rozmyte,
lewa tercja spokojna pod nagłówek. Kategorie mają 1920×1280 (3:2), zawody
1915×821 (21:9) — pas i tak przycina przez `object-cover`.

**Style kit „UtrataDochodu.pl — zdjęcia kategorii" na Artliście zawiera
przeciwną instrukcję i nie wolno go użyć bez poprawki.** W jego tekście stoi
„never smiling at the camera" i „No face looking into the lens". To jest
dokładnie ta wytyczna, która wyprodukowała pierwszy zestaw — odrzucony przez
klienta jako martwy. Paleta w kicie jest dobra, tekst nie.

Dopóki tekst kitu nie zostanie podmieniony, kolejne zdjęcia rób **bez kitu**,
z pełnym opisem w promptcie. Rzeczy, które muszą się w nim znaleźć:

- kontakt wzrokowy z obiektywem i szczery, swobodny uśmiech — to jest ten
  element, którego brak zabił pierwszy zestaw,
- wysokie światło, przewietrzone wnętrze, biele zostają bielami,
- paleta: `#1BAEE5`, `#CBE9F8`, `#F4FBFE`, stalowy błękit; bez ciepłego
  bursztynu, bez gradu teal-and-orange, bez HDR,
- bohater po prawej, lewa tercja pusta,
- pełna klatka, 50 mm, f/2.8, płytka głębia, naturalna skóra i dłonie,
- zero tekstu, napisów, logotypów i czytelnych ekranów.

Przy zawodach z budownictwa dopisz jeszcze, czego **nie** chcesz: nie biurowiec
z zewnątrz i nie architekt przy desce kreślarskiej — to była pierwotna pomyłka
opisana wyżej.

### Ile to kosztuje i czego nie zamawiać drugi raz

**Kredyty liczą się od sztuki, nie od rozdzielczości.** Sto za ujęcie,
niezależnie od tego, czy to 2K czy 3K. Wniosek: zawsze bierz najwyższą
rozdzielczość, a koszt kontroluj liczbą ujęć. Cztery sztuki „na wszelki
wypadek" to czterysta kredytów — przed każdym zleceniem sprawdź cenę przez
wycenę, jest darmowa.

Trzy rzeczy, które trzeba dopisać wprost, bo model sam ich nie zgadnie:

- **Uroda środkowoeuropejska.** Bez tego wychodzą rysy azjatyckie. Serwis jest
  polski i zdjęcia mają wyglądać na zrobione tutaj.
- **Przysłona f/5.6, nie f/2.8.** Przy f/2.8 tło robi się kremową plamą.
  Ma być czytelne: widać, że to jasne biuro z oknem. Dopisz wprost
  „background clearly recognisable, avoid heavy blur".
- **Kto jest na zdjęciu.** Płeć, wiek, kolor włosów. Zostawione modelowi
  kończy się losowaniem i drugim zleceniem za te same pieniądze.

Zdjęć wygenerowanych na Artliście **nie da się pobrać z tego środowiska** —
proxy blokuje `cms-toolkit-artifacts.artlist.io`, `ai-toolkit-generations.imgix.net`
i `mcp.artlist.io`. Wyniki widać w kliencie i pobiera je człowiek. Cała domena
`artlist.io` też jest zablokowana, więc panelu nie da się stąd obejrzeć — nie
zgaduj nazw zakładek, podaj znaczniki: datę, godzinę, model i liczbę sztuk.

### Pobrany plik gubi nazwę — i wtedy mapowanie po uuid nic nie daje

Pliki pobrane z panelu przychodzą nazwane **`_Seedream_50_<liczba>.jpg`**.
W tej nazwie nie ma ani identyfikatora pliku, ani generacji. `przemianuj.mjs`
dopasowuje po uuid w nazwie, więc **zadziała tylko wtedy, gdy pliki zachowają
nazwę z generatora** (`-t-e-x-t_-t-o_-i-m-a-g-e-<uuid>.jpeg`). Obie formy się
zdarzają, zależnie od tego, jak plik został pobrany.

Gdy przyjdą przemianowane, dopasowanie robi się tak: **`get_generation_status`
na identyfikatorze generacji zwraca gotowy obraz**. Mając parę
generationId → slug widać, jak wygląda każdy zamówiony zawód, i porównuje się
to z wgranymi plikami. Dlatego w pliku mapowania trzymaj **identyfikatory
generacji**, nie tylko uuid plików — te pierwsze pozwalają odtworzyć obraz,
drugie są bezużyteczne, gdy nazwa przepadnie.

**Nie dopasowuj specjalizacji medycznych po wyglądzie.** Przy partii wrześniowej
dwóch mężczyzn w identycznych niebieskich fartuchach okazało się weterynarzem
i neurochirurgiem — różnica była wyłącznie w tle (gabinet zabiegowy kontra
korytarz szpitalny). Zawody biurowe rozpoznaje się pewnie, bo prompt daje im
rekwizyt: kalkulator u księgowej, otwarta księga u audytora, kartony
w pustym mieszkaniu u agenta nieruchomości, monitory z wykresami u maklera.
Specjalizacje lekarskie takiego rekwizytu zwykle nie dostają.

### Jasność — instrukcja ekspozycji działa, ale nie do końca

Prośba „zdjęcia mogłyby być ciemniejsze" **nie przechodzi**, jeśli napiszesz ją
wprost — partia medyczna wyszła o 28% jaśniejsza od pierwszej serii. Działa
dopiero opis fotograficzny: „expose about a third of a stop under: bright but
NOT blown out, mid-tones stay rich, walls read as a faint tint rather than
paper white, highlights just below clipping". Z nim partia Prawo/Finanse/IT
wyszła o 13% jaśniejsza od pierwszej serii zamiast 28%.

Do parytetu z pierwszą serią to wciąż za mało. Jasność mierz, nie oceniaj okiem:

```
sharp(plik).stats() → średnia z channels[0..2].mean
```

Pierwsza seria ma około 171, partia medyczna 219, Prawo/Finanse/IT 193.
Partia 3 (wrzesień, „a FULL STOP UNDER" + zakaz bieli na bieli) wyszła na 153 —
po raz pierwszy ciemniej niż pierwsza seria, z dwoma ujęciami po 124. Pełna
przysłona to za dużo; następnym razem pół.

### Okładki artykułów bloga — naturalne kolory, współczesne wnętrze

**Każdy nowy artykuł dostaje zdjęcie — zawsze, bez pytania.** Decyzja
właściciela z 30.09.2026: artykuł bez okładki nie idzie na stronę, a o samo
zdjęcie się nie pyta, tylko je generuje. Jedno ujęcie na artykuł; drugie
dopiero wtedy, gdy klient pierwsze odrzuci.

Okładki bloga to nie seria zawodowa i nie biorą jej chłodnej, cyjanowej
palety. 28.09.2026 klient odrzucił dwie wersje z rzędu: pierwszą za niebieską
dominantę („jak w szpitalu"), drugą za przestarzałą kuchnię w tle („PRL").
Przyjęta trzecia: **nowoczesny salon**, dzienne światło, naturalne barwy.

W prompcie trzeba to napisać wprost, bo model sam tego nie dopilnuje:

- naturalne, neutralne kolory — bez niebieskiej dominanty i szpitalnego
  chłodu,
- współczesne mieszkanie, urządzone po 2020 roku; **bez kuchni w tle**,
  meblościanek, boazerii i wzorzystych płytek,
- reszta jak w serii: uroda środkowoeuropejska, f/5.6 z czytelnym tłem,
  płeć, wiek i włosy podane z góry.

Kadr 3:2, rozdzielczość 2K, sto kredytów za ujęcie. Pliku nie wgrywa się do
repozytorium: adres z generatora idzie do `aura_articles.preview_image_url`,
a normalizacja sama go pobiera i zapisuje warianty 800/1600 w kubełku (patrz
„Nowy artykuł w portalu").

**Okładka z generatora cięższa niż ~0,5 MB — przez wsrv.nl w 1600 px.**
Plik spoza kubełka normalizacja dekoduje sama (usługa skalowania Supabase
bierze tylko pliki z kubełka i powyżej 1,5 MB). Okładki 2K z Artlista ważą
280–430 kB i przechodzą; okładki partii 1 „Przychodzi… do lekarza” (generacje
z 30.10.2026) ważą 0,8–1,0 MB i każde wywołanie kończyło się 546
`WORKER_RESOURCE_LIMIT` (10.11.2026, stomatolog: dwie próby). Działa adres
`https://wsrv.nl/?url=<adres generatora, zakodowany>&w=1600&output=jpg&q=90` —
ten sam obraz, JPEG 1600 px, ~340 kB; warianty wychodzą 1600×1067. W SQL:
`'https://wsrv.nl/?url=' || replace(replace(replace(replace(replace(replace(preview_image_url,'%','%25'),'&','%26'),'?','%3F'),'=','%3D'),'/','%2F'),':','%3A') || '&w=1600&output=jpg&q=90'`.
Rozmiar źródła sprawdzisz przed publikacją: `net.http_get` z nagłówkiem
`Range: bytes=0-0` i `headers->>'content-range'`. Adres idzie przez cudzą
usługę — tylko dla obrazu, który i tak będzie publiczny.

**Bloom (trybloom.ai) zamiast Artlista**, gdy ten wymaga ponownego logowania
(26.10.2026, „przychodzi-lekarz-do-lekarza"): okładka z `bytedance/seedream-5-pro`
(`size: "2400x1600"`), ikony z `openai/gpt-image-2.5-flare` — pierwsza z opisu,
pięć kolejnych z nią jako obrazem wzorcowym, żeby zestaw był spójny. Marka
UtrataDochodu w Bloom ma starą paletę i nie przyjmuje briefów („not ready for
briefs"), więc kolory serwisu podajesz w promptcie. Wynik leży pod stałym
adresem `https://www.rainbrand.com/img/<id>` — ten idzie do
`preview_image_url`. Z sandboksa ten host jest zablokowany, ale narzędzie
zapisuje kopię WebP w pełnej rozdzielczości w `tool-results/` sesji — stamtąd
ikony poszły do repozytorium i dalej drogą przez GitHub.
