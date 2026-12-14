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

## Segmentation and performance

The original [GiNZA](https://github.com/megagonlabs/ginza) pipeline (`ja_ginza_electra` 5.2.0) used [Sudachi](https://github.com/WorksApplications/sudachi.rs) mode C to set word boundaries before ELECTRA ran. Its compound splitter was disabled. The formatter only read the original token text, so running the transformer, parser and entity recognizer added work without changing the columns. Both implementations now call Sudachi 0.6.11 directly with SudachiDict-core 20260723 and reproduce spaCy's whitespace handling. A line that fits in one column and contains no ASCII spaces bypasses segmentation.

On an Apple Silicon Mac, using the 43-character example above at height 8, both replacements matched the previous output. Across 147 inputs at five heights, all 735 layouts matched the original formatter.

| Execution | Median per query | Peak resident memory |
| --- | ---: | ---: |
| Original GiNZA + ELECTRA CLI | 2,262 ms | 1,260 MiB |
| Python CLI | 47.7 ms | 78.6 MiB |
| Rust release CLI | 5.76 ms | 11.7 MiB |
| Python call with tokenizer loaded | 0.027 ms | 81.8 MiB |

Each CLI measurement includes launching a fresh process, reading one line, formatting, printing and exiting. Timings are medians over 11 launches after one untimed run, with local files cached and the original model offline. The last row measures 101 individual calls in one process, excluding startup. Peak memory includes the loaded tokenizer. Results vary with the machine and filesystem cache.

Run the regression tests and repeat the measurements on macOS or Linux after building the native command. Without a native build the tests cover Python only.

```bash
.venv/bin/python -m unittest -v
.venv/bin/python benchmark.py .venv/bin/python main.py
.venv/bin/python benchmark.py ./target/release/vertical-writing
.venv/bin/python benchmark.py
```
