import "./styles.css";
import { analyze, type Mode } from "./codec.js";
import { buildCases } from "./cases.js";

const app = document.querySelector<HTMLDivElement>("#app")!;

app.innerHTML = `
  <main class="wrap">
    <header class="head">
      <div>
        <h1>altair</h1>
        <p class="sub">упаковка набора целых <b>1..300</b> в короткую ASCII-строку, без библиотек сжатия</p>
      </div>
      <span class="badge" title="ни одной runtime-зависимости">0 deps</span>
    </header>

    <section class="input">
      <div class="inputhead">
        <label for="src">числа</label>
        <span class="presets" id="gens"></span>
      </div>
      <textarea id="src" spellcheck="false" rows="2"></textarea>
      <div id="err" class="err"></div>
    </section>

    <section id="result" class="result"></section>

    <details class="more" id="howto">
      <summary>как это устроено</summary>
      <div class="morebody">
        <div class="switcher" id="modes">
          <button data-mode="auto" class="on">Auto</button>
          <button data-mode="fixed">Fixed&nbsp;·&nbsp;F</button>
          <button data-mode="delta">Delta&nbsp;·&nbsp;D</button>
        </div>
        <div id="detail"></div>
      </div>
    </details>

    <footer class="foot">
      <span>адаптивная битовая упаковка под ширину данных, затем base64 поверх собственных байт</span>
      <span class="footlinks">
        <a href="./tests.html">контрольные тесты →</a>
        <a href="https://selim.services" target="_blank" rel="noopener">selim.services</a>
      </span>
    </footer>
  </main>
`;

const srcEl = app.querySelector<HTMLTextAreaElement>("#src")!;
const errEl = app.querySelector<HTMLDivElement>("#err")!;
const resultEl = app.querySelector<HTMLElement>("#result")!;
const detailEl = app.querySelector<HTMLDivElement>("#detail")!;
const modesEl = app.querySelector<HTMLDivElement>("#modes")!;

let mode: Mode = "auto";

// --- presets ----------------------------------------------------------------

const gensEl = app.querySelector<HTMLSpanElement>("#gens")!;
for (const c of buildCases()) {
  const b = document.createElement("button");
  b.className = "chip";
  b.textContent = c.name;
  b.onclick = () => {
    srcEl.value = c.values.join(",");
    render(true);
  };
  gensEl.appendChild(b);
}

// --- mode switcher (lives inside the "how it works" panel) ------------------

modesEl.querySelectorAll<HTMLButtonElement>("button").forEach((btn) => {
  btn.onclick = () => {
    mode = btn.dataset.mode as Mode;
    modesEl.querySelectorAll("button").forEach((b) => b.classList.remove("on"));
    btn.classList.add("on");
    render(true);
  };
});

// --- parsing ----------------------------------------------------------------

function parse(text: string): { values: number[]; error: string } {
  const tokens = text.split(/[\s,]+/).filter((t) => t.length > 0);
  const values: number[] = [];
  for (const t of tokens) {
    const v = Number(t);
    if (!Number.isInteger(v)) return { values: [], error: `"${t}" - не целое число` };
    if (v < 1 || v > 300) return { values: [], error: `${v} вне диапазона 1..300` };
    values.push(v);
  }
  if (values.length < 5) return { values, error: "нужно минимум 5 чисел" };
  if (values.length > 1000) return { values, error: "максимум 1000 чисел" };
  return { values, error: "" };
}

// --- helpers ----------------------------------------------------------------

function escape(s: string): string {
  return s.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]!);
}

function autoGrow(): void {
  srcEl.style.height = "auto";
  srcEl.style.height = `${srcEl.scrollHeight}px`;
}

function toBin(v: number, width: number): string {
  return v.toString(2).padStart(width, "0");
}

// --- detail (bit visualization + theory floor, behind disclosure) -----------

function detailHtml(values: number[], a: ReturnType<typeof analyze>): string {
  const header = a.bytes.slice(0, 4);
  const labels = ["tag", "n hi", "n lo", "width"];
  const meaning = [a.scheme, String(header[1]), String(header[2]), String(a.width)];
  const headerCells = Array.from(header)
    .map(
      (byte, i) =>
        `<div class="hbyte"><span class="hb">${labels[i]}</span><code>${byte.toString(2).padStart(8, "0")}</code><span class="hv">${meaning[i]}</span></div>`,
    )
    .join("");

  const seq = a.scheme === "D" ? [...values].sort((x, y) => x - y) : values;
  const groups: number[] = [];
  if (a.scheme === "D") {
    let prev = 0;
    for (const v of seq) {
      groups.push(v - prev);
      prev = v;
    }
  } else {
    groups.push(...seq);
  }

  const cap = 48;
  const chips = groups
    .slice(0, cap)
    .map(
      (g, i) =>
        `<span class="bits ${i % 2 ? "alt" : ""}" style="--d:${Math.min(i * 0.012, 0.4).toFixed(3)}s" title="${a.scheme === "D" ? "delta " : ""}${g}">${toBin(g, a.width)}</span>`,
    )
    .join("");
  const pad = a.paddingBits > 0 ? `<span class="bits pad" title="хвостовые биты-заполнители">${"0".repeat(a.paddingBits)}</span>` : "";
  const more = groups.length > cap ? `<span class="muted">+${groups.length - cap}</span>` : "";

  const actualBits = a.compactLen * 6;
  const eff = Math.round((a.floorBits / actualBits) * 100);

  return `
    <p class="exp">
      кадр <code>[tag][n][width][payload]</code>, затем base64.
      схема <b>F</b> - каждое число в <code>width = ceil(log2(max+1))</code> бит;
      схема <b>D</b> - сортировка и упаковка дельт соседей (берёт повторы и кластеры).
      сейчас выбрана <b>${a.scheme}</b>, ширина ${a.width} бит.
    </p>

    <div class="bytes">${headerCells}</div>
    <div class="payload">${chips}${pad}${more}</div>

    <div class="floor">
      <span><b>${Math.round(a.floorBits)}</b> теор. минимум, бит</span>
      <span><b>${a.payloadBits}</b> полезных бит</span>
      <span><b>${actualBits}</b> бит в выводе</span>
      <span><b>${eff}%</b> к минимуму</span>
    </div>
  `;
}

// --- primary result ---------------------------------------------------------

const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
let prevRatio = 0;

function countUp(el: HTMLElement, from: number, to: number): void {
  if (reduceMotion || Math.abs(to - from) < 0.01) {
    el.textContent = `${to.toFixed(2)}x`;
    return;
  }
  const dur = 460;
  const t0 = performance.now();
  const step = (now: number) => {
    const p = Math.min((now - t0) / dur, 1);
    const eased = 1 - Math.pow(1 - p, 5); // ease-out-quint
    el.textContent = `${(from + (to - from) * eased).toFixed(2)}x`;
    if (p < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

function render(animate = false): void {
  autoGrow();
  const { values, error } = parse(srcEl.value);
  errEl.textContent = error;
  if (error) {
    resultEl.innerHTML = "";
    detailEl.innerHTML = "";
    prevRatio = 0;
    return;
  }

  const a = analyze(values, mode);
  const below = a.ratio < 2;
  const playMotion = animate && !reduceMotion;

  resultEl.innerHTML = `
    <div class="headline ${below ? "warn" : ""}">
      <span class="x">${a.ratio.toFixed(2)}x</span>
      <span class="say">короче</span>
      <span class="sep">·</span>
      <span class="num">${a.naiveLen} → ${a.compactLen}</span>
      <span class="say">символов</span>
      <span class="rt ${a.roundTrip ? "ok" : "bad"}">${a.roundTrip ? "round-trip ok" : "round-trip FAIL"}</span>
    </div>
    ${below ? `<p class="caveat">на таких коротких наборах 2x недостижимо: ~6 символов заголовка (tag, n, width) перевешивают выигрыш. это граница теории информации, а не схемы - на больших и граничных наборах 2x берётся с запасом.</p>` : ""}

    <div class="str">
      <span class="strlbl">было, CSV <i>${a.naiveLen}</i></span>
      <code>${escape(a.naive)}</code>
    </div>
    <div class="str">
      <span class="strlbl">стало, ${a.scheme} <i>${a.compactLen}</i></span>
      <code class="hl">${escape(a.compact)}</code>
    </div>
  `;

  detailEl.innerHTML = detailHtml(values, a);

  const x = resultEl.querySelector<HTMLElement>(".x");
  if (x) countUp(x, animate ? prevRatio : a.ratio, a.ratio);
  prevRatio = a.ratio;

  if (playMotion) {
    resultEl.classList.remove("enter");
    void resultEl.offsetWidth; // restart the entrance animation
    resultEl.classList.add("enter");
    detailEl.querySelector(".payload")?.classList.add("stagger");
  }
}

// --- boot -------------------------------------------------------------------

srcEl.addEventListener("input", () => render(false));
srcEl.value = buildCases()[3].values.join(","); // random 500 as a lively default
render(true);
