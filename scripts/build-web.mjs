// Web dosyalarını www/ klasörüne kopyalar, yerel BLE köprüsünü paketler.
import { cpSync, rmSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { build, transformSync } from 'esbuild';

rmSync('www', { recursive: true, force: true });
mkdirSync('www/js', { recursive: true });
for (const d of ['css', 'icons']) cpSync(d, `www/${d}`, { recursive: true });
// Eski Android WebView'ler (Chrome 69+) de çalıştırabilsin diye yeni sözdizimi (?. ?? vb.) dönüştürülür
for (const f of ['js/util.js', 'js/links.js', 'js/sim.js', 'js/grid.js', 'js/map.js', 'js/widgets.js', 'js/pet.js', 'js/voice.js', 'js/app.js']) {
  writeFileSync(`www/${f}`, transformSync(readFileSync(f, 'utf8'), { target: 'chrome69', loader: 'js' }).code);
}

await build({
  entryPoints: ['native/ble-entry.js'],
  bundle: true, format: 'iife', minify: true, target: 'chrome69',
  outfile: 'www/js/native-ble.js',
});

let html = readFileSync('index.html', 'utf8');
const tag = '<script src="js/links.js"></script>';
if (!html.includes(tag)) throw new Error('index.html içinde links.js etiketi bulunamadı');
html = html.replace(tag, '<script src="js/native-ble.js"></script>\n  ' + tag);
html = html.replace(/<link rel="manifest"[^>]*>\n?/, '');
writeFileSync('www/index.html', html);
console.log('www/ hazır');
