// Servidor de arquivos para teste local: serve site-gerado/ (rode antes node scripts/montar.mjs). Não monta nada.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, isAbsolute, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const TIPOS = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.css': 'text/css; charset=utf-8',
};
const PORTA = 8765; // a origem cadastrada para a volta do Google

// URL do pedido -> arquivo dentro de 'raiz', ou null.
export function caminhoDoPedido(url, raiz) {
  let caminho;
  try {
    caminho = decodeURIComponent(String(url).split(/[?#]/)[0]);
  } catch {
    return null;
  }
  // Barra invertida, dois-pontos (unidade ou fluxo do Windows) e byte nulo não existem nos nossos arquivos.
  if (!caminho.startsWith('/') || /[\\:\0]/.test(caminho)) return null;
  const arquivo = resolve(raiz, `.${caminho.endsWith('/') ? `${caminho}index.html` : caminho}`);
  const dentro = relative(raiz, arquivo);
  return !dentro || dentro === '..' || dentro.startsWith(`..${sep}`) || isAbsolute(dentro) ? null : arquivo;
}

export function criarServidor(raiz) {
  return createServer(async (pedido, resposta) => {
    const responder = (status, corpo, tipo = 'text/plain; charset=utf-8') => {
      resposta.writeHead(status, { 'content-type': tipo, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
      resposta.end(pedido.method === 'HEAD' ? undefined : corpo);
    };
    if (pedido.method !== 'GET' && pedido.method !== 'HEAD') return responder(405, 'Método não aceito');
    const arquivo = caminhoDoPedido(pedido.url, raiz);
    if (!arquivo) return responder(400, 'Caminho inválido');
    try {
      responder(200, await readFile(arquivo), TIPOS[extname(arquivo)] ?? 'application/octet-stream');
    } catch (e) {
      // O site trata 404 do config.js como "demonstração": outras falhas não podem virar 404.
      if (['ENOENT', 'ENOTDIR', 'EISDIR'].includes(e.code)) responder(404, 'Não encontrado');
      else responder(500, 'Erro ao ler o arquivo');
    }
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  criarServidor(fileURLToPath(new URL('../site-gerado/', import.meta.url)))
    .listen(PORTA, '127.0.0.1', () => console.log(`Servindo site-gerado/ em http://localhost:${PORTA}`));
}
