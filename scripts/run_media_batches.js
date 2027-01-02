#!/usr/bin/env node
"use strict";

/* ============================================================================
   مُتَوازِن · مشرف تشغيل دفعات توليد الصور والأرشفة والرفع التلقائي
   ============================================================================
   يشغّل دفعات متتابعة من generate_media.js --priority-all --limit <batchSize>
   وبعد كل دفعة فيها صور جديدة:
   1. يعيد بناء dist/ عبر build_site.sh
   2. يفحص الجودة والأرشفة والأمان عبر verify_seo_media.js
   3. يعمل commit و push مباشر إلى origin/main (الملفات الآمنة فقط)
   4. يرسل إشعار IndexNow (best-effort)
   ويتوقف تلقائياً بهدوء عند اكتمال الـ 525 صفحة أو نفاد الرصيد/الحصة.
   ============================================================================ */

const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");

const ROOT = path.resolve(__dirname, "..");
const BASH_EXE = "C:\\Program Files\\Git\\bin\\bash.exe";
const REPORT_PATH =
  "C:\\Users\\abuel\\.gemini\\antigravity\\brain\\3e1d3be8-08d1-4c99-a955-48955dc43f18\\scratch\\media_run_report.json";

function parseArgs(argv) {
  const opts = { batchSize: 35, maxBatches: 20 };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--batch-size" && argv[i + 1]) opts.batchSize = Math.max(1, Number(argv[++i]) || 35);
    else if (argv[i] === "--max-batches" && argv[i + 1]) opts.maxBatches = Math.max(1, Number(argv[++i]) || 20);
    else if (argv[i].startsWith("--batch-size=")) opts.batchSize = Math.max(1, Number(argv[i].slice(13)) || 35);
    else if (argv[i].startsWith("--max-batches=")) opts.maxBatches = Math.max(1, Number(argv[i].slice(14)) || 20);
  }
  return opts;
}

function runCmd(cmd, args, { allowFail = false, capture = false } = {}) {
  const res = spawnSync(cmd, args, {
    cwd: ROOT,
    encoding: "utf8",
    stdio: capture ? ["ignore", "pipe", "pipe"] : "inherit"
  });
  if (capture) {
    if (res.stdout) process.stdout.write(res.stdout);
    if (res.stderr) process.stderr.write(res.stderr);
  }
  if (!allowFail && res.status !== 0) {
    throw new Error(`Command failed (${res.status}): ${cmd} ${args.join(" ")}`);
  }
  return res;
}

function saveReport(report) {
  fs.mkdirSync(path.dirname(REPORT_PATH), { recursive: true });
  fs.writeFileSync(REPORT_PATH, JSON.stringify(report, null, 2) + "\n", "utf8");
}

function parseProgressJson(output) {
  const lines = String(output || "").split(/\r?\n/);
  for (let i = lines.length - 1; i >= 0; i--) {
    if (lines[i].startsWith("PROGRESS_JSON=")) {
      try {
        return JSON.parse(lines[i].slice("PROGRESS_JSON=".length));
      } catch (e) {}
    }
  }
  return null;
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  const report = {
    startedAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    batchSize: opts.batchSize,
    maxBatches: opts.maxBatches,
    batches: [],
    finalProgress: null,
    stopReason: "RUNNING",
    lastIndexNowStatus: null
  };
  saveReport(report);

  console.log(`🚀 بدء تشغيل الدفعات التلقائية: ${opts.batchSize} صفحة/دفعة (حد أقصى ${opts.maxBatches} دفعات)`);

  for (let batchNum = 1; batchNum <= opts.maxBatches; batchNum++) {
    console.log(`\n══════════════════════════════════════════════════`);
    console.log(`📦 بدء الدفعة #${batchNum} (limit=${opts.batchSize})`);
    console.log(`══════════════════════════════════════════════════`);

    const genRes = runCmd(
      process.execPath,
      [path.join("scripts", "generate_media.js"), "--priority-all", "--limit", String(opts.batchSize)],
      { allowFail: true, capture: true }
    );
    const combinedOut = (genRes.stdout || "") + "\n" + (genRes.stderr || "");
    const progress = parseProgressJson(combinedOut);

    const batchEntry = {
      batchNum,
      exitCode: genRes.status,
      finishedAt: new Date().toISOString(),
      progress,
      pushed: false,
      commit: null,
      indexNowOk: null
    };

    if (progress) {
      report.finalProgress = progress;
    }

    if (progress && progress.batchSucceeded > 0) {
      console.log(`\n🔨 [دفعة #${batchNum}] إعادة بناء dist/ ...`);
      runCmd(BASH_EXE, ["build_site.sh"]);

      console.log(`\n🔎 [دفعة #${batchNum}] فحص الجودة والأرشفة ...`);
      runCmd(process.execPath, [path.join("scripts", "verify_seo_media.js")]);

      console.log(`\n📤 [دفعة #${batchNum}] حفظ ورفع إلى origin/main ...`);
      runCmd("git", [
        "add",
        "img/meals",
        "img/guides",
        "config/media_manifest.json",
        "meals.json",
        "functions/meals.sa.json"
      ]);

      const diffCheck = runCmd("git", ["diff", "--cached", "--quiet"], { allowFail: true });
      if (diffCheck.status !== 0) {
        const doneTotal = progress.completedMeals + progress.completedGuides;
        const allTotal = progress.totalMeals + progress.totalGuides;
        const msg = `feat(media): batch #${batchNum} (+${progress.batchSucceeded} WebP images; ${doneTotal}/${allTotal} done)`;
        runCmd("git", ["commit", "-m", msg]);
        runCmd("git", ["push", "origin", "main"]);
        const shaRes = runCmd("git", ["rev-parse", "--short", "HEAD"], { capture: true, allowFail: true });
        batchEntry.pushed = true;
        batchEntry.commit = (shaRes.stdout || "").trim();
      }

      console.log(`\n📡 [دفعة #${batchNum}] إشعار IndexNow (best-effort) ...`);
      const idxRes = runCmd(process.execPath, [path.join("scripts", "ping_indexnow.js")], {
        allowFail: true,
        capture: true
      });
      batchEntry.indexNowOk = idxRes.status === 0;
      report.lastIndexNowStatus = idxRes.status === 0 ? "OK" : `HTTP/ERR (${idxRes.status})`;
    }

    report.batches.push(batchEntry);
    report.updatedAt = new Date().toISOString();

    if (progress && progress.remainingMeals === 0 && progress.remainingGuides === 0) {
      report.stopReason = "COMPLETE";
      saveReport(report);
      console.log("\n🎉 اكتمل توليد صور جميع الوجبات والأدلة بنجاح!");
      break;
    }

    if (genRes.status === 2 || (progress && progress.stopReason === "QUOTA_OR_BILLING_LIMIT")) {
      report.stopReason = "QUOTA_OR_BILLING_LIMIT";
      saveReport(report);
      console.log("\n🛑 توقّف المشرف بهدوء بسبب بلوغ حد الرصيد/الحصة. جميع الصور المنجزة محفوظة ومرفوعة.");
      break;
    }

    if (!progress || (progress.batchSucceeded === 0 && progress.batchFailed > 0)) {
      report.stopReason = "ERROR_STOP";
      saveReport(report);
      console.error("\n❌ توقّف المشرف بسبب فشل الدفعة دون صور ناجحة.");
      process.exitCode = 1;
      break;
    }

    if (batchNum === opts.maxBatches) {
      report.stopReason = "MAX_BATCHES_REACHED";
    }
    saveReport(report);
  }

  report.finishedAt = new Date().toISOString();
  saveReport(report);
  console.log(`\n📄 تم حفظ التقرير في: ${REPORT_PATH}`);
  console.log(`FINAL_STOP_REASON=${report.stopReason}`);
}

try {
  main();
} catch (err) {
  console.error("❌ خطأ في مشرف الدفعات:", err.message || err);
  process.exit(1);
}
