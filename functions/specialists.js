"use strict";

/* ============================================================
   متوازي · منطق الأخصائيين والأسئلة القصيرة — وحدةٌ نقيّة
   ============================================================
   مفصولة عن Firebase لتُختبر مباشرةً عبر `node functions/test.js`.
   تتحكّم في:
     ١. توفر الأخصائي والحد الأقصى للحالات
     ٢. التوزيع التلقائي (يستبعد المكتمل وغير المتاح و is_demo دائماً)
     ٣. التحقق من الأسئلة القصيرة الخمسة
     ٤. علامات الخطر، الاعتذار عن زيادة الوزن/التضخيم، والفرز الصادق
   ============================================================ */

const DEMO_SPECIALISTS = Object.freeze([
  Object.freeze({
    id: "demo_male",
    slug: "khaled-almansour",
    name: "أ. خالد المنصور",
    gender: "male",
    title: "أخصائي تغذية علاجية وتنظيم وزن",
    avatarUrl: "/assets/specialist-male.jpg",
    yearsExp: 7,
    specialties: ["نزول الوزن المتدرج", "مقاومة الإنسولين والسكري", "تغذية نمط الحياة والدوام"],
    bio: "متخصص في تصميم خطط نزول الوزن الواقعية من أكل البيت والمطاعم اليومية دون حرمان، مع مراعاة قراءات السكر والضغط وكسر ثبات الوزن.",
    rating: null,
    ratingCount: 0,
    welcomeMessage: "حياك الله! معك خالد المنصور. هدفنا نبني لك خطة نزول وزن واقعية من أكل بيتك ويومك المعتاد بدون تعقيد. خلّنا نمر على تقييم سريع جداً عشان نحدد المسار الآمن والأنسب لجسمك.",
    isAvailable: true,
    maxActiveCases: 20,
    activeCasesCount: 0,
    is_demo: false,
    hidden: false,
    sortOrder: 901
  }),
  Object.freeze({
    id: "demo_female",
    slug: "noura-alotaibi",
    name: "أ. نورة العتيبي",
    gender: "female",
    title: "أخصائية تغذية علاجية وصحة المرأة",
    avatarUrl: "/assets/specialist-female.jpg",
    yearsExp: 6,
    specialties: ["نزول الوزن للنساء", "الغدة الدرقية وتكيس المبايض", "التغذية أثناء الحمل والرضاعة"],
    bio: "متخصصة في تغذية المرأة وتوازن الهرمونات ونزول الوزن الآمن لحالات خمول الغدة الدرقية وتكيس المبايض وما بعد الولادة.",
    rating: null,
    ratingCount: 0,
    welcomeMessage: "أهلاً وسهلاً بكِ! معكِ نورة العتيبي. يسعدني أرافقكِ بخطة تغذية مرنة ومريحة تراعي طبيعة جسمكِ ويومكِ. خلّينا نبدأ بتقييم سريع ولطيف عشان نختار لكِ المسار الأنسب.",
    isAvailable: true,
    maxActiveCases: 20,
    activeCasesCount: 0,
    is_demo: false,
    hidden: false,
    sortOrder: 902
  })
]);

function isSpecialistFull(s) {
  if (!s || typeof s !== "object") return false;
  const max = Number(s.maxActiveCases);
  const active = Number(s.activeCasesCount || 0);
  if (!Number.isFinite(max) || max <= 0) return false;
  return active >= max;
}

function isSpecialistAccepting(s) {
  if (!s || typeof s !== "object") return false;
  if (s.hidden === true) return false;
  if (s.isAvailable !== true) return false;
  if (isSpecialistFull(s)) return false;
  return true;
}

function specialistStatus(s) {
  if (!s || s.hidden === true) return "hidden";
  if (s.isAvailable !== true) return "unavailable";
  if (isSpecialistFull(s)) return "full";
  return "available";
}

function toSpecialistSnapshot(s) {
  if (!s || !s.id) return null;
  return {
    id: String(s.id),
    slug: s.slug ? String(s.slug) : String(s.id),
    name: String(s.name || ""),
    gender: s.gender === "female" ? "female" : "male",
    title: String(s.title || ""),
    avatarUrl: String(s.avatarUrl || ""),
    yearsExp: Number.isFinite(Number(s.yearsExp)) ? Number(s.yearsExp) : null,
    is_demo: s.is_demo === true,
    welcomeMessage: String(s.welcomeMessage || "")
  };
}

function toPublicSpecialist(s) {
  if (!s || !s.id) return null;
  const isDemo = s.is_demo === true;
  return {
    id: String(s.id),
    name: String(s.name || ""),
    gender: s.gender === "female" ? "female" : "male",
    title: String(s.title || ""),
    avatarUrl: String(s.avatarUrl || ""),
    yearsExp: Number.isFinite(Number(s.yearsExp)) ? Number(s.yearsExp) : 0,
    specialties: Array.isArray(s.specialties) ? s.specialties.slice(0, 6).map(String) : [],
    bio: String(s.bio || ""),
    /* لا تقييمات وهمية للعيّنات التجريبية */
    rating: (!isDemo && Number.isFinite(Number(s.rating))) ? Number(s.rating) : null,
    ratingCount: (!isDemo && Number.isFinite(Number(s.ratingCount))) ? Number(s.ratingCount) : 0,
    welcomeMessage: String(s.welcomeMessage || ""),
    isAvailable: s.isAvailable === true,
    maxActiveCases: Number.isFinite(Number(s.maxActiveCases)) ? Number(s.maxActiveCases) : 0,
    activeCasesCount: Number.isFinite(Number(s.activeCasesCount)) ? Number(s.activeCasesCount) : 0,
    status: specialistStatus(s),
    accepting: isSpecialistAccepting(s),
    is_demo: isDemo,
    hidden: s.hidden === true,
    sortOrder: Number.isFinite(Number(s.sortOrder)) ? Number(s.sortOrder) : 100
  };
}

/* التوزيع التلقائي:
   - يستبعد دائماً المخفيين، غير المتاحين، المكتملين، والعيّنات التجريبية is_demo!
   - يختار الأقل نسبة إشغال (activeCasesCount / maxActiveCases) ثم sortOrder. */
function pickAutoSpecialist(list, opts) {
  const options = opts && typeof opts === "object" ? opts : {};
  const allowDemo = options.allowDemo === true;
  const preferredGender = options.preferredGender || null;

  const candidates = (Array.isArray(list) ? list : [])
    .filter((s) => isSpecialistAccepting(s))
    .filter((s) => allowDemo || s.is_demo !== true);

  if (!candidates.length) return null;

  const score = (s) => {
    const max = Number(s.maxActiveCases);
    const active = Number(s.activeCasesCount || 0);
    const loadRatio = (Number.isFinite(max) && max > 0) ? (active / max) : 0;
    const genderPenalty = (preferredGender && s.gender && s.gender !== preferredGender) ? 0.5 : 0;
    return loadRatio + genderPenalty;
  };

  candidates.sort((a, b) => {
    const diff = score(a) - score(b);
    if (Math.abs(diff) > 1e-9) return diff;
    return (Number(a.sortOrder || 100) - Number(b.sortOrder || 100));
  });

  return candidates[0];
}

function numVal(v) {
  const n = typeof v === "string" ? Number(v.trim()) : v;
  return typeof n === "number" && isFinite(n) ? n : NaN;
}

function round1(n) { return Math.round(n * 10) / 10; }

function bmiOf(weightKg, heightCm) {
  const m = heightCm / 100;
  return round1(weightKg / (m * m));
}

const QUICK_GOALS = ["lose", "maintain", "gain"];

/* التحقق من الأسئلة القصيرة الخمسة:
   1) الهدف (نزول / محافظة / زيادة وزن وتضخيم)
   2) الوزن والطول والعمر (+ الجنس لسؤال الحمل والرضاعة)
   3) الحالات الصحية: سكري، ضغط، غدة، تكيس (+ علامات خطر طبية)
   4) إبر التخسيس والأدوية الثابتة
   5) الحمل والرضاعة (للنساء فقط) */
function validateQuickAnswers(raw, cfg) {
  const r = raw && typeof raw === "object" ? raw : {};
  const L = (cfg && cfg.limits) || { age: [13, 100], heightCm: [120, 230], weightKg: [30, 300], textMax: 300 };
  const minAge = (cfg && Number.isInteger(cfg.minAge)) ? cfg.minAge : 18;
  const errors = [];
  const q = {};

  q.goal = QUICK_GOALS.indexOf(r.goal) >= 0 ? r.goal : null;
  if (!q.goal) errors.push("goal");

  /* طالب زيادة الوزن أو التضخيم يُعتذر منه فوراً قبل أي دفع */
  if (q.goal === "gain") {
    return {
      ok: true,
      blocked: true,
      outcome: "apology_gain",
      errors: [],
      quickAnswers: { goal: "gain" },
      bmi: null,
      reasons: ["goal_gain"]
    };
  }

  q.sex = (r.sex === "male" || r.sex === "female") ? r.sex : null;
  if (!q.sex) errors.push("sex");

  q.age = numVal(r.age);
  if (!Number.isInteger(q.age) || q.age < 1 || q.age > L.age[1]) errors.push("age");
  else if (q.age < minAge) errors.push("age_not_eligible");

  q.heightCm = round1(numVal(r.heightCm));
  if (!(q.heightCm >= L.heightCm[0] && q.heightCm <= L.heightCm[1])) errors.push("heightCm");

  q.weightKg = round1(numVal(r.weightKg));
  if (!(q.weightKg >= L.weightKg[0] && q.weightKg <= L.weightKg[1])) errors.push("weightKg");

  const c = r.conditions && typeof r.conditions === "object" ? r.conditions : {};
  q.conditions = {
    diabetes: c.diabetes === true,
    hypertension: c.hypertension === true,
    thyroid: c.thyroid === true,
    pcos: q.sex === "female" ? (c.pcos === true) : false
  };

  /* علامات خطر طبية صريحة إن اختارها العميل */
  const rf = r.redFlags && typeof r.redFlags === "object" ? r.redFlags : {};
  q.redFlags = {
    chestPainOrHeart: rf.chestPainOrHeart === true,
    faintingOrSevereSymptoms: rf.faintingOrSevereSymptoms === true,
    uncontrolledDisease: rf.uncontrolledDisease === true,
    eatingDisorderSevere: rf.eatingDisorderSevere === true,
    recentSurgery: rf.recentSurgery === true
  };

  const meds = r.meds && typeof r.meds === "object" ? r.meds : {};
  const medsText = typeof meds.text === "string"
    ? meds.text.replace(/[\u0000-\u001F\u007F]/g, "").trim().slice(0, L.textMax)
    : "";
  q.meds = {
    glp1: meds.glp1 === true,
    regularMeds: meds.regularMeds === true,
    text: medsText
  };

  q.pregnancyOrNursing = q.sex === "female" ? (r.pregnancyOrNursing === true) : false;

  if (errors.indexOf("age_not_eligible") >= 0) {
    return {
      ok: false,
      blocked: true,
      outcome: "age_not_eligible",
      errors: errors,
      quickAnswers: q,
      bmi: null,
      reasons: ["age_not_eligible"]
    };
  }

  if (errors.length) {
    return { ok: false, blocked: false, outcome: "invalid", errors: errors, quickAnswers: q, bmi: null, reasons: [] };
  }

  const bmi = bmiOf(q.weightKg, q.heightCm);
  const bmiCfg = (cfg && cfg.bmi) || { reviewBelow: 18.5, reviewAtOrAbove: 40 };

  const redReasons = [];
  if (q.redFlags.chestPainOrHeart) redReasons.push("chest_pain_or_heart");
  if (q.redFlags.faintingOrSevereSymptoms) redReasons.push("severe_symptoms");
  if (q.redFlags.uncontrolledDisease) redReasons.push("uncontrolled_disease");
  if (q.redFlags.eatingDisorderSevere) redReasons.push("eating_disorder_severe");
  if (q.redFlags.recentSurgery) redReasons.push("recent_surgery");
  if (bmi < bmiCfg.reviewBelow) redReasons.push("bmi_low");
  if (bmi >= bmiCfg.reviewAtOrAbove) redReasons.push("bmi_high");

  if (redReasons.length > 0) {
    return {
      ok: true,
      blocked: true,
      outcome: "medical_review",
      errors: [],
      quickAnswers: q,
      bmi: bmi,
      reasons: redReasons,
      flagged: true
    };
  }

  const reviewReasons = [];
  if (q.conditions.diabetes) reviewReasons.push("diabetes");
  if (q.conditions.hypertension) reviewReasons.push("hypertension");
  if (q.conditions.thyroid) reviewReasons.push("thyroid");
  if (q.conditions.pcos) reviewReasons.push("pcos");
  if (q.meds.glp1) reviewReasons.push("glp1");
  if (q.meds.regularMeds) reviewReasons.push("medications");
  if (q.pregnancyOrNursing) reviewReasons.push("pregnancy");

  if (reviewReasons.length > 0) {
    return {
      ok: true,
      blocked: false,
      outcome: "specialist_review",
      errors: [],
      quickAnswers: q,
      bmi: bmi,
      reasons: reviewReasons,
      flagged: true
    };
  }

  /* سليم بدون حالات صحية ولا أدوية ولا علامات خطر ⇒ موافقة مجانية آلية (بصياغة صادقة) */
  return {
    ok: true,
    blocked: false,
    outcome: "auto_free",
    errors: [],
    quickAnswers: q,
    bmi: bmi,
    reasons: [],
    flagged: false
  };
}

module.exports = {
  DEMO_SPECIALISTS,
  QUICK_GOALS,
  isSpecialistFull,
  isSpecialistAccepting,
  specialistStatus,
  toSpecialistSnapshot,
  toPublicSpecialist,
  pickAutoSpecialist,
  validateQuickAnswers
};
