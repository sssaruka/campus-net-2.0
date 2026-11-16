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
       游客额外注入学校切换器 */
    mountNavbar: function () {
      Auth.mountSchoolGate();                    /* 先确保有学校上下文 */
      var slots = global.document.querySelectorAll('[data-auth-slot]');
      if (!slots.length) return;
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
    },

    /* 游客导航栏的学校切换下拉：选中即写 Cookie 并刷新 */
    fillSwitcher: function (sel) {
      if (!sel) return;
      global.api.schools.list().then(function (res) {
        if (!res.ok || !res.data.length) return;
        sel.innerHTML = res.data.map(function (s) {
          return '<option value="' + esc(s.code) + '">' + esc(s.name) + '</option>';
        }).join('');
        sel.onchange = function () {
          global.api.schools.select(sel.value).then(function () {
            global.location.reload();
          });
        };
      });
    },

    /* 无学校上下文 → 全屏选校弹层（游客一次选择，Cookie 记一年） */
    mountSchoolGate: function () {
      if (Auth.current()) return;
      global.api.site.home().then(function (res) {
        if (res.code !== 'SCHOOL_REQUIRED') return;
        var d = global.document;
        var mask = d.createElement('div');
        mask.style.cssText = 'position:fixed;inset:0;background:rgba(15,23,42,.6);z-index:9999;' +
          'display:flex;align-items:center;justify-content:center';
        mask.innerHTML = '<div style="background:#fff;border-radius:12px;padding:28px 32px;' +
          'min-width:300px;text-align:center;font-family:system-ui">' +
          '<h3 style="margin:0 0 8px">请选择你的学校</h3>' +
          '<p style="color:#64748b;margin:0 0 16px;font-size:13px">选择后可浏览该校内容，随时可在右上角切换</p>' +
          '<div id="schoolGateList"></div></div>';
        d.body.appendChild(mask);
        global.api.schools.list().then(function (r) {
          if (!r.ok) return;
          d.getElementById('schoolGateList').innerHTML = r.data.map(function (s) {
            return '<button type="button" data-code="' + esc(s.code) + '" style="display:block;' +
              'width:100%;margin:6px 0;padding:10px;border:1px solid #e2e8f0;border-radius:8px;' +
              'background:#f8fafc;cursor:pointer">' + esc(s.name) + '</button>';
          }).join('');
          d.getElementById('schoolGateList').onclick = function (e) {
            var code = e.target && e.target.getAttribute && e.target.getAttribute('data-code');
            if (code) {
              global.api.schools.select(code).then(function () { global.location.reload(); });
            }
          };
        });
      });
    }
  };

  global.Auth = Auth;
})(window);
