(() => {
  "use strict";
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
  const state = { local: true, csrf: "", setupRequired: false, settings: {}, items: [], references: [],
    detected: [], sourceCanvas: null, sourceFile: null, sourceFiles: [], sourceCanvases: [], activeSourceIndex: 0,
    reference: null, currentView: "recommend", controlsTimer: null, region: null,
    nightDirty: false, clockBackgroundSaving: false, recommendationContext: "", seenOutfits: [],
    display: null, screenWakeLock: null, screenWakeLockRequesting: false };
  const categories = ["top", "knitwear", "trousers", "shorts", "skirt", "dress", "outerwear", "shoes", "accessory"];
  const categoryRoles = {
    top: "base", knitwear: "mid", trousers: "bottom", shorts: "bottom", skirt: "bottom",
    dress: "dress", outerwear: "outer", shoes: "shoes", accessory: "accessory"
  };
  const categoryLabels = {
    top: "Tops", knitwear: "Knitwear", trousers: "Trousers", shorts: "Shorts",
    skirt: "Skirts", dress: "Dresses", outerwear: "Outerwear", shoes: "Shoes", accessory: "Accessories"
  };
  const styles = ["casual", "smart", "formal", "streetwear", "sporty", "outdoor", "minimalist", "heritage", "bohemian", "elegant", "preppy", "workwear", "athleisure", "vintage", "grunge", "quiet luxury", "business casual", "gorpcore", "skater", "y2k", "classic"];
  const patterns = ["solid", "subtle texture", "striped", "checked", "floral", "graphic", "colourblock", "patterned", "polka dot", "abstract", "camouflage", "animal print", "herringbone", "pinstripe", "paisley", "unknown"];
  const materials = ["unknown", "cotton", "denim", "linen", "wool", "knit", "cashmere", "tweed", "leather", "suede", "silk", "satin", "technical", "nylon", "polyester", "fleece", "canvas", "corduroy", "flannel", "acrylic", "viscose", "rayon", "modal", "elastane", "synthetic"];
  const fits = ["slim", "regular", "relaxed", "oversized"];
  const layers = ["base", "mid", "outer", "bottom", "dress", "shoes", "accessory"];
  const seasonList = ["spring", "summer", "autumn", "winter"];
  const labels = { base: "Base top", mid: "Mid layer", outer: "Outer layer", bottom: "Bottom", dress: "Dress", shoes: "Shoes", accessory: "Accessory" };
  let toastTimer;

  const esc = value => String(value ?? "").replace(/[&<>'"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;" }[c]));
  const title = value => String(value || "").replace(/(^|\s)\S/g, c => c.toUpperCase());
  const icon = name => `<svg aria-hidden="true"><use href="#i-${name}"/></svg>`;
  const optionList = (values, selected, labelMap = labels) => values.map(v => `<option value="${esc(v)}" ${v === selected ? "selected" : ""}>${esc(labelMap[v] || title(v))}</option>`).join("");
  const paletteHTML = colors => (colors || []).map(c => `<span style="background:${esc(c)}" title="${esc(c)}"></span>`).join("");

  function toast(message, error = false) {
    const el = $("#toast"); el.textContent = message; el.style.background = error ? "#8d3934" : "#202a24";
    el.classList.add("visible"); clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove("visible"), error ? 5500 : 3300);
  }

  async function api(path, options = {}) {
    const config = { credentials: "same-origin", ...options, headers: { ...(options.headers || {}) } };
    if (config.body && typeof config.body !== "string" && !(config.body instanceof FormData)) config.body = JSON.stringify(config.body);
    if (config.body && !(config.body instanceof FormData)) config.headers["Content-Type"] = "application/json";
    if (["POST", "PUT", "PATCH", "DELETE"].includes((config.method || "GET").toUpperCase())) config.headers["X-CSRF-Token"] = state.csrf;
    const response = await fetch(path, config);
    let data = {};
    try { data = await response.json(); } catch (_) { data = { error: `Server returned ${response.status}` }; }
    if (!response.ok) {
      const error = new Error(data.error || `Request failed (${response.status})`); error.status = response.status; error.data = data;
      if (response.status === 401 && !state.local && !path.includes("/auth/login")) showAuth(false);
      throw error;
    }
    return data;
  }

  function updateClock() {
    const now = new Date();
    $("#clock-time").textContent = now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false });
    $("#clock-date").textContent = now.toLocaleDateString([], { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  }

  function applyClockBackground(mode = "photo") {
    const black = mode === "black";
    $("#clock-screen").classList.toggle("black-clock", black);
    if (!state.clockBackgroundSaving) $("#black-clock-toggle").checked = black;
    $("#clock-background-status").textContent = black ? "Pure black · white time and date" : "Mountain photograph";
    $("meta[name=theme-color]").content = black ? "#000000" : "#151713";
  }

  function showClockControls() {
    $("#clock-controls").classList.add("visible"); document.body.classList.add("controls-visible");
    clearTimeout(state.controlsTimer);
    state.controlsTimer = setTimeout(() => { $("#clock-controls").classList.remove("visible"); document.body.classList.remove("controls-visible"); }, 6500);
  }

  function showClock() {
    $("#wardrobe-screen").hidden = true; $("#auth-screen").hidden = true; $("#clock-screen").hidden = false;
    updateClock(); showClockControls();
  }

  async function showWardrobe(view = "recommend") {
    $("#clock-screen").hidden = true; $("#auth-screen").hidden = true; $("#wardrobe-screen").hidden = false;
    $("#back-clock").hidden = !state.local;
    switchView(view);
    await Promise.all([loadItems(), loadReferences(), refreshSettings()]);
  }

  function switchView(view) {
    state.currentView = view;
    $$(".app-view").forEach(el => el.classList.toggle("active", el.id === `view-${view}`));
    $$(".nav-button").forEach(el => el.classList.toggle("active", el.dataset.view === view));
    $("#wardrobe-screen").scrollTo({ top: 0, behavior: "instant" });
    if (view === "references") loadReferences().catch(e => toast(e.message, true));
    if (view === "favorites") loadFavorites().catch(e => toast(e.message, true));
    if (view === "settings") refreshSettings().catch(e => toast(e.message, true));
  }

  function showAuth(setup) {
    state.setupRequired = setup;
    $("#clock-screen").hidden = true; $("#wardrobe-screen").hidden = true; $("#auth-screen").hidden = false;
    $("#auth-title").textContent = setup ? "Create your password" : "Welcome back";
    $("#auth-eyebrow").textContent = setup ? "First-run setup" : "Private wardrobe";
    $("#auth-description").textContent = setup ? "Choose a website password of at least 10 characters. This is separate from your Raspberry Pi login." : "Log in to manage the wardrobe on your local network.";
    $("#auth-submit").textContent = setup ? "Create password and continue" : "Log in";
    $("#auth-confirm-label").hidden = !setup; $("#auth-confirm").required = setup;
    $("#auth-password").autocomplete = setup ? "new-password" : "current-password";
    $("#auth-error").textContent = ""; $("#auth-form").reset(); setTimeout(() => $("#auth-password").focus(), 50);
  }

  async function loadItems() {
    const query = $("#wardrobe-search").value.trim(), category = $("#category-filter").value;
    const data = await api(`/api/items?q=${encodeURIComponent(query)}&category=${encodeURIComponent(category)}`);
    state.items = data.items; renderWardrobe();
  }

  function renderWardrobe() {
    $("#wardrobe-count").textContent = `${state.items.length} ${state.items.length === 1 ? "piece" : "pieces"}${$("#wardrobe-search").value || $("#category-filter").value ? " matching this view" : " in your collection"}`;
    const grid = $("#wardrobe-grid");
    if (!state.items.length) {
      grid.innerHTML = `<div class="empty-state" style="grid-column:1/-1"><div class="empty-icon">${icon("shirt")}</div><h2>${$("#wardrobe-search").value ? "No matching pieces" : "Your wardrobe is ready for its first piece"}</h2><p>${$("#wardrobe-search").value ? "Try another category or search term." : "Photograph several garments together, review the cut-outs on your PC, then confirm the upload."}</p><button class="primary-button" data-go="import">${icon("plus")}Add clothing</button></div>`;
      bindGoButtons(grid); return;
    }
    grid.innerHTML = state.items.map(item => `<button class="clothing-card" data-item-id="${item.id}" aria-label="Edit ${esc(item.name)}"><div class="clothing-image checkerboard"><img src="${item.image_url}" alt="${esc(item.name)}" loading="lazy"></div><div class="clothing-card-info"><h3>${esc(item.name)}</h3><p>${esc(item.style)} · ${esc(item.category)} · ${esc(item.fit)} fit</p><div class="mini-palette">${paletteHTML(item.colors)}</div></div></button>`).join("");
    $$(".clothing-card", grid).forEach(button => button.addEventListener("click", () => openEdit(button.dataset.itemId)));
  }

  function bindGoButtons(root = document) { $$("[data-go]", root).forEach(button => button.addEventListener("click", () => switchView(button.dataset.go))); }

  function attributeFields(item, prefix = "edit") {
    return `<label>Name<input data-field="name" maxlength="100" value="${esc(item.name)}" required></label>
      <label>Category<select data-field="category">${optionList(categories, item.category, categoryLabels)}</select><small class="field-help">Use the item name for the exact type, e.g. “Black hoodie” or “Grey pullover”.</small></label>
      <label>Outfit role<select data-field="layer">${optionList(layers, item.layer)}</select></label>
      <label>Style<select data-field="style">${optionList(styles, item.style)}</select></label>
      <label>Material<select data-field="material">${optionList(materials, item.material)}</select></label>
      <label>Pattern<select data-field="pattern">${optionList(patterns, item.pattern)}</select></label>
      <label>Fit / silhouette<select data-field="fit">${optionList(fits, item.fit)}</select></label>
      <label>Cut<input data-field="cut" maxlength="30" value="${esc(item.cut)}" placeholder="standard, cropped, wide…"></label>
      <label>Formality<select data-field="formality">${[1,2,3,4,5].map(n => `<option value="${n}" ${Number(item.formality) === n ? "selected" : ""}>${n} · ${["Very casual","Casual","Smart","Dressy","Formal"][n-1]}</option>`).join("")}</select></label>
      <label>Warmth<select data-field="warmth">${[1,2,3,4,5].map(n => `<option value="${n}" ${Number(item.warmth) === n ? "selected" : ""}>${n} · ${["Very light","Light","Medium","Warm","Very warm"][n-1]}</option>`).join("")}</select></label>
      <label>Primary colour<input type="color" data-field="primary_color" value="${esc(item.primary_color || item.colors[0])}"></label>
      <label>Seasons<select data-field="seasons" multiple size="4">${seasonList.map(s => `<option value="${s}" ${(item.seasons || []).includes(s) ? "selected" : ""}>${title(s)}</option>`).join("")}</select></label>`;
  }

  function readFields(root, original = {}) {
    const result = { ...original };
    $$("[data-field]", root).forEach(input => {
      const field = input.dataset.field;
      if (field === "seasons") result.seasons = [...input.selectedOptions].map(o => o.value);
      else if (["formality", "warmth"].includes(field)) result[field] = Number(input.value);
      else if (field === "primary_color") { result.primary_color = input.value; result.colors = [input.value, ...(original.colors || []).slice(1)]; }
      else result[field] = input.value;
    });
    return result;
  }

  function openEdit(itemId) {
    const item = state.items.find(i => i.id === itemId); if (!item) return;
    $("#edit-id").value = item.id; $("#edit-image").src = item.image_url; $("#edit-image").alt = item.name;
    $("#edit-title").textContent = item.name; $("#edit-fields").innerHTML = attributeFields(item);
    $("#edit-fields [data-field=category]").addEventListener("change", event => {
      const defaultRole = categoryRoles[event.target.value];
      if (defaultRole) $("#edit-fields [data-field=layer]").value = defaultRole;
    });
    $("#edit-modal").hidden = false;
  }

  async function saveEdit(event) {
    event.preventDefault();
    const id = $("#edit-id").value, item = state.items.find(i => i.id === id); if (!item) return;
    const metadata = readFields($("#edit-fields"), item);
    if (!metadata.seasons.length) return toast("Choose at least one season.", true);
    try { await api(`/api/items/${id}`, { method: "PUT", body: metadata }); state.seenOutfits = []; $("#edit-modal").hidden = true; toast("Clothing details saved."); await loadItems(); }
    catch (e) { toast(e.message, true); }
  }

  async function deleteCurrentItem() {
    const id = $("#edit-id").value, item = state.items.find(i => i.id === id); if (!item) return;
    if (!confirm(`Delete “${item.name}” and its saved image? This cannot be undone.`)) return;
    try { await api(`/api/items/${id}`, { method: "DELETE" }); state.seenOutfits = []; $("#edit-modal").hidden = true; toast("Item deleted."); await loadItems(); }
    catch (e) { toast(e.message, true); }
  }

  function processingProgress(value, message) {
    $("#processing-status").hidden = false; $("#processing-title").textContent = message;
    $("#processing-detail").textContent = `${Math.round(value * 100)}% · Local browser processing; no photograph is being uploaded.`;
  }

  async function processSelectedPhotos(files = state.sourceFiles) {
    const selected = Array.from(files || []).filter(file => file);
    if (!selected.length) return;
    if (selected.length > 16) return toast("Choose up to 16 photos at a time.", true);
    const tooLarge = selected.filter(file => file.size > 25 * 1024 * 1024);
    if (tooLarge.length) return toast(`These photos exceed 25 MB: ${tooLarge.map(file => file.name).join(", ")}`, true);

    resetReview(false);
    state.sourceFiles = selected;
    state.sourceCanvases = [];
    state.activeSourceIndex = 0;
    state.sourceFile = selected[0];
    const failures = [];
    $("#import-start").hidden = true;
    $("#import-review").hidden = true;
    $("#processing-status").hidden = false;

    for (let index = 0; index < selected.length; index += 1) {
      const file = selected[index];
      try {
        $("#processing-title").textContent = `Processing photo ${index + 1} of ${selected.length}: ${file.name}`;
        const result = await WardrobeProcessor.processPhoto(
          file,
          { sensitivity: Number($("#sensitivity").value) },
          (value, message) => {
            const overall = (index + value) / selected.length;
            processingProgress(overall, `${file.name}: ${message}`);
            $("#processing-title").textContent = `Photo ${index + 1} of ${selected.length}: ${file.name}`;
            $("#processing-detail").textContent = `${Math.round(overall * 100)}% · ${message} · local browser processing`;
          }
        );
        const source = { name: file.name, canvas: result.sourceCanvas };
        state.sourceCanvases.push(source);
        state.sourceCanvas = result.sourceCanvas;
        for (const item of result.items) {
          state.detected.push({ ...item, sourceCanvas: result.sourceCanvas, sourceName: file.name });
        }
      } catch (error) {
        failures.push(`${file.name}: ${error.message}`);
      }
    }

    $("#processing-status").hidden = true;
    if (!state.detected.length) {
      $("#import-start").hidden = false;
      $("#photo-input").value = "";
      toast(failures[0] || "No clothing items were found in the selected photos.", true);
      return;
    }
    state.activeSourceIndex = Math.max(0, state.sourceCanvases.length - 1);
    renderSourcePhotoOptions();
    $("#import-review").hidden = false;
    renderDetected();
    if (failures.length) {
      toast(`${state.detected.length} item(s) ready. ${failures.length} photo(s) could not be processed; see the review message.`, true);
      $("#detection-message").textContent = `Processed ${selected.length - failures.length} of ${selected.length} photos. ${failures.join(" | ")} Review all detected pieces before uploading.`;
    }
  }

  function renderSourcePhotoOptions() {
    const select = $("#source-photo-select");
    select.innerHTML = state.sourceCanvases.map((source, index) =>
      `<option value="${index}" ${index === state.activeSourceIndex ? "selected" : ""}>${esc(source.name)}</option>`
    ).join("");
    select.disabled = state.sourceCanvases.length < 1;
  }

  function updateConfirmState() {
    const overLimit = state.detected.length > 24;
    const warningsNeedReview = state.detected.some(item => item.warnings.length && item.acknowledged !== true);
    const ready = state.detected.length > 0 && !overLimit && !warningsNeedReview;
    $("#confirm-upload").disabled = $("#confirm-upload-bottom").disabled = !ready;
    if (overLimit) {
      $("#detection-message").textContent = `This batch contains ${state.detected.length} pieces. The Pi accepts up to 24 at once; discard extras or split your photos into a second import.`;
    } else if (warningsNeedReview) {
      $("#detection-message").textContent = "Inspect each warned region and tick its acknowledgement before upload. Reselect or discard anything uncertain.";
    } else if (state.detected.some(item => item.warnings.length)) {
      $("#detection-message").textContent = "All warnings have been acknowledged. Check the names and attributes, then confirm the reviewed pieces.";
    }
  }

  function renderDetected() {
    const count = state.detected.length, warnings = state.detected.filter(i => i.warnings.length).length;
    $("#detection-summary").textContent = `${count} ${count === 1 ? "item" : "items"} ready for review`;
    $("#detection-message").textContent = warnings ? `${warnings} ${warnings === 1 ? "item needs" : "items need"} a careful check. Nothing has been sent to the Pi.` : "Inspect the cut-outs against your original. Add anything missed and correct suggestions; nothing has been sent to the Pi.";
    $("#detected-grid").innerHTML = state.detected.map((item, index) => `<article class="detected-card ${item.warnings.length ? "warning" : ""}" data-index="${index}"><div class="detected-preview checkerboard"><span class="detected-number">ITEM ${index + 1} · ${Math.round(item.confidence * 100)}% suggestion · ${esc(item.sourceName || "Photo")}</span><img src="${item.image}" alt="Isolated item ${index + 1} with transparent background">${item.warnings.length ? `<div class="detected-warning">${esc(item.warnings.join(" "))}</div>` : ""}</div><div class="detected-fields"><div class="detected-title-row"><input data-field="name" aria-label="Item name" value="${esc(item.metadata.name)}" maxlength="100"></div><div class="form-grid two"><label>Category<select data-field="category">${optionList(categories, item.metadata.category, categoryLabels)}</select><small class="field-help">Use the item name for the exact type, e.g. “Black hoodie” or “Blue jeans”.</small></label><label>Outfit role<select data-field="layer">${optionList(layers, item.metadata.layer)}</select></label><label>Style<select data-field="style">${optionList(styles, item.metadata.style)}</select></label><label>Material<select data-field="material">${optionList(materials, item.metadata.material)}</select></label><label>Pattern<select data-field="pattern">${optionList(patterns, item.metadata.pattern)}</select></label><label>Fit<select data-field="fit">${optionList(fits, item.metadata.fit)}</select></label><label>Formality<select data-field="formality">${[1,2,3,4,5].map(n => `<option value="${n}" ${item.metadata.formality === n ? "selected" : ""}>${n}</option>`).join("")}</select></label><label>Warmth<select data-field="warmth">${[1,2,3,4,5].map(n => `<option value="${n}" ${item.metadata.warmth === n ? "selected" : ""}>${n}</option>`).join("")}</select></label></div><div class="detected-meta"><div class="mini-palette">${paletteHTML(item.metadata.colors)}</div><span>${item.width} × ${item.height} transparent PNG</span></div>${item.warnings.length ? `<label class="review-ack"><input type="checkbox" data-ack ${item.acknowledged ? "checked" : ""}> I inspected this region and corrected or accepted it</label>` : ""}<div class="detected-actions"><button class="text-button reselect" type="button">Reselect one garment</button><button class="text-button discard" type="button">Discard item</button></div></div></article>`).join("");
    $$(".detected-card").forEach(card => {
      const index = Number(card.dataset.index);
      $$("[data-field]", card).forEach(input => input.addEventListener("change", () => {
        const field = input.dataset.field; state.detected[index].metadata[field] = ["formality", "warmth"].includes(field) ? Number(input.value) : input.value;
        if (field === "category") {
          const role = categoryRoles[input.value];
          if (role) { state.detected[index].metadata.layer = role; $("[data-field=layer]", card).value = role; }
        }
      }));
      $(".discard", card).addEventListener("click", () => { state.detected.splice(index, 1); renderDetected(); });
      $(".reselect", card).addEventListener("click", () => openRegionSelector(index));
      const acknowledgement = $("[data-ack]", card);
      if (acknowledgement) acknowledgement.addEventListener("change", () => { state.detected[index].acknowledged = acknowledgement.checked; updateConfirmState(); });
    });
    updateConfirmState();
  }

  function resetReview(showStart = true) {
    state.detected = []; state.sourceCanvas = null; state.sourceCanvases = []; state.activeSourceIndex = 0;
    $("#detected-grid").innerHTML = ""; $("#import-review").hidden = true;
    if (showStart) { state.sourceFile = null; state.sourceFiles = []; $("#photo-input").value = ""; $("#import-start").hidden = false; $("#processing-status").hidden = true; }
  }

  function cancelImport() {
    // Deliberately no API call: cancelling cannot transfer either the source or any cut-outs.
    resetReview(true); toast("Import cancelled. Nothing was sent to the Pi.");
  }

  async function confirmImport() {
    if (!state.detected.length) return;
    if (state.detected.length > 24) return toast("Confirm up to 24 clothing pieces at a time. Discard extras or split this into another import.", true);
    if (!state.detected.every(item => !item.warnings.length || item.acknowledged === true)) return toast("Inspect and acknowledge every warned region first.", true);
    const buttons = [$("#confirm-upload"), $("#confirm-upload-bottom")]; buttons.forEach(b => b.disabled = true);
    const mask = document.createElement("div"); mask.className = "uploading-mask"; mask.textContent = "Uploading confirmed transparent PNGs…"; document.body.appendChild(mask);
    try {
      // Only these two fields exist. state.sourceCanvas / state.sourceFile are never included.
      const items = state.detected.map(item => ({ image: item.image, metadata: item.metadata }));
      const result = await api("/api/items/batch", { method: "POST", body: { items } });
      state.seenOutfits = []; resetReview(true); toast(`${result.count} confirmed ${result.count === 1 ? "item" : "items"} saved on the Pi.`); switchView("wardrobe"); await loadItems();
    } catch (e) { toast(e.message, true); buttons.forEach(b => b.disabled = false); }
    finally { mask.remove(); }
  }

  function openRegionSelector(replaceIndex = null) {
    const sourceCanvas = replaceIndex === null
      ? state.sourceCanvases[Number($("#source-photo-select").value)]?.canvas
      : state.detected[replaceIndex]?.sourceCanvas;
    if (!sourceCanvas) return toast("Choose a source photo first.", true);
    const modal = $("#region-modal"), canvas = $("#region-canvas");
    modal.hidden = false;
    const max = 1000, scale = Math.min(1, max / Math.max(sourceCanvas.width, sourceCanvas.height));
    canvas.width = Math.round(sourceCanvas.width * scale); canvas.height = Math.round(sourceCanvas.height * scale);
    canvas.getContext("2d").drawImage(sourceCanvas, 0, 0, canvas.width, canvas.height);
    state.region = { scale, start: null, current: null, replaceIndex, drawing: false, sourceCanvas, sourceName: replaceIndex === null ? state.sourceCanvases[Number($("#source-photo-select").value)]?.name : state.detected[replaceIndex]?.sourceName };
  }

  function regionPoint(event) {
    const canvas = $("#region-canvas"), rect = canvas.getBoundingClientRect();
    return { x: Math.max(0, Math.min(canvas.width, (event.clientX - rect.left) * canvas.width / rect.width)),
      y: Math.max(0, Math.min(canvas.height, (event.clientY - rect.top) * canvas.height / rect.height)) };
  }

  function drawRegion() {
    const canvas = $("#region-canvas"), ctx = canvas.getContext("2d"), region = state.region;
    ctx.drawImage(state.region.sourceCanvas, 0, 0, canvas.width, canvas.height);
    if (region.start && region.current) {
      const x = Math.min(region.start.x, region.current.x), y = Math.min(region.start.y, region.current.y);
      const w = Math.abs(region.current.x - region.start.x), h = Math.abs(region.current.y - region.start.y);
      ctx.fillStyle = "rgba(41,72,59,.14)"; ctx.fillRect(x, y, w, h);
      ctx.strokeStyle = "#fff"; ctx.lineWidth = 2; ctx.setLineDash([7, 5]); ctx.strokeRect(x, y, w, h); ctx.setLineDash([]);
    }
  }

  async function finishRegion(event) {
    const region = state.region; if (!region || !region.drawing) return;
    region.drawing = false; region.current = regionPoint(event); drawRegion();
    const rect = { x: Math.min(region.start.x, region.current.x) / region.scale, y: Math.min(region.start.y, region.current.y) / region.scale,
      w: Math.abs(region.current.x - region.start.x) / region.scale, h: Math.abs(region.current.y - region.start.y) / region.scale };
    if (rect.w < 20 || rect.h < 20) return toast("Draw a larger box around one garment.", true);
    $("#region-modal").hidden = true; $("#processing-status").hidden = false; $("#processing-title").textContent = "Separating your selected garment…";
    try {
      const item = await WardrobeProcessor.reselectRegion(region.sourceCanvas, rect, { sensitivity: Number($("#sensitivity").value) }, processingProgress);
      const preparedItem = { ...item, sourceCanvas: region.sourceCanvas, sourceName: region.sourceName || "Selected photo" };
      if (region.replaceIndex === null) state.detected.push(preparedItem); else state.detected[region.replaceIndex] = preparedItem;
      $("#processing-status").hidden = true; renderDetected(); toast("Selected garment separated locally. Check the new preview.");
    } catch (e) { $("#processing-status").hidden = true; toast(e.message, true); }
    state.region = null;
  }

  async function selectReference(file) {
    if (!file) return;
    try {
      $("#reference-placeholder").innerHTML = "<strong>Analysing locally…</strong>";
      const result = await WardrobeProcessor.analyseReference(file); state.reference = result;
      $("#reference-preview-image").src = result.image; $("#reference-preview-image").hidden = false; $("#reference-placeholder").hidden = true;
      $("#reference-image-data").value = result.image;
      $("#reference-aesthetic").value = result.aesthetic; $("#reference-fit").value = result.fit; $("#reference-layering").value = result.layering;
      $("#reference-formality").value = result.formality;
      $("#reference-notes").value = result.note;
      $("#reference-palette").innerHTML = result.palette.map(c => `<span class="palette-swatch" style="background:${c}" data-color="${c}" title="${c}"></span>`).join("");
      $("#save-reference").disabled = false;
    } catch (e) { state.reference = null; $("#save-reference").disabled = true; toast(e.message, true); }
  }

  async function saveReference(event) {
    event.preventDefault(); if (!state.reference) return;
    const payload = { name: $("#reference-name").value, image: state.reference.image,
      aesthetic: $("#reference-aesthetic").value, formality: Number($("#reference-formality").value),
      fit: $("#reference-fit").value, layering: $("#reference-layering").value,
      palette: state.reference.palette, contrast: state.reference.contrast, notes: $("#reference-notes").value, active: true };
    try { await api("/api/references", { method: "POST", body: payload }); state.reference = null; $("#reference-form").reset();
      $("#reference-preview-image").hidden = true; $("#reference-placeholder").hidden = false; $("#reference-placeholder").innerHTML = `${icon("reference")}<strong>Choose a reference photograph</strong><small>Analysed on this PC</small>`;
      $("#reference-palette").innerHTML = "<span class='muted'>Choose a photograph first</span>"; $("#save-reference").disabled = true;
      toast("Style reference saved. It now influences recommendations."); await loadReferences();
    } catch (e) { toast(e.message, true); }
  }

  async function loadReferences() {
    const data = await api("/api/references"); state.references = data.references;
    const select = $("#recommend-reference"), current = select.value;
    select.innerHTML = `<option value="">Active reference${state.references.find(r => r.active) ? `: ${esc(state.references.find(r => r.active).name)}` : " (none)"}</option>` + state.references.map(r => `<option value="${r.id}">${esc(r.name)}</option>`).join("");
    select.value = current;
    const list = $("#reference-list");
    if (!state.references.length) { list.innerHTML = `<div class="empty-state"><p>No references yet. Your wardrobe recommendations already work; references simply make them more personal.</p></div>`; return; }
    list.innerHTML = state.references.map(ref => `<article class="reference-card ${ref.active ? "active" : ""}"><div class="reference-thumb">${ref.image_url ? `<img src="${ref.image_url}" alt="${esc(ref.name)}">` : icon("reference")}</div><div><h3>${esc(ref.name)}</h3><p>${esc(title(ref.aesthetic))} · ${esc(ref.fit)} fit · formality ${ref.formality}<br>${esc(ref.notes)}</p><div class="mini-palette">${paletteHTML(ref.palette)}</div></div><div class="reference-card-actions">${ref.active ? `<span class="active-label">Active</span>` : `<button class="text-button activate-reference" data-id="${ref.id}">Use this</button>`}<button class="text-button delete-reference" data-id="${ref.id}" style="color:var(--danger)">Delete</button></div></article>`).join("");
    $$(".activate-reference", list).forEach(b => b.addEventListener("click", async () => { try { await api(`/api/references/${b.dataset.id}/activate`, { method: "POST", body: {} }); await loadReferences(); toast("Active style reference changed."); } catch (e) { toast(e.message, true); } }));
    $$(".delete-reference", list).forEach(b => b.addEventListener("click", async () => { if (!confirm("Delete this style reference? Wardrobe items are not affected.")) return; try { await api(`/api/references/${b.dataset.id}`, { method: "DELETE" }); await loadReferences(); } catch (e) { toast(e.message, true); } }));
  }

  async function recommend(event) {
    event.preventDefault();
    const button = $("#recommend-form button"); button.disabled = true; button.textContent = "Finding a good combination…";
    try {
      const temperature = $("#temperature").value === "" ? null : Number($("#temperature").value);
      const request = {
        occasion: $("#occasion").value,
        temperature,
        reference_id: $("#recommend-reference").value || state.references.find(reference => reference.active)?.id || null,
      };
      const contextKey = JSON.stringify([request.occasion, request.temperature, request.reference_id]);
      if (state.recommendationContext !== contextKey) {
        state.recommendationContext = contextKey;
        state.seenOutfits = [];
      }
      const fetchRecommendation = () => api("/api/outfits/recommend", {
        method: "POST",
        body: { ...request, exclude_item_sets: state.seenOutfits },
      });
      let result = await fetchRecommendation();
      if (!result.outfits.length && result.exhausted && state.seenOutfits.length) {
        state.seenOutfits = [];
        result = await fetchRecommendation();
        if (result.outfits.length) toast("You have tried every combination. Starting a fresh round.");
      }
      const outfit = result.outfits[0];
      if (outfit) state.seenOutfits.push(outfit.item_ids.slice().sort());
      renderOutfit(result);
    } catch (e) { toast(e.message, true); }
    finally { button.disabled = false; button.innerHTML = `${icon("spark")}Recommend an outfit`; }
  }

  function outfitCardHTML(outfit, favorite = false) {
    const pieces = outfit.layout.map(layout => {
      const item = outfit.items.find(i => i.id === layout.item_id);
      if (!item) return "";
      const fit = Math.min(layout.w / layout.width, layout.h / layout.height), w = layout.width * fit, h = layout.height * fit;
      const x = layout.x + (layout.w - w) / 2, y = layout.y + (layout.h - h) / 2;
      const caption = layout.caption ? `<span class="outfit-piece-label">${esc(layout.caption)}</span>` : "";
      return `<div class="outfit-piece" title="${esc(item.name)}" style="left:${x / 9}%;top:${y / 8.2}%;width:${w / 9}%;height:${h / 8.2}%;transform:rotate(${layout.angle}deg);z-index:2">${caption}<img src="${item.image_url}" alt="${esc(item.name)}"></div>`;
    }).join("");
    const factorNames = { style: "Style", silhouette: "Silhouette", layering: "Layers", material: "Texture", formality: "Formality", pattern: "Pattern" };
    const bars = outfit.factors ? Object.entries(factorNames).map(([key, label]) => `<div class="factor">${label}<div class="factor-track"><span style="width:${Math.round(outfit.factors[key] * 100)}%"></span></div></div>`).join("") : "";
    const rank = favorite ? `Saved ${new Date(outfit.created_at).toLocaleDateString()}` : `One combination · ${Math.round(outfit.score)}/100`;
    const heading = favorite ? "A combination you liked" : "A well-balanced combination";
    const explanation = favorite ? `Saved for ${esc(title(outfit.occasion || "casual"))}. You can come back to this combination whenever you like.` : esc(outfit.explanation);
    const scoreNote = favorite ? "This outfit is saved in your local wardrobe database." : `Ranked across nine factors. Colour contributes 8% and season/weather 6%; neither chooses the outfit alone.${outfit.reference_id ? " Your selected style reference was applied." : ""}`;
    const actions = favorite
      ? `<div class="favorite-card-actions"><span class="saved-label">${icon("check")}Saved to favorites</span><button class="danger-button remove-favorite" type="button" data-id="${outfit.id}" data-ids="${outfit.item_ids.join(",")}">${icon("trash")}Remove</button></div>`
      : `<div class="feedback-buttons"><button class="secondary-button feedback ${outfit.feedback_rating === 1 ? "selected" : ""}" type="button" data-rating="1" data-ids="${outfit.item_ids.join(",")}" aria-pressed="${outfit.feedback_rating === 1}">${icon("heart")}I like this</button><button class="secondary-button feedback ${outfit.feedback_rating === -1 ? "selected" : ""}" type="button" data-rating="-1" data-ids="${outfit.item_ids.join(",")}" aria-pressed="${outfit.feedback_rating === -1}">Not for me</button></div>`;
    return `<article class="outfit-card"><div class="outfit-card-grid"><div class="outfit-board">${pieces}</div><div class="outfit-details"><span class="outfit-rank">${rank}</span><h2>${heading}</h2><p class="outfit-explanation">${explanation}</p><div class="outfit-items-list">${outfit.items.map(item => `<span class="outfit-item-chip">${esc(item.name)}</span>`).join("")}</div>${bars ? `<div class="factor-bars">${bars}</div>` : ""}<div class="score-note">${scoreNote}</div>${actions}</div></div></article>`;
  }

  function renderOutfit(result) {
    const root = $("#outfit-results");
    const outfit = result.outfits[0];
    if (!outfit) {
      root.innerHTML = `<div class="empty-state"><h2>No complete outfit yet</h2><p>${esc(result.message || "Add more clothing to create a complete combination.")}</p><button class="primary-button" data-go="import">Add clothing</button></div>`;
      bindGoButtons(root);
      return;
    }
    root.innerHTML = outfitCardHTML(outfit);
    bindOutfitActions(root);
  }

  function bindOutfitActions(root) {
    $$(".feedback", root).forEach(button => button.addEventListener("click", async () => {
      const group = button.parentElement;
      const wasSelected = button.classList.contains("selected");
      const requestedRating = wasSelected ? 0 : Number(button.dataset.rating);
      $$(".feedback", group).forEach(option => { option.disabled = true; });
      try {
        const result = await api("/api/outfits/feedback", {
          method: "POST",
          body: {
            rating: requestedRating,
            item_ids: button.dataset.ids.split(","),
            context: { occasion: $("#occasion").value, temperature: $("#temperature").value === "" ? null : Number($("#temperature").value) },
          },
        });
        $$(".feedback", group).forEach(option => {
          const isSelected = Number(option.dataset.rating) === result.rating;
          option.classList.toggle("selected", isSelected);
          option.setAttribute("aria-pressed", String(isSelected));
        });
        toast(result.rating === 0 ? "Feedback cleared." : result.rating === 1 ? "Saved to favorites. Press again to undo." : "Feedback saved. Press again to clear it.");
      } catch (e) { toast(e.message, true); }
      finally { $$(".feedback", group).forEach(option => { option.disabled = false; }); }
    }));
  }

  async function loadFavorites() {
    const root = $("#favorite-outfits");
    const data = await api("/api/outfits/favorites");
    if (!data.favorites.length) {
      root.innerHTML = `<div class="empty-state"><div class="empty-icon">${icon("heart")}</div><h2>No favorite outfits yet</h2><p>When a recommendation feels right, press “I like this” to keep the combination here.</p><button class="secondary-button" data-go="recommend">Find an outfit</button></div>`;
      bindGoButtons(root);
      return;
    }
    root.innerHTML = data.favorites.map(outfit => outfitCardHTML(outfit, true)).join("");
    $$(".remove-favorite", root).forEach(button => button.addEventListener("click", async () => {
      button.disabled = true;
      try {
        await api(`/api/outfits/favorites/${button.dataset.id}`, { method: "DELETE" });
        const removedItemKey = button.dataset.ids.split(",").sort().join(",");
        const currentLike = $("#outfit-results .feedback[data-rating='1']");
        if (currentLike && currentLike.dataset.ids.split(",").sort().join(",") === removedItemKey) {
          currentLike.classList.remove("selected");
          currentLike.setAttribute("aria-pressed", "false");
        }
        await loadFavorites();
        toast("Removed from favorites.");
      } catch (e) { button.disabled = false; toast(e.message, true); }
    }));
  }

  async function refreshSettings() {
    const data = await api("/api/settings"); state.settings = data.settings;
    if (!state.nightDirty) {
      $("#night-start").value = state.settings.night_start;
      $("#night-target").value = state.settings.night_target;
      $("#night-reset").value = state.settings.night_reset;
      $("#night-mode").value = state.settings.night_mode;
    }
    $("#occasion").value = state.settings.occasion || "casual"; $("#temperature").value = state.settings.temperature ?? "";
    if (!state.clockBackgroundSaving) applyClockBackground(state.settings.clock_background || "photo");
    updateDisplayStatus(data.display);
    if (state.local) await refreshPCAccess();
    $("#pc-access-card").hidden = !state.local;
    $("#current-password").closest("label").hidden = state.setupRequired;
    $("#current-password").required = !state.setupRequired;
    $("#password-form button").textContent = state.setupRequired ? "Create website password" : "Change website password";
  }

  async function syncScreenWakeLock(display) {
    state.display = display;
    const shouldKeepScreenOn = display.mode === "dim" && display.night_active;
    if (!shouldKeepScreenOn) {
      if (state.screenWakeLock) {
        const lock = state.screenWakeLock;
        state.screenWakeLock = null;
        try { await lock.release(); } catch (_) { /* The browser may already have released it. */ }
      }
      return;
    }
    if (document.hidden || !navigator.wakeLock?.request || state.screenWakeLock || state.screenWakeLockRequesting) return;
    state.screenWakeLockRequesting = true;
    try {
      const lock = await navigator.wakeLock.request("screen");
      if (state.display?.mode === "dim" && state.display.night_active && !document.hidden) {
        state.screenWakeLock = lock;
        lock.addEventListener("release", () => {
          if (state.screenWakeLock === lock) state.screenWakeLock = null;
        }, { once: true });
      } else {
        await lock.release();
      }
    } catch (_) {
      state.screenWakeLock = null;
    } finally {
      state.screenWakeLockRequesting = false;
    }
  }

  function updateDisplayStatus(display) {
    if (!display) return;
    void syncScreenWakeLock(display);
    const mode = display.off_latched
      ? "off — waiting for manual wake"
      : display.mode === "dim"
        ? `gradually dimming (${display.brightness}%)`
        : `normal at ${display.brightness}%`;
    $("#display-status").textContent = `Currently ${mode}. Backend: ${display.backend}${display.simulated ? " (browser simulation only)" : ""}.${display.error ? ` ${display.error}` : ""}`;
    $("#display-status").classList.toggle("error", !!display.error);
    $("#night-indicator").hidden = !display.night_active;
    $("#clock-screen").classList.toggle("simulated-night", display.simulated && display.mode === "dim");
    $("#clock-screen").style.setProperty("--simulated-brightness", `${Math.max(0.01, Math.min(1, display.brightness / 100))}`);
    $("#display-blank").hidden = !(display.off_latched && state.local);
  }

  async function manuallyWakeDisplay() {
    try {
      const result = await api("/api/display/wake", { method: "POST", body: {} });
      updateDisplayStatus(result.display);
      if (!result.display.off_latched) toast("Display restored to 100%.");
    } catch (error) {
      toast(error.message, true);
    }
  }

  async function toggleClockBackground() {
    const toggle = $("#black-clock-toggle"), mode = toggle.checked ? "black" : "photo";
    state.clockBackgroundSaving = true; toggle.disabled = true; applyClockBackground(mode);
    try {
      const result = await api("/api/settings", { method: "PUT", body: { clock_background: mode } });
      state.settings = result.settings;
      toast(mode === "black" ? "Black clock background saved." : "Photographic clock background saved.");
    } catch (e) { toast(e.message, true); }
    finally {
      state.clockBackgroundSaving = false; toggle.disabled = false;
      applyClockBackground(state.settings.clock_background || "photo");
    }
  }

  async function saveNightSettings(event) {
    event.preventDefault();
    const body = {
      night_start: $("#night-start").value,
      night_target: $("#night-target").value,
      night_reset: $("#night-reset").value,
      night_mode: $("#night-mode").value,
    };
    try { const result = await api("/api/settings", { method: "PUT", body }); state.nightDirty = false; state.settings = result.settings; updateDisplayStatus(result.display); toast("Night schedule saved. The application kept running."); }
    catch (e) { toast(e.message, true); }
  }

  async function refreshPCAccess() {
    try {
      const data = await api("/api/pc-access");
      $("#pc-access-toggle").checked = data.enabled;
      $("#pc-access-details").className = `status-box ${data.enabled ? "" : "off"}`;
      $("#pc-access-details").innerHTML = `<strong>${data.enabled ? "PC Access is on" : "PC Access is off"}</strong><span>${esc(data.status)}${data.error ? `: ${esc(data.error)}` : ""}</span>`;
      $("#pc-url-wrap").hidden = !data.enabled; if (data.url) $("#pc-url").value = data.url;
      $("#connection-pill").textContent = data.enabled ? "PC Access on" : "On this Pi";
    } catch (e) { toast(e.message, true); }
  }

  async function togglePCAccess() {
    const enabled = $("#pc-access-toggle").checked; $("#pc-access-toggle").disabled = true;
    try { const data = await api("/api/pc-access", { method: "POST", body: { enabled } }); await refreshPCAccess();
      toast(data.enabled ? "PC Access on. Log in at the address shown." : "PC Access off. The remote listener is closed.");
    } catch (e) { $("#pc-access-toggle").checked = !enabled; toast(e.message, true); }
    finally { $("#pc-access-toggle").disabled = false; }
  }

  async function submitAuth(event) {
    event.preventDefault(); const setup = state.setupRequired;
    $("#auth-error").textContent = ""; $("#auth-submit").disabled = true;
    try {
      const result = await api(`/api/auth/${setup ? "setup" : "login"}`, { method: "POST", body: { password: $("#auth-password").value, confirm: $("#auth-confirm").value } });
      state.csrf = result.csrf; state.setupRequired = false; await showWardrobe("wardrobe");
    } catch (e) { $("#auth-error").textContent = e.data?.retry_after ? `${e.message} Retry in about ${Math.ceil(e.data.retry_after / 60)} minutes.` : e.message; }
    finally { $("#auth-submit").disabled = false; }
  }

  async function changePassword(event) {
    event.preventDefault();
    const path = state.setupRequired ? "/api/auth/setup" : "/api/auth/password";
    const body = { current: $("#current-password").value, password: $("#new-password").value, confirm: $("#confirm-new-password").value };
    try { const result = await api(path, { method: "POST", body }); state.csrf = result.csrf || state.csrf; state.setupRequired = false; $("#password-form").reset(); toast("Website password saved with Argon2id hashing."); await refreshSettings(); }
    catch (e) { toast(e.message, true); }
  }

  function bindEvents() {
    $("#clock-screen").addEventListener("click", event => { if (!event.target.closest("button")) showClockControls(); });
    $("#open-wardrobe").addEventListener("click", () => showWardrobe("recommend").catch(e => toast(e.message, true)));
    $("#open-settings").addEventListener("click", () => showWardrobe("settings").catch(e => toast(e.message, true)));
    $("#back-clock").addEventListener("click", showClock);
    $("#fullscreen").addEventListener("click", async () => { try { if (!document.fullscreenElement) await document.documentElement.requestFullscreen(); else await document.exitFullscreen(); } catch (_) { toast("Fullscreen is not available in this browser.", true); } });
    $$(".nav-button").forEach(button => button.addEventListener("click", () => switchView(button.dataset.view)));
    bindGoButtons();
    let searchTimer; $("#wardrobe-search").addEventListener("input", () => { clearTimeout(searchTimer); searchTimer = setTimeout(() => loadItems().catch(e => toast(e.message, true)), 220); });
    $("#category-filter").addEventListener("change", () => loadItems().catch(e => toast(e.message, true)));
    $("#edit-form").addEventListener("submit", saveEdit); $("#delete-item").addEventListener("click", deleteCurrentItem);
    $$("[data-close-modal]").forEach(el => el.addEventListener("click", () => $("#edit-modal").hidden = true));
    $("#photo-input").addEventListener("change", event => processSelectedPhotos(event.target.files));
    ["dragenter", "dragover"].forEach(type => $("#photo-dropzone").addEventListener(type, event => { event.preventDefault(); event.currentTarget.classList.add("dragover"); }));
    ["dragleave", "drop"].forEach(type => $("#photo-dropzone").addEventListener(type, event => { event.preventDefault(); event.currentTarget.classList.remove("dragover"); }));
    $("#photo-dropzone").addEventListener("drop", event => processSelectedPhotos(event.dataTransfer.files));
    $("#sensitivity").addEventListener("input", () => $("#sensitivity-value").textContent = Number($("#sensitivity").value).toFixed(1));
    $("#retry-detection").addEventListener("click", () => processSelectedPhotos(state.sourceFiles));
    $("#source-photo-select").addEventListener("change", event => { state.activeSourceIndex = Number(event.target.value); });
    $("#cancel-import").addEventListener("click", cancelImport); $("#cancel-import-bottom").addEventListener("click", cancelImport);
    $("#confirm-upload").addEventListener("click", confirmImport); $("#confirm-upload-bottom").addEventListener("click", confirmImport);
    $("#add-region").addEventListener("click", () => openRegionSelector(null)); $("#cancel-region").addEventListener("click", () => { state.region = null; $("#region-modal").hidden = true; });
    const canvas = $("#region-canvas");
    canvas.addEventListener("pointerdown", event => { if (!state.region) return; canvas.setPointerCapture(event.pointerId); state.region.start = regionPoint(event); state.region.current = state.region.start; state.region.drawing = true; drawRegion(); });
    canvas.addEventListener("pointermove", event => { if (state.region?.drawing) { state.region.current = regionPoint(event); drawRegion(); } });
    canvas.addEventListener("pointerup", finishRegion);
    $("#reference-aesthetic").innerHTML = optionList(styles, "minimalist");
    $("#reference-input").addEventListener("change", event => selectReference(event.target.files[0])); $("#reference-form").addEventListener("submit", saveReference);
    $("#recommend-form").addEventListener("submit", recommend);
    $("#black-clock-toggle").addEventListener("change", toggleClockBackground);
    $("#night-form").addEventListener("submit", saveNightSettings);
    $("#night-form").addEventListener("input", () => { state.nightDirty = true; });
    $("#pc-access-toggle").addEventListener("change", togglePCAccess);
    $("#copy-url").addEventListener("click", async () => { const input = $("#pc-url"); input.select(); try { await navigator.clipboard.writeText(input.value); } catch (_) { document.execCommand("copy"); } toast("Local URL copied."); });
    $("#auth-form").addEventListener("submit", submitAuth); $("#password-form").addEventListener("submit", changePassword);
    $("#logout").addEventListener("click", async () => { try { await api("/api/auth/logout", { method: "POST", body: {} }); showAuth(false); } catch (e) { toast(e.message, true); } });
    $("#display-blank").addEventListener("click", manuallyWakeDisplay);
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden && state.display) void syncScreenWakeLock(state.display);
    });
    document.addEventListener("keydown", event => { if (event.key === "Escape") { $("#edit-modal").hidden = true; $("#region-modal").hidden = true; } });
  }

  async function pollDisplay() {
    if (!state.local) return;
    try { const data = await api("/api/display"); updateDisplayStatus(data.display); } catch (_) { /* server restart is reported on next interaction */ }
  }

  async function init() {
    updateClock(); setInterval(updateClock, 1000); bindEvents();
    try {
      const auth = await api("/api/auth/state"); state.local = auth.local; state.csrf = auth.csrf; state.setupRequired = auth.setup_required;
      $("#logout").hidden = auth.local; $("#pc-access-card").hidden = !auth.local;
      if (!auth.local && (auth.setup_required || !auth.authenticated)) { showAuth(auth.setup_required); return; }
      if (auth.local) { await showClock(); await Promise.all([loadItems(), loadReferences(), refreshSettings()]); }
      else await showWardrobe("wardrobe");
      setInterval(pollDisplay, 15000);
    } catch (e) {
      $("#clock-hint").textContent = "Starting local service…"; toast(`Could not initialise: ${e.message}`, true);
    }
  }
  document.addEventListener("DOMContentLoaded", init);
})();
