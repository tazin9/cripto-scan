// Telas "Nova transação", correção e fila de revisão. O que é puro está em formulario.js e regras.js.
// app.js importa este módulo e é importado de volta: só use o que vem dele dentro das funções.
import { estado, redesenhar, recarregarCarteiras, geracaoDaTela, esc, descrever, quando, linkDoComprovante } from './app.js';
import { OPERACOES, camposDe, montarRegistro } from './regras.js';
import {
  valoresDoRegistro, montarCorrecoes, pendentes, ehPendente, agoraLocal, erroDoArquivo, medidasReduzidas, imagemGuardada, caminhoDeComprovante,
} from './formulario.js';

const NOMES = { compra: 'Compra', venda: 'Venda', deposito: 'Depósito', saque: 'Saque', conversao: 'Conversão' };
const REPETIDO = 'Nº da ordem já lançado';

const gerarId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

function criarDialogo(id) {
  let d = document.getElementById(id);
  if (!d) {
    d = document.createElement('dialog');
    d.id = id;
    // Esc não fecha no meio de um envio.
    d.addEventListener('cancel', (e) => { if (d.querySelector('[aria-busy=true]')) e.preventDefault(); });
    document.body.append(d);
  }
  return d;
}

// Cada abertura troca o conteúdo; uma resposta atrasada de um formulário antigo não mexe no novo.
function abrir(titulo, html) {
  const d = criarDialogo('dlg');
  const corpo = document.createElement('div');
  corpo.innerHTML = `<div class="dlg-topo"><h2>${esc(titulo)}</h2><button type="button" data-fechar>Fechar</button></div>${html}`;
  corpo.querySelector('[data-fechar]').onclick = () => d.close();
  d.replaceChildren(corpo);
  d.setAttribute('aria-label', titulo);
  if (!d.open) d.showModal();
  return { corpo, fechar: () => { if (corpo.isConnected) d.close(); } };
}

// Imagem da demonstração (data URL) ou caminho no Supabase, que vira um link assinado de vida curta.
export async function verComprovante(comprovante) {
  const noServidor = Boolean(estado.repo.urlComprovante) && caminhoDeComprovante(comprovante);
  if (!imagemGuardada(comprovante) && !noServidor) return;
  const d = criarDialogo('ver');
  const fechar = document.createElement('button');
  fechar.type = 'button';
  fechar.textContent = 'Fechar';
  fechar.onclick = () => d.close();
  const img = new Image();
  img.alt = 'Comprovante';
  const aviso = document.createElement('p');
  aviso.setAttribute('role', 'status');
  d.replaceChildren(fechar, img, aviso);
  d.setAttribute('aria-label', 'Comprovante');
  d.showModal();
  if (!noServidor) {
    img.src = comprovante;
    return;
  }
  const falhar = (texto) => {
    img.hidden = true;
    aviso.className = 'erro';
    aviso.textContent = texto;
  };
  aviso.textContent = 'Abrindo…';
  try {
    const url = await estado.repo.urlComprovante(comprovante);
    if (!/^https:\/\//.test(url)) throw new Error('Não consegui abrir o comprovante.');
    img.onload = () => { aviso.textContent = ''; };
    img.onerror = () => falhar('Não consegui abrir o comprovante.');
    img.src = url;
  } catch (e) {
    falhar(e.message);
  }
}

// Miniatura clicável da imagem guardada; para o resto, o link ou o texto da lista.
function amostra(r) {
  return imagemGuardada(r.comprovante)
    ? `<button type="button" class="miniatura" data-ver aria-label="Ampliar comprovante"><img alt="Comprovante" src="${esc(r.comprovante)}"></button>`
    : linkDoComprovante(r);
}

function ligarAmostra(raiz, r) {
  const botao = raiz.querySelector('[data-ver]');
  if (botao) botao.onclick = () => verComprovante(r.comprovante);
}

// Lê a imagem, reduz o maior lado a 1280 px e devolve um data URL JPEG.
async function reduzirImagem(arquivo) {
  try {
    const original = await new Promise((resolve, reject) => {
      const leitor = new FileReader();
      leitor.onload = () => resolve(leitor.result);
      leitor.onerror = () => reject(leitor.error);
      leitor.readAsDataURL(arquivo);
    });
    const img = new Image();
    img.src = original;
    await img.decode();
    if (!img.naturalWidth || !img.naturalHeight) throw new Error('sem medidas');
    const { largura, altura } = medidasReduzidas(img.naturalWidth, img.naturalHeight);
    const tela = document.createElement('canvas');
    tela.width = largura;
    tela.height = altura;
    const pincel = tela.getContext('2d');
    pincel.fillStyle = '#fff'; // JPEG não tem transparência
    pincel.fillRect(0, 0, largura, altura);
    pincel.drawImage(img, 0, 0, largura, altura);
    const saida = tela.toDataURL('image/jpeg', 0.8);
    if (!imagemGuardada(saida)) throw new Error('sem JPEG');
    return saida;
  } catch {
    throw new Error('Não consegui ler a imagem.');
  }
}

// ---- formulário ----
const campoHtml = ({ nome, rotulo, tipo, obrigatorio }, valor, dica) => `<label class="campo"><span>${esc(rotulo)}${obrigatorio ? '' : ' <i>(opcional)</i>'}</span>
  <input name="${esc(nome)}" value="${esc(valor)}" autocomplete="off"${tipo === 'numero' ? ' inputmode="decimal"' : ''}${tipo === 'data' ? ' placeholder="dd/mm/aaaa hh:mm"' : ''}>
  ${dica ? `<small class="dica">${esc(dica)}</small>` : ''}<small class="erro" data-erro="${esc(nome)}" role="alert"></small></label>`;

const ARQUIVO = `<label class="campo"><span>Comprovante (imagem até 5 MB)</span><input type="file" name="arquivo" accept="image/*">
  <small class="erro" data-erro="arquivo" role="alert"></small></label>`;

const ler = (corpo) => Object.fromEntries([...corpo.querySelectorAll('input:not([type=file])')].map((i) => [i.name, i.value]));

function mostrarErro(corpo, nome, texto) {
  const alvo = corpo.querySelector(`[data-erro="${nome}"]`) ?? corpo.querySelector('[data-erro="geral"]');
  alvo.textContent = texto;
  alvo.closest('.campo')?.querySelector('input')?.setAttribute('aria-invalid', 'true');
}

function limparErros(corpo) {
  for (const e of corpo.querySelectorAll('[data-erro]')) e.textContent = '';
  for (const i of corpo.querySelectorAll('[aria-invalid]')) i.removeAttribute('aria-invalid');
}

function mostrarErros(corpo, erros) {
  for (const [nome, texto] of Object.entries(erros)) mostrarErro(corpo, nome, texto);
  corpo.querySelector('[aria-invalid]')?.focus();
}

// Desliga os botões antes de qualquer espera: o segundo toque não faz nada.
async function umaVez(raiz, tarefa) {
  if (raiz.getAttribute('aria-busy') === 'true') return;
  const botoes = [...raiz.querySelectorAll('button')];
  const ocupar = (sim) => {
    raiz.setAttribute('aria-busy', sim);
    for (const b of botoes) b.disabled = sim;
  };
  ocupar(true);
  try {
    await tarefa();
  } finally {
    ocupar(false);
  }
}

function arquivoEscolhido(corpo) {
  const arquivo = corpo.querySelector('input[type=file]').files[0] ?? null;
  const erro = arquivo && erroDoArquivo(arquivo);
  if (erro) mostrarErro(corpo, 'arquivo', erro);
  return { arquivo, erro };
}

function conferirArquivoAoEscolher(corpo) {
  corpo.querySelector('input[type=file]').onchange = () => {
    corpo.querySelector('[data-erro="arquivo"]').textContent = '';
    arquivoEscolhido(corpo);
  };
}

// Valida, reduz a imagem e grava. 'validar' devolve { erros, gravar(imagem) } ou só { erros }.
function enviarFormulario(corpo, fechar, validar) {
  return umaVez(corpo, async () => {
    limparErros(corpo);
    const { arquivo, erro } = arquivoEscolhido(corpo);
    if (erro) return;
    const { erros, gravar } = validar(Boolean(arquivo));
    if (!gravar) {
      mostrarErros(corpo, erros);
      return;
    }
    let imagem = '';
    try {
      if (arquivo) imagem = await reduzirImagem(arquivo);
    } catch (e) {
      mostrarErro(corpo, 'arquivo', e.message);
      return;
    }
    try {
      await gravar(imagem);
    } catch (e) {
      mostrarErro(corpo, e.message === REPETIDO ? 'numOrdem' : 'geral', e.message);
      return;
    }
    fechar();
    redesenhar();
  });
}

// ---- nova transação ----
export function abrirNovaTransacao() {
  if (!estado.carteiraId) return;
  const { corpo } = abrir('Nova transação', `<p>Qual é a operação?</p><div class="opcoes">${
    OPERACOES.map((o) => `<button type="button" data-op="${o}">${NOMES[o]}</button>`).join('')}</div>`);
  for (const b of corpo.querySelectorAll('[data-op]')) b.onclick = () => formularioDeEnvio(b.dataset.op, estado.carteiraId);
}

function formularioDeEnvio(operacao, carteiraId) {
  const { corpo, fechar } = abrir(`Nova transação: ${NOMES[operacao]}`, `<p class="dica">Anexe o comprovante, preencha os campos, ou os dois. Só com a imagem, a transação fica aguardando leitura.</p>
    ${ARQUIVO}${camposDe(operacao).map((c) => campoHtml(c, '')).join('')}
    <p class="erro" data-erro="geral" role="alert"></p>
    <div class="botoes"><button type="button" class="principal" data-enviar>Enviar</button><button type="button" data-voltar>Voltar</button></div>`);
  conferirArquivoAoEscolher(corpo);
  corpo.querySelector('[data-voltar]').onclick = abrirNovaTransacao;
  // Um número provisório por formulário: se a resposta se perder, reenviar não duplica.
  const provisorio = gerarId();
  const enviar = () => enviarFormulario(corpo, fechar, (temComprovante) => {
    const { registro, erros } = montarRegistro(operacao, ler(corpo), { carteiraId, temComprovante, agora: agoraLocal(), gerarId: () => provisorio });
    return { erros, gravar: registro && ((imagem) => estado.repo.enviar({ ...registro, comprovante: imagem })) };
  });
  corpo.querySelector('[data-enviar]').onclick = enviar;
  corpo.onkeydown = (e) => { if (e.key === 'Enter' && e.target.tagName === 'INPUT') enviar(); };
}

// ---- correção ----
export function abrirCorrecao(registro) {
  const { operacao, form } = valoresDoRegistro(registro);
  const aprova = estado.admin && ehPendente(registro);
  const { corpo, fechar } = abrir('Corrigir transação', `<div class="atual">${amostra(registro)}</div>
    <label class="campo"><span>Operação</span><select name="operacao">${operacao ? '' : '<option value="">Escolha a operação</option>'}${
      OPERACOES.map((o) => `<option value="${o}"${o === operacao ? ' selected' : ''}>${NOMES[o]}</option>`).join('')}</select>
      <small class="erro" data-erro="operacao" role="alert"></small></label>
    <div data-campos></div>
    ${ARQUIVO}<p class="dica">Sem anexar outra imagem, o comprovante atual é mantido.</p>
    <p class="erro" data-erro="geral" role="alert"></p>
    <div class="botoes">${aprova ? '<button type="button" class="principal" data-acao="aprovar">Salvar e aprovar</button>' : ''}
      <button type="button"${aprova ? '' : ' class="principal"'} data-acao="salvar">Salvar correção</button></div>`);
  ligarAmostra(corpo, registro);
  conferirArquivoAoEscolher(corpo);

  const escolha = corpo.querySelector('select');
  const area = corpo.querySelector('[data-campos]');
  const digitado = { ...form }; // o que foi digitado sobrevive à troca de operação
  const desenharCampos = () => {
    Object.assign(digitado, ler(area));
    const dica = (c) => (c.nome === 'numOrdem' ? `Em branco, mantém ${registro.numOrdem}.` : '');
    area.innerHTML = escolha.value ? camposDe(escolha.value).map((c) => campoHtml(c, digitado[c.nome] ?? '', dica(c))).join('') : '';
  };
  escolha.onchange = desenharCampos;
  desenharCampos();

  for (const botao of corpo.querySelectorAll('[data-acao]')) {
    botao.onclick = () => enviarFormulario(corpo, fechar, () => {
      if (!escolha.value) return { erros: { operacao: 'Escolha a operação' } };
      const { correcoes, erros } = montarCorrecoes(registro, escolha.value, ler(area), { agora: agoraLocal() });
      return {
        erros,
        gravar: correcoes && ((imagem) => {
          const completas = imagem ? { ...correcoes, comprovante: imagem } : correcoes;
          const admin = estado.admin;
          return botao.dataset.acao === 'aprovar'
            ? estado.repo.aprovar(registro.id, { admin, correcoes: completas })
            : estado.repo.corrigir(registro.id, completas, { admin });
        }),
      };
    });
  }
}

// ---- novo usuário (administrador, só no Supabase) ----
export function abrirNovoUsuario() {
  if (!estado.admin || !estado.repo.cadastrar) return;
  const { corpo, fechar } = abrir('Novo usuário', `<p class="dica">Cria uma carteira e libera o e-mail para ela. Quem for entrar com senha também precisa de uma conta criada no painel do Supabase.</p>
    ${campoHtml({ nome: 'nome', rotulo: 'Nome', tipo: 'texto', obrigatorio: true }, '')}
    ${campoHtml({ nome: 'email', rotulo: 'E-mail', tipo: 'texto', obrigatorio: true }, '')}
    <p class="erro" data-erro="geral" role="alert"></p>
    <div class="botoes"><button type="button" class="principal" data-enviar>Cadastrar</button></div>`);
  let encerrado = false;
  const geracao = geracaoDaTela();
  const outraSessao = () => geracao !== geracaoDaTela();
  const enviar = () => encerrado || umaVez(corpo, async () => {
    if (outraSessao()) return;
    limparErros(corpo);
    let carteira;
    try {
      carteira = await estado.repo.cadastrar(ler(corpo));
    } catch (e) {
      if (outraSessao()) return;
      mostrarErro(corpo, 'geral', e.message);
      // A carteira já existe: repetir criaria outra.
      if (e.carteira) {
        encerrado = true;
        corpo.querySelector('[data-enviar]').remove();
        recarregarCarteiras(e.carteira.id, geracao);
      }
      return;
    }
    if (outraSessao()) return;
    fechar();
    recarregarCarteiras(carteira.id, geracao);
  });
  corpo.querySelector('[data-enviar]').onclick = enviar;
  corpo.onkeydown = (e) => { if (e.key === 'Enter' && e.target.tagName === 'INPUT') enviar(); };
}

// ---- fila do administrador ----
let vezDaFila = 0;

function item(r) {
  const lendo = r.estado === 'aguardando_leitura';
  const detalhes = [r.numOrdem ? `Nº ${r.numOrdem}` : '', r.obs].filter(Boolean).join(' · ');
  const el = document.createElement('article');
  el.className = 'item';
  el.innerHTML = `<div class="item-dados"><div><span class="d">${esc(quando(r.dataHora))}</span> <b>${esc(descrever(r))}</b>
      <span class="selo ${esc(r.estado)}">${lendo ? 'Aguardando leitura' : 'Em revisão'}</span><small>${esc(detalhes)}</small></div>${amostra(r)}</div>
    <div class="botoes" data-principais><button type="button" class="principal" data-aprovar>Aprovar</button>
      <button type="button" data-corrigir>Corrigir</button><button type="button" data-recusar>Recusar</button></div>
    <div data-recusa hidden><label class="campo"><span>Motivo da recusa</span><input name="motivo" autocomplete="off"></label>
      <div class="botoes"><button type="button" class="principal" data-confirmar>Confirmar recusa</button><button type="button" data-cancelar>Cancelar</button></div></div>
    <p class="erro" data-erro role="alert"></p>`;
  ligarAmostra(el, r);

  const $ = (s) => el.querySelector(s);
  const agir = (acao) => umaVez(el, async () => {
    $('[data-erro]').textContent = '';
    try {
      await acao();
    } catch (e) {
      $('[data-erro]').textContent = e.message;
      return;
    }
    await redesenhar();
  });
  const recusando = (sim) => {
    $('[data-recusa]').hidden = !sim;
    $('[data-principais]').hidden = sim;
    $('[data-erro]').textContent = '';
    if (sim) $('[name=motivo]').focus();
  };
  // Sem leitura não há o que aprovar: o formulário vem antes.
  $('[data-aprovar]').onclick = () => (lendo ? abrirCorrecao(r) : agir(() => estado.repo.aprovar(r.id, { admin: estado.admin })));
  $('[data-corrigir]').onclick = () => abrirCorrecao(r);
  $('[data-recusar]').onclick = () => recusando(true);
  $('[data-cancelar]').onclick = () => recusando(false);
  const confirmar = () => agir(() => estado.repo.recusar(r.id, $('[name=motivo]').value, { admin: estado.admin }));
  $('[data-confirmar]').onclick = confirmar;
  $('[name=motivo]').onkeydown = (e) => { if (e.key === 'Enter') confirmar(); };
  return el;
}

export async function desenharFila(elemento) {
  const minha = ++vezDaFila;
  if (!estado.admin) {
    elemento.hidden = true;
    elemento.replaceChildren();
    return;
  }
  const titulo = document.createElement('h2');
  let conteudo;
  try {
    const fila = pendentes(await estado.repo.listar(estado.carteiraId));
    titulo.textContent = `Fila de revisão (${fila.length})`;
    conteudo = fila.map(item);
    if (!fila.length) conteudo = [Object.assign(document.createElement('div'), { className: 'empty', textContent: 'Nada pendente.' })];
  } catch (e) {
    titulo.textContent = 'Fila de revisão';
    conteudo = [Object.assign(document.createElement('p'), { className: 'erro', textContent: `Não consegui ler a fila. ${e?.message}` })];
  }
  if (minha !== vezDaFila) return;
  elemento.replaceChildren(titulo, ...conteudo);
  elemento.hidden = false;
}
