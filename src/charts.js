import { TURNS } from './data.js';

/**
 * Render an inline SVG sparkline for revealed prices (0..turnIndex).
 */
export function renderSparkline(prices, turnIndex) {
  const revealed = prices.slice(0, turnIndex + 1);
  const w = 68;
  const h = 22;

  if (revealed.length === 1) {
    return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
      <line x1="4" y1="${h / 2}" x2="${w - 4}" y2="${h / 2}" stroke="#64748b" stroke-width="1.5" stroke-dasharray="2 2"/>
      <circle cx="${w / 2}" cy="${h / 2}" r="2.5" fill="#38bdf8"/>
    </svg>`;
  }

  const min = Math.min(...revealed);
  const max = Math.max(...revealed);
  const range = max - min || 1;
  const isUp = revealed[revealed.length - 1] >= revealed[0];
  const color = isUp ? '#22c55e' : '#ef4444';

  const coords = revealed.map((p, i) => {
    const x = 4 + (i / (revealed.length - 1)) * (w - 8);
    const y = h - 4 - ((p - min) / range) * (h - 8);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });

  const last = coords[coords.length - 1].split(',');
  return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
    <polyline fill="none" stroke="${color}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" points="${coords.join(' ')}" />
    <circle cx="${last[0]}" cy="${last[1]}" r="2.3" fill="${color}" />
  </svg>`;
}

/**
 * Render the larger price history SVG chart for the selected ticker (revealed turns only).
 */
export function renderPriceChart(prices, turnIndex) {
  const revealed = prices.slice(0, turnIndex + 1);
  const w = 400;
  const h = 115;
  const padL = 12;
  const padR = 12;
  const padT = 16;
  const padB = 22;

  const min = Math.min(...revealed);
  const max = Math.max(...revealed);
  const range = max - min || min * 0.02 || 1;

  const isUp = revealed[revealed.length - 1] >= revealed[0];
  const color = revealed.length === 1 ? '#38bdf8' : isUp ? '#22c55e' : '#ef4444';

  const points = revealed.map((p, i) => {
    const x =
      revealed.length === 1
        ? w / 2
        : padL + (i / 5) * (w - padL - padR); // Fixed 6-slot x-axis so future days stay visibly unrevealed
    const y = padT + (1 - (p - min) / range) * (h - padT - padB);
    return { x, y, p, label: TURNS[i].shortDate.split(' ').slice(0, 2).join(' ') };
  });

  // Draw faint grid slots for all 6 days
  const slotGuides = TURNS.map((t, i) => {
    const x = padL + (i / 5) * (w - padL - padR);
    const isRevealed = i <= turnIndex;
    return `
      <line x1="${x.toFixed(1)}" y1="${padT}" x2="${x.toFixed(1)}" y2="${h - padB}" stroke="${isRevealed ? '#263248' : '#182032'}" stroke-dasharray="2 3" />
      <text x="${x.toFixed(1)}" y="${h - 6}" text-anchor="middle" fill="${isRevealed ? '#8b9bb4' : '#475569'}" font-size="9">${t.shortDate.replace('Fri ', 'F ').replace('Mon ', 'M ').replace('Tue ', 'T ').replace('Wed ', 'W ').replace('Thu ', 'Th ')}</text>
    `;
  }).join('');

  const polyline =
    points.length > 1
      ? `<polyline fill="none" stroke="${color}" stroke-width="2" stroke-linejoin="round" points="${points.map((pt) => `${pt.x.toFixed(1)},${pt.y.toFixed(1)}`).join(' ')}" />`
      : '';

  const dots = points
    .map(
      (pt, idx) => `
      <circle cx="${pt.x.toFixed(1)}" cy="${pt.y.toFixed(1)}" r="${idx === points.length - 1 ? 4 : 3}" fill="${color}" stroke="#0b0f17" stroke-width="1.2" />
      ${
        idx === points.length - 1 || idx === 0
          ? `<text x="${pt.x.toFixed(1)}" y="${(pt.y - 7).toFixed(1)}" text-anchor="middle" fill="#e2e8f0" font-size="9.5" font-family="monospace">$${pt.p.toFixed(2)}</text>`
          : ''
      }
    `
    )
    .join('');

  return `<svg width="100%" height="100%" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none">
    ${slotGuides}
    ${polyline}
    ${dots}
  </svg>`;
}

/**
 * Render the expiration payoff diagram SVG for the Trade Ticket.
 */
export function renderPayoffDiagram({ points, spot, breakEven, kLow, kHigh }) {
  const w = 400;
  const h = 120;
  const padL = 36;
  const padR = 12;
  const padT = 14;
  const padB = 20;

  const pnls = points.map((p) => p.pnl);
  const minPnl = Math.min(0, ...pnls);
  const maxPnl = Math.max(0, ...pnls);
  const pnlRange = maxPnl - minPnl || 100;

  const minS = points[0].spot;
  const maxS = points[points.length - 1].spot;
  const sRange = maxS - minS || 1;

  const toX = (s) => padL + ((s - minS) / sRange) * (w - padL - padR);
  const toY = (pnl) => padT + (1 - (pnl - minPnl) / pnlRange) * (h - padT - padB);

  const zeroY = toY(0);

  const pathD = points
    .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${toX(pt.spot).toFixed(1)} ${toY(pt.pnl).toFixed(1)}`)
    .join(' ');

  const spotX = Math.max(padL, Math.min(w - padR, toX(spot)));
  const beX = Math.max(padL, Math.min(w - padR, toX(breakEven)));

  return `<svg width="100%" height="100%" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none">
    <!-- Zero P&L Line -->
    <line x1="${padL}" y1="${zeroY.toFixed(1)}" x2="${w - padR}" y2="${zeroY.toFixed(1)}" stroke="#475569" stroke-width="1" stroke-dasharray="3 3" />
    <text x="${padL - 4}" y="${(zeroY + 3).toFixed(1)}" text-anchor="end" fill="#8b9bb4" font-size="9">$0</text>
    <text x="${padL - 4}" y="${padT + 4}" text-anchor="end" fill="#22c55e" font-size="9">+$${Math.round(maxPnl)}</text>
    <text x="${padL - 4}" y="${h - padB}" text-anchor="end" fill="#ef4444" font-size="9">-$${Math.round(Math.abs(minPnl))}</text>

    <!-- Spot & Break-Even Markers -->
    <line x1="${spotX.toFixed(1)}" y1="${padT}" x2="${spotX.toFixed(1)}" y2="${h - padB}" stroke="#38bdf8" stroke-width="1" stroke-dasharray="2 2" />
    <text x="${spotX.toFixed(1)}" y="${h - 6}" text-anchor="middle" fill="#38bdf8" font-size="9">Spot $${spot.toFixed(0)}</text>

    <line x1="${beX.toFixed(1)}" y1="${padT}" x2="${beX.toFixed(1)}" y2="${h - padB}" stroke="#f59e0b" stroke-width="1" stroke-dasharray="2 2" />
    <text x="${beX.toFixed(1)}" y="${padT - 3}" text-anchor="middle" fill="#f59e0b" font-size="8.5">BE $${breakEven.toFixed(2)}</text>

    <!-- Payoff Line -->
    <path d="${pathD}" fill="none" stroke="#e2e8f0" stroke-width="2" stroke-linejoin="round" />

    <!-- Strike Labels -->
    <text x="${toX(kLow).toFixed(1)}" y="${h - 6}" text-anchor="middle" fill="#8b9bb4" font-size="8.5">${kLow}</text>
    <text x="${toX(kHigh).toFixed(1)}" y="${h - 6}" text-anchor="middle" fill="#8b9bb4" font-size="8.5">${kHigh}</text>
  </svg>`;
}
