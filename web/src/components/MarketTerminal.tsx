import { useState } from "react";
import { ArrowUpRight, Flame, Lock, ShieldCheck, Zap } from "lucide-react";
import { CandlestickChart } from "./CandlestickChart";
import { MARKET_PKG, formatUgnot } from "../lib/gno";
import type { MarketItem } from "../lib/gno";

interface MarketTerminalProps {
  market: MarketItem;
  isPreview: boolean;
  blockHeight: number;
  minBondDisplay: string;
  onExecuteCall: (opts: {
    title: string;
    pkgPath: string;
    func: string;
    args: string[];
    sendUgnot?: number;
  }) => void;
  onCreateMarket: () => void;
}

export function MarketTerminal({
  market,
  isPreview,
  blockHeight,
  minBondDisplay,
  onExecuteCall,
  onCreateMarket,
}: MarketTerminalProps) {
  const [side, setSide] = useState<"YES" | "NO">("YES");
  const [stakeStr, setStakeStr] = useState<string>("2");
  const [timeframe, setTimeframe] = useState<"15M" | "1H" | "4H" | "ALL">("1H");

  const yesPool = market.yesPoolUgnot;
  const noPool = market.noPoolUgnot;
  const totalPool = yesPool + noPool;
  const yesProb = totalPool > 0 ? yesPool / totalPool : 0.5;
  const activeProb = side === "YES" ? yesProb : 1 - yesProb;

  const stakeNum = Math.max(0, parseFloat(stakeStr) || 0);
  const stakeUgnot = Math.round(stakeNum * 1_000_000);

  // Pari-mutuel payout math matching market.gno: (userStake * (totalPool + userStake)) / (sidePool + userStake)
  const newSidePool = (side === "YES" ? yesPool : noPool) + stakeUgnot;
  const newTotalPool = totalPool + stakeUgnot;
  const estPayoutUgnot = newSidePool > 0 ? Math.floor((stakeUgnot * newTotalPool) / newSidePool) : 0;
  const roiPct = stakeUgnot > 0 ? ((estPayoutUgnot - stakeUgnot) / stakeUgnot) * 100 : 0;
  const blocksLeft = market.closeHeight > 0 ? Math.max(0, market.closeHeight - blockHeight) : 0;

  return (
    <section className="terminal-card">
      <div className="terminal-left">
        <div className="terminal-header">
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <span className={`badge ${isPreview ? "badge-neutral" : "badge-true"}`}>
              <Flame size={11} />
              {isPreview ? "Protocol Preview" : "Live On-Chain Market"}
            </span>
            <span className="mono" style={{ fontSize: 12, color: "var(--text-dim)" }}>
              Market #{market.id} · {blocksLeft > 0 ? `${blocksLeft} blocks left` : "Open Window"}
            </span>
          </div>

          <div className="tf-group">
            {(["15M", "1H", "4H", "ALL"] as const).map((tf) => (
              <button
                key={tf}
                className={`tf-btn ${timeframe === tf ? "active" : ""}`}
                onClick={() => setTimeframe(tf)}
              >
                {tf}
              </button>
            ))}
          </div>
        </div>

        <h2 className="terminal-title">{market.question}</h2>

        <div className="terminal-price-row">
          <div className="mono" style={{ display: "flex", alignItems: "baseline", gap: 10 }}>
            <span style={{ fontSize: 30, fontWeight: 800, color: "#34d399" }}>
              {(yesProb * 100).toFixed(1)}%
            </span>
            <span style={{ fontSize: 13, color: "var(--text-muted)" }}>YES Implied Probability</span>
          </div>
          <div className="mono" style={{ fontSize: 12, color: "var(--text-muted)" }}>
            TVL: <strong style={{ color: "var(--text)" }}>{formatUgnot(totalPool)}</strong>
          </div>
        </div>

        <CandlestickChart
          currentProb={yesProb}
          totalPoolGnot={totalPool / 1_000_000}
          seedId={market.id}
          timeframe={timeframe}
        />

        <div className="terminal-footer">
          <div className="footer-stat">
            <span className="footer-stat-label">YES Pool</span>
            <span className="mono" style={{ color: "#34d399", fontWeight: 600 }}>
              {formatUgnot(yesPool)}
            </span>
          </div>
          <div className="footer-stat">
            <span className="footer-stat-label">NO Pool</span>
            <span className="mono" style={{ color: "#fb7185", fontWeight: 600 }}>
              {formatUgnot(noPool)}
            </span>
          </div>
          <div className="footer-stat">
            <span className="footer-stat-label">Oracle Bond Security</span>
            <span className="mono" style={{ color: "#fbbf24", fontWeight: 600 }}>
              <ShieldCheck size={12} style={{ verticalAlign: "middle", marginRight: 4 }} />
              {minBondDisplay} min
            </span>
          </div>
          <div className="footer-stat">
            <span className="footer-stat-label">Settlement</span>
            <span className="mono" style={{ color: "var(--text)" }}>
              {market.assertionId ? `Assertion #${market.assertionId}` : "Alethia OO"}
            </span>
          </div>
        </div>
      </div>

      {/* Right Column: DeFi Trade Ticket */}
      <aside className="terminal-right">
        <div className="ticket-header">
          <span style={{ fontWeight: 700, fontSize: 14 }}>Trade Outcome</span>
          <span className="mono" style={{ fontSize: 11, color: "var(--text-dim)" }}>
            Pari-Mutuel Pool
          </span>
        </div>

        <div className="side-toggle">
          <button
            className={`side-btn ${side === "YES" ? "yes-active" : ""}`}
            onClick={() => setSide("YES")}
          >
            Buy YES · {(yesProb * 100).toFixed(0)}¢
          </button>
          <button
            className={`side-btn ${side === "NO" ? "no-active" : ""}`}
            onClick={() => setSide("NO")}
          >
            Buy NO · {((1 - yesProb) * 100).toFixed(0)}¢
          </button>
        </div>

        <div className="field" style={{ marginBottom: 10 }}>
          <label>Order Size (GNOT)</label>
          <input
            className="input mono"
            type="number"
            min="0.1"
            step="0.5"
            value={stakeStr}
            onChange={(e) => setStakeStr(e.target.value)}
          />
          <div className="presets">
            {["0.5", "1", "5", "10"].map((v) => (
              <button key={v} className="btn btn-sm" style={{ flex: 1 }} onClick={() => setStakeStr(v)}>
                {v}
              </button>
            ))}
          </div>
        </div>

        <div className="ticket-breakdown mono">
          <div className="ticket-row">
            <span>Implied Odds</span>
            <span>{(activeProb * 100).toFixed(1)}%</span>
          </div>
          <div className="ticket-row">
            <span>Est. Winning Payout</span>
            <strong style={{ color: "#34d399" }}>{formatUgnot(estPayoutUgnot)}</strong>
          </div>
          <div className="ticket-row">
            <span>Potential ROI</span>
            <strong style={{ color: roiPct >= 0 ? "#34d399" : "#fb7185" }}>
              {roiPct >= 0 ? "+" : ""}
              {roiPct.toFixed(1)}%
            </strong>
          </div>
          <div className="ticket-row">
            <span>Resolution</span>
            <span>
              <Lock size={11} style={{ verticalAlign: "middle", marginRight: 4 }} />
              Alethia Oracle
            </span>
          </div>
        </div>

        {isPreview ? (
          <button className="btn btn-primary" style={{ width: "100%", padding: "12px 16px" }} onClick={onCreateMarket}>
            <Zap size={15} /> Launch This Market On-Chain
          </button>
        ) : (
          <button
            className={`btn ${side === "YES" ? "btn-primary" : "btn-no"}`}
            style={{ width: "100%", padding: "12px 16px" }}
            disabled={stakeUgnot <= 0}
            onClick={() =>
              onExecuteCall({
                title: `Buy ${stakeNum} GNOT of ${side} (Market #${market.id})`,
                pkgPath: MARKET_PKG,
                func: side === "YES" ? "BetYes" : "BetNo",
                args: [String(market.id)],
                sendUgnot: stakeUgnot,
              })
            }
          >
            Execute {side} Trade ({stakeNum} GNOT) <ArrowUpRight size={15} />
          </button>
        )}

        <div className="claim-box" style={{ fontSize: 11, lineHeight: 1.45 }}>
          <strong>Oracle Claim:</strong> <span className="mono">{market.oracleClaim}</span>
        </div>
      </aside>
    </section>
  );
}
