"use strict";

const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];

const elements = {
  dropZone: $("#drop-zone"),
  fileInput: $("#file-input"),
  chooseButton: $("#choose-button"),
  clipboardButton: $("#clipboard-button"),
  demoButton: $("#demo-button"),
  originalCanvas: $("#original-canvas"),
  resultCanvas: $("#result-canvas"),
  originalPlaceholder: $("#original-placeholder"),
  resultPlaceholder: $("#result-placeholder"),
  statusDot: $("#status-dot"),
  statusText: $("#status-text"),
  imageMeta: $("#image-meta"),
  processing: $("#processing"),
  paletteStrip: $("#palette-strip"),
  pixelSize: $("#pixel-size"),
  colorCount: $("#color-count"),
  dither: $("#dither"),
  softness: $("#softness"),
  exportSize: $("#export-size"),
  exportFormat: $("#export-format"),
  copyButton: $("#copy-button"),
  downloadButton: $("#download-button"),
  resetButton: $("#reset-button"),
  dropOverlay: $("#drop-overlay"),
  toast: $("#toast")
};

const PRESETS = {
  "8bit": { pixelSize: 8, colorCount: 256, dither: 12, softness: 0.4 },
  "4bit": { pixelSize: 14, colorCount: 16, dither: 22, softness: 0.6 }
};

let source = null;
let previewTimer = null;
let toastTimer = null;
let dragDepth = 0;
let exporting = false;

function showToast(message, isError = false) {
  clearTimeout(toastTimer);
  elements.toast.textContent = message;
  elements.toast.classList.toggle("error", isError);
  elements.toast.classList.add("show");
  toastTimer = setTimeout(() => elements.toast.classList.remove("show"), 3200);
}

function setStatus(text, state = "idle") {
  elements.statusText.textContent = text;
  elements.statusDot.className = "status-dot";
  if (state !== "idle") elements.statusDot.classList.add(state);
}

function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return "";
  if (bytes < 1024 * 1024) return `${Math.ceil(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function getOptions() {
  return {
    pixelSize: Number(elements.pixelSize.value),
    colorCount: Number(elements.colorCount.value),
    dither: Number(elements.dither.value),
    softness: Number(elements.softness.value)
  };
}

function updateControlLabels() {
  const options = getOptions();
  $("#pixel-size-value").textContent = `${options.pixelSize} px`;
  $("#color-count-value").textContent = `${options.colorCount} 色`;
  $("#dither-value").textContent = `${options.dither}%`;
  $("#softness-value").textContent = `${options.softness.toFixed(1)} px`;

  $$(".preset").forEach((button) => {
    const preset = PRESETS[button.dataset.preset];
    const matches = Object.keys(preset).every((key) => preset[key] === options[key]);
    button.classList.toggle("active", matches);
  });
}

function applyPreset(name) {
  const preset = PRESETS[name];
  elements.pixelSize.value = preset.pixelSize;
  elements.colorCount.value = preset.colorCount;
  elements.dither.value = preset.dither;
  elements.softness.value = preset.softness;
  updateControlLabels();
  schedulePreview();
}

function fitDimensions(width, height, maxEdge) {
  const scale = Math.min(1, maxEdge / Math.max(width, height));
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
    scale
  };
}

function drawSourcePreview() {
  if (!source) return;
  const dimensions = fitDimensions(source.width, source.height, 1200);
  const canvas = elements.originalCanvas;
  canvas.width = dimensions.width;
  canvas.height = dimensions.height;
  const context = canvas.getContext("2d");
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = "high";
  context.drawImage(source.element, 0, 0, dimensions.width, dimensions.height);
  canvas.classList.add("visible");
  elements.originalPlaceholder.hidden = true;
}

function renderQuantized(targetCanvas, maxEdge) {
  if (!source) throw new Error("请先载入图片");
  const options = getOptions();
  const dimensions = fitDimensions(source.width, source.height, maxEdge);
  const effectivePixelSize = Math.max(1, options.pixelSize * dimensions.scale);
  const gridWidth = Math.max(1, Math.round(dimensions.width / effectivePixelSize));
  const gridHeight = Math.max(1, Math.round(dimensions.height / effectivePixelSize));

  const gridCanvas = document.createElement("canvas");
  gridCanvas.width = gridWidth;
  gridCanvas.height = gridHeight;
  const gridContext = gridCanvas.getContext("2d", { willReadFrequently: true });
  gridContext.imageSmoothingEnabled = true;
  gridContext.imageSmoothingQuality = "high";
  gridContext.drawImage(source.element, 0, 0, gridWidth, gridHeight);

  const imageData = gridContext.getImageData(0, 0, gridWidth, gridHeight);
  const quantized = PixelEngine.quantizeImageData(imageData, {
    colorCount: options.colorCount,
    dither: options.dither
  });
  gridContext.putImageData(quantized.imageData, 0, 0);

  targetCanvas.width = dimensions.width;
  targetCanvas.height = dimensions.height;
  const context = targetCanvas.getContext("2d");
  context.clearRect(0, 0, dimensions.width, dimensions.height);
  context.imageSmoothingEnabled = false;
  const blur = options.softness * dimensions.scale;
  context.filter = blur > 0.05 ? `blur(${blur.toFixed(2)}px)` : "none";
  context.drawImage(gridCanvas, 0, 0, dimensions.width, dimensions.height);
  context.filter = "none";

  return { palette: quantized.palette, dimensions };
}

function updatePaletteStrip(palette) {
  elements.paletteStrip.replaceChildren();
  const fragment = document.createDocumentFragment();
  palette.forEach(([r, g, b]) => {
    const swatch = document.createElement("span");
    swatch.style.backgroundColor = `rgb(${r}, ${g}, ${b})`;
    swatch.title = `RGB ${r}, ${g}, ${b}`;
    fragment.appendChild(swatch);
  });
  elements.paletteStrip.appendChild(fragment);
  elements.paletteStrip.hidden = false;
}

function renderPreview() {
  if (!source) return;
  try {
    const result = renderQuantized(elements.resultCanvas, 1200);
    elements.resultCanvas.classList.add("visible");
    elements.resultPlaceholder.hidden = true;
    updatePaletteStrip(result.palette);
    setStatus("量化完成", "ready");
    elements.downloadButton.disabled = false;
    elements.copyButton.disabled = false;
  } catch (error) {
    console.error(error);
    setStatus("处理失败", "error");
    showToast(`处理失败：${error.message}`, true);
  }
}

function schedulePreview() {
  if (!source) return;
  clearTimeout(previewTimer);
  setStatus("正在调整...", "ready");
  previewTimer = setTimeout(renderPreview, 60);
}

function canvasToBlob(canvas, type = "image/png", quality = 0.92) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error("浏览器无法生成目标格式"));
    }, type, quality);
  });
}

function isTiff(file) {
  return /tiff?/i.test(file.type) || /\.tiff?$/i.test(file.name);
}

async function decodeTiff(file) {
  if (typeof UTIF === "undefined") throw new Error("TIFF 解码器未加载");
  const buffer = await file.arrayBuffer();
  const ifds = UTIF.decode(buffer);
  if (!ifds.length) throw new Error("TIFF 文件没有可读取的页面");
  const firstPage = ifds[0];
  UTIF.decodeImage(buffer, firstPage);
  const rgba = UTIF.toRGBA8(firstPage);
  const canvas = document.createElement("canvas");
  canvas.width = firstPage.width;
  canvas.height = firstPage.height;
  canvas.getContext("2d").putImageData(
    new ImageData(new Uint8ClampedArray(rgba), firstPage.width, firstPage.height),
    0,
    0
  );
  return canvas;
}

async function decodeWithImageElement(file) {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.decoding = "async";
    await new Promise((resolve, reject) => {
      image.onload = resolve;
      image.onerror = () => reject(new Error("图片内容损坏或格式不受当前浏览器支持"));
      image.src = url;
    });
    return image;
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function decodeImage(file) {
  if (file.size > 80 * 1024 * 1024) {
    throw new Error("文件超过 80 MB，请先压缩后再处理");
  }

  let element;
  if (isTiff(file)) {
    element = await decodeTiff(file);
  } else {
    try {
      element = await createImageBitmap(file, { imageOrientation: "from-image" });
    } catch (bitmapError) {
      try {
        element = await decodeWithImageElement(file);
      } catch (imageError) {
        throw new Error("无法解码该图片。请确认文件完整；动图将只读取第一帧");
      }
    }
  }

  const width = element.width || element.naturalWidth;
  const height = element.height || element.naturalHeight;
  if (!width || !height) throw new Error("无法读取图片尺寸");
  if (width * height > 100000000) throw new Error("图片像素超过 1 亿，浏览器内存不足以安全处理");

  return { element, width, height };
}

function replaceSource(nextSource, name, size, label) {
  if (source && source.element && typeof source.element.close === "function") {
    source.element.close();
  }
  source = Object.assign(nextSource, { name, size, label });
  drawSourcePreview();
  elements.imageMeta.textContent = `${name} · ${source.width}×${source.height}${size ? ` · ${formatBytes(size)}` : ""}`;
  setStatus("正在生成预览...", "ready");
  renderPreview();
}

async function loadFile(file) {
  if (!file) return;
  setStatus("正在解码...", "ready");
  try {
    const decoded = await decodeImage(file);
    replaceSource(decoded, file.name || "pasted-image.png", file.size, file.type || "图片");
  } catch (error) {
    console.error(error);
    setStatus("图片解码失败", "error");
    showToast(error.message, true);
  } finally {
    elements.fileInput.value = "";
  }
}

function makeDemoSource() {
  const canvas = document.createElement("canvas");
  canvas.width = 1200;
  canvas.height = 800;
  const context = canvas.getContext("2d");

  const sky = context.createLinearGradient(0, 0, 0, 800);
  sky.addColorStop(0, "#6154a5");
  sky.addColorStop(0.5, "#ee8c82");
  sky.addColorStop(1, "#f7d480");
  context.fillStyle = sky;
  context.fillRect(0, 0, 1200, 800);

  context.fillStyle = "#ffe6a2";
  context.beginPath();
  context.arc(850, 225, 112, 0, Math.PI * 2);
  context.fill();

  context.fillStyle = "#55446f";
  context.beginPath();
  context.moveTo(0, 560);
  context.lineTo(260, 270);
  context.lineTo(480, 560);
  context.lineTo(680, 340);
  context.lineTo(970, 590);
  context.lineTo(1200, 390);
  context.lineTo(1200, 800);
  context.lineTo(0, 800);
  context.closePath();
  context.fill();

  context.fillStyle = "#292c4b";
  context.beginPath();
  context.moveTo(0, 660);
  context.lineTo(250, 480);
  context.lineTo(500, 680);
  context.lineTo(780, 490);
  context.lineTo(1200, 690);
  context.lineTo(1200, 800);
  context.lineTo(0, 800);
  context.closePath();
  context.fill();

  context.fillStyle = "#f3f0dc";
  context.font = "900 104px Courier New, monospace";
  context.fillText("TOUCH GRASS", 65, 145);
  context.font = "700 28px Courier New, monospace";
  context.fillText("A VERY HIGH-RESOLUTION PICTURE", 72, 198);

  context.fillStyle = "#c7f464";
  for (let x = 72; x < 440; x += 32) context.fillRect(x, 710, 19, 19);

  return { element: canvas, width: 1200, height: 800 };
}

async function readClipboard() {
  if (!navigator.clipboard || !navigator.clipboard.read) {
    showToast("当前环境不允许直接读取剪贴板，请在页面按 Ctrl+V", true);
    return;
  }
  try {
    const items = await navigator.clipboard.read();
    for (const item of items) {
      const imageType = item.types.find((type) => type.startsWith("image/"));
      if (!imageType) continue;
      const blob = await item.getType(imageType);
      const extension = imageType.split("/")[1] || "png";
      await loadFile(new File([blob], `clipboard-image.${extension}`, { type: imageType }));
      return;
    }
    showToast("剪贴板里没有图片，请先复制图片", true);
  } catch (error) {
    showToast("读取剪贴板被拒绝，请直接在页面按 Ctrl+V", true);
  }
}

function exportBaseName() {
  const original = source ? source.name.replace(/\.[^.]+$/, "") : "image";
  return original.replace(/[\\/:*?"<>|]/g, "_") || "image";
}

async function exportImage() {
  if (!source || exporting) return;
  exporting = true;
  elements.downloadButton.disabled = true;
  elements.processing.hidden = false;

  try {
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const format = elements.exportFormat.value;
    const maxEdge = elements.exportSize.value === "original" ? 6000 : Number(elements.exportSize.value);
    const exportCanvas = document.createElement("canvas");
    renderQuantized(exportCanvas, maxEdge);

    let outputCanvas = exportCanvas;
    if (format === "jpeg") {
      outputCanvas = document.createElement("canvas");
      outputCanvas.width = exportCanvas.width;
      outputCanvas.height = exportCanvas.height;
      const context = outputCanvas.getContext("2d");
      context.fillStyle = "#ffffff";
      context.fillRect(0, 0, outputCanvas.width, outputCanvas.height);
      context.drawImage(exportCanvas, 0, 0);
    }

    const mime = `image/${format}`;
    const blob = await canvasToBlob(outputCanvas, mime);
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    const suffix = getOptions().colorCount <= 16 ? "4bit" : "8bit";
    const extension = format === "jpeg" ? "jpg" : format;
    anchor.href = url;
    anchor.download = `${exportBaseName()}_${suffix}.${extension}`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast(`已导出 ${outputCanvas.width}×${outputCanvas.height} ${extension.toUpperCase()} 图片`);
  } catch (error) {
    console.error(error);
    showToast(`导出失败：${error.message}`, true);
  } finally {
    exporting = false;
    elements.downloadButton.disabled = false;
    elements.processing.hidden = true;
  }
}

async function copyResult() {
  if (!source) return;
  if (!navigator.clipboard || !navigator.clipboard.write || typeof ClipboardItem === "undefined") {
    showToast("当前浏览器不支持复制画布，请下载图片；用 localhost 打开可启用此功能", true);
    return;
  }
  try {
    const blob = await canvasToBlob(elements.resultCanvas);
    await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
    showToast("量化结果已复制为 PNG");
  } catch (error) {
    showToast("复制被浏览器拒绝，请改用下载图片", true);
  }
}

elements.chooseButton.addEventListener("click", (event) => {
  event.stopPropagation();
  elements.fileInput.click();
});
elements.clipboardButton.addEventListener("click", (event) => {
  event.stopPropagation();
  readClipboard();
});
elements.dropZone.addEventListener("click", (event) => {
  if (event.target.closest("button")) return;
  elements.fileInput.click();
});
elements.dropZone.addEventListener("keydown", (event) => {
  if (event.key === "Enter" || event.key === " ") {
    event.preventDefault();
    elements.fileInput.click();
  }
});
elements.fileInput.addEventListener("change", () => loadFile(elements.fileInput.files[0]));
elements.demoButton.addEventListener("click", () => {
  replaceSource(makeDemoSource(), "demo-landscape.png", 0, "演示图");
  showToast("演示图已生成，试试 4bit 预设");
});

$$('.preset').forEach((button) => button.addEventListener("click", () => applyPreset(button.dataset.preset)));
[elements.pixelSize, elements.colorCount, elements.dither, elements.softness].forEach((input) => {
  input.addEventListener("input", () => {
    updateControlLabels();
    schedulePreview();
  });
});
elements.resetButton.addEventListener("click", () => applyPreset("8bit"));
elements.downloadButton.addEventListener("click", exportImage);
elements.copyButton.addEventListener("click", copyResult);

document.addEventListener("paste", (event) => {
  const files = [...(event.clipboardData?.items || [])]
    .filter((item) => item.kind === "file")
    .map((item) => item.getAsFile())
    .filter(Boolean);
  if (!files.length) return;
  event.preventDefault();
  loadFile(files[0]);
});

document.addEventListener("dragenter", (event) => {
  if (![...(event.dataTransfer?.types || [])].includes("Files")) return;
  event.preventDefault();
  dragDepth += 1;
  elements.dropOverlay.hidden = false;
  elements.dropZone.classList.add("dragging");
});
document.addEventListener("dragover", (event) => {
  if ([...(event.dataTransfer?.types || [])].includes("Files")) event.preventDefault();
});
document.addEventListener("dragleave", (event) => {
  if (![...(event.dataTransfer?.types || [])].includes("Files")) return;
  dragDepth = Math.max(0, dragDepth - 1);
  if (dragDepth === 0) {
    elements.dropOverlay.hidden = true;
    elements.dropZone.classList.remove("dragging");
  }
});
document.addEventListener("drop", (event) => {
  event.preventDefault();
  dragDepth = 0;
  elements.dropOverlay.hidden = true;
  elements.dropZone.classList.remove("dragging");
  const files = [...(event.dataTransfer?.files || [])];
  if (files.length) loadFile(files[0]);
});

updateControlLabels();
