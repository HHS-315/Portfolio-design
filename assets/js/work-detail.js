/*
 * WORK detail overlay — clicking a .wbig__item expands it (FLIP) into a full-viewport, in-page
 * detail view. In-page (not a separate document) on purpose: #shaderbg/#field/#blocks/#strip are all
 * position:fixed with scroll-linked state that a page navigation would have to rebuild, and the expand
 * animation has to cross what would otherwise be a page boundary. The overlay lives at <body> level,
 * above every canvas and .shell.
 *
 * Mechanics:
 *  · FLIP — measure the clicked item's rect, map the full-viewport surface onto it (translate+scale,
 *    transform-origin 0 0; NO width/height animation → no layout thrash), then rAF-tween to identity.
 *    rAF, not a CSS transition, mirrors the rest of the site (about-lines / work-list) and stays
 *    fully reversible for close. reduced-motion → jump straight to the open state.
 *  · Background canvases are paused for the duration via a `work:overlay` CustomEvent that shader-bg.js,
 *    dandelion.js and work-transition.js listen for (nothing visible → no wasted frames, no contention).
 *  · Scroll lock preserves the exact scroll position (body:fixed + top:-scrollY), restored on close.
 *  · history.pushState → browser Back closes the overlay; ESC and the close button also close; focus is
 *    trapped inside and returned to the originating item on close; role="dialog" aria-modal.
 *
 * Placeholder images: generated inline as SVG (site tone — cool-grey #ccd2d8 + faint ASCII glyphs +
 * label), no external services. To use real images later, drop files under assets/img/work/ following
 * the path convention noted on WORK_DETAILS below and set `hero`/`shots` to those paths.
 */
(function () {
  "use strict";

  // ---- knobs --------------------------------------------------------------
  var OPEN_MS  = 760;   // expand duration (ms) — a touch longer since the ease-in front-loads slow motion
  var CLOSE_MS = 620;   // contract duration (ms)
  // cubic-bezier evaluator (P0=0,P3=1) → maps eased progress; used for the tween timing.
  function cubicBezier(x1, y1, x2, y2) {
    function bz(t, a, b) { var u = 1 - t; return 3 * u * u * t * a + 3 * u * t * t * b + t * t * t; }
    return function (x) {
      if (x <= 0) return 0; if (x >= 1) return 1;
      var lo = 0, hi = 1, t = x, xt;
      for (var i = 0; i < 24; i++) { xt = bz(t, x1, x2); if (Math.abs(xt - x) < 1e-4) break; if (xt < x) lo = t; else hi = t; t = (lo + hi) / 2; }
      return bz(t, y1, y2);
    };
  }
  var EASE_OPEN  = cubicBezier(0.65, 0, 0.85, 0.2);   // slow start → sharp finish (ease-in): emerges gently, snaps to full
  var EASE_CLOSE = cubicBezier(0.15, 0.8, 0.35, 1);   // reverse of open: quick release, decelerates into the point
  var RADIUS_PX  = 14;   // on-screen corner radius at the smallest scale; interpolates to 0 when full (÷scale corrected)
  // subpage body reveal (sequential curtain-roll mask on scroll):
  var RISE_MS    = 520;  // per-element roll-up duration (ms) — ease-out, 400–600 range
  var RISE_STAGGER = 90; // delay between elements that enter together (ms), top→down, 80–120 range
  // magnetic scroll-snap (JS, chdartmaker-style — eases to the nearest snap point after the scroll stops):
  var SNAP_STOP_MS   = 240;   // idle time after the last scroll before snapping (tell a pause from a real stop)
  var SNAP_RANGE_VH  = 0.10;  // only snap when the stop is within ±10% of the viewport height of a point (near it)
  var SNAP_MS        = 400;   // ease-to-point duration (ms) — a short "catch", not a long pull
  // -------------------------------------------------------------------------

  // ---- content ------------------------------------------------------------
  // One entry per data-key on the list items. Placeholder copy — edit here.
  // Real images later: put files at assets/img/work/<key>-hero.jpg and -01/-02/-03.jpg, then set
  //   hero:"assets/img/work/<key>-hero.jpg", shots:["assets/img/work/<key>-01.jpg", …].
  // Leave hero/shots undefined to keep the generated SVG placeholders.
  var WORK_DETAILS = {
    "yakbongji": {
      en: "Yakbongji", title: "약봉지", sub: "처방전을 촬영하면 약 정보를 확인하고,\n복용 시간을 설정해 알림을 받을 수 있는 복약 관리 서비스",
      lead: "처방받은 약의 정보를 확인하기 위해서는 약 이름을 직접 검색하거나 처방전의 작은 글씨를 확인해야 하고, 정해진 시간에 약을 복용하기 위해서는 별도의 알람을 설정해야 합니다.\n약봉지는 이러한 과정을 하나의 경험으로 연결해, 처방전을 촬영하는 것만으로 약 정보를 확인하고 복용 일정까지 관리할 수 있도록 설계했습니다.",
      leadSm: true,   // longer, explanatory lead → smaller body-like size (matches the hero intro), not the big punchy lead
      paras: [],   // body paragraphs removed — the single full-width image below carries this subpage
      caps: ["User Research", "Information Architecture", "Interaction", "Design System"],
      // "좌측 텍스트 / 우측 이미지(또는 영상)" 행들 (medicine_phone 아래). 있으면 렌더, 없으면(다른 키) 아무것도 안 그림.
      // 3행 모두 vid(영상) 사용. vid 없는 행은 IMG[key+"-rowN"] 있으면 그 이미지, 없으면 플레이스홀더로 폴백
      // (medicine_phone이 IMG["yakbongji-3"]로 들어간 방식과 동일한 IMG[key+"-rowN"] 규약).
      // 각 행 = kicker(짧은 라벨) + h(영문 제목, 볼드) + cap(국문 본문) + vid(영상). vid 있으면 영상, 없으면 IMG[key+"-rowN"]/플레이스홀더.
      rows: [
        { h: "처방전 촬영", cap: "처방전을 직접 입력하거나 약 이름을 일일이 검색하는 과정 없이, 처방전을 촬영하는 것만으로 약의 정보를 확인할 수 있습니다. 촬영된 처방 정보를 바탕으로 복용약을 빠르게 확인하고 관리할 수 있도록 복약 경험의 시작 과정을 단순화했습니다.", vid: "assets/video/yakbongji_1.mp4" },
        { h: "복용약 비중 확인", cap: "등록된 복용약을 종류별로 분류하고 비중을 시각화해, 현재 어떤 종류의 약을 주로 복용하고 있는지 한눈에 파악할 수 있습니다. 개별 약의 정보를 확인하는 것을 넘어 전체적인 복용약의 구성을 보다 직관적으로 이해할 수 있도록 했습니다.", vid: "assets/video/yakbongji_2.mp4" },
        { h: "복용 일정 관리", cap: "등록한 약마다 복용해야 하는 시간을 설정하고, 설정한 시간에 맞춰 알림을 받아 복용 일정을 놓치지 않도록 관리할 수 있습니다. 약을 확인하는 과정에서 끝나지 않고 실제 복용 행동까지 자연스럽게 이어질 수 있도록 설계했습니다.", vid: "assets/video/yakbongji_3.mp4" }
      ],
      // "이번 프로젝트는." 통계 카드 블록 (.wd__rows 아래). stats 있는 키만 렌더. 카드 = items 길이만큼(3단 그리드 기준).
      stats: {
        h: "이 프로젝트는",
        items: [
          { v: "Tools", cap: "Figma · Chat GPT · Photoshop" },
          { v: "Duration", cap: "2 weeks · 기여도 100%" },
          { v: "Project Type", cap: "UXUI Redesign - 실무에서 직접 참여했던 프로젝트를 바탕으로, 기존 디자인의 아쉬운 점을 개선하기 위해 개인적으로 진행한 UX/UI 리디자인입니다." }
        ]
      }
    },
    "stac": {
      en: "STAC", title: "STAC", sub: "집중한 시간이 모여,\n함께 하나의 문명을 만들어가는 집중 타이머",
      lead: "STAC은 혼자 기록하는 기존의 집중 타이머에서 벗어나, 전 세계 사용자와 함께 집중 시간을 쌓아가는 서비스입니다. 사용자가 집중한 시간만큼 브릭이 쌓이고, 모두의 브릭이 모일수록 문명이 단계적으로 발전합니다.\n개인의 작은 집중이 하나의 거대한 세계를 만들어가는 경험을 통해 집중에 지속적인 동기를 부여합니다.",
      leadSm: true,   // 약봉지 리드와 동일 크기·굵기(14px/weight 400)
      // role = 큰 Bold 역할 문장, roleDesc = 그 아래 regular 설명(리드와 동일 크기·굵기). 리드 아래에 렌더.
      role: "나의 역할은,\n이 문명을 시각화하는 것.",
      roleDesc: "STAC의 AI 기반 그래픽 디자인을 담당했습니다. 서비스의 핵심 컨셉인 ‘집중을 통해 성장하는 문명’을 시각적으로 전달하기 위해\n캐릭터 디자인부터 10단계의 문명 발전 배경, 단계별 캐릭터 변화, 아이콘까지 서비스 전반의 비주얼 에셋을 제작했습니다.",
      paras: [],   // 본문은 아래 rows로 이동(약봉지 UI와 동일 구조)
      caps: ["Concept", "Character Design", "Style Sheet", "Art Direction"],
      rows: [   // 이미지는 실제 파일 없어 플레이스홀더(교체 시 IMG["stac-rowN"] 또는 vid)
        { h: "캐릭터 디자인", cap: "Z세대가 친근하게 받아들일 수 있는 캐릭터를 중심으로 STAC의 캐릭터를 제작했습니다. 형태와 표정, 컬러를 기획자와 의견을 나누며 문명의 발전을 이끌어나가는 캐릭터를 AI로 제작했습니다.", vid: "assets/video/stac_sketch.mp4" },
        { h: "문명의 발전", cap: "사용자의 집중이 쌓일수록 세계가 발전한다는 서비스 컨셉을 시각적으로 전달하기 위해 총 10단계의 문명 발전 과정을 제작했습니다. 각 문명의 단계에 할당된 브릭이 목표치에 도달하면 배경이 전환되며, 각 문명의 특징이 건축물과 환경에 자연스럽게 드러나도록 시각적 변화를 구성했습니다.", vid: "assets/video/stac_list2.mp4" },
        { h: "움직이는 세계", cap: "영상 제작 AI로 캐릭터와 문명에 움직임을 더했습니다. 캐릭터의 행동과 환경의 변화를 자연스럽게 연결해, 사용자가 자신의 집중으로 실제로 성장하고 있다는 감각을 느낄 수 있도록 모션 그래픽으로 확장했습니다.", vid: "assets/video/stac_list1.mp4" },
        { h: "UI 그래픽 제작", cap: "서비스 내 다양한 기능과 정보를 시각적으로 전달하기 위해 AI를 활용해 UI 아이콘과 그래픽 에셋을 제작했습니다. 캐릭터와 문명에서 제작한 형태와 질감, 분위기를 아이콘에도 일관되게 반영해, 비주얼 컨셉이 자연스럽게 이어지도록 구성했습니다.", vid: "assets/video/stac_list3.mp4" }
      ],
      stats: {   // TODO: Tools·Duration 실제 값으로 교체
        h: "이 프로젝트는",
        items: [
          { v: "Tools", cap: "Nano Banana · Kling · Photoshop" },
          { v: "Duration", cap: "2 months · 기여도 100%" },
          { v: "Project Type", cap: "AI Graphic - AI 기반 그래픽 디자인을 담당했으며, 캐릭터·문명 단계별 변화·UI 아이콘·모션 그래픽을 제작했습니다." }
        ]
      }
    },
    "company-renewal": {
      en: "Company Renewal", title: "회사 웹사이트 리뉴얼", sub: "AI 기술과 기업의 성장, 문화를\n하나의 흐름으로 담아낸 웹사이트 리디자인",
      lead: "재직 당시 회사가 가진 기술 경쟁력과 성장 가능성, 조직 문화를 보다 명확하게 전달하기 위해 웹사이트를 새롭게 구성했습니다.\n서로 다른 성격의 기업 정보를 하나의 일관된 흐름으로 연결하고, 전문성과 혁신적인 이미지를 동시에 전달하는 데 중점을 두었습니다.",
      leadSm: true,   // STAC·약봉지 리드와 동일 크기·굵기(14px/weight 400)
      // 큰 단일 영역(.wd__shot)은 정적 이미지 company_hero.jpg (IMG["company-renewal-3"]). 기존 company_web.mp4(shotVid)에서 교체.
      link: "http://aitom.biz/main/main.php",    // "이번 프로젝트는." 통계 섹션 바로 위에 노출할 실제 사이트 링크(있는 키만 렌더)
      paras: [],
      caps: ["IA / Structure", "Visual System", "Responsive", "Handoff"],
      rows: [
        { h: "핵심 정보의 재구성", cap: "기존 웹사이트의 여러 정보를 사용자가 빠르게 이해할 수 있도록 핵심 사업과 기술 정보를 중심으로 콘텐츠의 우선순위를 재정리했습니다. 주요 메시지와 시각 자료를 함께 배치해 긴 설명을 읽지 않아도 회사가 가진 기술과 서비스의 특징을 직관적으로 파악할 수 있도록 구성했습니다." },
        { h: "정보 탐색 흐름의 설계", cap: "기술과 서비스 소개에서 성과와 글로벌 현황으로 자연스럽게 이어지도록 사용자가 회사를 이해하는 순서에 맞춰 정보 흐름을 설계했습니다. 각각의 콘텐츠를 독립적으로 나열하기보다 스크롤을 따라 회사의 역량과 성장 과정을 단계적으로 이해할 수 있도록 구성했습니다." },
        { h: "정보와 이미지의 균형", cap: "기술과 성과를 전달한 뒤 기업의 가치와 업무 환경을 이미지 중심으로 보여주며, 긴 페이지에서도 사용자가 흐름을 놓치지 않도록 하는것을 고려했습니다. 텍스트와 이미지의 비중을 적절히 조절해 시각적 피로를 줄이고, 기업의 기술력뿐만 아니라 조직이 추구하는 가치와 문화까지 자연스럽게 이해할 수 있도록 구성했습니다." }
      ],
      stats: {   // TODO: Tools·Duration 실제 값으로 교체
        h: "이 프로젝트는",
        items: [
          { v: "Tools", cap: "Photoshop" },
          { v: "Duration", cap: "3 weeks(인덱스 페이지 작업) · 기여도 100%" },
          { v: "Project Type", cap: "In-house Website Renewal - 재직 당시 회사의 브랜드 방향성과 핵심 메시지를 시각적으로 재구성한 공식 웹사이트 리뉴얼 작업입니다." }
        ]
      }
    },
    "maritime": {
      en: "Maritime Institute", title: "해양수산정책기술연구소 사이트", sub: "연구기관의 전문성과 신뢰를\n명확한 정보와 시각적 경험으로 전달하는 웹사이트",
      lead: "해양수산 분야의 전문성과 연구기관의 신뢰도를 직관적으로 전달할 수 있도록 해양수산정책기술연구소의 웹사이트를 디자인했습니다.\n기관의 정보 전달 구조를 명확하게 정리하는 동시에, 이미지와 그래픽 요소를 적극적으로 활용해 일반적인 연구기관 웹사이트의 정적인 인상에서 벗어난 시각적 경험을 구축했습니다.\n\n기관의 신뢰성과 전문성을 유지하면서, 정보 중심의 연구기관 웹사이트에 보다 선명한 시각적 정체성을 더했습니다.\n콘텐츠의 성격에 따라 다양한 레이아웃을 적용하되 공통된 디자인 언어를 유지해, 연구소가 가진 정보와 방향성을 일관된 경험으로 전달할 수 있도록 완성했습니다.",   // 마무리 문단(기존 outro)을 리드 아래에 단락(\n\n=빈 줄) 띄워 배치
      leadSm: true,   // 다른 서브페이지 소개 문구와 동일 크기·굵기(14px/weight 400)
      // 큰 단일 영역(.wd__shot)은 정적 이미지 marine_hero.png (IMG["maritime-3"]). 기존 marine_hero.mp4(shotVid)에서 교체.
      paras: [],
      caps: ["IA / Structure", "Accessibility", "Visual System", "Responsive"],
      rows: [
        { h: "전문성을 시각적 경험으로", cap: "연구기관이 가진 전문성과 신뢰성을 유지하면서도 딱딱하고 정적인 인상을 줄이기 위해 정보와 비주얼이 함께 어우러지는 화면 구성을 설계했습니다. 연구소의 주요 콘텐츠를 명확한 위계로 정리하고, 과감한 이미지 배치와 여백을 활용해 각 섹션이 자연스럽게 이어지는 흐름을 만들었습니다.", vid: "assets/video/marine_list1.mp4" },
        { h: "복잡한 정보를 명확하게", cap: "연혁과 조직도처럼 정보량이 많은 콘텐츠는 단순한 텍스트 나열에서 벗어나 정보 간의 관계와 구조가 한눈에 파악되도록 시각화했습니다. 연혁은 시간의 흐름을 따라 탐색할 수 있는 타임라인으로, 조직도는 각 조직의 관계를 중심으로 재구성해 정보 탐색의 부담을 줄였습니다.", vid: "assets/video/marine_list2.mp4" },
        { h: "하나의 흐름으로 연결된 화면", cap: "각 페이지마다 서로 다른 성격의 정보를 다루면서도 블루 컬러, 곡선형 그래픽, 타이포그래피와 여백 규칙을 일관되게 적용했습니다. 이를 통해 메인 비주얼부터 기관 소개, 연혁, 조직도, CI, 오시는 길까지 흐름이 자연스럽게 연결되도록 구성했습니다.", vid: "assets/video/marine_list3.mp4" }
      ],
      stats: {
        h: "이 프로젝트는",
        items: [
          { v: "Tools", cap: "Photoshop" },
          { v: "Duration", cap: "3 weeks(인덱스 페이지 작업) · 기여도 100%" },
          { v: "Project Type", cap: "Website Design - 연구기관의 전문성과 신뢰도를 유지하면서, 해양수산 분야의 정체성을 시각적으로 전달하기 위해 진행한 웹사이트 디자인 프로젝트입니다." }
        ]
      }
    },
    "indie-film": {
      en: "Indie Film", title: "가상의 독립 영화 배급 사이트", sub: "코드로 구현한 독립 영화 배급 플랫폼 프로토타입",
      lead: "디자인을 실제 동작하는 웹으로 옮겨, 상영 정보·예매·큐레이션이 이어지는 배급 사이트를 프로토타입으로 만들었습니다.",
      paras: [
        "AI 페어 코딩으로 아이디어를 곧바로 화면으로 검증하며, 스크롤 인터랙션과 전환을 붙여 감상 경험 자체를 설계했습니다.",
        "디자인 토큰과 컴포넌트를 코드로 정리해, 작품이 늘어나도 같은 규칙 위에서 페이지가 찍혀 나오도록 했습니다."
      ],
      caps: ["Prototyping", "Interaction", "Front-end", "Design System"]
    }
  };
  // -------------------------------------------------------------------------

  var reduce = matchMedia("(prefers-reduced-motion:reduce)").matches;
  var items = [].slice.call(document.querySelectorAll(".wbig__item[data-key]"));
  if (!items.length) return;

  var root = document.documentElement, body = document.body;

  // ---- generative placeholders (abstract "render": gradient-mesh blobs + turbulence grain + blur) ----
  // Network image fetch (Unsplash/Pexels/picsum) is blocked by this environment's egress proxy, so the
  // fallback is generated inline as an SVG data URI — no external services, deterministic per key. A dark
  // base (#14161a) + per-item accent keeps a crisp rectangle edge on the cool-grey (#ccd2d8) WORK page.
  // feTurbulence gives real film-like grain; heavy feGaussianBlur melts the accent blobs into a mesh.
  function esc(s) { return String(s).replace(/[<>&]/g, function (c) { return c === "<" ? "&lt;" : c === ">" ? "&gt;" : "&amp;"; }); }
  function svgURI(inner) { return "data:image/svg+xml," + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 900" preserveAspectRatio="xMidYMid slice">' + inner + "</svg>"); }
  function rng(seed) { var s = seed >>> 0; return function () { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }
  function hash(str) { var h = 2166136261; for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
  function tag(t) { return '<text x="70" y="838" font-family="ui-monospace,monospace" font-size="24" letter-spacing="6" fill="rgba(233,233,230,.34)">' + esc(t) + "</text>"; }
  // per-item accent palettes (dark→bright) + a short corner tag
  var ART = {
    "yakbongji":       { cols: ["#123d3a", "#1f8f88", "#39d3c7"], tag: "UX / UI" },       // teal
    "stac":            { cols: ["#2a1740", "#7d43c9", "#c552b4"], tag: "AI · GRAPHIC" },  // violet→magenta
    "company-renewal": { cols: ["#0f2740", "#2f6fc9", "#43b6c9"], tag: "WEB" },           // blue
    "maritime":        { cols: ["#0f2a2a", "#1f7f6a", "#37b083"], tag: "WEB" },           // green-teal
    "indie-film":      { cols: ["#2a1810", "#c05a3a", "#e0a33a"], tag: "CODE · VIBE" }    // amber
  };
  function artwork(seed, cols, tg) {
    var r = rng(seed), blobs = "";
    for (var i = 0; i < 6; i++) {
      var cx = (r() * 1900 - 150) | 0, cy = (r() * 1200 - 150) | 0, rad = (340 + r() * 560) | 0,
          col = cols[(r() * cols.length) | 0], op = (0.5 + r() * 0.4).toFixed(2);
      blobs += '<circle cx="' + cx + '" cy="' + cy + '" r="' + rad + '" fill="' + col + '" opacity="' + op + '"/>';
    }
    var defs = "<defs>" +
      '<filter id="mesh" x="-25%" y="-25%" width="150%" height="150%"><feGaussianBlur stdDeviation="120"/></filter>' +
      '<filter id="grain"><feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="' + (seed % 97) + '" stitchTiles="stitch"/><feColorMatrix type="saturate" values="0"/></filter>' +
      '<radialGradient id="vig" cx="50%" cy="40%" r="78%"><stop offset="52%" stop-color="#000" stop-opacity="0"/><stop offset="100%" stop-color="#000" stop-opacity="0.55"/></radialGradient>' +
      "</defs>";
    return defs +
      '<rect width="1600" height="900" fill="#14161a"/>' +
      '<g filter="url(#mesh)">' + blobs + "</g>" +
      '<rect width="1600" height="900" filter="url(#grain)" opacity="0.10"/>' +   // film grain
      '<rect width="1600" height="900" fill="url(#vig)"/>' +                       // vignette for depth
      tag(tg);
  }
  // real image override: drop a file at assets/img/work/<key>.jpg and add it to IMG below; it wins.
  // Recommended: 1600×900 (16:9) or larger, JPG q≈75, < ~300KB, subject safe-framed for cover-crop.
  var IMG = {
    "yakbongji-3": "assets/img/medicine_phone.jpg",   // 하단 대형 이미지(.wd__shot) 실사진 override
    "stac-3": "assets/img/stac_phone.jpg",            // STAC 대형 이미지(.wd__shot)
    // 회사 웹사이트 리뉴얼 — 대형 단일은 company_web.mp4(shotVid), 텍스트+이미지 행은 위→아래 순서로 company_list_1~3
    "company-renewal-3": "assets/img/company_hero.jpg",
    "company-renewal-row1": "assets/img/company_list_1.jpg",
    "company-renewal-row2": "assets/img/company_list_2.jpg",
    "company-renewal-row3": "assets/img/company_list_3.jpg",
    // 해양수산 — 대형 단일(.wd__shot)은 marine_hero.jpg(정적 이미지, 원본 png를 경량화). 행(3)은 marine_list1~3.mp4 영상(rows[].vid), 아래 jpg는 그 poster
    "maritime-3": "assets/img/marine_hero.jpg",
    "maritime-row1": "assets/img/marine_list1.jpg",
    "maritime-row2": "assets/img/marine_list2.jpg",
    "maritime-row3": "assets/img/marine_list3.jpg"
  };
  // Header VIDEO override: drop a file at assets/video/<key>-hero.mp4 (see assets/video/README.md) and map it
  // here. When present, a muted/looping <video> covers the settled subpage hero (.wd__hero2) and plays while
  // the subpage is open; imageFor(key) is still the poster/fallback and the FLIP expand stays on the image.
  // A key's hero clip is either a single src, or { d:<landscape 16:9>, m:<portrait 9:16 for mobile> }. videoSrc()
  // picks the portrait variant on mobile-width viewports (the 16:9 hero would otherwise crop hard on a phone).
  var VIDEO = {
    "yakbongji": { d: "assets/video/yakbongji-hero.mp4", m: "assets/video/yakbongji-hero_9x16.mp4" },
    "stac": { d: "assets/video/stac-hero.mp4", m: "assets/video/stac-hero_9x16.mp4" },
    "company-renewal": "assets/video/company_hero.mp4",
    "maritime": "assets/video/marine_hero_2.mp4"
  };
  var mqVideoMobile = matchMedia("(max-width:820px)");   // same "mobile" breakpoint the subpage CSS uses
  function videoSrc(key) {
    var v = VIDEO[key]; if (!v) return "";
    if (typeof v === "string") return v;
    return (mqVideoMobile.matches && v.m) ? v.m : (v.d || "");
  }
  // solid-black placeholder — for video keys the FLIP expand and the settled hero read BLACK until the video is
  // fully open and starts playing (so the growing rectangle is black, then the video appears).
  var BLACK = "data:image/svg+xml,%3Csvg%20xmlns='http://www.w3.org/2000/svg'%20width='2'%20height='2'%3E%3Crect%20width='2'%20height='2'%20fill='%23000'/%3E%3C/svg%3E";
  function imageFor(key) {
    if (IMG[key]) return IMG[key];
    var a = ART[key] || ART["company-renewal"];
    return svgURI(artwork(hash(key), a.cols, a.tag));
  }
  // preload so the expand never flashes (data URIs decode instantly; real JPGs get cached up front).
  function preloadImages() { items.forEach(function (it) { var im = new Image(); im.src = imageFor(it.getAttribute("data-key")); }); }

  // ---- overlay DOM (built once, reused) -----------------------------------
  var overlay = document.createElement("div");
  overlay.id = "workOverlay";
  overlay.setAttribute("role", "dialog");
  overlay.setAttribute("aria-modal", "true");
  overlay.setAttribute("aria-hidden", "true");
  overlay.innerHTML =
    '<div class="wd__surface"><div class="wd__hero"></div><div class="wd__scrim"></div></div>' +
    '<div class="wd__content" aria-hidden="true">' +
      '<div class="wd__stage">' +                                                // bounds the sticky title's pin range
        '<div class="wd__hero2"><video class="wd__hero-vid" muted loop playsinline preload="metadata" aria-hidden="true"></video>' +
          '<span class="wd__hero-note">*해당 영상은 AI로 제작했습니다.</span></div>' +   // 영상 히어로(.has-video)일 때만 우측 하단에 표시
        '<div class="wd__titles"><h2 class="wd__ttl" tabindex="-1"></h2><p class="wd__ttl-sub"></p></div>' + // title + description; both pin & sweep
      '</div>' +
      '<div class="wd__page"><div class="wd__inner">' +
        '<div class="wd__body"><div class="wd__text"></div></div>' +
        '<div class="wd__grid"></div>' +
        '<div class="wd__mid"></div>' +                                        // 큰 이미지 아래 role/roleDesc 문단 (있는 키만)
        '<div class="wd__rows"></div>' +                                       // "좌측 텍스트 / 우측 이미지" 행들 (rows 있는 키만)
        '<div class="wd__outro"></div>' +                                      // rows 아래 마무리 문단 (outro 있는 키만)
        '<div class="wd__link"></div>' +                                       // 실제 사이트 링크 — stats 바로 위 (link 있는 키만)
        '<div class="wd__stats"></div>' +                                      // "이번 프로젝트는." 통계 카드 블록 (stats 있는 키만)
        '<div class="wd__more"></div>' +                                       // "OTHER WORK" list (built per item)
        '<canvas class="wd__strip" aria-hidden="true"></canvas>' +             // 하단 ASCII 스트립 — WORK 섹션 #strip과 동일한 churn+shimmer(일렬 반짝임)
      '</div></div>' +
    '</div>' +
    // logo close-control: the button itself is mix-blend-difference (glyph-shaped inversion of the content
    // behind it), plus a SEPARATE white element on top, JS-clipped to the hero image (crisp white). See CSS.
    '<button class="wd__logo" type="button" aria-label="상세 닫기 — 목록으로">HWANG HYESEON<i class="wd__logo-star">*</i></button>' +
    '<span class="wd__logo-img" aria-hidden="true">HWANG HYESEON<i class="wd__logo-star">*</i></span>';
  body.appendChild(overlay);

  var surface = overlay.querySelector(".wd__surface"),
      hero    = overlay.querySelector(".wd__hero"),
      content = overlay.querySelector(".wd__content"),
      stage   = overlay.querySelector(".wd__stage"),
      hero2   = overlay.querySelector(".wd__hero2"),
      heroVid = overlay.querySelector(".wd__hero-vid"),
      titles  = overlay.querySelector(".wd__titles"),
      pageEl  = overlay.querySelector(".wd__page"),
      elTtl   = overlay.querySelector(".wd__ttl"),
      elSubTtl = overlay.querySelector(".wd__ttl-sub"),
      elText  = overlay.querySelector(".wd__text"),
      elGrid  = overlay.querySelector(".wd__grid"),
      elMid   = overlay.querySelector(".wd__mid"),
      elRows  = overlay.querySelector(".wd__rows"),
      elOutro = overlay.querySelector(".wd__outro"),
      elLink  = overlay.querySelector(".wd__link"),
      elStats = overlay.querySelector(".wd__stats"),
      elMore  = overlay.querySelector(".wd__more"),
      stripCv = overlay.querySelector(".wd__strip"),
      btnLogo = overlay.querySelector(".wd__logo"),
      logoImg = overlay.querySelector(".wd__logo-img");

  var LOGO_HIDDEN = "inset(0 0 100% 0)";   // image clip that shows nothing (logo reads via the blend button)
  // If the browser can't decode the clip (missing codec / network), drop the video layer so the hero's
  // background image (poster) shows instead of a black box.
  heroVid.addEventListener("error", function () { hero2.classList.remove("has-video"); });

  function riseInner(text) { return '<span class="wd-rise__i">' + esc(text).replace(/\n/g, "<br>") + "</span>"; }   // \n → line break (e.g. a two-line lead)

  // Snapshot the WORK list's display text once, robust to work-list.js having already wrapped .wbig__en in
  // a 2-copy curtain track (read the first .wr__copy, else the plain text). Used to rebuild the same rows
  // in the subpage "OTHER WORK" list without duplicating markup.
  var LIST = items.map(function (it) {
    var en = it.querySelector(".wbig__en"), copy = en && en.querySelector(".wr__copy");
    var ko = it.querySelector(".wbig__ko");
    return {
      key: it.getAttribute("data-key"),
      big: ((copy ? copy.textContent : (en ? en.textContent : "")) || "").trim(),
      ko:  (ko ? ko.textContent : "").trim()
    };
  });
  // Build the "OTHER WORK" list for the given active key (every row except the current one). Reuses the
  // WORK section's .wbig classes (styling + hover spotlight are shared CSS); rows switch content in place.
  function buildMore(activeK) {
    var rows = LIST.filter(function (e) { return e.key !== activeK; });
    elMore.innerHTML = '<div class="wbig">' +   // "OTHER WORK" label text removed (list itself unchanged)
      rows.map(function (e) {
        return '<div class="wbig__item" role="button" tabindex="0" data-key="' + e.key + '">' +
          '<span class="wbig__en">' + esc(e.big) + '</span>' +
          '<span class="wbig__ko">' + esc(e.ko) + '</span></div>';
      }).join("") + "</div>";
    [].slice.call(elMore.querySelectorAll(".wbig__item")).forEach(function (node) {
      var k = node.getAttribute("data-key");
      node.addEventListener("click", function (ev) { switchTo(k, ev, node); });                 // expand from the click point
      node.addEventListener("keydown", function (ev) { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); switchTo(k, null, node); } });   // no coords → row centre
      if (window.WorkListCurtain) window.WorkListCurtain(node);   // same hover curtain as the main list
    });
  }

  // ---- header video (optional per key) ------------------------------------
  // Point the hero <video> at this key's clip (or clear it), toggling .has-video on the hero so the CSS shows
  // or hides the layer. Poster = the placeholder/real image, so nothing flashes before the first frame. play()
  // is deferred to playHeroVideo() (called once the hero is actually on screen).
  function setHeroVideo(key, poster) {
    var src = videoSrc(key);
    if (heroVid.getAttribute("poster") !== poster) heroVid.setAttribute("poster", poster);
    if (src) {
      if (heroVid.getAttribute("src") !== src) { heroVid.setAttribute("src", src); heroVid.load(); }
      hero2.classList.add("has-video");
    } else {
      hero2.classList.remove("has-video");
      heroVid.pause(); heroVid.removeAttribute("src"); heroVid.load();
    }
  }
  function playHeroVideo() {
    if (!hero2.classList.contains("has-video")) return;
    try { heroVid.currentTime = 0; } catch (e) {}
    var p = heroVid.play(); if (p && p.catch) p.catch(function () {});   // autoplay may be refused → poster stands in
  }
  function stopHeroVideo() { try { heroVid.pause(); } catch (e) {} }
  // If the viewport crosses the mobile breakpoint while a video hero is open, swap to the matching
  // orientation's clip. setHeroVideo only reloads when the resolved src actually changes, so this is cheap.
  (mqVideoMobile.addEventListener ? mqVideoMobile.addEventListener("change", onVideoMQ) : mqVideoMobile.addListener(onVideoMQ));
  function onVideoMQ() {
    if (isOpen && activeKey && VIDEO[activeKey]) { setHeroVideo(activeKey, BLACK); if (content.getAttribute("aria-hidden") === "false") playHeroVideo(); }
  }
  // FLIP expand surface background for a key: solid BLACK for video keys (the growing rectangle stays black until
  // the video is fully open), the item image otherwise.
  function setFlipBg(key) {
    if (VIDEO[key]) { heroBgBlack(hero); }
    else { hero.style.backgroundColor = ""; hero.style.backgroundImage = "url('" + imageFor(key) + "')"; }
  }
  function heroBgBlack(el) { el.style.backgroundColor = "#000"; el.style.backgroundImage = "none"; }
  function heroBgImage(el, url) { el.style.backgroundColor = ""; el.style.backgroundImage = "url('" + url + "')"; }

  // ---- stats-card WebGL (same Neuro Noise shader as the WORK bg / menu) ----
  // One ShaderBG instance per .wd__stat-fx canvas. Light-grey palette (= nav-menu.js FX_LIGHT) so it reads as a
  // subtle moving texture on the light cards. autoPauseOnOverlay:false (the "work:overlay" open event must NOT
  // pause these — we drive pause/resume with the overlay lifecycle, like the menu's navFx). Created paused;
  // resumeStatFx() on show/switch, pauseStatFx() on close, and rebuilt (old disposed) on every populate.
  var STAT_FX = { colors: [[0.800, 0.824, 0.847], [0.737, 0.765, 0.796], [0.682, 0.710, 0.741], [0.624, 0.651, 0.682]], colorCount: 4, seed: 5.0, grain: 0.04, saturation: 1.0, vignette: 0.0 };
  var statFx = [];
  function disposeStatFx() { for (var i = 0; i < statFx.length; i++) { try { statFx[i].dispose(); } catch (e) {} } statFx = []; }
  function buildStatFx() {
    disposeStatFx();
    if (!window.ShaderBG) return;   // no WebGL / script → cards keep their CSS color-mix background
    var cvs = elStats.querySelectorAll(".wd__stat-fx");
    for (var i = 0; i < cvs.length; i++) {
      var fx = window.ShaderBG.create(cvs[i], {
        autoPauseOnOverlay: false, perfLabel: "statfx",
        colors: STAT_FX.colors, colorCount: STAT_FX.colorCount, seed: STAT_FX.seed + i, grain: STAT_FX.grain, saturation: STAT_FX.saturation, vignette: STAT_FX.vignette
      });
      fx.pause();                   // created paused; shown on resumeStatFx()
      statFx.push(fx);
    }
  }
  function resumeStatFx() { for (var i = 0; i < statFx.length; i++) { try { statFx[i].resume(); } catch (e) {} } }
  function pauseStatFx() { for (var i = 0; i < statFx.length; i++) { try { statFx[i].pause(); } catch (e) {} } }

  // ---- subpage bottom ASCII strip (footer) --------------------------------
  // A single row of monospace ASCII glyphs pinned to the FOOT of the subpage (below the OTHER WORK list),
  // dark ink on the light page — same "일렬 반짝임" as the WORK section's #strip: each slot fast-swaps a random
  // CODE glyph (churn) and its alpha shimmers, never blinking fully out. Self-contained (own canvas + rAF),
  // started in showPage / stopped in hidePage (paused while the overlay is closed). Static under reduced-motion.
  var STRIP_CODE = ['0','1','/','\\','<','>','{','}','(',')','=','+','-','*','#','$','%','&','|',';',':','.','x','?','!','^','~'];
  var STRIP_INK = (getComputedStyle(root).getPropertyValue("--work-ink") || "#141414").trim() || "#141414";
  var STRIP_MONO = (getComputedStyle(root).getPropertyValue("--mono") || "ui-monospace,monospace").trim() || "ui-monospace,monospace";
  var STRIP_GAP = 1.10, STRIP_GAP_MOB = 1.80, STRIP_BOLD = 0.3;                 // slot spacing (× glyph width) / faux-bold
  var STRIP_CHURN_MIN = 60, STRIP_CHURN_MAX = 260;                             // fast char-swap period (ms) — the flicker
  var STRIP_SHIM_SPEED = 0.012, STRIP_SHIM_AMP = 0.26, STRIP_SHIM_BASE = 0.94; // gentle always-on alpha wobble
  var stripCtx = stripCv ? stripCv.getContext("2d") : null;
  var stripGlyphs = [], stripW = 0, stripH = 0, stripFS = 8, stripRaf = 0, stripOn = false;
  function stripPick() { return STRIP_CODE[(Math.random() * STRIP_CODE.length) | 0]; }
  function stripBuild() {
    if (!stripCtx) return;
    // 풀 블리드: <canvas>는 대체 요소라 CSS width:auto가 고유 폭으로 잡히므로, 페이지 전체 폭(.wd__page clientWidth
    // = 뷰포트 폭 − 스크롤바, 좌우 --gutter 포함)을 JS로 명시 지정. CSS의 margin-inline:-gutter가 좌측 거터만큼 당겨
    // 화면 좌우 끝까지 채운다. glyph 레이아웃도 이 폭 기준.
    var cssW = (pageEl && pageEl.clientWidth) || stripCv.clientWidth || 0; if (!cssW) return;
    var dpr = Math.min(2, window.devicePixelRatio || 1), mob = window.innerWidth <= 640;
    stripFS = Math.max(6, Math.min(9, cssW / 170)) * (mob ? 1.22 : 1);
    stripW = cssW; stripH = Math.round(stripFS * 2);
    stripCv.style.width = cssW + "px";
    stripCv.style.height = stripH + "px";
    stripCv.width = Math.round(cssW * dpr); stripCv.height = Math.round(stripH * dpr);
    stripCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    stripCtx.textAlign = "center"; stripCtx.textBaseline = "middle"; stripCtx.lineJoin = "round";
    stripCtx.font = stripFS.toFixed(1) + "px " + STRIP_MONO;
    var charW = stripCtx.measureText("0").width || stripFS * 0.6;
    // 글리프 중심을 밴드 하단 쪽(바닥에서 ~0.95×FS 위)에 둬 화면 맨 아래에 밀착 — WORK strip의 landY(FS×0.5 above bottom)와 유사
    var gap = charW * (mob ? STRIP_GAP_MOB : STRIP_GAP), slots = Math.max(1, Math.floor(cssW / gap)), y = stripH - stripFS * 0.95;
    stripGlyphs = [];
    for (var s = 0; s < slots; s++) stripGlyphs.push({ x: (s + 0.5) * (cssW / slots), y: y, ch: stripPick(), swapAt: 0, sway: Math.random() * 6.283 });
  }
  function stripDraw(t) {
    if (!stripCtx) return;
    stripCtx.clearRect(0, 0, stripW, stripH);
    stripCtx.fillStyle = STRIP_INK; stripCtx.strokeStyle = STRIP_INK; stripCtx.lineWidth = STRIP_BOLD;
    for (var i = 0; i < stripGlyphs.length; i++) {
      var p = stripGlyphs[i];
      var a = reduce ? STRIP_SHIM_BASE : STRIP_SHIM_BASE + Math.sin(t * STRIP_SHIM_SPEED + p.sway) * STRIP_SHIM_AMP;
      if (a <= 0.03) continue; if (a > 1) a = 1;
      if (!reduce && t > p.swapAt) { p.ch = stripPick(); p.swapAt = t + STRIP_CHURN_MIN + Math.random() * (STRIP_CHURN_MAX - STRIP_CHURN_MIN); }
      stripCtx.globalAlpha = a;
      stripCtx.fillText(p.ch, p.x, p.y);
      stripCtx.strokeText(p.ch, p.x, p.y);
    }
    stripCtx.globalAlpha = 1;
  }
  function stripFrame(t) { stripRaf = 0; if (!stripOn) return; stripDraw(t); if (!reduce) stripRaf = requestAnimationFrame(stripFrame); }
  function stripStart() { if (!stripCtx) return; stripBuild(); stripOn = true; if (reduce) { stripDraw(performance.now()); return; } if (!stripRaf) stripRaf = requestAnimationFrame(stripFrame); }
  function stripStop() { stripOn = false; if (stripRaf) { cancelAnimationFrame(stripRaf); stripRaf = 0; } }

  function populate(key) {
    var d = WORK_DETAILS[key]; if (!d) return;
    var img = imageFor(key);
    var a = ART[key] || ART["company-renewal"];
    // hero title block (Korean title + description) — both carry the white→ink scroll mask (updateMask)
    elTtl.textContent = d.title || d.en || "";
    elSubTtl.innerHTML = esc(d.sub || "").replace(/\n/g, "<br>");   // \n → line breaks (e.g. a 3-line description)
    titles.classList.toggle("no-invert", d.invertTitle === false);  // opt out of difference → white→ink mask (see CSS/updateMask)
    elText.innerHTML = (d.lead ? '<p class="wd__lead' + (d.leadSm ? " wd__lead--sm" : "") + ' wd-rise">' + riseInner(d.lead) + "</p>" : "") +
      (d.paras || []).map(function (p) { return '<p class="wd__p wd-rise">' + riseInner(p) + "</p>"; }).join("");
    // FLIP surface + settled hero: BLACK for video keys (rectangle grows black → video plays once fully open),
    // the item image otherwise. The video (if any) overlays the settled hero and plays in showPage/swapContent.
    setFlipBg(key);                                         // the expanding rectangle
    if (VIDEO[key]) heroBgBlack(hero2); else heroBgImage(hero2, img);
    setHeroVideo(key, VIDEO[key] ? BLACK : img);            // poster = black for video keys → no image flash before play
    // 큰 단일 이미지(.wd__shot, 16/9 풀너비). d.shotVid 있으면 영상(자동재생·무음·루프·인라인), 없으면 IMG[key+"-3"]/플레이스홀더.
    var shotSrc = IMG[key + "-3"] || svgURI(artwork(hash(key + 2), a.cols, a.tag));
    elGrid.innerHTML = '<div class="wd__shot">' + (d.shotVid
      ? '<video class="wd__row-media" muted loop playsinline autoplay preload="metadata" poster="' + shotSrc + '"><source src="' + d.shotVid + '" type="video/mp4"></video>'
      : '<img class="wd__row-media" alt="" loading="lazy" decoding="async" src="' + shotSrc + '">') + "</div>";
    // 큰 이미지(.wd__grid) 아래: 큰 Bold 역할 문장(role) + regular 설명(roleDesc, 리드와 동일한 .wd__lead--sm). 있는 키만, 없으면 비움.
    elMid.innerHTML = (d.role ? '<p class="wd__role wd-rise">' + riseInner(d.role) + "</p>" : "") +
      (d.roleDesc ? '<p class="wd__lead wd__lead--sm wd-rise">' + riseInner(d.roleDesc) + "</p>" : "");
    // "좌측 텍스트 / 우측 이미지" 행들 — d.rows 있는 키만 렌더, 없으면 빈 문자열(switchTo로 다른 키로 가도 이전 행 안 남음).
    // 헤드라인·캡션·이미지를 각각 .wd-rise + riseInner(<span class="wd-rise__i">)로 감싸 순차 등장(setupReveal)에 편승.
    // 이미지: 실제 파일 없으므로 기존 플레이스홀더 생성기 재사용. 교체 시 IMG[key+"-rowN"]에 경로 등록(IMG[key+"-3"]와 동일 규약).
    elRows.innerHTML = (d.rows || []).map(function (r, i) {
      var rimg = IMG[key + "-row" + (i + 1)] || svgURI(artwork(hash(key + "row" + i), a.cols, a.tag));
      // r.vid 있으면 영상(자동재생·무음·루프·인라인), 없으면 이미지. poster=플레이스홀더 → 디코드 전 빈 박스 방지.
      var media = r.vid
        ? '<video class="wd__row-media" muted loop playsinline autoplay preload="metadata" poster="' + rimg + '"><source src="' + r.vid + '" type="video/mp4"></video>'
        : '<img class="wd__row-media" alt="" loading="lazy" decoding="async" src="' + rimg + '">';
      return '<div class="wd__row">' +
          '<div class="wd__row-text">' +
            (r.kicker ? '<p class="wd__row-kicker wd-rise">' + riseInner(r.kicker) + "</p>" : "") +
            '<h3 class="wd__row-h wd-rise">' + riseInner(r.h) + "</h3>" +
            '<p class="wd__row-cap wd-rise">' + riseInner(r.cap) + "</p>" +
          "</div>" +
          '<figure class="wd__row-fig wd-rise"><span class="wd-rise__i">' + media + "</span></figure>" +
        "</div>";
    }).join("");
    // rows 아래 마무리 문단(outro) — 리드와 동일한 .wd__lead--sm 크기·굵기. 있는 키만, 없으면 비움.
    elOutro.innerHTML = d.outro ? '<p class="wd__lead wd__lead--sm wd-rise">' + riseInner(d.outro) + "</p>" : "";
    // 실제 사이트 링크 — "이번 프로젝트는." 통계 섹션 바로 위. d.link 있는 키만 렌더(없으면 :empty → 마진 collapse).
    // .wd-rise+내부 .wd-rise__i로 다른 요소와 동일하게 순차 등장. 외부 사이트라 새 탭(target=_blank, noopener).
    elLink.innerHTML = !d.link ? "" :
      '<span class="wd-rise__i"><a class="wd__link-a" href="' + esc(d.link) + '" target="_blank" rel="noopener noreferrer">' +
        '<span class="wd__link-url">VIEW WEBSITE</span>' +
        '<span class="wd__link-arrow" aria-hidden="true">↗</span>' +
      "</a></span>";
    // "이번 프로젝트는." 통계 카드 — d.stats 있는 키만, 없으면 빈 문자열(switchTo로 넘어가도 이전 내용 안 남음).
    // 헤드라인은 .wd-rise+riseInner. 카드는 .wd-rise(카드=마스크/배경) + 내부 .wd-rise__i(height:100% flex space-between)로,
    // .wd__row-fig와 동일하게 큰 요소 이동량을 CSS에서 40%로 낮춘다. 카드 수 = items 길이(3단 그리드 기준; 개수≠3이면 CSS 그리드 조정 필요).
    // 카드 안에 canvas.wd__stat-fx(WORK/메뉴와 같은 Neuro Noise 셰이더) — 텍스트(.wd-rise__i)는 그 위(z-index).
    elStats.innerHTML = !d.stats ? "" : '<h3 class="wd__stats-h wd-rise">' + riseInner(d.stats.h) + "</h3>" +
      '<div class="wd__stats-grid">' + (d.stats.items || []).map(function (it) {
        return '<div class="wd__stat wd-rise"><canvas class="wd__stat-fx" aria-hidden="true"></canvas><span class="wd-rise__i">' +
            '<span class="wd__stat-v">' + esc(it.v) + "</span>" +
            '<span class="wd__stat-cap">' + esc(it.cap) + "</span>" +
          "</span></div>";
      }).join("") + "</div>";
    buildStatFx();    // (re)mount the card shaders — disposes any previous instances first
    buildMore(key);   // "OTHER WORK" list (everything but this item)
  }

  // ---- animation (single rAF tween, reversible) ---------------------------
  // Expand from a 0-size POINT at the click coords to the full viewport, keeping the viewport aspect
  // ratio throughout: the surface is fixed inset:0 (viewport-sized) and we UNIFORMLY scale it 0→1 about
  // the click point (transform-origin, set per open). Uniform scale keeps the image proportional — no
  // inverse correction needed. Close reverses the same tween back to the point.
  var ox = 0, oy = 0, p = 0, raf = 0, tFrom = 0, tTo = 0, tStart = 0, tDur = 0, tEase = EASE_OPEN, tDone = null;

  function applyFrame(pr) {
    var s = pr < 0.0001 ? 0.0001 : pr;                 // avoid an exact scale(0) frame
    surface.style.transform = "scale(" + s.toFixed(5) + ")";
    // border-radius rides the scale, so divide by s to keep the ON-SCREEN radius = visR (no ballooning).
    // visR itself eases RADIUS_PX → 0 across the expand, so it's slightly round while small, square when full.
    var visR = (1 - pr) * RADIUS_PX;
    surface.style.borderRadius = (visR / s).toFixed(2) + "px";
    // detail content (title/body/caps/grid) stays hidden this step — reveal is deferred to the next step.
  }
  function tick(now) {
    var e = tDur <= 0 ? 1 : (now - tStart) / tDur; if (e > 1) e = 1;
    p = tFrom + (tTo - tFrom) * tEase(e);
    applyFrame(p);
    if (e < 1) raf = requestAnimationFrame(tick);
    else { raf = 0; p = tTo; if (tDone) { var d = tDone; tDone = null; d(); } }
  }
  function tweenTo(target, dur, ease, done) {
    if (raf) { cancelAnimationFrame(raf); raf = 0; }
    tFrom = p; tTo = target; tStart = performance.now(); tDur = dur; tEase = ease; tDone = done;
    raf = requestAnimationFrame(tick);
  }

  // ---- scroll lock (position-preserving) ----------------------------------
  var savedScroll = 0;
  // block page scroll on touch, but ALLOW scrolling inside the detail content (its own overflow area).
  function blockTouch(e) { if (content.contains(e.target)) return; e.preventDefault(); }
  function lockScroll() {
    savedScroll = window.scrollY || window.pageYOffset || 0;
    body.style.top = (-savedScroll) + "px";
    body.classList.add("wd-lock");
    document.addEventListener("touchmove", blockTouch, { passive: false });
  }
  function unlockScroll() {
    var y = savedScroll;
    document.removeEventListener("touchmove", blockTouch, { passive: false });
    body.classList.remove("wd-lock");
    body.style.top = "";
    // Restore INSTANTLY: html{scroll-behavior:smooth} would otherwise animate scrollTo(y) from 0 and
    // that animation gets interrupted (by focus()/late history restore) and strands the page at the top.
    var prevSB = root.style.scrollBehavior;
    root.style.scrollBehavior = "auto";
    window.scrollTo(0, y);
    // re-assert next frame in case the browser restores the popped entry's own (0) scroll after popstate.
    requestAnimationFrame(function () { window.scrollTo(0, y); root.style.scrollBehavior = prevSB; });
  }

  // ---- focus trap ---------------------------------------------------------
  var lastFocus = null;
  function focusables() {
    return [].slice.call(overlay.querySelectorAll('button,[href],[tabindex]:not([tabindex="-1"])'))
      .filter(function (el) { return el.offsetParent !== null || el === btnLogo; });
  }
  function onKeydown(e) {
    if (e.key === "Escape") { e.preventDefault(); requestClose(); return; }
    if (e.key !== "Tab") return;
    var f = focusables(); if (!f.length) return;
    var first = f[0], last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }

  // ---- detail subpage: reveal after expand + scroll mask ------------------
  // The title uses a background-clip:text gradient hard-stopped at --cut. On scroll we move --cut to the
  // image's on-screen bottom edge, so the part of the glyphs still over the image is white and the part
  // below the image boundary (now over the grey page) is ink. The logo flips ink once the hero scrolls past.
  var maskRaf = 0;
  // Set the white→ink mask boundary on one element: --cut = px from the element's top down to the image's
  // on-screen bottom edge (clamped to the element height) → white above it, ink below.
  function setCut(el, imgBottom) {
    var r = el.getBoundingClientRect(), cut = imgBottom - r.top;
    if (cut < 0) cut = 0; else if (cut > r.height) cut = r.height;
    el.style.setProperty("--cut", cut.toFixed(1) + "px");
  }
  function updateMask() {
    if (!isOpen) return;
    var hb = hero2.getBoundingClientRect();
    // default title inverts the hero via mix-blend-mode:difference (no --cut needed). Only the .no-invert
    // opt-out (invertTitle:false) uses the white→ink gradient mask, which needs --cut tracked per scroll.
    if (titles.classList.contains("no-invert")) {
      setCut(elTtl, hb.bottom);     // big title
      setCut(elSubTtl, hb.bottom);  // its description below — same mask
    }
    updateLogoMask(hb);             // logo's white-over-hero clip is always JS-driven
  }
  // Logo mask: whiten the part of the logo that overlaps any DARK element behind it. For each target we
  // intersect its on-screen rect with the logo box (2D — so a short list title covering only the left of
  // the logo whitens only that part) and clip one pooled white layer to that overlap. Targets:
  //   · hero image (.wd__hero2) — a dark region filling the width from the top down to its bottom edge
  //   · subpage title (.wd__ttl) — big uppercase, cap-top→baseline glyph band
  //   · OTHER WORK list big text (.wbig__en) — the case in the report; glyph band (Korean fills more of
  //     the box than Latin caps → a smaller ascent inset)
  // rAF-throttled via onContentScroll; off-screen targets are skipped before the intersection.
  // The body/title/list inversion is handled per-pixel by the .wd__logo button's own mix-blend-mode (CSS,
  // no JS). All JS does is clip the crisp-white .wd__logo-img element to the hero image's rectangle: the
  // image is full-width, so the clip is a vertical band from the logo top down to the image's bottom edge.
  function updateLogoMask(hb) {
    var b = btnLogo.getBoundingClientRect(), lc = hb.bottom - b.top;
    logoImg.style.clipPath = lc <= 0 ? LOGO_HIDDEN : lc >= b.height ? "inset(0)" : "inset(0 0 " + (b.height - lc).toFixed(1) + "px 0)";
  }
  // Force the image layer fully white — used while the expand surface (a dark new image) covers the screen.
  function logoWhite() { logoImg.style.clipPath = "inset(0)"; }
  function onContentScroll() { if (maskRaf) return; maskRaf = requestAnimationFrame(function () { maskRaf = 0; updateMask(); }); }
  // Position the sticky title at the image's bottom-left and size its pin range.
  //  · marginTop pulls the title UP to overlap the image's bottom edge (visible over the hero at scroll 0),
  //    sitting `gap` px above that edge.
  //  · top is the sticky pin line = the same viewport y, so it's pinned from scroll 0; the image then rides
  //    up behind it and its bottom sweeps the glyphs white→ink (updateMask drives --cut).
  //  · the stage min-height (image + title + gap) is the title's sticky containing block, so the title
  //    RELEASES and scrolls away just after the image has fully passed — no title stranded over the body.
  function layoutTitle() {
    var vh = window.innerHeight;
    var gap = Math.round(Math.min(64, vh * 0.06));     // block bottom sits this far above the image bottom
    var th = titles.offsetHeight || 0;                 // whole block = title + description (so both pin & sweep)
    titles.style.marginTop = -(th + gap) + "px";
    titles.style.top = (vh - th - gap) + "px";
    stage.style.minHeight = (vh + th + gap) + "px";
  }
  // ---- sequential body reveal (curtain-roll mask, one-shot per open) -------
  // Each .wd-rise element rolls its inner block up as it enters the scrollport. The scrollport is
  // .wd__content (position:fixed) — NOT the window — so the IntersectionObserver root MUST be content,
  // or nothing would ever intersect. Elements that enter in the same callback are staggered top→down so
  // a screenful of paragraphs doesn't burst at once. One-shot: unobserve on reveal (no replay on re-entry).
  var revealIO = null;
  function resetReveal() {
    if (revealIO) { revealIO.disconnect(); revealIO = null; }
    var els = content.querySelectorAll(".wd-rise");
    for (var i = 0; i < els.length; i++) { els[i].classList.remove("is-in"); els[i].style.transitionDelay = ""; }
  }
  function setupReveal() {
    resetReveal();
    content.style.setProperty("--wd-rise-dur", RISE_MS + "ms");
    if (reduce || !("IntersectionObserver" in window)) {   // no motion → show everything immediately
      var all = content.querySelectorAll(".wd-rise");
      for (var i = 0; i < all.length; i++) all[i].classList.add("is-in");
      return;
    }
    revealIO = new IntersectionObserver(function (entries) {
      var fresh = [];
      for (var i = 0; i < entries.length; i++) {
        var e = entries[i];
        if (e.isIntersecting && !e.target.classList.contains("is-in")) fresh.push(e);
      }
      if (!fresh.length) return;
      fresh.sort(function (a, b) { return a.boundingClientRect.top - b.boundingClientRect.top; });
      for (var j = 0; j < fresh.length; j++) {
        var el = fresh[j].target;
        el.style.transitionDelay = (j * RISE_STAGGER) + "ms";
        el.classList.add("is-in");
        revealIO.unobserve(el);
      }
    }, { root: content, rootMargin: "0px 0px -8% 0px", threshold: 0.12 });
    var targets = content.querySelectorAll(".wd-rise");
    for (var k = 0; k < targets.length; k++) revealIO.observe(targets[k]);
  }

  // ---- magnetic scroll-snap (JS, chdartmaker-style) -----------------------
  // After scrolling STOPS (SNAP_STOP_MS idle), if the rest position is within ±SNAP_RANGE_VH of THE snap
  // point, ease the scroll to it. There is a SINGLE point — the hero→body boundary (page top) — the one
  // transition worth catching. (The "OTHER WORK list start" point was dropped: it sits after the body, so
  // snapping there interrupted reading on the way past.) With the tighter ±10vh gate the snap only bites
  // right at the boundary and never mid-body, so it doesn't fight the title-mask scrub or reading.
  // Disabled on mobile and under reduced-motion.
  var snapTimer = 0, snapRaf = 0, snapping = false;
  function isMobile() { return matchMedia("(max-width:560px)").matches; }
  function snapPoints() {
    return pageEl ? [pageEl.offsetTop] : [];          // hero → body boundary only
  }
  function easeOutCubic(x) { return 1 - Math.pow(1 - x, 3); }
  function easeScroll(target, dur) {
    snapping = true;
    var from = content.scrollTop, start = performance.now();
    if (snapRaf) cancelAnimationFrame(snapRaf);
    function step(now) {
      var e = dur <= 0 ? 1 : (now - start) / dur; if (e > 1) e = 1;
      content.scrollTop = from + (target - from) * easeOutCubic(e);
      if (e < 1) snapRaf = requestAnimationFrame(step);
      else { snapRaf = 0; snapping = false; }
    }
    snapRaf = requestAnimationFrame(step);
  }
  function cancelSnap() { if (snapRaf) { cancelAnimationFrame(snapRaf); snapRaf = 0; } snapping = false; }
  function trySnap() {
    if (!isOpen || snapping || reduce || isMobile()) return;
    if (content.getAttribute("aria-hidden") !== "false") return;
    var y = content.scrollTop, vh = content.clientHeight, range = vh * SNAP_RANGE_VH;
    var pts = snapPoints(), best = null, bestD = Infinity;
    for (var i = 0; i < pts.length; i++) { var d = Math.abs(pts[i] - y); if (d < bestD) { bestD = d; best = pts[i]; } }
    if (best == null || bestD > range || bestD < 2) return;
    var max = content.scrollHeight - vh, target = Math.max(0, Math.min(best, max));
    if (Math.abs(target - y) < 2) return;
    easeScroll(target, SNAP_MS);
  }
  function scheduleSnap() { clearTimeout(snapTimer); snapTimer = setTimeout(trySnap, SNAP_STOP_MS); }
  function onSnapScroll() { if (snapping) return; scheduleSnap(); }         // ignore our own programmatic scroll
  // A wheel OR a touch that starts mid-snap cancels it immediately, so the user is never fighting the ease
  // (touchstart matters on touch devices wider than the mobile cutoff, where the snap is still active).
  function onSnapInput() { cancelSnap(); scheduleSnap(); }

  // ---- item switch (FLIP expand, in place) --------------------------------
  // Swap the underlying subpage to a new item (scroll to top, re-arm mask + reveal + snap). History-agnostic
  // — the caller decides push (forward click) vs pop (Back). Used by flipSwap.
  function swapContent(newKey) {
    activeKey = newKey;
    cancelSnap(); clearTimeout(snapTimer);
    content.scrollTop = 0;
    populate(newKey);                                  // rebuilds body + "OTHER WORK" + images (+ hero video)
    layoutTitle();
    setupReveal();                                     // re-arm the sequential reveal for the new content
    updateMask();
    playHeroVideo();                                   // content is already visible on a switch → play now
    resumeStatFx();                                    // start the (rebuilt) stats-card shaders
    overlay.setAttribute("aria-label", (WORK_DETAILS[newKey].title || "Work") + " 상세");
  }
  // The shared FLIP expand used for EVERY item change — clicking a row AND browser Back/Forward. REUSES the
  // main expand (applyFrame/tweenTo/EASE_OPEN, radius correction) exactly as open() does. The subpage is
  // covered by .wd__content (fixed) with .wd__surface display:none, so we: point the surface at the NEW
  // item's image, raise it above the content (z-index 1, still under the logo z-2), scale it 0→1 from the
  // origin, then swap the content underneath and hide the surface — the new hero2 image matches, so the
  // hand-off is seamless (identical to the initial open). `doPush` distinguishes a forward click (push a new
  // history entry) from a Back/Forward nav (history already moved). Calling it again mid-expand (rapid Back)
  // just retargets: tweenTo cancels the in-flight tween, so only the last one's swap runs → ends correct.
  function flipSwap(newKey, oxp, oyp, doPush) {
    cancelSnap(); clearTimeout(snapTimer);
    if (reduce) { if (doPush) pushHist(newKey); swapContent(newKey); return; }   // no expand under reduced-motion
    switching = true;
    ox = oxp; oy = oyp;
    setFlipBg(newKey);                                 // the expanding rectangle = target item's image, or BLACK for video keys
    surface.style.transformOrigin = ox + "px " + oy + "px";
    p = 0; applyFrame(0);
    surface.style.display = "";
    surface.style.zIndex = "1";                        // above the current content, below the logo
    logoWhite();                                       // the expanding dark image covers the screen → logo white
    tweenTo(1, OPEN_MS, EASE_OPEN, function () {
      if (doPush) pushHist(newKey);
      swapContent(newKey);                             // repopulate underneath now that the surface hides it
      surface.style.display = "none";
      surface.style.zIndex = "";
      updateMask();                                    // recompute the logo for the new (top) position
      switching = false;
    });
  }
  // Forward navigation — clicking an OTHER WORK row: expand from the CLICK point (direct manipulation; the
  // cursor/finger IS the origin). Keyboard activation (no coords) → the row centre.
  function switchTo(newKey, ev, srcEl) {
    if (!isOpen || switching || !WORK_DETAILS[newKey] || newKey === activeKey) return;
    var oxp, oyp;
    if (ev && typeof ev.clientX === "number" && (ev.clientX || ev.clientY)) { oxp = ev.clientX; oyp = ev.clientY; }
    else if (srcEl) { var r = srcEl.getBoundingClientRect(); oxp = r.left + r.width / 2; oyp = r.top + r.height / 2; }
    else { oxp = navOrigin().x; oyp = navOrigin().y; }
    flipSwap(newKey, oxp, oyp, true);
  }
  // Browser Back/Forward (and keyboard activation) have no on-page point, so they expand from the viewport's
  // TOP-LEFT CORNER — a fixed nav anchor, independent of the logo's text width. A tiny inset off the exact
  // (0,0) corner keeps the origin from sitting on the very edge, but it's not tied to any element's size.
  var NAV_ORIGIN = 0;    // expand origin = the exact top-left viewport corner (0,0)
  function navOrigin() { return { x: NAV_ORIGIN, y: NAV_ORIGIN }; }

  function showPage() {
    content.setAttribute("aria-hidden", "false");
    content.scrollTop = 0;
    content.style.setProperty("--wd-content", "1");   // reveal (hero2 == surface image → seamless)
    surface.style.display = "none";                    // the subpage hero now stands in for the FLIP layer
    layoutTitle();
    setupReveal();                                     // arm the sequential body reveal
    content.addEventListener("scroll", onContentScroll, { passive: true });
    content.addEventListener("scroll", onSnapScroll, { passive: true });
    content.addEventListener("wheel", onSnapInput, { passive: true });
    content.addEventListener("touchstart", onSnapInput, { passive: true });
    updateMask();
    playHeroVideo();                                   // hero now on screen → start the looping video (if any)
    resumeStatFx();                                    // stats-card shaders now on screen
    stripStart();                                      // bottom ASCII strip begins churning/shimmering
  }
  function hidePage() {
    stopHeroVideo();
    pauseStatFx();                                     // stop the card shader GPU loops while closed
    stripStop();                                       // stop the bottom strip loop while closed
    content.removeEventListener("scroll", onContentScroll);
    content.removeEventListener("scroll", onSnapScroll);
    content.removeEventListener("wheel", onSnapInput);
    content.removeEventListener("touchstart", onSnapInput);
    cancelSnap(); clearTimeout(snapTimer);
    resetReveal();                                     // clear reveal state so a reopen replays it
    content.setAttribute("aria-hidden", "true");
    content.style.setProperty("--wd-content", "0");
    surface.style.display = "";                         // bring the FLIP layer back for the contract
  }

  // ---- open / close -------------------------------------------------------
  var isOpen = false, activeKey = null, switching = false;
  // History model: each item on screen is ONE history entry (open pushes the first, every FLIP switch
  // pushes another), so the browser Back button steps to the PREVIOUS item, then finally out to WORK —
  // matching the navigational feel of the expand. The depth is stored IN each state (d) so it stays correct
  // across Back AND Forward. The explicit close controls (logo / ESC) pop ALL overlay entries at once.
  var curDepth = 0, closingHist = false;
  function pushHist(key) {
    curDepth += 1;
    try { history.pushState({ wd: key, d: curDepth }, "", "#work/" + key); } catch (e) {}
  }

  function signal(open) { try { window.dispatchEvent(new CustomEvent("work:overlay", { detail: { open: open } })); } catch (e) {} }

  function open(item, ev) {
    if (isOpen) return;
    var key = item.getAttribute("data-key"); if (!WORK_DETAILS[key]) return;
    isOpen = true; activeKey = key; lastFocus = item;
    populate(key);
    // origin point: the exact click coords, or the item centre when opened by keyboard (no coords).
    var r = item.getBoundingClientRect();
    if (ev && typeof ev.clientX === "number" && (ev.clientX || ev.clientY)) { ox = ev.clientX; oy = ev.clientY; }
    else { ox = r.left + r.width / 2; oy = r.top + r.height / 2; }
    surface.style.transformOrigin = ox + "px " + oy + "px";
    p = 0; applyFrame(0);
    overlay.classList.add("is-active");
    overlay.setAttribute("aria-hidden", "false");
    overlay.setAttribute("aria-label", (WORK_DETAILS[key].title || "Work") + " 상세");
    content.setAttribute("aria-hidden", "true");   // content deferred → keep it inert this step
    lockScroll();
    signal(true);
    document.addEventListener("keydown", onKeydown, true);
    // keep the browser from restoring scroll on the back/popstate that closes us (belt-and-braces with the intro script)
    try { if ("scrollRestoration" in history) history.scrollRestoration = "manual"; } catch (e) {}
    curDepth = 0; pushHist(key);                    // first overlay history entry (depth 1)
    try { btnLogo.focus({ preventScroll: true }); } catch (e) { btnLogo.focus(); }   // focus into the dialog (logo = close control)
    logoWhite();                                    // white over the expanding dark image (updateMask corrects it in showPage)
    if (reduce) { p = 1; applyFrame(1); showPage(); }
    else tweenTo(1, OPEN_MS, EASE_OPEN, showPage);   // reveal the scrollable subpage once the expand lands
  }

  // Explicit close (logo / ESC): pop EVERY overlay entry in one go so we always land back on WORK,
  // regardless of how many items were browsed. The closingHist flag makes the resulting popstate close
  // rather than treat an intermediate item-state as a Back navigation.
  function requestClose() {
    if (!isOpen) return;
    if (curDepth > 0) { closingHist = true; try { history.go(-curDepth); } catch (e) { closingHist = false; doClose(); } }
    else doClose();
  }
  function doClose() {
    if (!isOpen) return;
    isOpen = false; switching = false; closingHist = false; curDepth = 0;
    hidePage();                                   // hide the subpage + restore the FLIP layer for the contract
    surface.style.zIndex = "";                    // clear any raise left over from a switch
    document.removeEventListener("keydown", onKeydown, true);
    var finish = function () {
      overlay.classList.remove("is-active");
      overlay.setAttribute("aria-hidden", "true");
      unlockScroll();
      signal(false);
      // preventScroll so returning focus to the list item doesn't itself scroll (fights the restore).
      if (lastFocus && lastFocus.focus) { try { lastFocus.focus({ preventScroll: true }); } catch (e) { lastFocus.focus(); } }
      lastFocus = null; activeKey = null;
    };
    if (reduce) { p = 0; applyFrame(0); finish(); }
    else tweenTo(0, CLOSE_MS, EASE_CLOSE, finish);
  }

  // Browser Back/Forward: land on a previous/next item → FLIP-expand to it from the logo; land past the
  // overlay → close. NOTE: the close branch (doClose → unlockScroll) still owns the window scroll-restore
  // (scrollRestoration + next-frame re-assert); the item-nav branch only animates content.scrollTop, never
  // the locked window scroll, so the expand can't disturb that restore.
  window.addEventListener("popstate", function (e) {
    if (!isOpen) return;
    if (closingHist) { closingHist = false; doClose(); return; }
    var st = e.state;
    if (st && st.wd && WORK_DETAILS[st.wd]) {
      curDepth = st.d || curDepth;
      if (st.wd !== activeKey) { var o = navOrigin(); flipSwap(st.wd, o.x, o.y, false); }   // no push — history already moved; expand from the top-left corner
    } else {
      doClose();
    }
  });
  btnLogo.addEventListener("click", requestClose);
  // (No backdrop-click-to-close: the full-screen content covers the surface, and on a full-screen
  //  dialog a stray click shouldn't lose the reader's place — ESC / the close button / Back all close.)

  // surface is viewport-sized and scaled uniformly, so a mid-open resize just needs a reapply
  // (the origin stays the click point). No per-dimension recompute.
  window.addEventListener("resize", function () {
    if (!isOpen) return;
    applyFrame(p);
    // once the subpage is revealed, re-measure the title so the pin line / overlap / release point track vh
    if (content.getAttribute("aria-hidden") === "false") { layoutTitle(); updateMask(); if (stripOn) stripBuild(); }
  }, { passive: true });

  // ---- wire up the list items ---------------------------------------------
  items.forEach(function (item) {
    item.addEventListener("click", function (e) { open(item, e); });
    item.addEventListener("keydown", function (e) {
      if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(item); }   // no coords → item centre
    });
  });

  preloadImages();   // warm the cache so the first expand doesn't flash
})();
