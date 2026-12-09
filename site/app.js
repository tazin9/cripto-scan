// Tela da carteira. O cálculo é do motor; aqui só se lê o repositório e se desenha.
import { parseTransacoes, computePortfolio, history } from './engine.js';
import { linhasDeTransacoes } from './dados.js';
import { criarRepositorio } from './repositorio-memoria.js';
import { criarRepositorioSupabase } from './repositorio-supabase.js';
import { carregarModo, criarCliente, iniciarAcesso, mostrarApp, telaErro } from './login.js';
import { carregarCotacoes } from './precos.js';
import { moedasSemPrecoNoHistorico } from './historico.js';
import { lerCotacaoManual, cotacaoEscolhida, avaliar, historicoNaMoeda } from './moeda.js';
import { ehPendente, imagemGuardada, caminhoDeComprovante } from './formulario.js';
import { abrirNovaTransacao, abrirCorrecao, verComprovante, desenharFila } from './telas-envio.js';
import { abrirNovoUsuario, abrirRedefinirSenha, abrirTrocarSenha } from './telas-usuarios.js';

// Só o acesso a localStorage já pode lançar (cookies bloqueados, iframe isolado).
function armazenamentoDoNavegador() {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}
const armazenamento = armazenamentoDoNavegador();

// 'real' (com config.js): dados do Supabase. Sem ele, demonstração. O repositório é escolhido em iniciar().
export const estado = { repo: null, carteiraId: null, admin: false, real: false };

const $ = (id) => document.getElementById(id);
// Tudo que vem dos registros e dos avisos passa por aqui antes de virar HTML.
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// Saldo, quantidade ou valor da carteira. Com o olho fechado, o CSS troca o texto por ••••. Já sai escapado.
export const sig = (texto) => `<span class="sig"><span>${esc(texto)}</span></span>`;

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
const pct = (v) => (temNumero(v) ? `${sinal(v)}${nf(2).format(Math.abs(v * 100))}%` : '—');
const qty = (v, m) => (temNumero(v) ? nf(m === 'BRL' || m === 'USD' || m === 'USDT' ? 2 : 8).format(v) : '—');
const cls = (v) => (v > 0 ? 'up' : v < 0 ? 'down' : '');

// ---- moeda de exibição ----
const cambio = {
  moeda: preferencias.ler('moeda', 'BRL') === 'USD' ? 'USD' : 'BRL',
  modo: preferencias.ler('modoDolar', 'auto') === 'man' ? 'man' : 'auto',
  minha: preferencias.ler('dolarMeu', null),
};
if (!(Number.isFinite(cambio.minha) && cambio.minha > 0)) cambio.minha = null;
// Valores da carteira, já convertidos. Os preços do topo e as transações têm moeda própria.
const dinheiro = (v) => money(v, cambio.moeda === 'USD' ? 'US$' : 'R$');
const comSinal = (v) => (temNumero(v) ? sinal(v) + dinheiro(Math.abs(v)) : '—');
const SEM_DOLAR = 'Sem cotação do dólar; defina a sua em "minha".';

// ---- desenho ----
// O que está na tela: { carteira, registros, txs, invalidas, cot, avisos, hora }. cot null = preços a caminho.
let tela = null;

// Antes de os preços chegarem, o motor calcula com cotações vazias: só quantidades e aportado valem.
const semCotacoes = (metaBtc) => ({ prices: {}, usdbrl: null, metaBtc, history: { dates: [], usdbrl: [], coins: {} } });

function notas(lista) {
  $('notes').innerHTML = lista.map((n) => `<div class="note">${n}</div>`).join('');
}

function figura(id, texto, classe = '') {
  $(id).innerHTML = sig(texto);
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
  const usdbrl = cotacaoEscolhida(cambio.modo, cambio.minha, c.usdbrl);
  const v = avaliar(pf, c, { moeda: cambio.moeda, usdbrl, usdbrlAuto: c.usdbrl });

  const btc = c.prices.BTC?.ok ? c.prices.BTC : null;
  $('t-btc').textContent = money(btc?.brl);
  $('t-btc-usd').textContent = btc?.usd ? money(btc.usd, 'US$') : '';
  $('t-usd').textContent = money(c.usdbrl);
  $('r-auto-v').textContent = c.usdbrl ? `R$ ${nf(4).format(c.usdbrl)}` : '—';

  const msgs = pf.negativos.map((n) => `⚠ Falta lançar algum comprovante: o saldo de <b>${esc(n.moeda)}</b> está em ${sig(qty(n.qtd, n.moeda))}.`);
  if (invalidas.length) {
    msgs.push(`⚠ ${invalidas.length} transação(ões) fora dos totais: ${invalidas.map((i) => `${esc(i.id || 'sem nº')} (${esc(i.reason)})`).join('; ')}.`);
  }
  if (pronto && v.semDolar) msgs.push(`⚠ ${SEM_DOLAR}`);
  if (pronto) msgs.push(...avisos.map((a) => `⚠ ${esc(a)}`));
  else msgs.push('Buscando preços…');
  notas(msgs);

  desenharTotais(v, pronto, usdbrl);

  const emRevisao = registros.filter((r) => r.estado === 'em_revisao' && !invalidas.some((i) => i.id === String(r.numOrdem).trim())).length;
  $('revisao').hidden = !emRevisao;
  $('revisao').textContent = emRevisao ? `Inclui ${emRevisao} transação(ões) em revisão` : '';

  desenharBtc(v, c, pronto);
  $('fees').innerHTML = pronto
    ? `Total pago em taxas: <b>${sig(dinheiro(v.taxas))}</b> · ${esc(nf(2).format((v.taxasPct || 0) * 100))}% do aportado`
    : '';
  desenharTabela(v, pronto);
  desenharPizza(v, pronto);
  desenharGrafico();
  desenharTransacoes(registros);
  $('foot').textContent = [estado.real ? '' : 'Dados fictícios de demonstração.', hora ? `Preços consultados às ${hora}.` : ''].filter(Boolean).join(' ');
}

function desenharTotais(v, pronto, usdbrl) {
  figura('f-apo', dinheiro(v.aportado));
  if (!pronto) {
    figura('f-pat', '—');
    figura('f-luc', '—');
    legenda('f-pat-s', 'buscando preços…');
    legenda('f-luc-s', '');
    return;
  }
  const comSaldo = v.linhas.filter((l) => l.qtd > 1e-12);
  const fora = comSaldo.filter((l) => v.naoEncontradas.includes(l.moeda)).map((l) => l.moeda);
  // Se nada do que há na carteira tem preço, zero seria mentira: fica o traço.
  const semValor = fora.length > 0 && fora.length === comSaldo.length;
  const nomes = fora.join(', ');
  const dolarUsado = cambio.moeda === 'USD' && usdbrl ? `dólar a R$ ${nf(4).format(usdbrl)}` : '';
  figura('f-pat', semValor ? '—' : dinheiro(v.patrimonio));
  legenda('f-pat-s', fora.length ? `Sem preço: ${nomes} ${fora.length > 1 ? 'ficaram' : 'ficou'} de fora.` : dolarUsado, fora.length ? 'fora' : '');
  figura('f-luc', semValor ? '—' : comSinal(v.lucro), semValor ? '' : cls(v.lucro));
  if (fora.length) legenda('f-luc-s', `Incompleto: falta o preço de ${nomes}.`, 'fora');
  else legenda('f-luc-s', pct(v.lucroPct), cls(v.lucro));
}

function desenharBtc(v, cot, pronto) {
  const b = v.btc;
  $('btc').hidden = !(b && b.qtd > 0);
  if ($('btc').hidden) return;
  $('btc-q').innerHTML = `<small>Quantidade · ${sig(nf(0).format(b.sats))} sats</small><span>${sig(nf(8).format(b.qtd))} BTC</span>`;
  $('btc-r').innerHTML = `<span>Preço médio<b>${esc(pronto ? dinheiro(b.precoMedio) : '—')}</b></span><span>Preço hoje<b>${esc(dinheiro(b.preco))}</b></span>`;
  $('goal').hidden = !b.metaPct;
  if (b.metaPct) {
    // A meta em BTC junto com o percentual revelaria a quantidade: só o percentual fica à vista.
    $('goal-l').innerHTML = `Meta ${sig(nf(8).format(cot.metaBtc))} BTC · ${esc(nf(1).format(b.metaPct * 100))}%`;
    $('goal-b').style.width = `${Math.min(100, b.metaPct * 100)}%`;
  }
}

function desenharTabela(v, pronto) {
  // Preço médio e resultado dependem de cotação; enquanto ela não chega, só a quantidade.
  const celula = (rotulo, texto, classe = '') => `<td data-l="${rotulo}" class="${classe}">${texto}</td>`;
  const linha = (l) => {
    const dep = (texto) => (pronto ? esc(texto) : '—');
    const depSig = (texto) => (pronto ? sig(texto) : '—');
    const naoRealizado = pronto && l.naoRealizado !== null
      ? `${sig(comSinal(l.naoRealizado))}<br><small>${esc(pct(l.naoRealizadoPct))}</small>` : '—';
    return `<tr><td>${esc(l.moeda)}</td>${celula('Qtd', sig(qty(l.qtd, l.moeda)))}${celula('Preço médio', dep(dinheiro(l.precoMedio)))}${
      celula('Hoje', dep(dinheiro(l.preco)))}${celula('Valor', depSig(dinheiro(l.valor)))}${
      celula('Não realizado', naoRealizado, pronto ? cls(l.naoRealizado) : '')}${
      celula('Realizado', depSig(comSinal(l.realizado)), pronto ? cls(l.realizado) : '')}</tr>`;
  };
  $('tab').innerHTML = v.linhas.length
    ? `<table class="stack"><thead><tr><th>Moeda</th><th>Qtd</th><th>Preço médio</th><th>Hoje</th><th>Valor</th><th>Não realizado</th><th>Realizado</th></tr></thead><tbody>${v.linhas.map(linha).join('')}</tbody></table>`
    : '<div class="empty">Nenhuma moeda ainda.</div>';
}

const CORES = ['var(--btc)', '#3d6fb6', '#8a8178', '#2f9e8f', '#c9a227', '#9c5bb5'];
function desenharPizza(v, pronto) {
  const a = pronto ? v.alocacao : [];
  if (!a.length) {
    const vazio = v.semDolar ? '—' : 'Nada para mostrar.';
    $('pie').innerHTML = `<div class="empty">${pronto ? vazio : 'Buscando preços…'}</div>`;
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
    a.map((x, i) => `<div><i style="background:${CORES[i % CORES.length]}"></i><span>${esc(x.moeda)}</span><span>${sig(dinheiro(x.valor))}</span><span>${esc(nf(1).format(x.pct * 100))}%</span></div>`).join('')}</div></div>`;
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
  const naMoeda = historicoNaMoeda(pts, cambio.moeda, cotacaoEscolhida(cambio.modo, cambio.minha, tela.cot.usdbrl));
  if (!naMoeda) {
    caixa.innerHTML = '<div class="empty">—</div>';
    return;
  }
  const W = caixa.clientWidth, H = caixa.clientHeight, L = 8, Rm = 96, T = 16, B = 28;
  const valores = naMoeda.flatMap((p) => [p.valor, p.aportado]);
  let lo = Math.min(...valores), hi = Math.max(...valores);
  const folga = (hi - lo) * 0.15 || hi * 0.05 || 1;
  lo = Math.max(0, lo - folga);
  hi += folga;
  const x = (i) => L + (i / (pts.length - 1)) * (W - L - Rm), y = (v) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);
  const traco = (k) => naMoeda.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(p[k]).toFixed(1)}`).join('');
  const area = `${traco('valor')}L${x(pts.length - 1)} ${H - B}L${x(0)} ${H - B}Z`;
  const { valor, aportado } = naMoeda.at(-1);
  const passo = Math.max(1, Math.ceil(pts.length / (W < 520 ? 3 : 6)));
  const datas = pts.map((p, i) => (i % passo === 0 || i === pts.length - 1)
    ? `<text x="${x(i)}" y="${H - 8}" text-anchor="${i === 0 ? 'start' : i === pts.length - 1 ? 'end' : 'middle'}">${esc(p.date.slice(8))}/${esc(p.date.slice(5, 7))}</text>` : '').join('');
  const alturaRotulo = (v, outro) => {
    let yy = y(v);
    if (Math.abs(yy - y(outro)) < 16) yy += yy < y(outro) ? -8 : 8;
    return yy + 4;
  };
  caixa.innerHTML = `<svg role="img" aria-label="Patrimônio e aportado no tempo">
    <path d="${area}" fill="var(--btc)" opacity=".14"/><path d="${traco('valor')}" fill="none" stroke="var(--btc)" stroke-width="2.5"/>
    <path d="${traco('aportado')}" fill="none" stroke="var(--mute)" stroke-width="1.5" stroke-dasharray="5 4"/>
    <text x="${W - Rm + 8}" y="${alturaRotulo(valor, aportado)}" style="fill:var(--ink);font-weight:600">Patrimônio</text>
    <text x="${W - Rm + 8}" y="${alturaRotulo(aportado, valor)}">Aportado</text>${datas}</svg>`;
}

// ---- lista de transações ----
const SELOS = { em_revisao: () => 'Em revisão', aguardando_leitura: () => 'Aguardando leitura', recusada: (r) => `Recusada: ${r.motivo ?? ''}` };

// Devolve HTML já escapado: as quantidades vão em sig() para o olho poder ocultá-las.
export function descrever(r) {
  const [base, cotada = ''] = String(r.par ?? '').split('/');
  const q = (v, m) => `${sig(qty(v, m))} ${esc(m)}`;
  if (!r.tipo) return 'Comprovante enviado';
  if (r.tipo === 'Depósito' || r.tipo === 'Saque') return `${esc(r.tipo)} de ${q(r.quantidade, base)}`;
  if (r.tipo === 'Conversão') return `Conversão de ${q(r.total, cotada)} em ${q(r.quantidade, base)}`;
  return `${esc(r.lado)} ${q(r.quantidade, base)} por ${q(r.total, cotada)}`;
}

// Data como no comprovante: só rearranja o texto, sem fuso.
export function quando(dataHora) {
  if (!dataHora) return 'sem data';
  const [data, hora = ''] = String(dataHora).split('T');
  return `${data.split('-').reverse().join('/')} ${hora.slice(0, 5)}`;
}

export function linkDoComprovante(r) {
  const c = String(r.comprovante ?? '');
  // Imagem guardada abre na própria tela: o navegador não navega para data:. No Supabase, o caminho vira link assinado.
  if (imagemGuardada(c) || (estado.repo.urlComprovante && caminhoDeComprovante(c))) return `<button type="button" class="link" data-ver="${esc(r.id)}">comprovante</button>`;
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
    return `<div class="tx-linha"><span class="d">${esc(quando(r.dataHora))}</span><span>${descrever(r)}${selo}<small>${esc(detalhes)}</small>${corrigir}</span>${linkDoComprovante(r)}</div>`;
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

// Não deixa na tela números de outra carteira.
function apagarNumeros() {
  tela = null;
  for (const id of ['f-pat', 'f-apo', 'f-luc']) figura(id, '—');
  for (const id of ['f-pat-s', 'f-luc-s']) legenda(id, '');
  for (const id of ['tab', 'pie', 'chart', 'tx', 'fees', 'foot']) $(id).innerHTML = '';
  $('r-auto-v').textContent = '—';
  for (const id of ['btc-q', 'btc-r', 'goal-l', 'revisao']) $(id).textContent = '';
  $('goal-b').style.width = '';
  $('btc').hidden = $('goal').hidden = $('revisao').hidden = $('fila').hidden = true;
}

export async function redesenhar() {
  const minha = ++vez;
  const carteiraId = estado.carteiraId;
  if (!carteiraId) {
    apagarNumeros();
    notas(estado.admin ? ['Nenhuma carteira ainda. Use "Novo usuário".'] : []);
    return;
  }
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
    apagarNumeros();
    const tentar = estado.real ? ' <button type="button" class="link" data-tentar>Tentar de novo</button>' : '';
    notas([`⚠ Não consegui montar a carteira. ${esc(e?.message)}${tentar}`]);
  }
}

// ---- controles ----
function marcarCambio() {
  $('m-brl').setAttribute('aria-pressed', cambio.moeda === 'BRL');
  $('m-usd').setAttribute('aria-pressed', cambio.moeda === 'USD');
  $('r-auto').setAttribute('aria-pressed', cambio.modo === 'auto');
  $('r-man').setAttribute('aria-pressed', cambio.modo === 'man');
  $('r-man-v').hidden = cambio.modo !== 'man';
}

// Só reescreve o campo quando o valor aplicado muda: um redesenho não apaga o que está sendo digitado.
function mostrarCotacaoMinha(erro = '') {
  if (!erro) $('r-man-v').value = cambio.minha ? nf(4).format(cambio.minha) : '';
  $('r-man-v').toggleAttribute('aria-invalid', Boolean(erro));
  $('r-man-erro').textContent = erro;
}

function mudarCambio(chave, campo, valor) {
  cambio[campo] = valor;
  preferencias.gravar(chave, valor);
  marcarCambio();
  if (tela) desenhar();
}

function ligarCambio() {
  $('m-brl').onclick = () => mudarCambio('moeda', 'moeda', 'BRL');
  $('m-usd').onclick = () => mudarCambio('moeda', 'moeda', 'USD');
  $('r-auto').onclick = () => {
    mostrarCotacaoMinha(); // descarta o texto recusado
    mudarCambio('modoDolar', 'modo', 'auto');
  };
  $('r-man').onclick = () => {
    mudarCambio('modoDolar', 'modo', 'man');
    $('r-man-v').focus();
  };
  $('r-man-v').onchange = (e) => {
    const { valor, erro } = lerCotacaoManual(e.target.value);
    if (!erro) mudarCambio('dolarMeu', 'minha', valor);
    mostrarCotacaoMinha(erro ?? '');
  };
  marcarCambio();
  mostrarCotacaoMinha();
}

// Olho: esconde saldos e valores da carteira (para mostrar a tela a alguém). Preços de mercado e percentuais continuam.
function ligarOlho() {
  const aplicar = (oculto) => {
    document.documentElement.toggleAttribute('data-oculto', oculto);
    $('olho').setAttribute('aria-pressed', oculto);
    $('olho').title = oculto ? 'Mostrar valores' : 'Ocultar valores';
  };
  let oculto = preferencias.ler('oculto', false) === true;
  aplicar(oculto);
  $('olho').onclick = () => {
    oculto = !oculto;
    preferencias.gravar('oculto', oculto);
    aplicar(oculto);
  };
}

function ligarControles() {
  ligarOlho();
  ligarCambio();
  $('nova').onclick = abrirNovaTransacao;
  $('novo-usuario').onclick = abrirNovoUsuario;
  $('redefinir-senha').onclick = abrirRedefinirSenha;
  $('trocar-senha').onclick = abrirTrocarSenha;
  $('notes').onclick = (e) => { if (e.target.dataset?.tentar !== undefined) redesenhar(); };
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
  $('admin').checked = false;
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

// Preenche a escolha de carteira: a pedida, senão a lembrada, senão a primeira.
function listarCarteiras(carteiras, preferida = preferencias.ler('carteira', null)) {
  estado.carteiraId = (carteiras.find((c) => c.id === preferida) ?? carteiras[0])?.id ?? null;
  $('carteira').innerHTML = carteiras.map((c) => `<option value="${esc(c.id)}">${esc(c.nome)}</option>`).join('');
  $('carteira').value = estado.carteiraId;
  $('carteira').hidden = $('nova').hidden = !carteiras.length;
}

// Muda a cada limpeza (saída ou troca de conta): o que foi pedido antes não escreve mais na tela.
let geracao = 0;
export const geracaoDaTela = () => geracao;

// Depois de um cadastro: relê as carteiras e mostra a nova.
export async function recarregarCarteiras(preferida, minha = geracao) {
  if (minha !== geracao) return;
  let carteiras;
  try {
    carteiras = await estado.repo.carteiras();
  } catch (e) {
    if (minha === geracao) notas([`⚠ Não consegui reler as carteiras. ${esc(e?.message)}`]);
    return;
  }
  if (minha !== geracao) return;
  listarCarteiras(carteiras, preferida);
  await redesenhar();
}

// Ao sair ou trocar de conta: nada da pessoa anterior fica na página.
function limparCarteira() {
  geracao += 1;
  vez += 1;
  for (const d of document.querySelectorAll('#dlg, #ver')) {
    d.close();
    d.remove();
  }
  estado.admin = false;
  estado.carteiraId = null;
  apagarNumeros();
  notas([]);
  $('carteira').innerHTML = '';
  $('novo-usuario').hidden = $('redefinir-senha').hidden = $('trocar-senha').hidden = true;
  desenharFila($('fila')); // sem administrador: esvazia e descarta leituras atrasadas
}

// Há algo preenchido (ou uma senha recém-criada) que se perderia ao trocar de tela?
const haDigitado = () => Boolean(document.querySelector('#dlg[open] input, #dlg[open] [data-guardar]'))
  || [...document.querySelectorAll('#fila input[name=motivo]')].some((i) => i.value.trim());

async function iniciarDemo() {
  estado.repo = criarRepositorio({ armazenamento });
  $('faixa').hidden = false;
  mostrarApp(true);
  $('sem-gravacao').hidden = estado.repo.persistente !== false;
  listarCarteiras(await estado.repo.carteiras());
  await redesenhar();
}

async function iniciarReal(config) {
  estado.real = true;
  document.title = 'Carteira Cripto';
  $('admin').closest('label').hidden = true;
  const cliente = await criarCliente(config);
  estado.repo = criarRepositorioSupabase({ cliente });
  const { sair } = iniciarAcesso({
    cliente,
    repo: estado.repo,
    limparCarteira,
    haDigitado,
    trocarSenha: abrirTrocarSenha,
    async mostrarCarteira(eu, carteiras) {
      estado.admin = eu.admin;
      $('novo-usuario').hidden = $('redefinir-senha').hidden = !eu.admin;
      $('trocar-senha').hidden = !eu.senha;
      $('sair').hidden = false;
      $('tx').innerHTML = '<div class="empty">Carregando a carteira…</div>';
      listarCarteiras(carteiras);
      await redesenhar();
    },
  });
  $('sair').onclick = sair;
}

// Sem await no topo do módulo: telas-envio.js importa este arquivo de volta.
async function iniciar() {
  ligarControles();
  try {
    const config = await carregarModo();
    await (config ? iniciarReal(config) : iniciarDemo());
  } catch (e) {
    telaErro(e.message, () => location.reload());
  }
}

iniciar();
