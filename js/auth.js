/* ============================================================
   校园网 2.0 —— 全站会话助手（真后端版）
   依赖：先引入 js/api.js
   登录态：服务端 Cookie 会话为事实；本地 campus_net_2_session 仅是
   缓存视图（登录 / me 时由 api.js 写入），写操作权限一律由服务端复核。
   用法：页面加载后调用 Auth.mountNavbar()；
        写操作前用 Auth.requireLogin() 拦截未登录用户。
   ============================================================ */
(function (global) {
  'use strict';

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  var Auth = {

    /* 当前登录用户（同步读缓存视图），未登录返回 null */
    current: function () { return global.api.cache.user(); },

    /* 登录页地址（带回跳参数，登录成功后跳回来） */
    loginUrl: function (redirect) {
      var target = redirect || (global.location.pathname.split('/').pop() + global.location.search);
      return 'register.html?redirect=' + encodeURIComponent(target);
    },

    /* 写操作前的登录闸门：未登录 → 跳登录页，返回 false */
    requireLogin: function () {
      if (Auth.current()) return true;
      global.location.href = Auth.loginUrl();
      return false;
    },

    /* 渲染导航栏登录态：填充页面上所有 [data-auth-slot]；
       游客额外注入学校切换器（未选校时后端默认中山大学） */
    mountNavbar: function () {
      var slots = global.document.querySelectorAll('[data-auth-slot]');
      var u = Auth.current();
      Array.prototype.forEach.call(slots, function (slot) {
        if (u) {
          var schoolTag = u.school ? '（' + esc(u.school.name) + '）' : '';
          slot.innerHTML =
            '<span class="auth-hello">你好，' + esc(u.nickname) + schoolTag + '</span>' +
            '<button type="button" class="btn btn-outline" id="authLogout">退出</button>';
          slot.querySelector('#authLogout').onclick = function () {
            global.api.auth.logout().then(function () { global.location.reload(); });
          };
        } else {
          slot.innerHTML =
            '<select id="schoolSwitch" class="school-switch" title="切换学校"></select>' +
            '<a href="' + Auth.loginUrl() + '" class="btn btn-outline">注册 / 登录</a>';
          Auth.fillSwitcher(slot.querySelector('#schoolSwitch'));
        }
      });
      Auth.mountUserCard(u);
    },

    /* 首页右侧「个人面板」：接活「立即登录」死链；登录后显示昵称与退出 */
    mountUserCard: function (u) {
      var btn = global.document.querySelector('.user-card a.btn');
      if (!btn) return;                          /* 仅首页有此卡片 */
      var name = global.document.querySelector('.user-card .user-name');
      var sub = global.document.querySelector('.user-card .user-sub');
      if (u) {
        if (name) name.textContent = '你好，' + u.nickname;
        if (sub) sub.textContent = (u.school ? u.school.name + ' · ' : '') +
          '登录后可上传真题、发帖交流';
        btn.textContent = '退出登录';
        btn.removeAttribute('href');
        btn.onclick = function (e) {
          e.preventDefault();
          global.api.auth.logout().then(function () { global.location.reload(); });
        };
      } else {
        btn.setAttribute('href', Auth.loginUrl('index.html'));
        btn.onclick = null;
      }
    },

    /* 游客导航栏的学校切换下拉：显示当前学校，选中即写 Cookie 并刷新 */
    fillSwitcher: function (sel) {
      if (!sel) return;
      global.api.schools.list().then(function (res) {
        if (!res.ok || !res.data.length) return;
        var current = '';
        try { current = decodeURIComponent(
          (global.document.cookie.match(/campus_net_school_name=([^;]+)/) || [])[1] || ''); }
        catch (e) { current = ''; }
        sel.innerHTML = (current
          ? '<option value="" disabled selected hidden>📍 ' + esc(current) + '</option>'
          : '') + res.data.map(function (s) {
          return '<option value="' + esc(s.code) + '">' + esc(s.name) + '</option>';
        }).join('');
        sel.onchange = function () {
          global.api.schools.select(sel.value).then(function () {
            global.location.reload();
          });
        };
      });
    }
  };

  global.Auth = Auth;
})(window);
