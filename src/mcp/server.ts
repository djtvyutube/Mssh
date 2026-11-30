import {
  executeRemoteCommandViaSsh,
  formatSshCommandForDisplay,
  launchInNewTerminalWindow,
  testHostConnection
} from "../core/connector";
import { importDiscoveredConnections } from "../core/discovery";
import { discoverSshKeys, generateSshKey } from "../core/keyManager";
import {
  importScannedLanHosts,
  scanNetworkForSshServers
} from "../core/networkScanner";
import {
  MSSH_VERSION,
  findBestMatchingHost,
  getConfig,
  listHosts,
  removeHost,
  upsertHost
} from "../core/store";
import { parseForwardSpecs } from "../tui/forms";

interface JsonRpcRequest {
  jsonrpc: "2.0";
  id?: string | number | null;
  method: string;
  params?: Record<string, unknown>;
}

interface JsonRpcResponse {
  jsonrpc: "2.0";
  id: string | number | null;
  result?: unknown;
  error?: {
    code: number;
    message: string;
    data?: unknown;
  };
}

export const MCP_TOOLS = [
  {
    name: "mssh_list_hosts",
    description:
      "List all registered SSH host profiles in MSSH, optionally filtered by group, tag, or search query. Never exposes private key contents.",
    inputSchema: {
      type: "object",
      properties: {
        group: {
          type: "string",
          description: "Optional group filter (e.g. PROD, STAGING, DEV)"
        },
        tag: {
          type: "string",
          description: "Optional tag filter"
        },
        query: {
          type: "string",
          description: "Optional fuzzy search query across alias, hostname, user, description"
        }
      }
    }
  },
  {
    name: "mssh_get_host",
    description:
      "Get full configuration details and the exact resolved native OpenSSH command for a specific host alias.",
    inputSchema: {
      type: "object",
      properties: {
        alias: {
          type: "string",
          description: "Host alias or name to inspect"
        }
      },
      required: ["alias"]
    }
  },
  {
    name: "mssh_add_host",
    description:
      "Add or update an SSH host profile in MSSH and synchronize it with ~/.ssh/config.",
    inputSchema: {
      type: "object",
      properties: {
        alias: { type: "string", description: "Unique short alias (e.g. prod-api)" },
        hostname: { type: "string", description: "Server IP address or hostname" },
        user: { type: "string", description: "SSH username (default: root or system user)" },
        port: { type: "number", description: "SSH TCP port (default: 22)" },
        identityFile: { type: "string", description: "Optional path to SSH private key file" },
        proxyJump: { type: "string", description: "Optional bastion/jump host alias or user@host:port" },
        forwards: {
          type: "string",
          description: "Optional comma-separated port forwards (e.g. 'L:8080:localhost:80, D:1080')"
        },
        group: { type: "string", description: "Group / environment label (e.g. PROD, STAGING, DEV)" },
        tags: {
          type: "array",
          items: { type: "string" },
          description: "Optional array of string tags"
        },
        description: { type: "string", description: "Optional human-readable notes" },
        allowMcpExec: {
          type: "boolean",
          description: "Whether AI agents are permitted to execute non-interactive commands on this host"
        }
      },
      required: ["alias", "hostname"]
    }
  },
  {
    name: "mssh_remove_host",
    description: "Remove an SSH host profile from MSSH by alias.",
    inputSchema: {
      type: "object",
      properties: {
        alias: { type: "string", description: "Host alias to delete" }
      },
      required: ["alias"]
    }
  },
  {
    name: "mssh_test_host",
    description:
      "Run non-destructive pre-flight diagnostics on a host: DNS resolution, TCP socket latency (ms), SSH key existence and OS permission checks.",
    inputSchema: {
      type: "object",
      properties: {
        alias: { type: "string", description: "Host alias to test" },
        timeoutMs: { type: "number", description: "TCP probe timeout in milliseconds (default: 4000)" }
      },
      required: ["alias"]
    }
  },
  {
    name: "mssh_launch_session",
    description:
      "Open a new visible OS terminal window for the user connected directly to the specified SSH host via native OpenSSH.",
    inputSchema: {
      type: "object",
      properties: {
        alias: { type: "string", description: "Host alias to connect to in a new terminal window" }
      },
      required: ["alias"]
    }
  },
  {
    name: "mssh_exec_command",
    description:
      "Execute a non-interactive shell command on a registered SSH host via native OpenSSH (BatchMode=yes) and return stdout, stderr, and exitCode. Subject to MSSH security policy.",
    inputSchema: {
      type: "object",
      properties: {
        alias: { type: "string", description: "Target host alias" },
        command: { type: "string", description: "Remote command to execute" },
        timeoutMs: { type: "number", description: "Execution timeout in milliseconds (default: 30000)" }
      },
      required: ["alias", "command"]
    }
  },
  {
    name: "mssh_list_keys",
    description:
      "List discovered SSH keys in ~/.ssh, including key type (ED25519/RSA), SHA256 fingerprint, public key (.pub), and OS file permission status. Strictly never reads private key contents.",
    inputSchema: {
      type: "object",
      properties: {}
    }
  },
  {
    name: "mssh_generate_key",
    description:
      "Generate a new SSH key pair via native ssh-keygen and automatically lock down file permissions (chmod 600 / icacls).",
    inputSchema: {
      type: "object",
      properties: {
        name: { type: "string", description: "Key filename inside ~/.ssh/ (e.g. id_ed25519_prod)" },
        type: {
          type: "string",
          enum: ["ed25519", "rsa", "ecdsa"],
          description: "Key algorithm (default: ed25519)"
        },
        comment: { type: "string", description: "Optional key comment" }
      },
      required: ["name"]
    }
  },
  {
    name: "mssh_scan_network",
    description:
      "Scan the local network (LAN subnet) for active SSH servers on port 22 (or custom port) and optionally add them to the MSSH host list.",
    inputSchema: {
      type: "object",
      properties: {
        subnet: { type: "string", description: "Optional subnet CIDR or range (e.g. 192.168.1.0/24)" },
        port: { type: "number", description: "SSH port to probe (default: 22)" },
        addDiscovered: { type: "boolean", description: "Automatically add discovered hosts to MSSH" }
      }
    }
  },
  {
    name: "mssh_import_previous_connections",
    description:
      "Scan local shell histories (PowerShell, Bash, Zsh), ~/.ssh/config, ~/.ssh/known_hosts, and PuTTY sessions to import previous SSH connections into MSSH.",
    inputSchema: {
      type: "object",
      properties: {}
    }
  }
];

export async function handleMcpToolCall(
  name: string,
  args: Record<string, unknown> = {}
): Promise<{ content: Array<{ type: "text"; text: string }>; isError?: boolean }> {
  try {
    switch (name) {
      case "mssh_list_hosts": {
        const hosts = listHosts({
          group: typeof args.group === "string" ? args.group : undefined,
          tag: typeof args.tag === "string" ? args.tag : undefined,
          query: typeof args.query === "string" ? args.query : undefined
        }).map((h) => ({
          ...h,
          resolvedCommand: formatSshCommandForDisplay(h)
        }));
        return {
          content: [{ type: "text", text: JSON.stringify({ count: hosts.length, hosts }, null, 2) }]
        };
      }

      case "mssh_get_host": {
        const alias = String(args.alias || "");
        const host = findBestMatchingHost(alias);
        if (!host) {
          return {
            isError: true,
            content: [{ type: "text", text: `Host not found: '${alias}'` }]
          };
        }
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(
                {
                  ...host,
                  resolvedCommand: formatSshCommandForDisplay(host)
                },
                null,
                2
              )
            }
          ]
        };
      }

      case "mssh_add_host": {
        const alias = String(args.alias || "");
        const hostname = String(args.hostname || "");
        const forwards =
          typeof args.forwards === "string" ? parseForwardSpecs(args.forwards) : undefined;
        const { profile, created } = upsertHost({
          alias,
          hostname,
          user: typeof args.user === "string" ? args.user : undefined,
          port: typeof args.port === "number" ? args.port : undefined,
          identityFile: typeof args.identityFile === "string" ? args.identityFile : undefined,
          proxyJump: typeof args.proxyJump === "string" ? args.proxyJump : undefined,
          forwards,
          group: typeof args.group === "string" ? args.group : undefined,
          tags: Array.isArray(args.tags) ? args.tags.map(String) : undefined,
          description: typeof args.description === "string" ? args.description : undefined,
          allowMcpExec: typeof args.allowMcpExec === "boolean" ? args.allowMcpExec : true
        });
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(
                {
                  status: created ? "created" : "updated",
                  profile,
                  resolvedCommand: formatSshCommandForDisplay(profile)
                },
                null,
                2
              )
            }
          ]
        };
      }

      case "mssh_remove_host": {
        const alias = String(args.alias || "");
        const removed = removeHost(alias);
        return {
          isError: !removed,
          content: [
            {
              type: "text",
              text: JSON.stringify({ alias, removed }, null, 2)
            }
          ]
        };
      }

      case "mssh_test_host": {
        const alias = String(args.alias || "");
        const host = findBestMatchingHost(alias);
        if (!host) {
          return {
            isError: true,
            content: [{ type: "text", text: `Host not found: '${alias}'` }]
          };
        }
        const timeoutMs = typeof args.timeoutMs === "number" ? args.timeoutMs : 4000;
        const diag = await testHostConnection(host, timeoutMs);
        return {
          content: [{ type: "text", text: JSON.stringify(diag, null, 2) }]
        };
      }

      case "mssh_launch_session": {
        const alias = String(args.alias || "");
        const host = findBestMatchingHost(alias);
        if (!host) {
          return {
            isError: true,
            content: [{ type: "text", text: `Host not found: '${alias}'` }]
          };
        }
        const res = launchInNewTerminalWindow(host);
        return {
          isError: !res.launched,
          content: [
            {
              type: "text",
              text: JSON.stringify(
                {
                  alias: host.alias,
                  target: `${host.user}@${host.hostname}:${host.port}`,
                  ...res
                },
                null,
                2
              )
            }
          ]
        };
      }

      case "mssh_exec_command": {
        const alias = String(args.alias || "");
        const command = String(args.command || "");
        const host = findBestMatchingHost(alias);
        if (!host) {
          return {
            isError: true,
            content: [{ type: "text", text: `Host not found: '${alias}'` }]
          };
        }
        const timeoutMs = typeof args.timeoutMs === "number" ? args.timeoutMs : undefined;
        const execResult = executeRemoteCommandViaSsh(host, command, timeoutMs);
        return {
          isError: execResult.exitCode !== 0,
          content: [{ type: "text", text: JSON.stringify(execResult, null, 2) }]
        };
      }

      case "mssh_list_keys": {
        const keys = discoverSshKeys();
        return {
          content: [{ type: "text", text: JSON.stringify({ count: keys.length, keys }, null, 2) }]
        };
      }

      case "mssh_generate_key": {
        const keyName = String(args.name || "");
        const keyType =
          args.type === "rsa" || args.type === "ecdsa" ? args.type : "ed25519";
        const comment = typeof args.comment === "string" ? args.comment : undefined;
        const created = generateSshKey({
          name: keyName,
          type: keyType,
          comment
        });
        return {
          content: [{ type: "text", text: JSON.stringify(created, null, 2) }]
        };
      }

      case "mssh_scan_network": {
        const subnet = typeof args.subnet === "string" ? args.subnet : undefined;
        const port = typeof args.port === "number" ? args.port : 22;
        const found = await scanNetworkForSshServers({ subnet, port });
        let added = 0;
        if (args.addDiscovered) {
          added = importScannedLanHosts(found);
        }
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify({ foundCount: found.length, addedCount: added, hosts: found }, null, 2)
            }
          ]
        };
      }

      case "mssh_import_previous_connections": {
        const res = importDiscoveredConnections();
        return {
          content: [{ type: "text", text: JSON.stringify(res, null, 2) }]
        };
      }

      default:
        return {
          isError: true,
          content: [{ type: "text", text: `Unknown MCP tool: '${name}'` }]
        };
    }
  } catch (err) {
    return {
      isError: true,
      content: [{ type: "text", text: `Error executing ${name}: ${(err as Error).message}` }]
    };
  }
}

export async function processJsonRpcRequest(
  req: JsonRpcRequest
): Promise<JsonRpcResponse | null> {
  const id = req.id ?? null;

  if (req.method === "notifications/initialized" || req.method === "notifications/cancelled") {
    return null;
  }

  if (req.method === "initialize") {
    const clientVersion =
      req.params && typeof req.params.protocolVersion === "string"
        ? req.params.protocolVersion
        : "2024-11-05";
    return {
      jsonrpc: "2.0",
      id,
      result: {
        protocolVersion: clientVersion,
        capabilities: {
          tools: {}
        },
        serverInfo: {
          name: "mssh",
          version: MSSH_VERSION
        }
      }
    };
  }

  if (req.method === "ping") {
    return {
      jsonrpc: "2.0",
      id,
      result: {}
    };
  }

  if (req.method === "tools/list") {
    return {
      jsonrpc: "2.0",
      id,
      result: {
        tools: MCP_TOOLS
      }
    };
  }

  if (req.method === "tools/call") {
    const params = (req.params || {}) as {
      name?: string;
      arguments?: Record<string, unknown>;
    };
    if (!params.name) {
      return {
        jsonrpc: "2.0",
        id,
        error: {
          code: -32602,
          message: "Missing tool 'name' in tools/call request."
        }
      };
    }
    const toolRes = await handleMcpToolCall(params.name, params.arguments || {});
    return {
      jsonrpc: "2.0",
      id,
      result: toolRes
    };
  }

  if (req.method === "resources/list") {
    return {
      jsonrpc: "2.0",
      id,
      result: { resources: [] }
    };
  }

  if (req.method === "prompts/list") {
    return {
      jsonrpc: "2.0",
      id,
      result: { prompts: [] }
    };
  }

  if (req.id === undefined) {
    return null;
  }

  return {
    jsonrpc: "2.0",
    id,
    error: {
      code: -32601,
      message: `Method not found: ${req.method}`
    }
  };
}

/**
 * Starts the MSSH Model Context Protocol (MCP) server over stdio.
 * Supports both newline-delimited JSON-RPC (MCP standard) and Content-Length framing.
 */
export function startMcpServer(): void {
  // Ensure config store is initialized quietly
  getConfig();

  let buffer = "";
  let useContentLengthFraming = false;

  const sendResponse = (res: JsonRpcResponse) => {
    const json = JSON.stringify(res);
    if (useContentLengthFraming) {
      const byteLen = Buffer.byteLength(json, "utf8");
      process.stdout.write(`Content-Length: ${byteLen}\r\n\r\n${json}`);
    } else {
      process.stdout.write(json + "\n");
    }
  };

  const handleRawJsonMessage = async (rawJson: string) => {
    const trimmed = rawJson.trim();
    if (!trimmed) return;
    try {
      const parsed = JSON.parse(trimmed) as JsonRpcRequest;
      const response = await processJsonRpcRequest(parsed);
      if (response) {
        sendResponse(response);
      }
    } catch (err) {
      sendResponse({
        jsonrpc: "2.0",
        id: null,
        error: {
          code: -32700,
          message: `Parse error: ${(err as Error).message}`
        }
      });
    }
  };

  process.stdin.setEncoding("utf8");
  process.stdin.on("data", (chunk: string) => {
    buffer += chunk;

    while (true) {
      if (buffer.startsWith("Content-Length:")) {
        useContentLengthFraming = true;
        const headerEnd = buffer.indexOf("\r\n\r\n");
        if (headerEnd === -1) break;
        const headerPart = buffer.slice(0, headerEnd);
        const match = headerPart.match(/Content-Length:\s*(\d+)/i);
        if (!match) {
          buffer = buffer.slice(headerEnd + 4);
          continue;
        }
        const contentLen = Number(match[1]);
        const bodyStart = headerEnd + 4;
        const remainingBytes = Buffer.byteLength(buffer.slice(bodyStart), "utf8");
        if (remainingBytes < contentLen) break;

        const bodyBuf = Buffer.from(buffer.slice(bodyStart), "utf8");
        const messageStr = bodyBuf.subarray(0, contentLen).toString("utf8");
        buffer = bodyBuf.subarray(contentLen).toString("utf8");
        void handleRawJsonMessage(messageStr);
      } else {
        const newlineIdx = buffer.indexOf("\n");
        if (newlineIdx === -1) break;
        const line = buffer.slice(0, newlineIdx).trim();
        buffer = buffer.slice(newlineIdx + 1);
        if (line) {
          void handleRawJsonMessage(line);
        }
      }
    }
  });

  process.stdin.resume();
}

export function getMcpClientConfigSnippet(): string {
  return JSON.stringify(
    {
      mcpServers: {
        mssh: {
          command: "mssh",
          args: ["mcp"]
        }
      }
    },
    null,
    2
  );
}
