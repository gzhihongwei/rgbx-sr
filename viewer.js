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
const defaultZoom = slider.defaultValue;
const imageCenter = { x: 0.5, y: 0.5 };
const panDirections = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

let scene = Math.max(0, SCENES.findIndex(item => item.id === "workshop"));
let mode = modes[0][0];
let hoverCenter = null;
let lockedCenter = null;
let nativePixels = false;
let panels = [];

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
  const item = SCENES[scene];
  const selected = baseline.selectedOptions[0].textContent;
  const property = modes.find(([key]) => key === mode)[1];
  modeButtons.forEach((button, index) => button.setAttribute("aria-pressed", String(modes[index][0] === mode)));
  byId("view-status").textContent = "";
  panels = [
    ["rgb", "RGB guide", `${item.name} RGB photograph`],
    [`${mode}-${baseline.value}`, selected, `${item.name} ${property}, ${selected}`],
    [`${mode}-ours`, "RGBX-SR", `${item.name} ${property}, RGBX-SR`],
  ].map(([file, label, alt]) => {
    const figure = document.createElement("figure");
    figure.className = "panel";
    const caption = document.createElement("figcaption");
    caption.textContent = label;
    const frame = document.createElement("button");
    frame.type = "button";
    frame.className = "frame";
    frame.setAttribute("aria-label", `Zoom all comparisons from ${alt}`);
    frame.setAttribute("aria-describedby", "overview-help");
    frame.addEventListener("pointerenter", previewCrop);
    frame.addEventListener("pointermove", previewCrop);
    frame.addEventListener("pointerleave", clearPreview);
    frame.addEventListener("pointercancel", clearPreview);
    frame.addEventListener("click", event => {
      lockCrop(event.detail === 0 ? lockedCenter ?? imageCenter : pointInPanel(event));
    });
    frame.addEventListener("keydown", panCrop);
    const image = new Image();
    image.alt = alt;
    image.draggable = false;
    image.src = path(file);
    frame.append(image);
    figure.append(caption, frame);
    return {figure, frame, image, full: path(file, "jpg"), requested: false};
  });
  byId("panels").replaceChildren(...panels.map(panel => panel.figure));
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
  if (event.pointerType === "touch") return;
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
  if (!panels.length) return;
  const [width, height] = SCENES[scene].size;
  const {clientWidth, clientHeight} = panels[0].frame;
  if (!clientWidth || !clientHeight) return;
  const zoom = Number(slider.value);
  const activeCenter = hoverCenter ?? lockedCenter;
  const center = activeCenter ?? imageCenter;
  const fit = Math.min(clientWidth / width, clientHeight / height);
  const scale = nativePixels ? 1 / (window.devicePixelRatio || 1) : fit * (activeCenter ? zoom : 1);
  const imageWidth = width * scale;
  const imageHeight = height * scale;
  const left = imageWidth > clientWidth
    ? restrict(clientWidth / 2 - center.x * imageWidth, clientWidth - imageWidth, 0)
    : (clientWidth - imageWidth) / 2;
  const top = imageHeight > clientHeight
    ? restrict(clientHeight / 2 - center.y * imageHeight, clientHeight - imageHeight, 0)
    : (clientHeight - imageHeight) / 2;

  for (const panel of panels) {
    panel.image.style.width = `${imageWidth}px`;
    panel.image.style.height = `${imageHeight}px`;
    panel.image.style.transform = `translate(${left}px, ${top}px)`;
    if ((nativePixels || (activeCenter && zoom > 1)) && !panel.requested) {
      panel.requested = true;
      const original = new Image();
      original.onload = () => { panel.image.src = panel.full; };
      original.onerror = () => {
        if (panel.figure.isConnected) byId("view-status").textContent =
          "A full-resolution image could not load. The preview is still available.";
      };
      original.src = panel.full;
    }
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
new ResizeObserver(updateView).observe(byId("panels"));
selectScene();
