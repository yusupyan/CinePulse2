#!/usr/bin/env node
/* CinePulse — запуск доменных тестов в Node.js без браузера.
 *
 * Извлекает тестовый набор из tests.html (единственный источник тестов),
 * подставляет DOM-заглушку и выполняет его в песочнице vm вместе с
 * файлами домена. Использование:  node tests/run-node.js
 */
'use strict';
const fs = require('fs');
const vm = require('vm');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(__dirname, 'tests.html'), 'utf8');
const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]);
if (!scripts.length) { console.error('Тестовый скрипт не найден в tests.html'); process.exit(1); }
const testCode = scripts[scripts.length - 1];

const sandbox = { document: null, console: { log: () => {}, warn: () => {}, error: console.error } };
sandbox.window = sandbox;
sandbox.document = {
  _nodes: {},
  getElementById(id) {
    if (!this._nodes[id]) this._nodes[id] = { innerHTML: '', textContent: '' };
    return this._nodes[id];
  }
};

[
  'js/domain/vectors.js',
  'js/data/movies.js',
  'js/data/questions.js',
  'js/domain/profile.js',
  'js/domain/recommend.js'
].forEach(f => {
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), sandbox, { filename: f });
});
vm.runInNewContext(testCode, sandbox, { filename: 'tests.html#inline' });

console.log('=== ' + sandbox.document._nodes['summary'].textContent + ' ===');
const fails = (sandbox.document._nodes['out'].innerHTML.match(/class="fail"/g) || []).length;
if (fails) {
  sandbox.document._nodes['out'].innerHTML.split('<li').slice(1).forEach(li => {
    if (li.includes('class="fail"')) {
      console.log('FAIL: ' + li.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());
    }
  });
  process.exit(1);
}
