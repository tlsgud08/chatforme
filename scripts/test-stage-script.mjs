import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { writeFileSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const bundle = await build({
  stdin: {
    loader: 'ts',
    resolveDir: process.cwd(),
    contents: `
      export * from './src/lib/stageConfig';
      export * from './src/lib/stageDisplayPrefs';
      export * from './src/lib/stageDirectives';
      export * from './src/lib/stageScript';
      export * from './src/lib/stageTypewriter';
      export * from './src/lib/prompt/assemble';
      export * from './src/lib/chatExport';
      export { default as remarkStageTag } from './src/lib/remarkStageTag';
      export { fromMarkdown } from 'mdast-util-from-markdown';
    `,
  },
  bundle: true,
  platform: 'node',
  format: 'esm',
  write: false,
});

const tempFile = join(tmpdir(), `inuchat-stage-script-${Date.now()}.mjs`);
writeFileSync(tempFile, bundle.outputFiles[0].text, 'utf8');

try {
  const mod = await import(pathToFileURL(tempFile).href);
  for (const raw of [undefined, {}, { interruptEnabled: 'true' }, { interruptEnabled: false }]) {
    assert.equal(mod.normalizeStageDisplayPrefs(raw).interruptEnabled, false);
  }
  assert.equal(mod.normalizeStageDisplayPrefs({ interruptEnabled: true }).interruptEnabled, true);

  const stageConfig = mod.normalizeStageConfig({
    enabled: true,
    default_mode: 'stage',
    default_cut_mode: 'paragraph',
    characters: [
      {
        id: 'lucy',
        name: '루시',
        full_name: '루시 하퍼트',
        color: '#f472b6',
        default_image_url: 'https://cdn.test/lucy_base.png',
        scale: 92,
        offset_y: 0,
        emotions: [
          { id: 'e1', name: '웃음', image_url: 'https://cdn.test/lucy_smile.png' },
        ],
      },
      {
        id: 'natalie',
        name: '나탈리',
        full_name: '나탈리 린',
        color: '#a78bfa',
        default_image_url: 'https://cdn.test/natalie_base.png',
        scale: 105,
        offset_y: 0,
        emotions: [],
      },
      {
        id: 'shifty',
        name: '시프티',
        full_name: '시프티',
        color: '#38bdf8',
        default_image_url: 'https://cdn.test/shifty_base.png',
        scale: 100,
        offset_y: 0,
        emotions: [
          { id: 's1', name: '당황', image_url: 'https://cdn.test/shifty_panic.png' },
        ],
      },
    ],
    locations: [
      {
        id: 'loc1',
        name: '연구 기지',
        description: '지휘 본부',
        day_image_url: 'https://cdn.test/base_day.jpg',
        night_image_url: 'https://cdn.test/base_night.jpg',
      },
    ],
    cutscenes: [
      {
        id: 'cg1',
        name: '고별',
        category: 'event',
        description: '마지막 장면',
        image_url: 'https://cdn.test/cg_farewell.jpg',
      },
    ],
  });

  const emptySides = { left: null, right: null };
  const rightOnly = mod.toggleStagePreviewSide(emptySides, 'right', 'lucy');
  assert.deepEqual(rightOnly, { left: null, right: 'lucy' });
  const pair = mod.toggleStagePreviewSide(rightOnly, 'left', 'natalie');
  assert.deepEqual(pair, { left: 'natalie', right: 'lucy' });
  assert.deepEqual(mod.toggleStagePreviewSide(pair, 'left', 'lucy'), { left: 'lucy', right: 'natalie' });
  assert.deepEqual(mod.toggleStagePreviewSide(pair, 'right', 'shifty'), { left: 'natalie', right: 'shifty' });
  assert.deepEqual(mod.toggleStagePreviewSide(pair, 'left', 'natalie'), rightOnly);
  assert.deepEqual(mod.toggleStagePreviewSide(rightOnly, 'right', 'lucy'), emptySides);

  const preview = mod.buildStagePreviewSlot(stageConfig.characters[0]);
  assert.equal(preview.characterId, 'lucy');
  assert.equal(preview.imageUrl, 'https://cdn.test/lucy_base.png');
  assert.equal(preview.scale, 92);
  assert.equal(preview.displayStyle, 'standing');

  // 1. Real-world inuchat sample (legacy message without any Stage tags)
  const realSample = `*루시는 앨리스의 외박 선언을 듣자마자 입꼬리를 끌어올렸다.*

![](https://igx.kr/u/crc/j/c)
**루시** │ "에에~? 자고 온다고? 당연히 괜찮고말고!"

*루시는 앨리스의 귓가에 속삭였다.*

![](https://igx.kr/u/4tc/d/c)
**나탈리** │ "어머나, 우리 처제님이 눈치가 정말 귀신같이 빠르네."

![](https://igx.kr/u/crc/j/c)
**루시 하퍼트** | "꺄하하! 역시 화끈하시네!"

\`\`\`
👤 **앨리스 하퍼트 | 23세 | CCA 행정부 행정관**
🗺️ **미드타운 인근 주거지 자택 앞 공터｜🌙 밤**
\`\`\``;

  const parsedLegacy = mod.parseStageMessage(
    { id: 'm1', role: 'assistant', content: realSample, generation_status: 'complete' },
    stageConfig,
    { cutMode: 'paragraph' },
  );

  // Trailing status block separated cleanly
  assert.ok(parsedLegacy.statusBlock?.includes('앨리스 하퍼트'), 'trailing code block extracted as statusBlock');
  assert.equal(parsedLegacy.beats.length, 5, '5 story beats (no image beats, no trailing status beat)');
  assert.equal(parsedLegacy.beats[0].kind, 'narration');
  assert.equal(parsedLegacy.beats[1].kind, 'dialogue');
  assert.equal(parsedLegacy.beats[1].speaker, '루시');
  assert.equal(parsedLegacy.beats[1].text, '에에~? 자고 온다고? 당연히 괜찮고말고!', 'outer quotes stripped cleanly');
  assert.equal(parsedLegacy.beats[1].state.slots.left?.characterId, 'lucy', 'first speaker auto-staged in left slot (centered visually when solo)');
  assert.equal(parsedLegacy.beats[1].state.slots.center, null, 'center slot is deprecated');
  assert.ok(!parsedLegacy.beats.some(b => b.text.includes('igx.kr')), 'markdown ![](...) images ignored in Stage Mode');

  // When 나탈리 speaks, 루시 shifts left and 나탈리 enters right
  assert.equal(parsedLegacy.beats[3].speaker, '나탈리');
  assert.equal(parsedLegacy.beats[3].state.slots.left?.characterId, 'lucy');
  assert.equal(parsedLegacy.beats[3].state.slots.right?.characterId, 'natalie');
  assert.equal(parsedLegacy.beats[3].state.activeSpeakerId, 'natalie');

  // Full name **루시 하퍼트** matches existing lucy slot without duplicating!
  assert.equal(parsedLegacy.beats[4].characterId, 'lucy');
  assert.equal(parsedLegacy.beats[4].state.slots.left?.characterId, 'lucy');
  assert.equal(parsedLegacy.beats[4].state.slots.right?.characterId, 'natalie');
  assert.equal(parsedLegacy.beats[4].state.activeSpeakerId, 'lucy');

  // 2. Mid-turn interruption truncation
  const cutAtSecondBeat = mod.truncateContentAtBeat(realSample, parsedLegacy.beats[1].rawEndOffset);
  assert.ok(cutAtSecondBeat.includes('당연히 괜찮고말고!'));
  assert.ok(!cutAtSecondBeat.includes('나탈리'), 'unread beats removed cleanly');
  assert.ok(!cutAtSecondBeat.includes('CCA 행정부'), 'trailing status of cut turn removed');

  // 3. Explicit Stage directives, mid-response panel, special markdown, effects & transient reset
  const directedSample = `{{bg::연구 기지:밤}}
{{char::루시:웃음@left:hop, 나탈리:미등록감정@right}}
{{comm::시프티:당황}}
{{fx::shake, danger}}

**시프티** | "||기밀 좌표||가 {noise:4} 해킹되고 있어요!"

\`\`\`terminal
[ALERT] FIREWALL BREACH DETECTED
NODE 04: COMPROMISED
\`\`\`

{{cg::고별}}
{{fx::clear}}
*모든 화면이 천천히 암전되었다.*

\`\`\`
상태: 경보 발령
\`\`\``;

  const parsedDirected = mod.parseStageMessage(
    { id: 'm2', role: 'assistant', content: directedSample, generation_status: 'complete' },
    stageConfig,
    { cutMode: 'paragraph' },
  );

  assert.equal(parsedDirected.beats.length, 3, 'dialogue + mid panel + narration');
  const b0 = parsedDirected.beats[0];
  assert.equal(b0.state.background?.imageUrl, 'https://cdn.test/base_night.jpg');
  // char tags are state/effect modifiers only: 루시/나탈리 never speak in
  // this turn, so the tag must not summon them onto the stage.
  assert.equal(b0.state.slots.left, null, 'modifier tag does not summon a silent character');
  assert.equal(b0.state.slots.right, null, 'legacy @right position is ignored, not placed');
  assert.equal(b0.state.comm?.imageUrl, 'https://cdn.test/shifty_panic.png');
  assert.deepEqual(b0.state.instantEffects, ['shake']);
  assert.deepEqual(b0.state.filters, ['danger']);
  assert.ok(b0.text.includes('||기밀 좌표||') && b0.text.includes('{noise:4}'), 'special markdown syntax preserved');

  const b1 = parsedDirected.beats[1];
  assert.equal(b1.kind, 'panel', 'mid-response code block becomes interactive panel beat');
  assert.equal(b1.panelTitle, 'terminal');
  assert.deepEqual(b1.state.instantEffects, [], 'one-shot shake cleared on next beat');
  assert.equal(b1.state.slots.left, null, 'silent characters stay off stage on later beats');
  assert.deepEqual(b1.state.filters, ['danger'], 'persistent filter remains until cleared');

  const b2 = parsedDirected.beats[2];
  assert.equal(b2.state.cutscene?.imageUrl, 'https://cdn.test/cg_farewell.jpg');
  assert.deepEqual(b2.state.filters, [], 'fx::clear removes persistent filters');
  assert.equal(parsedDirected.statusBlock, '상태: 경보 발령');

  // 3b. char modifier: queued before dialogue, applied on auto-placement;
  // legacy @position ignored; clear removes persistent effects only.
  const modifierSample = `{{char::루시:웃음@right:hop}}
**루시** | "웃으면서 왔어!"

{{char::루시:closeup:silhouette}}
**루시** | "가까이서 봐!"

{{char::루시:clear}}
**루시** | "이제 평소대로."

{{char::나탈리:미등록감정}}
**루시** | "나탈리는 아직 안 왔어."`;
  const parsedModifier = mod.parseStageMessage(
    { id: 'm2b', role: 'assistant', content: modifierSample, generation_status: 'complete' },
    stageConfig,
    { cutMode: 'paragraph' },
  );
  assert.equal(parsedModifier.beats.length, 4);
  assert.equal(parsedModifier.beats[0].state.slots.left?.characterId, 'lucy', 'auto-placement decides side, legacy @right ignored');
  assert.equal(parsedModifier.beats[0].state.slots.left?.imageUrl, 'https://cdn.test/lucy_smile.png', 'queued state applied on dialogue');
  assert.equal(parsedModifier.beats[0].state.slots.left?.motion, 'hop', 'queued effect applied on dialogue');
  assert.equal(parsedModifier.beats[1].state.slots.left?.silhouette, true, 'persistent effect applied to visible character');
  assert.equal(parsedModifier.beats[1].state.slots.left?.emotion, '웃음', 'effect-only tag keeps current state');
  assert.equal(parsedModifier.beats[2].state.slots.left?.silhouette, false, 'clear removes persistent effect');
  assert.equal(parsedModifier.beats[2].state.slots.left?.emotion, '웃음', 'clear keeps state image');
  assert.equal(parsedModifier.beats[3].state.slots.right, null, 'modifier for silent character does not summon');
  assert.ok(
    !mod.DEFAULT_STAGE_DIRECTION_RULES.includes('@위치') && mod.DEFAULT_STAGE_DIRECTION_RULES.includes('상태/효과 수정자'),
    'prompt describes char tag as state/effect modifier without position',
  );

  // 4. Cut Mode B (sentence) with balanced italic splitting
  const italicMulti = '*첫 번째 문장이 끝났다. 두 번째 문장이 이어진다! 마지막은?*';
  const sentenceParsed = mod.parseStageMessage(
    { id: 'm3', role: 'assistant', content: italicMulti, generation_status: 'complete' },
    stageConfig,
    { cutMode: 'sentence' },
  );
  assert.deepEqual(
    sentenceParsed.beats.map(b => b.text),
    ['*첫 번째 문장이 끝났다.*', '*두 번째 문장이 이어진다!*', '*마지막은?*'],
  );

  // 5. Streaming safety: partial trailing directive & unclosed fence never flash
  assert.equal(mod.stripStageDirectives('안녕 {{bg::연구', true), '안녕');
  assert.equal(mod.stripStageDirectives('안녕 {{ch', true), '안녕');
  const streamingParsed = mod.parseStageMessage(
    { id: 'm4', role: 'assistant', content: '테스트 문장\n```status\n진행 중...', generation_status: 'streaming' },
    stageConfig,
    { streaming: true },
  );
  assert.equal(streamingParsed.beats.length, 1);
  assert.equal(streamingParsed.beats[0].text, '테스트 문장');

  // 6. Mutual tag exclusion in assemblePrompt & chatExport
  const history = [
    { role: 'assistant', content: '{{theme::밤의거리}}\n{{bg::연구 기지:밤}}\n**루시** | "안녕!"' },
  ];
  const standardAssembled = mod.assemblePrompt({
    systemPrompt: 'sys',
    mainPrompt: 'std main',
    autoThemeEnabled: true,
    themePrompt: 'theme rules',
    themeCatalog: '- 밤의거리',
    stageModeEnabled: false,
    history,
    latestUserMessage: '다음',
  });
  assert.ok(standardAssembled.messages[0].content.includes('{{theme::밤의거리}}'), 'standard mode keeps theme tag');
  assert.ok(!standardAssembled.messages[0].content.includes('{{bg::'), 'standard mode strips stage tags before sending to AI');

  const stageAssembled = mod.assemblePrompt({
    systemPrompt: 'sys',
    mainPrompt: 'stage main',
    autoThemeEnabled: true,
    themePrompt: 'theme rules',
    themeCatalog: '- 밤의거리',
    stageModeEnabled: true,
    stagePrompt: mod.DEFAULT_STAGE_DIRECTION_RULES,
    stageCatalog: mod.stageAssetCatalogPrompt(stageConfig),
    history,
    latestUserMessage: '다음',
  });
  assert.ok(stageAssembled.messages[0].content.includes('{{theme::밤의거리}}'), 'stage mode keeps theme tags when autoThemeEnabled');
  assert.ok(stageAssembled.messages[0].content.includes('{{bg::연구 기지:밤}}'), 'stage mode keeps stage tags for continuity');
  assert.ok(stageAssembled.systemParts.core.includes('# Theme Change Rules'), 'theme rules remain active in Stage Mode');
  assert.ok(stageAssembled.systemParts.core.includes('# Cinema Mode Rules'));
  assert.ok(stageAssembled.systemParts.core.includes('시네마 모드'));
  assert.ok(stageAssembled.systemParts.core.includes('# Cinema Mode Assets'));
  assert.ok(stageAssembled.systemParts.core.includes('루시 (다른 이름: 루시 하퍼트)'));

  const exported = mod.formatConversationText([
    { id: '1', role: 'assistant', content: '{{bg::연구 기지:밤}}\n**루시** | "안녕!"', is_hidden: false, is_active_variant: true, generation_status: 'complete' },
  ]);
  assert.equal(exported, '**루시** | "안녕!"');

  // 6b. Unregistered speaker with preceding ![](url) renders as card; without image uses fallback silhouette; :flip & auto_flip & sole default location & persona image work
  const fallbackSample = `![](https://igx.kr/u/npc/1)
**엘리시아** | "어서 오세요, 방문증 확인해 드릴게요."

**경비원** | "신분증을 보여 주십시오."

{{char::루시:기본@right:flip}}
**루시** | "반대로 돌아섰어!"`;

  const parsedFallback = mod.parseStageMessage(
    { id: 'm5', role: 'assistant', content: fallbackSample, generation_status: 'complete' },
    stageConfig,
    { cutMode: 'paragraph' },
  );
  assert.equal(parsedFallback.beats.length, 3);
  assert.equal(parsedFallback.beats[0].state.background?.imageUrl, 'https://cdn.test/base_day.jpg', 'sole location auto-seeds as default background');
  const npcCardSlot = parsedFallback.beats[0].state.cards.left;
  assert.equal(npcCardSlot?.displayStyle, 'card', 'unregistered speaker with preceding markdown image displays as card in independent cards slot');
  assert.equal(npcCardSlot?.imageUrl, 'https://igx.kr/u/npc/1');

  const guardSlot = parsedFallback.beats[1].state.slots.left;
  assert.equal(guardSlot?.displayStyle, 'standing', 'unregistered speaker without image uses standing fallback silhouette');
  assert.ok(
    [mod.STAGE_FALLBACK_ASSETS.char1, mod.STAGE_FALLBACK_ASSETS.char2].includes(guardSlot?.imageUrl),
    'unregistered speaker without image gets built-in cowboy-shot silhouette',
  );
  assert.equal(parsedFallback.beats[1].state.cards.left?.characterId, npcCardSlot?.characterId, 'standing entry does not evict independent fallback card');

  const flippedLucy = parsedFallback.beats[2].state.slots.right;
  assert.equal(flippedLucy?.characterId, 'lucy');
  assert.equal(flippedLucy?.displayStyle, 'standing');
  assert.equal(flippedLucy?.flip, true, ':flip directive mirrors standing character');

  // 6c. Auto-flip by position & Persona Stage standing image
  const autoFlipConfig = mod.normalizeStageConfig({
    enabled: true,
    characters: [
      {
        id: 'lucy',
        name: '루시',
        default_image_url: 'https://cdn.test/lucy_base.png',
        auto_flip: true,
        facing: 'right',
      },
      {
        id: 'natalie',
        name: '나탈리',
        default_image_url: 'https://cdn.test/natalie_base.png',
        auto_flip: true,
        facing: 'left',
      },
    ],
  });
  const convoWithPersona = mod.parseStageConversation(
    [
      { id: 'u1', role: 'user', content: '안녕 루시!', generation_status: 'complete', is_hidden: false, is_active_variant: true },
      { id: 'a1', role: 'assistant', content: '**루시** | "반가워!"\n\n**나탈리** | "나도 왔어!"', generation_status: 'complete', is_hidden: false, is_active_variant: true },
    ],
    autoFlipConfig,
    'paragraph',
    {
      name: '앨리스',
      stageImage: {
        enabled: true,
        image_url: 'https://cdn.test/alice_pc.png',
        scale: 95,
        offset_y: 4,
        auto_flip: true,
        facing: 'left',
      },
    },
  );
  assert.equal(convoWithPersona.allBeats[0].state.slots.left?.characterId, '__persona__', 'persona standing image enters on user turn');
  assert.equal(convoWithPersona.allBeats[0].state.slots.left?.bottomFade, true, 'persona defaults to bottom fade on');
  assert.equal(convoWithPersona.allBeats[1].state.slots.left?.bottomFade, true, 'standing character defaults to bottom fade on');
  assert.equal(mod.buildPersonaStageSlot({ name: '앨리스', stageImage: { enabled: true, image_url: 'https://cdn.test/alice_pc.png', bottom_fade: false } }).bottomFade, false, 'explicit persona off is preserved');
  assert.equal(convoWithPersona.allBeats[0].state.slots.left?.flip, true, 'left-facing persona auto-flips on left slot to face center');
  assert.equal(convoWithPersona.allBeats[1].state.slots.left?.characterId, 'lucy', 'NPC stages cleanly on assistant turn');
  assert.equal(convoWithPersona.allBeats[2].state.slots.right?.characterId, 'natalie');
  assert.equal(convoWithPersona.allBeats[2].state.slots.right?.flip, false, 'left-facing NPC stays unflipped on right slot');

  // User *narration* splits from spoken text: no nameplate on narration.
  const personaOpt = { name: '앨리스', stageImage: { enabled: true, image_url: 'https://cdn.test/alice_pc.png' } };
  const userNarration = mod.parseStageMessage(
    { id: 'un1', role: 'user', content: '*문을 열며* 안녕! *웃는다* **중요해** 그리고 *닫히지 않음', generation_status: 'complete' },
    stageConfig,
    { cutMode: 'paragraph', persona: personaOpt },
  );
  assert.deepEqual(userNarration.beats.map((b) => [b.kind, b.speaker, b.text]), [
    ['narration', null, '문을 열며'],
    ['user', '앨리스', '안녕!'],
    ['narration', null, '웃는다'],
    ['user', '앨리스', '**중요해** 그리고 *닫히지 않음'],
  ], 'user narration splits without nameplate; bold/unclosed stay spoken');
  assert.equal(userNarration.beats[0].state.activeSpeakerId, null, 'narration beat has no active speaker');
  const userNarrationOnly = mod.parseStageMessage(
    { id: 'un2', role: 'user', content: '*조용히 앉는다*', generation_status: 'complete' },
    stageConfig,
    { cutMode: 'paragraph', persona: personaOpt },
  );
  assert.deepEqual(userNarrationOnly.beats.map((b) => [b.kind, b.speaker]), [['narration', null]], 'narration-only user input has no nameplate');

  // Persona on a user turn joins the current scene like a normal
  // character: characters already standing (or shown as banners) do not
  // fold away, the persona takes a normal slot, and the next assistant
  // turn hides/restores everyone by the usual appearance rule.
  const personaScene = mod.parseStageConversation(
    [
      { id: 'p0', role: 'assistant', content: '**루시** | "왔어."', generation_status: 'complete', is_hidden: false, is_active_variant: true },
      { id: 'p1', role: 'user', content: '안녕 루시!', generation_status: 'complete', is_hidden: false, is_active_variant: true },
      { id: 'p2', role: 'assistant', content: '**루시** | "반가워!"', generation_status: 'complete', is_hidden: false, is_active_variant: true },
      { id: 'p3', role: 'user', content: '다시 왔어.', generation_status: 'complete', is_hidden: false, is_active_variant: true },
    ],
    autoFlipConfig,
    'paragraph',
    personaOpt,
  );
  const pBeats = (id) => personaScene.allBeats.filter(b => b.messageId === id);
  assert.equal(pBeats('p1').at(-1).state.slots.left?.characterId, 'lucy', 'existing standing stays on persona user turn');
  assert.equal(pBeats('p1').at(-1).state.slots.right?.characterId, '__persona__', 'persona takes the free slot like a normal character');
  assert.equal(pBeats('p1').at(-1).state.activeSpeakerId, '__persona__', 'persona is the active speaker on its user turn');
  assert.equal(pBeats('p2').at(-1).state.slots.left?.characterId, 'lucy', 'speaking character restored on next assistant turn');
  assert.equal(pBeats('p2').at(-1).state.slots.right, null, 'persona hides on a turn where it does not appear');
  assert.equal(pBeats('p3').at(-1).state.slots.left?.characterId, 'lucy', 'standing stays again on the next persona user turn');
  assert.equal(pBeats('p3').at(-1).state.slots.right?.characterId, '__persona__', 'persona returns to its remembered side');

  // Retain only visible speakers across the PC -> assistant boundary.
  const afterPersona = (content, streaming = false) => mod.parseStageMessage(
    { id: 'next', role: 'assistant', content, generation_status: streaming ? 'streaming' : 'complete' },
    autoFlipConfig,
    { initialState: pBeats('p1').at(-1).state, persona: personaOpt },
  ).beats;
  const continuing = afterPersona('*찻잔을 들었다.*\n\n**루시** | "안녕."\n\n**나탈리** | "왔어."');
  assert.equal(continuing[0].state.slots.left?.characterId, 'lucy');
  assert.equal(continuing[0].state.slots.right, null, 'new speaker waits for her line');
  assert.equal(continuing.at(-1).state.slots.right?.characterId, 'natalie');
  const newcomer = afterPersona('*루시를 떠올렸다.*\n\n**나탈리** | "왔어."');
  assert.equal(newcomer[0].state.slots.left, null);
  assert.equal(newcomer[0].state.slots.right, null);
  assert.equal(newcomer.at(-1).state.slots.left?.characterId, 'natalie');
  for (const content of [
    '*조용하다.*', '{{char::루시:기쁨}}\n*조용하다.*',
    '*조용하다.*\n\n```txt\n**루시** | "상태창"\n```',
  ]) {
    const { slots } = afterPersona(content)[0].state;
    assert.ok(!slots.left && !slots.right, 'no actual dialogue leaves no NPC');
  }
  assert.equal(afterPersona('*조용하다.*', true)[0].state.slots.left, null);
  assert.equal(afterPersona('*조용하다.*\n\n루시: "네."', true)[0].state.slots.left?.characterId, 'lucy');

  // Full stage (2 standings) + persona: same max-2 slot rule as any
  // character — the least recently spoken standing is replaced and
  // remembered, not every character folding away.
  const personaFullStage = mod.parseStageConversation(
    [
      { id: 'f0', role: 'assistant', content: '**루시** | "왔어."\n\n**나탈리** | "왔네."', generation_status: 'complete', is_hidden: false, is_active_variant: true },
      { id: 'f1', role: 'user', content: '둘 다 안녕!', generation_status: 'complete', is_hidden: false, is_active_variant: true },
      { id: 'f2', role: 'assistant', content: '**루시** | "다시 왔어!"', generation_status: 'complete', is_hidden: false, is_active_variant: true },
    ],
    autoFlipConfig,
    'paragraph',
    personaOpt,
  );
  const fBeats = (id) => personaFullStage.allBeats.filter(b => b.messageId === id);
  assert.equal(fBeats('f1').at(-1).state.slots.left?.characterId, '__persona__', 'persona replaces least recent standing on a full stage');
  assert.equal(fBeats('f1').at(-1).state.slots.right?.characterId, 'natalie', 'more recent standing stays alongside persona');
  assert.equal(fBeats('f2').at(-1).state.slots.left?.characterId, 'lucy', 'replaced standing restored to its side when it speaks again');

  // Fallback banner also stays alongside the persona on a user turn.
  const personaBanner = mod.parseStageConversation(
    [
      { id: 'c0', role: 'assistant', content: '![](https://igx.kr/u/npc/1)\n**엘리시아** | "어서 오세요."', generation_status: 'complete', is_hidden: false, is_active_variant: true },
      { id: 'c1', role: 'user', content: '안녕하세요.', generation_status: 'complete', is_hidden: false, is_active_variant: true },
    ],
    stageConfig,
    'paragraph',
    personaOpt,
  );
  const c1 = personaBanner.allBeats.filter(b => b.messageId === 'c1').at(-1);
  assert.equal(c1.state.cards.left?.name, '엘리시아', 'fallback banner stays on persona user turn');
  assert.equal(c1.state.slots.left?.characterId, '__persona__', 'persona standing alongside banner');

  // 6c-2. Regression: unregistered Lucy fallback banner with 2 standings already on stage (sentence cut)
  const lucyConfig = mod.normalizeStageConfig({
    enabled: true,
    characters: [
      { id: 'alice', name: '앨리스', default_image_url: 'https://cdn.test/alice.png', scale: 100, emotions: [] },
      { id: 'natalie2', name: '나탈리', default_image_url: 'https://cdn.test/natalie.png', scale: 100, emotions: [] },
    ],
    locations: stageConfig.locations,
  });
  const lucyScene = `{{bg::미드타운:밤}}
*루시는 앨리스의 순진무구한 외박 선언을 듣자마자 입꼬리를 끌어올렸다.*

![](https://igx.kr/u/crc/j/c)
**루시** \u2502 "에에~? 자고 온다고? 당연히 괜찮고말고! 근데 언니\u2026\u2026 집에 잠깐 들르겠다고 한 게 짐 챙기러 온 거 맞아?"`;
  const lucyParsed = mod.parseStageConversation(
    [
      { id: 'a0', role: 'assistant', content: '**앨리스** | "왔어."\n\n**나탈리** | "왔네."', generation_status: 'complete', is_hidden: false, is_active_variant: true },
      { id: 'a1', role: 'assistant', content: lucyScene, generation_status: 'complete', is_hidden: false, is_active_variant: true },
    ],
    lucyConfig,
    'sentence',
  );
  const lucyBeat = lucyParsed.allBeats.find(b => b.speaker === '루시');
  assert.ok(lucyBeat, 'Lucy dialogue beat parsed');
  const lucyCard = [lucyBeat.state.cards.left, lucyBeat.state.cards.right].find(c => c?.name === '루시');
  assert.equal(lucyCard?.displayStyle, 'card', 'Lucy fallback banner placed in independent card slot despite 2 standings');
  assert.equal(lucyCard?.imageUrl, 'https://igx.kr/u/crc/j/c');
  assert.ok(!lucyBeat.state.slots.left && !lucyBeat.state.slots.right, 'standings from previous turn hidden when only banner character appears');
  const lucyLast = lucyParsed.allBeats[lucyParsed.allBeats.length - 1];
  assert.ok([lucyLast.state.cards.left, lucyLast.state.cards.right].some(c => c?.name === '루시'), 'Lucy banner persists across sentence-cut dialogue beats');

  // 6c-3. Regression: fallback banner must not linger into a turn where its
  // character does not appear, and returns when she speaks again.
  const lucyTurns = mod.parseStageConversation(
    [
      { id: 'b0', role: 'assistant', content: lucyScene, generation_status: 'complete', is_hidden: false, is_active_variant: true },
      { id: 'b1', role: 'user', content: '응, 알겠어.', generation_status: 'complete', is_hidden: false, is_active_variant: true },
      { id: 'b2', role: 'assistant', content: '**나탈리** | "루시는 먼저 갔어."', generation_status: 'complete', is_hidden: false, is_active_variant: true },
      { id: 'b3', role: 'assistant', content: '**루시** | "다시 왔어!"', generation_status: 'complete', is_hidden: false, is_active_variant: true },
    ],
    lucyConfig,
    'sentence',
  );
  const beatsOf = (id) => lucyTurns.allBeats.filter(b => b.messageId === id);
  assert.ok(beatsOf('b0').some(b => [b.state.cards.left, b.state.cards.right].some(c => c?.name === '루시')), 'banner visible in the turn Lucy appears');
  for (const id of ['b1', 'b2']) {
    assert.ok(
      beatsOf(id).every(b => ![b.state.cards.left, b.state.cards.right].some(c => c?.name === '루시')),
      `no Lucy banner in turn ${id} where she does not appear`,
    );
  }
  const lucyReturn = beatsOf('b3').find(b => b.speaker === '루시');
  const lucyRestored = [lucyReturn.state.cards.left, lucyReturn.state.cards.right].find(c => c?.name === '루시');
  assert.equal(lucyRestored?.displayStyle, 'card', 'banner restored when Lucy speaks again');
  assert.equal(lucyRestored?.imageUrl, 'https://igx.kr/u/crc/j/c', 'restored banner keeps its image');

  // 6c-4. Regression: standing must not linger into a turn where its
  // character does not appear; consecutive appearances keep it on stage,
  // and reappearance restores its original side.
  const standingTurns = mod.parseStageConversation(
    [
      { id: 's0', role: 'assistant', content: '**앨리스** | "왔어."\n\n**나탈리** | "왔네."', generation_status: 'complete', is_hidden: false, is_active_variant: true },
      { id: 's1', role: 'assistant', content: '**앨리스** | "계속 있어."\n\n*나탈리는 조용히 지켜봤다.*', generation_status: 'complete', is_hidden: false, is_active_variant: true },
      { id: 's2', role: 'assistant', content: lucyScene, generation_status: 'complete', is_hidden: false, is_active_variant: true },
      { id: 's3', role: 'assistant', content: '**나탈리** | "다시 왔어."', generation_status: 'complete', is_hidden: false, is_active_variant: true },
      { id: 's4', role: 'assistant', content: '{{char::앨리스:off}}\n**루시** | "앨리스는 갔어."', generation_status: 'complete', is_hidden: false, is_active_variant: true },
      { id: 's5', role: 'assistant', content: '**앨리스** | "돌아왔어."', generation_status: 'complete', is_hidden: false, is_active_variant: true },
    ],
    lucyConfig,
    'sentence',
  );
  const sBeats = (id) => standingTurns.allBeats.filter(b => b.messageId === id);
  const slotNames = (state) => [state.slots.left?.name, state.slots.right?.name].filter(Boolean);
  assert.deepEqual(slotNames(sBeats('s0').at(-1).state), ['앨리스', '나탈리'], 'both standings on stage in appearance turn');
  assert.deepEqual(slotNames(sBeats('s1').at(-1).state), ['앨리스'], 'only reappearing standing stays; narration mention does not restore');
  assert.deepEqual(slotNames(sBeats('s2').at(-1).state), [], 'no standing lingers in banner-only turn');
  assert.ok(sBeats('s2').some(b => [b.state.cards.left, b.state.cards.right].some(c => c?.name === '루시')), 'banner still shows in banner-only turn');
  assert.equal(sBeats('s3').at(-1).state.slots.right?.name, '나탈리', 'reappearing standing restored to original right side');
  assert.deepEqual(slotNames(sBeats('s4').at(-1).state), [], 'explicit off removes standing');
  assert.equal(sBeats('s5').at(-1).state.slots.left?.name, '앨리스', 'standing speaks again after off as new placement');

  // 6d. @center deprecation + independent max-2 standings & max-2 fallback cards
  const twoPlusTwoSample = `{{char::루시:기본@center}}
**루시** | "중앙 태그는 자동 배치돼!"

![](https://igx.kr/u/npc/a)
**행인A** | "첫 번째 배너"

![](https://igx.kr/u/npc/b)
**행인B** | "두 번째 배너"

**나탈리** | "두 번째 스탠딩"

![](https://igx.kr/u/npc/c)
**행인C** | "세 번째 배너는 가장 오래된 배너만 교체"

**시프티** | "세 번째 스탠딩은 가장 오래된 스탠딩만 교체"`;

  const parsedTwoPlusTwo = mod.parseStageMessage(
    { id: 'm-2p2', role: 'assistant', content: twoPlusTwoSample, generation_status: 'complete' },
    stageConfig,
    { cutMode: 'paragraph' },
  );
  assert.equal(parsedTwoPlusTwo.beats[0].state.slots.center, null, '@center is ignored');
  assert.equal(parsedTwoPlusTwo.beats[0].state.slots.left?.characterId, 'lucy', '@center falls back to left slot');
  const last2p2 = parsedTwoPlusTwo.beats[parsedTwoPlusTwo.beats.length - 1].state;
  assert.equal(last2p2.slots.center, null, 'center slot remains empty');
  assert.equal(last2p2.slots.left?.characterId, 'shifty', '3rd standing evicts oldest standing (lucy)');
  assert.equal(last2p2.slots.right?.characterId, 'natalie', 'more recent standing remains');
  assert.equal(last2p2.cards.left?.name, '행인C', '3rd banner evicts oldest banner (행인A) without touching standings');
  assert.equal(last2p2.cards.right?.name, '행인B', 'more recent banner remains');

  // 7. Standard chat mode amber tag highlighting (remarkStageTag)
  const tree = mod.fromMarkdown('{{bg::연구 기지:밤}} 대사 `{{char::코드안}}`\n\n```\n{{fx::shake}}\n```');
  mod.remarkStageTag()(tree);
  const paraChildren = tree.children[0].children;
  assert.equal(paraChildren[0].type, 'stageTag');
  assert.equal(paraChildren[0].data.hProperties['data-stage-tag'], 'bg');
  assert.equal(paraChildren[0].children[0].value, '{{bg::연구 기지:밤}}');
  assert.equal(paraChildren[2].type, 'inlineCode', 'inline code is not altered');
  assert.equal(tree.children[1].type, 'code', 'fenced code block is not altered');

  // 8. Affinity tag ({{aff::...}}), state slot descriptions, buildStageDirectionRules, and fadeout/fadein pairing
  const affConfig = mod.normalizeStageConfig({
    ...stageConfig,
    affinity_enabled: true,
    affinity_icon: 'heart',
    characters: [
      {
        ...stageConfig.characters[0],
        emotions: [
          { id: 'e1', name: '웃음', image_url: 'https://cdn.test/lucy_smile.png', description: '장난스럽게 웃을 때' },
          { id: 'e2', name: '교복', image_url: 'https://cdn.test/lucy_uniform.png' },
        ],
      },
      stageConfig.characters[1],
    ],
  });
  const rulesOff = mod.buildStageDirectionRules(stageConfig);
  const rulesOn = mod.buildStageDirectionRules(affConfig);
  assert.ok(!rulesOff.includes('{{aff::'), 'affinity rule omitted when affinity_enabled is false');
  assert.ok(rulesOn.includes('{{aff::'), 'affinity rule appended when affinity_enabled is true');
  assert.ok(rulesOff.includes('태그로 등장이나 위치를 지정하지 마세요'), 'direction rules forbid manual character placement');

  const catalogWithDesc = mod.stageAssetCatalogPrompt(affConfig);
  assert.ok(catalogWithDesc.includes('사용 가능 상태:'), 'catalog uses state label');
  assert.ok(catalogWithDesc.includes('웃음(장난스럽게 웃을 때)'), 'filled slot description included');
  assert.ok(catalogWithDesc.includes('교복') && !catalogWithDesc.includes('교복('), 'blank slot description omitted');

  const fadeAndAffSample = `{{aff::루시:95, 나탈리:100}}
{{fx::fadeout}}
*눈앞이 천천히 어두워졌다.*

*잠시 후, 조용히 숨소리가 들려왔다.*

{{fx::fadein}}
**루시 하퍼트** | "일어났어?"`;

  const parsedFadeAff = mod.parseStageMessage(
    { id: 'm6', role: 'assistant', content: fadeAndAffSample, generation_status: 'complete' },
    affConfig,
    { cutMode: 'paragraph' },
  );
  assert.equal(parsedFadeAff.beats.length, 3);
  assert.deepEqual(parsedFadeAff.beats[0].state.filters, ['fadeout'], 'fadeout stays active as persistent blackout');
  assert.deepEqual(parsedFadeAff.beats[1].state.filters, ['fadeout'], 'fadeout persists into next beat');
  assert.deepEqual(parsedFadeAff.beats[2].state.filters, [], 'fadein clears persistent fadeout');
  assert.deepEqual(parsedFadeAff.beats[2].state.instantEffects, ['fadein'], 'fadein triggers brighten animation');
  assert.equal(parsedFadeAff.beats[2].speakerAffinity, '95', 'speakerAffinity resolves via alias/character id');
  assert.equal(mod.stripStageDirectives('{{aff::루시:95}}\n**루시** | "안녕!"'), '**루시** | "안녕!"');

  // 9. Emote popups ({{emote::...}}) & atmospheric particles ({{fx::rain/snow/petals/fog/embers/sparkle}})
  assert.ok(mod.DEFAULT_STAGE_DIRECTION_RULES.includes('연출 절제 원칙'), 'AI rules include anti-abuse restraint guidance');
  assert.equal(mod.normalizeStageEmote('놀람'), 'bang');
  assert.equal(mod.normalizeStageEmote('하트'), 'heart');
  assert.equal(mod.normalizeStageEmote('당황'), 'sweat');
  assert.equal(mod.normalizeStageEmote('화남'), 'anger');
  assert.equal(mod.normalizeStageEmote('침묵'), 'dots');
  assert.equal(mod.normalizeStageEmote('?'), 'question');
  assert.equal(mod.normalizeStageEmote('music'), null, 'excluded emotes 7 & 8 are not accepted');

  const emoteAndParticleSample = `{{fx::rain, fog}}
{{emote::루시:설렘}}
**루시** | "같이 우산 쓰고 갈까?"

{{fx::snow}}
**루시** | "어, 눈으로 바뀌었네!"

{{fx::clear}}
*실내로 들어왔다.*`;

  const parsedEp = mod.parseStageMessage(
    { id: 'm7', role: 'assistant', content: emoteAndParticleSample, generation_status: 'complete' },
    stageConfig,
    { cutMode: 'paragraph' },
  );
  assert.equal(parsedEp.beats.length, 3);
  assert.deepEqual(parsedEp.beats[0].state.filters, ['rain', 'fog']);
  assert.equal(parsedEp.beats[0].state.slots.left?.emote, 'heart', 'pending emote attaches when speaker auto-stages');
  assert.deepEqual(parsedEp.beats[1].state.filters, ['fog', 'snow'], 'snow cleanly replaces conflicting rain while keeping fog');
  assert.equal(parsedEp.beats[1].state.slots.left?.emote, null, 'emote clears automatically on next beat');
  assert.deepEqual(parsedEp.beats[2].state.filters, [], 'fx::clear clears atmospheric particles');
  assert.equal(mod.stripStageDirectives('{{emote::루시:heart}}\n**루시** | "안녕!"'), '**루시** | "안녕!"');

  // Typewriter markdown-aware slicing tests
  const twItalic = mod.sliceMarkdownForTypewriter('*그녀가 미소 지었다.*', 4);
  assert.equal(twItalic.text, '*그녀가* ', 'places closing italic marker before trailing space so CommonMark emphasis never flickers');
  assert.equal(twItalic.totalChars, 11);

  // Every non-empty prefix of *그녀가 미소 지었다.* must parse as emphasis with no stray '*'
  for (let k = 1; k <= 11; k += 1) {
    const step = mod.sliceMarkdownForTypewriter('*그녀가 미소 지었다.*', k);
    const tree = mod.fromMarkdown(step.text);
    const para = tree.children[0];
    assert.equal(para?.type, 'paragraph');
    const hasEmphasis = para.children.some(c => c.type === 'emphasis');
    const hasStrayStar = para.children.some(c => c.type === 'text' && c.value.includes('*'));
    assert.equal(hasEmphasis, true, `step ${k} ("${step.text}") must stay emphasis`);
    assert.equal(hasStrayStar, false, `step ${k} ("${step.text}") must not leak raw '*'`);
  }

  const twBoldEmoji = mod.sliceMarkdownForTypewriter('**안녕** 😀!', 4);
  assert.equal(twBoldEmoji.text, '**안녕** 😀', 'handles bold and surrogate-pair emoji cleanly');
  assert.equal(twBoldEmoji.totalChars, 5);

  const twZero = mod.sliceMarkdownForTypewriter('*지문*', 0);
  assert.equal(twZero.text, '');
  assert.equal(twZero.totalChars, 2);

  const twFull = mod.sliceMarkdownForTypewriter('*지문* "대사"', 99);
  assert.equal(twFull.text, '*지문* "대사"');

  // Default location start background, unmatched bg fallback, and catalog annotation
  const multiLocStage = mod.normalizeStageConfig({
    enabled: true,
    locations: [
      {
        id: 'loc-street',
        name: '번화가',
        description: '도시 중심가',
        day_image_url: 'https://cdn.test/street_day.jpg',
        night_image_url: 'https://cdn.test/street_night.jpg',
      },
      {
        id: 'loc-cafe',
        name: '카페',
        description: '아지트',
        is_default: true,
        day_image_url: 'https://cdn.test/cafe_day.jpg',
        night_image_url: 'https://cdn.test/cafe_night.jpg',
      },
    ],
  });
  const initWithDefault = mod.createInitialSceneState(multiLocStage);
  assert.equal(initWithDefault.background?.locationName, '카페', 'initial scene uses explicit default location');
  assert.equal(initWithDefault.background?.imageUrl, 'https://cdn.test/cafe_day.jpg');

  const parsedNoBg = mod.parseStageMessage(
    { id: 'm-default-1', role: 'assistant', content: '*아무 배경 태그 없이 시작한다.*', generation_status: 'complete' },
    multiLocStage,
    { cutMode: 'paragraph' },
  );
  assert.equal(parsedNoBg.beats[0].state.background?.locationName, '카페', 'no bg tag keeps default location');

  const parsedUnknownBg = mod.parseStageMessage(
    { id: 'm-default-2', role: 'assistant', content: '{{bg::미등록장소:밤}}\n*밤이 되었다.*', generation_status: 'complete' },
    multiLocStage,
    { cutMode: 'paragraph' },
  );
  assert.equal(parsedUnknownBg.beats[0].state.background?.locationName, '카페', 'unmatched bg tag falls back to default location');
  assert.equal(parsedUnknownBg.beats[0].state.background?.imageUrl, 'https://cdn.test/cafe_night.jpg', 'fallback respects requested period');

  const catalogWithDefault = mod.stageAssetCatalogPrompt(multiLocStage);
  assert.ok(catalogWithDefault.includes('- 카페 [낮/밤] (기본 배경)'), 'catalog marks explicit default location');
  assert.ok(!catalogWithDefault.includes('- 번화가 [낮/밤] (기본 배경)'), 'non-default location not marked default');

  // Admin stage prompt overrides
  const customRules = mod.buildStageDirectionRules(
    { ...multiLocStage, affinity_enabled: true },
    { direction_rules: '커스텀 스테이지 규칙', affinity_rule: '- 커스텀 호감도 규칙' },
  );
  assert.equal(customRules, '커스텀 스테이지 규칙\n- 커스텀 호감도 규칙');
  const fallbackRules = mod.buildStageDirectionRules(
    { ...multiLocStage, affinity_enabled: false },
    { direction_rules: '   ', affinity_rule: 'ignored' },
  );
  assert.equal(fallbackRules, mod.DEFAULT_STAGE_DIRECTION_RULES);


  // Background prefix restore: bg tag before the loaded range seeds the scene
  const prefixBg = mod.resolveStageBackgroundFromContent('{{bg::연구 기지:밤}}\n*밤의 기지.*', stageConfig);
  assert.equal(prefixBg?.background?.imageUrl, 'https://cdn.test/base_night.jpg', 'prefix bg resolves location and period');
  assert.equal(mod.resolveStageBackgroundFromContent('{{bg::keep}}\n*그대로.*', stageConfig), null, 'keep-only message is not decisive');
  assert.equal(mod.resolveStageBackgroundFromContent('*태그 없음.*', stageConfig), null, 'no bg tag is not decisive');
  const prefixOff = mod.resolveStageBackgroundFromContent('{{bg::연구 기지}}\n{{bg::off}}', stageConfig);
  assert.deepEqual(prefixOff, { background: null }, 'last decisive tag wins and off stays explicit');
  const prefixLast = mod.resolveStageBackgroundFromContent('{{bg::off}}\n{{BG::연구 기지:낮}}', stageConfig);
  assert.equal(prefixLast?.background?.imageUrl, 'https://cdn.test/base_day.jpg', 'later tag wins, case-insensitive');

  const seeded = mod.parseStageConversation(
    [{ id: 'bg-seed-1', role: 'assistant', content: '*배경 태그 없는 턴.*', generation_status: 'complete', is_hidden: false, is_active_variant: true }],
    stageConfig,
    'paragraph',
    null,
    { initialBackground: prefixBg.background },
  );
  assert.equal(seeded.allBeats[0].state.background?.imageUrl, 'https://cdn.test/base_night.jpg', 'seeded background shows without loading the tagged turn');

  const seededOff = mod.parseStageConversation(
    [{ id: 'bg-seed-2', role: 'assistant', content: '*배경 없는 턴.*', generation_status: 'complete', is_hidden: false, is_active_variant: true }],
    multiLocStage,
    'paragraph',
    null,
    { initialBackground: null },
  );
  assert.equal(seededOff.allBeats[0].state.background, null, 'explicit off seed does not fall back to default location');

  const seedOverridden = mod.parseStageConversation(
    [{ id: 'bg-seed-3', role: 'assistant', content: '{{bg::번화가:밤}}\n*장소가 바뀌었다.*', generation_status: 'complete', is_hidden: false, is_active_variant: true }],
    multiLocStage,
    'paragraph',
    null,
    { initialBackground: null },
  );
  assert.equal(seedOverridden.allBeats[0].state.background?.locationName, '번화가', 'loaded bg tag overrides the prefix seed');
  assert.equal(seedOverridden.allBeats[0].state.background?.imageUrl, 'https://cdn.test/street_night.jpg');

  // Dialogue breath splitting vs narration pacing in paragraph mode
  const shortMultiSentence = '잠깐만요. 방금 뭐라고 하셨어요? 다시 한 번만 말해 주세요.';
  assert.deepEqual(
    mod.splitParagraphBeats(shortMultiSentence, 'dialogue'),
    [shortMultiSentence],
    'short multi-sentence dialogue stays in one cut without over-splitting',
  );

  const normalDialogue = '그래도 오늘 아침, 당신이 데이지 양의 보고서를 바로잡아 주었다는 소식을 듣고 얼마나 마음이 놓였는지 몰라요. 베로니카, 요즘 잘 지내시나요?';
  assert.ok(normalDialogue.length <= 145);
  assert.deepEqual(
    mod.splitParagraphBeats(normalDialogue, 'dialogue'),
    [normalDialogue],
    'everyday dialogue <= 145 chars stays in a single cut',
  );

  const catherineS1 = '그래도 오늘 아침, 당신이 데이지 양의 보고서를 바로잡아 주었다는 소식을 듣고 얼마나 마음이 놓였는지 몰라요.';
  const catherineS2 = "안 그랬으면 오늘 오전에 위상연구부의 그 철없는 페비 벨 양과 헬레나 박사가 또 '세계 붕괴의 전조니 뭐니!' 하면서 청장실 테이블을 난장판으로 만들 뻔했으니까요.";
  const catherineS3 = '베로니카, 당신은 은퇴하고 나서 얼굴이 더 좋아진 것 같네요.';
  const catherineS4 = '그 분홍빛 스웨터도 참 잘 어울리고요.';
  const catherineFull = `${catherineS1} ${catherineS2} ${catherineS3} ${catherineS4}`;

  const catherineParsed = mod.parseStageMessage(
    {
      id: 'm-breath-1',
      role: 'assistant',
      content: `*${catherineFull}*\n\n**루시** | "${catherineFull}"`,
      generation_status: 'complete',
    },
    stageConfig,
    { cutMode: 'paragraph' },
  );
  assert.equal(catherineParsed.beats[0].kind, 'narration');
  assert.equal(catherineParsed.beats[0].text, `*${catherineFull}*`, 'narration up to 240 chars stays as one paragraph cut');
  const catherineDialogueBeats = catherineParsed.beats.slice(1);
  assert.deepEqual(
    catherineDialogueBeats.map(b => b.text),
    [catherineS1, catherineS2, `${catherineS3} ${catherineS4}`],
    'long dialogue balances cleanly at sentence boundaries without splitting inline quotes or leaving a short orphan tail',
  );
  assert.ok(catherineDialogueBeats.every(b => b.speaker === '루시'), 'all split dialogue beats keep speaker');

  const interruptedDialogue = mod.truncateContentAtBeat(
    `*${catherineFull}*\n\n**루시** | "${catherineFull}"`,
    catherineDialogueBeats[0].rawEndOffset,
  );
  const dialogueSlice = interruptedDialogue.split('**루시** | ')[1] ?? '';
  assert.ok(dialogueSlice.includes(catherineS1), 'truncation keeps read dialogue chunk');
  assert.ok(!dialogueSlice.includes(catherineS2), 'truncation drops unread dialogue chunks');

  // Balanced 2-cut splitting for 4 even sentences (~220 chars)
  const evenS = [
    '이 작전은 처음부터 끝까지 우리의 호흡이 완벽하게 맞아떨어져야만 성공할 수 있는 일이에요.',
    '어느 한쪽이라도 타이밍을 놓치면 바로 경보가 울리고 출구가 전부 봉쇄되어 버릴 테니까요.',
    '그러니 신호를 보낼 때까지 절대 성급하게 움직이지 말고 자리에서 차분하게 대기해 주세요.',
    '준비가 끝나면 제가 먼저 중앙 통로 쪽 감시 카메라를 끄고 바로 무전으로 연락드릴게요.',
  ];
  const evenChunks = mod.splitParagraphBeats(evenS.join(' '), 'dialogue', false);
  assert.deepEqual(
    evenChunks,
    [`${evenS[0]} ${evenS[1]}`, `${evenS[2]} ${evenS[3]}`],
    '4 balanced sentences split into 2 even cuts instead of 3+ choppy cuts',
  );

  // Edge orphan absorption: slightly over 145 chars with tiny trailing sentence absorbs within soft limit (<= 150)
  const orphanLead = '오늘 오후에 예정되어 있던 보고서 검토 회의가 갑자기 앞당겨지는 바람에 어제 밤늦게까지 작성해 둔 관련 부서 전체 서류를 전부 다시 정리하고 팀원들과 항목마다 교차 확인까지 마치느라 마감 직전까지 정말 정신이 하나도 없었어요.';
  const orphanTail = '그래도 참 무사히 끝내서 다행이에요.';
  assert.ok(orphanLead.length <= 130 && orphanTail.length <= 28);
  assert.ok(orphanLead.length + 1 + orphanTail.length > 145 && orphanLead.length + 1 + orphanTail.length <= 150);
  assert.deepEqual(
    mod.splitParagraphBeats(`${orphanLead} ${orphanTail}`, 'dialogue', false),
    [`${orphanLead} ${orphanTail}`],
    'tiny trailing orphan sentence is absorbed when total stays within soft limit',
  );

  // Streaming dialogue keeps front cut stable while new sentences arrive
  const streamStep1 = mod.splitParagraphBeats(`${catherineS1} ${catherineS2} ${catherineS3}`, 'dialogue', true);
  const streamStep2 = mod.splitParagraphBeats(catherineFull, 'dialogue', true);
  assert.equal(streamStep1[0], catherineS1);
  assert.equal(streamStep2[0], streamStep1[0], 'streaming greedy split keeps leading cut stable');

  // Sentence splitter edge cases: quotes, parentheses, short ellipses, English contractions, unclosed quotes
  assert.deepEqual(
    mod.splitIntoSentences('그녀가 "잠깐! 기다려!" 하고 외쳤다. 모두가 멈춰 섰다.'),
    ['그녀가 "잠깐! 기다려!" 하고 외쳤다.', '모두가 멈춰 섰다.'],
    'quoted exclamation followed by Korean quoting verb stays inside the sentence',
  );
  assert.deepEqual(
    mod.splitIntoSentences('"첫 번째 문장이다." "두 번째 문장이다."'),
    ['"첫 번째 문장이다."', '"두 번째 문장이다."'],
    'adjacent quoted sentences split cleanly',
  );
  assert.deepEqual(
    mod.splitIntoSentences('(설마 진짜야? 믿기지 않네.) 아무튼 시작하자. 준비됐어?'),
    ['(설마 진짜야? 믿기지 않네.) 아무튼 시작하자.', '준비됐어?'],
    'terminators inside parentheses do not prematurely split a sentence',
  );
  assert.deepEqual(
    mod.splitIntoSentences('음... 사실 그게 말이야. 어제 일이 있었거든.'),
    ['음... 사실 그게 말이야.', '어제 일이 있었거든.'],
    'short hesitant ellipsis stays attached to the following clause',
  );
  assert.deepEqual(
    mod.splitIntoSentences('그렇게 말하고 나니 조금 마음이 놓이는 것 같아... 아무튼 고마워.'),
    ['그렇게 말하고 나니 조금 마음이 놓이는 것 같아...', '아무튼 고마워.'],
    'substantive clause ending in ellipsis still splits cleanly',
  );
  assert.deepEqual(
    mod.splitIntoSentences("I don't know. Really!"),
    ["I don't know.", 'Really!'],
    'English contractions do not confuse quote tracking',
  );
  assert.deepEqual(
    mod.splitIntoSentences('"안녕. 반가워!'),
    ['"안녕.', '반가워!'],
    'unclosed quote does not suppress sentence splitting',
  );

  // Shared status slots + legacy URL template: prompt catalog, directive resolution & inline markdown image matching
  const legacyStageConfig = mod.normalizeStageConfig({
    enabled: true,
    default_mode: 'stage',
    shared_emotions_enabled: true,
    shared_emotions: [
      { id: 's-smile', name: '웃음', description: '미소 지을 때', legacy_code: '2' },
      { id: 's-angry', name: '분노', description: '화낼 때', legacy_code: '3' },
    ],
    legacy_image_link: {
      enabled: true,
      url_template: 'https://cyberpunk.cheongwon2.uk/{char}/{slot}.webp',
      default_slot_code: '1',
    },
    characters: [
      {
        id: 'ak',
        name: '아리사카 쿠즈노하',
        legacy_code: 'ak',
        scale: 100,
        offset_y: 0,
        emotions: [],
      },
      {
        id: 'am',
        name: '아리사카 미키오',
        legacy_code: 'am',
        scale: 100,
        offset_y: 0,
        shared_emotion_overrides: {
          's-angry': { disabled: true },
        },
        emotions: [],
      },
    ],
  });

  const legacyCatalog = mod.stageAssetCatalogPrompt(legacyStageConfig);
  assert.ok(legacyCatalog.includes('- 아리사카 쿠즈노하 — 사용 가능 상태: 기본, 웃음, 분노'));
  assert.ok(legacyCatalog.includes('- 아리사카 미키오 — 사용 가능 상태: 기본, 웃음') && !legacyCatalog.includes('미키오 — 사용 가능 상태: 기본, 웃음, 분노'), 'disabled shared slot is omitted from character available states');
  assert.ok(legacyCatalog.includes('### 공용 상태 설명') && legacyCatalog.includes('- 웃음: 미소 지을 때'), 'shared slot descriptions are emitted once');

  const legacyInlineParsed = mod.parseStageMessage(
    {
      id: 'legacy-inline-1',
      role: 'assistant',
      content: `![](https://cyberpunk.cheongwon2.uk/ak/2.webp)\n**아리사카 쿠즈노하** | "흥미롭군."\n\n{{char::아리사카 미키오:분노}}\n**아리사카 미키오** | "말도 안 돼."`,
      generation_status: 'done',
    },
    legacyStageConfig,
  );
  const akBeat = legacyInlineParsed.beats.find(b => b.speaker === '아리사카 쿠즈노하');
  assert.ok(akBeat, 'ak dialogue beat parsed');
  assert.equal(akBeat.state.slots.left?.imageUrl, 'https://cyberpunk.cheongwon2.uk/ak/2.webp', 'inline legacy markdown URL selects matching shared slot standing');
  assert.equal(akBeat.state.slots.left?.displayStyle, 'standing', 'resolved legacy standing stays full standing, not banner card');
  assert.equal(akBeat.state.slots.left?.emotion, '웃음');

  const amBeat = legacyInlineParsed.beats.find(b => b.speaker === '아리사카 미키오');
  assert.ok(amBeat, 'am dialogue beat parsed');
  assert.equal(amBeat.state.slots.right?.imageUrl, 'https://cyberpunk.cheongwon2.uk/am/1.webp', 'disabled shared slot falls back to default standing URL');

  console.log('Stage script parser, auto-staging, interruption, streaming, prompt assembly, tag highlight, affinity, emotes, particles, typewriter, default location & export tests passed.');
} finally {
  unlinkSync(tempFile);
}
