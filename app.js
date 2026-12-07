import { GENRES } from "./scripts/genres.mjs";

const $ = (id) => document.getElementById(id);
const ALL = { id: "all", label: "すべて", emoji: "🎲" };
const PRELOAD = 3;

const state = {
  data: {},          // genreId -> items[]
  genre: localStorage.getItem("genre") || "all",
  queue: [],         // これから出す商品（シャッフル済み）
  history: [],       // 表示した商品
  index: -1,         // history 上の現在位置
};

// ---------- データ ----------
async function load() {
  try {
    const res = await fetch("data/items.json", { cache: "no-cache" });
    const json = await res.json();
    for (const [gid, items] of Object.entries(json.genres || {})) {
      state.data[gid] = items.map((it) => ({ ...it, genre: gid }));
    }
    if (json.updatedAt) $("updated").textContent = new Date(json.updatedAt).toLocaleString("ja-JP");
  } catch (e) {
    console.error(e);
  }
}

function pool(genre) {
  if (genre === "all") return Object.values(state.data).flat();
  return state.data[genre] || [];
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
  state.queue = shuffle(pool(state.genre).filter((it) => !recent.has(it.id)));
  if (!state.queue.length) state.queue = shuffle([...pool(state.genre)]);
}

function takeNext() {
  if (!state.queue.length) refillQueue();
  return state.queue.shift();
}

function preload() {
  state.queue.slice(0, PRELOAD).forEach((it) => {
    const img = new Image();
    img.referrerPolicy = "no-referrer";
    img.src = it.thumb;
  });
}

// ---------- 操作 ----------
function next() {
  if (state.index < state.history.length - 1) {
    state.index++;
  } else {
    const it = takeNext();
    if (!it) return render();
    state.history.push(it);
    if (state.history.length > 300) state.history.shift();
    state.index = state.history.length - 1;
  }
  render();
  preload();
}

function prev() {
  if (state.index > 0) {
    state.index--;
    render();
  }
}

function setGenre(id) {
  state.genre = id;
  localStorage.setItem("genre", id);
  // 戻る履歴は残したまま、新ジャンルの商品を履歴の末尾に積む
  state.history = state.history.slice(0, state.index + 1);
  refillQueue();
  renderGenres();
  next();
}

// ---------- 描画 ----------
function itemUrl(it) {
  return `https://booth.pm/ja/items/${it.id}`;
}

function renderGenres() {
  const nav = $("genres");
  nav.innerHTML = "";
  for (const g of [ALL, ...GENRES]) {
    const count = pool(g.id).length;
    const b = document.createElement("button");
    b.type = "button";
    b.className = "chip" + (g.id === state.genre ? " active" : "");
    b.textContent = `${g.emoji} ${g.label}`;
    b.title = `${count} 件`;
    b.disabled = count === 0;
    b.setAttribute("aria-pressed", g.id === state.genre);
    b.onclick = () => setGenre(g.id);
    nav.appendChild(b);
  }
}

function render() {
  const it = state.history[state.index];
  const card = $("card");
  if (!it) {
    $("name").textContent = "商品データがありません";
    $("shop").textContent = "data/items.json を生成してください（README 参照）";
    $("price").textContent = "";
    $("genreTag").textContent = "";
    $("thumb").removeAttribute("src");
    $("open").removeAttribute("href");
    $("thumbLink").removeAttribute("href");
    $("counter").textContent = "";
    $("prev").disabled = $("next").disabled = true;
    return;
  }
  const url = itemUrl(it);
  const g = GENRES.find((g) => g.id === it.genre);
  card.classList.remove("enter");
  void card.offsetWidth; // アニメーションを再生し直す
  card.classList.add("enter");
  $("thumb").src = it.thumb;
  $("thumb").alt = it.name;
  $("thumbLink").href = url;
  $("open").href = url;
  $("name").textContent = it.name;
  $("shop").textContent = it.shop ? `by ${it.shop}` : "";
  $("price").textContent = it.price == null ? "" : it.price === 0 ? "無料" : `¥${it.price.toLocaleString()}〜`;
  $("genreTag").textContent = g ? `${g.emoji} ${g.label}` : "";
  $("counter").textContent = `${state.index + 1} / ${state.history.length}`;
  $("prev").disabled = state.index <= 0;
  $("next").disabled = false;
}

// ---------- 入力 ----------
$("next").onclick = next;
$("prev").onclick = prev;

document.addEventListener("keydown", (e) => {
  if (e.target.closest("input, textarea") || e.altKey || e.ctrlKey || e.metaKey) return;
  if (e.key === "ArrowRight" || e.key === " ") { e.preventDefault(); next(); }
  else if (e.key === "ArrowLeft") { e.preventDefault(); prev(); }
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
if (state.genre !== "all" && !pool(state.genre).length) state.genre = "all";
renderGenres();
refillQueue();
next();
