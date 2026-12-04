import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { caminhoDoPedido, criarServidor } from '../scripts/servir.mjs';

const raiz = resolve(tmpdir(), 'raiz');

test('caminhos dentro da pasta', () => {
  assert.equal(caminhoDoPedido('/', raiz), join(raiz, 'index.html'));
  assert.equal(caminhoDoPedido('/app.js?v=1', raiz), join(raiz, 'app.js'));
  assert.equal(caminhoDoPedido('/?code=abc', raiz), join(raiz, 'index.html'));
});

test('nada sai da pasta', () => {
  const ruins = ['/../segredo', '/..%2fsegredo', '/%2e%2e/%2e%2e/segredo', '/..%5csegredo', '/a/..%2f..%2fsegredo', '/%00', '/%zz', '//servidor/x', '/C:%5cWindows'];
  for (const url of ruins) {
    const caminho = caminhoDoPedido(url, raiz);
    assert.ok(caminho === null || caminho.startsWith(raiz + sep), `${url} -> ${caminho}`);
  }
  assert.equal(caminhoDoPedido('/..%2fsegredo', raiz), null);
  assert.equal(caminhoDoPedido('/%zz', raiz), null);
});

test('serve arquivos com o tipo certo e recusa o resto', async (t) => {
  const base = mkdtempSync(join(tmpdir(), 'servir-'));
  const pasta = join(base, 'site');
  mkdirSync(pasta);
  writeFileSync(join(pasta, 'index.html'), '<p>oi');
  writeFileSync(join(pasta, 'app.js'), 'export default 1');
  writeFileSync(join(base, 'segredo.txt'), 'não');
  const servidor = criarServidor(pasta);
  await new Promise((ok) => servidor.listen(0, '127.0.0.1', ok));
  t.after(() => { servidor.close(); rmSync(base, { recursive: true, force: true }); });
  // request cru: o fetch normalizaria o ".." antes de mandar
  const pedir = (path, method = 'GET') => new Promise((ok, nao) => {
    request({ host: '127.0.0.1', port: servidor.address().port, path, method }, (res) => {
      let corpo = '';
      res.on('data', (d) => { corpo += d; });
      res.on('end', () => ok({ status: res.statusCode, tipo: res.headers['content-type'], corpo }));
    }).on('error', nao).end();
  });
  assert.deepEqual(await pedir('/'), { status: 200, tipo: 'text/html; charset=utf-8', corpo: '<p>oi' });
  assert.equal((await pedir('/app.js')).tipo, 'text/javascript; charset=utf-8');
  assert.equal((await pedir('/nada.js')).status, 404);
  assert.equal((await pedir('/nada.js', 'HEAD')).status, 404);
  assert.equal((await pedir('/app.js', 'HEAD')).status, 200);
  mkdirSync(join(pasta, 'config.js'));
  assert.equal((await pedir('/config.js', 'HEAD')).status, 404);
  for (const path of ['/../segredo.txt', '/..%2fsegredo.txt', '/..%5csegredo.txt']) {
    const r = await pedir(path);
    assert.notEqual(r.status, 200, path);
    assert.ok(!r.corpo.includes('não'), path);
  }
  assert.equal((await pedir('/', 'POST')).status, 405);
});
