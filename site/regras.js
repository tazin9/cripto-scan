// Regras de envio e revisão de transações. Funções puras.
import { parseNum } from './engine.js';

export const OPERACOES = ['compra', 'venda', 'deposito', 'saque', 'conversao'];

const campo = (nome, rotulo, tipo, obrigatorio = true) => ({ nome, rotulo, tipo, obrigatorio });
const DATA = campo('dataHora', 'Data e hora (dd/mm/aaaa hh:mm)', 'data');
const OPCIONAIS = [
  campo('taxa', 'Taxa', 'numero', false),
  campo('moedaTaxa', 'Moeda da taxa', 'texto', false),
  campo('numOrdem', 'Nº da ordem', 'texto', false),
  campo('obs', 'Observação', 'texto', false),
];
const NEGOCIACAO = [
  campo('moeda', 'Moeda', 'texto'),
  campo('cotada', 'Moeda cotada', 'texto'),
  campo('quantidade', 'Quantidade', 'numero'),
  campo('preco', 'Preço', 'numero'),
  campo('total', 'Total', 'numero'),
  DATA,
];
const MOVIMENTO = [campo('moeda', 'Moeda', 'texto'), campo('valor', 'Valor', 'numero'), DATA];
const CONVERSAO = [
  campo('deMoeda', 'Moeda de origem', 'texto'),
  campo('deQuantidade', 'Quantidade de origem', 'numero'),
  campo('paraMoeda', 'Moeda de destino', 'texto'),
  campo('paraQuantidade', 'Quantidade de destino', 'numero'),
  DATA,
];
const OBRIGATORIOS = { compra: NEGOCIACAO, venda: NEGOCIACAO, deposito: MOVIMENTO, saque: MOVIMENTO, conversao: CONVERSAO };

export function camposDe(operacao) {
  if (!OPERACOES.includes(operacao)) throw new Error(`Operação desconhecida: ${operacao}`);
  return [...OBRIGATORIOS[operacao], ...OPCIONAIS].map((c) => ({ ...c }));
}

// Um único ponto seguido de três dígitos pode ser milhar ou decimal.
const AMBIGUO = /^[1-9]\d{0,2}\.\d{3}$/;
const ERRO_AMBIGUO = 'Use vírgula para decimais: 298.000 é duzentos e noventa e oito mil? Escreva 298000 ou 298,000.';

// Com vírgula, só o formato pt-BR: o parseNum leria '298,000.00' como 298.
const COM_VIRGULA = /^-?(\d+|[1-9]\d{0,2}(\.\d{3})+)?,\d*$/;
// Sem vírgula, dois ou mais pontos só como milhar: o parseNum leria '298.000.00' como 29800000.
const VARIOS_PONTOS = /\..*\./;
const SO_MILHAR = /^-?[1-9]\d{0,2}(\.\d{3})+$/;
const ERRO_FORMATO = 'Número inválido. Use o formato 1.234,56';

export function lerValor(texto) {
  // Mesma limpeza do parseNum, para "R$ 298.000" não escapar do teste.
  const limpo = String(texto ?? '').trim().replace(/\s/g, '').replace(/^R\$|^US\$|^\$/, '');
  if (AMBIGUO.test(limpo)) return { valor: null, erro: ERRO_AMBIGUO };
  const malformado = limpo.includes(',') ? !COM_VIRGULA.test(limpo) : VARIOS_PONTOS.test(limpo) && !SO_MILHAR.test(limpo);
  if (malformado) return { valor: null, erro: ERRO_FORMATO };
  const valor = parseNum(limpo);
  return valor === null ? { valor: null, erro: 'Número inválido' } : { valor, erro: null };
}

const CAMPOS_DE_MOEDA = ['moeda', 'cotada', 'deMoeda', 'paraMoeda', 'moedaTaxa'];
const APELIDOS = new Map([['R$', 'BRL'], ['REAL', 'BRL'], ['REAIS', 'BRL'], ['US$', 'USD']]);
const CODIGO = /^[A-Z0-9]{2,10}$/;
const ERRO_MOEDA = 'Use o código da moeda (ex.: BTC, BRL, USDT)';

// Texto já sem espaços nas pontas -> código da moeda, ou null.
function lerMoeda(texto) {
  const maiusculas = texto.toUpperCase();
  const codigo = APELIDOS.get(maiusculas) ?? maiusculas;
  return CODIGO.test(codigo) ? codigo : null;
}

// Folga para arredondamento da corretora. O motor usa só o total.
const FOLGA_TOTAL = 0.01;
const aproximado = (n) => n.toLocaleString('pt-BR', n >= 1
  ? { minimumFractionDigits: 2, maximumFractionDigits: 2 }
  : { maximumSignificantDigits: 8 });

// 'd/m/aaaa h:mm[:ss]' -> 'AAAA-MM-DDTHH:MM:SS' (sem conversão de fuso), ou null.
function lerDataHora(texto) {
  const m = texto.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})\s+(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
  if (!m) return null;
  const [dia, mes, ano, hora, min, seg] = m.slice(1).map((parte = '00') => parte.padStart(2, '0'));
  const iso = `${ano}-${mes}-${dia}T${hora}:${min}:${seg}`;
  const d = new Date(Date.UTC(+ano, mes - 1, +dia, +hora, +min, +seg));
  // O Date "rola" datas inexistentes (31/02 vira março): só vale se voltar igual.
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 19) === iso ? iso : null;
}

export function montarRegistro(operacao, form, { carteiraId, temComprovante, agora, gerarId }) {
  const campos = camposDe(operacao);
  const texto = Object.fromEntries(campos.map((c) => [c.nome, String(form[c.nome] ?? '').trim()]));
  const base = {
    id: '', carteiraId, numOrdem: '', dataHora: null, conta: '', tipo: null, par: '', lado: '',
    preco: null, quantidade: null, total: null, taxa: 0, moedaTaxa: '', comprovante: '', obs: '',
    estado: 'aguardando_leitura', motivo: '',
  };

  if (temComprovante && campos.every((c) => !texto[c.nome])) {
    return { registro: { ...base, numOrdem: `PROV-${gerarId()}` }, erros: {} };
  }

  const erros = {};
  const v = {};
  for (const { nome, tipo, obrigatorio } of campos) {
    if (!texto[nome]) {
      if (obrigatorio) erros[nome] = 'Campo obrigatório';
    } else if (tipo === 'numero') {
      const { valor, erro } = lerValor(texto[nome]);
      if (erro) erros[nome] = erro;
      else if (nome === 'taxa' && valor < 0) erros[nome] = 'Não pode ser negativa';
      else if (nome !== 'taxa' && valor <= 0) erros[nome] = 'Deve ser maior que zero';
      else v[nome] = valor;
    } else if (CAMPOS_DE_MOEDA.includes(nome)) {
      const codigo = lerMoeda(texto[nome]);
      if (!codigo) erros[nome] = ERRO_MOEDA;
      else v[nome] = codigo;
    } else if (tipo === 'data') {
      const iso = lerDataHora(texto[nome]);
      if (!iso) erros[nome] = 'Data inválida. Use dd/mm/aaaa hh:mm';
      else if (iso > agora) erros[nome] = 'Data no futuro';
      else v[nome] = iso;
    }
  }
  if (v.taxa > 0 && !texto.moedaTaxa) erros.moedaTaxa = 'Informe a moeda da taxa';
  if (v.moeda && v.moeda === v.cotada) erros.cotada = 'A moeda cotada deve ser diferente da moeda';
  if (v.deMoeda && v.deMoeda === v.paraMoeda) erros.paraMoeda = 'A moeda de destino deve ser diferente da de origem';
  const esperado = v.quantidade * v.preco; // NaN se faltar um dos dois: a comparação dá falso
  if (Math.abs(esperado - v.total) / v.total > FOLGA_TOTAL) {
    erros.total = `Total não bate com quantidade × preço (≈ ${aproximado(esperado)})`;
  }
  if (Object.keys(erros).length) return { registro: null, erros };

  let dados;
  if (operacao === 'compra' || operacao === 'venda') {
    dados = {
      tipo: 'Trade', par: `${v.moeda}/${v.cotada}`, lado: operacao === 'compra' ? 'Compra' : 'Venda',
      preco: v.preco, quantidade: v.quantidade, total: v.total,
    };
  } else if (operacao === 'conversao') {
    dados = {
      tipo: 'Conversão', par: `${v.paraMoeda}/${v.deMoeda}`, lado: 'Compra',
      preco: v.deQuantidade / v.paraQuantidade, quantidade: v.paraQuantidade, total: v.deQuantidade,
    };
  } else {
    dados = { tipo: operacao === 'deposito' ? 'Depósito' : 'Saque', par: v.moeda, quantidade: v.valor };
  }

  const registro = {
    ...base, ...dados,
    numOrdem: texto.numOrdem || `PROV-${gerarId()}`,
    dataHora: v.dataHora, taxa: v.taxa ?? 0, moedaTaxa: v.moedaTaxa ?? '', obs: texto.obs,
    estado: 'em_revisao',
  };
  return { registro, erros: {} };
}

const completo = (r) => ['tipo', 'dataHora', 'quantidade'].every((k) => r[k] !== null && r[k] !== undefined && r[k] !== '');
const PROTEGIDOS = ['id', 'carteiraId', 'estado', 'motivo'];

export function mudarEstado(registro, acao, { admin, motivo, correcoes } = {}) {
  if (acao === 'aprovar') {
    if (!admin) throw new Error('Só o administrador pode aprovar.');
    if (!completo(registro)) throw new Error('Preencha tipo, data e quantidade antes de aprovar.');
    return { ...registro, estado: 'aprovada', motivo: '' };
  }
  if (acao === 'recusar') {
    if (!admin) throw new Error('Só o administrador pode recusar.');
    const texto = String(motivo ?? '').trim();
    if (!texto) throw new Error('Informe o motivo da recusa.');
    return { ...registro, estado: 'recusada', motivo: texto };
  }
  if (acao === 'corrigir') {
    if (!admin && !['em_revisao', 'aguardando_leitura'].includes(registro.estado)) {
      throw new Error('Só o administrador pode corrigir um registro já avaliado.');
    }
    // Estado, motivo e identidade não mudam por correção (evita aprovar por esse caminho).
    const permitidas = Object.entries(correcoes ?? {}).filter(([k]) => !PROTEGIDOS.includes(k));
    const novo = { ...registro, ...Object.fromEntries(permitidas) };
    if (novo.estado === 'aguardando_leitura' && completo(novo)) novo.estado = 'em_revisao';
    return novo;
  }
  throw new Error(`Ação desconhecida: ${acao}`);
}
