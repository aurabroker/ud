/**
 * Kliknięcia /kup-online — zapytanie do drugiej tabeli na stronie Niedokończone
 * („Skąd przyszli klikający", panel v.0.81, etap 1b). Bez importów ze
 * SvelteKita: tę samą funkcję wołają load strony, test na prawdziwym SQL
 * (scripts/test-klikniecia-sql.mjs — atrapa RPC dopasowuje nazwy argumentów jak
 * PostgREST) i serwer testów przeglądarkowych.
 *
 * NIGDY NIE RZUCA. Tabela jest dodatkiem do karty kliknięć: jej awaria — także
 * brak funkcji `ud_klikniecia_wejscia` w bazie, gdy panel wyjdzie przed
 * migracją — pokazuje jedno zdanie w tej sekcji i nie może zasłonić pierwszej
 * tabeli (tydzień × miejsce) ani listy osób do kontaktu.
 */
import { odTygodnia, wejsciaKlikniec, WEJSC } from '../klikniecia.js';

export const BRAK_W_BAZIE = 'Tabela „Skąd przyszli klikający” pojawi się po aktualizacji bazy — kliknięcia liczą się bez zmian.';
export const BLAD_WEJSC = 'Nie udało się wczytać tabeli „Skąd przyszli klikający”. Odśwież stronę za chwilę.';

/**
 * @param {any} sb    klient serwisowy (funkcja jest tylko dla service_role)
 * @param {string} dzis  „RRRR-MM-DD" w czasie polskim — to samo okno 12 tygodni co pierwsza tabela
 * @returns {Promise<{ wejscia: ReturnType<typeof wejsciaKlikniec> | null, stan: 'ok' | 'brak-w-bazie' | 'blad', komunikat: string }>}
 */
export async function kliknieciaWejscia(sb, dzis) {
  /** @type {{ data?: unknown, error?: { code?: string, message?: string } | null } | undefined} */
  let odpowiedz;
  try {
    // Po NAZWACH argumentów, jak wszystkie RPC panelu: literówka = PGRST202.
    odpowiedz = await sb.rpc('ud_klikniecia_wejscia', { p_od: odTygodnia(dzis), p_ile: WEJSC });
  } catch (e) {
    console.error('[klikniecia] ud_klikniecia_wejscia:', /** @type {any} */ (e)?.message || e);
    return { wejscia: null, stan: 'blad', komunikat: BLAD_WEJSC };
  }
  if (!odpowiedz || typeof odpowiedz !== 'object') {
    console.error('[klikniecia] ud_klikniecia_wejscia: pusta odpowiedź');
    return { wejscia: null, stan: 'blad', komunikat: BLAD_WEJSC };
  }
  const { data, error } = odpowiedz;
  if (error) {
    // Panel wdrożony przed migracją …_klikniecia_wejscie_odsylacz.sql: funkcji jeszcze nie ma.
    if (error.code === 'PGRST202' || /Could not find the function/i.test(error.message || '')) {
      return { wejscia: null, stan: 'brak-w-bazie', komunikat: BRAK_W_BAZIE };
    }
    console.error('[klikniecia] ud_klikniecia_wejscia', error.code || '', error.message || error);
    return { wejscia: null, stan: 'blad', komunikat: BLAD_WEJSC };
  }
  return { wejscia: wejsciaKlikniec(data), stan: 'ok', komunikat: '' };
}
