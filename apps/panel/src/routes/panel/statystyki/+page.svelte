<script>
  import { invalidateAll } from '$app/navigation';
  import { formatKwota } from '$lib/leady/model.js';
  import DialogPolisy from '$lib/statystyki/DialogPolisy.svelte';
  import Filtry from '$lib/statystyki/Filtry.svelte';
  import { adresFiltra } from '$lib/statystyki/filtr.js';
  import { OPIS_BRAKU } from '$lib/zrodlo.js';

  let { data } = $props();
  const st = $derived(data.st);
  const p = $derived(st?.podsumowanie);
  const admin = $derived(st?.rola === 'admin');

  // Nazwy bez „niezdolność do pracy" i „świadczenie miesięczne" (decyzja z 04.10.2026);
  // to, że okresowa jest miesięczna, mówi jednostka przy kwocie.
  const RYZYKA = [
    { id: 'okresowa', nazwa: 'Okresowa', jednostka: ' / mies.', opis: null },
    { id: 'trwala', nazwa: 'Trwała', jednostka: '', opis: 'suma ubezpieczenia' },
    { id: 'zgon', nazwa: 'Zgon', jednostka: '', opis: 'suma ubezpieczenia' },
  ];

  const kwota = (n) => (n == null ? '—' : formatKwota(n));
  const procent = (n) => (n == null ? null : `${String(Number(n)).replace('.', ',')}%`);
  const odmiana = (n, jeden, kilka, wiele) => `${n} ${n === 1 ? jeden : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20) ? kilka : wiele}`;
  const sprzedazy = (n) => odmiana(n, 'sprzedaż', 'sprzedaże', 'sprzedaży');
  const nazwaAgenta = $derived(st?.agent ? (st.agenci?.find((a) => a.id === st.agent)?.nazwa ?? null) : null);
  const maxRoczna = $derived(Math.max(1, ...(st?.wg_agentow ?? []).map((a) => Number(a.skladka_roczna_suma) || 0)));

  const adres = (zmiana) => adresFiltra({ okres: st?.okres, agent: admin ? st?.agent : null }, zmiana);

  // „Według źródła" (panel v.0.80): wiersze już zwinięte przez src/lib/zrodlo.js
  // (ta sama reguła co na liście klientów). Osobne dane i osobny błąd — sekcja
  // nie może zasłonić reszty statystyk.
  // „Strony wejścia" (panel v.0.81): `zr.strony` z tej samej funkcji; null =
  // baza bez migracji etapu 1b (zdanie zamiast tabeli).
  const zr = $derived(data.zr);
  /** Bloki „Stron wejścia" albo null, gdy baza ich nie oddaje (cokolwiek innego niż tablica to też null). */
  const stronyWejscia = $derived(Array.isArray(zr?.strony) ? zr.strony : null);
  /** @param {{ sprzedaze: number, z_danymi: number }} w */
  const bezKwot = (w) => (w.sprzedaze > w.z_danymi ? ` (${w.sprzedaze - w.z_danymi} bez kwot)` : '');

  // Podwiersz niesie typ swojej wartości (kampania | utm_source | odsylacz).
  // Przy „Asystent AI" i „Wyszukiwarka" wartością jest nazwa z tabeli reguły
  // (chatgpt.com, Google) — mówi sama za siebie, a asystent bywa rozpoznany po
  // utm_source, nie po odsyłaczu, więc prefiksu tam nie ma.
  /** @param {string} rodzaj @param {string} typ */
  const prefiksPod = (rodzaj, typ) => (typ === 'kampania' ? 'kampania:' : typ === 'utm_source' ? 'utm_source:'
    : typ === 'odsylacz' && rodzaj === 'inne' ? 'odsyłacz:' : '');

  let dodawanie = $state(false);
  let dodano = $state(null);
  async function zapisano(w) {
    dodawanie = false;
    dodano = w;
    await invalidateAll();
  }
</script>

<svelte:head><title>Statystyki sprzedaży — Panel</title></svelte:head>

<div class="naglowek">
  <div class="tytul">
    <h1>Statystyki sprzedaży</h1>
    <p class="muted">
      {#if !st}&nbsp;
      {:else if admin}{nazwaAgenta ? `Sprzedaże: ${nazwaAgenta}.` : 'Wszyscy agenci.'}
      {:else}Twoje sprzedaże.{/if}
      Sprzedaż to lead w etapie „Wygrany" — także zarchiwizowany. Składki bez opłaty dystrybucyjnej.
    </p>
  </div>
  {#if st}
    <button type="button" class="btn btn-primary" onclick={() => { dodano = null; dodawanie = true; }} data-dodaj-polise>+ Dodaj polisę</button>
  {/if}
</div>

{#if st}
  <Filtry okres={st.okres} agent={st.agent} agenci={st.agenci} {admin} />
{/if}

{#if dodano}
  <div class="ok-box" role="status" data-dodano>
    Dodano sprzedaż: <a href="/panel/leady?lead={dodano.leadId}">{dodano.nazwa}</a>{dodano.plik ? ' (z polisą)' : dodano.bezPliku ? ' — plik polisy nie został wgrany' : ''}.
  </div>
{/if}

{#if data.blad}
  <div class="error-box" role="alert">{data.blad}</div>
{:else if st && p}
  <section class="kafle" aria-label="Podsumowanie">
    <div class="kafel k-sprzedaze">
      <p class="et">Sprzedaże</p>
      <p class="liczba" data-stat="sprzedaze">{p.sprzedaze}</p>
      <p class="pod">{p.z_danymi === p.sprzedaze ? 'wszystkie z kwotami' : `${p.z_danymi} z kwotami — ${p.sprzedaze - p.z_danymi} do uzupełnienia`}</p>
    </div>
    <div class="kafel k-roczna">
      <p class="et">Składka roczna</p>
      <p class="liczba" data-stat="roczna">{kwota(p.skladka_roczna_suma)}</p>
      <p class="pod">średnio {kwota(p.skladka_roczna_srednia)} na sprzedaż</p>
    </div>
    <div class="kafel k-mies">
      <p class="et">Składki miesięczne</p>
      <p class="liczba" data-stat="mies-suma">{kwota(p.skladka_mies_suma)}</p>
      <p class="pod">
        średnio <span data-stat="mies-srednia">{kwota(p.skladka_mies_srednia)}</span>{#if p.skladka_mies_wyliczonych}{` · w tym ${p.skladka_mies_wyliczonych} wyliczon${p.skladka_mies_wyliczonych === 1 ? 'a' : 'e'} jako 1/12 rocznej`}{/if}
      </p>
    </div>
    <div class="kafel k-prowizja">
      <p class="et">{admin ? 'Prowizja' : 'Twoja prowizja'}</p>
      <p class="liczba" data-stat="prowizja">{kwota(p.prowizja_suma)}</p>
      <p class="pod" data-stawka>
        {#if st.stawka != null}{procent(st.stawka)} składki rocznej{:else if admin && !st.agent}według stawek agentów{:else}stawka nieustawiona{/if}
      </p>
      {#if p.bez_stawki}
        <p class="uwaga-mala" data-bez-stawki>
          {sprzedazy(p.bez_stawki)} bez stawki — {admin ? 'ustaw ją w Panelu Admina' : 'stawkę ustawia administrator'}.
        </p>
      {/if}
    </div>
  </section>

  {#if st.wg_agentow?.length}
    <section class="card blok" aria-labelledby="st-agenci">
      <h2 id="st-agenci">Według agentów</h2>
      <div class="przewijanie">
        <table>
          <thead>
            <tr>
              <th scope="col">Agent</th><th scope="col" class="liczb">Sprzedaże</th><th scope="col" class="liczb">Składka roczna</th>
              <th scope="col" class="liczb">Składki mies.</th><th scope="col" class="liczb">Stawka</th><th scope="col" class="liczb">Prowizja</th>
            </tr>
          </thead>
          <tbody>
            {#each st.wg_agentow as a (a.agent_id ?? 'brak')}
              <tr data-agent={a.agent_id ?? 'brak'}>
                <th scope="row">
                  {#if a.agent_id}<a href={adres({ agent: a.agent_id })}>{a.nazwa}</a>{:else}{a.nazwa}{/if}
                  <span class="pasek" aria-hidden="true"><span style:width="{Math.round((Number(a.skladka_roczna_suma) || 0) / maxRoczna * 100)}%"></span></span>
                </th>
                <td class="liczb">{a.sprzedaze}{a.z_danymi < a.sprzedaze ? ` (${a.sprzedaze - a.z_danymi} bez kwot)` : ''}</td>
                <td class="liczb">{kwota(a.skladka_roczna_suma)}</td>
                <td class="liczb">{kwota(a.skladka_mies_suma)}</td>
                <td class="liczb">{procent(a.stawka) ?? '—'}</td>
                <td class="liczb">{a.prowizja_suma > 0 || a.stawka != null ? kwota(a.prowizja_suma) : '—'}</td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    </section>
  {/if}

  {#if zr || data.zrBlad}
    <section class="card blok" aria-labelledby="st-zrodla" data-zrodla>
      <h2 id="st-zrodla">Według źródła</h2>
      {#if data.zrBlad}
        <div class="error-box" role="alert" data-zrodla-blad>{data.zrBlad}</div>
      {:else if zr}
        <div class="przewijanie">
          <table>
            <thead>
              <tr>
                <th scope="col">Źródło</th><th scope="col" class="liczb">Wnioski</th><th scope="col" class="liczb">Sprzedane polisy</th>
                <th scope="col" class="liczb">Składki roczne</th><th scope="col" class="liczb">Prowizja</th>
              </tr>
            </thead>
            <tbody>
              {#each zr.wiersze as w (w.klucz)}
                <tr data-zrodlo={w.klucz}>
                  <th scope="row">{w.etykieta}</th>
                  <td class="liczb">{w.wnioski}</td>
                  <td class="liczb">{w.sprzedaze}{bezKwot(w)}</td>
                  <td class="liczb">{kwota(w.skladka_roczna_suma)}</td>
                  <td class="liczb">{kwota(w.prowizja_suma)}{#if w.bez_stawki}<span class="muted">{` (${sprzedazy(w.bez_stawki)} bez stawki)`}</span>{/if}</td>
                </tr>
                {#each w.pod as pw (`${pw.typ}:${pw.klucz}`)}
                  {@const prefiks = prefiksPod(w.klucz, pw.typ)}
                  <tr class="pod-wiersz" data-zrodlo-pod={w.klucz} data-zrodlo-pod-typ={pw.typ}>
                    <th scope="row">{#if prefiks}<span class="wciecie">{prefiks}</span>{' '}{/if}{pw.etykieta}</th>
                    <td class="liczb">{pw.wnioski}</td>
                    <td class="liczb">{pw.sprzedaze}{bezKwot(pw)}</td>
                    <td class="liczb">{kwota(pw.skladka_roczna_suma)}</td>
                    <td class="liczb">{kwota(pw.prowizja_suma)}</td>
                  </tr>
                {/each}
              {/each}
            </tbody>
            <tfoot>
              <tr data-zrodlo="razem">
                <th scope="row">Razem</th>
                <td class="liczb">{zr.razem.wnioski}</td>
                <td class="liczb">{zr.razem.sprzedaze}</td>
                <td class="liczb">{kwota(zr.razem.skladka_roczna_suma)}</td>
                <td class="liczb">{kwota(zr.razem.prowizja_suma)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
        <p class="muted przypis" data-zrodla-przypis>
          Wnioski liczone po dacie wniosku, sprzedaż po dacie sprzedaży — ta sama polisa może wpaść w inny okres niż jej wniosek.
          {admin ? '' : 'Wnioski Twoich klientów i Twoje sprzedaże. '}{OPIS_BRAKU} Google Ads = kliknięcie w reklamę (identyfikator kliknięcia albo oznaczenie kampanii w adresie).
          Asystent AI i Wyszukiwarka — po domenie strony, z której klient przyszedł (odsyłacz); asystent także po oznaczeniu <code>utm_source</code> w adresie.
          {#if stronyWejscia === null}<strong data-zrodla-stara-baza>Do aktualizacji bazy źródła rozpoznawane po odsyłaczu są liczone jako „Inne” — lista klientów nazywa je już „Asystent AI” i „Wyszukiwarka”.</strong>{/if}
          {#if zr.ucieto}<strong>{` Pominięto ${zr.ucieto} najrzadszych grup kampanii i źródeł — sumy ich nie obejmują.`}</strong>{/if}
        </p>
      {/if}
    </section>
  {/if}

  <!-- Strony wejścia (panel v.0.81): od której podstrony zaczęła się wizyta — na rodzaj źródła.
       Własna sekcja i własne atrybuty data-*: testy tabeli „Według źródła" liczą elementy w section[data-zrodla]. -->
  {#if zr}
    <section class="card blok" aria-labelledby="st-strony" data-strony-wejscia>
      <h2 id="st-strony">Strony wejścia</h2>
      {#if stronyWejscia === null}
        <p class="muted pusto-stron" data-strony-brak-w-bazie>Podział na strony wejścia pojawi się po aktualizacji bazy.</p>
      {:else}
        <p class="muted wstep-stron">
          Od której podstrony zaczęła się wizyta klienta — według rodzaju źródła, najwyżej dziesięć stron na rodzaj.
        </p>
        <div class="przewijanie">
          <table class="strony">
            <thead>
              <tr>
                <th scope="col">Strona wejścia</th><th scope="col" class="liczb">Wnioski</th>
                <th scope="col" class="liczb">Sprzedane polisy</th><th scope="col" class="liczb">Prowizja</th>
              </tr>
            </thead>
            {#each stronyWejscia as b (b.klucz)}
              <tbody data-strony-rodzaj={b.klucz}>
                <tr class="rodzaj-stron" data-strony-razem>
                  <th scope="row">{b.etykieta}</th>
                  <td class="liczb">{b.razem.wnioski}</td>
                  <td class="liczb">{b.razem.sprzedaze}{bezKwot(b.razem)}</td>
                  <td class="liczb">{kwota(b.razem.prowizja_suma)}{#if b.razem.bez_stawki}<span class="muted">{` (${sprzedazy(b.razem.bez_stawki)} bez stawki)`}</span>{/if}</td>
                </tr>
                {#each b.wiersze as w (w.typ === 'strona' ? `s:${w.sciezka}` : w.typ)}
                  <!-- Odnośnik wyłącznie z `adres` (adresWejscia w src/lib/zrodlo.js: stały początek portalu + zwalidowana ścieżka). -->
                  <tr class="pod-wiersz strona" data-strona={w.typ === 'strona' ? w.sciezka : undefined}
                      data-strona-reszta={w.typ === 'strona' ? undefined : w.typ}>
                    <th scope="row">
                      {#if w.typ === 'strona' && w.adres}
                        <a href={w.adres} target="_blank" rel="noopener noreferrer">{w.etykieta}</a>
                      {:else if w.typ === 'pozostale'}
                        {w.etykieta} ({w.stron})
                      {:else}
                        {w.etykieta}
                      {/if}
                    </th>
                    <td class="liczb">{w.wnioski}</td>
                    <td class="liczb">{w.sprzedaze}{bezKwot(w)}</td>
                    <td class="liczb">{kwota(w.prowizja_suma)}{#if w.bez_stawki}<span class="muted">{` (${sprzedazy(w.bez_stawki)} bez stawki)`}</span>{/if}</td>
                  </tr>
                {:else}
                  <tr class="pod-wiersz" data-strony-pusto><td colspan="4" class="muted">Brak wniosków i sprzedaży od asystentów AI w tym okresie.</td></tr>
                {/each}
              </tbody>
            {/each}
          </table>
        </div>
        <p class="muted przypis" data-strony-przypis>
          Asystent AI to dolna granica: aplikacje bez odsyłacza są w „Brak danych”, odpowiedzi AI w wynikach Google i Bing — w „Wyszukiwarka”.
          „Bez strony wejścia” — wnioski sprzed zapisywania strony wejścia i wizyty, przy których jej nie znamy.
          Rodzaj bez żadnej strony wejścia nie ma tu bloku. {admin ? '' : 'Wnioski Twoich klientów i Twoje sprzedaże. '}
          {#if zr.ucietoStron}<strong>{` Pominięto ${zr.ucietoStron} najrzadszych wierszy — liczby stron ich nie obejmują.`}</strong>{/if}
        </p>
      {/if}
    </section>
  {/if}

  <section class="card blok" aria-labelledby="st-swiadczenia">
    <h2 id="st-swiadczenia">Świadczenia w sprzedanych wariantach</h2>
    <div class="przewijanie">
      <table>
        <thead>
          <tr><th scope="col">Ryzyko</th><th scope="col" class="liczb">Sprzedaży z ryzykiem</th><th scope="col" class="liczb">Łącznie</th><th scope="col" class="liczb">Średnio</th></tr>
        </thead>
        <tbody>
          {#each RYZYKA as r (r.id)}
            <tr data-ryzyko={r.id}>
              <th scope="row">{r.nazwa}{#if r.opis}<span class="muted">{` · ${r.opis}`}</span>{/if}</th>
              <td class="liczb">{p[r.id].n}</td>
              <td class="liczb">{p[r.id].n ? `${kwota(p[r.id].suma)}${r.jednostka}` : '—'}</td>
              <td class="liczb">{p[r.id].n ? `${kwota(p[r.id].srednia)}${r.jednostka}` : '—'}</td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  </section>

  {#if st.bez_danych?.length}
    <section class="card blok uzupelnij" aria-labelledby="st-bez">
      <h2 id="st-bez">Do uzupełnienia: {sprzedazy(st.bez_danych.length)} bez kwot</h2>
      <p class="muted">Bez składki rocznej sprzedaż liczy się tylko w liczbie sprzedaży. Otwórz lead i wybierz „Uzupełnij dane sprzedaży".</p>
      <ul>
        {#each st.bez_danych as b (b.id)}
          <li>{#if b.archiwum}{b.nazwa} <span class="muted">(zarchiwizowany)</span>{:else}<a href="/panel/leady?lead={b.id}">{b.nazwa}</a>{/if}</li>
        {/each}
      </ul>
    </section>
  {/if}

  {#if p.sprzedaze === 0}
    <p class="muted pusto">Brak sprzedaży w wybranym okresie.</p>
  {/if}
{/if}

{#if dodawanie}
  <DialogPolisy admin={admin} agenci={st?.agenci ?? []} ja={data.ja}
    onzamknij={async ({ zapisano: jest, leadId, nazwa }) => { dodawanie = false; if (jest) { dodano = { leadId, nazwa, plik: false, bezPliku: true }; await invalidateAll(); } }}
    onzapisano={zapisano} />
{/if}

<style>
  .naglowek { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: flex-start; gap: 1rem; margin-bottom: 1rem; }
  h1 { font-size: 1.55rem; letter-spacing: -.01em; }
  .tytul .muted { max-width: 44rem; margin-top: .3rem; }


  .kafle { display: grid; grid-template-columns: repeat(auto-fit, minmax(14rem, 1fr)); gap: .9rem; margin-bottom: 1.1rem; }
  .kafel { position: relative; background: #fff; border: 1px solid var(--slate-300); border-radius: 12px; padding: 1rem 1.15rem 1rem 1.35rem;
           box-shadow: 0 1px 3px rgba(0, 0, 0, .06); overflow: hidden; }
  .kafel::before { content: ''; position: absolute; inset: 0 auto 0 0; width: 5px; background: var(--akcent, var(--slate-400)); }
  .k-sprzedaze { --akcent: var(--slate-700); }
  .k-roczna { --akcent: var(--blue-600); }
  .k-mies { --akcent: var(--sky-400); }
  .k-prowizja { --akcent: var(--green-600); background: linear-gradient(180deg, #f0fdf4 0%, #fff 70%); }
  .et { font-size: .74rem; font-weight: 800; color: var(--slate-600); margin: 0; text-transform: uppercase; letter-spacing: .05em; }
  .liczba { font-size: 1.75rem; font-weight: 800; color: var(--slate-900); margin: .3rem 0 .2rem; font-variant-numeric: tabular-nums; letter-spacing: -.01em; }
  .pod { margin: 0; font-size: .82rem; color: var(--slate-600); }
  .uwaga-mala { margin: .4rem 0 0; font-size: .78rem; font-weight: 600; color: #92400e; }

  .blok { padding: 1.1rem 1.35rem 1.25rem; margin-bottom: 1.1rem; }
  h2 { font-size: 1.02rem; margin: 0 0 .7rem; }
  .przewijanie { overflow-x: auto; }
  table { width: 100%; border-collapse: collapse; font-size: .9rem; }
  th, td { text-align: left; padding: .55rem .6rem; border-bottom: 1px solid var(--slate-200); }
  thead th { font-size: .72rem; color: var(--slate-600); font-weight: 700; border-bottom: 2px solid var(--slate-300); }
  tbody tr:last-child th, tbody tr:last-child td { border-bottom: 0; }
  tbody tr:hover { background: var(--slate-50); }
  td, .liczb { font-variant-numeric: tabular-nums; }
  .liczb { text-align: right; white-space: nowrap; }
  tbody th { font-weight: 600; font-size: .9rem; text-transform: none; letter-spacing: 0; color: var(--slate-800); white-space: nowrap; }
  .pasek { display: block; height: 4px; margin-top: .35rem; background: var(--slate-100); border-radius: 4px; max-width: 12rem; }
  .pasek span { display: block; height: 100%; background: var(--blue-600); border-radius: 4px; }
  tfoot th, tfoot td { border-top: 2px solid var(--slate-300); border-bottom: 0; font-weight: 700; }
  .pod-wiersz th { font-weight: 400; padding-left: 1.6rem; color: var(--slate-700); }
  .pod-wiersz th, .pod-wiersz td { font-size: .84rem; }
  .wciecie { color: var(--slate-500); }
  .przypis { margin: .7rem 0 0; font-size: .8rem; max-width: 52rem; }
  .wstep-stron, .pusto-stron { margin: 0 0 .6rem; font-size: .85rem; }
  .strony tbody + tbody tr:first-child th, .strony tbody + tbody tr:first-child td { border-top: 2px solid var(--slate-300); }
  .strony tbody tr:last-child th, .strony tbody tr:last-child td { border-bottom: 1px solid var(--slate-200); }
  .rodzaj-stron th, .rodzaj-stron td { font-weight: 700; }
  /* Ścieżka ma do 151 znaków: łamie się w komórce zamiast rozpychać tabelę. */
  .strona th { white-space: normal; overflow-wrap: anywhere; min-width: 12rem; }
  .uzupelnij { border-color: var(--amber-500); }
  .uzupelnij ul { margin: .5rem 0 0; padding-left: 1.1rem; }
  .pusto { text-align: center; margin: 1.5rem 0; }
  a { color: var(--blue-700); }
  @media (max-width: 40rem) {
    .liczba { font-size: 1.45rem; }
  }
</style>
