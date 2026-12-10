import { GENRES } from "./scripts/genres.mjs";

const $ = (id) => document.getElementById(id);
const ALL = { id: "all", label: "すべて", emoji: "🎲" };
const GENRE_IDS = new Set(GENRES.map((g) => g.id));
const PRELOAD = 3;

const state = {
  data: {},          // genreId -> items[]
  genre: localStorage.getItem("genre") || "all",
  freeOnly: localStorage.getItem("freeOnly") === "1",
  dopa: localStorage.getItem("dopa") === "1",
  sound: localStorage.getItem("sound") !== "0", // 効果音（既定 ON）
  queue: [],         // これから出す商品（シャッフル済み）
  history: [],       // 表示した商品
  index: -1,         // history 上の現在位置
  pending: true,     // true = まだ引いていない（「引く」待ち）
  busy: false,       // 演出中
};

// ---------- レアリティ（価格ベースの演出用） ----------
const RARITIES = [
  { id: "FREE", min: 0, max: 0, rank: 0, color: "#2bb673" },
  { id: "R", min: 1, max: 999, rank: 1, color: "#4c8dff" },
  { id: "SR", min: 1000, max: 2999, rank: 2, color: "#b05cff" },
  { id: "SSR", min: 3000, max: 5999, rank: 3, color: "#ffc61a" },
  { id: "UR", min: 6000, max: 9999, rank: 4, color: "#ff3d7f" },
  { id: "LR", min: 10000, max: Infinity, rank: 5, color: "#fff2b3" }, // レジェンドレア
];
function rarityOf(it) {
  if (it.price == null) return RARITIES[1];
  return RARITIES.find((r) => it.price >= r.min && it.price <= r.max) || RARITIES[1];
}

// ---------- データ ----------
async function load() {
  try {
    const res = await fetch("data/items.json", { cache: "no-cache" });
    const json = await res.json();
    for (const [gid, items] of Object.entries(json.genres || {})) {
      if (!GENRE_IDS.has(gid)) continue; // 削除済みジャンルは無視
      state.data[gid] = items.map((it) => ({ ...it, genre: gid }));
    }
    if (json.updatedAt) $("updated").textContent = new Date(json.updatedAt).toLocaleString("ja-JP");
  } catch (e) {
    console.error(e);
  }
  const ids = new Set(Object.values(state.data).flat().map((it) => it.id));
  $("totalCount").textContent = ids.size.toLocaleString();
}

function pool(genre = state.genre) {
  const items = genre === "all" ? Object.values(state.data).flat() : state.data[genre] || [];
  return state.freeOnly ? items.filter((it) => it.price === 0) : items;
}

function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// 一巡するまで同じ商品が出ないキュー
function refillQueue() {
  const recent = new Set(state.history.slice(-20).map((it) => it.id));
  state.queue = shuffle(pool().filter((it) => !recent.has(it.id)));
  if (!state.queue.length) state.queue = shuffle([...pool()]);
}

function takeNext() {
  if (!state.queue.length) refillQueue();
  return state.queue.shift();
}

function preloadImg(src) {
  const img = new Image();
  img.referrerPolicy = "no-referrer";
  img.src = src;
}
const preload = () => state.queue.slice(0, PRELOAD).forEach((it) => preloadImg(it.thumb));

function pushHistory(it) {
  state.history.push(it);
  if (state.history.length > 300) state.history.shift();
  state.index = state.history.length - 1;
}

// ---------- 操作 ----------
async function next() {
  if (state.busy) return skip();
  if (!state.pending && state.index < state.history.length - 1) {
    state.index++;
    render();
    return;
  }
  const it = takeNext();
  if (!it) return render();
  state.pending = false;
  pushHistory(it);
  if (state.dopa) {
    state.busy = true;
    preloadImg(it.thumb);
    await summon(rarityOf(it).rank);
    state.busy = false;
    render();
    celebrate(rarityOf(it));
  } else {
    render();
  }
  preload();
}

function prev() {
  if (state.busy) return;
  if (state.pending) {
    if (state.index < 0) return;
    state.pending = false;
  } else if (state.index > 0) {
    state.index--;
  } else return;
  render();
}

// 条件を変えたら商品は出さず「引く」待ちにする
function resetPending() {
  state.pending = true;
  refillQueue();
  renderGenres();
  render();
  preload();
}

function setGenre(id) {
  if (state.busy) return;
  state.genre = id;
  localStorage.setItem("genre", id);
  resetPending();
}

// ---------- 演出のスキップ ----------
let skipRequested = false;
let wakeSkip = null;
function skip() {
  skipRequested = true;
  wakeSkip?.();
}
// スキップ可能な待機
function wait(ms) {
  if (skipRequested) return Promise.resolve();
  return new Promise((r) => {
    const t = setTimeout(done, ms);
    function done() { clearTimeout(t); if (wakeSkip === done) wakeSkip = null; r(); }
    wakeSkip = done;
  });
}

// ---------- ドパガキ演出: 単発用の召喚演出 ----------
// 魔法陣 → 光が集まる → 光球が昇格（衝撃波・稲妻）→ ひび割れ → 砕け散る → カードが回転して登場
async function summon(rank) {
  skipRequested = false;
  const ov = $("summon");
  const orb = ov.querySelector(".summon-orb");
  const text = ov.querySelector(".summon-text");
  const layer = ov.querySelector(".summon-fx");
  layer.innerHTML = "";
  ov.hidden = false;
  ov.className = "summon";
  orb.className = "summon-orb";
  text.textContent = "";
  text.className = "summon-text";

  const top = Math.max(rank, 1);
  const start = Math.min(top, 1 + Math.floor(Math.random() * 2));
  const stages = [];
  for (let r = start; r <= top; r++) stages.push(r);
  if (rank === 0) stages.splice(0, stages.length, 0);
  const first = RARITIES[stages[0]];
  ov.style.setProperty("--c", first.color);
  ov.dataset.rarity = first.id;

  // 1. 魔法陣が展開して、四方から光が集まってくる
  void ov.offsetWidth;
  ov.classList.add("active", "charging");
  converge(layer, 36);
  riser(0.9);
  await wait(900);
  ov.classList.remove("charging");

  // 2. 光球が出現して昇格していく
  for (let i = 0; i < stages.length; i++) {
    const r = RARITIES[stages[i]];
    ov.style.setProperty("--c", r.color);
    ov.dataset.rarity = r.id;
    orb.classList.remove("pop");
    void orb.offsetWidth;
    orb.classList.add("pop");
    shockwave(layer, r.color);
    beep(r.rank, i === 0);
    if (i > 0) {
      text.textContent = r.rank >= 5 ? "伝説!!!!" : r.rank >= 4 ? "超激アツ!!!" : r.rank >= 3 ? "激アツ!!" : "昇格!";
      text.className = "summon-text";
      void text.offsetWidth;
      text.className = `summon-text show t-${r.id}`;
      shakeScreen(r.rank >= 4 ? 2 : 1);
      burst(null, r.rank >= 3 ? 50 : 20, [r.color, "#fff"]);
      if (r.rank >= 3) lightning(layer, r.rank >= 5 ? 12 : r.rank >= 4 ? 7 : 4);
    }
    await wait(i === 0 ? 500 : 600);
  }
  if (rank >= 3) {
    text.textContent = rank >= 5 ? "！？！？！？" : rank >= 4 ? "！？！？" : "！？";
    text.className = "summon-text";
    void text.offsetWidth;
    text.className = `summon-text show t-${RARITIES[rank].id}`;
    lightning(layer, rank >= 5 ? 16 : rank >= 4 ? 10 : 5);
    if (rank >= 5) { ov.classList.add("blackout"); try { tone(55, 0, 0.8, "sawtooth", 0.05); } catch {} }
    await wait(rank >= 5 ? 1000 : rank >= 4 ? 700 : 450);
    ov.classList.remove("blackout");
  }

  // 3. ひび割れて砕け散る
  orb.classList.add("crack");
  try { tone(140, 0, 0.25, "sawtooth", 0.04); } catch {}
  await wait(rank >= 3 ? 450 : 280);
  orb.classList.add("gone");
  shatter(layer, RARITIES[rank].color, rank >= 5 ? 34 : rank >= 3 ? 22 : 14);
  try { tone(1760, 0, 0.3, "triangle", 0.05); tone(2637, 0.04, 0.35, "triangle", 0.03); } catch {}
  ov.classList.add("flash");
  await wait(260);
  ov.hidden = true;
  ov.className = "summon";
  layer.innerHTML = "";
  skipRequested = false;
}

function converge(layer, n) {
  for (let i = 0; i < n; i++) {
    const p = document.createElement("i");
    p.className = "spark-in";
    const ang = Math.random() * Math.PI * 2;
    const dist = 260 + Math.random() * 380;
    p.style.setProperty("--x", Math.cos(ang) * dist + "px");
    p.style.setProperty("--y", Math.sin(ang) * dist + "px");
    p.style.animationDelay = Math.random() * 500 + "ms";
    layer.appendChild(p);
  }
}
function shockwave(layer, color) {
  const w = document.createElement("i");
  w.className = "shockwave";
  w.style.borderColor = color;
  layer.appendChild(w);
  setTimeout(() => w.remove(), 800);
}
function lightning(layer, n) {
  for (let i = 0; i < n; i++) {
    const b = document.createElement("i");
    b.className = "bolt";
    b.style.setProperty("--rot", Math.random() * 360 + "deg");
    b.style.animationDelay = Math.random() * 250 + "ms";
    layer.appendChild(b);
    setTimeout(() => b.remove(), 700);
  }
  try { tone(80, 0, 0.3, "sawtooth", 0.05); } catch {}
}
function shatter(layer, color, n) {
  for (let i = 0; i < n; i++) {
    const s = document.createElement("i");
    s.className = "shard";
    const ang = (i / n) * Math.PI * 2 + Math.random() * 0.3;
    const dist = 250 + Math.random() * 300;
    s.style.background = i % 3 ? color : "#fff";
    s.style.setProperty("--x", Math.cos(ang) * dist + "px");
    s.style.setProperty("--y", Math.sin(ang) * dist + "px");
    s.style.setProperty("--rot", (Math.random() - 0.5) * 900 + "deg");
    layer.appendChild(s);
  }
}
function riser(sec) {
  try {
    if (!state.sound) return;
    audio ||= new (window.AudioContext || window.webkitAudioContext)();
    const o = audio.createOscillator();
    const g = audio.createGain();
    o.type = "sawtooth";
    const t0 = audio.currentTime;
    o.frequency.setValueAtTime(120, t0);
    o.frequency.exponentialRampToValueAtTime(900, t0 + sec);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(0.03, t0 + sec * 0.8);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + sec);
    o.connect(g).connect(audio.destination);
    o.start(t0);
    o.stop(t0 + sec + 0.05);
  } catch {}
}

// ---------- ドパガキ演出: 10連専用カプセル演出 ----------
async function capsuleSummon(cards, best) {
  skipRequested = false;
  const ov = $("capsules");
  const grid = ov.querySelector(".caps-grid");
  const text = ov.querySelector(".caps-text");
  grid.innerHTML = "";
  text.className = "caps-text";
  text.textContent = "";
  ov.className = "capsules";
  ov.hidden = false;

  // 1. カプセルが 10 個降ってくる
  const caps = cards.map((c, i) => {
    const el = document.createElement("div");
    el.className = "capsule";
    el.style.setProperty("--drop-delay", i * 80 + "ms"); // 落下アニメーションだけに使う遅延
    el.innerHTML = '<div class="cap-top"></div><div class="cap-bottom"></div><div class="cap-beam"></div>';
    grid.appendChild(el);
    setTimeout(() => !skipRequested && tone(330 + i * 40, 0, 0.08, "triangle", 0.03), i * 80 + 350);
    return { el, r: c.r };
  });
  void ov.offsetWidth;
  // 最後のカプセルが実際に着地するまで待つ（端末が重くてもズレないよう、時間ではなくアニメーション終了で判定）
  const lastLanded = new Promise((r) => caps.at(-1).el.addEventListener("animationend", r, { once: true }));
  ov.classList.add("drop");
  await Promise.race([lastLanded, wait(3000)]);
  // 落下アニメーションを外す（外さないと揺れ演出の後に再生し直されてしまう）
  ov.classList.replace("drop", "landed");
  await wait(250);

  // 2. 全部そろってからガタガタ揺れる
  if (!skipRequested) {
    ov.classList.add("rumble");
    try { [0, 1, 2, 3, 4, 5].forEach((i) => tone(110 + i * 12, i * 0.12, 0.12, "sawtooth", 0.03)); } catch {}
    await wait(800);
    ov.classList.remove("rumble");
    await wait(300);
  }

  // 3. カプセルの色が 1 個ずつ判明（一定のリズムで。上段と下段の間に一拍置く）
  for (let i = 0; i < caps.length; i++) {
    if (skipRequested) break;
    const cap = caps[i];
    if (i === 5) await wait(350);
    if (cap.r.rank >= 3) {
      // 高レア: まずそのカプセルだけ震えてタメる → 低い色を見せてから昇格することも
      cap.el.classList.add("tension");
      try { [0, 1, 2].forEach((k) => tone(220 + k * 60, k * 0.12, 0.1, "sawtooth", 0.025)); } catch {}
      await wait(450);
      cap.el.classList.remove("tension");
      if (Math.random() < 0.6) {
        setCapColor(cap, RARITIES[cap.r.rank - 1 - Math.floor(Math.random() * 2)]);
        beep(1, true);
        await wait(380);
      }
      setCapColor(cap, cap.r);
      beep(cap.r.rank);
      burst(cap.el.getBoundingClientRect(), cap.r.rank >= 5 ? 90 : cap.r.rank >= 4 ? 50 : 30, [cap.r.color, "#ffd23f", "#fff"]);
      await wait(550);
    } else {
      setCapColor(cap, cap.r);
      beep(cap.r.rank, true);
      await wait(260);
    }
  }
  // スキップされた場合だけ、残りをアニメーションなしで一括表示
  caps.forEach((cap) => cap.el.dataset.rarity !== cap.r.id && setCapColor(cap, cap.r, false));

  // 4. 結果の煽り
  const nHigh = caps.filter((c) => c.r.rank >= 3).length;
  text.textContent =
    best >= 5 ? "LRカプセル出現!!!!" : best >= 4 ? "虹カプセル確定!!!" : nHigh >= 2 ? `金カプセル×${nHigh}!!` : best >= 3 ? "金カプセル!!" : best >= 2 ? "SR以上確定!" : "オープン!";
  text.className = `caps-text show t-${RARITIES[best].id}`;
  if (best >= 3) { shakeScreen(2); fanfare(best); }
  await wait(best >= 3 ? 900 : 500);

  // 5. 一斉に開く
  ov.classList.add("open");
  screenFlash(best >= 5 ? "#fff8d0" : best >= 4 ? "#ff9ad5" : best >= 3 ? "#ffe27a" : "#fff");
  caps.forEach((cap) => burst(cap.el.getBoundingClientRect(), 8 + cap.r.rank * 6, [cap.r.color, "#fff"]));
  try { tone(1568, 0, 0.4, "triangle", 0.05); tone(2093, 0.05, 0.5, "triangle", 0.04); } catch {}
  await wait(650);
  ov.hidden = true;
  ov.className = "capsules";
  skipRequested = false;
}

function setCapColor(cap, r, animate = true) {
  cap.el.style.setProperty("--c", r.color);
  cap.el.dataset.rarity = r.id;
  cap.el.classList.remove("lit");
  if (!animate) return;
  void cap.el.offsetWidth;
  cap.el.classList.add("lit");
}

// ---------- 10連 ----------
let tenRun = 0;

function drawTen() {
  const items = [];
  for (let i = 0; i < 10; i++) {
    const it = takeNext();
    if (!it) break;
    items.push(it);
  }
  // ドパガキ演出ON かつ有料品が含まれる条件なら「SR以上1枠確定」
  if (state.dopa && items.length === 10 && !state.freeOnly && !items.some((it) => rarityOf(it).rank >= 2)) {
    const ids = new Set(items.map((it) => it.id));
    const sr = shuffle(pool().filter((it) => rarityOf(it).rank >= 2 && !ids.has(it.id)))[0];
    if (sr) items[9] = sr;
  }
  return items;
}

function makeTenCard(it) {
  const r = rarityOf(it);
  const a = document.createElement("a");
  a.className = "ten-card hidden-card";
  a.dataset.rarity = r.id;
  a.href = itemUrl(it);
  a.target = "_blank";
  a.rel = "noopener";
  a.innerHTML = `
    <div class="ten-face">
      <div class="ten-thumb"><img alt="" referrerpolicy="no-referrer"><span class="rarity r-${r.id}">${r.id}</span></div>
      <p class="ten-name"></p>
      <p class="ten-price">${priceText(it)}</p>
    </div>
    <div class="ten-back"><span>?</span></div>`;
  a.querySelector("img").src = it.thumb;
  a.querySelector(".ten-name").textContent = it.name;
  a.title = it.name;
  return { el: a, r, it };
}

async function openTen() {
  if (state.busy) return;
  const items = drawTen();
  if (!items.length) return;
  const run = ++tenRun;
  state.busy = true;
  skipRequested = false;
  state.pending = false;
  items.forEach(pushHistory);
  items.forEach((it) => preloadImg(it.thumb));
  render();

  const modal = $("tenModal");
  const grid = $("tenGrid");
  grid.innerHTML = "";
  modal.classList.remove("aura-ssr", "aura-ur", "finale");
  const cards = items.map(makeTenCard);
  cards.forEach((c) => grid.appendChild(c.el));
  const best = cards.reduce((m, c) => Math.max(m, c.r.rank), 0);

  if (state.dopa) await capsuleSummon(cards, best);
  if (run !== tenRun) return;

  applyDopaVisibility();
  modal.hidden = false;
  document.body.classList.add("modal-open");
  $("tenSkip").hidden = false;
  $("tenAgainBottom").textContent = "スキップ ▶▶";

  if (state.dopa && best >= 3) modal.classList.add(best >= 4 ? "aura-ur" : "aura-ssr");
  await wait(state.dopa ? 300 : 120);

  for (const c of cards) {
    if (run !== tenRun) return;
    if (skipRequested) break;
    if (state.dopa && c.r.rank >= 3) await cutin(c);
    revealCard(c);
    await wait(state.dopa ? (c.r.rank >= 3 ? 350 : 220) : 110);
  }
  if (run !== tenRun) return;
  cards.forEach((c) => revealCard(c, true));
  $("tenSkip").hidden = true;
  $("tenAgainBottom").textContent = "🎰 もう10連";
  if (state.dopa) {
    modal.classList.add("finale");
    if (best >= 3) { confettiRain(best >= 4 ? 160 : 90); fanfare(best); }
  }
  state.busy = false;
  skipRequested = false;
}

function revealCard(c, silent = false) {
  if (c.el.classList.contains("revealed")) return;
  c.el.classList.remove("hidden-card");
  c.el.classList.add("revealed");
  if (!state.dopa || silent) return;
  const rect = c.el.getBoundingClientRect();
  burst(rect, [6, 10, 18, 50, 80, 120][c.r.rank], [c.r.color, "#fff"]);
  beep(c.r.rank, c.r.rank < 3);
  if (c.r.rank >= 3) shakeScreen(c.r.rank >= 4 ? 2 : 1);
  if (c.r.rank >= 4) sparkles(rect, c.r.rank >= 5 ? 18 : 12, ["#fff", "#ffd23f", c.r.color]);
}

// SSR 以上: 画面中央にカットイン
async function cutin(c) {
  const el = $("cutin");
  el.innerHTML = "";
  el.dataset.rarity = c.r.id;
  const card = c.el.querySelector(".ten-face").cloneNode(true);
  const label = document.createElement("p");
  label.className = "cutin-label";
  label.textContent = c.r.rank >= 5 ? "LR降臨!!!!" : c.r.rank >= 4 ? "UR降臨!!!" : "SSR!!";
  el.append(label, card);
  el.hidden = false;
  el.classList.remove("show");
  void el.offsetWidth;
  el.classList.add("show");
  beep(c.r.rank);
  burst(null, c.r.rank >= 5 ? 200 : c.r.rank >= 4 ? 120 : 70);
  if (c.r.rank >= 5) { confettiRain(120); fanfare(5); }
  shakeScreen(2);
  await wait(c.r.rank >= 5 ? 1600 : c.r.rank >= 4 ? 1100 : 800);
  el.hidden = true;
}

function closeTen() {
  tenRun++;
  skipRequested = false;
  wakeSkip?.();
  state.busy = false;
  $("summon").hidden = true;
  $("capsules").hidden = true;
  $("cutin").hidden = true;
  $("tenModal").hidden = true;
  $("tenModal").classList.remove("aura-ssr", "aura-ur", "finale");
  document.body.classList.remove("modal-open");
  render();
  preload();
}

// ---------- ドパガキ演出: 効果 ----------
let audio;
function tone(freq, when, dur, type = "triangle", vol = 0.06) {
  if (!state.sound) return;
  audio ||= new (window.AudioContext || window.webkitAudioContext)();
  const o = audio.createOscillator();
  const g = audio.createGain();
  o.type = type;
  o.frequency.value = freq;
  const t0 = audio.currentTime + when;
  g.gain.setValueAtTime(vol, t0);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g).connect(audio.destination);
  o.start(t0);
  o.stop(t0 + dur + 0.02);
}
function beep(rank, quiet = false) {
  try {
    const notes = [523, 587, 659, 784, 988];
    const seq = rank >= 3 ? (rank >= 5 ? [0, 2, 4, 3, 4] : [0, 2, 4]).map((n) => notes[n] * (rank >= 4 ? 2 : 1)) : [notes[rank]];
    seq.forEach((f, i) => tone(f, i * 0.07, 0.18, rank >= 3 ? "square" : "triangle", quiet ? 0.03 : 0.06));
  } catch {}
}
function fanfare(rank) {
  try {
    const base = rank >= 4 ? 784 : 523;
    const seq = rank >= 5 ? [0, 4, 7, 12, 7, 12, 16, 19, 24] : [0, 4, 7, 12, 7, 12, 16];
    seq.forEach((st, i) =>
      tone(base * 2 ** (st / 12), i * 0.09, i === seq.length - 1 ? 0.9 : 0.15, "square", 0.05));
  } catch {}
}

const COLORS = ["#ff4d6d", "#ffd23f", "#3bceac", "#4cc9f0", "#b388ff", "#ff9f1c", "#fff"];
function burst(rect, n = 50, colors = COLORS) {
  const fx = $("fx");
  const cx = rect ? rect.left + rect.width / 2 : innerWidth / 2;
  const cy = rect ? rect.top + rect.height / 2 : innerHeight / 2;
  for (let i = 0; i < n; i++) {
    const p = document.createElement("i");
    const ang = Math.random() * Math.PI * 2;
    const dist = 80 + Math.random() * (rect ? 200 : 420);
    p.style.left = cx + "px";
    p.style.top = cy + "px";
    p.style.background = colors[i % colors.length];
    p.style.setProperty("--dx", Math.cos(ang) * dist + "px");
    p.style.setProperty("--dy", Math.sin(ang) * dist + 120 + "px");
    p.style.setProperty("--rot", Math.random() * 720 + "deg");
    p.style.animationDuration = 700 + Math.random() * 700 + "ms";
    fx.appendChild(p);
    setTimeout(() => p.remove(), 1500);
  }
}
function confettiRain(n = 120) {
  const fx = $("fx");
  for (let i = 0; i < n; i++) {
    const p = document.createElement("i");
    p.className = "rain";
    p.style.left = Math.random() * innerWidth + "px";
    p.style.background = COLORS[i % COLORS.length];
    p.style.setProperty("--rot", Math.random() * 1080 + "deg");
    p.style.setProperty("--sway", (Math.random() - 0.5) * 160 + "px");
    p.style.animationDelay = Math.random() * 900 + "ms";
    p.style.animationDuration = 1600 + Math.random() * 1200 + "ms";
    fx.appendChild(p);
    setTimeout(() => p.remove(), 3800);
  }
}
function flashText(text, cls) {
  const el = document.createElement("div");
  el.className = `fx-text fx-${cls}`;
  el.textContent = text;
  $("fx").appendChild(el);
  setTimeout(() => el.remove(), 1300);
}
function screenFlash(color = "#fff") {
  const el = document.createElement("div");
  el.className = "fx-flash";
  el.style.background = color;
  $("fx").appendChild(el);
  setTimeout(() => el.remove(), 500);
}
function shakeScreen(level = 1) {
  document.body.classList.remove("shake1", "shake2");
  void document.body.offsetWidth;
  document.body.classList.add(`shake${level}`);
  setTimeout(() => document.body.classList.remove(`shake${level}`), 500);
}

function celebrate(r) {
  const card = $("card");
  card.classList.remove("dopa-hit", "flip-in");
  void card.offsetWidth;
  card.classList.add("dopa-hit", "flip-in");
  screenFlash(r.rank >= 3 ? r.color : "#fff");
  const rect = $("thumb").getBoundingClientRect();
  burst(rect, [25, 20, 35, 80, 140, 220][r.rank], r.rank >= 3 ? COLORS : [r.color, "#fff", "#ffd23f"]);
  sparkles(card.getBoundingClientRect(), [8, 6, 12, 22, 32, 50][r.rank], r.rank >= 3 ? ["#fff", "#ffd23f", r.color] : ["#fff", r.color]);
  if (r.rank >= 3) {
    shakeScreen(2);
    fanfare(r.rank);
    confettiRain(r.rank >= 5 ? 240 : r.rank >= 4 ? 140 : 70);
    flashText(r.rank >= 5 ? "LR降臨!!!!" : r.rank >= 4 ? "UR確定!!!" : "SSR!!", r.id);
  } else if (r.rank === 2) {
    flashText("SR!", "SR");
  } else if (r.id === "FREE") {
    flashText("タダ!!", "FREE");
  }
}

// カードの周りでキラキラ光る星
function sparkles(rect, n, colors) {
  const fx = $("fx");
  for (let i = 0; i < n; i++) {
    const s = document.createElement("b");
    s.className = "twinkle";
    s.textContent = "✦";
    const side = Math.random();
    const x = rect.left - 20 + Math.random() * (rect.width + 40);
    const y = side < 0.5 ? rect.top - 20 + Math.random() * 60 : rect.bottom - 40 + Math.random() * 60;
    s.style.left = (i % 2 ? x : (Math.random() < 0.5 ? rect.left - 10 : rect.right - 10) + Math.random() * 20) + "px";
    s.style.top = (i % 2 ? y : rect.top + Math.random() * rect.height) + "px";
    s.style.color = colors[i % colors.length];
    s.style.fontSize = 12 + Math.random() * 22 + "px";
    s.style.animationDelay = Math.random() * 900 + "ms";
    fx.appendChild(s);
    setTimeout(() => s.remove(), 2400);
  }
}

// ---------- 描画 ----------
function itemUrl(it) {
  return `https://booth.pm/ja/items/${it.id}`;
}

function priceText(it) {
  return it.price == null ? "" : it.price === 0 ? "無料" : `¥${it.price.toLocaleString()}〜`;
}

// CSS が古いままキャッシュされていても確実に隠れるよう、JS 側でも hidden を切り替える
function applyDopaVisibility() {
  document.body.classList.toggle("dopa", state.dopa);
  document.querySelectorAll(".dopa-only, .rarity").forEach((el) => (el.hidden = !state.dopa));
}

function renderGenres() {
  const nav = $("genres");
  nav.innerHTML = "";
  for (const g of [ALL, ...GENRES]) {
    const count = pool(g.id).length;
    const b = document.createElement("button");
    b.type = "button";
    b.className = "chip" + (g.id === state.genre ? " active" : "");
    b.innerHTML = `${g.emoji} ${g.label} <small>${count}</small>`;
    b.disabled = count === 0;
    b.setAttribute("aria-pressed", g.id === state.genre);
    b.onclick = () => setGenre(g.id);
    nav.appendChild(b);
  }
}

function clearCard() {
  $("aura").dataset.rarity = "";
  $("rarity").textContent = "";
  $("rarity").className = "rarity";
  $("thumb").removeAttribute("src");
  $("open").removeAttribute("href");
  $("thumbLink").removeAttribute("href");
  $("card").dataset.rarity = "";
}

function render() {
  const card = $("card");
  const count = pool().length;
  const g = state.genre === "all" ? ALL : GENRES.find((g) => g.id === state.genre);
  $("next").disabled = $("ten").disabled = count === 0;
  $("next").textContent = state.pending || state.index >= state.history.length - 1 ? "🎲 引く" : "次へ →";

  if (state.pending || !state.history[state.index]) {
    clearCard();
    card.classList.add("placeholder");
    $("genreTag").textContent = g ? `${g.emoji} ${g.label}${state.freeOnly ? "（無料のみ）" : ""}` : "";
    if (count === 0) {
      $("name").textContent = state.freeOnly ? "この条件の無料商品がありません" : "商品データがありません";
      $("shop").textContent = state.freeOnly ? "「無料のみ」を外すか、別の項目を選んでください" : "data/items.json を生成してください（README 参照）";
    } else {
      $("name").textContent = "「🎲 引く」か「🎰 10連ガチャ」を押してね";
      $("shop").textContent = `${count.toLocaleString()} 件の中からランダムに選びます`;
    }
    $("price").textContent = "";
    $("counter").textContent = state.history.length ? `– / ${state.history.length}` : "";
    $("prev").disabled = state.index < 0;
    applyDopaVisibility();
    return;
  }

  const it = state.history[state.index];
  const url = itemUrl(it);
  const ig = GENRES.find((g) => g.id === it.genre);
  const r = rarityOf(it);
  card.classList.remove("placeholder", "enter");
  void card.offsetWidth; // アニメーションを再生し直す
  card.classList.add("enter");
  card.dataset.rarity = r.id;
  $("aura").dataset.rarity = state.dopa && r.rank >= 3 ? r.id : "";
  const img = $("thumb");
  if (img.getAttribute("src") !== it.thumb) {
    img.classList.add("loading"); // 前の画像が残らないよう読み込み完了まで隠す
    img.onload = img.onerror = () => img.classList.remove("loading");
    img.src = it.thumb;
  }
  img.alt = it.name;
  $("thumbLink").href = url;
  $("open").href = url;
  $("name").textContent = it.name;
  $("shop").textContent = it.shop ? `by ${it.shop}` : "";
  $("price").textContent = priceText(it);
  $("rarity").textContent = r.id;
  $("rarity").className = `rarity r-${r.id}`;
  $("genreTag").textContent = ig ? `${ig.emoji} ${ig.label}` : "";
  $("counter").textContent = `${state.index + 1} / ${state.history.length}`;
  $("prev").disabled = state.index <= 0;
  applyDopaVisibility();
}

// ---------- 入力 ----------
$("next").onclick = next;
$("prev").onclick = prev;
$("ten").onclick = openTen;
$("tenAgain").onclick = () => { if (state.busy) skip(); else openTen(); };
$("tenAgainBottom").onclick = $("tenAgain").onclick;
$("tenCloseBottom").onclick = closeTen;
$("tenSkip").onclick = skip;
$("tenClose").onclick = closeTen;
$("tenModal").addEventListener("click", (e) => { if (e.target === $("tenModal")) closeTen(); });
$("summon").addEventListener("click", skip);
$("cutin").addEventListener("click", skip);
$("capsules").addEventListener("click", skip);

$("freeOnly").checked = state.freeOnly;
$("freeOnly").onchange = (e) => {
  state.freeOnly = e.target.checked;
  localStorage.setItem("freeOnly", state.freeOnly ? "1" : "0");
  if (!state.busy) resetPending();
};
// 説明文の開閉状態を記憶
for (const id of ["rarityNote", "notice"]) {
  const el = $(id);
  if (localStorage.getItem("fold:" + id) === "1") el.open = false;
  el.addEventListener("toggle", () => localStorage.setItem("fold:" + id, el.open ? "0" : "1"));
}

$("sound").checked = state.sound;
$("sound").onchange = (e) => {
  state.sound = e.target.checked;
  localStorage.setItem("sound", state.sound ? "1" : "0");
  if (state.sound) beep(2);
};
$("dopa").checked = state.dopa;
$("dopa").onchange = (e) => {
  state.dopa = e.target.checked;
  localStorage.setItem("dopa", state.dopa ? "1" : "0");
  applyDopaVisibility();
  if (state.dopa) { beep(4); burst(null, 60); }
};

document.addEventListener("keydown", (e) => {
  if (e.target.closest("input, textarea") || e.altKey || e.ctrlKey || e.metaKey) return;
  if (state.busy && [" ", "Enter", "ArrowRight"].includes(e.key)) { e.preventDefault(); return skip(); }
  if (!$("tenModal").hidden) {
    if (e.key === "Escape") closeTen();
    else if (e.key === " " || e.key === "Enter") { e.preventDefault(); closeTen(); }
    else if (e.key === "t" || e.key === "T") openTen();
    return;
  }
  if (e.key === "ArrowRight" || e.key === " ") { e.preventDefault(); next(); }
  else if (e.key === "ArrowLeft") { e.preventDefault(); prev(); }
  else if (e.key === "t" || e.key === "T") openTen();
  else if (e.key === "Enter" && !e.target.closest("button, a")) {
    const it = !state.pending && state.history[state.index];
    if (it) window.open(itemUrl(it), "_blank", "noopener");
  }
});

// ---------- 起動 ----------
await load();
if (state.genre !== "all" && !GENRE_IDS.has(state.genre)) state.genre = "all";
resetPending();
