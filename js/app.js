/**
 * MCMEG - UFMG | X-Ray Mass Energy-Absorption Coefficients Database (μ_en/ρ)
 * Main Interactive Application Logic:
 *   - Plotly.js Log-Log Chart (Single Material, Overlay Comparison, and Ratio Plot)
 *   - Interactive Periodic Table & Material Selector
 *   - Log-Log Interpolation Calculator
 *   - Clean HTML & ASCII Data Tables (Energy & μ_en/ρ + Ratio)
 *   - Dark / Light Theme Support
 */

(function () {
  "use strict";

  const DB = window.MCMEG_DATABASE;
  const SUBKEV_SESSION_KEY = "mcmeg_subkev_unlocked_v1";

  let subKeVUnlocked = false;
  let subKeVUnlockedIds = [];

  // Application State
  const state = {
    darkMode: localStorage.getItem("mcmeg_theme") === "dark",
    mainTab: "explorer",          // 'explorer' | 'catalog' | 'methodology'
    category: "elemental",        // 'elemental' | 'tissues'
    selectorView: "list",         // 'list' | 'periodic' (for elemental media)
    selectedId: null,             // No material selected initially until user clicks one
    compareMode: false,           // Compare active material with another material
    compareCategory: "tissues",   // 'elemental' | 'tissues' (category for second material in comparison)
    compareTargetId: "water",     // Target material ID for comparison ('water', 'Au', etc.)
    comparePlotType: "overlay",   // 'overlay' (both curves) | 'ratio' ((μ_en/ρ)_A / (μ_en/ρ)_B)
    invertRatio: false,           // false: MatA / MatB, true: MatB / MatA
    energyUnit: "keV",            // 'eV' | 'keV' | 'MeV'
    logScaleX: true,              // Log X axis (default true)
    logScaleY: true,              // Log Y axis (default true)
    showMcmegRegion: false,       // Highlight 50 eV - 1000 eV MCMEG target window
    datasetSource: "combined",    // 'combined' | 'mcmeg' | 'nist'
    quantityMode: "muen",         // 'muen' | 'murho' | 'both'
    muRhoLibs: {
      nist: true,                 // NIST SRD 66 (<1 keV) + NIST SRD 126 (>=1 keV)
      eprdata14: false,           // EPICS2014 / ENDF/B-VII.1
      eprdata25: false            // ENDF/B-VIII.1
    },
    tableDataset: "auto",         // 'auto' | 'muen' | 'murho_nist' | 'murho_epr14' | 'murho_epr25'
    showAllTableRows: false,
    a11yFontScale: localStorage.getItem("mcmeg_a11y_font") || "100",
    a11yColorblind: localStorage.getItem("mcmeg_a11y_colorblind") === "1",
    a11yContrast: localStorage.getItem("mcmeg_a11y_contrast") === "1",
    tableView: "html",            // 'html' | 'ascii'
    searchQuery: "",              // Material search filter
    tableEnergyFilter: "",        // Table energy filter
    interpolatedPoint: null       // { energy_MeV, yVal, label, extraPoints? }
  };

  const muRhoCache = new Map();
  const muRhoInFlight = new Map();
  let muRhoStatusMessage = "";
  let muRhoStatusIsError = false;
  const TABLE_PREVIEW_LIMIT = 500;

  // Unit conversion factors from MeV
  const UNIT_FACTORS = {
    MeV: 1,
    keV: 1e3,
    eV: 1e6
  };

  const UNIT_LABELS = {
    MeV: "MeV",
    keV: "keV",
    eV: "eV"
  };

  function getThemeSvg(isDarkMode) {
    if (isDarkMode) {
      return `<svg class="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4" /><path d="M12 2v2" /><path d="M12 20v2" /><path d="m4.93 4.93 1.41 1.41" /><path d="m17.66 17.66 1.41 1.41" /><path d="M2 12h2" /><path d="M20 12h2" /><path d="m6.34 17.66-1.41 1.41" /><path d="m19.07 4.93-1.41 1.41" /></svg>`;
    }
    return `<svg class="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" /></svg>`;
  }

  function getLockSvg(unlocked, sizeClass = "w-3.5 h-3.5 sm:w-4 sm:h-4") {
    const pathD = unlocked
      ? "M7 11V7a5 5 0 0 1 9.9-1"
      : "M7 11V7a5 5 0 0 1 10 0v4";
    return `<svg class="${sizeClass} shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="11" width="18" height="11" rx="2" ry="2" /><path d="${pathD}" /></svg>`;
  }

  function applyTheme() {
    document.documentElement.classList.toggle("dark", state.darkMode);
    const iconEl = document.getElementById("theme-toggle-icon");
    const labelEl = document.getElementById("theme-toggle-label");
    const btnTheme = document.getElementById("btn-theme-toggle");
    const nextLabel = state.darkMode ? "Light Mode" : "Dark Mode";

    if (iconEl && labelEl) {
      iconEl.innerHTML = getThemeSvg(state.darkMode);
      labelEl.textContent = nextLabel;
    }
    if (btnTheme) {
      btnTheme.setAttribute("title", `Switch to ${nextLabel}`);
      btnTheme.setAttribute("aria-label", `Switch to ${nextLabel}`);
    }
    try {
      localStorage.setItem("mcmeg_theme", state.darkMode ? "dark" : "light");
    } catch (_) {}
  }

  function applyAccessibilitySettings() {
    const scale = ["90", "100", "112", "125"].includes(String(state.a11yFontScale))
      ? String(state.a11yFontScale)
      : "100";
    state.a11yFontScale = scale;
    document.documentElement.style.fontSize = `${scale}%`;
    document.documentElement.classList.toggle("a11y-colorblind", state.a11yColorblind);
    document.documentElement.classList.toggle("a11y-contrast", state.a11yContrast);

    const fontLabel = document.getElementById("a11y-font-label");
    if (fontLabel) fontLabel.textContent = `${scale}%`;

    document.querySelectorAll("[data-a11y-font]").forEach((btn) => {
      const isCurrent = btn.getAttribute("data-a11y-font") === scale;
      btn.className = isCurrent
        ? "py-1 text-[11px] font-mono-sci font-bold bg-slate-900 text-amber-400"
        : "py-1 text-[11px] font-mono-sci font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700";
    });

    const chkCb = document.getElementById("chk-a11y-colorblind");
    const chkHc = document.getElementById("chk-a11y-contrast");
    if (chkCb) chkCb.checked = state.a11yColorblind;
    if (chkHc) chkHc.checked = state.a11yContrast;

    try {
      localStorage.setItem("mcmeg_a11y_font", scale);
      localStorage.setItem("mcmeg_a11y_colorblind", state.a11yColorblind ? "1" : "0");
      localStorage.setItem("mcmeg_a11y_contrast", state.a11yContrast ? "1" : "0");
    } catch (_) {}
  }

  // Helper: Find material by ID across both categories
  function getMaterialById(id) {
    return (
      DB.elementalMedia.find((m) => m.id === id) ||
      DB.tissuesAndCompounds.find((m) => m.id === id)
    );
  }

  // Helper: Get primary active material with loaded data
  function getPrimaryActiveMaterial() {
    const currentMat = getMaterialById(state.selectedId);
    if (currentMat && currentMat.data && currentMat.data.length > 0) {
      return currentMat;
    }
    return state.category === "elemental"
      ? getMaterialById("Au")
      : getMaterialById("water");
  }

  // Helper: Get comparison target material (Material B) with loaded data
  function getCompareTargetMaterial() {
    const targetMat = getMaterialById(state.compareTargetId);
    if (targetMat && targetMat.data && targetMat.data.length > 0) {
      return targetMat;
    }
    const list =
      state.compareCategory === "elemental"
        ? DB.elementalMedia
        : DB.tissuesAndCompounds;
    const avail = list.find((m) => m.status === "available" || (m.data && m.data.length > 0));
    return avail || getMaterialById("water") || getMaterialById("Au");
  }

  function getShortMatLabel(mat) {
    if (!mat) return "";
    return mat.symbol || mat.shortName || mat.name;
  }

  function getFullMatLabel(mat) {
    if (!mat) return "";
    return mat.category === "elemental"
      ? `${mat.name} (Z = ${mat.z})`
      : mat.name;
  }

  function hasSubKeVData(mat) {
    return Boolean(mat && Array.isArray(mat.subKeVData) && mat.subKeVData.length > 0);
  }

  function getEffectiveDatasetSource(mat) {
    if (!hasSubKeVData(mat)) return "nist";
    return state.datasetSource || "combined";
  }

  function getMaterialRows(mat, modeOverride) {
    if (!mat) return [];
    const mode = modeOverride || getEffectiveDatasetSource(mat);
    const rows = [];
    if (mode === "mcmeg" && hasSubKeVData(mat)) {
      mat.subKeVData
        .filter((r) => r.energy_MeV <= 0.001000001)
        .forEach((r) => {
          rows.push({ energy_MeV: r.energy_MeV, muen_rho: r.muen_rho, source: "MCMEG" });
        });
      return rows;
    }
    const skipNist1keV = mode === "combined" && hasSubKeVData(mat);
    if (skipNist1keV) {
      mat.subKeVData
        .filter((r) => r.energy_MeV <= 0.001000001)
        .forEach((r) => {
          rows.push({ energy_MeV: r.energy_MeV, muen_rho: r.muen_rho, source: "MCMEG" });
        });
    }
    if (Array.isArray(mat.data)) {
      mat.data.forEach((r) => {
        if (skipNist1keV && r.energy_MeV <= 0.001000001) return;
        rows.push({
          energy_MeV: r.energy_MeV,
          muen_rho: r.muen_rho,
          source: r.energy_MeV < 0.000999 ? "MCMEG" : "NIST"
        });
      });
    }
    return rows;
  }

  // =========================================================================
  // Client-Side AES-256-GCM Sub-keV Reviewer Unlock (Session-Only in Tab)
  // =========================================================================
  function base64ToBytes(b64) {
    const binStr = atob(b64);
    const bytes = new Uint8Array(binStr.length);
    for (let i = 0; i < binStr.length; i++) {
      bytes[i] = binStr.charCodeAt(i);
    }
    return bytes;
  }

  async function decryptSubKeVPayload(passphrase) {
    const envelope = window.MCMEG_ENCRYPTED_SUBKEV;
    if (!envelope || !envelope.ciphertext || !envelope.salt || !envelope.iv) {
      throw new Error("Encrypted sub-keV payload is missing.");
    }
    if (!window.crypto || !window.crypto.subtle) {
      throw new Error(
        "Web Crypto API requires HTTPS (e.g., GitHub Pages) or localhost."
      );
    }

    const enc = new TextEncoder();
    const keyMaterial = await window.crypto.subtle.importKey(
      "raw",
      enc.encode(passphrase),
      "PBKDF2",
      false,
      ["deriveKey"]
    );

    const aesKey = await window.crypto.subtle.deriveKey(
      {
        name: "PBKDF2",
        salt: base64ToBytes(envelope.salt),
        iterations: envelope.iterations || 600000,
        hash: "SHA-256"
      },
      keyMaterial,
      { name: "AES-GCM", length: 256 },
      false,
      ["decrypt"]
    );

    const plainBuffer = await window.crypto.subtle.decrypt(
      {
        name: "AES-GCM",
        iv: base64ToBytes(envelope.iv)
      },
      aesKey,
      base64ToBytes(envelope.ciphertext)
    );

    const plainText = new TextDecoder().decode(plainBuffer);
    const parsed = JSON.parse(plainText);
    if (!parsed || !parsed.materials || typeof parsed.materials !== "object") {
      throw new Error("Decrypted payload format is invalid.");
    }
    return parsed;
  }

  function refreshAllAfterSubKeVStateChange() {
    updateSubKeVAccessUI();
    renderReferenceComparisonValues();
    renderCatalogTables();
    renderMaterialSelector();
    if (state.selectedId) {
      renderMaterialHeaderAndDetails();
      renderDatasetSourceBar();
      renderCompareSubbar();
      renderLogLogChart();
      renderDataTable();
    }
  }

  function applyUnlockedSubKeVData(payload, persistSession = true) {
    const mats = payload && payload.materials ? payload.materials : {};
    const unlockedIds = [];

    Object.keys(mats).forEach((id) => {
      const target = getMaterialById(id);
      const entry = mats[id];
      if (!target || !entry || !Array.isArray(entry.subKeVData)) return;

      target.subKeVData = entry.subKeVData;
      if (entry.monteCarloCode) target.monteCarloCode = entry.monteCarloCode;
      if (entry.dataSourceLabel) target.dataSourceLabel = entry.dataSourceLabel;
      if (entry.datasetVersion) target.datasetVersion = entry.datasetVersion;
      unlockedIds.push(id);
    });

    subKeVUnlocked = unlockedIds.length > 0;
    subKeVUnlockedIds = unlockedIds;

    if (persistSession && subKeVUnlocked) {
      try {
        sessionStorage.setItem(SUBKEV_SESSION_KEY, JSON.stringify(payload));
      } catch (_) {}
    }

    refreshAllAfterSubKeVStateChange();
  }

  function lockSubKeVSession() {
    try {
      sessionStorage.removeItem(SUBKEV_SESSION_KEY);
    } catch (_) {}

    const allMaterials = [
      ...(DB.elementalMedia || []),
      ...(DB.tissuesAndCompounds || [])
    ];
    allMaterials.forEach((mat) => {
      if (mat.subKeVData) {
        delete mat.subKeVData;
        delete mat.monteCarloCode;
        mat.dataSourceLabel = "NIST Reference (1 keV – 20 MeV)";
      }
    });

    subKeVUnlocked = false;
    subKeVUnlockedIds = [];
    if (state.datasetSource !== "combined") {
      state.datasetSource = "combined";
    }
    refreshAllAfterSubKeVStateChange();
  }

  function restoreSubKeVFromSession() {
    try {
      const cached = sessionStorage.getItem(SUBKEV_SESSION_KEY);
      if (!cached) {
        updateSubKeVAccessUI();
        return;
      }
      const parsed = JSON.parse(cached);
      if (parsed && parsed.materials) {
        applyUnlockedSubKeVData(parsed, false);
      } else {
        updateSubKeVAccessUI();
      }
    } catch (_) {
      updateSubKeVAccessUI();
    }
  }

  function renderReferenceComparisonValues() {
    document.querySelectorAll("[data-comp-sim]").forEach((simCell) => {
      const id = simCell.getAttribute("data-comp-sim");
      const nistCell = document.querySelector(`[data-comp-nist="${id}"]`);
      const diffCell = document.querySelector(`[data-comp-diff="${id}"]`);
      const mat = getMaterialById(id);

      if (!mat || !hasSubKeVData(mat)) {
        simCell.textContent = "";
        simCell.className = "py-2 px-2.5 sm:py-2.5 sm:px-4 text-center text-slate-500";
        if (diffCell) {
          diffCell.textContent = "";
          diffCell.className = "py-2 px-2.5 sm:py-2.5 sm:px-4 text-center text-slate-500";
        }
        return;
      }

      const pt1keV = mat.subKeVData.find(
        (r) => Math.abs(r.energy_MeV - 0.001) < 1e-6
      );
      if (!pt1keV) return;

      const simVal = Math.round(pt1keV.muen_rho);
      simCell.textContent = String(simVal);
      simCell.className =
        mat.category === "elemental"
          ? "py-2 px-2.5 sm:py-2.5 sm:px-4 text-center font-semibold text-amber-700 dark:text-amber-400"
          : "py-2 px-2.5 sm:py-2.5 sm:px-4 text-center font-semibold text-sky-700 dark:text-sky-400";

      if (diffCell && nistCell) {
        const nistVal = parseFloat(nistCell.textContent.trim());
        if (!isNaN(nistVal) && nistVal !== 0) {
          const relDiff = (Math.abs(pt1keV.muen_rho - nistVal) / nistVal) * 100;
          diffCell.textContent = `${relDiff.toFixed(2)}%`;
          diffCell.className =
            "py-2 px-2.5 sm:py-2.5 sm:px-4 text-center font-semibold text-emerald-700 dark:text-emerald-400";
        }
      }
    });
  }

  function updateSubKeVAccessUI() {
    const btn = document.getElementById("btn-subkev-access");
    const iconEl = document.getElementById("subkev-access-icon");
    const labelEl = document.getElementById("subkev-access-label");
    const placeholderCallout = document.getElementById("placeholder-subkev-callout");
    const form = document.getElementById("form-subkev-unlock");
    const unlockedPanel = document.getElementById("subkev-unlocked-panel");
    const unlockedInfo = document.getElementById("subkev-unlocked-info");
    const modalIcon = document.getElementById("modal-subkev-icon");

    if (btn && iconEl && labelEl) {
      if (subKeVUnlocked) {
        iconEl.innerHTML = getLockSvg(true);
        labelEl.textContent = `Sub-keV Unlocked (${subKeVUnlockedIds.length})`;
        btn.className =
          "px-2.5 py-1.5 sm:px-3 sm:py-2 bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 border border-emerald-400/50 hover:border-emerald-300 flex items-center gap-1.5 text-[11px] sm:text-xs font-semibold transition shadow-sm";
        btn.setAttribute("title", "Sub-keV datasets unlocked in this browser tab");
      } else {
        iconEl.innerHTML = getLockSvg(false);
        labelEl.textContent = "0.05–1 keV Access";
        btn.className =
          "px-2.5 py-1.5 sm:px-3 sm:py-2 bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-400/50 hover:border-amber-300 flex items-center gap-1.5 text-[11px] sm:text-xs font-semibold transition shadow-sm";
        btn.setAttribute("title", "Unlock pre-publication MCMEG sub-keV (0.05 – 1.0 keV) datasets");
      }
    }

    if (placeholderCallout) {
      placeholderCallout.classList.toggle("hidden", subKeVUnlocked);
    }
    if (form) {
      form.classList.toggle("hidden", subKeVUnlocked);
    }
    if (unlockedPanel) {
      unlockedPanel.classList.toggle("hidden", !subKeVUnlocked);
    }
    if (modalIcon) {
      modalIcon.innerHTML = getLockSvg(subKeVUnlocked, "w-4 h-4");
    }
    if (unlockedInfo && subKeVUnlocked) {
      const names = subKeVUnlockedIds
        .map((id) => {
          const m = getMaterialById(id);
          return m ? m.name : id;
        })
        .join(", ");
      unlockedInfo.textContent = `Active sub-keV datasets (${subKeVUnlockedIds.length}): ${names}.`;
    }
  }

  function openSubKeVModal() {
    const modal = document.getElementById("modal-subkev-unlock");
    const errEl = document.getElementById("subkev-unlock-error");
    const input = document.getElementById("input-subkev-key");
    if (!modal) return;
    if (errEl) {
      errEl.textContent = "";
      errEl.classList.add("hidden");
    }
    updateSubKeVAccessUI();
    modal.classList.remove("hidden");
    if (!subKeVUnlocked && input) {
      setTimeout(() => input.focus(), 50);
    }
  }

  function closeSubKeVModal() {
    const modal = document.getElementById("modal-subkev-unlock");
    const input = document.getElementById("input-subkev-key");
    if (modal) modal.classList.add("hidden");
    if (input) input.value = "";
  }

  function setupSubKeVAccess() {
    const btnHeader = document.getElementById("btn-subkev-access");
    const btnPlaceholder = document.getElementById("btn-placeholder-unlock");
    const btnClose = document.getElementById("btn-close-subkev-modal");
    const btnCancel = document.getElementById("btn-cancel-subkev-modal");
    const modal = document.getElementById("modal-subkev-unlock");
    const form = document.getElementById("form-subkev-unlock");
    const input = document.getElementById("input-subkev-key");
    const btnToggleVis = document.getElementById("btn-toggle-key-vis");
    const btnSubmit = document.getElementById("btn-submit-subkev-unlock");
    const errEl = document.getElementById("subkev-unlock-error");
    const btnLock = document.getElementById("btn-lock-subkev");

    if (btnHeader) btnHeader.addEventListener("click", openSubKeVModal);
    if (btnPlaceholder) btnPlaceholder.addEventListener("click", openSubKeVModal);
    if (btnClose) btnClose.addEventListener("click", closeSubKeVModal);
    if (btnCancel) btnCancel.addEventListener("click", closeSubKeVModal);

    if (modal) {
      modal.addEventListener("click", (e) => {
        if (e.target === modal) closeSubKeVModal();
      });
    }

    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && modal && !modal.classList.contains("hidden")) {
        closeSubKeVModal();
      }
    });

    if (btnToggleVis && input) {
      btnToggleVis.addEventListener("click", () => {
        const isPwd = input.type === "password";
        input.type = isPwd ? "text" : "password";
        btnToggleVis.textContent = isPwd ? "Hide" : "Show";
      });
    }

    if (form && input) {
      form.addEventListener("submit", async (e) => {
        e.preventDefault();
        const keyVal = input.value.trim();
        if (!keyVal) {
          if (errEl) {
            errEl.textContent = "Please enter the access passkey.";
            errEl.classList.remove("hidden");
          }
          return;
        }

        if (errEl) errEl.classList.add("hidden");
        if (btnSubmit) {
          btnSubmit.disabled = true;
          btnSubmit.textContent = "Decrypting...";
        }

        try {
          const decrypted = await decryptSubKeVPayload(keyVal);
          applyUnlockedSubKeVData(decrypted, true);
          closeSubKeVModal();
        } catch (err) {
          if (errEl) {
            errEl.textContent =
              err && err.message && err.message.includes("HTTPS")
                ? err.message
                : "Invalid passkey or decryption failed. Please verify the passkey and try again.";
            errEl.classList.remove("hidden");
          }
        } finally {
          if (btnSubmit) {
            btnSubmit.disabled = false;
            btnSubmit.textContent = "Unlock Datasets";
          }
        }
      });
    }

    if (btnLock) {
      btnLock.addEventListener("click", () => {
        lockSubKeVSession();
        closeSubKeVModal();
      });
    }
  }

  function wrapHeaderField(prefix, text, maxWidth = 74) {
    if (!text) return [];
    const indent = "# " + " ".repeat(Math.max(0, prefix.length - 2));
    const words = String(text).trim().split(/\s+/);
    const lines = [];
    let current = prefix;
    words.forEach((word) => {
      if (current === prefix || current === indent) {
        current += word;
      } else if (current.length + 1 + word.length <= maxWidth) {
        current += " " + word;
      } else {
        lines.push(current);
        current = indent + word;
      }
    });
    if (current.trim().length > 1) {
      lines.push(current);
    }
    return lines;
  }

  // Compute dataset provenance & version lines dynamically from energy range and per-material metadata
  function getDatasetProvenance(mat, modeOverride) {
    const meta = DB.metadata || {};
    const dbVer = meta.version || "1.0";
    const dbDate = meta.releaseDate || "Nov 2026";
    const dsVer = (mat && mat.datasetVersion) || dbVer;
    const mode = modeOverride || getEffectiveDatasetSource(mat);
    const rows = getMaterialRows(mat, mode);
    const hasSubKeV = mode !== "nist" && (hasSubKeVData(mat) || rows.some((r) => r.energy_MeV < 0.000999));
    const hasHighKeV = mode !== "mcmeg" && rows.some((r) => r.energy_MeV > 0.00105);

    let regime = "nist_only";
    if (hasSubKeV && hasHighKeV) {
      regime = "combined";
    } else if (hasSubKeV && !hasHighKeV) {
      regime = "mcmeg_only";
    }

    const articleFull = (mat && mat.articleRef) || meta.mcmegArticleRef || "";
    const articleShort = (mat && mat.articleShortRef) || meta.mcmegShortRef || "Araújo et al., 2026";
    const doi = (mat && mat.doi) || meta.mcmegDoi || "";
    const doiUrl = (mat && mat.doiUrl) || (doi ? `https://doi.org/${doi}` : meta.mcmegDoiUrl || "");
    const mcCode = hasSubKeV ? (mat && mat.monteCarloCode) || "" : "";

    const buildDoiBadgeHtml = (doiCode, url) =>
      doiCode
        ? `<a href="${url}" target="_blank" rel="noopener noreferrer" class="inline-flex items-center align-middle hover:opacity-90 transition" title="Zenodo DOI: ${doiCode}"><img src="https://zenodo.org/badge/DOI/${doiCode}.svg" alt="DOI" class="h-4 sm:h-[18px] w-auto inline-block" /></a>`
        : "";

    let sourceLabel = "NIST Reference (1 keV – 20 MeV)";
    let versionPillText = `Dataset v${dsVer} · NIST SRD 126 v1.4`;
    let versionPillHtml = versionPillText;
    if (regime === "mcmeg_only") {
      sourceLabel = "MCMEG (0.05 – 1.0 keV)";
      versionPillText = `Dataset v${dsVer} · ${articleShort}${doi ? ` · DOI: ${doi}` : ""}`;
      versionPillHtml = `<span>Dataset v${dsVer} · ${articleShort}</span>${buildDoiBadgeHtml(doi, doiUrl)}`;
    } else if (regime === "combined") {
      sourceLabel = "MCMEG (0.05–1 keV) + NIST Reference (>1 keV–20 MeV)";
      versionPillText = `Dataset v${dsVer} · ${articleShort}${doi ? ` · DOI: ${doi}` : ""}`;
      versionPillHtml = `<span>Dataset v${dsVer} · ${articleShort}</span>${buildDoiBadgeHtml(doi, doiUrl)}`;
    }

    const nistLines = [
      `# ${regime === "combined" ? "NIST Reference   " : "Reference        "}: Hubbell, J.H., Seltzer, S.M., 2004. Tables of x-ray mass`,
      `#                    attenuation coefficients and mass energy-absorption`,
      `#                    coefficients. URL: http://physics.nist.gov/xaamdi`,
      `#                    (version 1.4), National Institute of Standards and`,
      `#                    Technology (NIST), Gaithersburg, MD. Accessed: 2026-07-02.`
    ];

    const dbDoiUrl = meta.mcmegDoiUrl || (meta.mcmegDoi ? `https://doi.org/${meta.mcmegDoi}` : "");
    const headerLines = [
      `# Database Version : v${dbVer} (${dbDate})`,
      ...(dbDoiUrl && regime === "nist_only" ? [`# Database DOI     : ${dbDoiUrl}`] : [])
    ];

    if (regime === "nist_only") {
      headerLines.push(`# Dataset Version  : v${dsVer}`);
      headerLines.push(`# Source           : ${sourceLabel}`);
      headerLines.push(...nistLines);
    } else if (regime === "mcmeg_only") {
      headerLines.push(
        `# Dataset Version  : v${dsVer} (${articleShort}${doi ? ` / DOI: ${doi}` : ""})`
      );
      headerLines.push(`# Source           : MCMEG Low-Energy Simulation (0.05 keV – 1.0 keV)`);
      if (mcCode) headerLines.push(`# Monte Carlo Code : ${mcCode}`);
      if (articleFull) headerLines.push(...wrapHeaderField("# Dataset Citation : ", articleFull));
      if (doiUrl) headerLines.push(`# Dataset DOI      : ${doiUrl}`);
    } else {
      headerLines.push(
        `# Dataset Version  : v${dsVer} (${articleShort}${doi ? ` / DOI: ${doi}` : ""})`
      );
      headerLines.push(`# Sources          : MCMEG (0.05–1.0 keV) + NIST Reference (>1 keV–20 MeV)`);
      if (mcCode) headerLines.push(`# Monte Carlo Code : ${mcCode}`);
      if (articleFull) headerLines.push(...wrapHeaderField("# Dataset Citation : ", articleFull));
      if (doiUrl) headerLines.push(`# Dataset DOI      : ${doiUrl}`);
      headerLines.push(...nistLines);
    }

    return {
      dbVer,
      dbDate,
      dsVer,
      regime,
      hasSubKeV,
      hasHighKeV,
      mcCode,
      sourceLabel,
      versionPillText,
      versionPillHtml,
      articleFull,
      articleShort,
      doi,
      doiUrl,
      headerLines
    };
  }

  function buildCompareProvenanceLines(matA, matB) {
    const provA = getDatasetProvenance(matA);
    const provB = getDatasetProvenance(matB);
    const shortA = getShortMatLabel(matA);
    const shortB = getShortMatLabel(matB);
    const anySubKeV = provA.hasSubKeV || provB.hasSubKeV;
    const anyHighKeV = provA.hasHighKeV || provB.hasHighKeV || !anySubKeV;

    const lines = [
      `# Database Version : v${provA.dbVer} (${provA.dbDate})`,
      `# Dataset Versions : ${shortA} (v${provA.dsVer}) vs. ${shortB} (v${provB.dsVer})`
    ];

    if (anySubKeV && anyHighKeV) {
      lines.push(`# Sources          : MCMEG (0.05–1.0 keV) + NIST Reference (>1 keV–20 MeV)`);
    } else if (anySubKeV) {
      lines.push(`# Source           : MCMEG Low-Energy Simulation (0.05 keV – 1.0 keV)`);
    } else {
      lines.push(`# Source           : NIST Reference (1 keV – 20 MeV)`);
    }

    if (anySubKeV) {
      const mcmegProvs = [provA, provB].filter((p) => p.hasSubKeV);
      const seenArticles = new Set();
      mcmegProvs.forEach((p) => {
        const key = `${p.articleFull}|${p.doi}`;
        if (!seenArticles.has(key) && p.articleFull) {
          seenArticles.add(key);
          lines.push(
            ...wrapHeaderField(
              "# Dataset Citation : ",
              `${p.articleFull}${p.doiUrl ? ` ${p.doiUrl}` : p.doi ? ` (DOI: ${p.doi})` : ""}`
            )
          );
        }
      });
    }

    if (anyHighKeV) {
      lines.push(
        `# ${anySubKeV ? "NIST Reference   " : "Reference        "}: Hubbell, J.H., Seltzer, S.M., 2004. Tables of x-ray mass`,
        `#                    attenuation coefficients and mass energy-absorption`,
        `#                    coefficients. URL: http://physics.nist.gov/xaamdi`,
        `#                    (version 1.4), National Institute of Standards and`,
        `#                    Technology (NIST), Gaithersburg, MD. Accessed: 2026-07-02.`
      );
    }

    return lines;
  }

  // Helper: Format number in scientific notation like NIST (e.g. 4.639E+03)
  function formatSci(val, digits = 3) {
    if (val === null || val === undefined || isNaN(val)) return "—";
    const expStr = Number(val).toExponential(digits).toUpperCase();
    return expStr.replace(/E([+-])(\d)$/, "E$10$2");
  }

  function formatEnergy(energyMeV, unit) {
    const val = energyMeV * UNIT_FACTORS[unit];
    if (unit === "MeV") {
      return Number(val).toExponential(5).toUpperCase().replace(/E([+-])(\d)$/, "E$10$2");
    }
    if (unit === "keV") {
      return val >= 0.01 && val < 10000
        ? Number(val.toPrecision(6)).toString()
        : formatSci(val, 4);
    }
    return val >= 1 && val < 1e6
      ? Number(val.toPrecision(6)).toString()
      : formatSci(val, 4);
  }

  // Shared log-log interpolation helper for any { energy_MeV, [valueKey] } dataset
  function interpolateLogLog(rows, valueKey, targetMeV) {
    if (!rows || rows.length === 0) return null;
    const minE = rows[0].energy_MeV;
    const maxE = rows[rows.length - 1].energy_MeV;
    if (targetMeV < minE * 0.999999 || targetMeV > maxE * 1.000001) return null;

    // Check exact match (preferring the upper side of any edge if duplicated)
    for (let i = rows.length - 1; i >= 0; i--) {
      const val = rows[i][valueKey];
      if (val > 0 && Math.abs(rows[i].energy_MeV - targetMeV) / targetMeV < 1e-7) {
        return val;
      }
    }

    for (let i = 0; i < rows.length - 1; i++) {
      const e1 = rows[i].energy_MeV;
      const e2 = rows[i + 1].energy_MeV;
      const y1 = rows[i][valueKey];
      const y2 = rows[i + 1][valueKey];
      if (targetMeV >= e1 && targetMeV <= e2 && e2 > e1 && y1 > 0 && y2 > 0) {
        const logE = Math.log10(targetMeV);
        const logE1 = Math.log10(e1);
        const logE2 = Math.log10(e2);
        const t = (logE - logE1) / (logE2 - logE1);
        const logY1 = Math.log10(y1);
        const logY2 = Math.log10(y2);
        return Math.pow(10, logY1 + t * (logY2 - logY1));
      }
    }
    return null;
  }

  function interpolateMuenAtEnergy(matData, targetMeV) {
    return interpolateLogLog(matData, "muen_rho", targetMeV);
  }

  function interpolateMaterialAtEnergy(mat, targetMeV, modeOverride) {
    if (!mat) return null;
    const mode = modeOverride || getEffectiveDatasetSource(mat);
    const rows = getMaterialRows(mat, mode);
    return interpolateMuenAtEnergy(rows, targetMeV);
  }

  // Parse μ/ρ CSV across NIST SRD 66, NIST SRD 126, EPRDATA14, and EPRDATA25 schemas
  function parseMuRhoCsv(text, rawLibKey) {
    const lines = text
      .trim()
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length > 0 && !l.startsWith("#"));
    if (lines.length < 2) return [];

    const headers = lines[0].split(",").map((h) => h.trim().toLowerCase());
    const energyIdx = 0;
    const isKeV = headers[0].includes("kev");
    let valIdx = 1;
    if (rawLibKey === "nist66") {
      const totIdx = headers.findIndex((h) => h.includes("mu_rho_tot"));
      valIdx = totIdx >= 0 ? totIdx : headers.length - 1;
    } else if (headers.length > 2) {
      const muIdx = headers.findIndex((h) => h.includes("mu_rho"));
      valIdx = muIdx >= 0 ? muIdx : 1;
    }

    const sourceTag =
      rawLibKey === "nist66"
        ? "NIST SRD 66"
        : rawLibKey === "nist126"
        ? "NIST SRD 126"
        : rawLibKey === "eprdata14"
        ? "EPRDATA14"
        : "EPRDATA25";

    const parsed = [];
    for (let i = 1; i < lines.length; i++) {
      const cols = lines[i].split(",");
      if (cols.length <= valIdx) continue;
      const eRaw = parseFloat(cols[energyIdx]);
      const muVal = parseFloat(cols[valIdx]);
      if (!isNaN(eRaw) && !isNaN(muVal) && eRaw > 0 && muVal > 0) {
        parsed.push({
          energy_MeV: isKeV ? eRaw * 1e-3 : eRaw,
          mu_rho: muVal,
          source: sourceTag
        });
      }
    }
    return parsed;
  }

  async function fetchAndCacheMuRho(mat, rawLibKey) {
    if (!mat || !mat.muRhoPaths || !mat.muRhoPaths[rawLibKey]) return [];
    const cacheKey = `${mat.id}:${rawLibKey}`;
    if (muRhoCache.has(cacheKey)) {
      return muRhoCache.get(cacheKey);
    }
    if (muRhoInFlight.has(cacheKey)) {
      return muRhoInFlight.get(cacheKey);
    }
    if (window.location.protocol === "file:") {
      throw new Error("FILE_PROTOCOL");
    }

    const promise = fetch(encodeURI(mat.muRhoPaths[rawLibKey]))
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.text();
      })
      .then((text) => {
        const rows = parseMuRhoCsv(text, rawLibKey);
        muRhoCache.set(cacheKey, rows);
        return rows;
      })
      .finally(() => {
        muRhoInFlight.delete(cacheKey);
      });

    muRhoInFlight.set(cacheKey, promise);
    return promise;
  }

  function getActiveMuRhoLibKeys() {
    const keys = [];
    if (state.muRhoLibs.nist) keys.push("murho_nist");
    if (state.muRhoLibs.eprdata14) keys.push("murho_epr14");
    if (state.muRhoLibs.eprdata25) keys.push("murho_epr25");
    return keys;
  }

  function isMuRhoActiveInPlot() {
    return state.quantityMode === "murho" || state.quantityMode === "both";
  }

  function getMuRhoLibMeta(libKey) {
    const libs = (DB.metadata && DB.metadata.muRhoLibraries) || {};
    if (libKey === "murho_nist") {
      return {
        id: "murho_nist",
        shortLabel: "NIST SRD 66 + SRD 126",
        csvLabel: "NIST SRD 66 (<1 keV) + NIST SRD 126 (>=1 keV)",
        ver: "FFAST v2.1 / SRD126 v1.4",
        citation: [
          libs.nist66 ? libs.nist66.citation : "",
          libs.nist126 ? libs.nist126.citation : ""
        ]
          .filter(Boolean)
          .join(" | "),
        url: "https://physics.nist.gov/ffast & https://physics.nist.gov/xaamdi"
      };
    }
    if (libKey === "murho_epr14") {
      const m = libs.eprdata14 || {};
      return {
        id: "murho_epr14",
        shortLabel: "EPRDATA14",
        csvLabel: m.title || "EPRDATA14 Photoatomic Library (EPICS2014 / ENDF/B-VII.1)",
        ver: "EPICS2014 / ENDF/B-VII.1",
        citation: m.citation || "",
        url: m.url || "https://nucleardata.lanl.gov/ace/eprdata14/"
      };
    }
    const m = libs.eprdata25 || {};
    return {
      id: "murho_epr25",
      shortLabel: "EPRDATA25",
      csvLabel: m.title || "EPRDATA25 Photoatomic Library (ENDF/B-VIII.1)",
      ver: "ENDF/B-VIII.1",
      citation: m.citation || "",
      url: m.url || "https://nucleardata.lanl.gov/ace/eprdata25"
    };
  }

  function getCombinedNistMuRhoSegments(mat) {
    if (!mat) return { subRows: [], highRows: [], combinedRows: [] };
    const subAll = muRhoCache.get(`${mat.id}:nist66`) || [];
    const highAll = muRhoCache.get(`${mat.id}:nist126`) || [];
    const subRows = subAll.filter((r) => r.energy_MeV < 0.000999999);
    const highRows = highAll.filter((r) => r.energy_MeV >= 0.000999999);
    return {
      subRows,
      highRows,
      combinedRows: [...subRows, ...highRows]
    };
  }

  function getMuRhoRows(mat, libKey) {
    if (!mat) return [];
    if (libKey === "murho_nist") {
      return getCombinedNistMuRhoSegments(mat).combinedRows;
    }
    if (libKey === "murho_epr14") {
      return muRhoCache.get(`${mat.id}:eprdata14`) || [];
    }
    if (libKey === "murho_epr25") {
      return muRhoCache.get(`${mat.id}:eprdata25`) || [];
    }
    return [];
  }

  function getRawKeysForLib(libKey) {
    if (libKey === "murho_nist") return ["nist66", "nist126"];
    if (libKey === "murho_epr14") return ["eprdata14"];
    if (libKey === "murho_epr25") return ["eprdata25"];
    return [];
  }

  async function ensureMuRhoLoadedForMaterials(mats) {
    const validMats = (mats || []).filter((m) => m && m.muRhoPaths);
    if (validMats.length === 0) return false;

    const neededRawKeys = new Set();
    if (isMuRhoActiveInPlot()) {
      getActiveMuRhoLibKeys().forEach((lk) => {
        getRawKeysForLib(lk).forEach((rk) => neededRawKeys.add(rk));
      });
    }
    const tableDs = getEffectiveTableDataset();
    if (tableDs.startsWith("murho_")) {
      getRawKeysForLib(tableDs).forEach((rk) => neededRawKeys.add(rk));
    }

    const tasks = [];
    validMats.forEach((m) => {
      neededRawKeys.forEach((rk) => {
        if (!muRhoCache.has(`${m.id}:${rk}`)) {
          tasks.push(fetchAndCacheMuRho(m, rk));
        }
      });
    });

    if (tasks.length === 0) {
      muRhoStatusMessage = "";
      muRhoStatusIsError = false;
      updateMuRhoStatusBanner();
      return false;
    }

    muRhoStatusMessage = `Loading μ/ρ reference files (${tasks.length})...`;
    muRhoStatusIsError = false;
    updateMuRhoStatusBanner();

    try {
      await Promise.all(tasks);
      muRhoStatusMessage = "";
      muRhoStatusIsError = false;
      updateMuRhoStatusBanner();
      return true;
    } catch (err) {
      muRhoStatusIsError = true;
      muRhoStatusMessage =
        err && err.message === "FILE_PROTOCOL"
          ? "Local file:// blocks dynamic CSV fetch; run via HTTP server or GitHub Pages to load μ/ρ libraries."
          : "Some μ/ρ library files could not be loaded.";
      updateMuRhoStatusBanner();
      return false;
    }
  }

  function updateMuRhoStatusBanner() {
    const el = document.getElementById("murho-loading-status");
    if (!el) return;
    if (!muRhoStatusMessage) {
      el.textContent = "";
      el.classList.add("hidden");
      return;
    }
    el.textContent = muRhoStatusMessage;
    el.className = muRhoStatusIsError
      ? "text-[10px] sm:text-[11px] font-mono-sci text-rose-700 dark:text-rose-400"
      : "text-[10px] sm:text-[11px] font-mono-sci text-amber-700 dark:text-amber-300";
    el.classList.remove("hidden");
  }

  function getEffectiveTableDataset() {
    if (state.tableDataset && state.tableDataset !== "auto") {
      return state.tableDataset;
    }
    if (state.quantityMode === "murho") {
      const active = getActiveMuRhoLibKeys();
      return active[0] || "murho_nist";
    }
    return "muen";
  }

  function buildComparisonMuRhoDataset(libKey) {
    const matA = getPrimaryActiveMaterial();
    const matB = getCompareTargetMaterial();
    if (!matA || !matB) return [];
    const rowsA = getMuRhoRows(matA, libKey);
    const rowsB = getMuRhoRows(matB, libKey);
    if (rowsA.length === 0) return [];
    return rowsA.map((row) => {
      const valA = row.mu_rho;
      const valB = interpolateLogLog(rowsB, "mu_rho", row.energy_MeV);
      const ratio =
        valA && valB ? (state.invertRatio ? valB / valA : valA / valB) : null;
      return {
        energy_MeV: row.energy_MeV,
        source: row.source,
        val_A: valA,
        val_B: valB,
        ratio
      };
    });
  }

  // Compute comparison dataset (Primary Material A vs Target Material B) across Material A's energy grid
  function buildComparisonDataset() {
    const matA = getPrimaryActiveMaterial();
    const matB = getCompareTargetMaterial();
    if (!matA || !matB) return [];

    return getMaterialRows(matA).map((row) => {
      const eMeV = row.energy_MeV;
      const muenA = row.muen_rho;
      const muenB = interpolateMaterialAtEnergy(matB, eMeV);
      const ratio =
        muenB && muenA
          ? state.invertRatio
            ? muenB / muenA
            : muenA / muenB
          : null;
      return {
        energy_MeV: eMeV,
        source: row.source,
        muen_A: muenA,
        muen_B: muenB,
        ratio: ratio
      };
    });
  }

  // Try loading CSV dynamically if served via HTTP/GitHub Pages
  async function tryLoadCsvForMaterial(material) {
    if (!material || !material.csvPath || (material.data && material.data.length > 0)) {
      return;
    }
    if (window.location.protocol === "file:") {
      return;
    }
    try {
      const response = await fetch(material.csvPath);
      if (!response.ok) return;
      const text = await response.text();
      const lines = text
        .trim()
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter((l) => l.length > 0 && !l.startsWith("#"));
      if (lines.length < 2) return;
      const parsed = [];
      for (let i = 1; i < lines.length; i++) {
        const cols = lines[i].split(",");
        if (cols.length >= 4) {
          const edge = cols[0].trim();
          const energy_MeV = parseFloat(cols[1]);
          const mu_rho = cols[2].trim() !== "" ? parseFloat(cols[2]) : null;
          const muen_rho = parseFloat(cols[3]);
          if (!isNaN(energy_MeV) && !isNaN(muen_rho)) {
            parsed.push({ edge, energy_MeV, mu_rho, muen_rho });
          }
        } else if (cols.length === 2) {
          const energy_MeV = parseFloat(cols[0]);
          const muen_rho = parseFloat(cols[1]);
          if (!isNaN(energy_MeV) && !isNaN(muen_rho)) {
            parsed.push({ edge: "", energy_MeV, mu_rho: null, muen_rho });
          }
        }
      }
      if (parsed.length > 0) {
        material.data = parsed;
        material.status = "available";
      }
    } catch (_) {}
  }

  // Render Sidebar Material List or Periodic Table
  function renderMaterialSelector() {
    const listContainer = document.getElementById("material-list-container");
    const ptContainer = document.getElementById("periodic-table-container");
    const viewToggleWrap = document.getElementById("elemental-view-toggle");

    const btnElem = document.getElementById("cat-btn-elemental");
    const btnTiss = document.getElementById("cat-btn-tissues");
    const countElem = document.getElementById("cat-count-elemental");
    const countTiss = document.getElementById("cat-count-tissues");

    const activeBadgeCls =
      "text-[10px] px-1.5 py-0.2 rounded-full bg-slate-900/35 text-white font-mono-sci font-bold";
    const inactiveBadgeCls =
      "text-[10px] px-1.5 py-0.2 rounded-full bg-slate-200 text-slate-800 dark:bg-slate-700 dark:text-slate-100 font-mono-sci font-semibold";

    if (state.category === "elemental") {
      btnElem.className =
        "flex-1 py-1.5 px-2 rounded-lg font-semibold text-[11px] sm:text-xs transition-all flex items-center justify-center gap-1.5 bg-rose-700 text-white shadow-sm";
      btnTiss.className =
        "flex-1 py-1.5 px-2 rounded-lg font-semibold text-[11px] sm:text-xs transition-all flex items-center justify-center gap-1.5 text-slate-600 hover:text-slate-900 hover:bg-slate-100";
      if (countElem) countElem.className = activeBadgeCls;
      if (countTiss) countTiss.className = inactiveBadgeCls;
      viewToggleWrap.classList.remove("hidden");
    } else {
      btnTiss.className =
        "flex-1 py-1.5 px-2 rounded-lg font-semibold text-[11px] sm:text-xs transition-all flex items-center justify-center gap-1.5 bg-sky-600 text-white shadow-sm";
      btnElem.className =
        "flex-1 py-1.5 px-2 rounded-lg font-semibold text-[11px] sm:text-xs transition-all flex items-center justify-center gap-1.5 text-slate-600 hover:text-slate-900 hover:bg-slate-100";
      if (countTiss) countTiss.className = activeBadgeCls;
      if (countElem) countElem.className = inactiveBadgeCls;
      viewToggleWrap.classList.add("hidden");
    }

    if (state.category === "elemental" && state.selectorView === "periodic") {
      listContainer.classList.add("hidden");
      ptContainer.classList.remove("hidden");
      renderPeriodicTable(ptContainer);
      return;
    } else {
      listContainer.classList.remove("hidden");
      ptContainer.classList.add("hidden");
    }

    const items =
      state.category === "elemental" ? DB.elementalMedia : DB.tissuesAndCompounds;
    const query = state.searchQuery.trim().toLowerCase();

    const filtered = items.filter((item) => {
      if (!query) return true;
      const matchName = item.name.toLowerCase().includes(query);
      const matchSym = item.symbol && item.symbol.toLowerCase().includes(query);
      const matchZ = item.z && String(item.z).includes(query);
      const matchComp = item.composition && item.composition.toLowerCase().includes(query);
      return matchName || matchSym || matchZ || matchComp;
    });

    if (filtered.length === 0) {
      listContainer.innerHTML = `
        <div class="text-center py-8 px-4 text-slate-400 text-sm">
          No material matching "${state.searchQuery}".
        </div>
      `;
      return;
    }

    const renderMaterialStatusBadge = (item) => {
      if (hasSubKeVData(item)) {
        return `<span class="hidden xl:inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[9.5px] font-semibold bg-amber-100 text-amber-900 border border-amber-300 dark:bg-amber-950/60 dark:text-amber-200 dark:border-amber-700/60">
                  <span class="w-1.5 h-1.5 rounded-full bg-amber-500 shrink-0"></span> ★ MCMEG + Refs (μₑₙ/ρ · μ/ρ)
                </span>
                <span class="xl:hidden inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[8.5px] leading-tight font-semibold bg-amber-100 text-amber-900 border border-amber-300 dark:bg-amber-950/60 dark:text-amber-200 dark:border-amber-700/60">
                  <span class="flex flex-col items-center">
                    <span>★ MCMEG</span>
                    <span class="font-mono-sci font-normal text-[7.5px] opacity-90">+ μ/ρ Refs</span>
                  </span>
                </span>`;
      }
      if (item.status === "available") {
        return `<span class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[9px] sm:text-[9.5px] font-semibold bg-emerald-100 text-emerald-800 border border-emerald-300 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-700/50">
                  <span class="w-1.5 h-1.5 rounded-full bg-emerald-500"></span> μₑₙ/ρ · μ/ρ
                </span>`;
      }
      return `<span class="inline-flex items-center px-1.5 py-0.5 rounded-full text-[9px] font-medium bg-slate-100 text-slate-500">
                0.05–1 keV Soon
              </span>`;
    };

    listContainer.innerHTML = filtered
      .map((item) => {
        const isSelected = item.id === state.selectedId;
        const isAvailable = item.status === "available";
        const activeClass = isSelected
          ? state.category === "elemental"
            ? "active-elemental"
            : "active-tissue"
          : "bg-white hover:bg-slate-50";

        if (state.category === "elemental") {
          return `
            <button
              type="button"
              data-material-id="${item.id}"
              class="material-item w-full text-left p-2 rounded-lg flex items-center justify-between gap-2 ${activeClass}"
            >
              <div class="flex items-center gap-2 min-w-0">
                <div class="w-8 h-8 rounded-md flex flex-col items-center justify-center shrink-0 font-mono-sci ${
                  isAvailable
                    ? "bg-rose-700 text-white font-bold shadow-sm"
                    : "bg-slate-100 text-slate-600 font-semibold"
                }">
                  <span class="text-[8px] leading-none opacity-80">Z=${item.z}</span>
                  <span class="text-xs leading-tight">${item.symbol}</span>
                </div>
                <div class="min-w-0">
                  <div class="font-semibold text-slate-900 text-xs truncate flex items-center gap-1">
                    ${item.name}
                  </div>
                  <div class="text-[10px] text-slate-500 font-mono-sci">
                    ρ = ${item.density} g/cm³
                  </div>
                </div>
              </div>
              <div class="shrink-0">
                ${renderMaterialStatusBadge(item)}
              </div>
            </button>
          `;
        } else {
          return `
            <button
              type="button"
              data-material-id="${item.id}"
              class="material-item w-full text-left p-2 rounded-lg flex items-center justify-between gap-2 ${activeClass}"
            >
              <div class="min-w-0 pr-1">
                <div class="font-semibold text-slate-900 text-xs truncate">
                  ${item.shortName || item.name}
                </div>
                <div class="text-[10px] text-slate-500 font-mono-sci truncate">
                  ρ = ${item.density.toFixed(3)} g/cm³ · ${item.source}
                </div>
              </div>
              <div class="shrink-0">
                ${renderMaterialStatusBadge(item)}
              </div>
            </button>
          `;
        }
      })
      .join("");

    listContainer.querySelectorAll("[data-material-id]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const id = btn.getAttribute("data-material-id");
        selectMaterial(id);
      });
    });
  }

  // Render Compact Interactive Periodic Table highlighting the 15 Nanoparticle Elements
  function renderPeriodicTable(container) {
    const mcmegMap = {};
    DB.elementalMedia.forEach((m) => {
      mcmegMap[m.z] = m;
    });

    const ptElements = [
      { z: 1, sym: "H", r: 1, c: 1 }, { z: 2, sym: "He", r: 1, c: 18 },
      { z: 3, sym: "Li", r: 2, c: 1 }, { z: 4, sym: "Be", r: 2, c: 2 },
      { z: 5, sym: "B", r: 2, c: 13 }, { z: 6, sym: "C", r: 2, c: 14 },
      { z: 7, sym: "N", r: 2, c: 15 }, { z: 8, sym: "O", r: 2, c: 16 },
      { z: 9, sym: "F", r: 2, c: 17 }, { z: 10, sym: "Ne", r: 2, c: 18 },
      { z: 11, sym: "Na", r: 3, c: 1 }, { z: 12, sym: "Mg", r: 3, c: 2 },
      { z: 13, sym: "Al", r: 3, c: 13 }, { z: 14, sym: "Si", r: 3, c: 14 },
      { z: 15, sym: "P", r: 3, c: 15 }, { z: 16, sym: "S", r: 3, c: 16 },
      { z: 17, sym: "Cl", r: 3, c: 17 }, { z: 18, sym: "Ar", r: 3, c: 18 },
      { z: 19, sym: "K", r: 4, c: 1 }, { z: 20, sym: "Ca", r: 4, c: 2 },
      { z: 21, sym: "Sc", r: 4, c: 3 }, { z: 22, sym: "Ti", r: 4, c: 4 },
      { z: 23, sym: "V", r: 4, c: 5 }, { z: 24, sym: "Cr", r: 4, c: 6 },
      { z: 25, sym: "Mn", r: 4, c: 7 }, { z: 26, sym: "Fe", r: 4, c: 8 },
      { z: 27, sym: "Co", r: 4, c: 9 }, { z: 28, sym: "Ni", r: 4, c: 10 },
      { z: 29, sym: "Cu", r: 4, c: 11 }, { z: 30, sym: "Zn", r: 4, c: 12 },
      { z: 31, sym: "Ga", r: 4, c: 13 }, { z: 32, sym: "Ge", r: 4, c: 14 },
      { z: 33, sym: "As", r: 4, c: 15 }, { z: 34, sym: "Se", r: 4, c: 16 },
      { z: 35, sym: "Br", r: 4, c: 17 }, { z: 36, sym: "Kr", r: 4, c: 18 },
      { z: 37, sym: "Rb", r: 5, c: 1 }, { z: 38, sym: "Sr", r: 5, c: 2 },
      { z: 39, sym: "Y", r: 5, c: 3 }, { z: 40, sym: "Zr", r: 5, c: 4 },
      { z: 41, sym: "Nb", r: 5, c: 5 }, { z: 42, sym: "Mo", r: 5, c: 6 },
      { z: 43, sym: "Tc", r: 5, c: 7 }, { z: 44, sym: "Ru", r: 5, c: 8 },
      { z: 45, sym: "Rh", r: 5, c: 9 }, { z: 46, sym: "Pd", r: 5, c: 10 },
      { z: 47, sym: "Ag", r: 5, c: 11 }, { z: 48, sym: "Cd", r: 5, c: 12 },
      { z: 49, sym: "In", r: 5, c: 13 }, { z: 50, sym: "Sn", r: 5, c: 14 },
      { z: 51, sym: "Sb", r: 5, c: 15 }, { z: 52, sym: "Te", r: 5, c: 16 },
      { z: 53, sym: "I", r: 5, c: 17 }, { z: 54, sym: "Xe", r: 5, c: 18 },
      { z: 55, sym: "Cs", r: 6, c: 1 }, { z: 56, sym: "Ba", r: 6, c: 2 },
      { z: 64, sym: "Gd*", r: 6, c: 3, actualZ: 64 },
      { z: 72, sym: "Hf", r: 6, c: 4 }, { z: 73, sym: "Ta", r: 6, c: 5 },
      { z: 74, sym: "W", r: 6, c: 6 }, { z: 75, sym: "Re", r: 6, c: 7 },
      { z: 76, sym: "Os", r: 6, c: 8 }, { z: 77, sym: "Ir", r: 6, c: 9 },
      { z: 78, sym: "Pt", r: 6, c: 10 }, { z: 79, sym: "Au", r: 6, c: 11 },
      { z: 80, sym: "Hg", r: 6, c: 12 }, { z: 81, sym: "Tl", r: 6, c: 13 },
      { z: 82, sym: "Pb", r: 6, c: 14 }, { z: 83, sym: "Bi", r: 6, c: 15 },
      { z: 84, sym: "Po", r: 6, c: 16 }, { z: 85, sym: "At", r: 6, c: 17 },
      { z: 86, sym: "Rn", r: 6, c: 18 }
    ];

    const posMap = {};
    ptElements.forEach((el) => {
      posMap[`${el.r}-${el.c}`] = el;
    });

    let cellsHtml = "";
    for (let r = 1; r <= 6; r++) {
      for (let c = 1; c <= 18; c++) {
        const el = posMap[`${r}-${c}`];
        if (!el) {
          cellsHtml += `<div class="pt-cell opacity-0 pointer-events-none"></div>`;
          continue;
        }
        const mcmegItem = mcmegMap[el.z];
        if (mcmegItem) {
          const isAvail = mcmegItem.status === "available";
          const hasSub = hasSubKeVData(mcmegItem);
          const isSelected = mcmegItem.id === state.selectedId;
          const cellClass = hasSub
            ? "pt-cell-mcmeg-subkev"
            : isAvail
            ? "pt-cell-mcmeg-available"
            : "pt-cell-mcmeg-upcoming";
          const selClass = isSelected ? "pt-cell-selected" : "";
          cellsHtml += `
            <button
              type="button"
              data-pt-id="${mcmegItem.id}"
              title="${mcmegItem.name} (Z=${mcmegItem.z}, ρ=${mcmegItem.density} g/cm³)${hasSub ? " — MCMEG 0.05–1 keV + NIST" : ""}"
              class="pt-cell ${cellClass} ${selClass}"
            >
              <span class="text-[7px] leading-none opacity-75 font-mono-sci">${el.z}</span>
              <span class="text-[9px] xl:text-[10px] font-bold leading-tight">${mcmegItem.symbol}</span>
            </button>
          `;
        } else {
          cellsHtml += `
            <div class="pt-cell pt-cell-inactive" title="Z=${el.z}">
              <span class="text-[6.5px] leading-none">${el.z}</span>
              <span class="text-[8px] leading-tight">${el.sym}</span>
            </div>
          `;
        }
      }
    }

    container.innerHTML = `
      <div class="bg-slate-50 p-3 rounded-xl border border-slate-200">
        <div class="flex flex-wrap items-center justify-between gap-2 mb-2.5 text-xs">
          <span class="font-semibold text-slate-700">Elemental Media</span>
          <div class="flex flex-wrap items-center gap-3">
            <span class="inline-flex items-center gap-1 text-[11px] ${
              state.a11yColorblind
                ? "text-orange-900 dark:text-orange-300"
                : "text-amber-800 dark:text-amber-300"
            } font-medium">
              <span class="w-2.5 h-2.5 rounded-sm ${
                state.a11yColorblind
                  ? "bg-orange-200 border border-[#e69f00]"
                  : "bg-amber-300 border border-amber-600"
              } inline-block"></span> MCMEG (0.05–1 keV) + NIST
            </span>
            <span class="inline-flex items-center gap-1 text-[11px] ${
              state.a11yColorblind
                ? "text-blue-900 dark:text-sky-300"
                : "text-rose-900 dark:text-rose-300"
            } font-medium">
              <span class="w-2.5 h-2.5 rounded-sm ${
                state.a11yColorblind
                  ? "bg-blue-200 border border-[#0072b2]"
                  : "bg-rose-200 border border-rose-600"
              } inline-block"></span> NIST Only (≥1 keV)
            </span>
          </div>
        </div>
        <div class="periodic-scroll-wrap">
          <div class="periodic-grid">
            ${cellsHtml}
          </div>
        </div>
        <p class="text-[11px] text-slate-500 mt-2">
          *Note: <strong>Gd (Z=64)</strong> is placed in the Lanthanide slot (row 6, col 3) for compact visualization. Click any highlighted element to inspect.
        </p>
      </div>
    `;

    container.querySelectorAll("[data-pt-id]").forEach((btn) => {
      btn.addEventListener("click", () => {
        selectMaterial(btn.getAttribute("data-pt-id"));
      });
    });
  }

  // Select a material and update UI
  async function selectMaterial(id) {
    state.selectedId = id;
    state.interpolatedPoint = null;

    const emptyPlaceholder = document.getElementById("empty-selection-placeholder");
    const activeContent = document.getElementById("active-material-content");
    const dataCards = document.getElementById("active-material-data-cards");

    if (!id) {
      if (emptyPlaceholder) emptyPlaceholder.classList.remove("hidden");
      if (activeContent) activeContent.classList.add("hidden");
      renderMaterialSelector();
      return;
    }

    if (emptyPlaceholder) emptyPlaceholder.classList.add("hidden");
    if (activeContent) activeContent.classList.remove("hidden");

    const mat = getMaterialById(id);
    if (mat) {
      await tryLoadCsvForMaterial(mat);
    }

    const hasData = mat && mat.status === "available" && mat.data && mat.data.length > 0;
    if (dataCards) {
      if (hasData) {
        dataCards.classList.remove("hidden");
      } else {
        dataCards.classList.add("hidden");
      }
    }

    // Keep default comparison target distinct when switching primary material
    const primaryMat = getPrimaryActiveMaterial();
    if (primaryMat && state.compareTargetId === primaryMat.id) {
      if (primaryMat.category === "elemental") {
        state.compareCategory = "tissues";
        state.compareTargetId = "water";
      } else {
        state.compareCategory = "elemental";
        state.compareTargetId = "Au";
      }
    }

    renderMaterialSelector();
    renderMaterialHeaderAndDetails();
    if (hasData) {
      renderQuantityControlsBar();
      renderDatasetSourceBar();
      renderCompareSubbar();
      renderLogLogChart();
      renderDataTable();
      const matsToLoad = [primaryMat];
      if (state.compareMode && state.compareTargetId) {
        const cmpMat = getMaterialById(state.compareTargetId);
        if (cmpMat) matsToLoad.push(cmpMat);
      }
      ensureMuRhoLoadedForMaterials(matsToLoad).then((loaded) => {
        if (loaded) {
          renderCompareSubbar();
          renderLogLogChart();
          renderDataTable();
        }
      });
    }
    clearInterpolationResult();
  }

  function renderQuantityControlsBar() {
    document.querySelectorAll("[data-qty-btn]").forEach((b) => {
      const isCurrent = b.getAttribute("data-qty-btn") === state.quantityMode;
      b.className = isCurrent
        ? "flex-1 sm:flex-initial text-center px-2 py-1 sm:px-2.5 sm:py-1 rounded text-[10px] sm:text-xs whitespace-nowrap font-mono-sci font-bold bg-slate-900 text-amber-400 shadow-sm"
        : "flex-1 sm:flex-initial text-center px-2 py-1 sm:px-2.5 sm:py-1 rounded text-[10px] sm:text-xs whitespace-nowrap font-mono-sci font-medium text-slate-600 hover:bg-slate-200";
    });

    const libsWrap = document.getElementById("murho-libraries-wrap");
    if (libsWrap) {
      const showLibs = isMuRhoActiveInPlot();
      libsWrap.classList.toggle("hidden", !showLibs);
      libsWrap.classList.toggle("flex", showLibs);
    }

    const chkNist = document.getElementById("chk-murho-nist");
    const chkEpr14 = document.getElementById("chk-murho-epr14");
    const chkEpr25 = document.getElementById("chk-murho-epr25");
    if (chkNist) chkNist.checked = Boolean(state.muRhoLibs.nist);
    if (chkEpr14) chkEpr14.checked = Boolean(state.muRhoLibs.eprdata14);
    if (chkEpr25) chkEpr25.checked = Boolean(state.muRhoLibs.eprdata25);

    const cmpNote = document.getElementById("compare-note-text");
    if (cmpNote) {
      if (state.quantityMode === "murho") {
        cmpNote.innerHTML =
          "Comparison currently displays total mass attenuation coefficient (<strong>μ/ρ</strong>) from selected external reference libraries (not MCMEG simulations).";
      } else if (state.quantityMode === "both") {
        cmpNote.innerHTML =
          "Comparing both mass energy-absorption (<strong>μ<sub>en</sub>/ρ</strong>) and selected external reference total mass attenuation (<strong>μ/ρ</strong>) curves on the shared axis.";
      } else {
        cmpNote.innerHTML =
          "This ratio and comparison account exclusively for the mass energy-absorption coefficient (<strong>μ<sub>en</sub>/ρ</strong>), and do not consider the total mass attenuation coefficient (μ/ρ).";
      }
    }

    const tableSel = document.getElementById("select-table-dataset");
    if (tableSel) {
      const eff = getEffectiveTableDataset();
      if (tableSel.value !== eff) tableSel.value = eff;
    }
  }

  // Update Dataset View Bar (MCMEG + NIST / MCMEG only / NIST only)
  function renderDatasetSourceBar() {
    const bar = document.getElementById("dataset-source-bar");
    const hint = document.getElementById("dataset-source-hint");
    if (!bar) return;

    const matA = getPrimaryActiveMaterial();
    const matB = state.compareMode ? getCompareTargetMaterial() : null;
    const showBar =
      state.quantityMode !== "murho" &&
      (hasSubKeVData(matA) || (state.compareMode && hasSubKeVData(matB)));

    if (!showBar) {
      bar.classList.add("hidden");
      bar.classList.remove("flex");
      return;
    }

    bar.classList.remove("hidden");
    bar.classList.add("flex");

    document.querySelectorAll("[data-source-btn]").forEach((b) => {
      const isCurrent = b.getAttribute("data-source-btn") === state.datasetSource;
      b.className = isCurrent
        ? "flex-1 sm:flex-initial text-center px-1.5 py-1 sm:px-2.5 sm:py-1 rounded text-[9.5px] sm:text-xs whitespace-nowrap font-mono-sci font-bold bg-slate-900 text-amber-400 shadow-sm"
        : "flex-1 sm:flex-initial text-center px-1.5 py-1 sm:px-2.5 sm:py-1 rounded text-[9.5px] sm:text-xs whitespace-nowrap font-mono-sci font-medium text-slate-600 hover:bg-slate-200";
    });

    if (hint) {
      if (state.datasetSource === "mcmeg") {
        hint.textContent = "Showing MCMEG sub-keV simulation only (0.05 – 1.0 keV, including 1 keV).";
      } else if (state.datasetSource === "nist") {
        hint.textContent = "Showing NIST SRD 126 reference data only (1 keV – 20 MeV).";
      } else {
        hint.textContent = "Combined view uses MCMEG (0.05–1 keV) + NIST (> 1 keV) without duplicate 1 keV points.";
      }
    }
  }

  // Update Compare Sub-Toolbar UI
  function renderCompareSubbar() {
    const subbar = document.getElementById("compare-mode-subbar");
    const btnCatElem = document.getElementById("btn-compare-cat-elemental");
    const btnCatTiss = document.getElementById("btn-compare-cat-tissues");
    const selectMatEl = document.getElementById("select-compare-material");
    const pairBadgeEl = document.getElementById("compare-pair-badge");
    const btnOverlay = document.getElementById("btn-compare-overlay");
    const btnRatio = document.getElementById("btn-compare-ratio");
    const btnSwap = document.getElementById("btn-swap-ratio");
    const summaryEl = document.getElementById("compare-ratio-summary");

    if (!subbar) return;

    if (!state.compareMode) {
      subbar.classList.add("hidden");
      return;
    }

    subbar.classList.remove("hidden");

    // Step 1: Style category buttons
    if (btnCatElem && btnCatTiss) {
      if (state.compareCategory === "elemental") {
        btnCatElem.className =
          "px-2 py-0.5 sm:px-2.5 sm:py-1 text-[10px] sm:text-xs font-semibold bg-amber-500 text-slate-950 transition shadow-sm";
        btnCatTiss.className =
          "px-2 py-0.5 sm:px-2.5 sm:py-1 text-[10px] sm:text-xs font-medium text-slate-700 hover:bg-slate-100 transition";
      } else {
        btnCatTiss.className =
          "px-2 py-0.5 sm:px-2.5 sm:py-1 text-[10px] sm:text-xs font-semibold bg-sky-600 text-white transition shadow-sm";
        btnCatElem.className =
          "px-2 py-0.5 sm:px-2.5 sm:py-1 text-[10px] sm:text-xs font-medium text-slate-700 hover:bg-slate-100 transition";
      }
    }

    // Step 2: Populate material dropdown for the chosen category
    const catList =
      state.compareCategory === "elemental"
        ? DB.elementalMedia
        : DB.tissuesAndCompounds;

    // Ensure compareTargetId belongs to current compareCategory and is available
    const inCat = catList.find((m) => m.id === state.compareTargetId && (m.status === "available" || (m.data && m.data.length > 0)));
    if (!inCat) {
      const firstAvail = catList.find((m) => m.status === "available" || (m.data && m.data.length > 0));
      if (firstAvail) {
        state.compareTargetId = firstAvail.id;
      }
    }

    if (selectMatEl) {
      selectMatEl.innerHTML = catList
        .map((m) => {
          const isAvail = m.status === "available" || (m.data && m.data.length > 0);
          const isSelected = m.id === state.compareTargetId;
          const subTag = hasSubKeVData(m) ? " ★ 0.05–1 keV" : "";
          const label =
            state.compareCategory === "elemental"
              ? `Z=${m.z} · ${m.name} (${m.symbol})${subTag}${isAvail ? "" : " (Soon)"}`
              : `${m.shortName || m.name}${subTag}${isAvail ? "" : " (Soon)"}`;
          return `<option value="${m.id}" ${isSelected ? "selected" : ""} ${
            isAvail ? "" : "disabled"
          }>${label}</option>`;
        })
        .join("");
    }

    const matA = getPrimaryActiveMaterial();
    const matB = getCompareTargetMaterial();
    const shortA = getShortMatLabel(matA);
    const shortB = getShortMatLabel(matB);

    if (pairBadgeEl) {
      pairBadgeEl.innerHTML = `Active Pair: <strong class="text-rose-700 dark:text-rose-400">${getFullMatLabel(matA)}</strong> vs. <strong class="text-sky-700 dark:text-sky-300">${getFullMatLabel(matB)}</strong>`;
    }

    const numLabel = state.invertRatio ? shortB : shortA;
    const denLabel = state.invertRatio ? shortA : shortB;
    const ratioQtyHtml = state.quantityMode === "murho" ? "μ/ρ" : "μ<sub>en</sub>/ρ";

    btnOverlay.innerHTML = `📈 Overlay Curves (${shortA} &amp; ${shortB})`;
    btnRatio.innerHTML = `➗ Ratio Curve: (${ratioQtyHtml})<sub>${numLabel}</sub> / (${ratioQtyHtml})<sub>${denLabel}</sub>`;

    if (state.comparePlotType === "overlay") {
      btnOverlay.className =
        "px-2 py-1 sm:px-3 sm:py-1.5 rounded-md text-[10px] sm:text-xs font-semibold bg-sky-600 text-white transition shadow-sm";
      btnRatio.className =
        "px-2 py-1 sm:px-3 sm:py-1.5 rounded-md text-[10px] sm:text-xs font-medium text-slate-700 hover:bg-slate-100 transition";
      btnSwap.classList.add("hidden");
      summaryEl.innerHTML =
        state.quantityMode === "murho"
          ? `<span class="text-slate-600">Showing <strong>μ/ρ</strong> curves on the same Log-Log graph.</span>`
          : state.quantityMode === "both"
          ? `<span class="text-slate-600">Showing <strong>μ<sub>en</sub>/ρ</strong> and <strong>μ/ρ</strong> curves on the same Log-Log graph.</span>`
          : `<span class="text-slate-600">Showing both <strong>μ<sub>en</sub>/ρ</strong> curves on the same Log-Log graph.</span>`;
    } else {
      btnRatio.className =
        "px-2 py-1 sm:px-3 sm:py-1.5 rounded-md text-[10px] sm:text-xs font-semibold bg-amber-500 text-slate-950 transition shadow-sm";
      btnOverlay.className =
        "px-2 py-1 sm:px-3 sm:py-1.5 rounded-md text-[10px] sm:text-xs font-medium text-slate-700 hover:bg-slate-100 transition";
      btnSwap.classList.remove("hidden");

      // Compute peak ratio for summary
      let compRows = [];
      if (state.quantityMode === "murho") {
        const lk = getActiveMuRhoLibKeys()[0] || "murho_nist";
        compRows = buildComparisonMuRhoDataset(lk).filter((r) => r.ratio !== null);
      } else {
        compRows = buildComparisonDataset().filter((r) => r.ratio !== null);
      }
      if (compRows.length > 0) {
        let maxRow = compRows[0];
        let minRow = compRows[0];
        compRows.forEach((r) => {
          if (r.ratio > maxRow.ratio) maxRow = r;
          if (r.ratio < minRow.ratio) minRow = r;
        });
        const unit = state.energyUnit;
        summaryEl.innerHTML = `
          <span>Peak Ratio: <strong class="text-amber-700">${maxRow.ratio.toFixed(2)}×</strong> (at ${formatEnergy(maxRow.energy_MeV, unit)} ${unit})</span>
          <span class="mx-1.5 text-slate-300">|</span>
          <span>Min: <strong>${minRow.ratio.toFixed(3)}×</strong></span>
        `;
      } else {
        summaryEl.innerHTML = `<span class="text-slate-500">Select a μ/ρ library to compute ratio.</span>`;
      }
    }
  }

  // Render active material metadata banner above chart
  function renderMaterialHeaderAndDetails() {
    const mat = getMaterialById(state.selectedId);
    if (!mat) return;

    const titleEl = document.getElementById("active-material-title");
    const subtitleEl = document.getElementById("active-material-subtitle");
    const badgesEl = document.getElementById("active-material-badges");
    const noticeEl = document.getElementById("upcoming-dataset-notice");

    const prov = getDatasetProvenance(mat);
    const badgePad = "px-1.5 py-0.5 sm:px-2.5 sm:py-1 rounded-md text-[10px] sm:text-xs font-mono-sci";
    const showMuenMeta = state.quantityMode !== "murho";
    const showMuRhoMeta = isMuRhoActiveInPlot();
    const activeMuRhoKeys = showMuRhoMeta ? getActiveMuRhoLibKeys() : [];

    const muenBadges = !showMuenMeta
      ? ""
      : mat.status === "available"
      ? `<span class="${badgePad} font-medium ${
           prov.hasSubKeV
             ? "bg-amber-100 text-amber-900 border border-amber-300 dark:bg-amber-950/60 dark:text-amber-200 dark:border-amber-700/60"
             : "bg-emerald-50 text-emerald-800 border border-emerald-200"
         }">
           ${showMuRhoMeta ? "μ<sub>en</sub>/ρ " : ""}Source: ${prov.sourceLabel}
         </span>
         ${
           prov.mcCode
             ? `<span class="${badgePad} font-semibold bg-amber-50 text-amber-900 border border-amber-200 dark:bg-amber-950/40 dark:text-amber-200 dark:border-amber-700/50">
                  Code: ${prov.mcCode}
                </span>`
             : ""
         }
         <span class="${badgePad} inline-flex flex-wrap items-center gap-1.5 font-medium bg-slate-100 text-slate-700 border border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700">
           ${prov.versionPillHtml || prov.versionPillText}
         </span>`
      : `<span class="${badgePad} font-medium bg-amber-50 text-amber-800 border border-amber-200">
           MCMEG 0.05–1 keV Dataset in Preparation
         </span>`;

    const muRhoBadges = !showMuRhoMeta
      ? ""
      : activeMuRhoKeys.length > 0
      ? `<span class="${badgePad} font-medium bg-cyan-50 text-cyan-900 border border-cyan-200 dark:bg-cyan-950/50 dark:text-cyan-200 dark:border-cyan-700/60">
           μ/ρ Source: ${activeMuRhoKeys.map((k) => getMuRhoLibMeta(k).shortLabel).join(" · ")}
         </span>
         <span class="${badgePad} font-medium bg-slate-100 text-slate-700 border border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700">
           μ/ρ Refs: ${activeMuRhoKeys.map((k) => getMuRhoLibMeta(k).ver).join(" · ")} (0.05 keV – 20 MeV)
         </span>`
      : `<span class="${badgePad} font-medium bg-amber-50 text-amber-800 border border-amber-200 dark:bg-amber-950/40 dark:text-amber-200 dark:border-amber-700/50">
           μ/ρ Source: None selected
         </span>`;

    const availabilityBadges = `${muenBadges}${muRhoBadges ? ` ${muRhoBadges}` : ""}`;

    if (mat.category === "elemental") {
      titleEl.innerHTML = `Z = ${mat.z}. <span class="ml-1">${mat.name} (${mat.symbol})</span>`;
      subtitleEl.textContent = "";
      subtitleEl.classList.add("hidden");
      badgesEl.innerHTML = `
        <span class="${badgePad} font-semibold bg-rose-100 text-rose-900 border border-rose-300 dark:bg-rose-950/50 dark:text-rose-200 dark:border-rose-700/50">
          Elemental Media (100 wt%)
        </span>
        <span class="${badgePad} bg-slate-100 text-slate-700 border border-slate-200">
          Atomic Number Z = ${mat.z}
        </span>
        <span class="${badgePad} bg-slate-100 text-slate-700 border border-slate-200">
          Density ρ = ${mat.density} g/cm³
        </span>
        ${availabilityBadges}
      `;
    } else {
      titleEl.innerHTML = `${mat.name}`;
      subtitleEl.textContent = `Elemental composition by weight: ${mat.composition}`;
      subtitleEl.classList.remove("hidden");
      badgesEl.innerHTML = `
        <span class="${badgePad} font-semibold bg-sky-100 text-sky-900 border border-sky-300">
          Tissues & Compounds
        </span>
        <span class="${badgePad} bg-slate-100 text-slate-700 border border-slate-200">
          Density ρ = ${mat.density.toFixed(3)} g/cm³
        </span>
        <span class="${badgePad} bg-slate-100 text-slate-700 border border-slate-200">
          ${mat.source}
        </span>
        ${availabilityBadges}
      `;
    }

    if (mat.status !== "available") {
      const fallbackRef = mat.category === "elemental" ? "Gold (Au, Z=79)" : "Water, Liquid";
      const fallbackId = mat.category === "elemental" ? "Au" : "water";
      noticeEl.classList.remove("hidden");
      noticeEl.innerHTML = `
        <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <p class="font-semibold text-amber-900 text-sm">
              ⏳ Tabular Data in Preparation for ${mat.name} (0.05 – 1.0 keV)
            </p>
            <p class="text-xs text-amber-800 mt-0.5">
              The MCMEG low-energy tables are currently being finalized for publication. Once ready, drop <code class="font-mono-sci bg-amber-100 px-1 py-0.5 rounded">${mat.csvPath}</code> into the repository folder. For now, you can inspect the active reference example: <strong>${fallbackRef}</strong>.
            </p>
          </div>
          <button
            type="button"
            id="switch-to-active-example-btn"
            data-target-id="${fallbackId}"
            class="shrink-0 px-3.5 py-2 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-semibold text-xs transition shadow-sm"
          >
            Load ${fallbackRef} Example →
          </button>
        </div>
      `;
      const btnSwitch = document.getElementById("switch-to-active-example-btn");
      if (btnSwitch) {
        btnSwitch.addEventListener("click", () => {
          selectMaterial(btnSwitch.getAttribute("data-target-id"));
        });
      }
    } else {
      noticeEl.classList.add("hidden");
    }
  }

  // Render Interactive Log-Log Plot using Plotly.js (Focused 100% on μ_en/ρ and Ratio)
  function renderLogLogChart() {
    const plotContainer = document.getElementById("plotly-loglog-chart");
    if (!plotContainer || typeof Plotly === "undefined") return;

    const isDark = state.darkMode;
    const isCb = state.a11yColorblind;
    const isHc = state.a11yContrast;
    const currentMat = getMaterialById(state.selectedId);
    const primaryMat =
      currentMat && currentMat.data && currentMat.data.length > 0
        ? currentMat
        : state.category === "elemental"
        ? getMaterialById("Au")
        : getMaterialById("water");

    const factor = UNIT_FACTORS[state.energyUnit];
    const unitLabel = UNIT_LABELS[state.energyUnit];

    const traces = [];
    const shapes = [];
    const annotations = [];

    // Helper to build clean μ_en/ρ trace(s), splitting MCMEG sub-keV and NIST curves when both exist
    function addMuenTrace(mat, lineColor, mcmegColorOverride, nistDash = "dot") {
      if (!mat) return;
      const shortName = mat.symbol || mat.shortName || mat.name;
      const pushSegment = (
        rows,
        traceName,
        color,
        sourceTag,
        dashStyle = "dot",
        markerSymbol = "circle",
        legendGroup = undefined
      ) => {
        if (!rows || rows.length === 0) return;
        traces.push({
          x: rows.map((row) => row.energy_MeV * factor),
          y: rows.map((row) => row.muen_rho),
          mode: "lines+markers",
          marker: {
            size: 4.5,
            color: color,
            symbol: markerSymbol
          },
          name: traceName,
          ...(legendGroup ? { legendgroup: legendGroup } : {}),
          line: {
            color: color,
            width: 2.6,
            dash: dashStyle
          },
          hovertemplate:
            `<b>${mat.name}</b> (${sourceTag})<br>` +
            `Energy: %{x:.4g} ${unitLabel}<br>` +
            `<b>μ<sub>en</sub>/ρ</b>: %{y:.4e} cm²/g<extra></extra>`
        });
      };

      const getDefaultMcmegColor = (targetMat) => {
        const isTissue = targetMat && targetMat.category !== "elemental";
        if (isCb) {
          if (isTissue) return isDark ? "#56b4e9" : "#0072b2";
          return isDark ? "#fbbf24" : "#e69f00";
        }
        if (isTissue) return isDark ? "#38bdf8" : "#0284c7";
        return isDark ? "#fbbf24" : "#d97706";
      };

      const mode = getEffectiveDatasetSource(mat);
      if (mode === "mcmeg" && hasSubKeVData(mat)) {
        const mcColor = mcmegColorOverride || getDefaultMcmegColor(mat);
        const mcLabel = mat.monteCarloCode
          ? `MCMEG 0.05–1 keV (${mat.monteCarloCode})`
          : "MCMEG 0.05–1 keV";
        pushSegment(
          mat.subKeVData.filter((r) => r.energy_MeV <= 0.001000001),
          `${shortName} — μ<sub>en</sub>/ρ ${mcLabel}`,
          mcColor,
          mcLabel,
          "dot",
          "circle"
        );
      } else if (mode === "combined" && hasSubKeVData(mat)) {
        const mcColor = mcmegColorOverride || getDefaultMcmegColor(mat);
        const mcLabel = mat.monteCarloCode
          ? `MCMEG 0.05–1 keV (${mat.monteCarloCode})`
          : "MCMEG 0.05–1 keV";
        const subRows = mat.subKeVData.filter((r) => r.energy_MeV <= 0.001000001);
        const nistRows = (mat.data || []).filter((r) => r.energy_MeV > 0.001000001);
        const nistDashStyle = nistDash || "dot";
        const nistLegendGroup = `${mat.id || shortName}-nist`;

        // Bridge the 1 keV MCMEG endpoint to the first >1 keV NIST point without duplicating markers/hover
        if (subRows.length > 0 && nistRows.length > 0) {
          const anchorPt = subRows[subRows.length - 1];
          const firstNistPt = nistRows[0];
          traces.push({
            x: [anchorPt.energy_MeV * factor, firstNistPt.energy_MeV * factor],
            y: [anchorPt.muen_rho, firstNistPt.muen_rho],
            mode: "lines",
            showlegend: false,
            legendgroup: nistLegendGroup,
            hoverinfo: "skip",
            line: {
              color: lineColor,
              width: 2.6,
              dash: nistDashStyle
            }
          });
        }

        pushSegment(subRows, `${shortName} — μ<sub>en</sub>/ρ ${mcLabel}`, mcColor, mcLabel, "dot", "circle");
        pushSegment(
          nistRows,
          `${shortName} — μ<sub>en</sub>/ρ NIST (>1 keV–20 MeV)`,
          lineColor,
          "NIST Reference (>1 keV)",
          nistDashStyle,
          isCb ? "diamond" : "circle",
          nistLegendGroup
        );
      } else if (mat.data && mat.data.length > 0) {
        pushSegment(
          mat.data,
          `${shortName} — μ<sub>en</sub>/ρ NIST (1 keV–20 MeV)`,
          lineColor,
          "NIST Reference",
          nistDash || "dot",
          isCb ? "diamond" : "circle"
        );
      }
    }

    // Helper to build μ/ρ reference library trace(s) on the shared cm²/g axis
    function addMuRhoTraces(mat, slot = "single") {
      if (!mat) return;
      const shortName = mat.symbol || mat.shortName || mat.name;

      const getColors = () => {
        if (isCb) {
          if (slot === "matB") {
            return {
              nist66: isDark ? "#f472b6" : "#cc79a7",
              nist126: isDark ? "#f9a8d4" : "#994f88",
              epr14: isDark ? "#67e8f9" : "#009e73",
              epr25: isDark ? "#fde047" : "#d55e00"
            };
          }
          return {
            nist66: isDark ? "#56b4e9" : "#0072b2",
            nist126: isDark ? "#7dd3fc" : "#0369a1",
            epr14: isDark ? "#34d399" : "#009e73",
            epr25: isDark ? "#fb923c" : "#d55e00"
          };
        }
        if (slot === "matB") {
          return {
            nist66: isDark ? "#38bdf8" : "#0284c7",
            nist126: isDark ? "#0ea5e9" : "#0369a1",
            epr14: isDark ? "#2dd4bf" : "#0f766e",
            epr25: isDark ? "#c084fc" : "#7e22ce"
          };
        }
        return {
          nist66: isDark ? "#22d3ee" : "#0891b2",
          nist126: isDark ? "#06b6d4" : "#0e7490",
          epr14: isDark ? "#34d399" : "#059669",
          epr25: isDark ? "#a78bfa" : "#7c3aed"
        };
      };

      const cols = getColors();

      if (state.muRhoLibs.nist) {
        const seg = getCombinedNistMuRhoSegments(mat);
        const legendGroup = `${mat.id}-murho-nist`;

        if (seg.subRows.length > 0 && seg.highRows.length > 0) {
          const anchor = seg.subRows[seg.subRows.length - 1];
          const first = seg.highRows[0];
          traces.push({
            x: [anchor.energy_MeV * factor, first.energy_MeV * factor],
            y: [anchor.mu_rho, first.mu_rho],
            mode: "lines",
            showlegend: false,
            legendgroup: legendGroup,
            hoverinfo: "skip",
            line: { color: cols.nist126, width: 2.2, dash: "solid" }
          });
        }

        if (seg.subRows.length > 0) {
          traces.push({
            x: seg.subRows.map((r) => r.energy_MeV * factor),
            y: seg.subRows.map((r) => r.mu_rho),
            mode: "lines+markers",
            marker: { size: 4, color: cols.nist66, symbol: "diamond-open" },
            name: `${shortName} — μ/ρ NIST SRD 66 (<1 keV)`,
            legendgroup: legendGroup,
            line: { color: cols.nist66, width: 2.2, dash: "solid" },
            hovertemplate:
              `<b>${mat.name}</b> (NIST SRD 66 / FFAST)<br>` +
              `Energy: %{x:.4g} ${unitLabel}<br>` +
              `<b>μ/ρ</b>: %{y:.4e} cm²/g<extra></extra>`
          });
        }

        if (seg.highRows.length > 0) {
          traces.push({
            x: seg.highRows.map((r) => r.energy_MeV * factor),
            y: seg.highRows.map((r) => r.mu_rho),
            mode: "lines+markers",
            marker: { size: 4, color: cols.nist126, symbol: "square-open" },
            name: `${shortName} — μ/ρ NIST SRD 126 (≥1 keV)`,
            legendgroup: legendGroup,
            line: { color: cols.nist126, width: 2.2, dash: "solid" },
            hovertemplate:
              `<b>${mat.name}</b> (NIST SRD 126)<br>` +
              `Energy: %{x:.4g} ${unitLabel}<br>` +
              `<b>μ/ρ</b>: %{y:.4e} cm²/g<extra></extra>`
          });
        }
      }

      if (state.muRhoLibs.eprdata14) {
        const rows14 = getMuRhoRows(mat, "murho_epr14");
        if (rows14.length > 0) {
          traces.push({
            x: rows14.map((r) => r.energy_MeV * factor),
            y: rows14.map((r) => r.mu_rho),
            mode: "lines",
            name: `${shortName} — μ/ρ EPRDATA14`,
            line: { color: cols.epr14, width: 2.1, dash: "solid" },
            hovertemplate:
              `<b>${mat.name}</b> (EPRDATA14 · ENDF/B-VII.1)<br>` +
              `Energy: %{x:.4g} ${unitLabel}<br>` +
              `<b>μ/ρ</b>: %{y:.4e} cm²/g<extra></extra>`
          });
        }
      }

      if (state.muRhoLibs.eprdata25) {
        const rows25 = getMuRhoRows(mat, "murho_epr25");
        if (rows25.length > 0) {
          traces.push({
            x: rows25.map((r) => r.energy_MeV * factor),
            y: rows25.map((r) => r.mu_rho),
            mode: "lines",
            name: `${shortName} — μ/ρ EPRDATA25`,
            line: { color: cols.epr25, width: 2.1, dash: "solid" },
            hovertemplate:
              `<b>${mat.name}</b> (EPRDATA25 · ENDF/B-VIII.1)<br>` +
              `Energy: %{x:.4g} ${unitLabel}<br>` +
              `<b>μ/ρ</b>: %{y:.4e} cm²/g<extra></extra>`
          });
        }
      }
    }

    let plotTitle = "";
    let yAxisTitle = "";
    const showMuen = state.quantityMode === "muen" || state.quantityMode === "both";
    const showMurho = isMuRhoActiveInPlot();
    const sharedCoefYAxisTitle =
      state.quantityMode === "both"
        ? `Mass Coefficients (μ<sub>en</sub>/ρ , μ/ρ), cm²/g`
        : state.quantityMode === "murho"
        ? `μ/ρ, cm²/g`
        : `μ<sub>en</sub>/ρ, cm²/g`;

    const matA = getPrimaryActiveMaterial();
    const matB = getCompareTargetMaterial();
    const shortA = getShortMatLabel(matA);
    const shortB = getShortMatLabel(matB);

    if (state.compareMode && state.comparePlotType === "ratio") {
      // RATIO PLOT: (coef)_A / (coef)_B (or inverted)
      const numName = state.invertRatio ? getFullMatLabel(matB) : getFullMatLabel(matA);
      const denName = state.invertRatio ? getFullMatLabel(matA) : getFullMatLabel(matB);
      const numShort = state.invertRatio ? shortB : shortA;
      const denShort = state.invertRatio ? shortA : shortB;

      let xMinShape = null;
      let xMaxShape = null;

      if (showMuen) {
        const compRows = buildComparisonDataset().filter((r) => r.ratio !== null);
        const xVals = compRows.map((r) => r.energy_MeV * factor);
        const yRatio = compRows.map((r) => r.ratio);
        const ratioSymbol = `(μ<sub>en</sub>/ρ)<sub>${numShort}</sub> / (μ<sub>en</sub>/ρ)<sub>${denShort}</sub>`;
        const ratioColor = isCb
          ? isDark ? "#cc79a7" : "#0072b2"
          : isDark ? "#34d399" : "#059669";

        if (xVals.length > 0) {
          xMinShape = xVals[0];
          xMaxShape = xVals[xVals.length - 1];
        }

        traces.push({
          x: xVals,
          y: yRatio,
          mode: "lines+markers",
          marker: { size: 5, color: ratioColor },
          name: `Ratio (μ<sub>en</sub>/ρ): ${numShort}/${denShort}`,
          line: { color: ratioColor, width: 2.8, dash: "dot" },
          hovertemplate:
            `<b>μ<sub>en</sub>/ρ Ratio: ${numShort} / ${denShort}</b><br>` +
            `Energy: %{x:.4g} ${unitLabel}<br>` +
            `<b>Ratio</b>: %{y:.4f}×<extra></extra>`
        });
      }

      if (showMurho) {
        const activeLibs = getActiveMuRhoLibKeys();
        const ratioPalette = {
          murho_nist: { color: isDark ? "#22d3ee" : "#0891b2", dash: "solid" },
          murho_epr14: { color: isDark ? "#fbbf24" : "#d97706", dash: "solid" },
          murho_epr25: { color: isDark ? "#a78bfa" : "#7c3aed", dash: "solid" }
        };
        activeLibs.forEach((lk) => {
          const rRows = buildComparisonMuRhoDataset(lk).filter((r) => r.ratio !== null);
          if (rRows.length === 0) return;
          const xVals = rRows.map((r) => r.energy_MeV * factor);
          if (xMinShape === null && xVals.length > 0) {
            xMinShape = xVals[0];
            xMaxShape = xVals[xVals.length - 1];
          }
          const style = ratioPalette[lk] || { color: "#0891b2", dash: "dash" };
          const meta = getMuRhoLibMeta(lk);
          traces.push({
            x: xVals,
            y: rRows.map((r) => r.ratio),
            mode: lk === "murho_nist" ? "lines+markers" : "lines",
            ...(lk === "murho_nist" ? { marker: { size: 4, color: style.color, symbol: "diamond-open" } } : {}),
            name: `Ratio (μ/ρ ${meta.shortLabel}): ${numShort}/${denShort}`,
            line: { color: style.color, width: 2.3, dash: style.dash },
            hovertemplate:
              `<b>μ/ρ Ratio (${meta.shortLabel}): ${numShort} / ${denShort}</b><br>` +
              `Energy: %{x:.4g} ${unitLabel}<br>` +
              `<b>Ratio</b>: %{y:.4f}×<extra></extra>`
          });
        });
      }

      // Reference horizontal line at Ratio = 1.0
      if (xMinShape !== null && xMaxShape !== null) {
        shapes.push({
          type: "line",
          xref: "x",
          yref: "y",
          x0: xMinShape,
          x1: xMaxShape,
          y0: 1,
          y1: 1,
          line: {
            color: isDark ? "rgba(148, 163, 184, 0.45)" : "rgba(100, 116, 139, 0.5)",
            width: 1.5,
            dash: "dot"
          }
        });
      }

      const qtyTitle =
        state.quantityMode === "murho"
          ? "Mass Attenuation Coefficients (μ/ρ)"
          : state.quantityMode === "both"
          ? "Mass Absorption & Attenuation Ratios"
          : "Mass Energy-Absorption Coefficients";
      plotTitle = `Ratio of ${qtyTitle}: ${numName} / ${denName}`;
      yAxisTitle =
        state.quantityMode === "murho"
          ? `Ratio (μ/ρ)<sub>${numShort}</sub> / (μ/ρ)<sub>${denShort}</sub>`
          : `Ratio (${numShort} / ${denShort})`;
    } else if (state.compareMode && state.comparePlotType === "overlay") {
      // OVERLAY PLOT: Primary Material A vs Target Material B
      if (showMuen) {
        if (isCb) {
          addMuenTrace(matA, isDark ? "#56b4e9" : "#0072b2", isDark ? "#fbbf24" : "#e69f00", "dot");
          addMuenTrace(matB, isDark ? "#f472b6" : "#cc79a7", isDark ? "#fb923c" : "#d55e00", "dot");
        } else {
          addMuenTrace(matA, isDark ? "#fb7185" : "#e11d48", isDark ? "#fbbf24" : "#d97706");
          addMuenTrace(matB, isDark ? "#38bdf8" : "#0284c7", isDark ? "#34d399" : "#059669");
        }
      }
      if (showMurho) {
        addMuRhoTraces(matA, "single");
        addMuRhoTraces(matB, "matB");
      }

      plotTitle = `Comparison: ${getFullMatLabel(matA)} vs. ${getFullMatLabel(matB)}`;
      yAxisTitle = sharedCoefYAxisTitle;
    } else {
      // SINGLE MATERIAL PLOT
      if (showMuen) {
        const mainColor = isCb
          ? isDark ? "#56b4e9" : "#0072b2"
          : isDark ? "#e2e8f0" : "#111827";
        addMuenTrace(primaryMat, mainColor);
      }
      if (showMurho) {
        addMuRhoTraces(primaryMat, "single");
      }

      plotTitle =
        primaryMat.category === "elemental"
          ? `Z = ${primaryMat.z}. ${primaryMat.name.toUpperCase()} (${primaryMat.symbol})`
          : `${primaryMat.name.toUpperCase()}`;
      yAxisTitle = sharedCoefYAxisTitle;
    }

    // Highlight Interpolated Point(s) if user calculated one
    if (state.interpolatedPoint) {
      const pt = state.interpolatedPoint;
      const pts = Array.isArray(pt.points) && pt.points.length > 0
        ? pt.points
        : pt.yVal !== null && pt.yVal !== undefined
        ? [{ yVal: pt.yVal, label: pt.label, symbol: "star", color: isDark ? "#a78bfa" : "#7c3aed" }]
        : [];
      pts.forEach((p) => {
        if (p.yVal === null || p.yVal === undefined || isNaN(p.yVal)) return;
        traces.push({
          x: [pt.energy_MeV * factor],
          y: [p.yVal],
          mode: "markers",
          name: `Interpolated ${p.label} (${formatEnergy(pt.energy_MeV, state.energyUnit)} ${unitLabel})`,
          marker: {
            size: 11,
            symbol: p.symbol || "star",
            color: p.color || (isDark ? "#a78bfa" : "#7c3aed"),
            line: { color: isDark ? "#0f172a" : "#ffffff", width: 1.5 }
          },
          hovertemplate:
            `<b>Interpolated (${p.label})</b><br>` +
            `Energy: %{x:.5g} ${unitLabel}<br>` +
            `<b>Value</b>: %{y:.4e}<extra></extra>`
        });
      });
    }

    const isMobile = window.innerWidth < 640;

    // Highlight MCMEG Target Region (50 eV to 1000 eV = 5e-5 MeV to 1e-3 MeV)
    if (state.showMcmegRegion) {
      const xMin = 5.0e-5 * factor;
      const xMax = 1.0e-3 * factor;
      shapes.push({
        type: "rect",
        xref: "x",
        yref: "paper",
        x0: xMin,
        x1: xMax,
        y0: 0,
        y1: 1,
        fillcolor: isDark ? "rgba(250, 204, 21, 0.12)" : "rgba(234, 179, 8, 0.15)",
        line: {
          color: isDark ? "rgba(250, 204, 21, 0.65)" : "rgba(202, 138, 4, 0.7)",
          width: 1.5,
          dash: "dash"
        }
      });
      annotations.push({
        x: state.logScaleX ? Math.log10(Math.sqrt(xMin * xMax)) : (xMin + xMax) / 2,
        y: 0.05,
        xref: "x",
        yref: "paper",
        yanchor: "bottom",
        align: "center",
        text: "<b>0.05–1 keV</b><br><b>MCMEG Window</b>",
        showarrow: false,
        font: { size: isMobile ? 8.5 : 10.5, color: isDark ? "#fef08a" : "#854d0e" },
        bgcolor: isDark ? "rgba(30, 41, 59, 0.92)" : "rgba(254, 249, 195, 0.92)",
        bordercolor: "#eab308",
        borderpad: isMobile ? 3 : 4
      });
    }

    const visibleLegendCount = traces.filter((t) => t.showlegend !== false).length;
    const legendRows = isMobile
      ? Math.max(1, visibleLegendCount)
      : Math.max(1, Math.ceil(visibleLegendCount / 2));
    const innerPlotH = isMobile ? 310 : 355;
    const topMargin = isMobile
      ? state.compareMode ? 64 : 48
      : state.compareMode ? 64 : 50;
    const axisLabelSpace = isMobile ? 56 : 64;
    const legendHeightEst = visibleLegendCount > 0 ? legendRows * (isMobile ? 20 : 22) + 14 : 8;
    const bottomMargin = axisLabelSpace + legendHeightEst;
    const totalChartHeight = topMargin + innerPlotH + bottomMargin;
    plotContainer.style.height = `${totalChartHeight}px`;

    const displayPlotTitle =
      isMobile && state.compareMode
        ? state.comparePlotType === "ratio"
          ? `Ratio:<br>${shortA} / ${shortB}`
          : `Comparison:<br>${getFullMatLabel(matA)} vs. ${getFullMatLabel(matB)}`
        : plotTitle;

    const axisBorderColor = isHc ? (isDark ? "#94a3b8" : "#0f172a") : isDark ? "#475569" : "#334155";
    const axisGridColor = isHc ? (isDark ? "#334155" : "#cbd5e1") : isDark ? "#1e293b" : "#e2e8f0";
    const axisMinorGrid = isHc ? (isDark ? "#1e293b" : "#e2e8f0") : isDark ? "#131c2e" : "#f1f5f9";
    const axisTextColor = isHc ? (isDark ? "#ffffff" : "#000000") : isDark ? "#e2e8f0" : "#1e293b";

    const layout = {
      height: totalChartHeight,
      title: {
        text: displayPlotTitle,
        font: {
          family: "JetBrains Mono, monospace",
          size: isMobile ? 10.5 : 15,
          color: isHc ? (isDark ? "#ffffff" : "#000000") : isDark ? "#f8fafc" : "#0f172a"
        },
        x: 0.5,
        xanchor: "center",
        y: isMobile ? 0.97 : 0.96,
        yanchor: "top"
      },
      paper_bgcolor: isDark ? (isHc ? "#090d16" : "#111827") : "#ffffff",
      plot_bgcolor: isDark ? (isHc ? "#020617" : "#0b1120") : "#ffffff",
      font: {
        color: axisTextColor
      },
      margin: {
        l: isMobile ? 52 : 78,
        r: isMobile ? 12 : 30,
        t: topMargin,
        b: bottomMargin
      },
      xaxis: {
        title: {
          text: `Photon Energy, ${unitLabel}`,
          standoff: isMobile ? 10 : 14,
          font: {
            family: "Inter, sans-serif",
            size: isMobile ? 10.5 : 13,
            color: axisTextColor
          }
        },
        tickfont: { size: isMobile ? 10 : 12 },
        type: state.logScaleX ? "log" : "linear",
        dtick: state.logScaleX ? 1 : undefined,
        exponentformat: "power",
        showgrid: true,
        gridcolor: axisGridColor,
        minor: {
          dtick: state.logScaleX ? "D1" : undefined,
          showgrid: true,
          ticks: "inside",
          ticklen: 3,
          tickcolor: isDark ? "#475569" : "#94a3b8",
          gridcolor: axisMinorGrid
        },
        zeroline: false,
        mirror: true,
        ticks: "inside",
        ticklen: 6,
        tickcolor: axisBorderColor,
        linecolor: axisBorderColor,
        linewidth: isHc ? 2.2 : 1.5
      },
      yaxis: {
        title: {
          text: yAxisTitle,
          standoff: isMobile ? 10 : 14,
          font: {
            family: "Inter, sans-serif",
            size: isMobile ? 10.5 : 13,
            color: axisTextColor
          }
        },
        tickfont: { size: isMobile ? 10 : 12 },
        type: state.logScaleY ? "log" : "linear",
        dtick: state.logScaleY ? 1 : undefined,
        exponentformat: "power",
        showgrid: true,
        gridcolor: axisGridColor,
        minor: {
          dtick: state.logScaleY ? "D1" : undefined,
          showgrid: true,
          ticks: "inside",
          ticklen: 3,
          tickcolor: isDark ? "#475569" : "#94a3b8",
          gridcolor: axisMinorGrid
        },
        zeroline: false,
        mirror: true,
        ticks: "inside",
        ticklen: 6,
        tickcolor: axisBorderColor,
        linecolor: axisBorderColor,
        linewidth: isHc ? 2.2 : 1.5
      },
      legend: {
        orientation: "h",
        yanchor: "top",
        y: -( (isMobile ? 52 : 58) / innerPlotH ),
        xanchor: "center",
        x: 0.5,
        bgcolor: "rgba(0,0,0,0)",
        font: { size: isMobile ? 9.5 : 11.5, color: axisTextColor }
      },
      shapes: shapes,
      annotations: annotations,
      hovermode: "closest"
    };

    const config = {
      responsive: true,
      displaylogo: false,
      toImageButtonOptions: {
        format: "png",
        filename: state.compareMode
          ? `MCMEG_Compare_${matA.id}_${matB.id}_${state.quantityMode}_${state.comparePlotType}`
          : `MCMEG_${primaryMat.id}_${state.quantityMode}`,
        height: 750,
        width: 1100,
        scale: 2
      }
    };

    Plotly.react(plotContainer, traces, layout, config);
  }

  // Render Data Table (HTML Table format & NIST ASCII format — without Edge or μ/ρ columns)
  function renderDataTable() {
    const currentMat = getMaterialById(state.selectedId);
    const activeMat =
      currentMat && currentMat.data && currentMat.data.length > 0
        ? currentMat
        : state.category === "elemental"
        ? getMaterialById("Au")
        : getMaterialById("water");

    const htmlWrap = document.getElementById("table-html-view");
    const asciiWrap = document.getElementById("table-ascii-view");
    const theadRow = document.getElementById("data-table-thead-row");
    const rowCountBadge = document.getElementById("table-row-count");
    const tableTitle = document.getElementById("table-material-label");

    const unit = UNIT_LABELS[state.energyUnit];
    const filterStr = state.tableEnergyFilter.trim().toLowerCase();

    const tableSel = document.getElementById("select-table-dataset");
    const tableSubEl = document.getElementById("table-subtitle");
    const truncNotice = document.getElementById("table-truncation-notice");
    const truncText = document.getElementById("table-truncation-text");
    const btnShowAll = document.getElementById("btn-table-show-all");

    const effDs = getEffectiveTableDataset();
    if (tableSel && tableSel.value !== effDs) {
      tableSel.value = effDs;
    }

    const isMuRhoTable = effDs.startsWith("murho_");
    const muRhoMeta = isMuRhoTable ? getMuRhoLibMeta(effDs) : null;

    if (tableSubEl) {
      tableSubEl.innerHTML = isMuRhoTable
        ? `Values of the total mass attenuation coefficient (<strong>μ/ρ</strong>) from external reference library <strong>${muRhoMeta.shortLabel}</strong> (non-MCMEG).`
        : `Values of the mass energy-absorption coefficient (<strong>μ<sub>en</sub>/ρ</strong>) as a function of photon energy.`;
    }

    const hideTruncationNotice = () => {
      if (truncNotice) {
        truncNotice.classList.add("hidden");
        truncNotice.classList.remove("flex");
      }
    };

    if (state.compareMode) {
      const matA = getPrimaryActiveMaterial();
      const matB = getCompareTargetMaterial();
      const shortA = getShortMatLabel(matA);
      const shortB = getShortMatLabel(matB);
      const ratioHeaderLabel = state.invertRatio
        ? `Ratio (${shortB} / ${shortA})`
        : `Ratio (${shortA} / ${shortB})`;
      const coefSym = isMuRhoTable ? "μ/ρ" : "μ<sub>en</sub>/ρ";

      if (tableTitle) {
        tableTitle.className = "text-emerald-700 dark:text-emerald-400 font-mono-sci";
        tableTitle.textContent = isMuRhoTable
          ? `Comparison: ${getFullMatLabel(matA)} vs. ${getFullMatLabel(matB)} (μ/ρ · ${muRhoMeta.shortLabel})`
          : `Comparison: ${getFullMatLabel(matA)} vs. ${getFullMatLabel(matB)}`;
      }

      if (theadRow) {
        theadRow.innerHTML = `
          <th class="py-2 px-2.5 sm:py-2.5 sm:px-4 text-left">
            Energy <span class="font-mono-sci text-slate-500">(${unit})</span>
          </th>
          <th class="py-2 px-2.5 sm:py-2.5 sm:px-4 text-right">
            ${coefSym} [${shortA}] <span class="font-mono-sci text-slate-500">(cm²/g)</span>
          </th>
          <th class="py-2 px-2.5 sm:py-2.5 sm:px-4 text-right">
            ${coefSym} [${shortB}] <span class="font-mono-sci text-slate-500">(cm²/g)</span>
          </th>
          <th class="py-2 px-2.5 sm:py-2.5 sm:px-4 text-right text-amber-700">
            ${ratioHeaderLabel}
          </th>
        `;
      }

      const rawComp = isMuRhoTable
        ? buildComparisonMuRhoDataset(effDs)
        : buildComparisonDataset();
      const compRows = rawComp.filter((row) => {
        if (!filterStr) return true;
        const eFormatted = formatEnergy(row.energy_MeV, state.energyUnit).toLowerCase();
        return eFormatted.includes(filterStr);
      });

      if (rowCountBadge) {
        rowCountBadge.textContent = `${compRows.length} points`;
      }

      if (state.tableView === "html") {
        htmlWrap.classList.remove("hidden");
        asciiWrap.classList.add("hidden");
        const matAHasSub =
          !isMuRhoTable && getEffectiveDatasetSource(matA) !== "nist" && hasSubKeVData(matA);
        const showSrcBadge = matAHasSub || effDs === "murho_nist";

        const shouldCap = !state.showAllTableRows && compRows.length > TABLE_PREVIEW_LIMIT;
        const displayRows = shouldCap ? compRows.slice(0, TABLE_PREVIEW_LIMIT) : compRows;
        if (truncNotice && truncText && btnShowAll) {
          if (compRows.length > TABLE_PREVIEW_LIMIT) {
            truncNotice.classList.remove("hidden");
            truncNotice.classList.add("flex");
            truncText.textContent = shouldCap
              ? `Previewing first ${TABLE_PREVIEW_LIMIT} of ${compRows.length} rows`
              : `Showing all ${compRows.length} rows`;
            btnShowAll.textContent = shouldCap ? "Show all rows" : `Show first ${TABLE_PREVIEW_LIMIT}`;
          } else {
            hideTruncationNotice();
          }
        }

        const tbody = document.getElementById("data-table-tbody");
        tbody.innerHTML = displayRows
          .map((row) => {
            const eDisplay = formatEnergy(row.energy_MeV, state.energyUnit);
            const valA = isMuRhoTable ? row.val_A : row.muen_A;
            const valB = isMuRhoTable ? row.val_B : row.muen_B;
            const aDisplay = formatSci(valA, 3);
            const bDisplay = formatSci(valB, 3);
            const ratioDisplay = row.ratio !== null ? row.ratio.toFixed(4) : "—";
            const srcBadge = showSrcBadge
              ? `<span class="ml-1 sm:ml-1.5 px-1 sm:px-1.5 py-0.5 text-[8px] sm:text-[9px] font-semibold ${
                  row.source === "MCMEG"
                    ? "bg-amber-100 text-amber-900 border border-amber-300 dark:bg-amber-950/60 dark:text-amber-200 dark:border-amber-700/60"
                    : row.source === "NIST SRD 66"
                    ? "bg-cyan-100 text-cyan-900 border border-cyan-300 dark:bg-cyan-950/60 dark:text-cyan-200 dark:border-cyan-700/60"
                    : "bg-slate-100 text-slate-600 border border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700"
                }">${row.source}</span>`
              : "";
            return `
              <tr class="border-b border-slate-100 hover:bg-slate-50 transition-colors">
                <td class="py-1.5 px-2.5 sm:py-2 sm:px-4 text-left font-mono-sci text-[11px] sm:text-xs font-medium text-slate-800">
                  ${eDisplay}${srcBadge}
                </td>
                <td class="py-1.5 px-2.5 sm:py-2 sm:px-4 text-right font-mono-sci text-[11px] sm:text-xs text-slate-700">
                  ${aDisplay}
                </td>
                <td class="py-1.5 px-2.5 sm:py-2 sm:px-4 text-right font-mono-sci text-[11px] sm:text-xs text-slate-700">
                  ${bDisplay}
                </td>
                <td class="py-1.5 px-2.5 sm:py-2 sm:px-4 text-right font-mono-sci text-[11px] sm:text-xs font-bold text-emerald-700">
                  ${ratioDisplay}
                </td>
              </tr>
            `;
          })
          .join("");
      } else {
        hideTruncationNotice();
        htmlWrap.classList.add("hidden");
        asciiWrap.classList.remove("hidden");
        const asciiPre = document.getElementById("ascii-output-box");
        asciiPre.textContent = generateAsciiTable(activeMat, state.energyUnit);
      }
      return;
    }

    // Standard Single-Material Table (Energy & μ_en/ρ OR μ/ρ)
    const activeHasSub =
      !isMuRhoTable && getEffectiveDatasetSource(activeMat) !== "nist" && hasSubKeVData(activeMat);
    const showSourceCol = activeHasSub || effDs === "murho_nist";

    if (tableTitle) {
      tableTitle.className =
        activeMat.category === "elemental"
          ? "text-rose-700 dark:text-rose-400 font-mono-sci"
          : "text-sky-700 dark:text-sky-300 font-mono-sci";
      const baseTitle =
        activeMat.category === "elemental"
          ? `${activeMat.name} (Z = ${activeMat.z})`
          : activeMat.name;
      tableTitle.textContent = isMuRhoTable
        ? `${baseTitle} — ${muRhoMeta.shortLabel}`
        : baseTitle;
    }

    if (theadRow) {
      theadRow.innerHTML = `
        <th class="py-2 px-2.5 sm:py-2.5 sm:px-4 text-left">
          Energy <span id="table-energy-unit-label" class="font-mono-sci text-slate-500">(${unit})</span>
        </th>
        ${
          showSourceCol
            ? `<th class="py-2 px-2.5 sm:py-2.5 sm:px-4 text-center">Source</th>`
            : ""
        }
        <th class="py-2 px-2.5 sm:py-2.5 sm:px-4 text-right">
          ${isMuRhoTable ? "μ/ρ" : "μ<sub>en</sub>/ρ"} <span class="font-mono-sci text-slate-500">(cm²/g)</span>
        </th>
      `;
    }

    const baseRows = isMuRhoTable
      ? getMuRhoRows(activeMat, effDs)
      : getMaterialRows(activeMat);

    const filteredRows = baseRows.filter((row) => {
      if (!filterStr) return true;
      const eFormatted = formatEnergy(row.energy_MeV, state.energyUnit).toLowerCase();
      return (
        eFormatted.includes(filterStr) ||
        (row.source && row.source.toLowerCase().includes(filterStr))
      );
    });

    if (rowCountBadge) {
      rowCountBadge.textContent = `${filteredRows.length} points`;
    }

    if (state.tableView === "html") {
      htmlWrap.classList.remove("hidden");
      asciiWrap.classList.add("hidden");

      const shouldCap = !state.showAllTableRows && filteredRows.length > TABLE_PREVIEW_LIMIT;
      const displayRows = shouldCap ? filteredRows.slice(0, TABLE_PREVIEW_LIMIT) : filteredRows;
      if (truncNotice && truncText && btnShowAll) {
        if (filteredRows.length > TABLE_PREVIEW_LIMIT) {
          truncNotice.classList.remove("hidden");
          truncNotice.classList.add("flex");
          truncText.textContent = shouldCap
            ? `Previewing first ${TABLE_PREVIEW_LIMIT} of ${filteredRows.length} rows`
            : `Showing all ${filteredRows.length} rows`;
          btnShowAll.textContent = shouldCap ? "Show all rows" : `Show first ${TABLE_PREVIEW_LIMIT}`;
        } else {
          hideTruncationNotice();
        }
      }

      const tbody = document.getElementById("data-table-tbody");
      tbody.innerHTML = displayRows
        .map((row) => {
          const eDisplay = formatEnergy(row.energy_MeV, state.energyUnit);
          const coefVal = isMuRhoTable ? row.mu_rho : row.muen_rho;
          const valDisplay = formatSci(coefVal, isMuRhoTable ? 4 : 3);
          const isMcmeg = row.source === "MCMEG";
          const isSrd66 = row.source === "NIST SRD 66";
          const sourceCell = showSourceCol
            ? `<td class="py-1.5 px-2.5 sm:py-2 sm:px-4 text-center">
                 <span class="px-1.5 sm:px-2 py-0.5 text-[9px] sm:text-[10px] font-mono-sci font-semibold ${
                   isMcmeg
                     ? "bg-amber-100 text-amber-900 border border-amber-300 dark:bg-amber-950/60 dark:text-amber-200 dark:border-amber-700/60"
                     : isSrd66
                     ? "bg-cyan-100 text-cyan-900 border border-cyan-300 dark:bg-cyan-950/60 dark:text-cyan-200 dark:border-cyan-700/60"
                     : "bg-slate-100 text-slate-600 border border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700"
                 }">${row.source}</span>
               </td>`
            : "";

          return `
            <tr class="border-b border-slate-100 hover:bg-slate-50 transition-colors">
              <td class="py-1.5 px-2.5 sm:py-2 sm:px-4 text-left font-mono-sci text-[11px] sm:text-xs font-medium text-slate-800">
                ${eDisplay}
              </td>
              ${sourceCell}
              <td class="py-1.5 px-2.5 sm:py-2 sm:px-4 text-right font-mono-sci text-[11px] sm:text-xs font-bold text-slate-900">
                ${valDisplay}
              </td>
            </tr>
          `;
        })
        .join("");
    } else {
      hideTruncationNotice();
      htmlWrap.classList.add("hidden");
      asciiWrap.classList.remove("hidden");
      const asciiPre = document.getElementById("ascii-output-box");
      asciiPre.textContent = generateAsciiTable(activeMat, state.energyUnit);
    }
  }

  // Generate NIST-style ASCII table text (Energy & μ_en/ρ or μ/ρ, or Comparison/Ratio)
  function generateAsciiTable(mat, unit) {
    const effDs = getEffectiveTableDataset();
    const isMuRhoTable = effDs.startsWith("murho_");
    const muRhoMeta = isMuRhoTable ? getMuRhoLibMeta(effDs) : null;

    const wrapAsciiComment = (label, text, maxWidth = 74) => {
      const prefix = `# ${label.padEnd(17, " ")}: `;
      const contPrefix = `# ${" ".repeat(19)}`;
      const words = String(text || "").split(/\s+/).filter(Boolean);
      if (words.length === 0) return [prefix.trimEnd()];
      const out = [];
      let line = prefix;
      words.forEach((w) => {
        if (line === prefix || line === contPrefix) {
          line += w;
        } else if (line.length + 1 + w.length <= maxWidth) {
          line += " " + w;
        } else {
          out.push(line);
          line = contPrefix + w;
        }
      });
      if (line.trim() !== "#") out.push(line);
      return out;
    };

    if (state.compareMode) {
      const matA = getPrimaryActiveMaterial();
      const matB = getCompareTargetMaterial();
      const shortA = getShortMatLabel(matA);
      const shortB = getShortMatLabel(matB);
      const ratioLabel = state.invertRatio ? `${shortB}/${shortA}` : `${shortA}/${shortB}`;
      const colName = isMuRhoTable ? "mu/rho" : "mu_en/rho";
      const provLines = isMuRhoTable
        ? [
            ...wrapAsciiComment("Quantity", "Total Mass Attenuation Coefficient (mu/rho) [External Public Library]"),
            ...wrapAsciiComment("Reference Lib", muRhoMeta.csvLabel),
            ...wrapAsciiComment("Citation", muRhoMeta.citation),
            ...wrapAsciiComment("URL", muRhoMeta.url)
          ]
        : buildCompareProvenanceLines(matA, matB);
      const lines = [
        `# ========================================================================`,
        `# Monte Carlo Modelling Expert Group (MCMEG)`,
        `# Universidade Federal de Minas Gerais (UFMG)`,
        `# X-Ray Mass Energy-Absorption & Attenuation Coefficients Platform`,
        ...wrapAsciiComment("Comparison", `${getFullMatLabel(matA)} vs. ${getFullMatLabel(matB)}`),
        ...provLines,
        `# ========================================================================`,
        `#        Energy      ${colName} [${shortA}]   ${colName} [${shortB}]   Ratio (${ratioLabel})`,
        `#         (${unit.padEnd(3, " ")})            (cm^2/g)            (cm^2/g)         (dimensionless)`,
        `# ------------------------------------------------------------------------`
      ];
      const rows = isMuRhoTable ? buildComparisonMuRhoDataset(effDs) : buildComparisonDataset();
      if (isMuRhoTable && rows.length === 0) {
        lines.push(...wrapAsciiComment("Notice", "Serve via HTTP / GitHub Pages to load external mu/rho CSV files."));
      }
      rows.forEach((row) => {
        const eCol = formatSci(row.energy_MeV * UNIT_FACTORS[unit], 5).padStart(13, " ");
        const vA = isMuRhoTable ? row.val_A : row.muen_A;
        const vB = isMuRhoTable ? row.val_B : row.muen_B;
        const aCol = formatSci(vA, 3).padStart(18, " ");
        const bCol = formatSci(vB, 3).padStart(19, " ");
        const rCol = (row.ratio !== null ? row.ratio.toFixed(4) : "—").padStart(18, " ");
        lines.push(`  ${eCol} ${aCol} ${bCol} ${rCol}`);
      });
      return lines.join("\n");
    }

    const headerTitle =
      mat.category === "elemental"
        ? `${mat.name} (Z = ${mat.z}) — Density = ${mat.density} g/cm^3`
        : `${mat.name} — Density = ${mat.density} g/cm^3`;

    if (isMuRhoTable) {
      const showSrc = effDs === "murho_nist";
      const muRhoRows = getMuRhoRows(mat, effDs);
      const lines = [
        `# ========================================================================`,
        `# Monte Carlo Modelling Expert Group (MCMEG) — External Reference Viewer`,
        `# X-Ray Total Mass Attenuation Coefficient (mu/rho) [Not MCMEG Authorial Data]`,
        ...wrapAsciiComment("Material", headerTitle),
        ...wrapAsciiComment("Reference Lib", muRhoMeta.csvLabel),
        ...wrapAsciiComment("Citation", muRhoMeta.citation),
        ...wrapAsciiComment("URL", muRhoMeta.url),
        `# ========================================================================`,
        showSrc ? `#        Energy         mu/rho   Source` : `#        Energy         mu/rho`,
        `#         (${unit.padEnd(3, " ")})        (cm^2/g)`,
        `# ------------------------------------------------------------------------`
      ];
      if (muRhoRows.length === 0) {
        lines.push(...wrapAsciiComment("Notice", "Serve via HTTP / GitHub Pages to load external mu/rho CSV files."));
      }
      muRhoRows.forEach((row) => {
        const eCol = formatSci(row.energy_MeV * UNIT_FACTORS[unit], 5).padStart(13, " ");
        const vCol = formatSci(row.mu_rho, 4).padStart(14, " ");
        lines.push(showSrc ? `  ${eCol} ${vCol}   ${row.source}` : `  ${eCol} ${vCol}`);
      });
      return lines.join("\n");
    }

    const prov = getDatasetProvenance(mat);
    const hasSub = getEffectiveDatasetSource(mat) !== "nist" && hasSubKeVData(mat);
    const lines = [
      `# ========================================================================`,
      `# Monte Carlo Modelling Expert Group (MCMEG)`,
      `# Universidade Federal de Minas Gerais (UFMG)`,
      `# X-Ray Mass Energy-Absorption Coefficients Database`,
      `# Material         : ${headerTitle}`,
      ...prov.headerLines,
      `# ========================================================================`,
      hasSub
        ? `#        Energy       mu_en/rho   Source`
        : `#        Energy       mu_en/rho`,
      `#         (${unit.padEnd(3, " ")})        (cm^2/g)`,
      `# ------------------------------------------------------------------------`
    ];

    getMaterialRows(mat).forEach((row) => {
      const eCol = formatSci(row.energy_MeV * UNIT_FACTORS[unit], 5).padStart(13, " ");
      const muenCol = formatSci(row.muen_rho, 3).padStart(15, " ");
      lines.push(hasSub ? `  ${eCol} ${muenCol}   ${row.source}` : `  ${eCol} ${muenCol}`);
    });

    return lines.join("\n");
  }

  // Log-Log Interpolation Calculator
  function runLogLogInterpolation() {
    const inputEl = document.getElementById("interp-energy-input");
    const resultEl = document.getElementById("interp-result-box");
    const rawVal = parseFloat(inputEl.value);

    const currentMat = getMaterialById(state.selectedId);
    const activeMat =
      currentMat && currentMat.data && currentMat.data.length > 0
        ? currentMat
        : state.category === "elemental"
        ? getMaterialById("Au")
        : getMaterialById("water");

    if (isNaN(rawVal) || rawVal <= 0) {
      resultEl.innerHTML = `<span class="text-rose-600 text-xs font-medium">Please enter a valid positive photon energy.</span>`;
      resultEl.classList.remove("hidden");
      return;
    }

    const targetMeV = rawVal / UNIT_FACTORS[state.energyUnit];
    const showMuen = state.quantityMode === "muen" || state.quantityMode === "both";
    const activeMuRhoLibs = isMuRhoActiveInPlot() ? getActiveMuRhoLibKeys() : [];

    // Compute overall min..max across active curves
    const ranges = [];
    if (showMuen) {
      const mRows = getMaterialRows(activeMat);
      if (mRows.length > 0) {
        ranges.push([mRows[0].energy_MeV, mRows[mRows.length - 1].energy_MeV]);
      }
    }
    activeMuRhoLibs.forEach((lk) => {
      const rRows = getMuRhoRows(activeMat, lk);
      if (rRows.length > 0) {
        ranges.push([rRows[0].energy_MeV, rRows[rRows.length - 1].energy_MeV]);
      }
    });
    if (ranges.length === 0) {
      const mRows = getMaterialRows(activeMat);
      if (mRows.length > 0) {
        ranges.push([mRows[0].energy_MeV, mRows[mRows.length - 1].energy_MeV]);
      }
    }

    const minE = Math.min(...ranges.map((r) => r[0]));
    const maxE = Math.max(...ranges.map((r) => r[1]));

    if (targetMeV < minE * 0.999999 || targetMeV > maxE * 1.000001) {
      const minDisp = formatEnergy(minE, state.energyUnit);
      const maxDisp = formatEnergy(maxE, state.energyUnit);
      resultEl.innerHTML = `
        <div class="text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-2.5 text-xs">
          Energy <strong>${rawVal} ${state.energyUnit}</strong> is outside the currently active range (${minDisp} – ${maxDisp} ${state.energyUnit}).
        </div>
      `;
      resultEl.classList.remove("hidden");
      return;
    }

    if (state.compareMode) {
      const matA = getPrimaryActiveMaterial();
      const matB = getCompareTargetMaterial();
      const shortA = getShortMatLabel(matA);
      const shortB = getShortMatLabel(matB);

      const resultSpans = [];
      const plotPts = [];

      if (showMuen) {
        const muenA = interpolateMaterialAtEnergy(matA, targetMeV);
        const muenB = interpolateMaterialAtEnergy(matB, targetMeV);
        const ratioVal =
          muenA !== null && muenB !== null
            ? state.invertRatio ? muenB / muenA : muenA / muenB
            : null;
        const ratioTitle = state.invertRatio ? `${shortB} / ${shortA}` : `${shortA} / ${shortB}`;
        if (state.comparePlotType === "ratio") {
          if (ratioVal !== null) {
            plotPts.push({ yVal: ratioVal, label: `μen/ρ Ratio (${ratioTitle})`, symbol: "star", color: "#34d399" });
          }
        } else if (muenA !== null) {
          plotPts.push({ yVal: muenA, label: `μen/ρ [${shortA}]`, symbol: "star", color: "#a78bfa" });
        }
        resultSpans.push(
          `<span><span class="text-slate-400">μ<sub>en</sub>/ρ [${shortA}] =</span> <strong class="text-rose-400">${formatSci(muenA, 4)}</strong> cm²/g</span>`,
          `<span><span class="text-slate-400">μ<sub>en</sub>/ρ [${shortB}] =</span> <strong class="text-sky-300">${formatSci(muenB, 4)}</strong> cm²/g</span>`,
          `<span><span class="text-slate-400">Ratio (${ratioTitle}) =</span> <strong class="text-emerald-400 text-xs sm:text-sm">${ratioVal !== null ? `${ratioVal.toFixed(4)}×` : "—"}</strong></span>`
        );
      }

      activeMuRhoLibs.forEach((lk) => {
        const meta = getMuRhoLibMeta(lk);
        const valA = interpolateLogLog(getMuRhoRows(matA, lk), "mu_rho", targetMeV);
        const valB = interpolateLogLog(getMuRhoRows(matB, lk), "mu_rho", targetMeV);
        const rVal =
          valA !== null && valB !== null
            ? state.invertRatio ? valB / valA : valA / valB
            : null;
        const ratioTitle = state.invertRatio ? `${shortB} / ${shortA}` : `${shortA} / ${shortB}`;
        if (state.comparePlotType === "ratio" && rVal !== null) {
          plotPts.push({ yVal: rVal, label: `μ/ρ ${meta.shortLabel} Ratio`, symbol: "diamond", color: "#22d3ee" });
        } else if (state.comparePlotType !== "ratio" && valA !== null) {
          plotPts.push({ yVal: valA, label: `μ/ρ ${meta.shortLabel} [${shortA}]`, symbol: "diamond", color: "#22d3ee" });
        }
        resultSpans.push(
          `<span><span class="text-slate-400">μ/ρ ${meta.shortLabel} [${shortA}] =</span> <strong class="text-cyan-300">${valA !== null ? formatSci(valA, 4) : "—"}</strong> cm²/g</span>`,
          `<span><span class="text-slate-400">[${shortB}] =</span> <strong class="text-sky-300">${valB !== null ? formatSci(valB, 4) : "—"}</strong> cm²/g</span>`,
          `<span><span class="text-slate-400">Ratio (${ratioTitle}) =</span> <strong class="text-cyan-400">${rVal !== null ? `${rVal.toFixed(4)}×` : "—"}</strong></span>`
        );
      });

      state.interpolatedPoint = {
        energy_MeV: targetMeV,
        yVal: plotPts[0] ? plotPts[0].yVal : null,
        label: getFullMatLabel(matA),
        points: plotPts
      };

      resultEl.innerHTML = `
        <div class="bg-slate-900 text-white rounded-lg p-2.5 sm:p-3 text-[11px] sm:text-xs font-mono-sci flex flex-wrap items-center justify-between gap-2">
          <div>
            <span class="text-slate-400">E =</span> <strong>${rawVal} ${state.energyUnit}</strong>
          </div>
          <div class="flex flex-wrap items-center gap-2.5 sm:gap-4">
            ${resultSpans.join("")}
          </div>
        </div>
      `;
      resultEl.classList.remove("hidden");
      renderLogLogChart();
      return;
    }

    const muenInterp = showMuen ? interpolateMaterialAtEnergy(activeMat, targetMeV) : null;
    const muRhoResults = activeMuRhoLibs.map((lk) => {
      const meta = getMuRhoLibMeta(lk);
      const val = interpolateLogLog(getMuRhoRows(activeMat, lk), "mu_rho", targetMeV);
      return { lk, meta, val };
    });

    const plotPts = [];
    const outputSpans = [];
    if (showMuen && muenInterp !== null) {
      plotPts.push({
        yVal: muenInterp,
        label: `${activeMat.symbol || activeMat.name} μen/ρ`,
        symbol: "star",
        color: "#a78bfa"
      });
      outputSpans.push(
        `<span><span class="text-slate-400">μ<sub>en</sub>/ρ =</span> <strong class="text-emerald-400 text-sm">${formatSci(muenInterp, 4)}</strong> cm²/g</span>`
      );
    }

    const muRhoPointColors = {
      murho_nist: "#22d3ee",
      murho_epr14: "#34d399",
      murho_epr25: "#fb923c"
    };
    muRhoResults.forEach(({ lk, meta, val }) => {
      if (val !== null) {
        plotPts.push({
          yVal: val,
          label: `${activeMat.symbol || activeMat.name} μ/ρ (${meta.shortLabel})`,
          symbol: "diamond",
          color: muRhoPointColors[lk] || "#22d3ee"
        });
      }
      outputSpans.push(
        `<span><span class="text-slate-400">μ/ρ (${meta.shortLabel}) =</span> <strong class="text-cyan-300 text-sm">${val !== null ? formatSci(val, 4) : "Out of range"}</strong>${val !== null ? " cm²/g" : ""}</span>`
      );
    });

    if (plotPts.length === 0) {
      resultEl.innerHTML = `<span class="text-rose-600 text-xs">Could not bracket energy for interpolation in active curves.</span>`;
      resultEl.classList.remove("hidden");
      return;
    }

    state.interpolatedPoint = {
      energy_MeV: targetMeV,
      yVal: plotPts[0].yVal,
      label: activeMat.name,
      points: plotPts
    };

    const interpMatColor = activeMat.category === "elemental" ? "text-rose-400" : "text-sky-300";
    resultEl.innerHTML = `
      <div class="bg-slate-900 text-white rounded-lg p-3 text-xs font-mono-sci flex flex-wrap items-center justify-between gap-2">
        <div>
          <span class="text-slate-400">Material:</span> <strong class="${interpMatColor}">${activeMat.symbol || activeMat.shortName || activeMat.name}</strong>
          <span class="mx-1.5 text-slate-600">|</span>
          <span class="text-slate-400">E =</span> <strong>${rawVal} ${state.energyUnit}</strong>
        </div>
        <div class="flex flex-wrap items-center gap-3 sm:gap-4">
          ${outputSpans.join("")}
        </div>
      </div>
    `;
    resultEl.classList.remove("hidden");
    renderLogLogChart();
  }

  function clearInterpolationResult() {
    const resultEl = document.getElementById("interp-result-box");
    if (resultEl) {
      resultEl.innerHTML = "";
      resultEl.classList.add("hidden");
    }
  }

  // Render Catalog Reference Tables (Table 1: 15 Nanoparticle Elements, Table 2: 12 Tissues & Compounds)
  function renderCatalogTables() {
    const elemTbody = document.getElementById("catalog-elemental-tbody");
    const tissTbody = document.getElementById("catalog-tissues-tbody");

    const renderCatalogPill = (m) => {
      if (m.status !== "available") {
        return `<span class="inline-flex items-center justify-center text-slate-400" title="0.05–1 keV Soon" aria-label="0.05–1 keV Soon">⏳</span>`;
      }
      const prov = getDatasetProvenance(m, hasSubKeVData(m) ? "combined" : "nist");
      const statusLabel =
        prov.regime === "mcmeg_only"
          ? `Active (MCMEG · v${prov.dsVer})`
          : prov.regime === "combined"
          ? `Active (MCMEG + NIST · v${prov.dsVer})`
          : `Active (NIST · v${prov.dsVer})`;
      return `<span class="inline-flex items-center justify-center w-6 h-6 bg-emerald-100 text-emerald-700 border border-emerald-300 dark:bg-emerald-950/60 dark:text-emerald-400 dark:border-emerald-700/60" title="${statusLabel}" aria-label="${statusLabel}">
                <svg class="w-3.5 h-3.5 sm:w-4 sm:h-4" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
                  <path fill-rule="evenodd" d="M16.704 4.153a.75.75 0 0 1 .143 1.052l-8 10.5a.75.75 0 0 1-1.127.075l-4.5-4.5a.75.75 0 0 1 1.06-1.06l3.894 3.893 7.48-9.817a.75.75 0 0 1 1.05-.143Z" clip-rule="evenodd" />
                </svg>
              </span>`;
    };

    if (elemTbody) {
      elemTbody.innerHTML = DB.elementalMedia
        .map((m) => {
          return `
            <tr class="border-b border-slate-200 hover:bg-slate-50 transition">
              <td class="py-2 px-2.5 sm:py-2.5 sm:px-4 font-semibold text-slate-900">${m.name}</td>
              <td class="py-2 px-2.5 sm:py-2.5 sm:px-4 text-center font-mono-sci font-bold text-slate-800">${m.symbol}</td>
              <td class="py-2 px-2.5 sm:py-2.5 sm:px-4 text-center font-mono-sci text-slate-700">${m.z}</td>
              <td class="py-2 px-2.5 sm:py-2.5 sm:px-4 text-right font-mono-sci text-slate-700">${m.density.toFixed(4).replace(/0+$/, "").replace(/\.$/, ".000")}</td>
              <td class="py-2 px-2.5 sm:py-2.5 sm:px-4 text-center">
                ${renderCatalogPill(m)}
              </td>
              <td class="py-2 px-2.5 sm:py-2.5 sm:px-4 text-right">
                <button
                  type="button"
                  data-jump-material="${m.id}"
                  data-jump-cat="elemental"
                  class="whitespace-nowrap text-[11px] sm:text-xs font-semibold text-rose-700 hover:text-rose-900 dark:text-rose-400 dark:hover:text-rose-300 underline"
                >
                  Open →
                </button>
              </td>
            </tr>
          `;
        })
        .join("");
    }

    if (tissTbody) {
      tissTbody.innerHTML = DB.tissuesAndCompounds
        .map((m) => {
          return `
            <tr class="border-b border-slate-200 hover:bg-slate-50 transition">
              <td class="py-2 px-2.5 sm:py-2.5 sm:px-4 font-semibold text-slate-900">${m.name}</td>
              <td class="py-2 px-2.5 sm:py-2.5 sm:px-4 text-right font-mono-sci text-slate-700">${m.density.toFixed(3)}</td>
              <td class="py-2 px-2.5 sm:py-2.5 sm:px-4 font-mono-sci text-[10px] sm:text-xs text-slate-600">${m.composition}</td>
              <td class="py-2 px-2.5 sm:py-2.5 sm:px-4 text-center">
                ${renderCatalogPill(m)}
              </td>
              <td class="py-2 px-2.5 sm:py-2.5 sm:px-4 text-right">
                <button
                  type="button"
                  data-jump-material="${m.id}"
                  data-jump-cat="tissues"
                  class="whitespace-nowrap text-[11px] sm:text-xs font-semibold text-sky-700 hover:text-sky-900 underline"
                >
                  Open →
                </button>
              </td>
            </tr>
          `;
        })
        .join("");
    }

    document.querySelectorAll("[data-jump-material]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const id = btn.getAttribute("data-jump-material");
        const cat = btn.getAttribute("data-jump-cat");
        state.category = cat;
        switchMainTab("explorer");
        selectMaterial(id);
      });
    });
  }

  // Switch top-level navigation tabs ('explorer', 'catalog', 'comparison', 'methodology')
  function switchMainTab(tabName) {
    state.mainTab = tabName;
    const sections = {
      explorer: document.getElementById("section-explorer"),
      catalog: document.getElementById("section-catalog"),
      comparison: document.getElementById("section-comparison"),
      methodology: document.getElementById("section-methodology")
    };
    const navBtns = {
      explorer: document.getElementById("nav-tab-explorer"),
      catalog: document.getElementById("nav-tab-catalog"),
      comparison: document.getElementById("nav-tab-comparison"),
      methodology: document.getElementById("nav-tab-methodology")
    };

    Object.keys(sections).forEach((key) => {
      if (key === tabName) {
        sections[key].classList.remove("hidden");
        navBtns[key].className =
          "w-full sm:w-auto inline-flex items-center justify-center gap-2 px-3 py-1.5 sm:px-4 sm:py-2 rounded-lg text-xs sm:text-sm font-semibold transition bg-amber-500 text-slate-950 shadow-sm";
      } else {
        sections[key].classList.add("hidden");
        navBtns[key].className =
          "w-full sm:w-auto inline-flex items-center justify-center gap-2 px-3 py-1.5 sm:px-4 sm:py-2 rounded-lg text-xs sm:text-sm font-medium transition text-slate-300 hover:text-white hover:bg-slate-800/70";
      }
    });

    const mobileLabel = document.getElementById("mobile-nav-current-label");
    if (mobileLabel && navBtns[tabName]) {
      mobileLabel.innerHTML = navBtns[tabName].innerHTML;
    }

    const navMenu = document.getElementById("main-nav-menu");
    const mobileChevron = document.getElementById("mobile-nav-chevron");
    const mobileToggleBtn = document.getElementById("btn-mobile-nav-toggle");
    if (navMenu && !navMenu.classList.contains("hidden")) {
      navMenu.classList.add("hidden");
      navMenu.classList.remove("flex");
      if (mobileChevron) mobileChevron.textContent = "▼";
      if (mobileToggleBtn) mobileToggleBtn.setAttribute("aria-expanded", "false");
    }

    if (tabName === "explorer" && state.selectedId) {
      renderLogLogChart();
    }
  }

  // Export & Copy handlers
  function setupExportButtons() {
    const getActiveMat = () => {
      const m = getMaterialById(state.selectedId);
      return m && m.data && m.data.length > 0
        ? m
        : state.category === "elemental"
        ? getMaterialById("Au")
        : getMaterialById("water");
    };

    const btnCopy = document.getElementById("btn-copy-table");
    const btnCsv = document.getElementById("btn-download-csv");
    const btnAscii = document.getElementById("btn-download-ascii");

    if (btnCopy) {
      btnCopy.addEventListener("click", async () => {
        const mat = getActiveMat();
        const text = generateAsciiTable(mat, state.energyUnit);
        try {
          await navigator.clipboard.writeText(text);
          const orig = btnCopy.innerHTML;
          btnCopy.innerHTML = `✓ Copied!`;
          setTimeout(() => {
            btnCopy.innerHTML = orig;
          }, 1800);
        } catch (_) {}
      });
    }

    if (btnCsv) {
      btnCsv.addEventListener("click", () => {
        const mat = getActiveMat();
        const factor = UNIT_FACTORS[state.energyUnit];
        const dbVer = (DB.metadata && DB.metadata.version) || "1.0";
        const effDs = getEffectiveTableDataset();
        const isMuRhoTable = effDs.startsWith("murho_");
        const muRhoMeta = isMuRhoTable ? getMuRhoLibMeta(effDs) : null;
        let rows = [];
        let filename = "";

        if (state.compareMode) {
          const matA = getPrimaryActiveMaterial();
          const matB = getCompareTargetMaterial();
          const shortA = getShortMatLabel(matA);
          const shortB = getShortMatLabel(matB);
          const ratioColName = state.invertRatio ? `ratio_${shortB}_${shortA}` : `ratio_${shortA}_${shortB}`;
          const colPrefix = isMuRhoTable ? "mu_rho" : "muen_rho";
          const metaLines = isMuRhoTable
            ? [
                `# MCMEG - UFMG | External Reference Viewer (Not MCMEG Authorial Data)`,
                `# Quantity         : Total Mass Attenuation Coefficient (mu/rho)`,
                `# Comparison       : ${getFullMatLabel(matA)} vs. ${getFullMatLabel(matB)}`,
                `# Reference Lib    : ${muRhoMeta.csvLabel}`,
                `# Citation         : ${muRhoMeta.citation}`,
                `# URL              : ${muRhoMeta.url}`
              ]
            : [
                `# MCMEG - UFMG | X-Ray Mass Energy-Absorption Coefficients Database`,
                `# Comparison       : ${getFullMatLabel(matA)} vs. ${getFullMatLabel(matB)}`,
                ...buildCompareProvenanceLines(matA, matB)
              ];
          const compData = isMuRhoTable ? buildComparisonMuRhoDataset(effDs) : buildComparisonDataset();
          rows = [
            ...metaLines,
            `energy_${state.energyUnit},${colPrefix}_${shortA}_cm2_g,${colPrefix}_${shortB}_cm2_g,${ratioColName}`,
            ...compData.map((r) => {
              const vA = isMuRhoTable ? r.val_A : r.muen_A;
              const vB = isMuRhoTable ? r.val_B : r.muen_B;
              return `${formatSci(r.energy_MeV * factor, 5)},${formatSci(vA, isMuRhoTable ? 4 : 3)},${formatSci(vB, isMuRhoTable ? 4 : 3)},${
                r.ratio !== null ? r.ratio.toFixed(5) : ""
              }`;
            })
          ];
          filename = isMuRhoTable
            ? `Ref_${effDs}_Compare_${matA.id}_${matB.id}_${state.energyUnit}.csv`
            : `MCMEG_Compare_${matA.id}_${matB.id}_${state.energyUnit}_v${dbVer}.csv`;
        } else if (isMuRhoTable) {
          const showSrc = effDs === "murho_nist";
          const metaLines = [
            `# MCMEG - UFMG | External Reference Viewer (Not MCMEG Authorial Data)`,
            `# Quantity         : Total Mass Attenuation Coefficient (mu/rho)`,
            `# Material         : ${getFullMatLabel(mat)}`,
            `# Reference Lib    : ${muRhoMeta.csvLabel}`,
            `# Citation         : ${muRhoMeta.citation}`,
            `# URL              : ${muRhoMeta.url}`
          ];
          rows = [
            ...metaLines,
            showSrc ? `energy_${state.energyUnit},mu_rho_cm2_g,source` : `energy_${state.energyUnit},mu_rho_cm2_g`,
            ...getMuRhoRows(mat, effDs).map((r) =>
              showSrc
                ? `${formatSci(r.energy_MeV * factor, 5)},${formatSci(r.mu_rho, 4)},${r.source}`
                : `${formatSci(r.energy_MeV * factor, 5)},${formatSci(r.mu_rho, 4)}`
            )
          ];
          filename = `Ref_${effDs}_${mat.id}_${state.energyUnit}.csv`;
        } else {
          const prov = getDatasetProvenance(mat);
          const hasSub = getEffectiveDatasetSource(mat) !== "nist" && hasSubKeVData(mat);
          const metaLines = [
            `# MCMEG - UFMG | X-Ray Mass Energy-Absorption Coefficients Database`,
            `# Material         : ${getFullMatLabel(mat)}`,
            ...prov.headerLines
          ];
          rows = [
            ...metaLines,
            hasSub
              ? `energy_${state.energyUnit},muen_rho_cm2_g,source`
              : `energy_${state.energyUnit},muen_rho_cm2_g`,
            ...getMaterialRows(mat).map((r) =>
              hasSub
                ? `${formatSci(r.energy_MeV * factor, 5)},${formatSci(r.muen_rho, 3)},${r.source}`
                : `${formatSci(r.energy_MeV * factor, 5)},${formatSci(r.muen_rho, 3)}`
            )
          ];
          filename = `MCMEG_${mat.id}_${state.energyUnit}_v${prov.dsVer}.csv`;
        }

        const blob = new Blob([rows.join("\n")], { type: "text/csv;charset=utf-8;" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = filename;
        a.click();
        URL.revokeObjectURL(url);
      });
    }

    if (btnAscii) {
      btnAscii.addEventListener("click", () => {
        const mat = getActiveMat();
        const text = generateAsciiTable(mat, state.energyUnit);
        const blob = new Blob([text], { type: "text/plain;charset=utf-8;" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        const dbVer = (DB.metadata && DB.metadata.version) || "1.0";
        const effDs = getEffectiveTableDataset();
        const isMuRhoTable = effDs.startsWith("murho_");
        if (state.compareMode) {
          const matA = getPrimaryActiveMaterial();
          const matB = getCompareTargetMaterial();
          a.download = isMuRhoTable
            ? `Ref_${effDs}_Compare_${matA.id}_${matB.id}_ASCII.txt`
            : `MCMEG_Compare_${matA.id}_${matB.id}_v${dbVer}_ASCII.txt`;
        } else if (isMuRhoTable) {
          a.download = `Ref_${effDs}_${mat.id}_ASCII.txt`;
        } else {
          const prov = getDatasetProvenance(mat);
          a.download = `MCMEG_${mat.id}_v${prov.dsVer}_ASCII.txt`;
        }
        a.click();
        URL.revokeObjectURL(url);
      });
    }

    const btnCopyCitation = document.getElementById("btn-copy-citation");
    if (btnCopyCitation) {
      btnCopyCitation.addEventListener("click", async () => {
        const citEl = document.getElementById("zenodo-citation-text");
        if (!citEl) return;
        try {
          await navigator.clipboard.writeText(citEl.textContent.trim());
          const orig = btnCopyCitation.textContent;
          btnCopyCitation.textContent = "✓ Citation Copied!";
          setTimeout(() => {
            btnCopyCitation.textContent = orig;
          }, 1800);
        } catch (_) {}
      });
    }

    const btnCopyBibtex = document.getElementById("btn-copy-bibtex");
    if (btnCopyBibtex) {
      btnCopyBibtex.addEventListener("click", async () => {
        const bib = document.getElementById("bibtex-code").textContent;
        try {
          await navigator.clipboard.writeText(bib);
          const orig = btnCopyBibtex.textContent;
          btnCopyBibtex.textContent = "✓ BibTeX Copied!";
          setTimeout(() => {
            btnCopyBibtex.textContent = orig;
          }, 1800);
        } catch (_) {}
      });
    }
  }

  // Initialize Event Listeners
  function init() {
    applyTheme();
    applyAccessibilitySettings();

    const a11yWrap = document.getElementById("a11y-control-wrap");
    const btnA11yToggle = document.getElementById("btn-a11y-toggle");
    const a11yPopover = document.getElementById("a11y-popover");
    const btnA11yReset = document.getElementById("btn-a11y-reset");
    const chkA11yColorblind = document.getElementById("chk-a11y-colorblind");
    const chkA11yContrast = document.getElementById("chk-a11y-contrast");

    const closeA11yPopover = () => {
      if (a11yPopover && btnA11yToggle) {
        a11yPopover.classList.add("hidden");
        btnA11yToggle.setAttribute("aria-expanded", "false");
      }
    };

    if (btnA11yToggle && a11yPopover) {
      btnA11yToggle.addEventListener("click", (e) => {
        e.stopPropagation();
        const isHidden = a11yPopover.classList.contains("hidden");
        a11yPopover.classList.toggle("hidden", !isHidden);
        btnA11yToggle.setAttribute("aria-expanded", String(isHidden));
      });
      document.addEventListener("click", (e) => {
        if (a11yWrap && !a11yWrap.contains(e.target)) {
          closeA11yPopover();
        }
      });
      document.addEventListener("keydown", (e) => {
        if (e.key === "Escape") closeA11yPopover();
      });
    }

    document.querySelectorAll("[data-a11y-font]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.a11yFontScale = btn.getAttribute("data-a11y-font");
        applyAccessibilitySettings();
        if (state.selectedId) renderLogLogChart();
      });
    });

    if (chkA11yColorblind) {
      chkA11yColorblind.addEventListener("change", (e) => {
        state.a11yColorblind = e.target.checked;
        applyAccessibilitySettings();
        renderMaterialSelector();
        if (state.selectedId) renderLogLogChart();
      });
    }

    if (chkA11yContrast) {
      chkA11yContrast.addEventListener("change", (e) => {
        state.a11yContrast = e.target.checked;
        applyAccessibilitySettings();
        if (state.selectedId) renderLogLogChart();
      });
    }

    if (btnA11yReset) {
      btnA11yReset.addEventListener("click", () => {
        state.a11yFontScale = "100";
        state.a11yColorblind = false;
        state.a11yContrast = false;
        applyAccessibilitySettings();
        renderMaterialSelector();
        if (state.selectedId) renderLogLogChart();
      });
    }

    const btnTheme = document.getElementById("btn-theme-toggle");
    if (btnTheme) {
      btnTheme.addEventListener("click", () => {
        state.darkMode = !state.darkMode;
        applyTheme();
        if (state.selectedId) {
          renderLogLogChart();
        }
      });
    }

    const btnMobileNavToggle = document.getElementById("btn-mobile-nav-toggle");
    const mainNavMenu = document.getElementById("main-nav-menu");
    const mobileNavChevron = document.getElementById("mobile-nav-chevron");
    if (btnMobileNavToggle && mainNavMenu) {
      btnMobileNavToggle.addEventListener("click", () => {
        const isHidden = mainNavMenu.classList.contains("hidden");
        if (isHidden) {
          mainNavMenu.classList.remove("hidden");
          mainNavMenu.classList.add("flex");
          if (mobileNavChevron) mobileNavChevron.textContent = "▲";
          btnMobileNavToggle.setAttribute("aria-expanded", "true");
        } else {
          mainNavMenu.classList.add("hidden");
          mainNavMenu.classList.remove("flex");
          if (mobileNavChevron) mobileNavChevron.textContent = "▼";
          btnMobileNavToggle.setAttribute("aria-expanded", "false");
        }
      });
    }

    document
      .getElementById("nav-tab-explorer")
      .addEventListener("click", () => switchMainTab("explorer"));
    document
      .getElementById("nav-tab-catalog")
      .addEventListener("click", () => switchMainTab("catalog"));
    document
      .getElementById("nav-tab-comparison")
      .addEventListener("click", () => switchMainTab("comparison"));
    document
      .getElementById("nav-tab-methodology")
      .addEventListener("click", () => switchMainTab("methodology"));

    // Collapsible table bars (Material Constants, etc.)
    document.querySelectorAll("[data-accordion-target]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const targetId = btn.getAttribute("data-accordion-target");
        const targetEl = document.getElementById(targetId);
        const chevron = btn.querySelector("[data-accordion-chevron]");
        if (!targetEl) return;

        const isHidden = targetEl.classList.contains("hidden");
        targetEl.classList.toggle("hidden", !isHidden);
        btn.setAttribute("aria-expanded", String(isHidden));
        if (chevron) {
          chevron.textContent = isHidden ? "▲" : "▼";
        }
      });
    });

    document.getElementById("cat-btn-elemental").addEventListener("click", () => {
      state.category = "elemental";
      renderMaterialSelector();
    });

    document.getElementById("cat-btn-tissues").addEventListener("click", () => {
      state.category = "tissues";
      renderMaterialSelector();
    });

    const btnViewList = document.getElementById("view-btn-list");
    const btnViewPt = document.getElementById("view-btn-periodic");
    btnViewList.addEventListener("click", () => {
      state.selectorView = "list";
      btnViewList.className = "px-2 py-0.5 rounded text-[11px] font-semibold bg-slate-900 text-white";
      btnViewPt.className = "px-2 py-0.5 rounded text-[11px] font-medium text-slate-600 hover:bg-slate-200";
      renderMaterialSelector();
    });
    btnViewPt.addEventListener("click", () => {
      state.selectorView = "periodic";
      btnViewPt.className = "px-2 py-0.5 rounded text-[11px] font-semibold bg-slate-900 text-white";
      btnViewList.className = "px-2 py-0.5 rounded text-[11px] font-medium text-slate-600 hover:bg-slate-200";
      renderMaterialSelector();
    });

    const searchInput = document.getElementById("material-search-input");
    searchInput.addEventListener("input", (e) => {
      state.searchQuery = e.target.value;
      if (state.selectorView === "periodic" && state.searchQuery.trim() !== "") {
        state.selectorView = "list";
      }
      renderMaterialSelector();
    });

    document.querySelectorAll("[data-unit-btn]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.energyUnit = btn.getAttribute("data-unit-btn");
        document.querySelectorAll("[data-unit-btn]").forEach((b) => {
          const isCurrent = b.getAttribute("data-unit-btn") === state.energyUnit;
          b.className = isCurrent
            ? "px-2 py-0.5 sm:px-2.5 sm:py-1 rounded text-[11px] sm:text-xs font-mono-sci font-bold bg-slate-900 text-amber-400 shadow-sm"
            : "px-2 py-0.5 sm:px-2.5 sm:py-1 rounded text-[11px] sm:text-xs font-mono-sci font-medium text-slate-600 hover:bg-slate-200";
        });
        document.getElementById("interp-unit-badge").textContent = state.energyUnit;
        renderCompareSubbar();
        renderLogLogChart();
        renderDataTable();
      });
    });

    const reloadActiveMuRhoAndRefresh = async () => {
      const matsToLoad = [getPrimaryActiveMaterial()];
      if (state.compareMode) matsToLoad.push(getCompareTargetMaterial());
      const loaded = await ensureMuRhoLoadedForMaterials(matsToLoad);
      if (loaded) {
        renderCompareSubbar();
        renderLogLogChart();
        renderDataTable();
      }
    };

    document.querySelectorAll("[data-qty-btn]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.quantityMode = btn.getAttribute("data-qty-btn");
        state.tableDataset = "auto";
        state.showAllTableRows = false;
        state.interpolatedPoint = null;
        clearInterpolationResult();
        renderMaterialHeaderAndDetails();
        renderQuantityControlsBar();
        renderDatasetSourceBar();
        renderCompareSubbar();
        renderLogLogChart();
        renderDataTable();
        reloadActiveMuRhoAndRefresh();
      });
    });

    const bindMuRhoCheckbox = (elId, libProp) => {
      const el = document.getElementById(elId);
      if (!el) return;
      el.addEventListener("change", (e) => {
        state.muRhoLibs[libProp] = e.target.checked;
        state.interpolatedPoint = null;
        clearInterpolationResult();
        renderMaterialHeaderAndDetails();
        renderQuantityControlsBar();
        renderCompareSubbar();
        renderLogLogChart();
        renderDataTable();
        reloadActiveMuRhoAndRefresh();
      });
    };
    bindMuRhoCheckbox("chk-murho-nist", "nist");
    bindMuRhoCheckbox("chk-murho-epr14", "eprdata14");
    bindMuRhoCheckbox("chk-murho-epr25", "eprdata25");

    const selectTableDs = document.getElementById("select-table-dataset");
    if (selectTableDs) {
      selectTableDs.addEventListener("change", (e) => {
        state.tableDataset = e.target.value;
        state.showAllTableRows = false;
        renderDataTable();
        reloadActiveMuRhoAndRefresh();
      });
    }

    const btnTableShowAll = document.getElementById("btn-table-show-all");
    if (btnTableShowAll) {
      btnTableShowAll.addEventListener("click", () => {
        state.showAllTableRows = !state.showAllTableRows;
        renderDataTable();
      });
    }

    document.querySelectorAll("[data-source-btn]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.datasetSource = btn.getAttribute("data-source-btn");
        state.interpolatedPoint = null;
        clearInterpolationResult();
        renderDatasetSourceBar();
        renderMaterialHeaderAndDetails();
        renderCompareSubbar();
        renderLogLogChart();
        renderDataTable();
      });
    });

    // Compare with another material checkbox, category buttons, material select & sub-toolbar buttons
    const chkCompare = document.getElementById("chk-compare-mode");
    chkCompare.addEventListener("change", (e) => {
      state.compareMode = e.target.checked;
      state.interpolatedPoint = null;
      state.showAllTableRows = false;
      clearInterpolationResult();
      renderQuantityControlsBar();
      renderDatasetSourceBar();
      renderCompareSubbar();
      renderLogLogChart();
      renderDataTable();
      reloadActiveMuRhoAndRefresh();
    });

    const btnCompCatElem = document.getElementById("btn-compare-cat-elemental");
    const btnCompCatTiss = document.getElementById("btn-compare-cat-tissues");
    const selectCompMat = document.getElementById("select-compare-material");

    if (btnCompCatElem) {
      btnCompCatElem.addEventListener("click", () => {
        state.compareCategory = "elemental";
        const avail = DB.elementalMedia.find(
          (m) => m.status === "available" || (m.data && m.data.length > 0)
        );
        if (avail) state.compareTargetId = avail.id;
        state.interpolatedPoint = null;
        clearInterpolationResult();
        renderDatasetSourceBar();
        renderCompareSubbar();
        renderLogLogChart();
        renderDataTable();
        reloadActiveMuRhoAndRefresh();
      });
    }

    if (btnCompCatTiss) {
      btnCompCatTiss.addEventListener("click", () => {
        state.compareCategory = "tissues";
        const avail = DB.tissuesAndCompounds.find(
          (m) => m.status === "available" || (m.data && m.data.length > 0)
        );
        if (avail) state.compareTargetId = avail.id;
        state.interpolatedPoint = null;
        clearInterpolationResult();
        renderDatasetSourceBar();
        renderCompareSubbar();
        renderLogLogChart();
        renderDataTable();
        reloadActiveMuRhoAndRefresh();
      });
    }

    if (selectCompMat) {
      selectCompMat.addEventListener("change", async (e) => {
        const targetId = e.target.value;
        const targetMat = getMaterialById(targetId);
        if (targetMat) {
          await tryLoadCsvForMaterial(targetMat);
        }
        state.compareTargetId = targetId;
        state.interpolatedPoint = null;
        clearInterpolationResult();
        renderDatasetSourceBar();
        renderCompareSubbar();
        renderLogLogChart();
        renderDataTable();
        reloadActiveMuRhoAndRefresh();
      });
    }

    document.getElementById("btn-compare-overlay").addEventListener("click", () => {
      state.comparePlotType = "overlay";
      state.interpolatedPoint = null;
      clearInterpolationResult();
      renderCompareSubbar();
      renderLogLogChart();
    });

    document.getElementById("btn-compare-ratio").addEventListener("click", () => {
      state.comparePlotType = "ratio";
      state.interpolatedPoint = null;
      clearInterpolationResult();
      renderCompareSubbar();
      renderLogLogChart();
    });

    document.getElementById("btn-swap-ratio").addEventListener("click", () => {
      state.invertRatio = !state.invertRatio;
      state.interpolatedPoint = null;
      clearInterpolationResult();
      renderCompareSubbar();
      renderLogLogChart();
      renderDataTable();
    });

    // Axis & Region toggles
    document.getElementById("chk-show-mcmeg-region").addEventListener("change", (e) => {
      state.showMcmegRegion = e.target.checked;
      renderLogLogChart();
    });
    document.getElementById("chk-log-axes").addEventListener("change", (e) => {
      state.logScaleX = e.target.checked;
      state.logScaleY = e.target.checked;
      renderLogLogChart();
    });

    // Interpolation calculator
    document
      .getElementById("btn-run-interp")
      .addEventListener("click", runLogLogInterpolation);
    document
      .getElementById("interp-energy-input")
      .addEventListener("keydown", (e) => {
        if (e.key === "Enter") runLogLogInterpolation();
      });

    // Table format toggle (HTML vs ASCII)
    const btnTabHtml = document.getElementById("btn-table-html");
    const btnTabAscii = document.getElementById("btn-table-ascii");
    btnTabHtml.addEventListener("click", () => {
      state.tableView = "html";
      btnTabHtml.className = "px-2 py-1 sm:px-3 sm:py-1 rounded-md text-[10px] sm:text-xs font-semibold bg-slate-900 text-white";
      btnTabAscii.className = "px-2 py-1 sm:px-3 sm:py-1 rounded-md text-[10px] sm:text-xs font-medium text-slate-600 hover:bg-slate-200";
      renderDataTable();
    });
    btnTabAscii.addEventListener("click", () => {
      state.tableView = "ascii";
      btnTabAscii.className = "px-2 py-1 sm:px-3 sm:py-1 rounded-md text-[10px] sm:text-xs font-semibold bg-slate-900 text-white";
      btnTabHtml.className = "px-2 py-1 sm:px-3 sm:py-1 rounded-md text-[10px] sm:text-xs font-medium text-slate-600 hover:bg-slate-200";
      renderDataTable();
    });

    // Table energy filter
    document.getElementById("table-filter-input").addEventListener("input", (e) => {
      state.tableEnergyFilter = e.target.value;
      renderDataTable();
    });

    setupExportButtons();
    setupSubKeVAccess();
    restoreSubKeVFromSession();
    renderReferenceComparisonValues();
    renderCatalogTables();
    renderMaterialSelector();

    const footerVerEl = document.getElementById("footer-db-version");
    const footerDateEl = document.getElementById("footer-db-updated");
    if (footerVerEl && DB.metadata && DB.metadata.version) {
      footerVerEl.textContent = `MCMEG Database v${DB.metadata.version}`;
    }
    if (footerDateEl && DB.metadata && DB.metadata.releaseDate) {
      footerDateEl.textContent = `Updated ${DB.metadata.releaseDate}`;
    }

    // Expandable footer Flag Counter pill & popover
    const footerCounter = document.querySelector("footer .footer-counter");
    if (footerCounter) {
      const counterBtn = footerCounter.querySelector(".footer-counter-btn");
      const counterMinBtn = footerCounter.querySelector(".footer-counter-min");
      if (counterBtn) {
        const setCounterOpen = (open) => {
          footerCounter.classList.toggle("is-open", open);
          counterBtn.setAttribute("aria-expanded", String(open));
        };
        counterBtn.addEventListener("click", (e) => {
          e.stopPropagation();
          setCounterOpen(!footerCounter.classList.contains("is-open"));
        });
        if (counterMinBtn) {
          counterMinBtn.addEventListener("click", (e) => {
            e.stopPropagation();
            setCounterOpen(false);
          });
        }
        document.addEventListener("click", (e) => {
          if (footerCounter.classList.contains("is-open") && !footerCounter.contains(e.target)) {
            setCounterOpen(false);
          }
        });
        document.addEventListener("keydown", (e) => {
          if (e.key === "Escape" && footerCounter.classList.contains("is-open")) {
            setCounterOpen(false);
            counterBtn.focus();
          }
        });
      }
    }

    let resizeTimer;
    window.addEventListener("resize", () => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        if (state.mainTab === "explorer" && state.selectedId) {
          renderLogLogChart();
        }
      }, 150);
    });
  }

  document.addEventListener("DOMContentLoaded", init);
})();
