import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { chromium } from 'playwright';

const bundle = await build({
  stdin: { loader:'tsx', resolveDir:process.cwd(), contents:`
    import {createRoot} from 'react-dom/client';
    import {useState} from 'react';
    import Editor from './src/components/PromptPartsEditor';
    window.addEventListener('inuchat:confirm-dialog', e=>e.detail.resolve(true));
    function App() {
      const [work,set] = useState({main_prompt:'first'});
      window.work=work;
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
  await page.addScriptTag({content:bundle.outputFiles[0].text});
  const click = name=>page.getByRole('button',{name}).first().click();
  const text = ()=>page.evaluate(()=>window.work.main_prompt);
  await click('프롬프트 블록으로 전환');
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
  await click('레거시로 전환');
  await click('프롬프트 블록으로 전환');
  assert.equal(await page.getByLabel('블록 2 이름').inputValue(),'hidden');
  assert.equal(await page.getByLabel('블록 2 유형').textContent(),'세계관');
  await click('레거시로 전환');
  await page.locator('textarea').fill('edited');
  await click('프롬프트 블록으로 전환');
  await click('취소');
  assert.equal(await text(),'edited');
  await click('프롬프트 블록으로 전환');
  await click('이전 블록');
  await page.getByLabel('블록 2 이름').waitFor();
  assert.equal(await text(),'second\n\nfirst');
  await click('레거시로 전환');
  await page.locator('textarea').fill('x'.repeat(32001));
  await click('프롬프트 블록으로 전환');
  await click('현재 본문');
  await page.getByLabel('블록 1 본문').waitFor();
  assert.equal((await text()).length,32001);
  await click('삭제');
  await page.locator('textarea').waitFor({state:'detached'});
  assert.equal(await text(),'');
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
  await page.getByLabel('블록 1 본문').fill('A');
  await click('기타 블록 추가');
  await page.getByLabel('블록 3 본문').fill('B');
  await click('아래로 이동');
  assert.equal(await text(),'B\n\nmiddle\n\nA');
  await filter('전체');
  assert.equal(await page.locator('textarea').count(),3);
  assert.equal(await page.getByLabel('블록 2 본문').inputValue(),'middle');
  console.log('Prompt blocks UI passed');
} finally { await browser.close(); }
