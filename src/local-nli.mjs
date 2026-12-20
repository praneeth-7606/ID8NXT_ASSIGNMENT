import { stat } from 'node:fs/promises';
import { resolve } from 'node:path';

/** Decode a genuine three-way NLI head; generic LABEL_0 mappings are unsafe. */
export function decodeNli(logits, id2label) {
  if (!logits || logits.length !== 3 || [...logits].some(v => !Number.isFinite(v))) return null;
  const labels = [...logits].map((_, i) => String(id2label?.[i] ?? '').toLowerCase());
  if (!['entailment', 'contradiction', 'neutral'].every(label => labels.includes(label))) return null;
  const maximum = Math.max(...logits);
  const weights = [...logits].map(v => Math.exp(v - maximum));
  const best = weights.indexOf(Math.max(...weights));
  return { label: labels[best], score: weights[best] / weights.reduce((sum, value) => sum + value, 0) };
}

/** Opt-in CPU inference with already-downloaded ONNX weights. No remote models. */
export async function loadLocalNli(directory) {
  const modelPath = resolve(directory);
  if (!(await stat(modelPath)).isDirectory()) throw new Error('NLI model path must be a directory.');
  let runtime;
  try { runtime = await import('@huggingface/transformers'); }
  catch (error) { throw new Error('Optional NLI runtime unavailable. See README for local model setup.', { cause: error }); }
  const { AutoTokenizer, AutoModelForSequenceClassification } = runtime;
  const options = { local_files_only: true, device: 'cpu', dtype: 'q8' };
  const tokenizer = await AutoTokenizer.from_pretrained(modelPath, options);
  const model = await AutoModelForSequenceClassification.from_pretrained(modelPath, options);
  const labels = model.config.id2label;
  if (!decodeNli([0, 0, 0], labels)) throw new Error('Expected a model with explicit entailment, neutral and contradiction labels.');
  return {
    scorePair: async (premise, hypothesis) => {
      const inputs = await tokenizer(premise, { text_pair: hypothesis, truncation: false });
      const modelLimit = Math.min(512, model.config.max_position_embeddings ?? 512);
      if (inputs.input_ids.dims.at(-1) > modelLimit) return null; // never truncate a restriction
      const { logits } = await model(inputs);
      return decodeNli(logits.data, labels);
    },
    dispose: () => model.dispose(),
  };
}
