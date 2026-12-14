import {
  CONTRACT_MULTIPLIER,
  SLIPPAGE_PER_SHARE,
  STARTING_BANKROLL,
  STOCKS,
  STRATEGIES,
  TURNS,
  TURN_RECAPS,
} from './data.js';
import {
  checkEarlyAssignment,
  computeExpirationPayoffCurve,
  computeLegPremiums,
  computeOrderPreview,
  evaluatePosition,
  generateStrikeGrid,
} from './engine.js';
import {
  renderPayoffDiagram,
  renderPriceChart,
  renderSparkline,
} from './charts.js';

const escapeHtml = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const fmtMoney = (n, showSign = false) => {
  const abs = Math.abs(n).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  if (showSign) {
    return `${n >= 0 ? '+' : '-'}$${abs}`;
  }
  return `${n < 0 ? '-' : ''}$${abs}`;
};

const fmtPct = (n, showSign = true) => {
  const s = Math.abs(n).toFixed(1);
  if (!showSign) return `${s}%`;
  return `${n >= 0 ? '+' : '-'}${s}%`;
};

function createInitialState() {
  return {
    turnIndex: 0,
    cash: STARTING_BANKROLL,
    lockedCollateral: 0,
    peakCapitalRisked: 0,
    selectedTicker: 'NVDA',
    selectedStrategy: 'BULL_CALL',
    kLow: null,
    kHigh: null,
    contracts: 1,
    openPositions: [],
    closedPositions: [],
    nextPosId: 1,
    logs: [{ turnIndex: 0, text: TURN_RECAPS[0], isShock: false }],
  };
}

let state = createInitialState();

// DOM references
const el = {
  turnBadge: document.getElementById('turn-badge'),
  turnTimeline: document.getElementById('turn-timeline'),
  metricNlv: document.getElementById('metric-nlv'),
  metricBp: document.getElementById('metric-bp'),
  metricUpnl: document.getElementById('metric-upnl'),
  btnNextTurn: document.getElementById('btn-next-turn'),
  btnScorecard: document.getElementById('btn-scorecard'),
  btnGuide: document.getElementById('btn-guide'),

  chartTicker: document.getElementById('chart-ticker'),
  chartCompany: document.getElementById('chart-company'),
  chartSpot: document.getElementById('chart-spot'),
  chartChg: document.getElementById('chart-chg'),
  mainPriceChart: document.getElementById('main-price-chart'),
  watchlistBody: document.getElementById('watchlist-body'),

  ticketStepInfo: document.getElementById('ticket-step-info'),
  ticketTicker: document.getElementById('ticket-ticker'),
  ticketCompany: document.getElementById('ticket-company'),
  ticketSpot: document.getElementById('ticket-spot'),
  ticketIv: document.getElementById('ticket-iv'),
  ticketStrikeStep: document.getElementById('ticket-strike-step'),
  strategyPills: document.getElementById('strategy-pills'),
  strategyDesc: document.getElementById('strategy-desc'),
  selectKLow: document.getElementById('select-klow'),
  selectKHigh: document.getElementById('select-khigh'),
  legsSummary: document.getElementById('legs-summary'),
  qtySlider: document.getElementById('qty-slider'),
  qtyDisplay: document.getElementById('qty-display'),
  qtyMaxLabel: document.getElementById('qty-max-label'),
  pmCostLabel: document.getElementById('pm-cost-label'),
  pmCostVal: document.getElementById('pm-cost-val'),
  pmCollatVal: document.getElementById('pm-collat-val'),
  pmMaxpVal: document.getElementById('pm-maxp-val'),
  pmMaxlVal: document.getElementById('pm-maxl-val'),
  pmBeVal: document.getElementById('pm-be-val'),
  payoffDiagram: document.getElementById('payoff-diagram'),
  orderError: document.getElementById('order-error'),
  tradeNotes: document.getElementById('trade-notes'),
  btnPlaceOrder: document.getElementById('btn-place-order'),

  openCount: document.getElementById('open-count'),
  realizedSummary: document.getElementById('realized-summary'),
  positionsList: document.getElementById('positions-list'),
  closedCount: document.getElementById('closed-count'),
  closedList: document.getElementById('closed-list'),
  turnLog: document.getElementById('turn-log'),

  scorecardModal: document.getElementById('scorecard-modal'),
  scorecardKpis: document.getElementById('scorecard-kpis'),
  scorecardHighlights: document.getElementById('scorecard-highlights'),
  scorecardTableWrap: document.getElementById('scorecard-table-wrap'),
  btnCloseModal: document.getElementById('btn-close-modal'),
  btnDismissModal: document.getElementById('btn-dismiss-modal'),
  btnReplay: document.getElementById('btn-replay'),
  guideModal: document.getElementById('guide-modal'),
  btnCloseGuide: document.getElementById('btn-close-guide'),
  btnGotItGuide: document.getElementById('btn-got-it-guide'),
};

function getStock(ticker) {
  return STOCKS.find((s) => s.ticker === ticker);
}

function getAvailableBuyingPower() {
  return Math.max(0, state.cash - state.lockedCollateral);
}

function getCurrentTotalRisked() {
  // Active capital at risk = locked collateral for credits + entryCost for open debits
  const openDebitCost = state.openPositions
    .filter((p) => p.type === 'DEBIT')
    .reduce((sum, p) => sum + p.entryCost, 0);
  const openCreditCollat = state.openPositions
    .filter((p) => p.type === 'CREDIT')
    .reduce((sum, p) => sum + p.collateralLocked, 0);
  return openDebitCost + openCreditCollat;
}

function syncPeakCapitalRisked() {
  const current = getCurrentTotalRisked();
  if (current > state.peakCapitalRisked) {
    state.peakCapitalRisked = current;
  }
}

function pickDefaultStrikes(stock, strategyId) {
  const spot = stock.prices[state.turnIndex];
  const strikes = generateStrikeGrid(spot, stock.strikeStep);
  // Find ATM index closest to spot
  let atmIdx = 0;
  let minDiff = Infinity;
  strikes.forEach((k, i) => {
    const diff = Math.abs(k - spot);
    if (diff < minDiff) {
      minDiff = diff;
      atmIdx = i;
    }
  });

  let lowIdx = atmIdx;
  let highIdx = Math.min(strikes.length - 1, atmIdx + 2);

  if (strategyId === 'BULL_PUT') {
    highIdx = atmIdx;
    lowIdx = Math.max(0, atmIdx - 2);
  } else if (strategyId === 'BEAR_PUT') {
    highIdx = atmIdx;
    lowIdx = Math.max(0, atmIdx - 2);
  } else if (strategyId === 'BEAR_CALL') {
    lowIdx = atmIdx;
    highIdx = Math.min(strikes.length - 1, atmIdx + 2);
  }

  if (lowIdx >= highIdx) {
    lowIdx = Math.max(0, strikes.length - 2);
    highIdx = strikes.length - 1;
  }

  state.kLow = strikes[lowIdx];
  state.kHigh = strikes[highIdx];
}

function computeAccountSummary() {
  let openUnrealizedPnl = 0;
  let openNlvDelta = 0;

  for (const pos of state.openPositions) {
    const stock = getStock(pos.ticker);
    const ev = evaluatePosition(pos, stock, state.turnIndex);
    openUnrealizedPnl += ev.pnl;
    openNlvDelta += ev.netLiquidationContribution;
  }

  const nlv = state.cash + openNlvDelta;
  const buyingPower = getAvailableBuyingPower();
  const realizedPnl = state.closedPositions.reduce((s, p) => s + p.realizedPnl, 0);

  return { nlv, buyingPower, openUnrealizedPnl, realizedPnl };
}

function renderHeader() {
  const turn = TURNS[state.turnIndex];
  el.turnBadge.textContent = turn.label;

  el.turnTimeline.innerHTML = TURNS.map((t) => {
    const cls =
      t.index < state.turnIndex
        ? 'done'
        : t.index === state.turnIndex
        ? 'active'
        : '';
    return `<span class="turn-pip ${cls}">${t.dayLabel}</span>`;
  }).join('');

  const { nlv, buyingPower, openUnrealizedPnl } = computeAccountSummary();
  el.metricNlv.textContent = fmtMoney(nlv);
  el.metricNlv.className = `metric-value ${nlv >= STARTING_BANKROLL ? 'pos' : 'neg'}`;
  el.metricBp.textContent = fmtMoney(buyingPower);

  el.metricUpnl.textContent = fmtMoney(openUnrealizedPnl, true);
  el.metricUpnl.className = `metric-value ${
    openUnrealizedPnl > 0.005 ? 'pos' : openUnrealizedPnl < -0.005 ? 'neg' : ''
  }`;

  if (state.turnIndex < 4) {
    el.btnNextTurn.textContent = 'Advance to Next Turn →';
    el.btnNextTurn.classList.remove('hidden');
    el.btnScorecard.classList.add('hidden');
  } else if (state.turnIndex === 4) {
    el.btnNextTurn.textContent = 'Settle Week (Fri Exp) →';
    el.btnNextTurn.classList.remove('hidden');
    el.btnScorecard.classList.add('hidden');
  } else {
    el.btnNextTurn.classList.add('hidden');
    el.btnScorecard.classList.remove('hidden');
  }
}

function renderWatchlist() {
  const selected = getStock(state.selectedTicker);
  const spot = selected.prices[state.turnIndex];
  const prevSpot = state.turnIndex > 0 ? selected.prices[state.turnIndex - 1] : null;
  const chgPct = prevSpot ? ((spot - prevSpot) / prevSpot) * 100 : null;

  el.chartTicker.textContent = selected.ticker;
  el.chartCompany.textContent = selected.company;
  el.chartSpot.textContent = fmtMoney(spot);
  if (chgPct === null) {
    el.chartChg.textContent = 'Fri Close';
    el.chartChg.className = 'chart-chg neutral';
  } else {
    el.chartChg.textContent = fmtPct(chgPct);
    el.chartChg.className = `chart-chg ${chgPct >= 0 ? 'pos' : 'neg'}`;
  }
  el.mainPriceChart.innerHTML = renderPriceChart(selected.prices, state.turnIndex);

  el.watchlistBody.innerHTML = STOCKS.map((s) => {
    const p = s.prices[state.turnIndex];
    const prev = state.turnIndex > 0 ? s.prices[state.turnIndex - 1] : null;
    const pct = prev ? ((p - prev) / prev) * 100 : null;
    const ivPct = (s.baselineIV * 100).toFixed(1) + '%';
    const ivClass =
      s.baselineIV >= 0.62 ? 'iv-high' : s.baselineIV >= 0.48 ? 'iv-med' : 'iv-low';

    return `
      <tr data-ticker="${s.ticker}" class="${s.ticker === state.selectedTicker ? 'selected' : ''}">
        <td>
          <span class="wl-ticker">${s.ticker}</span>
          <span class="wl-company">${s.company}</span>
        </td>
        <td class="num mono">${fmtMoney(p)}</td>
        <td class="num mono ${pct === null ? 'muted' : pct >= 0 ? 'pos' : 'neg'}">
          ${pct === null ? '—' : fmtPct(pct)}
        </td>
        <td class="num"><span class="iv-badge ${ivClass}">${ivPct}</span></td>
        <td class="num">${renderSparkline(s.prices, state.turnIndex)}</td>
      </tr>
    `;
  }).join('');

  el.watchlistBody.querySelectorAll('tr').forEach((row) => {
    row.addEventListener('click', () => {
      state.selectedTicker = row.dataset.ticker;
      pickDefaultStrikes(getStock(state.selectedTicker), state.selectedStrategy);
      renderAll();
    });
  });
}

function renderTradeTicket() {
  const stock = getStock(state.selectedTicker);
  const spot = stock.prices[state.turnIndex];
  const prevSpot = state.turnIndex > 0 ? stock.prices[state.turnIndex - 1] : null;
  const isExpired = state.turnIndex >= 5;

  el.ticketStepInfo.textContent = isExpired
    ? 'Market Settled (T = 0)'
    : `T = ${5 - state.turnIndex}/252 · $0.03/sh slippage`;

  el.ticketTicker.textContent = stock.ticker;
  el.ticketCompany.textContent = stock.company;
  el.ticketSpot.textContent = fmtMoney(spot);
  el.ticketIv.textContent = `IV ${(stock.baselineIV * 100).toFixed(1)}%`;
  el.ticketIv.className = `iv-badge ${
    stock.baselineIV >= 0.62 ? 'iv-high' : stock.baselineIV >= 0.48 ? 'iv-med' : 'iv-low'
  }`;
  el.ticketStrikeStep.textContent = `ΔK ${fmtMoney(stock.strikeStep)}`;

  // Strategy pills
  el.strategyPills.innerHTML = Object.values(STRATEGIES)
    .map(
      (st) => `
      <button class="strat-pill ${state.selectedStrategy === st.id ? 'active' : ''}" data-strat="${st.id}">
        <span>${st.shortLabel}</span>
        <span class="strat-tag ${st.type.toLowerCase()}">${st.type}</span>
      </button>
    `
    )
    .join('');

  el.strategyPills.querySelectorAll('.strat-pill').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.selectedStrategy = btn.dataset.strat;
      pickDefaultStrikes(stock, state.selectedStrategy);
      renderAll();
    });
  });

  const strat = STRATEGIES[state.selectedStrategy];
  el.strategyDesc.textContent = strat.goal;

  // Strikes grid
  const strikes = generateStrikeGrid(spot, stock.strikeStep);
  if (!strikes.includes(state.kLow) || !strikes.includes(state.kHigh)) {
    pickDefaultStrikes(stock, state.selectedStrategy);
  }

  el.selectKLow.innerHTML = strikes
    .map((k) => `<option value="${k}" ${k === state.kLow ? 'selected' : ''}>${fmtMoney(k)}</option>`)
    .join('');
  el.selectKHigh.innerHTML = strikes
    .map((k) => `<option value="${k}" ${k === state.kHigh ? 'selected' : ''}>${fmtMoney(k)}</option>`)
    .join('');

  // Max affordable contracts based on 1-contract preview
  const unitPreview = computeOrderPreview({
    strategyId: state.selectedStrategy,
    spot,
    kLow: state.kLow,
    kHigh: state.kHigh,
    contracts: 1,
    turnIndex: state.turnIndex,
    baselineIV: stock.baselineIV,
    prevSpot,
  });

  const bp = getAvailableBuyingPower();
  const maxAffordable =
    unitPreview.valid && unitPreview.collateralRequired > 0
      ? Math.min(10, Math.floor(bp / unitPreview.collateralRequired))
      : 0;

  const sliderMax = Math.max(1, maxAffordable);
  el.qtySlider.max = String(sliderMax);
  if (state.contracts > sliderMax) {
    state.contracts = sliderMax;
  }
  el.qtySlider.value = String(state.contracts);
  el.qtyDisplay.textContent = `${state.contracts} contract${state.contracts > 1 ? 's' : ''} (${state.contracts * CONTRACT_MULTIPLIER} sh)`;
  el.qtyMaxLabel.textContent = `Max affordable: ${maxAffordable}`;

  const preview = computeOrderPreview({
    strategyId: state.selectedStrategy,
    spot,
    kLow: state.kLow,
    kHigh: state.kHigh,
    contracts: state.contracts,
    turnIndex: state.turnIndex,
    baselineIV: stock.baselineIV,
    prevSpot,
  });

  // Per-leg premiums (mid, before slippage) for each strike
  const { legs, netMidPerShare } = computeLegPremiums({
    strategyId: state.selectedStrategy,
    spot,
    kLow: state.kLow,
    kHigh: state.kHigh,
    turnIndex: state.turnIndex,
    baselineIV: stock.baselineIV,
    prevSpot,
  });
  const qtyShares = state.contracts * CONTRACT_MULTIPLIER;
  const legRows = legs
    .map((leg) => {
      const cls = leg.cashPerShare >= 0 ? 'pos' : 'neg';
      const verb = leg.action === 'Buy' ? 'Pay' : 'Receive';
      const typeLabel = leg.optionType === 'CALL' ? 'Call' : 'Put';
      return `
        <div class="leg-row">
          <span>${leg.action} ${fmtMoney(leg.strike)} ${typeLabel}</span>
          <span class="mono ${cls}">${verb} ${fmtMoney(leg.mid)}/sh · ${fmtMoney(leg.mid * qtyShares)}</span>
        </div>`;
    })
    .join('');
  const netCls = netMidPerShare >= 0 ? 'pos' : 'neg';
  const netVerb = netMidPerShare >= 0 ? 'Net credit' : 'Net debit';
  el.legsSummary.innerHTML = `
    ${legRows}
    <div class="leg-row leg-net">
      <span>${netVerb} (mid, before $${SLIPPAGE_PER_SHARE.toFixed(2)}/sh slippage)</span>
      <span class="mono ${netCls}">${fmtMoney(Math.abs(netMidPerShare))}/sh · ${fmtMoney(Math.abs(netMidPerShare) * qtyShares)}</span>
    </div>`;

  if (preview.type === 'CREDIT') {
    el.pmCostLabel.textContent = 'Net Credit';
    el.pmCostVal.textContent = fmtMoney(preview.entryCredit);
    el.pmCostVal.className = 'pm-val mono pos';
  } else {
    el.pmCostLabel.textContent = 'Net Debit';
    el.pmCostVal.textContent = fmtMoney(preview.entryCost || 0);
    el.pmCostVal.className = 'pm-val mono';
  }

  el.pmCollatVal.textContent = fmtMoney(preview.collateralRequired || 0);
  el.pmMaxpVal.textContent = fmtMoney(Math.max(0, preview.maxProfit || 0));
  el.pmMaxlVal.textContent = fmtMoney(Math.max(0, preview.maxLoss || 0));
  el.pmBeVal.textContent = fmtMoney(preview.breakEven || 0);

  if (preview.valid) {
    const curve = computeExpirationPayoffCurve({
      strategyId: state.selectedStrategy,
      kLow: state.kLow,
      kHigh: state.kHigh,
      contracts: state.contracts,
      entryPerShare: preview.entryPerShare,
    });
    el.payoffDiagram.innerHTML = renderPayoffDiagram({
      points: curve,
      spot,
      breakEven: preview.breakEven,
      kLow: state.kLow,
      kHigh: state.kHigh,
    });
  } else {
    el.payoffDiagram.innerHTML = '';
  }

  let errorMsg = '';
  if (isExpired) {
    errorMsg = 'Week has expired (Turn 5). Click Replay Week to trade again.';
  } else if (!preview.valid) {
    errorMsg = preview.reason;
  } else if (preview.collateralRequired > bp + 1e-6) {
    errorMsg = `Insufficient buying power (need ${fmtMoney(preview.collateralRequired)}, have ${fmtMoney(bp)}).`;
  }

  if (errorMsg) {
    el.orderError.textContent = errorMsg;
    el.orderError.classList.remove('hidden');
    el.btnPlaceOrder.disabled = true;
  } else {
    el.orderError.classList.add('hidden');
    el.btnPlaceOrder.disabled = false;
  }
}

function renderPositionsAndFeed() {
  const { realizedPnl } = computeAccountSummary();
  el.openCount.textContent = String(state.openPositions.length);
  el.realizedSummary.textContent = `Realized: ${fmtMoney(realizedPnl, true)}`;
  el.realizedSummary.className = `panel-hint ${
    realizedPnl > 0.005 ? 'pos' : realizedPnl < -0.005 ? 'neg' : ''
  }`;

  if (state.openPositions.length === 0) {
    el.positionsList.innerHTML =
      '<div class="empty-state">No open spreads yet. Build a vertical spread to get started.</div>';
  } else {
    el.positionsList.innerHTML = state.openPositions
      .map((pos) => {
        const stock = getStock(pos.ticker);
        const ev = evaluatePosition(pos, stock, state.turnIndex);
        const strat = STRATEGIES[pos.strategyId];
        const entryLabel =
          pos.type === 'DEBIT'
            ? `Debit ${fmtMoney(pos.entryCost)}`
            : `Credit ${fmtMoney(pos.entryCredit)}`;
        const mtmLabel =
          pos.type === 'DEBIT'
            ? `MTM ${fmtMoney(ev.currentValue)}`
            : `Close ${fmtMoney(ev.buybackCost)}`;

        return `
        <div class="pos-card">
          <div class="pos-top">
            <div>
              <span class="pos-title">${pos.ticker} · ${strat.shortLabel}</span>
              <span class="pos-sub">${pos.contracts}x ${pos.kLow}/${pos.kHigh}</span>${pos.notes ? `<div class="pos-notes">${escapeHtml(pos.notes)}</div>` : ''}
            </div>
            <button class="btn-close-pos" data-close-id="${pos.id}">Close Early</button>
          </div>
          <div class="pos-grid">
            <span class="muted">${entryLabel} · ${mtmLabel}</span>
            <span class="mono strong ${ev.pnl >= 0 ? 'pos' : 'neg'}">
              ${fmtMoney(ev.pnl, true)} (${fmtPct(ev.pnlPct)})
            </span>
          </div>
        </div>
      `;
      })
      .join('');

    el.positionsList.querySelectorAll('.btn-close-pos').forEach((btn) => {
      btn.addEventListener('click', () => {
        closePositionEarly(Number(btn.dataset.closeId));
      });
    });
  }

  // Closed positions
  el.closedCount.textContent = String(state.closedPositions.length);
  if (state.closedPositions.length === 0) {
    el.closedList.innerHTML = '<div class="empty-state small">No closed trades yet.</div>';
  } else {
    el.closedList.innerHTML = [...state.closedPositions]
      .reverse()
      .map((cp) => {
        const strat = STRATEGIES[cp.strategyId];
        return `
        <div class="closed-row">
          <span><strong>${cp.ticker}</strong> ${strat.shortLabel} ${cp.kLow}/${cp.kHigh} (${cp.contracts}x) · <span class="muted">${cp.closeReason}</span></span>
          <span class="mono strong ${cp.realizedPnl >= 0 ? 'pos' : 'neg'}">${fmtMoney(cp.realizedPnl, true)}</span>
        </div>
      `;
      })
      .join('');
  }

  // Turn Log
  el.turnLog.innerHTML = [...state.logs]
    .reverse()
    .map(
      (log) => `
      <div class="log-entry ${log.isShock ? 'shock' : ''}">
        <div class="log-turn">${TURNS[log.turnIndex].label}</div>
        <div>${log.text}</div>
      </div>
    `
    )
    .join('');
}

function placeOrder() {
  if (state.turnIndex >= 5) return;
  const stock = getStock(state.selectedTicker);
  const spot = stock.prices[state.turnIndex];
  const prevSpot = state.turnIndex > 0 ? stock.prices[state.turnIndex - 1] : null;

  const preview = computeOrderPreview({
    strategyId: state.selectedStrategy,
    spot,
    kLow: state.kLow,
    kHigh: state.kHigh,
    contracts: state.contracts,
    turnIndex: state.turnIndex,
    baselineIV: stock.baselineIV,
    prevSpot,
  });

  const bp = getAvailableBuyingPower();
  if (!preview.valid || preview.collateralRequired > bp + 1e-6) return;

  const pos = {
    id: state.nextPosId++,
    ticker: stock.ticker,
    strategyId: state.selectedStrategy,
    type: preview.type,
    kLow: state.kLow,
    kHigh: state.kHigh,
    contracts: state.contracts,
    openedTurn: state.turnIndex,
    entryPerShare: preview.entryPerShare,
    entryCost: preview.type === 'DEBIT' ? preview.entryCost : 0,
    entryCredit: preview.type === 'CREDIT' ? preview.entryCredit : 0,
    collateralLocked: preview.type === 'CREDIT' ? preview.collateralRequired : 0,
    widthTotal: preview.type === 'CREDIT' ? preview.widthTotal : 0,
    peakUnrealizedPnlPct: 0,
    peakTurn: state.turnIndex,
    notes: el.tradeNotes.value.trim(),
  };

  if (pos.type === 'DEBIT') {
    state.cash -= pos.entryCost;
  } else {
    state.cash += pos.entryCredit;
    state.lockedCollateral += pos.widthTotal;
  }

  state.openPositions.push(pos);
  el.tradeNotes.value = '';
  syncPeakCapitalRisked();
  renderAll();
}

function closePositionEarly(posId) {
  const idx = state.openPositions.findIndex((p) => p.id === posId);
  if (idx === -1) return;

  const pos = state.openPositions[idx];
  const stock = getStock(pos.ticker);
  const ev = evaluatePosition(pos, stock, state.turnIndex);

  if (pos.type === 'DEBIT') {
    state.cash += ev.currentValue;
  } else {
    state.cash -= ev.buybackCost;
    state.lockedCollateral -= pos.widthTotal;
  }

  state.openPositions.splice(idx, 1);
  state.closedPositions.push({
    ...pos,
    closedTurn: state.turnIndex,
    closeReason: `Closed T${state.turnIndex}`,
    realizedPnl: ev.pnl,
    realizedPct: ev.pnlPct,
  });

  renderAll();
}

/**
 * Early assignment on short put legs at the daily close. An assigned position
 * is closed at that close: the short leg is marked at intrinsic, the long leg at market.
 */
function processEarlyAssignments() {
  const turn = state.turnIndex;
  const stillOpen = [];

  for (const pos of state.openPositions) {
    const stock = getStock(pos.ticker);
    const spot = stock.prices[turn];
    const check = checkEarlyAssignment({
      strategyId: pos.strategyId,
      spot,
      kLow: pos.kLow,
      kHigh: pos.kHigh,
      turnIndex: turn,
      baselineIV: stock.baselineIV,
      prevSpot: stock.prices[turn - 1],
    });

    if (!check.assigned) {
      stillOpen.push(pos);
      continue;
    }

    const ev = evaluatePosition(pos, stock, turn, { shortLegAssigned: true });
    if (pos.type === 'DEBIT') {
      state.cash += ev.currentValue;
    } else {
      state.cash -= ev.buybackCost;
      state.lockedCollateral -= pos.widthTotal;
    }
    state.closedPositions.push({
      ...pos,
      closedTurn: turn,
      closeReason: `Assigned T${turn}`,
      realizedPnl: ev.pnl,
      realizedPct: ev.pnlPct,
    });
    state.logs.push({
      turnIndex: turn,
      text: `Early assignment: ${pos.ticker} ${STRATEGIES[pos.strategyId].shortLabel} ${pos.kLow}/${pos.kHigh} short ${check.shortStrike} put assigned at $${spot.toFixed(2)} (time value $${check.timeValue.toFixed(2)} < $${check.threshold.toFixed(2)}). Position closed at this close.`,
      isShock: false,
    });
  }

  state.openPositions = stillOpen;
}

function advanceTurn() {
  if (state.turnIndex >= 5) return;
  state.turnIndex += 1;

  // Early assignment check runs before MTM so assigned positions are not marked again
  processEarlyAssignments();

  // Update peak unrealized P&L tracking for open positions
  for (const pos of state.openPositions) {
    const stock = getStock(pos.ticker);
    const ev = evaluatePosition(pos, stock, state.turnIndex);
    if (ev.pnlPct > pos.peakUnrealizedPnlPct) {
      pos.peakUnrealizedPnlPct = ev.pnlPct;
      pos.peakTurn = state.turnIndex;
    }
  }

  state.logs.push({
    turnIndex: state.turnIndex,
    text: TURN_RECAPS[state.turnIndex],
    isShock: state.turnIndex === 5,
  });

  // Turn 5: Automatic Friday expiration settlement (T = 0, $0 slippage)
  if (state.turnIndex === 5) {
    for (const pos of state.openPositions) {
      const stock = getStock(pos.ticker);
      const ev = evaluatePosition(pos, stock, 5);
      if (pos.type === 'DEBIT') {
        state.cash += ev.currentValue;
      } else {
        state.cash -= ev.buybackCost;
        state.lockedCollateral -= pos.widthTotal;
      }
      state.closedPositions.push({
        ...pos,
        closedTurn: 5,
        closeReason: 'Fri Exp (T=0)',
        realizedPnl: ev.pnl,
        realizedPct: ev.pnlPct,
      });
    }
    state.openPositions = [];
    state.lockedCollateral = 0;
    renderAll();
    openScorecardModal();
    return;
  }

  renderAll();
}

function openScorecardModal() {
  const endingBalance = state.cash;
  const netReturn = endingBalance - STARTING_BANKROLL;
  const netReturnPct = (netReturn / STARTING_BANKROLL) * 100;
  const romc =
    state.peakCapitalRisked > 0
      ? (netReturn / state.peakCapitalRisked) * 100
      : 0;

  el.scorecardKpis.innerHTML = `
    <div class="kpi-card">
      <div class="kpi-label">Ending Balance</div>
      <div class="kpi-value mono ${netReturn >= 0 ? 'pos' : 'neg'}">${fmtMoney(endingBalance)}</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Net Return</div>
      <div class="kpi-value mono ${netReturn >= 0 ? 'pos' : 'neg'}">${fmtMoney(netReturn, true)} (${fmtPct(netReturnPct)})</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Peak Capital Risked</div>
      <div class="kpi-value mono">${fmtMoney(state.peakCapitalRisked)}</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Return on Max Risk</div>
      <div class="kpi-value mono ${romc >= 0 ? 'pos' : 'neg'}">${fmtPct(romc)}</div>
    </div>
  `;

  // Highlights: Best, Worst, Missed Opportunity (>60% peak unrealized before pullback)
  const trades = state.closedPositions;
  if (trades.length === 0) {
    el.scorecardHighlights.innerHTML =
      '<div class="highlight-box">No trades were placed this week. Try building spreads on Sunday Setup!</div>';
    el.scorecardTableWrap.innerHTML = '';
  } else {
    const sorted = [...trades].sort((a, b) => b.realizedPnl - a.realizedPnl);
    const best = sorted[0];
    const worst = sorted[sorted.length - 1];
    const missed = trades.filter(
      (t) => t.peakUnrealizedPnlPct > 60 && t.realizedPct < t.peakUnrealizedPnlPct - 25
    );

    let hlHtml = `
      <div class="highlight-box best">
        <strong>Best Trade:</strong> ${best.ticker} ${STRATEGIES[best.strategyId].shortLabel} ${best.kLow}/${best.kHigh} (${best.contracts}x) → <span class="mono pos">${fmtMoney(best.realizedPnl, true)}</span> (${fmtPct(best.realizedPct)})
      </div>
      <div class="highlight-box worst">
        <strong>Worst Trade:</strong> ${worst.ticker} ${STRATEGIES[worst.strategyId].shortLabel} ${worst.kLow}/${worst.kHigh} (${worst.contracts}x) → <span class="mono neg">${fmtMoney(worst.realizedPnl, true)}</span> (${fmtPct(worst.realizedPct)})
      </div>
    `;

    for (const m of missed) {
      hlHtml += `
        <div class="highlight-box missed">
          <strong>Missed Opportunity:</strong> ${m.ticker} ${STRATEGIES[m.strategyId].shortLabel} ${m.kLow}/${m.kHigh} was up <span class="mono pos">+${m.peakUnrealizedPnlPct.toFixed(1)}%</span> on ${TURNS[m.peakTurn].shortDate}, before settling at <span class="mono">${fmtPct(m.realizedPct)}</span>.
        </div>
      `;
    }
    el.scorecardHighlights.innerHTML = hlHtml;

    el.scorecardTableWrap.innerHTML = `
      <table class="audit-table">
        <thead>
          <tr>
            <th>Ticker</th>
            <th>Strategy</th>
            <th>Strikes</th>
            <th class="num">Qty</th>
            <th>Exit</th>
            <th>Notes</th>
            <th class="num">Peak MTM</th>
            <th class="num">Final P&L</th>
          </tr>
        </thead>
        <tbody>
          ${trades
            .map(
              (t) => `
            <tr>
              <td><strong>${t.ticker}</strong></td>
              <td>${STRATEGIES[t.strategyId].shortLabel}</td>
              <td class="mono">${t.kLow}/${t.kHigh}</td>
              <td class="num mono">${t.contracts}</td>
              <td>${t.closeReason}</td>
              <td class="notes-cell">${t.notes ? escapeHtml(t.notes) : '<span class="muted">—</span>'}</td>
              <td class="num mono">${fmtPct(t.peakUnrealizedPnlPct)}</td>
              <td class="num mono strong ${t.realizedPnl >= 0 ? 'pos' : 'neg'}">${fmtMoney(t.realizedPnl, true)} (${fmtPct(t.realizedPct)})</td>
            </tr>
          `
            )
            .join('')}
        </tbody>
      </table>
    `;
  }

  el.scorecardModal.classList.remove('hidden');
}

function resetGame() {
  state = createInitialState();
  el.tradeNotes.value = '';
  pickDefaultStrikes(getStock(state.selectedTicker), state.selectedStrategy);
  el.scorecardModal.classList.add('hidden');
  renderAll();
}

function renderAll() {
  renderHeader();
  renderWatchlist();
  renderTradeTicket();
  renderPositionsAndFeed();
}

// Event Listeners
el.selectKLow.addEventListener('change', () => {
  state.kLow = Number(el.selectKLow.value);
  renderTradeTicket();
});

el.selectKHigh.addEventListener('change', () => {
  state.kHigh = Number(el.selectKHigh.value);
  renderTradeTicket();
});

el.qtySlider.addEventListener('input', () => {
  state.contracts = Number(el.qtySlider.value);
  renderTradeTicket();
});

el.btnPlaceOrder.addEventListener('click', placeOrder);
el.btnNextTurn.addEventListener('click', advanceTurn);
el.btnScorecard.addEventListener('click', openScorecardModal);
el.btnCloseModal.addEventListener('click', () => el.scorecardModal.classList.add('hidden'));
el.btnDismissModal.addEventListener('click', () => el.scorecardModal.classList.add('hidden'));
el.btnReplay.addEventListener('click', resetGame);
el.btnGuide.addEventListener('click', () => el.guideModal.classList.remove('hidden'));
el.btnCloseGuide.addEventListener('click', () => el.guideModal.classList.add('hidden'));
el.btnGotItGuide.addEventListener('click', () => el.guideModal.classList.add('hidden'));

// Initialize
pickDefaultStrikes(getStock(state.selectedTicker), state.selectedStrategy);
renderAll();
