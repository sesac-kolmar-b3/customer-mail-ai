# 10차 기획안 기준 현행 백로그

중간발표 **2026-11-27**, 평가 정리 **2026-12-12**, 최종 제출 계획 **2026-12-18**. 날짜는 KST 기준입니다.

[2026-11-14 역할 분담 조정](role-allocation.md)을 반영했습니다. 서버·n8n·LLM API는 임익화, 데이터 처리·추출·검증은 이가영, 분류·요약·HTML 목업·자료 취합은 이주은이 맡습니다.

[10차 기획안](proposal-v10.pdf) · [개인별 상세 작업 지침](team-guides/index.html)

운영 확장은 도입 결정 전 보류하며 과제 마감일을 부여하지 않습니다. System 1 날짜는 조건부 실험 목표입니다. 실제 GitHub Assignees로 관리하며 이름과 계정을 함께 표시합니다.

| 티켓 | 작업 | 담당 | 범위 | 시작 | 마감 |
|---|---|---|---|---|---|
| [M01 · #1](https://github.com/sesac-kolmar-b3/customer-mail-ai/issues/1) | 범위·승인 API·테스트 환경 확인 | @zxcv718 (임익화) | 기획·검증·제출 | 2026-11-14 | 2026-11-16 |
| [M02 · #2](https://github.com/sesac-kolmar-b3/customer-mail-ai/issues/2) | 분석 결과 JSON·xlsx 공통 형식 확정 | @gayeong12 (이가영) | 실제 구현 | 2026-11-14 | 2026-11-17 |
| [M03 · #3](https://github.com/sesac-kolmar-b3/customer-mail-ai/issues/3) | 최종 테스트 메일 20건 재구성 | @gayeong12 (이가영) | 실제 구현 | 2026-11-16 | 2026-11-19 |
| [M04 · #4](https://github.com/sesac-kolmar-b3/customer-mail-ai/issues/4) | 원문 근거 기준표와 평가 자료 분리 | @gayeong12 (이가영) | 기획·검증·제출 | 2026-11-19 | 2026-11-20 |
| [M05 · #5](https://github.com/sesac-kolmar-b3/customer-mail-ai/issues/5) | 테스트 메일 수신·중복·원 발신자 처리 | @zxcv718 (임익화) | 실제 구현 | 2026-11-17 | 2026-11-18 |
| [M06 · #6](https://github.com/sesac-kolmar-b3/customer-mail-ai/issues/6) | 본문·첨부 읽기와 실패 상태 연결 | @zxcv718 (임익화) | 실제 구현 | 2026-11-18 | 2026-11-20 |
| [M07 · #7](https://github.com/sesac-kolmar-b3/customer-mail-ai/issues/7) | 15개 항목 추출·근거 기준선 구현 | @gayeong12 (이가영) | 실제 구현 | 2026-11-20 | 2026-11-22 |
| [M08 · #8](https://github.com/sesac-kolmar-b3/customer-mail-ai/issues/8) | 문의 분류·3줄 요약 기준선 구현 | @2047moon-dotcom (이주은) | 실제 구현 | 2026-11-20 | 2026-11-22 |
| [M09 · #9](https://github.com/sesac-kolmar-b3/customer-mail-ai/issues/9) | 필수값·근거·검토 상태 점검 규칙 연결 | @gayeong12 (이가영) | 실제 구현 | 2026-11-22 | 2026-11-23 |
| [M10 · #10](https://github.com/sesac-kolmar-b3/customer-mail-ai/issues/10) | 분석 결과 xlsx·JSON 생성 연결 | @gayeong12 (이가영) | 실제 구현 | 2026-11-23 | 2026-11-24 |
| [M11 · #11](https://github.com/sesac-kolmar-b3/customer-mail-ai/issues/11) | 지정 테스트 주소에 자동 알림 연결 | @zxcv718 (임익화) | 실제 구현 | 2026-11-22 | 2026-11-24 |
| [M12 · #12](https://github.com/sesac-kolmar-b3/customer-mail-ai/issues/12) | 메일 목록·상세·원문 근거 HTML 목업 | @2047moon-dotcom (이주은) | HTML 목업 | 2026-11-19 | 2026-11-21 |
| [M13 · #13](https://github.com/sesac-kolmar-b3/customer-mail-ai/issues/13) | 추가 확인값·변경 비교·승인 상태 목업 | @2047moon-dotcom (이주은) | HTML 목업 | 2026-11-21 | 2026-11-24 |
| [M14 · #14](https://github.com/sesac-kolmar-b3/customer-mail-ai/issues/14) | 역할별 화면 예시와 권한 설계표 정리 | @2047moon-dotcom (이주은) | HTML 목업 | 2026-11-22 | 2026-11-25 |
| [M15 · #15](https://github.com/sesac-kolmar-b3/customer-mail-ai/issues/15) | 한 건의 전체 흐름 통합 시연 | @zxcv718 (임익화) | 실제 구현 | 2026-11-24 | 2026-11-25 |
| [M16 · #16](https://github.com/sesac-kolmar-b3/customer-mail-ai/issues/16) | 중간발표용 핵심 사례 교차검증 | @gayeong12 (이가영) | 기획·검증·제출 | 2026-11-25 | 2026-11-26 |
| [M17 · #17](https://github.com/sesac-kolmar-b3/customer-mail-ai/issues/17) | 11월 27일 발표 자료·리허설 준비 | @2047moon-dotcom (이주은) | 기획·검증·제출 | 2026-11-26 | 2026-11-26 |
| [M18 · #18](https://github.com/sesac-kolmar-b3/customer-mail-ai/issues/18) | 11월 27일 중간발표·시연 기록 | @zxcv718 (임익화) | 기획·검증·제출 | 2026-11-27 | 2026-11-27 |
| [F01 · #19](https://github.com/sesac-kolmar-b3/customer-mail-ai/issues/19) | 피드백 반영과 HTML 목업 최종 보완 | @2047moon-dotcom (이주은) | HTML 목업 | 2026-11-28 | 2026-12-05 |
| [F02 · #20](https://github.com/sesac-kolmar-b3/customer-mail-ai/issues/20) | 최종 20건 평가·오류 분석 | @gayeong12 (이가영) | 기획·검증·제출 | 2026-11-28 | 2026-12-11 |
| [F03 · #21](https://github.com/sesac-kolmar-b3/customer-mail-ai/issues/21) | 알림·실패 처리 최종 재검증 | @zxcv718 (임익화) | 기획·검증·제출 | 2026-11-28 | 2026-12-11 |
| [F04 · #22](https://github.com/sesac-kolmar-b3/customer-mail-ai/issues/22) | 최종 결과 xlsx·평가 보고서 정리 | @gayeong12 (이가영) | 기획·검증·제출 | 2026-12-11 | 2026-12-12 |
| [F05 · #23](https://github.com/sesac-kolmar-b3/customer-mail-ai/issues/23) | 전체 워크플로우와 실행 안내 최종화 | @2047moon-dotcom (이주은) | 기획·검증·제출 | 2026-12-11 | 2026-12-12 |
| [F06 · #24](https://github.com/sesac-kolmar-b3/customer-mail-ai/issues/24) | 필수 4종 최종 점검·제출·발표 | @2047moon-dotcom (이주은) | 기획·검증·제출 | 2026-12-12 | 2026-12-18 |
| [S01 · #25](https://github.com/sesac-kolmar-b3/customer-mail-ai/issues/25) | System 1 비교 실험 조건·승인 확인 | @zxcv718 (임익화) | System 1 선택 검증 | 2026-12-01 | 2026-12-05 |
| [S02 · #26](https://github.com/sesac-kolmar-b3/customer-mail-ai/issues/26) | System 1 분류 품질·총비용·시간 비교 | @2047moon-dotcom (이주은) | System 1 선택 검증 | 2026-12-05 | 2026-12-10 |
| [O01 · #27](https://github.com/sesac-kolmar-b3/customer-mail-ai/issues/27) | 운영 확장: 실제 로그인·의뢰별 권한 집행 | @zxcv718 (임익화) | 운영 확장 | 미정 | 미정 |
| [O02 · #28](https://github.com/sesac-kolmar-b3/customer-mail-ai/issues/28) | 운영 확장: 승인 API·DB·변경 이력 저장 | @zxcv718 (임익화) | 운영 확장 | 미정 | 미정 |
| [O03 · #29](https://github.com/sesac-kolmar-b3/customer-mail-ai/issues/29) | 운영 확장: 상시 운영·감시·복구 체계 | @zxcv718 (임익화) | 운영 확장 | 미정 | 미정 |
