from pathlib import Path
import shutil
import zipfile

ROOT = Path(__file__).resolve().parents[1]
for target in (ROOT / "tests" / "native-install-output",):
    if target.exists():
        shutil.rmtree(target)
for target in (ROOT / "native-host" / "pi-bridge-launcher.sh", ROOT / "pi-models-check.txt"):
    if target.exists():
        target.unlink()

output = ROOT / "dist" / "page-lens-0.1.1.zip"
output.parent.mkdir(exist_ok=True)
with zipfile.ZipFile(output, "w", zipfile.ZIP_DEFLATED) as archive:
    for folder in ("page-lens", "native-host"):
        for file in sorted((ROOT / folder).rglob("*")):
            if file.is_file():
                archive.write(file, file.relative_to(ROOT))
with zipfile.ZipFile(output) as archive:
    assert archive.testzip() is None
print(f"已生成 {output.name}，共 {len(zipfile.ZipFile(output).namelist())} 个文件")
