// ESP32-C3 Couple Clock v5.0 — Unified GitHub Pages Controller + Firebase RTDB
const $ = (id) => document.getElementById(id);

const LS_FB_URL  = "c3_v4_fb_url";
const LS_FB_AUTH = "c3_v4_fb_auth";

let wifiList = [];
let srcImage = null;
let xbmBytes = new Uint8Array(1024);

function showToast(msg, isErr = false) {
  const t = $("toast");
  t.textContent = msg;
  t.style.borderColor = isErr ? "#ef4444" : "#4ade80";
  t.classList.remove("hidden");
  clearTimeout(t._tm);
  t._tm = setTimeout(() => t.classList.add("hidden"), 3000);
}

document.querySelectorAll(".tab-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".tab-btn").forEach((b) => b.classList.remove("active"));
    document.querySelectorAll(".tab-panel").forEach((p) => p.classList.remove("active"));
    btn.classList.add("active");
    $(btn.dataset.tab).classList.add("active");
  });
});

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

function fmtVnd(n) { return Number(n || 0).toLocaleString("vi-VN") + " VNĐ"; }
function escapeHtml(s) {
  return String(s || "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
function toAscii(str) {
  return String(str || "").replace(/đ/g, "d").replace(/Đ/g, "D").normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}
function bytesToBase64(bytes) {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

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
    const ct = $("clockTitle");
    if (cfg && cfg.clock_title && ct) ct.value = cfg.clock_title;
    renderDevice("binh", devs && devs.binh);
    renderDevice("chau", devs && devs.chau);
    wifiList = Array.isArray(wifis) ? wifis.filter((w) => w && w.s) : [];
    renderWifiList();
    renderTaiXiu(tx || {});
  } catch (err) {
    $("fbStatusPill").textContent = "Firebase: Lỗi kết nối";
    $("fbStatusPill").className = "pill pill-off";
    showToast(err.message, true);
  }
}

const MOODS = ["Vui", "Nhớ", "Yêu", "Đói", "Mệt", "Buồn", "Ngủ", "Bận"];
function renderDevice(prefix, d) {
  if (!d) return;
  const ageSec = d.ts ? Math.max(0, Math.floor(Date.now() / 1000 + 7 * 3600 - d.ts)) : 9999;
  $(prefix + "Online").textContent = ageSec < 180 ? "Đang online" : `${Math.floor(ageSec / 60)}p trước`;
  $(prefix + "Online").style.color = ageSec < 180 ? "#4ade80" : "#94a3b8";
  const m = MOODS[d.mood ?? 0] || "Vui";
  $(prefix + "Metrics").textContent = `Pin: ${d.bat ?? "--"}% • Wi-Fi: ${d.ssid || "Offline"} (${d.wn ?? 0}/20) • ${m} • Ảnh: v${d.pxv ?? 0} • ${fmtVnd(d.bal)}`;
}

// ===================== WI-FI MANAGER =====================
function renderWifiList() {
  const box = $("wifiListBox");
  if (!wifiList.length) { box.innerHTML = `<div class="hint">Chưa có mạng Wi-Fi nào trên Firebase.</div>`; return; }
  box.innerHTML = wifiList.map((w, i) => `
    <div class="list-item">
      <span><strong>${i + 1}. ${escapeHtml(w.s)}</strong> <small style="color:#64748b">(${w.p ? "Có pass" : "Mở"})</small></span>
      <button class="btn btn-danger btn-sm" onclick="deleteWifi(${i})">Xóa</button>
    </div>`).join("");
}
window.deleteWifi = async (idx) => {
  wifiList.splice(idx, 1);
  try { await fbFetch("/wifi_shared.json", "PUT", wifiList); renderWifiList(); showToast("Đã xóa Wi-Fi!"); }
  catch (e) { showToast(e.message, true); }
};
$("btnAddWifi").onclick = async () => {
  const s = $("newWifiSsid").value.trim(), p = $("newWifiPass").value;
  if (!s) return showToast("Nhập SSID trước!", true);
  const exist = wifiList.findIndex((w) => w.s === s);
  if (exist >= 0) wifiList[exist].p = p;
  else { wifiList.unshift({ s, p }); if (wifiList.length > 20) wifiList = wifiList.slice(0, 20); }
  try {
    await fbFetch("/wifi_shared.json", "PUT", wifiList);
    $("newWifiSsid").value = ""; $("newWifiPass").value = "";
    renderWifiList(); showToast("Đã đồng bộ Wi-Fi cho cả 2 đồng hồ!");
  } catch (e) { showToast(e.message, true); }
};

// ===================== CONFIG & BA VI WEATHER =====================
$("btnConnectFb").onclick = () => {
  localStorage.setItem(LS_FB_URL, getFbBase());
  localStorage.setItem(LS_FB_AUTH, $("fbAuth").value.trim());
  refreshAllFromFirebase();
  fetchBaViWeather();
  showToast("Đã lưu kết nối Firebase!");
};
$("btnRefreshAll").onclick = () => { refreshAllFromFirebase(); fetchBaViWeather(); };
$("btnSaveCloudConfig").onclick = async () => {
  try {
    await fbFetch("/config.json", "PATCH", { clock_title: toAscii($("clockTitle").value.trim() || "BINH & CHAU") });
    showToast("Đã cập nhật tên đồng hồ!");
  } catch (e) { showToast(e.message, true); }
};

async function fetchBaViWeather() {
  try {
    const r = await fetch("https://api.open-meteo.com/v1/forecast?latitude=21.19&longitude=105.42&current=temperature_2m,relative_humidity_2m,weather_code,is_day&timezone=Asia%2FBangkok");
    const j = await r.json();
    const c = j.current;
    const t = Math.round(c.temperature_2m), h = Math.round(c.relative_humidity_2m);
    const wmo = c.weather_code, isDay = c.is_day;
    const wcode = wmo >= 95 ? 4 : wmo >= 51 ? 3 : (wmo >= 45 || wmo === 3) ? 2 : (wmo === 1 || wmo === 2) ? 1 : (isDay === 0 ? 5 : 0);
    const desc = wmo >= 95 ? "Giông bão" : wmo >= 51 ? "Có mưa" : wmo >= 3 ? "Nhiều mây" : isDay ? "Trời nắng" : "Đêm quang";
    $("baviWeatherPill").textContent = `Ba Vì: ${t}°C • ${h}%`;
    $("baviDetail").textContent = `Hiện tại: ${t}°C | Độ ẩm ${h}% | ${desc} (tự đẩy lên Firebase /weather.json)`;
    if (getFbBase()) {
      await fbFetch("/weather.json", "PUT", { temp: t, hum: h, code: wcode, ts: Math.floor(Date.now() / 1000) + 7 * 3600 });
    }
  } catch { $("baviWeatherPill").textContent = "Ba Vì: Lỗi tải"; }
}
$("btnFetchBaVi").onclick = fetchBaViWeather;

// ===================== LOVE PING, MSG & MARQUEE =====================
async function sendWebLove(kind) {
  const dest = $("loveTarget").value;
  try {
    await fbFetch(`/love_ping/${dest}.json`, "PUT", {
      from: "WEB", kind, mood: 2, ts: Math.floor(Date.now() / 1000) + 7 * 3600
    });
    showToast("Đã gửi popup trái tim + đèn xanh!");
  } catch (e) { showToast(e.message, true); }
}
$("btnLoveNho").onclick = () => sendWebLove(0);
$("btnLoveYeu").onclick = () => sendWebLove(1);
$("btnLoveOm").onclick  = () => sendWebLove(2);

$("btnSendMsg").onclick = async () => {
  const dest = $("msgTarget").value, text = toAscii($("msgText").value.trim());
  if (!text) return showToast("Nhập nội dung tin nhắn!", true);
  try {
    await fbFetch(`/messages/${dest}.json`, "PUT", { from: "WEB", text, ts: Math.floor(Date.now() / 1000) + 7 * 3600 });
    $("msgText").value = ""; showToast("Đã gửi tin nhắn tới đồng hồ!");
  } catch (e) { showToast(e.message, true); }
};
$("btnPushMarquee").onclick = async () => {
  const text = toAscii($("ledMarqueeInput").value.trim());
  if (!text) return showToast("Nhập chữ chạy LED!", true);
  try {
    await fbFetch("/config.json", "PATCH", { marquee_text: text, marquee_ts: Math.floor(Date.now() / 1000) + 7 * 3600 });
    $("ledMarqueeInput").value = ""; showToast("Đã đẩy chữ chạy LED!");
  } catch (e) { showToast(e.message, true); }
};

// ===================== TAI XIU =====================
function renderTaiXiu(tx) {
  $("txBalBinh").textContent = fmtVnd(tx.bal_binh ?? 1000000);
  $("txBalChau").textContent = fmtVnd(tx.bal_chau ?? 1000000);
  $("txStatBinh").textContent = `Thắng: ${tx.win_binh || 0} • Thua: ${tx.lose_binh || 0}`;
  $("txStatChau").textContent = `Thắng: ${tx.win_chau || 0} • Thua: ${tx.lose_chau || 0}`;
  const r = tx.round;
  if (r && r.id) {
    const doors = ["TÀI", "XỈU", "CHẴN", "LẺ"];
    const resTxt = r.d1 ? `🎲 ${r.d1}-${r.d2}-${r.d3} = <strong>${r.total} (${r.tai ? "TÀI" : "XỈU"})</strong>` : "Đang đặt cược / xóc đĩa...";
    $("txRoundBox").innerHTML = `<div><strong>Ván #${r.id}</strong> — ${resTxt}</div>
      <div class="hint" style="margin:4px 0 0">Bình: ${r.binh_amt ? `${doors[r.binh_door || 0]} (${fmtVnd(r.binh_amt)})` : "--"} • Châu: ${r.chau_amt ? `${doors[r.chau_door || 0]} (${fmtVnd(r.chau_amt)})` : "--"}</div>`;
  } else $("txRoundBox").textContent = "Chưa có ván Tài Xỉu đang diễn ra.";
  const hist = Array.isArray(tx.history) ? tx.history : [];
  $("txRoadBar").innerHTML = hist.length ? hist.map((h) => `<span class="road-dot ${h.tai ? "dot-tai" : "dot-xiu"}">${h.tai ? "T" : "X"}</span>`).join("") : `<span class="hint">Chưa có cầu.</span>`;
  $("txHistTable").innerHTML = hist.map((h, i) => `<div class="list-item"><span>#${i + 1}: ${h.d1}-${h.d2}-${h.d3} = <strong>${h.tot}</strong></span><span>${h.tai ? "TÀI ●" : "XỈU ○"}</span></div>`).join("");
}
$("btnSetBalance").onclick = async () => {
  const key = $("setBalTarget").value, val = Math.max(0, parseInt($("setBalAmount").value || "0", 10));
  try { await fbFetch("/taixiu.json", "PATCH", { [key]: val, force_bal_ts: Math.floor(Date.now() / 1000) + 7 * 3600 }); refreshAllFromFirebase(); showToast("Đã set số dư VNĐ!"); }
  catch (e) { showToast(e.message, true); }
};
$("btnTransfer").onclick = async () => {
  const dir = $("trDir").value, amt = Math.max(0, parseInt($("trAmt").value || "0", 10));
  if (!amt) return;
  try {
    await fbFetch(`/taixiu/${dir === "b2c" ? "transfer_to_chau" : "transfer_to_binh"}.json`, "PUT", { amt, ts: Math.floor(Date.now() / 1000) + 7 * 3600 });
    showToast(`Đã gửi cứu trợ ${fmtVnd(amt)}!`);
  } catch (e) { showToast(e.message, true); }
};
$("btnCleanDb").onclick = async () => {
  if (!confirm("Xóa sạch lịch sử Tài Xỉu, tin nhắn cũ và love ping rác?")) return;
  try {
    await Promise.all([
      fbFetch("/taixiu/history.json", "DELETE"),
      fbFetch("/taixiu/round.json", "DELETE"),
      fbFetch("/messages.json", "DELETE"),
      fbFetch("/love_ping.json", "DELETE"),
      fbFetch("/gemini.json", "DELETE"),
    ]);
    refreshAllFromFirebase(); showToast("Đã dọn sạch database!");
  } catch (e) { showToast(e.message, true); }
};

// ===================== ULTRA-FINE 128x64 PHOTO UPLOADER (ATKINSON / FLOYD-STEINBERG) =====================
$("pxFile").onchange = (e) => {
  const f = e.target.files[0]; if (!f) return;
  const fr = new FileReader();
  fr.onload = () => { const img = new Image(); img.onload = () => { srcImage = img; renderPixelPreview(); }; img.src = fr.result; };
  fr.readAsDataURL(f);
};
["pxMode", "pxBias", "pxContrast", "pxInvert"].forEach((id) => {
  $(id).addEventListener("input", renderPixelPreview);
  $(id).addEventListener("change", renderPixelPreview);
});

function renderPixelPreview() {
  const mode = $("pxMode").value;
  const bias = parseInt($("pxBias").value, 10);
  const ctr  = parseFloat($("pxContrast").value);
  const inv  = $("pxInvert").checked;
  $("pxBiasVal").textContent = bias;
  $("pxContrastVal").textContent = ctr.toFixed(2);
  if (!srcImage) return;

  const cv = $("pxCanvas"), ctx = cv.getContext("2d");
  ctx.fillStyle = "#000"; ctx.fillRect(0, 0, 128, 64);
  const sc = Math.max(128 / srcImage.width, 64 / srcImage.height);
  const nw = srcImage.width * sc, nh = srcImage.height * sc;
  ctx.drawImage(srcImage, (128 - nw) / 2, (64 - nh) / 2, nw, nh);

  const imgData = ctx.getImageData(0, 0, 128, 64), d = imgData.data;
  const gray = new Float32Array(128 * 64);
  for (let i = 0; i < 8192; i++) {
    let l = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2];
    l = (l - 128) * ctr + 128 + bias;
    gray[i] = Math.max(0, Math.min(255, l));
  }

  xbmBytes.fill(0);
  for (let y = 0; y < 64; y++) {
    for (let x = 0; x < 128; x++) {
      const idx = y * 128 + x;
      const old = gray[idx], nv = old >= 128 ? 255 : 0, err = old - nv;
      gray[idx] = nv;
      if (mode === "atk") {
        const e = err / 8;
        if (x + 1 < 128) gray[idx + 1] += e;
        if (x + 2 < 128) gray[idx + 2] += e;
        if (y + 1 < 64) {
          if (x > 0) gray[idx + 127] += e;
          gray[idx + 128] += e;
          if (x + 1 < 128) gray[idx + 129] += e;
        }
        if (y + 2 < 64) gray[idx + 256] += e;
      } else if (mode === "fs") {
        if (x + 1 < 128) gray[idx + 1] += err * 7 / 16;
        if (y + 1 < 64) {
          if (x > 0) gray[idx + 127] += err * 3 / 16;
          gray[idx + 128] += err * 5 / 16;
          if (x + 1 < 128) gray[idx + 129] += err / 16;
        }
      }
      const on = (nv === 255) !== inv;
      const o = idx * 4;
      d[o] = d[o + 1] = d[o + 2] = on ? 255 : 0; d[o + 3] = 255;
      if (on) xbmBytes[y * 16 + (x >> 3)] |= (1 << (x & 7));
    }
  }
  ctx.putImageData(imgData, 0, 0);
  $("pxProgress").textContent = "Ảnh siêu nét 1px sẵn sàng (1024 bytes)!";
}

$("btnUploadFirebase").onclick = async () => {
  if (!srcImage) return showToast("Hãy chọn ảnh trước!", true);
  try {
    $("pxProgress").textContent = "Đang đẩy ảnh siêu nét lên Firebase...";
    const b64 = bytesToBase64(xbmBytes);
    const ver = Math.floor(Date.now() / 1000);
    await fbFetch("/pixel_img.json", "PUT", b64);
    await fbFetch("/config.json", "PATCH", { pixel_ver: ver });
    $("pxProgress").textContent = `100% Thành công! (v${ver}) — 2 máy tự tải về nền!`;
    showToast("Đã đẩy ảnh siêu nét lên Firebase!");
  } catch (e) { $("pxProgress").textContent = "Lỗi: " + e.message; showToast(e.message, true); }
};

$("btnUploadDirect").onclick = async () => {
  if (!srcImage) return showToast("Hãy chọn ảnh trước!", true);
  const base = $("espDirectUrl").value.trim().replace(/\/+$/, "");
  try {
    for (let c = 0; c < 4; c++) {
      $("pxProgress").textContent = `Đang nạp trực tiếp... ${(c + 1) * 25}%`;
      const res = await fetch(`${base}/upload_img?chunk=${c}`, {
        method: "POST",
        headers: { "Content-Type": "application/octet-stream", "X-Chunk": String(c) },
        body: xbmBytes.slice(c * 256, (c + 1) * 256),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status} ở chunk ${c}`);
    }
    $("pxProgress").textContent = "25% → 50% → 75% → 100% Thành công!";
    showToast("Đã nạp ảnh siêu nét vào OLED!");
  } catch (e) { $("pxProgress").textContent = "Lỗi nạp trực tiếp: " + e.message; showToast(e.message, true); }
};

// ===================== INIT =====================
window.addEventListener("load", () => {
  const savedUrl = localStorage.getItem(LS_FB_URL), savedAuth = localStorage.getItem(LS_FB_AUTH);
  if (savedUrl) $("fbUrl").value = savedUrl;
  if (savedAuth) $("fbAuth").value = savedAuth;
  fetchBaViWeather();
  if (savedUrl) refreshAllFromFirebase();
  setInterval(fetchBaViWeather, 30000);
});
