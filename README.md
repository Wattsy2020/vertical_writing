A small program to convert Japanese text into top-to-bottom, left-to-right format. It uses an NLP model to split the text into words so that words aren't split between columns.

## Installation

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
