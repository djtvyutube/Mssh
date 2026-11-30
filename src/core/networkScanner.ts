import dns from "node:dns";
import net from "node:net";
import os from "node:os";
import { getConfig, loadAllHosts, upsertHost } from "./store";
import { LanScannedSshHost } from "./types";

export interface LocalSubnetInfo {
  interfaceName: string;
  address: string;
  netmask: string;
  cidrBase: string; // e.g. "192.168.1.0/24"
  prefix: string;   // e.g. "192.168.1"
}

export function detectLocalSubnets(): LocalSubnetInfo[] {
  const interfaces = os.networkInterfaces();
  const subnets: LocalSubnetInfo[] = [];
  const seenPrefixes = new Set<string>();

  for (const [name, addrs] of Object.entries(interfaces)) {
    if (!addrs) continue;
    for (const addr of addrs) {
      if (addr.family !== "IPv4" || addr.internal) continue;
      const parts = addr.address.split(".");
      if (parts.length !== 4) continue;
      const prefix = `${parts[0]}.${parts[1]}.${parts[2]}`;
      if (seenPrefixes.has(prefix)) continue;
      seenPrefixes.add(prefix);

      subnets.push({
        interfaceName: name,
        address: addr.address,
        netmask: addr.netmask,
        cidrBase: `${prefix}.0/24`,
        prefix
      });
    }
  }
  return subnets;
}

export function expandSubnetTargetToIps(subnetOrRange?: string): string[] {
  if (!subnetOrRange || !subnetOrRange.trim()) {
    const detected = detectLocalSubnets();
    if (detected.length === 0) return [];
    const prefix = detected[0].prefix;
    const ips: string[] = [];
    for (let i = 1; i <= 254; i++) {
      ips.push(`${prefix}.${i}`);
    }
    return ips;
  }

  const clean = subnetOrRange.trim();

  // Format: 192.168.1.0/24 or 192.168.1.x
  const cidrMatch = clean.match(/^(\d+\.\d+\.\d+)\.\d+(?:\/24)?$/);
  if (cidrMatch && clean.includes("/24")) {
    const prefix = cidrMatch[1];
    const ips: string[] = [];
    for (let i = 1; i <= 254; i++) {
      ips.push(`${prefix}.${i}`);
    }
    return ips;
  }

  // Format: 192.168.1.1-50
  const rangeMatch = clean.match(/^(\d+\.\d+\.\d+)\.(\d+)-(\d+)$/);
  if (rangeMatch) {
    const prefix = rangeMatch[1];
    const start = Math.max(1, Math.min(254, Number(rangeMatch[2])));
    const end = Math.max(start, Math.min(254, Number(rangeMatch[3])));
    const ips: string[] = [];
    for (let i = start; i <= end; i++) {
      ips.push(`${prefix}.${i}`);
    }
    return ips;
  }

  // Format: 192.168.1 (3 octets -> scan .1 to .254)
  if (/^\d+\.\d+\.\d+$/.test(clean)) {
    const ips: string[] = [];
    for (let i = 1; i <= 254; i++) {
      ips.push(`${clean}.${i}`);
    }
    return ips;
  }

  // Single IP
  if (/^\d+\.\d+\.\d+\.\d+$/.test(clean)) {
    return [clean];
  }

  return [];
}

function probeSshHostOnIp(
  ip: string,
  port: number,
  timeoutMs: number
): Promise<LanScannedSshHost | null> {
  return new Promise((resolve) => {
    const start = Date.now();
    const socket = new net.Socket();
    let settled = false;
    let banner: string | undefined;
    let latencyMs = 0;

    const finish = (result: LanScannedSshHost | null) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(result);
    };

    socket.setTimeout(timeoutMs);

    socket.once("connect", () => {
      latencyMs = Date.now() - start;
      // Wait briefly (up to 180ms) for the SSH-2.0 banner greeting
      setTimeout(() => {
        finish({ ip, port, latencyMs, banner });
      }, 160);
    });

    socket.on("data", (chunk: Buffer) => {
      const text = chunk.toString("utf8").trim().split(/\r?\n/)[0] || "";
      if (text.startsWith("SSH-")) {
        banner = text.slice(0, 64);
        finish({ ip, port, latencyMs: latencyMs || Date.now() - start, banner });
      }
    });

    socket.once("timeout", () => finish(null));
    socket.once("error", () => finish(null));

    socket.connect(port, ip);
  });
}

/**
 * Scans the local network subnet in fast concurrent batches for active SSH servers.
 */
export async function scanNetworkForSshServers(options?: {
  subnet?: string;
  port?: number;
  timeoutMs?: number;
  concurrency?: number;
  onProgress?: (scanned: number, total: number, found: number) => void;
}): Promise<LanScannedSshHost[]> {
  const ips = expandSubnetTargetToIps(options?.subnet);
  if (ips.length === 0) return [];

  const port = options?.port || 22;
  const timeoutMs = options?.timeoutMs || 420;
  const concurrency = options?.concurrency || 64;

  const discovered: LanScannedSshHost[] = [];
  let scannedCount = 0;

  for (let i = 0; i < ips.length; i += concurrency) {
    const batch = ips.slice(i, i + concurrency);
    const batchResults = await Promise.all(
      batch.map((ip) => probeSshHostOnIp(ip, port, timeoutMs))
    );
    for (const res of batchResults) {
      scannedCount++;
      if (res) {
        try {
          const hostnames = await Promise.race([
            dns.promises.reverse(res.ip),
            new Promise<string[]>((r) => setTimeout(() => r([]), 250))
          ]);
          if (hostnames && hostnames.length > 0) {
            res.hostname = hostnames[0];
          }
        } catch {
          // Reverse DNS not configured
        }
        discovered.push(res);
      }
    }
    if (options?.onProgress) {
      options.onProgress(scannedCount, ips.length, discovered.length);
    }
  }

  return discovered.sort((a, b) => {
    const aLast = Number(a.ip.split(".")[3]) || 0;
    const bLast = Number(b.ip.split(".")[3]) || 0;
    return aLast - bLast;
  });
}

export function importScannedLanHosts(
  hosts: LanScannedSshHost[],
  user?: string
): number {
  const cfg = getConfig();
  const effectiveUser = user || cfg.defaultUser || "root";
  const existing = loadAllHosts();
  const existingIps = new Set(existing.map((h) => `${h.hostname}:${h.port}`));

  let added = 0;
  for (const h of hosts) {
    if (existingIps.has(`${h.ip}:${h.port}`)) continue;
    const lastOctet = h.ip.split(".")[3] || h.ip;
    const baseAlias = h.hostname
      ? h.hostname.split(".")[0].replace(/[^A-Za-z0-9_-]/g, "-")
      : `lan-${lastOctet}`;

    upsertHost({
      alias: baseAlias,
      hostname: h.ip,
      user: effectiveUser,
      port: h.port,
      group: "LAN",
      tags: ["lan-scan"],
      description: h.banner ? `Detected: ${h.banner}` : "Discovered via MSSH LAN Scanner"
    });
    added++;
  }
  return added;
}
