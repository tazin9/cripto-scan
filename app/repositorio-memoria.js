// Repositório de demonstração: dados FICTÍCIOS em memória, guardados no navegador quando possível.
import { mudarEstado } from './regras.js';

const CHAVE = 'cripto-scan:demo';

const base = {
  carteiraId: 'demo-a', conta: 'Demo', par: '', lado: '', preco: null, total: null, taxa: 0, moedaTaxa: '',
  comprovante: '', obs: '', estado: 'aprovada', motivo: '',
};

const congelar = (objeto) => {
  Object.values(objeto).filter((v) => v && typeof v === 'object').forEach(congelar);
  return Object.freeze(objeto);
};

export const SEMENTE = congelar({
  carteiras: [
    { id: 'demo-a', nome: 'Carteira de demonstração A', metaBtc: null },
    { id: 'demo-b', nome: 'Carteira de demonstração B', metaBtc: null },
  ],
  registros: [
    { ...base, id: 'r1', numOrdem: 'DEMO-1', dataHora: '2026-12-01T10:00:00', tipo: 'Depósito', par: 'BRL', quantidade: 1000 },
    {
      ...base, id: 'r2', numOrdem: 'DEMO-2', dataHora: '2026-12-02T10:00:00', tipo: 'Trade', par: 'BTC/BRL', lado: 'Compra',
      preco: 300000, quantidade: 0.001, total: 300,
    },
  ],
});

// Registros e carteiras são objetos planos: copiar um nível basta.
const copiar = (lista) => lista.map((item) => ({ ...item }));
const copiarDados = (d) => ({ carteiras: copiar(d.carteiras), registros: copiar(d.registros) });
const listaDeObjetos = (lista) => Array.isArray(lista) && lista.every((item) => item && typeof item === 'object');

function carregar(armazenamento) {
  try {
    const d = JSON.parse(armazenamento.getItem(CHAVE));
    return listaDeObjetos(d?.carteiras) && listaDeObjetos(d?.registros) ? d : null;
  } catch {
    return null; // ausente, bloqueado ou corrompido
  }
}

const numero = (r) => String(r.numOrdem ?? '').trim();

export function criarRepositorio({ armazenamento = null, semente = SEMENTE } = {}) {
  const dados = carregar(armazenamento) ?? copiarDados(semente);
  let ultimoId = dados.registros.length;

  function gravar() {
    try {
      armazenamento?.setItem(CHAVE, JSON.stringify(dados));
    } catch {
      // Sem espaço ou bloqueado: segue só em memória.
    }
  }

  function gerarId() {
    let id;
    do id = `r${++ultimoId}`; while (dados.registros.some((r) => r.id === id));
    return id;
  }

  // Valida o número da ordem e devolve o registro pronto para guardar. 'anterior' é null no envio.
  function validar(registro, anterior) {
    const numOrdem = numero(registro);
    if (!numOrdem) throw new Error('Informe o nº da ordem.');
    // Uma recusada não ocupa número, então só é conferida se o número for novo.
    const confere = !anterior || registro.estado !== 'recusada' || numOrdem !== numero(anterior);
    const repetido = confere && dados.registros.some((r) =>
      r.id !== registro.id && r.carteiraId === registro.carteiraId && r.estado !== 'recusada' && numero(r) === numOrdem);
    if (repetido) throw new Error('Nº da ordem já lançado');
    return { ...registro, numOrdem };
  }

  // Aplica a mudança sobre o registro guardado; só grava se tudo der certo.
  function alterar(id, mudar) {
    const i = dados.registros.findIndex((r) => r.id === id);
    if (i < 0) throw new Error('Registro não encontrado.');
    const novo = validar(mudar(dados.registros[i]), dados.registros[i]);
    dados.registros[i] = novo;
    gravar();
    return { ...novo };
  }

  return {
    async carteiras() {
      return copiar(dados.carteiras);
    },
    async listar(carteiraId) {
      return copiar(dados.registros.filter((r) => r.carteiraId === carteiraId));
    },
    async enviar(registro) {
      const novo = validar({ ...registro, id: gerarId() }, null);
      dados.registros.push(novo);
      gravar();
      return { ...novo };
    },
    async corrigir(id, correcoes, { admin } = {}) {
      return alterar(id, (r) => mudarEstado(r, 'corrigir', { admin, correcoes }));
    },
    async aprovar(id, { admin, correcoes } = {}) {
      return alterar(id, (r) => {
        const corrigido = correcoes ? mudarEstado(r, 'corrigir', { admin, correcoes }) : r;
        return mudarEstado(corrigido, 'aprovar', { admin });
      });
    },
    async recusar(id, motivo, { admin } = {}) {
      return alterar(id, (r) => mudarEstado(r, 'recusar', { admin, motivo }));
    },
  };
}
