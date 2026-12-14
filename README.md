# SemiSpread — Turn-Based Semiconductor Options Trading Game

A turn-based web simulation teaching vertical options spread mechanics (Bull/Bear Debit & Credit spreads) using real historical price action from 10 US-listed semiconductor stocks (`NVDA`, `TSM`, `AVGO`, `MU`, `AMD`, `ASML`, `INTC`, `TXN`, `AMAT`, `LRCX`) over **Nov 27 – Dec 4, 2026**.

## Quick Guide: How to Play

1. **Starting Bankroll:** You begin with **$10,000.00** in Cash and Buying Power.
2. **6-Turn Weekly Loop:**
   - **Turn 0 (Sunday Setup):** Markets are closed. Inspect Friday Nov 27 closing prices and baseline implied volatility (`IV`), then build your opening spreads for Monday.
   - **Turns 1–4 (Mon–Thu Close):** Click **Advance to Next Turn** to reveal each day's 4:00 PM ET closing price. Open spreads reprice dynamically via Black-Scholes-Merton with volatility skew and sell-off shock adjustments. You can **Close Early** at mark-to-market value, open new spreads with remaining buying power, or hold. Short put legs can also be **assigned early** (see below).
   - **Turn 5 (Fri Dec 4 Expiration):** Remaining spreads settle automatically at intrinsic value (`T = 0`, `$0.00` slippage), collateral is released, and your **Final Scorecard** appears.
3. **The 4 Vertical Spread Strategies:**
   - **Bull Call (Debit):** Buy `K_low` Call + Sell `K_high` Call. Profits when the stock closes above `K_high` on Friday. Max loss is capped at the net debit paid.
   - **Bull Put (Credit):** Sell `K_high` Put + Buy `K_low` Put. Collects upfront credit; wins if the stock rises *or moves sideways* above `K_high`.
   - **Bear Put (Debit):** Buy `K_high` Put + Sell `K_low` Put. Profits when the stock drops below `K_low` on Friday.
   - **Bear Call (Credit):** Sell `K_low` Call + Buy `K_high` Call. Collects upfront credit; wins if the stock drops *or stays flat* below `K_low`.

## How to Win (Strategy Tips)

- **Take Profits Mid-Week:** Semiconductor stocks swing sharply. If a spread is up **+50% to +70%** on Tuesday or Wednesday, consider clicking **Close Early** rather than risking a late-week reversal into Friday expiration.
- **Match Strategy to Implied Volatility (IV):** High-IV tickers (`MU 81.7%`, `AMD 64.0%`, `AVGO 63.3%`, `NVDA 62.4%`) offer richer upfront premiums for **Credit Spreads**, whereas lower-IV tickers (`TXN 36.0%`, `ASML 42.0%`) offer cheaper **Debit Spreads**.
- **Respect the Sell-Off Volatility Shock:** Sharp daily drops spike effective IV on puts. Keeping some Buying Power in reserve lets you hedge with Bear Put spreads or capitalize on mid-week pullbacks.
- **Mind Slippage:** Mid-week opens and closes incur `$0.03/share` (`$3.00/contract`) slippage; Friday expiration settlement has `$0.00` slippage.
- **Watch Early Assignment on Short Puts:** Bull Put and Bear Put spreads have a short put that the holder can exercise before Friday. At each daily close the engine checks whether exercise is rational: deep in-the-money, with time value below `K × (1 − e^(−rT))`. If so, the position is assigned and closed at that close, with the short leg at intrinsic value. Calls are never assigned early because the engine has no dividend data. Deep ITM short puts with days left are the risk; in a scan of strikes 0–8% above spot across the real Nov 27–Dec 4 data, it fired for TSM, ASML, TXN, AMAT, INTC and LRCX on Tue–Thu closes.

## Trade Notes (Journal)

Every order has a **Trade Notes** box on the ticket. Fill it in before you click **Place Spread Order**:

- **Thesis:** one testable sentence with a direction and a reason.
- **IV:** the ticker's baseline IV, and whether it is high or low versus the others.
- **Exit rule:** specific conditions, e.g. "close at +50% by Wed close, or stop at −50%".

The notes stay with the position. They show on the open-position card and in the Trade-by-Trade Audit on the final scorecard. Use them to grade each trade on whether you followed your process, not only on the outcome.

## Running Locally & Testing

```bash
# Run unit tests for the Black-Scholes-Merton pricing engine
node --test tests/engine.test.js

# Serve locally (zero dependencies)
python3 -m http.server 4173
```

Then open `http://localhost:4173` in your browser.
