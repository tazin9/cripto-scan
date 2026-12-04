# Supabase

| Pasta | O que é |
| --- | --- |
| `migrations/` | Tabelas, regras de acesso (RLS) e o balde `comprovantes`. |
| `testes/` | Testes de acesso em SQL (terminam em rollback). |
| `functions/usuarios/` | Edge Function que cria usuários e redefine senhas. |

## Função `usuarios`

**Publicar com a verificação de JWT ligada** (é o padrão):

```
supabase functions deploy usuarios --project-ref <ID_DO_PROJETO>
```

Não use `--no-verify-jwt`, nem desligue "Verify JWT" no painel. A verificação barra quem não entrou; dentro dela, a função ainda confere no banco, com o token de quem chamou, se é administrador. Só então usa a chave de serviço.

A função usa as variáveis que o próprio Supabase fornece (`SUPABASE_URL` e as chaves do projeto). Não há segredo para cadastrar nem para guardar no repositório.

Enquanto ela não for publicada, "Novo usuário" e "Redefinir senha" não funcionam no site.

### Ações (só administrador)

- `criar` `{nome, usuario, senha?, metaBtc?}`: carteira e liberação do endereço. Usuário sem `@` exige senha (mínimo 8) e ganha a conta de acesso. E-mail não aceita senha: a pessoa entra com Google.
- `redefinirSenha` `{usuario, senha}`: só para usuário sem e-mail (`@cripto-scan.invalid`) que é membro de uma carteira e não é administrador. Contas de e-mail são recusadas: pôr senha nelas permitiria tomá-las.

**Redefinir a senha não encerra as sessões já abertas.** Quem estava dentro continua até a sessão vencer. Se a senha vazou, apague as sessões (ou a conta) no painel do Supabase.

Endereços de administradores nunca são criados nem alterados pela função.

### Usuários sem e-mail

São guardados como `usuario@cripto-scan.invalid`, um domínio que não existe: nenhuma mensagem chega lá, então não há recuperação por e-mail. Quem esquecer a senha pede ao administrador. O domínio está em `functions/usuarios/nucleo.js` e em `site/usuarios.js` (um teste confere se são iguais).

## Configuração do Auth

- **"Confirm email" deve ficar ligado.** Sem ele, qualquer pessoa se cadastraria com o e-mail de outra.
- O endereço do site precisa estar em *Redirect URLs* para a volta do Google (no teste local, `http://localhost:8765/`).

## Testes

```
node --test testes/nucleo.test.mjs testes/servicos.test.mjs
```

Cobrem o núcleo e os serviços com um Supabase falso. `index.ts` roda em Deno e não é coberto por eles.
