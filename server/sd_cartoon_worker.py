import asyncio
import base64
import io
import os
import threading
import time
from typing import Optional

# Keep Hugging Face cache on E: drive alongside the workspace rather than C:\Users
AI_ENGINE_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".ai-engine"))
HF_CACHE_DIR = os.path.join(AI_ENGINE_DIR, "hf-cache")
os.makedirs(HF_CACHE_DIR, exist_ok=True)
os.environ.setdefault("HF_HOME", HF_CACHE_DIR)
os.environ.setdefault("HF_HUB_DISABLE_TELEMETRY", "1")

import cv2
import numpy as np
import torch
import uvicorn
from diffusers import (
    ControlNetModel,
    DPMSolverMultistepScheduler,
    StableDiffusionControlNetPipeline,
)
from fastapi import FastAPI, HTTPException
from PIL import Image
from pydantic import BaseModel

HOST = os.environ.get("SD_CARTOON_HOST", "127.0.0.1")
PORT = int(os.environ.get("SD_CARTOON_PORT", "8189"))

STYLE_PRESETS = {
    "cute-doodle": {
        "prompt": (
            "ColoringBookAF, monochrome, black and white, cute kawaii cartoon line art illustration, "
            "bold uniform pure black ink outlines on pure solid white background, simple adorable cartoon face, "
            "clean coloring book page, vector outlines, complete subject from waist up, crisp eyeglasses if present, "
            "strictly no color, no blush, no shading, no gray tones"
        ),
        "negative": (
            "color, colored, pastel, pink, blue, blush, skin tone, shading, gray, grey, gradient, crosshatching, "
            "photorealistic, realistic photo, mouse ears, cat ears, headband, floating heart, text, watermark, frame, blurry, deformed"
        ),
        "controlnet_scale": 0.78,
        "guidance_end": 0.84,
        "lora_scale": 0.90,
        "steps": 20,
        "cfg": 8.0,
        "threshold": 195,
    },
    "chibi-cartoon": {
        "prompt": (
            "ColoringBookAF, monochrome, black and white, adorable kawaii anime cartoon line art illustration, "
            "bold crisp black ink outlines on pure white background, expressive cute cartoon eyes, "
            "clean coloring page outline drawing, complete clothes and hands and pet outlines, "
            "strictly no color, no shading, no gray, no background"
        ),
        "negative": (
            "color, colored, pastel, pink, blue, blush, shading, gray, grey, halftone, crosshatching, "
            "photorealistic, realistic photo, mouse ears, headband, floating objects, blurry, deformed, text, watermark, border"
        ),
        "controlnet_scale": 0.82,
        "guidance_end": 0.86,
        "lora_scale": 0.85,
        "steps": 20,
        "cfg": 8.0,
        "threshold": 195,
    },
    "minimal-sketch": {
        "prompt": (
            "ColoringBookAF, monochrome, black and white, minimalist vector portrait line art for wood laser engraving, "
            "crisp uniform black ink outlines on pure solid white background, accurate recognizable likeness, "
            "clean eyeglasses hair clothing and pet outlines, coloring book style, "
            "strictly no color, no shading, no gray, no background"
        ),
        "negative": (
            "color, colored, shading, gray, grey, crosshatching, gradient, photorealistic, photo texture, messy dots, "
            "floating heart, floating objects, cluttered background, blurry, deformed, text, watermark"
        ),
        "controlnet_scale": 0.88,
        "guidance_end": 0.90,
        "lora_scale": 0.78,
        "steps": 20,
        "cfg": 7.5,
        "threshold": 190,
    },
}

app = FastAPI(title="WoodLaser SD1.5 Cartoon Worker")

_pipe: Optional[StableDiffusionControlNetPipeline] = None
_pipe_lock = threading.Lock()
_load_error: Optional[str] = None
_device_label = "cuda" if torch.cuda.is_available() else "cpu"


class GenerateRequest(BaseModel):
    controlImageBase64: str
    styleId: str = "cute-doodle"
    extraHint: Optional[str] = None
    seed: Optional[int] = 42


def _decode_image_b64(data_str: str) -> Image.Image:
    if "," in data_str and data_str.strip().startswith("data:"):
        data_str = data_str.split(",", 1)[1]
    raw = base64.b64decode(data_str)
    return Image.open(io.BytesIO(raw)).convert("RGB")


def _encode_png_data_url(img: Image.Image) -> str:
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode("ascii")


def _get_pipeline() -> StableDiffusionControlNetPipeline:
    global _pipe, _load_error
    if _pipe is not None:
        return _pipe

    with _pipe_lock:
        if _pipe is not None:
            return _pipe
        try:
            dtype = torch.float16 if torch.cuda.is_available() else torch.float32
            variant = "fp16" if torch.cuda.is_available() else None

            controlnet = ControlNetModel.from_pretrained(
                "lllyasviel/control_v11p_sd15_lineart",
                torch_dtype=dtype,
                variant=variant,
            )
            pipe = StableDiffusionControlNetPipeline.from_pretrained(
                "Lykon/dreamshaper-8",
                controlnet=controlnet,
                torch_dtype=dtype,
                variant=variant,
                safety_checker=None,
                requires_safety_checker=False,
            )
            pipe.scheduler = DPMSolverMultistepScheduler.from_config(
                pipe.scheduler.config,
                algorithm_type="dpmsolver++",
                final_sigmas_type="sigma_min",
                use_karras_sigmas=True,
            )
            pipe.load_lora_weights(
                "artificialguybr/coloringbook-redmond-1-5v-coloring-book-lora-for-liberteredmond-sd-1-5",
                weight_name="ColoringBookRedmond15V-LiberteRedmond-ColoringBookAF.safetensors",
            )

            if torch.cuda.is_available():
                # Keep peak VRAM under ~3 GB on 4GB RTX 3050.
                pipe.enable_model_cpu_offload()
                pipe.enable_attention_slicing(1)
                if hasattr(pipe, "enable_vae_slicing"):
                    pipe.enable_vae_slicing()
                elif hasattr(pipe, "vae") and hasattr(pipe.vae, "enable_slicing"):
                    pipe.vae.enable_slicing()
            else:
                pipe.to("cpu")

            _pipe = pipe
            _load_error = None
            return _pipe
        except Exception as exc:
            _load_error = str(exc)
            raise


def _fit_multiple_of_8(w: int, h: int, target_long_edge: int = 640) -> tuple[int, int]:
    scale = target_long_edge / max(w, h)
    nw = max(256, int(round((w * scale) / 8.0) * 8))
    nh = max(256, int(round((h * scale) / 8.0) * 8))
    return nw, nh


def _binarize_for_laser(pil_img: Image.Image, threshold: int = 195) -> Image.Image:
    """Upscale 2x and binarize strictly into pure #000000 ink on #FFFFFF background,
    preserving fine outlines on light clothing/pets via combined global + adaptive edge pass."""
    rgb = np.array(pil_img)
    gray = cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY)

    h, w = gray.shape
    up = cv2.resize(gray, (w * 2, h * 2), interpolation=cv2.INTER_CUBIC)
    up = cv2.GaussianBlur(up, (3, 3), 0.55)

    # Global threshold catches dark fills + bold strokes; adaptive threshold rescues delicate lines on white shirts/fur
    global_ink = up < threshold
    local_ink = cv2.adaptiveThreshold(
        up, 255, cv2.ADAPTIVE_THRESH_GAUSSIAN_C, cv2.THRESH_BINARY_INV, 25, 11
    ) > 0
    # Only allow local adaptive ink where pixel is visibly darker than near-pure white (< 238)
    edge_ink = local_ink & (up < 238)
    bw = np.where(global_ink | edge_ink, np.uint8(0), np.uint8(255))

    # Slightly thicken hairline 1px strokes cleanly then despeckle isolated dust (< 18 px)
    ink_mask = (bw == 0).astype(np.uint8)
    num_labels, labels, stats, _ = cv2.connectedComponentsWithStats(ink_mask, connectivity=8)
    cleaned = bw.copy()
    for lbl in range(1, num_labels):
        if stats[lbl, cv2.CC_STAT_AREA] < 18:
            cleaned[labels == lbl] = 255

    return Image.fromarray(cleaned, mode="L")


def _run_sync(req: GenerateRequest) -> dict:
    t0 = time.time()
    preset = STYLE_PRESETS.get(req.styleId, STYLE_PRESETS["cute-doodle"])
    pipe = _get_pipeline()

    ctrl_img = _decode_image_b64(req.controlImageBase64)
    orig_w, orig_h = ctrl_img.size
    gen_w, gen_h = _fit_multiple_of_8(orig_w, orig_h, target_long_edge=576)
    ctrl_resized = ctrl_img.resize((gen_w, gen_h), Image.Resampling.BICUBIC)

    prompt = preset["prompt"]
    if req.extraHint and req.extraHint.strip():
        prompt = f"{prompt}, {req.extraHint.strip()}"

    seed_val = int(req.seed if req.seed is not None else 42)
    gen_device = "cuda" if torch.cuda.is_available() else "cpu"
    generator = torch.Generator(device=gen_device).manual_seed(seed_val)

    with _pipe_lock:
        result = pipe(
            prompt=prompt,
            negative_prompt=preset["negative"],
            image=ctrl_resized,
            width=gen_w,
            height=gen_h,
            num_inference_steps=preset["steps"],
            guidance_scale=preset["cfg"],
            controlnet_conditioning_scale=preset["controlnet_scale"],
            control_guidance_end=preset["guidance_end"],
            cross_attention_kwargs={"scale": preset["lora_scale"]},
            generator=generator,
        )

    raw_out = result.images[0]
    laser_img = _binarize_for_laser(raw_out, threshold=preset["threshold"])

    elapsed_ms = int((time.time() - t0) * 1000)
    return {
        "imageDataUrl": _encode_png_data_url(laser_img),
        "rawCartoonDataUrl": _encode_png_data_url(raw_out),
        "elapsedMs": elapsed_ms,
        "modelUsed": f"dreamshaper8+controlnet-lineart+ColoringBookAF ({_device_label})",
        "size": [laser_img.width, laser_img.height],
    }


@app.on_event("startup")
async def _warm_up():
    # Preload models in background so health checks respond while warming up.
    def _loader():
        try:
            _get_pipeline()
        except Exception:
            pass

    threading.Thread(target=_loader, daemon=True).start()


@app.get("/health")
def health():
    return {
        "ok": True,
        "ready": _pipe is not None,
        "error": _load_error,
        "cuda": torch.cuda.is_available(),
        "gpu": torch.cuda.get_device_name(0) if torch.cuda.is_available() else None,
        "cacheDir": HF_CACHE_DIR,
    }


@app.post("/generate")
async def generate(req: GenerateRequest):
    try:
        return await asyncio.to_thread(_run_sync, req)
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc))


if __name__ == "__main__":
    uvicorn.run(app, host=HOST, port=PORT, log_level="info")
