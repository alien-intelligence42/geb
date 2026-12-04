import { formatLocale, localizeHTML, translateText } from './i18n';
import './catalog.css';
import type { ImportedTask, Pack, TaskDetail, TaskPage } from './types';

const esc = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
const count = (value: number) => value.toLocaleString(formatLocale);
const playable = (task: ImportedTask) => task.playable ?? ['gsm8k', 'arc'].includes(task.kind);
const sourceLink = (url: string, label: string) => /^https?:\/\//i.test(url) ? `<a href="${esc(url)}" target="_blank" rel="noreferrer">${label} ↗</a>` : '';

interface CatalogOptions {
  packs: Pack[];
  modelConfigured: boolean;
  request: (path: string) => Promise<unknown>;
  start: (task: ImportedTask, actor: 'human' | 'agent') => void;
  back: () => void;
}

/** Only a page of summaries is retained. Opening a task fetches its public details. */
export class TaskCatalog {
  private pack = '';
  private split = '';
  private query = '';
  private offset = 0;
  private readonly limit = 24;
  private revision = 0;
  private debounce = 0;
  private workerReady = false;

  constructor(private host: HTMLElement, private options: CatalogOptions) {}

  open(pack = '') {
    this.pack = pack;
    this.render();
    void this.load();
  }

  private render() {
    this.host.innerHTML = localizeHTML(`
      <p class="modal-intro">浏览已收录的 Benchmark 原题，按题目、来源 ID 或数据切分查找。可挑战的题目使用本地验证协议，成绩标为 UNVERIFIED。</p>
      <form class="catalog-filters" role="search">
        <label class="catalog-query">搜索题目<input type="search" id="catalog-query" placeholder="题目关键词、标题或来源 ID" value="${esc(this.query)}" maxlength="200"></label>
        <label>Benchmark<select id="catalog-pack" aria-label="Benchmark"><option value="">全部 Benchmark（${count(this.options.packs.reduce((n, pack) => n + pack.imported_tasks, 0))}）</option>${this.options.packs.map(pack => `<option value="${esc(pack.id)}" ${pack.id === this.pack ? 'selected' : ''}>${esc(pack.name)}（${count(pack.imported_tasks)}）</option>`).join('')}</select></label>
        <label>数据切分<select id="catalog-split" aria-label="数据切分"><option value="">全部切分</option>${this.split ? `<option selected>${esc(this.split)}</option>` : ''}</select></label>
        <button class="button compact" type="submit">搜索</button>
      </form>
      <div class="catalog-summary" aria-live="polite" id="catalog-summary">正在读取题库…</div>
      <div id="catalog-status"></div>
      <div class="imported-list" id="catalog-list" aria-busy="true"></div>
      <nav class="catalog-pagination" aria-label="题库分页"><button class="button compact" id="catalog-prev" disabled>上一页</button><span id="catalog-page" aria-live="polite"></span><button class="button compact" id="catalog-next" disabled>下一页</button></nav>
      <button class="text-button catalog-back" id="catalog-worlds">返回远征地图</button>`);
    const query = this.host.querySelector<HTMLInputElement>('#catalog-query')!;
    query.oninput = () => {
      this.query = query.value.trim();
      this.offset = 0;
      this.revision++;
      this.setBusy();
      window.clearTimeout(this.debounce);
      this.debounce = window.setTimeout(() => void this.load(), 250);
    };
    this.host.querySelector<HTMLFormElement>('form')!.onsubmit = event => {
      event.preventDefault();
      window.clearTimeout(this.debounce);
      this.query = query.value.trim();
      this.offset = 0;
      void this.load();
    };
    this.host.querySelector<HTMLSelectElement>('#catalog-pack')!.onchange = event => {
      this.pack = (event.target as HTMLSelectElement).value;
      this.split = '';
      this.offset = 0;
      void this.load();
    };
    this.host.querySelector<HTMLSelectElement>('#catalog-split')!.onchange = event => {
      this.split = (event.target as HTMLSelectElement).value;
      this.offset = 0;
      void this.load();
    };
    this.host.querySelector<HTMLButtonElement>('#catalog-prev')!.onclick = () => {
      this.offset = Math.max(0, this.offset - this.limit);
      void this.load(true);
    };
    this.host.querySelector<HTMLButtonElement>('#catalog-next')!.onclick = () => {
      this.offset += this.limit;
      void this.load(true);
    };
    this.host.querySelector<HTMLButtonElement>('#catalog-worlds')!.onclick = this.options.back;
  }

  private setBusy() {
    this.host.querySelector('#catalog-list')?.setAttribute('aria-busy', 'true');
    this.host.querySelectorAll<HTMLButtonElement>('.catalog-pagination button, [data-import-human], [data-import-agent], [data-task-detail]').forEach(button => button.disabled = true);
    const status = this.host.querySelector('#catalog-summary');
    if (status) status.textContent = translateText('正在读取题库…');
  }

  private async load(scroll = false) {
    window.clearTimeout(this.debounce);
    const revision = ++this.revision;
    this.setBusy();
    const params = new URLSearchParams({offset: String(this.offset), limit: String(this.limit)});
    if (this.pack) params.set('pack', this.pack);
    if (this.split) params.set('split', this.split);
    if (this.query) params.set('q', this.query);
    try {
      const page = await this.options.request(`/tasks?${params}`) as TaskPage;
      if (!this.host.isConnected || revision !== this.revision) return;
      this.workerReady = page.worker_ready;
      this.offset = page.offset;
      this.host.querySelector('#catalog-summary')!.textContent = translateText(`共收录 ${count(page.catalog_total)} 题 · 当前筛选 ${count(page.total)} 题${page.total ? ` · 显示 ${count(page.offset + 1)}–${count(page.offset + page.tasks.length)}` : ''}`);
      const sourceIssues = (page.sources ?? []).filter(source => (!this.pack || source.pack === this.pack) && !['complete', 'native'].includes(source.status));
      this.host.querySelector('#catalog-status')!.innerHTML = localizeHTML(`${page.import_errors ? `<p class="setup-note">有 ${count(page.import_errors)} 个题目文件未能载入，请检查导入记录。</p>` : ''}${!page.worker_ready && page.tasks.some(playable) ? '<p class="setup-note">本地验证服务尚未就绪，仍可阅读原题。</p>' : ''}${sourceIssues.map(source => `<p class="setup-note"><strong>${esc(this.options.packs.find(pack => pack.id === source.pack)?.name ?? source.pack)} · ${source.status === 'blocked' ? '待导入' : '导入未完成'}</strong><br>${esc(source.reason ?? '请查看题库导入记录。')} ${sourceLink(source.source_url, '查看来源')}</p>`).join('')}`);
      this.host.querySelector('#catalog-split')!.innerHTML = localizeHTML(`<option value="">全部切分</option>${page.splits.map(item => `<option value="${esc(item.split)}" ${item.split === this.split ? 'selected' : ''}>${esc(item.split)}（${count(item.count)}）</option>`).join('')}`);
      const list = this.host.querySelector<HTMLElement>('#catalog-list')!;
      list.innerHTML = localizeHTML(page.tasks.length ? page.tasks.map(task => this.card(task)).join('') : this.empty());
      list.setAttribute('aria-busy', 'false');
      this.host.querySelector('#catalog-page')!.textContent = translateText(page.total ? `第 ${Math.floor(page.offset / this.limit) + 1} / ${Math.ceil(page.total / this.limit)} 页` : '0 题');
      this.host.querySelector<HTMLButtonElement>('#catalog-prev')!.disabled = page.offset === 0;
      this.host.querySelector<HTMLButtonElement>('#catalog-next')!.disabled = page.offset + page.tasks.length >= page.total;
      this.bindTasks(page.tasks);
      if (scroll) this.host.querySelector('.catalog-filters')!.scrollIntoView({block: 'start'});
    } catch (error) {
      if (!this.host.isConnected || revision !== this.revision) return;
      this.host.querySelector('#catalog-summary')!.textContent = translateText('题库读取失败');
      this.host.querySelector('#catalog-list')!.innerHTML = localizeHTML(`<div class="empty-state">${esc((error as Error).message)}<br><button class="button compact" id="catalog-retry">重新读取</button></div>`);
      this.host.querySelector('#catalog-list')!.setAttribute('aria-busy', 'false');
      this.host.querySelector<HTMLButtonElement>('#catalog-retry')!.onclick = () => void this.load();
    }
  }

  private empty() {
    const pack = this.options.packs.find(pack => pack.id === this.pack);
    if (this.query || this.split) return '<div class="empty-state">没有符合条件的题目。试试其他关键词，或选择全部切分。</div>';
    return `<div class="empty-state">${pack ? `${esc(pack.name)} 尚未导入源题目。` : '尚未导入源题目。'}<br>${pack?.interactive_ready ? `该区域已收录 ${count(pack.interactive_tasks ?? 0)} 个真实交互环境。<br><button class="button compact" data-open-arc>进入真实交互环境</button>` : '完成题库导入后，题目会显示在这里。'}${pack ? `<p>${sourceLink(pack.upstream_url, '查看官方题库')}</p>` : ''}</div>`;
  }

  private card(task: ImportedTask) {
    return `<article data-task-id="${esc(task.id)}"><div class="challenge-meta"><span class="native-badge">${playable(task) ? '可挑战 · UNVERIFIED' : '已收录原题'}</span><span>${esc(task.provenance.split)}</span></div><h3 translate="no">${esc(task.title)}</h3><p>${esc(this.options.packs.find(pack => pack.id === task.pack)?.name ?? task.pack)} · ${esc(task.provenance.license)}<br>版本 ${esc(task.provenance.upstream_version.slice(0, 12))}<br>源任务 ID：${esc(task.upstream_task_id)}</p>${!playable(task) ? `<p class="catalog-availability" ${task.availability_reason?'translate="no"':''}>${esc(task.availability_reason ?? '可阅读题目，评测环境尚未接入。')}</p>` : ''}<div class="catalog-links"><button class="text-button" data-task-detail="${esc(task.id)}">阅读原题</button>${sourceLink(task.provenance.source_url, '查看来源')}</div>${this.actions(task)}</article>`;
  }

  private actions(task: ImportedTask) {
    if (!playable(task)) return '';
    return `<div class="welcome-actions"><button class="button primary compact" data-import-human="${esc(task.id)}" ${this.workerReady ? '' : 'disabled'}>真人挑战</button><button class="button compact" data-import-agent="${esc(task.id)}" ${this.workerReady && this.options.modelConfigured ? '' : 'disabled'}>配置模型挑战</button></div>`;
  }

  private bindTasks(tasks: ImportedTask[]) {
    this.host.querySelectorAll<HTMLButtonElement>('[data-import-human]').forEach(button => button.onclick = () => this.options.start(tasks.find(task => task.id === button.dataset.importHuman)!, 'human'));
    this.host.querySelectorAll<HTMLButtonElement>('[data-import-agent]').forEach(button => button.onclick = () => this.options.start(tasks.find(task => task.id === button.dataset.importAgent)!, 'agent'));
    this.host.querySelectorAll<HTMLButtonElement>('[data-task-detail]').forEach(button => button.onclick = () => void this.detail(tasks.find(task => task.id === button.dataset.taskDetail)!));
  }

  private async detail(task: ImportedTask) {
    const revision = ++this.revision;
    window.clearTimeout(this.debounce);
    this.host.innerHTML = localizeHTML('<p class="empty-state" role="status">正在读取原题…</p><button class="text-button" id="catalog-return">返回题目列表</button>');
    this.bindReturn();
    try {
      const detail = await this.options.request(`/tasks/${encodeURIComponent(task.id)}`) as TaskDetail;
      if (!this.host.isConnected || revision !== this.revision) return;
      const data = detail.public_data as {context?: unknown; requirements?: unknown} | null;
      const context = typeof data?.context === 'string' ? `<section class="catalog-context"><h4>任务上下文</h4><div class="catalog-prompt" translate="no">${esc(data.context)}</div></section>` : '';
      const requirements = typeof data?.requirements === 'string' ? `<p class="setup-note" translate="no">${esc(data.requirements)}</p>` : '';
      const otherData = detail.public_data && Object.fromEntries(Object.entries(Object(detail.public_data)).filter(([key]) => !['context', 'requirements'].includes(key)));
      this.host.innerHTML = localizeHTML(`<button class="text-button" id="catalog-return">返回题目列表</button><article class="catalog-detail"><div class="challenge-meta"><span class="native-badge">${playable(detail.task) ? 'UNVERIFIED' : '已收录原题'}</span><span>${esc(detail.task.provenance.split)}</span></div><h3 translate="no">${esc(detail.task.title)}</h3><div class="catalog-prompt" translate="no">${esc(detail.prompt)}</div>${context}${requirements}${otherData && Object.keys(otherData).length ? `<details><summary>公开任务资料</summary><pre>${esc(JSON.stringify(otherData, null, 2))}</pre></details>` : ''}<p class="catalog-provenance">源任务 ID：${esc(detail.task.upstream_task_id)}<br>${esc(detail.task.provenance.license)} · 版本 ${esc(detail.task.provenance.upstream_version)}<br>${sourceLink(detail.task.provenance.source_url, '查看来源')}</p>${!playable(detail.task) ? `<p class="setup-note" ${detail.task.availability_reason?'translate="no"':''}>${esc(detail.task.availability_reason ?? '此题已收录，所需评测环境尚未接入。')}</p>` : ''}${this.actions(detail.task)}</article>`);
      this.bindReturn();
      this.bindTasks([detail.task]);
      this.host.scrollIntoView({block: 'start'});
    } catch (error) {
      if (!this.host.isConnected || revision !== this.revision) return;
      this.host.innerHTML = localizeHTML(`<p class="empty-state">${esc((error as Error).message)}</p><button class="text-button" id="catalog-return">返回题目列表</button>`);
      this.bindReturn();
    }
  }

  private bindReturn() {
    this.host.querySelector<HTMLButtonElement>('#catalog-return')!.onclick = () => {
      this.render();
      void this.load();
    };
  }
}
