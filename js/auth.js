/* ============================================================
   校园网 2.0 —— 全站会话助手（学校只读版）
   登录态：服务端 Cookie 会话为事实；localStorage 仅是缓存视图。
   页面加载时 mountNavbar() 会调用 /api/auth/me 刷新缓存。
   ============================================================ */
(function (global) {
  'use strict';

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  var schoolPromise = null;

  function setBadges(name) {
    Array.prototype.forEach.call(
      global.document.querySelectorAll('[data-school-badge]'),
      function (el) { el.textContent = '🏫 ' + (name || '校园网'); });
  }

  function fillSchoolBadges(u) {
    if (u && u.school) { setBadges(u.school.name); return; }
    if (!schoolPromise) schoolPromise = global.api.schools.current();
    schoolPromise.then(function (res) {
      setBadges(res && res.ok && res.data ? res.data.name : '');
    });
  }

  var Auth = {
    current: function () { return global.api.cache.user(); },

    loginUrl: function (redirect) {
      var target = redirect || (global.location.pathname.split('/').pop() + global.location.search);
      return 'register.html?redirect=' + encodeURIComponent(target);
    },

    requireLogin: function () {
      if (Auth.current()) return true;
      global.location.href = Auth.loginUrl();
      return false;
    },

    /* 先渲染缓存视图，再用 /api/auth/me 刷新并重绘；返回 me 的 Promise */
    mountNavbar: function () {
      renderNavbar();
      Auth._ready = global.api.auth.me().then(function (res) {
        renderNavbar();
        return res;
      });
      return Auth._ready;
    },

    ready: function () { return Auth._ready || Promise.resolve(); },

    mountUserCard: function (u) {
      var btn = global.document.querySelector('.user-card a.btn');
      if (!btn) return;
      var card = btn.parentNode;
      var name = global.document.querySelector('.user-card .user-name');
      var sub = global.document.querySelector('.user-card .user-sub');
      var logout = card.querySelector('.user-card-logout');
      if (u) {
        if (name) name.textContent = '你好，' + u.nickname;
        if (sub) sub.textContent = (u.school ? u.school.name + ' · ' : '') +
          '登录后可上传真题、发帖交流';
        btn.textContent = '进入个人中心';
        btn.setAttribute('href', 'profile.html');
        btn.onclick = null;
        if (!logout) {
          logout = global.document.createElement('a');
          logout.className = 'user-card-logout';
          logout.href = '#';
          logout.textContent = '退出登录';
          logout.onclick = function (e) {
            e.preventDefault();
            global.api.auth.logout().then(function () { global.location.reload(); });
          };
          card.appendChild(logout);
        }
      } else {
        if (name) name.textContent = '你好，同学';
        if (sub) sub.textContent = '登录后可上传真题、发帖交流';
        btn.textContent = '立即登录';
        btn.setAttribute('href', Auth.loginUrl('index.html'));
        btn.onclick = null;
        if (logout) logout.remove();
      }
    }
  };

  function renderNavbar() {
    var slots = global.document.querySelectorAll('[data-auth-slot]');
    var u = Auth.current();
    Array.prototype.forEach.call(slots, function (slot) {
      if (u) {
        var schoolTag = u.school ? '（' + esc(u.school.name) + '）' : '';
        slot.innerHTML =
          '<span class="auth-hello">你好，' + esc(u.nickname) + schoolTag + '</span>' +
          '<a href="profile.html" class="btn btn-outline">个人中心</a>' +
          '<button type="button" class="btn btn-outline" id="authLogout">退出</button>';
        slot.querySelector('#authLogout').onclick = function () {
          global.api.auth.logout().then(function () { global.location.reload(); });
        };
      } else {
        var hasHeaderBadge = !!global.document.querySelector(
          '.school-select [data-school-badge]');
        slot.innerHTML =
          (hasHeaderBadge ? '' : '<span class="school-badge" data-school-badge>🏫 …</span>') +
          '<a href="' + Auth.loginUrl() + '" class="btn btn-outline">注册 / 登录</a>';
      }
    });
    fillSchoolBadges(u);
    Auth.mountUserCard(u);
  }

  global.Auth = Auth;
})(window);
