#!/usr/bin/env node
"use strict";

/* ============================================================================
   مُتَوازِن · خط توليد ومعالجة الصور الذكي عبر Google AI Studio (Gemini API)
   ============================================================================
   الوظيفة:
   - توليد صور موحدة الهوية البصرية لوجبات وأدلة موقع motawazen.com عبر @google/genai
   - ضغطها وتحويلها تلقائياً إلى WebP بمقاسين: رئيسية (1200×675) ومصغّرة (480×270)
   - حفظها بأسماء متوافقة مع SEO داخل img/meals/ و img/guides/
   - تحديث سجل الوسائط config/media_manifest.json ومزامنة meals.json + functions/meals.sa.json

   الاستخدام:
     node scripts/generate_media.js --pilot --dry-run
     node scripts/generate_media.js --check-models
     node scripts/generate_media.js --pilot
     node scripts/generate_media.js --category saudi-traditional --limit 20 --missing-only
     node scripts/generate_media.js --meals sa_b_shakshouka,sa_l_kabsa_chicken --force
     node scripts/generate_media.js --guides saudi-diet-meal-plan
   ============================================================================ */

const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const SCRIPTS_DIR = __dirname;

// تحميل متغيرات البيئة من .env في جذر المستودع إن وُجد
const dotenvPath = path.join(SCRIPTS_DIR, "node_modules", "dotenv");
if (fs.existsSync(dotenvPath)) {
  require(dotenvPath).config({ path: path.join(ROOT, ".env") });
}

const MEALS_ROOT_PATH = path.join(ROOT, "meals.json");
const MEALS_FN_PATH = path.join(ROOT, "functions", "meals.sa.json");
const MANIFEST_PATH = path.join(ROOT, "config", "media_manifest.json");
const BRAND_STYLE_PATH = path.join(SCRIPTS_DIR, "brand_style.json");
const PILOT_PATH = path.join(SCRIPTS_DIR, "pilot_targets.json");
const { GUIDES } = require("./seo_guides_data");

const TODAY = new Date().toISOString().slice(0, 10);

const FORBIDDEN_ALT_PATTERNS = [
  /يعالج/,
  /يشفي/,
  /مضمون/,
  /ضمان النتيجة/,
  /يضمن/,
  /علاج نهائي/
];

function toSlug(id) {
  return String(id)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function isDiningOut(meal) {
  const tags = meal.tags || [];
  return tags.some((t) =>
    ["خارج_البيت", "مطاعم", "كافيهات", "بوفيه", "بقالة", "وجبات_سريعة", "مولات"].includes(t)
  );
}

function isSaudiTraditional(meal) {
  const tags = meal.tags || [];
  return tags.some((t) =>
    [
      "شعبي", "تراثي", "نجدي", "حجازي", "جنوبي", "شرقاوي", "قصيمي", "جازاني",
      "عسيري", "حائلي", "شمالي", "مديني", "أحسائي", "مكاوي", "طائفي", "نجراني",
      "الباحة", "الجوف", "قهوة_سعودية"
    ].includes(t)
  );
}

function matchesCategory(meal, cat) {
  if (!cat || cat === "all") return true;
  if (cat === "saudi-traditional") return isSaudiTraditional(meal);
  if (cat === "restaurants-cafes") return isDiningOut(meal);
  if (cat === "high-protein") {
    return (meal.tags || []).includes("عالي_البروتين") || (meal.macros && meal.macros.protein >= 28);
  }
  if (cat === "dinner-snacks") return meal.category === "dinner" || meal.category === "snack";
  return meal.category === cat;
}

function parseArgs(argv) {
  const opts = {
    pilot: false,
    priorityAll: false,
    meals: null,
    guides: null,
    category: null,
    limit: null,
    missingOnly: true,
    force: false,
    dryRun: false,
    checkModels: false,
    anchors: []
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--pilot") opts.pilot = true;
    else if (arg === "--priority-all") opts.priorityAll = true;
    else if (arg === "--dry-run") opts.dryRun = true;
    else if (arg === "--check-models") opts.checkModels = true;
    else if (arg === "--missing-only") opts.missingOnly = true;
    else if (arg === "--force") {
      opts.force = true;
      opts.missingOnly = false;
    } else if (arg === "--meals" && argv[i + 1]) {
      opts.meals = argv[++i].split(",").map((s) => s.trim()).filter(Boolean);
    } else if (arg === "--guides" && argv[i + 1]) {
      opts.guides = argv[++i].split(",").map((s) => s.trim()).filter(Boolean);
    } else if (arg === "--category" && argv[i + 1]) {
      opts.category = argv[++i].trim();
    } else if (arg === "--limit" && argv[i + 1]) {
      const n = Number(argv[++i]);
      if (Number.isFinite(n) && n > 0) opts.limit = Math.floor(n);
    } else if (arg === "--anchors" && argv[i + 1]) {
      opts.anchors = argv[++i].split(",").map((s) => s.trim()).filter(Boolean);
    } else if (arg.startsWith("--meals=")) {
      opts.meals = arg.slice(8).split(",").map((s) => s.trim()).filter(Boolean);
    } else if (arg.startsWith("--guides=")) {
      opts.guides = arg.slice(9).split(",").map((s) => s.trim()).filter(Boolean);
    } else if (arg.startsWith("--category=")) {
      opts.category = arg.slice(11).trim();
    } else if (arg.startsWith("--limit=")) {
      const n = Number(arg.slice(8));
      if (Number.isFinite(n) && n > 0) opts.limit = Math.floor(n);
    } else if (arg.startsWith("--anchors=")) {
      opts.anchors = arg.slice(10).split(",").map((s) => s.trim()).filter(Boolean);
    }
  }
  return opts;
}

function loadJson(filePath, fallback) {
  if (!fs.existsSync(filePath)) return fallback;
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

function saveJson(filePath, data) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2) + "\n", "utf8");
}

function flattenMealsWithSlugs(mealsJson) {
  const all = [];
  const slugSet = new Set();
  ["breakfast", "lunch", "dinner", "snack"].forEach((catKey) => {
    const arr = (mealsJson.meals && mealsJson.meals[catKey]) || [];
    arr.forEach((m) => {
      let slug = toSlug(m.id);
      if (slugSet.has(slug)) {
        slug = slug + "-" + catKey;
      }
      slugSet.add(slug);
      all.push(Object.assign({}, m, { category: catKey, slug }));
    });
  });
  return all;
}

function buildMealAlt(meal) {
  const name = String(meal.name || "").trim();
  const hasPortionWord = /بحصص موزونة|بحصة موزونة/.test(name);
  const alt = hasPortionWord
    ? `طبق ${name} للدايت (${meal.portion}) — ${meal.baseCalories} سعرة حرارية`
    : `طبق ${name} بحصة موزونة للدايت (${meal.portion}) — ${meal.baseCalories} سعرة حرارية`;
  for (const re of FORBIDDEN_ALT_PATTERNS) {
    if (re.test(alt)) {
      throw new Error(`النص البديل (alt) يحتوي على عبارة طبية محظورة: ${alt}`);
    }
  }
  return alt;
}

function buildGuideAlt(guide) {
  const alt = `${guide.title} — دليل متوازن لنزول الوزن`;
  for (const re of FORBIDDEN_ALT_PATTERNS) {
    if (re.test(alt)) {
      throw new Error(`النص البديل (alt) يحتوي على عبارة طبية محظورة: ${alt}`);
    }
  }
  return alt;
}

function buildMealPrompt(meal, style, sceneHint) {
  const angle = (style.angles && style.angles[meal.category]) || "45-degree editorial food photography angle";
  const dishDescription = sceneHint
    ? sceneHint
    : `An authentic, appetizing single measured healthy portion of: ${meal.name}. Ingredients and serving details: ${meal.description || ""}. Serving portion: ${meal.scaleWeightText || meal.portion || ""}.`;

  return [
    style.mealStylePrefix,
    `Camera angle: ${angle}.`,
    `Dish subject: ${dishDescription}`,
    style.negativeRules
  ].join(" ");
}

function buildGuidePrompt(guide, style, sceneHint) {
  const angle = (style.angles && style.angles.guide) || "45-degree wide editorial table composition";
  const subject = sceneHint
    ? sceneHint
    : `Editorial hero photograph illustrating the Arabic nutrition guide titled "${guide.title}". Show authentic balanced Saudi home-style healthy dishes and calm lifestyle accents.`;

  return [
    style.guideStylePrefix,
    `Camera angle: ${angle}.`,
    `Scene subject: ${subject}`,
    style.negativeRules
  ].join(" ");
}

function loadAnchorParts(anchorPaths) {
  const parts = [];
  const mimeMap = {
    ".webp": "image/webp",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".png": "image/png"
  };

  for (const rel of anchorPaths) {
    const abs = path.isAbsolute(rel) ? rel : path.join(ROOT, rel);
    if (!fs.existsSync(abs)) {
      console.warn(`⚠️ صورة مرجعية غير موجودة وسيتم تخطيها: ${rel}`);
      continue;
    }
    const ext = path.extname(abs).toLowerCase();
    const mimeType = mimeMap[ext] || "image/webp";
    const data = fs.readFileSync(abs).toString("base64");
    parts.push({ inlineData: { mimeType, data } });
  }
  return parts;
}

function createGenAIClient(apiKey) {
  const { GoogleGenAI } = require(path.join(SCRIPTS_DIR, "node_modules", "@google", "genai"));
  const modeEnv = String(process.env.GEMINI_USE_VERTEXAI || "false").trim().toLowerCase();
  const useVertex = modeEnv === "true";
  console.log(
    useVertex
      ? "🔑 وضع الاتصال: Vertex AI Express Mode"
      : "🔑 وضع الاتصال: Google AI Studio"
  );
  return new GoogleGenAI(useVertex ? { vertexai: true, apiKey } : { apiKey });
}

function getModelCandidates() {
  const primary = (process.env.GEMINI_IMAGE_MODEL || "gemini-nano-banana-3").trim();
  const fallbacks = (
    process.env.GEMINI_IMAGE_FALLBACK_MODELS ||
    "gemini-2.5-flash-image,gemini-nano-banana-2.1,gemini-3-pro-image,gemini-3.1-flash-lite-image,gemini-2.5-flash-image-preview,gemini-2.0-flash-exp-image-generation"
  )
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return Array.from(new Set([primary, ...fallbacks]));
}

function getDelayMs() {
  if (process.env.GEMINI_DELAY_MS) {
    const n = Number(process.env.GEMINI_DELAY_MS);
    if (Number.isFinite(n) && n >= 0) return n;
  }
  const tier = String(process.env.GEMINI_API_TIER || "free").toLowerCase();
  return tier === "paid" ? 1200 : 4000;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function extractImageBufferFromResponse(response) {
  const candidates = response && response.candidates ? response.candidates : [];
  for (const cand of candidates) {
    const parts = (cand && cand.content && cand.content.parts) || [];
    for (const part of parts) {
      if (part && part.inlineData && part.inlineData.data) {
        return {
          buffer: Buffer.from(part.inlineData.data, "base64"),
          mimeType: part.inlineData.mimeType || "image/png"
        };
      }
    }
  }
  return null;
}

function isModelNotFoundOrUnsupported(err) {
  const msg = String((err && err.message) || err || "");
  const status = err && (err.status || err.statusCode);
  return (
    status === 404 ||
    /NOT_FOUND|not found|does not exist|not supported|model is not available|publisher model|unknown model/i.test(msg) ||
    (status === 400 && /INVALID_ARGUMENT/i.test(msg) && /model/i.test(msg))
  );
}

function isQuotaOrBillingExhausted(err) {
  const msg = String((err && err.message) || err || "");
  const status = err && (err.status || err.statusCode);
  return (
    status === 402 ||
    /PAYMENT_REQUIRED|exceeded your current quota|check your plan and billing|billing.*disabled|billing.*limit|insufficient.*balance|spending.*limit|budget.*exceeded|limit:\s*0|credit balance/i.test(
      msg
    )
  );
}

function isRetryableError(err) {
  if (isQuotaOrBillingExhausted(err)) return false;
  const msg = String((err && err.message) || err || "");
  const status = err && (err.status || err.statusCode);
  return (
    status === 429 ||
    status === 500 ||
    status === 502 ||
    status === 503 ||
    /RESOURCE_EXHAUSTED|RATE_LIMIT|UNAVAILABLE|overloaded|ETIMEDOUT|ECONNRESET/i.test(msg)
  );
}

function isModalityOnlyError(err) {
  const msg = String((err && err.message) || err || "");
  return /modality|modalities|INVALID_ARGUMENT/i.test(msg) && /TEXT|IMAGE/i.test(msg);
}

async function generateImageBuffer({ ai, prompt, aspectRatio, anchorParts, maxRetries }) {
  const candidates = getModelCandidates();
  const contents =
    anchorParts.length > 0
      ? [
          {
            role: "user",
            parts: [
              ...anchorParts,
              {
                text:
                  "Use the attached reference images strictly as a photography style guide (same natural daylight, warm cream linen and travertine stone surface, deep forest-green napkin accent, brushed brass spoon, shallow depth of field). DO NOT copy the food from the reference images. Generate a brand new photograph of ONLY this subject: " +
                  prompt
              }
            ]
          }
        ]
      : prompt;

  let lastErr = null;
  let sawHardQuota = false;
  for (const model of candidates) {
    let modalities = ["IMAGE"];
    let attempt = 0;

    while (attempt <= maxRetries) {
      try {
        const response = await ai.models.generateContent({
          model,
          contents,
          config: {
            responseModalities: modalities,
            imageConfig: { aspectRatio: aspectRatio || "16:9" }
          }
        });

        const extracted = extractImageBufferFromResponse(response);
        if (extracted && extracted.buffer.length > 0) {
          return { buffer: extracted.buffer, model };
        }
        throw new Error(`لم يُرجع النموذج ${model} بيانات صورة داخل الاستجابة.`);
      } catch (err) {
        lastErr = err;
        if (isQuotaOrBillingExhausted(err)) {
          sawHardQuota = true;
          err._hardQuota = true;
          console.warn(`  🛑 تم بلوغ حد الرصيد/الحصة على النموذج ${model}.`);
          throw err;
        }
        if (modalities.length === 1 && isModalityOnlyError(err)) {
          modalities = ["TEXT", "IMAGE"];
          console.log(`  ↻ النموذج ${model} يطلب ["TEXT", "IMAGE"] — إعادة المحاولة...`);
          continue;
        }
        if (isModelNotFoundOrUnsupported(err)) {
          console.warn(`  ↷ النموذج ${model} غير متاح على حسابك، تجربة النموذج الاحتياطي التالي...`);
          break;
        }
        if (isRetryableError(err) && attempt < maxRetries) {
          const waitMs = [5000, 15000, 30000][Math.min(attempt, 2)];
          console.warn(`  ⏳ خطأ مؤقت (${err.message || err}) — انتظار ${waitMs / 1000}ث قبل إعادة المحاولة...`);
          await sleep(waitMs);
          attempt++;
          continue;
        }
        if (attempt >= maxRetries) {
          console.warn(`  ↷ استُنفدت محاولات النموذج ${model}، تجربة التالي إن وجد...`);
          break;
        }
        throw err;
      }
    }
  }
  if (lastErr && sawHardQuota) lastErr._hardQuota = true;
  throw lastErr || new Error("فشل توليد الصورة من جميع النماذج المرشحة.");
}

async function processAndSaveWebp({ sharp, buffer, mainPath, thumbPath, style }) {
  fs.mkdirSync(path.dirname(mainPath), { recursive: true });
  const mainDim = (style.dimensions && style.dimensions.main) || { width: 1200, height: 675, quality: 82 };
  const thumbDim = (style.dimensions && style.dimensions.thumb) || { width: 480, height: 270, quality: 78 };

  await sharp(buffer)
    .rotate()
    .resize(mainDim.width, mainDim.height, { fit: "cover", position: "attention" })
    .webp({ quality: mainDim.quality, effort: 5 })
    .toFile(mainPath);

  await sharp(buffer)
    .rotate()
    .resize(thumbDim.width, thumbDim.height, { fit: "cover", position: "attention" })
    .webp({ quality: thumbDim.quality, effort: 5 })
    .toFile(thumbPath);

  return {
    bytesMain: fs.statSync(mainPath).size,
    bytesThumb: fs.statSync(thumbPath).size,
    width: mainDim.width,
    height: mainDim.height,
    thumbWidth: thumbDim.width,
    thumbHeight: thumbDim.height
  };
}

function syncMealImageFields(mealId, relMain, altText) {
  const files = [MEALS_ROOT_PATH, MEALS_FN_PATH];
  for (const fp of files) {
    if (!fs.existsSync(fp)) continue;
    const data = loadJson(fp, null);
    if (!data || !data.meals) continue;
    let updated = false;
    ["breakfast", "lunch", "dinner", "snack"].forEach((catKey) => {
      const arr = data.meals[catKey] || [];
      for (const m of arr) {
        if (m.id === mealId) {
          m.image = relMain;
          m.imageAlt = altText;
          updated = true;
        }
      }
    });
    if (updated) {
      fs.writeFileSync(fp, JSON.stringify(data, null, 2) + "\n", "utf8");
    }
  }
}

function computeOverallProgress(allMeals) {
  let completedMeals = 0;
  for (const m of allMeals) {
    const mainP = path.join(ROOT, "img", "meals", `${m.slug}.webp`);
    const smP = path.join(ROOT, "img", "meals", `${m.slug}-sm.webp`);
    if (fs.existsSync(mainP) && fs.existsSync(smP)) completedMeals++;
  }
  let completedGuides = 0;
  for (const g of GUIDES) {
    const mainP = path.join(ROOT, "img", "guides", `${g.slug}.webp`);
    const smP = path.join(ROOT, "img", "guides", `${g.slug}-sm.webp`);
    if (fs.existsSync(mainP) && fs.existsSync(smP)) completedGuides++;
  }
  return {
    completedMeals,
    totalMeals: allMeals.length,
    remainingMeals: allMeals.length - completedMeals,
    completedGuides,
    totalGuides: GUIDES.length,
    remainingGuides: GUIDES.length - completedGuides
  };
}

function resolveTargets(opts, allMeals) {
  const mealTargets = [];
  const guideTargets = [];
  const mealsById = new Map(allMeals.map((m) => [m.id, m]));
  const guidesBySlug = new Map(GUIDES.map((g) => [g.slug, g]));
  const pilot = loadJson(PILOT_PATH, { meals: [], guides: [] });
  const mealHints = new Map((pilot.meals || []).map((pm) => [pm.id, pm.sceneHint || ""]));
  const guideHints = new Map((pilot.guides || []).map((pg) => [pg.slug, pg.sceneHint || ""]));

  if (opts.priorityAll) {
    for (const g of GUIDES) {
      if (!guideTargets.some((t) => t.item.slug === g.slug)) {
        guideTargets.push({ kind: "guide", item: g, sceneHint: guideHints.get(g.slug) || "" });
      }
    }
    const pushMealIfNew = (m) => {
      if (!mealTargets.some((t) => t.item.id === m.id)) {
        mealTargets.push({ kind: "meal", item: m, sceneHint: mealHints.get(m.id) || "" });
      }
    };
    const priorityGroups = [
      (m) => isSaudiTraditional(m),
      (m) => isDiningOut(m),
      (m) => (m.tags || []).includes("عالي_البروتين") || (m.macros && m.macros.protein >= 28),
      (m) => m.category === "lunch",
      (m) => m.category === "breakfast",
      (m) => m.category === "dinner",
      (m) => m.category === "snack"
    ];
    for (const pred of priorityGroups) {
      for (const m of allMeals) {
        if (pred(m)) pushMealIfNew(m);
      }
    }
  }

  if (opts.pilot) {
    for (const pm of pilot.meals || []) {
      const meal = mealsById.get(pm.id);
      if (!meal) {
        console.warn(`⚠️ وجبة الدفعة التجريبية غير موجودة في meals.json: ${pm.id}`);
        continue;
      }
      if (!mealTargets.some((t) => t.item.id === meal.id)) {
        mealTargets.push({ kind: "meal", item: meal, sceneHint: pm.sceneHint || "" });
      }
    }
    for (const pg of pilot.guides || []) {
      const guide = guidesBySlug.get(pg.slug);
      if (!guide) {
        console.warn(`⚠️ دليل الدفعة التجريبية غير موجود في seo_guides_data.js: ${pg.slug}`);
        continue;
      }
      if (!guideTargets.some((t) => t.item.slug === guide.slug)) {
        guideTargets.push({ kind: "guide", item: guide, sceneHint: pg.sceneHint || "" });
      }
    }
  }

  if (opts.meals) {
    for (const id of opts.meals) {
      const meal = mealsById.get(id);
      if (!meal) {
        console.warn(`⚠️ وجبة غير موجودة: ${id}`);
        continue;
      }
      if (!mealTargets.some((t) => t.item.id === meal.id)) {
        mealTargets.push({ kind: "meal", item: meal, sceneHint: mealHints.get(meal.id) || "" });
      }
    }
  }

  if (opts.category) {
    for (const meal of allMeals) {
      if (matchesCategory(meal, opts.category)) {
        if (!mealTargets.some((t) => t.item.id === meal.id)) {
          mealTargets.push({ kind: "meal", item: meal, sceneHint: mealHints.get(meal.id) || "" });
        }
      }
    }
  }

  if (opts.guides) {
    for (const slug of opts.guides) {
      const guide = guidesBySlug.get(slug);
      if (!guide) {
        console.warn(`⚠️ دليل غير موجود: ${slug}`);
        continue;
      }
      if (!guideTargets.some((t) => t.item.slug === guide.slug)) {
        guideTargets.push({ kind: "guide", item: guide, sceneHint: guideHints.get(guide.slug) || "" });
      }
    }
  }

  let combined = opts.priorityAll ? [...guideTargets, ...mealTargets] : [...mealTargets, ...guideTargets];

  if (opts.missingOnly) {
    combined = combined.filter((t) => {
      const subdir = t.kind === "meal" ? "meals" : "guides";
      const mainPath = path.join(ROOT, "img", subdir, `${t.item.slug}.webp`);
      const thumbPath = path.join(ROOT, "img", subdir, `${t.item.slug}-sm.webp`);
      return !(fs.existsSync(mainPath) && fs.existsSync(thumbPath));
    });
  }

  if (opts.limit && combined.length > opts.limit) {
    combined = combined.slice(0, opts.limit);
  }

  return combined;
}

async function runCheckModels() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    console.error("❌ لم يُعثر على GEMINI_API_KEY في ملف .env. أضفه أولاً ثم أعد تشغيل --check-models.");
    process.exit(1);
  }
  const ai = createGenAIClient(apiKey);
  console.log("🔍 جارٍ فحص النماذج المتاحة لمفتاحك...");
  try {
    const pager = await ai.models.list();
    const imageModels = [];
    const textModels = [];

    for await (const model of pager) {
      const name = model.name || "";
      if (/image|banana|imagen/i.test(name)) {
        imageModels.push(name);
      } else if (/gemini/i.test(name)) {
        textModels.push(name);
      }
    }

    console.log("\n📸 نماذج الصور المتاحة على حسابك:");
    if (imageModels.length) {
      imageModels.forEach((m) => console.log("  -", m));
    } else {
      console.log("  (لم تظهر نماذج بأسماء image/banana/imagen صريحة في القائمة؛ سيتم تجربة القائمة الاحتياطية.)");
    }

    console.log("\n✍️ أبرز نماذج Gemini النصية المتاحة:");
    textModels.slice(0, 15).forEach((m) => console.log("  -", m));
    console.log(`\nالإجمالي: ${imageModels.length} نموذج صور / ${textModels.length} نموذج Gemini.`);
  } catch (err) {
    console.warn(`⚠️ تعذّر استعراض قائمة النماذج تلقائياً (${err.message || err}).`);
    console.log("📋 قائمة النماذج المرشّحة التي سيجرّبها السكربت بالترتيب:");
    getModelCandidates().forEach((m, i) => console.log(`  ${i + 1}. ${m}`));
  }
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));

  if (opts.checkModels) {
    await runCheckModels();
    return;
  }

  if (!opts.pilot && !opts.priorityAll && !opts.meals && !opts.guides && !opts.category) {
    console.log(
      "الاستخدام:\n" +
        "  node scripts/generate_media.js --pilot --dry-run\n" +
        "  node scripts/generate_media.js --priority-all --limit 35\n" +
        "  node scripts/generate_media.js --check-models\n" +
        "  node scripts/generate_media.js --pilot\n" +
        "  node scripts/generate_media.js --category saudi-traditional --limit 20 --missing-only\n" +
        "  node scripts/generate_media.js --meals id1,id2 [--force]\n" +
        "  node scripts/generate_media.js --guides slug1 [--force]"
    );
    return;
  }

  const style = loadJson(BRAND_STYLE_PATH, null);
  if (!style) {
    throw new Error("تعذر قراءة ملف الهوية البصرية: scripts/brand_style.json");
  }

  const mealsJson = loadJson(MEALS_ROOT_PATH, null);
  if (!mealsJson || !mealsJson.meals) {
    throw new Error("تعذر قراءة ملف meals.json");
  }

  const allMeals = flattenMealsWithSlugs(mealsJson);
  const targets = resolveTargets(opts, allMeals);
  const manifest = loadJson(MANIFEST_PATH, { version: 1, updatedAt: TODAY, meals: {}, guides: {} });
  if (!manifest.meals) manifest.meals = {};
  if (!manifest.guides) manifest.guides = {};

  console.log(
    `📦 [Media Pipeline] عدد العناصر المحددة: ${targets.length} | الوضع: ${opts.dryRun ? "معاينة بدون استدعاء API (--dry-run)" : "توليد فعلي عبر Gemini API"}`
  );

  if (targets.length === 0) {
    const progress = computeOverallProgress(allMeals);
    const stopReason =
      progress.remainingMeals === 0 && progress.remainingGuides === 0 ? "COMPLETE" : "BATCH_LIMIT";
    console.log("✅ لا توجد عناصر مطلوبة للتوليد (جميع الصور موجودة مسبقاً). استخدم --force لإعادة التوليد.");
    console.log(`STOP_REASON=${stopReason}`);
    console.log(
      `PROGRESS_JSON=${JSON.stringify({
        ...progress,
        batchSucceeded: 0,
        batchFailed: 0,
        stopReason
      })}`
    );
    return;
  }

  const anchorPaths = Array.from(
    new Set([...(Array.isArray(style.styleAnchors) ? style.styleAnchors : []), ...opts.anchors])
  );

  if (opts.dryRun) {
    console.log(`🎨 النموذج الأساسي: ${getModelCandidates()[0]}`);
    console.log(`🔄 النماذج الاحتياطية: ${getModelCandidates().slice(1).join(", ") || "لا يوجد"}`);
    console.log(`⏱️ المهلة بين الطلبات: ${getDelayMs()}ms | طبقة الحساب: ${process.env.GEMINI_API_TIER || "free"}`);
    console.log(`🖼️ الصور المرجعية (Style Anchors): ${anchorPaths.length ? anchorPaths.join(", ") : "غير مضافة بعد (سيتم اعتمادها بعد الدفعة التجريبية)"}`);
    console.log("");

    targets.forEach((t, idx) => {
      const isMeal = t.kind === "meal";
      const subdir = isMeal ? "meals" : "guides";
      const slug = t.item.slug;
      const alt = isMeal ? buildMealAlt(t.item) : buildGuideAlt(t.item);
      const prompt = isMeal
        ? buildMealPrompt(t.item, style, t.sceneHint)
        : buildGuidePrompt(t.item, style, t.sceneHint);

      console.log(`[${idx + 1}/${targets.length}] ${isMeal ? "وجبة" : "دليل"}: ${isMeal ? t.item.id : slug}`);
      console.log(`  - الاسم: ${isMeal ? t.item.name : t.item.title}`);
      console.log(`  - المسار الرئيسي: img/${subdir}/${slug}.webp (1200×675)`);
      console.log(`  - المسار المصغّر: img/${subdir}/${slug}-sm.webp (480×270)`);
      console.log(`  - alt: ${alt}`);
      console.log(`  - prompt: ${prompt}`);
      console.log("");
    });
    console.log("✅ انتهت المعاينة (--dry-run) بنجاح بدون استهلاك رصيد API.");
    return;
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    console.error("❌ لم يُعثر على GEMINI_API_KEY في ملف .env المحلي. انسخ .env.example إلى .env وأضف مفتاحك أولاً.");
    process.exit(1);
  }

  const ai = createGenAIClient(apiKey);
  const sharp = require(path.join(SCRIPTS_DIR, "node_modules", "sharp"));
  const anchorParts = loadAnchorParts(anchorPaths);
  const delayMs = getDelayMs();
  const maxRetries = Math.max(0, Number(process.env.GEMINI_MAX_RETRIES || 3));

  let succeeded = 0;
  const failed = [];
  let consecutiveQuotaErrors = 0;
  let hitQuotaLimit = false;

  for (let i = 0; i < targets.length; i++) {
    const t = targets[i];
    const isMeal = t.kind === "meal";
    const subdir = isMeal ? "meals" : "guides";
    const slug = t.item.slug;
    const label = isMeal ? t.item.name : t.item.title;
    const mainRel = `/img/${subdir}/${slug}.webp`;
    const thumbRel = `/img/${subdir}/${slug}-sm.webp`;
    const mainPath = path.join(ROOT, "img", subdir, `${slug}.webp`);
    const thumbPath = path.join(ROOT, "img", subdir, `${slug}-sm.webp`);

    console.log(`\n[${i + 1}/${targets.length}] 🎨 توليد صورة ${isMeal ? "الوجبة" : "الدليل"}: ${label} (${slug})`);

    try {
      const alt = isMeal ? buildMealAlt(t.item) : buildGuideAlt(t.item);
      const prompt = isMeal
        ? buildMealPrompt(t.item, style, t.sceneHint)
        : buildGuidePrompt(t.item, style, t.sceneHint);

      const { buffer, model } = await generateImageBuffer({
        ai,
        prompt,
        aspectRatio: style.aspectRatio || "16:9",
        anchorParts,
        maxRetries
      });

      const stats = await processAndSaveWebp({ sharp, buffer, mainPath, thumbPath, style });

      const sectionKey = isMeal ? "meals" : "guides";
      const existing = manifest[sectionKey][slug] || {};
      manifest[sectionKey][slug] = {
        id: isMeal ? t.item.id : slug,
        slug,
        image: mainRel,
        imageSm: thumbRel,
        width: stats.width,
        height: stats.height,
        thumbWidth: stats.thumbWidth,
        thumbHeight: stats.thumbHeight,
        alt,
        model,
        publishedAt: existing.publishedAt || TODAY,
        updatedAt: TODAY,
        bytesMain: stats.bytesMain,
        bytesThumb: stats.bytesThumb
      };
      manifest.updatedAt = TODAY;
      saveJson(MANIFEST_PATH, manifest);

      if (isMeal) {
        syncMealImageFields(t.item.id, mainRel, alt);
      }

      console.log(
        `  ✅ تم الحفظ (${model}): ${(stats.bytesMain / 1024).toFixed(1)} KB (رئيسية) | ${(stats.bytesThumb / 1024).toFixed(1)} KB (مصغّرة)`
      );
      succeeded++;
      consecutiveQuotaErrors = 0;
    } catch (err) {
      const errMsg = String((err && err.message) || err);
      console.error(`  ❌ فشل توليد ${slug}:`, errMsg);
      failed.push({ slug, label, error: errMsg });

      const isHardQuota = Boolean(err && err._hardQuota) || isQuotaOrBillingExhausted(err);
      const isRateOrExhausted =
        isHardQuota ||
        (err && (err.status === 429 || err.statusCode === 429)) ||
        /RESOURCE_EXHAUSTED|RATE_LIMIT|QUOTA/i.test(errMsg);

      if (isHardQuota) {
        hitQuotaLimit = true;
        console.warn("\n🛑 تم إيقاف الدفعة بهدوء بسبب بلوغ حد الرصيد/الفوترة (Quota/Billing Limit).");
        break;
      }
      if (isRateOrExhausted) {
        consecutiveQuotaErrors++;
        if (consecutiveQuotaErrors >= 3) {
          hitQuotaLimit = true;
          console.warn("\n🛑 تم إيقاف الدفعة بهدوء بعد 3 أخطاء حصة/معدل متتالية (RESOURCE_EXHAUSTED/429).");
          break;
        }
      } else {
        consecutiveQuotaErrors = 0;
      }
    }

    if (i < targets.length - 1 && delayMs > 0) {
      await sleep(delayMs);
    }
  }

  const progress = computeOverallProgress(allMeals);
  let stopReason = "BATCH_LIMIT";
  if (hitQuotaLimit) stopReason = "QUOTA_OR_BILLING_LIMIT";
  else if (progress.remainingMeals === 0 && progress.remainingGuides === 0) stopReason = "COMPLETE";
  else if (succeeded === 0 && failed.length > 0) stopReason = "ERROR";

  console.log(`\n📊 الملخص: نجح ${succeeded}/${targets.length} | فشل ${failed.length}`);
  console.log(
    `📈 الإجمالي التراكمي: ${progress.completedMeals}/${progress.totalMeals} وجبة (متبقٍ ${progress.remainingMeals}) | ${progress.completedGuides}/${progress.totalGuides} دليل (متبقٍ ${progress.remainingGuides})`
  );
  console.log(`STOP_REASON=${stopReason}`);
  console.log(
    `PROGRESS_JSON=${JSON.stringify({
      ...progress,
      batchSucceeded: succeeded,
      batchFailed: failed.length,
      stopReason
    })}`
  );
  if (failed.length) {
    failed.forEach((f) => console.error(`  - ${f.slug}: ${f.error}`));
  }
  if (stopReason === "QUOTA_OR_BILLING_LIMIT") {
    process.exitCode = 2;
  } else if (stopReason === "ERROR") {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error("❌ خطأ غير متوقع في خط توليد الصور:", err);
  process.exit(1);
});
