// Tela da carteira. O cálculo é do motor; aqui só se lê o repositório e se desenha.
import { parseTransacoes, computePortfolio, valuate, history } from './engine.js';
import { linhasDeTransacoes } from './dados.js';
import { criarRepositorio } from './repositorio-memoria.js';
import { carregarCotacoes } from './precos.js';
import { moedasSemPrecoNoHistorico } from './historico.js';
import { ehPendente, imagemGuardada } from './formulario.js';
import { abrirNovaTransacao, abrirCorrecao, verComprovante, desenharFila } from './telas-envio.js';

// Só o acesso a localStorage já pode lançar (cookies bloqueados, iframe isolado).
function armazenamentoDoNavegador() {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}
const armazenamento = armazenamentoDoNavegador();

export const estado = { repo: criarRepositorio({ armazenamento }), carteiraId: null, admin: false };

const $ = (id) => document.getElementById(id);
// Tudo que vem dos registros e dos avisos passa por aqui antes de virar HTML.
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const preferencias = {
  ler(chave, padrao) {
    try {
      const v = armazenamento?.getItem(`cripto-scan:tela.${chave}`);
      return v ? JSON.parse(v) : padrao;
    } catch {
      return padrao;
    }
  },
  gravar(chave, valor) {
    try {
      armazenamento?.setItem(`cripto-scan:tela.${chave}`, JSON.stringify(valor));
    } catch {
      // Sem armazenamento: a preferência vale só até recarregar.
    }
  },
};

// ---- formatos ----
const nf = (d) => new Intl.NumberFormat('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d });
const temNumero = (v) => v !== null && v !== undefined && Number.isFinite(Number(v));
const money = (v, simbolo = 'R$') => (temNumero(v) ? `${simbolo} ${nf(2).format(v)}` : '—');
const sinal = (v) => (v > 0 ? '+' : v < 0 ? '−' : '');
const signed = (v) => (temNumero(v) ? sinal(v) + money(Math.abs(v)) : '—');
const pct = (v) => (temNumero(v) ? `${sinal(v)}${nf(2).format(Math.abs(v * 100))}%` : '—');
const qty = (v, m) => (temNumero(v) ? nf(m === 'BRL' || m === 'USD' || m === 'USDT' ? 2 : 8).format(v) : '—');
const cls = (v) => (v > 0 ? 'up' : v < 0 ? 'down' : '');

// ---- desenho ----
// O que está na tela: { carteira, registros, txs, invalidas, cot, avisos, hora }. cot null = preços a caminho.
let tela = null;

// Antes de os preços chegarem, o motor calcula com cotações vazias: só quantidades e aportado valem.
const semCotacoes = (metaBtc) => ({ prices: {}, usdbrl: null, metaBtc, history: { dates: [], usdbrl: [], coins: {} } });

function notas(lista) {
  $('notes').innerHTML = lista.map((n) => `<div class="note">${n}</div>`).join('');
}

function figura(id, texto, classe = '') {
  $(id).textContent = texto;
  $(id).className = `fig-v ${classe}`;
}

function legenda(id, texto, classe = '') {
  $(id).textContent = texto || ' ';
  $(id).className = `fig-s ${classe}`;
}

function desenhar() {
  const { registros, txs, invalidas, cot, avisos, hora } = tela;
  const pronto = cot !== null;
  const c = cot ?? semCotacoes(tela.carteira?.metaBtc ?? null);
  const pf = computePortfolio(txs, c);
  const v = valuate(pf, c, { moeda: 'BRL', usdbrl: c.usdbrl, usdbrlAuto: c.usdbrl });

  const btc = c.prices.BTC?.ok ? c.prices.BTC : null;
  $('t-btc').textContent = money(btc?.brl);
  $('t-btc-usd').textContent = btc?.usd ? money(btc.usd, 'US$') : '';
  $('t-usd').textContent = money(c.usdbrl);

  const msgs = pf.negativos.map((n) => `⚠ Falta lançar algum comprovante: o saldo de <b>${esc(n.moeda)}</b> está em ${esc(qty(n.qtd, n.moeda))}.`);
  if (invalidas.length) {
    msgs.push(`⚠ ${invalidas.length} transação(ões) fora dos totais: ${invalidas.map((i) => `${esc(i.id || 'sem nº')} (${esc(i.reason)})`).join('; ')}.`);
  }
  if (pronto) msgs.push(...avisos.map((a) => `⚠ ${esc(a)}`));
  else msgs.push('Buscando preços…');
  notas(msgs);

  desenharTotais(pf, v, pronto);

  const emRevisao = registros.filter((r) => r.estado === 'em_revisao' && !invalidas.some((i) => i.id === String(r.numOrdem).trim())).length;
  $('revisao').hidden = !emRevisao;
  $('revisao').textContent = emRevisao ? `Inclui ${emRevisao} transação(ões) em revisão` : '';

  desenharBtc(v, c, pronto);
  $('fees').innerHTML = pronto
    ? `Total pago em taxas: <b>${esc(money(v.taxas))}</b> · ${esc(nf(2).format((v.taxasPct || 0) * 100))}% do aportado`
    : '';
  desenharTabela(v, pronto);
  desenharPizza(v, pronto);
  desenharGrafico();
  desenharTransacoes(registros);
  $('foot').textContent = `Dados fictícios de demonstração.${hora ? ` Preços consultados às ${hora}.` : ''}`;
}

function desenharTotais(pf, v, pronto) {
  figura('f-apo', money(v.aportado));
  if (!pronto) {
    figura('f-pat', '—');
    figura('f-luc', '—');
    legenda('f-pat-s', 'buscando preços…');
    legenda('f-luc-s', '');
    return;
  }
  const comSaldo = v.linhas.filter((l) => l.qtd > 1e-12);
  const fora = comSaldo.filter((l) => l.preco === null).map((l) => l.moeda);
  // Se nada do que há na carteira tem preço, zero seria mentira: fica o traço.
  const semValor = fora.length > 0 && fora.length === comSaldo.length;
  const nomes = fora.join(', ');
  figura('f-pat', semValor ? '—' : money(v.patrimonio));
  legenda('f-pat-s', fora.length ? `Sem preço: ${nomes} ${fora.length > 1 ? 'ficaram' : 'ficou'} de fora.` : '', fora.length ? 'fora' : '');
  figura('f-luc', semValor ? '—' : signed(v.lucro), semValor ? '' : cls(v.lucro));
  if (fora.length) legenda('f-luc-s', `Incompleto: falta o preço de ${nomes}.`, 'fora');
  else legenda('f-luc-s', pct(v.lucroPct), cls(v.lucro));
}

function desenharBtc(v, cot, pronto) {
  const b = v.btc;
  $('btc').hidden = !(b && b.qtd > 0);
  if ($('btc').hidden) return;
  $('btc-q').innerHTML = `<small>Quantidade · ${esc(nf(0).format(b.sats))} sats</small>${esc(nf(8).format(b.qtd))} BTC`;
  $('btc-r').innerHTML = `<span>Preço médio<b>${esc(pronto ? money(b.precoMedio) : '—')}</b></span><span>Preço hoje<b>${esc(money(b.preco))}</b></span>`;
  $('goal').hidden = !b.metaPct;
  if (b.metaPct) {
    $('goal-l').textContent = `Meta ${nf(8).format(cot.metaBtc)} BTC · ${nf(1).format(b.metaPct * 100)}%`;
    $('goal-b').style.width = `${Math.min(100, b.metaPct * 100)}%`;
  }
}

function desenharTabela(v, pronto) {
  // Preço médio e resultado dependem de cotação; enquanto ela não chega, só a quantidade.
  const celula = (rotulo, texto, classe = '') => `<td data-l="${rotulo}" class="${classe}">${texto}</td>`;
  const linha = (l) => {
    const dep = (texto) => (pronto ? esc(texto) : '—');
    const naoRealizado = pronto && l.naoRealizado !== null
      ? `${esc(signed(l.naoRealizado))}<br><small>${esc(pct(l.naoRealizadoPct))}</small>` : '—';
    return `<tr><td>${esc(l.moeda)}</td>${celula('Qtd', esc(qty(l.qtd, l.moeda)))}${celula('Preço médio', dep(money(l.precoMedio)))}${
      celula('Hoje', dep(money(l.preco)))}${celula('Valor', dep(money(l.valor)))}${
      celula('Não realizado', naoRealizado, pronto ? cls(l.naoRealizado) : '')}${
      celula('Realizado', dep(signed(l.realizado)), pronto ? cls(l.realizado) : '')}</tr>`;
  };
  $('tab').innerHTML = v.linhas.length
    ? `<table class="stack"><thead><tr><th>Moeda</th><th>Qtd</th><th>Preço médio</th><th>Hoje</th><th>Valor</th><th>Não realizado</th><th>Realizado</th></tr></thead><tbody>${v.linhas.map(linha).join('')}</tbody></table>`
    : '<div class="empty">Nenhuma moeda ainda.</div>';
}

const CORES = ['var(--btc)', '#3d6fb6', '#8a8178', '#2f9e8f', '#c9a227', '#9c5bb5'];
function desenharPizza(v, pronto) {
  const a = pronto ? v.alocacao : [];
  if (!a.length) {
    $('pie').innerHTML = `<div class="empty">${pronto ? 'Nada para mostrar.' : 'Buscando preços…'}</div>`;
    return;
  }
  let ang = -Math.PI / 2;
  const R = 100, r = 62;
  const arcos = a.map((x, i) => {
    const abertura = Math.min(x.pct, 0.9999) * 2 * Math.PI, a0 = ang, a1 = ang + abertura;
    ang = a1;
    const p = (raio, t) => `${120 + raio * Math.cos(t)} ${120 + raio * Math.sin(t)}`;
    const grande = abertura > Math.PI ? 1 : 0;
    return `<path d="M${p(R, a0)}A${R} ${R} 0 ${grande} 1 ${p(R, a1)}L${p(r, a1)}A${r} ${r} 0 ${grande} 0 ${p(r, a0)}Z" fill="${CORES[i % CORES.length]}"/>`;
  }).join('');
  $('pie').innerHTML = `<div class="pie"><svg viewBox="0 0 240 240" role="img" aria-label="Alocação por moeda">${arcos}</svg><div class="legend">${
    a.map((x, i) => `<div><i style="background:${CORES[i % CORES.length]}"></i><span>${esc(x.moeda)}</span><span>${esc(money(x.valor))}</span><span>${esc(nf(1).format(x.pct * 100))}%</span></div>`).join('')}</div></div>`;
}

const PERIODOS = [['semana', 'Semana', 7], ['mes', 'Mês', 31], ['ano', 'Ano', 366], ['tudo', 'Tudo', 1e9]];
let periodo = preferencias.ler('periodo', 'tudo');
if (!PERIODOS.some((p) => p[0] === periodo)) periodo = 'tudo';

function desenharGrafico() {
  for (const b of $('periods').children) b.setAttribute('aria-pressed', b.dataset.p === periodo);
  const caixa = $('chart');
  if (!tela || !$('acc-line').open) return;
  if (!tela.cot) {
    caixa.innerHTML = '<div class="empty">Buscando preços…</div>';
    return;
  }
  const dias = PERIODOS.find((p) => p[0] === periodo)[2];
  const pts = history(tela.txs, tela.cot).filter((p) => p.valorBRL > 0 || p.aportadoBRL > 0).slice(-dias);
  // Com menos pontos que o período, confere tudo: o filtro acima pode ter escondido dias sem preço.
  const faltam = moedasSemPrecoNoHistorico(tela.txs, tela.cot, pts.length < dias ? '' : pts[0].date);
  if (faltam.length) {
    caixa.innerHTML = `<div class="empty">Histórico incompleto: falta o preço de ${esc(faltam.join(', '))}.</div>`;
    return;
  }
  if (pts.length < 2) {
    caixa.innerHTML = '<div class="empty">O histórico aparece a partir do segundo dia com cotação.</div>';
    return;
  }
  const W = caixa.clientWidth, H = caixa.clientHeight, L = 8, Rm = 96, T = 16, B = 28;
  const valores = pts.flatMap((p) => [p.valorBRL, p.aportadoBRL]);
  let lo = Math.min(...valores), hi = Math.max(...valores);
  const folga = (hi - lo) * 0.15 || hi * 0.05 || 1;
  lo = Math.max(0, lo - folga);
  hi += folga;
  const x = (i) => L + (i / (pts.length - 1)) * (W - L - Rm), y = (v) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);
  const traco = (k) => pts.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(p[k]).toFixed(1)}`).join('');
  const area = `${traco('valorBRL')}L${x(pts.length - 1)} ${H - B}L${x(0)} ${H - B}Z`;
  const { valorBRL, aportadoBRL } = pts.at(-1);
  const passo = Math.max(1, Math.ceil(pts.length / (W < 520 ? 3 : 6)));
  const datas = pts.map((p, i) => (i % passo === 0 || i === pts.length - 1)
    ? `<text x="${x(i)}" y="${H - 8}" text-anchor="${i === 0 ? 'start' : i === pts.length - 1 ? 'end' : 'middle'}">${esc(p.date.slice(8))}/${esc(p.date.slice(5, 7))}</text>` : '').join('');
  const alturaRotulo = (v, outro) => {
    let yy = y(v);
    if (Math.abs(yy - y(outro)) < 16) yy += yy < y(outro) ? -8 : 8;
    return yy + 4;
  };
  caixa.innerHTML = `<svg role="img" aria-label="Patrimônio e aportado no tempo">
    <path d="${area}" fill="var(--btc)" opacity=".14"/><path d="${traco('valorBRL')}" fill="none" stroke="var(--btc)" stroke-width="2.5"/>
    <path d="${traco('aportadoBRL')}" fill="none" stroke="var(--mute)" stroke-width="1.5" stroke-dasharray="5 4"/>
    <text x="${W - Rm + 8}" y="${alturaRotulo(valorBRL, aportadoBRL)}" style="fill:var(--ink);font-weight:600">Patrimônio</text>
    <text x="${W - Rm + 8}" y="${alturaRotulo(aportadoBRL, valorBRL)}">Aportado</text>${datas}</svg>`;
}

// ---- lista de transações ----
const SELOS = { em_revisao: () => 'Em revisão', aguardando_leitura: () => 'Aguardando leitura', recusada: (r) => `Recusada: ${r.motivo ?? ''}` };

export function descrever(r) {
  const [base, cotada = ''] = String(r.par ?? '').split('/');
  if (!r.tipo) return 'Comprovante enviado';
  if (r.tipo === 'Depósito' || r.tipo === 'Saque') return `${r.tipo} de ${qty(r.quantidade, base)} ${base}`;
  if (r.tipo === 'Conversão') return `Conversão de ${qty(r.total, cotada)} ${cotada} em ${qty(r.quantidade, base)} ${base}`;
  return `${r.lado} ${qty(r.quantidade, base)} ${base} por ${qty(r.total, cotada)} ${cotada}`;
}

// Data como no comprovante: só rearranja o texto, sem fuso.
export function quando(dataHora) {
  if (!dataHora) return 'sem data';
  const [data, hora = ''] = String(dataHora).split('T');
  return `${data.split('-').reverse().join('/')} ${hora.slice(0, 5)}`;
}

export function linkDoComprovante(r) {
  const c = String(r.comprovante ?? '');
  // Imagem guardada abre na própria tela: o navegador não navega para data:.
  if (imagemGuardada(c)) return `<button type="button" class="link" data-ver="${esc(r.id)}">comprovante</button>`;
  if (/^https:\/\//.test(c)) return `<a href="${esc(c)}" target="_blank" rel="noopener noreferrer">comprovante</a>`;
  return `<span class="d">${c ? 'com comprovante' : 'sem comprovante'}</span>`;
}

function desenharTransacoes(registros) {
  // Sem data (ainda não lida) vem primeiro; as pendentes e recusadas nunca saem da lista.
  const ordem = (r) => String(r.dataHora ?? '9999');
  const lista = [...registros]
    .sort((a, b) => ordem(b).localeCompare(ordem(a)))
    .filter((r, i) => i < 10 || r.estado !== 'aprovada');
  $('tx').innerHTML = lista.length ? lista.map((r) => {
    const selo = Object.hasOwn(SELOS, r.estado) ? `<span class="selo ${esc(r.estado)}">${esc(SELOS[r.estado](r))}</span>` : '';
    const detalhes = [r.numOrdem ? `Nº ${r.numOrdem}` : '', r.obs].filter(Boolean).join(' · ');
    const corrigir = estado.admin || ehPendente(r) ? `<button type="button" class="link" data-corrigir="${esc(r.id)}">Corrigir</button>` : '';
    return `<div class="tx-linha"><span class="d">${esc(quando(r.dataHora))}</span><span>${esc(descrever(r))}${selo}<small>${esc(detalhes)}</small>${corrigir}</span>${linkDoComprovante(r)}</div>`;
  }).join('') : '<div class="empty">Nenhuma transação lançada.</div>';
}

// ---- leitura ----
const ultimasCotacoes = new Map(); // pedido -> resultado, para redesenhar sem piscar
let vez = 0; // só a chamada mais nova de redesenhar pode escrever na tela

async function buscarCotacoes(pedido) {
  try {
    // Uma página pode trocar a fonte (preços fictícios) definindo globalThis.buscarPrecos antes deste módulo.
    return await carregarCotacoes({ ...pedido, buscar: globalThis.buscarPrecos ?? fetch });
  } catch {
    return { cot: semCotacoes(pedido.metaBtc), avisos: ['Não consegui carregar os preços.'] };
  }
}

const agoraHM = () => new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

export async function redesenhar() {
  const minha = ++vez;
  const carteiraId = estado.carteiraId;
  try {
    const [carteiras, registros] = await Promise.all([estado.repo.carteiras(), estado.repo.listar(carteiraId)]);
    if (minha !== vez) return;
    const carteira = carteiras.find((c) => c.id === carteiraId);
    const { txs, invalid } = parseTransacoes(linhasDeTransacoes(registros));
    const moedas = ['BTC', ...txs.flatMap((t) => [t.base, t.quote, t.moedaTaxa])].filter(Boolean);
    const pedido = {
      moedas: [...new Set(moedas)].sort(),
      inicio: txs[0]?.date.key ?? new Date().toISOString().slice(0, 10),
      metaBtc: carteira?.metaBtc ?? null,
    };
    const chave = JSON.stringify(pedido);
    const antes = ultimasCotacoes.get(chave);
    // Os registros aparecem já; os preços entram quando chegarem.
    tela = { carteira, registros, txs, invalidas: invalid, cot: null, avisos: [], hora: '', ...antes };
    desenhar();
    desenharFila($('fila')); // some sozinha quando não é administrador

    const resultado = { ...(await buscarCotacoes(pedido)), hora: agoraHM() };
    ultimasCotacoes.set(chave, resultado);
    if (minha !== vez) return;
    tela = { ...tela, ...resultado };
    desenhar();
  } catch (e) {
    if (minha !== vez) return;
    // Não deixa na tela números de outra carteira.
    tela = null;
    for (const id of ['f-pat', 'f-apo', 'f-luc']) figura(id, '—');
    for (const id of ['f-pat-s', 'f-luc-s']) legenda(id, '');
    for (const id of ['tab', 'pie', 'chart', 'tx', 'fees', 'foot']) $(id).innerHTML = '';
    $('btc').hidden = $('revisao').hidden = $('fila').hidden = true;
    notas([`⚠ Não consegui montar a carteira. ${esc(e?.message)}`]);
  }
}

// ---- controles ----
function ligarControles() {
  $('nova').onclick = abrirNovaTransacao;
  $('tx').onclick = (e) => {
    const { ver, corrigir } = e.target.dataset ?? {};
    const registro = tela?.registros.find((r) => r.id === (ver ?? corrigir));
    if (!registro) return;
    if (ver) verComprovante(registro.comprovante);
    else abrirCorrecao(registro);
  };
  $('carteira').onchange = (e) => {
    estado.carteiraId = e.target.value;
    preferencias.gravar('carteira', estado.carteiraId);
    redesenhar();
  };
  $('admin').checked = estado.admin;
  $('admin').onchange = (e) => {
    estado.admin = e.target.checked;
    redesenhar();
  };
  for (const id of ['acc-tab', 'acc-pie', 'acc-line']) {
    const el = $(id);
    el.open = preferencias.ler(id, el.open) === true;
    el.addEventListener('toggle', () => {
      preferencias.gravar(id, el.open);
      if (id === 'acc-line') desenharGrafico();
    });
  }
  $('periods').innerHTML = PERIODOS.map(([k, rotulo]) => `<button type="button" data-p="${k}">${rotulo}</button>`).join('');
  $('periods').onclick = (e) => {
    const p = e.target.dataset?.p;
    if (!p) return;
    periodo = p;
    preferencias.gravar('periodo', p);
    desenharGrafico();
  };
  new ResizeObserver(desenharGrafico).observe($('chart'));
}

// Sem await no topo do módulo: telas-envio.js importa este arquivo de volta.
async function iniciar() {
  ligarControles();
  $('sem-gravacao').hidden = estado.repo.persistente !== false;
  const carteiras = await estado.repo.carteiras();
  const salva = preferencias.ler('carteira', null);
  estado.carteiraId = (carteiras.find((c) => c.id === salva) ?? carteiras[0])?.id ?? null;
  $('carteira').innerHTML = carteiras.map((c) => `<option value="${esc(c.id)}">${esc(c.nome)}</option>`).join('');
  $('carteira').value = estado.carteiraId;
  await redesenhar();
}

iniciar();
