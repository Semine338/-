/* ============================================================
 * 多多记账 - app.js
 * 一个纯前端 PWA 记账应用，数据存储在 IndexedDB
 * ============================================================ */

// ===== 分类配置 =====
const CATEGORIES = {
  expense: [
    { name: "餐饮", icon: "🍜", color: "#FF6B6B", bg: "#FFF0F0" },
    { name: "交通", icon: "🚗", color: "#4ECDC4", bg: "#E8FAF8" },
    { name: "购物", icon: "🛍️", color: "#45B7D1", bg: "#E8F5FA" },
    { name: "居住", icon: "🏠", color: "#96CEB4", bg: "#EFF7F2" },
    { name: "娱乐", icon: "🎮", color: "#FFEAA7", bg: "#FFFDF0" },
    { name: "医疗", icon: "💊", color: "#DDA0DD", bg: "#F8F0F8" },
    { name: "教育", icon: "📚", color: "#98D8C8", bg: "#EFF8F5" },
    { name: "通讯", icon: "📱", color: "#F7DC6F", bg: "#FFF9E8" },
    { name: "社交", icon: "🍻", color: "#BB8FCE", bg: "#F5EFF8" },
    { name: "其他", icon: "📝", color: "#A0A0A0", bg: "#F0F0F0" }
  ],
  income: [
    { name: "工资", icon: "💰", color: "#2ECC71", bg: "#E8F8F0" },
    { name: "奖金", icon: "🎁", color: "#F39C12", bg: "#FFF5E8" },
    { name: "投资", icon: "📈", color: "#3498DB", bg: "#E8F2FA" },
    { name: "兼职", icon: "💼", color: "#9B59B6", bg: "#F4EFF8" },
    { name: "礼金", icon: "🧧", color: "#E74C3C", bg: "#FDECEC" },
    { name: "退款", icon: "💸", color: "#1ABC9C", bg: "#E8F8F6" },
    { name: "其他", icon: "📝", color: "#A0A0A0", bg: "#F0F0F0" }
  ]
};

// 快速查找分类信息
const CAT_MAP = {};
[...CATEGORIES.expense, ...CATEGORIES.income].forEach(c => {
  CAT_MAP[c.name] = c;
});

// ===== 数据层 (localStorage) =====
const TX_KEY = "duoduo-ledger:transactions";
const BUDGET_KEY = "duoduo-ledger:budgets";

const db = {
  _read(key) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : null;
    } catch (e) {
      console.error("读取失败:", e);
      return null;
    }
  },

  _write(key, data) {
    try {
      localStorage.setItem(key, JSON.stringify(data));
      return true;
    } catch (e) {
      console.error("写入失败:", e);
      return false;
    }
  },

  // 同步接口，但保留 async 以兼容旧调用
  async addTx(tx) {
    const txs = this._read(TX_KEY) || [];
    const maxId = txs.reduce((max, t) => Math.max(max, t.id || 0), 0);
    tx.id = maxId + 1;
    txs.push(tx);
    this._write(TX_KEY, txs);
    return tx.id;
  },

  async updateTx(tx) {
    const txs = this._read(TX_KEY) || [];
    const idx = txs.findIndex(t => t.id === tx.id);
    if (idx >= 0) {
      txs[idx] = tx;
      this._write(TX_KEY, txs);
    }
  },

  async deleteTx(id) {
    const txs = this._read(TX_KEY) || [];
    const filtered = txs.filter(t => t.id !== id);
    this._write(TX_KEY, filtered);
  },

  async getAllTx() {
    return this._read(TX_KEY) || [];
  },

  async getTxByDateRange(start, end) {
    const all = await this.getAllTx();
    return all.filter(tx => tx.date >= start && tx.date <= end);
  },

  async saveBudget(budget) {
    const budgets = this._read(BUDGET_KEY) || {};
    budgets[budget.month] = budget;
    this._write(BUDGET_KEY, budgets);
  },

  async getBudget(month) {
    const budgets = this._read(BUDGET_KEY) || {};
    return budgets[month] || null;
  },

  async clearAll() {
    this._write(TX_KEY, []);
    this._write(BUDGET_KEY, {});
  },

  // 兼容旧调用
  async open() { return true; }
};

// ===== 全局状态 =====
const state = {
  currentView: "home",
  homeMonthOffset: 0,      // 0 = 本月, -1 = 上月...
  reportPeriod: "week",
  reportOffset: 0,          // 0 = 当前周期
  editingTxId: null,
  // 记账页面状态
  addType: "expense",
  addAmount: "0",
  addCategory: null,
  // 图表实例
  pieChart: null,
  barChart: null
};

// ===== 路由 =====
function switchView(name) {
  document.querySelectorAll(".view").forEach(v => v.style.display = "none");
  document.querySelectorAll(".nav-item").forEach(n => n.classList.remove("active"));

  const view = document.getElementById(`view-${name}`);
  if (view) view.style.display = "flex";

  // 底部导航高亮
  const navBtn = document.querySelector(`.nav-item[data-view="${name}"]`);
  if (navBtn) navBtn.classList.add("active");

  state.currentView = name;

  // 渲染对应页面
  if (name === "home") renderHome();
  if (name === "reports") renderReports();
  if (name === "budget") renderBudget();

  // 滚动到顶部
  view?.querySelector(".view-body")?.scrollTo(0, 0);
}

// ===== 工具函数 =====
function formatMoney(n) {
  return "¥" + (Math.round(n * 100) / 100).toLocaleString("zh-CN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });
}

function formatMoneyShort(n) {
  if (n >= 10000) return "¥" + (n / 10000).toFixed(1) + "万";
  return "¥" + Math.round(n).toLocaleString("zh-CN");
}

function formatDate(d) {
  const dt = new Date(d);
  return `${dt.getMonth() + 1}月${dt.getDate()}日`;
}

function todayStr() {
  return toLocalDateStr(new Date());
}

// 本地日期字符串 (YYYY-MM-DD)，避免 toISOString 的 UTC 时区偏移问题
function toLocalDateStr(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function getMonthLabel(offset = 0) {
  const d = new Date();
  d.setMonth(d.getMonth() + offset);
  return `${d.getFullYear()}年${d.getMonth() + 1}月`;
}

function getMonthRange(offset = 0) {
  const d = new Date();
  d.setMonth(d.getMonth() + offset);
  const year = d.getFullYear();
  const month = d.getMonth();
  const start = new Date(year, month, 1);
  const end = new Date(year, month + 1, 0, 23, 59, 59);
  return {
    start: toLocalDateStr(start),
    end: toLocalDateStr(end),
    label: `${year}年${month + 1}月`,
    year, month
  };
}

function showToast(msg) {
  const t = document.getElementById("toast");
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(t._timer);
  t._timer = setTimeout(() => t.classList.remove("show"), 2200);
}

function showConfirm(message, onConfirm) {
  const modal = document.getElementById("confirm-modal");
  document.getElementById("confirm-message").textContent = message;
  modal.style.display = "flex";

  const ok = document.getElementById("confirm-ok");
  const cancel = document.getElementById("confirm-cancel");

  const cleanup = () => {
    modal.style.display = "none";
    ok.onclick = null;
    cancel.onclick = null;
  };
  ok.onclick = () => { cleanup(); onConfirm(); };
  cancel.onclick = cleanup;
}

// ===== 首页 =====
async function renderHome() {
  const range = getMonthRange(state.homeMonthOffset);

  // 月份标签 + 导航
  const navBtn = document.getElementById("month-nav-btn");
  navBtn.innerHTML = `
    <button class="icon-btn" onclick="state.homeMonthOffset--; renderHome()">‹</button>
    <span class="month-label">${range.label}</span>
    <button class="icon-btn" onclick="state.homeMonthOffset++; renderHome()" ${state.homeMonthOffset >= 0 ? 'style="opacity:0.3;pointer-events:none"' : ''}>›</button>
  `;

  // 获取本月交易
  const txs = await db.getTxByDateRange(range.start, range.end);

  let income = 0, expense = 0;
  txs.forEach(tx => {
    if (tx.type === "income") income += tx.amount;
    else expense += tx.amount;
  });

  document.getElementById("month-income").textContent = formatMoney(income);
  document.getElementById("month-expense").textContent = formatMoney(expense);
  document.getElementById("month-balance").textContent = formatMoney(income - expense);

  // 预算进度条
  const budget = await db.getBudget(`${range.year}-${String(range.month + 1).padStart(2, "0")}`);
  const budgetBar = document.getElementById("home-budget-bar");
  if (budget && budget.total > 0) {
    budgetBar.style.display = "block";
    const pct = budget.total > 0 ? Math.min(100, (expense / budget.total) * 100) : 0;
    document.getElementById("budget-amount").textContent = budget.total.toLocaleString("zh-CN");
    document.getElementById("budget-spent").textContent = Math.round(expense).toLocaleString("zh-CN");
    document.getElementById("budget-percent").textContent = pct.toFixed(0) + "%";
    const fill = document.getElementById("budget-progress-fill");
    fill.style.width = pct + "%";
    fill.className = "progress-fill";
    if (pct >= 100) fill.classList.add("danger");
    else if (pct >= 80) fill.classList.add("warning");
  } else {
    budgetBar.style.display = "none";
  }

  // 最近交易
  const recentList = document.getElementById("recent-transactions");
  const recent = txs.sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id).slice(0, 20);

  if (recent.length === 0) {
    recentList.innerHTML = `
      <div class="empty-state">
        <div class="empty-icon">📝</div>
        <p>${state.homeMonthOffset === 0 ? "还没有记录，点击 + 开始记一笔" : "该月暂无记录"}</p>
      </div>`;
  } else {
    recentList.innerHTML = recent.map(tx => {
      const cat = CAT_MAP[tx.category] || { icon: "📝", color: "#A0A0A0", bg: "#F0F0F0" };
      return `
        <div class="tx-item" onclick="editTransaction(${tx.id})">
          <div class="tx-icon" style="background:${cat.bg}">${cat.icon}</div>
          <div class="tx-info">
            <div class="tx-category">${tx.category}</div>
            ${tx.note ? `<div class="tx-note">${escapeHtml(tx.note)}</div>` : ""}
            <div class="tx-date">${formatDate(tx.date)}</div>
          </div>
          <div class="tx-amount ${tx.type}">${tx.type === "income" ? "+" : "-"}${formatMoney(tx.amount).slice(1)}</div>
        </div>`;
    }).join("");
  }
}

// ===== 记一笔 =====
function setupAddView(editTx = null) {
  if (editTx) {
    state.editingTxId = editTx.id;
    state.addType = editTx.type;
    state.addAmount = String(editTx.amount);
    state.addCategory = editTx.category;
    document.getElementById("add-title").textContent = "编辑";
    document.getElementById("tx-date").value = editTx.date;
    document.getElementById("tx-note").value = editTx.note || "";

    // 添加删除按钮
    let delBtn = document.getElementById("del-tx-btn");
    if (!delBtn) {
      delBtn = document.createElement("button");
      delBtn.id = "del-tx-btn";
      delBtn.className = "save-btn";
      delBtn.style.cssText = "background:#EF4444;box-shadow:0 4px 12px rgba(239,68,68,0.3);margin-top:8px";
      delBtn.textContent = "删除";
      delBtn.onclick = () => deleteTransaction(state.editingTxId);
      document.getElementById("save-tx-btn").after(delBtn);
    }
  } else {
    state.editingTxId = null;
    state.addType = "expense";
    state.addAmount = "0";
    state.addCategory = null;
    document.getElementById("add-title").textContent = "记一笔";
    document.getElementById("tx-date").value = todayStr();
    document.getElementById("tx-note").value = "";
    document.getElementById("del-tx-btn")?.remove();
  }

  // 类型切换
  document.querySelectorAll(".type-btn").forEach(btn => {
    btn.classList.toggle("active", btn.dataset.type === state.addType);
  });

  // 渲染分类
  renderCategoryGrid();

  // 金额显示
  updateAmountDisplay();
}

function renderCategoryGrid() {
  const grid = document.getElementById("category-grid");
  const cats = CATEGORIES[state.addType];
  grid.innerHTML = cats.map(c => `
    <div class="cat-item ${state.addCategory === c.name ? "active" : ""}" data-cat="${c.name}" onclick="selectCategory('${c.name}')">
      <div class="cat-icon-bg" style="background:${c.bg}">${c.icon}</div>
      <div class="cat-name">${c.name}</div>
    </div>
  `).join("");
}

function selectCategory(name) {
  state.addCategory = name;
  document.querySelectorAll(".cat-item").forEach(el => {
    el.classList.toggle("active", el.dataset.cat === name);
  });
}

function updateAmountDisplay() {
  let display = state.addAmount;
  // 确保显示合理
  if (display === "" || display === "0") display = "0";
  document.getElementById("amount-display").textContent = display;
}

function handleNumPad(key) {
  let amt = state.addAmount;

  if (key === "del") {
    amt = amt.slice(0, -1);
    if (amt === "" || amt === "0.") amt = "0";
  } else if (key === ".") {
    if (!amt.includes(".")) {
      amt = amt === "0" ? "0." : amt + ".";
    }
  } else {
    // 数字
    if (amt === "0") {
      amt = key;
    } else {
      // 限制小数位数为2
      if (amt.includes(".")) {
        const decimals = amt.split(".")[1];
        if (decimals.length >= 2) return;
      }
      // 限制总长度
      if (amt.replace(".", "").length >= 10) return;
      amt += key;
    }
  }

  state.addAmount = amt;
  updateAmountDisplay();
}

async function saveTransaction() {
  const amount = parseFloat(state.addAmount);
  if (!amount || amount <= 0) {
    showToast("请输入有效金额");
    return;
  }
  if (!state.addCategory) {
    showToast("请选择分类");
    return;
  }

  const date = document.getElementById("tx-date").value || todayStr();
  const note = document.getElementById("tx-note").value.trim();

  const tx = {
    type: state.addType,
    amount: Math.round(amount * 100) / 100,
    category: state.addCategory,
    date,
    note,
    createdAt: Date.now()
  };

  if (state.editingTxId) {
    tx.id = state.editingTxId;
    tx.createdAt = (await db.getAllTx()).find(t => t.id === state.editingTxId)?.createdAt || Date.now();
    await db.updateTx(tx);
    showToast("已更新");
  } else {
    await db.addTx(tx);
    showToast("已保存");
  }

  switchView("home");
}

async function editTransaction(id) {
  const all = await db.getAllTx();
  const tx = all.find(t => t.id === id);
  if (!tx) return;
  switchView("add");
  setupAddView(tx);
}

async function deleteTransaction(id) {
  showConfirm("确定删除这笔记录？", async () => {
    await db.deleteTx(id);
    showToast("已删除");
    switchView("home");
  });
}

// ===== 报表 =====
function getPeriodRange(period, offset) {
  const now = new Date();
  let start, end, label;

  if (period === "week") {
    // 从周一开始
    const d = new Date(now);
    d.setDate(d.getDate() + offset * 7);
    const day = d.getDay() || 7;
    d.setDate(d.getDate() - day + 1);
    d.setHours(0, 0, 0, 0);
    start = new Date(d);
    end = new Date(d);
    end.setDate(end.getDate() + 6);
    end.setHours(23, 59, 59, 999);
    label = `${start.getMonth() + 1}月${start.getDate()}日 - ${end.getMonth() + 1}月${end.getDate()}日`;
  } else if (period === "month") {
    const d = new Date(now.getFullYear(), now.getMonth() + offset, 1);
    start = new Date(d);
    end = new Date(d.getFullYear(), d.getMonth() + 1, 0, 23, 59, 59);
    label = `${d.getFullYear()}年${d.getMonth() + 1}月`;
  } else if (period === "quarter") {
    const q = Math.floor(now.getMonth() / 3) + offset;
    const year = now.getFullYear() + Math.floor(q / 4);
    const qIdx = ((q % 4) + 4) % 4;
    start = new Date(year, qIdx * 3, 1);
    end = new Date(year, qIdx * 3 + 3, 0, 23, 59, 59);
    label = `${year}年 Q${qIdx + 1}`;
  } else {
    // year
    const y = now.getFullYear() + offset;
    start = new Date(y, 0, 1);
    end = new Date(y, 11, 31, 23, 59, 59);
    label = `${y}年`;
  }

  return {
    start: toLocalDateStr(start),
    end: toLocalDateStr(end),
    label,
    startDate: start,
    endDate: end
  };
}

async function renderReports() {
  const range = getPeriodRange(state.reportPeriod, state.reportOffset);
  document.getElementById("period-label").textContent = range.label;

  const txs = await db.getTxByDateRange(range.start, range.end);

  let income = 0, expense = 0;
  txs.forEach(tx => {
    if (tx.type === "income") income += tx.amount;
    else expense += tx.amount;
  });

  document.getElementById("report-income").textContent = formatMoneyShort(income);
  document.getElementById("report-expense").textContent = formatMoneyShort(expense);
  document.getElementById("report-balance").textContent = formatMoneyShort(income - expense);

  // 按分类汇总支出
  const expenseByCat = {};
  txs.filter(t => t.type === "expense").forEach(t => {
    expenseByCat[t.category] = (expenseByCat[t.category] || 0) + t.amount;
  });

  // 饼图
  if (typeof Chart !== "undefined") {
    renderPieChart(expenseByCat);
    renderBarChart(txs, range);
  } else {
    document.getElementById("pie-chart").parentElement.innerHTML = '<div class="empty-state"><div class="empty-icon">📊</div><p>图表库加载中...</p></div>';
    document.getElementById("bar-chart").parentElement.innerHTML = '<div class="empty-state"><div class="empty-icon">📊</div><p>图表库加载中...</p></div>';
  }

  // 分类明细
  renderCategoryBreakdown(expenseByCat, expense);
}

function renderPieChart(expenseByCat) {
  const ctx = document.getElementById("pie-chart").getContext("2d");
  if (state.pieChart) state.pieChart.destroy();

  const entries = Object.entries(expenseByCat).sort((a, b) => b[1] - a[1]);

  if (entries.length === 0) {
    ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
    ctx.font = "14px sans-serif";
    ctx.fillStyle = "#9CA3AF";
    ctx.textAlign = "center";
    ctx.fillText("暂无支出数据", ctx.canvas.width / 2, ctx.canvas.height / 2);
    return;
  }

  state.pieChart = new Chart(ctx, {
    type: "doughnut",
    data: {
      labels: entries.map(e => e[0]),
      datasets: [{
        data: entries.map(e => Math.round(e[1] * 100) / 100),
        backgroundColor: entries.map(e => (CAT_MAP[e[0]] || {}).color || "#A0A0A0"),
        borderWidth: 2,
        borderColor: "#fff"
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: {
          position: "right",
          labels: { font: { size: 11 }, padding: 8, boxWidth: 12 }
        },
        tooltip: {
          callbacks: {
            label: (ctx) => `${ctx.label}: ${formatMoney(ctx.parsed)}`
          }
        }
      }
    }
  });
}

function renderBarChart(txs, range) {
  const ctx = document.getElementById("bar-chart").getContext("2d");
  if (state.barChart) state.barChart.destroy();

  const period = state.reportPeriod;
  let labels = [], expenseData = [], incomeData = [];

  if (period === "week") {
    // 按天
    for (let i = 0; i < 7; i++) {
      const d = new Date(range.startDate);
      d.setDate(d.getDate() + i);
      const ds = toLocalDateStr(d);
      const dayTx = txs.filter(t => t.date === ds);
      labels.push(["周一","周二","周三","周四","周五","周六","周日"][i]);
      expenseData.push(dayTx.filter(t => t.type === "expense").reduce((s, t) => s + t.amount, 0));
      incomeData.push(dayTx.filter(t => t.type === "income").reduce((s, t) => s + t.amount, 0));
    }
  } else if (period === "month") {
    // 按天
    const days = range.endDate.getDate();
    for (let i = 1; i <= days; i++) {
      const d = new Date(range.startDate.getFullYear(), range.startDate.getMonth(), i);
      const ds = toLocalDateStr(d);
      const dayTx = txs.filter(t => t.date === ds);
      labels.push(String(i));
      expenseData.push(Math.round(dayTx.filter(t => t.type === "expense").reduce((s, t) => s + t.amount, 0)));
      incomeData.push(Math.round(dayTx.filter(t => t.type === "income").reduce((s, t) => s + t.amount, 0)));
    }
  } else if (period === "quarter") {
    // 按月
    for (let i = 0; i < 3; i++) {
      const d = new Date(range.startDate);
      d.setMonth(d.getMonth() + i);
      const ms = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
      const monthTx = txs.filter(t => t.date.startsWith(ms));
      labels.push(`${d.getMonth() + 1}月`);
      expenseData.push(Math.round(monthTx.filter(t => t.type === "expense").reduce((s, t) => s + t.amount, 0)));
      incomeData.push(Math.round(monthTx.filter(t => t.type === "income").reduce((s, t) => s + t.amount, 0)));
    }
  } else {
    // 按月
    for (let i = 0; i < 12; i++) {
      const ms = `${range.startDate.getFullYear()}-${String(i + 1).padStart(2, "0")}`;
      const monthTx = txs.filter(t => t.date.startsWith(ms));
      labels.push(`${i + 1}月`);
      expenseData.push(Math.round(monthTx.filter(t => t.type === "expense").reduce((s, t) => s + t.amount, 0)));
      incomeData.push(Math.round(monthTx.filter(t => t.type === "income").reduce((s, t) => s + t.amount, 0)));
    }
  }

  state.barChart = new Chart(ctx, {
    type: "bar",
    data: {
      labels,
      datasets: [
        {
          label: "支出",
          data: expenseData,
          backgroundColor: "#EF4444",
          borderRadius: 4,
          barPercentage: 0.7
        },
        {
          label: "收入",
          data: incomeData,
          backgroundColor: "#10B981",
          borderRadius: 4,
          barPercentage: 0.7
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { labels: { font: { size: 11 }, boxWidth: 12 } },
        tooltip: {
          callbacks: {
            label: (ctx) => `${ctx.dataset.label}: ${formatMoney(ctx.parsed.y)}`
          }
        }
      },
      scales: {
        x: {
          ticks: {
            font: { size: 10 },
            maxRotation: 0,
            autoSkip: true,
            maxTicksLimit: period === "month" ? 10 : 12
          },
          grid: { display: false }
        },
        y: {
          ticks: {
            font: { size: 10 },
            callback: (v) => v >= 1000 ? (v / 1000) + "k" : v
          },
          grid: { color: "#F0F0F0" }
        }
      }
    }
  });
}

function renderCategoryBreakdown(expenseByCat, totalExpense) {
  const container = document.getElementById("category-breakdown");
  const entries = Object.entries(expenseByCat).sort((a, b) => b[1] - a[1]);

  if (entries.length === 0) {
    container.innerHTML = `<div class="empty-state"><div class="empty-icon">📊</div><p>该周期暂无支出数据</p></div>`;
    return;
  }

  container.innerHTML = entries.map(([name, amount]) => {
    const cat = CAT_MAP[name] || { icon: "📝", color: "#A0A0A0" };
    const pct = totalExpense > 0 ? (amount / totalExpense * 100) : 0;
    return `
      <div class="breakdown-item">
        <div class="bd-icon">${cat.icon}</div>
        <div class="bd-info">
          <div class="bd-name">${name}</div>
          <div class="bd-bar"><div class="bd-bar-fill" style="width:${pct}%;background:${cat.color}"></div></div>
        </div>
        <div>
          <div class="bd-amount">${formatMoney(amount)}</div>
          <div class="bd-percent" style="text-align:right">${pct.toFixed(1)}%</div>
        </div>
      </div>`;
  }).join("");
}

// ===== 预算 =====
async function renderBudget() {
  const range = getMonthRange(0);
  document.getElementById("budget-month-label").textContent = range.label + " 预算";

  const budget = await db.getBudget(`${range.year}-${String(range.month + 1).padStart(2, "0")}`);
  const txs = await db.getTxByDateRange(range.start, range.end);

  // 总预算
  const totalBudget = budget?.total || 0;
  let totalSpent = txs.filter(t => t.type === "expense").reduce((s, t) => s + t.amount, 0);

  document.getElementById("budget-total-amount").textContent = totalBudget > 0 ? totalBudget.toLocaleString("zh-CN") : "0";
  document.getElementById("budget-total-spent").textContent = Math.round(totalSpent).toLocaleString("zh-CN");

  const totalBar = document.getElementById("budget-total-bar");
  const totalStatus = document.getElementById("budget-total-status");

  if (totalBudget > 0) {
    const pct = Math.min(100, (totalSpent / totalBudget) * 100);
    totalBar.style.width = pct + "%";
    totalBar.className = "progress-fill";
    if (pct >= 100) {
      totalBar.classList.add("danger");
      totalStatus.textContent = `已超支 ${formatMoney(totalSpent - totalBudget)}`;
      totalStatus.className = "budget-status over";
    } else if (pct >= 80) {
      totalBar.classList.add("warning");
      totalStatus.textContent = `剩余 ${formatMoney(totalBudget - totalSpent)}，注意控制`;
      totalStatus.className = "budget-status warning";
    } else {
      totalStatus.textContent = `剩余 ${formatMoney(totalBudget - totalSpent)}`;
      totalStatus.className = "budget-status";
    }
  } else {
    totalBar.style.width = "0%";
    totalStatus.textContent = '点击"设置"添加月度预算';
    totalStatus.className = "budget-status";
  }

  // 分类预算
  const catBudgets = budget?.categories || {};
  const catSpent = {};
  txs.filter(t => t.type === "expense").forEach(t => {
    catSpent[t.category] = (catSpent[t.category] || 0) + t.amount;
  });

  const list = document.getElementById("category-budget-list");
  const catEntries = Object.entries(catBudgets).filter(([_, v]) => v > 0);

  if (catEntries.length === 0) {
    list.innerHTML = `<div class="empty-state"><div class="empty-icon">💰</div><p>点击"设置"添加分类预算</p></div>`;
  } else {
    list.innerHTML = catEntries.map(([name, budgetAmt]) => {
      const cat = CAT_MAP[name] || { icon: "📝", color: "#A0A0A0", bg: "#F0F0F0" };
      const spent = catSpent[name] || 0;
      const pct = budgetAmt > 0 ? Math.min(100, (spent / budgetAmt) * 100) : 0;
      let barClass = "";
      if (pct >= 100) barClass = "danger";
      else if (pct >= 80) barClass = "warning";
      return `
        <div class="cat-budget-item">
          <div class="cat-budget-top">
            <span class="cb-icon">${cat.icon}</span>
            <span class="cb-name">${name}</span>
            <span class="cb-amount" style="color:${pct >= 100 ? 'var(--expense)' : 'var(--text)'}">${formatMoney(spent)} / ${formatMoney(budgetAmt)}</span>
          </div>
          <div class="progress-track">
            <div class="progress-fill ${barClass}" style="width:${pct}%;background:${pct >= 100 ? '' : cat.color}"></div>
          </div>
        </div>`;
    }).join("");
  }
}

function openBudgetModal(type) {
  const modal = document.getElementById("budget-modal");
  const body = document.getElementById("budget-modal-body");
  const title = document.getElementById("budget-modal-title");
  const range = getMonthRange(0);

  db.getBudget(`${range.year}-${String(range.month + 1).padStart(2, "0")}`).then(budget => {
    if (type === "total") {
      title.textContent = "设置月度总预算";
      const current = budget?.total || "";
      body.innerHTML = `
        <div class="budget-input-row">
          <span class="bir-icon">💰</span>
          <span class="bir-name">总预算</span>
          <input type="number" id="modal-total-input" value="${current}" placeholder="0" step="100" min="0">
          <span class="bir-unit">元</span>
        </div>`;
    } else {
      title.textContent = "设置分类预算";
      const cats = CATEGORIES.expense;
      const currentCats = budget?.categories || {};
      body.innerHTML = cats.map(c => `
        <div class="budget-input-row">
          <span class="bir-icon">${c.icon}</span>
          <span class="bir-name">${c.name}</span>
          <input type="number" data-cat="${c.name}" value="${currentCats[c.name] || ""}" placeholder="0" step="50" min="0">
          <span class="bir-unit">元</span>
        </div>`).join("");
    }

    modal.style.display = "flex";

    // 保存按钮
    document.getElementById("budget-modal-save").onclick = () => saveBudgetModal(type, budget, range);
  });
}

async function saveBudgetModal(type, existingBudget, range) {
  const monthKey = `${range.year}-${String(range.month + 1).padStart(2, "0")}`;
  const budget = existingBudget || { month: monthKey, total: 0, categories: {} };

  if (type === "total") {
    const val = parseFloat(document.getElementById("modal-total-input").value) || 0;
    budget.total = val;
  } else {
    const inputs = document.querySelectorAll("#budget-modal-body input[data-cat]");
    budget.categories = {};
    inputs.forEach(inp => {
      const v = parseFloat(inp.value) || 0;
      if (v > 0) budget.categories[inp.dataset.cat] = v;
    });
  }

  await db.saveBudget(budget);
  closeBudgetModal();
  showToast("预算已保存");
  renderBudget();
}

function closeBudgetModal() {
  document.getElementById("budget-modal").style.display = "none";
}

// ===== 设置 =====
async function exportJSON() {
  const txs = await db.getAllTx();
  if (txs.length === 0) { showToast("暂无数据可导出"); return; }

  // 也导出预算
  const budgetsObj = db._read(BUDGET_KEY) || {};
  const budgets = Object.values(budgetsObj);

  const data = { exportDate: new Date().toISOString(), transactions: txs, budgets };
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  downloadBlob(blob, `多多记账_${todayStr()}.json`);
  showToast("已导出 JSON");
}

async function exportCSV() {
  const txs = await db.getAllTx();
  if (txs.length === 0) { showToast("暂无数据可导出"); return; }

  const header = "日期,类型,分类,金额,备注\n";
  const rows = txs.sort((a, b) => a.date.localeCompare(b.date)).map(t =>
    `${t.date},${t.type === "income" ? "收入" : "支出"},${t.category},${t.amount},"${(t.note || "").replace(/"/g, '""')}"`
  ).join("\n");

  const blob = new Blob(["\uFEFF" + header + rows], { type: "text/csv;charset=utf-8" });
  downloadBlob(blob, `多多记账_${todayStr()}.csv`);
  showToast("已导出 CSV");
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function importJSON(file) {
  try {
    const text = await file.text();
    const data = JSON.parse(text);

    if (!data.transactions || !Array.isArray(data.transactions)) {
      showToast("文件格式不正确");
      return;
    }

    let count = 0;
    for (const tx of data.transactions) {
      if (tx.type && tx.amount && tx.category && tx.date) {
        const { id, ...cleanTx } = tx;
        await db.addTx(cleanTx);
        count++;
      }
    }

    // 导入预算
    if (data.budgets && Array.isArray(data.budgets)) {
      for (const b of data.budgets) {
        if (b.month) await db.saveBudget(b);
      }
    }

    showToast(`已导入 ${count} 条记录`);
    if (state.currentView === "home") renderHome();
  } catch (e) {
    showToast("导入失败：" + e.message);
  }
}

async function seedDemoData() {
  const now = new Date();
  const demos = [];
  const expCats = CATEGORIES.expense;
  const incCats = CATEGORIES.income;

  // 本月前 20 天随机生成
  for (let i = 0; i < 20; i++) {
    const d = new Date(now);
    d.setDate(d.getDate() - i);
    const ds = toLocalDateStr(d);

    // 每天 1-3 笔支出
    const numExp = Math.floor(Math.random() * 3) + 1;
    for (let j = 0; j < numExp; j++) {
      const cat = expCats[Math.floor(Math.random() * (expCats.length - 1))];
      demos.push({
        type: "expense",
        amount: Math.round((Math.random() * 80 + 10) * 100) / 100,
        category: cat.name,
        date: ds,
        note: "",
        createdAt: Date.now() - i * 86400000
      });
    }
  }

  // 月初工资
  demos.push({
    type: "income",
    amount: 12000,
    category: "工资",
    date: toLocalDateStr(new Date(now.getFullYear(), now.getMonth(), 1)),
    note: "月工资",
    createdAt: Date.now()
  });

  // 随机其他收入
  demos.push({
    type: "income",
    amount: 500,
    category: "兼职",
    date: toLocalDateStr(new Date(now.getFullYear(), now.getMonth(), 10)),
    note: "",
    createdAt: Date.now()
  });

  for (const tx of demos) {
    await db.addTx(tx);
  }

  // 设置示例预算
  const range = getMonthRange(0);
  await db.saveBudget({
    month: `${range.year}-${String(range.month + 1).padStart(2, "0")}`,
    total: 5000,
    categories: { "餐饮": 2000, "交通": 500, "购物": 1000, "娱乐": 500 }
  });

  showToast(`已生成 ${demos.length} 条示例数据`);
  renderHome();
}

async function clearAllData() {
  showConfirm("确定清除所有数据？此操作不可恢复！", async () => {
    await db.clearAll();
    showToast("已清除所有数据");
    renderHome();
  });
}

function escapeHtml(str) {
  const div = document.createElement("div");
  div.textContent = str;
  return div.innerHTML;
}

// ===== 初始化 =====
async function init() {
  // 数据层（localStorage 同步完成，无需 await）
  await db.open();

  // 底部导航
  document.querySelectorAll(".nav-item[data-view]").forEach(btn => {
    btn.addEventListener("click", () => switchView(btn.dataset.view));
  });

  // FAB 添加
  const fab = document.getElementById("fab-add");
  if (fab) {
    fab.addEventListener("click", () => {
      switchView("add");
      setupAddView();
    });
  }

  // 类型切换
  document.querySelectorAll(".type-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      state.addType = btn.dataset.type;
      state.addCategory = null;
      document.querySelectorAll(".type-btn").forEach(b => b.classList.toggle("active", b === btn));
      renderCategoryGrid();
    });
  });

  // 数字键盘
  document.querySelectorAll(".num-key").forEach(key => {
    key.addEventListener("click", () => handleNumPad(key.dataset.key));
  });

  // 保存
  const saveBtn = document.getElementById("save-tx-btn");
  if (saveBtn) saveBtn.addEventListener("click", saveTransaction);

  // 报表周期切换
  document.querySelectorAll(".period-tab").forEach(tab => {
    tab.addEventListener("click", () => {
      document.querySelectorAll(".period-tab").forEach(t => t.classList.remove("active"));
      tab.classList.add("active");
      state.reportPeriod = tab.dataset.period;
      state.reportOffset = 0;
      renderReports();
    });
  });

  // 报表日期导航
  const prevP = document.getElementById("prev-period");
  const nextP = document.getElementById("next-period");
  if (prevP) prevP.addEventListener("click", () => { state.reportOffset--; renderReports(); });
  if (nextP) nextP.addEventListener("click", () => { state.reportOffset++; renderReports(); });

  // 预算编辑
  const editTotal = document.getElementById("edit-total-budget");
  const editCat = document.getElementById("edit-category-budget");
  if (editTotal) editTotal.addEventListener("click", () => openBudgetModal("total"));
  if (editCat) editCat.addEventListener("click", () => openBudgetModal("category"));

  // 设置
  const expJson = document.getElementById("export-json-btn");
  const expCsv = document.getElementById("export-csv-btn");
  const impFile = document.getElementById("import-file");
  const seedDemo = document.getElementById("seed-demo-btn");
  const clearData = document.getElementById("clear-data-btn");
  if (expJson) expJson.addEventListener("click", exportJSON);
  if (expCsv) expCsv.addEventListener("click", exportCSV);
  if (impFile) impFile.addEventListener("change", (e) => {
    if (e.target.files[0]) importJSON(e.target.files[0]);
    e.target.value = "";
  });
  if (seedDemo) seedDemo.addEventListener("click", () => {
    showConfirm("将生成约 40 条示例数据，确定？", seedDemoData);
  });
  if (clearData) clearData.addEventListener("click", clearAllData);

  // 首次渲染
  await renderHome();
}

// 启动
document.addEventListener("DOMContentLoaded", init);
document.addEventListener("DOMContentLoaded", init);
