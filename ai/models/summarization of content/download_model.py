import requests
import os
import time

url = "https://huggingface.co/Qwen/Qwen3-4B-GGUF/resolve/main/Qwen3-4B-Q6_K.gguf"
output = "./models/Qwen3-4B-Q6_K.gguf"
os.makedirs("./models", exist_ok=True)

attempt = 0
while True:
    attempt += 1
    sz = os.path.getsize(output) if os.path.exists(output) else 0
    hdrs = {"Range": f"bytes={sz}-"} if sz > 0 else {}

    try:
        print(f"\n[Attempt {attempt}] Resuming from {sz / 1024**2:.1f} MB...")
        r = requests.get(url, headers=hdrs, stream=True, timeout=60)

        if r.status_code not in (200, 206):
            print(f"HTTP {r.status_code} — aborting.")
            break

        content_length = r.headers.get("Content-Length", 0)
        total = sz + int(content_length) if content_length else 0
        mode = "ab" if sz > 0 else "wb"

        with open(output, mode) as f:
            for chunk in r.iter_content(chunk_size=1024 * 1024):
                if chunk:
                    f.write(chunk)
                    sz += len(chunk)
                    pct = sz / total * 100 if total else 0
                    print(
                        f"\r  {sz/1024**3:.3f} / {total/1024**3:.3f} GB  ({pct:.1f}%)",
                        end="",
                        flush=True,
                    )

        print("\nDownload complete!")
        break

    except KeyboardInterrupt:
        print("\nInterrupted by user.")
        break
    except Exception as e:
        print(f"\nError: {type(e).__name__}: {e}")
        print("   Retrying in 5 seconds...")
        time.sleep(5)
