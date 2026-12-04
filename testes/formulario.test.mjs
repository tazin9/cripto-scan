import test from 'node:test';
import assert from 'node:assert/strict';
import {
  valoresDoRegistro, montarCorrecoes, pendentes, agoraLocal, erroDoArquivo, medidasReduzidas, imagemGuardada, caminhoDeComprovante,
} from '../site/formulario.js';
import { montarRegistro } from '../site/regras.js';
import { criarRepositorio } from '../site/repositorio-memoria.js';

// Dados FICTÍCIOS de exemplo.
const agora = '2026-12-04T12:00:00';
const ctx = { carteiraId: 'demo-a', temComprovante: false, agora, gerarId: () => 'x1' };
const montar = (op, form) => ({ ...montarRegistro(op, form, ctx).registro, id: 'r9', conta: 'Demo' });
const FORMS = {
  compra: { moeda: 'BTC', cotada: 'BRL', quantidade: '0,00033', preco: '298000', total: '98,34', dataHora: '03/12/2026 22:36:36', taxa: '0,00000033', moedaTaxa: 'BTC', numOrdem: 'ORD-1', obs: 'teste' },
  venda: { moeda: 'BTC', cotada: 'BRL', quantidade: '1,5', preco: '2', total: '3', dataHora: '03/12/2026 10:00:00', numOrdem: 'ORD-2' },
  deposito: { moeda: 'BRL', valor: '1234,5', dataHora: '01/12/2026 09:15:00', numOrdem: 'ORD-3' },
  saque: { moeda: 'BRL', valor: '10', dataHora: '01/12/2026 09:15:00', numOrdem: 'ORD-4' },
  conversao: { deMoeda: 'USDT', deQuantidade: '60', paraMoeda: 'BTC', paraQuantidade: '0,001', dataHora: '01/12/2026 10:00:00', numOrdem: 'ORD-5' },
};
const preenchidos = (form) => Object.fromEntries(Object.entries(form).filter(([, v]) => v !== ''));

test('registro volta para o formulário da mesma operação, em pt-BR', () => {
  for (const [op, form] of Object.entries(FORMS)) {
    const { operacao, form: volta } = valoresDoRegistro(montar(op, form));
    assert.equal(operacao, op);
    assert.deepEqual(preenchidos(volta), form, op);
  }
});
test('número provisório fica em branco e registro sem leitura não tem operação', () => {
  const r = montarRegistro('compra', {}, { ...ctx, temComprovante: true }).registro;
  assert.deepEqual(valoresDoRegistro(r), { operacao: null, form: { numOrdem: '', obs: '' } });
});
test('correção sem mudar nada mantém os campos do registro', () => {
  for (const [op, form] of Object.entries(FORMS)) {
    const r = { ...montar(op, form), comprovante: 'https://exemplo.invalid/a.png' };
    const { correcoes, erros } = montarCorrecoes(r, op, valoresDoRegistro(r).form, { agora });
    assert.deepEqual(erros, {});
    const novo = { ...r, ...correcoes };
    assert.deepEqual(novo, r, op);
    assert.ok(!('comprovante' in correcoes) && !('conta' in correcoes) && !('estado' in correcoes));
  }
});
test('correção passa pela validação e não devolve nada quando há erro', () => {
  const r = montar('compra', FORMS.compra);
  const ruim = montarCorrecoes(r, 'compra', { ...FORMS.compra, preco: '298.000', quantidade: '', dataHora: '05/12/2026 10:00' }, { agora });
  assert.equal(ruim.correcoes, null);
  assert.match(ruim.erros.preco, /vírgula/);
  assert.equal(ruim.erros.quantidade, 'Campo obrigatório');
  assert.equal(ruim.erros.dataHora, 'Data no futuro');
});
test('formulário todo em branco não vira correção, mesmo com comprovante novo', () => {
  const r = montar('deposito', FORMS.deposito);
  const { correcoes, erros } = montarCorrecoes(r, 'deposito', {}, { agora, comprovante: 'data:image/jpeg;base64,QUJD' });
  assert.equal(correcoes, null);
  assert.ok(erros.valor);
});
test('número em branco mantém o atual; comprovante só muda se anexado', () => {
  const r = montar('deposito', FORMS.deposito);
  const { correcoes } = montarCorrecoes(r, 'deposito', { ...FORMS.deposito, numOrdem: '  ' }, { agora, comprovante: 'data:image/jpeg;base64,QUJD' });
  assert.equal(correcoes.numOrdem, 'ORD-3');
  assert.equal(correcoes.comprovante, 'data:image/jpeg;base64,QUJD');
});
test('trocar de operação limpa os campos da anterior', () => {
  const r = montar('compra', FORMS.compra);
  const { correcoes } = montarCorrecoes(r, 'deposito', FORMS.deposito, { agora });
  assert.deepEqual([correcoes.tipo, correcoes.par, correcoes.lado, correcoes.preco, correcoes.total, correcoes.quantidade, correcoes.taxa],
    ['Depósito', 'BRL', '', null, null, 1234.5, 0]);
});
test('aprovar com correções um registro que aguardava leitura', async () => {
  const repo = criarRepositorio();
  const lido = montarRegistro('compra', {}, { ...ctx, temComprovante: true }).registro;
  const guardado = await repo.enviar({ ...lido, comprovante: 'data:image/jpeg;base64,QUJD' });
  const { correcoes } = montarCorrecoes(guardado, 'deposito', { ...FORMS.deposito, numOrdem: '' }, { agora });
  const novo = await repo.aprovar(guardado.id, { admin: true, correcoes });
  assert.deepEqual([novo.estado, novo.numOrdem, novo.comprovante], ['aprovada', 'PROV-x1', 'data:image/jpeg;base64,QUJD']);
});
test('fila: só pendentes, na ordem de envio', () => {
  const regs = ['aprovada', 'em_revisao', 'recusada', 'aguardando_leitura', 'em_revisao'].map((estado, i) => ({ id: `r${i}`, estado }));
  assert.deepEqual(pendentes(regs).map((r) => r.id), ['r1', 'r3', 'r4']);
});
test('agora local sem conversão de fuso', () => assert.equal(agoraLocal(new Date(2026, 0, 2, 3, 4, 5)), '2026-01-02T03:04:05'));
test('arquivo precisa ser imagem de até 5 MB', () => {
  assert.equal(erroDoArquivo({ type: 'image/png', size: 5 * 1024 * 1024 }), null);
  assert.equal(erroDoArquivo({ type: 'image/png', size: 5 * 1024 * 1024 + 1 }), 'A imagem passa de 5 MB.');
  assert.equal(erroDoArquivo({ type: 'application/pdf', size: 10 }), 'Anexe uma imagem.');
  assert.equal(erroDoArquivo({ type: '', size: 10 }), 'Anexe uma imagem.');
});
test('redução limita o maior lado a 1280 sem ampliar', () => {
  assert.deepEqual(medidasReduzidas(4000, 3000), { largura: 1280, altura: 960 });
  assert.deepEqual(medidasReduzidas(1000, 2560), { largura: 500, altura: 1280 });
  assert.deepEqual(medidasReduzidas(800, 600), { largura: 800, altura: 600 });
  assert.deepEqual(medidasReduzidas(9000, 2), { largura: 1280, altura: 1 });
});
test('só aceita como imagem guardada um data:image/jpeg em base64', () => {
  assert.ok(imagemGuardada('data:image/jpeg;base64,/9j/4AAQ+abc=='));
  for (const ruim of ['data:image/svg+xml;base64,QUJD', 'data:text/html;base64,QUJD', 'data:image/jpeg;base64,QUJD" onerror="x',
    'data:image/jpeg,<svg>', 'javascript:alert(1)', 'https://exemplo.invalid/a.jpg', '', null, undefined]) {
    assert.equal(imagemGuardada(ruim), false, String(ruim));
  }
});

test('caminho de comprovante guardado: pasta da carteira e um .jpg, nada mais', () => {
  const pasta = '00000000-0000-4000-8000-00000000000a';
  assert.ok(caminhoDeComprovante(`${pasta}/11111111-1111-4111-8111-111111111111.jpg`));
  for (const c of ['', null, 'https://exemplo.invalid/a.jpg', 'javascript:alert(1)', 'demo/a.jpg', `${pasta}/../x.jpg`, `${pasta}/a/b.jpg`, `${pasta}/"><x.jpg`]) {
    assert.equal(caminhoDeComprovante(c), false, String(c));
  }
});
