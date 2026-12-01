import fs from "node:fs";

export const DOCKER_UPDATE_EXIT_CODE = 75;
export const DOCKER_IMAGE_DEFAULT = "mssh:latest";
export const DOCKER_BUILD_CONTEXT_URL = "https://github.com/djtvyutube/Mssh.git#main";

let cachedDocker: boolean | undefined;

export function resetRuntimeCacheForTests(): void {
  cachedDocker = undefined;
}

export function isDocker(): boolean {
  if (cachedDocker !== undefined) return cachedDocker;
  if (process.env.MSSH_DOCKER === "1") {
    cachedDocker = true;
    return cachedDocker;
  }
  if (process.env.MSSH_DOCKER === "0") {
    cachedDocker = false;
    return cachedDocker;
  }
  try {
    if (fs.existsSync("/.dockerenv") || fs.existsSync("/run/.containerenv")) {
      cachedDocker = true;
      return cachedDocker;
    }
    const cgroup = fs.readFileSync("/proc/1/cgroup", "utf8");
    cachedDocker = /docker|containerd|kubepods|podman/i.test(cgroup);
  } catch {
    cachedDocker = false;
  }
  return cachedDocker;
}

export function isDockerWrapperActive(): boolean {
  return isDocker() && process.env.MSSH_DOCKER_WRAPPER === "1";
}

export function getDockerImageName(): string {
  const custom = (process.env.MSSH_DOCKER_IMAGE || "").trim();
  return custom || DOCKER_IMAGE_DEFAULT;
}

export function getDockerUpdateCommand(): string {
  return `docker build --no-cache -t ${getDockerImageName()} ${DOCKER_BUILD_CONTEXT_URL}`;
}

export function dockerUpdateHelp(isTr: boolean): string {
  const cmd = getDockerUpdateCommand();
  if (isDockerWrapperActive()) {
    return isTr
      ? `Guncelleme icin ana makinede 'mssh update' calistirin (veya: ${cmd}).`
      : `Run 'mssh update' on the host to update the Docker image (or: ${cmd}).`;
  }
  return isTr
    ? `Docker container icinde dogrudan guncelleme yapilamaz. Ana makinede su komutu calistirin: ${cmd}`
    : `Cannot self-update inside a raw Docker container. Run on the host: ${cmd}`;
}
