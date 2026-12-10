/**
 * Strona /panel/niedokonczone — karta „Kup online u Leadenhall — kliknięcia"
 * z drugą tabelą „Skąd przyszli klikający" (panel v.0.81, etap 1b), obok lejka
 * i listy osób do kontaktu.
 *
 * Renderowana po stronie serwera z prawdziwego komponentu, z danymi z tych
 * samych zapytań i funkcji co jej load (+page.server.js) na bazie testowej
 * z prawdziwymi migracjami kliknięć. Najważniejsze: awaria albo brak nowej
 * funkcji w bazie (panel wdrożony przed migracją) daje JEDNO zdanie w nowej
 * sekcji — pierwsza tabela i lista osób do kontaktu zostają bez zmian.
 */
import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { adres, reset, sql } from './pomocnicy.js';

test.beforeEach(async ({ request }) => { await reset(request); });

async function wczytaj(page, request, zapytanie = '') {
  const r = await request.get(`${adres()}/__test/ssr-niedokonczone${zapytanie}`, { headers: { 'x-test-user': 'ula' } });
  expect(r.status(), await r.text()).toBe(200);
  await page.setContent(await r.text());
}

/**
 * Bieżący tydzień: 3 × ChatGPT na wpis A, 2 × Perplexity na wpis B, 1 × reklama (Google) na stronę główną,
 * 1 × Bing bez strony wejścia (wejście prosto na wniosek), 4 × bez żadnych danych (w tym 1 sprzed pomiaru reklamy).
 */
async function klikniecia(request) {
  await sql(request, `insert into public.ud_klikniecia (czas, cel, zrodlo, platne, wejscie, odsylacz, utm_source) values
      (now(), 'leadenhall', 'wniosek', false, '/blog/a/', null, 'chatgpt.com'),
      (now(), 'leadenhall', 'wniosek', false, '/blog/a/', null, 'ChatGPT.com'),
      (now(), 'leadenhall', 'wniosek', false, '/blog/a/', null, 'openai'),
      (now(), 'leadenhall', 'wniosek', false, '/blog/b/', 'www.perplexity.ai', null),
      (now(), 'leadenhall', 'wniosek', false, '/blog/b/', 'perplexity.ai', null),
      (now(), 'leadenhall', 'wniosek', true,  '/',        'www.google.com', 'ads'),
      (now(), 'leadenhall', 'wniosek', false, null,       'www.bing.com', null),
      (now(), 'leadenhall', 'facebook', false, null, null, null),
      (now(), 'leadenhall', 'facebook', false, null, null, null),
      (now(), 'leadenhall', 'mail', false, null, null, null),
      (now(), 'leadenhall', 'mail', null, null, null, null);`);
}
const karta = (page) => page.locator('[data-klik-karta]');
const pierwsza = (page) => karta(page).locator('table[data-klik-tabela]');
const wejscia = (page) => karta(page).locator('[data-klik-wejscia]');
const komorki = (wiersz) => wiersz.locator('> *');

test('skąd przyszli klikający: strona wejścia jako odnośnik do portalu, rodzaj z reguły panelu, odsyłacz tekstem; suma = pierwsza tabela', async ({ page, request }) => {
  await klikniecia(request);
  await wczytaj(page, request);

  // Pierwsza tabela (tydzień × miejsce) — jak dotąd.
  await expect(pierwsza(page).locator('thead th')).toHaveText(['Tydzień', 'wniosek', 'facebook', 'mail', 'Razem', 'w tym z reklamy']);
  await expect(komorki(pierwsza(page).locator('tbody tr').last())).toHaveText(['Razem', '7', '2', '2', '11', '≥ 1']);

  const t = wejscia(page);
  await expect(t.getByRole('heading', { name: 'Skąd przyszli klikający' })).toBeVisible();
  await expect(t.locator('thead th')).toHaveText(['Strona wejścia', 'Źródło', 'Odsyłacz', 'Kliknięć']);
  const wiersze = t.locator('tbody tr[data-klik-wejscie]');
  await expect(wiersze).toHaveCount(4);
  // utm_source „chatgpt.com", „ChatGPT.com" i „openai" to jeden asystent → jeden wiersz.
  await expect(komorki(wiersze.nth(0))).toHaveText(['/blog/a/', 'Asystent AI: chatgpt.com', '—', '3']);
  // „www.perplexity.ai" i „perplexity.ai" to ten sam rodzaj, ale dwa różne odsyłacze — osobne wiersze (po 1).
  await expect(komorki(wiersze.nth(1))).toHaveText(['/', 'Google Ads', 'www.google.com', '1']);
  await expect(komorki(wiersze.nth(2))).toHaveText(['/blog/b/', 'Asystent AI: perplexity.ai', 'perplexity.ai', '1']);
  await expect(komorki(wiersze.nth(3))).toHaveText(['/blog/b/', 'Asystent AI: perplexity.ai', 'www.perplexity.ai', '1']);
  // Źródło bez strony wejścia: opisane słowami, nie pustą komórką i nie w „bez danych".
  await expect(komorki(t.locator('tbody tr[data-klik-wejscie-nieznane]'))).toHaveText(['nieznana — np. wejście prosto na wniosek', 'Wyszukiwarka: Bing', 'www.bing.com', '1']);
  await expect(komorki(t.locator('tr[data-klik-wejscia-brak]'))).toHaveText(['bez danych', '4']);
  await expect(t.locator('tr[data-klik-wejscia-pozostale]')).toHaveCount(0);
  await expect(komorki(t.locator('tr[data-klik-wejscia-razem]'))).toHaveText(['Razem', '11']);

  // Odnośnik: stały początek portalu + ścieżka; nowa karta bez odsyłacza. Odsyłacz nigdy nie jest odnośnikiem.
  const a = wiersze.nth(0).locator('a');
  await expect(a).toHaveAttribute('href', 'https://utratadochodu.pl/blog/a/');
  await expect(a).toHaveAttribute('target', '_blank');
  await expect(a).toHaveAttribute('rel', 'noopener noreferrer');
  await expect(t.locator('a')).toHaveCount(4);
  for (const href of await t.locator('a').evaluateAll((el) => el.map((x) => x.getAttribute('href')))) {
    expect(href).toMatch(/^https:\/\/utratadochodu\.pl\/[a-z0-9/_-]*$/);
  }
  // Plakietka rodzaju ma tę samą klasę co na liście klientów (KLASY_ZRODLA).
  await expect(wiersze.nth(0).locator('.badge')).toHaveClass(/\bbadge-ai\b/);
  await expect(t.locator('[data-klik-wejscia-opis]')).toContainText('zapisujemy samą domenę');
  await expect(t.locator('[data-klik-wejscia-komunikat]')).toHaveCount(0);

  // Lista osób do kontaktu i lejek stoją jak dotąd.
  await expect(page.locator('[data-szkice] tbody tr')).toHaveCount(1);
  await expect(page.locator('[data-szkice]')).toContainText('Szymon Szkic');
  await expect(page.getByRole('heading', { name: 'Lejek — gdzie odpadają' })).toBeVisible();
});

test('skąd przyszli klikający: więcej grup niż limit → „pozostałe" z liczbą różnych wejść; suma dalej = pierwsza tabela', async ({ page, request }) => {
  await klikniecia(request);
  await sql(request, `insert into public.ud_klikniecia (czas, cel, zrodlo, platne, wejscie, odsylacz)
      select now(), 'leadenhall', 'wniosek', false, '/zalew/' || n || '/', 'h' || n || '.example' from generate_series(1, 30) n`);
  await wczytaj(page, request);
  const t = wejscia(page);
  // Baza oddaje 20 z 36 grup (strona × odsyłacz × utm_source × reklama). Dwie z nich — „chatgpt.com" i „openai"
  // na tej samej stronie — to po zastosowaniu reguły jeden wiersz, więc wierszy jest 19; pozostałych grup 16 (po 1 kliknięciu).
  await expect(t.locator('tbody tr[data-klik-wejscie], tbody tr[data-klik-wejscie-nieznane]')).toHaveCount(19);
  await expect(komorki(t.locator('tr[data-klik-wejscia-pozostale]'))).toHaveText(['pozostałe', '16']);
  await expect(komorki(t.locator('tr[data-klik-wejscia-brak]'))).toHaveText(['bez danych', '4']);
  await expect(komorki(t.locator('tr[data-klik-wejscia-razem]'))).toHaveText(['Razem', '41']);
  await expect(komorki(pierwsza(page).locator('tbody tr').last())).toHaveText(['Razem', '37', '2', '2', '41', '≥ 1']);
  await expect(t.locator('[data-klik-wejscia-ile]')).toHaveText('Różnych wejść (strona × źródło): 36; poza 20 najczęstszymi są zebrane w „pozostałe".');
});

test('baza bez funkcji ud_klikniecia_wejscia (panel przed migracją 1b): zdanie w sekcji, pierwsza tabela i lista osób do kontaktu bez zmian', async ({ page, request }) => {
  await klikniecia(request);
  await wczytaj(page, request);
  const pierwszaTabela = await pierwsza(page).innerHTML();
  const lista = await page.locator('[data-szkice]').innerHTML();
  const lejek = await page.locator('[data-lejek]').innerHTML();

  await wczytaj(page, request, '?brakWejsc=1');
  await expect(wejscia(page).locator('[data-klik-wejscia-komunikat]')).toHaveText('Tabela „Skąd przyszli klikający” pojawi się po aktualizacji bazy — kliknięcia liczą się bez zmian.');
  await expect(wejscia(page).locator('[data-klik-wejscia-komunikat]')).not.toHaveClass(/error-box/);      // to nie awaria
  await expect(wejscia(page).locator('table')).toHaveCount(0);
  expect(await pierwsza(page).innerHTML()).toBe(pierwszaTabela);
  expect(await page.locator('[data-szkice]').innerHTML()).toBe(lista);
  expect(await page.locator('[data-lejek]').innerHTML()).toBe(lejek);
  await expect(page.locator('.error-box')).toHaveCount(0);

  // Inny błąd tej jednej funkcji: komunikat o błędzie w sekcji, reszta strony jak wyżej.
  await wczytaj(page, request, '?bladWejsc=1');
  await expect(wejscia(page).locator('[data-klik-wejscia-komunikat]')).toHaveText('Nie udało się wczytać tabeli „Skąd przyszli klikający”. Odśwież stronę za chwilę.');
  await expect(wejscia(page).locator('[data-klik-wejscia-komunikat]')).toHaveClass(/error-box/);
  await expect(wejscia(page).locator('table')).toHaveCount(0);
  expect(await pierwsza(page).innerHTML()).toBe(pierwszaTabela);
  expect(await page.locator('[data-szkice]').innerHTML()).toBe(lista);
  expect(await page.content()).not.toContain('statement timeout');
});

test('bez kliknięć: pierwsza tabela mówi „nikt nie kliknął", drugiej sekcji nie ma czym wypełnić', async ({ page, request }) => {
  await wczytaj(page, request);
  await expect(karta(page)).toContainText('W ostatnich 12 tygodniach nikt nie kliknął.');
  await expect(wejscia(page)).toHaveCount(0);
  await expect(page.locator('[data-szkice] tbody tr')).toHaveCount(1);
});

test('same kliknięcia bez danych (sprzed etapu 1b): druga tabela mówi to jednym wierszem „bez danych"', async ({ page, request }) => {
  await sql(request, `insert into public.ud_klikniecia (czas, cel, zrodlo, platne) values
      (now(), 'leadenhall', 'facebook', false), (now(), 'leadenhall', 'mail', null), (now() - interval '8 days', 'leadenhall', 'mail', false)`);
  await wczytaj(page, request);
  const t = wejscia(page);
  await expect(t.locator('tbody tr[data-klik-wejscie], tbody tr[data-klik-wejscie-nieznane]')).toHaveCount(0);
  await expect(komorki(t.locator('tr[data-klik-wejscia-brak]'))).toHaveText(['bez danych', '3']);
  await expect(komorki(t.locator('tr[data-klik-wejscia-razem]'))).toHaveText(['Razem', '3']);
});

test('load strony woła tę samą funkcję co ten test, obok trzech dotychczasowych zapytań (harness odtwarza load, więc to sprawdza źródło)', () => {
  const kod = readFileSync(new URL('../../src/routes/panel/niedokonczone/+page.server.js', import.meta.url), 'utf8');
  const all = kod.indexOf('Promise.all([');
  expect(all).toBeGreaterThan(0);
  const blok = kod.slice(all, kod.indexOf(']);', all));
  // Trzy dotychczasowe zapytania zostały, nowe stoi jako czwarte — i nie w +page.server.js, tylko w src/lib/server.
  expect(blok).toContain(`sb.from('ud_wnioski_szkice')`);
  expect(blok).toContain(`sb.from('ud_lejek_wniosku')`);
  expect(blok).toContain(`sb.rpc('ud_klikniecia_tabela', { p_od: odTygodnia(dzis), p_miejsc: MIEJSC })`);
  expect(blok).toContain('kliknieciaWejscia(sb, dzis)');
  expect(kod).toContain(`import { kliknieciaWejscia } from '$lib/server/klikniecia.js';`);
  expect(kod).not.toContain('ud_klikniecia_wejscia\'');
});
