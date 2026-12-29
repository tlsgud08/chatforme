// API 키는 서버로 전송하지 않고 브라우저 localStorage 에만 저장한다.
import type { Provider } from '@/types/db';

export const API_KEYS_STORAGE_KEY = 'chatforme.apiKeys';

// 용량 초과 시 비워도 되는 재생성 가능한 캐시. 사용자 데이터는 포함하지 않는다.
const REGENERABLE_CACHE_KEYS = [
  'inuchat.openrouter.modelCatalog',
  'inuchat.openrouter.verifiedModels',
];

export type ApiKeys = Record<Provider, string>;

export interface ApiKeysLoadState {
  keys: ApiKeys;
  /** 저장값이 있는데 읽을 수 없는 상태. 빈 키와 구분해 재입력을 안내한다. */
  corrupted: boolean;
}

const EMPTY: ApiKeys = { openrouter: '' };

function normalize(keys: ApiKeys): ApiKeys {
  return { openrouter: (keys.openrouter ?? '').trim() };
}

export function loadApiKeysState(): ApiKeysLoadState {
  let raw: string | null;
  try {
    raw = localStorage.getItem(API_KEYS_STORAGE_KEY);
  } catch {
    return { keys: { ...EMPTY }, corrupted: true };
  }
  if (!raw) return { keys: { ...EMPTY }, corrupted: false };
  try {
    const parsed = JSON.parse(raw) as Partial<ApiKeys> | null;
    if (!parsed || typeof parsed !== 'object') {
      return { keys: { ...EMPTY }, corrupted: true };
    }
    if (parsed.openrouter !== undefined && typeof parsed.openrouter !== 'string') {
      return { keys: { ...EMPTY }, corrupted: true };
    }
    return { keys: normalize({ openrouter: parsed.openrouter ?? '' }), corrupted: false };
  } catch {
    return { keys: { ...EMPTY }, corrupted: true };
  }
}

export function loadApiKeys(): ApiKeys {
  return loadApiKeysState().keys;
}

/**
 * 저장 후 다시 읽어 일치할 때만 true. 용량 초과로 실패하면 재생성 가능한
 * 모델 카탈로그 캐시만 비우고 한 번 재시도한다.
 */
export function saveApiKeys(keys: ApiKeys): boolean {
  const normalized = normalize(keys);
  const payload = JSON.stringify(normalized);
  const attempt = (): boolean => {
    localStorage.setItem(API_KEYS_STORAGE_KEY, payload);
    return loadApiKeys().openrouter === normalized.openrouter;
  };
  try {
    return attempt();
  } catch {
    try {
      for (const cacheKey of REGENERABLE_CACHE_KEYS) {
        try {
          localStorage.removeItem(cacheKey);
        } catch {
          // 캐시 삭제 실패는 무시하고 저장 재시도를 계속한다.
        }
      }
      return attempt();
    } catch {
      return false;
    }
  }
}

/** 키 삭제는 빈 값 저장이 아니라 이 함수로만 한다. */
export function deleteApiKeys(): boolean {
  try {
    localStorage.removeItem(API_KEYS_STORAGE_KEY);
    return loadApiKeys().openrouter === '';
  } catch {
    return false;
  }
}

export function getApiKey(provider: Provider): string {
  return loadApiKeys()[provider] ?? '';
}

export function hasApiKey(provider: Provider): boolean {
  return getApiKey(provider).trim().length > 0;
}
