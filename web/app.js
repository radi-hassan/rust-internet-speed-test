const DOWNLOAD_ENDPOINT = "https://speed.cloudflare.com/__down";
const UPLOAD_ENDPOINT = "https://speed.cloudflare.com/__up";
const WASM_PATH = "./web/rust_speed_engine.wasm";
const HISTORY_KEY = "rust_speed_test_history_v1";
const MAX_HISTORY = 20;

const MODES = {
  eco: { label: "توفير البيانات", downloadBytes: 2_000_000, uploadBytes: 1_000_000, probes: 6 },
  standard: { label: "فحص دقيق", downloadBytes: 10_000_000, uploadBytes: 2_000_000, probes: 10 }
};

const els = {
  engineBadge: document.getElementById("engineBadge"),
  connBadge: document.getElementById("connBadge"),
  modeEcoBtn: document.getElementById("modeEcoBtn"),
  modeStandardBtn: document.getElementById("modeStandardBtn"),
  stageText: document.getElementById("stageText"),
  progressPct: document.getElementById("progressPct"),
  progressFill: document.getElementById("progressFill"),
  startBtn: document.getElementById("startBtn"),
  retestBtn: document.getElementById("retestBtn"),
  summaryBox: document.getElementById("summaryBox"),
  cardDownload: document.getElementById("cardDownload"),
  cardUpload: document.getElementById("cardUpload"),
  cardPing: document.getElementById("cardPing"),
  cardJitter: document.getElementById("cardJitter"),
  cardStability: document.getElementById("cardStability"),
  cardData: document.getElementById("cardData"),
  downloadVal: document.getElementById("downloadVal"),
  downloadSub: document.getElementById("downloadSub"),
  uploadVal: document.getElementById("uploadVal"),
  uploadSub: document.getElementById("uploadSub"),
  pingVal: document.getElementById("pingVal"),
  pingSub: document.getElementById("pingSub"),
  jitterVal: document.getElementById("jitterVal"),
  jitterSub: document.getElementById("jitterSub"),
  stabilityVal: document.getElementById("stabilityVal"),
  stabilitySub: document.getElementById("stabilitySub"),
  dataVal: document.getElementById("dataVal"),
  dataSub: document.getElementById("dataSub"),
  clearHistoryBtn: document.getElementById("clearHistoryBtn"),
  historyEmpty: document.getElementById("historyEmpty"),
  historyTableWrap: document.getElementById("historyTableWrap"),
  historyBody: document.getElementById("historyBody")
};

let currentMode = "eco";
let engine = null;
let activeController = null;

function createFallbackEngine() {
  let pings = [];
  let lost = 0;
  return {
    mode: "fallback",
    calc_mbps(bytes, durationMs) {
      if (bytes <= 0 || durationMs <= 0) return 0;
      return (bytes * 8) / ((durationMs / 1000) * 1_000_000);
    },
    calc_data_mb(bytes) {
      return bytes > 0 ? bytes / 1_000_000 : 0;
    },
    ping_reset() { pings = []; lost = 0; },
    ping_push(ms) { if (Number.isFinite(ms) && ms >= 0) pings.push(ms); },
    ping_record_loss() { lost += 1; },
    ping_median_ms() {
      if (!pings.length) return 0;
      const s = [...pings].sort((a, b) => a - b);
      const m = Math.floor(s.length / 2);
      return s.length % 2 === 0 ? (s[m - 1] + s[m]) / 2 : s[m];
    },
    ping_min_ms() { return pings.length ? Math.min(...pings) : 0; },
    ping_max_ms() { return pings.length ? Math.max(...pings) : 0; },
    ping_jitter_ms() {
      if (pings.length < 2) return 0;
      let sum = 0;
      for (let i = 1; i < pings.length; i++) sum += Math.abs(pings[i] - pings[i - 1]);
      return sum / (pings.length - 1);
    },
    ping_loss_pct() {
      const total = pings.length + lost;
      return total ? (lost / total) * 100 : 0;
    },
    stability_score() {
      if (!pings.length) return 0;
      const jitter = this.ping_jitter_ms();
      const loss = this.ping_loss_pct();
      const median = this.ping_median_ms();
      const mean = pings.reduce((a, b) => a + b, 0) / pings.length;
      const stdDev = Math.sqrt(pings.reduce((a, x) => a + (x - mean) ** 2, 0) / pings.length);
      const score = 100 - Math.min(jitter * 1.1, 40) - Math.min(stdDev * 0.6, 20) - Math.min(loss * 1.5, 50) - (median > 120 ? Math.min((median - 120) * 0.08, 15) : 0);
      return Math.max(0, Math.min(100, score));
    },
    quality_tier(dl, ul, ping, stab) {
      if (dl >= 50 && ul >= 10 && ping <= 60 && stab >= 85) return 3;
      if (dl >= 20 && ul >= 5 && ping <= 120 && stab >= 70) return 2;
      if (dl >= 5 && stab >= 50) return 1;
      return 0;
    }
  };
}

async function loadRustEngine() {
  try {
    const res = await fetch(WASM_PATH);
    if (!res.ok) throw new Error("HTTP " + res.status);
    const bytes = await res.arrayBuffer();
    const { instance } = await WebAssembly.instantiate(bytes, {});
    const ex = instance.exports;
    if (typeof ex.calc_mbps === "function" && typeof ex.stability_score === "function") {
      engine = {
        mode: "rust-wasm",
        calc_mbps: ex.calc_mbps,
        calc_data_mb: ex.calc_data_mb,
        ping_reset: ex.ping_reset,
        ping_push: ex.ping_push,
        ping_record_loss: ex.ping_record_loss,
        ping_median_ms: ex.ping_median_ms,
        ping_min_ms: ex.ping_min_ms,
        ping_max_ms: ex.ping_max_ms,
        ping_jitter_ms: ex.ping_jitter_ms,
        ping_loss_pct: ex.ping_loss_pct,
        stability_score: ex.stability_score,
        quality_tier: ex.quality_tier
      };
      els.engineBadge.textContent = "محرك Rust (WebAssembly): نشط ✓";
      els.engineBadge.className = "badge rust";
      return;
    }
  } catch (_) {}
  engine = createFallbackEngine();
  els.engineBadge.textContent = "محرك التحليل: وضع التوافق المحلي";
  els.engineBadge.className = "badge";
}

function updateConnectionBadge() {
  if (navigator.onLine) {
    const conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
    const extra = conn && conn.effectiveType ? ` (${conn.effectiveType.toUpperCase()})` : "";
    els.connBadge.textContent = "حالة الاتصال: متصل" + extra;
    els.connBadge.className = "badge ok";
  } else {
    els.connBadge.textContent = "حالة الاتصال: غير متصل";
    els.connBadge.className = "badge offline";
  }
}

function setMode(mode) {
  currentMode = mode;
  els.modeEcoBtn.classList.toggle("active", mode === "eco");
  els.modeStandardBtn.classList.toggle("active", mode === "standard");
}

function setActiveCard(card) {
  [els.cardDownload, els.cardUpload, els.cardPing, els.cardJitter, els.cardStability, els.cardData]
    .forEach((c) => c.classList.remove("active"));
  if (card) card.classList.add("active");
}

function setProgress(pct, text) {
  const clamped = Math.max(0, Math.min(100, Math.round(pct)));
  els.progressFill.style.width = clamped + "%";
  els.progressPct.textContent = clamped + "%";
  if (text) els.stageText.textContent = text;
}

function showSummary(text, type = "ok") {
  els.summaryBox.textContent = text;
  els.summaryBox.className = "summary-box show " + type;
}

function resetDisplay() {
  els.downloadVal.textContent = "--";
  els.downloadSub.textContent = "بانتظار الفحص";
  els.uploadVal.textContent = "--";
  els.uploadSub.textContent = "بانتظار الفحص";
  els.pingVal.textContent = "--";
  els.pingSub.textContent = "أدنى / أقصى";
  els.jitterVal.textContent = "--";
  els.jitterSub.textContent = "فقدان الحزم: --%";
  els.stabilityVal.textContent = "--";
  els.stabilitySub.textContent = "تحليل Rust WASM";
  els.dataVal.textContent = "0.0";
  els.dataSub.textContent = MODES[currentMode].label;
  els.summaryBox.className = "summary-box";
  els.summaryBox.textContent = "";
}

async function measurePingAndStability(probes, signal) {
  setActiveCard(els.cardPing);
  setProgress(8, "جاري قياس Ping و Jitter وفقدان الحزم عبر Rust...");
  engine.ping_reset();

  for (let i = 0; i < probes; i++) {
    const t0 = performance.now();
    try {
      const res = await fetch(`${DOWNLOAD_ENDPOINT}?bytes=0&r=${Date.now()}-${i}`, {
        cache: "no-store",
        signal
      });
      if (!res.ok) {
        engine.ping_record_loss();
      } else {
        await res.arrayBuffer();
        const rtt = performance.now() - t0;
        if (i > 0) engine.ping_push(rtt);
      }
    } catch (err) {
      if (err && err.name === "AbortError") throw err;
      engine.ping_record_loss();
    }
    setProgress(8 + ((i + 1) / probes) * 22);
  }

  const median = engine.ping_median_ms();
  const minMs = engine.ping_min_ms();
  const maxMs = engine.ping_max_ms();
  const jitter = engine.ping_jitter_ms();
  const lossPct = engine.ping_loss_pct();
  const stability = engine.stability_score();

  els.pingVal.textContent = median.toFixed(0);
  els.pingSub.textContent = `أدنى ${minMs.toFixed(0)} • أقصى ${maxMs.toFixed(0)} ms`;

  setActiveCard(els.cardJitter);
  els.jitterVal.textContent = jitter.toFixed(1);
  els.jitterSub.textContent = `فقدان الحزم: ${lossPct.toFixed(0)}%`;

  setActiveCard(els.cardStability);
  els.stabilityVal.textContent = stability.toFixed(0);
  els.stabilitySub.textContent = stability >= 80 ? "اتصال مستقر" : stability >= 55 ? "استقرار متوسط" : "تذبذب ملحوظ";

  return { median, jitter, lossPct, stability };
}

async function measureDownload(targetBytes, signal, onBytes) {
  setActiveCard(els.cardDownload);
  setProgress(34, "جاري قياس سرعة التنزيل (Download)...");
  els.downloadSub.textContent = `تنزيل ${(targetBytes / 1_000_000).toFixed(0)} MB...`;

  const start = performance.now();
  const res = await fetch(`${DOWNLOAD_ENDPOINT}?bytes=${targetBytes}&r=${Date.now()}`, {
    cache: "no-store",
    signal
  });
  if (!res.ok) throw new Error("فشل اختبار التنزيل");

  let loaded = 0;
  if (res.body && typeof res.body.getReader === "function") {
    const reader = res.body.getReader();
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      loaded += value.byteLength;
      onBytes(value.byteLength);
      const elapsed = performance.now() - start;
      if (elapsed > 50) {
        els.downloadVal.textContent = engine.calc_mbps(loaded, elapsed).toFixed(2);
      }
      setProgress(34 + Math.min(1, loaded / targetBytes) * 32);
    }
  } else {
    const buf = await res.arrayBuffer();
    loaded = buf.byteLength;
    onBytes(loaded);
  }

  const elapsedMs = Math.max(1, performance.now() - start);
  const mbps = engine.calc_mbps(loaded, elapsedMs);
  els.downloadVal.textContent = mbps.toFixed(2);
  els.downloadSub.textContent = `${engine.calc_data_mb(loaded).toFixed(1)} MB خلال ${(elapsedMs / 1000).toFixed(2)} ثانية`;
  setProgress(66);
  return mbps;
}

function measureUpload(uploadBytes, signal, onBytes) {
  setActiveCard(els.cardUpload);
  setProgress(70, "جاري قياس سرعة الرفع (Upload)...");
  els.uploadSub.textContent = `رفع ${(uploadBytes / 1_000_000).toFixed(0)} MB...`;

  const payload = new Uint8Array(uploadBytes);
  for (let i = 0; i < uploadBytes; i += 4096) payload[i] = i % 256;

  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const start = performance.now();
    let lastLoaded = 0;

    const onAbort = () => xhr.abort();
    signal.addEventListener("abort", onAbort, { once: true });

    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable && e.total > 0) {
        const delta = Math.max(0, e.loaded - lastLoaded);
        lastLoaded = e.loaded;
        onBytes(delta);
        const elapsed = performance.now() - start;
        if (elapsed > 50) {
          els.uploadVal.textContent = engine.calc_mbps(e.loaded, elapsed).toFixed(2);
        }
        setProgress(70 + Math.min(1, e.loaded / e.total) * 28);
      }
    };

    xhr.onload = () => {
      signal.removeEventListener("abort", onAbort);
      if (xhr.status >= 200 && xhr.status < 300) {
        if (lastLoaded < uploadBytes) onBytes(uploadBytes - lastLoaded);
        const elapsedMs = Math.max(1, performance.now() - start);
        const mbps = engine.calc_mbps(uploadBytes, elapsedMs);
        els.uploadVal.textContent = mbps.toFixed(2);
        els.uploadSub.textContent = `${engine.calc_data_mb(uploadBytes).toFixed(1)} MB خلال ${(elapsedMs / 1000).toFixed(2)} ثانية`;
        setProgress(100, "اكتمل الفحص بنجاح");
        resolve(mbps);
      } else {
        reject(new Error("فشل اختبار الرفع (HTTP " + xhr.status + ")"));
      }
    };

    xhr.onerror = () => {
      signal.removeEventListener("abort", onAbort);
      reject(new Error("تعذر الاتصال بخادم الرفع"));
    };

    xhr.onabort = () => {
      signal.removeEventListener("abort", onAbort);
      reject(new DOMException("Aborted", "AbortError"));
    };

    xhr.open("POST", `${UPLOAD_ENDPOINT}?r=${Date.now()}`, true);
    xhr.setRequestHeader("Content-Type", "application/octet-stream");
    xhr.send(payload);
  });
}

function tierText(tier) {
  if (tier === 3) return "ممتاز — مناسب للبث عالي الجودة والألعاب والعمل السحابي.";
  if (tier === 2) return "جيد جدًا — مناسب للتصفح ومكالمات الفيديو والبث.";
  if (tier === 1) return "متوسط — مناسب للتصفح اليومي وتطبيقات المحادثة.";
  return "ضعيف — يُنصح بفحص الشبكة أو تجربة موقع أقرب للموجه.";
}

function readHistory() {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch (_) {
    return [];
  }
}

function saveHistoryItem(item) {
  const list = readHistory();
  list.unshift(item);
  const trimmed = list.slice(0, MAX_HISTORY);
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(trimmed));
  } catch (_) {}
  renderHistory(trimmed);
}

function renderHistory(items = readHistory()) {
  if (!items.length) {
    els.historyEmpty.classList.remove("hidden");
    els.historyTableWrap.classList.add("hidden");
    els.historyBody.innerHTML = "";
    return;
  }

  els.historyEmpty.classList.add("hidden");
  els.historyTableWrap.classList.remove("hidden");
  els.historyBody.innerHTML = items
    .map((it) => `
      <tr>
        <td>${escapeHtml(it.time)}</td>
        <td class="num">${Number(it.download).toFixed(2)} Mbps</td>
        <td class="num">${Number(it.upload).toFixed(2)} Mbps</td>
        <td class="num">${Number(it.ping).toFixed(0)} ms</td>
        <td class="num">${Number(it.jitter).toFixed(1)} ms</td>
        <td class="num">${Number(it.loss).toFixed(0)}%</td>
        <td class="num">${Number(it.stability).toFixed(0)}%</td>
        <td class="num">${Number(it.dataMb).toFixed(1)} MB</td>
      </tr>
    `)
    .join("");
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

async function runSpeedTest() {
  if (!engine) await loadRustEngine();
  if (activeController) activeController.abort();

  if (!navigator.onLine) {
    updateConnectionBadge();
    showSummary("لا يوجد اتصال بالإنترنت حاليًا. تحقق من الشبكة ثم أعد المحاولة.", "error");
    return;
  }

  const cfg = MODES[currentMode];
  let totalBytes = 0;
  const addBytes = (n) => {
    totalBytes += n;
    els.dataVal.textContent = engine.calc_data_mb(totalBytes).toFixed(1);
  };

  activeController = new AbortController();
  const { signal } = activeController;

  els.startBtn.disabled = true;
  els.retestBtn.disabled = true;
  els.modeEcoBtn.disabled = true;
  els.modeStandardBtn.disabled = true;
  resetDisplay();

  try {
    const net = await measurePingAndStability(cfg.probes, signal);
    const dl = await measureDownload(cfg.downloadBytes, signal, addBytes);
    const ul = await measureUpload(cfg.uploadBytes, signal, addBytes);
    const dataMb = engine.calc_data_mb(totalBytes);
    const tier = engine.quality_tier(dl, ul, net.median, net.stability);

    setActiveCard(null);
    const nowLabel = new Date().toLocaleString("ar-EG", {
      dateStyle: "short",
      timeStyle: "short"
    });

    saveHistoryItem({
      time: nowLabel,
      download: dl,
      upload: ul,
      ping: net.median,
      jitter: net.jitter,
      loss: net.lossPct,
      stability: net.stability,
      dataMb
    });

    showSummary(
      `النتيجة (${cfg.label}): التنزيل ${dl.toFixed(2)} Mbps • الرفع ${ul.toFixed(2)} Mbps • Ping ${net.median.toFixed(0)} ms • الاستقرار ${net.stability.toFixed(0)}% — ${tierText(tier)}`,
      "ok"
    );
  } catch (err) {
    setActiveCard(null);
    if (err && err.name === "AbortError") return;
    setProgress(0, "تعذر إكمال الفحص");
    showSummary("حدث خطأ أثناء الفحص: " + (err && err.message ? err.message : "تحقق من اتصالك بالإنترنت"), "error");
  } finally {
    els.startBtn.disabled = false;
    els.retestBtn.disabled = false;
    els.modeEcoBtn.disabled = false;
    els.modeStandardBtn.disabled = false;
  }
}

els.modeEcoBtn.addEventListener("click", () => setMode("eco"));
els.modeStandardBtn.addEventListener("click", () => setMode("standard"));
els.startBtn.addEventListener("click", runSpeedTest);
els.retestBtn.addEventListener("click", runSpeedTest);
els.clearHistoryBtn.addEventListener("click", () => {
  try { localStorage.removeItem(HISTORY_KEY); } catch (_) {}
  renderHistory([]);
  showSummary("تم مسح سجل الاختبارات المحلي.", "ok");
});

window.addEventListener("online", updateConnectionBadge);
window.addEventListener("offline", updateConnectionBadge);

updateConnectionBadge();
renderHistory();
loadRustEngine();
