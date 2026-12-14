"""Build the standalone CLI and prepare its read-only Sudachi dictionary."""

import hashlib
import subprocess
from importlib.resources import files
from pathlib import Path
from tempfile import TemporaryDirectory

ROOT = Path(__file__).resolve().parent
RELEASE = ROOT / "target" / "release"

# SudachiDict-core 20260723 has its u32 trie at byte 71,613,178. Mapping
# the unchanged file contents two bytes into a page aligns the trie, so
# Sudachi can borrow it instead of copying 26 MiB on every invocation.
DICT_SHA256 = "53fa281d11eef3769712fe1c3c892117338f9892bee6daf4dad51daa5281bb6f"


def prepare_dictionary() -> None:
    source = files("sudachidict_core").joinpath("resources", "system.dic")
    with TemporaryDirectory(dir=RELEASE) as temp:
        dest = Path(temp) / "vertical-writing.dict"
        digest = hashlib.sha256()
        with source.open("rb") as src, dest.open("wb") as out:
            out.write(b"\0\0")
            while block := src.read(1024 * 1024):
                digest.update(block)
                out.write(block)
        if digest.hexdigest() != DICT_SHA256:
            raise ValueError("Expected the locked SudachiDict-core 20260723 dictionary")
        # Never modify a file that a running CLI might have mapped.
        dest.replace(RELEASE / dest.name)


if __name__ == "__main__":
    subprocess.run(
        ["cargo", "build", "--release", "--locked", "--target-dir", "target"],
        cwd=ROOT,
        check=True,
    )
    prepare_dictionary()
