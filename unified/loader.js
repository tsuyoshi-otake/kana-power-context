// In the offline kit this module replaces engine.js. Verify before expanding.
async function load() {
  const response = await fetch(new URL('./engine.bin', import.meta.url));
  if (!response.ok) throw Error('engine.bin を開けません。');
  const bytes = await response.arrayBuffer();
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  if (Array.from(hash, (n) => n.toString(16).padStart(2, '0')).join('') !== '__ENGINE_SHA256__')
    throw Error('engine.bin の検証に失敗しました。');
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  const code = await new Response(stream).arrayBuffer();
  const url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));
  try {
    return await import(url);
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function recognizePixels(...args) {
  const engine = await load();
  return engine.recognizePixels(...args);
}
