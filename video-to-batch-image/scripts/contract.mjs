// Bundled AI Perfect production-file validator for the standalone skill.

// server/src/lib/batch-source-normalization.mjs
var SMALL = new Map("zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(" ").map((word, i) => [word, i]));
var TENS = new Map(["twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"].map((word, i) => [word, (i + 2) * 10]));
var SCALES = /* @__PURE__ */ new Map([["thousand", 1000n], ["million", 1000000n], ["billion", 1000000000n], ["trillion", 1000000000000n]]);
var ORDINAL = new Map(Object.entries({ first: "one", second: "two", third: "three", fourth: "four", fifth: "five", sixth: "six", seventh: "seven", eighth: "eight", ninth: "nine", tenth: "ten", eleventh: "eleven", twelfth: "twelve", thirteenth: "thirteen", fourteenth: "fourteen", fifteenth: "fifteen", sixteenth: "sixteen", seventeenth: "seventeen", eighteenth: "eighteen", nineteenth: "nineteen", twentieth: "twenty", thirtieth: "thirty", fortieth: "forty", fiftieth: "fifty", sixtieth: "sixty", seventieth: "seventy", eightieth: "eighty", ninetieth: "ninety", hundredth: "hundred", thousandth: "thousand", millionth: "million", billionth: "billion", trillionth: "trillion" }));
var NUMBER_WORDS = /* @__PURE__ */ new Set([...SMALL.keys(), ...TENS.keys(), ...SCALES.keys(), ...ORDINAL.keys(), "hundred", "and", "a", "point", "oh", "o", "minus", "negative"]);
var JOIN = /^[\s\p{Pd},]+$/u;
var ZH_DIGITS = new Map(Array.from("\u96F6\u3007\u4E00\u4E8C\u4E24\u4E09\u56DB\u4E94\u516D\u4E03\u516B\u4E5D").map((ch, i) => [ch, [0, 0, 1, 2, 2, 3, 4, 5, 6, 7, 8, 9][i]]));
var ZH_UNITS = /* @__PURE__ */ new Map([["\u5341", 10n], ["\u767E", 100n], ["\u5343", 1000n], ["\u4E07", 10000n], ["\u4EBF", 100000000n], ["\u5146", 1000000000000n]]);
function belowHundred(words, index) {
  const word = words[index];
  if (SMALL.has(word)) return { value: SMALL.get(word), end: index + 1 };
  if (!TENS.has(word)) return null;
  const unit = SMALL.get(words[index + 1]);
  return { value: TENS.get(word) + (unit > 0 && unit < 10 ? unit : 0), end: index + (unit > 0 && unit < 10 ? 2 : 1) };
}
function group(words, index) {
  const leading = words[index] === "a" ? 1 : SMALL.get(words[index]);
  if (leading > 0 && leading < 10 && words[index + 1] === "hundred") {
    let end = index + 2;
    const rest = belowHundred(words, end + (words[end] === "and" ? 1 : 0));
    if (rest) end = rest.end;
    return { value: leading * 100 + (rest?.value || 0), end };
  }
  if (words[index] === "a" && SCALES.has(words[index + 1])) return { value: 1, end: index + 1 };
  return belowHundred(words, index);
}
function integer(words, start = 0) {
  let total = 0n, index = start, lastScale = 1000000000000000n;
  while (true) {
    const part = group(words, index);
    if (!part) return index > start ? { value: total.toString(), end: index } : null;
    const scale = SCALES.get(words[part.end]);
    if (!scale) return { value: (total + BigInt(part.value)).toString(), end: part.end };
    if (scale >= lastScale) return index > start ? { value: total.toString(), end: index } : null;
    total += BigInt(part.value) * scale;
    lastScale = scale;
    index = part.end + 1;
    if (words[index] === "and" && group(words, index + 1)) index++;
    if (!group(words, index)) return { value: total.toString(), end: index };
  }
}
var decimal = (whole, fraction) => {
  const remainder = fraction.replace(/0+$/, "");
  return whole + (remainder ? "." + remainder : "");
};
function englishNumber(rawWords, allowOh) {
  if (["oh", "o"].includes(rawWords[0]) && !allowOh) return null;
  const words = rawWords.map((word) => ORDINAL.get(word) || (word === "oh" || word === "o" ? "zero" : word));
  const signed = ["minus", "negative"].includes(words[0]);
  const start = signed ? 1 : 0;
  let parsed = integer(words, start);
  if (!parsed && ORDINAL.has(rawWords[start])) {
    const word = words[start];
    if (word === "hundred" || SCALES.has(word)) parsed = { value: word === "hundred" ? "100" : SCALES.get(word).toString(), end: start + 1 };
  }
  if (!parsed) return null;
  const ordinalIndex = rawWords.findIndex((word, i) => i >= start && i < parsed.end && ORDINAL.has(word));
  if (ordinalIndex >= 0 && ordinalIndex !== parsed.end - 1) {
    parsed = integer(words.slice(0, ordinalIndex + 1), start);
    if (!parsed) return null;
  }
  let value = parsed.value, end = parsed.end;
  const ordinal = ORDINAL.has(rawWords[end - 1]);
  if (!ordinal && words[end] === "point") {
    let fraction = "", cursor = end + 1;
    while (SMALL.has(words[cursor]) && SMALL.get(words[cursor]) < 10 && !ORDINAL.has(rawWords[cursor])) fraction += SMALL.get(words[cursor++]);
    if (fraction) {
      value = decimal(value, fraction);
      end = cursor;
    }
  }
  return { value: (signed ? "-" : "") + value + (ordinal ? "#" : ""), end };
}
function chineseInteger(value) {
  if (!value || ![...value].some((ch) => ZH_DIGITS.has(ch)) && value !== "\u5341") return null;
  if ([...value].every((ch) => ZH_DIGITS.has(ch))) return [...value].map((ch) => ZH_DIGITS.get(ch)).join("");
  let total = 0n, section = 0n, digit = null, lastSmall = 10000n, lastUnit = 0n, zeroAfterUnit = false;
  for (const char of value) {
    if (ZH_DIGITS.has(char)) {
      const next = BigInt(ZH_DIGITS.get(char));
      if (digit != null && digit !== 0n) return null;
      digit = next;
      if (next === 0n) zeroAfterUnit = true;
      continue;
    }
    const unit = ZH_UNITS.get(char);
    if (!unit) return null;
    if (unit < 10000n) {
      if (unit >= lastSmall || digit === 0n) return null;
      section += (digit ?? 1n) * unit;
      lastSmall = unit;
    } else {
      section += digit ?? 0n;
      if (unit === 10000n) total += (section || 1n) * unit;
      else total = (total + section || 1n) * unit;
      section = 0n;
      lastSmall = 10000n;
    }
    digit = null;
    lastUnit = unit;
    zeroAfterUnit = false;
  }
  if (digit > 0n && lastUnit > 10n && !zeroAfterUnit) return null;
  return (total + section + (digit ?? 0n)).toString();
}
function chineseNumber(value) {
  const [whole, fraction, extra] = value.split("\u70B9");
  const normalized = chineseInteger(whole);
  if (normalized == null || extra != null) return null;
  if (fraction == null) return normalized;
  if (!fraction || ![...fraction].every((ch) => ZH_DIGITS.has(ch))) return null;
  return decimal(normalized, [...fraction].map((ch) => ZH_DIGITS.get(ch)).join(""));
}
function normalizeComparisonText(value, { numbers = true } = {}) {
  const raw = String(value);
  let folded = "", offset = 0;
  const positions = [];
  for (const char of raw) {
    const normalized = char.normalize("NFKC").toLowerCase();
    folded += normalized;
    for (let i = 0; i < normalized.length; i++) positions.push({ start: offset, end: offset + char.length });
    offset += char.length;
  }
  const tokens = [...folded.matchAll(/\p{Script=Latin}+|\d+(?:,\d{3})*(?:\.\d+)?(?:(?:st|nd|rd|th)(?!\p{Script=Latin}))?|[零〇一二两三四五六七八九十百千万亿兆点]+|[^\s]/gu)].map((match) => ({ value: match[0], start: match.index, end: match.index + match[0].length }));
  let text = "";
  const offsets = [];
  const emit = (value2, start, end, collapsed) => {
    text += value2;
    for (let i = 0; i < value2.length; i++) offsets.push(collapsed ? { start: positions[start].start, end: positions[end - 1].end } : positions[start + i]);
  };
  for (let index = 0; index < tokens.length; ) {
    const token = tokens[index];
    if (["-", "\u2212"].includes(token.value) && /^\d/.test(tokens[index + 1]?.value || "") && (index === 0 || /[\s(=:]/.test(folded[token.start - 1]))) {
      emit("-", token.start, token.end, true);
      index++;
      continue;
    }
    if (/^\d/.test(token.value)) {
      const match = /^(\d[\d,]*)(?:\.(\d+))?(st|nd|rd|th)?$/.exec(token.value);
      emit(decimal(match[1].replace(/,/g, ""), match[2] || "") + (match[3] ? "#" : ""), token.start, token.end, true);
      index++;
      continue;
    }
    if (numbers && NUMBER_WORDS.has(token.value)) {
      const words = [token.value], wordIndexes = [index];
      let cursor = index + 1;
      while (cursor < tokens.length && words.length < 64) {
        while (tokens[cursor] && /^[\p{Pd},]$/u.test(tokens[cursor].value)) cursor++;
        if (!tokens[cursor] || !NUMBER_WORDS.has(tokens[cursor].value) || !JOIN.test(folded.slice(tokens[wordIndexes.at(-1)].end, tokens[cursor].start))) break;
        words.push(tokens[cursor].value);
        wordIndexes.push(cursor++);
      }
      const previous = tokens[index - 1];
      const allowOh = words.length > 1 || previous && (SMALL.has(previous.value) || TENS.has(previous.value) || /^\d/.test(previous.value)) && JOIN.test(folded.slice(previous.end, token.start));
      const number2 = englishNumber(words, allowOh);
      if (number2) {
        const last = wordIndexes[number2.end - 1];
        emit(number2.value, token.start, tokens[last].end, true);
        index = last + 1;
        continue;
      }
    }
    let chineseValue = token.value, chineseEnd = index + 1;
    if (numbers && /^[零〇一二两三四五六七八九十百千万亿兆点]+$/.test(chineseValue)) {
      while (chineseEnd < tokens.length && /^[零〇一二两三四五六七八九十百千万亿兆点]+$/.test(tokens[chineseEnd].value) && /^\s+$/.test(folded.slice(tokens[chineseEnd - 1].end, tokens[chineseEnd].start))) chineseValue += tokens[chineseEnd++].value;
    }
    const chinese = numbers ? chineseNumber(chineseValue) : null;
    if (chinese != null) {
      emit(chinese, token.start, tokens[chineseEnd - 1].end, true);
      index = chineseEnd;
      continue;
    }
    for (let cursor = token.start; cursor < token.end; ) {
      const char = String.fromCodePoint(folded.codePointAt(cursor));
      if (!/[\p{P}\p{Z}\s]/u.test(char)) emit(char, cursor, cursor + char.length, false);
      cursor += char.length;
    }
    index++;
  }
  return { text, offsets };
}

// server/src/lib/batch-srt-alignment.mjs
var ALIGNMENT_VERSION = 2;
var ALIGNMENT_POLICY = Object.freeze({ anchor: 16, shortAnchor: 8, shortLimit: 240, differenceLimit: 48, context: 80, ratio: 0.2, gapLimit: 1024, matrixLimit: 11e5, cellBudget: 2e7, words: 12, han: 24 });
var cache = /* @__PURE__ */ new Map();
var cacheSize = 0;
var clone = (value) => JSON.parse(JSON.stringify(value));
function alignmentFingerprint(value) {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i++) hash = Math.imul(hash ^ value.charCodeAt(i), 16777619);
  return `${(hash >>> 0).toString(16)}-${value.length}`;
}
var refsFor = (doc, start, end) => {
  let left = 0, right = doc.units.length;
  while (left < right) {
    const middle = left + right >> 1;
    if (doc.units[middle].end <= start) left = middle + 1;
    else right = middle;
  }
  const refs = [];
  for (let i = left; i < doc.units.length && doc.units[i].start < end; i++) refs.push(doc.units[i].id);
  return refs;
};
var rawRange = (normalized, start, end, rawLength) => ({ start: normalized.offsets[start]?.start ?? rawLength, end: end > start ? normalized.offsets[end - 1]?.end ?? rawLength : normalized.offsets[start]?.start ?? rawLength });
function uniqueWindows(text, width) {
  const windows = /* @__PURE__ */ new Map();
  for (let i = 0; i + width <= text.length; i++) {
    const key = text.slice(i, i + width);
    windows.set(key, windows.has(key) ? -1 : i);
  }
  return windows;
}
function anchorsFor(a, b, width) {
  const left = uniqueWindows(a, width), right = uniqueWindows(b, width), diagonals = /* @__PURE__ */ new Map();
  for (const [key, start] of left) {
    const other = right.get(key);
    if (start < 0 || other == null || other < 0) continue;
    const diagonal = other - start, runs = diagonals.get(diagonal) || [];
    const last = runs.at(-1);
    if (last && start <= last.se) {
      last.se = start + width;
      last.te = other + width;
    } else runs.push({ ss: start, se: start + width, ts: other, te: other + width });
    diagonals.set(diagonal, runs);
  }
  return [...diagonals.values()].flat().sort((x, y) => x.ss - y.ss || x.ts - y.ts);
}
function chainAnchors(anchors, checkAmbiguity = true) {
  const ends = [...new Set(anchors.map((a) => a.te))].sort((a, b) => a - b), tree = new Array(ends.length + 1);
  const rank = (value) => {
    let l = 0, r = ends.length;
    while (l < r) {
      const m = l + r >> 1;
      if (ends[m] <= value) l = m + 1;
      else r = m;
    }
    return l;
  };
  const bestTwo = (values) => [...new Map(values.filter(Boolean).map((x) => [x.id, x])).values()].sort((a, b) => b.score - a.score || a.id - b.id).slice(0, 2);
  const update = (state) => {
    for (let i = rank(state.anchor.te); i < tree.length; i += i & -i) tree[i] = bestTwo([...tree[i] || [], state]);
  };
  const query = (value) => {
    let best = [];
    for (let i = rank(value); i; i -= i & -i) best = bestTwo([...best, ...tree[i] || []]);
    return best;
  };
  const byEnd = [...anchors].sort((a, b) => a.se - b.se || a.ts - b.ts), states = /* @__PURE__ */ new Map();
  let cursor = 0, serial = 0, all = [];
  for (const anchor of anchors) {
    while (cursor < byEnd.length && byEnd[cursor].se <= anchor.ss) {
      for (const state of states.get(byEnd[cursor]) || []) update(state);
      cursor++;
    }
    const previous = query(anchor.ts);
    const values = (previous.length ? previous : [null]).map((prev) => ({ id: serial++, anchor, previous: prev, score: anchor.se - anchor.ss + (prev?.score || 0) }));
    states.set(anchor, values);
    all = bestTwo([...all, ...values]);
  }
  const path = (state) => {
    const result = [];
    for (; state; state = state.previous) result.push(state.anchor);
    return result.reverse();
  };
  const chosen = path(all[0]);
  const ambiguities = [];
  const weights = new Map([...states].map(([anchor, values]) => [anchor, values[0].score]));
  if (checkAmbiguity && anchors.length) {
    const reversed = anchors.map((origin) => ({ ss: -origin.se, se: -origin.ss, ts: -origin.te, te: -origin.ts, origin })).sort((a, b) => a.ss - b.ss || a.ts - b.ts);
    const suffix = chainAnchors(reversed, false).weights;
    const through = new Map(reversed.map((reverse) => [reverse.origin, weights.get(reverse.origin) + suffix.get(reverse) - (reverse.se - reverse.ss)]));
    const selected = new Set(chosen);
    for (const anchor of anchors) {
      if (selected.has(anchor) || all[0].score - through.get(anchor) >= ALIGNMENT_POLICY.anchor) continue;
      let left = 0, right = chosen.length;
      while (left < right) {
        const middle = left + right >> 1;
        if (chosen[middle].se <= anchor.ss) left = middle + 1;
        else right = middle;
      }
      const previous = chosen[left - 1], next = chosen[left];
      if (previous && previous.te > anchor.ts || next && (anchor.se > next.ss || anchor.te > next.ts)) {
        const conflict = [anchor, ...chosen.filter((other) => other.ss < anchor.se && anchor.ss < other.se || other.ts < anchor.te && anchor.ts < other.te || (other.ss - anchor.ss) * (other.ts - anchor.ts) < 0)];
        ambiguities.push({ ss: Math.min(...conflict.map((a) => a.ss)), se: Math.max(...conflict.map((a) => a.se)), ts: Math.min(...conflict.map((a) => a.ts)), te: Math.max(...conflict.map((a) => a.te)) });
      }
    }
  }
  const merged = [];
  for (const region of ambiguities.sort((a, b) => a.ss - b.ss)) {
    const previous = merged.at(-1);
    if (previous && region.ss <= previous.se && region.ts <= previous.te) {
      previous.se = Math.max(previous.se, region.se);
      previous.te = Math.max(previous.te, region.te);
      previous.ts = Math.min(previous.ts, region.ts);
    } else merged.push({ ...region });
  }
  return { chosen, ambiguities: merged, weights };
}
function editPath(a, b, ss, ts, budget) {
  const n = a.length, m = b.length, cells = (n + 1) * (m + 1);
  if (Math.max(n, m) > ALIGNMENT_POLICY.gapLimit || cells > ALIGNMENT_POLICY.matrixLimit || budget.used + cells > ALIGNMENT_POLICY.cellBudget) return null;
  budget.used += cells;
  const row = m + 1, matrix = new Uint16Array(cells);
  for (let i2 = 0; i2 <= n; i2++) matrix[i2 * row] = i2;
  for (let j2 = 0; j2 <= m; j2++) matrix[j2] = j2;
  for (let i2 = 1; i2 <= n; i2++) for (let j2 = 1; j2 <= m; j2++) matrix[i2 * row + j2] = Math.min(matrix[(i2 - 1) * row + j2 - 1] + (a[i2 - 1] === b[j2 - 1] ? 0 : 1), matrix[(i2 - 1) * row + j2] + 1, matrix[i2 * row + j2 - 1] + 1);
  const result = [];
  let i = n, j = m;
  while (i || j) {
    const cost = matrix[i * row + j];
    if (i && j && cost === matrix[(i - 1) * row + j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)) {
      result.push({ ss: ss + i - 1, se: ss + i, ts: ts + j - 1, te: ts + j, equal: a[i - 1] === b[j - 1] });
      i--;
      j--;
    } else if (i && cost === matrix[(i - 1) * row + j] + 1) {
      result.push({ ss: ss + i - 1, se: ss + i, ts: ts + j, te: ts + j, equal: false });
      i--;
    } else {
      result.push({ ss: ss + i, se: ss + i, ts: ts + j - 1, te: ts + j, equal: false });
      j--;
    }
  }
  return result.reverse();
}
function differences(path) {
  const groups = [];
  let current;
  for (const op of path) {
    if (op.equal) {
      current = null;
      continue;
    }
    if (!current) {
      current = { ss: op.ss, se: op.se, ts: op.ts, te: op.te, cost: 0 };
      groups.push(current);
    }
    current.se = op.se;
    current.te = op.te;
    current.cost++;
  }
  return groups;
}
var tooMuchMissing = (text) => (text.match(/\p{Script=Han}/gu) || []).length >= ALIGNMENT_POLICY.han || (text.match(/\p{Script=Latin}+/gu) || []).length >= ALIGNMENT_POLICY.words;
function alignSrtToSource(sourceText, cues, doc = sourceDocument(sourceText)) {
  sourceText = String(sourceText ?? "");
  const subtitleText = cues.map((c) => c.text).join("\n");
  const key = JSON.stringify([ALIGNMENT_VERSION, sourceText, cues.map((c) => [c.id, c.startMs, c.endMs, c.text])]);
  const inputFingerprint = alignmentFingerprint(key);
  if (cache.has(key)) {
    const entry = cache.get(key);
    cache.delete(key);
    cache.set(key, entry);
    return clone(entry.result);
  }
  let source = normalizeComparisonText(sourceText, { numbers: false }), subtitle = normalizeComparisonText(subtitleText, { numbers: false });
  if (source.text !== subtitle.text) {
    source = normalizeComparisonText(sourceText);
    subtitle = normalizeComparisonText(subtitleText);
  }
  const a = source.text, b = subtitle.text, exact = a === b && !!a;
  let rawCursor = 0;
  const cueRanges = cues.map((c) => {
    const start = rawCursor;
    rawCursor += c.text.length + 1;
    return { start, end: rawCursor - 1 };
  });
  const diagnostics = [], path = [], budget = { used: 0 }, diagnosticChanges = /* @__PURE__ */ new Map();
  const addDiagnostic = (type, severity, ss, se, ts, te, message, changes = []) => {
    const sourceRange = rawRange(source, ss, se, sourceText.length), subtitleRange = rawRange(subtitle, ts, te, subtitleText.length);
    let indexes2 = cueRanges.flatMap((range, index) => range.start < subtitleRange.end && range.end > subtitleRange.start ? [index] : []);
    if (!indexes2.length && cues.length) indexes2 = [Math.max(0, cueRanges.findIndex((range) => range.end >= subtitleRange.start))];
    const selected = indexes2.map((index) => cues[index]);
    diagnostics.push({
      id: `alignment-${inputFingerprint}-${alignmentFingerprint(JSON.stringify([type, ss, se, ts, te]))}`,
      type,
      severity,
      message,
      sourceRange,
      subtitleRange,
      subtitleRefs: selected.map((c) => c.id),
      startMs: selected[0]?.startMs ?? 0,
      endMs: selected.at(-1)?.endMs ?? 0,
      sourceContext: sourceText.slice(Math.max(0, sourceRange.start - 80), Math.min(sourceText.length, sourceRange.start + 160)),
      sourceContextStart: Math.max(0, sourceRange.start - 80),
      subtitleContext: subtitleText.slice(Math.max(0, subtitleRange.start - 80), Math.min(subtitleText.length, subtitleRange.start + 160)),
      subtitleContextStart: Math.max(0, subtitleRange.start - 80),
      changes: changes.map((c) => ({ sourceRange: rawRange(source, c.ss, c.se, sourceText.length), subtitleRange: rawRange(subtitle, c.ts, c.te, subtitleText.length) }))
    });
    diagnosticChanges.set(diagnostics.at(-1), changes);
  };
  if (!a || !b) addDiagnostic("empty_content", "error", 0, a.length, 0, b.length, "\u539F\u6587\u6216\u5B57\u5E55\u7F3A\u5C11\u53EF\u7528\u4E8E\u5173\u8054\u7684\u6587\u5B57");
  else if (exact) {
  } else {
    const chain = chainAnchors(anchorsFor(a, b, ALIGNMENT_POLICY.anchor));
    const anchors = chain.chosen;
    for (const region of chain.ambiguities) addDiagnostic("ambiguous", "error", region.ss, region.se, region.ts, region.te, "\u5B58\u5728\u591A\u4E2A\u63A5\u8FD1\u7684\u539F\u6587\u4F4D\u7F6E\uFF0C\u65E0\u6CD5\u53EF\u9760\u5B9A\u4F4D\u5B57\u5E55");
    const short = !anchors.length && Math.max(a.length, b.length) <= ALIGNMENT_POLICY.shortLimit && anchorsFor(a, b, ALIGNMENT_POLICY.shortAnchor).length > 0;
    if (!anchors.length && !short) addDiagnostic("unlocated", "error", 0, a.length, 0, b.length, "\u7F3A\u5C11\u53EF\u9760\u7684\u76F8\u540C\u53E5\u6BB5\uFF0C\u539F\u6587\u4E0E SRT \u65E0\u6CD5\u53EF\u9760\u5173\u8054");
    else {
      const boundaries = [...anchors, { ss: a.length, se: a.length, ts: b.length, te: b.length }];
      let ss = 0, ts = 0, totalEdits = 0;
      for (let interval = 0; interval < boundaries.length; interval++) {
        const anchor = boundaries[interval], endS = anchor.ss, endT = anchor.ts;
        const part = editPath(a.slice(ss, endS), b.slice(ts, endT), ss, ts, budget);
        if (!part) addDiagnostic("budget", "error", ss, endS, ts, endT, "\u8BE5\u6BB5\u5DEE\u5F02\u8303\u56F4\u8FC7\u5927\u6216\u8D85\u8FC7\u8BA1\u7B97\u9884\u7B97\uFF0C\u8BF7\u6838\u5BF9\u5BF9\u5E94\u7AE0\u8282");
        else {
          const changes = differences(part);
          totalEdits += changes.reduce((sum, c) => sum + c.cost, 0);
          let reason = "";
          const reasonCodes = /* @__PURE__ */ new Set();
          for (const change of changes) {
            const length = Math.max(change.se - change.ss, change.te - change.ts);
            const lowS = Math.max(0, change.ss - 80), highS = Math.min(a.length, change.se + 80), lowT = Math.max(0, change.ts - 80), highT = Math.min(b.length, change.te + 80);
            const contextCost = part.filter((op) => !op.equal && op.ss >= lowS && op.ss <= highS && op.ts >= lowT && op.ts <= highT).length;
            if (length > ALIGNMENT_POLICY.differenceLimit) reasonCodes.add("difference_limit");
            if (contextCost / Math.max(highS - lowS, highT - lowT, 1) > ALIGNMENT_POLICY.ratio) reasonCodes.add("local_ratio");
            if (reasonCodes.size) reason ||= "\u5C40\u90E8\u6587\u5B57\u5DEE\u5F02\u8FC7\u5927\uFF0C\u65E0\u6CD5\u53EF\u9760\u5173\u8054";
            if (change.ts === change.te && tooMuchMissing(sourceText.slice(...Object.values(rawRange(source, change.ss, change.se, sourceText.length)))) || change.ss === change.se && tooMuchMissing(subtitleText.slice(...Object.values(rawRange(subtitle, change.ts, change.te, subtitleText.length))))) {
              reason ||= "\u53D1\u73B0\u6574\u6BB5\u9057\u6F0F\u3001\u589E\u52A0\u6216\u91CD\u590D\uFF0C\u8BF7\u6838\u5BF9\u539F\u6587\u4E0E\u5B57\u5E55";
              reasonCodes.add("structural_difference");
            }
            if (anchors.length && (interval === 0 && Math.max(endS - change.ss, endT - change.ts) > 80 || interval === boundaries.length - 1 && Math.max(change.se - ss, change.te - ts) > 80)) {
              reason ||= "\u5F00\u5934\u6216\u7ED3\u5C3E\u5DEE\u5F02\u8DDD\u79BB\u53EF\u9760\u5B9A\u4F4D\u70B9\u8FC7\u8FDC";
              reasonCodes.add("boundary_distance");
            }
          }
          if (changes.length) {
            addDiagnostic(reason ? "unreliable_region" : "recognition_difference", reason ? "error" : "warning", changes[0].ss, changes.at(-1).se, changes[0].ts, changes.at(-1).te, reason || "\u8BC6\u522B\u5DEE\u5F02\u5DF2\u6309\u539F\u6587\u5173\u8054\uFF0C\u53EF\u7EE7\u7EED\u751F\u6210", changes);
            diagnostics.at(-1).reasonCodes = [...reasonCodes];
          }
          path.push(...part);
        }
        for (let i = 0; i < anchor.se - anchor.ss; i++) path.push({ ss: anchor.ss + i, se: anchor.ss + i + 1, ts: anchor.ts + i, te: anchor.ts + i + 1, equal: true });
        ss = anchor.se;
        ts = anchor.te;
      }
      if (totalEdits / Math.max(a.length, b.length) > ALIGNMENT_POLICY.ratio) addDiagnostic("overall_difference", "error", 0, a.length, 0, b.length, "\u5168\u6587\u8BC6\u522B\u5DEE\u5F02\u8D85\u8FC7\u5141\u8BB8\u8303\u56F4\uFF0C\u8BF7\u786E\u8BA4\u4E24\u4EFD\u8F93\u5165\u5C5E\u4E8E\u540C\u4E00\u6BB5\u6545\u4E8B");
    }
  }
  if (!exact && path.length) {
    const costs = new Uint32Array(a.length + 2);
    for (const op of path) if (!op.equal) costs[Math.min(a.length, op.ss) + 1]++;
    for (let i = 1; i < costs.length; i++) costs[i] += costs[i - 1];
    for (const diagnostic of diagnostics) if (diagnostic.severity === "warning") {
      const group2 = diagnosticChanges.get(diagnostic) || [];
      if (group2.some((change) => {
        const low = Math.max(0, change.ss - 80), high = Math.min(a.length, change.se + 80);
        return (costs[high + 1] - costs[low]) / Math.max(high - low, Math.min(b.length, change.te + 80) - Math.max(0, change.ts - 80), 1) > ALIGNMENT_POLICY.ratio;
      })) {
        diagnostic.severity = "error";
        diagnostic.type = "unreliable_region";
        diagnostic.reasonCodes = [.../* @__PURE__ */ new Set([...diagnostic.reasonCodes || [], "local_ratio"])];
        diagnostic.message = "\u9644\u8FD1\u8BC6\u522B\u5DEE\u5F02\u8FC7\u4E8E\u5BC6\u96C6\uFF0C\u65E0\u6CD5\u53EF\u9760\u5173\u8054";
      }
    }
  }
  const blocked = diagnostics.some((d) => d.severity === "error");
  const starts = new Int32Array(b.length).fill(-1), ends = new Int32Array(b.length).fill(-1);
  const place = (index, start, end) => {
    if (index < 0 || index >= b.length) return;
    starts[index] = starts[index] < 0 ? start : Math.min(starts[index], start);
    ends[index] = Math.max(ends[index], end);
  };
  if (exact) for (let i = 0; i < b.length; i++) place(i, i, i + 1);
  else if (!blocked) {
    for (const op of path) if (op.equal) place(op.ts, op.ss, op.se);
    for (const change of differences(path)) {
      const start = Math.min(change.ss, a.length - 1), end = Math.max(start + 1, change.se);
      if (change.ts === change.te) {
        place(change.ts - 1, start, end);
        place(change.ts, start, end);
      } else for (let i = change.ts; i < change.te; i++) place(i, start, end);
    }
  }
  let cursor = 0;
  const mappings = blocked ? [] : cues.map((cue, index) => {
    const range = cueRanges[index];
    while (cursor < subtitle.offsets.length && subtitle.offsets[cursor].end <= range.start) cursor++;
    let end = cursor;
    while (end < subtitle.offsets.length && subtitle.offsets[end].start < range.end) end++;
    let startS = a.length, endS = 0;
    for (let i = cursor; i < end; i++) if (starts[i] >= 0) {
      startS = Math.min(startS, starts[i]);
      endS = Math.max(endS, ends[i]);
    }
    if (!endS) {
      const near = Math.min(cursor, Math.max(0, b.length - 1));
      startS = Math.max(0, starts[near]);
      endS = Math.max(startS + 1, ends[near]);
    }
    const original = rawRange(source, startS, endS, sourceText.length);
    original.end += sourceText.slice(original.end).match(/^[\p{P}]+/u)?.[0].length || 0;
    if (startS === 0) original.start = 0;
    const sourceRefs = refsFor(doc, original.start, original.end);
    return { subtitleId: cue.id, sourceStart: original.start, sourceEnd: original.end, sourceRefs, associationType: diagnostics.some((d) => d.subtitleRefs.includes(cue.id)) ? "aligned" : "exact", diagnosticIds: diagnostics.filter((d) => d.subtitleRefs.includes(cue.id)).map((d) => d.id) };
  });
  const covered = new Set(mappings.flatMap((m) => m.sourceRefs));
  if (!blocked && doc.units.some((unit) => !covered.has(unit.id))) {
    const missing = doc.units.filter((unit) => !covered.has(unit.id));
    const meaningful = missing.filter((unit) => /[^\p{P}\p{Z}\s]/u.test(sourceText.slice(unit.start, unit.end)));
    if (meaningful.length) addDiagnostic("uncovered_source", "error", 0, a.length, 0, b.length, "\u539F\u6587\u5B58\u5728\u672A\u80FD\u53EF\u9760\u5173\u8054\u7684\u6BB5\u843D");
    else for (const unit of missing) {
      const near = mappings.find((m) => m.sourceEnd >= unit.start) || mappings.at(-1);
      if (near) near.sourceRefs = doc.units.filter((u) => near.sourceRefs.includes(u.id) || u.id === unit.id).map((u) => u.id);
    }
  }
  const result = {
    alignmentVersion: ALIGNMENT_VERSION,
    alignmentStatus: diagnostics.some((d) => d.severity === "error") ? "blocked" : exact ? "exact" : "aligned",
    mappings,
    diagnostics,
    summary: { normalizedDifferences: exact && sourceText !== subtitleText ? 1 : 0, recognitionDifferences: diagnostics.filter((d) => d.severity === "warning").length, blockingIssues: diagnostics.filter((d) => d.severity === "error").length }
  };
  const size = a.length + b.length;
  if (size <= 5e5) {
    while (cache.size && (cache.size >= 4 || cacheSize + size > 1e6)) {
      const first = cache.keys().next().value;
      cacheSize -= cache.get(first).size;
      cache.delete(first);
    }
    cache.set(key, { result: clone(result), size });
    cacheSize += size;
  }
  return result;
}
function alignmentFailure(result) {
  const issues = result.diagnostics.filter((d) => d.severity === "error").map((d) => `${d.subtitleRefs.join("\u3001") || "\u5B57\u5E55"}\uFF1A${d.message}`);
  return Object.assign(new Error(issues.join("\n")), { statusCode: 422, issues, ...result });
}

// server/src/lib/batch-srt-legacy.mjs
var failure = (errors) => Object.assign(new Error(errors.join("\n")), { statusCode: 422, issues: errors });
function mapSrtToSourceLegacy(sourceText, cues, doc = sourceDocument(sourceText)) {
  const subtitleText = cues.map((c) => c.text).join("\n");
  let source = normalizeComparisonText(sourceText, { numbers: false });
  let subtitle = normalizeComparisonText(subtitleText, { numbers: false });
  const numericNormalization = source.text !== subtitle.text;
  if (numericNormalization) {
    source = normalizeComparisonText(sourceText);
    subtitle = normalizeComparisonText(subtitleText);
  }
  let rawCursor = 0;
  const cueRanges = cues.map((c) => {
    const start = rawCursor;
    rawCursor += c.text.length + 1;
    return { start, end: rawCursor - 1 };
  });
  if (!source.text || source.text !== subtitle.text) {
    const issues = ["\u539F\u6587\u4E0E SRT \u672A\u8986\u76D6\u540C\u4E00\u6BB5\u5B8C\u6574\u6545\u4E8B\uFF0C\u8BF7\u7EDF\u4E00\u68C0\u67E5\u4EE5\u4E0B\u9519\u5B57\u3001\u6F0F\u6BB5\u6216\u91CD\u590D\uFF1A"];
    let a = 0, b = 0;
    const excerpt = (text, offset) => {
      let start = Math.max(0, offset - 16);
      while (start > 0 && offset - start < 48 && !/[\s\p{P}]/u.test(text[start - 1])) start--;
      return text.slice(start, Math.max(start + 64, offset + 24)).replace(/\s+/g, " ") || "\u5DF2\u7ED3\u675F";
    };
    while ((a < source.text.length || b < subtitle.text.length) && issues.length <= 50) {
      if (source.text[a] === subtitle.text[b]) {
        a++;
        b++;
        continue;
      }
      const sourceOffset = source.offsets[a]?.start ?? sourceText.length;
      const subtitleOffset = subtitle.offsets[b]?.start ?? subtitleText.length;
      const cue = cues[cueRanges.findIndex((range) => range.end > subtitleOffset)] || cues.at(-1);
      issues.push(`${cue?.id || "\u5B57\u5E55"}\u9644\u8FD1\uFF1A\u539F\u6587\u300C${excerpt(sourceText, sourceOffset)}\u300D\uFF1B\u5B57\u5E55\u300C${excerpt(subtitleText, subtitleOffset)}\u300D`);
      let advance = null;
      for (let distance = 1; distance <= 128 && !advance; distance++) {
        for (let left = 0; left <= distance; left++) {
          const right = distance - left;
          const length = Math.min(8, source.text.length - a - left, subtitle.text.length - b - right);
          if (length > 0 && source.text.slice(a + left, a + left + length) === subtitle.text.slice(b + right, b + right + length)) {
            advance = [left, right];
            break;
          }
        }
      }
      if (!advance) break;
      a += advance[0];
      b += advance[1];
    }
    throw failure(issues);
  }
  let cursor = 0, unitCursor = 0;
  return cues.map((cue, index) => {
    const range = cueRanges[index];
    while (cursor < subtitle.offsets.length && subtitle.offsets[cursor].end <= range.start) cursor++;
    let endCursor = cursor;
    while (endCursor < subtitle.offsets.length && subtitle.offsets[endCursor].start < range.end) endCursor++;
    const start = cursor ? source.offsets[Math.min(cursor, source.offsets.length - 1)]?.start ?? 0 : 0;
    const end = endCursor > cursor ? Math.max(source.offsets[endCursor - 1].end, source.offsets[endCursor]?.start ?? sourceText.length) : start;
    while (unitCursor < doc.units.length && doc.units[unitCursor].end <= start) unitCursor++;
    const sourceRefs = [];
    for (let i = unitCursor; i < doc.units.length && doc.units[i].start < end; i++) {
      const unit = doc.units[i];
      const contentEnd = endCursor > cursor ? source.offsets[endCursor - 1].end : end;
      if (!numericNormalization || /[^\p{P}\p{Z}\s]/u.test(sourceText.slice(Math.max(start, unit.start), Math.min(contentEnd, unit.end))) || !/[^\p{P}\p{Z}\s]/u.test(sourceText.slice(unit.start, unit.end))) sourceRefs.push(unit.id);
    }
    if (!sourceRefs.length) sourceRefs.push(doc.units[unitCursor]?.id || doc.units.at(-1)?.id);
    return { ...cue, sourceStart: start, sourceEnd: end, sourceRefs };
  });
}

// server/src/lib/batch-srt-planner.mjs
var PLANNER_VERSION = 2;
var MAX_PLANNER_EDGES = 2e7;
var fail = (message) => {
  throw Object.assign(new Error(message), { statusCode: 422, issues: [message] });
};
function equalRanges(startMs, endMs, count = Math.ceil((endMs - startMs) / 14e3)) {
  if (count > 2e4) fail("\u65F6\u95F4\u8303\u56F4\u8FC7\u957F\uFF0C\u5355\u6B21\u6700\u591A\u89C4\u5212 20,000 \u4E2A\u955C\u5934");
  const base = Math.floor((endMs - startMs) / count), extra = (endMs - startMs) % count;
  return Array.from({ length: count }, (_, i) => {
    const start = startMs + base * i + Math.min(i, extra);
    return { startMs: start, endMs: start + base + (i < extra ? 1 : 0), durationMs: base + (i < extra ? 1 : 0) };
  });
}
function after(ends, value) {
  let l = 0, r = ends.length;
  while (l < r) {
    const m = l + r >>> 1;
    if (ends[m] <= value) l = m + 1;
    else r = m;
  }
  return l;
}
function rangeAssociations(cues, startMs, endMs, ends = cues.map((c) => c.endMs)) {
  const first = after(ends, startMs), overlapping = [];
  for (let i = first; i < cues.length && cues[i].startMs < endMs; i++) overlapping.push(cues[i]);
  const refs = overlapping.length ? overlapping : [cues[first - 1] || cues[0]];
  const speechRanges = overlapping.map((c) => ({ startMs: Math.max(startMs, c.startMs), endMs: Math.min(endMs, c.endMs), subtitleRef: c.id }));
  const silenceRanges = [];
  let cursor = startMs;
  for (const range of speechRanges) {
    if (range.startMs > cursor) silenceRanges.push({ startMs: cursor, endMs: range.startMs });
    cursor = range.endMs;
  }
  if (cursor < endMs) silenceRanges.push({ startMs: cursor, endMs });
  return { subtitleRefs: refs.map((c) => c.id), sourceRefs: [...new Set(refs.flatMap((c) => c.sourceRefs))], diagnosticIds: [...new Set(refs.flatMap((c) => c.diagnosticIds || []))], speechRanges, silenceRanges };
}
function planSrtRanges(sourceText, cues, { maxEdges = MAX_PLANNER_EDGES } = {}) {
  const output = [], ends = cues.map((c) => c.endMs);
  let edges = 0;
  const add = (ranges, kind, extra = {}) => ranges.forEach((r) => output.push({ ...r, kind, ...extra }));
  function solve(start, end, block2, withGrid = false) {
    const natural = /* @__PURE__ */ new Set([start, end, ...block2.flatMap((c) => [c.startMs, c.endMs]).filter((t) => t >= start && t <= end)]);
    const candidates = new Set(natural);
    if (withGrid) {
      const n = Math.max(Math.ceil((end - start) / 14e3), Math.round((end - start) / 1e4), 1);
      for (const r of equalRanges(start, end, n)) candidates.add(r.endMs);
    }
    const points = [...candidates].sort((a, b) => a - b);
    const sentenceEnds = new Set(block2.filter((c) => /[.!?。！？][”’"']*\s*$/.test(sourceText.slice(c.sourceStart, c.sourceEnd) + (sourceText.slice(c.sourceEnd).match(/^[.!?。！？][”’"']*/)?.[0] || ""))).map((c) => c.endMs));
    const cost = new Float64Array(points.length);
    cost.fill(Infinity);
    cost[0] = 0;
    const prev = new Int32Array(points.length);
    prev.fill(-1);
    const counts = new Int32Array(points.length), first = points.map((t) => after(ends, t));
    for (let j = 1; j < points.length; j++) for (let i = j - 1; i >= 0 && points[j] - points[i] <= 14e3; i--) {
      if (++edges > maxEdges) fail("\u5206\u955C\u89C4\u5212\u8D85\u8FC7\u8BA1\u7B97\u9884\u7B97\uFF0C\u8BF7\u6309\u7AE0\u8282\u5BFC\u5165");
      if (!Number.isFinite(cost[i])) continue;
      const d = points[j] - points[i], ci = first[i];
      if ((ci >= cues.length || cues[ci].startMs >= points[j]) && d < 2e3) continue;
      const edge = 1e6 + (d - 1e4) ** 2 + (d < 8e3 || d > 12e3 ? 1e8 : 0) + (d < 5e3 ? 1e9 : 0) + (!natural.has(points[j]) ? 25e6 : 0) - (sentenceEnds.has(points[j]) ? 5e5 : 0);
      const next = cost[i] + edge;
      if (next < cost[j] || next === cost[j] && counts[i] + 1 < counts[j]) {
        cost[j] = next;
        prev[j] = i;
        counts[j] = counts[i] + 1;
      }
    }
    if (prev.at(-1) < 0) return null;
    const ranges = [];
    for (let j = points.length - 1; j > 0; ) {
      const i = prev[j];
      ranges.push({ startMs: points[i], endMs: points[j], durationMs: points[j] - points[i] });
      j = i;
    }
    return ranges.reverse();
  }
  let blockStart = 0, block = [], cursor = 0;
  const flush = (end) => {
    if (end <= blockStart) return;
    if (!block.length) {
      add(equalRanges(blockStart, end), "hold");
      blockStart = end;
      return;
    }
    let ranges = solve(blockStart, end, block);
    if (!ranges || end - blockStart >= 1e4 && ranges.some((r) => r.durationMs < 5e3)) {
      const alternative = solve(blockStart, end, block, true);
      if (alternative && (!ranges || alternative.filter((r) => r.durationMs < 5e3).length < ranges.filter((r) => r.durationMs < 5e3).length)) ranges = alternative;
    }
    if (!ranges) fail("\u65E0\u6CD5\u5728 14 \u79D2\u9650\u5236\u5185\u5EFA\u7ACB\u53EF\u9760\u65F6\u95F4\u7EBF");
    add(ranges, "speech");
    block = [];
    blockStart = end;
  };
  for (const cue of cues) {
    if (cue.startMs - cursor >= 2e3) {
      flush(cursor);
      add(equalRanges(cursor, cue.startMs), "hold");
      blockStart = cue.startMs;
    }
    if (cue.endMs - cue.startMs > 14e3) {
      if (block.length) flush(cue.startMs);
      const parts = equalRanges(cue.startMs, cue.endMs);
      if (blockStart < cue.startMs) {
        if (parts[0].endMs - blockStart <= 14e3) {
          parts[0].startMs = blockStart;
          parts[0].durationMs = parts[0].endMs - blockStart;
        } else add(equalRanges(blockStart, cue.startMs), "hold");
      }
      parts.forEach((r, i) => add([r], "continuation", { part: i + 1, parts: parts.length }));
      blockStart = cue.endMs;
    } else block.push(cue);
    cursor = cue.endMs;
  }
  flush(cursor);
  if (output.length > 2e4) fail("\u5355\u6B21\u6700\u591A\u89C4\u5212 20,000 \u4E2A\u955C\u5934\uFF0C\u8BF7\u6309\u7AE0\u8282\u5BFC\u5165");
  return output.map((r) => ({ ...r, ...rangeAssociations(cues, r.startMs, r.endMs, ends) }));
}

// server/src/lib/batch-srt-contract.mjs
var MAX_SRT_SHOT_MS = 14e3;
var MAX_SRT_BYTES = 2 * 1024 * 1024;
var canonicalJson = (value) => JSON.stringify(value, (_key, item) => item && typeof item === "object" && !Array.isArray(item) ? Object.fromEntries(Object.keys(item).sort().map((key) => [key, item[key]])) : item);
var failure2 = (errors) => Object.assign(new Error(errors.join("\n")), { statusCode: 422, issues: errors });
function normalizeSourceMode(value) {
  if (value == null || value === "" || value === "text") return "text";
  if (value === "srt") return "srt";
  throw failure2(["\u5206\u955C\u6A21\u5F0F\u65E0\u6548"]);
}
function inputVersion(sourceText, sourceMode = "text", srtText = "") {
  return sourceDocument(JSON.stringify([normalizeSourceMode(sourceMode), sourceText, sourceMode === "srt" ? srtText : ""])).version;
}
var timestamp = (value) => {
  const m = /^(\d{2,}):([0-5]\d):([0-5]\d)[,.](\d{3})$/.exec(value);
  return m ? ((Number(m[1]) * 60 + Number(m[2])) * 60 + Number(m[3])) * 1e3 + Number(m[4]) : NaN;
};
function parseSrt(value) {
  const raw = String(value ?? "");
  const errors = [];
  if (new TextEncoder().encode(raw).length > MAX_SRT_BYTES) throw failure2(["SRT \u6587\u4EF6\u4E0D\u80FD\u8D85\u8FC7 2 MB"]);
  if (raw.includes("\uFFFD")) errors.push("SRT \u5B58\u5728\u65E0\u6CD5\u8BC6\u522B\u7684\u5B57\u7B26\uFF0C\u8BF7\u4F7F\u7528 UTF-8 \u7F16\u7801");
  const blocks = raw.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").trim().split(/\n[ \t]*\n/);
  const cues = [];
  let previousEnd = 0;
  for (const [index, block] of blocks.entries()) {
    const lines = block.trim().split("\n");
    const label2 = `\u5B57\u5E55\u7B2C ${index + 1} \u6761`;
    if (!/^\d+$/.test(lines[0] || "")) {
      errors.push(`${label2}\uFF1A\u7F3A\u5C11\u6570\u5B57\u7F16\u53F7`);
      continue;
    }
    const times = /^\s*(\S+)\s*-->\s*(\S+)\s*$/.exec(lines[1] || "");
    const startMs = times ? timestamp(times[1]) : NaN;
    const endMs = times ? timestamp(times[2]) : NaN;
    const text = lines.slice(2).join("\n").trim();
    if (!Number.isSafeInteger(startMs) || !Number.isSafeInteger(endMs)) errors.push(`${label2}\uFF1A\u65F6\u95F4\u683C\u5F0F\u65E0\u6548`);
    else {
      if (endMs <= startMs) errors.push(`${label2}\uFF1A\u7ED3\u675F\u65F6\u95F4\u5FC5\u987B\u665A\u4E8E\u5F00\u59CB\u65F6\u95F4`);
      if (startMs < previousEnd) errors.push(`${label2}\uFF1A\u65F6\u95F4\u5012\u7F6E\u6216\u4E0E\u524D\u4E00\u6761\u5B57\u5E55\u91CD\u53E0`);
      previousEnd = Math.max(previousEnd, endMs);
    }
    if (!text) errors.push(`${label2}\uFF1A\u5185\u5BB9\u4E0D\u80FD\u4E3A\u7A7A`);
    cues.push({ id: `S${String(index + 1).padStart(6, "0")}`, originalNumber: lines[0], startMs, endMs, text });
  }
  if (!raw.trim()) errors.push("\u8BF7\u5BFC\u5165\u6216\u7C98\u8D34 SRT \u5B57\u5E55");
  if (errors.length) throw failure2(errors);
  return cues;
}
function generationSeconds(durationMs) {
  if (!Number.isSafeInteger(durationMs) || durationMs <= 0 || durationMs > MAX_SRT_SHOT_MS) throw failure2(["SRT \u5355\u4E2A\u5206\u955C\u65F6\u957F\u5FC5\u987B\u5927\u4E8E 0 \u4E14\u4E0D\u8D85\u8FC7 14 \u79D2"]);
  return Math.max(5, Math.ceil(durationMs / 1e3));
}
function pieces(startMs, endMs) {
  const duration = endMs - startMs;
  const count = Math.ceil(duration / MAX_SRT_SHOT_MS);
  if (count > 2e4) throw failure2(["\u65F6\u95F4\u8303\u56F4\u8FC7\u957F\uFF0C\u5355\u6B21\u6700\u591A\u89C4\u5212 20,000 \u4E2A\u955C\u5934\uFF0C\u8BF7\u6309\u7AE0\u8282\u5BFC\u5165"]);
  const base = Math.floor(duration / count), extra = duration % count;
  const result = [];
  for (let i = 0, start = startMs; i < count; i++) {
    const end = start + base + (i < extra ? 1 : 0);
    result.push({ startMs: start, endMs: end, durationMs: end - start });
    start = end;
  }
  return result;
}
var timelineCache = /* @__PURE__ */ new Map();
var cachedCharacters = 0;
function buildSrtTimeline(sourceText, srtText, options = {}) {
  const key = JSON.stringify([sourceText, srtText, options.alignmentVersion ?? ALIGNMENT_VERSION, options.plannerVersion ?? PLANNER_VERSION]);
  if (timelineCache.has(key)) {
    const hit = timelineCache.get(key);
    timelineCache.delete(key);
    timelineCache.set(key, hit);
    return structuredClone(hit);
  }
  const timeline = buildTimelineUncached(sourceText, srtText, options);
  if (key.length <= 1e6) {
    while (timelineCache.size >= 4 || cachedCharacters + key.length > 2e6) {
      const first = timelineCache.keys().next().value;
      cachedCharacters -= first.length;
      timelineCache.delete(first);
    }
    timelineCache.set(key, structuredClone(timeline));
    cachedCharacters += key.length;
  }
  return timeline;
}
function buildTimelineUncached(sourceText, srtText, options = {}) {
  const doc = sourceDocument(sourceText);
  const alignmentVersion = options.alignmentVersion ?? ALIGNMENT_VERSION;
  const plannerVersion = options.plannerVersion ?? PLANNER_VERSION;
  if (![1, PLANNER_VERSION].includes(plannerVersion)) throw failure2(["\u4E0D\u652F\u6301\u7684\u5206\u955C\u89C4\u5212\u7248\u672C\uFF0C\u8BF7\u66F4\u65B0\u5E94\u7528"]);
  if (![1, ALIGNMENT_VERSION].includes(alignmentVersion)) throw failure2(["\u4E0D\u652F\u6301\u7684\u5B57\u5E55\u5173\u8054\u7248\u672C\uFF0C\u8BF7\u66F4\u65B0\u5E94\u7528"]);
  const parsed = parseSrt(srtText);
  const alignment = alignmentVersion === 1 ? null : alignSrtToSource(sourceText, parsed, doc);
  if (alignment?.alignmentStatus === "blocked") throw alignmentFailure(alignment);
  const cues = alignment ? parsed.map((cue, index) => ({ ...cue, ...alignment.mappings[index] })) : mapSrtToSourceLegacy(sourceText, parsed, doc);
  const shots = [];
  let pending = null, cursor = 0;
  const flush = () => {
    if (pending) {
      shots.push(pending);
      pending = null;
    }
  };
  for (const [index, cue] of (plannerVersion === 1 ? cues : []).entries()) {
    if (cue.startMs > cursor) {
      flush();
      const reference = cues[index - 1] || cue;
      for (const range of pieces(cursor, cue.startMs)) shots.push({ ...range, kind: "hold", subtitleRefs: [reference.id], sourceRefs: [...reference.sourceRefs], diagnosticIds: [...reference.diagnosticIds || []] });
    }
    const parts = pieces(cue.startMs, cue.endMs);
    if (parts.length > 1) {
      flush();
      parts.forEach((range, i) => shots.push({ ...range, kind: "continuation", part: i + 1, parts: parts.length, subtitleRefs: [cue.id], sourceRefs: [...cue.sourceRefs], diagnosticIds: [...cue.diagnosticIds || []] }));
    } else {
      if (pending && cue.endMs - pending.startMs > MAX_SRT_SHOT_MS) flush();
      if (!pending) pending = { ...parts[0], kind: "speech", subtitleRefs: [], sourceRefs: [] };
      pending.endMs = cue.endMs;
      pending.durationMs = pending.endMs - pending.startMs;
      pending.subtitleRefs.push(cue.id);
      pending.sourceRefs = [.../* @__PURE__ */ new Set([...pending.sourceRefs, ...cue.sourceRefs])];
      pending.diagnosticIds = [.../* @__PURE__ */ new Set([...pending.diagnosticIds || [], ...cue.diagnosticIds || []])];
      if (pending.durationMs >= 6e3 && /[。！？.!?][”’"']*\s*$/.test(alignment ? sourceText.slice(cue.sourceStart, cue.sourceEnd + (sourceText.slice(cue.sourceEnd).match(/^[。！？.!?][”’"']*/)?.[0].length || 0)) : cue.text)) flush();
    }
    cursor = cue.endMs;
  }
  flush();
  if (plannerVersion === PLANNER_VERSION) {
    shots.push(...planSrtRanges(sourceText, cues));
    cursor = cues.at(-1).endMs;
  }
  if (shots.length > 2e4) throw failure2(["\u5355\u6B21\u6700\u591A\u89C4\u5212 20,000 \u4E2A\u955C\u5934\uFF0C\u8BF7\u6309\u7AE0\u8282\u5BFC\u5165"]);
  const input = inputVersion(sourceText, "srt", srtText);
  const legacyVersion = alignment ? `srt-v${alignmentVersion}-${input}-${alignmentFingerprint(JSON.stringify(alignment.mappings))}` : input;
  const version = plannerVersion === 1 ? legacyVersion : `${legacyVersion}-p${plannerVersion}-${alignmentFingerprint(JSON.stringify(shots))}`;
  shots.forEach((shot, i) => Object.assign(shot, { id: `${version}-shot-${i + 1}`, videoDurationSeconds: generationSeconds(shot.durationMs) }));
  assertCoverage(doc, shots);
  return { sourceMode: "srt", srtText, inputVersion: input, timelineVersion: version, plannerVersion, protocolVersion: plannerVersion === 2 ? 2 : 1, durationMs: cursor, cues, shots, ...alignment ? alignment : {} };
}
var cutSignature = (shots) => shots.map((s) => [s.startMs, s.endMs, s.durationMs, s.subtitleRefs, s.sourceRefs]);
function refreshSrtPlanTiming(plan, timeline = buildSrtTimeline(plan.sourceText, plan.srtText, { alignmentVersion: plan.alignmentVersion ?? 1, plannerVersion: plan.plannerVersion ?? 1 })) {
  if (plan.plannerVersion !== 2) return plan;
  plan.baseTimelineVersion = timeline.timelineVersion;
  const actual = JSON.stringify(cutSignature(plan.shots)), automatic = JSON.stringify(cutSignature(timeline.shots));
  plan.timelineVersion = actual === automatic ? timeline.timelineVersion : `${timeline.timelineVersion}-edit-${alignmentFingerprint(actual)}`;
  return plan;
}
function assertSrtPlan(sourceText, plan, input) {
  const mode = normalizeSourceMode(input?.sourceMode ?? plan?.sourceMode);
  if (mode !== "srt") {
    if (plan?.sourceMode === "srt") throw failure2(["\u6765\u6E90\u6A21\u5F0F\u5DF2\u6539\u53D8\uFF0C\u8BF7\u91CD\u65B0\u89C4\u5212"]);
    return;
  }
  if (plan?.sourceMode !== "srt") throw failure2(["SRT \u6A21\u5F0F\u7F3A\u5C11\u65F6\u95F4\u89C4\u5212"]);
  if (input?.alignmentVersion != null && input.alignmentVersion !== (plan.alignmentVersion ?? 1)) throw failure2(["\u5B57\u5E55\u5173\u8054\u7248\u672C\u4E0E\u8F93\u5165\u5FEB\u7167\u4E0D\u4E00\u81F4\uFF0C\u8BF7\u91CD\u65B0\u89C4\u5212"]);
  if (plan.sourceText !== sourceText || plan.sourceVersion !== sourceDocument(sourceText).version) throw failure2(["\u539F\u6587\u6765\u6E90\u5DF2\u6539\u53D8\uFF0C\u8BF7\u91CD\u65B0\u89C4\u5212"]);
  const srtText = input?.srtText ?? plan.srtText;
  if (input?.plannerVersion != null && input.plannerVersion !== (plan.plannerVersion ?? 1)) throw failure2(["\u5206\u955C\u89C4\u5212\u7248\u672C\u4E0E\u8F93\u5165\u5FEB\u7167\u4E0D\u4E00\u81F4"]);
  const timeline = buildSrtTimeline(sourceText, srtText, { alignmentVersion: plan.alignmentVersion ?? 1, plannerVersion: plan.plannerVersion ?? 1 });
  if (!Array.isArray(plan.shots) || !plan.shots.length) throw failure2(["\u5206\u955C\u8BA1\u5212\u4E3A\u7A7A"]);
  if (plan.shots.some((s) => typeof s.id !== "string" || !s.id.trim() || s.id.length > 256) || new Set(plan.shots.map((s) => s.id)).size !== plan.shots.length) throw failure2(["\u5206\u955C\u8EAB\u4EFD\u65E0\u6548\u6216\u91CD\u590D"]);
  const expectedVersion = plan.plannerVersion === 2 ? refreshSrtPlanTiming({ ...plan }, timeline).timelineVersion : timeline.timelineVersion;
  if (plan.timelineVersion !== expectedVersion || plan.baseTimelineVersion && plan.baseTimelineVersion !== timeline.timelineVersion || plan.srtText !== srtText) throw failure2(["SRT \u6765\u6E90\u6216\u526A\u8F91\u65F6\u95F4\u7248\u672C\u5DF2\u6539\u53D8\uFF0C\u8BF7\u91CD\u65B0\u89C4\u5212"]);
  if (plan.alignmentVersion === ALIGNMENT_VERSION && canonicalJson(alignmentMetadata(plan)) !== canonicalJson(alignmentMetadata(timeline))) throw failure2(["\u5B57\u5E55\u5173\u8054\u8BB0\u5F55\u4E0E\u6765\u6E90\u4E0D\u4E00\u81F4\uFF0C\u8BF7\u91CD\u65B0\u89C4\u5212"]);
  let cursor = 0, cueCursor = 0;
  for (const shot of plan.shots || []) {
    generationSeconds(shot.durationMs);
    if (shot.startMs !== cursor || shot.endMs - shot.startMs !== shot.durationMs) throw failure2(["\u5206\u955C\u65F6\u95F4\u7EBF\u5FC5\u987B\u8FDE\u7EED\u3001\u65E0\u91CD\u53E0\u4E14\u65F6\u957F\u51C6\u786E"]);
    while (cueCursor < timeline.cues.length && timeline.cues[cueCursor].endMs <= shot.startMs) cueCursor++;
    const overlaps = [];
    for (let i = cueCursor; i < timeline.cues.length && timeline.cues[i].startMs < shot.endMs; i++) overlaps.push(timeline.cues[i]);
    const hold = !overlaps.length;
    const expected = hold ? [timeline.cues[cueCursor - 1] || timeline.cues[0]] : overlaps;
    const subtitleRefs = expected.map((c) => c.id);
    const sourceRefs = [...new Set(expected.flatMap((c) => c.sourceRefs))];
    if (JSON.stringify(shot.subtitleRefs) !== JSON.stringify(subtitleRefs) || JSON.stringify(shot.sourceRefs) !== JSON.stringify(sourceRefs)) throw failure2(["\u955C\u5934\u7684\u5B57\u5E55\u6216\u539F\u6587\u5F15\u7528\u4E0E\u65F6\u95F4\u8303\u56F4\u4E0D\u4E00\u81F4"]);
    if (plan.alignmentVersion === ALIGNMENT_VERSION && JSON.stringify(shot.diagnosticIds || []) !== JSON.stringify([...new Set(expected.flatMap((c) => c.diagnosticIds || []))])) throw failure2(["\u955C\u5934\u7684\u8BC6\u522B\u5DEE\u5F02\u8BB0\u5F55\u4E0E\u6765\u6E90\u4E0D\u4E00\u81F4"]);
    if (shot.videoDurationSeconds !== generationSeconds(shot.durationMs)) throw failure2(["\u89C6\u9891\u751F\u6210\u65F6\u957F\u4E0E\u5206\u955C\u65F6\u95F4\u4E0D\u4E00\u81F4"]);
    if (plan.plannerVersion === 2) {
      const associations = rangeAssociations(timeline.cues, shot.startMs, shot.endMs);
      if (["speechRanges", "silenceRanges"].some((key) => canonicalJson(shot[key]) !== canonicalJson(associations[key]))) throw failure2(["\u955C\u5934\u5185\u7684\u6717\u8BFB\u6216\u505C\u987F\u533A\u95F4\u4E0E\u5B57\u5E55\u4E0D\u4E00\u81F4"]);
    }
    cursor = shot.endMs;
  }
  if (!plan.shots?.length || cursor !== timeline.durationMs) throw failure2(["\u5206\u955C\u672A\u5B8C\u6574\u8986\u76D6 SRT \u65F6\u95F4\u7EBF"]);
  assertCoverage(sourceDocument(sourceText), plan.shots);
  return timeline;
}
function alignmentMetadata(timeline) {
  if (!timeline?.alignmentVersion) return {};
  return { alignmentVersion: timeline.alignmentVersion, alignmentStatus: timeline.alignmentStatus, mappings: timeline.mappings, diagnostics: timeline.diagnostics, summary: timeline.summary };
}

// server/src/lib/batch-source-contract.mjs
function sourceDocument(value) {
  const text = String(value ?? "");
  let hash = 2166136261;
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619);
  const units = [];
  for (const match of text.matchAll(/[^。！？.!?\r\n]+(?:[。！？.!?]+[”’"']*|(?=\r|\n|$))|[。！？.!?]+/gu)) {
    if (!match[0].trim()) continue;
    for (let start = match.index; start < match.index + match[0].length; ) {
      let end = Math.min(start + 500, match.index + match[0].length);
      if (end < match.index + match[0].length && /[\uD800-\uDBFF]/.test(text[end - 1])) end--;
      units.push({ id: `U${String(units.length + 1).padStart(6, "0")}`, start, end });
      start = end;
    }
  }
  return { version: `src-${(hash >>> 0).toString(16)}-${text.length}`, text, units };
}
var indexes = /* @__PURE__ */ new WeakMap();
function indexFor(doc) {
  if (!indexes.has(doc)) indexes.set(doc, new Map(doc.units.map((u, position) => [u.id, { ...u, position }])));
  return indexes.get(doc);
}
function sourceIds(value) {
  return [...new Set(String(value || "").match(/U\d{6}/g) || [])];
}
function numberedText(value, marker = "\u5206\u955C") {
  const firstField = marker === "\u955C\u5934" ? "(?:\u955C\u5934ID|\u955C\u5934\u6587\u6848)" : "(?:\u65F6\u95F4|\u955C\u5934\u6587\u6848)";
  const normalized = String(value || "").replace(/\r\n?/g, "\n").replace(new RegExp(`(^|\\n)\\s*${marker}\\s*(\\d+)\\s*[\uFF1A:]?\\s*(?=${firstField}\\s*[\uFF1A:])`, "g"), "$1" + marker + "$2\n");
  return [...normalized.matchAll(new RegExp(`(?:^|\\n)\\s*${marker}\\s*(\\d+)\\s*[\uFF1A:]?\\s*\\n([\\s\\S]*?)(?=\\n\\s*${marker}\\s*\\d+\\s*[\uFF1A:]?\\s*\\n|$)`, "g"))].map((m) => ({ order: Number(m[1]), body: m[2].trim() }));
}
function field(body, name) {
  return String(body || "").match(new RegExp(`^${name}\\s*[\uFF1A:]\\s*(.*)$`, "m"))?.[1]?.trim() || "";
}
function references(body) {
  return sourceIds(field(body, "\u539F\u6587\u5F15\u7528"));
}
function coverage(doc, shots) {
  const known = new Set(doc.units.map((u) => u.id));
  const seen = /* @__PURE__ */ new Set();
  const shared = /* @__PURE__ */ new Set();
  const errors = [];
  let previous = -1;
  const shotIds = /* @__PURE__ */ new Set();
  for (const shot of shots || []) {
    if (!shot.id || shotIds.has(shot.id)) errors.push("\u955C\u5934\u8EAB\u4EFD\u7F3A\u5931\u6216\u91CD\u590D");
    shotIds.add(shot.id);
    const refs = shot.sourceRefs || [];
    if (!refs.length) errors.push("\u5B58\u5728\u672A\u5173\u8054\u539F\u6587\u7684\u5206\u955C");
    const positions = refs.map((id2) => indexFor(doc).get(id2)?.position ?? -1);
    if (positions.some((p, i) => i && p !== positions[i - 1] + 1)) errors.push("\u6BCF\u955C\u539F\u6587\u5FC5\u987B\u8FDE\u7EED\u4E14\u6309\u987A\u5E8F\u6392\u5217");
    if (positions.length && positions[0] < previous) errors.push("\u5206\u955C\u539F\u6587\u987A\u5E8F\u5012\u7F6E");
    if (positions.length) previous = positions[0];
    for (const id2 of refs) {
      if (!known.has(id2)) errors.push(`\u65E0\u6548\u539F\u6587\u5F15\u7528 ${id2}`);
      if (seen.has(id2)) shared.add(id2);
      seen.add(id2);
    }
  }
  const missing = doc.units.filter((u) => !seen.has(u.id)).map((u) => u.id);
  const weight = (u) => doc.text.slice(u.start, u.end).replace(/\s/g, "").length;
  const total = doc.units.reduce((n, u) => n + weight(u), 0);
  const covered = doc.units.filter((u) => seen.has(u.id)).reduce((n, u) => n + weight(u), 0);
  return { percent: total ? Math.floor(100 * covered / total) : 0, missing, shared: [...shared], errors: [...new Set(errors)] };
}
function assertCoverage(doc, shots) {
  const result = coverage(doc, shots);
  if (result.errors.length || result.missing.length) throw new Error([...result.errors, result.missing.length ? `\u539F\u6587\u672A\u5B8C\u6574\u8986\u76D6\uFF1A${result.missing.slice(0, 8).join("\u3001")}` : ""].filter(Boolean).join("\uFF1B"));
  return result;
}
function draftPlan(doc, output, version) {
  const blocks = numberedText(output);
  if (!blocks.length || blocks.some((b, i) => b.order !== i + 1)) throw new Error("\u5206\u955C\u7F16\u53F7\u5FC5\u987B\u8FDE\u7EED\uFF0C\u4E0D\u80FD\u7F3A\u5931\u6216\u91CD\u590D");
  const planVersion = version || `plan-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
  const shots = blocks.map((b, i) => ({ id: `${planVersion}-${i + 1}`, sourceRefs: references(b.body), script: b.body, review: { status: "PENDING", findings: [] } }));
  assertCoverage(doc, shots);
  return { version: planVersion, sourceVersion: doc.version, sourceText: doc.text, status: "DRAFT", shots };
}
function planOutput(plan) {
  return plan.shots.map((s, i) => `\u5206\u955C${i + 1}
${s.script.replace(/^(?:镜头ID|原文引用|时间元数据)\s*[：:].*(?:\n|$)/gm, "").trim()}
\u955C\u5934ID\uFF1A${s.id}
\u539F\u6587\u5F15\u7528\uFF1A${s.sourceRefs.join("\u3001")}${plan.sourceMode === "srt" ? "\n\u65F6\u95F4\u5143\u6570\u636E\uFF1A" + JSON.stringify({ startMs: s.startMs, endMs: s.endMs, durationMs: s.durationMs, subtitleRefs: s.subtitleRefs, videoDurationSeconds: s.videoDurationSeconds, kind: s.kind, speechRanges: s.speechRanges, silenceRanges: s.silenceRanges, fallbackReason: s.fallbackReason, diagnosticIds: s.diagnosticIds || [] }) : ""}`).join("\n\n");
}
function assertLocked(source, plan, input) {
  if (!plan || plan.status !== "LOCKED") throw new Error("\u8BF7\u5148\u6838\u5BF9\u539F\u6587\u5E76\u786E\u8BA4\u9501\u5B9A\u5206\u955C\u89C4\u5212");
  const doc = sourceDocument(source);
  if (plan.sourceText !== doc.text || plan.sourceVersion !== doc.version) throw new Error("\u6765\u6E90\u5DF2\u53D8\u66F4\uFF0C\u8BF7\u91CD\u65B0\u89C4\u5212");
  assertCoverage(doc, plan.shots);
  assertSrtPlan(source, plan, input);
  return doc;
}
function validateProductionIds(output, shots) {
  const blocks = numberedText(output, "\u955C\u5934");
  const ids = blocks.map((b) => field(b.body, "\u955C\u5934ID"));
  if (ids.length !== shots.length || ids.some((id2, i) => id2 !== shots[i].id)) throw new Error("\u5236\u4F5C\u8D44\u6599\u955C\u5934\u8EAB\u4EFD\u3001\u6570\u91CF\u6216\u987A\u5E8F\u4E0E\u9501\u5B9A\u89C4\u5212\u4E0D\u4E00\u81F4");
  return blocks;
}

// server/src/lib/image-reference-policy.mjs
var BATCH_REFERENCE_LIMIT = 8;
var BATCH_REFERENCE_MAX_BYTES = 512 * 1024;
var BATCH_REFERENCE_TOTAL_BYTES = BATCH_REFERENCE_LIMIT * BATCH_REFERENCE_MAX_BYTES;

// server/src/lib/image-request-validation.mjs
var MAX_REFERENCE_DATA_LENGTH = 6 * 1024 * 1024;
var IMAGE_PROMPT_MAX_LENGTH = 4e3;

// server/src/services/batch-image-production.service.js
var IMAGE_LAYOUT_MODES = Object.freeze(["four-panel", "single-image"]);
var videoVoiceOrMusic = "\u80CC\u666F\u97F3\u4E50|\u97F3\u4E50(?!\u5385|\u6559\u5BA4|\u5B66\u6821|\u5B66\u9662|\u5DE5\u4F5C\u5BA4|\u6392\u7EC3\u5BA4|\u5BB6|\u5267\u9662|\u76D2)|\u5BF9\u53E3\u578B(?:\u52A8\u4F5C)?|\u4EBA\u7269\u58F0\u97F3|\u4EBA\u7269\u8BF4\u8BDD|\u89D2\u8272\u8BF4\u8BDD|\u8BF4\u51FA|\u8BF4\u8BDD|\u8BF4\u9053|\u5F00\u53E3(?!\u5904|\u90E8\u4F4D|\u4F4D\u7F6E|\u8FB9\u7F18|\u65B9\u5411|\u671D\u5411)|\u8BB2\u8BDD|\u4EA4\u8C08|\u8C08\u8BDD\u58F0|\u5BF9\u8BDD|\u5BF9\u767D|\u65C1\u767D|\u53F0\u8BCD|\u914D\u97F3|\u5531\u6B4C|\u5531\u8BCD|\u54FC\u5531|\u914D\u4E50|\u4EBA\u58F0|\u6717\u8BFB|\u72EC\u767D";
var silentTarget = `(?:(?:\u4EFB\u4F55|\u4E00\u5207|\u6240\u6709)\\s*)?(?:(?:\u4EBA\u7269|\u89D2\u8272)(?:\u7684)?\\s*)?(?:${videoVoiceOrMusic})`;
var silentPrefix = "(?:\u4E0D(?:\u4E3B\u52A8)?(?:\u51FA\u73B0|\u5305\u542B|\u52A0\u5165|\u6DFB\u52A0|\u64AD\u653E|\u4F7F\u7528|\u63D0\u4F9B|\u5B89\u6392|\u751F\u6210|\u9700\u8981|\u5141\u8BB8)|\u6CA1\u6709|\u4E0D\u542B|\u65E0\u9700|\u7981\u6B62|\u4E25\u7981|\u907F\u514D|\u4E0D\u5F97|\u4E0D\u8981|\u4E0D\u80FD|\u4E0D\u4F1A|\u4E0D\u5E94\u5F53|\u4E0D\u5E94|\u4E0D\u53EF|\u4E0D|\u65E0)";
var silentList = `${silentTarget}(?:\\s*(?:\u3001|\uFF0C|,|\u548C|\u4E0E|\u53CA|\u6216|\u4EE5\u53CA)\\s*${silentTarget})*`;
function assertSilentVideoPrompt(prompt) {
  let remaining = String(prompt || "");
  remaining = remaining.replace(/(?:对话|交谈|谈话)(?:已经|已)?结束(?:之后|以后|后)的(?:无声|静默|沉默|安静|沉寂)/g, (match) => " ".repeat(match.length));
  const maskConstraint = (match, offset, input) => {
    if (/(?:不|不要|没有|并非|不是|无需|不必)\s*$/.test(input.slice(0, offset))) return match;
    return " ".repeat(match.length);
  };
  remaining = remaining.replace(/非(?:任何)?人声/g, maskConstraint);
  remaining = remaining.replace(new RegExp(`${silentPrefix}\\s*(?:(?:\u51FA\u73B0|\u5305\u542B|\u52A0\u5165|\u6DFB\u52A0|\u64AD\u653E|\u4F7F\u7528|\u53D1\u51FA|\u8FDB\u884C|\u6709|\u8BA9)\\s*)?${silentList}`, "g"), maskConstraint);
  remaining = remaining.replace(new RegExp(`(?:${videoVoiceOrMusic})\\s*[\uFF1A:]\\s*(?:\u65E0|\u6CA1\u6709|\u4E0D\u9700\u8981)(?=\\s*(?:[\uFF0C,\u3002\uFF1B;\\n]|$))`, "g"), maskConstraint);
  const violation = remaining.match(new RegExp(videoVoiceOrMusic));
  if (violation) {
    throw new Error(`\u89C6\u9891\u63D0\u793A\u8BCD\u5305\u542B\u4EBA\u7269\u58F0\u97F3\u6216\u97F3\u4E50\u6307\u4EE4\uFF08${violation[0]}\uFF09\uFF1B\u8BF7\u4EC5\u5C06\u89C6\u9891\u63D0\u793A\u8BCD\u6539\u4E3A\u53EF\u89C1\u52A8\u4F5C\u3001\u73AF\u5883\u58F0\u548C\u52A8\u4F5C\u97F3\u6548\uFF0C\u539F\u6587\u5BF9\u767D\u53CA\u65C1\u767D\u4FDD\u7559\u5728\u955C\u5934\u6587\u6848\u3001\u8BED\u97F3\u5206\u955C\u4E2D`);
  }
}
var PRODUCTION_SHOT_FIELDS = Object.freeze(["\u955C\u5934\u6587\u6848", "\u56FE\u7247\u63D0\u793A\u8BCD", "\u89C6\u9891\u63D0\u793A\u8BCD", "\u666F\u522B", "\u8BED\u97F3\u5206\u955C", "\u97F3\u6548"]);
function productionShotField(body, name) {
  const match = String(body || "").match(new RegExp(`^[ \\t]*${name}[ \\t]*[\uFF1A:][ \\t]*`, "m"));
  if (!match) return "";
  return String(body).slice(match.index + match[0].length).split(/\n[ \t]*(?:镜头ID|原文引用|镜头文案|图片提示词|视频提示词|景别|语音分镜|音效|旁白)[ \t]*[：:]/)[0].trim();
}
function assertProductionShotFields(body, imageLayoutMode = null) {
  const missing = PRODUCTION_SHOT_FIELDS.filter((name) => !productionShotField(body, name));
  if (missing.length) throw new Error(`\u5236\u4F5C\u8D44\u6599\u955C\u5934\u5B57\u6BB5\u4E0D\u5B8C\u6574\uFF0C\u7F3A\u5C11\uFF1A${missing.join("\u3001")}`);
  const image = productionShotField(body, "\u56FE\u7247\u63D0\u793A\u8BCD");
  const positions = ["\u5DE6\u4E0A\u56FE\u7247", "\u53F3\u4E0A\u56FE\u7247", "\u5DE6\u4E0B\u56FE\u7247", "\u53F3\u4E0B\u56FE\u7247"].map((label2) => image.indexOf(label2));
  if (imageLayoutMode === "four-panel" && (!image.includes("\u7269\u7406\u7A7A\u95F4\u4F4D\u7F6E") || !image.includes("\u5206\u955C\u56FE\u7247\u5E03\u5C40") || positions.some((position, index) => position < 0 || index && position <= positions[index - 1]))) {
    throw new Error("\u56FE\u7247\u63D0\u793A\u8BCD\u672A\u6309\u56DB\u5BAB\u683C\u8F93\u51FA\uFF0C\u8BF7\u5305\u542B\u7269\u7406\u7A7A\u95F4\u4F4D\u7F6E\u3001\u5206\u955C\u56FE\u7247\u5E03\u5C40\uFF0C\u5E76\u4F9D\u6B21\u8865\u9F50\u5DE6\u4E0A\u56FE\u7247\u3001\u53F3\u4E0A\u56FE\u7247\u3001\u5DE6\u4E0B\u56FE\u7247\u3001\u53F3\u4E0B\u56FE\u7247");
  }
  if (imageLayoutMode === "single-image" && positions.every((position) => position >= 0)) throw new Error("\u56FE\u7247\u63D0\u793A\u8BCD\u4E0E\u5355\u5F20\u753B\u9762\u6A21\u5F0F\u4E0D\u4E00\u81F4\uFF0C\u8BF7\u53EA\u63CF\u8FF0\u4E00\u5F20\u5B8C\u6574\u753B\u9762");
}
var productionSectionNames = Object.freeze({
  shots: "\u955C\u5934",
  characters: "\u4EBA\u7269",
  locations: "\u573A\u666F"
});

// server/src/lib/replica-h3-prompt.mjs
var REPLICA_H3_FORMAT = "h3-fl2va";
var REPLICA_H3_PROMPT_LIMIT = 2e3;
var alignmentStart = "How the reference pictures align with the target video \u2014 Picture 1 (from Shot 1) aligns with the 0.00-second mark of the target video; Picture 2 (from Shot 1) aligns with the ";
var alignmentEnd = "-second mark of the target video.";
var visualField = "integrated_multimodal_description: [Shot 1] ";
var soundField = "overall_soundscape: ";
var noMusic = "non_diegetic_music: N/A";
var castMarkers = /<\/?(?:d|scenetrans|cutoff)\b[^>]*>|\(S\d+(?:\s*,\s*S\d+)*\)/iu;
var extraShots = /\[Shot\s+\d+\]|\b(?:camera|shot)\s+(?:cuts|transitions|switches)\s+to\b/iu;
var vocalSound = /\b(?:says?|speaks?|speaking|whispers?|shouts?|yells?|cries|screams?|sings?|chants?|laughs?|giggles?|grunts?|gasps?|sighs?|moans?|groans?|sobbing|voice[- ]?over|narration|lip[- ]?sync(?:ing)?)\b|\b(?:dialogue|spoken words|voices?|vocals?|conversation|chatter|laughter|breathing|panting|singing|(?:hums?|humming) a tune)\b|对白|旁白|说话|人声|对口型|唱歌/iu;
var musicCue = /\b(?:background music|music plays|musical score|soundtrack|(?:piano|guitar|radio|orchestra)\s+(?:plays|performs))\b|配乐|背景音乐/iu;
var soundMusic = /\b(?:music|melody|lyrics|vocals?|piano|guitar|orchestra|drumbeat|instrumental|song|score)\b/iu;
function validateReplicaH3Prompt(value, expectedDuration, { sourceTimed = false } = {}) {
  if (typeof value !== "string" || /[\x00-\x09\x0b\x0c\x0e-\x1f\u0085\u2028\u2029]/u.test(value)) {
    throw new Error("H3 \u89C6\u9891\u63D0\u793A\u8BCD\u987B\u4E3A\u591A\u884C\u6587\u672C\u3002");
  }
  const prompt = value.replace(/\r\n/g, "\n");
  if (prompt.length > REPLICA_H3_PROMPT_LIMIT) throw new Error(`H3 \u89C6\u9891\u63D0\u793A\u8BCD\u6700\u591A ${REPLICA_H3_PROMPT_LIMIT} \u5B57\u3002`);
  const [alignment, visualLine, soundLine, musicLine, ...extra] = prompt.split("\n\n");
  if (extra.length || ![alignment, visualLine, soundLine, musicLine].every((part) => part && !/[\r\n]/.test(part))) {
    throw new Error("H3 \u89C6\u9891\u63D0\u793A\u8BCD\u9700\u8981\u56DB\u6BB5\uFF0C\u6BB5\u843D\u4E4B\u95F4\u5404\u7559\u4E00\u4E2A\u7A7A\u884C\u3002");
  }
  const durationText = alignment.slice(alignmentStart.length, -alignmentEnd.length);
  const duration = Number(durationText);
  const validDuration = sourceTimed ? /^(?:[5-9]|1[0-5])\.\d{2}$/.test(durationText) && duration >= 5 && duration <= 15.08 : /^(?:[5-9]|1[0-5])\.00$/.test(durationText);
  if (!validDuration || alignment !== alignmentStart + durationText + alignmentEnd) {
    throw new Error("H3 \u9996\u5C3E\u5E27\u5BF9\u9F50\u53E5\u65E0\u6548\uFF0C\u987B\u4F7F\u7528 Shot 1\uFF0C\u9996\u5E27\u4E3A 0.00 \u79D2\uFF0C\u5C3E\u5E27\u987B\u4F7F\u7528\u4E24\u4F4D\u5C0F\u6570\u7684\u751F\u6210\u65F6\u957F\u3002");
  }
  if (expectedDuration !== void 0 && duration !== expectedDuration) {
    throw new Error(`H3 \u6587\u4EF6\u5C3E\u5E27\u987B\u4E0E\u751F\u6210\u65F6\u957F ${expectedDuration.toFixed(2)} \u79D2\u4E00\u81F4\u3002`);
  }
  if (!visualLine.startsWith(visualField) || !visualLine.slice(visualField.length).trim() || !soundLine.startsWith(soundField) || !soundLine.slice(soundField.length).trim() || musicLine !== noMusic) {
    throw new Error("H3 \u987B\u4F9D\u6B21\u586B\u5199\u5355\u955C\u753B\u9762\u3001\u73AF\u5883\u58F0\u548C\u914D\u4E50\u5B57\u6BB5\uFF0C\u914D\u4E50\u56FA\u5B9A\u586B\u5199 N/A\u3002");
  }
  const visual = visualLine.slice(visualField.length);
  const sound = soundLine.slice(soundField.length);
  if (extraShots.test(visual)) throw new Error("H3 \u9996\u5C3E\u5E27\u63D0\u793A\u8BCD\u53EA\u5141\u8BB8\u4E00\u6BB5\u8FDE\u7EED\u7684 [Shot 1]\u3002");
  const visualDescription = visual.replace(/"[^"]*"/g, "");
  if (castMarkers.test(prompt) || vocalSound.test(visualDescription) || vocalSound.test(sound) || musicCue.test(visualDescription) || musicCue.test(sound) || soundMusic.test(sound)) {
    throw new Error("H3 \u89C6\u9891\u53EA\u5141\u8BB8\u73AF\u5883\u58F0\u548C\u52A8\u4F5C\u97F3\u6548\uFF0C\u4EBA\u7269\u58F0\u97F3\u3001\u5BF9\u767D\u548C\u914D\u4E50\u987B\u79FB\u51FA\u63D0\u793A\u8BCD\u3002");
  }
  return prompt;
}

// server/src/lib/replica-video-timing.mjs
var REPLICA_SOURCE_TIMING = "source-retimed";
var REPLICA_OUTPUT_FPS = 30;
var H3_FPS = 24;
var REPLICA_PRESERVE_SPEED = "source-cropped";
function modelFramesFor(targetMs) {
  return 5 + 17 * Math.ceil((Math.max(124, Math.ceil(targetMs * H3_FPS / 1e3)) - 5) / 17);
}
function planReplicaVideoTiming(startMs, endMs, sourceStartMs = 0, mode) {
  const frame = (time) => Math.round((time - sourceStartMs) * REPLICA_OUTPUT_FPS / 1e3);
  const targetMs = endMs - startMs;
  const outputFrames = frame(endMs) - frame(startMs);
  return validateReplicaVideoTiming({
    targetMs,
    outputFrames,
    modelFrames: modelFramesFor(mode === REPLICA_PRESERVE_SPEED ? Math.max(targetMs, outputFrames * 1e3 / REPLICA_OUTPUT_FPS) : targetMs),
    ...mode === void 0 ? {} : { mode }
  });
}
function validateReplicaVideoTiming(timing) {
  const { targetMs, outputFrames, modelFrames, mode } = timing || {};
  if (mode !== void 0 && mode !== REPLICA_PRESERVE_SPEED) throw new Error("\u65E0\u6CD5\u8BC6\u522B\u590D\u523B\u89C6\u9891\u7684\u65F6\u5E8F\u6A21\u5F0F\u3002");
  if (!Number.isSafeInteger(targetMs) || targetMs < 1 || targetMs > 15e3) {
    throw new Error("\u590D\u523B\u5206\u955C\u65F6\u957F\u987B\u5927\u4E8E 0 \u4E14\u4E0D\u8D85\u8FC7 15 \u79D2\uFF0C\u8F83\u957F\u955C\u5934\u8BF7\u62C6\u5206\u3002");
  }
  const exactFrames = targetMs * REPLICA_OUTPUT_FPS / 1e3;
  if (!Number.isSafeInteger(outputFrames) || outputFrames < 2 || outputFrames !== Math.floor(exactFrames) && outputFrames !== Math.ceil(exactFrames)) {
    throw new Error("\u5206\u955C\u9700\u5305\u542B\u81F3\u5C11\u4E24\u4E2A\u6210\u54C1\u5E27\uFF0C\u5E76\u4E0E\u539F\u7247\u65F6\u95F4\u7EBF\u5BF9\u9F50\u3002");
  }
  const renderMs = mode === REPLICA_PRESERVE_SPEED ? Math.max(targetMs, outputFrames * 1e3 / REPLICA_OUTPUT_FPS) : targetMs;
  if (modelFrames !== modelFramesFor(renderMs)) throw new Error("H3 \u751F\u6210\u5E27\u6570\u4E0E\u5206\u955C\u65F6\u957F\u4E0D\u4E00\u81F4\u3002");
  return { targetMs, outputFrames, modelFrames, ...mode === void 0 ? {} : { mode } };
}
function replicaGuideFrame(outputFrame, timing) {
  const lastModelFrame = timing.modelFrames - 1;
  if (timing.mode !== REPLICA_PRESERVE_SPEED) return Math.round(outputFrame * lastModelFrame / (timing.outputFrames - 1));
  const lastRetained = Math.ceil((outputFrame + 0.5) * H3_FPS / REPLICA_OUTPUT_FPS) - 1;
  return Math.min(lastModelFrame, lastRetained);
}
function h3DurationForFrames(modelFrames) {
  return Number((modelFrames / H3_FPS).toFixed(2));
}

// server/src/lib/batch-image-style-policy.mjs
var CUSTOM_IMAGE_STYLE_PREFIX = "custom-";
function isCustomImageStyleId(id2) {
  return typeof id2 === "string" && id2.startsWith(CUSTOM_IMAGE_STYLE_PREFIX);
}

// web/src/features/batch-image/image-style.js
var DEFAULT_IMAGE_LAYOUT_MODE = "four-panel";
var IMAGE_LAYOUT_MODES2 = Object.freeze([
  { id: "four-panel", name: "\u56DB\u5BAB\u683C", description: "\u6BCF\u4E2A\u5206\u955C\u751F\u6210\u4E00\u5F20 2\xD72 \u62FC\u56FE\uFF0C\u5BFC\u51FA\u65F6\u81EA\u52A8\u62C6\u6210\u56DB\u5F20\u3002" },
  { id: "single-image", name: "\u5355\u5F20\u753B\u9762", description: "\u6BCF\u4E2A\u5206\u955C\u751F\u6210\u4E00\u5F20\u5B8C\u6574\u753B\u9762\uFF0C\u5BFC\u51FA\u65F6\u4FDD\u7559\u539F\u56FE\u3002" }
]);
var CHARACTER_TURNAROUND_SYSTEM_PROMPT = "\u4EBA\u7269\u4E09\u89C6\u56FE\u8BBE\u5B9A\u56FE\uFF0C\u89D2\u8272\u7AD9\u7ACB\uFF0C\u6B63\u9762\u3001\u5DE6\u4FA7\u9762\u3001\u80CC\u9762\u4E09\u79CD\u89C6\u89D2\u5E76\u6392\u5C55\u793A\uFF0C\u4E09\u89C6\u56FE\u6BD4\u4F8B\u4E0E\u8EAB\u9AD8\u5B8C\u5168\u4E00\u81F4\uFF0C\u59FF\u52BF\u81EA\u7136\u5BF9\u79F0\uFF0C\u53CC\u81C2\u5FAE\u5FAE\u5F20\u5F00\uFF0C\u5B8C\u6574\u5168\u8EAB\uFF0C\u767D\u8272\u6216\u6D45\u7070\u7EAF\u8272\u80CC\u666F\uFF0C\u4E13\u4E1A\u89D2\u8272\u8BBE\u5B9A\u7A3F\u98CE\u683C\uFF0C\u6E05\u6670\u7EBF\u7A3F\u4E0E\u7CBE\u7EC6\u4E0A\u8272\uFF0C\u670D\u88C5\u3001\u53D1\u578B\u3001\u914D\u9970\u3001\u6750\u8D28\u7EC6\u8282\u5728\u4E09\u4E2A\u89C6\u89D2\u4E2D\u4FDD\u6301\u4E00\u81F4\uFF0C\u65E0\u900F\u89C6\u5938\u5F20\uFF0C\u65E0\u88C1\u5207\uFF0C\u65E0\u6587\u5B57\uFF0C\u65E0\u6C34\u5370\u3002";
var FOUR_PANEL_STORYBOARD_IMAGE_PROMPT = "\u753B\u9762\u6784\u56FE\u786C\u6027\u8981\u6C42\uFF1A\u53EA\u8F93\u51FA\u4E00\u5F20\u5B8C\u6574\u7684 2\xD72 \u56DB\u5BAB\u683C\u5206\u955C\u62FC\u56FE\u3002\u753B\u5E03\u5185\u5FC5\u987B\u6309\u5DE6\u4E0A\u3001\u53F3\u4E0A\u3001\u5DE6\u4E0B\u3001\u53F3\u4E0B\u6392\u5217\u56DB\u4E2A\u6E05\u6670\u72EC\u7ACB\u7684\u753B\u9762\u5206\u533A\uFF0C\u5E76\u4E25\u683C\u5BF9\u5E94\u56FE\u7247\u63D0\u793A\u8BCD\u4E2D\u7684\u56DB\u683C\u63CF\u8FF0\uFF1B\u4E0D\u8981\u53EA\u8F93\u51FA\u5355\u4E00\u753B\u9762\uFF0C\u4E0D\u8981\u751F\u6210\u56DB\u5F20\u72EC\u7ACB\u56FE\u7247\uFF0C\u4E0D\u8981\u5728\u753B\u9762\u4E2D\u52A0\u5165\u6587\u5B57\u3001\u7F16\u53F7\u6216\u6C34\u5370\u3002";
var SINGLE_IMAGE_STORYBOARD_IMAGE_PROMPT = "\u753B\u9762\u6784\u56FE\u786C\u6027\u8981\u6C42\uFF1A\u53EA\u8F93\u51FA\u4E00\u5F20\u5B8C\u6574\u7684\u5355\u5E45\u753B\u9762\u3002\u4E0D\u5F97\u751F\u6210\u56DB\u5BAB\u683C\u3001\u62FC\u56FE\u3001\u753B\u9762\u5206\u533A\u6216\u591A\u5F20\u56FE\u7247\uFF0C\u4E0D\u5F97\u51FA\u73B0\u5DE6\u4E0A\u3001\u53F3\u4E0A\u3001\u5DE6\u4E0B\u3001\u53F3\u4E0B\u5E03\u5C40\uFF1B\u7528\u4E00\u4E2A\u6E05\u6670\u6784\u56FE\u5B8C\u6574\u8868\u73B0\u5F53\u524D\u5206\u955C\uFF0C\u4FDD\u6301\u4EBA\u7269\u3001\u670D\u88C5\u3001\u573A\u666F\u3001\u9053\u5177\u3001\u52A8\u4F5C\u548C\u5149\u7EBF\u4E00\u81F4\uFF0C\u65E0\u6587\u5B57\u3001\u7F16\u53F7\u6216\u6C34\u5370\u3002";
var BATCH_IMAGE_RESOLUTION_PROMPT = "\u8F93\u51FA\u89C4\u683C\u786C\u6027\u8981\u6C42\uFF1A\u6700\u7EC8\u56FE\u7247\u753B\u5E03\u5FC5\u987B\u4E3A 1920\xD71080 \u50CF\u7D20\uFF0C\u5BBD\u9AD8\u6BD4 16:9\uFF1B\u4E0D\u5F97\u8F93\u51FA\u5176\u4ED6\u5C3A\u5BF8\u6216\u6BD4\u4F8B\u3002";
function isFourPanelStoryboardPrompt(value) {
  const prompt = String(value || "").replace(/\s+/g, " ").trim();
  const labels = ["\u5DE6\u4E0A\u56FE\u7247", "\u53F3\u4E0A\u56FE\u7247", "\u5DE6\u4E0B\u56FE\u7247", "\u53F3\u4E0B\u56FE\u7247"];
  let cursor = -1;
  return prompt.includes("\u7269\u7406\u7A7A\u95F4\u4F4D\u7F6E") && prompt.includes("\u5206\u955C\u56FE\u7247\u5E03\u5C40") && labels.every((label2) => {
    const next = prompt.indexOf(label2, cursor + 1);
    if (next < 0) return false;
    cursor = next;
    return true;
  });
}
var IMAGE_STYLE_PRESETS = Object.freeze([
  { id: "anime-illustration", name: "\u52A8\u6F2B\u63D2\u753B", prompt: "\u9AD8\u54C1\u8D28\u52A8\u6F2B\u63D2\u753B\u98CE\u683C\uFF0C\u6E05\u6670\u7EBF\u7A3F\uFF0C\u7EC6\u817B\u4E0A\u8272\u4E0E\u67D4\u548C\u5149\u5F71\uFF0C\u8272\u5F69\u534F\u8C03\uFF0C\u89D2\u8272\u8868\u60C5\u548C\u6750\u8D28\u7EC6\u8282\u51C6\u786E\uFF0C\u753B\u9762\u5E72\u51C0\u7EDF\u4E00\uFF0C\u65E0\u6587\u5B57\uFF0C\u65E0\u6C34\u5370\u3002" },
  { id: "japanese-cel-shaded", name: "\u65E5\u7CFB\u8D5B\u7490\u7490", prompt: "\u65E5\u7CFB\u8D5B\u7490\u7490\u52A8\u753B\u7F8E\u672F\u98CE\u683C\uFF0C\u8F6E\u5ED3\u6E05\u6670\uFF0C\u5206\u533A\u660E\u5FEB\u7684\u5E73\u6D82\u4E0E\u7B80\u6D01\u9634\u5F71\uFF0C\u8272\u5F69\u7EAF\u51C0\uFF0C\u753B\u9762\u5177\u6709\u4E13\u4E1A\u52A8\u753B\u8BBE\u5B9A\u611F\uFF0C\u65E0\u6587\u5B57\uFF0C\u65E0\u6C34\u5370\u3002" },
  { id: "cinematic-realism", name: "\u7535\u5F71\u5199\u5B9E", prompt: "\u7535\u5F71\u7EA7\u5199\u5B9E\u89C6\u89C9\u98CE\u683C\uFF0C\u771F\u5B9E\u6750\u8D28\u4E0E\u81EA\u7136\u80A4\u8D28\uFF0C\u53EF\u4FE1\u7684\u5149\u5F71\u548C\u666F\u6DF1\uFF0C\u514B\u5236\u8C03\u8272\uFF0C\u753B\u9762\u7EC6\u8282\u4E30\u5BCC\u4E14\u5177\u6709\u53D9\u4E8B\u6C1B\u56F4\uFF0C\u65E0\u6587\u5B57\uFF0C\u65E0\u6C34\u5370\u3002" },
  { id: "chinese-illustration", name: "\u56FD\u98CE\u63D2\u753B", prompt: "\u73B0\u4EE3\u56FD\u98CE\u63D2\u753B\u98CE\u683C\uFF0C\u4E1C\u65B9\u5BA1\u7F8E\u6784\u56FE\uFF0C\u96C5\u81F4\u914D\u8272\uFF0C\u7EBF\u6761\u4E0E\u88C5\u9970\u7EC6\u8282\u7CBE\u81F4\uFF0C\u4F20\u7EDF\u97F5\u5473\u4E0E\u5F53\u4EE3\u89C6\u89C9\u8BED\u8A00\u534F\u8C03\uFF0C\u65E0\u6587\u5B57\uFF0C\u65E0\u6C34\u5370\u3002" },
  { id: "ink-wash", name: "\u6C34\u58A8", prompt: "\u4E2D\u56FD\u6C34\u58A8\u753B\u98CE\u683C\uFF0C\u58A8\u8272\u6D53\u6DE1\u81EA\u7136\uFF0C\u7559\u767D\u514B\u5236\uFF0C\u7B14\u89E6\u5BCC\u6709\u547C\u5438\u611F\uFF0C\u753B\u9762\u610F\u5883\u6E05\u96C5\uFF0C\u4E3B\u4F53\u8FA8\u8BC6\u6E05\u6670\uFF0C\u65E0\u6587\u5B57\uFF0C\u65E0\u6C34\u5370\u3002" },
  { id: "watercolor", name: "\u6C34\u5F69", prompt: "\u900F\u660E\u6C34\u5F69\u63D2\u753B\u98CE\u683C\uFF0C\u7EB8\u9762\u808C\u7406\u7EC6\u817B\uFF0C\u8272\u5F69\u8F7B\u76C8\u901A\u900F\uFF0C\u8FB9\u7F18\u81EA\u7136\u6655\u67D3\uFF0C\u5149\u611F\u67D4\u548C\uFF0C\u4E3B\u4F53\u5C42\u6B21\u6E05\u6670\uFF0C\u65E0\u6587\u5B57\uFF0C\u65E0\u6C34\u5370\u3002" },
  { id: "oil-painting", name: "\u6CB9\u753B", prompt: "\u5199\u5B9E\u6CB9\u753B\u98CE\u683C\uFF0C\u5BCC\u6709\u5C42\u6B21\u7684\u7B14\u89E6\u4E0E\u989C\u6599\u8D28\u611F\uFF0C\u8272\u5F69\u539A\u91CD\u800C\u534F\u8C03\uFF0C\u5149\u5F71\u9971\u6EE1\uFF0C\u753B\u9762\u5177\u6709\u827A\u672F\u6536\u85CF\u7EA7\u5B8C\u6210\u5EA6\uFF0C\u65E0\u6587\u5B57\uFF0C\u65E0\u6C34\u5370\u3002" },
  { id: "3d-animation", name: "3D \u52A8\u753B", prompt: "\u9AD8\u54C1\u8D28 3D \u52A8\u753B\u7535\u5F71\u98CE\u683C\uFF0C\u9020\u578B\u7CBE\u81F4\uFF0C\u6750\u8D28\u53EF\u4FE1\uFF0C\u67D4\u548C\u5168\u5C40\u5149\u7167\uFF0C\u753B\u9762\u660E\u5FEB\u4E14\u6709\u7535\u5F71\u7EA7\u7EC6\u8282\uFF0C\u65E0\u6587\u5B57\uFF0C\u65E0\u6C34\u5370\u3002" },
  { id: "pixel-art", name: "\u50CF\u7D20\u827A\u672F", prompt: "\u7CBE\u81F4\u50CF\u7D20\u827A\u672F\u98CE\u683C\uFF0C\u50CF\u7D20\u9897\u7C92\u548C\u8272\u5757\u8FB9\u754C\u6E05\u6670\uFF0C\u6709\u9650\u8C03\u8272\u4F46\u5C42\u6B21\u4E30\u5BCC\uFF0C\u6784\u56FE\u53EF\u8BFB\u6027\u5F3A\uFF0C\u4FDD\u6301\u4E3B\u4F53\u7279\u5F81\u4E00\u81F4\uFF0C\u65E0\u6587\u5B57\uFF0C\u65E0\u6C34\u5370\u3002" },
  { id: "children-picture-book", name: "\u513F\u7AE5\u7ED8\u672C", prompt: "\u6E29\u6696\u513F\u7AE5\u7ED8\u672C\u63D2\u753B\u98CE\u683C\uFF0C\u9020\u578B\u4EB2\u548C\uFF0C\u8272\u5F69\u67D4\u548C\u660E\u5FEB\uFF0C\u6784\u56FE\u6E05\u695A\uFF0C\u7EC6\u8282\u5177\u6709\u624B\u7ED8\u6E29\u5EA6\uFF0C\u9002\u5408\u53D9\u4E8B\u9605\u8BFB\uFF0C\u65E0\u6587\u5B57\uFF0C\u65E0\u6C34\u5370\u3002" }
]);
function getImageStyle(styleId, customStyles = []) {
  if (isCustomImageStyleId(styleId)) return customStyles.find((item) => item.id === styleId);
  return IMAGE_STYLE_PRESETS.find((item) => item.id === styleId) || IMAGE_STYLE_PRESETS[0];
}
function normalizeImageLayoutMode(value) {
  return IMAGE_LAYOUT_MODES2.some((item) => item.id === value) ? value : DEFAULT_IMAGE_LAYOUT_MODE;
}
function composeImagePrompt({ targetType, targetPrompt, styleId, styleSnapshot, imageLayoutMode = DEFAULT_IMAGE_LAYOUT_MODE }) {
  const target = String(targetPrompt || "").trim();
  const style = styleSnapshot ?? getImageStyle(styleId);
  if (!style) throw new Error("\u81EA\u5B9A\u4E49\u753B\u98CE\u4E0D\u53EF\u7528\uFF0C\u8BF7\u91CD\u65B0\u9009\u62E9\u753B\u98CE\u3002");
  const layoutMode = normalizeImageLayoutMode(imageLayoutMode);
  return [
    target,
    targetType === "scene" && layoutMode === "four-panel" && isFourPanelStoryboardPrompt(target) ? FOUR_PANEL_STORYBOARD_IMAGE_PROMPT : "",
    targetType === "scene" && layoutMode === "single-image" ? SINGLE_IMAGE_STORYBOARD_IMAGE_PROMPT : "",
    targetType === "character" ? CHARACTER_TURNAROUND_SYSTEM_PROMPT : "",
    BATCH_IMAGE_RESOLUTION_PROMPT,
    `\u753B\u98CE\u7CFB\u7EDF\u63D0\u793A\u8BCD\uFF1A${style.prompt}`
  ].filter(Boolean).join("\n\n");
}

// web/src/features/batch-image/project-store.js
var BATCH_IMAGE_STORAGE_VERSION = 1;
var DEFAULT_VIDEO_DURATION_SECONDS = 8;
var MIN_VIDEO_DURATION_SECONDS = 5;
var MAX_VIDEO_DURATION_SECONDS = 15;
function normalizeVideoDurationSeconds(value, fallback = DEFAULT_VIDEO_DURATION_SECONDS) {
  const number2 = Number(value);
  return Number.isFinite(number2) && number2 > 0 ? Math.max(MIN_VIDEO_DURATION_SECONDS, Math.min(MAX_VIDEO_DURATION_SECONDS, Math.round(number2))) : fallback;
}
function createTextAutomationState() {
  return {
    status: "IDLE",
    runId: "",
    currentAction: "",
    startedAt: null,
    completedAt: null,
    failedAction: "",
    retryCounts: { script: 0, storyboard: 0, production: 0 },
    nextRetryAt: null,
    error: ""
  };
}
var demoScenes = [
  ["\u96E8\u540E\u7684\u65E7\u7AD9\u53F0", "\u508D\u665A\u7684\u65E7\u706B\u8F66\u7AD9\uFF0C\u96E8\u6C34\u6CBF\u7740\u73BB\u7483\u9876\u68DA\u6ED1\u843D\uFF0C\u5973\u5B69\u6525\u7740\u4E00\u5C01\u672A\u62C6\u5F00\u7684\u4FE1\uFF0C\u7AD9\u53F0\u5C3D\u5934\u6709\u4E00\u675F\u6696\u5149\u3002", "\u7535\u5F71\u611F\u4E2D\u666F\uFF0C\u96E8\u540E\u7AD9\u53F0\uFF0C\u6696\u9EC4\u706F\u5149\u4E0E\u51B7\u7070\u5929\u7A7A\u5BF9\u6BD4\uFF0C\u5973\u5B69\u4FA7\u8EAB\u63E1\u7740\u4FE1\u4EF6\uFF0C\u7EC6\u817B\u80F6\u7247\u8D28\u611F"],
  ["\u5217\u8F66\u7F13\u7F13\u8FDB\u7AD9", "\u5217\u8F66\u7684\u706F\u5149\u7A7F\u8FC7\u96E8\u5E55\uFF0C\u5973\u5B69\u62AC\u5934\u671B\u5411\u8F66\u95E8\uFF0C\u98CE\u5439\u8D77\u5979\u6D45\u8272\u98CE\u8863\u7684\u8863\u89D2\u3002", "\u4F4E\u673A\u4F4D\u5E7F\u89D2\uFF0C\u5217\u8F66\u9A76\u5165\u96E8\u591C\u7AD9\u53F0\uFF0C\u8F66\u706F\u5F62\u6210\u67D4\u548C\u5149\u6655\uFF0C\u4EBA\u7269\u5728\u753B\u9762\u53F3\u4FA7\uFF0C\u7535\u5F71\u53D9\u4E8B\u6784\u56FE"],
  ["\u719F\u6089\u7684\u8EAB\u5F71", "\u8F66\u95E8\u6253\u5F00\uFF0C\u4E00\u4F4D\u6491\u7740\u9ED1\u4F1E\u7684\u4EBA\u505C\u5728\u95E8\u53E3\u3002\u5973\u5B69\u5411\u524D\u8FC8\u4E86\u4E00\u6B65\uFF0C\u53C8\u514B\u5236\u5730\u505C\u4E0B\u3002", "\u957F\u7126\u4E2D\u666F\uFF0C\u6253\u5F00\u7684\u5217\u8F66\u95E8\u4E0E\u4EBA\u7269\u5BF9\u671B\uFF0C\u96E8\u6EF4\u524D\u666F\u865A\u5316\uFF0C\u514B\u5236\u7684\u60C5\u7EEA\u5F20\u529B\uFF0C\u5199\u5B9E\u7535\u5F71\u5149\u5F71"],
  ["\u4FE1\u88AB\u98CE\u5439\u5F00", "\u98CE\u628A\u4FE1\u7EB8\u5439\u5F00\uFF0C\u5B57\u8FF9\u5728\u6696\u5149\u91CC\u8F7B\u8F7B\u6643\u52A8\u3002\u5973\u5B69\u4F4E\u5934\u8BFB\u4FE1\uFF0C\u773C\u7736\u5FAE\u7EA2\u3002", "\u7279\u5199\uFF0C\u624B\u4E2D\u7684\u4FE1\u7EB8\u4E0E\u96E8\u6EF4\uFF0C\u6696\u5149\u7167\u4EAE\u7EB8\u9762\uFF0C\u80CC\u666F\u5316\u4E3A\u67D4\u7126\u7684\u5217\u8F66\u706F\u5149\uFF0C\u7EC6\u8282\u4E30\u5BCC"],
  ["\u5E76\u80A9\u79BB\u5F00", "\u4E24\u4EBA\u6CA1\u6709\u8BF4\u8BDD\uFF0C\u6491\u540C\u4E00\u628A\u4F1E\u8D70\u5411\u7AD9\u53F0\u51FA\u53E3\uFF0C\u5217\u8F66\u5728\u8EAB\u540E\u7F13\u6162\u79BB\u5F00\u3002", "\u80CC\u5F71\u8FDC\u666F\uFF0C\u96E8\u591C\u7AD9\u53F0\uFF0C\u4E24\u4EBA\u5171\u4F1E\u79BB\u5F00\uFF0C\u5217\u8F66\u5C3E\u706F\u62C9\u51FA\u5FAE\u5F31\u5149\u8F68\uFF0C\u7559\u767D\u4E0E\u53D9\u4E8B\u611F"],
  ["\u65B0\u7684\u6E05\u6668", "\u6E05\u6668\u7684\u7A97\u8FB9\uFF0C\u4FE1\u88AB\u653E\u8FDB\u4E66\u91CC\uFF0C\u7A97\u5916\u7684\u57CE\u5E02\u91CD\u65B0\u660E\u4EAE\u8D77\u6765\u3002", "\u5B89\u9759\u5BA4\u5185\uFF0C\u7A97\u8FB9\u4E66\u684C\u4E0E\u644A\u5F00\u7684\u4E66\uFF0C\u6E05\u6668\u81EA\u7136\u5149\uFF0C\u6E29\u67D4\u514B\u5236\u7684\u6536\u675F\u955C\u5934"]
];
function id(prefix = "batch") {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}
function now() {
  return (/* @__PURE__ */ new Date()).toISOString();
}
function cloneProjectData(value) {
  return JSON.parse(JSON.stringify(value));
}
function makeScene(index, seed = index) {
  const [title, script, prompt] = demoScenes[(seed - 1 + demoScenes.length) % demoScenes.length];
  return {
    id: id("scene"),
    order: index,
    title,
    script,
    prompt,
    videoPrompt: "",
    videoDurationSeconds: DEFAULT_VIDEO_DURATION_SECONDS,
    keywords: index % 2 ? ["\u96E8\u591C", "\u4EBA\u7269", "\u60C5\u7EEA"] : ["\u53D9\u4E8B", "\u7535\u5F71\u611F", "\u5149\u5F71"],
    referenceSeeds: [seed, seed + 1, seed + 2, seed + 3],
    previewSeed: seed + 4,
    status: "READY",
    generatedAt: null
  };
}
function archivePlan(project) {
  if (project.scenes?.length) {
    project.planHistory = [...project.planHistory || [], {
      plan: project.plan || null,
      sourceText: project.plan?.sourceText || project.sourceText,
      sourceMode: project.plan?.sourceMode || project.sourceMode || "text",
      srtText: project.plan?.srtText ?? project.srtText ?? "",
      timelineVersion: project.plan?.timelineVersion,
      scriptOutput: project.scriptOutput,
      assets: cloneProjectData(project.assets || []),
      scenes: cloneProjectData(project.scenes),
      storyboardOutput: project.storyboardOutput,
      shotOutput: project.shotOutput,
      characterOutput: project.characterOutput,
      locationOutput: project.locationOutput,
      archivedAt: now()
    }];
  }
  project.plan = null;
}
function tracePlanContentKey(plan) {
  return JSON.stringify(plan && [
    plan.version,
    plan.sourceVersion,
    plan.sourceText,
    plan.sourceMode,
    plan.srtText,
    plan.timelineVersion,
    plan.alignmentVersion,
    plan.plannerVersion,
    plan.protocolVersion,
    plan.executionVersion,
    plan.mappings,
    plan.shots.map((shot) => [shot.id, shot.sourceRefs, shot.script, shot.startMs, shot.endMs, shot.durationMs, shot.subtitleRefs])
  ]);
}
function applyTracePlan(project, plan) {
  const next = cloneProjectData(project);
  if (plan.sourceText !== next.sourceText || plan.sourceVersion !== sourceDocument(next.sourceText).version) throw new Error("\u539F\u6587\u5DF2\u4FEE\u6539\uFF0C\u8349\u6848\u4E0D\u4F1A\u8986\u76D6\u5F53\u524D\u9879\u76EE");
  assertSrtPlan(next.sourceText, plan, next);
  const changed = tracePlanContentKey(next.plan) !== tracePlanContentKey(plan);
  if (changed) {
    if (next.scenes.length && (next.plan?.version !== plan.version || next.shotOutput || next.characterOutput || next.locationOutput)) archivePlan(next);
    next.shotOutput = "";
    next.characterOutput = "";
    next.locationOutput = "";
    next.productionDraft = null;
    next.maxStage = 3;
    next.status = "DRAFT";
    next.productionImageLayoutMode = null;
  }
  const previous = new Map((changed ? [] : next.scenes).map((s) => [s.id, s]));
  next.plan = cloneProjectData(plan);
  next.timelineVersion = plan.timelineVersion || null;
  next.plannerVersion = plan.plannerVersion ?? 1;
  next.protocolVersion = plan.protocolVersion ?? 1;
  next.generationRevision = plan.generationRevision ?? 1;
  next.alignmentSummary = plan.summary || null;
  next.storyboardOutput = planOutput(plan);
  next.scenes = plan.shots.map((shot, i) => ({
    ...makeScene(i + 1),
    ...previous.get(shot.id) || {},
    id: shot.id,
    order: i + 1,
    title: `\u5206\u955C${i + 1}\uFF1A${field(shot.script, "\u573A\u666F\u540D\u79F0") || "\u672A\u547D\u540D\u573A\u666F"}`,
    script: shot.script,
    sourceRefs: [...shot.sourceRefs],
    review: shot.review,
    ...plan.sourceMode === "srt" ? { startMs: shot.startMs, endMs: shot.endMs, durationMs: shot.durationMs, subtitleRefs: [...shot.subtitleRefs], kind: shot.kind, speechRanges: shot.speechRanges, silenceRanges: shot.silenceRanges, fallbackReason: shot.fallbackReason, fallbackStage: shot.fallbackStage, diagnosticIds: [...shot.diagnosticIds || []] } : {},
    videoDurationSeconds: plan.sourceMode === "srt" ? generationSeconds(shot.durationMs) : previous.get(shot.id)?.videoDurationSeconds ?? normalizeVideoDurationSeconds(next.defaultVideoDurationSeconds),
    prompt: previous.get(shot.id)?.prompt || "",
    keywords: (field(shot.script, "\u51FA\u573A\u89D2\u8272") || "").split(/[、，,]/).filter(Boolean)
  }));
  next.stage = 3;
  next.maxStage = Math.max(3, next.maxStage || 1);
  next.updatedAt = now();
  return next;
}
function createProject({ title = "\u672A\u547D\u540D\u9879\u76EE", sourceText = "", instruction = "", imageStyleId = "anime-illustration", imageLayoutMode = DEFAULT_IMAGE_LAYOUT_MODE, sourceMode = "text", srtText = "" } = {}) {
  const timestamp2 = now();
  return {
    id: id("project"),
    version: BATCH_IMAGE_STORAGE_VERSION,
    title: String(title).trim() || "\u672A\u547D\u540D\u9879\u76EE",
    sourceText: String(sourceText),
    sourceMode: normalizeSourceMode(sourceMode),
    srtText: String(srtText),
    instruction: String(instruction),
    imageStyleId: String(imageStyleId || "anime-illustration"),
    imageLayoutMode: normalizeImageLayoutMode(imageLayoutMode),
    defaultVideoDurationSeconds: DEFAULT_VIDEO_DURATION_SECONDS,
    productionImageLayoutMode: null,
    stage: 1,
    maxStage: 1,
    scriptOutput: "",
    storyboardOutput: "",
    shotOutput: "",
    characterOutput: "",
    locationOutput: "",
    status: "DRAFT",
    scenes: [],
    backgroundTasks: [],
    automation: createTextAutomationState(),
    scheduledTextRun: null,
    longTextTask: null,
    createdAt: timestamp2,
    updatedAt: timestamp2
  };
}
function applyScriptToProject(project, scriptOutput) {
  const next = cloneProjectData(project);
  const output = String(scriptOutput || "").trim();
  const matches = [...output.matchAll(/(?:^|\n)场次\s*(\d+)\s*[：:]\s*([^\n]+)\n?([\s\S]*?)(?=(?:\n\s*场次\s*\d+\s*[：:])|$)/g)];
  const parts = matches.length ? matches : [[null, "1", "\u672A\u547D\u540D\u573A\u6B21", output]];
  next.scriptOutput = output;
  next.eventSources = output.split(/(?:^|\n)事件\s*\d+\s*[：:]/).slice(1).map((body, i) => ({ id: `event-${i + 1}`, sourceRefs: references(body) }));
  next.storyboardOutput = "";
  next.shotOutput = "";
  next.characterOutput = "";
  next.locationOutput = "";
  next.stage = 2;
  next.maxStage = Math.max(Number(next.maxStage || 1), 2);
  next.status = "DRAFT";
  next.scenes = parts.map((match, index) => {
    const scene = makeScene(index + 1, index + 1);
    scene.title = `\u573A\u6B21${index + 1}\uFF1A${String(match[2] || "\u672A\u547D\u540D\u573A\u6B21").trim()}`;
    scene.script = String(match[3] || "").trim() || "\u4E8B\u4EF61\uFF1A\u8BF7\u8865\u5145\u6B64\u573A\u6B21\u7684\u5177\u4F53\u4E8B\u4EF6\u3002";
    scene.prompt = "";
    scene.keywords = ["\u5F85\u5206\u955C", "\u5267\u672C"];
    scene.status = "READY";
    return scene;
  });
  next.updatedAt = now();
  return next;
}
function normalizeProductionShotOutput(value) {
  return String(value || "").replace(/\r\n?/g, "\n").replace(/(^|\n)\s*镜头\s*(\d+)\s*[：:]?\s*(?=镜头文案\s*[：:])/g, "$1\u955C\u5934$2\n").replace(/\n{3,}/g, "\n\n").trim();
}
function isFourPanelImagePrompt(value) {
  const prompt = String(value || "").replace(/\s+/g, " ").trim();
  if (!prompt.includes("\u7269\u7406\u7A7A\u95F4\u4F4D\u7F6E") || !prompt.includes("\u5206\u955C\u56FE\u7247\u5E03\u5C40")) return false;
  const labels = ["\u5DE6\u4E0A\u56FE\u7247", "\u53F3\u4E0A\u56FE\u7247", "\u5DE6\u4E0B\u56FE\u7247", "\u53F3\u4E0B\u56FE\u7247"];
  let cursor = -1;
  return labels.every((label2) => {
    const next = prompt.indexOf(label2, cursor + 1);
    if (next < 0) return false;
    cursor = next;
    return true;
  });
}
function productionShotImagePrompts(value, imageLayoutMode = DEFAULT_IMAGE_LAYOUT_MODE) {
  const output = normalizeProductionShotOutput(value);
  const layoutMode = normalizeImageLayoutMode(imageLayoutMode);
  const matches = [...output.matchAll(/(?:^|\n)镜头\s*(\d+)\s*[：:]?\s*\n([\s\S]*?)(?=(?:\n\s*镜头\s*\d+\s*[：:]?\s*\n)|$)/g)];
  return new Map(matches.flatMap((match) => {
    const order = Number(match[1]);
    const prompt = String(match[2] || "").match(/(?:^|\n)图片提示词\s*[：:]\s*([\s\S]*?)(?=\n(?:视频提示词|景别|语音分镜|音效)\s*[：:]|$)/m)?.[1]?.trim() || "";
    const valid = layoutMode === "four-panel" ? isFourPanelImagePrompt(prompt) : Boolean(prompt) && !isFourPanelImagePrompt(prompt);
    return Number.isInteger(order) && valid ? [[order, prompt]] : [];
  }));
}
function productionShotVideoPrompts(value) {
  const output = normalizeProductionShotOutput(value);
  const matches = [...output.matchAll(/(?:^|\n)镜头\s*(\d+)\s*[：:]?\s*\n([\s\S]*?)(?=(?:\n\s*镜头\s*\d+\s*[：:]?\s*\n)|$)/g)];
  return new Map(matches.flatMap((match) => {
    const order = Number(match[1]);
    const prompt = String(match[2] || "").match(/(?:^|\n)视频提示词\s*[：:]\s*([\s\S]*?)(?=\n(?:景别|语音分镜|音效)\s*[：:]|$)/m)?.[1]?.trim() || "";
    return Number.isInteger(order) && prompt ? [[order, prompt]] : [];
  }));
}
function imagePromptMatchesLayout(prompt, imageLayoutMode) {
  const value = String(prompt || "").trim();
  return normalizeImageLayoutMode(imageLayoutMode) === "four-panel" ? isFourPanelImagePrompt(value) : Boolean(value) && !isFourPanelImagePrompt(value);
}
function syncProductionShotPrompts(project) {
  const next = cloneProjectData(project);
  if (next.plan) {
    const blocks = validateProductionIds(next.shotOutput, next.plan.shots);
    const prompts2 = new Map(blocks.map((b) => [field(b.body, "\u955C\u5934ID"), field(b.body, "\u56FE\u7247\u63D0\u793A\u8BCD")]).filter(([, prompt]) => imagePromptMatchesLayout(prompt, next.imageLayoutMode)));
    const videoPrompts2 = new Map(blocks.map((b) => [field(b.body, "\u955C\u5934ID"), field(b.body, "\u89C6\u9891\u63D0\u793A\u8BCD")]).filter(([, prompt]) => Boolean(prompt)));
    next.scenes = next.scenes.map((scene) => ({ ...scene, prompt: prompts2.get(scene.id) || scene.prompt, videoPrompt: videoPrompts2.get(scene.id) || scene.videoPrompt || "" }));
    if (prompts2.size) next.productionImageLayoutMode = normalizeImageLayoutMode(next.imageLayoutMode);
    return { project: next, syncedSceneIds: next.scenes.filter((s) => prompts2.has(s.id)).map((s) => s.id) };
  }
  const prompts = productionShotImagePrompts(next.shotOutput, next.imageLayoutMode);
  const videoPrompts = productionShotVideoPrompts(next.shotOutput);
  const syncedSceneIds = [];
  next.scenes = (next.scenes || []).map((scene, index) => {
    const prompt = prompts.get(Number(scene.order || index + 1));
    const videoPrompt = videoPrompts.get(Number(scene.order || index + 1));
    if (!prompt && !videoPrompt) return scene;
    if (prompt) syncedSceneIds.push(scene.id);
    return { ...scene, prompt: prompt || scene.prompt, videoPrompt: videoPrompt || scene.videoPrompt || "" };
  });
  if (syncedSceneIds.length) next.updatedAt = now();
  if (syncedSceneIds.length) next.productionImageLayoutMode = normalizeImageLayoutMode(next.imageLayoutMode);
  return { project: next, syncedSceneIds };
}
function applyProductionAssetsToProject(project, assets) {
  const next = cloneProjectData(project);
  if (next.plan) {
    const source = sourceDocument(next.sourceText);
    assertSrtPlan(next.sourceText, next.plan, next);
    if (next.plan.sourceText !== source.text || next.plan.sourceVersion !== source.version) throw new Error("\u6765\u6E90\u5DF2\u53D8\u66F4\uFF0C\u8BF7\u91CD\u65B0\u89C4\u5212");
    assertCoverage(source, next.plan.shots);
    if (assets.planVersion && assets.planVersion !== next.plan.version) throw new Error("\u89C4\u5212\u7248\u672C\u5DF2\u6539\u53D8\uFF0C\u65E7\u7ED3\u679C\u4E0D\u80FD\u8986\u76D6\u5F53\u524D\u9879\u76EE");
    validateProductionIds(assets.shots, next.plan.shots);
  }
  next.stage = 4;
  next.maxStage = 4;
  next.status = "READY";
  next.shotOutput = normalizeProductionShotOutput(assets?.shots);
  next.productionDraft = null;
  next.characterOutput = String(assets?.characters || "").trim();
  next.locationOutput = String(assets?.locations || "").trim();
  next.productionImageLayoutMode = normalizeImageLayoutMode(assets?.imageLayoutMode || next.imageLayoutMode);
  next.updatedAt = now();
  return syncProductionShotPrompts(next).project;
}

// web/src/features/batch-image/scene-reference-resolver.js
function composeSceneTargetPrompt(scene = {}, imagePrompt, { visualOnly = false } = {}) {
  const script = visualOnly ? String(scene.script || "").split(/\r?\n/).filter((line2) => !/^(?:对话信息|旁白|原文引用|镜头ID)\s*[：:]/u.test(line2)).join("\n") : scene.script;
  const screenplay = [scene.title, script].filter(Boolean).join("\n");
  const visualPrompt = String(imagePrompt || scene.prompt || scene.script || scene.title || "").trim();
  return [
    screenplay ? `\u5206\u955C\u6587\u6848\uFF1A${screenplay}` : "",
    visualPrompt ? `\u56FE\u7247\u63D0\u793A\u8BCD\uFF1A${visualPrompt}` : ""
  ].filter(Boolean).join("\n\n");
}

// server/src/lib/replica-production-v3.mjs
var label = (key, name) => ({ key, name });
function replicaShotReferences(characters, locations, props, entry) {
  return [
    ...entry.characterIds.map((id2) => label("character:" + characters.get(id2).name, characters.get(id2).name)),
    label("location:" + locations.get(entry.locationId).name, locations.get(entry.locationId).name),
    ...entry.props.map(({ id: id2 }) => label("prop:" + props.get(id2).name, props.get(id2).name))
  ];
}
function composeReplicaSpeechPrompt(project, scenes, timing) {
  const start = scenes[0].replicaShot.startMs;
  const duration = h3DurationForFrames(timing.modelFrames);
  const preserveSpeed = timing.mode === REPLICA_PRESERVE_SPEED;
  const targetSeconds = timing.targetMs / 1e3;
  const relativeSeconds = (ms) => {
    const raw = preserveSpeed ? (ms - start) / 1e3 : (ms - start) / timing.targetMs * duration;
    return Math.max(0, Math.min(preserveSpeed ? targetSeconds : duration, raw)).toFixed(2);
  };
  const endGuideFrame = replicaGuideFrame(timing.outputFrames - 1, timing);
  const speakers = new Map(project.replicaProduction.speakers.map((speaker, i) => [speaker.id, { ...speaker, code: "S" + (i + 1) }]));
  const sections = scenes.map((scene, i) => {
    const [, visual, sound] = scene.videoPrompt.split("\n\n");
    const { startMs, dialogue } = scene.replicaShot;
    const continuation = dialogue.some((line2) => line2.continuesFromPrevious) ? "The same voice carries over the cut without a pause or a restart. " : "";
    const shot = "[Shot " + (i + 1) + "] " + (i || preserveSpeed ? "At " + relativeSeconds(startMs) + (i ? " seconds, the camera cuts to the next anchored composition. " : " seconds the shot begins. ") + continuation : "");
    const split = dialogue.map((line2) => {
      const person = speakers.get(line2.speakerId);
      const begin = relativeSeconds(line2.startMs);
      const end = relativeSeconds(line2.endMs);
      const voice = person.name + " (" + person.code + "), " + person.voice;
      const speaks = line2.delivery === "on-screen" ? "speaks on camera" : "says in an off-screen voiceover";
      const clause = line2.delivery === "on-screen" ? "" : " Any visible characters keep their lips at rest for this line.";
      return "From " + begin + " to " + end + " seconds, " + voice + " " + speaks + ": <d>[" + line2.language + "] " + (line2.continuesFromPrevious ? "<scenetrans> " : "") + line2.text + (line2.continuesToNext ? " <scenetrans>" : "") + "</d>" + clause;
    });
    const body = visual.slice("integrated_multimodal_description: [Shot 1] ".length);
    return { paragraph: [shot + (scenes.length > 1 ? body.replace(/\bPicture [12]\b/g, "the keyframe") : body), ...split].join(" "), sound: sound.slice("overall_soundscape: ".length) };
  });
  const tail = preserveSpeed && endGuideFrame < timing.modelFrames - 1 ? " Reach the final composition by " + (endGuideFrame / H3_FPS).toFixed(2) + " seconds. From " + targetSeconds.toFixed(2) + " seconds to the end, hold the settled shot with only the established ambience and closed, resting mouths." : "";
  const alignment = "How the reference pictures align with the target video \u2014 Picture 1 (from Shot 1) aligns with the 0.00-second mark of the target video; Picture 2 (from Shot " + scenes.length + ") aligns with the " + duration.toFixed(2) + "-second mark of the target video.";
  return [
    alignment,
    "integrated_multimodal_description: " + sections.map((section) => section.paragraph).join(" ") + tail,
    "overall_soundscape: " + [...new Set(sections.map((section) => section.sound))].join(" "),
    "non_diegetic_music: N/A"
  ].join("\n\n");
}

// web/src/features/batch-image/video-production-file.mjs
var VIDEO_PRODUCTION_SUFFIX = ".aiperfect-batch.json";
var MAX_VIDEO_PRODUCTION_BYTES = 8 * 1024 * 1024;
var FORMAT = "aiperfect.batch-image";
var STYLE = "cinematic-realism";
var PANELS = [["topLeft", "\u5DE6\u4E0A\u56FE\u7247"], ["topRight", "\u53F3\u4E0A\u56FE\u7247"], ["bottomLeft", "\u5DE6\u4E0B\u56FE\u7247"], ["bottomRight", "\u53F3\u4E0B\u56FE\u7247"]];
var dialogueSources = ["external-srt", "embedded-subtitles", "burned-in-subtitles", "local-transcript", "unavailable"];
function invalid(field2, reason) {
  throw new Error(`${field2}\uFF1A${reason}`);
}
function object(value, label2) {
  if (!value || typeof value !== "object" || Array.isArray(value)) invalid(label2, "\u5FC5\u987B\u4E3A\u5BF9\u8C61");
  return value;
}
function list(value, label2, min = 0) {
  if (!Array.isArray(value) || value.length < min) invalid(label2, min ? "\u81F3\u5C11\u9700\u8981\u4E00\u9879" : "\u5FC5\u987B\u4E3A\u6570\u7EC4");
  return value;
}
function line(value, label2, max = 4e3) {
  if (typeof value !== "string" || !value.trim() || value.length > max || /[\x00-\x1f\u0085\u2028\u2029]/u.test(value)) {
    invalid(label2, `\u8BF7\u8F93\u5165 1\u2013${max} \u5B57\u7684\u5355\u884C\u6587\u672C`);
  }
  return value.trim();
}
function number(value, label2, min, max = Number.MAX_SAFE_INTEGER) {
  if (!Number.isSafeInteger(value) || value < min || value > max) invalid(label2, "\u6574\u6570\u8D85\u51FA\u5141\u8BB8\u8303\u56F4");
  return value;
}
function entities(value, label2, min = 0) {
  const byId = /* @__PURE__ */ new Map();
  const names = /* @__PURE__ */ new Set();
  list(value, label2, min).forEach((entry, i) => {
    const field2 = `${label2}\u7B2C ${i + 1} \u9879`;
    const item = object(entry, field2);
    const id2 = line(item.id, `${field2} ID`, 64);
    const name = line(item.name, `${field2}\u540D\u79F0`, 80);
    if (!/^[a-zA-Z0-9_-]+$/.test(id2) || byId.has(id2)) invalid(field2, "ID \u65E0\u6548\u6216\u91CD\u590D");
    if (/[、，,\[\]]/u.test(name) || name === "\u65E0" || names.has(name.toLowerCase())) invalid(field2, "\u540D\u79F0\u65E0\u6548\u6216\u91CD\u590D");
    names.add(name.toLowerCase());
    const description = line(item.description, `${field2}\u8BBE\u5B9A`, 1200);
    if (description.includes("[\u540D\u79F0]")) invalid(field2, "\u8BBE\u5B9A\u4E2D\u4E0D\u80FD\u5305\u542B\u8D44\u6599\u5206\u9694\u6807\u8BB0 [\u540D\u79F0]");
    byId.set(id2, { name, description });
  });
  return byId;
}
function decodeVideoProductionFile(bytes) {
  if (!bytes.length || bytes.length > MAX_VIDEO_PRODUCTION_BYTES) invalid("\u5236\u4F5C\u6587\u4EF6", "\u6587\u4EF6\u987B\u5927\u4E8E 0 \u4E14\u4E0D\u8D85\u8FC7 8 MiB");
  try {
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    invalid("\u5236\u4F5C\u6587\u4EF6", "\u8BF7\u9009\u62E9\u6709\u6548\u7684 UTF-8 JSON \u6587\u4EF6");
  }
}
function readDelivery(value) {
  const input = object(value, "\u5236\u4F5C\u6587\u4EF6");
  if (input.format !== FORMAT || ![1, 2, 3, 4].includes(input.version)) invalid("\u5236\u4F5C\u6587\u4EF6", "\u65E0\u6CD5\u8BC6\u522B\u7684\u683C\u5F0F\u6216\u7248\u672C\uFF0C\u4EC5\u652F\u6301 AI Perfect \u5236\u4F5C\u6587\u4EF6 v1 \u81F3 v4");
  const version = input.version;
  const hasDialogueTimeline = version >= 3;
  const v4 = version === 4;
  const useSourceAudio = input.audioMode === "source";
  const useDubbedAudio = input.audioMode === "dubbed";
  const useExternalAudio = useSourceAudio || useDubbedAudio;
  if (input.audioMode !== void 0 && (!v4 || !useExternalAudio)) invalid("\u97F3\u8F68\u6A21\u5F0F", "\u4EC5 v4 \u652F\u6301 source \u6216 dubbed \u6A21\u5F0F\u3002");
  const targetLanguage = input.targetLanguage !== void 0 ? line(input.targetLanguage, "\u76EE\u6807\u8BED\u79CD", 32) : "";
  if (targetLanguage && !/^[a-zA-Z][a-zA-Z -]*$/.test(targetLanguage)) invalid("\u76EE\u6807\u8BED\u79CD", "\u8BF7\u586B\u5199\u82F1\u6587\u8BED\u79CD\u540D\uFF0C\u4F8B\u5982 English\u3002");
  if (useDubbedAudio && !targetLanguage) {
    invalid("\u76EE\u6807\u8BED\u79CD", '\u914D\u97F3\u6A21\u5F0F\uFF08audioMode: "dubbed"\uFF09\u5FC5\u987B\u586B\u5199 targetLanguage\uFF0C\u4F8B\u5982 English \u6216 Chinese\u3002');
  }
  const videoPromptFormat = input.videoPromptFormat;
  if (videoPromptFormat !== void 0 && (version === 1 || videoPromptFormat !== REPLICA_H3_FORMAT)) {
    invalid("\u5236\u4F5C\u6587\u4EF6", "\u89C6\u9891\u63D0\u793A\u8BCD\u683C\u5F0F\u4EC5\u652F\u6301\u56DB\u5BAB\u683C\u5236\u4F5C\u6587\u4EF6\u7684 h3-fl2va\u3002");
  }
  const videoTiming = input.videoTiming;
  if (videoTiming !== void 0 && (videoTiming !== REPLICA_SOURCE_TIMING || videoPromptFormat !== REPLICA_H3_FORMAT)) {
    invalid("\u5236\u4F5C\u6587\u4EF6", "\u6309\u539F\u7247\u65F6\u957F\u4EA4\u4ED8\u4EC5\u652F\u6301 H3 \u56DB\u5BAB\u683C\u5236\u4F5C\u6587\u4EF6\u3002");
  }
  if (hasDialogueTimeline && videoTiming !== REPLICA_SOURCE_TIMING) invalid("\u5236\u4F5C\u6587\u4EF6", "v3 \u548C v4 \u9700\u8981\u6309\u539F\u7247\u65F6\u95F4\u751F\u6210\u7684 H3 \u56DB\u5BAB\u683C\u3002");
  const layout = version >= 2 ? "four-panel" : "single-image";
  const title = line(input.title, "\u9879\u76EE\u6807\u9898", 80);
  const source = object(input.source, "\u89C6\u9891\u6765\u6E90");
  const sha256 = source.sha256;
  if ((useSourceAudio || sha256 !== void 0) && (!useSourceAudio || typeof sha256 !== "string" || !/^[0-9a-f]{64}$/.test(sha256))) {
    invalid("\u89C6\u9891\u6765\u6E90", "\u539F\u7247 SHA-256 \u65E0\u6548\u3002");
  }
  const durationMs = number(source.durationMs, "\u539F\u7247\u65F6\u957F", 1);
  const startMs = number(source.startMs, "\u5206\u6790\u8D77\u70B9", 0, durationMs - 1);
  const endMs = number(source.endMs, "\u5206\u6790\u7EC8\u70B9", startMs + 1, durationMs);
  const width = number(source.width, "\u539F\u7247\u5BBD\u5EA6", 1);
  const height = number(source.height, "\u539F\u7247\u9AD8\u5EA6", 1);
  if (!dialogueSources.includes(source.dialogueSource)) invalid("\u53F0\u8BCD\u6765\u6E90", "\u8BF7\u9009\u62E9\u4E00\u79CD\u53D7\u652F\u6301\u7684\u5B57\u5E55\u6765\u6E90\u6216\u6807\u6CE8\u672A\u63D0\u53D6");
  if (useDubbedAudio && source.dialogueSource === "unavailable") {
    invalid("\u53F0\u8BCD\u6765\u6E90", "\u914D\u97F3\u6A21\u5F0F\u5FC5\u987B\u57FA\u4E8E\u53EF\u6838\u9A8C\u7684\u53F0\u8BCD\u6765\u6E90\uFF08external-srt\u3001embedded-subtitles\u3001burned-in-subtitles \u6216 local-transcript\uFF09\uFF0C\u4E0D\u80FD\u586B unavailable\u3002");
  }
  const characters = entities(input.characters, "\u4EBA\u7269");
  const locations = entities(input.locations, "\u573A\u666F", 1);
  const props = version >= 2 ? entities(input.props, "\u9053\u5177") : null;
  const speakers = hasDialogueTimeline ? input.characters.filter((person) => person.voice !== void 0).map((person) => {
    const voice = line(person.voice, "\u4EBA\u7269 " + person.id + " \u58F0\u97F3\u63CF\u8FF0", 250);
    if (/[<>]|\[Shot|\(S\d/iu.test(voice)) invalid("\u58F0\u97F3\u63CF\u8FF0", "\u4E0D\u80FD\u5305\u542B\u63D0\u793A\u8BCD\u63A7\u5236\u6807\u8BB0\u3002");
    return { id: person.id, name: characters.get(person.id).name, voice };
  }) : [];
  const speakerIds = new Set(speakers.map((speaker) => speaker.id));
  const shots = [];
  const acts = list(input.acts, "\u573A\u6B21", 1).map((value2, i) => {
    const entry = object(value2, `\u573A\u6B21 ${i + 1}`);
    const act = { title: line(entry.title, `\u573A\u6B21 ${i + 1} \u6807\u9898`, 80), shots: [] };
    for (const value3 of list(entry.shots, `\u573A\u6B21 ${i + 1} \u7684\u5206\u955C`, 1)) {
      const order = shots.length + 1;
      const label2 = `\u5206\u955C ${order}`;
      const entry2 = object(value3, label2);
      if (entry2.order !== order) invalid(label2, "\u7F16\u53F7\u987B\u4ECE 1 \u8FDE\u7EED\u9012\u589E");
      const begin = shots.at(-1)?.endMs ?? startMs;
      if (entry2.startMs !== begin) invalid(label2, "\u8D77\u70B9\u987B\u7D27\u63A5\u4E0A\u4E00\u4E2A\u5206\u955C\u6216\u5206\u6790\u8D77\u70B9");
      const end = number(entry2.endMs, `${label2} \u7EC8\u70B9`, begin + 1, endMs);
      if (useExternalAudio && end - begin < 5e3) invalid(label2, "\u8FDE\u7EED\u957F\u955C\u81F3\u5C11 5 \u79D2\uFF0C\u8BF7\u5148\u4E0E\u76F8\u90BB\u52A8\u4F5C\u91CD\u65B0\u89C4\u5212\u6210\u4E00\u955C\u3002");
      if (entry2.frameGuides !== void 0 && (!useExternalAudio || entry2.frameGuides !== "endpoints")) {
        invalid(label2, "\u56FA\u5B9A\u673A\u4F4D\u7684\u9996\u5C3E\u5E27\u7EA6\u675F\u4EC5\u652F\u6301\u8FDE\u7EED\u957F\u955C\u3002");
      }
      const location = locations.get(entry2.locationId);
      if (!location) invalid(label2, "\u573A\u666F\u5F15\u7528\u4E0D\u5B58\u5728");
      const cast = list(entry2.characterIds, `${label2} \u51FA\u573A\u4EBA\u7269`).map((id2) => characters.get(id2)?.name);
      if (cast.includes(void 0) || new Set(cast).size !== cast.length) invalid(label2, "\u51FA\u573A\u4EBA\u7269\u5F15\u7528\u65E0\u6548\u6216\u91CD\u590D");
      const records = [];
      const dialogue = list(entry2.dialogue, `${label2} \u53F0\u8BCD`).map((value4, i2) => {
        const field2 = `${label2} \u7B2C ${i2 + 1} \u6761\u53F0\u8BCD`;
        const item = object(value4, field2);
        const speaker = item.speakerId === null ? "\u8BF4\u8BDD\u4EBA\u672A\u786E\u8BA4" : characters.get(item.speakerId)?.name;
        if (!speaker) invalid(field2, "\u8BF4\u8BDD\u4EBA\u5F15\u7528\u4E0D\u5B58\u5728\uFF1B\u4E0D\u786E\u5B9A\u65F6\u586B\u5199 null");
        const text = line(item.text, field2, 1e3);
        if (hasDialogueTimeline) {
          const id2 = line(item.id, field2 + "\u6807\u8BC6", 64);
          const language = line(item.language, field2 + "\u8BED\u79CD", 32);
          if (!/^[\w-]+$/.test(id2) || !/^[a-zA-Z][a-zA-Z -]*$/.test(language) || /[<>]|\[Shot|\(S\d/iu.test(text) || !speakerIds.has(item.speakerId)) invalid(field2, "\u53F0\u8BCD\u6807\u8BC6\u3001\u8BED\u79CD\u3001\u8BF4\u8BDD\u4EBA\u6216\u6587\u672C\u65E0\u6548\u3002");
          const lineStart = number(item.startMs, field2 + "\u8D77\u70B9", begin, end - 1);
          const lineEnd = number(item.endMs, field2 + "\u7EC8\u70B9", lineStart + 1, end);
          const delivery = item.delivery;
          if (!["on-screen", "off-screen", "narration"].includes(delivery) || delivery === "on-screen" && !entry2.characterIds.includes(item.speakerId)) invalid(field2, "\u53D1\u58F0\u65B9\u5F0F\u4E0E\u51FA\u573A\u4EBA\u7269\u4E0D\u4E00\u81F4\u3002");
          if (lineStart < (records.at(-1)?.endMs ?? begin)) invalid(field2, "\u4EA4\u53E0\u53D1\u58F0\u9700\u4EBA\u5DE5\u62C6\u89E3\u786E\u8BA4\u3002");
          if (records.some((record) => record.id === id2)) invalid(field2, "\u540C\u4E00\u955C\u5185\u53F0\u8BCD\u6807\u8BC6\u91CD\u590D\u3002");
          records.push({ id: id2, speakerId: item.speakerId, language, text, startMs: lineStart, endMs: lineEnd, delivery });
        }
        return `${speaker}\uFF1A${text}`;
      });
      const status = entry2.dialogueStatus;
      if (!["captured", "none", "unavailable"].includes(status) || status === "captured" !== Boolean(dialogue.length) || source.dialogueSource === "unavailable" && status === "captured") invalid(label2, "\u53F0\u8BCD\u72B6\u6001\u4E0E\u5185\u5BB9\u6216\u5B57\u5E55\u6765\u6E90\u4E0D\u4E00\u81F4");
      if (hasDialogueTimeline && entry2.audioReviewed !== (status !== "unavailable")) invalid(label2, "\u5BF9\u767D\u9F50\u5168\u6216\u786E\u8BA4\u65E0\u5BF9\u767D\u65F6\u9700\u8981\u590D\u6838\u539F\u58F0\u97F3\u8F68\u3002");
      if (useDubbedAudio && status === "unavailable") {
        invalid(label2, '\u914D\u97F3\u6A21\u5F0F\u4E0B\u5206\u955C\u4E0D\u80FD\u4FDD\u7559 dialogueStatus: "unavailable"\uFF1B\u6709\u5BF9\u767D\u8BF7\u5199\u5165\u76EE\u6807\u8BED\u79CD dialogue[] \u5E76\u6807 captured\uFF0C\u786E\u65E0\u5BF9\u767D\u7684\u7EAF\u753B\u9762\u955C\u8BF7\u6807 none\u3002');
      }
      const dialogueNote = hasDialogueTimeline && entry2.dialogueNote !== void 0 ? line(entry2.dialogueNote, label2 + "\u539F\u58F0\u5907\u6CE8", 1e3) : "";
      const framing = line(entry2.framing, `${label2} \u666F\u522B\u4E0E\u673A\u4F4D`, 160);
      const position = line(entry2.position, `${label2} \u753B\u9762\u7AD9\u4F4D`, 500);
      let imagePrompt;
      let lighting;
      if (version >= 2) {
        lighting = line(entry2.lighting, `${label2} \u5149\u7167\u4E0E\u73AF\u5883\u72B6\u6001`, 400);
        const uses = list(entry2.props, `${label2} \u53EF\u89C1\u9053\u5177`);
        const usedIds = /* @__PURE__ */ new Set();
        const objects = uses.map((use) => {
          const item = object(use, `${label2} \u9053\u5177`);
          const prop = props.get(item.id);
          if (!prop || usedIds.has(item.id)) invalid(label2, "\u9053\u5177\u5F15\u7528\u65E0\u6548\u6216\u91CD\u590D");
          usedIds.add(item.id);
          return `${prop.name}\uFF08\u56FA\u5B9A\u8BBE\u5B9A\uFF1A${prop.description}\uFF5C\u672C\u955C\u72B6\u6001\uFF1A${line(item.state, `${label2} \u9053\u5177\u72B6\u6001`, 250)}\uFF09`;
        });
        const panels = object(entry2.panels, `${label2} \u56DB\u5BAB\u683C`);
        const layoutText = PANELS.map(([key, name]) => `${name}\uFF1A${line(panels[key], `${label2} ${name}`, 500)}`).join("\uFF1B");
        const castDesign = entry2.characterIds.map((id2) => characters.get(id2)).map((person) => `${person.name}\uFF08${person.description}\uFF09`).join("\u3001");
        imagePrompt = [
          `\u7269\u7406\u7A7A\u95F4\u4F4D\u7F6E\uFF1A${location.name}\u3002\u56FA\u5B9A\u5E03\u5C40\uFF1A${location.description}\u3002\u672C\u955C\u7AD9\u4F4D\u4E0E\u53D6\u666F\uFF1A${position}\u3002\u666F\u522B\u4E0E\u673A\u4F4D\uFF1A${framing}\u3002`,
          `\u672C\u955C\u5149\u7167\u4E0E\u73AF\u5883\uFF1A${lighting}\u3002`,
          castDesign ? `\u51FA\u573A\u4EBA\u7269\u4E0E\u9020\u578B\uFF1A${castDesign}\u3002` : "\u753B\u9762\u4E2D\u6CA1\u6709\u51FA\u573A\u4EBA\u7269\u3002",
          objects.length ? `\u53EF\u89C1\u9053\u5177\uFF1A${objects.join("\uFF1B")}\u3002` : "",
          "\u56DB\u683C\u6CBF\u7528\u540C\u4E00\u5957\u7A7A\u95F4\u5173\u7CFB\u4E0E\u9020\u578B\u3002\u4EC5\u5728\u53D6\u666F\u8303\u56F4\u5185\u5448\u73B0\u76F8\u5173\u4E3B\u4F53\u3001\u7269\u4EF6\u4E0E\u5730\u6807\u3002",
          `\u5206\u955C\u56FE\u7247\u5E03\u5C40\uFF1A${layoutText}\u3002`
        ].filter(Boolean).join(" ");
      } else {
        imagePrompt = line(entry2.imagePrompt, `${label2} \u751F\u56FE\u63D0\u793A\u8BCD`);
      }
      let videoPrompt, replicaTiming;
      if (videoPromptFormat === REPLICA_H3_FORMAT) {
        try {
          if (videoTiming) replicaTiming = planReplicaVideoTiming(begin, end, startMs);
          const duration = replicaTiming ? h3DurationForFrames(replicaTiming.modelFrames) : DEFAULT_VIDEO_DURATION_SECONDS;
          videoPrompt = validateReplicaH3Prompt(entry2.videoPrompt, duration, { sourceTimed: Boolean(replicaTiming) });
        } catch (error) {
          invalid(label2, error.message);
        }
      } else if (version !== 1 || entry2.videoPrompt !== void 0) {
        videoPrompt = line(entry2.videoPrompt, `${label2} \u89C6\u9891\u63D0\u793A\u8BCD`, 2e3);
      }
      const shot = {
        order,
        startMs: begin,
        endMs: end,
        location: location.name,
        cast,
        status,
        dialogue: dialogue.join("\uFF1B") || (status === "none" ? "\u65E0" : hasDialogueTimeline ? "\u5F85\u6838\u5BF9\u539F\u58F0" + (dialogueNote ? "\u3002" + dialogueNote : "") : "\u672A\u63D0\u53D6\uFF08\u7F3A\u5C11\u53EF\u6838\u9A8C\u5B57\u5E55\uFF09"),
        description: line(entry2.description, `${label2} \u753B\u9762\u63CF\u8FF0`, 800),
        framing,
        position,
        imagePrompt,
        lighting,
        videoPrompt,
        replicaTiming
      };
      if (hasDialogueTimeline) {
        const references2 = replicaShotReferences(characters, locations, props, entry2);
        if (references2.length > BATCH_REFERENCE_LIMIT) invalid(label2, "\u540C\u955C\u5FC5\u9700\u7684\u53C2\u8003\u56FE\u8D85\u8FC7 " + BATCH_REFERENCE_LIMIT + " \u5F20\u3002");
        shot.replicaShot = {
          startMs: begin,
          endMs: end,
          dialogueStatus: status,
          dialogueNote,
          dialogue: records,
          references: references2,
          ...entry2.frameGuides ? { frameGuides: entry2.frameGuides } : {}
        };
      }
      shots.push(shot);
      act.shots.push(shot);
    }
    return act;
  });
  if (shots.at(-1).endMs !== endMs) invalid("\u5206\u6790\u8303\u56F4", "\u6700\u540E\u4E00\u4E2A\u5206\u955C\u987B\u7ED3\u675F\u4E8E\u5206\u6790\u7EC8\u70B9");
  let replicaProduction;
  if (hasDialogueTimeline) {
    const sampleShots = list(input.sampleShots, "\u6837\u7247\u7F16\u53F7", 1).map((order) => number(order, "\u6837\u7247\u7F16\u53F7", 1, shots.length));
    if (new Set(sampleShots).size !== sampleShots.length) invalid("\u6837\u7247\u7F16\u53F7", "\u4E0D\u80FD\u91CD\u590D\u3002");
    const previousLines = /* @__PURE__ */ new Map();
    const connections = /* @__PURE__ */ new Set();
    for (const shot of shots) for (const record of shot.replicaShot.dialogue) {
      const previous = previousLines.get(record.id);
      if (previous) {
        if (shot.order !== previous.order + 1 || record.startMs !== shot.startMs || previous.record.endMs !== shot.startMs || record.speakerId !== previous.record.speakerId || record.language !== previous.record.language) {
          invalid("\u5206\u955C " + shot.order, "\u8DE8\u955C\u53F0\u8BCD\u5FC5\u987B\u8FDE\u7EED\u4E14\u8BF4\u8BDD\u4EBA\u4E0E\u8BED\u79CD\u76F8\u540C\u3002");
        }
        previous.record.continuesToNext = true;
        record.continuesFromPrevious = true;
        connections.add(shot.order - 1);
      }
      previousLines.set(record.id, { order: shot.order, record });
    }
    replicaProduction = { sampleShots, speakers, props: [...props.values()], shotCount: shots.length };
    if (v4) {
      let next = 1;
      for (const value2 of list(input.videoGroups, "\u89C6\u9891\u751F\u6210\u6BB5", 1)) {
        const field2 = "\u89C6\u9891\u751F\u6210\u6BB5\uFF08\u5E94\u4ECE\u5206\u955C " + next + " \u5F00\u59CB\uFF09";
        const shotOrders = list(object(value2, field2).shotOrders, field2 + " \u7684\u5206\u955C\u7F16\u53F7", 1);
        if (useExternalAudio && shotOrders.length !== 1) invalid(field2, "\u8FDE\u7EED\u957F\u955C\u6A21\u5F0F\u6BCF\u6BB5\u6070\u597D\u4E00\u955C\u3002");
        const members = shotOrders.map((order) => {
          if (order !== next || !shots[next - 1]) invalid(field2, "\u987B\u6309\u539F\u987A\u5E8F\u8FDE\u7EED\u5217\u51FA\uFF0C\u6BCF\u955C\u53EA\u51FA\u73B0\u4E00\u6B21\uFF0C\u9884\u671F\u5206\u955C " + next);
          return shots[next++ - 1];
        });
        const first = members[0], last = members.at(-1);
        const label2 = "\u89C6\u9891\u751F\u6210\u6BB5\uFF08\u5206\u955C " + first.order + "\u2013" + last.order + "\uFF09";
        if (connections.has(last.order)) invalid(label2, "\u6BB5\u5C3E\u5207\u65AD\u8FDE\u7EED\u5BF9\u767D\uFF0C\u8BF7\u5C06\u76F8\u90BB\u5206\u955C\u5F52\u5165\u540C\u4E00\u6BB5\u3002");
        let timing;
        try {
          timing = planReplicaVideoTiming(first.startMs, last.endMs, startMs, REPLICA_PRESERVE_SPEED);
        } catch (error) {
          invalid(label2, error.message);
        }
        if (composeReplicaSpeechPrompt({ replicaProduction }, members, timing).length > 12e3) {
          invalid(label2, "\u7EC4\u88C5\u540E\u7684 H3 \u63D0\u793A\u8BCD\u8D85\u8FC7 12000 \u5B57\u7B26\uFF0C\u8BF7\u5728\u5BF9\u767D\u505C\u987F\u5904\u62C6\u5206\u6216\u7CBE\u7B80\u3002");
        }
        for (const member of members) {
          member.replicaShot.groupOrders = shotOrders.slice();
          member.replicaShot.videoGroup = timing;
        }
      }
      if (next <= shots.length) invalid("\u89C6\u9891\u751F\u6210\u6BB5", "\u7F3A\u5C11\u5206\u955C " + next + " \u8D77\u7684\u751F\u6210\u6BB5\u3002");
    }
    for (let first = 0; !v4 && first < shots.length; first++) {
      let last = first;
      while (connections.has(last + 1)) last++;
      const orders = shots.slice(first, last + 1).map((shot) => shot.order);
      if (orders.length > 1 && shots[last].endMs - shots[first].startMs > 15e3) {
        invalid("\u5206\u955C " + orders[0] + "\u2013" + orders.at(-1), "\u76F8\u8FDE\u7684\u8DE8\u955C\u5BF9\u767D\u8D85\u8FC7 15 \u79D2\u3002\u8BF7\u590D\u6838\u539F\u58F0\uFF0C\u5E76\u5728\u5B9E\u9645\u505C\u987F\u5904\u5C06\u5BF9\u767D\u5206\u6210\u72EC\u7ACB\u8BB0\u5F55\u3002");
      }
      for (let i = first; i <= last; i++) shots[i].replicaShot.groupOrders = orders;
      first = last;
    }
  }
  return { title, version, layout, videoPromptFormat, videoTiming, replicaProduction, source: {
    durationMs,
    startMs,
    endMs,
    width,
    height,
    dialogueSource: source.dialogueSource,
    ...useSourceAudio ? { audioMode: "source", ...sha256 ? { sha256 } : {} } : {},
    ...useDubbedAudio ? { audioMode: "dubbed", ...targetLanguage ? { targetLanguage } : {} } : {}
  }, characters, locations, acts, shots };
}
function entityText(entries) {
  return [...entries.values()].map(({ name, description }) => `[\u540D\u79F0]${name}
[\u522B\u540D]${name}
[\u63CF\u8FF0]${description}`).join("\n\n");
}
function buildVideoProductionProject(input) {
  const { title, version, layout, videoPromptFormat, videoTiming, replicaProduction, source, characters, locations, acts, shots } = readDelivery(input);
  const paragraphs = shots.map((s) => `${s.location}\u3002
${s.description}
\u51FA\u573A\u4EBA\u7269\uFF1A${s.cast.join("\u3001") || "\u65E0"}
\u53F0\u8BCD\uFF1A${s.dialogue}`);
  const sourceText = paragraphs.join("\n\n");
  if (sourceText.length > 1e5) invalid("\u5BFC\u5165\u539F\u6587", "\u8D85\u8FC7 100,000 \u5B57\uFF0C\u8BF7\u6309\u8FDE\u7EED\u533A\u95F4\u62C6\u5206\u4EA4\u4ED8");
  const doc = sourceDocument(sourceText);
  let offset = 0;
  let unitIndex = 0;
  const refs = paragraphs.map((paragraph) => {
    const end = offset + paragraph.length;
    const ids = [];
    while (unitIndex < doc.units.length && doc.units[unitIndex].start < end) ids.push(doc.units[unitIndex++].id);
    offset = end + 2;
    return ids.join("\u3001");
  });
  let project = createProject({ title, sourceText, imageStyleId: STYLE, imageLayoutMode: layout });
  const script = acts.map((act, i) => [
    `\u573A\u6B21${i + 1}\uFF1A${act.title}`,
    ...act.shots.map((s, j) => `\u4E8B\u4EF6${j + 1}\uFF1A${s.location}\uFF0C${s.description}
\u53F0\u8BCD\u8BB0\u5F55\uFF1A${s.dialogue}
\u539F\u6587\u5F15\u7528\uFF1A${refs[s.order - 1]}`)
  ].join("\n")).join("\n\n");
  project = applyScriptToProject(project, script);
  const storyboard = shots.map((s, i) => {
    const seconds = (s.endMs - s.startMs) / 1e3;
    return [
      `\u5206\u955C${s.order}`,
      `\u65F6\u95F4\uFF1A\u539F\u7247 ${s.startMs / 1e3}\u2013${s.endMs / 1e3} \u79D2\uFF08\u53C2\u8003\uFF09`,
      `\u5206\u955C\u65F6\u957F\uFF1A${seconds}\u79D2`,
      `\u955C\u5934\u7EC6\u5206\u65F6\u957F\uFF1A0\u2013${seconds}\u79D2\uFF0C${s.description}`,
      `\u573A\u666F\u540D\u79F0\uFF1A${s.location}`,
      `\u753B\u9762\u4FE1\u606F\uFF1A${s.framing}\uFF0C${s.description}${s.lighting ? `\u3002\u5149\u7167\u4E0E\u73AF\u5883\uFF1A${s.lighting}` : ""}`,
      `\u51FA\u573A\u89D2\u8272\uFF1A${s.cast.join("\u3001") || "\u65E0"}`,
      `\u7EDD\u5BF9\u4F4D\u7F6E\uFF1A${s.position}`,
      `\u89D2\u8272\u884C\u4E3A\uFF1A${s.description}`,
      `\u5BF9\u8BDD\u4FE1\u606F\uFF1A${s.dialogue}`,
      `\u539F\u6587\u5F15\u7528\uFF1A${refs[i]}`
    ].join("\n");
  }).join("\n\n");
  const plan = draftPlan(doc, storyboard, `plan-${project.id}`);
  plan.sourceMode = "text";
  plan.status = "LOCKED";
  for (const shot of plan.shots) shot.review = { status: "CHECKED", findings: [] };
  assertLocked(sourceText, plan);
  project = applyTracePlan(project, plan);
  const shotOutput = shots.map((s, i) => {
    const body = [
      `\u955C\u5934ID\uFF1A${plan.shots[i].id}`,
      `\u539F\u6587\u5F15\u7528\uFF1A${refs[i]}`,
      `\u955C\u5934\u6587\u6848\uFF1A0\u2013${(s.endMs - s.startMs) / 1e3}\u79D2\uFF0C${s.description}`,
      `\u56FE\u7247\u63D0\u793A\u8BCD\uFF1A${s.imagePrompt}`,
      `\u89C6\u9891\u63D0\u793A\u8BCD\uFF1A${s.videoPrompt || "\u4FDD\u6301\u5F53\u524D\u6784\u56FE\u4E0E\u4E3B\u4F53\u72B6\u6001\uFF0C\u753B\u9762\u8F7B\u5FAE\u81EA\u7136\u53D8\u5316\uFF0C\u4FDD\u7559\u73AF\u5883\u5E95\u566A\u3002"}`,
      `\u666F\u522B\uFF1A${s.framing}`,
      `\u8BED\u97F3\u5206\u955C\uFF1A${s.dialogue}`,
      "\u97F3\u6548\uFF1A\u73AF\u5883\u5E95\u566A"
    ].join("\n");
    try {
      assertProductionShotFields(body, layout);
      if (!videoPromptFormat) assertSilentVideoPrompt(s.videoPrompt || "");
    } catch (error) {
      invalid(`\u5206\u955C ${s.order}`, error.message);
    }
    return `\u955C\u5934${s.order}
${body}`;
  }).join("\n\n");
  validateProductionIds(shotOutput, plan.shots);
  project = applyProductionAssetsToProject(project, {
    shots: shotOutput,
    characters: entityText(characters),
    locations: entityText(locations),
    imageLayoutMode: layout,
    planVersion: plan.version
  });
  project.assets = [];
  for (const [i, scene] of project.scenes.entries()) {
    scene.referenceSeeds = [];
    if (videoPromptFormat) scene.videoPrompt = shots[i].videoPrompt;
    if (videoTiming) scene.replicaTiming = shots[i].replicaTiming;
    if (replicaProduction) scene.replicaShot = shots[i].replicaShot;
    if (scene.prompt !== shots[i].imagePrompt) invalid(`\u5206\u955C ${i + 1}`, "\u751F\u56FE\u63D0\u793A\u8BCD\u672A\u6B63\u786E\u5E94\u7528\u5230\u9879\u76EE");
    const targetPrompt = composeSceneTargetPrompt(scene, scene.prompt, { visualOnly: true });
    const prompt = composeImagePrompt({ targetType: "scene", targetPrompt, styleId: STYLE, imageLayoutMode: layout });
    if (prompt.length > IMAGE_PROMPT_MAX_LENGTH) invalid(`\u5206\u955C ${i + 1}`, `\u7EC4\u88C5\u540E\u7684\u751F\u56FE\u63D0\u793A\u8BCD\u4E3A ${prompt.length} \u5B57\uFF0C\u6700\u591A ${IMAGE_PROMPT_MAX_LENGTH} \u5B57`);
  }
  if (replicaProduction) project.replicaProduction = replicaProduction;
  project.videoProductionImport = {
    ...source,
    version,
    missingDialogueCount: shots.filter((s) => s.status === "unavailable").length,
    ...videoPromptFormat ? { videoPromptFormat } : {},
    ...videoTiming ? { videoTiming } : {}
  };
  return { project, summary: { shots: shots.length, characters: characters.size, locations: locations.size, imageLayoutMode: layout, ...project.videoProductionImport } };
}
export {
  MAX_VIDEO_PRODUCTION_BYTES,
  VIDEO_PRODUCTION_SUFFIX,
  buildVideoProductionProject,
  decodeVideoProductionFile,
  h3DurationForFrames,
  planReplicaVideoTiming
};
