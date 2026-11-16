/* ============================================================
   校园网 2.0 —— 管理后台脚本（真后端版）
   模块：概览 / 快捷入口 / 企微路径 / 真题资源 / 校园社区 / 注册审批 /
         用户中心 / 公告与设置 / 学校管理（仅平台超管）
   数据层：启动时 guard → 一次拉全量快照（content/stats/storage/待审/
   学校），写操作走 api.admin.* 后 refresh() 重新拉取渲染。
   ============================================================ */
(function () {
  'use strict';

  var viewEl = document.getElementById('view');
  var sideNav = document.getElementById('sideNav');
  var modalRoot = document.getElementById('modalRoot');
  var toastRoot = document.getElementById('toastRoot');

  /* 页面状态：DB 为服务端快照（形状与旧 defaultDB 一致） */
  var ME = null;                 /* 当前管理员（guard 返回） */
  var DB = { quick: [], paths: [], exams: [], posts: [], users: [],
             announce: [], categories: [] };
  var state = {
    view: 'home',
    stats: null, storage: null, pending: [], schools: [],
    kw: { quick: '', paths: '', exams: '', posts: '', users: '' },
    filter: {
      pathStatus: 'all',
      examStatus: 'all', examCat: 'all',
      postBoard: 'all', postStatus: 'all'
    }
  };

  /* ================= 基础工具 ================= */

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function toast(msg, type) {
    var el = document.createElement('div');
    el.className = 'toast' + (type ? ' ' + type : '');
    el.textContent = msg;
    toastRoot.appendChild(el);
    setTimeout(function () { el.remove(); }, 2200);
  }

  /* 服务端返回统一处理：失败弹 message 并中断后续 */
  function handle(res, okMsg) {
    if (res.ok) { if (okMsg) toast(okMsg, 'ok'); refresh(); return true; }
    toast(res.message || '操作失败', 'err');
    return false;
  }

  function findIn(collection, id) {
    var arr = DB[collection] || [];
    for (var i = 0; i < arr.length; i++) if (String(arr[i].id) === String(id)) return arr[i];
    return null;
  }

  function closeModal() { modalRoot.innerHTML = ''; }

  function showModal(inner, onMount) {
    modalRoot.innerHTML = '<div class="modal-mask">' + inner + '</div>';
    modalRoot.querySelector('.modal-mask').addEventListener('click', function (e) {
      if (e.target === this) closeModal();
    });
    if (onMount) onMount(modalRoot);
  }

  /* 确认弹窗：返回 Promise<boolean> */
  function confirmBox(title, text, okText) {
    return new Promise(function (resolve) {
      showModal(
        '<div class="modal" style="width:400px">' +
          '<div class="modal-head">' + esc(title) + '</div>' +
          '<div class="modal-body"><p class="modal-text">' + esc(text) + '</p></div>' +
          '<div class="modal-foot">' +
            '<button class="btn btn-ghost" data-act="confirm-no">取消</button>' +
            '<button class="btn btn-danger" data-act="confirm-yes">' + esc(okText || '确定') + '</button>' +
          '</div>' +
        '</div>'
      );
      var yes = modalRoot.querySelector('[data-act="confirm-yes"]');
      var no = modalRoot.querySelector('[data-act="confirm-no"]');
      yes.onclick = function () { closeModal(); resolve(true); };
      no.onclick = function () { closeModal(); resolve(false); };
    });
  }

  /* 一次性展示 TOTP 绑定码（任命/重置后，关闭不可再看） */
  function showTotpProvision(title, data) {
    showModal(
      '<div class="modal" style="width:460px">' +
        '<div class="modal-head">' + esc(title) + ' · 动态口令绑定</div>' +
        '<div class="modal-body">' +
          '<p class="modal-text">请让该管理员<b>立即</b>打开微信「腾讯身份验证器」小程序 → 添加令牌 → 手动输入以下密钥。此码仅展示一次，关闭后无法再查看。</p>' +
          '<p style="font-size:20px;letter-spacing:2px;text-align:center;background:#f0f9ff;' +
            'border:1px dashed #38bdf8;border-radius:8px;padding:12px;margin:12px 0">' +
            esc(data.totpSecret) + '</p>' +
          '<p class="cell-sub" style="word-break:break-all">' + esc(data.otpauthUrl || '') + '</p>' +
        '</div>' +
        '<div class="modal-foot"><button class="btn btn-primary" data-act="close-modal">已绑定，关闭</button></div>' +
      '</div>'
    );
  }

  /* 表单弹窗 */
  var pendingSubmit = null;

  function fieldHTML(f, values) {
    var v = values && values[f.key] != null ? values[f.key] : (f.def != null ? f.def : '');
    var label = '<label>' + esc(f.label) + (f.required ? ' <span style="color:#C96A5E">*</span>' : '') + '</label>';
    var ctl = '';

    if (f.type === 'textarea') {
      ctl = '<textarea data-key="' + f.key + '" placeholder="' + esc(f.placeholder || '') + '">' + esc(v) + '</textarea>';
    } else if (f.type === 'select') {
      ctl = '<select data-key="' + f.key + '">' + f.options.map(function (o) {
        var val, txt;
        if (Array.isArray(o)) { val = o[0]; txt = o[1]; }
        else if (o && typeof o === 'object') { val = o.value; txt = o.label; }
        else { val = o; txt = o; }
        return '<option value="' + esc(val) + '"' + (String(val) === String(v) ? ' selected' : '') + '>' + esc(txt) + '</option>';
      }).join('') + '</select>';
    } else if (f.type === 'switch') {
      return '<div class="field"><label>' + esc(f.label) + '</label>' +
        '<label class="switch"><input type="checkbox" data-key="' + f.key + '"' + (v ? ' checked' : '') +
        '><span></span></label>' +
        (f.hint ? '<p class="hint">' + esc(f.hint) + '</p>' : '') + '</div>';
    } else {
      ctl = '<input type="' + (f.type || 'text') + '" data-key="' + f.key + '" value="' + esc(v) +
            '" placeholder="' + esc(f.placeholder || '') + '">';
    }

    return '<div class="field">' + label + ctl +
      (f.hint ? '<p class="hint">' + esc(f.hint) + '</p>' : '') + '</div>';
  }

  function formModal(opt) {
    var body = opt.fields.map(function (f) { return fieldHTML(f, opt.values); }).join('');
    showModal(
      '<div class="modal">' +
        '<div class="modal-head">' + esc(opt.title) + '</div>' +
        '<div class="modal-body">' + body + '</div>' +
        '<div class="modal-foot">' +
          '<button class="btn btn-ghost" data-act="close-modal">取消</button>' +
          '<button class="btn btn-primary" data-act="submit-form">' + esc(opt.submitText || '保存') + '</button>' +
        '</div>' +
      '</div>'
    );
    pendingSubmit = opt.onSubmit;
  }

  function collectForm() {
    var data = {};
    modalRoot.querySelectorAll('[data-key]').forEach(function (el) {
      data[el.getAttribute('data-key')] = el.type === 'checkbox' ? el.checked : el.value.trim();
    });
    return data;
  }

  /* 通用删除（按集合分发到对应接口） */
  var REMOVE_API = {
    quick: function (id) { return api.admin.removeQuick(id); },
    paths: function (id) { return api.admin.removePath(id); },
    exams: function (id) { return api.admin.removeExam(id); }
  };
  function removeItem(collection, id, name) {
    confirmBox('删除确认', '确定删除「' + name + '」吗？删除后不可恢复。', '删除').then(function (ok) {
      if (!ok) return;
      REMOVE_API[collection](id).then(function (res) { handle(res, '已删除'); });
    });
  }

  /* ================= 快照刷新 ================= */
  function refresh() {
    var isSuper = ME && ME.role === 'super';
    var jobs = [api.admin.content(), api.admin.stats(), api.admin.storageUsage()];
    jobs.push(isSuper ? api.admin.listSchools() : api.admin.listUsers('待审核'));
    return Promise.all(jobs).then(function (rs) {
      if (rs[0].ok) DB = rs[0].data;               /* 超管无本校内容，保持空快照 */
      if (rs[1].ok) state.stats = rs[1].data;
      if (rs[2].ok) state.storage = rs[2].data;
      state.pending = !isSuper && rs[3] && rs[3].ok ? rs[3].data : [];
      state.schools = isSuper && rs[3] && rs[3].ok ? rs[3].data : [];
      render();
    });
  }

  /* ================= 视图：概览 ================= */
  function viewHome() {
    if (ME && ME.role === 'super') return viewSchools();     /* 超管默认进学校管理 */

    var s = state.stats || {};

    var statHTML =
      '<div class="stat-grid">' +
        statCard('企微路径', s.paths || 0, 'blue', '上架 ' + (s.pathsOnline || 0) + ' 条') +
        statCard('真题资源', s.exams || 0, s.examsPending ? 'warn' : 'green', '待审核 ' + (s.examsPending || 0) + ' 份') +
        statCard('社区帖子', s.posts || 0, s.postsPending ? 'warn' : 'green', '待审核 ' + (s.postsPending || 0) + ' · 封禁 ' + (s.postsBanned || 0)) +
        statCard('注册用户', s.users || 0, state.pending.length ? 'warn' : 'green', '待审注册 ' + state.pending.length + ' · 异常 ' + (s.usersBanned || 0)) +
      '</div>';

    var funcs = [
      { v: 'approvals', icon: '🧾', name: '注册审批', desc: '审核新注册用户：通过后即可登录；驳回即删除该注册', meta: '待审 ' + state.pending.length + ' 人' },
      { v: 'quick', icon: '⚡', name: '常用快捷入口', desc: '管理首页一行的高频入口：图标、名称、跳转路径与显示顺序', meta: '当前启用 ' + (s.quick || 0) + ' 个' },
      { v: 'paths', icon: '🧭', name: '企微路径导航', desc: '新增、编辑办事路径，填写直达链接，可随时上/下架', meta: '共 ' + (s.paths || 0) + ' 条路径' },
      { v: 'exams', icon: '📚', name: '真题资源库', desc: '审核用户上传的真题，通过后归类科目并选择是否前台展示', meta: '待审核 ' + (s.examsPending || 0) + ' 份' },
      { v: 'posts', icon: '💬', name: '校园社区', desc: '按板块审核帖子，对违规内容执行封禁、下架或删除', meta: '待审核 ' + (s.postsPending || 0) + ' 条' },
      { v: 'users', icon: '👥', name: '用户中心', desc: '查看用户资料与活跃度，处理禁言、封禁与角色调整', meta: '共 ' + (s.users || 0) + ' 位用户' },
      { v: 'settings', icon: '⚙️', name: '公告与设置', desc: '维护首页滚动公告、真题分类字典，以及数据初始化', meta: DB.announce.length + ' 条公告 · ' + DB.categories.length + ' 个分类' }
    ];

    var funcHTML = '<div class="func-grid">' + funcs.map(function (f) {
      return '<a class="func-card" href="#/' + f.v + '">' +
        '<h3>' + f.icon + ' ' + f.name + '</h3>' +
        '<p>' + esc(f.desc) + '</p>' +
        '<span class="func-meta">' + esc(f.meta) + ' · 进入管理 →</span>' +
      '</a>';
    }).join('') + '</div>';

    var todoExam = DB.exams.filter(function (e) { return e.status === 'pending'; }).slice(0, 3);
    var todoPost = DB.posts.filter(function (p) { return p.status === 'pending'; }).slice(0, 3);
    var todos = todoExam.map(function (e) {
      return '<li><span class="badge badge-orange">真题</span><span class="todo-text">' + esc(e.course) + '（' + esc(e.uploader) + '）</span>' +
        '<button class="btn btn-sm btn-ok" data-act="exam-approve" data-id="' + e.id + '">通过</button>' +
        '<button class="btn btn-sm btn-ghost" data-act="exam-reject" data-id="' + e.id + '">驳回</button></li>';
    }).concat(todoPost.map(function (p) {
      return '<li><span class="badge badge-blue">帖子</span><span class="todo-text">' + esc(p.title) + '</span>' +
        '<button class="btn btn-sm btn-ok" data-act="post-approve" data-id="' + p.id + '">通过</button>' +
        '<button class="btn btn-sm btn-danger-ghost" data-act="post-ban" data-id="' + p.id + '">封禁</button></li>';
    }));

    var todoHTML = '<div class="card"><div class="card-title">⏳ 待处理事项' +
      '<span class="count">共 ' + ((s.examsPending || 0) + (s.postsPending || 0) + state.pending.length) + ' 条</span></div>' +
      (todos.length ? '<ul class="todo-list">' + todos.join('') + '</ul>'
                    : '<p class="empty-row">全部处理完毕，今天可以早点收工 🎉</p>') + '</div>';

    /* 存储用量：本校上传目录磁盘用量 / 配额 */
    var st = state.storage || { used: 0, total: 1, percent: 0 };
    var mb = st.used / 1048576, totalMb = st.total / 1048576;
    var storageHTML =
      '<div class="card"><div class="card-title">🗄️ 存储用量' +
        '<span class="count">' + mb.toFixed(2) + ' MB / ' + totalMb.toFixed(0) + ' MB</span></div>' +
        '<div class="storage-bar" id="storageBar"><i style="width:' + st.percent + '%' + (st.percent > 80 ? '" class="warn"' : '"') + '></i></div>' +
        '<p class="hint" style="margin-top:8px">本校真题图片占用服务器磁盘（配额 ' + totalMb.toFixed(0) + ' MB）。' +
        (st.percent > 80 ? '⚠️ 用量已超过 80%，建议驳回低质量真题以释放空间。' : '空间充足。') + '</p></div>';

    return '<div class="page-head"><div><h1>后台概览</h1><p>' + esc((ME && ME.school ? ME.school.name : '') + ' · 站点数据总览') + '</p></div></div>' +
      statHTML + todoHTML + storageHTML +
      '<div class="card"><div class="card-title">🧩 功能模块</div>' + funcHTML + '</div>';
  }

  function statCard(label, value, tone, note) {
    var cls = tone === 'warn' ? ' warn' : tone === 'danger' ? ' danger' : tone === 'green' ? ' green' : '';
    return '<div class="stat"><div class="stat-label">' + label + '</div>' +
      '<div class="stat-value' + cls + '">' + value + '</div>' +
      '<div class="stat-note">' + esc(note) + '</div></div>';
  }

  /* ================= 视图：注册审批 ================= */
  function viewApprovals() {
    var rows = state.pending.map(function (u) {
      return '<tr>' +
        '<td class="cell-title">' + esc(u.nickname) + '</td>' +
        '<td class="cell-sub">' + esc(u.email) + '</td>' +
        '<td class="cell-sub">' + esc(u.degree || '') + ' ' + esc(u.year || '') + '</td>' +
        '<td class="cell-sub">' + esc(u.join) + '</td>' +
        '<td><div class="ops">' +
          '<button class="btn btn-sm btn-ok" data-act="approve-pass" data-id="' + u.id + '">通过</button>' +
          '<button class="btn btn-sm btn-danger-ghost" data-act="approve-reject" data-id="' + u.id + '">驳回</button>' +
        '</div></td></tr>';
    }).join('');

    return pageHead('注册审批', '新注册用户需通过审核方可登录；驳回将删除该注册（同邮箱可重新注册）') +
      '<div class="card"><div class="table-wrap"><table class="data"><thead><tr>' +
        '<th>昵称</th><th>邮箱</th><th>学历 / 年级</th><th style="width:110px">提交时间</th><th style="width:150px">操作</th>' +
      '</tr></thead><tbody>' + (rows || emptyRow(5)) + '</tbody></table></div>' +
      (state.pending.length ? '' : '<p class="empty-row">暂无待审核注册</p>') + '</div>';
  }

  /* ================= 视图：快捷入口 ================= */
  function viewQuick() {
    var list = DB.quick
      .filter(function (q) { return !state.kw.quick || (q.name + q.route).toLowerCase().indexOf(state.kw.quick.toLowerCase()) > -1; })
      .sort(function (a, b) { return (a.order || 0) - (b.order || 0); });

    var rows = list.map(function (q) {
      return '<tr' + (q.enabled === false ? ' class="row-muted"' : '') + '>' +
        '<td>' + esc(q.order) + '</td>' +
        '<td style="font-size:18px">' + esc(q.icon) + '</td>' +
        '<td class="cell-title">' + esc(q.name) + '</td>' +
        '<td class="cell-sub">' + esc(q.route) + '</td>' +
        '<td><label class="switch"><input type="checkbox" data-change="quick-enabled" data-id="' + q.id + '"' +
          (q.enabled !== false ? ' checked' : '') + '><span></span></label></td>' +
        '<td><div class="ops">' +
          '<button class="btn btn-sm btn-ghost" data-act="quick-edit" data-id="' + q.id + '">编辑</button>' +
          '<button class="btn btn-sm btn-danger-ghost" data-act="quick-del" data-id="' + q.id + '">删除</button>' +
        '</div></td></tr>';
    }).join('');

    return pageHead('常用快捷入口', '首页顶部一行的高频入口，可调整顺序与启用状态') +
      '<div class="card"><div class="toolbar">' +
        '<input type="text" placeholder="搜索入口名称 / 路径" value="' + esc(state.kw.quick) + '" data-input="kw-quick">' +
        '<button class="btn btn-primary" data-act="quick-new">＋ 新增入口</button>' +
      '</div><div class="table-wrap"><table class="data"><thead><tr>' +
        '<th style="width:56px">排序</th><th style="width:56px">图标</th><th>名称</th><th>跳转路径</th>' +
        '<th style="width:70px">启用</th><th style="width:150px">操作</th>' +
      '</tr></thead><tbody>' + (rows || emptyRow(6)) + '</tbody></table></div></div>';
  }

  function quickForm(item) {
    formModal({
      title: item ? '编辑快捷入口' : '新增快捷入口',
      values: item,
      fields: [
        { key: 'name', label: '入口名称', required: true, placeholder: '如：请假申请' },
        { key: 'icon', label: '图标（emoji）', placeholder: '如：📝', def: '🔗' },
        { key: 'route', label: '跳转路径说明', placeholder: '企业微信 → 工作台 → …' },
        { key: 'order', label: '排序（数字越小越靠前）', type: 'number', def: 99 },
        { key: 'enabled', label: '立即启用', type: 'switch', def: true }
      ],
      onSubmit: function (d) {
        if (!d.name) { toast('请填写入口名称', 'err'); return false; }
        d.order = Number(d.order) || 99;
        api.admin.saveQuick(item ? Object.assign({ id: item.id }, d) : d)
          .then(function (res) { handle(res, item ? '已保存' : '已新增入口'); });
      }
    });
  }

  /* ================= 视图：企微路径 ================= */
  function viewPaths() {
    var list = DB.paths
      .filter(function (p) { return state.filter.pathStatus === 'all' || p.status === state.filter.pathStatus; })
      .filter(function (p) { return !state.kw.paths || (p.name + p.route).toLowerCase().indexOf(state.kw.paths.toLowerCase()) > -1; })
      .sort(function (a, b) { return (b.views || 0) - (a.views || 0); });

    var rows = list.map(function (p) {
      var online = p.status === 'online';
      return '<tr' + (online ? '' : ' class="row-muted"') + '>' +
        '<td class="cell-title">' + esc(p.name) + '</td>' +
        '<td class="cell-sub">' + esc(p.route) + '</td>' +
        '<td>' + (p.url ? '<a href="' + esc(p.url) + '" target="_blank" style="color:#40616E">打开链接</a>' : '<span class="cell-sub">未填写</span>') + '</td>' +
        '<td>' + esc(p.views) + '</td>' +
        '<td>' + (online ? '<span class="badge badge-green">已上架</span>' : '<span class="badge badge-gray">已下架</span>') + '</td>' +
        '<td class="cell-sub">' + esc(p.updated) + '</td>' +
        '<td><div class="ops">' +
          '<button class="btn btn-sm btn-ghost" data-act="path-edit" data-id="' + p.id + '">编辑</button>' +
          '<button class="btn btn-sm ' + (online ? 'btn-warn' : 'btn-ok') + '" data-act="path-toggle" data-id="' + p.id + '">' + (online ? '下架' : '上架') + '</button>' +
          '<button class="btn btn-sm btn-danger-ghost" data-act="path-del" data-id="' + p.id + '">删除</button>' +
        '</div></td></tr>';
    }).join('');

    return pageHead('企微路径导航', '维护办事路径与直达链接，下架后不再出现在前台') +
      '<div class="card"><div class="toolbar">' +
        '<input type="text" placeholder="搜索路径名称 / 步骤" value="' + esc(state.kw.paths) + '" data-input="kw-paths">' +
        selectHTML('filter-pathStatus', [['all', '全部状态'], ['online', '已上架'], ['offline', '已下架']], state.filter.pathStatus) +
        '<button class="btn btn-primary" data-act="path-new">＋ 新增路径</button>' +
      '</div><div class="table-wrap"><table class="data"><thead><tr>' +
        '<th>路径名称</th><th>路径步骤</th><th>直达链接</th><th style="width:70px">浏览</th>' +
        '<th style="width:80px">状态</th><th style="width:96px">更新时间</th><th style="width:200px">操作</th>' +
      '</tr></thead><tbody>' + (rows || emptyRow(7)) + '</tbody></table></div></div>';
  }

  function pathForm(item) {
    formModal({
      title: item ? '编辑企微路径' : '新增企微路径',
      values: item,
      fields: [
        { key: 'name', label: '路径名称', required: true, placeholder: '如：学生请假申请' },
        { key: 'route', label: '路径步骤', type: 'textarea', required: true, placeholder: '企业微信 → 工作台 → 学生事务服务 → 请假申请' },
        { key: 'url', label: '直达链接（可选）', placeholder: 'https://… 填写后前台可一键跳转' },
        { key: 'views', label: '浏览热度', type: 'number', def: 0 },
        { key: 'status', label: '状态', type: 'select', options: [['online', '上架'], ['offline', '下架']], def: 'online' }
      ],
      onSubmit: function (d) {
        if (!d.name || !d.route) { toast('名称与路径步骤为必填项', 'err'); return false; }
        d.views = Number(d.views) || 0;
        api.admin.savePath(item ? Object.assign({ id: item.id }, d) : d)
          .then(function (res) { handle(res, item ? '已保存' : '已新增路径'); });
      }
    });
  }

  /* ================= 视图：真题资源 ================= */
  function viewExams() {
    var list = DB.exams
      .filter(function (e) { return state.filter.examStatus === 'all' || e.status === state.filter.examStatus; })
      .filter(function (e) { return state.filter.examCat === 'all' || e.category === state.filter.examCat; })
      .filter(function (e) { return !state.kw.exams || (e.course + e.title + e.uploader + e.term).toLowerCase().indexOf(state.kw.exams.toLowerCase()) > -1; })
      .sort(function (a, b) { return String(b.date).localeCompare(String(a.date)); });

    var catOptions = DB.categories.map(function (c) { return [c, c]; });

    var rows = list.map(function (e) {
      var statusBadge =
        e.status === 'approved' ? '<span class="badge badge-green">已通过</span>' :
        e.status === 'pending' ? '<span class="badge badge-orange">待审核</span>' :
        '<span class="badge badge-red">已驳回</span>';

      var ops = '<button class="btn btn-sm btn-ghost" data-act="exam-edit" data-id="' + e.id + '">编辑</button>';
      if (e.status === 'pending') {
        ops += '<button class="btn btn-sm btn-ok" data-act="exam-approve" data-id="' + e.id + '">通过</button>' +
               '<button class="btn btn-sm btn-danger-ghost" data-act="exam-reject" data-id="' + e.id + '">驳回</button>';
      } else {
        ops += '<button class="btn btn-sm btn-warn" data-act="exam-recheck" data-id="' + e.id + '">重新审核</button>';
      }
      ops += '<button class="btn btn-sm btn-danger-ghost" data-act="exam-del" data-id="' + e.id + '">删除</button>';

      return '<tr' + (e.status === 'approved' ? '' : ' class="row-muted"') + '>' +
        '<td><div class="cell-title">' + esc(e.course) + '</div><div class="cell-sub">' + esc(e.title) + '</div></td>' +
        '<td class="cell-sub">' + esc(e.uploader) + '<br>' + esc(e.term) + '</td>' +
        '<td><select data-change="exam-cat" data-id="' + e.id + '" style="min-width:120px">' +
          catOptions.map(function (o) {
            return '<option value="' + esc(o[0]) + '"' + (e.category === o[0] ? ' selected' : '') + '>' + esc(o[1]) + '</option>';
          }).join('') + '</select></td>' +
        '<td>' + statusBadge + '</td>' +
        '<td><label class="switch"><input type="checkbox" data-change="exam-visible" data-id="' + e.id + '"' +
          (e.visible ? ' checked' : '') + (e.status === 'approved' ? '' : ' disabled') + '><span></span></label></td>' +
        '<td class="cell-sub">⬇ ' + esc(e.downloads) + '<br>👍 ' + esc(e.likes) + '</td>' +
        '<td class="cell-sub">' + esc(e.date) + '</td>' +
        '<td><div class="ops">' + ops + '</div></td></tr>';
    }).join('');

    return pageHead('真题资源库', '审核用户上传的真题 → 归类科目 → 决定是否在前台展示') +
      '<div class="card"><div class="toolbar">' +
        '<input type="text" placeholder="搜索课程 / 上传者" value="' + esc(state.kw.exams) + '" data-input="kw-exams">' +
        selectHTML('filter-examStatus', [['all', '全部状态'], ['pending', '待审核'], ['approved', '已通过'], ['rejected', '已驳回']], state.filter.examStatus) +
        selectHTML('filter-examCat', [['all', '全部分类']].concat(catOptions), state.filter.examCat) +
        '<button class="btn btn-primary" data-act="exam-new">＋ 录入真题</button>' +
      '</div><div class="table-wrap"><table class="data"><thead><tr>' +
        '<th>课程 / 标题</th><th>上传者</th><th style="width:130px">分类</th><th style="width:80px">审核</th>' +
        '<th style="width:70px">展示</th><th style="width:80px">数据</th><th style="width:90px">上传日期</th><th style="width:250px">操作</th>' +
      '</tr></thead><tbody>' + (rows || emptyRow(8)) + '</tbody></table></div>' +
      '<p class="hint" style="margin-top:10px">说明：只有「已通过 + 展示开启」的真题才会出现在前台首页。</p></div>';
  }

  function examForm(item) {
    formModal({
      title: item ? '编辑真题资源' : '录入真题资源',
      values: item,
      fields: [
        { key: 'course', label: '课程名称', required: true, placeholder: '如：高等数学 A（一）' },
        { key: 'title', label: '资源标题', placeholder: '如：2025-2026 学年第一学期期末试卷' },
        { key: 'term', label: '学年学期', placeholder: '如：2025-2026 第一学期' },
        { key: 'uploader', label: '上传者（展示用）', placeholder: '如：李同学' },
        { key: 'category', label: '资源分类', type: 'select', options: DB.categories, def: DB.categories[0] },
        { key: 'status', label: '审核状态', type: 'select', options: [['pending', '待审核'], ['approved', '已通过'], ['rejected', '已驳回']], def: 'pending' },
        { key: 'visible', label: '前台展示', type: 'switch', hint: '需审核通过后才会真正展示', def: false }
      ],
      onSubmit: function (d) {
        if (!d.course || !d.title) { toast('请填写课程名称与资源标题', 'err'); return false; }
        if (item) {
          api.admin.updateExam(item.id, d).then(function (res) { handle(res, '已保存'); });
        } else {
          api.admin.createExam(d).then(function (res) { handle(res, '已录入真题'); });
        }
      }
    });
  }

  /* ================= 视图：校园社区 ================= */
  function viewPosts() {
    var boards = ['二手交易', '失物招领', '学习交流'];
    var list = DB.posts
      .filter(function (p) { return state.filter.postBoard === 'all' || p.board === state.filter.postBoard; })
      .filter(function (p) { return state.filter.postStatus === 'all' || p.status === state.filter.postStatus; })
      .filter(function (p) { return !state.kw.posts || (p.title + p.author + p.board).toLowerCase().indexOf(state.kw.posts.toLowerCase()) > -1; });

    var rows = list.map(function (p) {
      var badge =
        p.status === 'approved' ? '<span class="badge badge-green">已发布</span>' :
        p.status === 'pending' ? '<span class="badge badge-orange">待审核</span>' :
        '<span class="badge badge-red">已封禁</span>';

      var ops = '';
      if (p.status === 'pending') {
        ops += '<button class="btn btn-sm btn-ok" data-act="post-approve" data-id="' + p.id + '">通过</button>' +
               '<button class="btn btn-sm btn-danger-ghost" data-act="post-ban" data-id="' + p.id + '">封禁</button>';
      } else if (p.status === 'approved') {
        ops += '<button class="btn btn-sm btn-danger-ghost" data-act="post-ban" data-id="' + p.id + '">封禁</button>';
      } else {
        ops += '<button class="btn btn-sm btn-ok" data-act="post-restore" data-id="' + p.id + '">恢复</button>';
      }
      ops += '<button class="btn btn-sm btn-danger" data-act="post-del" data-id="' + p.id + '">删除</button>';

      return '<tr' + (p.status === 'approved' ? '' : ' class="row-muted"') + '>' +
        '<td><span class="badge badge-blue">' + esc(p.board) + '</span></td>' +
        '<td class="cell-title">' + esc(p.title) + '<div class="cell-sub">' + esc(p.meta || '') + '</div></td>' +
        '<td class="cell-sub">' + esc(p.author) + '</td>' +
        '<td>' + badge + '</td>' +
        '<td><button class="btn btn-sm btn-ghost" data-act="post-replies" data-id="' + p.id + '">' +
          (p.replies ? p.replies.length : 0) + ' 回帖</button></td>' +
        '<td class="cell-sub">' + esc(p.meta || '') + '</td>' +
        '<td><div class="ops">' + ops + '</div></td></tr>';
    }).join('');

    return pageHead('校园社区', '按板块审核帖子内容，违规帖子可封禁或删除') +
      '<div class="card"><div class="toolbar">' +
        '<input type="text" placeholder="搜索标题 / 作者" value="' + esc(state.kw.posts) + '" data-input="kw-posts">' +
        selectHTML('filter-postBoard', [['all', '全部板块']].concat(boards.map(function (b) { return [b, b]; })), state.filter.postBoard) +
        selectHTML('filter-postStatus', [['all', '全部状态'], ['pending', '待审核'], ['approved', '已发布'], ['banned', '已封禁']], state.filter.postStatus) +
      '</div><div class="table-wrap"><table class="data"><thead><tr>' +
        '<th style="width:90px">板块</th><th>标题</th><th style="width:90px">作者</th><th style="width:80px">状态</th>' +
        '<th style="width:80px">回帖</th><th style="width:110px">备注</th><th style="width:200px">操作</th>' +
      '</tr></thead><tbody>' + (rows || emptyRow(7)) + '</tbody></table></div></div>';
  }

  /* ================= 视图：用户中心 ================= */
  function viewUsers() {
    var list = DB.users.filter(function (u) {
      return !state.kw.users || (u.name + u.sid + u.college).toLowerCase().indexOf(state.kw.users.toLowerCase()) > -1;
    });

    var rows = list.map(function (u) {
      var badge =
        u.status === '正常' ? '<span class="badge badge-green">正常</span>' :
        u.status === '禁言' ? '<span class="badge badge-orange">禁言</span>' :
        u.status === '待审核' ? '<span class="badge badge-orange">待审核</span>' :
        '<span class="badge badge-red">封禁</span>';

      var ops = '<button class="btn btn-sm btn-ghost" data-act="user-edit" data-id="' + u.id + '">编辑</button>';
      if (u.status === '正常') {
        ops += '<button class="btn btn-sm btn-warn" data-act="user-mute" data-id="' + u.id + '">禁言</button>' +
               '<button class="btn btn-sm btn-danger-ghost" data-act="user-ban" data-id="' + u.id + '">封禁</button>';
      } else if (u.status !== '待审核') {
        ops += '<button class="btn btn-sm btn-ok" data-act="user-restore" data-id="' + u.id + '">恢复正常</button>';
      }
      if (u.status === '待审核') {
        ops += '<button class="btn btn-sm btn-ok" data-act="approve-pass" data-id="' + u.id + '">通过注册</button>' +
               '<button class="btn btn-sm btn-danger-ghost" data-act="approve-reject" data-id="' + u.id + '">驳回</button>';
      }

      return '<tr' + (u.status === '正常' ? '' : ' class="row-muted"') + '>' +
        '<td class="cell-title">' + esc(u.name) + '</td>' +
        '<td class="cell-sub">' + esc(u.sid) + '</td>' +
        '<td class="cell-sub">' + esc(u.college) + '</td>' +
        '<td><select data-change="user-role" data-id="' + u.id + '" style="min-width:90px"' +
          (u.role === 'super' ? ' disabled' : '') + '>' +
          [['student', '学生'], ['admin', '管理员']].map(function (o) {
            return '<option value="' + o[0] + '"' + (u.role === o[0] ? ' selected' : '') + '>' + o[1] + '</option>';
          }).join('') + '</select></td>' +
        '<td>' + badge + '</td>' +
        '<td class="cell-sub">上传 ' + esc(u.uploads) + ' · 发帖 ' + esc(u.posts) + '</td>' +
        '<td class="cell-sub">' + esc(u.join) + '</td>' +
        '<td><div class="ops">' + ops + '</div></td></tr>';
    }).join('');

    return pageHead('用户中心', '查看用户资料与活跃度，处理禁言 / 封禁 / 角色调整（角色调整需平台超管）') +
      '<div class="card"><div class="toolbar">' +
        '<input type="text" placeholder="搜索姓名 / 学号 / 学院" value="' + esc(state.kw.users) + '" data-input="kw-users">' +
        '<button class="btn btn-primary" data-act="user-new">＋ 新增用户</button>' +
      '</div><div class="table-wrap"><table class="data"><thead><tr>' +
        '<th>姓名</th><th>学号</th><th>学院</th><th style="width:100px">角色</th><th style="width:70px">状态</th>' +
        '<th style="width:120px">活跃度</th><th style="width:100px">注册时间</th><th style="width:220px">操作</th>' +
      '</tr></thead><tbody>' + (rows || emptyRow(8)) + '</tbody></table></div></div>';
  }

  function userForm(item) {
    formModal({
      title: item ? '编辑用户' : '新增用户（学生）',
      values: item,
      fields: [
        { key: 'name', label: '姓名', required: true, placeholder: '如：李同学' },
        { key: 'sid', label: '学号', placeholder: '如：2024010101' },
        { key: 'college', label: '学院', placeholder: '如：计算机学院' },
        { key: 'email', label: '邮箱（可登录）', placeholder: '如：new@demo.edu' },
        { key: 'password', label: item ? '密码（留空不修改）' : '密码', placeholder: '至少 8 位' }
      ],
      onSubmit: function (d) {
        if (!d.name) { toast('请填写姓名', 'err'); return false; }
        d.nickname = d.name;
        if (item) {
          var patch = { nickname: d.name, name: d.name, sid: d.sid, college: d.college,
            email: d.email || undefined };
          if (d.password) patch.password = d.password;
          api.admin.updateUser(item.id, patch).then(function (res) { handle(res, '已保存'); });
        } else {
          if (!d.email || !d.password) { toast('新增用户需填写邮箱与密码', 'err'); return false; }
          api.admin.createUser(d).then(function (res) { handle(res, '已新增用户'); });
        }
      }
    });
  }

  /* ================= 视图：公告与设置 ================= */
  function viewSettings() {
    var announceRows = DB.announce.map(function (a, i) {
      return '<tr><td class="cell-sub">' + (i + 1) + '</td><td>' + esc(a) + '</td>' +
        '<td><div class="ops">' +
          '<button class="btn btn-sm btn-ghost" data-act="announce-edit" data-index="' + i + '">编辑</button>' +
          '<button class="btn btn-sm btn-danger-ghost" data-act="announce-del" data-index="' + i + '">删除</button>' +
        '</div></td></tr>';
    }).join('');

    var catHTML = DB.categories.map(function (c) {
      return '<span class="badge badge-blue" style="margin:0 6px 6px 0;display:inline-flex;align-items:center;gap:6px">' +
        esc(c) + '<b data-act="cat-del" data-name="' + esc(c) + '" style="cursor:pointer;color:#A84E42">×</b></span>';
    }).join('');

    return pageHead('公告与设置', '维护首页滚动公告、真题分类字典，以及站点数据初始化') +
      '<div class="card"><div class="card-title">📢 首页滚动公告<span class="count">' + DB.announce.length + ' 条，前台每 3.5 秒轮播</span></div>' +
        '<div class="table-wrap"><table class="data"><thead><tr><th style="width:50px">#</th><th>公告内容</th><th style="width:150px">操作</th></tr></thead>' +
        '<tbody>' + (announceRows || emptyRow(3)) + '</tbody></table></div>' +
        '<button class="btn btn-primary btn-sm" style="margin-top:12px" data-act="announce-new">＋ 新增公告</button></div>' +

      '<div class="card"><div class="card-title">🏷️ 真题分类字典<span class="count">' + DB.categories.length + ' 个</span></div>' +
        '<div>' + catHTML + '</div>' +
        '<button class="btn btn-ghost btn-sm" style="margin-top:10px" data-act="cat-new">＋ 新增分类</button>' +
        '<p class="hint" style="margin-top:8px">删除分类后，该分类下的真题会归为「未分类」。</p></div>' +

      '<div class="card"><div class="card-title">🗄️ 数据管理</div>' +
        '<p class="cell-sub" style="margin-bottom:12px">「恢复默认数据」会把本校内容（路径 / 真题 / 帖子 / 公告 / 分类）重置为演示数据，用户账号不受影响。</p>' +
        '<button class="btn btn-danger-ghost" data-act="reset-data">恢复默认数据</button></div>';
  }

  /* ================= 视图：学校管理（仅超管） ================= */
  function viewSchools() {
    var rows = state.schools.map(function (s) {
      var enabled = s.status === 'enabled';
      return '<tr' + (enabled ? '' : ' class="row-muted"') + '>' +
        '<td class="cell-title">' + esc(s.name) + '</td>' +
        '<td class="cell-sub">' + esc(s.code) + '</td>' +
        '<td class="cell-sub">' + esc(s.email_domain || '不限') + '</td>' +
        '<td>' + (enabled ? '<span class="badge badge-green">启用</span>' : '<span class="badge badge-red">已停用</span>') + '</td>' +
        '<td><div class="ops">' +
          '<button class="btn btn-sm btn-primary" data-act="school-appoint" data-id="' + s.id + '">任命校管</button>' +
          '<button class="btn btn-sm ' + (enabled ? 'btn-warn' : 'btn-ok') + '" data-act="school-toggle" data-id="' + s.id + '">' +
            (enabled ? '停用' : '启用') + '</button>' +
        '</div></td></tr>';
    }).join('');

    return pageHead('学校管理（平台超管）', '建校 / 停用学校、任命校管并发放动态口令绑定码') +
      '<div class="card"><div class="toolbar">' +
        '<button class="btn btn-primary" data-act="school-new">＋ 新建学校</button>' +
      '</div><div class="table-wrap"><table class="data"><thead><tr>' +
        '<th>学校名称</th><th style="width:100px">短码</th><th style="width:180px">注册邮箱后缀</th>' +
        '<th style="width:80px">状态</th><th style="width:220px">操作</th>' +
      '</tr></thead><tbody>' + (rows || emptyRow(5)) + '</tbody></table></div>' +
      '<p class="hint" style="margin-top:10px">停用学校后：该校内容立即不可访问、全部在线会话失效、账号暂停登录；重新启用即恢复。</p></div>' +

      '<div class="card"><div class="card-title">🔑 重置校管动态口令</div>' +
        '<p class="cell-sub" style="margin-bottom:12px">校管丢失「腾讯身份验证器」绑定时，在此重新生成绑定码（旧码立即失效、在线会话被踢）。</p>' +
        '<div class="toolbar">' +
          '<select id="totpUserSel" style="min-width:220px">' +
            state.schools.reduce(function (acc, s) {
              return acc.concat(s.admins || []);
            }, []).map(function (a) {
              return '<option value="' + esc(a.id) + '">' + esc(a.nickname) + '（' + esc(a.email) + '）</option>';
            }).join('') +
          '</select>' +
          '<button class="btn btn-danger-ghost" data-act="totp-reset">重置所选校管令牌</button>' +
        '</div></div>';
  }

  /* ================= 小组件 ================= */
  function pageHead(title, sub) {
    return '<div class="page-head"><div><h1>' + esc(title) + '</h1><p>' + esc(sub) + '</p></div></div>';
  }

  function selectHTML(key, options, value) {
    return '<select data-change="' + key + '">' + options.map(function (o) {
      var v = o[0], t = o[1];
      return '<option value="' + esc(v) + '"' + (String(v) === String(value) ? ' selected' : '') + '>' + esc(t) + '</option>';
    }).join('') + '</select>';
  }

  function emptyRow(cols) {
    return '<tr><td colspan="' + cols + '" class="empty-row">暂无数据</td></tr>';
  }

  /* ================= 回帖管理弹层（社区视图） ================= */
  function openReplies(postId) {
    var p = findIn('posts', postId);
    if (!p) return;
    var items = (p.replies || []).map(function (r) {
      return '<div class="reply-item">' +
        '<div class="reply-head"><b>' + esc(r.author) + '</b> <span class="cell-sub">' +
        new Date(r.createdAt).toLocaleString() + '</span></div>' +
        '<div class="reply-content">' + esc(r.content) + '</div>' +
        '<button class="btn btn-sm btn-danger-ghost" style="margin-top:6px" data-act="reply-del" data-id="' + p.id + '" data-rid="' + r.id + '">删除</button>' +
      '</div>';
    }).join('');
    showModal(
      '<div class="modal" style="width:480px">' +
        '<div class="modal-head">回帖管理 · ' + esc(p.title) + '</div>' +
        '<div class="modal-body">' + (items || '<p class="empty-row">暂无回帖</p>') + '</div>' +
        '<div class="modal-foot"><button class="btn btn-ghost" data-act="close-modal">关闭</button></div>' +
      '</div>'
    );
  }

  /* ================= 路由与渲染 ================= */
  var VIEWS = {
    home: viewHome, approvals: viewApprovals, quick: viewQuick, paths: viewPaths,
    exams: viewExams, posts: viewPosts, users: viewUsers, settings: viewSettings,
    schools: viewSchools
  };

  function render() {
    var isSuper = ME && ME.role === 'super';
    state.view = (location.hash || '').replace('#/', '') || 'home';
    if (isSuper) state.view = 'schools';                    /* 超管只进学校管理 */
    else if (state.view === 'schools' || !VIEWS[state.view]) state.view = 'home';

    var s = state.stats || {};
    var counts = { exams: s.examsPending || 0, posts: s.postsPending || 0,
                   approvals: state.pending.length };

    sideNav.querySelectorAll('a').forEach(function (a) {
      var v = a.getAttribute('data-view');
      var li = a.parentNode;
      /* 按角色显隐：超管只留学校管理；校管不见学校管理 */
      if (v === 'schools') li.style.display = isSuper ? '' : 'none';
      if (isSuper && v !== 'schools') li.style.display = 'none';
      if (!isSuper && li.style.display === 'none' && v !== 'schools') li.style.display = '';
      if (v === state.view) a.classList.add('active'); else a.classList.remove('active');
      var old = a.querySelector('.side-badge');
      if (old) old.remove();
      if (counts[v]) {
        var b = document.createElement('span');
        b.className = 'side-badge';
        b.textContent = counts[v];
        a.appendChild(b);
      }
    });

    viewEl.innerHTML = VIEWS[state.view]();
    viewEl.scrollTop = 0;
  }

  function go(view) { location.hash = '#/' + view; }

  window.addEventListener('hashchange', render);

  /* ================= 事件委托 ================= */
  document.addEventListener('click', function (e) {
    var el = e.target.closest('[data-act]');
    if (!el) return;
    var act = el.getAttribute('data-act');
    var id = el.getAttribute('data-id');
    e.preventDefault();

    /* 弹窗 */
    if (act === 'close-modal') { closeModal(); return; }
    if (act === 'submit-form') {
      if (!pendingSubmit) return;
      var keep = pendingSubmit(collectForm()) === false;
      if (!keep) { pendingSubmit = null; closeModal(); }
      return;
    }

    var A = {

      /* 注册审批 */
      'approve-pass': function () {
        api.admin.approveUser(id).then(function (res) { handle(res, '已通过，该用户可登录'); });
      },
      'approve-reject': function () {
        confirmBox('驳回注册', '驳回将删除该注册记录，同邮箱可重新注册。', '驳回').then(function (ok) {
          if (!ok) return;
          api.admin.rejectUser(id).then(function (res) { handle(res, '已驳回'); });
        });
      },

      /* 快捷入口 */
      'quick-new': function () { quickForm(null); },
      'quick-edit': function () { quickForm(findIn('quick', id)); },
      'quick-del': function () { var q = findIn('quick', id); removeItem('quick', id, q ? q.name : ''); },

      /* 企微路径 */
      'path-new': function () { pathForm(null); },
      'path-edit': function () { pathForm(findIn('paths', id)); },
      'path-toggle': function () {
        var p = findIn('paths', id);
        var next = p.status === 'online' ? 'offline' : 'online';
        api.admin.savePath({ id: id, status: next })
          .then(function (res) { handle(res, next === 'online' ? '已上架' : '已下架'); });
      },
      'path-del': function () { var p = findIn('paths', id); removeItem('paths', id, p ? p.name : ''); },

      /* 真题 */
      'exam-new': function () { examForm(null); },
      'exam-edit': function () { examForm(findIn('exams', id)); },
      'exam-approve': function () {
        api.admin.reviewExam(id, true).then(function (res) { handle(res, '审核通过，已展示到前台'); });
      },
      'exam-reject': function () {
        api.admin.reviewExam(id, false).then(function (res) { handle(res, '已驳回该资源'); });
      },
      'exam-recheck': function () {
        api.admin.recheckExam(id).then(function (res) { handle(res, '已退回待审核状态'); });
      },
      'exam-del': function () { var x = findIn('exams', id); removeItem('exams', id, x ? x.course : ''); },

      /* 社区 */
      'post-approve': function () {
        api.admin.reviewPost(id, true).then(function (res) { handle(res, '帖子已发布'); });
      },
      'post-ban': function () {
        var p = findIn('posts', id);
        confirmBox('封禁帖子', '封禁后该帖子不会出现在前台：' + (p ? p.title : ''), '确认封禁').then(function (ok) {
          if (!ok) return;
          api.admin.moderatePost(id, 'ban').then(function (res) { handle(res, '已封禁帖子'); });
        });
      },
      'post-restore': function () {
        api.admin.moderatePost(id, 'restore').then(function (res) { handle(res, '已恢复发布'); });
      },
      'post-del': function () {
        var p = findIn('posts', id);
        confirmBox('删除帖子', '确定删除「' + (p ? p.title : '') + '」吗？', '删除').then(function (ok) {
          if (!ok) return;
          api.admin.moderatePost(id, 'delete').then(function (res) { handle(res, '已删除'); });
        });
      },

      /* 回帖管理 */
      'post-replies': function () { openReplies(id); },
      'reply-del': function () {
        var rid = el.getAttribute('data-rid');
        if (!rid) return;
        confirmBox('删除回帖', '确定删除这条回帖吗？', '删除').then(function (ok) {
          if (!ok) return;
          api.admin.deleteReply(id, rid).then(function (res) {
            if (res.ok) {
              toast('已删除回帖', 'ok');
              refresh().then(function () { openReplies(id); });
            } else toast(res.message, 'err');
          });
        });
      },

      /* 用户 */
      'user-new': function () { userForm(null); },
      'user-edit': function () { userForm(findIn('users', id)); },
      'user-mute': function () {
        api.admin.setUserStatus(id, '禁言').then(function (res) { handle(res, '已禁言'); });
      },
      'user-ban': function () {
        var u = findIn('users', id);
        confirmBox('封禁用户', '封禁后「' + (u ? u.name : '') + '」将立即被踢下线且无法登录。', '确认封禁').then(function (ok) {
          if (!ok) return;
          api.admin.setUserStatus(id, '封禁').then(function (res) { handle(res, '已封禁用户'); });
        });
      },
      'user-restore': function () {
        api.admin.setUserStatus(id, '正常').then(function (res) { handle(res, '已恢复正常'); });
      },

      /* 公告 */
      'announce-new': function () {
        formModal({
          title: '新增公告',
          fields: [{ key: 'text', label: '公告内容', required: true, placeholder: '如：期末考试安排已发布' }],
          onSubmit: function (d) {
            if (!d.text) { toast('请填写公告内容', 'err'); return false; }
            var arr = DB.announce.slice(); arr.push(d.text);
            api.admin.saveAnnouncements(arr).then(function (res) { handle(res, '已新增公告'); });
          }
        });
      },
      'announce-edit': function () {
        var i = Number(el.getAttribute('data-index'));
        formModal({
          title: '编辑公告',
          values: { text: DB.announce[i] },
          fields: [{ key: 'text', label: '公告内容', required: true }],
          onSubmit: function (d) {
            if (!d.text) { toast('请填写公告内容', 'err'); return false; }
            var arr = DB.announce.slice(); arr[i] = d.text;
            api.admin.saveAnnouncements(arr).then(function (res) { handle(res, '已保存'); });
          }
        });
      },
      'announce-del': function () {
        var i = Number(el.getAttribute('data-index'));
        var arr = DB.announce.slice(); arr.splice(i, 1);
        api.admin.saveAnnouncements(arr).then(function (res) { handle(res, '已删除公告'); });
      },

      /* 分类 */
      'cat-new': function () {
        formModal({
          title: '新增真题分类',
          fields: [{ key: 'name', label: '分类名称', required: true, placeholder: '如：操作系统' }],
          onSubmit: function (d) {
            if (!d.name) { toast('请填写分类名称', 'err'); return false; }
            if (DB.categories.indexOf(d.name) > -1) { toast('该分类已存在', 'err'); return false; }
            api.admin.saveCategories(DB.categories.concat([d.name]))
              .then(function (res) { handle(res, '已新增分类'); });
          }
        });
      },
      'cat-del': function () {
        var name = el.getAttribute('data-name');
        confirmBox('删除分类', '删除后该分类下的真题将被标记为「未分类」。', '删除').then(function (ok) {
          if (!ok) return;
          api.admin.saveCategories(DB.categories.filter(function (c) { return c !== name; }))
            .then(function (res) { handle(res, '已删除分类'); });
        });
      },

      /* 数据 */
      'reset-data': function () {
        confirmBox('恢复默认数据', '本校内容（路径 / 真题 / 帖子 / 公告 / 分类）将重置为演示数据，用户账号不受影响。', '确认恢复').then(function (ok) {
          if (!ok) return;
          api.admin.reset().then(function (res) { handle(res, '已恢复默认数据'); });
        });
      },

      /* 学校管理（超管） */
      'school-new': function () {
        formModal({
          title: '新建学校',
          fields: [
            { key: 'name', label: '学校名称', required: true, placeholder: '如：某某大学' },
            { key: 'code', label: '短码（选校标识）', required: true, placeholder: '如：xxx（字母数字）' },
            { key: 'email_domain', label: '注册邮箱后缀（可选）', placeholder: '如：xxx.edu.cn，留空则不校验' }
          ],
          onSubmit: function (d) {
            if (!d.name || !d.code) { toast('名称与短码必填', 'err'); return false; }
            api.admin.createSchool(d).then(function (res) { handle(res, '已建校'); });
          }
        });
      },
      'school-toggle': function () {
        var s = null;
        state.schools.forEach(function (x) { if (String(x.id) === String(id)) s = x; });
        if (!s) return;
        var disabling = s.status === 'enabled';
        confirmBox(disabling ? '停用学校' : '启用学校',
          disabling ? '停用后「' + s.name + '」内容不可访问、全体在线会话失效、账号暂停登录。'
                    : '重新启用「' + s.name + '」，内容与账号恢复可用。',
          disabling ? '确认停用' : '确认启用').then(function (ok) {
          if (!ok) return;
          api.admin.setSchoolStatus(id, disabling ? 'disabled' : 'enabled')
            .then(function (res) { handle(res, disabling ? '已停用' : '已启用'); });
        });
      },
      'school-appoint': function () {
        formModal({
          title: '任命校管',
          fields: [
            { key: 'nickname', label: '姓名', required: true, placeholder: '如：张老师' },
            { key: 'email', label: '登录邮箱', required: true, placeholder: '如：admin@xxx.edu.cn' },
            { key: 'password', label: '初始密码', required: true, placeholder: '至少 8 位' }
          ],
          onSubmit: function (d) {
            if (!d.nickname || !d.email || !d.password) { toast('请填完整', 'err'); return false; }
            api.admin.appointAdmin(id, d).then(function (res) {
              if (res.ok) {
                closeModal();
                refresh();
                showTotpProvision('任命校管 · ' + d.nickname, res.data);
              } else { toast(res.message, 'err'); return false; }
            });
          }
        });
      },
      'totp-reset': function () {
        var sel = document.getElementById('totpUserSel');
        if (!sel || !sel.value) { toast('请先选择校管', 'err'); return; }
        confirmBox('重置动态口令', '旧绑定码将立即失效，该管理员会被踢下线。', '重置').then(function (ok) {
          if (!ok) return;
          api.admin.resetTotp(sel.value).then(function (res) {
            if (res.ok) { refresh(); showTotpProvision('重置动态口令', res.data); }
            else toast(res.message, 'err');
          });
        });
      }
    };

    if (A[act]) A[act]();
  });

  /* 下拉筛选 / 开关 / 输入 */
  document.addEventListener('change', function (e) {
    var el = e.target;
    var key = el.getAttribute('data-change');
    if (!key) return;
    var id = el.getAttribute('data-id');

    if (key === 'filter-pathStatus') { state.filter.pathStatus = el.value; render(); return; }
    if (key === 'filter-examStatus') { state.filter.examStatus = el.value; render(); return; }
    if (key === 'filter-examCat') { state.filter.examCat = el.value; render(); return; }
    if (key === 'filter-postBoard') { state.filter.postBoard = el.value; render(); return; }
    if (key === 'filter-postStatus') { state.filter.postStatus = el.value; render(); return; }

    if (key === 'quick-enabled') {
      var q = findIn('quick', id);
      api.admin.saveQuick({ id: id, name: q.name, route: q.route, icon: q.icon,
        order: q.order, enabled: el.checked })
        .then(function (res) { handle(res, el.checked ? '已启用' : '已停用'); });
      return;
    }
    if (key === 'exam-cat') {
      api.admin.updateExam(id, { category: el.value }).then(function (res) { handle(res, '分类已更新'); });
      return;
    }
    if (key === 'exam-visible') {
      api.admin.toggleExamVisible(id, el.checked).then(function (res) { handle(res, el.checked ? '已设为前台展示' : '已取消展示'); });
      return;
    }
    if (key === 'user-role') {
      api.admin.setUserRole(id, el.value).then(function (res) {
        if (res.ok) { toast('角色已更新', 'ok'); refresh(); }
        else { toast(res.message + '（仅平台超管可调整）', 'err'); refresh(); }
      });
      return;
    }
  });

  /* 搜索输入：防抖重新渲染，并保持输入框焦点 */
  var inputTimer = null, lastInput = null;
  document.addEventListener('input', function (e) {
    var el = e.target;
    var key = el.getAttribute('data-input');
    if (!key) return;
    var map = { 'kw-quick': 'quick', 'kw-paths': 'paths', 'kw-exams': 'exams', 'kw-posts': 'posts', 'kw-users': 'users' };
    var field = map[key];
    if (!field) return;

    state.kw[field] = el.value.trim();
    lastInput = { key: key, value: el.value };
    clearTimeout(inputTimer);
    inputTimer = setTimeout(function () {
      viewEl.innerHTML = VIEWS[state.view]();
      var next = viewEl.querySelector('[data-input="' + lastInput.key + '"]');
      if (next) { next.focus(); next.value = lastInput.value; }
    }, 400);
  });

  /* ================= 启动：管理员闸门 + 快照加载 ================= */
  api.admin.guard().then(function (res) {
    ME = res.ok ? res.data : null;
    if (ME && (ME.role === 'admin' || ME.role === 'super')) {
      var top = document.getElementById('topUser');
      if (top) top.textContent = '👤 ' + (ME.role === 'super' ? '平台超管' : '管理员') +
        ' · ' + ME.nickname + (ME.school ? '（' + ME.school.name + '）' : '');
      return refresh();
    }
    /* 非管理员：全页拦截 */
    viewEl.innerHTML =
      '<div class="admin-gate" id="adminGate">' +
        '<div class="admin-gate-card">' +
          '<h2>🔒 需要管理员权限</h2>' +
          '<p>请用管理员账号登录后再进入后台（管理员登录需「腾讯身份验证器」动态口令）</p>' +
          '<a class="btn btn-primary" href="register.html?redirect=admin.html">去登录</a>' +
          '<a class="btn btn-ghost" href="index.html" style="margin-left:8px">返回前台</a>' +
        '</div>' +
      '</div>';
    sideNav.style.display = 'none';
  });
})();
