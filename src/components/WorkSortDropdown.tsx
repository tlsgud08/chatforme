import ChoiceDropdown from './ChoiceDropdown';
import type { WorkSort } from '@/lib/workRanking';
const choices: { value: WorkSort; label: string }[] = [
  { value: 'latest', label: '최신순' }, { value: 'messages', label: '메시지' }, { value: 'sessions', label: '세션' },
];
export default function WorkSortDropdown({ value, onChange, creditsEnabled = false }: { value: WorkSort; onChange: (value: WorkSort) => void; creditsEnabled?: boolean }) {
  const available = creditsEnabled ? [...choices, { value: 'cost' as const, label: '크레딧' }] : choices;
  return <ChoiceDropdown<WorkSort> label="작품 정렬" available={available} value={value} onChange={onChange} />;
}
