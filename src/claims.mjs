const segmenter = new Intl.Segmenter('en', { granularity: 'sentence' });
const scopeWords = /\b(if|unless|when|whenever|only|except|without|neither|either|nor|although|provided|or|both|excluding|excludes)\b/i;
const negative = /\b(?:not|cannot|never|no)\b|\b\w+n['’]t\b/i;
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

const marker = /^\s*(?:[-*•]\s+|\d+[.)]\s+)?/u;
const restricted = /^(?:only\s+)?(?:if|when|unless|for|provided|except|excluding|subject to|with|without)\b/i;
const exception = /^(?:(?:this|that|it|the offer|the policy) (?:excludes|does not (?:include|apply to))|exceptions?|except for|excluding|this applies only to|this is limited to)\b/i;
const warning = /\b(?:incorrect|wrong|false|invalid|misleading|prohibited|outdated|myths?|do not (?:say|promise)|bad examples?)\b/i;

function headingFor(line, start) {
  const label = line.replace(/^#+\s*|\*\*/g, '').replace(/:$/, '').trim();
  const context = { text: line, start, end: start + line.length };
  if (warning.test(label)) return { context, excluded: true };
  if (/^(?:for )?.+ only$/i.test(label)) return { context, scope: 'only for ' + label.replace(/^for | only$/gi, '') };
  if (restricted.test(label)) return { context, scope: label };
  if (/\b(?:members?|customers?|subscribers?|residents?|users?|guests?|orders?|purchases?|plans?)\b/i.test(label)) return { context, scope: 'for ' + label };
  return { context };
}

// Preserve a contiguous quote for wrapped conditions and follow-up exceptions.
// A heading may cover multiple bullets, so keep its original span separately.
function passages(text) {
  let heading;
  const parts = [];
  for (const line of text.matchAll(/[^\r\n;]+/gu)) {
    const value = line[0].trim();
    if (!value) continue;
    const offset = line.index + line[0].indexOf(value);
    if (/^(?:#{1,6}\s+)|:(?:\*\*)?$/.test(value) || (/^(?:for )?[\w -]+ only$/i.test(value) && !independent.test(value))) {
      heading = headingFor(value, offset);
      continue;
    }
    for (const segment of segmenter.segment(value)) {
      const raw = segment.segment.trimEnd();
      const start = offset + segment.index;
      const end = start + raw.length;
      const previous = parts.at(-1);
      const continuation = raw.slice(raw.match(marker)[0].length);
      if (previous && previous.heading === heading && (exception.test(continuation)
        || (!/[.!?]$/.test(previous.raw) && (restricted.test(raw) || /^(?:within|above|below|over|under|at least|at most)\b/i.test(raw)))
        || (/^(?:if|when|unless|provided)\b/i.test(previous.raw) && /,$/.test(previous.raw)))) {
        previous.raw = text.slice(previous.start, end);
        previous.qualified = true;
      } else parts.push({ raw, start, heading });
    }
  }
  return parts;
}

/** Preserve original UTF-16 offsets when reconstructing a subject or scope. */
export function splitClaims(text) {
  validateText(text, 'text');
  const claims = [];
  for (const { raw, start: base, heading, qualified } of passages(text)) {
    function add(fragment, offset, subject) {
      const leading = fragment.match(marker)[0].length;
      const quote = fragment.slice(leading).trimEnd();
      if (!/[\p{L}\p{N}]/u.test(quote) || /^\d+[.)]$/u.test(quote)) return;
      const start = offset + leading;
      const claim = { text: quote, start, end: start + quote.length };
      let meaning = subject ? subject + ' ' + quote : quote;
      if (heading) claim.context = heading.context;
      if (heading?.excluded) claim.excluded = true;
      if (heading?.scope) {
        meaning = meaning.replace(/[.!?]$/, '') + ' ' + heading.scope;
        claim.scoped = true;
      }
      if (meaning !== quote) claim.interpretedText = meaning;
      claims.push(claim);
    }

    let cursor = 0, subject = '', inherited = '';
    if (!qualified && !scopeWords.test(raw) && !isQuestion(raw)) {
      const root = raw.slice(raw.match(marker)[0].length).match(independent);
      if (root) subject = root[1].trim();
      for (const join of raw.matchAll(/,?\s+(?:and|but)\s+/gi)) {
        const right = raw.slice(join.index + join[0].length);
        const explicit = right.match(independent);
        // Permit a new explicit subject after "but" even if the first
        // assertion was negative. Never project a negation onto a shared verb.
        if (negative.test(raw) && !(explicit && /\bbut\b/i.test(join[0]))) continue;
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
  if (!claims.length) throw new TypeError('Text contains no claims after splitting.');
  return claims;
}
