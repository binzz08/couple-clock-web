// ESP32-C3 Couple Clock v4.0 — GitHub Pages Static Controller + Firebase RTDB
const $ = (id) => document.getElementById(id);

const LS_FB_URL  = "c3_v4_fb_url";
const LS_FB_AUTH = "c3_v4_fb_auth";

let wifiList = [];
let srcImage = null;
let xbmBytes = new Uint8Array(1024);

// ===================== TOAST & TABS =====================
function showToast(msg, isErr = false) {
  const t = $("toast");
  t.textContent = msg;
  t.style.borderColor = isErr ? "#ef4444" : "#4ade80";
  t.classList.remove("hidden");
  clearTimeout(t._tm);
  t._tm = setTimeout(() => t.classList.add("hidden"), 3200);
}

document.querySelectorAll(".tab-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".tab-btn").forEach((b) => b.classList.remove("active"));
    document.querySelectorAll(".tab-panel").forEach((p) => p.classList.remove("active"));
    btn.classList.add("active");
    $(btn.dataset.tab).classList.add("active");
  });
});

// ===================== FIREBASE REST HELPER =====================
function getFbBase() {
  return $("fbUrl").value.trim().replace(/\/+$/, "");
}

async function fbFetch(path, method = "GET", bodyObj = null) {
  const base = getFbBase();
  if (!base || !base.startsWith("https://")) {
    throw new Error("Chưa nhập Firebase Realtime DB URL (https://...)");
  }
  const auth = $("fbAuth").value.trim();
  const sep = path.includes("?") ? "&" : "?";
  const url = base + path + (auth ? `${sep}auth=${encodeURIComponent(auth)}` : "");
  const opts = { method, headers: {} };
  if (bodyObj !== null) {
    opts.headers["Content-Type"] = "application/json";
    opts.body = JSON.stringify(bodyObj);
  }
  const res = await fetch(url, opts);
  if (!res.ok) throw new Error(`Firebase HTTP ${res.status}`);
  return res.json();
}

function fmtVnd(n) {
  return Number(n || 0).toLocaleString("vi-VN") + " VNĐ";
}

function toAscii(str) {
  return String(str || "")
    .replace(/đ/g, "d").replace(/Đ/g, "D")
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

// ===================== LOAD ALL DATA FROM FIREBASE =====================
async function refreshAllFromFirebase() {
  if (!getFbBase()) return;
  try {
    const [cfg, devs, wifis, tx] = await Promise.all([
      fbFetch("/config.json"),
      fbFetch("/devices.json"),
      fbFetch("/wifi_shared.json"),
      fbFetch("/taixiu.json"),
    ]);

    $("fbStatusPill").textContent = "Firebase: Đã kết nối";
    $("fbStatusPill").className = "pill pill-on";

    // 1. Config
    if (cfg) {
      if (cfg.gemini_key) $("geminiKey").value = cfg.gemini_key;
      if (cfg.gemini_model) $("geminiModel").value = cfg.gemini_model;
      if (cfg.clock_title) $("clockTitle").value = cfg.clock_title;
      if (Array.isArray(cfg.quick_q) && cfg.quick_q.length) {
        $("quickQInput").value = cfg.quick_q.join("\n");
      }
      if (Array.isArray(cfg.predict_words) && cfg.predict_words.length) {
        $("predictWordsInput").value = cfg.predict_words.join(", ");
      }
    }

    // 2. Live Devices
    renderDevice("binh", devs && devs.binh);
    renderDevice("chau", devs && devs.chau);

    // 3. Multi-WiFi list
    wifiList = Array.isArray(wifis) ? wifis.filter((w) => w && w.s) : [];
    renderWifiList();

    // 4. Tai Xiu
    renderTaiXiu(tx || {});
    loadGeminiHistory();
  } catch (err) {
    $("fbStatusPill").textContent = "Firebase: Lỗi kết nối";
    $("fbStatusPill").className = "pill pill-off";
    showToast(err.message, true);
  }
}

function renderDevice(prefix, d) {
  if (!d) return;
  const ageSec = d.ts ? Math.max(0, Math.floor(Date.now() / 1000 + 7 * 3600 - d.ts)) : 9999;
  $(prefix + "Online").textContent = ageSec < 180 ? "Đang online" : `Cập nhật ${Math.floor(ageSec / 60)}p trước`;
  $(prefix + "Online").style.color = ageSec < 180 ? "#4ade80" : "#94a3b8";
  $(prefix + "Metrics").textContent =
    `Pin: ${d.bat ?? "--"}% (${d.vbat ?? "--"}V) • Wi-Fi: ${d.ssid || "Offline"} (${d.wn ?? 0}/20) • Ảnh: v${d.pxv ?? 0} • ${fmtVnd(d.bal)}`;
}

// ===================== MULTI-WIFI MANAGER (20 MANG) =====================
function renderWifiList() {
  const box = $("wifiListBox");
  if (!wifiList.length) {
    box.innerHTML = `<div class="hint">Chưa có mạng Wi-Fi nào trên Firebase.</div>`;
    return;
  }
  box.innerHTML = wifiList.map((w, i) => `
    <div class="list-item">
      <span><strong>${i + 1}. ${escapeHtml(w.s)}</strong> <small style="color:#64748b">(${w.p ? "Có mật khẩu" : "Mở"})</small></span>
      <button class="btn btn-danger btn-sm" onclick="deleteWifi(${i})">Xóa</button>
    </div>
  `).join("");
}

window.deleteWifi = async (idx) => {
  wifiList.splice(idx, 1);
  try {
    await fbFetch("/wifi_shared.json", "PUT", wifiList);
    renderWifiList();
    showToast("Đã xóa Wi-Fi khỏi danh sách đồng bộ!");
  } catch (e) { showToast(e.message, true); }
};

$("btnAddWifi").onclick = async () => {
  const s = $("newWifiSsid").value.trim();
  const p = $("newWifiPass").value;
  if (!s) return showToast("Nhập tên Wi-Fi (SSID) trước!", true);
  const exist = wifiList.findIndex((w) => w.s === s);
  if (exist >= 0) wifiList[exist].p = p;
  else {
    wifiList.unshift({ s, p });
    if (wifiList.length > 20) wifiList = wifiList.slice(0, 20);
  }
  try {
    await fbFetch("/wifi_shared.json", "PUT", wifiList);
    $("newWifiSsid").value = "";
    $("newWifiPass").value = "";
    renderWifiList();
    showToast("Đã lưu Wi-Fi — 2 đồng hồ sẽ tự đồng bộ cả qua Firebase & ESP-NOW!");
  } catch (e) { showToast(e.message, true); }
};

// ===================== CONFIG, MESSAGE & BA VI WEATHER =====================
$("btnConnectFb").onclick = () => {
  localStorage.setItem(LS_FB_URL, getFbBase());
  localStorage.setItem(LS_FB_AUTH, $("fbAuth").value.trim());
  refreshAllFromFirebase();
  showToast("Đã lưu thông tin Firebase trên trình duyệt!");
};

$("btnRefreshAll").onclick = refreshAllFromFirebase;

$("btnSaveCloudConfig").onclick = async () => {
  try {
    await fbFetch("/config.json", "PATCH", {
      gemini_key: $("geminiKey").value.trim(),
      gemini_model: $("geminiModel").value,
      clock_title: toAscii($("clockTitle").value.trim() || "BINH & CHAU"),
    });
    showToast("Đã đồng bộ Gemini API Key & Cấu hình lên Firebase!");
  } catch (e) { showToast(e.message, true); }
};

$("btnSendMsg").onclick = async () => {
  const dest = $("msgTarget").value;
  const text = toAscii($("msgText").value.trim());
  if (!text) return showToast("Hãy nhập nội dung tin nhắn!", true);
  try {
    await fbFetch(`/messages/${dest}.json`, "PUT", {
      from: "WEB",
      text,
      ts: Math.floor(Date.now() / 1000) + 7 * 3600,
    });
    $("msgText").value = "";
    showToast("Đã gửi tin nhắn tới màn hình OLED!");
  } catch (e) { showToast(e.message, true); }
};

async function fetchBaViWeather() {
  try {
    const r = await fetch("https://api.open-meteo.com/v1/forecast?latitude=21.19&longitude=105.42&current=temperature_2m,relative_humidity_2m,weather_code,is_day&timezone=Asia%2FBangkok");
    const j = await r.json();
    const c = j.current;
    const t = Math.round(c.temperature_2m);
    const h = Math.round(c.relative_humidity_2m);
    const desc = c.weather_code >= 95 ? "Giông bão" : c.weather_code >= 51 ? "Có mưa" : c.weather_code >= 3 ? "Nhiều mây" : c.is_day ? "Trời nắng" : "Đêm quang";
    $("baviWeatherPill").textContent = `Ba Vì: ${t}°C • ${h}%`;
    $("baviDetail").textContent = `Hiện tại: ${t}°C | Độ ẩm ${h}% | ${desc} (tự động đồng bộ mỗi 60s trên ESP32)`;
  } catch {
    $("baviWeatherPill").textContent = "Ba Vì: Lỗi tải";
  }
}
$("btnFetchBaVi").onclick = fetchBaViWeather;

// ===================== TAI XIU & DATABASE CLEANER =====================
function renderTaiXiu(tx) {
  $("txBalBinh").textContent = fmtVnd(tx.bal_binh ?? 1000000);
  $("txBalChau").textContent = fmtVnd(tx.bal_chau ?? 1000000);
  $("txStatBinh").textContent = `Thắng: ${tx.win_binh || 0} • Thua: ${tx.lose_binh || 0}`;
  $("txStatChau").textContent = `Thắng: ${tx.win_chau || 0} • Thua: ${tx.lose_chau || 0}`;

  const r = tx.round;
  if (r && r.id) {
    const doors = ["TÀI", "XỈU", "CHẴN", "LẺ"];
    const resTxt = r.d1 ? `🎲 ${r.d1}-${r.d2}-${r.d3} = <strong>${r.total} (${r.tai ? "TÀI" : "XỈU"})</strong>` : "Đang đặt cược / xóc đĩa...";
    $("txRoundBox").innerHTML = `
      <div><strong>Ván #${r.id}</strong> — ${resTxt}</div>
      <div class="hint" style="margin:4px 0 0">
        Bình cược: ${r.binh_amt ? `${doors[r.binh_door || 0]} (${fmtVnd(r.binh_amt)})` : "Chưa cược"} •
        Châu cược: ${r.chau_amt ? `${doors[r.chau_door || 0]} (${fmtVnd(r.chau_amt)})` : "Chưa cược"}
      </div>`;
  } else {
    $("txRoundBox").textContent = "Chưa có ván Tài Xỉu đang diễn ra.";
  }

  const hist = Array.isArray(tx.history) ? tx.history : [];
  $("txRoadBar").innerHTML = hist.length
    ? hist.map((h) => `<span class="road-dot ${h.tai ? "dot-tai" : "dot-xiu"}" title="${h.d1}-${h.d2}-${h.d3} = ${h.tot}">${h.tai ? "T" : "X"}</span>`).join("")
    : `<span class="hint" style="margin:0">Chưa có cầu nào.</span>`;

  $("txHistTable").innerHTML = hist.map((h, i) => `
    <div class="list-item">
      <span>Ván -${i + 1}: 🎲 ${h.d1} + ${h.d2} + ${h.d3} = <strong>${h.tot}</strong></span>
      <strong style="color:${h.tai ? "#ec4899" : "#38bdf8"}">${h.tai ? "● TÀI" : "○ XỈU"}</strong>
    </div>
  `).join("");
}

$("btnSetBalance").onclick = async () => {
  const key = $("setBalTarget").value;
  const val = Math.max(0, parseInt($("setBalAmount").value || "0", 10));
  try {
    await fbFetch("/taixiu.json", "PATCH", {
      [key]: val,
      force_bal_ts: Math.floor(Date.now() / 1000) + 7 * 3600,
    });
    showToast(`Đã cập nhật số dư thành ${fmtVnd(val)}!`);
    refreshAllFromFirebase();
  } catch (e) { showToast(e.message, true); }
};

$("btnTransfer").onclick = async () => {
  const dir = $("trDir").value;
  const amt = Math.max(10000, parseInt($("trAmt").value || "0", 10));
  const trNode = dir === "b2c" ? "transfer_to_chau" : "transfer_to_binh";
  try {
    const tx = (await fbFetch("/taixiu.json")) || {};
    let b = Number(tx.bal_binh ?? 1000000);
    let c = Number(tx.bal_chau ?? 1000000);
    if (dir === "b2c") { b = Math.max(0, b - amt); c += amt; }
    else { c = Math.max(0, c - amt); b += amt; }
    await fbFetch("/taixiu.json", "PATCH", {
      bal_binh: b,
      bal_chau: c,
      force_bal_ts: Math.floor(Date.now() / 1000) + 7 * 3600,
      [trNode]: { amt, ts: Math.floor(Date.now() / 1000) + 7 * 3600 },
    });
    showToast(`Đã chuyển cứu trợ ${fmtVnd(amt)} thành công!`);
    refreshAllFromFirebase();
  } catch (e) { showToast(e.message, true); }
};

$("btnCleanDb").onclick = async () => {
  if (!confirm("Xác nhận XÓA sạch lịch sử ván Tài Xỉu cũ, tin nhắn cũ và log chat Gemini trên Firebase?")) return;
  try {
    await Promise.all([
      fbFetch("/taixiu/history.json", "DELETE"),
      fbFetch("/taixiu/round.json", "DELETE"),
      fbFetch("/messages.json", "DELETE"),
      fbFetch("/gemini/history.json", "DELETE"),
    ]);
    showToast("Đã dọn sạch toàn bộ dữ liệu rác trên Firebase!");
    refreshAllFromFirebase();
  } catch (e) { showToast(e.message, true); }
};

// ===================== PIXEL IMAGE 128x64 (CANVAS -> XBM 1024B) =====================
function renderPixelPreview() {
  const th = Number($("pxThreshold").value);
  const inv = $("pxInvert").checked;
  $("pxThVal").textContent = th;
  if (!srcImage) return;

  const cv = $("pxCanvas");
  const ctx = cv.getContext("2d");
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, 128, 64);

  // Center-crop giu ti le
  const scale = Math.max(128 / srcImage.width, 64 / srcImage.height);
  const nw = srcImage.width * scale;
  const nh = srcImage.height * scale;
  ctx.drawImage(srcImage, (128 - nw) / 2, (64 - nh) / 2, nw, nh);

  const imgData = ctx.getImageData(0, 0, 128, 64);
  const d = imgData.data;
  xbmBytes.fill(0);

  for (let y = 0; y < 64; y++) {
    for (let x = 0; x < 128; x++) {
      const idx = (y * 128 + x) * 4;
      const lum = 0.299 * d[idx] + 0.587 * d[idx + 1] + 0.114 * d[idx + 2];
      let on = lum >= th;
      if (inv) on = !on;
      d[idx] = d[idx + 1] = d[idx + 2] = on ? 255 : 0;
      d[idx + 3] = 255;
      if (on) xbmBytes[y * 16 + (x >> 3)] |= 1 << (x & 7);
    }
  }
  ctx.putImageData(imgData, 0, 0);
}

$("pxFile").onchange = (e) => {
  const f = e.target.files[0];
  if (!f) return;
  const fr = new FileReader();
  fr.onload = () => {
    const im = new Image();
    im.onload = () => {
      srcImage = im;
      renderPixelPreview();
      $("pxProgress").textContent = "Đã sẵn sàng nạp (1024 bytes XBM).";
    };
    im.src = fr.result;
  };
  fr.readAsDataURL(f);
};
$("pxThreshold").oninput = renderPixelPreview;
$("pxInvert").onchange = renderPixelPreview;

// Cach 1: Day Base64 1024B len Firebase -> ESP32 tu dong tai ve luu Flash
$("btnUploadFirebase").onclick = async () => {
  if (!srcImage) return showToast("Hãy chọn ảnh trước!", true);
  try {
    $("pxProgress").textContent = "Đang mã hóa và đẩy ảnh lên Firebase...";
    let bin = "";
    for (let i = 0; i < xbmBytes.length; i++) bin += String.fromCharCode(xbmBytes[i]);
    const b64 = btoa(bin);
    const ver = Math.floor(Date.now() / 1000);
    await fbFetch("/pixel_img.json", "PUT", b64);
    await fbFetch("/config.json", "PATCH", { pixel_ver: ver });
    $("pxProgress").textContent = "100% Thành công! Đồng hồ sẽ tự tải ảnh về Flash trong 60 giây.";
    showToast("Đã đẩy ảnh Pixel lên Firebase!");
  } catch (e) {
    $("pxProgress").textContent = "Lỗi: " + e.message;
    showToast(e.message, true);
  }
};

// Cach 2: Nap truc tiep qua ESP32 AP bang 4 chunk RAW binary 256 byte/chunk
$("btnUploadDirect").onclick = async () => {
  if (!srcImage) return showToast("Hãy chọn ảnh trước!", true);
  const host = $("espDirectUrl").value.trim().replace(/\/+$/, "");
  try {
    for (let c = 0; c < 4; c++) {
      $("pxProgress").textContent = `Đang nạp trực tiếp... ${(c + 1) * 25}%`;
      const res = await fetch(`${host}/upload_img?chunk=${c}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/octet-stream",
          "X-Chunk": String(c),
        },
        body: xbmBytes.slice(c * 256, (c + 1) * 256),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status} tại chunk ${c}`);
    }
    $("pxProgress").textContent = "25% → 50% → 75% → 100% Thành công! Ảnh đã lưu Flash.";
    showToast("Nạp ảnh trực tiếp lên OLED thành công!");
  } catch (e) {
    $("pxProgress").textContent = "Lỗi nạp trực tiếp (hãy kết nối Wi-Fi AP ESP32_MINI_CLOCK): " + e.message;
    showToast("Không kết nối được AP ESP32!", true);
  }
};

// ===================== BANG CHU LED & GEMINI PRESETS/HISTORY =====================
$("btnPushMarquee").onclick = async () => {
  const txt = toAscii($("ledMarqueeInput").value.trim());
  if (!txt) return showToast("Nhập câu chữ chạy LED trước!", true);
  try {
    await fbFetch("/config.json", "PATCH", {
      marquee_text: txt,
      marquee_ts: Math.floor(Date.now() / 1000) + 7 * 3600,
    });
    $("ledMarqueeInput").value = "";
    showToast("Đã đẩy câu Chữ Chạy LED xuống 2 đồng hồ!");
  } catch (e) { showToast(e.message, true); }
};

$("btnSavePresets").onclick = async () => {
  const qs = $("quickQInput").value.split("\n").map((s) => toAscii(s.trim())).filter(Boolean).slice(0, 6);
  const pw = $("predictWordsInput").value.split(",").map((s) => toAscii(s.trim()).toUpperCase()).filter(Boolean).slice(0, 6);
  try {
    await fbFetch("/config.json", "PATCH", { quick_q: qs, predict_words: pw });
    showToast("Đã lưu bộ câu hỏi nhanh & từ gợi ý lên Firebase!");
  } catch (e) { showToast(e.message, true); }
};

async function loadGeminiHistory() {
  if (!getFbBase()) return;
  try {
    const data = await fbFetch("/gemini/history.json");
    const box = $("geminiHistBox");
    if (!data) {
      box.innerHTML = `<div class="hint">Chưa có lịch sử chat Gemini nào.</div>`;
      return;
    }
    const list = Object.values(data).sort((a, b) => (b.ts || 0) - (a.ts || 0)).slice(0, 20);
    box.innerHTML = list.map((it) => `
      <div class="chat-item">
        <div class="chat-q">[${escapeHtml(it.by || "ESP32")}] Hỏi: ${escapeHtml(it.q || "")}</div>
        <div class="chat-a">Gemini: ${escapeHtml(it.a || "")}</div>
      </div>
    `).join("");
  } catch {}
}
$("btnLoadGeminiHist").onclick = loadGeminiHistory;

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (m) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m]));
}

// ===================== INIT =====================
(function init() {
  $("fbUrl").value = localStorage.getItem(LS_FB_URL) || "";
  $("fbAuth").value = localStorage.getItem(LS_FB_AUTH) || "";
  fetchBaViWeather();
  if ($("fbUrl").value) refreshAllFromFirebase();
  setInterval(() => { if ($("fbUrl").value) refreshAllFromFirebase(); }, 15000);
})();
