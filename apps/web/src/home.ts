import { languageMenu } from './i18n';
import { icon } from './icons';
import { flowerArt } from './garden-art';
import { pages } from './runtime';
import './home.css';

interface MenuState {
  connected: boolean;
  offline: boolean;
  canResume: boolean;
  tasks: string;
  environments: number;
}

export function homeMenu({ connected, offline, canResume, tasks, environments }: MenuState) {
  const status = pages
    ? offline ? '加载失败，请刷新页面' : connected ? '本机存档' : '正在加载游戏…'
    : offline ? '未连接后端 · 请运行 cargo run -p geb-server'
      : connected ? '本地核心已连接' : '正在连接 Rust 游戏服务…';
  const action = (id: string, glyph: string, text: string, primary = false) => `
    <button id="${id}" class="menu-action${primary ? ' highlighted' : ''}" ${primary ? 'autofocus' : ''} ${pages && !connected ? 'disabled' : ''}>
      ${icon(glyph)}<span>${text}</span>
    </button>`;

  return `
    <div class="welcome">
      <div class="guild-sky" aria-hidden="true">
        <i></i><i></i><i></i><i></i><i></i><i></i>
      </div>
      <header class="welcome-header">
        <div class="welcome-mark"><span class="guild-compass"></span>GEB</div>
        <div class="menu-tools">
          ${languageMenu()}
          <button class="menu-sound" data-quiet aria-label="静谧模式">${icon('moon')}</button>
          <button class="menu-sound" data-music aria-label="开启背景音乐"></button>
          <button class="menu-sound" data-sound aria-label="开启游戏音效"></button>
        </div>
      </header>

      <div class="title-menu">
        <h2 class="guild-title"><span class="sr-only">The Guild</span></h2>
        <div class="guild-caption">Game for Every Benchmark</div>
        <div class="menu-actions">
          ${canResume ? action('resume-last', 'play', '继续上次远征', true) : ''}
          ${action('start-human', 'compass', '开始冒险', !canResume)}
          ${action('start-agent', 'robot', '观看 Agent')}
        </div>
        <div class="menu-rule" aria-hidden="true"><i></i></div>
        <div class="menu-routes">
          <button data-open-journey title="从公会的符文，到遗迹的拓印，再到未知迷宫中的回声。">
            <span class="route-art map-art" aria-hidden="true"></span>
            <span>失联的航路</span><small>主线</small>${icon('chevron')}
          </button>
          <button ${pages ? 'data-open-maze' : 'data-open-corridor'} title="${pages ? '折返迷廊' : '雾里的纸船在等回信。试出两拍灯号，决定这束光的去处，再和小灯灵一起探索远方。'}" ${pages && !connected ? 'disabled' : ''}>
            <span class="route-art gate-art" aria-hidden="true"></span>
            <span>${pages ? '折返迷廊' : '异律回廊'}</span><small>闯关</small>${icon('chevron')}
          </button>
          <button data-open-garden title="旋转水渠，引泉水浇花">
            <span class="route-art garden-art" aria-hidden="true">${flowerArt(0, true)}</span>
            <span>溪畔花园</span><small>不限时</small>${icon('chevron')}
          </button>
          ${pages ? `<button id="open-handbook">
            <span class="route-art book-art" aria-hidden="true"></span>
            <span>冒险手册</span><small>玩法</small>${icon('chevron')}
          </button>` : `<button id="open-benchmarks" ${connected ? '' : 'disabled'}
            title="搜索与阅读原题，选择本地挑战 · ${environments} 个真实交互环境">
            <span class="route-art book-art" aria-hidden="true"></span>
            <span>Benchmark 题库</span><small>${connected ? `${tasks} 题` : ''}</small>${icon('chevron')}
          </button>`}
        </div>
      </div>

      <div class="welcome-bottom">
        <div class="core-info">
          <span id="welcome-status" role="status" class="connection ${offline ? 'offline' : connected ? 'online' : ''}">${status}</span>
          <span class="menu-version">v0.4</span>
        </div>
        <nav class="menu-shortcuts">
          <button id="open-worlds" aria-label="远征地图" title="远征地图" ${connected ? '' : 'disabled'}>${icon('map')}<span>远征地图</span></button>
          <button id="open-history">${icon('history')} 运行记录</button>
        </nav>
      </div>
    </div>`;
}
