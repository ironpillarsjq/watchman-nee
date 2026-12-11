import { readFileSync, writeFileSync } from 'node:fs';

const markdownFile = new URL('../03_研究笔记/生平年表.md', import.meta.url);
const pageFile = new URL('../04_研究成果/生平时间轴.html', import.meta.url);
const dataBlock = /(<script id="timeline-data" type="application\/json">)[\s\S]*?(<\/script>)/g;
const evidenceHeading = '**证据来源与核查范围**';
const inlineSyntax = /\[([^\]\n]+)\]\(([^)\n]+)\)|\*\*([^*\n]+)\*\*|\*([^*\n]+)\*|\x60([^\x60\n]+)\x60/g;

function escapeHtml(text) {
  return text.replace(/[&<>"']/g, character => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character]);
}

function renderParagraphs(markdown) {
  return markdown.split(/\n[ \t]*\n/).map(paragraph => {
    let html = '';
    let offset = 0;

    for (const token of paragraph.matchAll(inlineSyntax)) {
      html += escapeHtml(paragraph.slice(offset, token.index));
      const [match, label, url, strong, emphasis, code] = token;
      if (label) {
        const href = url.trim();
        if (!/^(?:https?:\/\/|\.\.?\/|#)/i.test(href)) {
          throw new Error('引文链接需要使用网页网址、相对路径或锚点：' + href);
        }
        html += '<a href="' + escapeHtml(href) + '" target="_blank" rel="noopener">' +
          escapeHtml(label) + '</a>';
      } else if (strong) {
        html += '<strong>' + escapeHtml(strong) + '</strong>';
      } else if (emphasis) {
        html += '<em>' + escapeHtml(emphasis) + '</em>';
      } else {
        html += '<code>' + escapeHtml(code) + '</code>';
      }

      offset = token.index + match.length;
    }

    return '<p>' + html + escapeHtml(paragraph.slice(offset)) + '</p>';
  }).join('\n');
}

function dateBounds(date) {
  const match = typeof date === 'string' && /^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?$/.exec(date);
  if (!match) throw new Error('日期格式应为 YYYY、YYYY-MM 或 YYYY-MM-DD：' + date);

  const year = Number(match[1]);
  const month = Number(match[2] || 1);
  const day = Number(match[3] || 1);
  const start = new Date(Date.UTC(year, month - 1, day));
  if (start.getUTCFullYear() !== year || start.getUTCMonth() !== month - 1 ||
      start.getUTCDate() !== day) {
    throw new Error('无效日期：' + date);
  }

  const next = match[3] ? Date.UTC(year, month - 1, day + 1)
    : match[2] ? Date.UTC(year, month, 1) : Date.UTC(year + 1, 0, 1);
  const january = Date.UTC(year, 0, 1);
  const yearLength = Date.UTC(year + 1, 0, 1) - january;
  return {
    from: year + (start.getTime() - january) / yearLength,
    to: year + (next - january) / yearLength,
  };
}

function readHeading(block, kind) {
  const [heading, annotation, ...body] = block.trim().split('\n');
  const format = new RegExp('^<!-- timeline-' + kind + ' (\\{.*\\}) -->$');
  const match = format.exec(annotation?.trim() || '');
  if (!match) throw new Error('缺少日期标注：' + heading);
  return { heading, metadata: JSON.parse(match[1]), body: body.join('\n').trim() };
}

function readEvent(block, period, ids) {
  const { heading, metadata, body } = readHeading(block, 'event');
  const separator = heading.indexOf('｜');
  if (separator < 1 || !heading.slice(separator + 1).trim()) {
    throw new Error('事件标题应写为「日期｜事件标题」：' + heading);
  }

  const { id, start, end, key } = metadata;
  if (typeof id !== 'string' || !/^[a-z][a-z0-9-]*$/.test(id) || ids.has(id)) {
    throw new Error('事件编号需要唯一且由小写字母、数字或连字符组成：' + heading);
  }

  const date = dateBounds(start);
  const last = end ? dateBounds(end) : date;
  if (last.from < date.from || date.from < period.from || last.to > period.to) {
    throw new Error('事件日期与所属时期不符：' + heading);
  }

  const paragraphs = body.split('\n' + evidenceHeading + '\n');
  if (paragraphs.length !== 2 || paragraphs.some(paragraph => !paragraph.trim())) {
    throw new Error('需要事件正文和独立的证据段落：' + heading);
  }

  const [description, evidence] = paragraphs.map(paragraph => paragraph.trim());
  const summary = description.replace(inlineSyntax,
    (_, label, url, strong, emphasis, code) => label || strong || emphasis || code)
    .replace(/\s+/g, ' ');

  ids.add(id);
  return {
    id,
    date: heading.slice(0, separator).trim(),
    title: heading.slice(separator + 1).trim(),
    at: (date.from + last.to) / 2,
    range: end ? [date.from, last.to] : null,
    key: key === true,
    summary,
    description: renderParagraphs(description),
    evidence: renderParagraphs(evidence),
  };
}

function readTimeline(markdown) {
  const [intro, ...blocks] = markdown.split(/^## /m);
  const title = /^# ([^\n]+)/m.exec(intro)?.[1];
  if (!title || !blocks.length) throw new Error('年表需要总标题和至少一个时期');

  const ids = new Set();
  const periods = blocks.map(block => {
    const [header, ...events] = block.split(/^### /m);
    const { heading, metadata, body } = readHeading(header, 'period');
    if (body || !events.length) throw new Error('时期标题下需要至少一个事件：' + heading);

    const from = dateBounds(metadata.start).from;
    const to = dateBounds(metadata.end).to;
    if (from >= to) throw new Error('时期起讫日期有误：' + heading);

    const period = { title: heading, from, to };
    return { ...period, events: events.map(event => readEvent(event, period, ids)) };
  });

  for (let index = 1; index < periods.length; index += 1) {
    if (periods[index - 1].to > periods[index].from) {
      throw new Error('时期须依日期先后排列：' + periods[index].title);
    }
  }

  return {
    title: title.replace(/年表$/, '时间轴'),
    reviewed: /复核日期为 (\d{4}-\d{2}-\d{2})/.exec(intro)?.[1] || '',
    periods,
  };
}

function synchronize(checkOnly) {
  const markdown = readFileSync(markdownFile, 'utf8').replace(/\r\n/g, '\n');
  const timeline = readTimeline(markdown);
  const html = readFileSync(pageFile, 'utf8');

  if ([...html.matchAll(dataBlock)].length !== 1) {
    throw new Error('网页须保留一个 timeline-data 脚本块');
  }

  const json = JSON.stringify(timeline, null, 2).replace(/</g, '\\u003c');
  const synced = html.replace(dataBlock, (_, open, close) => open + '\n' + json + '\n' + close);
  const count = timeline.periods.reduce((total, period) => total + period.events.length, 0);

  if (checkOnly && synced !== html) {
    throw new Error('网页内容与段落年表不同步。请运行 node tools/build-timeline.mjs');
  }

  if (!checkOnly && synced !== html) writeFileSync(pageFile, synced, 'utf8');
  console.log('已核对 ' + timeline.periods.length + ' 个时期和 ' + count + ' 个事件。');
}

try {
  const args = process.argv.slice(2);
  if (args.length > 1 || (args[0] && args[0] !== '--check')) {
    throw new Error('用法：node tools/build-timeline.mjs [--check]');
  }
  synchronize(args[0] === '--check');
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}

