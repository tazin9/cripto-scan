// Modo real (Supabase): configuração, entrada, saída e telas de acesso.
// A página começa na tela "Carregando…"; só a carteira de quem entrou é desenhada.
import { SEM_CONEXAO } from './repositorio-supabase.js';
import { enderecoDe, ehUsuario, nomeDe } from './usuarios.js';

export const CDN_SUPABASE = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.119.2/+esm';

// ---- partes puras ----
// null: demonstração. Pela metade é erro, para ninguém lançar de verdade numa demonstração sem querer.
export function modoDaConfig(config) {
  const url = String(config?.SUPABASE_URL ?? '').trim();
  const chave = String(config?.SUPABASE_PUBLISHABLE_KEY ?? '').trim();
  if (!url && !chave) return null;
  if (!url || !chave) throw new Error('config.js incompleto: preencha SUPABASE_URL e SUPABASE_PUBLISHABLE_KEY.');
  if (chave.startsWith('sb_secret_')) throw new Error('config.js com chave secreta: use a chave publicável e troque a secreta no painel.');
  return { url, chave };
}

// Só um 404 confirmado quer dizer "não existe". Um config.js quebrado ou fora de alcance é erro:
// cair na demonstração faria alguém lançar de verdade onde nada é salvo.
export async function carregarModo({ buscar = (...a) => fetch(...a), importar = () => import('./config.js') } = {}) {
  let config;
  try {
    const { status, ok } = await buscar(new URL('./config.js', import.meta.url), { method: 'HEAD', cache: 'no-store' });
    if (status === 404) return null;
    if (!ok) throw new Error(`HTTP ${status}`);
    config = await importar();
  } catch (e) {
    throw new Error('Não consegui carregar o config.js. Confira o arquivo e a internet e tente de novo.', { cause: e });
  }
  return modoDaConfig(config);
}

export const enderecoDeVolta = ({ origin, pathname }) => origin + pathname;

export function retornoComFalha({ search, hash }) {
  return [search, hash.replace(/^#/, '')].some((parte) => {
    const p = new URLSearchParams(parte);
    return p.has('error') || p.has('error_description');
  });
}

// O texto do servidor (em inglês) não vai para a tela.
export function mensagemDeLogin(erro) {
  if (erro?.code === 'invalid_credentials') return 'Usuário ou senha incorretos.';
  if (erro?.code === 'email_not_confirmed') return 'E-mail ainda não confirmado. Peça ao administrador.';
  if (erro?.status === 429) return 'Muitas tentativas. Aguarde um pouco e tente de novo.';
  if (erro?.name === 'AuthRetryableFetchError' || /failed to fetch|fetch failed|networkerror|load failed/i.test(erro?.message)) return SEM_CONEXAO;
  return 'Não consegui entrar. Tente de novo.';
}

// O que fazer com um aviso de sessão. 'atual': e-mail de quem está na tela; 'expirado': pedindo para entrar de novo.
// Devolve 'entrar', 'sair', 'expirar', 'retomar', 'outraConta' ou 'nada'.
export function reagirASessao({ atual, expirado }, { evento, email, saindo, digitando }) {
  if (email) {
    if (email === atual) return expirado ? 'retomar' : 'nada';
    return atual && (expirado || digitando) ? 'outraConta' : 'entrar';
  }
  if (evento !== 'INITIAL_SESSION' && evento !== 'SIGNED_OUT') return 'nada';
  if (saindo || !atual) return 'sair';
  if (expirado) return 'nada';
  return digitando ? 'expirar' : 'sair';
}

// ---- telas ----
const $ = (id) => document.getElementById(id);

export function mostrarApp(sim) {
  for (const el of document.querySelectorAll('[data-app]')) el.hidden = !sim;
  $('portao').hidden = sim;
}

function elemento(tag, propriedades = {}, ...filhos) {
  const el = Object.assign(document.createElement(tag), propriedades);
  el.append(...filhos);
  return el;
}
const botao = (texto, aoClicar, classe = '') => elemento('button', { type: 'button', textContent: texto, onclick: aoClicar, className: classe });

// Tudo entra como texto (textContent): nada daqui vira HTML.
function tela(titulo, ...filhos) {
  mostrarApp(false);
  $('portao').replaceChildren(elemento('h2', { textContent: titulo }), ...filhos);
}

export const telaCarregando = () => tela('Carregando…');

export function telaErro(mensagem, tentar, ...extras) {
  tela('Algo deu errado', elemento('p', { className: 'erro', role: 'alert', textContent: mensagem }),
    elemento('div', { className: 'botoes' }, botao('Tentar de novo', tentar, 'principal'), ...extras));
}

function campo(rotulo, propriedades) {
  const input = elemento('input', propriedades);
  return { input, el: elemento('label', { className: 'campo' }, elemento('span', { textContent: rotulo }), input) };
}

// Formulário de usuário ou e-mail e senha. 'emailFixo' é usado para voltar à mesma conta.
function formularioDeSenha(cliente, erro, emailFixo) {
  const usuario = campo('Usuário ou e-mail', {
    type: 'text', name: 'usuario', autocomplete: 'username', autocapitalize: 'none', spellcheck: false, required: true,
    value: emailFixo ? nomeDe(emailFixo) : '', readOnly: Boolean(emailFixo),
  });
  const senha = campo('Senha', { type: 'password', name: 'senha', autocomplete: 'current-password', required: true });
  const entrar = elemento('button', { type: 'submit', textContent: 'Entrar' });
  const form = elemento('form', {}, usuario.el, senha.el, elemento('div', { className: 'botoes' }, entrar));
  form.onsubmit = async (e) => {
    e.preventDefault();
    if (entrar.disabled) return;
    entrar.disabled = true;
    erro.textContent = '';
    try {
      const { error } = await cliente.auth.signInWithPassword({ email: enderecoDe(usuario.input.value), password: senha.input.value });
      if (error) erro.textContent = mensagemDeLogin(error);
      else senha.input.value = '';
    } catch (causa) {
      erro.textContent = mensagemDeLogin(causa);
    } finally {
      entrar.disabled = false;
    }
  };
  return form;
}

function telaDeEntrada(cliente, aviso) {
  const erro = elemento('p', { className: 'erro', role: 'alert', textContent: aviso });
  const google = botao('Entrar com Google', async () => {
    google.disabled = true;
    erro.textContent = '';
    try {
      const { error } = await cliente.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: enderecoDeVolta(location) } });
      if (error) throw error;
    } catch (e) {
      erro.textContent = mensagemDeLogin(e);
      google.disabled = false;
    }
  }, 'principal');
  tela('Entrar', elemento('div', { className: 'opcoes' }, google), formularioDeSenha(cliente, erro),
    elemento('p', { className: 'dica', textContent: 'Contas com senha são criadas pelo administrador.' }), erro);
}

// Sessão caiu com algo digitado: a entrada fica por cima, sem mexer no que está embaixo.
function dialogoDeReentrada(cliente, email, sair) {
  const erro = elemento('p', { className: 'erro', role: 'alert' });
  const d = elemento('dialog', { id: 'reentrar' },
    elemento('h2', { textContent: 'Sua sessão expirou' }),
    elemento('p', { textContent: `Entre de novo como ${nomeDe(email)}: o que você digitou continua aqui.` }),
    formularioDeSenha(cliente, erro, email),
    // Quem tem só usuário não tem Google.
    elemento('p', { hidden: ehUsuario(email) }, elemento('a', { href: enderecoDeVolta(location), target: '_blank', rel: 'noopener', className: 'link', textContent: 'Usa o Google? Entre em outra aba' }),
      ' e volte para esta.'),
    erro,
    elemento('div', { className: 'botoes' }, botao('Sair e descartar', sair)));
  d.setAttribute('aria-label', 'Sua sessão expirou');
  const porBaixo = [...document.querySelectorAll('dialog[open]')];
  const reabrirPorBaixo = () => { for (const outro of porBaixo) if (outro.isConnected && !outro.open) outro.showModal(); };
  // Não fecha com Esc. Se o navegador forçar o fechamento (dele e do formulário embaixo), reabre os dois.
  d.addEventListener('keydown', (e) => { if (e.key === 'Escape') e.preventDefault(); });
  d.addEventListener('cancel', (e) => e.preventDefault());
  d.addEventListener('close', () => {
    if (!d.isConnected) return;
    reabrirPorBaixo();
    d.showModal();
  });
  document.body.append(d);
  d.showModal();
  return {
    avisar: (texto) => { erro.textContent = texto; },
    remover: () => {
      d.remove();
      reabrirPorBaixo();
    },
  };
}

// Liga a sessão do Supabase às telas. 'mostrarCarteira(eu, carteiras)' desenha, 'limparCarteira()' apaga tudo
// da tela e 'haDigitado()' diz se há algo preenchido que não pode se perder.
export function iniciarAcesso({ cliente, repo, mostrarCarteira, limparCarteira, haDigitado, trocarSenha }) {
  const sessao = { atual: null, expirado: false };
  let saindo = false;
  let vez = 0; // só a entrada mais nova escreve na tela
  let reentrada = null;
  let aviso = retornoComFalha(location) ? 'Não consegui entrar com Google. Tente de novo.' : '';
  const veioDoGoogle = new URLSearchParams(location.search).has('code');
  if (aviso) history.replaceState(null, '', enderecoDeVolta(location));

  const fecharReentrada = () => {
    reentrada?.remover();
    reentrada = null;
    sessao.expirado = false;
  };

  async function sair() {
    saindo = true;
    try {
      const { error } = await cliente.auth.signOut({ scope: 'local' });
      if (error) throw error;
      aplicar('SIGNED_OUT', null);
    } catch (e) {
      const texto = `Não consegui sair. ${mensagemDeLogin(e) === SEM_CONEXAO ? SEM_CONEXAO : 'Tente de novo.'}`;
      if (reentrada) reentrada.avisar(texto);
      else alert(texto);
    } finally {
      saindo = false;
    }
  }

  const botaoSair = () => botao('Sair', sair);

  async function entrar(email) {
    const minha = ++vez;
    fecharReentrada();
    limparCarteira();
    sessao.atual = email;
    telaCarregando();
    try {
      const eu = await repo.eu();
      const carteiras = await repo.carteiras();
      if (minha !== vez) return;
      if (!eu.admin && !carteiras.length) {
        const botoes = [botao('Tentar de novo', () => entrar(email), 'principal')];
        if (eu.senha) botoes.push(botao('Trocar senha', trocarSenha));
        tela('Sem acesso', elemento('p', { textContent: `Sem acesso. Peça ao administrador para liberar ${nomeDe(eu.email)}.` }),
          elemento('div', { className: 'botoes' }, ...botoes, botaoSair()));
        return;
      }
      mostrarApp(true);
      await mostrarCarteira(eu, carteiras);
    } catch (e) {
      if (minha !== vez) return;
      telaErro(e.message, () => entrar(email), botaoSair());
    }
  }

  function aplicar(evento, email) {
    const acao = reagirASessao(sessao, { evento, email, saindo, digitando: haDigitado() });
    if (acao === 'entrar') {
      aviso = '';
      entrar(email);
    } else if (acao === 'sair') {
      // Já na tela de entrada: não apaga o que está sendo digitado nela.
      if (!sessao.atual && $('portao').querySelector('form')) return;
      vez += 1;
      fecharReentrada();
      limparCarteira();
      sessao.atual = null;
      if (evento === 'INITIAL_SESSION' && veioDoGoogle && !aviso) {
        aviso = 'Não consegui entrar com Google. Tente de novo.';
        history.replaceState(null, '', enderecoDeVolta(location));
      }
      telaDeEntrada(cliente, aviso);
      aviso = '';
    } else if (acao === 'expirar' || acao === 'outraConta') {
      sessao.expirado = true;
      reentrada ??= dialogoDeReentrada(cliente, sessao.atual, sair);
      if (acao === 'outraConta') reentrada.avisar(`Você entrou como ${nomeDe(email)}. Para continuar este preenchimento, entre como ${nomeDe(sessao.atual)}.`);
    } else if (acao === 'retomar') {
      fecharReentrada();
    }
  }

  // O supabase-js trava se chamarmos ele de volta de dentro do aviso: por isso o setTimeout.
  cliente.auth.onAuthStateChange((evento, s) => {
    const email = s?.user?.email?.toLowerCase() ?? null;
    setTimeout(() => aplicar(evento, email), 0);
  });

  return { sair };
}

export async function criarCliente({ url, chave }) {
  let modulo;
  try {
    modulo = await import(CDN_SUPABASE);
  } catch (e) {
    throw new Error('Não consegui carregar o Supabase. Confira a internet e tente de novo.', { cause: e });
  }
  return modulo.createClient(url, chave, { auth: { flowType: 'pkce' } });
}
