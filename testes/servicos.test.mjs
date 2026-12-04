import test from 'node:test';
import assert from 'node:assert/strict';
import { criarServicos, lerChave } from '../supabase/functions/usuarios/servicos.js';

// Dados e chaves FICTÍCIOS.
function montar(respostas = {}) {
  const clientes = [];
  const chamadas = [];
  const responder = (nome, ...dados) => {
    chamadas.push([nome, ...dados]);
    const r = respostas[nome];
    return typeof r === 'function' ? r(...dados) : r ?? { data: [], error: null, status: 200 };
  };
  const createClient = (url, chave, opcoes) => {
    clientes.push({ url, chave, opcoes });
    return {
      from(tabela) {
        const q = [];
        const b = new Proxy({}, {
          get: (_, m) => (m === 'then'
            ? (ok, nao) => Promise.resolve(responder(tabela, q)).then(ok, nao)
            : (...a) => { q.push([m, ...a]); return b; }),
        });
        return b;
      },
      auth: {
        admin: {
          createUser: async (a) => responder('createUser', a),
          listUsers: async (a) => responder('listUsers', a),
          updateUserById: async (id, a) => responder('updateUserById', id, a),
          deleteUser: async (id) => responder('deleteUser', id),
        },
      },
    };
  };
  const servicos = criarServicos({ createClient, url: 'https://x.supabase.co', chavePublica: 'publica', chaveSecreta: 'secreta' });
  return { servicos, clientes, chamadas };
}

test('conferir o chamador usa a chave pública com o cabeçalho dele, nunca a secreta', async () => {
  const { servicos, clientes } = montar();
  const r = await servicos.lerAdministradores('Bearer t');
  assert.deepEqual(r.data, []);
  assert.equal(clientes.length, 1);
  assert.equal(clientes[0].chave, 'publica');
  assert.equal(clientes[0].opcoes.global.headers.Authorization, 'Bearer t');
  assert.equal(clientes[0].opcoes.auth.persistSession, false);
});

test('com poderes usa a chave secreta e cria a conta já confirmada', async () => {
  const { servicos, clientes, chamadas } = montar({ createUser: { data: { user: { id: 'u1' } }, error: null } });
  assert.equal(await servicos.comPoderes().criarConta('a@exemplo.com', 'ficticia-123'), 'u1');
  assert.equal(clientes[0].chave, 'secreta');
  assert.deepEqual(chamadas[0], ['createUser', { email: 'a@exemplo.com', password: 'ficticia-123', email_confirm: true }]);
});

test('erros do Auth viram códigos, sem o texto original', async () => {
  for (const [erro, codigo] of [
    [{ code: 'email_exists' }, 'ja_existe'],
    [{ code: 'user_already_exists' }, 'ja_existe'],
    [{ message: 'A user with this email address has already been registered' }, 'ja_existe'],
    [{ code: 'weak_password' }, 'senha_fraca'],
    [{ code: 'email_address_invalid' }, 'endereco_invalido'],
    [{ code: 'unexpected', message: 'segredo' }, undefined],
  ]) {
    const { servicos } = montar({ createUser: { data: { user: null }, error: erro } });
    await assert.rejects(servicos.comPoderes().criarConta('a@exemplo.com', 'ficticia-123'), (e) => e.codigo === codigo && !e.message.includes('segredo'));
  }
});

test('buscar conta percorre as páginas', async () => {
  const paginas = [[{ id: 'u1', email: 'x@exemplo.com' }], [{ id: 'u2', email: 'Alvo@exemplo.com' }], []];
  const { servicos } = montar({ listUsers: ({ page }) => ({ data: { users: paginas[page - 1] ?? [] }, error: null }) });
  assert.equal(await servicos.comPoderes().buscarConta('alvo@exemplo.com'), 'u2');
  assert.equal(await servicos.comPoderes().buscarConta('nao@exemplo.com'), null);
});

test('apagar carteira que não apaga nada é falha', async () => {
  const { servicos } = montar({ carteiras: { data: [], error: null } });
  await assert.rejects(servicos.comPoderes().apagarCarteira('c1'));
});

test('carteira volta no formato do site', async () => {
  const { servicos, chamadas } = montar({ carteiras: { data: { id: 'c1', nome: 'F', meta_btc: '0.5' }, error: null } });
  assert.deepEqual(await servicos.comPoderes().criarCarteira('F', 0.5), { id: 'c1', nome: 'F', metaBtc: 0.5 });
  assert.deepEqual(chamadas[0][1][0], ['insert', { nome: 'F', meta_btc: 0.5 }]);
});

test('chave: o dicionário novo, senão a antiga', () => {
  assert.equal(lerChave('{"default":"nova"}', 'antiga'), 'nova');
  for (const dicionario of [undefined, '', '{quebrado', '{}']) assert.equal(lerChave(dicionario, 'antiga'), 'antiga');
  assert.throws(() => lerChave(undefined, undefined), /chave/);
});
