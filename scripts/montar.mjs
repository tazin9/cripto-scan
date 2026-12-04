// Gera site-gerado/: os arquivos de site/ prontos para publicar (sem testes nem ferramentas).
// Com site/config.js o site usa o Supabase; sem ele, a demonstração.
import { copyFileSync, existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const caminho = (relativo) => fileURLToPath(new URL(relativo, import.meta.url));
const origem = caminho('../site/');
const destino = caminho('../site-gerado/');

rmSync(destino, { recursive: true, force: true });
mkdirSync(destino, { recursive: true });

for (const item of readdirSync(origem, { withFileTypes: true })) {
  if (item.isFile()) copyFileSync(`${origem}${item.name}`, `${destino}${item.name}`);
}
// Um config.js vazio evita o erro de "arquivo não encontrado" no console da demonstração.
const real = existsSync(`${origem}config.js`);
if (!real) writeFileSync(`${destino}config.js`, ["export const SUPABASE_URL = '';", "export const SUPABASE_PUBLISHABLE_KEY = '';", ''].join('\n'));

console.log(`Gerado em ${destino} (${real ? 'com config.js: Supabase' : 'sem config.js: demonstração'})`);
