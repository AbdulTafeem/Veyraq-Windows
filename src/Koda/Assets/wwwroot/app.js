const PALETTE = [
  "#f2d312", "#2c8c84", "#e7c2c3", "#ee4f4d", "#18181a", "#d65f2a",
  "#222a6c", "#d61f5b", "#b6995c", "#c5141d", "#3d6b8e", "#8a9a5b",
  "#e08a2e", "#5c4a3d", "#1f4e5f", "#d9a441", "#b23a48", "#6a3d9a"
];

const DEMO_TRACKS = [
  { id: "", title: "Cautionary Bloom", artist: "Odessa Vale", album: "Cautionary Bloom", year: 2017, duration: 214, coverUrl: "assets/cover-0.webp", colour: "#f2d312", isDemo: true },
  { id: "", title: "Salt Arcade", artist: "The Paper Moths", album: "Salt Arcade", year: 2011, duration: 198, coverUrl: "assets/cover-1.webp", colour: "#d8ccb0", isDemo: true },
  { id: "", title: "Mesa Hours", artist: "Lumen Kato", album: "Mesa Hours", year: 2019, duration: 242, coverUrl: "assets/cover-2.webp", colour: "#2c8c84", isDemo: true },
  { id: "", title: "Slow Orbit", artist: "Wren Halloway", album: "Slow Orbit", year: 2021, duration: 185, coverUrl: "assets/cover-3.webp", colour: "#e7c2c3", isDemo: true },
  { id: "", title: "Third Summer", artist: "Kid Meridian", album: "Third Summer", year: 2016, duration: 206, coverUrl: "assets/cover-4.webp", colour: "#ee4f4d", isDemo: true },
  { id: "", title: "Profile in Grey", artist: "Imani Rhodes", album: "Profile in Grey", year: 2014, duration: 231, coverUrl: "assets/cover-5.webp", colour: "#18181a", isDemo: true },
  { id: "", title: "Kaleido", artist: "Sable Arcade", album: "Kaleido", year: 2009, duration: 192, coverUrl: "assets/cover-6.webp", colour: "#d65f2a", isDemo: true },
  { id: "", title: "Night Swim", artist: "Nova Tern", album: "Night Swim", year: 2022, duration: 224, coverUrl: "assets/cover-7.webp", colour: "#222a6c", isDemo: true },
  { id: "", title: "Soft Machines", artist: "Halcyon Dept", album: "Soft Machines", year: 2018, duration: 210, coverUrl: "assets/cover-8.webp", colour: "#d61f5b", isDemo: true },
  { id: "", title: "Field Recordings", artist: "Marlo Finch", album: "Field Recordings", year: 2013, duration: 179, coverUrl: "assets/cover-9.webp", colour: "#b6995c", isDemo: true },
  { id: "", title: "Red Room", artist: "Ottoline", album: "Red Room", year: 2020, duration: 203, coverUrl: "assets/cover-10.webp", colour: "#c5141d", isDemo: true },
  { id: "", title: "Static Bloom", artist: "Glass Canyon", album: "Static Bloom", year: 2015, duration: 218, coverUrl: "assets/cover-11.webp", colour: "#0d0d0f", isDemo: true }
];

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

function formatTime(sec) {
  const s = Math.max(0, Math.floor(sec || 0));
  const m = Math.floor(s / 60);
  const rem = String(s % 60).padStart(2, "0");
  return `${m}:${rem}`;
}

function extractDominantColor(url, fallbackHex, callback) {
  if (!url) {
    callback(fallbackHex);
    return;
  }
  const img = new Image();
  img.crossOrigin = "anonymous";
  img.onload = () => {
    try {
      const c = document.createElement("canvas");
      c.width = 24;
      c.height = 24;
      const ctx = c.getContext("2d");
      ctx.drawImage(img, 0, 0, 24, 24);
      const data = ctx.getImageData(0, 0, 24, 24).data;
      let r = 0, g = 0, b = 0, count = 0;
      for (let i = 0; i < data.length; i += 16) {
        const pr = data[i], pg = data[i + 1], pb = data[i + 2];
        const lum = 0.299 * pr + 0.587 * pg + 0.114 * pb;
        if (lum > 24 && lum < 235) {
          r += pr; g += pg; b += pb; count++;
        }
      }
      if (count > 0) {
        const hex = "#" + [r, g, b].map(v => Math.round(v / count).toString(16).padStart(2, "0")).join("");
        callback(hex);
      } else {
        callback(fallbackHex);
      }
    } catch {
      callback(fallbackHex);
    }
  };
  img.onerror = () => callback(fallbackHex);
  img.src = url;
}

let shelfRecords = [];
let featuredRecords = [];
let focusedIndex = 0;
let pulledRecord = null;
let isPlaying = false;
let currentDuration = 0;
let spineButtons = [];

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
  const scale = Math.max(vw / 1600, vh / 893);
  canvasEl.style.transform = `translate(-50%, -50%) scale(${scale})`;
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

function buildCollection(rawTracks) {
  const base = rawTracks && rawTracks.length > 0 ? rawTracks : DEMO_TRACKS;
  const expanded = [];
  for (let i = 0; i < 44; i++) {
    const src = base[i % base.length];
    const colour = src.colour || PALETTE[i % PALETTE.length];
    expanded.push({
      ...src,
      shelfIndex: i,
      featuredIndex: i < 12 ? i : (i % Math.min(12, base.length)),
      colour,
      height: 101 + ((i * 7 + 3) % 11),
      tilt: (((i * 19) % 17) - 8) * 0.1
    });
  }
  shelfRecords = expanded;
  featuredRecords = expanded.slice(0, Math.min(12, base.length));
  renderCoverRow();
  renderShelfSpines();
}

function renderCoverRow() {
  coverTrackEl.innerHTML = "";
  focusedIndex = Math.min(focusedIndex, Math.max(0, featuredRecords.length - 1));

  featuredRecords.forEach((rec, idx) => {
    const card = document.createElement("div");
    card.className = "cover-item" + (idx === focusedIndex ? " focused" : "");
    card.style.backgroundColor = rec.colour;

    const img = document.createElement("img");
    img.src = rec.coverUrl || "assets/cover-0.webp";
    img.alt = `${rec.title} by ${rec.artist}`;
    img.draggable = false;
    card.appendChild(img);

    card.addEventListener("click", () => {
      if (pulledRecord) return;
      if (focusedIndex === idx) {
        pullRecord(rec, true);
      } else {
        setFocusCover(idx);
      }
    });
    coverTrackEl.appendChild(card);
  });

  setFocusCover(focusedIndex);
}

function setFocusCover(idx) {
  if (featuredRecords.length === 0) return;
  focusedIndex = Math.max(0, Math.min(featuredRecords.length - 1, idx));
  coverTrackEl.querySelectorAll(".cover-item").forEach((el, i) => {
    el.classList.toggle("focused", i === focusedIndex);
  });
  const offsetX = (1025 / 2) - (focusedIndex * 129 + 22 + 60);
  coverTrackEl.style.transform = `translateX(${offsetX}px)`;

  const cur = featuredRecords[focusedIndex];
  focusCaptionEl.innerHTML =
    `<div class="cap-artist">${cur.artist}</div>` +
    `<div class="cap-title">${cur.title} <span class="cap-year">${cur.year || ""}</span></div>`;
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
    btn.style.transform = `rotate(${rec.tilt}deg)`;
    btn.setAttribute("aria-label", `${rec.title} by ${rec.artist}`);
    btn.innerHTML =
      `<div class="spine-tooltip"><div class="tt-title">${rec.title}</div><div class="tt-artist">${rec.artist}</div></div>` +
      `<div class="spine-text"><span class="spine-title">${rec.title}</span><span class="spine-artist">${rec.artist}</span></div>` +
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
let dragStartX = 0;
let dragging = false;
let wheelLock = false;

coverStageEl.addEventListener("pointerdown", (e) => {
  if (pulledRecord) return;
  dragging = true;
  dragStartX = e.clientX;
  coverTrackEl.classList.add("dragging");
});

window.addEventListener("pointerup", (e) => {
  if (!dragging) return;
  dragging = false;
  coverTrackEl.classList.remove("dragging");
  const dx = e.clientX - dragStartX;
  if (Math.abs(dx) > 36) {
    const steps = Math.round(-dx / 129) || (dx < 0 ? 1 : -1);
    setFocusCover(focusedIndex + steps);
  }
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
const shelfHintEl = document.getElementById("shelf-hint");
const activeSleeveEl = document.getElementById("active-sleeve");
const vinylDiscEl = document.getElementById("vinyl-disc");
const tonearmEl = document.getElementById("tonearm");
const titleBlockEl = document.getElementById("title-block");
const playerCardEl = document.getElementById("player-card");

let timers = [];
function clearTimers() { timers.forEach(clearTimeout); timers = []; }

function applyAccentColor(hex) {
  document.documentElement.style.setProperty("--accent", hex);
}

function pullRecord(rec, triggerEnginePlay) {
  clearTimers();
  applyVisualPlayState(false);

  spineButtons.forEach((b, i) => b.classList.toggle("pulled", i === rec.shelfIndex));
  pulledRecord = rec;
  if (typeof rec.featuredIndex === "number") setFocusCover(rec.featuredIndex);

  btnWall.classList.remove("active");
  btnWall.setAttribute("aria-selected", "false");
  btnShelf.classList.add("active");
  btnShelf.setAttribute("aria-selected", "true");
  coverStageEl.classList.add("hidden-out");
  shelfHintEl.classList.add("hidden");

  vinylDiscEl.classList.remove("out", "playing");
  tonearmEl.classList.remove("visible", "engaged");

  const coverSrc = rec.coverUrl || "assets/cover-0.webp";
  activeSleeveEl.style.backgroundColor = rec.colour;
  activeSleeveEl.innerHTML = "";
  const sImg = document.createElement("img");
  sImg.src = coverSrc;
  sImg.alt = rec.title;
  activeSleeveEl.appendChild(sImg);

  applyAccentColor(rec.colour);
  extractDominantColor(coverSrc, rec.colour, (dominant) => {
    if (pulledRecord && pulledRecord.shelfIndex === rec.shelfIndex) {
      applyAccentColor(dominant);
    }
  });

  document.getElementById("tb-artist").textContent = rec.artist;
  document.getElementById("tb-title").textContent = rec.title;
  document.getElementById("tb-meta").textContent =
    `${rec.album || rec.title} · ${rec.year || "LP"} · ${formatTime(rec.duration)}`;

  const thumb = document.getElementById("pc-thumb");
  thumb.style.backgroundColor = rec.colour;
  thumb.src = coverSrc;
  document.getElementById("pc-album").textContent = rec.title;
  document.getElementById("pc-track").textContent = rec.artist;
  currentDuration = rec.duration || 0;
  document.getElementById("pc-pos").textContent = "0:00";
  document.getElementById("pc-dur").textContent = formatTime(currentDuration);
  document.getElementById("pc-bar-fill").style.width = "0%";

  const spineCenterX = (420 - 240) + rec.shelfIndex * 18.3 + 8.7;
  const targetCenterX = (1025 / 2) - 30;
  const dx = spineCenterX - targetCenterX;
  const dy = (669 - 62) - (106 + 260);
  const sx = 17.4 / 260;
  const sy = rec.height / 260;

  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  activeSleeveEl.classList.add("visible");
  activeSleeveEl.animate([
    { transform: `translate(${dx}px, ${dy}px) scale(${sx}, ${sy})`, filter: "brightness(0.7)" },
    { offset: 0.48, transform: `translate(${dx * 0.22}px, ${dy * 0.14}px) scale(0.28, 0.88)`, filter: "brightness(0.9)" },
    { transform: "translate(0px, 0px) scale(1, 1)", filter: "brightness(1)" }
  ], {
    duration: reduced ? 1 : 760,
    easing: "cubic-bezier(0.3, 0.7, 0.2, 1)",
    fill: "forwards"
  });

  timers.push(setTimeout(() => {
    vinylDiscEl.classList.add("out");
    tonearmEl.classList.add("visible");
    titleBlockEl.classList.add("visible");
    playerCardEl.classList.add("visible");
  }, reduced ? 1 : 580));

  if (triggerEnginePlay) {
    if (rec.id && !rec.isDemo) {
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
  postToHost({ type: "pause" });
  applyVisualPlayState(false);

  const rec = pulledRecord;
  vinylDiscEl.classList.remove("out", "playing");
  tonearmEl.classList.remove("visible", "engaged");
  titleBlockEl.classList.remove("visible");
  playerCardEl.classList.remove("visible");

  const spineCenterX = (420 - 240) + rec.shelfIndex * 18.3 + 8.7;
  const targetCenterX = (1025 / 2) - 30;
  const dx = spineCenterX - targetCenterX;
  const dy = (669 - 62) - (106 + 260);
  const sx = 17.4 / 260;
  const sy = rec.height / 260;
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  timers.push(setTimeout(() => {
    const anim = activeSleeveEl.animate([
      { transform: "translate(0px, 0px) scale(1, 1)", filter: "brightness(1)" },
      { transform: `translate(${dx}px, ${dy}px) scale(${sx}, ${sy})`, filter: "brightness(0.7)" }
    ], {
      duration: reduced ? 1 : 480,
      easing: "cubic-bezier(0.3, 0.7, 0.2, 1)",
      fill: "forwards"
    });
    anim.onfinish = () => {
      activeSleeveEl.classList.remove("visible");
      spineButtons.forEach(b => b.classList.remove("pulled"));
      pulledRecord = null;
      btnShelf.classList.remove("active");
      btnShelf.setAttribute("aria-selected", "false");
      btnWall.classList.add("active");
      btnWall.setAttribute("aria-selected", "true");
      coverStageEl.classList.remove("hidden-out");
      shelfHintEl.classList.remove("hidden");
    };
  }, reduced ? 1 : 180));
}

function applyVisualPlayState(play) {
  isPlaying = Boolean(play);
  vinylDiscEl.classList.toggle("playing", isPlaying);
  tonearmEl.classList.toggle("engaged", isPlaying);
  playerCardEl.classList.toggle("playing", isPlaying);
  document.getElementById("icon-play").style.display = isPlaying ? "none" : "block";
  document.getElementById("icon-pause").style.display = isPlaying ? "block" : "none";
}

function togglePlayback() {
  if (!pulledRecord) return;
  if (pulledRecord.id && !pulledRecord.isDemo) {
    postToHost({ type: isPlaying ? "pause" : "resume" });
  } else {
    applyVisualPlayState(!isPlaying);
  }
}

const searchInput = document.getElementById("wall-search");
searchInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    const q = searchInput.value.trim();
    if (!q) return;
    showStatus(`SEARCHING "${q.toUpperCase()}"...`, true);
    if (pulledRecord) putRecordBack();
    postToHost({ type: "search", query: q });
  }
});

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
        const t = msg.track;
        const existing = shelfRecords.find(r => r.id === t.id);
        if (existing) {
          if (!pulledRecord || pulledRecord.id !== t.id) {
            pullRecord(existing, false);
          }
        } else {
          const injected = {
            ...t,
            shelfIndex: 0,
            featuredIndex: 0,
            colour: PALETTE[0],
            height: 108,
            tilt: 0,
            isDemo: false
          };
          shelfRecords[0] = injected;
          pullRecord(injected, false);
        }
        break;
      }

      case "playbackState": {
        if (msg.isLoading) {
          showStatus("BUFFERING AUDIO...", true);
        } else {
          hideStatus();
        }
        applyVisualPlayState(msg.isPlaying);
        break;
      }

      case "progress": {
        const pos = Number(msg.position) || 0;
        const dur = Number(msg.duration) || currentDuration || 0;
        currentDuration = dur;
        document.getElementById("pc-pos").textContent = formatTime(pos);
        document.getElementById("pc-dur").textContent = formatTime(dur);
        const pct = dur > 0 ? Math.min(100, Math.max(0, (pos / dur) * 100)) : 0;
        document.getElementById("pc-bar-fill").style.width = `${pct}%`;
        break;
      }

      case "error": {
        showStatus(`ERROR: ${(msg.message || "UNAVAILABLE").toUpperCase()}`);
        applyVisualPlayState(false);
        break;
      }
    }
  });
}

document.getElementById("pc-bar").addEventListener("click", (e) => {
  if (!pulledRecord || currentDuration <= 0) return;
  const rect = e.currentTarget.getBoundingClientRect();
  const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
  postToHost({ type: "seek", seconds: ratio * currentDuration });
});

btnWall.addEventListener("click", () => putRecordBack());
btnShelf.addEventListener("click", () => {
  if (!pulledRecord && featuredRecords[focusedIndex]) {
    pullRecord(featuredRecords[focusedIndex], true);
  }
});
activeSleeveEl.addEventListener("click", () => putRecordBack());
vinylDiscEl.addEventListener("click", () => togglePlayback());
document.getElementById("btn-play").addEventListener("click", () => togglePlayback());
document.getElementById("btn-prev").addEventListener("click", () => {
  if (!pulledRecord) return;
  if (pulledRecord.id && !pulledRecord.isDemo) {
    postToHost({ type: "previous" });
  } else {
    pullRecord(shelfRecords[(pulledRecord.shelfIndex - 1 + shelfRecords.length) % shelfRecords.length], false);
  }
});
document.getElementById("btn-next").addEventListener("click", () => {
  if (!pulledRecord) return;
  if (pulledRecord.id && !pulledRecord.isDemo) {
    postToHost({ type: "next" });
  } else {
    pullRecord(shelfRecords[(pulledRecord.shelfIndex + 1) % shelfRecords.length], false);
  }
});
document.getElementById("bell-btn").addEventListener("click", () => {
  if (shelfRecords.length > 0) {
    pullRecord(shelfRecords[Math.floor(Math.random() * shelfRecords.length)], true);
  }
});

window.addEventListener("keydown", (e) => {
  if (document.activeElement && document.activeElement.tagName === "INPUT") return;
  if (e.key === "/") { e.preventDefault(); searchInput.focus(); }
  else if (e.key === "Escape") putRecordBack();
  else if (e.key === " " && pulledRecord) { e.preventDefault(); togglePlayback(); }
  else if (e.key === "ArrowLeft") {
    if (pulledRecord) pullRecord(shelfRecords[(pulledRecord.shelfIndex - 1 + shelfRecords.length) % shelfRecords.length], true);
    else setFocusCover(focusedIndex - 1);
  } else if (e.key === "ArrowRight") {
    if (pulledRecord) pullRecord(shelfRecords[(pulledRecord.shelfIndex + 1) % shelfRecords.length], true);
    else setFocusCover(focusedIndex + 1);
  }
});

buildCollection(DEMO_TRACKS);