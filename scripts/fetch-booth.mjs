#!/usr/bin/env node
// Booth の VRChat 製品一覧を取得して data/items.json を作る。
// Node.js 20 以上（組み込み fetch）で動作し、依存パッケージは不要。
//
//   node scripts/fetch-booth.mjs            # 全ジャンル
//   PAGES=3 node scripts/fetch-booth.mjs    # 1並び順あたりのページ数を変更
//   GENRES=hair,clothes node scripts/...    # 一部ジャンルだけ更新（他ジャンルは既存データを保持）
//
// 取得した商品は前回までのデータに「蓄積」する。毎日少しずつ深いページも巡回するので、
// 日がたつほど商品数が増える。各商品には最後に一覧で見かけた日（seen）を記録し、
// KEEP_DAYS 日見かけなかった商品（削除・非公開・タグ変更の可能性）は外す。

import { readFile, writeFile, mkdir } from "node:fs/promises";
import { GENRES } from "./genres.mjs";

const BASE = "https://booth.pm/ja";
const PAGES = Number(process.env.PAGES || 5);
// 取得パス: 人気順(既定) / 新着順 / 無料のみ(max_price=0)
const PASSES = [
  { label: "popular", params: {} },
  { label: "new", params: { sort: "new" } },
  { label: "free", params: { max_price: "0" } },
];
// 人気順の深いページを日替わりで巡回する: 1日 DEEP_PAGES ページずつ、PAGES+1〜DEEP_MAX ページを一周
const DEEP_PAGES = Number(process.env.DEEP_PAGES || 4);
const DEEP_MAX = Number(process.env.DEEP_MAX || 60);
const KEEP_DAYS = Number(process.env.KEEP_DAYS || 90);
const MAX_PER_GENRE = Number(process.env.MAX_PER_GENRE || 4000);
const DELAY_MS = Number(process.env.DELAY_MS || 1500);
const OUT = new URL("../data/items.json", import.meta.url);
const ONLY = process.env.GENRES ? process.env.GENRES.split(",") : null;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function listUrl(source, page, params) {
  const path = source.type === "browse" ? "browse" : "search";
  const u = new URL(`${BASE}/${path}/${encodeURIComponent(source.value)}`);
  u.searchParams.append("tags[]", "VRChat");
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  if (page > 1) u.searchParams.set("page", String(page));
  return u.toString();
}

function decode(s = "") {
  return s
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&")
    .trim();
}

const attr = (html, name) => {
  const m = html.match(new RegExp(`${name}="([^"]*)"`));
  return m ? decode(m[1]) : "";
};

// 一覧ページの HTML から商品カードを抜き出す
export function parseList(html) {
  const items = [];
  const chunks = html.split(/<li[^>]*class="[^"]*\bitem-card\b/).slice(1);
  for (const chunk of chunks) {
    const id = attr(chunk, "data-product-id") || (chunk.match(/\/items\/(\d+)/) || [])[1];
    if (!id) continue;
    const thumb =
      (chunk.match(/data-original="(https:\/\/booth\.pximg\.net\/[^"]+)"/) || [])[1] ||
      (chunk.match(/https:\/\/booth\.pximg\.net\/[^"'\s)]+\.(?:jpe?g|png|webp|gif)/) || [])[0];
    const name =
      attr(chunk, "data-product-name") ||
      decode((chunk.match(/item-card__title[^>]*>(?:\s*<a[^>]*>)?([^<]+)</) || [])[1]);
    const shop =
      decode((chunk.match(/item-card__shop-name[^>]*>([^<]+)</) || [])[1]) ||
      attr(chunk, "data-product-brand");
    const rawPrice = attr(chunk, "data-product-price");
    const price = rawPrice !== "" && !isNaN(rawPrice) ? Number(rawPrice) : null;
    if (!thumb || !name) continue;
    items.push({ id: String(id), name, shop, price, thumb: decode(thumb) });
  }
  return items;
}

async function fetchText(url) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(url, {
        headers: {
          "User-Agent": "booth-vrchat-random/1.0 (+static gallery; fetches public listing pages once a day)",
          "Accept-Language": "ja",
        },
      });
      if (res.status === 404) return "";
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.text();
    } catch (e) {
      console.warn(`  retry ${attempt}: ${url} (${e.message})`);
      await sleep(DELAY_MS * attempt * 2);
    }
  }
  return "";
}

function deepPages(day) {
  const span = Math.max(0, DEEP_MAX - PAGES);
  if (!span || !DEEP_PAGES) return [];
  const rounds = Math.ceil(span / DEEP_PAGES);
  const start = PAGES + 1 + (day % rounds) * DEEP_PAGES;
  return Array.from({ length: DEEP_PAGES }, (_, i) => start + i).filter((p) => p <= DEEP_MAX);
}

async function main() {
  let previous = {};
  try {
    previous = JSON.parse(await readFile(OUT, "utf8")).genres || {};
  } catch {}

  const today = new Date().toISOString().slice(0, 10);
  const day = Math.floor(Date.now() / 86400000);
  const cutoff = new Date(Date.now() - KEEP_DAYS * 86400000).toISOString().slice(0, 10);
  const deep = deepPages(day);
  console.log(`deep pages today: ${deep.join(",") || "-"}`);

  const genres = {};
  let fresh = 0;
  for (const g of GENRES) {
    const old = previous[g.id] || [];
    if (ONLY && !ONLY.includes(g.id)) {
      genres[g.id] = old;
      continue;
    }
    const map = new Map();
    const runs = PASSES.map((pass) => ({ ...pass, pages: Array.from({ length: PAGES }, (_, i) => i + 1) }));
    runs.push({ label: "deep", params: {}, pages: deep });
    for (const run of runs) {
      for (const page of run.pages) {
        const url = listUrl(g.source, page, run.params);
        const items = parseList(await fetchText(url));
        console.log(`${g.id} ${run.label} p${page}: ${items.length}`);
        items.forEach((it) => map.set(it.id, { ...it, seen: today }));
        await sleep(DELAY_MS);
        if (items.length === 0) break;
      }
    }
    fresh += map.size;
    // 前回までの商品に今回の結果を重ねる（名前・価格・サムネは最新で上書き）。
    // seen の無い旧データは今日見かけた扱いにして、ここから日数を数える
    const merged = new Map(old.map((it) => [it.id, { ...it, seen: it.seen || today }]));
    for (const [id, it] of map) merged.set(id, it);
    let list = [...merged.values()].filter((it) => it.seen >= cutoff);
    if (list.length > MAX_PER_GENRE) {
      list.sort((a, b) => (a.seen < b.seen ? 1 : a.seen > b.seen ? -1 : 0));
      list = list.slice(0, MAX_PER_GENRE);
    }
    console.log(`${g.id}: fetched ${map.size}, stored ${list.length} (prev ${old.length})`);
    genres[g.id] = list;
  }

  const total = Object.values(genres).reduce((n, a) => n + a.length, 0);
  if (fresh === 0 && !ONLY) {
    console.error("1件も取得できませんでした。Booth の HTML 構造が変わった可能性があります。");
    process.exit(1);
  }
  await mkdir(new URL("../data/", import.meta.url), { recursive: true });
  await writeFile(OUT, JSON.stringify({ updatedAt: new Date().toISOString(), genres }) + "\n");
  console.log(`saved ${total} items (fetched today ${fresh})`);
}

if (import.meta.url === `file://${process.argv[1]}`) main();
