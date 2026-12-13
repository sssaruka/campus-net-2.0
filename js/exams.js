/* ============================================================
   真题资源库：分类筛选 + 搜索 + 上传（图片实存/大文件登记）
              + 详情弹层（图片预览）+ 下载（需登录，计数 +1）
   ============================================================ */
(function () {
  'use strict';

  var state = {
    keyword: '', category: '全部',
    list: [], categories: [], current: null, pendingFile: null
  };
  var CAT_CLASS = ['tag-blue', 'tag-green', 'tag-purple', 'tag-orange'];
  var FILE_HINT_DEFAULT = '图片（jpg/png/webp，≤1MB）将实际存储可下载；PDF 等大文件仅登记文件信息';

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function catClass(name) {
    var i = state.categories.indexOf(name);
    if (i < 0) i = (name || '').length;
    return CAT_CLASS[i % CAT_CLASS.length];
  }
  function fmtSize(bytes) {
    if (!bytes) return '';
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1048576) return (bytes / 1024).toFixed(0) + ' KB';
    return (bytes / 1048576).toFixed(1) + ' MB';
  }
  function qs(key) {
    var m = new RegExp('[?&]' + key + '=([^&]*)').exec(location.search);
    return m ? m[1] : null;
  }
  function showFail(id, msg) {
    var el = document.getElementById(id);
    el.textContent = msg;
    el.classList.add('show');
  }

  /* ---------- 分类条 ---------- */
  function renderCats() {
    var all = ['全部'].concat(state.categories);
    document.getElementById('catBar').innerHTML = all.map(function (c) {
      return '<button type="button" class="cat-tag' + (c === state.category ? ' active' : '') +
             '" data-cat="' + esc(c) + '">' + esc(c) + '</button>';
    }).join('');
    Array.prototype.forEach.call(document.querySelectorAll('.cat-tag'), function (btn) {
      btn.onclick = function () {
        state.category = btn.getAttribute('data-cat');
        renderCats();
        renderGrid();
      };
    });
  }

  /* 上传弹层的科目下拉跟随分类字典填充 */
  function fillCategorySelect() {
    var sel = document.getElementById('uploadCategory');
    if (!sel || !state.categories.length) return;
    sel.innerHTML = state.categories.map(function (c) {
      return '<option value="' + esc(c) + '">' + esc(c) + '</option>';
    }).join('');
  }

  /* ---------- 列表 ---------- */
  function visible() {
    var kw = state.keyword.trim().toLowerCase();
    return state.list.filter(function (e) {
      var catOk = state.category === '全部' || e.category === state.category;
      var kwOk = !kw || (e.course + ' ' + e.title + ' ' + e.term).toLowerCase().indexOf(kw) > -1;
      return catOk && kwOk;
    });
  }

  function renderGrid() {
    var box = document.getElementById('examGrid');
    var list = visible();
    if (!list.length) {
      box.innerHTML = '<div class="list-state">' +
        (state.list.length ? '没找到相关真题' : '还没有真题，点右上角「上传真题」传第一份吧') + '</div>';
      return;
    }
    box.innerHTML = list.map(function (e) {
      var badge = e.file && e.file.kind === 'meta' ? '<span class="exam-badge">仅登记</span>' : '';
      return '<div class="exam-card" data-id="' + esc(e.id) + '">' +
               '<div class="exam-card-top">' +
                 '<span class="tag ' + catClass(e.category) + '">' + esc(e.category) + '</span>' + badge +
               '</div>' +
               '<div class="exam-title">' + esc(e.title) + '</div>' +
               '<div class="exam-sub">' + esc(e.course) + ' · ' + esc(e.term) + '</div>' +
               '<div class="exam-foot">' +
                 '<span>' + esc(e.uploader) + ' 上传</span>' +
                 '<span>' + (e.file && e.file.kind === 'image' ? '图片可下载' : '仅登记') + '</span>' +
               '</div>' +
             '</div>';
    }).join('');
    Array.prototype.forEach.call(box.querySelectorAll('.exam-card'), function (card) {
      card.onclick = function () { openDetail(card.getAttribute('data-id')); };
    });
  }

  function fetchList() {
    document.getElementById('examGrid').innerHTML = '<div class="list-state">加载中…</div>';
    api.exams.list({}).then(function (res) {
      if (!res.ok) {
        document.getElementById('examGrid').innerHTML = '<div class="list-state">加载失败，请刷新重试</div>';
        return;
      }
      state.list = res.data.list;
      state.categories = res.data.categories;
      renderCats();
      renderGrid();
      fillCategorySelect();
    });
  }

  /* ---------- 详情弹层 ---------- */
  function openDetail(id) {
    var e = null;
    state.list.some(function (x) { if (x.id === id) { e = x; return true; } return false; });
    if (!e) return;
    state.current = e;
    document.getElementById('examTitle').textContent = e.course + ' · ' + e.title;
    document.getElementById('examMeta').innerHTML =
      '<span class="tag ' + catClass(e.category) + '">' + esc(e.category) + '</span>' +
      '<span>' + esc(e.term) + '</span><span>' + esc(e.uploader) + ' 上传</span>' +
      '<span>' + (e.file && e.file.kind === 'image' ? '图片可下载' : '仅登记') + '</span>';
    var preview = document.getElementById('examPreview');
    if (e.file && e.file.kind === 'image' && e.file.dataUrl) {
      preview.innerHTML = '<img src="' + esc(e.file.dataUrl) + '" alt="真题预览">';
    } else {
      preview.innerHTML = '<p class="list-state">演示环境不存储大文件：' + esc(e.file ? e.file.name : '') +
        (e.file && e.file.size ? '（' + fmtSize(e.file.size) + '）' : '') + '</p>';
    }
    document.getElementById('examFail').classList.remove('show');
    document.getElementById('examModal').classList.add('show');
    syncDownloadButton(e);
  }

  function syncDownloadButton(e) {
    var btn = document.getElementById('downloadBtn');
    if (!btn) return;
    if (!e || !e.file || e.file.kind !== 'image') {
      btn.disabled = true;
      btn.className = 'btn btn-outline btn-block';
      btn.textContent = '仅登记 · 暂无可下载文件';
      btn.onclick = null;
      return;
    }
    btn.disabled = false;
    btn.className = 'btn btn-primary btn-block';
    if (!Auth.current()) {
      btn.textContent = '登录后下载';
      btn.onclick = function () { location.href = Auth.loginUrl('exams.html'); };
      return;
    }
    btn.textContent = '下载';
    btn.onclick = doDownload;
  }

  function doDownload() {
    if (!state.current) return;
    var btn = document.getElementById('downloadBtn');
    btn.disabled = true;
    btn.textContent = '获取中…';
    api.exams.download(state.current.id).then(function (res) {
      if (!res.ok) {
        if (res.message === '请先登录') {
          api.cache.clear();
          location.href = Auth.loginUrl('exams.html');
          return;
        }
        showFail('examFail', res.message);
        syncDownloadButton(state.current);
        return;
      }
      var f = res.data.file;
      if (f.kind === 'image' && f.dataUrl) {
        var a = document.createElement('a');
        a.href = f.dataUrl;
        a.download = f.name || (res.data.title + '.png');
        document.body.appendChild(a);
        a.click();
        a.remove();
      } else {
        showFail('examFail', '该资源仅登记了文件信息，暂不提供文件内容');
      }
      syncDownloadButton(state.current);
    });
  }

  /* ---------- 上传弹层 ---------- */
  document.getElementById('uploadBtn').onclick = function () {
    if (!Auth.requireLogin()) return;
    document.getElementById('uploadFail').classList.remove('show');
    document.getElementById('uploadTip').classList.remove('show');
    document.getElementById('uploadModal').classList.add('show');
  };

  document.getElementById('uploadFile').addEventListener('change', function () {
    var input = this;
    var hint = document.getElementById('fileHint');
    state.pendingFile = null;
    if (!input.files || !input.files.length) { hint.textContent = '请选择文件'; return; }
    var f = input.files[0];
    var isImage = /^image\/(png|jpe?g|webp)$/.test(f.type);

    if (isImage && f.size > api.IMG_MAX_BYTES) {
      hint.textContent = '⚠ ' + f.name + '（' + fmtSize(f.size) + '）超过 1MB，请压缩后重试';
      return;
    }
    if (isImage) {
      var reader = new FileReader();
      reader.onload = function () {
        state.pendingFile = { kind: 'image', name: f.name, size: f.size, dataUrl: reader.result };
        hint.textContent = '✓ ' + f.name + '（' + fmtSize(f.size) + '）· 将实际存储，可预览可下载';
      };
      reader.onerror = function () { hint.textContent = '⚠ 文件读取失败，请重试'; };
      reader.readAsDataURL(f);
    } else {
      state.pendingFile = { kind: 'meta', name: f.name, size: f.size };
      hint.textContent = '✓ ' + f.name + '（' + fmtSize(f.size) + '）· 演示环境仅登记文件信息';
    }
  });

  document.getElementById('uploadForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var failEl = document.getElementById('uploadFail');
    failEl.classList.remove('show');

    var title = document.getElementById('uploadTitle').value.trim();
    var course = document.getElementById('uploadCourse').value.trim();
    if (!title || !course) { showFail('uploadFail', '请填写资源标题与课程名称'); return; }
    if (!state.pendingFile) { showFail('uploadFail', '请先选择文件'); return; }

    var btn = document.getElementById('uploadSubmit');
    btn.disabled = true;
    btn.textContent = '上传中…';

    api.exams.upload({
      title: title,
      course: course,
      term: document.getElementById('uploadTerm').value,
      category: document.getElementById('uploadCategory').value,
      file: state.pendingFile
    }).then(function (res) {
      btn.disabled = false;
      btn.textContent = '提 交';
      if (!res.ok) { showFail('uploadFail', res.message); return; }
      document.getElementById('uploadTip').innerHTML = '✅ ' + esc(res.data.message) +
        '。可在 <a href="profile.html">个人中心 → 我的上传</a> 查看审核进度。';
      document.getElementById('uploadTip').classList.add('show');
      document.getElementById('uploadForm').reset();
      state.pendingFile = null;
      document.getElementById('fileHint').textContent = FILE_HINT_DEFAULT;
      fetchList();
    });
  });

  /* ---------- 弹层关闭 / 搜索 / 启动 ---------- */
  Array.prototype.forEach.call(document.querySelectorAll('.sheet-close'), function (el) {
    el.onclick = function () {
      document.getElementById(el.getAttribute('data-close')).classList.remove('show');
    };
  });
  Array.prototype.forEach.call(document.querySelectorAll('.sheet-modal'), function (el) {
    el.addEventListener('click', function (ev) {
      if (ev.target === el) el.classList.remove('show');
    });
  });

  var timer = null;
  document.getElementById('searchInput').addEventListener('input', function () {
    clearTimeout(timer);
    timer = setTimeout(function () {
      state.keyword = document.getElementById('searchInput').value.trim();
      renderGrid();
    }, 300);
  });

  Auth.mountNavbar().then(function () {
    if (state.current) syncDownloadButton(state.current);
  });
  fetchList();

  /* 首页带 ?upload=1 进来时自动打开上传弹层 */
  if (qs('upload') === '1') {
    Auth.ready().then(function () {
      if (Auth.current()) document.getElementById('uploadModal').classList.add('show');
      else location.href = Auth.loginUrl('exams.html?upload=1');
    });
  }
})();
