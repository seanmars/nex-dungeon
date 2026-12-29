// Bundles src/ and three.js into one self-contained torchlight-depths.html.
import { build } from 'esbuild';
import { readFileSync, writeFileSync } from 'node:fs';

const font = p => readFileSync(new URL(`node_modules/@fontsource/${p}`, import.meta.url)).toString('base64');
const inline = s => s.replace(/<\/script/gi, '<\\/script');
const three = await build({ stdin: { contents: `export * from 'three';`, resolveDir: import.meta.dirname }, bundle: true, minify: true, format: 'iife', globalName: 'THREE_LIB', write: false, legalComments: 'none', target: 'es2022' });
const viaGlobal = { name: 'three-global', setup(b) { b.onResolve({ filter: /^three$/ }, () => ({ path: 'three', namespace: 'g' })); b.onLoad({ filter: /.*/, namespace: 'g' }, () => ({ contents: 'module.exports = THREE_LIB' })); } };
const game = await build({ entryPoints: ['src/main.js'], bundle: true, format: 'iife', write: false, plugins: [viaGlobal], target: 'es2022', charset: 'utf8' });
const fill = { JERSEY: font('jersey-10/files/jersey-10-latin-400-normal.woff2'), JACQUARD: font('jacquard-12/files/jacquard-12-latin-400-normal.woff2'), THREE: inline(three.outputFiles[0].text), GAME: inline(game.outputFiles[0].text) };
const html = readFileSync('src/template.html', 'utf8').replace(/\{\{(\w+)\}\}/g, (_, k) => fill[k]);
writeFileSync('torchlight-depths.html', html);
console.log(`torchlight-depths.html ${(html.length / 1024).toFixed(0)} kB`);
