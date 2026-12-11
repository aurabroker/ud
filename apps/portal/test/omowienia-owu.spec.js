import { test, expect } from '@playwright/test';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Omówienia OWU — `/dokumenty/<slug>/`.
 *
 * Treść leży w `src/dane/omowienia/<slug>.json`, po jednym pliku na dokument.
 * Test pilnuje trzech rzeczy:
 *
 *  1. schematu — każdy punkt ma źródło w zapisie polskim („§ 7 ust. 4”,
 *     „klauzula 13”), a `slug` wskazuje dokument z biblioteki;
 *  2. strony — jest w buildzie, ma H1, odpowiedź zaraz pod nim, odnośniki do PDF-u,
 *     kalkulatora, wniosku i zakupu online, a `/dokumenty/` linkuje do omówienia;
 *  3. słownika — bez „karencji”, bez „od pierwszego dnia niezdolności”
 *     i bez Leadenhall albo CEU w roli ubezpieczyciela.
 *
 * Test działa także wtedy, gdy część plików (np. CEU) jeszcze nie powstała:
 * sprawdza tyle, ile jest w katalogu.
 */

const DIST = 'dist';
const KATALOG = 'src/dane/omowienia';

const dokumenty = JSON.parse(readFileSync('src/dane/dokumenty.json', 'utf8')).dokumenty;

/** Kopia `slugDokumentu()` z `src/lib/owu.ts` — test nie importuje TypeScriptu. */
const ZNAKI = { ą: 'a', ć: 'c', ę: 'e', ł: 'l', ń: 'n', ó: 'o', ś: 's', ź: 'z', ż: 'z' };
const slugDokumentu = (t) =>
  String(t).toLowerCase().replace(/[ąćęłńóśźż]/g, (z) => ZNAKI[z] ?? z).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
const SLUGI = new Map(dokumenty.map((d) => [slugDokumentu(d.tytul), d]));

const pliki = existsSync(KATALOG) ? readdirSync(KATALOG).filter((p) => p.endsWith('.json')) : [];
const omowienia = pliki.map((p) => ({ plik: p, o: JSON.parse(readFileSync(join(KATALOG, p), 'utf8')) }));

/** Źródło w zapisie polskim: paragraf, punkt, litera albo klauzula. */
const ZRODLO = /(§\s*\d+|klauzula\s+\d+)/i;
const IMPERATYW = /^(Sprawdź|Zobacz|Przeczytaj|Pobierz|Wybierz|Policz|Złóż|Zadzwoń|Pamiętaj|Zapoznaj|Uwaga)\b/u;

const kupOnlineWlaczone = /KUP_ONLINE_NA_STRONIE\s*=\s*true/.test(readFileSync('src/lib/kupOnline.ts', 'utf8'));

const czytaj = (slug) => readFileSync(join(DIST, 'dokumenty', slug, 'index.html'), 'utf8');
const tekstZHtml = (html) =>
  html.replace(/<script[\s\S]*?<\/script>/g, ' ').replace(/<style[\s\S]*?<\/style>/g, ' ')
    .replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ');

test.describe('schemat plików omówień', () => {
  for (const { plik, o } of omowienia) {
    test(`${plik}: pola, źródła i dokument z biblioteki`, () => {
      expect(plik, 'nazwa pliku = slug').toBe(`${o.slug}.json`);
      const d = SLUGI.get(o.slug);
      expect(d, `slug ${o.slug} nie wskazuje dokumentu z dokumenty.json`).toBeTruthy();
      expect(o.dokumentId).toBe(d.id);
      expect(o.symbol).toBe(d.symbol);
      expect(['leadenhall', 'ceu']).toContain(o.coverholder);
      expect(o.coverholder).toBe(d.ubezpieczyciel);

      for (const pole of ['tytul', 'h1', 'opis', 'odpowiedz', 'sprawdzono']) {
        expect(typeof o[pole] === 'string' && o[pole].length > 0, `brak pola ${pole}`).toBe(true);
      }
      expect(o.opis.length, 'opis do 160 znaków').toBeLessThanOrEqual(160);
      expect(o.odpowiedz.length, 'odpowiedź 160–220 znaków').toBeGreaterThanOrEqual(160);
      expect(o.odpowiedz.length, 'odpowiedź 160–220 znaków').toBeLessThanOrEqual(220);
      expect(o.odpowiedz, 'odpowiedź nie zaczyna się od trybu rozkazującego').not.toMatch(IMPERATYW);
      expect(o.sprawdzono).toMatch(/^\d{4}-\d{2}-\d{2}$/);

      expect(Array.isArray(o.sekcje) && o.sekcje.length > 0).toBe(true);
      const klucze = new Set();
      let punktow = 0;
      for (const s of o.sekcje) {
        expect(s.klucz).toMatch(/^[a-z0-9-]+$/);
        expect(klucze.has(s.klucz), `powtórzony klucz sekcji ${s.klucz}`).toBe(false);
        klucze.add(s.klucz);
        expect(s.naglowek.length).toBeGreaterThan(0);
        for (const p of s.punkty) {
          punktow++;
          expect(p.tekst && p.tekst.length > 0, `pusty punkt w ${s.klucz}`).toBe(true);
          expect(p.zrodlo, `punkt bez źródła w ${s.klucz}: ${p.tekst.slice(0, 50)}`).toMatch(ZRODLO);
        }
      }
      expect(punktow, 'omówienie bez żadnego punktu').toBeGreaterThan(0);

      if (o.kartaProduktu) {
        const k = SLUGI.get(o.kartaProduktu);
        expect(k, `karta ${o.kartaProduktu} nie istnieje w dokumenty.json`).toBeTruthy();
        expect(k.rodzaj).toBe('ipid');
      }
      for (const p of o.powiazane ?? []) {
        expect(SLUGI.has(p), `powiązany dokument ${p} nie istnieje`).toBe(true);
      }
    });

    test(`${plik}: słownik — bez karencji, bez „od pierwszego dnia”, bez coverholdera jako ubezpieczyciela`, () => {
      const tekst = JSON.stringify({ ...o, uwagi: undefined });
      expect(tekst).not.toMatch(/karencj/i);
      expect(tekst).not.toMatch(/od pierwszego dnia niezdolno/i);
      expect(tekst).not.toMatch(/minimum przez/i);
      expect(tekst).not.toMatch(/zł\s*\/\s*dzień/i);
      expect(tekst).not.toMatch(/(?:Leadenhall|CEU)[^.]{0,40}(?:jest|to)\s+(?:nasz\s+)?ubezpieczyciel/i);
      expect(tekst).not.toMatch(/ubezpieczyciel(?:em|a)?[^.]{0,20}(?:jest|to)\s+(?:Leadenhall|CEU)/i);
    });
  }
});

test.describe('strony omówień w buildzie', () => {
  test('katalog omówień jest czytelny', () => {
    // Bez plików test nic nie sprawdza — to dopuszczalne, ale ma być widoczne.
    test.info().annotations.push({ type: 'omówień', description: String(omowienia.length) });
    expect(existsSync(DIST), 'brak dist — czy build się wykonał?').toBe(true);
  });

  for (const { o } of omowienia) {
    test(`/dokumenty/${o.slug}/: H1, odpowiedź, odnośniki`, () => {
      const html = czytaj(o.slug);

      expect(html).toContain(`<title>${o.tytul} | UtrataDochodu.pl</title>`);
      const h1 = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/);
      expect(h1, 'brak H1').toBeTruthy();
      expect(tekstZHtml(h1[1]).trim()).toBe(o.h1);

      // Odpowiedź tuż pod H1: pierwsze 200 znaków tekstu po </h1> nie zaczyna się od
      // trybu rozkazującego i zawierają nazwę produktu.
      const poH1 = tekstZHtml(html.slice(html.indexOf('</h1>') + 5)).trim().slice(0, 200);
      expect(poH1).not.toMatch(IMPERATYW);
      const d = SLUGI.get(o.slug);
      const nazwa = d.tytul.replace(/^(Leadenhall|CEU)\s+/i, '').replace(/ — warunki szczególne.*/i, '');
      expect(poH1.toLowerCase(), `brak nazwy produktu („${nazwa}”) w pierwszych 200 znakach`).toContain(nazwa.toLowerCase());
      expect(html).toMatch(/<p[^>]*data-odpowiedz[^>]*>/);
      expect(tekstZHtml(html)).toContain(o.odpowiedz.slice(0, 80));

      // Sekcje i źródła w nawiasach.
      for (const s of o.sekcje.filter((x) => x.punkty.length)) {
        expect(tekstZHtml(html)).toContain(s.naglowek);
        for (const p of s.punkty) expect(tekstZHtml(html)).toContain(`(${p.zrodlo})`);
      }
      for (const s of o.sekcje.filter((x) => !x.punkty.length)) {
        expect(tekstZHtml(html), `pusta sekcja ${s.klucz} nie powinna się renderować`).not.toContain(s.naglowek);
      }

      // Odnośniki.
      expect(html).toContain(`href="/owu/${o.slug}.pdf"`);
      if (o.kartaProduktu) expect(html).toContain(`href="/owu/${o.kartaProduktu}.pdf"`);
      expect(html).toContain('href="/kalkulator/"');
      expect(html).toContain('href="/wniosek/"');
      expect(html).toContain('href="/dokumenty/"');
      if (kupOnlineWlaczone) expect(html).toContain('href="/kup-online?z=omowienie-owu"');
      else expect(html).not.toContain('/kup-online');

      // Zastrzeżenie: omówienie nie zastępuje OWU.
      expect(tekstZHtml(html)).toMatch(/nie zastępuje ogólnych warunków ubezpieczenia/);
      expect(tekstZHtml(html)).toMatch(/Wiążący jest tekst PDF/);

      // Pole `uwagi` nie trafia na stronę.
      if (o.uwagi) expect(tekstZHtml(html)).not.toContain(o.uwagi.slice(0, 60));

      // Canonical na siebie, bez przekierowania na PDF.
      expect(html).toContain(`<link rel="canonical" href="https://utratadochodu.pl/dokumenty/${o.slug}/"`);
    });

    test(`/dokumenty/${o.slug}/: słownik na stronie i w .md`, () => {
      const html = czytaj(o.slug);
      const md = readFileSync(join(DIST, 'dokumenty', o.slug, 'index.md'), 'utf8');
      for (const tekst of [tekstZHtml(html), md]) {
        expect(tekst).not.toMatch(/karencj/i);
        expect(tekst).not.toMatch(/od pierwszego dnia niezdolno/i);
      }
      expect(md).toContain(o.h1);
    });

    test(`/dokumenty/ linkuje do omówienia ${o.slug}`, () => {
      const html = readFileSync(join(DIST, 'dokumenty', 'index.html'), 'utf8');
      expect(html).toContain(`href="/dokumenty/${o.slug}/"`);
      // PDF zostaje pod tym samym adresem, a karta nie jest jednym odnośnikiem w drugim.
      expect(html).toContain(`href="/owu/${o.slug}.pdf"`);
      expect(html, 'zagnieżdżony odnośnik na liście').not.toMatch(/<a [^>]*>(?:(?!<\/a>)[\s\S])*<a /);
    });
  }

  test('/dokumenty/ nie linkuje do omówień, których nie ma', () => {
    const html = readFileSync(join(DIST, 'dokumenty', 'index.html'), 'utf8');
    const linki = [...html.matchAll(/href="\/dokumenty\/([a-z0-9-]+)\/"/g)].map((m) => m[1]);
    const znane = new Set(omowienia.map(({ o }) => o.slug));
    for (const l of linki) expect(znane.has(l), `/dokumenty/${l}/ nie ma pliku omówienia`).toBe(true);
  });
});
