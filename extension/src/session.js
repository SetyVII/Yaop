// Web session detection (via `yaop_web_session` cookie and open YAOP Web tabs) + login/capture
// bridge for the browser extension.
//
// When YAOP Web is open and signed in in the browser, the extension detects the non-secret
// `yaop_web_session` cookie (or tab bridge) and connects automatically ("Connected · @user").
// When not signed in, the extension popup lets the user sign in with username + password
// directly against a YAOP Web tab or configure a different context.

export const WEB_SESSION_COOKIE = "yaop_web_session";

function cookieOrigin(cookie) {
  if (!cookie || !cookie.domain) return "";
  const host = String(cookie.domain).replace(/^\./, "");
  const proto = cookie.secure ? "https" : "http";
  return `${proto}://${host}`;
}

/**
 * Pure detector: matches `yaop_web_session` cookies against open browser tabs.
 * Returns `{ connected, source, username, tabId, origin }`.
 */
export function detectWebSessionFromCookies(cookies = [], tabs = []) {
  const valid = (Array.isArray(cookies) ? cookies : []).filter(
    (c) => c && c.name === WEB_SESSION_COOKIE && typeof c.value === "string" && c.value.trim() !== "",
  );
  if (valid.length === 0) {
    return { connected: false, source: "none", username: "", tabId: null, origin: "" };
  }
  const primary = valid[0];
  let username = primary.value.trim();
  try {
    username = decodeURIComponent(username);
  } catch {
    /* keep raw */
  }
  const host = String(primary.domain || "").replace(/^\./, "").toLowerCase();
  const matchedTab = (Array.isArray(tabs) ? tabs : []).find((tab) => {
    if (!tab || typeof tab.url !== "string") return false;
    try {
      const u = new URL(tab.url);
      return u.hostname.toLowerCase() === host || (host && u.hostname.toLowerCase().endsWith(`.${host}`));
    } catch {
      return false;
    }
  });
  return {
    connected: true,
    source: "web",
    username,
    tabId: matchedTab && typeof matchedTab.id === "number" ? matchedTab.id : null,
    origin: matchedTab && matchedTab.url ? new URL(matchedTab.url).origin : cookieOrigin(primary),
  };
}

/** Sends a one-shot message into a YAOP Web tab via same-window postMessage and waits for reply. */
async function callWebTab(tabId, message, replyType, timeoutMs = 4000) {
  if (typeof chrome === "undefined" || !chrome.scripting || typeof tabId !== "number") {
    return { ok: false, error: "unavailable" };
  }
  const id = `ext-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
  try {
    const results = await chrome.scripting.executeScript({
      target: { tabId },
      func: (payload, expectedType, msgId, timeout) =>
        new Promise((resolve) => {
          const timer = setTimeout(() => {
            window.removeEventListener("message", onReply);
            resolve({ ok: false, error: "timeout" });
          }, timeout);
          function onReply(event) {
            if (event.source !== window) return;
            const data = event.data;
            if (!data || typeof data !== "object") return;
            if (data.type !== expectedType || data.id !== msgId) return;
            clearTimeout(timer);
            window.removeEventListener("message", onReply);
            resolve(data);
          }
          window.addEventListener("message", onReply);
          window.postMessage({ ...payload, id: msgId }, "*");
        }),
      args: [message, replyType, id, timeoutMs],
    });
    return (results && results[0] && results[0].result) || { ok: false, error: "no_reply" };
  } catch {
    return { ok: false, error: "script_failed" };
  }
}

export async function probeWebTab(tabId) {
  const res = await callWebTab(tabId, { type: "yaop-ext-ping" }, "yaop-ext-pong", 1200);
  if (!res || res.type !== "yaop-ext-pong") return null;
  return {
    signedIn: Boolean(res.signedIn),
    locked: Boolean(res.locked),
    username: typeof res.username === "string" ? res.username : "",
  };
}

export async function loginInWebTab(tabId, username, password) {
  const res = await callWebTab(
    tabId,
    { type: "yaop-ext-login", username, password },
    "yaop-ext-login-result",
    8000,
  );
  return {
    ok: Boolean(res && res.ok),
    username: typeof res?.username === "string" ? res.username : username.trim(),
    error: (res && res.error) || "login_failed",
  };
}

export async function deliverToWebTab(tabId, kind, payload) {
  const res = await callWebTab(
    tabId,
    { type: "yaop-ext-capture", kind, payload },
    "yaop-ext-capture-result",
    8000,
  );
  return {
    ok: Boolean(res && res.ok),
    objectId: res?.objectId || "",
    error: (res && res.error) || "save_failed",
  };
}

/**
 * Inspects browser cookies (`yaop_web_session`) and open tabs to detect an active or locked
 * YAOP Web session. Never throws if permissions or APIs are unavailable.
 */
export async function detectBrowserWebSession(configuredWebUrl = "") {
  let cookies = [];
  let tabs = [];
  try {
    if (typeof chrome !== "undefined" && chrome.cookies && chrome.cookies.getAll) {
      cookies = await chrome.cookies.getAll({ name: WEB_SESSION_COOKIE });
    }
  } catch {
    cookies = [];
  }
  try {
    if (typeof chrome !== "undefined" && chrome.tabs && chrome.tabs.query) {
      tabs = await chrome.tabs.query({});
    }
  } catch {
    tabs = [];
  }

  const fromCookie = detectWebSessionFromCookies(cookies, tabs);
  if (fromCookie.connected) {
    return { ...fromCookie, lockedTabId: null };
  }

  // No active cookie yet: see if a locked YAOP Web tab is open so the popup can sign into it.
  const candidates = tabs.filter((tab) => {
    if (!tab || typeof tab.id !== "number" || typeof tab.url !== "string") return false;
    if (!tab.url.startsWith("http://") && !tab.url.startsWith("https://")) return false;
    if (configuredWebUrl) {
      try {
        if (new URL(tab.url).origin === new URL(configuredWebUrl).origin) return true;
      } catch {
        /* ignore */
      }
    }
    return /yaop/i.test(tab.title || "") || /yaop/i.test(tab.url);
  });

  for (const tab of candidates) {
    const probed = await probeWebTab(tab.id);
    if (!probed) continue;
    if (probed.signedIn) {
      return {
        connected: true,
        source: "web",
        username: probed.username,
        tabId: tab.id,
        origin: new URL(tab.url).origin,
        lockedTabId: null,
      };
    }
    if (probed.locked) {
      return {
        connected: false,
        source: "web_locked",
        username: "",
        tabId: null,
        origin: new URL(tab.url).origin,
        lockedTabId: tab.id,
      };
    }
  }

  return { connected: false, source: "none", username: "", tabId: null, origin: "", lockedTabId: null };
}
