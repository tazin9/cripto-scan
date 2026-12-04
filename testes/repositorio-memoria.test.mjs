import test from 'node:test';
import assert from 'node:assert/strict';
import { criarRepositorio, SEMENTE } from '../site/repositorio-memoria.js';
import { montarRegistro } from '../site/regras.js';

// Dados FICTÍCIOS de exemplo.
const compra = { moeda: 'btc', cotada: 'brl', quantidade: '0,002', preco: '310.000,00', total: '620,00', dataHora: '03/12/2026 10:00' };
function novo(numOrdem, carteiraId = 'demo-a') {
  const ctx = { carteiraId, temComprovante: false, agora: '2026-12-04T12:00:00', gerarId: () => 'x1' };
  return montarRegistro('compra', { ...compra, numOrdem }, ctx).registro;
}
function armazenamentoFalso() {
  const m = new Map();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)) };
}
const REPETIDO = { message: 'Nº da ordem já lançado' };
const ADMIN = { admin: true };

test('semente: duas carteiras, depósito e compra aprovada em demo-a', async () => {
  const repo = criarRepositorio();
  assert.deepEqual((await repo.carteiras()).map((c) => c.id), ['demo-a', 'demo-b']);
  const r = await repo.listar('demo-a');
  assert.deepEqual(r.map((x) => [x.tipo, x.par, x.lado, x.quantidade, x.total, x.dataHora.slice(0, 10), x.estado]), [
    ['Depósito', 'BRL', '', 1000, null, '2026-12-01', 'aprovada'],
    ['Trade', 'BTC/BRL', 'Compra', 0.001, 300, '2026-12-02', 'aprovada'],
  ]);
});

test('enviar atribui id único e não altera o registro recebido', async () => {
  const repo = criarRepositorio();
  const entrada = novo('A-1');
  const a = await repo.enviar(entrada);
  const b = await repo.enviar(novo('A-2'));
  const ids = (await repo.listar('demo-a')).map((r) => r.id);
  assert.equal(entrada.id, '');
  assert.ok(a.id && b.id);
  assert.equal(new Set(ids).size, 4);
});

test('número repetido é recusado', async () => {
  const repo = criarRepositorio();
  await repo.enviar(novo('A-1'));
  await assert.rejects(repo.enviar(novo('A-1')), REPETIDO);
  await assert.rejects(repo.enviar(novo(' A-1 ')), REPETIDO);
  assert.equal((await repo.listar('demo-a')).length, 3);
});

test('o mesmo número pode existir em outra carteira', async () => {
  const repo = criarRepositorio();
  await repo.enviar(novo('A-1'));
  await repo.enviar(novo('A-1', 'demo-b'));
  assert.equal((await repo.listar('demo-b')).length, 1);
});

test('número vazio é recusado no envio e na correção', async () => {
  const repo = criarRepositorio();
  await assert.rejects(repo.enviar({ ...novo('A-1'), numOrdem: '  ' }), /nº da ordem/i);
  const r = await repo.enviar(novo('A-1'));
  await assert.rejects(repo.corrigir(r.id, { numOrdem: '' }, ADMIN), /nº da ordem/i);
  await assert.rejects(repo.aprovar(r.id, { ...ADMIN, correcoes: { numOrdem: ' ' } }), /nº da ordem/i);
  assert.deepEqual((await repo.listar('demo-a')).at(-1), r);
});

test('número de uma recusada pode ser reenviado', async () => {
  const repo = criarRepositorio();
  const r = await repo.enviar(novo('A-1'));
  const recusado = await repo.recusar(r.id, 'ilegível', ADMIN);
  assert.deepEqual([recusado.estado, recusado.motivo], ['recusada', 'ilegível']);
  await repo.enviar(novo('A-1'));
  assert.equal((await repo.listar('demo-a')).length, 4);
  // A recusada não volta a ocupar um número já tomado, mas ainda aceita outras correções.
  await assert.rejects(repo.aprovar(r.id, ADMIN), REPETIDO);
  assert.equal((await repo.corrigir(r.id, { obs: 'ok' }, ADMIN)).obs, 'ok');
  const aprovado = await repo.aprovar(r.id, { ...ADMIN, correcoes: { numOrdem: 'A-9' } });
  assert.deepEqual([aprovado.numOrdem, aprovado.estado], ['A-9', 'aprovada']);
});

test('correção para número repetido é recusada e nada muda', async () => {
  const repo = criarRepositorio();
  await repo.enviar(novo('A-1'));
  const r = await repo.enviar(novo('A-2'));
  await assert.rejects(repo.corrigir(r.id, { numOrdem: 'A-1' }, ADMIN), REPETIDO);
  await assert.rejects(repo.aprovar(r.id, { ...ADMIN, correcoes: { numOrdem: 'A-1' } }), REPETIDO);
  assert.deepEqual((await repo.listar('demo-a')).at(-1), r);
  assert.equal((await repo.corrigir(r.id, { numOrdem: 'A-2', obs: 'mesmo número' }, ADMIN)).obs, 'mesmo número');
});

test('aprovar com correções é tudo ou nada', async () => {
  const repo = criarRepositorio();
  const r = await repo.enviar(novo('A-1'));
  await assert.rejects(repo.aprovar(r.id, { ...ADMIN, correcoes: { quantidade: null } }), /Preencha/);
  await assert.rejects(repo.aprovar(r.id, { admin: false, correcoes: { obs: 'x' } }), /administrador/);
  assert.deepEqual((await repo.listar('demo-a')).at(-1), r);
  const ok = await repo.aprovar(r.id, { ...ADMIN, correcoes: { obs: 'conferido' } });
  assert.deepEqual([ok.estado, ok.obs], ['aprovada', 'conferido']);
  assert.deepEqual((await repo.listar('demo-a')).at(-1), ok);
});

test('id desconhecido é recusado', async () => {
  const repo = criarRepositorio();
  await assert.rejects(repo.aprovar('nada', ADMIN), /não encontrado/);
});

test('listar demo-b não traz nada de demo-a', async () => {
  const repo = criarRepositorio();
  await repo.enviar(novo('A-1'));
  assert.equal((await repo.listar('demo-b')).length, 0);
});

test('o que sai do repositório e a semente não são alteráveis por fora', async () => {
  const repo = criarRepositorio();
  const enviado = await repo.enviar(novo('A-1'));
  enviado.obs = 'por fora';
  (await repo.listar('demo-a'))[0].quantidade = 999;
  (await repo.carteiras())[0].nome = 'por fora';
  const corrigido = await repo.corrigir(enviado.id, { conta: 'x' }, ADMIN);
  corrigido.conta = 'por fora';
  const r = await repo.listar('demo-a');
  assert.deepEqual([r[0].quantidade, r[2].obs, r[2].conta], [1000, '', 'x']);
  assert.notEqual((await repo.carteiras())[0].nome, 'por fora');
  assert.throws(() => { SEMENTE.registros[0].quantidade = 999; }, TypeError);
  assert.throws(() => { SEMENTE.carteiras.push({}); }, TypeError);
  assert.equal((await criarRepositorio().listar('demo-a')).length, 2);
});

test('semente própria é copiada', async () => {
  const semente = { carteiras: [{ id: 'c', nome: 'C', metaBtc: null }], registros: [{ ...novo('A-1', 'c'), id: 'r1' }] };
  const repo = criarRepositorio({ semente });
  semente.registros[0].obs = 'por fora';
  semente.carteiras[0].nome = 'por fora';
  assert.equal((await repo.listar('c'))[0].obs, '');
  assert.equal((await repo.carteiras())[0].nome, 'C');
  assert.notEqual((await repo.enviar(novo('A-2', 'c'))).id, 'r1');
});

test('dados voltam depois de recriar com o mesmo armazenamento', async () => {
  const armazenamento = armazenamentoFalso();
  const um = criarRepositorio({ armazenamento });
  const a = await um.enviar(novo('A-1'));
  await um.aprovar(a.id, ADMIN);
  const dois = criarRepositorio({ armazenamento });
  const r = await dois.listar('demo-a');
  assert.equal(r.length, 3);
  assert.equal(r.at(-1).estado, 'aprovada');
  await assert.rejects(dois.enviar(novo('A-1')), REPETIDO);
  assert.notEqual((await dois.enviar(novo('A-2'))).id, a.id);
});

test('armazenamento que lança erro não quebra', async () => {
  const falha = () => { throw new Error('bloqueado'); };
  const repo = criarRepositorio({ armazenamento: { getItem: falha, setItem: falha } });
  await repo.enviar(novo('A-1'));
  assert.equal((await repo.listar('demo-a')).length, 3);
});

test('conteúdo inválido no armazenamento volta para a semente', async () => {
  for (const lixo of ['{quebrado', 'null', '{"registros":1}', '{"carteiras":[],"registros":[null]}']) {
    const repo = criarRepositorio({ armazenamento: { getItem: () => lixo, setItem: () => {} } });
    assert.equal((await repo.listar('demo-a')).length, 2, lixo);
  }
});

// Lê normalmente; com 'cheio' ligado, gravar estoura a cota como o localStorage.
function armazenamentoComCota() {
  const falso = armazenamentoFalso();
  const a = {
    cheio: false,
    getItem: falso.getItem,
    setItem(k, v) {
      if (a.cheio) throw Object.assign(new Error('cota'), { name: 'QuotaExceededError' });
      falso.setItem(k, v);
    },
  };
  return a;
}
const SEM_ESPACO = { message: 'Sem espaço no navegador: não foi salvo. Tente enviar sem a imagem.' };

test('sem espaço, enviar falha e nada muda', async () => {
  const armazenamento = armazenamentoComCota();
  const repo = criarRepositorio({ armazenamento });
  await repo.enviar(novo('A-1'));
  const antes = await repo.listar('demo-a');
  armazenamento.cheio = true;
  await assert.rejects(repo.enviar(novo('A-2')), SEM_ESPACO);
  assert.deepEqual(await repo.listar('demo-a'), antes);
  assert.deepEqual(await criarRepositorio({ armazenamento }).listar('demo-a'), antes);
  armazenamento.cheio = false;
  await repo.enviar(novo('A-2')); // o número não ficou ocupado
  assert.equal((await criarRepositorio({ armazenamento }).listar('demo-a')).length, 4);
});

test('sem espaço, recusar, aprovar e corrigir falham e o estado não muda', async () => {
  const armazenamento = armazenamentoComCota();
  const repo = criarRepositorio({ armazenamento });
  const r = await repo.enviar(novo('A-1'));
  armazenamento.cheio = true;
  await assert.rejects(repo.recusar(r.id, 'ilegível', ADMIN), SEM_ESPACO);
  await assert.rejects(repo.aprovar(r.id, ADMIN), SEM_ESPACO);
  await assert.rejects(repo.corrigir(r.id, { obs: 'x' }, ADMIN), SEM_ESPACO);
  assert.deepEqual((await repo.listar('demo-a')).at(-1), r);
  assert.deepEqual((await criarRepositorio({ armazenamento }).listar('demo-a')).at(-1), r);
});

test('armazenamento já cheio na abertura também avisa em vez de fingir que salvou', async () => {
  const armazenamento = armazenamentoComCota();
  armazenamento.cheio = true;
  const repo = criarRepositorio({ armazenamento });
  assert.equal(repo.persistente, true);
  await assert.rejects(repo.enviar(novo('A-1')), SEM_ESPACO);
  assert.equal((await repo.listar('demo-a')).length, 2);
});

test('sem armazenamento ou bloqueado desde o início: só memória, e o repositório informa', async () => {
  const falha = () => { throw new Error('bloqueado'); };
  for (const armazenamento of [null, { getItem: falha, setItem: falha }]) {
    const repo = criarRepositorio({ armazenamento });
    assert.equal(repo.persistente, false);
    const r = await repo.enviar(novo('A-1'));
    assert.equal((await repo.recusar(r.id, 'ilegível', ADMIN)).estado, 'recusada');
  }
  assert.equal(criarRepositorio({ armazenamento: armazenamentoFalso() }).persistente, true);
});
