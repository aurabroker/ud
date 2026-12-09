/**
 * Jednorazowy klaster Postgresa do testów SQL (tablica leadów).
 *
 * Stawia pusty klaster w katalogu tymczasowym, ładuje atrapę środowiska
 * Supabase (supabase/tests/stub.sql) i migracje, które tablicę tworzą (szkice +
 * leady), a po testach go kasuje. Binaria muszą być w systemie (initdb, pg_ctl,
 * psql) — gdy ich nie ma, rzuca błąd: pominięty test to nie jest zielony test.
 * Jako root uruchamia je przez `runuser -u postgres`, bo Postgres nie wstaje
 * jako root.
 *
 * Zmienna LEADY_MIGRACJA podmienia plik migracji tablicy leadów (testy
 * mutacyjne: pogorszona migracja musi dać czerwony wynik), a ZRODLA_MIGRACJA —
 * NAJNOWSZĄ definicję statystyk według źródła (…_statystyki_zrodla_strony.sql,
 * etap 1b; wcześniejsza 20261120110000 ładuje się przed nią zawsze).
 *
 * Migracje, które po zastosowaniu przez MCP dostają wersję z bazy (plik jest
 * wtedy przemianowywany), szukamy po KOŃCÓWCE nazwy — `migracja('nazwa')`.
 */
import { spawn, spawnSync } from 'node:child_process';
import { chownSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const korzen = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
export const wczytaj = (sciezka) => readFileSync(join(korzen, sciezka), 'utf8');

/**
 * Ścieżka migracji `supabase/migrations/<wersja>_<nazwa>.sql` po samej nazwie —
 * numer wersji zmienia się, gdy plik dostaje wersję nadaną przez bazę. Dokładnie
 * jeden plik, inaczej błąd (dwie wersje tej samej migracji to pomyłka).
 * @param {string} nazwa
 */
export function migracja(nazwa) {
  const pliki = readdirSync(join(korzen, 'supabase/migrations')).filter((p) => p.endsWith(`_${nazwa}.sql`));
  if (pliki.length !== 1) {
    throw new Error(`Migracja „${nazwa}": oczekiwany jeden plik supabase/migrations/*_${nazwa}.sql, jest ${pliki.length}.`);
  }
  return `supabase/migrations/${pliki[0]}`;
}

function znajdzBinaria() {
  const kandydaci = [];
  const pg = spawnSync('pg_config', ['--bindir'], { encoding: 'utf8' });
  if (pg.status === 0) kandydaci.push(pg.stdout.trim());
  const lib = '/usr/lib/postgresql';
  if (existsSync(lib)) {
    for (const v of readdirSync(lib).sort((a, b) => Number(b) - Number(a))) kandydaci.push(join(lib, v, 'bin'));
  }
  return kandydaci.find((k) => existsSync(join(k, 'initdb')) && existsSync(join(k, 'psql')));
}

/**
 * @param {{ dodatkowe?: string[] }} [opcje] dodatkowy SQL ładowany po migracjach
 *   (pomocnicze testów, fixture)
 */
export async function uruchomKlaster(opcje = {}) {
  const bin = znajdzBinaria();
  if (!bin) {
    throw new Error(
      'Nie znaleziono Postgresa (initdb/pg_ctl/psql). Test SQL nie został wykonany — to NIE jest wynik zielony.',
    );
  }

  const jakoRoot = typeof process.getuid === 'function' && process.getuid() === 0;
  const opakuj = (polecenie, argumenty) =>
    jakoRoot ? ['runuser', ['-u', 'postgres', '--', polecenie, ...argumenty]] : [polecenie, argumenty];

  const katalog = mkdtempSync(join(tmpdir(), 'ud-leady-sql-'));
  if (jakoRoot) {
    chownSync(
      katalog,
      Number(spawnSync('id', ['-u', 'postgres'], { encoding: 'utf8' }).stdout),
      Number(spawnSync('id', ['-g', 'postgres'], { encoding: 'utf8' }).stdout),
    );
  }
  const dane = join(katalog, 'dane');
  const port = String(20000 + Math.floor(Math.random() * 20000));

  const uruchom = (polecenie, argumenty, wejscie) => {
    const [cmd, args] = opakuj(polecenie, argumenty);
    return spawnSync(cmd, args, { encoding: 'utf8', input: wejscie, maxBuffer: 64 * 1024 * 1024 });
  };
  const psqlArgs = ['-h', katalog, '-p', port, '-U', 'postgres', '-d', 'postgres', '-X', '-q', '-v', 'ON_ERROR_STOP=1', '-At'];
  const psql = (sql) => uruchom(join(bin, 'psql'), psqlArgs, sql);

  /** Sesja psql w tle: obietnica z wyjściem i czasem trwania (do testów blokad). */
  const sesja = (sql, opoznienieMs = 0) =>
    new Promise((rozwiaz) => {
      setTimeout(() => {
        const [cmd, args] = opakuj(join(bin, 'psql'), psqlArgs);
        const start = Date.now();
        const dziecko = spawn(cmd, args);
        let out = '';
        let err = '';
        dziecko.stdout.on('data', (d) => (out += d));
        dziecko.stderr.on('data', (d) => (err += d));
        dziecko.on('close', (kod) => rozwiaz({ kod, out: out.trim(), err, ms: Date.now() - start }));
        dziecko.stdin.end(sql);
      }, opoznienieMs);
    });

  const stop = () => {
    uruchom(join(bin, 'pg_ctl'), ['-D', dane, '-m', 'immediate', 'stop']);
    rmSync(katalog, { recursive: true, force: true });
  };

  try {
    let r = uruchom(join(bin, 'initdb'), ['-D', dane, '-U', 'postgres', '-A', 'trust', '--no-sync', '-E', 'UTF8', '--locale=C.UTF-8']);
    if (r.status !== 0) throw new Error('initdb: ' + r.stderr);
    r = uruchom(join(bin, 'pg_ctl'), [
      '-D', dane, '-l', join(katalog, 'log'), '-w',
      '-o', `-k ${katalog} -p ${port} -c listen_addresses= -c fsync=off -c synchronous_commit=off`, 'start',
    ]);
    if (r.status !== 0) throw new Error('pg_ctl start: ' + r.stderr);

    // Migracja leadów leży w kilku plikach (część 1 przez MCP, kolejne przez SQL
    // Editor — patrz supabase/migrations/README.md); kolejność = wersja w nazwie.
    const migracjaLeadow = process.env.LEADY_MIGRACJA
      ? readFileSync(resolve(process.env.LEADY_MIGRACJA), 'utf8')
      : readdirSync(join(korzen, 'supabase/migrations'))
          .filter((p) => /_leady_kanban_\d+_[a-z_]+\.sql$/.test(p))
          .sort()
          .map((p) => wczytaj(`supabase/migrations/${p}`))
          .join('\n');
    const kroki = [
      ['stub', wczytaj('supabase/tests/stub.sql')],
      ['migracja szkiców', wczytaj('supabase/migrations/20261001101112_wnioski_szkice.sql')],
      ['migracja leadów', migracjaLeadow],
      // Statystyki według źródła leada (panel v.0.80): sama funkcja nad tabelami
      // leadów i kartoteką klientów, bez nowych tabel.
      ['migracja statystyk źródeł', wczytaj('supabase/migrations/20261120110000_statystyki_zrodla.sql')],
      // Etap 1b (panel v.0.81): ta sama funkcja z odsyłaczem w grupach i tablicą
      // `strony`. ZRODLA_MIGRACJA podmienia ten plik (testy mutacyjne, jak
      // LEADY_MIGRACJA) — to on jest obowiązującą definicją.
      ['migracja statystyk źródeł — strony wejścia', process.env.ZRODLA_MIGRACJA
        ? readFileSync(resolve(process.env.ZRODLA_MIGRACJA), 'utf8')
        : wczytaj(migracja('statystyki_zrodla_strony'))],
      ...(opcje.dodatkowe ?? []).map((nazwa) => [nazwa, wczytaj(`supabase/tests/${nazwa}`)]),
    ];
    for (const [nazwa, sql] of kroki) {
      r = psql(sql);
      if (r.status !== 0) throw new Error(`${nazwa}:\n${r.stderr}`);
    }
  } catch (e) {
    stop();
    throw e;
  }

  return { psql, sesja, stop, katalog, port };
}
