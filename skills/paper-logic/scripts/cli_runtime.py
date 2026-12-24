"""Check direct Mac executables and Node launchers without starting the provider."""
import os
from pathlib import Path
import re
import shutil
import sys


def _header(executable):
    if executable:
        path=Path(executable)
        try:
            if path.is_file():
                with path.open("rb") as stream:
                    return stream.read(2048)
        except OSError:
            pass  # Leave normal CLI error reporting in charge of unreadable files.
    return b""


def intel_only(executable):
    if sys.platform!="darwin" or os.uname().machine!="arm64":
        return False
    data=_header(executable)
    # npm commonly installs a short script starting with #!/usr/bin/env node.
    script=re.match(rb"#!\s*(?:/usr/bin/env\s+(?:-S\s+)?)?((?:/\S*/)?node)(?:\s|$)",data)
    if script:
        data=_header(shutil.which(os.fsdecode(script[1])))
    intel={7,0x01000007}  # CPU_TYPE_X86 and CPU_TYPE_X86_64
    if data[:4] in (b"\xce\xfa\xed\xfe",b"\xcf\xfa\xed\xfe"):
        return len(data)>=8 and int.from_bytes(data[4:8],"little") in intel
    # Standard Mach-O universal binaries have big-endian fat_arch[64] records.
    stride={b"\xca\xfe\xba\xbe":20,b"\xca\xfe\xba\xbf":32}.get(data[:4])
    if not stride:
        return False
    count=int.from_bytes(data[4:8],"big")
    return 0<count<=(len(data)-8)//stride and all(
        int.from_bytes(data[i:i+4],"big") in intel for i in range(8,8+count*stride,stride))
