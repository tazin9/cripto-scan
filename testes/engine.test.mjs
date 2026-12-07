import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseNum, parseDate, parseTransacoes, parseCotacoes, computePortfolio, valuate, history,
} from '../site/engine.js';

const HEAD = ['Nº ordem', 'Data/Hora', 'Conta', 'Tipo', 'Par', 'Lado', 'Preço', 'Quantidade', 'Total', 'Taxa', 'Moeda da taxa', 'Link do print', 'Obs'];
// Dados FICTÍCIOS de exemplo, no formato que o get_values devolve (texto pt_BR).
const EX = [
  HEAD,
  ['DEP-0001', '02/12/2026 17:50:00', '@exemplo', 'Depósito', 'BRL', '', '', '1.000,00', '', '0,00', 'BRL', 'https://x/1', ''],
  ['ORD-0001', '02/12/2026 17:55:00', '@exemplo', 'Trade', 'USDT/BRL', 'Compra', '5,80', '180', '1.044,00', '0,18', 'USDT', 'https://x/2', ''],
  ['ORD-0002', '02/12/2026 18:00:00', '@exemplo', 'Trade', 'BTC/USDT', 'Compra', '60.000,00', '0,001', '60', '0,000001', 'BTC', 'https://x/3', ''],
  ['ORD-0003', '03/12/2026 14:00:00', '@exemplo', 'Trade', 'BTC/USDT', 'Compra', '55.000,00', '0,002', '110', '0,000002', 'BTC', 'https://x/4', ''],
  ['SALDO-INICIAL-BRL', '02/12/2026 00:00:00', '@exemplo', 'Depósito', 'BRL', '', '', '44', '', '0,00', 'BRL', '', ''],
];
const BTC = 0.001 - 0.000001 + 0.002 - 0.000002; // 0,002997
const USDT = 180 - 0.18 - 60 - 110; // 9,82
const APORTADO = 1044;
const COT = [
  ['Moeda', 'Preço BRL', 'Preço USD', 'Status', '', 'USD/BRL hoje', '5,6609', '', 'Data', 'USD', 'BTC', 'ETH'],
  ['BRL', '1', '0,176650356', 'ok', '', 'Meta BTC', '0,01', '', 'Date', 'Close', 'Close', 'Close'],
  ['USDT', '5,6609', '1', 'ok', '', 'Início do histórico', '02/12/2026', '', '02/12/2026', '5,5897', '329054,4227', '9195,4'],
  ['BTC', '299771,148', '52954,68', 'ok', '', '', '', '', '03/12/2026', '5,60', '', '9100'],
  ['ETH', '9102,55', '1608,28', 'ok'],
  ['XYZ', '', '', '⚠ não encontrada'],
];
const close = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} != ${b}`);

test('parseNum lê formato pt_BR', () => {
  assert.equal(parseNum('59.697,89'), 59697.89);
  assert.equal(parseNum('0,0000003'), 3e-7);
  assert.equal(parseNum('1.234.567'), 1234567);
  assert.equal(parseNum('abc'), null);
  assert.equal(parseNum(''), null);
});

test('parseDate sem fuso e com serial do Sheets', () => {
  assert.deepEqual(parseDate('02/12/2026 17:52:39'), { key: '2026-12-02', ts: '2026-12-02 17:52:39' });
  assert.equal(parseDate('46358,99861').key, '2026-12-02');
  assert.equal(parseDate('32/13/2026'), null);
});

test('saldos e aportado com os dados de exemplo', () => {
  const { txs, invalid } = parseTransacoes(EX);
  assert.equal(invalid.length, 0);
  assert.equal(txs[0].id, 'SALDO-INICIAL-BRL'); // ordenado por data
  const cot = parseCotacoes(COT);
  const pf = computePortfolio(txs, cot);
  close(pf.holdings.BTC.qtd, BTC);
  close(pf.holdings.USDT.qtd, USDT);
  close(pf.holdings.BRL.qtd, 0);
  close(pf.aportadoBRL, APORTADO);
  const custoTotal = Object.values(pf.holdings).reduce((s, x) => s + x.custoBRL, 0);
  close(custoTotal, APORTADO, 1e-6); // sem vendas, custo total = aportado
  assert.equal(pf.negativos.length, 0);
});

test('valuate em BRL e USD com cotação escolhida', () => {
  const { txs } = parseTransacoes(EX);
  const cot = parseCotacoes(COT);
  const pf = computePortfolio(txs, cot);
  const brl = valuate(pf, cot, { moeda: 'BRL', usdbrl: 5.6609 });
  close(brl.patrimonio, BTC * 299771.148 + USDT * 5.6609, 1e-6);
  close(brl.lucro, brl.patrimonio - APORTADO, 1e-9);
  assert.equal(brl.btc.sats, 299700);
  close(brl.btc.metaPct, BTC / 0.01, 1e-9);
  const usd = valuate(pf, cot, { moeda: 'USD', usdbrl: 6 }); // cotação "minha"
  close(usd.aportado, APORTADO / 6, 1e-9);
  close(usd.patrimonio, brl.patrimonio / 6, 1e-9);
  // taxas: 0,18 USDT no dia 02/12 (5,5897) + BTC em 02/12 (329054,4227) e 03/12 (sem fechamento -> 02/12)
  close(pf.taxasBRL, 0.18 * 5.5897 + 0.000003 * 329054.4227, 1e-9);
});

test('linha inválida vai para invalid sem quebrar', () => {
  const rows = [...EX, ['X1', '04/12/2026 10:00:00', '@exemplo', 'Trade', 'BTC/USDT', 'Compra', 'abc', 'xx', '10', '', '', '', '']];
  const { txs, invalid } = parseTransacoes(rows);
  assert.equal(txs.length, 5);
  assert.equal(invalid[0].id, 'X1');
});

test('saldo negativo é sinalizado', () => {
  const rows = EX.filter((r) => r[0] !== 'SALDO-INICIAL-BRL');
  const { txs } = parseTransacoes(rows);
  const pf = computePortfolio(txs, parseCotacoes(COT));
  assert.deepEqual(pf.negativos.map((n) => n.moeda), ['BRL']);
  close(pf.negativos[0].qtd, -44, 1e-9);
});

test('venda realiza lucro pelo preço médio', () => {
  const rows = [HEAD,
    ['D1', '01/12/2026 10:00:00', 'c', 'Depósito', 'BRL', '', '', '1000', '', '', '', '', ''],
    ['T1', '01/12/2026 11:00:00', 'c', 'Trade', 'BTC/BRL', 'Compra', '', '0,01', '1000', '', '', '', ''],
    ['T2', '02/12/2026 11:00:00', 'c', 'Trade', 'BTC/BRL', 'Venda', '', '0,005', '700', '', '', '', '']];
  const { txs } = parseTransacoes(rows);
  const pf = computePortfolio(txs, parseCotacoes(COT));
  close(pf.holdings.BTC.realizadoBRL, 700 - 500);
  close(pf.holdings.BTC.qtd, 0.005);
  close(pf.holdings.BTC.custoBRL, 500);
  close(pf.holdings.BRL.qtd, 700);
});

test('moeda não encontrada fica fora do patrimônio e é avisada', () => {
  const rows = [HEAD, ['D1', '01/12/2026 10:00:00', 'c', 'Depósito', 'XYZ', '', '', '5', '', '', '', '', '']];
  const { txs } = parseTransacoes(rows);
  const cot = parseCotacoes(COT);
  const v = valuate(computePortfolio(txs, cot), cot, { moeda: 'BRL', usdbrl: 5.6609 });
  assert.deepEqual(v.naoEncontradas, ['XYZ']);
  assert.equal(v.patrimonio, 0);
});

test('histórico usa fechamento do dia e repete o anterior se faltar', () => {
  const { txs } = parseTransacoes(EX);
  const cot = parseCotacoes(COT);
  const h = history(txs, cot);
  assert.deepEqual(h.map((p) => p.date), ['2026-12-02', '2026-12-03']);
  close(h[0].aportadoBRL, APORTADO);
  // dia 02: BTC 0,000999 (1ª compra) e USDT 179,82 − 60
  close(h[0].valorBRL, 0.000999 * 329054.4227 + (179.82 - 60) * 5.5897, 1e-6);
  // dia 03: BTC sem fechamento -> usa 329054,4227
  close(h[1].valorBRL, BTC * 329054.4227 + USDT * 5.60, 1e-6);
});

test('no mesmo horário, o depósito vem antes da compra que ele pagou', () => {
  const compra = ['C-1', '05/06/2026 17:20:00', '@exemplo', 'Trade', 'BTC/BRL', 'Compra', '', '0,0004', '136', '0', '', '', ''];
  const deposito = ['D-1', '05/06/2026 17:20:00', '@exemplo', 'Depósito', 'BRL', '', '', '136', '', '0', 'BRL', '', ''];
  for (const linhas of [[compra, deposito], [deposito, compra]]) {
    const { txs } = parseTransacoes([HEAD, ...linhas]);
    assert.deepEqual(txs.map((t) => t.id), ['D-1', 'C-1']);
    const { holdings } = computePortfolio(txs, parseCotacoes(COT));
    close(holdings.BTC.custoBRL, 136);
    close(holdings.BRL.custoBRL, 0);
  }
});
