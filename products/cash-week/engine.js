/* CashWeek — calendar-day cash forecast. No clock, storage or network access. */
(() => {
  'use strict';

  const DAY_MS = 86400000;
  const LENGTH = 13 * 7;
  const LAST = Date.parse('9999-12-31T00:00:00Z') / DAY_MS;
  // Keep the public Number (yuan) accurate to a cent, even for large totals.
  const LIMIT = 999999999999999n;

  function day(value, label) {
    const text = typeof value === 'string' ? value.trim() : '';
    if (/^\d{4}-\d{2}-\d{2}$/.test(text) && !text.startsWith('0000')) {
      const timestamp = Date.parse(text + 'T00:00:00Z');
      if (Number.isFinite(timestamp) && new Date(timestamp).toISOString().slice(0, 10) === text) {
        return timestamp / DAY_MS;
      }
    }
    throw Error(label + '须为真实日期，格式为 YYYY-MM-DD，年份为 0001 至 9999。');
  }

  const date = n => new Date(n * DAY_MS).toISOString().slice(0, 10);

  function yuan(cents, label) {
    if (cents > LIMIT || cents < -LIMIT) {
      throw Error(label + '超出精确金额范围，请检查单位或拆分计划。');
    }
    return Number(cents) / 100;
  }

  function money(value, label, sign = 'nonnegative') {
    const str = typeof value === 'string' || typeof value === 'number' ? String(value).trim() : '';
    const match = /^([+-]?)([0-9]+|[0-9]{1,3}(?:,[0-9]{3})+)(?:\.([0-9]{1,2}))?$/.exec(str);
    if (!match) throw Error(label + '须为元金额，最多两位小数，不能带货币符号。');
    const digits = (match[2].replaceAll(',', '') + (match[3] || '').padEnd(2, '0')).replace(/^0+/, '');
    if (digits.length > 15) throw Error(label + '超出精确金额范围。');
    const cents = BigInt(digits || '0') * (match[1] === '-' ? -1n : 1n);
    if (sign === 'positive' && cents <= 0n) throw Error(label + '必须大于零，收支方向请单独选择。');
    if (sign === 'nonnegative' && cents < 0n) throw Error(label + '不能为负数。');
    return cents;
  }

  function delayDays(value) {
    const n = typeof value === 'string' && /^\d+$/.test(value.trim()) ? Number(value) : value;
    if (!Number.isInteger(n) || n < 0 || n > 90) throw Error('收款延迟天数须为 0 至 90 之间的整数。');
    return n;
  }

  function options(raw) {
    if (!raw || typeof raw !== 'object' || !Array.isArray(raw.rows)) {
      throw Error('请提供包含收付款明细数组 rows 的预测参数。');
    }
    const start = day(raw.start, '起始日期');
    const end = start + LENGTH - 1;
    if (end > LAST) throw Error('起始日期太晚，无法完整展示 13 周。');
    const opening = money(raw.opening, '期初余额', 'signed');
    const reserve = money(raw.reserve === undefined ? 0 : raw.reserve, '安全储备');
    const delay = delayDays(raw.delay === undefined ? 0 : raw.delay);
    const exclude = raw.exclude === undefined ? false : raw.exclude;
    if (typeof exclude !== 'boolean') throw Error('剔除待确认收款的开关须为布尔值。');
    const purchase = money(raw.purchase === undefined ? 0 : raw.purchase, '额外支出');
    let purchaseDay = start;
    if (purchase > 0n) {
      purchaseDay = day(raw.purchaseDate, '额外支出日期');
      if (purchaseDay < start || purchaseDay > end) throw Error('额外支出日期须位于本次 13 周内。');
    }
    return { start, end, opening, reserve, delay, exclude, purchase, purchaseDay };
  }

  function parseRow(raw, index, references) {
    // First worksheet row is the header. Keep input order for error reporting.
    const where = '第 ' + (index + 2) + ' 行';
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw Error(where + '不是有效明细。');
    function field(key, label, required = true) {
      let v = raw[key];
      if (key === 'ref' && Number.isSafeInteger(v)) v = String(v);
      if (!required && v == null) return '';
      if (typeof v !== 'string' || (required && !v.trim())) {
        throw Error(where + '「' + label + '」' + (required ? '须为非空文本。' : '须为文本。'));
      }
      return v.trim();
    }
    const at = day(raw.date, where + '「日期」');
    const direction = field('direction', '方向');
    const status = field('status', '状态');
    if (!['收款', '付款'].includes(direction)) throw Error(where + '「方向」只允许收款或付款。');
    if (!['确定', '待确认'].includes(status)) throw Error(where + '「状态」只允许确定或待确认。');
    const name = field('name', '对方');
    const ref = field('ref', '单号');
    if (references.has(ref)) throw Error(where + '「单号」与第 ' + references.get(ref) + ' 行重复。');
    references.set(ref, index + 2);
    const amount = money(raw.amount, where + '「金额」', 'positive');
    const item = {
      date: date(at), direction, name, amount: yuan(amount, where + '「金额」'), status,
      owner: field('owner', '经办人', false), ref, note: field('note', '备注', false)
    };
    return { at, amount, item, incoming: direction === '收款', pending: status === '待确认' };
  }

  function calendar() {
    return Array.from({length: LENGTH}, () => ({ income: 0n, expense: 0n }));
  }

  function summarize(plan, config) {
    const { start, opening, reserve } = config;
    let balance = opening, income = 0n, expense = 0n, min, minDate, firstBreach = '';
    const days = [], weeks = [];
    let week;
    for (let i = 0; i < LENGTH; i++) {
      const flow = plan[i], stamp = date(start + i);
      if (i % 7 === 0) {
        week = { start: stamp, end: date(start + i + 6), income: 0n, expense: 0n };
      }
      balance += flow.income - flow.expense;
      income += flow.income;
      expense += flow.expense;
      week.income += flow.income;
      week.expense += flow.expense;
      if (min === undefined || balance < min) { min = balance; minDate = stamp; }
      if (week.min === undefined || balance < week.min) { week.min = balance; week.minDate = stamp; }
      if (!firstBreach && balance < reserve) firstBreach = stamp;
      const close = yuan(balance, stamp + ' 收盘余额');
      days.push({ date: stamp, income: yuan(flow.income, stamp + ' 收款'),
        expense: yuan(flow.expense, stamp + ' 付款'), balance: close });
      if (i % 7 === 6) {
        weeks.push({ start: week.start, end: week.end,
          income: yuan(week.income, week.start + ' 当周收款'),
          expense: yuan(week.expense, week.start + ' 当周付款'),
          balance: close, min: yuan(week.min, week.start + ' 当周最低余额'), minDate: week.minDate });
      }
    }
    return { weeks, days, min: yuan(min, '最低余额'), minDate, firstBreach,
      gap: yuan(min < reserve ? reserve - min : 0n, '最大缺口'),
      balance: yuan(balance, '期末余额'), income: yuan(income, '累计收款'), expense: yuan(expense, '累计付款') };
  }

  function forecast(raw) {
    const config = options(raw);
    const { start, end, delay, exclude, purchase, purchaseDay } = config;
    const normal = calendar(), stressed = calendar();
    const references = new Map(), clients = new Map();
    const overdue = [], outside = [], candidates = [];
    const totals = { income: 0n, expense: 0n };
    stressed[purchaseDay - start].expense += purchase;

    for (let i = 0; i < raw.rows.length; i++) {
      const row = raw.rows[i];
      const { at, amount, item, incoming, pending } = parseRow(row, i, references);
      const past = at < start;
      if (past) overdue.push(row);
      if (at > end) outside.push(row);

      // An overdue receivable is not available cash. Past bills fall due on day one.
      const baseDay = past ? (incoming ? null : start) : at;
      const key = incoming ? 'income' : 'expense';
      if (baseDay !== null && baseDay <= end) {
        normal[baseDay - start][key] += amount;
        totals[key] += amount;
        if (incoming) clients.set(item.name, (clients.get(item.name) || 0n) + amount);
      }

      let stressDay = baseDay;
      if (pending && incoming && baseDay !== null) {
        stressDay = exclude ? null : baseDay + delay;
        if (stressDay !== null && stressDay > LAST) {
          throw Error('第 ' + (i + 2) + ' 行「日期」延迟后超出 9999 年。');
        }
      }
      if (stressDay !== null && stressDay <= end) stressed[stressDay - start][key] += amount;

      if (past || pending || at < start + 14) {
        candidates.push({ item, amount, at, past, pending, incoming, stressDay, key });
      }
    }

    const base = summarize(normal, config), stress = summarize(stressed, config);
    let top = null, most = 0n;
    for (const [name, cents] of clients) {
      if (cents > most) {
        most = cents;
        top = { name, amount: yuan(cents, '期内客户收款'), share: Number(cents) / Number(totals.income) };
      }
    }

    const tasks = [];
    for (const { item, amount, at, past, pending, incoming, stressDay, key } of candidates) {
      // Flag an upcoming line if it is >= 10% of its own direction's base total.
      const large = !past && at < start + 14 && amount * 10n >= totals[key];
      if (!past && !pending && !large) continue;
      const notes = [];
      if (past) notes.push(incoming ? '逾期收款，两种情景均未计入，请追收' : '逾期付款，两种情景均按首日支付');
      if (at > end) notes.push('原计划在预测期外');
      if (pending) {
        if (!incoming) notes.push(at > end ? '付款待确认，本期未计入' : '付款待确认，已保守计入');
        else if (past) notes.push('收款待确认');
        else if (exclude) notes.push('待确认收款，压力情景已剔除');
        else if (delay > 0) {
          notes.push('待确认收款，压力情景延迟 ' + delay + ' 天' +
            (at <= end && stressDay > end ? '，移出预测期' : ''));
        } else notes.push('收款待确认，需核实到账日');
      }
      if (large) notes.push('前 14 天大额' + item.direction + '，占该方向期内总额至少 10%');
      const priority = past ? (incoming ? 1 : 0)
        : at > end ? 5 : pending && incoming && (stressDay === null || stressDay > end) ? 2
        : large ? 3 : 4;
      const action = { ...item, reason: notes.join('。'), stressDate: stressDay === null ? '' : date(stressDay) };
      tasks.push({ action, priority, at });
    }
    tasks.sort((a, b) => a.priority - b.priority || a.at - b.at || b.action.amount - a.action.amount);
    return { end: date(end), base, stress, overdue, outside, top, actions: tasks.map(t => t.action) };
  }

  globalThis.CashWeek = Object.freeze({ forecast });
})();
