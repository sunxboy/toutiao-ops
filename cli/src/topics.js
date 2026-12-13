/**
 * topics.js — 话题解析/归一化纯函数（无浏览器依赖，可单测）。
 *
 * 支持三种输入形态，合并去重：
 *   --topic A --topic B      （commander repeatable，得到数组）
 *   --topic "A,B"            （逗号分隔）
 *   --topics "A,B,C"         （逗号分隔列表）
 * 中文逗号/顿号也作分隔符。话题名自动剥掉首尾 # 与空白。
 */

export const MAX_TOPIC_LENGTH = 30;

/** 归一化单个话题名；不合法返回 { ok:false, reason }。 */
export function normalizeTopic(raw) {
  if (typeof raw !== 'string') return { ok: false, raw, reason: 'not_a_string' };
  const name = raw.trim().replace(/^#+/, '').replace(/#+$/, '').trim();
  if (!name) return { ok: false, raw, reason: 'empty' };
  if (/\s/.test(name)) return { ok: false, raw, reason: 'contains_whitespace' };
  if (name.includes('#')) return { ok: false, raw, reason: 'contains_hash' };
  if ([...name].length > MAX_TOPIC_LENGTH) return { ok: false, raw, reason: 'too_long' };
  return { ok: true, name };
}

/** 把 string | string[] | undefined 拆成原始片段数组（按逗号/中文逗号/顿号拆）。 */
export function splitTopicInput(input) {
  if (input == null) return [];
  const parts = Array.isArray(input) ? input : [input];
  const out = [];
  for (const part of parts) {
    if (typeof part !== 'string') { out.push(part); continue; }
    for (const seg of part.split(/[,，、]/)) {
      if (seg.trim()) out.push(seg);
    }
  }
  return out;
}

/**
 * 解析全部话题输入。
 * 返回 { topics: string[], rejected: [{raw, reason}] }，topics 已去重（大小写不敏感）。
 */
export function parseTopics(...inputs) {
  const topics = [];
  const rejected = [];
  const seen = new Set();
  for (const input of inputs) {
    for (const raw of splitTopicInput(input)) {
      const r = normalizeTopic(raw);
      if (!r.ok) { rejected.push({ raw: r.raw, reason: r.reason }); continue; }
      const key = r.name.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      topics.push(r.name);
    }
  }
  return { topics, rejected };
}

/** 从 publish opts 收集话题：opts.topic（可重复/逗号）+ opts.topics（逗号列表）。 */
export function collectTopics(opts = {}) {
  return parseTopics(opts.topic, opts.topics);
}

/**
 * 从页面文本里识别平台话题上限提示，如「最多添加5个话题」「最多可选 10 个」。
 * 识别不到返回 null（不臆测上限）。
 */
/**
 * 话题输入框选择器（2026-12-13 实测）：未填时 placeholder=「请输入」，
 * 填入第 1 个后 placeholder 变为空（「还可以添加9个话题」是 suffix div），原选择器随即失效，
 * 后续话题全填不进去。须同时匹配两种 placeholder。
 */
export const TOPIC_INPUT_SELECTOR =
  'input.arco-input-tag-input, input[placeholder="请输入"]';

/** 从页面文本识别「还可以添加N个话题」的剩余名额；识别不到返回 null。 */
export function topicRemainingFromText(text) {
  if (!text) return null;
  const m = String(text).match(/还可以添加\s*(\d{1,2})\s*个话题/);
  return m ? parseInt(m[1], 10) : null;
}

export function topicCapFromText(text) {
  if (!text) return null;
  const m = String(text).match(/最多(?:添加|可选|选择|可添加)?\s*(\d{1,2})\s*个(?:话题|标签)?/);
  if (!m) return null;
  const cap = parseInt(m[1], 10);
  return cap > 0 ? cap : null;
}

/**
 * 汇总话题填写结果。applied 只能由调用方在拿到 DOM 证据后填入；
 * 本函数只做记账：requested 中未 applied 的一律进 skipped（带原因）。
 */
export function summarizeTopicResults(requested, applied, skipReasons = {}) {
  const appliedSet = new Set(applied);
  const skipped = requested
    .filter((t) => !appliedSet.has(t))
    .map((t) => ({ topic: t, reason: skipReasons[t] || 'not_confirmed_in_dom' }));
  return {
    topics_requested: [...requested],
    topics_applied: requested.filter((t) => appliedSet.has(t)),
    topics_skipped: skipped,
  };
}
