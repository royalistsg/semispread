import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalCDF,
  getTimeToExpiration,
  getEffectiveVolatility,
  priceOption,
  priceSpreadMid,
  generateStrikeGrid,
  computeOrderPreview,
  evaluatePosition,
} from '../src/engine.js';
import { STOCKS } from '../src/data.js';

test('normalCDF accuracy', () => {
  assert.ok(Math.abs(normalCDF(0) - 0.5) < 1e-7);
  assert.ok(Math.abs(normalCDF(1.96) - 0.9750021) < 1e-5);
  assert.ok(Math.abs(normalCDF(-1.96) - 0.0249979) < 1e-5);
});

test('time to expiration T = (5 - d)/252', () => {
  assert.equal(getTimeToExpiration(0), 5 / 252);
  assert.equal(getTimeToExpiration(1), 4 / 252);
  assert.equal(getTimeToExpiration(4), 1 / 252);
  assert.equal(getTimeToExpiration(5), 0);
});

test('effective volatility skew and sell-off shock modifier', () => {
  // No skew when S <= K, no prior drop
  const base = getEffectiveVolatility(0.624, 150, 155, null);
  assert.equal(base, 0.624);

  // Skew when S > K: (150 - 135)/150 = 0.10 => 1 + 0.15 * 0.10 = 1.015
  const skewed = getEffectiveVolatility(0.60, 150, 135, null);
  assert.ok(Math.abs(skewed - 0.60 * 1.015) < 1e-9);

  // Sell-off shock when S_d < S_{d-1}: drop 10% => 1 + 1.5 * 0.10 = 1.15
  const shocked = getEffectiveVolatility(0.60, 90, 95, 100);
  assert.ok(Math.abs(shocked - 0.60 * 1.15) < 1e-9);
});

test('Friday expiration intrinsic settlement at T = 0', () => {
  assert.equal(
    priceOption({ optionType: 'CALL', spot: 150, strike: 145, turnIndex: 5, baselineIV: 0.6 }),
    5
  );
  assert.equal(
    priceOption({ optionType: 'CALL', spot: 140, strike: 145, turnIndex: 5, baselineIV: 0.6 }),
    0
  );
  assert.equal(
    priceOption({ optionType: 'PUT', spot: 140, strike: 145, turnIndex: 5, baselineIV: 0.6 }),
    5
  );
});

test('computeOrderPreview for Bull Call (Debit) and Bull Put (Credit)', () => {
  const nvda = STOCKS.find((s) => s.ticker === 'NVDA');
  const spot = nvda.prices[0]; // 150.49

  const bullCall = computeOrderPreview({
    strategyId: 'BULL_CALL',
    spot,
    kLow: 150,
    kHigh: 155,
    contracts: 2,
    turnIndex: 0,
    baselineIV: nvda.baselineIV,
  });
  assert.equal(bullCall.valid, true);
  assert.equal(bullCall.type, 'DEBIT');
  assert.ok(Math.abs(bullCall.entryCost - (bullCall.v0 + 0.03) * 200) < 1e-6);
  assert.ok(Math.abs(bullCall.maxProfit + bullCall.maxLoss - 5 * 200) < 1e-6);

  const bullPut = computeOrderPreview({
    strategyId: 'BULL_PUT',
    spot,
    kLow: 145,
    kHigh: 150,
    contracts: 2,
    turnIndex: 0,
    baselineIV: nvda.baselineIV,
  });
  assert.equal(bullPut.valid, true);
  assert.equal(bullPut.type, 'CREDIT');
  assert.ok(Math.abs(bullPut.entryCredit - (bullPut.v0 - 0.03) * 200) < 1e-6);
  assert.ok(Math.abs(bullPut.collateralRequired - (5 * 200 - bullPut.entryCredit)) < 1e-6);
});

test('evaluatePosition settles at $0 slippage on Turn 5', () => {
  const nvda = STOCKS.find((s) => s.ticker === 'NVDA');
  // NVDA Fri Dec 4 close = 138.81
  const bearPutPos = {
    strategyId: 'BEAR_PUT',
    type: 'DEBIT',
    kLow: 140,
    kHigh: 145,
    contracts: 1,
    entryCost: 220,
  };
  // At 138.81, 145/140 Bear Put is max width = $5.00 * 100 = $500.00
  const expEval = evaluatePosition(bearPutPos, nvda, 5);
  assert.equal(expEval.currentValue, 500);
  assert.equal(expEval.pnl, 280);
});

test('generateStrikeGrid covers +/- 15% around spot', () => {
  const strikes = generateStrikeGrid(150.49, 2.5);
  assert.ok(strikes[0] >= 150.49 * 0.85);
  assert.ok(strikes[strikes.length - 1] <= 150.49 * 1.15);
  assert.ok(strikes.includes(150));
  assert.ok(strikes.includes(152.5));
});
