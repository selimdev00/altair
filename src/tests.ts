import "./styles.css";
import { analyze, deserialize, sameMultiset } from "./codec.js";
import { buildCases } from "./cases.js";

const app = document.querySelector<HTMLDivElement>("#app")!;

function escape(s: string): string {
  return s.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]!);
}

function clip(s: string, max: number): string {
  return s.length <= max ? s : s.slice(0, max) + "…";
}

const cases = buildCases();
let allOk = true;

const rows = cases
  .map((c) => {
    const a = analyze(c.values, "auto");
    const ok = sameMultiset(deserialize(a.compact), c.values);
    if (!ok) allOk = false;
    const below = a.ratio < 2;
    return `<tr class="${below ? "below" : ""}">
      <td class="name">${c.name}${c.note ? `<span class="tnote">${c.note}</span>` : ""}</td>
      <td class="num">${c.values.length}</td>
      <td class="num">${a.naiveLen}</td>
      <td class="num">${a.compactLen}</td>
      <td class="num"><b>${a.ratio.toFixed(2)}x</b></td>
      <td>${a.scheme}</td>
      <td class="${ok ? "yes" : "no"}">${ok ? "ok" : "FAIL"}</td>
      <td class="sample"><code>${escape(clip(a.compact, 40))}</code></td>
    </tr>`;
  })
  .join("");

app.innerHTML = `
  <main class="wrap">
    <header class="head">
      <div>
        <h1>контрольные тесты</h1>
        <p class="sub">по каждому кейсу: исходный CSV, сжатая строка, коэффициент и проверка round-trip</p>
      </div>
      <a class="badge" href="./index.html">← демо</a>
    </header>

    <p class="verdict ${allOk ? "ok" : "bad"}">
      ${allOk ? "round-trip ok на всех кейсах - deserialize(serialize(x)) даёт исходное мультимножество" : "ОБНАРУЖЕН СБОЙ round-trip"}
    </p>

    <div class="tablewrap">
      <table>
        <thead><tr>
          <th>кейс</th><th>n</th><th>CSV</th><th>упак.</th><th>ratio</th><th>схема</th><th>round&#8209;trip</th><th>пример</th>
        </tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </div>

    <div class="foot">
      <span>кейсы с коэффициентом ниже 2x подсвечены - это короткие наборы, где заголовок перевешивает выигрыш (граница теории информации). те же числа печатает <code>npm test</code></span>
      <a href="https://selim.services" target="_blank" rel="noopener">selim.services</a>
    </div>
  </main>
`;
