import { mkdir, rename } from 'node:fs/promises';
import { createWriteStream } from 'node:fs';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Deliberately opt-in: downloads only model artifacts, never policy/answer data.
const base = 'https://huggingface.co/Xenova/nli-deberta-v3-xsmall/resolve/2a4f614a701367a02d51389039afc998faeda637';
const root = fileURLToPath(new URL('../models/nli/', import.meta.url));
for (const file of ['config.json', 'tokenizer.json', 'tokenizer_config.json', 'special_tokens_map.json', 'added_tokens.json', 'onnx/model_quantized.onnx']) {
  const path = join(root, file);
  await mkdir(dirname(path), { recursive: true });
  const response = await fetch(`${base}/${file}`, { signal: AbortSignal.timeout(180_000) });
  if (!response.ok || !response.body) throw new Error(`Download failed for ${file}: HTTP ${response.status}`);
  await pipeline(Readable.fromWeb(response.body), createWriteStream(`${path}.part`));
  await rename(`${path}.part`, path);
  console.log(`Downloaded ${file}`);
}
