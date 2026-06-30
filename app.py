from __future__ import annotations

import io
import json
import math
import os
import re
import shutil
import sys
import uuid
from datetime import datetime, timezone
# Prevent numpy / OpenBLAS / MKL from spawning one thread pool per core
# inside each worker process.  Process-level parallelism + internal
# threading = massive oversubscription (32 proc × 128 threads = 4096).
for _env in ("OMP_NUM_THREADS", "OPENBLAS_NUM_THREADS", "MKL_NUM_THREADS",
             "VECLIB_MAXIMUM_THREADS", "NUMEXPR_NUM_THREADS"):
    os.environ.setdefault(_env, "1")

from concurrent.futures import ProcessPoolExecutor, ThreadPoolExecutor, as_completed
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Dict, List, Tuple

import cv2
import numpy as np
from flask import Flask, Response, jsonify, request, send_file, send_from_directory
from PIL import Image, ImageOps
from scipy import ndimage as ndi
from skimage import measure, morphology, segmentation


if getattr(sys, "frozen", False):
    BUNDLE_ROOT = Path(getattr(sys, "_MEIPASS", Path(sys.executable).resolve().parent))
    APP_DIR = BUNDLE_ROOT / "clone_counter"
else:
    APP_DIR = Path(__file__).resolve().parent
STATIC_DIR = APP_DIR / "static"
TASKS_DIR = APP_DIR / "tasks"
IMAGE_EXTENSIONS = {".tif", ".tiff", ".png", ".jpg", ".jpeg", ".bmp"}
MAX_ROIS = 8

app = Flask(__name__, static_folder=str(STATIC_DIR), static_url_path="/static")
app.config["MAX_CONTENT_LENGTH"] = 1024 * 1024 * 1024


@app.after_request
def no_cache(response: Any) -> Any:
    response.headers["Cache-Control"] = "no-store, no-cache, must-revalidate, max-age=0"
    response.headers["Pragma"] = "no-cache"
    response.headers["Expires"] = "0"
    return response


# ── helpers ──────────────────────────────────────────────────────────

def natural_key(value: str) -> List[Any]:
    return [int(part) if part.isdigit() else part.lower() for part in re.split(r"(\d+)", value)]


def finite_float(value: Any, default: float, minimum: float, maximum: float) -> float:
    try:
        number = float(value)
    except (TypeError, ValueError):
        return default
    if not math.isfinite(number):
        return default
    return float(np.clip(number, minimum, maximum))


def finite_int(value: Any, default: int, minimum: int, maximum: int) -> int:
    return int(round(finite_float(value, float(default), float(minimum), float(maximum))))


# ── task helpers ─────────────────────────────────────────────────────

def _validate_task_id(task_id: str) -> str:
    """Sanitize a task-id to prevent directory traversal."""
    safe = re.sub(r'[<>:"/\\|?*\x00-\x1f]', "_", task_id).strip(" ._")
    if not safe:
        raise ValueError("无效的任务 ID")
    return safe


def task_dir(task_id: str) -> Path:
    return TASKS_DIR / _validate_task_id(task_id)


def task_images_dir(task_id: str) -> Path:
    return task_dir(task_id) / "images"


def task_results_path(task_id: str) -> Path:
    return task_dir(task_id) / "results.json"


def task_image_files(task_id: str) -> List[Path]:
    img_dir = task_images_dir(task_id)
    if not img_dir.exists():
        return []
    files = [p for p in img_dir.iterdir() if p.is_file() and p.suffix.lower() in IMAGE_EXTENSIONS]
    return sorted(files, key=lambda p: natural_key(p.name))


def task_image_path(task_id: str, filename: str) -> Path:
    safe_name = Path(filename).name
    path = task_images_dir(task_id) / safe_name
    if path.is_file() and path.suffix.lower() in IMAGE_EXTENSIONS:
        return path
    raise FileNotFoundError(safe_name)


def _dedup_filename(img_dir: Path, filename: str) -> str:
    """Return a filename that does not collide inside *img_dir*."""
    stem = Path(filename).stem or "image"
    suffix = Path(filename).suffix.lower()
    if suffix not in IMAGE_EXTENSIONS:
        raise ValueError("不支持的图片格式")
    candidate = f"{stem}{suffix}"
    if not (img_dir / candidate).exists():
        return candidate
    idx = 1
    while True:
        candidate = f"{stem}_{idx}{suffix}"
        if not (img_dir / candidate).exists():
            return candidate
        idx += 1


# ── image utilities ──────────────────────────────────────────────────

def crop_center_square(path: Path) -> Tuple[int, int]:
    """Center-crop an image to a square, overwriting in place. Returns (width, height)."""
    with Image.open(path) as im:
        im = ImageOps.exif_transpose(im)
        width, height = im.size
        side = min(width, height)
        left = (width - side) // 2
        top = (height - side) // 2
        im = im.crop((left, top, left + side, top + side))
        im.save(path)
    return (side, side)


def load_rgb(path: Path) -> np.ndarray:
    with Image.open(path) as im:
        im = ImageOps.exif_transpose(im)
        if im.mode in ("RGBA", "LA", "P"):
            if im.mode == "P":
                im = im.convert("RGBA")
            background = Image.new("RGBA", im.size, (255, 255, 255, 255))
            im = Image.alpha_composite(background, im).convert("RGB")
        else:
            im = im.convert("RGB")
        return np.asarray(im)


def image_size(path: Path) -> Tuple[int, int]:
    with Image.open(path) as im:
        return im.size


def fallback_rois(width: int, height: int) -> List[Dict[str, float]]:
    cx = float(width / 2.0)
    cy = float(height / 2.0)
    radius = float(min(width, height) / 2.0)
    return [
        {"id": "1", "label": "1", "x": cx, "y": cy, "r": radius}
    ]


def auto_rois(path: Path) -> List[Dict[str, float]]:
    width, height = image_size(path)
    base = fallback_rois(width, height)
    try:
        rgb = load_rgb(path)
        max_side = max(width, height)
        scale = 1400.0 / max_side if max_side > 1400 else 1.0
        small = cv2.resize(rgb, (int(width * scale), int(height * scale)), interpolation=cv2.INTER_AREA)
        gray = cv2.cvtColor(small, cv2.COLOR_RGB2GRAY)
        gray = cv2.GaussianBlur(gray, (0, 0), 2.2)
        gray = cv2.equalizeHist(gray)
        h, w = gray.shape
        roi_y0 = int(h * 0.48)
        lower = gray[roi_y0:, :]
        min_r = int(w * 0.065)
        max_r = int(w * 0.13)
        circles = cv2.HoughCircles(
            lower,
            cv2.HOUGH_GRADIENT,
            dp=1.25,
            minDist=max(1, int(w * 0.22)),
            param1=80,
            param2=26,
            minRadius=max(4, min_r),
            maxRadius=max(max_r, min_r + 2),
        )
        if circles is None:
            return base
        candidates = []
        for x, y, r in np.round(circles[0]).astype(int):
            y = y + roi_y0
            if y < h * 0.55 or y > h * 0.85:
                continue
            candidates.append((x / scale, y / scale, r / scale))
        if len(candidates) < 3:
            return base
        candidates.sort(key=lambda item: item[2], reverse=True)
        chosen: List[Tuple[float, float, float]] = []
        min_dist = width * 0.16
        for candidate in candidates:
            if all(abs(candidate[0] - old[0]) > min_dist for old in chosen):
                chosen.append(candidate)
            if len(chosen) == 3:
                break
        if len(chosen) != 3:
            return base
        chosen.sort(key=lambda item: item[0])
        expected_x = [0.17, 0.50, 0.83]
        layout_ok = all(abs((chosen[i][0] / width) - expected_x[i]) <= 0.12 for i in range(3))
        layout_ok = layout_ok and all(0.56 <= (item[1] / height) <= 0.78 for item in chosen)
        if not layout_ok:
            return base
        return [
            {"id": str(i + 1), "label": str(i + 1), "x": float(x), "y": float(y), "r": float(r * 0.94)}
            for i, (x, y, r) in enumerate(chosen)
        ]
    except Exception:
        return base


# ── segmentation (unchanged) ─────────────────────────────────────────

@dataclass
class SegmentParams:
    diameter: float = 18.0
    sensitivity: float = 0.58
    separation: float = 0.55
    min_area: int = 18

    @classmethod
    def from_payload(cls, payload: Dict[str, Any]) -> "SegmentParams":
        params = payload.get("params") or {}
        return cls(
            diameter=finite_float(params.get("diameter"), 18.0, 4.0, 160.0),
            sensitivity=finite_float(params.get("sensitivity"), 0.58, 0.0, 1.0),
            separation=finite_float(params.get("separation"), 0.55, 0.0, 1.0),
            min_area=finite_int(params.get("minArea", params.get("min_area")), 18, 1, 10000),
        )


def roi_crop(rgb: np.ndarray, roi: Dict[str, Any], margin: float = 1.05) -> Tuple[np.ndarray, np.ndarray, Tuple[int, int]]:
    height, width = rgb.shape[:2]
    x = float(roi["x"])
    y = float(roi["y"])
    r = max(4.0, float(roi["r"]))
    x1 = max(0, int(math.floor(x - r * margin)))
    y1 = max(0, int(math.floor(y - r * margin)))
    x2 = min(width, int(math.ceil(x + r * margin)))
    y2 = min(height, int(math.ceil(y + r * margin)))
    crop = rgb[y1:y2, x1:x2].copy()
    yy, xx = np.ogrid[y1:y2, x1:x2]
    rim_margin = max(2.0, r * 0.025)
    mask = (xx - x) ** 2 + (yy - y) ** 2 <= (r - rim_margin) ** 2
    return crop, mask.astype(bool), (x1, y1)


def qupath_like_od(crop: np.ndarray) -> np.ndarray:
    rgb = crop.astype(np.float32)
    reference = np.percentile(rgb.reshape(-1, 3), 97, axis=0)
    reference = np.clip(reference, 180.0, 255.0)
    od = -np.log((rgb + 1.0) / (reference.reshape(1, 1, 3) + 1.0))
    blue_od = od[:, :, 2]
    purple_od = 0.60 * od[:, :, 2] + 0.32 * od[:, :, 0] - 0.18 * od[:, :, 1]
    gray_od = od.mean(axis=2)
    signal = np.maximum(purple_od, gray_od * 0.72 + blue_od * 0.28)
    return np.clip(signal, 0.0, None).astype(np.float32)


def qupath_like_score(crop: np.ndarray, mask: np.ndarray, params: SegmentParams) -> np.ndarray:
    signal = qupath_like_od(crop)
    background_sigma = max(10.0, params.diameter * 2.8)
    background = cv2.GaussianBlur(signal, (0, 0), sigmaX=background_sigma, sigmaY=background_sigma)
    corrected = signal - background
    corrected[~mask] = 0.0
    valid = corrected[mask]
    if valid.size < 64:
        return np.zeros_like(corrected, dtype=np.float32)
    lo, hi = np.percentile(valid, [8, 99.5])
    if hi <= lo:
        return np.zeros_like(corrected, dtype=np.float32)
    score = np.clip((corrected - lo) / max(1e-6, hi - lo), 0.0, 1.0)
    score[~mask] = 0.0
    sigma = max(0.55, params.diameter / 10.0)
    score = cv2.GaussianBlur(score.astype(np.float32), (0, 0), sigmaX=sigma, sigmaY=sigma)
    score[~mask] = 0.0
    return score.astype(np.float32)


def qupath_like_focus_mask(score: np.ndarray, mask: np.ndarray, params: SegmentParams) -> np.ndarray:
    valid = score[mask]
    if valid.size < 64:
        return np.zeros_like(mask, dtype=bool)
    sensitivity = float(np.clip(params.sensitivity, 0.0, 1.0))
    threshold = max(0.08, 0.34 - 0.22 * sensitivity)
    threshold = max(threshold, float(np.percentile(valid, 58.0 - 18.0 * sensitivity)))
    focus_mask = (score >= threshold) & mask
    min_seed_area = max(2, int(params.min_area * 0.35))
    focus_mask = morphology.remove_small_objects(focus_mask, max_size=min_seed_area)
    if focus_mask.any():
        focus_mask = morphology.closing(focus_mask, morphology.disk(max(1, int(round(params.diameter / 20.0)))))
        focus_mask = morphology.remove_small_holes(focus_mask, max_size=max(8, int(params.min_area)))
        focus_mask &= mask
    return focus_mask.astype(bool)


def qupath_like_markers(score: np.ndarray, focus_mask: np.ndarray, params: SegmentParams) -> Tuple[np.ndarray, int]:
    if not focus_mask.any():
        return np.zeros_like(focus_mask, dtype=np.int32), 0
    separation = float(np.clip(params.separation, 0.0, 1.0))
    h_value = max(0.020, 0.115 - 0.085 * separation)
    maxima = morphology.h_maxima(score, h=h_value) & focus_mask
    markers, marker_count = ndi.label(maxima)
    if marker_count == 0:
        maxima = morphology.local_maxima(score) & focus_mask
        maxima &= score > max(float(score[focus_mask].mean()), 0.16)
        markers, marker_count = ndi.label(maxima)
    if marker_count <= 1:
        return markers.astype(np.int32), int(marker_count)

    min_distance = max(3.0, params.diameter * (1.0 - 0.62 * separation))
    regions = sorted(measure.regionprops(markers, intensity_image=score), key=lambda item: item.intensity_max, reverse=True)
    accepted: List[Tuple[float, float]] = []
    clean = np.zeros_like(markers, dtype=np.int32)
    next_label = 1
    for region in regions:
        cy, cx = region.centroid_weighted
        if any(math.hypot(cx - old_x, cy - old_y) < min_distance for old_x, old_y in accepted):
            continue
        accepted.append((float(cx), float(cy)))
        clean[markers == region.label] = next_label
        next_label += 1
    return clean, next_label - 1


def summarize_focus(labels: np.ndarray, score: np.ndarray, markers: np.ndarray, offset: Tuple[int, int], params: SegmentParams) -> Dict[str, Any]:
    objects: List[Dict[str, Any]] = []
    x0, y0 = offset
    min_area = max(2, int(params.min_area * 0.45))
    max_area = max(min_area * 8, int(math.pi * (params.diameter * 2.2) ** 2))

    for region in measure.regionprops(labels, intensity_image=score):
        if region.area < min_area:
            continue
        if region.area > max_area and region.eccentricity > 0.97:
            continue
        marker_region = markers == region.label
        if marker_region.any():
            values = score * marker_region
            y, x = np.unravel_index(int(values.argmax()), values.shape)
            cy, cx = float(y), float(x)
            peak_signal = float(score[y, x])
        else:
            cy, cx = region.centroid_weighted
            peak_signal = float(region.intensity_max)
        equivalent_radius = math.sqrt(float(region.area) / math.pi)
        min_row, min_col, max_row, max_col = region.bbox
        outline: List[List[float]] = []
        if region.area >= max(12, params.min_area):
            region_mask = (labels[min_row:max_row, min_col:max_col] == region.label).astype(np.uint8)
            contours, _ = cv2.findContours(region_mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        else:
            contours = []
        if contours:
            contour = max(contours, key=cv2.contourArea)
            epsilon = max(1.0, 0.025 * cv2.arcLength(contour, True))
            approx = cv2.approxPolyDP(contour, epsilon, True)
            outline = [
                [round(float(point[0][0] + min_col + x0), 2), round(float(point[0][1] + min_row + y0), 2)]
                for point in approx[:36]
            ]
        objects.append(
            {
                "x": round(float(cx + x0), 2),
                "y": round(float(cy + y0), 2),
                "r": round(max(2.0, min(equivalent_radius, params.diameter * 0.9)), 2),
                "area": int(region.area),
                "signal": round(peak_signal, 3),
                "outline": outline,
            }
        )
    return {"count": len(objects), "objects": objects}


def segment_roi_deep_focus(rgb: np.ndarray, roi: Dict[str, Any], params: SegmentParams) -> Dict[str, Any]:
    crop, mask, offset = roi_crop(rgb, roi)
    score = qupath_like_score(crop, mask, params)
    focus_mask = qupath_like_focus_mask(score, mask, params)
    markers, marker_count = qupath_like_markers(score, focus_mask, params)
    if marker_count > 0:
        dist = ndi.distance_transform_edt(focus_mask)
        labels = segmentation.watershed(-dist, markers, mask=focus_mask)
    else:
        labels = np.zeros_like(focus_mask, dtype=np.int32)
    summary = summarize_focus(labels.astype(np.int32), score, markers, offset, params)
    summary["roi"] = roi
    return summary


def coerce_rois(payload: Dict[str, Any], path: Path) -> List[Dict[str, Any]]:
    width, height = image_size(path)
    rois = payload.get("rois")
    if not isinstance(rois, list) or not rois:
        rois = auto_rois(path)
    clean = []
    for idx, roi in enumerate(rois[:MAX_ROIS]):
        if not isinstance(roi, dict):
            return auto_rois(path)
        max_radius = max(4.0, min(width, height) * 0.75)
        default_x = float(width / 2.0)
        default_y = float(height / 2.0)
        default_r = float(min(width, height) / 2.0)
        clean.append(
            {
                "id": str(idx + 1),
                "label": str(idx + 1),
                "x": finite_float(roi.get("x"), default_x, 0.0, float(width)),
                "y": finite_float(roi.get("y"), default_y, 0.0, float(height)),
                "r": finite_float(roi.get("r"), default_r, 4.0, max_radius),
            }
        )
    clean.sort(key=lambda item: item["x"])
    for idx, roi in enumerate(clean):
        roi["id"] = str(idx + 1)
        roi["label"] = str(idx + 1)
    return clean


_MAX_WORKERS = max(1, min((os.cpu_count() or 4), 64))


def _segment_worker(path_str: str, roi: Dict[str, Any], params_dict: Dict[str, Any]) -> Dict[str, Any]:
    """Run segmentation for a single image. Called from process pool."""
    rgb = load_rgb(Path(path_str))
    params = SegmentParams(
        diameter=float(params_dict.get("diameter", 18.0)),
        sensitivity=float(params_dict.get("sensitivity", 0.58)),
        separation=float(params_dict.get("separation", 0.55)),
        min_area=int(params_dict.get("min_area", 18)),
    )
    return segment_roi_deep_focus(rgb, roi, params)


# ── routes: static ───────────────────────────────────────────────────

@app.route("/")
def index() -> Any:
    return send_from_directory(STATIC_DIR, "index.html")


# ── routes: tasks ────────────────────────────────────────────────────

@app.route("/api/tasks", methods=["GET"])
def api_list_tasks() -> Any:
    """List all task folders with metadata."""
    tasks = []
    if TASKS_DIR.exists():
        for entry in sorted(TASKS_DIR.iterdir(), key=lambda p: p.name, reverse=True):
            if not entry.is_dir():
                continue
            tid = entry.name
            img_files = task_image_files(tid)
            results_path = task_results_path(tid)
            has_results = results_path.exists()
            updated_at = ""
            if has_results:
                updated_at = datetime.fromtimestamp(results_path.stat().st_mtime, tz=timezone.utc).isoformat()
            elif img_files:
                updated_at = datetime.fromtimestamp(
                    max(p.stat().st_mtime for p in img_files), tz=timezone.utc
                ).isoformat()
            tasks.append({
                "id": tid,
                "date": tid[:8] if len(tid) >= 8 else tid,
                "imageCount": len(img_files),
                "hasResults": has_results,
                "updatedAt": updated_at,
            })
    return jsonify({"tasks": tasks})


@app.route("/api/tasks", methods=["POST"])
def api_create_task() -> Any:
    """Create a new task folder. Accepts optional JSON body: {"name": "..."}."""
    payload = request.get_json(force=True, silent=True) or {}
    task_name = str(payload.get("name", "")).strip()
    today = datetime.now().strftime("%Y%m%d")
    task_id = f"{today}_{uuid.uuid4().hex[:8]}"
    td = task_dir(task_id)
    td.mkdir(parents=True, exist_ok=True)
    task_images_dir(task_id).mkdir(parents=True, exist_ok=True)
    # Store display name if provided
    if task_name:
        meta = {"name": task_name, "created": datetime.now(timezone.utc).isoformat()}
        (td / "task.json").write_text(json.dumps(meta, ensure_ascii=False), encoding="utf-8")
    return jsonify({"id": task_id, "date": today, "name": task_name or None})


@app.route("/api/tasks/<task_id>", methods=["GET"])
def api_get_task(task_id: str) -> Any:
    """Get task info: image list + saved results (if any)."""
    try:
        td = task_dir(task_id)
    except ValueError:
        return jsonify({"error": "无效的任务 ID"}), 400
    if not td.is_dir():
        return jsonify({"error": "任务不存在"}), 404

    files = task_image_files(task_id)
    images = []
    for path in files:
        width, height = image_size(path)
        images.append({
            "id": path.name,
            "name": path.name,
            "width": width,
            "height": height,
            "size": path.stat().st_size,
            "rois": fallback_rois(width, height),
        })

    results = None
    rp = task_results_path(task_id)
    if rp.exists():
        try:
            results = json.loads(rp.read_text(encoding="utf-8"))
        except (json.JSONDecodeError, OSError):
            results = None

    # Task display name
    task_name = None
    meta_path = td / "task.json"
    if meta_path.exists():
        try:
            meta = json.loads(meta_path.read_text(encoding="utf-8"))
            task_name = meta.get("name")
        except (json.JSONDecodeError, OSError):
            pass

    return jsonify({"images": images, "results": results, "taskName": task_name})


@app.route("/api/tasks/<task_id>", methods=["DELETE"])
def api_delete_task(task_id: str) -> Any:
    """Delete a task folder and all its contents."""
    try:
        td = task_dir(task_id)
    except ValueError:
        return jsonify({"error": "无效的任务 ID"}), 400
    if not td.is_dir():
        return jsonify({"error": "任务不存在"}), 404
    try:
        shutil.rmtree(str(td))
    except OSError as exc:
        return jsonify({"error": str(exc)}), 500
    return jsonify({"ok": True})


# ── routes: upload ───────────────────────────────────────────────────

@app.route("/api/tasks/<task_id>/upload", methods=["POST"])
def api_upload(task_id: str) -> Any:
    """Upload images to a task."""
    try:
        td = task_dir(task_id)
    except ValueError:
        return jsonify({"error": "无效的任务 ID"}), 400
    if not td.is_dir():
        return jsonify({"error": "任务不存在"}), 404

    files = request.files.getlist("images")
    if not files:
        return jsonify({"error": "请选择图片文件"}), 400

    img_dir = task_images_dir(task_id)
    img_dir.mkdir(parents=True, exist_ok=True)
    uploaded = []
    errors: List[str] = []

    def _process(item: Any) -> Dict[str, Any]:
        raw_name = re.sub(r'[<>:"/\\|?*\x00-\x1f]', "_", Path(item.filename).name).strip(" ._")
        if not raw_name:
            raw_name = "image.png"
        filename = _dedup_filename(img_dir, raw_name)
        path = img_dir / filename
        item.save(path)
        side, _ = crop_center_square(path)
        return {
            "id": filename,
            "name": filename,
            "width": side,
            "height": side,
            "size": path.stat().st_size,
            "rois": fallback_rois(side, side),
        }

    with ThreadPoolExecutor(max_workers=os.cpu_count() or 4) as executor:
        future_map = {executor.submit(_process, item): item for item in files}
        for future in as_completed(future_map):
            item = future_map[future]
            try:
                uploaded.append(future.result())
            except Exception as exc:
                errors.append(f"{item.filename or 'image'}: {exc}")

    if errors and not uploaded:
        return jsonify({"error": "; ".join(errors)}), 400
    return jsonify({"images": uploaded, "errors": errors if errors else None})


# ── routes: images ───────────────────────────────────────────────────

@app.route("/api/tasks/<task_id>/image/<path:filename>")
def api_image(task_id: str, filename: str) -> Any:
    """Serve an image from a task."""
    path = task_image_path(task_id, filename)
    with Image.open(path) as im:
        im = ImageOps.exif_transpose(im)
        if im.mode in ("RGBA", "LA", "P"):
            if im.mode == "P":
                im = im.convert("RGBA")
            background = Image.new("RGBA", im.size, (255, 255, 255, 255))
            im = Image.alpha_composite(background, im).convert("RGB")
        else:
            im = im.convert("RGB")
        buffer = io.BytesIO()
        im.save(buffer, format="JPEG", quality=90, optimize=True)
    buffer.seek(0)
    return send_file(buffer, mimetype="image/jpeg")


@app.route("/api/tasks/<task_id>/image/<path:filename>", methods=["DELETE"])
def api_delete_image(task_id: str, filename: str) -> Any:
    """Delete a single image from a task."""
    path = task_image_path(task_id, filename)
    try:
        path.unlink()
    except OSError as exc:
        return jsonify({"error": str(exc)}), 500
    return jsonify({"ok": True})


# ── routes: results ──────────────────────────────────────────────────

@app.route("/api/tasks/<task_id>/results", methods=["GET"])
def api_get_results(task_id: str) -> Any:
    """Load saved counting results for a task."""
    try:
        td = task_dir(task_id)
    except ValueError:
        return jsonify({"error": "无效的任务 ID"}), 400
    if not td.is_dir():
        return jsonify({"error": "任务不存在"}), 404

    rp = task_results_path(task_id)
    if not rp.exists():
        return jsonify({"results": {}, "roisByImage": {}})
    try:
        data = json.loads(rp.read_text(encoding="utf-8"))
    except (json.JSONDecodeError, OSError):
        return jsonify({"results": {}, "roisByImage": {}})
    return jsonify(data)


@app.route("/api/tasks/<task_id>/results", methods=["POST"])
def api_save_results(task_id: str) -> Any:
    """Save counting results for a task."""
    try:
        td = task_dir(task_id)
    except ValueError:
        return jsonify({"error": "无效的任务 ID"}), 400
    if not td.is_dir():
        return jsonify({"error": "任务不存在"}), 404

    payload = request.get_json(force=True, silent=True) or {}
    results_data = payload.get("results", {})
    rois_data = payload.get("roisByImage", {})
    params_data = payload.get("params", None)

    data = {
        "_version": 1,
        "_updated": datetime.now(timezone.utc).isoformat(),
        "results": results_data,
        "roisByImage": rois_data,
    }
    if params_data:
        data["params"] = params_data

    rp = task_results_path(task_id)
    rp.parent.mkdir(parents=True, exist_ok=True)
    try:
        rp.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
    except OSError as exc:
        return jsonify({"error": str(exc)}), 500
    return jsonify({"ok": True})


# ── routes: segmentation ─────────────────────────────────────────────

@app.route("/api/tasks/<task_id>/auto-roi/<path:filename>", methods=["POST"])
def api_auto_roi(task_id: str, filename: str) -> Any:
    return jsonify({"rois": auto_rois(task_image_path(task_id, filename))})


@app.route("/api/tasks/<task_id>/segment/<path:filename>", methods=["POST"])
def api_segment(task_id: str, filename: str) -> Any:
    """Segment a single image."""
    path = task_image_path(task_id, filename)
    payload = request.get_json(force=True, silent=True) or {}
    params = SegmentParams.from_payload(payload)
    rois = coerce_rois(payload, path)
    roi = rois[0]
    try:
        with ProcessPoolExecutor(max_workers=1) as executor:
            future = executor.submit(_segment_worker, str(path), roi, params.__dict__)
            result = future.result(timeout=900)
    except Exception as exc:
        return jsonify({"error": str(exc), "image": filename}), 500
    return jsonify({
        "id": filename,
        "image": filename,
        "method": "cell_detection",
        "counts": [int(result["count"])],
        "total": int(result["count"]),
        "rois": [result],
    })


@app.route("/api/tasks/<task_id>/segment-batch", methods=["POST"])
def api_segment_batch(task_id: str) -> Any:
    """Stream NDJSON: one line per completed image, with progress counts."""
    payload = request.get_json(force=True, silent=True) or {}
    items = payload.get("items")
    if not isinstance(items, list) or not items:
        return jsonify({"error": "缺少 items 列表"}), 400

    def _stream():
        img_dir = task_images_dir(task_id)
        resolved: List[Dict[str, Any]] = []
        for item in items:
            if not isinstance(item, dict):
                continue
            filename = str(item.get("id") or "")
            try:
                path = task_image_path(task_id, filename)
            except FileNotFoundError:
                continue
            with open(path, "rb") as _f:
                _f.read()
            resolved.append({
                "id": filename,
                "path_str": str(path),
                "image": filename,
                "roi": coerce_rois(item, path)[0],
                "params_dict": SegmentParams.from_payload(item).__dict__,
            })

        local_workers = min(len(resolved), _MAX_WORKERS)
        with ProcessPoolExecutor(max_workers=local_workers) as executor:
            for _ in range(local_workers):
                executor.submit(bool, 1).result()
            futures: Dict[Any, Dict[str, Any]] = {}
            for r in resolved:
                future = executor.submit(
                    _segment_worker, r["path_str"], r["roi"], r["params_dict"],
                )
                futures[future] = r

            total = len(futures)
            completed = 0
            for future in as_completed(futures):
                meta = futures[future]
                completed += 1
                try:
                    result = future.result(timeout=900)
                    row = {
                        "id": meta["id"],
                        "image": meta["image"],
                        "method": "cell_detection",
                        "counts": [int(result["count"])],
                        "total": int(result["count"]),
                        "rois": [result],
                    }
                except Exception as exc:
                    row = {"id": meta["id"], "image": meta["image"], "error": str(exc)}
                yield json.dumps({
                    "completed": completed, "total": total,
                    "result": row,
                }) + "\n"

    return Response(_stream(), mimetype="application/x-ndjson")


if __name__ == "__main__":
    app.run(host="0.0.0.0", port=5000, debug=False, threaded=True)
