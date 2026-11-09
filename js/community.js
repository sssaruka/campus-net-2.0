/* ============================================================
   校园社区列表页（v2 全站版）
   - 数据来自 api.posts.list（只含已发布）
   - 发帖需登录（Auth），提交后进入待审核，提示「待审核」
   - 搜索（300ms 防抖）+ 版块筛选在本地对已取回列表过滤
   - 帖子卡片点击进入 post.html?id=xxx
   ============================================================ */
(function () {
  'use strict';

  var state = { posts: [], loaded: false, keyword: '', board: '全部' };

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function timeAgo(ts) {
    var diff = Math.floor((Date.now() - ts) / 1000);
    if (diff < 60) return '刚刚';
    if (diff < 3600) return Math.floor(diff / 60) + ' 分钟前';
    var d = new Date(ts);
    var mm = (d.getMonth() + 1 < 10 ? '0' : '') + (d.getMonth() + 1);
    var dd = (d.getDate() < 10 ? '0' : '') + d.getDate();
    if (d.getFullYear() === new Date().getFullYear()) return mm + '-' + dd;
    return d.getFullYear() + '-' + mm + '-' + dd;
  }

  function renderAuthorRow() {
    var box = document.getElementById('authorRow');
    var u = Auth.current();
    box.innerHTML = u
      ? '<label>发帖人</label><p class="author-line">👋 你好，<b>' + esc(u.nickname) + '</b>（发布后待管理员审核）</p>'
      : '<label>发帖人</label><p class="author-line">⛔ 发帖需先 <a href="' + Auth.loginUrl('community.html') + '">登录</a></p>';
  }

  function visiblePosts() {
    var kw = state.keyword.trim().toLowerCase();
    return state.posts.filter(function (p) {
      var boardOk = state.board === '全部' || p.board === state.board;
      var kwOk = !kw ||
        p.title.toLowerCase().indexOf(kw) > -1 ||
        p.content.toLowerCase().indexOf(kw) > -1;
      return boardOk && kwOk;
    });
  }

  function render() {
    var box = document.getElementById('postList');
    var list = visiblePosts();
    if (!list.length) {
      box.innerHTML = '<div class="list-state">' +
        (state.posts.length ? '没找到相关内容' : (state.loaded ? '还没有帖子，来发第一条吧' : '加载中…')) +
        '</div>';
      return;
    }
    box.innerHTML = list.map(function (p) {
      var meta = p.meta ? esc(p.meta) + ' · ' : '';
      return '<article class="community-post" data-id="' + esc(p.id) + '">' +
               '<div class="post-top">' +
                 '<span class="tag tag-blue">' + esc(p.board) + '</span>' +
                 '<span class="post-author">' + esc(p.author) + '</span>' +
                 '<span class="post-time">' + timeAgo(p.createdAt) + '</span>' +
               '</div>' +
               '<div class="post-title">' + esc(p.title) + '</div>' +
               '<div class="post-content">' + esc(p.content) + '</div>' +
               '<div class="post-foot">' + meta + (p.replies ? p.replies.length : 0) + ' 回帖 · 查看详情 →</div>' +
             '</article>';
    }).join('');
    Array.prototype.forEach.call(box.querySelectorAll('.community-post'), function (card) {
      card.onclick = function () { location.href = 'post.html?id=' + encodeURIComponent(card.getAttribute('data-id')); };
    });
  }

  function fetchList() {
    document.getElementById('postList').innerHTML = '<div class="list-state">加载中…</div>';
    api.posts.list({}).then(function (res) {
      if (res.ok) { state.posts = res.data.list; state.loaded = true; render(); }
      else document.getElementById('postList').innerHTML = '<div class="list-state">加载失败，请刷新重试</div>';
    });
  }

  /* ---------- 发帖：需登录 → 提交 → 待审核提示 ---------- */
  document.getElementById('postForm').addEventListener('submit', function (e) {
    e.preventDefault();
    if (!Auth.requireLogin()) return;

    var board = document.getElementById('postBoard').value;
    var title = document.getElementById('postTitle').value.trim();
    var content = document.getElementById('postContent').value.trim();
    var tip = document.getElementById('postTip');
    var fail = document.getElementById('postFail');
    tip.classList.remove('show');
    fail.classList.remove('show');

    if (!title || !content) {
      fail.textContent = '标题与正文都不能为空';
      fail.classList.add('show');
      return;
    }

    api.posts.create({ board: board, title: title, content: content }).then(function (res) {
      if (res.ok) {
        tip.textContent = '📤 ' + res.data.message + '，通过后对所有人可见';
        tip.classList.add('show');
        document.getElementById('postTitle').value = '';
        document.getElementById('postContent').value = '';
      } else {
        fail.textContent = res.message;   /* 未登录 / 禁言 等 */
        fail.classList.add('show');
      }
    });
  });

  /* ---------- 实时搜索（input + 300ms 防抖） ---------- */
  var debounceTimer = null;
  document.getElementById('searchInput').addEventListener('input', function () {
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(function () {
      state.keyword = document.getElementById('searchInput').value;
      render();
    }, 300);
  });

  document.getElementById('boardFilter').addEventListener('change', function () {
    state.board = this.value;
    render();
  });

  Auth.mountNavbar();
  renderAuthorRow();
  fetchList();
})();
