import test from 'node:test';
import assert from 'node:assert/strict';
import { lerCotacaoManual, cotacaoEscolhida, avaliar, historicoNaMoeda } from '../site/moeda.js';
import { computePortfolio, history, parseTransacoes } from '../site/engine.js';
import { linhasDeTransacoes } from '../site/dados.js';

// Dados e preços FICTÍCIOS de exemplo.
const base = {
  carteiraId: 'c', conta: 'Demo', tipo: 'Depósito', lado: '', preco: null, total: null, taxa: 0, moedaTaxa: '',
  comprovante: '', obs: '', estado: 'aprovada', motivo: '',
};
const registros = [
  { ...base, numOrdem: '1', dataHora: '2026-01-10T10:00:00', par: 'BRL', quantidade: 1000 },
  { ...base, numOrdem: '2', dataHora: '2026-01-10T11:00:00', tipo: 'Trade', par: 'BTC/BRL', lado: 'Compra', preco: 100000, quantidade: 0.005, total: 500, taxa: 10, moedaTaxa: 'BRL' },
];
const txs = parseTransacoes(linhasDeTransacoes(registros)).txs;
function cotacoes({ usdbrl = 5, dolar = [4, 5] } = {}) {
  return {
    prices: { BTC: { brl: 120000, usd: 24000, ok: true } }, usdbrl, metaBtc: 0.01,
    history: { dates: ['2026-01-10', '2026-01-11'], usdbrl: dolar, coins: { BTC: [100000, 120000] } },
  };
}

test('cotação manual aceita número pt-BR', () => {
  assert.deepEqual(lerCotacaoManual('5,80'), { valor: 5.8, erro: null });
  assert.deepEqual(lerCotacaoManual(' R$ 5,4321 '), { valor: 5.4321, erro: null });
});

test('cotação manual em branco limpa, sem erro', () => {
  assert.deepEqual(lerCotacaoManual('  '), { valor: null, erro: null });
});

test('cotação manual inválida, ambígua, zero ou negativa devolve erro', () => {
  for (const texto of ['abc', '5,8,0', '5.800', '0', '-5,80']) {
    const { valor, erro } = lerCotacaoManual(texto);
    assert.equal(valor, null, texto);
    assert.ok(erro, texto);
  }
});

test('cotação escolhida: a minha só no modo manual e se existir; senão a automática', () => {
  assert.equal(cotacaoEscolhida('man', 6, 5), 6);
  assert.equal(cotacaoEscolhida('auto', 6, 5), 5);
  assert.equal(cotacaoEscolhida('man', null, 5), 5);
  assert.equal(cotacaoEscolhida('man', 6, null), 6);
  assert.equal(cotacaoEscolhida('auto', 6, null), null);
  assert.equal(cotacaoEscolhida('man', 'x', 0), null);
});

test('em R$ não precisa de dólar', () => {
  const cot = cotacoes({ usdbrl: null });
  const v = avaliar(computePortfolio(txs, cot), cot, { moeda: 'BRL', usdbrl: null, usdbrlAuto: null });
  assert.equal(v.semDolar, false);
  assert.equal(v.aportado, 1000);
  assert.equal(v.taxas, 10);
});

test('em US$ divide pela cotação escolhida', () => {
  const cot = cotacoes();
  const v = avaliar(computePortfolio(txs, cot), cot, { moeda: 'USD', usdbrl: 8, usdbrlAuto: 5 });
  assert.equal(v.semDolar, false);
  assert.equal(v.aportado, 125);
  assert.equal(v.taxas, 1.25);
  assert.equal(v.btc.preco, 15000);
});

test('em US$ sem dólar todo valor em dinheiro fica null; quantidades e percentuais ficam', () => {
  const cot = cotacoes({ usdbrl: null });
  const pf = computePortfolio(txs, cot);
  const v = avaliar(pf, cot, { moeda: 'USD', usdbrl: null, usdbrlAuto: null });
  assert.equal(v.semDolar, true);
  for (const k of ['patrimonio', 'aportado', 'lucro', 'taxas']) assert.equal(v[k], null, k);
  assert.ok(v.linhas.length === 2);
  for (const l of v.linhas) {
    for (const k of ['custo', 'precoMedio', 'preco', 'valor', 'naoRealizado', 'realizado', 'resultado']) assert.equal(l[k], null, k);
  }
  assert.deepEqual(v.alocacao, []);
  assert.equal(v.btc.preco, null);
  assert.equal(v.btc.precoMedio, null);
  assert.equal(v.btc.qtd, 0.005);
  assert.equal(v.btc.metaPct, 0.5);
  assert.equal(v.taxasPct, 0.01);
  // Os mesmos de R$: faltar o dólar não é faltar preço.
  assert.deepEqual(v.naoEncontradas, []);
});

test('histórico em R$ passa direto', () => {
  const cot = cotacoes();
  const pts = history(txs, cot);
  assert.deepEqual(
    historicoNaMoeda(pts, 'BRL', null),
    pts.map((p) => ({ date: p.date, valor: p.valorBRL, aportado: p.aportadoBRL })),
  );
});

test('histórico em US$ usa o dólar de cada dia, não o escolhido', () => {
  const pts = [
    { date: '2026-01-10', valorBRL: 1000, aportadoBRL: 800, usdbrl: 4 },
    { date: '2026-01-11', valorBRL: 1000, aportadoBRL: 800, usdbrl: 5 },
    { date: '2026-01-12', valorBRL: 1000, aportadoBRL: 800, usdbrl: null },
  ];
  assert.deepEqual(historicoNaMoeda(pts, 'USD', 8), [
    { date: '2026-01-10', valor: 250, aportado: 200 },
    { date: '2026-01-11', valor: 200, aportado: 160 },
    { date: '2026-01-12', valor: 125, aportado: 100 },
  ]);
});

test('histórico em US$ com dia sem dólar nenhum não é convertido', () => {
  const pts = [{ date: '2026-01-10', valorBRL: 1000, aportadoBRL: 800, usdbrl: null }];
  assert.equal(historicoNaMoeda(pts, 'USD', null), null);
});
