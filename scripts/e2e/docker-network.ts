import { readFile } from "node:fs/promises";
import { networkInterfaces } from "node:os";
import { setTimeout as delay } from "node:timers/promises";

// A Linux runner shares its network namespace with Chromium. A Docker
// bridge or veth can acquire an address after the container is running.
// Chromium coalesces Linux address changes for two seconds. A script fetch
// during that window can fail with ERR_NETWORK_CHANGED on loopback.
// https://chromium.googlesource.com/chromium/src/+/refs/heads/main/net/base/network_change_notifier_linux.cc#194
async function addressState() {
  // Include IPv6 address flags. A tentative address can become usable
  // without changing the address returned by networkInterfaces().
  const ipv6 = await readFile("/proc/net/if_inet6", "utf8").catch(
    (error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return "";
      throw error;
    },
  );
  return JSON.stringify([networkInterfaces(), ipv6]);
}

// Only at Docker start boundaries. Never repeat or intercept a page load,
// application request or assertion. Keep all interface data out of CI logs.
export async function waitForDockerNetwork(
  sample = addressState,
  now = () => performance.now(),
  pause: (ms: number) => Promise<void> = delay,
) {
  if (process.platform !== "linux") return;
  const start = now();
  let previous: string | undefined;
  let changed = start;
  while (true) {
    const current = await sample();
    const at = now();
    if (at - start >= 15_000)
      throw new Error("Docker network did not stabilize before browser use");
    if (previous !== current) {
      previous = current;
      changed = at;
    } else if (at - changed >= 2_500) return;
    await pause(100);
  }
}
