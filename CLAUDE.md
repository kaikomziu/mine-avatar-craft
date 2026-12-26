# MineAvatarCraft の仕組み（作業前に読む）

素の HTML/CSS/JS、ビルドなし。AI には画像ではなく「設計図 JSON」を出させ、サイト側が組み立てる。

| ファイル | 役目 |
|---|---|
| js/model.js | 中核。`clean()` で入力を掃除 → `build()` で骨・箱・テクスチャを作る。DOM を使わない |
| js/prompt.js | AI への指示文。設計図の形式を変えたら必ずここも直す（見本は samples.js の1つめ） |
| js/ai.js / config.js | Gemini 呼び出しと返事の読み取り。ふだんは中継を使い、利用者が自分のキーを入れたときだけ直接呼ぶ |
| supabase/functions/mac-ai | AI の中継。js/prompt.js をそのまま読み込む |
| js/json.js | AI の返事を JSON として読む。小さな崩れは直す（軽いモデルは数字の抜けなどがよく起きる）。中継も使う |
| js/view.js | three.js の表示とドット選び |
| js/export.js | PNG 以外の書き出しと ZIP |
| js/app.js | 画面 |
| js/version.js | 版と更新履歴。CHANGELOG.md と揃える |

## 公開
- https://kaikomziu.github.io/mine-avatar-craft/ （GitHub Pages、main の直下。push すると反映される）
- 変えるたびに版を上げる: js/version.js と CHANGELOG.md。時刻は日本時間（Git Bash の `TZ=Asia/Tokyo date` は UTC を返すので使わない）
- 4D は実機未確認。確認できたら index.html の書き出し欄と README の注意書きを外す

## 決まりごと
- 座標は統合版の geometry と同じ（x- が右、z- が前）。three.js では x と、x・y の回転を反転する。回転順は ZYX
- top / bottom 面の絵は下端が前
- 手でぬった所は `edits`（`s,x,y` か `e番号[m],x,y`）に分けて持ち、組み立て直した後に重ねる。パーツの番号が変わるときは `moveEdits` で付け替える
- テクスチャは左上 64×64 が普通のスキン、残りに追加パーツを 1 ドットあけて詰める
- 動きの式は `motionValue`（プレビュー）と `motionAnim`（Molang）の 2 か所。揃える
- AI の出力とファイルは必ず `clean()` を通す。画面へは textContent で出す

## AI の中継（Supabase メイン kifnzvktwbomxthzvvgy）
- **js/prompt.js・json.js・samples.js・中継のどれかを変えたら配置し直す**（指示文が中継に同梱されるため）:
  `npx supabase functions deploy mac-ai --project-ref kifnzvktwbomxthzvvgy --no-verify-jwt --use-api`
- 回数: 1人（IP のハッシュ）1日 15 回、サイト全体 300 回。日本時間の0時に戻る。失敗した分は返す。数字は index.ts の先頭。15 回は index.html にも書いてある
- 表 `mac_ai_log`、関数 `mac_srv_use / mac_srv_refund / mac_srv_keys`（service_role だけ）。SQL は supabase/migrations
- キーは Vault の `mac_gemini_key_*`。なければ MetroBench の `mb_gemini_key_*` を共用する（今は共用）
- 呼べるのは kaikomziu.github.io と localhost だけ。別の場所で公開するなら ALLOW に足す
- モデルは順に試す。30 秒なにも届かない・503・404 なら次へ。無反応だったモデルはその依頼では二度と待たない。全滅したら少し待って 4 周まで試す（全体で 135 秒まで）。Gemini のモデルは予告より早く消えることがあるので、失敗が増えたらまずログの `gemini モデル名 状態` を見る

## 4D の書き出しが 2 種類ある理由
自作の形つきスキンパックは、最近の統合版で形が反映されないという報告がある。そのためプレイヤーの描画定義に自分用の形を足すリソースパックを本命にしている（`query.is_local_player` で自分だけに適用）。`data/player.entity.json` は 1.26.0 の公式サンプル。ゲーム更新で動きがおかしくなったら新しい物に差し替える。
