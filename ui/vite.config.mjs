// NUI-Build (Vue-3-Migration Schritt 1, 14.12.2026 – ersetzt vue.config.js/vue-cli 4/webpack 4, ADR-039).
// FiveM lädt https://cfx-nui-islandv/html/index.html → relative Pfade, Ausgabe direkt in die Ressource.
//
// Übertragung aller Optionen der bisherigen vue.config.js (docs/specs/UI-vue3-migration.md, Abschnitt 5c):
//   publicPath './'                → base './'
//   outputDir ../resources/…/html  → build.outDir (gleicher Ordner)
//   `vue-cli-service build --no-clean` → build.emptyOutDir false (andere Dateien im Ausgabeordner bleiben liegen;
//                                    alte Bundles/Bilder räumt postbuild → scripts/prune-ui-bundles.mjs auf)
//   productionSourceMap false      → build.sourcemap false
//   filenameHashing true           → [hash] in allen Dateinamen; Ordner js/ css/ img/ fonts/ media/ wie bei vue-cli
//   chunk-vendors (vue-cli-Standard: node_modules in eigenes Bündel) → manualChunks
//   Alias '@' → src, Imports ohne .vue-Endung (webpack-Standard von vue-cli) → resolve.alias/extensions
//   lintOnSave false               → entfällt (Vite lintet nicht)
//   devServer                      → war nicht konfiguriert (Vite-Standard)
//   MergeScopedCssPlugin           → AUS: Scope-Hash von plugin-vue2 ≠ vue-loader 15 (Abschnitt 5c, offen)
//   Babel + core-js + browserslist → build.target 'chrome103' (FiveM-CEF ist Chromium; Begründung Abschnitt 5c)
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue2';

const src = fileURLToPath(new URL('./src', import.meta.url));
const outDir = fileURLToPath(new URL('../resources/[islandv]/islandv/html', import.meta.url));

/** Zielordner je Dateiart – wie vue-cli 4 (img/, fonts/, media/), damit prune-ui-bundles.mjs gleich bleibt */
function assetDir(name) {
  if (/\.css$/i.test(name)) return 'css';
  if (/\.(png|jpe?g|gif|webp|avif|svg|ico|bmp)$/i.test(name)) return 'img';
  if (/\.(woff2?|eot|ttf|otf)$/i.test(name)) return 'fonts';
  if (/\.(mp4|webm|ogg|mp3|wav|flac|aac)$/i.test(name)) return 'media';
  return 'assets';
}

export default defineConfig({
  base: './',
  plugins: [vue()],
  resolve: {
    alias: { '@': src },
    // vue-cli löste Imports ohne Endung auch zu .vue auf (z. B. `import Trade from './Trade'`)
    extensions: ['.mjs', '.js', '.mts', '.ts', '.jsx', '.tsx', '.json', '.vue'],
  },
  build: {
    outDir,
    emptyOutDir: false,
    sourcemap: false,
    // FiveM-NUI läuft im eingebauten Chromium (CEF). chrome103 ist bewusst konservativ gewählt (Abschnitt 5c):
    // ältere Syntax schadet nicht, neuere könnte auf einem älteren CEF nicht laufen. Gilt auch für CSS (cssTarget).
    target: 'chrome103',
    // CEF unterstützt <link rel="modulepreload"> nativ; es gibt keine dynamischen Importe → kein Polyfill nötig
    modulePreload: { polyfill: false },
    rollupOptions: {
      // Einstiegsname „app“ wie bei vue-cli (js/app.[hash].js, css/app.[hash].css)
      input: { app: fileURLToPath(new URL('./index.html', import.meta.url)) },
      output: {
        // Hash in Hex (8 Zeichen) wie bei vue-cli – Muster in scripts/prune-ui-bundles.mjs
        hashCharacters: 'hex',
        entryFileNames: 'js/[name].[hash].js',
        chunkFileNames: 'js/[name].[hash].js',
        assetFileNames: (info) => `${assetDir(info.names?.[0] ?? info.name ?? '')}/[name].[hash][extname]`,
        manualChunks(id) {
          if (id.includes('/node_modules/') || id.includes('\\node_modules\\')) return 'chunk-vendors';
          return undefined;
        },
      },
    },
  },
});
