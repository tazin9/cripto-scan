// Repositório no Supabase, com os mesmos métodos do de demonstração. Quem decide o acesso é o banco:
// as regras daqui (regras.js) só poupam uma ida ao servidor. 'cliente' é o do supabase-js.
import { mudarEstado } from './regras.js';
import { imagemGuardada } from './formulario.js';
import { semDominio, mensagemDeTroca } from './usuarios.js';

const BALDE = 'comprovantes';
const VALIDADE_DO_LINK = 60; // segundos
const PAGINA = 1000;

const REPETIDO = 'Nº da ordem já lançado';
const NAO_ENCONTRADO = 'Registro não encontrado.';
const NADA_ALTERADO = 'Nada foi alterado: sem permissão ou o registro mudou. Recarregue a página.';
export const SEM_CONEXAO = 'Sem conexão com o servidor. Confira a internet e tente de novo.';
export const SESSAO_EXPIRADA = 'Sua sessão expirou. Entre de novo.';
const SEM_RESPOSTA = 'Não confirmei o resultado: confira a internet e veja se foi feito antes de repetir. Se persistir, confira se a função "usuarios" está publicada.';

// campo do registro -> coluna
const COLUNAS = {
  id: 'id', carteiraId: 'carteira_id', numOrdem: 'num_ordem', dataHora: 'data_hora', conta: 'conta', tipo: 'tipo', par: 'par',
  lado: 'lado', preco: 'preco', quantidade: 'quantidade', total: 'total', taxa: 'taxa', moedaTaxa: 'moeda_taxa',
  comprovante: 'comprovante', obs: 'obs', estado: 'estado', motivo: 'motivo',
};
const NUMEROS = ['preco', 'quantidade', 'total', 'taxa'];
const PODEM_FALTAR = ['dataHora', 'tipo', ...NUMEROS];

const numero = (v) => (v === null || v === undefined ? null : Number(v));

function paraRegistro(linha) {
  const r = Object.fromEntries(Object.entries(COLUNAS).map(([campo, coluna]) => [campo, linha[coluna] ?? (PODEM_FALTAR.includes(campo) ? null : '')]));
  for (const campo of NUMEROS) r[campo] = numero(r[campo]);
  r.taxa ??= 0;
  // 'timestamp' sem fuso: só o texto, sem passar por Date.
  if (r.dataHora) r.dataHora = String(r.dataHora).replace(' ', 'T').slice(0, 19);
  return r;
}

// Só os campos pedidos; o que faltar vira o vazio da coluna.
function paraLinha(registro, campos) {
  return Object.fromEntries(campos.map((campo) => {
    const vazio = PODEM_FALTAR.includes(campo) && campo !== 'taxa' ? null : campo === 'taxa' ? 0 : '';
    return [COLUNAS[campo], registro[campo] ?? vazio];
  }));
}

// O banco só concede estas colunas: id, autor e data de criação nunca saem daqui; a carteira, só no envio.
const NO_ENVIO = Object.keys(COLUNAS).filter((c) => c !== 'id');
const NA_CORRECAO = NO_ENVIO.filter((c) => c !== 'carteiraId');
const DA_AVALIACAO = ['estado', 'motivo'];

const ehFalhaDeRede = (e) => /failed to fetch|fetch failed|networkerror|network request failed|load failed/i.test(`${e?.message}`);

function lerImagem(dataUrl) {
  const binario = atob(dataUrl.slice(dataUrl.indexOf(',') + 1));
  return new Blob([Uint8Array.from(binario, (c) => c.charCodeAt(0))], { type: 'image/jpeg' });
}

export function criarRepositorioSupabase({ cliente }) {
  async function sessao() {
    try {
      const { data } = await cliente.auth.getSession();
      return data?.session ?? null;
    } catch {
      return null;
    }
  }

  // Erro do supabase-js -> erro com mensagem para a tela.
  async function traduzir(erro, acao) {
    const falha = (mensagem) => new Error(mensagem, { cause: erro });
    if (ehFalhaDeRede(erro) || ehFalhaDeRede(erro?.originalError)) return falha(SEM_CONEXAO);
    if (erro?.code === '23505') return falha(REPETIDO);
    if (/^PGRST30[1-3]$/.test(erro?.code) || /jwt expired/i.test(erro?.message)) return falha(SESSAO_EXPIRADA);
    const negado = erro?.code === '42501' || String(erro?.statusCode) === '403';
    // Sem sessão o pedido sai como anônimo e o banco só diz "sem permissão".
    if (negado && !(await sessao())) return falha(SESSAO_EXPIRADA);
    if (negado) return falha(`Não consegui ${acao}. Sem permissão para esta ação.`);
    if (erro?.code === '23514') return falha(`Não consegui ${acao}: o banco recusou os dados. Confira os campos e o tamanho dos textos.`);
    const detalhe = erro?.code || erro?.statusCode || erro?.message || 'desconhecido';
    return falha(`Não consegui ${acao} (erro ${detalhe}). Tente de novo.`);
  }

  // Executa um pedido do supabase-js, que devolve { data, error } ou lança.
  async function pedir(acao, pedido) {
    let resposta;
    try {
      resposta = await pedido();
    } catch (e) {
      throw await traduzir(e, acao);
    }
    if (resposta.error) throw await traduzir(resposta.error, acao);
    return resposta;
  }

  // Todas as linhas: o servidor corta cada resposta (1000 por padrão), e um corte calado erraria os totais.
  async function todas(acao, montar) {
    const linhas = [];
    for (;;) {
      const { data, count } = await pedir(acao, () => montar().range(linhas.length, linhas.length + PAGINA - 1));
      linhas.push(...data);
      if (!data.length || linhas.length >= (count ?? 0)) return linhas;
    }
  }

  async function chamarUsuarios(corpo) {
    let resposta;
    try {
      resposta = await cliente.functions.invoke('usuarios', { body: corpo });
    } catch (e) {
      throw new Error(SEM_RESPOSTA, { cause: e });
    }
    const { data, error } = resposta;
    if (!error) return data;
    // Resposta da própria função: { erro }. Sem ela, quem respondeu foi a plataforma, ou ninguém.
    if (error.name !== 'FunctionsHttpError') throw new Error(SEM_RESPOSTA, { cause: error });
    const status = error.context?.status;
    const texto = await error.context?.json().then((c) => c?.erro, () => null);
    if (texto) throw new Error(semDominio(texto), { cause: error });
    if (status === 401) throw new Error(SESSAO_EXPIRADA, { cause: error });
    if (status === 404) throw new Error('A função "usuarios" não está publicada no Supabase.', { cause: error });
    throw new Error(`Não consegui concluir (erro ${status}). Confira antes de repetir.`, { cause: error });
  }

  async function subirComprovante(carteiraId, comprovante) {
    if (!comprovante.startsWith('data:')) return comprovante; // vazio ou já é um caminho
    if (!imagemGuardada(comprovante)) throw new Error('Comprovante inválido: anexe a imagem de novo.');
    const caminho = `${carteiraId}/${crypto.randomUUID()}.jpg`;
    await pedir('enviar o comprovante', () =>
      cliente.storage.from(BALDE).upload(caminho, lerImagem(comprovante), { contentType: 'image/jpeg', upsert: false }));
    return caminho;
  }

  function comNumero(registro) {
    const numOrdem = String(registro.numOrdem ?? '').trim();
    if (!numOrdem) throw new Error('Informe o nº da ordem.');
    return { ...registro, numOrdem };
  }

  async function buscar(id) {
    const { data } = await pedir('ler a transação', () => cliente.from('transacoes').select('*').eq('id', id).maybeSingle());
    if (!data) throw new Error(NAO_ENCONTRADO);
    return paraRegistro(data);
  }

  // Lê o registro, aplica a transição e grava só as colunas que 'campos' pedir (o resto pode ter mudado por outra pessoa).
  async function alterar(id, acao, mudar, correcoes, campos) {
    const anterior = await buscar(id);
    const novo = comNumero(mudar(anterior));
    const corrigidos = Object.keys(correcoes ?? {}).filter((c) => NA_CORRECAO.includes(c) && !DA_AVALIACAO.includes(c));
    const gravar = [...new Set([...corrigidos, ...campos(anterior, novo)])];
    if (!gravar.length) gravar.push('numOrdem'); // mesmo sem mudança, o banco precisa dizer se pode
    if (corrigidos.includes('comprovante')) {
      novo.comprovante = await subirComprovante(anterior.carteiraId, String(novo.comprovante ?? ''));
    }
    const { data } = await pedir(acao, () => cliente.from('transacoes').update(paraLinha(novo, gravar)).eq('id', id).select('*'));
    // Quando a regra de acesso barra, o banco não dá erro: só não altera nada.
    if (!data?.length) throw new Error(NADA_ALTERADO);
    return paraRegistro(data[0]);
  }

  return {
    persistente: true,

    async eu() {
      const atual = await sessao();
      const email = atual?.user?.email?.toLowerCase();
      const provedores = atual?.user?.app_metadata?.providers ?? [];
      if (!email) throw new Error(SESSAO_EXPIRADA);
      const { data } = await pedir('conferir o seu acesso', () => cliente.from('administradores').select('email').eq('email', email));
      return { email, admin: data.length > 0, senha: provedores.includes('email') };
    },

    async carteiras() {
      const linhas = await todas('ler as carteiras', () =>
        cliente.from('carteiras').select('id,nome,meta_btc', { count: 'exact' }).order('criada_em').order('id'));
      return linhas.map((c) => ({ id: c.id, nome: c.nome, metaBtc: numero(c.meta_btc) }));
    },

    // Na ordem de envio, como o repositório de demonstração.
    async listar(carteiraId) {
      const linhas = await todas('ler as transações', () =>
        cliente.from('transacoes').select('*', { count: 'exact' }).eq('carteira_id', carteiraId).order('criada_em').order('id'));
      return linhas.map(paraRegistro);
    },

    async enviar(registro) {
      const novo = comNumero(registro);
      novo.comprovante = await subirComprovante(novo.carteiraId, String(novo.comprovante ?? ''));
      const { data } = await pedir('enviar a transação', () =>
        cliente.from('transacoes').insert(paraLinha(novo, NO_ENVIO)).select('*').single());
      return paraRegistro(data);
    },

    async corrigir(id, correcoes, { admin } = {}) {
      return alterar(id, 'salvar a correção', (r) => mudarEstado(r, 'corrigir', { admin, correcoes }), correcoes,
        (antes, depois) => (antes.estado === depois.estado ? [] : ['estado']));
    },

    async aprovar(id, { admin, correcoes } = {}) {
      return alterar(id, 'aprovar a transação', (r) => {
        const corrigido = correcoes ? mudarEstado(r, 'corrigir', { admin, correcoes }) : r;
        return mudarEstado(corrigido, 'aprovar', { admin });
      }, correcoes, () => DA_AVALIACAO);
    },

    async recusar(id, motivo, { admin } = {}) {
      return alterar(id, 'recusar a transação', (r) => mudarEstado(r, 'recusar', { admin, motivo }), null, () => DA_AVALIACAO);
    },

    // Contas e carteiras novas passam pela função "usuarios", que confere o administrador no servidor.
    async cadastrar({ nome, usuario, senha }) {
      const { carteira } = await chamarUsuarios({
        acao: 'criar', nome: String(nome ?? '').trim(), usuario: String(usuario ?? '').trim(), ...(senha && { senha }),
      });
      return carteira;
    },

    async redefinirSenha({ usuario, senha }) {
      await chamarUsuarios({ acao: 'redefinirSenha', usuario: String(usuario ?? '').trim(), senha });
    },

    // A própria pessoa troca a sua.
    async trocarSenha(nova) {
      let resposta;
      try {
        resposta = await cliente.auth.updateUser({ password: nova });
      } catch (e) {
        resposta = { error: e };
      }
      if (resposta.error) throw new Error(mensagemDeTroca(resposta.error), { cause: resposta.error });
    },

    async urlComprovante(caminho) {
      const { data } = await pedir('abrir o comprovante', () =>
        cliente.storage.from(BALDE).createSignedUrl(caminho, VALIDADE_DO_LINK));
      return data.signedUrl;
    },
  };
}
