let currentStep = 1;
let lastDiagnosisData = null;

// Results entered on the "Confirmatory Special Tests" page — persists for
// the current assessment so computeIatrosDiagnosis() can factor real special
// test results into the pattern-match score instead of always guessing blind.
// Cleared whenever a new/blank assessment starts or a saved record loads.
let confirmedTestResults = []; // [{ name: "Drop Arm Test", positive: true|false }]
let pendingConfirmContext = null; // { after: 5 | 6 } — where to go once confirmed/skipped
const CONFIRM_TIE_THRESHOLD = 8; // confidence points — below this, treat as "too close to call"

function goToStep(stepNumber) {
  currentStep = stepNumber;

  const patientsPanel = document.getElementById("patientsPanel");
  const formArea = document.querySelector(".form-area");
  const sidebar = document.querySelector(".sidebar");
  if (patientsPanel && patientsPanel.classList.contains("open")) {
    patientsPanel.classList.remove("open");
  }
  if (formArea) formArea.classList.remove("hidden");
  if (sidebar) sidebar.classList.remove("hidden");

  const pages = document.querySelectorAll(".step-page");
  pages.forEach(page => page.classList.remove("active"));

  const targetId = typeof stepNumber === "string" ? stepNumber : `step${stepNumber}`;
  const activePage = document.getElementById(targetId);
  if (activePage) {
    activePage.classList.add("active");
  }

  const buttons = document.querySelectorAll(".step-btn");
  buttons.forEach((button, index) => {
    if (index + 1 === stepNumber) {
      button.classList.add("active");
    } else {
      button.classList.remove("active");
    }
  });

  window.scrollTo({
    top: 0,
    behavior: "smooth"
  });
}

function selectRadio(clickedButton) {
  const group = clickedButton.parentElement;
  const buttons = group.querySelectorAll(".radio-pill");

  buttons.forEach(button => {
    button.classList.remove("active");
  });

  clickedButton.classList.add("active");
}

function toggleOption(clickedButton) {
  clickedButton.classList.toggle("active");
}

// Shows/hides a password field's text and swaps the eye / eye-off icon.
function togglePasswordVisibility(inputId, buttonEl) {
  const input = document.getElementById(inputId);
  if (!input) return;

  const showing = input.type === "text";
  input.type = showing ? "password" : "text";

  const eyeIcon = buttonEl.querySelector(".eye-icon:not(.eye-icon-off)");
  const eyeOffIcon = buttonEl.querySelector(".eye-icon-off");
  if (eyeIcon && eyeOffIcon) {
    eyeIcon.style.display = showing ? "block" : "none";
    eyeOffIcon.style.display = showing ? "none" : "block";
  }
  buttonEl.setAttribute("aria-label", showing ? "Show password" : "Hide password");
}

// Click-to-expand accordion for long option lists (Aggravating / Relieving factors).
// Panel stays collapsed until the header is clicked, then shows one option per line.
function toggleOptionsPanel(headerEl, panelId) {
  const panel = document.getElementById(panelId);
  if (!panel) return;
  const isOpen = panel.classList.toggle("open");
  headerEl.classList.toggle("open", isOpen);
}

// Body Region is a two-tier picker: pick a primary region (Neck, Shoulder...)
// then pick the specific part within it. The original <select id="bodyRegion">
// stays in the DOM (hidden) as the single source of truth — iatrosMapRegion(),
// validation, saving and loading all keep reading/writing it exactly as before.
function selectBodyRegionPrimary(clickedButton) {
  const group = clickedButton.parentElement;
  group.querySelectorAll(".radio-pill").forEach(btn => btn.classList.remove("active"));
  clickedButton.classList.add("active");

  const region = clickedButton.dataset.region;

  document.querySelectorAll(".body-region-part-group").forEach(partGroup => {
    const isMatch = partGroup.dataset.region === region;
    partGroup.style.display = isMatch ? "flex" : "none";
    if (!isMatch) {
      partGroup.querySelectorAll(".radio-pill.active").forEach(btn => btn.classList.remove("active"));
    }
  });

  // Switching primary region clears whatever specific part was chosen before.
  const bodyRegionSelect = document.getElementById("bodyRegion");
  if (bodyRegionSelect) {
    bodyRegionSelect.value = "";
    bodyRegionSelect.dispatchEvent(new Event("change"));
  }
}

function selectBodyRegionPart(clickedButton) {
  const group = clickedButton.parentElement;
  group.querySelectorAll(".radio-pill").forEach(btn => btn.classList.remove("active"));
  clickedButton.classList.add("active");

  const bodyRegionSelect = document.getElementById("bodyRegion");
  if (bodyRegionSelect) {
    bodyRegionSelect.value = clickedButton.dataset.value;
    bodyRegionSelect.dispatchEvent(new Event("change"));
  }
}

// Restores the primary + part pill UI to match a given saved option label
// (e.g. "Anterior neck") — used when loading a saved patient record, since
// the label is what gets stored, not the raw option value.
function setBodyRegionByLabel(label) {
  const select = document.getElementById("bodyRegion");
  if (!select || !label) return;

  const match = Array.from(select.options).find(opt => opt.textContent.trim() === label);
  if (!match || !match.value) return;

  select.value = match.value;
  const region = match.value.split("_")[0];

  const primaryGroup = document.getElementById("bodyRegionPrimaryGroup");
  if (primaryGroup) {
    primaryGroup.querySelectorAll(".radio-pill").forEach(btn => {
      btn.classList.toggle("active", btn.dataset.region === region);
    });
  }

  document.querySelectorAll(".body-region-part-group").forEach(partGroup => {
    const isMatch = partGroup.dataset.region === region;
    partGroup.style.display = isMatch ? "flex" : "none";
    partGroup.querySelectorAll(".radio-pill").forEach(btn => {
      btn.classList.toggle("active", isMatch && btn.dataset.value === match.value);
    });
  });

  updatePainAreaLabel();
}

function resetBodyRegionPicker() {
  const select = document.getElementById("bodyRegion");
  if (select) select.value = "";

  const primaryGroup = document.getElementById("bodyRegionPrimaryGroup");
  if (primaryGroup) {
    primaryGroup.querySelectorAll(".radio-pill.active").forEach(btn => btn.classList.remove("active"));
  }

  document.querySelectorAll(".body-region-part-group").forEach(partGroup => {
    partGroup.style.display = "none";
    partGroup.querySelectorAll(".radio-pill.active").forEach(btn => btn.classList.remove("active"));
  });
}

function toggleDermatomeRegion(clickedButton, regionId) {
  clickedButton.classList.toggle("active");
  const regionBox = document.getElementById(regionId);
  if (!regionBox) return;
  const isActive = clickedButton.classList.contains("active");
  regionBox.style.display = isActive ? "flex" : "none";
  if (!isActive) {
    regionBox.querySelectorAll(".radio-pill.active").forEach(pill => pill.classList.remove("active"));
  }
}

function updateNPRS() {
  const scale = document.getElementById("nprsScale");
  const value = document.getElementById("nprsValue");
  const status = document.getElementById("nprsStatus");
  const summaryPain = document.getElementById("summaryPain");
  const nprsBox = document.getElementById("nprsBox");

  const painScore = Number(scale.value);
  const percentage = painScore * 10;

  value.textContent = painScore;

  nprsBox.classList.remove("nprs-level-green", "nprs-level-orange", "nprs-level-red");

  let color = "";
  let label = "";

  if (painScore >= 0 && painScore <= 3) {
    nprsBox.classList.add("nprs-level-green");
    color = "#10b981";
    label = "Mild Pain";
  } else if (painScore >= 4 && painScore <= 7) {
    nprsBox.classList.add("nprs-level-orange");
    color = "#f59e0b";
    label = "Moderate Pain";
  } else {
    nprsBox.classList.add("nprs-level-red");
    color = "#ff0000";
    label = "Severe Pain";
  }

  status.textContent = label;

  scale.style.background = `linear-gradient(to right, ${color} ${percentage}%, #e5e7eb ${percentage}%)`;

  if (summaryPain) {
    summaryPain.textContent = painScore + " / 10";
  }
}

function toggleMorningStiffness() {
  const morningBox = document.getElementById("morningStiffnessBox");
  const button = document.querySelector('.toggle-item[data-key="morning_stiffness"]');
  const selected = !!(button && button.classList.contains("active"));

  if (selected) {
    morningBox.classList.add("show");
  } else {
    morningBox.classList.remove("show");
  }
}

// ═══════════════════════════════════════════
// LIVE ANALYSIS SIDEBAR (SIN summary, tissue
// involvement, pain-type predictor, features fit)
// ═══════════════════════════════════════════
function isToggleActive(key) {
  const el = document.querySelector('.toggle-item[data-key="' + key + '"]');
  return !!(el && el.classList.contains("active"));
}

function updateLiveAnalysis() {
  const severityEl = document.getElementById("sb-severity");
  const irritabilityEl = document.getElementById("sb-irritability");
  const natureEl = document.getElementById("sb-nature");
  const vigorEl = document.getElementById("sb-vigor");
  if (!severityEl || !irritabilityEl || !natureEl || !vigorEl) return;

  // ---- Severity (from NPRS pain score) ----
  const nprsScale = document.getElementById("nprsScale");
  const painScore = nprsScale ? Number(nprsScale.value) : 0;
  let severity = "Mild";
  let severityBadge = "badge-green";
  if (painScore >= 8) {
    severity = "Severe";
    severityBadge = "badge-red";
  } else if (painScore >= 4) {
    severity = "Moderate";
    severityBadge = "badge-amber";
  }
  severityEl.innerHTML = `<span class="sin-badge ${severityBadge}">${severity}</span>`;

  // ---- Irritability (provocation ease + settle time + pain score) ----
  const provokedBy = document.getElementById("painProvokedBy")?.value || "";
  const settleTime = document.getElementById("settleTime")?.value || "";
  let irrScore = 0;
  if (provokedBy === "Minimal movement" || provokedBy === "Resting pain") irrScore += 3;
  else if (provokedBy === "Moderate movement") irrScore += 1;
  if (settleTime === "More than 20 minutes" || settleTime === "Does not settle easily") irrScore += 2;
  if (settleTime === "5 - 20 minutes") irrScore += 1;
  if (painScore >= 7) irrScore += 1;

  let irritability = "Low";
  let irrBadge = "badge-green";
  if (irrScore >= 5) {
    irritability = "High";
    irrBadge = "badge-red";
  } else if (irrScore >= 2) {
    irritability = "Moderate";
    irrBadge = "badge-amber";
  }
  irritabilityEl.innerHTML = `<span class="sin-badge ${irrBadge}">${irritability}</span>`;

  // ---- Nature ----
  const morningStiffness = isToggleActive("morning_stiffness");
  const nightPain = isToggleActive("night_pain");
  const relievedByRest = isToggleActive("relieved_by_rest");
  const worseWithActivity = isToggleActive("worse_with_activity");
  const improvesWithActivity = isToggleActive("improves_with_activity");
  const morningDuration = document.getElementById("morningStiffDuration")?.value || "";
  const longMorningStiffness = morningDuration === "30 - 60 minutes" || morningDuration === "More than 60 minutes";

  let nature = "Mechanical";
  let natureBadge = "badge-blue";
  if (morningStiffness && nightPain && longMorningStiffness) {
    nature = "Inflammatory";
    natureBadge = "badge-red";
  } else if (worseWithActivity && relievedByRest && !improvesWithActivity) {
    nature = "Mechanical";
    natureBadge = "badge-blue";
  } else if (improvesWithActivity) {
    nature = "Mechanical (activity-eased)";
    natureBadge = "badge-green";
  }
  natureEl.innerHTML = `<span class="sin-badge ${natureBadge}">${nature}</span>`;

  // ---- Exam vigor recommendation ----
  let vigor = "";
  if (irritability === "High" || painScore >= 8) {
    vigor = "GENTLE: Test to pain onset only. Avoid repeated/overpressure movements.";
  } else if (irritability === "Moderate") {
    vigor = "MODERATE: Approach end-range carefully. Monitor response over 24h.";
  } else {
    vigor = "FULL: End-range and overpressure testing permitted.";
  }
  vigorEl.textContent = vigor;

  // ---- Tissue involvement + pattern match (live from the real IATROS/Mage
  // engine — same computeIatrosDiagnosis() used for the final report, so
  // the sidebar and the report can never show conflicting tissue data) ----
  let diagnosis = null;
  if (typeof computeIatrosDiagnosis === "function") {
    try {
      diagnosis = computeIatrosDiagnosis();
    } catch (e) {
      console.error("IATROS live analysis error:", e);
      diagnosis = null;
    }
  }

  const tissueKeys = ["contractile", "non_contractile", "capsular", "neural", "inflammatory"];
  const mage = diagnosis ? diagnosis.mage : null;
  const mageScores = mage ? mage.scores : null;
  const maxScore = mageScores ? Math.max(...Object.values(mageScores), 1) : 1;
  tissueKeys.forEach((key) => {
    const bar = document.getElementById("bar-" + key);
    const score = document.getElementById("score-" + key);
    const value = mageScores ? mageScores[key] : 0;
    if (bar) bar.style.width = (mageScores ? Math.round((value / maxScore) * 100) : 0) + "%";
    if (score) score.textContent = value || 0;
  });

  // ---- IATROS pattern match ----
  const painTypeEl = document.getElementById("sb-painType");
  if (painTypeEl) {
    if (!diagnosis) {
      painTypeEl.textContent = "Select a Body Region (Step 2) to activate";
    } else if (mage.insufficientData) {
      painTypeEl.textContent = "Indeterminate — add ROM / MMT / special test data (Step 3)";
    } else {
      painTypeEl.textContent = diagnosis.primary.diagnosis + " (" + diagnosis.primary.confidence + "% match) — " + diagnosis.tissueLabel;
    }
  }

  // ---- Features fit (driven by IATROS pattern-match confidence) ----
  const featuresEl = document.getElementById("sb-featuresFit");
  if (featuresEl) {
    if (!diagnosis) {
      featuresEl.style.color = "#b45309";
      featuresEl.textContent = "⚠ Select a body region to begin";
    } else if (mage.insufficientData) {
      featuresEl.style.color = "#b45309";
      featuresEl.textContent = "⚠ Awaiting ROM / MMT / special test data";
    } else if (diagnosis.primary.confidence < 40) {
      featuresEl.style.color = "#b45309";
      featuresEl.textContent = "⚠ Low confidence — gather more exam data";
    } else {
      featuresEl.style.color = "#0d9668";
      featuresEl.textContent = "✓ Pattern consistent (" + diagnosis.primary.confidence + "% match)";
    }
  }
}

window.addEventListener("load", function () {
  populateROMMovementPickers();
  updateLiveAnalysis();
  setInterval(updateLiveAnalysis, 1000);
});

/* ---------- ROM normal values (AAOS/AMA standard reference ranges) ---------- */
const ROM_NORMAL_RANGES = {
  "Shoulder Flexion": { arom: "0–180°", prom: "0–180°" },
  "Shoulder Extension": { arom: "0–60°", prom: "0–60°" },
  "Shoulder Abduction": { arom: "0–180°", prom: "0–180°" },
  "Shoulder Adduction": { arom: "0–50°", prom: "0–50°" },
  "Shoulder Internal Rotation": { arom: "0–70°", prom: "0–70°" },
  "Shoulder External Rotation": { arom: "0–90°", prom: "0–90°" },
  "Shoulder Horizontal Abduction": { arom: "0–45°", prom: "0–45°" },
  "Shoulder Horizontal Adduction": { arom: "0–135°", prom: "0–135°" },

  "Elbow Flexion": { arom: "0–150°", prom: "0–150°" },
  "Elbow Extension": { arom: "0°", prom: "0–10° (hyperextension)" },
  "Elbow Pronation": { arom: "0–80°", prom: "0–80°" },
  "Elbow Supination": { arom: "0–90°", prom: "0–90°" },

  "Wrist Flexion": { arom: "0–80°", prom: "0–80°" },
  "Wrist Extension": { arom: "0–70°", prom: "0–70°" },
  "Wrist Radial Deviation": { arom: "0–20°", prom: "0–20°" },
  "Wrist Ulnar Deviation": { arom: "0–30°", prom: "0–30°" },

  "MCP Flexion": { arom: "0–90°", prom: "0–90°" },
  "MCP Extension": { arom: "0–45°", prom: "0–45°" },
  "PIP Flexion": { arom: "0–100°", prom: "0–100°" },
  "PIP Extension": { arom: "0°", prom: "0–10° (hyperextension)" },
  "DIP Flexion": { arom: "0–90°", prom: "0–90°" },
  "DIP Extension": { arom: "0°", prom: "0–20° (hyperextension)" },

  "Thumb CMC Flexion": { arom: "0–15°", prom: "0–15°" },
  "Thumb CMC Extension": { arom: "0–20°", prom: "0–20°" },
  "Thumb CMC Palmar Abduction": { arom: "0–70°", prom: "0–70°" },
  "Thumb CMC Radial Abduction": { arom: "0–60°", prom: "0–60°" },
  "Thumb MCP Flexion": { arom: "0–50°", prom: "0–50°" },
  "Thumb MCP Extension": { arom: "0–10°", prom: "0–20°" },
  "Thumb IP Flexion": { arom: "0–80°", prom: "0–80°" },
  "Thumb IP Extension": { arom: "0°", prom: "0–20°" },

  "Hip Flexion": { arom: "0–120°", prom: "0–120°" },
  "Hip Extension": { arom: "0–20°", prom: "0–20°" },
  "Hip Abduction": { arom: "0–45°", prom: "0–45°" },
  "Hip Adduction": { arom: "0–30°", prom: "0–30°" },
  "Hip Internal Rotation": { arom: "0–45°", prom: "0–45°" },
  "Hip External Rotation": { arom: "0–45°", prom: "0–45°" },

  "Knee Flexion": { arom: "0–135°", prom: "0–135°" },
  "Knee Extension": { arom: "0°", prom: "0–10° (hyperextension)" },

  "Ankle Dorsiflexion": { arom: "0–20°", prom: "0–20°" },
  "Ankle Plantarflexion": { arom: "0–50°", prom: "0–50°" },

  "Foot Inversion": { arom: "0–35°", prom: "0–35°" },
  "Foot Eversion": { arom: "0–15°", prom: "0–15°" },
  "Great Toe Flexion": { arom: "0–45°", prom: "0–45°" },
  "Great Toe Extension": { arom: "0–70°", prom: "0–70°" },

  "Cervical Flexion": { arom: "0–45°", prom: "0–45°" },
  "Cervical Extension": { arom: "0–45°", prom: "0–45°" },
  "Cervical Lateral Flexion": { arom: "0–45°", prom: "0–45°" },
  "Cervical Rotation": { arom: "0–60°", prom: "0–60°" },
  "Thoracolumbar Flexion": { arom: "0–10 cm", prom: "0–10 cm" },
  "Thoracolumbar Extension": { arom: "0–5 cm", prom: "0–5 cm" },
  "Thoracolumbar Right Lateral Flexion": { arom: "0–5 cm", prom: "0–5 cm" },
  "Thoracolumbar Left Lateral Flexion": { arom: "0–5 cm", prom: "0–5 cm" },
};

const ROM_MOVEMENT_GROUPS = [
  { group: "Shoulder", items: ["Shoulder Flexion", "Shoulder Extension", "Shoulder Abduction", "Shoulder Adduction", "Shoulder Internal Rotation", "Shoulder External Rotation", "Shoulder Horizontal Abduction", "Shoulder Horizontal Adduction"] },
  { group: "Elbow", items: ["Elbow Flexion", "Elbow Extension", "Elbow Pronation", "Elbow Supination"] },
  { group: "Wrist", items: ["Wrist Flexion", "Wrist Extension", "Wrist Radial Deviation", "Wrist Ulnar Deviation"] },
  { group: "Hand", items: ["MCP Flexion", "MCP Extension", "PIP Flexion", "PIP Extension", "DIP Flexion", "DIP Extension"] },
  { group: "Thumb", items: ["Thumb CMC Flexion", "Thumb CMC Extension", "Thumb CMC Palmar Abduction", "Thumb CMC Radial Abduction", "Thumb MCP Flexion", "Thumb MCP Extension", "Thumb IP Flexion", "Thumb IP Extension"] },
  { group: "Hip", items: ["Hip Flexion", "Hip Extension", "Hip Abduction", "Hip Adduction", "Hip Internal Rotation", "Hip External Rotation"] },
  { group: "Knee", items: ["Knee Flexion", "Knee Extension"] },
  { group: "Ankle", items: ["Ankle Dorsiflexion", "Ankle Plantarflexion"] },
  { group: "Foot", items: ["Foot Inversion", "Foot Eversion", "Great Toe Flexion", "Great Toe Extension"] },
  { group: "Cervical Spine", items: ["Cervical Flexion", "Cervical Extension", "Cervical Lateral Flexion", "Cervical Rotation"] },
  { group: "Thoracolumbar Spine", items: ["Thoracolumbar Flexion", "Thoracolumbar Extension", "Thoracolumbar Right Lateral Flexion", "Thoracolumbar Left Lateral Flexion"] },
];

function buildROMMovementOptionsHTML() {
  let html = `<option value="">Select ROM movement...</option>`;
  ROM_MOVEMENT_GROUPS.forEach(g => {
    html += `<optgroup label="${g.group}">`;
    g.items.forEach(item => {
      html += `<option value="${item}">${item}</option>`;
    });
    html += `</optgroup>`;
  });
  return html;
}

// Builds the two-tier movement picker (primary group pills, then one vertical
// scrollable list of specific movements per group) plus the hidden <select>
// that stays the single source of truth — same pattern as Body Region.
function buildROMMovementPickerHTML() {
  let html = `<select class="rom-movement" onchange="handleROMMovementChange(this)" style="display:none;">${buildROMMovementOptionsHTML()}</select>`;

  html += `<div class="rom-pill-group rom-movement-primary">`;
  ROM_MOVEMENT_GROUPS.forEach(g => {
    html += `<button type="button" class="radio-pill" data-rom-group="${g.group}" onclick="selectROMMovementPrimary(this)">${g.group}</button>`;
  });
  html += `</div>`;

  ROM_MOVEMENT_GROUPS.forEach(g => {
    html += `<div class="rom-pill-group rom-movement-part options-vertical" data-rom-group="${g.group}" style="display:none;">`;
    g.items.forEach(item => {
      html += `<button type="button" class="radio-pill" data-value="${item}" onclick="selectROMMovementPart(this)">${item}</button>`;
    });
    html += `</div>`;
  });

  return html;
}

// Fills every .rom-movement-picker in the document that hasn't been built yet.
function populateROMMovementPickers() {
  document.querySelectorAll(".rom-movement-picker").forEach(container => {
    if (!container.dataset.built) {
      container.innerHTML = buildROMMovementPickerHTML();
      container.dataset.built = "1";
    }
  });
}

// Clicking a primary group (Shoulder, Elbow...) reveals just that group's
// specific movements and resets whatever movement was previously selected.
function selectROMMovementPrimary(clickedButton) {
  const picker = clickedButton.closest(".rom-movement-picker");
  if (!picker) return;

  picker.querySelectorAll(".rom-movement-primary .radio-pill").forEach(btn => btn.classList.remove("active"));
  clickedButton.classList.add("active");

  const group = clickedButton.dataset.romGroup;
  picker.querySelectorAll(".rom-movement-part").forEach(partGroup => {
    const isMatch = partGroup.dataset.romGroup === group;
    partGroup.style.display = isMatch ? "flex" : "none";
    if (!isMatch) {
      partGroup.querySelectorAll(".radio-pill.active").forEach(btn => btn.classList.remove("active"));
    }
  });

  const select = picker.querySelector("select.rom-movement");
  if (select) {
    select.value = "";
    select.dispatchEvent(new Event("change"));
  }
}

function selectROMMovementPart(clickedButton) {
  const picker = clickedButton.closest(".rom-movement-picker");
  if (!picker) return;

  const partGroup = clickedButton.closest(".rom-movement-part");
  if (partGroup) {
    partGroup.querySelectorAll(".radio-pill").forEach(btn => btn.classList.remove("active"));
  }
  clickedButton.classList.add("active");

  const select = picker.querySelector("select.rom-movement");
  if (select) {
    select.value = clickedButton.dataset.value;
    select.dispatchEvent(new Event("change"));
  }
}

// Keeps the primary/part pills in sync whenever the hidden select's value is
// set programmatically (e.g. restoring a saved patient record).
function syncROMMovementPickerUI(selectEl) {
  const picker = selectEl.closest(".rom-movement-picker");
  if (!picker) return;
  const value = selectEl.value;

  // An empty value happens transiently right after picking a primary region
  // (before a specific movement is chosen) — leave the just-opened primary/part
  // pill state alone instead of collapsing it back down.
  if (!value) return;

  let ownerGroup = null;
  ROM_MOVEMENT_GROUPS.forEach(g => {
    if (g.items.includes(value)) ownerGroup = g.group;
  });

  picker.querySelectorAll(".rom-movement-primary .radio-pill").forEach(btn => {
    btn.classList.toggle("active", btn.dataset.romGroup === ownerGroup);
  });

  picker.querySelectorAll(".rom-movement-part").forEach(partGroup => {
    const isMatch = partGroup.dataset.romGroup === ownerGroup;
    partGroup.style.display = isMatch ? "flex" : "none";
    partGroup.querySelectorAll(".radio-pill").forEach(btn => {
      btn.classList.toggle("active", isMatch && btn.dataset.value === value);
    });
  });
}

// Pulls the highest number out of a range string like "0–180°" or
// "0–10° (hyperextension)" so we know what to set a slider's max to.
function romParseMax(rangeStr) {
  const matches = rangeStr.match(/\d+/g);
  if (!matches) return 0;
  return Math.max(...matches.map(Number));
}

// Called on change of a ROM movement <select> - configures the Active ROM and
// Passive ROM sliders (min/max/default value) to the normal reference range
// for the chosen movement, and shows that reference range next to each label.
function handleROMMovementChange(selectEl) {
  syncROMMovementPickerUI(selectEl);

  const row = selectEl.closest(".assessment-row");
  if (!row) return;

  const aromSlider = row.querySelector(".rom-arom");
  const promSlider = row.querySelector(".rom-prom");
  const aromLabel = row.querySelector(".rom-arom-label");
  const promLabel = row.querySelector(".rom-prom-label");

  const range = ROM_NORMAL_RANGES[selectEl.value];

  if (range) {
    const aromMax = romParseMax(range.arom);
    const promMax = romParseMax(range.prom);

    if (aromSlider) {
      aromSlider.min = 0;
      aromSlider.max = aromMax;
      aromSlider.value = aromMax;
      aromSlider.disabled = false;
      updateROMSliderValue(aromSlider);
    }

    if (promSlider) {
      promSlider.min = 0;
      promSlider.max = promMax;
      promSlider.value = promMax;
      promSlider.disabled = false;
      updateROMSliderValue(promSlider);
    }

    if (aromLabel) aromLabel.textContent = "(normal: " + range.arom + ")";
    if (promLabel) promLabel.textContent = "(normal: " + range.prom + ")";
  } else {
    if (aromSlider) {
      aromSlider.disabled = true;
      aromSlider.value = 0;
      updateROMSliderValue(aromSlider);
    }

    if (promSlider) {
      promSlider.disabled = true;
      promSlider.value = 0;
      updateROMSliderValue(promSlider);
    }

    if (aromLabel) aromLabel.textContent = "";
    if (promLabel) promLabel.textContent = "";
  }
}

// Keeps the little "123°" readout next to a ROM slider in sync as it's dragged.
function updateROMSliderValue(sliderEl) {
  const row = sliderEl.closest(".assessment-row");
  const wrap = sliderEl.closest(".rom-slider-wrap");
  if (!row || !wrap) return;

  const display = wrap.querySelector(".rom-slider-value");
  const movementSelect = row.querySelector("select.rom-movement");
  const movement = movementSelect ? movementSelect.value : "";

  let unit = "°";

  if (
    movement === "Thoracolumbar Flexion" ||
    movement === "Thoracolumbar Extension" ||
    movement === "Thoracolumbar Right Lateral Flexion" ||
    movement === "Thoracolumbar Left Lateral Flexion"
  ) {
    unit = " cm";
  }

  if (display) {
    display.textContent = sliderEl.value + unit;
  }
}

function addROMAssessment() {
  const container = document.getElementById("romContainer");

  container.insertAdjacentHTML("beforeend", `
    <div class="assessment-row">
      <div class="mini-grid">
        <div class="form-group">
          <label>ROM Assessment</label>
          <div class="rom-movement-picker"></div>
        </div>

        <div class="form-group">
          <label>Active ROM</label>
          <div class="rom-slider-wrap">
            <input type="range" class="rom-arom" min="0" max="180" value="0" step="1" disabled
                   oninput="updateROMSliderValue(this)">
            <span class="rom-slider-value rom-arom-value">0</span>
          </div>
          <div class="rom-range-hint rom-arom-label"></div>
        </div>

        <div class="form-group">
          <label>Passive ROM</label>
          <div class="rom-slider-wrap">
            <input type="range" class="rom-prom" min="0" max="180" value="0" step="1" disabled
                   oninput="updateROMSliderValue(this)">
            <span class="rom-slider-value rom-prom-value">0</span>
          </div>
          <div class="rom-range-hint rom-prom-label"></div>
        </div>

        <div class="form-group">
          <label>Pain on Active Movement</label>
          <select class="rom-active-pain">
            <option>No pain</option>
            <option>Mild pain</option>
            <option>Moderate pain</option>
            <option>Severe pain</option>
          </select>
        </div>

        <div class="form-group">
          <label>Pain on Passive Movement</label>
          <select class="rom-passive-pain">
            <option>No pain</option>
            <option>Mild pain</option>
            <option>Moderate pain</option>
            <option>Severe pain</option>
          </select>
        </div>

        <div class="form-group">
          <label>End Feel</label>
          <select class="rom-endfeel">
            <option>Select end feel</option>
            <option>Normal</option>
            <option>Hard</option>
            <option>Firm</option>
            <option>Soft</option>
            <option>Empty</option>
            <option>Muscle spasm</option>
          </select>
        </div>

        <div class="form-group">
          <label>Capsular Pattern</label>
          <div class="radio-group">
            <button type="button" class="radio-pill active" onclick="selectRadio(this)">No</button>
            <button type="button" class="radio-pill rom-capsular-toggle" onclick="selectRadio(this)">Yes</button>
          </div>
        </div>

      </div>

      <button type="button" class="remove-btn" onclick="this.parentElement.remove()">Remove</button>
    </div>
  `);

  populateROMMovementPickers();
}

function addMMTAssessment() {
  const container = document.getElementById("mmtContainer");

  container.insertAdjacentHTML("beforeend", `
    <div class="assessment-row">
      <div class="mini-grid">
        <div class="form-group">
          <label>Muscle Group</label>
          <input type="text" class="mmt-muscle" placeholder="e.g. Quadriceps, Deltoid, Hamstrings">
        </div>

        <div class="form-group">
          <label>MMT Grade</label>
          <select class="mmt-grade-select">
            <option value="">Select grade</option>
            <option value="0/5" title="No visible or palpable muscle contraction.">0/5 – No Contraction</option>
            <option value="1/5" title="Flicker or palpable muscle contraction, but no joint movement.">1/5 – Trace</option>
            <option value="2/5" title="Full range of motion with gravity eliminated.">2/5 – Poor</option>
            <option value="3/5" title="Full range of motion against gravity, but no resistance.">3/5 – Fair</option>
            <option value="4-/5" title="Full range of motion against gravity with slight resistance.">4-/5 – Good-</option>
            <option value="4/5" title="Full range of motion against gravity with moderate resistance.">4/5 – Good</option>
            <option value="4+/5" title="Full range of motion against gravity with strong resistance, but less than normal.">4+/5 – Good+</option>
            <option value="5/5" title="Full range of motion against gravity with maximal resistance (normal muscle strength).">5/5 – Normal</option>
          </select>
          <small class="mmt-hint">Hover an option to see its full description</small>
        </div>

        <div class="form-group">
          <label>Pain on Testing</label>
          <div class="radio-group">
            <button type="button" class="radio-pill active" onclick="selectRadio(this)">No</button>
            <button type="button" class="radio-pill" onclick="selectRadio(this)">Yes</button>
          </div>
        </div>

       
      </div>

      <button type="button" class="remove-btn" onclick="this.parentElement.remove()">Remove</button>
    </div>
  `);
}

function generateAssessment(silent) {
  const redFlags = document.querySelectorAll(".red-flag.active");
  const yellowFlags = document.querySelectorAll(".yellow-flag.active");

  const riskResult = document.getElementById("riskResult");
  const flagResult = document.getElementById("flagResult");
  const recommendationResult = document.getElementById("recommendationResult");
  const resultBox = document.getElementById("resultBox");
  const summaryRisk = document.getElementById("summaryRisk");

  let riskLevel = "";
  let recommendation = "";

  if (redFlags.length > 0) {
    riskLevel = "High Risk";
    recommendation = "Medical referral recommended before continuing treatment.";
  } else if (yellowFlags.length >= 3) {
    riskLevel = "Moderate Risk";
    recommendation = "Continue assessment with caution and consider psychosocial factors.";
  } else {
    riskLevel = "Low Risk";
    recommendation = "Continue physiotherapy assessment and treatment planning.";
  }

  // Run the IATROS 378-condition pattern-matching engine on top of the
  // existing red/yellow flag risk logic above (red/yellow flag safety
  // screening always takes priority and is never overridden by it).
  let diagnosis = null;
  if (typeof computeIatrosDiagnosis === "function") {
    try {
      diagnosis = computeIatrosDiagnosis();
    } catch (e) {
      console.error("IATROS diagnostic engine error:", e);
      diagnosis = null;
    }
  }

  riskResult.textContent = riskLevel;
  flagResult.textContent = redFlags.length + " red flag(s), " + yellowFlags.length + " yellow flag(s)";

  if (diagnosis && diagnosis.primary) {
    const p = diagnosis.primary;
    const diffText = diagnosis.differentials.length
      ? diagnosis.differentials.map(d => d.diagnosis + " (" + d.icd + ", " + d.confidence + "%)").join(", ")
      : "";
    recommendationResult.innerHTML =
      recommendation +
      "<br><br><strong>Likely diagnosis:</strong> " + p.diagnosis + (p.icd ? " (" + p.icd + ")" : "") +
      " — " + p.confidence + "% pattern match" +
      "<br><strong>Tissue pattern:</strong> " + diagnosis.tissueLabel +
      (diffText ? "<br><strong>Differentials to rule out:</strong> " + diffText : "") +
      (p.tests && p.tests.length ? "<br><strong>Confirm with:</strong> " + p.tests.join(", ") : "");
  } else {
    recommendationResult.textContent = recommendation;
  }

  if (summaryRisk) {
    summaryRisk.textContent = riskLevel;
  }

  // Auto-fill the existing "Final Clinical Notes" textarea (now on the
  // report page, step5) with a full IATROS-style report, but only if the
  // assessor hasn't already typed their own notes there.
  if (diagnosis) {
    const step5 = document.getElementById("step5");
    const notesGroup = step5 ? findFormGroupByLabel(step5, "Final Clinical Notes") : null;
    const notesField = notesGroup ? notesGroup.querySelector("textarea") : null;
    if (notesField && !notesField.value.trim()) {
      notesField.value = buildIatrosSoapNote(diagnosis, riskLevel, redFlags.length, yellowFlags.length);
    }
  }

  resultBox.classList.add("show");

  // Keep a snapshot of everything this run produced so the separate,
  // more detailed report page (step 6) can render a full breakdown
  // without re-running the pattern-match engine or re-reading the DOM.
  lastDiagnosisData = {
    diagnosis,
    riskLevel,
    recommendation,
    redFlags: Array.from(redFlags).map(getButtonLabelText),
    yellowFlags: Array.from(yellowFlags).map(getButtonLabelText)
  };

  if (!silent) {
    resultBox.scrollIntoView({
      behavior: "smooth",
      block: "center"
    });
  }
}
const REQUIRED_FIELDS = {
  1: [
    "Patient Name",
    "Age",
    "Gender",
    "Occupation",
    "Chief Concern",
    "Activity Level",
    "Onset Type",
    "Duration"
  ],

  2: [
    "Body Region / Specific Part"
  ],

  3: [
    "ROM Assessment",
    "Active ROM",
    "Passive ROM",
    "End Feel",
    "Muscle Group",
    "MMT Grade"
  ],

  4: [
    "Suggested Action",
    "Clinical Priority"
  ]
};

function validateAndGo(currentPage, nextPage) {
  const isValid = validateStep(currentPage, true);

  if (isValid) {
    goToStep(nextPage);
  }
}

function validateAndGenerate() {
  for (let step = 1; step <= 4; step++) {
    const isValid = validateStep(step, false);

    if (!isValid) {
      goToStep(step);

      setTimeout(() => {
        validateStep(step, true);
      }, 100);

      return;
    }
  }

  generateAssessment();

  const diag = lastDiagnosisData && lastDiagnosisData.diagnosis;
  if (diag && diag.tieInfo) {
    pendingConfirmContext = { after: 5 };
    renderConfirmatoryTestsPage(diag.tieInfo);
    goToStep("stepConfirmTests");
  } else {
    goToStep(5);
  }
}

// Opens the separate, more detailed assessment result page (step 6). Runs
// the same validation as "Generate Assessment" first, since the detailed
// report depends on data from every earlier step.
function viewDetailedReport() {
  for (let step = 1; step <= 4; step++) {
    const isValid = validateStep(step, false);

    if (!isValid) {
      goToStep(step);

      setTimeout(() => {
        validateStep(step, true);
      }, 100);

      return;
    }
  }

  generateAssessment(true);

  const diag = lastDiagnosisData && lastDiagnosisData.diagnosis;
  if (diag && diag.tieInfo) {
    pendingConfirmContext = { after: 6 };
    renderConfirmatoryTestsPage(diag.tieInfo);
    goToStep("stepConfirmTests");
    return;
  }

  renderDetailedReport();
  goToStep(6);
}

/* ---------- Confirmatory Special Tests page ---------- */

// Builds the tie summary + Positive/Negative/Not tested pills for each
// unanswered test that would help separate the top two candidates.
function renderConfirmatoryTestsPage(tieInfo) {
  const [top, second] = tieInfo.candidates;

  const summaryEl = document.getElementById("confirmTiedSummary");
  if (summaryEl) {
    summaryEl.innerHTML = `
      <div class="tie-callout">
        The pattern-match engine can't confidently separate these two diagnoses from the assessment data alone —
        perform the test(s) below and enter what you find. The result will be used to recalculate the final diagnosis.
        <div class="tie-score-chips">
          <span class="tie-score-chip">${escapeHtml(top.diagnosis)} — ${top.confidence}%</span>
          <span class="tie-score-chip">${escapeHtml(second.diagnosis)} — ${second.confidence}%</span>
        </div>
      </div>
    `;
  }

  const listEl = document.getElementById("confirmTestsList");
  if (listEl) {
    if (!tieInfo.unanswered.length) {
      listEl.innerHTML = `<p class="confirm-tests-empty">No further tests on file — continue to generate the assessment.</p>`;
    } else {
      listEl.innerHTML = tieInfo.unanswered.map(name => `
        <div class="confirm-test-row" data-test-name="${escapeHtml(name)}">
          <div class="confirm-test-name">${escapeHtml(name)}</div>
          <div class="radio-group">
            <button type="button" class="radio-pill" data-result="positive" onclick="selectRadio(this)">Positive</button>
            <button type="button" class="radio-pill" data-result="negative" onclick="selectRadio(this)">Negative</button>
            <button type="button" class="radio-pill" data-result="not_tested" onclick="selectRadio(this)">Not tested</button>
          </div>
        </div>
      `).join("");
    }
  }
}

// Reads whatever the clinician selected for each test row, stores it in
// confirmedTestResults (skipping "Not tested" rows so they stay unanswered
// rather than silently counting as negative), then regenerates the report.
function submitConfirmatoryTests() {
  const rows = document.querySelectorAll("#confirmTestsList .confirm-test-row");
  rows.forEach(row => {
    const name = row.dataset.testName;
    const selected = row.querySelector(".radio-pill.active");
    const result = selected ? selected.dataset.result : "not_tested";
    if (!name || result === "not_tested") return;

    confirmedTestResults = confirmedTestResults.filter(t => t.name !== name);
    confirmedTestResults.push({ name, positive: result === "positive" });
  });

  finishConfirmatoryFlow();
}

// Clinician chose not to perform the test(s) right now — proceed with the
// best estimate the pattern-match engine already produced.
function skipConfirmatoryTests() {
  finishConfirmatoryFlow();
}

function finishConfirmatoryFlow() {
  const ctx = pendingConfirmContext || { after: 5 };
  pendingConfirmContext = null;

  if (ctx.after === 6) {
    generateAssessment(true);
    renderDetailedReport();
    goToStep(6);
  } else {
    generateAssessment();
    goToStep(5);
  }
}

function printDetailedReport() {
  renderDetailedReport();
  setTimeout(() => {
    window.print();
  }, 150);
}

function validateStep(stepNumber, shouldScroll) {
  const page = document.getElementById(`step${stepNumber}`);
  const requiredLabels = REQUIRED_FIELDS[stepNumber] || [];

  clearValidationErrors(page);

  let firstErrorGroup = null;
  let hasError = false;

  requiredLabels.forEach(labelText => {
    const fieldGroup = findFormGroupByLabel(page, labelText);

    if (!fieldGroup) {
      return;
    }

    const field = fieldGroup.querySelector("input, select, textarea");

    if (!field) {
      return;
    }

    const empty = isFieldEmpty(field);

    if (empty) {
      hasError = true;

      fieldGroup.classList.add("has-error");

      const error = document.createElement("div");
      error.className = "error-message";
      error.textContent = "This field is required";
      fieldGroup.appendChild(error);

      if (!firstErrorGroup) {
        firstErrorGroup = fieldGroup;
      }
    }
  });

  showPageError(page, hasError);

  if (hasError && shouldScroll && firstErrorGroup) {
    firstErrorGroup.scrollIntoView({
      behavior: "smooth",
      block: "center"
    });
  }

  return !hasError;
}

function findFormGroupByLabel(page, labelText) {
  const formGroups = page.querySelectorAll(".form-group");

  for (let group of formGroups) {
    const label = group.querySelector("label");

    if (label && label.textContent.trim() === labelText) {
      return group;
    }
  }

  return null;
}

function isFieldEmpty(field) {
  if (field.tagName === "SELECT") {
    const selectedOption = field.options[field.selectedIndex];
    const selectedText = selectedOption ? selectedOption.textContent.trim().toLowerCase() : "";

    return field.value.trim() === "" || selectedText.startsWith("select");
  }

  return field.value.trim() === "";
}

function clearValidationErrors(page) {
  const errorGroups = page.querySelectorAll(".form-group.has-error");
  const messages = page.querySelectorAll(".error-message");

  errorGroups.forEach(group => {
    group.classList.remove("has-error");
  });

  messages.forEach(message => {
    message.remove();
  });

  const alert = page.querySelector(".page-error-alert");
  if (alert) {
    alert.classList.remove("show");
  }
}

function showPageError(page, hasError) {
  let alertBox = page.querySelector(".page-error-alert");

  if (!alertBox) {
    alertBox = document.createElement("div");
    alertBox.className = "page-error-alert";
    alertBox.textContent = "Please fill all required fields before continuing.";
    page.insertBefore(alertBox, page.firstElementChild);
  }

  if (hasError) {
    alertBox.classList.add("show");
  } else {
    alertBox.classList.remove("show");
  }
}
function generatePatientID() {
  // Manual Patient ID mode: students enter Patient ID manually.
  return;
}
/*
  NOTE ON LOGIN SECURITY
  ----------------------
  This is a static, front-end-only page (no server) — accounts created here
  are saved with localStorage, which lives ONLY in this specific browser on
  this specific device. Clearing browser data, using a different browser,
  incognito mode, or a different device means the account won't be there.
  This is NOT a real multi-user backend and passwords are not stored the
  way a production system would store them — treat this as a demo/testing
  gate only, never store real patient data behind it.

  For real accounts usable from any device, you'd need a server + database
  (e.g. Firebase Auth, Supabase, or your own backend) to store users and
  verify logins — just say the word if you'd like help wiring that up.
*/
const USERS_KEY = "physioUsers";
const MAX_LOGIN_ATTEMPTS = 5;
const LOCKOUT_MS = 30000;

async function sha256(text) {
  const data = new TextEncoder().encode(text);
  const hashBuffer = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function randomSalt() {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes).map((b) => b.toString(16).padStart(2, "0")).join("");
}

function getUsers() {
  try {
    return JSON.parse(localStorage.getItem(USERS_KEY) || "{}");
  } catch (e) {
    return {};
  }
}

function saveUsers(users) {
  localStorage.setItem(USERS_KEY, JSON.stringify(users));
}

function showSignup() {
  document.getElementById("loginFormWrap").classList.add("hidden");
  document.getElementById("signupFormWrap").classList.remove("hidden");
  document.getElementById("loginError").classList.remove("show");
}

function showLogin() {
  document.getElementById("signupFormWrap").classList.add("hidden");
  document.getElementById("loginFormWrap").classList.remove("hidden");
  document.getElementById("signupError").classList.remove("show");
}

async function signupUser() {
  const signupError = document.getElementById("signupError");
  const username = document.getElementById("signupUsername").value.trim();
  const password = document.getElementById("signupPassword").value;
  const confirm = document.getElementById("signupPasswordConfirm").value;

  const showSignupError = (msg) => {
    signupError.textContent = msg;
    signupError.classList.add("show");
  };

  if (!username || !password) {
    showSignupError("Please fill in all fields.");
    return;
  }
  if (password.length < 6) {
    showSignupError("Password must be at least 6 characters.");
    return;
  }
  if (password !== confirm) {
    showSignupError("Passwords do not match.");
    return;
  }

  const users = getUsers();
  const key = username.toLowerCase();

  if (users[key]) {
    showSignupError("That username is already taken.");
    return;
  }

  const salt = randomSalt();
  const hash = await sha256(salt + ":" + password);

  users[key] = {
    displayName: username,
    salt,
    hash,
    createdAt: new Date().toISOString(),
  };
  saveUsers(users);

  signupError.classList.remove("show");
  document.getElementById("signupUsername").value = "";
  document.getElementById("signupPassword").value = "";
  document.getElementById("signupPasswordConfirm").value = "";

  sessionStorage.setItem("physioLoggedIn", "true");
  sessionStorage.setItem("physioCurrentUser", users[key].displayName);
  showApp();
}

async function loginUser() {
  const loginError = document.getElementById("loginError");
  const btn = document.querySelector("#loginFormWrap .login-btn");

  const lockedUntil = Number(localStorage.getItem("loginLockedUntil") || 0);
  if (Date.now() < lockedUntil) {
    const secsLeft = Math.ceil((lockedUntil - Date.now()) / 1000);
    loginError.textContent = `Too many attempts. Try again in ${secsLeft}s.`;
    loginError.classList.add("show");
    return;
  }

  const username = document.getElementById("loginUsername").value.trim();
  const password = document.getElementById("loginPassword").value;
  const key = username.toLowerCase();

  const users = getUsers();
  const user = users[key];

  btn.disabled = true;
  const computedHash = user ? await sha256(user.salt + ":" + password) : null;
  btn.disabled = false;

  if (user && computedHash === user.hash) {
    sessionStorage.setItem("physioLoggedIn", "true");
    sessionStorage.setItem("physioCurrentUser", user.displayName);
    localStorage.removeItem("loginAttempts");
    localStorage.removeItem("loginLockedUntil");
    loginError.classList.remove("show");
    showApp();
  } else {
    const attempts = Number(localStorage.getItem("loginAttempts") || 0) + 1;
    localStorage.setItem("loginAttempts", attempts);

    if (attempts >= MAX_LOGIN_ATTEMPTS) {
      localStorage.setItem("loginLockedUntil", Date.now() + LOCKOUT_MS);
      localStorage.setItem("loginAttempts", 0);
      loginError.textContent = "Too many attempts. Please wait 30s and try again.";
    } else {
      loginError.textContent = "Invalid username or password";
    }
    loginError.classList.add("show");
  }
}

window.addEventListener("load", function () {
  // One-time cleanup: earlier versions of this page stored the login flag in
  // localStorage (permanent), which caused it to skip the login page forever.
  // Remove any leftover flag from that old behavior.
  localStorage.removeItem("physioLoggedIn");
  localStorage.removeItem("physioCurrentUser");

  const loggedIn = sessionStorage.getItem("physioLoggedIn");

  if (loggedIn === "true") {
    showApp();
  }
});
document.addEventListener("keydown", function (event) {
  const loginPage = document.getElementById("loginPage");

  if (loginPage.classList.contains("hidden")) {
    return;
  }

  if (event.key !== "Enter") {
    return;
  }

  const usernameInput = document.getElementById("loginUsername");
  const passwordInput = document.getElementById("loginPassword");
  const signupUsernameInput = document.getElementById("signupUsername");
  const signupPasswordInput = document.getElementById("signupPassword");
  const signupConfirmInput = document.getElementById("signupPasswordConfirm");
  const active = document.activeElement;

  event.preventDefault();

  if (active === usernameInput) {
    passwordInput.focus();
  } else if (active === passwordInput) {
    loginUser();
  } else if (active === signupUsernameInput) {
    signupPasswordInput.focus();
  } else if (active === signupPasswordInput) {
    signupConfirmInput.focus();
  } else if (active === signupConfirmInput) {
    signupUser();
  }
});
function printReport() {
  for (let step = 1; step <= 4; step++) {
    if (typeof validateStep === "function") {
      const isValid = validateStep(step, false);

      if (!isValid) {
        goToStep(step);

        setTimeout(() => {
          validateStep(step, true);
        }, 100);

        return;
      }
    }
  }

  if (typeof generateAssessment === "function") {
    generateAssessment();
  }

  setTimeout(() => {
    window.print();
  }, 300);
}

// 3D Pain Area Viewer helpers
function updatePainAreaLabel() {
  const bodyRegion = document.getElementById("bodyRegion");
  const label = document.getElementById("selectedPainAreaText");

  if (!bodyRegion || !label) return;

  if (!bodyRegion.value) {
    label.textContent = "Not selected";
    return;
  }

  label.textContent = bodyRegion.options[bodyRegion.selectedIndex].textContent;
}

window.addEventListener("load", function () {
  updatePainAreaLabel();
});

/* =====================================================================
   PATIENT DATA STORAGE
   Saves each completed assessment as a "patient record" in the browser's
   localStorage (per-device, offline, no backend/server required).
   Provides: save, list/search, load-back-into-form, view, delete,
   export (single + all as JSON), import from JSON.
   ===================================================================== */

const PATIENT_STORAGE_KEY = "physioPatientRecords";

/* ---------- low level storage helpers ---------- */

function getAllPatients() {
  try {
    const raw = localStorage.getItem(PATIENT_STORAGE_KEY);
    const list = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list : [];
  } catch (e) {
    console.error("Failed to read patient records:", e);
    return [];
  }
}

function saveAllPatients(list) {
  try {
    localStorage.setItem(PATIENT_STORAGE_KEY, JSON.stringify(list));
    return true;
  } catch (e) {
    console.error("Failed to write patient records:", e);
    showToast("Storage error: could not save data on this device.", true);
    return false;
  }
}

function showToast(message, isError) {
  const toast = document.getElementById("saveToast");
  if (!toast) return;
  toast.textContent = message;
  toast.classList.toggle("danger", !!isError);
  toast.classList.add("show");
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => toast.classList.remove("show"), 2600);
}

function updatePatientCountBadge() {
  const badge = document.getElementById("patientCountBadge");
  if (badge) badge.textContent = getAllPatients().length;
}

/* ---------- generic DOM <-> data helpers ---------- */

function getButtonLabelText(btn) {
  const clone = btn.cloneNode(true);
  const tip = clone.querySelector(".tooltip-text");
  if (tip) tip.remove();
  return clone.textContent.trim();
}

function getFormGroupValue(group) {
  const bodyRegionSelect = group.querySelector("#bodyRegion");
  if (bodyRegionSelect) {
    const opt = bodyRegionSelect.options[bodyRegionSelect.selectedIndex];
    const text = opt ? opt.textContent.trim() : "";
    return text.toLowerCase().startsWith("select") ? "" : text;
  }
  const radioGroup = group.querySelector(".radio-group");
  if (radioGroup) {
    const active = radioGroup.querySelector(".radio-pill.active");
    return active ? getButtonLabelText(active) : "";
  }
  const field = group.querySelector("select, textarea, input");
  if (!field) return "";
  if (field.tagName === "SELECT") {
    const opt = field.options[field.selectedIndex];
    const text = opt ? opt.textContent.trim() : "";
    // A still-on-its-placeholder select (e.g. "Select gender") hasn't really
    // been answered, so treat it as blank rather than saving the placeholder.
    return text.toLowerCase().startsWith("select") ? "" : text;
  }
  return field.value.trim();
}

function getFormGroupLabel(group) {
  const label = group.querySelector("label");
  return label ? label.textContent.trim() : "";
}

// Collects {label: value} for every top-level .form-group in a root element,
// skipping ones that live inside a repeatable .assessment-row (collected separately).
function collectSimpleFormGroups(root) {
  const data = {};
  if (!root) return data;
  root.querySelectorAll(".form-group").forEach(group => {
    if (group.closest(".assessment-row")) return;
    const label = getFormGroupLabel(group);
    if (!label) return;
    const value = getFormGroupValue(group);
    if (Object.prototype.hasOwnProperty.call(data, label)) {
      let i = 2;
      while (Object.prototype.hasOwnProperty.call(data, label + " (" + i + ")")) i++;
      data[label + " (" + i + ")"] = value;
    } else {
      data[label] = value;
    }
  });
  return data;
}

// Collects repeatable rows (ROM / MMT) as an array of {label: value}
function collectAssessmentRows(containerId) {
  const container = document.getElementById(containerId);
  const rows = [];
  if (!container) return rows;
  container.querySelectorAll(".assessment-row").forEach(row => {
    const rowData = {};
    row.querySelectorAll(".form-group").forEach(group => {
      const label = getFormGroupLabel(group);
      if (!label) return;
      rowData[label] = getFormGroupValue(group);
    });
    rows.push(rowData);
  });
  return rows;
}

// Collects selected (.active) buttons from .toggle-grid / .tooltip-grid sections,
// grouped by the nearest preceding section heading.
function collectHeadedSelections(root, selector) {
  const result = {};
  if (!root) return result;
  root.querySelectorAll(selector).forEach(grid => {
    let heading = "Selections";
    let el = grid.previousElementSibling;
    while (el) {
      if (el.classList.contains("section-title") || el.classList.contains("big-section-title")) {
        heading = el.textContent.trim();
        break;
      }
      if (el.classList.contains("card-header")) {
        const h2 = el.querySelector("h2");
        if (h2) heading = h2.textContent.trim();
        break;
      }
      el = el.previousElementSibling;
    }
    const actives = Array.from(grid.querySelectorAll(".active")).map(getButtonLabelText);
    result[heading] = (result[heading] || []).concat(actives);
  });
  return result;
}

/* ---------- collect full assessment from the live form ---------- */

function collectAssessmentData() {
  const step1 = document.getElementById("step1");
  const step2 = document.getElementById("step2");
  const step3 = document.getElementById("step3");
  const step4 = document.getElementById("step4");
  const step5 = document.getElementById("step5");

  const morningSelect = document.querySelector("#morningStiffnessBox select");
  const nprsScale = document.getElementById("nprsScale");

  const data = {
    personalInfo: collectSimpleFormGroups(step1),

    painProfile: collectSimpleFormGroups(step2),
    painNPRS: nprsScale ? nprsScale.value : "",
    painSelections: collectHeadedSelections(step2, ".tooltip-grid, .toggle-grid"),
    morningStiffnessDuration: morningSelect ? morningSelect.options[morningSelect.selectedIndex].textContent.trim() : "",

    romAssessments: collectAssessmentRows("romContainer"),
    mmtAssessments: collectAssessmentRows("mmtContainer"),

    redFlags: Array.from(step4.querySelectorAll(".red-flag.active")).map(getButtonLabelText),
    yellowFlags: Array.from(step4.querySelectorAll(".yellow-flag.active")).map(getButtonLabelText),
    movementPainMapping: Array.from(step4.querySelectorAll(".movement-map.active")).map(getButtonLabelText),
    clinicalDecision: collectSimpleFormGroups(step5),

    result: {
      riskLevel: document.getElementById("riskResult") ? document.getElementById("riskResult").textContent.trim() : "Not generated",
      flags: document.getElementById("flagResult") ? document.getElementById("flagResult").textContent.trim() : "—",
      recommendation: document.getElementById("recommendationResult") ? document.getElementById("recommendationResult").textContent.trim() : "—"
    }
  };

  return data;
}

/* ---------- save / load / delete ---------- */

function savePatientRecord() {
  // Always refresh the risk/flag/recommendation result from the current
  // form state before saving, so the saved record never stores a blank
  // "Not generated" result just because the user forgot to click Generate.
  generateAssessment(true);

  const data = collectAssessmentData();
  const patientName = data.personalInfo["Patient Name"] || "Unnamed Patient";
  const patientId = data.personalInfo["Patient ID"] || "";

  if (!patientName.trim()) {
    showToast("Please enter a Patient Name before saving.", true);
    goToStep(1);
    return;
  }

  const patients = getAllPatients();

  // If a record with the same Patient ID already exists, update it instead of duplicating.
  let existingIndex = -1;
  if (patientId) {
    existingIndex = patients.findIndex(p => p.patientId === patientId);
  }

  const record = {
    id: existingIndex >= 0 ? patients[existingIndex].id : "rec_" + Date.now() + "_" + Math.floor(Math.random() * 1000),
    patientId: patientId,
    patientName: patientName,
    createdAt: existingIndex >= 0 ? patients[existingIndex].createdAt : new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    riskLevel: data.result.riskLevel,
    data: data
  };

  if (existingIndex >= 0) {
    patients[existingIndex] = record;
  } else {
    patients.unshift(record);
  }

  const ok = saveAllPatients(patients);
  if (ok) {
    showToast("✅ Patient record saved to this device.");
    updatePatientCountBadge();
    if (document.getElementById("patientsPanel").classList.contains("open")) {
      renderPatientList();
    }
  }
}

function deletePatientRecord(id) {
  const patients = getAllPatients();
  const record = patients.find(p => p.id === id);
  const name = record ? record.patientName : "this record";

  if (!confirm(`Delete patient record for "${name}"? This cannot be undone.`)) {
    return;
  }

  const filtered = patients.filter(p => p.id !== id);
  saveAllPatients(filtered);
  showToast("🗑 Patient record deleted.", true);
  updatePatientCountBadge();
  renderPatientList();
}

function clearAllPatients() {
  const patients = getAllPatients();
  if (patients.length === 0) {
    showToast("There are no saved patients to clear.", true);
    return;
  }
  if (!confirm("Delete ALL saved patient records on this device? This cannot be undone.")) {
    return;
  }
  saveAllPatients([]);
  showToast("🗑 All patient records cleared.", true);
  updatePatientCountBadge();
  renderPatientList();
}

/* ---------- restoring a record back into the live form ---------- */

function setFormGroupValue(group, value) {
  if (value === undefined || value === null) return;

  const bodyRegionSelect = group.querySelector("#bodyRegion");
  if (bodyRegionSelect) {
    setBodyRegionByLabel(value);
    return;
  }

  const radioGroup = group.querySelector(".radio-group");
  if (radioGroup) {
    const pills = radioGroup.querySelectorAll(".radio-pill");
    pills.forEach(pill => {
      pill.classList.toggle("active", getButtonLabelText(pill) === value);
    });
    return;
  }
  const field = group.querySelector("select, textarea, input");
  if (!field) return;
  if (field.tagName === "SELECT") {
    const options = Array.from(field.options);
    const match = options.find(opt => opt.textContent.trim() === value);
    if (match) {
      field.value = match.value;
      if (field.classList.contains("rom-movement")) handleROMMovementChange(field);
    }
  } else {
    field.value = value;
    if (field.type === "range") updateROMSliderValue(field);
  }
}

function applySimpleFormGroups(root, values) {
  if (!root || !values) return;
  root.querySelectorAll(".form-group").forEach(group => {
    if (group.closest(".assessment-row")) return;
    const label = getFormGroupLabel(group);
    if (label && Object.prototype.hasOwnProperty.call(values, label)) {
      setFormGroupValue(group, values[label]);
    }
  });
}

function applyHeadedSelections(root, selector, values) {
  if (!root || !values) return;
  root.querySelectorAll(selector).forEach(grid => {
    let heading = "Selections";
    let el = grid.previousElementSibling;
    while (el) {
      if (el.classList.contains("section-title") || el.classList.contains("big-section-title")) {
        heading = el.textContent.trim();
        break;
      }
      if (el.classList.contains("card-header")) {
        const h2 = el.querySelector("h2");
        if (h2) heading = h2.textContent.trim();
        break;
      }
      el = el.previousElementSibling;
    }
    const wanted = values[heading] || [];
    grid.querySelectorAll("button").forEach(btn => {
      const text = getButtonLabelText(btn);
      btn.classList.toggle("active", wanted.includes(text));
    });
  });
}

function rebuildAssessmentRows(containerId, addFn, rows) {
  const container = document.getElementById(containerId);
  if (!container) return;
  container.innerHTML = "";
  const count = Math.max(rows.length, 1);
  for (let i = 0; i < count; i++) addFn();

  const rowEls = container.querySelectorAll(".assessment-row");
  rowEls.forEach((rowEl, index) => {
    const rowData = rows[index];
    if (!rowData) return;
    rowEl.querySelectorAll(".form-group").forEach(group => {
      const label = getFormGroupLabel(group);
      if (label && Object.prototype.hasOwnProperty.call(rowData, label)) {
        setFormGroupValue(group, rowData[label]);
      }
    });
  });
}

function loadPatientRecord(id) {
  const patients = getAllPatients();
  const record = patients.find(p => p.id === id);
  if (!record) {
    showToast("Could not find that patient record.", true);
    return;
  }

  const data = record.data;
  confirmedTestResults = [];
  pendingConfirmContext = null;
  const step1 = document.getElementById("step1");
  const step2 = document.getElementById("step2");
  const step4 = document.getElementById("step4");
  const step5 = document.getElementById("step5");

  applySimpleFormGroups(step1, data.personalInfo);
  applySimpleFormGroups(step2, data.painProfile);
  applyHeadedSelections(step2, ".tooltip-grid, .toggle-grid", data.painSelections);

  const nprsScale = document.getElementById("nprsScale");
  if (nprsScale && data.painNPRS !== undefined && data.painNPRS !== "") {
    nprsScale.value = data.painNPRS;
    updateNPRS();
  }

  const morningSelect = document.querySelector("#morningStiffnessBox select");
  if (morningSelect && data.morningStiffnessDuration) {
    const match = Array.from(morningSelect.options).find(o => o.textContent.trim() === data.morningStiffnessDuration);
    if (match) morningSelect.value = match.value;
  }
  toggleMorningStiffness();
  updatePainAreaLabel();

  rebuildAssessmentRows("romContainer", addROMAssessment, data.romAssessments || []);
  rebuildAssessmentRows("mmtContainer", addMMTAssessment, data.mmtAssessments || []);

  step4.querySelectorAll(".red-flag").forEach(btn => {
    btn.classList.toggle("active", (data.redFlags || []).includes(getButtonLabelText(btn)));
  });
  step4.querySelectorAll(".yellow-flag").forEach(btn => {
    btn.classList.toggle("active", (data.yellowFlags || []).includes(getButtonLabelText(btn)));
  });
  step4.querySelectorAll(".movement-map").forEach(btn => {
    btn.classList.toggle("active", (data.movementPainMapping || []).includes(getButtonLabelText(btn)));
  });
  applySimpleFormGroups(step5, data.clinicalDecision);

  // Refresh the risk/flag/recommendation result to match the data we just
  // loaded, instead of leaving whatever was shown before this record was opened.
  generateAssessment(true);

  closePatientsPanel();
  closePatientModal();
  goToStep(1);
  showToast("📂 Loaded record for " + record.patientName + ".");
}

function startNewPatient() {
  if (!confirm("Start a new blank assessment? Any unsaved changes on the current form will be lost.")) {
    return;
  }
  document.querySelectorAll(".step-page").forEach(page => {
    clearValidationErrors(page);
  });

  const step1 = document.getElementById("step1");
  step1.querySelectorAll("input, textarea").forEach(el => { el.value = ""; });
  step1.querySelectorAll("select").forEach(el => { el.selectedIndex = 0; });

  const step2 = document.getElementById("step2");
  step2.querySelectorAll("input, textarea").forEach(el => { if (el.type !== "range") el.value = ""; });
  step2.querySelectorAll("select").forEach(el => { el.selectedIndex = 0; });
  step2.querySelectorAll(".active").forEach(el => el.classList.remove("active"));
  const bodyRegion = document.getElementById("bodyRegion");
  if (bodyRegion) bodyRegion.selectedIndex = 0;
  resetBodyRegionPicker();
  updatePainAreaLabel();
  const nprsScale = document.getElementById("nprsScale");
  if (nprsScale) { nprsScale.value = 5; updateNPRS(); }
  toggleMorningStiffness();

  rebuildAssessmentRows("romContainer", addROMAssessment, []);
  rebuildAssessmentRows("mmtContainer", addMMTAssessment, []);

  const step4 = document.getElementById("step4");
  step4.querySelectorAll(".active").forEach(el => el.classList.remove("active"));

  const step5 = document.getElementById("step5");
  if (step5) {
    step5.querySelectorAll("select").forEach(el => { el.selectedIndex = 0; });
    step5.querySelectorAll("textarea").forEach(el => { el.value = ""; });
  }
  const resultBox = document.getElementById("resultBox");
  if (resultBox) resultBox.classList.remove("show");
  const riskResultEl = document.getElementById("riskResult");
  const flagResultEl = document.getElementById("flagResult");
  const recommendationResultEl = document.getElementById("recommendationResult");
  const summaryRiskEl = document.getElementById("summaryRisk");
  if (riskResultEl) riskResultEl.textContent = "Not generated";
  if (flagResultEl) flagResultEl.textContent = "—";
  if (recommendationResultEl) recommendationResultEl.textContent = "—";
  if (summaryRiskEl) summaryRiskEl.textContent = "Not assessed";

  lastDiagnosisData = null;
  confirmedTestResults = [];
  pendingConfirmContext = null;
  const step6 = document.getElementById("step6");
  if (step6) {
    step6.querySelectorAll("[id^='detailed']").forEach(el => {
      if (el.tagName === "PRE") {
        el.textContent = "";
      } else {
        el.innerHTML = "";
      }
    });
  }

  closePatientsPanel();
  closePatientModal();
  goToStep(1);
  showToast("🆕 Started a new blank assessment.");
}

/* ---------- rendering the patients list panel ---------- */

function riskTagClass(riskLevel) {
  if (!riskLevel) return "risk-none";
  if (riskLevel.includes("High")) return "risk-high";
  if (riskLevel.includes("Moderate")) return "risk-moderate";
  if (riskLevel.includes("Low")) return "risk-low";
  return "risk-none";
}

function formatDate(iso) {
  if (!iso) return "—";
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "—";
  return d.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" }) +
    " " + d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
}

function renderPatientList() {
  const container = document.getElementById("patientListContainer");
  if (!container) return;

  const searchInput = document.getElementById("patientSearchInput");
  const query = (searchInput ? searchInput.value : "").trim().toLowerCase();

  let patients = getAllPatients();
  patients.sort((a, b) => new Date(b.updatedAt || b.createdAt) - new Date(a.updatedAt || a.createdAt));

  if (query) {
    patients = patients.filter(p => {
      return (p.patientName || "").toLowerCase().includes(query) ||
        (p.patientId || "").toLowerCase().includes(query) ||
        (p.riskLevel || "").toLowerCase().includes(query);
    });
  }

  updatePatientCountBadge();

  if (patients.length === 0) {
    container.innerHTML = `<div class="empty-state">${
      getAllPatients().length === 0
        ? "No saved patients yet. Fill the assessment and click “Save Patient” to store a record."
        : "No patients match your search."
    }</div>`;
    return;
  }

  container.innerHTML = patients.map(p => {
    const chiefConcern = (p.data && p.data.personalInfo && p.data.personalInfo["Chief Concern"]) || "";
    return `
      <div class="patient-card">
        <div class="patient-card-info">
          <h3>${escapeHtml(p.patientName || "Unnamed Patient")}</h3>
          <div class="patient-card-meta">
            <span>ID: ${escapeHtml(p.patientId || "—")}</span>
            <span>Updated: ${formatDate(p.updatedAt || p.createdAt)}</span>
            <span class="patient-risk-tag ${riskTagClass(p.riskLevel)}">${escapeHtml(p.riskLevel || "Not generated")}</span>
          </div>
          ${chiefConcern ? `<div class="patient-card-meta" style="margin-top:6px;"><span>${escapeHtml(chiefConcern)}</span></div>` : ""}
        </div>
        <div class="patient-card-actions">
          <button type="button" class="btn secondary" onclick="viewPatientRecord('${p.id}')">View</button>
          <button type="button" class="btn primary" onclick="loadPatientRecord('${p.id}')">Load / Edit</button>
          <button type="button" class="btn secondary" onclick="exportSinglePatient('${p.id}')">Export</button>
          <button type="button" class="btn danger" onclick="deletePatientRecord('${p.id}')">Delete</button>
        </div>
      </div>
    `;
  }).join("");
}

function escapeHtml(str) {
  const div = document.createElement("div");
  div.textContent = String(str === undefined || str === null ? "" : str);
  return div.innerHTML;
}

/* ---------- patient detail modal (read-only view) ---------- */

function viewPatientRecord(id) {
  const patients = getAllPatients();
  const record = patients.find(p => p.id === id);
  if (!record) return;

  const data = record.data;
  const modalContent = document.getElementById("patientModalContent");

  function section(title, obj) {
    if (!obj || Object.keys(obj).length === 0) return "";
    const rows = Object.entries(obj)
      .filter(([, v]) => v !== "" && v !== undefined && v !== null)
      .map(([k, v]) => `<div class="patient-detail-row"><span>${escapeHtml(k)}</span><span>${escapeHtml(v)}</span></div>`)
      .join("");
    if (!rows) return "";
    return `<div class="patient-detail-section"><h4>${escapeHtml(title)}</h4>${rows}</div>`;
  }

  function listSection(title, arr) {
    if (!arr || arr.length === 0) return "";
    return `<div class="patient-detail-section"><h4>${escapeHtml(title)}</h4><div class="patient-detail-row"><span>${escapeHtml(arr.join(", "))}</span><span></span></div></div>`;
  }

  function rowsSection(title, rows) {
    if (!rows || rows.length === 0) return "";
    const items = rows.map((row, i) => {
      const inner = Object.entries(row)
        .filter(([, v]) => v !== "")
        .map(([k, v]) => `<div class="patient-detail-row"><span>${escapeHtml(k)}</span><span>${escapeHtml(v)}</span></div>`)
        .join("");
      return inner ? `<div style="margin-bottom:10px;"><strong style="font-size:12px;color:var(--muted);">#${i + 1}</strong>${inner}</div>` : "";
    }).join("");
    return `<div class="patient-detail-section"><h4>${escapeHtml(title)}</h4>${items}</div>`;
  }

  const painSelectionsFlat = {};
  Object.entries(data.painSelections || {}).forEach(([heading, arr]) => {
    if (arr && arr.length) painSelectionsFlat[heading] = arr.join(", ");
  });

  modalContent.innerHTML = `
    <h2 style="color:var(--blue); margin-bottom:4px;">${escapeHtml(record.patientName)}</h2>
    <p style="color:var(--muted); font-size:13px; margin-bottom:18px;">
      Patient ID: ${escapeHtml(record.patientId || "—")} • Last updated ${formatDate(record.updatedAt)}
    </p>

    ${section("Personal Info", data.personalInfo)}
    ${section("Pain Profile", data.painProfile)}
    ${data.painNPRS !== "" ? section("NPRS Pain Score", { "Score": data.painNPRS + " / 10" }) : ""}
    ${section("Pain Type & Nature Selections", painSelectionsFlat)}
    ${data.morningStiffnessDuration ? section("Morning Stiffness", { "Duration": data.morningStiffnessDuration }) : ""}
    ${rowsSection("ROM Assessments", data.romAssessments)}
    ${rowsSection("Strength Testing / MMT", data.mmtAssessments)}
    ${listSection("Red Flags", data.redFlags)}
    ${listSection("Yellow Flags", data.yellowFlags)}
    ${listSection("Movement Pain Mapping", data.movementPainMapping)}
    ${section("Clinical Decision", data.clinicalDecision)}
    ${section("Assessment Result", { "Risk Level": data.result.riskLevel, "Flags": data.result.flags, "Recommendation": data.result.recommendation })}

    <div class="nav-footer" style="margin-top:20px;">
      <button class="btn secondary" onclick="closePatientModal()">Close</button>
      <button class="btn primary" onclick="loadPatientRecord('${record.id}')">Load / Edit This Record</button>
    </div>
  `;

  document.getElementById("patientModalOverlay").classList.add("show");
}

function closePatientModal(event) {
  if (event && event.target !== document.getElementById("patientModalOverlay")) return;
  document.getElementById("patientModalOverlay").classList.remove("show");
}

/* ---------- panel open/close ---------- */

function openPatientsPanel() {
  document.querySelectorAll(".step-page").forEach(page => page.classList.remove("active"));
  document.querySelector(".form-area").classList.add("hidden");
  document.querySelector(".sidebar").classList.add("hidden");
  document.getElementById("patientsPanel").classList.add("open");

  document.querySelectorAll(".step-btn").forEach(btn => btn.classList.remove("active"));
  const navBtn = document.querySelector(".patients-nav-btn");
  if (navBtn) navBtn.classList.add("active");

  renderPatientList();

  window.scrollTo({ top: 0, behavior: "smooth" });
}

function closePatientsPanel() {
  document.querySelector(".form-area").classList.remove("hidden");
  document.querySelector(".sidebar").classList.remove("hidden");
  document.getElementById("patientsPanel").classList.remove("open");
}

/* ---------- export / import ---------- */

function downloadJson(filename, data) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function exportAllPatients() {
  const patients = getAllPatients();
  if (patients.length === 0) {
    showToast("There are no saved patients to export.", true);
    return;
  }
  downloadJson("physio-patients-export-" + Date.now() + ".json", patients);
  showToast("⬇ Exported all patient records.");
}

function exportSinglePatient(id) {
  const record = getAllPatients().find(p => p.id === id);
  if (!record) return;
  const safeName = (record.patientName || "patient").replace(/[^a-z0-9]+/gi, "_");
  downloadJson(safeName + "-" + Date.now() + ".json", record);
  showToast("⬇ Exported record for " + record.patientName + ".");
}

function importPatients(event) {
  const file = event.target.files[0];
  if (!file) return;

  const reader = new FileReader();
  reader.onload = function () {
    try {
      const parsed = JSON.parse(reader.result);
      const incoming = Array.isArray(parsed) ? parsed : [parsed];

      const valid = incoming.filter(r => r && typeof r === "object" && r.data);
      if (valid.length === 0) {
        showToast("That file doesn't contain valid patient records.", true);
        return;
      }

      const patients = getAllPatients();
      valid.forEach(r => {
        if (!r.id) r.id = "rec_" + Date.now() + "_" + Math.floor(Math.random() * 1000);
        const existingIndex = patients.findIndex(p => p.id === r.id);
        if (existingIndex >= 0) {
          patients[existingIndex] = r;
        } else {
          patients.unshift(r);
        }
      });

      saveAllPatients(patients);
      updatePatientCountBadge();
      renderPatientList();
      showToast("⬆ Imported " + valid.length + " patient record(s).");
    } catch (e) {
      console.error(e);
      showToast("Could not read that file. Please choose a valid JSON export.", true);
    } finally {
      event.target.value = "";
    }
  };
  reader.readAsText(file);
}

/* ---------- init ---------- */

window.addEventListener("load", function () {
  updatePatientCountBadge();
});

// On mobile, tap outside the open drawer to hide it.
document.addEventListener("click", function (event) {
  const nav = document.getElementById("stepNav");
  const isMobile = window.matchMedia("(max-width: 900px)").matches;

  if (!isMobile || !nav) return;
  if (document.body.classList.contains("assessment-sidebar-hidden")) return;
  if (nav.contains(event.target)) return;

  document.body.classList.add("assessment-sidebar-hidden");
  setAssessmentSidebarIcon(true);
});


/* =========================================================
   FINAL CLEAN FIX: stable hamburger icon + login-safe drawer
========================================================= */
function ensureAssessmentToggleIcon() {
  const button = document.getElementById("sidebarToggleBtn");
  if (!button) return null;

  let icon = button.querySelector(".flow-toggle-icon");
  if (!icon) {
    button.innerHTML = '<span class="flow-toggle-icon" aria-hidden="true"></span>';
    icon = button.querySelector(".flow-toggle-icon");
  }

  icon.textContent = "";
  return button;
}

function setAssessmentSidebarIcon(isHidden) {
  const button = ensureAssessmentToggleIcon();
  if (!button) return;

  button.title = isHidden ? "Show Assessment Flow" : "Hide Assessment Flow";
  button.setAttribute("aria-label", isHidden ? "Show assessment flow" : "Hide assessment flow");
}

function toggleAssessmentSidebar() {
  const loginPage = document.getElementById("loginPage");
  if (loginPage && !loginPage.classList.contains("hidden")) {
    return;
  }

  document.body.classList.toggle("assessment-sidebar-hidden");
  setAssessmentSidebarIcon(document.body.classList.contains("assessment-sidebar-hidden"));
}

function initialiseAssessmentSidebar() {
  document.body.classList.add("assessment-sidebar-hidden");
  setAssessmentSidebarIcon(true);
}

function showApp() {
  document.getElementById("loginPage").classList.add("hidden");
  document.getElementById("appHeader").classList.remove("hidden");
  document.getElementById("stepNav").classList.remove("hidden");
  document.getElementById("mainApp").classList.remove("hidden");

  document.body.classList.add("assessment-sidebar-hidden");
  setAssessmentSidebarIcon(true);

  const name = sessionStorage.getItem("physioCurrentUser");
  const label = document.getElementById("currentUserLabel");
  if (label) {
    label.textContent = name ? `Hi, ${name}` : "";
  }
}

function logoutUser() {
  sessionStorage.removeItem("physioLoggedIn");
  sessionStorage.removeItem("physioCurrentUser");

  document.getElementById("loginPage").classList.remove("hidden");
  document.getElementById("appHeader").classList.add("hidden");
  document.getElementById("stepNav").classList.add("hidden");
  document.getElementById("mainApp").classList.add("hidden");
  document.body.classList.add("assessment-sidebar-hidden");

  document.getElementById("loginUsername").value = "";
  document.getElementById("loginPassword").value = "";
  showLogin();
}

window.addEventListener("load", function () {
  const loginPage = document.getElementById("loginPage");
  const stepNav = document.getElementById("stepNav");

  if (loginPage && !loginPage.classList.contains("hidden") && stepNav) {
    stepNav.classList.add("hidden");
  }

  initialiseAssessmentSidebar();
});


/* =========================================================================
   IATROS DIAGNOSTIC ENGINE — restored to the ORIGINAL Magee tissue logic +
   48-condition movement/test-based pattern library + diagnosis-specific
   exercise library, wired to this app's own structured form fields
   (toggle buttons / selects) instead of free text.
   ---------------------------------------------------------------------
   Kept from the interim version (these aren't "original bugs" to revert,
   they're just better ways of reading the form that don't conflict with
   the original algorithm itself):
     - ROM/MMT/Special Test rows are all read via forEach over every row
       (not just the first one).
     - Tissue tie-breaks keep the FIRST highest-scoring entry (JS's sort
       is stable, so this falls out naturally from the sort below).
========================================================================= */

/* ---------- Magee tissue-differentiation logic (original) ---------- */
const MMT_MAP = {'0/5':0,'1/5':1,'2/5':2,'2+/5':2.5,'3-/5':2.8,'3/5':3,'3+/5':3.5,'4-/5':3.8,'4/5':4,'4+/5':4.5,'5/5':5};

function runMageLogic(romData, strengthData, specialTests, nature) {
  const scores = {contractile:0, non_contractile:0, capsular:0, neural:0, inflammatory:0};
  const evidence = {contractile:[], non_contractile:[], capsular:[], neural:[], inflammatory:[]};

  romData.forEach(rom => {
    const a = rom.activeVAS || 0;
    const p = rom.passiveVAS || 0;
    if (a > 3 && a > p) {
      scores.contractile += 3;
      evidence.contractile.push(`Active > Passive: ${rom.movement} (A:${a} P:${p})`);
    }
    if (rom.capsularPattern) {
      scores.capsular += 3;
      evidence.capsular.push(`Capsular pattern: ${rom.movement}`);
    }
    if (p > 3 && p > a) {
      scores.non_contractile += 3;
      evidence.non_contractile.push(`Passive > Active: ${rom.movement} (P:${p} A:${a})`);
    }
    if (['hard', 'firm'].includes((rom.endFeel || '').toLowerCase())) {
      scores.capsular += 2;
      evidence.capsular.push(`End feel: ${rom.endFeel}`);
    }
  });

  strengthData.forEach(s => {
    const mmt = MMT_MAP[s.grade] ?? 5;
    if (s.painOnTesting) {
      scores.contractile += 3;
      evidence.contractile.push(`Pain on resisted testing: ${s.muscle} MMT${mmt}`);
    }
    if (mmt < 4 && !s.painOnTesting) {
      scores.neural += 3;
      evidence.neural.push(`Weakness without pain: ${s.muscle} MMT${mmt}`);
    }
  });

  specialTests.forEach(t => {
    if (t.positive && scores[t.tissue] !== undefined) {
      scores[t.tissue] += 2;
      evidence[t.tissue].push(`Test (+): ${t.name}`);
    }
  });

  if (nature.morningStiffnessMinutes >= 60 && nature.nightPain && nature.improvesActivity) {
    scores.inflammatory += 7;
    evidence.inflammatory.push('Inflammatory pattern: AM stiffness >=60min + night pain + improves with activity');
  }

  const total = Object.values(scores).reduce((a, b) => a + b, 0);
  if (total === 0) {
    return { primary_tissue: "indeterminate", confidence: 0, scores, evidence, insufficientData: true, summary: "Indeterminate - not enough ROM/MMT/pain-nature data entered yet" };
  }
  const primary = Object.entries(scores).sort((a, b) => b[1] - a[1])[0];
  const confidence = Math.round((primary[1] / total) * 100);

  return {
    primary_tissue: primary[0],
    confidence,
    scores,
    evidence,
    summary: `Primary ${primary[0].replace('_', ' ').toUpperCase()} (${confidence}%)`
  };
}

/* ---------- Confirmatory special-test reference database ---------- */
/* Condition -> ranked list of orthopedic special tests that confirm it.   */
const SPECIAL_TEST_DATABASE = {
  'Biceps Tendinitis': ['Speed\'s Test'],
  'Shoulder Impingement Syndrome': ['Hawkins–Kennedy Test'],
  'Subscapularis Tendinopathy': ['Lift-off Test'],
  'SLAP Lesion': ['O\'Brien\'s Active Compression Test'],
  'Pectoralis Major Strain': ['Pectoralis Major Contracture Test'],
  'Glenohumeral Instability': ['Apprehension Test'],
  'Supraspinatus Tendinopathy': ['Empty Can (Jobe) Test'],
  'Rotator Cuff Tear': ['Drop Arm Test'],
  'Subacromial Bursitis': ['Neer Impingement Test'],
  'Deltoid Strain': ['Resisted Shoulder Abduction Test'],
  'Calcific Tendinitis': ['Neer Impingement Test'],
  'AC Joint Arthritis': ['Cross-Body Adduction (Scarf) Test'],
  'AC Joint Sprain': ['Cross-Body Adduction (Scarf) Test'],
  'Clavicular Stress Injury': ['Clavicular Compression Test'],
  'Upper Trapezius Strain': ['Resisted Shoulder Shrug Test'],
  'Infraspinatus Strain': ['External Rotation Lag Sign'],
  'Teres Minor Injury': ['Hornblower\'s Sign'],
  'Supraspinatus Strain': ['Empty Can (Jobe) Test'],
  'Posterior Instability': ['Jerk Test'],
  'Scapular Dyskinesis': ['Scapular Dyskinesis Test'],
  'Rhomboid Strain': ['Resisted Scapular Retraction Test'],
  'Myofascial Pain Syndrome': ['Jump Sign (Trigger Point Palpation)'],
  'Cervical Spondylosis': ['Spurling\'s Test'],
  'Adhesive Capsulitis': ['Apley\'s Scratch Test'],
  'Glenohumeral Osteoarthritis': ['Passive Compression-Rotation Test'],
  'Labral Tear': ['Crank Test'],
  'Synovitis': ['Joint Play Assessment (Painful Capsular End Feel)'],
  'Osteochondral Lesion': ['Compression-Rotation Test', 'Scour (Quadrant) Test'],
  'Cervical Radiculopathy': ['Spurling\'s Test'],
  'Thoracic Outlet Syndrome': ['Roos (EAST) Test'],
  'Scapulothoracic Bursitis': ['Scapulothoracic Compression Test'],
  'Serratus Anterior Weakness': ['Wall Push-Up Test'],
  'Fibromyalgia': ['Tender Point Examination'],
  'Polymyalgia Rheumatica': ['No specific orthopedic special test'],
  'Post-Traumatic Shoulder Pain': ['Apprehension Test'],
  'Shoulder Dislocation': ['Apprehension Test'],
  'Shoulder Subluxation': ['Load and Shift Test'],
  'Hemiplegic Shoulder Pain': ['Sulcus Sign'],
  'Diaphragmatic Irritation': ['Kehr\'s Sign'],
  'Cardiac Referred Pain': ['No orthopedic special test (Cardiac evaluation required)'],
  'Gallbladder Pathology': ['Murphy\'s Sign'],
  'Distal Biceps Tendinopathy': ['Speed\'s Test (Elbow/Biceps)'],
  'Distal Biceps Rupture': ['Hook Test'],
  'Brachialis Strain': ['Resisted Elbow Flexion Test'],
  'Pronator Syndrome': ['Pronator Compression Test'],
  'Bicipitoradial Bursitis': ['Hook Test'],
  'Anterior Impingement': ['Forced Elbow Flexion Test'],
  'Brachialis Overuse Injury': ['Resisted Elbow Flexion Test'],
  'Flexor–Pronator Strain': ['Resisted Wrist Flexion Test'],
  'Anterior Capsule Irritation': ['Anterior Drawer Test (Elbow)'],
  'Carpal Tunnel Syndrome': ['Phalen\'s Test'],
  'Ligament of Struthers Syndrome': ['Tinel\'s Sign over Supracondylar Process'],
  'Lacertus Fibrosus Compression (Bicipital Aponeurosis Syndrome)': ['Lacertus Fibrosus Provocation Test'],
  'FDS Arch Compression': ['Resisted PIP Flexion Test'],
  'Olecranon Bursitis': ['Fluctuation Test'],
  'Triceps Tendinopathy': ['Modified Thompson Test (Triceps)'],
  'Triceps Strain/Rupture': ['Modified Thompson Test'],
  'Posterior Impingement': ['Posterior Impingement Test'],
  'Posterior Capsule Irritation': ['Posterior Impingement Test', 'Posterior Drawer Test'],
  'Snapping Triceps Syndrome': ['Dynamic Elbow Flexion Test'],
  'Extension Overload Syndrome': ['Valgus Extension Overload Test'],
  'Olecranon Stress Injury': ['Percussion (Tap) Test'],
  'Elbow Joint Effusion': ['Elbow Flexion Test'],
  'Posterior Elbow Instability': ['Posterolateral Rotatory Drawer Test'],
  'Lateral Epicondylitis': ['Cozen\'s Test'],
  'Radial Tunnel Syndrome': ['Middle Finger (Maudsley\'s) Test'],
  'Lateral Collateral Ligament Injury': ['Posterolateral Rotatory Instability (Pivot Shift) Test'],
  'Capitellar Osteochondral Lesion': ['Radiocapitellar Compression Test'],
  'Extensor Muscle Strain': ['Resisted Wrist Extension Test'],
  'Medial Epicondylitis': ['Golfer\'s Elbow Test'],
  'Ulnar Collateral Ligament Injury': ['Moving Valgus Stress Test'],
  'Cubital Tunnel Syndrome': ['Tinel\'s Sign at Cubital Tunnel'],
  'Ulnar Nerve Irritation': ['Elbow Flexion Test'],
  'Flexor Tendinopathy': ['Resisted Wrist Flexion Test'],
  'FCR (Flexor Carpi Radialis) Tendinopathy': ['Resisted Wrist Flexion with Radial Deviation Test'],
  'FCU (Flexor Carpi Ulnaris) Tendinopathy': ['Resisted Wrist Flexion with Ulnar Deviation Test'],
  'De Quervain\'s Disease': ['Finkelstein Test'],
  'Ganglion Cyst (Palmar)': ['Transillumination Test'],
  'Pronator Quadratus Strain': ['Resisted Forearm Pronation Test'],
  'Ulnar Nerve Compression at Wrist': ['Froment\'s Sign'],
  'Volar Wrist Ligament Strain': ['Ballottement Test'],
  'Wrist Flexor Strain': ['Resisted Wrist Flexion Test'],
  'Pisotriquetral Joint Dysfunction': ['Pisotriquetral Shear Test'],
  'Extensor Tendinopathy': ['Resisted Wrist Extension Test', 'Resisted Toe Extension Test'],
  'ECR (Extensor Carpi Radialis) Tendinopathy': ['Resisted Wrist Extension with Radial Deviation Test'],
  'ECU (Extensor Carpi Ulnaris) Tendinopathy': ['ECU Synergy Test'],
  'Intersection Syndrome': ['Intersection Test (Resisted Wrist Extension Test)'],
  'Dorsal Wrist Impingement Syndrome': ['Dorsal Impingement Test'],
  'Ganglion Cyst (Dorsal)': ['Transillumination Test'],
  'Scapholunate Ligament Injury': ['Watson (Scaphoid Shift) Test'],
  'TFCC (Triangular Fibrocartilage Complex) Injury': ['TFCC Load Test'],
  'Wrist Extensor Strain': ['Resisted Wrist Extension Test'],
  'Kienböck Disease': ['Lichtman Ballottement Test'],
  'Distal Radius Strain/Injury/Fracture': ['Percussion (Tap) Test'],
  'Radiocarpal Joint Synovitis': ['Radiocarpal Compression Test'],
  'Wrist Osteoarthritis': ['Grind Test (Radiocarpal Grind Test)'],
  'Wrist Rheumatoid Arthritis': ['MCP Squeeze Test'],
  'Wrist Instability': ['Midcarpal Shift Test'],
  'General Wrist Pain': ['Wrist Compression Test'],
  'Joint Effusion': ['Bulge Sign (Wrist Effusion Test)'],
  'Mallet Finger': ['Elson Test'],
  'DIP Joint Osteoarthritis': ['DIP Grind Test'],
  'Mucous Cyst': ['Transillumination Test'],
  'DIP Collateral Ligament Injury': ['Varus/Valgus Stress Test (DIP Joint)'],
  'Extensor Tendon Injury (DIP)': ['Mallet Finger Test'],
  'DIP Joint Synovitis': ['DIP Compression Test'],
  'Distal Phalanx Fracture': ['Percussion (Tap) Test'],
  'Volar Plate Injury': ['PIP Hyperextension Stress Test'],
  'Boutonnière Injury/Deformity': ['Elson Test'],
  'PIP Collateral Ligament Injury': ['Varus/Valgus Stress Test (PIP Joint)'],
  'Central Slip Injury': ['Elson Test'],
  'PIP Joint Osteoarthritis': ['PIP Grind Test'],
  'PIP Synovitis': ['PIP Compression Test'],
  'Finger Dislocation': ['Varus/Valgus Stress Test'],
  'Capsulitis of PIP': ['Passive Accessory Glide Test (PIP)'],
  'Trigger Finger': ['Triggering Test (Active Flexion–Extension Test)'],
  'Sagittal Band Injury': ['Sagittal Band (Boxer\'s Knuckle) Test'],
  'MCP Joint Capsulitis': ['MCP Compression Test'],
  'MCP Collateral Ligament Injury': ['Varus/Valgus Stress Test (MCP Joint)'],
  'MCP Osteoarthritis': ['MCP Grind Test'],
  'MCP Rheumatoid Arthritis': ['MCP Squeeze Test'],
  'Extensor Tendon Injury (MCP)': ['Elson-Type MCP Extension Test'],
  'MCP Joint Sprain': ['Varus/Valgus Stress Test (MCP Joint)'],
  'MCP Synovitis': ['MCP Compression Test'],
  'Boxer\'s Knuckle Injury': ['Sagittal Band (Boxer\'s Knuckle) Test'],
  'Rheumatoid Arthritis (Hand/Fingers)': ['MCP Squeeze Test'],
  'Psoriatic Arthritis': ['Dactylitis (Sausage Digit) Test'],
  'General Finger Stiffness': ['Total Active Motion (TAM) Test'],
  'Tenosynovitis': ['Finkelstein Test (for thumb flexor/extensor tenosynovitis)'],
  'Hip Osteoarthritis': ['Scour (Quadrant) Test'],
  'Femoroacetabular Impingement': ['FADIR Test'],
  'Acetabular Labral Tear': ['FADIR Test'],
  'Hip Synovitis': ['Hip Quadrant (Scour) Test'],
  'Iliopsoas Tendinitis': ['Ludloff Test'],
  'Iliopsoas Bursitis': ['Resisted Straight Leg Raise (Stinchfield) Test'],
  'Rectus Femoris Strain': ['Resisted Hip Flexion Test'],
  'Adductor Muscle Strain': ['Resisted Hip Adduction Test'],
  'Adductor Tendinopathy': ['Resisted Hip Adduction Test'],
  'Osteitis Pubis': ['Single Adductor Test (Squeeze Test)'],
  'Stress Fracture of Femoral Neck': ['Patellar–Pubic Percussion Test'],
  'Avascular Necrosis of Femoral Head': ['Log Roll Test'],
  'Hip Flexor Strain': ['Thomas Test'],
  'Greater Trochanteric Pain Syndrome': ['30-Second Single-Leg Stance Test'],
  'Gluteus Medius Tendinopathy': ['Trendelenburg Test'],
  'Gluteus Minimus Tendinopathy': ['Trendelenburg Test'],
  'Trochanteric Bursitis': ['Ober Test'],
  'Tensor Fasciae Latae Strain': ['Ober Test'],
  'Iliotibial Band Syndrome (Proximal IT Band)': ['Ober Test'],
  'External Snapping Hip Syndrome': ['Ober Test'],
  'Gluteal Muscle Strain': ['Resisted Hip Abduction Test'],
  'Piriformis Syndrome': ['FAIR Test'],
  'Deep Gluteal Syndrome': ['Active Piriformis Test'],
  'Hamstring Tendinopathy': ['Puranen–Orava Test'],
  'Proximal Hamstring Strain': ['Bent-Knee Stretch Test'],
  'Ischial Bursitis': ['Palpation Compression Test'],
  'Sacroiliac Joint Dysfunction': ['Thigh Thrust Test'],
  'Gluteus Maximus Strain': ['Resisted Hip Extension Test'],
  'Posterior Hip Impingement': ['Posterior Impingement Test'],
  'Adductor Longus Strain': ['Resisted Hip Adduction Test'],
  'Adductor Brevis Strain': ['Resisted Hip Adduction Test'],
  'Adductor Magnus Strain': ['Resisted Hip Adduction Test'],
  'Gracilis Strain': ['Resisted Hip Adduction Test'],
  'Hip Osteoarthritis (Deep Hip)': ['Scour (Quadrant) Test'],
  'Femoroacetabular Impingement (Deep Hip)': ['FADIR Test'],
  'Acetabular Labral Tear (Deep Hip)': ['FADIR Test'],
  'Hip Synovitis (Deep Hip)': ['Scour (Quadrant) Test'],
  'Chondral Lesion': ['Scour (Quadrant) Test'],
  'Loose Body in Hip Joint': ['Scour (Quadrant) Test'],
  'Hip Joint Instability': ['Log Roll Test'],
  'Developmental Dysplasia of Hip (DDH)': ['Trendelenburg Test'],
  'Inflammatory Arthritis of Hip': ['Scour (Quadrant) Test'],
  'Septic Arthritis of Hip': ['Log Roll Test'],
  'Transient Osteoporosis of Hip': ['Patellar–Pubic Percussion Test'],
  'Hip Joint Effusion': ['Bulge Sign (Hip Sweep Test)'],
  'Patellofemoral Pain Syndrome': ['Clarke\'s Test'],
  'Patellar Tendinopathy (Jumper\'s Knee)': ['Decline Squat Test'],
  'Quadriceps Tendinopathy': ['Resisted Knee Extension Test'],
  'Prepatellar Bursitis': ['Patellar Tap Test'],
  'Superficial Infrapatellar Bursitis': ['Patellar Tap Test'],
  'Deep Infrapatellar Bursitis': ['Hoffa\'s Test'],
  'Osgood–Schlatter Disease': ['Resisted Knee Extension Test'],
  'Sinding–Larsen–Johansson Syndrome': ['Single-Leg Decline Squat Test'],
  'Hoffa\'s Fat Pad Impingement': ['Hoffa\'s Test'],
  'Patellar Instability / Patellar Subluxation': ['Patellar Apprehension Test'],
  'Patellar Chondromalacia': ['Clarke\'s Test'],
  'Patellofemoral Osteoarthritis': ['Clarke\'s Test'],
  'Patellar Fracture': ['Patellar Tap Test'],
  'Anterior Cruciate Ligament (ACL) Injury': ['Lachman Test'],
  'Synovitis of the Knee': ['Brush (Bulge) Test'],
  'Plica Syndrome': ['Mediopatellar Plica Test'],
  'Fat Pad Syndrome': ['Hoffa\'s Test'],
  'Quadriceps Muscle Strain': ['Resisted Knee Extension Test'],
  'Patellar Tendon Partial Tear': ['Decline Squat Test'],
  'Baker\'s Cyst (Popliteal Cyst)': ['Foucher\'s Sign'],
  'Posterior Cruciate Ligament (PCL) Injury': ['Posterior Drawer Test'],
  'Popliteus Tendinopathy': ['Garrick Test'],
  'Semimembranosus Tendinopathy': ['Resisted Knee Flexion Test'],
  'Gastrocnemius Strain (Medial Head)': ['Thompson Test'],
  'Posterior Horn Medial Meniscus Tear': ['McMurray Test'],
  'Posterior Horn Lateral Meniscus Tear': ['McMurray Test'],
  'Posterior Knee Impingement': ['Forced Knee Hyperflexion Test'],
  'Popliteal Artery Entrapment Syndrome': ['Passive Ankle Dorsiflexion Test'],
  'Hamstring Tendinopathy (Distal Semitendinosus/Semimembranosus)': ['Resisted Knee Flexion Test'],
  'Biceps Femoris Tendinopathy': ['Resisted Knee Flexion Test'],
  'Ganglion Cyst': ['Transillumination Test'],
  'Loose Body in the Knee Joint': ['Wilson\'s Test'],
  'Osteoarthritis of the Knee': ['Patellar Grind Test'],
  'Knee Joint Effusion': ['Bulge (Brush) Test'],
  'Medial Meniscus Tear': ['McMurray Test'],
  'Medial Collateral Ligament (MCL) Sprain': ['Valgus Stress Test'],
  'Pes Anserine Bursitis': ['Pes Anserine Palpation Test'],
  'Pes Anserine Tendinopathy': ['Resisted Knee Flexion Test'],
  'Medial Plica Syndrome': ['Mediopatellar Plica Test'],
  'Medial Compartment Osteoarthritis': ['Varus Stress Test'],
  'Medial Synovial Irritation': ['Brush (Bulge) Test'],
  'Medial Patellofemoral Ligament (MPFL) Injury': ['Patellar Apprehension Test'],
  'Medial Patellar Retinaculum Injury': ['Patellar Apprehension Test'],
  'Osteochondral Lesion of the Medial Femoral Condyle': ['Wilson\'s Test'],
  'Stress Fracture of the Medial Tibial Plateau': ['Percussion (Tap) Test'],
  'Lateral Meniscus Tear': ['McMurray Test'],
  'Lateral Collateral Ligament (LCL) Sprain': ['Varus Stress Test'],
  'Iliotibial Band Friction Syndrome (ITBFS)': ['Noble Compression Test'],
  'Lateral Patellar Compression Syndrome': ['Patellar Tilt Test'],
  'Lateral Patellar Instability / Subluxation': ['Patellar Apprehension Test'],
  'Lateral Retinacular Tightness': ['Patellar Tilt Test'],
  'Lateral Compartment Osteoarthritis': ['Varus Stress Test'],
  'Osteochondral Lesion of the Lateral Femoral Condyle': ['Wilson\'s Test'],
  'Proximal Tibiofibular Joint Dysfunction': ['Proximal Tibiofibular Glide Test'],
  'Common Peroneal Nerve Irritation': ['Tinel\'s Sign at Fibular Head'],
  'Lateral Synovial Plica Syndrome': ['Hughston\'s Plica Test'],
  'Anterior Ankle Impingement': ['Forced Dorsiflexion Test'],
  'Tibialis Anterior Tendinopathy': ['Resisted Dorsiflexion Test'],
  'Extensor Hallucis Longus Tendinopathy': ['Resisted Great Toe Extension Test'],
  'Extensor Digitorum Longus Tendinopathy': ['Resisted Toe Extension Test'],
  'Ankle Synovitis': ['Ankle Effusion (Stroke) Test'],
  'Osteochondral Lesion of Talus': ['Talar Dome Compression Test'],
  'Stress Fracture': ['Percussion (Tap) Test'],
  'High Ankle Sprain': ['Squeeze Test'],
  'Anterior Inferior Tibiofibular Ligament Sprain': ['External Rotation Stress Test'],
  'Deep Peroneal Nerve Entrapment': ['Tinel\'s Sign (Anterior Tarsal Tunnel)'],
  'Anterior Tibial Stress Syndrome': ['Percussion (Tap) Test'],
  'Capsulitis of Ankle Joint': ['Anterior Drawer Test (Ankle)'],
  'Achilles Tendinopathy': ['Royal London Hospital Test'],
  'Insertional Achilles Tendinopathy': ['Royal London Hospital Test'],
  'Retrocalcaneal Bursitis': ['Two-Finger Squeeze Test'],
  'Superficial Calcaneal Bursitis': ['Heel Squeeze Test'],
  'Posterior Ankle Impingement Syndrome': ['Hyperplantarflexion Test'],
  'Flexor Hallucis Longus Tendinopathy': ['Resisted Great Toe Flexion Test'],
  'Os Trigonum Syndrome': ['Hyperplantarflexion Test'],
  'Calcaneal Stress Fracture': ['Calcaneal Squeeze Test'],
  'Plantaris Tendinopathy': ['Resisted Plantarflexion Test'],
  'Posterior Talar Process Injury': ['Hyperplantarflexion Test'],
  'Haglund Deformity': ['Two-Finger Squeeze Test'],
  'Gastrocnemius–Soleus Strain': ['Thompson Test'],
  'Posterior Tibial Tendon Dysfunction': ['Single Heel Raise Test'],
  'Posterior Tibial Tendinopathy': ['Single Heel Raise Test'],
  'Tarsal Tunnel Syndrome': ['Tinel\'s Sign (Tarsal Tunnel)'],
  'Deltoid Ligament Sprain': ['Talar Tilt Test (Eversion)'],
  'Flexor Digitorum Longus Tendinopathy': ['Resisted Toe Flexion Test'],
  'Spring Ligament Injury': ['Single Heel Raise Test'],
  'Medial Malleolar Stress Fracture': ['Percussion (Tap) Test'],
  'Navicular Stress Fracture': ['N-Spot Tenderness Test'],
  'Accessory Navicular Syndrome': ['Single Heel Raise Test'],
  'Medial Ankle Impingement': ['Forced Dorsiflexion Test'],
  'Tibialis Posterior Tenosynovitis': ['Single Heel Raise Test'],
  'Lateral Ankle Sprain': ['Anterior Drawer Test'],
  'Anterior Talofibular Ligament Sprain': ['Anterior Drawer Test'],
  'Calcaneofibular Ligament Sprain': ['Talar Tilt Test'],
  'Posterior Talofibular Ligament Sprain': ['Posterior Drawer Test (Ankle)'],
  'Peroneal Tendinopathy': ['Peroneal Tendon Subluxation Test'],
  'Peroneal Tendon Subluxation': ['Peroneal Tendon Subluxation Test'],
  'Sinus Tarsi Syndrome': ['Sinus Tarsi Compression Test'],
  'Cuboid Syndrome': ['Midtarsal Adduction Test'],
  'Sural Nerve Entrapment': ['Tinel\'s Sign over Sural Nerve'],
  'Fifth Metatarsal Stress Fracture': ['Percussion (Tap) Test'],
  'Distal Fibular Stress Fracture': ['Percussion (Tap) Test'],
  'Lateral Ankle Impingement': ['Forced Dorsiflexion Test'],
  'Subtalar Joint Pathology': ['Medial Subtalar Glide Test'],
  'Chronic Ankle Instability': ['Anterior Drawer Test'],
  'Syndesmotic Ankle Sprain': ['Squeeze Test'],
  'Fibularis Brevis Tendinopathy': ['Peroneal Tendon Subluxation Test'],
  'Fibularis Longus Tendinopathy': ['Peroneal Tendon Subluxation Test'],
  'Peroneal Retinaculum Injury': ['Peroneal Tendon Subluxation Test'],
  'Lateral Process Fracture of Talus': ['Talar Tilt Test'],
  'Calcaneocuboid Joint Dysfunction': ['Midtarsal Adduction Test'],
  'Bifurcate Ligament Sprain': ['Midtarsal Adduction Test'],
  'Lateral Malleolar Bursitis': ['Fluctuation Test'],
  'Plantar Fasciitis': ['Windlass Test'],
  'Heel Pad Syndrome': ['Heel Pad Squeeze Test'],
  'Metatarsalgia': ['Metatarsal Squeeze Test'],
  'Morton\'s Neuroma': ['Mulder\'s Click Test'],
  'Hallux Valgus': ['Hallux Valgus (MTP Valgus Stress) Test'],
  'Hallux Rigidus': ['Grind Test (1st MTP Joint)'],
  'Sesamoiditis': ['Passive Sesamoid Axial Compression Test'],
  'Turf Toe': ['Dorsal Drawer Test (1st MTP Joint)'],
  'Lisfranc Injury': ['Piano Key Test'],
  'Plantar Plate Injury': ['Vertical Stress (Lachman) Test of the MTP Joint'],
  'Tarsal Coalition': ['Double-Limb Heel Rise Test'],
  'Achilles Insertional Pathology': ['Royal London Hospital Test'],
  'Rectus Abdominis Strain': ['Resisted Sit-up Test'],
  'External Oblique Strain': ['Resisted Trunk Rotation Test'],
  'Internal Oblique Strain': ['Resisted Trunk Rotation Test'],
  'Intercostal Muscle Strain': ['Rib Compression Test'],
  'Costochondritis': ['Horizontal Arm Flexion Test'],
  'Xiphoidalgia': ['Xiphoid Pressure Test'],
  'Pectoralis Minor Dysfunction': ['Pectoralis Minor Length Test'],
  'Serratus Anterior Strain': ['Wall Push-Up Test'],
  'Rib Stress Injury / Rib Dysfunction': ['Rib Spring Test'],
  'Erector Spinae Strain': ['Resisted Trunk Extension Test'],
  'Multifidus Dysfunction': ['Prone Instability Test'],
  'Quadratus Lumborum Syndrome': ['Quadratus Lumborum Stretch Test'],
  'Latissimus Dorsi Strain': ['Resisted Shoulder Adduction Test'],
  'Thoracolumbar Fascia Strain': ['Passive Lumbar Flexion Test'],
  'Thoracic Facet Joint Dysfunction': ['Kemp\'s Test (Thoracic)'],
  'Lumbar Facet Joint Dysfunction': ['Kemp\'s Test'],
  'Thoracic Paraspinal Myofascial Pain': ['Jump Sign (Trigger Point Palpation)', 'Jump Sign'],
  'Thoracic Disc Lesion': ['Slump Test'],
  'Lumbar Disc Lesion': ['Straight Leg Raise (SLR) Test'],
  'Scheuermann\'s Disease': ['Adam\'s Forward Bend Test'],
  'Spondylolysis': ['Single-Leg Hyperextension (Stork) Test'],
  'Spondylolisthesis': ['Passive Lumbar Extension Test (PLE)'],
  'Myofascial Trigger Points (Paraspinals)': ['Jump Sign'],
  'Interspinous Ligament Sprain': ['Passive Lumbar Flexion Test'],
  'Supraspinous Ligament Sprain': ['Passive Lumbar Flexion Test'],
  'Rib Dysfunction (Posterior)': ['Rib Spring Test'],
  'Myofascial Trigger Points (Paraspinal Muscles)': ['Jump Sign'],
  'Spinous Process Contusion/Bruise': ['Percussion (Tap) Test'],
  'Postural Syndrome': ['Postural Assessment Test'],
  'Thoracolumbar Fascia Dysfunction': ['Passive Lumbar Flexion Test'],
  'Quadratus Lumborum Trigger Points': ['Jump Sign'],
  'Serratus Posterior Inferior Dysfunction': ['Resisted Deep Inspiration Test'],
  'Rib Dysfunction': ['Rib Spring Test'],
  'Costovertebral Joint Dysfunction': ['Rib Spring Test'],
  'Floating Rib Dysfunction (11th–12th Ribs)': ['Hooking Maneuver Test'],
  'Abdominal Wall Myofascial Pain': ['Carnett\'s Test'],
  'Side Strain (Oblique Muscle Injury)': ['Resisted Trunk Side Flexion Test'],
};

// Strips punctuation/parenthetical qualifiers/case so diagnosis names from
// the pattern-matching engine can be compared against SPECIAL_TEST_DATABASE keys.
function romNormalizeName(s) {
  return (s || '')
    .toLowerCase()
    .replace(/\([^)]*\)/g, ' ')
    .replace(/[’']/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// Precomputed normalized lookup + word sets for fuzzy fallback matching.
const SPECIAL_TEST_DATABASE_NORMALIZED = (function() {
  const out = {};
  Object.keys(SPECIAL_TEST_DATABASE).forEach(key => {
    out[romNormalizeName(key)] = { display: key, tests: SPECIAL_TEST_DATABASE[key], words: new Set(romNormalizeName(key).split(' ').filter(Boolean)) };
  });
  return out;
})();

// Given a free-text diagnosis name (from the pattern-matching engine or a
// differential), finds the best-matching confirmatory-test entry. Tries an
// exact normalized match first, then falls back to word-overlap similarity.
// Returns { display, tests, matchType } or null if nothing clears the bar.
function findConfirmatoryTests(diagnosisName) {
  const norm = romNormalizeName(diagnosisName);
  if (!norm) return null;

  if (SPECIAL_TEST_DATABASE_NORMALIZED[norm]) {
    const hit = SPECIAL_TEST_DATABASE_NORMALIZED[norm];
    return { display: hit.display, tests: hit.tests, matchType: 'exact' };
  }

  const queryWords = new Set(norm.split(' ').filter(w => w.length > 2));
  if (!queryWords.size) return null;

  let best = null;
  let bestScore = 0;
  Object.values(SPECIAL_TEST_DATABASE_NORMALIZED).forEach(entry => {
    let overlap = 0;
    entry.words.forEach(w => { if (w.length > 2 && queryWords.has(w)) overlap++; });
    const denom = Math.max(entry.words.size, queryWords.size);
    const score = denom ? overlap / denom : 0;
    if (score > bestScore) { bestScore = score; best = entry; }
  });

  if (best && bestScore >= 0.5) {
    return { display: best.display, tests: best.tests, matchType: 'fuzzy' };
  }
  return null;
}

// Curated, id-keyed confirmatory-test lists for the 48 diagnoses in PATTERNS.
// Built from the clinician-supplied condition->test reference data, merged
// with (and deduplicated against) each diagnosis's existing `tests` field.
// Keying by id (not diagnosis text) keeps this exact and immune to wording drift.
const ROM_ID_TO_TESTS = {
  // shoulder
  subacromial_impingement: ["Hawkins-Kennedy Test", "Neer's Test", "Painful Arc Test"],
  frozen_shoulder: ["Apley's Scratch Test"],
  rotator_cuff_full_tear: ["Drop Arm Test", "Empty Can (Jobe) Test"],
  ac_joint: ["Cross-Body Adduction (Scarf) Test"],
  anterior_instability: ["Apprehension Test", "Load and Shift Test"],
  biceps_tendinopathy: ["Speed's Test", "O'Brien's Active Compression Test", "Yergason's Test"],
  calcific_tendinopathy: ["Neer Impingement Test"],
  long_thoracic_nerve: ["Wall Push-Up Test", "Scapular Dyskinesis Test"],
  thoracic_outlet: ["Adson's Test", "Wright's Test", "Roos (EAST) Test"],

  // cervical spine
  cervical_radiculopathy: ["Spurling's Test"],
  levator_scapulae_strain: [],
  upper_trap_strain: ["Resisted Shoulder Shrug Test"],
  cervical_myofascial: ["Jump Sign (Trigger Point Palpation)"],
  fibromyalgia: ["Tender Point Examination"],
  thoracic_outlet_cerv: ["Adson's Test", "Wright's Test", "Roos (EAST) Test"],

  // knee
  patellofemoral: ["Clarke's Test"],
  meniscal_tear: ["McMurray's Test", "Thessaly Test"],
  acl_tear: ["Lachman's Test", "Pivot Shift Test"],
  prepatellar_bursitis: ["Patellar Tap Test"],
  pes_anserine: ["Pes Anserine Palpation Test"],
  bakers_cyst: ["Foucher's Sign"],
  gastrocnemius_strain: ["Thompson Test"],
  hoffas_disease: ["Hoffa's Test"],

  // lumbar spine
  lumbar_disc: ["Straight Leg Raise Test"],
  lumbar_stenosis: [],
  lumbar_facet: ["Kemp's Test"],
  lumbar_muscle: ["Resisted Trunk Extension Test"],

  // hip / groin
  adductor_strain: ["Resisted Hip Adduction Test"],
  hamstring_strain: ["Bent-Knee Stretch Test", "Puranen–Orava Test"],
  ischiogluteal_bursitis: ["Palpation Compression Test"],
  meralgia_paresthetica: [],
  snapping_hip: ["Ober Test"],

  // ankle / foot
  plantar_fasciitis: ["Windlass Test"],
  peroneal_tendinitis: ["Peroneal Tendon Subluxation Test"],
  mortons_neuroma: ["Mulder's Click Test"],
  retrocalcaneal_bursitis: ["Two-Finger Squeeze Test"],
  tibialis_post: ["Single Heel Raise Test"],

  // elbow
  lateral_epicond: ["Cozen's Test", "Mill's Test"],
  medial_epicond: ["Golfer's Elbow Test"],
  olecranon_bursitis: ["Fluctuation Test"],
  ulnar_nerve_elbow: ["Tinel's Sign at Cubital Tunnel"],

  // wrist / hand
  de_quervains: ["Finkelstein's Test"],
  carpal_tunnel: ["Phalen's Test", "Tinel's at Wrist"],
  trigger_finger: ["Triggering Test (Active Flexion–Extension Test)"],
  ganglion: ["Transillumination Test"],
  dupuytrens: [],

  // thoracic spine
  thoracic_facet: ["Kemp's Test (Thoracic)"],
  thoracic_strain: ["Resisted Trunk Extension Test"],
};

// Resolves the ranked confirmatory-test list for a pattern-matched diagnosis
// object (from PATTERNS/runPatternMatch, which carries an `id` field).
// Falls back to the diagnosis's own `tests` field, then a fuzzy lookup
// against SPECIAL_TEST_DATABASE, in that order.
function getConfirmatoryTests(patternObj) {
  if (!patternObj) return [];
  if (patternObj.id && Object.prototype.hasOwnProperty.call(ROM_ID_TO_TESTS, patternObj.id)) {
    const curated = ROM_ID_TO_TESTS[patternObj.id];
    if (curated && curated.length) return curated;
  }
  if (patternObj.tests && patternObj.tests.length) return patternObj.tests;
  const fuzzy = findConfirmatoryTests(patternObj.diagnosis);
  if (fuzzy && fuzzy.tests && fuzzy.tests.length) return fuzzy.tests;
  return [];
}

/* ---------- Pattern library (original 48-condition, movement/test based) ---------- */
const PATTERNS = {
  shoulder: [
    {id:'subacromial_impingement', diagnosis:'Subacromial Impingement / Rotator Cuff Tendinopathy', icd:'M75.4', tissue:['contractile'], base:85, movement:['overhead_pain','painful_arc_present'], tests:['Neer\'s Test','Hawkins-Kennedy Test','Painful Arc Test'], exclude:['Drop Arm Test']},
    {id:'frozen_shoulder', diagnosis:'Frozen Shoulder / Adhesive Capsulitis', icd:'M75.0', tissue:['capsular'], base:90, movement:['global_stiffness','difficulty_combing_hair','difficulty_reaching_back'], tests:[], exclude:[]},
    {id:'rotator_cuff_full_tear', diagnosis:'Rotator Cuff Full-Thickness Tear', icd:'M75.1', tissue:['contractile'], base:88, movement:['overhead_pain'], tests:['Drop Arm Test'], exclude:[]},
    {id:'ac_joint', diagnosis:'Acromioclavicular Joint Dysfunction', icd:'M19.0', tissue:['non_contractile'], base:80, movement:['cross_body_reach_pain'], tests:['Scarf Test'], exclude:[]},
    {id:'anterior_instability', diagnosis:'Anterior Shoulder Instability / Bankart', icd:'M24.4', tissue:['non_contractile'], base:85, movement:['instability'], tests:['Apprehension Test'], exclude:[]},
    {id:'biceps_tendinopathy', diagnosis:'Biceps Tendinopathy / SLAP Lesion', icd:'M75.2', tissue:['contractile'], base:75, movement:['overhead_pain','locking'], tests:['Speed\'s Test','Yergason\'s Test'], exclude:[]},
    {id:'calcific_tendinopathy', diagnosis:'Calcific Tendinopathy (Rotator Cuff)', icd:'M75.3', tissue:['inflammatory'], base:85, movement:['overhead_pain','painful_arc_present'], tests:[], exclude:[]},
    {id:'long_thoracic_nerve', diagnosis:'Long Thoracic Nerve Lesion (Scapular Winging)', icd:'G56.8', tissue:['neural'], base:82, movement:['overhead_pain'], tests:[], exclude:[]},
    {id:'thoracic_outlet', diagnosis:'Thoracic Outlet Syndrome', icd:'G54.0', tissue:['neural'], base:75, movement:['throwing_pain'], tests:['Adson\'s Test','Wright\'s Test'], exclude:[]},
  ],
  cervical_spine: [
    {id:'cervical_radiculopathy', diagnosis:'Cervical Radiculopathy (C5-C7)', icd:'M54.1', tissue:['neural'], base:88, movement:['overhead_pain'], tests:['Spurling\'s Test'], exclude:[]},
    {id:'levator_scapulae_strain', diagnosis:'Levator Scapulae Strain', icd:'S16.9', tissue:['contractile'], base:80, movement:[], tests:[], exclude:['Spurling\'s Test']},
    {id:'upper_trap_strain', diagnosis:'Upper Trapezius Strain', icd:'S16.9', tissue:['contractile'], base:78, movement:[], tests:[], exclude:[]},
    {id:'cervical_myofascial', diagnosis:'Cervical Myofascial Pain Syndrome', icd:'M79.1', tissue:['contractile'], base:72, movement:[], tests:[], exclude:['Spurling\'s Test']},
    {id:'fibromyalgia', diagnosis:'Fibromyositis / Fibromyalgia', icd:'M79.7', tissue:['inflammatory'], base:80, movement:[], tests:[], exclude:[]},
    {id:'thoracic_outlet_cerv', diagnosis:'Thoracic Outlet Syndrome (TOS)', icd:'G54.0', tissue:['neural'], base:75, movement:[], tests:['Adson\'s Test','Wright\'s Test'], exclude:[]},
  ],
  knee: [
    {id:'patellofemoral', diagnosis:'Patellofemoral Pain Syndrome', icd:'M22.2', tissue:['contractile'], base:80, movement:['stairs_pain'], tests:['Clarke\'s Test'], exclude:[]},
    {id:'meniscal_tear', diagnosis:'Meniscal Tear', icd:'S83.2', tissue:['non_contractile'], base:87, movement:['locking','instability'], tests:['McMurray\'s Test','Thessaly Test'], exclude:[]},
    {id:'acl_tear', diagnosis:'ACL Tear', icd:'S83.5', tissue:['non_contractile'], base:92, movement:['instability'], tests:['Lachman\'s Test','Pivot Shift Test'], exclude:[]},
    {id:'prepatellar_bursitis', diagnosis:'Prepatellar Bursitis (Housemaid\'s Knee)', icd:'M70.4', tissue:['non_contractile'], base:85, movement:[], tests:[], exclude:[]},
    {id:'pes_anserine', diagnosis:'Pes Anserine Bursitis', icd:'M70.5', tissue:['non_contractile'], base:78, movement:['stairs_pain'], tests:[], exclude:[]},
    {id:'bakers_cyst', diagnosis:'Popliteal Cyst (Baker\'s Cyst)', icd:'M71.2', tissue:['non_contractile'], base:82, movement:[], tests:[], exclude:[]},
    {id:'gastrocnemius_strain', diagnosis:'Calf Strain (Gastrocnemius)', icd:'S86.1', tissue:['contractile'], base:82, movement:['pushing_pain'], tests:[], exclude:[]},
    {id:'hoffas_disease', diagnosis:'Hoffa\'s Disease (Infrapatellar Fat Pad)', icd:'M23.9', tissue:['non_contractile'], base:72, movement:[], tests:[], exclude:[]},
  ],
  lumbar_spine: [
    {id:'lumbar_disc', diagnosis:'Lumbar Disc Herniation with Radiculopathy', icd:'M51.1', tissue:['neural'], base:88, movement:['radiating_leg_pain','cough_sneeze'], tests:['Straight Leg Raise'], exclude:[]},
    {id:'lumbar_stenosis', diagnosis:'Lumbar Spinal Stenosis', icd:'M48.0', tissue:['capsular'], base:80, movement:['shopping_cart_sign'], tests:[], exclude:[]},
    {id:'lumbar_facet', diagnosis:'Lumbar Facet Joint Dysfunction', icd:'M47.8', tissue:['capsular'], base:72, movement:[], tests:[], exclude:[]},
    {id:'lumbar_muscle', diagnosis:'Lumbar Muscle Strain', icd:'S39.0', tissue:['contractile'], base:75, movement:[], tests:[], exclude:[]},
  ],
  hip_groin: [
    {id:'adductor_strain', diagnosis:'Adductor Muscle Strain', icd:'S76.2', tissue:['contractile'], base:80, movement:['kicking_pain'], tests:[], exclude:[]},
    {id:'hamstring_strain', diagnosis:'Hamstring Strain', icd:'S76.3', tissue:['contractile'], base:82, movement:[], tests:[], exclude:[]},
    {id:'ischiogluteal_bursitis', diagnosis:'Ischiogluteal Bursitis (Weaver\'s Bottom)', icd:'M70.7', tissue:['non_contractile'], base:80, movement:['prolonged_sitting_pain'], tests:[], exclude:[]},
    {id:'meralgia_paresthetica', diagnosis:'Meralgia Paresthetica (LFCN Entrapment)', icd:'G57.1', tissue:['neural'], base:78, movement:[], tests:[], exclude:[]},
    {id:'snapping_hip', diagnosis:'Snapping Hip Syndrome', icd:'M24.8', tissue:['contractile'], base:78, movement:['locking'], tests:[], exclude:[]},
  ],
  ankle_foot: [
    {id:'plantar_fasciitis', diagnosis:'Plantar Fasciitis', icd:'M72.2', tissue:['non_contractile'], base:90, movement:['first_step_pain'], tests:['Windlass Test'], exclude:[]},
    {id:'peroneal_tendinitis', diagnosis:'Peroneal Tendinitis', icd:'M76.7', tissue:['contractile'], base:78, movement:[], tests:[], exclude:[]},
    {id:'mortons_neuroma', diagnosis:'Morton\'s Neuroma', icd:'G57.6', tissue:['neural'], base:82, movement:[], tests:['Mulder\'s Click'], exclude:[]},
    {id:'retrocalcaneal_bursitis', diagnosis:'Retrocalcaneal Bursitis', icd:'M76.8', tissue:['non_contractile'], base:78, movement:[], tests:[], exclude:[]},
    {id:'tibialis_post', diagnosis:'Tibialis Posterior Tendinitis', icd:'M76.8', tissue:['contractile'], base:78, movement:[], tests:[], exclude:[]},
  ],
  elbow: [
    {id:'lateral_epicond', diagnosis:'Lateral Epicondylalgia (Tennis Elbow)', icd:'M77.1', tissue:['contractile'], base:88, movement:['gripping_pain'], tests:['Cozen\'s Test','Mill\'s Test'], exclude:[]},
    {id:'medial_epicond', diagnosis:'Medial Epicondylalgia (Golfer\'s Elbow)', icd:'M77.0', tissue:['contractile'], base:85, movement:['gripping_pain','throwing_pain'], tests:[], exclude:[]},
    {id:'olecranon_bursitis', diagnosis:'Olecranon Bursitis', icd:'M70.2', tissue:['non_contractile'], base:88, movement:[], tests:[], exclude:[]},
    {id:'ulnar_nerve_elbow', diagnosis:'Cubital Tunnel Syndrome (Ulnar Nerve)', icd:'G56.2', tissue:['neural'], base:82, movement:['throwing_pain'], tests:[], exclude:[]},
  ],
  wrist_hand: [
    {id:'de_quervains', diagnosis:'De Quervain\'s Tenosynovitis', icd:'M65.4', tissue:['non_contractile'], base:88, movement:['gripping_pain'], tests:['Finkelstein\'s Test'], exclude:[]},
    {id:'carpal_tunnel', diagnosis:'Carpal Tunnel Syndrome', icd:'G56.0', tissue:['neural'], base:90, movement:[], tests:['Phalen\'s Test','Tinel\'s at Wrist'], exclude:[]},
    {id:'trigger_finger', diagnosis:'Trigger Finger (Stenosing Tenosynovitis)', icd:'M65.3', tissue:['non_contractile'], base:88, movement:['locking'], tests:[], exclude:[]},
    {id:'ganglion', diagnosis:'Ganglion Cyst (Wrist/Hand)', icd:'M67.4', tissue:['non_contractile'], base:85, movement:[], tests:[], exclude:[]},
    {id:'dupuytrens', diagnosis:'Dupuytren\'s Contracture', icd:'M72.0', tissue:['non_contractile'], base:88, movement:[], tests:[], exclude:[]},
  ],
  thoracic_spine: [
    {id:'thoracic_facet', diagnosis:'Thoracic Facet Joint Dysfunction', icd:'M47.8', tissue:['capsular'], base:75, movement:[], tests:[], exclude:[]},
    {id:'thoracic_strain', diagnosis:'Thoracic Muscle Strain', icd:'S29.9', tissue:['contractile'], base:70, movement:[], tests:[], exclude:[]},
  ]
};

/* ---------- Pattern matching (original) ---------- */
function runPatternMatch(region, mageResult, movementPain, testResults) {
  const patterns = PATTERNS[region] || [];
  const testNames = testResults.map(t => t.name);
  const posTests = testResults.filter(t => t.positive).map(t => t.name);

  const scored = patterns.map(p => {
    let score = p.base;

    p.movement.forEach(m => {
      if (movementPain[m]) score += 5;
      else score -= 5;
    });

    p.tests.forEach(t => {
      if (posTests.some(pt => pt.toLowerCase().includes(t.toLowerCase().split(' ')[0].toLowerCase()))) {
        score += 10;
      } else if (testNames.some(tn => tn.toLowerCase().includes(t.toLowerCase().split(' ')[0].toLowerCase()))) {
        score -= 10;
      }
    });

    p.exclude.forEach(t => {
      if (posTests.some(pt => pt.toLowerCase().includes(t.toLowerCase().split(' ')[0].toLowerCase()))) {
        score -= 35;
      }
    });

    if (p.tissue.includes(mageResult.primary_tissue)) score += 12;

    return {...p, confidence: Math.min(Math.max(score, 0), 98)};
  });

  return scored.sort((a, b) => b.confidence - a.confidence);
}

/* ---------- Exercise prescription library (original, diagnosis-specific) ---------- */
const EXERCISE_LIBRARY = {
  'Subacromial Impingement / Rotator Cuff Tendinopathy': {
    acute: [{name:'Pendulum (Codman\'s)', type:'ROM', sets:2, reps:'10 circles', note:'3x daily'},{name:'Isometric ER at 0 deg', type:'Isometric', sets:3, reps:'10 x 10s hold', note:'Pain <=3/10'},{name:'Scapular Setting', type:'Motor Control', sets:2, reps:'10 x 5s', note:''}],
    subacute: [{name:'Sidelying ER with dumbbell', type:'Isotonic', sets:3, reps:'15', note:'3-0-4 tempo'},{name:'Prone Horizontal Abduction 100 deg', type:'Strengthening', sets:3, reps:'15', note:'Thumb up'},{name:'Wall Slides', type:'Motor Control', sets:3, reps:'12', note:''}],
    chronic: [{name:'Full-Can Elevation', type:'Strengthening', sets:3, reps:'8-12', note:'70-85% 1RM'},{name:'Overhead Press (controlled)', type:'Functional', sets:3, reps:'8-12', note:'Pain-free ROM'},{name:'Closed Kinetic Chain ER', type:'Functional', sets:3, reps:'12', note:''}]
  },
  'Frozen Shoulder / Adhesive Capsulitis': {
    acute: [{name:'Pendulum (no weight)', type:'ROM', sets:3, reps:'10', note:'3x daily'},{name:'Table Slides (AROM)', type:'ROM', sets:2, reps:'10', note:'End-range tolerance'},{name:'Heat + passive stretch (short duration)', type:'Manual', sets:1, reps:'3 x 30s', note:''}],
    subacute: [{name:'Shoulder ER Passive Stretch', type:'Stretch', sets:3, reps:'3 x 30s', note:'Grade III end-range'},{name:'Horizontal Adduction Stretch', type:'Stretch', sets:3, reps:'30s', note:''},{name:'PNF Contract-Relax ER', type:'PNF', sets:3, reps:'3 cycles', note:''}],
    chronic: [{name:'Capsular Stretch - All Planes', type:'Stretch', sets:3, reps:'4 x 30s', note:'Full ROM goal'},{name:'Strengthening in available ROM', type:'Strengthening', sets:3, reps:'12', note:''},{name:'Functional Activity Retraining', type:'Functional', sets:1, reps:'Task-based', note:''}]
  },
  'ACL Tear': {
    acute: [{name:'Quad Sets (isometric)', type:'Isometric', sets:3, reps:'10 x 10s', note:'0 deg'},{name:'SLR (hip flexion)', type:'Strengthening', sets:3, reps:'15', note:'Brace if prescribed'},{name:'Ankle Pumps + Elevation', type:'Circulation', sets:5, reps:'15', note:'Swelling management'}],
    subacute: [{name:'Mini Squats (0-45 deg)', type:'CKC', sets:3, reps:'15', note:'Pain-free'},{name:'Step-Ups (low step)', type:'CKC', sets:3, reps:'12', note:'Controlled descent'},{name:'Hamstring Curls (prone)', type:'Strengthening', sets:3, reps:'15', note:''}],
    chronic: [{name:'Single Leg Squat', type:'Functional', sets:3, reps:'10', note:'Quality over quantity'},{name:'Lateral Band Walks', type:'Strengthening', sets:3, reps:'20 steps', note:''},{name:'Agility Ladder / Running', type:'Sport-specific', sets:1, reps:'Program', note:'Return-to-sport phase'}]
  },
  'Lumbar Disc Herniation with Radiculopathy': {
    acute: [{name:'McKenzie Extension Press-Up', type:'Directional Preference', sets:3, reps:'10', note:'If centralizing'},{name:'Supine Knee-to-Chest', type:'ROM', sets:2, reps:'10', note:'If flexion bias'},{name:'Neural Mobilization (nerve glide)', type:'Neural', sets:2, reps:'10', note:'Gentle, no increase in distal sx'}],
    subacute: [{name:'Bird Dog', type:'Stabilisation', sets:3, reps:'10 each side', note:'Core control first'},{name:'Bridges', type:'Stabilisation', sets:3, reps:'15', note:''},{name:'Side-lying Clams', type:'Strengthening', sets:3, reps:'15', note:''}],
    chronic: [{name:'Deadlift (Romanian, light)', type:'Functional', sets:3, reps:'10', note:'Neutral spine'},{name:'Plank Progressions', type:'Stabilisation', sets:3, reps:'30-60s', note:''},{name:'Walking Programme', type:'Aerobic', sets:1, reps:'30min', note:''}]
  },
  'Plantar Fasciitis': {
    acute: [{name:'Plantar Fascia Stretch (towel)', type:'Stretch', sets:3, reps:'3 x 30s', note:'Morning, first thing'},{name:'Calf Stretch (gastrocnemius)', type:'Stretch', sets:3, reps:'3 x 30s', note:''},{name:'Ice rolling (frozen bottle)', type:'Modality', sets:2, reps:'5 min', note:'Post-activity'}],
    subacute: [{name:'Heel Raises (bilateral)', type:'Strengthening', sets:3, reps:'15', note:'Slow eccentric'},{name:'Intrinsic Foot Strengthening (towel scrunching)', type:'Strengthening', sets:3, reps:'20', note:''},{name:'Single-leg Balance', type:'Proprioception', sets:3, reps:'30s', note:''}],
    chronic: [{name:'Single-leg Heel Raises', type:'Strengthening', sets:3, reps:'10-15', note:'Eccentric phase 3s'},{name:'Running Gait Retraining', type:'Functional', sets:1, reps:'Program', note:''},{name:'Step Downs', type:'Functional', sets:3, reps:'12', note:''}]
  }
};

function getExerciseProgram(diagnosisName, stage) {
  const lib = EXERCISE_LIBRARY[diagnosisName] || null;
  if (lib && lib[stage]) return lib[stage];
  const defaults = {
    acute: [{name:'Pain-Free Range of Motion', type:'ROM', sets:2, reps:'10', note:'3x daily'},{name:'Isometric Holds', type:'Isometric', sets:3, reps:'10 x 10s', note:'Pain <=3/10'},{name:'Rest & Protect', type:'Advice', sets:1, reps:'Continuous', note:''}],
    subacute: [{name:'Progressive Active ROM', type:'ROM', sets:3, reps:'15', note:'Full available range'},{name:'Isotonic Strengthening', type:'Strengthening', sets:3, reps:'15', note:'Control throughout'},{name:'Proprioception Training', type:'Proprioception', sets:3, reps:'30s', note:''}],
    chronic: [{name:'Progressive Resistance Training', type:'Strengthening', sets:3, reps:'8-12', note:'70-85% 1RM'},{name:'Functional Movement Retraining', type:'Functional', sets:3, reps:'12', note:''},{name:'Return to Activity', type:'Sport-specific', sets:1, reps:'Program', note:''}]
  };
  return defaults[stage] || defaults.subacute;
}

/* =========================================================================
   Adapters: read THIS app's structured form fields (toggle buttons /
   selects - no free text is used for scoring) and feed them into the
   original engine above.
========================================================================= */

function iatrosMapRegion(bodyRegionValue) {
  if (!bodyRegionValue) return "";
  const prefix = bodyRegionValue.split("_")[0];
  const map = {
    neck: "cervical_spine",
    shoulder: "shoulder",
    elbow: "elbow",
    wrist: "wrist_hand",
    hand: "wrist_hand",
    hip: "hip_groin",
    knee: "knee",
    foot: "ankle_foot",
    ankle: "ankle_foot"
  };
  if (prefix === "trunk") {
    return /lumbar|sacroiliac|radiating/.test(bodyRegionValue) ? "lumbar_spine" : "thoracic_spine";
  }
  return map[prefix] || "";
}

function iatrosPainLevelToScore(text) {
  const t = (text || "").toLowerCase();
  if (t.includes("severe")) return 9;
  if (t.includes("moderate")) return 6;
  if (t.includes("mild")) return 3;
  return 0;
}

function iatrosTissueLabel(mage) {
  if (mage.insufficientData) {
    return "Indeterminate - not enough ROM/MMT/pain-nature data entered yet to suggest a tissue pattern";
  }
  const label = mage.primary_tissue.replace(/_/g, " ").replace(/\b\w/g, c => c.toUpperCase());
  return label + " (" + mage.confidence + "% confidence)";
}

function computeIatrosDiagnosis() {
  const bodyRegionSelect = document.getElementById("bodyRegion");
  if (!bodyRegionSelect || !bodyRegionSelect.value) return null;

  const region = iatrosMapRegion(bodyRegionSelect.value);
  if (!region || !PATTERNS[region]) return null;

  const romData = [];
  document.querySelectorAll("#romContainer .assessment-row").forEach(row => {
    const movement = (row.querySelector(".rom-movement") || {}).value || "";
    if (!movement.trim()) return;
    const activeVAS = iatrosPainLevelToScore(row.querySelector(".rom-active-pain") ? row.querySelector(".rom-active-pain").value : "");
    const passiveVAS = iatrosPainLevelToScore(row.querySelector(".rom-passive-pain") ? row.querySelector(".rom-passive-pain").value : "");
    const endFeelSelect = row.querySelector(".rom-endfeel");
    const endFeel = endFeelSelect ? endFeelSelect.value : "";
    const capsularToggle = row.querySelector(".rom-capsular-toggle");
    const capsularPattern = !!(capsularToggle && capsularToggle.classList.contains("active"));
    romData.push({ movement, activeVAS, passiveVAS, endFeel, capsularPattern });
  });

  const strengthData = [];
  document.querySelectorAll("#mmtContainer .assessment-row").forEach(row => {
    const muscle = (row.querySelector(".mmt-muscle") || {}).value || "";
    if (!muscle.trim()) return;
    const gradeSelect = row.querySelector(".mmt-grade-select");
    const grade = gradeSelect && gradeSelect.value ? gradeSelect.value : "5/5";
    const painActive = row.querySelector(".radio-group .radio-pill.active");
    const painOnTesting = !!(painActive && painActive.textContent.trim() === "Yes");
    strengthData.push({ muscle, grade, painOnTesting });
  });

  // Special Tests UI was removed from the intake form; downstream
  // tissue-differentiation logic still accepts a testResults array, so we
  // feed in whatever was answered on the Confirmatory Special Tests page
  // (empty if the clinician skipped it or never hit a tie in the first place).
  const testResults = confirmedTestResults.map(t => ({ name: t.name, positive: t.positive, tissue: null }));

  const movementPain = {};
  document.querySelectorAll(".movement-map").forEach(btn => {
    const key = btn.dataset.key;
    if (key) movementPain[key] = btn.classList.contains("active");
  });

  const morningStiffnessActive = !!document.querySelector('.toggle-item[data-key="morning_stiffness"].active');
  const nightPain = !!document.querySelector('.toggle-item[data-key="night_pain"].active');
  const improvesActivity = !!document.querySelector('.toggle-item[data-key="improves_with_activity"].active');
  const morningSelect = document.querySelector("#morningStiffnessBox select");
  const morningStiffnessMinutes = (() => {
    if (!morningStiffnessActive || !morningSelect || morningSelect.selectedIndex < 0) return 0;
    const t = morningSelect.options[morningSelect.selectedIndex].textContent;
    if (t.includes("More than 60")) return 60;
    if (t.includes("30 - 60")) return 30;
    if (t.includes("10 - 30")) return 10;
    return 5;
  })();

  const mage = runMageLogic(romData, strengthData, testResults, { morningStiffnessMinutes, nightPain, improvesActivity });
  const patterns = runPatternMatch(region, mage, movementPain, testResults);
  const primary = patterns[0] || { diagnosis: "MSK Dysfunction", icd: "M79.9", confidence: 60, tissue: [], tests: [] };
  const differentials = patterns.slice(1, 4).filter(p => p.confidence > 20);

  // ---- Tie detection: if the top two candidates are within
  // CONFIRM_TIE_THRESHOLD points of each other, and there's at least one
  // confirmatory test on file that hasn't been answered yet, flag it so the
  // UI can route the clinician to the Confirmatory Special Tests page
  // instead of finalizing the report on a coin-flip. ----
  let tieInfo = null;
  if (patterns.length >= 2) {
    const diff = patterns[0].confidence - patterns[1].confidence;
    if (diff <= CONFIRM_TIE_THRESHOLD) {
      const testNames = [];
      [patterns[0], patterns[1]].forEach(p => {
        getConfirmatoryTests(p).forEach(t => { if (!testNames.includes(t)) testNames.push(t); });
      });
      const answered = new Set(confirmedTestResults.map(t => t.name));
      const unanswered = testNames.filter(n => !answered.has(n));
      if (testNames.length && unanswered.length) {
        tieInfo = { candidates: [patterns[0], patterns[1]], testNames, unanswered };
      }
    }
  }

  const nprsScale = document.getElementById("nprsScale");
  const vas = nprsScale ? parseInt(nprsScale.value, 10) || 0 : 0;
  const stage = vas >= 7 ? "acute" : vas >= 4 ? "subacute" : "chronic";
  const exercises = getExerciseProgram(primary.diagnosis, stage);
  const durationWeeks = { acute: 2, subacute: 4, chronic: 8 }[stage];
  const nextPhase = { acute: "subacute", subacute: "chronic", chronic: "maintenance" }[stage];

  return {
    region,
    primary,
    patterns,
    mage,
    tissueLabel: iatrosTissueLabel(mage),
    differentials,
    exercises,
    stage,
    durationWeeks,
    nextPhase,
    vas,
    tieInfo,
    confirmedTests: confirmedTestResults.slice()
  };
}

function buildIatrosSoapNote(diagnosis, riskLevel, redFlagCount, yellowFlagCount) {
  const p = diagnosis.primary;
  const lines = [];
  lines.push("PATTERN-MATCH ASSESSMENT");
  lines.push("Region: " + diagnosis.region.replace(/_/g, " "));
  lines.push("");
  lines.push("Primary Diagnosis: " + p.diagnosis + " (" + (p.icd || "-") + ") - " + p.confidence + "% pattern match");
  lines.push("Tissue Pattern (Magee logic): " + diagnosis.tissueLabel);
  lines.push("Differentials to rule out: " + (diagnosis.differentials.length ? diagnosis.differentials.map(d => d.diagnosis + " (" + d.icd + ", " + d.confidence + "%)").join(", ") : "None"));
  lines.push("Confirm with: " + ((p.tests || []).join(", ") || "N/A"));
  lines.push("");
  lines.push("Risk Level: " + riskLevel + " (" + redFlagCount + " red flag(s), " + yellowFlagCount + " yellow flag(s))");
  lines.push("Stage: " + diagnosis.stage + " - Review in " + diagnosis.durationWeeks + " week(s) - Next phase: " + diagnosis.nextPhase);
  return lines.join("\n");
}

/* =====================================================================
   DETAILED ASSESSMENT RESULT PAGE (step 6)
   A separate, deeper-dive page built from the same data that already
   powers the brief Assessment Result box and the IATROS diagnostic
   engine, without re-deriving anything new.
   ===================================================================== */

function renderDetailedReport() {
  const data = collectAssessmentData();
  const info = data.personalInfo || {};
  const snapshot = lastDiagnosisData || {};
  const diagnosis = snapshot.diagnosis;
  const riskLevel = snapshot.riskLevel || "Not generated";
  const redFlags = snapshot.redFlags || [];
  const yellowFlags = snapshot.yellowFlags || [];

  // ---- Patient summary strip ----
  const stripEl = document.getElementById("detailedPatientStripContent");
  if (stripEl) {
    const fields = [
      ["Patient", info["Patient Name"] || "Unnamed Patient"],
      ["Age / Gender", (info["Age"] || "—") + " / " + (info["Gender"] || "—")],
      ["Occupation", info["Occupation"] || "—"],
      ["Chief Concern", info["Chief Concern"] || "—"],
      ["Report Generated", formatDate(new Date().toISOString())]
    ];
    stripEl.innerHTML = fields.map(([label, value]) =>
      `<div class="detail-strip-item"><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></div>`
    ).join("");
  }

  // ---- Risk banner ----
  const bannerEl = document.getElementById("detailedRiskBanner");
  if (bannerEl) {
    bannerEl.className = "detail-risk-banner " + riskTagClass(riskLevel);
    bannerEl.innerHTML = `
      <div class="detail-risk-level">${escapeHtml(riskLevel)}</div>
      <div class="detail-risk-flags">${redFlags.length} red flag(s) &bull; ${yellowFlags.length} yellow flag(s)</div>
      <div class="detail-risk-recommendation">${escapeHtml(snapshot.recommendation || "Not generated yet — click Generate Assessment first.")}</div>
    `;
  }

  // ---- Primary diagnosis ----
  const primaryEl = document.getElementById("detailedPrimaryDiagnosis");
  if (primaryEl) {
    if (diagnosis && diagnosis.primary) {
      const p = diagnosis.primary;
      primaryEl.innerHTML = `
        <div class="diagnosis-headline">
          <div class="diagnosis-name">${escapeHtml(p.diagnosis)}</div>
          <div class="diagnosis-confidence">${escapeHtml(String(p.confidence))}% pattern match</div>
        </div>
        <div class="patient-detail-row"><span>ICD-10 Code</span><span>${escapeHtml(p.icd || "—")}</span></div>
        <div class="patient-detail-row"><span>Body Region</span><span>${escapeHtml((diagnosis.region || "").replace(/_/g, " "))}</span></div>
        <div class="patient-detail-row"><span>Tissue Pattern (Magee logic)</span><span>${escapeHtml(diagnosis.tissueLabel || "—")}</span></div>
        <div class="patient-detail-row"><span>NPRS Pain Score</span><span>${escapeHtml(String(diagnosis.vas))} / 10</span></div>
      `;
    } else {
      primaryEl.innerHTML = `<p class="detail-empty-note">Not enough physical assessment data was entered to run the pattern-matching engine yet. Add a Body Region, ROM readings and Special Tests in step 2 &amp; 3, then generate the assessment again.</p>`;
    }
  }

  // ---- Differentials ----
  const diffEl = document.getElementById("detailedDifferentials");
  if (diffEl) {
    const differentials = diagnosis ? diagnosis.differentials : [];
    if (differentials && differentials.length) {
      diffEl.innerHTML = `
        <table class="detail-table">
          <thead><tr><th>Diagnosis</th><th>ICD-10</th><th>Confidence</th></tr></thead>
          <tbody>
            ${differentials.map(d => `<tr><td>${escapeHtml(d.diagnosis)}</td><td>${escapeHtml(d.icd || "—")}</td><td>${escapeHtml(String(d.confidence))}%</td></tr>`).join("")}
          </tbody>
        </table>
      `;
    } else {
      diffEl.innerHTML = `<p class="detail-empty-note">No competing differentials cleared the confidence threshold — the primary diagnosis stands alone.</p>`;
    }
  }

  // ---- Tissue pattern & confirmatory tests ----
  const testsEl = document.getElementById("detailedTissueTests");
  if (testsEl) {
    const tests = diagnosis && diagnosis.primary ? getConfirmatoryTests(diagnosis.primary) : [];
    testsEl.innerHTML = `
      <div class="patient-detail-row"><span>Tissue Pattern</span><span>${escapeHtml(diagnosis ? diagnosis.tissueLabel : "—")}</span></div>
      <div class="patient-detail-row"><span>Confirm With</span><span>${tests.length ? escapeHtml(tests.join(", ")) : "—"}</span></div>
    `;
  }

  // ---- Required confirmatory tests (primary + differentials) ----
  const requiredTestsEl = document.getElementById("detailedRequiredTests");
  if (requiredTestsEl) {
    if (diagnosis && diagnosis.primary) {
      const primaryTests = getConfirmatoryTests(diagnosis.primary);
      const differentials = diagnosis.differentials || [];

      let html = "";

      if (primaryTests.length) {
        html += `
          <div class="required-test-callout">
            <div class="required-test-callout-title">⚠️ Required to confirm: ${escapeHtml(diagnosis.primary.diagnosis)}</div>
            <ol class="required-test-list">
              ${primaryTests.map((t, i) => `<li><span class="required-test-name">${escapeHtml(t)}</span>${i === 0 ? '<span class="required-test-badge">Primary test</span>' : '<span class="required-test-badge secondary">Supporting test</span>'}</li>`).join("")}
            </ol>
          </div>
        `;
      } else {
        html += `<p class="detail-empty-note">No specific orthopedic special test is on file for this diagnosis — confirm using clinical history, palpation and imaging as indicated.</p>`;
      }

      if (differentials.length) {
        html += `
          <div class="required-test-differentials">
            <h4>To rule out differentials</h4>
            <table class="detail-table">
              <thead><tr><th>Differential</th><th>Test(s) to rule out</th></tr></thead>
              <tbody>
                ${differentials.map(d => {
                  const dTests = getConfirmatoryTests(d);
                  return `<tr><td>${escapeHtml(d.diagnosis)}</td><td>${dTests.length ? escapeHtml(dTests.join(", ")) : "—"}</td></tr>`;
                }).join("")}
              </tbody>
            </table>
          </div>
        `;
      }

      requiredTestsEl.innerHTML = html;
    } else {
      requiredTestsEl.innerHTML = `<p class="detail-empty-note">Required tests will appear here once a diagnosis has been generated.</p>`;
    }
  }


  // ---- Safety flags ----
  const flagsEl = document.getElementById("detailedFlags");
  if (flagsEl) {
    flagsEl.innerHTML = `
      <div class="patient-detail-section">
        <h4>Red Flags ${redFlags.length ? "(" + redFlags.length + ")" : ""}</h4>
        ${redFlags.length ? `<div class="patient-detail-row"><span>${escapeHtml(redFlags.join(", "))}</span><span></span></div>` : `<p class="detail-empty-note">None selected.</p>`}
      </div>
      <div class="patient-detail-section">
        <h4>Yellow Flags ${yellowFlags.length ? "(" + yellowFlags.length + ")" : ""}</h4>
        ${yellowFlags.length ? `<div class="patient-detail-row"><span>${escapeHtml(yellowFlags.join(", "))}</span><span></span></div>` : `<p class="detail-empty-note">None selected.</p>`}
      </div>
    `;
  }

  // ---- Stage & timeline ----
  const stageEl = document.getElementById("detailedStage");
  if (stageEl) {
    if (diagnosis) {
      stageEl.innerHTML = `
        <div class="patient-detail-row"><span>Current Stage</span><span>${escapeHtml(diagnosis.stage)}</span></div>
        <div class="patient-detail-row"><span>Review In</span><span>${escapeHtml(String(diagnosis.durationWeeks))} week(s)</span></div>
        <div class="patient-detail-row"><span>Next Phase</span><span>${escapeHtml(diagnosis.nextPhase)}</span></div>
      `;
    } else {
      stageEl.innerHTML = `<p class="detail-empty-note">Staging becomes available once a diagnosis has been generated.</p>`;
    }
  }

  // ---- Full SOAP note ----
  const soapEl = document.getElementById("detailedSoapNote");
  if (soapEl) {
    soapEl.textContent = diagnosis
      ? buildIatrosSoapNote(diagnosis, riskLevel, redFlags.length, yellowFlags.length)
      : "Not enough data to generate a full clinical note yet.";
  }
}

/* =========================================================
   SUPABASE BACKEND - PAIN DIAGNOSIS STUDENT VERSION
   Files needed:
   1) supabase-config.js
   2) Supabase CDN script in index.html
   3) supabase_tables.sql run inside Supabase SQL Editor
========================================================= */

function isSupabaseConfigured() {
  return !!(
    window.PAIN_DIAGNOSIS_SUPABASE &&
    window.PAIN_DIAGNOSIS_SUPABASE.url &&
    window.PAIN_DIAGNOSIS_SUPABASE.anonKey &&
    !window.PAIN_DIAGNOSIS_SUPABASE.url.includes("PASTE_YOUR") &&
    !window.PAIN_DIAGNOSIS_SUPABASE.anonKey.includes("PASTE_YOUR") &&
    window.supabase
  );
}

function getPainDiagnosisSupabase() {
  if (!isSupabaseConfigured()) return null;

  if (!window.painDiagnosisSupabaseClient) {
    window.painDiagnosisSupabaseClient = window.supabase.createClient(
      window.PAIN_DIAGNOSIS_SUPABASE.url,
      window.PAIN_DIAGNOSIS_SUPABASE.anonKey
    );
  }

  return window.painDiagnosisSupabaseClient;
}

function showAuthError(elementId, message) {
  const box = document.getElementById(elementId);
  if (!box) return;
  box.textContent = message;
  box.classList.add("show");
}

function isUuid(value) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(value || ""));
}

async function getCurrentStudentUser() {
  const sb = getPainDiagnosisSupabase();
  if (!sb) return null;

  const { data, error } = await sb.auth.getUser();
  if (error) {
    console.error("Supabase getUser error:", error);
    return null;
  }

  return data.user || null;
}

async function ensureStudentProfile(user, profileFromForm) {
  const sb = getPainDiagnosisSupabase();
  if (!sb || !user) return;

  const metadata = user.user_metadata || {};
  const profile = profileFromForm || {};

  const studentRow = {
    auth_user_id: user.id,
    name: profile.name || metadata.name || user.email || "Student",
    email: user.email,
    register_number: profile.registerNumber || metadata.register_number || "",
    department: profile.department || metadata.department || "",
    year: profile.year || metadata.year || "",
    section: profile.section || metadata.section || ""
  };

  const { error } = await sb
    .from("students")
    .upsert(studentRow, { onConflict: "auth_user_id" });

  if (error) {
    console.error("Student profile save error:", error);
  }
}

async function signupUser() {
  const sb = getPainDiagnosisSupabase();

  if (!sb) {
    showAuthError("signupError", "Supabase is not connected. Add URL and anon key in supabase-config.js first.");
    return;
  }

  const signupError = document.getElementById("signupError");
  const name = (document.getElementById("signupName")?.value || "").trim();
  const email = (document.getElementById("signupUsername")?.value || "").trim();
  const password = document.getElementById("signupPassword").value;
  const confirm = document.getElementById("signupPasswordConfirm").value;
  const registerNumber = (document.getElementById("signupRegisterNumber")?.value || "").trim();
  const department = (document.getElementById("signupDepartment")?.value || "").trim();
  const year = (document.getElementById("signupYear")?.value || "").trim();
  const section = (document.getElementById("signupSection")?.value || "").trim();

  const showSignupError = (msg) => {
    signupError.textContent = msg;
    signupError.classList.add("show");
  };

  if (!name || !email || !password) {
    showSignupError("Please enter student name, email and password.");
    return;
  }

  if (!email.includes("@")) {
    showSignupError("Please enter a valid email address.");
    return;
  }

  if (password.length < 6) {
    showSignupError("Password must be at least 6 characters.");
    return;
  }

  if (password !== confirm) {
    showSignupError("Passwords do not match.");
    return;
  }

  const btn = document.querySelector("#signupFormWrap .login-btn");
  if (btn) btn.disabled = true;

  const { data, error } = await sb.auth.signUp({
    email,
    password,
    options: {
      data: {
        name,
        register_number: registerNumber,
        department,
        year,
        section
      }
    }
  });

  if (btn) btn.disabled = false;

  if (error) {
    showSignupError(error.message);
    return;
  }

  signupError.classList.remove("show");

  if (data.user && data.session) {
    await ensureStudentProfile(data.user, { name, registerNumber, department, year, section });
    sessionStorage.setItem("physioLoggedIn", "true");
    sessionStorage.setItem("physioCurrentUser", name || email);
    showApp();
    await syncSupabaseRecordsToLocal();
    showToast("✅ Student account created and connected to Supabase.");
  } else {
    showLogin();
    showAuthError("loginError", "Account created. Check email confirmation if Supabase asks, then login.");
  }
}

async function loginUser() {
  const sb = getPainDiagnosisSupabase();

  if (!sb) {
    showAuthError("loginError", "Supabase is not connected. Add URL and anon key in supabase-config.js first.");
    return;
  }

  const loginError = document.getElementById("loginError");
  const email = document.getElementById("loginUsername").value.trim();
  const password = document.getElementById("loginPassword").value;

  if (!email || !password) {
    showAuthError("loginError", "Enter email and password.");
    return;
  }

  const btn = document.querySelector("#loginFormWrap .login-btn");
  if (btn) btn.disabled = true;

  const { data, error } = await sb.auth.signInWithPassword({
    email,
    password
  });

  if (btn) btn.disabled = false;

  if (error) {
    loginError.textContent = error.message || "Invalid email or password";
    loginError.classList.add("show");
    return;
  }

  const user = data.user;
  await ensureStudentProfile(user);

  sessionStorage.setItem("physioLoggedIn", "true");
  sessionStorage.setItem("physioCurrentUser", user.user_metadata?.name || user.email);
  loginError.classList.remove("show");
  showApp();
  await syncSupabaseRecordsToLocal();
}

async function logoutUser() {
  const sb = getPainDiagnosisSupabase();
  if (sb) {
    await sb.auth.signOut();
  }

  sessionStorage.removeItem("physioLoggedIn");
  sessionStorage.removeItem("physioCurrentUser");

  document.getElementById("loginPage").classList.remove("hidden");
  document.getElementById("appHeader").classList.add("hidden");
  document.getElementById("stepNav").classList.add("hidden");
  document.getElementById("mainApp").classList.add("hidden");
  document.body.classList.add("assessment-sidebar-hidden");

  document.getElementById("loginUsername").value = "";
  document.getElementById("loginPassword").value = "";
  showLogin();
}

function mapSupabaseRowToLocalRecord(row) {
  return {
    id: row.id,
    patientId: row.patient_id || "",
    patientName: row.patient_name || "Unnamed Patient",
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    riskLevel: row.risk_level || "Not generated",
    data: row.record_data || {}
  };
}

async function syncSupabaseRecordsToLocal() {
  const sb = getPainDiagnosisSupabase();
  if (!sb) return false;

  const user = await getCurrentStudentUser();
  if (!user) return false;

  const { data, error } = await sb
    .from("student_patient_records")
    .select("*")
    .order("updated_at", { ascending: false });

  if (error) {
    console.error("Fetch records error:", error);
    showToast("Could not load Supabase records. Check table/RLS setup.", true);
    return false;
  }

  const records = (data || []).map(mapSupabaseRowToLocalRecord);
  saveAllPatients(records);
  updatePatientCountBadge();
  return true;
}

async function savePatientRecord() {
  generateAssessment(true);

  const data = collectAssessmentData();
  const patientName = data.personalInfo["Patient Name"] || "Unnamed Patient";
  const patientId = data.personalInfo["Patient ID"] || "";

  if (!patientName.trim()) {
    showToast("Please enter a Patient Name before saving.", true);
    goToStep(1);
    return;
  }

  const patients = getAllPatients();
  let existingIndex = -1;

  if (patientId) {
    existingIndex = patients.findIndex(p => p.patientId === patientId);
  }

  const localRecord = {
    id: existingIndex >= 0 ? patients[existingIndex].id : "local_" + Date.now() + "_" + Math.floor(Math.random() * 1000),
    patientId,
    patientName,
    createdAt: existingIndex >= 0 ? patients[existingIndex].createdAt : new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    riskLevel: data.result.riskLevel,
    data
  };

  if (existingIndex >= 0) {
    patients[existingIndex] = localRecord;
  } else {
    patients.unshift(localRecord);
  }

  saveAllPatients(patients);

  const sb = getPainDiagnosisSupabase();
  const user = await getCurrentStudentUser();

  if (!sb || !user) {
    showToast("✅ Patient record saved locally. Login with Supabase to save online.");
    updatePatientCountBadge();
    if (document.getElementById("patientsPanel")?.classList.contains("open")) renderPatientList();
    return;
  }

  const rowPayload = {
    student_auth_id: user.id,
    patient_id: patientId,
    patient_name: patientName,
    risk_level: data.result.riskLevel,
    record_data: data,
    updated_at: new Date().toISOString()
  };

  let result;

  if (isUuid(localRecord.id)) {
    result = await sb
      .from("student_patient_records")
      .update(rowPayload)
      .eq("id", localRecord.id)
      .select()
      .single();
  } else {
    result = await sb
      .from("student_patient_records")
      .insert(rowPayload)
      .select()
      .single();
  }

  if (result.error) {
    console.error("Supabase save error:", result.error);
    showToast("Saved locally, but Supabase save failed. Check SQL/RLS setup.", true);
    return;
  }

  const savedRecord = mapSupabaseRowToLocalRecord(result.data);
  const latestPatients = getAllPatients();
  const replaceIndex = latestPatients.findIndex(p => p.patientId === patientId || p.id === localRecord.id);

  if (replaceIndex >= 0) {
    latestPatients[replaceIndex] = savedRecord;
  } else {
    latestPatients.unshift(savedRecord);
  }

  saveAllPatients(latestPatients);
  updatePatientCountBadge();
  if (document.getElementById("patientsPanel")?.classList.contains("open")) renderPatientList();
  showToast("✅ Patient record saved to Supabase.");
}

async function deletePatientRecord(id) {
  const patients = getAllPatients();
  const record = patients.find(p => p.id === id);
  const name = record ? record.patientName : "this record";

  if (!confirm(`Delete patient record for "${name}"? This cannot be undone.`)) {
    return;
  }

  const sb = getPainDiagnosisSupabase();

  if (sb && isUuid(id)) {
    const { error } = await sb
      .from("student_patient_records")
      .delete()
      .eq("id", id);

    if (error) {
      console.error("Supabase delete error:", error);
      showToast("Could not delete from Supabase.", true);
      return;
    }
  }

  const filtered = patients.filter(p => p.id !== id);
  saveAllPatients(filtered);
  showToast("🗑 Patient record deleted.", true);
  updatePatientCountBadge();
  renderPatientList();
}

async function clearAllPatients() {
  const patients = getAllPatients();
  if (patients.length === 0) {
    showToast("There are no saved patients to clear.", true);
    return;
  }

  if (!confirm("Delete ALL saved patient records for this student? This cannot be undone.")) {
    return;
  }

  const sb = getPainDiagnosisSupabase();
  if (sb) {
    const { error } = await sb
      .from("student_patient_records")
      .delete()
      .not("id", "is", null);

    if (error) {
      console.error("Supabase clear error:", error);
      showToast("Could not clear Supabase records.", true);
      return;
    }
  }

  saveAllPatients([]);
  showToast("🗑 All patient records cleared.", true);
  updatePatientCountBadge();
  renderPatientList();
}

async function openPatientsPanel() {
  document.querySelectorAll(".step-page").forEach(page => page.classList.remove("active"));
  document.querySelector(".form-area").classList.add("hidden");
  document.querySelector(".sidebar").classList.add("hidden");
  document.getElementById("patientsPanel").classList.add("open");

  document.querySelectorAll(".step-btn").forEach(btn => btn.classList.remove("active"));
  const navBtn = document.querySelector(".patients-nav-btn");
  if (navBtn) navBtn.classList.add("active");

  await syncSupabaseRecordsToLocal();
  renderPatientList();

  window.scrollTo({ top: 0, behavior: "smooth" });
}

window.addEventListener("load", async function () {
  const sb = getPainDiagnosisSupabase();
  if (!sb) return;

  const { data } = await sb.auth.getSession();
  const session = data.session;

  if (session && session.user) {
    await ensureStudentProfile(session.user);
    sessionStorage.setItem("physioLoggedIn", "true");
    sessionStorage.setItem("physioCurrentUser", session.user.user_metadata?.name || session.user.email);
    showApp();
    await syncSupabaseRecordsToLocal();
  }
});


/* =========================================================
   FINAL BACKEND MERGE FIXES - SUPABASE PATIENT RECORDS
   Keeps Final4 UI/algorithm and adds the completed backend behavior:
   - load records from Supabase
   - Load/Edit updates the same row
   - delete removes the row from Supabase also
   - clear all removes only the logged-in student's records
========================================================= */

(function () {
  let currentEditingRecordId = null;

  function finalIsSupabaseUuid(value) {
    return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(value || ""));
  }

  function finalMapSupabaseRowToLocalRecord(row) {
    if (typeof mapSupabaseRowToLocalRecord === "function") {
      return mapSupabaseRowToLocalRecord(row);
    }
    return {
      id: row.id,
      patientId: row.patient_id || "",
      patientName: row.patient_name || "Unnamed Patient",
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      riskLevel: row.risk_level || "Not generated",
      data: row.record_data || {}
    };
  }

  async function finalLoadPatientRecordsFromSupabase() {
    const sb = typeof getPainDiagnosisSupabase === "function" ? getPainDiagnosisSupabase() : null;

    if (!sb) {
      showToast("Supabase is not connected. Check supabase-config.js", true);
      return false;
    }

    const user = typeof getCurrentStudentUser === "function" ? await getCurrentStudentUser() : null;

    if (!user) {
      showToast("Please login again to load saved records.", true);
      return false;
    }

    const { data, error } = await sb
      .from("student_patient_records")
      .select("*")
      .eq("student_auth_id", user.id)
      .order("updated_at", { ascending: false });

    if (error) {
      console.error("Supabase load error:", error);
      showToast("Could not load saved records from Supabase.", true);
      return false;
    }

    const records = (data || []).map(finalMapSupabaseRowToLocalRecord);
    saveAllPatients(records);
    updatePatientCountBadge();
    return true;
  }

  window.loadPatientRecordsFromSupabase = finalLoadPatientRecordsFromSupabase;
  window.syncSupabaseRecordsToLocal = finalLoadPatientRecordsFromSupabase;

  const originalLoadPatientRecord = window.loadPatientRecord;
  if (typeof originalLoadPatientRecord === "function") {
    window.loadPatientRecord = function (id) {
      currentEditingRecordId = id;
      return originalLoadPatientRecord(id);
    };
  }

  const originalStartNewPatient = window.startNewPatient;
  if (typeof originalStartNewPatient === "function") {
    window.startNewPatient = function () {
      currentEditingRecordId = null;
      return originalStartNewPatient();
    };
  }

  window.openPatientsPanel = async function () {
    document.querySelectorAll(".step-page").forEach(page => {
      page.classList.remove("active");
    });

    const formArea = document.querySelector(".form-area");
    const sidebar = document.querySelector(".sidebar");
    const patientsPanel = document.getElementById("patientsPanel");

    if (formArea) formArea.classList.add("hidden");
    if (sidebar) sidebar.classList.add("hidden");
    if (patientsPanel) patientsPanel.classList.add("open");

    document.querySelectorAll(".step-btn").forEach(btn => {
      btn.classList.remove("active");
    });

    const navBtn = document.querySelector(".patients-nav-btn");
    if (navBtn) navBtn.classList.add("active");

    const listContainer = document.getElementById("patientListContainer");
    if (listContainer) {
      listContainer.innerHTML = `<div class="empty-state">Loading saved records from Supabase...</div>`;
    }

    await finalLoadPatientRecordsFromSupabase();
    renderPatientList();

    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  window.savePatientRecord = async function () {
    generateAssessment(true);

    const data = collectAssessmentData();
    const patientName = data.personalInfo["Patient Name"] || "Unnamed Patient";
    const patientId = data.personalInfo["Patient ID"] || "";

    if (!patientName.trim()) {
      showToast("Please enter a Patient Name before saving.", true);
      goToStep(1);
      return;
    }

    const patients = getAllPatients();
    let existingIndex = -1;

    if (currentEditingRecordId) {
      existingIndex = patients.findIndex(p => p.id === currentEditingRecordId);
    }

    if (existingIndex < 0 && patientId) {
      existingIndex = patients.findIndex(p => p.patientId === patientId);
    }

    const localRecord = {
      id: currentEditingRecordId || (existingIndex >= 0 ? patients[existingIndex].id : "local_" + Date.now() + "_" + Math.floor(Math.random() * 1000)),
      patientId,
      patientName,
      createdAt: existingIndex >= 0 ? patients[existingIndex].createdAt : new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      riskLevel: data.result.riskLevel,
      data
    };

    if (existingIndex >= 0) {
      patients[existingIndex] = localRecord;
    } else {
      patients.unshift(localRecord);
    }

    saveAllPatients(patients);

    const sb = typeof getPainDiagnosisSupabase === "function" ? getPainDiagnosisSupabase() : null;
    const user = typeof getCurrentStudentUser === "function" ? await getCurrentStudentUser() : null;

    if (!sb || !user) {
      showToast("✅ Patient record saved locally. Login with Supabase to save online.");
      updatePatientCountBadge();
      if (document.getElementById("patientsPanel")?.classList.contains("open")) {
        renderPatientList();
      }
      return;
    }

    const rowPayload = {
      student_auth_id: user.id,
      patient_id: patientId,
      patient_name: patientName,
      risk_level: data.result.riskLevel,
      record_data: data,
      updated_at: new Date().toISOString()
    };

    let result;

    if (currentEditingRecordId && finalIsSupabaseUuid(currentEditingRecordId)) {
      result = await sb
        .from("student_patient_records")
        .update(rowPayload)
        .eq("id", currentEditingRecordId)
        .eq("student_auth_id", user.id)
        .select()
        .single();
    } else if (finalIsSupabaseUuid(localRecord.id)) {
      result = await sb
        .from("student_patient_records")
        .update(rowPayload)
        .eq("id", localRecord.id)
        .eq("student_auth_id", user.id)
        .select()
        .single();
    } else {
      result = await sb
        .from("student_patient_records")
        .insert(rowPayload)
        .select()
        .single();
    }

    if (result.error) {
      console.error("Supabase save error:", result.error);
      showToast("Saved locally, but Supabase save failed. Check SQL/RLS setup.", true);
      return;
    }

    const savedRecord = finalMapSupabaseRowToLocalRecord(result.data);
    currentEditingRecordId = savedRecord.id;

    const latestPatients = getAllPatients();
    let replaceIndex = latestPatients.findIndex(p => p.id === savedRecord.id);

    if (replaceIndex < 0 && patientId) {
      replaceIndex = latestPatients.findIndex(p => p.patientId === patientId);
    }

    if (replaceIndex < 0 && localRecord.id) {
      replaceIndex = latestPatients.findIndex(p => p.id === localRecord.id);
    }

    if (replaceIndex >= 0) {
      latestPatients[replaceIndex] = savedRecord;
    } else {
      latestPatients.unshift(savedRecord);
    }

    saveAllPatients(latestPatients);
    updatePatientCountBadge();

    if (document.getElementById("patientsPanel")?.classList.contains("open")) {
      renderPatientList();
    }

    showToast("✅ Patient record saved/updated in Supabase.");
  };

  window.deletePatientRecord = async function (id) {
    const patients = getAllPatients();
    const record = patients.find(p => p.id === id);
    const name = record ? record.patientName : "this record";

    if (!confirm(`Delete patient record for "${name}"? This cannot be undone.`)) {
      return;
    }

    const sb = typeof getPainDiagnosisSupabase === "function" ? getPainDiagnosisSupabase() : null;
    const user = typeof getCurrentStudentUser === "function" ? await getCurrentStudentUser() : null;

    if (sb && user) {
      let deleteQuery = sb
        .from("student_patient_records")
        .delete()
        .eq("student_auth_id", user.id);

      if (finalIsSupabaseUuid(id)) {
        deleteQuery = deleteQuery.eq("id", id);
      } else if (record && record.patientId) {
        deleteQuery = deleteQuery.eq("patient_id", record.patientId);
      } else if (record && record.patientName) {
        deleteQuery = deleteQuery.eq("patient_name", record.patientName);
      }

      const { error } = await deleteQuery;

      if (error) {
        console.error("Supabase delete error:", error);
        showToast("Could not delete from Supabase. Check console.", true);
        return;
      }
    }

    const filtered = patients.filter(p => p.id !== id);
    saveAllPatients(filtered);

    if (currentEditingRecordId === id) {
      currentEditingRecordId = null;
    }

    await finalLoadPatientRecordsFromSupabase();
    showToast("🗑 Patient record deleted from Supabase.");
    updatePatientCountBadge();
    renderPatientList();
  };

  window.clearAllPatients = async function () {
    const patients = getAllPatients();
    if (patients.length === 0) {
      showToast("There are no saved patients to clear.", true);
      return;
    }

    if (!confirm("Delete ALL saved patient records for this student? This cannot be undone.")) {
      return;
    }

    const sb = typeof getPainDiagnosisSupabase === "function" ? getPainDiagnosisSupabase() : null;
    const user = typeof getCurrentStudentUser === "function" ? await getCurrentStudentUser() : null;

    if (sb && user) {
      const { error } = await sb
        .from("student_patient_records")
        .delete()
        .eq("student_auth_id", user.id);

      if (error) {
        console.error("Supabase clear error:", error);
        showToast("Could not clear Supabase records.", true);
        return;
      }
    }

    currentEditingRecordId = null;
    saveAllPatients([]);
    showToast("🗑 All patient records cleared.", true);
    updatePatientCountBadge();
    renderPatientList();
  };
})();


/* =========================================================
   NO LOGIN MODE
   The app opens directly without student login/signup.
========================================================= */
function enableNoLoginMode() {
  const loginPage = document.getElementById("loginPage");
  const appHeader = document.getElementById("appHeader");
  const stepNav = document.getElementById("stepNav");
  const mainApp = document.getElementById("mainApp");
  const currentUserLabel = document.getElementById("currentUserLabel");

  if (loginPage) {
    loginPage.classList.add("hidden");
    loginPage.style.display = "none";
  }

  if (appHeader) appHeader.classList.remove("hidden");
  if (stepNav) stepNav.classList.remove("hidden");
  if (mainApp) mainApp.classList.remove("hidden");
  if (currentUserLabel) currentUserLabel.textContent = "";

  document.body.classList.add("assessment-sidebar-hidden");
  if (typeof setAssessmentSidebarIcon === "function") {
    setAssessmentSidebarIcon(true);
  }
}

window.addEventListener("load", enableNoLoginMode);

/* Logout is disabled in no-login mode. */
function logoutUser() {
  enableNoLoginMode();
}
