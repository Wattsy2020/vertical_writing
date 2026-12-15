"""Compile SudachiDict-core 20260723 for Mode B surface boundaries only.

Keep the original double-array trie and all its candidates in tie-break order.
Only use the output for segmentation. Readings, lemmas, synonyms and other
unused annotations are removed.
"""

from array import array
import hashlib
import mmap
from struct import Struct

# Pinned because both the format and the fields consumed by the tokenizer matter.
SOURCE_HASH = "53fa281d11eef3769712fe1c3c892117338f9892bee6daf4dad51daa5281bb6f"
UNKNOWN_HASH = "4e8c4c15e18af6a9fc5d636e3dc73fde55d50941b93a6c8835d4653d3f54ba79"
U32 = Struct("<I")
PARAM = Struct("<HHh")
DIMENSIONS = Struct("<HH")
# After the header and POS strings, verified by SOURCE_HASH.
MATRIX = 68_448


def unique_ids(keys, priority):
    """Number identical vectors together. Keep BOS/EOS at 0 and fallback at 1."""
    values = {}
    ids = [0] * len(keys)
    for i in [*priority, *range(len(keys))]:
        ids[i] = values.setdefault(keys[i], len(values))
    return ids


def compact_matrix(source, unknown, out):
    width, height = DIMENSIONS.unpack_from(source, MATRIX)
    start = MATRIX + DIMENSIONS.size
    end = start + 2 * width * height
    costs = source[start:end]
    stride = 2 * width
    rules = [line.split(",") for line in unknown.decode().splitlines()]
    # Sudachi 0.6.11 indexes costs[following.left_id][preceding.right_id].
    # Reserve low IDs for the OOV providers, which check both dimensions.
    priority = [0, 5968, *(int(row[1]) for row in rules)]
    left = unique_ids(
        [costs[i : i + stride] for i in range(0, len(costs), stride)], priority
    )
    right = unique_ids(
        [costs[i::stride] + costs[i + 1 :: stride] for i in range(0, stride, 2)],
        priority,
    )
    if (left[5968], right[5968]) != (1, 1):
        raise ValueError("Unexpected fallback connection IDs")
    for rule in rules:
        rule[1], rule[2] = str(left[int(rule[1])]), str(right[int(rule[2])])
    remapped = "".join(",".join(row) + "\n" for row in rules).encode()

    # Keep the following u32 trie naturally aligned by rounding up its stride.
    cols, rows = (max(right) + 2) & ~1, max(left) + 1
    matrix = bytearray(rows * cols * 2)
    # Project one representative of each column, then one of each row.
    narrow = bytearray(height * cols * 2)
    for i, j in enumerate(right):
        for byte in (0, 1):
            narrow[2 * j + byte :: 2 * cols] = costs[2 * i + byte :: stride]
    row_bytes = 2 * cols
    for i, j in enumerate(left):
        row = narrow[i * row_bytes : (i + 1) * row_bytes]
        matrix[j * row_bytes : (j + 1) * row_bytes] = row
    out.write(source[:MATRIX])
    out.write(DIMENSIONS.pack(cols, rows))
    out.write(matrix)
    return end, left, right, remapped


def length(data, offset):
    """Sudachi lengths are one byte, or two big-endian bytes with the high bit set."""
    n = data[offset]
    if n < 128:
        return n, offset + 1
    return ((n & 127) << 8) | data[offset + 1], offset + 2


# JoinNumericPlugin only accepts these characters. Everything else fails
# NumericParser.append immediately. Keep any possible numeric prefix intact.
NUMERIC = {c.encode("utf-16le") for c in "0123456789.,〇一二三四五六七八九十百千万億兆"}


def word_info(data, offset):
    size, start = length(data, offset)
    end = start + 2 * size
    head, pos = length(data, end)
    n, norm = length(data, pos + 2)
    value = data[norm : norm + 2 * n] if n else data[start:end]
    if value[:2] not in NUMERIC:
        value = b"?\0"
    reading, tail = length(data, norm + 2 * n + 4)  # skip lemma ID
    a = tail + 2 * reading
    b = a + 1 + 4 * data[a]
    return head, data[pos : pos + 2], value, data[b : b + 1 + 4 * data[b]]


def encode_length(n):
    return bytes([n]) if n < 128 else (n | 0x8000).to_bytes(2, "big")


def info_record(head, pos, value, splits):
    size = encode_length(len(value) // 2)
    # Use the surface as the normalized form, no lemma, no reading or A split.
    return (
        size + value + encode_length(head) + pos + b"\0" + b"\xff" * 4
        + b"\0\0" + splits + b"\0\0"
    )


def lexicon_layout(data, trie):
    ids = trie + 4 + 4 * U32.unpack_from(data, trie)[0]
    params = ids + 4 + U32.unpack_from(data, ids)[0]
    count = U32.unpack_from(data, params)[0]
    offsets = params + 4 + PARAM.size * count
    return ids, params, count, offsets


def compact_lexicon(data, trie, left, right, out):
    ids, params, count, offsets = lexicon_layout(data, trie)

    # B splits only read the subword byte widths. Give each width one
    # dedicated record, so compounds with the same shape can share a split.
    starts = data[offsets : offsets + 4 * count]
    lengths = array("H", [0]) * count
    for i, (p,) in enumerate(U32.iter_unpack(starts)):
        n, start = length(data, p)
        lengths[i] = length(data, start + 2 * n)[0]
    max_width = max(lengths)

    records = {}
    index = {}
    costs = bytearray()
    info_offsets = array("I")
    infos = bytearray()

    def intern(param, record):
        info = records.get(record)
        if info is None:
            info = records[record] = len(infos)
            infos.extend(record)
        key = (param, info)
        if key not in index:
            index[key] = len(info_offsets)
            info_offsets.append(info)
            costs.extend(param)
        return index[key]

    for width in range(max_width + 1):
        intern(bytes(6), info_record(width, bytes(2), b"?\0", b"\0"))
    word_ids = array("I")
    for i, (p,) in enumerate(U32.iter_unpack(starts)):
        left_id, right_id, cost = PARAM.unpack_from(data, params + 4 + i * PARAM.size)
        if left_id == 0xFFFF:  # Unindexed entries can only be referenced by splits.
            word_ids.append(lengths[i])
            continue
        head, pos, value, splits = word_info(data, p)
        if splits[0]:
            splits = splits[:1] + b"".join(
                U32.pack(lengths[w]) for (w,) in U32.iter_unpack(splits[1:])
            )
        param = PARAM.pack(left[left_id], right[right_id], cost)
        word_ids.append(intern(param, info_record(head, pos, value, splits)))

    del index, records
    write_trie(data, trie, ids, word_ids, max_width, out)
    out.write(U32.pack(len(info_offsets)))
    out.write(costs)
    base = out.tell() + 4 * len(info_offsets)
    out.write(b"".join(U32.pack(base + offset) for offset in info_offsets))
    out.write(infos)
    print(f"{count:,} original entries, {len(info_offsets):,} shared records")


def write_trie(data, trie, ids, word_ids, max_width, out):
    # Leaf units in Sudachi's double-array trie have bit 31 set. The low
    # bits hold a byte offset to a count-prefixed list of candidate IDs.
    # Intern identical lists without changing a single prefix or tie-break.
    leaves = {}
    table = bytearray()
    trie_bytes = bytearray(data[trie:ids])
    for i in range(4, len(trie_bytes), 4):
        unit = U32.unpack_from(trie_bytes, i)[0]
        if not unit & 0x80000000:
            continue
        p = ids + 4 + (unit & 0x7FFFFFFF)
        candidates = bytearray([data[p]])
        for j in range(p + 1, p + 1 + 4 * data[p], 4):
            mapped = word_ids[U32.unpack_from(data, j)[0]]
            if mapped <= max_width:
                raise ValueError("Unindexed candidate in trie")
            candidates.extend(U32.pack(mapped))
        key = bytes(candidates)
        if key not in leaves:
            leaves[key] = len(table)
            table.extend(key)
        U32.pack_into(trie_bytes, i, 0x80000000 | leaves[key])
    out.write(trie_bytes)
    if len(table) % 2:
        table.append(0)  # Align the i16 word parameters.
    out.write(U32.pack(len(table)))
    out.write(table)


def compile_dictionary(source, unknown, out):
    with mmap.mmap(source.fileno(), 0, access=mmap.ACCESS_READ) as data:
        if (
            hashlib.sha256(data).hexdigest() != SOURCE_HASH
            or hashlib.sha256(unknown).hexdigest() != UNKNOWN_HASH
        ):
            raise ValueError("Expected the locked SudachiDict-core and SudachiPy resources")
        trie, left, right, rules = compact_matrix(data, unknown, out)
        compact_lexicon(data, trie, left, right, out)
        return rules
