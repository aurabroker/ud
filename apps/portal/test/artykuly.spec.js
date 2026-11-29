import { test, expect } from '@playwright/test';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'node-html-parser';

/**
 * Testy bazy wiedzy.
 *
 * Dwie rzeczy warto pilnować automatycznie. Pierwsza: treść ma być w HTML-u,
 * bo poprzedni blog dokleał ją skryptem i osiem artykułów było niewidocznych
 * dla wyszukiwarki. Druga: redaktor pisze w CMS-ie, więc do treści regularnie
 * przecieka Markdown i hasztagi — normalizator ma to sprzątać, a nie my ręcznie
 * po każdej publikacji.
 */

const DIST = 'dist/blog';
const zrzut = JSON.parse(readFileSync('src/dane/artykuly.json', 'utf8'));

const strony = readdirSync(DIST, { withFileTypes: true })
  .filter((w) => w.isDirectory())
  .map((w) => ({ slug: w.name, html: readFileSync(join(DIST, w.name, 'index.html'), 'utf8') }));

test('każdy artykuł ze zrzutu ma własny adres', () => {
  const zbudowane = new Set(strony.map((s) => s.slug));
  const brakujace = zrzut.artykuly.filter((a) => !zbudowane.has(a.slug)).map((a) => a.slug);
  expect(brakujace, `artykuły bez podstrony: ${brakujace.join(', ')}`).toHaveLength(0);
});

test('treść jest w HTML-u, nie doklejana skryptem', () => {
  for (const { slug, html } of strony) {
    // Bierzemy sam <article>, żeby nie liczyć nawigacji i stopki.
    const wpis = html.match(/<article[^>]*class="wpis[^>]*>(.*?)<\/article>/s)?.[1] ?? '';
    const slow = wpis.replace(/<[^>]+>/g, ' ').split(/\s+/).filter(Boolean).length;
    expect(slow, `„${slug}" ma w HTML-u tylko ${slow} słów`).toBeGreaterThan(250);
  }
});

test('Markdown nie przecieka do renderowanej treści', () => {
  for (const { slug, html } of strony) {
    expect(html, `„${slug}" — nagłówek Markdown w akapicie`).not.toMatch(/<p>\s*#{2,3}\s/);
    expect(html, `„${slug}" — pozycja listy Markdown w akapicie`).not.toMatch(/<p>\s*-\s+\w/);
  }
});

test('hasztagi z social mediów nie trafiają na stronę', () => {
  for (const { slug, html } of strony) {
    const wpis = html.match(/<article[^>]*class="wpis[^>]*>(.*?)<\/article>/s)?.[1] ?? '';
    const akapity = [...wpis.matchAll(/<p[^>]*>([^<]+)<\/p>/g)].map((m) => m[1].trim());
    const spam = akapity.filter((t) => {
      const slowa = t.split(/\s+/).filter(Boolean);
      return slowa.length > 2 && slowa.every((s) => s.startsWith('#'));
    });
    expect(spam, `„${slug}" — akapit z samymi hasztagami: ${spam[0]?.slice(0, 60)}`).toHaveLength(0);
  }
});

test('nagłówki mają kotwice, do których da się linkować', () => {
  for (const { slug, html } of strony) {
    const wpis = html.match(/<article[^>]*class="wpis[^>]*>(.*?)<\/article>/s)?.[1] ?? '';
    const bezId = [...wpis.matchAll(/<h([23])(?![^>]*\sid=)/g)];
    expect(bezId, `„${slug}" — ${bezId.length} nagłówków bez id`).toHaveLength(0);
  }
});

test('lista artykułów prowadzi do wszystkich wpisów', () => {
  const indeks = readFileSync(join(DIST, 'index.html'), 'utf8');
  for (const a of zrzut.artykuly) {
    expect(indeks, `brak odnośnika do „${a.slug}"`).toContain(`href="/blog/${a.slug}/"`);
  }
});

test('kanał RSS wymienia wszystkie wpisy i jest poprawnym XML-em', () => {
  const rss = readFileSync(join(DIST, 'rss.xml'), 'utf8');
  expect(rss.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true);
  expect(rss).toContain('<atom:link href="https://utratadochodu.pl/blog/rss.xml"');
  expect(rss.match(/<item>/g) ?? []).toHaveLength(zrzut.artykuly.length);
  // Goły ampersand w XML-u to błąd parsowania, nie kosmetyka.
  expect(rss.replace(/&(amp|lt|gt|quot|apos|#\d+);/g, '')).not.toContain('&');
});

test('tabela w treści przewija się sama, a nie cała strona na telefonie', async ({ page }) => {
  /**
   * Tabela z pięcioma kolumnami jest szersza niż telefon. Bez kontenera
   * z normalizuj() przewijałaby się cała strona w poziomie — z nawigacją,
   * nagłówkiem i paskiem bocznym. Sprawdzamy oba końce: że kontener jest
   * w HTML-u i że przy 390 px strona naprawdę się nie rozjeżdża.
   */
  const wpisZ = (html) => html.match(/<article[^>]*class="wpis[^>]*>(.*?)<\/article>/s)?.[1] ?? '';
  const zTabela = strony.filter((s) => /<table[\s>]/.test(wpisZ(s.html)));
  expect(zTabela.length, 'żaden artykuł nie ma tabeli — test niczego nie sprawdza').toBeGreaterThan(0);

  for (const { slug, html } of zTabela) {
    const wpis = wpisZ(html);
    const tabel = (wpis.match(/<table[\s>]/g) ?? []).length;
    const wKontenerze = (wpis.match(/<div class="tabela" tabindex="0"><table[\s>]/g) ?? []).length;
    expect(wKontenerze, `„${slug}" — tabela poza kontenerem przewijania`).toBe(tabel);
  }

  await page.setViewportSize({ width: 390, height: 844 });
  for (const { slug } of zTabela) {
    await page.goto(`/blog/${slug}/`);
    const nadmiar = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(nadmiar, `„${slug}" rozpycha stronę na 390 px o ${nadmiar} px`).toBeLessThanOrEqual(0);
  }
});

test('obrazki w treści nie są wklejone jako data URI', () => {
  // Jeden taki wpis potrafi ważyć 1,3 MB i wjeżdża w kod strony.
  for (const { slug, html } of strony) {
    expect(html, `„${slug}" — obrazek jako data URI w treści`).not.toContain('src="data:image');
  }
});

test('żadne zdjęcie nie idzie do przeglądarki w oryginale z kubełka', () => {
  /**
   * Kubełek `article-images` trzyma pliki prosto z aparatu — najcięższy ma
   * 15,9 MB. Do przeglądarki mają iść wyłącznie warianty z podkatalogu
   * `normalized/` (800 i 1600 px, WebP), które robi funkcja brzegowa
   * `normalize-article-images` albo skrypt synchronizacji.
   *
   * Test patrzy na zbudowany HTML, nie na zrzut JSON: adres surowy potrafi
   * wejść też z treści artykułu, a nie tylko z pola okładki.
   */
  const surowy = /article-images\/(?!normalized\/)[^"']+/g;
  for (const { slug, html } of strony) {
    const trafienia = [...new Set(html.match(surowy) ?? [])];
    expect(trafienia, `„${slug}" pokazuje oryginał z kubełka: ${trafienia.join(', ')}`).toEqual([]);
  }
  const lista = readFileSync(join(DIST, 'index.html'), 'utf8');
  const naLiscie = [...new Set(lista.match(surowy) ?? [])];
  expect(naLiscie, `lista bloga pokazuje oryginał: ${naLiscie.join(', ')}`).toEqual([]);
});

test('kafelek z okładką ma oba warianty szerokości', () => {
  // Bez srcset ekran gęsty dostaje 800 px rozciągnięte do 1600 — rozmyte.
  const lista = readFileSync(join(DIST, 'index.html'), 'utf8');
  const zeZdjeciem = zrzut.artykuly.filter((a) => a.obraz);
  for (const a of zeZdjeciem) {
    expect(a.obrazDuzy, `„${a.slug}" ma okładkę bez wariantu 1600 px`).toBeTruthy();
    // Okładki idą przez /media/ (functions/media/[plik].js), nie wprost z kubełka.
    expect(lista, `„${a.slug}" — brak srcset w kafelku`).toContain(`/media/${a.obraz.split('/').at(-1)} 800w`);
  }
  expect(zeZdjeciem.length, 'zrzut nie ma ani jednej okładki').toBeGreaterThan(0);
});

test('kafel z „ZUS" nad tytułem pokazuje też słowo kluczowe artykułu', () => {
  // „ZUS" był jedynym napisem nad tytułem w sześciu kaflach naraz i nic nie
  // mówił o wpisie (właściciel, 28.10.2026). Obok idzie ostatni tag.
  const lista = parse(readFileSync(join(DIST, 'index.html'), 'utf8'));
  const etykiety = new Map();
  for (const kafel of lista.querySelectorAll('article')) {
    const slug = kafel.querySelector('h2 a')?.getAttribute('href')?.split('/')[2];
    const napis = kafel.querySelector('p.font-mono')?.text.trim() ?? '';
    if (slug) etykiety.set(slug, napis);
  }

  const zZus = zrzut.artykuly.filter((a) => a.tagi[0] === 'ZUS');
  expect(zZus.length, 'w zrzucie nie ma wpisu z ZUS na początku tagów').toBeGreaterThan(0);
  for (const a of zrzut.artykuly) {
    const oczekiwana = a.tagi[0] === 'ZUS' && a.tagi.length > 1
      ? `ZUS · ${a.tagi.at(-1)}`
      : (a.tagi[0] ?? '');
    expect(etykiety.get(a.slug), `kafel „${a.slug}"`).toBe(oczekiwana);
  }
  // Słowo kluczowe ma wyróżniać wpis: żadne dwa kafle z ZUS nie mają tego samego napisu.
  const napisy = zZus.map((a) => etykiety.get(a.slug));
  expect(new Set(napisy).size, `powtórzone napisy: ${napisy.join(' | ')}`).toBe(napisy.length);
  // Samo „ZUS" nie zostało na żadnym kaflu.
  expect(napisy.filter((n) => n === 'ZUS')).toEqual([]);
});

test('„Czytaj dalej" pod każdym wpisem prowadzi do innych wpisów i nie zostawia żadnego bez linku', () => {
  // Do 29.11.2026 lista brała wspólne tagi, a przy remisie najnowsze wpisy —
  // sześć starszych nie trafiało do żadnej listy i miało jeden link
  // wewnętrzny, z /blog/ (audyt Ahrefs z 28.11.2026). Teraz ostatnie miejsce
  // ma sąsiad w kolejności dat (powiazane() w lib/artykuly.ts).
  const slugi = new Set(strony.map((s) => s.slug));
  const wskazania = new Map([...slugi].map((s) => [s, 0]));
  for (const { slug, html } of strony) {
    const sekcja = html.match(/<h2[^>]*>Czytaj dalej<\/h2>(.*?)<\/section>/s)?.[1];
    expect(sekcja, `„${slug}" — brak sekcji „Czytaj dalej"`).toBeTruthy();
    const cele = [...sekcja.matchAll(/href="\/blog\/([^/"]+)\/"/g)].map((m) => m[1]);
    expect(cele.length, `„${slug}" — ${cele.length} wpisów zamiast 3`).toBe(Math.min(3, slugi.size - 1));
    expect(new Set(cele).size, `„${slug}" — powtórzony wpis: ${cele.join(', ')}`).toBe(cele.length);
    expect(cele, `„${slug}" poleca sam siebie`).not.toContain(slug);
    for (const c of cele) {
      expect(slugi.has(c), `„${slug}" poleca nieistniejący wpis „${c}"`).toBe(true);
      wskazania.set(c, wskazania.get(c) + 1);
    }
  }
  const bezWskazania = [...wskazania].filter(([, n]) => n === 0).map(([s]) => s);
  expect(bezWskazania, `wpisy, których nie poleca żaden inny: ${bezWskazania.join(', ')}`).toEqual([]);
});

test('„Czytaj dalej" w pliku .md — tytuł i zajawka polecanego wpisu nie są sklejone', () => {
  // Do 29.11.2026 w szablonie </h3><p> stały bez odstępu, a integracja
  // markdownowa spłaszcza odnośnik do jednej linii — wszystkie 66 odnośników
  // w .md wyglądały jak „…czy ZUS?Sprawdź, kiedy…" (sprawdzone na żywej
  // stronie). Odstęp daje `{' '}` w blog/[slug]/index.astro.
  const tytuly = new Map(zrzut.artykuly.map((a) => [a.slug, a.tytul ?? a.title]));
  let sprawdzonych = 0;
  for (const { slug } of strony) {
    const md = readFileSync(join(DIST, slug, 'index.md'), 'utf8');
    const sekcja = md.split(/^#+ Czytaj dalej\s*$/m)[1];
    expect(sekcja, `„${slug}/index.md" — brak sekcji „Czytaj dalej"`).toBeTruthy();
    for (const m of sekcja.matchAll(/\[([^\]]+)\]\(https:\/\/utratadochodu\.pl\/blog\/([^/)]+)\/\)/g)) {
      const [, tekst, cel] = m;
      const tytul = tytuly.get(cel);
      expect(tytul, `„${slug}" poleca wpis spoza artykuly.json: ${cel}`).toBeTruthy();
      expect(tekst.startsWith(tytul), `„${slug}" → ${cel}: tekst odnośnika nie zaczyna się tytułem: ${tekst.slice(0, 80)}`).toBe(true);
      expect(tekst.slice(tytul.length), `„${slug}" → ${cel}: tytuł sklejony z zajawką: ${tekst.slice(0, 90)}`).toMatch(/^\s+\S/);
      sprawdzonych += 1;
    }
  }
  expect(sprawdzonych).toBe(strony.length * Math.min(3, strony.length - 1));
});
