/* MixLens · Proportions and effects are fractions (0.01 = one percentage point). */
(() => {
  'use strict'

  function integer(value, label) {
    let n = value
    if (typeof n === 'string' && /^[0-9]+$/.test(n.trim())) n = Number(n.trim())
    if (!Number.isSafeInteger(n) || n < 0) {
      throw Error(label + '必须是非负安全整数，不能留空、带分隔符或使用小数。')
    }
    return n === 0 ? 0 : n
  }

  function read(row, index, names) {
    const where = '第 ' + (index + 2) + ' 行'
    if (!row || typeof row !== 'object' || Array.isArray(row)) throw Error(where + '缺少有效的渠道数据。')
    const name = typeof row.name === 'string' ? row.name.trim() : ''
    if (!name) throw Error(where + '「渠道」须为非空文本。')
    const id = name.normalize('NFKC').toLowerCase()
    if (names.has(id)) throw Error(where + '「渠道」与第 ' + names.get(id) + ' 行重复，请先合并同一渠道的数据。')
    names.set(id, index + 2)
    const result = {name}
    for (const [j, period] of ['上期', '本期'].entries()) {
      const n = integer(row['n' + j], where + '「' + period + '人数」')
      const k = integer(row['k' + j], where + '「' + period + '成交人数」')
      if (k > n) throw Error(where + '「' + period + '成交人数」不能超过「' + period + '人数」。')
      result['n' + j] = n
      result['k' + j] = k
    }
    if (!result.n0 && !result.n1) throw Error(where + '「上期人数」和「本期人数」不能同时为零。')
    return result
  }

  // Subtract fractions before converting to Number so even nearly equal rates
  // with large denominators retain the correct sign. No BigInts escape this API.
  function quotient(num, den) {
    return Number(num / den) + Number(num % den) / Number(den)
  }

  function gap(a, b, c, d) {
    return quotient(BigInt(a) * BigInt(d) - BigInt(c) * BigInt(b), BigInt(b) * BigInt(d))
  }

  function mean(k0, n0, k1, n1) {
    return [BigInt(k0) * BigInt(n1) + BigInt(k1) * BigInt(n0), 2n * BigInt(n0) * BigInt(n1)]
  }

  function sum(values) {
    let total = 0, correction = 0
    for (const x of values) {
      const t = total + x
      correction += Math.abs(total) >= Math.abs(x) ? (total - t) + x : (x - t) + total
      total = t
    }
    return total + correction
  }

  function analyze(input) {
    if (!Array.isArray(input) || !input.length || input.length > 200) throw Error('请提供 1 至 200 行渠道明细。')
    const names = new Map(), rows = []
    const totals = {n0: 0, k0: 0, n1: 0, k1: 0}
    for (let i = 0; i < input.length; i++) {
      const row = read(input[i], i, names)
      rows.push(row)
      for (const key of ['n0', 'k0', 'n1', 'k1']) {
        totals[key] += row[key]
        if (!Number.isSafeInteger(totals[key])) {
          throw Error('第 ' + (i + 2) + ' 行「' + (key === 'n0' ? '上期' : '本期') + '人数」使合计超出安全整数范围。')
        }
      }
    }
    const {n0, k0, n1, k1} = totals
    if (!n0 || !n1) throw Error('「' + (!n0 ? '上期' : '本期') + '人数」合计须大于零，才能计算转化率。')
    const r0 = k0 / n0, r1 = k1 / n1, delta = gap(k1, n1, k0, n0)
    const reference = mean(k0, n0, k1, n1)
    let reversal = delta !== 0
    for (const row of rows) {
      const w0 = row.n0 / n0, w1 = row.n1 / n1
      const a = row.n0 ? row.k0 / row.n0 : null
      const b = row.n1 ? row.k1 / row.n1 : null
      const shared = a !== null && b !== null
      const change = shared ? gap(row.k1, row.n1, row.k0, row.n0) : 0
      reversal = reversal && Math.sign(change) === -Math.sign(delta)
      // For an entry or exit there is no observed within-channel change.
      // The sole observed rate is used only in the share contribution.
      const center = shared ? mean(row.k0, row.n0, row.k1, row.n1)
        : a === null ? [row.k1, row.n1] : [row.k0, row.n0]
      const rateEffect = (w0 + w1) * 0.5 * change
      const mixEffect = gap(row.n1, n1, row.n0, n0) * gap(...center, ...reference) || 0
      Object.assign(row, {r0: a, r1: b, w0, w1, rateEffect, mixEffect, effect: rateEffect + mixEffect})
    }
    const rateEffect = sum(rows.map(row => row.rateEffect))
    const mixEffect = sum(rows.map(row => row.mixEffect))
    const sameMix = rows.some(row => !row.n1) ? null : sum(rows.map(row => row.w0 * row.r1))
    return {...totals, r0, r1, delta, rateEffect, mixEffect, rows, sameMix, reversal}
  }

  function move(analysis, fromIndex, toIndex, count) {
    // Always rebuild from counts rather than accepting edited derived rates.
    const data = analyze(analysis && analysis.rows)
    const from = integer(fromIndex, '转出渠道序号'), to = integer(toIndex, '转入渠道序号')
    const source = data.rows[from], target = data.rows[to]
    if (!source || !target) throw Error('转出或转入渠道不存在，请重新选择。')
    if (from === to) throw Error('转出和转入须选择不同渠道。')
    if (!source.n1 || !target.n1) throw Error('转出和转入渠道都须有本期人数。')
    const visitors = integer(count, '转移人数')
    if (visitors > source.n1) throw Error('转移人数不能超过转出渠道本期人数 ' + source.n1 + '。')
    const den = BigInt(source.n1) * BigInt(target.n1)
    const num = BigInt(visitors) * (BigInt(target.k1) * BigInt(source.n1) - BigInt(source.k1) * BigInt(target.n1))
    const expected = BigInt(data.k1) * den + num
    return {extra: quotient(num, den), newK: quotient(expected, den), newRate: quotient(expected, den * BigInt(data.n1))}
  }

  globalThis.MixLens = Object.freeze({analyze, move})
})()
