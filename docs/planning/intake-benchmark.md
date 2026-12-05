# 콜마 고객 문의 접수 벤치마크와 신호등 검토

2026-11-19 · [10차 기획안 8쪽](proposal-v10.pdf#page=8) · [회의용 결정표](decision-meeting.html)

## 제안

**승인 조건은 ‘보류 사유 없음 / 있음’으로 단순화하고, 노랑·빨강은 영업 담당자의 다음 행동을 알려 주는 표시로만 둔다.** 10차 기획안의 화면 범례를 살리면서, 각 색마다 알림·승인·담당 규칙을 새로 만드는 일을 줄일 수 있다. 화면에서 두 색을 구별하기 어려우면 상단은 `검토 가능 / 조치 필요`로 두고 상세 화면에 사유와 조치를 표시한다. 아래는 회의에 가져갈 제안이다.

회의용 결정표의 시연안은 세 색 모두 새 메일당 영업 담당자에게 최초 한 번 알리고, 기술 장애가 있을 때만 운영 담당자에게 추가로 알린다. 노랑과 빨강 모두 해당 품목의 승인을 보류한다. 사용자가 실제로 알아야 할 차이는 **어떤 자료를 다시 확인하거나 복구해야 하는가**다. [D12 노랑](decision-meeting.html#d12) · [D13 빨강](decision-meeting.html#d13) · [D16 알림](decision-meeting.html#d16) · [D20 승인](decision-meeting.html#d20)

## 공개 사례

| 확인할 부분 | 가장 가까운 사례 | 공개 자료에서 확인한 설계 |
| --- | --- | --- |
| 메일 접수부터 여러 품목으로 정리하는 화면 | **Paperless Parts Quote Setup** | 영업·견적 담당자가 받은 제조 견적 요청 메일을 전달하면 원문과 첨부를 담은 견적 초안이 생긴다. AI가 품목과 첨부 연결을 제안하고 담당자가 원문을 보며 값을 수정하거나 받아들인다. `Creating Line Items`와 `Entering Part Information and AI Suggestions`에 화면과 짧은 영상이 있다. [공식 사용 가이드](https://help.paperlessparts.com/s/article/Quote-Setup) · [원문 하이라이트](https://www.paperlessparts.com/product-update/wingman-ai-powered-quoting-assistant/) · [사용 업체의 시범 적용 소개](https://www.paperlessparts.com/press/paperless-parts-cuts-quote-setup-time-by-90-with-new-ai-supported-workflow/) |
| 영업 담당자 지정부터 확정 전 검토까지 | **SecturaFAB Quote Requests** | 메일로 들어온 요청 목록에서 고객사와 영업 담당자를 지정한다. AI가 본문·첨부에서 품목별 후보를 만들고, 담당자가 제품 유형·수량·재질 등을 확인한 뒤 견적을 생성한다. 공식 가이드 7~11단계에 해당 화면이 있다. [공식 사용 가이드](https://help.secturafab.com/manage-requests-for-quotes) |
| 추출 실패와 정보 부족, 업무 확정의 차이 | **SAP Fiori F8947** | 같은 목록에서도 `데이터 추출`, `정보 완결성`, `주문 생성` 상태를 따로 본다. 추출 실패는 다시 실행하고, 정보가 미완성이면 원문을 옆에 띄워 수정한다. 영업 주문 생성은 별도 단계다. 콜마의 `실행 실패`, `확인할 값`, `영업 승인`을 따로 설계하는 참고 사례다. [SAP 공식 사용 가이드](https://help.sap.com/docs/SAP_S4HANA_CLOUD/a376cd9ea00d476b96f18dea1247e6a5/565f8b8bd23944f1b04836a1b424c647.html?q=F8947) |
| 화장품 개발 의뢰가 영업에서 연구로 넘어가는 방식 | **코스메카코리아 × Centric PLM** | 코스메카코리아는 제품 개발 정보와 문서를 한곳에서 관리한다. 2025년 실가동 발표에서 개발 브리프의 정확도와 영업·R&D 간 진행 현황 공유 개선을 설명했다. 같은 회사의 고객용 EOGM은 온라인으로 맞춤 개발 요청을 받고 제형·용기를 함께 다룬다. 이메일 자동 추출과 승인 규칙은 공개 자료에서 확인되지 않았다. [Centric 실가동 발표](https://www.centricsoftware.com/ko/press-releases/cosmecca-korea-implements-centric-plm-speed-product-development) · [코스메카코리아 지속가능경영보고서 24~25쪽](https://www.cosmecca-esg.com/post_file_download.cm?c=YTo1OntzOjEwOiJib2FyZF9jb2RlIjtzOjIyOiJiMjAyMzEwMzA2ZTBjMzZmYzgyZGVjIjtzOjk6InBvc3RfY29kZSI7czoyMjoicDIwMjUwODA1M2U3OWMzNGQ5ZGVlZCI7czo5OiJmaWxlX2NvZGUiO3M6MjI6InAyMDI1MDgwNTRjZTkyMWU4MjJlZTQiO3M6MTk6InBvc3RfZG93bmxvYWRfdG9rZW4iO3M6MTM6IjY5OTNlOGJhMmU3NTYiO3M6MTE6Im1lbWJlcl9jb2RlIjtOO30%3D#page=25) |

한 개만 열어볼 경우 **운영 화면은 Paperless Parts**, **신호등 결정은 SAP Fiori F8947**가 가장 가깝다. 화장품 업종을 설명할 때는 코스메카코리아 사례를 쓴다. 모두 공개 제품 문서나 도입 발표를 확인한 결과다. 실제 계정에서 기능을 실행하거나 콜마 내부의 운영 정책을 확인한 범위는 없다.

## 신호등 기준을 행동으로 정하기

| 화면 표시 | 기준 | 예시와 다음 행동 |
| --- | --- | --- |
| 초록 · 검토 가능 | 확인할 근거가 있고 승인 보류 사유가 없음 | 선택 항목인 요구일자를 고객이 언급하지 않았다면 `미기재`. 영업 담당자가 원문과 최신 후보를 검토하고 승인한다. |
| 노랑 · 값 확인 필요 | 원문과 후보를 검토할 수 있으며, 영업 담당자가 확인으로 해소할 수 있는 보류 사유가 남음 | 본문은 `50mL`, 첨부는 `70mL`. 두 출처를 보여 주고 유효한 용량을 확인한다. 해결 전 해당 품목은 보류한다. |
| 빨강 · 원문 직접 확인 또는 분석 복구 | 필수 자료를 읽을 수 없거나 분석 결과를 만들지 못해 현재 자료로 확인 작업을 이어가기 어려움 | 유일한 사양서가 열리지 않으면 영업 담당자가 원본을 직접 읽거나 다시 받는다. API가 최종 실패하면 운영 담당자가 복구하고 해당 분석을 다시 실행한다. |

- **승인과 알림은 색과 별도로 정한다.** 최초 알림은 새 업무 메일 기준 1회로 두고, 추가 알림은 기술 장애와 담당 배정 같은 실제 이벤트를 기준으로 결정한다. 승인 가능 여부는 품목에 남은 보류 사유와 원문 검토·권한·최신 버전 조건으로 판단한다. 목록에 한 색만 보여 줄 때도 품목별 승인 조건에는 실제 영향 범위를 적용한다. [D14 품목 범위](decision-meeting.html#d14) · [D15 담당 배정](decision-meeting.html#d15) · [D16 알림](decision-meeting.html#d16) · [D20 승인](decision-meeting.html#d20)
- **사유부터 기록한다.** `무슨 문제 / 어느 품목 / 근거 / 다음 행동`이 있으면 노랑·빨강 경계가 애매해도 업무를 진행할 수 있다. 예를 들어 문의 목적 자체를 알 수 있는 자료가 없으면 원문 확인·재요청이 먼저다. 제형 개발 요청이 분명하고 제품 분류만 모호하면 해당 값 확인이 먼저다. 의미 불일치가 의심될 때는 확인 근거를 보여 주고 승인 보류를 유지한다. [현재 빨강 기준](decision-flow.html#red-checks)
- **회의에서는 세 화면만 먼저 비교한다.** `50mL/70mL 충돌`, `핵심 첨부 열기 실패`, `API 최종 실패`를 놓고 ‘누가 무엇을 하면 풀리는가’를 확인한다. 같은 화면과 버튼으로 충분하면 표시는 `조치 필요` 하나로 합칠 수 있다. 검토자가 서로 다른 대응을 빠르게 찾아야 한다면 노랑·빨강은 그 차이를 보여 주는 데 쓴다. [충돌 시연](../../mockup/scenario-demo.html?scenario=conflict) · [첨부 실패 시연](../../mockup/scenario-demo.html?scenario=attachment) · [API 실패 시연](../../mockup/scenario-demo.html?scenario=api-failure)

## 남은 상세기획에 연결할 참고 설계

- **기존 의뢰에 답장 연결 · D04.** Salesforce Email-to-Case는 자체 스레드 토큰을 먼저 찾고, 찾지 못하면 `In-Reply-To`와 `References`에 있는 메시지 ID 등을 조회한다. 콜마에는 의뢰 번호나 원 메일 헤더가 유일하게 연결될 때 자동 연결하고, 근거가 약한 전달 메일은 검토 대상으로 보내는 안이 맞는다. 고객사 같은지와 의뢰 같은지는 별도 조건이다. [Salesforce 스레드 연결 규칙](https://help.salesforce.com/s/articleView?id=service.support_email_to_case_threading.htm&language=en_US&type=5)
- **추가 확인 질문 · D12·D19.** Parameta는 유형을 분류하고 필요한 값을 추출한 뒤, 필수 정보가 부족할 때 해당 항목을 묻는 응답 경로를 둔다. 콜마에는 검증에서 발견한 사유를 질문 하나로 연결하고, 영업 담당자가 확인값과 출처를 남기는 방식만 참고할 수 있다. 공식 필수 7개·선택 8개 기준은 10차 기획안에서 확인했다. [AWS·Parameta 구현 설명](https://aws.amazon.com/blogs/machine-learning/parameta-accelerates-client-email-resolution-with-amazon-bedrock-flows/) · [10차 기획안 7쪽](proposal-v10.pdf#page=7)
- **승인 후 변경 · D21.** Dynamics 365는 승인 주문을 수정할 때 변경 요청을 거치고, 설정에 따라 재승인하며, 확정한 주문의 버전 이력도 볼 수 있다. 콜마 기획에는 변경 답장을 같은 의뢰의 새 후보로 남기고 영업 담당자가 사양의 변경 전후와 근거를 확인하는 흐름을 적용할 수 있다. [Microsoft 변경·재승인 가이드](https://learn.microsoft.com/en-us/dynamics365/supply-chain/procurement/purchase-order-approval-confirmation#changing-purchase-orders)
