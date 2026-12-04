// Preços de hoje e histórico diário, no formato `cot` que o motor lê.
// Nunca lança por falha de rede ou de formato: o que faltar fica null e vira aviso.

const BINANCE = 'https://data-api.binance.vision/api/v3';
const AWESOME = 'https://economia.awesomeapi.com.br/json';
const LIMITE_MS = 10000;
const DIA_MS = 86400000;
const VELAS_POR_PAGINA = 1000;
const MAX_PAGINAS = 10;
// Atraso aceito no fim de uma série antes de considerá-la parada.
const FOLGA_FIM_MOEDA = 2;
const FOLGA_FIM_DOLAR = 7; // fins de semana e feriados

const diaUTC = (ms) => new Date(ms).toISOString().slice(0, 10);
const dataBr = (dia) => dia.split('-').reverse().join('/');
const usaDolar = (m) => m === 'USD' || m === 'USDT';

// Primeiro dia da série se ela começa depois do início; último se ela para bem antes do fim.
function falhas(serie, inicio, fim, folgaDias) {
  const dias = [...serie.keys()].sort();
  const limite = diaUTC(Date.parse(`${fim}T00:00:00Z`) - folgaDias * DIA_MS);
  return {
    comecaEm: dias[0] > inicio ? dias[0] : null,
    terminaEm: dias.at(-1) < limite ? dias.at(-1) : null,
  };
}

function avisosDeCobertura(nome, valorDeHoje, { comecaEm, terminaEm }) {
  const avisos = [];
  if (comecaEm) avisos.push(`Histórico ${nome} só começa em ${dataBr(comecaEm)}; antes disso vale ${valorDeHoje}.`);
  if (terminaEm) avisos.push(`Histórico ${nome} só vai até ${dataBr(terminaEm)}; depois disso o último valor se repete.`);
  return avisos;
}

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

async function dolarHistorico(buscar, inicio, usdtHistorico) {
  const lista = await lerJson(buscar, `${AWESOME}/daily/USD-BRL/360`);
  const serie = new Map();
  let anterior = null; // cotação mais nova antes do início
  // A lista vem do mais novo ao mais antigo: o primeiro de cada dia é o que vale.
  for (const item of Array.isArray(lista) ? lista : []) {
    const segundos = positivo(item?.timestamp);
    const bid = positivo(item?.bid);
    if (segundos === null || bid === null || segundos > 1e11) continue;
    const dia = diaUTC(segundos * 1000);
    if (dia < inicio) {
      if (!anterior || dia > anterior.dia) anterior = { dia, bid };
    } else if (!serie.has(dia)) serie.set(dia, bid);
  }
  // Início em fim de semana ou feriado: vale o último dia útil anterior.
  if (anterior && !serie.has(inicio)) serie.set(inicio, anterior.bid);
  if (serie.size) return { serie, aviso: null };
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

// <M>USDT vezes USDTBRL do mesmo dia.
async function historicoPorUsdt(buscar, moeda, inicioMs, usdtHistorico) {
  const emUsdt = await fechamentos(buscar, `${moeda}USDT`, inicioMs);
  if (!emUsdt) return null;
  const usdt = await usdtHistorico();
  if (!usdt) return null;
  const serie = new Map();
  for (const [dia, v] of emUsdt) if (usdt.has(dia)) serie.set(dia, v * usdt.get(dia));
  return serie.size ? serie : null;
}

// Se o par em BRL falta, começa tarde ou parou, completa os dias vazios por USDT.
async function completarHistorico(buscar, moeda, direto, { inicio, inicioMs, fim, usdtHistorico }) {
  if (direto) {
    const { comecaEm, terminaEm } = falhas(direto, inicio, fim, FOLGA_FIM_MOEDA);
    if (!comecaEm && !terminaEm) return direto;
  }
  const cruzado = await historicoPorUsdt(buscar, moeda, inicioMs, usdtHistorico);
  return cruzado ? new Map([...cruzado, ...(direto ?? [])]) : direto;
}

// Dia mais recente entre as séries.
const ultimoDia = (series) => series.flatMap((s) => (s ? [...s.keys()] : [])).sort().at(-1);

export async function carregarCotacoes({ moedas, inicio, metaBtc, buscar = fetch }) {
  const pedidas = [...new Set((moedas ?? []).map((m) => String(m ?? '').trim().toUpperCase()))]
    .filter((m) => m && m !== 'BRL');
  const cripto = pedidas.filter((m) => !usaDolar(m));
  const inicioMs = Date.parse(`${inicio}T00:00:00Z`);
  const comHistorico = Number.isFinite(inicioMs);
  const usdtHoje = umaVez(() => precoPar(buscar, 'USDTBRL'));
  const usdtHistorico = umaVez(() => fechamentos(buscar, 'USDTBRL', inicioMs));

  const [dolar, precos, dolarDias, diretos] = await Promise.all([
    dolarDeHoje(buscar, usdtHoje),
    Promise.all(cripto.map((m) => precoDeHoje(buscar, m, usdtHoje))),
    comHistorico ? dolarHistorico(buscar, inicio, usdtHistorico) : { serie: new Map(), aviso: null },
    Promise.all(cripto.map((m) => (comHistorico ? fechamentos(buscar, `${m}BRL`, inicioMs) : null))),
  ]);
  const periodo = { inicio, inicioMs, fim: ultimoDia([dolarDias.serie, ...diretos]) ?? inicio, usdtHistorico };
  const series = await Promise.all(
    cripto.map((m, i) => (comHistorico ? completarHistorico(buscar, m, diretos[i], periodo) : null)),
  );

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
  const fim = ultimoDia([dolarDias.serie, ...series]);
  if (dolarDias.serie.size) {
    avisos.push(...avisosDeCobertura('do dólar', 'a cotação de hoje', falhas(dolarDias.serie, inicio, fim, FOLGA_FIM_DOLAR)));
  }
  if (comHistorico) {
    cripto.forEach((m, i) => {
      if (!series[i]) avisos.push(`Sem histórico de preços para ${m}.`);
      else avisos.push(...avisosDeCobertura(`de ${m}`, 'o preço de hoje', falhas(series[i], inicio, fim, FOLGA_FIM_MOEDA)));
    });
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
