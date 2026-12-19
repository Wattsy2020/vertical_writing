# Tategaki · 縦書き

Convert Japanese into plain text that reads down each column, from right to left. Sudachi Mode B keeps words together. The website accepts multiple lines, starts a column for each line break and preserves blank lines. A word can extend beyond the selected height.

## Website

The interface uses the first English or Japanese language in the browser’s preference list and defaults to English. Use **日本語** or **English** in the header to switch without losing your text or result. The browser remembers a manual choice in local storage when available.

The [deployment guide](DEPLOYMENT.md) covers Cloudflare Workers Builds from GitHub, private testing, publication and recovery. The default configuration keeps both the public address and preview URLs off.

Use Node.js 24.22 or newer in the 24.x line, pnpm 11.25.0, [uv](https://docs.astral.sh/uv/getting-started/installation/) and [Rust](https://rustup.rs/). Local development needs no Cloudflare sign-in.

```sh
rustup target add wasm32-unknown-unknown
pnpm install --frozen-lockfile
pnpm dev
```

Open the local URL printed by Vite. The dev, build and deploy commands build the Wasm converter and dictionary assets first. Restart the dev server after changing Rust or the dictionary compiler.

The browser sends JSON to `POST /api/convert` on the same origin. The Worker validates the input, limits requests and calls one named Durable Object running the Rust converter in WebAssembly. For example, the website converts `{"text":"犬\n東京都","height":2}` to two adjacent columns.

```text
東 犬
京
都
```

Copy preserves the padding spaces and newlines. Pasting into a proportional font can change the alignment. The command line tools retain their original single-line input and padding behavior.

The shared [limits](web/limits.json) allow 2,000 Unicode scalar values after line ending normalization, heights 1–40 (default 8), a 32 KiB request and 32,768 output cells. A long word can enlarge every column, so the converter checks the padded dimensions before rendering. The application keeps submitted text out of persistent storage, logs and caches.

## How the dictionary stays warm

[The Worker](worker/index.ts) routes all conversions and a [once-a-minute schedule](cloudflare.config.ts) to the same `Converter` object named `primary`. Each scheduled call renews a single 12-minute timer and makes sure the dictionary is ready. The timer bridges delayed or missed calls. The next scheduled call or conversion reloads after a restart. [Cloudflare can restart an object](https://developers.cloudflare.com/durable-objects/concepts/durable-object-lifecycle/) for deployments, runtime updates or relocation. See [operations and usage](DEPLOYMENT.md#usage-and-recovery) for the budget and checks.

[The build](build_wasm.py) adapts a staged copy of Sudachi 0.6.11 for 32-bit Wasm with built-in plugins. It embeds the remapped unknown-word rules and packages the dictionary as 19 static assets of at most 4 MiB each. [The loader](worker/wasm.mjs) streams each part directly from the assets binding into Wasm, then verifies SHA-256. The Worker handles external `/api/*` requests first and only exposes the conversion endpoint. Concurrent callers share initialization. No separate bucket or manual dictionary upload is needed.

The module caps linear memory at 104 MiB. The [workerd test](test/wasm.mjs) checks integrity, retries, concurrent initialization, output and the 96 MiB regression threshold. In local tests, Wasm used 75.94 MiB after loading and peaked at 86.06 MiB during 200 conversions of 2,000 characters each. [Cloudflare's isolate limit](https://developers.cloudflare.com/workers/platform/limits/#memory) also includes JavaScript.

## Check a change

```sh
pnpm run verify
pnpm build
pnpm run test:wasm
pnpm exec playwright install chromium
pnpm run test:browser
uv run --locked python build_native.py
cargo test --release --locked
uv run --locked python -m unittest -v
```

The browser tests start the dev server or reuse one on port 5173. Set `BROWSER_CHANNEL=chrome` to use an installed Chrome. They invoke the local schedule, wait through the usual idle hibernation window, then check two concurrent conversions. `pnpm build` creates the deployment package locally.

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

Keep `vertical-writing.dict` (73.1 MiB) and `vertical-writing.unk` (1.8 KiB) beside the executable. The offline CLI memory-maps the compact dictionary. The installed Python dictionary stays unchanged.

## Compact Mode B dictionary

[The compiler](compact_dictionary.py) verifies the pinned SudachiDict-core and SudachiPy resources. It shares identical transition rows and columns, rewrites the unknown-word rules to use the new IDs, and shares word records and candidate lists. It keeps all indexed spellings, scores and candidate order. The trie is aligned so Sudachi can borrow it directly.

Use this file only for the formatter's Mode B word boundaries. The formatter reads surface text from the input. The compact records keep split widths and the data needed by the numeric joiner. They omit readings, lemmas, synonyms and Mode A splits. Compiling the dictionary takes more memory than serving it and happens offline. When upgrading Sudachi, recheck the binary layout, plugins, hashes and [boundary comparisons](test_dictionary.py).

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
