/* ============================================================
   帖子详情页：正文 + 回帖列表 + 回帖表单（需登录）
   帖子 id 从 location.search 的 ?id= 读取
   ============================================================ */
(function () {
  'use strict';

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
  function qs(key) {
    var m = new RegExp('[?&]' + key + '=([^&]*)').exec(location.search);
    return m ? m[1] : null;
  }

  var postId = qs('id');
  var post = null;

  function renderDetail() {
    var box = document.getElementById('postDetail');
    if (!post) {
      box.innerHTML = '<div class="list-state">帖子不存在或已被删除</div>';
      return;
    }
    box.innerHTML =
      '<article class="post-detail">' +
        '<div class="post-top">' +
          '<span class="tag tag-blue">' + esc(post.board) + '</span>' +
          '<span class="post-author">' + esc(post.author) + '</span>' +
          '<span class="post-time">' + timeAgo(post.createdAt) + '</span>' +
        '</div>' +
        '<h1 class="post-detail-title">' + esc(post.title) + '</h1>' +
        '<div class="post-detail-content">' + esc(post.content) + '</div>' +
      '</article>';
  }

  function renderReplies() {
    var box = document.getElementById('replyList');
    var list = post ? post.replies : [];
    if (!list.length) {
      box.innerHTML = '<div class="list-state">还没有回帖，来抢沙发</div>';
      return;
    }
    box.innerHTML = list.map(function (r) {
      return '<div class="reply-item">' +
               '<div class="reply-head">' +
                 '<span class="post-avatar">' + esc(String(r.author || '匿').slice(0, 1)) + '</span>' +
                 '<span class="post-author">' + esc(r.author) + '</span>' +
                 '<span class="post-time">' + timeAgo(r.createdAt) + '</span>' +
               '</div>' +
               '<div class="reply-content">' + esc(r.content) + '</div>' +
             '</div>';
    }).join('');
  }

  function renderReplyForm() {
    var form = document.getElementById('replyForm');
    var hint = document.getElementById('replyLoginHint');
    var u = Auth.current();
    if (!u) {
      form.classList.add('reply-hidden');
      hint.innerHTML = '⛔ 回帖需先 <a href="' + Auth.loginUrl(location.pathname.split('/').pop() + location.search) + '">登录</a>';
      hint.classList.add('show');
    } else {
      form.classList.remove('reply-hidden');
      hint.classList.remove('show');
    }
  }

  document.getElementById('replyForm').addEventListener('submit', function (e) {
    e.preventDefault();
    if (!post) return;
    var content = document.getElementById('replyContent').value.trim();
    var fail = document.getElementById('replyFail');
    fail.classList.remove('show');
    if (!content) {
      fail.textContent = '回帖内容不能为空';
      fail.classList.add('show');
      return;
    }
    var btn = document.getElementById('replySubmit');
    btn.disabled = true;
    api.posts.reply(post.id, { content: content }).then(function (res) {
      btn.disabled = false;
      if (!res.ok) {
        fail.textContent = res.message;   /* 未登录 / 禁言 / 帖子被删 */
        fail.classList.add('show');
        return;
      }
      post = res.data.post;
      document.getElementById('replyContent').value = '';
      renderReplies();
    });
  });

  Auth.mountNavbar().then(renderReplyForm);

  if (!postId) {
    post = null;
    renderDetail();
  } else {
    document.getElementById('postDetail').innerHTML = '<div class="list-state">加载中…</div>';
    api.posts.get(decodeURIComponent(postId)).then(function (res) {
      post = res.ok ? res.data.post : null;
      renderDetail();
      renderReplies();
      renderReplyForm();
    });
  }
})();
