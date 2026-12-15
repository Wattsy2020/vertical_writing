// Create once at module scope. Concurrent first requests share the same
// instance and stream. Allow a later request to retry a failed download.
export function createConverter(module) {
  let pending;
  return (openStream) => {
    pending ??= loadConverter(module, openStream).catch((error) => {
      pending = undefined;
      throw error;
    });
    return pending;
  };
}

async function loadConverter(module, openStream) {
  const chunks = await openStream();
  const { exports: wasm } = new WebAssembly.Instance(module);
  const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
  const encoder = new TextEncoder();
  const expected = decoder.decode(new Uint8Array(wasm.memory.buffer, wasm.expected_sha256(), 64));
  const buffer = wasm.begin_dictionary();
  const size = wasm.dictionary_size();
  const hash = new crypto.DigestStream("SHA-256");
  const writer = hash.getWriter();
  let offset = 0;
  for await (const chunk of chunks) {
    if (!(chunk instanceof Uint8Array) || offset + chunk.length > size)
      throw new Error("Invalid dictionary stream");
    const dest = new Uint8Array(wasm.memory.buffer, buffer + offset, chunk.length);
    dest.set(chunk);
    await writer.write(chunk);
    offset += chunk.length;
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
      const len = wasm.convert_text(height);
      if (len < 0) return new Response(null, { status: -len });
      const output = new Uint8Array(wasm.memory.buffer, wasm.output_buffer(), len);
      return new Response(decoder.decode(output));
    },
  };
}
