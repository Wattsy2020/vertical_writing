import { createConverter } from "./loader.mjs";
import module from "./converter.wasm";

export default {
  async test(ctrl, env) {
    let loads = 0;
    const getConverter = createConverter(module, {
      async fetch(url) {
        if (url.endsWith("/0.bin")) loads++;
        const file = await env.ASSETS.fetch(url);
        if (loads === 1 && url.endsWith("/0.bin")) {
          const corrupt = new Uint8Array(await file.arrayBuffer());
          corrupt[0] ^= 1;
          return new Response(corrupt);
        }
        return file;
      },
    });
    try {
      await getConverter();
      throw new Error("Accepted a corrupt dictionary");
    } catch (err) {
      if (err.message !== "Invalid dictionary checksum") throw err;
    }
    const start = Date.now();
    const [converter, other] = await Promise.all([getConverter(), getConverter()]);
    if (converter !== other || converter !== await getConverter() || loads !== 2)
      throw new Error("Unexpected reload");
    console.log("Cold load (ms)", Date.now() - start, "Wasm MiB", converter.memoryBytes / 2 ** 20);
    const cases = [
      ["犬\n東京都", 2, "東 犬 \n京 　 \n都 　 \n"],
      ["東京都に行った。", 3, "た に 東 \n。 行 京 \n　 っ 都 \n"],
      ["犬  鳥 猫 ", 8, "犬 \n  \n鳥 \n猫 \n"],
      ["猫が".repeat(125) + "A".repeat(250), 1, 413],
      ["猫".repeat(2001), 8, 413],
      ["犬", 41, 400],
      ["犬", 1.5, 400],
      [" ", 8, 400],
    ];
    for (const [text, height, expected] of cases) {
      const response = converter.convert(text, height);
      const result = response.ok ? await response.text() : response.status;
      if (result !== expected) throw new Error("Conversion mismatch: " + result);
    }
    // Some compatibility characters expand to several characters in Sudachi.
    const samples = ["東京都に行った。", "犬\n\n猫\n", "かな", "一", "か", "𠮷野家", "a", "㍿", "㌖", "✨"];
    for (let i = 0; i < 20; i++) {
      for (const s of samples) {
        const text = [...s.repeat(2000)].slice(0, 2000).join("");
        const response = converter.convert(text, 8);
        if (!response.ok || !(await response.text())) throw new Error("Failed max input");
      }
    }
    console.log("Peak Wasm MiB", converter.memoryBytes / 2 ** 20);
    if (converter.memoryBytes > 96 * 2 ** 20) throw new Error("Memory regression");
  },
};
