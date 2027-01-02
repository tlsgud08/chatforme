import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { build } from 'esbuild';
import { chromium } from 'playwright';

const indexCss = readFileSync(new URL('../src/index.css', import.meta.url), 'utf8');
const bundle = await build({
  stdin: { loader:'tsx', resolveDir:process.cwd(), contents:`
    import {createRoot} from 'react-dom/client';
    import {useState} from 'react';
    import Editor from './src/components/PromptPartsEditor';
    window.addEventListener('inuchat:confirm-dialog', e=>e.detail.resolve(true));
    window.__copied = [];
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: async (value) => { window.__copied.push(value); },
      },
    });
    function App() {
      const [work,set] = useState({main_prompt:'first'});
      window.work=work;
      window.setWork=set;
      window.newWork=()=>set({main_prompt:'',start_with_parts:true});
      return <Editor work={work} patch={p=>set({...work,...p})} count={(s,n)=>s.length+'/'+n}/>;
    }
    createRoot(document.body).render(<App/>);
  ` }, bundle:true, write:false, jsx:'automatic',
});
const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
try {
  const page = await browser.newPage({viewport:{width:375,height:800}});
  page.setDefaultTimeout(3000);
  await page.route('http://localhost/',route=>route.fulfill({contentType:'text/html',body:'<body></body>'}));
  await page.goto('http://localhost/');
  await page.addStyleTag({content:indexCss});
  await page.addScriptTag({content:bundle.outputFiles[0].text});
  const click = name=>page.getByRole('button',{name}).first().click();
  const text = ()=>page.evaluate(()=>window.work.main_prompt);
  const lastCopied = ()=>page.evaluate(()=>window.__copied.at(-1));

  // Initial plain legacy -> blocks (single paragraph converts immediately)
  await click('프롬프트 블록으로 전환');
  assert.equal(await page.locator('textarea').count(),0);
  await page.getByLabel('블록 1 이름').fill('hidden');
  await click('블록 1 유형');
  await page.getByRole('menuitemradio',{name:'세계관'}).click();
  await click('블록 1 유형');
  await page.keyboard.press('Escape');
  assert.equal(await page.getByRole('menu').count(),0);
  assert.equal(await page.locator('select').count(),0);
  await click('블록 추가');
  await page.getByLabel('블록 2 본문').fill('second');
  await click('아래로 이동');
  assert.equal(await text(),'second\n\nfirst');

  // Copy full prompt as legacy text directly from blocks mode
  await click('전체 본문 복사');
  assert.equal(await lastCopied(),'second\n\nfirst');

  // Switch to legacy: shows locked boundary markers that cannot be selected/edited
  await click('레거시로 전환');
  const markers = page.locator('.prompt-legacy-marker');
  assert.equal(await markers.count(),2);
  const markerStyle = await markers.first().evaluate(el => {
    const cs = getComputedStyle(el);
    return { userSelect: cs.userSelect, pointerEvents: cs.pointerEvents };
  });
  assert.equal(markerStyle.userSelect,'none');
  assert.equal(markerStyle.pointerEvents,'none');

  // Editing in locked-marker legacy syncs back losslessly without conflict dialog
  await page.getByLabel('레거시 구간 1 (블록 1)').fill('second-edited');
  assert.equal(await text(),'second-edited\n\nfirst');
  await click('전체 본문 복사');
  assert.equal(await lastCopied(),'second-edited\n\nfirst');
  await click('프롬프트 블록으로 전환');
  assert.equal(await page.getByLabel('블록 2 이름').inputValue(),'hidden');
  assert.equal(await page.getByLabel('블록 2 유형').textContent(),'세계관');
  assert.equal(await text(),'second-edited\n\nfirst');

  // Add a stage-only block and verify it survives legacy editing and smart merge
  await click('블록 추가');
  await page.getByLabel('블록 3 이름').fill('시네마 연출');
  await click('블록 3 적용 모드');
  await page.getByRole('menuitemradio',{name:'시네마'}).click();
  await page.getByLabel('블록 3 본문').fill('stage-only-body');
  assert.equal(await page.evaluate(()=>window.work.stage_main_prompt),'second-edited\n\nfirst\n\nstage-only-body');
  await click('시네마 본문 복사');
  assert.equal(await lastCopied(),'second-edited\n\nfirst\n\nstage-only-body');

  // Switch to legacy -> switch to plain text editing -> edit -> smart merge preserves metadata & stage block
  await click('레거시로 전환');
  assert.equal(await markers.count(),3);
  await click('순수 텍스트 편집');
  await page.locator('textarea').fill('second-smart\n\nfirst');
  await click('프롬프트 블록으로 전환');
  await click('기존 블록에 반영');
  assert.equal(await page.getByLabel('블록 2 이름').inputValue(),'hidden');
  assert.equal(await page.getByLabel('블록 3 이름').inputValue(),'시네마 연출');
  assert.equal(await text(),'second-smart\n\nfirst');
  assert.equal(await page.evaluate(()=>window.work.stage_main_prompt),'second-smart\n\nfirst\n\nstage-only-body');

  // Plain legacy conflict cancel / restore / replace still work
  await click('레거시로 전환');
  await click('순수 텍스트 편집');
  await page.locator('textarea').fill('edited');
  await click('프롬프트 블록으로 전환');
  await click('취소');
  assert.equal(await text(),'edited');
  await click('프롬프트 블록으로 전환');
  await click('이전 블록');
  await page.getByLabel('블록 2 이름').waitFor();
  assert.equal(await text(),'second-smart\n\nfirst');
  await click('레거시로 전환');
  await click('순수 텍스트 편집');
  await page.locator('textarea').fill('x'.repeat(32001));
  await click('프롬프트 블록으로 전환');
  await click('현재 본문을 한 블록으로 가져오기');
  assert.equal(await page.locator('textarea').count(),0);
  await click('블록 1 펼치기');
  await page.getByLabel('블록 1 본문').waitFor();
  assert.equal((await text()).length,32001);
  await click('삭제');
  await page.locator('textarea').waitFor({state:'detached'});
  assert.equal(await text(),'');

  // Auto-split import from markdown headings
  await page.evaluate(()=>window.setWork({
    main_prompt:'# 세계관\n마법이 존재하는 대륙.\n\n## 등장인물\n주인공은 여행자다.',
  }));
  await click('프롬프트 블록으로 전환');
  await click('2개 블록으로 가져오기');
  assert.equal(await page.getByLabel('블록 1 이름').inputValue(),'세계관');
  assert.equal(await page.getByLabel('블록 1 유형').textContent(),'세계관');
  assert.equal(await page.getByLabel('블록 2 이름').inputValue(),'등장인물');
  assert.equal(await page.getByLabel('블록 2 유형').textContent(),'인물');

  // Split block at cursor and merge with next block
  await click('블록 1 펼치기');
  await page.getByLabel('블록 1 본문').fill('alpha beta');
  await page.getByLabel('블록 1 본문').evaluate(el => { el.focus(); el.setSelectionRange(5, 5); });
  await click('커서에서 나누기');
  assert.equal(await page.getByLabel('블록 1 본문').inputValue(),'alpha');
  assert.equal(await page.getByLabel('블록 2 본문').inputValue(),'beta');
  await click('아래 블록과 합치기');
  assert.equal(await page.getByLabel('블록 1 본문').inputValue(),'alpha\n\nbeta');

  // Existing newWork, filter, custom kind, collapse/expand, and focus overlay checks
  await page.evaluate(()=>window.newWork());
  await click('블록 1 유형');
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  assert.equal(await page.locator('section').evaluate(el=>el.style.borderColor),'rgb(251, 191, 36)');
  await click('레거시로 전환');
  await page.getByRole('button',{name:'프롬프트 블록으로 전환'}).waitFor();
  assert.equal(await page.evaluate(()=>window.work.prompt_parts.mode),'legacy');
  await click('프롬프트 블록으로 전환');
  const filter = name => page.getByRole('group',{name:'블록 유형 필터'}).getByRole('button',{name}).click();
  const before = await page.evaluate(()=>window.work);
  await filter('인물');
  assert.equal(await page.locator('textarea').count(),0);
  assert.deepEqual(await page.evaluate(()=>window.work),before);
  await click('인물 블록 추가');
  await page.getByLabel('블록 2 본문').fill('middle');
  await filter('기타');
  await click('블록 1 펼치기');
  await page.getByLabel('블록 1 본문').fill('A');
  await click('기타 블록 추가');
  await page.getByLabel('블록 3 본문').fill('B');
  await click('아래로 이동');
  assert.equal(await text(),'B\n\nmiddle\n\nA');
  await filter('전체');
  assert.equal(await page.locator('textarea').count(),3);
  await click('모두 접기');
  assert.equal(await page.locator('textarea').count(),0);
  await click('모두 펼치기');
  assert.equal(await page.locator('textarea').count(),3);
  assert.equal(await page.getByLabel('블록 2 본문').inputValue(),'middle');
  const original = await text();
  await click('블록 유형 추가');
  await page.getByLabel('유형 이름').fill('장소');
  await page.getByRole('button',{name:'추가',exact:true}).click();
  assert.equal(await text(),original);
  const labels = await page.getByRole('group').getByRole('button').allTextContents();
  assert.ok(labels.join(' ').includes('장소0 기타2'));
  await click('장소 블록 추가');
  await page.getByLabel('블록 4 본문').fill('city');
  await click('레거시로 전환');
  await click('프롬프트 블록으로 전환');
  await filter('장소');
  await click('유형 편집');
  await page.getByLabel('유형 이름').fill('지역');
  await click('적용');
  await filter('지역');
  await click('유형 편집');
  await click('유형 삭제');
  await filter('기타');
  assert.equal(await page.getByLabel('블록 4 본문').inputValue(),'city');
  assert.equal(await text(),original+'\n\ncity');
  // Collapse / expand individual and all blocks
  await click('블록 1 접기');
  assert.equal(await page.locator('textarea').count(),2);
  await click('블록 1 펼치기');
  assert.equal(await page.locator('textarea').count(),3);
  // Focused fullscreen editing & block-to-block switching
  await click('블록 1 확대 편집');
  await page.getByRole('dialog').waitFor();
  assert.equal(await page.getByLabel('확대 편집 블록 1 본문').inputValue(),'B');
  await page.getByLabel('확대 편집 블록 1 본문').fill('B-expanded');
  await click('다음 블록으로');
  assert.equal(await page.getByLabel('확대 편집 블록 3 본문').inputValue(),'A');
  await page.keyboard.press('Escape');
  assert.equal(await page.getByRole('dialog').count(),0);
  assert.equal(await page.getByLabel('블록 1 본문').inputValue(),'B-expanded');
  console.log('Prompt blocks UI passed');
} finally { await browser.close(); }
