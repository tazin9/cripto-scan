// Adaptador: registros de transação -> linhas de Transações!A:M, o formato que o motor lê.

const CABECALHO = ['Nº ordem', 'Data/Hora', 'Conta', 'Tipo', 'Par', 'Lado', 'Preço', 'Quantidade', 'Total', 'Taxa', 'Moeda da taxa', 'Link do print', 'Obs'];
const NOS_TOTAIS = ['em_revisao', 'aprovada'];

// Número em texto pt-BR, sem separador de milhar nem notação científica.
export function formatarNumero(n) {
  if (n === null) return '';
  return n.toLocaleString('en-US', { useGrouping: false, maximumFractionDigits: 12 }).replace('.', ',');
}

// 'AAAA-MM-DDTHH:MM:SS' -> 'DD/MM/AAAA HH:MM:SS', só rearranjando o texto (sem fuso).
function formatarDataHora(dataHora) {
  if (!dataHora) return '';
  const [data, hora] = dataHora.split('T');
  return `${data.split('-').reverse().join('/')} ${hora}`;
}

export function linhasDeTransacoes(registros) {
  const linhas = registros
    .filter((r) => NOS_TOTAIS.includes(r.estado))
    .map((r) => [
      r.numOrdem, formatarDataHora(r.dataHora), r.conta, r.tipo ?? '', r.par, r.lado,
      formatarNumero(r.preco), formatarNumero(r.quantidade), formatarNumero(r.total),
      formatarNumero(r.taxa), r.moedaTaxa, r.comprovante, r.obs,
    ]);
  return [[...CABECALHO], ...linhas];
}
