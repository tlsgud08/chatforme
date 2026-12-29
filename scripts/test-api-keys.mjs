import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { readFileSync, writeFileSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const bundle = await build({
  stdin: {
    loader: 'ts',
    resolveDir: process.cwd(),
    contents: `export * from './src/lib/apiKeys';`,
  },
  bundle: true,
  format: 'esm',
  write: false,
});

const tempFile = join(tmpdir(), `inuchat-api-keys-${Date.now()}.mjs`);
writeFileSync(tempFile, bundle.outputFiles[0].text, 'utf8');

function makeStorage() {
  const map = new Map();
  return {
    map,
    failNextSet: false,
    getItem(key) {
      return map.has(key) ? map.get(key) : null;
    },
    setItem(key, value) {
      if (this.failNextSet) {
        this.failNextSet = false;
        throw new Error('QuotaExceededError');
      }
      map.set(key, String(value));
    },
    removeItem(key) {
      map.delete(key);
    },
  };
}

try {
  const mod = await import(pathToFileURL(tempFile).href);

  // 저장 + 공백 제거 + 읽어 검증
  globalThis.localStorage = makeStorage();
  assert.equal(mod.saveApiKeys({ openrouter: '  test-key  ' }), true);
  assert.equal(mod.getApiKey('openrouter'), 'test-key');
  assert.equal(mod.hasApiKey('openrouter'), true);
  assert.deepEqual(mod.loadApiKeysState(), { keys: { openrouter: 'test-key' }, corrupted: false });

  // 손상된 저장값은 빈 키와 구분된다
  globalThis.localStorage.map.set(mod.API_KEYS_STORAGE_KEY, '{broken');
  assert.deepEqual(mod.loadApiKeysState(), { keys: { openrouter: '' }, corrupted: true });
  globalThis.localStorage.map.set(mod.API_KEYS_STORAGE_KEY, JSON.stringify({ openrouter: 42 }));
  assert.equal(mod.loadApiKeysState().corrupted, true);

  // 용량 초과 시 재생성 가능한 캐시만 비우고 재시도한다
  globalThis.localStorage = makeStorage();
  globalThis.localStorage.map.set('inuchat.openrouter.modelCatalog', '[]');
  globalThis.localStorage.map.set('unrelated.user.data', 'keep');
  globalThis.localStorage.failNextSet = true;
  assert.equal(mod.saveApiKeys({ openrouter: 'retry-key' }), true);
  assert.equal(mod.getApiKey('openrouter'), 'retry-key');
  assert.equal(globalThis.localStorage.map.has('inuchat.openrouter.modelCatalog'), false);
  assert.equal(globalThis.localStorage.map.get('unrelated.user.data'), 'keep');

  // 삭제는 전용 함수로만
  assert.equal(mod.deleteApiKeys(), true);
  assert.equal(mod.getApiKey('openrouter'), '');

  // 설정 화면: 빈 값 저장 차단, 자동 저장, 삭제 버튼, 자동완성 차단
  const settings = readFileSync('src/pages/SettingsPage.tsx', 'utf8');
  assert.match(settings, /handleApiKeyChange/);
  assert.match(settings, /먼저 OpenRouter API 키를 입력하세요/);
  assert.match(settings, /저장된 API 키 삭제/);
  assert.match(settings, /autoComplete="off"/);
  assert.match(settings, /addEventListener\('storage'/);
  assert.match(settings, /다른 기기·앱·주소와는 공유되지 않/);

  console.log('test-api-keys: ok');
} finally {
  unlinkSync(tempFile);
}
