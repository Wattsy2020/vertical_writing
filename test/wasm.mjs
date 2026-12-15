import { createConverter } from "./loader.mjs";
import module from "./converter.wasm";

const getConverter = createConverter(module);

export default {
  async test(ctrl, env) {
    const start = Date.now();
    let loads = 0;
    const open = async () => {
      if (++loads > 1) throw new Error("Loaded multiple dictionaries");
      const file = await env.DICTIONARY.fetch("https://local/vertical-writing.dict");
      if (!file.ok) throw new Error("Build the dictionary first");
      return file.body;
    };
    const [converter, other] = await Promise.all([getConverter(open), getConverter(open)]);
    if (converter !== other || converter !== await getConverter(open)) throw new Error("Reloaded");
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
