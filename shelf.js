// A 3D shelf on the home page: games, films and books from the activity feeds,
// plus the board games I own stacked on the bottom row. Items stand spine-out; the
// latest of each kind faces out. Click one to take it off the shelf and see what it
// is; click again (or Esc) to put it back.
import * as THREE from "three";

const stage = document.getElementById("shelf-stage");
const section = document.getElementById("son-zamanlarda");
const panel = document.getElementById("shelf-panel");
const toggle = document.getElementById("shelf-toggle");
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
const lang = () => document.documentElement.lang || "tr";
const t = (key) => STRINGS[lang()][key];

// Shelf dimensions (1 unit ≈ 10 cm)
const W = 6.4;   // inner width
const H = 2.6;   // compartment height
const D = 1.9;   // depth
const B = 0.16;  // board thickness
const ROWS = ["game", "film", "book", "boardgame"]; // top to bottom
const ROW_H = [H, H, H, 2.1];                       // board game stacks need less height
const TOTAL_H = ROW_H.reduce((a, h) => a + h, 0) + (ROWS.length + 1) * B;
const FLOOR = -TOTAL_H / 2 + B; // top of the bottom board
// Top of the board a row stands on (row 0 = top)
const shelfFloor = (row) => FLOOR + ROW_H.slice(row + 1).reduce((a, h) => a + h + B, 0);
const BOX_SCALE = 0.062; // board game boxes: cm → scene units (a bit under life size so Catan fits the depth)

const SIZES = {
  game: { h: 2.0, w: 1.4, t: 0.26 },
  film: { h: 1.85, w: 1.3, t: 0.2 },
  book: { h: 2.1, w: 1.4, t: 0.38 },
};
const COLORS = {
  woodBase: "#4b3a2b", woodGrain: "#3a2c20", woodLight: "#5c4735",
  brassA: "#a47a3a", brassB: "#d8a657", engrave: "#3b2a14",
  cream: "#e9dcc0", plastic: 0x1b1b1b, strip: 0xd8a657, orange: 0xe78a4e,
};

// My Nendoroid; stands on the film row, which always has room on the right
const FIGURE = {
  kind: "figure", cover: "img/shelf-figures/rengoku.webp", title: "Nendoroid Kyojuro Rengoku", url: "https://www.goodsmile.com/en/product/8301/Nendoroid+Kyojuro+Rengoku",
  meta: () => "Demon Slayer: Kimetsu no Yaiba  ·  Good Smile Company", link: () => t("shelf.open.gsc"),
};
const FIGURE_H = 1.5; // scene units; a little over life size (10 cm) so the face reads

// ---- Small helpers -------------------------------------------------------------

function hash(str) {
  let h = 2166136261;
  for (const c of str) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return (h >>> 0) / 4294967295;
}

function loadImage(src) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function averageColor(img) {
  const c = document.createElement("canvas");
  c.width = c.height = 12;
  const g = c.getContext("2d");
  g.drawImage(img, 0, 0, 12, 12);
  const d = g.getImageData(0, 0, 12, 12).data;
  let r = 0, gr = 0, b = 0;
  for (let i = 0; i < d.length; i += 4) { r += d[i]; gr += d[i + 1]; b += d[i + 2]; }
  const n = d.length / 4;
  return new THREE.Color(r / n / 255, gr / n / 255, b / n / 255);
}

function canvasTexture(canvas) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function woodTexture() {
  const c = document.createElement("canvas");
  c.width = 512; c.height = 128;
  const g = c.getContext("2d");
  g.fillStyle = COLORS.woodBase;
  g.fillRect(0, 0, 512, 128);
  for (let i = 0; i < 60; i++) {
    const y = Math.random() * 128;
    g.strokeStyle = Math.random() < 0.5 ? COLORS.woodGrain : COLORS.woodLight;
    g.globalAlpha = 0.25 + Math.random() * 0.35;
    g.lineWidth = 0.6 + Math.random() * 1.6;
    g.beginPath();
    g.moveTo(0, y);
    for (let x = 0; x <= 512; x += 32) g.lineTo(x, y + Math.sin(x / 70 + i) * 2.5);
    g.stroke();
  }
  const tex = canvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

// Box art for games without portrait art: banner on top, title underneath.
function composeBoxArt(img, title) {
  const c = document.createElement("canvas");
  c.width = 600; c.height = 860;
  const g = c.getContext("2d");
  g.filter = "blur(18px) brightness(0.45)";
  g.drawImage(img, -150, -60, 900, 980);
  g.filter = "none";
  const bw = 560, bh = bw * img.height / img.width;
  g.drawImage(img, 20, 120, bw, bh);
  g.fillStyle = "#ebdbb2";
  g.font = '700 46px "JetBrains Mono", monospace';
  g.textAlign = "center";
  wrapText(g, title, 300, 120 + bh + 110, 520, 56);
  return c;
}

function wrapText(g, text, x, y, maxWidth, lineHeight) {
  let line = "";
  for (const word of text.split(" ")) {
    const test = line ? `${line} ${word}` : word;
    if (g.measureText(test).width > maxWidth && line) {
      g.fillText(line, x, y);
      line = word;
      y += lineHeight;
    } else line = test;
  }
  g.fillText(line, x, y);
}

// Spine: the cover's average colour, title running top to bottom.
function spineTexture(kind, title, sub, color, size) {
  const px = 64;
  const c = document.createElement("canvas");
  c.width = Math.round(px * size.t * 4);
  c.height = Math.round(px * size.h * 4);
  const g = c.getContext("2d");
  // The average of a cover is usually a muddy grey; push it towards a clear, readable spine colour
  const hsl = {};
  color.getHSL(hsl);
  const base = new THREE.Color().setHSL(hsl.h, Math.min(0.75, Math.max(0.35, hsl.s * 1.8)),
    Math.min(0.42, Math.max(0.22, hsl.l * (kind === "book" ? 0.95 : 0.8))));
  g.fillStyle = `#${base.getHexString()}`;
  g.fillRect(0, 0, c.width, c.height);
  const light = base.r * 0.299 + base.g * 0.587 + base.b * 0.114 > 0.55;
  const ink = light ? "#1d2021" : "#ebdbb2";

  // Kind-specific trim: game cases get a top band, books two gilt lines
  if (kind === "game") {
    g.fillStyle = "#e78a4e";
    g.fillRect(0, 0, c.width, c.height * 0.05);
  } else if (kind === "book") {
    g.fillStyle = "rgba(216,166,87,0.8)";
    g.fillRect(0, c.height * 0.06, c.width, 3);
    g.fillRect(0, c.height * 0.94, c.width, 3);
  } else {
    g.fillStyle = "rgba(0,0,0,0.35)";
    g.fillRect(0, 0, c.width, c.height * 0.08);
  }

  g.save();
  g.translate(c.width / 2, c.height * 0.12);
  g.rotate(Math.PI / 2);
  g.fillStyle = ink;
  g.textBaseline = "middle";
  const room = c.height * (sub ? 0.58 : 0.76);
  let fontSize = Math.min(c.width * 0.42, 34);
  g.font = `700 ${fontSize}px "JetBrains Mono", monospace`;
  while (g.measureText(title).width > room && fontSize > 10) {
    fontSize -= 1;
    g.font = `700 ${fontSize}px "JetBrains Mono", monospace`;
  }
  let label = title;
  while (g.measureText(label).width > room && label.length > 4) label = `${label.slice(0, -2)}…`;
  g.fillText(label, 0, 0);
  if (sub) {
    g.globalAlpha = 0.75;
    g.font = `400 ${Math.min(fontSize * 0.75, 22)}px "JetBrains Mono", monospace`;
    g.fillText(sub, c.height * 0.64, 0);
  }
  g.restore();
  return canvasTexture(c);
}

function plaqueTexture(text) {
  const c = document.createElement("canvas");
  c.width = 384; c.height = 96;
  const g = c.getContext("2d");
  const grad = g.createLinearGradient(0, 0, 0, 96);
  grad.addColorStop(0, COLORS.brassB);
  grad.addColorStop(1, COLORS.brassA);
  g.fillStyle = grad;
  g.fillRect(0, 0, 384, 96);
  g.strokeStyle = "rgba(59,42,20,0.6)";
  g.lineWidth = 4;
  g.strokeRect(6, 6, 372, 84);
  g.fillStyle = COLORS.engrave;
  g.font = '700 40px "JetBrains Mono", monospace';
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(text, 192, 50);
  return canvasTexture(c);
}

// ---- Data ------------------------------------------------------------------------

async function loadItems() {
  const get = (p) => fetch(p, { cache: "no-cache" }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  const [steam, lb, gr, bg] = await Promise.all([
    get("data/steam.json"), get("data/letterboxd.json"), get("data/goodreads.json"), get("data/boardgames.json")]);
  const games = (steam?.games || []).filter((g) => g.shelf).map((g) => ({
    kind: "game", title: g.name, cover: g.shelf, portrait: g.shelf_portrait, url: g.url,
    meta: () => t("shelf.hours").replace("{h}", g.hours), link: () => t("shelf.open.steam"),
  }));
  const films = (lb?.films || []).filter((f) => f.shelf).map((f) => ({
    kind: "film", title: f.title, sub: f.year, cover: f.shelf, portrait: true, url: f.url,
    meta: () => [f.year, f.rating != null ? "★".repeat(Math.floor(f.rating)) + (f.rating % 1 ? "½" : "") : null,
      f.watched ? t("shelf.watched").replace("{date}", new Date(f.watched).toLocaleDateString(lang() === "tr" ? "tr-TR" : "en-GB", { day: "numeric", month: "long" })) : null]
      .filter(Boolean).join("  ·  "),
    link: () => t("shelf.open.lb"),
  }));
  const books = [
    ...(gr?.reading || []).map((b) => ({ ...b, reading: true })),
    ...(gr?.read || []),
  ].filter((b) => b.shelf).map((b) => ({
    kind: "book", title: b.title.replace(/:.*$/, ""), fullTitle: b.title, sub: b.author, cover: b.shelf, portrait: true, url: b.url,
    meta: () => `${b.author}  ·  ${b.reading ? t("shelf.reading") : t("shelf.read")}`, link: () => t("shelf.open.gr"),
  }));
  const range = (r) => (r[0] === r[1] ? `${r[0]}` : `${r[0]}–${r[1]}`);
  const boardgames = (bg?.games || []).filter((g) => g.image).map((g) => ({
    kind: "boardgame", title: g.name, cover: g.image, portrait: true, url: g.url, box: g.box,
    meta: () => [t("shelf.players").replace("{n}", range(g.players)), t("shelf.minutes").replace("{m}", range(g.time)), g.year]
      .filter(Boolean).join("  ·  "),
    link: () => t(g.url.includes("boardgamegeek.com") ? "shelf.open.bgg" : "shelf.open.site"),
  }));
  return { game: games.slice(0, 7), film: films.slice(0, 8), book: books.slice(0, 7), boardgame: boardgames.slice(0, 14) };
}

// ---- Scene -----------------------------------------------------------------------

async function init() {
  await document.fonts.load('700 40px "JetBrains Mono"').catch(() => {});
  const items = await loadItems();
  if (!ROWS.some((kind) => items[kind].length)) throw new Error("empty feeds");

  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.domElement.setAttribute("aria-hidden", "true");
  stage.prepend(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 100);

  // Lights: low warm ambient, a key light from the front, a warm strip under each board
  scene.add(new THREE.HemisphereLight(0xfff1d6, 0x2a2420, 0.95));
  const key = new THREE.DirectionalLight(0xfff4e0, 1.6);
  key.position.set(-3, 5, 9);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  Object.assign(key.shadow.camera, { left: -6, right: 6, top: 6, bottom: -6 });
  key.shadow.bias = -0.0008;
  scene.add(key);

  // Shelf frame
  const wood = new THREE.MeshStandardMaterial({ map: woodTexture(), roughness: 0.85, color: 0xffffff });
  const woodDark = new THREE.MeshStandardMaterial({ map: wood.map, roughness: 0.9, color: 0x9a8a7a });
  const frame = new THREE.Group();
  scene.add(frame);
  const box = (w, h, d, x, y, z, mat = wood) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    m.castShadow = m.receiveShadow = true;
    frame.add(m);
    return m;
  };
  box(W + 2 * B, TOTAL_H, 0.08, 0, 0, -D / 2 - 0.04, woodDark);             // back
  box(B, TOTAL_H, D, -W / 2 - B / 2, 0, 0);                                  // sides
  box(B, TOTAL_H, D, W / 2 + B / 2, 0, 0);
  for (let i = 0; i <= ROWS.length; i++) {
    const y = i === 0 ? -TOTAL_H / 2 + B / 2 : shelfFloor(ROWS.length - i) + ROW_H[ROWS.length - i] + B / 2;
    box(W, B, D, 0, y, 0);
    if (i > 0) {
      // warm LED strip under the board, lighting the row below
      const strip = new THREE.Mesh(new THREE.BoxGeometry(W - 0.2, 0.025, 0.04),
        new THREE.MeshBasicMaterial({ color: COLORS.strip }));
      strip.position.set(0, y - B / 2 - 0.015, D / 2 - 0.12);
      frame.add(strip);
      const glow = new THREE.PointLight(0xffc77a, 3.2, 3.6, 1.6);
      glow.position.set(0, y - B / 2 - 0.25, D / 2 - 0.3);
      frame.add(glow);
    }
  }

  // Brass plaques screwed to the front edge of each row's board
  const plaqueKeys = ["shelf.games", "shelf.films", "shelf.books", "shelf.boardgames"];
  const plaques = plaqueKeys.map((key, row) => {
    const mat = new THREE.MeshStandardMaterial({ map: plaqueTexture(t(key)), metalness: 0.55, roughness: 0.4 });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 0.3), mat);
    m.position.set(0, shelfFloor(row) - B / 2 - 0.05, D / 2 + 0.006);
    frame.add(m);
    return { m, key };
  });

  // Items (all covers download in parallel; a slow connection waits for the slowest, not the sum)
  const meshes = [];
  const figureImage = loadImage(FIGURE.cover);
  const images = new Map(await Promise.all(
    ROWS.flatMap((kind) => items[kind]).map(async (item) => [item, await loadImage(item.cover)])));
  for (const [row, kind] of ROWS.entries()) {
    if (kind === "boardgame") {
      meshes.push(...stackBoxes(scene, items[kind], images, shelfFloor(row), ROW_H[row]));
      continue;
    }
    let x = -W / 2 + 0.35;
    for (const [i, item] of items[kind].entries()) {
      const img = images.get(item);
      if (!img) continue;
      const base = SIZES[kind];
      const jitter = hash(item.title);
      const size = kind === "book"
        ? { h: base.h - 0.25 + jitter * 0.35, w: base.w + jitter * 0.12, t: 0.28 + jitter * 0.22 }
        : { ...base };
      const color = averageColor(img);
      const coverTex = canvasTexture(item.portrait ? img : composeBoxArt(img, item.title));
      const spine = spineTexture(kind, item.title, kind === "game" ? null : item.sub, color, size);
      const edge = kind === "book"
        ? new THREE.MeshStandardMaterial({ color: COLORS.cream, roughness: 0.9 })
        : new THREE.MeshStandardMaterial({ color: COLORS.plastic, roughness: 0.4 });
      const back = new THREE.MeshStandardMaterial({ color: color.clone().multiplyScalar(0.5), roughness: 0.6 });
      // BoxGeometry faces: +x (cover), -x, +y, -y, +z (spine), -z
      const mats = [
        new THREE.MeshStandardMaterial({ map: coverTex, roughness: kind === "book" ? 0.75 : 0.35 }),
        back, edge, edge,
        new THREE.MeshStandardMaterial({ map: spine, roughness: kind === "book" ? 0.8 : 0.45 }),
        kind === "book" ? edge : back,
      ];
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(size.t, size.h, size.w), mats);
      mesh.castShadow = mesh.receiveShadow = true;
      const floorY = shelfFloor(row);

      let rest;
      if (i === 0) {
        // Latest one faces out, leaning against the back
        rest = {
          pos: new THREE.Vector3(x + size.w / 2, floorY + size.h / 2 * Math.cos(0.12) + 0.02, -D / 2 + 0.3),
          rot: new THREE.Euler(-0.12, -Math.PI / 2, 0, "YXZ"),
        };
        x += size.w + 0.4;
      } else {
        rest = {
          pos: new THREE.Vector3(x + size.t / 2, floorY + size.h / 2, D / 2 - 0.12 - size.w / 2),
          rot: new THREE.Euler(0, 0, 0, "YXZ"),
        };
        x += size.t + 0.025;
      }
      if (x > W / 2 - 0.2) break;
      mesh.position.copy(rest.pos);
      mesh.rotation.copy(rest.rot);
      mesh.userData = {
        item, rest, faceOut: i === 0, face: { w: size.w, h: size.h }, coverRot: new THREE.Euler(0, -Math.PI / 2, 0, "YXZ"),
        target: { pos: rest.pos.clone(), rot: rest.rot.clone(), scale: 1 },
      };
      scene.add(mesh);
      meshes.push(mesh);
    }
    // A plant and a bookend keep the book row from looking empty
    if (kind === "book") addPlant(scene, W / 2 - 0.7, shelfFloor(row), 0.1);
    if (kind === "film") {
      const img = await figureImage;
      if (img) meshes.push(addFigure(scene, img, W / 2 - 1.25, shelfFloor(row), 0.25));
    }
  }

  // Veil that dims the shelf while something is pulled out
  const veil = new THREE.Mesh(new THREE.PlaneGeometry(40, 30),
    new THREE.MeshBasicMaterial({ color: 0x1d2021, transparent: true, opacity: 0, depthWrite: false }));
  veil.position.z = D / 2 + 1.0;
  scene.add(veil);

  // ---- Camera fit and interaction --------------------------------------------------

  let dirty = true; // redraw needed

  const center = new THREE.Vector3(0, 0, 0);
  let baseDist = 12;
  const parallax = { x: 0, y: 0, tx: 0, ty: 0 };
  let narrow = false;

  function resize() {
    const w = stage.clientWidth;
    narrow = w < 640;
    const h = narrow ? Math.round(w * 1.5) : Math.round(Math.min(w * 1.05, 900));
    renderer.setSize(w, h, false);
    renderer.domElement.style.height = `${h}px`;
    camera.aspect = w / h;
    // distance so the whole shelf (plus a margin) fits both ways
    const vFov = THREE.MathUtils.degToRad(camera.fov);
    const fitH = (TOTAL_H + 0.6) / 2 / Math.tan(vFov / 2);
    const fitW = (W + 2 * B + 0.35) / 2 / Math.tan(vFov / 2) / camera.aspect;
    baseDist = Math.max(fitH, fitW) + D / 2;
    camera.updateProjectionMatrix();
    dirty = true;
  }

  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  let hovered = null;
  let pulled = null;

  function pick(ev) {
    const r = renderer.domElement.getBoundingClientRect();
    pointer.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
    raycaster.setFromCamera(pointer, camera);
    return raycaster.intersectObjects(meshes, false)[0]?.object || null;
  }

  function setHover(mesh) {
    if (hovered === mesh) return;
    if (hovered && hovered !== pulled) settle(hovered);
    hovered = mesh;
    if (hovered && hovered !== pulled && !pulled) {
      const d = hovered.userData;
      d.target.pos.copy(d.rest.pos);
      if (d.faceOut) d.target.rot.set(-0.02, -Math.PI / 2, 0, "YXZ");
      else d.target.pos.z += 0.35;
    }
    renderer.domElement.style.cursor = mesh || pulled ? "pointer" : "default";
    dirty = true;
  }

  function settle(mesh) {
    const d = mesh.userData;
    d.target.pos.copy(d.rest.pos);
    d.target.rot.copy(d.rest.rot);
    d.target.scale = 1;
  }

  function pullOut(mesh) {
    pulled = mesh;
    parallax.tx = parallax.ty = 0;
    const d = mesh.userData;
    // Place it at the distance where it fills ~60% of the view height (or, for a wide
    // box, ~45% of the width) left of the panel
    const scale = 1.15;
    const tanHalf = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
    const fill = narrow ? 0.42 : 0.62;
    const fillW = narrow ? 0.8 : 0.45;
    const dist = Math.max((d.face.h * scale) / (fill * 2 * tanHalf),
      (d.face.w * scale) / (fillW * 2 * tanHalf * camera.aspect));
    const viewH = 2 * dist * tanHalf;
    const viewW = viewH * camera.aspect;
    // The camera sits 0.2 above the centre looking at it; stay on that line of sight
    const axisY = 0.2 * (1 - dist / baseDist);
    d.target.pos.set(narrow ? 0 : -0.22 * viewW, axisY + (narrow ? 0.2 * viewH : 0), baseDist - dist);
    d.target.rot.copy(d.coverRot);
    d.target.scale = scale;
    showPanel(d.item);
    dirty = true;
  }

  function putBack() {
    if (!pulled) return;
    settle(pulled);
    pulled = null;
    panel.hidden = true;
    dirty = true;
  }

  function showPanel(item) {
    panel.querySelector(".shelf-title").textContent = item.fullTitle || item.title;
    panel.querySelector(".shelf-meta").textContent = item.meta();
    const a = panel.querySelector(".shelf-link");
    a.href = item.url;
    a.querySelector("span").textContent = item.link();
    panel.hidden = false;
  }

  const canvas = renderer.domElement;
  // If the GPU drops the context (driver reset, waking from sleep) the canvas goes blank:
  // show the list meanwhile, and the shelf again once the context is back
  canvas.addEventListener("webglcontextlost", () => {
    section.classList.remove("shelf-ready");
    toggle.hidden = true;
  });
  canvas.addEventListener("webglcontextrestored", () => {
    section.classList.add("shelf-ready");
    toggle.hidden = false;
    dirty = true;
  });
  canvas.addEventListener("pointermove", (ev) => {
    // The camera holds still while something is pulled out: a small box sits close to it
    if (!reducedMotion && !pulled) {
      const r = canvas.getBoundingClientRect();
      parallax.tx = ((ev.clientX - r.left) / r.width - 0.5) * 0.9;
      parallax.ty = ((ev.clientY - r.top) / r.height - 0.5) * 0.5;
    }
    setHover(pick(ev));
    dirty = true;
  });
  canvas.addEventListener("pointerleave", () => { parallax.tx = parallax.ty = 0; setHover(null); });
  canvas.addEventListener("click", (ev) => {
    const hit = pick(ev);
    if (pulled) putBack();
    else if (hit) pullOut(hit);
  });
  panel.querySelector(".shelf-close").addEventListener("click", putBack);
  addEventListener("keydown", (ev) => { if (ev.key === "Escape") putBack(); });

  document.addEventListener("langchange", () => {
    for (const p of plaques) {
      p.m.material.map.dispose();
      p.m.material.map = plaqueTexture(t(p.key));
      p.m.material.needsUpdate = true;
    }
    if (pulled) showPanel(pulled.userData.item);
    dirty = true;
  });

  new ResizeObserver(resize).observe(stage);
  let visible = true;
  new IntersectionObserver(([e]) => { visible = e.isIntersecting; dirty = true; }).observe(stage);
  resize();

  // ---- Render loop: only redraws while something is moving -------------------------

  let last = performance.now();
  function tick(now) {
    requestAnimationFrame(tick);
    const dt = Math.min((now - last) / 1000, 0.05);
    last = now;
    if (!visible || !dirty) return;
    const k = reducedMotion ? 1 : 1 - Math.exp(-dt * 9);
    let moving = false;

    parallax.x += (parallax.tx - parallax.x) * k;
    parallax.y += (parallax.ty - parallax.y) * k;
    camera.position.set(center.x + parallax.x, center.y - parallax.y + 0.2, baseDist);
    camera.lookAt(center);
    if (Math.abs(parallax.tx - parallax.x) > 0.001 || Math.abs(parallax.ty - parallax.y) > 0.001) moving = true;

    for (const m of meshes) {
      const tg = m.userData.target;
      m.position.lerp(tg.pos, k);
      m.rotation.x += (tg.rot.x - m.rotation.x) * k;
      m.rotation.y += (tg.rot.y - m.rotation.y) * k;
      const s = m.scale.x + (tg.scale - m.scale.x) * k;
      m.scale.setScalar(s);
      if (m.position.distanceToSquared(tg.pos) > 1e-5 || Math.abs(tg.scale - s) > 1e-3 ||
          Math.abs(tg.rot.y - m.rotation.y) > 1e-3 || Math.abs(tg.rot.x - m.rotation.x) > 1e-3) moving = true;
      m.renderOrder = m === pulled ? 2 : 0;
    }
    const vt = pulled ? 0.6 : 0;
    veil.material.opacity += (vt - veil.material.opacity) * k;
    if (Math.abs(vt - veil.material.opacity) > 0.002) moving = true;

    renderer.render(scene, camera);
    dirty = moving;
  }
  requestAnimationFrame(tick);
}

// Board games lie flat in stacks, biggest box at the bottom; the box top shows the cover
// and the long front edge carries the title.
function stackBoxes(scene, items, images, floorY, rowH) {
  const boxes = items.filter((item) => images.get(item)).map((item) => {
    const img = images.get(item);
    const [a, b, depth] = (item.box || [25, 25, 6]).map((cm) => cm * BOX_SCALE);
    // Keep the real long side; take the short side from the art so the cover isn't stretched
    const long = Math.max(a, b);
    const aspect = img.width / img.height;
    const w = aspect >= 1 ? long : long * aspect;
    const l = aspect >= 1 ? long / aspect : long;
    return { item, img, w, l, t: depth };
  }).sort((p, q) => q.w * q.l - p.w * p.l);

  const maxH = rowH - 0.45;
  const stacks = [];
  for (const bx of boxes) {
    const s = stacks.at(-1);
    if (s && s.h + bx.t <= maxH) { s.boxes.push(bx); s.h += bx.t; s.w = Math.max(s.w, bx.w); }
    else stacks.push({ boxes: [bx], h: bx.t, w: bx.w });
  }

  const meshes = [];
  let x = -W / 2 + 0.3;
  for (const s of stacks) {
    if (x + s.w > W / 2 - 0.1) break;
    let y = floorY;
    for (const bx of s.boxes) {
      const color = averageColor(bx.img);
      const side = new THREE.MeshStandardMaterial({ color: boxSideColor(color), roughness: 0.6 });
      const mats = [
        side, side,
        new THREE.MeshStandardMaterial({ map: canvasTexture(bx.img), roughness: 0.45 }),
        side,
        new THREE.MeshStandardMaterial({ map: boxFrontTexture(bx.item.title, color, bx.w, bx.t), roughness: 0.5 }),
        side,
      ];
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(bx.w, bx.t, bx.l), mats);
      mesh.castShadow = mesh.receiveShadow = true;
      const jitter = hash(bx.item.title);
      const z = Math.max(D / 2 - 0.1 - bx.l / 2, -D / 2 + 0.03 + bx.l / 2);
      const rest = {
        pos: new THREE.Vector3(x + s.w / 2 + (jitter - 0.5) * 0.08, y + bx.t / 2, z),
        rot: new THREE.Euler(0, (jitter - 0.5) * 0.1, 0, "YXZ"),
      };
      y += bx.t;
      mesh.position.copy(rest.pos);
      mesh.rotation.copy(rest.rot);
      mesh.userData = {
        item: bx.item, rest, faceOut: false, face: { w: bx.w, h: bx.l },
        coverRot: new THREE.Euler(Math.PI / 2, 0, 0, "YXZ"), // lid towards the viewer
        target: { pos: rest.pos.clone(), rot: rest.rot.clone(), scale: 1 },
      };
      scene.add(mesh);
      meshes.push(mesh);
    }
    x += s.w + 0.22;
  }
  return meshes;
}

function boxSideColor(color) {
  const hsl = {};
  color.getHSL(hsl);
  return new THREE.Color().setHSL(hsl.h, Math.min(0.7, Math.max(0.3, hsl.s * 1.6)), Math.min(0.45, Math.max(0.2, hsl.l * 0.85)));
}

// The long edge of a box: its colour, the title across it
function boxFrontTexture(title, color, w, t) {
  const px = 220;
  const c = document.createElement("canvas");
  c.width = Math.round(w * px);
  c.height = Math.max(24, Math.round(t * px));
  const g = c.getContext("2d");
  const base = boxSideColor(color);
  g.fillStyle = `#${base.getHexString()}`;
  g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = "rgba(0,0,0,0.25)";
  g.fillRect(0, c.height - 3, c.width, 3);
  const light = base.r * 0.299 + base.g * 0.587 + base.b * 0.114 > 0.55;
  g.fillStyle = light ? "#1d2021" : "#ebdbb2";
  g.textAlign = "center";
  g.textBaseline = "middle";
  let fontSize = Math.min(c.height * 0.55, 40);
  g.font = `700 ${fontSize}px "JetBrains Mono", monospace`;
  while (g.measureText(title).width > c.width * 0.9 && fontSize > 8) {
    fontSize -= 1;
    g.font = `700 ${fontSize}px "JetBrains Mono", monospace`;
  }
  g.fillText(title, c.width / 2, c.height / 2 + 1);
  return canvasTexture(c);
}

// A cut-out photo of the figure standing on a clear 3D base, facing the viewer
function addFigure(scene, img, x, floorY, z) {
  const h = FIGURE_H, w = h * (img.width / img.height), base = 0.06;
  const map = canvasTexture(img);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshLambertMaterial({ // matte: the photo already has its own highlights
    map, transparent: true, alphaTest: 0.05, side: THREE.DoubleSide,
    emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 0.12,
  }));
  mesh.castShadow = true;
  const stand = new THREE.Mesh(new THREE.BoxGeometry(w * 0.85, base, 0.6),
    new THREE.MeshStandardMaterial({ color: 0xdfe6ea, transparent: true, opacity: 0.3, roughness: 0.15 }));
  stand.position.y = -h / 2 - base / 2;
  mesh.add(stand);
  const rest = { pos: new THREE.Vector3(x, floorY + base + h / 2, z), rot: new THREE.Euler(0, 0, 0, "YXZ") };
  mesh.position.copy(rest.pos);
  mesh.userData = {
    item: FIGURE, rest, faceOut: false, face: { w, h }, coverRot: rest.rot.clone(),
    target: { pos: rest.pos.clone(), rot: rest.rot.clone(), scale: 1 },
  };
  scene.add(mesh);
  return mesh;
}

function addPlant(scene, x, floorY, z) {
  const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.25, 0.55, 24),
    new THREE.MeshStandardMaterial({ color: 0xc8744a, roughness: 0.8 }));
  pot.position.set(x, floorY + 0.275, z);
  pot.castShadow = pot.receiveShadow = true;
  scene.add(pot);
  const leafMat = new THREE.MeshStandardMaterial({ color: 0x7c9a4a, roughness: 0.7, side: THREE.DoubleSide });
  for (let i = 0; i < 9; i++) {
    const leaf = new THREE.Mesh(new THREE.SphereGeometry(0.22, 12, 8), leafMat);
    leaf.scale.set(0.45, 1.4, 0.25);
    const a = (i / 9) * Math.PI * 2;
    leaf.position.set(x + Math.cos(a) * 0.18, floorY + 0.75 + (i % 3) * 0.12, z + Math.sin(a) * 0.18);
    leaf.rotation.set(Math.sin(a) * 0.6, 0, -Math.cos(a) * 0.6);
    leaf.castShadow = true;
    scene.add(leaf);
  }
}

// ---- Boot: show the shelf, or keep the list if WebGL / data isn't available ---------

function showList(on) {
  section.classList.toggle("shelf-list", on);
  toggle.querySelector("span").textContent = t(on ? "shelf.backto" : "shelf.aslist");
}

// Give the shelf up to 10 s; after that the list stays, so a slow connection never shows a blank box
let timedOut = false;
const giveUp = setTimeout(() => {
  timedOut = true;
  section.classList.remove("shelf-loading");
}, 10000);

init()
  .then(() => {
    clearTimeout(giveUp);
    section.classList.remove("shelf-loading");
    section.classList.add("shelf-ready");
    toggle.hidden = false;
    toggle.addEventListener("click", () => showList(!section.classList.contains("shelf-list")));
    document.addEventListener("langchange", () => showList(section.classList.contains("shelf-list")));
    showList(timedOut); // if the list already showed, don't swap it out from under the reader
  })
  .catch((err) => {
    console.warn("shelf:", err);
    clearTimeout(giveUp);
    section.classList.remove("shelf-loading", "shelf-ready");
  });
