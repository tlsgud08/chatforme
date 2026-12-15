import { Fragment, isValidElement, type ReactNode } from 'react';

interface MarkdownCodeBlockProps {
  children: ReactNode;
  mutedTextClassName?: string;
  renderText?: (value: string) => ReactNode;
}

const CODE_EMPHASIS_PATTERN = /(\*\*([^*\n]+)\*\*|\*([^*\n]+)\*)/g;

/** Apply the chat's bold/faded emphasis without treating the rest of a code block as Markdown. */
function formatCodeEmphasis(value: ReactNode, mutedTextClassName: string, renderText: (value: string) => ReactNode): ReactNode {
  if (typeof value !== 'string') return value;

  const parts: ReactNode[] = [];
  let cursor = 0;

  for (const match of value.matchAll(CODE_EMPHASIS_PATTERN)) {
    const index = match.index;
    if (index > cursor) parts.push(renderText(value.slice(cursor, index)));

    parts.push(match[2]
      ? <strong key={index} className="font-bold">{renderText(match[2])}</strong>
      : <em key={index} className={mutedTextClassName}>{renderText(match[3])}</em>);
    cursor = index + match[0].length;
  }

  if (cursor < value.length) parts.push(renderText(value.slice(cursor)));
  return parts.length ? parts.map((part, index) => <Fragment key={index}>{part}</Fragment>) : renderText(value);
}

/** Keep fenced-code surfaces fixed while emphasis follows chat secondary text settings. */
export default function MarkdownCodeBlock({ children, mutedTextClassName = 'chat-muted-text', renderText = value => value }: MarkdownCodeBlockProps) {
  const codeElement = isValidElement<{ className?: string; children?: ReactNode }>(children)
    ? children
    : null;
  const language = codeElement?.props.className?.match(/(?:^|\s)language-([^\s]+)/)?.[1];
  const title = language?.trim() || 'INFO';
  const content = codeElement?.props.children ?? children;

  return (
    <div className="mb-3 max-w-full min-w-0 overflow-hidden rounded-2xl bg-[#232220] text-[#dedde7]">
      <div className="bg-[#45443f] px-5 py-[18px] text-[15px] font-semibold leading-5 text-[#858583]">
        {title}
      </div>
      <pre className="legacy-status-body m-0 max-w-full min-w-0 overflow-x-hidden whitespace-pre-wrap break-words bg-[#232220] px-5 py-5 font-sans text-[15px] font-normal leading-[1.7] text-[#dedde7] [overflow-wrap:anywhere] [word-break:break-word]">
        <code className="block max-w-full whitespace-pre-wrap break-words [font-family:inherit] [overflow-wrap:anywhere] [word-break:break-word]">
          {formatCodeEmphasis(content, mutedTextClassName, renderText)}
        </code>
      </pre>
    </div>
  );
}
