// Gera app-gerado/: os arquivos de app/ (sem testes) com o motor real no lugar do engine.js.
import { copyFileSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const caminho = (relativo) => fileURLToPath(new URL(relativo, import.meta.url));
const destino = caminho('../app-gerado/');

rmSync(destino, { recursive: true, force: true });
mkdirSync(destino, { recursive: true });

for (const item of readdirSync(caminho('./'), { withFileTypes: true })) {
  if (!item.isFile() || item.name.endsWith('.test.mjs') || item.name === 'montar.mjs') continue;
  copyFileSync(caminho(`./${item.name}`), `${destino}${item.name}`);
}
copyFileSync(caminho('../dashboard/engine.js'), `${destino}engine.js`);

console.log(`Gerado em ${destino}`);
