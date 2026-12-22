// Dotted Gruvbox globe; visited countries light up in orange.
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { COUNTRIES, INSTAGRAM_PROFILE } from "./places.js";

const COLORS = {
  sphere: 0x282828,
  land: 0x928374,
  visited: 0xe78a4e,
  atmosphere: 0x89b482,
};
const UI = {
  tr: { countries: (n) => `${n} ülke`, hint: "sürükle · yakınlaştır · bir ülkeye tıkla", world: "tüm dünya", instagram: "Instagram'da gör" },
  en: { countries: (n) => `${n} ${n === 1 ? "country" : "countries"}`, hint: "drag · zoom · click a country", world: "whole world", instagram: "See on Instagram" },
};
const OVERVIEW_DISTANCE = 3.1;
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;

const root = document.getElementById("globe");
const listEl = document.getElementById("places-list");
const statsEl = document.getElementById("places-stats");
const hintEl = document.getElementById("places-hint");
const worldBtn = document.getElementById("places-world");

function latLonToVector(lat, lon, radius = 1) {
  const phi = THREE.MathUtils.degToRad(90 - lat);
  const theta = THREE.MathUtils.degToRad(lon + 180);
  return new THREE.Vector3(
    -radius * Math.sin(phi) * Math.cos(theta),
    radius * Math.cos(phi),
    radius * Math.sin(phi) * Math.sin(theta),
  );
}

function dotTexture() {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d");
  g.fillStyle = "#fff";
  g.beginPath();
  g.arc(32, 32, 28, 0, Math.PI * 2);
  g.fill();
  return new THREE.CanvasTexture(c);
}

function dotCloud(flat, color, size, texture) {
  const positions = new Float32Array((flat.length / 2) * 3);
  for (let i = 0; i < flat.length; i += 2) {
    latLonToVector(flat[i], flat[i + 1], 1.001).toArray(positions, (i / 2) * 3);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  return new THREE.Points(geometry, new THREE.PointsMaterial({ color, size, map: texture, transparent: true, alphaTest: 0.5 }));
}

function atmosphere() {
  return new THREE.Mesh(
    new THREE.SphereGeometry(1.12, 64, 64),
    new THREE.ShaderMaterial({
      uniforms: { color: { value: new THREE.Color(COLORS.atmosphere) } },
      vertexShader: `
        varying vec3 vNormal;
        void main() {
          vNormal = normalize(normalMatrix * normal);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: `
        uniform vec3 color;
        varying vec3 vNormal;
        void main() {
          float i = pow(0.62 - dot(vNormal, vec3(0.0, 0.0, 1.0)), 3.0);
          gl_FragColor = vec4(color, 1.0) * i * 0.55;
        }`,
      side: THREE.BackSide,
      blending: THREE.AdditiveBlending,
      transparent: true,
      depthWrite: false,
    }),
  );
}

async function init() {
  const lang = () => (document.documentElement.lang in UI ? document.documentElement.lang : "en");

  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  root.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(45, 1, 0.01, 100);
  // Start looking at the middle of all visited countries
  const home = COUNTRIES.reduce((v, c) => v.add(latLonToVector(c.lat, c.lon)), new THREE.Vector3()).normalize();
  camera.position.copy(home).multiplyScalar(OVERVIEW_DISTANCE);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.enablePan = false;
  controls.minDistance = 1.3;
  controls.maxDistance = 4.5;
  controls.autoRotate = !reducedMotion;
  controls.autoRotateSpeed = 0.35;
  let idleTimer;
  controls.addEventListener("start", () => {
    controls.autoRotate = false;
    clearTimeout(idleTimer);
  });
  controls.addEventListener("end", () => {
    if (reducedMotion) return;
    idleTimer = setTimeout(() => (controls.autoRotate = true), 8000);
  });

  // Globe body, land dots (visited countries in orange) and atmosphere
  const globe = new THREE.Group();
  scene.add(globe);
  globe.add(new THREE.Mesh(new THREE.SphereGeometry(0.995, 64, 64), new THREE.MeshBasicMaterial({ color: COLORS.sphere })));
  scene.add(atmosphere());

  const groups = await fetch("data/land-dots.json").then((r) => r.json());
  const texture = dotTexture();
  const visitedCodes = new Set(COUNTRIES.map((c) => c.code));
  const plain = [];
  for (const [code, dots] of Object.entries(groups)) {
    if (visitedCodes.has(code)) globe.add(dotCloud(dots, COLORS.visited, 0.016, texture));
    else plain.push(...dots);
  }
  globe.add(dotCloud(plain, COLORS.land, 0.012, texture));

  // A pulsing ring marks each visited country (small ones would be hard to spot otherwise)
  const markers = COUNTRIES.map((country, i) => {
    const pos = latLonToVector(country.lat, country.lon, 1.003);
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.02, 0.026, 40),
      new THREE.MeshBasicMaterial({ color: COLORS.visited, transparent: true, depthWrite: false }),
    );
    ring.position.copy(pos);
    ring.lookAt(pos.clone().multiplyScalar(2));
    globe.add(ring);

    const label = document.createElement("button");
    label.type = "button";
    label.className = "globe-label country side-right";
    label.addEventListener("click", () => focusCountry(country));
    root.appendChild(label);
    return { country, pos, ring, label, phase: i * 0.37 };
  });

  // Camera flight between viewpoints
  let flight = null;
  function flyTo(direction, distance) {
    const from = camera.position.clone();
    flight = {
      startDir: from.clone().normalize(),
      startDist: from.length(),
      rotation: new THREE.Quaternion().setFromUnitVectors(from.clone().normalize(), direction.clone().normalize()),
      endDist: distance,
      start: performance.now(),
      duration: reducedMotion ? 1 : 1600,
    };
    controls.enabled = false;
    controls.autoRotate = false;
  }
  function stepFlight(now) {
    const t = Math.min((now - flight.start) / flight.duration, 1);
    const e = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
    const q = new THREE.Quaternion().slerpQuaternions(new THREE.Quaternion(), flight.rotation, e);
    const angle = 2 * Math.acos(Math.min(1, Math.abs(flight.rotation.w)));
    const lift = Math.sin(Math.PI * e) * Math.min(angle, 1.2) * 0.8; // arc outward on long hops
    const dist = THREE.MathUtils.lerp(flight.startDist, flight.endDist, e) + lift;
    camera.position.copy(flight.startDir).applyQuaternion(q).multiplyScalar(dist);
    camera.lookAt(0, 0, 0);
    if (t === 1) {
      flight = null;
      controls.enabled = true;
    }
  }

  let active = null;
  function focusCountry(country) {
    active = country.code;
    flyTo(latLonToVector(country.lat, country.lon), country.zoom);
    renderList();
  }
  worldBtn.addEventListener("click", () => {
    active = null;
    flyTo(camera.position.clone(), OVERVIEW_DISTANCE);
    renderList();
    if (!reducedMotion) idleTimer = setTimeout(() => (controls.autoRotate = true), 2000);
  });

  // Side list: one row per country with its Instagram link
  function renderList() {
    const l = lang();
    const ui = UI[l];
    listEl.replaceChildren(...COUNTRIES.map((country) => {
      const row = document.createElement("li");
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = country.name[l];
      b.setAttribute("aria-pressed", country.code === active);
      b.addEventListener("click", () => focusCountry(country));
      const ig = document.createElement("a");
      ig.className = "ig-link";
      ig.href = country.instagram || INSTAGRAM_PROFILE;
      ig.target = "_blank";
      ig.rel = "noopener";
      ig.title = ui.instagram;
      ig.setAttribute("aria-label", `${ui.instagram}: ${country.name[l]}`);
      ig.innerHTML = '<svg><use href="icons.svg#i-instagram"/></svg>';
      row.append(b, ig);
      return row;
    }));
    statsEl.textContent = ui.countries(COUNTRIES.length);
    hintEl.textContent = ui.hint;
    worldBtn.textContent = ui.world;
    for (const m of markers) m.label.textContent = m.country.name[l];
  }
  document.addEventListener("langchange", renderList);
  renderList();

  // Sizing and render loop (paused while off screen)
  function resize() {
    const size = root.clientWidth;
    renderer.setSize(size, size, false);
    camera.aspect = 1;
    camera.updateProjectionMatrix();
  }
  new ResizeObserver(resize).observe(root);
  resize();

  let visible = true;
  new IntersectionObserver(([entry]) => (visible = entry.isIntersecting)).observe(root);

  const projected = new THREE.Vector3();
  const toCamera = new THREE.Vector3();
  function placeLabel(label, pos) {
    toCamera.copy(camera.position).normalize();
    if (pos.clone().normalize().dot(toCamera) < 0.25) {
      label.hidden = true;
      return;
    }
    projected.copy(pos).project(camera);
    label.hidden = false;
    label.style.transform = `translate(${(projected.x + 1) / 2 * root.clientWidth}px, ${(1 - projected.y) / 2 * root.clientWidth}px)`;
  }

  function frame(now) {
    requestAnimationFrame(frame);
    if (!visible) return;
    if (flight) stepFlight(now);
    else controls.update();

    const dist = camera.position.length();
    controls.rotateSpeed = THREE.MathUtils.clamp((dist - 1) * 0.5, 0.08, 0.8);
    const markerScale = THREE.MathUtils.clamp((dist - 1) / 2, 0.15, 1.4);
    for (const m of markers) {
      const p = reducedMotion ? 0.4 : ((now / 2200 + m.phase) % 1);
      m.ring.scale.setScalar(markerScale * (1 + p * 1.6));
      m.ring.material.opacity = 1 - p;
      placeLabel(m.label, m.pos);
      m.label.classList.toggle("active", m.country.code === active);
    }
    renderer.render(scene, camera);
  }
  requestAnimationFrame(frame);
}

init().catch((err) => {
  console.error(err);
  root.classList.add("failed");
});
