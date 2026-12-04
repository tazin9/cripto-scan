# Dashboard Carteira Cripto — Plano de construção

> Executar tarefa a tarefa (superpowers:executing-plans). Passos com `- [ ]`.

**Objetivo:** dashboard (página do Claude) que lê ao vivo a planilha "Carteira Cripto - Transações" e mostra patrimônio × aportado × lucro, por moeda, histórico, alocação, taxas, meta BTC e alertas.

**Arquitetura:** a planilha ganha uma aba **Cotações** (só GOOGLEFINANCE, nunca lê Transações). A página lê `Transações`, `Cotações` pelo conector Google Sheets (capability `mcp`), roda um motor de cálculo puro em JS e desenha a tela. O motor é um arquivo separado testado com Node.

**Tecnologia:** HTML + JS puro, sem framework; gráficos em SVG próprio; Node 18+ `node --test` para o motor.

**Spec:** Google Doc "Desenho do Dashboard — Carteira Cripto" (arquivo `docs/desenho-dashboard.md`).

## Restrições globais
- Aba Transações nunca é escrita pelo dashboard nem pelas fórmulas. Planilha id `COLE_AQUI_O_ID_DA_PLANILHA`, locale pt_BR (fórmulas com `;`).
- Números chegam como texto pt_BR ("59.697,89", "0,0003"); datas "dd/mm/aaaa hh:mm:ss" hora local, sem conversão de fuso.
- Moeda padrão BRL; botão USD; cotação do dólar "automática / minha" (a "minha" fica no aparelho, localStorage). Aportado em USD = aportado BRL ÷ cotação escolhida; histórico em USD usa a cotação de cada dia.
- USDT = 1 USD (sem histórico próprio no Google Finance).
- Layout responsivo; seções tabela/pizza/linha em sanfona (tabela aberta, demais fechadas, estado lembrado no aparelho).
- Textos da tela em português.

## Revisão: riscos que nenhum teste cobre sozinho
1. Linha com campo vazio ou número ilegível → linha ignorada e listada num aviso, nunca NaN na tela.
2. Moeda com "⚠ não encontrada" → valor dela fica fora do total e o topo avisa.
3. Conector não autorizado ou falha de leitura → mensagem clara com botão de tentar de novo; nada de tela branca.
4. Saldo negativo de alguma moeda → aviso "falta lançar algum comprovante".
5. Dia sem fechamento no histórico (feriado do dólar) → usa o último fechamento anterior.

---

### Tarefa 1: Aba Cotações

**Arquivo:** planilha, nova aba `Cotações`.

Layout (linha 1 = cabeçalhos):
- `A2:A` Moeda = `=FILTER(Listas!D2:D;Listas!D2:D<>"")`
- `B` Preço BRL: BRL→1; USD/USDT→ `GOOGLEFINANCE("CURRENCY:USDBRL")`; senão `GOOGLEFINANCE("CURRENCY:"&A&"BRL")`
- `C` Preço USD: USD/USDT→1; BRL→ `1/GOOGLEFINANCE("CURRENCY:USDBRL")`; senão `GOOGLEFINANCE("CURRENCY:"&A&"USD")`
- `D` Status: "ok" ou "⚠ não encontrada" (IFERROR); B/C vazios quando erro.
- `F1` "USD/BRL hoje", `G1` = `GOOGLEFINANCE("CURRENCY:USDBRL")`
- `F2` "Meta BTC", `G2` vazio (o dono preenche)
- `F3` "Início do histórico", `G3` = 02/12/2026 (data digitada)
- Histórico a partir de `I1`: `I` Data (do USDBRL diário desde G3), `J` USD (fechamento USDBRL), `K..T` uma coluna por cripto (cabeçalho = moeda da lista que não seja BRL/USD/USDT; fechamento em BRL alinhado pela data, último valor anterior se faltar).

- [ ] Criar a aba e as fórmulas.
- [ ] Verificar lendo `Cotações!A1:T10`: BTC com preço BRL e USD numéricos, demais moedas ok ou ⚠, histórico com linhas de 02/12/2026 em diante.

### Tarefa 2: Motor de cálculo

**Arquivos:** `dashboard/engine.js` (ES module, sem DOM), `dashboard/engine.test.mjs`.

**Interfaces (produz):**
- `parseNum(s: string) -> number|null` (pt_BR)
- `parseDate(s: string) -> Date|null`
- `parseTransacoes(rows: string[][]) -> {txs: Tx[], invalid: {row:number, reason:string}[]}`; Tx = {id, date, conta, tipo, base, quote, lado, preco, qtd, total, taxa, moedaTaxa, link, obs}
- `parseCotacoes(rows) -> {prices: {[moeda]: {brl, usd, ok}}, usdbrl, metaBtc, history: {dates: string[], usdbrl: number[], coins: {[moeda]: number[]}}}`
- `computePortfolio(txs, cot) -> {holdings: {[moeda]: {qtd, custoBRL, custoUSD, pmBRL, realizadoBRL, realizadoUSD}}, aportadoBRL, taxasBRL, taxasUSD, negativos: string[]}`
- `valuate(portfolio, cot, {moeda:'BRL'|'USD', usdbrl}) -> {patrimonio, aportado, lucro, lucroPct, linhas: [...], alocacao: [...], taxas, taxasPct, btc: {qtd, sats, pm, preco, metaPct}}`
- `history(txs, cot, moeda) -> {date, valor, aportado}[]`

Regras (do spec §7): Depósito +qtd na moeda do Par (BRL soma aportado); Saque −qtd; Trade/Conversão Compra +qtd BASE −total QUOTE, Venda −qtd BASE +total QUOTE; taxa −taxa na moeda da taxa; custo médio ponderado: BRL custo = face; BASE comprada herda custo da QUOTE gasta pelo preço médio da QUOTE; taxa cobrada na moeda recebida reduz qtd mantendo custo.

- [ ] Escrever testes com um conjunto de exemplo (5 linhas fictícias: 2 depósitos em BRL, compra de USDT/BRL, 2 compras de BTC/USDT):
  - saldos de BTC, USDT e BRL batem com a conta feita à mão (±1e-9); BRL termina em 0.
  - aportadoBRL = soma dos depósitos em BRL.
  - soma dos custos BRL de todas as moedas = aportado (±1e-6) (sem vendas, custo total = aportado).
  - linha com Preço "abc" vai para `invalid`, não quebra.
  - saldo negativo aparece em `negativos`.
  - venda: depois de vender metade do BTC, realizadoBRL = recebido − pm × qtd vendida.
- [ ] `node --test dashboard/engine.test.mjs` falha → implementar → passa.

### Tarefa 3: Página do dashboard

**Arquivo:** `dashboard/index.html` (importa o motor inline), publicado como artifact com `capabilities: {mcp: {servers: [{server: "Google Sheets", tools: ["get_values"]}]}}`.

Tela, de cima para baixo:
1. Barra: BRL | USD + cotação do dólar (chave automática/minha + campo).
2. Avisos (⚠ moeda não encontrada, saldo negativo, linhas ignoradas, falha de leitura com "tentar de novo").
3. Topo: Patrimônio hoje · Aportado · Lucro (valor e %).
4. Linha BTC: qtd, sats, preço médio, preço hoje; barra da meta se `metaBtc`.
5. Total pago em taxas (valor e % do aportado).
6. Sanfonas: Tabela por moeda (aberta) · Alocação (pizza) · Patrimônio no tempo (linha, filtros semana/mês/ano/tudo).
7. Últimas transações com link do print.

- [ ] Montar, publicar e abrir; verificar no celular (390px) e computador (1280px) com o emulador de artifact.

### Tarefa 4: Conferência

- [ ] Com dados reais: BTC e aportado batendo com a planilha, lucro = patrimônio − aportado; trocar para USD e conferir; definir cotação "minha" e conferir que só os valores de hoje mudam.
- [ ] Atualizar o CLAUDE.md com o link do dashboard.
