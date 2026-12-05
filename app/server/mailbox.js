// 메일함 시뮬레이터: dataset의 Word(docx) 메일을 수신 메일 JSON으로 변환한다.
// (운영 환경에서는 IMAP/Gmail이 이 역할을 한다. 분류·판정은 하지 않고 '있는 그대로' 전달만 한다.)
const fs = require('fs');
const path = require('path');
const zip = require('./zip');
const ole = require('./ole');

const ROOT = path.join(__dirname, '..');
const DATASET_DIR = path.join(ROOT, 'dataset', 'dataset_TestMails_20');
const NOISE_DIR = path.join(ROOT, 'test_noise');
const HOLDOUT_DIR = path.join(ROOT, 'test_holdout');

const IMAGE_EXT = new Set(['jpg', 'jpeg', 'png', 'gif', 'webp']);
const MIME = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp',
  pdf: 'application/pdf', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', zip: 'application/zip',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', xls: 'application/vnd.ms-excel',
  hwp: 'application/x-hwp', hwpx: 'application/hwp+zip' };

function decodeXml(s) {
  return s
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
}

function paraText(xml) {
  let out = '';
  const re = /<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:tab\/>|<w:br\/>/g;
  let m;
  while ((m = re.exec(xml))) {
    if (m[0].startsWith('<w:tab')) out += '\t';
    else if (m[0].startsWith('<w:br')) out += '\n';
    else out += decodeXml(m[1]);
  }
  return out;
}

/** docx document.xml → 텍스트 (표는 "셀 | 셀" 행으로) */
function docxToText(buf) {
  const xml = zip.readText(buf, 'word/document.xml');
  if (!xml) throw new Error('word/document.xml 없음');
  const body = (xml.match(/<w:body>([\s\S]*)<\/w:body>/) || [, xml])[1];
  const lines = [];
  const blockRe = /<w:tbl>[\s\S]*?<\/w:tbl>|<w:p[ >][\s\S]*?<\/w:p>|<w:p\/>/g;
  let m;
  while ((m = blockRe.exec(body))) {
    const b = m[0];
    if (b.startsWith('<w:tbl>')) {
      for (const tr of b.match(/<w:tr[ >][\s\S]*?<\/w:tr>/g) || []) {
        const cells = (tr.match(/<w:tc>[\s\S]*?<\/w:tc>/g) || []).map((tc) =>
          (tc.match(/<w:p[ >][\s\S]*?<\/w:p>/g) || []).map(paraText).join(' ').trim());
        lines.push(cells.join(' | '));
      }
    } else if (b === '<w:p/>') lines.push('');
    else lines.push(paraText(b));
  }
  return lines.join('\n');
}

function colIndex(ref) {
  const letters = ref.replace(/\d+/g, '');
  let n = 0;
  for (const c of letters) n = n * 26 + (c.charCodeAt(0) - 64);
  return n - 1;
}

/** xlsx → 시트별 "셀 | 셀" 텍스트 */
function xlsxToText(buf) {
  const entries = zip.listEntries(buf);
  const get = (name) => { const e = entries.find((x) => x.name === name); return e ? zip.readEntry(buf, e).toString('utf8') : null; };
  const ssXml = get('xl/sharedStrings.xml');
  const shared = ssXml ? (ssXml.match(/<si>[\s\S]*?<\/si>/g) || []).map((si) =>
    decodeXml((si.match(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g) || []).map((t) => t.replace(/<[^>]+>/g, '')).join(''))) : [];
  const wb = get('xl/workbook.xml') || '';
  const sheetNames = [...wb.matchAll(/<sheet [^>]*name="([^"]+)"/g)].map((x) => decodeXml(x[1]));
  const sheetFiles = entries.map((e) => e.name).filter((n) => /^xl\/worksheets\/sheet\d+\.xml$/.test(n))
    .sort((a, b) => +a.match(/(\d+)\.xml/)[1] - +b.match(/(\d+)\.xml/)[1]);
  if (!sheetFiles.length) throw new Error('워크시트 없음');
  const parts = [];
  sheetFiles.forEach((f, i) => {
    const xml = get(f);
    const rows = [];
    for (const r of xml.match(/<row[ >][\s\S]*?<\/row>/g) || []) {
      const cells = [];
      for (const c of r.matchAll(/<c r="([A-Z]+\d+)"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const inner = c[3] || '';
        let v = '';
        if (/t="s"/.test(c[2])) { const x = inner.match(/<v>(\d+)<\/v>/); v = x ? shared[+x[1]] : ''; }
        else if (/t="inlineStr"/.test(c[2])) v = decodeXml((inner.match(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g) || []).map((t) => t.replace(/<[^>]+>/g, '')).join(''));
        else { const x = inner.match(/<v>([\s\S]*?)<\/v>/); v = x ? decodeXml(x[1]) : ''; }
        cells[colIndex(c[1])] = v;
      }
      const line = Array.from(cells, (x) => x ?? '').join(' | ').replace(/(\s\|\s)+$/, '');
      if (line.trim()) rows.push(line);
    }
    parts.push(`[시트: ${sheetNames[i] || f}]\n` + rows.join('\n'));
  });
  return parts.join('\n\n');
}

/** XML 안의 텍스트 태그(<a:t>, <hp:t> 등)를 문단 단위로 모은다 (pptx 슬라이드, hwpx 섹션 공통) */
function xmlParagraphs(xml, paraTag, textTag) {
  const paras = xml.match(new RegExp(`<${paraTag}[ >][\\s\\S]*?</${paraTag}>`, 'g')) || [];
  const textRe = new RegExp(`<${textTag}(?:\\s[^>]*)?>([\\s\\S]*?)</${textTag}>`, 'g');
  return paras.map((p) => [...p.matchAll(textRe)].map((m) => decodeXml(m[1].replace(/<[^>]+>/g, ''))).join('')).filter((s) => s.trim());
}

/** pptx → 슬라이드별 텍스트 */
function pptxToText(buf) {
  const entries = zip.listEntries(buf);
  if (entries.some((e) => e.name === 'EncryptedPackage')) throw new Error('암호가 설정된 PowerPoint 문서');
  const slides = entries.filter((e) => /^ppt\/slides\/slide\d+\.xml$/.test(e.name))
    .sort((a, b) => +a.name.match(/(\d+)\.xml/)[1] - +b.name.match(/(\d+)\.xml/)[1]);
  if (!slides.length) throw new Error('슬라이드 없음');
  return slides.map((e, i) => `[슬라이드 ${i + 1}]\n` + xmlParagraphs(zip.readEntry(buf, e).toString('utf8'), 'a:p', 'a:t').join('\n')).join('\n\n');
}

/** hwpx (한글 2014 이후 XML 형식, ZIP 구조) → 텍스트 */
function hwpxToText(buf) {
  const entries = zip.listEntries(buf);
  const manifest = entries.find((e) => e.name === 'META-INF/manifest.xml');
  if (manifest && /encryption-data/i.test(zip.readEntry(buf, manifest).toString('utf8'))) throw new Error('암호가 설정된 HWPX 문서');
  const sections = entries.filter((e) => /^Contents\/section\d+\.xml$/i.test(e.name))
    .sort((a, b) => +a.name.match(/(\d+)\.xml/i)[1] - +b.name.match(/(\d+)\.xml/i)[1]);
  if (!sections.length) throw new Error('HWPX 본문(Contents/section*.xml) 없음');
  return sections.map((e) => xmlParagraphs(zip.readEntry(buf, e).toString('utf8'), 'hp:p', 'hp:t').join('\n')).join('\n\n');
}

async function pdfToText(buf) {
  const pdf = require('pdf-parse/lib/pdf-parse.js');
  const d = await pdf(buf);
  return d.text.trim();
}

/** 첨부 파일을 '있는 그대로' 읽는다. 판정은 n8n이 headHex·extractError로 한다. */
async function readAttachment(filePath, originalName) {
  const buf = fs.readFileSync(filePath);
  const ext = path.extname(filePath).slice(1).toLowerCase();
  const att = {
    name: originalName || path.basename(filePath),
    storedFile: path.basename(filePath),
    ext,
    mime: MIME[ext] || 'application/octet-stream',
    size: buf.length,
    headHex: buf.slice(0, 64).toString('hex'),
    headAscii: buf.slice(0, 64).toString('latin1').replace(/[^\x20-\x7e]/g, '.'),
    text: null,
    extractError: null,
    base64: null,
    zipEntries: null,
  };
  try {
    if (IMAGE_EXT.has(ext)) att.base64 = buf.toString('base64');
    else if (ext === 'docx') att.text = docxToText(buf);
    else if (ext === 'xlsx') att.text = xlsxToText(buf);
    else if (ext === 'pptx') att.text = pptxToText(buf);
    else if (ext === 'hwpx') att.text = hwpxToText(buf);
    else if (ext === 'hwp') att.text = zip.isZip(buf) ? hwpxToText(buf) : ole.hwpToText(buf); // 확장자만 hwp인 hwpx도 허용
    else if (ext === 'xls') att.text = ole.xlsToText(buf);
    else if (ext === 'pdf') att.text = await pdfToText(buf);
    else if (ext === 'zip') {
      att.zipEntries = zip.listEntries(buf).map((e) => ({ name: e.name, size: e.size, encrypted: e.encrypted }));
      const readable = zip.listEntries(buf).filter((e) => !e.encrypted && /\.(txt|csv|md)$/i.test(e.name));
      if (readable.length) att.text = readable.map((e) => zip.readEntry(buf, e).toString('utf8')).join('\n');
    } else if (/^(txt|csv|md)$/.test(ext)) att.text = buf.toString('utf8');
  } catch (err) {
    att.extractError = String(err && err.message ? err.message : err);
  }
  if (att.text && att.text.length > 12000) att.text = att.text.slice(0, 12000) + '\n...(이하 생략)';
  return att;
}

function parseHeaderBlock(text) {
  const lines = text.split('\n');
  const header = {};
  let i = 0;
  const keys = { '제목': 'subject', '보낸 사람': 'from', '받는 사람': 'to', '보낸 날짜': 'date', '첨부': 'attachments' };
  for (; i < lines.length && i < 10; i++) {
    const m = lines[i].match(/^\s*(제목|보낸 사람|받는 사람|보낸 날짜|첨부)\s*:\s?(.*)$/);
    if (!m) break;
    header[keys[m[1]]] = m[2].trim();
  }
  const body = lines.slice(i).join('\n').replace(/^\s*\n/, '').trimEnd();
  return { header, body };
}

function parseAddress(raw) {
  raw = (raw || '').trim();
  const m = raw.match(/^(.*?)\s*<([^>]+)>\s*$/);
  if (m) return { name: m[1].trim().replace(/^"|"$/g, ''), email: m[2].trim(), raw };
  return { name: '', email: raw, raw };
}

// 고객 메일은 별도 접수함 없이 영업 담당자 메일함으로 바로 들어온다.
// 테스트 메일(docx) 헤더의 받는 사람(공용 접수 주소)은 원본 데이터라 고치지 않고, 메일함에 넣을 때 영업 담당자 주소로 바꾼다.
const SALES_INBOX = '김지훈 <kolmartest578@gmail.com>';

async function loadDatasetMail(id) {
  const docx = path.join(DATASET_DIR, `${id}.docx`);
  const text = docxToText(fs.readFileSync(docx));
  const { header, body } = parseHeaderBlock(text);
  const declared = header.attachments && header.attachments !== '없음'
    ? header.attachments.split(/\s*[,;]\s*/).filter(Boolean) : [];
  const attachFiles = fs.readdirSync(DATASET_DIR).filter((f) => f.startsWith(`${id}_attachment`));
  const attachments = [];
  for (let k = 0; k < attachFiles.length; k++) {
    attachments.push(await readAttachment(path.join(DATASET_DIR, attachFiles[k]), declared[k]));
  }
  return {
    id,
    source: 'dataset',
    file: `${id}.docx`,
    subject: header.subject || '',
    from: parseAddress(header.from),
    to: parseAddress(SALES_INBOX),
    dateRaw: header.date || '',
    declaredAttachments: declared,
    body,
    attachments,
  };
}

function loadNoiseMails() {
  if (!fs.existsSync(NOISE_DIR)) return [];
  return fs.readdirSync(NOISE_DIR).filter((f) => f.endsWith('.json')).sort().map((f) => {
    const m = JSON.parse(fs.readFileSync(path.join(NOISE_DIR, f), 'utf8'));
    return { source: 'noise', attachments: [], declaredAttachments: [], ...m, from: parseAddress(m.from), to: parseAddress(SALES_INBOX) };
  });
}

// 과적합 검증용 홀드아웃 메일 (데이터셋 밖에서 별도로 작성, 정답은 test_holdout/expected.json)
// JSON: { id, subject, from, dateRaw, body, attachments: [{ file, name }] } — 첨부 파일은 같은 폴더
async function loadHoldoutMails() {
  if (!fs.existsSync(HOLDOUT_DIR)) return [];
  const out = [];
  for (const f of fs.readdirSync(HOLDOUT_DIR).filter((x) => /^H\d+\.json$/.test(x)).sort()) {
    const m = JSON.parse(fs.readFileSync(path.join(HOLDOUT_DIR, f), 'utf8'));
    const atts = [];
    for (const a of m.attachments || []) atts.push(await readAttachment(path.join(HOLDOUT_DIR, a.file), a.name));
    out.push({ id: m.id, source: 'holdout', file: m.file || f, subject: m.subject || '', from: parseAddress(m.from), to: parseAddress(SALES_INBOX),
      dateRaw: m.dateRaw || '', declaredAttachments: (m.attachments || []).map((a) => a.name), body: m.body || '', attachments: atts, note: m.note });
  }
  return out;
}

let cache = null;
async function loadInbox({ noise = false, set = 'dataset' } = {}) {
  if (set === 'holdout') return loadHoldoutMails();
  if (!cache) {
    const ids = fs.readdirSync(DATASET_DIR).filter((f) => /^F\d+\.docx$/.test(f)).map((f) => f.replace('.docx', '')).sort();
    cache = [];
    for (const id of ids) cache.push(await loadDatasetMail(id));
  }
  return noise ? [...cache, ...loadNoiseMails()] : [...cache];
}

// ── 실제 메일함(IMAP) 수신 ──
// n8n Email Trigger(IMAP)가 받은 메일(mailparser 결과 + 첨부 base64)을 위와 같은 수신 메일 JSON으로 바꾼다.
// 첨부는 output/inbox-attachments 에 저장한 뒤 같은 readAttachment로 읽어 판정 규칙을 그대로 쓴다.
const INBOX_ATT_DIR = path.join(ROOT, 'output', 'inbox-attachments');
// 헤더 원문 줄은 한글 등 비ASCII가 RFC 2047로 인코딩돼 있다 ("=?UTF-8?B?...?=" / "=?UTF-8?Q?...?=") → 해독
const decodeWords = (s) => String(s).replace(/=\?([^?]+)\?([BbQq])\?([^?]*)\?=\s*/g, (all, cs, enc, txt) => {
  try {
    const buf = /b/i.test(enc) ? Buffer.from(txt, 'base64')
      : Buffer.from(txt.replace(/_/g, ' ').replace(/=([0-9A-F]{2})/gi, (x, h) => String.fromCharCode(parseInt(h, 16))), 'latin1');
    return new TextDecoder(cs.toLowerCase()).decode(buf);
  } catch { return all; }
});
const headerValue = (headers, key) => {
  const line = (headers || {})[key.toLowerCase()];
  return line ? decodeWords(String(line).replace(/^[^:]+:\s*/, '').replace(/\r?\n\s+/g, ' ')).trim() : '';
};
// Date 헤더("Fri, 14 Nov 2026 10:08:00 +0800") → 데이터셋과 같은 "2026-11-14 (금) 10:08 (UTC+08:00)"
function dateRawFrom(dateLine, fallback) {
  const d = new Date(dateLine || fallback || Date.now());
  const off = String(dateLine || '').match(/([+-])(\d{2})(\d{2})\s*(\(.*\))?$/);
  const mins = off ? (off[1] === '-' ? -1 : 1) * (+off[2] * 60 + +off[3]) : 540;
  const t = new Date(d.getTime() + mins * 60000);
  const p = (n) => String(n).padStart(2, '0');
  const day = '일월화수목금토'[t.getUTCDay()];
  const tz = `UTC${mins < 0 ? '-' : '+'}${p(Math.floor(Math.abs(mins) / 60))}:${p(Math.abs(mins) % 60)}`;
  return `${t.getUTCFullYear()}-${p(t.getUTCMonth() + 1)}-${p(t.getUTCDate())} (${day}) ${p(t.getUTCHours())}:${p(t.getUTCMinutes())}${tz === 'UTC+09:00' ? '' : ` (${tz})`}`;
}
async function fromImap(b) {
  const headers = b.headers || {};
  const messageId = String(b.messageId || headerValue(headers, 'message-id') || '');
  // 테스트 메일은 seed-inbox.js가 X-Kolmar-Id(F03 등)를 넣어 정답 비교를 유지한다. 일반 메일은 Message-ID 해시
  // X-Kolmar-Id는 외부 메일 헤더라 그대로 믿지 않는다 (파일 이름에 쓰이므로 영문·숫자 형식만 허용)
  const tagged = headerValue(headers, 'x-kolmar-id');
  const id = (/^[A-Za-z]{1,3}\d{1,4}$/.test(tagged) ? tagged : '')
    || `M${require('crypto').createHash('sha1').update(messageId || `${b.date}${b.subject}`).digest('hex').slice(0, 7).toUpperCase()}`;
  fs.mkdirSync(INBOX_ATT_DIR, { recursive: true });
  const attachments = [];
  for (const [i, a] of (b.attachments || []).entries()) {
    const name = a.filename || `attachment_${i + 1}`;
    const ext = path.extname(name).toLowerCase();
    const stored = path.join(INBOX_ATT_DIR, `${id}_${i + 1}${ext}`); // 저장 이름은 ASCII로 (원래 이름은 name으로 보존)
    fs.writeFileSync(stored, Buffer.from(a.base64 || '', 'base64'));
    attachments.push(await readAttachment(stored, name));
  }
  return {
    id,
    source: 'imap',
    file: messageId,
    messageId,
    subject: b.subject || '',
    from: parseAddress(b.from || ''),
    to: parseAddress(b.to || SALES_INBOX),
    dateRaw: headerValue(headers, 'x-kolmar-date-raw') || dateRawFrom(headerValue(headers, 'date'), b.date),
    declaredAttachments: attachments.map((a) => a.name),
    body: String(b.text || '').replace(/\r\n/g, '\n').trimEnd(),
    attachments,
  };
}

function attachmentPath(storedFile) {
  for (const dir of [DATASET_DIR, HOLDOUT_DIR, INBOX_ATT_DIR]) {
    const p = path.join(dir, path.basename(storedFile));
    if (fs.existsSync(p)) return p;
  }
  return null;
}

module.exports = { loadInbox, attachmentPath, readAttachment, fromImap, dateRawFrom, parseAddress, docxToText, xlsxToText, pptxToText, hwpxToText, MIME, DATASET_DIR };
