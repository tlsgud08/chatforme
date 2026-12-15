import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import vm from 'node:vm';
import { PGlite } from '@electric-sql/pglite';
import ts from 'typescript';
import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkGfm from 'remark-gfm';

const migrationDir = new URL('../supabase/migrations/', import.meta.url);
const migration = readdirSync(migrationDir).find(name => name.endsWith('_noise_text_rate.sql'));
assert.ok(migration);
const db = new PGlite();
try {
  await db.exec(`
    create role anon;
    create role authenticated;
    create function public.is_settings_admin() returns boolean language sql stable as
      $$ select current_setting('test.is_settings_admin', true) is not distinct from 'yes' $$;
  `);
  await db.exec(readFileSync(new URL(migration, migrationDir), 'utf8'));
  const read = async () => (await db.query('select frames_per_second, max_length from public.noise_text_settings')).rows[0];
  const setLength = length => db.query('update public.noise_text_settings set max_length = $1 where id = 1 returning max_length', [length]);
  const update = rate => db.query('update public.noise_text_settings set frames_per_second = $1 where id = 1 returning frames_per_second', [rate]);
  await db.exec('set role anon');
  await assert.rejects(read(), /permission denied/);
  await db.exec('set role authenticated');
  assert.deepEqual(await read(), { frames_per_second: 18, max_length: 20 });
  assert.deepEqual((await update(25)).rows, []);
  assert.deepEqual((await setLength(32)).rows, []);
  await db.exec("select set_config('test.is_settings_admin', 'yes', false)");
  assert.deepEqual((await update(25)).rows, [{ frames_per_second: 25 }]);
  await assert.rejects(update(0), /check constraint/);
  await assert.rejects(update(61), /check constraint/);
  assert.deepEqual((await setLength(32)).rows, [{ max_length: 32 }]);
  await assert.rejects(setLength(0), /check constraint/);
  await assert.rejects(setLength(101), /check constraint/);
  await assert.rejects(db.exec('delete from public.noise_text_settings'), /permission denied/);
  await db.exec("select set_config('test.is_settings_admin', 'no', false)");
  assert.deepEqual(await read(), { frames_per_second: 25, max_length: 32 });
} finally {
  await db.close();
}

const source = readFileSync(new URL('../src/lib/noiseTextAnimation.ts', import.meta.url), 'utf8')
  .replace(/^import .*$/gm, '').replace(/\bexport /g, '');
const timers = new Map();
const listeners = new Map();
let nextTimerId = 0;
let observers = 0;
let observer;
const motion = { matches: false, addEventListener: () => {}, removeEventListener: () => {} };
const document = {
  hidden: false,
  addEventListener: (name, listener) => listeners.set(name, listener),
  removeEventListener: name => listeners.delete(name),
};
const { observeNoiseText, applyNoiseTextRate } = vm.runInNewContext(
  ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText
    + '\n({ observeNoiseText, applyNoiseTextRate })',
  {
    window: {
      setInterval(fn, delay) { const id = ++nextTimerId; timers.set(id, { fn, delay }); return id; },
      clearInterval: id => timers.delete(id),
      matchMedia: () => motion,
    },
    document,
    IntersectionObserver: class {
      constructor(callback) { observers++; observer = this; this.callback = callback; }
      observe() {}
      unobserve() {}
      disconnect() {}
    },
    defaultNoiseTextConfig: { frames_per_second: 18, max_length: 20 },
    maxNoiseTextLength: 100,
  },
);
const visibleElement = {};
const offscreenElement = {};
const visibleText = { data: '' };
const offscreenText = { data: '' };
const stopVisible = observeNoiseText(visibleElement, visibleText, 5);
const stopOffscreen = observeNoiseText(offscreenElement, offscreenText, 5);
assert.equal(observers, 1);
observer.callback([{ target: visibleElement, isIntersecting: true }], observer);
assert.equal(timers.size, 1);
assert.equal([...timers.values()][0].delay, 1000 / 18);
applyNoiseTextRate(25);
assert.equal(timers.size, 1);
assert.equal([...timers.values()][0].delay, 40);
[...timers.values()][0].fn();
assert.equal(visibleText.data.length, 5);
assert.equal(offscreenText.data, '');
document.hidden = true;
listeners.get('visibilitychange')();
assert.equal(timers.size, 0);
applyNoiseTextRate(50);
document.hidden = false;
listeners.get('visibilitychange')();
assert.equal(timers.size, 1);
assert.equal([...timers.values()][0].delay, 20);
stopVisible();
stopOffscreen();
assert.equal(timers.size, 0);
assert.equal(listeners.size, 0);
const asModule = (text) => 'data:text/javascript;base64,' + Buffer.from(ts.transpileModule(text, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText).toString('base64');
const configModule = asModule(readFileSync(new URL('../src/lib/noiseTextConfig.ts', import.meta.url), 'utf8'));
const grammar = readFileSync(new URL('../src/lib/remarkNoiseText.ts', import.meta.url), 'utf8')
  .replace("'micromark-core-commonmark'", JSON.stringify(import.meta.resolve('micromark-core-commonmark')))
  .replace("'./noiseTextConfig'", JSON.stringify(configModule));
const grammarPlugin = (await import(asModule(grammar))).default;
const { splitNoiseCodeText } = await import(configModule);
const parse = (value, maxLength = 20) => unified().use(remarkParse).use(remarkGfm).use(grammarPlugin, { maxLength }).parse(value).children[0].children;
const tag = '{noise=5}';
for (const [marker, type] of [['*', 'emphasis'], ['**', 'strong']]) {
  const phrase = parse('나는' + marker + tag + ' 라고 해' + marker);
  assert.equal(phrase[1].type, type);
  assert.equal(phrase[1].children[0].type, 'noiseText');
  assert.equal(phrase[1].children[1].value, ' 라고 해');
  assert.equal(parse('나는' + marker + tag + marker + '라고 해')[1].type, type);
  assert.equal(parse(marker + tag + marker)[0].type, type);
}
assert.equal(parse('나는***' + tag + '***라고 해')[1].children[0].children[0].type, 'noiseText');
assert.equal(parse('기존 *강조* ' + tag)[1].type, 'emphasis');
assert.equal(parse('`*' + tag + '*`')[0].type, 'inlineCode');
assert.equal(parse('나는\\*' + tag + '*라고 해')[0].value, '나는*');
assert.equal(parse('{noise=21}')[0].type, 'text');
assert.equal(parse('{noise=100}', 100)[0].data.hProperties['data-noise-text'], 100);
assert.equal(parse('{noise=33}', 32)[0].type, 'text');
for (const literal of ['{{noisetext=5}}', '{{noise=5}}', '{noise=5}}', '{{noise=5}', '{noise=5', '{noise=0}', '{noise=01}', '{noise=}', '{PC}']) {
  assert.deepEqual(parse(literal).map(({ type, value }) => [type, value]), [['text', literal]]);
}
assert.equal(parse('{noise=2}{noise=3}').length, 2);
assert.equal(parse('{noise=5}', 4)[0].type, 'text');
assert.deepEqual(splitNoiseCodeText('  앞 {noise=5}\n**{noise=2}** 뒤\n', 20), ['  앞 ', 5, '\n**', 2, '** 뒤\n']);
assert.deepEqual(splitNoiseCodeText('{noise=2}{noise=3}', 20), [2, 3]);
assert.deepEqual(splitNoiseCodeText('{noise=100}', 100), [100]);
for (const literal of ['{{noisetext=5}}', '{{noise=5}}', '{noise=5}}', '{{noise=5}', '{noise=5', '{noise=0}', '{noise=01}', '{noise=}', '{noise=21}', '{noise=101}', '{noise=10000}', '{PC}']) {
  assert.deepEqual(splitNoiseCodeText(literal, 20), [literal]);
}
assert.deepEqual(splitNoiseCodeText('{{noise=5}} {noise=2}', 20), ['{{noise=5}} ', 2]);
assert.deepEqual(splitNoiseCodeText('{noise=5}', 4), ['{noise=5}']);
console.log('Noise text: admin-only settings, validated rate and length, one visible-only timer, adjacent Korean emphasis and code rendering rules passed.');
