// [AI 응답 파싱] OpenAI 응답(JSON) → analysis 객체. 원본 메일은 paired item으로 다시 연결한다.
// 모드: Run Once for All Items
function restorePii(val, map) {
  if (typeof val === 'string') {
    let s = val;
    for (const { token, value } of map) {
      if (token && s.includes(token)) s = s.split(token).join(value);
    }
    return s;
  }
  if (Array.isArray(val)) return val.map((x) => restorePii(x, map));
  if (val && typeof val === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(val)) out[k] = restorePii(v, map);
    return out;
  }
  return val;
}

function firstErrorLine(err, maxLen = 240) {
  let raw = '';
  if (typeof err === 'string') raw = err;
  else if (err && typeof err === 'object') {
    raw = (typeof err.message === 'string' && err.message)
      || (err.error && typeof err.error.message === 'string' && err.error.message)
      || (typeof err.description === 'string' && err.description)
      || (typeof err.stack === 'string' && err.stack)
      || (() => { try { return JSON.stringify(err); } catch { return String(err); } })();
  } else {
    raw = String(err ?? '');
  }
  const line = String(raw || '').split(/\r?\n/).map((s) => s.trim()).find(Boolean) || '';
  return line.length > maxLen ? `${line.slice(0, maxLen - 1)}…` : line;
}

return $input.all().map((it, i) => {
  const src = $('AI 요청 구성').itemMatching(i).json;
  const { openaiRequest, openaiUrl, piiMap, ...mail } = src;
  let analysis = null;
  let analysisError = '';
  try {
    if (it.json.error) throw new Error(firstErrorLine(it.json.error) || 'AI 요청 오류');
    const choice = it.json.choices && it.json.choices[0];
    if (!choice) throw new Error('응답에 choices 없음');
    if (choice.message.refusal) throw new Error('모델 거절: ' + firstErrorLine(choice.message.refusal));
    // 구조화 출력이 없는 게이트웨이(Codyssey)에서는 모델이 ```json 코드 블록으로 감싸기도 한다
    analysis = JSON.parse(String(choice.message.content).trim().replace(/^```(?:json)?\s*|\s*```$/g, ''));
    if (analysis && Array.isArray(piiMap) && piiMap.length) {
      analysis = restorePii(analysis, piiMap);
    }
  } catch (e) {
    analysisError = firstErrorLine(e) || 'AI 응답 파싱 오류';
  }
  if (analysis) {
    const s = Array.isArray(analysis.summary) ? analysis.summary.filter(Boolean) : [];
    while (s.length < 3) s.push('-');
    analysis.summary = s.slice(0, 3);
  }
  return {
    json: {
      ...mail,
      analysis,
      analysisMeta: {
        engine: 'OpenAI',
        model: openaiRequest.model,
        usage: it.json.usage || null,
        error: analysisError,
      },
    },
  };
});
