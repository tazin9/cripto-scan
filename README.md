# cripto-scan

Site para acompanhar carteiras de bitcoin e outras criptos. Cada pessoa entra (Google, ou usuário e senha criados pelo administrador), vê a própria carteira e envia transações, que o administrador aprova ou recusa. Os dados ficam no Supabase; o site é estático e publicado no GitHub Pages. Sem configuração, ele abre como demonstração com dados fictícios.

> Este repositório guarda só o código. Não há transações, comprovantes nem chaves: a chave usada pelo site é a **publicável**, que fica numa variável do GitHub.

## Estrutura

| Pasta | O que é |
| --- | --- |
| `site/` | O que o navegador carrega: `index.html`, módulos JS, o motor de cálculo (`engine.js`) e `config.exemplo.js`. |
| `scripts/` | `montar.mjs` gera `site-gerado/` a partir de `site/`; `servir.mjs` serve `site-gerado/` em `localhost:8765`. |
| `testes/` | Testes automatizados (`node:test`) do site, dos scripts e da função `usuarios`. |
| `supabase/` | `migrations/` (tabelas, RLS, balde `comprovantes`), `functions/usuarios/` (Edge Function), `testes/acesso.sql` (testes de acesso em SQL). Veja `supabase/README.md`. |
| `.github/workflows/` | `pages.yml` testa, monta e publica o site; `manter-ativo.yml` faz a consulta diária ao banco. |

## Rodar no computador

Requer Node 20, sem dependências.

```
npm test                # ou: node --test testes/
cp site/config.exemplo.js site/config.js   # opcional: preencha com o seu projeto (fora do Git)
npm run montar          # gera site-gerado/ (sem config.js, vira demonstração)
npm run servir          # abre em http://localhost:8765
```

## Montar a sua instância

1. Crie um projeto no Supabase e aplique os arquivos de `supabase/migrations/`, em ordem.
2. Publique a função `usuarios` **com a verificação de JWT ligada** (o padrão): `supabase functions deploy usuarios --project-ref <ID_DO_PROJETO>`. Não use `--no-verify-jwt`. Detalhes em `supabase/README.md`.
3. No Auth, ligue o Google e o e-mail, mantenha **"Confirm email" ligado** e cadastre o endereço do site (e `http://localhost:8765/`, para testes) em *Redirect URLs*.
4. Inclua o seu e-mail, em minúsculas, na tabela `administradores`.
5. No GitHub, crie as variáveis `SUPABASE_URL` e `SUPABASE_PUBLISHABLE_KEY` (somente a chave publicável, `sb_publishable_...`) e ligue o Pages com origem "GitHub Actions". A cada push na `main`, o fluxo roda os testes e publica.
