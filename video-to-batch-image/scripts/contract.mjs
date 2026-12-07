// Bundled AI Perfect production-file validator for the standalone skill.

// server/src/lib/batch-source-normalization.mjs
var SMALL = new Map("zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(" ").map((word, i) => [word, i]));
var TENS = new Map(["twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"].map((word, i) => [word, (i + 2) * 10]));
var SCALES = /* @__PURE__ */ new Map([["thousand", 1000n], ["million", 1000000n], ["billion", 1000000000n], ["trillion", 1000000000000n]]);
var ORDINAL = new Map(Object.entries({ first: "one", second: "two", third: "three", fourth: "four", fifth: "five", sixth: "six", seventh: "seven", eighth: "eight", ninth: "nine", tenth: "ten", eleventh: "eleven", twelfth: "twelve", thirteenth: "thirteen", fourteenth: "fourteen", fifteenth: "fifteen", sixteenth: "sixteen", seventeenth: "seventeen", eighteenth: "eighteen", nineteenth: "nineteen", twentieth: "twenty", thirtieth: "thirty", fortieth: "forty", fiftieth: "fifty", sixtieth: "sixty", seventieth: "seventy", eightieth: "eighty", ninetieth: "ninety", hundredth: "hundred", thousandth: "thousand", millionth: "million", billionth: "billion", trillionth: "trillion" }));
var NUMBER_WORDS = /* @__PURE__ */ new Set([...SMALL.keys(), ...TENS.keys(), ...SCALES.keys(), ...ORDINAL.keys(), "hundred", "and", "a", "point", "oh", "o", "minus", "negative"]);
var JOIN = /^[\s\p{Pd},]+$/u;
var ZH_DIGITS = new Map(Array.from("零〇一二两三四五六七八九").map((ch, i) => [ch, [0, 0, 1, 2, 2, 3, 4, 5, 6, 7, 8, 9][i]]));
var ZH_UNITS = /* @__PURE__ */ new Map([["十", 10n], ["百", 100n], ["千", 1000n], ["万", 10000n], ["亿", 100000000n], ["兆", 1000000000000n]]);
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
  if (!value || ![...value].some((ch) => ZH_DIGITS.has(ch)) && value !== "十") return null;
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
  const [whole, fraction, extra] = value.split("点");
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
  const tokens = [...folded.matchAll(new RegExp("\\p{Script=Latin}+|\\d+(?:,\\d{3})*(?:\\.\\d+)?(?:(?:st|nd|rd|th)(?!\\p{Script=Latin}))?|[零〇一二两三四五六七八九十百千万亿兆点]+|[^\\s]", "gu"))].map((match) => ({ value: match[0], start: match.index, end: match.index + match[0].length }));
  let text = "";
  const offsets = [];
  const emit = (value2, start, end, collapsed) => {
    text += value2;
    for (let i = 0; i < value2.length; i++) offsets.push(collapsed ? { start: positions[start].start, end: positions[end - 1].end } : positions[start + i]);
  };
  for (let index = 0; index < tokens.length; ) {
    const token = tokens[index];
    if (["-", "−"].includes(token.value) && /^\d/.test(tokens[index + 1]?.value || "") && (index === 0 || /[\s(=:]/.test(folded[token.start - 1]))) {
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
var tooMuchMissing = (text) => (text.match(new RegExp("\\p{Script=Han}", "gu")) || []).length >= ALIGNMENT_POLICY.han || (text.match(new RegExp("\\p{Script=Latin}+", "gu")) || []).length >= ALIGNMENT_POLICY.words;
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
  if (!a || !b) addDiagnostic("empty_content", "error", 0, a.length, 0, b.length, "原文或字幕缺少可用于关联的文字");
  else if (exact) {
  } else {
    const chain = chainAnchors(anchorsFor(a, b, ALIGNMENT_POLICY.anchor));
    const anchors = chain.chosen;
    for (const region of chain.ambiguities) addDiagnostic("ambiguous", "error", region.ss, region.se, region.ts, region.te, "存在多个接近的原文位置，无法可靠定位字幕");
    const short = !anchors.length && Math.max(a.length, b.length) <= ALIGNMENT_POLICY.shortLimit && anchorsFor(a, b, ALIGNMENT_POLICY.shortAnchor).length > 0;
    if (!anchors.length && !short) addDiagnostic("unlocated", "error", 0, a.length, 0, b.length, "缺少可靠的相同句段，原文与 SRT 无法可靠关联");
    else {
      const boundaries = [...anchors, { ss: a.length, se: a.length, ts: b.length, te: b.length }];
      let ss = 0, ts = 0, totalEdits = 0;
      for (let interval = 0; interval < boundaries.length; interval++) {
        const anchor = boundaries[interval], endS = anchor.ss, endT = anchor.ts;
        const part = editPath(a.slice(ss, endS), b.slice(ts, endT), ss, ts, budget);
        if (!part) addDiagnostic("budget", "error", ss, endS, ts, endT, "该段差异范围过大或超过计算预算，请核对对应章节");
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
            if (reasonCodes.size) reason ||= "局部文字差异过大，无法可靠关联";
            if (change.ts === change.te && tooMuchMissing(sourceText.slice(...Object.values(rawRange(source, change.ss, change.se, sourceText.length)))) || change.ss === change.se && tooMuchMissing(subtitleText.slice(...Object.values(rawRange(subtitle, change.ts, change.te, subtitleText.length))))) {
              reason ||= "发现整段遗漏、增加或重复，请核对原文与字幕";
              reasonCodes.add("structural_difference");
            }
            if (anchors.length && (interval === 0 && Math.max(endS - change.ss, endT - change.ts) > 80 || interval === boundaries.length - 1 && Math.max(change.se - ss, change.te - ts) > 80)) {
              reason ||= "开头或结尾差异距离可靠定位点过远";
              reasonCodes.add("boundary_distance");
            }
          }
          if (changes.length) {
            addDiagnostic(reason ? "unreliable_region" : "recognition_difference", reason ? "error" : "warning", changes[0].ss, changes.at(-1).se, changes[0].ts, changes.at(-1).te, reason || "识别差异已按原文关联，可继续生成", changes);
            diagnostics.at(-1).reasonCodes = [...reasonCodes];
          }
          path.push(...part);
        }
        for (let i = 0; i < anchor.se - anchor.ss; i++) path.push({ ss: anchor.ss + i, se: anchor.ss + i + 1, ts: anchor.ts + i, te: anchor.ts + i + 1, equal: true });
        ss = anchor.se;
        ts = anchor.te;
      }
      if (totalEdits / Math.max(a.length, b.length) > ALIGNMENT_POLICY.ratio) addDiagnostic("overall_difference", "error", 0, a.length, 0, b.length, "全文识别差异超过允许范围，请确认两份输入属于同一段故事");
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
        diagnostic.message = "附近识别差异过于密集，无法可靠关联";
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
    if (meaningful.length) addDiagnostic("uncovered_source", "error", 0, a.length, 0, b.length, "原文存在未能可靠关联的段落");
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
  const issues = result.diagnostics.filter((d) => d.severity === "error").map((d) => `${d.subtitleRefs.join("、") || "字幕"}：${d.message}`);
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
    const issues = ["原文与 SRT 未覆盖同一段完整故事，请统一检查以下错字、漏段或重复："];
    let a = 0, b = 0;
    const excerpt = (text, offset) => {
      let start = Math.max(0, offset - 16);
      while (start > 0 && offset - start < 48 && !/[\s\p{P}]/u.test(text[start - 1])) start--;
      return text.slice(start, Math.max(start + 64, offset + 24)).replace(/\s+/g, " ") || "已结束";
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
      issues.push(`${cue?.id || "字幕"}附近：原文「${excerpt(sourceText, sourceOffset)}」；字幕「${excerpt(subtitleText, subtitleOffset)}」`);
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
  if (count > 2e4) fail("时间范围过长，单次最多规划 20,000 个镜头");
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
      if (++edges > maxEdges) fail("分镜规划超过计算预算，请按章节导入");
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
    if (!ranges) fail("无法在 14 秒限制内建立可靠时间线");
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
  if (output.length > 2e4) fail("单次最多规划 20,000 个镜头，请按章节导入");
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
  throw failure2(["分镜模式无效"]);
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
  if (new TextEncoder().encode(raw).length > MAX_SRT_BYTES) throw failure2(["SRT 文件不能超过 2 MB"]);
  if (raw.includes("�")) errors.push("SRT 存在无法识别的字符，请使用 UTF-8 编码");
  const blocks = raw.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").trim().split(/\n[ \t]*\n/);
  const cues = [];
  let previousEnd = 0;
  for (const [index, block] of blocks.entries()) {
    const lines = block.trim().split("\n");
    const label2 = `字幕第 ${index + 1} 条`;
    if (!/^\d+$/.test(lines[0] || "")) {
      errors.push(`${label2}：缺少数字编号`);
      continue;
    }
    const times = /^\s*(\S+)\s*-->\s*(\S+)\s*$/.exec(lines[1] || "");
    const startMs = times ? timestamp(times[1]) : NaN;
    const endMs = times ? timestamp(times[2]) : NaN;
    const text = lines.slice(2).join("\n").trim();
    if (!Number.isSafeInteger(startMs) || !Number.isSafeInteger(endMs)) errors.push(`${label2}：时间格式无效`);
    else {
      if (endMs <= startMs) errors.push(`${label2}：结束时间必须晚于开始时间`);
      if (startMs < previousEnd) errors.push(`${label2}：时间倒置或与前一条字幕重叠`);
      previousEnd = Math.max(previousEnd, endMs);
    }
    if (!text) errors.push(`${label2}：内容不能为空`);
    cues.push({ id: `S${String(index + 1).padStart(6, "0")}`, originalNumber: lines[0], startMs, endMs, text });
  }
  if (!raw.trim()) errors.push("请导入或粘贴 SRT 字幕");
  if (errors.length) throw failure2(errors);
  return cues;
}
function generationSeconds(durationMs) {
  if (!Number.isSafeInteger(durationMs) || durationMs <= 0 || durationMs > MAX_SRT_SHOT_MS) throw failure2(["SRT 单个分镜时长必须大于 0 且不超过 14 秒"]);
  return Math.max(5, Math.ceil(durationMs / 1e3));
}
function pieces(startMs, endMs) {
  const duration = endMs - startMs;
  const count = Math.ceil(duration / MAX_SRT_SHOT_MS);
  if (count > 2e4) throw failure2(["时间范围过长，单次最多规划 20,000 个镜头，请按章节导入"]);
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
  if (![1, PLANNER_VERSION].includes(plannerVersion)) throw failure2(["不支持的分镜规划版本，请更新应用"]);
  if (![1, ALIGNMENT_VERSION].includes(alignmentVersion)) throw failure2(["不支持的字幕关联版本，请更新应用"]);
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
  if (shots.length > 2e4) throw failure2(["单次最多规划 20,000 个镜头，请按章节导入"]);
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
    if (plan?.sourceMode === "srt") throw failure2(["来源模式已改变，请重新规划"]);
    return;
  }
  if (plan?.sourceMode !== "srt") throw failure2(["SRT 模式缺少时间规划"]);
  if (input?.alignmentVersion != null && input.alignmentVersion !== (plan.alignmentVersion ?? 1)) throw failure2(["字幕关联版本与输入快照不一致，请重新规划"]);
  if (plan.sourceText !== sourceText || plan.sourceVersion !== sourceDocument(sourceText).version) throw failure2(["原文来源已改变，请重新规划"]);
  const srtText = input?.srtText ?? plan.srtText;
  if (input?.plannerVersion != null && input.plannerVersion !== (plan.plannerVersion ?? 1)) throw failure2(["分镜规划版本与输入快照不一致"]);
  const timeline = buildSrtTimeline(sourceText, srtText, { alignmentVersion: plan.alignmentVersion ?? 1, plannerVersion: plan.plannerVersion ?? 1 });
  if (!Array.isArray(plan.shots) || !plan.shots.length) throw failure2(["分镜计划为空"]);
  if (plan.shots.some((s) => typeof s.id !== "string" || !s.id.trim() || s.id.length > 256) || new Set(plan.shots.map((s) => s.id)).size !== plan.shots.length) throw failure2(["分镜身份无效或重复"]);
  const expectedVersion = plan.plannerVersion === 2 ? refreshSrtPlanTiming({ ...plan }, timeline).timelineVersion : timeline.timelineVersion;
  if (plan.timelineVersion !== expectedVersion || plan.baseTimelineVersion && plan.baseTimelineVersion !== timeline.timelineVersion || plan.srtText !== srtText) throw failure2(["SRT 来源或剪辑时间版本已改变，请重新规划"]);
  if (plan.alignmentVersion === ALIGNMENT_VERSION && canonicalJson(alignmentMetadata(plan)) !== canonicalJson(alignmentMetadata(timeline))) throw failure2(["字幕关联记录与来源不一致，请重新规划"]);
  let cursor = 0, cueCursor = 0;
  for (const shot of plan.shots || []) {
    generationSeconds(shot.durationMs);
    if (shot.startMs !== cursor || shot.endMs - shot.startMs !== shot.durationMs) throw failure2(["分镜时间线必须连续、无重叠且时长准确"]);
    while (cueCursor < timeline.cues.length && timeline.cues[cueCursor].endMs <= shot.startMs) cueCursor++;
    const overlaps = [];
    for (let i = cueCursor; i < timeline.cues.length && timeline.cues[i].startMs < shot.endMs; i++) overlaps.push(timeline.cues[i]);
    const hold = !overlaps.length;
    const expected = hold ? [timeline.cues[cueCursor - 1] || timeline.cues[0]] : overlaps;
    const subtitleRefs = expected.map((c) => c.id);
    const sourceRefs = [...new Set(expected.flatMap((c) => c.sourceRefs))];
    if (JSON.stringify(shot.subtitleRefs) !== JSON.stringify(subtitleRefs) || JSON.stringify(shot.sourceRefs) !== JSON.stringify(sourceRefs)) throw failure2(["镜头的字幕或原文引用与时间范围不一致"]);
    if (plan.alignmentVersion === ALIGNMENT_VERSION && JSON.stringify(shot.diagnosticIds || []) !== JSON.stringify([...new Set(expected.flatMap((c) => c.diagnosticIds || []))])) throw failure2(["镜头的识别差异记录与来源不一致"]);
    if (shot.videoDurationSeconds !== generationSeconds(shot.durationMs)) throw failure2(["视频生成时长与分镜时间不一致"]);
    if (plan.plannerVersion === 2) {
      const associations = rangeAssociations(timeline.cues, shot.startMs, shot.endMs);
      if (["speechRanges", "silenceRanges"].some((key) => canonicalJson(shot[key]) !== canonicalJson(associations[key]))) throw failure2(["镜头内的朗读或停顿区间与字幕不一致"]);
    }
    cursor = shot.endMs;
  }
  if (!plan.shots?.length || cursor !== timeline.durationMs) throw failure2(["分镜未完整覆盖 SRT 时间线"]);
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
function numberedText(value, marker = "分镜") {
  const firstField = marker === "镜头" ? "(?:镜头ID|镜头文案)" : "(?:时间|镜头文案)";
  const normalized = String(value || "").replace(/\r\n?/g, "\n").replace(new RegExp(`(^|\\n)\\s*${marker}\\s*(\\d+)\\s*[：:]?\\s*(?=${firstField}\\s*[：:])`, "g"), "$1" + marker + "$2\n");
  return [...normalized.matchAll(new RegExp(`(?:^|\\n)\\s*${marker}\\s*(\\d+)\\s*[：:]?\\s*\\n([\\s\\S]*?)(?=\\n\\s*${marker}\\s*\\d+\\s*[：:]?\\s*\\n|$)`, "g"))].map((m) => ({ order: Number(m[1]), body: m[2].trim() }));
}
function field(body, name) {
  return String(body || "").match(new RegExp(`^${name}\\s*[：:]\\s*(.*)$`, "m"))?.[1]?.trim() || "";
}
function references(body) {
  return sourceIds(field(body, "原文引用"));
}
function coverage(doc, shots) {
  const known = new Set(doc.units.map((u) => u.id));
  const seen = /* @__PURE__ */ new Set();
  const shared = /* @__PURE__ */ new Set();
  const errors = [];
  let previous = -1;
  const shotIds = /* @__PURE__ */ new Set();
  for (const shot of shots || []) {
    if (!shot.id || shotIds.has(shot.id)) errors.push("镜头身份缺失或重复");
    shotIds.add(shot.id);
    const refs = shot.sourceRefs || [];
    if (!refs.length) errors.push("存在未关联原文的分镜");
    const positions = refs.map((id2) => indexFor(doc).get(id2)?.position ?? -1);
    if (positions.some((p, i) => i && p !== positions[i - 1] + 1)) errors.push("每镜原文必须连续且按顺序排列");
    if (positions.length && positions[0] < previous) errors.push("分镜原文顺序倒置");
    if (positions.length) previous = positions[0];
    for (const id2 of refs) {
      if (!known.has(id2)) errors.push(`无效原文引用 ${id2}`);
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
  if (result.errors.length || result.missing.length) throw new Error([...result.errors, result.missing.length ? `原文未完整覆盖：${result.missing.slice(0, 8).join("、")}` : ""].filter(Boolean).join("；"));
  return result;
}
function draftPlan(doc, output, version) {
  const blocks = numberedText(output);
  if (!blocks.length || blocks.some((b, i) => b.order !== i + 1)) throw new Error("分镜编号必须连续，不能缺失或重复");
  const planVersion = version || `plan-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
  const shots = blocks.map((b, i) => ({ id: `${planVersion}-${i + 1}`, sourceRefs: references(b.body), script: b.body, review: { status: "PENDING", findings: [] } }));
  assertCoverage(doc, shots);
  return { version: planVersion, sourceVersion: doc.version, sourceText: doc.text, status: "DRAFT", shots };
}
function planOutput(plan) {
  return plan.shots.map((s, i) => `分镜${i + 1}
${s.script.replace(/^(?:镜头ID|原文引用|时间元数据)\s*[：:].*(?:\n|$)/gm, "").trim()}
镜头ID：${s.id}
原文引用：${s.sourceRefs.join("、")}${plan.sourceMode === "srt" ? "\n时间元数据：" + JSON.stringify({ startMs: s.startMs, endMs: s.endMs, durationMs: s.durationMs, subtitleRefs: s.subtitleRefs, videoDurationSeconds: s.videoDurationSeconds, kind: s.kind, speechRanges: s.speechRanges, silenceRanges: s.silenceRanges, fallbackReason: s.fallbackReason, diagnosticIds: s.diagnosticIds || [] }) : ""}`).join("\n\n");
}
function assertLocked(source, plan, input) {
  if (!plan || plan.status !== "LOCKED") throw new Error("请先核对原文并确认锁定分镜规划");
  const doc = sourceDocument(source);
  if (plan.sourceText !== doc.text || plan.sourceVersion !== doc.version) throw new Error("来源已变更，请重新规划");
  assertCoverage(doc, plan.shots);
  assertSrtPlan(source, plan, input);
  return doc;
}
function validateProductionIds(output, shots) {
  const blocks = numberedText(output, "镜头");
  const ids = blocks.map((b) => field(b.body, "镜头ID"));
  if (ids.length !== shots.length || ids.some((id2, i) => id2 !== shots[i].id)) throw new Error("制作资料镜头身份、数量或顺序与锁定规划不一致");
  return blocks;
}

// server/src/lib/image-reference-policy.mjs
var BATCH_REFERENCE_LIMIT = 8;
var BATCH_REFERENCE_MAX_BYTES = 512 * 1024;
var BATCH_REFERENCE_TOTAL_BYTES = BATCH_REFERENCE_LIMIT * BATCH_REFERENCE_MAX_BYTES;

// server/src/lib/image-model-capabilities.mjs
var BAILIAN_IMAGE_MODELS = [
  { id: "qwen-image-3.0-pro", name: "千问 Image 3.0 Pro · 百炼 · plan计划2", maxReferenceImages: 3 },
  { id: "wan2.7-image", name: "万相 2.7 Image · 百炼 · plan计划2", maxReferenceImages: 8 },
  { id: "wan2.7-image-pro", name: "万相 2.7 Image Pro · 百炼 · plan计划2", maxReferenceImages: 8 }
].map((model) => Object.freeze({
  ...model,
  vendor: "阿里百炼",
  provider: "bailian",
  providerAccount: "PLAN2",
  transport: "dashscope",
  billingMode: "subscription",
  supportsReferences: true,
  sizes: ["16:9", "4:3"],
  qualities: ["standard"],
  counts: [1],
  pricePerImage: null
}));

// server/src/lib/image-request-validation.mjs
var MAX_REFERENCE_DATA_LENGTH = 6 * 1024 * 1024;
var IMAGE_PROMPT_MAX_LENGTH = 4e3;

// server/src/lib/batch-image-production-fields.mjs
var videoVoiceOrMusic = "背景音乐|音乐(?!厅|教室|学校|学院|工作室|排练室|家|剧院|盒)|对口型(?:动作)?|人物声音|人物说话|角色说话|说出|说话|说道|开口(?!处|部位|位置|边缘|方向|朝向)|讲话|交谈|谈话声|对话|对白|旁白|台词|配音|唱歌|唱词|哼唱|配乐|人声|朗读|独白";
var silentTarget = `(?:(?:任何|一切|所有)\\s*)?(?:(?:人物|角色)(?:的)?\\s*)?(?:${videoVoiceOrMusic})`;
var silentPrefix = "(?:不(?:主动)?(?:出现|包含|加入|添加|播放|使用|提供|安排|生成|需要|允许)|没有|不含|无需|禁止|严禁|避免|不得|不要|不能|不会|不应当|不应|不可|不|无)";
var silentList = `${silentTarget}(?:\\s*(?:、|，|,|和|与|及|或|以及)\\s*${silentTarget})*`;
function assertSilentVideoPrompt(prompt) {
  let remaining = String(prompt || "");
  remaining = remaining.replace(/(?:对话|交谈|谈话)(?:已经|已)?结束(?:之后|以后|后)的(?:无声|静默|沉默|安静|沉寂)/g, (match) => " ".repeat(match.length));
  const maskConstraint = (match, offset, input) => {
    if (/(?:不|不要|没有|并非|不是|无需|不必)\s*$/.test(input.slice(0, offset))) return match;
    return " ".repeat(match.length);
  };
  remaining = remaining.replace(/非(?:任何)?人声/g, maskConstraint);
  remaining = remaining.replace(new RegExp(`${silentPrefix}\\s*(?:(?:出现|包含|加入|添加|播放|使用|发出|进行|有|让)\\s*)?${silentList}`, "g"), maskConstraint);
  remaining = remaining.replace(new RegExp(`(?:${videoVoiceOrMusic})\\s*[：:]\\s*(?:无|没有|不需要)(?=\\s*(?:[，,。；;\\n]|$))`, "g"), maskConstraint);
  const violation = remaining.match(new RegExp(videoVoiceOrMusic));
  if (violation) {
    throw new Error(`视频提示词包含人物声音或音乐指令（${violation[0]}）；请仅将视频提示词改为可见动作、环境声和动作音效，原文对白及旁白保留在镜头文案、语音分镜中`);
  }
}
var PRODUCTION_SHOT_FIELDS = Object.freeze(["镜头文案", "图片提示词", "视频提示词", "景别", "语音分镜", "音效"]);
function productionShotField(body, name) {
  const match = String(body || "").match(new RegExp(`^[ \\t]*${name}[ \\t]*[：:][ \\t]*`, "m"));
  if (!match) return "";
  return String(body).slice(match.index + match[0].length).split(/\n[ \t]*(?:镜头ID|原文引用|镜头文案|图片提示词|视频提示词|景别|语音分镜|音效|旁白)[ \t]*[：:]/)[0].trim();
}
function assertProductionShotFields(body, imageLayoutMode = null) {
  const missing = PRODUCTION_SHOT_FIELDS.filter((name) => !productionShotField(body, name));
  if (missing.length) throw new Error(`制作资料镜头字段不完整，缺少：${missing.join("、")}`);
  const image = productionShotField(body, "图片提示词");
  const positions = ["左上图片", "右上图片", "左下图片", "右下图片"].map((label2) => image.indexOf(label2));
  if (imageLayoutMode === "four-panel" && (!image.includes("物理空间位置") || !image.includes("分镜图片布局") || positions.some((position, index) => position < 0 || index && position <= positions[index - 1]))) {
    throw new Error("图片提示词未按四宫格输出，请包含物理空间位置、分镜图片布局，并依次补齐左上图片、右上图片、左下图片、右下图片");
  }
  if (imageLayoutMode === "single-image" && positions.every((position) => position >= 0)) throw new Error("图片提示词与单张画面模式不一致，请只描述一张完整画面");
}

// server/src/lib/replica-h3-prompt.mjs
var REPLICA_H3_FORMAT = "h3-fl2va";
var REPLICA_H3_PROMPT_LIMIT = 2e3;
var alignmentStart = "How the reference pictures align with the target video — Picture 1 (from Shot 1) aligns with the 0.00-second mark of the target video; Picture 2 (from Shot 1) aligns with the ";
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
    throw new Error("H3 视频提示词须为多行文本。");
  }
  const prompt = value.replace(/\r\n/g, "\n");
  if (prompt.length > REPLICA_H3_PROMPT_LIMIT) throw new Error(`H3 视频提示词最多 ${REPLICA_H3_PROMPT_LIMIT} 字。`);
  const [alignment, visualLine, soundLine, musicLine, ...extra] = prompt.split("\n\n");
  if (extra.length || ![alignment, visualLine, soundLine, musicLine].every((part) => part && !/[\r\n]/.test(part))) {
    throw new Error("H3 视频提示词需要四段，段落之间各留一个空行。");
  }
  const durationText = alignment.slice(alignmentStart.length, -alignmentEnd.length);
  const duration = Number(durationText);
  const validDuration = sourceTimed ? /^(?:[5-9]|1[0-5])\.\d{2}$/.test(durationText) && duration >= 5 && duration <= 15.08 : /^(?:[5-9]|1[0-5])\.00$/.test(durationText);
  if (!validDuration || alignment !== alignmentStart + durationText + alignmentEnd) {
    throw new Error("H3 首尾帧对齐句无效，须使用 Shot 1，首帧为 0.00 秒，尾帧须使用两位小数的生成时长。");
  }
  if (expectedDuration !== void 0 && duration !== expectedDuration) {
    throw new Error(`H3 文件尾帧须与生成时长 ${expectedDuration.toFixed(2)} 秒一致。`);
  }
  if (!visualLine.startsWith(visualField) || !visualLine.slice(visualField.length).trim() || !soundLine.startsWith(soundField) || !soundLine.slice(soundField.length).trim() || musicLine !== noMusic) {
    throw new Error("H3 须依次填写单镜画面、环境声和配乐字段，配乐固定填写 N/A。");
  }
  const visual = visualLine.slice(visualField.length);
  const sound = soundLine.slice(soundField.length);
  if (extraShots.test(visual)) throw new Error("H3 首尾帧提示词只允许一段连续的 [Shot 1]。");
  const visualDescription = visual.replace(/"[^"]*"/g, "");
  if (castMarkers.test(prompt) || vocalSound.test(visualDescription) || vocalSound.test(sound) || musicCue.test(visualDescription) || musicCue.test(sound) || soundMusic.test(sound)) {
    throw new Error("H3 视频只允许环境声和动作音效，人物声音、对白和配乐须移出提示词。");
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
  if (mode !== void 0 && mode !== REPLICA_PRESERVE_SPEED) throw new Error("无法识别复刻视频的时序模式。");
  if (!Number.isSafeInteger(targetMs) || targetMs < 1 || targetMs > 15e3) {
    throw new Error("复刻分镜时长须大于 0 且不超过 15 秒，较长镜头请拆分。");
  }
  const exactFrames = targetMs * REPLICA_OUTPUT_FPS / 1e3;
  if (!Number.isSafeInteger(outputFrames) || outputFrames < 2 || outputFrames !== Math.floor(exactFrames) && outputFrames !== Math.ceil(exactFrames)) {
    throw new Error("分镜需包含至少两个成品帧，并与原片时间线对齐。");
  }
  const renderMs = mode === REPLICA_PRESERVE_SPEED ? Math.max(targetMs, outputFrames * 1e3 / REPLICA_OUTPUT_FPS) : targetMs;
  if (modelFrames !== modelFramesFor(renderMs)) throw new Error("H3 生成帧数与分镜时长不一致。");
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
var IMAGE_LAYOUT_MODES = Object.freeze([
  { id: "four-panel", name: "四宫格", description: "每个分镜生成一张 2×2 拼图，导出时自动拆成四张。" },
  { id: "single-image", name: "单张画面", description: "每个分镜生成一张完整画面，导出时保留原图。" }
]);
var CHARACTER_TURNAROUND_SYSTEM_PROMPT = "人物三视图设定图，角色站立，正面、左侧面、背面三种视角并排展示，三视图比例与身高完全一致，姿势自然对称，双臂微微张开，完整全身，白色或浅灰纯色背景，专业角色设定稿风格，清晰线稿与精细上色，服装、发型、配饰、材质细节在三个视角中保持一致，无透视夸张，无裁切，无文字，无水印。";
var FOUR_PANEL_STORYBOARD_IMAGE_PROMPT = "画面构图硬性要求：只输出一张完整的 2×2 四宫格分镜拼图。画布内必须按左上、右上、左下、右下排列四个清晰独立的画面分区，并严格对应图片提示词中的四格描述；不要只输出单一画面，不要生成四张独立图片，不要在画面中加入文字、编号或水印。";
var SINGLE_IMAGE_STORYBOARD_IMAGE_PROMPT = "画面构图硬性要求：只输出一张完整的单幅画面。不得生成四宫格、拼图、画面分区或多张图片，不得出现左上、右上、左下、右下布局；用一个清晰构图完整表现当前分镜，保持人物、服装、场景、道具、动作和光线一致，无文字、编号或水印。";
var BATCH_IMAGE_RESOLUTION_PROMPT = "输出规格硬性要求：最终图片画布必须为 1920×1080 像素，宽高比 16:9；不得输出其他尺寸或比例。";
function isFourPanelStoryboardPrompt(value) {
  const prompt = String(value || "").replace(/\s+/g, " ").trim();
  const labels = ["左上图片", "右上图片", "左下图片", "右下图片"];
  let cursor = -1;
  return prompt.includes("物理空间位置") && prompt.includes("分镜图片布局") && labels.every((label2) => {
    const next = prompt.indexOf(label2, cursor + 1);
    if (next < 0) return false;
    cursor = next;
    return true;
  });
}
var IMAGE_STYLE_PRESETS = Object.freeze([
  { id: "anime-illustration", name: "动漫插画", prompt: "高品质动漫插画风格，清晰线稿，细腻上色与柔和光影，色彩协调，角色表情和材质细节准确，画面干净统一，无文字，无水印。" },
  { id: "japanese-cel-shaded", name: "日系赛璐璐", prompt: "日系赛璐璐动画美术风格，轮廓清晰，分区明快的平涂与简洁阴影，色彩纯净，画面具有专业动画设定感，无文字，无水印。" },
  { id: "cinematic-realism", name: "电影写实", prompt: "电影级写实视觉风格，真实材质与自然肤质，可信的光影和景深，克制调色，画面细节丰富且具有叙事氛围，无文字，无水印。" },
  { id: "chinese-illustration", name: "国风插画", prompt: "现代国风插画风格，东方审美构图，雅致配色，线条与装饰细节精致，传统韵味与当代视觉语言协调，无文字，无水印。" },
  { id: "ink-wash", name: "水墨", prompt: "中国水墨画风格，墨色浓淡自然，留白克制，笔触富有呼吸感，画面意境清雅，主体辨识清晰，无文字，无水印。" },
  { id: "watercolor", name: "水彩", prompt: "透明水彩插画风格，纸面肌理细腻，色彩轻盈通透，边缘自然晕染，光感柔和，主体层次清晰，无文字，无水印。" },
  { id: "oil-painting", name: "油画", prompt: "写实油画风格，富有层次的笔触与颜料质感，色彩厚重而协调，光影饱满，画面具有艺术收藏级完成度，无文字，无水印。" },
  { id: "3d-animation", name: "3D 动画", prompt: "高品质 3D 动画电影风格，造型精致，材质可信，柔和全局光照，画面明快且有电影级细节，无文字，无水印。" },
  { id: "pixel-art", name: "像素艺术", prompt: "精致像素艺术风格，像素颗粒和色块边界清晰，有限调色但层次丰富，构图可读性强，保持主体特征一致，无文字，无水印。" },
  { id: "children-picture-book", name: "儿童绘本", prompt: "温暖儿童绘本插画风格，造型亲和，色彩柔和明快，构图清楚，细节具有手绘温度，适合叙事阅读，无文字，无水印。" }
]);
function getImageStyle(styleId, customStyles = []) {
  if (isCustomImageStyleId(styleId)) return customStyles.find((item) => item.id === styleId);
  return IMAGE_STYLE_PRESETS.find((item) => item.id === styleId) || IMAGE_STYLE_PRESETS[0];
}
function normalizeImageLayoutMode(value) {
  return IMAGE_LAYOUT_MODES.some((item) => item.id === value) ? value : DEFAULT_IMAGE_LAYOUT_MODE;
}
function composeImagePrompt({ targetType, targetPrompt, styleId, styleSnapshot, imageLayoutMode = DEFAULT_IMAGE_LAYOUT_MODE }) {
  const target = String(targetPrompt || "").trim();
  const style = styleSnapshot ?? getImageStyle(styleId);
  if (!style) throw new Error("自定义画风不可用，请重新选择画风。");
  const layoutMode = normalizeImageLayoutMode(imageLayoutMode);
  return [
    target,
    targetType === "scene" && layoutMode === "four-panel" && isFourPanelStoryboardPrompt(target) ? FOUR_PANEL_STORYBOARD_IMAGE_PROMPT : "",
    targetType === "scene" && layoutMode === "single-image" ? SINGLE_IMAGE_STORYBOARD_IMAGE_PROMPT : "",
    targetType === "character" ? CHARACTER_TURNAROUND_SYSTEM_PROMPT : "",
    BATCH_IMAGE_RESOLUTION_PROMPT,
    `画风系统提示词：${style.prompt}`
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
  ["雨后的旧站台", "傍晚的旧火车站，雨水沿着玻璃顶棚滑落，女孩攥着一封未拆开的信，站台尽头有一束暖光。", "电影感中景，雨后站台，暖黄灯光与冷灰天空对比，女孩侧身握着信件，细腻胶片质感"],
  ["列车缓缓进站", "列车的灯光穿过雨幕，女孩抬头望向车门，风吹起她浅色风衣的衣角。", "低机位广角，列车驶入雨夜站台，车灯形成柔和光晕，人物在画面右侧，电影叙事构图"],
  ["熟悉的身影", "车门打开，一位撑着黑伞的人停在门口。女孩向前迈了一步，又克制地停下。", "长焦中景，打开的列车门与人物对望，雨滴前景虚化，克制的情绪张力，写实电影光影"],
  ["信被风吹开", "风把信纸吹开，字迹在暖光里轻轻晃动。女孩低头读信，眼眶微红。", "特写，手中的信纸与雨滴，暖光照亮纸面，背景化为柔焦的列车灯光，细节丰富"],
  ["并肩离开", "两人没有说话，撑同一把伞走向站台出口，列车在身后缓慢离开。", "背影远景，雨夜站台，两人共伞离开，列车尾灯拉出微弱光轨，留白与叙事感"],
  ["新的清晨", "清晨的窗边，信被放进书里，窗外的城市重新明亮起来。", "安静室内，窗边书桌与摊开的书，清晨自然光，温柔克制的收束镜头"]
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
    keywords: index % 2 ? ["雨夜", "人物", "情绪"] : ["叙事", "电影感", "光影"],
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
  if (plan.sourceText !== next.sourceText || plan.sourceVersion !== sourceDocument(next.sourceText).version) throw new Error("原文已修改，草案不会覆盖当前项目");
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
    title: `分镜${i + 1}：${field(shot.script, "场景名称") || "未命名场景"}`,
    script: shot.script,
    sourceRefs: [...shot.sourceRefs],
    review: shot.review,
    ...plan.sourceMode === "srt" ? { startMs: shot.startMs, endMs: shot.endMs, durationMs: shot.durationMs, subtitleRefs: [...shot.subtitleRefs], kind: shot.kind, speechRanges: shot.speechRanges, silenceRanges: shot.silenceRanges, fallbackReason: shot.fallbackReason, fallbackStage: shot.fallbackStage, diagnosticIds: [...shot.diagnosticIds || []] } : {},
    videoDurationSeconds: plan.sourceMode === "srt" ? generationSeconds(shot.durationMs) : previous.get(shot.id)?.videoDurationSeconds ?? normalizeVideoDurationSeconds(next.defaultVideoDurationSeconds),
    prompt: previous.get(shot.id)?.prompt || "",
    keywords: (field(shot.script, "出场角色") || "").split(/[、，,]/).filter(Boolean)
  }));
  next.stage = 3;
  next.maxStage = Math.max(3, next.maxStage || 1);
  next.updatedAt = now();
  return next;
}
function createProject({ title = "未命名项目", sourceText = "", instruction = "", imageStyleId = "anime-illustration", imageLayoutMode = DEFAULT_IMAGE_LAYOUT_MODE, sourceMode = "text", srtText = "" } = {}) {
  const timestamp2 = now();
  return {
    id: id("project"),
    version: BATCH_IMAGE_STORAGE_VERSION,
    title: String(title).trim() || "未命名项目",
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
  const parts = matches.length ? matches : [[null, "1", "未命名场次", output]];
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
    scene.title = `场次${index + 1}：${String(match[2] || "未命名场次").trim()}`;
    scene.script = String(match[3] || "").trim() || "事件1：请补充此场次的具体事件。";
    scene.prompt = "";
    scene.keywords = ["待分镜", "剧本"];
    scene.status = "READY";
    return scene;
  });
  next.updatedAt = now();
  return next;
}
function normalizeProductionShotOutput(value) {
  return String(value || "").replace(/\r\n?/g, "\n").replace(/(^|\n)\s*镜头\s*(\d+)\s*[：:]?\s*(?=镜头文案\s*[：:])/g, "$1镜头$2\n").replace(/\n{3,}/g, "\n\n").trim();
}
function isFourPanelImagePrompt(value) {
  const prompt = String(value || "").replace(/\s+/g, " ").trim();
  if (!prompt.includes("物理空间位置") || !prompt.includes("分镜图片布局")) return false;
  const labels = ["左上图片", "右上图片", "左下图片", "右下图片"];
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
    const prompts2 = new Map(blocks.map((b) => [field(b.body, "镜头ID"), field(b.body, "图片提示词")]).filter(([, prompt]) => imagePromptMatchesLayout(prompt, next.imageLayoutMode)));
    const videoPrompts2 = new Map(blocks.map((b) => [field(b.body, "镜头ID"), field(b.body, "视频提示词")]).filter(([, prompt]) => Boolean(prompt)));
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
    if (next.plan.sourceText !== source.text || next.plan.sourceVersion !== source.version) throw new Error("来源已变更，请重新规划");
    assertCoverage(source, next.plan.shots);
    if (assets.planVersion && assets.planVersion !== next.plan.version) throw new Error("规划版本已改变，旧结果不能覆盖当前项目");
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
    screenplay ? `分镜文案：${screenplay}` : "",
    visualPrompt ? `图片提示词：${visualPrompt}` : ""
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
  const alignment = "How the reference pictures align with the target video — Picture 1 (from Shot 1) aligns with the 0.00-second mark of the target video; Picture 2 (from Shot " + scenes.length + ") aligns with the " + duration.toFixed(2) + "-second mark of the target video.";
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
var PANELS = [["topLeft", "左上图片"], ["topRight", "右上图片"], ["bottomLeft", "左下图片"], ["bottomRight", "右下图片"]];
var dialogueSources = ["external-srt", "embedded-subtitles", "burned-in-subtitles", "local-transcript", "unavailable"];
function invalid(field2, reason) {
  throw new Error(`${field2}：${reason}`);
}
function object(value, label2) {
  if (!value || typeof value !== "object" || Array.isArray(value)) invalid(label2, "必须为对象");
  return value;
}
function list(value, label2, min = 0) {
  if (!Array.isArray(value) || value.length < min) invalid(label2, min ? "至少需要一项" : "必须为数组");
  return value;
}
function line(value, label2, max = 4e3) {
  if (typeof value !== "string" || !value.trim() || value.length > max || /[\x00-\x1f\u0085\u2028\u2029]/u.test(value)) {
    invalid(label2, `请输入 1–${max} 字的单行文本`);
  }
  return value.trim();
}
function number(value, label2, min, max = Number.MAX_SAFE_INTEGER) {
  if (!Number.isSafeInteger(value) || value < min || value > max) invalid(label2, "整数超出允许范围");
  return value;
}
function entities(value, label2, min = 0) {
  const byId = /* @__PURE__ */ new Map();
  const names = /* @__PURE__ */ new Set();
  list(value, label2, min).forEach((entry, i) => {
    const field2 = `${label2}第 ${i + 1} 项`;
    const item = object(entry, field2);
    const id2 = line(item.id, `${field2} ID`, 64);
    const name = line(item.name, `${field2}名称`, 80);
    if (!/^[a-zA-Z0-9_-]+$/.test(id2) || byId.has(id2)) invalid(field2, "ID 无效或重复");
    if (/[、，,\[\]]/u.test(name) || name === "无" || names.has(name.toLowerCase())) invalid(field2, "名称无效或重复");
    names.add(name.toLowerCase());
    const description = line(item.description, `${field2}设定`, 1200);
    if (description.includes("[名称]")) invalid(field2, "设定中不能包含资料分隔标记 [名称]");
    byId.set(id2, { name, description });
  });
  return byId;
}
function decodeVideoProductionFile(bytes) {
  if (!bytes.length || bytes.length > MAX_VIDEO_PRODUCTION_BYTES) invalid("制作文件", "文件须大于 0 且不超过 8 MiB");
  try {
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    invalid("制作文件", "请选择有效的 UTF-8 JSON 文件");
  }
}
function readDelivery(value) {
  const input = object(value, "制作文件");
  if (input.format !== FORMAT || ![1, 2, 3, 4].includes(input.version)) invalid("制作文件", "无法识别的格式或版本，仅支持 AI Perfect 制作文件 v1 至 v4");
  const version = input.version;
  const hasDialogueTimeline = version >= 3;
  const v4 = version === 4;
  const useSourceAudio = input.audioMode === "source";
  const useDubbedAudio = input.audioMode === "dubbed";
  const useExternalAudio = useSourceAudio || useDubbedAudio;
  if (input.audioMode !== void 0 && (!v4 || !useExternalAudio)) invalid("音轨模式", "仅 v4 支持 source 或 dubbed 模式。");
  const targetLanguage = input.targetLanguage !== void 0 ? line(input.targetLanguage, "目标语种", 32) : "";
  if (targetLanguage && !/^[a-zA-Z][a-zA-Z -]*$/.test(targetLanguage)) invalid("目标语种", "请填写英文语种名，例如 English。");
  const videoPromptFormat = input.videoPromptFormat;
  if (videoPromptFormat !== void 0 && (version === 1 || videoPromptFormat !== REPLICA_H3_FORMAT)) {
    invalid("制作文件", "视频提示词格式仅支持四宫格制作文件的 h3-fl2va。");
  }
  const videoTiming = input.videoTiming;
  if (videoTiming !== void 0 && (videoTiming !== REPLICA_SOURCE_TIMING || videoPromptFormat !== REPLICA_H3_FORMAT)) {
    invalid("制作文件", "按原片时长交付仅支持 H3 四宫格制作文件。");
  }
  if (hasDialogueTimeline && videoTiming !== REPLICA_SOURCE_TIMING) invalid("制作文件", "v3 和 v4 需要按原片时间生成的 H3 四宫格。");
  const layout = version >= 2 ? "four-panel" : "single-image";
  const title = line(input.title, "项目标题", 80);
  const source = object(input.source, "视频来源");
  const sha256 = source.sha256;
  if ((useSourceAudio || sha256 !== void 0) && (!useSourceAudio || typeof sha256 !== "string" || !/^[0-9a-f]{64}$/.test(sha256))) {
    invalid("视频来源", "原片 SHA-256 无效。");
  }
  const durationMs = number(source.durationMs, "原片时长", 1);
  const startMs = number(source.startMs, "分析起点", 0, durationMs - 1);
  const endMs = number(source.endMs, "分析终点", startMs + 1, durationMs);
  const width = number(source.width, "原片宽度", 1);
  const height = number(source.height, "原片高度", 1);
  if (!dialogueSources.includes(source.dialogueSource)) invalid("台词来源", "请选择一种受支持的字幕来源或标注未提取");
  const characters = entities(input.characters, "人物");
  const locations = entities(input.locations, "场景", 1);
  const props = version >= 2 ? entities(input.props, "道具") : null;
  const speakers = hasDialogueTimeline ? input.characters.filter((person) => person.voice !== void 0).map((person) => {
    const voice = line(person.voice, "人物 " + person.id + " 声音描述", 250);
    if (/[<>]|\[Shot|\(S\d/iu.test(voice)) invalid("声音描述", "不能包含提示词控制标记。");
    return { id: person.id, name: characters.get(person.id).name, voice };
  }) : [];
  const speakerIds = new Set(speakers.map((speaker) => speaker.id));
  const shots = [];
  const acts = list(input.acts, "场次", 1).map((value2, i) => {
    const entry = object(value2, `场次 ${i + 1}`);
    const act = { title: line(entry.title, `场次 ${i + 1} 标题`, 80), shots: [] };
    for (const value3 of list(entry.shots, `场次 ${i + 1} 的分镜`, 1)) {
      const order = shots.length + 1;
      const label2 = `分镜 ${order}`;
      const entry2 = object(value3, label2);
      if (entry2.order !== order) invalid(label2, "编号须从 1 连续递增");
      const begin = shots.at(-1)?.endMs ?? startMs;
      if (entry2.startMs !== begin) invalid(label2, "起点须紧接上一个分镜或分析起点");
      const end = number(entry2.endMs, `${label2} 终点`, begin + 1, endMs);
      if (useExternalAudio && end - begin < 5e3) invalid(label2, "连续长镜至少 5 秒，请先与相邻动作重新规划成一镜。");
      if (entry2.frameGuides !== void 0 && (!useExternalAudio || entry2.frameGuides !== "endpoints")) {
        invalid(label2, "固定机位的首尾帧约束仅支持连续长镜。");
      }
      const location = locations.get(entry2.locationId);
      if (!location) invalid(label2, "场景引用不存在");
      const cast = list(entry2.characterIds, `${label2} 出场人物`).map((id2) => characters.get(id2)?.name);
      if (cast.includes(void 0) || new Set(cast).size !== cast.length) invalid(label2, "出场人物引用无效或重复");
      const records = [];
      const dialogue = list(entry2.dialogue, `${label2} 台词`).map((value4, i2) => {
        const field2 = `${label2} 第 ${i2 + 1} 条台词`;
        const item = object(value4, field2);
        const speaker = item.speakerId === null ? "说话人未确认" : characters.get(item.speakerId)?.name;
        if (!speaker) invalid(field2, "说话人引用不存在；不确定时填写 null");
        const text = line(item.text, field2, 1e3);
        if (hasDialogueTimeline) {
          const id2 = line(item.id, field2 + "标识", 64);
          const language = line(item.language, field2 + "语种", 32);
          if (!/^[\w-]+$/.test(id2) || !/^[a-zA-Z][a-zA-Z -]*$/.test(language) || /[<>]|\[Shot|\(S\d/iu.test(text) || !speakerIds.has(item.speakerId)) invalid(field2, "台词标识、语种、说话人或文本无效。");
          const lineStart = number(item.startMs, field2 + "起点", begin, end - 1);
          const lineEnd = number(item.endMs, field2 + "终点", lineStart + 1, end);
          const delivery = item.delivery;
          if (!["on-screen", "off-screen", "narration"].includes(delivery) || delivery === "on-screen" && !entry2.characterIds.includes(item.speakerId)) invalid(field2, "发声方式与出场人物不一致。");
          if (lineStart < (records.at(-1)?.endMs ?? begin)) invalid(field2, "交叠发声需人工拆解确认。");
          if (records.some((record) => record.id === id2)) invalid(field2, "同一镜内台词标识重复。");
          records.push({ id: id2, speakerId: item.speakerId, language, text, startMs: lineStart, endMs: lineEnd, delivery });
        }
        return `${speaker}：${text}`;
      });
      const status = entry2.dialogueStatus;
      if (!["captured", "none", "unavailable"].includes(status) || status === "captured" !== Boolean(dialogue.length) || source.dialogueSource === "unavailable" && status === "captured") invalid(label2, "台词状态与内容或字幕来源不一致");
      if (hasDialogueTimeline && entry2.audioReviewed !== (status !== "unavailable")) invalid(label2, "对白齐全或确认无对白时需要复核原声音轨。");
      const dialogueNote = hasDialogueTimeline && entry2.dialogueNote !== void 0 ? line(entry2.dialogueNote, label2 + "原声备注", 1e3) : "";
      const framing = line(entry2.framing, `${label2} 景别与机位`, 160);
      const position = line(entry2.position, `${label2} 画面站位`, 500);
      let imagePrompt;
      let lighting;
      if (version >= 2) {
        lighting = line(entry2.lighting, `${label2} 光照与环境状态`, 400);
        const uses = list(entry2.props, `${label2} 可见道具`);
        const usedIds = /* @__PURE__ */ new Set();
        const objects = uses.map((use) => {
          const item = object(use, `${label2} 道具`);
          const prop = props.get(item.id);
          if (!prop || usedIds.has(item.id)) invalid(label2, "道具引用无效或重复");
          usedIds.add(item.id);
          return `${prop.name}（固定设定：${prop.description}｜本镜状态：${line(item.state, `${label2} 道具状态`, 250)}）`;
        });
        const panels = object(entry2.panels, `${label2} 四宫格`);
        const layoutText = PANELS.map(([key, name]) => `${name}：${line(panels[key], `${label2} ${name}`, 500)}`).join("；");
        const castDesign = entry2.characterIds.map((id2) => characters.get(id2)).map((person) => `${person.name}（${person.description}）`).join("、");
        imagePrompt = [
          `物理空间位置：${location.name}。固定布局：${location.description}。本镜站位与取景：${position}。景别与机位：${framing}。`,
          `本镜光照与环境：${lighting}。`,
          castDesign ? `出场人物与造型：${castDesign}。` : "画面中没有出场人物。",
          objects.length ? `可见道具：${objects.join("；")}。` : "",
          "四格沿用同一套空间关系与造型。仅在取景范围内呈现相关主体、物件与地标。",
          `分镜图片布局：${layoutText}。`
        ].filter(Boolean).join(" ");
      } else {
        imagePrompt = line(entry2.imagePrompt, `${label2} 生图提示词`);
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
        videoPrompt = line(entry2.videoPrompt, `${label2} 视频提示词`, 2e3);
      }
      const shot = {
        order,
        startMs: begin,
        endMs: end,
        location: location.name,
        cast,
        status,
        dialogue: dialogue.join("；") || (status === "none" ? "无" : hasDialogueTimeline ? "待核对原声" + (dialogueNote ? "。" + dialogueNote : "") : "未提取（缺少可核验字幕）"),
        description: line(entry2.description, `${label2} 画面描述`, 800),
        framing,
        position,
        imagePrompt,
        lighting,
        videoPrompt,
        replicaTiming
      };
      if (hasDialogueTimeline) {
        const references2 = replicaShotReferences(characters, locations, props, entry2);
        if (references2.length > BATCH_REFERENCE_LIMIT) invalid(label2, "同镜必需的参考图超过 " + BATCH_REFERENCE_LIMIT + " 张。");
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
  if (shots.at(-1).endMs !== endMs) invalid("分析范围", "最后一个分镜须结束于分析终点");
  let replicaProduction;
  if (hasDialogueTimeline) {
    const sampleShots = list(input.sampleShots, "样片编号", 1).map((order) => number(order, "样片编号", 1, shots.length));
    if (new Set(sampleShots).size !== sampleShots.length) invalid("样片编号", "不能重复。");
    const previousLines = /* @__PURE__ */ new Map();
    const connections = /* @__PURE__ */ new Set();
    for (const shot of shots) for (const record of shot.replicaShot.dialogue) {
      const previous = previousLines.get(record.id);
      if (previous) {
        if (shot.order !== previous.order + 1 || record.startMs !== shot.startMs || previous.record.endMs !== shot.startMs || record.speakerId !== previous.record.speakerId || record.language !== previous.record.language) {
          invalid("分镜 " + shot.order, "跨镜台词必须连续且说话人与语种相同。");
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
      for (const value2 of list(input.videoGroups, "视频生成段", 1)) {
        const field2 = "视频生成段（应从分镜 " + next + " 开始）";
        const shotOrders = list(object(value2, field2).shotOrders, field2 + " 的分镜编号", 1);
        if (useExternalAudio && shotOrders.length !== 1) invalid(field2, "连续长镜模式每段恰好一镜。");
        const members = shotOrders.map((order) => {
          if (order !== next || !shots[next - 1]) invalid(field2, "须按原顺序连续列出，每镜只出现一次，预期分镜 " + next);
          return shots[next++ - 1];
        });
        const first = members[0], last = members.at(-1);
        const label2 = "视频生成段（分镜 " + first.order + "–" + last.order + "）";
        if (connections.has(last.order)) invalid(label2, "段尾切断连续对白，请将相邻分镜归入同一段。");
        let timing;
        try {
          timing = planReplicaVideoTiming(first.startMs, last.endMs, startMs, REPLICA_PRESERVE_SPEED);
        } catch (error) {
          invalid(label2, error.message);
        }
        if (composeReplicaSpeechPrompt({ replicaProduction }, members, timing).length > 12e3) {
          invalid(label2, "组装后的 H3 提示词超过 12000 字符，请在对白停顿处拆分或精简。");
        }
        for (const member of members) {
          member.replicaShot.groupOrders = shotOrders.slice();
          member.replicaShot.videoGroup = timing;
        }
      }
      if (next <= shots.length) invalid("视频生成段", "缺少分镜 " + next + " 起的生成段。");
    }
    for (let first = 0; !v4 && first < shots.length; first++) {
      let last = first;
      while (connections.has(last + 1)) last++;
      const orders = shots.slice(first, last + 1).map((shot) => shot.order);
      if (orders.length > 1 && shots[last].endMs - shots[first].startMs > 15e3) {
        invalid("分镜 " + orders[0] + "–" + orders.at(-1), "相连的跨镜对白超过 15 秒。请复核原声，并在实际停顿处将对白分成独立记录。");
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
  return [...entries.values()].map(({ name, description }) => `[名称]${name}
[别名]${name}
[描述]${description}`).join("\n\n");
}
function buildVideoProductionProject(input) {
  const { title, version, layout, videoPromptFormat, videoTiming, replicaProduction, source, characters, locations, acts, shots } = readDelivery(input);
  const paragraphs = shots.map((s) => `${s.location}。
${s.description}
出场人物：${s.cast.join("、") || "无"}
台词：${s.dialogue}`);
  const sourceText = paragraphs.join("\n\n");
  if (sourceText.length > 1e5) invalid("导入原文", "超过 100,000 字，请按连续区间拆分交付");
  const doc = sourceDocument(sourceText);
  let offset = 0;
  let unitIndex = 0;
  const refs = paragraphs.map((paragraph) => {
    const end = offset + paragraph.length;
    const ids = [];
    while (unitIndex < doc.units.length && doc.units[unitIndex].start < end) ids.push(doc.units[unitIndex++].id);
    offset = end + 2;
    return ids.join("、");
  });
  let project = createProject({ title, sourceText, imageStyleId: STYLE, imageLayoutMode: layout });
  const script = acts.map((act, i) => [
    `场次${i + 1}：${act.title}`,
    ...act.shots.map((s, j) => `事件${j + 1}：${s.location}，${s.description}
台词记录：${s.dialogue}
原文引用：${refs[s.order - 1]}`)
  ].join("\n")).join("\n\n");
  project = applyScriptToProject(project, script);
  const storyboard = shots.map((s, i) => {
    const seconds = (s.endMs - s.startMs) / 1e3;
    return [
      `分镜${s.order}`,
      `时间：原片 ${s.startMs / 1e3}–${s.endMs / 1e3} 秒（参考）`,
      `分镜时长：${seconds}秒`,
      `镜头细分时长：0–${seconds}秒，${s.description}`,
      `场景名称：${s.location}`,
      `画面信息：${s.framing}，${s.description}${s.lighting ? `。光照与环境：${s.lighting}` : ""}`,
      `出场角色：${s.cast.join("、") || "无"}`,
      `绝对位置：${s.position}`,
      `角色行为：${s.description}`,
      `对话信息：${s.dialogue}`,
      `原文引用：${refs[i]}`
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
      `镜头ID：${plan.shots[i].id}`,
      `原文引用：${refs[i]}`,
      `镜头文案：0–${(s.endMs - s.startMs) / 1e3}秒，${s.description}`,
      `图片提示词：${s.imagePrompt}`,
      `视频提示词：${s.videoPrompt || "保持当前构图与主体状态，画面轻微自然变化，保留环境底噪。"}`,
      `景别：${s.framing}`,
      `语音分镜：${s.dialogue}`,
      "音效：环境底噪"
    ].join("\n");
    try {
      assertProductionShotFields(body, layout);
      if (!videoPromptFormat) assertSilentVideoPrompt(s.videoPrompt || "");
    } catch (error) {
      invalid(`分镜 ${s.order}`, error.message);
    }
    return `镜头${s.order}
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
    if (scene.prompt !== shots[i].imagePrompt) invalid(`分镜 ${i + 1}`, "生图提示词未正确应用到项目");
    const targetPrompt = composeSceneTargetPrompt(scene, scene.prompt, { visualOnly: true });
    const prompt = composeImagePrompt({ targetType: "scene", targetPrompt, styleId: STYLE, imageLayoutMode: layout });
    if (prompt.length > IMAGE_PROMPT_MAX_LENGTH) invalid(`分镜 ${i + 1}`, `组装后的生图提示词为 ${prompt.length} 字，最多 ${IMAGE_PROMPT_MAX_LENGTH} 字`);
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
