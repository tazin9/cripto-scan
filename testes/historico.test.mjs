import test from 'node:test';
import assert from 'node:assert/strict';
import { moedasSemPrecoNoHistorico } from '../site/historico.js';
import { linhasDeTransacoes } from '../site/dados.js';
import { carregarCotacoes } from '../site/precos.js';
import { parseTransacoes } from '../site/engine.js';

// Dados e preços FICTÍCIOS de exemplo.
const base = {
  carteiraId: 'c', conta: 'Demo', tipo: 'Depósito', lado: '', preco: null, total: null, taxa: 0, moedaTaxa: '',
  comprovante: '', obs: '', estado: 'aprovada', motivo: '',
};
const deposito = (numOrdem, dia, par, quantidade) => ({ ...base, numOrdem, dataHora: `${dia}T10:00:00`, par, quantidade });
const saque = (numOrdem, dia, par, quantidade) => ({ ...deposito(numOrdem, dia, par, quantidade), tipo: 'Saque' });
const txsDe = (...registros) => parseTransacoes(linhasDeTransacoes(registros)).txs;

const DIAS = ['2026-01-10', '2026-01-11', '2026-01-12'];
function cotacoes({ prices = {}, usdbrl = 5, dolar = [5, 5, 5], coins = {} } = {}) {
  return { prices, usdbrl, metaBtc: null, history: { dates: DIAS, usdbrl: dolar, coins } };
}
const carteira = () => txsDe(deposito('1', '2026-01-10', 'BRL', 1000), deposito('2', '2026-01-10', 'BTC', 0.01));

test('moeda sem preço de hoje e sem histórico é apontada', () => {
  assert.deepEqual(moedasSemPrecoNoHistorico(carteira(), cotacoes({ coins: { BTC: [null, null, null] } })), ['BTC']);
});

test('preço de hoje ou histórico bastam; BRL nunca falta', () => {
  const soHoje = cotacoes({ prices: { BTC: { brl: 300000, usd: 60000, ok: true } } });
  const soHistorico = cotacoes({ coins: { BTC: [290000, null, null] } });
  assert.deepEqual(moedasSemPrecoNoHistorico(carteira(), soHoje), []);
  assert.deepEqual(moedasSemPrecoNoHistorico(carteira(), soHistorico), []);
});

test('sem preço de hoje, dias anteriores ao começo do histórico também faltam', () => {
  const cot = cotacoes({ coins: { BTC: [null, 290000, 300000] } });
  assert.deepEqual(moedasSemPrecoNoHistorico(carteira(), cot), ['BTC']);
  assert.deepEqual(moedasSemPrecoNoHistorico(carteira(), cot, '2026-01-11'), []);
});

test('USD e USDT sem dólar em lugar nenhum são apontados', () => {
  const txs = txsDe(deposito('1', '2026-01-10', 'USDT', 10), deposito('2', '2026-01-10', 'USD', 10));
  const cot = cotacoes({ usdbrl: null, dolar: [null, null, null] });
  assert.deepEqual(moedasSemPrecoNoHistorico(txs, cot), ['USD', 'USDT']);
});

test('moeda zerada antes do período não conta', () => {
  const txs = txsDe(deposito('1', '2026-01-10', 'BTC', 0.01), saque('2', '2026-01-11', 'BTC', 0.01));
  assert.deepEqual(moedasSemPrecoNoHistorico(txs, cotacoes(), '2026-01-11'), []);
  assert.deepEqual(moedasSemPrecoNoHistorico(txs, cotacoes()), ['BTC']);
});

test('BTC fora do ar com histórico do dólar disponível', async () => {
  const buscar = async (url) => {
    const dolar = url.includes('/last/') ? { USDBRL: { bid: '5' } }
      : url.includes('/daily/') ? DIAS.map((d) => ({ bid: '5', timestamp: String(Date.parse(`${d}T12:00:00Z`) / 1000) })).reverse()
        : null;
    return { ok: dolar !== null, json: async () => dolar };
  };
  const { cot } = await carregarCotacoes({ moedas: ['BTC'], inicio: DIAS[0], metaBtc: null, buscar });
  assert.deepEqual(cot.history.dates, DIAS);
  assert.deepEqual(moedasSemPrecoNoHistorico(carteira(), cot), ['BTC']);
});
