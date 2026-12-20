/**
 * A deliberately conservative baseline, not a semantic entailment model.
 * Only a complete normalized match is accepted as supported. Word overlap is
 * used to retrieve related evidence, never to prove a claim.
 */
const segmenter = new Intl.Segmenter('en', { granularity: 'sentence' });
const stopWords = new Set(
  'a an the is are was were be been being do does did can will would should may might must to of for in on at by with and or but it this that you your we our they their'.split(' '),
);
const scopeWords = /\b(if|unless|when|whenever|only|except|without|neither|either|nor|although|provided|not)\b/i;
const clauseStart = /^(?:(?:you|we|they|customers?|members?|orders?|refunds?|returns?|shipping|delivery|support|payments?|warranties|items?)\s+(?:\w+\s+){0,2}(?:is|are|can|cannot|must|will|has|have|costs?|takes?|includes?|receives?|pays?|offers?)\b|(?:the|a|an)\s+\w+\s+(?:is|are|can|cannot|must|will|has|have)\b)/i;

function validateText(value, name) {
  if (typeof value !== 'string' || !/[\p{L}\p{N}]/u.test(value)) {
    throw new TypeError(`${name} must be a non-empty text string containing letters or numbers.`);
  }
}

function tokens(text) {
  // Preserve quantities, negation, modals, units and word order. No stemming or
  // broad synonym substitution: these can silently change a policy's meaning.
  return text.normalize('NFKC').toLowerCase()
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/\bcannot\b|\bcan't\b/g, 'can not')
    .replace(/\bwon't\b/g, 'will not')
    .replace(/\b(is|are|was|were|do|does|did|has|have|had|must|should|would|could)n'?t\b/g, '$1 not')
    .match(/[\p{L}\p{M}]+(?:['-][\p{L}\p{M}]+)*|\d+(?:[.,]\d+)*|[%$€£₹+\-/<>=]/gu) ?? [];
}

function equal(left, right) {
  return left.length === right.length && left.every((token, index) => token === right[index]);
}

/** Return original passages and UTF-16 offsets, usable with text.slice(start, end). */
export function splitClaims(text) {
  validateText(text, 'text');
  const claims = [];
  function add(raw, base) {
    const leading = raw.match(/^\s*(?:[-*•]\s+|\d+[.)]\s+)?/u)[0].length;
    const trimmed = raw.slice(leading).trimEnd();
    if (!/[\p{L}\p{N}]/u.test(trimmed)) return;
    const start = base + leading;
    claims.push({ text: trimmed, start, end: start + trimmed.length });
  }
  // Newlines and semicolons are explicit boundaries. Sentence segmentation
  // keeps decimal amounts such as $3.50 intact.
  for (const line of text.matchAll(/[^\r\n;]+/gu)) {
    for (const sentence of segmenter.segment(line[0])) {
      const raw = sentence.segment;
      const base = line.index + sentence.index;
      // Split coordinated independent clauses only when the scope is simple.
      // "...if X and Y" must keep the condition attached to the whole claim.
      let cursor = 0;
      if (!scopeWords.test(raw)) {
        for (const join of raw.matchAll(/,?\s+(?:and|but)\s+/gi)) {
          if (!clauseStart.test(raw.slice(join.index + join[0].length))) continue;
          add(raw.slice(cursor, join.index), base + cursor);
          cursor = join.index + join[0].length;
        }
      }
      add(raw.slice(cursor), base + cursor);
    }
  }
  if (claims.length === 0) throw new TypeError('Text contains no claims after splitting.');
  return claims;
}

function overlap(left, right) {
  const a = new Set(left.filter(word => !stopWords.has(word)));
  const b = new Set(right.filter(word => !stopWords.has(word)));
  const shared = [...a].filter(word => b.has(word)).length;
  return shared === 0 ? 0 : (2 * shared) / (a.size + b.size);
}

function directNegation(left, right) {
  // Restrict contradiction detection to a single explicit negation of an
  // otherwise identical statement with a simple auxiliary. "Not only" and
  // conditional/quantified language need a semantic model instead.
  const unsafe = new Set('if unless when only except all every some any never no neither either nor may might must should would could'.split(' '));
  if ([...left, ...right].some(word => unsafe.has(word))) return false;
  function removeNot(words) {
    const index = words.indexOf('not');
    if (index < 1 || words.lastIndexOf('not') !== index) return null;
    if (!['is', 'are', 'was', 'were', 'can', 'will', 'do', 'does', 'did'].includes(words[index - 1])) return null;
    return words.filter((_, position) => position !== index);
  }
  const a = removeNot(left);
  const b = removeNot(right);
  return (a !== null && equal(a, right)) || (b !== null && equal(left, b));
}

function evidence(passage, relation) {
  return { text: passage.text, start: passage.start, end: passage.end, relation };
}

/**
 * @param {string} reference Policy/reference document, treated as data.
 * @param {string} answer Answer to check, treated as data.
 * @returns {{verdict: string, counts: object, claims: object[]}}
 */
export function checkGrounding(reference, answer) {
  validateText(reference, 'reference');
  validateText(answer, 'answer');
  const passages = splitClaims(reference).map(passage => ({ ...passage, words: tokens(passage.text) }));
  // A question is not an assertion, and a reference question cannot prove
  // the claim implied by its wording.
  const isQuestion = passage => /[?？]["'”’)]*$/u.test(passage.text);
  const assertions = passages.filter(passage => !isQuestion(passage));
  const claims = splitClaims(answer).map((claim, index) => {
    const words = tokens(claim.text);
    const supporting = assertions.filter(passage => equal(words, passage.words));
    const opposing = assertions.filter(passage => directNegation(words, passage.words));
    let verdict, reason, citations;
    if (isQuestion(claim)) {
      verdict = 'uncertain';
      reason = 'This passage is phrased as a question rather than an assertion.';
      citations = [];
    } else if (supporting.length && opposing.length) {
      verdict = 'uncertain';
      reason = 'The reference contains both this statement and its direct negation; review the conflict.';
      citations = [evidence(supporting[0], 'supports'), evidence(opposing[0], 'contradicts')];
    } else if (supporting.length) {
      verdict = 'supported';
      reason = 'A complete reference passage matches after case, whitespace and contraction normalization.';
      citations = [evidence(supporting[0], 'supports')];
    } else if (opposing.length) {
      verdict = 'contradicted';
      reason = 'An otherwise identical reference statement has the opposite explicit negation.';
      citations = [evidence(opposing[0], 'contradicts')];
    } else {
      const related = passages.map(passage => ({ passage, score: overlap(words, passage.words) }))
        .filter(match => match.score >= 0.25)
        .sort((a, b) => b.score - a.score || a.passage.start - b.passage.start)
        .slice(0, 2);
      verdict = related.length ? 'uncertain' : 'unsupported';
      reason = related.length
        ? 'Related wording exists, but the complete claim is not established. Check additions, numbers, conditions or paraphrasing.'
        : 'No sufficiently related reference passage was found. This does not establish that the claim is false.';
      citations = related.map(match => evidence(match.passage, 'related'));
    }
    return { id: index + 1, ...claim, verdict, reason, evidence: citations };
  });
  const counts = { supported: 0, unsupported: 0, uncertain: 0, contradicted: 0 };
  for (const claim of claims) counts[claim.verdict]++;
  const verdict = counts.supported === claims.length ? 'supported'
    : counts.supported > 0 ? 'partially_supported'
      : claims.every(claim => claim.verdict === claims[0].verdict) ? claims[0].verdict
        : 'needs_review';
  return { verdict, counts, claims };
}
