# Tategaki · 縦書き

Convert Japanese into plain text that reads down each column, from right to left. Sudachi Mode B keeps words together. The website accepts multiple lines, starts a column for each line break and preserves blank lines. A word can extend beyond the selected height.

## Website

The interface uses the first English or Japanese language in the browser’s preference list and defaults to English. Use **日本語** or **English** in the header to switch without losing your text or result. The browser remembers a manual choice in local storage when available.

The [deployment guide](DEPLOYMENT.md) covers Cloudflare Workers Builds from GitHub, private testing, publication and recovery. The default configuration keeps both the public address and preview URLs off.

For local development, use Node.js 24.22 or newer in the 24.x line, pnpm 11.25.0 and a running Docker-compatible engine with Linux AMD64 support. No Cloudflare sign-in is needed for local development.

```sh
pnpm install --frozen-lockfile
pnpm run verify
pnpm dev
```

Open the local URL printed by Vite. The first build downloads and verifies the dictionary and compiles Rust. Restart the dev server after changing the container code.

The browser sends JSON to `POST /api/convert` on the same origin. The Worker validates the input, limits requests and routes them to a single Rust container. For example, the website converts `{"text":"犬\n東京都","height":2}` to two adjacent columns.

```text
東 犬
京
都
```

Copy preserves the padding spaces and newlines. Pasting into a proportional font can change the alignment. The command line tools retain their original single-line input and padding behavior.

The shared [limits](web/limits.json) allow 2,000 Unicode scalar values after line ending normalization, heights 1–40 (default 8), a 32 KiB request and 32,768 output cells. A long word can enlarge every column, so the Rust service checks the padded dimensions before rendering. The application keeps submitted text out of persistent storage, logs and caches.

## Check a change

```sh
uv sync --locked
uv run --locked python build_native.py
cargo test --release --locked
uv run --locked python -m unittest -v
uv run --locked python test/service.py -v
pnpm run verify
pnpm exec playwright install chromium
pnpm run test:browser
pnpm build
```

The browser tests start the dev server or reuse one on port 5173. Set `BROWSER_CHANNEL=chrome` to use an installed Chrome instead. The Cloudflare build compiles the Worker and static files and builds the Docker image, including the Rust library tests. It does not deploy.

## Command line installation

Install [uv](https://docs.astral.sh/uv/getting-started/installation/) and run this in the repository to install dependencies

```bash
uv sync --locked
```

Runs offline once installed

## Fastest standalone command

With [Rust and Cargo](https://rustup.rs/) installed, build once and call the executable directly for each query.

```bash
uv run --locked python build_native.py
echo "東京都に行った。" | ./target/release/vertical-writing 3
```

Keep `vertical-writing.dict` (73.1 MiB) and `vertical-writing.unk` (1.8 KiB) beside the executable. The native CLI and service memory-map the compact dictionary. The service verifies it on startup with a bounded read buffer. The installed Python dictionary stays unchanged.

## Compact Mode B dictionary

[The compiler](compact_dictionary.py) verifies the pinned SudachiDict-core and SudachiPy resources. It shares identical transition rows and columns, rewrites the unknown-word rules to use the new IDs, and shares word records and candidate lists. It keeps all indexed spellings, scores and candidate order. The trie is aligned so Sudachi can borrow it directly.

Use this file only for the formatter's Mode B word boundaries. The formatter reads surface text from the input. The compact records keep split widths and the data needed by the numeric joiner. They omit readings, lemmas, synonyms and Mode A splits. Compiling the dictionary takes more memory than serving it and happens offline. When upgrading Sudachi, recheck the binary layout, plugins, hashes and [boundary comparisons](test_dictionary.py).

## Optional Cloudflare Worker build

The default website still forwards to the Rust container. To build and test the same converter inside a local Worker, install the dependencies above and run these commands from the repository root.

```sh
rustup target add wasm32-unknown-unknown
uv run --locked python build_wasm.py
node_modules/.pnpm/workerd@*/node_modules/workerd/bin/workerd test test/wasm.capnp
```

[The Wasm build](build_wasm.py) stages a copy of Sudachi 0.6.11 under `target/wasm-build`, supplies its 32-bit hash seed, disables native plugin loading and embeds the remapped unknown-word rules. It writes `target/release/vertical-writing.wasm` and a separate `vertical-writing.dict`. The Wasm module caps linear memory at 104 MiB. [Cloudflare's 128 MB limit](https://developers.cloudflare.com/workers/platform/limits/#memory) includes JavaScript and Wasm in the same isolate.

For a Worker-only deployment, import the Wasm as a compiled module and store the dictionary in an [R2 bucket](https://developers.cloudflare.com/r2/api/workers/workers-api-reference/). The following example assumes a binding named `DICTIONARY` and a module in `worker/`. Call `forward` from the existing request validator.

```js
import module from "../target/release/vertical-writing.wasm";
import { createConverter } from "./wasm.mjs";

const getConverter = createConverter(module);

async function forward(env, body) {
  const converter = await getConverter(async () => {
    const object = await env.DICTIONARY.get("vertical-writing.dict");
    if (!object) throw new Error("Missing dictionary");
    return object.body;
  });
  const { text, height } = JSON.parse(body);
  return converter.convert(text, height);
}
```

Keep `getConverter` at module scope so concurrent first requests share one download. [The loader](worker/wasm.mjs) streams the bytes into their final Wasm allocation and checks SHA-256 before parsing. Calling `arrayBuffer()` on the object would hold a second 73.1 MiB copy. Each new isolate still needs the initial download. Check cold-start CPU time on the intended plan, especially with the [10 ms Free plan allowance](https://developers.cloudflare.com/workers/platform/limits/#cpu-time).

The [local test](test/wasm.mjs) uses a disk stream in place of R2. It checks concurrent initialization, rendering and input limits, then runs 200 conversions of 2,000 characters each. Linear memory reached 75.94 MiB after load and 86.06 MiB during the test. The test fails above 96 MiB. These measurements exclude the host runtime and JavaScript.

## Python usage

```bash
echo "これは日本語で書かれた文です。このプログラムはどの文を縦書きにできる機能を持っています" | uv run python main.py
て で ど こ 書 こ 
い き の の か れ 
ま る 文 プ れ は 
す 機 を ロ た 日 
　 能 縦 グ 文 本 
　 を 書 ラ で 語 
　 持 き ム す で 
　 っ に は 。
```

You can also specify the text height:

```bash
echo "これは日本語で書かれた文です。このプログラムはどの文を縦書きにできる機能を持っています" | uv run python main.py 5
ま を で 縦 は プ で 書 日 こ 
す 持 き 書 ど ロ す か 本 れ 
　 っ る き の グ 。 れ 語 は 
　 て 機 に 文 ラ こ た で 　 
　 い 能 　 を ム の 文 　
```

For sporadic calls in an existing Python process, keep the tokenizer and pass it to each call. This avoids process startup and dictionary initialization between requests.

```python
from main import load_model, make_text_vertical, parse_tokens

tokenizer = load_model()
words = list(parse_tokens("東京都に行った。", tokenizer))
vertical = make_text_vertical("東京都に行った。", 3, tokenizer)
```
