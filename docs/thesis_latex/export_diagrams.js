/**
 * Extracts every ```mermaid block from REALTIME_MEETINGS.md and renders
 * each one to a PNG in docs/thesis_latex/figures/ using the Mermaid CLI (mmdc).
 * Usage (from repo root):
 *   node docs/thesis_latex/export_diagrams.js
 *
 * Prerequisites:
 *   npm install -g @mermaid-js/mermaid-cli
 */

const fs   = require("fs");
const path = require("path");
const { execSync } = require("child_process");
const os   = require("os");

// ── Paths ─────────────────────────────────────────────────────────────────────
const ROOT      = path.resolve(__dirname, "..", "..");
const MD_FILE   = path.join(ROOT, "docs", "thesis", "REALTIME_MEETINGS.md");
const FIGURES   = path.join(__dirname, "figures");
const SCRATCH   = path.join(os.tmpdir(), "mermaid_export");

// ── Named diagrams in document order ──────────────────────────────────────────
// Matches the order the blocks appear in REALTIME_MEETINGS.md so the output
// files have meaningful names for \includegraphics.
const DIAGRAM_NAMES = [
  "rt_01_meeting_status_lifecycle",
  "rt_02_legacy_webrtc_mesh",
  "rt_03_current_sfu_architecture",
  "rt_04_seq_creation_host_join",
  "rt_05_seq_knock_handshake",
  "rt_06_seq_presence",
  "rt_07_seq_chat",
  "rt_08_seq_hand_raise",
  "rt_09_seq_moderation",
  "rt_10_seq_meeting_end",
  "rt_11_captions_architecture",
  "rt_12_seq_live_captions",
  "rt_13_sign_architecture",
  "rt_14_seq_sign_translation",
  "rt_15_legacy_vs_current_summary",
];

// ── Extract mermaid blocks ────────────────────────────────────────────────────
const md      = fs.readFileSync(MD_FILE, "utf8");
const pattern = /```mermaid\n([\s\S]*?)```/g;
const blocks  = [];
let match;
while ((match = pattern.exec(md)) !== null) {
  blocks.push(match[1].trim());
}

console.log(`Found ${blocks.length} Mermaid diagram(s) in ${MD_FILE}`);

if (blocks.length === 0) {
  console.error("No mermaid blocks found — check the markdown file path.");
  process.exit(1);
}

// ── Prepare directories ───────────────────────────────────────────────────────
fs.mkdirSync(FIGURES, { recursive: true });
fs.mkdirSync(SCRATCH, { recursive: true });

// ── mmdc config: white background, 2× scale for print quality ────────────────
const MMDC_CONFIG = path.join(SCRATCH, "mmdc_config.json");
fs.writeFileSync(MMDC_CONFIG, JSON.stringify({
  theme: "default",
  themeVariables: { background: "#ffffff" }
}));

// ── Render each block ─────────────────────────────────────────────────────────
let ok = 0, fail = 0;

for (let i = 0; i < blocks.length; i++) {
  const name   = DIAGRAM_NAMES[i] ?? `rt_diagram_${String(i + 1).padStart(2, "0")}`;
  const mmdFile = path.join(SCRATCH, `${name}.mmd`);
  const pngFile = path.join(FIGURES, `${name}.png`);

  fs.writeFileSync(mmdFile, blocks[i]);

  const cmd = [
    "mmdc",
    `-i "${mmdFile}"`,
    `-o "${pngFile}"`,
    `-c "${MMDC_CONFIG}"`,
    `--scale 3`,
    `--backgroundColor white`,
  ].join(" ");

  process.stdout.write(`[${i + 1}/${blocks.length}] ${name} ... `);
  try {
    execSync(cmd, { stdio: "pipe" });
    console.log("OK");
    ok++;
  } catch (err) {
    console.log("FAILED");
    console.error(`  → ${err.stderr?.toString().trim() || err.message}`);
    fail++;
  }
}

// ── Summary ───────────────────────────────────────────────────────────────────
console.log(`\nDone: ${ok} exported, ${fail} failed.`);
if (ok > 0) {
  console.log(`PNG files are in: ${FIGURES}`);
  console.log("\nUse in LaTeX like:");
  console.log(`  \\includegraphics[width=0.9\\textwidth]{figures/${DIAGRAM_NAMES[0]}.png}`);
}
if (fail > 0) {
  console.log("\nFor failed diagrams, check the .mmd files in:", SCRATCH);
  process.exit(1);
}
