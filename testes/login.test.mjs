import test from 'node:test';
import assert from 'node:assert/strict';
import { modoDaConfig, carregarModo, enderecoDeVolta, mensagemDeLogin, reagirASessao, retornoComFalha, CDN_SUPABASE } from '../site/login.js';

test('sem configuração, ou vazia, é demonstração', () => {
  for (const config of [null, {}, { SUPABASE_URL: '', SUPABASE_PUBLISHABLE_KEY: '' }]) assert.equal(modoDaConfig(config), null);
});

test('configuração completa liga o modo real; pela metade é erro, não demonstração', () => {
  const config = { SUPABASE_URL: ' https://x.supabase.co ', SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_ficticia' };
  assert.deepEqual(modoDaConfig(config), { url: 'https://x.supabase.co', chave: 'sb_publishable_ficticia' });
  assert.throws(() => modoDaConfig({ SUPABASE_URL: 'https://x.supabase.co' }), /config\.js/);
  assert.throws(() => modoDaConfig({ SUPABASE_PUBLISHABLE_KEY: 'k' }), /config\.js/);
});

test('chave secreta no config.js é recusada', () => {
  assert.throws(() => modoDaConfig({ SUPABASE_URL: 'https://x.supabase.co', SUPABASE_PUBLISHABLE_KEY: 'sb_secret_ficticia' }), /secreta/);
});

const COMPLETA = { SUPABASE_URL: 'https://x.supabase.co', SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_ficticia' };
const responde = (status) => async () => ({ status, ok: status >= 200 && status < 300 });
const lanca = (erro) => async () => { throw erro; };

test('config.js: só um 404 confirmado é demonstração', async () => {
  const pedidos = [];
  const buscar = async (url, opcoes) => { pedidos.push([String(url).endsWith('/config.js'), opcoes]); return responde(404)(); };
  assert.equal(await carregarModo({ buscar, importar: lanca(new Error('não devia importar')) }), null);
  assert.deepEqual(pedidos, [[true, { method: 'HEAD', cache: 'no-store' }]]);
});

test('config.js presente é lido', async () => {
  assert.deepEqual(await carregarModo({ buscar: responde(200), importar: async () => COMPLETA }),
    { url: COMPLETA.SUPABASE_URL, chave: COMPLETA.SUPABASE_PUBLISHABLE_KEY });
});

test('config.js quebrado ou que não carrega é erro, nunca demonstração', async () => {
  const casos = [
    { buscar: responde(200), importar: lanca(new SyntaxError('x')) },
    { buscar: responde(200), importar: lanca(new TypeError('Failed to fetch dynamically imported module')) },
    { buscar: responde(200), importar: lanca(new ReferenceError('y')) },
    { buscar: responde(500), importar: async () => COMPLETA },
    { buscar: responde(403), importar: async () => COMPLETA },
    { buscar: lanca(new TypeError('Failed to fetch')), importar: async () => COMPLETA },
  ];
  for (const caso of casos) await assert.rejects(carregarModo(caso), /config\.js/);
});

test('volta do Google: a página atual, sem consulta nem âncora', () => {
  const local = new URL('http://localhost:8765/index.html?code=abc#x=1');
  assert.equal(enderecoDeVolta(local), 'http://localhost:8765/index.html');
});

test('retorno do Google com erro ou código é reconhecido', () => {
  assert.equal(retornoComFalha(new URL('http://localhost:8765/?error=access_denied')), true);
  assert.equal(retornoComFalha(new URL('http://localhost:8765/#error_description=x')), true);
  assert.equal(retornoComFalha(new URL('http://localhost:8765/?code=abc')), false);
  assert.equal(retornoComFalha(new URL('http://localhost:8765/')), false);
});

test('mensagens de login em português, sem repetir o texto do servidor', () => {
  assert.equal(mensagemDeLogin({ code: 'invalid_credentials', message: 'Invalid login credentials' }), 'Usuário ou senha incorretos.');
  assert.match(mensagemDeLogin({ code: 'email_not_confirmed' }), /não confirmado/);
  assert.match(mensagemDeLogin({ status: 429 }), /Muitas tentativas/);
  assert.match(mensagemDeLogin(new TypeError('Failed to fetch')), /Sem conexão/);
  assert.match(mensagemDeLogin({ name: 'AuthRetryableFetchError', message: '{}', status: 0 }), /Sem conexão/);
  assert.equal(mensagemDeLogin({ message: '<b>qualquer</b>' }), 'Não consegui entrar. Tente de novo.');
});

const fora = { atual: null, expirado: false };
const dentro = { atual: 'a@exemplo.com', expirado: false };
const vencido = { atual: 'a@exemplo.com', expirado: true };
const evento = (nome, email, extra) => ({ evento: nome, email, saindo: false, digitando: false, ...extra });

test('sessão: abrir a página', () => {
  assert.equal(reagirASessao(fora, evento('INITIAL_SESSION', null)), 'sair');
  assert.equal(reagirASessao(fora, evento('INITIAL_SESSION', 'a@exemplo.com')), 'entrar');
});

test('sessão: renovar ou voltar à aba não recarrega nada', () => {
  for (const nome of ['SIGNED_IN', 'TOKEN_REFRESHED', 'USER_UPDATED']) {
    assert.equal(reagirASessao(dentro, evento(nome, 'a@exemplo.com', { digitando: true })), 'nada');
  }
});

test('sessão: cair com o formulário preenchido não apaga o digitado', () => {
  assert.equal(reagirASessao(dentro, evento('SIGNED_OUT', null, { digitando: true })), 'expirar');
  assert.equal(reagirASessao(vencido, evento('SIGNED_OUT', null, { digitando: true })), 'nada');
  assert.equal(reagirASessao(vencido, evento('SIGNED_IN', 'a@exemplo.com')), 'retomar');
  assert.equal(reagirASessao(vencido, evento('SIGNED_IN', 'b@exemplo.com')), 'outraConta');
  assert.equal(reagirASessao(dentro, evento('SIGNED_IN', 'b@exemplo.com', { digitando: true })), 'outraConta');
});

test('sessão: sem nada digitado, ou saindo de propósito, vai para a tela de entrada', () => {
  assert.equal(reagirASessao(dentro, evento('SIGNED_OUT', null)), 'sair');
  assert.equal(reagirASessao(dentro, evento('SIGNED_OUT', null, { digitando: true, saindo: true })), 'sair');
  assert.equal(reagirASessao(vencido, evento('SIGNED_OUT', null, { saindo: true })), 'sair');
  assert.equal(reagirASessao(dentro, evento('SIGNED_IN', 'b@exemplo.com')), 'entrar');
});

test('supabase-js vem do CDN com versão exata', () => {
  assert.match(CDN_SUPABASE, /^https:\/\/cdn\.jsdelivr\.net\/npm\/@supabase\/supabase-js@\d+\.\d+\.\d+\/\+esm$/);
});
