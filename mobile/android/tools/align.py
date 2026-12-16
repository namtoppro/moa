"""Keep non-compressed resource contents aligned before APK V2/V3 signing."""
import shutil
import struct
import sys
import zipfile

with zipfile.ZipFile(sys.argv[1]) as src, zipfile.ZipFile(sys.argv[2], 'w') as dst:
    for entry in src.infolist():
        with src.open(entry) as reader:
            entry.extra = b''
            if entry.compress_type == zipfile.ZIP_STORED:
                offset = dst.fp.tell() + 30 + len(entry.filename.encode('utf-8'))
                if offset % 4:
                    n = -offset % 4
                    entry.extra = struct.pack('<HH', 0xFFFF, n) + bytes(n)
            with dst.open(entry, 'w') as writer:
                shutil.copyfileobj(reader, writer, length=1024*1024)
