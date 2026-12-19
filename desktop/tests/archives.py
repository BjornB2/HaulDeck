"""Verify the bundled site and runtime artifacts in each release archive."""
from pathlib import Path
import sys
import tarfile
import zipfile

site = Path("..")
files = [site/"index.html",site/"service-worker.js"]
for name in ("assets","public"):
    files.extend(f for f in (site/name).rglob("*") if f.is_file() and not f.name.startswith("."))
for target in ("macOS-x64","macOS-arm64","Windows-x64","Linux-x64"):
    name = "HaulDeck-" + target
    root = Path(sys.argv[1])
    if target.startswith("Linux"):
        archive = tarfile.open(root/(name+".tar.gz"))
        paths = archive.getnames()
        def read(p):
            return archive.extractfile(p).read()
    else:
        archive = zipfile.ZipFile(root/(name+".zip"))
        paths = archive.namelist()
        read = archive.read
    assert any(p.endswith("/LICENSES.chromium.html") for p in paths)
    executable = "/HaulDeck.exe" if target.startswith("Windows") else "/HaulDeck"
    assert any(p.endswith(executable) for p in paths)
    import tempfile,subprocess
    with tempfile.TemporaryDirectory() as temp:
        path = Path(temp)/"app.asar"
        path.write_bytes(read(next(p for p in paths if p.endswith("/app.asar"))))
        subprocess.run(["node","--input-type=module","-e",'import {extractAll} from "@electron/asar"; extractAll(process.argv[1],process.argv[2])',str(path),temp],check=True)
        for source in files:
            assert (Path(temp)/"site"/source.relative_to(site)).read_bytes() == source.read_bytes(), (name, source)
        print(target, len(files), "files verified")
    archive.close()
