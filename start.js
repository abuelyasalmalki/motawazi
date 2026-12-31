/* ============================================================
   متوازي · الاستمارة الصحية على خطوات (المتصفح)
   ============================================================
   الرحلة المبسّطة:
     1) اختيار الأخصائي أو التوزيع التلقائي
     2) رسالة الترحيب (بدون تكرار الشريط العلوي)
     3) الأسئلة القصيرة الخمسة (4 أسئلة للرجل بدون شاشة فاضية)
     4) شاشة الباقة (والزائر يسجّل دخوله/حسابه داخل الصفحة مباشرة قبل الدفع)
     5) استكمال التفاصيل الناقصة فقط (بدون إعادة أي سؤال تمّت الإجابة عليه)

   المتصفح يجمع الإجابات ويرسلها لدالّة submitIntake — هي وحدها تتحقّق
   وتحسب السعرات وتفرز وتحفظ. التحقّق هنا للراحة فقط.
   الحدود تُقرأ من /config/nutrition.json. لا أرقام غذائية ثابتة هنا.
   ============================================================ */
(function () {
  "use strict";

  var REGION = "europe-west1";   // نفس REGION في functions/config.js
  var GUEST_KEY = "mtz_intake_guest";
  var QUICK_KEY = "mtz_quick_state";
  var $ = function (id) { return document.getElementById(id); };

  var CFG = null;                // nutrition.json
  var COUNTRIES = [];            // countries.json
  var UID = null;                // معرّف المستخدم المسجّل أو null للزائر
  var A = blank();               // إجابات الاستمارة الكاملة
  var idx = 0;                   // الخطوة الحالية في STEPS
  var sending = false;
  var inlineAuthBusy = false;    // يمنع تداخل onAuthStateChanged أثناء الدخول المباشر
  var hasExistingProfile = false;
  var existingProfileDoc = null;
  var editingFromReview = false;
  var editingStepOverride = null; // لفتح خطوة مخفيّة (مثل basics) عند الضغط على «تعديل»
  var showAllHealthInStep = false; // لإظهار كل الأسئلة الصحية عند التعديل من المراجعة
  var fromQuickFlow = false;     // true بعد اجتياز الأسئلة القصيرة لتجنّب تكرارها
  var selectedPlanKey = null;    // "starter" | "followup" | "intensive" | null
  var historyDepth = 0;

  /* إدارة الشاشات المركزية لمنع أي تداخل */
  var ALL_SCREENS = [
    "boot", "specialistPicker", "quickFlow", "quickBlockedCard",
    "quickPackageCard", "form", "tooYoung", "quickLoginCard", "existingIntakeCard"
  ];
  var activeScreen = "boot";
  var screenBeforeLogin = "specialistPicker";
  var qlMode = "signin";         // "signin" | "signup"
  var pendingPaidPlan = null;    // "followup" | "intensive" | null

  /* حالة خطوة الحساب الأخيرة للزائر */
  var authStepMode = "signup";   // "signup" | "signin"
  var authCreds = { email: "", pw: "" };

  /* حالة اختيار الأخصائي والأسئلة القصيرة الخمسة */
  var specialistsList = [];
  var selectedSpecialist = null;
  var assignmentMode = "manual"; // "manual" | "auto"
  var quickStep = 0;             // 0 = ترحيب، 1..5 (أو 1..4 للرجل)

  function blankQuick() {
    return {
      goal: "",
      sex: "",
      age: "",
      heightCm: "",
      weightKg: "",
      conditions: { diabetes: false, hypertension: false, thyroid: false, pcos: false },
      redFlags: {
        chestPainOrHeart: false,
        faintingOrSevereSymptoms: false,
        uncontrolledDisease: false,
        eatingDisorderSevere: false,
        recentSurgery: false
      },
      meds: { glp1: false, regularMeds: false, text: "" },
      pregnancyOrNursing: null
    };
  }
  var Q = blankQuick();

  function showScreen(screenId) {
    activeScreen = screenId;
    ALL_SCREENS.forEach(function (id) {
      var node = $(id);
      if (node) node.classList.toggle("hidden", id !== screenId);
    });
    window.scrollTo(0, 0);
  }

  function quickTotalSteps() {
    return Q.sex === "male" ? 4 : 5;
  }

  function avatarNode(spec) {
    var isFem = spec && spec.gender === "female";
    var box = el("div", { class: "spec-avatar" + (isFem ? " is-female" : "") });
    if (spec && spec.avatarUrl) {
      box.appendChild(el("img", { src: spec.avatarUrl, alt: spec.name || "أخصائي" }));
    } else {
      box.innerHTML = isFem
        ? '<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="4"/><path d="M5 20a7 7 0 0 1 14 0"/></svg>'
        : '<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="4"/><path d="M4 20a8 8 0 0 1 16 0"/></svg>';
    }
    return box;
  }

  function specSnapshot(spec) {
    if (!spec) return null;
    var sid = String(spec.id || "");
    var isActivatedBuiltin = (sid === "demo_male" || sid === "demo_female");
    return {
      id: sid,
      name: String(spec.name || ""),
      gender: spec.gender === "female" ? "female" : "male",
      title: String(spec.title || ""),
      avatarUrl: String(spec.avatarUrl || ""),
      yearsExp: Number.isFinite(Number(spec.yearsExp)) ? Number(spec.yearsExp) : null,
      is_demo: isActivatedBuiltin ? false : (spec.is_demo === true),
      welcomeMessage: String(spec.welcomeMessage || "")
    };
  }

  function saveQuickState() {
    try {
      sessionStorage.setItem(QUICK_KEY, JSON.stringify({
        spec: specSnapshot(selectedSpecialist),
        mode: assignmentMode,
        q: Q,
        step: quickStep
      }));
    } catch (e) {}
  }

  function restoreQuickState() {
    try {
      var raw = JSON.parse(sessionStorage.getItem(QUICK_KEY) || "null");
      if (!raw) return false;
      if (raw.spec && raw.spec.id) selectedSpecialist = specSnapshot(raw.spec);
      if (raw.mode === "auto" || raw.mode === "manual") assignmentMode = raw.mode;
      if (raw.q && typeof raw.q === "object") Q = merge(blankQuick(), raw.q);
      if (typeof raw.step === "number") quickStep = raw.step;
      return true;
    } catch (e) {
      return false;
    }
  }

  function clearQuickState() {
    try { sessionStorage.removeItem(QUICK_KEY); } catch (e) {}
  }

  function isSpecFull(s) {
    var max = Number(s && s.maxActiveCases);
    var active = Number((s && s.activeCasesCount) || 0);
    return Number.isFinite(max) && max > 0 && active >= max;
  }

  function isSpecAccepting(s) {
    return !!s && s.hidden !== true && s.isAvailable === true && !isSpecFull(s);
  }

  function pickAutoSpecClient(list) {
    var cands = (list || []).filter(function (s) {
      return isSpecAccepting(s) && s.is_demo !== true;
    });
    if (!cands.length) return null;
    cands.sort(function (a, b) {
      var maxA = Number(a.maxActiveCases) || 0;
      var maxB = Number(b.maxActiveCases) || 0;
      var rA = maxA > 0 ? Number(a.activeCasesCount || 0) / maxA : 0;
      var rB = maxB > 0 ? Number(b.activeCasesCount || 0) / maxB : 0;
      if (Math.abs(rA - rB) > 1e-9) return rA - rB;
      return Number(a.sortOrder || 100) - Number(b.sortOrder || 100);
    });
    return cands[0];
  }

  function loadSpecialists() {
    var fsPromise = (window.firebase && firebase.firestore)
      ? firebase.firestore().collection("specialists").get().then(function (snap) {
          if (!snap || snap.empty) return [];
          return snap.docs
            .map(function (d) { return Object.assign({ id: d.id }, d.data() || {}); })
            .filter(function (s) { return s.hidden !== true; })
            .sort(function (a, b) { return Number(a.sortOrder || 100) - Number(b.sortOrder || 100); });
        }).catch(function () { return []; })
      : Promise.resolve([]);

    return fsPromise.then(function (rows) {
      if (rows && rows.length) {
        specialistsList = rows;
        return rows;
      }
      return fetch("/config/specialists.demo.json", { cache: "no-cache" })
        .then(function (r) { if (!r.ok) throw new Error(String(r.status)); return r.json(); })
        .then(function (demo) {
          specialistsList = (Array.isArray(demo) ? demo : []).filter(function (s) { return s.hidden !== true; });
          return specialistsList;
        })
        .catch(function () {
          specialistsList = [];
          return [];
        });
    });
  }

  function renderSpecBar(containerId, showChangeBtn) {
    var bar = $(containerId);
    if (!bar) return;
    if (!selectedSpecialist) {
      bar.classList.add("hidden");
      bar.innerHTML = "";
      return;
    }
    bar.classList.remove("hidden");
    bar.classList.toggle("is-demo", selectedSpecialist.is_demo === true);
    bar.innerHTML = "";
    var textKids = [el("span", { text: selectedSpecialist.name })];
    if (selectedSpecialist.is_demo === true) {
      textKids.push(el("span", { class: "spec-badge spec-badge--demo", text: "نموذج عرض" }));
    }
    bar.appendChild(el("div", { class: "chosen-spec-info" }, [
      avatarNode(selectedSpecialist),
      el("div", { class: "chosen-spec-text" }, [
        el("strong", {}, textKids),
        el("small", { text: (assignmentMode === "auto" ? "توزيع تلقائي · " : "") + (selectedSpecialist.title || "أخصائي تغذية") })
      ])
    ]));
    if (showChangeBtn) {
      bar.appendChild(el("button", {
        type: "button",
        class: "link-btn",
        style: "font-size:0.82rem; font-weight:800; white-space:nowrap;",
        text: "تغيير",
        onclick: function () { openSpecialistPicker(); }
      }));
    }
  }

  function openSpecialistPicker() {
    var errEl = $("specErr");
    if (errEl) errEl.textContent = "";
    var grid = $("specialistsGrid");
    if (grid) {
      grid.innerHTML = "";
      if (!specialistsList.length) {
        grid.appendChild(el("div", { class: "card", style: "text-align:center;" }, [
          el("p", { class: "muted", text: "لا يوجد أخصائيون معروضون حالياً. حاول مرة أخرى بعد قليل." })
        ]));
      }
      specialistsList.forEach(function (s) {
        var accepting = isSpecAccepting(s);
        var full = isSpecFull(s);
        var isDemo = s.is_demo === true;
        var statusTxt = accepting ? "متاح الآن" : (full ? "مكتمل حالياً" : "غير متاح حالياً");
        var badgeCls = accepting ? "spec-badge spec-badge--ok" : "spec-badge spec-badge--full";

        var nameRowKids = [el("h2", { class: "spec-name", text: s.name || "أخصائي" })];
        if (isDemo) {
          nameRowKids.push(el("span", { class: "spec-badge spec-badge--demo", text: "نموذج عرض" }));
        }
        nameRowKids.push(el("span", { class: badgeCls, text: "● " + statusTxt }));

        var factsKids = [];
        if (Number(s.yearsExp) > 0) {
          factsKids.push(el("span", { text: "خبرة " + Number(s.yearsExp) + " سنوات" }));
        }
        if (!isDemo && s.rating !== null && s.rating !== undefined && Number.isFinite(Number(s.rating))) {
          var rc = Number(s.ratingCount || 0);
          factsKids.push(el("span", { text: "تقييم " + Number(s.rating).toFixed(1) + (rc > 0 ? " (" + rc + ")" : "") }));
        }

        var tagsWrap = el("div", { class: "spec-tags" });
        (Array.isArray(s.specialties) ? s.specialties : []).forEach(function (tg) {
          tagsWrap.appendChild(el("span", { class: "spec-tag", text: String(tg) }));
        });

        var btnLabel = !accepting
          ? (full ? "مكتمل — لا يقبل حالات جديدة" : "غير متاح حالياً")
          : (s.gender === "female" ? "ابدأ جدولك معها ←" : "ابدأ جدولك معه ←");

        var btn = el("button", {
          type: "button",
          class: "btn spec-select-btn" + (isDemo ? " btn--outline" : ""),
          text: btnLabel,
          onclick: function () {
            if (!accepting) return;
            selectedSpecialist = specSnapshot(s);
            assignmentMode = "manual";
            quickStep = 0;
            saveQuickState();
            openQuickFlow();
          }
        });
        if (!accepting) btn.disabled = true;

        var profileLink = el("a", {
          href: "/specialist?id=" + encodeURIComponent(s.id),
          class: "btn ghost",
          style: "width:100%; text-align:center; border-radius:13px; margin-top:8px; font-size:0.86rem; text-decoration:none;",
          text: s.gender === "female" ? "عرض صفحة الأخصائية" : "عرض صفحة الأخصائي"
        });

        var card = el("div", { class: "spec-card" + (isDemo ? " is-demo" : "") + (!accepting ? " is-disabled" : "") }, [
          el("div", { class: "spec-card-top" }, [
            avatarNode(s),
            el("div", { class: "spec-meta" }, [
              el("div", { class: "spec-name-row" }, nameRowKids),
              el("p", { class: "spec-title", text: s.title || "أخصائي تغذية" }),
              factsKids.length ? el("div", { class: "spec-facts" }, factsKids) : null
            ])
          ]),
          tagsWrap,
          s.bio ? el("p", { class: "spec-bio", text: s.bio }) : null,
          btn,
          profileLink
        ]);
        grid.appendChild(card);
      });
    }
    var retBox = $("specReturningBox");
    if (retBox) retBox.classList.toggle("hidden", !!UID);
    showScreen("specialistPicker");
  }

  function handleAutoAssign() {
    var errEl = $("specErr");
    if (errEl) errEl.textContent = "";
    var picked = pickAutoSpecClient(specialistsList);
    if (!picked) {
      if (errEl) {
        errEl.textContent = "لا يوجد أخصائي حقيقي متاح حالياً للتوزيع التلقائي. يمكنك الاختيار من القائمة بالأسفل أو المحاولة لاحقاً.";
      }
      return;
    }
    selectedSpecialist = specSnapshot(picked);
    assignmentMode = "auto";
    quickStep = 0;
    saveQuickState();
    openQuickFlow();
  }

  function openQuickFlow() {
    renderQuickStep();
    showScreen("quickFlow");
  }

  function evaluateQuickClient() {
    var minAge = (CFG && Number.isInteger(CFG.minAge)) ? CFG.minAge : 18;
    var age = toNum(Q.age);
    if (Q.goal === "gain") {
      return { outcome: "apology_gain", blocked: true, flagged: false, reasons: ["goal_gain"], bmi: null };
    }
    if (Number.isInteger(age) && age < minAge) {
      return { outcome: "age_not_eligible", blocked: true, flagged: false, reasons: ["age_not_eligible"], bmi: null };
    }
    var bmi = bmiOf(toNum(Q.weightKg), toNum(Q.heightCm));
    var bmiCfg = (CFG && CFG.bmi) || { reviewBelow: 18.5, reviewAtOrAbove: 40 };
    var rf = Q.redFlags || {};
    var redReasons = [];
    if (rf.chestPainOrHeart) redReasons.push("ألم صدر أو مشكلة قلب غير مستقرة");
    if (rf.faintingOrSevereSymptoms) redReasons.push("إغماء أو أعراض شديدة");
    if (rf.uncontrolledDisease) redReasons.push("حالة مرضية غير متحكم بها");
    if (rf.eatingDisorderSevere) redReasons.push("اضطراب أكل حاد");
    if (rf.recentSurgery) redReasons.push("عملية جراحية حديثة");
    if (bmi < bmiCfg.reviewBelow) redReasons.push("مؤشر كتلة الجسم أقل من الحد الآمن (" + bmi + ")");
    if (bmi >= bmiCfg.reviewAtOrAbove) redReasons.push("مؤشر كتلة الجسم مرتفع ويستلزم تقييماً طبياً (" + bmi + ")");
    if (redReasons.length) {
      return { outcome: "medical_review", blocked: true, flagged: true, reasons: redReasons, bmi: bmi };
    }

    var c = Q.conditions || {};
    var m = Q.meds || {};
    var revReasons = [];
    if (c.diabetes) revReasons.push("السكري");
    if (c.hypertension) revReasons.push("الضغط");
    if (c.thyroid) revReasons.push("الغدة الدرقية");
    if (Q.sex === "female" && c.pcos) revReasons.push("تكيس المبايض");
    if (m.glp1) revReasons.push("إبر التخسيس");
    if (m.regularMeds) revReasons.push("أدوية ثابتة");
    if (Q.sex === "female" && Q.pregnancyOrNursing === true) revReasons.push("الحمل أو الرضاعة");

    if (revReasons.length) {
      return { outcome: "specialist_review", blocked: false, flagged: true, reasons: revReasons, bmi: bmi };
    }
    return { outcome: "auto_free", blocked: false, flagged: false, reasons: [], bmi: bmi };
  }

  function renderQuickStep() {
    var body = $("quickStepBody");
    var err = $("quickErr");
    var pill = $("quickStepPill");
    var pct = $("quickStepPct");
    var bar = $("quickBar");
    var backBtn = $("quickBack");
    var nextBtn = $("quickNext");
    var specBar = $("quickSpecBar");
    if (!body) return;
    body.innerHTML = "";
    err.textContent = "";

    var totalQ = quickTotalSteps();

    /* في شاشة الترحيب نخفي الشريط العلوي حتى لا تتكرر صورة واسم الأخصائي مرتين */
    if (quickStep === 0) {
      if (specBar) {
        specBar.classList.add("hidden");
        specBar.innerHTML = "";
      }
      pill.textContent = "رسالة ترحيب";
      pct.textContent = "";
      bar.style.width = "10%";
      backBtn.classList.add("hidden");
      nextBtn.textContent = "ابدأ تفصيل جدولك ←";
      var sp = selectedSpecialist || { name: "أخصائي التغذية", welcomeMessage: "أهلاً بك! خلّنا نمر على تقييم سريع لتحديد المسار الأنسب لك." };
      var avWrap = el("div", { class: "welcome-avatar-wrap" }, [
        avatarNode(sp),
        el("span", { class: "welcome-online-dot", title: "متاح الآن" })
      ]);
      body.appendChild(el("div", { class: "spec-card-top", style: "margin-bottom:6px; align-items:center;" }, [
        avWrap,
        el("div", { class: "spec-meta" }, [
          el("div", { class: "spec-name-row" }, [
            el("h1", { class: "step-title", style: "margin:0; font-size:1.2rem;", text: sp.name }),
            sp.is_demo ? el("span", { class: "spec-badge spec-badge--demo", text: "نموذج عرض" }) : null
          ]),
          el("p", { class: "spec-title", style: "margin:2px 0 0;", text: (sp.title || "أخصائي تغذية") + (sp.yearsExp ? " · خبرة " + sp.yearsExp + " سنوات" : "") })
        ]),
        el("button", {
          type: "button",
          class: "link-btn",
          style: "font-size:0.82rem; font-weight:800; white-space:nowrap;",
          text: "تغيير الأخصائي",
          onclick: function () { openSpecialistPicker(); }
        })
      ]));
      body.appendChild(el("div", {
        class: "welcome-bubble",
        text: "«" + (sp.welcomeMessage || "أهلاً بك! يسعدني مرافقتك. خلّنا نبدأ بتقييم سريع لنحدد المسار الأنسب لك.") + "»"
      }));
      body.appendChild(el("div", { class: "welcome-trust-strip" }, [
        el("span", { class: "welcome-trust-pill", text: "إجاباتك سرية تماماً" }),
        el("span", { class: "welcome-trust-pill", text: "بدون بطاقة بنكية للبدء" })
      ]));
      return;
    }

    renderSpecBar("quickSpecBar", true);
    if (quickStep > totalQ) quickStep = totalQ;

    pill.textContent = "سؤال " + quickStep + " من " + totalQ;
    var pVal = Math.round((quickStep / totalQ) * 100);
    pct.textContent = pVal + "%";
    bar.style.width = pVal + "%";
    backBtn.classList.remove("hidden");
    nextBtn.textContent = quickStep === totalQ ? "عرض المسار المناسب لي" : "التالي";

    if (quickStep === 1) {
      body.appendChild(el("h1", { class: "step-title", text: "وش هدفك الأساسي؟" }));
      body.appendChild(el("p", { class: "step-hint", text: "اختر الهدف الأقرب لك لنعرف إذا كانت المنصة مناسبة لطلبك." }));
      body.appendChild(choices([
        { value: "lose", label: "نزول الوزن", hint: "خطة غذائية وتمارين لنزول صحي متدرج" },
        { value: "maintain", label: "المحافظة على وزني", hint: "تنظيم الأكل والرياضة بثبات" },
        { value: "gain", label: "زيادة الوزن أو التضخيم", hint: "رفع الوزن أو بناء الكتلة العضلية" }
      ], Q.goal, function (v) { Q.goal = v; saveQuickState(); }));
      return;
    }

    if (quickStep === 2) {
      body.appendChild(el("h1", { class: "step-title", text: "الوزن والطول والعمر" }));
      body.appendChild(el("p", { class: "step-hint", text: "نحتاجها لحساب مؤشر كتلة الجسم والتحقق من الأمان." }));
      body.appendChild(choices([
        { value: "male", label: "ذكر" },
        { value: "female", label: "أنثى" }
      ], Q.sex, function (v) {
        Q.sex = v;
        if (v === "male") {
          Q.pregnancyOrNursing = false;
          Q.conditions.pcos = false;
        }
        saveQuickState();
      }, true));
      body.appendChild(field("العمر (سنة)", numInput("q_age", Q.age, function (v) { Q.age = v; saveQuickState(); }, "مثال: 30")));
      body.appendChild(field("الطول (سم)", numInput("q_h", Q.heightCm, function (v) { Q.heightCm = v; saveQuickState(); }, "مثال: 165")));
      body.appendChild(field("الوزن الحالي (كجم)", numInput("q_w", Q.weightKg, function (v) { Q.weightKg = v; saveQuickState(); }, "مثال: 80")));
      return;
    }

    if (quickStep === 3) {
      body.appendChild(el("h1", { class: "step-title", text: "الحالات الصحية" }));
      body.appendChild(el("p", { class: "step-hint", text: "اختر أي حالة تنطبق عليك (إن وجدت). وجود أي حالة يعني أن الأخصائي المختار يراجع استمارتك شخصياً." }));
      var grid = el("div", { class: "quick-cond-grid" });
      var condItems = [
        ["diabetes", "السكري"],
        ["hypertension", "ضغط الدم"],
        ["thyroid", "مشاكل الغدة الدرقية"]
      ];
      if (Q.sex === "female") condItems.push(["pcos", "تكيس المبايض"]);
      condItems.forEach(function (it) {
        var cb = el("input", {
          type: "checkbox",
          onchange: function () { Q.conditions[it[0]] = cb.checked; saveQuickState(); }
        });
        cb.checked = !!Q.conditions[it[0]];
        grid.appendChild(el("label", { class: "quick-check-row" }, [cb, el("span", { text: it[1] })]));
      });
      body.appendChild(grid);

      body.appendChild(el("p", {
        class: "step-hint",
        style: "margin-top:18px; color:#9a3412; font-weight:800;",
        text: "علامات تحتاج مراجعة طبية مباشرة (اختر إن انطبق أي منها):"
      }));
      var rfGrid = el("div", { class: "quick-cond-grid" });
      [
        ["chestPainOrHeart", "ألم في الصدر أو مرض قلب غير مستقر"],
        ["faintingOrSevereSymptoms", "نوبات إغماء أو دوخة شديدة متكررة"],
        ["uncontrolledDisease", "حالة مرضية مزمنة غير متحكم بها طبياً"],
        ["eatingDisorderSevere", "اضطراب أكل حاد حالياً"],
        ["recentSurgery", "عملية جراحية كبرى حديثة"]
      ].forEach(function (it) {
        var cb = el("input", {
          type: "checkbox",
          onchange: function () { Q.redFlags[it[0]] = cb.checked; saveQuickState(); }
        });
        cb.checked = !!Q.redFlags[it[0]];
        rfGrid.appendChild(el("label", { class: "quick-check-row" }, [cb, el("span", { text: it[1] })]));
      });
      body.appendChild(rfGrid);
      return;
    }

    if (quickStep === 4) {
      body.appendChild(el("h1", { class: "step-title", text: "إبر التخسيس والأدوية الثابتة" }));
      body.appendChild(el("p", { class: "step-hint", text: "مهمة لتعديل الخطة بأمان ومراجعتها من الأخصائي عند الحاجة." }));
      body.appendChild(yesNo("هل تستخدم إبر التخسيس حالياً؟ (مثل أوزمبك أو مونجارو أو ساكسيندا)", Q.meds.glp1, function (v) {
        Q.meds.glp1 = v;
        saveQuickState();
      }));
      body.appendChild(yesNo("هل تتناول أي أدوية ثابتة بشكل منتظم؟", Q.meds.regularMeds, function (v) {
        Q.meds.regularMeds = v;
        saveQuickState();
      }, field("اذكر أسماء الأدوية أو الإبر (اختياري هنا)", textArea("q_meds_text", Q.meds.text, function (v) {
        Q.meds.text = v;
        saveQuickState();
      }, "مثال: اسم الدواء"))));
      return;
    }

    if (quickStep === 5 && Q.sex === "female") {
      body.appendChild(el("h1", { class: "step-title", text: "الحمل والرضاعة" }));
      body.appendChild(el("p", { class: "step-hint", text: "سؤال أمان أساسي قبل اختيار الباقة." }));
      body.appendChild(yesNo("هل أنتِ حامل أو مرضعة حالياً؟", Q.pregnancyOrNursing, function (v) {
        Q.pregnancyOrNursing = v;
        saveQuickState();
      }));
    }
  }

  function showQuickBlocked(res) {
    var box = $("quickBlockedCard");
    if (!box) return;
    box.innerHTML = "";
    if (res.outcome === "apology_gain") {
      box.appendChild(el("h1", { class: "step-title", style: "text-align:center;", text: "نعتذر منك — هدف زيادة الوزن والتضخيم غير متاح حالياً" }));
      box.appendChild(el("p", { style: "text-align:center; line-height:1.7;", text: "تركّز منصة متوازي حالياً على خطط نزول الوزن والمحافظة عليه فقط، ولا نأخذ أي رسوم أو مدفوعات على طلبات زيادة الوزن أو التضخيم." }));
      box.appendChild(el("a", { href: "/", class: "btn ghost", style: "width:100%; text-align:center; border-radius:14px;", text: "العودة للصفحة الرئيسية" }));
    } else if (res.outcome === "medical_review") {
      box.appendChild(el("h1", { class: "step-title", style: "text-align:center; color:#9a3412;", text: "سلامتك أولاً — حالتك تحتاج مراجعة طبية مباشرة" }));
      box.appendChild(el("p", { style: "text-align:center; line-height:1.7;", text: "أوقفنا إكمال الطلب مؤقتاً لأن بعض إجاباتك تشير إلى علامات خطر تستدعي تقييماً طبياً مباشراً قبل بدء أي جدول غذائي أو رياضي." }));
      if (res.reasons && res.reasons.length) {
        var ul = el("ul", { style: "background:#fff7ed; border:1.5px solid #fed7aa; border-radius:14px; padding:14px 26px; color:#9a3412; font-weight:700; line-height:1.8;" });
        res.reasons.forEach(function (r) { ul.appendChild(el("li", { text: r })); });
        box.appendChild(ul);
      }
      box.appendChild(el("p", { class: "muted small", style: "text-align:center;", text: "ننصحك بمراجعة طبيبك المختص للاطمئنان على حالتك، ولم يتم تحصيل أي مبلغ منك." }));
      box.appendChild(el("a", { href: "/", class: "btn ghost", style: "width:100%; text-align:center; border-radius:14px;", text: "العودة للصفحة الرئيسية" }));
    }
    showScreen("quickBlockedCard");
  }

  function applyQuickAnswersToFullForm() {
    if (!A.country) A.country = "SA";
    if (Q.goal === "lose" || Q.goal === "maintain") A.goal = Q.goal;
    if (Q.sex === "male" || Q.sex === "female") A.sex = Q.sex;
    if (Q.age !== "") A.age = Q.age;
    if (Q.heightCm !== "") A.heightCm = Q.heightCm;
    if (Q.weightKg !== "") A.weightKg = Q.weightKg;
    A.health.diabetes = !!Q.conditions.diabetes;
    A.health.hypertension = !!Q.conditions.hypertension;
    A.health.thyroid = !!Q.conditions.thyroid;
    A.health.pcos = Q.sex === "female" ? !!Q.conditions.pcos : false;
    A.health.glp1 = !!Q.meds.glp1;
    A.health.pregnancy = Q.sex === "female" ? !!Q.pregnancyOrNursing : false;
    A.medications.has = !!(Q.meds.glp1 || Q.meds.regularMeds);
    if (Q.meds.text) A.medications.text = Q.meds.text;
    save();
  }

  function showQuickPackages(res) {
    var box = $("quickPackageCard");
    if (!box) return;
    box.innerHTML = "";
    var sp = selectedSpecialist || { name: "الأخصائي المختار", is_demo: false };
    var isDemo = sp.is_demo === true;
    var isHealthy = res.outcome === "auto_free";

    var specMini = el("div", { class: "chosen-spec-bar" + (isDemo ? " is-demo" : "") }, [
      el("div", { class: "chosen-spec-info" }, [
        avatarNode(sp),
        el("div", { class: "chosen-spec-text" }, [
          el("strong", {}, [
            el("span", { text: sp.name }),
            isDemo ? el("span", { class: "spec-badge spec-badge--demo", text: "نموذج عرض" }) : null
          ]),
          el("small", { text: isHealthy ? "الموافقة المجانية آلية بدون مراجعة أخصائي" : "سيراجع الأخصائي المختار استمارتك شخصياً قبل اعتماد الجدول" })
        ])
      ])
    ]);
    box.appendChild(specMini);

    box.appendChild(el("h1", {
      class: "step-title",
      text: isHealthy ? "حالتك مناسبة للانطلاقة المجانية الآلية ✓" : "اختر باقتك ليبدأ " + sp.name + " بمراجعة حالتك"
    }));

    box.appendChild(el("p", {
      class: "step-hint",
      text: isHealthy
        ? "وفق إجاباتك السريعة، لا توجد حالات صحية أو أدوية تحتاج تدخلاً يدوياً. الباقة المجانية تُفعَّل آلياً من النظام (بدون مراجعة أخصائي). وإذا رغبت بمتابعة ومراجعة شخصية من " + sp.name + " يمكنك اختيار إحدى الباقات المدفوعة."
        : "بناءً على إجاباتك (" + res.reasons.join("، ") + ")، تحتاج خطتك إلى مراجعة شخصية من " + sp.name + " قبل اعتماد الجدول، لذلك الباقة المجانية الآلية غير متاحة لهذه الحالة."
    }));

    if (isDemo) {
      box.appendChild(el("div", {
        class: "demo-stop-banner",
        text: "وضع النموذج التجريبي: وصلتَ الآن إلى صفحة الباقات بنجاح. تتوقف الرحلة هنا قبل أي دفع فعلي لأن هذا الأخصائي عيّنة عرض فقط."
      }));
    }

    var pkgs = [];
    if (isHealthy) {
      pkgs.push({
        key: "starter",
        title: "باقة الانطلاقة",
        price: "مجاناً",
        desc: "تفعيل آلي من النظام لمدة 14 يوماً أو أول 3 كجم نزول — بدون مراجعة أخصائي.",
        btn: isDemo ? "انتهت تجربة العرض (لا يوجد دفع)" : "تفعيل الباقة المجانية الآلية",
        featured: false
      });
    }
    pkgs.push({
      key: "followup",
      title: "باقة المتابعة",
      price: "149 ر.س / 30 يوماً",
      desc: "مراجعة شخصية من الأخصائي المختار + متابعة أسبوعية + قروب تحفيز واتساب.",
      btn: isDemo ? "تتوقف التجربة قبل الدفع الفعلي" : "اختيار باقة المتابعة",
      featured: true
    });
    pkgs.push({
      key: "intensive",
      title: "الباقة المكثّفة",
      price: "249 ر.س / 30 يوماً",
      desc: "مراجعة شخصية وتواصل مباشر مع الأخصائي عبر واتساب وتخصيص للحالات الخاصة.",
      btn: isDemo ? "تتوقف التجربة قبل الدفع الفعلي" : "اختيار الباقة المكثّفة",
      featured: false
    });

    pkgs.forEach(function (p) {
      var btn = el("button", {
        type: "button",
        class: "btn" + (p.featured ? "" : " btn--outline"),
        style: "width:100%; border-radius:12px; margin-top:8px;",
        text: p.btn,
        onclick: function () {
          if (isDemo) return;
          selectedPlanKey = p.key;
          applyQuickAnswersToFullForm();
          saveQuickState();

          if (p.key === "starter") {
            fromQuickFlow = true;
            editingStepOverride = null;
            showAllHealthInStep = false;
            editingFromReview = false;
            renderSpecBar("fullSpecBar", true);
            startForm(null, { fromQuick: true });
            return;
          }

          /* باقة مدفوعة (followup / intensive) */
          var targetPayUrl = "/account?pay=" + encodeURIComponent(p.key) + "#plans";
          if (UID && window.firebase && firebase.app) {
            btn.disabled = true;
            btn.textContent = "جاري تحويلك للدفع الآمن…";
            firebase.app().functions(REGION).httpsCallable("submitQuickIntake")({
              specialistId: selectedSpecialist ? selectedSpecialist.id : "",
              assignmentMode: assignmentMode,
              quickAnswers: Q
            }).then(function () {
              clearQuickState();
              location.href = targetPayUrl;
            }).catch(function () {
              /* نبقي mtz_quick_state حتى تحاول account.html مزامنتها تلقائياً */
              location.href = targetPayUrl;
            });
          } else {
            /* الزائر يسجّل حسابه/دخوله داخل الصفحة نفسها حتى لا يضيع اختيار الأخصائي */
            openQuickLogin({ mode: "signup", paidPlan: p.key });
          }
        }
      });
      if (isDemo) btn.disabled = true;
      box.appendChild(el("div", { class: "quick-pkg-card" + (p.featured ? " featured" : "") }, [
        el("div", { class: "quick-pkg-head" }, [
          el("h3", { text: p.title }),
          el("span", { class: "quick-pkg-price", text: p.price })
        ]),
        el("p", { class: "muted small", style: "margin:0 0 6px;", text: p.desc }),
        btn
      ]));
    });

    box.appendChild(el("button", {
      type: "button",
      class: "btn ghost",
      style: "width:100%; border-radius:12px; margin-top:6px;",
      text: isDemo ? "العودة لاختيار أخصائي آخر" : "تعديل الأسئلة السريعة",
      onclick: function () {
        if (isDemo) openSpecialistPicker();
        else openQuickFlow();
      }
    }));

    showScreen("quickPackageCard");
  }

  function onQuickNext() {
    var err = $("quickErr");
    err.textContent = "";
    if (quickStep === 0) {
      quickStep = 1;
      saveQuickState();
      renderQuickStep();
      return;
    }
    if (quickStep === 1) {
      if (!Q.goal) { err.textContent = "اختر هدفك للمتابعة."; return; }
      if (Q.goal === "gain") { showQuickBlocked(evaluateQuickClient()); return; }
      quickStep = 2;
      saveQuickState();
      renderQuickStep();
      return;
    }
    if (quickStep === 2) {
      if (!Q.sex) { err.textContent = "اختر الجنس."; return; }
      var ag = toNum(Q.age);
      var ht = toNum(Q.heightCm);
      var wt = toNum(Q.weightKg);
      if (!Number.isInteger(ag) || ag < 1 || ag > CFG.limits.age[1]) { err.textContent = "اكتب عمرك بالسنوات."; return; }
      if (ag < CFG.minAge) { showTooYoung(); return; }
      if (!inRange(ht, CFG.limits.heightCm)) { err.textContent = "اكتب طولك بين " + CFG.limits.heightCm[0] + " و" + CFG.limits.heightCm[1] + " سم."; return; }
      if (!inRange(wt, CFG.limits.weightKg)) { err.textContent = "اكتب وزنك بين " + CFG.limits.weightKg[0] + " و" + CFG.limits.weightKg[1] + " كجم."; return; }
      quickStep = 3;
      saveQuickState();
      renderQuickStep();
      return;
    }
    if (quickStep === 3) {
      var midCheck = evaluateQuickClient();
      if (midCheck.outcome === "medical_review") { showQuickBlocked(midCheck); return; }
      quickStep = 4;
      saveQuickState();
      renderQuickStep();
      return;
    }
    if (quickStep === 4) {
      if (Q.sex === "male") {
        Q.pregnancyOrNursing = false;
        saveQuickState();
        var resMale = evaluateQuickClient();
        if (resMale.blocked) showQuickBlocked(resMale);
        else showQuickPackages(resMale);
        return;
      }
      quickStep = 5;
      saveQuickState();
      renderQuickStep();
      return;
    }
    if (quickStep === 5) {
      if (Q.sex === "female" && Q.pregnancyOrNursing === null) {
        err.textContent = "جاوبي على سؤال الحمل والرضاعة.";
        return;
      }
      var res = evaluateQuickClient();
      if (res.blocked) showQuickBlocked(res);
      else showQuickPackages(res);
    }
  }

  function onQuickBack() {
    if (quickStep <= 0) {
      openSpecialistPicker();
      return;
    }
    quickStep--;
    saveQuickState();
    renderQuickStep();
  }

  var AUTH_ERRORS = {
    "auth/invalid-email": "البريد الإلكتروني غير صحيح.",
    "auth/missing-password": "اكتب كلمة المرور.",
    "auth/weak-password": "كلمة المرور قصيرة — اكتب ٦ أحرف أو أرقام على الأقل.",
    "auth/email-already-in-use": "هذا البريد مسجّل مسبقاً — حوّلناك لتسجيل الدخول، أدخل كلمة مرورك للمتابعة.",
    "auth/invalid-credential": "البريد الإلكتروني أو كلمة المرور غير صحيحة.",
    "auth/wrong-password": "البريد الإلكتروني أو كلمة المرور غير صحيحة.",
    "auth/user-not-found": "لا يوجد حساب بهذا البريد — يمكنك إنشاء حساب جديد.",
    "auth/too-many-requests": "محاولات كثيرة — انتظر قليلاً ثم جرّب مرة ثانية.",
    "auth/popup-closed-by-user": "أُغلقت نافذة Google قبل اكتمال الدخول — اضغط الزر للمحاولة مجدداً.",
    "auth/popup-blocked": "المتصفح منع نافذة Google — اسمح بالنوافذ المنبثقة أو أكمل بالبريد الإلكتروني.",
    "auth/unauthorized-domain": "هذا النطاق غير مضاف في إعدادات الدخول بـ Firebase.",
    "auth/operation-not-allowed": "طريقة الدخول هذه غير مفعّلة حالياً.",
    "auth/network-request-failed": "تعذّر الاتصال — تأكد من الإنترنت وحاول مجدداً."
  };
  function authErrText(e) {
    return AUTH_ERRORS[e && e.code] || "تعذّر إتمام الدخول حالياً، حاول مرة ثانية.";
  }

  var GOOGLE_SVG =
    '<svg width="19" height="19" viewBox="0 0 48 48" aria-hidden="true">' +
    '<path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/>' +
    '<path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/>' +
    '<path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z"/>' +
    '<path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/>' +
    '</svg>';

  var EYE_OPEN_SVG = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>';
  var EYE_CLOSED_SVG = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/></svg>';

  function blank() {
    return {
      name: "", phone: "",
      country: "SA", sex: "", age: "", heightCm: "", weightKg: "",
      goal: "", pace: "", targetKg: "", activity: "",
      health: { diabetes: null, hypertension: null, heart: null, kidneyLiver: null,
                pregnancy: null, surgery: null, eatingDisorder: null,
                thyroid: false, pcos: false, glp1: false },
      surgeryNote: "",
      medications: { has: null, text: "" },
      allergies: { has: null, text: "" },
      dislikes: "", vegetarian: null,
      consent: { terms: false, health: false },
      guardian: { name: "", relation: "", phone: "", consent: false }
    };
  }

  function cleanPhoneStr(v) {
    return String(v == null ? "" : v)
      .replace(/[٠-٩]/g, function (d) { return String(d.charCodeAt(0) - 0x0660); })
      .replace(/[۰-۹]/g, function (d) { return String(d.charCodeAt(0) - 0x06F0); })
      .replace(/[\s\-()]/g, "")
      .trim();
  }

  function hasMeaningfulAnswers(ans) {
    if (!ans) return false;
    return Boolean(ans.sex || ans.weightKg || ans.heightCm || ans.goal || ans.activity);
  }

  /* ===== أدوات DOM والأرقام ===== */
  function el(tag, attrs, kids) {
    var e = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      if (k === "text") e.textContent = attrs[k];
      else if (k === "html") e.innerHTML = attrs[k];
      else if (k.indexOf("on") === 0) e.addEventListener(k.slice(2), attrs[k]);
      else e.setAttribute(k, attrs[k]);
    });
    (kids || []).forEach(function (c) { if (c) e.appendChild(typeof c === "string" ? document.createTextNode(c) : c); });
    return e;
  }

  function toNum(v) {
    var s = String(v == null ? "" : v).trim()
      .replace(/[٠-٩]/g, function (d) { return String(d.charCodeAt(0) - 0x0660); })
      .replace(/[۰-۹]/g, function (d) { return String(d.charCodeAt(0) - 0x06F0); })
      .replace(/[٫,]/g, ".");
    if (!s) return NaN;
    var n = Number(s);
    return isFinite(n) ? n : NaN;
  }
  function inRange(n, r) { return n >= r[0] && n <= r[1]; }

  function eligibility(age) {
    if (!Number.isInteger(age)) return "invalid";
    if (age >= CFG.minAge) return "adult";
    if (CFG.guardian.enabled && age >= CFG.guardian.minAge) return "minor";
    return "too_young";
  }

  function storeKey() { return UID ? ("mtz_intake_" + UID) : GUEST_KEY; }
  function save() {
    try {
      sessionStorage.setItem(storeKey(), JSON.stringify({
        a: A,
        i: idx,
        fq: fromQuickFlow,
        pk: selectedPlanKey
      }));
    } catch (e) {}
  }
  function readDraft(key) {
    try {
      var s = JSON.parse(sessionStorage.getItem(key) || "null");
      if (s && s.a) return s;
    } catch (e) {}
    return null;
  }
  function restore() {
    var s = readDraft(storeKey()) || (UID ? readDraft(GUEST_KEY) : null);
    if (s && s.a) {
      A = merge(blank(), s.a);
      if (!A.country) A.country = "SA";
      if (typeof s.fq === "boolean") fromQuickFlow = s.fq;
      if (typeof s.pk === "string") selectedPlanKey = s.pk;
      return typeof s.i === "number" ? s.i : 0;
    }
    return 0;
  }
  function clearStoredDrafts() {
    try {
      sessionStorage.removeItem(GUEST_KEY);
      if (UID) sessionStorage.removeItem("mtz_intake_" + UID);
    } catch (e) {}
  }
  function merge(base, src) {
    Object.keys(base).forEach(function (k) {
      if (!(k in src)) return;
      if (base[k] && typeof base[k] === "object" && src[k] && typeof src[k] === "object") merge(base[k], src[k]);
      else base[k] = src[k];
    });
    return base;
  }

  function updateHeaderAuthUI() {
    var signInBtn = $("headerSignInBtn");
    var accLink = $("headerAccountLink");
    if (signInBtn) signInBtn.classList.toggle("hidden", !!UID);
    if (accLink) accLink.classList.toggle("hidden", !UID);
  }

  /* ===== مكوّنات الإدخال ===== */
  function choices(opts, value, onPick, two) {
    var box = el("div", { class: "choices" + (two ? " two" : "") });
    opts.forEach(function (o) {
      var b = el("button", {
        type: "button", class: "choice", "aria-pressed": String(value === o.value),
        onclick: function () {
          Array.prototype.forEach.call(box.children, function (c) { c.setAttribute("aria-pressed", "false"); });
          b.setAttribute("aria-pressed", "true");
          onPick(o.value);
        }
      }, [el("strong", { text: o.label }), o.hint ? el("small", { text: o.hint }) : null]);
      box.appendChild(b);
    });
    return box;
  }

  function yesNo(question, value, onPick, extra) {
    var wrap = el("div", { class: "yn" });
    wrap.appendChild(el("p", { text: question }));
    var extraBox = extra ? el("div", { class: "extra" + (value === true ? "" : " hidden") }, [extra]) : null;
    wrap.appendChild(choices([{ value: true, label: "نعم" }, { value: false, label: "لا" }], value, function (v) {
      onPick(v);
      if (extraBox) extraBox.classList.toggle("hidden", v !== true);
    }, true));
    if (extraBox) wrap.appendChild(extraBox);
    return wrap;
  }

  function field(label, input) {
    return el("div", {}, [el("label", { for: input.id, text: label }), input]);
  }
  function numInput(id, value, onInput, unit) {
    var i = el("input", { id: id, type: "text", inputmode: "decimal", autocomplete: "off",
      value: value === "" || value == null ? "" : String(value), dir: "ltr",
      placeholder: unit || "", oninput: function () { onInput(i.value); } });
    return i;
  }
  function textArea(id, value, onInput, ph) {
    var t = el("textarea", { id: id, maxlength: String(CFG.limits.textMax), placeholder: ph || "",
      oninput: function () { onInput(t.value); } });
    t.value = value || "";
    return t;
  }

  /* ============================================================
     الخطوات المبسّطة (بدون تكرار أي سؤال من الجزء الأول)
     بعد الأسئلة السريعة: 5 خطوات فقط للمسجّل، أو 6 مع حفظ الحساب للزائر.
     ============================================================ */
  var STEPS = [
    {
      id: "basics",
      title: "بياناتك الأساسية",
      hint: "نحتاجها لحساب احتياجك اليومي بدقة.",
      when: function () { return !fromQuickFlow || editingStepOverride === "basics"; },
      render: function (box) {
        box.appendChild(choices([
          { value: "male", label: "ذكر" },
          { value: "female", label: "أنثى" }
        ], A.sex, function (v) {
          A.sex = v;
          if (v === "male") {
            A.health.pregnancy = false;
            A.health.pcos = false;
          }
        }, true));
        box.appendChild(field("العمر (سنة)", numInput("f_age", A.age, function (v) { A.age = v; }, "مثال: 30")));
        box.appendChild(field("الطول (سم)", numInput("f_h", A.heightCm, function (v) { A.heightCm = v; }, "مثال: 165")));
        box.appendChild(field("الوزن الحالي (كجم)", numInput("f_w", A.weightKg, function (v) { A.weightKg = v; }, "مثال: 80")));
        box.appendChild(el("p", { class: "step-hint", style: "margin:18px 0 6px; font-weight:700;", text: "هدفك:" }));
        box.appendChild(choices([
          { value: "lose", label: "نزول الوزن" },
          { value: "maintain", label: "المحافظة على وزني", hint: "مع جدول أكل ورياضة منتظم" }
        ], A.goal, function (v) { A.goal = v; }, true));
      },
      check: function () {
        if (!A.sex) return "اختر الجنس.";
        var ag = toNum(A.age);
        if (!Number.isInteger(ag) || !inRange(ag, [1, CFG.limits.age[1]])) return "اكتب عمرك بالسنوات.";
        if (!inRange(toNum(A.heightCm), CFG.limits.heightCm)) return "اكتب طولك بالسنتيمتر (بين " + CFG.limits.heightCm[0] + " و" + CFG.limits.heightCm[1] + ").";
        if (!inRange(toNum(A.weightKg), CFG.limits.weightKg)) return "اكتب وزنك بالكيلو (بين " + CFG.limits.weightKg[0] + " و" + CFG.limits.weightKg[1] + ").";
        if (!A.goal) return "اختر هدفك.";
        return null;
      },
      after: function () {
        if (eligibility(toNum(A.age)) === "too_young") { showTooYoung(); return false; }
        return true;
      }
    },
    {
      /* شاشة ولي الأمر — مخفيّة ما دام guardian.enabled = false في الإعداد */
      id: "guardian",
      title: "موافقة ولي الأمر",
      hint: function () { return "لأن عمرك أقل من " + CFG.minAge + " سنة، نحتاج موافقة ولي أمرك، والأخصائي بيتواصل معه."; },
      when: function () { return eligibility(toNum(A.age)) === "minor"; },
      render: function (box) {
        var g = A.guardian;
        box.appendChild(field("اسم ولي الأمر", el("input", { id: "f_gname", type: "text", maxlength: "80", value: g.name,
          oninput: function (e) { g.name = e.target.value; } })));
        box.appendChild(field("صلته بك", el("input", { id: "f_grel", type: "text", maxlength: "40", value: g.relation,
          placeholder: "مثال: الأب", oninput: function (e) { g.relation = e.target.value; } })));
        box.appendChild(field("جوال ولي الأمر", el("input", { id: "f_gphone", type: "tel", maxlength: "25", dir: "ltr",
          value: g.phone, oninput: function (e) { g.phone = e.target.value; } })));
        var cb = el("input", { type: "checkbox", id: "f_gconsent", onchange: function () { g.consent = cb.checked; } });
        cb.checked = g.consent;
        box.appendChild(el("label", { class: "check", for: "f_gconsent" }, [cb,
          el("span", { text: "ولي أمري اطّلع على الخدمة ووافق على اشتراكي ومعالجة بياناتي الصحية." })]));
      },
      check: function () {
        var g = A.guardian;
        if (!g.name.trim() || !g.relation.trim()) return "اكتب اسم ولي الأمر وصلته بك.";
        if (!/^[0-9+\s-]{7,25}$/.test(g.phone.trim())) return "اكتب جوال ولي الأمر.";
        if (!g.consent) return "موافقة ولي الأمر مطلوبة.";
        return null;
      }
    },
    {
      id: "goalDetail",
      title: "هدفك التفصيلي ونشاطك",
      hint: "لنضبط سعراتك وسرعة نزولك بشكل مريح ومناسب ليومك.",
      render: function (box) {
        if (A.goal === "lose") {
          var d = CFG.paceDeficits;
          box.appendChild(el("p", { class: "step-hint", style: "margin:0 0 8px; font-weight:700; color:var(--text-dark);", text: "السرعة اللي تناسبك:" }));
          box.appendChild(choices([
            { value: "slow", label: "هادئ", hint: "نقص تقريبي " + d.slow + " سعرة يومياً — أسهل في الالتزام" },
            { value: "moderate", label: "متوسط", hint: "نقص تقريبي " + d.moderate + " سعرة يومياً" },
            { value: "faster", label: "أسرع", hint: "نقص تقريبي " + d.faster + " سعرة يومياً — يحتاج التزام أعلى" }
          ], A.pace, function (v) { A.pace = v; }));
          box.appendChild(el("p", { class: "muted small", style: "margin:8px 0 12px;", text: "السعرات لا تنزل أبداً تحت الحد الأدنى الآمن مهما كانت السرعة." }));
          box.appendChild(field("الوزن المستهدف (كجم)", numInput("f_t", A.targetKg, function (v) { A.targetKg = v; }, "مثال: 70")));
        }
        box.appendChild(el("p", { class: "step-hint", style: "margin:" + (A.goal === "lose" ? "20px" : "0") + " 0 8px; font-weight:700; color:var(--text-dark);", text: "مستوى نشاطك اليومي:" }));
        box.appendChild(choices([
          { value: "sedentary", label: "خامل", hint: "أغلب يومك جالس، وما تمارس رياضة" },
          { value: "light", label: "خفيف", hint: "مشي أو رياضة خفيفة ١–٣ أيام في الأسبوع" },
          { value: "moderate", label: "متوسط", hint: "رياضة متوسطة ٣–٥ أيام في الأسبوع" },
          { value: "high", label: "عالي", hint: "رياضة قوية ٦–٧ أيام في الأسبوع، أو عمل بدني" }
        ], A.activity, function (v) { A.activity = v; }));
      },
      check: function () {
        if (A.goal === "lose") {
          if (!A.pace) return "اختر السرعة اللي تناسبك.";
          var t = toNum(A.targetKg);
          if (!inRange(t, CFG.limits.weightKg)) return "اكتب الوزن المستهدف بالكيلو.";
          if (!(t < toNum(A.weightKg))) return "الوزن المستهدف لازم يكون أقل من وزنك الحالي (" + toNum(A.weightKg) + " كجم).";
        }
        if (!A.activity) return "اختر مستوى نشاطك.";
        return null;
      }
    },
    {
      id: "healthExtra",
      title: "أسئلة أمان سريعة",
      hint: function () {
        return (fromQuickFlow && !showAllHealthInStep)
          ? "نكمل فقط الأسئلة المتبقية التي لم تظهر لك سابقاً — إجاباتك سرية تماماً."
          : "إجاباتك تساعد في تحديد المسار الآمن لك — وهي سرية تماماً.";
      },
      render: function (box) {
        var h = A.health;
        var askFull = !fromQuickFlow || showAllHealthInStep;
        if (askFull) {
          box.appendChild(yesNo("عندك سكري؟", h.diabetes, function (v) { h.diabetes = v; }));
          box.appendChild(yesNo("عندك ضغط؟", h.hypertension, function (v) { h.hypertension = v; }));
          if (A.sex === "female") {
            box.appendChild(yesNo("أنتِ حامل أو مرضعة حالياً؟", h.pregnancy, function (v) { h.pregnancy = v; }));
          }
        }
        box.appendChild(yesNo("عندك أي مرض في القلب؟", h.heart, function (v) { h.heart = v; }));
        box.appendChild(yesNo("عندك أي مرض في الكلى أو الكبد؟", h.kidneyLiver, function (v) { h.kidneyLiver = v; }));
        box.appendChild(yesNo("سويت قبل عملية في المعدة أو للسمنة؟ (مثل التكميم أو التحويل أو البالون)", h.surgery,
          function (v) { h.surgery = v; },
          field("وش العملية ومتى تقريباً؟ (اختياري)", textArea("f_surg", A.surgeryNote, function (v) { A.surgeryNote = v; }))));
        box.appendChild(yesNo(
          "عانيت حالياً أو سابقاً من اضطراب في الأكل؟ (مثل الشره، أو التقييد الشديد للأكل، أو الاستفراغ بعد الأكل)",
          h.eatingDisorder, function (v) { h.eatingDisorder = v; }));

        if (askFull || A.medications.has !== false) {
          var m = A.medications;
          box.appendChild(yesNo("تستخدم أي أدوية أو إبر حالياً؟", m.has, function (v) { m.has = v; },
            field("وش الأدوية أو الإبر؟", textArea("f_meds", m.text, function (v) { m.text = v; }, "اسم الدواء، وإذا تعرف الجرعة"))));
        }
      },
      check: function () {
        var h = A.health;
        var askFull = !fromQuickFlow || showAllHealthInStep;
        if (askFull) {
          if (h.diabetes === null || h.hypertension === null) return "جاوب على كل الأسئلة.";
          if (A.sex === "female" && h.pregnancy === null) return "جاوبي على سؤال الحمل والرضاعة.";
        }
        if (h.heart === null || h.kidneyLiver === null || h.surgery === null || h.eatingDisorder === null) {
          return "جاوب على كل الأسئلة.";
        }
        if (askFull || A.medications.has !== false) {
          if (A.medications.has === null) return "جاوب على سؤال الأدوية.";
          if (A.medications.has && !A.medications.text.trim()) return "اكتب أسماء الأدوية أو الإبر.";
        }
        return null;
      }
    },
    {
      id: "foodPrefs",
      title: "أكلك وتفضيلاتك",
      hint: "نستخدمها لتنسيق الوجبات المناسبة لذوقك وبلدك.",
      render: function (box) {
        var al = A.allergies;
        if (!A.country) A.country = "SA";
        var s = el("select", { id: "f_country", onchange: function () { A.country = s.value; } });
        COUNTRIES.forEach(function (c) { s.appendChild(el("option", { value: c.code, text: c.name })); });
        s.value = A.country;
        box.appendChild(field("دولتك (لأكلات بلدك الشعبية)", s));

        box.appendChild(yesNo("عندك حساسية من أكلات معيّنة؟", al.has, function (v) { al.has = v; },
          field("وش الأكلات؟", textArea("f_all", al.text, function (v) { al.text = v; }, "مثال: الفول السوداني، الروبيان"))));
        box.appendChild(yesNo("أنت نباتي؟", A.vegetarian, function (v) { A.vegetarian = v; }));
        box.appendChild(field("أكلات ما تحبها (اختياري)",
          textArea("f_dis", A.dislikes, function (v) { A.dislikes = v; }, "مثال: الباذنجان، السمك")));
      },
      check: function () {
        if (!A.country) return "اختر دولتك.";
        if (A.allergies.has === null) return "جاوب على سؤال الحساسية.";
        if (A.allergies.has && !A.allergies.text.trim()) return "اكتب الأكلات اللي عندك منها حساسية.";
        if (A.vegetarian === null) return "جاوب على سؤال النباتي.";
        return null;
      }
    },
    {
      id: "contactConsent",
      title: "بياناتك والموافقة",
      hint: "اكتب اسمك ورقم الواتساب لحفظ خطتك وإشعارك بالتحديثات.",
      render: function (box) {
        box.appendChild(field("الاسم الكريم", el("input", {
          id: "f_name", type: "text", maxlength: "80", autocomplete: "name",
          placeholder: "مثال: محمد العتيبي / سارة",
          value: A.name || "",
          oninput: function (e) { A.name = e.target.value; }
        })));
        box.appendChild(field("رقم الجوال (واتساب)", el("input", {
          id: "f_phone", type: "tel", inputmode: "tel", maxlength: "20", autocomplete: "tel", dir: "ltr",
          placeholder: "05xxxxxxxx",
          value: A.phone || "",
          oninput: function (e) { A.phone = e.target.value; }
        })));

        var c = A.consent;
        function cbox(id, key, kids) {
          var i = el("input", { type: "checkbox", id: id, onchange: function () { c[key] = i.checked; } });
          i.checked = c[key];
          return el("label", { class: "check", for: id, style: "margin-top:12px;" }, [i, el("span", {}, kids)]);
        }
        box.appendChild(el("div", { style: "margin-top:14px; padding-top:12px; border-top:1px solid var(--border);" }, [
          cbox("f_terms", "terms", ["قرأت ", el("a", { href: "/terms", target: "_blank", text: "الشروط والأحكام" }), " وأوافق عليها."]),
          cbox("f_health", "health", ["أوافق على معالجة بياناتي الصحية لغرض إعداد جدولي ومتابعتي، كما هو موضح في ",
            el("a", { href: "/privacy", target: "_blank", text: "سياسة الخصوصية" }), "."])
        ]));
      },
      check: function () {
        if (!A.name || A.name.trim().length < 2) return "اكتب اسمك الكريم.";
        var ph = cleanPhoneStr(A.phone);
        if (!/^\+?[0-9]{7,16}$/.test(ph)) return "اكتب رقم الجوال بشكل صحيح (مثال: 05xxxxxxxx).";
        if (!A.consent.terms) return "الموافقة على الشروط مطلوبة.";
        if (!A.consent.health) return "الموافقة على معالجة البيانات الصحية مطلوبة.";
        return null;
      }
    },
    {
      id: "review",
      title: function () {
        return hasExistingProfile ? "استمارتك المسجّلة — راجع أو عدّل إجاباتك" : "راجع إجاباتك";
      },
      hint: function () {
        return hasExistingProfile
          ? "اضغط «تعديل» بجانب أي إجابة ترغب بتحديثها، ثم احفظ تعديلاتك."
          : "اضغط «تعديل» عند أي إجابة تبي تغيّرها.";
      },
      render: function (box) { box.appendChild(reviewList()); },
      check: function () { return null; },
      next: function () {
        if (!UID) return "التالي: حفظ الطلب";
        if (hasExistingProfile) return "حفظ التعديلات";
        return selectedPlanKey === "starter" ? "تفعيل جدولي المجاني" : "إرسال الاستمارة";
      }
    },
    {
      id: "account",
      when: function () { return !UID; },
      badge: "اكتملت إجاباتك — خطوة أخيرة",
      title: function () {
        if (authStepMode === "signin") return "سجّل دخولك لحفظ طلبك";
        return selectedPlanKey === "starter" ? "احفظ حسابك وافتح جدولك المجاني" : "احفظ طلبك وأرسله للأخصائي";
      },
      hint: function () {
        if (authStepMode === "signin") {
          return "سجّل دخولك بحسابك الحالي لحفظ طلبك (وإذا كانت لديك استمارة سابقة ستظهر لك لتتمكن من استعراضها وتعديلها).";
        }
        return selectedPlanKey === "starter"
          ? "أنشئ حسابك الآن ببريدك الإلكتروني أو عبر Google لتفعيل باقة الانطلاقة المجانية الآلية (أول 3 كجم أو 14 يوماً بدون بطاقة بنكية)."
          : "أنشئ حسابك الآن ببريدك الإلكتروني أو عبر Google لحفظ استمارتك وإرسالها للأخصائي المختار.";
      },
      render: function (box) {
        var isUp = authStepMode === "signup";
        var tabs = el("div", { class: "intake-auth-tabs", role: "tablist" }, [
          el("button", {
            type: "button",
            class: "intake-auth-tab" + (isUp ? " active" : ""),
            text: "إنشاء حساب جديد",
            onclick: function () {
              if (sending || inlineAuthBusy || authStepMode === "signup") return;
              authStepMode = "signup";
              authCreds.pw = "";
              render();
            }
          }),
          el("button", {
            type: "button",
            class: "intake-auth-tab" + (!isUp ? " active" : ""),
            text: "عندي حساب سابق",
            onclick: function () {
              if (sending || inlineAuthBusy || authStepMode === "signin") return;
              authStepMode = "signin";
              authCreds.pw = "";
              render();
            }
          })
        ]);
        box.appendChild(tabs);

        var gBtn = el("button", {
          type: "button",
          id: "btnStepGoogle",
          class: "btn--google-modern",
          html: GOOGLE_SVG + '<span>' + (isUp ? "حفظ الطلب مباشرة عبر Google" : "تسجيل الدخول السريع عبر Google") + '</span>',
          onclick: function () { handleStepGoogleAuth(); }
        });
        box.appendChild(gBtn);

        box.appendChild(el("div", { class: "divider", text: "أو بالبريد الإلكتروني" }));

        var emailInp = el("input", {
          id: "f_auth_email",
          type: "email",
          inputmode: "email",
          autocomplete: "email",
          dir: "ltr",
          placeholder: "name@example.com",
          value: authCreds.email || "",
          oninput: function (e) { authCreds.email = e.target.value; },
          onkeydown: function (e) { if (e.key === "Enter") { e.preventDefault(); onNext(); } }
        });
        box.appendChild(field("البريد الإلكتروني", emailInp));

        var pwInp = el("input", {
          id: "f_auth_pw",
          type: "password",
          autocomplete: isUp ? "new-password" : "current-password",
          dir: "ltr",
          placeholder: isUp ? "٦ أحرف أو أرقام على الأقل" : "••••••••",
          value: authCreds.pw || "",
          oninput: function (e) { authCreds.pw = e.target.value; },
          onkeydown: function (e) { if (e.key === "Enter") { e.preventDefault(); onNext(); } }
        });
        var eyeBtn = el("button", {
          type: "button",
          class: "btn-pw-eye",
          "aria-label": "إظهار أو إخفاء كلمة المرور",
          html: EYE_OPEN_SVG,
          onclick: function () {
            var show = pwInp.type === "password";
            pwInp.type = show ? "text" : "password";
            eyeBtn.innerHTML = show ? EYE_CLOSED_SVG : EYE_OPEN_SVG;
          }
        });
        box.appendChild(el("div", {}, [
          el("label", { for: "f_auth_pw", text: isUp ? "كلمة المرور الجديدة" : "كلمة المرور" }),
          el("div", { class: "pw-field-wrap" }, [pwInp, eyeBtn])
        ]));

        if (!isUp) {
          box.appendChild(el("div", { style: "margin-top:8px; text-align:left;" }, [
            el("button", {
              type: "button",
              class: "link-btn",
              style: "font-size:0.84rem;",
              text: "نسيت كلمة المرور؟",
              onclick: function () {
                var em = (authCreds.email || "").trim();
                if (!em) {
                  $("err").textContent = "اكتب بريدك الإلكتروني أولاً ثم اضغط «نسيت كلمة المرور».";
                  emailInp.focus();
                  return;
                }
                Auth.resetPassword(em).then(function () {
                  $("err").style.color = "var(--ok)";
                  $("err").textContent = "إذا كان البريد مسجّلاً، سيصلك رابط تعيين كلمة مرور جديدة.";
                }).catch(function (err) {
                  $("err").style.color = "";
                  $("err").textContent = authErrText(err);
                });
              }
            })
          ]));
        }

        box.appendChild(el("button", {
          type: "button",
          class: "btn-switch-account-mode",
          text: isUp
            ? "عندك حساب من قبل؟ اضغط هنا لتسجيل دخولك"
            : "ما عندك حساب؟ اضغط هنا لإنشاء حساب جديد",
          onclick: function () {
            if (sending || inlineAuthBusy) return;
            authStepMode = isUp ? "signin" : "signup";
            authCreds.pw = "";
            render();
          }
        }));
      },
      check: function () {
        var em = (authCreds.email || "").trim();
        if (!em || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)) return "اكتب بريدك الإلكتروني بشكل صحيح.";
        if (!authCreds.pw) return "اكتب كلمة المرور.";
        if (authStepMode === "signup" && authCreds.pw.length < 6) {
          return "كلمة المرور الجديدة قصيرة — اكتب ٦ أحرف أو أرقام على الأقل.";
        }
        return null;
      },
      next: function () {
        if (authStepMode === "signin") return "تسجيل الدخول والمتابعة";
        return selectedPlanKey === "starter" ? "إنشاء الحساب وفتح جدولي" : "إنشاء الحساب وإرسال الطلب";
      }
    }
  ];

  function stepIndex(id) {
    for (var i = 0; i < STEPS.length; i++) if (STEPS[i].id === id) return i;
    return 0;
  }
  function visible(i) { var s = STEPS[i]; return !s.when || s.when(); }

  function firstInvalidDataStep() {
    var revIdx = stepIndex("review");
    for (var i = 0; i < revIdx; i++) {
      var st = STEPS[i];
      if (!visible(i)) {
        /* نتحقق أيضاً من صحة خطوة basics حتى لو كانت مخفية بسبب fromQuickFlow */
        if (st.id === "basics" && st.check()) {
          editingStepOverride = "basics";
          return i;
        }
        continue;
      }
      if (st.check()) return i;
      if (st.id === "basics" && eligibility(toNum(A.age)) === "too_young") return i;
    }
    return -1;
  }
  function allDataStepsValid() {
    return firstInvalidDataStep() === -1;
  }

  /* ===== المراجعة ===== */
  var LBL = {
    sex: { male: "ذكر", female: "أنثى" },
    goal: { lose: "نزول الوزن", maintain: "المحافظة على الوزن" },
    pace: { slow: "هادئ", moderate: "متوسط", faster: "أسرع" },
    activity: { sedentary: "خامل", light: "خفيف", moderate: "متوسط", high: "عالي" }
  };
  function yn(v) { return v === true ? "نعم" : v === false ? "لا" : "—"; }
  function countryName(code) {
    for (var i = 0; i < COUNTRIES.length; i++) if (COUNTRIES[i].code === code) return COUNTRIES[i].name;
    return code;
  }
  function reviewList() {
    var h = A.health;
    var rows = [
      ["basics", "الجنس والعمر", (LBL.sex[A.sex] || "—") + "، " + toNum(A.age) + " سنة"],
      ["basics", "الطول والوزن", toNum(A.heightCm) + " سم، " + toNum(A.weightKg) + " كجم"],
      ["goalDetail", "الهدف", (LBL.goal[A.goal] || "—") + (A.goal === "lose" ? " — " + (LBL.pace[A.pace] || "") : "")]
    ];
    if (A.goal === "lose") rows.push(["goalDetail", "الوزن المستهدف", toNum(A.targetKg) + " كجم"]);
    rows.push(["goalDetail", "النشاط", LBL.activity[A.activity] || "—"]);
    rows.push(["healthExtra", "السكري / الضغط / القلب / الكلى والكبد",
      [h.diabetes, h.hypertension, h.heart, h.kidneyLiver].map(yn).join(" / ")]);
    if (A.sex === "female") rows.push(["healthExtra", "حمل أو رضاعة", yn(h.pregnancy)]);
    rows.push(["healthExtra", "عملية سابقة", yn(h.surgery) + (h.surgery && A.surgeryNote ? " — " + A.surgeryNote : "")]);
    rows.push(["healthExtra", "اضطرابات الأكل", yn(h.eatingDisorder)]);
    rows.push(["healthExtra", "الأدوية", A.medications.has ? A.medications.text : "لا"]);
    rows.push(["foodPrefs", "الدولة", countryName(A.country)]);
    rows.push(["foodPrefs", "الحساسية", A.allergies.has ? A.allergies.text : "لا"]);
    rows.push(["foodPrefs", "أكلات ما تحبها", A.dislikes || "—"]);
    rows.push(["foodPrefs", "نباتي", yn(A.vegetarian)]);
    rows.push(["contactConsent", "الاسم والجوال", (A.name || "").trim() + " · " + cleanPhoneStr(A.phone)]);

    var dl = el("dl", { class: "review" });
    rows.forEach(function (r) {
      dl.appendChild(el("dt", {}, [r[1] + " · ", el("button", { type: "button", class: "link-btn edit", text: "تعديل",
        onclick: function () {
          editingFromReview = true;
          if (r[0] === "basics") editingStepOverride = "basics";
          if (r[0] === "healthExtra") showAllHealthInStep = true;
          go(stepIndex(r[0]), true);
        } })]));
      dl.appendChild(el("dd", { text: r[2] }));
    });
    return dl;
  }

  /* ===== التنقّل ===== */
  function firstVisibleIndex() {
    for (var i = 0; i < STEPS.length; i++) if (visible(i)) return i;
    return 0;
  }

  function render() {
    if (!visible(idx)) {
      var prev = nextVisible(idx, -1);
      idx = prev >= 0 ? prev : firstVisibleIndex();
    }
    var s = STEPS[idx];
    var visList = STEPS.filter(function (_, i) { return visible(i); });
    var total = visList.length;
    var pos = STEPS.slice(0, idx + 1).filter(function (_, i) { return visible(i); }).length;
    var pct = total > 0 ? Math.round((pos / total) * 100) : 100;
    $("bar").style.width = pct + "%";
    if ($("stepCounterText")) $("stepCounterText").textContent = "الخطوة " + pos + " من " + total;
    if ($("stepPercentText")) $("stepPercentText").textContent = pct + "%";

    var notice = $("editNotice");
    if (notice) {
      notice.classList.toggle("hidden", !hasExistingProfile);
      var btnJump = $("btnJumpToReview");
      var btnRestart = $("btnRestartStepByStep");
      if (btnJump) btnJump.classList.toggle("hidden", !hasExistingProfile || s.id === "review" || !allDataStepsValid());
      if (btnRestart) btnRestart.classList.toggle("hidden", !hasExistingProfile || s.id !== "review");
    }

    var box = $("step");
    box.innerHTML = "";
    var badge = typeof s.badge === "function" ? s.badge() : s.badge;
    if (badge) box.appendChild(el("div", { class: "intake-ready-banner", text: badge }));
    var title = typeof s.title === "function" ? s.title() : s.title;
    box.appendChild(el("h1", { class: "step-title", text: title }));
    var hint = typeof s.hint === "function" ? s.hint() : s.hint;
    if (hint) box.appendChild(el("p", { class: "step-hint", text: hint }));
    var body = el("div");
    s.render(body);
    box.appendChild(body);

    $("err").style.color = "";
    $("err").textContent = "";

    var btnReturn = $("btnReturnReview");
    if (btnReturn) {
      btnReturn.classList.toggle("hidden", !(editingFromReview && s.id !== "review" && s.id !== "account"));
    }

    var isFirst = (nextVisible(idx, -1) < 0);
    $("back").classList.toggle("hidden", isFirst);
    $("back").disabled = false;
    var nextLabel = typeof s.next === "function" ? s.next() : (s.next || "التالي");
    $("next").textContent = nextLabel;
    $("next").disabled = false;
    window.scrollTo(0, 0);
    var first = box.querySelector("input,select,textarea");
    if (first && !isFirst && window.matchMedia("(min-width: 720px)").matches) first.focus();
  }

  function go(i, push) {
    idx = i;
    save();
    if (push) {
      historyDepth++;
      history.pushState({ step: i }, "");
    }
    render();
  }

  function nextVisible(from, dir) {
    var i = from + dir;
    while (i >= 0 && i < STEPS.length && !visible(i)) i += dir;
    return i;
  }

  function onNext() {
    var s = STEPS[idx];
    $("err").style.color = "";
    var e = s.check();
    if (e) { $("err").textContent = e; return; }
    if (s.after && !s.after()) return;

    if (s.id === "review") {
      if (UID) {
        submit();
      } else {
        go(nextVisible(idx, 1), true);
      }
      return;
    }
    if (s.id === "account") {
      handleAccountStepEmailAuth();
      return;
    }
    var ni = nextVisible(idx, 1);
    if (STEPS[ni] && STEPS[ni].id === "review") {
      editingStepOverride = null;
      showAllHealthInStep = false;
    }
    go(ni, true);
  }

  function onBack() {
    if (sending || inlineAuthBusy) return;
    var prev = nextVisible(idx, -1);
    if (prev < 0) return;
    if (historyDepth > 0) {
      history.back();
    } else {
      idx = prev;
      save();
      history.replaceState({ step: idx }, "");
      render();
    }
  }

  function onReturnToReview() {
    if (sending || inlineAuthBusy) return;
    var s = STEPS[idx];
    var e = s.check();
    if (e) { $("err").textContent = e; return; }
    if (s.after && !s.after()) return;
    editingStepOverride = null;
    showAllHealthInStep = false;
    var bad = firstInvalidDataStep();
    if (bad >= 0) {
      go(bad, true);
    } else {
      go(stepIndex("review"), true);
    }
  }

  window.addEventListener("popstate", function (ev) {
    if (historyDepth > 0) historyDepth--;
    if (ev.state && ev.state.tooYoung) {
      showScreen("tooYoung");
      return;
    }
    if (activeScreen === "tooYoung") {
      showScreen(fromQuickFlow && ev.state && ev.state.fromQuick ? "quickFlow" : "form");
    }
    if (activeScreen === "form") {
      var i = ev.state && typeof ev.state.step === "number" ? ev.state.step : firstVisibleIndex();
      if (i >= 0 && i < STEPS.length) {
        idx = visible(i) ? i : nextVisible(i, -1);
        if (idx < 0) idx = firstVisibleIndex();
        save();
        render();
      }
    }
  });

  /* ===== أقل من السن المسموح ===== */
  function showTooYoung() {
    var cameFromQuick = (activeScreen === "quickFlow");
    showScreen("tooYoung");
    historyDepth++;
    history.pushState({ step: idx, tooYoung: true, fromQuick: cameFromQuick }, "");
  }

  /* ============================================================
     التعامل مع الاستمارة السابقة ودخول الحساب المباشر
     ============================================================ */
  function statusLabelAr(st) {
    if (st === "approved" || st === "delivered") return "معتمدة ومفعّلة ✓";
    if (st === "under_review") return "قيد مراجعة الأخصائي";
    return "تم استلام الطلب وقيد المراجعة";
  }

  function loadExistingProfileForEdit(profileDoc) {
    hasExistingProfile = true;
    existingProfileDoc = profileDoc || {};
    fromQuickFlow = false;
    showAllHealthInStep = true;
    editingStepOverride = null;
    clearStoredDrafts();
    A = merge(blank(), existingProfileDoc.answers || {});
    if (!A.country) A.country = "SA";
    A.consent = { terms: true, health: true };

    var bad = firstInvalidDataStep();
    if (bad === -1) {
      idx = stepIndex("review");
      editingFromReview = true;
    } else {
      idx = bad;
      editingFromReview = false;
    }

    if (existingProfileDoc.specialistSnapshot && existingProfileDoc.specialistSnapshot.id) {
      selectedSpecialist = existingProfileDoc.specialistSnapshot;
      assignmentMode = existingProfileDoc.assignmentMode || "manual";
    }
    renderSpecBar("fullSpecBar", false);
    showScreen("form");
    history.replaceState({ step: idx }, "");
    render();
  }

  function showExistingIntakeChoiceCard(profileDoc) {
    hasExistingProfile = true;
    existingProfileDoc = profileDoc || {};
    var prevAns = existingProfileDoc.answers || {};
    var metaBox = $("existingIntakeMeta");
    if (metaBox) {
      metaBox.innerHTML = "";
      var lines = [];
      if (prevAns.name) lines.push("الاسم المسجّل: " + prevAns.name);
      if (prevAns.weightKg) {
        var goalTxt = prevAns.goal === "lose" ? "نزول الوزن" : (prevAns.goal === "maintain" ? "المحافظة على الوزن" : "");
        lines.push("الوزن في الاستمارة السابقة: " + prevAns.weightKg + " كجم" + (goalTxt ? " (" + goalTxt + ")" : ""));
      }
      lines.push("حالة الطلب الحالي: " + statusLabelAr(existingProfileDoc.status));
      lines.forEach(function (t) { metaBox.appendChild(el("div", { text: t })); });
    }
    if ($("existingIntakeErr")) $("existingIntakeErr").textContent = "";
    showScreen("existingIntakeCard");
  }

  function syncUserDisplayName(user) {
    var trimmed = (A.name || "").trim();
    if (!user || !trimmed) return;
    if (!user.displayName) {
      user.updateProfile({ displayName: trimmed }).catch(function () {});
    }
    firebase.firestore().collection("users").doc(user.uid).set({
      name: user.displayName || trimmed,
      email: user.email || "",
      updated: firebase.firestore.FieldValue.serverTimestamp()
    }, { merge: true }).catch(function () {});
  }

  function afterEndStepAuth(user) {
    UID = user.uid;
    updateHeaderAuthUI();
    syncUserDisplayName(user);

    return firebase.firestore().collection("profiles").doc(user.uid).get().then(function (snap) {
      inlineAuthBusy = false;
      if (snap.exists) {
        sending = false;
        showExistingIntakeChoiceCard(snap.data() || {});
        return;
      }
      submitAnswersForUser(user);
    }).catch(function () {
      inlineAuthBusy = false;
      submitAnswersForUser(user);
    });
  }

  function setAccountStepBusy(busy, label) {
    inlineAuthBusy = busy;
    $("next").disabled = busy;
    $("back").disabled = busy;
    var gBtn = $("btnStepGoogle");
    if (gBtn) gBtn.disabled = busy;
    if (busy && label) {
      $("next").textContent = label;
    } else if (!busy && STEPS[idx]) {
      var nl = STEPS[idx].next;
      $("next").textContent = typeof nl === "function" ? nl() : (nl || "التالي");
    }
  }

  function handleAccountStepEmailAuth() {
    if (sending || inlineAuthBusy) return;
    var bad = firstInvalidDataStep();
    if (bad >= 0) {
      go(bad, true);
      $("err").textContent = STEPS[bad].check() || "أكمل هذه الخطوة أولاً.";
      return;
    }
    var em = (authCreds.email || "").trim();
    var pw = authCreds.pw;
    $("err").style.color = "";
    $("err").textContent = "";

    var isUp = authStepMode === "signup";
    setAccountStepBusy(true, isUp ? "جاري إنشاء الحساب وإرسال طلبك…" : "جاري تسجيل الدخول…");

    var p = isUp
      ? Auth.signUpEmail((A.name || "").trim() || "عميل متوازي", em, pw)
      : Auth.signInEmail(em, pw);

    p.then(function () {
      var u = firebase.auth().currentUser;
      if (!u) throw new Error("no_user");
      return afterEndStepAuth(u);
    }).catch(function (e) {
      setAccountStepBusy(false);
      if (isUp && e && e.code === "auth/email-already-in-use") {
        authStepMode = "signin";
        authCreds.pw = "";
        render();
        $("err").textContent = AUTH_ERRORS["auth/email-already-in-use"];
        var pwField = $("f_auth_pw");
        if (pwField) pwField.focus();
        return;
      }
      $("err").textContent = authErrText(e);
    });
  }

  function handleStepGoogleAuth() {
    if (sending || inlineAuthBusy) return;
    var bad = firstInvalidDataStep();
    if (bad >= 0) {
      go(bad, true);
      $("err").textContent = STEPS[bad].check() || "أكمل هذه الخطوة أولاً.";
      return;
    }
    $("err").style.color = "";
    $("err").textContent = "";
    setAccountStepBusy(true, "جاري المتابعة عبر Google…");

    Auth.signInGoogle().then(function () {
      var u = firebase.auth().currentUser;
      if (!u) throw new Error("no_user");
      return afterEndStepAuth(u);
    }).catch(function (e) {
      setAccountStepBusy(false);
      $("err").textContent = authErrText(e);
    });
  }

  /* ===== بطاقة الدخول السريع / إنشاء الحساب للباقات المدفوعة ===== */
  function renderQuickLoginCard() {
    var isUp = qlMode === "signup";
    var tabUp = $("qlTabSignup");
    var tabIn = $("qlTabSignin");
    if (tabUp) {
      tabUp.classList.toggle("active", isUp);
      tabUp.setAttribute("aria-selected", String(isUp));
    }
    if (tabIn) {
      tabIn.classList.toggle("active", !isUp);
      tabIn.setAttribute("aria-selected", String(!isUp));
    }

    var spName = (selectedSpecialist && selectedSpecialist.name) ? selectedSpecialist.name : "الأخصائي المختار";
    var titleEl = $("qlTitle");
    var subEl = $("qlSubtitle");
    var gText = $("qlGoogleText");
    var pwInp = $("qlPw");
    var forgotWrap = $("qlForgotWrap");
    var subBtn = $("qlSubmit");
    var backBtn = $("qlBackToForm");

    if (pendingPaidPlan) {
      var pLabel = pendingPaidPlan === "intensive" ? "الباقة المكثّفة" : "باقة المتابعة";
      if (titleEl) titleEl.textContent = isUp ? ("أنشئ حسابك لمتابعة الدفع (" + pLabel + ")") : ("سجّل دخولك لمتابعة الدفع (" + pLabel + ")");
      if (subEl) subEl.textContent = "نحفظ اختيارك (" + spName + ") وإجاباتك السريعة، ثم نحوّلك مباشرة للدفع الآمن عبر ميسر.";
      if (gText) gText.textContent = isUp ? "المتابعة بحساب Google نحو الدفع" : "تسجيل الدخول عبر Google نحو الدفع";
      if (subBtn) subBtn.textContent = isUp ? "إنشاء الحساب والمتابعة للدفع" : "تسجيل الدخول والمتابعة للدفع";
      if (backBtn) backBtn.textContent = "← العودة لاختيار الباقة";
    } else {
      if (titleEl) titleEl.textContent = isUp ? "إنشاء حساب جديد" : "تسجيل الدخول لحسابك";
      if (subEl) subEl.textContent = isUp
        ? "أنشئ حسابك الآن لحفظ إجاباتك ومتابعة خطتك في متوازي."
        : "سجّل دخولك لاستعراض استمارتك السابقة وتعديلها، أو لإكمال طلبك على حسابك الحالي.";
      if (gText) gText.textContent = "المتابعة السريعة بحساب Google";
      if (subBtn) subBtn.textContent = isUp ? "إنشاء الحساب" : "تسجيل الدخول";
      if (backBtn) backBtn.textContent = "← العودة";
    }

    if (pwInp) {
      pwInp.setAttribute("autocomplete", isUp ? "new-password" : "current-password");
      pwInp.setAttribute("placeholder", isUp ? "٦ أحرف أو أرقام على الأقل" : "••••••••");
    }
    if (forgotWrap) forgotWrap.classList.toggle("hidden", isUp);
    if ($("qlMsg")) {
      $("qlMsg").textContent = "";
      $("qlMsg").className = "msg";
    }
  }

  function openQuickLogin(opts) {
    if (!$("quickLoginCard")) return;
    var o = opts && typeof opts === "object" ? opts : {};
    qlMode = o.mode === "signup" ? "signup" : "signin";
    pendingPaidPlan = o.paidPlan || null;
    if (activeScreen && activeScreen !== "quickLoginCard" && activeScreen !== "boot") {
      screenBeforeLogin = activeScreen;
    }
    renderQuickLoginCard();
    showScreen("quickLoginCard");
    if ($("qlEmail")) $("qlEmail").focus();
  }

  function closeQuickLogin() {
    if (!$("quickLoginCard")) return;
    pendingPaidPlan = null;
    var target = screenBeforeLogin || "specialistPicker";
    showScreen(target);
    if (target === "form") render();
  }

  function handleQuickLoginSuccess(user) {
    UID = user.uid;
    updateHeaderAuthUI();

    /* إذا جاء من اختيار باقة مدفوعة ⇒ نحفظ submitQuickIntake فوراً ثم ننتقل للدفع */
    if (pendingPaidPlan) {
      var planKey = pendingPaidPlan;
      pendingPaidPlan = null;
      var targetPayUrl = "/account?pay=" + encodeURIComponent(planKey) + "#plans";
      if ($("qlMsg")) {
        $("qlMsg").className = "msg";
        $("qlMsg").textContent = "جاري حفظ اختيارك وتحويلك للدفع الآمن…";
      }
      return firebase.app().functions(REGION).httpsCallable("submitQuickIntake")({
        specialistId: selectedSpecialist ? selectedSpecialist.id : "",
        assignmentMode: assignmentMode,
        quickAnswers: Q
      }).then(function () {
        inlineAuthBusy = false;
        clearQuickState();
        location.href = targetPayUrl;
      }).catch(function () {
        inlineAuthBusy = false;
        location.href = targetPayUrl;
      });
    }

    return firebase.firestore().collection("profiles").doc(user.uid).get().then(function (snap) {
      inlineAuthBusy = false;
      if (snap.exists) {
        var docData = snap.data() || {};
        if (hasMeaningfulAnswers(A)) {
          showExistingIntakeChoiceCard(docData);
        } else {
          loadExistingProfileForEdit(docData);
        }
      } else {
        if (!A.name && user.displayName && !/@/.test(user.displayName)) {
          A.name = user.displayName.trim();
        }
        if (STEPS[idx] && STEPS[idx].id === "account") {
          idx = stepIndex("review");
        }
        save();
        var target = screenBeforeLogin || "specialistPicker";
        showScreen(target);
        if (target === "form") render();
      }
    }).catch(function () {
      inlineAuthBusy = false;
      var target = screenBeforeLogin || "specialistPicker";
      showScreen(target);
      if (target === "form") render();
    });
  }

  function setupQuickLoginEvents() {
    var signInBtn = $("headerSignInBtn");
    if (signInBtn) signInBtn.addEventListener("click", function () { openQuickLogin({ mode: "signin" }); });

    var tabUp = $("qlTabSignup");
    var tabIn = $("qlTabSignin");
    if (tabUp) tabUp.addEventListener("click", function () {
      if (inlineAuthBusy || qlMode === "signup") return;
      qlMode = "signup";
      renderQuickLoginCard();
    });
    if (tabIn) tabIn.addEventListener("click", function () {
      if (inlineAuthBusy || qlMode === "signin") return;
      qlMode = "signin";
      renderQuickLoginCard();
    });

    var backBtn = $("qlBackToForm");
    if (backBtn) backBtn.addEventListener("click", function () {
      if (!inlineAuthBusy) closeQuickLogin();
    });

    var qlTogglePw = $("qlTogglePw");
    var qlPw = $("qlPw");
    if (qlTogglePw && qlPw) {
      qlTogglePw.addEventListener("click", function () {
        var show = qlPw.type === "password";
        qlPw.type = show ? "text" : "password";
        qlTogglePw.innerHTML = show ? EYE_CLOSED_SVG : EYE_OPEN_SVG;
      });
    }

    var qlForgot = $("qlForgot");
    if (qlForgot) {
      qlForgot.addEventListener("click", function () {
        var em = ($("qlEmail").value || "").trim();
        if (!em) {
          $("qlMsg").className = "msg err";
          $("qlMsg").textContent = "اكتب بريدك الإلكتروني أولاً ثم اضغط «نسيت كلمة المرور».";
          return;
        }
        Auth.resetPassword(em).then(function () {
          $("qlMsg").className = "msg ok";
          $("qlMsg").textContent = "إذا كان البريد مسجّلاً، سيصلك رابط لتعيين كلمة مرور جديدة.";
        }).catch(function (e) {
          $("qlMsg").className = "msg err";
          $("qlMsg").textContent = authErrText(e);
        });
      });
    }

    function runQuickAuth(promise, isSignupAttempt) {
      if (inlineAuthBusy) return;
      inlineAuthBusy = true;
      $("qlSubmit").disabled = true;
      $("qlGoogle").disabled = true;
      $("qlMsg").className = "msg";
      $("qlMsg").textContent = pendingPaidPlan
        ? "جاري التحقق من الحساب وحفظ طلبك…"
        : "جاري تسجيل الدخول وفحص استمارتك…";
      promise.then(function () {
        var u = firebase.auth().currentUser;
        if (!u) throw new Error("no_user");
        return handleQuickLoginSuccess(u);
      }).catch(function (e) {
        inlineAuthBusy = false;
        if (isSignupAttempt && e && e.code === "auth/email-already-in-use") {
          qlMode = "signin";
          if ($("qlPw")) $("qlPw").value = "";
          renderQuickLoginCard();
          $("qlMsg").className = "msg err";
          $("qlMsg").textContent = AUTH_ERRORS["auth/email-already-in-use"];
          if ($("qlPw")) $("qlPw").focus();
          return;
        }
        $("qlMsg").className = "msg err";
        $("qlMsg").textContent = authErrText(e);
      }).then(function () {
        $("qlSubmit").disabled = false;
        $("qlGoogle").disabled = false;
      });
    }

    var qlGoogle = $("qlGoogle");
    if (qlGoogle) {
      qlGoogle.addEventListener("click", function () {
        runQuickAuth(Auth.signInGoogle(), false);
      });
    }

    var qlForm = $("qlForm");
    if (qlForm) {
      qlForm.addEventListener("submit", function (ev) {
        ev.preventDefault();
        var em = ($("qlEmail").value || "").trim();
        var pw = $("qlPw").value || "";
        var isUp = qlMode === "signup";
        if (!em || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)) {
          $("qlMsg").className = "msg err";
          $("qlMsg").textContent = "اكتب بريدك الإلكتروني بشكل صحيح.";
          return;
        }
        if (!pw) {
          $("qlMsg").className = "msg err";
          $("qlMsg").textContent = "اكتب كلمة المرور.";
          return;
        }
        if (isUp && pw.length < 6) {
          $("qlMsg").className = "msg err";
          $("qlMsg").textContent = "كلمة المرور قصيرة — اكتب ٦ أحرف أو أرقام على الأقل.";
          return;
        }
        runQuickAuth(isUp ? Auth.signUpEmail("عميل متوازي", em, pw) : Auth.signInEmail(em, pw), isUp);
      });
    }

    var btnLoadExisting = $("btnLoadExistingIntake");
    if (btnLoadExisting) {
      btnLoadExisting.addEventListener("click", function () {
        if (sending) return;
        loadExistingProfileForEdit(existingProfileDoc);
      });
    }

    var btnUseNew = $("btnUseNewGuestAnswers");
    if (btnUseNew) {
      btnUseNew.addEventListener("click", function () {
        if (sending) return;
        var u = firebase.auth().currentUser;
        if (!u) return;
        var bad = firstInvalidDataStep();
        if (bad >= 0) {
          showScreen("form");
          go(bad, true);
          return;
        }
        btnUseNew.disabled = true;
        btnUseNew.textContent = "جاري تحديث وإرسال استمارتك…";
        if (btnLoadExisting) btnLoadExisting.disabled = true;
        submitAnswersForUser(u, function (errMsg) {
          btnUseNew.disabled = false;
          btnUseNew.textContent = "تحديث استمارتي بالإجابات التي عبّأتها الآن";
          if (btnLoadExisting) btnLoadExisting.disabled = false;
          if ($("existingIntakeErr")) $("existingIntakeErr").textContent = errMsg || "تعذّر التحديث، حاول مجدداً.";
        });
      });
    }

    var btnJump = $("btnJumpToReview");
    if (btnJump) {
      btnJump.addEventListener("click", function () {
        if (allDataStepsValid()) {
          editingStepOverride = null;
          showAllHealthInStep = false;
          go(stepIndex("review"), true);
        }
      });
    }
    var btnRestart = $("btnRestartStepByStep");
    if (btnRestart) {
      btnRestart.addEventListener("click", function () {
        editingFromReview = true;
        editingStepOverride = "basics";
        showAllHealthInStep = true;
        go(firstVisibleIndex(), true);
      });
    }
  }

  /* ===== الإرسال ===== */
  var ERR_STEP = {
    name: "contactConsent", phone: "contactConsent",
    country: "foodPrefs",
    sex: "basics", age: "basics", heightCm: "basics", weightKg: "basics", goal: "basics",
    pace: "goalDetail", targetKg: "goalDetail", targetKg_not_lower: "goalDetail", activity: "goalDetail",
    "health.diabetes": "healthExtra", "health.hypertension": "healthExtra", "health.heart": "healthExtra",
    "health.kidneyLiver": "healthExtra", "health.pregnancy": "healthExtra", "health.surgery": "healthExtra",
    surgeryNote: "healthExtra", "health.eatingDisorder": "healthExtra",
    medications: "healthExtra", "medications.text": "healthExtra",
    allergies: "foodPrefs", "allergies.text": "foodPrefs",
    dislikes: "foodPrefs", vegetarian: "foodPrefs",
    "consent.terms": "contactConsent", "consent.health": "contactConsent"
  };

  function payload() {
    var h = A.health;
    var out = {
      name: (A.name || "").trim(), phone: cleanPhoneStr(A.phone),
      country: A.country || "SA", sex: A.sex, age: toNum(A.age),
      heightCm: toNum(A.heightCm), weightKg: toNum(A.weightKg),
      goal: A.goal, pace: A.goal === "lose" ? A.pace : null,
      targetKg: A.goal === "lose" ? toNum(A.targetKg) : null,
      activity: A.activity,
      health: {
        diabetes: h.diabetes, hypertension: h.hypertension, heart: h.heart, kidneyLiver: h.kidneyLiver,
        pregnancy: A.sex === "female" ? h.pregnancy : false,
        surgery: h.surgery, eatingDisorder: h.eatingDisorder,
        thyroid: !!h.thyroid, pcos: A.sex === "female" ? !!h.pcos : false, glp1: !!h.glp1
      },
      surgeryNote: h.surgery ? A.surgeryNote.trim() : "",
      medications: { has: A.medications.has, text: A.medications.has ? A.medications.text.trim() : "" },
      allergies: { has: A.allergies.has, text: A.allergies.has ? A.allergies.text.trim() : "" },
      dislikes: A.dislikes.trim(),
      vegetarian: A.vegetarian,
      consent: { terms: A.consent.terms, health: A.consent.health }
    };
    if (eligibility(out.age) === "minor") {
      out.guardian = { name: A.guardian.name.trim(), relation: A.guardian.relation.trim(),
                       phone: A.guardian.phone.trim(), consent: A.guardian.consent };
    }
    return out;
  }

  /* ===== حساب السعرات والفرز في المتصفح (احتياط عند غياب الدالة السحابية) ===== */
  function bmiOf(weightKg, heightCm) {
    var m = heightCm / 100;
    return Math.round((weightKg / (m * m)) * 10) / 10;
  }

  function bmrMifflin(sex, weightKg, heightCm, age) {
    return 10 * weightKg + 6.25 * heightCm - 5 * age + (sex === "male" ? 5 : -161);
  }

  function computeClientCalc(a, cfg) {
    var bmr = bmrMifflin(a.sex, a.weightKg, a.heightCm, a.age);
    var tdee = bmr * (cfg.activityFactors ? cfg.activityFactors[a.activity] : 1.375);
    var deficit = a.goal === "lose" ? (cfg.paceDeficits ? cfg.paceDeficits[a.pace] : 500) : (cfg.maintainDeficit || 0);
    var raw = tdee - deficit;
    var minKcal = (cfg.minCalories && cfg.minCalories[a.sex]) || (a.sex === "male" ? 1500 : 1200);
    var floored = Math.max(raw, minKcal);
    var step = cfg.roundKcalTo || 50;
    var kcal = Math.round(floored / step) * step;
    if (kcal < minKcal) kcal = Math.ceil(minKcal / step) * step;

    var grams = {};
    var macros = (cfg.macros) || { protein: 0.25, carbs: 0.45, fat: 0.30 };
    var kcalPerGram = (cfg.kcalPerGram) || { protein: 4, carbs: 4, fat: 9 };
    ["protein", "carbs", "fat"].forEach(function (k) {
      grams[k] = Math.round((kcal * macros[k]) / kcalPerGram[k]);
    });

    return {
      kcal: kcal,
      macros: grams,
      bmr: Math.round(bmr),
      tdee: Math.round(tdee),
      deficit: deficit,
      raisedToMin: raw < minKcal,
      minKcal: minKcal,
      bmi: bmiOf(a.weightKg, a.heightCm),
      targetBmi: a.targetKg ? bmiOf(a.targetKg, a.heightCm) : null,
      configVersion: cfg.version || "1.0"
    };
  }

  function computeClientTriage(a, calc, cfg, elig) {
    var reasons = [];
    var healthKeys = ["diabetes", "hypertension", "heart", "kidneyLiver", "pregnancy", "surgery", "eatingDisorder"];
    healthKeys.forEach(function (k) {
      if (a.health && a.health[k]) reasons.push(k);
    });
    if (a.medications && a.medications.has) reasons.push("medications");
    if (elig === "minor") reasons.push("minor");
    var bmiCfg = cfg.bmi || { reviewBelow: 18.5, reviewAtOrAbove: 35, targetBelow: 18.5 };
    if (calc.bmi < bmiCfg.reviewBelow) reasons.push("bmi_low");
    if (calc.bmi >= bmiCfg.reviewAtOrAbove) reasons.push("bmi_high");
    if (calc.targetBmi !== null && calc.targetBmi < bmiCfg.targetBelow) reasons.push("target_bmi_low");
    return { flagged: reasons.length > 0, reasons: reasons };
  }

  function resetSubmitButtons() {
    sending = false;
    inlineAuthBusy = false;
    $("next").disabled = false;
    $("back").disabled = false;
    var gBtn = $("btnStepGoogle");
    if (gBtn) gBtn.disabled = false;
    if (STEPS[idx]) {
      var nl = STEPS[idx].next;
      $("next").textContent = typeof nl === "function" ? nl() : (nl || "التالي");
    }
  }

  function submit() {
    if (sending) return;
    var user = firebase.auth().currentUser;
    if (!user) {
      UID = null;
      updateHeaderAuthUI();
      go(stepIndex("account"), true);
      return;
    }
    submitAnswersForUser(user);
  }

  function submitAnswersForUser(user, onErrorCb) {
    sending = true;
    $("next").disabled = true;
    $("back").disabled = true;
    $("next").textContent = "جاري حفظ وإرسال طلبك…";
    $("err").textContent = "";

    var answersPayload = payload();
    var callData = { answers: answersPayload };
    if (selectedSpecialist && selectedSpecialist.id) {
      callData.specialistId = selectedSpecialist.id;
      callData.assignmentMode = assignmentMode;
    }

    firebase.app().functions(REGION).httpsCallable("submitIntake")(callData)
      .then(function () {
        clearStoredDrafts();
        clearQuickState();
        location.replace("/summary");
      })
      .catch(function (e) {
        var d = (e && e.details) || {};
        if (d.code === "age_not_eligible") {
          resetSubmitButtons();
          showTooYoung();
          return;
        }
        if (d.code === "locked") {
          resetSubmitButtons();
          var lockMsg = "طلبك قيد المراجعة حالياً — لتعديل بياناتك تواصل مع الأخصائي.";
          if (onErrorCb) { onErrorCb(lockMsg); return; }
          $("err").innerHTML = "";
          $("err").appendChild(el("span", {}, [lockMsg + " ",
            el("a", { href: "/summary", text: "شوف حالة طلبك" })]));
          return;
        }
        if (d.errors && Array.isArray(d.errors) && d.errors.length) {
          resetSubmitButtons();
          var targetStepId = ERR_STEP[d.errors[0]];
          if (targetStepId === "basics") editingStepOverride = "basics";
          if (targetStepId === "healthExtra") showAllHealthInStep = true;
          showScreen("form");
          if (targetStepId) go(stepIndex(targetStepId), true);
          $("err").textContent = "يرجى مراجعة البيانات في هذه الخطوة وإكمالها بشكل صحيح.";
          return;
        }

        console.warn("[متوازي] دالة السحابة غير متاحة، جاري الحفظ المباشر في قاعدة البيانات:", e);
        directFirestoreSave(user, answersPayload, onErrorCb);
      });
  }

  function directFirestoreSave(user, p, onErrorCb) {
    try {
      var calc = computeClientCalc(p, CFG || {});
      var tri = computeClientTriage(p, calc, CFG || {}, eligibility(p.age));
      var now = firebase.firestore.FieldValue.serverTimestamp();
      var db = firebase.firestore();
      var docRef = db.collection("profiles").doc(user.uid);

      var writePromise;
      if (hasExistingProfile && existingProfileDoc && (existingProfileDoc.status || "received") === "received") {
        writePromise = docRef.update({
          answers: p,
          consent: { terms: true, health: true, version: "v1-2026-11", at: now },
          updatedAt: now
        });
      } else {
        var profileDoc = {
          uid: user.uid,
          answers: p,
          calc: calc,
          triage: tri,
          intakeStage: "full",
          status: "received",
          consent: { terms: true, health: true, version: "v1-2026-11", at: now },
          createdAt: now,
          updatedAt: now
        };
        if (selectedSpecialist && selectedSpecialist.id) {
          profileDoc.specialistId = selectedSpecialist.id;
          profileDoc.assignmentMode = assignmentMode;
          profileDoc.specialistSnapshot = specSnapshot(selectedSpecialist);
        }
        writePromise = docRef.set(profileDoc);
      }

      writePromise
        .then(function () {
          return db.collection("weights").doc(user.uid).collection("entries").doc("intake").set({
            weightKg: p.weightKg,
            source: "intake",
            date: now
          }).catch(function () {});
        })
        .then(function () {
          clearStoredDrafts();
          clearQuickState();
          location.replace("/summary");
        })
        .catch(function (err) {
          console.error("[متوازي] خطأ عند حفظ الاستمارة في فايرستور:", err);
          resetSubmitButtons();
          var msg = (err && err.code === "permission-denied")
            ? "تعذّر حفظ التعديل حالياً — تأكد من اتصال الإنترنت أو تواصل مع الدعم."
            : "تعذّر الإرسال، تأكد من اتصال الإنترنت وحاول مرة ثانية.";
          if (onErrorCb) onErrorCb(msg);
          else $("err").textContent = msg;
        });
    } catch (ex) {
      console.error("[متوازي] استثناء أثناء إعداد البيانات:", ex);
      resetSubmitButtons();
      var fallbackMsg = "حدث خطأ غير متوقع، حاول مرة ثانية.";
      if (onErrorCb) onErrorCb(fallbackMsg);
      else $("err").textContent = fallbackMsg;
    }
  }

  /* ===== التشغيل ===== */
  function fail(msg) {
    $("boot").className = "msg err";
    $("boot").textContent = msg;
  }

  function loadConfig() {
    return Promise.all([
      fetch("/config/nutrition.json", { cache: "no-cache" }).then(function (r) { if (!r.ok) throw r; return r.json(); }),
      fetch("/config/countries.json", { cache: "no-cache" }).then(function (r) { if (!r.ok) throw r; return r.json(); })
    ]).then(function (res) { CFG = res[0]; COUNTRIES = res[1]; });
  }

  function startForm(prefill, opts) {
    var o = opts && typeof opts === "object" ? opts : {};
    if (prefill) {
      clearStoredDrafts();
      A = merge(blank(), prefill);
      if (!A.country) A.country = "SA";
      A.consent = { terms: true, health: true };
      fromQuickFlow = false;
      idx = allDataStepsValid() ? stepIndex("review") : firstVisibleIndex();
    } else if (o.fromQuick) {
      fromQuickFlow = true;
      editingStepOverride = null;
      showAllHealthInStep = false;
      idx = stepIndex("goalDetail");
      save();
    } else {
      var i = restore();
      if (i < 0 || i >= STEPS.length || !visible(i)) i = firstVisibleIndex();
      if ((STEPS[i].id === "review" || STEPS[i].id === "account") && !allDataStepsValid()) {
        i = firstInvalidDataStep();
        if (i < 0) i = firstVisibleIndex();
      }
      idx = i;
    }
    history.replaceState({ step: idx }, "");
    showScreen("form");
    render();
  }

  function start() {
    if (!window.Auth || !Auth.ready) { fail("الخدمة غير متاحة حالياً."); return; }
    setupQuickLoginEvents();

    var cfgPromise = loadConfig();
    var specPromise = loadSpecialists();
    var params = new URLSearchParams(location.search);
    var wantEdit = params.get("edit") === "1";
    var wantFull = params.get("stage") === "full";
    var preSpecId = (params.get("specialist") || "").trim();
    var wantAutoMode = params.get("mode") === "auto";
    var begun = false;

    function launchInitialPickerOrPreselected() {
      if (preSpecId) {
        var matched = (specialistsList || []).find(function (x) {
          return x.id === preSpecId || x.slug === preSpecId;
        });
        if (matched && isSpecAccepting(matched)) {
          selectedSpecialist = specSnapshot(matched);
          assignmentMode = "manual";
          quickStep = 0;
          saveQuickState();
          openQuickFlow();
          return;
        }
        openSpecialistPicker();
        if (matched && !isSpecAccepting(matched) && $("specErr")) {
          $("specErr").textContent = matched.name + " مكتمل أو غير متاح حالياً — يمكنك اختيار أخصائي آخر متاح.";
        }
        return;
      }
      if (wantAutoMode) {
        openSpecialistPicker();
        handleAutoAssign();
        return;
      }
      openSpecialistPicker();
    }

    if ($("btnAutoAssign")) $("btnAutoAssign").addEventListener("click", handleAutoAssign);
    if ($("btnSpecSignIn")) $("btnSpecSignIn").addEventListener("click", function () { openQuickLogin({ mode: "signin" }); });
    if ($("quickNext")) $("quickNext").addEventListener("click", onQuickNext);
    if ($("quickBack")) $("quickBack").addEventListener("click", onQuickBack);

    Auth.onChange(function (u) {
      if (inlineAuthBusy) return;
      if (begun) {
        UID = u ? u.uid : null;
        updateHeaderAuthUI();
        return;
      }
      begun = true;
      UID = u ? u.uid : null;
      updateHeaderAuthUI();

      /* 1 — زائر غير مسجّل دخول */
      if (!u) {
        Promise.all([cfgPromise, specPromise]).then(function () {
          if (wantEdit) {
            startForm(null);
            openQuickLogin({ mode: "signin" });
            return;
          }
          if (wantFull) {
            var restored = restoreQuickState();
            if (restored && Q.goal && Q.sex) applyQuickAnswersToFullForm();
            renderSpecBar("fullSpecBar", true);
            startForm(null, restored && Q.goal && Q.sex ? { fromQuick: true } : null);
            return;
          }
          launchInitialPickerOrPreselected();
        }).catch(function (err) {
          console.error("[متوازي] فشل تحميل إعداد الاستمارة:", err);
          fail("تعذّر التحميل، حدّث الصفحة.");
        });
        return;
      }

      /* 2 — مستخدم مسجّل دخول مسبقاً */
      Promise.all([
        cfgPromise,
        specPromise,
        firebase.firestore().collection("profiles").doc(u.uid).get()
      ]).then(function (res) {
        var snap = res[2];
        if (snap.exists) {
          var p = snap.data() || {};
          if (p.specialistSnapshot && p.specialistSnapshot.id) {
            selectedSpecialist = p.specialistSnapshot;
            assignmentMode = p.assignmentMode || "manual";
          }
          renderSpecBar("fullSpecBar", false);
          if (wantFull && p.intakeStage === "quick") {
            if (p.quickAnswers) {
              Q = merge(blankQuick(), p.quickAnswers);
              applyQuickAnswersToFullForm();
              startForm(null, { fromQuick: true });
            } else {
              startForm(null);
            }
            return;
          }
          var guestDraft = readDraft(GUEST_KEY);
          if (guestDraft && hasMeaningfulAnswers(guestDraft.a) && !wantEdit) {
            A = merge(blank(), guestDraft.a);
            showExistingIntakeChoiceCard(p);
          } else {
            loadExistingProfileForEdit(p);
          }
        } else {
          if (wantFull) {
            var restored2 = restoreQuickState();
            if (restored2 && Q.goal && Q.sex) applyQuickAnswersToFullForm();
            renderSpecBar("fullSpecBar", true);
            startForm(null, restored2 && Q.goal && Q.sex ? { fromQuick: true } : null);
            return;
          }
          launchInitialPickerOrPreselected();
        }
      }).catch(function (err) {
        console.error("[متوازي] فشل تحميل الملف الشخصي:", err);
        fail("تعذّر التحميل، حدّث الصفحة.");
      });
    });
  }

  $("next").addEventListener("click", onNext);
  $("back").addEventListener("click", onBack);
  if ($("btnReturnReview")) $("btnReturnReview").addEventListener("click", onReturnToReview);
  window.addEventListener("load", start);
})();
