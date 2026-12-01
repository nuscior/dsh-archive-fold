/**
 * Archived conversations fold — client half of dsh-archive-fold.
 *
 * The shipped sidebar renders archived Sessions inline inside their own
 * Workspace section. This plugin collapses them per Workspace: every
 * Workspace section keeps a trailing "Archived N" row, and the inline archived
 * rows are hidden so the same conversation appears only once.
 *
 * The sidebar exposes no slot inside the browsing region, so the fold rows are
 * appended to each Workspace section element and kept there by a
 * MutationObserver. Only our own nodes are created, moved and removed; host
 * rows are left untouched.
 */
window.__ModuleLoader__.load({
  id: 'dsh-archive-fold',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const { useEffect } = React;

    const STYLE_ID = 'dsh-archive-fold-style';
    const OPEN_KEY = 'dsh-archive-fold:open';
    const WORKSPACE_PREFIX = 'workspace:';
    const SESSION_SELECTOR = '[data-row-key^="session:"], [data-row-key^="overflow:"]';
    const SCROLLPORT = '[data-sidebar-scrollport]';

    const DICT = {
      zh: { title: '已归档', unarchive: '取消归档', working: '取消中…' },
      en: { title: 'Archived', unarchive: 'Unarchive', working: 'Working…' },
    };

    const ICONS = {
      chevron: '<svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 1.5 7 5 3.5 8.5"/></svg>',
      archive: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round" aria-hidden="true" style="display:block"><path d="M2.5 6.5h11V13a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1z"/><path d="M2 2.5h12v4H2z"/><path d="M7 9.5 8.8 11 7 12.5" stroke-linecap="round"/></svg>',
    };

    const CSS = [
      '.daf-group{margin:2px 0;box-sizing:border-box;padding-inline-start:calc(var(--dsh-sidebar-row-padding,8px) + var(--dsh-workspace-indent,0px) + 6px);padding-inline-end:calc(var(--dsh-sidebar-row-padding,8px) + 6px);font:inherit;}',
      '.daf-header{display:flex;align-items:center;gap:6px;width:100%;height:30px;padding:0 8px 0 6px;border:0;border-radius:var(--dsw-radius-md);background:transparent;color:var(--dsw-alias-label-secondary);cursor:pointer;font:inherit;font-size:12px;line-height:1;text-align:left;}',
      '.daf-header:hover{background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary);}',
      '.daf-header:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:-2px;}',
      '.daf-chevron{flex:0 0 auto;display:inline-flex;align-items:center;justify-content:center;width:10px;height:10px;transition:transform .15s ease;}',
      '.daf-group[data-open="true"] .daf-chevron{transform:rotate(90deg);}',
      '.daf-icon{flex:0 0 auto;display:inline-flex;align-items:center;color:var(--dsw-alias-state-idle-primary);}',
      '.daf-label{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}',
      '.daf-count{flex:0 0 auto;min-width:18px;padding:0 5px;border-radius:9px;background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-secondary);font-size:11px;line-height:18px;text-align:center;font-variant-numeric:tabular-nums;}',
      '.daf-body{margin:0;padding:2px 0 4px 16px;max-height:min(40vh,320px);overflow-y:auto;overflow-x:hidden;}',
      '.daf-body[hidden]{display:none;}',
      '.daf-body::-webkit-scrollbar{width:6px;}',
      '.daf-body::-webkit-scrollbar-thumb{background:var(--dsw-alias-border-l1);border-radius:3px;}',
      '.daf-row{display:flex;align-items:center;gap:6px;height:30px;padding:0 6px 0 10px;border-radius:var(--dsw-radius-md);color:var(--dsw-alias-label-secondary);}',
      '.daf-row:hover{background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary);}',
      '.daf-row-title{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:12px;}',
      '.daf-restore{flex:0 0 auto;display:inline-flex;align-items:center;justify-content:center;height:22px;padding:0 7px;border:1px solid var(--dsw-alias-border-l1);border-radius:6px;background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:11px;line-height:1;cursor:pointer;white-space:nowrap;}',
      '.daf-restore:hover{border-color:var(--dsw-alias-brand-primary);color:var(--dsw-alias-brand-primary);}',
      '.daf-restore:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px;}',
      '.daf-restore:disabled{cursor:default;opacity:.4;}',
      // The shipped "Archived only" view already is the archived list: stand down.
      'body:has([data-row-key^="session:"][aria-description]):not(:has([data-row-key^="session:"]:not([aria-description]))) .daf-group{display:none;}',
      // Each archived conversation appears in its group fold, not twice.
      'body:has([data-row-key^="session:"]:not([aria-description])) [data-sidebar-scrollport] [data-row-key^="session:"][aria-description]{display:none;}',
    ].join('\n');

    /** Pick the built-in dictionary for the active locale. */
    function dictFor(ctx) {
      let active = '';
      try {
        active = String((ctx.locale.getLocale() || {}).active || '');
      } catch (error) {
        active = '';
      }
      const lower = active.toLowerCase();
      if (lower.indexOf('zh') === 0) return DICT.zh;
      return DICT[lower.split('-')[0]] || DICT.en;
    }

    function readOpenMap() {
      try {
        const raw = window.localStorage.getItem(OPEN_KEY);
        const parsed = raw === null ? null : JSON.parse(raw);
        return parsed !== null && typeof parsed === 'object' ? parsed : {};
      } catch (error) {
        return {};
      }
    }

    function writeOpenMap(map) {
      try {
        window.localStorage.setItem(OPEN_KEY, JSON.stringify(map));
      } catch (error) {
        /* Keep the in-memory state when storage is unavailable. */
      }
    }

    function element(tag, className, text) {
      const node = document.createElement(tag);
      if (className !== undefined) node.className = className;
      if (text !== undefined) node.textContent = text;
      return node;
    }

    function icon(className, markup) {
      const node = element('span', className);
      node.innerHTML = markup;
      return node;
    }

    /**
     * Keeps one fold row at the end of every Workspace section.
     * Host rows are read, never moved; only nodes created here are touched.
     */
    function createController(ctx) {
      const nodes = new Map();
      const openMap = readOpenMap();
      let data = { byId: {}, archivedIds: [], workspaces: [] };
      let observer = null;
      let observedRoot = null;
      let scheduled = false;
      let disposed = false;

      function schedule() {
        if (scheduled || disposed) return;
        scheduled = true;
        window.requestAnimationFrame(() => {
          scheduled = false;
          if (!disposed) sync();
        });
      }

      function observe(root) {
        if (observedRoot === root && observer !== null) return;
        if (observer !== null) observer.disconnect();
        observedRoot = root;
        observer = new MutationObserver(() => { schedule(); });
        observer.observe(root, { childList: true, subtree: true });
      }

      function removeNode(key) {
        const entry = nodes.get(key);
        if (entry === undefined) return;
        entry.root.remove();
        nodes.delete(key);
      }

      function removeAll() {
        for (const key of [...nodes.keys()]) removeNode(key);
      }

      function dispose() {
        disposed = true;
        if (observer !== null) observer.disconnect();
        observer = null;
        observedRoot = null;
        removeAll();
      }

      function applyOpen(key) {
        const entry = nodes.get(key);
        if (entry === undefined) return;
        const open = openMap[key] === true;
        entry.body.hidden = !open;
        entry.root.setAttribute('data-open', open ? 'true' : 'false');
        entry.header.setAttribute('aria-expanded', open ? 'true' : 'false');
      }

      function toggle(key) {
        openMap[key] = openMap[key] !== true;
        writeOpenMap(openMap);
        applyOpen(key);
      }

      function buildRow(item, dict) {
        const row = element('div', 'daf-row');
        row.title = item.title;
        row.appendChild(element('span', 'daf-row-title', item.title));
        const restore = element('button', 'daf-restore', dict.unarchive);
        restore.type = 'button';
        restore.title = dict.unarchive;
        restore.setAttribute('aria-label', dict.unarchive + ' ' + item.title);
        restore.addEventListener('click', (event) => {
          event.preventDefault();
          event.stopPropagation();
          if (restore.disabled) return;
          restore.disabled = true;
          restore.textContent = dict.working;
          Promise.resolve()
            .then(() => ctx.uiWorkspace.unarchiveSession(item.id))
            .catch((error) => {
              restore.disabled = false;
              restore.textContent = dict.unarchive;
              console.warn('archive-fold: unarchive failed', error);
            });
        });
        row.appendChild(restore);
        return row;
      }

      function rebuild(entry, items, dict) {
        entry.body.textContent = '';
        const sorted = [...items].sort((left, right) => right.updatedAt - left.updatedAt);
        for (const item of sorted) entry.body.appendChild(buildRow(item, dict));
        entry.signature = items.map(item => item.id + '\u0000' + item.title).join('\u0001');
      }

      function renderGroup(key, items, section, dict) {
        let entry = nodes.get(key);
        if (entry === undefined) {
          const root = element('div', 'daf-group');
          root.setAttribute('data-archive-group', key);
          const header = element('button', 'daf-header');
          header.type = 'button';
          header.appendChild(icon('daf-chevron', ICONS.chevron));
          header.appendChild(icon('daf-icon', ICONS.archive));
          const label = element('span', 'daf-label');
          header.appendChild(label);
          const count = element('span', 'daf-count');
          header.appendChild(count);
          const body = element('div', 'daf-body');
          body.hidden = true;
          root.appendChild(header);
          root.appendChild(body);
          header.addEventListener('click', (event) => {
            event.preventDefault();
            event.stopPropagation();
            toggle(key);
          });
          entry = { root, header, body, label, count, signature: '' };
          nodes.set(key, entry);
        }
        entry.label.textContent = dict.title;
        entry.count.textContent = String(items.length);
        const signature = items.map(item => item.id + '\u0000' + item.title).join('\u0001') + '\u0002' + dict.unarchive;
        if (entry.signature !== signature) rebuild(entry, items, dict);
        applyOpen(key);
        if (section.lastElementChild !== entry.root) section.appendChild(entry.root);
      }

      /** The section element that owns this Workspace header and its rows. */
      function findSection(header) {
        let node = header.parentElement;
        while (node !== null) {
          if (node.matches('[role="tree"]') || node.matches(SCROLLPORT)) return null;
          if (node.querySelector(SESSION_SELECTOR) !== null) return node;
          node = node.parentElement;
        }
        return null;
      }

      function sync(input) {
        if (input !== undefined && input !== null) data = input;
        if (disposed) return;
        const root = document.querySelector(SCROLLPORT);
        if (root === null) {
          removeAll();
          return;
        }
        observe(root);
        const dict = dictFor(ctx);
        const byId = data.byId || {};
        const archived = Array.isArray(data.archivedIds) ? data.archivedIds : [];
        const workspaceIds = new Set();
        const membership = new Map();
        for (const workspace of data.workspaces || []) {
          workspaceIds.add(workspace.workspaceId);
          for (const sessionId of workspace.sessionIds || []) membership.set(sessionId, workspace.workspaceId);
        }
        const perGroup = new Map();
        const ungrouped = [];
        for (const sessionId of archived) {
          const summary = byId[sessionId];
          const item = {
            id: sessionId,
            title: (summary !== undefined && summary.displayTitle) || sessionId,
            updatedAt: (summary !== undefined && typeof summary.updatedAt === 'number') ? summary.updatedAt : 0,
          };
          const workspaceId = membership.get(sessionId);
          if (workspaceId === undefined) {
            ungrouped.push(item);
            continue;
          }
          const bucket = perGroup.get(workspaceId);
          if (bucket === undefined) perGroup.set(workspaceId, [item]);
          else bucket.push(item);
        }
        const seen = new Set();
        const headers = root.querySelectorAll('[data-row-key^="' + WORKSPACE_PREFIX + '"]');
        for (const header of headers) {
          const rowKey = header.getAttribute('data-row-key') || '';
          const key = rowKey.slice(WORKSPACE_PREFIX.length);
          const items = workspaceIds.has(key) ? (perGroup.get(key) || []) : ungrouped;
          const section = items.length === 0 ? null : findSection(header);
          if (section === null) {
            removeNode(key);
            continue;
          }
          seen.add(key);
          renderGroup(key, items, section, dict);
        }
        for (const key of [...nodes.keys()]) {
          if (!seen.has(key)) removeNode(key);
        }
      }

      return { sync, dispose, schedule };
    }

    return {
      inject: ['slots', 'locale', 'uiWorkspace'],
      apply(ctx) {
        ctx.effect(() => {
          // 清掉旧调试浮层（早期验证时留下的节点）。
          const leftover = document.getElementById('daf-debug');
          if (leftover !== null) leftover.remove();
        });

        ctx.effect(() => {
          if (document.getElementById(STYLE_ID) !== null) return;
          const style = document.createElement('style');
          style.id = STYLE_ID;
          style.textContent = CSS;
          document.head.appendChild(style);
          return () => { style.remove(); };
        });

        const controller = createController(ctx);
        ctx.effect(() => () => { controller.dispose(); });

        const EMPTY_SESSION_STATE = { byId: {} };
        const EMPTY_WORKSPACE_STATE = { archivedSessionIds: [], items: [] };

        /** HOC layer: only drives the synchronizer, the New-session row is untouched. */
        function ArchiveFoldLayer(props) {
          const { children, useSessions, useWorkspaces } = props;
          const useSessionList = typeof useSessions === 'function'
            ? useSessions
            : (selector) => selector(EMPTY_SESSION_STATE);
          const useWorkspaceList = typeof useWorkspaces === 'function'
            ? useWorkspaces
            : (selector) => selector(EMPTY_WORKSPACE_STATE);
          const byId = useSessionList((state) => state.byId);
          const archivedIds = useWorkspaceList((state) => state.archivedSessionIds);
          const workspaces = useWorkspaceList((state) => state.items);
          useEffect(() => {
            controller.sync({ byId, archivedIds, workspaces });
          }, [byId, archivedIds, workspaces]);
          return children;
        }

        ctx.slots.inject('sidebar.session.action', () => ctx.slots.register({
          name: 'sidebar.session.action',
          id: 'archive-fold',
          order: 100,
        }, ArchiveFoldLayer));
      },
    };
  },
});
