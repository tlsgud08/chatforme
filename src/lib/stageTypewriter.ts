// Markdown-aware typewriter slicer for Stage Mode dialogue/narration.
// Counts visible code points only and closes any open inline emphasis markers
// so *narration* or **bold** text never flickers mid-reveal.

export const STAGE_TYPEWRITER_CHAR_MS = 26;

const INLINE_TOKENS = ['**', '__', '~~', '||', '*', '_', '`'] as const;

type OpenToken = {
  token: string;
  outStart: number;
  charsInside: number;
};

function matchInlineToken(text: string, index: number): string | null {
  for (const token of INLINE_TOKENS) {
    if (text.startsWith(token, index)) return token;
  }
  return null;
}

export function sliceMarkdownForTypewriter(
  markdown: string,
  visibleChars: number,
): { text: string; totalChars: number } {
  if (!markdown) return { text: '', totalChars: 0 };

  const limit = Math.max(0, Math.floor(visibleChars));
  const stack: OpenToken[] = [];
  let closedStack: OpenToken[] = [];
  let out = '';
  let totalChars = 0;
  let reached = limit === 0;
  let i = 0;

  while (i < markdown.length) {
    // Handle escaped characters like \*
    if (markdown[i] === '\\' && i + 1 < markdown.length) {
      const nextCp = markdown.codePointAt(i + 1)!;
      const nextChar = String.fromCodePoint(nextCp);
      totalChars += 1;
      if (!reached) {
        out += '\\' + nextChar;
        for (const item of stack) item.charsInside += 1;
        if (totalChars >= limit) {
          reached = true;
          closedStack = stack.map(item => ({ ...item }));
        }
      }
      i += 1 + nextChar.length;
      continue;
    }

    const token = matchInlineToken(markdown, i);
    if (token) {
      const topIdx = stack.length > 0 && stack[stack.length - 1].token === token ? stack.length - 1 : -1;
      if (topIdx >= 0) {
        if (!reached) out += token;
        stack.pop();
        i += token.length;
        continue;
      }
      const hasCloser = markdown.indexOf(token, i + token.length) !== -1;
      if (hasCloser) {
        stack.push({ token, outStart: out.length, charsInside: 0 });
        if (!reached) out += token;
        i += token.length;
        continue;
      }
    }

    const cp = markdown.codePointAt(i)!;
    const ch = String.fromCodePoint(cp);
    totalChars += 1;
    if (!reached) {
      out += ch;
      for (const item of stack) item.charsInside += 1;
      if (totalChars >= limit) {
        reached = true;
        closedStack = stack.map(item => ({ ...item }));
      }
    }
    i += ch.length;
  }

  if (limit >= totalChars) {
    return { text: markdown, totalChars };
  }
  if (limit === 0) {
    return { text: '', totalChars };
  }

  // Close open inline tokens in reverse order.
  // CommonMark forbids whitespace immediately before a closing delimiter (e.g. `*word *`),
  // so place the closing token before any trailing whitespace to prevent emphasis flicker.
  let closed = out;
  for (let s = closedStack.length - 1; s >= 0; s -= 1) {
    const item = closedStack[s];
    const inner = closed.slice(item.outStart + item.token.length);
    if (item.charsInside === 0 || inner.trim().length === 0) {
      closed = closed.slice(0, item.outStart) + inner;
    } else {
      const trailingMatch = /(\s+)$/.exec(closed);
      if (trailingMatch) {
        const ws = trailingMatch[1];
        closed = closed.slice(0, closed.length - ws.length) + item.token + ws;
      } else {
        closed += item.token;
      }
    }
  }

  return { text: closed, totalChars };
}
