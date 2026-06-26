/**
 * Extracts every ```mermaid block from thesis markdown files and renders
 * each one to a PNG in thesis_latex/figures/ using the Mermaid CLI (mmdc).
 *
 * Usage (from repo root):
 *   node docs/thesis_latex/export_diagrams.js                    # export all chapters
 *   node docs/thesis_latex/export_diagrams.js realtime           # export one chapter
 *   node docs/thesis_latex/export_diagrams.js video_upload authentication  # export two
 *
 * Prerequisites:
 *   npm install -g @mermaid-js/mermaid-cli
 */

const fs   = require("fs");
const path = require("path");
const { execSync } = require("child_process");
const os   = require("os");

// ── Paths ─────────────────────────────────────────────────────────────────────
const ROOT    = path.resolve(__dirname, "../..");
const FIGURES = path.join(__dirname, "figures");
const SCRATCH = path.join(os.tmpdir(), "mermaid_export");

// ── Chapter definitions ───────────────────────────────────────────────────────
const CHAPTERS = {
  realtime: {
    mdFile: path.join(ROOT, "docs/thesis/REALTIME_MEETINGS.md"),
    diagrams: [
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
    ],
  },

  video_upload: {
    mdFile: path.join(ROOT, "docs/thesis/VU_FEAT.md"),
    diagrams: [
      "vu_01_legacy_architecture",
      "vu_02_current_architecture",
      "vu_03_seq_legacy_flow",
      "vu_04_seq_current_flow",
      "vu_05_seq_callback",
      "vu_06_legacy_vs_current",
    ],
  },

  authentication: {
    mdFile: path.join(ROOT, "docs/thesis/AUTHENTICATION.md"),
    diagrams: [
      "auth_01_component_overview",
      "auth_02_request_auth_filter",
      "auth_03_seq_local_registration",
      "auth_04_seq_local_login",
      "auth_05_seq_token_refresh",
      "auth_06_seq_logout",
      "auth_07_seq_google_oauth",
      "auth_08_seq_password_reset",
    ],
  },
};

// ── CLI arg parsing ───────────────────────────────────────────────────────────
const args = process.argv.slice(2).filter(a => !a.startsWith("-"));
const targets = args.length > 0 ? args : Object.keys(CHAPTERS);

const unknown = targets.filter(t => !CHAPTERS[t]);
if (unknown.length) {
  console.error(`Unknown chapter(s): ${unknown.join(", ")}`);
  console.error(`Available: ${Object.keys(CHAPTERS).join(", ")}`);
  process.exit(1);
}

// ── Prepare directories ───────────────────────────────────────────────────────
fs.mkdirSync(FIGURES, { recursive: true });
fs.mkdirSync(SCRATCH, { recursive: true });

// ── mmdc config: default theme, white background, 3× scale for print ─────────
const MMDC_CONFIG = path.join(SCRATCH, "mmdc_config.json");
fs.writeFileSync(MMDC_CONFIG, JSON.stringify({
  theme: "default",
  themeVariables: { background: "#ffffff" },
}));

// ── Extract mermaid blocks from a markdown string ─────────────────────────────
function extractBlocks(md) {
  const normalised = md.replace(/\r\n/g, "\n");
  const pattern = /```mermaid\n([\s\S]*?)```/g;
  const blocks = [];
  let match;
  while ((match = pattern.exec(normalised)) !== null) blocks.push(match[1].trim());
  return blocks;
}

// ── Render one chapter ────────────────────────────────────────────────────────
function renderChapter(key) {
  const { mdFile, diagrams } = CHAPTERS[key];

  if (!fs.existsSync(mdFile)) {
    console.error(`[${key}] Markdown file not found: ${mdFile}`);
    return { ok: 0, fail: diagrams.length };
  }

  const md     = fs.readFileSync(mdFile, "utf8");
  const blocks = extractBlocks(md);

  console.log(`\n[${key}] ${blocks.length} diagram(s) found in ${path.relative(ROOT, mdFile)}`);

  if (blocks.length === 0) {
    console.error(`  No mermaid blocks found.`);
    return { ok: 0, fail: 0 };
  }

  let ok = 0, fail = 0;

  for (let i = 0; i < blocks.length; i++) {
    const name    = diagrams[i] ?? `${key}_diagram_${String(i + 1).padStart(2, "0")}`;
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

    process.stdout.write(`  [${i + 1}/${blocks.length}] ${name} ... `);
    try {
      execSync(cmd, { stdio: "pipe" });
      console.log("OK");
      ok++;
    } catch (err) {
      console.log("FAILED");
      console.error(`    → ${err.stderr?.toString().trim() || err.message}`);
      fail++;
    }
  }

  return { ok, fail };
}

// ── Run ───────────────────────────────────────────────────────────────────────
let totalOk = 0, totalFail = 0;

for (const key of targets) {
  const { ok, fail } = renderChapter(key);
  totalOk   += ok;
  totalFail += fail;
}

console.log(`\n═══ Done: ${totalOk} exported, ${totalFail} failed ═══`);
if (totalOk > 0) {
  console.log(`PNG files are in: ${FIGURES}`);
}
if (totalFail > 0) {
  console.log(`Failed .mmd files are in: ${SCRATCH}`);
  process.exit(1);
}
