---
name: "backup-comprovante"
description: "Sempre que o dono enviar um comprovante de transação (print da Binance), salvar a imagem na pasta Comprovantes do Drive com nome padronizado e linkar na tabela Comprovantes."
---

# Backup de comprovante

Use toda vez que chegar um comprovante de transação (print de ordem executada, depósito ou saque). Responda em português (pt-BR). Ignore a planilha antiga "modelo-gerenciador-cripto".

## Onde
- Planilha: "Carteira Cripto - Transações", id <ID_DA_PLANILHA>, na pasta bitcoin-pessoal > data-base (id <ID_PASTA_DATA_BASE>).
- Prints: pasta data-base > Comprovantes, id <ID_PASTA_COMPROVANTES>.
- Não existe aba Comprovantes separada nem aba de carteira: o print e os dados ficam na mesma linha da aba Transações.

## Aba Transações (cabeçalho na linha 1, dados da linha 2)
A Nº ordem (texto, chave única e obrigatória) · B Data/Hora (dd/mm/aaaa hh:mm:ss) · C Conta (<sua conta>) · D Tipo (Trade, Conversão, Depósito, Saque) · E Par (ex. BTC/USDT; em depósito/saque só a moeda, ex. BRL) · F Lado (Compra/Venda da moeda base; vazio em depósito/saque) · G Preço (moeda de cotação) · H Quantidade (moeda base) · I Total (moeda de cotação) · J Taxa · K Moeda da taxa · L Link do print (URL simples) · M Obs.
A aba Listas (Contas, Tipos, Lados, Moedas, Pares) alimenta as listas suspensas: moeda ou par novo entra lá antes.

## Passos
1. Leia o print e extraia: nº da ordem, data/hora exatamente como no comprovante (horário local, sem converter fuso), par ou moeda, tipo, lado, preço, quantidade, total, taxa e moeda da taxa.
2. Procure o nº da ordem na coluna A. Se já existir, pare e avise; não duplique. A planilha também pinta de vermelho um Nº ordem repetido.
3. Renomeie a imagem no padrão `AAAA-MM-DD_HHMMSS_PAR_TIPO_IDORDEM.png`: par sem barra e TIPO = COMPRA, VENDA, DEPOSITO ou SAQUE. Ex.: `2026-01-15_103000_BTCUSDT_COMPRA_12345678901.png`. Se o ID no print vier com *** , no nome do arquivo o *** vira hífen (na planilha fica como no print).
4. Salve a imagem na pasta Comprovantes. Se o conector não permitir enviar imagem, diga isso claramente em vez de fingir que salvou.
5. Grave uma linha na aba Transações, na posição certa por data, com os valores como no print (sem fórmula, sem converter moeda) e o link do arquivo na coluna L. Ordem executada em partes vira uma linha só, com os totais do comprovante.
6. Releia a linha gravada para conferir.

## Regras
- Valores que vêm do comprovante entram como valor fixo, nunca fórmula.
- Se algo for ambíguo (conta, tipo de operação, ID cortado), pergunte com um card de decisão (menu de opções).
- Diga no final, em uma linha, o nome do arquivo salvo e a linha criada.