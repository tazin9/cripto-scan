# cripto-scan

Sistema pessoal para acompanhar movimentações de bitcoin e outras criptos compradas na Binance. Os dados ficam numa planilha do Google; um dashboard (página do Claude) lê essa planilha ao vivo e mostra quanto a carteira vale, quanto foi aportado e o lucro.

> Este repositório guarda **só o código e as instruções**. Não tem transações, prints de comprovantes nem dados da planilha. IDs de planilha e de pastas do Drive aparecem como marcadores (`COLE_AQUI_O_ID_DA_PLANILHA`, `<ID_DA_PLANILHA>`, `<ID_PASTA_...>`).

## Site com login (Supabase)

A pasta `app/` é um site em que cada pessoa entra (Google, ou usuário e senha criados pelo administrador), vê a própria carteira e envia transações, que o administrador aprova ou recusa. Sem configuração, ele abre como demonstração com dados fictícios.

Para montar a sua instância:

1. Crie um projeto no Supabase e aplique os arquivos de `supabase/migrations/`, em ordem.
2. Publique a função `supabase/functions/usuarios` (veja `supabase/README.md`).
3. No Auth, ligue o Google e o e-mail, mantenha **"Confirm email" ligado** e cadastre o endereço do seu site em *Redirect URLs*.
4. Inclua o seu e-mail, em minúsculas, na tabela `administradores`.
5. No GitHub, crie as variáveis `SUPABASE_URL` e `SUPABASE_PUBLISHABLE_KEY` (somente a chave **publicável**) e ligue o Pages com origem "GitHub Actions".

Para testar no computador: copie `app/config.exemplo.js` para `app/config.js`, rode `node app/montar.mjs` e `node app/servir.mjs`, e abra `http://localhost:8765`.

O restante deste README descreve o sistema anterior, com planilha do Google e dashboard no claude.ai, que continua disponível.

## Como o sistema funciona

```
Print da Binance ──► Claude (skill backup-comprovante)
                       ├─► salva o print no Drive: data-base/Comprovantes
                       └─► grava 1 linha na planilha, aba Transações (com o link do print)

Planilha "Carteira Cripto - Transações" (Google Sheets)
  ├─ Transações : dados brutos, uma linha por comprovante, sem fórmulas
  ├─ Listas     : moedas, pares, tipos e contas das listas suspensas
  └─ Cotações   : só fórmulas GOOGLEFINANCE (preço de hoje + fechamento diário)

Dashboard (artifact do Claude) ──lê ao vivo──► abas Transações e Cotações
  └─ patrimônio × aportado × lucro, por moeda, alocação, histórico, taxas, meta de BTC
```

1. **Comprovantes:** cada operação na Binance gera um print. O print é salvo no Drive com nome padronizado (`AAAA-MM-DD_HHMMSS_PAR_TIPO_IDORDEM.png`).
2. **Planilha:** cada print vira uma linha na aba **Transações**, copiando o comprovante como está (data/hora local, sem converter moeda, sem fórmula). O Nº da ordem é a chave única.
3. **Cotações:** a aba **Cotações** busca no Google Finance o preço de cada moeda cadastrada em **Listas** e o histórico diário de fechamento. Ela nunca lê a aba Transações.
4. **Dashboard:** a página lê as duas abas pelo conector Google Sheets do claude.ai, calcula tudo em JavaScript (`engine.js`) e desenha a tela. Nada é gravado de volta na planilha.

## Arquivos

| Arquivo | O que é |
| --- | --- |
| `dashboard/index.html` | A página do dashboard (artifact do Claude). Lê a planilha pelo conector Google Sheets (capability `mcp`, ferramenta `get_values`). O ID da planilha fica na constante `SHEET`. |
| `dashboard/engine.js` | Motor de cálculo, só funções puras: lê números/datas pt_BR, saldos, preço médio, lucro realizado e não realizado, taxas, histórico. |
| `dashboard/engine.test.mjs` | Testes do motor com dados **fictícios**. Rodar: `node --test dashboard/engine.test.mjs` (Node 18+). |
| `dashboard/package.json` | Diz ao Node que `engine.js` é um módulo ES (`import`/`export`), para os testes rodarem em qualquer versão. Não entra no artifact. |
| `dashboard/plano-construcao.md` | Plano de construção do dashboard, tarefa a tarefa, incluindo o layout e as fórmulas da aba Cotações. |
| `docs/CLAUDE.md` | Instruções para o Claude: onde estão as coisas, colunas da planilha e regras de lançamento. |
| `docs/checklist-lancamentos.md` | Passo a passo para lançar cada tipo de comprovante (trade, depósito, saque, conversão). |
| `docs/desenho-dashboard.md` | Desenho (spec) aprovado do dashboard: objetivos, fontes de dados, decisões e regras de cálculo. |
| `skills/backup-comprovante/SKILL.md` | Skill do Claude: ao receber um print, salvar no Drive e lançar a linha na planilha. |
| `skills/guardar-rascunho-ideas/SKILL.md` | Skill do Claude: guardar ideias deixadas para depois num Google Doc de rascunho. |

## Como usar com a sua planilha

1. Crie a planilha com as abas **Transações** (colunas A–M descritas em `docs/CLAUDE.md`), **Listas** e **Cotações** (layout em `dashboard/plano-construcao.md`, Tarefa 1).
2. Em `dashboard/index.html`, troque `COLE_AQUI_O_ID_DA_PLANILHA` pelo ID da sua planilha (o trecho entre `/d/` e `/edit` no link).
3. Publique `index.html` e `engine.js` como artifact no claude.ai com a capability `mcp` liberando `Google Sheets` → `get_values`, e conecte o Google Sheets em claude.ai → Configurações → Conectores.
4. Nos arquivos de `docs/` e `skills/`, troque os marcadores `<...>` pelos IDs das suas pastas e da sua planilha. As skills sobem em claude.ai → Customize → Skills.

## Gerenciar mais de uma pessoa

Dá para usar o mesmo sistema para acompanhar a carteira de outras pessoas (família, amigos), cada uma vendo **só a sua**. O código é o mesmo; o que muda por pessoa é a planilha, a pasta no Drive e o link do dashboard.

> [!IMPORTANT]
> **Cada pessoa precisa RECRIAR o dashboard na própria conta do claude.ai, usando os arquivos `index.html` (com o ID da planilha dela) e `engine.js`.**
> Mandar o link do seu dashboard **não funciona**: a página abre, mas não consegue ler a planilha.

**Quem publica o dashboard é a própria pessoa.** Quem é de fora da sua conta (ou organização) do claude.ai não consegue usar conectores num artifact compartilhado: o link abre, mas a página avisa que não consegue ler a planilha. Por isso cada pessoa publica o dashboard dela na conta dela.

**Por que os dados ficam separados:** o dashboard não guarda nada. Ele lê a planilha com a conta Google de quem o publicou, pelo conector Google Sheets. Quem protege os dados é o compartilhamento da planilha no Google.

**Para cada pessoa:**

1. **Drive:** crie uma pasta só dela, com a subpasta `Comprovantes`.
2. **Planilha:** crie uma planilha só dela, com as abas Transações, Listas e Cotações (copie a sua e apague as linhas de Transações, as contas e a meta). Compartilhe a pasta **só com essa pessoa** (leitura basta).
3. **Arquivos do dashboard:** copie `dashboard/index.html`, troque `COLE_AQUI_O_ID_DA_PLANILHA` pelo ID da planilha dela e, se quiser, ponha o nome dela no `<title>` e no `<h1>`. Envie a ela essa cópia e o `engine.js`.
4. ⚠️ **RECRIAR O DASHBOARD (passo obrigatório, feito por ela):** usando os arquivos `index.html` e `engine.js` do passo 3. No claude.ai, ela liga o conector **Google Sheets** com a conta Google que tem acesso à planilha, anexa os dois arquivos numa conversa nova e cola a **mensagem pronta** abaixo.
5. **Lançamentos:** na skill `backup-comprovante`, acrescente uma tabela com a planilha, a pasta Comprovantes e a conta de cada pessoa, e um passo inicial: "de quem é este comprovante?" (se não estiver claro, perguntar com um menu de opções). Daí em diante, ler e gravar só na planilha daquela pessoa.

**Mensagem pronta (a pessoa anexa os dois arquivos, copia e cola):**

```text
Publique os dois arquivos anexados como um artifact, sem alterar o código.
A página é o index.html. O engine.js vai publicado junto, com esse mesmo nome e no mesmo caminho.
Use como título o texto da tag <title> do index.html.
Declare a capability mcp liberando o conector "Google Sheets", somente a ferramenta get_values.
Depois me passe o link.
```

Antes de colar, o conector **Google Sheets** precisa estar ligado (Configurações → Conectores) com a conta Google que tem acesso à planilha. Na primeira vez que abrir o link, é preciso **permitir** a leitura da planilha.

**Dica:** guarde os IDs de cada pessoa fora do repositório (por exemplo, um `config.json` por pessoa listado no `.gitignore`). Lançamentos novos aparecem sozinhos no dashboard. Só quando o código mudar é preciso reenviar os arquivos para a pessoa republicar.

## Regras principais

- Uma linha por comprovante; ordem executada em partes vira uma linha só.
- Data e hora exatamente como no comprovante (horário local, sem converter fuso).
- Tipos: Trade, Conversão, Depósito e Saque.
- Nada de fórmulas na aba Transações.
