import readline from "node:readline";
import { discoverSshKeys, generateSshKey } from "../core/keyManager";
import { getConfig, upsertHost } from "../core/store";
import { HostProfile, PortForwardRule, SshKeyInfo, StrictHostKeyMode } from "../core/types";
import { horizontalLine, theme } from "../ui/theme";

function askLine(rl: readline.Interface, promptText: string, defaultVal?: string): Promise<string> {
  const suffix =
    defaultVal !== undefined && defaultVal !== ""
      ? ` ${theme.muted(`[${defaultVal}]`)}: `
      : ": ";
  return new Promise((resolve) => {
    rl.question(`${promptText}${suffix}`, (answer) => {
      const trimmed = answer.trim();
      resolve(trimmed !== "" ? trimmed : defaultVal ?? "");
    });
  });
}

export function parseForwardSpecs(rawInput: string): PortForwardRule[] {
  if (!rawInput || !rawInput.trim() || rawInput.trim() === "-") return [];
  const rules: PortForwardRule[] = [];
  const tokens = rawInput
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  for (const token of tokens) {
    if (token.toUpperCase().startsWith("L:")) {
      rules.push({ type: "local", spec: token.slice(2).trim() });
    } else if (token.toUpperCase().startsWith("R:")) {
      rules.push({ type: "remote", spec: token.slice(2).trim() });
    } else if (token.toUpperCase().startsWith("D:")) {
      rules.push({ type: "dynamic", spec: token.slice(2).trim() });
    } else if (/^\d+$/.test(token)) {
      rules.push({ type: "dynamic", spec: token });
    } else {
      rules.push({ type: "local", spec: token });
    }
  }
  return rules;
}

export function formatForwardsInput(forwards: PortForwardRule[]): string {
  if (!forwards || forwards.length === 0) return "";
  return forwards
    .map((f) => {
      const prefix = f.type === "local" ? "L:" : f.type === "remote" ? "R:" : "D:";
      return `${prefix}${f.spec}`;
    })
    .join(", ");
}

/**
 * Interactive step-by-step console wizard for adding or editing an SSH Host Profile.
 */
export async function runHostFormWizard(existing?: HostProfile): Promise<HostProfile | null> {
  const cfg = getConfig();
  const isTr = cfg.lang === "tr";
  const keys = discoverSshKeys();

  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout
  });

  try {
    process.stdout.write("\n" + horizontalLine(72, "=") + "\n");
    process.stdout.write(
      ` ${theme.accentBold(
        existing
          ? isTr
            ? `SUNUCU PROFILI DUZENLE: ${existing.alias}`
            : `EDIT SSH HOST PROFILE: ${existing.alias}`
          : isTr
          ? "YENI SSH SUNUCU PROFILI EKLE"
          : "ADD NEW SSH HOST PROFILE"
      )}\n`
    );
    process.stdout.write(horizontalLine(72, "=") + "\n");

    const alias = await askLine(
      rl,
      ` ${theme.accent("[1/11]")} ${isTr ? "Takma Ad (Alias, orn: prod-web)" : "Host Alias (e.g. prod-web)"}`,
      existing?.alias
    );
    if (!alias) {
      process.stdout.write(` ${theme.warnTag()} ${isTr ? "Takma ad bos olamaz." : "Alias is required."}\n`);
      return null;
    }

    const hostname = await askLine(
      rl,
      ` ${theme.accent("[2/11]")} ${isTr ? "Sunucu IP veya Hostname" : "Server IP or Hostname"}`,
      existing?.hostname
    );
    if (!hostname) {
      process.stdout.write(` ${theme.warnTag()} ${isTr ? "Sunucu adresi bos olamaz." : "Hostname is required."}\n`);
      return null;
    }

    const user = await askLine(
      rl,
      ` ${theme.accent("[3/11]")} ${isTr ? "SSH Kullanici Adi (User)" : "SSH Username"}`,
      existing?.user || cfg.defaultUser
    );

    const portRaw = await askLine(
      rl,
      ` ${theme.accent("[4/11]")} ${isTr ? "SSH Port" : "SSH Port"}`,
      String(existing?.port || cfg.defaultPort)
    );
    const port = Number(portRaw) || 22;

    // Interactive SSH Key Selection
    process.stdout.write(
      `\n ${theme.muted(isTr ? "Mevcut SSH Anahtarlari (~/.ssh):" : "Discovered SSH Keys (~/.ssh):")}\n`
    );
    process.stdout.write(`   ${theme.white("[0]")} ${isTr ? "Anahtar Yok (Parola veya Varsayilan Agent)" : "None (Password or Default Agent)"}\n`);
    keys.forEach((k, idx) => {
      const permBadge = k.permissionsSecure ? theme.okTag() : theme.warnTag();
      process.stdout.write(
        `   ${theme.white(`[${idx + 1}]`)} ${theme.accent(k.name)} (${k.type}) ${permBadge} ${theme.muted(
          k.privateKeyPath
        )}\n`
      );
    });

    const keyPrompt = isTr
      ? "SSH Anahtari (Numara secin, dosya yolu yazin veya '-' ile temizleyin)"
      : "SSH Key (Select index, type path, or '-' to clear)";
    const keyInput = await askLine(rl, ` ${theme.accent("[5/11]")} ${keyPrompt}`, existing?.identityFile || "0");

    let identityFile: string | undefined;
    if (keyInput === "0" || keyInput === "-" || keyInput === "") {
      identityFile = undefined;
    } else if (/^\d+$/.test(keyInput)) {
      const idx = Number(keyInput) - 1;
      if (idx >= 0 && idx < keys.length) {
        identityFile = keys[idx].privateKeyPath;
      }
    } else {
      identityFile = keyInput;
    }

    const proxyJump = await askLine(
      rl,
      ` ${theme.accent("[6/11]")} ${isTr ? "ProxyJump / Bastion Sunucusu (opsiyonel)" : "ProxyJump / Bastion Host (optional)"}`,
      existing?.proxyJump || ""
    );

    const forwardsRaw = await askLine(
      rl,
      ` ${theme.accent("[7/11]")} ${
        isTr
          ? "Port Yonlendirme (orn: L:8080:localhost:80, R:9000:localhost:3000, D:1080)"
          : "Port Forwards (e.g. L:8080:localhost:80, R:9000:localhost:3000, D:1080)"
      }`,
      existing ? formatForwardsInput(existing.forwards) : ""
    );

    const group = await askLine(
      rl,
      ` ${theme.accent("[8/11]")} ${isTr ? "Grup / Ortam (PROD, STAGING, DEV)" : "Group / Environment (PROD, STAGING, DEV)"}`,
      existing?.group || "PROD"
    );

    const tagsRaw = await askLine(
      rl,
      ` ${theme.accent("[9/11]")} ${isTr ? "Etiketler (virgulle ayirin)" : "Tags (comma-separated)"}`,
      existing?.tags?.join(", ") || ""
    );

    const description = await askLine(
      rl,
      ` ${theme.accent("[10/11]")} ${isTr ? "Aciklama / Not" : "Description / Notes"}`,
      existing?.description || ""
    );

    const mcpRaw = await askLine(
      rl,
      ` ${theme.accent("[11/11]")} ${
        isTr ? "AI (MCP) bu sunucuda komut calistirabilsin mi? (yes/no)" : "Allow AI (MCP) remote command execution? (yes/no)"
      }`,
      existing?.allowMcpExec === false ? "no" : "yes"
    );

    let strictHostKeyChecking: StrictHostKeyMode | undefined = existing?.strictHostKeyChecking;

    const { profile } = upsertHost({
      alias,
      hostname,
      user,
      port,
      identityFile,
      proxyJump: proxyJump === "-" ? undefined : proxyJump || undefined,
      forwards: parseForwardSpecs(forwardsRaw),
      group: group || "DEFAULT",
      tags: tagsRaw === "-" ? [] : tagsRaw.split(",").map((s) => s.trim()).filter(Boolean),
      description: description === "-" ? undefined : description || undefined,
      strictHostKeyChecking,
      allowMcpExec: !["no", "n", "hayir", "false", "0"].includes(mcpRaw.toLowerCase())
    });

    process.stdout.write(
      `\n ${theme.okTag()} ${
        isTr ? "Sunucu profili kaydedildi" : "Host profile saved"
      }: ${theme.accentBold(profile.alias)} (${profile.user}@${profile.hostname}:${profile.port})\n`
    );
    return profile;
  } finally {
    rl.close();
  }
}

/**
 * Interactive wizard for generating a new SSH key pair via native ssh-keygen.
 */
export async function runKeyGenWizard(): Promise<SshKeyInfo | null> {
  const cfg = getConfig();
  const isTr = cfg.lang === "tr";

  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout
  });

  try {
    process.stdout.write("\n" + horizontalLine(72, "=") + "\n");
    process.stdout.write(
      ` ${theme.accentBold(
        isTr ? "YENI SSH ANAHTAR CIFTI URET (SSH-KEYGEN)" : "GENERATE NEW SSH KEY PAIR (SSH-KEYGEN)"
      )}\n`
    );
    process.stdout.write(horizontalLine(72, "=") + "\n");

    const name = await askLine(
      rl,
      ` ${theme.accent("[1/4]")} ${isTr ? "Anahtar Dosya Adi (~/.ssh/ altinda)" : "Key Filename (inside ~/.ssh/)"}`,
      "id_ed25519_mssh"
    );
    const typeRaw = await askLine(
      rl,
      ` ${theme.accent("[2/4]")} ${isTr ? "Algoritma (ed25519 / rsa / ecdsa)" : "Algorithm (ed25519 / rsa / ecdsa)"}`,
      "ed25519"
    );
    const comment = await askLine(
      rl,
      ` ${theme.accent("[3/4]")} ${isTr ? "Anahtar Yorumu (Comment)" : "Key Comment"}`,
      ""
    );
    const passphrase = await askLine(
      rl,
      ` ${theme.accent("[4/4]")} ${isTr ? "Parola (Passphrase - bos birakilabilir)" : "Passphrase (leave empty for none)"}`,
      ""
    );

    const keyType = ["ed25519", "rsa", "ecdsa"].includes(typeRaw.toLowerCase())
      ? (typeRaw.toLowerCase() as "ed25519" | "rsa" | "ecdsa")
      : "ed25519";

    const info = generateSshKey({
      name,
      type: keyType,
      comment: comment || undefined,
      passphrase,
      overwrite: false
    });

    process.stdout.write(
      `\n ${theme.okTag()} ${
        isTr ? "Anahtar uretildi ve izinleri kilitlendi" : "Key generated and permissions locked down"
      }: ${theme.accentBold(info.privateKeyPath)}\n`
    );
    return info;
  } catch (err) {
    process.stdout.write(`\n ${theme.errTag()} ${(err as Error).message}\n`);
    return null;
  } finally {
    rl.close();
  }
}
