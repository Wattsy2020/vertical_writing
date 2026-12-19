// Create once per Durable Object. Concurrent first requests share the same
// instance and stream. Allow a later request to retry a failed download.
export function createConverter(module, assets) {
  // Keep one allocation even if a stream is interrupted and has to restart.
  const { exports: wasm } = new WebAssembly.Instance(module);
  let pending;
  return () => {
    pending ??= loadConverter(wasm, assets).catch((error) => {
      pending = undefined;
      throw error;
    });
    return pending;
  };
}

async function loadConverter(wasm, assets) {
  const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
  const encoder = new TextEncoder();
  const expected = decoder.decode(new Uint8Array(wasm.memory.buffer, wasm.expected_sha256(), 64));
  const buffer = wasm.begin_dictionary();
  if (!buffer) throw new Error("Dictionary already initialized");
  const size = wasm.dictionary_size();
  const hash = new crypto.DigestStream("SHA-256");
  const writer = hash.getWriter();
  let offset = 0;
  // Fetch one asset at a time. No second dictionary-sized buffer in JS.
  for (let part = 0; offset < size; part++) {
    // ASSETS resolves by path. The local Vite server accepts localhost.
    const file = await assets.fetch(`https://localhost/api/dictionary/${part}.bin`);
    if (file.status !== 200 || !file.body) throw new Error(`Missing dictionary asset ${part}`);
    const start = offset;
    for await (const chunk of file.body) {
      if (!(chunk instanceof Uint8Array) || offset + chunk.length > size)
        throw new Error("Invalid dictionary stream");
      new Uint8Array(wasm.memory.buffer, buffer + offset, chunk.length).set(chunk);
      await writer.write(chunk);
      offset += chunk.length;
    }
    if (offset === start) throw new Error("Empty dictionary asset");
  }
  await writer.close();
  const digest = new Uint8Array(await hash.digest).toHex();
  if (offset !== size || digest !== expected) throw new Error("Invalid dictionary checksum");
  if (!wasm.finish_dictionary()) throw new Error("Invalid dictionary");

  return {
    get memoryBytes() {
      return wasm.memory.buffer.byteLength;
    },
    // Synchronous, so concurrent requests cannot overwrite one another's text.
    convert(text, height) {
      if (typeof text !== "string" || !text.isWellFormed() ||
          !Number.isSafeInteger(height) || height <= 0 || height > 0xffffffff)
        return new Response(null, { status: 400 });
      const bytes = encoder.encode(text);
      const addr = wasm.input_buffer(bytes.length);
      if (!addr) return new Response(null, { status: 413 });
      new Uint8Array(wasm.memory.buffer, addr, bytes.length).set(bytes);
      try {
        const len = wasm.convert_text(height);
        if (len < 0) return new Response(null, { status: -len });
        const output = new Uint8Array(wasm.memory.buffer, wasm.output_buffer(), len);
        const result = decoder.decode(output);
        output.fill(0);
        return new Response(result);
      } finally {
        // Conversion may grow memory and detach the previous view.
        new Uint8Array(wasm.memory.buffer, addr, bytes.length).fill(0);
      }
    },
  };
}
