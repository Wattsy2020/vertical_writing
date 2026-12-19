# Tategaki · 縦書き

Converts Japanese text into column form so it reads from top to bottom, right to left, without splitting up any words. It accomplishes this using a dictionary and algorithms (from Sudachi) to analyse the structure of a Japanese sentence. The website is available at https://tategaki.liam-watts271.workers.dev/

## How to use the CLI

Install [uv](https://docs.astral.sh/uv/getting-started/installation/), clone the repository, and install the dependencies with

```bash
uv sync --locked
```

Run the CLI using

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
