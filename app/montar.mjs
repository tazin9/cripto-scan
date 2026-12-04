// Gera app-gerado/: os arquivos de app/ (sem testes nem ferramentas) com o motor real no lugar do engine.js.
// Com app/config.js o site usa o Supabase; sem ele, a demonstração.
import { copyFileSync, existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const caminho = (relativo) => fileURLToPath(new URL(relativo, import.meta.url));
const destino = caminho('../app-gerado/');

const FERRAMENTAS = ['montar.mjs', 'servir.mjs'];

rmSync(destino, { recursive: true, force: true });
mkdirSync(destino, { recursive: true });

for (const item of readdirSync(caminho('./'), { withFileTypes: true })) {
  if (!item.isFile() || item.name.endsWith('.test.mjs') || FERRAMENTAS.includes(item.name)) continue;
  copyFileSync(caminho(`./${item.name}`), `${destino}${item.name}`);
}
copyFileSync(caminho('../dashboard/engine.js'), `${destino}engine.js`);
// Um config.js vazio evita o erro de "arquivo não encontrado" no console da demonstração.
const real = existsSync(caminho('./config.js'));
if (!real) writeFileSync(`${destino}config.js`, ["export const SUPABASE_URL = '';", "export const SUPABASE_PUBLISHABLE_KEY = '';", ''].join('\n'));

console.log(`Gerado em ${destino} (${real ? 'com config.js: Supabase' : 'sem config.js: demonstração'})`);
