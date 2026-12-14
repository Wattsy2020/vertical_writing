from __future__ import annotations

import sys
from collections.abc import Iterator
from itertools import zip_longest
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from sudachipy import Tokenizer

DEFAULT_TEXT_HEIGHT = 8


def load_model() -> Tokenizer:
    """Create a reusable tokenizer with the same boundaries as ja_ginza_electra."""
    from sudachipy import Dictionary, SplitMode

    # Sudachi's numeric joiner reads both fields, even for surface-only output.
    return Dictionary(dict="core").create(
        mode=SplitMode.C, fields={"pos", "normalized_form"}
    )


def parse_tokens(text: str, nlp: Tokenizer) -> Iterator[str]:
    """Yield the original spellings, matching spaCy's Japanese token.orth_."""
    gap_start = None
    for token in nlp.tokenize(text):
        word = token.surface()
        if not word:
            continue
        if word.isspace():
            if gap_start is None:
                gap_start = token.begin()
                # spaCy attaches one ASCII space to the preceding word as
                # whitespace_, then emits the rest of the gap as one token.
                if gap_start and word == " ":
                    gap_start += 1
            continue
        if gap_start is not None:
            if gap_start < token.begin():
                yield text[gap_start : token.begin()]
            gap_start = None
        yield word
    if gap_start is not None and gap_start < len(text):
        yield text[gap_start:]


def make_text_vertical(text: str, text_height: int, nlp: Tokenizer | None = None) -> str:
    """Fill columns from right to left, keeping each word in one column."""
    if len(text) <= text_height and " " not in text:
        return "".join(char + " \n" for char in text)

    if nlp is None:
        nlp = load_model()
    columns = [""]
    for word in parse_tokens(text, nlp):
        if len(columns[-1]) + len(word) > text_height:
            columns.append("")
        columns[-1] += word

    # Overlong words extend the output beyond the requested height.
    rows = zip_longest(*reversed(columns), fillvalue="　")
    return "".join(" ".join(row) + " \n" for row in rows)


def get_text_height_arg() -> int:
    if len(sys.argv) < 2 or not sys.argv[1].isdecimal():
        return DEFAULT_TEXT_HEIGHT
    return int(sys.argv[1]) or DEFAULT_TEXT_HEIGHT


if __name__ == "__main__":
    print(make_text_vertical(input(), get_text_height_arg()))
