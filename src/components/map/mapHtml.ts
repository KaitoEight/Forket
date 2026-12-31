import { colors } from '@/constants/theme';

import type { LatLng } from './types';

const MAPLIBRE = 'https://cdnjs.cloudflare.com/ajax/libs/maplibre-gl/5.24.0';
// Mã kiểm tra (SRI) của đúng bản 5.24.0 trên cdnjs: file bị tráo / sửa trên CDN thì trình duyệt không chạy.
// Đổi phiên bản MapLibre thì phải lấy mã mới: https://api.cdnjs.com/libraries/maplibre-gl/<bản>?fields=sri
const MAPLIBRE_JS_SRI = 'sha512-rOFgoUgWaVi69JW1dzBu6PWF9xKW9rxYfY5u2SexFABHhWk0qUWkJoWNz4UuZRMvSXsNZG66+tU5B+HlwWF5kA==';
const MAPLIBRE_CSS_SRI = 'sha512-KIMsMWIdnoG9OwZa+oaIafmbDonqck1UCmq+/zcUi2aaZ97N9QE6TqpTM+n36EO40HGh64hU/375zxtjx7WTyQ==';
// OpenFreeMap: bản đồ vector từ dữ liệu OpenStreetMap — miễn phí, KHÔNG cần API key,
// không giới hạn lượt dùng (https://openfreemap.org)
const STYLE_URL = 'https://tiles.openfreemap.org/styles/liberty';

/**
 * Trang HTML chứa bản đồ MapLibre GL. Chạy trong WebView (iOS/Android) hoặc iframe (web).
 *
 * Giao tiếp:
 *  - RN → bản đồ: window.__forket.handle(cmd)  (hoặc postMessage {__forketCmd} từ trang cha)
 *  - bản đồ → RN: ReactNativeWebView.postMessage / parent.postMessage {__forketMap}
 *  - Không tải được MapLibre / kiểu bản đồ → gửi {type: 'error'} để RN hiện nút thử lại
 */
export function buildMapHtml(center: LatLng, zoom: number) {
  return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no" />
<link rel="stylesheet" href="${MAPLIBRE}/maplibre-gl.css" integrity="${MAPLIBRE_CSS_SRI}" crossorigin="anonymous" />
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Be+Vietnam+Pro:wght@600;700;800&display=swap" />
<style>
  html, body, #map { margin: 0; height: 100%; width: 100%; background: #f2efe9; }
  /* iOS: giữ lâu ảnh quán không bật menu Lưu ảnh / chọn chữ, chạm không loé ô xám */
  html, body {
    -webkit-user-select: none; user-select: none;
    -webkit-touch-callout: none; -webkit-tap-highlight-color: transparent;
  }
  img { -webkit-user-drag: none; -webkit-touch-callout: none; }
  .maplibregl-ctrl-attrib { font-size: 9px; }
  .fm { position: relative; width: 60px; height: 60px; cursor: pointer; font-family: 'Be Vietnam Pro', -apple-system, Roboto, sans-serif; }
  .fm.sel { width: 76px; height: 76px; }
  .fm-bubble {
    position: absolute; inset: 4px; border-radius: 16px; overflow: hidden;
    background: ${colors.caramelSoft}; border: 3px solid #fff; box-sizing: border-box;
    display: flex; align-items: center; justify-content: center; font-size: 22px;
    box-shadow: 0 3px 10px rgba(36,26,18,0.35);
  }
  .fm-bubble img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .fm.sel .fm-bubble { border-color: ${colors.accent}; border-width: 4px; border-radius: 20px; }
  .fm-count {
    position: absolute; top: -2px; left: -2px; min-width: 20px; height: 20px; padding: 0 4px;
    border-radius: 10px; background: ${colors.accent}; color: #fff; border: 2px solid #fff;
    box-sizing: border-box; font: 800 10px/16px -apple-system, Roboto, sans-serif; text-align: center;
  }
  .fm-rating {
    position: absolute; bottom: -6px; left: 50%; transform: translateX(-50%);
    background: ${colors.caramel}; color: #fff; border: 2px solid #fff; border-radius: 9px;
    padding: 0 6px; font: 800 11px/16px -apple-system, Roboto, sans-serif; white-space: nowrap;
  }
  .fm-name {
    position: absolute; top: calc(100% + 10px); left: 50%; transform: translateX(-50%);
    max-width: 130px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
    background: ${colors.surface}; color: ${colors.text}; border: 1px solid ${colors.border};
    border-radius: 8px; padding: 2px 8px; font: 700 11px/16px -apple-system, Roboto, sans-serif;
    box-shadow: 0 1px 4px rgba(36,26,18,0.2); pointer-events: none;
  }
  .fm.sel .fm-name { background: ${colors.accent}; color: #fff; border-color: ${colors.accent}; }
  .fm-more {
    display: none; position: absolute; top: -4px; right: -4px; min-width: 22px; height: 22px; padding: 0 5px;
    border-radius: 11px; background: ${colors.caramel}; color: #fff; border: 2px solid #fff;
    box-sizing: border-box; font: 800 11px/18px -apple-system, Roboto, sans-serif; text-align: center;
  }
  .fm.grp .fm-more { display: block; }

  /* Zoom vừa: ảnh nhỏ hơn, ẩn tên + số ảnh */
  .z-mid .fm:not(.sel) { width: 44px; height: 44px; }
  .z-mid .fm:not(.sel) .fm-bubble { inset: 3px; border-width: 2px; border-radius: 12px; font-size: 16px; }
  .z-mid .fm:not(.sel) .fm-name,
  .z-mid .fm:not(.sel) .fm-count { display: none; }
  .z-mid .fm:not(.sel) .fm-rating { font-size: 9px; line-height: 13px; padding: 0 4px; bottom: -5px; }

  /* Zoom xa: chỉ còn ô ảnh nhỏ */
  .z-far .fm:not(.sel) { width: 30px; height: 30px; }
  .z-far .fm:not(.sel) .fm-bubble { inset: 2px; border-width: 2px; border-radius: 8px; font-size: 12px; box-shadow: 0 1px 4px rgba(36,26,18,0.35); }
  .z-far .fm:not(.sel) .fm-name,
  .z-far .fm:not(.sel) .fm-count,
  .z-far .fm:not(.sel) .fm-rating { display: none; }
  .z-far .fm:not(.sel) .fm-more { top: -8px; right: -10px; min-width: 18px; height: 18px; font-size: 9px; line-height: 14px; padding: 0 3px; }
  .me {
    width: 16px; height: 16px; border-radius: 50%; background: #2F80ED;
    border: 3px solid #fff; box-shadow: 0 0 0 6px rgba(47,128,237,0.25);
  }
</style>
</head>
<body>
<div id="map"></div>
<script>
  function __forketSend(msg) {
    var s = JSON.stringify(msg);
    if (window.ReactNativeWebView) window.ReactNativeWebView.postMessage(s);
    else if (window.parent !== window) window.parent.postMessage({ __forketMap: s }, '*');
  }
  var __forketFailed = false;
  function __forketFail() {
    if (__forketFailed) return;
    __forketFailed = true;
    __forketSend({ type: 'error' });
  }
</script>
<script src="${MAPLIBRE}/maplibre-gl.js" integrity="${MAPLIBRE_JS_SRI}" crossorigin="anonymous" onerror="__forketFail()"></script>
<script>
(function () {
  var send = __forketSend;
  if (typeof maplibregl === 'undefined') return __forketFail();
  function esc(v) {
    return String(v).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  var map;
  try {
    map = new maplibregl.Map({
      container: 'map',
      style: '${STYLE_URL}',
      center: [${center.longitude}, ${center.latitude}],
      zoom: ${zoom},
      attributionControl: { compact: true },
      dragRotate: false,
      pitchWithRotate: false,
      touchPitch: false
    });
  } catch (e) {
    // Máy không có WebGL…
    return __forketFail();
  }
  map.touchZoomRotate.disableRotation();
  // Lỗi trước khi tải xong kiểu bản đồ = không có bản đồ để xem (mất mạng…). Lỗi lẻ tẻ sau đó (1 ô bản đồ) thì bỏ qua.
  var styleLoaded = false;
  map.on('styledata', function () { styleLoaded = true; });
  map.on('error', function () { if (!styleLoaded) __forketFail(); });

  var markers = {};      // id -> { marker, el, p, key }
  var selectedId = null;
  var userMarker = null;

  // el là phần tử gốc của Marker — để MapLibre toàn quyền (class maplibregl-marker, position: absolute,
  // transform). KHÔNG đổi className hay position của nó, nếu không marker sẽ lệch khỏi toạ độ thật
  // và trôi khi zoom. Mọi thứ hiển thị nằm trong lớp con .fm.
  function render(el, p, sel) {
    el.style.zIndex = sel ? 1000 : Math.min(p.post_count + Math.round((p.avg_rating || 0) * 10), 999);
    // Trình đọc màn hình: đọc tên quán (+ điểm) thay vì "Map marker"
    el.setAttribute('role', 'button');
    el.setAttribute('aria-label', p.avg_rating != null ? p.name + ', ' + Number(p.avg_rating).toFixed(1) + ' sao' : p.name);
    if (sel) el.setAttribute('aria-pressed', 'true'); else el.removeAttribute('aria-pressed');
    var inner = p.cover_url ? '<img src="' + esc(p.cover_url) + '" />' : '🍜';
    var count = p.post_count > 1
      ? '<span class="fm-count">' + (p.post_count > 99 ? '99+' : p.post_count) + '</span>'
      : '';
    var rating = p.avg_rating != null
      ? '<span class="fm-rating">' + Number(p.avg_rating).toFixed(1) + ' ★</span>'
      : '';
    var name = '<span class="fm-name">' + esc(p.name) + '</span>';
    el.innerHTML =
      '<div class="fm' + (sel ? ' sel' : '') + '">' +
      '<div class="fm-bubble">' + inner + '</div>' + count + rating + name + '<span class="fm-more"></span>' +
      '</div>';
  }

  function setPlaces(list) {
    var seen = {};
    list.forEach(function (p) {
      seen[p.id] = true;
      var key = p.cover_url + '|' + p.post_count + '|' + p.avg_rating + '|' + p.name;
      var e = markers[p.id];
      if (!e) {
        var el = document.createElement('div');
        el.tabIndex = 0;
        render(el, p, p.id === selectedId);
        el.addEventListener('click', function (ev) {
          ev.stopPropagation();
          var cur = markers[p.id];
          if (cur && cur.group && cur.group.length > 1) return zoomIntoGroup(cur.group);
          send({ type: 'select', id: p.id });
        });
        // Bàn phím (web): Enter / Space = bấm
        el.addEventListener('keydown', function (ev) {
          if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); el.click(); }
        });
        var marker = new maplibregl.Marker({ element: el, anchor: 'center' })
          .setLngLat([p.lng, p.lat])
          .addTo(map);
        markers[p.id] = { marker: marker, el: el, p: p, key: key };
      } else if (e.key !== key) {
        e.p = p; e.key = key;
        render(e.el, p, p.id === selectedId);
      }
    });
    Object.keys(markers).forEach(function (id) {
      if (!seen[id]) { markers[id].marker.remove(); delete markers[id]; }
    });
    recluster();
  }

  function setSelected(id) {
    var prev = selectedId;
    selectedId = id;
    [prev, id].forEach(function (x) {
      var e = x && markers[x];
      if (e) render(e.el, e.p, x === id);
    });
    recluster();
  }

  // ---------- Thu nhỏ + gom nhóm marker khi zoom xa ----------
  // Marker là ảnh có kích thước cố định (pixel). Zoom xa thì các quán dồn sát nhau → ảnh chồng lên
  // nhau phủ kín bản đồ. Nên: zoom càng xa marker càng nhỏ, và quán gần nhau gom thành 1 ảnh "+N".
  var level = null;
  function levelFor(z) { return z < 13 ? 'far' : z < 15 ? 'mid' : 'near'; }
  function applyLevel() {
    var l = levelFor(map.getZoom());
    if (l === level) return;
    var c = map.getContainer();
    c.classList.remove('z-far', 'z-mid', 'z-near');
    c.classList.add('z-' + l);
    level = l;
    recluster();
  }

  // Kích thước ô gom nhóm (px) theo mức zoom — gần bằng kích thước marker ở mức đó
  var CELL = { far: 40, mid: 52, near: 70 };

  function score(e) {
    return (e.p.id === selectedId ? 1e6 : 0) + e.p.post_count * 10 + (e.p.avg_rating || 0);
  }

  function recluster() {
    if (!level) return;
    var ids = Object.keys(markers);
    // Toạ độ "pixel thế giới" theo zoom làm tròn xuống → kéo bản đồ không làm nhóm nhảy lung tung
    var world = 512 * Math.pow(2, Math.floor(map.getZoom()));
    var cell = CELL[level];
    var cells = {};
    ids.forEach(function (id) {
      var e = markers[id];
      var mc = maplibregl.MercatorCoordinate.fromLngLat([e.p.lng, e.p.lat]);
      var key = Math.floor((mc.x * world) / cell) + ':' + Math.floor((mc.y * world) / cell);
      (cells[key] = cells[key] || []).push(e);
    });
    Object.keys(cells).forEach(function (key) {
      // Quán nổi bật nhất đứng đầu (quán đang chọn luôn đứng đầu nhờ điểm cộng rất lớn)
      var group = cells[key].sort(function (a, b) { return score(b) - score(a); });
      var hidden = group.length - 1;
      group.forEach(function (e, i) {
        var lead = i === 0;
        e.el.style.display = lead ? '' : 'none';
        e.group = lead ? group : null;
        var fm = e.el.firstElementChild;
        if (!fm) return;
        if (lead && hidden > 0) {
          fm.classList.add('grp');
          var more = fm.querySelector('.fm-more');
          if (more) more.textContent = '+' + (hidden > 99 ? 99 : hidden);
        } else {
          fm.classList.remove('grp');
        }
      });
    });
  }

  function zoomIntoGroup(group) {
    var b = new maplibregl.LngLatBounds();
    group.forEach(function (e) { b.extend([e.p.lng, e.p.lat]); });
    map.fitBounds(b, {
      padding: 80,
      maxZoom: Math.max(map.getZoom() + 2, 15.5),
      duration: 600,
      essential: true
    });
  }

  function focus(lat, lng, zoom, offsetY) {
    map.flyTo({
      center: [lng, lat],
      zoom: zoom == null ? map.getZoom() : zoom,
      offset: [0, -(offsetY || 0)],
      duration: 600,
      essential: true
    });
  }

  // Đặt ngay góc nhìn (khôi phục lần trước), không bay
  function jump(lat, lng, zoom) {
    map.jumpTo({ center: [lng, lat], zoom: zoom });
  }

  // Căn cho vừa mọi điểm [lng, lat]. Không dùng padding của flyTo vì MapLibre giữ luôn padding đó cho các lần sau.
  function fitPoints(points, padding, maxZoom) {
    if (!points || !points.length) return;
    var pad = { top: padding.top, bottom: padding.bottom, left: padding.left, right: padding.right };
    if (points.length === 1) {
      return map.flyTo({
        center: points[0],
        zoom: Math.max(map.getZoom(), Math.min(maxZoom, 15)),
        offset: [(pad.left - pad.right) / 2, (pad.top - pad.bottom) / 2],
        duration: 600,
        essential: true
      });
    }
    // Khoảng chừa lớn hơn khung bản đồ thì MapLibre không căn được → thu nhỏ lại cho vừa
    var c = map.getContainer();
    var w = c.clientWidth, h = c.clientHeight;
    var sv = pad.top + pad.bottom, sh = pad.left + pad.right;
    if (sv > h * 0.7) { pad.top = pad.top * (h * 0.7) / sv; pad.bottom = pad.bottom * (h * 0.7) / sv; }
    if (sh > w * 0.7) { pad.left = pad.left * (w * 0.7) / sh; pad.right = pad.right * (w * 0.7) / sh; }
    var b = new maplibregl.LngLatBounds(points[0], points[0]);
    points.forEach(function (p) { b.extend(p); });
    map.fitBounds(b, { padding: pad, maxZoom: maxZoom, duration: 700, essential: true });
  }

  function setUser(lat, lng) {
    if (!userMarker) {
      var el = document.createElement('div');
      el.className = 'me';
      el.setAttribute('role', 'img');
      el.setAttribute('aria-label', 'Vị trí của bạn');
      userMarker = new maplibregl.Marker({ element: el, anchor: 'center' }).setLngLat([lng, lat]).addTo(map);
    } else {
      userMarker.setLngLat([lng, lat]);
    }
  }

  // user = người dùng tự kéo / zoom (sự kiện có originalEvent), không phải do app gọi flyTo
  function emitViewport(user) {
    var b = map.getBounds();
    var c = map.getCenter();
    send({
      type: 'viewport',
      minLat: b.getSouth(), minLng: b.getWest(),
      maxLat: b.getNorth(), maxLng: b.getEast(),
      zoom: map.getZoom(),
      centerLat: c.lat, centerLng: c.lng,
      user: !!user
    });
  }

  map.on('click', function (e) {
    var t = e.originalEvent && e.originalEvent.target;
    if (t && t.closest && t.closest('.maplibregl-marker')) return; // chạm vào marker, không phải nền
    send({ type: 'select', id: null });
  });
  map.on('moveend', function (e) { emitViewport(e && e.originalEvent); });
  map.on('zoom', applyLevel);
  map.on('zoomend', recluster);
  map.on('load', function () {
    // Ưu tiên tên tiếng Việt cho đường/địa danh (mặc định style dùng tên Latin/Anh)
    map.getStyle().layers.forEach(function (layer) {
      if (layer.type === 'symbol' && map.getLayoutProperty(layer.id, 'text-field')) {
        map.setLayoutProperty(layer.id, 'text-field', ['coalesce', ['get', 'name:vi'], ['get', 'name']]);
      }
    });
    applyLevel();
    emitViewport();
  });

  window.__forket = {
    handle: function (cmd) {
      switch (cmd.type) {
        case 'places': return setPlaces(cmd.places);
        case 'selected': return setSelected(cmd.id);
        case 'focus': return focus(cmd.lat, cmd.lng, cmd.zoom, cmd.offsetY);
        case 'jump': return jump(cmd.lat, cmd.lng, cmd.zoom);
        case 'fit': return fitPoints(cmd.points, cmd.padding, cmd.maxZoom);
        case 'user': return setUser(cmd.lat, cmd.lng);
      }
    }
  };
  // Web: chỉ nhận lệnh từ trang app chứa iframe này
  window.addEventListener('message', function (e) {
    if (e.source !== window.parent || window.parent === window) return;
    if (e.data && e.data.__forketCmd) window.__forket.handle(e.data.__forketCmd);
  });

  send({ type: 'ready' });
})();
</script>
</body>
</html>`;
}
