import InterfaceIcon from './InterfaceIcon';

type Props = {
  kind: 'command' | 'plugin';
  item: { name: string; description?: string | null; is_published?: boolean | null };
  author?: string;
  workName?: string | null;
  active?: boolean;
};

export default function CatalogLabel({ kind, item, author, workName, active }: Props) {
  return <span className="catalog-label">
    <strong><span aria-hidden>{kind === 'plugin' ? <InterfaceIcon name="plugin" /> : '/'}</span>
      <span className="truncate">{item.name}</span>
    </strong>
    <span className="catalog-description">{item.description || '설명 없음'}</span>
    <span className="catalog-meta">
      {active && <b>활성화됨</b>}
      <b data-scope={workName?'work':item.is_published?'hub':'mine'}>{workName ? '작품 전용' : item.is_published ? '허브 공개' : kind === 'command' ? '내 명령어' : '내 플러그인'}</b>
      <span className="truncate">{workName || author}</span>
    </span>
  </span>;
}
