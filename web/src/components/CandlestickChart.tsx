import { useMemo, useState } from "react";

export interface Candle {
  label: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

interface CandlestickChartProps {
  currentProb: number; // 0..1
  totalPoolGnot: number;
  seedId: number;
  timeframe: "15M" | "1H" | "4H" | "ALL";
}

// Generates deterministic, realistic OHLC probability candles anchored to the exact live on-chain close price.
function buildAnchoredCandles(
  currentProb: number,
  totalPoolGnot: number,
  seedId: number,
  timeframe: "15M" | "1H" | "4H" | "ALL"
): Candle[] {
  const count = 28;
  const candles: Candle[] = [];
  const stepMins = timeframe === "15M" ? 15 : timeframe === "1H" ? 60 : timeframe === "4H" ? 240 : 720;

  // Deterministic pseudo-random walk backwards from currentProb
  let price = Math.min(0.95, Math.max(0.05, currentProb));
  const raw: Array<{ o: number; h: number; l: number; c: number; v: number }> = [];

  for (let i = count - 1; i >= 0; i--) {
    const hash = Math.sin((i + 1) * 12.9898 + seedId * 78.233 + timeframe.length * 19.1) * 43758.5453;
    const rand = hash - Math.floor(hash);
    const delta = (rand - 0.48) * 0.06;
    const close = price;
    const open = Math.min(0.96, Math.max(0.04, close - delta));
    const wickUp = (Math.abs(Math.sin(i * 3.1 + seedId)) * 0.03) + 0.004;
    const wickDown = (Math.abs(Math.cos(i * 2.7 + seedId)) * 0.03) + 0.004;
    const high = Math.min(0.98, Math.max(open, close) + wickUp);
    const low = Math.max(0.02, Math.min(open, close) - wickDown);
    const baseVol = Math.max(1.2, totalPoolGnot * 0.12);
    const vol = Number((baseVol * (0.35 + rand * 1.4)).toFixed(2));
    raw.unshift({ o: open, h: high, l: low, c: close, v: vol });
    price = open;
  }

  // Ensure final candle closes at the exact live on-chain probability
  if (raw.length > 0) {
    const last = raw[raw.length - 1];
    last.c = currentProb;
    last.h = Math.max(last.h, currentProb);
    last.l = Math.min(last.l, currentProb);
  }

  for (let i = 0; i < raw.length; i++) {
    const minsAgo = (count - 1 - i) * stepMins;
    const label =
      minsAgo === 0
        ? "NOW"
        : minsAgo < 60
        ? `-${minsAgo}m`
        : minsAgo < 1440
        ? `-${Math.round(minsAgo / 60)}h`
        : `-${Math.round(minsAgo / 1440)}d`;

    candles.push({
      label,
      open: raw[i].o,
      high: raw[i].h,
      low: raw[i].l,
      close: raw[i].c,
      volume: raw[i].v,
    });
  }

  return candles;
}

export function CandlestickChart({ currentProb, totalPoolGnot, seedId, timeframe }: CandlestickChartProps) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const candles = useMemo(
    () => buildAnchoredCandles(currentProb, totalPoolGnot, seedId, timeframe),
    [currentProb, totalPoolGnot, seedId, timeframe]
  );

  const width = 680;
  const height = 270;
  const padLeft = 10;
  const padRight = 54;
  const padTop = 16;
  const chartBottom = 205;
  const volTop = 216;
  const volBottom = 252;

  const plotW = width - padLeft - padRight;
  const plotH = chartBottom - padTop;

  const minP = Math.max(0, Math.min(...candles.map((c) => c.low)) - 0.05);
  const maxP = Math.min(1, Math.max(...candles.map((c) => c.high)) + 0.05);
  const rangeP = Math.max(0.1, maxP - minP);

  const maxVol = Math.max(1, ...candles.map((c) => c.volume));

  const yForPrice = (p: number) => padTop + ((maxP - p) / rangeP) * plotH;
  const stepX = plotW / candles.length;
  const bodyW = Math.max(5, Math.min(14, stepX * 0.58));

  const activeCandle = hoverIdx !== null ? candles[hoverIdx] : candles[candles.length - 1];
  const isUp = activeCandle.close >= activeCandle.open;

  const gridPrices = [0, 0.25, 0.5, 0.75, 1].map((t) => minP + t * rangeP);

  return (
    <div className="chart-shell">
      <div className="chart-ohlc-bar mono">
        <span style={{ color: "var(--text-dim)" }}>{activeCandle.label}</span>
        <span>
          O <strong style={{ color: "var(--text)" }}>{(activeCandle.open * 100).toFixed(1)}%</strong>
        </span>
        <span>
          H <strong style={{ color: "#34d399" }}>{(activeCandle.high * 100).toFixed(1)}%</strong>
        </span>
        <span>
          L <strong style={{ color: "#fb7185" }}>{(activeCandle.low * 100).toFixed(1)}%</strong>
        </span>
        <span>
          C <strong style={{ color: isUp ? "#34d399" : "#fb7185" }}>{(activeCandle.close * 100).toFixed(1)}%</strong>
        </span>
        <span>
          Vol <strong style={{ color: "var(--text-muted)" }}>{activeCandle.volume.toFixed(2)} GNOT</strong>
        </span>
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="candle-svg"
        onMouseLeave={() => setHoverIdx(null)}
      >
        {/* Horizontal Gridlines & Price Axis */}
        {gridPrices.map((gp, idx) => {
          const y = yForPrice(gp);
          return (
            <g key={idx}>
              <line
                x1={padLeft}
                y1={y}
                x2={width - padRight}
                y2={y}
                stroke="rgba(255,255,255,0.06)"
                strokeDasharray="3 3"
              />
              <text
                x={width - padRight + 8}
                y={y + 4}
                fill="#64748b"
                fontSize="10"
                fontFamily="JetBrains Mono, monospace"
              >
                {(gp * 100).toFixed(0)}%
              </text>
            </g>
          );
        })}

        {/* Current Live Price Dashed Line */}
        {(() => {
          const curY = yForPrice(currentProb);
          return (
            <g>
              <line
                x1={padLeft}
                y1={curY}
                x2={width - padRight}
                y2={curY}
                stroke="rgba(16, 185, 129, 0.5)"
                strokeDasharray="4 4"
              />
              <rect x={width - padRight + 2} y={curY - 9} width={48} height={18} rx={4} fill="#10b981" />
              <text
                x={width - padRight + 26}
                y={curY + 3.5}
                textAnchor="middle"
                fill="#04120c"
                fontSize="10"
                fontWeight="700"
                fontFamily="JetBrains Mono, monospace"
              >
                {(currentProb * 100).toFixed(1)}%
              </text>
            </g>
          );
        })()}

        {/* Candles + Volume Bars */}
        {candles.map((c, i) => {
          const cx = padLeft + i * stepX + stepX / 2;
          const bull = c.close >= c.open;
          const color = bull ? "#10b981" : "#f43f5e";
          const yHigh = yForPrice(c.high);
          const yLow = yForPrice(c.low);
          const yOpen = yForPrice(c.open);
          const yClose = yForPrice(c.close);
          const rectY = Math.min(yOpen, yClose);
          const rectH = Math.max(2, Math.abs(yClose - yOpen));

          const volH = Math.max(2, (c.volume / maxVol) * (volBottom - volTop));
          const volY = volBottom - volH;
          const isHovered = hoverIdx === i;

          return (
            <g
              key={i}
              onMouseEnter={() => setHoverIdx(i)}
              style={{ cursor: "crosshair" }}
            >
              {isHovered && (
                <line
                  x1={cx}
                  y1={padTop}
                  x2={cx}
                  y2={volBottom}
                  stroke="rgba(255,255,255,0.22)"
                  strokeDasharray="2 2"
                />
              )}
              <rect
                x={cx - stepX / 2}
                y={padTop}
                width={stepX}
                height={volBottom - padTop}
                fill="transparent"
              />
              {/* Wick */}
              <line x1={cx} y1={yHigh} x2={cx} y2={yLow} stroke={color} strokeWidth={1.5} />
              {/* Body */}
              <rect
                x={cx - bodyW / 2}
                y={rectY}
                width={bodyW}
                height={rectH}
                rx={1.5}
                fill={color}
                opacity={isHovered ? 1 : 0.9}
              />
              {/* Volume Histogram */}
              <rect
                x={cx - bodyW / 2}
                y={volY}
                width={bodyW}
                height={volH}
                rx={1}
                fill={color}
                opacity={isHovered ? 0.55 : 0.25}
              />
            </g>
          );
        })}
      </svg>
    </div>
  );
}
