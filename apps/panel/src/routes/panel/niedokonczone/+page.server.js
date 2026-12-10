/**
 * Niedokończone wnioski — lista szkiców ZE ZGODĄ na kontakt + lejek.
 *
 * Plan: PLAN-NIEDOKONCZONE-WNIOSKI.md. Tabela `ud_wnioski_szkice` ma RLS bez
 * polityk, więc czyta ją wyłącznie klucz serwisowy (createAdminClient) — dlatego
 * dostęp do tej strony sprawdzamy sami: sesja agenta jest wymagana, a role nie
 * mają znaczenia (decyzja właściciela z 01.10.2026: widzi każdy agent z dostępem
 * do panelu).
 *
 * Czego tu NIE MA i nie będzie: PESEL-u i odpowiedzi z ankiety medycznej. Szkic
 * ich nie zbiera — dane o zdrowiu z wniosku, którego ktoś nie wysłał, nie mają
 * podstawy prawnej.
 */
import { fail, redirect } from '@sveltejs/kit';
import { createAdminClient } from '$lib/server/supabase.js';
import { lejek } from '$lib/lejek.js';
import { klikniecia, odTygodnia, dzisWPolsce, MIEJSC } from '$lib/klikniecia.js';
import { kliknieciaWejscia } from '$lib/server/klikniecia.js';

/**
 * Czy treść zgody na kontakt (ZGODA_KONTAKT w @ud/wniosek) jest zatwierdzona.
 *
 * Gdy `false`, strona pokazuje ostrzeżenie: z listy nie dzwonimy i nie piszemy,
 * a zadanie `wnioski-przypomnienia` w pg_cron jest wyłączone.
 *
 * 01.10.2026: właściciel potwierdził, że prawnik zaakceptował treść wersji
 * `v1-2026-10` BEZ ZMIAN; zadanie w pg_cron włączone. Zmiana treści zgody =
 * nowa wersja w `schemat.js` i w funkcji `wniosek-szkic` — wtedy wróć tu na
 * `false`, dopóki nowej treści nie zatwierdzi prawnik.
 */
const ZGODA_ZATWIERDZONA = true;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Akcje formularzy nie przechodzą przez +layout.server.js, więc sesję sprawdzamy tu. */
async function wymagajSesji(locals) {
  const { user } = await locals.safeGetSession();
  if (!user) throw redirect(303, '/login');
}

export async function load({ locals }) {
  await wymagajSesji(locals);
  const sb = createAdminClient();

  const dzis = dzisWPolsce();
  const [szkice, widok, klik, wejscia] = await Promise.all([
    sb.from('ud_wnioski_szkice')
      .select('id, created_at, updated_at, ostatni_krok, imie, email, phone, przypomnienie_wyslane_at')
      .eq('zgoda_kontakt', true)
      .is('ukonczony_at', null)
      .is('obsluzony_at', null)
      .order('updated_at', { ascending: false })
      .limit(200),
    sb.from('ud_lejek_wniosku')
      .select('tydzien, ostatni_krok, szkicow')
      .order('tydzien', { ascending: false })
      .limit(120),
    // Kliknięcia /kup-online (portal) — tydzień × miejsce, bez danych osobowych.
    // Zwinięte w bazie do MIEJSC miejsc + „pozostałe": najwyżej 12 × 7 wierszy,
    // ile by różnych `?z=` nie było (limit 1000 wierszy PostgREST nie tnie).
    // Od migracji 20261120100000 każdy wiersz ma też `z_reklamy` (wejścia
    // z płatnego kliknięcia); przed nią go nie ma i strona o reklamie milczy.
    sb.rpc('ud_klikniecia_tabela', { p_od: odTygodnia(dzis), p_miejsc: MIEJSC }),
    // Druga tabela karty kliknięć (panel v.0.81): skąd przyszli klikający — strona
    // wejścia, rodzaj źródła, odsyłacz. Zapytanie i zwijanie w src/lib/server/klikniecia.js;
    // funkcja nigdy nie rzuca, a brak `ud_klikniecia_wejscia` w bazie (panel przed
    // migracją etapu 1b) to jedno zdanie w tej sekcji — reszta strony bez zmian.
    kliknieciaWejscia(sb, dzis),
  ]);

  return {
    szkice: szkice.data || [],
    lejek: lejek(widok.data || []),
    // Osobny błąd: tabela kliknięć to dodatek, nie może zasłonić listy osób do kontaktu.
    klik: klikniecia(klik.data || []),
    klikError: klik.error?.message || '',
    // { wejscia, stan: 'ok' | 'brak-w-bazie' | 'blad', komunikat } — osobny stan tej jednej tabeli.
    wejscia,
    zgodaZatwierdzona: ZGODA_ZATWIERDZONA,
    loadError: szkice.error?.message || widok.error?.message || '',
  };
}

export const actions = {
  /** „Obsłużony": ktoś z zespołu zajął się tą osobą — znika z listy i z puli przypomnień. */
  obsluzony: async ({ request, locals }) => {
    await wymagajSesji(locals);
    const id = String((await request.formData()).get('id') || '');
    if (!UUID.test(id)) return fail(400, { error: 'Nieprawidłowy identyfikator.' });

    const { error } = await createAdminClient()
      .from('ud_wnioski_szkice')
      .update({ obsluzony_at: new Date().toISOString() })
      .eq('id', id);
    if (error) return fail(500, { error: 'Nie udało się zapisać: ' + error.message });
    return { ok: true };
  }
};
