"""Build the offline CLI and prepare the shared compact Mode B dictionary."""

import subprocess
from importlib.resources import files
from pathlib import Path
from tempfile import TemporaryDirectory

from compact_dictionary import compile_dictionary

ROOT = Path(__file__).resolve().parent
RELEASE = ROOT / "target" / "release"


def prepare_dictionary() -> None:
    RELEASE.mkdir(parents=True, exist_ok=True)
    source = files("sudachidict_core").joinpath("resources", "system.dic")
    unknown = files("sudachipy").joinpath("resources", "unk.def").read_bytes()
    with TemporaryDirectory(dir=RELEASE) as temp:
        dest = Path(temp) / "vertical-writing.dict"
        rules = dest.with_suffix(".unk")
        with source.open("rb") as src, dest.open("wb") as out:
            rules.write_bytes(compile_dictionary(src, unknown, out))
        # Never modify a file that a running CLI might have mapped.
        rules.replace(RELEASE / rules.name)
        dest.replace(RELEASE / dest.name)


if __name__ == "__main__":
    subprocess.run(
        ["cargo", "build", "--release", "--locked", "--target-dir", "target"],
        cwd=ROOT,
        check=True,
    )
    prepare_dictionary()
