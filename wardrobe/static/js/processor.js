/* Wardrobe Clock local browser image processor.
 * No network requests, third-party scripts, remote APIs or original-photo uploads.
 * The method is deterministic computer vision: a robust floor model, morphology,
 * connected-component separation, per-component alpha extraction and visual features.
 */
(() => {
  "use strict";
  const MAX_EDGE = 1400;
  const MIN_COMPONENT_RATIO = 0.0022;
  const yieldUI = () => new Promise(resolve => setTimeout(resolve, 0));
  const clamp = (v, lo = 0, hi = 255) => Math.max(lo, Math.min(hi, v));
  const hex = (r, g, b) => "#" + [r, g, b].map(v => Math.round(clamp(v)).toString(16).padStart(2, "0")).join("");

  function canvasFromSource(source, maxEdge = MAX_EDGE, region = null) {
    const sx = region ? region.x : 0, sy = region ? region.y : 0;
    const sw = region ? region.w : source.width, sh = region ? region.h : source.height;
    const scale = Math.min(1, maxEdge / Math.max(sw, sh));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(sw * scale));
    canvas.height = Math.max(1, Math.round(sh * scale));
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(source, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
    return canvas;
  }

  async function decodeFile(file) {
    if (!file || !/^image\/(jpeg|png|webp)$/.test(file.type)) throw new Error("Choose a JPEG, PNG or WebP photograph.");
    if (file.size > 25 * 1024 * 1024) throw new Error("The photograph is larger than 25 MB. Resize it and try again.");
    if (typeof createImageBitmap === "function") {
      try { return await createImageBitmap(file); } catch (_) { /* fall through for older Chromium */ }
    }
    const url = URL.createObjectURL(file);
    try {
      const image = new Image();
      image.src = url;
      await image.decode();
      return image;
    } finally { /* revoked after canvas copy in processPhoto */ }
  }

  function borderSamples(data, w, h) {
    const thickness = Math.max(5, Math.round(Math.min(w, h) * 0.035));
    const values = [];
    const step = Math.max(1, Math.floor(Math.min(w, h) / 350));
    for (let y = 0; y < h; y += step) {
      for (let x = 0; x < w; x += step) {
        if (x < thickness || y < thickness || x >= w - thickness || y >= h - thickness) {
          const p = (y * w + x) * 4;
          if (data[p + 3] > 200) values.push([data[p], data[p + 1], data[p + 2]]);
        }
      }
    }
    if (values.length < 30) throw new Error("There is not enough visible floor around the photograph edges.");
    return values;
  }

  function kmeans(points, k = 3, iterations = 8) {
    if (!points.length) return [];
    const stride = Math.max(1, Math.floor(points.length / 14000));
    const sample = points.filter((_, i) => i % stride === 0);
    const sorted = sample.slice().sort((a, b) => (a[0] + a[1] + a[2]) - (b[0] + b[1] + b[2]));
    const centers = Array.from({ length: k }, (_, i) => sorted[Math.floor((i + .5) / k * sorted.length) % sorted.length].slice());
    const groups = Array.from({ length: k }, () => []);
    for (let iteration = 0; iteration < iterations; iteration++) {
      for (const group of groups) group.length = 0;
      for (const point of sample) {
        let best = 0, distance = Infinity;
        for (let j = 0; j < k; j++) {
          const c = centers[j];
          const d = (point[0] - c[0]) ** 2 * 1.1 + (point[1] - c[1]) ** 2 + (point[2] - c[2]) ** 2 * .9;
          if (d < distance) { distance = d; best = j; }
        }
        groups[best].push(point);
      }
      for (let j = 0; j < k; j++) {
        if (!groups[j].length) continue;
        const sum = groups[j].reduce((acc, p) => { acc[0] += p[0]; acc[1] += p[1]; acc[2] += p[2]; return acc; }, [0, 0, 0]);
        centers[j] = sum.map(v => v / groups[j].length);
      }
    }
    return centers.map((center, i) => ({ center, weight: groups[i].length / sample.length }))
      .filter(group => group.weight > .025).map(group => group.center);
  }

  function colourDistance(r, g, b, centers) {
    let best = Infinity;
    // Luma-weighted RGB is quick and robust enough for a floor/background model.
    for (const c of centers) {
      const d = (r - c[0]) ** 2 * 1.15 + (g - c[1]) ** 2 + (b - c[2]) ** 2 * .85;
      if (d < best) best = d;
    }
    if (centers.global) {
      const c = centers.global;
      const global = (r - c[0]) ** 2 * 1.15 + (g - c[1]) ** 2 + (b - c[2]) ** 2 * .85;
      // A pale garment may coincide with one lighting cluster. Retaining 67% of
      // the global distance prevents that cluster from swallowing the garment.
      best = Math.max(best, global * .45);
    }
    return Math.sqrt(best);
  }

  function backgroundModel(data, w, h, sensitivity) {
    const border = borderSamples(data, w, h);
    const centers = kmeans(border, 3);
    centers.global = border.reduce((acc, p) => { acc[0] += p[0] / border.length; acc[1] += p[1] / border.length; acc[2] += p[2] / border.length; return acc; }, [0, 0, 0]);
    const distances = border.filter((_, i) => i % 3 === 0).map(p => colourDistance(p[0], p[1], p[2], centers)).sort((a, b) => a - b);
    const median = distances[Math.floor(distances.length / 2)] || 0;
    const deviations = distances.map(d => Math.abs(d - median)).sort((a, b) => a - b);
    const mad = deviations[Math.floor(deviations.length / 2)] || 0;
    // The constant floor prevents compression noise becoming clothing; sensitivity is user-retriable.
    const threshold = Math.max(22 - sensitivity * 5, median + 3 + (2.0 / sensitivity) * Math.max(2, mad));
    return { centers, threshold, median, mad };
  }

  function morphology(mask, w, h, operation, iterations = 1) {
    let source = mask;
    for (let n = 0; n < iterations; n++) {
      const target = new Uint8Array(source.length);
      for (let y = 1; y < h - 1; y++) {
        for (let x = 1; x < w - 1; x++) {
          const p = y * w + x;
          let value = operation === "dilate" ? 0 : 1;
          for (let dy = -1; dy <= 1; dy++) {
            for (let dx = -1; dx <= 1; dx++) {
              const pixel = source[p + dy * w + dx];
              if (operation === "dilate" && pixel) { value = 1; dy = 2; break; }
              if (operation === "erode" && !pixel) { value = 0; dy = 2; break; }
            }
          }
          target[p] = value;
        }
      }
      source = target;
    }
    return source;
  }

  function components(mask, w, h) {
    const labels = new Int32Array(mask.length);
    const stack = new Int32Array(mask.length);
    const result = [];
    let label = 0;
    for (let start = 0; start < mask.length; start++) {
      if (!mask[start] || labels[start]) continue;
      label++;
      let top = 0, count = 0;
      stack[top++] = start; labels[start] = label;
      let minX = w, minY = h, maxX = 0, maxY = 0;
      while (top) {
        const p = stack[--top], x = p % w, y = (p / w) | 0;
        count++;
        if (x < minX) minX = x; if (x > maxX) maxX = x;
        if (y < minY) minY = y; if (y > maxY) maxY = y;
        if (x > 0 && mask[p - 1] && !labels[p - 1]) { labels[p - 1] = label; stack[top++] = p - 1; }
        if (x < w - 1 && mask[p + 1] && !labels[p + 1]) { labels[p + 1] = label; stack[top++] = p + 1; }
        if (y > 0 && mask[p - w] && !labels[p - w]) { labels[p - w] = label; stack[top++] = p - w; }
        if (y < h - 1 && mask[p + w] && !labels[p + w]) { labels[p + w] = label; stack[top++] = p + w; }
        // Diagonal links avoid breaking antialiased edges into separate garments.
        if (x > 0 && y > 0 && mask[p - w - 1] && !labels[p - w - 1]) { labels[p - w - 1] = label; stack[top++] = p - w - 1; }
        if (x < w - 1 && y > 0 && mask[p - w + 1] && !labels[p - w + 1]) { labels[p - w + 1] = label; stack[top++] = p - w + 1; }
        if (x > 0 && y < h - 1 && mask[p + w - 1] && !labels[p + w - 1]) { labels[p + w - 1] = label; stack[top++] = p + w - 1; }
        if (x < w - 1 && y < h - 1 && mask[p + w + 1] && !labels[p + w + 1]) { labels[p + w + 1] = label; stack[top++] = p + w + 1; }
      }
      result.push({ label, count, minX, minY, maxX, maxY });
    }
    return { labels, components: result };
  }

  function smoothAlpha(alpha, w, h) {
    const copy = new Uint8ClampedArray(alpha);
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const p = y * w + x;
        if (copy[p] === 255) continue; // keep fabric interiors opaque
        let sum = 0;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) sum += copy[p + dy * w + dx];
        alpha[p] = sum >= 1275 ? 255 : sum > 320 ? Math.round(sum / 9) : 0;
      }
    }
  }

  function rowProfile(mask, labels, component, w) {
    const heights = component.maxY - component.minY + 1;
    const widths = [], centreGap = [];
    const midX = Math.floor((component.minX + component.maxX) / 2);
    const componentWidth = component.maxX - component.minX + 1;
    for (let band = 0; band < 12; band++) {
      const y0 = Math.floor(component.minY + band / 12 * heights);
      const y1 = Math.max(y0 + 1, Math.floor(component.minY + (band + 1) / 12 * heights));
      let min = w, max = -1, middle = 0, total = 0, centrePossible = 0;
      const centreHalf = Math.max(1, componentWidth * .07);
      for (let y = y0; y < y1; y++) {
        for (let x = component.minX; x <= component.maxX; x++) {
          const p = y * w + x;
          const inCentre = Math.abs(x - midX) <= centreHalf;
          if (inCentre) centrePossible++;
          if (labels[p] === component.label && mask[p]) {
            min = Math.min(min, x); max = Math.max(max, x); total++;
            if (inCentre) middle++;
          }
        }
      }
      widths.push(max < 0 ? 0 : (max - min + 1) / componentWidth);
      // Two trouser legs leave a low-occupancy central strip. Measuring against
      // the strip area (rather than the entire leg area) detects narrow leg gaps.
      centreGap.push(total > 0 && middle / Math.max(1, centrePossible) < .58 ? 1 : 0);
    }
    return { widths, centreGap };
  }

  function categorySuggestion(mask, labels, component, w, h, frontOpening = 0) {
    const cw = component.maxX - component.minX + 1, ch = component.maxY - component.minY + 1;
    const ratio = cw / ch, extent = component.count / (cw * ch);
    const { widths, centreGap } = rowProfile(mask, labels, component, w);
    const bottomGap = centreGap.slice(7, 12).reduce((a, b) => a + b, 0) >= 2;
    const upper = Math.max(...widths.slice(1, 4)), middle = Math.max(...widths.slice(4, 8));
    const bottom = Math.max(...widths.slice(8, 12));
    const areaRatio = component.count / (w * h);
    if (ratio < .88 && bottomGap && extent > .28) {
      return { name: "Trousers", category: "trousers", layer: "bottom", confidence: .86, fit: ratio < .58 ? "slim" : "regular", cut: "standard" };
    }
    if (ratio >= .88 && ratio < 1.5 && bottomGap && extent > .3) {
      return { name: "Shorts", category: "shorts", layer: "bottom", confidence: .6, fit: "regular", cut: "standard" };
    }
    if (areaRatio < .055 && ratio < .8 && extent > .45) {
      return { name: "Shoes", category: "shoes", layer: "shoes", confidence: .57, fit: "regular", cut: "standard" };
    }
    if (ratio > 2.6 || extent < .18) {
      return { name: "Accessory", category: "accessory", layer: "accessory", confidence: .46, fit: "regular", cut: "standard" };
    }
    if ((ratio > .56 && upper > middle * 1.04) || extent < .68) {
      const long = ch / h > .55 && ratio < .85;
      const hoodCue = widths[0] > 0 && widths[0] < .58 && widths[1] < .58 && widths[2] > widths[1] * 1.5;
      if (frontOpening > .32 || long) return { name: "Jacket", category: "jacket", layer: "outer", confidence: frontOpening > .32 ? .7 : .54,
        fit: extent > .7 ? "relaxed" : "regular", cut: "longline" };
      if (hoodCue) return { name: "Hoodie", category: "hoodie", layer: "mid", confidence: .73,
        fit: extent > .7 ? "relaxed" : "regular", cut: "standard" };
      return { name: "Top", category: "top", layer: "base", confidence: .72,
        fit: extent > .7 ? "relaxed" : "regular", cut: "standard" };
    }
    return { name: "Top", category: "top", layer: "base", confidence: .43, fit: "regular", cut: "standard" };
  }

  function frontOpeningScore(data, mask, labels, component, w) {
    const cw = component.maxX - component.minX + 1, ch = component.maxY - component.minY + 1;
    const mid = Math.floor((component.minX + component.maxX) / 2);
    let edges = 0, samples = 0;
    for (let y = Math.floor(component.minY + ch * .22); y < component.minY + ch * .9; y += 2) {
      const p = y * w + mid;
      if (labels[p] !== component.label || !mask[p]) continue;
      const left = (p - 3) * 4, right = (p + 3) * 4, centre = p * 4;
      const l1 = .2126 * data[left] + .7152 * data[left + 1] + .0722 * data[left + 2];
      const l2 = .2126 * data[right] + .7152 * data[right + 1] + .0722 * data[right + 2];
      const lc = .2126 * data[centre] + .7152 * data[centre + 1] + .0722 * data[centre + 2];
      if (Math.abs((l1 + l2) / 2 - lc) > 16) edges++;
      samples++;
    }
    return samples ? edges / samples : 0;
  }

  function analysePixels(data, alpha, w, h) {
    const colors = [], luminances = [];
    const stride = Math.max(1, Math.floor((w * h) / 22000));
    let edgeCount = 0, samples = 0;
    for (let p = 0, pixel = 0; p < data.length; p += 4, pixel++) {
      if (alpha[pixel] < 220 || pixel % stride) continue;
      const r = data[p], g = data[p + 1], b = data[p + 2];
      colors.push([r, g, b]);
      const lum = .2126 * r + .7152 * g + .0722 * b;
      luminances.push(lum);
      const x = pixel % w;
      if (x < w - 2 && alpha[pixel + 1] > 220) {
        const lum2 = .2126 * data[p + 4] + .7152 * data[p + 5] + .0722 * data[p + 6];
        if (Math.abs(lum2 - lum) > 28) edgeCount++;
      }
      samples++;
    }
    if (!colors.length) colors.push([128, 128, 128]);
    const clusters = kmeans(colors, Math.min(3, colors.length), 7);
    const counts = clusters.map(center => ({ center, count: 0 }));
    for (const color of colors) {
      let best = 0, distance = Infinity;
      counts.forEach((entry, i) => {
        const c = entry.center, d = (color[0] - c[0]) ** 2 + (color[1] - c[1]) ** 2 + (color[2] - c[2]) ** 2;
        if (d < distance) { best = i; distance = d; }
      });
      counts[best].count++;
    }
    counts.sort((a, b) => b.count - a.count);
    const palette = counts.slice(0, 3).map(entry => hex(...entry.center));
    const dominantShare = counts[0].count / colors.length;
    const edgeRatio = edgeCount / Math.max(1, samples);
    const pattern = edgeRatio > .17 || dominantShare < .42 ? "patterned" : edgeRatio > .065 ? "subtle texture" : "solid";
    const average = luminances.reduce((a, b) => a + b, 0) / Math.max(1, luminances.length);
    const variance = luminances.reduce((a, b) => a + (b - average) ** 2, 0) / Math.max(1, luminances.length);
    const saturation = colors.reduce((sum, c) => {
      const max = Math.max(...c), min = Math.min(...c); return sum + (max ? (max - min) / max : 0);
    }, 0) / colors.length;
    let style = "casual", fit = "regular";
    if (pattern === "solid" && saturation < .22) style = "minimalist";
    if (pattern === "patterned" && saturation > .38) style = "streetwear";
    if (variance > 1900 && saturation < .25) style = "heritage";
    return { palette, pattern, style, fit, edgeRatio, saturation, contrast: variance > 2400 ? "high" : variance < 700 ? "low" : "medium" };
  }

  function referenceGeometry(canvas, data) {
    const w = canvas.width, h = canvas.height;
    try {
      const model = backgroundModel(data, w, h, .9);
      let mask = new Uint8Array(w * h);
      for (let p = 0, pixel = 0; p < data.length; p += 4, pixel++) {
        mask[pixel] = colourDistance(data[p], data[p + 1], data[p + 2], model.centers) > model.threshold ? 1 : 0;
      }
      mask = morphology(mask, w, h, "dilate", 1);
      mask = morphology(mask, w, h, "erode", 1);
      const found = components(mask, w, h);
      const region = found.components.filter(c => c.count > w * h * .025).sort((a, b) => b.count - a.count)[0];
      if (!region) throw new Error("No clear foreground");
      const cw = region.maxX - region.minX + 1, ch = region.maxY - region.minY + 1;
      const ratio = cw / ch, extent = region.count / (cw * ch);
      const fit = ratio < .38 ? "slim" : ratio > .72 || extent > .78 ? "oversized" : ratio > .57 ? "relaxed" : "regular";
      // Strong horizontal colour boundaries can indicate a hem/layer. Count only
      // boundaries separated by a real band, not adjacent textured rows.
      const averages = [];
      for (let y = region.minY; y <= region.maxY; y += 3) {
        let r = 0, g = 0, b = 0, n = 0;
        for (let x = region.minX; x <= region.maxX; x += 3) {
          const pixel = y * w + x;
          if (found.labels[pixel] !== region.label) continue;
          const p = pixel * 4; r += data[p]; g += data[p + 1]; b += data[p + 2]; n++;
        }
        if (n) averages.push({ y, rgb: [r / n, g / n, b / n] });
      }
      const boundaries = [];
      for (let i = 5; i < averages.length - 2; i++) {
        const a = averages[i - 3].rgb, b = averages[i].rgb;
        const distance = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
        const relativeY = (averages[i].y - region.minY) / ch;
        if (distance > 42 && relativeY > .12 && relativeY < .78 && (!boundaries.length || averages[i].y - boundaries[boundaries.length - 1] > ch * .09)) boundaries.push(averages[i].y);
      }
      const opening = frontOpeningScore(data, mask, found.labels, region, w);
      const layering = boundaries.length >= 2 || opening > .38 ? "layered" : boundaries.length === 1 ? "light" : "minimal";
      return { fit, layering, confident: true };
    } catch (_) {
      return { fit: "regular", layering: "light", confident: false };
    }
  }

  function extractItem(canvas, mask, labels, component, sourceW, sourceH) {
    const w = canvas.width, h = canvas.height;
    const margin = 8;
    const minX = Math.max(0, component.minX - margin), minY = Math.max(0, component.minY - margin);
    const maxX = Math.min(w - 1, component.maxX + margin), maxY = Math.min(h - 1, component.maxY + margin);
    const cw = maxX - minX + 1, ch = maxY - minY + 1;
    const source = canvas.getContext("2d", { willReadFrequently: true }).getImageData(0, 0, w, h);
    const output = document.createElement("canvas"); output.width = cw; output.height = ch;
    const ctx = output.getContext("2d"); const image = ctx.createImageData(cw, ch);
    const alpha = new Uint8ClampedArray(cw * ch);
    for (let y = 0; y < ch; y++) {
      for (let x = 0; x < cw; x++) {
        const sourceP = (y + minY) * w + x + minX, p = y * cw + x;
        const visible = labels[sourceP] === component.label && mask[sourceP];
        alpha[p] = visible ? 255 : 0;
        image.data[p * 4] = source.data[sourceP * 4];
        image.data[p * 4 + 1] = source.data[sourceP * 4 + 1];
        image.data[p * 4 + 2] = source.data[sourceP * 4 + 2];
        image.data[p * 4 + 3] = alpha[p];
      }
    }
    smoothAlpha(alpha, cw, ch);
    for (let p = 0; p < alpha.length; p++) image.data[p * 4 + 3] = alpha[p];
    ctx.putImageData(image, 0, 0);
    const opening = frontOpeningScore(source.data, mask, labels, component, w);
    const suggestion = categorySuggestion(mask, labels, component, w, h, opening);
    const analysis = analysePixels(source.data, (() => {
      // Full-size alpha is needed for colour analysis; map the cropped alpha back.
      const full = new Uint8ClampedArray(w * h);
      for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) full[(y + minY) * w + x + minX] = alpha[y * cw + x];
      return full;
    })(), w, h);
    const touchesEdge = component.minX <= 2 || component.minY <= 2 || component.maxX >= w - 3 || component.maxY >= h - 3;
    const large = component.count > w * h * .075;
    const profile = rowProfile(mask, labels, component, w);
    const separatedLegs = profile.centreGap.slice(7, 12).reduce((a, b) => a + b, 0) >= 2;
    const upperSleeves = Math.max(...profile.widths.slice(1, 4)) > .85;
    const narrowWaist = Math.min(...profile.widths.slice(4, 8)) < .72;
    const connectedOutfit = separatedLegs && upperSleeves && narrowWaist && (component.maxY - component.minY) / h > .55;
    const warnings = [];
    if (touchesEdge) warnings.push("This region touches the photo edge. Confirm that the whole garment is visible.");
    if (connectedOutfit) warnings.push("This looks like more than one garment (upper body and two legs). Use one photograph per garment, or Reselect around a single piece.");
    else if (large) warnings.push("This is a large region. Check that only one garment is included; Reselect if needed.");
    if (suggestion.confidence < .55) warnings.push("Category is uncertain. Please choose it manually before uploading.");
    const warmth = { top: 2, "t-shirt": 1, shirt: 2, polo: 2, sweater: 3, pullover: 3, hoodie: 3, trousers: 3, jeans: 3, chinos: 2,
      shorts: 1, jacket: 4, coat: 5, outerwear: 4, shoes: 2, sneakers: 2, boots: 3, accessory: 1 }[suggestion.category] ?? 2;
    return {
      id: `local-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      image: output.toDataURL("image/png"), width: cw, height: ch,
      confidence: suggestion.confidence, warnings,
      metadata: {
        name: suggestion.name, category: suggestion.category,
        colors: analysis.palette, primary_color: analysis.palette[0], pattern: analysis.pattern,
        material: "unknown", style: analysis.style, formality: 2,
        fit: suggestion.fit || analysis.fit, cut: suggestion.cut, warmth,
        seasons: ["spring", "summer", "autumn", "winter"], layer: suggestion.layer,
      }
    };
  }

  async function processCanvas(canvas, options = {}, progress = () => {}) {
    const sensitivity = Number(options.sensitivity || 1);
    const w = canvas.width, h = canvas.height;
    if (w < 80 || h < 80) throw new Error("The photograph is too small. Use at least 80 × 80 pixels.");
    progress(.08, "Modelling the floor colour…");
    await yieldUI();
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    const data = ctx.getImageData(0, 0, w, h).data;
    const model = backgroundModel(data, w, h, sensitivity);
    let mask = new Uint8Array(w * h);
    for (let p = 0, pixel = 0; p < data.length; p += 4, pixel++) {
      mask[pixel] = data[p + 3] > 20 && colourDistance(data[p], data[p + 1], data[p + 2], model.centers) > model.threshold ? 1 : 0;
    }
    progress(.28, "Finding the garment…");
    await yieldUI();
    mask = morphology(mask, w, h, "dilate", 2);
    mask = morphology(mask, w, h, "erode", 2);
    mask = morphology(mask, w, h, "erode", 1);
    mask = morphology(mask, w, h, "dilate", 1);
    const found = components(mask, w, h);
    const minimum = Math.max(80, w * h * MIN_COMPONENT_RATIO);
    let regions = found.components.filter(c => c.count >= minimum && c.maxX - c.minX >= 15 && c.maxY - c.minY >= 15);
    regions.sort((a, b) => b.count - a.count);
    // One photograph = one garment. Anything else of notable size is reported, not imported.
    let otherObjects = 0;
    if (options.single && regions.length) {
      otherObjects = regions.slice(1).filter(c => c.count >= regions[0].count * .15).length;
      regions = [regions[0]];
    }
    if (regions.length > 24) {
      const omitted = regions.length - 24;
      regions = regions.slice(0, 24);
      progress(.5, `Keeping the 24 clearest regions; ${omitted} tiny regions need manual selection.`);
    }
    if (!regions.length) throw new Error("No garment was found. Increase sensitivity or improve the floor contrast, then try again.");
    const items = [];
    for (let i = 0; i < regions.length; i++) {
      progress(.4 + .5 * (i / regions.length), `Isolating item ${i + 1} of ${regions.length}…`);
      items.push(extractItem(canvas, mask, found.labels, regions[i], w, h));
      if (i % 2 === 0) await yieldUI();
    }
    items.sort((a, b) => a.metadata.name.localeCompare(b.metadata.name));
    progress(1, "Local processing complete — review the item.");
    return { items, otherObjects, model: { threshold: Math.round(model.threshold), background: model.centers.map(c => hex(...c)) } };
  }

  async function processPhoto(file, options = {}, progress = () => {}) {
    const source = await decodeFile(file);
    const canvas = canvasFromSource(source);
    if (source.close) source.close();
    const result = await processCanvas(canvas, { ...options, single: true }, progress);
    if (result.otherObjects > 0) {
      result.items[0].warnings.push("More than one object was found in this photo. Only the largest was kept. Use one photograph per garment, or Reselect if the wrong one was chosen.");
    }
    return { ...result, sourceCanvas: canvas, sourceName: file.name };
  }

  async function reselectRegion(sourceCanvas, region, options = {}, progress = () => {}) {
    if (!sourceCanvas || !region || region.w < 20 || region.h < 20) throw new Error("Draw a larger box around one garment.");
    const crop = canvasFromSource(sourceCanvas, MAX_EDGE, region);
    const result = await processCanvas(crop, { ...options, single: true }, progress);
    // Reselecting is explicitly a single-garment correction, so its largest region is intentional.
    result.items[0].warnings = result.items[0].warnings.filter(w => !w.includes("large region"));
    return result.items[0];
  }

  async function analyseReference(file) {
    const source = await decodeFile(file);
    const canvas = canvasFromSource(source, 900);
    if (source.close) source.close();
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    const alpha = new Uint8ClampedArray(canvas.width * canvas.height); alpha.fill(255);
    const analysis = analysePixels(data, alpha, canvas.width, canvas.height);
    const geometry = referenceGeometry(canvas, data);
    let aesthetic = analysis.style;
    if (!["minimalist", "streetwear", "heritage"].includes(aesthetic)) aesthetic = "casual";
    const formality = analysis.pattern === "solid" && analysis.contrast === "high" && analysis.saturation < .22 ? 4
      : analysis.pattern !== "patterned" && analysis.saturation < .35 ? 3 : analysis.saturation > .5 ? 1 : 2;
    const thumb = canvasFromSource(canvas, 700);
    const image = thumb.toDataURL("image/jpeg", .82);
    const geometryNote = geometry.confident ? `${geometry.fit} foreground proportions and ${geometry.layering} layering` : "unclear foreground proportions; please confirm fit and layering";
    return { image, palette: analysis.palette, contrast: analysis.contrast, aesthetic, formality,
      fit: geometry.fit, layering: geometry.layering,
      note: `Local estimate: ${analysis.contrast} contrast, ${analysis.pattern.toLowerCase()} texture, ${geometryNote}. Palette ${analysis.palette.join(", ")}. Edit these cues to match your intent.` };
  }

  window.WardrobeProcessor = { processPhoto, reselectRegion, analyseReference, _test: { backgroundModel, components, morphology, colourDistance, canvasFromSource } };
})();