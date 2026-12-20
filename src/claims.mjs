const segmenter = new Intl.Segmenter('en', { granularity: 'sentence' });
const scopeWords = /\b(if|unless|when|whenever|only|except|without|neither|either|nor|although|provided|not|cannot|never|or|both)\b|\b\w+n['’]t\b/i;
const predicate = '(?:is|are|was|were|can|cannot|may|might|must|will|should|has|have|costs?|takes?|includes?|receives?|pays?|offers?|provides?|requires?|lasts?|expires?|accepts?|processes?)';
const independent = new RegExp(`^((?:[\\p{L}\\p{N}'-]+\\s+){1,6}?)(${predicate})\\b`, 'iu');
const sharedPredicate = new RegExp(`^(${predicate})\\b`, 'i');
const modal = /\b(can|cannot|may|might|must|will|should)\b/i;

export function validateText(value, name) {
  if (typeof value !== 'string' || !/[\p{L}\p{N}]/u.test(value)) {
    throw new TypeError(`${name} must be a non-empty text string containing letters or numbers.`);
  }
}

export const isQuestion = text => /[?？]["'”’)]*$/u.test(text.trim());

/** Original text and UTF-16 offsets are preserved even if an omitted subject is reconstructed. */
export function splitClaims(text) {
  validateText(text, 'text');
  const claims = [];
  function add(raw, base, subject = '') {
    const leading = raw.match(/^\s*(?:[-*•]\s+|\d+[.)]\s+)?/u)[0].length;
    const trimmed = raw.slice(leading).trimEnd();
    if (!/[\p{L}\p{N}]/u.test(trimmed) || /^\d+[.)]$/u.test(trimmed)) return;
    const start = base + leading;
    claims.push({ text: trimmed, start, end: start + trimmed.length,
      ...(subject ? { interpretedText: `${subject} ${trimmed}` } : {}) });
  }
  for (const line of text.matchAll(/[^\r\n;]+/gu)) {
    for (const sentence of segmenter.segment(line[0])) {
      const raw = sentence.segment;
      const base = line.index + sentence.index;
      let cursor = 0, subject = '', inherited = '';
      // Never detach a conditional, alternative, negative scope or question.
      if (!scopeWords.test(raw) && !isQuestion(raw)) {
        const root = raw.trimStart().replace(/^[-*•]\s+|^\d+[.)]\s+/, '').match(independent);
        if (root) subject = root[1].trim();
        for (const join of raw.matchAll(/,?\s+(?:and|but)\s+/gi)) {
          const right = raw.slice(join.index + join[0].length);
          const explicit = right.match(independent);
          // A shared subject is reconstructed only with a finite predicate.
          // A preceding modal could govern both verbs, so keep it intact.
          const shared = !explicit && subject && sharedPredicate.test(right)
            && !modal.test(raw.slice(cursor, join.index));
          if (!explicit && !shared) continue;
          add(raw.slice(cursor, join.index), base + cursor, inherited);
          cursor = join.index + join[0].length;
          inherited = shared ? subject : '';
          if (explicit) subject = explicit[1].trim();
        }
      }
      add(raw.slice(cursor), base + cursor, inherited);
    }
  }
  if (claims.length === 0) throw new TypeError('Text contains no claims after splitting.');
  return claims;
}
