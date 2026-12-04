# Checklist — Lançamentos na planilha

> Cópia do Google Doc mantido no Drive. IDs reais trocados por marcadores `<...>`.

Planilha "Carteira Cripto - Transações" (id `<ID_DA_PLANILHA>`), aba Transações. Uma linha por comprovante, tudo digitado como no print, sem fórmula e sem converter moeda.

## Para cada print

1. Ler o print: nº da ordem (ou ID da transação), data/hora, par, lado, preço, quantidade, total, taxa e moeda da taxa.
2. Procurar o nº na coluna A. Se já existir, parar e avisar: o comprovante já foi lançado.
3. Conferir na aba Listas se a moeda e o par existem. Se não, acrescentar lá primeiro.
4. Salvar o print na pasta Comprovantes (id `<ID_PASTA_COMPROVANTES>`) com o nome `AAAA-MM-DD_HHMMSS_PAR_TIPO_IDORDEM.png`. Par sem barra; TIPO = COMPRA, VENDA, DEPOSITO ou SAQUE. Ex.: `2026-01-15_103000_BTCUSDT_COMPRA_12345678901.png`.
5. Gravar a linha na posição certa por data (inserir uma linha se o print for mais antigo que o último lançado).
6. Reler a linha e mostrar: nº, data, par, lado, quantidade, total e taxa.

## Trade (compra ou venda)

- A Nº ordem, B Data/Hora, C Conta (`<sua conta>`), D Tipo = Trade.
- E Par como no topo do print (ex.: BTC/USDT). F Lado = Compra ou Venda, como no campo Tipo do print ("Mercado / Comprar" = Compra).
- G Preço = Média/Preço do print. H Quantidade = Preenchida/Quantia. I Total = Total do print (na moeda de cotação).
- J Taxa e K Moeda da taxa como no print (ex.: 0,0000003 e BTC). Não descontar a taxa da quantidade.
- L Link do print. M Obs: ex. "Ordem a mercado".
- Ordem executada em partes: uma linha só, com os totais do comprovante da ordem.

## Depósito ou saque de reais

- A = ID da transação como aparece no print (se vier com `***`, lançar assim e anotar em Obs). D Tipo = Depósito ou Saque.
- E Par = a moeda (BRL). F Lado, G Preço e I Total ficam vazios. H Quantidade = valor (ex.: 200).
- J Taxa e K Moeda da taxa como no print (ex.: 0 e BRL). M Obs: ex. "Pix do banco".

## Casos fora do padrão

- Conversão (Binance Convert): D Tipo = Conversão; par como a Binance mostra a cotação; Lado = Compra da moeda recebida; Preço = cotação mostrada.
- P2P, transferências entre contas, rendimentos ou airdrops: ainda não existem na planilha. Perguntar com menu de opções antes de lançar.
- Qualquer dúvida (conta, campo faltando no print, valor que não bate): perguntar com menu de opções, nunca inventar.
