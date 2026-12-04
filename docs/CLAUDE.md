# CLAUDE.md — Instruções do controle de cripto

Leia este arquivo antes de mexer na planilha. Vale para qualquer conversa com o Claude sobre as transações de cripto.

> Cópia do Google Doc mantido no Drive. Os IDs reais de planilha e pastas foram trocados por marcadores `<...>`: preencha com os seus.

## Quem é e como falar

- O dono escreve em português (pt-BR). Responda sempre em português.
- Quando algo precisar de decisão dele, pergunte com um menu de opções (cartão de decisão), não com pergunta aberta.
- Ele manda prints dos comprovantes da Binance (nº da ordem, par, tipo, preço, quantidade, taxa, total, data/hora) e de depósitos em reais.

## Onde estão as coisas

- Pasta no Drive: `bitcoin-pessoal > data-base` (id `<ID_PASTA_DATA_BASE>`).
- Planilha: "Carteira Cripto - Transações" (id `<ID_DA_PLANILHA>`). Só dados brutos, sem fórmulas. Os cálculos (saldos, custo, lucro, gráficos) ficam no dashboard, um artifact do Claude.
- Prints: subpasta `data-base > Comprovantes` (id `<ID_PASTA_COMPROVANTES>`).
- Aba **Transações**: uma linha por ordem/comprovante. É a única aba onde se lança.
- Aba **Listas**: valores das listas suspensas (A Contas, B Tipos, C Lados, D Moedas, E Pares). Moeda ou par novo: acrescentar aqui antes de lançar.
- Não existe aba Comprovantes separada nem aba de carteira: o link do print vai na própria linha da Transações.

## Colunas da aba Transações

Cabeçalho na linha 1, dados a partir da linha 2, em ordem de data.

- **A Nº ordem:** número da Binance, guardado como texto. É a chave da linha: obrigatório e único. Depósito/saque usa o ID da transação do histórico.
- **B Data/Hora:** dd/mm/aaaa hh:mm:ss, exatamente como no comprovante.
- **C Conta:** `<sua conta>` (por enquanto a única em uso).
- **D Tipo:** Trade, Conversão, Depósito ou Saque.
- **E Par:** moeda base / moeda de cotação, como a Binance mostra (ex.: BTC/USDT, USDT/BRL). Em depósito/saque, só a moeda (ex.: BRL).
- **F Lado:** Compra ou Venda (da moeda base). Vazio em depósito/saque.
- **G Preço:** preço do comprovante, na moeda de cotação.
- **H Quantidade:** quantidade da moeda base (em depósito/saque, o valor).
- **I Total:** total do comprovante, na moeda de cotação. Vazio em depósito/saque.
- **J Taxa** e **K Moeda da taxa:** como no comprovante (ex.: 0,0000003 BTC).
- **L Link do print:** URL simples do arquivo na pasta Comprovantes.
- **M Obs:** livre.

## Regras já decididas

- Tudo o que vem do comprovante entra como valor fixo, nunca fórmula ("menos fórmula, menos crash").
- Uma linha por ordem, copiando o comprovante como está. Nada de duas linhas por troca, nada de converter para USD ou BRL.
- Data e hora exatamente como no comprovante (horário local). Não converter fuso.
- O Nº ordem é a chave: serve para achar duplicados e buscar transações. A planilha pinta de vermelho a linha com Nº ordem repetido.
- Ordem executada em partes: uma linha só, com os totais que o comprovante da ordem mostra.
- ID cortado no print (com `***`): lançar como aparece no print. É definitivo: já basta para diferenciar.
- Não importar o histórico exportado da Binance: os lançamentos vêm dos prints.
- Por enquanto não há P2P, transferências nem rendimentos. Se aparecer, perguntar com menu de opções antes de criar um tipo novo.

## Antes de escrever na planilha

1. Ler o print e extrair os campos das colunas acima.
2. Procurar o Nº ordem na coluna A. Se já existir, parar e avisar.
3. Conferir se a moeda e o par estão na aba Listas; se não, acrescentar antes.
4. Salvar o print na pasta Comprovantes com o nome `AAAA-MM-DD_HHMMSS_PAR_TIPO_IDORDEM.png` (par sem barra; TIPO = COMPRA, VENDA, DEPOSITO ou SAQUE; se o ID tiver `***`, trocar por hífen só no nome do arquivo).
5. Gravar a linha na Transações na posição certa por data, com o link do print.
6. Reler a linha gravada e mostrar um resumo curto.

Passo a passo detalhado: [checklist-lancamentos.md](checklist-lancamentos.md).

## Dashboard

Página do Claude (artifact) que lê ao vivo as abas Transações e Cotações. Código e testes em [`../dashboard/`](../dashboard/). Aba **Cotações**: só fórmulas GOOGLEFINANCE, puxa as moedas da aba Listas (coluna D); célula G2 = Meta BTC (digitar), G3 = início do histórico. Nunca escrever fórmulas na aba Transações. Desenho: [desenho-dashboard.md](desenho-dashboard.md).
