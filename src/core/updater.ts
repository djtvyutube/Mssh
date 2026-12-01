import { spawnSync } from "node:child_process";
import fs from "node:fs";
import https from "node:https";
import os from "node:os";
import path from "node:path";
import { dockerUpdateHelp, isDocker } from "./runtime";
import { getConfig, MSSH_VERSION } from "./store";

const REPO_GIT_URL = "https://github.com/djtvyutube/Mssh.git";
const RAW_PACKAGE_JSON_URL =
  "https://raw.githubusercontent.com/djtvyutube/Mssh/main/package.json";

export interface UpdateCheckResult {
  currentVersion: string;
  latestVersion: string | null;
  updateAvailable: boolean;
  error?: string;
}

function compareSemver(a: string, b: string): number {
  const pa = a.replace(/^v/, "").split(".").map((n) => Number(n) || 0);
  const pb = b.replace(/^v/, "").split(".").map((n) => Number(n) || 0);
  for (let i = 0; i < 3; i++) {
    if ((pa[i] || 0) > (pb[i] || 0)) return 1;
    if ((pa[i] || 0) < (pb[i] || 0)) return -1;
  }
  return 0;
}

export function checkRemoteVersion(timeoutMs = 3500): Promise<UpdateCheckResult> {
  return new Promise((resolve) => {
    const req = https.get(
      RAW_PACKAGE_JSON_URL,
      {
        timeout: timeoutMs,
        headers: {
          "User-Agent": `mssh-cli/${MSSH_VERSION}`,
          "Cache-Control": "no-cache"
        }
      },
      (res) => {
        if (res.statusCode !== 200) {
          res.resume();
          resolve({
            currentVersion: MSSH_VERSION,
            latestVersion: null,
            updateAvailable: false,
            error: `HTTP ${res.statusCode}`
          });
          return;
        }
        let body = "";
        res.setEncoding("utf8");
        res.on("data", (chunk) => {
          body += chunk;
        });
        res.on("end", () => {
          try {
            const parsed = JSON.parse(body) as { version?: string };
            const latest = parsed.version || MSSH_VERSION;
            resolve({
              currentVersion: MSSH_VERSION,
              latestVersion: latest,
              updateAvailable: compareSemver(latest, MSSH_VERSION) > 0
            });
          } catch (err) {
            resolve({
              currentVersion: MSSH_VERSION,
              latestVersion: null,
              updateAvailable: false,
              error: (err as Error).message
            });
          }
        });
      }
    );

    req.on("timeout", () => {
      req.destroy();
      resolve({
        currentVersion: MSSH_VERSION,
        latestVersion: null,
        updateAvailable: false,
        error: "Request timed out"
      });
    });

    req.on("error", (err) => {
      resolve({
        currentVersion: MSSH_VERSION,
        latestVersion: null,
        updateAvailable: false,
        error: err.message
      });
    });
  });
}

export async function performSelfUpdate(): Promise<{
  success: boolean;
  previousVersion: string;
  newVersion: string;
  message: string;
}> {
  if (isDocker()) {
    return {
      success: false,
      previousVersion: MSSH_VERSION,
      newVersion: MSSH_VERSION,
      message: dockerUpdateHelp(getConfig().lang === "tr")
    };
  }
  const check = await checkRemoteVersion(5000);
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "mssh-update-"));

  try {
    const cloneRes = spawnSync(
      "git",
      ["clone", "--depth", "1", REPO_GIT_URL, tmpDir],
      {
        encoding: "utf8",
        timeout: 60000,
        windowsHide: true
      }
    );

    if (cloneRes.status !== 0) {
      return {
        success: false,
        previousVersion: MSSH_VERSION,
        newVersion: MSSH_VERSION,
        message: `git clone failed: ${(cloneRes.stderr || cloneRes.stdout || "Check git & internet connection").trim()}`
      };
    }

    let remoteVer = check.latestVersion || MSSH_VERSION;
    try {
      const pkgRaw = JSON.parse(
        fs.readFileSync(path.join(tmpDir, "package.json"), "utf8")
      ) as { version?: string };
      if (pkgRaw.version) remoteVer = pkgRaw.version;
    } catch {
    }

    const isWin = process.platform === "win32";
    const installCmd = isWin ? "cmd.exe" : "sh";
    const installArgs = isWin
      ? ["/c", path.join(tmpDir, "install.cmd")]
      : [path.join(tmpDir, "install.sh")];

    const installRes = spawnSync(installCmd, installArgs, {
      cwd: tmpDir,
      encoding: "utf8",
      timeout: 120000,
      windowsHide: true
    });

    if (installRes.status !== 0) {
      return {
        success: false,
        previousVersion: MSSH_VERSION,
        newVersion: remoteVer,
        message: `Installer failed: ${(installRes.stderr || installRes.stdout || "").trim()}`
      };
    }

    return {
      success: true,
      previousVersion: MSSH_VERSION,
      newVersion: remoteVer,
      message: `MSSH updated from GitHub (${REPO_GIT_URL}) -> v${remoteVer}`
    };
  } finally {
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {
    }
  }
}
