import { test, expect } from '@playwright/test';
import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';

/**
 * Źródło wizyty w polityce prywatności i klauzuli informacyjnej — brzmienie
 * zaakceptowane przez prawnika 14.12.2026 (potwierdzenie właściciela).
 *
 * Zdania stoją tu dosłownie, bo każda ich zmiana wymaga ponownej akceptacji
 * (CLAUDE.md, „Prawnik — odpowiedzi z 11.12.2026"). Czerwony test po zmianie
 * tekstu znaczy: najpierw prawnik, potem ten plik — nie odwrotnie.
 *
 * Test czyta pliki .md z builda (`pnpm build`), czyli to, co naprawdę
 * wychodzi na stronę, a nie źródło szablonu: Astro potrafi zgubić spację przy
 * łamaniu linii obok znacznika i sklejone słowa też muszą wyjść na czerwono.
 *
 * Do tego obietnica „3 lata" musi mieć pokrycie w bazie: migracja
 * …_zrodlo_retencja.sql usuwa źródło po 3 latach. Gdyby ktoś zmienił okres
 * w migracji, zdanie w polityce stałoby się nieprawdą.
 */

const dist = resolve(import.meta.dirname, '../dist');
const md = (sciezka) => readFileSync(join(dist, sciezka, 'index.md'), 'utf8');

const POLITYKA_DANE = '**Źródło wizyty:** jeśli wizyta zaczyna się na innej stronie, w aplikacji albo od oznaczonego linku (np. z reklamy, newslettera albo odpowiedzi asystenta AI), przy złożonym wniosku i przy kliknięciu w odnośnik „Kup online u Leadenhall” zapisujemy, skąd przyszła: oznaczenia kampanii z adresu strony, samą nazwę domeny strony albo aplikacji, z której przyszła (np. „perplexity.ai” — nigdy pełny adres ani treść zapytania), oraz adres pierwszej otwartej podstrony naszego serwisu. Te informacje przenosimy między podstronami w adresie strony; niczego w tym celu nie zapisujemy na Twoim urządzeniu. Identyfikator kliknięcia w reklamę Google zapisujemy przy wniosku tylko przy Twojej zgodzie na cookies marketingowe. Zapis kliknięcia w „Kup online u Leadenhall” nie zawiera imienia, adresu IP ani danych przeglądarki.';

const POLITYKA_CEL = 'Ocena skuteczności reklam i treści — z jakich źródeł i przez które podstrony serwisu trafiają do nas wnioski i kliknięcia w zakup online — art. 6 ust. 1 lit. f RODO (prawnie uzasadniony interes). Możesz wnieść sprzeciw wobec takiego przetwarzania.';

const POLITYKA_OKRES = 'Źródło wizyty zapisane przy wniosku przechowujemy najdłużej 3 lata od złożenia wniosku, a zapis kliknięcia w „Kup online u Leadenhall” — 3 lata od kliknięcia; potem je usuwamy. Pozostałe dane z wniosku przechowujemy zgodnie z zasadami opisanymi wyżej.';

const KLAUZULA_CEL = 'Art. 6 ust. 1 lit. f RODO — nasz prawnie uzasadniony interes w ocenie, które reklamy i treści prowadzą do wniosków. Razem z wnioskiem zapisujemy, skąd przyszła wizyta: oznaczenia kampanii z adresu strony (np. z reklamy albo newslettera), samą nazwę domeny strony albo aplikacji, z której przyszła — nigdy pełny adres ani treść zapytania — i adres pierwszej otwartej podstrony serwisu. Identyfikator kliknięcia w reklamę Google zapisujemy tylko przy Twojej zgodzie na cookies marketingowe. Niczego w tym celu nie zapisujemy na Twoim urządzeniu.';

const KLAUZULA_OKRES = 'Źródło wizyty zapisane przy wniosku — najdłużej 3 lata od złożenia wniosku.';

/** Akapity i pozycje list z pliku .md (pozycje stoją linia pod linią), bez „- ". */
const bloki = (tekst) => tekst.split(/\n{2,}|\n(?=- )/).map((b) => b.trim().replace(/^- /, ''));
/** Początek punktu „## N." — konwersja zapisuje kropkę po numerze jako „\.". */
const punktOd = (tekst, nr) => {
  const m = new RegExp(`^## ${nr}\\\\?\\.`, 'm').exec(tekst);
  if (!m) throw new Error(`brak punktu ${nr} w pliku .md`);
  return m.index;
};

test.describe('źródło wizyty — brzmienie zaakceptowane przez prawnika', () => {
  test('polityka prywatności: dane (pkt 2), cel (pkt 3) i okres (pkt 5), każde w swoim punkcie', () => {
    const tekst = md('polityka-prywatnosci');
    const akapity = bloki(tekst);
    for (const zdanie of [POLITYKA_DANE, POLITYKA_CEL, POLITYKA_OKRES]) {
      expect(akapity, `brak akapitu w brzmieniu zaakceptowanym: ${zdanie.slice(0, 60)}…`).toContain(zdanie);
    }
    const punkt = (nr) => punktOd(tekst, nr);
    const gdzie = (zdanie) => tekst.indexOf(zdanie);
    expect(gdzie(POLITYKA_DANE)).toBeGreaterThan(punkt(2));
    expect(gdzie(POLITYKA_DANE)).toBeLessThan(punkt(3));
    expect(gdzie(POLITYKA_CEL)).toBeGreaterThan(punkt(3));
    expect(gdzie(POLITYKA_CEL)).toBeLessThan(punkt(4));
    expect(gdzie(POLITYKA_OKRES)).toBeGreaterThan(punkt(5));
    expect(gdzie(POLITYKA_OKRES)).toBeLessThan(punkt(6));
  });

  test('klauzula informacyjna: cel „Źródło wizyty” i okres przechowywania', () => {
    const tekst = md('klauzula-informacyjna');
    const akapity = bloki(tekst);
    expect(akapity).toContain('**Źródło wizyty**');
    expect(akapity).toContain(KLAUZULA_CEL);
    expect(akapity).toContain(KLAUZULA_OKRES);
    const cele = tekst.indexOf('## W jakim celu');
    const dane = tekst.indexOf('## Jakie dane zbiera wniosek');
    const okres = tekst.indexOf('## Jak długo przechowujemy dane');
    const prawa = tekst.indexOf('## Twoje prawa');
    expect(tekst.indexOf(KLAUZULA_CEL)).toBeGreaterThan(cele);
    expect(tekst.indexOf(KLAUZULA_CEL)).toBeLessThan(dane);
    expect(tekst.indexOf(KLAUZULA_OKRES)).toBeGreaterThan(okres);
    expect(tekst.indexOf(KLAUZULA_OKRES)).toBeLessThan(prawa);
  });

  test('obie strony mają datę aktualizacji nie starszą niż akceptacja (14.12.2026)', () => {
    for (const strona of ['polityka-prywatnosci', 'klauzula-informacyjna']) {
      const html = readFileSync(join(dist, strona, 'index.html'), 'utf8');
      const data = html.match(/Ostatnia aktualizacja: <time datetime="(\d{4}-\d{2}-\d{2})"/)?.[1];
      expect(data, `${strona}: brak daty aktualizacji`).toBeTruthy();
      expect(data >= '2026-12-14', `${strona}: ${data}`).toBe(true);
    }
  });

  test('„3 lata” ma pokrycie w migracji retencji', () => {
    const katalog = resolve(import.meta.dirname, '../../../supabase/migrations');
    const pliki = readdirSync(katalog).filter((p) => p.endsWith('_zrodlo_retencja.sql'));
    expect(pliki).toHaveLength(1);
    const sql = readFileSync(join(katalog, pliki[0]), 'utf8');
    const kod = sql.replace(/--.*$/gm, '');
    expect(kod).toMatch(/delete from public\.ud_klikniecia\s+where czas < now\(\) - interval '3 years'/);
    expect(kod).toMatch(/set form_data = form_data - 'zrodlo'\s+where created_at < now\(\) - interval '3 years'/);
    expect(kod).toMatch(/cron\.schedule\(\s*'zrodlo-retencja'/);
  });
});
