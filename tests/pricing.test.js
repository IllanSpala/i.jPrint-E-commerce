import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculatePlatformFee,
  calculatePrintPricing,
  solveChannelPricing,
} from '../src/lib/cre/pricing.js';

test('Estrela 10 Pontas (Lote 4x Silk) bate no centavo com o relatório A1 (Direta, Shopee e ML)', () => {
  // Mesa 4x: 90,3g Silk (R$ 0,12/g = R$ 10,836), 3h26, R$ 1,87/h, Falha 8%, MO R$ 1,50/un, Emb Dir R$ 0,80/un
  const dir = calculatePrintPricing({
    materialCostTotal: 90.3 * 0.12,
    hours: 3,
    minutes: 26,
    hourlyCost: 1.87,
    failurePct: 8,
    qty: 4,
    laborUnit: 1.5,
    extrasUnit: 0.8,
    platformId: 'Direto',
    manualUnitPrice: 12.9,
  });

  assert.equal(dir.error, null);
  assert.ok(Math.abs(dir.producaoPuraUnit - 4.66) <= 0.02);
  assert.ok(Math.abs(dir.custoUnitario - 6.96) <= 0.02);
  assert.ok(Math.abs(dir.valorLucroUnit - 5.94) <= 0.02);
  assert.ok(Math.abs(dir.bolsoUnit - 7.44) <= 0.02);
  assert.ok(Math.abs(dir.retornoHora - 8.67) <= 0.05);

  // Shopee (< R$ 80 -> 20% + R$ 4,00) com Emb E-comm R$ 2,50 e preço R$ 23,90
  const shp = calculatePrintPricing({
    materialCostTotal: 90.3 * 0.12,
    hours: 3,
    minutes: 26,
    hourlyCost: 1.87,
    failurePct: 8,
    qty: 4,
    laborUnit: 1.5,
    extrasUnit: 2.5,
    platformId: 'Shopee',
    manualUnitPrice: 23.9,
  });

  assert.equal(Number(shp.valorTaxaUnit.toFixed(2)), 8.78);
  assert.ok(Math.abs(shp.valorLucroUnit - 6.46) <= 0.02);
  assert.equal(shp.crossedThreshold, false);

  // Mercado Livre (< R$ 79 -> 13% + R$ 6,50) em R$ 24,90
  const ml = calculatePlatformFee('Mercado Livre', 24.9);
  assert.equal(Number(ml.fee.toFixed(2)), 9.74);
});

test('Degrau Shopee >= R$ 80 (14% + R$ 16) e ML >= R$ 79 (13% + R$ 20) é aplicado automaticamente', () => {
  // Estrela Flexi Playful: custo E-comm R$ 44,76 em Shopee R$ 99,90 -> 14% + R$ 16 = R$ 29,99
  const shp = solveChannelPricing({
    unitCost: 44.76,
    platformId: 'Shopee',
    manualUnitPrice: 99.9,
  });
  assert.equal(shp.crossedThreshold, true);
  assert.equal(Number(shp.feeUnit.toFixed(2)), 29.99);
  assert.equal(Number(shp.netProfitUnit.toFixed(2)), 25.15);

  // ML em R$ 104,90 -> 13% + R$ 20 = R$ 33,64
  const ml = solveChannelPricing({
    unitCost: 44.76,
    platformId: 'Mercado Livre',
    manualUnitPrice: 104.9,
  });
  assert.equal(ml.crossedThreshold, true);
  assert.equal(Number(ml.feeUnit.toFixed(2)), 33.64);
  assert.equal(Number(ml.netProfitUnit.toFixed(2)), 26.5);
});

test('Diferença matemática entre Margem (50%) e Markup (100%) e proteção contra margem + taxa >= 100%', () => {
  // Custo R$ 10,00 sem taxa:
  // - Markup 100% -> Preço R$ 20,00 (Lucro R$ 10,00 = 50% de margem)
  // - Margem 50%  -> Preço R$ 20,00 (Lucro R$ 10,00 = 100% de markup)
  const byMarkup = solveChannelPricing({ unitCost: 10, platformId: 'Direto', method: 'markup', targetPct: 100 });
  const byMargin = solveChannelPricing({ unitCost: 10, platformId: 'Direto', method: 'margem', targetPct: 50 });
  assert.equal(Number(byMarkup.unitPrice.toFixed(2)), 20);
  assert.equal(Number(byMargin.unitPrice.toFixed(2)), 20);
  assert.equal(Number(byMarkup.effectiveMarginPct.toFixed(1)), 50);
  assert.equal(Number(byMargin.effectiveMarkupPct.toFixed(1)), 100);

  // Shopee 20% + Margem 80% = 100% -> impossível, deve retornar erro claro
  const impossible = solveChannelPricing({ unitCost: 10, platformId: 'Shopee', method: 'margem', targetPct: 80 });
  assert.ok(impossible.error);
});

test('Falha percentual incide apenas sobre Material + Máquina, nunca sobre Mão de Obra ou Embalagem', () => {
  const res = calculatePrintPricing({
    materialCostTotal: 10,
    hours: 0,
    minutes: 0,
    hourlyCost: 1.87,
    failurePct: 10,
    qty: 1,
    laborUnit: 5,
    extrasUnit: 5,
    platformId: 'Direto',
    method: 'markup',
    targetPct: 0,
  });
  // Material 10 + 10% falha = 11; + MO 5 + Extras 5 = 21 (e NÃO 22!)
  assert.equal(Number(res.producaoPuraUnit.toFixed(2)), 11);
  assert.equal(Number(res.custoUnitario.toFixed(2)), 21);
});
