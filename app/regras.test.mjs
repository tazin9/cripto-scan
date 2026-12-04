import test from 'node:test';
import assert from 'node:assert/strict';
import { OPERACOES, camposDe, lerValor, montarRegistro, mudarEstado } from './regras.js';
import { linhasDeTransacoes } from './dados.js';
import { parseTransacoes } from './engine.js';

// Dados FICTÍCIOS de exemplo.
const ctx = { carteiraId:'c', temComprovante:false, agora:'2026-12-04T12:00:00', gerarId:() => 'x1' };
const compra = { moeda:'btc', cotada:'brl', quantidade:'0,00033', preco:'298.000,00', total:'98,34', dataHora:'03/12/2026 22:36:36' };
const conversao = { deMoeda:'USDT', deQuantidade:'60', paraMoeda:'BTC', paraQuantidade:'0,001', dataHora:'01/12/2026 10:00' };
const deposito = { moeda:'brl', valor:'500,00', dataHora:'01/12/2026 09:15' };

test('compra vira Trade em revisão com número provisório', () => {
  const { registro: r, erros } = montarRegistro('compra', compra, ctx);
  assert.deepEqual(erros, {});
  assert.deepEqual([r.tipo, r.par, r.lado, r.preco, r.quantidade], ['Trade','BTC/BRL','Compra',298000,0.00033]);
  assert.deepEqual([r.numOrdem, r.estado, r.dataHora], ['PROV-x1','em_revisao','2026-12-03T22:36:36']);
});
test('ponto de milhar ambíguo é recusado', () => assert.match(lerValor('298.000').erro, /vírgula/));
test('zero antes do ponto é decimal', () => assert.equal(lerValor('0.001').valor, 0.001));
test('data inexistente e futura', () => {
  assert.equal(montarRegistro('compra', { ...compra, dataHora:'31/02/2026 10:00' }, ctx).erros.dataHora, 'Data inválida');
  assert.equal(montarRegistro('compra', { ...compra, dataHora:'05/12/2026 10:00' }, ctx).erros.dataHora, 'Data no futuro');
});
test('conversão', () => {
  const { registro: r } = montarRegistro('conversao', conversao, ctx);
  assert.deepEqual([r.tipo, r.par, r.lado, r.quantidade, r.total, r.preco], ['Conversão','BTC/USDT','Compra',0.001,60,60000]);
});
test('só comprovante fica aguardando leitura', () =>
  assert.equal(montarRegistro('compra', {}, { ...ctx, temComprovante:true }).registro.estado, 'aguardando_leitura'));
test('quem não é admin não aprova nem altera aprovada', () => {
  const r = montarRegistro('compra', compra, ctx).registro;
  assert.throws(() => mudarEstado(r, 'aprovar', { admin:false }));
  const ok = mudarEstado(r, 'aprovar', { admin:true });
  assert.equal(ok.estado, 'aprovada');
  assert.throws(() => mudarEstado(ok, 'corrigir', { admin:false, correcoes:{ obs:'x' } }));
  assert.throws(() => mudarEstado(r, 'recusar', { admin:true, motivo:'' }));
});

test('campos por operação', () => {
  const nomes = (op, obrigatorio) => camposDe(op).filter((c) => c.obrigatorio === obrigatorio).map((c) => c.nome);
  const opcionais = ['taxa','moedaTaxa','numOrdem','obs'];
  assert.deepEqual(OPERACOES, ['compra','venda','deposito','saque','conversao']);
  for (const op of ['compra','venda']) assert.deepEqual(nomes(op, true), ['moeda','cotada','quantidade','preco','total','dataHora']);
  assert.deepEqual(nomes('conversao', true), ['deMoeda','deQuantidade','paraMoeda','paraQuantidade','dataHora']);
  for (const op of ['deposito','saque']) assert.deepEqual(nomes(op, true), ['moeda','valor','dataHora']);
  for (const op of OPERACOES) {
    assert.deepEqual(nomes(op, false), opcionais);
    for (const c of camposDe(op)) {
      assert.ok(c.rotulo);
      assert.ok(['texto','numero','data'].includes(c.tipo));
    }
  }
  assert.throws(() => camposDe('outra'));
});
test('formatos de número aceitos', () => {
  assert.deepEqual(['298.000,00','298000','0,00033','0.00033','298,000'].map((t) => lerValor(t).valor), [298000,298000,0.00033,0.00033,298]);
});
test('formato americano ou malformado é recusado', () => {
  for (const ruim of ['1,234.56','298,000.00','1.29,5','1,234,567','R$ 298,000.00']) {
    assert.deepEqual(lerValor(ruim), { valor:null, erro:'Número inválido. Use o formato 1.234,56' }, ruim);
  }
  assert.equal(montarRegistro('compra', { ...compra, preco:'298,000.00' }, ctx).registro, null);
});
test('mensagem de ambiguidade, mesmo com R$ e espaços', () => {
  const msg = 'Use vírgula para decimais: 298.000 é duzentos e noventa e oito mil? Escreva 298000 ou 298,000.';
  assert.deepEqual(lerValor('298.000'), { valor:null, erro:msg });
  assert.equal(lerValor(' R$ 298.000 ').erro, msg);
});
test('texto que não é número', () => assert.deepEqual(lerValor('abc'), { valor:null, erro:'Número inválido' }));
test('formulário vazio sem comprovante devolve erros', () => {
  const { registro, erros } = montarRegistro('deposito', { moeda:'  ' }, ctx);
  assert.equal(registro, null);
  assert.deepEqual(Object.keys(erros), ['moeda','valor','dataHora']);
});
test('registro só com comprovante', () => {
  const { registro, erros } = montarRegistro('venda', { obs:'' }, { ...ctx, temComprovante:true });
  assert.deepEqual(erros, {});
  assert.deepEqual(registro, { id:'', carteiraId:'c', numOrdem:'PROV-x1', dataHora:null, conta:'', tipo:null, par:'', lado:'',
    preco:null, quantidade:null, total:null, taxa:0, moedaTaxa:'', comprovante:'', obs:'', estado:'aguardando_leitura', motivo:'' });
});
test('preenchido pela metade com comprovante ainda valida', () => {
  const { registro, erros } = montarRegistro('compra', { moeda:'BTC' }, { ...ctx, temComprovante:true });
  assert.equal(registro, null);
  assert.ok(erros.quantidade && erros.dataHora);
});
test('venda, depósito e saque', () => {
  assert.equal(montarRegistro('venda', compra, ctx).registro.lado, 'Venda');
  const d = montarRegistro('deposito', deposito, ctx).registro;
  assert.deepEqual([d.id, d.tipo, d.par, d.lado, d.quantidade, d.preco, d.total, d.dataHora], ['','Depósito','BRL','',500,null,null,'2026-12-01T09:15:00']);
  assert.equal(montarRegistro('saque', deposito, ctx).registro.tipo, 'Saque');
});
test('número de ordem informado e opcionais', () => {
  const r = montarRegistro('compra', { ...compra, numOrdem:' ORD-9 ', taxa:'0,00000033', moedaTaxa:'btc', obs:'teste' }, ctx).registro;
  assert.deepEqual([r.numOrdem, r.taxa, r.moedaTaxa, r.obs], ['ORD-9',0.00000033,'BTC','teste']);
});
test('limites de valores e taxa', () => {
  const erros = (extra) => montarRegistro('compra', { ...compra, ...extra }, ctx).erros;
  for (const campo of ['quantidade','preco','total']) {
    assert.equal(erros({ [campo]:'0' })[campo], 'Deve ser maior que zero');
    assert.equal(erros({ [campo]:'-1' })[campo], 'Deve ser maior que zero');
  }
  assert.equal(montarRegistro('saque', { ...deposito, valor:'0' }, ctx).erros.valor, 'Deve ser maior que zero');
  assert.deepEqual(erros({ taxa:'0' }), {});
  assert.equal(erros({ taxa:'-1' }).taxa, 'Não pode ser negativa');
  assert.equal(erros({ taxa:'1' }).moedaTaxa, 'Informe a moeda da taxa');
  assert.match(erros({ preco:'298.000' }).preco, /vírgula/);
});
test('formato e limites de data', () => {
  const data = (dataHora) => montarRegistro('compra', { ...compra, dataHora }, ctx);
  for (const ruim of ['2026-12-03 10:00','03/12/2026','03/12/2026 24:00','03/12/2026 10:60','29/02/2026 10:00','01/13/2026 10:00']) {
    assert.equal(data(ruim).erros.dataHora, 'Data inválida', ruim);
  }
  assert.equal(data('29/02/2024 10:00').registro.dataHora, '2024-02-29T10:00:00');
  assert.deepEqual(data('04/12/2026 12:00:00').erros, {});
  assert.equal(data('04/12/2026 12:00:01').erros.dataHora, 'Data no futuro');
});
test('o motor lê os registros montados', () => {
  const regs = [['compra', compra], ['conversao', conversao], ['deposito', deposito]]
    .map(([op, form], i) => montarRegistro(op, { ...form, numOrdem:`O${i}` }, ctx).registro);
  const { txs, invalid } = parseTransacoes(linhasDeTransacoes(regs));
  assert.deepEqual(invalid, []);
  assert.equal(txs.length, 3);
});
test('aprovar exige tipo, data e quantidade', () => {
  const r = montarRegistro('compra', {}, { ...ctx, temComprovante:true }).registro;
  assert.throws(() => mudarEstado(r, 'aprovar', { admin:true }));
  for (const campo of ['tipo','dataHora','quantidade']) {
    const cheio = montarRegistro('compra', compra, ctx).registro;
    assert.throws(() => mudarEstado({ ...cheio, [campo]:null }, 'aprovar', { admin:true }), Error, campo);
  }
});
test('recusar exige admin e motivo, sem mutar o original', () => {
  const r = Object.freeze(montarRegistro('compra', compra, ctx).registro);
  assert.throws(() => mudarEstado(r, 'recusar', { admin:false, motivo:'ilegível' }));
  assert.throws(() => mudarEstado(r, 'recusar', { admin:true, motivo:'   ' }));
  const nao = mudarEstado(r, 'recusar', { admin:true, motivo:' ilegível ' });
  assert.deepEqual([nao.estado, nao.motivo, r.estado, r.motivo], ['recusada','ilegível','em_revisao','']);
  assert.notEqual(nao, r);
  assert.throws(() => mudarEstado(nao, 'corrigir', { admin:false, correcoes:{ obs:'x' } }));
  assert.equal(mudarEstado(nao, 'aprovar', { admin:true }).motivo, '');
});
test('corrigir completa a leitura e passa para revisão', () => {
  const r = Object.freeze(montarRegistro('compra', {}, { ...ctx, temComprovante:true }).registro);
  const meio = mudarEstado(r, 'corrigir', { admin:false, correcoes:{ tipo:'Depósito', par:'BRL' } });
  assert.equal(meio.estado, 'aguardando_leitura');
  const cheio = mudarEstado(meio, 'corrigir', { admin:false, correcoes:{ dataHora:'2026-12-01T10:00:00', quantidade:5 } });
  assert.deepEqual([cheio.estado, cheio.quantidade, r.quantidade], ['em_revisao',5,null]);
});
test('corrigir não altera estado, identidade nem motivo', () => {
  const r = montarRegistro('compra', compra, ctx).registro;
  const novo = mudarEstado(r, 'corrigir', { admin:false, correcoes:{ estado:'aprovada', id:'z', carteiraId:'outra', motivo:'m', obs:'ok' } });
  assert.deepEqual([novo.estado, novo.id, novo.carteiraId, novo.motivo, novo.obs], ['em_revisao','','c','','ok']);
});
test('admin corrige aprovada sem mudar o estado', () => {
  const ok = mudarEstado(montarRegistro('compra', compra, ctx).registro, 'aprovar', { admin:true });
  const novo = mudarEstado(ok, 'corrigir', { admin:true, correcoes:{ obs:'x' } });
  assert.deepEqual([novo.estado, novo.obs], ['aprovada','x']);
});
test('ação desconhecida é recusada', () =>
  assert.throws(() => mudarEstado(montarRegistro('compra', compra, ctx).registro, 'apagar', { admin:true })));
