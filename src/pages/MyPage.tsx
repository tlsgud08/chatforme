import { useQueryClient } from '@tanstack/react-query';
import { personaQueryKey, usePersonas } from '@/hooks/usePersonas';
import PersonaOrderEditor from '@/components/PersonaOrderEditor';
import CachedImage from '@/components/CachedImage';
import InterfaceIcon from '@/components/InterfaceIcon';
import ModernPageHeading from '@/components/ModernPageHeading';
import { FriendsEntry } from '@/components/Friends';
import PersonaStageImageEditor from '@/components/PersonaStageImageEditor';
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/hooks/useAuth';
import { getApiKey } from '@/lib/apiKeys';
import { formatKrw, useUsdKrwRate } from '@/lib/exchangeRate';
import { createDefaultPersonaStageImage, normalizePersonaStageImage, type PersonaStageImageConfig } from '@/lib/stageConfig';
import type { Persona, Profile } from '@/types/db';

interface OpenRouterCredit {
  remaining: number | null;
  usage: number;
  limit: number | null;
}

export default function MyPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const exchange = useUsdKrwRate();

  const [profile, setProfile] = useState<Profile | null>(null);
  const [savedMsg, setSavedMsg] = useState('');
  const [bio, setBio] = useState('');
  const [avatarUploading, setAvatarUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [credit, setCredit] = useState<OpenRouterCredit | null>(null);
  const queryClient = useQueryClient();
  const { data: personas = [], isLoading, isError, refetch } = usePersonas(user?.id);
  const [ordering, setOrdering] = useState(false);
  function setPersonas(update: Persona[] | ((rows: Persona[]) => Persona[])) {
    queryClient.setQueryData<Persona[]>(personaQueryKey(user?.id), rows =>
      typeof update === 'function' ? update(rows ?? []) : update);
  }
  const [editingPersona, setEditingPersona] = useState<Persona | null>(null);
  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newStageImage, setNewStageImage] = useState<PersonaStageImageConfig>(() => createDefaultPersonaStageImage());
  const [showAddForm, setShowAddForm] = useState(false);

  useEffect(() => {
    if (!user) return;
    supabase
      .from('profiles')
      .select('*')
      .eq('id', user.id)
      .single()
      .then(({ data }) => {
        const p = data as Profile;
        setProfile(p);
        setBio(p?.bio ?? '');
      });
  }, [user]);

  useEffect(() => {
    const apiKey = getApiKey('openrouter');
    if (!apiKey) return;
    // /credits = 계정 실제 잔액 (total_credits - total_usage)
    fetch('https://openrouter.ai/api/v1/credits', {
      headers: { authorization: `Bearer ${apiKey}` },
    })
      .then((r) => r.json())
      .then((data) => {
        const d = data?.data;
        if (!d) return;
        const total = d.total_credits ?? 0;
        const used = d.total_usage ?? 0;
        setCredit({ remaining: total - used, usage: used, limit: total });
      })
      .catch(() => {});
  }, []);

  async function saveProfile() {
    if (!profile) return;
    const { error } = await supabase.from('profiles').update({ display_name: profile.display_name }).eq('id', profile.id);
    if (error) { flash('저장 실패: ' + error.message); return; }
    flash('저장했습니다.');
  }

  async function addPersona() {
    if (!newName.trim() || !user) return;
    const isFirst = personas.length === 0;
    const stagePayload = newStageImage.enabled || newStageImage.image_url.trim()
      ? normalizePersonaStageImage(newStageImage)
      : null;
    const { data, error } = await supabase
      .from('personas')
      .insert({
        user_id: user.id,
        name: newName.trim(),
        description: newDesc.trim(),
        is_default: isFirst,
        stage_image: stagePayload,
      })
      .select('*')
      .single();
    if (error) { flash('저장 실패: ' + error.message); return; }
    setPersonas((p) => [...p, data as Persona]);
    setNewName('');
    setNewDesc('');
    setNewStageImage(createDefaultPersonaStageImage());
    setShowAddForm(false);
  }

  async function updatePersona() {
    if (!editingPersona) return;
    const normalizedStage = editingPersona.stage_image
      ? normalizePersonaStageImage(editingPersona.stage_image)
      : null;
    const stagePayload = normalizedStage && (normalizedStage.enabled || normalizedStage.image_url.trim())
      ? normalizedStage
      : null;
    const updatedPersona: Persona = { ...editingPersona, stage_image: stagePayload };
    const { error } = await supabase
      .from('personas')
      .update({
        name: updatedPersona.name,
        description: updatedPersona.description,
        stage_image: stagePayload,
      })
      .eq('id', updatedPersona.id);
    if (error) { flash('저장 실패: ' + error.message); return; }
    setPersonas((p) => p.map((x) => (x.id === updatedPersona.id ? updatedPersona : x)));
    setEditingPersona(null);
  }

  async function deletePersona(id: string) {
    const { data: deleted, error } = await supabase.from('personas').delete().eq('id', id).select('id');
    if (error || !deleted?.length) {
      flash('삭제 실패: ' + (error?.message ?? '페르소나가 삭제되지 않았습니다.'));
      return;
    }
    const remaining = personas.filter((x) => x.id !== id);
    if (remaining.length > 0 && !remaining.some((x) => x.is_default)) {
      await supabase.from('personas').update({ is_default: true }).eq('id', remaining[0].id);
      remaining[0] = { ...remaining[0], is_default: true };
    }
    setPersonas(remaining);
  }

  async function setDefaultPersona(id: string) {
    await supabase.from('personas').update({ is_default: false }).eq('user_id', user!.id);
    await supabase.from('personas').update({ is_default: true }).eq('id', id);
    setPersonas((ps) => ps.map((p) => ({ ...p, is_default: p.id === id })));
    flash('기본 페르소나로 설정했습니다.');
  }

  function flash(msg: string) {
    setSavedMsg(msg);
    setTimeout(() => setSavedMsg(''), 2000);
  }

  async function uploadAvatar(file: File) {
    if (!user || !profile) return;
    if (file.size > 5 * 1024 * 1024) {
      flash('5MB 이하 이미지만 업로드 가능합니다.');
      return;
    }
    setAvatarUploading(true);
    const { data, error } = await supabase.storage
      .from('avatars')
      .upload(`${user.id}/${Date.now()}`, file, { upsert: true, contentType: file.type });
    if (error) {
      flash('업로드 실패: ' + error.message);
      setAvatarUploading(false);
      return;
    }
    const publicUrl = supabase.storage.from('avatars').getPublicUrl(data.path).data.publicUrl;
    const { error: profileError } = await supabase.from('profiles').update({ avatar_url: publicUrl }).eq('id', user.id);
    setAvatarUploading(false);
    if (profileError) { flash('프로필 사진 저장 실패: ' + profileError.message); return; }
    setProfile({ ...profile, avatar_url: publicUrl });
    flash('프로필 사진을 업데이트했습니다.');
  }

  async function saveBio() {
    if (!profile) return;
    const trimmed = bio.slice(0, 500);
    const { error } = await supabase.from('profiles').update({ bio: trimmed }).eq('id', profile.id);
    if (error) { flash('소개 저장 실패: ' + error.message); return; }
    setProfile({ ...profile, bio: trimmed });
  }

  const initial = profile?.display_name?.[0]?.toUpperCase() ?? user?.email?.[0]?.toUpperCase() ?? '?';

  return (
    <div className="my-page flex flex-col gap-6 p-4">
      <ModernPageHeading title="My" description="프로필과 대화에 사용할 페르소나를 관리합니다." />
      {/* 프로필 카드 */}
      <section className="my-profile flex flex-col items-center gap-3 rounded-xl bg-surface p-5">
        <div className="my-profile-identity">
        {/* 아바타 */}
        <button
          type="button"
          className="relative h-20 w-20 shrink-0 rounded-full"
          onClick={() => fileInputRef.current?.click()}
          aria-label="프로필 사진 변경"
          disabled={avatarUploading}
        >
          <div className="flex h-20 w-20 items-center justify-center overflow-hidden rounded-full bg-brand/20">
            {profile?.avatar_url ? (
              <CachedImage src={profile.avatar_url} alt="" className="h-full w-full object-cover" />
            ) : (
              <span className="text-3xl font-bold text-brand">{initial}</span>
            )}
          </div>
          <div className="absolute bottom-0 right-0 flex h-6 w-6 items-center justify-center rounded-full bg-surface2 text-xs shadow">
            <InterfaceIcon name="camera" />
          </div>
          {avatarUploading && (
            <div className="absolute inset-0 flex items-center justify-center rounded-full bg-black/40">
              <span className="text-xs text-white">…</span>
            </div>
          )}
        </button>
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => { const f = e.target.files?.[0]; if (f) uploadAvatar(f); }}
        />

        <button type="button" className="profile-public-link modern-only" onClick={() => user && navigate(`/users/${user.id}`)}>공개 프로필 보기<InterfaceIcon name="external" /></button>
        </div>
        <div className="my-profile-fields w-full text-center">
          <label className="modern-only profile-field-label" htmlFor="profile-display-name">표시 이름</label>
            <input
              id="profile-display-name"
              aria-label="표시 이름"
              value={profile?.display_name ?? ''}
              onChange={(e) => profile && setProfile({ ...profile, display_name: e.target.value })}
              onBlur={saveProfile}
              onClick={(e) => e.stopPropagation()}
              className="w-full rounded-lg bg-surface2 px-3 py-2 text-center text-lg font-semibold text-white outline-none"
              placeholder="표시 이름"
            />
          <label className="modern-only profile-field-label" htmlFor="profile-bio">자기소개 · 500자 이내</label>
          <textarea
            id="profile-bio"
            aria-label="자기소개"
            value={bio}
            onChange={(e) => setBio(e.target.value)}
            onBlur={saveBio}
            maxLength={500}
            rows={3}
            placeholder="자기소개 (500자 이내)"
            className="mt-2 w-full resize-none rounded-lg bg-surface2 px-3 py-2 text-sm text-slate-300 outline-none"
          />
          <p className="mt-1 text-xs text-slate-500">{user?.email}</p>
        </div>
      </section>

      <FriendsEntry />
      {/* OpenRouter 크레딧 */}
      {credit && (
        <section className="my-credit rounded-xl bg-surface p-4">
          <p className="mb-1 text-xs font-semibold text-slate-400">OpenRouter 크레딧</p>
          {credit.remaining !== null ? (
            <div>
              <p className="text-lg font-bold text-white">
                ${credit.remaining.toFixed(3)}
                <span className="ml-1 text-xs font-normal text-slate-400">잔여</span>
              </p>
              <div className="mt-0.5 flex items-center gap-3 text-[11px] text-slate-500">
                <span>약 {formatKrw(credit.remaining, exchange.rate)}</span>
                <span>총 ${credit.usage.toFixed(4)} 사용</span>
              </div>
            </div>
          ) : (
            <div>
              <p className="text-lg font-bold text-white">
                무제한
                <span className="ml-1 text-xs font-normal text-slate-400">잔여</span>
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500">총 ${credit.usage.toFixed(4)} 사용</p>
            </div>
          )}
        </section>
      )}

      {/* 메뉴 */}
      <section className="my-activity">
        <h2 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500">활동</h2>
        <ul className="overflow-hidden rounded-xl bg-surface divide-y divide-surface2">
          <li>
            <button
              onClick={() => navigate('/favorites')}
              className="flex w-full items-center gap-3 px-4 py-3.5 text-left"
            >
              <span className="text-xl"><InterfaceIcon name="heart" /></span>
              <span className="flex-1 text-sm text-white">하트 목록</span>
              <span className="text-slate-500"><InterfaceIcon name="next" /></span>
            </button>
          </li>
        </ul>
      </section>

      {/* 페르소나 */}
      <section className="my-personas">
        {ordering && user ? (
          <PersonaOrderEditor key={user.id} userId={user.id} personas={personas} onClose={() => setOrdering(false)} />
        ) : (
        <>
        <div className="mb-3 flex items-center gap-4">
          <h2 className="mr-auto font-semibold text-white">페르소나</h2>
          {personas.length > 1 && !editingPersona && !showAddForm && (
            <button type="button" onClick={() => setOrdering(true)} className="text-sm text-slate-300">
              순서 변경
            </button>
          )}
          <button
            onClick={() => { setShowAddForm((v) => !v); setEditingPersona(null); }}
            className="text-sm text-brand disabled:opacity-40"
            disabled={isLoading || isError}
          >
            {showAddForm ? '취소' : '+ 추가'}
          </button>
        </div>

        {showAddForm && (
          <div className="mb-3 flex flex-col gap-2 rounded-lg bg-surface p-3">
            <div>
              <input
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="이름 (예: 기사 아르투스)"
                className={`w-full rounded-lg bg-surface2 px-3 py-2 text-sm outline-none ring-1 ${newName.length > 20 ? 'ring-red-500 text-red-300' : 'ring-transparent'}`}
              />
              <p className={`mt-0.5 text-right text-[11px] ${newName.length > 20 ? 'text-red-400' : 'text-slate-500'}`}>{newName.length}/20</p>
            </div>
            <div>
              <textarea
                value={newDesc}
                onChange={(e) => setNewDesc(e.target.value)}
                placeholder="설명 (예: 나는 중세 기사로 행동한다. 존댓말을 쓴다.)"
                rows={3}
                className={`w-full resize-none rounded-lg bg-surface2 px-3 py-2 text-sm outline-none ring-1 ${newDesc.length > 500 ? 'ring-red-500 text-red-300' : 'ring-transparent'}`}
              />
              <p className={`mt-0.5 text-right text-[11px] ${newDesc.length > 500 ? 'text-red-400' : 'text-slate-500'}`}>{newDesc.length}/500</p>
            </div>
            <PersonaStageImageEditor
              value={newStageImage}
              personaName={newName}
              onChange={setNewStageImage}
            />
            <button
              onClick={addPersona}
              disabled={!newName.trim() || newName.length > 20 || newDesc.length > 500}
              className="rounded-lg bg-brand py-2 text-sm font-semibold text-white disabled:opacity-50"
            >
              저장
            </button>
          </div>
        )}

        {isError && (
          <p role="alert" className="text-sm text-red-400">페르소나를 불러오지 못했어요.
            <button type="button" onClick={() => void refetch()} className="ml-2 underline">다시 시도</button>
          </p>
        )}
        {!isLoading && !isError && personas.length === 0 && !showAddForm && (
          <p className="text-sm text-slate-500">아직 페르소나가 없습니다.</p>
        )}

        <ul className="flex flex-col gap-2">
          {personas.map((p) =>
            editingPersona?.id === p.id ? (
              <li key={p.id} className="flex flex-col gap-2 rounded-lg bg-surface p-3">
                <div>
                  <input
                    value={editingPersona.name}
                    onChange={(e) => setEditingPersona({ ...editingPersona, name: e.target.value })}
                    className={`w-full rounded-lg bg-surface2 px-3 py-2 text-sm outline-none ring-1 ${editingPersona.name.length > 20 ? 'ring-red-500 text-red-300' : 'ring-transparent'}`}
                  />
                  <p className={`mt-0.5 text-right text-[11px] ${editingPersona.name.length > 20 ? 'text-red-400' : 'text-slate-500'}`}>{editingPersona.name.length}/20</p>
                </div>
                <div>
                  <textarea
                    value={editingPersona.description}
                    onChange={(e) => setEditingPersona({ ...editingPersona, description: e.target.value })}
                    rows={3}
                    className={`w-full resize-none rounded-lg bg-surface2 px-3 py-2 text-sm outline-none ring-1 ${editingPersona.description.length > 500 ? 'ring-red-500 text-red-300' : 'ring-transparent'}`}
                  />
                  <p className={`mt-0.5 text-right text-[11px] ${editingPersona.description.length > 500 ? 'text-red-400' : 'text-slate-500'}`}>{editingPersona.description.length}/500</p>
                </div>
                <PersonaStageImageEditor
                  value={editingPersona.stage_image}
                  personaName={editingPersona.name}
                  onChange={(stage_image) => setEditingPersona({ ...editingPersona, stage_image })}
                />
                <div className="flex gap-2">
                  <button
                    onClick={updatePersona}
                    disabled={editingPersona.name.length > 20 || editingPersona.description.length > 500}
                    className="flex-1 rounded-lg bg-brand py-2 text-sm font-semibold text-white disabled:opacity-50"
                  >
                    저장
                  </button>
                  <button onClick={() => setEditingPersona(null)} className="rounded-lg bg-surface2 px-4 py-2 text-sm text-slate-300">
                    취소
                  </button>
                </div>
              </li>
            ) : (
              <li key={p.id} className="flex items-start gap-2 rounded-lg bg-surface p-3">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <p className="font-semibold text-white">{p.name}</p>
                    {p.is_default && <span className="rounded bg-brand/20 px-1.5 py-0.5 text-[10px] text-brand">기본</span>}
                    {p.stage_image?.enabled && <span className="rounded bg-brand/15 px-1.5 py-0.5 text-[10px] text-brand">시네마</span>}
                  </div>
                  <p className="mt-0.5 line-clamp-2 text-xs text-slate-400">{p.description}</p>
                </div>
                {!p.is_default && (
                  <button onClick={() => setDefaultPersona(p.id)} title="기본으로 설정" className="shrink-0 px-1 text-slate-600 text-base leading-none">
                    <InterfaceIcon name="star" />
                  </button>
                )}
                <button onClick={() => { setEditingPersona(p); setShowAddForm(false); }} aria-label={`${p.name} 편집`} className="shrink-0 px-1 text-slate-400">
                  <InterfaceIcon name="edit" />
                </button>
                <button onClick={() => deletePersona(p.id)} aria-label={`${p.name} 삭제`} className="shrink-0 px-1 text-red-400">
                  <InterfaceIcon name="delete" />
                </button>
              </li>
            )
          )}
        </ul>
        </>
        )}
      </section>

      {savedMsg && (
        <p className="rounded-lg bg-surface px-4 py-2 text-center text-sm text-brand">{savedMsg}</p>
      )}
    </div>
  );
}
