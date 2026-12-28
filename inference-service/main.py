"""
VIGILANT inference service.

A thin wrapper around trained YOLOv8 models. Does exactly one job:
receive an image, return labelled bounding boxes. All product logic
(zone checks, severity, alerts, storage) lives in the Node backend.

Two detectors:
  1. person model  (models/best.pt)              -> label "person"
  2. weapon model  (models/weapon_detection.pt)  -> label "weapon"   (optional)
  3. knife model   (models/yoloe-11s-seg-pf.pt)  -> label "weapon"   (optional)

If the weapon or knife weights are not present the service still works without
them; /health says so, so nothing is faked.

Only this machine may call it. To run it on a separate machine, set the same
INFERENCE_API_KEY here and in server/.env; every request must then carry that key.

Run: uvicorn main:app --host 127.0.0.1 --port 8001
"""
import hashlib
import hmac
import os
import io
import logging
import threading
import urllib.request

from fastapi import Depends, FastAPI, File, UploadFile, HTTPException, Query, Request
from fastapi.responses import JSONResponse
from PIL import Image, ImageOps

from dense import dense_people

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("vigilant-inference")

HERE = os.path.dirname(__file__)

# Dense-crowd counting: when the normal pass finds at least this many people, run the
# slower tiled pass (dense.py) to find more of them. Below it (small groups, the normal case),
# no extra time is spent.
DENSE_TRIGGER = int(os.environ.get("DENSE_TRIGGER", "8"))

# ---- person model -------------------------------------------------------
# Look for the real trained weights first. If MODEL_DOWNLOAD_URL is set
# (a GitHub Release asset, Hugging Face file, etc.) and the weights aren't
# present locally, download and cache them. Otherwise fall back to the
# generic pretrained YOLOv8n so the service still works either way.
CUSTOM_MODEL_PATH = os.environ.get("MODEL_PATH", os.path.join(HERE, "models", "best.pt"))
MODEL_DOWNLOAD_URL = os.environ.get("MODEL_DOWNLOAD_URL")
FALLBACK_MODEL = "yolov8n.pt"
PERSON_CLASS_ID = 0

# ---- weapon model (optional) --------------------------------------------
# Trained separately (see weapon_training/). The weapon class is looked up by
# NAME in the model's own class list, not by a hard-coded number, so a model
# trained with a different class order still works.
WEAPON_MODEL_PATH = os.environ.get("WEAPON_MODEL_PATH", os.path.join(HERE, "models", "weapon_detection.pt"))
WEAPON_MODEL_DOWNLOAD_URL = os.environ.get("WEAPON_MODEL_DOWNLOAD_URL")
WEAPON_CLASS_NAMES = [
    n.strip().lower() for n in os.environ.get("WEAPON_CLASS_NAMES", "weapon").split(",") if n.strip()
]

# The weapon model is known to report one "weapon" box covering the whole frame on blank,
# white or covered-lens images (confidence 0.6 to 0.8), which raised HIGH alerts with nobody
# in view. A real weapon in a camera view never fills the frame, so weapon boxes covering
# more than this fraction of the frame area are discarded. Set to 1 to turn the guard off.
WEAPON_MAX_FRAME_FRACTION = float(os.environ.get("WEAPON_MAX_FRAME_FRACTION", "0.8"))

# ---- knife model (optional) ---------------------------------------------
# The weapon model was trained on distant CCTV footage and misses knives held near a webcam.
# This is YOLOE, a general-purpose model that knows about 4,500 everyday objects; the blades
# below are reported as "weapon" too. Its scores for a thin blade in a dim webcam picture are
# low (0.05 to 0.45) but it scores almost nothing on scenes without one, so the cut-off is low.
KNIFE_MODEL_PATH = os.environ.get("KNIFE_MODEL_PATH", os.path.join(HERE, "models", "yoloe-11s-seg-pf.pt"))
KNIFE_CLASS_NAMES = {"knife", "kitchen knife", "steak knife", "pocketknife", "dagger", "machete", "sword"}
# A knife is only a few pixels wide at the normal 640; at this size it is found far more often.
KNIFE_IMGSZ = int(os.environ.get("KNIFE_IMGSZ", "960"))

INFERENCE_API_KEY = os.environ.get("INFERENCE_API_KEY", "")
MAX_UPLOAD_BYTES = 5 * 1024 * 1024
# A small file can unpack into a huge picture and exhaust memory. 50 megapixels covers phone photos.
MAX_PIXELS = 50_000_000
ALLOWED_FORMATS = ["JPEG", "PNG", "WEBP", "GIF"]


def require_trusted_caller(request: Request):
    if INFERENCE_API_KEY:
        given = request.headers.get("x-inference-key", "")
        if not hmac.compare_digest(given.encode(), INFERENCE_API_KEY.encode()):
            raise HTTPException(status_code=401, detail="missing or wrong X-Inference-Key")
    elif request.client is None or request.client.host not in ("127.0.0.1", "::1"):
        raise HTTPException(status_code=403, detail="set INFERENCE_API_KEY to accept calls from other machines")


# The interactive docs are off: they would describe the API to anyone who can reach the port.
app = FastAPI(
    title="VIGILANT Inference Service",
    docs_url=None,
    redoc_url=None,
    openapi_url=None,
    dependencies=[Depends(require_trusted_caller)],
)

_infer_lock = threading.Lock()

_model = None
_model_source = None

_weapon_model = None
_weapon_status = "not_loaded_yet"  # not_loaded_yet | loaded | missing
_weapon_class_ids: list[int] = []

_knife_model = None
_knife_status = "not_loaded_yet"  # not_loaded_yet | loaded | missing
_knife_class_ids: list[int] = []


def _download_model(url: str, dest_path: str, expected_sha256: str | None):
    # A .pt file can run code when it is loaded, so only accept exactly the file that was
    # published: over https, and matching a checksum the operator supplied.
    if not url.startswith("https://"):
        raise ValueError("model download URL must use https")
    if not expected_sha256:
        raise ValueError("set the matching *_SHA256 variable to the checksum of the weights")
    os.makedirs(os.path.dirname(dest_path), exist_ok=True)
    tmp_path = dest_path + ".partial"
    logger.info(f"Downloading model weights from {url}")
    urllib.request.urlretrieve(url, tmp_path)
    with open(tmp_path, "rb") as f:
        actual = hashlib.file_digest(f, "sha256").hexdigest()
    if not hmac.compare_digest(actual, expected_sha256.strip().lower()):
        os.remove(tmp_path)
        raise ValueError("downloaded weights do not match the expected checksum")
    os.replace(tmp_path, dest_path)
    logger.info(f"Saved model weights to {dest_path}")


def get_model():
    global _model, _model_source
    if _model is not None:
        return _model

    from ultralytics import YOLO

    if not os.path.exists(CUSTOM_MODEL_PATH) and MODEL_DOWNLOAD_URL:
        try:
            _download_model(MODEL_DOWNLOAD_URL, CUSTOM_MODEL_PATH, os.environ.get("MODEL_SHA256"))
        except Exception as exc:
            logger.error(f"Model download failed ({exc}); will fall back to pretrained")

    if os.path.exists(CUSTOM_MODEL_PATH):
        logger.info(f"Loading custom trained model from {CUSTOM_MODEL_PATH}")
        _model = YOLO(CUSTOM_MODEL_PATH)
        _model_source = "custom"
    else:
        logger.warning(
            f"No custom model found at {CUSTOM_MODEL_PATH} and no working MODEL_DOWNLOAD_URL. "
            f"Falling back to generic pretrained {FALLBACK_MODEL}."
        )
        _model = YOLO(FALLBACK_MODEL)
        _model_source = "fallback_pretrained"
    return _model


def get_weapon_model():
    """Returns the weapon model, or None if no weapon weights are available."""
    global _weapon_model, _weapon_status, _weapon_class_ids
    if _weapon_model is not None:
        return _weapon_model
    if _weapon_status == "missing":
        return None

    from ultralytics import YOLO

    if not os.path.exists(WEAPON_MODEL_PATH) and WEAPON_MODEL_DOWNLOAD_URL:
        try:
            _download_model(WEAPON_MODEL_DOWNLOAD_URL, WEAPON_MODEL_PATH, os.environ.get("WEAPON_MODEL_SHA256"))
        except Exception as exc:
            logger.error(f"Weapon model download failed ({exc})")

    if not os.path.exists(WEAPON_MODEL_PATH):
        logger.warning(f"No weapon model at {WEAPON_MODEL_PATH}; weapon detection is OFF (person detection only).")
        _weapon_status = "missing"
        return None

    model = YOLO(WEAPON_MODEL_PATH)
    ids = [int(i) for i, name in model.names.items() if str(name).lower() in WEAPON_CLASS_NAMES]
    if not ids:
        logger.error(
            f"Weapon model {WEAPON_MODEL_PATH} has classes {model.names}, none match {WEAPON_CLASS_NAMES}. "
            "Weapon detection is OFF. Set WEAPON_CLASS_NAMES to the right class name."
        )
        _weapon_status = "missing"
        return None

    logger.info(f"Loaded weapon model {WEAPON_MODEL_PATH}, weapon class ids {ids} ({model.names})")
    _weapon_model = model
    _weapon_class_ids = ids
    _weapon_status = "loaded"
    return _weapon_model


def get_knife_model():
    """Returns the knife model, or None if its weights are not available."""
    global _knife_model, _knife_status, _knife_class_ids
    if _knife_model is not None or _knife_status == "missing":
        return _knife_model
    if os.path.exists(KNIFE_MODEL_PATH):
        from ultralytics import YOLO

        model = YOLO(KNIFE_MODEL_PATH)
        _knife_class_ids = [int(i) for i, name in model.names.items() if name in KNIFE_CLASS_NAMES]
        if _knife_class_ids:
            logger.info(f"Loaded knife model {KNIFE_MODEL_PATH}")
            _knife_model, _knife_status = model, "loaded"
            return _knife_model
    logger.warning(f"No usable knife model at {KNIFE_MODEL_PATH}; close-up knives will often be missed.")
    _knife_status = "missing"
    return None


def _overlap(a, b):
    """Intersection over union of two boxes."""
    w = min(a[2], b[2]) - max(a[0], b[0])
    h = min(a[3], b[3]) - max(a[1], b[1])
    if w <= 0 or h <= 0:
        return 0.0
    area = lambda r: (r[2] - r[0]) * (r[3] - r[1])
    return w * h / (area(a) + area(b) - w * h)


def _touching_people(knives, people):
    """Drops knives away from everyone: at this low cut-off, door handles and the like score too."""
    return [k for k in knives if any(_overlap(k["bbox"], p["bbox"]) > 0 for p in people)]


def _merge_weapons(detections):
    """One box per weapon when both models found the same one, keeping the more confident."""
    kept = []
    for d in sorted(detections, key=lambda d: -d["confidence"]):
        if all(_overlap(d["bbox"], k["bbox"]) < 0.5 for k in kept):
            kept.append(d)
    return kept


def _boxes_to_detections(result, label: str):
    out = []
    for box in result.boxes:
        x1, y1, x2, y2 = box.xyxy[0].tolist()
        out.append({
            "label": label,
            "confidence": round(float(box.conf[0].item()), 4),
            "bbox": [round(x1, 1), round(y1, 1), round(x2, 1), round(y2, 1)],
        })
    return out


def _drop_frame_filling(detections, width: int, height: int):
    limit = WEAPON_MAX_FRAME_FRACTION * width * height
    return [d for d in detections if (d["bbox"][2] - d["bbox"][0]) * (d["bbox"][3] - d["bbox"][1]) <= limit]


@app.get("/health")
def health():
    # Don't load a model just to answer a health check; report whether its weights exist.
    def status(current, path):
        if current != "not_loaded_yet":
            return current
        return "available" if os.path.exists(path) else "missing"

    return {
        "status": "ok",
        "model_source": _model_source or "not_loaded_yet",
        "weapon_model": status(_weapon_status, WEAPON_MODEL_PATH),
        "knife_model": status(_knife_status, KNIFE_MODEL_PATH),
    }


@app.post("/detect")
def detect(
    file: UploadFile = File(...),
    confidence: float = Query(0.5, ge=0.0, le=1.0),
    weapon_confidence: float = Query(0.5, ge=0.0, le=1.0),
    knife_confidence: float = Query(0.05, ge=0.0, le=1.0),
    imgsz: int = Query(640, ge=320, le=1280),
    dense: int = Query(0, ge=0, le=1),
):
    # A plain `def` (not `async def`) makes FastAPI run this in a worker thread, so a slow
    # detection (for example a dense-crowd pass) does not freeze /health. The lock keeps
    # two requests from using the same model at the same time.
    if not file.content_type or not file.content_type.startswith("image/"):
        raise HTTPException(status_code=400, detail="File must be an image")

    raw = file.file.read(MAX_UPLOAD_BYTES + 1)
    if len(raw) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="Image is larger than 5 MB")

    try:
        opened = Image.open(io.BytesIO(raw), formats=ALLOWED_FORMATS)  # reads the header only
        too_big = opened.width * opened.height > MAX_PIXELS
        # Phone photos store rotation in EXIF; browsers show them upright, so apply it here too
        # or the returned boxes would not line up with the picture the user sees.
        image = None if too_big else ImageOps.exif_transpose(opened).convert("RGB")
    except Exception as exc:
        logger.warning(f"Could not decode image: {exc}")
        raise HTTPException(status_code=400, detail="Could not decode image")
    if image is None:
        raise HTTPException(status_code=413, detail="Image has too many pixels")

    with _infer_lock:
        model = get_model()
        # Pass the PIL image itself: ultralytics reads PIL images as RGB. (A raw numpy array
        # is read as BGR, which would feed the models colour-swapped frames.)
        frame = image

        person_result = model(frame, conf=confidence, imgsz=imgsz, classes=[PERSON_CLASS_ID], verbose=False)[0]
        detections = _boxes_to_detections(person_result, "person")

        dense_pass = False
        if dense and len(detections) >= DENSE_TRIGGER:
            boxes, scores = dense_people(model, image, confidence, imgsz=imgsz, person_class=PERSON_CLASS_ID)
            detections = [
                {"label": "person", "confidence": round(float(s), 4), "bbox": [round(v, 1) for v in b]}
                for b, s in zip(boxes, scores)
            ]
            dense_pass = True

        weapons = []
        weapon_model = get_weapon_model()
        if weapon_model is not None:
            weapon_result = weapon_model(frame, conf=weapon_confidence, imgsz=imgsz, classes=_weapon_class_ids, verbose=False)[0]
            weapons += _boxes_to_detections(weapon_result, "weapon")
        knife_model = get_knife_model()
        if knife_model is not None:
            # Stretching the contrast makes a thin blade stand out in a dim room.
            clearer = ImageOps.autocontrast(image, cutoff=2)
            knife_result = knife_model(clearer, conf=knife_confidence, imgsz=KNIFE_IMGSZ, classes=_knife_class_ids, verbose=False)[0]
            weapons += _touching_people(_boxes_to_detections(knife_result, "weapon"), detections)
        detections += _merge_weapons(_drop_frame_filling(weapons, image.width, image.height))

    return JSONResponse({
        "detections": detections,
        "count": len(detections),
        "image_width": image.width,
        "image_height": image.height,
        "model_source": _model_source,
        "weapon_model": _weapon_status,
        "knife_model": _knife_status,
        "dense_pass": dense_pass,
    })
