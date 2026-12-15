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

Keep `vertical-writing.dict` beside the executable. The build checks the pinned dictionary's SHA-256 and creates a separate 207 MiB copy with two leading padding bytes. This aligns the dictionary's lookup table in memory, saving a 26 MiB copy at each startup. The installed dictionary stays unchanged. Recheck the alignment and checksum when upgrading SudachiDict.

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
