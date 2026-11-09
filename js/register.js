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

  var EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

  var form = document.getElementById('regForm');
  var loginForm = document.getElementById('loginForm');
  var submitBtn = document.getElementById('submitBtn');
  var loginSubmitBtn = document.getElementById('loginSubmitBtn');
  var successBox = document.getElementById('successBox');
  var failBox = document.getElementById('failBox');
  var userBanner = document.getElementById('userBanner');
  var pageTitle = document.getElementById('pageTitle');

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
    pageTitle.textContent = isLogin ? '欢迎回来' : '注册账号';
    failBox.classList.remove('show');   /* 换选项卡时清掉上一张表的失败提示 */
  }

  /* 选项卡按钮 + 底部「去注册 / 去登录」链接共用一套切换 */
  document.querySelectorAll('[data-tab]').forEach(function (el) {
    el.addEventListener('click', function (e) {
      e.preventDefault();               /* 链接 href="#" 只当按钮用，不跳页 */
      switchTab(el.dataset.tab);
    });
  });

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

    /* 逐项校验，收集全部错误（不能只报第一个） */
    var result = validators(data);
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
        /* 成功：api 已建立会话（campus_net_2_session），显示绿色提示后跳转 */
        successBox.textContent = '🎉 注册成功！欢迎你，' + res.data.nickname +
                                 '。正在进入网站…';
        successBox.classList.add('show');
        showBanner(res.data.nickname);
        /* 顺手把邮箱填进登录框，切过去就能登录 */
        document.getElementById('loginEmail').value = res.data.email;
        redirectTo();
      } else {
        /* 失败：把假后台给的 message 显示出来 */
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
      location.href = target ? decodeURIComponent(target) : 'index.html';
    }, 1200);
  }

  api.auth.me().then(function (res) {
    if (res.ok && res.data) {
      showBanner(res.data.nickname);
      document.getElementById('nickname').value = res.data.nickname;
      document.getElementById('loginEmail').value = res.data.email || '';
    }
  });
})();
