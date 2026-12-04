// Partes puras das telas de envio e revisão.
import { montarRegistro } from './regras.js';
import { formatarNumero } from './dados.js';

const PENDENTES = ['em_revisao', 'aguardando_leitura'];
export const ehPendente = (r) => PENDENTES.includes(r.estado);
// A lista do repositório está na ordem de envio: as mais antigas vêm primeiro.
export const pendentes = (registros) => registros.filter(ehPendente);

const numero = (v) => (typeof v === 'number' && Number.isFinite(v) ? formatarNumero(v) : '');
const dataDoCampo = (iso) => {
  if (!iso) return '';
  const [data, hora = ''] = String(iso).split('T');
  return `${data.split('-').reverse().join('/')} ${hora}`;
};

function operacaoDe(r) {
  if (r.tipo === 'Trade') return r.lado === 'Venda' ? 'venda' : 'compra';
  return { Conversão: 'conversao', Depósito: 'deposito', Saque: 'saque' }[r.tipo] ?? null;
}

// Registro -> { operacao, form }, com os textos do jeito que montarRegistro lê.
export function valoresDoRegistro(r) {
  const operacao = operacaoDe(r);
  // O número provisório não vai para o campo: em branco, a correção o mantém.
  const numOrdem = String(r.numOrdem ?? '');
  const comuns = { numOrdem: numOrdem.startsWith('PROV-') ? '' : numOrdem, obs: r.obs ?? '' };
  if (!operacao) return { operacao, form: comuns };

  const [moeda = '', cotada = ''] = String(r.par ?? '').split('/');
  let campos;
  if (operacao === 'compra' || operacao === 'venda') {
    campos = { moeda, cotada, quantidade: numero(r.quantidade), preco: numero(r.preco), total: numero(r.total) };
  } else if (operacao === 'conversao') {
    campos = { deMoeda: cotada, deQuantidade: numero(r.total), paraMoeda: moeda, paraQuantidade: numero(r.quantidade) };
  } else {
    campos = { moeda, valor: numero(r.quantidade) };
  }
  return {
    operacao,
    form: { ...campos, dataHora: dataDoCampo(r.dataHora), taxa: r.taxa ? numero(r.taxa) : '', moedaTaxa: r.moedaTaxa ?? '', ...comuns },
  };
}

// O repositório não revalida correções: só sai daqui o que passou por montarRegistro.
// 'comprovante' é o recém-anexado; sem ele, o registro mantém o que tem.
export function montarCorrecoes(registro, operacao, form, { agora, comprovante = '' }) {
  const { registro: novo, erros } = montarRegistro(operacao, form, {
    carteiraId: registro.carteiraId, temComprovante: false, agora, gerarId: () => '',
  });
  if (!novo) return { correcoes: null, erros };
  const { dataHora, tipo, par, lado, preco, quantidade, total, taxa, moedaTaxa, obs } = novo;
  const numOrdem = String(form.numOrdem ?? '').trim() || registro.numOrdem;
  return {
    correcoes: { numOrdem, dataHora, tipo, par, lado, preco, quantidade, total, taxa, moedaTaxa, obs, ...(comprovante && { comprovante }) },
    erros,
  };
}

// Relógio do aparelho, no formato do registro.
export function agoraLocal(d = new Date()) {
  const dois = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${dois(d.getMonth() + 1)}-${dois(d.getDate())}T${dois(d.getHours())}:${dois(d.getMinutes())}:${dois(d.getSeconds())}`;
}

export function erroDoArquivo(arquivo) {
  if (!String(arquivo.type).startsWith('image/')) return 'Anexe uma imagem.';
  if (arquivo.size > 5 * 1024 * 1024) return 'A imagem passa de 5 MB.';
  return null;
}

export function medidasReduzidas(largura, altura, maior = 1280) {
  const escala = Math.min(1, maior / Math.max(largura, altura));
  const medir = (n) => Math.max(1, Math.round(n * escala));
  return { largura: medir(largura), altura: medir(altura) };
}

// A única forma de imagem guardada que a tela mostra.
export const imagemGuardada = (c) => typeof c === 'string' && /^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(c);

// Caminho no balde 'comprovantes': a pasta (id da carteira) e um arquivo .jpg.
export const caminhoDeComprovante = (c) => typeof c === 'string' && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\/[\w.-]+\.jpg$/i.test(c);
