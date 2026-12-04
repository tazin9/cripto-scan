import test from 'node:test';
import assert from 'node:assert/strict';
import { formatarNumero, linhasDeTransacoes } from '../site/dados.js';
import { parseTransacoes } from '../site/engine.js';

// Dados FICTÍCIOS de exemplo.
const base = { id:'1', carteiraId:'c', numOrdem:'ORD-1', dataHora:'2026-01-15T10:30:00', conta:'Binance',
  tipo:'Trade', par:'BTC/BRL', lado:'Compra', preco:298000, quantidade:0.00033, total:98.98418634,
  taxa:0.00000033, moedaTaxa:'BTC', comprovante:'', obs:'', estado:'aprovada', motivo:'' };

test('o motor lê os mesmos valores', () => {
  const { txs, invalid } = parseTransacoes(linhasDeTransacoes([base]));
  assert.equal(invalid.length, 0);
  assert.deepEqual([txs[0].preco, txs[0].qtd, txs[0].total, txs[0].taxa], [298000, 0.00033, 98.98418634, 0.00000033]);
  assert.equal(txs[0].date.ts, '2026-01-15 10:30:00');
});
test('número pequeno sem notação científica', () => assert.equal(formatarNumero(0.00000033), '0,00000033'));
test('número ausente vira texto vazio', () => assert.equal(formatarNumero(null), ''));
test('só em revisão e aprovada entram', () => {
  const regs = ['aguardando_leitura','em_revisao','aprovada','recusada'].map((estado, i) => ({ ...base, numOrdem:`O${i}`, estado }));
  assert.deepEqual(linhasDeTransacoes(regs).slice(1).map((r) => r[0]), ['O1','O2']);
});
