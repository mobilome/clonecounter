const state = {
  images: [],
  currentIndex: -1,
  currentImage: null,
  imageEl: null,
  roisByImage: new Map(),
  roiTouched: new Set(),
  results: new Map(),
  overlay: null,
  selectedRoi: 0,
  editMode: "roi",
  view: { scale: 1, tx: 0, ty: 0 },
  drag: null,
  busy: false,
  filterMinArea: 0,
  filterMaxArea: 0,
  committedFilterMinArea: 0,
  cloneColor: "#64ffff",
  manualColor: "#ff0000",
  undoStack: [],
  currentTaskId: null,
};

const el = {
  // No-task overlay
  noTaskOverlay: document.getElementById("noTaskOverlay"),
  noTaskNewBtn: document.getElementById("noTaskNewBtn"),
  noTaskRestoreInput: document.getElementById("noTaskRestoreInput"),
  noTaskRestoreBtn: document.getElementById("noTaskRestoreBtn"),
  // Sidebar task controls
  sidebarNewTaskBtn: document.getElementById("sidebarNewTaskBtn"),
  sidebarRestoreInput: document.getElementById("sidebarRestoreInput"),
  sidebarRestoreBtn: document.getElementById("sidebarRestoreBtn"),
  // Task created dialog
  taskCreatedModal: document.getElementById("taskCreatedModal"),
  taskIdDisplay: document.getElementById("taskIdDisplay"),
  copyTaskIdBtn: document.getElementById("copyTaskIdBtn"),
  taskCreatedOkBtn: document.getElementById("taskCreatedOkBtn"),
  // File list
  fileList: document.getElementById("fileList"),
  imageCount: document.getElementById("imageCount"),
  imageUpload: document.getElementById("imageUpload"),
  uploadArea: document.getElementById("uploadArea"),
  uploadPlaceholder: document.getElementById("uploadPlaceholder"),
  uploadText: document.getElementById("uploadText"),
  uploadProgress: document.getElementById("uploadProgress"),
  uploadProgressFill: document.getElementById("uploadProgressFill"),
  uploadProgressText: document.getElementById("uploadProgressText"),
  uploadProgressDetail: document.getElementById("uploadProgressDetail"),
  activeName: document.getElementById("activeName"),
  activeMeta: document.getElementById("activeMeta"),
  canvasWrap: document.getElementById("canvasWrap"),
  canvas: document.getElementById("viewer"),
  loading: document.getElementById("loading"),
  loadingText: document.getElementById("loadingText"),
  loadingBarFill: document.getElementById("loadingBarFill"),
  zoomLabel: document.getElementById("zoomLabel"),
  diameter: document.getElementById("diameter"),
  sensitivity: document.getElementById("sensitivity"),
  separation: document.getElementById("separation"),
  minArea: document.getElementById("minArea"),
  diameterValue: document.getElementById("diameterValue"),
  sensitivityValue: document.getElementById("sensitivityValue"),
  separationValue: document.getElementById("separationValue"),
  minAreaValue: document.getElementById("minAreaValue"),
  runCurrentBtn: document.getElementById("runCurrentBtn"),
  runAllBtn: document.getElementById("runAllBtn"),
  clearCurrentBtn: document.getElementById("clearCurrentBtn"),
  clearAllClonesBtn: document.getElementById("clearAllClonesBtn"),
  exportBtn: document.getElementById("exportBtn"),
  exportRow: document.getElementById("actionGrid"),
  schemeSwatches: document.getElementById("schemeSwatches"),
  exportModal: document.getElementById("exportModal"),
  groupList: document.getElementById("groupList"),
  refGroupSelect: document.getElementById("refGroupSelect"),
  exportFilenameInput: document.getElementById("exportFilenameInput"),
  stripSuffixCb: document.getElementById("stripSuffixCb"),
  exportDecimalsInput: document.getElementById("exportDecimalsInput"),
  modalCancelBtn: document.getElementById("modalCancelBtn"),
  modalExportBtn: document.getElementById("modalExportBtn"),
  modalClose: document.getElementById("modalClose"),
  resetParamsBtn: document.getElementById("resetParamsBtn"),
  reloadBtn: document.getElementById("reloadBtn"),
  fitBtn: document.getElementById("fitBtn"),
  autoRoiBtn: document.getElementById("autoRoiBtn"),
  applyRoiBtn: document.getElementById("applyRoiBtn"),
  resultGrid: document.getElementById("resultGrid"),
  totalCount: document.getElementById("totalCount"),
  saveStatus: document.getElementById("saveStatus"),
  modeRoiBtn: document.getElementById("modeRoiBtn"),
  modeAddBtn: document.getElementById("modeAddBtn"),
  modeDeleteBtn: document.getElementById("modeDeleteBtn"),
  editHint: document.getElementById("editHint"),
  summaryBody: document.getElementById("summaryBody"),
  summaryHead: document.getElementById("summaryHead"),
  presetButtons: Array.from(document.querySelectorAll(".preset-button")),
  toggleDisplayBtn: document.getElementById("toggleDisplayBtn"),
  displayRadius: document.getElementById("displayRadius"),
  displayRadiusValue: document.getElementById("displayRadiusValue"),
  filterArea: document.getElementById("filterArea"),
  filterMinRange: document.getElementById("filterMinRange"),
  filterMaxRange: document.getElementById("filterMaxRange"),
  filterMinInput: document.getElementById("filterMinInput"),
  filterMaxInput: document.getElementById("filterMaxInput"),
  filterRangeLabel: document.getElementById("filterRangeLabel"),
  applyFilterBtn: document.getElementById("applyFilterBtn"),
  cloneColorInput: document.getElementById("cloneColorInput"),
  manualColorInput: document.getElementById("manualColorInput"),
  addRoiBtn: document.getElementById("addRoiBtn"),
  deleteRoiBtn: document.getElementById("deleteRoiBtn"),
  clearAllBtn: document.getElementById("clearAllBtn"),
  countButtons: document.getElementById("countButtons"),
  fileToolbar: document.getElementById("fileToolbar"),
};

const ctx = el.canvas.getContext("2d");
const roiColors = ["#22c55e", "#3b82f6", "#ef4444"];
let displayMode = "fixed";
const presets = {
  conservative: { diameter: 24, sensitivity: 0.34, separation: 0.25, minArea: 8 },
  balanced: { diameter: 20, sensitivity: 0.42, separation: 0.35, minArea: 8 },
  sensitive: { diameter: 13, sensitivity: 0.66, separation: 0.68, minArea: 10 },
};

function params() {
  return {
    method: "cell_detection",
    diameter: Number(el.diameter.value),
    sensitivity: Number(el.sensitivity.value),
    separation: Number(el.separation.value),
    minArea: Number(el.minArea.value),
  };
}

function setBusy(value, text = "处理中", pct = -1) {
  state.busy = value;
  el.loading.classList.toggle("hidden", !value);
  if (value) {
    el.loadingText.textContent = text;
    el.loadingBarFill.style.width = pct >= 0 ? pct + "%" : "0%";
  }
  [el.runCurrentBtn, el.runAllBtn].forEach((button) => {
    if (button) button.disabled = value;
  });
}

function currentName() {
  return state.currentImage?.name;
}

function currentId() {
  return state.currentImage?.id;
}

function imageKey(imageOrId = currentId()) {
  // Image key is simply the filename (no "uploaded:" prefix in task mode)
  if (!imageOrId) return "";
  if (typeof imageOrId === "string") return imageOrId;
  return imageOrId.id || imageOrId.name || "";
}

function roisFor(id = currentId()) {
  const key = imageKey(id);
  if (!key) return [];
  const image = state.images.find((item) => imageKey(item) === key);
  if (!state.roisByImage.has(key)) {
    state.roisByImage.set(key, structuredClone(image?.rois || []));
  }
  return renumberRois(state.roisByImage.get(key));
}

function addCell(row, text) {
  const cell = document.createElement("td");
  cell.textContent = text;
  row.appendChild(cell);
}

function renumberRois(rois) {
  rois.sort((left, right) => Number(left.x || 0) - Number(right.x || 0));
  rois.forEach((roi, index) => {
    roi.id = String(index + 1);
    roi.label = String(index + 1);
  });
  return rois;
}

function maxRoiCount() {
  return Math.max(0, ...state.images.map((image) => roisFor(imageKey(image)).length), ...Array.from(state.results.values()).map((result) => (result.counts || []).length));
}

// ── Task management ──────────────────────────────────────────────────

function taskUrl(path) {
  if (!state.currentTaskId) throw new Error("No active task");
  return `/api/tasks/${encodeURIComponent(state.currentTaskId)}${path}`;
}

function showNoTaskOverlay() {
  state.currentTaskId = null;
  el.noTaskOverlay.style.display = "";
  el.fileToolbar.style.display = "none";
  el.exportRow.style.display = "none";
}

function hideNoTaskOverlay() {
  el.noTaskOverlay.style.display = "none";
}

async function createTask() {
  if (state.currentTaskId) await saveToServer();
  try {
    const resp = await fetch("/api/tasks", { method: "POST" });
    const data = await resp.json();
    el.taskIdDisplay.textContent = data.id;
    el.taskCreatedModal.classList.remove("hidden");
  } catch (err) {
    showSaveMessage("创建计数任务失败: " + err.message);
  }
}

function restoreTask(inputEl) {
  const taskId = inputEl.value.trim();
  if (!taskId) {
    showSaveMessage("请输入任务 ID", 3000);
    return;
  }
  if (state.currentTaskId) flushServerSave();
  enterTask(taskId);
}

async function enterTask(taskId) {
  state.currentTaskId = taskId;

  // Update URL
  const url = new URL(window.location);
  url.searchParams.set("task", taskId);
  window.history.replaceState({}, "", url);

  hideNoTaskOverlay();
  el.sidebarRestoreInput.value = taskId;
  setBusy(true, "加载任务…");

  try {
    const resp = await fetch(`/api/tasks/${encodeURIComponent(taskId)}`);
    if (!resp.ok) {
      const err = await resp.json();
      throw new Error(err.error || "加载失败");
    }
    const data = await resp.json();

    state.images = data.images || [];
    state.images.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    state.roisByImage.clear();
    state.results.clear();
    for (const image of state.images) {
      state.roisByImage.set(imageKey(image), structuredClone(image.rois));
    }

    // Restore saved results
    if (data.results && data.results.results) {
      for (const [key, result] of Object.entries(data.results.results)) {
        result.id = key;
        result.image = key;
        state.results.set(key, result);
      }
      if (data.results.roisByImage) {
        for (const [key, rois] of Object.entries(data.results.roisByImage)) {
          if (!state.roisByImage.has(key)) {
            state.roisByImage.set(key, rois);
          }
        }
      }
      // Restore params if saved
      if (data.results.params) {
        const p = data.results.params;
        if (p.diameter != null) el.diameter.value = p.diameter;
        if (p.sensitivity != null) el.sensitivity.value = p.sensitivity;
        if (p.separation != null) el.separation.value = p.separation;
        if (p.minArea != null) el.minArea.value = p.minArea;
        syncSliderLabels();
      }
    }

    renderFiles();
    renderSummary();
    if (state.images.length) await selectImage(0);
    else {
      state.currentIndex = -1;
      state.currentImage = null;
      state.imageEl = null;
      state.overlay = null;
      resizeCanvas();
      fitImage();
      draw();
    }
  } catch (err) {
    showSaveMessage("加载任务失败: " + err.message);
    showNoTaskOverlay();
  } finally {
    setBusy(false);
  }
}

// ── Auto-save ────────────────────────────────────────────────────────

let _saveTimer = null;

function packState() {
  const results = {};
  for (const [key, value] of state.results.entries()) {
    results[key] = sanitizeForStorage(value);
  }
  const roisByImage = {};
  for (const [key, value] of state.roisByImage.entries()) {
    roisByImage[key] = value;
  }
  return {
    _version: 1,
    _updated: Date.now(),
    results,
    roisByImage,
    params: params(),
  };
}

function sanitizeForStorage(result) {
  if (!result?.overlay?.rois) return result;
  return {
    ...result,
    overlay: {
      ...result.overlay,
      rois: result.overlay.rois.map((roiResult) => ({
        ...roiResult,
        objects: (roiResult.objects || []).map((obj) => {
          if (obj.manual === "add") return obj;
          const { outline, ...rest } = obj;
          return rest;
        }),
      })),
    },
  };
}

function saveToLocalStorage() {
  try {
    localStorage.setItem("clonecounter_last_task", state.currentTaskId || "");
  } catch (_) { /* ignore */ }
}

function scheduleServerSave() {
  saveToLocalStorage();
  if (_saveTimer) clearTimeout(_saveTimer);
  _saveTimer = setTimeout(() => {
    _saveTimer = null;
    saveToServer();
  }, 2000);
}

async function saveToServer() {
  if (!state.currentTaskId) return;
  const data = packState();
  try {
    const resp = await fetch(taskUrl("/results"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });
    if (!resp.ok) {
      const err = await resp.json();
      throw new Error(err.error || "保存失败");
    }
    showSaveMessage("已保存", 1500);
  } catch (err) {
    showSaveMessage("保存失败: " + err.message, 4000);
  }
}

function flushServerSave() {
  if (!state.currentTaskId) return;
  const data = packState();
  const blob = new Blob([JSON.stringify(data)], { type: "application/json" });
  navigator.sendBeacon(taskUrl("/results"), blob);
}

function showSaveMessage(msg, timeoutMs = 3000) {
  if (!el.saveStatus) return;
  el.saveStatus.textContent = msg;
  clearTimeout(showSaveMessage._timer);
  if (timeoutMs > 0) {
    showSaveMessage._timer = setTimeout(() => {
      el.saveStatus.textContent = "";
    }, timeoutMs);
  }
}
showSaveMessage._timer = null;

// ── Render ───────────────────────────────────────────────────────────

function renderFiles() {
  el.fileList.innerHTML = "";
  for (const [index, image] of state.images.entries()) {
    const row = document.createElement("div");
    row.className = `file-item${index === state.currentIndex ? " active" : ""}`;
    const result = state.results.get(imageKey(image));

    const info = document.createElement("span");
    info.className = "file-name";
    info.textContent = image.name;

    const delBtn = document.createElement("button");
    delBtn.className = "file-delete-btn";
    delBtn.textContent = "✕";
    delBtn.title = "删除此图片";
    delBtn.addEventListener("click", (event) => {
      event.stopPropagation();
      deleteSingleImage(index);
    });

    row.appendChild(info);
    if (result && result.counts && result.counts.some((c) => c > 0)) {
      const badge = document.createElement("span");
      badge.className = "badge";
      badge.textContent = result.counts.join("/");
      row.appendChild(badge);
    }
    row.appendChild(delBtn);
    row.addEventListener("click", () => selectImage(index));
    el.fileList.appendChild(row);
  }
  el.imageCount.textContent = `${state.images.length} 张图像`;
  if (el.fileToolbar) el.fileToolbar.style.display = state.images.length > 0 ? "" : "none";
  if (el.exportRow) el.exportRow.style.display = state.images.length > 0 ? "" : "none";
}

async function deleteSingleImage(index) {
  const image = state.images[index];
  if (!image) return;
  const key = imageKey(image);
  await fetch(taskUrl(`/image/${encodeURIComponent(key)}`), { method: "DELETE" });
  state.images.splice(index, 1);
  state.roisByImage.delete(key);
  state.results.delete(key);
  scheduleServerSave();
  if (state.currentIndex === index) {
    state.overlay = null;
    if (state.images.length > 0) {
      const newIndex = Math.min(index, state.images.length - 1);
      state.currentIndex = -1;
      await selectImage(newIndex);
    } else {
      state.currentIndex = -1;
      state.currentImage = null;
      state.imageEl = null;
      state.overlay = null;
      resizeCanvas();
      fitImage();
      draw();
    }
  } else if (state.currentIndex > index) {
    state.currentIndex -= 1;
  }
  renderFiles();
  renderSummary();
  if (el.saveStatus) el.saveStatus.textContent = `已删除 ${image.name}`;
}

function renderSummary() {
  if (!el.summaryHead || !el.summaryBody) return;
  const roiCount = maxRoiCount();
  el.summaryHead.innerHTML = "";
  const imageHead = document.createElement("th");
  imageHead.textContent = "图像";
  el.summaryHead.appendChild(imageHead);
  for (let index = 0; index < roiCount; index += 1) {
    const head = document.createElement("th");
    head.textContent = String(index + 1);
    el.summaryHead.appendChild(head);
  }
  el.summaryBody.innerHTML = "";
  for (const image of state.images) {
    const row = document.createElement("tr");
    const result = state.results.get(imageKey(image));
    const counts = result?.counts || [];
    addCell(row, image.name);
    for (let index = 0; index < roiCount; index += 1) addCell(row, counts[index] ?? "");
    row.addEventListener("click", () => selectImage(state.images.indexOf(image)));
    el.summaryBody.appendChild(row);
  }
}

// ── Image loading ────────────────────────────────────────────────────

async function selectImage(index) {
  if (index < 0 || index >= state.images.length) return;
  state.currentIndex = index;
  state.currentImage = state.images[index];
  state.overlay = state.results.get(imageKey(state.currentImage))?.overlay || null;
  resetFilterControls();
  if (el.activeName) el.activeName.textContent = state.currentImage.name;
  if (el.activeMeta) el.activeMeta.textContent = `${state.currentImage.width} × ${state.currentImage.height}`;
  renderFiles();
  fillResultInputs(state.results.get(imageKey(state.currentImage)));
  await loadDisplayImage(imageKey(state.currentImage));
}

function loadDisplayImage(name) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => {
      state.imageEl = image;
      resizeCanvas();
      fitImage();
      draw();
      resolve();
    };
    image.onerror = reject;
    image.src = taskUrl(`/image/${encodeURIComponent(name)}?t=${Date.now()}`);
  });
}

// ── Canvas / Drawing ─────────────────────────────────────────────────
// (These sections are unchanged from the original)

function resizeCanvas() {
  const rect = el.canvasWrap.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  el.canvas.width = Math.max(1, Math.floor(rect.width * dpr));
  el.canvas.height = Math.max(1, Math.floor(rect.height * dpr));
  el.canvas.style.width = `${rect.width}px`;
  el.canvas.style.height = `${rect.height}px`;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

function fitImage() {
  if (!state.imageEl) return;
  const rect = el.canvas.getBoundingClientRect();
  const scale = Math.min(rect.width / state.imageEl.naturalWidth, rect.height / state.imageEl.naturalHeight) * 0.96;
  state.view.scale = scale;
  state.view.tx = (rect.width - state.imageEl.naturalWidth * scale) / 2;
  state.view.ty = (rect.height - state.imageEl.naturalHeight * scale) / 2;
  draw();
}

function imageToScreen(x, y) {
  return { x: x * state.view.scale + state.view.tx, y: y * state.view.scale + state.view.ty };
}

function screenToImage(x, y) {
  return { x: (x - state.view.tx) / state.view.scale, y: (y - state.view.ty) / state.view.scale };
}

function draw() {
  const rect = el.canvas.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, rect.width, rect.height);
  if (!state.imageEl) return;
  ctx.save();
  ctx.transform(state.view.scale, 0, 0, state.view.scale, state.view.tx, state.view.ty);
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(state.imageEl, 0, 0);
  drawObjects();
  if (state.editMode === "roi") drawRois();
  ctx.restore();
  el.zoomLabel.textContent = `${Math.round(state.view.scale * 100)}%`;
}

function drawRois() {
  const rois = roisFor();
  ctx.lineWidth = Math.max(2 / state.view.scale, 1);
  ctx.font = `${Math.max(18 / state.view.scale, 12)}px Segoe UI, Microsoft YaHei, sans-serif`;
  rois.forEach((roi, index) => {
    const baseColors = state.roiColor ? [state.roiColor] : roiColors;
    const color = baseColors[index % baseColors.length];
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(roi.x, roi.y, roi.r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(roi.x + roi.r, roi.y, Math.max(7 / state.view.scale, 4), 0, Math.PI * 2);
    ctx.fill();
  });
}

function drawObjects() {
  if (!state.overlay?.rois) return;
  if (displayMode === "hidden") return;
  ctx.save();
  ctx.lineWidth = Math.max(1.4 / state.view.scale, 0.65);
  for (const roiResult of state.overlay.rois) {
    for (const object of filteredObjects(roiResult)) {
      const isManual = object.manual === "add";
      const hex = isManual ? (state.manualColor || "#f59e0b") : (state.cloneColor || "#17caa8");
      const r = parseInt(hex.slice(1, 3), 16);
      const g = parseInt(hex.slice(3, 5), 16);
      const b = parseInt(hex.slice(5, 7), 16);
      ctx.strokeStyle = `rgba(${r},${g},${b},${isManual ? 0.95 : 0.82})`;
      ctx.fillStyle = `rgba(${r},${g},${b},${isManual ? 0.30 : 0.20})`;
      if (displayMode === "outline" && Array.isArray(object.outline) && object.outline.length > 2) {
        ctx.beginPath();
        ctx.moveTo(object.outline[0][0], object.outline[0][1]);
        for (const point of object.outline.slice(1)) ctx.lineTo(point[0], point[1]);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      } else {
        const radius = Number(el.displayRadius.value || 7) / state.view.scale;
        ctx.beginPath();
        ctx.arc(object.x, object.y, radius, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    }
  }
  ctx.restore();
}

function hitTest(point) {
  const rois = roisFor();
  const borderWidth = 16 / state.view.scale;
  for (let i = rois.length - 1; i >= 0; i -= 1) {
    const roi = rois[i];
    const dist = Math.hypot(point.x - roi.x, point.y - roi.y);
    if (Math.abs(dist - roi.r) <= borderWidth) return { type: "resize", index: i };
    if (dist < roi.r - borderWidth) return { type: "move", index: i };
  }
  return { type: "pan", index: -1 };
}

function pointerPosition(event) {
  const rect = el.canvas.getBoundingClientRect();
  return { x: event.clientX - rect.left, y: event.clientY - rect.top };
}

function overlayCounts(overlay = state.overlay) {
  if (!overlay?.rois) return null;
  return overlay.rois.map((roiResult) => filteredObjects(roiResult).length);
}

function filteredObjects(roiResult) {
  const minT = state.filterMinArea;
  const maxT = state.filterMaxArea;
  return (roiResult?.objects || []).filter((object) => {
    if (object.manual === "add") return true;
    const area = Number(object.area || 0);
    if (area < minT) return false;
    if (maxT > 0 && area > maxT) return false;
    return true;
  });
}

function updateFilterPreview() {
  const counts = overlayCounts();
  if (counts) {
    const result = state.results.get(currentId());
    if (result) {
      result.counts = counts;
      result.total = counts.reduce((sum, value) => sum + value, 0);
    }
    fillResultInputs({ counts });
    renderFiles();
    renderSummary();
  }
  draw();
}

function updateDisplayControls() {
  el.displayRadiusValue.textContent = el.displayRadius.value + " px";
  draw();
}

function countsEqual(left, right) {
  return Array.isArray(left) && Array.isArray(right) && left.length === right.length && left.every((value, index) => Number(value) === Number(right[index]));
}

function syncOverlayResult() {
  if (!state.overlay?.rois || !currentId()) return;
  const counts = overlayCounts();
  state.overlay.counts = counts;
  state.overlay.total = counts.reduce((sum, value) => sum + value, 0);
  state.overlay.method = state.overlay.method || "cell_detection";
  if (!state.overlay.method.includes("+manual")) state.overlay.method = `${state.overlay.method}+manual`;
  state.results.set(currentId(), {
    id: currentId(),
    image: currentName(),
    counts,
    total: state.overlay.total,
    method: state.overlay.method,
    rois: structuredClone(roisFor()),
    overlay: structuredClone(state.overlay),
  });
  fillResultInputs(state.results.get(currentId()));
  renderFiles();
  renderSummary();
  scheduleServerSave();
}

function roiIndexAt(point) {
  const rois = roisFor();
  let best = -1;
  let bestDistance = Infinity;
  for (let index = 0; index < rois.length; index += 1) {
    const roi = rois[index];
    const distance = Math.hypot(point.x - roi.x, point.y - roi.y);
    if (distance <= roi.r && distance < bestDistance) {
      best = index;
      bestDistance = distance;
    }
  }
  return best;
}

function pointInPolygon(px, py, polygon) {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const xi = polygon[i][0], yi = polygon[i][1];
    const xj = polygon[j][0], yj = polygon[j][1];
    if ((yi > py) !== (yj > py) && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

function nearestObject(point) {
  if (!state.overlay?.rois) return null;
  let best = null;
  let bestDistance = Infinity;
  for (let roiIndex = 0; roiIndex < state.overlay.rois.length; roiIndex += 1) {
    const objects = filteredObjects(state.overlay.rois[roiIndex]);
    for (let objectIndex = 0; objectIndex < objects.length; objectIndex += 1) {
      const object = objects[objectIndex];
      let distance;
      if (displayMode === "outline" && Array.isArray(object.outline) && object.outline.length > 2) {
        if (pointInPolygon(point.x, point.y, object.outline)) {
          distance = 0;
        } else {
          distance = Math.hypot(point.x - object.x, point.y - object.y);
        }
      } else {
        distance = Math.hypot(point.x - object.x, point.y - object.y);
      }
      if (distance < bestDistance) {
        bestDistance = distance;
        best = { roiIndex, objectIndex, object, distance };
      }
    }
  }
  return best;
}

function ensureOverlay() {
  if (state.overlay?.rois) return;
  const rois = roisFor();
  state.overlay = {
    id: currentId(),
    image: currentName(),
    method: "manual",
    counts: rois.map(() => 0),
    total: 0,
    rois: rois.map((roi) => ({ roi: structuredClone(roi), count: 0, objects: [] })),
  };
}

function addRoi() {
  if (!state.currentImage) return;
  const rois = roisFor();
  if (rois.length >= 8) {
    if (el.saveStatus) el.saveStatus.textContent = "最多支持 8 个识别区域";
    return;
  }
  const center = screenToImage(el.canvas.getBoundingClientRect().width / 2, el.canvas.getBoundingClientRect().height / 2);
  const radius = rois.length ? rois.reduce((sum, roi) => sum + Number(roi.r || 0), 0) / rois.length : Math.min(state.currentImage.width, state.currentImage.height) * 0.12;
  rois.push({
    id: String(rois.length + 1),
    label: String(rois.length + 1),
    x: Math.min(state.currentImage.width, Math.max(0, center.x)),
    y: Math.min(state.currentImage.height, Math.max(0, center.y)),
    r: Math.max(20, radius),
  });
  renumberRois(rois);
  state.selectedRoi = rois.length - 1;
  state.roiTouched.add(currentId());
  if (state.overlay?.rois) state.overlay.rois.push({ roi: structuredClone(rois[state.selectedRoi]), count: 0, objects: [] });
  fillResultInputs(state.results.get(currentId()));
  renderSummary();
  draw();
}

function deleteSelectedRoi() {
  const rois = roisFor();
  if (rois.length <= 1) {
    if (el.saveStatus) el.saveStatus.textContent = "至少保留 1 个识别区域";
    return;
  }
  const index = Math.min(Math.max(state.selectedRoi, 0), rois.length - 1);
  rois.splice(index, 1);
  renumberRois(rois);
  state.selectedRoi = Math.max(0, Math.min(index, rois.length - 1));
  state.roiTouched.add(currentId());
  if (state.overlay?.rois) {
    state.overlay.rois.splice(index, 1);
    state.overlay.rois.forEach((roiResult, roiIndex) => {
      roiResult.roi = structuredClone(rois[roiIndex]);
    });
    syncOverlayResult();
  }
  fillResultInputs(state.results.get(currentId()));
  renderSummary();
  draw();
}

function editTargetAt(point) {
  ensureOverlay();
  if (state.editMode === "add") {
    const roiIndex = roiIndexAt(point);
    if (roiIndex < 0) {
      if (el.saveStatus) el.saveStatus.textContent = "添加位置需要在某个识别区域内";
      return;
    }
    const radius = Math.max(3, Number(el.diameter.value || 18) / 2);
    const roiResult = state.overlay.rois[roiIndex];
    roiResult.objects = roiResult.objects || [];
    roiResult.objects.push({
      x: Math.round(point.x * 100) / 100,
      y: Math.round(point.y * 100) / 100,
      r: Math.round(radius * 100) / 100,
      area: Math.round(Math.PI * radius * radius),
      signal: 1,
      manual: "add",
    });
    state.selectedRoi = roiIndex;
    if (el.saveStatus) el.saveStatus.textContent = "";
    syncOverlayResult();
    draw();
    return;
  }

  if (state.editMode === "delete") {
    const hit = nearestObject(point);
    const threshold = Math.max(14 / state.view.scale, Number(el.diameter.value || 18) * 1.2);
    if (!hit || hit.distance > threshold) {
      if (el.saveStatus) el.saveStatus.textContent = "附近没有可删除克隆";
      return;
    }
    const objects = state.overlay.rois[hit.roiIndex].objects || [];
    const object = filteredObjects(state.overlay.rois[hit.roiIndex])[hit.objectIndex];
    const rawIndex = objects.indexOf(object);
    if (rawIndex >= 0) objects.splice(rawIndex, 1);
    state.selectedRoi = hit.roiIndex;
    if (el.saveStatus) el.saveStatus.textContent = "";
    syncOverlayResult();
    draw();
  }
}

function setEditMode(mode) {
  state.editMode = mode;
  if (el.modeRoiBtn) el.modeRoiBtn.classList.toggle("active", mode === "roi");
  if (el.modeAddBtn) el.modeAddBtn.classList.toggle("active", mode === "add");
  if (el.modeDeleteBtn) el.modeDeleteBtn.classList.toggle("active", mode === "delete");
  el.editHint.textContent = "🖱 左键添加 · 右键删除 · 左键拖动平移 · R 切换调整区域 · 空格 隐藏/显示 · Ctrl+Z 撤销";
  draw();
}

function saveUndo() {
  if (!state.overlay?.rois) return;
  const snapshot = state.overlay.rois.map((r) => ({
    roiIndex: state.overlay.rois.indexOf(r),
    objects: (r.objects || []).map((o) => ({...o})),
  }));
  state.undoStack.push(snapshot);
  if (state.undoStack.length > 50) state.undoStack.shift();
}

function performUndo() {
  if (!state.undoStack.length || !state.overlay?.rois) return;
  const snapshot = state.undoStack.pop();
  for (const entry of snapshot) {
    if (state.overlay.rois[entry.roiIndex]) {
      state.overlay.rois[entry.roiIndex].objects = entry.objects;
    }
  }
  syncOverlayResult();
  draw();
  if (el.saveStatus) el.saveStatus.textContent = "已撤销";
}

document.addEventListener("keydown", (event) => {
  if (!state.currentImage) return;
  if (event.target.tagName === "INPUT" || event.target.tagName === "TEXTAREA" || event.target.isContentEditable) return;
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "z") {
    event.preventDefault();
    performUndo();
    return;
  }
  if (event.ctrlKey || event.metaKey) return;
  const key = event.key.toLowerCase();
  if (key === "a") {
    event.preventDefault();
    setEditMode("add");
  } else if (key === "d") {
    event.preventDefault();
    setEditMode("delete");
  } else if (key === "r" || key === "escape") {
    event.preventDefault();
    setEditMode(state.editMode === "roi" ? "add" : "roi");
  } else if (event.code === "Space") {
    event.preventDefault();
    el.toggleDisplayBtn.click();
  }
});

el.canvas.addEventListener("pointerdown", (event) => {
  if (!state.imageEl) return;
  if (event.button === 2) return;
  const screen = pointerPosition(event);
  const image = screenToImage(screen.x, screen.y);
  const hit = hitTest(image);
  let dragMode = "pan";
  let dragIndex = -1;
  let startRoi = null;
  if (hit.index >= 0 && state.editMode === "roi") {
    dragMode = hit.type;
    dragIndex = hit.index;
    startRoi = { ...roisFor()[hit.index] };
    state.selectedRoi = dragIndex;
  }
  el.canvas.setPointerCapture(event.pointerId);
  state.drag = {
    mode: dragMode,
    index: dragIndex,
    startScreen: screen,
    startImage: image,
    startView: { ...state.view },
    startRoi,
    startTime: Date.now(),
  };
  el.canvas.classList.add("dragging");
});

el.canvas.addEventListener("contextmenu", (event) => {
  event.preventDefault();
  if (!state.imageEl) return;
  const screen = pointerPosition(event);
  const image = screenToImage(screen.x, screen.y);
  const nearest = nearestObject(image);
  const threshold = Math.max(14 / state.view.scale, Number(el.diameter.value || 18) * 1.2);
  if (nearest && nearest.distance <= threshold) {
    saveUndo();
    const objects = state.overlay.rois[nearest.roiIndex].objects || [];
    const object = filteredObjects(state.overlay.rois[nearest.roiIndex])[nearest.objectIndex];
    const rawIndex = objects.indexOf(object);
    if (rawIndex >= 0) objects.splice(rawIndex, 1);
    state.selectedRoi = nearest.roiIndex;
    syncOverlayResult();
    draw();
  }
});

el.canvas.addEventListener("pointermove", (event) => {
  if (!state.drag) return;
  const screen = pointerPosition(event);
  const image = screenToImage(screen.x, screen.y);
  const rois = roisFor();
  if (state.drag.mode === "pan") {
    if (Date.now() - (state.drag.startTime || 0) < 100) return;
    state.view.tx = state.drag.startView.tx + screen.x - state.drag.startScreen.x;
    state.view.ty = state.drag.startView.ty + screen.y - state.drag.startScreen.y;
  } else if (state.drag.mode === "move") {
    const roi = rois[state.drag.index];
    roi.x = state.drag.startRoi.x + image.x - state.drag.startImage.x;
    roi.y = state.drag.startRoi.y + image.y - state.drag.startImage.y;
    if (state.overlay?.rois?.[state.drag.index]) state.overlay.rois[state.drag.index].roi = structuredClone(roi);
    state.roiTouched.add(currentId());
  } else if (state.drag.mode === "resize") {
    const roi = rois[state.drag.index];
    roi.r = Math.max(20, Math.hypot(image.x - state.drag.startRoi.x, image.y - state.drag.startRoi.y));
    if (state.overlay?.rois?.[state.drag.index]) state.overlay.rois[state.drag.index].roi = structuredClone(roi);
    state.roiTouched.add(currentId());
  }
  draw();
});

window.addEventListener("pointerup", (event) => {
  if (!state.drag) return;
  const wasPan = state.drag.mode === "pan";
  const startImage = state.drag.startImage;
  const elapsed = Date.now() - (state.drag.startTime || 0);
  state.drag = null;
  el.canvas.classList.remove("dragging");
  if (wasPan && elapsed < 100 && startImage) {
    ensureOverlay();
    let roiIndex = roiIndexAt(startImage);
    if (roiIndex < 0) roiIndex = 0;
    if (state.overlay.rois[roiIndex]) {
      saveUndo();
      const radius = Math.max(3, Number(el.diameter.value || 18) / 2);
      const roiResult = state.overlay.rois[roiIndex];
      roiResult.objects = roiResult.objects || [];
      roiResult.objects.push({
        x: Math.round(startImage.x * 100) / 100,
        y: Math.round(startImage.y * 100) / 100,
        r: Math.round(radius * 100) / 100,
        area: Math.round(Math.PI * radius * radius),
        signal: 1,
        manual: "add",
      });
      state.selectedRoi = roiIndex;
      syncOverlayResult();
      draw();
    }
  }
});

el.canvas.addEventListener(
  "wheel",
  (event) => {
    if (!state.imageEl) return;
    event.preventDefault();
    const screen = pointerPosition(event);
    const image = screenToImage(screen.x, screen.y);
    const zoom = Math.exp(-event.deltaY * 0.0015);
    const nextScale = Math.min(4.0, Math.max(0.04, state.view.scale * zoom));
    state.view.scale = nextScale;
    state.view.tx = screen.x - image.x * nextScale;
    state.view.ty = screen.y - image.y * nextScale;
    draw();
  },
  { passive: false },
);

function fillResultInputs(result) {
  if (!el.resultGrid) return;
  const roiCount = roisFor().length || (result?.counts || []).length;
  const counts = result?.counts || [];
  el.resultGrid.innerHTML = "";
  for (let index = 0; index < roiCount; index += 1) {
    const label = document.createElement("label");
    const input = document.createElement("input");
    label.textContent = String(index + 1);
    input.type = "number";
    input.min = "0";
    input.value = counts[index] ?? "";
    input.dataset.countIndex = String(index);
    input.addEventListener("input", updateTotalInput);
    label.appendChild(input);
    el.resultGrid.appendChild(label);
  }
  updateTotalInput();
}

function resetFilterControls() {
  el.filterMinRange.value = 0;
  el.filterMaxRange.value = 2000;
  el.filterMinInput.value = 0;
  el.filterMaxInput.value = 2000;
  state.filterMinArea = 0;
  state.filterMaxArea = 0;
  el.filterRangeLabel.textContent = "0 – 2000";
  updateFilterRange();
}

function updateFilterRange() {
  if (!state.overlay?.rois) return;
  const areas = state.overlay.rois.flatMap((roiResult) => (roiResult.objects || []).map((object) => Number(object.area || 0)));
  areas.sort((left, right) => left - right);
  const p95 = areas.length ? areas[Math.floor((areas.length - 1) * 0.95)] : 120;
  const maxArea = Math.max(120, Math.ceil(p95 * 1.15));
  el.filterMinRange.max = String(maxArea);
  el.filterMaxRange.max = String(maxArea);
  el.filterMinInput.max = String(maxArea);
  el.filterMaxInput.max = String(maxArea);
  if (Number(el.filterMaxRange.value) > maxArea) {
    el.filterMaxRange.value = maxArea;
    el.filterMaxInput.value = maxArea;
    el.filterRangeLabel.textContent = `${el.filterMinRange.value} – ${maxArea}`;
  }
}

function updateTotalInput() {
  if (!el.totalCount) return;
  const values = countInputs().map((input) => Number(input.value || 0));
  el.totalCount.textContent = String(values.reduce((sum, value) => sum + value, 0));
}

function countInputs() {
  if (!el.resultGrid) return [];
  return Array.from(el.resultGrid.querySelectorAll("input[data-count-index]"));
}

function saveCurrentInputs() {
  const key = currentId();
  if (!key) return;
  const counts = overlayCounts() || [];
  state.results.set(key, {
    id: key,
    image: currentName(),
    counts,
    total: counts.reduce((sum, value) => sum + value, 0),
    method: "cell_detection",
    rois: structuredClone(roisFor()),
    overlay: structuredClone(state.overlay),
  });
  renderFiles();
  renderSummary();
}

// ── Detection ────────────────────────────────────────────────────────

async function runCountFor(image, rois = roisFor(imageKey(image)), quiet = false) {
  const key = imageKey(image);
  const name = typeof image === "string" ? image : image.name;
  if (!quiet) { setBusy(true, "正在计数…", 50); el.loadingBarFill.style.width = "50%"; }
  const response = await fetch(taskUrl(`/segment/${encodeURIComponent(key)}`), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ rois, params: params() }),
  });
  const data = await response.json();
  if (!response.ok) {
    throw new Error(data.error || "计数失败");
  }
  state.results.set(key, {
    id: data.id || key,
    image: data.image || name,
    counts: data.counts,
    total: data.total,
    method: data.method,
    rois: structuredClone(rois),
    overlay: structuredClone(data),
  });
  if (key === currentId()) {
    state.overlay = data;
    resetFilterControls();
    fillResultInputs(state.results.get(key));
    draw();
  }
  renderFiles();
  renderSummary();
  scheduleServerSave();
  if (!quiet) { el.loadingBarFill.style.width = "100%"; el.loadingText.textContent = "✅ 完成"; }
  setTimeout(() => { if (!quiet) setBusy(false); }, 400);
  return data;
}

function syncSliderLabels() {
  el.diameterValue.textContent = el.diameter.value + " px";
  el.sensitivityValue.textContent = Number(el.sensitivity.value).toFixed(2);
  el.separationValue.textContent = Number(el.separation.value).toFixed(2);
  el.minAreaValue.textContent = el.minArea.value;
}

function applyPreset(name) {
  const preset = presets[name];
  if (!preset) return;
  el.diameter.value = preset.diameter;
  el.sensitivity.value = preset.sensitivity;
  el.separation.value = preset.separation;
  el.minArea.value = preset.minArea;
  el.presetButtons.forEach((button) => button.classList.toggle("active", button.dataset.preset === name));
  syncSliderLabels();
}

[el.diameter, el.sensitivity, el.separation, el.minArea].forEach((input) => {
  input.addEventListener("input", () => {
    el.presetButtons.forEach((button) => button.classList.remove("active"));
    syncSliderLabels();
  });
});

el.presetButtons.forEach((button) => {
  button.addEventListener("click", () => applyPreset(button.dataset.preset));
});

const displayModeButtons = Array.from(document.querySelectorAll(".display-mode-button"));
displayModeButtons.forEach((button) => {
  button.addEventListener("click", () => {
    displayMode = button.dataset.displayMode || "outline";
    displayModeButtons.forEach((item) => item.classList.toggle("active", item === button));
    if (el.toggleDisplayBtn) el.toggleDisplayBtn.textContent = "隐藏";
    draw();
  });
});
el.toggleDisplayBtn.addEventListener("click", () => {
  if (displayMode === "hidden") {
    displayMode = (displayModeButtons.find((b) => b.classList.contains("active"))?.dataset?.displayMode) || "outline";
    el.toggleDisplayBtn.textContent = "隐藏";
  } else {
    displayMode = "hidden";
    el.toggleDisplayBtn.textContent = "显示";
  }
  draw();
});
el.displayRadius.addEventListener("input", updateDisplayControls);
el.cloneColorInput.addEventListener("input", () => {
  state.cloneColor = el.cloneColorInput.value;
  draw();
});
el.manualColorInput.addEventListener("input", () => {
  state.manualColor = el.manualColorInput.value;
  draw();
});

const colorSchemes = [
  { name: "青红", clone: "#64ffff", manual: "#ff0000" },
  { name: "青橙", clone: "#17caa8", manual: "#f59e0b" },
  { name: "红绿", clone: "#ef4444", manual: "#22c55e" },
  { name: "洋红", clone: "#ec4899", manual: "#fbbf24" },
  { name: "白红", clone: "#ffffff", manual: "#ff0000" },
];

function buildSchemeSwatches() {
  el.schemeSwatches.innerHTML = "";
  colorSchemes.forEach((s, i) => {
    const btn = document.createElement("button");
    btn.className = "scheme-swatch";
    btn.title = s.name;
    btn.innerHTML = `<span class="swatch-dot" style="background:${s.clone}"></span><span class="swatch-dot" style="background:${s.manual}"></span>`;
    if (i === 0) btn.classList.add("active");
    btn.addEventListener("click", () => {
      el.schemeSwatches.querySelectorAll(".scheme-swatch").forEach(b => b.classList.remove("active"));
      btn.classList.add("active");
      el.cloneColorInput.value = s.clone;
      el.manualColorInput.value = s.manual;
      state.cloneColor = s.clone;
      state.manualColor = s.manual;
      draw();
    });
    el.schemeSwatches.appendChild(btn);
  });
}
buildSchemeSwatches();

el.resetParamsBtn.addEventListener("click", () => {
  applyPreset("balanced");
  el.displayRadius.value = 3;
  el.displayRadiusValue.textContent = "3 px";
  el.filterMinRange.value = 0;
  el.filterMaxRange.value = 2000;
  el.filterMinInput.value = 0;
  el.filterMaxInput.value = 2000;
  state.filterMinArea = 0;
  state.filterMaxArea = 0;
  el.filterRangeLabel.textContent = "0 – 2000";
  el.cloneColorInput.value = colorSchemes[0].clone;
  el.manualColorInput.value = colorSchemes[0].manual;
  state.cloneColor = colorSchemes[0].clone;
  state.manualColor = colorSchemes[0].manual;
  el.schemeSwatches.querySelectorAll(".scheme-swatch").forEach((b, i) => b.classList.toggle("active", i === 0));
  displayMode = "fixed";
  document.querySelectorAll(".display-mode-button").forEach((b) => {
    b.classList.toggle("active", b.dataset.displayMode === "fixed");
  });
  if (el.toggleDisplayBtn) el.toggleDisplayBtn.textContent = "隐藏";
  draw();
});

function syncFilterRange() {
  let min = Number(el.filterMinRange.value);
  let max = Number(el.filterMaxRange.value);
  if (min > max) {
    if (el.filterMinRange === document.activeElement) max = min;
    else min = max;
  }
  el.filterMinRange.value = min;
  el.filterMaxRange.value = max;
  el.filterMinInput.value = min;
  el.filterMaxInput.value = max;
  state.filterMinArea = min;
  state.filterMaxArea = max;
  el.filterRangeLabel.textContent = `${min} – ${max}`;
  updateFilterPreview();
}

el.filterMinRange.addEventListener("input", syncFilterRange);
el.filterMaxRange.addEventListener("input", syncFilterRange);
el.filterMinInput.addEventListener("input", () => {
  el.filterMinRange.value = el.filterMinInput.value;
  syncFilterRange();
});
el.filterMaxInput.addEventListener("input", () => {
  el.filterMaxRange.value = el.filterMaxInput.value;
  syncFilterRange();
});
if (el.applyFilterBtn) {
  el.applyFilterBtn.addEventListener("click", () => {
    if (!state.overlay?.rois) return;
    const threshold = Number(el.filterArea.value || 0);
    for (const roiResult of state.overlay.rois) {
      roiResult.objects = (roiResult.objects || []).filter((object) => Number(object.area || 0) >= threshold);
    }
    el.filterArea.value = "0";
    state.committedFilterMinArea = threshold;
    updateFilterPreview();
    syncOverlayResult();
    if (el.saveStatus) el.saveStatus.textContent = `已确认面积过滤：保留面积 ≥ ${threshold} px² 的克隆`;
  });
}

el.clearCurrentBtn.addEventListener("click", () => {
  if (!state.overlay?.rois) return;
  for (const r of state.overlay.rois) r.objects = [];
  syncOverlayResult();
  draw();
});
el.clearAllClonesBtn.addEventListener("click", () => {
  for (const key of state.results.keys()) {
    const result = state.results.get(key);
    if (result?.overlay?.rois) {
      for (const r of result.overlay.rois) r.objects = [];
      result.counts = result.overlay.rois.map(() => 0);
      result.total = 0;
    }
  }
  if (state.overlay?.rois) {
    for (const r of state.overlay.rois) r.objects = [];
    syncOverlayResult();
    draw();
  }
  renderFiles();
  renderSummary();
  scheduleServerSave();
});

el.runCurrentBtn.addEventListener("click", async () => {
  try {
    if (!state.currentImage) return;
    await runCountFor(state.currentImage);
  } catch (error) {
    if (el.saveStatus) el.saveStatus.textContent = error.message;
    setBusy(false);
  }
});

el.runAllBtn.addEventListener("click", async () => {
  setBusy(true, "批量计数中…", 0);
  try {
    const items = state.images.map((image) => ({
      id: imageKey(image),
      rois: roisFor(imageKey(image)),
      params: params(),
    }));

    const response = await fetch(taskUrl("/segment-batch"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ items }),
    });

    if (!response.ok) {
      const data = await response.json();
      throw new Error(data.error || "批量计数失败");
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    const errors = [];

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop();

      for (const line of lines) {
        if (!line.trim()) continue;
        const msg = JSON.parse(line);
        const result = msg.result;

        if (result.error) {
          errors.push(`${result.image || result.id}: ${result.error}`);
        } else {
          const image = state.images.find((img) => imageKey(img) === result.id);
          if (image) {
            const rois = roisFor(result.id);
            state.results.set(result.id, {
              id: result.id,
              image: result.image || image.name,
              counts: result.counts,
              total: result.total,
              method: result.method,
              rois: structuredClone(rois),
              overlay: structuredClone(result),
            });
            if (result.id === currentId()) {
              state.overlay = result;
              resetFilterControls();
              fillResultInputs(state.results.get(result.id));
            }
          }
        }

        el.loadingBarFill.style.width = Math.round((msg.completed / msg.total) * 100) + "%";
      }
      draw();
    }

    renderFiles();
    renderSummary();
    scheduleServerSave();
    if (errors.length) {
      if (el.saveStatus) el.saveStatus.textContent = errors.join("; ");
    } else {
      el.loadingText.textContent = "✅ 完成";
      el.loadingBarFill.style.width = "100%";
    }
  } catch (error) {
    if (el.saveStatus) el.saveStatus.textContent = error.message;
  } finally {
    setTimeout(() => setBusy(false), 400);
  }
});

if (el.reloadBtn) el.reloadBtn.addEventListener("click", () => {
  if (state.currentTaskId) enterTask(state.currentTaskId);
});
if (el.fitBtn) el.fitBtn.addEventListener("click", fitImage);
if (el.modeRoiBtn) el.modeRoiBtn.addEventListener("click", () => setEditMode("roi"));
if (el.modeAddBtn) el.modeAddBtn.addEventListener("click", () => setEditMode("add"));
if (el.modeDeleteBtn) el.modeDeleteBtn.addEventListener("click", () => setEditMode("delete"));
if (el.addRoiBtn) el.addRoiBtn.addEventListener("click", addRoi);
if (el.deleteRoiBtn) el.deleteRoiBtn.addEventListener("click", deleteSelectedRoi);

// ── Upload ───────────────────────────────────────────────────────────

el.uploadArea.addEventListener("click", () => el.imageUpload.click());

el.uploadArea.addEventListener("dragover", (event) => {
  event.preventDefault();
  el.uploadArea.classList.add("dragover");
});

el.uploadArea.addEventListener("dragleave", () => {
  el.uploadArea.classList.remove("dragover");
});

el.uploadArea.addEventListener("drop", (event) => {
  event.preventDefault();
  el.uploadArea.classList.remove("dragover");
  const files = Array.from(event.dataTransfer.files || []).filter((f) => f.type.startsWith("image/"));
  if (files.length) uploadFiles(files);
});

el.imageUpload.addEventListener("change", () => {
  const files = Array.from(el.imageUpload.files || []);
  if (files.length) uploadFiles(files);
  el.imageUpload.value = "";
});

function uploadFiles(files) {
  return new Promise((resolve) => {
    const formData = new FormData();
    files.forEach((file) => formData.append("images", file));

    setBusy(true, "加载图片");
    el.uploadText.textContent = `正在上传 ${files.length} 张图片...`;
    el.uploadProgress.style.display = "";
    el.uploadProgressFill.style.width = "0%";
    el.uploadProgressText.textContent = "0%";
    el.uploadProgressDetail.textContent = "正在上传...";

    const xhr = new XMLHttpRequest();
    xhr.open("POST", taskUrl("/upload"));

    xhr.upload.addEventListener("progress", (event) => {
      if (event.lengthComputable) {
        const pct = Math.round((event.loaded / event.total) * 100);
        el.uploadProgressFill.style.width = pct + "%";
        el.uploadProgressText.textContent = pct + "%";
        if (pct >= 100) {
          el.uploadProgressDetail.textContent = "正在处理图片...";
        }
      }
    });

    xhr.addEventListener("load", () => {
      el.uploadProgress.style.display = "none";
      try {
        const data = JSON.parse(xhr.responseText);
        if (xhr.status < 200 || xhr.status >= 300) {
          throw new Error(data.error || "上传失败");
        }
        const newImages = data.images || [];
        for (const img of newImages) {
          const key = imageKey(img);
          const existingIdx = state.images.findIndex((item) => imageKey(item) === key);
          if (existingIdx >= 0) {
            state.images.splice(existingIdx, 1);
            state.roisByImage.delete(key);
            state.results.delete(key);
          }
          state.images.push(img);
          state.roisByImage.set(key, structuredClone(img.rois));
        }
        state.images.sort((a, b) => a.name.localeCompare(b.name, undefined, {numeric: true}));
        el.uploadText.textContent = "拖拽图片到此处或点击选择";
        el.imageCount.textContent = `✅ 已加载 ${newImages.length} 张图片`;
        if (data.errors && data.errors.length) {
          el.imageCount.textContent += ` ⚠️ ${data.errors.join("; ")}`;
        }
        renderFiles();
        renderSummary();
        scheduleServerSave();
        const firstUploaded = newImages[0]?.id;
        const index = state.images.findIndex((image) => imageKey(image) === firstUploaded);
        if (index >= 0) selectImage(index).then(resolve);
        else resolve();
      } catch (error) {
        el.uploadText.textContent = "拖拽图片到此处或点击选择";
        el.imageCount.textContent = `❌ ${error.message}`;
        resolve();
      } finally {
        setBusy(false);
      }
    });

    xhr.addEventListener("error", () => {
      el.uploadProgress.style.display = "none";
      el.uploadText.textContent = "拖拽图片到此处或点击选择";
      el.imageCount.textContent = "❌ 网络错误";
      setBusy(false);
      resolve();
    });

    xhr.send(formData);
  });
}

// ── Export ────────────────────────────────────────────────────────────

function getExportGroups(stripSuffix = true) {
  const rows = state.images.map(img => state.results.get(imageKey(img))).filter(Boolean);
  const getGroup = (filename) => {
    let name = filename.replace(/\.\w+$/, "");
    name = name.replace(/\d+$/, "");
    if (stripSuffix) name = name.replace(/_[UDLR]$/, "");
    return name;
  };
  const groups = new Map();
  for (const row of rows) {
    const group = getGroup(row.image);
    const total = row.total ?? (row.counts || []).reduce((s, v) => s + Number(v || 0), 0);
    if (!groups.has(group)) groups.set(group, []);
    groups.get(group).push(total);
  }
  return { groups, rows };
}

let exportGroupOrder = [];

el.exportBtn.addEventListener("click", () => {
  saveCurrentInputs();
  const strip = el.stripSuffixCb.checked;
  const { groups } = getExportGroups(strip);
  if (!groups.size) return;
  exportGroupOrder = [...groups.keys()].sort((a, b) => a.localeCompare(b, undefined, {numeric: true}));
  const now = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  const ts = `${now.getFullYear()}${pad(now.getMonth()+1)}${pad(now.getDate())}${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  el.exportFilenameInput.value = `clone_counts_${ts}`;
  renderExportModal(groups);
  el.exportModal.classList.remove("hidden");
});

el.stripSuffixCb.addEventListener("change", () => {
  const strip = el.stripSuffixCb.checked;
  const { groups } = getExportGroups(strip);
  exportGroupOrder = [...groups.keys()].sort((a, b) => a.localeCompare(b, undefined, {numeric: true}));
  renderExportModal(groups);
});

function renderExportModal(groups) {
  el.groupList.innerHTML = "";
  exportGroupOrder.forEach((g, i) => {
    const chip = document.createElement("span");
    chip.className = "group-chip";
    chip.draggable = true;
    chip.dataset.group = g;
    chip.innerHTML = `<span class="chip-num">${i + 1}</span> ${g}`;
    chip.addEventListener("dragstart", (e) => {
      e.dataTransfer.setData("text/plain", g);
      chip.classList.add("dragging");
    });
    chip.addEventListener("dragend", () => chip.classList.remove("dragging"));
    chip.addEventListener("dragover", (e) => { e.preventDefault(); });
    chip.addEventListener("drop", (e) => {
      e.preventDefault();
      const from = e.dataTransfer.getData("text/plain");
      const to = g;
      if (from !== to) {
        const fromIdx = exportGroupOrder.indexOf(from);
        const toIdx = exportGroupOrder.indexOf(to);
        exportGroupOrder.splice(fromIdx, 1);
        exportGroupOrder.splice(toIdx, 0, from);
        renderExportModal(groups);
      }
    });
    el.groupList.appendChild(chip);
  });

  el.refGroupSelect.innerHTML = exportGroupOrder.map(g => `<option value="${g}">${g}</option>`).join("");
}

function closeModal() { el.exportModal.classList.add("hidden"); }
el.modalClose.addEventListener("click", closeModal);
el.modalCancelBtn.addEventListener("click", closeModal);

el.modalExportBtn.addEventListener("click", () => {
  const { groups } = getExportGroups(el.stripSuffixCb.checked);
  const refGroup = el.refGroupSelect.value;
  const refValues = groups.get(refGroup) || [];
  const refAvg = refValues.length ? refValues.reduce((s, v) => s + v, 0) / refValues.length : 1;

  const decimals = Math.max(0, Math.min(6, Number(el.exportDecimalsInput.value) || 2));
  const maxRows = Math.max(0, ...exportGroupOrder.map(g => (groups.get(g) || []).length));
  const avgOf = (vals) => vals.length ? (vals.reduce((s, v) => s + v, 0) / vals.length).toFixed(decimals) : "";
  let csv = "原始计数\n" + exportGroupOrder.join(",") + "\n";
  for (let r = 0; r < maxRows; r++) {
    csv += exportGroupOrder.map(g => (groups.get(g) || [])[r] ?? "").join(",") + "\n";
  }
  csv += "平均值\n";
  csv += exportGroupOrder.map(g => avgOf(groups.get(g) || [])).join(",") + "\n";
  csv += "\n归一化 (参照组: " + refGroup + ")\n" + exportGroupOrder.join(",") + "\n";
  for (let r = 0; r < maxRows; r++) {
    csv += exportGroupOrder.map(g => {
      const val = (groups.get(g) || [])[r];
      if (val == null) return "";
      return (val / refAvg).toFixed(decimals);
    }).join(",") + "\n";
  }
  csv += "平均值\n";
  csv += exportGroupOrder.map(g => {
    const vals = (groups.get(g) || []);
    return vals.length ? (vals.reduce((s, v) => s + v, 0) / vals.length / refAvg).toFixed(decimals) : "";
  }).join(",") + "\n";

  const filename = (el.exportFilenameInput.value.trim() || "clone_counts") + ".csv";
  const blob = new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  closeModal();
});

window.addEventListener("resize", () => {
  resizeCanvas();
  draw();
});

// ── Clear / Delete all ──────────────────────────────────────────────

el.clearAllBtn.addEventListener("click", async () => {
  for (const img of [...state.images]) {
    try { await fetch(taskUrl(`/image/${encodeURIComponent(imageKey(img))}`), { method: "DELETE" }); } catch (_) {}
  }
  state.images = [];
  state.currentIndex = -1;
  state.currentImage = null;
  state.imageEl = null;
  state.overlay = null;
  state.roisByImage.clear();
  state.results.clear();
  resizeCanvas();
  fitImage();
  draw();
  renderFiles();
  renderSummary();
  scheduleServerSave();
  if (el.saveStatus) el.saveStatus.textContent = "已清空全部图片";
});

// ── Help tooltips ────────────────────────────────────────────────────

const helpTexts = {
  diameter: "预期克隆的直径（像素）。值越大，以更大尺度搜索克隆，适合大克隆；值越小，能发现更细小的克隆。",
  sensitivity: "控制克隆检出的敏感程度。值越高检出越多，但可能引入假阳性；值越低结果越可靠，但可能漏检。",
  separation: "控制粘连克隆的分离程度。值越高，聚在一起的克隆越容易被拆分为独立个体。",
  displayRadius: "圆形显示模式下克隆标记的半径。仅影响显示效果，不影响检测结果。",
  filter: "按克隆面积（px²）过滤显示，仅显示面积在此范围内的克隆。不影响检测，仅用于筛选可视化。",
};

const helpTooltip = document.getElementById("helpTooltip");
let activeHelpBtn = null;

document.querySelectorAll(".help-btn").forEach((btn) => {
  btn.addEventListener("click", (e) => {
    e.stopPropagation();
    const key = btn.dataset.help;
    if (activeHelpBtn === btn) {
      helpTooltip.classList.add("hidden");
      activeHelpBtn = null;
      return;
    }
    helpTooltip.textContent = helpTexts[key] || "";
    const rect = btn.getBoundingClientRect();
    helpTooltip.style.left = rect.left + rect.width / 2 - 18 + "px";
    helpTooltip.style.top = rect.bottom + 8 + "px";
    helpTooltip.classList.remove("hidden");
    activeHelpBtn = btn;
  });
});

document.addEventListener("click", () => {
  if (activeHelpBtn) {
    helpTooltip.classList.add("hidden");
    activeHelpBtn = null;
  }
});

// ── Backup button handlers removed ──────────────────────────────────

// ── beforeunload guard ──────────────────────────────────────────────

function hasManualEdits() {
  for (const result of state.results.values()) {
    if (result?.method?.includes("+manual") || result?.method === "manual") return true;
  }
  return false;
}

window.addEventListener("beforeunload", (event) => {
  if (hasManualEdits()) {
    flushServerSave();
    event.preventDefault();
    event.returnValue = "";
  }
});

// ── Task created dialog ──────────────────────────────────────────────

el.copyTaskIdBtn.addEventListener("click", () => {
  const copyFeedback = document.getElementById("copyFeedback");
  const text = el.taskIdDisplay.textContent;

  const done = () => {
    copyFeedback.style.display = "";
    setTimeout(() => { copyFeedback.style.display = "none"; }, 2000);
  };

  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(done).catch(() => fallbackCopy(text, done));
  } else {
    fallbackCopy(text, done);
  }
});

function fallbackCopy(text, callback) {
  const ta = document.createElement("textarea");
  ta.value = text;
  ta.style.position = "fixed";
  ta.style.left = "-9999px";
  document.body.appendChild(ta);
  ta.select();
  try { document.execCommand("copy"); } catch (_) { /* ignore */ }
  document.body.removeChild(ta);
  callback();
}

el.taskCreatedOkBtn.addEventListener("click", () => {
  el.taskCreatedModal.classList.add("hidden");
  enterTask(el.taskIdDisplay.textContent);
});

// ── New task / Restore buttons (header + no-task overlay) ────────────

el.noTaskNewBtn.addEventListener("click", createTask);
el.noTaskRestoreBtn.addEventListener("click", () => restoreTask(el.noTaskRestoreInput));
el.noTaskRestoreInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter") restoreTask(el.noTaskRestoreInput);
});

el.sidebarNewTaskBtn.addEventListener("click", createTask);
el.sidebarRestoreBtn.addEventListener("click", () => restoreTask(el.sidebarRestoreInput));
el.sidebarRestoreInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter") restoreTask(el.sidebarRestoreInput);
});
el.noTaskRestoreInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter") restoreTask(el.noTaskRestoreInput);
});

// ── Startup ──────────────────────────────────────────────────────────

applyPreset("balanced");
setEditMode("add");

(async function init() {
  const urlParams = new URLSearchParams(window.location.search);
  const taskId = urlParams.get("task");

  if (taskId) {
    await enterTask(taskId);
  } else {
    showNoTaskOverlay();
  }
})();
