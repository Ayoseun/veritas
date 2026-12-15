export type NetworkKey = "onyx" | "mainnet";

export interface NetworkConfig {
  key: NetworkKey;
  label: string;
  chainId: string;
  rpc: string;
  gnoweb: string;
}

export const NETWORKS: Record<NetworkKey, NetworkConfig> = {
  onyx: {
    key: "onyx",
    label: "Onyx Testnet",
    chainId: "onyx-1",
    rpc: "https://rpc.onyx.testnets.gno.land:443",
    gnoweb: "https://onyx.testnets.gno.land",
  },
  mainnet: {
    key: "mainnet",
    label: "Gno.land Mainnet",
    chainId: "gnoland-1",
    rpc: "https://rpc.gno.land:443",
    gnoweb: "https://gno.land",
  },
};

export const DEPLOYER_ADDR = "g1744jj3ppr2gv0ux5jc7ktrafh4a98w9yank0l7";
export const PURE_PKG = `gno.land/p/${DEPLOYER_ADDR}/alethia`;
export const ORACLE_PKG = `gno.land/r/${DEPLOYER_ADDR}/alethia`;
export const MARKET_PKG = `gno.land/r/${DEPLOYER_ADDR}/alethia_market`;

export interface OracleMetrics {
  totalAssertions: number;
  openCount: number;
  disputedCount: number;
  settledCount: number;
  totalBonded: string;
  minBond: string;
  minBondUgnot: number;
  blockHeight: number;
  arbiter: string;
}

export interface AssertionItem {
  id: number;
  status: "OPEN" | "DISPUTED" | "TRUE" | "FALSE";
  claim: string;
  bondDisplay: string;
  bondUgnot: number;
  proposer: string;
  disputer?: string;
  createdHeight?: number;
  expiryHeight?: number;
  livenessBlocks?: number;
  settledHeight?: number;
}

export interface MarketItem {
  id: number;
  status: "OPEN" | "AWAITING ORACLE" | "RESOLVED: YES" | "RESOLVED: NO";
  question: string;
  oracleClaim: string;
  yesPoolDisplay: string;
  noPoolDisplay: string;
  yesPoolUgnot: number;
  noPoolUgnot: number;
  closeHeight: number;
  assertionId?: number;
}

declare global {
  interface Window {
    adena?: {
      AddEstablish: (name: string) => Promise<{ code: number; message: string; data?: unknown }>;
      GetAccount: () => Promise<{
        code: number;
        message: string;
        data?: { address: string; coins: string; chainId?: string };
      }>;
      DoContract: (params: {
        messages: Array<{
          type: string;
          value: {
            caller: string;
            send: string;
            pkg_path: string;
            func: string;
            args: string[];
          };
        }>;
        gasFee: number;
        gasWanted: number;
        memo?: string;
      }) => Promise<{ code: number; message: string; data?: { hash?: string } }>;
    };
  }
}

function toBase64(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let bin = "";
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin);
}

function fromBase64(b64: string): string {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

export function parseGnotToUgnot(display: string): number {
  const m = display.match(/([\d.]+)\s*GNOT/i);
  if (!m) return 0;
  return Math.round(parseFloat(m[1]) * 1_000_000);
}

export function formatUgnot(ugnot: number): string {
  return `${(ugnot / 1_000_000).toFixed(2)} GNOT`;
}

export function shortenAddr(addr: string): string {
  if (!addr || addr.length < 14) return addr;
  return `${addr.slice(0, 8)}...${addr.slice(-6)}`;
}

export async function fetchNetworkStatus(rpcUrl: string): Promise<{ height: number; chainId: string }> {
  const res = await fetch(`${rpcUrl.replace(/\/$/, "")}/status`);
  if (!res.ok) throw new Error(`RPC status HTTP ${res.status}`);
  const json = await res.json();
  const sync = json?.result?.sync_info;
  const node = json?.result?.node_info;
  return {
    height: Number(sync?.latest_block_height ?? 0),
    chainId: String(node?.network ?? ""),
  };
}

export async function queryRender(rpcUrl: string, pkgPath: string, renderPath = ""): Promise<string> {
  const payload = `${pkgPath}:${renderPath}`;
  const res = await fetch(rpcUrl.replace(/\/$/, ""), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: Date.now(),
      method: "abci_query",
      params: {
        path: "vm/qrender",
        data: toBase64(payload),
      },
    }),
  });
  if (!res.ok) throw new Error(`RPC query failed: ${res.status}`);
  const json = await res.json();
  const resp = json?.result?.response?.ResponseBase;
  if (resp?.Error) {
    throw new Error(String(resp.Error));
  }
  if (!resp?.Data) return "";
  return fromBase64(resp.Data);
}

export async function fetchOracleSnapshot(rpcUrl: string): Promise<{
  metrics: OracleMetrics;
  assertions: AssertionItem[];
}> {
  const md = await queryRender(rpcUrl, ORACLE_PKG, "");
  const getMetric = (label: string): string => {
    const re = new RegExp(`\\|\\s*${label}\\s*\\|\\s*([^|\\n]+)\\|`, "i");
    const m = md.match(re);
    return m ? m[1].trim().replace(/`/g, "") : "";
  };

  const minBondStr = getMetric("Minimum Bond") || "1.00 GNOT";
  const metrics: OracleMetrics = {
    totalAssertions: Number(getMetric("Total Assertions") || 0),
    openCount: Number(getMetric("Open \\(Challenge Window\\)") || 0),
    disputedCount: Number(getMetric("Disputed \\(Arbiter Review\\)") || 0),
    settledCount: Number(getMetric("Settled") || 0),
    totalBonded: getMetric("Total Value Bonded") || "0 GNOT",
    minBond: minBondStr,
    minBondUgnot: parseGnotToUgnot(minBondStr) || 1_000_000,
    blockHeight: Number(getMetric("Current Block Height") || 0),
    arbiter: getMetric("Arbiter") || DEPLOYER_ADDR,
  };

  const assertions: AssertionItem[] = [];
  const rowRe = /\|\s*#(\d+)\s*\|\s*\*\*([^*]+)\*\*\s*\|\s*([^|]+)\|\s*([^|]+)\|\s*([^|]+)\|/g;
  let match: RegExpExecArray | null;
  while ((match = rowRe.exec(md)) !== null) {
    const id = Number(match[1]);
    const status = match[2].trim() as AssertionItem["status"];
    const claim = match[3].trim();
    const bondDisplay = match[4].trim();
    assertions.push({
      id,
      status,
      claim,
      bondDisplay,
      bondUgnot: parseGnotToUgnot(bondDisplay) || 1_000_000,
      proposer: DEPLOYER_ADDR,
    });
  }

  // Enrich up to 15 most recent assertions with detail pages
  await Promise.all(
    assertions.slice(0, 15).map(async (item) => {
      try {
        const detail = await queryRender(rpcUrl, ORACLE_PKG, `assertion/${item.id}`);
        const quoteMatch = detail.match(/^>\s*(.+)$/m);
        if (quoteMatch) item.claim = quoteMatch[1].trim();
        const propMatch = detail.match(/\|\s*Proposer\s*\|\s*`([^`]+)`/i);
        if (propMatch) item.proposer = propMatch[1].trim();
        const dispMatch = detail.match(/\|\s*Disputer\s*\|\s*`([^`]+)`/i);
        if (dispMatch) item.disputer = dispMatch[1].trim();
        const createdMatch = detail.match(/\|\s*Created Height\s*\|\s*(\d+)/i);
        if (createdMatch) item.createdHeight = Number(createdMatch[1]);
        const expMatch = detail.match(/\|\s*Expiry Height\s*\|\s*(\d+)\s*\(Liveness:\s*(\d+)/i);
        if (expMatch) {
          item.expiryHeight = Number(expMatch[1]);
          item.livenessBlocks = Number(expMatch[2]);
        }
        const settledMatch = detail.match(/\|\s*Settled Height\s*\|\s*(\d+)/i);
        if (settledMatch) item.settledHeight = Number(settledMatch[1]);
      } catch {
        // Ignore individual detail failure
      }
    })
  );

  return { metrics, assertions };
}

export async function fetchMarketsSnapshot(rpcUrl: string): Promise<MarketItem[]> {
  const md = await queryRender(rpcUrl, MARKET_PKG, "");
  const markets: MarketItem[] = [];
  const rowRe = /\|\s*#(\d+)\s*\|\s*\*\*([^*]+)\*\*\s*\|\s*([^|]+)\|\s*([^|]+)\|\s*([^|]+)\|/g;
  let match: RegExpExecArray | null;
  while ((match = rowRe.exec(md)) !== null) {
    const id = Number(match[1]);
    const status = match[2].trim() as MarketItem["status"];
    const question = match[3].trim();
    const yesPoolDisplay = match[4].trim();
    const noPoolDisplay = match[5].trim();
    markets.push({
      id,
      status,
      question,
      oracleClaim: question,
      yesPoolDisplay,
      noPoolDisplay,
      yesPoolUgnot: parseGnotToUgnot(yesPoolDisplay),
      noPoolUgnot: parseGnotToUgnot(noPoolDisplay),
      closeHeight: 0,
    });
  }

  await Promise.all(
    markets.slice(0, 15).map(async (m) => {
      try {
        const detail = await queryRender(rpcUrl, MARKET_PKG, `market/${m.id}`);
        const claimMatch = detail.match(/\*\*Canonical Veritas Claim:\*\*\s*`([^`]+)`/i) ||
          detail.match(/\*\*Canonical Alethia Claim:\*\*\s*`([^`]+)`/i);
        if (claimMatch) m.oracleClaim = claimMatch[1].trim();
        const closeMatch = detail.match(/\|\s*Close Height\s*\|\s*(\d+)/i);
        if (closeMatch) m.closeHeight = Number(closeMatch[1]);
        const linkMatch = detail.match(/\|\s*Linked Alethia Assertion\s*\|\s*\[#(\d+)\]/i);
        if (linkMatch) m.assertionId = Number(linkMatch[1]);
      } catch {
        // Ignore individual detail failure
      }
    })
  );

  return markets;
}

export async function connectAdena(): Promise<{ address: string; coins: string }> {
  if (!window.adena) {
    throw new Error("Adena wallet extension not detected. Install it at adena.app or use the generated gnokey CLI command.");
  }
  await window.adena.AddEstablish("Alethia");
  const acct = await window.adena.GetAccount();
  if (acct.code !== 0 || !acct.data?.address) {
    throw new Error(acct.message || "Failed to read Adena account");
  }
  return { address: acct.data.address, coins: acct.data.coins || "0ugnot" };
}

export async function executeRealmCall(params: {
  caller: string;
  pkgPath: string;
  func: string;
  args: string[];
  sendUgnot?: number;
}): Promise<string> {
  if (!window.adena) {
    throw new Error("Adena wallet not detected");
  }
  const send = params.sendUgnot && params.sendUgnot > 0 ? `${params.sendUgnot}ugnot` : "";
  const res = await window.adena.DoContract({
    messages: [
      {
        type: "/vm.m_call",
        value: {
          caller: params.caller,
          send,
          pkg_path: params.pkgPath,
          func: params.func,
          args: params.args,
        },
      },
    ],
    gasFee: 1_000_000,
    gasWanted: 5_000_000,
    memo: "Alethia Protocol",
  });
  if (res.code !== 0) {
    throw new Error(res.message || "Transaction rejected");
  }
  return res.data?.hash || "submitted";
}

export function buildGnokeyCallCmd(params: {
  network: NetworkConfig;
  pkgPath: string;
  func: string;
  args: string[];
  sendUgnot?: number;
}): string {
  const argsFlags = params.args.map((a) => `--args "${a.replace(/"/g, '\\"')}"`).join(" ");
  const sendFlag = params.sendUgnot && params.sendUgnot > 0 ? `--send "${params.sendUgnot}ugnot" ` : "";
  return `gnokey maketx call --pkgpath "${params.pkgPath}" --func "${params.func}" ${argsFlags} ${sendFlag}--gas-fee 1000000ugnot --gas-wanted 5000000 --broadcast --chainid "${params.network.chainId}" --remote "${params.network.rpc}" ayoseun`;
}

export const ESCROW_PKG = `gno.land/r/${DEPLOYER_ADDR}/alethia_escrow`;

export interface EscrowItem {
  id: number;
  status: "LOCKED" | "RELEASED" | "REFUNDED" | "EXPIRED";
  title: string;
  amountDisplay: string;
  amountUgnot: number;
  recipient: string;
  deadlineHeight: number;
}

export interface ActivityEvent {
  height: number;
  txHash: string;
  kind: string;
  summary: string;
}

export async function fetchEscrowsSnapshot(rpcUrl: string): Promise<EscrowItem[]> {
  try {
    const md = await queryRender(rpcUrl, ESCROW_PKG, "");
    const items: EscrowItem[] = [];
    const rowRe = /\|\s*#(\d+)\s*\|\s*\*\*([^*]+)\*\*\s*\|\s*([^|]+)\|\s*([^|]+)\|\s*`([^`]+)`\s*\|\s*#(\d+)\s*\|/g;
    let match: RegExpExecArray | null;
    while ((match = rowRe.exec(md)) !== null) {
      const amountDisplay = match[4].trim();
      items.push({
        id: Number(match[1]),
        status: match[2].trim() as EscrowItem["status"],
        title: match[3].trim(),
        amountDisplay,
        amountUgnot: parseGnotToUgnot(amountDisplay),
        recipient: match[5].trim(),
        deadlineHeight: Number(match[6]),
      });
    }
    return items;
  } catch {
    // Gracefully return empty if alethia_escrow is not yet deployed on this network
    return [];
  }
}

export async function fetchOnChainActivity(rpcUrl: string): Promise<ActivityEvent[]> {
  const events: ActivityEvent[] = [];
  const queries = [
    `tx.pkg_path='${ORACLE_PKG}'`,
    `tx.pkg_path='${MARKET_PKG}'`,
    `tx.pkg_path='${ESCROW_PKG}'`,
  ];

  await Promise.all(
    queries.map(async (q) => {
      try {
        const res = await fetch(rpcUrl.replace(/\/$/, ""), {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            jsonrpc: "2.0",
            id: Date.now(),
            method: "tx_search",
            params: { query: q, prove: false, page: "1", per_page: "10", order_by: "desc" },
          }),
        });
        if (!res.ok) return;
        const json = await res.json();
        const txs = json?.result?.txs;
        if (!Array.isArray(txs)) return;
        for (const tx of txs) {
          const height = Number(tx?.height ?? 0);
          const hash = String(tx?.hash ?? "");
          const evs = tx?.tx_result?.events;
          if (Array.isArray(evs) && evs.length > 0) {
            for (const ev of evs) {
              const type = String(ev?.type ?? "Tx");
              const attrs = Array.isArray(ev?.attrs)
                ? ev.attrs.map((a: { key?: string; value?: string }) => `${a.key}=${a.value}`).join(" · ")
                : "";
              events.push({ height, txHash: hash, kind: type, summary: attrs || type });
            }
          } else {
            events.push({ height, txHash: hash, kind: "PackageTx", summary: q });
          }
        }
      } catch {
        // Ignore if tx_search is disabled on public RPC
      }
    })
  );

  return events.sort((a, b) => b.height - a.height).slice(0, 12);
}
