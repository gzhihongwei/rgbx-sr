"use strict";

const stages = [
  {
    label: "1 · Flow matching",
    start: "Noised high-resolution target",
    actionLabel: "Training objective",
    action: "Learn the flow velocity",
    description: "20,000 updates adapt the pretrained image model to intrinsic maps. RGB and the low-resolution prediction guide the flow, with supervision for four boundary types.",
  },
  {
    label: "2 · Single-step training",
    start: "Low-resolution intrinsic latent",
    actionLabel: "Training objective",
    action: "Reconstruct the high-resolution map",
    description: "6,000 updates teach the model to correct the low-resolution latent in one step. Reconstruction and gradient losses recover local detail alongside boundary supervision.",
  },
  {
    label: "Inference",
    start: "Low-resolution intrinsic latent",
    actionLabel: "Model prediction",
    action: "One deterministic correction",
    description: "One transformer pass uses the RGB guide and selected low-resolution prediction. The decoder returns a refined intrinsic map at the resolution of the RGB image.",
  },
];

const methodStages = options(byId("method-stages"), stages, selectStage);
const methodModes = options(byId("method-modes"), modes.map(([, label]) => ({label})), selectMethodMode);

function selectStage(index) {
  const stage = stages[index];
  methodStages.forEach((button, i) => button.setAttribute("aria-pressed", String(i === index)));
  byId("method-start").textContent = stage.start;
  byId("method-action-label").textContent = stage.actionLabel;
  byId("method-action").textContent = stage.action;
  byId("method-description").textContent = stage.description;
}

function selectMethodMode(index) {
  const [key, label] = modes[index];
  methodModes.forEach((button, i) => button.setAttribute("aria-pressed", String(i === index)));
  const input = byId("method-input");
  const output = byId("method-output");
  input.src = `assets/workshop/${key}-bilinear.webp`;
  input.alt = `Low-resolution workshop ${label.toLowerCase()} enlarged bilinearly`;
  output.src = `assets/workshop/${key}-ours.webp`;
  output.alt = `RGBX-SR workshop ${label.toLowerCase()}`;
}

selectStage(0);
selectMethodMode(0);
