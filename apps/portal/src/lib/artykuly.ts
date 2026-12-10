/**
 * artykuly.ts — czytanie bazy wiedzy ze zrzutu i naprawianie tego,
 * co wychodzi z edytora CMS-a.
 *
 * Stary blog był jedną stroną z routingiem po hashu (`blog.html#slug`),
 * więc dla wyszukiwarki istniał jako jeden adres, a dla modelu językowego —
 * jako pusty kontener czekający na JavaScript. Osiem artykułów było
 * praktycznie niewidocznych. Tu każdy dostaje własny adres i gotowy HTML.
 *
 * Normalizacja nie jest kosmetyką. Redaktorzy wklejają do edytora tekst
 * z Markdowna, a ten zapisuje go dosłownie: na stronie widać wtedy
 * „## Gdzie najłatwiej popełnić błąd?” zamiast nagłówka. Dla czytelnika to
 * usterka, dla wyszukiwarki — brak struktury nagłówkowej w połowie tekstu.
 */
import dane from '../dane/artykuly.json';
import { ZRODLO, dozwolony } from '../../functions/media/[plik].js';

const TRESCI = import.meta.glob<string>('../dane/artykuly/*.html', {
  query: '?raw',
  import: 'default',
  eager: true,
});

export interface Artykul {
  slug: string;
  tytul: string;
  zajawka: string;
  tagi: string[];
  opublikowano: string;
  utworzono: string;
  /**
   * Ostatnia istotna zmiana treści — pole `zmieniono` z artykuly.json, a bez
   * niego data publikacji. Idzie do `dateModified` i do <lastmod> w mapie strony.
   */
  zmieniono: string;
  obraz: string | null;
  /** Wariant 1600 px; null, gdy zdjęcie jest jeszcze zdalne. */
  obrazDuzy: string | null;
  tresc: string;
  minuty: number;
  naglowki: { poziom: 2 | 3; tekst: string; id: string }[];
}

/**
 * Adres zdjęcia z kubełka → adres na naszej domenie (`/media/<plik>`).
 *
 * Storage Supabase wysyła przy każdym pliku `x-robots-tag: none`, więc
 * zdjęcia podawane prosto z kubełka nie mogły trafić do indeksu grafiki.
 * Podaje je teraz `functions/media/[plik].js`, a adres przepisujemy tutaj,
 * w buildzie: artykuly.json i pliki treści zostają identyczne z bazą
 * (pełna synchronizacja i porównania md5 opierają się na tym).
 *
 * Przepisujemy tylko to, co funkcja potem poda — ten sam warunek
 * `dozwolony()` (kształt nazwy wariantu z normalizacji). Adres spoza wzorca zostaje bez zmian i wychodzi w teście
 * `media.spec.js`, zamiast zamienić się na stronie w pusty obrazek.
 */
export function przezMedia(adres: string): string;
export function przezMedia(adres: string | null): string | null;
export function przezMedia(adres: string | null): string | null {
  if (!adres?.startsWith(ZRODLO)) return adres;
  const plik = adres.slice(ZRODLO.length);
  return dozwolony(plik) ? `/media/${plik}` : adres;
}

/**
 * Bezwzględny adres naszej domeny w treści wpisu (z `www.` albo bez, http albo
 * https) — do końca hosta. Subdomena (`app.utratadochodu.pl`) to inny serwis.
 */
const NASZ_ADRES = /^https?:\/\/(?:www\.)?utratadochodu\.pl(?=[/?#]|$)/i;

/** Wszystkie adresy kubełka w atrybucie (`src` albo lista `srcset`). */
const przepiszAdresy = (wartosc: string) =>
  wartosc.replace(/https:\/\/[^\s"',]+/g, (adres) => przezMedia(adres));

/** Slug z polskiego tytułu — do kotwic przy nagłówkach. */
function doSlug(tekst: string): string {
  return tekst
    .toLowerCase()
    .replace(/ą/g, 'a').replace(/ć/g, 'c').replace(/ę/g, 'e').replace(/ł/g, 'l')
    .replace(/ń/g, 'n').replace(/ó/g, 'o').replace(/ś/g, 's').replace(/[żź]/g, 'z')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
}

const bezZnacznikow = (html: string) =>
  html.replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&[a-z]+;/g, ' ').trim();

/** Akapit złożony wyłącznie z hasztagów — pozostałość po wpisie na social media. */
const samHasztag = (tekst: string) => {
  const slowa = tekst.split(/\s+/).filter(Boolean);
  return slowa.length > 0 && slowa.every((s) => s.startsWith('#'));
};

/**
 * Sprowadza HTML z CMS-a do postaci, którą da się opublikować.
 * Kolejność ma znaczenie: najpierw scalamy przeciekniętego Markdowna
 * w listy, dopiero potem zamieniamy pojedyncze akapity na nagłówki.
 */
export function normalizuj(html: string): string {
  let wynik = html;

  // 1. Puste akapity, które edytor zostawia po każdym Enterze.
  wynik = wynik.replace(/<p>(\s|&nbsp;|<br\s*\/?>)*<\/p>/g, '');

  // 2. Akapity będące wyłącznie hasztagami. Upychanie słów kluczowych
  //    na końcu tekstu nie pomaga w rankingu, a zaśmieca stronę.
  wynik = wynik.replace(/<p>([^<]*)<\/p>/g, (całość, tresc: string) =>
    samHasztag(tresc.trim()) ? '' : całość);

  // 3. Markdown przeciekły do treści: „- pozycja" w osobnych akapitach.
  //    Sklejamy sąsiadujące w jedną listę.
  wynik = wynik.replace(
    /(?:<p>\s*-\s+[^<]*<\/p>\s*){2,}/g,
    (blok) => {
      const pozycje = [...blok.matchAll(/<p>\s*-\s+([^<]*)<\/p>/g)]
        .map((m) => `<li>${m[1].trim()}</li>`)
        .join('');
      return `<ul>${pozycje}</ul>`;
    },
  );

  // 4. Markdown przeciekły do nagłówków: „## Tytuł" / „### Tytuł".
  wynik = wynik.replace(/<p>\s*(#{2,3})\s+([^<]+?)\s*<\/p>/g,
    (_, kratki: string, tekst: string) => {
      const poziom = kratki.length === 2 ? 2 : 3;
      return `<h${poziom}>${tekst}</h${poziom}>`;
    });

  // 5. Akapit będący samym pogrubieniem zakończonym pytajnikiem to nagłówek
  //    sekcji FAQ, tylko zapisany bez znacznika. Google czyta pytania z <h>,
  //    nie z <strong>.
  wynik = wynik.replace(/<p><strong>([^<]{10,120}\?)<\/strong><\/p>/g, '<h3>$1</h3>');

  // 6. Obrazek bez wymiarów przesuwa układ w trakcie wczytywania (CLS).
  //    Nie znamy ich w buildzie, więc oddajemy decyzję CSS-owi i wymuszamy
  //    leniwe wczytywanie — żaden z tych obrazków nie jest elementem LCP.
  wynik = wynik.replace(/<img /g, '<img loading="lazy" decoding="async" ');

  // 7. Linki wychodzące otwierane w nowej karcie muszą mieć rel — inaczej
  //    strona docelowa dostaje uchwyt do window.opener.
  //
  //    Odnośnik do NASZEJ domeny to co innego. Edytor CMS-a wstawia go jak
  //    każdy inny: `href="http://utratadochodu.pl" target="_blank"
  //    rel="noopener noreferrer nofollow"`. Dwie rzeczy psują wtedy źródło
  //    wizyty (public/zrodlo.js, etap 1b): adres bezwzględny z `http:` ma inne
  //    pochodzenie niż strona, więc skrypt go nie dekoruje, a `noreferrer`
  //    zeruje odsyłacz następnej strony — środek wizyty wygląda jak nowe
  //    wejście i klient z odpowiedzi asystenta gubi stronę wejścia i odsyłacz.
  //    Dlatego własny odnośnik staje się względny i traci `noreferrer`
  //    (`noopener` zostaje; `target` i `nofollow` zostają jak w treści).
  wynik = wynik.replace(/<a ([^>]*)>/g, (całość, atrybuty: string) => {
    const href = atrybuty.match(/\bhref="([^"]*)"/)?.[1];
    const bezwzglednyNasz = href !== undefined && NASZ_ADRES.test(href);
    const wlasny = bezwzglednyNasz || (href !== undefined && /^\/(?!\/)/.test(href));
    let wynikAtrybutow = atrybuty;
    if (bezwzglednyNasz) {
      const reszta = href.replace(NASZ_ADRES, '');
      wynikAtrybutow = wynikAtrybutow.replace(`href="${href}"`, `href="${reszta.startsWith('/') ? reszta : `/${reszta}`}"`);
    }
    if (wlasny) {
      wynikAtrybutow = wynikAtrybutow.replace(/\s*\brel="([^"]*)"/, (_, rel: string) => {
        const zostaje = rel.split(/\s+/).filter((t) => t && t.toLowerCase() !== 'noreferrer');
        return zostaje.length ? ` rel="${zostaje.join(' ')}"` : '';
      }).trim();
    }
    if (/\btarget="_blank"/.test(wynikAtrybutow) && !/\brel=/.test(wynikAtrybutow)) {
      wynikAtrybutow = `${wynikAtrybutow} rel="${wlasny ? 'noopener' : 'noopener noreferrer'}"`;
    }
    return wynikAtrybutow === atrybuty ? całość : `<a ${wynikAtrybutow}>`;
  });

  // 8. Tabela o pięciu kolumnach nie mieści się na telefonie i rozpychałaby
  //    całą stronę w poziomie. Przewija się więc sama, w swoim kontenerze.
  //    tabindex, bo przewijany obszar musi dać się obsłużyć z klawiatury.
  wynik = wynik.replace(/<table[\s>][\s\S]*?<\/table>/g, (tabela) =>
    `<div class="tabela" tabindex="0">${tabela}</div>`);

  // 9. Zdjęcia w treści — z kubełka na /media/ (patrz przezMedia). Tylko
  //    atrybuty src i srcset znaczników <img>: adres w tekście albo w <a href>
  //    to treść redakcji, nie zdjęcie do wyświetlenia.
  wynik = wynik.replace(/<img\b[^>]*>/g, (img) =>
    img.replace(/\b(src|srcset)="([^"]*)"/g, (_, atrybut: string, wartosc: string) =>
      `${atrybut}="${przepiszAdresy(wartosc)}"`));

  return wynik.trim();
}

/** Nagłówki H2/H3 z gotowej treści — spis treści i kotwice. */
function naglowkiZ(html: string) {
  return [...html.matchAll(/<h([23])>(.*?)<\/h\1>/gs)].map((m) => {
    const tekst = bezZnacznikow(m[2]);
    return { poziom: Number(m[1]) as 2 | 3, tekst, id: doSlug(tekst) };
  });
}

/** Wstawia kotwice do nagłówków, żeby dało się linkować do sekcji. */
function zKotwicami(html: string): string {
  return html.replace(/<h([23])>(.*?)<\/h\1>/gs, (_, poziom: string, wnetrze: string) =>
    `<h${poziom} id="${doSlug(bezZnacznikow(wnetrze))}">${wnetrze}</h${poziom}>`);
}

function zbuduj(meta: (typeof dane.artykuly)[number]): Artykul {
  const surowa = TRESCI[`../dane/artykuly/${meta.slug}.html`];
  if (surowa === undefined) {
    throw new Error(
      `Brak treści dla „${meta.slug}". Uruchom „pnpm --filter @ud/portal dane".`,
    );
  }
  const tresc = normalizuj(surowa);
  const slow = bezZnacznikow(tresc).split(/\s+/).filter(Boolean).length;

  return {
    ...meta,
    tagi: meta.tagi ?? [],
    obraz: przezMedia(meta.obraz),
    obrazDuzy: przezMedia(('obrazDuzy' in meta ? meta.obrazDuzy : null) as string | null),
    zmieniono: ('zmieniono' in meta ? meta.zmieniono : meta.opublikowano) as string,
    tresc: zKotwicami(tresc),
    // 200 słów na minutę to tempo czytania tekstu użytkowego po polsku.
    minuty: Math.max(1, Math.round(slow / 200)),
    naglowki: naglowkiZ(tresc),
  };
}

export const ARTYKULY: Artykul[] = dane.artykuly
  .map(zbuduj)
  .sort((a, b) => b.opublikowano.localeCompare(a.opublikowano));

export const artykul = (slug: string) => ARTYKULY.find((a) => a.slug === slug);

/**
 * Powiązane wpisy („Czytaj dalej" pod artykułem).
 *
 * Do 29.11.2026 brało wspólne tagi, a przy remisie — najnowsze. Skutek: sześć
 * starszych wpisów nie trafiało do żadnej listy i miało jeden link wewnętrzny,
 * z /blog/ (audyt Ahrefs 28.11.2026, „only one dofollow incoming internal
 * link"). Teraz ostatnie miejsce zawsze dostaje SĄSIAD — kolejny starszy wpis,
 * a najstarszy wskazuje najnowszy. Każdy wpis jest więc sąsiadem dokładnie
 * jednego innego i ma co najmniej jeden link spoza listy bloga, niezależnie od
 * tagów. Pozostałe miejsca: najwięcej wspólnych tagów, przy remisie wpis
 * najbliższy w czasie (nie najnowszy), żeby i tu stare wpisy miały szansę.
 * Pilnuje tego artykuly.spec.js.
 */
export function powiazane(slug: string, ile = 3): Artykul[] {
  const i = ARTYKULY.findIndex((a) => a.slug === slug);
  if (i < 0) return ARTYKULY.slice(0, ile);
  const ten = ARTYKULY[i];
  const inne = ARTYKULY.length - 1;
  if (inne <= 0 || ile <= 0) return [];
  const sasiad = ARTYKULY[(i + 1) % ARTYKULY.length];
  const wspolny = (a: Artykul) => a.tagi.filter((t) => ten.tagi.includes(t)).length;
  const odleglosc = (a: Artykul) => Math.abs(ARTYKULY.indexOf(a) - i);
  const reszta = ARTYKULY
    .filter((a) => a !== ten && a !== sasiad)
    .sort((a, b) => wspolny(b) - wspolny(a) || odleglosc(a) - odleglosc(b)
      || b.opublikowano.localeCompare(a.opublikowano))
    .slice(0, Math.min(ile, inne) - 1);
  return [...reszta, sasiad];
}

/**
 * Napis nad tytułem kafla na liście bloga — zwykle pierwszy tag. „ZUS” stoi
 * na pierwszym miejscu w wielu wpisach i sam nic o nich nie mówi, więc obok
 * idzie ostatni tag: słowo kluczowe tego artykułu („ZUS · kierowcy”). Decyzja
 * właściciela z 28.10.2026. Nowy wpis z ZUS na początku tagów ma mieć na końcu
 * słowo, które go wyróżnia.
 */
export const etykietaKafla = (tagi: string[]): string[] =>
  tagi[0] === 'ZUS' && tagi.length > 1 ? [tagi[0], tagi[tagi.length - 1]] : tagi.slice(0, 1);

export const dataPl = (iso: string) =>
  new Date(iso).toLocaleDateString('pl-PL', { day: 'numeric', month: 'long', year: 'numeric' });
