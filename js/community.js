/* ============================================================
   校园社区列表页：顶部版块标签 + 搜索 + 发帖弹窗
   - 列表只含已发布帖子（/api/posts）
   - 发帖需登录，提交后 pending，可在个人中心查看进度
   ============================================================ */
(function () {
  'use strict';

  var state = {
    posts: [], loaded: false, keyword: '', board: '全部',
    boards: ['全部', '二手交易', '失物招领', '学习交流']
  };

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
    if (!box) return;
    var u = Auth.current();
    box.innerHTML = u
      ? '<label>发帖人</label><p class="author-line">👋 你好，<b>' + esc(u.nickname) +
        '</b>（发布后待管理员审核）</p>'
      : '<label>发帖人</label><p class="author-line">⛔ 发帖需先 <a href="' +
        Auth.loginUrl('community.html') + '">登录</a></p>';
  }

  function boardPosts() {
    var kw = state.keyword.trim().toLowerCase();
    return state.posts.filter(function (p) {
      var boardOk = state.board === '全部' || p.board === state.board;
      var kwOk = !kw ||
        p.title.toLowerCase().indexOf(kw) > -1 ||
        p.content.toLowerCase().indexOf(kw) > -1;
      return boardOk && kwOk;
    });
  }

  function renderTabs() {
    var box = document.getElementById('boardTabs');
    if (!box) return;
    box.innerHTML = state.boards.map(function (b) {
      var n = b === '全部' ? state.posts.length :
        state.posts.filter(function (p) { return p.board === b; }).length;
      return '<button type="button" class="board-tab' +
        (b === state.board ? ' active' : '') + '" data-board="' + esc(b) + '">' +
        esc(b) + '<span class="board-count">' + n + '</span></button>';
    }).join('');
    Array.prototype.forEach.call(box.querySelectorAll('.board-tab'), function (btn) {
      btn.onclick = function () {
        state.board = btn.getAttribute('data-board');
        renderTabs();
        render();
      };
    });
    var sel = document.getElementById('postBoard');
    if (sel) {
      sel.innerHTML = state.boards.filter(function (b) { return b !== '全部'; })
        .map(function (b) {
          return '<option value="' + esc(b) + '">' + esc(b) + '</option>';
        }).join('');
    }
  }

  function render() {
    var box = document.getElementById('postList');
    var list = boardPosts();
    if (!list.length) {
      box.innerHTML = '<div class="list-state">' +
        (state.posts.length ? '这个版块还没有帖子' :
          (state.loaded ? '还没有帖子，来发第一条吧' : '加载中…')) + '</div>';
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
               '<div class="post-foot">' + meta +
                 (p.replies ? p.replies.length : 0) + ' 回帖 · 查看详情 →</div>' +
             '</article>';
    }).join('');
    Array.prototype.forEach.call(box.querySelectorAll('.community-post'), function (card) {
      card.onclick = function () {
        location.href = 'post.html?id=' + encodeURIComponent(card.getAttribute('data-id'));
      };
    });
  }

  function fetchList() {
    document.getElementById('postList').innerHTML = '<div class="list-state">加载中…</div>';
    api.posts.list({}).then(function (res) {
      if (!res.ok) {
        document.getElementById('postList').innerHTML =
          '<div class="list-state">加载失败，请刷新重试</div>';
        return;
      }
      state.posts = res.data.list;
      if (res.data.boards && res.data.boards.length) state.boards = res.data.boards;
      state.loaded = true;
      renderTabs();
      render();
    });
  }

  function openPostModal() {
    if (!Auth.requireLogin()) return;
    document.getElementById('postTip').classList.remove('show');
    document.getElementById('postFail').classList.remove('show');
    var sel = document.getElementById('postBoard');
    if (sel && state.board !== '全部') sel.value = state.board;
    document.getElementById('postModal').classList.add('show');
  }

  document.getElementById('newPostBtn').onclick = openPostModal;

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
        var pageTip = document.getElementById('communityTip');
        pageTip.innerHTML = '✅ ' + esc(res.data.message) +
          '。可在 <a href="profile.html">个人中心 → 我的帖子</a> 查看审核进度。';
        pageTip.classList.add('show');
        document.getElementById('postModal').classList.remove('show');
        document.getElementById('postTitle').value = '';
        document.getElementById('postContent').value = '';
        fetchList();
      } else {
        fail.textContent = res.message;
        fail.classList.add('show');
      }
    });
  });

  var debounceTimer = null;
  document.getElementById('searchInput').addEventListener('input', function () {
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(function () {
      state.keyword = document.getElementById('searchInput').value;
      render();
    }, 300);
  });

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

  Auth.mountNavbar().then(renderAuthorRow);
  renderTabs();
  fetchList();
})();
