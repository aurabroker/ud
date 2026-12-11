import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { ZAWODY } from '@ud/zawody';

/**
 * Odpowiedź w pierwszym zdaniu: ~200 znaków tekstu po </h1> ma odpowiadać na
 * pytanie z tytułu (kwota albo „prywatne L4"), a nie wydawać polecenie.
 * Czytamy zbudowany HTML — tak widzą stronę roboty i modele.
 */

const STRONY = ['/', '/kalkulator/', '/jak-to-dziala/', '/dokumenty/', '/wylaczenia/', ...ZAWODY.map((z) => `/${z.slug}/`)];
const POLECENIA = /^(Podaj|Wybierz|Sprawdź|Zobacz|Kliknij|Wypełnij|Policz|Zaznacz|Wpisz|Przeczytaj|Pobierz)\b/i;

function poH1(sciezka) {
  const html = readFileSync(`dist${sciezka}index.html`, 'utf8');
  const main = html.slice(html.indexOf('<main'));
  const i = main.indexOf('</h1>');
  expect(i, `${sciezka}: brak </h1>`).toBeGreaterThan(-1);
  const reszta = main.slice(i + 5);
  const tekst = reszta
    .replace(/<(script|style)[\s\S]*?<\/\1>/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/[  ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return { tekst, reszta };
}

for (const sciezka of STRONY) {
  test(`odpowiedź po H1: ${sciezka}`, () => {
    const { tekst, reszta } = poH1(sciezka);
    const poczatek = tekst.slice(0, 200);
    expect(poczatek, 'brak „prywatne L4" ani kwoty').toMatch(/prywatne L4|\d[\d ]*zł/i);
    expect(poczatek, 'zaczyna się od polecenia').not.toMatch(POLECENIA);
    // Pierwszy akapit po nagłówku jest oznaczony jako odpowiedź.
    const pierwszyP = reszta.match(/<p\b[^>]*>/);
    expect(pierwszyP?.[0], 'pierwszy <p> po H1').toContain('data-odpowiedz');
  });
}
