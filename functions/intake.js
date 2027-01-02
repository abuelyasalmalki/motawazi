"use strict";

/* ============================================================
   مُتَوازِن · دالّة إرسال الاستمارة الصحية — submitIntake
   ============================================================
   المتصفح يرسل **الإجابات فقط**. هنا وحده:
     ١. التحقّق (قائمة سماح — nutrition.js)
     ٢. حساب السعرات (nutrition.config.json)
     ٣. الفرز الصحي
     ٤. كتابة profiles/{uid} وأول قراءة وزن — في معاملةٍ واحدة.
   فالعميل لا يستطيع أن يكتب سعراته ولا حالة المراجعة (firestore.rules
   تمنع أي كتابةٍ من المتصفح على هذين المسارين).
   ============================================================ */

const { getFirestore, FieldValue } = require("firebase-admin/firestore");
const { onCall, HttpsError } = require("firebase-functions/v2/https");
const logger = require("firebase-functions/logger");

const cfg = require("./config");
const N = require("./nutrition");
const NCFG = require("./nutrition.config.json");
const COUNTRIES = require("./countries.json");
const COUNTRY_CODES = COUNTRIES.map((c) => c.code);
const Notify = require("./notify");
const Spec = require("./specialists");

/* إعدادٌ خاطئ ⇒ تفشل الدالّة عند التحميل، فيفشل النشر — لا أرقام خاطئة بصمت */
const cfgErrors = N.validateConfig(NCFG);
if (cfgErrors.length) {
  throw new Error("nutrition.config.json غير صالح: " + cfgErrors.join("، "));
}

/* نسخة نصّ الشروط والخصوصية التي وافق عليها العميل — حدّثها مع أي تعديل
   على terms.html أو privacy.html */
const CONSENT_VERSION = "v2-2026-12";

/* يُسمح للعميل بتعديل استمارته السابقة وإعادة إرسالها لمراجعة الأخصائي في كل الحالات */
const EDITABLE_STATUSES = ["received", "under_review", "approved", "delivered"];

/* اختيار/التحقق من الأخصائي (يدوي أو توزيع تلقائي يستبعد المكتمل وغير المتاح و is_demo) */
async function resolveSpecialistSelection(db, opts) {
  const mode = opts.assignmentMode === "auto" ? "auto" : "manual";
  const requestedId = typeof opts.specialistId === "string" ? opts.specialistId.trim() : "";

  if (mode === "auto") {
    const snap = await db.collection("specialists").get();
    const list = snap.empty
      ? Spec.DEMO_SPECIALISTS.slice()
      : snap.docs.map((d) => Object.assign({ id: d.id }, d.data() || {}));
    const picked = Spec.pickAutoSpecialist(list, {
      allowDemo: false,
      preferredGender: opts.preferredGender || null
    });
    if (!picked) {
      return {
        specialistId: null,
        assignmentMode: "auto",
        specialistSnapshot: null
      };
    }
    return {
      specialistId: picked.id,
      assignmentMode: "auto",
      specialistSnapshot: Spec.toSpecialistSnapshot(picked)
    };
  }

  if (!requestedId) {
    return { specialistId: null, assignmentMode: null, specialistSnapshot: null };
  }

  const ref = db.collection("specialists").doc(requestedId);
  const snap = await ref.get();
  if (!snap.exists) {
    const demoFallback = Spec.DEMO_SPECIALISTS.find((d) => d.id === requestedId);
    if (demoFallback) {
      return {
        specialistId: demoFallback.id,
        assignmentMode: "manual",
        specialistSnapshot: Spec.toSpecialistSnapshot(demoFallback)
      };
    }
    throw new HttpsError("not-found", "الأخصائي المختار غير موجود.", { code: "specialist_not_found" });
  }
  const sData = Object.assign({ id: snap.id }, snap.data() || {});
  if (!Spec.isSpecialistAccepting(sData)) {
    throw new HttpsError(
      "failed-precondition",
      "هذا الأخصائي مكتمل أو غير متاح حالياً لاستقبال حالات جديدة.",
      { code: "specialist_unavailable" }
    );
  }
  return {
    specialistId: sData.id,
    assignmentMode: "manual",
    specialistSnapshot: Spec.toSpecialistSnapshot(sData)
  };
}

/* ============================================================
   الجزء الأول قبل الدفع: submitQuickIntake
   ============================================================
   يربط الطلب بالأخصائي المختار منذ لحظة الإنشاء، ويتحقق من الأسئلة
   القصيرة الخمسة فقط (الهدف، الوزن والطول والعمر، الحالات الصحية،
   إبر التخسيس والأدوية الثابتة، والحمل والرضاعة). */
exports.submitQuickIntake = onCall(
  {
    region: cfg.REGION,
    cors: cfg.ORIGINS,
    maxInstances: 10,
    timeoutSeconds: 30
  },
  async (req) => {
    const uid = req.auth && req.auth.uid;
    if (!uid) throw new HttpsError("unauthenticated", "سجّل دخولك أولاً.");

    const data = req.data || {};
    const check = Spec.validateQuickAnswers(data.quickAnswers, NCFG);
    if (check.outcome === "age_not_eligible") {
      throw new HttpsError("failed-precondition", "الخدمة حالياً للبالغين.", { code: "age_not_eligible" });
    }
    if (!check.ok) {
      throw new HttpsError("invalid-argument", "أكمل الأسئلة الخمسة بشكل صحيح.", { errors: check.errors });
    }

    const db = getFirestore();
    const specSel = await resolveSpecialistSelection(db, {
      specialistId: data.specialistId,
      assignmentMode: data.assignmentMode,
      preferredGender: check.quickAnswers && check.quickAnswers.sex
    });

    const profileRef = db.collection("profiles").doc(uid);
    const now = FieldValue.serverTimestamp();
    const status = check.outcome === "apology_gain"
      ? "declined_goal"
      : (check.outcome === "medical_review" ? "medical_review" : "received");

    await db.runTransaction(async (tx) => {
      const snap = await tx.get(profileRef);
      const prev = snap.exists ? snap.data() : null;
      const patch = {
        uid: uid,
        intakeStage: "quick",
        quickAnswers: check.quickAnswers,
        quickTriage: {
          outcome: check.outcome,
          flagged: check.flagged === true,
          blocked: check.blocked === true,
          reasons: check.reasons || [],
          bmi: check.bmi
        },
        status: prev && (prev.status === "approved" || prev.status === "delivered") ? prev.status : status,
        updatedAt: now
      };
      if (!prev || !prev.createdAt) patch.createdAt = now;
      if (specSel.specialistId) {
        patch.specialistId = specSel.specialistId;
        patch.assignmentMode = specSel.assignmentMode;
        patch.specialistSnapshot = specSel.specialistSnapshot;
      } else if (specSel.assignmentMode === "auto") {
        patch.assignmentMode = "auto";
      }
      tx.set(profileRef, patch, { merge: true });
    });

    logger.info("أسئلة قصيرة مستلمة", {
      uid: uid,
      outcome: check.outcome,
      specialistId: specSel.specialistId,
      assignmentMode: specSel.assignmentMode
    });

    return {
      ok: true,
      outcome: check.outcome,
      blocked: check.blocked === true,
      flagged: check.flagged === true,
      reasons: check.reasons || [],
      specialist: specSel.specialistSnapshot,
      assignmentMode: specSel.assignmentMode
    };
  }
);

exports.submitIntake = onCall(
  {
    region: cfg.REGION,
    cors: cfg.ORIGINS,
    maxInstances: 10,
    timeoutSeconds: 30
  },
  async (req) => {
    const uid = req.auth && req.auth.uid;
    if (!uid) throw new HttpsError("unauthenticated", "سجّل دخولك أولاً.");

    const v = N.validateAnswers(req.data && req.data.answers, NCFG, COUNTRY_CODES);

    if (v.errors.indexOf("age_not_eligible") >= 0) {
      throw new HttpsError("failed-precondition", "الخدمة حالياً للبالغين.", { code: "age_not_eligible" });
    }
    if (!v.ok) {
      logger.info("استمارة غير مكتملة", { uid: uid, errors: v.errors });
      throw new HttpsError("invalid-argument", "بعض الإجابات ناقصة أو غير صحيحة.", { errors: v.errors });
    }

    const a = v.answers;
    const calc = N.computeCalc(a, NCFG);
    const tri = N.triage(a, calc, NCFG, v.eligibility);

    const db = getFirestore();
    const profileRef = db.collection("profiles").doc(uid);
    /* أول قراءة وزن بمعرّفٍ ثابت: إعادة الإرسال تحدّثها ولا تكرّرها */
    const weightRef = db.collection("weights").doc(uid).collection("entries").doc("intake");
    const now = FieldValue.serverTimestamp();

    let result;
    let isUpdate = false;
    let chosenSpecialist = null;
    const reqData = req.data || {};
    const requestedSpec = (typeof reqData.specialistId === "string" && reqData.specialistId.trim())
      ? await resolveSpecialistSelection(db, {
          specialistId: reqData.specialistId,
          assignmentMode: reqData.assignmentMode,
          preferredGender: a.sex
        })
      : (reqData.assignmentMode === "auto"
          ? await resolveSpecialistSelection(db, {
              specialistId: "",
              assignmentMode: "auto",
              preferredGender: a.sex
            })
          : null);

    await db.runTransaction(async (tx) => {
      const snap = await tx.get(profileRef);
      const prev = snap.exists ? snap.data() : null;
      if (prev && prev.status && EDITABLE_STATUSES.indexOf(prev.status) < 0) {
        throw new HttpsError("failed-precondition",
          "طلبك قيد المراجعة — لتعديل بياناتك تواصل مع الأخصائي.", { code: "locked" });
      }
      isUpdate = !!prev;

      const doc = {
        uid: uid,
        answers: a,
        calc: calc,
        triage: tri,
        intakeStage: "full",
        status: "received",
        consent: {
          terms: true,
          health: true,
          version: CONSENT_VERSION,
          at: now
        },
        guardian: v.guardian,      // null للبالغين
        createdAt: prev && prev.createdAt ? prev.createdAt : now,
        updatedAt: now
      };
      if (prev && prev.freeGrant) {
        doc.freeGrant = true;
      }
      if (prev && prev.quickAnswers) {
        doc.quickAnswers = prev.quickAnswers;
      }
      if (prev && prev.quickTriage) {
        doc.quickTriage = prev.quickTriage;
      }
      /* الحفاظ على الأخصائي المختار مسبقاً أو حفظ الجديد (الطلبات القديمة بدون أخصائي تبقى كما هي) */
      if (requestedSpec && requestedSpec.specialistId) {
        doc.specialistId = requestedSpec.specialistId;
        doc.assignmentMode = requestedSpec.assignmentMode;
        doc.specialistSnapshot = requestedSpec.specialistSnapshot;
        chosenSpecialist = requestedSpec.specialistSnapshot;
      } else if (prev && prev.specialistId) {
        doc.specialistId = prev.specialistId;
        doc.assignmentMode = prev.assignmentMode || "manual";
        if (prev.specialistSnapshot) {
          doc.specialistSnapshot = prev.specialistSnapshot;
          chosenSpecialist = prev.specialistSnapshot;
        }
      } else if (prev && prev.assignmentMode) {
        doc.assignmentMode = prev.assignmentMode;
      }
      /* استبدالٌ كامل لا دمج: فلا تبقى إجابةٌ قديمة عالقة من إرسالٍ سابق */
      tx.set(profileRef, doc);

      tx.set(weightRef, {
        weightKg: a.weightKg,
        source: "intake",
        date: now
      });

      result = { status: "received", flagged: tri.flagged, specialist: chosenSpecialist };
    });

    logger.info("استمارة مستلمة", {
      uid: uid, flagged: tri.flagged, reasons: tri.reasons, configVersion: calc.configVersion
    });

    /* ٥ — إرسال ملخص الاستمارة لبريد الإدارة/الأخصائي مع رابط الاعتماد المشفّر وواتساب العميل */
    try {
      const apiKey = String(cfg.RESEND_API_KEY.value() || "").trim();
      const notifyTo = String(cfg.NOTIFY_EMAIL.value() || "abuelyasalmalki@gmail.com").trim();
      if (apiKey && notifyTo) {
        const secret = await Notify.getOrCreateApprovalSecret(db);
        const sig = Notify.signApprovalToken(uid, secret);
        const projectId = process.env.GCLOUD_PROJECT || "motawazi-prod";
        const approveUrl = `https://${cfg.REGION}-${projectId}.cloudfunctions.net/approvePlan?uid=${encodeURIComponent(uid)}&sig=${sig}`;
        const whatsappUrl = Notify.toWhatsAppUrl(a.phone, a.country, a.name);
        const cObj = COUNTRIES.find((c) => c.code === a.country);
        const emailAddr = (req.auth && req.auth.token && req.auth.token.email) || "";

        const html = Notify.buildIntakeEmailHtml({
          uid: uid,
          email: emailAddr,
          answers: a,
          calc: calc,
          triage: tri,
          countryName: cObj ? cObj.name : a.country,
          specialist: chosenSpecialist,
          approveUrl: approveUrl,
          whatsappUrl: whatsappUrl
        });

        const flagPrefix = tri.flagged ? "⚠️ [حالة خاصة] " : "📋 ";
        const actionLabel = isUpdate ? "تعديل استمارة" : "استمارة جديدة";
        const fromAddr = String(cfg.RESEND_FROM.value() || "").trim() || "Motawazen <info@motawazen.com>";
        const mailRes = await Notify.sendResendEmail({
          apiKey: apiKey,
          from: fromAddr,
          to: notifyTo,
          subject: `${flagPrefix}${actionLabel}: ${a.name} (${a.weightKg} كجم)`,
          html: html
        });
        logger.info("تم إرسال بريد الاستمارة للأخصائي", {
          uid: uid,
          to: notifyTo,
          from: fromAddr,
          resendId: (mailRes && mailRes.id) || null
        });
      } else {
        logger.warn("تخطّي إرسال بريد الاستمارة — إعداد Resend ناقص", {
          uid: uid,
          hasApiKey: Boolean(apiKey),
          hasNotifyTo: Boolean(notifyTo)
        });
      }
    } catch (mailErr) {
      /* فشل البريد لا يعطّل حفظ استمارة العميل أبداً */
      logger.error("تعذّر إرسال بريد الاستمارة", {
        uid: uid,
        err: String((mailErr && mailErr.message) || mailErr)
      });
    }

    /* الردّ لا يحمل السعرات — الصفحة تقرؤها من الملف، وتخفيها إن كان معلّماً */
    return result;
  }
);
