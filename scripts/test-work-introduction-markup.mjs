import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

const source = readFileSync(new URL('../src/lib/workIntroductionMarkup.ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source.replace("import { defaultSchema } from 'rehype-sanitize';", 'const defaultSchema = { tagNames: [], attributes: {} };'), {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText;
const { rehypeIntroductionStyles, introductionSchema } = await import(
  'data:text/javascript;base64,' + Buffer.from(compiled).toString('base64')
);

assert.ok(introductionSchema.tagNames.includes('style'));
assert.ok(introductionSchema.attributes['*'].includes('className'));

const tree = {
  type: 'root',
  children: [
    {
      type: 'element', tagName: 'style', properties: {}, children: [{
        type: 'text',
        value: `
          :root { --neon-pink: #ff4ecd; }
          .guide-container { max-width: 1200px; color: var(--neon-pink); position: relative; }
          .faction-card:hover { transform: translateY(-3px); transition: transform .2s; }
          body { color: #e4e7eb; padding: 30px 15px; }
          .header h1 { background: linear-gradient(135deg, #00f0ff, #ff2a85); -webkit-background-clip: text; -webkit-text-fill-color: transparent; }
          .bad { position: fixed; background-image: url(https://example.com/x.png); color: red; }
          body { color: blue; }
          @media (max-width: 600px) { .guide-container { padding: 16px; } }
        `,
      }],
    },
    {
      type: 'element', tagName: 'div',
      properties: { className: ['guide-container'], id: 'top', style: 'color: red; position: fixed' },
      children: [{ type: 'text', value: '소개' }],
    },
  ],
};

rehypeIntroductionStyles()(tree);
const wrapper = tree.children[0];
assert.equal(wrapper.tagName, 'div');
const scope = wrapper.properties.className[0];
assert.match(scope, /^inuchat-introduction-/);
const css = wrapper.children[0].children[0].value;
assert.match(css, new RegExp(`\\.${scope} \\{ --neon-pink: #ff4ecd \\}`));
assert.match(css, new RegExp(`\\.${scope} \\.${scope}-guide-container \\{[^}]*color: var\\(--neon-pink\\)`));
assert.match(css, /:hover \{ transform: translateY\(-3px\); transition: transform \.2s \}/);
assert.match(css, /@media \(max-width: 600px\)/);
assert.match(css, new RegExp(`\\.${scope} \\{ color: #e4e7eb; padding: 30px 15px \\}`));
assert.match(css, /-webkit-background-clip: text; -webkit-text-fill-color: transparent/);
assert.doesNotMatch(css, /position: fixed|url\(|body \{/);
const content = wrapper.children[1];
assert.deepEqual(content.properties.className, [`${scope}-guide-container`]);
assert.equal(content.properties.id, `${scope}-top`);
assert.equal(content.properties.style, 'color: red');
console.log('Work introduction markup: scoped style rules, variables, hover, media queries and unsafe CSS filtering passed');
