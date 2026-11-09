/* ============================================================
   校园网 2.0 —— 全站会话助手
   依赖：先引入 js/api.js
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

    /* 当前登录用户（同步读会话），未登录返回 null */
    current: function () {
      try {
        var s = JSON.parse(global.localStorage.getItem('campus_net_2_session') || 'null');
        if (!s || !s.userId) return null;
        return global.api.db.find('users', s.userId) || null;
      } catch (e) { return null; }
    },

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

    /* 渲染导航栏登录态：填充页面上所有 [data-auth-slot] */
    mountNavbar: function () {
      var slots = global.document.querySelectorAll('[data-auth-slot]');
      if (!slots.length) return;
      var u = Auth.current();
      Array.prototype.forEach.call(slots, function (slot) {
        if (u) {
          slot.innerHTML =
            '<span class="auth-hello">你好，' + esc(u.nickname) + '</span>' +
            '<button type="button" class="btn btn-outline" id="authLogout">退出</button>';
          slot.querySelector('#authLogout').onclick = function () {
            global.api.auth.logout().then(function () { global.location.reload(); });
          };
        } else {
          slot.innerHTML = '<a href="' + Auth.loginUrl() + '" class="btn btn-outline">注册 / 登录</a>';
        }
      });
    }
  };

  global.Auth = Auth;
})(window);
