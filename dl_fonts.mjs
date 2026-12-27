import { mkdir, writeFile, stat } from 'node:fs/promises';
import { join } from 'node:path';

const root = 'D:/文档/Vibe Coding/BaaaiZe lyricPost';
const outDir = join(root, 'app/assets/fonts');
await mkdir(outDir, { recursive: true });

const weights = ['light', 'regular', 'medium', 'semibold'];
const base = 'https://raw.githubusercontent.com/BioforestChain/fonts-cdn/main/src/ping-fang/';

async function download(url, dest, retries = 5) {
  for (let i = 0; i < retries; i++) {
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': 'lyricpost-dl' },
        signal: AbortSignal.timeout(120000)
      });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const buf = Buffer.from(await res.arrayBuffer());
      await writeFile(dest, buf);
      return buf.length;
    } catch (e) {
      console.log(`  retry ${i + 1}/${retries} for ${dest}: ${e.message}`);
      if (i === retries - 1) throw e;
      await new Promise((r) => setTimeout(r, 2000 * (i + 1)));
    }
  }
}

for (const w of weights) {
  const dest = join(outDir, `pingfang-sc-${w}.woff2`);
  // 已存在且大小正确则跳过
  try {
    const st = await stat(dest);
    if (st.size > 8000000) {
      console.log('SKIP (exists)', w, st.size);
      continue;
    }
  } catch {}
  const url = base + `sc-${w}.woff2`;
  const len = await download(url, dest);
  console.log('OK', w, len);
}
console.log('DONE');
