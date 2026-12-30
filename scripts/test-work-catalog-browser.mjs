// Real mobile routes with fixture-only auth/data; no live account or model requests.
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { chromium } from 'playwright';
process.env.VITE_SUPABASE_URL='https://catalog-check.test';
process.env.VITE_SUPABASE_ANON_KEY='mock-anon-key';
const v2=process.argv.includes('--v2');
const userId='10000000-0000-0000-0000-000000000001',workId='20000000-0000-0000-0000-000000000001';
const user={id:userId,email:'fixture@example.test',aud:'authenticated',role:'authenticated'};
const work={id:workId,creator_id:userId,title:'빅토리아 3',description:'첫 번째 소개',detailed_description:['## 설명','<b>정보</b><script>throw 1</script>','<div style="padding: 8px">','','    <!-- nested HTML starts with a comment -->','    <div style="margin-bottom: 16px;">','      <strong style="color: #e5c158; font-size: 1.1em;" onclick="throw 1">도쿄 특구</strong>','      <p style="margin: 6px 0 0; color: #d0c8b8; font-size: 0.95em;">소개 본문</p>','    </div>','','    <!-- character cards -->','    <div style="display: grid; grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); gap: 16px;">','','        <div style="background: #1b1916; padding: 10px;">','          <img src="/logo-128.png" alt="인물 표지" style="width: 100%; height: 210px; object-fit: cover;" />','          <h4>인물 이름</h4>','        </div>','','    </div>','','</div>','','<div style="background-image: url(https://fixture.invalid/blocked); position: fixed; z-index: 999999; color: red">안전 확인</div>','','<style>body { display: none }</style>','','<a href="javascript:alert(1)">안전 링크</a>','','```html','<div>코드 예제</div>','```'].join('\n'),visibility:'public',thumbnail_url:'/logo-128.png',created_at:'2026-01-01',updated_at:'2026-01-01'};
const server=await createServer({server:{host:'127.0.0.1',port:0}});
await server.listen();
const origin=`http://127.0.0.1:${server.httpServer.address().port}`;
let browser;
try {
 browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
 const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
 await context.addInitScript(({user,v2})=>{
  if(!localStorage.getItem('inuchat.interface-design.v1')){
   localStorage.setItem('inuchat.interface-design.v2-migrated.v1','true');
   localStorage.setItem('inuchat.interface-design.v1',v2?'v2':'modern');
  }
  localStorage.setItem('sb-catalog-check-auth-token',JSON.stringify({access_token:'fixture-access',refresh_token:'fixture-refresh',expires_at:Math.floor(Date.now()/1000)+3600,token_type:'bearer',user}));
  localStorage.setItem('inuchat.exchange.usd-krw',JSON.stringify({rate:1400,fallback:false,updatedAt:Date.now()}));
 },{user,v2});
 const page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await context.route('https://catalog-check.test/**',async route=>{
  const req=route.request(),url=new URL(req.url()),path=url.pathname.replace('/rest/v1/','');
  const single=req.headers().accept?.includes('vnd.pgrst.object');let data=[];
  if(url.pathname==='/auth/v1/user')data=user;
  else if(path==='works')data=single?work:[work];
  else if(single && ['commands','plugins'].includes(path))data={id:'item',prompt:'본문 테스트 '.repeat(60)};
  else if(['commands','plugins','themes'].includes(path))data=[{id:'item',owner_id:userId,work_id:null,name:'목록 테스트',description:'작품 설명',is_published:true,dark_colors:{main:'#151515',mainText:'#ffffff',accent:'#5566cc',accentText:'#ffffff'}}];
  else if(path==='profiles')data=single?{id:userId,display_name:'Fixture'}:[{id:userId,display_name:'Fixture'}];
  else if(path==='public_profiles')data=[{id:userId,display_name:'Fixture'}];
  else if(path==='rpc/is_settings_admin')data=false;
  else if(path==='rpc/work_usage_totals')data=[{turn_count:1956,total_cost_usd:1.25}];
  else if(path==='rpc/work_catalog_stats')data=[{work_id:workId,session_count:12,message_count:1956,total_cost_usd:url.searchParams.get('include_credits')==='true'?1.25:null}];
  else if(path==='start_configs')data=[{id:'start',work_id:workId,name:'빅토리아',is_default:true}];
  else if(path==='personas')data=[{id:'persona',name:'이사벨라',is_default:true}];
  await route.fulfill({status:200,contentType:'application/json',headers:{'content-range':'0-0/0'},body:JSON.stringify(data)});
 });
 await page.goto(origin+'/works');
 await page.locator(".work-poster-cover").first().waitFor(); assert.equal(await page.locator(".work-poster-card button").count(),0);

 const trigger=page.getByRole('button',{name:'작품 정렬',exact:true});await trigger.waitFor();
 assert.equal(await page.locator('select[aria-label="작품 정렬"]').count(),0,'no native select popup');
 await trigger.click();const menu=page.getByRole('menu',{name:'작품 정렬 기준'});await menu.waitFor();
 assert.equal(await menu.getByRole('menuitemradio').count(),3);
 await menu.getByRole('menuitemradio',{name:'세션',exact:true}).click();
 await page.waitForURL('**/works?sort=sessions');assert.equal(await menu.count(),0);
 const rank=page.locator('.v2-rank').first();
 await rank.waitFor();
 assert.equal(await page.locator('.interface-frame').evaluate(el=>el.hasAttribute('data-v2')),v2);
 const overlay=await rank.evaluate(el=>{
  const style=getComputedStyle(el);
  return [style.bottom,style.fontSize,style.backgroundImage,getComputedStyle(el.parentElement).borderRadius];
 });
 assert.deepEqual(overlay.slice(0,2),['0px','26px']);
 assert.match(overlay[2],/linear-gradient/);
 assert.equal(overlay[3],'14px');
 if(v2) {
  await page.locator('.v2-rank').waitFor();
  await page.evaluate(()=>{
   const root=document.documentElement;
   root.dataset.theme='custom';
   root.style.setProperty('--color-brand','251 191 36');
   root.style.setProperty('--custom-accent-text','#201808');
  });
  await page.waitForFunction(()=>getComputedStyle(document.querySelector('.category-tabs [aria-pressed=true]')).color==='rgb(32, 24, 8)',null,{timeout:3000});
  assert.match(await page.locator('.category-tabs .v2-lens').evaluate(el=>getComputedStyle(el).backgroundImage),/251, 191, 36/);
 }
 await trigger.click();await menu.getByRole('menuitemradio',{name:'최신순',exact:true}).click();
 await rank.waitFor({state:'detached'});
 await trigger.click();await menu.getByRole('menuitemradio',{name:'세션',exact:true}).click();
 await trigger.click();await page.keyboard.press('Escape');assert.equal(await menu.count(),0);
 await trigger.click();await page.getByRole('heading',{name:v2?'세션 랭킹':'작품',exact:true}).click();assert.equal(await menu.count(),0);
 await trigger.focus();await page.keyboard.press('ArrowDown');await page.keyboard.press('End');await page.keyboard.press('Enter');
 await page.waitForURL('**/works?sort=sessions');
 await page.goto(origin+'/works');await page.getByRole('button',{name:'작품 정렬',exact:true}).waitFor();
 assert((await trigger.textContent()).includes('세션'),'stored preference survives a fresh visit without URL params');
 await trigger.click();await menu.getByRole('menuitemradio',{name:'메시지',exact:true}).click();
 await page.waitForURL('**/works?sort=messages');
 await page.reload();await trigger.waitFor();assert((await trigger.textContent()).includes('메시지'));
 await trigger.click();await page.screenshot({path:'/tmp/inuchat-sort-dropdown.png'});
 await page.goto(origin+'/works/'+workId);
 await page.getByRole("button",{name:"하트",exact:true}).waitFor();
 await page.getByText('12세션',{exact:true}).waitFor();
 await page.getByText('1,956턴',{exact:true}).waitFor();
 assert.equal(await page.getByLabel('작품 총 사용 금액').count(),0);
 await page.evaluate(()=>localStorage.setItem('inuchat.workCreditsEnabled','1'));await page.reload();
 await page.getByText('$1.250000',{exact:true}).waitFor();
 assert.equal(await page.getByLabel('작품 총 사용 금액').locator('svg').count(),1);
 await page.evaluate(()=>localStorage.setItem('inuchat.showCostKrw','1'));await page.reload();
 await page.getByText('1,750원',{exact:true}).waitFor();
 await page.screenshot({path:'/tmp/inuchat-work-stats.png'});
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true,'mobile layout does not overflow');
 if(v2) {
  await page.locator('.v2-actions').waitFor();
  const art=page.locator('.interface-frame > .v2-art');
  await art.locator('img').waitFor();
  await page.waitForFunction(()=>document.querySelector('.v2-art img')?.naturalWidth>0);
  const header=page.locator('.interface-topbar');
  const artBox=await art.boundingBox(), headerBox=await header.boundingBox();
  assert.equal(artBox.y,headerBox.y,'cover blur starts at top of header');
  assert(artBox.y+artBox.height>headerBox.y+headerBox.height,'same blur continues behind detail');
  assert.equal(await header.evaluate(el=>getComputedStyle(el).backgroundImage),'none');
  assert.equal(await header.evaluate(el=>getComputedStyle(el).backgroundColor),'rgba(0, 0, 0, 0)');
  assert.equal(await page.locator('.app-layout').evaluate(el=>getComputedStyle(el).backgroundColor),'rgba(0, 0, 0, 0)');
  await page.locator('.v2-description b').waitFor();
  assert.equal(await page.locator('.v2-description script,.v2-description style').count(),0);
  const htmlTitle=page.locator('.v2-description strong').filter({hasText:'도쿄 특구'});
  await htmlTitle.waitFor();
  assert.equal(await htmlTitle.getAttribute('onclick'),null);
  assert.equal(await htmlTitle.evaluate(el=>getComputedStyle(el).color),'rgb(229, 193, 88)');
  assert.equal(await htmlTitle.evaluate(el=>getComputedStyle(el.parentElement).marginBottom),'16px');
  assert.equal(await page.locator('.v2-description p').filter({hasText:'소개 본문'}).evaluate(el=>getComputedStyle(el).color),'rgb(208, 200, 184)');
  const safe=page.locator('.v2-description div').filter({hasText:/^안전 확인$/});
  assert.equal(await safe.evaluate(el=>getComputedStyle(el).position),'static');
  assert.equal(await safe.evaluate(el=>getComputedStyle(el).backgroundImage),'none');
  assert.equal(await safe.evaluate(el=>getComputedStyle(el).color),'rgb(255, 0, 0)');
  assert.equal(await page.getByText('안전 링크',{exact:true}).getAttribute('href'),null);
  const portrait=page.locator('.v2-description img[alt="인물 표지"]');
  await portrait.waitFor();
  assert.equal(await portrait.evaluate(el=>getComputedStyle(el).objectFit),'cover');
  assert.equal(await portrait.evaluate(el=>getComputedStyle(el.parentElement.parentElement).display),'grid');
  assert.equal(await page.locator('.v2-description pre').count(),1);
  assert.match(await page.locator('.v2-description pre').textContent(),/<div>코드 예제<\/div>/);
  const detailStyle = () => page.evaluate(() => {
   const styles = {};
   for (const [selector, properties] of [
    ['.v2-art', ['visibility', 'opacity', 'maskImage']],
    ['.v2-art img', ['filter', 'transform']],
    ['.interface-topbar', ['backgroundColor', 'backgroundImage', 'backdropFilter']],
    ['.app-layout', ['backgroundColor']],
    ['.work-detail-page', ['backgroundColor', 'backgroundImage']],
    ['.work-detail-cover', ['borderRadius', 'boxShadow']],
    ['.work-detail-main > .mt-6', ['backgroundColor', 'backdropFilter']],
    ['.v2-actions', ['backgroundColor', 'borderRadius', 'backdropFilter']],
   ]) {
    const style = getComputedStyle(document.querySelector(selector));
    styles[selector] = properties.map(property => style[property]);
   }
   return styles;
  });
  const liquidStyle = await detailStyle();
  assert.equal(liquidStyle['.v2-art'][0], 'visible');
  assert(Number(liquidStyle['.v2-art'][1]) > 0);
  assert.match(liquidStyle['.v2-art img'][0], /blur\(/);
  for(const mode of ['modern','v2']) {
   await page.evaluate(mode=>{
    localStorage.setItem('inuchat.interface-design.v1',mode);
    window.dispatchEvent(new Event('inuchat:interface-design-changed'));
   },mode);
   await page.locator('.interface-frame[data-interface=modern][data-v2] .v2-actions').waitFor();
   assert.equal(await art.count(),1);
   assert.deepEqual(await detailStyle(), liquidStyle, mode+' uses the identical Liquid detail presentation');
   assert.equal(await page.locator('.v2-description strong').filter({hasText:'도쿄 특구'}).count(),1);
   assert.equal(await page.locator('.work-detail-page select').count(),0);
   assert.equal(await page.getByRole('button',{name:'페르소나',exact:true}).count(),1);
   assert.equal(await page.getByRole('button',{name:'시작 설정',exact:true}).count(),1);
   assert.equal(await header.evaluate(el=>getComputedStyle(el).backgroundImage),'none');
   assert.equal(await page.evaluate(()=>localStorage.getItem('inuchat.interface-design.v1')),mode);
   await page.getByRole('link',{name:'Inuchat 홈으로 이동'}).click();
   await page.waitForURL('**/works');
   const expectedFrame=mode==='v2'?'.interface-frame[data-interface=modern][data-v2]':'.interface-frame[data-interface='+mode+']:not([data-v2])';
   await page.locator(expectedFrame).waitFor();
   await page.locator('.work-poster-cover').first().waitFor();
   assert.equal(await art.count(),0);
   assert.equal(await page.locator('.v2-actions').count(),0);
   await page.goto(origin+'/works/'+workId);
   await page.locator('.interface-frame[data-interface=modern][data-v2] .v2-actions').waitFor();
   await htmlTitle.waitFor();
   assert.deepEqual(await detailStyle(), liquidStyle, mode+' restores the identical detail presentation on re-entry');
   assert.equal(await page.evaluate(()=>localStorage.getItem('inuchat.interface-design.v1')),mode);
  }
  console.log('Work detail presentation parity: Flat and Liquid, cover blur, header, cards, actions, re-entry and saved mode restoration passed');
 }
 if(v2) {
  await page.getByRole('link',{name:'Inuchat 홈으로 이동'}).click();
  await page.waitForURL('**/works');
  await page.locator('.work-poster-cover').first().waitFor();
  assert.equal(await page.locator('.v2-art').count(),0);
  assert.notEqual(await page.locator('.interface-topbar').evaluate(el=>getComputedStyle(el).backgroundImage),'none');
 }
  for(const category of ['commands','plugins','themes']){
   await page.goto(origin+'/works?category='+category);
   await page.locator('[data-catalog]').getByText('목록 테스트',{exact:true}).first().waitFor({timeout:8000});
   assert.equal(await page.locator('.interface-frame').evaluate(el=>el.hasAttribute('data-v2')),v2);
   assert.equal(await page.locator('.category-tabs .v2-lens').count(),1);
   await page.locator('[data-catalog]').getByRole('button',{name:'허브',exact:true}).click();
   const search=page.locator('[data-catalog] input[type=search]');
   const tabs=page.locator('[data-catalog] button[aria-pressed]').first();
   assert((await search.boundingBox()).y < (await tabs.boundingBox()).y);
   assert(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth));
   if(category!=="themes"){
    const row=page.locator("[data-catalog] .relative:has(.catalog-label)").first();
    const toggle=row.locator('button[aria-expanded]');
    await toggle.click();
    await row.locator('pre').getByText('본문 테스트',{exact:false}).waitFor({timeout:4000});
    const title=await toggle.boundingBox(), body=await row.locator('pre').boundingBox();
    assert(title.width>300 && title.y+title.height<=body.y);
    await toggle.click();
    assert.equal(await row.locator('pre').count(),0);
    assert((await row.boundingBox()).height<=91,category+" should retain compact row height");
   }
   if(category==='themes'){
    await page.getByRole('button',{name:'미리 적용'}).click();
    await page.getByText('메시지 예시').first().waitFor({timeout:4000});
   }
   await search.fill('NO_MATCH');
   assert.equal(await page.getByText('목록 테스트',{exact:true}).count(),0);
  }
 if(v2){
  await page.goto(origin+'/settings');
  const gradient=page.getByRole('switch',{name:'채팅방 배경 그라데이션'});
  await gradient.waitFor();
  assert.equal(await gradient.isChecked(),true,'chat gradient is enabled by default');
  await gradient.uncheck();
  assert.equal(await page.evaluate(()=>localStorage.getItem('inuchat.interface-chat-gradient.v1')),'false');
  await gradient.check();
  assert.equal(await page.evaluate(()=>localStorage.getItem('inuchat.interface-chat-gradient.v1')),'true');
  await page.reload();
  await gradient.waitFor();
  assert.equal(await gradient.isChecked(),true);
  await page.getByRole('button',{name:'플랫 선명한 화면과 차분한 배치',exact:true}).click();
  await gradient.waitFor({state:'detached'});
  await page.getByRole('button',{name:'리퀴드 투명한 유리 메뉴와 부드러운 전환',exact:true}).click();
  await gradient.waitFor();
  assert.equal(await gradient.isChecked(),true);
  await gradient.uncheck();
  const nav=page.locator('.settings-navigation');
  await nav.getByText('출력 설정',{exact:true}).click({timeout:6000});
  const lens=nav.locator('.v2-lens');
  await lens.evaluate(el=>Promise.all(el.getAnimations().map(a=>a.finished)));
  const target=await nav.locator('[aria-current=page]').boundingBox();
  assert(Math.abs((await lens.boundingBox()).x-target.x)<1);
 }
 assert.deepEqual(errors,[],'no runtime errors');
 console.log('Mobile browser: custom dropdown, selection, outside/Escape, keyboard, detail turns/coin, USD/KRW, no overflow or runtime errors passed');
} finally {if(browser)await browser.close();await server.close();}
