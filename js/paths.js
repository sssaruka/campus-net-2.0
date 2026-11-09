/* ============================================================
   企微路径导航列表页：分类浏览 + 关键词搜索（300ms 防抖）
   数据来自 api.paths.list（只返回已上架路径）
   ============================================================ */
(function () {
  'use strict';

  var state = { keyword: '', category: '全部' };
  var CAT_CLASS = ['tag-blue', 'tag-green', 'tag-purple', 'tag-orange'];

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function catClass(name) {
    var i = state.categories ? state.categories.indexOf(name) : -1;
    if (i < 0) i = (name || '').length;
    return CAT_CLASS[i % CAT_CLASS.length];
  }

  function renderCats(cats) {
    state.categories = cats;
    var all = ['全部'].concat(cats);
    document.getElementById('catBar').innerHTML = all.map(function (c) {
      return '<button type="button" class="cat-tag' + (c === state.category ? ' active' : '') +
             '" data-cat="' + esc(c) + '">' + esc(c) + '</button>';
    }).join('');
    Array.prototype.forEach.call(document.querySelectorAll('.cat-tag'), function (btn) {
      btn.onclick = function () { state.category = btn.getAttribute('data-cat'); fetchList(); };
    });
  }

  function renderList(list) {
    var box = document.getElementById('pathList');
    if (!list.length) {
      box.innerHTML = '<li class="list-state">没找到相关路径</li>';
      return;
    }
    box.innerHTML = list.map(function (p) {
      var link = p.url
        ? '<a class="path-direct" href="' + esc(p.url) + '" target="_blank" rel="noopener">直达链接 ↗</a>'
        : '';
      return '<li class="path-item">' +
               '<div class="path-main">' +
                 '<div class="path-head">' +
                   '<span class="tag tag-blue">' + esc(p.category || '其他') + '</span>' +
                   '<span class="path-name">' + esc(p.name) + '</span>' +
                   link +
                 '</div>' +
                 '<div class="path-route">' + esc(p.route) + '</div>' +
               '</div>' +
               '<div class="path-side">' +
                 '<span>🔥 ' + esc(p.views || 0) + ' 次浏览</span>' +
                 '<span>更新 ' + esc(p.updated || '') + '</span>' +
               '</div>' +
             '</li>';
    }).join('');
  }

  function fetchList() {
    document.getElementById('pathList').innerHTML = '<li class="list-state">加载中…</li>';
    api.paths.list({ keyword: state.keyword, category: state.category }).then(function (res) {
      if (!res.ok) {
        document.getElementById('pathList').innerHTML = '<li class="list-state">加载失败，请刷新重试</li>';
        return;
      }
      renderCats(res.data.categories);
      renderList(res.data.list);
    });
  }

  var timer = null;
  document.getElementById('searchInput').addEventListener('input', function () {
    clearTimeout(timer);
    timer = setTimeout(function () {
      state.keyword = document.getElementById('searchInput').value.trim();
      fetchList();
    }, 300);
  });

  Auth.mountNavbar();
  fetchList();
})();
