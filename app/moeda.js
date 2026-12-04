// Moeda de exibição (R$ ou US$) e cotação do dólar. Funções puras.
import { valuate } from './engine.js';
import { lerValor } from './regras.js';

const positivo = (v) => typeof v === 'number' && Number.isFinite(v) && v > 0;

// Texto do campo "minha" -> { valor, erro }. Em branco não é erro: limpa a cotação.
export function lerCotacaoManual(texto) {
  if (!String(texto ?? '').trim()) return { valor: null, erro: null };
  const { valor, erro } = lerValor(texto);
  if (erro) return { valor: null, erro };
  return positivo(valor) ? { valor, erro: null } : { valor: null, erro: 'Deve ser maior que zero' };
}

// A cotação do usuário no modo 'man', se houver; senão a automática; senão null.
export function cotacaoEscolhida(modo, minha, automatica) {
  if (modo === 'man' && positivo(minha)) return minha;
  return positivo(automatica) ? automatica : null;
}

const NA_CARTEIRA = ['patrimonio', 'aportado', 'lucro', 'taxas'];
const NA_LINHA = ['custo', 'precoMedio', 'preco', 'valor', 'naoRealizado', 'realizado', 'resultado'];
const NO_BTC = ['precoMedio', 'preco'];
const apagar = (objeto, chaves) => ({ ...objeto, ...Object.fromEntries(chaves.map((k) => [k, null])) });

// valuate do motor. Em US$ sem cotação ele dividiria por nada: aqui todo valor em dinheiro vira null.
export function avaliar(pf, cot, { moeda, usdbrl, usdbrlAuto }) {
  const semDolar = moeda === 'USD' && !positivo(usdbrl);
  const v = valuate(pf, cot, { moeda: semDolar ? 'BRL' : moeda, usdbrl, usdbrlAuto });
  if (!semDolar) return { ...v, semDolar };
  return {
    ...apagar(v, NA_CARTEIRA),
    linhas: v.linhas.map((l) => apagar(l, NA_LINHA)),
    alocacao: [],
    btc: v.btc && apagar(v.btc, NO_BTC),
    semDolar,
  };
}

// Pontos do histórico do motor na moeda de exibição, cada dia com o seu dólar (na falta dele, a cotação escolhida).
// null se algum dia não tiver dólar nenhum.
export function historicoNaMoeda(pontos, moeda, usdbrl) {
  const dolarDe = (p) => (moeda === 'USD' ? [p.usdbrl, usdbrl].find(positivo) : 1);
  if (!pontos.every(dolarDe)) return null;
  return pontos.map((p) => ({ date: p.date, valor: p.valorBRL / dolarDe(p), aportado: p.aportadoBRL / dolarDe(p) }));
}
