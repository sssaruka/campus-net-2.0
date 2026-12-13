/* ============================================================
   校园网 2.0 —— 统一后端门面（api.js）
   对外签名与旧假后端完全一致：Promise + { ok:true,data } / { ok:false,message }
   内部改为 fetch('/api/...')，会话由服务端 HttpOnly Cookie 维持。
   localStorage 只保留「登录态缓存视图」（campus_net_2_session）：
   登录 / me 成功时写入，供 Auth.current() 同步读取；
   事实以服务端为准，写操作权限全部在服务端复核。
   选校缺失时透传 { ok:false, code:'SCHOOL_REQUIRED', message }。
   ============================================================ */
(function (global) {
  'use strict';

  var CACHE_KEY = 'campus_net_2_session';
  var IMG_MAX_BYTES = 1048576;                    /* 图片实存上限 1MB */

  function fail(message, code) { return { ok: false, message: message, code: code }; }

  /* ---------- fetch 基座 ---------- */
  function http(method, path, body) {
    var opts = { method: method, credentials: 'same-origin', headers: {} };
    if (body !== undefined) {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(body);
    }
    return global.fetch('/api' + path, opts).then(function (res) {
      return res.json().catch(function () { return fail('响应解析失败'); });
    }).catch(function () { return fail('网络异常，请稍后重试'); });
  }

  /* ---------- 登录态缓存视图 ---------- */
  function writeCache(user) {
    try {
      global.localStorage.setItem(CACHE_KEY,
        JSON.stringify({ userId: user.id, loginAt: Date.now(), user: user }));
    } catch (e) {}
  }
  function clearCache() {
    try { global.localStorage.removeItem(CACHE_KEY); } catch (e) {}
  }
  function cachedUser() {
    try {
      var s = JSON.parse(global.localStorage.getItem(CACHE_KEY) || 'null');
      return s && s.user ? s.user : null;
    } catch (e) { return null; }
  }

  var api = { IMG_MAX_BYTES: IMG_MAX_BYTES };

  /* ================= schools（学校只读） ================= */
  api.schools = {
    list: function () { return http('GET', '/schools'); },
    current: function () { return http('GET', '/schools/current'); }
  };

  /* ================= auth ================= */
  api.auth = {
    /* 注册进待审核（不建会话），返回 { id, nickname, email, message } */
    register: function (data) {
      data = data || {};
      return http('POST', '/auth/register', {
        schoolCode: data.schoolCode, nickname: data.nickname, email: data.email,
        password: data.password, degree: data.degree, year: data.year
      });
    },

    /* 管理员账密通过后返回 { mfaRequired:true, ticket }（不建会话） */
    login: function (data) {
      data = data || {};
      return http('POST', '/auth/login', { email: data.email, password: data.password })
        .then(function (res) {
          if (res.ok && res.data && res.data.id && !res.data.mfaRequired) writeCache(res.data);
          return res;
        });
    },

    /* 管理员第二步：ticket + 6 位动态口令 */
    loginMfa: function (ticket, code) {
      return http('POST', '/auth/login/mfa', { ticket: ticket, code: code })
        .then(function (res) {
          if (res.ok && res.data && res.data.id) writeCache(res.data);
          return res;
        });
    },

    logout: function () {
      return http('POST', '/auth/logout').then(function (res) {
        clearCache();
        return res;
      });
    },

    /* me：成功同步缓存（登录态恢复 / 服务端踢线后清缓存） */
    me: function () {
      return http('GET', '/auth/me').then(function (res) {
        if (res.ok && res.data) writeCache(res.data);
        else if (res.ok && !res.data) clearCache();
        return res;
      });
    },
    profile: function () { return http('GET', '/auth/profile'); },
    updateProfile: function (d) { return http('PUT', '/auth/profile', d); }
  };

  /* 「全部」是前端的"不过滤"标签，后端契约是空串 */
  function normFilter(v) { return v === '全部' ? '' : (v || ''); }

  /* ================= site / paths ================= */
  api.site = { home: function () { return http('GET', '/site/home'); } };

  api.paths = {
    list: function (q) {
      q = q || {};
      return http('GET', '/paths?keyword=' + encodeURIComponent(q.keyword || '') +
        '&category=' + encodeURIComponent(normFilter(q.category)));
    }
  };

  /* ================= exams ================= */
  /* dataUrl(base64) → Blob（上传走 multipart 二进制，省 33% 流量） */
  function dataUrlToBlob(dataUrl) {
    var parts = dataUrl.split(',');
    var mime = (/^data:(.+?);/.exec(parts[0]) || [])[1] || 'application/octet-stream';
    var bin = global.atob(parts[1]);
    var buf = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
    return new global.Blob([buf], { type: mime });
  }

  api.exams = {
    list: function (q) {
      q = q || {};
      return http('GET', '/exams?keyword=' + encodeURIComponent(q.keyword || '') +
        '&category=' + encodeURIComponent(normFilter(q.category)));
    },

    /* 页面传 { kind, name, size, dataUrl }（exams.js 已用 FileReader 读好）；
       图片转 Blob 组 FormData，非图片仅登记文件名 */
    upload: function (data) {
      data = data || {};
      var fd = new global.FormData();
      fd.append('title', data.title || '');
      fd.append('course', data.course || '');
      fd.append('term', data.term || '');
      fd.append('category', data.category || '');
      if (data.file && data.file.name) {
        if (data.file.kind === 'image' && data.file.dataUrl)
          fd.append('file', dataUrlToBlob(data.file.dataUrl), data.file.name);
        else fd.append('fileName', data.file.name);
      }
      return global.fetch('/api/exams', {
        method: 'POST', credentials: 'same-origin', body: fd
      }).then(function (res) {
        return res.json().catch(function () { return fail('响应解析失败'); });
      }).catch(function () { return fail('网络异常，请稍后重试'); });
    },

    download: function (id) { return http('POST', '/exams/' + id + '/download'); },
    mine: function () { return http('GET', '/exams/mine'); }
  };

  /* ================= posts ================= */
  api.posts = {
    list: function (q) {
      q = q || {};
      return http('GET', '/posts?keyword=' + encodeURIComponent(q.keyword || '') +
        '&board=' + encodeURIComponent(normFilter(q.board)));
    },
    get: function (id) { return http('GET', '/posts/' + id); },
    create: function (data) {
      data = data || {};
      return http('POST', '/posts', {
        board: data.board, title: data.title, content: data.content, meta: data.meta
      });
    },
    reply: function (id, data) {
      return http('POST', '/posts/' + id + '/replies', { content: (data || {}).content });
    },
    mine: function () { return http('GET', '/posts/mine'); }
  };

  /* ================= admin（全部需要管理员会话） ================= */
  api.admin = {
    guard: function () { return http('GET', '/admin/guard'); },
    content: function () { return http('GET', '/admin/content'); },

    reviewExam: function (id, pass) {
      return http('POST', '/admin/exams/' + id + '/review', { pass: !!pass });
    },
    reviewPost: function (id, pass) {
      return http('POST', '/admin/posts/' + id + '/review', { pass: !!pass });
    },
    moderatePost: function (id, action) {
      return http('POST', '/admin/posts/' + id + '/moderate', { action: action });
    },
    deleteReply: function (postId, replyId) {
      return http('DELETE', '/admin/replies/' + replyId);
    },
    toggleExamVisible: function (id, visible) {
      return http('PUT', '/admin/exams/' + id + '/visibility', { visible: !!visible });
    },

    savePath: function (d) {
      return d.id ? http('PUT', '/admin/paths/' + d.id, d)
                  : http('POST', '/admin/paths', d);
    },
    removePath: function (id) { return http('DELETE', '/admin/paths/' + id); },
    saveQuick: function (d) {
      return d.id ? http('PUT', '/admin/quick/' + d.id, d)
                  : http('POST', '/admin/quick', d);
    },
    removeQuick: function (id) { return http('DELETE', '/admin/quick/' + id); },
    updateExam: function (id, d) { return http('PUT', '/admin/exams/' + id, d); },
    createExam: function (d) { return http('POST', '/admin/exams', d); },
    recheckExam: function (id) { return http('POST', '/admin/exams/' + id + '/recheck'); },
    removeExam: function (id) { return http('DELETE', '/admin/exams/' + id); },
    saveCategories: function (list) {
      return http('PUT', '/admin/categories', { list: list || [] });
    },
    saveAnnouncements: function (list) {
      return http('PUT', '/admin/announcements', { list: list || [] });
    },

    listUsers: function (status) {
      return http('GET', '/admin/users' +
        (status ? '?status=' + encodeURIComponent(status) : ''));
    },
    updateUser: function (id, d) { return http('PUT', '/admin/users/' + id, d); },
    createUser: function (d) { return http('POST', '/admin/users', d); },
    setUserStatus: function (id, status) {
      return http('PUT', '/admin/users/' + id + '/status', { status: status });
    },
    setUserRole: function (id, role) {
      return http('PUT', '/admin/users/' + id + '/role', { role: role });
    },
    approveUser: function (id) { return http('POST', '/admin/users/' + id + '/approve'); },
    rejectUser: function (id) { return http('DELETE', '/admin/users/' + id); },

    createSchool: function (d) { return http('POST', '/admin/schools', d); },
    listSchools: function () { return http('GET', '/admin/schools'); },
    setSchoolStatus: function (id, status) {
      return http('PUT', '/admin/schools/' + id + '/status', { status: status });
    },
    appointAdmin: function (schoolId, d) {
      return http('POST', '/admin/schools/' + schoolId + '/admins', d);
    },
    resetTotp: function (id) { return http('POST', '/admin/users/' + id + '/reset-totp'); },

    stats: function () { return http('GET', '/admin/stats'); },
    storageUsage: function () { return http('GET', '/admin/storage'); },
    reset: function () { return http('POST', '/admin/reset'); }
  };

  /* 缓存助手（auth.js 用；api.db 同步门面已随假后端退役） */
  api.cache = { user: cachedUser, clear: clearCache };

  global.api = api;
})(window);
