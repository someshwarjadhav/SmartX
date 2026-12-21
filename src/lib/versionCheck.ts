declare const __BUILD_ID__: string;

const CURRENT = typeof __BUILD_ID__ === "undefined" ? "dev" : __BUILD_ID__;
const CHECK_EVERY_MS = 5 * 60 * 1000;
let updatePending = false;


const isLoginScreen = (): boolean => /^#\/(login|register)/.test(window.location.hash);

async function checkForUpdate(): Promise<void> {
  if (CURRENT === "dev") return;
  try {
    const res = await fetch(
      `${import.meta.env.BASE_URL}version.json?t=${Date.now()}`,
      { cache: "no-store" },
    );
    if (!res.ok) return;
    const { buildId } = (await res.json()) as { buildId?: string };
    if (buildId && buildId !== CURRENT) updatePending = true;
  } catch {
    
  }
}

function reloadFresh(): void {
 
  const last = Number(sessionStorage.getItem("smartx:reloadAt") || 0);
  if (Date.now() - last < 30_000) return;
  sessionStorage.setItem("smartx:reloadAt", String(Date.now()));
  window.location.reload();
}


function reloadIfSafe(): void {
  if (updatePending && isLoginScreen()) reloadFresh();
}

export function startVersionCheck(): void {
  if (CURRENT === "dev") return;
  void checkForUpdate();
  setInterval(() => {
    if (!document.hidden) void checkForUpdate();
  }, CHECK_EVERY_MS);

 
  document.addEventListener("visibilitychange", async () => {
    if (document.hidden) return;
    await checkForUpdate();
    reloadIfSafe();
  });
  window.addEventListener("hashchange", reloadIfSafe);

 
  window.addEventListener("vite:preloadError", () => {
    updatePending = true;
    reloadIfSafe();
  });
}