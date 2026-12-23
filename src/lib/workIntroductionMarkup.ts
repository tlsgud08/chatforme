import type { Root as MarkdownRoot } from 'mdast';
import type { Root as HtmlRoot, RootContent } from 'hast';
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
  'grid-template-columns grid-template-rows grid-column grid-row object-fit object-position opacity border-collapse border-spacing list-style-type'
).split(/\s+/));
const safeFunctions = new Set('rgb rgba hsl hsla hwb lab lch oklab oklch color color-mix linear-gradient radial-gradient conic-gradient repeating-linear-gradient repeating-radial-gradient repeating-conic-gradient calc min max clamp repeat minmax fit-content'.split(' '));

function safeStyle(value: string) {
  // Parse on a detached element. The declaration never becomes part of the
  // rendered DOM until individual properties and values have been checked.
  const parsed = document.createElement('span').style;
  parsed.cssText = value;
  const clean = document.createElement('span').style;
  for (const property of Array.from(parsed)) {
    if (!safeProperties.has(property)) continue;
    const v = parsed.getPropertyValue(property);
    if (/[\\\\{};]|\/\*|[\u0000-\u001f]/.test(v)) continue;
    if ([...v.matchAll(/([a-z][\w-]*)\s*\(/gi)].some(match => !safeFunctions.has(match[1].toLowerCase()))) continue;
    if (/^(?:margin|padding)/.test(property) && /-\d/.test(v)) continue;
    clean.setProperty(property, v);
  }
  return clean.cssText;
}

export const introductionSchema = {
  ...defaultSchema,
  tagNames: [...(defaultSchema.tagNames ?? []), 'article', 'header', 'footer', 'figure', 'figcaption', 'small', 'mark', 'caption', 'colgroup', 'col', 'center'],
  strip: [...(defaultSchema.strip ?? []), 'style'],
  attributes: {
    ...defaultSchema.attributes,
    '*': [...(defaultSchema.attributes?.['*'] ?? []), 'style'],
  },
};

// Run after the HTML sanitizer, before React receives the resulting nodes.
export function rehypeIntroductionStyles() {
  return (tree: HtmlRoot) => {
    function visit(node: RootContent) {
      if (node.type !== 'element') return;
      if (typeof node.properties.style === 'string') {
        const style = safeStyle(node.properties.style);
        if (style) node.properties.style = style;
        else delete node.properties.style;
      }
      node.children.forEach(visit);
    }
    tree.children.forEach(visit);
  };
}
