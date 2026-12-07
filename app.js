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
  queue: [],         // これから出す商品（シャッフル済み）
  history: [],       // 表示した商品
  index: -1,         // history 上の現在位置
};

// ---------- レアリティ（価格ベースのお遊び） ----------
const RARITIES = [
  { id: "FREE", min: 0, max: 0, rank: 0 },
  { id: "R", min: 1, max: 999, rank: 1 },
  { id: "SR", min: 1000, max: 2999, rank: 2 },
  { id: "SSR", min: 3000, max: 5999, rank: 3 },
  { id: "UR", min: 6000, max: Infinity, rank: 4 },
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
function next() {
  if (state.index < state.history.length - 1) {
    state.index++;
    render();
  } else {
    const it = takeNext();
    if (!it) return render();
    pushHistory(it);
    render();
    if (state.dopa) celebrate(rarityOf(it));
  }
  preload();
}

function prev() {
  if (state.index > 0) {
    state.index--;
    render();
  }
}

function resetAndNext() {
  // 戻る履歴は残したまま、新しい条件の商品を履歴の末尾に積む
  state.history = state.history.slice(0, state.index + 1);
  refillQueue();
  renderGenres();
  next();
}

function setGenre(id) {
  state.genre = id;
  localStorage.setItem("genre", id);
  resetAndNext();
}

// ---------- 10連 ----------
let tenTimers = [];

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

function openTen() {
  const items = drawTen();
  if (!items.length) return;
  items.forEach(pushHistory);
  render();

  const grid = $("tenGrid");
  grid.innerHTML = "";
  tenTimers.forEach(clearTimeout);
  tenTimers = [];

  const cards = items.map((it) => {
    const r = rarityOf(it);
    const a = document.createElement("a");
    a.className = "ten-card";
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
    grid.appendChild(a);
    return { el: a, r };
  });

  applyDopaVisibility();
  $("tenModal").hidden = false;
  document.body.classList.add("modal-open");

  if (!state.dopa) {
    cards.forEach((c) => c.el.classList.add("revealed"));
    $("tenSkip").hidden = true;
    return;
  }

  // ドパガキ演出: 1枚ずつめくる。高レア前は少しタメる
  $("tenSkip").hidden = false;
  cards.forEach((c) => c.el.classList.add("hidden-card"));
  const best = cards.reduce((m, c) => Math.max(m, c.r.rank), 0);
  if (best >= 3) {
    $("tenModal").classList.add(best >= 4 ? "aura-ur" : "aura-ssr");
    flashText(best >= 4 ? "虹演出!!" : "金演出!", best >= 4 ? "UR" : "SSR");
  }
  let t = best >= 3 ? 700 : 250;
  cards.forEach((c, i) => {
    tenTimers.push(setTimeout(() => revealCard(c), t));
    t += c.r.rank >= 3 ? 520 : 170;
    if (i === cards.length - 1) tenTimers.push(setTimeout(() => ($("tenSkip").hidden = true), t));
  });
}

function revealCard(c) {
  if (c.el.classList.contains("revealed")) return;
  c.el.classList.remove("hidden-card");
  c.el.classList.add("revealed");
  if (c.r.rank >= 3) {
    burst(c.el.getBoundingClientRect(), c.r.rank >= 4 ? 70 : 40);
    beep(c.r.rank);
  } else {
    beep(c.r.rank, true);
  }
}

function skipTen() {
  tenTimers.forEach(clearTimeout);
  tenTimers = [];
  [...$("tenGrid").children].forEach((el) => {
    el.classList.remove("hidden-card");
    el.classList.add("revealed");
  });
  $("tenSkip").hidden = true;
}

function closeTen() {
  tenTimers.forEach(clearTimeout);
  tenTimers = [];
  $("tenModal").hidden = true;
  $("tenModal").classList.remove("aura-ssr", "aura-ur");
  document.body.classList.remove("modal-open");
  preload();
}

// ---------- ドパガキ演出 ----------
let audio;
function beep(rank, quiet = false) {
  try {
    audio ||= new (window.AudioContext || window.webkitAudioContext)();
    const notes = [523, 587, 659, 784, 988];
    const seq = rank >= 3 ? [0, 2, 4].map((n) => notes[n] * (rank >= 4 ? 2 : 1)) : [notes[rank]];
    seq.forEach((f, i) => {
      const o = audio.createOscillator();
      const g = audio.createGain();
      o.type = rank >= 3 ? "square" : "triangle";
      o.frequency.value = f;
      const t0 = audio.currentTime + i * 0.07;
      g.gain.setValueAtTime(quiet ? 0.03 : 0.06, t0);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.18);
      o.connect(g).connect(audio.destination);
      o.start(t0);
      o.stop(t0 + 0.2);
    });
  } catch {}
}

const COLORS = ["#ff4d6d", "#ffd23f", "#3bceac", "#4cc9f0", "#b388ff", "#ff9f1c", "#fff"];
function burst(rect, n = 50) {
  const fx = $("fx");
  const cx = rect ? rect.left + rect.width / 2 : innerWidth / 2;
  const cy = rect ? rect.top + rect.height / 2 : innerHeight / 3;
  for (let i = 0; i < n; i++) {
    const p = document.createElement("i");
    const ang = Math.random() * Math.PI * 2;
    const dist = 80 + Math.random() * 260;
    p.style.left = cx + "px";
    p.style.top = cy + "px";
    p.style.background = COLORS[i % COLORS.length];
    p.style.setProperty("--dx", Math.cos(ang) * dist + "px");
    p.style.setProperty("--dy", Math.sin(ang) * dist + 120 + "px");
    p.style.setProperty("--rot", Math.random() * 720 + "deg");
    p.style.animationDuration = 700 + Math.random() * 600 + "ms";
    fx.appendChild(p);
    setTimeout(() => p.remove(), 1400);
  }
}

function flashText(text, cls) {
  const el = document.createElement("div");
  el.className = `fx-text fx-${cls}`;
  el.textContent = text;
  $("fx").appendChild(el);
  setTimeout(() => el.remove(), 1100);
}

function celebrate(r) {
  const card = $("card");
  card.classList.remove("dopa-hit", "shake");
  void card.offsetWidth;
  card.classList.add("dopa-hit");
  beep(r.rank, r.rank < 3);
  if (r.rank >= 3) {
    card.classList.add("shake");
    burst($("thumb").getBoundingClientRect(), r.rank >= 4 ? 90 : 50);
    flashText(r.rank >= 4 ? "UR確定!!!" : "SSR!!", r.id);
  } else if (r.id === "FREE") {
    flashText("タダ!!", "FREE");
  }
}

// ---------- 描画 ----------
// CSS が古いままキャッシュされていても確実に隠れるよう、JS 側でも hidden を切り替える
function applyDopaVisibility() {
  document.body.classList.toggle("dopa", state.dopa);
  document.querySelectorAll(".dopa-only, .rarity").forEach((el) => (el.hidden = !state.dopa));
}

function itemUrl(it) {
  return `https://booth.pm/ja/items/${it.id}`;
}

function priceText(it) {
  return it.price == null ? "" : it.price === 0 ? "無料" : `¥${it.price.toLocaleString()}〜`;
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

function render() {
  const it = state.history[state.index];
  const card = $("card");
  applyDopaVisibility();
  if (!it) {
    $("name").textContent = state.freeOnly ? "この条件の無料商品がありません" : "商品データがありません";
    $("shop").textContent = state.freeOnly ? "「無料のみ」を外すか、別の項目を選んでください" : "data/items.json を生成してください（README 参照）";
    $("price").textContent = "";
    $("genreTag").textContent = "";
    $("rarity").textContent = "";
    $("rarity").className = "rarity";
    $("thumb").removeAttribute("src");
    $("open").removeAttribute("href");
    $("thumbLink").removeAttribute("href");
    $("counter").textContent = "";
    $("prev").disabled = $("next").disabled = $("ten").disabled = true;
    return;
  }
  const url = itemUrl(it);
  const g = GENRES.find((g) => g.id === it.genre);
  const r = rarityOf(it);
  card.classList.remove("enter");
  void card.offsetWidth; // アニメーションを再生し直す
  card.classList.add("enter");
  card.dataset.rarity = r.id;
  const img = $("thumb");
  if (img.getAttribute("src") !== it.thumb) {
    img.classList.add("loading"); // 前の画像が残らないよう読み込み完了まで隠す
    img.onload = img.onerror = () => img.classList.remove("loading");
    img.src = it.thumb;
  }
  $("thumb").alt = it.name;
  $("thumbLink").href = url;
  $("open").href = url;
  $("name").textContent = it.name;
  $("shop").textContent = it.shop ? `by ${it.shop}` : "";
  $("price").textContent = priceText(it);
  $("rarity").textContent = r.id;
  $("rarity").className = `rarity r-${r.id}`;
  $("genreTag").textContent = g ? `${g.emoji} ${g.label}` : "";
  $("counter").textContent = `${state.index + 1} / ${state.history.length}`;
  $("prev").disabled = state.index <= 0;
  $("next").disabled = $("ten").disabled = false;
}

// ---------- 入力 ----------
$("next").onclick = next;
$("prev").onclick = prev;
$("ten").onclick = openTen;
$("tenAgain").onclick = openTen;
$("tenSkip").onclick = skipTen;
$("tenClose").onclick = closeTen;
$("tenModal").addEventListener("click", (e) => { if (e.target === $("tenModal")) closeTen(); });

$("freeOnly").checked = state.freeOnly;
$("freeOnly").onchange = (e) => {
  state.freeOnly = e.target.checked;
  localStorage.setItem("freeOnly", state.freeOnly ? "1" : "0");
  resetAndNext();
};
$("dopa").checked = state.dopa;
$("dopa").onchange = (e) => {
  state.dopa = e.target.checked;
  localStorage.setItem("dopa", state.dopa ? "1" : "0");
  applyDopaVisibility();
  if (state.dopa) { beep(4); burst(null, 40); }
};

document.addEventListener("keydown", (e) => {
  if (e.target.closest("input, textarea") || e.altKey || e.ctrlKey || e.metaKey) return;
  if (!$("tenModal").hidden) {
    if (e.key === "Escape") closeTen();
    else if (e.key === " " || e.key === "Enter") { e.preventDefault(); $("tenSkip").hidden ? closeTen() : skipTen(); }
    else if (e.key === "t" || e.key === "T") openTen();
    return;
  }
  if (e.key === "ArrowRight" || e.key === " ") { e.preventDefault(); next(); }
  else if (e.key === "ArrowLeft") { e.preventDefault(); prev(); }
  else if (e.key === "t" || e.key === "T") openTen();
  else if (e.key === "Enter" && !e.target.closest("button, a")) {
    const it = state.history[state.index];
    if (it) window.open(itemUrl(it), "_blank", "noopener");
  }
});

let touchX = null;
$("card").addEventListener("touchstart", (e) => { touchX = e.touches[0].clientX; }, { passive: true });
$("card").addEventListener("touchend", (e) => {
  if (touchX == null) return;
  const dx = e.changedTouches[0].clientX - touchX;
  touchX = null;
  if (Math.abs(dx) > 50) (dx < 0 ? next : prev)();
});

// ---------- 起動 ----------
await load();
if (state.genre !== "all" && !GENRE_IDS.has(state.genre)) state.genre = "all";
renderGenres();
refillQueue();
next();
