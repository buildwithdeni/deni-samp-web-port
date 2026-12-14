"""Avoid WebKit's costly optimizing tier for large Asyncify functions.

Based on WebKit bug 304810 and its compiler-memory reproducer. Insert an
unconditional branch over unreachable padding after local declarations; all
original instructions, function indices, imports, exports and data stay intact.
"""
from pathlib import Path
import hashlib
import json

ROOT = Path(__file__).resolve().parent.parent
FOLDER = ROOT / 'public/b/42d7f764c922'

def read_u(data, pos):
    value = shift = 0
    while True:
        byte = data[pos]
        pos += 1
        value |= (byte & 127) << shift
        if byte < 128:
            return value, pos
        shift += 7

def encode(value):
    result = bytearray()
    while True:
        byte = value & 127
        value >>= 7
        result.append(byte | (128 if value else 0))
        if not value:
            return bytes(result)

def transform(source):
    result = bytearray(source[:8])
    pos = 8
    records = []
    while pos < len(source):
        start = pos
        section = source[pos]
        size, data = read_u(source, pos + 1)
        pos = data + size
        if section != 10:
            result.extend(source[start:pos])
            continue
        count, cursor = read_u(source, data)
        payload = bytearray(encode(count))
        for index in range(count):
            length, body_start = read_u(source, cursor)
            cursor = body_start + length
            body = source[body_start:cursor]
            if 40000 < length < 160000:
                locals_count, instruction_start = read_u(body, 0)
                for _ in range(locals_count):
                    _, instruction_start = read_u(body, instruction_start)
                    # This build uses numeric local types, encoded in one byte.
                    assert body[instruction_start] in (0x7f, 0x7e, 0x7d, 0x7c, 0x7b)
                    instruction_start += 1
                # block; br 0; unreachable nops; end. No padding executes.
                padding = b'\x02\x40\x0c\x00' + b'\x01' * (180000 - length - 5) + b'\x0b'
                body = body[:instruction_start] + padding + body[instruction_start:]
                records.append({'defined_function': index, 'before_bytes': length, 'after_bytes': len(body), 'instruction_offset': instruction_start})
            payload.extend(encode(len(body)))
            payload.extend(body)
        assert cursor == pos
        result.extend(b'\x0a' + encode(len(payload)) + payload)
    return bytes(result), records

if __name__ == '__main__':
    source = (FOLDER / 'client_asyncify.wasm').read_bytes()
    output, records = transform(source)
    (FOLDER / 'client_asyncify_ios.wasm').write_bytes(output)
    manifest = {
        'source': 'client_asyncify.wasm', 'output': 'client_asyncify_ios.wasm',
        'source_sha256': hashlib.sha256(source).hexdigest(),
        'output_sha256': hashlib.sha256(output).hexdigest(),
        'reference': 'https://bugs.webkit.org/show_bug.cgi?id=304810#c11',
        'changes': records,
    }
    (FOLDER / 'ios-compiler-compatibility.json').write_text(json.dumps(manifest, indent=2) + '\n')
    print(f'Built iOS runtime: {len(records)} functions padded, {len(output) - len(source):,} additional bytes.')
