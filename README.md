# MineAvatarCraft

ことばで伝えると、AI がマイクラ用のスキンと 4D スキン（立体パーツと動きつき）を作る Web サイトです。

**公開ページ: https://kaikomziu.github.io/mine-avatar-craft/**

4D スキンの書き出しは、マイクラ本体での表示をまだ確認していません。

- 制作: かるわか
- このサイトは AI（Claude Code）で作成しました
- 非公式のファン制作ツールです。Mojang・Microsoft の承認や提携はありません
- 3D 表示: [three.js](https://threejs.org/)（MIT）。`data/player.entity.json` は Mojang の bedrock-samples が元です

## 動かす
```powershell
python -m http.server 8826 --bind 127.0.0.1
```
http://localhost:8826 を開きます。テストは `npm test`（Node と Python が必要）。

仕組みは [CLAUDE.md](CLAUDE.md)、変更点は [CHANGELOG.md](CHANGELOG.md) にあります。
