import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * AGENTS.md and what CLAUDE.md imports load into every agent session, so they stay small
 * and point to the area guides, which are read only when they are needed.
 */
const ALWAYS_LOADED_MAX_BYTES = 16 * 1024;

const read = (path: string) => readFileSync(path, 'utf8');

/** A guide past this has started collecting history again. */
const GUIDE_MAX_BYTES = 8 * 1024;

describe('the agent docs', () => {
  it('keeps AGENTS.md small enough to load everywhere', () => {
    expect(Buffer.byteLength(read('AGENTS.md'))).toBeLessThanOrEqual(ALWAYS_LOADED_MAX_BYTES);
  });

  it('imports nothing but AGENTS.md into CLAUDE.md, and nothing into AGENTS.md', () => {
    // An import is an @path outside code: `@/` in backticks is the alias.
    const imports = (path: string) =>
      read(path)
        .replace(/`[^`]*`/g, '')
        .match(/(?<=^|\s)@\S+/g);
    expect(imports('CLAUDE.md')).toEqual(['@AGENTS.md']);
    expect(imports('AGENTS.md')).toBeNull();
  });

  it('lists every area guide in AGENTS.md, and none that is missing', () => {
    const listed = [...read('AGENTS.md').matchAll(/\]\(docs\/agents\/([\w-]+\.md)\)/g)].map(
      (match) => match[1],
    );
    expect(listed.toSorted()).toEqual(readdirSync('docs/agents').toSorted());
  });

  it.each(readdirSync('docs/agents'))('keeps %s to the rules, not their history', (guide) => {
    expect(Buffer.byteLength(read(`docs/agents/${guide}`))).toBeLessThanOrEqual(GUIDE_MAX_BYTES);
  });
});
