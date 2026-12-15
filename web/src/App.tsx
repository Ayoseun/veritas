import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Briefcase,
  Activity,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  Code2,
  Copy,
  ExternalLink,
  Gavel,
  HelpCircle,
  Plus,
  RefreshCw,
  ShieldCheck,
  TrendingUp,
  Wallet,
  X,
} from "lucide-react";
import { MarketTerminal } from "./components/MarketTerminal";
import {
  DEPLOYER_ADDR,
  ESCROW_PKG,
  MARKET_PKG,
  NETWORKS,
  ORACLE_PKG,
  PURE_PKG,
  buildGnokeyCallCmd,
  connectAdena,
  executeRealmCall,
  fetchEscrowsSnapshot,
  fetchMarketsSnapshot,
  fetchNetworkStatus,
  fetchOnChainActivity,
  fetchOracleSnapshot,
  formatUgnot,
  shortenAddr,
} from "./lib/gno";
import type {
  ActivityEvent,
  AssertionItem,
  EscrowItem,
  MarketItem,
  NetworkKey,
  OracleMetrics,
} from "./lib/gno";

type TabKey = "markets" | "oracle" | "escrows" | "how" | "devs";

interface ModalState {
  type: "bet" | "create_market" | "assert" | "link" | "create_escrow" | "link_escrow" | "cli";
  market?: MarketItem;
  escrow?: EscrowItem;
  side?: "YES" | "NO";
  cliCmd?: string;
  cliTitle?: string;
}

export function App() {
  const [networkKey, setNetworkKey] = useState<NetworkKey>("onyx");
  const network = NETWORKS[networkKey];

  const [tab, setTab] = useState<TabKey>("markets");
  const [walletAddr, setWalletAddr] = useState<string>("");
  const [walletCoins, setWalletCoins] = useState<string>("");

  const [blockHeight, setBlockHeight] = useState<number>(0);
  const [metrics, setMetrics] = useState<OracleMetrics>({
    totalAssertions: 0,
    openCount: 0,
    disputedCount: 0,
    settledCount: 0,
    totalBonded: "0 GNOT",
    minBond: "1.00 GNOT",
    minBondUgnot: 1_000_000,
    blockHeight: 0,
    arbiter: "",
  });
  const [assertions, setAssertions] = useState<AssertionItem[]>([]);
  const [markets, setMarkets] = useState<MarketItem[]>([]);
  const [escrows, setEscrows] = useState<EscrowItem[]>([]);
  const [activity, setActivity] = useState<ActivityEvent[]>([]);
  const [selectedMarketId, setSelectedMarketId] = useState<number | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [oracleFilter, setOracleFilter] = useState<"ALL" | "OPEN" | "DISPUTED" | "SETTLED">("ALL");

  const [banner, setBanner] = useState<{ kind: "info" | "success" | "error"; text: string } | null>(null);
  const [modal, setModal] = useState<ModalState | null>(null);

  // Modal form states
  const [betGnot, setBetGnot] = useState<string>("1");
  const [newQuestion, setNewQuestion] = useState<string>("");
  const [newOracleClaim, setNewOracleClaim] = useState<string>("");
  const [newCloseBlocks, setNewCloseBlocks] = useState<string>("200");
  const [assertClaim, setAssertClaim] = useState<string>("");
  const [assertLiveness, setAssertLiveness] = useState<string>("100");
  const [assertBondGnot, setAssertBondGnot] = useState<string>("1");
  const [linkAssertionId, setLinkAssertionId] = useState<string>("1");
  const [escrowTitle, setEscrowTitle] = useState<string>("");
  const [escrowClaim, setEscrowClaim] = useState<string>("");
  const [escrowRecipient, setEscrowRecipient] = useState<string>("");
  const [escrowAmount, setEscrowAmount] = useState<string>("5");
  const [escrowDuration, setEscrowDuration] = useState<string>("5000");
  const [submitting, setSubmitting] = useState<boolean>(false);

  // Simulator state in How It Works
  const [simBond, setSimBond] = useState<number>(5);
  const [simScenario, setSimScenario] = useState<"undisputed" | "honest_win" | "challenger_win">("undisputed");

  const refreshChain = useCallback(async () => {
    setLoading(true);
    try {
      const [status, oracle, mktList, escrowList, actList] = await Promise.all([
        fetchNetworkStatus(network.rpc),
        fetchOracleSnapshot(network.rpc),
        fetchMarketsSnapshot(network.rpc),
        fetchEscrowsSnapshot(network.rpc),
        fetchOnChainActivity(network.rpc),
      ]);
      setBlockHeight(status.height || oracle.metrics.blockHeight);
      setMetrics(oracle.metrics);
      setAssertions(oracle.assertions);
      setMarkets(mktList);
      setEscrows(escrowList);
      setActivity(actList);
    } catch (err) {
      setBanner({
        kind: "error",
        text: err instanceof Error ? err.message : "Failed to fetch live Gno.land state",
      });
    } finally {
      setLoading(false);
    }
  }, [network.rpc]);

  useEffect(() => {
    refreshChain();
    const timer = setInterval(refreshChain, 15000);
    return () => clearInterval(timer);
  }, [refreshChain]);

  const handleConnect = async () => {
    try {
      const acct = await connectAdena();
      setWalletAddr(acct.address);
      setWalletCoins(acct.coins);
      setBanner({ kind: "success", text: `Connected Adena wallet ${shortenAddr(acct.address)}` });
    } catch (err) {
      setBanner({
        kind: "info",
        text: err instanceof Error ? err.message : "Adena not connected — CLI commands are available for every action.",
      });
    }
  };

  const runOrShowCli = async (opts: {
    title: string;
    pkgPath: string;
    func: string;
    args: string[];
    sendUgnot?: number;
  }) => {
    const cli = buildGnokeyCallCmd({
      network,
      pkgPath: opts.pkgPath,
      func: opts.func,
      args: opts.args,
      sendUgnot: opts.sendUgnot,
    });

    if (!walletAddr || !window.adena) {
      setModal({ type: "cli", cliTitle: opts.title, cliCmd: cli });
      return;
    }

    setSubmitting(true);
    try {
      const txHash = await executeRealmCall({
        caller: walletAddr,
        pkgPath: opts.pkgPath,
        func: opts.func,
        args: opts.args,
        sendUgnot: opts.sendUgnot,
      });
      setModal(null);
      setBanner({ kind: "success", text: `${opts.title} submitted! Tx: ${txHash}` });
      setTimeout(refreshChain, 2500);
    } catch (err) {
      setBanner({
        kind: "error",
        text: err instanceof Error ? err.message : "Transaction failed",
      });
    } finally {
      setSubmitting(false);
    }
  };

  const totalLiquidityUgnot = useMemo(
    () => markets.reduce((acc, m) => acc + m.yesPoolUgnot + m.noPoolUgnot, 0),
    [markets]
  );

  const previewMarket: MarketItem = useMemo(
    () => ({
      id: 1,
      status: "OPEN",
      question: "Will Gno.land Gnome Tavern ship 100+ mainnet builds?",
      oracleClaim: "Gno.land Gnome Tavern shipped 100+ mainnet builds by Dec 18, 2026",
      yesPoolDisplay: "14.50 GNOT",
      noPoolDisplay: "6.50 GNOT",
      yesPoolUgnot: 14_500_000,
      noPoolUgnot: 6_500_000,
      closeHeight: blockHeight > 0 ? blockHeight + 5000 : 1870000,
    }),
    [blockHeight]
  );

  const activeTerminalMarket = useMemo(() => {
    if (markets.length === 0) return previewMarket;
    return markets.find((m) => m.id === selectedMarketId) ?? markets[0];
  }, [markets, selectedMarketId, previewMarket]);

  const filteredAssertions = useMemo(() => {
    if (oracleFilter === "ALL") return assertions;
    if (oracleFilter === "SETTLED") return assertions.filter((a) => a.status === "TRUE" || a.status === "FALSE");
    return assertions.filter((a) => a.status === oracleFilter);
  }, [assertions, oracleFilter]);

  const copyText = (txt: string) => {
    navigator.clipboard.writeText(txt);
    setBanner({ kind: "success", text: "Copied to clipboard!" });
  };

  return (
    <div>
      {/* Top Navbar */}
      <header className="navbar">
        <div className="container navbar-inner">
          <div className="brand">
            <div className="brand-logo">A</div>
            <div>
              <div className="brand-title">Alethia</div>
              <div className="brand-sub">Bonded Truth &amp; Prediction Protocol</div>
            </div>
          </div>

          <nav className="nav-tabs" aria-label="Primary">
            <button className={`nav-tab ${tab === "markets" ? "active" : ""}`} onClick={() => setTab("markets")}>
              <TrendingUp size={15} /> Markets
            </button>
            <button className={`nav-tab ${tab === "oracle" ? "active" : ""}`} onClick={() => setTab("oracle")}>
              <ShieldCheck size={15} /> Truth Oracle
            </button>
            <button className={`nav-tab ${tab === "escrows" ? "active" : ""}`} onClick={() => setTab("escrows")}>
              <Briefcase size={15} /> Escrows
            </button>
            <button className={`nav-tab ${tab === "how" ? "active" : ""}`} onClick={() => setTab("how")}>
              <HelpCircle size={15} /> How It Works
            </button>
            <button className={`nav-tab ${tab === "devs" ? "active" : ""}`} onClick={() => setTab("devs")}>
              <Code2 size={15} /> Developers
            </button>
          </nav>

          <div className="nav-actions">
            <button
              className="net-pill mono"
              onClick={() => setNetworkKey(networkKey === "onyx" ? "mainnet" : "onyx")}
              title="Click to switch between Onyx Testnet and Mainnet"
            >
              <span className="pulse-dot" />
              {network.chainId} · #{blockHeight > 0 ? blockHeight.toLocaleString() : "..."}
            </button>

            <button className="btn btn-primary" onClick={handleConnect} title={walletCoins || "Connect Adena Wallet"}>
              <Wallet size={15} />
              {walletAddr ? shortenAddr(walletAddr) : "Connect Adena"}
            </button>
          </div>
        </div>
      </header>

      <main className="container main">
        {banner && (
          <div className={`alert alert-${banner.kind}`}>
            <span>{banner.text}</span>
            <button className="btn btn-sm" onClick={() => setBanner(null)}>
              <X size={13} />
            </button>
          </div>
        )}

        {/* KPI Strip */}
        <section className="kpi-grid">
          <div className="kpi-card">
            <div className="kpi-label">
              <span>Live Markets</span>
              <TrendingUp size={14} color="#10b981" />
            </div>
            <div className="kpi-value mono">{markets.length}</div>
          </div>
          <div className="kpi-card">
            <div className="kpi-label">
              <span>Market Pool Liquidity</span>
              <Activity size={14} color="#6366f1" />
            </div>
            <div className="kpi-value mono">{formatUgnot(totalLiquidityUgnot)}</div>
          </div>
          <div className="kpi-card">
            <div className="kpi-label">
              <span>Oracle Assertions</span>
              <ShieldCheck size={14} color="#f59e0b" />
            </div>
            <div className="kpi-value mono">
              {metrics.totalAssertions}{" "}
              <span style={{ fontSize: 12, color: "var(--text-muted)", fontWeight: 500 }}>
                ({metrics.openCount} open)
              </span>
            </div>
          </div>
          <div className="kpi-card">
            <div className="kpi-label">
              <span>Bonded Collateral</span>
              <Gavel size={14} color="#34d399" />
            </div>
            <div className="kpi-value mono">{metrics.totalBonded}</div>
          </div>
        </section>

        {/* TAB 1: PREDICTION MARKETS */}
        {tab === "markets" && (
          <section>
            <div className="hero-strip">
              <div>
                <h1 className="hero-title">Prediction Markets</h1>
                <p className="hero-desc">
                  Bet GNOT on real-world outcomes. Every market resolves trustlessly through{" "}
                  <strong>Alethia&apos;s Optimistic Oracle</strong>—no centralized admin decides the winner.
                </p>
              </div>
              <div style={{ display: "flex", gap: 10 }}>
                <button className="btn" onClick={refreshChain} disabled={loading}>
                  <RefreshCw size={14} /> Refresh
                </button>
                <button className="btn btn-primary" onClick={() => setModal({ type: "create_market" })}>
                  <Plus size={15} /> Create Market
                </button>
              </div>
            </div>

            <MarketTerminal
              market={activeTerminalMarket}
              isPreview={markets.length === 0}
              blockHeight={blockHeight}
              minBondDisplay={metrics.minBond}
              onExecuteCall={runOrShowCli}
              onCreateMarket={() => {
                setNewQuestion(previewMarket.question);
                setNewOracleClaim(previewMarket.oracleClaim);
                setNewCloseBlocks("5000");
                setModal({ type: "create_market" });
              }}
            />

            {markets.length === 0 ? (
              <div className="card" style={{ alignItems: "center", textAlign: "center", padding: "48px 24px" }}>
                <TrendingUp size={34} color="#10b981" />
                <h3 style={{ margin: 0 }}>No markets deployed on {network.label} yet</h3>
                <p style={{ margin: 0, color: "var(--text-muted)", maxWidth: 460, fontSize: 14 }}>
                  Create the first binary prediction market on {network.chainId}—users can bet YES or NO in GNOT, and
                  Alethia settles the winning pool automatically.
                </p>
                <button className="btn btn-primary" onClick={() => setModal({ type: "create_market" })}>
                  <Plus size={15} /> Create First Market
                </button>
              </div>
            ) : (
              <div className="cards-grid">
                {markets.map((m) => {
                  const total = m.yesPoolUgnot + m.noPoolUgnot;
                  const yesPct = total > 0 ? Math.round((m.yesPoolUgnot / total) * 100) : 50;
                  const noPct = 100 - yesPct;
                  const blocksLeft = m.closeHeight > 0 ? Math.max(0, m.closeHeight - blockHeight) : 0;

                  return (
                    <article
                      className="card"
                      key={m.id}
                      onClick={() => setSelectedMarketId(m.id)}
                      style={{
                        cursor: "pointer",
                        borderColor:
                          activeTerminalMarket.id === m.id ? "rgba(16, 185, 129, 0.45)" : undefined,
                      }}
                    >
                      <div className="card-header">
                        <span
                          className={`badge ${
                            m.status === "OPEN"
                              ? "badge-open"
                              : m.status === "RESOLVED: YES"
                              ? "badge-true"
                              : m.status === "RESOLVED: NO"
                              ? "badge-false"
                              : "badge-neutral"
                          }`}
                        >
                          {m.status}
                        </span>
                        <span className="mono" style={{ fontSize: 12, color: "var(--text-dim)" }}>
                          Market #{m.id}
                        </span>
                      </div>

                      <h3 className="card-title">{m.question}</h3>

                      <div className="claim-box">
                        <span style={{ color: "var(--text-dim)" }}>Oracle Claim: </span>
                        <span className="mono">{m.oracleClaim}</span>
                      </div>

                      <div className="prob-wrap">
                        <div className="prob-labels">
                          <span style={{ color: "#34d399" }}>YES {yesPct}%</span>
                          <span style={{ color: "#fb7185" }}>NO {noPct}%</span>
                        </div>
                        <div className="prob-bar">
                          <div className="prob-yes" style={{ width: `${yesPct}%` }} />
                        </div>
                      </div>

                      <div className="meta-row mono">
                        <span>Pool: {formatUgnot(total)}</span>
                        <span>
                          {m.status === "OPEN"
                            ? blocksLeft > 0
                              ? `${blocksLeft} blocks left`
                              : "Closing..."
                            : m.assertionId
                            ? `Oracle #${m.assertionId}`
                            : "Needs Oracle Link"}
                        </span>
                      </div>

                      <div className="card-actions">
                        {m.status === "OPEN" && (
                          <>
                            <button
                              className="btn btn-yes"
                              onClick={() => {
                                setBetGnot("1");
                                setModal({ type: "bet", market: m, side: "YES" });
                              }}
                            >
                              Bet YES
                            </button>
                            <button
                              className="btn btn-no"
                              onClick={() => {
                                setBetGnot("1");
                                setModal({ type: "bet", market: m, side: "NO" });
                              }}
                            >
                              Bet NO
                            </button>
                          </>
                        )}

                        {m.status === "AWAITING ORACLE" && !m.assertionId && (
                          <>
                            <button
                              className="btn btn-amber"
                              onClick={() => {
                                setAssertClaim(m.oracleClaim);
                                setModal({ type: "assert" });
                              }}
                            >
                              Propose Truth
                            </button>
                            <button
                              className="btn btn-indigo"
                              onClick={() => setModal({ type: "link", market: m })}
                            >
                              Link Assertion
                            </button>
                          </>
                        )}

                        {m.status === "AWAITING ORACLE" && m.assertionId && (
                          <button
                            className="btn btn-primary"
                            onClick={() =>
                              runOrShowCli({
                                title: `Finalize Market #${m.id}`,
                                pkgPath: MARKET_PKG,
                                func: "FinalizeMarket",
                                args: [String(m.id)],
                              })
                            }
                          >
                            Finalize from Alethia
                          </button>
                        )}

                        {(m.status === "RESOLVED: YES" || m.status === "RESOLVED: NO") && (
                          <button
                            className="btn btn-primary"
                            onClick={() =>
                              runOrShowCli({
                                title: `Claim Payout (Market #${m.id})`,
                                pkgPath: MARKET_PKG,
                                func: "ClaimPayout",
                                args: [String(m.id)],
                              })
                            }
                          >
                            Claim Winning Payout
                          </button>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}

            {/* Live On-Chain Activity Tape */}
            <div className="card" style={{ marginTop: 26 }}>
              <div className="card-header">
                <h3 className="card-title">Live On-Chain Activity ({network.chainId})</h3>
                <span className="badge badge-neutral mono">
                  {activity.length > 0 ? `${activity.length} recent txs` : "Listening to RPC"}
                </span>
              </div>
              {activity.length === 0 ? (
                <p style={{ margin: 0, fontSize: 13, color: "var(--text-muted)" }}>
                  No recent transactions indexed yet on {network.chainId}. Create a market or place a bet to see live
                  on-chain events stream here.
                </p>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  {activity.map((ev, idx) => (
                    <div key={idx} className="claim-box mono" style={{ display: "flex", justifyContent: "space-between", gap: 12 }}>
                      <span>
                        <strong style={{ color: "#34d399" }}>{ev.kind}</strong> · {ev.summary}
                      </span>
                      <span style={{ color: "var(--text-dim)", whiteSpace: "nowrap" }}>
                        #{ev.height} · {ev.txHash.slice(0, 10)}...
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>
        )}

        {/* TAB 2: TRUTH ORACLE */}
        {tab === "oracle" && (
          <section>
            <div className="hero-strip">
              <div>
                <h1 className="hero-title">Optimistic Truth Feed</h1>
                <p className="hero-desc">
                  Assertions are backed by GNOT bonds. Undisputed claims settle as <strong>TRUE</strong> after their
                  liveness window. Spot a lie? Match the bond to dispute and win 2×.
                </p>
              </div>
              <div style={{ display: "flex", gap: 10 }}>
                <button className="btn" onClick={refreshChain} disabled={loading}>
                  <RefreshCw size={14} /> Refresh
                </button>
                <button
                  className="btn btn-indigo"
                  onClick={() => {
                    setAssertClaim("");
                    setModal({ type: "assert" });
                  }}
                >
                  <Plus size={15} /> Assert Truth
                </button>
              </div>
            </div>

            <div className="filters">
              {(["ALL", "OPEN", "DISPUTED", "SETTLED"] as const).map((f) => (
                <button
                  key={f}
                  className={`filter-pill ${oracleFilter === f ? "active" : ""}`}
                  onClick={() => setOracleFilter(f)}
                >
                  {f}
                </button>
              ))}
            </div>

            {filteredAssertions.length === 0 ? (
              <div className="card" style={{ alignItems: "center", textAlign: "center", padding: "48px 24px" }}>
                <ShieldCheck size={34} color="#6366f1" />
                <h3 style={{ margin: 0 }}>No assertions matching filter</h3>
                <p style={{ margin: 0, color: "var(--text-muted)", maxWidth: 440, fontSize: 14 }}>
                  Propose a factual claim with a {metrics.minBond} bond. If nobody disputes it before expiry, it settles
                  as canonical on-chain truth.
                </p>
                <button className="btn btn-indigo" onClick={() => setModal({ type: "assert" })}>
                  <Plus size={15} /> Propose First Assertion
                </button>
              </div>
            ) : (
              <div className="cards-grid">
                {filteredAssertions.map((a) => {
                  const totalWindow = a.livenessBlocks || 100;
                  const elapsed =
                    a.createdHeight && blockHeight > a.createdHeight ? blockHeight - a.createdHeight : 0;
                  const progress = Math.min(100, Math.max(0, Math.round((elapsed / totalWindow) * 100)));
                  const blocksLeft = a.expiryHeight ? Math.max(0, a.expiryHeight - blockHeight) : 0;
                  const readyToSettle = a.status === "OPEN" && a.expiryHeight !== undefined && blockHeight >= a.expiryHeight;

                  return (
                    <article className="card" key={a.id}>
                      <div className="card-header">
                        <span
                          className={`badge ${
                            a.status === "OPEN"
                              ? "badge-open"
                              : a.status === "TRUE"
                              ? "badge-true"
                              : "badge-false"
                          }`}
                        >
                          {a.status === "OPEN" && <Clock size={11} />}
                          {a.status === "TRUE" && <CheckCircle2 size={11} />}
                          {(a.status === "DISPUTED" || a.status === "FALSE") && <AlertTriangle size={11} />}
                          {a.status}
                        </span>
                        <span className="mono" style={{ fontSize: 12, color: "var(--text-dim)" }}>
                          Assertion #{a.id} · Bond {a.bondDisplay}
                        </span>
                      </div>

                      <h3 className="card-title">{a.claim}</h3>

                      <div className="meta-row mono">
                        <span>Proposer: {shortenAddr(a.proposer)}</span>
                        {a.disputer && <span>Disputer: {shortenAddr(a.disputer)}</span>}
                      </div>

                      {a.status === "OPEN" && (
                        <div>
                          <div className="meta-row" style={{ marginBottom: 6 }}>
                            <span>Liveness Window</span>
                            <span className="mono">
                              {readyToSettle ? "Expired — Ready to Settle" : `${blocksLeft} blocks left`}
                            </span>
                          </div>
                          <div className="liveness-bar">
                            <div className="liveness-fill" style={{ width: `${progress}%` }} />
                          </div>
                        </div>
                      )}

                      <div className="card-actions">
                        {a.status === "OPEN" && !readyToSettle && (
                          <button
                            className="btn btn-no"
                            onClick={() =>
                              runOrShowCli({
                                title: `Dispute Assertion #${a.id}`,
                                pkgPath: ORACLE_PKG,
                                func: "DisputeAssertion",
                                args: [String(a.id)],
                                sendUgnot: a.bondUgnot,
                              })
                            }
                          >
                            Dispute (Match {a.bondDisplay})
                          </button>
                        )}

                        {readyToSettle && (
                          <button
                            className="btn btn-primary"
                            onClick={() =>
                              runOrShowCli({
                                title: `Settle Assertion #${a.id}`,
                                pkgPath: ORACLE_PKG,
                                func: "SettleAssertion",
                                args: [String(a.id)],
                              })
                            }
                          >
                            Settle as TRUE
                          </button>
                        )}

                        {a.status === "DISPUTED" && (
                          <>
                            <button
                              className="btn btn-yes"
                              onClick={() =>
                                runOrShowCli({
                                  title: `Arbiter: Resolve #${a.id} TRUE`,
                                  pkgPath: ORACLE_PKG,
                                  func: "ResolveDispute",
                                  args: [String(a.id), "true"],
                                })
                              }
                            >
                              Resolve TRUE
                            </button>
                            <button
                              className="btn btn-no"
                              onClick={() =>
                                runOrShowCli({
                                  title: `Arbiter: Resolve #${a.id} FALSE`,
                                  pkgPath: ORACLE_PKG,
                                  func: "ResolveDispute",
                                  args: [String(a.id), "false"],
                                })
                              }
                            >
                              Resolve FALSE
                            </button>
                          </>
                        )}

                        <a
                          className="btn"
                          href={`${network.gnoweb}/r/${DEPLOYER_ADDR}/alethia:assertion/${a.id}`}
                          target="_blank"
                          rel="noreferrer"
                        >
                          gnoweb <ExternalLink size={13} />
                        </a>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}

            {/* Live On-Chain Activity Tape */}
            <div className="card" style={{ marginTop: 26 }}>
              <div className="card-header">
                <h3 className="card-title">Live On-Chain Activity ({network.chainId})</h3>
                <span className="badge badge-neutral mono">
                  {activity.length > 0 ? `${activity.length} recent txs` : "Listening to RPC"}
                </span>
              </div>
              {activity.length === 0 ? (
                <p style={{ margin: 0, fontSize: 13, color: "var(--text-muted)" }}>
                  No recent transactions indexed yet on {network.chainId}. Create a market or place a bet to see live
                  on-chain events stream here.
                </p>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  {activity.map((ev, idx) => (
                    <div key={idx} className="claim-box mono" style={{ display: "flex", justifyContent: "space-between", gap: 12 }}>
                      <span>
                        <strong style={{ color: "#34d399" }}>{ev.kind}</strong> · {ev.summary}
                      </span>
                      <span style={{ color: "var(--text-dim)", whiteSpace: "nowrap" }}>
                        #{ev.height} · {ev.txHash.slice(0, 10)}...
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>
        )}

        {/* TAB 3: ESCROWS */}
        {tab === "escrows" && (
          <section>
            <div className="hero-strip">
              <div>
                <h1 className="hero-title">Milestone &amp; Bounty Escrows</h1>
                <p className="hero-desc">
                  Lock GNOT for a contributor milestone or security bug bounty. Once the deliverable claim settles as{" "}
                  <strong>TRUE</strong> on Alethia, funds release automatically—zero multisig bottleneck.
                </p>
              </div>
              <div style={{ display: "flex", gap: 10 }}>
                <button className="btn" onClick={refreshChain} disabled={loading}>
                  <RefreshCw size={14} /> Refresh
                </button>
                <button className="btn btn-primary" onClick={() => setModal({ type: "create_escrow" })}>
                  <Plus size={15} /> Create Escrow
                </button>
              </div>
            </div>

            {escrows.length === 0 ? (
              <div className="card" style={{ alignItems: "center", textAlign: "center", padding: "48px 24px" }}>
                <Briefcase size={34} color="#10b981" />
                <h3 style={{ margin: 0 }}>No escrows on {network.label} yet</h3>
                <p style={{ margin: 0, color: "var(--text-muted)", maxWidth: 460, fontSize: 14 }}>
                  Lock GNOT for a DAO deliverable or bug bounty. When the recipient submits proof on Alethia and the
                  challenge window passes, anyone can release the escrow.
                </p>
                <button className="btn btn-primary" onClick={() => setModal({ type: "create_escrow" })}>
                  <Plus size={15} /> Lock First Bounty Escrow
                </button>
              </div>
            ) : (
              <div className="cards-grid">
                {escrows.map((e) => (
                  <article className="card" key={e.id}>
                    <div className="card-header">
                      <span
                        className={`badge ${
                          e.status === "RELEASED"
                            ? "badge-true"
                            : e.status === "LOCKED"
                            ? "badge-open"
                            : "badge-false"
                        }`}
                      >
                        {e.status}
                      </span>
                      <span className="mono" style={{ fontSize: 12, color: "var(--text-dim)" }}>
                        Escrow #{e.id} · {e.amountDisplay}
                      </span>
                    </div>
                    <h3 className="card-title">{e.title}</h3>
                    <div className="meta-row mono">
                      <span>Recipient: {shortenAddr(e.recipient)}</span>
                      <span>Deadline: #{e.deadlineHeight}</span>
                    </div>
                    <div className="card-actions">
                      {e.status === "LOCKED" && (
                        <>
                          <button
                            className="btn btn-indigo"
                            onClick={() => setModal({ type: "link_escrow", escrow: e })}
                          >
                            Link Assertion
                          </button>
                          <button
                            className="btn btn-primary"
                            onClick={() =>
                              runOrShowCli({
                                title: `Release Escrow #${e.id}`,
                                pkgPath: ESCROW_PKG,
                                func: "ReleaseEscrow",
                                args: [String(e.id)],
                              })
                            }
                          >
                            Release Funds
                          </button>
                        </>
                      )}
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>
        )}

        {/* TAB 4: HOW IT WORKS + BOND SIMULATOR */}
        {tab === "how" && (
          <section>
            <div className="hero-strip">
              <div>
                <h1 className="hero-title">How Alethia Works</h1>
                <p className="hero-desc">
                  Truth is enforced by economic incentives: lying costs your bond, while challenging a lie earns 2×.
                </p>
              </div>
            </div>

            <div className="steps-grid">
              <div className="card">
                <span className="badge badge-open">Step 1 · Propose</span>
                <h3 className="card-title">Lock a GNOT Bond</h3>
                <p style={{ margin: 0, color: "var(--text-muted)", fontSize: 13, lineHeight: 1.55 }}>
                  Anyone posts a real-world claim (e.g. &ldquo;BTC closed above $100k&rdquo;) and locks at least{" "}
                  <strong className="mono">{metrics.minBond}</strong> as collateral.
                </p>
              </div>
              <div className="card">
                <span className="badge badge-neutral">Step 2 · Challenge Window</span>
                <h3 className="card-title">Wait or Dispute</h3>
                <p style={{ margin: 0, color: "var(--text-muted)", fontSize: 13, lineHeight: 1.55 }}>
                  If nobody disputes during the liveness window, it settles as <strong>TRUE</strong> and the proposer
                  gets their bond back. If someone spots a lie, they match the bond to freeze and dispute it.
                </p>
              </div>
              <div className="card">
                <span className="badge badge-true">Step 3 · Settle &amp; Pay</span>
                <h3 className="card-title">Winner Takes 2×</h3>
                <p style={{ margin: 0, color: "var(--text-muted)", fontSize: 13, lineHeight: 1.55 }}>
                  On dispute, the arbiter resolves TRUE or FALSE—the honest party wins <strong>both bonds</strong>.
                  Consumer apps like <strong>Alethia Markets</strong> read <code className="mono">GetTruth(id)</code>{" "}
                  to pay out winners automatically.
                </p>
              </div>
            </div>

            <div className="card">
              <div className="card-header">
                <h3 className="card-title">Interactive Bond Payoff Simulator</h3>
                <span className="badge badge-neutral mono">Bond: {simBond} GNOT</span>
              </div>

              <div className="field" style={{ marginBottom: 8 }}>
                <label>Proposer Bond Size: {simBond} GNOT</label>
                <input
                  type="range"
                  min={1}
                  max={50}
                  value={simBond}
                  onChange={(e) => setSimBond(Number(e.target.value))}
                  style={{ width: "100%" }}
                />
              </div>

              <div className="filters" style={{ marginBottom: 8 }}>
                <button
                  className={`filter-pill ${simScenario === "undisputed" ? "active" : ""}`}
                  onClick={() => setSimScenario("undisputed")}
                >
                  Undisputed (Normal Case)
                </button>
                <button
                  className={`filter-pill ${simScenario === "honest_win" ? "active" : ""}`}
                  onClick={() => setSimScenario("honest_win")}
                >
                  Disputed — Proposer Was Honest
                </button>
                <button
                  className={`filter-pill ${simScenario === "challenger_win" ? "active" : ""}`}
                  onClick={() => setSimScenario("challenger_win")}
                >
                  Disputed — Proposer Lied
                </button>
              </div>

              <div className="claim-box mono" style={{ fontSize: 13, color: "var(--text)" }}>
                {simScenario === "undisputed" && (
                  <>
                    Outcome: <span style={{ color: "#34d399" }}>TRUE</span> · Proposer receives{" "}
                    <strong>{simBond} GNOT</strong> back (net 0 cost).
                  </>
                )}
                {simScenario === "honest_win" && (
                  <>
                    Outcome: <span style={{ color: "#34d399" }}>TRUE</span> · Honest Proposer wins{" "}
                    <strong>{simBond * 2} GNOT</strong> (+{simBond} GNOT profit) · False Challenger loses{" "}
                    <span style={{ color: "#fb7185" }}>-{simBond} GNOT</span>.
                  </>
                )}
                {simScenario === "challenger_win" && (
                  <>
                    Outcome: <span style={{ color: "#fb7185" }}>FALSE</span> · Honest Challenger wins{" "}
                    <strong>{simBond * 2} GNOT</strong> (+{simBond} GNOT profit) · Lying Proposer loses{" "}
                    <span style={{ color: "#fb7185" }}>-{simBond} GNOT</span>.
                  </>
                )}
              </div>
            </div>
          </section>
        )}

        {/* TAB 4: DEVELOPERS */}
        {tab === "devs" && (
          <section>
            <div className="hero-strip">
              <div>
                <h1 className="hero-title">Build on Alethia</h1>
                <p className="hero-desc">
                  Import Alethia into any Gno.land realm (prediction markets, DAO bounties, insurance vaults) in one
                  line of Go.
                </p>
              </div>
            </div>

            <div className="cards-grid">
              <div className="card">
                <div className="card-header">
                  <h3 className="card-title">1-Line Realm Integration</h3>
                  <button
                    className="btn btn-sm"
                    onClick={() =>
                      copyText(
                        `import "${ORACLE_PKG}"\n\nsettled, outcome := alethia.GetTruth(assertionID)\nif settled && outcome {\n    // Release escrow or settle market\n}`
                      )
                    }
                  >
                    <Copy size={12} /> Copy
                  </button>
                </div>
                <pre className="code-block">{`import "${ORACLE_PKG}"

settled, outcome := alethia.GetTruth(assertionID)
if settled && outcome {
    // Release escrow or settle market
}`}</pre>
              </div>

              <div className="card">
                <h3 className="card-title">Live Deployments ({network.chainId})</h3>
                <div className="claim-box mono">
                  <div style={{ marginBottom: 8 }}>
                    <strong>Pure Package:</strong> {PURE_PKG}
                  </div>
                  <div style={{ marginBottom: 8 }}>
                    <strong>Oracle Realm:</strong> {ORACLE_PKG}
                  </div>
                  <div style={{ marginBottom: 8 }}>
                    <strong>Markets Realm:</strong> {MARKET_PKG}
                  </div>
                  <div>
                    <strong>Escrow Realm:</strong> {ESCROW_PKG}
                  </div>
                </div>
                <div className="card-actions">
                  <a
                    className="btn"
                    href={`${network.gnoweb}/r/${DEPLOYER_ADDR}/alethia`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Oracle gnoweb <ArrowRight size={13} />
                  </a>
                  <a
                    className="btn"
                    href={`${network.gnoweb}/r/${DEPLOYER_ADDR}/alethia_market`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Markets gnoweb <ArrowRight size={13} />
                  </a>
                  <a
                    className="btn"
                    href={`${network.gnoweb}/r/${DEPLOYER_ADDR}/alethia_escrow`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Escrow gnoweb <ArrowRight size={13} />
                  </a>
                </div>
              </div>
            </div>
          </section>
        )}
      </main>

      {/* MODALS */}
      {modal && (
        <div className="modal-backdrop" onClick={() => setModal(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            {modal.type === "bet" && modal.market && modal.side && (
              <>
                <div className="modal-header">
                  <h3 className="modal-title">
                    Bet {modal.side} on Market #{modal.market.id}
                  </h3>
                  <button className="btn btn-sm" onClick={() => setModal(null)}>
                    <X size={14} />
                  </button>
                </div>
                <p style={{ marginTop: 0, fontSize: 13, color: "var(--text-muted)" }}>{modal.market.question}</p>
                <div className="field">
                  <label>Stake Amount (GNOT)</label>
                  <input
                    className="input mono"
                    type="number"
                    min="0.1"
                    step="0.1"
                    value={betGnot}
                    onChange={(e) => setBetGnot(e.target.value)}
                  />
                  <div className="presets">
                    {["0.5", "1", "5", "10"].map((v) => (
                      <button key={v} className="btn btn-sm" onClick={() => setBetGnot(v)}>
                        {v} GNOT
                      </button>
                    ))}
                  </div>
                </div>
                <button
                  className={`btn ${modal.side === "YES" ? "btn-primary" : "btn-no"}`}
                  style={{ width: "100%" }}
                  disabled={submitting}
                  onClick={() =>
                    runOrShowCli({
                      title: `Bet ${betGnot} GNOT on ${modal.side}`,
                      pkgPath: MARKET_PKG,
                      func: modal.side === "YES" ? "BetYes" : "BetNo",
                      args: [String(modal.market!.id)],
                      sendUgnot: Math.round(parseFloat(betGnot || "1") * 1_000_000),
                    })
                  }
                >
                  {walletAddr ? `Confirm ${modal.side} Bet` : `Generate Transaction (${betGnot} GNOT)`}
                </button>
              </>
            )}

            {modal.type === "create_market" && (
              <>
                <div className="modal-header">
                  <h3 className="modal-title">Create Prediction Market</h3>
                  <button className="btn btn-sm" onClick={() => setModal(null)}>
                    <X size={14} />
                  </button>
                </div>
                <div className="field">
                  <label>Question</label>
                  <input
                    className="input"
                    placeholder="e.g. Will BTC close above $100,000 on Dec 18?"
                    value={newQuestion}
                    onChange={(e) => setNewQuestion(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label>Canonical Oracle Claim (must match Alethia assertion)</label>
                  <input
                    className="input"
                    placeholder="e.g. BTC closed above $100,000 on Dec 18, 2026"
                    value={newOracleClaim}
                    onChange={(e) => setNewOracleClaim(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label>Betting Duration (Blocks)</label>
                  <input
                    className="input mono"
                    type="number"
                    value={newCloseBlocks}
                    onChange={(e) => setNewCloseBlocks(e.target.value)}
                  />
                </div>
                <button
                  className="btn btn-primary"
                  style={{ width: "100%" }}
                  disabled={submitting || !newQuestion.trim() || !newOracleClaim.trim()}
                  onClick={() =>
                    runOrShowCli({
                      title: "Create Prediction Market",
                      pkgPath: MARKET_PKG,
                      func: "CreateMarket",
                      args: [newQuestion.trim(), newOracleClaim.trim(), newCloseBlocks || "200"],
                    })
                  }
                >
                  Create Market
                </button>
              </>
            )}

            {modal.type === "assert" && (
              <>
                <div className="modal-header">
                  <h3 className="modal-title">Propose Truth Assertion</h3>
                  <button className="btn btn-sm" onClick={() => setModal(null)}>
                    <X size={14} />
                  </button>
                </div>
                <div className="field">
                  <label>Factual Claim</label>
                  <input
                    className="input"
                    placeholder="e.g. BTC closed above $100,000 on Dec 18, 2026"
                    value={assertClaim}
                    onChange={(e) => setAssertClaim(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label>Liveness Window (Blocks)</label>
                  <input
                    className="input mono"
                    type="number"
                    value={assertLiveness}
                    onChange={(e) => setAssertLiveness(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label>Bond Collateral (GNOT, min {metrics.minBond})</label>
                  <input
                    className="input mono"
                    type="number"
                    step="0.5"
                    value={assertBondGnot}
                    onChange={(e) => setAssertBondGnot(e.target.value)}
                  />
                </div>
                <button
                  className="btn btn-indigo"
                  style={{ width: "100%" }}
                  disabled={submitting || !assertClaim.trim()}
                  onClick={() =>
                    runOrShowCli({
                      title: "Assert Truth",
                      pkgPath: ORACLE_PKG,
                      func: "AssertTruth",
                      args: [assertClaim.trim(), assertLiveness || "100"],
                      sendUgnot: Math.round(parseFloat(assertBondGnot || "1") * 1_000_000),
                    })
                  }
                >
                  Lock Bond &amp; Assert
                </button>
              </>
            )}

            {modal.type === "link" && modal.market && (
              <>
                <div className="modal-header">
                  <h3 className="modal-title">Link Alethia Assertion to Market #{modal.market.id}</h3>
                  <button className="btn btn-sm" onClick={() => setModal(null)}>
                    <X size={14} />
                  </button>
                </div>
                <div className="field">
                  <label>Alethia Assertion ID</label>
                  <input
                    className="input mono"
                    type="number"
                    value={linkAssertionId}
                    onChange={(e) => setLinkAssertionId(e.target.value)}
                  />
                </div>
                <button
                  className="btn btn-indigo"
                  style={{ width: "100%" }}
                  onClick={() =>
                    runOrShowCli({
                      title: `Link Assertion #${linkAssertionId}`,
                      pkgPath: MARKET_PKG,
                      func: "LinkAssertion",
                      args: [String(modal.market!.id), linkAssertionId],
                    })
                  }
                >
                  Link Assertion
                </button>
              </>
            )}

            {modal.type === "create_escrow" && (
              <>
                <div className="modal-header">
                  <h3 className="modal-title">Create Milestone / Bounty Escrow</h3>
                  <button className="btn btn-sm" onClick={() => setModal(null)}>
                    <X size={14} />
                  </button>
                </div>
                <div className="field">
                  <label>Bounty / Milestone Title</label>
                  <input
                    className="input"
                    placeholder="e.g. Ship Gno Wallet Integration PR"
                    value={escrowTitle}
                    onChange={(e) => setEscrowTitle(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label>Canonical Oracle Claim</label>
                  <input
                    className="input"
                    placeholder="e.g. Contributor merged Gno Wallet PR #12"
                    value={escrowClaim}
                    onChange={(e) => setEscrowClaim(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label>Recipient Address (g1...)</label>
                  <input
                    className="input mono"
                    placeholder="g1..."
                    value={escrowRecipient}
                    onChange={(e) => setEscrowRecipient(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label>Escrow Amount (GNOT) &amp; Duration (Blocks)</label>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                    <input
                      className="input mono"
                      type="number"
                      step="0.5"
                      value={escrowAmount}
                      onChange={(e) => setEscrowAmount(e.target.value)}
                    />
                    <input
                      className="input mono"
                      type="number"
                      value={escrowDuration}
                      onChange={(e) => setEscrowDuration(e.target.value)}
                    />
                  </div>
                </div>
                <button
                  className="btn btn-primary"
                  style={{ width: "100%" }}
                  disabled={!escrowTitle.trim() || !escrowClaim.trim() || !escrowRecipient.trim()}
                  onClick={() =>
                    runOrShowCli({
                      title: `Lock ${escrowAmount} GNOT Escrow`,
                      pkgPath: ESCROW_PKG,
                      func: "CreateEscrow",
                      args: [escrowTitle.trim(), escrowClaim.trim(), escrowRecipient.trim(), escrowDuration || "5000"],
                      sendUgnot: Math.round(parseFloat(escrowAmount || "1") * 1_000_000),
                    })
                  }
                >
                  Lock Bounty Escrow
                </button>
              </>
            )}

            {modal.type === "link_escrow" && modal.escrow && (
              <>
                <div className="modal-header">
                  <h3 className="modal-title">Link Alethia Assertion to Escrow #{modal.escrow.id}</h3>
                  <button className="btn btn-sm" onClick={() => setModal(null)}>
                    <X size={14} />
                  </button>
                </div>
                <div className="field">
                  <label>Alethia Assertion ID</label>
                  <input
                    className="input mono"
                    type="number"
                    value={linkAssertionId}
                    onChange={(e) => setLinkAssertionId(e.target.value)}
                  />
                </div>
                <button
                  className="btn btn-indigo"
                  style={{ width: "100%" }}
                  onClick={() =>
                    runOrShowCli({
                      title: `Link Assertion #${linkAssertionId} to Escrow #${modal.escrow!.id}`,
                      pkgPath: ESCROW_PKG,
                      func: "LinkAssertion",
                      args: [String(modal.escrow!.id), linkAssertionId],
                    })
                  }
                >
                  Link Assertion
                </button>
              </>
            )}

            {modal.type === "cli" && modal.cliCmd && (
              <>
                <div className="modal-header">
                  <h3 className="modal-title">{modal.cliTitle || "Execute via gnokey"}</h3>
                  <button className="btn btn-sm" onClick={() => setModal(null)}>
                    <X size={14} />
                  </button>
                </div>
                <p style={{ marginTop: 0, fontSize: 13, color: "var(--text-muted)" }}>
                  Connect Adena in the top-right to sign in-browser, or run this exact command in your terminal:
                </p>
                <pre className="code-block">{modal.cliCmd}</pre>
                <button
                  className="btn btn-primary"
                  style={{ width: "100%", marginTop: 12 }}
                  onClick={() => copyText(modal.cliCmd!)}
                >
                  <Copy size={14} /> Copy gnokey Command
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export default App;
