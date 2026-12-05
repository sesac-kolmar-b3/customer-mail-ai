// 최소 OLE(Compound File Binary) 리더 + HWP 5.0 / XLS(BIFF8) 텍스트 추출. 외부 의존성 없음.
// HWP, XLS, DOC, PPT 같은 옛 Office·한글 문서는 모두 OLE 컨테이너 안에 스트림으로 저장된다.
const zlib = require('zlib');

const OLE_SIG = 'd0cf11e0a1b11ae1';
const END = 0xfffffffe;
const FREE = 0xffffffff;

function isOle(buf) {
  return buf.length >= 512 && buf.slice(0, 8).toString('hex') === OLE_SIG;
}

/** OLE 파일을 읽어 { '경로/스트림이름': Buffer } 형태로 돌려준다. */
function readOle(buf) {
  if (!isOle(buf)) throw new Error('OLE 시그니처 없음');
  const secSize = 1 << buf.readUInt16LE(0x1e);
  const miniSize = 1 << buf.readUInt16LE(0x20);
  const firstDir = buf.readUInt32LE(0x30);
  const miniCutoff = buf.readUInt32LE(0x38);
  const firstMiniFat = buf.readUInt32LE(0x3c);
  let difatNext = buf.readUInt32LE(0x44);
  const sector = (sid) => {
    const off = (sid + 1) * secSize;
    if (off + secSize > buf.length) throw new Error('OLE 섹터 범위 초과 (파일 손상)');
    return buf.slice(off, off + secSize);
  };

  // FAT 섹터 목록: 헤더의 DIFAT 109개 + DIFAT 체인
  const fatSids = [];
  for (let i = 0; i < 109; i++) { const s = buf.readUInt32LE(0x4c + i * 4); if (s !== FREE && s !== END) fatSids.push(s); }
  for (let guard = 0; difatNext !== END && difatNext !== FREE && guard < 10000; guard++) {
    const d = sector(difatNext);
    const per = secSize / 4 - 1;
    for (let i = 0; i < per; i++) { const s = d.readUInt32LE(i * 4); if (s !== FREE && s !== END) fatSids.push(s); }
    difatNext = d.readUInt32LE(per * 4);
  }
  const fat = [];
  for (const sid of fatSids) { const d = sector(sid); for (let i = 0; i < secSize; i += 4) fat.push(d.readUInt32LE(i)); }

  const chain = (start, table) => {
    const out = [];
    const seen = new Set();
    for (let s = start; s !== END && s !== FREE; s = table[s]) {
      if (s >= table.length || seen.has(s)) throw new Error('OLE 섹터 체인 손상');
      seen.add(s); out.push(s);
    }
    return out;
  };
  const readChain = (start) => Buffer.concat(chain(start, fat).map(sector));

  // 디렉터리
  const dirBuf = readChain(firstDir);
  const dir = [];
  for (let p = 0; p + 128 <= dirBuf.length; p += 128) {
    const nameLen = dirBuf.readUInt16LE(p + 0x40);
    dir.push({
      name: dirBuf.slice(p, p + Math.max(0, nameLen - 2)).toString('utf16le'),
      type: dirBuf[p + 0x42],
      left: dirBuf.readUInt32LE(p + 0x44),
      right: dirBuf.readUInt32LE(p + 0x48),
      child: dirBuf.readUInt32LE(p + 0x4c),
      start: dirBuf.readUInt32LE(p + 0x74),
      size: dirBuf.readUInt32LE(p + 0x78),
    });
  }
  const root = dir[0];
  if (!root || root.type !== 5) throw new Error('OLE 루트 항목 없음');
  const miniStream = root.start === END ? Buffer.alloc(0) : readChain(root.start).slice(0, root.size);
  const miniFat = [];
  if (firstMiniFat !== END && firstMiniFat !== FREE) {
    const mf = readChain(firstMiniFat);
    for (let i = 0; i < mf.length; i += 4) miniFat.push(mf.readUInt32LE(i));
  }
  const readStream = (e) => {
    if (e.size < miniCutoff) {
      const parts = chain(e.start, miniFat).map((s) => miniStream.slice(s * miniSize, (s + 1) * miniSize));
      return Buffer.concat(parts).slice(0, e.size);
    }
    return readChain(e.start).slice(0, e.size);
  };

  // 레드블랙 트리(left/right/child)를 따라 경로 생성
  const streams = {};
  const walk = (id, prefix, depth) => {
    if (id === FREE || id >= dir.length || depth > 64) return;
    const e = dir[id];
    walk(e.left, prefix, depth + 1);
    walk(e.right, prefix, depth + 1);
    const p = prefix ? `${prefix}/${e.name}` : e.name;
    if (e.type === 2) streams[p] = readStream(e);
    else if (e.type === 1) walk(e.child, p, depth + 1);
  };
  walk(root.child, '', 0);
  return streams;
}

// ───────────────────────── HWP 5.0 ─────────────────────────
const HWPTAG_PARA_TEXT = 0x10 + 51;

function hwpParaText(data) {
  let out = '';
  for (let i = 0; i + 1 < data.length;) {
    const c = data.readUInt16LE(i);
    if (c >= 32) { out += String.fromCharCode(c); i += 2; continue; }
    // 제어 문자: 0·10·13·24~31은 1글자, 나머지(인라인·확장 제어)는 8글자(16바이트) 차지
    if (c === 0 || c === 10 || c === 13 || (c >= 24 && c <= 31)) {
      if (c === 10) out += '\n';
      else if (c === 30 || c === 31) out += ' ';
      i += 2;
    } else {
      if (c === 9) out += '\t';
      i += 16;
    }
  }
  return out;
}

function hwpSectionText(data) {
  const lines = [];
  let p = 0;
  while (p + 4 <= data.length) {
    const h = data.readUInt32LE(p);
    const tag = h & 0x3ff;
    let size = h >>> 20;
    p += 4;
    if (size === 0xfff) { size = data.readUInt32LE(p); p += 4; }
    if (tag === HWPTAG_PARA_TEXT) lines.push(hwpParaText(data.slice(p, p + size)));
    p += size;
  }
  return lines.join('\n');
}

/** HWP 5.0 (OLE) → 텍스트. 암호·DRM·배포용 문서는 '암호' 문구가 들어간 오류로 알린다. */
function hwpToText(buf) {
  const s = readOle(buf);
  const fh = s.FileHeader;
  if (!fh || !fh.slice(0, 17).toString('latin1').startsWith('HWP Document File')) throw new Error('HWP 파일 헤더 없음 (파일 손상)');
  const prop = fh.readUInt32LE(36);
  if (prop & 0x02) throw new Error('암호가 설정된 HWP 문서');
  if (prop & 0x10) throw new Error('DRM 보안이 적용된 HWP 문서 (암호화)');
  if (prop & 0x04) throw new Error('배포용 HWP 문서 — 본문이 암호화되어 열람 제한');
  const compressed = !!(prop & 0x01);
  const sections = Object.keys(s).filter((k) => /^BodyText\/Section\d+$/.test(k))
    .sort((a, b) => +a.match(/\d+$/)[0] - +b.match(/\d+$/)[0]);
  const texts = sections.map((k) => hwpSectionText(compressed ? zlib.inflateRawSync(s[k]) : s[k]));
  let text = texts.join('\n').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  if (!text && s.PrvText) text = s.PrvText.toString('utf16le').replace(/\0/g, '').trim(); // 미리보기 텍스트로 대체
  return text;
}

// ───────────────────────── XLS (BIFF8) ─────────────────────────
function rkValue(rk) {
  let v;
  if (rk & 2) v = rk >> 2;
  else { const b = Buffer.alloc(8); b.writeUInt32LE(rk & 0xfffffffc, 4); v = b.readDoubleLE(0); }
  return rk & 1 ? v / 100 : v;
}

/** 레코드 경계를 넘어가는 문자열(SST + CONTINUE)을 읽는 리더 */
class ChunkReader {
  constructor(chunks) { this.chunks = chunks; this.ci = 0; this.p = 0; }
  avail() { return this.chunks[this.ci].length - this.p; }
  next() { this.ci++; this.p = 0; if (this.ci >= this.chunks.length) throw new Error('SST 범위 초과'); }
  ensure(n) { if (this.avail() < n) { if (this.avail() !== 0) throw new Error('SST 정렬 오류'); this.next(); } }
  u8() { this.ensure(1); return this.chunks[this.ci][this.p++]; }
  u16() { this.ensure(2); const v = this.chunks[this.ci].readUInt16LE(this.p); this.p += 2; return v; }
  u32() { this.ensure(4); const v = this.chunks[this.ci].readUInt32LE(this.p); this.p += 4; return v; }
  skip(n) { while (n > 0) { if (!this.avail()) this.next(); const k = Math.min(n, this.avail()); this.p += k; n -= k; } }
  str() {
    const cch = this.u16(); const flags = this.u8();
    let high = flags & 1;
    const runs = flags & 8 ? this.u16() : 0;
    const ext = flags & 4 ? this.u32() : 0;
    let out = ''; let left = cch;
    while (left > 0) {
      if (!this.avail()) { this.next(); high = this.chunks[this.ci][this.p++] & 1; } // CONTINUE 첫 바이트 = 옵션
      const w = high ? 2 : 1;
      const k = Math.min(left, Math.floor(this.avail() / w));
      const b = this.chunks[this.ci].slice(this.p, this.p + k * w);
      out += high ? b.toString('utf16le') : b.toString('latin1');
      this.p += k * w; left -= k;
    }
    this.skip(runs * 4 + ext);
    return out;
  }
}

function xlUnicode(buf, p) {
  const cch = buf.readUInt16LE(p); const high = buf[p + 2] & 1;
  const b = buf.slice(p + 3, p + 3 + cch * (high ? 2 : 1));
  return high ? b.toString('utf16le') : b.toString('latin1');
}

const BUILTIN_DATE = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 45, 46, 47]);

/** XLS(BIFF8) → 시트별 "셀 | 셀" 텍스트 (xlsx 추출과 같은 형식) */
function xlsToText(buf) {
  const s = readOle(buf);
  const wb = s.Workbook || s.WORKBOOK || s.workbook;
  if (!wb) {
    if (s.Book) throw new Error('지원하지 않는 옛 XLS 형식(Excel 95 이하)');
    if (s.EncryptionInfo) throw new Error('암호가 설정된 Excel 문서');
    throw new Error('Workbook 스트림 없음');
  }
  const recs = [];
  for (let p = 0; p + 4 <= wb.length;) {
    const type = wb.readUInt16LE(p); const len = wb.readUInt16LE(p + 2);
    recs.push({ type, pos: p, data: wb.slice(p + 4, p + 4 + len) });
    p += 4 + len;
  }
  const sheets = []; let sst = []; const xfs = []; const fmts = {}; let date1904 = false;
  for (let i = 0; i < recs.length; i++) {
    const r = recs[i];
    if (r.type === 0x002f) throw new Error('암호가 설정된 Excel 문서 (password)');
    if (r.type === 0x0085) sheets.push({ offset: r.data.readUInt32LE(0), type: r.data[5], name: (() => { const cch = r.data[6]; const high = r.data[7] & 1; const b = r.data.slice(8, 8 + cch * (high ? 2 : 1)); return high ? b.toString('utf16le') : b.toString('latin1'); })(), rows: [] });
    else if (r.type === 0x0022) date1904 = r.data.readUInt16LE(0) === 1;
    else if (r.type === 0x041e) fmts[r.data.readUInt16LE(0)] = xlUnicode(r.data, 2);
    else if (r.type === 0x00e0) xfs.push(r.data.readUInt16LE(2));
    else if (r.type === 0x00fc) {
      const chunks = [r.data];
      for (let j = i + 1; j < recs.length && recs[j].type === 0x003c; j++) chunks.push(recs[j].data);
      const rd = new ChunkReader(chunks);
      rd.u32(); const n = rd.u32();
      sst = [];
      for (let k = 0; k < n; k++) sst.push(rd.str());
    }
  }
  const isDate = (xf) => {
    const f = xfs[xf];
    if (f == null) return false;
    if (BUILTIN_DATE.has(f)) return true;
    const code = (fmts[f] || '').replace(/"[^"]*"|\[[^\]]*\]|\\./g, '');
    return /[ymd]/i.test(code) && !/^general$/i.test(code);
  };
  const pad = (n) => String(n).padStart(2, '0');
  const num = (v, xf) => {
    if (isDate(xf) && v > 0 && v < 2958466) {
      const d = new Date(Date.UTC(date1904 ? 1904 : 1899, date1904 ? 0 : 11, date1904 ? 1 : 30) + Math.round(v * 86400000));
      const t = d.getUTCHours() || d.getUTCMinutes() ? ` ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}` : '';
      return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}${t}`;
    }
    return String(Math.round(v * 1e10) / 1e10);
  };

  let cur = null; let pendingFormula = null;
  const set = (row, col, v) => { if (!cur) return; (cur.rows[row] = cur.rows[row] || [])[col] = v; };
  for (const r of recs) {
    const d = r.data;
    if (r.type === 0x0809) { cur = sheets.find((x) => x.offset === r.pos && x.type === 0) || null; continue; }
    if (!cur) continue;
    if (r.type === 0x000a) { cur = null; continue; } // EOF
    if (r.type === 0x00fd) set(d.readUInt16LE(0), d.readUInt16LE(2), sst[d.readUInt32LE(6)] ?? '');
    else if (r.type === 0x0204) set(d.readUInt16LE(0), d.readUInt16LE(2), xlUnicode(d, 6));
    else if (r.type === 0x0203) set(d.readUInt16LE(0), d.readUInt16LE(2), num(d.readDoubleLE(6), d.readUInt16LE(4)));
    else if (r.type === 0x027e) set(d.readUInt16LE(0), d.readUInt16LE(2), num(rkValue(d.readUInt32LE(6)), d.readUInt16LE(4)));
    else if (r.type === 0x00bd) {
      const row = d.readUInt16LE(0); const c0 = d.readUInt16LE(2); const n = (d.length - 6) / 6;
      for (let k = 0; k < n; k++) set(row, c0 + k, num(rkValue(d.readUInt32LE(4 + k * 6 + 2)), d.readUInt16LE(4 + k * 6)));
    } else if (r.type === 0x0205) {
      const v = d[6]; set(d.readUInt16LE(0), d.readUInt16LE(2), d[7] ? '#오류' : v ? 'TRUE' : 'FALSE');
    } else if (r.type === 0x0006) {
      const row = d.readUInt16LE(0); const col = d.readUInt16LE(2);
      if (d.readUInt16LE(12) === 0xffff) {
        if (d[6] === 0) pendingFormula = { row, col };
        else if (d[6] === 1) set(row, col, d[8] ? 'TRUE' : 'FALSE');
      } else set(row, col, num(d.readDoubleLE(6), d.readUInt16LE(4)));
    } else if (r.type === 0x0207 && pendingFormula) {
      set(pendingFormula.row, pendingFormula.col, xlUnicode(d, 0)); pendingFormula = null;
    }
  }
  const parts = sheets.filter((x) => x.type === 0).map((sh) => {
    const lines = sh.rows.filter(Boolean).map((cells) => Array.from(cells, (x) => x ?? '').join(' | ').replace(/(\s\|\s)+$/, '')).filter((l) => l.trim());
    return `[시트: ${sh.name}]\n${lines.join('\n')}`;
  });
  if (!parts.length) throw new Error('워크시트 없음');
  return parts.join('\n\n');
}

module.exports = { isOle, readOle, hwpToText, xlsToText };
