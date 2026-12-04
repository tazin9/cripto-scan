import test from 'node:test';
import assert from 'node:assert/strict';
import { DOMINIO_INTERNO, enderecoDe, aceitaSenha, ehUsuario, nomeDe, semDominio, gerarSenha, validarNovaSenha, mensagemDeTroca } from '../site/usuarios.js';

test('sem @ é usuário e ganha o domínio interno; com @ é e-mail', () => {
  assert.equal(DOMINIO_INTERNO, 'cripto-scan.invalid');
  assert.equal(enderecoDe(' Maria.T '), 'maria.t@cripto-scan.invalid');
  assert.equal(enderecoDe(' Nome@Exemplo.com '), 'nome@exemplo.com');
  assert.equal(enderecoDe('  '), '');
});

test('senha só para usuário: e-mail de fora entra com Google', () => {
  for (const valor of ['', '  ', 'maria', 'maria@cripto-scan.invalid']) assert.equal(aceitaSenha(valor), true, valor);
  for (const valor of ['a@exemplo.com', 'maria@', 'a@cripto-scan.invalid.exemplo.com']) assert.equal(aceitaSenha(valor), false, valor);
});

test('na tela, o endereço interno aparece só como usuário', () => {
  assert.equal(ehUsuario('maria@cripto-scan.invalid'), true);
  assert.equal(ehUsuario('maria@exemplo.com'), false);
  assert.equal(nomeDe('maria@cripto-scan.invalid'), 'maria');
  assert.equal(nomeDe('maria@exemplo.com'), 'maria@exemplo.com');
  assert.equal(nomeDe('maria@cripto-scan.invalid.exemplo.com'), 'maria@cripto-scan.invalid.exemplo.com');
  assert.equal(semDominio('libere maria@cripto-scan.invalid e JOAO@CRIPTO-SCAN.INVALID.'), 'libere maria e JOAO.');
});

test('senha gerada: 14 caracteres sem os confundíveis, vinda do gerador seguro', () => {
  const a = gerarSenha();
  const b = gerarSenha();
  assert.match(a, /^[a-km-zA-HJ-NP-Z2-9]{14}$/);
  assert.notEqual(a, b);
});

test('senha gerada descarta bytes que enviesariam o sorteio', () => {
  let vez = 0;
  const senha = gerarSenha((bytes) => { bytes.fill(vez++ ? 0 : 255); return bytes; }, 5);
  assert.equal(senha, 'aaaaa');
  assert.ok(vez >= 2);
});

test('nova senha: mínimo 8, máximo 72 e confirmação igual', () => {
  assert.deepEqual(validarNovaSenha('ficticia1', 'ficticia1'), {});
  assert.ok(validarNovaSenha('curta', 'curta').nova);
  assert.ok(validarNovaSenha('x'.repeat(73), 'x'.repeat(73)).nova);
  assert.ok(validarNovaSenha('ficticia1', 'ficticia2').confirmacao);
  assert.ok(validarNovaSenha('', '').nova);
});

test('erros da troca de senha em português', () => {
  assert.match(mensagemDeTroca({ code: 'same_password' }), /diferente/);
  assert.match(mensagemDeTroca({ code: 'weak_password' }), /fraca/);
  assert.match(mensagemDeTroca({ code: 'reauthentication_needed' }), /entre de novo/i);
  assert.match(mensagemDeTroca({ name: 'AuthSessionMissingError' }), /sessão expirou/);
  assert.match(mensagemDeTroca({ name: 'AuthRetryableFetchError', status: 0 }), /Sem conexão/);
  assert.equal(mensagemDeTroca({ message: 'server text' }), 'Não consegui trocar a senha. Tente de novo.');
});
