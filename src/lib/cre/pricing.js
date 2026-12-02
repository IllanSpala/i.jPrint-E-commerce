export const PLATAFORMAS_BR = {
  Direto: {
    id: 'Direto',
    label: 'Venda Direta (Pix / Local)',
    tiers: [{ min: 0, pct: 0, fixed: 0 }],
    threshold: null,
  },
  Shopee: {
    id: 'Shopee',
    label: 'Shopee BR (< R$ 80: 20%+R$ 4 | ≥ R$ 80: 14%+R$ 16)',
    tiers: [
      { min: 0, pct: 0.2, fixed: 4.0 },
      { min: 80, pct: 0.14, fixed: 16.0 },
    ],
    threshold: 80,
  },
  'Mercado Livre': {
    id: 'Mercado Livre',
    label: 'Mercado Livre Clássico (< R$ 79: 13%+R$ 6,50 | ≥ R$ 79: 13%+R$ 20)',
    tiers: [
      { min: 0, pct: 0.13, fixed: 6.5 },
      { min: 79, pct: 0.13, fixed: 20.0 },
    ],
    threshold: 79,
  },
  OLX: {
    id: 'OLX',
    label: 'OLX Pay (10%)',
    tiers: [{ min: 0, pct: 0.1, fixed: 0 }],
    threshold: null,
  },
};

export const A1_DEFAULTS = {
  custoHora: 1.87, // R$ 0,12/h energia + R$ 1,75/h depreciação/manutenção A1
  falhaPct: 8,     // 8-10% otimizado A1
  maoDeObraUnit: 1.5,
  margemDiretaPct: 46,
  margemMarketplacePct: 26,
};

export function getPlatformTier(platformId, unitPrice) {
  const plat = PLATAFORMAS_BR[platformId] || PLATAFORMAS_BR.Direto;
  const price = Math.max(0, Number(unitPrice) || 0);
  let chosen = plat.tiers[0];
  for (const tier of plat.tiers) {
    if (price >= tier.min) chosen = tier;
  }
  return { ...chosen, threshold: plat.threshold };
}

export function calculatePlatformFee(platformId, unitPrice) {
  const price = Math.max(0, Number(unitPrice) || 0);
  const tier = getPlatformTier(platformId, price);
  const fee = price * tier.pct + tier.fixed;
  return {
    fee,
    pct: tier.pct,
    fixed: tier.fixed,
    threshold: tier.threshold,
  };
}

/**
 * Calcula o preço unitário para um canal a partir do custo unitário,
 * método ('margem' | 'markup'), percentual alvo e opcionalmente um preço manual fixo.
 *
 * - Margem sobre a venda (líquida real):
 *   Lucro = Preço * (pct/100)
 *   Preço - TaxaPct*Preço - TaxaFixa - Custo = MargemPct*Preço
 *   => Preço = (Custo + TaxaFixa) / (1 - TaxaPct - MargemPct)
 *
 * - Markup sobre o custo:
 *   Lucro = Custo * (pct/100)
 *   Preço - TaxaPct*Preço - TaxaFixa = Custo + Lucro
 *   => Preço = (Custo * (1 + pct/100) + TaxaFixa) / (1 - TaxaPct)
 */
export function solveChannelPricing({
  unitCost,
  platformId = 'Direto',
  method = 'margem',
  targetPct = 46,
  manualUnitPrice = null,
}) {
  const cost = Math.max(0, Number(unitCost) || 0);
  const pct = Math.max(0, Number(targetPct) || 0) / 100;
  const plat = PLATAFORMAS_BR[platformId] || PLATAFORMAS_BR.Direto;

  if (manualUnitPrice != null && Number(manualUnitPrice) > 0) {
    const price = Number(manualUnitPrice);
    const feeInfo = calculatePlatformFee(platformId, price);
    const netProfit = price - cost - feeInfo.fee;
    const effectiveMarginPct = price > 0 ? (netProfit / price) * 100 : 0;
    const effectiveMarkupPct = cost > 0 ? (netProfit / cost) * 100 : 0;
    return {
      platformId: plat.id,
      unitPrice: price,
      feeUnit: feeInfo.fee,
      feePct: feeInfo.pct,
      feeFixed: feeInfo.fixed,
      threshold: feeInfo.threshold,
      netProfitUnit: netProfit,
      effectiveMarginPct,
      effectiveMarkupPct,
      crossedThreshold: Boolean(plat.threshold && price >= plat.threshold),
      nearThreshold: Boolean(plat.threshold && price >= plat.threshold - 5 && price < plat.threshold),
      error: null,
    };
  }

  function solveForTier(tier) {
    if (method === 'margem') {
      const denom = 1 - tier.pct - pct;
      if (denom <= 0.001) {
        return {
          error: `Margem (${(pct * 100).toFixed(0)}%) + Taxa do canal (${(tier.pct * 100).toFixed(0)}%) atingiu ou passou de 100%. Reduza a margem desejada.`,
        };
      }
      return { price: (cost + tier.fixed) / denom, tier };
    }
    const denom = 1 - tier.pct;
    if (denom <= 0.001) return { error: 'Taxa de canal inválida.' };
    const targetProfit = cost * pct;
    return { price: (cost + targetProfit + tier.fixed) / denom, tier };
  }

  // Tenta faixa inicial; se o preço calculado ultrapassar o degrau (R$ 79 / R$ 80), recalcula na faixa superior.
  let solved = solveForTier(plat.tiers[0]);
  if (solved.error) return { platformId: plat.id, error: solved.error };

  if (plat.tiers.length > 1 && solved.price >= plat.tiers[1].min) {
    const upper = solveForTier(plat.tiers[1]);
    if (upper.error) return { platformId: plat.id, error: upper.error };
    solved = upper;
  }

  const price = solved.price;
  const feeInfo = calculatePlatformFee(platformId, price);
  const netProfit = price - cost - feeInfo.fee;
  const effectiveMarginPct = price > 0 ? (netProfit / price) * 100 : 0;
  const effectiveMarkupPct = cost > 0 ? (netProfit / cost) * 100 : 0;

  return {
    platformId: plat.id,
    unitPrice: price,
    feeUnit: feeInfo.fee,
    feePct: feeInfo.pct,
    feeFixed: feeInfo.fixed,
    threshold: plat.threshold,
    netProfitUnit: netProfit,
    effectiveMarginPct,
    effectiveMarkupPct,
    crossedThreshold: Boolean(plat.threshold && price >= plat.threshold),
    nearThreshold: Boolean(plat.threshold && price >= plat.threshold - 5 && price < plat.threshold),
    error: null,
  };
}

/**
 * Fórmula auditável do Relatório A1:
 *  - Produção Pura (mesa) = Material + (HorasMesa × CustoHora)
 *  - Reserva de Falha     = Produção Pura × (Falha% / 100)  [NÃO incide sobre MO nem Embalagem]
 *  - Custo Produção Unit  = (Produção Pura + Reserva de Falha) / QtdMesa
 *  - Custo Total Unit     = Custo Produção Unit + Mão de Obra Unit + Extras/Embalagem Unit
 *  - Bolso Unit           = Lucro Líquido Unit + Mão de Obra Unit
 *  - Retorno / Hora A1    = (Bolso Unit × QtdMesa) / HorasMesa
 */
export function calculatePrintPricing({
  materialCostTotal = 0,
  hours = 0,
  minutes = 0,
  hourlyCost = A1_DEFAULTS.custoHora,
  failurePct = A1_DEFAULTS.falhaPct,
  qty = 1,
  laborUnit = 0,
  extrasUnit = 0,
  platformId = 'Direto',
  method = 'margem',
  targetPct = 46,
  manualUnitPrice = null,
}) {
  const copias = Math.max(1, parseInt(qty, 10) || 1);
  const tempoTotalHoras = Math.max(0, (Number(hours) || 0) + (Number(minutes) || 0) / 60);
  const tempoUnitHoras = tempoTotalHoras / copias;

  const matTotal = Math.max(0, Number(materialCostTotal) || 0);
  const opTotal = Math.max(0, Number(hourlyCost) || 0) * tempoTotalHoras;
  const baseProducaoTotal = matTotal + opTotal;
  const falhaRatio = Math.max(0, Number(failurePct) || 0) / 100;
  const reservaTotal = baseProducaoTotal * falhaRatio;
  const producaoPuraTotal = baseProducaoTotal + reservaTotal;
  const producaoPuraUnit = producaoPuraTotal / copias;

  const moUnit = Math.max(0, Number(laborUnit) || 0);
  const extraUnit = Math.max(0, Number(extrasUnit) || 0);

  const custoTotalUnit = producaoPuraUnit + moUnit + extraUnit;
  const custoTotalGlobal = custoTotalUnit * copias;

  const channel = solveChannelPricing({
    unitCost: custoTotalUnit,
    platformId,
    method,
    targetPct,
    manualUnitPrice,
  });

  if (channel.error) {
    return { error: channel.error };
  }

  const bolsoUnit = channel.netProfitUnit + moUnit;
  const bolsoTotal = bolsoUnit * copias;
  const retornoHora = tempoUnitHoras > 0 ? bolsoUnit / tempoUnitHoras : 0;

  return {
    error: null,
    copias,
    tempoTotalHoras,
    tempoUnitHoras,
    custoMateriaisTotal: matTotal,
    custoOperacionalTotal: opTotal,
    custoReservaTotal: reservaTotal,
    producaoPuraTotal,
    producaoPuraUnit,
    maoDeObraUnit: moUnit,
    maoDeObraTotal: moUnit * copias,
    custoExtrasUnit: extraUnit,
    custoExtrasTotal: extraUnit * copias,
    custoUnitario: custoTotalUnit,
    custoTotalGlobal,
    precoFinalUnit: channel.unitPrice,
    precoFinalTotal: channel.unitPrice * copias,
    valorTaxaUnit: channel.feeUnit,
    valorTaxaTotal: channel.feeUnit * copias,
    taxaPct: channel.feePct,
    taxaFixa: channel.feeFixed,
    valorLucroUnit: channel.netProfitUnit,
    valorLucroTotal: channel.netProfitUnit * copias,
    margemEfetiva: channel.effectiveMarginPct,
    markupEfetivo: channel.effectiveMarkupPct,
    bolsoUnit,
    bolsoTotal,
    retornoHora,
    crossedThreshold: channel.crossedThreshold,
    nearThreshold: channel.nearThreshold,
    threshold: channel.threshold,
  };
}
