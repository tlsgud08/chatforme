import type { Root as MarkdownRoot } from 'mdast';
import type { ElementContent, Root as HtmlRoot, RootContent } from 'hast';
import { defaultSchema } from 'rehype-sanitize';

// Markdown treats 4-space-indented HTML as literal code, often after a blank
// line inside an HTML container. Restore HTML fragments in work introductions.
// Deliberately fenced code (including HTML examples) remains literal.
export function remarkIntroductionHtml() {
  return (tree: MarkdownRoot, file: { value: unknown }) => {
    const source = String(file.value);
    tree.children = tree.children.map(node => {
      if (node.type !== 'code' || node.lang || !node.position) return node;
      const start = node.position.start.offset;
      if (start === undefined || !/^(?: {4}|\t)/.test(source.slice(start))) return node;
      if (!/^\s*(?:<!--|<!doctype\s|<\/?[a-z][\w-]*(?=[\s/>]))/i.test(node.value)) return node;
      return { type: 'html', value: node.value, position: node.position };
    });
  };
}

// Only presentation properties are accepted. No positioning, z-index,
// arbitrary CSS variables, external resource functions or CSS rules.
const safeProperties = new Set((
  'color background background-color background-image background-size background-position background-repeat ' +
  'font font-family font-size font-style font-weight font-variant line-height letter-spacing word-spacing ' +
  'text-align text-decoration text-decoration-color text-decoration-line text-decoration-style text-transform text-indent text-shadow ' +
  'white-space word-break overflow-wrap vertical-align ' +
  'margin margin-top margin-right margin-bottom margin-left padding padding-top padding-right padding-bottom padding-left ' +
  'border border-top border-right border-bottom border-left border-color border-style border-width ' +
  'border-top-color border-right-color border-bottom-color border-left-color border-top-style border-right-style border-bottom-style border-left-style ' +
  'border-top-width border-right-width border-bottom-width border-left-width border-radius border-top-left-radius border-top-right-radius border-bottom-left-radius border-bottom-right-radius ' +
  'box-shadow box-sizing width max-width min-width height max-height min-height aspect-ratio ' +
  'display flex flex-direction flex-wrap flex-grow flex-shrink flex-basis align-items justify-content align-self align-content gap row-gap column-gap ' +
  'grid-template-columns grid-template-rows grid-column grid-row object-fit object-position opacity border-collapse border-spacing list-style-type ' +
  'transition transform transform-origin cursor overflow overflow-x overflow-y position visibility background-clip -webkit-background-clip -webkit-text-fill-color'
).split(/\s+/));
const safeFunctions = new Set('rgb rgba hsl hsla hwb lab lch oklab oklch color color-mix linear-gradient radial-gradient conic-gradient repeating-linear-gradient repeating-radial-gradient repeating-conic-gradient calc min max clamp repeat minmax fit-content var translate translatex translatey scale scalex scaley rotate'.split(' '));

function splitTopLevel(value: string, separator: string) {
  const parts: string[] = [];
  let depth = 0;
  let quote = '';
  let start = 0;
  for (let i = 0; i < value.length; i++) {
    const char = value[i];
    if (quote) {
      if (char === quote && value[i - 1] !== '\\') quote = '';
    } else if (char === '"' || char === "'") quote = char;
    else if (char === '(' || char === '[') depth++;
    else if (char === ')' || char === ']') depth = Math.max(0, depth - 1);
    else if (char === separator && depth === 0) {
      parts.push(value.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(value.slice(start));
  return parts;
}

function safeStyle(value: string) {
  const declarations: string[] = [];
  for (const declaration of splitTopLevel(value, ';')) {
    const colon = declaration.indexOf(':');
    if (colon < 0) continue;
    const property = declaration.slice(0, colon).trim().toLowerCase();
    const raw = declaration.slice(colon + 1).trim();
    const important = /\s*!important\s*$/i.test(raw);
    const v = raw.replace(/\s*!important\s*$/i, '').trim();
    if (!v || /[\\{}]|\/\*|[\u0000-\u001f]/.test(v)) continue;
    if (!property.startsWith('--') && !safeProperties.has(property)) continue;
    if (property.startsWith('--') && !/^--[a-z][\w-]*$/i.test(property)) continue;
    if ([...v.matchAll(/([a-z][\w-]*)\s*\(/gi)].some(match => !safeFunctions.has(match[1].toLowerCase()))) continue;
    if (/^(?:margin|padding)/.test(property) && /-\d/.test(v)) continue;
    if (property === 'position' && !/^(?:static|relative)$/i.test(v)) continue;
    declarations.push(`${property}: ${v}${important ? ' !important' : ''}`);
  }
  return declarations.join('; ');
}

function hash(value: string) {
  let result = 2166136261;
  for (let i = 0; i < value.length; i++) {
    result ^= value.charCodeAt(i);
    result = Math.imul(result, 16777619);
  }
  return (result >>> 0).toString(36);
}

function scopedSelector(selector: string, scope: string) {
  const trimmed = selector.trim();
  if (!trimmed || /[\\{};]/.test(trimmed)) return '';
  if (/^(?::root|html|body)$/i.test(trimmed)) return `.${scope}`;
  if (/^(?:html|body)(?:\b|[.#[:])/i.test(trimmed)) return '';
  const renamed = trimmed
    .replace(/\.(-?[_a-zA-Z][\w-]*)/g, `.${scope}-$1`)
    .replace(/#(-?[_a-zA-Z][\w-]*)/g, `#${scope}-$1`);
  return `.${scope} ${renamed}`;
}

function scopedCss(css: string, scope: string): string {
  const source = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const rules: string[] = [];
  let index = 0;
  while (index < source.length) {
    const open = source.indexOf('{', index);
    if (open < 0) break;
    const prelude = source.slice(index, open).trim();
    let depth = 1;
    let cursor = open + 1;
    while (cursor < source.length && depth > 0) {
      if (source[cursor] === '{') depth++;
      else if (source[cursor] === '}') depth--;
      cursor++;
    }
    if (depth !== 0) break;
    const body = source.slice(open + 1, cursor - 1);
    index = cursor;
    if (/^@(media|supports)\b/i.test(prelude)) {
      if (/[\\;]|url\s*\(/i.test(prelude)) continue;
      const inner = scopedCss(body, scope);
      if (inner) rules.push(`${prelude} { ${inner} }`);
      continue;
    }
    if (prelude.startsWith('@')) continue;
    const selectors = splitTopLevel(prelude, ',').map(selector => scopedSelector(selector, scope)).filter(Boolean);
    const declarations = safeStyle(body);
    if (selectors.length && declarations) rules.push(`${selectors.join(', ')} { ${declarations} }`);
  }
  return rules.join('\n');
}

export const introductionSchema = {
  ...defaultSchema,
  tagNames: [...(defaultSchema.tagNames ?? []), 'article', 'header', 'footer', 'figure', 'figcaption', 'small', 'mark', 'caption', 'colgroup', 'col', 'center', 'style'],
  attributes: {
    ...defaultSchema.attributes,
    '*': [...(defaultSchema.attributes?.['*'] ?? []), 'style', 'className', 'id'],
  },
};

// Run after the HTML sanitizer, before React receives the resulting nodes.
// Author <style> rules are kept, but every selector, class and id is renamed
// into a content-derived scope so an introduction cannot restyle the app.
export function rehypeIntroductionStyles() {
  return (tree: HtmlRoot) => {
    const styleTexts: string[] = [];
    function collect(node: RootContent) {
      if (node.type !== 'element') return;
      if (node.tagName === 'style') {
        styleTexts.push(node.children.map(child => child.type === 'text' ? child.value : '').join(''));
      }
      node.children.forEach(collect);
    }
    tree.children.forEach(collect);
    const scope = `inuchat-introduction-${hash(styleTexts.join('\n'))}`;

    function visit(node: RootContent): RootContent | null {
      if (node.type !== 'element') return node;
      if (node.tagName === 'style') return null;
      if (typeof node.properties.style === 'string') {
        const style = safeStyle(node.properties.style);
        if (style) node.properties.style = style;
        else delete node.properties.style;
      }
      const className = node.properties.className;
      const classes = Array.isArray(className) ? className : typeof className === 'string' ? className.split(/\s+/) : [];
      if (classes.length) {
        node.properties.className = classes.filter(Boolean).map(name => `${scope}-${String(name)}`);
      }
      if (typeof node.properties.id === 'string' && node.properties.id) {
        node.properties.id = `${scope}-${node.properties.id}`;
      }
      node.children = node.children.map(visit).filter((child): child is ElementContent => child !== null && child.type !== 'doctype');
      return node;
    }

    const children = tree.children.map(visit).filter((child): child is ElementContent => child !== null && child.type !== 'doctype');
    const css = styleTexts.map(text => scopedCss(text, scope)).filter(Boolean).join('\n');
    tree.children = [{
      type: 'element',
      tagName: 'div',
      properties: { className: [scope] },
      children: [
        ...(css ? [{ type: 'element' as const, tagName: 'style', properties: {}, children: [{ type: 'text' as const, value: css }] }] : []),
        ...children,
      ],
    }];
  };
}
