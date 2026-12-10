/**
 * Karta klienta w przeglądarce: strzałka „Następny klient" zmienia w SvelteKicie
 * tylko parametr trasy — strona zostaje, przychodzi nowe `data`. Karta musi
 * wtedy pokazać nowego klienta, a nie zostać przy poprzednim pod nowym adresem
 * (do 20.11.2026 `const c = data.client` czytało dane raz, przy tworzeniu strony).
 * Harness: test/leady/karta.html.
 */
import { test, expect } from '@playwright/test';
import { adres, reset, sql } from './pomocnicy.js';

test.beforeEach(async ({ request }) => { await reset(request); });

test('przejście na sąsiada podmienia całą kartę: nagłówek, dane, oferty i strzałki', async ({ page, request }) => {
  await page.goto(`${adres()}/test/leady/karta.html?u=adm&nazwa=${encodeURIComponent('Jerzy Duda')}&zrodlo=brak`);
  await page.waitForSelector('html[data-gotowe]');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Jerzy Duda');
  await expect(page.locator('body')).toContainText('jerzy@x.pl');
  await expect(page.locator('body')).toContainText('Oferty klienta (1)');
  const irena = await sql(request, `select id from public.ud_clients where full_name = 'Irena Kubiak'`);
  await expect(page.locator('[data-nastepny]')).toHaveAttribute('href', `/panel/klienci/${irena}?zrodlo=brak`);

  await page.evaluate(() => window.__pokazKlienta('Irena Kubiak'));
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Irena Kubiak');
  await expect(page.locator('body')).toContainText('irena@x.pl');
  await expect(page.locator('body')).not.toContainText('jerzy@x.pl');
  await expect(page.locator('body')).toContainText('Oferty klienta (0)');
  await expect(page).toHaveTitle('Irena Kubiak — Karta klienta');
  const jerzy = await sql(request, `select id from public.ud_clients where full_name = 'Jerzy Duda'`);
  await expect(page.locator('[data-poprzedni]')).toHaveAttribute('href', `/panel/klienci/${jerzy}?zrodlo=brak`);
  await expect(page.locator('[data-powrot]')).toHaveAttribute('href', '/panel/klienci?zrodlo=brak');
});

// ─── Etap 1b (panel v.0.81): strona wejścia i odsyłacz na karcie ─────────────
const zrodlo = (request, nazwa, z) => sql(request, `update public.ud_clients set form_data = '${
  JSON.stringify({ zrodlo: { platne: false, zgoda_marketing: false, ...z } })}' where full_name = '${nazwa}'`);

test('przejście na sąsiada podmienia też „Stronę wejścia" i „Odsyłacz" — wiersze poprzedniego klienta znikają', async ({ page, request }) => {
  await zrodlo(request, 'Jerzy Duda', { odsylacz: 'www.perplexity.ai', strona_wejscia: '/blog/nowotwory-utrata-dochodu-b2b/' });
  await zrodlo(request, 'Karolina Mróz', { odsylacz: 'www.google.pl', strona_wejscia: '/kalkulator/' });
  await page.goto(`${adres()}/test/leady/karta.html?u=adm&nazwa=${encodeURIComponent('Jerzy Duda')}`);
  await page.waitForSelector('html[data-gotowe]');
  const sekcja = page.locator('[data-zrodlo-karta]');
  await expect(sekcja.locator('[data-zrodlo-rodzaj]')).toHaveText('Asystent AI: perplexity.ai');
  await expect(sekcja.locator('[data-zrodlo-wejscie] a')).toHaveAttribute('href', 'https://utratadochodu.pl/blog/nowotwory-utrata-dochodu-b2b/');
  await expect(sekcja.locator('[data-zrodlo-odsylacz]')).toHaveText('www.perplexity.ai');

  await page.evaluate(() => window.__pokazKlienta('Karolina Mróz'));
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Karolina Mróz');
  await expect(sekcja).toHaveAttribute('data-zrodlo-karta', 'wyszukiwarka');
  await expect(sekcja.locator('[data-zrodlo-wejscie] a')).toHaveAttribute('href', 'https://utratadochodu.pl/kalkulator/');
  await expect(sekcja.locator('[data-zrodlo-odsylacz]')).toHaveText('www.google.pl');
  await expect(sekcja).not.toContainText('perplexity');

  // Klient bez źródła: oba wiersze znikają, wraca zdanie o „Brak danych".
  await page.evaluate(() => window.__pokazKlienta('Irena Kubiak'));
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Irena Kubiak');
  await expect(sekcja.locator('[data-zrodlo-wejscie], [data-zrodlo-odsylacz]')).toHaveCount(0);
  await expect(sekcja.locator('[data-zrodlo-brak]')).toBeVisible();
  await expect(sekcja).not.toContainText('kalkulator');
});

test('390 px: karta z najdłuższą etykietą asystenta, stroną wejścia 151 znaków i odsyłaczem 100 znaków nie przewija strony w poziomie', async ({ page, request }) => {
  const sciezka = `/blog/${'a'.repeat(144)}/`;
  expect(sciezka.length).toBe(151);
  await zrodlo(request, 'Jerzy Duda', { odsylacz: 'copilot.microsoft.com', strona_wejscia: sciezka });
  await zrodlo(request, 'Karolina Mróz', { odsylacz: `${'b'.repeat(96)}.com`, strona_wejscia: '/' });
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto(`${adres()}/test/leady/karta.html?u=adm&nazwa=${encodeURIComponent('Jerzy Duda')}`);
  await page.waitForSelector('html[data-gotowe]');
  const szer = await page.evaluate(() => window.innerWidth);
  const sekcja = page.locator('[data-zrodlo-karta]');
  await expect(sekcja.locator('[data-zrodlo-rodzaj]')).toHaveText('Asystent AI: copilot.microsoft.com');
  await expect(sekcja.locator('[data-zrodlo-wejscie] a')).toHaveAttribute('href', `https://utratadochodu.pl${sciezka}`);
  const wOknie = async () => {
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(szer);
    const b = await sekcja.boundingBox();
    expect(b.x).toBeGreaterThanOrEqual(0);
    expect(b.x + b.width).toBeLessThanOrEqual(szer);
    // Sama sekcja też nie wystaje treścią poza swoją ramkę (długa ścieżka łamie się w komórce).
    expect(await sekcja.evaluate((e) => e.scrollWidth <= e.clientWidth + 1)).toBe(true);
  };
  await wOknie();
  // Odnośnik otwiera nową kartę bez odsyłacza: portal nie policzy wejścia agenta z panelu jako źródła.
  const a = sekcja.locator('[data-zrodlo-wejscie] a');
  expect(await a.evaluate((e) => [e.target, e.relList.contains('noopener'), e.relList.contains('noreferrer'), e.origin]))
    .toEqual(['_blank', true, true, 'https://utratadochodu.pl']);

  await page.evaluate(() => window.__pokazKlienta('Karolina Mróz'));
  await expect(sekcja.locator('[data-zrodlo-odsylacz]')).toHaveText(`${'b'.repeat(96)}.com`);
  await wOknie();
});

