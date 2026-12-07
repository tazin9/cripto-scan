// Motor de cálculo do dashboard Carteira Cripto. Sem DOM: só funções puras.
// Valores internos sempre em BRL; a tela converte para USD dividindo pela cotação escolhida.

const EPS = 1e-12;

export function parseNum(s) {
  if (s === null || s === undefined) return null;
  if (typeof s === 'number') return Number.isFinite(s) ? s : null;
  let t = String(s).trim().replace(/\s/g, '').replace(/^R\$|^US\$|^\$/, '');
  if (t === '') return null;
  if (!/^-?[\d.,]+$/.test(t)) return null;
  if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.');
  else if ((t.match(/\./g) || []).length > 1) t = t.replace(/\./g, '');
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

const pad = (n) => String(n).padStart(2, '0');

// Devolve {key:'AAAA-MM-DD', ts:'AAAA-MM-DD hh:mm:ss'} sem conversão de fuso, ou null.
export function parseDate(s) {
  if (s === null || s === undefined) return null;
  const str = String(s).trim();
  let m = str.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/);
  if (m) {
    const [, d, mo, y, h = '0', mi = '0', se = '0'] = m;
    if (+mo < 1 || +mo > 12 || +d < 1 || +d > 31) return null;
    const key = `${y}-${pad(mo)}-${pad(d)}`;
    return { key, ts: `${key} ${pad(h)}:${pad(mi)}:${pad(se)}` };
  }
  const serial = parseNum(str);
  if (serial !== null && serial > 20000 && serial < 100000) {
    const ms = Math.round((serial - 25569) * 86400000); // época do Sheets 1899-12-30
    const dt = new Date(ms);
    const key = `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;
    return { key, ts: `${key} ${pad(dt.getUTCHours())}:${pad(dt.getUTCMinutes())}:${pad(dt.getUTCSeconds())}` };
  }
  return null;
}

const TIPOS = ['Trade', 'Conversão', 'Depósito', 'Saque'];

// rows: valores de Transações!A:M, com a linha de cabeçalho.
export function parseTransacoes(rows) {
  const txs = [];
  const invalid = [];
  (rows || []).slice(1).forEach((r, i) => {
    const row = i + 2;
    const c = (k) => (r[k] === undefined || r[k] === null ? '' : String(r[k]).trim());
    if (r.every((v) => String(v ?? '').trim() === '')) return;
    const id = c(0);
    const date = parseDate(c(1));
    const tipo = c(3);
    const par = c(4).toUpperCase();
    const fail = (reason) => invalid.push({ row, id, reason });
    if (!id) return fail('sem Nº ordem');
    if (!date) return fail('data ilegível');
    if (!TIPOS.includes(tipo)) return fail(`tipo desconhecido "${tipo}"`);
    if (!par) return fail('sem Par');
    const [base, quote = null] = par.split('/');
    const qtd = parseNum(c(7));
    const total = parseNum(c(8));
    const taxa = c(9) === '' ? 0 : parseNum(c(9));
    const moedaTaxa = c(10).toUpperCase();
    if (qtd === null || qtd < 0) return fail('quantidade ilegível');
    if (taxa === null || taxa < 0) return fail('taxa ilegível');
    if (taxa > 0 && !moedaTaxa) return fail('taxa sem moeda');
    let lado = c(5);
    if (tipo === 'Trade' || tipo === 'Conversão') {
      if (!quote) return fail('par sem moeda cotada');
      if (lado !== 'Compra' && lado !== 'Venda') return fail('lado deve ser Compra ou Venda');
      if (total === null || total < 0) return fail('total ilegível');
    }
    txs.push({
      id, date, tipo, base, quote, lado, qtd, total, taxa, moedaTaxa,
      conta: c(2), preco: parseNum(c(6)), link: c(11), obs: c(12),
    });
  });
  // No mesmo horário, o depósito vem primeiro: a compra que ele pagou precisa achar o saldo e o custo.
  const depois = (t) => (t.tipo === 'Depósito' ? 0 : 1);
  txs.sort((a, b) => (a.date.ts < b.date.ts ? -1 : a.date.ts > b.date.ts ? 1 : depois(a) - depois(b)));
  return { txs, invalid };
}

// rows: valores de Cotações!A1:T.
export function parseCotacoes(rows) {
  rows = rows || [];
  const prices = {};
  for (let i = 1; i < rows.length; i++) {
    const m = String(rows[i]?.[0] ?? '').trim().toUpperCase();
    if (!m) continue;
    const brl = parseNum(rows[i][1]);
    const usd = parseNum(rows[i][2]);
    const ok = brl !== null && usd !== null && String(rows[i][3] ?? '').trim() === 'ok';
    prices[m] = { brl, usd, ok };
  }
  const usdbrl = parseNum(rows[0]?.[6]);
  const meta = parseNum(rows[1]?.[6]);
  const coins = {};
  const coinCols = [];
  for (let col = 10; col < 20; col++) {
    const name = String(rows[0]?.[col] ?? '').trim().toUpperCase();
    if (name) { coinCols.push([col, name]); coins[name] = []; }
  }
  const dates = [];
  const usd = [];
  for (let i = 2; i < rows.length; i++) {
    const d = parseDate(rows[i]?.[8]);
    if (!d) continue;
    dates.push(d.key);
    usd.push(parseNum(rows[i][9]));
    for (const [col, name] of coinCols) coins[name].push(parseNum(rows[i][col]));
  }
  return {
    prices, usdbrl, metaBtc: meta && meta > 0 ? meta : null,
    history: { dates, usdbrl: usd, coins },
  };
}

const isUsdLike = (m) => m === 'USD' || m === 'USDT';

// Preço em BRL de uma moeda num dia (último fechamento até aquele dia; senão o de hoje).
export function priceOn(cot, moeda, dayKey) {
  if (moeda === 'BRL') return 1;
  const h = cot.history;
  const series = isUsdLike(moeda) ? h.usdbrl : h.coins[moeda];
  if (series && dayKey) {
    let best = null;
    for (let i = 0; i < h.dates.length; i++) {
      if (h.dates[i] > dayKey) break;
      if (series[i] !== null && series[i] !== undefined) best = series[i];
    }
    if (best !== null) return best;
  }
  if (isUsdLike(moeda)) return cot.usdbrl ?? cot.prices[moeda]?.brl ?? null;
  return cot.prices[moeda]?.brl ?? null;
}

function newState() {
  return { h: {}, aportadoBRL: 0, taxasBRL: 0 };
}
function hold(st, m) {
  return (st.h[m] ||= { qtd: 0, custoBRL: 0, realizadoBRL: 0 });
}
const avg = (x) => (x.qtd > EPS ? x.custoBRL / x.qtd : 0);

// Tira q unidades de m pelo preço médio; devolve o custo que saiu.
function takeOut(st, m, q) {
  const x = hold(st, m);
  const c = avg(x) * q;
  x.qtd -= q;
  x.custoBRL -= c;
  if (Math.abs(x.qtd) < EPS) { x.qtd = 0; x.custoBRL = 0; }
  return c;
}

function apply(st, tx, cot) {
  const day = tx.date.key;
  const valBRL = (m, q) => (m === 'BRL' ? q : q * (priceOn(cot, m, day) ?? 0));
  if (tx.taxa > 0) st.taxasBRL += valBRL(tx.moedaTaxa, tx.taxa);

  if (tx.tipo === 'Depósito') {
    const x = hold(st, tx.base);
    x.qtd += tx.qtd;
    x.custoBRL += valBRL(tx.base, tx.qtd);
    if (tx.base === 'BRL') st.aportadoBRL += tx.qtd;
    if (tx.taxa > 0) takeOut(st, tx.moedaTaxa, tx.taxa);
    return;
  }
  if (tx.tipo === 'Saque') {
    takeOut(st, tx.base, tx.qtd);
    if (tx.base === 'BRL') st.aportadoBRL -= tx.qtd;
    if (tx.taxa > 0) takeOut(st, tx.moedaTaxa, tx.taxa);
    return;
  }
  const { base, quote } = tx;
  if (tx.lado === 'Compra') {
    let custo = takeOut(st, quote, tx.total);
    const b = hold(st, base);
    b.qtd += tx.qtd;
    if (tx.taxa > 0) {
      if (tx.moedaTaxa === base) b.qtd -= tx.taxa; // taxa na moeda recebida: menos qtd, mesmo custo
      else custo += takeOut(st, tx.moedaTaxa, tx.taxa); // custo da taxa vai para a moeda comprada
    }
    b.custoBRL += custo;
  } else {
    const custoSaida = takeOut(st, base, tx.qtd);
    let recebido = tx.total;
    let custoTaxa = 0;
    if (tx.taxa > 0) {
      if (tx.moedaTaxa === quote) recebido -= tx.taxa;
      else custoTaxa = takeOut(st, tx.moedaTaxa, tx.taxa);
    }
    const valor = valBRL(quote, recebido);
    const q = hold(st, quote);
    q.qtd += recebido;
    q.custoBRL += valor;
    hold(st, base).realizadoBRL += valor - custoSaida - custoTaxa;
  }
}

export function computePortfolio(txs, cot, untilDayKey = null) {
  const st = newState();
  for (const tx of txs) {
    if (untilDayKey && tx.date.key > untilDayKey) break;
    apply(st, tx, cot);
  }
  const negativos = Object.entries(st.h)
    .filter(([, x]) => x.qtd < -1e-9)
    .map(([m, x]) => ({ moeda: m, qtd: x.qtd }));
  return { holdings: st.h, aportadoBRL: st.aportadoBRL, taxasBRL: st.taxasBRL, negativos };
}

// opts: {moeda: 'BRL'|'USD', usdbrl: número (cotação escolhida no topo)}
export function valuate(pf, cot, opts) {
  const f = opts.moeda === 'USD' ? 1 / opts.usdbrl : 1;
  const linhas = [];
  const naoEncontradas = [];
  let patrimonioBRL = 0;
  for (const [m, x] of Object.entries(pf.holdings)) {
    if (Math.abs(x.qtd) < 1e-12 && Math.abs(x.realizadoBRL) < 1e-9) continue;
    const p = cot.prices[m];
    const precoBRL = m === 'BRL' ? 1 : isUsdLike(m) ? opts.usdbrlAuto ?? cot.usdbrl : p?.ok ? p.brl : null;
    if (precoBRL === null || precoBRL === undefined) naoEncontradas.push(m);
    const valorBRL = precoBRL !== null && precoBRL !== undefined && x.qtd > 0 ? x.qtd * precoBRL : null;
    if (valorBRL !== null) patrimonioBRL += valorBRL;
    const naoRealizadoBRL = valorBRL !== null ? valorBRL - x.custoBRL : null;
    linhas.push({
      moeda: m, qtd: x.qtd,
      custo: x.custoBRL * f,
      precoMedio: x.qtd > EPS ? (x.custoBRL / x.qtd) * f : null,
      preco: precoBRL !== null && precoBRL !== undefined ? precoBRL * f : null,
      valor: valorBRL !== null ? valorBRL * f : null,
      naoRealizado: naoRealizadoBRL !== null ? naoRealizadoBRL * f : null,
      naoRealizadoPct: naoRealizadoBRL !== null && x.custoBRL > EPS ? naoRealizadoBRL / x.custoBRL : null,
      realizado: x.realizadoBRL * f,
      resultado: ((naoRealizadoBRL ?? 0) + x.realizadoBRL) * f,
    });
  }
  linhas.sort((a, b) => (b.valor ?? -1) - (a.valor ?? -1));
  const alocacao = linhas
    .filter((l) => l.valor > 0)
    .map((l) => ({ moeda: l.moeda, valor: l.valor, pct: l.valor / (patrimonioBRL * f) }));
  const lucroBRL = patrimonioBRL - pf.aportadoBRL;
  const b = pf.holdings.BTC;
  const btcPreco = cot.prices.BTC?.ok ? cot.prices.BTC.brl : null;
  return {
    patrimonio: patrimonioBRL * f,
    aportado: pf.aportadoBRL * f,
    lucro: lucroBRL * f,
    lucroPct: pf.aportadoBRL > EPS ? lucroBRL / pf.aportadoBRL : null,
    taxas: pf.taxasBRL * f,
    taxasPct: pf.aportadoBRL > EPS ? pf.taxasBRL / pf.aportadoBRL : null,
    linhas, alocacao, naoEncontradas,
    btc: b ? {
      qtd: b.qtd, sats: Math.round(b.qtd * 1e8),
      precoMedio: b.qtd > EPS ? (b.custoBRL / b.qtd) * f : null,
      preco: btcPreco !== null ? btcPreco * f : null,
      metaPct: cot.metaBtc ? b.qtd / cot.metaBtc : null,
    } : null,
  };
}

// Patrimônio e aportado em BRL em cada dia do histórico, com a cotação do dólar do dia.
export function history(txs, cot) {
  const out = [];
  const h = cot.history;
  for (let i = 0; i < h.dates.length; i++) {
    const day = h.dates[i];
    const pf = computePortfolio(txs, cot, day);
    let valor = 0;
    for (const [m, x] of Object.entries(pf.holdings)) {
      if (x.qtd <= 0) continue;
      const p = priceOn(cot, m, day);
      if (p !== null) valor += x.qtd * p;
    }
    out.push({ date: day, valorBRL: valor, aportadoBRL: pf.aportadoBRL, usdbrl: priceOn(cot, 'USD', day) });
  }
  return out;
}
