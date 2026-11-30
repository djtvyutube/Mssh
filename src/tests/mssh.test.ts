import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  buildSftpArgs,
  buildSshArgs,
  formatPosixHandoffCommand,
  formatSshCommandForDisplay,
  formatWindowsCmdHandoffCommand
} from "../core/connector";
import { parseSshCommandFromHistoryLine } from "../core/discovery";
import { expandSubnetTargetToIps } from "../core/networkScanner";
import { parseSshConfigFile, syncToSshConfig } from "../core/sshConfigSync";
import {
  exportProfilesToFile,
  findBestMatchingHost,
  getConfig,
  importProfilesFromFile,
  listHosts,
  removeHost,
  togglePinHost,
  updateConfig,
  upsertHost
} from "../core/store";
import { processJsonRpcRequest } from "../mcp/server";
import { createDefaultFormDraft, getFormTextFieldProp } from "../tui/dashboard";
import { HitboxRegistry, parseTerminalInputChunk } from "../tui/input";
import { renderBannerLines } from "../ui/banner";
import { clampAnsi, stripAnsi } from "../ui/theme";

test("MSSH Core & MCP Test Suite", async (t) => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "mssh-test-"));
  process.env.MSSH_HOME = path.join(tmpRoot, ".mssh");
  process.env.MSSH_SSH_DIR = path.join(tmpRoot, ".ssh");
  process.env.MSSH_SKIP_SSH_CONFIG_SYNC = "1";

  await t.test("1. OpenSSH argument builder and handoff command formatting", () => {
    const { profile } = upsertHost({
      alias: "prod-api",
      hostname: "10.20.30.40",
      user: "deploy",
      port: 2222,
      identityFile: "/home/deploy/.ssh/id_ed25519",
      proxyJump: "bastion-host",
      forwards: [
        { type: "local", spec: "8080:127.0.0.1:80" },
        { type: "remote", spec: "9090:127.0.0.1:3000" },
        { type: "dynamic", spec: "1080" }
      ],
      serverAliveInterval: 45,
      strictHostKeyChecking: "accept-new",
      compression: true,
      group: "PROD",
      tags: ["api", "k8s"]
    });

    const args = buildSshArgs(profile);
    assert.ok(args.includes("-p"));
    assert.ok(args.includes("2222"));
    assert.ok(args.includes("-J"));
    assert.ok(args.includes("bastion-host"));
    assert.ok(args.includes("-L"));
    assert.ok(args.includes("8080:127.0.0.1:80"));
    assert.ok(args.includes("-R"));
    assert.ok(args.includes("9090:127.0.0.1:3000"));
    assert.ok(args.includes("-D"));
    assert.ok(args.includes("1080"));
    assert.ok(args.includes("-C"));
    assert.equal(args[args.length - 1], "deploy@10.20.30.40");

    const displayCmd = formatSshCommandForDisplay(profile);
    assert.ok(displayCmd.startsWith("ssh -p 2222"));
    assert.ok(displayCmd.endsWith("deploy@10.20.30.40"));

    const posixCmd = formatPosixHandoffCommand(args);
    const winCmd = formatWindowsCmdHandoffCommand(args);
    assert.ok(posixCmd.startsWith("ssh "));
    assert.ok(winCmd.startsWith("ssh "));
  });

  await t.test("2. Host CRUD, fuzzy search, and AES-256-GCM encrypted backup", () => {
    upsertHost({
      alias: "staging-db",
      hostname: "192.168.1.50",
      user: "postgres",
      port: 22,
      group: "STAGING",
      tags: ["database", "replica"]
    });

    const all = listHosts();
    assert.equal(all.length, 2);

    const stagingOnly = listHosts({ group: "STAGING" });
    assert.equal(stagingOnly.length, 1);
    assert.equal(stagingOnly[0].alias, "staging-db");

    const fuzzy = findBestMatchingHost("stag");
    assert.ok(fuzzy);
    assert.equal(fuzzy.alias, "staging-db");

    // Encrypted Export & Import
    const backupFile = path.join(tmpRoot, "encrypted-backup.json");
    const secret = "Turksat-Mssh-Unit-Test-Key-2026!";
    const exportedCount = exportProfilesToFile(backupFile, secret);
    assert.equal(exportedCount, 2);

    // Clear and restore
    removeHost("prod-api");
    removeHost("staging-db");
    assert.equal(listHosts().length, 0);

    const importedCount = importProfilesFromFile(backupFile, secret);
    assert.equal(importedCount, 2);
    assert.equal(listHosts().length, 2);
  });

  await t.test("3. ~/.ssh/config non-destructive managed block sync and parser", () => {
    const customConfigPath = path.join(tmpRoot, ".ssh", "config");
    fs.mkdirSync(path.dirname(customConfigPath), { recursive: true });
    fs.writeFileSync(
      customConfigPath,
      [
        "Host legacy-box",
        "    HostName 172.16.0.9",
        "    User admin",
        "    Port 2200",
        ""
      ].join("\n"),
      "utf8"
    );

    const hosts = listHosts();
    syncToSshConfig(hosts, customConfigPath);

    const written = fs.readFileSync(customConfigPath, "utf8");
    assert.ok(written.includes("Host legacy-box"));
    assert.ok(written.includes("# --- BEGIN MSSH MANAGED BLOCK ---"));
    assert.ok(written.includes("Host prod-api"));
    assert.ok(written.includes("Host staging-db"));
    assert.ok(written.includes("# --- END MSSH MANAGED BLOCK ---"));

    const parsed = parseSshConfigFile(customConfigPath);
    const legacy = parsed.find((h) => h.alias === "legacy-box");
    assert.ok(legacy);
    assert.equal(legacy.hostname, "172.16.0.9");
    assert.equal(legacy.user, "admin");
    assert.equal(legacy.port, 2200);
  });

  await t.test("4. Model Context Protocol (MCP) JSON-RPC 2.0 server and security policy", async () => {
    const initRes = await processJsonRpcRequest({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: { protocolVersion: "2024-11-05" }
    });
    assert.ok(initRes);
    assert.equal(
      (initRes.result as { serverInfo: { name: string } }).serverInfo.name,
      "mssh"
    );

    const toolsRes = await processJsonRpcRequest({
      jsonrpc: "2.0",
      id: 2,
      method: "tools/list"
    });
    assert.ok(toolsRes);
    const tools = (toolsRes.result as { tools: Array<{ name: string }> }).tools;
    assert.ok(tools.some((tool) => tool.name === "mssh_list_hosts"));
    assert.ok(tools.some((tool) => tool.name === "mssh_exec_command"));

    // Add host via MCP tool call
    const addCall = await processJsonRpcRequest({
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: {
        name: "mssh_add_host",
        arguments: {
          alias: "mcp-node",
          hostname: "10.0.0.99",
          user: "ubuntu",
          port: 22,
          allowMcpExec: false
        }
      }
    });
    assert.ok(addCall);

    // Attempt remote command on host where allowMcpExec is false -> must be blocked
    const blockedExecCall = await processJsonRpcRequest({
      jsonrpc: "2.0",
      id: 4,
      method: "tools/call",
      params: {
        name: "mssh_exec_command",
        arguments: {
          alias: "mcp-node",
          command: "uname -a"
        }
      }
    });
    assert.ok(blockedExecCall);
    const execResult = blockedExecCall.result as {
      isError?: boolean;
      content: Array<{ text: string }>;
    };
    assert.equal(execResult.isError, true);
    assert.ok(execResult.content[0].text.includes("disabled"));
  });

  await t.test("5. Bilingual banner rendering, history parser, LAN IP expander, and zero-emoji audit", () => {
    const parsedCmd = parseSshCommandFromHistoryLine(
      "ssh -p 2222 -i ~/.ssh/id_ed25519 ubuntu@192.168.1.45",
      "root"
    );
    assert.ok(parsedCmd);
    assert.equal(parsedCmd.hostname, "192.168.1.45");
    assert.equal(parsedCmd.user, "ubuntu");
    assert.equal(parsedCmd.port, 2222);
    assert.equal(parsedCmd.identityFile, "~/.ssh/id_ed25519");

    const subnetIps = expandSubnetTargetToIps("192.168.1.0/24");
    assert.equal(subnetIps.length, 254);
    assert.equal(subnetIps[0], "192.168.1.1");
    assert.equal(subnetIps[253], "192.168.1.254");

    const rangeIps = expandSubnetTargetToIps("10.0.0.10-15");
    assert.equal(rangeIps.length, 6);

    // Verify SGR Mouse Click, Scroll Wheel, Arrow Keys, and Number Keys parsing
    const clickEvents = parseTerminalInputChunk(Buffer.from("\x1b[<0;12;5M", "utf8"));
    assert.equal(clickEvents.length, 1);
    assert.equal(clickEvents[0].type, "mouse-click");
    if (clickEvents[0].type === "mouse-click") {
      assert.equal(clickEvents[0].col, 12);
      assert.equal(clickEvents[0].row, 5);
    }

    let clickedHitbox = false;
    const registry = new HitboxRegistry();
    registry.register({
      id: "btn-1",
      row: 5,
      colStart: 5,
      colEnd: 25,
      onClick: () => {
        clickedHitbox = true;
      }
    });
    assert.equal(registry.handleMouseClick(5, 12), true);
    assert.equal(clickedHitbox, true);

    const arrowEvents = parseTerminalInputChunk(Buffer.from("\x1b[A\x1b[B1", "utf8"));
    assert.equal(arrowEvents.length, 3);
    assert.equal(arrowEvents[0].type === "key" && arrowEvents[0].name, "up");
    assert.equal(arrowEvents[1].type === "key" && arrowEvents[1].name, "down");
    assert.equal(arrowEvents[2].type === "key" && arrowEvents[2].char, "1");

    // Verify clampAnsi prevents line wrapping while preserving ANSI colors
    const clamped = clampAnsi("\x1b[1;38;5;45mABCDEFGHIJKLMNOPQRSTUVWXYZ\x1b[0m", 10);
    assert.equal(stripAnsi(clamped).length, 10);
    assert.equal(stripAnsi(clamped), "ABCDEFGHIJ");

    // Verify SFTP argument builder and favorite pinning
    const sftpHost = findBestMatchingHost("staging-db");
    assert.ok(sftpHost);
    const sftpArgs = buildSftpArgs(sftpHost);
    assert.equal(sftpArgs[sftpArgs.length - 1], "postgres@192.168.1.50");
    assert.equal(togglePinHost("staging-db"), true);
    assert.equal(listHosts()[0].alias, "staging-db");

    // Verify Form text field mapping and bracketed paste input parsing
    assert.equal(getFormTextFieldProp(0), "alias");
    assert.equal(getFormTextFieldProp(1), "hostname");
    assert.equal(getFormTextFieldProp(2), "user");
    assert.equal(getFormTextFieldProp(3), "port");
    assert.equal(getFormTextFieldProp(4), null);
    assert.equal(getFormTextFieldProp(6), "proxyOrForwards");

    const draft = createDefaultFormDraft();
    assert.equal(draft.alias, "");
    assert.equal(draft.port, "22");

    const pastedEvents = parseTerminalInputChunk(
      Buffer.from("\x1b[200~my-server-01\x1b[201~\r", "utf8")
    );
    const typedText = pastedEvents
      .filter((e) => e.type === "key" && e.name === "char")
      .map((e) => (e.type === "key" ? e.char : ""))
      .join("");
    assert.equal(typedText, "my-server-01");
    const lastEv = pastedEvents[pastedEvents.length - 1];
    assert.equal(lastEv.type === "key" && lastEv.name, "enter");

    // Verify single-character keystrokes (letters, digits, backspace \x08 and \x7f)
    for (const ch of ["a", "Z", "1", "9", "-", ".", "@"]) {
      const single = parseTerminalInputChunk(Buffer.from(ch, "utf8"));
      assert.equal(single.length, 1);
      assert.equal(single[0].type === "key" && single[0].char, ch);
    }
    const bs1 = parseTerminalInputChunk(Buffer.from("\x08", "utf8"));
    assert.equal(bs1.length, 1);
    assert.equal(bs1[0].type === "key" && bs1[0].name, "backspace");
    const bs2 = parseTerminalInputChunk(Buffer.from("\x7f", "utf8"));
    assert.equal(bs2.length, 1);
    assert.equal(bs2[0].type === "key" && bs2[0].name, "backspace");

    updateConfig({ lang: "tr" });
    const trLines = renderBannerLines({
      version: "1.0.0",
      lang: "tr",
      sshVersion: "OpenSSH_9.5p1",
      hostsCount: 2,
      keysCount: 1,
      handoffMode: "inline"
    });
    assert.equal(trLines.length, 6);
    assert.ok(trLines[0].includes("SSH BAGLANTI MENUSU"));

    updateConfig({ lang: "en" });
    const enLines = renderBannerLines({
      version: "1.0.0",
      lang: "en",
      sshVersion: "OpenSSH_9.5p1",
      hostsCount: 2,
      keysCount: 1,
      handoffMode: "window"
    });
    assert.equal(enLines.length, 6);
    assert.ok(enLines[0].includes("SSH CONNECTION MENU"));
    assert.equal(getConfig().lang, "en");

    // Verify no unicode pictographic emojis exist in any source file
    const srcDir = path.resolve(__dirname, "..");
    const emojiRegex = /\p{Extended_Pictographic}/u;
    const scanDir = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          scanDir(full);
        } else if (entry.name.endsWith(".js") || entry.name.endsWith(".ts")) {
          const content = fs.readFileSync(full, "utf8");
          assert.equal(
            emojiRegex.test(content),
            false,
            `File ${full} contains a forbidden emoji character`
          );
        }
      }
    };
    scanDir(srcDir);
  });

  fs.rmSync(tmpRoot, { recursive: true, force: true });
});
