import { test, expect } from '@playwright/test';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { PROFILE } from '../src/lib/firma.ts';

/**
 * Profile w mediach społecznościowych — stopka i `sameAs` (od 17.12.2026).
 *
 * Adresy pochodzą z kanałów podpiętych w Buffer (Facebook, TikTok, YouTube) i ze strony
 * LinkedIn, na którą przekierowuje linkedin.com/company/utratadochodu. Stary
 * serwis podawał w `sameAs` facebook.com/utratadochodu — to inna strona
 * („Kalety”, 2 obserwujących), nie ta, na której serwis publikuje.
 */

const DIST = 'dist';
const SERWIS = 'https://utratadochodu.pl';

function plikiHtml(katalog = DIST) {
  const wynik = [];
  for (const wpis of readdirSync(katalog, { withFileTypes: true })) {
    const sciezka = join(katalog, wpis.name);
    if (wpis.isDirectory()) wynik.push(...plikiHtml(sciezka));
    else if (wpis.name.endsWith('.html')) wynik.push(sciezka);
  }
  return wynik;
}

/**
 * Skróty ścieżek SVG z paczek Simple Icons (facebook, tiktok i youtube z 15.22.0,
 * linkedin z 10.4.0) — przypinają ikonę do sieci. Bez nich logo LinkedIna
 * przy odnośniku Facebooka przechodziło na zielono (przegląd z 17.12.2026).
 */
const SKROT_IKONY = {
  Facebook: '910dcaa575f731d3e2f1cadeb5a4fcbdcfa6d71ba3bd04c6d2734c4104bba816',
  TikTok: '4ad895b5783ca940f270665bef1210fb79a34e39c15a61b3aece0eac436c36d1',
  LinkedIn: '1b39e69f7e22d622f9cbd03aa94d6ec7006e4012069fa33001c5da71f2a224b4',
  YouTube: '8142fbc0e697bc1b23da1342009a4d68d4f9cdc3bfa55c292e0f4f00f5e1c9bf',
};

/** Odnośniki z listy profili w stopce: [adres, nazwa sieci, ścieżka ikony]. */
function profileWStopce(html) {
  const stopka = html.match(/<footer[\s\S]*?<\/footer>/)?.[0] ?? '';
  const lista = stopka.match(/<ul aria-label="[^"]*(?:mediach społecznościowych|соцмережах)"[\s\S]*?<\/ul>/)?.[0];
  if (!lista) return null;
  return [...lista.matchAll(/<a href="([^"]+)"[^>]*>[\s\S]*?<path d="([^"]+)"[\s\S]*?<span class="sr-only">([^<]+)<\/span>\s*<\/a>/g)]
    .map((m) => [m[1], m[3], m[2]]);
}

const OCZEKIWANE = PROFILE.map((p) => [p.url, p.siec, p.ikona]);

test('cztery profile: Facebook, TikTok, LinkedIn, YouTube — adresy https z własnych domen sieci', () => {
  expect(PROFILE.map((p) => p.siec)).toEqual(['Facebook', 'TikTok', 'LinkedIn', 'YouTube']);
  const host = { Facebook: 'www.facebook.com', TikTok: 'www.tiktok.com', LinkedIn: 'www.linkedin.com', YouTube: 'www.youtube.com' };
  for (const p of PROFILE) {
    const u = new URL(p.url);
    expect(u.protocol, p.siec).toBe('https:');
    expect(u.host, p.siec).toBe(host[p.siec]);
    expect(u.search + u.hash, `${p.siec}: bez parametrów śledzących`).toBe('');
    expect(createHash('sha256').update(p.ikona).digest('hex'), `${p.siec}: ikona z Simple Icons`)
      .toBe(SKROT_IKONY[p.siec]);
  }
});

test('nie wskazujemy cudzej strony facebook.com/utratadochodu', () => {
  // Strona pod tym adresem to „Ubezpieczenie utraty dochodu | Kalety” —
  // nie ta, którą serwis prowadzi (Buffer: 108001474896149).
  for (const p of PROFILE) expect(p.url.toLowerCase()).not.toMatch(/facebook\.com\/utratadochodu/);
  for (const plik of plikiHtml()) {
    expect(readFileSync(plik, 'utf8'), plik).not.toMatch(/facebook\.com\/utratadochodu/i);
  }
});

test('każda strona ma w stopce wszystkie profile, z nazwą sieci dla czytnika ekranu i ikoną tej sieci', () => {
  // Strona bez stopki to też błąd — wcześniej była pomijana po cichu
  // i usunięcie całej stopki przechodziło na zielono (przegląd z 17.12.2026).
  const pliki = plikiHtml();
  expect(pliki.length).toBeGreaterThan(200);
  const zle = [];
  for (const plik of pliki) {
    const znalezione = profileWStopce(readFileSync(plik, 'utf8'));
    if (JSON.stringify(znalezione) !== JSON.stringify(OCZEKIWANE)) {
      zle.push(`${plik}: ${znalezione ? JSON.stringify(znalezione.map(([u, s]) => [u, s])) : 'brak stopki albo listy profili'}`);
    }
  }
  expect(zle.slice(0, 5), `strony bez poprawnych profili w stopce: ${zle.length}`).toEqual([]);
});

test('stopka ukraińska ma te same profile, z opisem listy po ukraińsku', () => {
  const html = readFileSync(join(DIST, 'uk', 'index.html'), 'utf8');
  expect(html).toMatch(/<ul aria-label="UtrataDochodu\.pl у соцмережах"/);
  expect(profileWStopce(html)).toEqual(OCZEKIWANE);
});

test('ikona jest ozdobą: SVG ukryty przed czytnikiem, odnośnik bez nowej karty i bez nofollow', () => {
  const html = readFileSync(join(DIST, 'index.html'), 'utf8');
  const lista = html.match(/<ul aria-label="[^"]*mediach społecznościowych"[\s\S]*?<\/ul>/)[0];
  const odnosniki = [...lista.matchAll(/<a [^>]*>/g)].map((m) => m[0]);
  expect(odnosniki).toHaveLength(PROFILE.length);
  for (const a of odnosniki) {
    expect(a).not.toMatch(/target=|nofollow/);
  }
  const svgi = [...lista.matchAll(/<svg [^>]*>/g)].map((m) => m[0]);
  expect(svgi).toHaveLength(PROFILE.length);
  for (const s of svgi) expect(s).toMatch(/aria-hidden="true"/);
});

test('węzeł firmy w JSON-LD ma sameAs — te same adresy co stopka', () => {
  // Każda strona z danymi strukturalnymi ma mieć węzeł firmy; bez danych
  // strukturalnych są tylko te trzy (stan z 17.12.2026). Strona, która zgubi
  // węzeł firmy, wcześniej przechodziła na zielono (przegląd z 17.12.2026).
  const BEZ_DANYCH = ['404.html', join('podziekowanie', 'index.html'), join('wycofaj-zgode', 'index.html')];
  const graf = (html) => JSON.parse(html.match(/<script type="application\/ld\+json">(.*?)<\/script>/s)[1])['@graph'];
  const zle = [];
  const bez = [];
  for (const plik of plikiHtml()) {
    const html = readFileSync(plik, 'utf8');
    if (!html.includes('application/ld+json')) { bez.push(plik.slice(DIST.length + 1)); continue; }
    const firma = graf(html).find((w) => w['@id'] === `${SERWIS}/#organizacja`);
    if (JSON.stringify(firma?.sameAs) !== JSON.stringify(PROFILE.map((p) => p.url))) {
      zle.push(`${plik}: ${firma ? JSON.stringify(firma.sameAs) : 'brak węzła firmy'}`);
    }
  }
  expect(zle.slice(0, 5), `strony bez sameAs w węźle firmy: ${zle.length}`).toEqual([]);
  expect(bez.sort(), 'strony bez danych strukturalnych').toEqual([...BEZ_DANYCH].sort());
});

test.describe('w przeglądarce', () => {
  for (const szerokosc of [360, 390, 1024, 1440]) {
    test(`ikony mieszczą się w ekranie i mają cel dotykowy 40 px — ${szerokosc} px`, async ({ page }) => {
      await page.setViewportSize({ width: szerokosc, height: 900 });
      for (const adres of ['/', '/uk/']) {
        await page.goto(adres);
        const lista = page.locator('footer ul[aria-label]').first();
        await lista.scrollIntoViewIfNeeded();
        const odnosniki = lista.locator('a');
        await expect(odnosniki).toHaveCount(PROFILE.length);
        for (let i = 0; i < PROFILE.length; i++) {
          const a = odnosniki.nth(i);
          await expect(a).toHaveAccessibleName(PROFILE[i].siec);
          const pole = await a.boundingBox();
          expect(pole.width, `${adres} ${PROFILE[i].siec}`).toBeGreaterThanOrEqual(40);
          expect(pole.height, `${adres} ${PROFILE[i].siec}`).toBeGreaterThanOrEqual(40);
          expect(pole.x + pole.width, `${adres} ${PROFILE[i].siec}`).toBeLessThanOrEqual(szerokosc);
        }
        const przewijanie = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        expect(przewijanie, `${adres}: poziome przewijanie`).toBeLessThanOrEqual(0);
      }
    });
  }
});
