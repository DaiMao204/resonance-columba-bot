// Run node tools/trade-profile/build.cjs after changing the catalog, codec or editor.
const fs = require('node:fs');
const path = require('node:path');
const { build, buildSync } = require('esbuild');

const root = path.resolve(__dirname, '../..');
const outputPath = path.join(__dirname, '../trade-profile.html');

async function renderPage() {
  // Evaluate the project dictionaries at build time. Keep prices, unrelated game
  // configuration and Koishi itself out of the self-contained browser bundle.
  const code = buildSync({
    absWorkingDir: root,
    stdin: {
      contents: 'export * from "./src/interfaces/trade-profile"; export * from "./tools/trade-profile/presets"',
      resolveDir: root, loader: 'ts',
    },
    platform: 'node', format: 'cjs', bundle: true, write: false,
  }).outputFiles[0].text;
  const entry = { exports: {} };
  new Function('module', 'exports', 'require', code)(entry, entry.exports, require);
  const config = entry.exports;
  const keys = ['wulinyuan', 'tradeCities', 'tradeMasters', 'tradeRoles', 'tradeRoleTiers', 'tradeGoods', 'tradeCityMaster', 'tradeUnlockGoods', 'tradePresets'];
  const dictionary = keys.map(key => {
    if (!config[key]) throw new Error('Missing editor dictionary ' + key);
    return 'export const ' + key + ' = ' + JSON.stringify(config[key]);
  });
  const bundle = await build({
    absWorkingDir: __dirname, entryPoints: ['editor.ts'], bundle: true,
    platform: 'browser', target: 'es2020', minify: true, charset: 'utf8', write: false,
    plugins: [{
      name: 'trade-dictionary',
      setup(builder) {
        builder.onResolve({ filter: /(?:\/data\/trade-catalog|^\.\/presets)$/ }, () => ({
          path: 'profile', namespace: 'small',
        }));
        builder.onLoad({ filter: /.*/, namespace: 'small' }, () => ({ contents: dictionary.join(';\n') }));
      },
    }],
  });
  const template = fs.readFileSync(path.join(__dirname, 'page.html'), 'utf8');
  return template.replace('/* editor */', () => bundle.outputFiles[0].text);
}

module.exports = { renderPage, outputPath };
if (require.main === module) {
  renderPage().then(html => fs.writeFileSync(outputPath, html)).catch(error => {
    console.error(error);
    process.exitCode = 1;
  });
}
