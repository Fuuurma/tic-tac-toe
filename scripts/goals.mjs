import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const root = process.cwd();

function walk(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    const stat = statSync(full);
    if (stat.isDirectory()) walk(full, out);
    else out.push(full);
  }
  return out;
}

const unitTests = walk(join(root, "src")).filter((f) => /\.test\.[cm]?[jt]sx?$/.test(f));
const e2eSpecs = walk(join(root, "e2e")).filter((f) => /\.spec\.[cm]?[jt]sx?$/.test(f));
const compFiles = walk(join(root, "src/components")).filter((f) => f.endsWith(".tsx"));
const solverLeakPattern = /\b(recommended square|move grade|missed win)\b/i;
const solverLeaks = compFiles.filter((file) => solverLeakPattern.test(readFileSync(file, "utf8"))).length;

const rows = [
  { id: "no-solver-leaks", question: "Zero hint/grade/prediction leaks in UI components?", now: `${solverLeaks}`, target: "= 0", status: solverLeaks === 0 ? "met" : "missed" },
  { id: "unit-test-files", question: "Game rules and UI guarded by unit tests?", now: `${unitTests.length}`, target: ">= 100", status: unitTests.length >= 100 ? "met" : "missed" },
  { id: "e2e-specs", question: "Playable flows guarded by Playwright specs?", now: `${e2eSpecs.length}`, target: ">= 10", status: e2eSpecs.length >= 10 ? "met" : "missed" },
];

console.log("tic-tac-toe goals:");
for (const row of rows) {
  console.log(`  ${row.id.padEnd(20)} ${row.status.padEnd(7)} now=${row.now.padEnd(10)} target=${row.target.padEnd(8)} ${row.question}`);
}
