// Preços de hoje e histórico diário, no formato `cot` que o motor lê.
// Nunca lança por falha de rede ou de formato: o que faltar fica null e vira aviso.

const BINANCE = 'https://data-api.binance.vision/api/v3';
const AWESOME = 'https://economia.awesomeapi.com.br/json';
const LIMITE_MS = 10000;
const DIA_MS = 86400000;
const VELAS_POR_PAGINA = 1000;
const MAX_PAGINAS = 10;
const FOLGA_DOLAR_MS = 7 * DIA_MS; // fins de semana e feriados não contam como falta

const diaUTC = (ms) => new Date(ms).toISOString().slice(0, 10);
const dataBr = (dia) => dia.split('-').reverse().join('/');
const usaDolar = (m) => m === 'USD' || m === 'USDT';

// Número finito e positivo, ou null.
function positivo(v) {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
}

// Guarda o resultado para não repetir a mesma consulta.
function umaVez(f) {
  let promessa;
  return () => (promessa ??= f());
}

async function lerJson(buscar, url) {
  try {
    const r = await buscar(url, { signal: AbortSignal.timeout(LIMITE_MS) });
    return r.ok ? await r.json() : null;
  } catch {
    return null;
  }
}

async function precoPar(buscar, par) {
  const r = await lerJson(buscar, `${BINANCE}/ticker/price?symbol=${encodeURIComponent(par)}`);
  return positivo(r?.price);
}

// Map dia -> fechamento diário a partir de inicioMs, ou null se nada veio.
async function fechamentos(buscar, par, inicioMs) {
  const serie = new Map();
  let desde = inicioMs;
  for (let pagina = 0; pagina < MAX_PAGINAS; pagina++) {
    const velas = await lerJson(buscar,
      `${BINANCE}/klines?symbol=${encodeURIComponent(par)}&interval=1d&limit=${VELAS_POR_PAGINA}&startTime=${desde}`);
    // Falha no meio da paginação invalida a série: um histórico cortado repetiria um preço velho.
    if (!Array.isArray(velas)) return null;
    for (const v of velas) {
      const abertura = positivo(v?.[0]);
      const fechamento = positivo(v?.[4]);
      if (abertura !== null && fechamento !== null) serie.set(diaUTC(abertura), fechamento);
    }
    if (velas.length < VELAS_POR_PAGINA) break;
    const ultima = positivo(velas.at(-1)?.[0]);
    if (ultima === null || ultima < desde) break;
    desde = ultima + DIA_MS;
  }
  return serie.size ? serie : null;
}

async function dolarDeHoje(buscar, usdtHoje) {
  const r = await lerJson(buscar, `${AWESOME}/last/USD-BRL`);
  const bid = positivo(r?.USDBRL?.bid);
  if (bid !== null) return { valor: bid, aviso: null };
  const usdt = await usdtHoje();
  return {
    valor: usdt,
    aviso: usdt !== null
      ? 'Cotação do dólar indisponível; usando o preço do USDT.'
      : 'Cotação do dólar indisponível, inclusive pelo preço do USDT.',
  };
}

async function dolarHistorico(buscar, inicio, inicioMs, usdtHistorico) {
  const lista = await lerJson(buscar, `${AWESOME}/daily/USD-BRL/360`);
  const serie = new Map();
  let maisAntigo = Infinity;
  // A lista vem do mais novo ao mais antigo: o primeiro de cada dia é o que vale.
  for (const item of Array.isArray(lista) ? lista : []) {
    const segundos = positivo(item?.timestamp);
    const bid = positivo(item?.bid);
    if (segundos === null || bid === null || segundos > 1e11) continue;
    const ms = segundos * 1000;
    maisAntigo = Math.min(maisAntigo, ms);
    const dia = diaUTC(ms);
    if (dia >= inicio && !serie.has(dia)) serie.set(dia, bid);
  }
  if (maisAntigo !== Infinity) {
    const aviso = maisAntigo - inicioMs > FOLGA_DOLAR_MS
      ? `Histórico do dólar só começa em ${dataBr(diaUTC(maisAntigo))}; antes disso vale a cotação de hoje.`
      : null;
    return { serie, aviso };
  }
  const usdt = await usdtHistorico();
  return {
    serie: usdt ?? new Map(),
    aviso: usdt
      ? 'Histórico do dólar indisponível; usando o histórico do USDT.'
      : 'Histórico do dólar indisponível, inclusive pelo USDT.',
  };
}

// Preço em BRL: par <M>BRL; sem ele, <M>USDT vezes USDTBRL.
async function precoDeHoje(buscar, moeda, usdtHoje) {
  const direto = await precoPar(buscar, `${moeda}BRL`);
  if (direto !== null) return direto;
  const emUsdt = await precoPar(buscar, `${moeda}USDT`);
  if (emUsdt === null) return null;
  const usdt = await usdtHoje();
  return usdt === null ? null : emUsdt * usdt;
}

async function historicoDaMoeda(buscar, moeda, inicioMs, usdtHistorico) {
  const direto = await fechamentos(buscar, `${moeda}BRL`, inicioMs);
  if (direto) return direto;
  const emUsdt = await fechamentos(buscar, `${moeda}USDT`, inicioMs);
  if (!emUsdt) return null;
  const usdt = await usdtHistorico();
  if (!usdt) return null;
  const serie = new Map();
  for (const [dia, v] of emUsdt) if (usdt.has(dia)) serie.set(dia, v * usdt.get(dia));
  return serie.size ? serie : null;
}

export async function carregarCotacoes({ moedas, inicio, metaBtc, buscar = fetch }) {
  const pedidas = [...new Set((moedas ?? []).map((m) => String(m ?? '').trim().toUpperCase()))]
    .filter((m) => m && m !== 'BRL');
  const cripto = pedidas.filter((m) => !usaDolar(m));
  const inicioMs = Date.parse(`${inicio}T00:00:00Z`);
  const comHistorico = Number.isFinite(inicioMs);
  const usdtHoje = umaVez(() => precoPar(buscar, 'USDTBRL'));
  const usdtHistorico = umaVez(() => fechamentos(buscar, 'USDTBRL', inicioMs));

  const [dolar, precos, dolarDias, series] = await Promise.all([
    dolarDeHoje(buscar, usdtHoje),
    Promise.all(cripto.map((m) => precoDeHoje(buscar, m, usdtHoje))),
    comHistorico ? dolarHistorico(buscar, inicio, inicioMs, usdtHistorico) : { serie: new Map(), aviso: null },
    Promise.all(cripto.map((m) => (comHistorico ? historicoDaMoeda(buscar, m, inicioMs, usdtHistorico) : null))),
  ]);

  const usdbrl = dolar.valor;
  const avisos = [];
  if (dolar.aviso) avisos.push(dolar.aviso);

  const prices = {};
  for (const m of pedidas.filter(usaDolar)) {
    prices[m] = { brl: usdbrl, usd: usdbrl === null ? null : 1, ok: usdbrl !== null };
  }
  cripto.forEach((m, i) => {
    const brl = precos[i];
    prices[m] = { brl, usd: brl === null || usdbrl === null ? null : brl / usdbrl, ok: brl !== null };
    if (brl === null) avisos.push(`Sem preço para ${m}.`);
  });

  if (!comHistorico) avisos.push('Data inicial inválida; histórico não carregado.');
  if (dolarDias.aviso) avisos.push(dolarDias.aviso);
  if (comHistorico) {
    cripto.forEach((m, i) => { if (!series[i]) avisos.push(`Sem histórico de preços para ${m}.`); });
  }

  const dates = [...new Set([dolarDias.serie, ...series].flatMap((s) => (s ? [...s.keys()] : [])))]
    .filter((d) => d >= inicio)
    .sort();
  const alinhar = (serie) => dates.map((d) => serie?.get(d) ?? null);
  const coins = Object.fromEntries(cripto.map((m, i) => [m, alinhar(series[i])]));

  return {
    cot: {
      prices,
      usdbrl,
      metaBtc: metaBtc > 0 ? metaBtc : null,
      history: { dates, usdbrl: alinhar(dolarDias.serie), coins },
    },
    avisos,
  };
}
