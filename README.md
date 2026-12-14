# monitoring-personal

Grafana·Prometheus 기반의 개인 서비스 모니터링 구성입니다. 비즈니스·고객·제품·시스템의
4개 레이어에 각각 8개 지표를 표시합니다. 고객·제품 레이어에서 앱을 여러 개 선택하면 해당 지표의 차트에 앱별 범례가 표시됩니다. 기본값은 전체 앱입니다.
지표 정의와 실제 데이터 공백은
[`docs/business-layer-design.md`](docs/business-layer-design.md)에 기록합니다.
Overview 상단의 비즈니스·고객·제품·시스템 링크로 각 상세 대시보드로 바로 이동할 수 있고,
데이터가 표시되는 요약 카드 값도 대응 레이어로 연결됩니다.

운영 경로는 Kubernetes/Argo CD입니다. Grafana 대시보드와 Prometheus Operator 리소스는
`kustomization.yaml`을 통해 배포되며, 로컬 Docker Compose 구성은 사용하지 않습니다.

구성요소 관계, 변경 순서와 운영 검증 기준은 [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)에
정리합니다.
Office가 읽는 제품 지표는 `product_last_success_timestamp_seconds{service}`로 앱별 PostHog
성공 관측 시각도 제공합니다. scrape 시각과 구분하며 [원천 시각 계약](docs/DEPLOYMENT.md#office-제품-지표의-원천-시각)을 따릅니다.
Grafana 변경은 [Dashboard 계약](docs/DEPLOYMENT.md#dashboard-계약)에 따라 기존 대시보드에서 처리하며,
새 대시보드는 사용자가 명시적으로 요청한 경우에만 만듭니다.

시스템 레이어의 노드 헬스체크는 노드 이름과 수집 정상·수집 실패·미수집 상태를 타일로 표시합니다.
조회 시점의 수집 상태이며, CPU·메모리·디스크 상태는 각 패널에서 확인합니다.

시스템 레이어는 최근 24시간 OpenClaw 에러 로그 수를 표시합니다. `openclaw-log-exporter`가
호스트 로그를 읽기 전용으로 집계하며, Prometheus에는 건수만 전송합니다. 같은 영역의 표에는 마스킹한 최근 오류 메시지 50개를 표시합니다. 회귀 검증은
`python3 -m unittest discover -s openclaw-log-exporter -v`로 실행합니다.

시스템 레이어의 S3 카드는 서울 리전(`ap-northeast-2`)의 관측 저장량·객체 수·버킷 수를 표시합니다.
S3 전용 수집기가 12시간마다 AWS의 일간 지표를 가져옵니다. Lambda·DynamoDB·RUM 조회 주기는 5분입니다.
같은 대시보드 하단의 `S3 상세` 행에서 버킷별 값과 서울 리전의 저장량 추이를 확인할 수 있습니다.

비즈니스 레이어의 시장 검색 추이는 네이버 데이터랩에서 미니멀·변화추적(트래킹)·에이전트·
1인사업가·밸런스·국산의 최근 완료 52주를 매일 조회합니다. 기존 ARPPU 패널을 교체하며 전체 8개
지표를 유지합니다. 검색량은 공통 최고값 100의 상대지수이고, 누락된 주는 빈 구간입니다.
수집·인증·검증 방법과 API 전환 기한은 [시장 검색 추이 운영 계약](docs/DEPLOYMENT.md#시장-검색-추이)에 있습니다.


비즈니스 레이어는 유입·PMF 검증 단계에 맞춰 **이번 주 신규 활성 브라우저**를 북극성으로
표시합니다. 첫 완료율·7일 재사용률을 분자/분모·관찰 중·과거 미측정 수와 함께 보여주며,
KST 최근 5주 코호트를 PostHog에서 재조회합니다. 개인·기기·앱 간 중복 제거는 하지 않습니다.
[계측·검증·배포 계약](docs/DEPLOYMENT.md#pmf-계측과-코호트)을 따릅니다.
공용 수집기를 교체할 때는 PMF·첫 방문·앱 품질의 첫 집계를 최대 2분 기다립니다. 첫 조회가 실패하면 30초 뒤에 다시 시도합니다.

Overview 고객 목록에 표시되는 `korea`는 최근 7일의 PostHog 첫 방문 브라우저 수입니다. 상단의 `korea` 바로가기를 누르면 고객 레이어에서 최근 7일의 PostHog 첫 방문, 공유 링크와 그 외 유입, 가게 상세 열기 완료율을 확인할 수 있습니다.

고객 레이어의 기존 유입 패널 하단에 Threads `@minimal_collector`·`@_archivenoh`의
프로필 조회·좋아요·답글·재게시·인용을 비교합니다. 최근 완료 7개 원천 일간 구간을 매시간
조회합니다. 기존 Meta 앱에서 계정별로 승인한 Threads 인증을 사용합니다.
연결 전·수집 장애를 0으로 채우지 않습니다. [Threads 연결·검증 절차](docs/DEPLOYMENT.md#threads-조회와-반응)를 따릅니다.
