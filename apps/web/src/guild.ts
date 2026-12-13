import { icon } from './icons';
import './guild.css';
import './guild-screen.css';

export const guildLayout = `
  <header class="rail">
    <div class="rail-inner">
      <nav>
        <button class="brand" data-open="home" aria-label="GEB 首页">
          <span class="guild-compass"></span><b>GEB</b>
        </button>
        <button class="rail-button active" data-open="game" title="公会大厅" aria-current="page">
          ${icon('compass')}<span>探索</span>
        </button>
        <button class="rail-button" data-open="worlds" aria-label="远征地图" title="远征地图">
          ${icon('map')}<span>世界</span>
        </button>
        <button class="rail-button" data-open="inventory" title="背包">${icon('bag')}<span>背包</span></button>
        <button class="rail-button" data-open="library" title="运行记录">${icon('history')}<span>记录</span></button>
        <button class="rail-button" id="open-details" aria-haspopup="dialog" aria-controls="run-details" title="远征详情">${icon('book')}<span>详情</span></button>
        <button class="rail-button" data-open="settings" title="Agent 配置">${icon('settings')}<span>设置</span></button>
      </nav>
      <div class="game-toolbar">
        <div class="location-label">
          <h1 id="world-title"></h1>
          <span class="small-muted"></span>
          <span id="map-area"></span>
        </div>
        <span class="runes-chip">${icon('gem')} <span id="rune-count"></span></span>
        <button class="icon-button" id="clock-pause" hidden></button>
        <button class="icon-button" data-quiet aria-label="静谧模式">${icon('moon')}</button>
        <button class="icon-button" data-music aria-label="开启背景音乐"></button>
        <button class="icon-button" id="sound-toggle" data-sound aria-label="开启游戏音效"></button>
      </div>
    </div>
  </header>

  <main class="play-layout">
    <section class="game-window">
      <div class="world-stage">
        <canvas id="world" tabindex="0"></canvas>
        <div aria-live="polite" aria-atomic="true">
          <button id="interaction-prompt" aria-keyshortcuts="E" hidden>
            <kbd>E</kbd><span></span>${icon('chevron')}
          </button>
        </div>
      </div>
    </section>
    <section class="map-tools">
      <div class="map-message">
        ${icon('compass')}<span id="map-hint"></span>
        <button class="text-button" id="meet-mentor" hidden></button>
        <button class="text-button" id="next-stop" hidden></button>
      </div>
      <div class="game-controlbar">
        <div class="key-hints">
          <kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd><span>移动</span>
          <span>点击地图寻路</span>
        </div>
        <span id="coordinates"></span>
        <button class="text-button" id="interact"><kbd>E</kbd> 交互</button>
      </div>
      <div class="mobile-controls">
        <button data-move="0,-1" aria-label="向上移动">▲</button>
        <button data-move="-1,0" aria-label="向左移动">◀</button>
        <button data-move="0,1" aria-label="向下移动">▼</button>
        <button data-move="1,0" aria-label="向右移动">▶</button>
        <button id="touch-interact">交互</button>
      </div>
      <div class="agent-panel">
        <div class="section-heading">
          <h2>${icon('user')} 操作者</h2><span id="mode-tag"></span>
        </div>
        <div class="agent-identity">
          <strong id="agent-name"></strong><small id="agent-detail"></small>
        </div>
        <div id="agent-status" class="agent-status"></div>
        <div class="agent-controls">
          <button id="pause" class="button compact" disabled>${icon('play')} 继续</button>
          <button id="step" class="button compact" disabled>${icon('step')} 单步</button>
          <select id="speed" aria-label="播放速度">
            <option value="700">1×</option><option value="350">2×</option><option value="1400">0.5×</option>
          </select>
        </div>
        <button id="takeover" class="text-button" hidden>由我接管</button>
      </div>
    </section>

    <aside class="hud">
      <section class="quest-panel">
        <div class="section-heading">
          <h2>${icon('flag')} 当前任务</h2><span class="quest-kicker"></span>
        </div>
        <h3 id="quest-title"></h3>
        <small id="world-subtitle" hidden></small>
        <p class="quest-description" id="quest-description"></p>
        <div class="quest-progress">
          <span>任务进度</span><strong id="quest-progress-label"></strong>
          <div class="progress-track"><div id="quest-progress-bar"></div></div>
        </div>
        <ol id="quest-list" class="quest-list"></ol>
        <div class="quest-reward">
          <span>完成奖励</span><span>${icon('gem')} <b>150</b> XP</span><span class="gold">◈ <b>50</b> 金币</span>
        </div>
      </section>
      <div class="destinations">
        <button class="journal-link" data-open-journey>
          <span class="route-art map-art" aria-hidden="true"></span>
          <span>主线日志</span>${icon('chevron')}
        </button>
        <button class="garden-link" data-open-garden hidden></button>
      </div>
    </aside>
  </main>

  <dialog id="run-details" aria-labelledby="details-heading">
    <div class="section-heading">
      <h2 id="details-heading">${icon('book')} 远征详情</h2>
      <span id="connection" class="connection">正在连接</span>
      <button class="icon-button" id="close-details" aria-label="关闭">${icon('close')}</button>
    </div>
    <h3 id="details-quest"></h3>
    <p class="quest-description" id="details-description"></p>
    <div class="run-metrics">
      <div><span>行动</span><strong id="metric-actions"></strong></div>
      <div><span>耗时</span><strong id="metric-time">00:00</strong></div>
      <div><span>费用</span><strong id="metric-cost">$0.000</strong></div>
    </div>
    <section class="activity-panel">
      <div class="section-heading">
        <h2>${icon('history')} 行动轨迹 <span id="event-count">0</span></h2>
        <select id="log-filter" aria-label="日志过滤">
          <option value="all">全部事件</option><option value="challenge">挑战事件</option><option value="quest">任务事件</option>
        </select>
      </div>
      <div id="event-log" class="event-log" role="log" aria-label="行动事件"></div>
    </section>
    <footer class="provenance-note">
      ${icon('book')}<p></p>
      <button class="text-button" id="end-run" hidden>结束本次运行</button>
    </footer>
  </dialog>
  <dialog id="panel"><div id="panel-content"></div></dialog>
  <div id="toast" role="status" aria-live="polite"></div>
`;
