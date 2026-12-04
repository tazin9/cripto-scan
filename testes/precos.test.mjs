import test from 'node:test';
import assert from 'node:assert/strict';
import { carregarCotacoes } from '../site/precos.js';
import { priceOn, valuate } from '../site/engine.js';

// Preços FICTÍCIOS de exemplo; nenhum teste usa a rede.
const BINANCE = 'https://data-api.binance.vision/api/v3';
const DOLAR_HOJE = 'https://economia.awesomeapi.com.br/json/last/USD-BRL';
const DOLAR_HIST = 'https://economia.awesomeapi.com.br/json/daily/USD-BRL/360';
const INICIO = '2026-01-10';

const ticker = (s) => `${BINANCE}/ticker/price?symbol=${s}`;
const klines = (s, desde = INICIO) =>
  `${BINANCE}/klines?symbol=${s}&interval=1d&limit=1000&startTime=${Date.parse(`${desde}T00:00:00Z`)}`;
const dia = (d) => Date.parse(`${d}T00:00:00Z`);
const vela = (d, fechamento) => [dia(d), '1', '1', '1', fechamento, '1'];
const cotacaoDoDia = (d, bid) => ({ bid, timestamp: String(dia(d) / 1000 + 75600) });
const dolarHoje = (bid) => ({ USDBRL: { bid } });

// buscar falso: URL no mapa responde 200; fora do mapa responde HTTP 400.
function falso(mapa) {
  const chamadas = [];
  const buscar = async (url, opcoes) => {
    chamadas.push({ url, opcoes });
    const achou = Object.hasOwn(mapa, url);
    return { ok: achou, status: achou ? 200 : 400, json: async () => structuredClone(mapa[url]) };
  };
  return { buscar, chamadas };
}

const carregar = (mapa, moedas, extra = {}) =>
  carregarCotacoes({ moedas, inicio: INICIO, metaBtc: null, buscar: falso(mapa).buscar, ...extra });

const mapaBtc = () => ({
  [ticker('BTCBRL')]: { symbol: 'BTCBRL', price: '300000.00' },
  [DOLAR_HOJE]: dolarHoje('5.6603'),
  [DOLAR_HIST]: [cotacaoDoDia('2026-01-12', '5.70'), cotacaoDoDia('2026-01-10', '5.60'), cotacaoDoDia('2026-01-09', '5.50')],
  [klines('BTCBRL')]: [vela('2026-01-10', '290000'), vela('2026-01-11', '295000'), vela('2026-01-12', '300000')],
});

test('BTC com par em BRL', async () => {
  const { cot, avisos } = await carregar(mapaBtc(), ['BTC']);
  assert.equal(cot.prices.BTC.brl, 300000);
  assert.ok(Math.abs(cot.prices.BTC.usd - 300000 / 5.6603) < 1e-6);
  assert.equal(cot.prices.BTC.ok, true);
  assert.equal(cot.usdbrl, 5.6603);
  assert.deepEqual(avisos, []);
});

test('moeda só em USDT', async () => {
  const { cot } = await carregar({
    [ticker('ETHUSDT')]: { price: '1600' },
    [ticker('USDTBRL')]: { price: '5.50' },
    [DOLAR_HOJE]: dolarHoje('5.60'),
  }, ['ETH']);
  assert.equal(cot.prices.ETH.brl, 8800);
  assert.equal(cot.prices.ETH.ok, true);
});

test('dólar fora do ar usa USDT e avisa', async () => {
  const { cot, avisos } = await carregar({ [ticker('USDTBRL')]: { price: '5.50' } }, []);
  assert.equal(cot.usdbrl, 5.5);
  assert.match(avisos[0], /USDT/);
});

test('moeda sem preço', async () => {
  const { cot, avisos } = await carregar({ [DOLAR_HOJE]: dolarHoje('5.60') }, ['XYZ']);
  assert.equal(cot.prices.XYZ.ok, false);
  assert.equal(cot.prices.XYZ.brl, null);
  assert.ok(avisos.some((a) => a.includes('XYZ')));
});

test('tudo fora do ar não lança', async () => {
  const buscar = async () => { throw new TypeError('fetch failed'); };
  const { cot, avisos } = await carregarCotacoes({ moedas: ['BTC'], inicio: INICIO, metaBtc: null, buscar });
  assert.equal(cot.usdbrl, null);
  assert.equal(cot.prices.BTC.ok, false);
  assert.deepEqual(cot.history, { dates: [], usdbrl: [], coins: { BTC: [] } });
  assert.ok(avisos.length > 0);
});

test('formato inesperado não lança', async () => {
  const buscar = async () => ({ ok: true, status: 200, json: async () => null });
  const { cot, avisos } = await carregarCotacoes({ moedas: ['BTC'], inicio: INICIO, metaBtc: null, buscar });
  assert.equal(cot.usdbrl, null);
  assert.equal(cot.prices.BTC.ok, false);
  assert.deepEqual(cot.history.dates, []);
  assert.ok(avisos.length > 0);
});

test('resposta que não é JSON e itens estragados no histórico não lançam', async () => {
  const mapa = mapaBtc();
  mapa[klines('BTCBRL')] = [null, ['x'], vela('2026-01-11', 'abc'), vela('2026-01-12', '300000')];
  mapa[DOLAR_HIST] = [null, { bid: '5.6' }, cotacaoDoDia('2026-01-12', '5.70')];
  const { cot } = await carregar(mapa, ['BTC']);
  assert.deepEqual(cot.history, { dates: ['2026-01-12'], usdbrl: [5.7], coins: { BTC: [300000] } });
  const buscar = async () => ({ ok: true, status: 200, json: async () => { throw new SyntaxError('x'); } });
  const r = await carregarCotacoes({ moedas: ['BTC'], inicio: INICIO, metaBtc: null, buscar });
  assert.equal(r.cot.usdbrl, null);
});

test('histórico', async () => {
  const { cot } = await carregar(mapaBtc(), ['BTC']);
  assert.deepEqual(cot.history.dates, ['2026-01-10', '2026-01-11', '2026-01-12']);
  assert.deepEqual(cot.history.coins.BTC, [290000, 295000, 300000]);
  assert.deepEqual(cot.history.usdbrl, [5.6, null, 5.7]);
  assert.equal(priceOn(cot, 'BTC', '2026-01-11'), 295000);
  assert.equal(priceOn(cot, 'USD', '2026-01-11'), 5.6);
});

test('histórico de moeda só em USDT usa o USDTBRL do mesmo dia', async () => {
  const { cot, avisos } = await carregar({
    [ticker('ETHUSDT')]: { price: '1600' },
    [ticker('USDTBRL')]: { price: '5.50' },
    [DOLAR_HOJE]: dolarHoje('5.60'),
    [DOLAR_HIST]: [cotacaoDoDia('2026-01-11', '5.65'), cotacaoDoDia('2026-01-10', '5.60')],
    [klines('ETHUSDT')]: [vela('2026-01-10', '1000'), vela('2026-01-11', '1100')],
    [klines('USDTBRL')]: [vela('2026-01-10', '5')],
  }, ['ETH']);
  assert.deepEqual(cot.history.dates, ['2026-01-10', '2026-01-11']);
  assert.deepEqual(cot.history.coins.ETH, [5000, null]);
  assert.deepEqual(avisos, []);
});

test('histórico do dólar fora do ar usa USDT e avisa', async () => {
  const mapa = mapaBtc();
  delete mapa[DOLAR_HIST];
  mapa[klines('USDTBRL')] = [vela('2026-01-10', '5.40'), vela('2026-01-12', '5.45')];
  const { cot, avisos } = await carregar(mapa, ['BTC']);
  assert.deepEqual(cot.history.usdbrl, [5.4, null, 5.45]);
  assert.equal(avisos.length, 1);
  assert.match(avisos[0], /histórico.*USDT/i);
});

test('histórico do dólar que não alcança o início avisa', async () => {
  const inicio = '2025-01-01';
  const mapa = mapaBtc();
  mapa[klines('BTCBRL', inicio)] = [vela('2025-01-01', '200000'), vela('2026-01-12', '300000')];
  const { avisos } = await carregar(mapa, ['BTC'], { inicio });
  assert.equal(avisos.length, 1);
  assert.match(avisos[0], /dólar.*09\/01\/2026/i);
});

test('histórico de moeda indisponível avisa e fica nulo', async () => {
  const mapa = mapaBtc();
  delete mapa[klines('BTCBRL')];
  const { cot, avisos } = await carregar(mapa, ['BTC']);
  assert.deepEqual(cot.history.coins.BTC, [null, null]);
  assert.ok(avisos.some((a) => a.includes('BTC')));
});

test('histórico com mais de 1000 dias é buscado em páginas', async () => {
  const primeiro = dia(INICIO);
  const DIA = 86400000;
  const pagina = Array.from({ length: 1000 }, (_, i) => [primeiro + i * DIA, '1', '1', '1', '10', '1']);
  const mapa = mapaBtc();
  mapa[klines('BTCBRL')] = pagina;
  mapa[`${BINANCE}/klines?symbol=BTCBRL&interval=1d&limit=1000&startTime=${primeiro + 1000 * DIA}`] =
    [[primeiro + 1000 * DIA, '1', '1', '1', '20', '1']];
  const { cot } = await carregar(mapa, ['BTC']);
  assert.equal(cot.history.dates.length, 1001);
  assert.equal(cot.history.coins.BTC.at(-1), 20);
});

test('BRL não é consultado; USD e USDT usam o dólar', async () => {
  const { buscar, chamadas } = falso(mapaBtc());
  const { cot, avisos } = await carregarCotacoes({ moedas: ['BRL', 'usd', 'USDT', 'btc', 'BTC'], inicio: INICIO, metaBtc: 0.5, buscar });
  assert.deepEqual(cot.prices.USD, { brl: 5.6603, usd: 1, ok: true });
  assert.deepEqual(cot.prices.USDT, { brl: 5.6603, usd: 1, ok: true });
  assert.deepEqual(Object.keys(cot.prices).sort(), ['BTC', 'USD', 'USDT']);
  assert.deepEqual(Object.keys(cot.history.coins), ['BTC']);
  assert.equal(cot.metaBtc, 0.5);
  assert.deepEqual(avisos, []);
  assert.equal(chamadas.length, 4);
  assert.ok(chamadas.every((c) => c.opcoes.signal instanceof AbortSignal));
});

test('o motor avalia a carteira com a cotação devolvida', async () => {
  const { cot } = await carregar(mapaBtc(), ['BTC'], { metaBtc: 1 });
  const pf = { holdings: { BTC: { qtd: 0.5, custoBRL: 100000, realizadoBRL: 0 } }, aportadoBRL: 100000, taxasBRL: 0 };
  const v = valuate(pf, cot, { moeda: 'BRL', usdbrl: cot.usdbrl });
  assert.equal(v.patrimonio, 150000);
  assert.equal(v.btc.metaPct, 0.5);
});

test('par em BRL listado depois do início é completado por USDT', async () => {
  const mapa = mapaBtc();
  mapa[klines('BTCBRL')] = [vela('2026-01-12', '300000')];
  mapa[klines('BTCUSDT')] = [vela('2026-01-10', '50000'), vela('2026-01-11', '51000'), vela('2026-01-12', '52000')];
  mapa[klines('USDTBRL')] = [vela('2026-01-10', '5'), vela('2026-01-11', '5'), vela('2026-01-12', '5')];
  const { cot, avisos } = await carregar(mapa, ['BTC']);
  assert.deepEqual(cot.history.coins.BTC, [250000, 255000, 300000]);
  assert.equal(priceOn(cot, 'BTC', '2026-01-10'), 250000);
  assert.deepEqual(avisos, []);
});

test('começo sem cobertura avisa com a moeda e a data', async () => {
  const mapa = mapaBtc();
  mapa[klines('BTCBRL')] = [vela('2026-01-12', '300000')];
  const { avisos } = await carregar(mapa, ['BTC']);
  assert.equal(avisos.length, 1);
  assert.match(avisos[0], /BTC.*começa em 12\/01\/2026/);
});

test('par em BRL que parou é completado por USDT', async () => {
  const mapa = mapaBtc();
  mapa[DOLAR_HIST] = [cotacaoDoDia('2026-01-20', '5.70'), cotacaoDoDia('2026-01-10', '5.60')];
  mapa[klines('BTCBRL')] = [vela('2026-01-10', '290000')];
  mapa[klines('BTCUSDT')] = [vela('2026-01-10', '50000'), vela('2026-01-20', '52000')];
  mapa[klines('USDTBRL')] = [vela('2026-01-10', '5'), vela('2026-01-20', '5')];
  const { cot, avisos } = await carregar(mapa, ['BTC']);
  assert.deepEqual(cot.history.coins.BTC, [290000, 260000]);
  assert.deepEqual(avisos, []);
});

test('fim sem cobertura avisa com a moeda e a data', async () => {
  const mapa = mapaBtc();
  mapa[DOLAR_HIST] = [cotacaoDoDia('2026-01-20', '5.70'), cotacaoDoDia('2026-01-10', '5.60')];
  mapa[klines('BTCBRL')] = [vela('2026-01-10', '290000'), vela('2026-01-11', '295000')];
  const { avisos } = await carregar(mapa, ['BTC']);
  assert.equal(avisos.length, 1);
  assert.match(avisos[0], /BTC.*vai até 11\/01\/2026/);
});

test('USDTBRL que cobre menos que a moeda avisa', async () => {
  const mapa = mapaBtc();
  mapa[ticker('ETHUSDT')] = { price: '1600' };
  mapa[ticker('USDTBRL')] = { price: '5.50' };
  mapa[klines('ETHUSDT')] = [vela('2026-01-10', '1000'), vela('2026-01-12', '1100')];
  mapa[klines('USDTBRL')] = [vela('2026-01-12', '5')];
  const { cot, avisos } = await carregar(mapa, ['ETH']);
  assert.deepEqual(cot.history.coins.ETH, [null, 5500]);
  assert.equal(avisos.length, 1);
  assert.match(avisos[0], /ETH.*começa em 12\/01\/2026/);
});

test('histórico do dólar pelo USDT que começa tarde ou para avisa', async () => {
  const mapa = mapaBtc();
  delete mapa[DOLAR_HIST];
  mapa[klines('USDTBRL')] = [vela('2026-01-11', '5.40')];
  mapa[klines('BTCBRL')] = [vela('2026-01-10', '290000'), vela('2026-01-25', '300000')];
  const { avisos } = await carregar(mapa, ['BTC']);
  assert.ok(avisos.some((a) => /dólar.*começa em 11\/01\/2026/.test(a)));
  assert.ok(avisos.some((a) => /dólar.*vai até 11\/01\/2026/.test(a)));
});

test('início em fim de semana usa o dólar do último dia útil anterior', async () => {
  const mapa = mapaBtc();
  mapa[DOLAR_HIST] = [cotacaoDoDia('2026-01-12', '5.20'), cotacaoDoDia('2026-01-09', '5.10'), cotacaoDoDia('2026-01-08', '5.00')];
  mapa[DOLAR_HOJE] = dolarHoje('6');
  const { cot, avisos } = await carregar(mapa, ['BTC']);
  assert.equal(cot.history.dates[0], INICIO);
  assert.deepEqual(cot.history.usdbrl, [5.1, null, 5.2]);
  assert.equal(priceOn(cot, 'USD', INICIO), 5.1);
  assert.deepEqual(avisos, []);
});

test('sem dólar anterior ao início avisa mesmo com poucos dias de diferença', async () => {
  const mapa = mapaBtc();
  mapa[DOLAR_HIST] = [cotacaoDoDia('2026-01-12', '5.20')];
  const { avisos } = await carregar(mapa, ['BTC']);
  assert.equal(avisos.length, 1);
  assert.match(avisos[0], /dólar.*começa em 12\/01\/2026/);
});
