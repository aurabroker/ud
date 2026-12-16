/**
 * ikony.mjs — odtwarza ikony rastrowe i kartę pod starym adresem:
 *
 *   cd apps/portal && node scripts/ikony.mjs
 *
 *   public/favicon.ico         16, 32 i 48 px (PNG w kontenerze ICO)
 *   public/favicon.png         32 px
 *   public/apple-touch-icon.png  180 px, białe tło (iOS czerni przezroczystość)
 *   public/og-image.png        og-domyslny.jpg jako PNG, 1200 × 630
 *
 * Źródła: public/favicon.svg i public/og-domyslny.jpg. Nie poprawiaj wyników
 * ręcznie — zmieniasz źródło i uruchamiasz skrypt jeszcze raz (po
 * `node scripts/og-domyslny.mjs` także ten).
 *
 * Dlaczego to w ogóle jest (16.12.2026): Facebook przy wklejeniu linku pytał
 * o /favicon.ico, /favicon.png i /apple-touch-icon.png, a portal miał tylko
 * ikonę SVG — każde z tych pytań kończyło się 404. Gorzej z /og-image.png:
 * tak nazywał się obrazek podglądu STAREGO serwisu (og:image strony
 * głównej do 14.10.2026). Facebook trzyma kartę strony głównej w pamięci
 * i codziennie pobierał ten adres (4–8 razy na dzień), dostawał 404,
 * a zamiast zdjęcia pokazywał ikonę zastępczą. Plik pod starym adresem
 * naprawia też podgląd w starych postach — bez czekania, aż Facebook sam
 * odświeży kartę. Nazwy og-image.png nie usuwaj.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const PUBLIC = join(dirname(fileURLToPath(import.meta.url)), '..', 'public');
const svg = readFileSync(join(PUBLIC, 'favicon.svg'));

/** Znak wpisany w kwadrat `bok` × `bok`, z marginesem; tło przezroczyste albo pełne. */
async function znak(bok, { margines = 0, tlo = null } = {}) {
  const wnetrze = Math.round(bok * (1 - 2 * margines));
  const przezroczyste = { r: 255, g: 255, b: 255, alpha: 0 };
  const rysunek = await sharp(svg, { density: 1200 })
    .resize(wnetrze, wnetrze, { fit: 'contain', background: przezroczyste })
    .png()
    .toBuffer();
  const zlozony = await sharp({
    create: { width: bok, height: bok, channels: 4, background: tlo ?? przezroczyste },
  }).composite([{ input: rysunek, gravity: 'center' }]).png().toBuffer();
  // sharp spłaszcza PRZED nałożeniem warstw, więc pełne tło dopiero na gotowym obrazku.
  const obraz = tlo ? sharp(zlozony).flatten({ background: tlo }).removeAlpha() : sharp(zlozony);
  return obraz.png({ compressionLevel: 9 }).toBuffer();
}

/** Kontener ICO z obrazkami PNG (obsługują go przeglądarki od Windows Vista). */
function ico(obrazy) {
  const naglowek = Buffer.alloc(6);
  naglowek.writeUInt16LE(0, 0);
  naglowek.writeUInt16LE(1, 2);
  naglowek.writeUInt16LE(obrazy.length, 4);
  const wpisy = [];
  let przesuniecie = 6 + 16 * obrazy.length;
  for (const { bok, dane } of obrazy) {
    const wpis = Buffer.alloc(16);
    wpis.writeUInt8(bok >= 256 ? 0 : bok, 0);
    wpis.writeUInt8(bok >= 256 ? 0 : bok, 1);
    wpis.writeUInt8(0, 2);
    wpis.writeUInt8(0, 3);
    wpis.writeUInt16LE(1, 4);
    wpis.writeUInt16LE(32, 6);
    wpis.writeUInt32LE(dane.length, 8);
    wpis.writeUInt32LE(przesuniecie, 12);
    przesuniecie += dane.length;
    wpisy.push(wpis);
  }
  return Buffer.concat([naglowek, ...wpisy, ...obrazy.map((o) => o.dane)]);
}

const ikonaIco = ico(await Promise.all([16, 32, 48].map(async (bok) => ({ bok, dane: await znak(bok) }))));
writeFileSync(join(PUBLIC, 'favicon.ico'), ikonaIco);
writeFileSync(join(PUBLIC, 'favicon.png'), await znak(32));
writeFileSync(
  join(PUBLIC, 'apple-touch-icon.png'),
  await znak(180, { margines: 0.14, tlo: { r: 255, g: 255, b: 255, alpha: 1 } }),
);

// Bez kanału alfa i z paletą nie da się: gradient tła pokazałby pasy.
const karta = await sharp(join(PUBLIC, 'og-domyslny.jpg'))
  .png({ compressionLevel: 9, adaptiveFiltering: true })
  .toBuffer();
writeFileSync(join(PUBLIC, 'og-image.png'), karta);

for (const plik of ['favicon.ico', 'favicon.png', 'apple-touch-icon.png', 'og-image.png']) {
  console.log(`${plik}: ${readFileSync(join(PUBLIC, plik)).length} B`);
}
