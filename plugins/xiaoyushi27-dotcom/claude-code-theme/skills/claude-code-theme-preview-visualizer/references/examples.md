# 主题预览示例

下面的 mavis-widget 示例由 `claude-code-theme-preview` 对真实 `appearance/appearance.json`（Claude Code 主题 v1.1.0）生成的结构化结果驱动，演示 `theme-preview-interactive` 配方。数据块符合 `data-schema.json`；脚本只读取 `window.__mavisData['themePreview']`，不访问文件、网络或宿主设置，不使用 `sendPrompt`。

<mavis-widget
  version="mavis.widget.v1"
  kind="interactive"
  title="Claude Code 主题预览"
  height="600"
  min-height="420"
  max-height="700"
  streaming="html-first"
  capabilities="resize"
  theme="app"
  token-set="mavis.semantic.v1">
  <mavis-meta type="json">{
  "summary": "Claude Code 终端主题暗色与亮色的界面示例、关键色板与对比度检查；两种模式各 7 项全部通过（最低 3.37:1）。",
  "dataSource": "appearance/appearance.json · Claude Code 主题 v1.1.0 · 插件声明值，不代表已应用状态",
  "chartType": "table",
  "datasetShape": {
    "rows": 7,
    "dimensions": [
      "mode",
      "check"
    ],
    "measures": [
      "ratio",
      "minimum"
    ]
  },
  "interactions": []
}</mavis-meta>
  <mavis-style>
body { margin: 0; padding: 0; background: var(--mw-bg); color: var(--mw-text); font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; font-size: 14px; line-height: 1.5; }
.tp, .tp * { box-sizing: border-box; }
.tp { display: flex; flex-direction: column; gap: 12px; padding: 16px 16px 14px; background: var(--mw-bg); color: var(--mw-text); }
.tp-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.tp-kicker { margin: 0 0 2px; color: var(--mw-text-muted); font-size: 12px; }
.tp-title { margin: 0; font-size: 18px; line-height: 1.3; font-weight: 500; color: var(--mw-text); }
.tp-switch { display: inline-flex; gap: 4px; padding: 3px; border: 1px solid var(--mw-border); border-radius: 8px; background: var(--mw-surface-muted); }
.tp-switch-btn { appearance: none; -webkit-appearance: none; font: inherit; font-size: 13px; font-weight: 500; min-height: 30px; padding: 4px 12px; border-radius: 6px; border: 1px solid var(--mw-border); background: var(--mw-surface); color: var(--mw-text); cursor: pointer; transition: background-color 0.15s, color 0.15s; }
.tp-switch-btn:hover { background: var(--mw-surface-muted); }
.tp-switch-btn.is-active { background: var(--mw-text); color: var(--mw-bg); border-color: var(--mw-text); }
.tp-switch-btn:focus-visible { outline: 2px solid var(--mw-accent); outline-offset: 2px; }
.tp-switch-btn:disabled { opacity: 0.45; cursor: not-allowed; }
.tp-grid { display: grid; grid-template-columns: minmax(0, 1.12fr) minmax(0, 0.88fr); gap: 12px; align-items: start; }
.tp-card { background: var(--mw-surface); border: 1px solid var(--mw-border); border-radius: 10px; padding: 12px; min-width: 0; }
.tp-card-head { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; margin-bottom: 10px; }
.tp-card-title { font-size: 14px; font-weight: 500; color: var(--mw-text); }
.tp-source { font-size: 12px; color: var(--mw-text-muted); }
.tp-mock { display: grid; grid-template-columns: 92px minmax(0, 1fr); overflow: hidden; border: 1px solid var(--mw-border); border-radius: 8px; font-size: 12px; }
.tp-mock-side { display: flex; flex-direction: column; gap: 8px; padding: 10px 8px; border-right: 1px solid var(--mw-border); }
.tp-mock-brand { font-size: 12px; font-weight: 500; line-height: 1.3; white-space: nowrap; }
.tp-mock-nav { font-size: 12px; }
.tp-mock-main { display: flex; flex-direction: column; gap: 8px; padding: 10px; min-width: 0; }
.tp-mock-top { display: flex; align-items: center; gap: 5px; }
.tp-dot { width: 7px; height: 7px; border-radius: 50%; display: inline-block; }
.tp-mock-toptext { margin-left: 4px; font-size: 12px; }
.tp-mock-msg { display: flex; flex-direction: column; gap: 2px; padding: 8px 9px; border: 1px solid var(--mw-border); border-radius: 6px; }
.tp-mock-msgtitle { font-size: 12px; font-weight: 500; }
.tp-mock-msgsub { font-size: 12px; }
.tp-mock-code { padding: 7px 9px; border: 1px solid var(--mw-border); border-radius: 6px; font-size: 12px; line-height: 1.55; white-space: nowrap; overflow: hidden; }
.tp-mock-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.tp-mock-btn { display: inline-flex; align-items: center; justify-content: center; padding: 5px 10px; border-radius: 4px; font-size: 12px; font-weight: 500; }
.tp-mock-note { font-size: 12px; }
.tp-palette { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; margin-top: 10px; }
.tp-swatch { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
.tp-swatch-chip { display: block; height: 22px; border-radius: 6px; border: 1px solid var(--mw-border); }
.tp-swatch-name { font-size: 12px; color: var(--mw-text-muted); line-height: 1.3; }
.tp-swatch-hex { font-size: 12px; color: var(--mw-text); line-height: 1.3; white-space: nowrap; }
.tp-pass { font-size: 12px; color: var(--mw-text-muted); }
.tp-pass.is-pass { color: var(--mw-success); }
.tp-pass.has-fail { color: var(--mw-danger); }
.tp-checks { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
.tp-check { display: grid; grid-template-columns: minmax(0, 1fr) auto auto auto; gap: 8px; align-items: baseline; padding: 5px 0; border-bottom: 1px solid var(--mw-border); }
.tp-check:last-child { border-bottom: none; }
.tp-check-label { font-size: 12px; color: var(--mw-text); overflow-wrap: anywhere; }
.tp-check-ratio { font-size: 12px; font-weight: 500; color: var(--mw-text); font-variant-numeric: tabular-nums; }
.tp-check-min { font-size: 12px; color: var(--mw-text-muted); white-space: nowrap; }
.tp-check-state { font-size: 12px; font-weight: 500; white-space: nowrap; }
.tp-check-state.is-pass { color: var(--mw-success); }
.tp-check-state.is-fail { color: var(--mw-danger); }
.tp-check-state.is-na { color: var(--mw-warning); }
.tp-placeholder { font-size: 12px; color: var(--mw-text-muted); padding: 6px 0; }
.tp-foot { margin: 0; font-size: 12px; color: var(--mw-text-muted); }
.tp[aria-busy="true"] .tp-mock { opacity: 0.65; }
@media (max-width: 560px) {
  .tp { padding: 10px 10px 8px; gap: 8px; }
  .tp-grid { grid-template-columns: minmax(0, 1fr); gap: 8px; }
  .tp-card { padding: 8px; }
  .tp-card-head { margin-bottom: 8px; }
  .tp-mock { grid-template-columns: 82px minmax(0, 1fr); }
  .tp-mock-side { padding: 7px 6px; gap: 5px; }
  .tp-mock-main { gap: 5px; padding: 7px; }
  .tp-mock-msg { padding: 5px 8px; }
  .tp-mock-code { padding: 4px 8px; line-height: 1.4; }
  .tp-palette { grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 5px; margin-top: 6px; }
  .tp-swatch { gap: 2px; }
  .tp-swatch-chip { height: 16px; }
  .tp-swatch-name, .tp-swatch-hex { line-height: 1.25; }
  .tp-checks { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 4px 12px; }
  .tp-check { display: grid; grid-template-columns: auto auto auto; grid-template-areas: "label label label" "ratio min state"; gap: 0 6px; padding: 2px 0; border-bottom: none; }
  .tp-check-label { grid-area: label; }
  .tp-check-ratio { grid-area: ratio; }
  .tp-check-min { grid-area: min; }
  .tp-check-state { grid-area: state; }
}
  </mavis-style>
  <mavis-html>
    <div class="tp" id="tp-root" aria-busy="true">
      <div class="tp-head">
        <div>
          <p class="tp-kicker">Claude Code 主题预览</p>
          <h2 class="tp-title" id="tp-theme-label">主题预览</h2>
        </div>
        <div class="tp-switch" role="group" aria-label="主题明暗模式">
          <button type="button" class="tp-switch-btn" id="tp-mode-dark" data-mode="dark" aria-pressed="false">暗色</button>
          <button type="button" class="tp-switch-btn" id="tp-mode-light" data-mode="light" aria-pressed="false">亮色</button>
        </div>
      </div>
      <div class="tp-grid">
        <section class="tp-card" aria-label="界面示例与关键色板">
          <div class="tp-card-head">
            <span class="tp-card-title">界面示例</span>
            <span class="tp-source" id="tp-source">声明值</span>
          </div>
          <div class="tp-mock" id="tp-mock" aria-hidden="true">
            <div class="tp-mock-side" id="tp-mock-side">
              <span class="tp-mock-brand" id="tp-mock-brand">Claude Code</span>
              <span class="tp-mock-nav" id="tp-mock-nav1">会话</span>
              <span class="tp-mock-nav" id="tp-mock-nav2">设置</span>
            </div>
            <div class="tp-mock-main" id="tp-mock-main">
              <div class="tp-mock-top">
                <span class="tp-dot" id="tp-dot1"></span>
                <span class="tp-dot" id="tp-dot2"></span>
                <span class="tp-dot" id="tp-dot3"></span>
                <span class="tp-mock-toptext" id="tp-mock-toptext">—</span>
              </div>
              <div class="tp-mock-msg" id="tp-mock-msg">
                <span class="tp-mock-msgtitle" id="tp-mock-msgtitle">—</span>
                <span class="tp-mock-msgsub" id="tp-mock-msgsub">—</span>
              </div>
              <div class="tp-mock-code" id="tp-mock-code">
                <div><span id="tp-code-comment">// 主题静态检查</span></div>
                <div><span id="tp-code-keyword">const</span> <span id="tp-code-default">theme</span> = <span id="tp-code-string">'claude-code'</span>;</div>
                <div><span id="tp-code-function">preview</span>(<span id="tp-code-number">7</span>);</div>
              </div>
              <div class="tp-mock-actions">
                <span class="tp-mock-btn" id="tp-mock-btn">查看主题</span>
                <span class="tp-mock-note" id="tp-mock-note">—</span>
              </div>
            </div>
          </div>
          <div class="tp-palette" id="tp-palette" aria-label="关键色板"></div>
        </section>
        <section class="tp-card" aria-label="关键对比度检查">
          <div class="tp-card-head">
            <span class="tp-card-title">关键对比度</span>
            <span class="tp-pass" id="tp-pass">--</span>
          </div>
          <ul class="tp-checks" id="tp-checks">
            <li class="tp-placeholder">正在读取主题数据…</li>
          </ul>
        </section>
      </div>
      <p class="tp-foot" id="tp-foot">以上为插件声明的预览，不代表当前是否已应用；应用状态以插件详情页为准。</p>
    </div>
  </mavis-html>
  <mavis-data name="themePreview" type="json">{
  "schemaVersion": "claude-code-theme-preview/v1",
  "source": {
    "plugin": "claude-code-theme",
    "pluginVersion": "1.1.0",
    "file": "appearance/appearance.json",
    "themeId": "claude-code-terminal",
    "appearanceSchemaVersion": 1
  },
  "theme": {
    "id": "claude-code-terminal",
    "label": "Claude Code 终端",
    "description": "Claude Code 风格的暖橙终端主题：Crail 橙点缀、暖黑终端底色与象牙白文字，平直硬朗的圆角，搭配等宽代码字体。",
    "defaultMode": "dark",
    "elevation": "flat",
    "shape": {
      "controlRadius": 4,
      "surfaceRadius": 8,
      "composerRadius": 10,
      "messageRadius": 6
    },
    "codeFont": "claude-code-mono"
  },
  "modes": {
    "light": {
      "colors": {
        "bg_default_primary": "#FAF9F5",
        "bg_default_primary_elevated": "#FFFFFF",
        "bg_default_secondary": "#F1EFE8",
        "bg_default_secondary_elevated": "#F8F6F1",
        "bg_default_tertiary": "#EAE7DE",
        "bg_default_tertiary_elevated": "#F5F3EC",
        "bg_default_scrim": "#E3DFD5",
        "bg_grouped_primary": "#F2F0E9",
        "bg_grouped_primary_elevated": "#FBFAF7",
        "bg_grouped_secondary": "#F7F5EF",
        "bg_grouped_secondary_elevated": "#FFFFFF",
        "bg_grouped_tertiary": "#EDEAE1",
        "bg_grouped_tertiary_elevated": "#F6F4EE",
        "bg_interaction_accent_focus_blue": "#D97757",
        "bg_interaction_accent_focus_highlight": "#F7DCD0",
        "bg_interaction_primary_default": "#B5532F",
        "bg_interaction_primary_hover": "#A24826",
        "bg_interaction_primary_press": "#8C3C1F",
        "bg_interaction_primary_selected": "#B5532F",
        "bg_interaction_secondary_default": "#2B28240A",
        "bg_interaction_secondary_hover": "#2B282412",
        "bg_interaction_secondary_press": "#2B28241F",
        "bg_interaction_secondary_selected": "#E8E3D9",
        "bg_interaction_tertiary_hover": "#D977570F",
        "bg_interaction_tertiary_press": "#D977571C",
        "bg_interaction_tertiary_selected": "#D9775718",
        "bg_status_blue": "#E3EBF2",
        "border_accent": "#D97757",
        "border_default": "#2B28241F",
        "border_heavy": "#2B2824D9",
        "border_light": "#2B282412",
        "icon_default_accent": "#D97757",
        "icon_interaction_accent_accent": "#C15F3E",
        "icon_default_inverted": "#FFFDF8",
        "icon_default_primary": "#262320",
        "icon_default_secondary": "#666057",
        "icon_default_tertiary": "#999187",
        "text_default_accent": "#B5532F",
        "text_default_inverted": "#FFFDF8",
        "text_default_primary": "#1F1D1A",
        "text_default_secondary": "#5E5850",
        "text_default_tertiary": "#8E877C",
        "text_label_accent_default": "#B5532F",
        "text_label_accent_hover": "#9B4424",
        "text_label_accent_press": "#853A1E",
        "utility_scrollbar": "#D9775766"
      },
      "code": {
        "default": "#2B2620",
        "muted": "#8A8074",
        "comment": "#8A8074",
        "keyword": "#B5532F",
        "string": "#4E7A43",
        "function": "#356C8A",
        "type": "#6C4F9C",
        "property": "#9A5A24",
        "number": "#2E7C79"
      },
      "backdrop": {
        "base": "#F6F3EB",
        "glowPrimary": "#F7D9C9",
        "glowSecondary": "#EAE2D0"
      },
      "checks": [
        {
          "id": "primary-on-default",
          "label": "主文字 / 主背景",
          "foregroundToken": "text_default_primary",
          "backgroundToken": "bg_default_primary",
          "foreground": "#1F1D1A",
          "background": "#FAF9F5",
          "ratio": 15.96,
          "minimum": 7,
          "pass": true
        },
        {
          "id": "secondary-on-default",
          "label": "次文字 / 主背景",
          "foregroundToken": "text_default_secondary",
          "backgroundToken": "bg_default_primary",
          "foreground": "#5E5850",
          "background": "#FAF9F5",
          "ratio": 6.67,
          "minimum": 4.5,
          "pass": true
        },
        {
          "id": "tertiary-on-default",
          "label": "三级文字 / 主背景",
          "foregroundToken": "text_default_tertiary",
          "backgroundToken": "bg_default_primary",
          "foreground": "#8E877C",
          "background": "#FAF9F5",
          "ratio": 3.37,
          "minimum": 3,
          "pass": true
        },
        {
          "id": "accent-on-default",
          "label": "强调文字 / 主背景",
          "foregroundToken": "text_default_accent",
          "backgroundToken": "bg_default_primary",
          "foreground": "#B5532F",
          "background": "#FAF9F5",
          "ratio": 4.7,
          "minimum": 4.5,
          "pass": true
        },
        {
          "id": "inverted-on-primary",
          "label": "主按钮文字 / 主按钮",
          "foregroundToken": "text_default_inverted",
          "backgroundToken": "bg_interaction_primary_default",
          "foreground": "#FFFDF8",
          "background": "#B5532F",
          "ratio": 4.87,
          "minimum": 4.5,
          "pass": true
        },
        {
          "id": "primary-on-secondary",
          "label": "主文字 / 次背景",
          "foregroundToken": "text_default_primary",
          "backgroundToken": "bg_default_secondary",
          "foreground": "#1F1D1A",
          "background": "#F1EFE8",
          "ratio": 14.61,
          "minimum": 7,
          "pass": true
        },
        {
          "id": "code-on-grouped",
          "label": "代码文字 / 代码面板",
          "foregroundToken": "code.default",
          "backgroundToken": "bg_grouped_primary",
          "foreground": "#2B2620",
          "background": "#F2F0E9",
          "ratio": 13.15,
          "minimum": 7,
          "pass": true
        }
      ]
    },
    "dark": {
      "colors": {
        "bg_default_primary": "#181714",
        "bg_default_primary_elevated": "#201E1A",
        "bg_default_secondary": "#13120F",
        "bg_default_secondary_elevated": "#1B1A16",
        "bg_default_tertiary": "#24221D",
        "bg_default_tertiary_elevated": "#2B2822",
        "bg_default_scrim": "#0C0B09",
        "bg_grouped_primary": "#1C1B17",
        "bg_grouped_primary_elevated": "#24221E",
        "bg_grouped_secondary": "#171612",
        "bg_grouped_secondary_elevated": "#1F1D19",
        "bg_grouped_tertiary": "#262420",
        "bg_grouped_tertiary_elevated": "#2E2B25",
        "bg_interaction_accent_focus_blue": "#D97757",
        "bg_interaction_accent_focus_highlight": "#3A261C",
        "bg_interaction_primary_default": "#D97757",
        "bg_interaction_primary_hover": "#E28B6D",
        "bg_interaction_primary_press": "#C26548",
        "bg_interaction_primary_selected": "#D97757",
        "bg_interaction_secondary_default": "#F0EAE00D",
        "bg_interaction_secondary_hover": "#F0EAE015",
        "bg_interaction_secondary_press": "#F0EAE021",
        "bg_interaction_secondary_selected": "#2E2B24",
        "bg_interaction_tertiary_hover": "#D9775714",
        "bg_interaction_tertiary_press": "#D9775722",
        "bg_interaction_tertiary_selected": "#D977571C",
        "bg_status_blue": "#2C3844",
        "border_accent": "#D97757",
        "border_default": "#F0EAE024",
        "border_heavy": "#F0EAE0A6",
        "border_light": "#F0EAE014",
        "icon_default_accent": "#D97757",
        "icon_interaction_accent_accent": "#E28B6D",
        "icon_default_inverted": "#1A1815",
        "icon_default_primary": "#E6E1D5",
        "icon_default_secondary": "#ABA598",
        "icon_default_tertiary": "#7B766B",
        "text_default_accent": "#EB9A7C",
        "text_default_inverted": "#1A1815",
        "text_default_primary": "#EDE9DF",
        "text_default_secondary": "#B4AEA1",
        "text_default_tertiary": "#868074",
        "text_label_accent_default": "#EB9A7C",
        "text_label_accent_hover": "#F4AD93",
        "text_label_accent_press": "#D57F60",
        "utility_scrollbar": "#D9775766"
      },
      "code": {
        "default": "#E8E3D7",
        "muted": "#8F8879",
        "comment": "#7E786B",
        "keyword": "#D97757",
        "string": "#A3C58C",
        "function": "#E6C27E",
        "type": "#C8A9E4",
        "property": "#E8A98F",
        "number": "#86C3CF"
      },
      "backdrop": {
        "base": "#141310",
        "glowPrimary": "#4A2A1B",
        "glowSecondary": "#2A2620"
      },
      "checks": [
        {
          "id": "primary-on-default",
          "label": "主文字 / 主背景",
          "foregroundToken": "text_default_primary",
          "backgroundToken": "bg_default_primary",
          "foreground": "#EDE9DF",
          "background": "#181714",
          "ratio": 14.79,
          "minimum": 7,
          "pass": true
        },
        {
          "id": "secondary-on-default",
          "label": "次文字 / 主背景",
          "foregroundToken": "text_default_secondary",
          "backgroundToken": "bg_default_primary",
          "foreground": "#B4AEA1",
          "background": "#181714",
          "ratio": 8.12,
          "minimum": 4.5,
          "pass": true
        },
        {
          "id": "tertiary-on-default",
          "label": "三级文字 / 主背景",
          "foregroundToken": "text_default_tertiary",
          "backgroundToken": "bg_default_primary",
          "foreground": "#868074",
          "background": "#181714",
          "ratio": 4.57,
          "minimum": 3,
          "pass": true
        },
        {
          "id": "accent-on-default",
          "label": "强调文字 / 主背景",
          "foregroundToken": "text_default_accent",
          "backgroundToken": "bg_default_primary",
          "foreground": "#EB9A7C",
          "background": "#181714",
          "ratio": 8.06,
          "minimum": 4.5,
          "pass": true
        },
        {
          "id": "inverted-on-primary",
          "label": "主按钮文字 / 主按钮",
          "foregroundToken": "text_default_inverted",
          "backgroundToken": "bg_interaction_primary_default",
          "foreground": "#1A1815",
          "background": "#D97757",
          "ratio": 5.67,
          "minimum": 4.5,
          "pass": true
        },
        {
          "id": "primary-on-secondary",
          "label": "主文字 / 次背景",
          "foregroundToken": "text_default_primary",
          "backgroundToken": "bg_default_secondary",
          "foreground": "#EDE9DF",
          "background": "#13120F",
          "ratio": 15.45,
          "minimum": 7,
          "pass": true
        },
        {
          "id": "code-on-grouped",
          "label": "代码文字 / 代码面板",
          "foregroundToken": "code.default",
          "backgroundToken": "bg_grouped_primary",
          "foreground": "#E8E3D7",
          "background": "#1C1B17",
          "ratio": 13.46,
          "minimum": 7,
          "pass": true
        }
      ]
    }
  },
  "fonts": [
    {
      "id": "claude-code-mono",
      "label": "Claude Code Mono",
      "family": "Consolas",
      "fallback": [
        "Cascadia Code",
        "Cascadia Mono",
        "Menlo",
        "SF Mono",
        "monospace"
      ]
    }
  ],
  "pages": [
    {
      "slot": "boot",
      "label": "Claude Code 终端启动画面"
    },
    {
      "slot": "pet",
      "label": "Clawd 像素小蟹"
    }
  ],
  "settings": [
    {
      "key": "boot-title",
      "label": "启动画面标题",
      "type": "text",
      "default": "Claude Code"
    },
    {
      "key": "boot-cwd",
      "label": "cwd 行文本",
      "type": "text",
      "default": "~/minimax-code"
    },
    {
      "key": "boot-tips",
      "label": "显示使用提示",
      "type": "boolean",
      "default": true
    },
    {
      "key": "pet-bubble",
      "label": "宠物显示状态气泡",
      "type": "boolean",
      "default": true
    }
  ],
  "warnings": []
}</mavis-data>
  <mavis-script>
(function () {
  var root = document.getElementById('tp-root');
  if (!root) return;
  var data = window.__mavisData ? window.__mavisData['themePreview'] : null;
  var checksEl = document.getElementById('tp-checks');
  var paletteEl = document.getElementById('tp-palette');
  var passEl = document.getElementById('tp-pass');
  var footEl = document.getElementById('tp-foot');
  var buttons = Array.prototype.slice.call(root.querySelectorAll('[data-mode]'));
  var state = { mode: null, data: null };
  var defaultFoot = '以上为插件声明的预览，不代表当前是否已应用；应用状态以插件详情页为准。';
  var paletteRoles = [
    ['主背景', 'bg_default_primary'],
    ['面板', 'bg_default_primary_elevated'],
    ['分组背景', 'bg_grouped_primary'],
    ['主文字', 'text_default_primary'],
    ['次文字', 'text_default_secondary'],
    ['强调', 'text_default_accent'],
    ['主按钮', 'bg_interaction_primary_default'],
    ['边框', 'border_default']
  ];
  var previewColorTokens = ['bg_default_primary', 'bg_default_primary_elevated', 'bg_default_secondary', 'bg_grouped_primary', 'bg_grouped_secondary', 'bg_interaction_primary_default', 'text_default_primary', 'text_default_secondary', 'text_default_accent', 'text_default_inverted', 'border_default', 'icon_default_secondary', 'text_default_tertiary'];
  var previewCodeTokens = ['default', 'comment', 'keyword', 'string', 'function', 'number'];
  function el(id) { return document.getElementById(id); }
  function setText(id, text) { var n = el(id); if (n) n.textContent = text; }
  function setStyle(id, name, value) { var n = el(id); if (n) n.style[name] = value; }
  function setColor(id, value) { setStyle(id, 'color', value); }
  function setBg(id, value) { setStyle(id, 'backgroundColor', value); }
  function radius(value) { return value + 'px'; }
  function disableControls() { buttons.forEach(function (b) { b.disabled = true; b.setAttribute('aria-pressed', 'false'); b.classList.remove('is-active'); }); }
  function setPlaceholder(message) {
    if (!checksEl) return;
    checksEl.textContent = '';
    var li = document.createElement('li');
    li.className = 'tp-placeholder';
    li.textContent = message;
    checksEl.appendChild(li);
  }
  function showError() {
    root.setAttribute('aria-busy', 'false');
    disableControls();
    setPlaceholder('预览数据不完整，请查看文本摘要。');
    if (passEl) { passEl.textContent = '—'; passEl.className = 'tp-pass'; }
    if (footEl) footEl.textContent = '预览数据不完整；请回到对话查看文本摘要。';
  }
  function showEmpty() {
    root.setAttribute('aria-busy', 'false');
    disableControls();
    setPlaceholder('暂无主题预览数据，请查看文本摘要。');
    if (paletteEl) paletteEl.textContent = '';
    if (passEl) { passEl.textContent = '—'; passEl.className = 'tp-pass'; }
    if (footEl) footEl.textContent = '暂无主题预览数据；请回到对话查看文本摘要。';
  }
  function isValidMode(mode) {
    if (!mode || !mode.colors || !mode.code || !Array.isArray(mode.checks)) return false;
    var i;
    for (i = 0; i < previewColorTokens.length; i++) {
      if (typeof mode.colors[previewColorTokens[i]] !== 'string') return false;
    }
    for (i = 0; i < previewCodeTokens.length; i++) {
      if (typeof mode.code[previewCodeTokens[i]] !== 'string') return false;
    }
    return true;
  }
  function renderChecks(checks) {
    if (!checksEl) return;
    checksEl.textContent = '';
    if (!Array.isArray(checks) || checks.length === 0) {
      setPlaceholder('暂无对比度检查数据。');
      if (passEl) passEl.textContent = '—';
      return;
    }
    var passed = 0;
    checks.forEach(function (item) {
      var li = document.createElement('li');
      li.className = 'tp-check';
      var label = document.createElement('span');
      label.className = 'tp-check-label';
      label.textContent = item && item.label ? String(item.label) : '检查项';
      var ratio = document.createElement('span');
      ratio.className = 'tp-check-ratio';
      var ratioNum = item && typeof item.ratio === 'number' && isFinite(item.ratio) ? item.ratio : null;
      ratio.textContent = ratioNum === null ? '—' : ratioNum.toFixed(2) + ':1';
      var min = document.createElement('span');
      min.className = 'tp-check-min';
      min.textContent = item && typeof item.minimum === 'number' && isFinite(item.minimum) ? '≥ ' + item.minimum : '';
      var status = document.createElement('span');
      status.className = 'tp-check-state';
      if (item && item.pass === true) {
        passed += 1;
        status.classList.add('is-pass');
        status.textContent = '通过';
      } else if (ratioNum === null) {
        status.classList.add('is-na');
        status.textContent = '未计算';
      } else {
        status.classList.add('is-fail');
        status.textContent = '未达标';
      }
      li.appendChild(label);
      li.appendChild(ratio);
      li.appendChild(min);
      li.appendChild(status);
      checksEl.appendChild(li);
    });
    if (passEl) {
      passEl.textContent = passed + '/' + checks.length + ' 通过';
      passEl.className = 'tp-pass ' + (passed === checks.length ? 'is-pass' : 'has-fail');
    }
  }
  function renderPalette(colors, fontStack) {
    if (!paletteEl) return;
    paletteEl.textContent = '';
    paletteRoles.forEach(function (role) {
      var value = colors[role[1]];
      if (typeof value !== 'string') return;
      var item = document.createElement('div');
      item.className = 'tp-swatch';
      var chip = document.createElement('span');
      chip.className = 'tp-swatch-chip';
      chip.style.backgroundColor = value;
      var name = document.createElement('span');
      name.className = 'tp-swatch-name';
      name.textContent = role[0];
      var hex = document.createElement('span');
      hex.className = 'tp-swatch-hex';
      hex.style.fontFamily = fontStack;
      hex.textContent = value;
      item.appendChild(chip);
      item.appendChild(name);
      item.appendChild(hex);
      paletteEl.appendChild(item);
    });
  }
  function applyMode(modeName) {
    var modes = state.data && state.data.modes ? state.data.modes : null;
    if (!modes || !modes[modeName] || !isValidMode(modes[modeName])) { showError(); return; }
    var mode = modes[modeName];
    var c = mode.colors;
    var code = mode.code;
    var theme = state.data.theme;
    var shape = theme.shape;
    var font = null;
    var fonts = Array.isArray(state.data.fonts) ? state.data.fonts : [];
    for (var i = 0; i < fonts.length; i++) {
      if (fonts[i] && fonts[i].id === theme.codeFont) { font = fonts[i]; break; }
    }
    var fontStack = font ? [font.family].concat(font.fallback || []).join(', ') : 'monospace';
    var fontLabel = font && font.label ? font.label : (theme.codeFont || '');
    state.mode = modeName;
    root.setAttribute('aria-busy', 'false');
    root.classList.remove('is-error', 'is-empty');
    root.classList.add('is-ready');
    setText('tp-theme-label', String(theme.label));
    setText('tp-source', '来自 appearance.json 的声明值');
    setText('tp-mock-toptext', String(theme.id));
    setText('tp-mock-msgtitle', theme.label + ' · ' + (modeName === 'dark' ? '暗色' : '亮色'));
    setText('tp-mock-msgsub', '代码字体 ' + fontLabel);
    setText('tp-mock-note', '控件圆角 ' + shape.controlRadius + 'px');
    setStyle('tp-mock', 'backgroundColor', c.bg_default_primary);
    setStyle('tp-mock', 'borderColor', c.border_default);
    setStyle('tp-mock', 'borderRadius', radius(shape.surfaceRadius));
    setStyle('tp-mock-side', 'backgroundColor', c.bg_default_secondary);
    setStyle('tp-mock-side', 'borderRightColor', c.border_default);
    setColor('tp-mock-brand', c.text_default_primary);
    setColor('tp-mock-nav1', c.text_default_secondary);
    setColor('tp-mock-nav2', c.text_default_secondary);
    setStyle('tp-mock-main', 'backgroundColor', c.bg_default_primary);
    setColor('tp-mock-toptext', c.text_default_secondary);
    setBg('tp-dot1', c.text_default_accent);
    setBg('tp-dot2', c.icon_default_secondary);
    setBg('tp-dot3', c.text_default_tertiary);
    setStyle('tp-mock-msg', 'backgroundColor', c.bg_grouped_primary);
    setStyle('tp-mock-msg', 'borderColor', c.border_default);
    setStyle('tp-mock-msg', 'borderRadius', radius(shape.messageRadius));
    setColor('tp-mock-msgtitle', c.text_default_primary);
    setColor('tp-mock-msgsub', c.text_default_secondary);
    setStyle('tp-mock-code', 'backgroundColor', c.bg_grouped_primary);
    setStyle('tp-mock-code', 'borderColor', c.border_default);
    setStyle('tp-mock-code', 'borderRadius', radius(shape.messageRadius));
    setStyle('tp-mock-code', 'color', code.default);
    setStyle('tp-mock-code', 'fontFamily', fontStack);
    setColor('tp-code-comment', code.comment);
    setColor('tp-code-keyword', code.keyword);
    setColor('tp-code-default', code.default);
    setColor('tp-code-string', code.string);
    setColor('tp-code-function', code.function);
    setColor('tp-code-number', code.number);
    setStyle('tp-mock-btn', 'backgroundColor', c.bg_interaction_primary_default);
    setColor('tp-mock-btn', c.text_default_inverted);
    setStyle('tp-mock-btn', 'borderRadius', radius(shape.controlRadius));
    setColor('tp-mock-note', c.text_default_secondary);
    renderPalette(c, fontStack);
    renderChecks(mode.checks);
    buttons.forEach(function (b) {
      var m = b.getAttribute('data-mode');
      var active = m === modeName;
      b.classList.toggle('is-active', active);
      b.setAttribute('aria-pressed', active ? 'true' : 'false');
      b.disabled = !modes[m] || !isValidMode(modes[m]);
    });
    if (footEl) footEl.textContent = defaultFoot;
  }
  function init() {
    if (!data || !data.theme || !data.modes || typeof data.modes !== 'object') { showEmpty(); return; }
    var modes = data.modes;
    var available = ['dark', 'light'].filter(function (m) { return !!modes[m]; });
    if (available.length === 0) { showEmpty(); return; }
    var shape = data.theme.shape || {};
    var shapeKeys = ['controlRadius', 'surfaceRadius', 'composerRadius', 'messageRadius'];
    for (var s = 0; s < shapeKeys.length; s++) {
      if (typeof shape[shapeKeys[s]] !== 'number' || !isFinite(shape[shapeKeys[s]])) { showError(); return; }
    }
    state.data = data;
    var preferred = data.theme.defaultMode === 'light' ? 'light' : 'dark';
    var start = modes[preferred] && isValidMode(modes[preferred]) ? preferred : null;
    if (!start) {
      for (var i = 0; i < available.length; i++) {
        if (isValidMode(modes[available[i]])) { start = available[i]; break; }
      }
    }
    if (!start) { showError(); return; }
    applyMode(start);
  }
  buttons.forEach(function (btn) {
    btn.addEventListener('click', function () {
      try {
        var m = btn.getAttribute('data-mode');
        if (!state.data || !state.data.modes || !state.data.modes[m]) return;
        applyMode(m);
      } catch (err) {
        showError();
      }
    });
  });
  try { init(); } catch (err) { showError(); }
})();
  </mavis-script>
  <mavis-fallback>### Claude Code 主题预览

主题：Claude Code 终端（v1.1.0，claude-code-terminal，声明自 appearance/appearance.json）。

- 对比度：暗色与亮色各 7 项全部通过（最低 3.37:1，阈值 3–7）。
- 暗色：主文字/主背景 14.79:1，代码/代码面板 13.46:1，主按钮反白 5.67:1。
- 亮色：主文字/主背景 15.96:1，强调文字/主背景 4.70:1，主按钮反白 4.87:1。
- 关键色：暗色主背景 #181714 / 主文字 #EDE9DF / 强调 #EB9A7C / 主按钮 #D97757；亮色主背景 #FAF9F5 / 主文字 #1F1D1A / 强调 #B5532F / 主按钮 #B5532F。
- 代码字体：Claude Code Mono（Consolas）；Widget 内可切换暗色 / 亮色查看界面示例、8 个关键色板与 7 项对比度明细。

以上为插件声明的预览，不代表当前是否已应用；应用状态与开关以插件详情页为准：minimax-cn://plugin/details?name=claude-code-theme</mavis-fallback>
</mavis-widget>
