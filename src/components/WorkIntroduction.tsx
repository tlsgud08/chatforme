import Markdown from 'react-markdown';
import rehypeRaw from 'rehype-raw';
import rehypeSanitize from 'rehype-sanitize';
import { remarkIntroductionHtml, introductionSchema, rehypeIntroductionStyles } from '@/lib/workIntroductionMarkup';
import MarkdownImage from '@/components/MarkdownImage';
import { createPortal } from 'react-dom';
import { useLayoutEffect, useState, type ReactNode } from 'react';

export function WorkActions({children}:{children:ReactNode}) {
  const [host, setHost] = useState<Element | null>(null);
  useLayoutEffect(() => { setHost(document.querySelector('.interface-content')); }, []);
  return host && createPortal(<div className="v2-actions">{children}</div>,host);
}

export default function WorkIntroduction({text}:{text:string}) {
  return <section className="v2-description">
    <h2>작품 소개</h2>
    <Markdown remarkPlugins={[remarkIntroductionHtml]} rehypePlugins={[rehypeRaw,[rehypeSanitize,introductionSchema],rehypeIntroductionStyles]} components={{
      img: ({node: _node, ...props}) => <MarkdownImage {...props} className="" referrerPolicy="no-referrer" />,
    }}>{text}</Markdown>
  </section>;
}
