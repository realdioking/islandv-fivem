// NUI-Build: relative Pfade (FiveM lädt https://cfx-nui-islandv/html/index.html), Ausgabe direkt in die Ressource.

// Gesamtprüfung 13.12.2026 (Performance-Fund 4): doppelte scoped-Kopien gemeinsam genutzter Stylesheets im
// Produktions-CSS zusammenführen – nur wo die Gleichheit des Aussehens bewiesen ist (build/merge-scoped-css.js).
// Fehlt eine der genutzten Bibliotheken (postcss, postcss-selector-parser, hash-sum – alle über vue-cli/vue-loader
// installiert), baut die UI ohne Zusammenführung weiter (CSS dann nur größer, Aussehen gleich).
let MergeScopedCssPlugin = null;
try {
  ({ MergeScopedCssPlugin } = require('./build/merge-scoped-css'));
} catch (e) {
  console.warn(`MergeScopedCss nicht geladen (${e && e.message ? e.message : e}) – CSS wird nicht zusammengeführt`);
}

module.exports = {
  publicPath: './',
  outputDir: '../resources/[islandv]/islandv/html',
  lintOnSave: false,
  productionSourceMap: false,
  filenameHashing: true,
  configureWebpack: (config) => {
    if (MergeScopedCssPlugin && process.env.NODE_ENV === 'production') config.plugins.push(new MergeScopedCssPlugin({ uiDir: __dirname }));
  },
};
