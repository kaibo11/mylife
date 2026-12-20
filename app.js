(function () {
  'use strict';

  /* ---------------- helpers ---------------- */
  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));

  const moneyFmt = new Intl.NumberFormat('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const numFmt = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 2 });
  const fmtMoney = (v) => '¥' + moneyFmt.format(Number(v) || 0);
  const fmtNum = (v) => numFmt.format(Number(v) || 0);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const pad2 = (n) => String(n).padStart(2, '0');
  function todayStr() {
    const d = new Date();
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }
  function currentMonth() { return todayStr().slice(0, 7); }
  function shiftMonth(ym, delta) {
    const parts = ym.split('-').map(Number);
    const d = new Date(parts[0], parts[1] - 1 + delta, 1);
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1);
  }
  function monthLabel(ym) {
    const parts = ym.split('-').map(Number);
    return parts[0] + '年' + parts[1] + '月';
  }
  function dayLabel(dateStr) {
    const parts = (dateStr || '').split('-').map(Number);
    if (parts.length !== 3 || parts.some(isNaN)) return dateStr || '未知日期';
    const d = new Date(parts[0], parts[1] - 1, parts[2]);
    const wd = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][d.getDay()];
    return parts[1] + '月' + parts[2] + '日 ' + wd;
  }
  function timeStr(iso) {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    return pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }
  function dateShort(iso) {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    return (d.getMonth() + 1) + '/' + d.getDate();
  }

  const ICON = {
    search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.2-3.2"/></svg>',
    edit: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>',
    trash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6M14 11v6"/></svg>',
    pin: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 17v5"/><path d="M9 3h6l-1 6 4 4H6l4-4-1-6Z"/></svg>',
    pinSmall: '<svg viewBox="0 0 24 24" fill="currentColor" stroke="none"><path d="M9 3h6l-1 6 4 4h-5v8h-2v-8H6l4-4-1-6Z"/></svg>',
    arrow: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14"/><path d="m13 6 6 6-6 6"/></svg>',
    back: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m15 18-6-6 6-6"/></svg>',
    box: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 8 12 3 3 8v8l9 5 9-5V8Z"/><path d="m3 8 9 5 9-5"/><path d="M12 13v8"/></svg>',
    book: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2V5Z"/><path d="M4 19a2 2 0 0 0 2 2h13"/><path d="M9 7h6M9 11h6"/></svg>',
    note: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h8M8 12h8M8 16h5"/></svg>',
    folder: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z"/></svg>',
    folderSmall: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z"/></svg>'
  };

  const state = {
    data: { items: [], txns: [], notes: [] },
    balance: { assets: [], liabilities: [] },
    balanceExclude: { assets: [], liabilities: [] },
    route: '/',
    items: { q: '', cat: '' },
    ledger: { month: currentMonth(), type: 'all', q: '' },
    notes: { q: '', currentId: null, dirty: false, timer: null, editing: false, folder: 'all' },
    folders: { list: [], map: {} }
  };

  /* ---------------- toast / modal ---------------- */
  let toastTimer = null;
  function toast(msg) {
    const el = $('#toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 1800);
  }

  function openModal(html, onReady) {
    const root = $('#modalRoot');
    root.innerHTML = '<div class="modal-backdrop"><div class="modal" role="dialog" aria-modal="true">' + html + '</div></div>';
    const backdrop = root.firstElementChild;
    backdrop.addEventListener('mousedown', (e) => {
      if (e.target === backdrop) closeModal();
    });
    backdrop.addEventListener('click', (e) => {
      if (e.target.closest('[data-close]')) closeModal();
    });
    if (typeof onReady === 'function') onReady(backdrop.querySelector('.modal'));
  }
  function closeModal() {
    const root = $('#modalRoot');
    if (root) root.innerHTML = '';
  }
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      const root = $('#modalRoot');
      if (root && root.firstChild) closeModal();
    }
  });

  function confirmDialog(title, messageHtml, onConfirm, confirmText) {
    openModal(
      '<div class="modal-head"><h3>' + esc(title) + '</h3><button class="modal-x" type="button" data-close aria-label="关闭">×</button></div>' +
      '<div class="modal-body"><p class="confirm-text">' + messageHtml + '</p>' +
      '<div class="modal-foot"><button class="btn" type="button" data-close>取消</button>' +
      '<button class="btn danger" type="button" id="confirmOk">' + esc(confirmText || '确定删除') + '</button></div></div>',
      (modal) => {
        const ok = $('#confirmOk', modal);
        if (ok) ok.focus();
        if (ok) ok.addEventListener('click', async () => {
          ok.disabled = true;
          try {
            await onConfirm();
          } catch (err) {
            ok.disabled = false;
            toast((err && err.message) || '操作失败');
          }
        });
      }
    );
  }

  /* ---------------- api ---------------- */
  async function api(method, path, body) {
    const opts = { method, headers: {} };
    if (body !== undefined) {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(body);
    }
    const res = await fetch(path, opts);
    let payload = null;
    try { payload = await res.json(); } catch (e) { /* ignore */ }
    if (!res.ok) throw new Error((payload && payload.error) || ('请求失败（' + res.status + '）'));
    return payload;
  }

  /* ---------------- routing ---------------- */
  const TITLES = {
    '/': '我的空间',
    '/items': '我的物品 · 我的空间',
    '/ledger': '我的账本 · 我的空间',
    '/notes': '我的笔记 · 我的空间'
  };
  function normalizePath(p) {
    p = (p || '/').replace(/\/+$/, '') || '/';
    return TITLES[p] ? p : '/';
  }
  function navigate(path, replace) {
    path = normalizePath(path);
    if (state.route === '/notes' && path !== '/notes') flushNoteSave();
    if (path === state.route) { render(); return; }
    if (replace) history.replaceState(null, '', path);
    else history.pushState(null, '', path);
    state.route = path;
    render();
    window.scrollTo(0, 0);
  }
  window.addEventListener('popstate', () => {
    if (state.route === '/notes') flushNoteSave();
    state.route = normalizePath(location.pathname);
    render();
  });
  document.addEventListener('click', (e) => {
    const a = e.target.closest('a[data-link]');
    if (!a) return;
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    const href = a.getAttribute('href') || '';
    // 我的物品由「我的物品」独立应用提供，走整页跳转而非 SPA 路由
    if (href === '/items' || href === '/items/') return;
    e.preventDefault();
    navigate(href);
  });

  function render() {
    $$('#nav a').forEach((a) => a.classList.toggle('active', a.dataset.route === state.route));
    document.title = TITLES[state.route] || '我的空间';
    const app = $('#app');
    if (state.route === '/items') renderItems(app);
    else if (state.route === '/ledger') renderLedger(app);
    else if (state.route === '/notes') renderNotes(app);
    else renderPortal(app);
  }

  function statCard(label, valueHtml, cls) {
    return '<div class="panel stat-card"><div class="stat-label">' + label + '</div><div class="stat-value ' + (cls || '') + '">' + valueHtml + '</div></div>';
  }

  /* ---------------- portal ---------------- */
  function renderPortal(app) {
    const month = currentMonth();
    const monthTxns = state.data.txns.filter((t) => (t.date || '').slice(0, 7) === month);
    const exp = monthTxns.filter((t) => t.type === 'expense').reduce((s, t) => s + (Number(t.amount) || 0), 0);
    const inc = monthTxns.filter((t) => t.type === 'income').reduce((s, t) => s + (Number(t.amount) || 0), 0);

    const notes = state.data.notes;
    let latest = null;
    notes.forEach((n) => { if (!latest || String(n.updatedAt || '') > String(latest.updatedAt || '')) latest = n; });

    const d = new Date();
    const wd = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][d.getDay()];
    const dateText = d.getFullYear() + '年' + (d.getMonth() + 1) + '月' + d.getDate() + '日 ' + wd;

    app.innerHTML =
      '<section class="hero">' +
        '<div class="eyebrow">HOME · 家庭小工具</div>' +
        '<h1>我的空间</h1>' +
        '<p class="sub">一个页面，管好家里的物品、账目和想法。数据保存在本机，随时可访问。</p>' +
      '</section>' +
      '<section class="portal-grid">' +
        portalCard('/items', ICON.box, '我的物品', '按住所、区域、储物箱整理家里的东西，支持图片记录。',
          '打开我的物品 · 住所 / 区域 / 储物箱 / 图片') +
        portalCard('/ledger', ICON.book, '我的账本', '记录每一笔收支，按月看清钱花在了哪里。',
          monthTxns.length ? ('本月支出 ' + fmtMoney(exp) + ' · 收入 ' + fmtMoney(inc)) : '本月还没有记账，点进去记一笔') +
        portalCard('/notes', ICON.note, '我的笔记', '随手记下想法、清单和资料，自动保存。',
          notes.length ? (notes.length + ' 条笔记 · 最近更新 ' + dateShort(latest.updatedAt)) : '还没有笔记，点进去写第一条') +
      '</section>' +
      '<div class="panel home-foot">' +
        '<span><span class="dot"></span>' + dateText + ' · 数据存储在本机软路由</span>' +
        '<span>快捷入口：' +
          '<a href="/items" data-link style="color:var(--brand);text-decoration:none;font-weight:600;margin-left:8px">物品</a>' +
          '<a href="/ledger" data-link style="color:var(--brand);text-decoration:none;font-weight:600;margin-left:10px">账本</a>' +
          '<a href="/notes" data-link style="color:var(--brand);text-decoration:none;font-weight:600;margin-left:10px">笔记</a>' +
        '</span>' +
      '</div>';
  }

  function portalCard(href, icon, title, desc, stat) {
    return '<a class="panel portal-card" href="' + href + '" data-link>' +
      '<span class="portal-icon">' + icon + '</span>' +
      '<h2 class="portal-title">' + title + '</h2>' +
      '<p class="portal-desc">' + desc + '</p>' +
      '<div class="portal-stat">' + esc(stat) + '</div>' +
      '<span class="portal-go">进入' + title + ICON.arrow + '</span>' +
      '</a>';
  }

  /* ---------------- items ---------------- */
  const ITEM_CATS = ['电子产品', '家具家电', '衣物鞋包', '书籍文具', '厨房用品', '工具杂物', '其他'];

  function sortedItems() {
    return state.data.items.slice().sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
  }

  function renderItems(app) {
    app.innerHTML =
      '<section class="page-head">' +
        '<div><div class="eyebrow">ITEMS</div><h1>我的物品</h1><p class="sub">登记家里的东西，知道有什么、放在哪、值多少钱。</p></div>' +
        '<button class="btn primary" id="addItemBtn" type="button">+ 添加物品</button>' +
      '</section>' +
      '<section class="stat-row" id="itemStats"></section>' +
      '<section class="panel toolbar">' +
        '<div class="search-box">' + ICON.search + '<input id="itemSearch" placeholder="搜索名称、位置、备注" autocomplete="off"></div>' +
        '<select id="itemCat" aria-label="按分类筛选"><option value="">全部分类</option>' + ITEM_CATS.map((c) => '<option value="' + c + '">' + c + '</option>').join('') + '</select>' +
      '</section>' +
      '<section id="itemList"></section>';

    $('#itemSearch').value = state.items.q;
    $('#itemCat').value = state.items.cat;
    $('#itemSearch').addEventListener('input', (e) => { state.items.q = e.target.value; updateItemsView(); });
    $('#itemCat').addEventListener('change', (e) => { state.items.cat = e.target.value; updateItemsView(); });
    $('#addItemBtn').addEventListener('click', () => openItemForm(null));
    $('#itemList').addEventListener('click', (e) => {
      const editBtn = e.target.closest('[data-edit]');
      if (editBtn) {
        const it = state.data.items.find((x) => x.id === editBtn.dataset.edit);
        if (it) openItemForm(it);
        return;
      }
      const delBtn = e.target.closest('[data-del]');
      if (delBtn) deleteItem(delBtn.dataset.del);
    });
    updateItemsView();
  }

  function updateItemsView() {
    const all = sortedItems();
    const qty = all.reduce((s, it) => s + (Number(it.quantity) || 0), 0);
    const value = all.reduce((s, it) => s + (Number(it.price) || 0) * (Number(it.quantity) || 0), 0);

    const statsEl = $('#itemStats');
    if (statsEl) {
      statsEl.innerHTML =
        statCard('物品种类', fmtNum(all.length) + '<small>种</small>', '') +
        statCard('物品总数', fmtNum(qty) + '<small>件</small>', '') +
        statCard('估值合计', fmtMoney(value), 'brand');
    }

    const listEl = $('#itemList');
    if (!listEl) return;
    const q = state.items.q.trim().toLowerCase();
    const cat = state.items.cat;
    const list = all.filter((it) => {
      if (cat && it.category !== cat) return false;
      if (!q) return true;
      const hay = ((it.name || '') + ' ' + (it.location || '') + ' ' + (it.note || '') + ' ' + (it.category || '')).toLowerCase();
      return hay.indexOf(q) >= 0;
    });

    if (!all.length) {
      listEl.innerHTML = '<div class="panel empty"><div class="empty-icon">' + ICON.box + '</div><h3>还没有物品</h3><p>点右上角「添加物品」，把家里的东西登记进来，随时知道它们在哪、值多少钱。</p></div>';
      return;
    }
    if (!list.length) {
      listEl.innerHTML = '<div class="panel empty"><div class="empty-icon">' + ICON.search + '</div><h3>没有找到匹配的物品</h3><p>换个关键词或分类试试。</p></div>';
      return;
    }
    listEl.innerHTML = '<div class="item-grid">' + list.map(itemCard).join('') + '</div>';
  }

  function itemCard(it) {
    const qty = Number(it.quantity) || 0;
    const price = Number(it.price) || 0;
    const sub = price * qty;
    const meta = [];
    meta.push('<span>数量 <b>' + fmtNum(qty) + ' ' + esc(it.unit || '个') + '</b></span>');
    if (it.location) meta.push('<span>位置 <b>' + esc(it.location) + '</b></span>');
    if (it.buyDate) meta.push('<span>购入 <b>' + esc(it.buyDate) + '</b></span>');
    return '<article class="panel item-card">' +
      '<div class="item-top">' +
        '<span class="chip">' + esc(it.category || '其他') + '</span>' +
        '<div class="row-actions">' +
          '<button class="icon-btn" type="button" data-edit="' + esc(it.id) + '" title="编辑" aria-label="编辑">' + ICON.edit + '</button>' +
          '<button class="icon-btn" type="button" data-del="' + esc(it.id) + '" title="删除" aria-label="删除">' + ICON.trash + '</button>' +
        '</div>' +
      '</div>' +
      '<h3 class="item-name">' + esc(it.name) + '</h3>' +
      '<div class="item-meta">' + meta.join('') + '</div>' +
      (it.note ? '<p class="item-note">' + esc(it.note) + '</p>' : '') +
      '<div class="item-foot">' +
        '<span>' + (price ? '单价 ' + fmtMoney(price) : '未填价格') + '</span>' +
        (price ? '<span><b>' + fmtMoney(sub) + '</b></span>' : '') +
      '</div>' +
    '</article>';
  }

  function openItemForm(item) {
    const editing = !!item;
    const it = item || { name: '', category: '电子产品', quantity: 1, unit: '个', location: '', price: '', buyDate: todayStr(), note: '' };
    const catOptions = ITEM_CATS.slice();
    if (it.category && catOptions.indexOf(it.category) < 0) catOptions.unshift(it.category);
    openModal(
      '<div class="modal-head"><h3>' + (editing ? '编辑物品' : '添加物品') + '</h3><button class="modal-x" type="button" data-close aria-label="关闭">×</button></div>' +
      '<form id="itemForm" class="modal-body form-grid" novalidate>' +
        '<label class="field span-2"><span>名称 *</span><input name="name" value="' + esc(it.name) + '" placeholder="例如：机械键盘" maxlength="60" autocomplete="off"></label>' +
        '<label class="field"><span>分类</span><select name="category">' + catOptions.map((c) => '<option value="' + esc(c) + '"' + (c === it.category ? ' selected' : '') + '>' + esc(c) + '</option>').join('') + '</select></label>' +
        '<label class="field"><span>位置</span><input name="location" value="' + esc(it.location) + '" placeholder="例如：书房" maxlength="40" autocomplete="off"></label>' +
        '<label class="field"><span>数量</span><input name="quantity" type="number" min="0" step="any" value="' + esc(it.quantity) + '"></label>' +
        '<label class="field"><span>单位</span><input name="unit" value="' + esc(it.unit) + '" placeholder="个 / 台 / 件" maxlength="10" autocomplete="off"></label>' +
        '<label class="field"><span>单价（元）</span><input name="price" type="number" min="0" step="0.01" value="' + esc(it.price === '' ? '' : it.price) + '" placeholder="0.00"></label>' +
        '<label class="field"><span>购入日期</span><input name="buyDate" type="date" value="' + esc(it.buyDate) + '"></label>' +
        '<label class="field span-2"><span>备注</span><input name="note" value="' + esc(it.note) + '" placeholder="选填" maxlength="200" autocomplete="off"></label>' +
        '<div class="modal-foot span-2">' +
          '<button type="button" class="btn" data-close>取消</button>' +
          '<button type="submit" class="btn primary">' + (editing ? '保存修改' : '添加') + '</button>' +
        '</div>' +
      '</form>',
      (modal) => {
        const form = $('#itemForm', modal);
        const nameInput = $('input[name=name]', form);
        if (nameInput) nameInput.focus();
        form.addEventListener('submit', async (e) => {
          e.preventDefault();
          const fd = new FormData(form);
          const payload = {
            name: String(fd.get('name') || '').trim(),
            category: String(fd.get('category') || ''),
            location: String(fd.get('location') || '').trim(),
            quantity: parseFloat(fd.get('quantity')) || 0,
            unit: String(fd.get('unit') || '').trim() || '个',
            price: parseFloat(fd.get('price')) || 0,
            buyDate: String(fd.get('buyDate') || ''),
            note: String(fd.get('note') || '').trim()
          };
          if (!payload.name) { toast('请填写物品名称'); if (nameInput) nameInput.focus(); return; }
          if (payload.quantity <= 0) payload.quantity = 1;
          try {
            if (editing) {
              const updated = await api('PUT', '/api/items/' + encodeURIComponent(item.id), payload);
              const i = state.data.items.findIndex((x) => x.id === item.id);
              if (i >= 0) state.data.items[i] = updated;
            } else {
              const created = await api('POST', '/api/items', payload);
              state.data.items.push(created);
            }
            closeModal();
            updateItemsView();
            toast(editing ? '已保存' : '已添加');
          } catch (err) {
            toast((err && err.message) || '保存失败');
          }
        });
      }
    );
  }

  function deleteItem(id) {
    const it = state.data.items.find((x) => x.id === id);
    confirmDialog('删除物品', '确定删除「<b>' + esc(it ? it.name : '') + '</b>」吗？删除后无法恢复。', async () => {
      await api('DELETE', '/api/items/' + encodeURIComponent(id));
      state.data.items = state.data.items.filter((x) => x.id !== id);
      closeModal();
      updateItemsView();
      toast('已删除');
    });
  }

  /* ---------------- ledger ---------------- */
  const EXPENSE_CATS = ['餐饮', '交通', '购物', '居家', '娱乐', '医疗', '学习', '人情', '其他'];
  const INCOME_CATS = ['工资', '奖金', '理财', '兼职', '红包', '其他'];
  const ACCOUNTS = ['微信', '支付宝', '银行卡', '现金', '信用卡', '其他'];
  const CAT_COLORS = {
    '餐饮': '#c2703d', '交通': '#3b7ea1', '购物': '#8e5ea2', '居家': '#11695f', '娱乐': '#c05b7a',
    '医疗': '#b23a48', '学习': '#2a8f81', '人情': '#b7791f', '其他': '#7b8794',
    '工资': '#0f7a4f', '奖金': '#2a8f81', '理财': '#3b7ea1', '兼职': '#8e5ea2', '红包': '#c05b7a'
  };
  const catColor = (name) => CAT_COLORS[name] || '#7b8794';

  function renderLedger(app) {
    app.innerHTML =
      '<section class="page-head">' +
        '<div><div class="eyebrow">LEDGER</div><h1>我的账本</h1><p class="sub">记录每一笔收支，按月看清钱花在了哪里。</p></div>' +
        '<button class="btn primary" id="addTxnBtn" type="button">+ 记一笔</button>' +
      '</section>' +
      '<section class="panel month-bar">' +
        '<div class="month-nav">' +
          '<button class="icon-btn" id="prevMonth" type="button" title="上个月" aria-label="上个月">‹</button>' +
          '<input type="month" id="ledgerMonth" aria-label="选择月份">' +
          '<button class="icon-btn" id="nextMonth" type="button" title="下个月" aria-label="下个月">›</button>' +
          '<button class="btn ghost" id="allMonths" type="button">全部时间</button>' +
        '</div>' +
        '<div class="month-label" id="monthLabel"></div>' +
      '</section>' +
      '<section class="stat-row" id="ledgerStats"></section>' +
      '<section class="ledger-grid">' +
        '<div class="panel">' +
          '<div class="panel-head">' +
            '<h2>收支明细</h2>' +
            '<div class="ledger-filters">' +
              '<div class="seg" id="typeSeg">' +
                '<button type="button" data-type="all">全部</button>' +
                '<button type="button" data-type="expense">支出</button>' +
                '<button type="button" data-type="income">收入</button>' +
              '</div>' +
              '<div class="search-box small">' + ICON.search + '<input id="txnSearch" placeholder="搜索备注 / 分类" autocomplete="off"></div>' +
            '</div>' +
          '</div>' +
          '<div class="txn-list" id="txnList"></div>' +
        '</div>' +
        '<div class="panel">' +
          '<div class="panel-head"><h2>支出分类</h2></div>' +
          '<div class="cat-break" id="catBreak"></div>' +
        '</div>' +
      '</section>' +
      '<section class="panel balance-panel" id="balancePanel">' +
        '<div class="panel-head">' +
          '<div><h2>资产与负债</h2><p>记录当前的家底：有哪些资产、欠了多少钱，以及各自的来源</p></div>' +
          '<div class="balance-actions">' +
            '<button class="btn" id="addAssetBtn" type="button">+ 资产</button>' +
            '<button class="btn" id="addLiabilityBtn" type="button">+ 负债</button>' +
          '</div>' +
        '</div>' +
        '<div class="balance-summary" id="balanceSummary"></div>' +
        '<div class="balance-cols">' +
          '<div class="balance-col">' +
            '<div class="balance-col-head"><span class="balance-col-title">资产</span>' +
              '<span class="bal-filter-tip">点来源可剔除</span>' +
            '</div>' +
            '<div class="bal-chips" id="assetChips"></div>' +
            '<div class="balance-list" id="assetList"></div>' +
          '</div>' +
          '<div class="balance-col">' +
            '<div class="balance-col-head"><span class="balance-col-title">负债</span>' +
              '<span class="bal-filter-tip">点来源可剔除</span>' +
            '</div>' +
            '<div class="bal-chips" id="liabilityChips"></div>' +
            '<div class="balance-list" id="liabilityList"></div>' +
          '</div>' +
        '</div>' +
      '</section>';

    $('#addTxnBtn').addEventListener('click', () => openTxnForm(null));
    $('#prevMonth').addEventListener('click', () => {
      state.ledger.month = state.ledger.month === 'all' ? currentMonth() : shiftMonth(state.ledger.month, -1);
      updateLedgerView();
    });
    $('#nextMonth').addEventListener('click', () => {
      state.ledger.month = state.ledger.month === 'all' ? currentMonth() : shiftMonth(state.ledger.month, 1);
      updateLedgerView();
    });
    $('#ledgerMonth').addEventListener('change', (e) => {
      state.ledger.month = e.target.value || 'all';
      updateLedgerView();
    });
    $('#allMonths').addEventListener('click', () => {
      state.ledger.month = 'all';
      updateLedgerView();
    });
    $('#typeSeg').addEventListener('click', (e) => {
      const b = e.target.closest('button[data-type]');
      if (!b) return;
      state.ledger.type = b.dataset.type;
      updateLedgerView();
    });
    $('#txnSearch').value = state.ledger.q;
    $('#txnSearch').addEventListener('input', (e) => {
      state.ledger.q = e.target.value;
      updateLedgerView();
    });
    $('#txnList').addEventListener('click', (e) => {
      const editBtn = e.target.closest('[data-edit]');
      if (editBtn) {
        const t = state.data.txns.find((x) => x.id === editBtn.dataset.edit);
        if (t) openTxnForm(t);
        return;
      }
      const delBtn = e.target.closest('[data-del]');
      if (delBtn) deleteTxn(delBtn.dataset.del);
    });
    $('#addAssetBtn').addEventListener('click', () => openBalanceForm('assets', null));
    $('#addLiabilityBtn').addEventListener('click', () => openBalanceForm('liabilities', null));
    $('#balancePanel').addEventListener('click', (e) => {
      const editBtn = e.target.closest('[data-bal-edit]');
      if (editBtn) {
        const kind = editBtn.dataset.kind;
        const item = (state.balance[kind] || []).find((x) => x.id === editBtn.dataset.balEdit);
        if (item) openBalanceForm(kind, item);
        return;
      }
      const delBtn = e.target.closest('[data-bal-del]');
      if (delBtn) {
        deleteBalance(delBtn.dataset.kind, delBtn.dataset.balDel);
        return;
      }
      const chip = e.target.closest('[data-bal-src]');
      if (chip) {
        toggleSourceExclude(chip.dataset.kind, chip.dataset.balSrc);
        return;
      }
      const resetChip = e.target.closest('[data-bal-src-reset]');
      if (resetChip) {
        state.balanceExclude[resetChip.dataset.kind] = [];
        updateBalanceView();
      }
    });
    $('#balancePanel').addEventListener('change', (e) => {
      const cb = e.target.closest('[data-bal-toggle]');
      if (cb) toggleBalanceExcluded(cb.dataset.kind, cb.dataset.balToggle, cb.checked);
    });
    updateLedgerView();
    updateBalanceView();
  }

  function updateLedgerView() {
    const L = state.ledger;

    const monthInput = $('#ledgerMonth');
    if (monthInput && document.activeElement !== monthInput) {
      monthInput.value = L.month === 'all' ? '' : L.month;
    }
    const allBtn = $('#allMonths');
    if (allBtn) allBtn.classList.toggle('active', L.month === 'all');
    const labelEl = $('#monthLabel');
    if (labelEl) {
      labelEl.innerHTML = L.month === 'all'
        ? '当前显示：<b>全部时间</b>'
        : '当前显示：<b>' + monthLabel(L.month) + '</b>';
    }

    const monthTxns = state.data.txns.filter((t) => L.month === 'all' || (t.date || '').slice(0, 7) === L.month);
    const income = monthTxns.filter((t) => t.type === 'income').reduce((s, t) => s + (Number(t.amount) || 0), 0);
    const expense = monthTxns.filter((t) => t.type === 'expense').reduce((s, t) => s + (Number(t.amount) || 0), 0);
    const balance = income - expense;
    const prefix = L.month === 'all' ? '总' : '本月';

    const statsEl = $('#ledgerStats');
    if (statsEl) {
      statsEl.innerHTML =
        statCard(prefix + '收入', fmtMoney(income), 'pos') +
        statCard(prefix + '支出', fmtMoney(expense), 'neg') +
        statCard(prefix + '结余', (balance < 0 ? '-' : '') + fmtMoney(Math.abs(balance)), balance < 0 ? 'neg' : 'brand');
    }

    $$('#typeSeg button').forEach((b) => b.classList.toggle('active', b.dataset.type === L.type));

    const q = L.q.trim().toLowerCase();
    const list = monthTxns.filter((t) => {
      if (L.type !== 'all' && t.type !== L.type) return false;
      if (!q) return true;
      const hay = ((t.category || '') + ' ' + (t.note || '') + ' ' + (t.account || '')).toLowerCase();
      return hay.indexOf(q) >= 0;
    }).sort((a, b) => {
      const d = String(b.date || '').localeCompare(String(a.date || ''));
      if (d !== 0) return d;
      return String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
    });

    const listEl = $('#txnList');
    if (listEl) {
      if (!state.data.txns.length) {
        listEl.innerHTML = '<div class="empty"><div class="empty-icon">' + ICON.book + '</div><h3>还没有记账</h3><p>点右上角「记一笔」，开始记录第一笔收支。</p></div>';
      } else if (!list.length) {
        listEl.innerHTML = '<div class="empty"><div class="empty-icon">' + ICON.search + '</div><h3>这个范围内没有记录</h3><p>换个时间、类型或关键词试试。</p></div>';
      } else {
        const groups = [];
        const map = {};
        list.forEach((t) => {
          const d = t.date || '';
          if (!map[d]) { map[d] = { date: d, items: [], inc: 0, exp: 0 }; groups.push(map[d]); }
          map[d].items.push(t);
          if (t.type === 'income') map[d].inc += Number(t.amount) || 0;
          else map[d].exp += Number(t.amount) || 0;
        });
        listEl.innerHTML = groups.map((g) => {
          const sums = [];
          if (g.exp > 0) sums.push('支出 ' + fmtMoney(g.exp));
          if (g.inc > 0) sums.push('收入 ' + fmtMoney(g.inc));
          return '<div class="day-group">' +
            '<div class="day-head"><span>' + esc(dayLabel(g.date)) + '</span><span class="day-sum">' + sums.join(' · ') + '</span></div>' +
            g.items.map(txnRow).join('') +
          '</div>';
        }).join('');
      }
    }

    const catEl = $('#catBreak');
    if (catEl) {
      const totals = {};
      let total = 0;
      monthTxns.forEach((t) => {
        if (t.type !== 'expense') return;
        const c = t.category || '其他';
        const v = Number(t.amount) || 0;
        totals[c] = (totals[c] || 0) + v;
        total += v;
      });
      const rows = Object.keys(totals).map((k) => ({ name: k, val: totals[k] })).sort((a, b) => b.val - a.val);
      if (!rows.length) {
        catEl.innerHTML = '<div class="empty" style="padding:26px 10px"><p>暂无支出数据</p></div>';
      } else {
        catEl.innerHTML = rows.map((r) => {
          const pct = total > 0 ? r.val / total * 100 : 0;
          return '<div class="cat-row">' +
            '<span class="cat-name">' + esc(r.name) + '</span>' +
            '<div class="cat-bar"><i style="width:' + pct.toFixed(1) + '%;background:' + catColor(r.name) + '"></i></div>' +
            '<span class="cat-val">' + fmtMoney(r.val) + '<small>' + pct.toFixed(0) + '%</small></span>' +
          '</div>';
        }).join('');
      }
    }
  }

  function txnRow(t) {
    const isInc = t.type === 'income';
    const amt = (isInc ? '+' : '-') + fmtMoney(t.amount);
    return '<div class="txn-row">' +
      '<span class="cat-dot" style="background:' + catColor(t.category) + '"></span>' +
      '<div class="txn-main">' +
        '<div class="txn-cat">' + esc(t.category || '其他') + (t.account ? '<span class="txn-acc">' + esc(t.account) + '</span>' : '') + '</div>' +
        (t.note ? '<div class="txn-note">' + esc(t.note) + '</div>' : '') +
      '</div>' +
      '<div class="txn-amt ' + (isInc ? 'inc' : 'exp') + '">' + amt + '</div>' +
      '<div class="txn-actions">' +
        '<button class="icon-btn" type="button" data-edit="' + esc(t.id) + '" title="编辑" aria-label="编辑">' + ICON.edit + '</button>' +
        '<button class="icon-btn" type="button" data-del="' + esc(t.id) + '" title="删除" aria-label="删除">' + ICON.trash + '</button>' +
      '</div>' +
    '</div>';
  }

  function openTxnForm(txn) {
    const editing = !!txn;
    const t = txn || { type: 'expense', amount: '', category: '餐饮', account: '微信', date: todayStr(), note: '' };
    openModal(
      '<div class="modal-head"><h3>' + (editing ? '编辑记录' : '记一笔') + '</h3><button class="modal-x" type="button" data-close aria-label="关闭">×</button></div>' +
      '<form id="txnForm" class="modal-body form-grid" novalidate>' +
        '<div class="span-2 seg big" id="txnTypeSeg">' +
          '<button type="button" data-type="expense" class="' + (t.type === 'expense' ? 'active' : '') + '">支出</button>' +
          '<button type="button" data-type="income" class="' + (t.type === 'income' ? 'active' : '') + '">收入</button>' +
        '</div>' +
        '<label class="field span-2"><span>金额（元）*</span><input name="amount" type="number" min="0" step="0.01" value="' + esc(t.amount === '' ? '' : t.amount) + '" placeholder="0.00" autocomplete="off"></label>' +
        '<label class="field"><span>分类</span><select name="category"></select></label>' +
        '<label class="field"><span>账户</span><select name="account">' + ACCOUNTS.map((a) => '<option value="' + a + '"' + (a === t.account ? ' selected' : '') + '>' + a + '</option>').join('') + '</select></label>' +
        '<label class="field span-2"><span>日期</span><input name="date" type="date" value="' + esc(t.date) + '"></label>' +
        '<label class="field span-2"><span>备注</span><input name="note" value="' + esc(t.note) + '" placeholder="选填，例如：午饭" maxlength="120" autocomplete="off"></label>' +
        '<div class="modal-foot span-2">' +
          '<button type="button" class="btn" data-close>取消</button>' +
          '<button type="submit" class="btn primary">' + (editing ? '保存修改' : '保存') + '</button>' +
        '</div>' +
      '</form>',
      (modal) => {
        let type = t.type;
        const form = $('#txnForm', modal);
        const catSel = $('select[name=category]', form);
        const amountInput = $('input[name=amount]', form);
        const fillCats = (preferred) => {
          const cats = type === 'expense' ? EXPENSE_CATS : INCOME_CATS;
          catSel.innerHTML = cats.map((c) => '<option value="' + c + '"' + (c === preferred ? ' selected' : '') + '>' + c + '</option>').join('');
        };
        fillCats(t.category);
        $$('#txnTypeSeg button', modal).forEach((b) => b.addEventListener('click', () => {
          type = b.dataset.type;
          $$('#txnTypeSeg button', modal).forEach((x) => x.classList.toggle('active', x === b));
          fillCats(catSel.value);
        }));
        if (amountInput) amountInput.focus();
        form.addEventListener('submit', async (e) => {
          e.preventDefault();
          const fd = new FormData(form);
          const payload = {
            type,
            amount: parseFloat(fd.get('amount')) || 0,
            category: String(fd.get('category') || '其他'),
            account: String(fd.get('account') || '其他'),
            date: String(fd.get('date') || todayStr()),
            note: String(fd.get('note') || '').trim()
          };
          if (!(payload.amount > 0)) { toast('请填写正确的金额'); if (amountInput) amountInput.focus(); return; }
          try {
            if (editing) {
              const updated = await api('PUT', '/api/txns/' + encodeURIComponent(txn.id), payload);
              const i = state.data.txns.findIndex((x) => x.id === txn.id);
              if (i >= 0) state.data.txns[i] = updated;
            } else {
              const created = await api('POST', '/api/txns', payload);
              state.data.txns.push(created);
            }
            closeModal();
            updateLedgerView();
            toast(editing ? '已保存' : '已记一笔');
          } catch (err) {
            toast((err && err.message) || '保存失败');
          }
        });
      }
    );
  }

  function deleteTxn(id) {
    const t = state.data.txns.find((x) => x.id === id);
    const desc = t ? ((t.type === 'income' ? '收入 ' : '支出 ') + fmtMoney(t.amount) + (t.note ? '（' + esc(t.note) + '）' : '')) : '';
    confirmDialog('删除记录', '确定删除这笔「<b>' + desc + '</b>」吗？删除后无法恢复。', async () => {
      await api('DELETE', '/api/txns/' + encodeURIComponent(id));
      state.data.txns = state.data.txns.filter((x) => x.id !== id);
      closeModal();
      updateLedgerView();
      toast('已删除');
    });
  }

  /* ---------------- balance (资产与负债) ---------------- */
  function updateBalanceView() {
    const B = state.balance;
    if (!state.balanceExclude) state.balanceExclude = { assets: [], liabilities: [] };
    const EX = state.balanceExclude;

    const calc = (kind) => {
      const all = B[kind] || [];
      const sources = [];
      all.forEach((x) => {
        const s = String(x.source || '').trim();
        if (s && sources.indexOf(s) < 0) sources.push(s);
      });
      EX[kind] = (EX[kind] || []).filter((s) => sources.indexOf(s) >= 0);
      const visible = all.filter((x) => EX[kind].indexOf(String(x.source || '').trim()) < 0);
      const included = visible.filter((x) => !x.excluded);
      return {
        sources: sources,
        visible: visible,
        excludedCount: visible.length - included.length,
        total: included.reduce((s, x) => s + (Number(x.amount) || 0), 0)
      };
    };

    const A = calc('assets');
    const L = calc('liabilities');
    const net = A.total - L.total;

    const sub = (kind, r) => {
      const parts = [];
      if (EX[kind].length) parts.push('已剔除来源：' + EX[kind].join('、'));
      if (r.excludedCount > 0) parts.push('已剔除 ' + r.excludedCount + ' 项');
      return parts.length ? '<span class="bal-sum-sub">' + esc(parts.join(' · ')) + '</span>' : '';
    };

    const sumEl = $('#balanceSummary');
    if (sumEl) {
      sumEl.innerHTML =
        '<div class="bal-sum-item"><span class="stat-label">总资产</span><span class="stat-value pos">' + fmtMoney(A.total) + '</span>' + sub('assets', A) + '</div>' +
        '<div class="bal-sum-item"><span class="stat-label">总负债</span><span class="stat-value neg">' + fmtMoney(L.total) + '</span>' + sub('liabilities', L) + '</div>' +
        '<div class="bal-sum-item"><span class="stat-label">净资产</span><span class="stat-value ' + (net < 0 ? 'neg' : 'brand') + '">' + (net < 0 ? '-' : '') + fmtMoney(Math.abs(net)) + '</span></div>';
    }

    const renderChips = (sel, kind, r) => {
      const el = $(sel);
      if (!el) return;
      if (!r.sources.length) {
        el.innerHTML = '';
        return;
      }
      const chips = r.sources.map((s) => {
        const off = EX[kind].indexOf(s) >= 0;
        return '<button type="button" class="bal-chip' + (off ? ' is-off' : '') + '" data-bal-src="' + esc(s) + '" data-kind="' + kind + '" title="' + (off ? '点击恢复显示并计入' : '点击剔除该来源') + '">' + esc(s) + '</button>';
      }).join('');
      const reset = EX[kind].length
        ? '<button type="button" class="bal-chip bal-chip-reset" data-bal-src-reset="1" data-kind="' + kind + '">全部显示</button>'
        : '';
      el.innerHTML = chips + reset;
    };
    renderChips('#assetChips', 'assets', A);
    renderChips('#liabilityChips', 'liabilities', L);

    renderBalanceList('#assetList', 'assets', '资产', A.visible);
    renderBalanceList('#liabilityList', 'liabilities', '负债', L.visible);
  }

  function toggleSourceExclude(kind, src) {
    if (!state.balanceExclude) state.balanceExclude = { assets: [], liabilities: [] };
    const arr = state.balanceExclude[kind] || (state.balanceExclude[kind] = []);
    const i = arr.indexOf(src);
    if (i >= 0) arr.splice(i, 1);
    else arr.push(src);
    updateBalanceView();
  }

  function renderBalanceList(sel, kind, label, list) {
    const el = $(sel);
    if (!el) return;
    if (!list.length) {
      const hidden = (state.balance[kind] || []).length > 0;
      el.innerHTML = '<div class="balance-empty">' + (hidden ? '已剔除全部' + label + '来源，点上方来源可恢复显示' : '还没有' + label + '，点右上角「+ ' + label + '」添加') + '</div>';
      return;
    }
    el.innerHTML = list.map((x) => balanceRow(x, kind)).join('');
  }

  function balanceRow(item, kind) {
    const excluded = !!item.excluded;
    return '<div class="balance-row' + (excluded ? ' is-excluded' : '') + '">' +
      '<label class="b-toggle" title="' + (excluded ? '勾选重新计入总计' : '取消勾选，从总计中剔除') + '">' +
        '<input type="checkbox" data-bal-toggle="' + esc(item.id) + '" data-kind="' + kind + '"' + (excluded ? '' : ' checked') + ' aria-label="计入总计">' +
      '</label>' +
      '<div class="b-main">' +
        '<div class="b-name">' + esc(item.name) + (excluded ? '<span class="b-excl-tag">已剔除</span>' : '') + (item.source ? '<span class="b-src">来源：' + esc(item.source) + '</span>' : '') + '</div>' +
        (item.note ? '<div class="b-note">' + esc(item.note) + '</div>' : '') +
      '</div>' +
      '<div class="b-amt">' + fmtMoney(item.amount) + '</div>' +
      '<div class="b-actions">' +
        '<button class="icon-btn" type="button" data-bal-edit="' + esc(item.id) + '" data-kind="' + kind + '" title="编辑" aria-label="编辑">' + ICON.edit + '</button>' +
        '<button class="icon-btn" type="button" data-bal-del="' + esc(item.id) + '" data-kind="' + kind + '" title="删除" aria-label="删除">' + ICON.trash + '</button>' +
      '</div>' +
    '</div>';
  }

  async function toggleBalanceExcluded(kind, id, excluded) {
    const list = state.balance[kind] || [];
    const item = list.find((x) => x.id === id);
    if (!item) return;
    const payload = {
      name: item.name,
      amount: item.amount,
      source: item.source || '',
      note: item.note || '',
      excluded: !!excluded
    };
    try {
      const updated = await api('PUT', '/api/balance/' + kind + '/' + encodeURIComponent(id), payload);
      const i = list.findIndex((x) => x.id === id);
      if (i >= 0) list[i] = updated;
      updateBalanceView();
      toast(excluded ? '已剔除出总计' : '已重新计入总计');
    } catch (err) {
      updateBalanceView();
      toast((err && err.message) || '操作失败');
    }
  }

  function openBalanceForm(kind, item) {
    const editing = !!item;
    const isLiability = kind === 'liabilities';
    const label = isLiability ? '负债' : '资产';
    const t = item || { name: '', amount: '', source: '', note: '' };
    const srcHints = isLiability
      ? ['房贷', '车贷', '信用卡', '消费贷', '亲友借款', '其他']
      : ['工资结余', '存款', '投资收益', '房产', '车辆', '其他'];
    openModal(
      '<div class="modal-head"><h3>' + (editing ? '编辑' : '添加') + label + '</h3><button class="modal-x" type="button" data-close aria-label="关闭">×</button></div>' +
      '<form id="balForm" class="modal-body form-grid" novalidate>' +
        '<label class="field span-2"><span>名称 *</span><input name="name" value="' + esc(t.name) + '" placeholder="' + (isLiability ? '例如：房贷' : '例如：招商银行活期') + '" maxlength="60" autocomplete="off"></label>' +
        '<label class="field"><span>金额（元）*</span><input name="amount" type="number" min="0" step="0.01" value="' + esc(t.amount === '' ? '' : t.amount) + '" placeholder="0.00" autocomplete="off"></label>' +
        '<label class="field"><span>来源</span><input name="source" list="balSrcHints" value="' + esc(t.source) + '" placeholder="例如：' + (isLiability ? '银行贷款' : '工资结余') + '" maxlength="40" autocomplete="off"></label>' +
        '<datalist id="balSrcHints">' + srcHints.map((s) => '<option value="' + s + '"></option>').join('') + '</datalist>' +
        '<label class="field span-2"><span>备注</span><input name="note" value="' + esc(t.note) + '" placeholder="选填" maxlength="120" autocomplete="off"></label>' +
        '<div class="modal-foot span-2">' +
          '<button type="button" class="btn" data-close>取消</button>' +
          '<button type="submit" class="btn primary">' + (editing ? '保存修改' : '保存') + '</button>' +
        '</div>' +
      '</form>',
      (modal) => {
        const form = $('#balForm', modal);
        const nameInput = $('input[name=name]', form);
        const amountInput = $('input[name=amount]', form);
        if (nameInput) nameInput.focus();
        form.addEventListener('submit', async (e) => {
          e.preventDefault();
          const fd = new FormData(form);
          const rawAmount = String(fd.get('amount') || '').trim();
          const amount = parseFloat(rawAmount);
          const payload = {
            name: String(fd.get('name') || '').trim(),
            amount: isNaN(amount) ? -1 : amount,
            source: String(fd.get('source') || '').trim(),
            note: String(fd.get('note') || '').trim(),
            excluded: editing ? !!item.excluded : false
          };
          if (!payload.name) { toast('请填写名称'); if (nameInput) nameInput.focus(); return; }
          if (rawAmount === '' || isNaN(amount) || amount < 0) { toast('请填写正确的金额'); if (amountInput) amountInput.focus(); return; }
          try {
            if (editing) {
              const updated = await api('PUT', '/api/balance/' + kind + '/' + encodeURIComponent(item.id), payload);
              const i = state.balance[kind].findIndex((x) => x.id === item.id);
              if (i >= 0) state.balance[kind][i] = updated;
            } else {
              const created = await api('POST', '/api/balance/' + kind, payload);
              state.balance[kind].push(created);
            }
            closeModal();
            updateBalanceView();
            toast(editing ? '已保存' : '已添加');
          } catch (err) {
            toast((err && err.message) || '保存失败');
          }
        });
      }
    );
  }

  function deleteBalance(kind, id) {
    const list = state.balance[kind] || [];
    const item = list.find((x) => x.id === id);
    const label = kind === 'liabilities' ? '负债' : '资产';
    confirmDialog('删除' + label, '确定删除「<b>' + esc(item ? item.name : '') + '</b>」吗？删除后无法恢复。', async () => {
      await api('DELETE', '/api/balance/' + kind + '/' + encodeURIComponent(id));
      state.balance[kind] = list.filter((x) => x.id !== id);
      closeModal();
      updateBalanceView();
      toast('已删除');
    });
  }

  /* ---------------- notes ---------------- */
  const MEDIA_URL_RE = /^\/note-media\/[A-Za-z0-9._-]+$/;
  const MEDIA_TOKEN_RE = /!\[[^\]]*\]\((\/note-media\/[A-Za-z0-9._-]+)\)/g;
  const FOLDER_ALL = 'all';
  const FOLDER_NONE = 'none';

  function sortedNotes() {
    return state.data.notes.slice().sort((a, b) => {
      if (!!a.pinned !== !!b.pinned) return a.pinned ? -1 : 1;
      return String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''));
    });
  }
  function currentNote() {
    return state.data.notes.find((n) => n.id === state.notes.currentId) || null;
  }
  function noteFolderId(note) {
    const id = state.folders.map[note.id];
    return (id && state.folders.list.some((f) => f.id === id)) ? id : '';
  }
  function folderName(id) {
    const f = state.folders.list.find((x) => x.id === id);
    return f ? f.name : '';
  }
  function notesPlainText(content) {
    return String(content || '').replace(MEDIA_TOKEN_RE, ' [图片] ');
  }
  function noteStats(content) {
    const raw = String(content || '');
    return {
      chars: raw.replace(MEDIA_TOKEN_RE, '').length,
      images: (raw.match(MEDIA_TOKEN_RE) || []).length
    };
  }
  function countLabel(stats) {
    return stats.chars + ' 字' + (stats.images ? ' · ' + stats.images + ' 张图片' : '');
  }

  /* ----- folders ----- */
  function folderDialog(title, initial, submitText, onSubmit) {
    openModal(
      '<div class="modal-head"><h3>' + esc(title) + '</h3><button class="modal-x" type="button" data-close aria-label="关闭">×</button></div>' +
      '<form id="folderForm" class="modal-body form-grid" novalidate>' +
        '<label class="field span-2"><span>文件夹名称</span><input name="name" value="' + esc(initial || '') + '" placeholder="例如：工作、灵感、购物清单" maxlength="30" autocomplete="off"></label>' +
        '<div class="modal-foot span-2">' +
          '<button type="button" class="btn" data-close>取消</button>' +
          '<button type="submit" class="btn primary">' + esc(submitText || '确定') + '</button>' +
        '</div>' +
      '</form>',
      (modal) => {
        const form = $('#folderForm', modal);
        const input = $('input[name=name]', form);
        if (input) { input.focus(); input.select(); }
        form.addEventListener('submit', async (e) => {
          e.preventDefault();
          const name = String(new FormData(form).get('name') || '').trim();
          if (!name) { toast('请填写文件夹名称'); if (input) input.focus(); return; }
          try { await onSubmit(name); } catch (err) { toast((err && err.message) || '操作失败'); }
        });
      }
    );
  }

  function createFolder() {
    folderDialog('新建文件夹', '', '创建', async (name) => {
      const created = await api('POST', '/api/note-folders', { name });
      state.folders.list.push(created);
      closeModal();
      state.notes.folder = created.id;
      updateFolderNav();
      updateNoteList();
      toast('已创建文件夹「' + created.name + '」');
    });
  }

  function renameFolder(id) {
    const f = state.folders.list.find((x) => x.id === id);
    if (!f) return;
    folderDialog('重命名文件夹', f.name, '保存', async (name) => {
      const updated = await api('PUT', '/api/note-folders/' + encodeURIComponent(id), { name });
      f.name = updated && updated.name ? updated.name : name;
      closeModal();
      updateFolderNav();
      updateNoteList();
      refreshEditorFolderSelect();
      toast('已重命名');
    });
  }

  function deleteFolder(id) {
    const f = state.folders.list.find((x) => x.id === id);
    if (!f) return;
    confirmDialog('删除文件夹', '确定删除文件夹「<b>' + esc(f.name) + '</b>」吗？文件夹里的笔记会移到「未分类」，不会被删除。', async () => {
      await api('DELETE', '/api/note-folders/' + encodeURIComponent(id));
      state.folders.list = state.folders.list.filter((x) => x.id !== id);
      Object.keys(state.folders.map).forEach((k) => { if (state.folders.map[k] === id) delete state.folders.map[k]; });
      if (state.notes.folder === id) state.notes.folder = FOLDER_ALL;
      closeModal();
      updateFolderNav();
      updateNoteList();
      refreshEditorFolderSelect();
      toast('已删除文件夹');
    });
  }

  async function assignNoteFolder(noteId, folderId) {
    await api('PUT', '/api/note-folders/note/' + encodeURIComponent(noteId), { folderId: folderId || '' });
    if (folderId) state.folders.map[noteId] = folderId;
    else delete state.folders.map[noteId];
  }

  function folderRow(id, name, count, active, removable) {
    const icon = id === FOLDER_ALL ? ICON.note : ICON.folderSmall;
    return '<div class="folder-row' + (id === active ? ' active' : '') + '" data-folder="' + esc(id) + '">' +
      '<span class="folder-icon">' + icon + '</span>' +
      '<span class="folder-name">' + esc(name) + '</span>' +
      '<span class="folder-count">' + count + '</span>' +
      (removable
        ? '<button class="folder-act" type="button" data-folder-rename="' + esc(id) + '" title="重命名" aria-label="重命名">' + ICON.edit + '</button>' +
          '<button class="folder-act" type="button" data-folder-del="' + esc(id) + '" title="删除文件夹" aria-label="删除文件夹">' + ICON.trash + '</button>'
        : '') +
    '</div>';
  }

  function updateFolderNav() {
    const nav = $('#folderNav');
    if (!nav) return;
    if (state.notes.folder !== FOLDER_ALL && state.notes.folder !== FOLDER_NONE && !state.folders.list.some((f) => f.id === state.notes.folder)) {
      state.notes.folder = FOLDER_ALL;
    }
    const counts = { all: state.data.notes.length, none: 0 };
    state.folders.list.forEach((f) => { counts[f.id] = 0; });
    state.data.notes.forEach((n) => {
      const fid = noteFolderId(n);
      if (fid) counts[fid] = (counts[fid] || 0) + 1;
      else counts.none += 1;
    });
    let html = folderRow(FOLDER_ALL, '全部笔记', counts.all, state.notes.folder, false) +
               folderRow(FOLDER_NONE, '未分类', counts.none, state.notes.folder, false);
    state.folders.list.forEach((f) => { html += folderRow(f.id, f.name, counts[f.id] || 0, state.notes.folder, true); });
    nav.innerHTML = html + '<button class="folder-add" type="button" data-folder-new>+ 新建文件夹</button>';
  }

  function fillFolderSelect(sel, currentId) {
    if (!sel) return;
    const opts = ['<option value="">未分类</option>'];
    state.folders.list.forEach((f) => {
      opts.push('<option value="' + esc(f.id) + '">' + esc(f.name) + '</option>');
    });
    opts.push('<option value="__new__">＋ 新建文件夹…</option>');
    sel.innerHTML = opts.join('');
    const want = currentId || '';
    sel.value = want;
    if (sel.value !== want) sel.value = '';
  }

  function refreshEditorFolderSelect() {
    const sel = $('#noteFolder');
    const n = currentNote();
    if (sel && n) fillFolderSelect(sel, noteFolderId(n));
  }

  /* ----- editor content <-> markdown-ish text ----- */
  function renderEditorContent(el, text) {
    el.innerHTML = '';
    text = String(text || '');
    const re = /!\[[^\]]*\]\((\/note-media\/[A-Za-z0-9._-]+)\)/g;
    let last = 0;
    let m;
    while ((m = re.exec(text))) {
      if (m.index > last) el.appendChild(document.createTextNode(text.slice(last, m.index)));
      const img = document.createElement('img');
      img.src = m[1];
      img.alt = '图片';
      img.draggable = false;
      el.appendChild(img);
      last = m.index + m[0].length;
    }
    if (last < text.length) el.appendChild(document.createTextNode(text.slice(last)));
  }

  function serializeEditorContent(el) {
    let out = '';
    const walk = (node) => {
      Array.from(node.childNodes).forEach((ch) => {
        if (ch.nodeType === 3) { out += ch.nodeValue; return; }
        if (ch.nodeType !== 1) return;
        const tag = ch.tagName;
        if (tag === 'IMG') {
          const src = ch.getAttribute('src') || '';
          if (MEDIA_URL_RE.test(src)) out += '![](' + src + ')';
          return;
        }
        if (tag === 'BR') { out += '\n'; return; }
        if (tag === 'DIV' || tag === 'P') {
          if (out && out.charAt(out.length - 1) !== '\n') out += '\n';
          walk(ch);
          if (out && out.charAt(out.length - 1) !== '\n') out += '\n';
          return;
        }
        walk(ch);
      });
    };
    walk(el);
    return out;
  }

  function editorRange(contentEl) {
    const sel = window.getSelection();
    if (sel && sel.rangeCount > 0) {
      const r = sel.getRangeAt(0);
      if (contentEl.contains(r.startContainer)) return r;
    }
    return null;
  }

  function editorInsertNode(contentEl, node, savedRange) {
    const sel = window.getSelection();
    let range = null;
    if (savedRange && contentEl.contains(savedRange.startContainer)) {
      sel.removeAllRanges();
      sel.addRange(savedRange);
      range = savedRange;
    } else {
      range = editorRange(contentEl);
    }
    if (!range) {
      range = document.createRange();
      range.selectNodeContents(contentEl);
      range.collapse(false);
    }
    range.deleteContents();
    range.insertNode(node);
    range.setStartAfter(node);
    range.collapse(true);
    sel.removeAllRanges();
    sel.addRange(range);
    try { contentEl.focus(); } catch (e) { /* ignore */ }
  }

  async function uploadNoteImage(file) {
    if (file.size > 20 * 1024 * 1024) throw new Error('图片太大了（最大 20MB）');
    const res = await fetch('/api/note-media', {
      method: 'POST',
      headers: { 'Content-Type': file.type || 'application/octet-stream' },
      body: file
    });
    let payload = null;
    try { payload = await res.json(); } catch (e) { /* ignore */ }
    if (!res.ok || !payload || !payload.url) throw new Error((payload && payload.error) || '图片上传失败');
    return payload;
  }

  /* ----- notes page ----- */
  function renderNotes(app) {
    app.innerHTML =
      '<section class="page-head">' +
        '<div><div class="eyebrow">NOTES</div><h1>我的笔记</h1><p class="sub">随手记下想法、清单和资料，支持粘贴图片、文件夹整理，输入后自动保存。</p></div>' +
      '</section>' +
      '<section class="notes-shell" id="notesShell">' +
        '<aside class="panel notes-side">' +
          '<div class="notes-side-head">' +
            '<div class="search-box">' + ICON.search + '<input id="noteSearch" placeholder="搜索笔记" autocomplete="off"></div>' +
            '<button class="btn primary" type="button" id="addNoteBtn">+ 新建</button>' +
          '</div>' +
          '<div class="folder-nav" id="folderNav"></div>' +
          '<div class="note-list" id="noteList"></div>' +
        '</aside>' +
        '<section class="panel notes-editor" id="noteEditor"></section>' +
      '</section>';

    $('#noteSearch').value = state.notes.q;
    $('#noteSearch').addEventListener('input', (e) => { state.notes.q = e.target.value; updateNoteList(); });
    $('#addNoteBtn').addEventListener('click', createNote);
    $('#noteList').addEventListener('click', (e) => {
      const item = e.target.closest('.note-item');
      if (item) selectNote(item.dataset.id);
    });
    $('#folderNav').addEventListener('click', (e) => {
      const renameBtn = e.target.closest('[data-folder-rename]');
      if (renameBtn) { e.stopPropagation(); renameFolder(renameBtn.dataset.folderRename); return; }
      const delBtn = e.target.closest('[data-folder-del]');
      if (delBtn) { e.stopPropagation(); deleteFolder(delBtn.dataset.folderDel); return; }
      if (e.target.closest('[data-folder-new]')) { createFolder(); return; }
      const row = e.target.closest('[data-folder]');
      if (row) {
        state.notes.folder = row.dataset.folder;
        updateFolderNav();
        updateNoteList();
      }
    });

    const isMobile = window.matchMedia('(max-width: 820px)').matches;
    if (!state.notes.currentId || !currentNote()) {
      const list = sortedNotes();
      state.notes.currentId = (!isMobile && list.length) ? list[0].id : null;
      state.notes.dirty = false;
      state.notes.editing = false;
    }
    const shell = $('#notesShell');
    if (shell) shell.classList.toggle('editing', !!state.notes.editing);
    updateFolderNav();
    updateNoteList();
    renderNoteEditor();
  }

  function updateNoteList() {
    const listEl = $('#noteList');
    if (!listEl) return;
    const q = state.notes.q.trim().toLowerCase();
    const ff = state.notes.folder;
    const list = sortedNotes().filter((n) => {
      const fid = noteFolderId(n);
      if (ff === FOLDER_NONE) { if (fid) return false; }
      else if (ff !== FOLDER_ALL) { if (fid !== ff) return false; }
      if (!q) return true;
      const hay = ((n.title || '') + ' ' + notesPlainText(n.content) + ' ' + (n.tags || []).join(' ')).toLowerCase();
      return hay.indexOf(q) >= 0;
    });
    if (!list.length) {
      let tip = '还没有笔记，点「+ 新建」开始写';
      if (state.data.notes.length) {
        tip = state.notes.folder === FOLDER_ALL ? '没有找到匹配的笔记' : '这个文件夹里还没有笔记';
      }
      listEl.innerHTML = '<div class="empty" style="padding:30px 10px"><p>' + tip + '</p></div>';
      return;
    }
    listEl.innerHTML = list.map((n) => {
      const snippet = notesPlainText(n.content).replace(/\s+/g, ' ').trim() || '（空白笔记）';
      const tags = (n.tags || []).slice(0, 2).map((t) => '<span class="note-item-tag">#' + esc(t) + '</span>').join('');
      const fid = noteFolderId(n);
      const fname = fid ? folderName(fid) : '';
      const folderBadge = fname ? '<span class="note-item-folder">' + ICON.folderSmall + '<span>' + esc(fname) + '</span></span>' : '';
      return '<div class="note-item' + (n.id === state.notes.currentId ? ' active' : '') + '" data-id="' + esc(n.id) + '">' +
        '<div class="note-item-title">' + (n.pinned ? ICON.pinSmall : '') + '<span style="overflow:hidden;text-overflow:ellipsis">' + esc(n.title || '无标题笔记') + '</span></div>' +
        '<div class="note-item-snippet">' + esc(snippet) + '</div>' +
        '<div class="note-item-meta"><span>' + esc(dateShort(n.updatedAt)) + '</span>' + folderBadge + tags + '</div>' +
      '</div>';
    }).join('');
  }

  function renderNoteEditor() {
    const el = $('#noteEditor');
    if (!el) return;
    const n = currentNote();
    if (!n) {
      el.innerHTML = '<div class="empty" style="margin:auto"><div class="empty-icon">' + ICON.note + '</div><h3>选择或新建一条笔记</h3><p>在左侧选择已有笔记，或点「+ 新建」开始记录。</p></div>';
      return;
    }
    const tags = (n.tags || []).join(', ');
    const stats = noteStats(n.content || '');
    el.innerHTML =
      '<div class="editor-head">' +
        '<button class="icon-btn note-back" type="button" id="noteBack" title="返回列表" aria-label="返回列表">' + ICON.back + '</button>' +
        '<input id="noteTitle" class="note-title" placeholder="无标题笔记" value="' + esc(n.title) + '" maxlength="80" autocomplete="off">' +
        '<button class="pin-btn' + (n.pinned ? ' active' : '') + '" type="button" id="notePin" title="' + (n.pinned ? '取消置顶' : '置顶') + '" aria-label="置顶">' + ICON.pin + '</button>' +
      '</div>' +
      '<div class="editor-tags">' +
        '<input id="noteTags" placeholder="添加标签，用逗号分隔，例如：灵感, 清单" value="' + esc(tags) + '" autocomplete="off">' +
        '<select id="noteFolder" title="所属文件夹" aria-label="所属文件夹"></select>' +
      '</div>' +
      '<div id="noteContent" class="note-content" contenteditable="true" spellcheck="false" data-placeholder="在这里写下你的内容… 支持直接粘贴图片"></div>' +
      '<div class="editor-foot">' +
        '<span class="save-state" id="saveState">已保存 ' + esc(timeStr(n.updatedAt)) + '</span>' +
        '<span class="note-count" id="noteCount">' + countLabel(stats) + '</span>' +
        '<span class="spacer"></span>' +
        '<button class="btn danger-ghost" type="button" id="noteDel">删除</button>' +
        '<button class="btn primary" type="button" id="noteSave">保存</button>' +
      '</div>';

    const titleEl = $('#noteTitle');
    const tagsEl = $('#noteTags');
    const contentEl = $('#noteContent');
    const folderSel = $('#noteFolder');

    fillFolderSelect(folderSel, noteFolderId(n));
    renderEditorContent(contentEl, n.content || '');

    const markDirty = () => {
      state.notes.dirty = true;
      const st = $('#saveState');
      if (st) { st.textContent = '未保存…'; st.classList.add('dirty'); }
      const cnt = $('#noteCount');
      if (cnt) cnt.textContent = countLabel(noteStats(serializeEditorContent(contentEl)));
      clearTimeout(state.notes.timer);
      state.notes.timer = setTimeout(() => { saveCurrentNote(); }, 700);
    };
    titleEl.addEventListener('input', markDirty);
    tagsEl.addEventListener('input', markDirty);
    contentEl.addEventListener('input', markDirty);
    const blurSave = () => { if (state.notes.dirty) saveCurrentNote(); };
    titleEl.addEventListener('blur', blurSave);
    tagsEl.addEventListener('blur', blurSave);
    contentEl.addEventListener('blur', blurSave);

    /* 回车插入纯文本换行，避免浏览器生成多余标签 */
    contentEl.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) {
        e.preventDefault();
        editorInsertNode(contentEl, document.createTextNode('\n'), null);
        markDirty();
      }
    });

    /* 粘贴：图片先上传再插入，纯文本按文本插入 */
    contentEl.addEventListener('paste', async (e) => {
      const cd = e.clipboardData;
      if (!cd) return;
      const files = [];
      if (cd.items && cd.items.length) {
        for (let i = 0; i < cd.items.length; i++) {
          const it = cd.items[i];
          if (it.kind === 'file' && /^image\//.test(it.type || '')) {
            const f = it.getAsFile();
            if (f) files.push(f);
          }
        }
      }
      if (!files.length && cd.files && cd.files.length) {
        for (let i = 0; i < cd.files.length; i++) {
          if (/^image\//.test(cd.files[i].type || '')) files.push(cd.files[i]);
        }
      }
      if (!files.length) {
        const text = cd.getData ? cd.getData('text/plain') : '';
        if (text) {
          e.preventDefault();
          editorInsertNode(contentEl, document.createTextNode(text), null);
          markDirty();
        }
        return;
      }
      e.preventDefault();
      let saved = editorRange(contentEl) ? editorRange(contentEl).cloneRange() : null;
      for (let i = 0; i < files.length; i++) {
        try {
          toast('正在上传图片…');
          const up = await uploadNoteImage(files[i]);
          const img = document.createElement('img');
          img.src = up.url;
          img.alt = '图片';
          img.draggable = false;
          editorInsertNode(contentEl, img, saved || null);
          saved = document.createRange();
          saved.setStartAfter(img);
          saved.collapse(true);
          markDirty();
          toast('图片已插入');
        } catch (err) {
          toast((err && err.message) || '图片上传失败');
        }
      }
    });

    folderSel.addEventListener('change', async () => {
      const note = currentNote();
      if (!note) return;
      const val = folderSel.value;
      if (val === '__new__') {
        fillFolderSelect(folderSel, noteFolderId(note));
        folderDialog('新建文件夹', '', '创建并移动', async (name) => {
          const created = await api('POST', '/api/note-folders', { name });
          state.folders.list.push(created);
          try { await assignNoteFolder(note.id, created.id); } catch (err) { /* ignore */ }
          closeModal();
          fillFolderSelect(folderSel, created.id);
          updateFolderNav();
          updateNoteList();
          toast('已放入「' + created.name + '」');
        });
        return;
      }
      try {
        await assignNoteFolder(note.id, val || '');
        updateFolderNav();
        updateNoteList();
        toast(val ? '已移动到「' + folderName(val) + '」' : '已移到未分类');
      } catch (err) {
        toast((err && err.message) || '移动失败');
        fillFolderSelect(folderSel, noteFolderId(note));
      }
    });

    $('#noteSave').addEventListener('click', () => saveCurrentNote(true));
    $('#noteDel').addEventListener('click', () => deleteNote(n.id));
    $('#notePin').addEventListener('click', async () => {
      await flushNoteSave();
      const note = currentNote();
      if (!note) return;
      note.pinned = !note.pinned;
      const btn = $('#notePin');
      if (btn) {
        btn.classList.toggle('active', note.pinned);
        btn.title = note.pinned ? '取消置顶' : '置顶';
      }
      await saveCurrentNote();
      updateNoteList();
    });
    const back = $('#noteBack');
    if (back) back.addEventListener('click', async () => {
      await flushNoteSave();
      state.notes.editing = false;
      const shell = $('#notesShell');
      if (shell) shell.classList.remove('editing');
    });

    el.onkeydown = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        saveCurrentNote(true);
      }
    };
  }

  async function saveCurrentNote(manual) {
    const note = currentNote();
    if (!note) return;
    clearTimeout(state.notes.timer);
    state.notes.timer = null;
    const titleEl = $('#noteTitle');
    const tagsEl = $('#noteTags');
    const contentEl = $('#noteContent');
    if (!titleEl || !contentEl) return;
    const content = serializeEditorContent(contentEl);
    const payload = {
      title: titleEl.value.trim() || '无标题笔记',
      content: content,
      tags: tagsEl.value.split(/[,，]/).map((s) => s.trim()).filter(Boolean),
      pinned: !!note.pinned
    };
    try {
      const updated = await api('PUT', '/api/notes/' + encodeURIComponent(note.id), payload);
      const i = state.data.notes.findIndex((x) => x.id === note.id);
      if (i >= 0) state.data.notes[i] = updated;
      state.notes.dirty = false;
      const st = $('#saveState');
      if (st) { st.textContent = '已保存 ' + timeStr(updated.updatedAt); st.classList.remove('dirty'); }
      updateNoteList();
      if (manual) toast('已保存');
    } catch (err) {
      toast((err && err.message) || '保存失败');
    }
  }

  async function flushNoteSave() {
    if (state.notes.timer) {
      clearTimeout(state.notes.timer);
      state.notes.timer = null;
    }
    if (state.notes.dirty) await saveCurrentNote();
  }

  async function selectNote(id) {
    if (state.notes.currentId === id && state.notes.editing) return;
    await flushNoteSave();
    state.notes.currentId = id;
    state.notes.dirty = false;
    state.notes.editing = true;
    const shell = $('#notesShell');
    if (shell) shell.classList.add('editing');
    updateNoteList();
    renderNoteEditor();
  }

  async function createNote() {
    await flushNoteSave();
    try {
      const created = await api('POST', '/api/notes', { title: '无标题笔记', content: '', tags: [], pinned: false });
      state.data.notes.push(created);
      const ff = state.notes.folder;
      if (ff !== FOLDER_ALL && ff !== FOLDER_NONE && state.folders.list.some((f) => f.id === ff)) {
        try { await assignNoteFolder(created.id, ff); } catch (err) { /* ignore */ }
      }
      state.notes.currentId = created.id;
      state.notes.dirty = false;
      state.notes.editing = true;
      const shell = $('#notesShell');
      if (shell) shell.classList.add('editing');
      updateFolderNav();
      updateNoteList();
      renderNoteEditor();
      const t = $('#noteTitle');
      if (t) { t.focus(); t.select(); }
    } catch (err) {
      toast((err && err.message) || '创建失败');
    }
  }

  async function deleteNote(id) {
    await flushNoteSave();
    const n = state.data.notes.find((x) => x.id === id);
    confirmDialog('删除笔记', '确定删除「<b>' + esc(n ? n.title : '') + '</b>」吗？删除后无法恢复。', async () => {
      clearTimeout(state.notes.timer);
      state.notes.timer = null;
      state.notes.dirty = false;
      await api('DELETE', '/api/notes/' + encodeURIComponent(id));
      state.data.notes = state.data.notes.filter((x) => x.id !== id);
      delete state.folders.map[id];
      if (state.notes.currentId === id) {
        const list = sortedNotes();
        state.notes.currentId = list.length ? list[0].id : null;
      }
      closeModal();
      if (window.matchMedia('(max-width: 820px)').matches) {
        state.notes.editing = false;
        const shell = $('#notesShell');
        if (shell) shell.classList.remove('editing');
      }
      updateFolderNav();
      updateNoteList();
      renderNoteEditor();
      toast('已删除');
    });
  }

  /* ---------------- boot ---------------- */
  async function boot() {
    try {
      const data = await api('GET', '/api/data');
      state.data = {
        items: data.items || [],
        txns: data.txns || [],
        notes: data.notes || []
      };
      try {
        const fdata = await api('GET', '/api/note-folders');
        state.folders = {
          list: (fdata && Array.isArray(fdata.folders)) ? fdata.folders : [],
          map: (fdata && fdata.noteFolders && typeof fdata.noteFolders === 'object') ? fdata.noteFolders : {}
        };
      } catch (e) {
        state.folders = { list: [], map: {} };
      }
      try {
        const bdata = await api('GET', '/api/balance');
        state.balance = {
          assets: (bdata && Array.isArray(bdata.assets)) ? bdata.assets : [],
          liabilities: (bdata && Array.isArray(bdata.liabilities)) ? bdata.liabilities : []
        };
      } catch (e) {
        state.balance = { assets: [], liabilities: [] };
      }
    } catch (err) {
      $('#app').innerHTML = '<div class="panel empty"><div class="empty-icon">' + ICON.box + '</div><h3>加载失败</h3><p>' + esc((err && err.message) || '请确认服务已启动后刷新重试') + '</p></div>';
      return;
    }
    state.route = normalizePath(location.pathname);
    if (location.pathname !== state.route) history.replaceState(null, '', state.route);
    render();
  }

  boot();
})();
