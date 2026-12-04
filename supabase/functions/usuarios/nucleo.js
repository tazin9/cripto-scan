// Gestão de usuários, só para o administrador. Núcleo sem Deno nem Supabase: os serviços entram por fora.
// Nenhuma resposta traz senha, chave ou o texto de um erro interno; aqui não se registra nada em log.

// O mesmo de site/usuarios.js (um teste confere): usuário sem e-mail vira usuario@<domínio que não existe>.
export const DOMINIO_INTERNO = 'cripto-scan.invalid';

const USUARIO = /^[a-z0-9._-]{3,30}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const CORS = {
  'access-control-allow-origin': '*', // a autorização é pelo token no cabeçalho, não por cookie
  'access-control-allow-headers': 'authorization, x-client-info, apikey, content-type',
  'access-control-allow-methods': 'POST, OPTIONS',
};

class Recusa extends Error {
  constructor(status, mensagem) {
    super(mensagem);
    this.status = status;
  }
}
const exigir = (condicao, status, mensagem) => {
  if (!condicao) throw new Recusa(status, mensagem);
};

const nomeExibido = (email) => (email.endsWith(`@${DOMINIO_INTERNO}`) ? email.slice(0, -DOMINIO_INTERNO.length - 1) : email);

function lerEndereco(valor) {
  let texto = typeof valor === 'string' ? valor.trim().toLowerCase() : '';
  if (texto.endsWith(`@${DOMINIO_INTERNO}`)) texto = nomeExibido(texto);
  if (texto.includes('@')) {
    exigir(texto.length <= 254 && EMAIL.test(texto), 400, 'Informe um e-mail válido.');
    return { email: texto, interno: false };
  }
  exigir(USUARIO.test(texto), 400, 'Usuário: de 3 a 30 letras sem acento, números, ponto, traço ou sublinhado.');
  return { email: `${texto}@${DOMINIO_INTERNO}`, interno: true };
}

function lerSenha(valor) {
  exigir(typeof valor === 'string' && valor.length >= 8, 400, 'Informe uma senha de pelo menos 8 caracteres.');
  exigir(new TextEncoder().encode(valor).length <= 72, 400, 'A senha pode ter no máximo 72 caracteres (acentos contam mais).');
  return valor;
}

const DA_CONTA = {
  ja_existe: [409, 'Usuário já existe'],
  senha_fraca: [400, 'Senha fraca: use uma mais longa e variada.'],
  endereco_invalido: [400, 'O Supabase não aceitou esse usuário ou e-mail.'],
};
const traduzirConta = (erro, padrao) => new Recusa(...(DA_CONTA[erro?.codigo] ?? [500, padrao]));

async function criar(pedido, poderes) {
  const nome = typeof pedido.nome === 'string' ? pedido.nome.trim() : '';
  exigir(nome && nome.length <= 80, 400, 'Informe o nome (até 80 letras).');
  const { email, interno } = lerEndereco(pedido.usuario);
  // Senha só para usuário sem e-mail: dar senha a um e-mail de verdade seria abrir uma segunda porta na conta de alguém.
  exigir(interno || [undefined, null, ''].includes(pedido.senha), 400, 'E-mail não recebe senha: a pessoa entra com Google. Deixe a senha em branco.');
  const senha = interno ? lerSenha(pedido.senha) : '';
  const meta = pedido.metaBtc ?? null;
  const metaBtc = meta === '' ? null : meta;
  exigir(metaBtc === null || (typeof metaBtc === 'number' && Number.isFinite(metaBtc) && metaBtc > 0), 400, 'A meta de BTC deve ser um número maior que zero.');
  exigir(!(await poderes.ehAdministrador(email)), 403, 'Esse endereço é de um administrador: nada foi criado.');

  // A conta vem primeiro: é ela que barra o usuário repetido.
  let contaId = null;
  if (senha) {
    try {
      contaId = await poderes.criarConta(email, senha);
    } catch (e) {
      throw traduzirConta(e, 'Não confirmei a criação da conta. Confira no painel do Supabase antes de repetir.');
    }
  }
  let carteira = null;
  try {
    carteira = await poderes.criarCarteira(nome, metaBtc);
    await poderes.incluirMembro(carteira.id, email);
  } catch {
    // Desfaz só o que este pedido criou.
    const sobrou = [];
    if (carteira) await poderes.apagarCarteira(carteira.id).catch(() => sobrou.push(`a carteira "${nome}"`));
    if (contaId) await poderes.apagarConta(contaId).catch(() => sobrou.push(`a conta de acesso de ${nomeExibido(email)}`));
    const resto = sobrou.length ? ` E sobrou ${sobrou.join(' e ')}: apague no painel do Supabase.` : '';
    // Sem a resposta da carteira não há id para apagar, e ela pode ter sido gravada.
    if (!carteira) {
      const conta = contaId && !sobrou.length ? ' A conta de acesso foi apagada.' : '';
      throw new Recusa(500, `Não confirmei a criação da carteira "${nome}": ela pode ter sido criada. Confira no painel do Supabase antes de repetir.${conta}${resto}`);
    }
    throw new Recusa(500, resto ? `Não consegui criar o usuário.${resto}` : 'Não consegui criar o usuário: nada foi mantido. Tente de novo.');
  }
  return { carteira, comSenha: Boolean(senha) };
}

async function redefinirSenha(pedido, poderes) {
  const { email, interno } = lerEndereco(pedido.usuario);
  // Contas de e-mail (Google ou cadastro próprio) não foram criadas aqui: pôr senha nelas permitiria tomá-las.
  exigir(interno, 403, 'Só é possível redefinir a senha de usuários sem e-mail. Quem usa e-mail entra com Google.');
  const senha = lerSenha(pedido.senha);
  exigir(!(await poderes.ehAdministrador(email)), 403, 'A senha de um administrador não é redefinida por aqui.');
  exigir(await poderes.ehMembro(email), 404, 'Esse usuário não está em nenhuma carteira.');
  const id = await poderes.buscarConta(email);
  exigir(id, 404, 'Esse usuário não tem conta de acesso para trocar a senha.');
  try {
    await poderes.trocarSenha(id, senha);
  } catch (e) {
    throw traduzirConta(e, 'Não confirmei a troca da senha. Tente de novo.');
  }
  return { ok: true };
}

const ACOES = { criar, redefinirSenha };

// Quem confere é o banco: a regra de acesso só mostra uma linha de administradores ao próprio administrador.
async function exigirAdministrador(autorizacao, servicos) {
  exigir(/^Bearer \S+$/.test(autorizacao), 401, 'Entre no site para continuar.');
  const { data, error, status } = await servicos.lerAdministradores(autorizacao);
  if (error) {
    exigir(status !== 401 && !/^PGRST30/.test(error.code), 401, 'Sua sessão não vale mais. Entre de novo.');
    exigir(status !== 403 && error.code !== '42501', 403, 'Só o administrador pode fazer isso.');
    throw new Recusa(500, 'Não consegui conferir o seu acesso. Tente de novo.');
  }
  exigir(data?.length > 0, 403, 'Só o administrador pode fazer isso.');
}

export async function atender(pedido, servicos, cors = {}) {
  const cabecalhos = { ...CORS, ...Object.fromEntries(Object.entries(cors).map(([k, v]) => [k.toLowerCase(), v])) };
  const responder = (status, corpo) => new Response(corpo ? JSON.stringify(corpo) : null, {
    status, headers: { ...cabecalhos, ...(corpo && { 'content-type': 'application/json; charset=utf-8' }) },
  });
  if (pedido.method === 'OPTIONS') return responder(204);
  if (pedido.method !== 'POST') return responder(405, { erro: 'Método não aceito.' });
  try {
    await exigirAdministrador(pedido.headers.get('authorization') ?? '', servicos);
    const corpo = await pedido.json().catch(() => null);
    exigir(corpo && Object.hasOwn(ACOES, corpo.acao), 400, 'Pedido inválido.');
    // A chave de serviço só entra em cena daqui para baixo.
    return responder(200, await ACOES[corpo.acao](corpo, servicos.comPoderes()));
  } catch (e) {
    if (e instanceof Recusa) return responder(e.status, { erro: e.message });
    return responder(500, { erro: 'Erro na função de usuários. Confira no painel do Supabase antes de repetir.' });
  }
}
