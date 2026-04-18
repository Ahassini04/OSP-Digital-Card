#!/bin/bash
# Generate placeholder pass images using sips (built into macOS)
# Replace these with your actual logo/icon/strip images before production

DIR="$(cd "$(dirname "$0")/../pass-template/storeCard.pass" && pwd)"

# Create simple colored PNG placeholders using Python (available on macOS)
python3 << 'PYEOF'
import struct, zlib, os, sys

def create_png(width, height, r, g, b, filepath):
    """Create a simple solid-color PNG file."""
    def make_chunk(chunk_type, data):
        chunk = chunk_type + data
        return struct.pack('>I', len(data)) + chunk + struct.pack('>I', zlib.crc32(chunk) & 0xffffffff)

    header = b'\x89PNG\r\n\x1a\n'
    ihdr = make_chunk(b'IHDR', struct.pack('>IIBBBBB', width, height, 8, 2, 0, 0, 0))

    raw_data = b''
    for y in range(height):
        raw_data += b'\x00'  # filter byte
        for x in range(width):
            raw_data += bytes([r, g, b])

    idat = make_chunk(b'IDAT', zlib.compress(raw_data))
    iend = make_chunk(b'IEND', b'')

    with open(filepath, 'wb') as f:
        f.write(header + ihdr + idat + iend)

pass_dir = sys.argv[1] if len(sys.argv) > 1 else '.'

# Coffee brown color
R, G, B = 101, 67, 33

# icon.png - 29x29
create_png(29, 29, R, G, B, os.path.join(pass_dir, 'icon.png'))
# icon@2x.png - 58x58
create_png(58, 58, R, G, B, os.path.join(pass_dir, 'icon@2x.png'))
# logo.png - 160x50
create_png(160, 50, R, G, B, os.path.join(pass_dir, 'logo.png'))
# logo@2x.png - 320x100
create_png(320, 100, R, G, B, os.path.join(pass_dir, 'logo@2x.png'))
# strip.png - 375x123
create_png(375, 123, R, G, B, os.path.join(pass_dir, 'strip.png'))
# strip@2x.png - 750x246
create_png(750, 246, R, G, B, os.path.join(pass_dir, 'strip@2x.png'))

print("Placeholder images created successfully!")
PYEOF
python3 scripts/generate-placeholder-images.sh "$DIR" 2>/dev/null || python3 -c "
import struct, zlib, os

def create_png(width, height, r, g, b, filepath):
    def make_chunk(chunk_type, data):
        chunk = chunk_type + data
        return struct.pack('>I', len(data)) + chunk + struct.pack('>I', zlib.crc32(chunk) & 0xffffffff)
    header = b'\x89PNG\r\n\x1a\n'
    ihdr = make_chunk(b'IHDR', struct.pack('>IIBBBBB', width, height, 8, 2, 0, 0, 0))
    raw_data = b''
    for y in range(height):
        raw_data += b'\x00'
        for x in range(width):
            raw_data += bytes([r, g, b])
    idat = make_chunk(b'IDAT', zlib.compress(raw_data))
    iend = make_chunk(b'IEND', b'')
    with open(filepath, 'wb') as f:
        f.write(header + ihdr + idat + iend)

R, G, B = 101, 67, 33
pass_dir = '$DIR'
create_png(29, 29, R, G, B, os.path.join(pass_dir, 'icon.png'))
create_png(58, 58, R, G, B, os.path.join(pass_dir, 'icon@2x.png'))
create_png(160, 50, R, G, B, os.path.join(pass_dir, 'logo.png'))
create_png(320, 100, R, G, B, os.path.join(pass_dir, 'logo@2x.png'))
create_png(375, 123, R, G, B, os.path.join(pass_dir, 'strip.png'))
create_png(750, 246, R, G, B, os.path.join(pass_dir, 'strip@2x.png'))
print('Placeholder images created!')
"
