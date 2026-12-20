/**
 * 视频作品声明（v0.3.11 发布流程定稿 2026-12-20）：
 * - 默认且仅勾「AI生成」，绝不默认带「取自站外」；
 * - 来源类声明互斥（取自站外/引用站内/自行拍摄/AI生成 不可并存）；
 * - 回执 applied/verified 只认 DOM 实勾状态核验，读不到不假报。
 */

export const VIDEO_DECLARATIONS = [
  '取自站外', '引用站内', '自行拍摄', 'AI生成', '虚构演绎', '投资观点', '健康医疗',
];

export const DEFAULT_VIDEO_DECLARATIONS = ['AI生成'];

// 来源类声明：描述素材来源，互斥不可多选（与 en-video check_publish 同口径）
const SOURCE_DECLARATIONS = ['取自站外', '引用站内', '自行拍摄', 'AI生成'];

// 平台页面上的完整标签文本（部分声明带后缀说明）
export const DECLARATION_LABELS = {
  '取自站外': '取自站外',
  '引用站内': '引用站内',
  '自行拍摄': '自行拍摄',
  'AI生成': 'AI生成',
  '虚构演绎': '虚构演绎，故事经历',
  '投资观点': '投资观点，仅供参考',
  '健康医疗': '健康医疗分享，仅供参考',
};

/**
 * 解析 --declaration 输入。未传/空 → 默认 ['AI生成']。
 * 非枚举、来源类互斥并存 → 抛错（发布前拦截，不带病上页）。
 */
export function resolveDeclarations(input) {
  let items;
  if (input == null) items = [];
  else if (Array.isArray(input)) items = input.flatMap(s => String(s).split(/[,，]/));
  else items = String(input).split(/[,，]/);
  items = items.map(s => s.trim()).filter(Boolean);
  if (items.length === 0) return [...DEFAULT_VIDEO_DECLARATIONS];

  const deduped = [...new Set(items)];
  for (const d of deduped) {
    if (!VIDEO_DECLARATIONS.includes(d)) {
      throw new Error(
        `作品声明不合法: ${d}（可选项: ${VIDEO_DECLARATIONS.join(',')}）`);
    }
  }
  const sources = deduped.filter(d => SOURCE_DECLARATIONS.includes(d));
  if (sources.length > 1) {
    throw new Error(`来源类作品声明互斥，不可并存: ${sources.join(',')}`);
  }
  return deduped;
}

/**
 * 按 DOM 实勾状态规划点击：已勾的不点（避免点掉），
 * 未请求的已勾项点掉（如平台预勾的取自站外），
 * 状态未知（缺失/null）按未勾处理，点击后由核验兜底。
 */
export function planDeclarationClicks(states, requested) {
  const s = states || {};
  const check = requested.filter(d => s[d] !== true);
  const uncheck = VIDEO_DECLARATIONS.filter(
    d => !requested.includes(d) && s[d] === true);
  return { check, uncheck };
}

/**
 * 回执汇总：applied 只含 DOM 核验为实勾的请求项；
 * verified 要求请求项全实勾且无额外实勾；状态读不到（null）不假报。
 */
export function summarizeDeclarations(requested, states) {
  if (!states) {
    return {
      declarations_requested: [...requested],
      declarations_applied: [],
      declarations_extra_checked: [],
      declarations_verified: false,
    };
  }
  const applied = requested.filter(d => states[d] === true);
  const extra = VIDEO_DECLARATIONS.filter(
    d => !requested.includes(d) && states[d] === true);
  return {
    declarations_requested: [...requested],
    declarations_applied: applied,
    declarations_extra_checked: extra,
    declarations_verified: applied.length === requested.length && extra.length === 0,
  };
}

/**
 * 发布流去合集（2026-12-20 定稿）：整片直传、不建/不绑合集。
 * collection 独立命令保留（deprecated），但 publish video 不再接受合集参数。
 */
export function assertNoCollectionInPublishFlow(opts) {
  if (opts && (opts.collection || opts.createCollectionIfMissing)) {
    throw new Error(
      '发布流程已去合集（2026-12-20 定稿）：publish video 不再支持 '
      + '--collection / --create-collection-if-missing，整片直传不绑合集；'
      + 'collection 独立命令保留但已 deprecated');
  }
}
