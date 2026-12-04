# Desenho do Dashboard — Carteira Cripto

> Exportado do Google Doc "Desenho do Dashboard — Carteira Cripto" (aprovado em 2026-12-04). ID da planilha e valores reais de transações foram removidos.

## 1. Para que serve

Responder num olhar: **quanto meu patrimônio em cripto vale hoje, quanto eu coloquei do banco e quanto ganhei ou perdi**, em reais por padrão ou em dólar. Substitui o resumo da planilha antiga sem nenhuma fórmula na planilha de lançamentos.

## 2. Objetivos, não-objetivos e o que seria um fracasso

**Objetivos**

- Topo com patrimônio hoje × total aportado × lucro (R$ e %).
- Por moeda: quantidade, preço médio, valor atual, lucro realizado e não realizado, resultado.
- Histórico do patrimônio desde a primeira transação, com filtro de período.
- Funcionar igual no celular e no computador.
- Refletir na hora qualquer lançamento ou correção feita na planilha.

**Não-objetivos**

- Rastreio lote a lote / "compra de origem", meta de lucro para vender, visão por conta, registro diário por tarefa agendada, cotação manual por moeda.

**Seria um fracasso mesmo funcionando**

- Alterar ou recalcular os dados das transações: cada linha da aba Transações continua exatamente como no comprovante.
- Exigir manutenção manual além de lançar comprovantes e cadastrar moedas novas na aba Listas.

## 3. Fontes de dados

**Planilha "Carteira Cripto - Transações"** (id configurável no `dashboard/index.html`, locale pt_BR)

- **Transações** (só dados, intocada): A Nº ordem, B Data/Hora, C Conta, D Tipo, E Par, F Lado, G Preço, H Quantidade, I Total, J Taxa, K Moeda da taxa, L Link do print, M Obs.
- **Listas**: coluna D Moedas é a lista de moedas.
- **Cotações** (só consulta; nenhuma fórmula lê a aba Transações):
  - Lista de moedas puxada de `Listas!D` (moeda nova cadastrada em Listas aparece sozinha).
  - Para cada moeda: preço em BRL e em USD via `GOOGLEFINANCE("CURRENCY:" & moeda & "BRL")` e `GOOGLEFINANCE("CURRENCY:" & moeda & "USD")`; BRL = 1 em BRL; USD/USDT = 1 em USD.
  - Status: "⚠ não encontrada" quando o Google Finance devolve erro.
  - Cotação USD/BRL de hoje.
  - Bloco de histórico diário (fechamento) de BTC/BRL e USD/BRL desde a data da primeira transação (data digitada uma vez na aba), e de qualquer outra cripto cadastrada.

**Teste feito em 2026-12-04:** preço de hoje funciona para BTC, USD, USDT, ETH e SOL em BRL/USD; histórico diário funciona para BTCBRL e USDBRL; USDTBRL e USDTUSD não têm histórico/valor, então USDT é tratado como 1 USD; moeda inexistente dá `#N/A`.

## 4. Como construir (abordagens)

| Abordagem | Prós | Contras | Decisão |
| --- | --- | --- | --- |
| **Página do Claude (artifact) lendo a planilha ao vivo** | Faz qualquer conta; abre por link no celular e no computador; planilha segue sendo a única fonte | Precisa autorizar o acesso ao Google uma vez | **Escolhida** |
| Aba de dashboard dentro da planilha | Tudo num lugar | Volta a encher a planilha de fórmulas | Descartada |
| Looker Studio | Lê planilhas bem | Não calcula preço médio nem reconstrói histórico a partir das transações; sem a chave de cotação manual | Descartada |

Risco levantado e resolvido: buscar cotação direto da internet de dentro da página poderia ser bloqueado. Por isso as cotações vêm da aba Cotações, lida junto com a planilha.

## 5. Decisões do dono

- Itens mantidos da planilha antiga: posição por moeda (qtd, custo, preço médio, valor, lucro não realizado, realizado, resultado), total aportado, cotação automática, histórico (semana/mês), pizza de alocação, linha do patrimônio.
- **Moeda:** BRL por padrão; botão para Dólar; ao lado, a cotação do dólar com chave "automática / minha". A cotação "minha" só converte os valores de hoje (patrimônio e aportado); nunca muda as transações.
- **Topo:** quanto tenho × quanto coloquei (patrimônio hoje, total aportado, lucro R$ e %), com BTC acumulado e preço médio logo abaixo.
- **Aparelhos:** celular e computador igualmente, com layout que se adapta.
- **Atualização:** lê a planilha ao vivo toda vez que abre.
- **Sanfona:** tabela por moeda, pizza de alocação e linha do patrimônio em blocos que abrem e fecham.
- **Cotações:** aba própria, só consulta; moeda nova entra sozinha e é buscada no Google Finance; se não achar, avisa.
- **Alerta de saldo negativo:** se o saldo calculado de qualquer moeda ficar abaixo de zero, o topo avisa "falta lançar algum comprovante" com a moeda e o saldo.
- **Total pago em taxas:** soma de todas as taxas, convertidas pela cotação do dia de cada transação, em R$ (ou US$) e em % do total aportado.
- **Meta de acumulação de BTC:** barra de progresso BTC acumulado ÷ meta. A meta fica na célula "Meta BTC" da aba Cotações; vazia = barra escondida.

## 6. Escolhas do Claude (aceitas, podem ser revistas)

- **Aportado** = depósitos em BRL − saques em BRL. Em USD: aportado em BRL ÷ cotação do dólar escolhida no topo. Só a linha do histórico usa a cotação de cada dia.
- **Patrimônio** inclui o saldo em reais parado na corretora, não só cripto.
- **Taxas** entram no custo: quando a taxa é cobrada na moeda recebida, a quantidade líquida = Quantidade − Taxa; o preço médio sobe.
- **Preço médio** por moeda (custo médio ponderado), em vez de lote a lote. Venda realiza lucro = valor recebido − preço médio × qtd vendida.
- **Cotação "minha"** guardada no próprio aparelho (cada aparelho lembra a sua).
- **Sanfona:** tabela aberta por padrão; pizza e linha fechadas; cada aparelho lembra como foi deixado.
- **Rodapé:** últimas transações, cada uma com link para o print.
- **Aviso no topo** quando alguma moeda estiver "⚠ não encontrada" ou quando a leitura da planilha falhar.

## 7. Regras de cálculo

Para cada linha de Transações, em ordem de Data/Hora:

- **Depósito:** + Quantidade na moeda do Par (ex.: BRL). Se BRL, soma no aportado.
- **Saque:** − Quantidade na moeda do Par. Se BRL, subtrai do aportado.
- **Trade / Conversão** com Par BASE/COTADA:
  - Compra: + Quantidade de BASE; − Total de COTADA.
  - Venda: − Quantidade de BASE; + Total de COTADA.
  - Taxa: − Taxa na Moeda da taxa.
- **Custo:** cada moeda carrega um custo em BRL. Numa compra, o custo da BASE recebida = custo proporcional da COTADA gasta (a COTADA sai pelo seu preço médio); BRL tem custo = valor de face. Numa venda, a BASE sai pelo preço médio e a diferença para o valor da COTADA recebida é lucro realizado.
- **Valor atual** = saldo × cotação de hoje (aba Cotações).
- **Histórico:** para cada dia desde a primeira transação, saldo de cada moeda naquele dia × fechamento do dia; visões semana/mês/ano/tudo.
- Números da planilha chegam em formato pt_BR (vírgula decimal, ponto de milhar) e datas como dd/mm/aaaa hh:mm:ss, hora local do comprovante.

## 8. Saldo inicial

Se já havia saldo em reais na corretora antes do primeiro comprovante lançado, lance uma linha `SALDO-INICIAL-BRL` (Depósito, sem comprovante). Ela conta como aportado e evita o alerta de saldo negativo.

## 9. O que fica para quem constrói

- Visual (cores, fontes, ícones), textos de rótulos, formato dos gráficos dentro do que foi decidido.
- Fórmulas exatas da aba Cotações (locale pt_BR: separador `;`).
- Tratamento de erros de leitura e estados vazios.
