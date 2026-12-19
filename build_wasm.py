"""Build the Worker's Wasm module and streamable dictionary assets."""

import json
from importlib.metadata import distribution
from pathlib import Path
import shutil
import subprocess

from build_native import ROOT, RELEASE, prepare_dictionary

TARGET = "wasm32-unknown-unknown"
STAGE = ROOT / "target" / "wasm-build"


def patch_loader(loader):
    """Keep the bundled plugin loader. Wasm has no native shared libraries."""
    code = loader.read_text()
    code = code.replace("use libloading::{Library, Symbol};", "type Library = ();")
    # Require the expected sections in the pinned version.
    start = code.index("#[cfg(any(target_os")
    end = code.index("impl<'a, 'b, T: PluginCategory + ?Sized> PluginLoader", start)
    code = code[:start] + code[end:]
    start = code.index("            // Otherwise treat name as DSO")
    end = code.index("            };", start)
    code = code[:start] + '''
            } else {
                return Err(SudachiError::PluginError(PluginError::InvalidDataFormat(
                    "Dynamic loading disabled".into(),
                )));
''' + code[end:]
    start = code.index("    fn resolve_dso_names")
    end = code.index("fn extract_plugin_class", start)
    loader.write_text(code[:start] + "}\n\n" + code[end:])


def patch_sudachi_warnings(src):
    """Make the borrowed return types in the staged 0.6.11 sources explicit."""
    for file, old, new in [
        ("analysis/mlist.rs", "Morpheme<T>", "Morpheme<'_, T>"),
        ("analysis/mlist.rs", "MorphemeIter<T>", "MorphemeIter<'_, T>"),
        ("analysis/mlist.rs", "Ref<str>", "Ref<'_, str>"),
        ("analysis/mlist.rs", "Ref<InputBuffer>", "Ref<'_, InputBuffer>"),
        ("analysis/morpheme.rs", "Ref<str>", "Ref<'_, str>"),
        ("dic/mod.rs", "SudachiResult<DictionaryLoader>", "SudachiResult<DictionaryLoader<'_>>"),
        ("dic/build/parse.rs", "DicWriteResult<Cow<str>>", "DicWriteResult<Cow<'_, str>>"),
        ("dic/character_category.rs", "CharCategoryIter", "CharCategoryIter<'_>"),
        ("dic/grammar.rs", "SudachiResult<Grammar>", "SudachiResult<Grammar<'_>>"),
        ("dic/grammar.rs", "&ConnectionMatrix", "&ConnectionMatrix<'_>"),
        ("dic/lexicon/mod.rs", "SudachiResult<Lexicon>", "SudachiResult<Lexicon<'_>>"),
    ]:
        path = src / file
        code = path.read_text()
        if f"-> {old} {{" not in code:
            raise ValueError(f"Unexpected Sudachi signature in {file}: {old}")
        path.write_text(code.replace(f"-> {old} {{", f"-> {new} {{"))

    # This private iterator is unused. Mode B splitting uses NodeSplitIterator.
    path = src / "dic/lexicon/word_infos.rs"
    code = path.read_text()
    start = code.index("struct SplitIter<'a>")
    end = "impl FusedIterator for SplitIter<'_> {}"
    code = code[:start] + code[code.index(end, start) + len(end):]
    code = code.replace("use std::iter::FusedIterator;\n\n", "")
    code = code.replace("use crate::dic::lexicon_set::LexiconSet;\n", "")
    path.write_text(code.rstrip() + "\n")


def stage_sudachi():
    command = [
        "cargo", "metadata", "--locked", "--format-version", "1", "--filter-platform", TARGET
    ]
    metadata = json.loads(subprocess.check_output(command, cwd=ROOT))
    package = next(p for p in metadata["packages"] if p["name"] == "sudachi")
    if package["version"] != "0.6.11":
        raise ValueError("Recheck the Wasm patches for this version of Sudachi")
    source = Path(package["manifest_path"]).parent.parent
    dest = STAGE / "upstream"
    shutil.copytree(
        source, dest, dirs_exist_ok=True, ignore=shutil.ignore_patterns(".git", "target")
    )
    shutil.copyfile(RELEASE / "vertical-writing.unk", dest / "resources/unk.def")

    # Sudachi 0.6.11 only defines SEED for 64-bit targets.
    src = dest / "sudachi/src"
    fx = src / "util/fxhash.rs"
    fx.write_text(fx.read_text() + '\n#[cfg(target_pointer_width = "32")]\n'
                  'const SEED: usize = SEED32 as usize;\n')
    patch_loader(src / "plugin/loader.rs")
    patch_sudachi_warnings(src)

    # Separate manifest keeps the patch and lockfile local to this build.
    manifest = (ROOT / "Cargo.toml").read_text().replace('default-run = "vertical-writing"', '')
    manifest += '''
[lib]
path = "../../src/lib.rs"
crate-type = ["cdylib"]

[patch."https://github.com/WorksApplications/sudachi.rs.git"]
sudachi = { path = "upstream/sudachi" }
'''
    (STAGE / "Cargo.toml").write_text(manifest)
    lock = (ROOT / "Cargo.lock").read_text().replace(f'source = "{package["source"]}"\n', '')
    (STAGE / "Cargo.lock").write_text(lock)


def build():
    stage_sudachi()
    # Reserve at least 24 MiB for JS and I/O outside Wasm linear memory.
    subprocess.run([
        "cargo", "rustc", "--locked", "--offline", "--release", "--target", TARGET,
        "--target-dir", str(ROOT / "target"), "--lib", "--",
        "-C", f"link-arg=--max-memory={104 * 1024 * 1024}",
    ], cwd=STAGE, check=True)
    wasm = ROOT / "target" / TARGET / "release" / "vertical_writing.wasm"
    shutil.copyfile(wasm, RELEASE / "vertical-writing.wasm")


def package_dictionary():
    # The assets binding serves these internally. External /api/* requests
    # go through the Worker, which only exposes POST /api/convert.
    directory = ROOT / "public/api/dictionary"
    directory.mkdir(parents=True, exist_ok=True)
    with (RELEASE / "vertical-writing.dict").open("rb") as source:
        part = 0
        while data := source.read(4 * 1024 * 1024):
            (directory / f"{part}.bin").write_bytes(data)
            part += 1
    for path in directory.glob("*.bin"):
        if path.stem.isdecimal() and int(path.stem) >= part:
            path.unlink()
    license_text = distribution("sudachidict-core").read_text("licenses/LICENSE-2.0.txt")
    if not license_text:
        raise ValueError("Missing dictionary license")
    (ROOT / "public/sudachi-license.txt").write_text(
        "SudachiDict-core 20260723 and Sudachi 0.6.11, Works Applications.\n"
        "Modified for Mode B segmentation and WebAssembly.\n" + license_text
    )


if __name__ == "__main__":
    prepare_dictionary()
    build()
    package_dictionary()
