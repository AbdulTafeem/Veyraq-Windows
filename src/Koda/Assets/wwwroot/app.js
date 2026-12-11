const ILLUSTRATED_ALBUMS = [
  { title: "Cautionary Bloom", artist: "Odessa Vale", year: 2017, colour: "#f2d312", grade: "VG+", price: "€30", track: "Moth Season", cover: "assets/cover-0.webp" },
  { title: "Salt Arcade", artist: "The Paper Moths", year: 2011, colour: "#d8ccb0", grade: "NM", price: "€26", track: "Low Tide Hymn", cover: "assets/cover-1.webp" },
  { title: "Mesa Hours", artist: "Lumen Kato", year: 2019, colour: "#2c8c84", grade: "NM", price: "€28", track: "Dry Lightning", cover: "assets/cover-2.webp" },
  { title: "Slow Orbit", artist: "Wren Halloway", year: 2021, colour: "#e7c2c3", grade: "M", price: "€34", track: "Apogee", cover: "assets/cover-3.webp" },
  { title: "Third Summer", artist: "Kid Meridian", year: 2016, colour: "#ee4f4d", grade: "VG+", price: "€24", track: "Blue Jacket", cover: "assets/cover-4.webp" },
  { title: "Profile in Grey", artist: "Imani Rhodes", year: 2014, colour: "#18181a", grade: "NM", price: "€32", track: "Upturned", cover: "assets/cover-5.webp" },
  { title: "Kaleido", artist: "Sable Arcade", year: 2009, colour: "#d65f2a", grade: "VG", price: "€19", track: "Diamond Eyes", cover: "assets/cover-6.webp" },
  { title: "Night Swim", artist: "Nova Tern", year: 2022, colour: "#222a6c", grade: "M", price: "€36", track: "Portal", cover: "assets/cover-7.webp" },
  { title: "Soft Machines", artist: "Halcyon Dept", year: 2018, colour: "#d61f5b", grade: "NM", price: "€27", track: "Bloomfilter", cover: "assets/cover-8.webp" },
  { title: "Field Recordings", artist: "Marlo Finch", year: 2013, colour: "#b6995c", grade: "VG+", price: "€22", track: "Bare Tree", cover: "assets/cover-9.webp" },
  { title: "Red Room", artist: "Ottoline", year: 2020, colour: "#c5141d", grade: "NM", price: "€29", track: "Eyes Closed", cover: "assets/cover-10.webp" },
  { title: "Static Bloom", artist: "Glass Canyon", year: 2015, colour: "#0d0d0f", grade: "VG+", price: "€25", track: "Carrier Wave", cover: "assets/cover-11.webp" }
];

const PLAIN_DATA = [
  ["Harbour Lights", "Tessa Quill", "#3d6b8e"], ["Paper Planets", "Moss & Ivory", "#8a9a5b"],
  ["Good Static", "Rue Calder", "#e08a2e"], ["Lowlands", "The Fennel Club", "#5c4a3d"],
  ["Undertow", "Mira Sol", "#1f4e5f"], ["Golden Hour Tapes", "Bo Lindqvist", "#d9a441"],
  ["After the Parade", "June Okafor", "#b23a48"], ["Small Engines", "Pilot Year", "#6c757d"],
  ["Velvet Static", "Anouk Vey", "#6a3d9a"], ["Northern Rooms", "Hollis Park", "#3a5a40"],
  ["Saltwater Hymns", "Dune Choir", "#7fb7be"], ["Plain Language", "Ada Brandt", "#e9e2d0"],
  ["Long Division", "Kestrel Hours", "#c1440e"], ["Second Light", "Yuki Marrow", "#f0a6ca"],
  ["Night Buses", "Tom Ferrant", "#14213d"], ["Green Room", "Sunday Static", "#2a9d8f"],
  ["Loose Change", "Petra Vale", "#9c6644"], ["Halfway Houses", "The Quiet Sea", "#577590"],
  ["Tangerine Sky", "Lola Beck", "#f3722c"], ["Open Windows", "Arlo Senn", "#a7c957"],
  ["Minor Planets", "Odd Numbers", "#4a4e69"], ["Paper Tigers", "Ines Roux", "#e63946"],
  ["Slow Dissolve", "Hana Whit", "#cdb4db"], ["Bright Corners", "Field Day", "#ffb703"],
  ["Cold Harbour", "Elias Rook", "#264653"], ["Sugar Glass", "Mono Lake", "#ff8fab"],
  ["The Long Way", "Cass Arden", "#606c38"], ["Quiet Riot Act", "Vera Lune", "#22223b"],
  ["Tin Roof", "Delta Fold", "#bc6c25"], ["Swimmers", "Oslo Fern", "#48cae4"],
  ["Homecoming", "Nell Travers", "#7f5539"], ["Parallels", "Atlas Minor", "#e5e5e5"]
];

const GRADES = ["VG+", "NM", "VG", "M"];
const MOTIFS = ["rings", "stripes", "horizon", "dots", "wave"];

function isLightColor(hex) {
  const c = hex.replace("#", "");
  const r = parseInt(c.slice(0, 2), 16);
  const g = parseInt(c.slice(2, 4), 16);
  const b = parseInt(c.slice(4, 6), 16);
  return (0.299 * r + 0.587 * g + 0.114 * b) > 152;
}

function makePlainSleeveDataUrl(item) {
  const canvas = document.createElement("canvas");
  canvas.width = 520;
  canvas.height = 520;
  const ctx = canvas.getContext("2d");
  const light = isLightColor(item.colour);
  const fg = light ? "#17181c" : "#f6f3ec";
  const shade = light ? "rgba(23,24,28,0.12)" : "rgba(255,255,255,0.14)";

  ctx.fillStyle = item.colour;
  ctx.fillRect(0, 0, 520, 520);
  ctx.strokeStyle = shade;
  ctx.fillStyle = shade;
  ctx.lineWidth = 4;

  if (item.motif === "rings") {
    for (let r = 36; r <= 170; r += 26) {
      ctx.beginPath();
      ctx.arc(260, 260, r, 0, Math.PI * 2);
      ctx.stroke();
    }
  } else if (item.motif === "stripes") {
    ctx.save();
    ctx.beginPath();
    ctx.rect(52, 108, 416, 304);
    ctx.clip();
    for (let x = -280; x < 700; x += 28) {
      ctx.beginPath();
      ctx.moveTo(x, 108);
      ctx.lineTo(x + 220, 412);
      ctx.stroke();
    }
    ctx.restore();
  } else if (item.motif === "horizon") {
    ctx.beginPath();
    ctx.arc(260, 255, 76, Math.PI, 0);
    ctx.fill();
    ctx.fillRect(52, 265, 416, 95);
  } else if (item.motif === "dots") {
    for (let row = 0; row < 5; row++) {
      for (let col = 0; col < 7; col++) {
        const rad = 4 + ((row + col) % 4) * 3.5;
        ctx.beginPath();
        ctx.arc(105 + col * 52, 165 + row * 48, rad, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  } else {
    const bars = [40, 78, 114, 62, 136, 90, 148, 82, 116, 56, 92, 44];
    bars.forEach((h, i) => {
      ctx.beginPath();
      ctx.roundRect(94 + i * 28, 260 - h / 2, 14, h, 7);
      ctx.fill();
    });
  }

  ctx.fillStyle = fg;
  ctx.font = "800 18px Manrope, sans-serif";
  ctx.fillText(item.artist.toUpperCase(), 34, 52);
  ctx.font = "500 16px 'JetBrains Mono', monospace";
  ctx.textAlign = "right";
  ctx.fillText(String(item.year), 486, 52);
  ctx.textAlign = "left";
  ctx.font = "800 32px Manrope, sans-serif";
  ctx.fillText(item.title, 34, 476);

  return canvas.toDataURL("image/png");
}

const PLAIN_ALBUMS = PLAIN_DATA.map((entry, idx) => {
  const obj = {
    title: entry[0],
    artist: entry[1],
    colour: entry[2],
    year: 1998 + idx,
    grade: GRADES[idx % GRADES.length],
    price: "€" + (14 + ((idx * 5) % 23)),
    track: entry[0],
    motif: MOTIFS[idx % MOTIFS.length],
    isIllustrated: false
  };
  obj.cover = makePlainSleeveDataUrl(obj);
  return obj;
});

const SHELF_RECORDS = [];
let plainPtr = 0;
ILLUSTRATED_ALBUMS.forEach((item, i) => {
  SHELF_RECORDS.push({ ...item, isIllustrated: true, illustratedIndex: i });
  const followCount = ((i + 1) % 3 === 0) ? 2 : 3;
  for (let k = 0; k < followCount && plainPtr < PLAIN_ALBUMS.length; k++) {
    SHELF_RECORDS.push(PLAIN_ALBUMS[plainPtr++]);
  }
});
while (plainPtr < PLAIN_ALBUMS.length) {
  SHELF_RECORDS.push(PLAIN_ALBUMS[plainPtr++]);
}

SHELF_RECORDS.forEach((rec, idx) => {
  rec.shelfIndex = idx;
  rec.height = 101 + ((idx * 7 + 3) % 11);
  rec.tilt = (((idx * 19) % 17) - 8) * 0.1;
});

const viewportEl = document.getElementById("viewport");
const canvasEl = document.getElementById("canvas");
const wallEl = document.getElementById("wall");
const shelfLedgeEl = document.getElementById("shelf-ledge");

function layoutScene() {
  const vw = viewportEl.clientWidth || window.innerWidth;
  const vh = viewportEl.clientHeight || window.innerHeight;
  const scale = Math.max(vw / 1600, vh / 893);
  canvasEl.style.transform = `translate(-50%, -50%) scale(${scale})`;

  const wallLeftScreen = (vw / 2) + (240 - 800) * scale;
  const wallRightScreen = (vw / 2) + (1265 - 800) * scale;
  const visibleWallPx = Math.max(300, (Math.min(vw, wallRightScreen) - Math.max(0, wallLeftScreen)) / scale);
  wallEl.classList.toggle("compact", visibleWallPx < 700);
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
let focusedIndex = 5;
let pulledRecord = null;
let isPlaying = false;

ILLUSTRATED_ALBUMS.forEach((album, idx) => {
  const card = document.createElement("div");
  card.className = "cover-item" + (idx === focusedIndex ? " focused" : "");
  card.style.backgroundColor = album.colour;
  const img = document.createElement("img");
  img.src = album.cover;
  img.alt = `${album.title} by ${album.artist}`;
  img.draggable = false;
  card.appendChild(img);

  card.addEventListener("click", () => {
    if (pulledRecord) return;
    if (focusedIndex === idx) {
      const rec = SHELF_RECORDS.find(r => r.isIllustrated && r.illustratedIndex === idx);
      if (rec) pullRecord(rec);
    } else {
      setFocusCover(idx);
    }
  });
  coverTrackEl.appendChild(card);
});

function setFocusCover(idx) {
  focusedIndex = Math.max(0, Math.min(ILLUSTRATED_ALBUMS.length - 1, idx));
  coverTrackEl.querySelectorAll(".cover-item").forEach((el, i) => {
    el.classList.toggle("focused", i === focusedIndex);
  });
  const offsetX = (1025 / 2) - (focusedIndex * 129 + 22 + 60);
  coverTrackEl.style.transform = `translateX(${offsetX}px)`;

  const cur = ILLUSTRATED_ALBUMS[focusedIndex];
  focusCaptionEl.innerHTML =
    `<div class="cap-artist">${cur.artist}</div>` +
    `<div class="cap-title">${cur.title} <span class="cap-year">${cur.year}</span></div>`;
}
setFocusCover(5);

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

const spineButtons = [];
SHELF_RECORDS.forEach((rec) => {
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
      pullRecord(rec);
    }
  });
  shelfLedgeEl.appendChild(btn);
  spineButtons.push(btn);
});

const btnWall = document.getElementById("btn-wall");
const btnShelf = document.getElementById("btn-shelf");
const shelfHintEl = document.getElementById("shelf-hint");
const activeSleeveEl = document.getElementById("active-sleeve");
const vinylDiscEl = document.getElementById("vinyl-disc");
const vinylLabelEl = document.getElementById("vinyl-label");
const tonearmEl = document.getElementById("tonearm");
const titleBlockEl = document.getElementById("title-block");
const playerCardEl = document.getElementById("player-card");

let timers = [];
function clearTimers() { timers.forEach(clearTimeout); timers = []; }

function pullRecord(rec) {
  clearTimers();
  setPlayback(false);

  spineButtons.forEach((b, i) => b.classList.toggle("pulled", i === rec.shelfIndex));
  pulledRecord = rec;
  if (rec.isIllustrated) setFocusCover(rec.illustratedIndex);

  btnWall.classList.remove("active");
  btnWall.setAttribute("aria-selected", "false");
  btnShelf.classList.add("active");
  btnShelf.setAttribute("aria-selected", "true");
  coverStageEl.classList.add("hidden-out");
  shelfHintEl.classList.add("hidden");

  vinylDiscEl.classList.remove("out", "playing");
  tonearmEl.classList.remove("visible", "engaged");

  activeSleeveEl.style.backgroundColor = rec.colour;
  activeSleeveEl.innerHTML = "";
  const sImg = document.createElement("img");
  sImg.src = rec.cover;
  sImg.alt = rec.title;
  activeSleeveEl.appendChild(sImg);

  vinylLabelEl.style.backgroundColor = rec.colour;
  document.getElementById("tb-artist").textContent = rec.artist;
  document.getElementById("tb-title").textContent = rec.title;
  document.getElementById("tb-meta").textContent = `${rec.grade} · LP · ${rec.price} · ${rec.year}`;

  const thumb = document.getElementById("pc-thumb");
  thumb.style.backgroundColor = rec.colour;
  thumb.src = rec.cover;
  document.getElementById("pc-album").textContent = `${rec.title} · ${rec.artist}`;
  document.getElementById("pc-track").textContent = rec.track;

  const spineCenterX = (420 - 240) + rec.shelfIndex * 18.3 + 8.7;
  const targetCenterX = (1025 / 2) - 30;
  const dx = spineCenterX - targetCenterX;
  const dy = (669 - 62) - (143 + 260);
  const sx = 17.4 / 260;
  const sy = rec.height / 260;

  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  activeSleeveEl.classList.add("visible");
  activeSleeveEl.animate([
    { transform: `translate(${dx}px, ${dy}px) scale(${sx}, ${sy})`, filter: "brightness(0.7)" },
    { offset: 0.48, transform: `translate(${dx * 0.22}px, ${dy * 0.14}px) scale(0.28, 0.88)`, filter: "brightness(0.9)" },
    { transform: "translate(0px, 0px) scale(1, 1)", filter: "brightness(1)" }
  ], {
    duration: reduced ? 1 : 820,
    easing: "cubic-bezier(0.3, 0.7, 0.2, 1)",
    fill: "forwards"
  });

  timers.push(setTimeout(() => {
    vinylDiscEl.classList.add("out");
    tonearmEl.classList.add("visible");
    titleBlockEl.classList.add("visible");
    playerCardEl.classList.add("visible");
  }, reduced ? 1 : 640));
}

function putRecordBack() {
  if (!pulledRecord) return;
  clearTimers();
  setPlayback(false);

  const rec = pulledRecord;
  vinylDiscEl.classList.remove("out", "playing");
  tonearmEl.classList.remove("visible", "engaged");
  titleBlockEl.classList.remove("visible");
  playerCardEl.classList.remove("visible");

  const spineCenterX = (420 - 240) + rec.shelfIndex * 18.3 + 8.7;
  const targetCenterX = (1025 / 2) - 30;
  const dx = spineCenterX - targetCenterX;
  const dy = (669 - 62) - (143 + 260);
  const sx = 17.4 / 260;
  const sy = rec.height / 260;
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  timers.push(setTimeout(() => {
    const anim = activeSleeveEl.animate([
      { transform: "translate(0px, 0px) scale(1, 1)", filter: "brightness(1)" },
      { transform: `translate(${dx}px, ${dy}px) scale(${sx}, ${sy})`, filter: "brightness(0.7)" }
    ], {
      duration: reduced ? 1 : 520,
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
  }, reduced ? 1 : 220));
}

function setPlayback(play) {
  if (play && !pulledRecord) return;
  isPlaying = play;
  vinylDiscEl.classList.toggle("playing", isPlaying);
  tonearmEl.classList.toggle("engaged", isPlaying);
  playerCardEl.classList.toggle("playing", isPlaying);
  document.getElementById("icon-play").style.display = isPlaying ? "none" : "block";
  document.getElementById("icon-pause").style.display = isPlaying ? "block" : "none";
}

btnWall.addEventListener("click", () => putRecordBack());
btnShelf.addEventListener("click", () => {
  if (!pulledRecord) {
    const rec = SHELF_RECORDS.find(r => r.isIllustrated && r.illustratedIndex === focusedIndex);
    if (rec) pullRecord(rec);
  }
});
activeSleeveEl.addEventListener("click", () => putRecordBack());
vinylDiscEl.addEventListener("click", () => setPlayback(!isPlaying));
document.getElementById("btn-play").addEventListener("click", () => setPlayback(!isPlaying));
document.getElementById("btn-prev").addEventListener("click", () => {
  if (!pulledRecord) return;
  pullRecord(SHELF_RECORDS[(pulledRecord.shelfIndex - 1 + SHELF_RECORDS.length) % SHELF_RECORDS.length]);
});
document.getElementById("btn-next").addEventListener("click", () => {
  if (!pulledRecord) return;
  pullRecord(SHELF_RECORDS[(pulledRecord.shelfIndex + 1) % SHELF_RECORDS.length]);
});
document.getElementById("bell-btn").addEventListener("click", () => {
  pullRecord(SHELF_RECORDS[Math.floor(Math.random() * SHELF_RECORDS.length)]);
});

window.addEventListener("keydown", (e) => {
  if (document.activeElement && document.activeElement.tagName === "INPUT") return;
  if (e.key === "Escape") putRecordBack();
  else if (e.key === " " && pulledRecord) { e.preventDefault(); setPlayback(!isPlaying); }
  else if (e.key === "ArrowLeft") {
    if (pulledRecord) pullRecord(SHELF_RECORDS[(pulledRecord.shelfIndex - 1 + SHELF_RECORDS.length) % SHELF_RECORDS.length]);
    else setFocusCover(focusedIndex - 1);
  } else if (e.key === "ArrowRight") {
    if (pulledRecord) pullRecord(SHELF_RECORDS[(pulledRecord.shelfIndex + 1) % SHELF_RECORDS.length]);
    else setFocusCover(focusedIndex + 1);
  }
});