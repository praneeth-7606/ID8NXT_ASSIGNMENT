import { isQuestion, splitClaims, validateText } from './claims.mjs';
import { tokens, canonical, comparePolicy, onlyDifferentAction, criticalSignature, policyFeatures } from './policy-rules.mjs';

export { splitClaims } from './claims.mjs';
const stopWords = new Set('a an the is are was were be been being do does did can will would should may might must to of for in on at by with and or but it this that you your we our they their'.split(' '));
const key = words => JSON.stringify(words);
const actualText = passage => passage.interpretedText ?? passage.text;
// Search-only aliases improve candidate recall without asserting equivalence.
const retrievalAliases = new Map([
  ['receipt', 'proof-of-purchase'], ['faulty', 'defective'], ['defective', 'defective'],
  ['equipment', 'device'], ['devices', 'device'], ['device', 'device'],
  ['replaced', 'replace'], ['replacement', 'replace'], ['replace', 'replace'],
  ['complimentary', 'free'], ['postage', 'shipping'], ['shipping', 'shipping'],
]);

function describe(passage) {
  const words = tokens(actualText(passage));
  const normalized = canonical(words);
  const terms = new Set([...words, ...normalized].filter(word => !stopWords.has(word)));
  for (const word of [...terms]) if (retrievalAliases.has(word)) terms.add(retrievalAliases.get(word));
  if (words.join(' ').includes('proof of purchase')) terms.add('proof-of-purchase');
  return { ...passage, words, canonical: normalized, terms, features: policyFeatures(actualText(passage), normalized) };
}

function buildIndex(passages) {
  const byTerm = new Map(), byExact = new Map(), byCanonical = new Map();
  const add = (map, value, index) => {
    if (!map.has(value)) map.set(value, []);
    map.get(value).push(index);
  };
  const documents = passages.map(describe);
  documents.forEach((doc, index) => {
    for (const term of doc.terms) add(byTerm, term, index);
    add(byExact, key(doc.words), index);
    add(byCanonical, key(doc.canonical), index);
  });
  return { documents, byTerm, byExact, byCanonical };
}

function retrieve(index, query) {
  const hits = new Map();
  for (const term of query.terms) {
    for (const id of index.byTerm.get(term) ?? []) hits.set(id, (hits.get(id) ?? 0) + 1);
  }
  // Exact/canonical matches always enter the candidate set, even when the
  // assertion has no informative terms. No fixed top-k cutoff hides conflicts.
  const ids = new Set([...hits.keys(), ...(index.byExact.get(key(query.words)) ?? []), ...(index.byCanonical.get(key(query.canonical)) ?? [])]);
  return [...ids].map(id => {
    const passage = index.documents[id];
    const denominator = query.terms.size + passage.terms.size;
    return { passage, score: denominator ? 2 * (hits.get(id) ?? 0) / denominator : 0 };
  }).sort((a, b) => b.score - a.score || a.passage.start - b.passage.start);
}

function evidence(passage, relation, score) {
  return { text: passage.text, start: passage.start, end: passage.end, relation,
    ...(passage.context ? { context: passage.context } : {}),
    ...(passage.excluded ? { excluded: true } : {}),
    ...(passage.scoped ? { scoped: true } : {}),
    ...(passage.interpretedText ? { interpretedText: passage.interpretedText } : {}),
    ...(score === undefined ? {} : { modelScore: Number(score.toFixed(4)) }) };
}

function checkClaim(index, claim, id) {
  const query = describe(claim);
  const result = (verdict, method, reason, citations = []) => ({ id, ...claim, verdict, method, reason, evidence: citations });
  if (claim.excluded) return result('uncertain', 'example', 'The answer labels this passage as an example of incorrect advice.');
  if (isQuestion(claim.text)) return result('uncertain', 'question', 'This passage is phrased as a question rather than an assertion.');
  const candidates = retrieve(index, query);
  const decisions = [];
  for (const { passage } of candidates) {
    if (isQuestion(passage.text) || passage.excluded) continue;
    const decision = comparePolicy(passage, query);
    if (decision) decisions.push({ ...decision, passage });
  }
  const supporting = decisions.find(d => d.verdict === 'supported');
  const opposing = decisions.find(d => d.verdict === 'contradicted');
  const scopeMismatch = decisions.find(d => d.verdict === 'unsupported');
  if (supporting && opposing) return result('uncertain', 'conflict', 'The reference supports and contradicts this claim; review the conflicting passages.', [evidence(supporting.passage, 'supports'), evidence(opposing.passage, 'contradicts')]);
  if (supporting) return result('supported', supporting.method, supporting.reason, [evidence(supporting.passage, 'supports')]);
  if (opposing) return result('contradicted', opposing.method, opposing.reason, [evidence(opposing.passage, 'contradicts')]);
  if (scopeMismatch) return result('unsupported', scopeMismatch.method, scopeMismatch.reason, [evidence(scopeMismatch.passage, 'related')]);
  const related = candidates.filter(c => c.score >= 0.25).slice(0, 2);
  if (related.length && related.every(c => c.passage.excluded)) {
    return result('unsupported', 'excluded_example', 'The source labels this material as incorrect or invalid.', related.map(c => evidence(c.passage, 'related')));
  }
  const attribute = query.features.attribute;
  if (attribute && related.length && related.every(({ passage }) => {
    const other = passage.features.attribute;
    return other && other[1] !== attribute[1] && other[2] === attribute[2];
  })) {
    return result('unsupported', 'different_subject', 'The policy describes this property for a different subject.', related.map(c => evidence(c.passage, 'related')));
  }
  if (related.length && related.every(c => onlyDifferentAction(c.passage, query))) {
    return result('unsupported', 'different_predicate', 'The related policy states a different action for the same subject.', related.map(c => evidence(c.passage, 'related')));
  }
  return related.length
    ? result('uncertain', 'related', 'Related wording exists but does not establish the entire claim.', related.map(c => evidence(c.passage, 'related')))
    : result('unsupported', 'no_evidence', 'No sufficiently related reference passage was found. This does not establish that the claim is false.');
}

function summarize(claims) {
  const counts = { supported: 0, unsupported: 0, uncertain: 0, contradicted: 0 };
  for (const claim of claims) counts[claim.verdict]++;
  const verdict = counts.supported === claims.length ? 'supported'
    : counts.supported > 0 ? 'partially_supported'
      : claims.every(claim => claim.verdict === claims[0].verdict) ? claims[0].verdict : 'needs_review';
  return { verdict, counts, claims };
}

function checkRequirements(index, answerClaims, requiredFacts) {
  if (!Array.isArray(requiredFacts)) throw new TypeError('requiredFacts must be an array of fact strings.');
  const answerIndex = buildIndex(answerClaims);
  return requiredFacts.map((fact, i) => {
    validateText(fact, `requiredFacts[${i}]`);
    const pieces = splitClaims(fact);
    if (pieces.length !== 1) throw new TypeError(`requiredFacts[${i}] must contain one atomic fact.`);
    const source = checkClaim(index, pieces[0], 1);
    if (source.verdict !== 'supported') return { fact, status: 'unverified_requirement', referenceEvidence: source.evidence, answerEvidence: [] };
    const found = checkClaim(answerIndex, pieces[0], 1);
    // Mere presence in a fragmented or conflicting answer is insufficient.
    const grounded = found.evidence.some(item => item.relation === 'supports' && answerClaims.some(claim => claim.start === item.start && claim.end === item.end && claim.verdict === 'supported'));
    const status = found.verdict === 'supported' && grounded ? 'present'
      : found.verdict === 'unsupported' ? 'missing' : found.verdict === 'contradicted' ? 'contradicted' : 'unverified';
    return { fact, status, referenceEvidence: source.evidence, answerEvidence: found.evidence };
  });
}

/** Prepare a reusable reference index for repeated answers to the same policy. */
export function prepareReference(reference) {
  validateText(reference, 'reference');
  const index = buildIndex(splitClaims(reference));
  return {
    check(answer, { requiredFacts } = {}) {
      validateText(answer, 'answer');
      const claims = splitClaims(answer).map((claim, i) => checkClaim(index, claim, i + 1));
      return { ...summarize(claims), ...(requiredFacts === undefined ? {} : { requirements: checkRequirements(index, claims, requiredFacts) }) };
    },
  };
}

export function checkGrounding(reference, answer, options) {
  return prepareReference(reference).check(answer, options);
}

/** Optional NLI scorer, invoked only for unresolved related claims. It never
 * overrides deterministic negative decisions, question/quantity/modality
 * guards or conflicting source evidence.
 */
export async function checkGroundingWithNli(reference, answer, { scorePair, threshold = 0.95, requiredFacts } = {}) {
  if (typeof scorePair !== 'function') throw new TypeError('scorePair must be an async premise/hypothesis classifier.');
  if (!Number.isFinite(threshold) || threshold < 0.9 || threshold > 1) throw new TypeError('NLI threshold must be between 0.9 and 1.');
  const result = checkGrounding(reference, answer);
  const claims = [];
  for (const claim of result.claims) {
    if (claim.method !== 'related' || claim.scoped) { claims.push(claim); continue; }
    const signature = criticalSignature(canonical(tokens(actualText(claim))));
    const conditional = /\b(if|unless|when|only|except|provided|without|excludes|excluding|exceptions?|subject to|does not apply|is limited to)\b/i;
    const decisions = [];
    for (const passage of claim.evidence) {
      if (passage.excluded || passage.scoped || isQuestion(passage.text) || conditional.test(actualText(claim)) || conditional.test(actualText(passage)) || criticalSignature(canonical(tokens(actualText(passage)))) !== signature) continue;
      const prediction = await scorePair(actualText(passage), actualText(claim));
      if (!prediction || !Number.isFinite(prediction.score) || prediction.score < threshold || prediction.score > 1) continue;
      if (['entailment', 'contradiction'].includes(prediction.label)) decisions.push({ passage, ...prediction });
    }
    const yes = decisions.find(d => d.label === 'entailment'), no = decisions.find(d => d.label === 'contradiction');
    if (yes && no) claims.push({ ...claim, method: 'nli_conflict', reason: 'The optional model found opposing evidence; manual review is needed.', evidence: [evidence(yes.passage, 'supports', yes.score), evidence(no.passage, 'contradicts', no.score)] });
    else if (yes || no) {
      const chosen = yes ?? no;
      claims.push({ ...claim, verdict: yes ? 'supported' : 'contradicted', method: 'nli', reason: `Optional NLI model predicted ${chosen.label} above the configured threshold; review cited evidence.`, evidence: [evidence(chosen.passage, yes ? 'supports' : 'contradicts', chosen.score)] });
    } else claims.push(claim);
  }
  const requirements = requiredFacts === undefined ? {} : { requirements: checkRequirements(buildIndex(splitClaims(reference)), claims, requiredFacts) };
  return { ...summarize(claims), ...requirements };
}
