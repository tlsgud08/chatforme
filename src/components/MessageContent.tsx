import { Component, memo, useEffect, useMemo, type ReactNode } from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkSpoiler from '@/lib/remarkSpoiler';
import remarkNoiseText from '@/lib/remarkNoiseText';
import remarkStageTag from '@/lib/remarkStageTag';
import { useQuery } from '@tanstack/react-query';
import { defaultNoiseTextConfig, isNoiseTextLength, noiseTextTagPrefix, splitNoiseCodeText } from '@/lib/noiseTextConfig';
import { fetchNoiseTextSettings, noiseTextSettingsQueryKey, noiseTextSettingsStaleTime } from '@/lib/noiseTextSettings';
import { applyNoiseTextRate } from '@/lib/noiseTextAnimation';
import NoiseText from './NoiseText';
import Spoiler from './Spoiler';
import MarkdownImage from './MarkdownImage';
import StatusCodeBlock from './StatusCodeBlock';
import { stripThemeDirectives } from '@/lib/themeDirectives';
import { stripSyncDateTags } from '@/lib/syncDate';
import { stripStageDirectives } from '@/lib/stageTags';
import type { Message } from '@/types/db';
import type { GenerationProgress } from '@/lib/generationProgress';
import GenerationStatus from './GenerationStatus';

const remarkPlugins = [remarkGfm, remarkSpoiler, remarkStageTag];
const streamingRemarkPlugins = [remarkGfm, [remarkSpoiler, { streaming: true }] as [typeof remarkSpoiler, { streaming: boolean }], remarkStageTag];
type CodeTextRenderer = (value: string) => ReactNode;
function codeRenderers(mutedTextClassName: string, renderText?: CodeTextRenderer): Components {
  return {
    code: ({ children }) => <code className="whitespace-pre-wrap break-words [overflow-wrap:anywhere] rounded bg-surface2 px-1 py-0.5 text-xs font-mono">{typeof children === 'string' && renderText ? renderText(children) : children}</code>,
    pre: ({ children }) => <StatusCodeBlock mutedTextClassName={mutedTextClassName} renderText={renderText}>{children}</StatusCodeBlock>,
  };
}

function renderNoiseCodeText(value: string, maxLength: number): ReactNode {
  const parts = splitNoiseCodeText(value, maxLength);
  if (parts.length === 1 && typeof parts[0] === 'string') return parts[0];
  return parts.map((part, index) => typeof part === 'number' ? <NoiseText key={index + ':' + part} length={part} /> : part);
}

function NoiseMessageMarkdown({ text, streaming, components, mutedTextClassName }: { text: string; streaming: boolean; components: Components; mutedTextClassName: string }) {
  const { data = defaultNoiseTextConfig } = useQuery({
    queryKey: noiseTextSettingsQueryKey, queryFn: fetchNoiseTextSettings, staleTime: noiseTextSettingsStaleTime,
  });
  useEffect(() => { applyNoiseTextRate(data.frames_per_second); }, [data.frames_per_second]);
  const plugins = useMemo(() => [
    ...(streaming ? streamingRemarkPlugins : remarkPlugins),
    [remarkNoiseText, { maxLength: data.max_length }] as [typeof remarkNoiseText, { maxLength: number }],
  ], [streaming, data.max_length]);
  const noiseComponents = useMemo(() => ({ ...components, ...codeRenderers(mutedTextClassName, value => renderNoiseCodeText(value, data.max_length)) }), [components, mutedTextClassName, data.max_length]);
  return <ReactMarkdown remarkPlugins={plugins} components={noiseComponents}>{text}</ReactMarkdown>;
}

type MarkdownBoundaryProps = { text: string; streaming: boolean; children: ReactNode };

class MarkdownBoundary extends Component<MarkdownBoundaryProps, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }

  componentDidUpdate(previous: MarkdownBoundaryProps) {
    if (this.state.failed && !this.props.streaming && (previous.streaming || previous.text !== this.props.text)) {
      this.setState({ failed: false });
    }
  }

  render() {
    if (!this.state.failed) return this.props.children;
    const text = <p className="whitespace-pre-wrap break-words">{this.props.text}</p>;
    return <>
      <p className="mb-1 text-xs text-slate-400">서식을 표시할 수 없어 원문을 보여드려요.</p>
      {this.props.text.includes('||') ? <Spoiler block>{text}</Spoiler> : text}
    </>;
  }
}

/** Memoize only the body; actions, variants and costs remain live in ChatPage. */
const MessageContent = memo(function MessageContent({ content, role, status, showImages, showStageTags = false, disableMutedEmphasis = false, generationProgress }: {
  content: string; role: Message['role']; status: Message['generation_status']; showImages: boolean;
  showStageTags?: boolean;
  disableMutedEmphasis?: boolean;
  generationProgress?: GenerationProgress;
}) {
  const mutedTextClassName = role === 'user' ? 'chat-user-muted-text' : 'chat-muted-text';
  // Keep renderer identities stable as tokens arrive, including image ancestors.
  // Recreating them remounts images and resets their loading/fallback state.
  const components = useMemo<Components>(() => ({
        span: ({ node, children }) => {
          const properties = node?.properties;
          const length = Number(properties?.dataNoiseText ?? properties?.['data-noise-text']);
          if (isNoiseTextLength(length)) return <NoiseText key={length} length={length} />;
          if (properties && ('dataSpoiler' in properties || 'data-spoiler' in properties)) return <Spoiler>{children}</Spoiler>;
          const stageTag = properties?.dataStageTag ?? properties?.['data-stage-tag'];
          if (typeof stageTag === 'string' && stageTag) {
            return <span className="stage-inline-tag" data-stage-tag={stageTag}>{children}</span>;
          }
          return <span>{children}</span>;
        },
        p: ({ children }) => <p className="mb-2 last:mb-0">{children}</p>,
        strong: ({ children }) => <strong className="font-bold">{children}</strong>,
        em: ({ children }) => disableMutedEmphasis ? <em className="not-italic">{children}</em> : <em className={mutedTextClassName}>{children}</em>,
        ul: ({ children }) => <ul className="mb-2 list-outside list-disc pl-5">{children}</ul>,
        ol: ({ children }) => <ol className="mb-2 list-outside list-decimal pl-5">{children}</ol>,
        li: ({ children }) => <li className="mb-0.5">{children}</li>,
        ...codeRenderers(mutedTextClassName),
        blockquote: ({ children }) => <blockquote className="mb-2 border-l-2 border-slate-500 pl-3 text-slate-300">{children}</blockquote>,
        h1: ({ children }) => <h1 className="mb-2 text-xl font-bold">{children}</h1>,
        h2: ({ children }) => <h2 className="mb-2 text-lg font-bold">{children}</h2>,
        h3: ({ children }) => <h3 className="mb-1 text-base font-semibold">{children}</h3>,
        hr: () => <hr className="my-2 border-slate-600" />,
        table: ({ children }) => <div className="mb-2 max-w-full overflow-x-hidden"><table className="w-full table-fixed border-collapse text-left text-xs">{children}</table></div>,
        th: ({ children }) => <th className="break-words border border-slate-500/60 bg-surface2 px-2 py-1.5 font-semibold [overflow-wrap:anywhere]">{children}</th>,
        td: ({ children }) => <td className="break-words border border-slate-500/60 px-2 py-1.5 align-top [overflow-wrap:anywhere]">{children}</td>,
        del: ({ children }) => <>~~{children}~~</>,
        img: ({ src, alt }) => showImages ? (
          <MarkdownImage src={src} alt={alt ?? ''} />
        ) : (
          <a
            href={typeof src === 'string' ? src : undefined}
            target="_blank"
            rel="noopener noreferrer"
            className="my-2 block w-fit max-w-full break-all text-slate-500 opacity-60 chat-image-link hover:text-slate-400"
          >
            {typeof src === 'string' ? src : (alt || '이미지')}
          </a>
        ),
        a: ({ href, children }) => (
          <a href={href} target="_blank" rel="noopener noreferrer" className="underline text-blue-300 hover:text-blue-200">{children}</a>
        ),
  }), [disableMutedEmphasis, mutedTextClassName, showImages]);
  const streaming = status === 'streaming';
  const baseVisible = role === 'assistant' ? stripSyncDateTags(stripThemeDirectives(content, streaming), streaming) : content;
  const visibleContent = role === 'assistant' && !showStageTags ? stripStageDirectives(baseVisible, streaming) : baseVisible;
  const hasNoiseText = visibleContent.includes(noiseTextTagPrefix);
  if (generationProgress && !visibleContent.trim()) return <GenerationStatus progress={generationProgress} />;
  return (<div className="chat-message-content">
    <MarkdownBoundary text={visibleContent} streaming={streaming}>
      {hasNoiseText ? <NoiseMessageMarkdown text={visibleContent} streaming={streaming} components={components} mutedTextClassName={mutedTextClassName} /> :
        <ReactMarkdown remarkPlugins={streaming ? streamingRemarkPlugins : remarkPlugins} components={components}>
          {visibleContent || (streaming ? '다른 창에서 응답을 생성하고 있습니다…' : status === 'interrupted' ? '응답이 중단되었습니다.' : '')}
        </ReactMarkdown>}
    </MarkdownBoundary>
    {generationProgress && <GenerationStatus progress={generationProgress} savingOnly />}
  </div>);
});

export default MessageContent;
