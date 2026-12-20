// Unicode decimal digits are assigned in ordered blocks of ten. Adjacent
// blocks (e.g. mathematical digits) wrap every ten code points.
function decimalDigit(digit) {
  if (/[0-9]/.test(digit)) return digit;
  const code = digit.codePointAt(0);
  let zero = code;
  while (/\p{Nd}/u.test(String.fromCodePoint(zero - 1))) zero--;
  return String((code - zero) % 10);
}

/** Narrow policy-aware normalization; no bag-of-words similarity grants support. */
export function tokens(text) {
  return text.normalize('NFKC').toLowerCase()
    .replace(/\p{Nd}/gu, decimalDigit)
    .replace(/[≥⩾]/gu, '>=').replace(/[≤⩽]/gu, '<=').replace(/≠/gu, '!=')
    .replace(/−/gu, '-').replace(/٫/gu, '.').replace(/٬/gu, ',')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/\bcannot\b|\bcan't\b/g, 'can not')
    .replace(/\bwon't\b/g, 'will not')
    .replace(/\b(is|are|was|were|do|does|did|has|have|had|must|should|would|could)n'?t\b/g, '$1 not')
    .match(/[\p{L}\p{M}]+(?:['-][\p{L}\p{M}]+)*|\d+(?:[.,]\d+)*|[<>!]=|[\p{Sm}\p{Sc}%+\-/:,–—]/gu) ?? [];
}

export const equal = (a, b) => a.length === b.length && a.every((word, i) => word === b[i]);
const decimal = value => {
  if (!/^\d+(?:\.\d+)?$/.test(value)) return value;
  const normalized = value.replace(/^0+(?=\d)/, '');
  return normalized.includes('.') ? normalized.replace(/0+$/, '').replace(/\.$/, '') : normalized;
};

/** Controlled paraphrases retain predicate, argument order, quantities and qualifiers. */
export function canonical(words) {
  let value = words.map((word, i) => /\p{Sc}/u.test(words[i - 1] ?? '') ? decimal(word) : word).join(' ');
  // Reorder a single unambiguous leading condition, preserving its connective.
  value = value.replace(/^(if|unless|when|provided that) ([^,]+) , ([^,]+)$/, '$3 $1 $2');
  value = value
    .replace(/^you must (?:show|present) (a (?:photo id|passport|ticket|receipt)) (at [a-z -]+)$/, '$1 is required $2')
    .replace(/^(?:postage|shipping) is (not )?(?:complimentary|at no charge|free)\b/, (_, negation) => `shipping is ${negation ?? ''}free`)
    .replace(/^(delivery|support) is (not )?(?:complimentary|at no charge)\b/, (_, subject, negation) => `${subject} is ${negation ?? ''}free`)
    .replace(/^(customers|members) do not pay for (shipping|postage|delivery|support)$/, (_, who, what) => `${what === 'postage' ? 'shipping' : what} is free for ${who}`)
    .replace(/^(?:a|the) receipt is required for returns$/, 'returns require a receipt')
    .replace(/^returns require (?:a|the) receipt$/, 'returns require a receipt')
    .replace(/^customers (?:can|may) (?:return|send back) (?!not\b)/, 'customers can return ')
    .replace(/^((?:(?:unused|unopened|eligible|defective|new|damaged) )?(?:items|products|goods)) (?:can|may) be (?:returned|sent back)((?: within \d+ (?:business |calendar )?(?:days?|hours?|weeks?|months?)(?: of (?:delivery|purchase))?)?)$/, 'customers can return $1$2');
  return value.split(' ').filter(Boolean);
}

const unsafe = new Set('if unless when only except all every some any never no neither either nor may might must should would could'.split(' '));
export function directNegation(left, right) {
  if ([...left, ...right].some(word => unsafe.has(word))) return false;
  function removeNot(words) {
    const index = words.indexOf('not');
    if (index < 1 || words.lastIndexOf('not') !== index) return null;
    if (!['is', 'are', 'was', 'were', 'can', 'will', 'do', 'does', 'did'].includes(words[index - 1])) return null;
    return words.filter((_, position) => position !== index);
  }
  const a = removeNot(left), b = removeNot(right);
  return (a !== null && equal(a, right)) || (b !== null && equal(left, b));
}

// Only explicitly fixed values with the same subject/scope are
// comparable. Never infer contradiction simply because two numbers differ.
const counts = 'zero one two three four five six seven eight nine ten eleven twelve'.split(' ');
const months = 'january february march april may june july august september october november december'.split(' ');

function fixedValue(words) {
  const text = words.join(' ');
  if (/\b(if|unless|when|only|except|may|might|can|could|up to|at least|at most|within|from|about|approximately|not|or|and)\b/.test(text)) return null;
  const date = text.match(/^(.+? (?:ends|starts|expires|begins) on) (\d{1,2}) ([a-z]+) (\d{4})$/);
  if (date && months.includes(date[3]) && +date[2] >= 1 && +date[2] <= 31) {
    return { key: date[1], value: [+date[2], date[3], date[4]].join(' '), unit: '', type: 'date' };
  }
  const count = text.match(/^(.+? (?:covers|includes|allows|supports)) (\d+|[a-z]+) (devices?|users?|accounts?|seats?|tickets?|guests?)$/);
  if (count && (/^\d+$/.test(count[2]) || counts.includes(count[2]))) {
    const value = counts.includes(count[2]) ? String(counts.indexOf(count[2])) : decimal(count[2]);
    return { key: count[1], value, unit: count[3].replace(/s$/, ''), type: 'count' };
  }
  const price = text.match(/^(.+? (?:costs?|fee is|price is|charge is|rate is)) (\p{Sc}) (\d+(?:\.\d+)?)( ?(?:per (?:day|week|month|year|item|order))?)$/u);
  if (price) return { key: `${price[1]}${price[4]}`, unit: price[2], value: decimal(price[3]), type: 'price' };
  const duration = text.match(/^(.+? (?:lasts?|takes?|expires after)) (\d+(?:\.\d+)?) (minutes?|hours?|days?|weeks?|months?|years?)$/);
  if (duration) return { key: duration[1], value: decimal(duration[2]), unit: duration[3].replace(/s$/, ''), type: 'duration' };
  return null;
}

function conditionalMain(text) {
  const normalized = text.replace(/\s+/g, ' ').trim();
  const initial = normalized.match(/^(?:if|unless|when|provided(?: that)?)\s+[^,]+,\s*(.+)$/i);
  if (initial) return canonical(tokens(initial[1]));
  const suffix = normalized.match(/^(.+?)\s+(?:only if|only when|only for|provided(?: that)?|if|unless|when|except(?: for)?|excluding|subject to|(?:this|that|it|the offer|the policy) (?:excludes|does not (?:include|apply to)|applies only to|is limited to)|exceptions?:?)\s+.+$/i);
  return suffix ? canonical(tokens(suffix[1])) : null;
}

function relaxedRestriction(reference) {
  const restricted = /^(?:unused|unopened|eligible|undamaged|unworn|unwashed|unexpired)$/;
  const noun = /^(?:items|products|goods|tickets|vouchers|orders|memberships)$/;
  const stripped = reference.filter((word, index) => !(restricted.test(word) && noun.test(reference[index + 1] ?? '')));
  return stripped.length < reference.length ? stripped : null;
}

function changedModal(reference) {
  const upgraded = reference.map(word => word === 'may' || word === 'might' ? 'will' : word === 'some' ? 'all' : word);
  return !equal(reference, upgraded) ? upgraded : null;
}

function droppedBound(left, right) {
  if (!left || !right || left[1] !== right[1] || left[3].replace(/s$/, '') !== right[3].replace(/s$/, '') || left[4] !== right[4]) return false;
  // A faster promise than the document establishes, or a longer eligibility
  // window, is ungrounded; the opposite direction need not be false.
  const before = Number(left[2]), after = Number(right[2]);
  if (/(?:are|is) processed$/.test(left[1])) return after < before;
  if (/\b(?:can return|returns are (?:accepted|allowed|permitted))\b/.test(left[1])) return after > before;
  return false;
}

const operator = /^(?:[<>!]=?|=|\p{Sm})$/u;
const attributePattern = /^(\w+) (?:is|are) (?:not )?(free|available|allowed|included|required|refundable)$/;
const actionPattern = /^(.+?) (costs?|includes?|offers?|provides?|receives?|requires?|lasts?|takes?) (.+)$/;
// Cache structural signatures once per indexed passage, rather than parsing
// each candidate again for every answer.
export function policyFeatures(text, words) {
  const joined = words.join(' ');
  return { attribute: joined.match(attributePattern), fixed: fixedValue(words), main: conditionalMain(text), relaxed: relaxedRestriction(words),
    upgraded: changedModal(words), bound: joined.match(/^(.*?) within (\d+) (days?|hours?|weeks?)(.*)$/), action: joined.match(actionPattern) };
}

/** Return a precise rule decision, or null when evidence does not settle it. */
export function comparePolicy(reference, answer) {
  const r = reference.canonical, a = answer.canonical;
  if (equal(reference.words, answer.words)) return { verdict: 'supported', method: 'exact', reason: 'A complete normalized reference assertion matches.' };
  if (equal(r, a)) return { verdict: 'supported', method: 'paraphrase', reason: 'A controlled policy paraphrase preserves the subject, predicate and restrictions.' };
  if (directNegation(r, a)) return { verdict: 'contradicted', method: 'negation', reason: 'The matching reference statement has the opposite explicit negation.' };
  if (a.includes('always') && !r.includes('always') && equal(r, a.filter(token => token !== 'always'))) {
    return { verdict: 'unsupported', method: 'stronger_claim', reason: 'The answer adds an unconditional guarantee.' };
  }
  const x = reference.features.fixed, y = answer.features.fixed;
  if (x && y && x.key === y.key && x.type === y.type) {
    const display = q => q.type === 'price' ? q.unit + q.value : (q.value + ' ' + q.unit).trim();
    if (x.unit === y.unit && x.value === y.value) return { verdict: 'supported', method: 'fixed_quantity', reason: 'The same policy quantity is expressed in an equivalent format.' };
    if (x.unit === y.unit && x.value !== y.value) return { verdict: 'contradicted', method: 'fixed_quantity', reason: `The same fixed policy quantity is ${display(x)}, not ${display(y)}.` };
    if (x.type === 'price' && x.unit !== y.unit) return { verdict: 'unsupported', method: 'currency', reason: 'The reference states a different currency; no currency conversion is established.' };
  }
  if (r.length === a.length && r.every((word, i) => word === a[i] || (operator.test(word) && operator.test(a[i])))) {
    return { verdict: 'unsupported', method: 'comparison', reason: 'The policy and answer use different comparison operators.' };
  }
  const main = reference.features.main, answerMain = answer.features.main;
  if (main && (equal(main, a) || (answerMain && equal(main, answerMain)))) return { verdict: 'unsupported', method: 'condition', reason: 'The reference establishes this outcome under a different or omitted condition.' };
  if (reference.scoped && equal(canonical(tokens(reference.text)), a)) {
    return { verdict: 'unsupported', method: 'scope', reason: 'The answer leaves out the scope stated in the policy heading.' };
  }
  if (reference.features.relaxed && equal(reference.features.relaxed, a)) return { verdict: 'unsupported', method: 'eligibility', reason: 'The answer removes an explicit eligibility restriction.' };
  if (reference.features.upgraded && equal(reference.features.upgraded, a)) return { verdict: 'unsupported', method: 'stronger_claim', reason: 'The answer upgrades a possibility or limited quantity to a stronger assertion.' };
  if (droppedBound(reference.features.bound, answer.features.bound)) return { verdict: 'unsupported', method: 'deadline', reason: 'The answer promises a faster deadline or extends the permitted return window beyond the stated policy.' };
  return null;
}

export function onlyDifferentAction(reference, answer) {
  const left = reference.features.action, right = answer.features.action;
  return !!(left && right && left[1] === right[1] && left[2] !== right[2]);
}

// Model fallback may not override these semantic differences, even if its
// confidence is high. Equality is only a guard, not proof of entailment.
export function criticalSignature(words) {
  const important = /^(?:\d|\p{Sc}|\p{Sm}|!=|[%+\-/:–—]$)|^(?:not|no|never|always|all|some|any|every|may|might|can|must|will|should|could|would|only|if|unless|when|except|without|within|above|below|before|after|least|most|up|exactly|guaranteed|unused|unopened|eligible|undamaged|unworn|unwashed|unexpired|minutes?|hours?|days?|weeks?|months?|years?|business|calendar|per)$/u;
  return words.filter(word => important.test(word) || counts.includes(word) || months.includes(word)).join(' ');
}
