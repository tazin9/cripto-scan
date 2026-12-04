// Usuários e senhas: partes puras do site.

// Quem não tem e-mail entra com um usuário, guardado no Supabase como usuario@<domínio que não existe>.
// O mesmo de supabase/functions/usuarios/nucleo.js (um teste confere).
export const DOMINIO_INTERNO = 'cripto-scan.invalid';
const SUFIXO = `@${DOMINIO_INTERNO}`;

// O que foi digitado ("usuário ou e-mail") -> endereço da conta.
export function enderecoDe(valor) {
  const texto = String(valor ?? '').trim().toLowerCase();
  return !texto || texto.includes('@') ? texto : texto + SUFIXO;
}

export const ehUsuario = (endereco) => String(endereco).toLowerCase().endsWith(SUFIXO);
// Senha só para usuário sem e-mail (ou campo ainda vazio): quem usa e-mail entra com Google.
export function aceitaSenha(valor) {
  const endereco = enderecoDe(valor);
  return !endereco.includes('@') || ehUsuario(endereco);
}
// O endereço como aparece na tela.
export const nomeDe = (endereco) => (ehUsuario(endereco) ? String(endereco).slice(0, -SUFIXO.length) : String(endereco));
export const semDominio = (texto) => String(texto).replace(new RegExp(SUFIXO.replaceAll('.', '\\.'), 'gi'), '');

// Sem os que se confundem na leitura (l, 1, I, O, 0, o).
const LETRAS = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function gerarSenha(sortear = (bytes) => crypto.getRandomValues(bytes), tamanho = 14) {
  // Bytes acima do último múltiplo são descartados, para todas as letras terem a mesma chance.
  const limite = 256 - (256 % LETRAS.length);
  let senha = '';
  while (senha.length < tamanho) {
    for (const b of sortear(new Uint8Array(tamanho))) {
      if (b < limite && senha.length < tamanho) senha += LETRAS[b % LETRAS.length];
    }
  }
  return senha;
}

export function validarNovaSenha(nova, confirmacao) {
  const erros = {};
  if (nova.length < 8) erros.nova = 'Pelo menos 8 caracteres.';
  else if (new TextEncoder().encode(nova).length > 72) erros.nova = 'No máximo 72 caracteres (acentos contam mais).';
  else if (nova !== confirmacao) erros.confirmacao = 'As senhas não são iguais.';
  return erros;
}

export function mensagemDeTroca(erro) {
  if (erro?.code === 'same_password') return 'A nova senha deve ser diferente da atual.';
  if (erro?.code === 'weak_password') return 'Senha fraca: use uma mais longa e variada.';
  if (erro?.code === 'reauthentication_needed') return 'Por segurança, saia, entre de novo e troque a senha.';
  if (erro?.name === 'AuthSessionMissingError' || erro?.status === 401) return 'Sua sessão expirou. Entre de novo.';
  if (erro?.name === 'AuthRetryableFetchError' || /failed to fetch|fetch failed|networkerror|load failed/i.test(erro?.message)) {
    return 'Sem conexão com o servidor. Confira a internet e tente de novo.';
  }
  return 'Não consegui trocar a senha. Tente de novo.';
}
