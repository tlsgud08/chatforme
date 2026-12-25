import WorkThumbnail from '@/components/WorkThumbnail';
import InterfaceIcon from '@/components/InterfaceIcon';
import { useState, useEffect } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/hooks/useAuth';
import AvatarCircle from '@/components/AvatarCircle';
import { FriendshipActions } from '@/components/Friends';
import { useFriends } from '@/hooks/useFriends';
import { friendActivityDescription } from '@/lib/friends';
import type { Profile } from '@/types/db';
import { WORK_LIST_COLUMNS, type WorkListItem } from '@/lib/works';

export default function UserPage() {
  const { userId } = useParams<{ userId: string }>();
  const navigate = useNavigate();
  const { user } = useAuth();
  const social = useFriends();
  const friend = social?.friends.find(value => value.user_id === userId);

  const [profile, setProfile] = useState<Pick<Profile, 'id' | 'display_name' | 'avatar_url' | 'bio'> | null>(null);
  const [works, setWorks] = useState<WorkListItem[]>([]);
  const [loading, setLoading] = useState(true);

  const isOwnProfile = user?.id === userId;

  useEffect(() => {
    if (!userId) return;
    let active = true;
    setLoading(true);
    Promise.all([
      supabase.from('public_profiles').select('id,display_name,avatar_url,bio').eq('id', userId).single(),
      supabase.from('works').select(WORK_LIST_COLUMNS).eq('creator_id', userId).eq('visibility', 'public').order('created_at', { ascending: false }),
    ]).then(([profileRes, worksRes]) => {
      if (!active) return;
      setProfile((profileRes.data) ?? null);
      setWorks((worksRes.data as WorkListItem[]) ?? []);
      setLoading(false);
    });
    return () => { active = false; };
  }, [userId]);

  if (loading) return <p className="p-6 text-slate-400">불러오는 중…</p>;
  if (!profile) return <p className="p-6 text-amber-400">유저를 찾을 수 없습니다.</p>;

  return (
    <div className="flex flex-col">
      <div className="flex items-center gap-2 px-4 py-3">
        <button onClick={() => navigate(-1)} className="text-sm text-slate-400"><InterfaceIcon name="back" /> 뒤로</button>
      </div>

      {/* 프로필 헤더 */}
      <div className="flex flex-col items-center gap-3 px-4 pb-6 pt-2">
        <AvatarCircle name={profile.display_name} avatarUrl={profile.avatar_url} size="lg" />

        <div className="text-center">
          <p className="text-lg font-bold text-white">{profile.display_name || '(이름 없음)'}</p>
          {profile.bio && (
            <p className="mt-1 max-w-xs whitespace-pre-wrap text-sm text-slate-400">{profile.bio}</p>
          )}
        </div>

        {friend && social && <p className="text-xs text-slate-400">{friendActivityDescription(friend, social.works)}</p>}
        {userId && <FriendshipActions userId={userId} />}
        {isOwnProfile && (
          <button
            onClick={() => navigate('/my')}
            className="rounded-xl bg-surface2 px-6 py-2 text-sm text-slate-300"
          >
            프로필 편집
          </button>
        )}
      </div>

      {/* 작품 목록 */}
      <div className="border-t border-surface2">
        <div className="px-4 py-3">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500">작품</h2>
        </div>
        {works.length === 0 ? (
          <p className="p-6 text-center text-sm text-slate-500">공개된 작품이 없습니다.</p>
        ) : (
          <ul className="divide-y divide-surface2">
            {works.map((w) => (
              <li key={w.id}>
                <Link to={`/works/${w.id}`} className="flex items-center gap-3.5 p-4 active:bg-surface">
                  <div className="aspect-[2/3] w-11 shrink-0 overflow-hidden rounded-lg bg-surface2">
                    {w.thumbnail_url && <WorkThumbnail src={w.thumbnail_url} alt="" className="h-full w-full object-cover" />}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold text-white">{w.title || '(제목 없음)'}</p>
                    <p className="mt-0.5 text-xs text-slate-500">플레이하기 →</p>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
