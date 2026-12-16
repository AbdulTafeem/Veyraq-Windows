const PALETTE = [
  "#5C1D28", // Deep Archival Burgundy
  "#1B2D45", // Midnight Prussian Navy
  "#9E4731", // Warm Terracotta Clay
  "#1F3B30", // Deep Botanical Forest
  "#B58938", // Burnished Brass Ochre
  "#274E59", // Nordic Slate Teal
  "#46263C", // Velvet Plum Aubergine
  "#4D614B", // Muted Sage Olive
  "#7E3B26", // Burnt Umber Sienna
  "#243E63", // Cobalt Archival Ink
  "#C7B69B", // Warm Travertine Sand
  "#1E2025"  // Obsidian Collector Edition
];

const DEMO_TRACKS = [];

function postToHost(payload) {
  if (window.chrome && window.chrome.webview) {
    window.chrome.webview.postMessage(payload);
  }
}

function isLightColor(hex) {
  const c = (hex || "#17181c").replace("#", "");
  if (c.length < 6) return false;
  const r = parseInt(c.slice(0, 2), 16);
  const g = parseInt(c.slice(2, 4), 16);
  const b = parseInt(c.slice(4, 6), 16);
  return (0.299 * r + 0.587 * g + 0.114 * b) > 152;
}

function hexToRgbTriplet(hex) {
  const c = (hex || "#17181c").replace("#", "");
  if (c.length < 6) return "23, 24, 28";
  const r = parseInt(c.slice(0, 2), 16);
  const g = parseInt(c.slice(2, 4), 16);
  const b = parseInt(c.slice(4, 6), 16);
  return `${r}, ${g}, ${b}`;
}

function softAmbientTriplet(hex) {
  const c = (hex || "#f5f4f8").replace("#", "");
  if (c.length < 6) return "245, 244, 248";
  const r = Math.round(235 * 0.56 + parseInt(c.slice(0, 2), 16) * 0.44);
  const g = Math.round(235 * 0.56 + parseInt(c.slice(2, 4), 16) * 0.44);
  const b = Math.round(240 * 0.56 + parseInt(c.slice(4, 6), 16) * 0.44);
  return `${r}, ${g}, ${b}`;
}

function boostMutedTriplet(triplet) {
  const parts = triplet.split(",").map((n) => Number(n.trim()) || 0);
  if (parts.length !== 3) return triplet;
  let [r, g, b] = parts;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  if (max - min < 36) {
    // Give near-grey covers a subtle warm-indigo gallery tint so the room wall always feels alive
    r = Math.min(255, Math.round(r * 0.94 + 28));
    g = Math.min(255, Math.round(g * 0.96 + 22));
    b = Math.min(255, Math.round(b * 1.04 + 38));
  }
  return `${r}, ${g}, ${b}`;
}

function applyExactPalette(accentHex, ambientHex) {
  const accentRgb = boostMutedTriplet(hexToRgbTriplet(accentHex));
  const ambientRgb = boostMutedTriplet(hexToRgbTriplet(ambientHex));
  document.documentElement.style.setProperty("--accent", accentHex);
  document.documentElement.style.setProperty("--accent-rgb", accentRgb);
  document.documentElement.style.setProperty("--ambient-rgb", ambientRgb);
  document.body.classList.add("has-active-track");
}

function applyAccentColor(hex) {
  document.documentElement.style.setProperty("--accent", hex);
  document.documentElement.style.setProperty("--accent-rgb", hexToRgbTriplet(hex));
  document.documentElement.style.setProperty("--ambient-rgb", softAmbientTriplet(hex));
  document.body.classList.add("has-active-track");
}

function resetAmbientColor() {
  document.documentElement.style.setProperty("--accent", "#17181c");
  document.documentElement.style.setProperty("--accent-rgb", "23, 24, 28");
  document.documentElement.style.setProperty("--ambient-rgb", "247, 246, 244");
  document.body.classList.remove("has-active-track");
}

function formatEditorialTitle(rawTitle, rawAlbum) {
  const clean = (rawTitle || "").trim();
  const match = clean.match(/^(.+?)\s*[\(\[](?:from|feat\.?|ft\.?|official|lyrical|full\s+song|video|audio)[^\)\]]*[\)\]]\s*$/i);
  if (match && match[1].trim().length >= 2) {
    const main = match[1].trim();
    const extra = clean.slice(main.length).trim().replace(/^[\(\[]|[\)\]]$/g, "");
    return { headline: main, subtitlePrefix: extra };
  }
  return { headline: clean, subtitlePrefix: rawAlbum && rawAlbum !== clean ? rawAlbum : "" };
}

function formatTime(sec) {
  const s = Math.max(0, Math.floor(sec || 0));
  const m = Math.floor(s / 60);
  const rem = String(s % 60).padStart(2, "0");
  return `${m}:${rem}`;
}

function deduplicateTracks(rawTracks) {
  const seenTrackIds = new Set();
  const seenAlbumTitle = new Set();
  const unique = [];

  for (const t of rawTracks || []) {
    if (!t) continue;
    const id = String(t.id || "").trim().toLowerCase();
    const albumId = String(t.albumId || "").trim().toLowerCase();
    const title = String(t.title || "").trim().toLowerCase();
    const albumTitleKey = `${albumId}|${title}`;

    if (id) {
      if (seenTrackIds.has(id)) continue;
      if (albumId && title && seenAlbumTitle.has(albumTitleKey)) continue;
      seenTrackIds.add(id);
      if (albumId && title) seenAlbumTitle.add(albumTitleKey);
    } else {
      if (!title || seenAlbumTitle.has(albumTitleKey)) continue;
      seenAlbumTitle.add(albumTitleKey);
    }

    unique.push(t);
    if (unique.length >= 44) break;
  }

  return unique;
}

let shelfRecords = [];
let featuredRecords = [];
let focusedIndex = 0;
let pulledRecord = null;
let isPlaying = false;
let currentDuration = 0;
let spineButtons = [];
let lyricsData = { trackId: "", isSynced: false, offset: 0, lines: [] };
let activeLyricIdx = -1;
let lyricsOpen = true;
let libraryState = { likedCount: 0, liked: [], recent: [] };
let queueState = { count: 0, items: [], currentIndex: null };
let activeDrawer = null;

const statusBannerEl = document.getElementById("status-banner");
let statusTimeout = null;
function showStatus(text, persist = false) {
  statusBannerEl.textContent = text;
  statusBannerEl.classList.add("visible");
  clearTimeout(statusTimeout);
  if (!persist) {
    statusTimeout = setTimeout(() => statusBannerEl.classList.remove("visible"), 3200);
  }
}
function hideStatus() {
  clearTimeout(statusTimeout);
  statusBannerEl.classList.remove("visible");
}

const viewportEl = document.getElementById("viewport");
const canvasEl = document.getElementById("canvas");
function layoutScene() {
  const vw = viewportEl.clientWidth || window.innerWidth;
  const vh = viewportEl.clientHeight || window.innerHeight;
  const scaleX = vw / 1600;
  const scaleY = vh / 893;
  // Full-bleed cover on widescreen/fullscreen (prevents right hairline); full contain on half/narrow windows (prevents left/right crop)
  const scale = scaleX >= scaleY * 0.92 ? Math.max(scaleX, scaleY) : Math.min(scaleX, scaleY);
  const leftPx = Math.round((vw - 1600 * scale) / 2);
  const topPx = Math.round((vh - 893 * scale) / 2);
  canvasEl.style.zoom = String(scale);
  canvasEl.style.setProperty("left", `${leftPx}px`, "important");
  canvasEl.style.setProperty("top", `${topPx}px`, "important");
}
window.addEventListener("resize", layoutScene);
layoutScene();

function refreshClock() {
  const now = new Date();
  document.getElementById("hud-time").textContent =
    String(now.getHours()).padStart(2, "0") + ":" + String(now.getMinutes()).padStart(2, "0");
  const wd = now.toLocaleDateString("en-GB", { weekday: "long" });
  const mo = now.toLocaleDateString("en-GB", { month: "long" });
  document.getElementById("hud-date").textContent = `${wd} ${now.getDate()} ${mo}`;
}
refreshClock();
setInterval(refreshClock, 15000);

const coverTrackEl = document.getElementById("cover-track");
const focusCaptionEl = document.getElementById("focus-caption");
const shelfLedgeEl = document.getElementById("shelf-ledge");
const lyricsPanelEl = document.getElementById("right-wall-lyrics");
const lyricsScrollEl = document.getElementById("lyrics-scroll");
const lyricsModeTagEl = document.getElementById("lyrics-mode-tag");
const drawerPanelEl = document.getElementById("drawer-panel");
const drawerTitleEl = document.getElementById("drawer-title");
const drawerListEl = document.getElementById("drawer-list");

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}



function buildCollection(rawTracks) {
  const hasReal = Array.isArray(rawTracks) && rawTracks.length > 0;
  const base = hasReal ? deduplicateTracks(rawTracks) : DEMO_TRACKS;
  const items = [];
  for (let i = 0; i < base.length; i++) {
    const src = base[i];
    const colour = src.colour || PALETTE[i % PALETTE.length];
    items.push({
      ...src,
      shelfIndex: i,
      featuredIndex: i < 12 ? i : -1,
      colour,
      height: 101 + ((i * 7 + 3) % 11),
      tilt: (((i * 19) % 17) - 8) * 0.1
    });
  }
  shelfRecords = items;
  featuredRecords = items.slice(0, Math.min(12, items.length));

  const shelfCountEl = document.getElementById("lwp-shelf-count");
  if (shelfCountEl) {
    shelfCountEl.textContent = hasReal ? String(items.length) : "0";
  }

  renderCoverRow();
  renderShelfSpines();
}

let dragStartX = 0;
let wasDragged = false;

const prefetchedUrls = new Set();
function prefetchImageUrl(url) {
  if (!url || prefetchedUrls.has(url)) return;
  prefetchedUrls.add(url);
  const img = new Image();
  img.decoding = "async";
  img.src = url;
}

function renderCoverRow() {
  coverTrackEl.innerHTML = "";
  if (featuredRecords.length === 0) {
    focusCaptionEl.innerHTML = "";
    return;
  }
  focusedIndex = Math.max(0, Math.min(focusedIndex, featuredRecords.length - 1));

  featuredRecords.forEach((rec, idx) => {
    const card = document.createElement("div");
    card.className = "cover-item" + (idx === focusedIndex ? " focused" : "");
    card.style.backgroundColor = rec.colour;

    const img = document.createElement("img");
    img.crossOrigin = "anonymous";
    img.decoding = "async";
    img.src = rec.thumbUrl || rec.coverUrl || "assets/cover-0.webp";
    img.alt = `${rec.title} by ${rec.artist}`;
    img.draggable = false;

    const applySpineTone = () => {
      const realHex = (typeof extractCoverDominantHex === "function") ? extractCoverDominantHex(img, rec.colour) : rec.colour;
      rec.colour = realHex;
      card.style.backgroundColor = realHex;
      if (spineButtons[rec.shelfIndex]) {
        spineButtons[rec.shelfIndex].style.backgroundColor = realHex;
        spineButtons[rec.shelfIndex].style.color = isLightColor(realHex) ? "#17181c" : "#f6f3ec";
      }
    };
    if (img.complete && img.naturalWidth > 0) applySpineTone();
    else img.addEventListener("load", applySpineTone, { once: true });

    card.appendChild(img);

    card.addEventListener("click", (e) => {
      if (wasDragged) return;
      e.stopPropagation();
      setFocusCover(idx);
      pullRecord(rec, true);
    });
    coverTrackEl.appendChild(card);
  });

  setFocusCover(focusedIndex);

  for (let i = Math.max(0, focusedIndex - 3); i < Math.min(featuredRecords.length, focusedIndex + 8); i++) {
    const r = featuredRecords[i];
    if (r) {
      prefetchImageUrl(r.thumbUrl || r.coverUrl);
      if (Math.abs(i - focusedIndex) <= 1) prefetchImageUrl(r.coverUrl);
    }
  }
}

function setFocusCover(idx) {
  if (featuredRecords.length === 0) return;
  focusedIndex = Math.max(0, Math.min(featuredRecords.length - 1, idx));
  coverTrackEl.querySelectorAll(".cover-item").forEach((el, i) => {
    el.classList.toggle("focused", i === focusedIndex);
  });
  const offsetX = Math.round((1025 / 2) - (focusedIndex * 129 + 60));
  coverTrackEl.style.transform = `translate3d(${offsetX}px, 0, 0)`;

  const cur = featuredRecords[focusedIndex];
  focusCaptionEl.innerHTML =
    `<div class="cap-artist">${escapeHtml(cur.artist)}</div>` +
    `<div class="cap-title">${escapeHtml(cur.title)} <span class="cap-year">${escapeHtml(cur.year || "")}</span></div>`;
}

function renderShelfSpines() {
  shelfLedgeEl.innerHTML = "";
  spineButtons = [];
  shelfRecords.forEach((rec) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "spine";
    btn.style.height = `${rec.height}px`;
    btn.style.backgroundColor = rec.colour;
    btn.style.color = isLightColor(rec.colour) ? "#17181c" : "#f6f3ec";
    btn.style.transform = `translate3d(0, 0, 0) rotate(${rec.tilt}deg)`;
    btn.setAttribute("aria-label", `${rec.title} by ${rec.artist}`);
    btn.innerHTML =
      `<div class="spine-tooltip"><div class="tt-title">${escapeHtml(rec.title)}</div><div class="tt-artist">${escapeHtml(rec.artist)}</div></div>` +
      `<div class="spine-text"><span class="spine-title">${escapeHtml(rec.title)}</span><span class="spine-artist">${escapeHtml(rec.artist)}</span></div>` +
      `<span class="spine-glyph" aria-hidden="true"></span>`;

    btn.addEventListener("click", () => {
      if (pulledRecord && pulledRecord.shelfIndex === rec.shelfIndex) {
        putRecordBack();
      } else {
        pullRecord(rec, true);
      }
    });
    shelfLedgeEl.appendChild(btn);
    spineButtons.push(btn);
  });
}

const coverStageEl = document.getElementById("cover-row-stage");
let dragging = false;
let wheelLock = false;

coverStageEl.addEventListener("pointerdown", (e) => {
  if (pulledRecord) return;
  dragging = true;
  wasDragged = false;
  dragStartX = e.clientX;
  coverTrackEl.classList.add("dragging");
});

window.addEventListener("pointermove", (e) => {
  if (!dragging) return;
  if (Math.abs(e.clientX - dragStartX) > 8) {
    wasDragged = true;
  }
});

window.addEventListener("pointerup", (e) => {
  if (!dragging) return;
  dragging = false;
  coverTrackEl.classList.remove("dragging");
  const dx = e.clientX - dragStartX;
  if (wasDragged && Math.abs(dx) > 36) {
    const steps = Math.round(-dx / 129) || (dx < 0 ? 1 : -1);
    setFocusCover(focusedIndex + steps);
  }
  setTimeout(() => { wasDragged = false; }, 0);
});

coverStageEl.addEventListener("wheel", (e) => {
  if (pulledRecord) return;
  e.preventDefault();
  if (wheelLock) return;
  const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
  if (Math.abs(delta) > 8) {
    wheelLock = true;
    setFocusCover(focusedIndex + (delta > 0 ? 1 : -1));
    setTimeout(() => { wheelLock = false; }, 260);
  }
}, { passive: false });

const btnWall = document.getElementById("btn-wall");
const btnShelf = document.getElementById("btn-shelf");
const btnLibrary = document.getElementById("btn-library");
const btnQueue = document.getElementById("btn-queue");
const btnLyrics = document.getElementById("btn-lyrics");
const btnLike = document.getElementById("btn-like");
const shelfHintEl = document.getElementById("shelf-hint");
const activeSleeveEl = document.getElementById("active-sleeve");
const vinylDiscEl = document.getElementById("vinyl-disc");
const tonearmEl = document.getElementById("tonearm");
const titleBlockEl = document.getElementById("title-block");
const playerCardEl = document.getElementById("player-card");

let timers = [];
function clearTimers() { timers.forEach(clearTimeout); timers = []; }

let lyricScrollTarget = 0;
let lyricScrollCurrent = 0;
let lyricScrollVelocity = 0;
let lyricSpringRaf = 0;
let lyricUserBrowsing = false;
let lyricBrowseTimer = null;
let lyricLastPos = 0;
let lyricLastTickPerf = 0;
let lyricSweepRaf = 0;

function markLyricUserBrowsing() {
  lyricUserBrowsing = true;
  lyricsScrollEl.classList.add("user-browsing");
  clearTimeout(lyricBrowseTimer);
  lyricBrowseTimer = setTimeout(() => {
    lyricUserBrowsing = false;
    lyricsScrollEl.classList.remove("user-browsing");
    if (activeLyricIdx >= 0) {
      scrollLyricToIndex(activeLyricIdx, true);
    }
  }, 2400);
}

lyricsScrollEl.addEventListener("wheel", markLyricUserBrowsing, { passive: true });
lyricsScrollEl.addEventListener("pointerdown", markLyricUserBrowsing, { passive: true });

function startLyricSpringScroll() {
  if (lyricSpringRaf) return;
  let lastFrame = performance.now();

  function step(now) {
    const dt = Math.min(0.032, Math.max(0.004, (now - lastFrame) / 1000));
    lastFrame = now;

    if (lyricUserBrowsing) {
      lyricScrollCurrent = lyricsScrollEl.scrollTop;
      lyricScrollTarget = lyricScrollCurrent;
      lyricScrollVelocity = 0;
      lyricSpringRaf = 0;
      return;
    }

    // Velvet Apple Pro-Motion spring (critically damped, zero overshoot)
    const displacement = lyricScrollTarget - lyricScrollCurrent;
    const springForce = displacement * 92;
    const dampingForce = lyricScrollVelocity * 19.2;
    lyricScrollVelocity += (springForce - dampingForce) * dt;
    lyricScrollCurrent += lyricScrollVelocity * dt;
    lyricsScrollEl.scrollTop = lyricScrollCurrent;

    if (Math.abs(displacement) < 0.25 && Math.abs(lyricScrollVelocity) < 0.8) {
      lyricsScrollEl.scrollTop = lyricScrollTarget;
      lyricScrollCurrent = lyricScrollTarget;
      lyricScrollVelocity = 0;
      lyricSpringRaf = 0;
      return;
    }

    lyricSpringRaf = requestAnimationFrame(step);
  }

  lyricSpringRaf = requestAnimationFrame(step);
}

function scrollLyricToIndex(idx, instant = false) {
  const nodes = lyricsScrollEl.querySelectorAll(".lyric-line");
  const target = nodes[idx];
  if (!target) return;
  const maxScroll = Math.max(0, lyricsScrollEl.scrollHeight - lyricsScrollEl.clientHeight);
  const rawTop = target.offsetTop - (lyricsScrollEl.clientHeight * 0.40) + (target.clientHeight / 2);
  lyricScrollTarget = Math.max(0, Math.min(maxScroll, rawTop));

  if (instant) {
    lyricScrollCurrent = lyricsScrollEl.scrollTop;
    lyricScrollVelocity = 0;
  }
  startLyricSpringScroll();
}

function applyAppleLyricDepth(activeIdx) {
  const nodes = lyricsScrollEl.querySelectorAll(".lyric-line");
  nodes.forEach((n, idx) => {
    const isActive = idx === activeIdx;
    const isPast = activeIdx >= 0 && idx < activeIdx;
    n.classList.toggle("active", isActive);
    n.classList.toggle("past", isPast);

    if (!isActive) {
      n.querySelectorAll(".lw").forEach((w) => {
        w.classList.toggle("sung", isPast);
        w.classList.remove("singing");
      });
    }

    if (activeIdx < 0 || !lyricsData.isSynced) {
      n.style.setProperty("--line-opacity", "0.80");
      n.style.setProperty("--line-scale", "1");
      n.style.setProperty("--line-y", "0px");
      n.style.setProperty("--stagger", "0ms");
      return;
    }

    const dist = Math.abs(idx - activeIdx);
    const staggerMs = isActive ? 0 : Math.min(280, dist * 38);
    n.style.setProperty("--stagger", `${staggerMs}ms`);

    if (isActive) {
      n.style.setProperty("--line-opacity", "1");
      n.style.setProperty("--line-scale", "1.045");
      n.style.setProperty("--line-y", "0px");
    } else {
      const opacity = isPast
        ? Math.max(0.14, 0.28 - (dist - 1) * 0.04)
        : Math.max(0.18, 0.42 - (dist - 1) * 0.055);
      const scale = Math.max(0.93, 0.972 - (dist - 1) * 0.008);
      const shiftY = isPast ? -1.5 : Math.min(4, dist * 0.8);
      n.style.setProperty("--line-opacity", opacity.toFixed(2));
      n.style.setProperty("--line-scale", scale.toFixed(3));
      n.style.setProperty("--line-y", `${shiftY.toFixed(1)}px`);
    }
  });
}

const LYRIC_VISUAL_LEAD_SEC = 0.16;
let lyricLiveTrimSec = 0;

function updateLyricOffsetReadout() {
  const el = document.getElementById("lyric-offset-readout");
  if (!el) return;
  const total = (lyricsData.offset || 0) + lyricLiveTrimSec;
  el.textContent = `${total >= 0 ? "+" : ""}${total.toFixed(1)}s`;
}

function nudgeLyricTiming(deltaSec) {
  if (!lyricsData.trackId) return;
  lyricLiveTrimSec = Math.round((lyricLiveTrimSec + deltaSec) * 10) / 10;
  updateLyricOffsetReadout();
  const nextTotalOffset = Math.round(((lyricsData.offset || 0) + lyricLiveTrimSec) * 100) / 100;
  postToHost({ type: "setLyricsOffset", trackId: lyricsData.trackId, offset: nextTotalOffset });
  const estPos = lyricLastPos + (isPlaying ? Math.max(0, (performance.now() - lyricLastTickPerf) / 1000) : 0);
  syncLyricsAtClock(estPos);
}

document.getElementById("btn-lyric-earlier")?.addEventListener("click", (e) => {
  e.stopPropagation();
  nudgeLyricTiming(-0.2);
});
document.getElementById("btn-lyric-later")?.addEventListener("click", (e) => {
  e.stopPropagation();
  nudgeLyricTiming(0.2);
});

function syncLyricsAtClock(rawTrackPos) {
  const lines = lyricsData._displayLines || lyricsData.lines;
  if (!lyricsData.isSynced || !lines || !lines.length) return;

  const effectivePos = rawTrackPos + LYRIC_VISUAL_LEAD_SEC + lyricLiveTrimSec;

  let found = -1;
  for (let i = 0; i < lines.length; i++) {
    if (effectivePos >= lines[i].time) {
      found = i;
    } else {
      break;
    }
  }

  if (found !== activeLyricIdx) {
    activeLyricIdx = found;
    applyAppleLyricDepth(found);

    const nodes = lyricsScrollEl.querySelectorAll(".lyric-line");
    nodes.forEach((n, idx) => {
      const dotWrap = n.querySelector(".lyric-interlude");
      if (dotWrap) dotWrap.classList.toggle("active", idx === found);
    });

    if (found >= 0 && !lyricUserBrowsing) {
      scrollLyricToIndex(found, false);
    }
  }

  // Word-by-word buoyancy & luminance progression across the active line
  if (found >= 0 && lines[found]) {
    const curLine = lines[found];
    const nextLine = lines[found + 1];
    const lineStart = Math.max(0, curLine.time);
    const lineEnd = nextLine && nextLine.time > lineStart
      ? nextLine.time
      : Math.max(lineStart + 3.0, currentDuration || (lineStart + 4));

    // Vocal phrases usually finish ~88% into the inter-line gap
    const vocalSpan = Math.max(0.35, (lineEnd - lineStart) * 0.88);
    const progress = Math.max(0, Math.min(1, (effectivePos - lineStart) / vocalSpan));

    const nodes = lyricsScrollEl.querySelectorAll(".lyric-line");
    const activeNode = nodes[found];
    if (activeNode) {
      const words = activeNode.querySelectorAll(".lw");
      const count = words.length;
      if (count > 0) {
        const cursor = progress * count;
        words.forEach((w, wIdx) => {
          const isSung = wIdx < Math.floor(cursor);
          const isSinging = wIdx === Math.floor(cursor) && progress < 1;
          w.classList.toggle("sung", isSung || progress >= 1);
          w.classList.toggle("singing", isSinging);
        });
      }
    }
  }
}

function startLyricKaraokeSweep() {
  if (lyricSweepRaf) return;
  function tickSweep() {
    const lines = lyricsData._displayLines || lyricsData.lines;
    if (!lyricsData.isSynced || !lines || !lines.length) {
      lyricSweepRaf = 0;
      return;
    }
    const elapsed = isPlaying ? Math.max(0, (performance.now() - lyricLastTickPerf) / 1000) : 0;
    syncLyricsAtClock(lyricLastPos + elapsed);

    if (isPlaying) {
      lyricSweepRaf = requestAnimationFrame(tickSweep);
    } else {
      lyricSweepRaf = 0;
    }
  }
  lyricSweepRaf = requestAnimationFrame(tickSweep);
}

function buildWordSpans(text) {
  const parts = text.split(/(\s+)/);
  const frag = document.createDocumentFragment();
  parts.forEach((part) => {
    if (!part) return;
    if (/^\s+$/.test(part)) {
      frag.appendChild(document.createTextNode(part));
    } else {
      const span = document.createElement("span");
      span.className = "lw";
      span.textContent = part;
      frag.appendChild(span);
    }
  });
  return frag;
}

function renderLyricsPanel() {
  lyricsModeTagEl.textContent = lyricsData.isSynced ? "SYNCED" : "LYRICS";
  lyricLiveTrimSec = 0;
  updateLyricOffsetReadout();
  lyricsScrollEl.innerHTML = "";
  activeLyricIdx = -1;
  lyricScrollCurrent = 0;
  lyricScrollTarget = 0;
  lyricScrollVelocity = 0;

  if (!lyricsData.lines || lyricsData.lines.length === 0) {
    lyricsScrollEl.innerHTML = `<div class="panel-empty">No lyrics available for this track</div>`;
    return;
  }

  const displayLines = [];
  lyricsData.lines.forEach((line, idx) => {
    const trimmed = (line.text || "").trim();
    if (idx === 0 && lyricsData.isSynced && line.time > 4.2) {
      displayLines.push({ text: "", time: 0, isInterlude: true });
    }
    if (!trimmed || trimmed === "♪" || trimmed === "•••" || trimmed === "...") {
      displayLines.push({ text: "", time: line.time, isInterlude: true });
    } else {
      displayLines.push({ text: trimmed, time: line.time, isInterlude: false });
      const next = lyricsData.lines[idx + 1];
      if (lyricsData.isSynced && next && next.time - line.time > 5.8) {
        displayLines.push({ text: "", time: line.time + 2.4, isInterlude: true });
      }
    }
  });
  lyricsData._displayLines = displayLines;

  displayLines.forEach((line, idx) => {
    const el = document.createElement("div");
    el.className = "lyric-line";
    el.dataset.index = String(idx);
    if (line.isInterlude) {
      el.innerHTML = `<div class="lyric-interlude"><span></span><span></span><span></span></div>`;
    } else {
      el.appendChild(buildWordSpans(line.text));
    }
    if (lyricsData.isSynced && line.time >= 0) {
      el.addEventListener("click", () => {
        lyricUserBrowsing = false;
        lyricsScrollEl.classList.remove("user-browsing");
        const seekTarget = Math.max(0, line.time - (lyricsData.offset || 0) - lyricLiveTrimSec);
        postToHost({ type: "seek", seconds: seekTarget });
      });
    }
    lyricsScrollEl.appendChild(el);
  });

  applyAppleLyricDepth(-1);
  if (isPlaying) {
    startLyricKaraokeSweep();
  }
}

function updateActiveLyric(positionSeconds) {
  lyricLastPos = positionSeconds;
  lyricLastTickPerf = performance.now();
  syncLyricsAtClock(positionSeconds);
  startLyricKaraokeSweep();
}

function openDrawer(mode) {
  if (activeDrawer === mode) {
    closeDrawer();
    return;
  }
  activeDrawer = mode;
  drawerPanelEl.classList.add("visible");
  btnLibrary.classList.toggle("active", mode === "library");
  btnQueue.classList.toggle("active", mode === "queue");

  if (mode === "library") {
    drawerTitleEl.textContent = "LIBRARY · LIKED & RECENT";
    postToHost({ type: "getLibrary" });
    renderDrawerTracks([...libraryState.liked, ...libraryState.recent]);
  } else if (mode === "queue") {
    drawerTitleEl.textContent = "UP NEXT · QUEUE";
    postToHost({ type: "getQueue" });
    renderDrawerTracks(queueState.items, queueState.currentIndex);
  }
}

function closeDrawer() {
  activeDrawer = null;
  drawerPanelEl.classList.remove("visible");
  btnLibrary.classList.remove("active");
  btnQueue.classList.remove("active");
}

function renderDrawerTracks(tracks, currentIdx = -1) {
  drawerListEl.innerHTML = "";
  if (!tracks || tracks.length === 0) {
    drawerListEl.innerHTML = `<div class="panel-empty">Nothing here yet</div>`;
    return;
  }
  tracks.forEach((t, idx) => {
    const row = document.createElement("div");
    row.className = "drawer-row" + (idx === currentIdx ? " current" : "");
    row.innerHTML =
      `<img src="${escapeHtml(t.coverUrl || "assets/cover-0.webp")}" alt="" />` +
      `<div class="drawer-meta"><div class="drawer-song">${escapeHtml(t.title)}</div><div class="drawer-artist">${escapeHtml(t.artist)}</div></div>`;
    row.addEventListener("click", () => {
      closeDrawer();
      const rec = {
        ...t,
        shelfIndex: 0,
        featuredIndex: 0,
        colour: PALETTE[idx % PALETTE.length],
        height: 108,
        tilt: 0,
        isDemo: false
      };
      pullRecord(rec, true);
    });
    drawerListEl.appendChild(row);
  });
}

function pullRecord(rec, triggerEnginePlay) {
  clearTimers();
  if (triggerEnginePlay) {
    applyVisualPlayState(false, false);
  }

  spineButtons.forEach((b, i) => b.classList.toggle("pulled", i === rec.shelfIndex));
  pulledRecord = rec; lastActiveRecord = rec;
  if (typeof rec.featuredIndex === "number" && rec.featuredIndex >= 0) setFocusCover(rec.featuredIndex);

  btnWall.classList.remove("active");
  btnWall.setAttribute("aria-selected", "false");
  btnShelf.classList.add("active");
  btnShelf.setAttribute("aria-selected", "true");
  coverStageEl.classList.add("hidden-out");
  shelfHintEl.classList.add("hidden");

  vinylDiscEl.classList.remove("out", "playing");
  tonearmEl.classList.remove("visible", "engaged");

  const fastCoverSrc = rec.thumbUrl || rec.coverUrl || "assets/cover-0.webp";
  const hdCoverSrc = rec.coverUrl || fastCoverSrc;
  const coverSrc = fastCoverSrc;
  setSleeveFlipped(false); if (btnFlipSleeve) btnFlipSleeve.classList.remove("visible"); const sf = document.getElementById("sleeve-front"); const sb = document.getElementById("sleeve-back"); if (sf) { sf.style.backgroundColor = rec.colour; sf.innerHTML = ""; const sImg = document.createElement("img");
    sImg.src = fastCoverSrc;
    sImg.alt = rec.title;
    sf.appendChild(sImg);
    if (hdCoverSrc && hdCoverSrc !== fastCoverSrc) {
      const hdLoader = new Image();
      hdLoader.decoding = "async";
      hdLoader.onload = () => {
        if (pulledRecord && pulledRecord.id === rec.id) sImg.src = hdCoverSrc;
      };
      hdLoader.src = hdCoverSrc;
    } } if (sb) sb.innerHTML = "";

  applyAccentColor(rec.colour);

  const ed = formatEditorialTitle(rec.title, rec.album);
  document.getElementById("tb-artist").textContent = rec.artist;
  document.getElementById("rwl-track-info").textContent = `${ed.headline} — ${rec.artist}`;
  document.getElementById("tb-title").textContent = ed.headline;
  const metaParts = [ed.subtitlePrefix || rec.album, rec.year ? String(rec.year) : "", rec.duration ? formatTime(rec.duration) : ""].filter(Boolean);
  document.getElementById("tb-meta").textContent = metaParts.join(" · ");

  const labelImg = document.getElementById("vinyl-label-img");
  if (labelImg) labelImg.src = coverSrc;

  const thumb = document.getElementById("pc-thumb");
  thumb.style.backgroundColor = rec.colour;
  thumb.src = coverSrc;
  document.getElementById("pc-album").textContent = rec.title;
  document.getElementById("pc-track").textContent = rec.artist;
  btnLike.classList.toggle("liked", Boolean(rec.liked));

  currentDuration = rec.duration || 0;
  document.getElementById("pc-pos").textContent = "0:00";
  document.getElementById("pc-dur").textContent = formatTime(currentDuration);
  document.getElementById("pc-bar-fill").style.width = "0%";

  const spineCenterX = (420 - 240) + rec.shelfIndex * 18.3 + 8.7;
  const targetCenterX = (1025 / 2) - 30;
  const dx = spineCenterX - targetCenterX;
  const dy = (669 - 62) - (100 + 260);
  const sx = 17.4 / 260;
  const sy = rec.height / 260;

  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  activeSleeveEl.classList.add("visible");
  activeSleeveEl.animate([
    { transform: `translate(${dx}px, ${dy}px) scale(${sx}, ${sy})`, filter: "brightness(0.7)" },
    { offset: 0.48, transform: `translate(${dx * 0.22}px, ${dy * 0.14}px) scale(0.28, 0.88)`, filter: "brightness(0.9)" },
    { transform: "translate(0px, 0px) scale(1, 1)", filter: "brightness(1)" }
  ], {
    duration: reduced ? 1 : 720,
    easing: "cubic-bezier(0.3, 0.7, 0.2, 1)",
    fill: "forwards"
  });

  timers.push(setTimeout(() => {
    vinylDiscEl.classList.add("out");
    tonearmEl.classList.add("visible");
    titleBlockEl.classList.add("visible");
    playerCardEl.classList.add("visible");
    if (btnFlipSleeve) btnFlipSleeve.classList.add("visible"); if (lyricsOpen) lyricsPanelEl.classList.add("visible");
    if (isPlaying) {
      vinylDiscEl.classList.add("playing");
      tonearmEl.classList.add("engaged");
    }
  }, reduced ? 1 : 540));

  if (triggerEnginePlay) {
    if (rec.id && !rec.isDemo) {
      lyricsScrollEl.innerHTML = `<div class="panel-empty">Loading lyrics...</div>`;
      showStatus("LOADING STREAM...");
      postToHost({ type: "play", trackId: rec.id });
    } else {
      showStatus("SEARCH A SONG ABOVE TO STREAM");
    }
  }
}

function putRecordBack() {
  if (!pulledRecord) return;
  clearTimers();

  const rec = pulledRecord;
  if (typeof setSleeveFlipped === "function") setSleeveFlipped(false);
  const flipBtn = document.getElementById("btn-flip-sleeve"); if (flipBtn) flipBtn.classList.remove("visible");
  vinylDiscEl.classList.remove("out", "playing");
  tonearmEl.classList.remove("visible", "engaged");
  titleBlockEl.classList.remove("visible");
  if (!isPlaying) {
    playerCardEl.classList.remove("visible");
    lyricsPanelEl.classList.remove("visible");
  }

  const spineCenterX = (420 - 240) + rec.shelfIndex * 18.3 + 8.7;
  const targetCenterX = (1025 / 2) - 30;
  const dx = spineCenterX - targetCenterX;
  const dy = (669 - 62) - (100 + 260);
  const sx = 17.4 / 260;
  const sy = rec.height / 260;
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  timers.push(setTimeout(() => {
    const anim = activeSleeveEl.animate([
      { transform: "translate(0px, 0px) scale(1, 1)", filter: "brightness(1)" },
      { transform: `translate(${dx}px, ${dy}px) scale(${sx}, ${sy})`, filter: "brightness(0.7)" }
    ], {
      duration: reduced ? 1 : 460,
      easing: "cubic-bezier(0.3, 0.7, 0.2, 1)",
      fill: "forwards"
    });
    anim.onfinish = () => {
      activeSleeveEl.classList.remove("visible");
      spineButtons.forEach(b => b.classList.remove("pulled"));
      pulledRecord = null;
      if (!isPlaying) {
        resetAmbientColor();
      }
      btnShelf.classList.remove("active");
      btnShelf.setAttribute("aria-selected", "false");
      btnWall.classList.add("active");
      btnWall.setAttribute("aria-selected", "true");
      coverStageEl.classList.remove("hidden-out");
      shelfHintEl.classList.remove("hidden");
    };
  }, reduced ? 1 : 160));
}

function applyVisualPlayState(play, loading = false) {
  isPlaying = Boolean(play);
  const sounding = isPlaying && !loading;
  document.body.classList.toggle("audio-playing", sounding);

  const st = document.getElementById("lwp-state");
  if (st) {
    st.textContent = loading ? "BUFFERING" : (isPlaying ? "PLAYING" : "PAUSED");
  }

  vinylDiscEl.classList.toggle("playing", sounding);
  tonearmEl.classList.toggle("engaged", isPlaying);
  playerCardEl.classList.toggle("playing", sounding);
  document.getElementById("icon-play").style.display = isPlaying ? "none" : "block";
  document.getElementById("icon-pause").style.display = isPlaying ? "block" : "none";
}

let lastSpaceToggleAt = 0;
let lastExplicitPauseAt = 0;
let pendingDesiredPlay = null;
let toggleFlushTimer = null;

function togglePlayback() {
  const activeId = pulledRecord ? pulledRecord.id : currentPlayingTrackId;
  if (!pulledRecord && !isPlaying && !hasLoadedTrack && !activeId) return;

  const nextPlay = pendingDesiredPlay !== null ? !pendingDesiredPlay : !isPlaying;
  pendingDesiredPlay = nextPlay;
  if (!nextPlay) lastExplicitPauseAt = performance.now();
  applyVisualPlayState(nextPlay, false);

  if (!activeId || (pulledRecord && pulledRecord.isDemo)) {
    pendingDesiredPlay = null;
    return;
  }

  const now = performance.now();
  const elapsed = now - lastSpaceToggleAt;
  clearTimeout(toggleFlushTimer);

  const flush = () => {
    const desired = pendingDesiredPlay;
    pendingDesiredPlay = null;
    if (desired === null) return;
    lastSpaceToggleAt = performance.now();
    postToHost({ type: desired ? "resume" : "pause" });
  };

  if (elapsed >= 160) {
    flush();
  } else {
    toggleFlushTimer = setTimeout(flush, 160 - elapsed);
  }
}

const searchInput = document.getElementById("wall-search");
searchInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    const q = searchInput.value.trim();
    if (!q) return;
    closeDrawer();
    showStatus(`SEARCHING "${q.toUpperCase()}"...`, true);
    if (pulledRecord) putRecordBack();
    postToHost({ type: "search", query: q });
  }
});

let lastTickPos = 0;
let lastTickStamp = performance.now();

if (window.chrome && window.chrome.webview) {
  window.chrome.webview.addEventListener("message", (event) => {
    const msg = typeof event.data === "string" ? JSON.parse(event.data) : event.data;
    if (!msg || !msg.type) return;

    switch (msg.type) {
      case "searchResults": {
        const tracks = Array.isArray(msg.tracks) ? msg.tracks : [];
        if (tracks.length === 0) {
          showStatus("NO RESULTS FOUND");
        } else {
          hideStatus();
          focusedIndex = 0;
          buildCollection(tracks);
        }
        break;
      }

      case "nowPlaying": {
        if (!msg.track) break;
        if (msg.accentColor) {
          applyExactPalette(msg.accentColor, msg.ambientColor || msg.accentColor);
        }
        const t = msg.track;
        btnLike.classList.toggle("liked", Boolean(t.liked));
        const existing = shelfRecords.find(r => r.id === t.id);
        if (existing) {
          existing.liked = t.liked;
          if (pulledRecord && pulledRecord.id === t.id) {
            pulledRecord.shelfIndex = existing.shelfIndex;
            pulledRecord.liked = t.liked;
            spineButtons.forEach((b, i) => b.classList.toggle("pulled", i === existing.shelfIndex));
          } else {
            pullRecord(existing, false);
          }
        } else {
          const injected = {
            ...t,
            shelfIndex: 0,
            featuredIndex: 0,
            colour: msg.accentColor || PALETTE[0],
            height: 108,
            tilt: 0,
            isDemo: false
          };
          shelfRecords[0] = injected;
          pullRecord(injected, false);
        }
        postToHost({ type: "getLyrics" });
        break;
      }

      case "playbackState": {
        const loading = Boolean(msg.isLoading);
        if (loading) {
          showStatus("BUFFERING AUDIO...", true);
        } else {
          hideStatus();
        }
        if (typeof msg.volume === "number") {
          document.getElementById("pc-vol").value = String(Math.round(msg.volume));
        }
        applyVisualPlayState(msg.isPlaying, loading);
        break;
      }

      case "progress": {
        const pos = Number(msg.position) || 0;
        const dur = Number(msg.duration) || currentDuration || 0;
        lastTickPos = pos;
        lastTickStamp = performance.now();
        currentDuration = dur;
        document.getElementById("pc-pos").textContent = formatTime(pos);
        document.getElementById("pc-dur").textContent = formatTime(dur);
        const pct = dur > 0 ? Math.min(100, Math.max(0, (pos / dur) * 100)) : 0;
        document.getElementById("pc-bar-fill").style.width = `${pct}%`;
        updateActiveLyric(pos);
        break;
      }

      case "lyrics": {
        lyricsData = {
          trackId: msg.trackId || "",
          isSynced: Boolean(msg.isSynced),
          offset: typeof msg.offset === "number" ? msg.offset : 0,
          lines: Array.isArray(msg.lines) ? msg.lines : []
        };
        renderLyricsPanel();
        break;
      }

      case "library": {
        libraryState = {
          likedCount: typeof msg.likedCount === "number" ? msg.likedCount : (Array.isArray(msg.liked) ? msg.liked.length : 0),
          liked: Array.isArray(msg.liked) ? msg.liked : [],
          recent: Array.isArray(msg.recent) ? msg.recent : []
        };
        const likedCountEl = document.getElementById("lwp-liked-count");
        if (likedCountEl) {
          likedCountEl.textContent = String(libraryState.likedCount);
        }
        if (activeDrawer === "library" && typeof renderLibraryDrawer === "function") { renderLibraryDrawer(); }
        break;
      }

      case "queue": {
        const items = Array.isArray(msg.items) ? msg.items : [];
        queueState = {
          count: typeof msg.count === "number" ? msg.count : items.length,
          items,
          currentIndex: typeof msg.currentIndex === "number" ? msg.currentIndex : -1
        };
        const queueCountEl = document.getElementById("lwp-queue-count");
        if (queueCountEl) {
          queueCountEl.textContent = String(queueState.count);
        }
        if (activeDrawer === "queue" && typeof renderQueueDrawer === "function") { renderQueueDrawer(); }
        break;
      }

      case "error": {
        showStatus(`ERROR: ${(msg.message || "UNAVAILABLE").toUpperCase()}`);
        applyVisualPlayState(false, false);
        break;
      }
    }
  });
}

(function bindSeekBar() {
  const bar = document.getElementById("pc-bar");
  if (!bar) return;
  let seeking = false;
  const seekAtClientX = (clientX, commit) => {
    const dur = currentDuration > 0 ? currentDuration : (pulledRecord?.duration || 0);
    if (dur <= 0) return;
    const rect = bar.getBoundingClientRect();
    if (rect.width <= 0) return;
    const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
    const targetSec = ratio * dur;
    lastTickPos = targetSec;
    lastTickStamp = performance.now();
    document.getElementById("pc-bar-fill").style.width = `${(ratio * 100).toFixed(2)}%`;
    document.getElementById("pc-pos").textContent = formatTime(targetSec);
    if (typeof updateTonearmFromProgress === "function") updateTonearmFromProgress(targetSec, dur);
    if (commit) postToHost({ type: "seek", seconds: targetSec });
  };
  bar.addEventListener("pointerdown", (e) => {
    e.stopPropagation();
    seeking = true;
    bar.setPointerCapture?.(e.pointerId);
    seekAtClientX(e.clientX, false);
  });
  bar.addEventListener("pointermove", (e) => {
    if (seeking) seekAtClientX(e.clientX, false);
  });
  bar.addEventListener("pointerup", (e) => {
    if (!seeking) return;
    seeking = false;
    seekAtClientX(e.clientX, true);
  });
  bar.addEventListener("click", (e) => {
    e.stopPropagation();
    seekAtClientX(e.clientX, true);
  });
})();

document.getElementById("pc-vol").addEventListener("input", (e) => {
  const val = Number(e.target.value);
  postToHost({ type: "setVolume", volume: val });
});

btnLike.addEventListener("click", () => {
  if (!pulledRecord || !pulledRecord.id) return;
  postToHost({ type: "like", trackId: pulledRecord.id });
});

btnWall.addEventListener("click", () => { closeDrawer(); putRecordBack(); });
let lastActiveRecord = null;
btnShelf.addEventListener("click", () => {
  closeDrawer();
  if (pulledRecord) return;
  if (lastActiveRecord && (isPlaying || currentPlayingTrackId)) {
    pullRecord(lastActiveRecord, false);
  } else if (featuredRecords[focusedIndex]) {
    pullRecord(featuredRecords[focusedIndex], true);
  }
});
btnLibrary.addEventListener("click", () => openDrawer("library"));
btnQueue.addEventListener("click", () => openDrawer("queue"));
btnLyrics.addEventListener("click", () => {
  lyricsOpen = !lyricsOpen;
  btnLyrics.classList.toggle("active", lyricsOpen);
  if (pulledRecord || isPlaying) {
    lyricsPanelEl.classList.toggle("visible", lyricsOpen);
  }
});
btnLyrics.classList.add("active");
document.getElementById("drawer-close").addEventListener("click", closeDrawer);

activeSleeveEl.addEventListener("click", (e) => { if (!e.target.closest(".sb-track")) toggleSleeveFlip(); });
vinylDiscEl.addEventListener("click", () => togglePlayback());
document.getElementById("btn-play").addEventListener("click", () => togglePlayback());
document.getElementById("btn-prev").addEventListener("click", () => {
  if (pulledRecord && (!pulledRecord.id || pulledRecord.isDemo)) {
    pullRecord(shelfRecords[(pulledRecord.shelfIndex - 1 + shelfRecords.length) % shelfRecords.length], false);
  } else {
    postToHost({ type: "previous" });
  }
});
document.getElementById("btn-next").addEventListener("click", () => {
  if (pulledRecord && (!pulledRecord.id || pulledRecord.isDemo)) {
    pullRecord(shelfRecords[(pulledRecord.shelfIndex + 1) % shelfRecords.length], false);
  } else {
    postToHost({ type: "next" });
  }
});
document.getElementById("bell-btn").addEventListener("click", () => {
  if (shelfRecords.length > 0) {
    pullRecord(shelfRecords[Math.floor(Math.random() * shelfRecords.length)], true);
  }
});

document.querySelectorAll(".lwp-mood").forEach((btn) => {
  btn.addEventListener("click", () => {
    const q = btn.getAttribute("data-query");
    if (!q) return;
    closeDrawer();
    searchInput.value = q;
    showStatus(`SEARCHING "${q.toUpperCase()}"...`, true);
    if (pulledRecord) putRecordBack();
    postToHost({ type: "search", query: q });
  });
});

document.getElementById("btn-lyric-earlier")?.addEventListener("click", () => {
  const next = Number(((lyricsData.offset || 0) - 0.5).toFixed(2));
  lyricsData.offset = next;
  showStatus(`LYRICS SYNC ${next >= 0 ? "+" : ""}${next}S`);
  postToHost({ type: "setLyricsOffset", offset: next });
});

document.getElementById("btn-lyric-later")?.addEventListener("click", () => {
  const next = Number(((lyricsData.offset || 0) + 0.5).toFixed(2));
  lyricsData.offset = next;
  showStatus(`LYRICS SYNC ${next >= 0 ? "+" : ""}${next}S`);
  postToHost({ type: "setLyricsOffset", offset: next });
});

document.getElementById("wall").addEventListener("dblclick", (e) => {
  if (e.target.closest("button, input, .cover-item, #active-sleeve, #vinyl-disc, #player-card, #drawer-panel")) return;
  document.body.classList.toggle("cinema-mode");
});

window.addEventListener("keydown", (e) => {
  const activeTag = document.activeElement ? document.activeElement.tagName : "";
  if (activeTag === "INPUT" || activeTag === "TEXTAREA" || document.activeElement?.isContentEditable) return;
  if (e.key === "/") { e.preventDefault(); searchInput.focus(); }
  else if (e.key === "Escape") { if (activeDrawer) closeDrawer(); else putRecordBack(); }
  else if (e.key.toLowerCase() === "l") { btnLyrics.click(); }
  else if (e.key.toLowerCase() === "q") { e.preventDefault(); openDrawer("queue"); }
  else if (e.code === "Space" && !e.repeat) {
    if (activeTag === "BUTTON") document.activeElement.blur();
    if (pulledRecord || isPlaying || hasLoadedTrack || currentPlayingTrackId) {
      e.preventDefault();
      togglePlayback();
    }
  }
  else if (e.key === "ArrowLeft") {
    if (shelfRecords.length > 0) {
      if (pulledRecord) pullRecord(shelfRecords[(pulledRecord.shelfIndex - 1 + shelfRecords.length) % shelfRecords.length], true);
      else setFocusCover(focusedIndex - 1);
    }
  } else if (e.key === "ArrowRight") {
    if (shelfRecords.length > 0) {
      if (pulledRecord) pullRecord(shelfRecords[(pulledRecord.shelfIndex + 1) % shelfRecords.length], true);
      else setFocusCover(focusedIndex + 1);
    }
  }
});

shelfLedgeEl.addEventListener("pointerover", (e) => {
  const btn = e.target.closest(".spine");
  if (!btn) return;
  const idx = spineButtons.indexOf(btn);
  spineButtons.forEach((b, i) => {
    const dist = Math.abs(i - idx);
    b.classList.toggle("neighbor-1", dist === 1);
    b.classList.toggle("neighbor-2", dist === 2);
  });
});

shelfLedgeEl.addEventListener("pointerleave", () => {
  spineButtons.forEach((b) => b.classList.remove("neighbor-1", "neighbor-2"));
});

let targetTiltX = 0;
let targetTiltY = 0;
let currentTiltX = 0;
let currentTiltY = 0;

const wallElRef = document.getElementById("wall");
const stage3dRef = document.getElementById("active-stage");
wallElRef.addEventListener("pointermove", (e) => {
  if (!pulledRecord || document.body.classList.contains("window-paused") || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    targetTiltX = 0;
    targetTiltY = 0;
    return;
  }
  const rect = wallElRef.getBoundingClientRect();
  const nx = ((e.clientX - rect.left) / rect.width - 0.5) * 2;
  const ny = ((e.clientY - rect.top) / rect.height - 0.5) * 2;
  targetTiltY = nx * 2.4;
  targetTiltX = -ny * 1.8;
});
wallElRef.addEventListener("pointerleave", () => {
  targetTiltX = 0;
  targetTiltY = 0;
});

const origBarFill = document.getElementById("pc-bar-fill");
const origPosLabel = document.getElementById("pc-pos");

function smoothProgressRaf(now) {
  if (!document.body.classList.contains("window-paused")) {
    if (isPlaying && currentDuration > 0) {
      const elapsed = (now - lastTickStamp) / 1000;
      const interpPos = Math.min(currentDuration, lastTickPos + Math.max(0, elapsed));
      const pct = (interpPos / currentDuration) * 100;
      if (origBarFill) origBarFill.style.width = `${pct.toFixed(3)}%`;
      if (origPosLabel) origPosLabel.textContent = formatTime(interpPos);
      updateActiveLyric(interpPos);
    }

    currentTiltX += (targetTiltX - currentTiltX) * 0.12;
    currentTiltY += (targetTiltY - currentTiltY) * 0.12;
    if (stage3dRef) {
      if (Math.abs(currentTiltX) > 0.02 || Math.abs(currentTiltY) > 0.02) stage3dRef.style.transform = `rotateY(${currentTiltY.toFixed(3)}deg) rotateX(${currentTiltX.toFixed(3)}deg)`;
      else if (stage3dRef.style.transform) stage3dRef.style.transform = "";
    }
  }
  requestAnimationFrame(smoothProgressRaf);
}
requestAnimationFrame(smoothProgressRaf);

function updateWindowActivity() {
  const paused = document.hidden || !document.hasFocus();
  document.body.classList.toggle("window-paused", paused);
}
document.addEventListener("visibilitychange", updateWindowActivity);
window.addEventListener("blur", updateWindowActivity);
window.addEventListener("focus", updateWindowActivity);

buildCollection(DEMO_TRACKS);
let isSleeveFlipped = false;
let currentPlayingTrackId = "";
let hasLoadedTrack = false;
const albumDetailsCache = new Map();
const btnFlipSleeve = document.getElementById("btn-flip-sleeve");
const sleeveBackEl = document.getElementById("sleeve-back");

function setSleeveFlipped(flipped) {
  isSleeveFlipped = Boolean(flipped);
  activeSleeveEl.classList.toggle("flipped", isSleeveFlipped);
  if (btnFlipSleeve) {
    btnFlipSleeve.textContent = isSleeveFlipped ? "FRONT" : "FLIP";
    btnFlipSleeve.setAttribute("aria-pressed", isSleeveFlipped ? "true" : "false");
  }
  if (isSleeveFlipped && pulledRecord) {
    const aid = (pulledRecord.albumId || "").trim();
    const tid = (pulledRecord.id || "").trim();
    const cacheKey = aid || tid;
    if (!cacheKey || pulledRecord.isDemo) { renderSleeveBack({ available: false }); return; }
    if (albumDetailsCache.has(cacheKey)) renderSleeveBack(albumDetailsCache.get(cacheKey));
    else {
      if (sleeveBackEl) sleeveBackEl.innerHTML = `<div class="sb-empty">Loading sleeve notes...</div>`;
      postToHost({ type: "getAlbumDetails", albumId: aid, trackId: tid });
    }
  }
}

function toggleSleeveFlip() { if (pulledRecord) setSleeveFlipped(!isSleeveFlipped); }

function renderSleeveBack(d) {
  if (!sleeveBackEl) return;
  if (!d || !d.available || !Array.isArray(d.tracks) || d.tracks.length === 0) {
    sleeveBackEl.innerHTML = `<div class="sb-empty">Details not available</div>`;
    return;
  }
  const meta = [d.year > 0 ? String(d.year) : "", d.totalDuration > 0 ? formatTime(d.totalDuration) : ""].filter(Boolean).join(" · ");
  const rows = d.tracks.map((tr, i) => {
    const cur = currentPlayingTrackId && tr.id === currentPlayingTrackId ? " active" : "";
    return `<button type="button" class="sb-track${cur}" data-track-id="${escapeHtml(tr.id)}"><span class="sb-num">${String(i + 1).padStart(2, "0")}</span><span class="sb-name">${escapeHtml(tr.title)}</span><span class="sb-dur">${tr.duration > 0 ? escapeHtml(formatTime(tr.duration)) : ""}</span></button>`;
  }).join("");
  const cred = d.credits ? `<div class="sb-credits">${escapeHtml(d.credits)}</div>` : "";
  sleeveBackEl.innerHTML = `<div class="sb-header"><div class="sb-title">${escapeHtml(d.title)}</div><div class="sb-sub">${escapeHtml(d.artist)}${meta ? " · " + escapeHtml(meta) : ""}</div></div><div class="sb-tracklist">${rows}</div>${cred}`;
  sleeveBackEl.querySelectorAll(".sb-track").forEach((b) => {
    b.addEventListener("click", (e) => { e.stopPropagation(); const id = b.getAttribute("data-track-id"); if (id) postToHost({ type: "play", trackId: id }); });
  });
}

if (btnFlipSleeve) btnFlipSleeve.addEventListener("click", (e) => { e.stopPropagation(); toggleSleeveFlip(); });
window.addEventListener("keydown", (e) => {
  if (document.activeElement && document.activeElement.tagName === "INPUT") return;
  if (e.key.toLowerCase() === "f" && pulledRecord) { e.preventDefault(); toggleSleeveFlip(); }
});
if (window.chrome && window.chrome.webview) {
  window.chrome.webview.addEventListener("message", (event) => {
    const msg = typeof event.data === "string" ? JSON.parse(event.data) : event.data;
    if (!msg || !msg.type) return;
    if (msg.type === "albumDetails") {
      const aid = (msg.albumId || "").trim();
      const tid = (msg.trackId || "").trim();
      if (aid) albumDetailsCache.set(aid, msg);
      if (tid) albumDetailsCache.set(tid, msg);
      if (pulledRecord && tid && pulledRecord.id === tid && aid) {
        pulledRecord.albumId = aid;
      }
      const matchesAlbum = aid && pulledRecord && (pulledRecord.albumId || "").trim() === aid;
      const matchesTrack = tid && pulledRecord && (pulledRecord.id || "").trim() === tid;
      if (isSleeveFlipped && (matchesAlbum || matchesTrack)) {
        renderSleeveBack(msg);
      }
    } else if (msg.type === "nowPlaying" && msg.track) {
      currentPlayingTrackId = msg.track.id || "";
      if (currentPlayingTrackId) hasLoadedTrack = true;
      if (isSleeveFlipped && pulledRecord && pulledRecord.albumId && albumDetailsCache.has(pulledRecord.albumId)) {
        renderSleeveBack(albumDetailsCache.get(pulledRecord.albumId));
      }
    }
  });
}
// === Step 2: Tonearm Follows Real Bridge Progress ===
const ARM_REST_DEG = -6;
const ARM_OUTER_GROOVE_DEG = 13;
const ARM_TRAVEL_DEG = 14; // +22deg (outer vinyl groove) -> +39deg (inner groove near label) // 19deg at 0% -> 41deg at 100%
let isBufferingState = false;
let hasActivePlaybackSession = false;
let armProgressRatio = 0;

function applyTonearmPose() {
  const armWrap = document.getElementById("arm-rod-wrap");
  if (!armWrap) return;

  if ((!pulledRecord && !currentPlayingTrackId && !isPlaying && !isBufferingState) || (!hasActivePlaybackSession && !isPlaying && !isBufferingState)) {
    tonearmEl.classList.remove("engaged", "paused");
    armWrap.style.setProperty("--arm-angle", `${ARM_REST_DEG}deg`);
    return;
  }

  const clamped = Math.max(0, Math.min(1, armProgressRatio));
  const angle = ARM_OUTER_GROOVE_DEG + clamped * ARM_TRAVEL_DEG;
  tonearmEl.classList.add("engaged");
  tonearmEl.classList.toggle("paused", !isPlaying && !isBufferingState);
  armWrap.style.setProperty("--arm-angle", `${angle.toFixed(2)}deg`);
}

function updateTonearmFromProgress(pos, dur) {
  if (isBufferingState) return; // Buffering must never move the arm backwards
  if (dur > 0) {
    armProgressRatio = Math.max(0, Math.min(1, pos / dur));
  }
  applyTonearmPose();
}

// Wrap applyVisualPlayState so vinyl spins ONLY while engine reports playing (and not buffering)
const _prevApplyVisualPlayState = applyVisualPlayState;
applyVisualPlayState = function(play, loading = false) {
  isBufferingState = Boolean(loading);
  if (play || loading) hasActivePlaybackSession = true;
  _prevApplyVisualPlayState(play, loading);
  const actuallySpinning = Boolean(play) && !Boolean(loading);
  vinylDiscEl.classList.toggle("playing", actuallySpinning);
  applyTonearmPose();
};

// Hook bridge progress, nowPlaying, and putRecordBack for exact tonearm kinematics
if (window.chrome && window.chrome.webview) {
  window.chrome.webview.addEventListener("message", (event) => {
    const msg = typeof event.data === "string" ? JSON.parse(event.data) : event.data;
    if (!msg || !msg.type) return;

    if (msg.type === "progress") {
      const pos = Number(msg.position) || 0;
      const dur = Number(msg.duration) || currentDuration || 0;
      updateTonearmFromProgress(pos, dur);
    } else if (msg.type === "nowPlaying") {
      if (!msg.track) {
        hasActivePlaybackSession = false;
        armProgressRatio = 0;
        applyVisualPlayState(false, false);
      } else {
        hasActivePlaybackSession = true;
        armProgressRatio = 0;
        applyTonearmPose();
      }
    }
  });
}

const _prevPutRecordBack = putRecordBack;
putRecordBack = function() {
  hasActivePlaybackSession = false;
  armProgressRatio = 0;
  applyTonearmPose();
  _prevPutRecordBack();
};

applyTonearmPose();
document.addEventListener("error", (e) => {
  const img = e.target;
  if (!img || img.tagName !== "IMG" || !img.src) return;
  const step = Number(img.dataset.errStep || "0");
  if (step === 0 && img.src.includes("i.ytimg.com/vi/") && img.src.includes("/maxresdefault.jpg")) {
    img.dataset.errStep = "1";
    img.src = img.src.replace("/maxresdefault.jpg", "/hqdefault.jpg");
  } else if (step <= 1 && img.src.includes("w1080-h1080")) {
    img.dataset.errStep = "2";
    img.src = img.src.replace("w1080-h1080", "w544-h544");
  } else if (step <= 2 && !img.src.includes("assets/cover-")) {
    img.dataset.errStep = "3";
    img.src = "assets/cover-0.webp";
  }
}, true);
// === Step 3: Configurable moods.json, Mood Result Count & Real Cover Dominant Spine Colours ===
let activeMoodLabel = "";



function updateMoodCountDisplay(count) {
  const el = document.getElementById("lwp-mood-count");
  if (!el) return;
  if (!activeMoodLabel) {
    el.textContent = "";
    return;
  }
  el.textContent = count > 0 ? `${activeMoodLabel} · ${count} TRACKS` : `${activeMoodLabel} · 0 TRACKS`;
}

async function initMoodChips() {
  const container = document.getElementById("lwp-moods");
  if (!container) return;
  let moods = [
    { label: "CHILL", query: "lofi chill beats" },
    { label: "ACOUSTIC", query: "acoustic unplugged" },
    { label: "AMBIENT", query: "ambient piano instrumental" },
    { label: "LATE NIGHT", query: "late night r&b soul" }
  ];
  try {
    const resp = await fetch("moods.json", { cache: "no-store" });
    if (resp.ok) {
      const parsed = await resp.json();
      if (Array.isArray(parsed) && parsed.length > 0) {
        moods = parsed.filter((m) => m && typeof m.label === "string" && typeof m.query === "string");
      }
    }
  } catch { }

  container.innerHTML = "";
  moods.forEach((m) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "lwp-mood";
    btn.textContent = m.label.toUpperCase();
    btn.dataset.query = m.query;
    btn.addEventListener("click", () => {
      activeMoodLabel = m.label.toUpperCase();
      container.querySelectorAll(".lwp-mood").forEach((b) => b.classList.toggle("active", b === btn));
      updateMoodCountDisplay(0);
      closeDrawer();
      searchInput.value = m.query;
      showStatus(`MOOD: ${activeMoodLabel}...`, true);
      if (pulledRecord) putRecordBack();
      postToHost({ type: "search", query: m.query });
    });
    container.appendChild(btn);
  });
}

// Clear active mood highlight when user types a manual search
searchInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && searchInput.value.trim()) {
    activeMoodLabel = "";
    document.querySelectorAll(".lwp-mood").forEach((b) => b.classList.remove("active"));
    updateMoodCountDisplay(0);
  }
});


// === Dynamic Taste-Driven Shelf, Live Recent Spins & Deck Controls ===
let hasManualSearchOrMood = false;
let liveRecentHistory = [];

function renderLeftRecentList(tracks) {
  const listEl = document.getElementById("lwp-recent-list");
  if (!listEl) return;
  const items = Array.isArray(tracks) ? tracks.slice(0, 4) : [];
  if (items.length === 0) {
    listEl.innerHTML = `<div class="lwp-recent-empty">No spins yet</div>`;
    return;
  }
  listEl.innerHTML = "";
  items.forEach((t, idx) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "lwp-recent-item";
    btn.title = `${t.title} — ${t.artist}`;
    btn.innerHTML =
      `<span class="lwp-recent-num">0${idx + 1}</span>` +
      `<span class="lwp-recent-title">${escapeHtml(t.title)}</span>`;
    btn.addEventListener("click", () => {
      const rec = {
        ...t,
        shelfIndex: 0,
        featuredIndex: 0,
        colour: t.colour || PALETTE[idx % PALETTE.length],
        height: 108,
        tilt: 0,
        isDemo: false
      };
      pullRecord(rec, true);
    });
    listEl.appendChild(btn);
  });
}

function recordLiveSpin(track) {
  if (!track || !track.id || !track.title) return;
  liveRecentHistory = [track, ...liveRecentHistory.filter((t) => t.id !== track.id)].slice(0, 8);
  renderLeftRecentList(liveRecentHistory);
}

document.getElementById("lwp-btn-shuffle")?.addEventListener("click", () => {
  postToHost({ type: "setShuffle", enabled: !queueState.shuffled });
});

document.getElementById("lwp-btn-repeat")?.addEventListener("click", () => {
  postToHost({ type: "cycleRepeat" });
});

searchInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && searchInput.value.trim()) {
    hasManualSearchOrMood = true;
  }
});

document.getElementById("lwp-moods")?.addEventListener("click", (e) => {
  if (e.target && e.target.closest(".lwp-mood")) {
    hasManualSearchOrMood = true;
  }
});

if (window.chrome && window.chrome.webview) {
  window.chrome.webview.addEventListener("message", (event) => {
    const msg = typeof event.data === "string" ? JSON.parse(event.data) : event.data;
    if (!msg || !msg.type) return;

    if (msg.type === "searchResults") {
      const count = Array.isArray(msg.tracks) ? deduplicateTracks(msg.tracks).length : 0;
      updateMoodCountDisplay(count);
    } else if (msg.type === "initialShelf" && Array.isArray(msg.tracks) && msg.tracks.length > 0) {
      if (!hasManualSearchOrMood) {
        focusedIndex = 0;
        buildCollection(msg.tracks);
        if (msg.query) showStatus(msg.query.toUpperCase(), false);
      }
    } else if (msg.type === "playlistTracks") {
      libraryViewState = { mode: "tracks", crateTitle: msg.title || "Playlist", crateTracks: Array.isArray(msg.tracks) ? msg.tracks : [] };
      if (activeDrawer === "library") renderLibraryDrawer();
    } else if (msg.type === "library") {
      libraryState.playlists = Array.isArray(msg.playlists) ? msg.playlists : [];
      if (activeDrawer === "library") {
        if (libraryViewState.mode === "tracks" && libraryViewState.crateTitle === "Liked Songs") libraryViewState.crateTracks = libraryState.liked || [];
        renderLibraryDrawer();
      }
      const recent = Array.isArray(msg.recent) ? msg.recent : [];
      if (recent.length > 0) {
        liveRecentHistory = recent.slice(0, 8);
        renderLeftRecentList(liveRecentHistory);
        if (!hasManualSearchOrMood && shelfRecords.length === 0) {
          buildCollection(recent);
        }
      }
    } else if (msg.type === "nowPlaying" && msg.track && msg.track.id) {
      recordLiveSpin(msg.track);
    } else if (msg.type === "queue") {
      if (activeDrawer === "queue") renderQueueDrawer();
      const shuffleBtn = document.getElementById("lwp-btn-shuffle");
      const repeatBtn = document.getElementById("lwp-btn-repeat");
      if (shuffleBtn) shuffleBtn.classList.toggle("active", Boolean(msg.shuffled));
      if (repeatBtn) {
        const mode = (msg.repeat || "off").toLowerCase();
        repeatBtn.classList.toggle("active", mode !== "off");
        repeatBtn.textContent = mode === "one" ? "REPEAT 1" : mode === "all" ? "REPEAT ALL" : "REPEAT";
      }
    }
  });

  postToHost({ type: "getInitialShelf" });
  postToHost({ type: "getLibrary" });
}


// === Step 4: Library Crates & Interactive Queue Manager ===
let libraryViewState = { mode: "crates", crateTitle: "", crateTracks: [] };
let showCreateCrateInput = false;

function renderLibraryDrawer() {
  if (!drawerListEl) return;
  drawerTitleEl.textContent = libraryViewState.mode === "crates"
    ? "LIBRARY · CRATES"
    : `CRATE · ${libraryViewState.crateTitle.toUpperCase()}`;

  if (libraryViewState.mode === "tracks") {
    const tracks = libraryViewState.crateTracks || [];
    const toolbar =
      `<div class="crate-toolbar">` +
      `<button type="button" class="crate-btn" id="btn-crate-back">← CRATES</button>` +
      `<span class="q-section-label">${tracks.length} TRACKS</span>` +
      `</div>`;

    if (tracks.length === 0) {
      drawerListEl.innerHTML = toolbar + `<div class="panel-empty">No tracks in this crate</div>`;
    } else {
      drawerListEl.innerHTML = toolbar;
      tracks.forEach((t, idx) => {
        const row = document.createElement("div");
        row.className = "drawer-row";
        row.innerHTML =
          `<img src="${escapeHtml(t.thumbUrl || t.coverUrl || "assets/cover-0.webp")}" alt="" />` +
          `<div class="drawer-meta"><div class="drawer-song">${escapeHtml(t.title)}</div><div class="drawer-artist">${escapeHtml(t.artist)}</div></div>`;
        row.addEventListener("click", () => {
          closeDrawer();
          pullRecord({
            ...t,
            shelfIndex: 0,
            featuredIndex: 0,
            colour: PALETTE[idx % PALETTE.length],
            height: 108,
            tilt: 0,
            isDemo: false
          }, true);
        });
        drawerListEl.appendChild(row);
      });
    }
    document.getElementById("btn-crate-back")?.addEventListener("click", () => {
      libraryViewState = { mode: "crates", crateTitle: "", crateTracks: [] };
      renderLibraryDrawer();
    });
    return;
  }

  const likedCount = (libraryState.liked || []).length;
  const playlists = Array.isArray(libraryState.playlists) ? libraryState.playlists : [];
  let html =
    `<div class="crate-toolbar">` +
    `<span class="q-section-label">${playlists.length + 1} CRATES</span>` +
    `<button type="button" class="crate-btn primary" id="btn-new-crate">+ NEW CRATE</button>` +
    `</div>`;

  if (showCreateCrateInput) {
    html +=
      `<div class="crate-create-box">` +
      `<input type="text" id="input-crate-name" placeholder="Crate name..." maxlength="40" />` +
      `<button type="button" class="crate-btn primary" id="btn-create-crate-submit">CREATE</button>` +
      `</div>`;
  }

  html += `<div class="crate-grid">`;
  html +=
    `<div class="crate-card" data-crate-type="liked">` +
    `<div class="crate-art"><div class="crate-art-placeholder">♥</div></div>` +
    `<div class="crate-name">Liked Songs</div>` +
    `<div class="crate-meta">${likedCount} TRACKS</div>` +
    `</div>`;

  playlists.forEach((pl, idx) => {
    html +=
      `<div class="crate-card" data-crate-type="playlist" data-pl-idx="${idx}">` +
      `<div class="crate-art">` +
      (pl.coverUrl ? `<img src="${escapeHtml(pl.coverUrl)}" alt="" />` : `<div class="crate-art-placeholder">♫</div>`) +
      `</div>` +
      `<div class="crate-name">${escapeHtml(pl.title)}</div>` +
      `<div class="crate-meta">${pl.trackCount || 0} TRACKS</div>` +
      `</div>`;
  });
  html += `</div>`;
  drawerListEl.innerHTML = html;

  document.getElementById("btn-new-crate")?.addEventListener("click", () => {
    showCreateCrateInput = !showCreateCrateInput;
    renderLibraryDrawer();
    if (showCreateCrateInput) document.getElementById("input-crate-name")?.focus();
  });

  const submitCreate = () => {
    const inp = document.getElementById("input-crate-name");
    const name = (inp?.value || "").trim();
    if (!name) return;
    showCreateCrateInput = false;
    postToHost({ type: "createPlaylist", title: name });
    renderLibraryDrawer();
  };
  document.getElementById("btn-create-crate-submit")?.addEventListener("click", submitCreate);
  document.getElementById("input-crate-name")?.addEventListener("keydown", (e) => {
    if (e.key === "Enter") submitCreate();
  });

  drawerListEl.querySelectorAll(".crate-card").forEach((card) => {
    card.addEventListener("click", () => {
      const ctype = card.getAttribute("data-crate-type");
      if (ctype === "liked") {
        libraryViewState = { mode: "tracks", crateTitle: "Liked Songs", crateTracks: libraryState.liked || [] };
        renderLibraryDrawer();
      } else if (ctype === "playlist") {
        const pl = playlists[Number(card.getAttribute("data-pl-idx"))];
        if (!pl) return;
        libraryViewState = { mode: "tracks", crateTitle: pl.title, crateTracks: [] };
        drawerTitleEl.textContent = `CRATE · ${pl.title.toUpperCase()}`;
        drawerListEl.innerHTML = `<div class="panel-empty">Opening crate...</div>`;
        postToHost({ type: "openPlaylist", id: pl.id });
      }
    });
  });
}

function renderQueueDrawer() {
  if (!drawerListEl) return;
  const items = queueState.items || [];
  const curIdx = typeof queueState.currentIndex === "number" ? queueState.currentIndex : -1;
  drawerTitleEl.textContent = `QUEUE · ${items.length} TRACKS`;
  const upcomingCount = curIdx >= 0 ? Math.max(0, items.length - curIdx - 1) : items.length;
  const toolbar =
    `<div class="crate-toolbar">` +
    `<span class="q-section-label">${upcomingCount > 0 ? `${upcomingCount} UP NEXT · DRAG TO REORDER` : "NO UPCOMING TRACKS"}</span>` +
    (upcomingCount > 0 ? `<button type="button" class="crate-btn" id="btn-queue-clear">CLEAR UP NEXT</button>` : ``) +
    `</div>`;

  if (items.length === 0) {
    drawerListEl.innerHTML = toolbar + `<div class="panel-empty">Queue is empty</div>`;
    return;
  }

  drawerListEl.innerHTML = toolbar;
  document.getElementById("btn-queue-clear")?.addEventListener("click", () => postToHost({ type: "queueClear" }));

  let dragFromUpcoming = -1;
  items.forEach((t, idx) => {
    const isCurrent = idx === curIdx;
    const isUpcoming = curIdx < 0 || idx > curIdx;
    const upcomingIdx = curIdx >= 0 ? idx - (curIdx + 1) : idx;
    const row = document.createElement("div");
    row.className = "drawer-row q-item" + (isCurrent ? " current" : "");
    row.draggable = isUpcoming && upcomingCount > 1;
    row.innerHTML =
      (isUpcoming ? `<span class="q-drag-handle" title="Drag to reorder">⋮⋮</span>` : `<span class="q-drag-handle">▶</span>`) +
      `<img src="${escapeHtml(t.thumbUrl || t.coverUrl || "assets/cover-0.webp")}" alt="" />` +
      `<div class="drawer-meta"><div class="drawer-song">${escapeHtml(t.title)}</div><div class="drawer-artist">${escapeHtml(t.artist)}</div></div>` +
      (isUpcoming && t.queueItemId ? `<button type="button" class="q-remove-btn" title="Remove from queue" aria-label="Remove">×</button>` : ``);

    row.addEventListener("click", (e) => {
      if (e.target.closest(".q-remove-btn")) return;
      if (t.queueItemId) postToHost({ type: "queueJump", itemId: t.queueItemId });
    });
    row.querySelector(".q-remove-btn")?.addEventListener("click", (e) => {
      e.stopPropagation();
      postToHost({ type: "queueRemove", itemId: t.queueItemId });
    });
    if (row.draggable) {
      row.addEventListener("dragstart", (e) => {
        dragFromUpcoming = upcomingIdx;
        row.classList.add("dragging");
        if (e.dataTransfer) e.dataTransfer.effectAllowed = "move";
      });
      row.addEventListener("dragover", (e) => { e.preventDefault(); row.classList.add("drag-over"); });
      row.addEventListener("dragleave", () => row.classList.remove("drag-over"));
      row.addEventListener("drop", (e) => {
        e.preventDefault();
        row.classList.remove("drag-over");
        if (dragFromUpcoming >= 0 && upcomingIdx >= 0 && dragFromUpcoming !== upcomingIdx) {
          postToHost({ type: "queueMove", from: dragFromUpcoming, to: upcomingIdx });
        }
        dragFromUpcoming = -1;
      });
      row.addEventListener("dragend", () => { row.classList.remove("dragging", "drag-over"); dragFromUpcoming = -1; });
    }
    drawerListEl.appendChild(row);
  });
}

openDrawer = function(mode) {
  try {
    document.body.classList.remove("gallery-focus", "cinema-mode");
    if (activeDrawer === mode) { closeDrawer(); return; }
    activeDrawer = mode;
    drawerPanelEl.classList.add("visible");
    btnLibrary.classList.toggle("active", mode === "library");
    btnQueue.classList.toggle("active", mode === "queue");
    if (mode === "library") {
      libraryViewState = { mode: "crates", crateTitle: "", crateTracks: [] };
      showCreateCrateInput = false;
      postToHost({ type: "getLibrary" });
      renderLibraryDrawer();
    } else if (mode === "queue") {
      postToHost({ type: "getQueue" });
      renderQueueDrawer();
    }
  } catch (err) {
    console.error("openDrawer error:", err);
  }
};
resetAmbientColor();
initMoodChips();
// === Smooth Horizontal Shelf Scroll & Auto-Center Pulled Spine ===
if (shelfLedgeEl) {
  shelfLedgeEl.addEventListener("wheel", (e) => {
    const delta = Math.abs(e.deltaY) > Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
    if (Math.abs(delta) > 2) {
      e.preventDefault();
      shelfLedgeEl.scrollLeft += delta;
    }
  }, { passive: false });
}

const _origPullForScroll = pullRecord;
pullRecord = function(rec, triggerEnginePlay) {
  _origPullForScroll(rec, triggerEnginePlay);
  if (shelfLedgeEl) shelfLedgeEl.scrollTop = 0;
  if (rec && typeof rec.shelfIndex === "number" && spineButtons[rec.shelfIndex] && shelfLedgeEl) {
    const btn = spineButtons[rec.shelfIndex];
    const targetLeft = btn.offsetLeft - (shelfLedgeEl.clientWidth / 2) + (btn.offsetWidth / 2);
    shelfLedgeEl.scrollTo({ left: Math.max(0, targetLeft), behavior: "smooth" });
  }
};
// === Unclipped Floating Spine Tooltip (Hover + Tap) ===
(function initFloatingSpineTooltip() {
  const hostEl = document.getElementById("canvas") || document.body;
  if (!hostEl || !shelfLedgeEl) return;

  const existing = document.getElementById("spine-floating-tip");
  if (existing) existing.remove();

  const tipEl = document.createElement("div");
  tipEl.id = "spine-floating-tip";
  hostEl.appendChild(tipEl);

  let hideTipTimer = null;

  function showSpineTip(btn) {
    const idx = spineButtons.indexOf(btn);
    const rec = idx >= 0 ? shelfRecords[idx] : null;
    if (!rec) return;

    clearTimeout(hideTipTimer);
    const zoom = parseFloat(hostEl.style.zoom || "1") || 1;
    const hostRect = hostEl.getBoundingClientRect();
    const btnRect = btn.getBoundingClientRect();

    const centerX = ((btnRect.left - hostRect.left) / zoom) + (btn.offsetWidth / 2);
    const topY = ((btnRect.top - hostRect.top) / zoom) - 10;
    const clampedX = Math.max(360, Math.min(1220, centerX));

    tipEl.style.left = `${clampedX.toFixed(1)}px`;
    tipEl.style.top = `${topY.toFixed(1)}px`;
    tipEl.innerHTML =
      `<div class="sft-title">${escapeHtml(rec.title)}</div>` +
      `<div class="sft-artist">${escapeHtml(rec.artist)}</div>`;
    tipEl.classList.add("visible");
  }

  function hideSpineTip(delay = 0) {
    clearTimeout(hideTipTimer);
    if (delay > 0) {
      hideTipTimer = setTimeout(() => tipEl.classList.remove("visible"), delay);
    } else {
      tipEl.classList.remove("visible");
    }
  }

  shelfLedgeEl.addEventListener("pointerover", (e) => {
    const btn = e.target.closest(".spine");
    if (btn) showSpineTip(btn);
  });

  shelfLedgeEl.addEventListener("pointerdown", (e) => {
    const btn = e.target.closest(".spine");
    if (btn) {
      showSpineTip(btn);
      hideSpineTip(2200);
    }
  });

  shelfLedgeEl.addEventListener("pointerleave", () => {
    hideSpineTip(120);
  });

  shelfLedgeEl.addEventListener("scroll", () => {
    hideSpineTip(0);
  }, { passive: true });
})();

// === Audited Wall <-> Shelf Palette & Active Record Sync ===
if (window.chrome && window.chrome.webview) {
  window.chrome.webview.addEventListener("message", (event) => {
    const msg = typeof event.data === "string" ? JSON.parse(event.data) : event.data;
    if (!msg || msg.type !== "nowPlaying" || !msg.track) return;

    const accent = msg.accentColor || (pulledRecord && pulledRecord.colour) || "#17181c";
    const ambient = msg.ambientColor || accent;

    if (pulledRecord && pulledRecord.id === msg.track.id) {
      pulledRecord.colour = accent;
      pulledRecord.ambientColor = ambient;
    }
    if (lastActiveRecord && lastActiveRecord.id === msg.track.id) {
      lastActiveRecord.colour = accent;
      lastActiveRecord.ambientColor = ambient;
    }
    const match = shelfRecords.find((r) => r.id === msg.track.id);
    if (match) {
      match.colour = accent;
      match.ambientColor = ambient;
      if (spineButtons[match.shelfIndex]) {
        spineButtons[match.shelfIndex].style.backgroundColor = accent;
        spineButtons[match.shelfIndex].style.color = isLightColor(accent) ? "#17181c" : "#f6f3ec";
      }
    }
    applyExactPalette(accent, ambient);
  });
}
// === Veyraq Minimal UI Polish ===
function syncFlipButtonVisibility() {
  if (!btnFlipSleeve) return;
  const show = Boolean(pulledRecord && pulledRecord.id && !pulledRecord.isDemo);
  btnFlipSleeve.classList.toggle("visible", show);
}
// === Veyraq Minimal Top Strip Polish ===
(function syncMinimalTopRoom() {
  if (typeof updateWindowActivity === "function") {
    updateWindowActivity();
  }
})();
// === Borderless Waveform Player Sync ===
(function initBorderlessWaveform() {
  const wf = document.getElementById("pc-waveform");
  const fill = document.getElementById("pc-bar-fill");
  const shuf = document.getElementById("btn-pc-shuffle");
  if (!wf) return;

  const heights = [
    26, 44, 62, 34, 74, 52, 86, 40, 68, 96, 58, 46, 80, 64, 38, 72, 54, 42,
    88, 60, 48, 76, 36, 66, 92, 50, 44, 70, 56, 32, 82, 48, 64, 38, 52, 28
  ];
  wf.innerHTML = heights
    .map((h) => `<span class="wf-bar" style="height:${h}%"></span>`)
    .join("");
  const bars = Array.from(wf.querySelectorAll(".wf-bar"));

  function syncBarsFromWidth() {
    const raw = fill ? parseFloat(fill.style.width || "0") : 0;
    const pct = Number.isFinite(raw) ? Math.max(0, Math.min(100, raw)) : 0;
    const activeCount = Math.round((pct / 100) * bars.length);
    for (let i = 0; i < bars.length; i++) {
      bars[i].classList.toggle("played", i < activeCount);
    }
  }

  if (fill) {
    new MutationObserver(syncBarsFromWidth).observe(fill, {
      attributes: true,
      attributeFilter: ["style"],
    });
  }
  syncBarsFromWidth();

  shuf?.addEventListener("click", (e) => {
    e.stopPropagation();
    document.getElementById("lwp-btn-shuffle")?.click();
  });

  if (window.chrome && window.chrome.webview) {
    window.chrome.webview.addEventListener("message", (event) => {
      const msg = typeof event.data === "string" ? JSON.parse(event.data) : event.data;
      if (msg && msg.type === "queue" && shuf) {
        shuf.classList.toggle("active", Boolean(msg.shuffled));
      }
    });
  }
})();
// === About Overlay Backdrop & Escape Close ===
(function initAboutOverlayClose() {
  const overlay = document.getElementById("about-page-overlay");
  const closeBtn = document.getElementById("about-page-close");
  if (!overlay) return;
  overlay.addEventListener("click", (e) => {
    if (e.target === overlay) closeBtn?.click();
  });
  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && overlay.classList.contains("open")) {
      e.preventDefault();
      closeBtn?.click();
    }
  });
})();
// === Single Deterministic Veyraq ABOUT Modal Controller ===
(function initSingleAboutController() {
  const oldPlaque = document.getElementById("console-3d-plaque");
  const overlay = document.getElementById("about-page-overlay");
  const closeBtn = document.getElementById("about-page-close");
  const checkBtn = document.getElementById("ap-check-update-btn");
  const statusEl = document.getElementById("ap-update-status");
  const verEl = document.getElementById("ap-version");
  const feedbackEl = document.getElementById("ap-update-feedback");
  const linkEl = document.getElementById("ap-release-link");

  if (!overlay) return;

  // Clone plaque button to strip any stale duplicate event listeners
  let plaque = oldPlaque;
  if (oldPlaque && oldPlaque.parentNode) {
    plaque = oldPlaque.cloneNode(true);
    oldPlaque.parentNode.replaceChild(plaque, oldPlaque);
  }

  function openAbout() {
    if (typeof closeDrawer === "function") closeDrawer();
    overlay.classList.add("open");
    postToHost({ type: "checkUpdate" });
  }

  function closeAbout() {
    overlay.classList.remove("open");
  }

  plaque?.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    openAbout();
  });

  closeBtn?.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    closeAbout();
  });

  overlay.addEventListener("click", (e) => {
    if (e.target === overlay) closeAbout();
  });

  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && overlay.classList.contains("open")) {
      e.preventDefault();
      closeAbout();
    }
  });

  checkBtn?.addEventListener("click", (e) => {
    e.stopPropagation();
    if (statusEl) statusEl.textContent = "CHECKING...";
    if (feedbackEl) feedbackEl.textContent = "Checking GitHub Releases...";
    postToHost({ type: "checkUpdate" });
  });

  window.chrome?.webview?.addEventListener("message", (event) => {
    const msg = typeof event.data === "string" ? JSON.parse(event.data) : event.data;
    if (!msg || (msg.type !== "updateInfo" && msg.type !== "updateStatus")) return;
    const cur = String(msg.current || msg.version || "0.4.3").replace(/^v/i, "");
    const lat = String(msg.latest || cur).replace(/^v/i, "");
    const parseVer = (v) => String(v).split(/[-+]/)[0].split(".").map((n) => parseInt(n, 10) || 0);
    const [la, lb, lc] = parseVer(lat);
    const [ca, cb, cc] = parseVer(cur);
    const hasUpdate = la > ca || (la === ca && (lb > cb || (lb === cb && lc > cc)));
    if (verEl) verEl.textContent = `v${cur}`;
    if (statusEl) statusEl.textContent = hasUpdate ? `UPDATE AVAILABLE · v${lat}` : "UP TO DATE";
    if (feedbackEl) {
      feedbackEl.textContent = hasUpdate
        ? `New GitHub release v${lat} is ready to download.`
        : `You are running the latest build (v${cur}) · Made by Tafeem.`;
    }
    if (linkEl && msg.url) {
      linkEl.href = String(msg.url);
      linkEl.hidden = false;
    }
  });
})();
// === Global Production Runtime Guard ===
window.addEventListener("unhandledrejection", (event) => {
  event.preventDefault();
});
// === Interactive Zine Turntable Platter Toggle ===
(function initZineTurntableToggle() {
  const plate = document.getElementById("ap-zine-turntable");
  if (!plate || plate.dataset.bound === "1") return;
  plate.dataset.bound = "1";
  plate.addEventListener("click", (e) => {
    e.stopPropagation();
    plate.classList.toggle("paused");
  });
})();

/* === Top-Header About Trigger Wiring === */
(function () {
  const legacyPlaque = document.getElementById("console-3d-plaque");
  const hudAboutBtn = document.getElementById("about-hud-btn");
  const brandGroup = document.querySelector(".brand-group");
  const openAbout = () => {
    if (legacyPlaque) legacyPlaque.click();
  };
  if (hudAboutBtn) hudAboutBtn.addEventListener("click", openAbout);
  if (brandGroup) {
    brandGroup.style.cursor = "pointer";
    brandGroup.title = "About Veyraq";
    brandGroup.addEventListener("click", openAbout);
  }
})();

/* === Realistic Collector Vinyl & Archival Spine Edition === */
(function () {
  const editions = [
    { bg: "#5C222B", side: "#3D151B", fg: "#F6F2EA", w: 19, h: 106 }, // Archival Burgundy
    { bg: "#1D2D42", side: "#111B29", fg: "#F4F1EA", w: 20, h: 112 }, // Midnight Prussian
    { bg: "#9A4B36", side: "#6E3323", fg: "#FBF7F0", w: 18, h: 109 }, // Warm Terracotta
    { bg: "#223B31", side: "#14261F", fg: "#F3F1EB", w: 19, h: 114 }, // Deep Botanical
    { bg: "#B58A3E", side: "#846227", fg: "#181715", w: 17, h: 92  }, // Burnished Ochre
    { bg: "#2A4C56", side: "#1B333B", fg: "#F4F2EC", w: 19, h: 108 }, // Nordic Slate
    { bg: "#49293F", side: "#301A29", fg: "#F6F2EC", w: 20, h: 115 }, // Velvet Aubergine
    { bg: "#4E5F4C", side: "#354234", fg: "#F5F3ED", w: 18, h: 105 }, // Muted Sage
    { bg: "#7B3E2A", side: "#54281A", fg: "#FAF6EE", w: 18, h: 101 }, // Burnt Sienna
    { bg: "#263D5E", side: "#18283E", fg: "#F4F2EC", w: 20, h: 111 }, // Archival Cobalt
    { bg: "#DDD5C7", side: "#B9B0A0", fg: "#1A1917", w: 17, h: 98  }, // Raw Travertine Linen
    { bg: "#1E2025", side: "#101114", fg: "#EFECE4", w: 21, h: 113 }  // Matte Obsidian
  ];

  const applyRealisticSpines = () => {
    const spines = document.querySelectorAll("#shelf-ledge .spine");
    spines.forEach((el, idx) => {
      const ed = editions[idx % editions.length];
      el.style.setProperty("background-color", ed.bg, "important");
      el.style.setProperty("color", ed.fg, "important");
      el.style.setProperty("width", `${ed.w}px`, "important");
      el.style.setProperty("height", `${ed.h}px`, "important");
      el.style.setProperty("--book-side", ed.side);
    });
  };

  const shelf = document.getElementById("shelf-ledge");
  if (shelf) {
    new MutationObserver(applyRealisticSpines).observe(shelf, { childList: true });
    applyRealisticSpines();
  }
})();

/* === Startup Jellyfish Intro Overlay Transition === */
(function () {
  const overlay = document.getElementById("veyraq-intro-overlay");
  if (!overlay) return;
  const dismissIntro = (targetView) => {
    if (overlay.classList.contains("leaving")) return;
    overlay.classList.add("leaving");
    if (targetView === "shelf") {
      const shelfBtn = document.getElementById("btn-shelf");
      if (shelfBtn) shelfBtn.click();
    }
    setTimeout(() => {
      overlay.remove();
    }, 900);
  };
  window.addEventListener("message", (event) => {
    if (event.data && event.data.type === "enterVeyraqRoom") {
      dismissIntro(event.data.view);
    }
  });
})();

/* === Notify Startup Intro When C# Backend Is Ready === */
(function () {
  let notified = false;
  const notifyIntroReady = () => {
    if (notified) return;
    notified = true;
    const frame = document.getElementById("veyraq-intro-frame");
    if (frame && frame.contentWindow) {
      frame.contentWindow.postMessage({ type: "veyraqBackendReady" }, "*");
    }
  };
  if (window.chrome && window.chrome.webview) {
    window.chrome.webview.addEventListener("message", (event) => {
      const msg = typeof event.data === "string" ? JSON.parse(event.data) : event.data;
      if (msg && (msg.type === "tracks" || msg.type === "library" || msg.type === "nowPlaying")) {
        notifyIntroReady();
      }
    });
  }
  setTimeout(notifyIntroReady, 4500);
})();

// Apple-grade damped 3D magnetic parallax tilt on active record sleeve
(function initAppleSleeveParallax() {
  const sleeve = document.getElementById("active-sleeve");
  if (!sleeve || sleeve.dataset.appleParallaxBound) return;
  sleeve.dataset.appleParallaxBound = "1";

  let targetRx = 0, targetRy = 0, curRx = 0, curRy = 0, rafId = 0;
  function tick() {
    curRx += (targetRx - curRx) * 0.16;
    curRy += (targetRy - curRy) * 0.16;
    if (Math.abs(targetRx - curRx) < 0.02 && Math.abs(targetRy - curRy) < 0.02 && targetRx === 0 && targetRy === 0) {
      sleeve.style.transform = "";
      rafId = 0;
      return;
    }
    sleeve.style.transform = `perspective(900px) rotateX(${curRx.toFixed(2)}deg) rotateY(${curRy.toFixed(2)}deg) translate3d(0, -2px, 0)`;
    rafId = requestAnimationFrame(tick);
  }

  sleeve.addEventListener("pointermove", (e) => {
    const r = sleeve.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const nx = ((e.clientX - r.left) / r.width) - 0.5;
    const ny = ((e.clientY - r.top) / r.height) - 0.5;
    targetRy = nx * 7.5;
    targetRx = -ny * 7.5;
    if (!rafId) rafId = requestAnimationFrame(tick);
  }, { passive: true });

  sleeve.addEventListener("pointerleave", () => {
    targetRx = 0;
    targetRy = 0;
    if (!rafId) rafId = requestAnimationFrame(tick);
  }, { passive: true });
})();
/* === Gatefold Book Opening & Curved Shelf Arc Controller === */
(function initGatefoldBookAndCurvedArc() {
  const shelf = document.getElementById("shelf-ledge");
  const sleeve = document.getElementById("active-sleeve");
  const disc = document.getElementById("vinyl-disc");
  if (!shelf || !sleeve || !disc) return;

  function updateCurvedShelfArc() {
    const spines = Array.from(shelf.querySelectorAll(".spine"));
    if (!spines.length) return;
    const viewCenter = shelf.scrollLeft + (shelf.clientWidth / 2);
    const halfSpan = Math.max(1, shelf.clientWidth / 2);

    spines.forEach((sp) => {
      const spCenter = sp.offsetLeft + (sp.offsetWidth / 2);
      const norm = Math.max(-1.25, Math.min(1.25, (spCenter - viewCenter) / halfSpan));
      const ry = (-norm * 22).toFixed(1);
      const z = (-Math.abs(norm) * 26).toFixed(1);
      const y = (Math.pow(Math.abs(norm), 1.6) * 7).toFixed(1);
      sp.style.setProperty("--arc-ry", `${ry}deg`);
      sp.style.setProperty("--arc-z", `${z}px`);
      sp.style.setProperty("--arc-y", `${y}px`);
    });
  }

  shelf.addEventListener("scroll", updateCurvedShelfArc, { passive: true });
  new MutationObserver(updateCurvedShelfArc).observe(shelf, { childList: true });
  updateCurvedShelfArc();

  // Choreograph: Book arrives -> Gatefold cover swings open -> CD glides out -> Song starts
  const _basePull = pullRecord;
  pullRecord = function (rec, triggerEnginePlay) {
    sleeve.classList.remove("book-open");
    _basePull(rec, triggerEnginePlay);
    updateCurvedShelfArc();

    // Step 1 (360ms): Gatefold front cover swings open on left spine hinge
    setTimeout(() => {
      if (pulledRecord && pulledRecord.id === rec.id) {
        sleeve.classList.add("book-open");
      }
    }, 360);

    // Step 2 (540ms): CD slides out smoothly from the opened gatefold pocket
    setTimeout(() => {
      if (pulledRecord && pulledRecord.id === rec.id) {
        disc.classList.add("out");
      }
    }, 540);
  };

  const _basePutBack = putRecordBack;
  putRecordBack = function () {
    disc.classList.remove("out", "playing");
    sleeve.classList.remove("book-open");
    setTimeout(() => {
      _basePutBack();
      updateCurvedShelfArc();
    }, 240);
  };
})();

/* === Leon Vasari Book Clip-Path Expansion & Ink-Blot Controller === */
(function initLeonVasariBookSheet() {
  const shelf = document.getElementById("shelf-ledge");
  const sheet = document.getElementById("book-detail-sheet");
  const closeBtn = document.getElementById("bds-close");
  const roomBtn = document.getElementById("bds-room-btn");
  const playBtn = document.getElementById("bds-play-btn");
  const playRing = document.getElementById("bds-play-ring");
  const posterWrap = document.getElementById("bds-poster-wrap");
  if (!shelf || !sheet) return;

  let activeBookEl = null;
  let sheetAnims = [];
  let isClosing = false;

  function syncSheetPlayUi() {
    sheet.classList.toggle("playing", Boolean(isPlaying));
    if (playBtn) {
      playBtn.textContent = isPlaying ? "❚❚ PLAYING IN ROOM" : "▶ PAUSED — RESUME";
    }
    const rPause = document.getElementById("bds-ring-pause");
    const rPlay = document.getElementById("bds-ring-play");
    if (rPause) rPause.style.display = isPlaying ? "block" : "none";
    if (rPlay) rPlay.style.display = isPlaying ? "none" : "block";
  }

  function getSpineClipRect(el) {
    const vw = window.innerWidth || 1600;
    const vh = window.innerHeight || 900;
    const shelfRect = shelf.getBoundingClientRect();
    if (!el || !shelfRect.width) {
      return `inset(${Math.round(vh * 0.62)}px ${Math.round(vw * 0.49)}px ${Math.round(vh * 0.25)}px ${Math.round(vw * 0.49)}px round 3px)`;
    }
    const r = el.getBoundingClientRect();
    const clampedLeft = Math.max(shelfRect.left + 8, Math.min(shelfRect.right - 24, r.left));
    const clampedRight = Math.max(clampedLeft + 18, Math.min(shelfRect.right - 6, r.right));
    const top = Math.max(0, r.top).toFixed(1);
    const right = Math.max(0, vw - clampedRight).toFixed(1);
    const bottom = Math.max(0, vh - r.bottom).toFixed(1);
    const left = Math.max(0, clampedLeft).toFixed(1);
    return `inset(${top}px ${right}px ${bottom}px ${left}px round 3px)`;
  }

  function openBookSheet(rec, bookBtn) {
    isClosing = false;
    activeBookEl = bookBtn;
    sheetAnims.forEach((a) => { try { a.cancel(); } catch (_) {} });
    sheetAnims = [];

    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const coverSrc = rec.coverUrl || rec.thumbUrl || "assets/cover-0.webp";
    const ed = formatEditorialTitle(rec.title, rec.album);

    document.getElementById("bds-artist").textContent = rec.artist || "VEYRAQ ARCHIVE";
    document.getElementById("bds-title").textContent = ed.headline || rec.title;

    const rawAlbum = (ed.subtitlePrefix || rec.album || "").trim();
    const cleanTitle = (ed.headline || rec.title || "").trim();
    const editionLabel = rawAlbum && rawAlbum.toLowerCase() !== cleanTitle.toLowerCase()
      ? rawAlbum
      : "SINGLE EDITION";

    const metaParts = [
      editionLabel,
      rec.year ? String(rec.year) : "",
      rec.duration ? formatTime(rec.duration) : ""
    ].filter(Boolean);
    document.getElementById("bds-meta").textContent = metaParts.join(" — ");
    document.getElementById("bds-desc").textContent =
      `Archival sound edition by ${rec.artist}. Selected directly from the shelf — streaming lossless master audio with synced wall lyrics.`;

    const liveLyricEl = document.getElementById("bds-live-lyric");
    if (liveLyricEl) liveLyricEl.textContent = "Streaming lossless master audio...";

    const posterImg = document.getElementById("bds-poster-img");
    const discImg = document.getElementById("bds-disc-img");
    if (posterImg) posterImg.setAttribute("href", coverSrc);
    if (discImg) discImg.src = coverSrc;

    const blots = Array.from(sheet.querySelectorAll(".bds-blot"));
    const delays = [0, 120, 220, 300, 360, 420, 180];
    blots.forEach((c) => c.setAttribute("r", "0"));

    const lines = Array.from(sheet.querySelectorAll(".bds-line"));
    lines.forEach((ln) => {
      ln.style.transform = reduced ? "translateY(0)" : "translateY(115%)";
    });

    sheet.hidden = false;
    sheet.classList.remove("open", "closing");
    const startClip = getSpineClipRect(bookBtn);
    sheet.style.clipPath = reduced ? "inset(0px 0px 0px 0px round 0px)" : startClip;

    const clipAnim = sheet.animate(
      [
        { clipPath: startClip, transform: "scale(0.992)" },
        { clipPath: "inset(0px 0px 0px 0px round 0px)", transform: "scale(1)" }
      ],
      {
        duration: reduced ? 1 : 980,
        easing: "cubic-bezier(0.76, 0, 0.18, 1)",
        fill: "forwards"
      }
    );
    sheetAnims.push(clipAnim);

    requestAnimationFrame(() => {
      sheet.classList.add("open");
      syncSheetPlayUi();
    });

    lines.forEach((ln, i) => {
      const textAnim = ln.animate(
        [
          { transform: "translateY(115%)" },
          { transform: "translateY(0%)" }
        ],
        {
          duration: reduced ? 1 : 840,
          delay: reduced ? 0 : 540 + i * 65,
          easing: "cubic-bezier(0.2, 0.8, 0.2, 1)",
          fill: "forwards"
        }
      );
      sheetAnims.push(textAnim);
    });

    blots.forEach((circle, i) => {
      const blotAnim = circle.animate(
        [
          { r: "0px" },
          { r: "520px" }
        ],
        {
          duration: reduced ? 1 : 1180,
          delay: reduced ? 0 : 460 + (delays[i] || 0),
          easing: "cubic-bezier(0.22, 1, 0.36, 1)",
          fill: "forwards"
        }
      );
      blotAnim.onfinish = () => circle.setAttribute("r", "520");
      sheetAnims.push(blotAnim);
    });

    pullRecord(rec, true);
  }

  function closeBookSheet() {
    if (sheet.hidden || isClosing) return;
    isClosing = true;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    sheetAnims.forEach((a) => { try { a.cancel(); } catch (_) {} });
    sheetAnims = [];

    const endClip = getSpineClipRect(activeBookEl);
    sheet.style.clipPath = "inset(0px 0px 0px 0px round 0px)";
    sheet.classList.add("closing");
    sheet.classList.remove("open");

    const lines = Array.from(sheet.querySelectorAll(".bds-line"));
    lines.forEach((ln, i) => {
      ln.style.transform = "translateY(0%)";
      const revText = ln.animate(
        [
          { transform: "translateY(0%)" },
          { transform: "translateY(115%)" }
        ],
        {
          duration: reduced ? 1 : 280,
          delay: reduced ? 0 : Math.max(0, (lines.length - 1 - i) * 24),
          easing: "cubic-bezier(0.4, 0, 0.2, 1)",
          fill: "forwards"
        }
      );
      sheetAnims.push(revText);
    });

    const blots = Array.from(sheet.querySelectorAll(".bds-blot"));
    blots.forEach((circle, i) => {
      circle.setAttribute("r", "520");
      const revBlot = circle.animate(
        [
          { r: "520px" },
          { r: "0px" }
        ],
        {
          duration: reduced ? 1 : 420,
          delay: reduced ? 0 : 40 + i * 20,
          easing: "cubic-bezier(0.4, 0, 0.2, 1)",
          fill: "forwards"
        }
      );
      sheetAnims.push(revBlot);
    });

    const revClip = sheet.animate(
      [
        { clipPath: "inset(0px 0px 0px 0px round 0px)", transform: "scale(1)" },
        { clipPath: endClip, transform: "scale(0.985)" }
      ],
      {
        duration: reduced ? 1 : 820,
        delay: reduced ? 0 : 120,
        easing: "cubic-bezier(0.76, 0, 0.18, 1)",
        fill: "forwards"
      }
    );
    revClip.onfinish = () => {
      sheetAnims.forEach((a) => { try { a.cancel(); } catch (_) {} });
      sheetAnims = [];
      sheet.classList.remove("closing", "playing");
      sheet.hidden = true;
      isClosing = false;
    };
    sheetAnims.push(revClip);
  }

  posterWrap?.addEventListener("pointermove", (e) => {
    const r = posterWrap.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const nx = ((e.clientX - r.left) / r.width) - 0.5;
    const ny = ((e.clientY - r.top) / r.height) - 0.5;
    posterWrap.style.transform = `perspective(1000px) rotateX(${(-ny * 6).toFixed(2)}deg) rotateY(${(nx * 6).toFixed(2)}deg)`;
  }, { passive: true });

  posterWrap?.addEventListener("pointerleave", () => {
    posterWrap.style.transform = "";
  }, { passive: true });

  const _origVisualStateForSheet = applyVisualPlayState;
  applyVisualPlayState = function (play, loading = false) {
    _origVisualStateForSheet(play, loading);
    if (!sheet.hidden) syncSheetPlayUi();
  };

  const _origSyncLyricsForSheet = syncLyricsAtClock;
  syncLyricsAtClock = function (rawPos) {
    _origSyncLyricsForSheet(rawPos);
    if (sheet.hidden) return;
    const activeLine = document.querySelector("#lyrics-scroll .lyric-line.active");
    const liveEl = document.getElementById("bds-live-lyric");
    if (liveEl && activeLine && activeLine.textContent.trim()) {
      liveEl.textContent = activeLine.textContent.trim();
    }
  };

  shelf.addEventListener("click", (e) => {
    const btn = e.target.closest(".spine");
    if (!btn) return;
    e.stopImmediatePropagation();
    const idx = spineButtons.indexOf(btn);
    const rec = idx >= 0 ? shelfRecords[idx] : null;
    if (rec) openBookSheet(rec, btn);
  }, true);

  closeBtn?.addEventListener("click", closeBookSheet);
  roomBtn?.addEventListener("click", closeBookSheet);
  playBtn?.addEventListener("click", () => { togglePlayback(); syncSheetPlayUi(); });
  playRing?.addEventListener("click", () => { togglePlayback(); syncSheetPlayUi(); });

  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !sheet.hidden) {
      e.preventDefault();
      e.stopImmediatePropagation();
      closeBookSheet();
    }
  }, true);
})();