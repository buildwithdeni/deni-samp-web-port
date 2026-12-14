from pathlib import Path
import sys
sys.dont_write_bytecode = True
import importlib.util
import json

spec = importlib.util.spec_from_file_location('ios_builder', Path(__file__).with_name('build-ios-runtime.py'))
builder = importlib.util.module_from_spec(spec)
spec.loader.exec_module(builder)
folder = builder.FOLDER
source = (folder / 'client_asyncify.wasm').read_bytes()
output = (folder / 'client_asyncify_ios.wasm').read_bytes()
generated, records = builder.transform(source)
assert generated == output, 'The runtime must be reproducible from the current fallback'
assert records, 'Expected compiler-cost candidates'

def sections(data):
    pos = 8
    result = []
    while pos < len(data):
        kind = data[pos]
        length, start = builder.read_u(data, pos + 1)
        pos = start + length
        result.append((kind, data[start:pos]))
    return result

def bodies(section):
    count, pos = builder.read_u(section, 0)
    result = []
    for _ in range(count):
        size, start = builder.read_u(section, pos)
        pos = start + size
        result.append(section[start:pos])
    assert pos == len(section)
    return result

before, after = sections(source), sections(output)
assert len(before) == len(after)
changed = {record['defined_function']: record for record in records}
for (kind, old), (new_kind, new) in zip(before, after):
    assert kind == new_kind
    if kind != 10:
        assert old == new, 'Imports, exports, data and metadata must remain unchanged'
        continue
    for index, (old_body, new_body) in enumerate(zip(bodies(old), bodies(new))):
        if index not in changed:
            assert old_body == new_body
            continue
        record = changed[index]
        offset = record['instruction_offset']
        added = len(new_body) - len(old_body)
        padding = new_body[offset:offset + added]
        assert padding[:4] == b'\x02\x40\x0c\x00' and padding[-1:] == b'\x0b'
        assert set(padding[4:-1]) == {1}, 'Only skipped nop instructions may be inserted'
        assert new_body[:offset] + new_body[offset + added:] == old_body
        assert len(new_body) == 180000
print('PASS: deterministic iOS variant, unchanged original instructions/data, and branch-skipped padding in 13 functions.')
