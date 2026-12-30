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
    import WorkCast, { useWorkCast, WorkCastSection } from '@/components/WorkCast';
    import StageModeEditor from '@/components/StageModeEditor';
    import '@/index.css';
    const characters = normalizeStageCharacters([
      { id: 'speaker', name: 'Speaker' }, { id: 'peer', name: 'Peer' }, { id: 'other', name: 'Other' },
    ]);
    function CastDetailFixture({ workId }: { workId: string }) {
      const { data: cast } = useWorkCast(workId);
      return <>
        {cast && cast.position === 'top' && cast.characters.length > 0 && <WorkCastSection characters={cast.characters} />}
        <section className="v2-description"><h2>작품 소개</h2><p>소개 본문</p></section>
        {cast && cast.position === 'bottom' && cast.characters.length > 0 && <WorkCastSection characters={cast.characters} />}
      </>;
    }
    function Fixture() {
      const [size, setSize] = useState({ width: 1280, height: 720 });
      const [config, setConfig] = useState({ enabled: true, characters, locations: [{ id: 'one', name: 'First' }] });
      const mode = new URLSearchParams(location.search).get('cast');
      if (mode) return <><CastDetailFixture workId={'demo-' + mode} /><StageModeEditor config={config} onChange={setConfig} /></>;
      if (location.search === '?standalone') return <WorkCast workId="demo-standalone" />;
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
    const baseUrl = `http://127.0.0.1:${server.httpServer.address().port}/${basename(fixture)}/index.html`;
    await page.goto(baseUrl);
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
      { name: 'Tall', offset_y: -10, scale: 110, top: 25, bottom_fade: false },
      { name: 'Short', offset_y: 5, top: 35, bottom_fade: false, left_fade: 10 },
      { name: 'Secret', hide_from_cast: true, top: 0 },
      { name: 'Empty', top: 100 },
      { name: 'Restricted', scale: 50, top: 0 },
    ];
    let castImageRequests = 0;
    await page.route('**/rest/v1/work_stage_configs?*', route => {
      const params = new URL(route.request().url()).searchParams;
      assert.equal(params.get('config->>enabled'), null, 'cast query must work even when stage default enabled is false');
      const workParam = params.get('work_id') || '';
      const position = workParam.endsWith('-top') ? 'top' : workParam.endsWith('-hidden') ? 'hidden' : null;
      return route.fulfill({ json: [{
        cast_lineup_position: position,
        characters: cast.map(c => ({
          ...c, id: c.name, default_image_url: 'https://cast.test/' + c.name,
        })),
      }] });
    });
    await page.route('https://cast.test/**', route => {
      castImageRequests++;
      const entry = cast.find(c => route.request().url().endsWith('/' + c.name));
      assert.notEqual(entry.name, 'Secret');
      return route.fulfill({ contentType: 'image/svg+xml', headers: entry.name === 'Restricted' ? { 'Access-Control-Allow-Origin': 'https://other.test' } : { 'Access-Control-Allow-Origin': '*' },
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="60" height="100"><rect x="10" y="' + entry.top + '" width="40" height="100" fill="teal"/></svg>' });
    });
    // Default (bottom): renders below introduction
    await page.goto(baseUrl + '?cast=bottom');
    const names = page.locator('.cast-track figcaption');
    await names.first().waitFor({ timeout: 8000 });
    assert.deepEqual(await names.allTextContents(), ['Restricted', 'Short', 'Middle', 'Tall']);
    const bottomOrder = await page.evaluate(() => {
      const intro = document.querySelector('.v2-description');
      const lineup = document.querySelector('.work-cast');
      return Boolean(intro && lineup && (intro.compareDocumentPosition(lineup) & Node.DOCUMENT_POSITION_FOLLOWING));
    });
    assert.equal(bottomOrder, true, 'default bottom lineup appears after introduction');
    const peaks = await page.locator('.cast-track img').evaluateAll(imgs => imgs.map((img, i) => {
      const rect = img.getBoundingClientRect();
      return rect.top + rect.height * [0, 0.35, 0.2, 0.25][i];
    }));
    assert(peaks[0] > peaks[1] && peaks[1] > peaks[2] && peaks[2] > peaks[3]);
    const checkLineupBackdrop = async () => {
      const layout = await page.locator('.cast-track').evaluate(track => {
        const art = [...track.querySelectorAll('.cast-art')];
        const overlay = getComputedStyle(track, '::after');
        const caption = track.querySelector('figcaption');
        return {
          unit: parseFloat(getComputedStyle(track).fontSize),
          height: art[0].getBoundingClientRect().height,
          wrappers: art.map(el => getComputedStyle(el).maskImage),
          images: art.map(el => getComputedStyle(el.querySelector('img')).maskImage),
          blur: overlay.backdropFilter,
          gradient: overlay.backgroundImage,
          inset: [overlay.left, overlay.right, overlay.bottom],
          coversArt: parseFloat(overlay.top) < caption.offsetTop,
          namesAbove: Number(getComputedStyle(caption).zIndex) > Number(overlay.zIndex),
          pointerEvents: overlay.pointerEvents,
        };
      });
      assert(Math.abs(layout.height - layout.unit * 0.8) < 1, 'remove one of the previous nine grid intervals');
      assert(layout.wrappers.every(mask => mask === 'none'), 'no additional fade around character images');
      assert.equal(layout.images[3], 'none', 'respect disabled bottom fade');
      assert.match(layout.images[1], /to right/, 'keep the configured side fade');
      assert.doesNotMatch(layout.images[1], /to top/);
      assert.match(layout.images[2], /to top/, 'keep the default bottom fade');
      assert.match(layout.blur, /blur\(/);
      assert.match(layout.gradient, /rgba\(0, 0, 0, 0\.94\)/);
      assert.deepEqual(layout.inset, ['0px', '0px', '0px']);
      assert(layout.coversArt && layout.namesAbove, 'overlay spans the lower artwork behind the names');
      assert.equal(layout.pointerEvents, 'none');
    };
    await checkLineupBackdrop();
    assert(await page.getByText(/투명 여백을 읽을 수 없어/).isVisible());
    await page.getByLabel('등장인물 확대').click();
    await checkLineupBackdrop();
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
    // Top: renders above introduction
    await page.goto(baseUrl + '?cast=top');
    await page.locator('.cast-track figcaption').first().waitFor({ timeout: 8000 });
    const topOrder = await page.evaluate(() => {
      const intro = document.querySelector('.v2-description');
      const lineup = document.querySelector('.work-cast');
      return Boolean(intro && lineup && (lineup.compareDocumentPosition(intro) & Node.DOCUMENT_POSITION_FOLLOWING));
    });
    assert.equal(topOrder, true, 'top lineup appears before introduction');
    // Hidden: does not render or fetch cast images
    const requestsBeforeHidden = castImageRequests;
    await page.goto(baseUrl + '?cast=hidden');
    await page.locator('.v2-description').waitFor({ timeout: 8000 });
    await page.waitForTimeout(300);
    assert.equal(await page.locator('.work-cast').count(), 0, 'hidden lineup is not rendered');
    assert.equal(castImageRequests, requestsBeforeHidden, 'hidden lineup does not fetch cast images');
    await page.close();
  }
  console.log('Cinema comparison: opaque defaults, live dimming, restore, keyboard, mobile tap, peer switch, guide, cast order, top/bottom/hidden placement, CORS fallback and both bottom add buttons passed.');
} finally {
  await browser?.close();
  await server?.close();
  await rm(fixture, { recursive: true, force: true });
}
