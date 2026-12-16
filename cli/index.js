#!/usr/bin/env node

import { Command } from 'commander';
import { checkLogin, doLogin, doLogout, listAccounts, loginWithCookies } from './src/auth.js';
import { publishArticle } from './src/publish-article.js';
import { publishVideo } from './src/publish-video.js';
import { publishWeitoutiao } from './src/publish-weitoutiao.js';
import { listContent } from './src/content-manage.js';
import { listComments, replyComment, likeComment, postComment, deleteComment } from './src/comment-manage.js';
import { getWorksAnalytics, getFansAnalytics, getIncomeAnalytics, getContentDetail } from './src/analytics.js';
import { listInspiration } from './src/inspiration.js';
import { listCollections, createCollection, addToCollection } from './src/collection-manage.js';
import { checkForUpdates } from './src/update-check.js';
import { backupSession, restoreSession, forgetBackup, checkWithRestore, sessionPaths } from './src/session-store.js';

const program = new Command();

program
  .name('toutiao')
  .description('今日头条创作者平台运营自动化工具')
  .version('0.3.10')
  .option('--account <name>', '指定操作的账号（默认 default）', 'default');

// ── auth ──
const auth = program.command('auth');

auth
  .command('check')
  .description('检测头条号登录状态（未登录时先尝试从加密备份恢复，--no-restore 关闭）')
  .option('--headless', '无头模式运行')
  .option('--no-restore', '未登录时不从加密备份恢复')
  .action(async (opts) => {
    await run((o) => checkWithRestore(o, { check: checkLogin }), opts);
  });

auth
  .command('login')
  .description('扫码登录，或使用 Cookie 文件登录（--cookies <文件>）')
  .option('--cookies <path>', 'Netscape 格式 Cookie 文件路径（浏览器插件导出的 cookies.txt），导入登录态代替扫码')
  .option('--cookie-file <path>', '--cookies 的别名')
  .option('--headed', 'Cookie 登录时显示浏览器窗口（默认无头；扫码登录始终有头）')
  .action(async (opts) => {
    const cookieFile = opts.cookies || opts.cookieFile;
    const withBackup = (fn) => async (o) => {
      const r = await fn(o);
      // 登录成功（浏览器已关闭）后自动加密备份会话；备份失败不影响登录结果
      if (r && r.logged_in) {
        try { r.session_backup = backupSession(); } catch (err) { r.session_backup = { ok: false, error: err.message }; }
      }
      return r;
    };
    if (cookieFile) {
      await run(withBackup(loginWithCookies), { ...opts, cookieFile });
    } else {
      await run(withBackup(doLogin), opts);
    }
  });

auth
  .command('backup')
  .description('把当前会话目录 AES-256 加密备份到 .secrets（auth login 成功后会自动执行）')
  .action(async () => {
    await run(async () => backupSession(), {});
  });

auth
  .command('restore')
  .description('从加密备份恢复会话目录（auth check 未登录时会自动尝试）')
  .action(async () => {
    await run(async () => {
      const r = restoreSession();
      if (!r.ok) throw new Error(r.error);
      return r;
    }, {});
  });

auth
  .command('forget')
  .description('删除登录态加密备份与密钥（shred）')
  .action(async () => {
    await run(async () => ({ ...forgetBackup(), paths: (({ backup, key }) => ({ backup, key }))(sessionPaths()) }), {});
  });

auth
  .command('logout')
  .description('清除登录缓存（退出登录，用于切换账号）')
  .action(async (opts) => {
    await run(doLogout, opts);
  });

auth
  .command('list')
  .description('列出所有已保存的账号')
  .action(async () => {
    await run(listAccounts, {});
  });

// ── publish ──
const publish = program.command('publish');

publish
  .command('article')
  .description('发布图文文章')
  .requiredOption('--title <title>', '文章标题')
  .option('--content <content>', '文章正文')
  .option('--content-file <path>', '从文件读取正文（支持 .md 文件自动识别为 Markdown）')
  .option('--format <format>', '正文格式: text（纯文本）/ markdown（富文本排版）', 'markdown')
  .requiredOption('--cover <path>', '封面图片路径（必填，单图模式）')
  .option('--cover-mode <mode>', '封面模式: single / triple / none', 'single')
  .option('--first-publish', '勾选"头条首发"')
  .option('--collection <name>', '添加至合集名称')
  .option('--no-weitoutiao', '取消"同时发布微头条"（默认开启）')
  .option('--declaration <items>', '作品声明，逗号分隔: 取材网络,引用站内,个人观点,引用AI,虚构演绎,投资观点,健康医疗')
  .option('--draft', '存为草稿而非直接发布')
  .option('--headless', '无头模式运行')
  .action(async (opts) => {
    await run(publishArticle, opts);
  });

publish
  .command('video')
  .description('发布视频')
  .requiredOption('--file <path>', '视频文件路径')
  .requiredOption('--title <title>', '视频标题')
  .option('--topic <topic>', '话题名称（不含 #），可重复传入，也可逗号分隔', collectOption, [])
  .option('--topics <list>', '话题列表，逗号分隔（如 "AI编程,软件工程,智能体"）')
  .option('--cover <path>', '封面图片路径')
  .option('--description <desc>', '视频简介')
  .option('--gen-article', '勾选"生成图文"获取额外图文创作收益')
  .option('--collection <name>', '添加至合集名称（只选已有合集）')
  .option('--create-collection-if-missing', '合集不存在时在选择弹窗内尝试新建（未实测，失败抛错）')
  .option('--declaration <items>', '作品声明，逗号分隔: 取自站外,引用站内,自行拍摄,AI生成,虚构演绎,投资观点,健康医疗')
  .option('--visibility <mode>', '谁可以看: public / fans / private', 'public')
  .option('--draft', '存为草稿而非直接发布（存后进草稿箱按标题+时长核验，返回 draft_verified/草稿箱截图）')
  .option('--duration-s <seconds>', '草稿核验用的视频时长秒（默认 ffprobe 读 --file）')
  .option('--headless', '无头模式运行')
  .action(async (opts) => {
    await run(publishVideo, opts);
  });

publish
  .command('weitoutiao')
  .description('发布微头条')
  .requiredOption('--content <content>', '微头条内容')
  .option('--images <paths>', '图片路径，逗号分隔')
  .option('--topic <topic>', '话题名称（不含 #）')
  .option('--first-publish', '勾选"头条首发"')
  .option('--declaration <items>', '作品声明，逗号分隔: 取材网络,引用站内,个人观点,引用AI,虚构演绎,投资观点,健康医疗')
  .option('--draft', '存草稿而非发布')
  .option('--headless', '无头模式运行')
  .action(async (opts) => {
    await run(publishWeitoutiao, opts);
  });

// ── content ──
const content = program.command('content');

content
  .command('list')
  .description('查看作品列表')
  .option('--type <type>', '类型: article / video / weitoutiao / all', 'all')
  .option('--status <status>', '状态: published / reviewing / rejected', 'published')
  .option('--page <n>', '页码', '1')
  .option('--limit <n>', '每页数量', '20')
  .option('--headless', '无头模式运行')
  .action(async (opts) => {
    await run(listContent, opts);
  });

// ── comment ──
const comment = program.command('comment');

comment
  .command('list')
  .description('查看评论列表')
  .option('--article-id <id>', '指定文章 ID')
  .option('--page <n>', '页码', '1')
  .option('--with-replies', '同时获取每条评论的子评论/回复')
  .option('--headless', '无头模式运行')
  .action(async (opts) => {
    await run(listComments, opts);
  });

comment
  .command('reply')
  .description('回复评论')
  .requiredOption('--comment-id <id>', '评论 ID 或内容片段')
  .requiredOption('--content <content>', '回复内容')
  .option('--headless', '无头模式运行')
  .action(async (opts) => {
    await run(replyComment, opts);
  });

comment
  .command('post')
  .description('在自己已发布视频作品下发一级纯文字评论（自评/抢沙发；仅支持视频，图文/微头条暂不支持）')
  .option('--article-id <id>', '自己作品 ID（推荐：经作品列表解析前台 URL 与状态，与 --url 二选一）')
  .option('--url <url>', '作品前台 URL（https://www.toutiao.com/article/<id>/ 等，与 --article-id 二选一）')
  .requiredOption('--content <content>', '评论内容（必填非空，保守上限 500 字，平台上限未实测）')
  .option('--type <type>', '类型: article / video / weitoutiao（仅 --article-id 列表未找到时兜底拼 URL）')
  .option('--max-pages <n>', '作品列表翻页查找上限（老作品不在首页时，默认 5，上限 20）', '5')
  .option('--dry-run', '只定位评论框并验证登录态/归属，不提交')
  .option('--headless', '无头模式运行')
  .action(async (opts) => {
    await run(postComment, opts);
  });

comment
  .command('delete')
  .description('删除自己在作品前台页的一条一级评论（作者核对+唯一命中才删，删后刷新复查标记消失）')
  .requiredOption('--url <url>', '作品前台 URL（https://www.toutiao.com/video/<id>/ 等）')
  .option('--comment-id <id>', '评论 ID（与 --content 二选一）')
  .option('--content <content>', '评论内容片段/唯一标记（与 --comment-id 二选一）')
  .option('--dry-run', '只定位目标评论，不删除')
  .option('--headless', '无头模式运行')
  .action(async (opts) => {
    await run(deleteComment, opts);
  });

comment
  .command('like')
  .description('点赞评论')
  .requiredOption('--comment-id <id>', '评论 ID 或内容片段')
  .option('--headless', '无头模式运行')
  .action(async (opts) => {
    await run(likeComment, opts);
  });

// ── analytics ──
const analytics = program.command('analytics');

analytics
  .command('works')
  .description('查看作品数据')
  .option('--period <period>', '时间范围: 7d / 30d', '7d')
  .option('--type <type>', '类型: all / article / video / weitoutiao', 'all')
  .option('--headless', '无头模式运行')
  .action(async (opts) => {
    await run(getWorksAnalytics, opts);
  });

analytics
  .command('fans')
  .description('查看粉丝数据')
  .option('--headless', '无头模式运行')
  .action(async (opts) => {
    await run(getFansAnalytics, opts);
  });

analytics
  .command('income')
  .description('查看收益数据')
  .option('--period <period>', '时间范围: 7d / 30d', '7d')
  .option('--type <type>', '类型: all / article / video', 'all')
  .option('--headless', '无头模式运行')
  .action(async (opts) => {
    await run(getIncomeAnalytics, opts);
  });

analytics
  .command('content-detail')
  .description('查看单个作品的详细数据')
  .option('--content-id <id>', '作品 ID（item_id / gidStr）')
  .option('--content-type <type>', '内容类型编号: 2=图文/微头条, 3=视频', '2')
  .option('--headless', '无头模式运行')
  .action(async (opts) => {
    await run(getContentDetail, opts);
  });

// ── inspiration ──
program
  .command('inspiration')
  .description('查看创作灵感')
  .option('--type <type>', '类型: activity（创作活动）/ hotspot（热点推荐）', 'activity')
  .option('--headless', '无头模式运行')
  .action(async (opts) => {
    await run(listInspiration, opts);
  });

// ── collection ──
// 注意：合集浏览器流程未经真实登录态实测（2026-12-13 新增），
// 找不到入口会抛明确错误；取自站外视频 CanAddToAlbum=false 可能无法入集。
const collection = program.command('collection');

collection
  .command('list')
  .description('列出合集（平台接口，含真实集数；2026-12-13 实测）')
  .option('--headless', '无头模式运行')
  .action(async (opts) => {
    await run(listCollections, opts);
  });

collection
  .command('create')
  .description('创建合集（同名已存在则幂等返回，未实测）')
  .argument('<name>', '合集名称（1-20 字）')
  .option('--description <desc>', '合集简介（≤100 字）')
  .option('--cover <path>', '合集封面图片路径（jpg/png/webp，推荐 1280x720；上传选择器未实测）')
  .option('--headless', '无头模式运行')
  .action(async (name, opts) => {
    await run(createCollection, { ...opts, name });
  });

collection
  .command('add')
  .description('把已发布作品加入合集（逐个核验，未实测）')
  .argument('<collection>', '合集名称')
  .argument('<item-ids...>', '作品 ID（可多个）')
  .option('--headless', '无头模式运行')
  .action(async (collectionName, itemIds, opts) => {
    await run(addToCollection, { ...opts, collection: collectionName, itemIds });
  });

// ── runner ──
function collectOption(value, previous) {
  return [...previous, value];
}
async function run(fn, subOpts) {
  const updateCheck = checkForUpdates();
  try {
    const globalOpts = program.opts();
    const opts = { ...subOpts, account: globalOpts.account };
    const result = await fn(opts);
    await updateCheck;
    console.log(JSON.stringify(result, null, 2));
    process.exit(0);
  } catch (err) {
    await updateCheck.catch(() => {});
    console.error(JSON.stringify({ error: err.message, stack: err.stack }, null, 2));
    process.exit(1);
  }
}

program.parse();
