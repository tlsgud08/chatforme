import type { Root, RootContent } from 'mdast';
import { hasStageDirectives, splitStageDirectiveSegments } from './stageTags';

declare module 'mdast' {
  interface RootContentMap {
    stageTag: PhrasingContentMap['stageTag'];
  }
  interface PhrasingContentMap {
    stageTag: {
      type: 'stageTag';
      children: PhrasingContent[];
      data: { hName: 'span'; hProperties: { 'data-stage-tag': string } };
    };
  }
}

function transformStageTags(node: Root | RootContent): void {
  if (!('children' in node) || !Array.isArray(node.children)) return;
  const children = node.children as RootContent[];
  for (let i = 0; i < children.length; i++) {
    const child = children[i];
    if (child.type === 'text') {
      if (!hasStageDirectives(child.value)) continue;
      const segments = splitStageDirectiveSegments(child.value);
      const replacements: RootContent[] = segments.map(segment =>
        segment.type === 'tag'
          ? {
              type: 'stageTag',
              children: [{ type: 'text', value: segment.raw }],
              data: {
                hName: 'span',
                hProperties: { 'data-stage-tag': segment.kind ?? 'fx' },
              },
            }
          : { type: 'text', value: segment.raw },
      );
      children.splice(i, 1, ...replacements);
      i += replacements.length - 1;
    } else if (child.type !== 'code' && child.type !== 'inlineCode') {
      transformStageTags(child);
    }
  }
}

/** Highlight Stage Mode directives ({{bg::...}}, {{char::...}}, etc.) as amber badges in Standard chat view. */
export default function remarkStageTag() {
  return (tree: Root) => transformStageTags(tree);
}
