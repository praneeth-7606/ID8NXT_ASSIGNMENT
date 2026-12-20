import { checkGrounding } from './src/checker.mjs';
import { policy, examples, facts } from './examples.mjs';

const $ = id => document.getElementById(id);
const inputs = ['policy', 'answer', 'facts'].map($);
const samples = [...document.querySelectorAll('[data-example]')];
let lastResult;

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function reset(message) {
  lastResult = undefined;
  $('results').replaceChildren();
  $('save').hidden = true;
  $('status').textContent = message;
}

function badge(verdict) {
  return element('b', verdict.replaceAll('_', ' '), verdict);
}

function quote(parent, evidence) {
  const block = element('blockquote');
  block.append(element('small', evidence.relation + ' · reference characters ' + evidence.start + '–' + evidence.end));
  if (evidence.context) block.append(element('div', evidence.context.text));
  block.append(element('div', evidence.text));
  parent.append(block);
}

function runCheck() {
  reset('Checking answer…');
  try {
    const requiredFacts = $('facts').value.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
    const output = checkGrounding($('policy').value, $('answer').value, requiredFacts.length ? { requiredFacts } : {});
    const fragment = document.createDocumentFragment();
    for (const claim of output.claims) {
      const article = element('article');
      const bar = element('div', undefined, 'bar');
      bar.append(badge(claim.verdict), element('span', 'Claim ' + claim.id));
      article.append(bar, element('strong', claim.interpretedText ?? claim.text), element('p', claim.reason));
      for (const evidence of claim.evidence) quote(article, evidence);
      fragment.append(article);
    }
    if (output.requirements?.length) {
      const article = element('article');
      article.append(element('h2', 'Required facts'));
      for (const requirement of output.requirements) {
        article.append(element('strong', requirement.fact), badge(requirement.status));
        for (const evidence of requirement.referenceEvidence) quote(article, evidence);
      }
      fragment.append(article);
    }
    $('results').append(fragment);
    $('status').textContent = output.verdict.replaceAll('_', ' ') + ' · ' +
      Object.entries(output.counts).map(([label, count]) => count + ' ' + label).join(' · ');
    $('status').style.color = '';
    lastResult = output;
    $('save').hidden = false;
  } catch (error) {
    reset(error.message);
    $('status').style.color = '#9f302f';
  }
}

function selectSample(name) {
  $('policy').value = policy;
  $('answer').value = examples[name];
  $('facts').value = '';
  $('facts').placeholder = facts.join('\n');
  samples.forEach(button => button.setAttribute('aria-pressed', String(button.dataset.example === name)));
  runCheck();
}

for (const button of samples) button.addEventListener('click', () => selectSample(button.dataset.example));
for (const field of inputs) field.addEventListener('input', () => {
  samples.forEach(button => button.setAttribute('aria-pressed', 'false'));
  reset('Inputs changed. Check the answer to update the results.');
});
$('inputs').addEventListener('submit', event => { event.preventDefault(); runCheck(); });
$('clear').addEventListener('click', () => {
  inputs.forEach(field => { field.value = ''; });
  samples.forEach(button => button.setAttribute('aria-pressed', 'false'));
  reset('Paste a policy and an answer to get started.');
  $('policy').focus();
});
$('save').addEventListener('click', () => {
  if (!lastResult) return;
  const url = URL.createObjectURL(new Blob([JSON.stringify(lastResult, null, 2) + '\n'], { type: 'application/json' }));
  const link = element('a');
  link.href = url;
  link.download = 'grounding-result.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
});
selectSample('mixed');
