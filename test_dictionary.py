"""Compare Mode B boundaries with the original, unmodified SudachiDict."""
import json
import mmap
import random
import unittest
from importlib.resources import files
from pathlib import Path

from sudachipy import Dictionary

from compact_dictionary import DIMENSIONS, MATRIX, U32, length, lexicon_layout

COMPACT = Path(__file__).resolve().parent / "target/release/vertical-writing.dict"
CASES = (
    "国立国語研究所で日本経済新聞を読んだ。",
    "国際連合の安全保障理事会と東京都の外国人参政権について聞いた。",
    "㍻や①㊥",
    "合計12,345.67円です。",
    "２０２５年の春、八十八万円を払った。",
    "東京都に行った。",
    "田中さんが東京で本を買った。",
    "ｽｰﾊﾟｰﾏｰｹｯﾄへ行く",
    "今日(きょう)は漢字（かんじ）で書く",
    "㌔㍍と①と㈱…あの…",
    "あ…い…う…",
    "犬🐶は空飛ぶ◯⚪︎猫…！",
    "すもももももももものうち。",
    "ＡＢＣ１２３テスト",
    "２０２６年１２月１４日",
    "にほんごを\u3000かき ます",
    "京都大学",
    "京都府京都市",
    "自然言語処理",
    "観覧車",
    "㍻",
    "\u3000",
    " ",
    "テスト",
    "日本語",
    "すごーーーい〜〜",
    "𠮷𠮷",
    "🥖🙂",
    "iPhone 17",
    "x",
    "1,234.5",
    "１２，３４５．６７",
    "東京の今日は犬",
    "区",
    "円",
    "一",
    "第",
    "００",
    "…",
    "ɑ",
    "A",
    "3",
    "4",
    ",",
    ".",
    "百",
    "十",
    "千",
    "〇",
    "1",
    "万円",
    "二千三百十六万五千",
    "東京都市大学",
    "αβγΔ",
    "漢字",
    "京都と北海道のある地域",
)


@unittest.skipUnless(COMPACT.exists(), "Build the compact dictionary first")
class DictionaryTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        config = json.loads(files("sudachipy").joinpath("resources/sudachi.json").read_text())
        config["oovProviderPlugin"][0]["unkDef"] = str(COMPACT.with_suffix(".unk"))
        config["oovProviderPlugin"][1].update(leftId=1, rightId=1)
        cls.original = Dictionary().create(mode="B")
        cls.compact = Dictionary(dict=str(COMPACT), config=json.dumps(config)).create(
            mode="B", fields={"pos", "normalized_form"}
        )

    def compare(self, text):
        expected = [token.surface() for token in self.original.tokenize(text)]
        actual = [token.surface() for token in self.compact.tokenize(text)]
        self.assertEqual(actual, expected, text)

    def test_mixed_text(self):
        for text in CASES:
            self.compare(text)
        rng = random.Random(1240)
        for _ in range(20_000):
            self.compare("".join(rng.choices(CASES, k=rng.randint(1, 12))))

    def test_sampled_dictionary_words_in_context(self):
        source = files("sudachidict_core").joinpath("resources/system.dic")
        with source.open("rb") as f, mmap.mmap(f.fileno(), 0, access=mmap.ACCESS_READ) as data:
            width, height = DIMENSIONS.unpack_from(data, MATRIX)
            trie = MATRIX + DIMENSIONS.size + 2 * width * height
            _, _, count, offsets = lexicon_layout(data, trie)
            rng = random.Random(1240)

            def surface():
                entry = U32.unpack_from(data, offsets + 4 * rng.randrange(count))[0]
                size, start = length(data, entry)
                return data[start : start + 2 * size].decode("utf-16le")

            for _ in range(100_000):
                self.compare(f"{surface()}で{surface()}を見つけた。")


if __name__ == "__main__":
    unittest.main()
