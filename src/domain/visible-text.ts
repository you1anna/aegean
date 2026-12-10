/**
 * Characters that can hide, move or reorder text on a terminal or a page: the C0 and C1 controls, the line and
 * paragraph separators, and the bidirectional formatting characters and marks. This module is their one owner.
 */
const UNSAFE = '\\u0000-\\u001f\\u007f-\\u009f\\u061c\\u200e\\u200f\\u2028\\u2029\\u202a-\\u202e\\u2066-\\u2069';
export const UNSAFE_CHARACTER = new RegExp(`[${UNSAFE}]`);
/** A new global expression for each call, so that no caller shares the lastIndex state. */
export const unsafeCharacters = (): RegExp => new RegExp(`[${UNSAFE}]`, 'g');

export const codePoint = (character: string): string => `U+${character.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}`;

/**
 * Shows each unsafe character as a visible marker, such as ⟨U+202E⟩. Line feeds and tabs stay.
 * A CRLF line end becomes a line feed, because it hides no text.
 */
export function markUnsafe(text: string): string {
  return text.replace(/\r\n/g, '\n').replace(unsafeCharacters(), character => character === '\n' || character === '\t' ? character : `⟨${codePoint(character)}⟩`);
}
