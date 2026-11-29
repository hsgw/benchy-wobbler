# Benchy Wobbler

**[Benchy Wobbler を使う](https://hsgw.github.io/benchy-wobbler/)**

3DBenchy や手持ちの STL にサイン波やねじりを加え、3D プレビューを見ながら編集できるツールです。変形したモデルはバイナリ STL として書き出せます。

## 主な機能

- 同梱の 3DBenchy または手持ちの STL を読み込み
- サイン波とねじりを組み合わせ、縦方向（Z）または船首・船尾方向（X）の軸、適用順、各パラメーターを調整
- 底面の処理方法の選択、元の形と変形後の切り替え
- 変形した STL の書き出しと、設定リンクの共有

共有 URL は `f`（底面処理：0 は None、1 は Keep bottom flat、2 は Cut by bottom）、`w`（波：振幅・波数・方向・位相）、`t`（ねじり角）で設定を表します。値は `_` で区切り、エフェクトの順に並びます。横軸は各エフェクト末尾の `_x` で表します。無効なエフェクトは含まれません。

底面の設定は、処理しない `None`、元の最低面を保つ `Keep bottom flat`、元の最低面より下を切り取り断面を塞ぐ `Cut by bottom` から選べます。カット境界が開いているなど、断面を作れない場合はエラーを表示します。元のメッシュの欠陥や変形後の自己交差は解消しないため、印刷前にスライサーで確認してください。

STL は端末内で処理されます。座標は mm として扱います。設定リンクに STL ファイル自体は含まれないため、手持ちのモデルで設定を再現する場合は、同じ STL を読み込んでください。

## 必要な環境

- Node.js 20.19 以降の 20 系、または 22.12 以降
- npm
- WebGL 2 と JavaScript に対応したブラウザ

## セットアップと起動

プロジェクトのルートで次のコマンドを実行します。

```sh
npm ci
npm run dev
```

ターミナルに表示された URL をブラウザで開きます。終了するときは、ターミナルで `Ctrl+C` を押してください。

## 使い方

1. 起動時に読み込まれる 3DBenchy を使うか、「Load STL」またはドラッグ＆ドロップで STL を読み込みます。
2. 「Randomize」で形を生成します。「Fine-tune」からエフェクトを追加し、パラメーターや順序を調整することもできます。エフェクトは上から順に適用されます。
3. プレビューを確認し、「Export STL」で保存します。「Copy link」で変形設定を共有できます。

## ビルド

```sh
npm run build
npm run preview
```

`npm run build` は配信用ファイルを `dist/` に生成します。`npm run preview` で生成結果をローカル確認できます。`dist/` は生成物のため、変更はソースに加えてから再ビルドしてください。

## GitHub Pages への公開

リポジトリの **Settings → Pages → Build and deployment → Source** で **GitHub Actions** を選びます。`main` への push または Actions からの手動実行で、`.github/workflows/pages.yml` がビルドと公開を行います。`dist/` は自動生成されるため、コミットする必要はありません。

## ディレクトリ構成

```text
├── index.html          画面の構造とエントリーポイント
├── public/             共有画像と同梱ライセンス
├── src/
│   ├── assets/         サンプル STL
│   ├── js/             操作、表示、メッシュ処理、設定
│   └── style.css       画面のスタイル
├── package.json        npm の依存関係とコマンド
├── package-lock.json   依存関係のバージョン固定
├── vite.config.js      Vite の設定
└── dist/               ビルド時に生成される配信用ファイル
```

## ライセンス

このプロジェクトは [MIT License](LICENSE) で公開します。Copyright (c) 2026 hsgw, 5z6p Instruments.

同梱の 3DBenchy STL は CC0 で配布されています。詳細は [3DBenchy ライセンス](https://www.3dbenchy.com/license/)を参照してください。

Three.js と three-mesh-bvh のライセンスは [THIRD_PARTY_LICENSES.txt](public/THIRD_PARTY_LICENSES.txt) にあります。
