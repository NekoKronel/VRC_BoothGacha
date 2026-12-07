// ジャンル定義。フロントエンド(app.js)とデータ取得スクリプトの両方で使う。
// source.type:
//   "browse" … Booth のカテゴリ一覧 (https://booth.pm/ja/browse/<category>?tags[]=VRChat)
//   "search" … キーワード検索     (https://booth.pm/ja/search/<keyword>?tags[]=VRChat)
export const GENRES = [
  { id: "avatar",    label: "アバター",       emoji: "🧸", source: { type: "browse", value: "3Dキャラクター" } },
  { id: "hair",      label: "髪型",           emoji: "💇", source: { type: "search", value: "髪型" } },
  { id: "clothes",   label: "服",             emoji: "👗", source: { type: "browse", value: "3D衣装" } },
  { id: "accessory", label: "アクセサリー",   emoji: "💍", source: { type: "browse", value: "3D装飾品" } },
  { id: "gimmick",   label: "ギミック",       emoji: "⚙️", source: { type: "search", value: "ギミック" } },
  { id: "world",     label: "ワールド",       emoji: "🏙️", source: { type: "browse", value: "3D環境・ワールド" } },
  { id: "texture",   label: "テクスチャ",     emoji: "🎨", source: { type: "browse", value: "3Dテクスチャ" } },
  { id: "motion",    label: "モーション",     emoji: "💃", source: { type: "browse", value: "3Dモーション・アニメーション" } },
];
