import {
  deliverOrQueue,
  fetchDesktopMeta,
  flushQueue,
  lookupWebLink,
  pingDesktop,
} from "./api.js";
import {
  clearQueue,
  getQueue,
  isCapturableUrl,
  loadConfig,
  removeQueueItem,
} from "./config.js";
import { extractPageData } from "./extractor.js";
import { t, translateDom } from "./i18n.js";
import { detectBrowserWebSession, loginInWebTab } from "./session.js";
import { fetchAndConvertToWebP } from "./webp.js";

const FALLBACK_CATEGORIES = [
  { id: "article", label: "Article" },
  { id: "blog_post", label: "Blog post" },
  { id: "video", label: "Video" },
  { id: "documentation", label: "Documentation" },
  { id: "repository", label: "Repository" },
  { id: "tutorial", label: "Tutorial" },
  { id: "tool", label: "Tool" },
  { id: "podcast", label: "Podcast" },
  { id: "social_post", label: "Social post" },
  { id: "forum_thread", label: "Forum thread" },
  { id: "product", label: "Product" },
  { id: "course", label: "Course" },
  { id: "other", label: "Other" },
];

const state = {
  cfg: null,
  tab: null,
  page: null,
  connected: false,
  webSession: null, // { connected, source, username, tabId, origin, lockedTabId }
  existing: false,
  coverWebP: null,  // { base64, dataUrl, width, height, originalBytes, webpBytes }
  coverUrl: "",
  wlTags: [],
  noteTags: [],
  moreOpen: false,
};

const $ = (id) => document.getElementById(id);

function formatDisplayUrl(rawUrl) {
  try {
    const u = new URL(rawUrl);
    const host = u.hostname.replace(/^www\./, "");
    const path = u.pathname === "/" ? "" : u.pathname.replace(/\/$/, "");
    return host + path;
  } catch {
    return rawUrl || "";
  }
}

function showToast(msg, kind = "ok") {
  const el = $("toast");
  el.textContent = msg;
  el.className = `toast ${kind}`;
  el.classList.remove("hidden");
}

function setStatus(kind, text) {
  const pill = $("status-pill");
  pill.className = `status-dot-btn status-${kind}`;
  pill.title = text;
  pill.setAttribute("aria-label", text);
}

function switchTab(tabName) {
  for (const btn of document.querySelectorAll(".tab")) {
    const active = btn.dataset.tab === tabName;
    btn.classList.toggle("active", active);
    btn.setAttribute("aria-selected", active ? "true" : "false");
  }
  for (const name of ["weblink", "images", "note", "queue"]) {
    $(`panel-${name}`).classList.toggle("hidden", name !== tabName);
  }
}

function updateMoreIndicator() {
  const hasExtra =
    state.existing ||
    state.wlTags.length > 0 ||
    Boolean($("wl-category").value) ||
    Boolean($("wl-note").value.trim()) ||
    $("wl-reviewed").checked;
  $("more-dot").classList.toggle("hidden", !hasExtra);
}

function setMoreOpen(open) {
  state.moreOpen = open;
  $("wl-more").classList.toggle("hidden", !open);
  $("btn-toggle-more").setAttribute("aria-expanded", open ? "true" : "false");
  $("btn-more-label").textContent = open ? t("btnLess", "Less") : t("btnMore", "More");
}

function renderTagChips(containerId, list) {
  const container = $(containerId);
  container.innerHTML = "";
  list.forEach((tag, idx) => {
    const chip = document.createElement("span");
    chip.className = "chip";
    chip.textContent = tag;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.textContent = "×";
    btn.addEventListener("click", () => {
      list.splice(idx, 1);
      renderTagChips(containerId, list);
      updateMoreIndicator();
    });
    chip.appendChild(btn);
    container.appendChild(chip);
  });
}

function wireTagInput(inputId, containerId, list) {
  const input = $(inputId);
  const addFromInput = () => {
    const raw = input.value.replace(/^#+/, "").trim();
    if (!raw) return;
    if (!list.some((x) => x.toLowerCase() === raw.toLowerCase())) {
      list.push(raw);
      renderTagChips(containerId, list);
      updateMoreIndicator();
    }
    input.value = "";
  };
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === ",") {
      e.preventDefault();
      addFromInput();
    } else if (e.key === "Backspace" && input.value === "" && list.length > 0) {
      list.pop();
      renderTagChips(containerId, list);
      updateMoreIndicator();
    }
  });
  input.addEventListener("blur", addFromInput);
}

function populateCategories(categories, selectedId = "") {
  const select = $("wl-category");
  select.innerHTML = "";
  const autoOpt = document.createElement("option");
  autoOpt.value = "";
  autoOpt.textContent = t("categoryAuto", "Auto-detect");
  select.appendChild(autoOpt);

  const list = categories && categories.length > 0 ? categories : FALLBACK_CATEGORIES;
  for (const c of list) {
    const opt = document.createElement("option");
    opt.value = c.id;
    opt.textContent = c.label || c.id;
    if (c.id === selectedId) opt.selected = true;
    select.appendChild(opt);
  }
}

function populateTagSuggestions(tags) {
  const dl = $("vault-tags-list");
  dl.innerHTML = "";
  for (const item of tags || []) {
    const opt = document.createElement("option");
    opt.value = item.name;
    dl.appendChild(opt);
  }
}

async function prepareCoverWebP(imageUrl) {
  state.coverUrl = imageUrl || "";
  state.coverWebP = null;

  const card = $("cover-card");
  const preview = $("cover-preview");
  const restore = $("btn-restore-cover");

  restore.classList.add("hidden");

  if (!imageUrl) {
    card.classList.add("hidden");
    return;
  }

  $("wl-include-cover").checked = true;
  preview.src = imageUrl;
  card.classList.remove("hidden");

  try {
    const converted = await fetchAndConvertToWebP(imageUrl, {
      maxSide: 0,
      quality: state.cfg.coverQuality,
      rejectTiny: true,
    });
    state.coverWebP = converted;
    preview.src = converted.dataUrl;
  } catch {
    state.coverWebP = null;
  }
}

function renderImagesTab(images) {
  const grid = $("images-grid");
  const empty = $("images-empty");
  const badge = $("images-count");
  grid.innerHTML = "";

  if (!images || images.length === 0) {
    empty.classList.remove("hidden");
    badge.classList.add("hidden");
    return;
  }

  empty.classList.add("hidden");
  badge.textContent = String(images.length);
  badge.classList.remove("hidden");

  for (const img of images) {
    const card = document.createElement("div");
    card.className = "img-card";

    const thumb = document.createElement("img");
    thumb.src = img.url;
    thumb.alt = img.alt || "";
    thumb.loading = "lazy";
    card.appendChild(thumb);

    const btns = document.createElement("div");
    btns.className = "img-card-btns";

    const btnSave = document.createElement("button");
    btnSave.type = "button";
    btnSave.className = "primary";
    btnSave.textContent = t("btnSave", "Save");
    btnSave.addEventListener("click", async () => {
      btnSave.disabled = true;
      try {
        const converted = await fetchAndConvertToWebP(img.url, {
          maxSide: state.cfg.imageMaxWidth,
          quality: state.cfg.imageQuality,
          rejectTiny: false,
        });
        const title = img.alt || (state.page && state.page.title) || "Web image";
        const res = await deliverOrQueue(
          "image",
          {
            image_base64: converted.base64,
            title,
            source_url: (state.page && state.page.url) || "",
            image_url: img.url,
            tags: state.wlTags,
            max_side: state.cfg.imageMaxWidth,
            quality: state.cfg.imageQuality,
            reviewed: false,
          },
          title
        );
        if (res.ok && res.queued) {
          showToast(t("queuedOk", "Desktop offline — added to queue"), "warn");
          await refreshQueueView();
        } else if (res.ok) {
          showToast(t("savedOk", "Saved to YAOP"), "ok");
        } else {
          showToast(`${t("saveError", "Could not save")}: ${res.error}`, "err");
        }
      } catch (err) {
        showToast(`${t("saveError", "Could not save")}: ${err.message || err}`, "err");
      } finally {
        btnSave.disabled = false;
      }
    });

    const btnCover = document.createElement("button");
    btnCover.type = "button";
    btnCover.textContent = t("btnCover", "Cover");
    btnCover.addEventListener("click", async () => {
      switchTab("weblink");
      await prepareCoverWebP(img.url);
    });

    btns.appendChild(btnSave);
    btns.appendChild(btnCover);
    card.appendChild(btns);
    grid.appendChild(card);
  }
}

async function refreshQueueView() {
  const queue = await getQueue();
  const tab = $("tab-queue");
  const badge = $("queue-count");
  const list = $("queue-list");
  const empty = $("queue-empty");

  if (queue.length > 0) {
    tab.classList.remove("hidden");
    badge.textContent = String(queue.length);
    badge.classList.remove("hidden");
    empty.classList.add("hidden");
  } else {
    tab.classList.add("hidden");
    badge.classList.add("hidden");
    empty.classList.remove("hidden");
    if (tab.classList.contains("active")) switchTab("weblink");
  }

  list.innerHTML = "";
  for (const item of queue) {
    const li = document.createElement("li");
    li.className = "queue-item";

    const info = document.createElement("div");
    info.className = "queue-info";
    const title = document.createElement("div");
    title.className = "queue-title";
    title.textContent = item.label || item.url || item.kind;
    const sub = document.createElement("div");
    sub.className = "queue-sub";
    sub.textContent = item.lastError ? `error: ${item.lastError}` : formatDisplayUrl(item.url) || item.createdAt;
    info.appendChild(title);
    info.appendChild(sub);
    li.appendChild(info);

    const rm = document.createElement("button");
    rm.type = "button";
    rm.className = "queue-rm";
    rm.title = t("btnRemove", "Remove");
    rm.textContent = "×";
    rm.addEventListener("click", async () => {
      await removeQueueItem(item.id);
      await refreshQueueView();
    });
    li.appendChild(rm);
    list.appendChild(li);
  }
}

async function init() {
  translateDom();
  state.cfg = await loadConfig();

  for (const btn of document.querySelectorAll(".tab")) {
    btn.addEventListener("click", () => switchTab(btn.dataset.tab));
  }
  $("btn-options").addEventListener("click", () => chrome.runtime.openOptionsPage());
  $("status-pill").addEventListener("click", () => chrome.runtime.openOptionsPage());
  $("btn-toggle-more").addEventListener("click", () => setMoreOpen(!state.moreOpen));

  $("btn-omit-cover").addEventListener("click", () => {
    $("wl-include-cover").checked = false;
    $("cover-card").classList.add("hidden");
    if (state.coverUrl) $("btn-restore-cover").classList.remove("hidden");
  });
  $("btn-restore-cover").addEventListener("click", () => {
    $("wl-include-cover").checked = true;
    $("btn-restore-cover").classList.add("hidden");
    if (state.coverUrl) $("cover-card").classList.remove("hidden");
  });

  $("wl-title").addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      $("btn-save-weblink").click();
    }
  });

  $("wl-category").addEventListener("change", updateMoreIndicator);
  $("wl-note").addEventListener("input", updateMoreIndicator);
  $("wl-reviewed").addEventListener("change", updateMoreIndicator);

  wireTagInput("wl-tag-input", "wl-tag-chips", state.wlTags);
  wireTagInput("note-tag-input", "note-tag-chips", state.noteTags);
  populateCategories(FALLBACK_CATEGORIES);

  // Extract current tab metadata
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  state.tab = tab || null;

  const capturable = tab && isCapturableUrl(tab.url);
  if (!capturable) {
    $("unsupported-banner").classList.remove("hidden");
    $("btn-save-weblink").disabled = true;
    $("cover-card").classList.add("hidden");
  } else {
    let extracted = {
      url: tab.url,
      title: tab.title || "",
      description: "",
      siteName: "",
      ogType: "",
      coverUrl: "",
      faviconUrl: tab.favIconUrl || "",
      selection: "",
      images: [],
    };
    try {
      const res = await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        func: extractPageData,
      });
      if (res && res[0] && res[0].result) {
        extracted = { ...extracted, ...res[0].result };
      }
    } catch {
      // keep fallback
    }
    state.page = extracted;

    $("wl-title").value = extracted.title || "";
    $("wl-url-display").textContent = formatDisplayUrl(extracted.url);
    $("wl-url-display").title = extracted.url;
    if (extracted.faviconUrl) {
      const fav = $("wl-favicon");
      fav.src = extracted.faviconUrl;
      fav.classList.remove("hidden");
      fav.addEventListener("error", () => fav.classList.add("hidden"), { once: true });
    }
    $("wl-desc").value = extracted.description || "";
    if (extracted.selection) {
      $("wl-highlight-wrap").classList.remove("hidden");
      $("wl-highlight").value = extracted.selection;
      $("note-body").value = extracted.selection;
    }
    $("note-title").value = extracted.title || "";

    renderImagesTab(extracted.images);
    prepareCoverWebP(extracted.coverUrl);
  }

  await refreshQueueView();

  // 1. Check for an active YAOP Web session in browser cookies / open tabs first.
  const webSession = await detectBrowserWebSession(state.cfg.webUrl);
  state.webSession = webSession;

  if (webSession.connected) {
    state.connected = true;
    const label = webSession.username
      ? `${t("statusConnectedWeb", "Connected (Web)")} · @${webSession.username}`
      : t("statusConnectedWeb", "Connected (Web)");
    setStatus("ok", label);
    $("login-box").classList.add("hidden");
  } else if (state.cfg.token) {
    // 2. Check local YAOP Desktop connection + load live tags/categories + lookup URL
    const ping = await pingDesktop(state.cfg);
    if (ping.reachable && ping.authenticated) {
      state.connected = true;
      setStatus("ok", t("statusConnected", "Connected"));
      $("login-box").classList.add("hidden");

      flushQueue().then((r) => {
        if (r && r.sent > 0) refreshQueueView();
      });

      const [metaRes, lookupRes] = await Promise.all([
        fetchDesktopMeta(state.cfg),
        capturable && state.page ? lookupWebLink(state.cfg, state.page.url) : Promise.resolve(null),
      ]);
      if (metaRes && metaRes.data && metaRes.data.ok) {
        populateTagSuggestions(metaRes.data.tags);
        populateCategories(metaRes.data.categories, $("wl-category").value);
      }
      if (lookupRes && lookupRes.data && lookupRes.data.found) {
        state.existing = true;
        $("btn-save-weblink").textContent = t("btnUpdate", "Update");
        if (lookupRes.data.category) $("wl-category").value = lookupRes.data.category;
        if (Array.isArray(lookupRes.data.tags)) {
          for (const tg of lookupRes.data.tags) {
            if (!state.wlTags.includes(tg)) state.wlTags.push(tg);
          }
          renderTagChips("wl-tag-chips", state.wlTags);
        }
        $("wl-reviewed").checked = Boolean(lookupRes.data.reviewed);
        updateMoreIndicator();
      }
    } else if (ping.reachable && !ping.authenticated) {
      setStatus("err", t("statusAuthError", "Invalid token · check Settings"));
      $("login-box").classList.remove("hidden");
    } else {
      setStatus("warn", t("statusOffline", "Desktop offline · will queue"));
    }
  } else {
    setStatus("warn", t("statusSignIn", "Sign in required"));
    $("login-box").classList.remove("hidden");
  }

  // Inline sign-in handler for YAOP Web tab (when locked or not signed in)
  $("btn-ext-settings").addEventListener("click", () => chrome.runtime.openOptionsPage());
  $("login-box").addEventListener("submit", async (event) => {
    event.preventDefault();
    const user = $("ext-username").value.trim();
    const pass = $("ext-password").value;
    const errEl = $("login-error");
    errEl.classList.add("hidden");
    if (!user || !pass) return;

    const btn = $("btn-ext-login");
    btn.disabled = true;
    try {
      const current = await detectBrowserWebSession(state.cfg.webUrl);
      const targetTab = current.lockedTabId ?? current.tabId;
      if (typeof targetTab === "number") {
        const res = await loginInWebTab(targetTab, user, pass);
        if (res.ok) {
          state.webSession = { ...current, connected: true, source: "web", username: res.username, tabId: targetTab };
          state.connected = true;
          setStatus("ok", `${t("statusConnectedWeb", "Connected (Web)")} · @${res.username}`);
          $("login-box").classList.add("hidden");
          $("ext-password").value = "";
          showToast(t("loginOk", "Signed in to YAOP"), "ok");
          return;
        }
        errEl.textContent = t("loginInvalid", "Incorrect username or password.");
        errEl.classList.remove("hidden");
      } else {
        errEl.textContent = t("loginNeedTab", "Open YAOP Web in a tab or configure Desktop in Settings.");
        errEl.classList.remove("hidden");
      }
    } finally {
      btn.disabled = false;
    }
  });

  // Save WebLink handler
  $("btn-save-weblink").addEventListener("click", async () => {
    if (!state.page || !isCapturableUrl(state.page.url)) return;
    if (!state.cfg.token && !(state.webSession && state.webSession.connected)) {
      $("login-box").classList.remove("hidden");
      return;
    }
    const btn = $("btn-save-weblink");
    btn.disabled = true;

    const includeCover = $("wl-include-cover").checked;
    const payload = {
      url: state.page.url,
      title: $("wl-title").value.trim() || state.page.title,
      description: $("wl-desc").value.trim(),
      site_name: state.page.siteName || "",
      og_type: state.page.ogType || "",
      category: $("wl-category").value,
      tags: [...state.wlTags],
      highlight: $("wl-highlight").value.trim(),
      note: $("wl-note").value.trim(),
      reviewed: $("wl-reviewed").checked,
      thumbnail_url: includeCover ? state.coverUrl : "",
      favicon_url: state.page.faviconUrl || "",
      cover_base64: includeCover && state.coverWebP ? state.coverWebP.base64 : "",
    };

    const res = await deliverOrQueue("web", payload, payload.title || payload.url);
    btn.disabled = false;
    if (res.ok && res.queued) {
      showToast(t("queuedOk", "Desktop offline — added to queue"), "warn");
      await refreshQueueView();
    } else if (res.ok) {
      const msg =
        res.data && res.data.existing
          ? t("updatedOk", "Updated in YAOP")
          : t("savedOk", "Saved to YAOP");
      showToast(msg, "ok");
      if (state.cfg.autoClose) {
        setTimeout(() => window.close(), 700);
      }
    } else {
      showToast(`${t("saveError", "Could not save")}: ${res.error}`, "err");
    }
  });

  // Save Note handler
  $("btn-save-note").addEventListener("click", async () => {
    if (!state.cfg.token && !(state.webSession && state.webSession.connected)) {
      $("login-box").classList.remove("hidden");
      return;
    }
    const title = $("note-title").value.trim();
    const text = $("note-body").value.trim();
    if (!title && !text) return;

    const btn = $("btn-save-note");
    btn.disabled = true;
    const payload = {
      title,
      text,
      source_url:
        $("note-include-url").checked && state.page && isCapturableUrl(state.page.url)
          ? state.page.url
          : "",
      tags: [...state.noteTags],
      reviewed: false,
    };
    const res = await deliverOrQueue("note", payload, title || text.slice(0, 60));
    btn.disabled = false;
    if (res.ok && res.queued) {
      showToast(t("queuedOk", "Desktop offline — added to queue"), "warn");
      await refreshQueueView();
    } else if (res.ok) {
      showToast(t("savedOk", "Saved to YAOP"), "ok");
      if (state.cfg.autoClose) {
        setTimeout(() => window.close(), 700);
      }
    } else {
      showToast(`${t("saveError", "Could not save")}: ${res.error}`, "err");
    }
  });

  // Queue buttons
  $("btn-flush-queue").addEventListener("click", async () => {
    const r = await flushQueue();
    await refreshQueueView();
    if (r.sent > 0) showToast(`${t("savedOk", "Saved to YAOP")} (${r.sent})`, "ok");
    else if (r.error) showToast(r.error, "warn");
  });

  $("btn-clear-queue").addEventListener("click", async () => {
    await clearQueue();
    await refreshQueueView();
  });
}

init();
