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
  checkEarlyAssignment,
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

test('early assignment: deep ITM short put near expiry is assigned', () => {
  // Bull Put short leg = K_high 150. Spot 130 on Thu (turn 4): intrinsic 20, time value ~0.
  const r = checkEarlyAssignment({
    strategyId: 'BULL_PUT',
    spot: 130,
    kLow: 140,
    kHigh: 150,
    turnIndex: 4,
    baselineIV: 0.6,
    prevSpot: 135,
  });
  assert.equal(r.assigned, true);
  assert.equal(r.shortStrike, 150);
  assert.equal(r.intrinsic, 20);
  assert.ok(r.timeValue < r.threshold);
});

test('early assignment: no assignment when short put is OTM or ATM', () => {
  const otm = checkEarlyAssignment({
    strategyId: 'BULL_PUT', spot: 155, kLow: 140, kHigh: 150,
    turnIndex: 4, baselineIV: 0.6,
  });
  assert.equal(otm.assigned, false);
  assert.equal(otm.reason, 'out-of-the-money');

  const atm = checkEarlyAssignment({
    strategyId: 'BULL_PUT', spot: 150, kLow: 140, kHigh: 150,
    turnIndex: 1, baselineIV: 0.6,
  });
  assert.equal(atm.assigned, false);
});

test('early assignment: ITM put with meaningful time value is not assigned', () => {
  // Spot 145 vs K_high 150 with 4 weeks-ish left (turn 1) keeps time value well above threshold
  const r = checkEarlyAssignment({
    strategyId: 'BULL_PUT', spot: 145, kLow: 140, kHigh: 150,
    turnIndex: 1, baselineIV: 0.6,
  });
  assert.ok(r.timeValue > r.threshold);
  assert.equal(r.assigned, false);
});

test('early assignment: short calls and expiry are never assigned', () => {
  const call = checkEarlyAssignment({
    strategyId: 'BULL_CALL', spot: 200, kLow: 150, kHigh: 155,
    turnIndex: 4, baselineIV: 0.6,
  });
  assert.equal(call.assigned, false);
  assert.equal(call.reason, 'not-assignable');

  const exp = checkEarlyAssignment({
    strategyId: 'BULL_PUT', spot: 100, kLow: 140, kHigh: 150,
    turnIndex: 5, baselineIV: 0.6,
  });
  assert.equal(exp.assigned, false);
});

test('assigned Bull Put is marked with short put at intrinsic', () => {
  const stock = { prices: [150, 150, 150, 150, 130, 130], baselineIV: 0.6 };
  const pos = {
    strategyId: 'BULL_PUT', type: 'CREDIT', kLow: 140, kHigh: 150,
    contracts: 1, entryCredit: 200, collateralLocked: 800, widthTotal: 1000,
  };
  const assigned = evaluatePosition(pos, stock, 4, { shortLegAssigned: true });
  // Short 150 put marked at intrinsic (20); long 140 put at BSM market, capped at width 10.
  const longPut = priceOption({ optionType: 'PUT', spot: 130, strike: 140, turnIndex: 4, baselineIV: 0.6, prevSpot: 150 });
  const expectedVt = Math.min(10, Math.max(0, 20 - longPut));
  assert.ok(Math.abs(assigned.vt - expectedVt) < 1e-9, `vt=${assigned.vt} expected=${expectedVt}`);
  assert.ok(Math.abs(assigned.buybackPerShare - (assigned.vt + 0.03)) < 1e-9);

  // Assignment swaps the short put's BSM mark for intrinsic. The gap is the seller's extra cost.
  // Deep ITM European puts can price below intrinsic (interest on K), so this gap can be positive.
  const mtm = evaluatePosition(pos, stock, 4);
  const shortBsm = priceOption({ optionType: 'PUT', spot: 130, strike: 150, turnIndex: 4, baselineIV: 0.6, prevSpot: 150 });
  assert.ok(Math.abs((assigned.vt - mtm.vt) - (20 - shortBsm)) < 1e-9);
});
