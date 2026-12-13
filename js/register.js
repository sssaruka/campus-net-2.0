/* ============================================================
   登录 / 注册页脚本（T1）
   结构：默认显示「登录」选项卡；没有账号点「去注册」切换
   流程：提交 → JS 校验 → 通过后调假后台 api.login / api.register
        → 成功存 localStorage / 失败显示后台 message
   校验规则：
     登录：1. 邮箱必填且格式正确  2. 密码必填
     注册：1. 昵称必填，2～16 个字符
           2. 邮箱格式正确
           3. 密码 ≥ 8 位，且同时包含字母和数字
           4. 两次密码一致
           5. 必须勾选协议
   ============================================================ */
(function () {
  'use strict';

  var ADMIN_MODE = /(?:[?&]admin=1)(?:&|$)/.test(location.search);

  var EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

  var form = document.getElementById('regForm');
  var loginForm = document.getElementById('loginForm');
  var submitBtn = document.getElementById('submitBtn');
  var loginSubmitBtn = document.getElementById('loginSubmitBtn');
  var successBox = document.getElementById('successBox');
  var failBox = document.getElementById('failBox');
  var userBanner = document.getElementById('userBanner');
  var pageTitle = document.getElementById('pageTitle');

  /* ---------- 学校下拉（多校注册：html 零改动，动态注入） ---------- */
  var schoolSel = document.createElement('select');
  schoolSel.id = 'schoolCode';
  schoolSel.innerHTML = '<option value="">请选择学校</option>';
  api.schools.list().then(function (res) {
    if (res.ok && res.data) {
      schoolSel.innerHTML = '<option value="">请选择学校</option>' + res.data.map(function (s) {
        return '<option value="' + s.code + '">' + s.name + '</option>';
      }).join('');
    }
  });
  var regFirstField = form.querySelector('input, select');
  regFirstField.parentNode.insertBefore(schoolSel, regFirstField);
  var schoolErr = document.createElement('div');
  schoolErr.className = 'form-error';
  schoolErr.id = 'err-schoolCode';
  schoolSel.parentNode.insertBefore(schoolErr, schoolSel.nextSibling);
  schoolSel.addEventListener('change', function () {
    schoolSel.classList.remove('error');
    schoolErr.classList.remove('show');
    schoolErr.textContent = '';
  });

  /* ---------- 工具：显示 / 清除某个字段的红字红框 ---------- */
  function setError(id, msg) {
    var input = document.getElementById(id);
    var err = document.getElementById('err-' + id);
    if (input) input.classList.add('error');
    if (err) { err.textContent = msg; err.classList.add('show'); }
  }

  function clearError(id) {
    var input = document.getElementById(id);
    var err = document.getElementById('err-' + id);
    if (input) input.classList.remove('error');
    if (err) { err.textContent = ''; err.classList.remove('show'); }
  }

  /* ---------- 登录 / 注册 选项卡切换 ---------- */
  function switchTab(name) {
    var isLogin = name === 'login';
    loginForm.classList.toggle('auth-hidden', !isLogin);
    form.classList.toggle('auth-hidden', isLogin);
    document.getElementById('tabLogin').classList.toggle('active', isLogin);
    document.getElementById('tabReg').classList.toggle('active', !isLogin);
    pageTitle.textContent = isLogin ? (ADMIN_MODE ? '管理员登录' : '欢迎回来') : '注册账号';
    failBox.classList.remove('show');   /* 换选项卡时清掉上一张表的失败提示 */
  }

  /* 选项卡按钮 + 底部「去注册 / 去登录」链接共用一套切换 */
  document.querySelectorAll('[data-tab]').forEach(function (el) {
    el.addEventListener('click', function (e) {
      e.preventDefault();               /* 链接 href="#" 只当按钮用，不跳页 */
      switchTab(el.dataset.tab);
    });
  });

  /* ---------- 管理员模式：仅保留登录表单，视觉区分 ---------- */
  if (ADMIN_MODE) {
    document.title = '管理员登录 | 校园网 2.0';
    document.body.classList.add('admin-auth-mode');
    var adminBadge = document.getElementById('adminModeBadge');
    if (adminBadge) adminBadge.hidden = false;
    var pageSub = document.getElementById('pageSub');
    if (pageSub) pageSub.textContent =
      '仅限管理员账号；账密通过后需输入「腾讯身份验证器」6 位动态口令。';
    var tabReg = document.getElementById('tabReg');
    if (tabReg) tabReg.style.display = 'none';
    var regHint = document.querySelector('#loginForm .switch-hint');
    if (regHint) regHint.style.display = 'none';
    switchTab('login');
  }

  /* ---------- 密码 👁 显示/隐藏切换（练习①） ----------
     点一下：password ↔ text 互切，图标跟着换。
     自己的按钮不依赖焦点，随时都能点（Edge 自带的眼睛已用 CSS 藏掉）。 */
  document.querySelectorAll('.pwd-toggle').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var input = document.getElementById(btn.dataset.target);
      var show = input.type === 'password';
      input.type = show ? 'text' : 'password';
      btn.textContent = show ? '🙈' : '👁';
      btn.setAttribute('aria-label', show ? '隐藏密码' : '显示密码');
    });
  });

  /* ---------- 注册：5 项校验，每项返回错误消息，空串代表通过 ---------- */
  function validators(data) {
    return {
      nickname: (data.nickname.length >= 2 && data.nickname.length <= 16)
        ? '' : '昵称需要 2～16 个字符',
      email: EMAIL_RE.test(data.email)
        ? '' : '邮箱格式不正确',
      password: (data.password.length >= 8 && /[a-zA-Z]/.test(data.password) && /\d/.test(data.password))
        ? '' : '密码至少 8 位，且需同时包含字母和数字',
      password2: (data.password2 === data.password && data.password2 !== '')
        ? '' : '两次输入的密码不一致',
      agree: data.agree ? '' : '请先阅读并勾选用户协议'
    };
  }

  /* ---------- 登录：2 项校验 ---------- */
  function loginValidators(data) {
    return {
      loginEmail: (data.loginEmail === '')
        ? '请填写邮箱'
        : (EMAIL_RE.test(data.loginEmail) ? '' : '邮箱格式不正确'),
      loginPassword: data.loginPassword !== '' ? '' : '请填写密码'
    };
  }

  /* ---------- 实时消除：用户一修改某字段，它的错误立刻消失 ---------- */
  ['nickname', 'email', 'password', 'password2', 'loginEmail', 'loginPassword'].forEach(function (id) {
    var input = document.getElementById(id);
    input.addEventListener('input', function () { clearError(id); });
  });
  document.getElementById('agree').addEventListener('change', function () { clearError('agree'); });

  /* ---------- 提交中 / 提交完：按钮状态 ---------- */
  function setBusy(btn, busy, text) {
    btn.disabled = busy;
    btn.textContent = busy ? '提交中…' : text;
  }

  /* ---------- 注册提交 ---------- */
  form.addEventListener('submit', function (e) {
    e.preventDefault();                     /* 不刷新页面 */

    /* 收集表单数据 */
    var data = {
      schoolCode: schoolSel.value,
      nickname: document.getElementById('nickname').value.trim(),
      email: document.getElementById('email').value.trim(),
      password: document.getElementById('password').value,
      password2: document.getElementById('password2').value,
      degree: document.getElementById('degree').value,
      year: document.getElementById('year').value,
      agree: document.getElementById('agree').checked
    };

    /* 先清掉上次的失败提示 */
    failBox.classList.remove('show');

    /* 逐项校验（含学校），收集全部错误（不能只报第一个） */
    var result = validators(data);
    result.schoolCode = data.schoolCode ? '' : '请选择学校';
    var firstErrorId = null;
    Object.keys(result).forEach(function (id) {
      if (result[id]) {
        setError(id, result[id]);
        if (!firstErrorId) firstErrorId = id;
      } else {
        clearError(id);
      }
    });

    /* 有错误：焦点跳到第一个出错字段，停止提交 */
    if (firstErrorId) {
      document.getElementById(firstErrorId).focus();
      return;
    }

    /* 校验通过：按钮禁用防连点 → 调假后台 */
    setBusy(submitBtn, true);

    api.auth.register(data).then(function (res) {
      setBusy(submitBtn, false, '注 册');

      if (res.ok) {
        /* 注册即待审核：不建会话、不自动跳转，提示后切到登录选项卡 */
        successBox.textContent = '✅ 已提交，等待管理员审核。审核通过后即可用邮箱登录。';
        successBox.classList.add('show');
        /* 顺手把邮箱填进登录框，切过去就能登录（审核通过后） */
        document.getElementById('loginEmail').value = res.data.email;
        switchTab('login');
      } else {
        /* 失败：把后端给的 message 显示出来 */
        failBox.textContent = res.message;
        failBox.classList.add('show');
      }
    });
  });

  /* ---------- 登录提交 ---------- */
  loginForm.addEventListener('submit', function (e) {
    e.preventDefault();

    var data = {
      loginEmail: document.getElementById('loginEmail').value.trim(),
      loginPassword: document.getElementById('loginPassword').value
    };

    failBox.classList.remove('show');

    var result = loginValidators(data);
    var firstErrorId = null;
    Object.keys(result).forEach(function (id) {
      if (result[id]) {
        setError(id, result[id]);
        if (!firstErrorId) firstErrorId = id;
      } else {
        clearError(id);
      }
    });

    if (firstErrorId) {
      document.getElementById(firstErrorId).focus();
      return;
    }

    setBusy(loginSubmitBtn, true);

    /* 假后台约定的登录参数是 { email, password }，跟表单字段名对齐一下 */
    api.auth.login({ email: data.loginEmail, password: data.loginPassword }).then(function (res) {
      setBusy(loginSubmitBtn, false, '登 录');

      if (res.ok) {
        /* 管理员两段式：账密通过后要求动态口令，暂不跳转 */
        if (res.data && res.data.mfaRequired) { showMfaStep(res.data.ticket); return; }
        if (ADMIN_MODE && res.data.role !== 'admin' && res.data.role !== 'super') {
          api.auth.logout();
          failBox.textContent = '该账号不是管理员，请使用普通登录入口。';
          failBox.classList.add('show');
          return;
        }
        successBox.textContent = '🎉 登录成功！欢迎回来，' + res.data.nickname + '。正在跳转…';
        successBox.classList.add('show');
        showBanner(res.data.nickname);
        redirectTo();
      } else {
        failBox.textContent = res.message;
        failBox.classList.add('show');
      }
    });
  });

  /* ---------- 管理员动态口令第二步（腾讯身份验证器小程序） ----------
     账密通过后后端返回一次性 ticket；此处注入 6 位口令输入框，
     提交走 api.auth.loginMfa，通过后才有会话。 */
  function showMfaStep(ticket) {
    var old = document.getElementById('mfaBox');
    if (old) old.remove();
    var box = document.createElement('div');
    box.id = 'mfaBox';
    box.style.cssText = 'margin-top:12px;padding:12px;border:1px solid #bae6fd;' +
      'border-radius:8px;background:#f0f9ff';
    box.innerHTML =
      '<label style="display:block;font-size:13px;color:#0369a1;margin-bottom:6px">' +
      '🔑 管理员动态口令：打开微信「腾讯身份验证器」小程序，输入当前 6 位数字</label>' +
      '<input id="mfaCode" inputmode="numeric" maxlength="6" placeholder="6 位动态口令" ' +
      'style="width:100%;box-sizing:border-box;padding:8px;border:1px solid #cbd5e1;' +
      'border-radius:6px;font-size:16px;letter-spacing:4px;text-align:center">' +
      '<button type="button" id="mfaBtn" class="btn" style="margin-top:8px;width:100%">验证并登录</button>';
    loginForm.parentNode.insertBefore(box, loginForm.nextSibling);
    var input = box.querySelector('#mfaCode');
    var btn = box.querySelector('#mfaBtn');
    input.focus();
    input.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') btn.click();
    });
    btn.onclick = function () {
      var code = input.value.trim();
      if (!/^\d{6}$/.test(code)) {
        failBox.textContent = '请输入 6 位动态口令';
        failBox.classList.add('show');
        return;
      }
      btn.disabled = true;
      btn.textContent = '验证中…';
      api.auth.loginMfa(ticket, code).then(function (res) {
        btn.disabled = false;
        btn.textContent = '验证并登录';
        if (res.ok) {
          successBox.textContent = '🎉 登录成功！欢迎回来，' + res.data.nickname + '。正在跳转…';
          successBox.classList.add('show');
          showBanner(res.data.nickname);
          redirectTo();
        } else {
          failBox.textContent = res.message;
          failBox.classList.add('show');
        }
      });
    };
  }

  /* ---------- 页面加载：从 localStorage 恢复已登录用户 ---------- */
  function showBanner(nickname) {
    document.getElementById('userBannerText').textContent =
      '已登录用户：' + nickname + '（刷新页面也不会丢）';
    userBanner.classList.add('show');
  }

  /* ---------- 登录 / 注册成功后：跳回来源页（?redirect=）或首页 ---------- */
  function qs(key) {
    var m = new RegExp('[?&]' + key + '=([^&]*)').exec(location.search);
    return m ? m[1] : null;
  }

  function redirectTo() {
    var target = qs('redirect');
    setTimeout(function () {
      location.href = target ? decodeURIComponent(target) :
        (ADMIN_MODE ? 'admin.html' : 'index.html');
    }, 1200);
  }

  api.auth.me().then(function (res) {
    if (res.ok && res.data) {
      showBanner(res.data.nickname);
      document.getElementById('nickname').value = res.data.nickname;
      document.getElementById('loginEmail').value = res.data.email || '';
      if (ADMIN_MODE && res.data.role !== 'admin' && res.data.role !== 'super') {
        document.getElementById('userBannerText').textContent =
          '当前登录账号不是管理员，请使用普通登录入口。';
      }
    }
  });
})();
