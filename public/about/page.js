const dialog = document.querySelector("dialog");
const lang = document.getElementById("language");
let en = localStorage.lang === "en";
const items = [...document.querySelectorAll("[data-en]")];
for (const item of items) item.dataset.zh = item.innerHTML;
function show() {
  document.documentElement.lang = en ? "en" : "zh";
  lang.textContent = en ? "中文" : "English";
  for (const item of items) {
    if (en) item.textContent = item.dataset.en;
    else item.innerHTML = item.dataset.zh;
  }
}
show();
lang.onclick = () => {
  en = !en;
  localStorage.lang = en ? "en" : "zh";
  show();
};
const video = dialog.querySelector("video");
const steps = [
  [
    0,
    "载入五个示例文件，在浏览器中审查项目。",
    "Load the five sample files for a local review.",
  ],
  [
    5.26,
    "打开依赖图，选择中心文件查看引用关系。",
    "Open Map and select a file to see its imports.",
  ],
  [
    7,
    "橙色表示循环引用。点击 L2 核对导入语句。",
    "Orange marks a cycle. Open line 2 in app.ts to check the import.",
  ],
  [
    11.46,
    "搜索「谁引用了 view.tsx？」定位两处引用。",
    "Ask who imports view.tsx to find both locations.",
  ],
  [
    16.34,
    "试用跨资料示例，查找负责人和上线日期。",
    "Try two notes to find the owner and release date.",
  ],
  [
    20.92,
    "用分号隔开两个问题，预览并运行检索。",
    "Separate the questions with a semicolon and run the search.",
  ],
  [
    23.98,
    "点开第二条引用，核对上线日期的原文。",
    "Open the second citation to check the release date.",
  ],
  [
    27.88,
    "分享前预览报告。默认不含任务和资料原文。",
    "Preview the report. Prompts and source notes are omitted by default.",
  ],
];
function showStep() {
  const cue =
    steps.findLast(([start]) => start <= video.currentTime) || steps[0];
  document.getElementById("demoStep").textContent = cue[en ? 2 : 1];
}
video.addEventListener("timeupdate", showStep);
document.getElementById("watch").onclick = () => {
  showStep();
  dialog.showModal();
  video.play().catch(() => {});
};
dialog.onclose = () => {
  video.pause();
  video.currentTime = 0;
};
