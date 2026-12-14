import {
  CONTRACT_MULTIPLIER,
  RISK_FREE_RATE,
  SLIPPAGE_PER_SHARE,
  STRATEGIES,
  TRADING_DAYS_PER_YEAR,
} from './data.js';

/**
 * Standard normal cumulative distribution function N(x)
 * using Abramowitz & Stegun approximation (error < 7.5e-8).
 */
export function normalCDF(x) {
  const sign = x < 0 ? -1 : 1;
  const absX = Math.abs(x) / Math.SQRT2;
  const t = 1.0 / (1.0 + 0.3275911 * absX);
  const y =
    1.0 -
    ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t +
      0.254829592) *
      t *
      Math.exp(-absX * absX);
  return 0.5 * (1.0 + sign * y);
}

/**
 * Time to expiration in trading years: T = (5 - d) / 252
 */
export function getTimeToExpiration(turnIndex) {
  if (turnIndex >= 5) return 0;
  return (5 - turnIndex) / TRADING_DAYS_PER_YEAR;
}

/**
 * Volatility Skew & Sell-Off Shock Modifier:
 * sigma_eff = sigma_base * (1 + 0.15 * max(0, (S - K)/S)) * (1 + 1.5 * max(0, -(S_d - S_{d-1})/S_{d-1}))
 */
export function getEffectiveVolatility(baselineIV, spot, strike, prevSpot = null) {
  const skewFactor = 1 + 0.15 * Math.max(0, (spot - strike) / spot);
  let shockFactor = 1;
  if (prevSpot !== null && prevSpot > 0 && spot < prevSpot) {
    const dropPct = -(spot - prevSpot) / prevSpot;
    shockFactor = 1 + 1.5 * Math.max(0, dropPct);
  }
  return baselineIV * skewFactor * shockFactor;
}

/**
 * Black-Scholes-Merton option price (or intrinsic value at T = 0).
 */
export function priceOption({
  optionType,
  spot,
  strike,
  turnIndex,
  baselineIV,
  prevSpot = null,
}) {
  const T = getTimeToExpiration(turnIndex);
  if (T <= 0) {
    return optionType === 'CALL'
      ? Math.max(0, spot - strike)
      : Math.max(0, strike - spot);
  }

  const sigma = getEffectiveVolatility(baselineIV, spot, strike, prevSpot);
  const sqrtT = Math.sqrt(T);
  const d1 =
    (Math.log(spot / strike) + (RISK_FREE_RATE + (sigma * sigma) / 2) * T) /
    (sigma * sqrtT);
  const d2 = d1 - sigma * sqrtT;

  if (optionType === 'CALL') {
    return (
      spot * normalCDF(d1) -
      strike * Math.exp(-RISK_FREE_RATE * T) * normalCDF(d2)
    );
  }
  return (
    strike * Math.exp(-RISK_FREE_RATE * T) * normalCDF(-d2) -
    spot * normalCDF(-d1)
  );
}

/**
 * Intrinsic value per share of an option at spot.
 */
export function intrinsicValue(optionType, spot, strike) {
  return optionType === 'CALL' ? Math.max(0, spot - strike) : Math.max(0, strike - spot);
}

/**
 * Which strike of the spread is the short (sold) leg.
 * Bull Call: sell K_high call. Bear Call: sell K_low call.
 * Bull Put: sell K_high put. Bear Put: sell K_low put.
 */
export function getShortLegKey(strategyId) {
  return ['BULL_CALL', 'BULL_PUT'].includes(strategyId) ? 'kHigh' : 'kLow';
}

/**
 * Early assignment check on the short leg, run at each daily close (Turns 1-4).
 *
 * Model (American-style exercise, rational holder, no dividends):
 * - Only short PUTS are assignable. An American call on a non-dividend stock is
 *   never worth exercising early. The engine has no ex-dividend data, so short
 *   calls are never assigned (dividend-capture assignment is not modelled).
 * - A holder exercises a put early when its time value is smaller than the
 *   interest the exercise proceeds (K) would earn over the remaining life:
 *       timeValue < K * (1 - e^(-r*T))
 *   This is the standard early-exercise rule of thumb, not a full American
 *   pricer (no binomial tree). Deep ITM puts close to expiry hit it first.
 * - Assignment is treated as certain once the rule fires (worst case for the seller).
 */
export function checkEarlyAssignment({
  strategyId,
  spot,
  kLow,
  kHigh,
  turnIndex,
  baselineIV,
  prevSpot = null,
}) {
  const strat = STRATEGIES[strategyId];
  if (!strat) throw new Error(`Unknown strategy: ${strategyId}`);

  const T = getTimeToExpiration(turnIndex);
  if (T <= 0 || strat.optionType !== 'PUT') {
    return { assigned: false, reason: 'not-assignable' };
  }

  const shortStrike = getShortLegKey(strategyId) === 'kHigh' ? kHigh : kLow;
  const intrinsic = intrinsicValue('PUT', spot, shortStrike);
  if (intrinsic <= 0) {
    return { assigned: false, reason: 'out-of-the-money', shortStrike, intrinsic };
  }

  const putPrice = priceOption({
    optionType: 'PUT',
    spot,
    strike: shortStrike,
    turnIndex,
    baselineIV,
    prevSpot,
  });
  const timeValue = putPrice - intrinsic;
  const threshold = shortStrike * (1 - Math.exp(-RISK_FREE_RATE * T));

  return {
    assigned: timeValue < threshold,
    reason: timeValue < threshold ? 'early-exercise-optimal' : 'time-value-remaining',
    shortStrike,
    intrinsic,
    timeValue,
    threshold,
  };
}

/**
 * Per-share mid-price V_t of a vertical spread at a given turn.
 * If shortLegAssigned is true, the short leg is marked at intrinsic value
 * (the holder exercised, so its remaining time value is gone).
 */
export function priceSpreadMid({
  strategyId,
  spot,
  kLow,
  kHigh,
  turnIndex,
  baselineIV,
  prevSpot = null,
  shortLegAssigned = false,
}) {
  const strat = STRATEGIES[strategyId];
  if (!strat) throw new Error(`Unknown strategy: ${strategyId}`);

  let pLow = priceOption({
    optionType: strat.optionType,
    spot,
    strike: kLow,
    turnIndex,
    baselineIV,
    prevSpot,
  });
  let pHigh = priceOption({
    optionType: strat.optionType,
    spot,
    strike: kHigh,
    turnIndex,
    baselineIV,
    prevSpot,
  });

  if (shortLegAssigned) {
    if (getShortLegKey(strategyId) === 'kHigh') {
      pHigh = intrinsicValue(strat.optionType, spot, kHigh);
    } else {
      pLow = intrinsicValue(strat.optionType, spot, kLow);
    }
  }

  // Bull Call: Buy K_low Call - Sell K_high Call
  // Bear Call: Sell K_low Call - Buy K_high Call -> mid-price is C(K_low) - C(K_high)
  // Bull Put: Sell K_high Put - Buy K_low Put -> mid-price is P(K_high) - P(K_low)
  // Bear Put: Buy K_high Put - Sell K_low Put -> mid-price is P(K_high) - P(K_low)
  const rawMid = strat.optionType === 'CALL' ? pLow - pHigh : pHigh - pLow;
  const maxWidth = kHigh - kLow;
  return Math.max(0, Math.min(maxWidth, rawMid));
}

/**
 * Generate strike grid around spot (+/- 15%) using stock's strike step.
 */
export function generateStrikeGrid(spot, strikeStep) {
  const minStrike = spot * 0.85;
  const maxStrike = spot * 1.15;
  const start = Math.ceil(minStrike / strikeStep) * strikeStep;
  const end = Math.floor(maxStrike / strikeStep) * strikeStep;
  const strikes = [];
  for (let k = start; k <= end + 1e-9; k += strikeStep) {
    strikes.push(Number(k.toFixed(2)));
  }
  return strikes;
}

/**
 * Compute entry economics, collateral, max profit, max loss, and break-even for a spread order.
 */
export function computeOrderPreview({
  strategyId,
  spot,
  kLow,
  kHigh,
  contracts,
  turnIndex,
  baselineIV,
  prevSpot = null,
}) {
  const strat = STRATEGIES[strategyId];
  const width = kHigh - kLow;
  if (width <= 0) {
    return { valid: false, reason: 'K_high must be greater than K_low.' };
  }

  const v0 = priceSpreadMid({
    strategyId,
    spot,
    kLow,
    kHigh,
    turnIndex,
    baselineIV,
    prevSpot,
  });

  const multiplier = CONTRACT_MULTIPLIER * contracts;

  if (strat.type === 'DEBIT') {
    const entryPerShare = v0 + SLIPPAGE_PER_SHARE;
    const entryCost = entryPerShare * multiplier;
    const maxValue = width * multiplier;
    const maxProfit = maxValue - entryCost;
    const maxLoss = entryCost;
    const breakEven =
      strategyId === 'BULL_CALL'
        ? kLow + entryPerShare
        : kHigh - entryPerShare;

    if (maxProfit <= 0) {
      return {
        valid: false,
        reason: 'Entry cost exceeds spread width after slippage.',
        v0,
        entryCost,
        collateralRequired: entryCost,
        maxProfit,
        maxLoss,
        breakEven,
      };
    }

    return {
      valid: true,
      type: 'DEBIT',
      v0,
      entryPerShare,
      entryCost,
      collateralRequired: entryCost,
      maxProfit,
      maxLoss,
      breakEven,
    };
  }

  // CREDIT spread
  const entryPerShare = v0 - SLIPPAGE_PER_SHARE;
  if (entryPerShare <= 0) {
    return {
      valid: false,
      reason: 'Credit spread mid-price is too low to cover $0.03/sh slippage.',
      v0,
      entryCredit: 0,
      collateralRequired: width * multiplier,
      maxProfit: 0,
      maxLoss: width * multiplier,
      breakEven: kLow,
    };
  }

  const entryCredit = entryPerShare * multiplier;
  const widthTotal = width * multiplier;
  const collateralRequired = widthTotal - entryCredit;
  const maxProfit = entryCredit;
  const maxLoss = collateralRequired;
  const breakEven =
    strategyId === 'BULL_PUT'
      ? kHigh - entryPerShare
      : kLow + entryPerShare;

  return {
    valid: true,
    type: 'CREDIT',
    v0,
    entryPerShare,
    entryCredit,
    widthTotal,
    collateralRequired,
    maxProfit,
    maxLoss,
    breakEven,
  };
}

/**
 * Evaluate an open position at a given turn (Turns 0-4 use MTM with slippage; Turn 5 uses intrinsic with $0 slippage).
 */
export function evaluatePosition(position, stock, turnIndex, { shortLegAssigned = false } = {}) {
  const spot = stock.prices[turnIndex];
  const prevSpot = turnIndex > 0 ? stock.prices[turnIndex - 1] : null;
  const isExpiration = turnIndex >= 5;
  const slippage = isExpiration ? 0 : SLIPPAGE_PER_SHARE;

  const vt = priceSpreadMid({
    strategyId: position.strategyId,
    spot,
    kLow: position.kLow,
    kHigh: position.kHigh,
    turnIndex,
    baselineIV: stock.baselineIV,
    prevSpot,
    shortLegAssigned,
  });

  const multiplier = CONTRACT_MULTIPLIER * position.contracts;

  if (position.type === 'DEBIT') {
    const closePerShare = Math.max(0, vt - slippage);
    const currentValue = closePerShare * multiplier;
    const pnl = currentValue - position.entryCost;
    const pnlPct = position.entryCost > 0 ? (pnl / position.entryCost) * 100 : 0;
    return {
      vt,
      closePerShare,
      currentValue,
      pnl,
      pnlPct,
      netLiquidationContribution: currentValue,
    };
  }

  // CREDIT
  const buybackPerShare = Math.min(position.kHigh - position.kLow, vt + slippage);
  const buybackCost = buybackPerShare * multiplier;
  const pnl = position.entryCredit - buybackCost;
  const pnlPct =
    position.collateralLocked > 0 ? (pnl / position.collateralLocked) * 100 : 0;

  return {
    vt,
    buybackPerShare,
    buybackCost,
    pnl,
    pnlPct,
    netLiquidationContribution: -buybackCost,
  };
}

/**
 * Expiration payoff curve P&L across spot prices for the Trade Ticket payoff diagram.
 */
export function computeExpirationPayoffCurve({
  strategyId,
  kLow,
  kHigh,
  contracts,
  entryPerShare,
}) {
  const strat = STRATEGIES[strategyId];
  const width = kHigh - kLow;
  const minS = Math.max(0.5, kLow - width * 1.2);
  const maxS = kHigh + width * 1.2;
  const steps = 40;
  const points = [];
  const multiplier = CONTRACT_MULTIPLIER * contracts;

  for (let i = 0; i <= steps; i++) {
    const s = minS + ((maxS - minS) * i) / steps;
    const intrinsic =
      strat.optionType === 'CALL'
        ? Math.max(0, s - kLow) - Math.max(0, s - kHigh)
        : Math.max(0, kHigh - s) - Math.max(0, kLow - s);

    const pnl =
      strat.type === 'DEBIT'
        ? (intrinsic - entryPerShare) * multiplier
        : (entryPerShare - intrinsic) * multiplier;

    points.push({ spot: s, pnl });
  }

  return points;
}

// Leg order for each strategy: [action, strike key]
const LEG_LAYOUT = {
  BULL_CALL: [['Buy', 'kLow'], ['Sell', 'kHigh']],
  BULL_PUT: [['Sell', 'kHigh'], ['Buy', 'kLow']],
  BEAR_PUT: [['Buy', 'kHigh'], ['Sell', 'kLow']],
  BEAR_CALL: [['Sell', 'kLow'], ['Buy', 'kHigh']],
};

/**
 * Per-leg premium for the Trade Ticket. `mid` is the BSM price per share, before slippage.
 * `cashPerShare` is negative for a leg you pay for and positive for a leg you receive.
 */
export function computeLegPremiums({
  strategyId,
  spot,
  kLow,
  kHigh,
  turnIndex,
  baselineIV,
  prevSpot = null,
}) {
  const strat = STRATEGIES[strategyId];
  if (!strat) throw new Error(`Unknown strategy: ${strategyId}`);

  const legs = LEG_LAYOUT[strategyId].map(([action, key]) => {
    const strike = key === 'kLow' ? kLow : kHigh;
    const mid = priceOption({
      optionType: strat.optionType,
      spot,
      strike,
      turnIndex,
      baselineIV,
      prevSpot,
    });
    return {
      action,
      optionType: strat.optionType,
      strike,
      mid,
      cashPerShare: action === 'Buy' ? -mid : mid,
    };
  });

  const netMidPerShare = legs.reduce((sum, leg) => sum + leg.cashPerShare, 0);
  return { legs, netMidPerShare };
}
