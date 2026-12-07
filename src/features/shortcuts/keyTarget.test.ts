import { describe, expect, it } from 'vitest';
import { focusKindOfTarget } from './keyTarget';

function element(html: string): Element {
  const holder = document.createElement('div');
  holder.innerHTML = html;
  return holder.firstElementChild!;
}

describe('focusKindOfTarget', () => {
  it.each([
    ['<input />', 'typing'],
    ['<input type="number" />', 'typing'],
    ['<textarea></textarea>', 'typing'],
    ['<select></select>', 'typing'],
    ['<input type="range" />', 'slider'],
    ['<input type="radio" />', 'choice'],
    ['<button role="menuitem"></button>', 'choice'],
    ['<button></button>', 'other'],
    ['<input type="checkbox" />', 'other'],
    ['<p></p>', 'other'],
  ])('reads %s as %s', (html, kind) => {
    expect(focusKindOfTarget(element(html))).toBe(kind);
  });

  it('takes a key aimed at nothing, or at something that is no element, as aimed at no field', () => {
    expect(focusKindOfTarget(null)).toBe('other');
    expect(focusKindOfTarget(window)).toBe('other');
    expect(focusKindOfTarget(document)).toBe('other');
  });
});
