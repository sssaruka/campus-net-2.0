/* ============================================================
   校园网 2.0 —— 假后台（mock api）
   作用：用 setTimeout 模拟真实网络的延迟和异步返回，
        让前端练习「提交中 → 拿到结果」的完整流程。
   约定：所有接口返回 Promise，成功 { ok: true, data }，失败 { ok: false, message }
   测试失败场景：注册邮箱填 taken@example.com 会返回失败
   ============================================================ */
(function (global) {
  'use strict';

  var DELAY = 600;   /* 模拟网络延迟（毫秒） */
  var USER_DB_KEY = 'campus_net_2_users';   /* 假后台的「用户表」 */

  /* ---------- 假后台自己的用户表（存在 localStorage 里当数据库） ----------
     注意：明文存密码只是为了教学演示！真实项目里密码一定是在
     服务器端加密（哈希）后保存，绝不明文存储，更不会发回浏览器。 */
  function loadUsers() {
    try { return JSON.parse(global.localStorage.getItem(USER_DB_KEY)) || []; }
    catch (e) { return []; }
  }

  function saveUsers(list) {
    try { global.localStorage.setItem(USER_DB_KEY, JSON.stringify(list)); } catch (e) {}
  }

  var api = {

    /* 注册：data = { nickname, email, password, degree, year } */
    register: function (data) {
      return new Promise(function (resolve) {
        setTimeout(function () {
          var taken = data.email === 'taken@example.com' ||
                      loadUsers().some(function (u) { return u.email === data.email; });
          if (taken) {
            resolve({ ok: false, message: '该邮箱已被注册' });
          } else {
            /* 「后台」把新用户写进用户表（密码只做演示用） */
            var users = loadUsers();
            users.push({ nickname: data.nickname, email: data.email, password: data.password });
            saveUsers(users);
            resolve({ ok: true, data: { nickname: data.nickname, email: data.email } });
          }
        }, DELAY);
      });
    },

    /* 登录：data = { email, password }，去用户表里核对 */
    login: function (data) {
      return new Promise(function (resolve) {
        setTimeout(function () {
          var user = null;
          loadUsers().some(function (u) {
            if (u.email === data.email) { user = u; return true; }
            return false;
          });
          if (!user) {
            resolve({ ok: false, message: '该邮箱尚未注册，请先注册账号' });
          } else if (user.password !== data.password) {
            resolve({ ok: false, message: '邮箱或密码不正确' });
          } else {
            resolve({ ok: true, data: { nickname: user.nickname, email: user.email } });
          }
        }, DELAY);
      });
    }
  };

  global.api = api;
})(window);
