/* ==========================================================
   أكاديمية صبرة تك — نظام اختبارات الاعتماد الفني
   المرجع: دليل الاعتماد الفني الموحد (الإصدار الأول المدمج)
   ========================================================== */
(function () {
  'use strict';

  /* ---------- الإعدادات ---------- */
  var DEFAULT_SUPERVISOR_PIN = '1234';      // غيّره من لوحة المشرف بعد أول دخول
  var STORE_KEY = 'sabraTek.assessment.v1';
  var LETTERS = ['أ', 'ب', 'ج', 'د'];
  var BANK = window.SABRA_BANK;
  var SEALED = JSON.parse(decodeURIComponent(escape(atob(window.SABRA_SEALED))));
  var LEVELS = {};
  BANK.levels.forEach(function (l) { LEVELS[l.code] = l; });
  var ORDER = ['M1', 'M2', 'M3', 'C1', 'C2', 'C3', 'L4', 'L5'];

  /* ---------- التخزين ---------- */
  function load() {
    try {
      var s = JSON.parse(localStorage.getItem(STORE_KEY));
      if (s && s.techs) return s;
    } catch (e) { /* ignore */ }
    return { techs: {}, current: null, pin: DEFAULT_SUPERVISOR_PIN };
  }
  var state = load();
  if (!state.pin) state.pin = DEFAULT_SUPERVISOR_PIN;

  /* وضع التخزين: محلي (هذا الجهاز) أو سحابي مشترك عند النشر كرابط على claude.ai */
  var cloud = null;            // { db, uid, isOwner }
  var DEFAULT_SUP_PHONE = '966509001537';
  var DEFAULT_TECH_LINK = 'https://mohamed243913.github.io/-/academy/assessment.html';
  var cloudNote = '';
  var writeTimers = {}, writeChains = {}, indexWritten = false;
  var CUR_KEY = 'sabraTek.assessment.current';
  function hashId(s) {
    var h = 0x811c9dc5;
    for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0; }
    return 't' + h.toString(16) + s.length.toString(36);
  }
  function techBody(t) {
    var o = {};
    Object.keys(t).forEach(function (k) { if (k.charAt(0) !== '_') o[k] = t[k]; });
    return o;
  }
  function cloudWrite(t) {
    if (t._remote) return;
    var path = 'results/' + t._uid + '/techs/' + t._doc;
    var body = techBody(t), json = JSON.stringify(body);
    if (json === t._last) return;
    clearTimeout(writeTimers[path]);
    writeTimers[path] = setTimeout(function () {
      var latest = JSON.stringify(techBody(t));
      if (latest === t._last) return;
      writeChains[path] = (writeChains[path] || Promise.resolve()).then(function () {
        var p = Promise.resolve();
        if (t._uid === cloud.uid && !indexWritten) {
          p = cloud.db.doc('results/' + cloud.uid).set({ updated: Date.now() }).then(function () { indexWritten = true; });
        }
        return p.then(function () { return cloud.db.doc(path).set(JSON.parse(latest)); })
          .then(function () { t._last = latest; });
      }).catch(function (e) {
        if (e && e.code === 'invalid_argument') {
          cloudNote = 'لا تملك صلاحية الحفظ المشترك على هذا الرابط — النتائج محفوظة على هذا الجهاز فقط. اطلب من المشرف مشاركة الرابط معك بصلاحية «Contributor».';
          var techs = state.techs; cloud = null; state = load(); state.techs = Object.assign(state.techs, techs);
          saveLocal(); render();
        } else {
          showToast('تعذّر الحفظ في السحابة مؤقتاً — ستُعاد المحاولة عند الإجابة التالية.');
        }
      });
    }, 500);
  }
  function saveLocal() {
    try {
      var copy = Object.assign({}, state, { techs: {} });
      Object.keys(state.techs).forEach(function (k) { if (!state.techs[k]._remote) copy.techs[k] = state.techs[k]; });
      localStorage.setItem(STORE_KEY, JSON.stringify(copy));
    }
    catch (e) { /* storage unavailable */ }
  }
  function save() {
    if (!cloud) { saveLocal(); return; }
    try { localStorage.setItem(CUR_KEY, state.current || ''); } catch (e) { /* ignore */ }
    Object.keys(state.techs).forEach(function (k) { cloudWrite(state.techs[k]); });
  }
  function showToast(msg) {
    modal('<h3>تنبيه</h3><p>' + esc(msg) + '</p><button class="btn btn-primary" data-x>حسناً</button>', function (m, close) {
      m.querySelector('[data-x]').onclick = close;
    });
  }
  function withTimeout(p, ms) {
    return Promise.race([p, new Promise(function (_, rej) { setTimeout(function () { rej({ code: 'timeout' }); }, ms); })]);
  }
  function ingest(uid, snap) {
    snap.docs.forEach(function (d) {
      var key = uid + '|' + d.id, ex = state.techs[key];
      if (ex && ex._last !== undefined && JSON.stringify(techBody(ex)) !== ex._last) return; // local unsaved changes win
      var body = JSON.parse(JSON.stringify(d.data()));
      body._uid = uid; body._doc = d.id; body._last = JSON.stringify(techBody(body));
      state.techs[key] = body;
    });
  }
  /* ---------- مزامنة الرابط العام مع Supabase ---------- */
  var SB_URL = 'https://ykkblbvbhowuqlaowayk.supabase.co';
  var SB_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Inlra2JsYnZiaG93dXFsYW93YXlrIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTQ3NDU2NjYsImV4cCI6MjExMDMyMTY2Nn0.6fszTN5dpSAIf0MjLNoE3kzZrMWIXRb2CcuyLlBrFfg';
  var SB_PROJECT = 'ykkblbvbhowuqlaowayk';
  var DEV_KEY = 'sabraTek.assessment.device', APPLIED_KEY = 'sabraTek.assessment.applied';
  function isPublic() { return !(window.claude && typeof window.claude.use === 'function') && /^https?:$/.test(location.protocol); }
  function deviceId() {
    var id = null;
    try { id = localStorage.getItem(DEV_KEY); } catch (e) { /* ignore */ }
    if (!id || !/^[0-9a-f-]{36}$/.test(id)) {
      id = (window.crypto && crypto.randomUUID) ? crypto.randomUUID() :
        'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) { var r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3 | 8)).toString(16); });
      try { localStorage.setItem(DEV_KEY, id); } catch (e) { /* ignore */ }
    }
    return id;
  }
  function techKeyOf(t) { return hashId(t.name.trim().replace(/\s+/g, ' ').toLowerCase()); }
  function sbRpc(fn, body) {
    return fetch(SB_URL + '/rest/v1/rpc/' + fn, {
      method: 'POST',
      headers: { 'apikey': SB_KEY, 'Authorization': 'Bearer ' + SB_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    }).then(function (r) { if (!r.ok) throw new Error('http ' + r.status); return r.json(); });
  }
  function pushAttempt(t, code, ai) {
    var att = lvState(t, code).attempts[ai];
    return sbRpc('academy_submit', { p: {
      device_id: deviceId(), tech_key: techKeyOf(t), name: t.name, emp: t.emp || '', phone: t.phone || '',
      level: code, attempt_no: ai + 1, attempt_date: att.date, started: att.started || '',
      score: att.score == null ? '' : att.score, mcq_pts: att.mcqPts, correct: att.correct, wrong: att.wrong,
      decision: att.decision, answers: att.answers, open_answers: att.open || {},
      limit_min: att.limitMin || '', timed_out: !!att.timedOut
    } }).then(function () { att.synced = true; save(); });
  }
  /* تتبّع حالة الفني لحظياً (مسجّل / يختبر الآن / سلّم) */
  var lastPing = 0, pingTimer = null;
  function pingPresence(t, st) {
    if (!isPublic() || !t) return;
    var d = t.draft, lastLv = null;
    if (!d) ORDER.forEach(function (c) { var s = t.levels[c]; if (s && s.attempts.length) { var a = s.attempts[s.attempts.length - 1]; if (!lastLv || a.date > lastLv.date) lastLv = { code: c, date: a.date }; } });
    st = st || (d ? 'in_progress' : (lastLv ? 'submitted' : 'registered'));
    var L = d ? LEVELS[d.code] : null;
    var p = { device_id: deviceId(), tech_key: techKeyOf(t), name: t.name, emp: t.emp || '', phone: t.phone || '', state: st,
      level: d ? d.code : (lastLv ? lastLv.code : ''), started: d ? d.started : '', limit_min: d ? (d.limit || limitMin(d.code)) : '',
      answered: d ? L.questions.filter(function (q) { return isAnswered(d, q); }).length : '', total: d ? L.questions.length : '' };
    lastPing = Date.now(); clearTimeout(pingTimer); pingTimer = null;
    sbRpc('academy_ping', { p: p }).catch(function () { /* offline */ });
  }
  function pingSoon() {
    if (!isPublic()) return;
    var wait = 30000 - (Date.now() - lastPing);
    if (wait <= 0) return pingPresence(curTech());
    if (!pingTimer) pingTimer = setTimeout(function () { pingTimer = null; pingPresence(curTech()); }, wait);
  }

  function syncPublic() {
    if (!isPublic()) return Promise.resolve();
    var jobs = [];
    Object.keys(state.techs).forEach(function (k) {
      var t = state.techs[k];
      ORDER.forEach(function (c) {
        var s = t.levels[c]; if (!s) return;
        s.attempts.forEach(function (a, i) { if (!a.synced) jobs.push(function () { return pushAttempt(t, c, i); }); });
      });
    });
    var chain = jobs.reduce(function (p, j) { return p.then(j); }, Promise.resolve());
    return chain.catch(function () { /* offline: retry next load */ }).then(function () {
      return sbRpc('academy_updates', { p_device: deviceId() });
    }).then(function (acts) {
      if (!Array.isArray(acts)) return;
      var applied = [];
      try { applied = JSON.parse(localStorage.getItem(APPLIED_KEY)) || []; } catch (e) { applied = []; }
      var changed = false;
      acts.forEach(function (a) {
        if (applied.indexOf(a.id) >= 0) return;
        var t = null;
        Object.keys(state.techs).forEach(function (k) { if (techKeyOf(state.techs[k]) === a.tech_key) t = state.techs[k]; });
        if (!t || !LEVELS[a.level]) return;
        var s = lvState(t, a.level), att = s.attempts[a.attempt_no - 1];
        if (a.kind === 'retake' && s.attempts.length === a.attempt_no && (s.status === 'failed' || s.status === 'conditional')) {
          s.retakeAllowed = true; changed = true;
        } else if (a.kind === 'grade' && att && a.payload && a.payload.scores) {
          att.openScores = a.payload.scores; att.gradedAt = Date.parse(a.created_at) || Date.now();
          applyResult(t, a.level, att); changed = true;
        }
        applied.push(a.id);
      });
      try { localStorage.setItem(APPLIED_KEY, JSON.stringify(applied)); } catch (e) { /* ignore */ }
      if (changed) { save(); var cur = curTech(); if (cur && !cur.draft) render(); }
    }).catch(function () { /* offline */ });
  }

  /* ---------- قراءة نتائج الرابط العام في لوحة المشرف (عبر موصل Supabase لحسابك) ---------- */
  var mcpP = null;
  function sbSql(query) {
    if (!mcpP) mcpP = window.claude.use('mcp');
    return mcpP.then(function (mcp) {
      if (!mcp) throw { code: 'unavailable' };
      return mcp.callTool('Supabase', 'execute_sql', { project_id: SB_PROJECT, query: query });
    }).then(function (res) {
      var pl = res && res.payload;
      if (Array.isArray(pl)) return pl;
      var txt = typeof pl === 'string' ? pl : (pl && typeof pl.result === 'string' ? pl.result :
        (res && res.content && res.content[0] && res.content[0].text) || '');
      if (txt && txt.charAt(0) === '{') { try { var o = JSON.parse(txt); if (typeof o.result === 'string') txt = o.result; } catch (e) { /* ignore */ } }
      var m = /<untrusted-data-[^>]*>([\s\S]*?)<\/untrusted-data-/.exec(txt);
      var body = (m ? m[1] : txt).trim();
      var i = body.indexOf('['), j = body.lastIndexOf(']');
      if (i < 0 || j < i) return [];
      return JSON.parse(body.slice(i, j + 1));
    });
  }
  function sqlStr(v) { var tag = '$q' + Math.random().toString(36).slice(2, 8) + '$'; return tag + String(v) + tag; }
  /* ---------- صفحة المشرف المستقلة (تسجيل دخول Supabase) ---------- */
  var SUP_MODE = window.SABRA_MODE === 'supervisor';
  var SES_KEY = 'sabraTek.sup.session';
  var supSession = null;
  if (SUP_MODE) { try { supSession = JSON.parse(localStorage.getItem(SES_KEY)); } catch (e) { supSession = null; } }
  function setSession(j) {
    supSession = j ? { access_token: j.access_token, refresh_token: j.refresh_token, expires_at: Date.now() + (j.expires_in || 3600) * 1000 } : null;
    try { if (supSession) localStorage.setItem(SES_KEY, JSON.stringify(supSession)); else localStorage.removeItem(SES_KEY); } catch (e) { /* ignore */ }
  }
  function authToken(grant, body) {
    return fetch(SB_URL + '/auth/v1/token?grant_type=' + grant, {
      method: 'POST', headers: { 'apikey': SB_KEY, 'Content-Type': 'application/json' }, body: JSON.stringify(body)
    }).then(function (r) { return r.json().then(function (j) { if (!r.ok) throw { code: 'auth', message: j.error_description || j.msg || j.error || r.status }; return j; }); });
  }
  function freshToken() {
    if (!supSession) return Promise.reject({ code: 'no_session' });
    if (supSession.expires_at - Date.now() > 60000) return Promise.resolve(supSession.access_token);
    return authToken('refresh_token', { refresh_token: supSession.refresh_token }).then(function (j) { setSession(j); return j.access_token; },
      function (e) { setSession(null); throw { code: 'no_session' }; });
  }
  function supRpc(fn, body) {
    return freshToken().then(function (tok) {
      return fetch(SB_URL + '/rest/v1/rpc/' + fn, {
        method: 'POST', headers: { 'apikey': SB_KEY, 'Authorization': 'Bearer ' + tok, 'Content-Type': 'application/json' }, body: JSON.stringify(body || {})
      });
    }).then(function (r) {
      if (r.status === 401) { setSession(null); throw { code: 'no_session' }; }
      if (r.status === 403 || r.status === 400) return r.json().then(function (j) { throw { code: /not authorized/.test(j.message || '') ? 'not_owner' : 'error', message: j.message }; });
      if (!r.ok) throw { code: 'http_' + r.status };
      return r.status === 204 ? null : r.json();
    });
  }
  function renderSupLogin(msg) {
    setTop();
    app.innerHTML = '<div class="card login"><div class="hero"><div class="icon">🔐</div><h1>دخول المشرف الفني</h1>' +
      '<p class="muted">سجّل الدخول بحساب المالك في نظام Sabra Tek AI (نفس البريد وكلمة المرور).</p></div>' +
      '<form id="sup-login"><div class="field"><label for="s-email">البريد الإلكتروني</label><input id="s-email" type="email" autocomplete="username" dir="ltr" required></div>' +
      '<div class="field"><label for="s-pass">كلمة المرور</label><input id="s-pass" type="password" autocomplete="current-password" dir="ltr" required></div>' +
      '<div class="error" id="s-err">' + esc(msg || '') + '</div>' +
      '<button class="btn btn-primary" style="width:100%" id="s-go">دخول</button></form>' +
      '<p style="text-align:center;margin-top:12px"><button class="btn btn-ghost btn-sm" id="s-forgot">نسيت كلمة المرور؟</button></p>' +
      '<ul class="rules"><li>هذه الصفحة خاصة بالمشرف ولا تُرسل للفنيين.</li><li>لا تُفتح البيانات إلا لحساب يحمل صلاحية «المالك» في قاعدة البيانات.</li>' +
      '<li>كلمة المرور نفسها مستخدمة في نظام Sabra Tek AI؛ تغييرها هنا يغيّرها هناك أيضاً.</li></ul></div>';
    document.getElementById('s-forgot').onclick = renderForgot;
    document.getElementById('sup-login').addEventListener('submit', function (e) {
      e.preventDefault();
      var btn = document.getElementById('s-go'), err = document.getElementById('s-err');
      btn.disabled = true; err.textContent = '';
      authToken('password', { email: document.getElementById('s-email').value.trim(), password: document.getElementById('s-pass').value })
        .then(function (j) { setSession(j); supLoadThen(renderSupervisor); },
          function (e2) { btn.disabled = false; err.textContent = 'تعذّر الدخول: تحقق من البريد وكلمة المرور.'; });
    });
  }
  function supPageUrl() { return location.origin + location.pathname; }
  function renderForgot() {
    app.innerHTML = '<div class="card login"><div class="hero"><div class="icon">✉️</div><h1>استعادة كلمة المرور</h1>' +
      '<p class="muted">اكتب بريد حساب المالك، وسيصلك رابط لتعيين كلمة مرور جديدة.</p></div>' +
      '<form id="f-forgot"><div class="field"><label for="r-email">البريد الإلكتروني</label><input id="r-email" type="email" dir="ltr" autocomplete="username" required></div>' +
      '<div class="error" id="r-msg"></div><button class="btn btn-primary" style="width:100%" id="r-go">إرسال رابط الاستعادة</button></form>' +
      '<div class="invite" style="margin-top:16px"><h3>لديك رابط الاستعادة من البريد؟</h3>' +
      '<p class="muted">في رسالة البريد اضغط مطوّلاً على زر الاستعادة واختر «نسخ عنوان الرابط»، أو إن فتحته وظهرت صفحة خطأ (localhost) فانسخ عنوان تلك الصفحة، ثم الصقه هنا.</p>' +
      '<form id="f-paste"><div class="field"><label for="r-link">الرابط</label><input id="r-link" dir="ltr" placeholder="https://..." autocomplete="off"></div>' +
      '<div class="error" id="p-msg"></div><button class="btn btn-accent" style="width:100%" id="p-go">متابعة لتعيين كلمة المرور</button></form></div>' +
      '<p style="text-align:center;margin-top:12px"><button class="btn btn-ghost btn-sm" id="r-back">رجوع لتسجيل الدخول</button></p>' +
      '<ul class="rules"><li>افتح الرسالة من نفس الجهاز والمتصفح، واضغط الرابط خلال ساعة.</li><li>إن لم تصل الرسالة خلال دقائق، افحص مجلد «الرسائل غير المرغوب فيها». يُسمح بعدد محدود من الرسائل كل ساعة.</li></ul></div>';
    document.getElementById('r-back').onclick = function () { renderSupLogin(); };
    document.getElementById('f-paste').addEventListener('submit', function (e) {
      e.preventDefault();
      var raw = document.getElementById('r-link').value.trim(), msg = document.getElementById('p-msg'), btn = document.getElementById('p-go');
      var q = parseLinkParams(raw);
      msg.textContent = '';
      if (q.access_token) return renderNewPassword(q);
      if (q.token && (q.type === 'recovery' || !q.type)) {
        btn.disabled = true;
        fetch(SB_URL + '/auth/v1/verify', {
          method: 'POST', headers: { 'apikey': SB_KEY, 'Content-Type': 'application/json' },
          body: JSON.stringify({ type: 'recovery', token_hash: q.token })
        }).then(function (r) { return r.json().then(function (j) { if (!r.ok || !j.access_token) throw j; return j; }); })
          .then(function (j) { renderNewPassword(j); }, function () {
            btn.disabled = false;
            msg.textContent = 'الرابط مستخدم أو منتهي الصلاحية. إن كنت ضغطته من البريد فانسخ عنوان صفحة الخطأ التي ظهرت والصقه، أو اطلب رابطاً جديداً.';
          });
        return;
      }
      msg.textContent = 'لم أجد بيانات الاستعادة في هذا الرابط. تأكد أنك نسخته كاملاً.';
    });
    document.getElementById('f-forgot').addEventListener('submit', function (e) {
      e.preventDefault();
      var btn = document.getElementById('r-go'), msg = document.getElementById('r-msg');
      btn.disabled = true; msg.textContent = '';
      fetch(SB_URL + '/auth/v1/recover?redirect_to=' + encodeURIComponent(supPageUrl()), {
        method: 'POST', headers: { 'apikey': SB_KEY, 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: document.getElementById('r-email').value.trim() })
      }).then(function (r) {
        btn.disabled = false;
        if (r.status === 429) { msg.textContent = 'تم إرسال رسائل كثيرة خلال وقت قصير. حاول بعد ساعة.'; return; }
        msg.style.color = 'var(--ok)';
        msg.textContent = 'إن كان البريد مسجلاً فقد أُرسل رابط الاستعادة. افتح بريدك واضغط الرابط.';
      }, function () { btn.disabled = false; msg.textContent = 'تعذّر الاتصال. تحقق من الإنترنت وحاول مرة أخرى.'; });
    });
  }
  function parseLinkParams(raw) {
    var q = {};
    String(raw || '').replace(/^[^?#]*/, '').replace(/^[?#]/, '').split(/[?#&]/).forEach(function (kv) {
      var i = kv.indexOf('='); if (i > 0) { try { q[decodeURIComponent(kv.slice(0, i))] = decodeURIComponent(kv.slice(i + 1).replace(/\+/g, ' ')); } catch (e) { /* ignore */ } }
    });
    return q;
  }
  function readRecoveryHash() {
    var h = location.hash.replace(/^#/, ''), q = {};
    h.split('&').forEach(function (kv) { var i = kv.indexOf('='); if (i > 0) q[decodeURIComponent(kv.slice(0, i))] = decodeURIComponent(kv.slice(i + 1)); });
    return q;
  }
  function renderNewPassword(tok) {
    app.innerHTML = '<div class="card login"><div class="hero"><div class="icon">🔑</div><h1>تعيين كلمة مرور جديدة</h1></div>' +
      '<form id="f-newpw"><div class="field"><label for="n1">كلمة المرور الجديدة (٨ أحرف على الأقل)</label><input id="n1" type="password" dir="ltr" autocomplete="new-password" minlength="8" required></div>' +
      '<div class="field"><label for="n2">تأكيد كلمة المرور</label><input id="n2" type="password" dir="ltr" autocomplete="new-password" minlength="8" required></div>' +
      '<div class="error" id="n-msg"></div><button class="btn btn-primary" style="width:100%" id="n-go">حفظ كلمة المرور</button></form></div>';
    document.getElementById('f-newpw').addEventListener('submit', function (e) {
      e.preventDefault();
      var a = document.getElementById('n1').value, b2 = document.getElementById('n2').value, msg = document.getElementById('n-msg'), btn = document.getElementById('n-go');
      if (a.length < 8) { msg.textContent = 'كلمة المرور قصيرة.'; return; }
      if (a !== b2) { msg.textContent = 'كلمتا المرور غير متطابقتين.'; return; }
      btn.disabled = true;
      fetch(SB_URL + '/auth/v1/user', {
        method: 'PUT', headers: { 'apikey': SB_KEY, 'Authorization': 'Bearer ' + tok.access_token, 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: a })
      }).then(function (r) {
        return r.json().then(function (j) {
          if (!r.ok) throw j;
          setSession({ access_token: tok.access_token, refresh_token: tok.refresh_token, expires_in: +tok.expires_in || 3600 });
          flash('تم تغيير كلمة المرور بنجاح.');
          supLoadThen(renderSupervisor);
        });
      }).catch(function (j) {
        btn.disabled = false;
        var m = (j && (j.msg || j.message || j.error_description)) || '';
        msg.textContent = /weak|short|characters/i.test(m) ? 'كلمة المرور ضعيفة؛ استخدم حروفاً وأرقاماً ورموزاً.' :
          /same/i.test(m) ? 'كلمة المرور الجديدة مطابقة للقديمة؛ اختر كلمة مختلفة.' : 'انتهت صلاحية الرابط أو تعذّر الحفظ. اطلب رابط استعادة جديداً.';
      });
    });
  }

  function supLoadThen(cb) {
    app.innerHTML = '<div class="card" style="text-align:center"><div class="spinner"></div><p class="muted">جارٍ تحميل نتائج الفنيين...</p></div>';
    remoteNote = '';
    loadRemote().then(cb, function (e) {
      if (e && e.code === 'no_session') return renderSupLogin('انتهت الجلسة، سجّل الدخول من جديد.');
      if (e && e.code === 'not_owner') { setSession(null); return renderSupLogin('هذا الحساب لا يملك صلاحية المالك.'); }
      remoteNote = 'تعذّر تحميل النتائج الآن (' + ((e && e.code) || 'خطأ') + '). تحقق من الاتصال ثم اضغط «تحديث».';
      cb();
    });
  }

  function loadRemote() {
    if (SUP_MODE) return supRpc('academy_admin_results').then(ingestRemote).then(function () { return supRpc('academy_admin_presence'); }).then(ingestPresence);
    return sbSql('select device_id, tech_key, name, emp, phone, level, attempt_no, attempt_date, started, score, mcq_pts, correct, wrong, decision, answers, open_answers, open_scores, limit_min, timed_out, ' +
      '(select count(*) from academy_actions a where a.device_id = r.device_id and a.tech_key = r.tech_key and a.level = r.level and a.kind = \'retake\' and a.attempt_no = r.attempt_no) as retakes ' +
      'from academy_results r order by created_at asc limit 2000').then(ingestRemote);
  }
  function ingestPresence(rows) {
    (Array.isArray(rows) ? rows : []).forEach(function (r) {
      var key = 'pub|' + r.device_id + '|' + r.tech_key, t = state.techs[key];
      if (!t) t = state.techs[key] = { name: r.name, emp: r.emp || '', phone: r.phone || '', created: Date.parse(r.first_seen) || Date.now(), levels: {}, _remote: true, _device: r.device_id, _tkey: r.tech_key };
      else { if (r.phone && !t.phone) t.phone = r.phone; }
      t._presence = r;
    });
  }
  function presenceLine(t) {
    var r = t._presence; if (!r) return '';
    var seen = Date.parse(r.last_seen), ago = Math.max(0, Math.round((Date.now() - seen) / 60000));
    var agoTxt = ago < 1 ? 'الآن' : ago < 60 ? 'قبل ' + ar(ago) + ' د' : ago < 1440 ? 'قبل ' + ar(Math.round(ago / 60)) + ' س' : 'قبل ' + ar(Math.round(ago / 1440)) + ' يوم';
    var txt, color;
    if (r.state === 'in_progress' && r.level && LEVELS[r.level]) {
      var left = (+r.started) + (+r.limit_min || limitMin(r.level)) * 60000 - Date.now();
      txt = '⏳ يختبر ' + LEVELS[r.level].short + ' — أجاب ' + ar(+r.answered || 0) + '/' + ar(+r.total || 50) +
        (left > 0 ? ' — متبقٍ ' + ar(Math.ceil(left / 60000)) + ' د' : ' — انتهى وقته ولم يُسلّم؛ يُسلَّم تلقائياً عند فتحه الصفحة');
      color = left > 0 ? 'background:#fff6e0;color:#8a5a00' : 'background:var(--warn-bg);color:var(--warn)';
    } else if (r.state === 'registered') { txt = 'سجّل ولم يبدأ أي اختبار'; color = 'background:var(--g100);color:var(--g700)'; }
    else { txt = 'آخر تسليم: ' + (r.level && LEVELS[r.level] ? LEVELS[r.level].short : ''); color = 'background:var(--ok-bg);color:var(--ok)'; }
    return '<div class="presence" style="' + color + '">' + esc(txt) + '<span> · آخر نشاط ' + esc(agoTxt) + '</span></div>';
  }
  function ingestRemote(rows) {
    rows = Array.isArray(rows) ? rows : [];
    {
      Object.keys(state.techs).forEach(function (k) { if (state.techs[k]._remote) delete state.techs[k]; });
      rows.forEach(function (r) {
        if (!LEVELS[r.level]) return;
        var key = 'pub|' + r.device_id + '|' + r.tech_key;
        var t = state.techs[key];
        if (!t) t = state.techs[key] = { name: r.name, emp: r.emp || '', phone: r.phone || '', created: +r.attempt_date, levels: {}, _remote: true, _device: r.device_id, _tkey: r.tech_key };
        var s = lvState(t, r.level);
        s.attempts[r.attempt_no - 1] = {
          date: +r.attempt_date, started: r.started ? +r.started : null, answers: r.answers || {}, open: r.open_answers || {},
          openScores: r.open_scores || null, score: r.score == null ? null : +r.score, mcqPts: +r.mcq_pts, correct: +r.correct, wrong: +r.wrong, decision: r.decision,
          limitMin: r.limit_min ? +r.limit_min : null, timedOut: !!r.timed_out
        };
        s.status = { excellent: 'passed', pass: 'passed', conditional: 'conditional', fail: 'failed', pending: 'pending' }[r.decision];
        s.retakeAllowed = +r.retakes > 0 && s.attempts.length === r.attempt_no;
      });
      Object.keys(state.techs).forEach(function (k) {
        var t = state.techs[k]; if (!t._remote) return;
        ORDER.forEach(function (c) { if (t.levels[c]) t.levels[c].attempts = t.levels[c].attempts.filter(Boolean); });
      });
      return rows.length;
    }
  }
  function remoteGrade(t, code, ai, att) {
    if (SUP_MODE) return supRpc('academy_admin_grade', { p_device: t._device, p_tech: t._tkey, p_level: code, p_attempt: ai + 1, p_scores: att.openScores, p_score: att.score, p_decision: att.decision });
    var where = ' where device_id = ' + sqlStr(t._device) + '::uuid and tech_key = ' + sqlStr(t._tkey) + ' and level = ' + sqlStr(code) + ' and attempt_no = ' + (ai + 1);
    return sbSql('update academy_results set open_scores = ' + sqlStr(JSON.stringify(att.openScores)) + '::jsonb, score = ' + (+att.score) +
      ', decision = ' + sqlStr(att.decision) + where + '; insert into academy_actions (device_id, tech_key, level, kind, attempt_no, payload) values (' +
      sqlStr(t._device) + '::uuid, ' + sqlStr(t._tkey) + ', ' + sqlStr(code) + ', \'grade\', ' + (ai + 1) + ', ' + sqlStr(JSON.stringify({ scores: att.openScores })) + '::jsonb) returning id');
  }
  function remoteRetake(t, code) {
    var n = lvState(t, code).attempts.length;
    if (SUP_MODE) return supRpc('academy_admin_retake', { p_device: t._device, p_tech: t._tkey, p_level: code, p_attempt: n });
    return sbSql('insert into academy_actions (device_id, tech_key, level, kind, attempt_no) values (' + sqlStr(t._device) + '::uuid, ' +
      sqlStr(t._tkey) + ', ' + sqlStr(code) + ', \'retake\', ' + n + ') returning id');
  }
  function remoteDelete(t) {
    if (SUP_MODE) return supRpc('academy_admin_delete', { p_device: t._device, p_tech: t._tkey });
    return sbSql('delete from academy_actions where device_id = ' + sqlStr(t._device) + '::uuid and tech_key = ' + sqlStr(t._tkey) +
      '; delete from academy_results where device_id = ' + sqlStr(t._device) + '::uuid and tech_key = ' + sqlStr(t._tkey) + ' returning id');
  }

  function boot() {
    if (SUP_MODE) {
      state.techs = {}; state.current = null;
      var rh = readRecoveryHash();
      if (rh.access_token && rh.type === 'recovery') {
        history.replaceState(null, '', location.pathname + location.search);
        return renderNewPassword(rh);
      }
      if (rh.error_description || rh.error) {
        history.replaceState(null, '', location.pathname + location.search);
        return renderSupLogin('رابط الاستعادة غير صالح أو انتهت صلاحيته. اطلب رابطاً جديداً.');
      }
      if (supSession) supLoadThen(renderSupervisor); else renderSupLogin();
      return;
    }
    if (!window.claude || typeof window.claude.use !== 'function') { render(); syncPublic(); pingPresence(curTech()); return; }
    app.innerHTML = '<div class="card" style="text-align:center"><div class="spinner"></div><p class="muted">جارٍ تحميل السجلات...</p></div>';
    Promise.all([window.claude.use('db'), window.claude.use('user')]).then(function (r) {
      var db = r[0], user = r[1];
      if (!db || !user) throw { code: 'unavailable' };
      return Promise.all([user.id(), user.isOwner()]).then(function (v) {
        if (!v[0]) throw { code: 'unavailable' };
        var c = { db: db, uid: v[0], isOwner: !!v[1] };
        return withTimeout(db.collection('results/' + c.uid + '/techs').get(), 10000).then(function (snap) {
          cloud = c; state = { techs: {}, current: null, pin: state.pin, settings: state.settings || {} };
          db.doc('settings/config').get().then(function (d) {
            if (d.exists) { state.settings = Object.assign({}, d.data()); }
          }).catch(function () { /* ignore */ });
          ingest(c.uid, snap);
          indexWritten = snap.size > 0;
          var cur = null; try { cur = localStorage.getItem(CUR_KEY); } catch (e) { /* ignore */ }
          if (cur && state.techs[cur]) state.current = cur;
        });
      });
    }).catch(function (e) {
      cloud = null;
      cloudNote = e && e.code === 'timeout' ? 'تعذّر الوصول لقاعدة البيانات المشتركة الآن — النتائج تُحفظ على هذا الجهاز مؤقتاً.'
        : 'الحفظ المشترك غير متاح (سجّل الدخول إلى claude.ai) — النتائج تُحفظ على هذا الجهاز فقط.';
    }).then(render);
  }

  /* ---------- أدوات ---------- */
  var app = document.getElementById('app');
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function ar(n) { return String(n).replace(/\d/g, function (d) { return '٠١٢٣٤٥٦٧٨٩'[d]; }); }
  function fmtNum(n) { return ar(Math.round(n * 10) / 10).replace('.', '٫'); }
  function today(ts) {
    var d = ts ? new Date(ts) : new Date();
    return ar(d.getFullYear() + '/' + String(d.getMonth() + 1).padStart(2, '0') + '/' + String(d.getDate()).padStart(2, '0'));
  }
  function nowTime(ts) {
    var d = new Date(ts);
    return ar(String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'));
  }
  function techId(name) {
    var n = name.trim().replace(/\s+/g, ' ').toLowerCase();
    return cloud ? cloud.uid + '|' + hashId(n) : n;
  }
  function curTech() { return state.current ? state.techs[state.current] : null; }
  function lvState(t, code) {
    if (!t.levels[code]) t.levels[code] = { status: 'new', attempts: [], retakeAllowed: false };
    return t.levels[code];
  }

  /* معايير قرار الاعتماد كما وردت في الدليل */
  function decide(score, pass) {
    if (score >= 90 && score >= pass) return { key: 'excellent', label: 'معتمد بامتياز', cls: 'd-excellent', passed: true };
    if (score >= pass) return { key: 'pass', label: 'معتمد', cls: 'd-pass', passed: true };
    if (score >= pass - 10) return { key: 'conditional', label: 'معتمد مع توصية تدريبية إلزامية', cls: 'd-conditional', passed: false };
    return { key: 'fail', label: 'غير معتمد — يعاد الاختبار بنموذج مختلف بعد إعادة التدريب', cls: 'd-fail', passed: false };
  }

  /* حالة كل مستوى للفني: مقفل / متاح / مجتاز / لم يجتز / بانتظار المشرف */
  function levelStatus(t, code) {
    var L = LEVELS[code], s = lvState(t, code);
    if (s.status === 'passed') return 'passed';
    if (s.status === 'pending') return 'pending';
    var reqOk = L.req.every(function (r) { return lvState(t, r).status === 'passed'; });
    if (!reqOk) return 'locked';
    if ((s.status === 'failed' || s.status === 'conditional') && !s.retakeAllowed) return s.status;
    return 'open';
  }

  function reqText(code) {
    var L = LEVELS[code];
    if (!L.req.length) return '';
    return 'يتطلب اجتياز: ' + L.req.map(function (r) { return LEVELS[r].short; }).join(' و ');
  }

  /* ---------- نافذة حوار ---------- */
  function modal(html, onMount) {
    var root = document.getElementById('modal-root');
    root.innerHTML = '<div class="modal-bg"><div class="modal">' + html + '</div></div>';
    var close = function () { root.innerHTML = ''; };
    root.querySelector('.modal-bg').addEventListener('click', function (e) { if (e.target === this) close(); });
    if (onMount) onMount(root.querySelector('.modal'), close);
    return close;
  }
  function confirmBox(title, text, okLabel, onOk) {
    modal('<h3>' + title + '</h3><p>' + text + '</p><div class="actions"><button class="btn btn-primary" data-ok>' + okLabel +
      '</button><button class="btn btn-ghost" data-cancel>إلغاء</button></div>', function (m, close) {
      m.querySelector('[data-ok]').onclick = function () { close(); onOk(); };
      m.querySelector('[data-cancel]').onclick = close;
    });
  }

  /* ---------- واتساب ---------- */
  function normPhone(v) {
    var d = String(v || '').replace(/[٠-٩]/g, function (c) { return '٠١٢٣٤٥٦٧٨٩'.indexOf(c); }).replace(/\D/g, '');
    if (d.indexOf('00') === 0) d = d.slice(2);
    if (/^05\d{8}$/.test(d)) d = '966' + d.slice(1);
    else if (/^5\d{8}$/.test(d)) d = '966' + d;
    return d.length >= 9 ? d : '';
  }
  function waLink(phone, text) { return 'https://wa.me/' + (phone || '') + '?text=' + encodeURIComponent(text); }
  function techLink() { return (state.settings && state.settings.techLink) || DEFAULT_TECH_LINK; }
  function supPhone() { return (state.settings && state.settings.supPhone) || DEFAULT_SUP_PHONE; }
  var WA_ICON = '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm0 18.2a8.2 8.2 0 0 1-4.2-1.1l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8s-.4-.1-.6.1-.6.8-.8 1-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.3-.4.2-.4.7-1.4a.5.5 0 0 0 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.7 11.8 11.8 0 0 0 4.5 4c1.7.7 2.3.8 3.2.6a2.7 2.7 0 0 0 1.8-1.2 2.2 2.2 0 0 0 .2-1.3c-.1-.1-.3-.2-.6-.3z"/></svg>';
  function waButton(href, label, cls) {
    return '<a class="btn ' + (cls || 'btn-wa') + '" href="' + esc(href) + '" target="_blank" rel="noopener">' + WA_ICON + '<span>' + esc(label) + '</span></a>';
  }
  function resultText(t, L, att) {
    var dcs = decisionFor(att, L);
    return 'صبرة تك — نتيجة اختبار الاعتماد الفني\n' +
      'الفني: ' + t.name + (t.emp ? ' (' + t.emp + ')' : '') + '\n' +
      'المستوى: ' + L.name + ' (' + L.short + ')\n' +
      'الدرجة: ' + (att.score == null ? fmtNum(att.mcqPts) + ' من ٨٠ (بانتظار تقييم الأسئلة المفتوحة)' : fmtNum(att.score) + ' من ١٠٠') + '\n' +
      'درجة النجاح: ' + ar(L.pass) + '٪\n' +
      'القرار: ' + dcs.label + '\n' +
      'التاريخ: ' + today(att.date) + '\n' +
      'ملف PDF مرفق.';
  }
  function inviteText(name) {
    return 'السلام عليكم' + (name ? ' ' + name : '') + '،\n' +
      'مطلوب منك أداء اختبار الاعتماد الفني في أكاديمية صبرة تك.\n\n' +
      'رابط الاختبار:\n' + techLink() + '\n\n' +
      'التعليمات:\n' +
      '١. افتح الرابط من متصفح Chrome أو Safari على جوالك (لا يحتاج تسجيل دخول).\n' +
      '٢. اكتب اسمك الرباعي ورقم جوالك.\n' +
      '٣. ابدأ بالمستوى الأول (M1 للميكانيكا أو C1 للكنترول)، ولا يُفتح المستوى التالي إلا بعد الاجتياز.\n' +
      '٤. بعد التسليم اضغط «إرسال النتيجة واتساب» وأرسل ملف PDF للمشرف.\n' +
      '٥. استخدم نفس الجوال في كل المستويات، لأن تقدمك محفوظ على جهازك.\n\n' +
      'م. محمد شعبان — صبرة تك';
  }
  function shareResultFlow(tid, code, ai) {
    var t = state.techs[tid], L = LEVELS[code], att = lvState(t, code).attempts[ai];
    var text = resultText(t, L, att);
    var show = function (blob, fname) {
      var file = null;
      try { if (blob && window.File) file = new File([blob], fname + '.pdf', { type: 'application/pdf' }); } catch (e) { file = null; }
      var canShareFile = !!(file && navigator.canShare && navigator.share && navigator.canShare({ files: [file] }));
      modal('<h3>إرسال النتيجة عبر واتساب</h3>' +
        (canShareFile
          ? '<p>اضغط «مشاركة ملف PDF» ثم اختر واتساب وجهة الإرسال؛ يُرفق الملف مع رسالة النتيجة تلقائياً.</p>' +
            '<div class="actions" style="flex-direction:column"><button class="btn btn-wa" data-share>' + WA_ICON + '<span>مشاركة ملف PDF (واتساب)</span></button>'
          : '<p>تم تنزيل ملف PDF. اضغط أحد الأزرار لفتح واتساب برسالة النتيجة جاهزة، ثم أرفق الملف من «التنزيلات / الملفات» بزر المشبك 📎 قبل الإرسال.</p>' +
            '<div class="actions" style="flex-direction:column">') +
        waButton(waLink(supPhone(), text), 'إرسال الرسالة للمشرف الفني', canShareFile ? 'btn-wa-ghost' : 'btn-wa') +
        waButton(waLink('', text), 'اختيار جهة اتصال أخرى', 'btn-wa-ghost') +
        '<button class="btn btn-ghost" data-x>إغلاق</button></div>',
        function (m, close) {
          m.querySelector('[data-x]').onclick = close;
          var sb = m.querySelector('[data-share]');
          if (sb) sb.onclick = function () {
            navigator.share({ files: [file], title: fname, text: text }).then(close, function (e) {
              if (e && e.name === 'AbortError') return;
              showToast('تعذّرت المشاركة المباشرة. استخدم زر «إرسال الرسالة للمشرف» وأرفق الملف من التنزيلات.');
            });
          };
        });
    };
    exportPDF(tid, code, ai, show);
  }

  /* ---------- التنقل ---------- */
  function setTop() {
    if (SUP_MODE) {
      document.getElementById('btn-home').classList.add('hidden');
      document.getElementById('btn-supervisor').classList.toggle('hidden', !supSession);
      document.getElementById('btn-logout').classList.toggle('hidden', !supSession);
      return;
    }
    var t = curTech();
    document.getElementById('btn-logout').classList.toggle('hidden', !t);
    document.getElementById('btn-home').classList.toggle('hidden', !t);
    var inClaude = !!(window.claude && typeof window.claude.use === 'function');
    document.getElementById('btn-supervisor').classList.toggle('hidden', inClaude ? (!!cloud && !cloud.isOwner) : location.hash !== '#supervisor');
  }
  document.getElementById('btn-logout').onclick = function () {
    if (SUP_MODE) { setSession(null); state.techs = {}; renderSupLogin(); return; }
    state.current = null; save(); render();
  };
  document.getElementById('btn-home').onclick = function () { render(); };
  window.addEventListener('hashchange', setTop);
  document.getElementById('btn-supervisor').onclick = function () {
    if (SUP_MODE) return supLoadThen(renderSupervisor);
    if (cloud) {
      if (!cloud.isOwner) { showToast('لوحة المشرف خاصة بالمهندس محمد شعبان فقط.'); return; }
      return loadAllThen(renderSupervisor);
    }
    askPin(renderSupervisor);
  };
  function loadAllThen(cb) {
    app.innerHTML = '<div class="card" style="text-align:center"><div class="spinner"></div><p class="muted">جارٍ تحميل سجلات جميع الفنيين...</p></div>';
    remoteNote = '';
    withTimeout(cloud.db.collection('results').get(), 10000).then(function (snap) {
      return Promise.all(snap.docs.map(function (d) {
        return cloud.db.collection('results/' + d.id + '/techs').get().then(function (ts) { ingest(d.id, ts); });
      }));
    }).then(function () {
      return loadRemote().then(function () {
        return sbSql('select device_id, tech_key, name, emp, phone, state, level, started, limit_min, answered, total, first_seen, last_seen from academy_presence order by last_seen desc limit 2000').then(ingestPresence);
      }).catch(function (e) {
        remoteNote = 'تعذّر جلب نتائج الرابط العام من Supabase' + (e && e.code ? ' (' + e.code + ')' : '') + '. تأكد أن موصل Supabase متصل بحسابك واسمح للصفحة باستخدامه.';
      });
    }).then(function () { cb(); }, function () { showToast('تعذّر تحميل السجلات المشتركة الآن. حاول بعد قليل.'); cb(); });
  }
  var remoteNote = '';

  function render() {
    if (SUP_MODE) { if (supSession) return renderSupervisor(); return renderSupLogin(); }
    setTop();
    window.scrollTo(0, 0);
    var t = curTech();
    if (!t) return renderLogin();
    if (t.draft && Date.now() >= deadlineOf(t.draft)) { submitExam(true); return; }
    if (t.draft) return renderExam();
    renderDashboard();
  }

  /* ---------- شاشة الدخول ---------- */
  function renderLogin() {
    app.innerHTML =
      (cloudNote ? '<div class="banner">' + esc(cloudNote) + '</div>' : '') +
      '<div class="card login">' +
      '<div class="hero"><div class="icon">🧑‍🔧</div><h1>اختبار الاعتماد الفني</h1>' +
      '<p class="muted">دليل الاعتماد الفني الموحد — بنك اختبارات فنيي الميكانيكا والكنترول لغرف التبريد والتجميد</p></div>' +
      '<div class="field"><label for="f-name">اسم الفني (رباعي) *</label><input id="f-name" autocomplete="name" placeholder="اكتب اسمك كما في الهوية / الإقامة"></div>' +
      '<div class="field"><label for="f-emp">الرقم الوظيفي / رقم الإقامة (اختياري)</label><input id="f-emp" inputmode="numeric"></div>' +
      '<div class="field"><label for="f-phone">رقم الجوال (واتساب)</label><input id="f-phone" inputmode="tel" placeholder="05xxxxxxxx"></div>' +
      '<div class="error" id="f-err"></div>' +
      '<button class="btn btn-primary" id="f-go" style="width:100%">دخول</button>' +
      '<ul class="rules">' +
      '<li>يبدأ كل فني إلزامياً من المستوى الأول (M1 للميكانيكا و C1 للكنترول).</li>' +
      '<li>لا يُفتح أي مستوى إلا بعد اجتياز المستوى الذي قبله بدرجة النجاح المحددة.</li>' +
      '<li>المستوى الرابع الشامل يتطلب اجتياز M3 و C3 معاً، والخامس يتطلب اجتياز الرابع.</li>' +
      '<li>كل اختبار ٥٠ سؤالاً، الدرجة من ١٠٠، وتظهر الإجابات الصحيحة بعد التسليم فقط.</li>' +
      '<li>إذا سبق لك الدخول، اكتب نفس الاسم لاستكمال مسارك.</li>' +
      '</ul></div>';
    var go = function () {
      var name = document.getElementById('f-name').value.trim().replace(/\s+/g, ' ');
      var emp = document.getElementById('f-emp').value.trim();
      var phone = normPhone(document.getElementById('f-phone').value);
      if (name.split(' ').length < 2) {
        document.getElementById('f-err').textContent = 'اكتب الاسم الثلاثي أو الرباعي على الأقل.';
        return;
      }
      var id = techId(name);
      if (!state.techs[id]) {
        state.techs[id] = { name: name, emp: emp, created: Date.now(), levels: {} };
        if (cloud) { state.techs[id]._uid = cloud.uid; state.techs[id]._doc = id.split('|')[1]; state.techs[id]._last = ''; }
      }
      else if (emp) state.techs[id].emp = emp;
      if (phone) state.techs[id].phone = phone;
      state.current = id; save(); render(); pingPresence(state.techs[id]);
    };
    document.getElementById('f-go').onclick = go;
    document.getElementById('f-name').addEventListener('keydown', function (e) { if (e.key === 'Enter') go(); });
  }

  /* ---------- لوحة المستويات ---------- */
  function levelCard(t, code) {
    var L = LEVELS[code], st = levelStatus(t, code), s = lvState(t, code);
    var last = s.attempts[s.attempts.length - 1];
    var badge = {
      open: '<span class="badge b-open">متاح</span>',
      locked: '<span class="badge b-locked">🔒 مقفل</span>',
      passed: '<span class="badge b-passed">✔ مجتاز</span>',
      failed: '<span class="badge b-failed">غير معتمد</span>',
      conditional: '<span class="badge b-failed">توصية تدريبية</span>',
      pending: '<span class="badge b-pending">بانتظار تقييم المشرف</span>'
    }[st];
    var body = '<div class="lvl-meta">التخصص: <b>' + esc(L.spec) + '</b> · الخبرة: <b>' + esc(L.exp) + '</b></div>' +
      '<div class="lvl-meta">المسمى عند الاجتياز: <b>' + esc(L.title) + '</b></div>' +
      '<div class="lvl-meta">درجة النجاح: <b>' + ar(L.pass) + '٪</b> · عدد الأسئلة: <b>٥٠</b> · الزمن: <b>' + ar(limitMin(code)) + ' دقيقة</b></div>';
    if (last && last.score != null) body += '<div class="lvl-meta">آخر نتيجة: <b>' + fmtNum(last.score) + ' / ١٠٠</b> (' + today(last.date) + ')</div>';
    var btn = '';
    if (st === 'open') btn = '<button class="btn btn-primary btn-sm" data-start="' + code + '">' + (s.attempts.length ? 'إعادة الاختبار' : 'ابدأ الاختبار') + '</button>';
    else if (st === 'locked') btn = '<div class="lvl-meta">' + reqText(code) + '</div>';
    else if (st === 'failed' || st === 'conditional') btn = '<div class="lvl-meta">إعادة الاختبار تتطلب إعادة التدريب وموافقة المشرف الفني.</div>';
    if (last) btn += '<button class="btn btn-ghost btn-sm" data-view="' + code + '">عرض النتيجة وتصدير PDF</button>';
    return '<div class="lvl ' + st + (st === 'locked' ? ' locked' : '') + '"><div class="lvl-top"><h3>' + esc(L.name) +
      '</h3><span class="code">' + esc(L.short) + '</span></div>' + badge + body + btn + '</div>';
  }

  function renderDashboard() {
    var t = curTech();
    var passed = ORDER.filter(function (c) { return lvState(t, c).status === 'passed'; });
    var topTitle = passed.length ? LEVELS[passed[passed.length - 1]].title : 'لم يُعتمد بعد';
    app.innerHTML =
      (cloudNote ? '<div class="banner">' + esc(cloudNote) + '</div>' : '') +
      '<div class="dash-head"><div><h1>مرحباً، ' + esc(t.name) + '</h1>' +
      '<div class="muted">' + (t.emp ? 'الرقم: ' + esc(t.emp) + ' · ' : '') + 'آخر اعتماد: <b>' + esc(topTitle) + '</b> · المستويات المجتازة: ' + ar(passed.length) + ' من ٨</div></div></div>' +
      '<div class="track"><div class="track-title"><span class="dot"></span><h2>مسار الميكانيكا</h2></div><div class="levels">' +
      ['M1', 'M2', 'M3'].map(function (c) { return levelCard(t, c); }).join('') + '</div></div>' +
      '<div class="track"><div class="track-title"><span class="dot" style="background:var(--accent)"></span><h2>مسار الكنترول والكهرباء</h2></div><div class="levels">' +
      ['C1', 'C2', 'C3'].map(function (c) { return levelCard(t, c); }).join('') + '</div></div>' +
      '<div class="track"><div class="track-title"><span class="dot" style="background:var(--dark)"></span><h2>المستويات الشاملة (ميكانيكا + كنترول)</h2></div><div class="levels">' +
      ['L4', 'L5'].map(function (c) { return levelCard(t, c); }).join('') + '</div></div>' +
      '<p class="muted" style="margin-top:22px">الاختبار النظري شرط لدخول التقييم العملي، ولا يُمنح الاعتماد النهائي إلا باجتياز الاختبارين معاً وتوقيع المشرف الفني.</p>';
    app.querySelectorAll('[data-start]').forEach(function (b) {
      b.onclick = function () {
        var code = b.getAttribute('data-start'), L = LEVELS[code];
        confirmBox('بدء اختبار ' + esc(L.short), esc(L.name) + ' — ٥٠ سؤالاً، درجة النجاح ' + ar(L.pass) +
          '٪.<br><b>زمن الاختبار: ' + ar(limitMin(code)) + ' دقيقة</b> يبدأ عدّه فور الضغط على «ابدأ الآن»، ولا يتوقف عند إغلاق الصفحة. ' +
          'عند انتهاء الوقت يُسلَّم الاختبار تلقائياً، والأسئلة غير المُجاب عنها تُحسب خاطئة.', 'ابدأ الآن', function () { startExam(code); });
      };
    });
    app.querySelectorAll('[data-view]').forEach(function (b) {
      b.onclick = function () {
        var code = b.getAttribute('data-view'), s = lvState(t, code);
        renderResult(state.current, code, s.attempts.length - 1);
      };
    });
  }

  /* ---------- الاختبار ---------- */
  /* ---------- زمن الاختبار ---------- */
  var TIME_LIMITS = { M1: 60, C1: 60, M2: 60, C2: 60, M3: 75, C3: 75, L4: 90, L5: 120 };   // بالدقائق
  function limitMin(code) { return (state.settings && state.settings.limits && state.settings.limits[code]) || TIME_LIMITS[code] || 60; }
  function fmtClock(ms) {
    var sec = Math.max(0, Math.ceil(ms / 1000)), h = Math.floor(sec / 3600), m = Math.floor(sec % 3600 / 60), x = sec % 60;
    return ar((h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(x).padStart(2, '0'));
  }
  var examTimer = null, warned = {};
  function deadlineOf(d) { return d.started + (d.limit || limitMin(d.code)) * 60000; }
  function stopTimer() { if (examTimer) { clearInterval(examTimer); examTimer = null; } }
  function startTimer() {
    stopTimer(); warned = {};
    examTimer = setInterval(tickTimer, 1000);
    tickTimer();
  }
  function tickTimer() {
    var t = curTech(), d = t && t.draft;
    if (!d) { stopTimer(); return; }
    var left = deadlineOf(d) - Date.now();
    var el = document.getElementById('timer');
    if (el) {
      el.querySelector('b').textContent = fmtClock(left);
      el.classList.toggle('warn', left <= 5 * 60000 && left > 60000);
      el.classList.toggle('danger', left <= 60000);
    }
    [[5, 'متبقٍ ٥ دقائق على انتهاء وقت الاختبار.'], [1, 'متبقٍ دقيقة واحدة! سيُسلَّم الاختبار تلقائياً عند انتهاء الوقت.']].forEach(function (w) {
      if (left <= w[0] * 60000 && left > (w[0] * 60000 - 2000) && !warned[w[0]]) { warned[w[0]] = true; flash(w[1]); }
    });
    if (left <= 0) {
      stopTimer();
      document.getElementById('modal-root').innerHTML = '';
      submitExam(true);
    }
  }
  function flash(msg) {
    var f = document.createElement('div');
    f.className = 'flash'; f.textContent = msg;
    document.body.appendChild(f);
    setTimeout(function () { f.remove(); }, 6000);
  }

  function startExam(code) {
    var t = curTech(), s = lvState(t, code);
    if (levelStatus(t, code) !== 'open') { render(); return; }
    s.retakeAllowed = false;
    t.draft = { code: code, answers: {}, open: {}, idx: 0, started: Date.now(), limit: limitMin(code) };
    save(); render(); pingPresence(t, 'in_progress');
  }

  function unansweredCount(code, att) {
    return LEVELS[code].questions.filter(function (q) { return !q.open && att.answers[q.n] == null; }).length;
  }
  function isAnswered(d, q) {
    return q.open ? !!(d.open[q.n] && d.open[q.n].trim()) : d.answers[q.n] != null;
  }

  /* ---------- القراءة الصوتية ---------- */
  var speech = { kind: null, t: null, speaking: false, ready: false, msg: '' };
  var SPK_KEY = 'sabraTek.assessment.speech';
  var speechPref = { auto: false, slow: false };
  try { speechPref = Object.assign(speechPref, JSON.parse(localStorage.getItem(SPK_KEY)) || {}); } catch (e) { /* ignore */ }
  function saveSpeechPref() { try { localStorage.setItem(SPK_KEY, JSON.stringify(speechPref)); } catch (e) { /* ignore */ } }
  function hasWebSpeech() { return !!(window.speechSynthesis && window.SpeechSynthesisUtterance); }
  function setSpeechMsg(m) { speech.msg = m; updateSpeakUI(); }
  function initSpeech() {
    var finish = function () { speech.ready = true; updateSpeakUI(); };
    if (hasWebSpeech()) { try { window.speechSynthesis.getVoices(); window.speechSynthesis.onvoiceschanged = function () {}; } catch (e) { /* ignore */ } }
    if (window.claude && typeof window.claude.use === 'function') {
      window.claude.use('tts').then(function (t) {
        if (t) {
          speech.kind = 'claude'; speech.t = t;
          t.onState(function (e) {
            speech.speaking = e.state !== 'idle';
            if (e.state === 'idle' && e.reason && ['completed', 'viewer_stopped', 'replaced', 'stopped', 'hidden'].indexOf(e.reason) < 0) {
              setSpeechMsg('توقفت القراءة (' + e.reason + ').');
            }
            updateSpeakUI();
          });
        } else if (hasWebSpeech()) speech.kind = 'web';
        finish();
      }, function () { if (hasWebSpeech()) speech.kind = 'web'; finish(); });
    } else { if (hasWebSpeech()) speech.kind = 'web'; finish(); }
  }
  function webSpeak(lines, rate) {
    var ss = window.speechSynthesis;
    try { ss.cancel(); } catch (e) { /* ignore */ }
    var all = ss.getVoices() || [];
    var voices = all.filter(function (v) { return /^ar/i.test(v.lang); });
    if (all.length && !voices.length) setSpeechMsg('لا يوجد صوت عربي مثبت على هذا الجهاز؛ قد تُقرأ الأسئلة بصوت غير عربي. ثبّت اللغة العربية في إعدادات «تحويل النص إلى كلام» بالجهاز.');
    else setSpeechMsg('');
    var started = false;
    lines.forEach(function (x, i) {
      var u = new SpeechSynthesisUtterance(x);
      u.lang = voices[0] ? voices[0].lang : 'ar-SA'; if (voices[0]) u.voice = voices[0];
      u.rate = rate;
      u.onstart = function () { started = true; speech.speaking = true; updateSpeakUI(); };
      if (i === lines.length - 1) u.onend = function () { speech.speaking = false; updateSpeakUI(); };
      u.onerror = function (ev) {
        speech.speaking = false;
        if (ev && (ev.error === 'interrupted' || ev.error === 'canceled')) { updateSpeakUI(); return; }
        setSpeechMsg('تعذّر تشغيل الصوت على هذا الجهاز' + (ev && ev.error ? ' (' + ev.error + ')' : '') + '. جرّب فتح الرابط في متصفح Chrome.');
      };
      ss.speak(u);
    });
    setTimeout(function () {
      if (!started && !ss.speaking && !ss.pending) setSpeechMsg('لم يبدأ الصوت. تأكد أن صوت الجهاز غير صامت، أو افتح الرابط في متصفح Chrome.');
    }, 2500);
  }
  function speakLines(lines) {
    var rate = speechPref.slow ? 0.75 : 0.95;
    if (speech.kind === 'claude') {
      setSpeechMsg('');
      speech.t.speak(lines.map(function (x) { return { text: x }; }), { language: 'ar', rate: rate })
        .catch(function (e) {
          var code = e && e.code;
          if (code === 'stopped') return;
          if (code === 'busy' || code === 'rate_limited') { setSpeechMsg('الصوت مشغول الآن، أعد المحاولة بعد لحظات.'); return; }
          if (hasWebSpeech()) { speech.kind = 'web'; webSpeak(lines, rate); return; }
          speech.kind = null;
          setSpeechMsg(code === 'not_granted' ? 'تم إيقاف إذن الصوت لهذه الصفحة. فعّله من قائمة «الأذونات» في أعلى الصفحة ثم أعد التحميل.'
            : 'تعذّر تشغيل الصوت' + (code ? ' (' + code + ')' : '') + '.');
        });
    } else if (speech.kind === 'web') {
      webSpeak(lines, rate);
    } else {
      setSpeechMsg('القراءة الصوتية غير مدعومة في هذا التطبيق أو المتصفح. افتح الرابط في متصفح Chrome أو Edge (على الكمبيوتر أو الجوال) لتفعيلها.');
    }
  }
  function stopSpeech() {
    if (speech.kind === 'claude' && speech.t) speech.t.stop().catch(function () {});
    else if (speech.kind === 'web') { try { window.speechSynthesis.cancel(); } catch (e) { /* ignore */ } }
    speech.speaking = false; updateSpeakUI();
  }
  function questionLines(q) {
    var lines = ['السؤال ' + ar(q.n) + '.', q.q];
    if (q.open) lines.push('سؤال تحليلي مفتوح، اكتب إجابتك كاملة.');
    else q.o.forEach(function (o, i) { lines.push('الخيار ' + LETTERS[i] + ': ' + o); });
    return lines;
  }
  function updateSpeakUI() {
    var btn = document.getElementById('speak-btn'), msg = document.getElementById('speak-msg');
    if (btn) {
      btn.classList.toggle('speaking', speech.speaking);
      btn.classList.toggle('unsupported', speech.ready && !speech.kind);
      btn.querySelector('span').textContent = speech.speaking ? 'إيقاف القراءة' : 'استمع للسؤال والاختيارات';
    }
    if (msg) { msg.textContent = speech.msg; msg.classList.toggle('hidden', !speech.msg); }
  }
  var SPK_ICON = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 5 6 9H3v6h3l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M18.5 5.5a9 9 0 0 1 0 13"/></svg>';
  function speakBarHTML() {
    return '<div class="speak-bar" id="speak-bar">' +
      '<button class="btn btn-ghost btn-sm speak-btn" id="speak-btn">' + SPK_ICON + '<span>استمع للسؤال والاختيارات</span></button>' +
      '<label class="speak-opt"><input type="checkbox" id="auto-read"' + (speechPref.auto ? ' checked' : '') + '> قراءة تلقائية لكل سؤال</label>' +
      '<label class="speak-opt"><input type="checkbox" id="slow-read"' + (speechPref.slow ? ' checked' : '') + '> قراءة بطيئة</label>' +
      '<div class="speak-msg hidden" id="speak-msg"></div></div>';
  }
  function bindSpeakBar(q) {
    document.getElementById('speak-btn').onclick = function () {
      if (speech.speaking) stopSpeech(); else speakLines(questionLines(q));
    };
    document.getElementById('auto-read').onchange = function (e) {
      speechPref.auto = e.target.checked; saveSpeechPref();
      if (speechPref.auto) speakLines(questionLines(q)); else stopSpeech();
    };
    document.getElementById('slow-read').onchange = function (e) { speechPref.slow = e.target.checked; saveSpeechPref(); };
    updateSpeakUI();
    if (speechPref.auto && speech.kind) speakLines(questionLines(q));
  }

  function renderExam() {
    var t = curTech(), d = t.draft, L = LEVELS[d.code], qs = L.questions;
    var q = qs[d.idx];
    var answered = qs.filter(function (x) { return isAnswered(d, x); }).length;
    var body;
    if (q.open) {
      body = '<p class="muted">سؤال تحليلي مفتوح — اكتب إجابتك كاملة، ويقيّمها المشرف الفني وفق جدول المعايير.</p>' +
        '<textarea class="open-answer" id="open-ans" placeholder="اكتب إجابتك هنا...">' + esc(d.open[q.n] || '') + '</textarea>';
    } else {
      body = '<div class="opts">' + q.o.map(function (o, i) {
        return '<button class="opt' + (d.answers[q.n] === i ? ' selected' : '') + '" data-opt="' + i + '"><span class="letter">' +
          LETTERS[i] + '</span><span>' + esc(o) + '</span></button>';
      }).join('') + '</div>';
    }
    var last = d.idx === qs.length - 1;
    app.innerHTML =
      '<div class="card">' +
      '<div class="exam-head"><div><h2>' + esc(L.name) + ' <span class="code">' + esc(L.short) + '</span></h2>' +
      '<div class="muted">' + esc(t.name) + '</div></div>' +
      '<div class="exam-meta"><div class="timer" id="timer" aria-live="off">⏱ الوقت المتبقي: <b>' + fmtClock(deadlineOf(d) - Date.now()) + '</b></div>' +
      '<div class="muted">تمت الإجابة: <b>' + ar(answered) + '</b> من ' + ar(qs.length) + '</div></div></div>' +
      '<div class="progress"><span style="width:' + (answered / qs.length * 100) + '%"></span></div>' +
      '<div class="section-name">' + esc(q.s) + '</div>' +
      '<div class="q-num">السؤال ' + ar(q.n) + ' من ' + ar(qs.length) + '</div>' +
      '<div class="q-text">' + esc(q.q) + '</div>' + speakBarHTML() + body +
      '<div class="nav"><button class="btn btn-ghost" id="prev"' + (d.idx === 0 ? ' disabled' : '') + '>→ السابق</button>' +
      (last ? '<button class="btn btn-accent" id="finish">تسليم الاختبار</button>'
        : '<button class="btn btn-primary" id="next">التالي ←</button>') + '</div>' +
      '<div class="palette">' + qs.map(function (x, i) {
        return '<button class="' + (isAnswered(d, x) ? 'done' : '') + (i === d.idx ? ' cur' : '') + '" data-go="' + i + '">' + ar(x.n) + '</button>';
      }).join('') + '</div>' +
      '<div class="actions"><button class="btn btn-accent btn-sm" id="finish2">تسليم الاختبار</button>' +
      '<button class="btn btn-danger btn-sm" id="abort">إلغاء الاختبار</button></div>' +
      '</div>';

    bindSpeakBar(q);
    if (!examTimer) startTimer(); else tickTimer();
    var go = function (i) { d.idx = Math.max(0, Math.min(qs.length - 1, i)); save(); if (!speechPref.auto) stopSpeech(); renderExam(); window.scrollTo(0, 0); };
    app.querySelectorAll('[data-opt]').forEach(function (b) {
      b.onclick = function () {
        d.answers[q.n] = +b.getAttribute('data-opt'); save(); pingSoon();
        if (!last) setTimeout(function () { go(d.idx + 1); }, 220); else renderExam();
      };
    });
    var ta = document.getElementById('open-ans');
    if (ta) ta.addEventListener('input', function () { d.open[q.n] = ta.value; save(); pingSoon(); });
    document.getElementById('prev').onclick = function () { go(d.idx - 1); };
    var nx = document.getElementById('next'); if (nx) nx.onclick = function () { go(d.idx + 1); };
    app.querySelectorAll('[data-go]').forEach(function (b) { b.onclick = function () { go(+b.getAttribute('data-go')); }; });
    var fin = function () {
      var missing = qs.filter(function (x) { return !isAnswered(d, x); });
      if (missing.length) {
        modal('<h3>لم تكتمل الإجابات</h3><p>يجب الإجابة على جميع الأسئلة قبل التسليم. الأسئلة المتبقية: ' +
          missing.map(function (x) { return ar(x.n); }).join('، ') + '</p><button class="btn btn-primary" data-x>الانتقال لأول سؤال متبقٍ</button>',
          function (m, close) { m.querySelector('[data-x]').onclick = function () { close(); go(qs.indexOf(missing[0])); }; });
        return;
      }
      confirmBox('تسليم الاختبار', 'بعد التسليم لا يمكن تعديل الإجابات. هل تريد التسليم الآن؟', 'نعم، سلّم', submitExam);
    };
    var f1 = document.getElementById('finish'); if (f1) f1.onclick = fin;
    document.getElementById('finish2').onclick = fin;
    document.getElementById('abort').onclick = function () {
      confirmBox('إلغاء الاختبار', 'سيتم حذف جميع إجاباتك في هذا الاختبار ويمكنك البدء من جديد لاحقاً. متأكد؟', 'نعم، إلغاء', function () {
        stopSpeech(); stopTimer(); delete t.draft; save(); render();
      });
    };
  }

  /* التصحيح: درجتان لكل سؤال؛ الأسئلة المفتوحة (المستوى الخامس) يقيّمها المشرف من ١٠ وتحوَّل إلى درجتين */
  function grade(code, answers, openScores) {
    var key = SEALED.keys[code], L = LEVELS[code];
    var correct = 0, wrong = 0, mcq = 0, hasOpen = false, openPts = 0, openGraded = true;
    L.questions.forEach(function (q) {
      if (q.open) {
        hasOpen = true;
        var v = openScores ? openScores[q.n] : null;
        if (v == null || v === '') openGraded = false; else openPts += (+v) / 10 * 2;
      } else {
        mcq++;
        if (answers[q.n] === +key[q.n - 1]) correct++; else wrong++;
      }
    });
    var mcqPts = correct * 2;
    return { correct: correct, wrong: wrong, mcq: mcq, mcqPts: mcqPts, hasOpen: hasOpen, openPts: openPts,
      complete: !hasOpen || openGraded, score: hasOpen && !openGraded ? null : mcqPts + openPts };
  }

  function applyResult(t, code, att) {
    var s = lvState(t, code), L = LEVELS[code];
    var g = grade(code, att.answers, att.openScores);
    att.correct = g.correct; att.wrong = g.wrong; att.mcqPts = g.mcqPts; att.openPts = g.openPts;
    if (!g.complete) { att.score = null; att.decision = 'pending'; s.status = 'pending'; return; }
    att.score = g.score;
    var dcs = decide(g.score, L.pass);
    att.decision = dcs.key;
    s.status = dcs.passed ? 'passed' : (dcs.key === 'conditional' ? 'conditional' : 'failed');
  }

  function submitExam(timedOut) {
    stopSpeech(); stopTimer();
    var t = curTech(), d = t && t.draft;
    if (!d) return;
    var s = lvState(t, d.code);
    var limit = d.limit || limitMin(d.code);
    var att = { date: timedOut === true ? Math.min(Date.now(), deadlineOf(d)) : Date.now(), started: d.started, answers: d.answers, open: d.open,
      openScores: null, limitMin: limit, timedOut: timedOut === true };
    s.attempts.push(att);
    applyResult(t, d.code, att);
    delete t.draft; save();
    renderResult(state.current, d.code, s.attempts.length - 1);
    pingPresence(t, 'submitted');
    if (isPublic()) pushAttempt(t, d.code, s.attempts.length - 1).then(function () {
      var el = document.getElementById('sync-note'); if (el) el.textContent = '✓ تم إرسال النتيجة إلى المشرف الفني تلقائياً.';
    }, function () {
      var el = document.getElementById('sync-note'); if (el) el.textContent = 'لم تُرسل النتيجة تلقائياً (لا يوجد اتصال). ستُرسل عند فتح الصفحة لاحقاً، أو أرسلها عبر واتساب.';
    });
  }

  /* ---------- النتيجة والمراجعة ---------- */
  function decisionFor(att, L) {
    if (att.decision === 'pending') return { label: 'بانتظار تقييم المشرف للأسئلة المفتوحة', cls: 'd-pending' };
    return decide(att.score, L.pass);
  }

  function reviewHTML(code, att) {
    var key = SEALED.keys[code], L = LEVELS[code], sec = null, out = '';
    L.questions.forEach(function (q) {
      if (q.s !== sec) { sec = q.s; out += '<h3 style="margin-top:18px;color:var(--primary)">' + esc(sec) + '</h3>'; }
      if (q.open) {
        var sc = att.openScores && att.openScores[q.n] != null ? ' — تقييم المشرف: ' + fmtNum(att.openScores[q.n]) + ' / ١٠' : ' — بانتظار التقييم';
        out += '<div class="review-q"><div class="q-num">السؤال ' + ar(q.n) + sc + '</div><div class="q-text">' + esc(q.q) +
          '</div><div class="open-box">' + esc(att.open[q.n] || '') + '</div></div>';
        return;
      }
      var ans = att.answers[q.n], ok = +key[q.n - 1], right = ans === ok;
      out += '<div class="review-q"><div class="q-num">السؤال ' + ar(q.n) + ' <span class="q-flag ' + (right ? 'ok">صحيحة ✔' : ans == null ? 'no">لم يُجب (انتهى الوقت)' : 'no">خاطئة ✘') +
        '</span></div><div class="q-text">' + esc(q.q) + '</div>' +
        q.o.map(function (o, i) {
          var cls = '', tag = '';
          if (i === ok) { cls = 'correct'; tag = ans === ok ? 'إجابتك — صحيحة' : 'الإجابة الصحيحة'; }
          else if (i === ans) { cls = 'wrong'; tag = 'إجابتك — خاطئة'; }
          return '<div class="r-opt ' + cls + '"><span class="letter">' + LETTERS[i] + ')</span><span>' + esc(o) + '</span>' +
            (tag ? '<span class="r-tag">' + tag + '</span>' : '') + '</div>';
        }).join('') + '</div>';
    });
    return out;
  }

  function renderResult(tid, code, ai, fromSupervisor) {
    setTop();
    var t = state.techs[tid], L = LEVELS[code], s = lvState(t, code), att = s.attempts[ai];
    var dcs = decisionFor(att, L);
    var pct = att.score == null ? att.mcqPts : att.score;
    var color = att.score == null ? 'var(--accent)' : (att.score >= L.pass ? 'var(--ok)' : 'var(--warn)');
    var next = ORDER.filter(function (c) { return LEVELS[c].req.indexOf(code) >= 0; });
    var nextMsg = '';
    if (att.decision === 'excellent' || att.decision === 'pass') {
      var opened = next.filter(function (c) { return levelStatus(t, c) === 'open'; });
      nextMsg = opened.length ? 'تم فتح: ' + opened.map(function (c) { return LEVELS[c].name; }).join('، ') :
        (next.length ? 'المستوى التالي (' + next.map(function (c) { return LEVELS[c].short; }).join('، ') + ') ' + reqText(next[0]) : 'أتممت أعلى مستوى اعتماد نظري.');
    } else if (att.decision === 'conditional' || att.decision === 'fail') {
      nextMsg = 'لم يتم فتح المستوى التالي. المطلوب: درجة ' + ar(L.pass) + ' فأعلى. إعادة الاختبار بعد إعادة التدريب وموافقة المشرف الفني.';
    } else {
      nextMsg = 'درجة الأسئلة الاختيارية: ' + fmtNum(att.mcqPts) + ' من ٨٠. تُستكمل النتيجة بعد تقييم المشرف للأسئلة المفتوحة (٢٠ درجة).';
    }
    app.innerHTML =
      '<div class="card">' +
      '<div class="score-wrap"><div class="ring" style="background:conic-gradient(' + color + ' ' + (pct * 3.6) + 'deg, var(--g100) 0)">' +
      '<div style="position:absolute;inset:12px;background:#fff;border-radius:50%"></div>' +
      '<div class="val" style="position:relative">' + (att.score == null ? fmtNum(att.mcqPts) : fmtNum(att.score)) +
      '<small>' + (att.score == null ? 'من ٨٠ (مبدئي)' : 'من ١٠٠') + '</small></div></div>' +
      '<div><div class="muted">' + esc(t.name) + (t.emp ? ' · ' + esc(t.emp) : '') + ' · ' + today(att.date) + '</div>' +
      '<h1>' + esc(L.name) + ' <span class="code">' + esc(L.short) + '</span></h1>' +
      '<div class="decision ' + dcs.cls + '">' + esc(dcs.label) + '</div>' +
      '<div class="stats"><div class="stat">درجة النجاح: <b>' + ar(L.pass) + '٪</b></div>' +
      '<div class="stat">صحيحة: <b>' + ar(att.correct) + '</b></div><div class="stat">خاطئة: <b>' + ar(att.wrong) + '</b></div>' +
      '<div class="stat">المحاولة: <b>' + ar(ai + 1) + '</b></div>' +
      (att.started ? '<div class="stat">الوقت المستغرق: <b>' + fmtClock(att.date - att.started) + '</b>' + (att.limitMin ? ' من ' + ar(att.limitMin) + ' د' : '') + '</div>' : '') + '</div>' +
      (att.timedOut ? '<div class="banner" style="margin-top:10px">انتهى وقت الاختبار وسُلّم تلقائياً. الأسئلة غير المُجاب عنها (' + ar(unansweredCount(code, att)) + ') حُسبت خاطئة.</div>' : '') +
      '<p class="muted" style="margin-top:10px">' + esc(nextMsg) + '</p></div></div>' +
      '<div class="actions"><button class="btn btn-primary" id="pdf">⬇ تصدير PDF (الاختبار مع النتيجة)</button>' +
      '<button class="btn btn-wa" id="wa-send">' + WA_ICON + '<span>إرسال النتيجة واتساب</span></button>' +
      (fromSupervisor ? '<button class="btn btn-ghost" id="back-sup">رجوع للوحة المشرف</button>' : '<button class="btn btn-ghost" id="back">لوحة المستويات</button>') + '</div>' +
      '<p class="muted" id="sync-note" style="margin-top:8px;color:var(--ok);font-weight:700"></p>' +
      '<p class="muted" style="margin-top:8px">في نافذة الطباعة اختر «حفظ بتنسيق PDF / Save as PDF» كوجهة.</p>' +
      '</div>' +
      '<div class="card" style="margin-top:18px"><h2>مراجعة الإجابات</h2>' +
      '<div class="legend"><span class="lg-ok">الإجابة الصحيحة / إجابتك الصحيحة</span><span class="lg-warn">إجابتك الخاطئة</span></div>' +
      reviewHTML(code, att) + '</div>';
    document.getElementById('pdf').onclick = function () { exportPDF(tid, code, ai); };
    document.getElementById('wa-send').onclick = function () { shareResultFlow(tid, code, ai); };
    var b = document.getElementById('back'); if (b) b.onclick = function () { render(); };
    var bs = document.getElementById('back-sup'); if (bs) bs.onclick = renderSupervisor;
    window.scrollTo(0, 0);
  }

  /* ---------- تصدير PDF ---------- */
  function exportPDF(tid, code, ai, after) {
    var t = state.techs[tid], L = LEVELS[code], att = lvState(t, code).attempts[ai];
    var key = SEALED.keys[code], dcs = decisionFor(att, L), sec = null;
    var dur = att.started ? Math.max(1, Math.round((att.date - att.started) / 60000)) : null;
    var qhtml = L.questions.map(function (q) {
      var h = '';
      if (q.s !== sec) { sec = q.s; h += '<div class="p-sec">' + esc(sec) + '</div>'; }
      if (q.open) {
        var sc = att.openScores && att.openScores[q.n] != null ? fmtNum(att.openScores[q.n]) + ' / ١٠' : 'بانتظار التقييم';
        return h + '<div class="p-q"><div class="qt">' + ar(q.n) + '. ' + esc(q.q) + ' <span style="color:#a86b00">[' + sc + ']</span></div>' +
          '<div class="p-open">' + esc(att.open[q.n] || '') + '</div></div>';
      }
      var ans = att.answers[q.n], ok = +key[q.n - 1];
      return h + '<div class="p-q"><div class="qt">' + ar(q.n) + '. ' + esc(q.q) + (ans === ok ? ' ✔' : ' ✘') + '</div>' +
        q.o.map(function (o, i) {
          var cls = i === ok ? 'correct' : (i === ans ? 'wrong' : '');
          var tag = i === ok ? (ans === ok ? ' — إجابة الفني (صحيحة)' : ' — الإجابة الصحيحة') : (i === ans ? ' — إجابة الفني (خاطئة)' : '');
          return '<div class="p-o ' + cls + '">' + LETTERS[i] + ') ' + esc(o) + tag + '</div>';
        }).join('') + '</div>';
    }).join('');
    document.getElementById('print-root').innerHTML =
      '<div class="p-head"><div><div class="t1">صبرة تك — Sabra Tek</div><div class="t2">دليل الاعتماد الفني الموحد — أكاديمية صبرة تك</div></div>' +
      '<div style="text-align:left"><div class="t1" style="font-size:13pt">نتيجة الاختبار النظري</div><div class="t2">' + esc(L.header) + '</div></div></div>' +
      '<table class="p-info"><tr><td class="k">اسم الفني</td><td>' + esc(t.name) + '</td><td class="k">الرقم</td><td>' + esc(t.emp || '—') + '</td></tr>' +
      '<tr><td class="k">المستوى</td><td>' + esc(L.name) + ' (' + esc(L.short) + ')</td><td class="k">التخصص</td><td>' + esc(L.spec) + '</td></tr>' +
      '<tr><td class="k">تاريخ الاختبار</td><td>' + today(att.date) + ' — ' + nowTime(att.date) + '</td><td class="k">المحاولة / المدة</td><td>' + ar(ai + 1) + (dur ? ' / ' + ar(dur) + ' دقيقة' : '') + '</td></tr></table>' +
      '<div class="p-score"><div><div>الدرجة</div><div class="big">' + (att.score == null ? fmtNum(att.mcqPts) + ' / ٨٠' : fmtNum(att.score) + ' / ١٠٠') + '</div></div>' +
      '<div><div>درجة النجاح</div><div class="big">' + ar(L.pass) + '٪</div></div>' +
      '<div><div>صحيحة / خاطئة</div><div class="big">' + ar(att.correct) + ' / ' + ar(att.wrong) + '</div></div>' +
      '<div style="flex:1.6"><div>قرار الاعتماد</div><div class="big" style="font-size:12.5pt;padding-top:6px">' + esc(dcs.label) + '</div>' +
      (att.decision === 'excellent' || att.decision === 'pass' ? '<div>المسمى: ' + esc(L.title) + '</div>' : '') + '</div></div>' +
      '<div style="font-size:9pt;margin-bottom:6px">الأخضر: الإجابة الصحيحة · البرتقالي: إجابة الفني الخاطئة</div>' +
      qhtml +
      '<div class="p-note">معايير القرار: ٩٠–١٠٠ معتمد بامتياز / درجة النجاح فأعلى: معتمد / أقل من درجة النجاح بعشر درجات: معتمد مع توصية تدريبية إلزامية / دون ذلك: غير معتمد ويعاد الاختبار بنموذج مختلف بعد إعادة التدريب. ' +
      'الاختبار النظري شرط لدخول التقييم العملي (وزن لا يقل عن ٤٠٪ من القرار النهائي)، ولا يُمنح الاعتماد النهائي إلا باجتياز الاختبارين معاً وتوقيع المشرف الفني. جميع الضغوط بوحدة PSI.</div>' +
      '<div class="p-sign"><div>توقيع الفني</div><div>توقيع المشرف الفني</div><div>اعتماد الإدارة — م. محمد شعبان</div></div>';
    var who = String(t.emp || '').replace(/[^0-9A-Za-z]/g, '') || hashId(t.name.trim().toLowerCase()).slice(1, 9);
    var fname = 'SabraTek_' + L.short.replace('+', '-') + '_' + who + '_' + new Date(att.date).toISOString().slice(0, 10);
    var inClaude = !!(window.claude && typeof window.claude.use === 'function');
    var dlP = inClaude ? window.claude.use('downloads') : Promise.resolve(null);
    dlP.then(function (dl) {
      var canBuild = window.SabraPDF && window.SabraPDF.available();
      if (!canBuild || (inClaude && !dl)) {
        var oldTitle = document.title;
        document.title = fname;
        var restore = function () { document.title = oldTitle; window.removeEventListener('afterprint', restore); };
        window.addEventListener('afterprint', restore);
        setTimeout(function () { window.print(); if (after) after(null, fname); }, 60);
        return;
      }
      var closeWait = modal('<div style="text-align:center"><div class="spinner"></div><p>جارٍ إنشاء ملف PDF...</p></div>');
      var built = null;
      window.SabraPDF.build(pdfModel(t, L, att, ai, dur, dcs)).then(function (blob) {
        closeWait(); built = blob;
        if (dl) return dl.save({ filename: fname + '.pdf', data: blob });
        var a = document.createElement('a');
        a.href = URL.createObjectURL(blob); a.download = fname + '.pdf';
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(function () { URL.revokeObjectURL(a.href); }, 60000);
      }).then(function () { if (after) after(built, fname); }, function (e) {
        closeWait();
        if (e && e.code === 'declined') { if (after && built) after(built, fname); return; }
        showToast('تعذّر حفظ ملف PDF' + (e && e.code === 'host_unavailable' ? ' في هذا التطبيق. افتح الرابط من متصفح أو كمبيوتر.' : '. حاول مرة أخرى.'));
      });
    });
  }

  function pdfModel(t, L, att, ai, dur, dcs) {
    var key = SEALED.keys[L.code], sections = [], cur = null;
    L.questions.forEach(function (q) {
      if (!cur || cur.name !== q.s) { cur = { name: q.s, items: [] }; sections.push(cur); }
      if (q.open) {
        var sc = att.openScores && att.openScores[q.n] != null ? fmtNum(att.openScores[q.n]) + ' / ١٠' : 'بانتظار التقييم';
        cur.items.push({ q: ar(q.n) + '. ' + q.q + '  [' + sc + ']', open: true, answer: att.open[q.n] || '' });
        return;
      }
      var ans = att.answers[q.n], ok = +key[q.n - 1];
      cur.items.push({
        q: ar(q.n) + '. ' + q.q + (ans === ok ? '  ✔' : ans == null ? '  — لم يُجب' : '  ✘'),
        opts: q.o.map(function (o, i) {
          return { t: LETTERS[i] + ') ' + o, cls: i === ok ? 'correct' : (i === ans ? 'wrong' : ''),
            tag: i === ok ? (ans === ok ? 'إجابة الفني (صحيحة)' : 'الإجابة الصحيحة') : (i === ans ? 'إجابة الفني (خاطئة)' : '') };
        })
      });
    });
    var good = att.decision === 'excellent' || att.decision === 'pass';
    var dColor = att.decision === 'pending' ? ['#fff6e0', '#a86b00'] : good ? ['#e5f6ec', '#0f6b39'] : att.decision === 'conditional' ? ['#fff1e3', '#a24f00'] : ['#fdecea', '#b3261e'];
    return {
      subtitle: L.header,
      runHead: 'صبرة تك — ' + t.name + ' — ' + L.name + ' (' + L.short + ')',
      info: [
        ['اسم الفني', t.name, 'الرقم', t.emp || '—'],
        ['المستوى', L.name + ' (' + L.short + ')', 'التخصص', L.spec],
        ['تاريخ الاختبار', today(att.date) + ' — ' + nowTime(att.date), 'المحاولة / المدة', ar(ai + 1) + (dur ? ' / ' + ar(dur) + ' دقيقة' : '')]
      ],
      boxes: [
        ['الدرجة', att.score == null ? fmtNum(att.mcqPts) + ' / ٨٠' : fmtNum(att.score) + ' / ١٠٠'],
        ['درجة النجاح', ar(L.pass) + '٪'],
        ['صحيحة / خاطئة', ar(att.correct) + ' / ' + ar(att.wrong)],

        ['قرار الاعتماد', dcs.label, dColor[0], dColor[1]]
      ],
      decisionSub: good ? 'المسمى: ' + L.title : '',
      legend: 'الأخضر: الإجابة الصحيحة · البرتقالي: إجابة الفني الخاطئة' + (att.timedOut ? ' · انتهى الوقت وسُلّم الاختبار تلقائياً، وغير المُجاب حُسب خاطئاً' : ''),
      sections: sections,
      note: 'معايير القرار: ٩٠–١٠٠ معتمد بامتياز / درجة النجاح فأعلى: معتمد / أقل من درجة النجاح بعشر درجات: معتمد مع توصية تدريبية إلزامية / دون ذلك: غير معتمد ويعاد الاختبار بنموذج مختلف بعد إعادة التدريب. الاختبار النظري شرط لدخول التقييم العملي (وزن لا يقل عن ٤٠٪ من القرار النهائي)، ولا يُمنح الاعتماد النهائي إلا باجتياز الاختبارين معاً وتوقيع المشرف الفني. جميع الضغوط بوحدة PSI.',
      signs: ['توقيع الفني', 'توقيع المشرف الفني', 'اعتماد الإدارة — م. محمد شعبان'],
      footer: 'أكاديمية صبرة تك — الرياض · ' + t.name + ' · ' + L.short
    };
  }

  /* ---------- لوحة المشرف ---------- */
  var supUnlocked = false;
  function askPin(cb) {
    if (supUnlocked) return cb();
    modal('<h3>دخول المشرف الفني</h3><div class="field" style="margin-top:12px"><label>الرمز السري</label><input type="password" id="pin" inputmode="numeric"></div>' +
      '<div class="error" id="pin-err"></div><div class="actions"><button class="btn btn-primary" data-ok>دخول</button><button class="btn btn-ghost" data-c>إلغاء</button></div>',
      function (m, close) {
        var inp = m.querySelector('#pin'); inp.focus();
        var ok = function () {
          if (inp.value === state.pin) { supUnlocked = true; close(); cb(); }
          else m.querySelector('#pin-err').textContent = 'الرمز غير صحيح.';
        };
        m.querySelector('[data-ok]').onclick = ok;
        inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') ok(); });
        m.querySelector('[data-c]').onclick = close;
      });
  }

  function renderSupervisor() {
    if (SUP_MODE) setTop(); else document.getElementById('btn-home').classList.remove('hidden');
    var ids = Object.keys(state.techs).sort(function (a, b) { return state.techs[b].created - state.techs[a].created; });
    var rows = ids.map(function (id) {
      var t = state.techs[id];
      var cells = ORDER.map(function (c) {
        var st = levelStatus(t, c), s = lvState(t, c), last = s.attempts[s.attempts.length - 1];
        var bg = { passed: 'var(--ok-bg);color:var(--ok)', failed: 'var(--warn-bg);color:var(--warn)', conditional: 'var(--warn-bg);color:var(--warn)',
          pending: '#fff6e0;color:#a86b00', open: '#e3f3fc;color:var(--primary)', locked: 'var(--g100);color:var(--g500)' }[st];
        var txt = LEVELS[c].short.replace('+', '') + (last && last.score != null ? ' ' + fmtNum(last.score) : '');
        return '<span class="mini" style="background:' + bg + '">' + esc(txt) + '</span>';
      }).join('');
      var acts = '';
      ORDER.forEach(function (c) {
        var s = lvState(t, c), st = levelStatus(t, c);
        if (s.attempts.length) acts += '<button class="btn btn-ghost btn-sm" data-res="' + esc(id) + '|' + c + '">نتيجة ' + LEVELS[c].short + '</button> ';
        if (st === 'pending') acts += '<button class="btn btn-accent btn-sm" data-grade="' + esc(id) + '|' + c + '">تقييم ' + LEVELS[c].short + '</button> ';
        if (st === 'failed' || st === 'conditional') acts += '<button class="btn btn-primary btn-sm" data-retake="' + esc(id) + '|' + c + '">السماح بإعادة ' + LEVELS[c].short + '</button> ';
      });
      if (t.phone) acts += waButton(waLink(t.phone, inviteText(t.name)), 'إرسال الرابط', 'btn-wa btn-sm') + ' ';
      acts += '<button class="btn btn-danger btn-sm" data-del="' + esc(id) + '">حذف</button>';
      return '<tr><td><b>' + esc(t.name) + '</b>' + (t._remote ? ' <span class="mini" style="background:#e3f3fc;color:var(--primary)">رابط عام</span>' : '') + '<div class="muted">' + esc(t.emp || '') + (t.phone ? '<br><span dir="ltr">+' + esc(t.phone) + '</span>' : '') + '</div>' + presenceLine(t) + '</td><td>' + cells + '</td><td>' + acts + '</td></tr>';
    }).join('');
    app.innerHTML =
      '<div class="card"><div class="dash-head"><div><h1>لوحة المشرف الفني</h1><p class="muted">' + (SUP_MODE ? 'نتائج جميع الفنيين من رابط الاختبار العام،' : cloud ? 'سجلات جميع الفنيين في السجل المشترك،' : 'سجلات الفنيين المحفوظة على هذا الجهاز،') + ' تقييم الأسئلة المفتوحة، والسماح بإعادة الاختبار بعد إعادة التدريب.</p></div>' +
      '<div class="actions" style="margin-top:0"><button class="btn btn-ghost btn-sm" id="exp">تصدير نسخة احتياطية</button>' +
      '<label class="btn btn-ghost btn-sm">استيراد نسخة<input type="file" id="imp" accept=".json" hidden></label>' +
      (cloud || SUP_MODE ? '' : '<button class="btn btn-ghost btn-sm" id="chpin">تغيير الرمز السري</button>') +
      '<button class="btn btn-ghost btn-sm" id="sup-out">خروج المشرف</button></div></div>' +
      (!cloud && !SUP_MODE && state.pin === DEFAULT_SUPERVISOR_PIN ? '<p class="error">تنبيه: الرمز السري ما زال الافتراضي (١٢٣٤). غيّره الآن.</p>' : '') +
      (remoteNote ? '<div class="banner">' + esc(remoteNote) + '</div>' : '') +
      (cloud || SUP_MODE ? '<div class="actions" style="margin:0 0 12px"><button class="btn btn-primary btn-sm" id="reload-remote">تحديث نتائج الفنيين</button></div>' : '') +
      '<div class="invite"><h3>إرسال رابط الاختبار لفني عبر واتساب</h3>' +
      '<p class="muted">يُرسل رابط صفحة الاختبار العامة فقط (بدون رابط Claude وبدون لوحة المشرف). الفني لا يحتاج حساباً، وتصلك نتيجته هنا تلقائياً مع نسخة PDF عبر واتساب.</p>' +
      '<div class="invite-grid"><div class="field"><label for="inv-name">اسم الفني</label><input id="inv-name" placeholder="اختياري"></div>' +
      '<div class="field"><label for="inv-phone">جوال الفني (واتساب) *</label><input id="inv-phone" inputmode="tel" placeholder="05xxxxxxxx"></div></div>' +
      '<div class="error" id="inv-err"></div><div id="inv-out"></div>' +
      '<div class="actions" style="margin-top:4px"><button class="btn btn-wa" id="inv-go">' + WA_ICON + '<span>تجهيز رسالة الدعوة</span></button></div>' +
      '<div class="field" style="margin-top:16px"><label for="tech-link">رابط الاختبار للفنيين</label>' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap"><input id="tech-link" dir="ltr" style="flex:1;min-width:0" value="' + esc(techLink()) + '">' +
      '<button class="btn btn-ghost btn-sm" id="tech-link-save">حفظ</button></div><div class="muted" id="tech-link-msg"></div></div>' +
      '<div class="field" style="margin-top:16px"><label for="sup-phone">رقم واتساب المشرف (تُرسل إليه نتائج الفنيين)</label>' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap"><input id="sup-phone" inputmode="tel" style="max-width:240px" value="' + esc('0' + supPhone().replace(/^966/, '')) + '">' +
      '<button class="btn btn-ghost btn-sm" id="sup-phone-save">حفظ</button></div><div class="muted" id="sup-phone-msg"></div></div></div>' +
      (ids.length ? '<div class="table-scroll"><table class="grid"><thead><tr><th>الفني</th><th>المستويات (آخر درجة)</th><th>إجراءات</th></tr></thead><tbody>' + rows + '</tbody></table></div>'
        : '<p class="muted">لا توجد سجلات فنيين على هذا الجهاز بعد.</p>') + '</div>';

    var split = function (v) { var i = v.lastIndexOf('|'); return [v.slice(0, i), v.slice(i + 1)]; };
    app.querySelectorAll('[data-res]').forEach(function (b) {
      b.onclick = function () { var p = split(b.getAttribute('data-res')); renderResult(p[0], p[1], lvState(state.techs[p[0]], p[1]).attempts.length - 1, true); };
    });
    app.querySelectorAll('[data-grade]').forEach(function (b) {
      b.onclick = function () { var p = split(b.getAttribute('data-grade')); renderGrade(p[0], p[1]); };
    });
    app.querySelectorAll('[data-retake]').forEach(function (b) {
      b.onclick = function () {
        var p = split(b.getAttribute('data-retake')), t = state.techs[p[0]];
        confirmBox('السماح بإعادة الاختبار', 'أؤكد أن ' + esc(t.name) + ' أتم إعادة التدريب على مستوى ' + LEVELS[p[1]].short + '.', 'تأكيد', function () {
          if (t._remote) { remoteRetake(t, p[1]).then(function () { lvState(t, p[1]).retakeAllowed = true; renderSupervisor(); }, function () { showToast('تعذّر الحفظ في Supabase.'); }); return; }
          lvState(t, p[1]).retakeAllowed = true; save(); renderSupervisor();
        });
      };
    });
    app.querySelectorAll('[data-del]').forEach(function (b) {
      b.onclick = function () {
        var id = b.getAttribute('data-del'), t = state.techs[id];
        confirmBox('حذف سجل الفني', 'سيتم حذف جميع نتائج ' + esc(t.name) + ' من هذا الجهاز نهائياً. صدّر نسخة احتياطية أولاً إذا لزم.', 'حذف', function () {
          if (t._remote) remoteDelete(t).catch(function () { showToast('تعذّر الحذف من Supabase.'); });
          else if (cloud && t._uid) cloud.db.doc('results/' + t._uid + '/techs/' + t._doc).delete().catch(function () { showToast('تعذّر الحذف من السجل المشترك.'); });
          delete state.techs[id]; if (state.current === id) state.current = null; save(); renderSupervisor();
        });
      };
    });
    document.getElementById('exp').onclick = function () {
      var out = { techs: {} };
      Object.keys(state.techs).forEach(function (k) { out.techs[k] = techBody(state.techs[k]); });
      var text = JSON.stringify(out, null, 1), fn = 'SabraTek_assessment_backup_' + new Date().toISOString().slice(0, 10) + '.json';
      var dlP = window.claude && typeof window.claude.use === 'function' ? window.claude.use('downloads') : Promise.resolve(null);
      dlP.then(function (dl) {
        if (dl) return dl.save({ filename: fn, data: text }).catch(function (e) { if (!e || e.code !== 'declined') showToast('تعذّر حفظ الملف.'); });
        var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
        a.download = fn; a.click();
      });
    };
    document.getElementById('imp').onchange = function (e) {
      var f = e.target.files[0]; if (!f) return;
      var r = new FileReader();
      r.onload = function () {
        try {
          var data = JSON.parse(r.result);
          if (!data.techs) throw new Error();
          Object.keys(data.techs).forEach(function (id) {
            var t = data.techs[id];
            if (cloud) {
              var nid = cloud.uid + '|' + hashId(String(t.name || id).trim().replace(/\s+/g, ' ').toLowerCase());
              t._uid = cloud.uid; t._doc = nid.split('|')[1]; t._last = ''; state.techs[nid] = t;
            } else state.techs[id] = t;
          });
          save(); renderSupervisor();
        } catch (err) { showToast('ملف غير صالح.'); }
      };
      r.readAsText(f);
    };
    if (!cloud && !SUP_MODE) document.getElementById('chpin').onclick = function () {
      modal('<h3>تغيير الرمز السري</h3><div class="field" style="margin-top:12px"><label>الرمز الجديد (٤ أرقام على الأقل)</label><input type="password" id="np"></div>' +
        '<div class="error" id="np-err"></div><button class="btn btn-primary" data-ok>حفظ</button>', function (m, close) {
        m.querySelector('[data-ok]').onclick = function () {
          var v = m.querySelector('#np').value.trim();
          if (v.length < 4) { m.querySelector('#np-err').textContent = 'الرمز قصير جداً.'; return; }
          state.pin = v; save(); close(); renderSupervisor();
        };
      });
    };
    document.getElementById('sup-out').onclick = function () { if (SUP_MODE) { setSession(null); state.techs = {}; return renderSupLogin(); } supUnlocked = false; render(); };
    var rr = document.getElementById('reload-remote');
    if (rr) rr.onclick = function () { if (SUP_MODE) supLoadThen(renderSupervisor); else loadAllThen(renderSupervisor); };
    document.getElementById('inv-go').onclick = function () {
      var ph = normPhone(document.getElementById('inv-phone').value), nm = document.getElementById('inv-name').value.trim();
      var err = document.getElementById('inv-err'), out = document.getElementById('inv-out');
      if (!ph) { err.textContent = 'اكتب رقم جوال صحيح (مثال: 0501234567).'; out.innerHTML = ''; return; }
      err.textContent = '';
      out.innerHTML = '<div class="actions">' + waButton(waLink(ph, inviteText(nm)), 'فتح واتساب وإرسال الدعوة') + '</div>';
    };
    document.getElementById('tech-link-save').onclick = function () {
      var v = document.getElementById('tech-link').value.trim(), msg = document.getElementById('tech-link-msg');
      if (!/^https:\/\/\S+$/.test(v)) { msg.textContent = 'اكتب رابطاً يبدأ بـ https://'; return; }
      state.settings = Object.assign({}, state.settings, { techLink: v });
      if (cloud) cloud.db.doc('settings/config').set(state.settings).then(function () { msg.textContent = 'تم الحفظ.'; }, function () { msg.textContent = 'تعذّر الحفظ.'; });
      else { save(); msg.textContent = 'تم الحفظ على هذا الجهاز.'; }
    };
    document.getElementById('sup-phone-save').onclick = function () {
      var ph = normPhone(document.getElementById('sup-phone').value), msg = document.getElementById('sup-phone-msg');
      if (!ph) { msg.textContent = 'رقم غير صحيح.'; return; }
      state.settings = Object.assign({}, state.settings, { supPhone: ph });
      if (cloud) {
        cloud.db.doc('settings/config').set(state.settings).then(function () { msg.textContent = 'تم الحفظ.'; },
          function () { msg.textContent = 'تعذّر الحفظ، حاول مرة أخرى.'; });
      } else { save(); msg.textContent = 'تم الحفظ على هذا الجهاز.'; }
    };
  }

  function renderGrade(tid, code) {
    var t = state.techs[tid], L = LEVELS[code], s = lvState(t, code), ai = s.attempts.length - 1, att = s.attempts[ai];
    var opens = L.questions.filter(function (q) { return q.open; });
    var rub = BANK.rubric.map(function (r) { return '<li>' + esc(r[0]) + ' — ' + ar(r[1]) + '٪</li>'; }).join('');
    app.innerHTML =
      '<div class="card"><h1>تقييم الأسئلة المفتوحة — ' + esc(L.short) + '</h1>' +
      '<p class="muted">' + esc(t.name) + ' · درجة الأسئلة الاختيارية: ' + fmtNum(att.mcqPts) + ' من ٨٠. قيّم كل سؤال من ١٠ درجات وفق الجدول؛ تُحوَّل كل ١٠ درجات إلى درجتين من الدرجة الكلية.</p>' +
      '<div class="rules"><b>جدول تقييم الأسئلة المفتوحة (١٠ درجات لكل سؤال):</b><ul style="margin-top:6px">' + rub + '</ul></div>' +
      opens.map(function (q) {
        var v = att.openScores && att.openScores[q.n] != null ? att.openScores[q.n] : '';
        return '<div class="grade-q" style="margin-top:12px"><div class="q-num">السؤال ' + ar(q.n) + '</div><div class="q-text" style="font-size:1rem">' + esc(q.q) + '</div>' +
          '<div class="open-box">' + esc(att.open[q.n] || '') + '</div>' +
          '<div class="model"><b>عناصر الإجابة النموذجية:</b> ' + esc(SEALED.model[q.n] || '') + '</div>' +
          '<div style="margin-top:10px">الدرجة (٠–١٠): <input type="number" min="0" max="10" step="0.5" data-sc="' + q.n + '" value="' + esc(v) + '"></div></div>';
      }).join('') +
      '<div class="error" id="g-err"></div><div class="actions"><button class="btn btn-primary" id="g-save">اعتماد التقييم واحتساب النتيجة</button>' +
      '<button class="btn btn-ghost" id="g-back">رجوع</button></div></div>';
    document.getElementById('g-back').onclick = renderSupervisor;
    document.getElementById('g-save').onclick = function () {
      var sc = {}, bad = false;
      app.querySelectorAll('[data-sc]').forEach(function (inp) {
        var v = parseFloat(inp.value);
        if (isNaN(v) || v < 0 || v > 10) bad = true; else sc[inp.getAttribute('data-sc')] = v;
      });
      if (bad) { document.getElementById('g-err').textContent = 'أدخل درجة صحيحة بين ٠ و ١٠ لكل سؤال.'; return; }
      att.openScores = sc; att.gradedAt = Date.now();
      applyResult(t, code, att); save();
      if (t._remote) {
        remoteGrade(t, code, ai, att).then(function () { renderResult(tid, code, ai, true); },
          function () { showToast('تعذّر حفظ التقييم في Supabase. حاول مرة أخرى.'); });
        return;
      }
      renderResult(tid, code, ai, true);
    };
  }

  initSpeech();
  boot();
})();
