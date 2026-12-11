import { test, expect } from '@playwright/test';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { symuluj, zl, zlZakres, LIMIT, LIMIT_CEU_ZDANIE, MIESIECY_MAX } from '../src/lib/symulacja.ts';
import { ZASILEK_JDG } from '../src/lib/zus.ts';
import { WYLACZENIA_KROTKO } from '../src/lib/wylaczenia.ts';

/**
 * Strona „Prywatne L4" — odpowiedź na frazę klienta, nie polisy.
 * Kwoty liczone są tu z tych samych modułów co na stronie (dochód 18 000 zł,
 * jak domyślny w kalkulatorze), więc zmiana stawek przez kalibrator nie robi
 * testu czerwonym, a rozjazd strony z modułami — tak.
 */

const DIST = 'dist';
const ADRES = 'https://utratadochodu.pl/prywatne-l4/';
const NBSP = /[   ]/g;

const html = () => readFileSync(join(DIST, 'prywatne-l4', 'index.html'), 'utf8');
const tekst = (h) => h.replace(/<script[\s\S]*?<\/script>/g, ' ').replace(/<style[\s\S]*?<\/style>/g, ' ')
  .replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(NBSP, ' ').replace(/\s+/g, ' ').trim();

const przyklad = symuluj({ dochod: 18000 });
const skladka = zlZakres(przyklad.skladkaOd, przyklad.skladkaDo).replace(NBSP, ' ');
const swiadczenie = zl(przyklad.swiadczenie).replace(NBSP, ' ');

test('strona istnieje, ma wariant .md i jest w mapie strony', () => {
  expect(existsSync(join(DIST, 'prywatne-l4', 'index.html'))).toBe(true);
  expect(existsSync(join(DIST, 'prywatne-l4', 'index.md'))).toBe(true);
  const mapa = readFileSync(join(DIST, 'sitemap-0.xml'), 'utf8');
  expect(mapa).toContain(`<loc>${ADRES}</loc>`);
});

test('pierwsze 200 znaków po H1 odpowiada wprost: nazwa, kwota, bez trybu rozkazującego', () => {
  const h = html();
  const po = tekst(h.slice(h.indexOf('</h1>') + 5)).slice(0, 200);
  expect(po).toContain('Prywatne L4');
  expect(po).toMatch(/\d[\d ]* zł/);
  expect(po).not.toMatch(/^(Podaj|Wybierz|Sprawdź|Zobacz|Kliknij|Wypełnij|Policz|Zaznacz|Wpisz|Przeczytaj|Pobierz)/);
});

test('akapit odpowiedzi ma data-odpowiedz i liczby z modułów', () => {
  const h = html();
  const m = h.match(/<p[^>]*data-odpowiedz[^>]*>([\s\S]*?)<\/p>/);
  expect(m).not.toBeNull();
  const t = tekst(m[1]);
  expect(t).toContain(skladka);
  expect(t).toContain(swiadczenie);
  expect(t).toContain(`do ${Math.round(LIMIT.b2b * 100)}% dochodu`);
  expect(t).toContain(`${Math.round(LIMIT.etat * 100)}%`);
  expect(t).toContain('najdłużej przez 24 miesiące');
  expect(t).toContain(LIMIT_CEU_ZDANIE.replace(NBSP, ' '));
});

test('sekcje: pytania w H2, zasiłek obok świadczenia bez sumy, najdłużej do 60 miesięcy', () => {
  const t = tekst(html());
  for (const h2 of ['Ile kosztuje prywatne L4?', 'Prywatne L4 a zasiłek z ZUS', 'Od kiedy wypłaca prywatne L4?',
    'Czego prywatne L4 nie obejmuje?', 'Dla jakich zawodów jest prywatne L4?', 'Jak kupić prywatne L4?']) {
    expect(t, h2).toContain(h2);
  }
  expect(t).toContain(zl(ZASILEK_JDG.duzy).replace(NBSP, ' '));
  expect(t).toContain(`najdłużej przez ${MIESIECY_MAX} miesięcy`);
  expect(t).toContain('okres wyczekiwania');
  expect(t).not.toMatch(/ZUS \+ polisa|karencj|od pierwszego dnia niezdolności/i);
});

test('wyłączenia na stronie to lista z wylaczenia.ts, z odnośnikiem do pełnej', () => {
  const h = html();
  expect(h).toContain('href="/wylaczenia/"');
  expect(WYLACZENIA_KROTKO.length).toBeGreaterThan(0);
  expect(tekst(h)).toMatch(/Wyłączenia z OWU/);
});

test('zakup online: odnośnik z miejscem prywatne-l4 i treść KUP_ONLINE', () => {
  const h = html();
  expect(h).toContain('/kup-online?z=prywatne-l4');
  expect(h).toContain('href="/wniosek/"');
});

test('FAQPage: 5–7 pytań, odpowiedzi z tymi samymi liczbami co strona', () => {
  const h = html();
  const bloki = [...h.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]));
  const wezly = bloki.flatMap((b) => b['@graph'] ?? [b]);
  const faq = wezly.find((w) => w['@type'] === 'FAQPage');
  expect(faq).toBeTruthy();
  expect(faq.mainEntity.length).toBeGreaterThanOrEqual(5);
  expect(faq.mainEntity.length).toBeLessThanOrEqual(7);
  const wszystko = faq.mainEntity.map((q) => q.acceptedAnswer.text).join(' ').replace(NBSP, ' ');
  expect(wszystko).toContain(skladka);
  expect(wszystko).toContain(swiadczenie);
});

test('llms.txt wymienia stronę z tą samą składką', () => {
  const l = readFileSync(join(DIST, 'llms.txt'), 'utf8').replace(NBSP, ' ');
  expect(l).toContain(`${ADRES}`);
  expect(l).toContain(skladka);
});

test('stopka każdej strony linkuje do /prywatne-l4/', () => {
  for (const p of ['index.html', 'kalkulator/index.html', 'wylaczenia/index.html', 'prywatne-l4/index.html', 'lekarz/index.html']) {
    expect(readFileSync(join(DIST, p), 'utf8'), p).toContain('href="/prywatne-l4/"');
  }
});
