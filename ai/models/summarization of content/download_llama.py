import urllib.request
import json
import zipfile
import io
import os

print("Fetching latest release info from llama.cpp...")
req = urllib.request.Request("https://api.github.com/repos/ggerganov/llama.cpp/releases/latest", headers={"User-Agent": "Mozilla/5.0"})
data = json.loads(urllib.request.urlopen(req).read().decode())

target_url = None
for asset in data["assets"]:
    name = asset["name"].lower()
    # We want win, bin, x64, but NONE of the advanced CPU extensions
    if "win" in name and "bin" in name and "avx" not in name and "vulkan" not in name and "cuda" not in name and "sycl" not in name and "rpc" not in name:
        target_url = asset["browser_download_url"]
        break

if not target_url:
    print("Could not find a no-AVX Windows binary!")
    exit(1)

print(f"Downloading {target_url} ...")
resp = urllib.request.urlopen(target_url)
print("Extracting zip...")
with zipfile.ZipFile(io.BytesIO(resp.read())) as z:
    z.extractall("llama_cli")

print("Done! llama-cli.exe should be in the llama_cli folder.")
