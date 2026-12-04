// O motor soma o histórico pulando moeda sem preço: a linha cairia como se ela não valesse nada.
import { computePortfolio, priceOn } from './engine.js';

// Moedas com saldo em algum dia (a partir de `desde`) para o qual o motor não acha preço:
// sem preço de hoje e sem histórico até aquele dia.
export function moedasSemPrecoNoHistorico(txs, cot, desde = '') {
  const faltam = new Set();
  for (const dia of cot.history.dates) {
    if (dia < desde) continue;
    for (const [moeda, x] of Object.entries(computePortfolio(txs, cot, dia).holdings)) {
      if (x.qtd > 1e-9 && priceOn(cot, moeda, dia) === null) faltam.add(moeda);
    }
  }
  return [...faltam].sort();
}
