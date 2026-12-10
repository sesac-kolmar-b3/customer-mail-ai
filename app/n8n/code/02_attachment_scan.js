// [첨부 스캔] AI 1차 스캔 전 단계: 파일 시그니처·암호화 플래그·파싱 결과로 첨부 상태를 판정 (규칙 기반)
// 상태: 정상 | 손상 | 잠금  (잠금 = 암호 ZIP, 암호화 문서, DRM)
// 모드: Run Once for All Items
const SIG = {
  zip: '504b0304', pdf: '25504446', jpg: 'ffd8ff', png: '89504e47', gif: '47494638',
  ole: 'd0cf11e0a1b11ae1', // 암호화된 Office 문서는 OLE 컨테이너로 저장됨
};
const OFFICE = new Set(['docx', 'xlsx', 'pptx']);

function scan(a) {
  const hex = String(a.headHex || '').toLowerCase();
  const ascii = String(a.headAscii || '');
  const ext = String(a.ext || '').toLowerCase();
  const r = { name: a.name, ext, size: a.size, status: '정상', issue: '', detail: '' };

  if (!a.size) return { ...r, status: '손상', issue: '빈 파일', detail: '파일 크기 0바이트' };
  if (/DRM|DOCUMENT\s*SAFER|FASOO|MarkAny|SoftCamp/i.test(ascii)) {
    return { ...r, status: '잠금', issue: 'DRM 암호화', detail: 'DRM 보호 문서 시그니처 감지 — 열람 불가' };
  }
  if (OFFICE.has(ext) && hex.startsWith(SIG.ole)) {
    return { ...r, status: '잠금', issue: '암호화 문서', detail: '암호가 설정된 Office 문서(OLE 암호화 컨테이너)' };
  }
  // 옛 Excel(xls)·한글(hwp)은 OLE 컨테이너가 정상 형식 (hwp는 확장자만 hwp인 hwpx(ZIP)도 허용)
  if ((ext === 'xls' || ext === 'hwp') && !hex.startsWith(SIG.ole) && !(ext === 'hwp' && hex.startsWith(SIG.zip))) {
    return { ...r, status: '손상', issue: '파일 손상', detail: `${ext.toUpperCase()} 시그니처(OLE) 없음 — 파일이 깨져 열 수 없음` };
  }
  if (ext === 'zip' || ext === 'hwpx' || OFFICE.has(ext)) {
    if (!hex.startsWith(SIG.zip)) return { ...r, status: '손상', issue: '파일 손상', detail: `${ext.toUpperCase()} 시그니처(PK) 없음 — 파일이 깨져 열 수 없음` };
    if (ext === 'zip') {
      // local file header 의 general purpose bit flag(오프셋 6) bit0 = 암호화
      const flag = parseInt(hex.slice(12, 16).match(/../g).reverse().join(''), 16);
      const encEntries = (a.zipEntries || []).filter((e) => e.encrypted);
      if ((flag & 1) || encEntries.length) return { ...r, status: '잠금', issue: '암호 설정 ZIP', detail: `압축 파일에 암호가 걸려 내부 파일(${encEntries.map((e) => e.name).join(', ') || '전체'})을 열 수 없음` };
    }
  }
  if (ext === 'pdf' && !hex.startsWith(SIG.pdf)) return { ...r, status: '손상', issue: '파일 손상', detail: 'PDF 시그니처 없음' };
  if ((ext === 'jpg' || ext === 'jpeg') && !hex.startsWith(SIG.jpg)) return { ...r, status: '손상', issue: '파일 손상', detail: 'JPEG 시그니처 없음' };
  if (ext === 'png' && !hex.startsWith(SIG.png)) return { ...r, status: '손상', issue: '파일 손상', detail: 'PNG 시그니처 없음' };
  if (a.extractError) {
    const drm = /DRM/i.test(a.extractError);
    const locked = drm || /암호|encrypt|password/i.test(a.extractError);
    return { ...r, status: locked ? '잠금' : '손상', issue: drm ? 'DRM 암호화' : locked ? '암호화 문서' : '파일 손상', detail: `내용 추출 실패: ${a.extractError}` };
  }
  // 서버 환경 오류(예: pdf-parse 모듈 미설치)는 고객 파일 손상으로 오판하지 않고 정상 + systemError로 분리 표시
  if (a.systemError) {
    return { ...r, status: '정상', systemError: true, detail: a.systemError };
  }
  // 내용을 읽을 방법이 없는 형식(예: doc, ppt, 동영상) — 파일 이상은 아니므로 '정상'이되 내용 미확인으로 표시
  if (a.text == null && !a.base64 && ext !== 'zip') {
    r.detail = `지원하지 않는 형식(${ext || '확장자 없음'}) — 내용 미확인, 담당자가 직접 열어 확인 필요`;
    r.unsupported = true;
    return r;
  }
  if (a.text != null && !String(a.text).trim() && ext !== 'zip') {
    r.detail = '열람은 되나 추출된 텍스트 없음';
  } else if (a.base64) r.detail = '이미지 첨부 — 열람 확인 (내용은 원본으로 확인)';
  else r.detail = '텍스트 추출 완료';
  return r;
}

// 본문에서 첨부를 언급했는지 (실제 첨부가 없으면 '첨부 누락' → 노랑)
const MENTION = /첨부(했|드|합|한|해|파일|문서|자료|사진|이미지|엑셀|PDF|된)|첨부\s*(사진|파일)|스케치|attached|attachment|附件|adjunt[oa]/i;

return $input.all().map((it) => {
  const m = it.json;
  const results = (m.attachments || []).map(scan);
  const declared = m.declaredAttachments || [];
  const mentioned = MENTION.test(`${m.subject}\n${m.body}`);
  const systemErrors = results.filter((x) => x.systemError).map((x) => ({ name: x.name, detail: x.detail }));
  const attachmentScan = {
    results,
    hasBlocking: results.some((x) => x.status !== '정상'),
    declaredButMissing: declared.length > 0 && results.length === 0,
    mentionedButMissing: mentioned && results.length === 0,
    systemErrors,
    summary: results.length
      ? results.map((x) => `${x.name}: ${x.status}${x.issue ? ` (${x.issue})` : ''}`).join(' / ')
      : (mentioned ? '본문에서 첨부를 언급했으나 첨부 없음' : '첨부 없음'),
  };
  return { json: { ...m, attachmentScan } };
});
