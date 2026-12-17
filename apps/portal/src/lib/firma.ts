/**
 * Dane spółki — jedno miejsce, z którego bierze je stopka, klauzula RODO,
 * schema.org i informacja o dystrybutorze. Wpisane z odpisu KRS.
 */

/**
 * Coverholderzy Lloyd’s, z których warunków składamy ofertę.
 *
 * To NIE są ubezpieczyciele. OWU LW044 § 1 ust. 3: „Leadenhall Insurance S.A.
 * działa w Polsce jako Lloyd’s coverholder i jest przedstawicielem
 * Ubezpieczyciela w sprawach związanych z zawarciem i wykonaniem Umowy
 * ubezpieczenia". OWU CEU § 1: „CEU posiada uprawnienia coverholdera Lloyd’s
 * i działa w oparciu o pełnomocnictwo określonego w Polisie Ubezpieczyciela".
 * Do 21.10.2026 serwis nazywał ich ubezpieczycielami — także w klauzuli RODO.
 *
 * Klucz odpowiada kolumnie `insurer_type` w ud_owu_library — dzięki temu
 * strona dokumentów nie musi trzymać własnej mapy nazw. Nazwa prawna jest
 * tu raz i tylko raz: wcześniej żyła w trzech miejscach i zdążyła się
 * rozjechać.
 */
const COVERHOLDERZY_WG = {
  leadenhall: 'Leadenhall Insurance S.A.',
  ceu: 'CEU sp. z o.o.',
} as const;

export const FIRMA = {
  nazwa: 'Aura Expert sp. z o.o.',
  nazwaPelna: 'Aura Expert spółka z ograniczoną odpowiedzialnością',
  marka: 'UtrataDochodu.pl',

  adres: {
    ulica: 'ul. Bolkowska 2A lok. 28',
    kod: '01-466',
    miasto: 'Warszawa',
    kraj: 'PL',
  },

  krs: '0000599840',
  nip: '5242793544',
  sad: 'Sąd Rejonowy dla m.st. Warszawy, XII Wydział Gospodarczy Krajowego Rejestru Sądowego',
  regon: '363673048',
  kapital: '5 000 zł',

  /** Numer wpisu do Rejestru Pośredników Ubezpieczeniowych KNF. */
  rpu: '11229690/A',
  rejestrUrl: 'https://rpu.knf.gov.pl/',

  telefon: '+48504400901',
  telefonWyswietlany: '504 400 901',
  email: 'biuro@utratadochodu.com',

  /**
   * Ubezpieczyciel — zakład ubezpieczeń, który udziela ochrony we wszystkich
   * produktach z oferty, Leadenhall i CEU. Skąd to wiadomo (sprawdzone
   * 21.10.2026 na plikach z /dokumenty/):
   *
   * - karty produktu (IPID) Leadenhall LW044, LW046, LW047 i CEU —
   *   „Przedsiębiorstwo: Lloyd’s Insurance Company S.A., … Bruksela, Belgia",
   * - OWU CEU Utrata dochodu § 1 — umowa „z określonym w Polisie Lloyd’s
   *   Insurance Company SA, zwanym dalej »Ubezpieczycielem«",
   * - OWU LW044 § 15 pkt 19 — „Ubezpieczyciel określony jest w pozycji 1
   *   Polisy", a pozycja 1 polisy Leadenhall brzmi „Ochrona ubezpieczeniowa
   *   w ramach polisy udzielana jest przez Lloyd's Insurance Company S.A."
   *   (fragment polisy w apps/panel/scripts/test-leady-model.mjs).
   */
  ubezpieczyciel: 'Lloyd’s Insurance Company S.A.',
  ubezpieczycielSiedziba: 'Bruksela, Belgia',

  /** Przedstawiciele ubezpieczyciela (coverholderzy Lloyd’s) — patrz wyżej. */
  coverholderzyWg: COVERHOLDERZY_WG,
} as const;

/**
 * Profile serwisu w mediach społecznościowych — stopka każdej strony i `sameAs`
 * węzła firmy w danych strukturalnych. Jedno miejsce, bo adres, który
 * rozjedzie się między stopką a JSON-LD, wskazuje wyszukiwarce cudzy profil.
 *
 * Skąd adresy (sprawdzone 17.12.2026):
 * - Facebook, TikTok i YouTube — kanały podpięte w Buffer na koncie serwisu
 *   (`externalLink` kanału; YouTube pod stałym identyfikatorem kanału, nie
 *   pod nazwą @, którą da się zmienić). Strona na Facebooku nie ma nazwy
 *   w adresie, więc stoi jej numer. Zapytanie z serwera bez logowania
 *   Facebook przekierował na ekran logowania — czy tak samo widzi to gość
 *   w przeglądarce, sprawdza się w oknie prywatnym; gdy strona dostanie
 *   nazwę, wpisz ją tutaj.
 * - LinkedIn — strona „Ubezpieczenie utraty dochodu dla wymagających!”,
 *   podstrona (showcase) firmy Aura Expert; w opisie ma odnośnik
 *   hub.utratadochodu.pl/l/li-bio z naszego HUB-a. Adres
 *   linkedin.com/company/utratadochodu przekierowuje właśnie tutaj.
 *
 * NIE `facebook.com/utratadochodu` — stary serwis miał go w `sameAs`, ale to
 * inna strona („Ubezpieczenie utraty dochodu | Kalety”, 2 obserwujących,
 * numer 100027732386333), nie ta, na której serwis publikuje; kto ją prowadzi,
 * nie wiadomo. Pilnuje tego test/profile.spec.js.
 *
 * `ikona` to atrybut `d` z `icons/<sieć>.svg` paczki Simple Icons (CC0),
 * pole 24 × 24, skopiowany programem, nie ręcznie: Facebook, TikTok i YouTube
 * z wersji 15.22.0, LinkedIn z 10.4.0 (jest w paczkach do 13.x, od 14.0 usunięty).
 */
export const PROFILE = [
  {
    siec: 'Facebook',
    url: 'https://www.facebook.com/108001474896149',
    ikona: 'M9.101 23.691v-7.98H6.627v-3.667h2.474v-1.58c0-4.085 1.848-5.978 5.858-5.978.401 0 .955.042 1.468.103a8.68 8.68 0 0 1 1.141.195v3.325a8.623 8.623 0 0 0-.653-.036 26.805 26.805 0 0 0-.733-.009c-.707 0-1.259.096-1.675.309a1.686 1.686 0 0 0-.679.622c-.258.42-.374.995-.374 1.752v1.297h3.919l-.386 2.103-.287 1.564h-3.246v8.245C19.396 23.238 24 18.179 24 12.044c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.628 3.874 10.35 9.101 11.647Z',
  },
  {
    siec: 'TikTok',
    url: 'https://www.tiktok.com/@utratadochodu',
    ikona: 'M12.525.02c1.31-.02 2.61-.01 3.91-.02.08 1.53.63 3.09 1.75 4.17 1.12 1.11 2.7 1.62 4.24 1.79v4.03c-1.44-.05-2.89-.35-4.2-.97-.57-.26-1.1-.59-1.62-.93-.01 2.92.01 5.84-.02 8.75-.08 1.4-.54 2.79-1.35 3.94-1.31 1.92-3.58 3.17-5.91 3.21-1.43.08-2.86-.31-4.08-1.03-2.02-1.19-3.44-3.37-3.65-5.71-.02-.5-.03-1-.01-1.49.18-1.9 1.12-3.72 2.58-4.96 1.66-1.44 3.98-2.13 6.15-1.72.02 1.48-.04 2.96-.04 4.44-.99-.32-2.15-.23-3.02.37-.63.41-1.11 1.04-1.36 1.75-.21.51-.15 1.07-.14 1.61.24 1.64 1.82 3.02 3.5 2.87 1.12-.01 2.19-.66 2.77-1.61.19-.33.4-.67.41-1.06.1-1.79.06-3.57.07-5.36.01-4.03-.01-8.05.02-12.07z',
  },
  {
    siec: 'LinkedIn',
    url: 'https://www.linkedin.com/showcase/utratadochodu/',
    ikona: 'M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286zM5.337 7.433c-1.144 0-2.063-.926-2.063-2.065 0-1.138.92-2.063 2.063-2.063 1.14 0 2.064.925 2.064 2.063 0 1.139-.925 2.065-2.064 2.065zm1.782 13.019H3.555V9h3.564v11.452zM22.225 0H1.771C.792 0 0 .774 0 1.729v20.542C0 23.227.792 24 1.771 24h20.451C23.2 24 24 23.227 24 22.271V1.729C24 .774 23.2 0 22.222 0h.003z',
  },
  {
    siec: 'YouTube',
    url: 'https://www.youtube.com/channel/UCuBczBGuYQx4wXt9Z45PwlQ',
    ikona: 'M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z',
  },
] as const;

/** Nazwy coverholderów do użycia w zdaniach: „Leadenhall Insurance S.A. oraz CEU sp. z o.o.". */
export const COVERHOLDERZY: readonly string[] = Object.values(FIRMA.coverholderzyWg);

/*
 * Do 21.10.2026 stały tu `UBEZPIECZYCIELE` i `FIRMA.ubezpieczycieleWg` — ta
 * sama lista pod błędną nazwą. Usunięte, gdy ostatnie strony przeszły na
 * `COVERHOLDERZY`; test/podmioty.spec.js pilnuje, żeby nie wróciły.
 */

/**
 * Kto jest kim — jedno zdanie do stron, które muszą to powiedzieć wprost
 * (o nas, dokumenty, llms.txt). Brzmienie ról idzie za OWU: coverholder jest
 * „przedstawicielem Ubezpieczyciela w sprawach związanych z zawarciem
 * i wykonaniem Umowy ubezpieczenia" (LW044 § 1 ust. 3).
 */
/**
 * Ubezpieczyciel, coverholderzy i droga zgłaszania szkód. „Przedstawiciel
 * w sprawach zawarcia i wykonania umowy" to brzmienie wyłącznie LW044 § 1
 * ust. 3; w CEU likwidację szkód ubezpieczyciel powierzył WAGAS S.A.
 * (OWU CEU Utrata dochodu § 24 ust. 4, LOI Premium § 19 ust. 3, dla
 * zatrudniających § 24 ust. 4), a w Leadenhall roszczenia idą przez Leadenhall
 * (LW044, „Roszczenia" ust. 2). Bez tego model odsyłał klienta CEU do CEU.
 */
export const OPIS_UBEZPIECZYCIELA =
  `Ubezpieczycielem jest ${FIRMA.ubezpieczyciel} z siedzibą w Brukseli; `
  + `${COVERHOLDERZY.join(' i ')} to coverholderzy Lloyd’s, za których pośrednictwem `
  + 'zawiera się umowę. Roszczenia z produktów Leadenhall zgłasza się do ubezpieczyciela '
  + 'za pośrednictwem Leadenhall Insurance S.A., a z produktów CEU — za pośrednictwem '
  + 'WAGAS S.A., której ubezpieczyciel powierzył likwidację szkód.';

export const OPIS_PODMIOTOW =
  `${OPIS_UBEZPIECZYCIELA} ${FIRMA.nazwa} jest agentem ubezpieczeniowym wpisanym do `
  + `Rejestru Pośredników Ubezpieczeniowych KNF pod numerem ${FIRMA.rpu}.`;

export const SERWIS = {
  url: 'https://utratadochodu.pl',
  nazwa: 'UtrataDochodu.pl',
  jezyk: 'pl-PL',
} as const;
