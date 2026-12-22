// Renders the data/*.json content into whichever containers the current page has,
// and re-renders on language change (i18n.js fires "langchange").

const lang = () => document.documentElement.lang || "tr";
const $ = (id) => document.getElementById(id);
const tr = (field) => (field && typeof field === "object" ? field[lang()] ?? field.en : field);

function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === "class") node.className = v;
    else if (k === "text") node.textContent = v;
    else node.setAttribute(k, v);
  }
  node.append(...children.flat().filter((c) => c != null && c !== "" && c !== false && c !== 0));
  return node;
}

function icon(name) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  const use = document.createElementNS("http://www.w3.org/2000/svg", "use");
  use.setAttribute("href", `icons.svg#${name}`);
  svg.appendChild(use);
  return svg;
}

async function load(path) {
  try {
    const r = await fetch(path, { cache: "no-cache" });
    return r.ok ? r.json() : null;
  } catch {
    return null;
  }
}

function formatMonth(ym) {
  if (!ym) return STRINGS[lang()]["cv.present"];
  const [y, m] = ym.split("-").map(Number);
  if (!m) return String(y);
  return new Date(y, m - 1).toLocaleDateString(lang() === "tr" ? "tr-TR" : "en-GB", { month: "short", year: "numeric" });
}

// ---- Home: EU projects -------------------------------------------------------

// A project card can point to one or several project pages (merged projects).
function projectLinks(p) {
  return (p.links || (p.url ? [{ label: p.name, url: p.url }] : [])).filter((l) => l.url);
}

function renderEuProjects(projects) {
  const root = $("eu-projects");
  if (!root) return;
  const visible = projects.filter((p) => tr(p.highlight));
  root.replaceChildren(...visible.map((p) => el("li", {},
    el("div", { class: "work-name" },
      projectLinks(p)[0] ? el("a", { href: projectLinks(p)[0].url, target: "_blank", rel: "noopener", text: p.name }) : el("span", { text: p.name }),
      el("span", { class: "eu-meta", text: [p.programme, p.years].filter(Boolean).join(" · ") }),
    ),
    el("p", { text: tr(p.highlight) }),
  )));
}

// ---- Home: Steam, Letterboxd, Last.fm, Goodreads ----------------------------

function renderGames(steam) {
  const root = $("games");
  if (!root) return;
  const games = steam?.games || [];
  if (!games.length) {
    root.replaceChildren(el("p", { class: "dim", text: STRINGS[lang()]["games.empty"] }));
    return;
  }
  root.replaceChildren(...games.map((g) => el("a", { class: "game", href: g.url, target: "_blank", rel: "noopener" },
    g.image && el("img", { src: g.image, alt: "", loading: "lazy", onerror: "this.remove()" }),
    el("span", { class: "game-name", text: g.name }),
    g.hours != null && el("span", { class: "meta", text: `${g.hours} ${STRINGS[lang()]["games.hours"]}` }),
  )));
}

function stars(rating) {
  if (rating == null) return null;
  return "★".repeat(Math.floor(rating)) + (rating % 1 ? "½" : "");
}

function filmDate(iso) {
  if (!iso) return "";
  return new Date(iso).toLocaleDateString(lang() === "tr" ? "tr-TR" : "en-GB", { day: "numeric", month: "long" });
}

function renderLetterboxd(lb) {
  const block = $("letterboxd-block");
  if (!block || !lb?.user) return;
  block.hidden = false;
  for (const li of document.querySelectorAll(".letterboxd-link")) {
    li.hidden = false;
    li.querySelector("a").href = `https://letterboxd.com/${lb.user}/`;
  }
  const root = $("letterboxd");
  if (!lb.films?.length) {
    root.replaceChildren(el("p", { class: "dim", text: STRINGS[lang()]["lb.empty"] }));
    return;
  }
  // Latest film gets a featured card; earlier ones follow as small posters
  const [latest, ...earlier] = lb.films;
  const featured = el("a", { class: "film-featured", href: latest.url, target: "_blank", rel: "noopener" },
    latest.poster && el("img", { src: latest.poster, alt: latest.title, loading: "lazy" }),
    el("div", { class: "film-info" },
      el("span", { class: "label", text: STRINGS[lang()]["lb.latest"] }),
      el("strong", { text: latest.title }),
      el("span", { class: "meta", text: latest.year }),
      latest.rating != null && el("span", { class: "film-rating", text: stars(latest.rating) }),
      latest.watched && el("span", { class: "meta", text: filmDate(latest.watched) }),
    ),
  );
  const rest = el("div", { class: "posters small" }, earlier.slice(0, 5).map((f) => el("a", { class: "poster", href: f.url, target: "_blank", rel: "noopener", title: `${f.title} (${f.year})` },
    f.poster ? el("img", { src: f.poster, alt: f.title, loading: "lazy" }) : el("span", { class: "poster-title", text: f.title }),
    f.rating != null && el("span", { class: "rating", text: stars(f.rating) }),
  )));
  root.replaceChildren(featured, rest);
}

function renderMusic(music) {
  const block = $("music-block");
  if (!block || !music?.tracks?.length) return;
  block.hidden = false;
  $("music").replaceChildren(...music.tracks.map((t) => el("li", { class: t.now_playing ? "now-playing" : null },
    el("a", { href: t.url, target: "_blank", rel: "noopener" },
      t.image ? el("img", { src: t.image, alt: "", loading: "lazy", onerror: "this.remove()" }) : el("span", { class: "track-art" }),
      el("span", { class: "track-text" },
        el("strong", { text: t.title }),
        el("span", { class: "meta", text: t.artist }),
      ),
      t.now_playing && el("span", { class: "playing", text: STRINGS[lang()]["music.now"] }),
    ),
  )));
}

function renderGoodreads(gr) {
  const block = $("goodreads-block");
  if (!block || !gr?.user_id) return;
  block.hidden = false;
  for (const li of document.querySelectorAll(".goodreads-link")) {
    li.hidden = false;
    li.querySelector("a").href = gr.profile || `https://www.goodreads.com/user/show/${gr.user_id}`;
  }
  if (!gr.reading.length && !gr.read.length) {
    $("goodreads").replaceChildren(el("p", { class: "dim", text: STRINGS[lang()]["gr.empty"] }));
    return;
  }
  const books = [
    ...gr.reading.map((b) => ({ ...b, reading: true })),
    ...gr.read,
  ].slice(0, 6);
  $("goodreads").replaceChildren(...books.map((b) => el("a", { class: "poster", href: b.url, target: "_blank", rel: "noopener", title: `${b.title} — ${b.author}` },
    b.cover ? el("img", { src: b.cover, alt: b.title, loading: "lazy" }) : el("span", { class: "poster-title", text: b.title }),
    b.reading
      ? el("span", { class: "rating reading", text: STRINGS[lang()]["gr.reading"] })
      : b.rating && el("span", { class: "rating", text: "★".repeat(b.rating) }),
  )));
}

function renderBoardGames(bg) {
  const block = $("boardgames-block");
  const games = bg?.games?.filter((g) => g.image) || [];
  if (!block || !games.length) return;
  block.hidden = false;
  $("boardgames").replaceChildren(...games.map((g) => el("a", { class: "poster", href: g.url, target: "_blank", rel: "noopener", title: g.name },
    el("img", { src: g.image, alt: g.name, loading: "lazy" }),
  )));
}

// ---- Professional page (yildizyakup.github.io/cv.html): EU projects with my part ------

function renderEuCards(projects) {
  const root = $("pro-projects");
  if (!root) return;
  const visible = projects.filter((p) => tr(p.role)?.length);
  root.replaceChildren(...visible.map((p) => el("article", { class: "eu-card" },
    el("header", {},
      el("h3", { text: p.name }),
      el("span", { class: "eu-meta", text: [p.programme, p.years].filter(Boolean).join(" · ") }),
    ),
    tr(p.summary) && el("p", { class: "eu-summary", text: tr(p.summary) }),
    el("p", { class: "eu-role-label", text: STRINGS[lang()]["eu.role"] }),
    el("ul", { class: "eu-role" }, tr(p.role).map((r) => el("li", { text: r }))),
    el("footer", {},
      el("ul", { class: "tags small" }, (p.tags || []).map((t) => el("li", { text: t }))),
      projectLinks(p).length > 0 && el("span", { class: "eu-links print-hide" },
        projectLinks(p).map((l) => el("a", { class: "eu-link", href: l.url, target: "_blank", rel: "noopener" },
          projectLinks(p).length > 1 ? l.label : STRINGS[lang()]["eu.more"], icon("i-arrow")))),
    ),
  )));
}

// ---- CV page ---------------------------------------------------------------

function renderCv(cv) {
  if (!$("cv-experience") || !cv) return;
  $("cv-title").textContent = tr(cv.title);
  // One-page LaTeX CV in the page's language (built by tools/build_cv_pdf.py)
  if ($("cv-download")) $("cv-download").href = `cv/yakup-yildiz-cv-${lang() === "tr" ? "tr" : "en"}.pdf`;
  $("cv-summary").textContent = tr(cv.summary);
  $("cv-updated").textContent = formatMonth(cv.updated);

  $("cv-experience").replaceChildren(...cv.experience.map((job) => el("article", { class: "entry" },
    el("header", {},
      el("div", {}, el("h3", { text: tr(job.role) }), el("p", { class: "org", text: `${job.org} · ${job.place}` })),
      el("span", { class: "when", text: `${formatMonth(job.start)} – ${formatMonth(job.end)}` }),
    ),
    job.projects.map((p) => el("div", { class: "entry-project" },
      p.name && el("h4", { text: p.name }),
      el("ul", {}, tr(p.bullets).map((b) => el("li", { text: b }))),
      p.tools?.length && el("ul", { class: "tags small" }, p.tools.map((t) => el("li", { text: t }))),
    )),
  )));

  $("cv-education").replaceChildren(...cv.education.map((ed) => el("article", { class: "entry" },
    el("header", {},
      el("div", {}, el("h3", { text: tr(ed.degree) }), el("p", { class: "org", text: ed.school })),
      el("span", { class: "when", text: `${formatMonth(ed.start)} – ${formatMonth(ed.end)}` }),
    ),
    tr(ed.notes) && el("p", { class: "entry-notes", text: tr(ed.notes) }),
  )));

  $("cv-skills").replaceChildren(...cv.skills.flatMap((s) => [
    el("dt", { text: tr(s.group) }),
    el("dd", {}, el("ul", { class: "tags small" }, s.items.map((i) => el("li", { text: i })))),
  ]));

  $("cv-talks").replaceChildren(...cv.talks.map((t) => el("li", {},
    el("span", { text: t.title }), el("span", { class: "when", text: formatMonth(t.date) }))));
}

function renderYears(cv) {
  if (!$("stat-years") || !cv) return;
  // Count from the current full-time role; internships don't count as R&D years.
  const [y, m] = cv.experience[0].start.split("-").map(Number);
  const years = (Date.now() - new Date(y, m - 1)) / (365.25 * 864e5);
  $("stat-years").textContent = `${Math.floor(years)}+`;
}

// ---- Business page: compose a mail from the form -----------------------------

function wireContactForm() {
  const form = $("contact-form");
  if (!form) return;
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const d = new FormData(form);
    const topic = form.querySelector(`option[value="${d.get("topic")}"]`).textContent;
    const subject = `[${topic}] ${d.get("name")}${d.get("company") ? ` — ${d.get("company")}` : ""}`;
    const body = `${d.get("message")}\n\n—\n${d.get("name")}\n${d.get("email")}${d.get("company") ? `\n${d.get("company")}` : ""}`;
    location.href = `mailto:yildizyyakup@gmail.com?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  });
}

// ---- Boot ------------------------------------------------------------------

// Work details live in drafts/ until job hunting; skip their data while the section is hidden.
const visible = (node) => node && getComputedStyle(node.closest("[data-work]") || node).display !== "none";
const onHome = Boolean($("favoriler") || $("son-zamanlarda"));
const showWork = visible($("eu-projects"));
const onCv = Boolean($("cv-experience"));
const onPro = Boolean($("pro-projects"));
const [eu, cv, music, steam, lb, gr, bg] = await Promise.all([
  showWork || onPro ? load("data/eu-projects.json") : null,
  showWork || onCv ? load("data/cv.json") : null,
  onHome ? load("data/music.json") : null,
  onHome ? load("data/steam.json") : null,
  onHome ? load("data/letterboxd.json") : null,
  onHome ? load("data/goodreads.json") : null,
  onHome ? load("data/boardgames.json") : null,
]);

function renderAll() {
  if (eu) renderEuProjects(eu);
  if (eu) renderEuCards(eu);
  renderMusic(music);
  renderGames(steam);
  renderLetterboxd(lb);
  renderGoodreads(gr);
  renderBoardGames(bg);
  renderCv(cv);
  renderYears(cv);
}

wireContactForm();
renderAll();
document.addEventListener("langchange", renderAll);
