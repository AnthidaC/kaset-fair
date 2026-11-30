import argparse
import json
import os
import sys
from pathlib import Path

import cv2
import numpy as np
from gradio_client import Client, handle_file
from PIL import Image


def extract_first_image_path(res) -> str:
    if res is None:
        raise ValueError("Gradio result is None")
    if isinstance(res, str):
        if os.path.exists(res):
            return res
        raise FileNotFoundError(f"Returned path does not exist: {res}")
    if isinstance(res, dict):
        if "image" in res:
            return extract_first_image_path(res["image"])
        for key in ("path", "url"):
            val = res.get(key)
            if isinstance(val, str) and os.path.exists(val):
                return val
        raise ValueError(f"Dict has no existing local file path: {res}")
    if isinstance(res, (list, tuple)):
        for item in res:
            try:
                return extract_first_image_path(item)
            except (ValueError, FileNotFoundError):
                continue
    raise ValueError(f"Could not extract image path from result: {repr(res)[:400]}")


def binarize_for_laser(src_path: str, out_path: str, threshold: int = 190) -> dict:
    im = Image.open(src_path).convert("RGB")
    arr = np.array(im)
    gray = cv2.cvtColor(arr, cv2.COLOR_RGB2GRAY)
    h, w = gray.shape
    if max(h, w) < 900:
        scale = 1024 / max(h, w)
        gray = cv2.resize(
            gray, (int(w * scale), int(h * scale)), interpolation=cv2.INTER_CUBIC
        )
    gray = cv2.GaussianBlur(gray, (3, 3), 0.45)
    bw = np.where(gray < threshold, np.uint8(0), np.uint8(255))
    ink = (bw == 0).astype(np.uint8)
    n_lbl, labels, stats, _ = cv2.connectedComponentsWithStats(ink, connectivity=8)
    for lbl in range(1, n_lbl):
        if stats[lbl, cv2.CC_STAT_AREA] < 16:
            bw[labels == lbl] = 255
    Image.fromarray(bw, mode="L").save(out_path)
    final_h, final_w = bw.shape
    black_ratio = float(np.mean(bw == 0))
    return {
        "width": int(final_w),
        "height": int(final_h),
        "black_ratio": round(black_ratio, 4),
    }


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--input", required=True)
    parser.add_argument("--output", required=True)
    parser.add_argument("--prompt-file", required=True)
    parser.add_argument("--space", default="black-forest-labs/FLUX.1-Kontext-Dev")
    parser.add_argument("--steps", type=int, default=24)
    parser.add_argument("--guidance", type=float, default=3.0)
    parser.add_argument("--threshold", type=int, default=190)
    args = parser.parse_args()

    prompt = Path(args.prompt_file).read_text(encoding="utf-8").strip()
    token = os.environ.get("HF_TOKEN") or None

    client = Client(args.space, token=token)
    res = client.predict(
        input_image=handle_file(args.input),
        prompt=prompt,
        seed=42,
        randomize_seed=True,
        guidance_scale=args.guidance,
        steps=args.steps,
        api_name="/infer",
    )
    raw_path = extract_first_image_path(res)
    metrics = binarize_for_laser(raw_path, args.output, threshold=args.threshold)
    print(json.dumps({"ok": True, **metrics}))


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        print(str(exc), file=sys.stderr)
        sys.exit(1)
