# Benchy Warp

3DBenchy や手持ちの STL にサイン波やねじりを加え、3D プレビューを見ながら編集できるツールです。変形したモデルはバイナリ STL として書き出せます。

## 主な機能

- 同梱の 3DBenchy または手持ちの STL を読み込み
- サイン波とねじりを組み合わせ、適用順や各パラメーターを調整
- 底面付近の固定、元の形と変形後の切り替え
- 変形した STL の書き出しと、設定リンクの共有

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

1. 起動時に読み込まれる 3DBenchy を使うか、「STLを開く」またはドラッグ＆ドロップで STL を読み込みます。
2. エフェクトを追加し、パラメーターや順序を調整します。エフェクトは上から順に適用されます。
3. プレビューを確認し、「STLを書き出す」で保存します。「設定リンクをコピー」で変形設定を共有できます。

## ビルド

```sh
npm run build
npm run preview
```

`npm run build` は配信用ファイルを `dist/` に生成します。`npm run preview` で生成結果をローカル確認できます。`dist/` は生成物のため、変更はソースに加えてから再ビルドしてください。

## ディレクトリ構成

```text
├── index.html          画面の構造とエントリーポイント
├── src/
│   ├── assets/         サンプル STL
│   ├── js/             操作、表示、メッシュ処理、設定
│   └── style.css       画面のスタイル
├── package.json        npm の依存関係とコマンド
├── package-lock.json   依存関係のバージョン固定
├── vite.config.js      Vite の設定
├── .openai/            ホスティング設定
└── dist/               ビルド時に生成される配信用ファイル
```

## ライセンス

同梱の 3DBenchy STL は CC0 で配布されています。詳細は [3DBenchy ライセンス](https://www.3dbenchy.com/license/)を参照してください。

Three.js と three-mesh-bvh のライセンスは、インストール後の `node_modules/three/` と `node_modules/three-mesh-bvh/` にあります。
