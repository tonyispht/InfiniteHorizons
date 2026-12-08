import * as esbuild from 'esbuild';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
const common = { bundle: true, minify: !process.env.DEV, format: 'iife', write: false, target: 'es2020', legalComments: 'none' };
const worker = (await esbuild.build({ ...common, entryPoints: ['src/worker.js'] })).outputFiles[0].text;
const main = (await esbuild.build({ ...common, entryPoints: ['src/main.js'], define: { __WORKER_SOURCE__: JSON.stringify(worker) } })).outputFiles[0].text;
const page = readFileSync('src/page.html', 'utf8').replace('/*GAME*/', () => main.replace(/<\/script/gi, '<\\/script'));
mkdirSync('dist', { recursive: true });
writeFileSync('dist/index.html', page);
console.log('dist/index.html', (page.length / 1024 | 0) + ' KB');
