import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { atender, DOMINIO_INTERNO } from '../supabase/functions/usuarios/nucleo.js';
import { DOMINIO_INTERNO as DO_SITE } from '../site/usuarios.js';
import { CDN_SUPABASE } from '../site/login.js';

// Dados FICTÍCIOS.
const SENHA = 'senha-ficticia-123';
const INTERNO = (u) => `${u}@${DOMINIO_INTERNO}`;
const falha = (codigo) => Object.assign(new Error('detalhe interno com segredo'), { codigo });

function servicosFalsos({ chamador = { data: [{ email: 'chefe@exemplo.com' }], error: null, status: 200 } } = {}) {
  const s = {
    feito: [], comPoderesUsado: 0, falhas: {}, autorizacoes: [],
    administradores: ['chefe@exemplo.com'], membros: [], contas: new Map(), carteiras: new Map(),
  };
  let n = 0;
  const passo = (nome, ...dados) => {
    s.feito.push([nome, ...dados]);
    if (s.falhas[nome]) throw s.falhas[nome];
  };
  s.lerAdministradores = async (autorizacao) => { s.autorizacoes.push(autorizacao); return chamador; };
  s.comPoderes = () => {
    s.comPoderesUsado += 1;
    return {
      async ehAdministrador(email) { return s.administradores.includes(email); },
      async ehMembro(email) { return s.membros.some((m) => m.email === email); },
      async criarConta(email, senha) {
        passo('criarConta', email);
        if (s.contas.has(email)) throw falha('ja_existe');
        s.contas.set(email, { id: `u${++n}`, senha });
        return `u${n}`;
      },
      async buscarConta(email) { return s.contas.get(email)?.id ?? null; },
      async trocarSenha(id, senha) { passo('trocarSenha', id); [...s.contas.values()].find((c) => c.id === id).senha = senha; },
      async apagarConta(id) { passo('apagarConta', id); for (const [k, v] of s.contas) if (v.id === id) s.contas.delete(k); },
      async criarCarteira(nome, metaBtc) { passo('criarCarteira', nome); const c = { id: `c${++n}`, nome, metaBtc }; s.carteiras.set(c.id, c); return c; },
      async incluirMembro(carteiraId, email) { passo('incluirMembro', carteiraId, email); s.membros.push({ carteiraId, email }); },
      async apagarCarteira(id) { passo('apagarCarteira', id); s.carteiras.delete(id); },
    };
  };
  return s;
}

async function chamar(s, corpo, { metodo = 'POST', autorizacao = 'Bearer token-ficticio', cru } = {}) {
  const cabecalhos = { 'content-type': 'application/json', ...(autorizacao && { authorization: autorizacao }) };
  const pedido = new Request('https://exemplo.invalid/usuarios', { method: metodo, headers: cabecalhos, body: metodo === 'POST' ? cru ?? JSON.stringify(corpo) : undefined });
  const r = await atender(pedido, s);
  const texto = await r.text();
  return { status: r.status, texto, corpo: texto ? JSON.parse(texto) : null, cabecalhos: r.headers };
}
const criar = (extra) => ({ acao: 'criar', nome: 'Pessoa Fictícia', usuario: 'maria', senha: SENHA, ...extra });
const redefinir = (extra) => ({ acao: 'redefinirSenha', usuario: 'maria', senha: 'outra-ficticia-456', ...extra });

test('OPTIONS responde ao CORS sem conferir nada', async () => {
  const s = servicosFalsos();
  const r = await chamar(s, null, { metodo: 'OPTIONS', autorizacao: null });
  assert.equal(r.status, 204);
  assert.equal(r.cabecalhos.get('access-control-allow-origin'), '*');
  assert.match(r.cabecalhos.get('access-control-allow-headers'), /authorization/i);
  assert.match(r.cabecalhos.get('access-control-allow-methods'), /POST/);
  assert.equal(s.autorizacoes.length, 0);
});

test('só POST', async () => {
  const s = servicosFalsos();
  for (const metodo of ['GET', 'PUT', 'DELETE']) assert.equal((await chamar(s, null, { metodo })).status, 405);
  assert.equal(s.comPoderesUsado, 0);
});

test('quem não é administrador não chega à chave de serviço', async () => {
  const casos = [
    [{}, null, 401],
    [{}, 'Basic abc', 401],
    [{ data: null, error: { code: 'PGRST301', message: 'jwt' }, status: 401 }, 'Bearer x', 401],
    [{ data: null, error: { code: '42501', message: 'denied' }, status: 403 }, 'Bearer x', 403],
    [{ data: null, error: { code: 'XX000', message: 'boom' }, status: 500 }, 'Bearer x', 500],
    [{ data: [], error: null, status: 200 }, 'Bearer x', 403],
    [{ data: null, error: null, status: 200 }, 'Bearer x', 403],
  ];
  for (const [chamador, autorizacao, status] of casos) {
    const s = servicosFalsos(autorizacao === 'Bearer x' ? { chamador } : {});
    for (const corpo of [criar(), redefinir()]) {
      const r = await chamar(s, corpo, { autorizacao });
      assert.equal(r.status, status);
      assert.ok(r.corpo.erro);
    }
    assert.equal(s.comPoderesUsado, 0);
  }
});

test('o cabeçalho do chamador é o usado para conferir', async () => {
  const s = servicosFalsos();
  await chamar(s, criar(), { autorizacao: 'Bearer abc.def.ghi' });
  assert.deepEqual(s.autorizacoes, ['Bearer abc.def.ghi']);
});

test('pedido malformado ou ação desconhecida', async () => {
  const s = servicosFalsos();
  assert.equal((await chamar(s, null, { cru: '{quebrado' })).status, 400);
  assert.equal((await chamar(s, null)).status, 400);
  assert.equal((await chamar(s, { acao: 'apagarTudo' })).status, 400);
  assert.equal(s.feito.length, 0);
});

test('criar usuário: conta, carteira e membro, sem devolver a senha', async () => {
  const s = servicosFalsos();
  const r = await chamar(s, criar({ usuario: ' Maria.Teste ', metaBtc: 0.5 }));
  assert.equal(r.status, 200);
  assert.deepEqual(r.corpo.carteira, { id: r.corpo.carteira.id, nome: 'Pessoa Fictícia', metaBtc: 0.5 });
  assert.deepEqual(s.feito.map((x) => x[0]), ['criarConta', 'criarCarteira', 'incluirMembro']);
  assert.equal(s.membros[0].email, INTERNO('maria.teste'));
  assert.equal(s.contas.get(INTERNO('maria.teste')).senha, SENHA);
  assert.ok(!r.texto.includes(SENHA));
});

test('e-mail sem senha: só carteira e membro (entra com Google)', async () => {
  const s = servicosFalsos();
  const r = await chamar(s, criar({ usuario: 'Nova@Exemplo.com', senha: '' }));
  assert.equal(r.status, 200);
  assert.deepEqual(s.feito.map((x) => x[0]), ['criarCarteira', 'incluirMembro']);
  assert.equal(s.membros[0].email, 'nova@exemplo.com');
});

test('validação antes de qualquer gravação', async () => {
  const s = servicosFalsos();
  const ruins = [
    { nome: ' ' }, { nome: 'x'.repeat(81) }, { nome: 5 },
    { usuario: 'ab' }, { usuario: 'a'.repeat(31) }, { usuario: 'com espaço' }, { usuario: 'josé' }, { usuario: 'a@b' }, { usuario: 'a b@c.com' }, { usuario: ['maria'] },
    { senha: '' }, { senha: undefined }, { senha: '1234567' }, { senha: 12345678 }, { senha: 'á'.repeat(40) }, { usuario: 'n@exemplo.com', senha: 'curta' },
    { usuario: INTERNO('maria'), senha: '' },
    { metaBtc: -1 }, { metaBtc: 0 }, { metaBtc: '1' },
  ];
  for (const extra of ruins) {
    const r = await chamar(s, criar(extra));
    assert.equal(r.status, 400, JSON.stringify(extra));
    assert.ok(r.corpo.erro);
  }
  assert.equal(s.feito.length, 0);
});

test('nunca cria nem redefine para endereço de administrador', async () => {
  const s = servicosFalsos();
  s.administradores.push(INTERNO('chefe2'));
  s.membros.push({ email: INTERNO('chefe2') });
  for (const corpo of [criar({ usuario: 'CHEFE@exemplo.com', senha: '' }), criar({ usuario: 'chefe2' }), redefinir({ usuario: 'chefe2' })]) {
    const r = await chamar(s, corpo);
    assert.equal(r.status, 403);
    assert.match(r.corpo.erro, /administrador/);
  }
  assert.equal(s.feito.length, 0);
});

test('usuário existente: nada é criado nem apagado', async () => {
  const s = servicosFalsos();
  await chamar(s, criar());
  s.feito.length = 0;
  const r = await chamar(s, criar());
  assert.deepEqual([r.status, r.corpo.erro], [409, 'Usuário já existe']);
  assert.deepEqual(s.feito.map((x) => x[0]), ['criarConta']);
  assert.equal(s.contas.size, 1);
});

test('envio em dobro ao mesmo tempo cria uma conta e uma carteira', async () => {
  const s = servicosFalsos();
  const r = await Promise.all([chamar(s, criar()), chamar(s, criar())]);
  assert.deepEqual(r.map((x) => x.status).sort(), [200, 409]);
  assert.deepEqual([s.contas.size, s.carteiras.size], [1, 1]);
});

test('sem resposta da carteira: desfaz a conta, mas não promete que nada ficou', async () => {
  const s = servicosFalsos();
  s.falhas.criarCarteira = falha();
  const r = await chamar(s, criar());
  assert.equal(r.status, 500);
  assert.match(r.corpo.erro, /carteira "Pessoa Fictícia".*pode ter sido criada.*painel do Supabase.*conta de acesso foi apagada/);
  assert.doesNotMatch(r.corpo.erro, /nada foi mantido/);
  assert.equal(s.contas.size, 0);
  assert.ok(!r.texto.includes('segredo'));
  // sem senha não há conta; e se apagar a conta falhar, isso também é dito
  const semSenha = await chamar(s, criar({ usuario: 'n@exemplo.com', senha: '' }));
  assert.match(semSenha.corpo.erro, /pode ter sido criada/);
  assert.doesNotMatch(semSenha.corpo.erro, /conta de acesso/);
  s.falhas.apagarConta = falha();
  assert.match((await chamar(s, criar())).corpo.erro, /pode ter sido criada.*sobrou a conta de acesso de maria\b/);
});

test('falha no membro desfaz carteira e conta', async () => {
  const s = servicosFalsos();
  s.falhas.incluirMembro = falha();
  const r = await chamar(s, criar());
  assert.equal(r.status, 500);
  assert.deepEqual([s.contas.size, s.carteiras.size], [0, 0]);
  // sem senha, não há conta a apagar
  s.feito.length = 0;
  await chamar(s, criar({ usuario: 'n@exemplo.com', senha: '' }));
  assert.deepEqual(s.feito.map((x) => x[0]), ['criarCarteira', 'incluirMembro', 'apagarCarteira']);
});

test('se a limpeza também falha, a resposta diz o que sobrou', async () => {
  const s = servicosFalsos();
  s.falhas = { incluirMembro: falha(), apagarCarteira: falha(), apagarConta: falha() };
  const r = await chamar(s, criar());
  assert.equal(r.status, 500);
  assert.match(r.corpo.erro, /sobrou.*carteira "Pessoa Fictícia".*conta de acesso de maria\b/);
  assert.ok(!r.texto.includes(DOMINIO_INTERNO) && !r.texto.includes(SENHA));
});

test('falha ao criar a conta não cria carteira', async () => {
  const s = servicosFalsos();
  s.falhas.criarConta = falha('senha_fraca');
  assert.match((await chamar(s, criar())).corpo.erro, /Senha fraca/);
  s.falhas.criarConta = falha();
  const r = await chamar(s, criar());
  assert.equal(r.status, 500);
  assert.ok(!r.texto.includes('segredo'));
  assert.equal(s.carteiras.size, 0);
});

test('redefinir senha de um membro', async () => {
  const s = servicosFalsos();
  await chamar(s, criar());
  const r = await chamar(s, redefinir({ usuario: 'MARIA' }));
  assert.equal(r.status, 200);
  assert.equal(s.contas.get(INTERNO('maria')).senha, 'outra-ficticia-456');
  assert.ok(!r.texto.includes('outra-ficticia'));
});

test('redefinir nunca mexe em conta de e-mail (Google ou cadastro próprio)', async () => {
  const s = servicosFalsos();
  for (const email of ['google@exemplo.com', 'chefe@exemplo.com', 'a@cripto-scan.invalid.exemplo.com']) {
    s.contas.set(email, { id: 'u9', senha: 'original' });
    s.membros.push({ email });
    const r = await chamar(s, redefinir({ usuario: email }));
    assert.equal(r.status, 403, email);
    assert.match(r.corpo.erro, /sem e-mail.*Google/);
    assert.equal(s.contas.get(email).senha, 'original');
  }
  assert.equal(s.feito.length, 0);
});

test('e-mail não recebe senha: nada é criado', async () => {
  const s = servicosFalsos();
  for (const senha of [SENHA, 'curta', 12345678, false]) {
    const r = await chamar(s, criar({ usuario: 'nova@exemplo.com', senha }));
    assert.equal(r.status, 400, String(senha));
    assert.match(r.corpo.erro, /Google/);
  }
  assert.equal(s.feito.length, 0);
});

test('redefinir só para membro com conta, com senha válida', async () => {
  const s = servicosFalsos();
  s.contas.set(INTERNO('solto'), { id: 'u9', senha: 'x' });
  s.membros.push({ email: INTERNO('semconta') });
  assert.equal((await chamar(s, redefinir({ usuario: 'solto' }))).status, 404);
  assert.equal((await chamar(s, redefinir({ usuario: 'semconta' }))).status, 404);
  assert.equal((await chamar(s, redefinir({ usuario: 'solto', senha: 'curta' }))).status, 400);
  assert.equal((await chamar(s, redefinir({ usuario: 'solto', senha: undefined }))).status, 400);
  assert.equal(s.feito.length, 0);
});

test('erro inesperado vira 500 sem detalhes', async () => {
  const s = servicosFalsos();
  s.lerAdministradores = async () => { throw new Error('chave secreta no texto'); };
  const r = await chamar(s, criar());
  assert.equal(r.status, 500);
  assert.ok(!r.texto.includes('secreta'));
});

test('site e função usam o mesmo domínio interno e a mesma versão do supabase-js', () => {
  assert.equal(DOMINIO_INTERNO, DO_SITE);
  const versao = CDN_SUPABASE.match(/supabase-js@([\d.]+)/)[1];
  const usadas = [...readFileSync(new URL('../supabase/functions/usuarios/index.ts', import.meta.url), 'utf8').matchAll(/npm:@supabase\/supabase-js@([^/'"]+)/g)].map((m) => m[1]);
  assert.ok(usadas.length >= 1);
  assert.deepEqual([...new Set(usadas)], [versao]);
});
