"""Measure one request per fresh process, or a reusable tokenizer with no CLI arguments."""

import resource
import subprocess
import sys
from statistics import median
from time import perf_counter_ns

TEXT = "これは日本語で書かれた文です。このプログラムはどの文を縦書きにできる機能を持っています"


def benchmark(command: list[str]) -> None:
    if command:
        data = (TEXT + "\n").encode()

        def query():
            return subprocess.check_output(command, input=data)

        runs = 11
        who = resource.RUSAGE_CHILDREN
    else:
        import main

        tokenizer = main.load_model()

        def query():
            return main.make_text_vertical(TEXT, 8, tokenizer)

        runs = 101
        who = resource.RUSAGE_SELF

    reference = query()  # Prime file caches before timing.
    timings = []
    for _ in range(runs):
        start = perf_counter_ns()
        result = query()
        timings.append((perf_counter_ns() - start) / 1_000_000)
        if result != reference:
            raise ValueError("Inconsistent output")
    rss = resource.getrusage(who).ru_maxrss / (1024**2 if sys.platform == "darwin" else 1024)
    print(f"{runs} single queries, median {median(timings):.3f} ms, peak RSS {rss:.1f} MiB")


if __name__ == "__main__":
    benchmark(sys.argv[1:])
