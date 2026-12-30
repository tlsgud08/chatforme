// Exercise the real comparison component without production data or authentication.
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { join, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { chromium } from 'playwright';

const root = fileURLToPath(new URL('../', import.meta.url));
const fixture = await mkdtemp(join(root, 'stage-comparison-test-'));
let server, browser;
try {
  await writeFile(join(fixture, 'index.html'), '<div id="root"></div><script type="module" src="./fixture.tsx"></script>');
  await writeFile(join(fixture, 'fixture.tsx'), `
    import React, { useState } from 'react';
    import { createRoot } from 'react-dom/client';
    import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
    import { CharacterScaleComparison } from '@/components/StageCharactersEditor';
    import { DEFAULT_STAGE_UI, normalizeStageCharacters } from '@/lib/stageConfig';
    import WorkCast from '@/components/WorkCast';
    import StageModeEditor from '@/components/StageModeEditor';
    import '@/index.css';
    const characters = normalizeStageCharacters([
      { id: 'speaker', name: 'Speaker' }, { id: 'peer', name: 'Peer' }, { id: 'other', name: 'Other' },
    ]);
    function Fixture() {
      const [size, setSize] = useState({ width: 1280, height: 720 });
      const [config, setConfig] = useState({ enabled: true, characters, locations: [{ id: 'one', name: 'First' }] });
      if (location.search) return <><WorkCast workId="demo" /><StageModeEditor config={config} onChange={setConfig} /></>;
      return <CharacterScaleComparison character={characters[0]} allCharacters={characters}
        locations={[]} breathingEnabled={false} previewEmotion="" ui={DEFAULT_STAGE_UI}
        virtualSize={size} onVirtualSizeChange={setSize} showEmotePreview={false} onToggleEmotePreview={() => {}} />;
    }
    createRoot(document.getElementById('root')!).render(
      <QueryClientProvider client={new QueryClient()}><Fixture /></QueryClientProvider>
    );
  `);
  process.env.VITE_SUPABASE_URL = 'https://stage-comparison.test';
  process.env.VITE_SUPABASE_ANON_KEY = 'mock-anon-key';
  server = await createServer({ root, server: { host: '127.0.0.1', port: 0 }, logLevel: 'error' });
  await server.listen();
  browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  for (const width of [390, 1280]) {
    const page = await browser.newPage({ viewport: { width, height: 844 }, hasTouch: width === 390 });
    await page.route('https://stage-comparison.test/**', route => route.fulfill({ json: { portrait_layout: null } }));
    await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/${basename(fixture)}/index.html`);
    const toggle = page.getByRole('button', { name: '비화자 어둡게 미리보기' });
    const choose = async name => {
      await page.getByRole('button', { name: '비교 대상 선택' }).click();
      await page.getByRole('menuitemradio', { name, exact: true }).click();
    };
    const appearance = name => page.getByAltText(name, { exact: true }).evaluate(img => ({
      opacity: getComputedStyle(img).opacity, filter: getComputedStyle(img.parentElement).filter,
      mask: getComputedStyle(img).maskImage,
    }));
    await page.getByAltText('기준 실루엣').waitFor();
    assert.equal(await toggle.count(), 0);
    await choose('Peer');
    assert.equal(await toggle.getAttribute('aria-pressed'), 'false');
    const original = await appearance('Peer');
    assert.equal(original.opacity, '1');
    assert.match(original.filter, /brightness\(1\) saturate\(1\)/);
    assert.notEqual(original.mask, 'none');
    const speaker = await appearance('Speaker');
    const press = () => width === 390 ? toggle.tap() : toggle.click();
    await press();
    assert.equal(await toggle.getAttribute('aria-pressed'), 'true');
    await page.waitForFunction(() => getComputedStyle(document.querySelector('img[alt="Peer"]').parentElement).filter.includes('brightness(0.6)'));
    const dimmed = await appearance('Peer');
    assert.equal(dimmed.opacity, '1');
    assert.match(dimmed.filter, /brightness\(0.6\) saturate\(0.84\)/);
    assert.equal(dimmed.mask, original.mask);
    assert.deepEqual(await appearance('Speaker'), speaker);
    await press();
    await page.waitForFunction(() => getComputedStyle(document.querySelector('img[alt="Peer"]').parentElement).filter.includes('brightness(1)'));
    assert.deepEqual(await appearance('Peer'), original);
    await toggle.press('Space');
    assert.equal(await toggle.getAttribute('aria-pressed'), 'true');
    await choose('Other');
    assert.equal(await toggle.getAttribute('aria-pressed'), 'false');
    assert.equal((await appearance('Other')).opacity, '1');
    await choose('기본 실루엣 (100% 기준)');
    assert.equal(await toggle.count(), 0);
    const cast = [
      { name: 'Middle', offset_y: 0, top: 20 },
      { name: 'Tall', offset_y: -10, scale: 110, top: 25 },
      { name: 'Short', offset_y: 5, top: 35 },
      { name: 'Secret', hide_from_cast: true, top: 0 },
      { name: 'Empty', top: 100 },
      { name: 'Restricted', scale: 50, top: 0 },
    ];
    await page.route('**/rest/v1/work_stage_configs?*', route => {
      const params = new URL(route.request().url()).searchParams;
      assert.equal(params.get('config->>enabled'), 'eq.true');
      return route.fulfill({ json: [{ characters: cast.map(c => ({
        ...c, id: c.name, default_image_url: 'https://cast.test/' + c.name,
      })) }] });
    });
    await page.route('https://cast.test/**', route => {
      const entry = cast.find(c => route.request().url().endsWith('/' + c.name));
      assert.notEqual(entry.name, 'Secret');
      return route.fulfill({ contentType: 'image/svg+xml', headers: entry.name === 'Restricted' ? { 'Access-Control-Allow-Origin': 'https://other.test' } : { 'Access-Control-Allow-Origin': '*' },
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="60" height="100"><rect x="10" y="' + entry.top + '" width="40" height="100" fill="teal"/></svg>' });
    });
    await page.goto(page.url() + '?cast');
    const names = page.locator('.cast-track figcaption');
    await names.first().waitFor({ timeout: 8000 });
    assert.deepEqual(await names.allTextContents(), ['Restricted', 'Short', 'Middle', 'Tall']);
    const peaks = await page.locator('.cast-track img').evaluateAll(imgs => imgs.map((img, i) => {
      const rect = img.getBoundingClientRect();
      return rect.top + rect.height * [0, 0.35, 0.2, 0.25][i];
    }));
    assert(peaks[0] > peaks[1] && peaks[1] > peaks[2] && peaks[2] > peaks[3]);
    assert(await page.getByText(/투명 여백을 읽을 수 없어/).isVisible());
    await page.getByLabel('등장인물 확대').click();
    if (width === 390) {
      await page.getByLabel('다음 인물').click();
      await page.waitForFunction(() => document.querySelector('.cast-scroll').scrollLeft > 0);
    }
    for (const type of ['인물', '장소']) {
      await page.getByText(type, { exact: true }).click();
      const buttons = page.getByRole('button', { name: '+ ' + type + ' 추가', exact: true });
      assert.equal(await buttons.count(), 2);
      const before = await page.locator('.stage-mode-editor section').count();
      await buttons.last().click();
      assert.equal(await page.locator('.stage-mode-editor section').count(), before + 1);
    }
    await page.close();
  }
  console.log('Cinema comparison: opaque defaults, live dimming, restore, keyboard, mobile tap, peer switch, guide, cast order, CORS fallback and both bottom add buttons passed.');
} finally {
  await browser?.close();
  await server?.close();
  await rm(fixture, { recursive: true, force: true });
}
