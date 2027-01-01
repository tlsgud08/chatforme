import type { Session, Work } from '@/types/db';
import {
  getEffectiveCharacterEmotions,
  normalizeStageConfig,
  type StageDisplayMode,
  type StageWorkConfig,
} from './stageConfig';
export * from './stageTags';

/** Determine whether a chat room should currently display Stage Mode. */
export function resolveActiveStageMode(
  session: Pick<Session, 'stage_mode'> | null | undefined,
  work: Pick<Work, 'stage_config'> | null | undefined,
): StageDisplayMode {
  if (session?.stage_mode === 'stage' || session?.stage_mode === 'standard') {
    return session.stage_mode;
  }
  if (work?.stage_config?.enabled && work.stage_config.default_mode === 'stage') {
    return 'stage';
  }
  return 'standard';
}

/** Resolve the main prompt for a work according to the active display mode. */
export function resolveWorkMainPrompt(
  work: Pick<Work, 'main_prompt' | 'stage_main_prompt'> | null | undefined,
  mode: StageDisplayMode,
): string {
  if (!work) return '';
  if (mode === 'stage' && typeof work.stage_main_prompt === 'string') {
    return work.stage_main_prompt;
  }
  return work.main_prompt ?? '';
}

export const DEFAULT_STAGE_DIRECTION_RULES = `현재 세션은 **시네마 모드(비주얼 노벨 연출)**로 표시됩니다.
장면의 배경, 등장인물, 상태(표정·복장 등), 통신창, 특수 컷신과 화면 연출을 아래 제어 태그로 지시하세요.

[대화·서술 형식]
- 서술/지문은 *기울임* 또는 일반 문단으로 작성하세요.
- 대사는 반드시 \`**인물명** | "대사"\` 형식으로 작성하세요.
- 작품 프롬프트에 이미지 출력 규칙이 있다면 그대로 유지해도 되지만, 정의되지 않은 임의의 이미지 URL은 지어내지 마세요.
- 상태창 코드블록이 있다면 항상 응답 맨 아래에 배치하세요. 응답 중간의 코드블록은 해킹·단말기 화면 연출로 표시됩니다.

[연출 태그 문법] (독립된 줄에 작성, 본문에서 태그 존재를 언급하지 마세요)
- 배경 변경: \`{{bg::장소이름:낮}}\` 또는 \`{{bg::장소이름:밤}}\` (유지 시 생략 가능, 암전 해제 시 \`{{bg::off}}\`)
- 인물 상태/효과 수정자: \`{{char::인물명:상태}}\`, \`{{char::인물명:효과}}\`, \`{{char::인물명:상태:효과}}\` (여러 명은 쉼표 구분, 예: \`{{char::루시:당황:hop}}\`)
- 인물의 등장과 좌·우 위치는 대사 형식(\`**인물명** | "대사"\`)이 자동으로 결정합니다. 태그로 등장이나 위치를 지정하지 마세요. 말하지 않는 인물을 세우기 위해 태그를 쓰지 마세요. 상태/효과 태그는 그 인물이 대사할 때 자동 배치된 이미지에 적용됩니다.
- 인물 효과(선택): \`:hop\`(통통 튐), \`:shiver\`(떨림), \`:nod\`(끄덕임)는 그 대사 순간에만 재생되고, \`:closeup\`(확대), \`:silhouette\`(실루엣), \`:flip\`(좌우 반전)은 유지됩니다. 유지 효과 해제: \`{{char::인물명:clear}}\` (상태 이미지는 바뀌지 않음)
- 퇴장: \`{{char::인물명:off}}\` 또는 전체 \`{{char::off}}\`
- 원격 통신창: \`{{comm::인물명:상태}}\` / 닫기 \`{{comm::off}}\`
- 풀스크린 컷신(CG): \`{{cg::컷신이름}}\` / 닫기 \`{{cg::off}}\`
- 인물 감정 아이콘(선택): \`{{emote::인물명:종류}}\` (종류: \`bang\`(놀람!), \`question\`(의문?), \`heart\`(설렘♥), \`sweat\`(당황💧), \`anger\`(화남💢), \`dots\`(침묵…))
- 화면 효과: \`{{fx::효과}}\` (순간: \`shake\`, \`flash\`, \`fade\`, \`fadein\`(암전에서 다시 밝아짐) / 유지 필터: \`fadeout\`(장면 이동·기절 등 암전 유지), \`dim\`, \`glitch\`, \`mono\`, \`sepia\`, \`danger\`, \`blur\`, \`closeup\` / 날씨·분위기 파티클: \`rain\`(비), \`snow\`(눈), \`petals\`(꽃잎), \`fog\`(안개), \`embers\`(불티), \`sparkle\`(빛 입자) / 해제: \`{{fx::clear}}\`)
- [연출 절제 원칙] 모든 효과는 꼭 필요한 순간에만 아껴 쓰세요. \`{{emote::...}}\`은 한 턴에 최대 0~1회, 감정이 강하게 터지는 핵심 대사 직전에만 사용하고 평범한 대화에는 절대 넣지 마세요. 파티클(\`rain\`/\`snow\`/\`petals\`/\`fog\`/\`embers\`/\`sparkle\`)은 비·눈·화재·마법 등 서사상 환경이 명확할 때만 켜고, 실내 진입이나 상황이 끝나면 반드시 \`{{fx::clear}}\`로 끄세요.
- 목록에 없는 이름이나 상태를 임의로 지어내지 마세요.`;

export const DEFAULT_STAGE_AFFINITY_RULE = `- 인물 호감도: \`{{aff::인물명:수치}}\` (여러 명은 쉼표 구분, 예: \`{{aff::루시:95, 나탈리:100}}\`. 상태창의 관계/호감도 수치와 동일한 값을 출력하고, 변동이 없을 때는 생략 가능)`;

export interface StagePromptOverrides {
  direction_rules?: string | null;
  affinity_rule?: string | null;
}

/** Build Stage Mode rules prompt, applying admin overrides when set and adding the compact affinity tag rule only when enabled. */
export function buildStageDirectionRules(
  rawConfig?: StageWorkConfig | null,
  overrides?: StagePromptOverrides | null,
): string {
  const config = normalizeStageConfig(rawConfig);
  const baseRules = overrides?.direction_rules?.trim() || DEFAULT_STAGE_DIRECTION_RULES;
  if (!config.affinity_enabled) return baseRules;
  const affinityRule = overrides?.affinity_rule?.trim() || DEFAULT_STAGE_AFFINITY_RULE;
  return `${baseRules}\n${affinityRule}`;
}

/** Build the Stage Mode asset catalog prompt from a work's StageWorkConfig. */
export function stageAssetCatalogPrompt(rawConfig: StageWorkConfig | null | undefined): string {
  const config = normalizeStageConfig(rawConfig);
  const sections: string[] = [];

  const validChars = config.characters.filter(ch => ch.name.trim() || ch.aliases.some(a => a.trim()) || ch.full_name.trim());
  if (validChars.length > 0) {
    const sharedEnabled = config.shared_emotions_enabled === true;
    const sharedDescribed = sharedEnabled
      ? (config.shared_emotions ?? [])
          .map(slot => ({ name: slot.name.trim(), desc: slot.description?.trim() ?? '' }))
          .filter(slot => slot.name && slot.desc)
      : [];
    const lines = validChars.map(ch => {
      const displayName = ch.name.trim() || ch.aliases.find(a => a.trim())?.trim() || ch.full_name.trim();
      const extraNames = ch.aliases
        .map(a => a.trim())
        .filter(a => a && a !== displayName);
      const aliasPart = extraNames.length > 0 ? ` (다른 이름: ${extraNames.join(', ')})` : '';
      const states = sharedEnabled
        ? getEffectiveCharacterEmotions(ch, config)
            .filter(em => {
              const name = em.name.trim();
              if (!name) return false;
              // Shared slots left blank/disabled on this character fall back to default standing,
              // so only advertise states that actually have an active image for this character.
              return em.is_shared ? !!em.resolved_image_url : true;
            })
            .map(em => {
              const name = em.name.trim();
              const desc = em.is_shared ? '' : (em.description?.trim() ?? '');
              return desc ? `${name}(${desc})` : name;
            })
        : ch.emotions
            .map(em => {
              const name = em.name.trim();
              if (!name) return '';
              const desc = em.description?.trim();
              return desc ? `${name}(${desc})` : name;
            })
            .filter(Boolean);
      const hasDefaultSlot = states.some(state => state === '기본' || state.startsWith('기본('));
      const stateList = (hasDefaultSlot ? states : ['기본', ...states]).join(', ');
      return `- ${displayName}${aliasPart} — 사용 가능 상태: ${stateList}`;
    });
    const sharedDescBlock = sharedDescribed.length > 0
      ? `\n\n### 공용 상태 설명\n${sharedDescribed.map(s => `- ${s.name}: ${s.desc}`).join('\n')}`
      : '';
    sections.push(`## 등장인물 목록\n${lines.join('\n')}${sharedDescBlock}`);
  }

  const validLocations = config.locations.filter(loc => loc.name.trim());
  if (validLocations.length > 0) {
    const explicitDefault = validLocations.find(loc => loc.is_default === true);
    const defaultLocId = explicitDefault?.id ?? (validLocations.length === 1 ? validLocations[0].id : null);
    const lines = validLocations.map(loc => {
      const periods: string[] = [];
      if (!loc.single_period) {
        if (loc.day_image_url.trim() || loc.day_portrait_url.trim()) periods.push('낮');
        if (loc.night_image_url.trim() || loc.night_portrait_url.trim()) periods.push('밤');
      }
      const periodText = loc.single_period
        ? ' [단일 배경]'
        : periods.length
          ? ` [${periods.join('/')}]`
          : '';
      const defaultNote = defaultLocId === loc.id ? ' (기본 배경)' : '';
      const descText = loc.description.trim() ? ` — ${loc.description.trim()}` : '';
      return `- ${loc.name.trim()}${periodText}${defaultNote}${descText}`;
    });
    sections.push(`## 장소(배경) 목록\n${lines.join('\n')}`);
  }

  const validCutscenes = config.cutscenes.filter(cg => cg.name.trim());
  if (validCutscenes.length > 0) {
    const lines = validCutscenes.map(cg => {
      const descText = cg.description.trim() ? ` — ${cg.description.trim()}` : '';
      return `- ${cg.name.trim()} (${cg.category})${descText}`;
    });
    sections.push(`## 특수 컷신(CG) 목록\n${lines.join('\n')}`);
  }

  if (config.stage_prompt_note.trim()) {
    sections.push(`## 추가 연출 지침\n${config.stage_prompt_note.trim()}`);
  }

  return sections.join('\n\n');
}
