"use strict";

const modes = [
  ["depth_normalized", "Depth"], ["normal", "Surface normals"],
  ["albedo", "Albedo"], ["irradiance", "Irradiance"],
];
const byId = id => document.getElementById(id);
const baseline = byId("baseline");
const overview = byId("overview");
const slider = byId("zoom");
const magnification = byId("magnification");
const native = byId("native");
const panelGrid = byId("panels");
const loading = byId("highres-loading");
const viewStatus = byId("view-status");
const gridView = byId("grid-view");
const wipeView = byId("wipe-view");
const defaultZoom = slider.defaultValue;
const imageCenter = { x: 0.5, y: 0.5 };
const panDirections = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

let scene = Math.max(0, SCENES.findIndex(item => item.id === "workshop"));
let mode = modes[0][0];
let hoverCenter = null;
let lockedCenter = null;
let nativePixels = false;
let wipe = false;
let wipeSplit = 50;
let dividerPointer = null;
let frames = [];
let layers = [];
let fullState = "idle";

function options(container, entries, onSelect) {
  return entries.map(({label, image}, index) => {
    const button = document.createElement("button");
    button.type = "button";
    if (image) {
      const thumbnail = new Image();
      thumbnail.src = image;
      thumbnail.alt = "";
      button.append(thumbnail);
    }
    const caption = document.createElement("span");
    caption.textContent = label;
    button.append(caption);
    button.addEventListener("click", () => onSelect(index));
    container.append(button);
    return button;
  });
}

function path(name, extension = "webp") {
  return `assets/${SCENES[scene].id}/${name}.${extension}`;
}

const sceneButtons = options(byId("scenes"), SCENES.map(item => ({
  label: item.name, image: `assets/${item.id}/thumb.webp`,
})), index => {
  scene = index;
  resetView();
  selectScene();
});

const modeButtons = options(byId("modalities"), modes.map(([, label]) => ({label})), index => {
  mode = modes[index][0];
  renderPanels();
});

function selectScene() {
  const item = SCENES[scene];
  sceneButtons.forEach((button, index) => button.setAttribute("aria-pressed", String(index === scene)));
  byId("resolution").textContent = `${item.name} · ${item.size.join(" × ")} px`;
  byId("source").href = item.credit;
  const size = Math.min(125 / item.size[0], 90 / item.size[1]);
  const thumb = byId("overview-image");
  thumb.width = Math.round(item.size[0] * size);
  thumb.height = Math.round(item.size[1] * size);
  thumb.src = path("rgb");
  renderPanels();
}

function renderPanels() {
  hoverCenter = null;
  dividerPointer = null;
  frames = [];
  layers = [];
  fullState = "idle";
  viewStatus.textContent = "";
  const item = SCENES[scene];
  const selected = baseline.selectedOptions[0].textContent;
  const property = modes.find(([key]) => key === mode)[1];
  modeButtons.forEach((button, index) => button.setAttribute("aria-pressed", String(modes[index][0] === mode)));
  const comparison = [
    ["rgb", "RGB guide"],
    [`${mode}-bilinear`, "Bilinear input"],
    [`${mode}-${baseline.value}`, selected],
    [`${mode}-ours`, "RGBX-SR"],
  ];
  panelGrid.classList.toggle("wipe", wipe);
  if (wipe) {
    const both = makePanel("Low-res input (bilinear)", `${item.name} ${property}, before and after`);
    const reveal = document.createElement("span");
    reveal.textContent = "RGBX-SR";
    const inputLabel = document.createElement("span");
    inputLabel.textContent = "Low-res input (bilinear)";
    both.caption.replaceChildren(inputLabel, reveal);
    addLayer(both.frame, comparison[1][0], inputLabel.textContent);
    const output = document.createElement("span");
    output.className = "wipe-layer";
    addLayer(output, comparison[3][0], reveal.textContent);
    both.frame.append(output);
    both.viewport.append(makeDivider(both.viewport));
    panelGrid.replaceChildren(both.figure);
  } else {
    panelGrid.replaceChildren(...comparison.map(([file, label]) => {
      const panel = makePanel(label, `${item.name}, ${label}`);
      addLayer(panel.frame, file, `${item.name} ${file === "rgb" ? "photograph" : property + ", " + label}`);
      return panel.figure;
    }));
  }
  updateView();
}

function makePanel(label, description) {
  const figure = document.createElement("figure");
  figure.className = "panel";
  const caption = document.createElement("figcaption");
  caption.textContent = label;
  const frame = document.createElement("button");
  frame.type = "button";
  frame.className = "frame";
  frame.setAttribute("aria-label", `Zoom from ${description}`);
  frame.setAttribute("aria-describedby", "overview-help");
  const viewport = wipe ? document.createElement("div") : frame;
  if (wipe) {
    viewport.className = "wipe-viewport";
    viewport.append(frame);
  }
  viewport.addEventListener("pointerenter", previewCrop);
  viewport.addEventListener("pointermove", previewCrop);
  const clearHover = () => {
    if (dividerPointer === null) clearPreview();
  };
  viewport.addEventListener("pointerleave", clearHover);
  viewport.addEventListener("pointercancel", clearHover);
  frame.addEventListener("click", event => {
    lockCrop(event.detail === 0 ? lockedCenter ?? imageCenter : pointInPanel(event));
  });
  frame.addEventListener("keydown", panCrop);
  figure.append(caption, viewport);
  frames.push(frame);
  return {figure, caption, frame, viewport};
}

function makeDivider(viewport) {
  const divider = document.createElement("div");
  divider.className = "wipe-divider";
  divider.tabIndex = 0;
  divider.setAttribute("role", "slider");
  divider.setAttribute("aria-label", "Low-res input versus RGBX-SR");
  divider.setAttribute("aria-describedby", "wipe-help");
  divider.setAttribute("aria-valuemin", "0");
  divider.setAttribute("aria-valuemax", "100");
  const handle = document.createElement("span");
  handle.textContent = "↔";
  handle.setAttribute("aria-hidden", "true");
  divider.append(handle);

  function setSplit(value) {
    wipeSplit = restrict(Math.round(value), 0, 100);
    viewport.style.setProperty("--wipe-fraction", wipeSplit / 100);
    divider.setAttribute("aria-valuenow", wipeSplit);
    divider.setAttribute("aria-valuetext", `${wipeSplit}% low-res input, ${100 - wipeSplit}% RGBX-SR`);
  }

  divider.addEventListener("pointerdown", event => {
    if (event.button !== 0 || dividerPointer !== null) return;
    dividerPointer = event.pointerId;
    divider.setPointerCapture(event.pointerId);
  });
  divider.addEventListener("pointermove", event => {
    if (event.pointerId !== dividerPointer) return;
    const frame = viewport.getBoundingClientRect();
    const image = layers[0].image.getBoundingClientRect();
    const left = Math.max(frame.left, image.left);
    const right = Math.min(frame.right, image.right);
    if (right > left) setSplit(100 * (event.clientX - left) / (right - left));
  });
  divider.addEventListener("lostpointercapture", event => {
    if (event.pointerId !== dividerPointer) return;
    dividerPointer = null;
    const {left, right, top, bottom} = viewport.getBoundingClientRect();
    if (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom) {
      clearPreview();
    }
  });
  divider.addEventListener("keydown", event => {
    const changes = {ArrowLeft: -2, ArrowDown: -2, ArrowRight: 2, ArrowUp: 2, PageDown: -10, PageUp: 10};
    const value = event.key === "Home" ? 0 : event.key === "End" ? 100 : wipeSplit + changes[event.key];
    if (!Number.isFinite(value)) return;
    event.preventDefault();
    setSplit(value);
  });
  setSplit(wipeSplit);
  return divider;
}

function addLayer(container, file, alt) {
  const image = new Image();
  image.alt = alt;
  image.draggable = false;
  image.src = path(file);
  container.append(image);
  layers.push({image, full: path(file, "jpg")});
}

async function loadFullResolution() {
  const requested = layers;
  fullState = "loading";
  const results = await Promise.allSettled(requested.map(async ({image, full}) => {
    const original = new Image();
    original.alt = image.alt;
    original.draggable = false;
    original.src = full;
    await original.decode();
    return original;
  }));
  if (layers !== requested) return;
  results.forEach((result, index) => {
    const layer = requested[index];
    if (result.status !== "fulfilled") {
      layer.image.closest(".frame").dataset.previewOnly = "true";
      return;
    }
    layer.image.replaceWith(result.value);
    layer.image = result.value;
  });
  fullState = results.every(result => result.status === "fulfilled") ? "ready" : "partial";
  if (fullState === "partial") {
    viewStatus.textContent = "Some full-resolution images could not load. Those panels show a preview.";
  }
  updateView();
}

function restrict(value, low, high) {
  return Math.max(low, Math.min(high, value));
}

function imagePoint(event, bounds) {
  return {
    x: restrict((event.clientX - bounds.left) / bounds.width, 0, 1),
    y: restrict((event.clientY - bounds.top) / bounds.height, 0, 1),
  };
}

function pointInPanel(event) {
  // Map the pointer to the fitted image, where it would be before zooming.
  const bounds = event.currentTarget.getBoundingClientRect();
  const [width, height] = SCENES[scene].size;
  const fit = Math.min(bounds.width / width, bounds.height / height);
  const fittedWidth = width * fit;
  const fittedHeight = height * fit;
  return imagePoint(event, {
    left: bounds.left + (bounds.width - fittedWidth) / 2,
    top: bounds.top + (bounds.height - fittedHeight) / 2,
    width: fittedWidth,
    height: fittedHeight,
  });
}

function previewCrop(event) {
  if (event.pointerType === "touch" || dividerPointer !== null) return;
  hoverCenter = pointInPanel(event);
  updateView();
}

function clearPreview() {
  hoverCenter = null;
  updateView();
}

function lockCrop(point) {
  lockedCenter = point;
  clearPreview();
}

function panCrop(event) {
  const direction = panDirections[event.key];
  if (!direction) return;
  event.preventDefault();
  const center = hoverCenter ?? lockedCenter ?? imageCenter;
  lockCrop({
    x: restrict(center.x + direction[0] * 0.04, 0, 1),
    y: restrict(center.y + direction[1] * 0.04, 0, 1),
  });
}

function resetView() {
  lockedCenter = null;
  slider.value = defaultZoom;
  nativePixels = false;
  updateNativeControl();
  clearPreview();
}

function updateView() {
  if (!frames.length) return;
  const [width, height] = SCENES[scene].size;
  const {clientWidth, clientHeight} = frames[0];
  if (!clientWidth || !clientHeight) return;
  const zoom = Number(slider.value);
  const activeCenter = hoverCenter ?? lockedCenter;
  const center = activeCenter ?? imageCenter;
  const fit = Math.min(clientWidth / width, clientHeight / height);
  const needsFull = wipe || nativePixels || (activeCenter && zoom > 1);
  if (needsFull && fullState === "idle") loadFullResolution();
  const isLoading = Boolean(needsFull && fullState === "loading");
  loading.hidden = !isLoading;
  const scale = isLoading ? fit : nativePixels ? 1 / (window.devicePixelRatio || 1) : fit * (activeCenter ? zoom : 1);
  const imageWidth = width * scale;
  const imageHeight = height * scale;
  const left = imageWidth > clientWidth
    ? restrict(clientWidth / 2 - center.x * imageWidth, clientWidth - imageWidth, 0)
    : (clientWidth - imageWidth) / 2;
  const top = imageHeight > clientHeight
    ? restrict(clientHeight / 2 - center.y * imageHeight, clientHeight - imageHeight, 0)
    : (clientHeight - imageHeight) / 2;

  for (const {image} of layers) {
    image.style.width = `${imageWidth}px`;
    image.style.height = `${imageHeight}px`;
    image.style.transform = `translate(${left}px, ${top}px)`;
  }
  if (wipe) {
    const viewport = frames[0].parentElement;
    const start = Math.max(0, left);
    viewport.style.setProperty("--wipe-start", `${start}px`);
    viewport.style.setProperty("--wipe-width", `${Math.min(clientWidth, left + imageWidth) - start}px`);
  }

  const region = byId("region");
  const cropWidth = Math.min(1, clientWidth / imageWidth);
  const cropHeight = Math.min(1, clientHeight / imageHeight);
  region.hidden = cropWidth === 1 && cropHeight === 1;
  region.style.width = `${cropWidth * 100}%`;
  region.style.height = `${cropHeight * 100}%`;
  region.style.left = `${restrict((clientWidth / 2 - left) / imageWidth, 0, 1) * 100}%`;
  region.style.top = `${restrict((clientHeight / 2 - top) / imageHeight, 0, 1) * 100}%`;
  const label = nativePixels ? "1:1" : `${zoom}×`;
  if (magnification.value !== label) magnification.value = label;
}

function followPointer(event) {
  lockCrop(imagePoint(event, byId("overview-image").getBoundingClientRect()));
}

overview.addEventListener("pointerdown", event => {
  overview.setPointerCapture(event.pointerId);
  followPointer(event);
});
overview.addEventListener("pointermove", event => {
  if (event.pointerType === "mouse" || overview.hasPointerCapture(event.pointerId)) followPointer(event);
});
overview.addEventListener("click", event => {
  if (event.detail === 0) lockCrop(lockedCenter ?? imageCenter);
});
overview.addEventListener("keydown", panCrop);

baseline.addEventListener("change", renderPanels);
function setLayout(useWipe) {
  if (wipe === useWipe) return;
  wipe = useWipe;
  gridView.setAttribute("aria-pressed", String(!wipe));
  wipeView.setAttribute("aria-pressed", String(wipe));
  byId("baseline-control").hidden = wipe;
  byId("wipe-help").hidden = !wipe;
  renderPanels();
}
gridView.addEventListener("click", () => setLayout(false));
wipeView.addEventListener("click", () => setLayout(true));
slider.addEventListener("input", () => lockCrop(lockedCenter ?? imageCenter));
native.addEventListener("click", () => {
  nativePixels = !nativePixels;
  updateNativeControl();
  updateView();
});
function updateNativeControl() {
  slider.disabled = nativePixels;
  native.setAttribute("aria-pressed", String(nativePixels));
}
byId("reset").addEventListener("click", resetView);
byId("explore").addEventListener("keydown", event => {
  if (event.key === "Escape") resetView();
});
new ResizeObserver(updateView).observe(panelGrid);
selectScene();
