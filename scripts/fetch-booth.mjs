#!/usr/bin/env node
// Booth の VRChat 製品一覧を取得して data/items.json を作る。
// Node.js 20 以上（組み込み fetch）で動作し、依存パッケージは不要。
//
//   node scripts/fetch-booth.mjs            # 全ジャンル
//   PAGES=3 node scripts/fetch-booth.mjs    # 1並び順あたりのページ数を変更
//   GENRES=hair,clothes node scripts/...    # 一部ジャンルだけ更新（他ジャンルは既存データを保持）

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

async function main() {
  let previous = {};
  try {
    previous = JSON.parse(await readFile(OUT, "utf8")).genres || {};
  } catch {}

  const genres = {};
  for (const g of GENRES) {
    if (ONLY && !ONLY.includes(g.id)) {
      genres[g.id] = previous[g.id] || [];
      continue;
    }
    const map = new Map();
    for (const pass of PASSES) {
      for (let page = 1; page <= PAGES; page++) {
        const url = listUrl(g.source, page, pass.params);
        const items = parseList(await fetchText(url));
        console.log(`${g.id} ${pass.label} p${page}: ${items.length}`);
        items.forEach((it) => map.set(it.id, it));
        await sleep(DELAY_MS);
        if (items.length === 0) break;
      }
    }
    // 取得に失敗したジャンルは前回のデータを残す
    genres[g.id] = map.size ? [...map.values()] : previous[g.id] || [];
  }

  const total = Object.values(genres).reduce((n, a) => n + a.length, 0);
  if (total === 0) {
    console.error("1件も取得できませんでした。Booth の HTML 構造が変わった可能性があります。");
    process.exit(1);
  }
  await mkdir(new URL("../data/", import.meta.url), { recursive: true });
  await writeFile(OUT, JSON.stringify({ updatedAt: new Date().toISOString(), genres }) + "\n");
  console.log(`saved ${total} items`);
}

if (import.meta.url === `file://${process.argv[1]}`) main();
