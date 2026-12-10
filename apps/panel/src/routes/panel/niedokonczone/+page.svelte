<script>
  import { enhance } from '$app/forms';
  import { KROKI } from '@ud/wniosek';
  import { etykietaMiejsca, MIEJSC, TYGODNI, WEJSC } from '$lib/klikniecia.js';
  import { KLASY_ZRODLA } from '$lib/zrodlo.js';

  let { data, form } = $props();

  const tytulKroku = Object.fromEntries(KROKI.map((k) => [k.id, k.tytul]));

  function dt(s) {
    return s ? new Date(s).toLocaleString('pl-PL', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—';
  }

  /** Poniedziałek tygodnia → „28.09 – 04.10". */
  function tydzien(s) {
    const od = new Date(`${s}T00:00:00`);
    const do_ = new Date(od);
    do_.setDate(od.getDate() + 6);
    const f = (d) => d.toLocaleDateString('pl-PL', { day: '2-digit', month: '2-digit' });
    return `${f(od)} – ${f(do_)}`;
  }

  const procent = (n, baza) => (baza > 0 ? `${Math.round((n / baza) * 100)}%` : '—');
  const pierwszy = KROKI[0].id;

  // „Skąd przyszli klikający" (panel v.0.81): wiersze zwinięte przez src/lib/klikniecia.js,
  // rodzaj źródła z tej samej reguły co lista klientów i Statystyki. Odnośnik strony wejścia
  // to wyłącznie `adres` (adresWejscia: stały początek portalu + zwalidowana ścieżka);
  // odsyłacz jest zawsze tekstem.
  const wej = $derived(data.wejscia?.wejscia ?? null);
</script>

<svelte:head><title>Niedokończone wnioski — Panel</title></svelte:head>

<div style="margin-bottom:1rem;">
  <h1 style="font-size:1.5rem;">Niedokończone wnioski</h1>
  <p class="muted">
    Osoby, które zaczęły wniosek, zaznaczyły zgodę na kontakt i go nie wysłały.
    Lista nie zawiera PESEL-u ani ankiety medycznej — tych danych nie zbieramy przed wysłaniem wniosku.
  </p>
</div>

{#if !data.zgodaZatwierdzona}
  <div class="error-box" role="alert" style="margin-bottom:1rem;">
    <strong>Treść zgody czeka na akceptację prawnika.</strong>
    Do tego czasu nie dzwoń i nie pisz do osób z tej listy — dane zbieramy, ale nie używamy ich do kontaktu.
    Przypomnienia e-mailem są wyłączone.
  </div>
{/if}

{#if data.loadError}<div class="error-box">Nie udało się wczytać danych: {data.loadError}</div>{/if}
{#if form?.error}<div class="error-box">{form.error}</div>{/if}

<!-- Lejek ─────────────────────────────────────────────────────────────── -->
<div class="card" style="margin-bottom:1.25rem;" data-lejek>
  <div class="card-pad" style="padding-bottom:.5rem;">
    <h2 style="font-size:1.05rem;">Lejek — gdzie odpadają</h2>
    <p class="muted" style="font-size:.85rem;">
      Ile osób zaliczyło dany krok. Liczymy od pierwszego kroku (kontakt) — kto odpadł jeszcze przed nim,
      nie zostawia śladu. Bez danych osobowych.
    </p>
  </div>

  {#if data.lejek.rzedy.length === 0}
    <div class="card-pad muted" style="text-align:center;padding:1.5rem 1rem;">
      Jeszcze brak danych — lejek zacznie się zapełniać po wdrożeniu kroku „Kontakt".
    </div>
  {:else}
    <table>
      <thead>
        <tr>
          <th>Tydzień</th>
          {#each data.lejek.kroki as k}<th style="text-align:right;">{k.tytul}</th>{/each}
        </tr>
      </thead>
      <tbody>
        {#each data.lejek.rzedy as r}
          <tr>
            <td class="muted" style="white-space:nowrap;">{tydzien(r.tydzien)}</td>
            {#each data.lejek.kroki as k}
              <td style="text-align:right;white-space:nowrap;">
                {r.doszlo[k.id]}
                {#if k.id !== pierwszy}<span class="muted" style="font-size:.78rem;">({procent(r.doszlo[k.id], r.doszlo[pierwszy])})</span>{/if}
              </td>
            {/each}
          </tr>
        {/each}
        <tr style="font-weight:700;">
          <td>Razem</td>
          {#each data.lejek.kroki as k}
            <td style="text-align:right;white-space:nowrap;">
              {data.lejek.razem[k.id]}
              {#if k.id !== pierwszy}<span class="muted" style="font-size:.78rem;font-weight:400;">({procent(data.lejek.razem[k.id], data.lejek.razem[pierwszy])})</span>{/if}
            </td>
          {/each}
        </tr>
      </tbody>
    </table>
    {#if data.lejek.gardlo}
      <p class="card-pad muted" style="font-size:.85rem;margin:0;">
        Największy spadek: z kroku „{tytulKroku[data.lejek.gardlo.z]}" do „{tytulKroku[data.lejek.gardlo.do]}"
        (−{data.lejek.gardlo.spadek}).
      </p>
    {/if}
  {/if}
</div>

<!-- Kup online ────────────────────────────────────────────────────────── -->
<div class="card" style="margin-bottom:1.25rem;" data-klik-karta>
  <div class="card-pad" style="padding-bottom:.5rem;">
    <h2 style="font-size:1.05rem;">Kup online u Leadenhall — kliknięcia</h2>
    <p class="muted" style="font-size:.85rem;">
      Wejścia na stronę sprzedaży Leadenhall z naszym kodem przez
      <code>https://utratadochodu.pl/kup-online?z=miejsce</code>, z ostatnich {TYGODNI} tygodni.
      Miejsce to to, co stoi po <code>?z=</code> (np. <code>?z=facebook</code>, <code>?z=mail</code>).
      Liczymy kliknięcia ludzi — bez robotów i podglądów linków; z Facebooka liczba bywa zaniżona.
      Kliknięcie to nie zakup: sprzedaż raportuje Leadenhall.
      {#if data.klik.zReklamy !== null}
        „W tym z reklamy" — wejścia z reklamy Google Ads (w adresie był identyfikator kliknięcia,
        <code>gad_source</code> albo oznaczenie kampanii: <code>utm_source</code> ads/google przy
        <code>utm_medium</code> cpc/internet/paid — ta sama reguła co „Google Ads" w Statystykach); samego
        identyfikatora nie zapisujemy.
        {#if data.klik.niezmierzone}
          <span data-klik-niezmierzone>„—" = tydzień sprzed pomiaru (kliknięć sprzed 20.11.2026 nie sprawdzaliśmy
          pod kątem reklamy), „≥" = tydzień zmierzony tylko w części.</span>
        {/if}
      {/if}
    </p>
  </div>

  {#if data.klikError}
    <div class="card-pad"><div class="error-box">Nie udało się wczytać kliknięć: {data.klikError}</div></div>
  {:else if data.klik.rzedy.length === 0}
    <div class="card-pad muted" style="text-align:center;padding:1.5rem 1rem;">
      W ostatnich {TYGODNI} tygodniach nikt nie kliknął.
    </div>
  {:else}
    <div style="overflow-x:auto;">
      <table data-klik-tabela>
        <thead>
          <tr>
            <th>Tydzień</th>
            {#each data.klik.kolumny as k}<th style="text-align:right;">{etykietaMiejsca(k)}</th>{/each}
            <th style="text-align:right;">Razem</th>
            {#if data.klik.zReklamy !== null}<th style="text-align:right;" data-klik-reklamy>w tym z reklamy</th>{/if}
          </tr>
        </thead>
        <tbody>
          {#each data.klik.rzedy as r}
            <tr>
              <td class="muted" style="white-space:nowrap;">{tydzien(r.tydzien)}</td>
              {#each data.klik.kolumny as k}<td style="text-align:right;">{r.liczby[k]}</td>{/each}
              <td style="text-align:right;font-weight:600;">{r.razem}</td>
              {#if data.klik.zReklamy !== null}<td style="text-align:right;" data-klik-reklamy>{r.reklamy}</td>{/if}
            </tr>
          {/each}
          <tr style="font-weight:700;">
            <td>Razem</td>
            {#each data.klik.kolumny as k}<td style="text-align:right;">{data.klik.razem[k]}</td>{/each}
            <td style="text-align:right;">{data.klik.wszystkie}</td>
            {#if data.klik.zReklamy !== null}<td style="text-align:right;" data-klik-reklamy>{data.klik.reklamy}</td>{/if}
          </tr>
        </tbody>
      </table>
    </div>
    {#if data.klik.miejscWszystkich > MIEJSC}
      <p class="card-pad muted" style="font-size:.85rem;margin:0;">
        Różnych miejsc: {data.klik.miejscWszystkich}; poza {MIEJSC} najczęstszymi są zebrane w „pozostałe".
      </p>
    {/if}

    <!-- Skąd przyszli klikający (panel v.0.81): strona wejścia × źródło × odsyłacz, to samo okno co tabela wyżej.
         Osobny stan: brak funkcji w bazie albo jej awaria to zdanie TUTAJ — tabela wyżej i lista niżej zostają. -->
    <div data-klik-wejscia style="border-top:1px solid var(--slate-200);">
      <div class="card-pad" style="padding-bottom:.5rem;">
        <h3 style="font-size:.98rem;">Skąd przyszli klikający</h3>
        {#if wej}
          <p class="muted" style="font-size:.85rem;margin:.35rem 0 0;" data-klik-wejscia-opis>
            Te same kliknięcia co wyżej, według pierwszej podstrony wizyty („strona wejścia") i źródła — rodzaj liczony tą samą
            regułą co „Źródło" na liście klientów i w Statystykach. Odsyłacz to strona, z której klient do nas trafił:
            zapisujemy samą domenę, nigdy pełny adres. „Bez danych" — kliknięcia sprzed zapisywania strony wejścia,
            wizyty bez oznaczenia kampanii i bez odsyłacza oraz linki spoza portalu (np. z Facebooka albo z maila).
          </p>
        {/if}
      </div>
      {#if !wej}
        <div class="card-pad" style="padding-top:0;">
          {#if data.wejscia?.stan === 'brak-w-bazie'}
            <p class="muted" style="font-size:.85rem;margin:0;" data-klik-wejscia-komunikat>{data.wejscia.komunikat}</p>
          {:else}
            <div class="error-box" style="margin:0;" data-klik-wejscia-komunikat>{data.wejscia?.komunikat || 'Nie udało się wczytać tabeli „Skąd przyszli klikający”.'}</div>
          {/if}
        </div>
      {:else}
        <div style="overflow-x:auto;">
          <table>
            <thead>
              <tr><th>Strona wejścia</th><th>Źródło</th><th>Odsyłacz</th><th style="text-align:right;">Kliknięć</th></tr>
            </thead>
            <tbody>
              {#each wej.wiersze as w (`${w.wejscie ?? ''}|${w.etykieta}|${w.odsylacz ?? ''}`)}
                <tr data-klik-wejscie={w.wejscie ?? undefined} data-klik-wejscie-nieznane={w.wejscie ? undefined : ''}>
                  <td style="overflow-wrap:anywhere;min-width:11rem;">
                    {#if w.adres}<a href={w.adres} target="_blank" rel="noopener noreferrer">{w.strona}</a>
                    {:else if w.wejscie}{w.strona}
                    {:else}<span class="muted">{w.strona}</span>{/if}
                  </td>
                  <td><span class="badge {KLASY_ZRODLA[w.klucz] ?? 'badge-draft'}" style="overflow-wrap:anywhere;">{w.etykieta}</span></td>
                  <td style="overflow-wrap:anywhere;">{#if w.odsylacz}{w.odsylacz}{:else}<span class="muted">—</span>{/if}</td>
                  <td style="text-align:right;">{w.klikniec}</td>
                </tr>
              {/each}
              {#if wej.pozostale}
                <tr data-klik-wejscia-pozostale><td colspan="3" class="muted">pozostałe</td><td style="text-align:right;">{wej.pozostale}</td></tr>
              {/if}
              {#if wej.brak}
                <tr data-klik-wejscia-brak><td colspan="3" class="muted">bez danych</td><td style="text-align:right;">{wej.brak}</td></tr>
              {/if}
              <tr style="font-weight:700;" data-klik-wejscia-razem><td colspan="3">Razem</td><td style="text-align:right;">{wej.razem}</td></tr>
            </tbody>
          </table>
        </div>
        {#if wej.pozostale}
          <p class="card-pad muted" style="font-size:.85rem;margin:0;" data-klik-wejscia-ile>
            {#if wej.grupWszystkich}Różnych wejść (strona × źródło): {wej.grupWszystkich}; poza {WEJSC} najczęstszymi są zebrane w „pozostałe".{:else}Poza {WEJSC} najczęstszymi wejścia są zebrane w „pozostałe".{/if}
          </p>
        {/if}
      {/if}
    </div>
  {/if}
</div>

<!-- Lista ─────────────────────────────────────────────────────────────── -->
<div class="card" data-szkice>
  {#if data.szkice.length === 0}
    <div class="card-pad muted" style="text-align:center;padding:2.5rem 1rem;">
      Brak niedokończonych wniosków ze zgodą na kontakt.
    </div>
  {:else}
    <table>
      <thead>
        <tr><th>Osoba</th><th>Kontakt</th><th>Ostatni zaliczony krok</th><th>Ostatnia aktywność</th><th>Przypomnienie</th><th></th></tr>
      </thead>
      <tbody>
        {#each data.szkice as s (s.id)}
          <tr>
            <td style="font-weight:600;">{s.imie || '—'}</td>
            <td style="font-size:.85rem;">
              {#if s.email}<a href={`mailto:${s.email}`}>{s.email}</a>{:else}—{/if}<br />
              {#if s.phone}<a href={`tel:${s.phone.replace(/[^\d+]/g, '')}`}>{s.phone}</a>{/if}
            </td>
            <td>{tytulKroku[s.ostatni_krok] || s.ostatni_krok}</td>
            <td class="muted" style="white-space:nowrap;font-size:.82rem;">{dt(s.updated_at)}</td>
            <td class="muted" style="font-size:.82rem;">
              {s.przypomnienie_wyslane_at ? `wysłano ${dt(s.przypomnienie_wyslane_at)}` : 'nie wysłano'}
            </td>
            <td style="text-align:right;">
              <form method="POST" action="?/obsluzony" use:enhance>
                <input type="hidden" name="id" value={s.id} />
                <button class="btn btn-ghost" style="font-size:.8rem;padding:.25rem .65rem;">Oznacz jako obsłużony</button>
              </form>
            </td>
          </tr>
        {/each}
      </tbody>
    </table>
  {/if}
</div>
