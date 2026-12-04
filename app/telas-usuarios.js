// Telas de usuários e senhas (só no Supabase). O que é puro está em usuarios.js.
import { estado, recarregarCarteiras, geracaoDaTela } from './app.js';
import { abrir, campoHtml, ler, limparErros, mostrarErro, mostrarErros, umaVez } from './telas-envio.js';
import { enderecoDe, aceitaSenha, nomeDe, gerarSenha, validarNovaSenha } from './usuarios.js';

const USUARIO_OU_EMAIL = { nome: 'usuario', rotulo: 'Usuário ou e-mail', tipo: 'texto', obrigatorio: true };

// Campo de senha: nunca vem preenchido e o navegador não oferece a senha de quem está logado.
const campoSenha = (nome, rotulo, obrigatorio, dica) => campoHtml({ nome, rotulo, tipo: 'texto', obrigatorio }, '', dica)
  .replace('autocomplete="off"', 'type="password" autocomplete="new-password"');

const GERAR = '<div class="botoes"><button type="button" data-gerar>Gerar senha</button></div><p class="dica" data-gerada role="status"></p>';
// Campo de senha, botão de gerar e o texto que os substitui quando o digitado é um e-mail.
const blocoDaSenha = (rotulo, avisoDeEmail) => `<div data-com-senha>${campoSenha('senha', rotulo, true)}${GERAR}</div><p class="dica" data-sem-senha role="status" hidden>${avisoDeEmail}</p>`;
const FIM = (texto) => `<p class="erro" data-erro="geral" role="alert"></p><div class="botoes"><button type="button" class="principal" data-enviar>${texto}</button></div>`;

// 'aoTrocar(aceita)' ajusta o que mais depender de haver senha.
function ligarSenha(corpo, aoTrocar = () => {}) {
  const senha = corpo.querySelector('[name=senha]');
  const gerada = corpo.querySelector('[data-gerada]');
  corpo.querySelector('[data-gerar]').onclick = () => {
    senha.value = gerarSenha();
    gerada.textContent = 'Senha gerada. Ela aparece uma vez, depois de confirmar.';
  };
  corpo.querySelector('[name=usuario]').addEventListener('input', (e) => {
    const aceita = aceitaSenha(e.target.value);
    limparErros(corpo); // o erro era do que estava digitado antes
    corpo.querySelector('[data-com-senha]').hidden = !aceita;
    corpo.querySelector('[data-sem-senha]').hidden = aceita;
    senha.disabled = !aceita;
    if (!aceita) senha.value = gerada.textContent = '';
    aoTrocar(aceita);
  });
}

// Um envio por vez (o toque repetido não faz nada). Se a sessão da tela mudar no meio, nada é escrito.
function ligarEnvio(corpo, acao) {
  const geracao = geracaoDaTela();
  const atual = () => geracao === geracaoDaTela();
  const enviar = () => umaVez(corpo, async () => {
    if (!atual() || !corpo.querySelector('[data-enviar]:not([hidden])')) return;
    limparErros(corpo);
    try {
      await acao({ atual, geracao });
    } catch (e) {
      if (atual()) mostrarErro(corpo, 'geral', e.message);
    }
  });
  corpo.querySelector('[data-enviar]').onclick = enviar;
  corpo.onkeydown = (e) => { if (e.key === 'Enter' && e.target.tagName === 'INPUT') enviar(); };
}

// Troca o formulário pelo resultado. A senha aparece só aqui e some quando o diálogo fecha.
function concluir(corpo, textos, senha) {
  const topo = corpo.querySelector('.dlg-topo');
  const resultado = document.createElement('div');
  resultado.dataset.guardar = '';
  resultado.append(...textos.map((t) => Object.assign(document.createElement('p'), { textContent: t })));
  if (senha) {
    const valor = Object.assign(document.createElement('code'), { className: 'senha-nova', textContent: senha });
    const aviso = Object.assign(document.createElement('p'), { className: 'dica' });
    aviso.setAttribute('role', 'status');
    const copiar = Object.assign(document.createElement('button'), { type: 'button', className: 'principal', textContent: 'Copiar senha' });
    copiar.onclick = async () => {
      try {
        await navigator.clipboard.writeText(senha);
        aviso.textContent = 'Copiada.';
      } catch {
        aviso.textContent = 'Não consegui copiar: selecione a senha e copie.';
      }
    };
    const botoes = Object.assign(document.createElement('div'), { className: 'botoes' });
    botoes.append(copiar);
    resultado.append(valor, Object.assign(document.createElement('p'), { className: 'dica', textContent: 'Anote agora: ela não será mostrada de novo.' }), botoes, aviso);
    // O aviso de fechamento chega atrasado: um de antes, com o diálogo já reaberto, não vale.
    const dialogo = corpo.parentElement;
    const apagar = () => {
      if (dialogo.open) return;
      resultado.remove();
      dialogo.removeEventListener('close', apagar);
    };
    dialogo.addEventListener('close', apagar);
  }
  corpo.replaceChildren(topo, resultado);
}

export function abrirNovoUsuario() {
  if (!estado.admin || !estado.repo.cadastrar) return;
  const { corpo } = abrir('Novo usuário', `${campoHtml({ nome: 'nome', rotulo: 'Nome', tipo: 'texto', obrigatorio: true }, '')}
    ${campoHtml(USUARIO_OU_EMAIL, '', 'Sem @ é um nome de usuário. Com @, um e-mail.')}
    ${blocoDaSenha('Senha provisória', 'E-mail não tem senha: a pessoa entra com Google. Será criada a carteira e liberado esse e-mail.')}
    ${FIM('Cadastrar')}`);
  ligarSenha(corpo);
  ligarEnvio(corpo, async ({ atual, geracao }) => {
    const { nome, usuario, senha: digitada } = ler(corpo);
    const senha = aceitaSenha(usuario) ? digitada : '';
    const carteira = await estado.repo.cadastrar({ nome, usuario, senha });
    if (!atual()) return;
    const quem = nomeDe(enderecoDe(usuario));
    concluir(corpo, [`Pronto: carteira "${carteira.nome}" criada para ${quem}.`, senha ? `Entre com ${quem} e esta senha provisória:` : 'Sem senha: a pessoa entra com Google nesse e-mail.'], senha);
    recarregarCarteiras(carteira.id, geracao);
  });
}

export function abrirRedefinirSenha() {
  if (!estado.admin || !estado.repo.redefinirSenha) return;
  const { corpo } = abrir('Redefinir senha', `${campoHtml({ ...USUARIO_OU_EMAIL, rotulo: 'Usuário' }, '', 'Só para usuários sem e-mail.')}
    ${blocoDaSenha('Nova senha provisória', 'Não há senha a redefinir num e-mail: quem usa e-mail entra com Google.')}${FIM('Redefinir')}`);
  // O botão é escondido, não desligado: umaVez religa todos os botões.
  ligarSenha(corpo, (aceita) => { corpo.querySelector('[data-enviar]').hidden = !aceita; });
  ligarEnvio(corpo, async ({ atual }) => {
    const { usuario, senha } = ler(corpo);
    await estado.repo.redefinirSenha({ usuario, senha });
    if (atual()) concluir(corpo, [`Senha de ${nomeDe(enderecoDe(usuario))} redefinida:`], senha);
  });
}

export function abrirTrocarSenha() {
  if (!estado.repo.trocarSenha) return;
  const { corpo } = abrir('Trocar senha', `${campoSenha('nova', 'Nova senha (pelo menos 8 caracteres)', true)}${campoSenha('confirmacao', 'Repita a nova senha', true)}${FIM('Trocar senha')}`);
  ligarEnvio(corpo, async ({ atual }) => {
    const { nova, confirmacao } = ler(corpo);
    const erros = validarNovaSenha(nova, confirmacao);
    if (Object.keys(erros).length) {
      mostrarErros(corpo, erros);
      return;
    }
    await estado.repo.trocarSenha(nova);
    if (atual()) concluir(corpo, ['Senha trocada.']);
  });
}
