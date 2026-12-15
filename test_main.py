import os
import subprocess
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

import main

ROOT = Path(__file__).resolve().parent
NATIVE = ROOT / "target" / "release" / ("vertical-writing.exe" if os.name == "nt" else "vertical-writing")
EXAMPLE = "これは日本語で書かれた文です。このプログラムはどの文を縦書きにできる機能を持っています"

# Original GiNZA examples, with compound boundaries updated for Sudachi Mode B.
TOKENS = {
    "国立国語研究所で東京都の外国人参政権について聞いた。": [
        "国立", "国語", "研究所", "で", "東京都", "の", "外国人", "参政権", "に", "つい", "て", "聞い", "た", "。"
    ],
    "すもももももももものうち。": ["すもも", "も", "もも", "も", "もも", "の", "うち", "。"],
    "犬が走る。猫も走る！なぜ？": ["犬", "が", "走る", "。", "猫", "も", "走る", "！", "なぜ", "？"],
    "今日(きょう)は漢字（かんじ）で書く": ["今日(きょう)", "は", "漢字（かんじ）", "で", "書く"],
    "㌔㍍と①と㈱…あの…": ["㌔㍍", "と", "①", "と", "㈱", "…", "あの", "…"],
    "二百三十万1234円で１０，０００円": ["二百三十万1234", "円", "で", "１０，０００", "円"],
    "合計12,345.67円です。": ["合計", "12,345.67", "円", "です", "。"],
    "赤茶𠮷野家🍚👩‍💻": ["赤茶", "𠮷", "野家", "🍚👩‍💻"],
    "iPhone 17 Proを3台注文した。": ["iPhone", "17", "Pro", "を", "3", "台", "注文", "し", "た", "。"],
    "a b　c  d   e 　f　 g": ["a", "b", "　", "c", " ", "d", "  ", "e", "　", "f", "　 ", "g"],
    "  猫  ": ["  ", "猫", " "],
    "a \t b   z": ["a", "\t ", "b", "  ", "z"],
    "  　": ["  　"],
    "": [],
}


class VerticalWritingTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tokenizer = main.load_model()

    def test_ginza_boundaries(self):
        for text, expected in TOKENS.items():
            with self.subTest(text=text):
                self.assertEqual(list(main.parse_tokens(text, self.tokenizer)), expected)

    def test_columns(self):
        for text, height, expected in [
            (EXAMPLE, 8, (
                "て で ど こ 書 こ \nい き の の か れ \nま る 文 プ れ は \nす 機 を ロ た 日 \n"
                "　 能 縦 グ 文 本 \n　 を 書 ラ で 語 \n　 持 き ム す で \n　 っ に は 。 　 \n"
            )),
            ("東京都に行った。", 3, "た に 東 \n。 行 京 \n　 っ 都 \n"),
            ("東京都", 2, "東 　 \n京 　 \n都 　 \n"),
            ("犬  鳥 猫 ", 8, "犬 \n  \n鳥 \n猫 \n"),
            ("", 8, ""),
        ]:
            with self.subTest(text=text, height=height):
                self.assertEqual(main.make_text_vertical(text, height, self.tokenizer), expected)

    def test_single_column_needs_no_tokenizer(self):
        with patch("main.load_model", side_effect=AssertionError):
            self.assertEqual(main.make_text_vertical("猫です。", 4), "猫 \nで \nす \n。 \n")

    def test_cli(self):
        for args, height in [([], 8), (["0"], 8), (["bad"], 8), (["５"], 5)]:
            with self.subTest(args=args):
                expected = main.make_text_vertical(EXAMPLE, height, self.tokenizer) + "\n"
                commands = [[sys.executable, ROOT / "main.py"]]
                if NATIVE.exists():
                    commands.append([NATIVE])
                for command in commands:
                    result = subprocess.check_output(
                        command + args, input=EXAMPLE + "\nignored\n", text=True
                    )
                    self.assertEqual(result, expected)

    @unittest.skipUnless(NATIVE.exists(), "Run build_native.py to test the Rust CLI")
    def test_native_matches_python(self):
        for text in TOKENS:
            for height in (1, 5, 8):
                with self.subTest(text=text, height=height):
                    expected = main.make_text_vertical(text, height, self.tokenizer) + "\n"
                    result = subprocess.check_output(
                        [NATIVE, str(height)], input=text + "\n", text=True
                    )
                    self.assertEqual(result, expected)
