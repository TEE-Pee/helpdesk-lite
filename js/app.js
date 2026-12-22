
// HelpDesk Lite – UI layer. Hash router + views.
// SLA and automation logic comes from SLAEngine (js/sla-engine.js).

(() => {
  const $app = document.getElementById('app');
  const now = () => Date.now();
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const byId = (id) => DB.tickets.find((t) => t.id === Number(id));
  const isAdmin = () => DB.role === 'Admin';

  // ---------- formatting ----------
  function dur(ms) {
    ms = Math.abs(ms);
    const s = Math.floor(ms / 1000), m = Math.floor(s / 60), h = Math.floor(m / 60), d = Math.floor(h / 24);
    if (d) return `${d}d ${h % 24}h`;
    if (h) return `${h}h ${m % 60}m`;
    if (m >= 5) return `${m}m`;
    if (m) return `${m}m ${s % 60}s`;
    return `${s}s`;
  }

  const clock = (ts) => new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

  const when = (ts) => {
    const d = new Date(ts), today = new Date();
    const sameDay = d.toDateString() === today.toDateString();
    return sameDay ? `today ${clock(ts)}` : `${d.toLocaleDateString([], { day: 'numeric', month: 'short' })} ${clock(ts)}`;
  };

  const ICON = { ok: '●', risk: '▲', breached: '✕', paused: '‖', resolved: '✓' };
  const LABEL = { ok: 'On track', risk: 'At risk', breached: 'Breached', paused: 'Paused', resolved: 'Resolved' };

  // SLA text always has words + icon, never colour alone (NFR-6).
  function slaText(t) {
    const s = SLAEngine.state(t, DB.rules, now());
    const r = SLAEngine.remaining(t, DB.rules, now());

    if (s === 'resolved') return { s, text: `${ICON.resolved} Resolved` };
    if (s === 'breached') return { s, text: `${ICON.breached} Breached ${dur(r)} ago` };
    if (s === 'paused') return { s, text: `${ICON.paused} Paused · ${dur(r)} left` };

    return { s, text: `${s === 'risk' ? ICON.risk + ' ' : ''}${dur(r)} left` };
  }

  const slaSpan = (t) => {
    const x = slaText(t);
    return `<span class="sla ${x.s}" data-live="sla" data-id="${t.id}">${esc(x.text)}</span>`;
  };

  const chip = (txt, cls = txt) => `<span class="chip ${esc(cls)}">${esc(txt)}</span>`;

  // ---------- shell ----------
  const NAV = [
    ['dashboard', 'Dashboard'],
    ['tickets', 'Tickets'],
    ['sla', 'SLA Rules'],
    ['automation', 'Automation'],
    ['reports', 'Reports'],
    ['settings', 'Settings']
  ];

  function shell(active, { title, sub, actions = '' }, body) {
    const unread = DB.notifications.filter((n) => !n.read).length;

    return `<div class="shell">
      <aside class="sidebar">
        <div class="brand">HelpDesk Lite</div>
        <div class="brand-sub">IT Support Ticketing</div>
        <nav class="nav">${NAV.map(([k, l]) => `<a href="#/${k}" class="${active === k ? 'active' : ''}">${l}</a>`).join('')}</nav>
        <div class="grow"></div>
        <div class="side-foot">Built on Trudesk · DCIT 321 C15</div>
      </aside>

      <main class="main">
        <div class="utility">
          <label class="muted" style="font-size:13px">View as
            <select class="input" data-action="role" style="width:auto;display:inline-block;padding:6px 10px;margin-left:6px">
              ${['Admin', 'Agent'].map((r) => `<option ${DB.role === r ? 'selected' : ''}>${r}</option>`).join('')}
            </select>
          </label>

          <button class="bell" data-action="bell" aria-label="Notifications">🔔${unread ? `<b>${unread}</b>` : ''}</button>
          <div class="avatar" title="${esc(DB.user.name)}">${DB.user.initials}</div>
        </div>

        ${DB.ui.bell ? bellPanel() : ''}

        <div class="topbar">
          <div>
            <h1>${esc(title)}</h1>
            <div class="sub">${esc(sub)}</div>
          </div>
          <div class="actions">${actions}</div>
        </div>

        ${body}
      </main>
    </div>`;
  }

  function bellPanel() {
    const items = DB.notifications.length
      ? DB.notifications.map((n, i) =>
        `<button type="button" class="it ${n.read ? '' : 'unread'}" data-action="open-notif" data-i="${i}">
          <b>${n.read ? '' : '● '}</b>${esc(n.text)}
          <div class="faint" style="margin-top:4px">${when(n.at)}</div>
        </div>`
      ).join('')
      : '<div class="it muted">No notifications</div>';

    return `<div class="panel">
      <div style="padding:12px 16px;font-weight:600">Notifications</div>
      ${items}
    </div>`;
  }

  // ---------- views ----------
  function ticketTable(list, { checkbox = false } = {}) {
    if (!list.length) {
      return '<div class="card muted" style="text-align:center">No tickets match.</div>';
    }

    return `<table>
      <thead>
        <tr>
          <th>ID</th><th>Subject</th><th>Requester</th><th>Assignee</th><th>Priority</th><th>SLA</th><th>Status</th>
        </tr>
      </thead>
      <tbody>
        ${list.map((t) => `<tr data-href="#/ticket/${t.id}" tabindex="0" role="link" aria-label="Open ticket ${t.id}: ${esc(t.subject)}">
          <td><b>#${t.id}</b></td>
          <td>${esc(t.subject)}</td>
          <td>${esc(t.requester)}</td>
          <td class="${t.assignee === 'Unassigned' ? 'faint' : ''}">${esc(t.assignee)}</td>
          <td>${chip(t.priority)}</td>
          <td>${slaSpan(t)}</td>
          <td>${chip(t.status)}</td>
        </tr>`).join('')}
      </tbody>
    </table>`;
  }

  const sortBySla = (a, b) => {
    const ra = a.status === 'Resolved' ? Infinity : SLAEngine.remaining(a, DB.rules, now());
    const rb = b.status === 'Resolved' ? Infinity : SLAEngine.remaining(b, DB.rules, now());
    return ra - rb;
  };

  function viewDashboard() {
    const n = now();
    const st = (t) => SLAEngine.state(t, DB.rules, n);
    const open = DB.tickets.filter((t) => t.status !== 'Resolved');
    const risk = open.filter((t) => st(t) === 'risk').length;
    const breached = open.filter((t) => st(t) === 'breached').length;
    const resolved = DB.tickets.filter((t) => t.status === 'Resolved').length;

    return shell('dashboard', {
      title: 'Dashboard',
      sub: 'Live view of open tickets and SLA status',
      actions: `<a class="btn" href="#/tickets">View all</a><a class="btn primary" href="#/new">+ New Ticket</a>`
    },
    `<div class="stats">
      <div class="stat"><div class="l">Open tickets</div><div class="v">${open.length}</div></div>
      <div class="stat"><div class="l">▲ Due soon (SLA)</div><div class="v amber">${risk}</div></div>
      <div class="stat"><div class="l">✕ SLA breached</div><div class="v red">${breached}</div></div>
      <div class="stat"><div class="l">✓ Resolved today</div><div class="v green">${resolved}</div></div>
    </div>
    ${ticketTable(open.slice().sort(sortBySla).slice(0, 7))}`);
  }

  const TABS = [
    ['all', 'All'],
    ['open', 'Open'],
    ['mine', 'Assigned to me'],
    ['risk', 'Due soon'],
    ['breached', 'Breached'],
    ['resolved', 'Resolved']
  ];

  function filterTab(tab) {
    const n = now();

    return DB.tickets.filter((t) => {
      const s = SLAEngine.state(t, DB.rules, n);

      if (tab === 'open') return t.status !== 'Resolved';
      if (tab === 'mine') return t.assignee === DB.user.name;
      if (tab === 'risk') return s === 'risk';
      if (tab === 'breached') return s === 'breached';
      if (tab === 'resolved') return t.status === 'Resolved';

      return true;
    });
  }

  function viewTickets(params) {
    const tab = params.get('tab') || 'all';
    const q = DB.ui.q.toLowerCase();

    const list = filterTab(tab)
      .filter((t) => !q || `#${t.id} ${t.subject} ${t.requester}`.toLowerCase().includes(q))
      .sort(sortBySla);

    return shell('tickets', {
      title: 'Tickets',
      sub: 'Every ticket across all queues, sorted by SLA due time',
      actions: `<a class="btn primary" href="#/new">+ New Ticket</a>`
    },
    `<div class="tabs">
      ${TABS.map(([k, l]) => `<a class="tab ${k === tab ? 'active' : ''}" href="#/tickets?tab=${k}">${l}<span class="count">${filterTab(k).length}</span></a>`).join('')}
    </div>

    <input class="input" data-action="search" placeholder="Search by ID, subject or requester" value="${esc(DB.ui.q)}" aria-label="Search tickets">
    <div id="ticket-table">${ticketTable(list)}</div>`);
  }

  function viewTicket(id) {
    const t = byId(id);

    if (!t) {
      return shell('tickets', { title: 'Not found', sub: '' }, '<div class="card">That ticket does not exist.</div>');
    }

    const n = now();
    const s = SLAEngine.state(t, DB.rules, n);
    const fr = SLAEngine.firstResponse(t, DB.rules, n);
    const rule = DB.rules[t.priority];

    const pct = Math.min(
      100,
      Math.max(0, (SLAEngine.elapsed(t, n) / SLAEngine.target(t, DB.rules)) * 100)
    );

    const banner = s === 'breached'
      ? `<div class="banner">
          <div class="ic">!</div>
          <div class="grow">
            <b>SLA breached ${dur(SLAEngine.remaining(t, DB.rules, n))} ago</b>
            <div style="font-size:13px">Escalated to ${esc(rule.escalateTo)} (${esc(rule.action)}). Notified by ${esc(rule.notify)}.</div>
          </div>
        </div>`
      : s === 'paused'
        ? `<div class="banner paused">
            <div class="ic">‖</div>
            <div class="grow">
              <b>SLA clock paused</b>
              <div style="font-size:13px">Waiting on the requester. The clock resumes when they reply.</div>
            </div>
          </div>`
        : '';

    const msgs = t.messages.map((m) =>
      `<div class="msg ${m.internal ? 'internal' : ''}">
        <span class="who">${esc(m.who)}</span>
        <span class="meta">${esc(m.role)}${m.internal ? ' · internal note' : ''}, ${when(m.at)}</span>
        <p>${esc(m.text)}</p>
      </div>`
    ).join('');

    const hist = t.history.slice().reverse().map((h) => {
      const c = /breach|Escalat/i.test(h.text)
        ? 'red'
        : /paus/i.test(h.text)
          ? 'blue'
          : /resolv|met/i.test(h.text)
            ? 'green'
            : '';

      return `<li>
        <span class="dot ${c}"></span>
        <div>${esc(h.text)}<div class="faint">${when(h.at)}</div></div>
      </li>`;
    }).join('');

    const resolved = t.status === 'Resolved';

    return shell('tickets', {
      title: `#${t.id} ${t.subject}`,
      sub: `Opened ${when(t.createdAt)} by ${t.requester}`,
      actions: resolved
        ? chip('Resolved', 'ok')
        : `<button class="btn" data-action="pause" data-id="${t.id}">${t.pausedSince != null ? '▶ Resume clock' : '‖ Waiting on requester'}</button>
           <button class="btn primary" data-action="resolve" data-id="${t.id}">✓ Mark resolved</button>`
    },
    `${banner}
    <div class="row">
      <div class="col grow">
        ${msgs || '<div class="msg muted">No messages yet.</div>'}

        ${resolved ? '' : `<div class="card col" style="gap:12px">
          <textarea class="input" id="reply" placeholder="Write a reply to the requester..." aria-label="Reply"></textarea>
          <div class="actions">
            <button class="btn" data-action="note" data-id="${t.id}">Add internal note</button>
            <button class="btn primary" data-action="reply" data-id="${t.id}">Send reply</button>
          </div>
        </div>`}
      </div>

      <div class="col" style="width:320px;flex:none">
        <div class="card">
          <h3>Details</h3>
          <div class="kv"><span>Requester</span><span>${esc(t.requester)}</span></div>
          <div class="kv"><span>Assignee</span><span>${esc(t.assignee)}</span></div>
          <div class="kv"><span>Team</span><span>${esc(t.team)}</span></div>
          <div class="kv"><span>Category</span><span>${esc(t.category)}</span></div>
          <div class="kv"><span>Priority</span>${chip(t.priority)}</div>
          <div class="kv"><span>Status</span>${chip(t.status)}</div>
        </div>

        <div class="card">
          <h3>SLA <span class="chip ${s}" style="margin-left:6px">${ICON[s]} ${LABEL[s]}</span></h3>
          <div class="kv">
            <span>First response (${SLAEngine.fmtTarget(rule.first)})</span>
            <span class="sla ${fr.done ? (fr.met ? 'ok' : 'breached') : 'risk'}">
              ${fr.done ? (fr.met ? `✓ Met (${dur(fr.took)})` : `✕ Missed (${dur(fr.took)})`) : (fr.left > 0 ? `${dur(fr.left)} left` : 'Overdue')}
            </span>
          </div>
          <div class="kv"><span>Resolution (${SLAEngine.fmtTarget(rule.res)})</span>${slaSpan(t)}</div>
          <div class="bar"><i class="${s}" data-live="bar" data-id="${t.id}" style="width:${pct}%"></i></div>
        </div>

        <div class="card">
          <h3>Escalation history</h3>
          <ul class="timeline">${hist}</ul>
          ${s !== 'breached' && !resolved ? `<div class="faint" style="font-size:12px;margin-top:12px">If breached: ${esc(rule.action)} → ${esc(rule.escalateTo)}</div>` : ''}
        </div>
      </div>
    </div>`);
  }

  function viewNew() {
    const p = DB.ui.newPriority;

    return shell('tickets', {
      title: 'New ticket',
      sub: 'Log an IT issue. SLA targets are applied automatically from the priority.'
    },
    `<div class="row">
      <form class="card col grow" data-form="new" style="gap:16px">
        <h3 style="margin:0">Ticket details</h3>

        <label class="f">Subject
          <input class="input" name="subject" required placeholder="e.g. Wi-Fi down in Lab 3">
        </label>

        <div class="field-row">
          <label class="f">Requester<input class="input" name="requester" required placeholder="Name"></label>
          <label class="f">Category
            <select class="input" name="category">
              ${['Network', 'Hardware', 'Accounts', 'Email', 'Printers', 'Software', 'AV'].map((c) => `<option>${c}</option>`).join('')}
            </select>
          </label>
        </div>

        <div class="f" style="font-size:12px;font-weight:500;color:var(--muted)">Priority
          <div class="prio-opts" role="radiogroup" aria-label="Ticket priority">
            ${SLAEngine.ORDER.map((o) => `<button type="button" role="radio" aria-checked="${o === p}" class="prio-opt ${o} ${o === p ? 'sel' : ''}" data-action="prio" data-p="${o}">${o}</button>`).join('')}
          </div>
        </div>

        <label class="f">Description
          <textarea class="input" name="description" placeholder="What is happening?"></textarea>
        </label>

        <div class="actions">
          <a class="btn" href="#/tickets">Cancel</a>
          <button class="btn primary" type="submit">Create ticket</button>
        </div>
      </form>

      <div class="col" style="width:300px;flex:none" id="sla-preview">${slaPreview(p)}</div>
    </div>`);
  }

  function slaPreview(p) {
    const r = DB.rules[p];
    const due = new Date(now() + r.res * 60000);

    return `<div class="card">
      <h3>SLA preview ${chip(p)}</h3>
      <div class="kv"><span>First response</span><span>${SLAEngine.fmtTarget(r.first)}</span></div>
      <div class="kv"><span>Resolution target</span><span>${SLAEngine.fmtTarget(r.res)}</span></div>
      <div class="kv"><span>Due by</span><span>${due.toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' })}</span></div>
      <div class="chip Medium" style="margin-top:10px;border-radius:8px">Applied from rule "${p}" in SLA Rules</div>
    </div>

    <div class="card">
      <h3>If not resolved in time</h3>
      <ul class="timeline">
        <li><span class="dot blue"></span>Assigned to L1 Support queue</li>
        <li><span class="dot amber"></span>Flagged "At risk" at 75% of time used</li>
        <li><span class="dot red"></span>${esc(r.action)} → ${esc(r.escalateTo)}</li>
      </ul>
    </div>`;
  }

  function viewSla() {
    if (!isAdmin()) {
      return shell('sla', {
        title: 'SLA Rules',
        sub: 'Response and resolution targets with automatic escalation'
      },
      `<div class="card denied">
        <h3>🔒 Admins only</h3>
        <p class="muted">You are signed in as an Agent. Only admins can view or change SLA rules (NFR-5).</p>
      </div>`);
    }

    const opts = (list, v) => list.map((o) => `<option ${o === v ? 'selected' : ''}>${o}</option>`).join('');

    return shell('sla', {
      title: 'SLA Rules',
      sub: 'Response and resolution targets with automatic escalation',
      actions: `<button class="btn primary" data-action="save-rules">Save rules</button>`
    },
    `<table>
      <thead>
        <tr><th>Priority</th><th>First response (min)</th><th>Resolution (hours)</th><th>When breached</th><th>Escalate to</th><th>Notify</th></tr>
      </thead>
      <tbody>
        ${SLAEngine.ORDER.slice().reverse().map((p) => {
          const r = DB.rules[p];

          return `<tr data-rule="${p}">
            <td>${chip(p)}</td>
            <td><input class="input" type="number" min="1" name="first" value="${r.first}" aria-label="${p} first response minutes"></td>
            <td><input class="input" type="number" min="0.05" step="any" name="res" value="${+(r.res / 60).toFixed(2)}" aria-label="${p} resolution hours"></td>
            <td><select class="input" name="action" aria-label="${p} escalation action">${opts(['Notify manager', 'Reassign to group', 'Raise priority'], r.action)}</select></td>
            <td><select class="input" name="escalateTo" aria-label="${p} escalation destination">${opts(['IT Manager', 'L2 Support', 'Team lead'], r.escalateTo)}</select></td>
            <td><select class="input" name="notify" aria-label="${p} notification method">${opts(['Email', 'Email + SMS'], r.notify)}</select></td>
          </tr>`;
        }).join('')}
      </tbody>
    </table>

    <div class="card">
      <h3>Change log</h3>
      ${DB.audit.map((a) => `<div class="kv"><span>${esc(a.who)}: ${esc(a.text)}</span><span>${when(a.at)}</span></div>`).join('')}
      <div class="faint" style="font-size:12px;margin-top:8px">Tip for the demo: set High resolution to 0.05h (3 min) and watch tickets breach and escalate.</div>
    </div>`);
  }

  function viewAutomation() {
    return shell('automation', {
      title: 'Automation rules',
      sub: 'When something happens to a ticket, check conditions, then run actions (rules engine)'
    },
    `<div class="col">
      ${DB.automations.map((r, i) => `<div class="card rule">
        <div class="grow">
          <div style="display:flex;gap:8px;align-items:center">
            <b style="font-size:15px">${esc(r.name)}</b>
            ${r.on ? chip('Active', 'ok') : chip('Paused', 'Low')}
          </div>

          ${[['WHEN', r.when], ['IF', r.if], ['THEN', r.then]].map(([k, toks]) =>
            `<div class="line">
              <span class="kw">${k}</span>
              ${toks.map((x) => x.startsWith('~')
                ? `<b class="muted" style="font-size:12px">${x.slice(1)}</b>`
                : `<span class="tok ${k === 'THEN' ? 'then' : ''}">${esc(x)}</span>`
              ).join('')}
            </div>`
          ).join('')}
        </div>

        <div style="display:flex;flex-direction:column;align-items:flex-end;gap:8px">
          <button class="toggle ${r.on ? 'on' : ''}" data-action="auto" data-i="${i}" role="switch" aria-checked="${r.on}" aria-label="Toggle ${esc(r.name)}" ${isAdmin() ? '' : 'disabled'}></button>
          <span class="muted" style="font-size:12px">${r.on ? `Ran ${r.runs}× this week` : 'Paused'}</span>
        </div>
      </div>`).join('')}
    </div>`);
  }

  function viewReports() {
    const n = now();
    const comp = SLAEngine.compliance(DB, n);

    const tot = Object.values(comp).reduce((a, b) => ({
      ok: a.ok + b.ok,
      risk: a.risk + b.risk,
      breached: a.breached + b.breached,
      total: a.total + b.total
    }), { ok: 0, risk: 0, breached: 0, total: 0 });

    const pctOk = tot.total
      ? Math.round(((tot.ok + tot.risk) / tot.total) * 100)
      : 100;

    const esc8 = DB.log.filter((l) => l.event === 'escalation.fired').length;

    return shell('reports', {
      title: 'Reports',
      sub: 'SLA compliance dashboard (FR-N9) and structured event log (FR-N8)'
    },
    `<div class="stats">
      <div class="stat"><div class="l">SLA compliance</div><div class="v ${pctOk >= 90 ? 'green' : pctOk >= 75 ? 'amber' : 'red'}">${pctOk}%</div></div>
      <div class="stat"><div class="l">● On time</div><div class="v green">${tot.ok}</div></div>
      <div class="stat"><div class="l">▲ At risk</div><div class="v amber">${tot.risk}</div></div>
      <div class="stat"><div class="l">✕ Breached / escalated</div><div class="v red">${tot.breached}</div><div class="faint" style="font-size:12px">${esc8} escalations logged</div></div>
    </div>

    <div class="card">
      <h3>By priority</h3>
      ${Object.entries(comp).map(([p, c]) => {
        const w = (x) => (c.total ? (x / c.total) * 100 : 0);

        return `<div style="display:flex;align-items:center;gap:12px;margin:12px 0">
          <div style="width:80px">${chip(p)}</div>
          <div class="grow" style="display:flex;height:14px;border-radius:7px;overflow:hidden;background:var(--border)">
            <i style="width:${w(c.ok)}%;background:var(--green)"></i>
            <i style="width:${w(c.risk)}%;background:#E29B1B"></i>
            <i style="width:${w(c.breached)}%;background:var(--red)"></i>
          </div>
          <div class="muted" style="width:230px;font-size:12px">${c.ok} on time · ${c.risk} at risk · ${c.breached} breached</div>
        </div>`;
      }).join('')}
    </div>

    <div class="card">
      <h3>Event log</h3>
      <table class="log">
        <thead><tr><th>Timestamp</th><th>Level</th><th>Event</th><th>Ticket</th><th>Detail</th></tr></thead>
        <tbody>
          ${DB.log.slice(0, 12).map((l) => `<tr>
            <td>${new Date(l.at).toISOString().replace('T', ' ').slice(0, 19)}</td>
            <td class="lvl ${l.level}">${l.level}</td>
            <td>${l.event}</td>
            <td>#${l.ticket}</td>
            <td>${esc(l.detail)}</td>
          </tr>`).join('')}
        </tbody>
      </table>
    </div>`);
  }

  function viewSettings() {
    const team = [
      ['Esi K.', 'Admin', 'IT Management'],
      ['Yaw B.', 'Agent', 'L1 Support'],
      ['Akosua D.', 'Agent', 'L1 Support'],
      ['Nii L.', 'Agent', 'L2 Support']
    ];

    const perms = [
      ['View own tickets', 1, 1, 1],
      ['Reply & add internal notes', 0, 1, 1],
      ['Reassign & change priority', 0, 1, 1],
      ['Edit SLA & automation rules', 0, 0, 1],
      ['Manage team & settings', 0, 0, 1]
    ];

    return shell('settings', {
      title: 'Settings',
      sub: 'Business hours, team and permissions'
    },
    `<div class="row">
      <div class="card grow">
        <h3>Business hours</h3>
        <p class="muted" style="margin-top:0">SLA timers count down during these hours. Timezone: Africa/Accra (GMT+0)</p>
        ${['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'].map((d, i) =>
          `<div class="kv"><span>${d}</span><span>${i < 5 ? '08:00 – 17:00' : 'Closed'}</span></div>`
        ).join('')}
      </div>

      <div class="card grow">
        <h3>Team</h3>
        ${team.map(([n, r, t]) =>
          `<div class="kv"><span style="color:var(--ink)">${n} <span class="faint">· ${t}</span></span>${chip(r, r === 'Admin' ? 'Medium' : '')}</div>`
        ).join('')}
      </div>
    </div>

    <table>
      <thead><tr><th>Permission</th><th>Requester</th><th>Agent</th><th>Admin</th></tr></thead>
      <tbody>
        ${perms.map(([p, ...v]) =>
          `<tr><td>${p}</td>${v.map((x) => `<td>${x ? '<span class="sla ok">✓ Yes</span>' : '<span class="faint">— No</span>'}</td>`).join('')}</tr>`
        ).join('')}
      </tbody>
    </table>`);
  }

  function viewLogin() {
    return `<div class="login">
      <div class="brandpanel">
        <div>
          <div class="brand">HelpDesk Lite</div>
          <div class="brand-sub">IT Support Ticketing</div>
        </div>

        <div>
          <h2>Get IT help fast, with response times you can count on.</h2>
          <ul>
            <li>Every ticket gets response and resolution targets</li>
            <li>Automatic escalation before deadlines slip</li>
            <li>Live status for requesters, no chasing by email</li>
          </ul>
        </div>

        <div class="brand-sub">University of Ghana · Built on Trudesk (open source)</div>
      </div>

      <div class="formarea">
        <form class="card" data-form="login">
          <h1 style="margin:0;font-size:24px">Sign in</h1>
          <div class="muted">Use your UG staff or student account.</div>

          <label class="f">Email<input class="input" value="esi.k@ug.edu.gh" aria-label="Email"></label>
          <label class="f">Password<input class="input" type="password" value="demo-password" aria-label="Password"></label>

          <label class="f">Sign in as
            <select class="input" name="role"><option>Admin</option><option>Agent</option></select>
          </label>

          <button class="btn primary" type="submit">Sign in</button>
          <div class="faint" style="text-align:center;font-size:12px">Demo build · sample data</div>
        </form>
      </div>
    </div>`;
  }

  // ---------- router ----------
  function render() {
    const [path, qs] = (location.hash.slice(1) || '/login').split('?');
    const params = new URLSearchParams(qs || '');
    const parts = path.split('/').filter(Boolean);

    let html;

    switch (parts[0]) {
      case 'login': html = viewLogin(); break;
      case 'dashboard': html = viewDashboard(); break;
      case 'tickets': html = viewTickets(params); break;
      case 'ticket': html = viewTicket(parts[1]); break;
      case 'new': html = viewNew(); break;
      case 'sla': html = viewSla(); break;
      case 'automation': html = viewAutomation(); break;
      case 'reports': html = viewReports(); break;
      case 'settings': html = viewSettings(); break;
      default: html = viewDashboard();
    }

    $app.innerHTML = html;
    lastSig = signature();
  }

  function toast(msg, kind = '') {
    const el = document.createElement('div');
    el.className = `toast ${kind}`;
    el.setAttribute('role', kind === 'warn' ? 'alert' : 'status');
    el.textContent = msg;
    document.getElementById('toasts').appendChild(el);
    setTimeout(() => el.remove(), 6000);
  }

  // ---------- events (delegated) ----------
  $app.addEventListener('click', (e) => {
    const a = e.target.closest('[data-action]');
    const row = e.target.closest('tr[data-href]');

    if (!a && row) {
      location.hash = row.dataset.href;
      return;
    }

    if (!a) {
      if (DB.ui.bell && !e.target.closest('.panel')) {
        DB.ui.bell = false;
        render();
      }
      return;
    }

    const act = a.dataset.action;
    const t = a.dataset.id ? byId(a.dataset.id) : null;
    const n = now();

    if (act === 'bell') {
      DB.ui.bell = !DB.ui.bell;
      render();
    }

    else if (act === 'open-notif') {
      const no = DB.notifications[+a.dataset.i];
      if (no) {
        no.read = true;
        DB.ui.bell = false;
        location.hash = `#/ticket/${no.ticket}`;
        render();
      }
    }

    // CR-3: Send waiting and resume events to the rules engine.
    else if (act === 'pause' && t) {
      if (t.pausedSince != null) {
        SLAEngine.handleEvent(DB, 'requester.replied', t, n);
      } else {
        t.status = 'Waiting';

        const automated = SLAEngine.handleEvent(
          DB,
          'status.waiting',
          t,
          n
        );

        // Keep manual pause functionality if the automation is disabled.
        if (!automated && t.pausedSince == null) {
          t.pausedSince = n;
          t.history.push({
            at: n,
            text: 'Waiting on requester. SLA clock paused.'
          });
        }
      }

      render();
    }

    else if (act === 'resolve' && t) {
      if (t.pausedSince != null) {
        t.pausedMs = Number(t.pausedMs || 0) + n - t.pausedSince;
        t.pausedSince = null;
      }

      t.resolvedAt = n;
      t.status = 'Resolved';

      const inTime = SLAEngine.remaining(t, DB.rules, n) >= 0;

      t.history.push({
        at: n,
        text: `Resolved by ${DB.user.name}. Resolution target ${inTime ? 'met' : 'missed'}`
      });

      DB.log.unshift({
        at: n,
        level: 'INFO',
        event: 'ticket.resolved',
        ticket: t.id,
        detail: `within_sla=${inTime}`
      });

      toast(`#${t.id} resolved ${inTime ? 'within SLA ✓' : '(after SLA)'}`);
      render();
    }

    else if ((act === 'reply' || act === 'note') && t) {
      const box = document.getElementById('reply');
      const text = box.value.trim();

      if (!text) {
        box.focus();
        return;
      }

      const internal = act === 'note';

      t.messages.push({
        who: DB.user.name,
        role: DB.role === 'Admin' ? 'Admin' : 'Support',
        at: n,
        text,
        internal
      });

      if (!internal && !t.firstResponseAt) {
        t.firstResponseAt = n;

        const fr = SLAEngine.firstResponse(t, DB.rules, n);

        t.history.push({
          at: n,
          text: `First response sent by ${DB.user.name} (${fr.met ? 'met' : 'missed'}, ${dur(fr.took)})`
        });
      }

      if (!internal && t.status === 'New') {
        t.status = 'In progress';
      }

      render();
    }

    else if (act === 'prio') {
      DB.ui.newPriority = a.dataset.p;

      document.querySelectorAll('.prio-opt').forEach((b) => {
        const on = b.dataset.p === a.dataset.p;
        b.classList.toggle('sel', on);
        b.setAttribute('aria-checked', on);
      });

      document.getElementById('sla-preview').innerHTML = slaPreview(a.dataset.p);
    }

    else if (act === 'save-rules') {
      if (!isAdmin()) {
        toast('Only administrators can change SLA rules.', 'warn');
        return;
      }

      const rows = [...document.querySelectorAll('tr[data-rule]')];
      const updates = [];

      for (const tr of rows) {
        const p = tr.dataset.rule;
        const v = (name) => tr.querySelector('[name="' + name + '"]').value;
        const firstInput = v('first').trim();
        const resInput = v('res').trim();
        const firstValue = Number(firstInput);
        const resValue = Number(resInput);

        if (!firstInput || !resInput ||
            !Number.isFinite(firstValue) ||
            !Number.isFinite(resValue) ||
            firstValue <= 0 || resValue <= 0 ||
            firstValue > 1000000 || resValue > 1000000) {
          toast('Enter valid positive SLA targets.', 'warn');
          return;
        }

        const first = Math.max(1, Math.round(firstValue));
        const res = Math.max(1, Math.round(resValue * 60));

        updates.push({
          p,
          next: {
            first,
            res,
            action: v('action'),
            escalateTo: v('escalateTo'),
            notify: v('notify')
          }
        });
      }

      const changes = [];

      updates.forEach(({ p, next }) => {
        const r = DB.rules[p];

        if (JSON.stringify(next) !== JSON.stringify(r)) {
          changes.push(
            p + ': response ' + SLAEngine.fmtTarget(next.first) +
            ', resolution ' + SLAEngine.fmtTarget(next.res) +
            ', ' + next.action + ' → ' + next.escalateTo
          );
          DB.rules[p] = next;
        }
      });

      if (changes.length) {
        changes.forEach((c) => {
          DB.audit.unshift({ at: n, who: DB.user.name, text: c });
        });

        DB.log.unshift({
          at: n,
          level: 'INFO',
          event: 'sla.rules.updated',
          ticket: '-',
          detail: `${changes.length} rule(s) changed by ${DB.user.name}`
        });

        toast(`Saved. ${changes.length} rule(s) updated. Open tickets recalculated.`);
      } else {
        toast('No changes to save.');
      }

      render();
    }

    // CR-3: Automation rule toggling is handled by the engine.
    else if (act === 'auto') {
      const success = SLAEngine.toggleAutomation(
        DB,
        Number(a.dataset.i),
        DB.user.name,
        n
      );

      if (!success) {
        toast('Only administrators can change automation rules.', 'warn');
        return;
      }

      toast('Automation rule updated.');
      render();
    }
  });

  $app.addEventListener('keydown', (e) => {
    const row = e.target.closest('tr[data-href]');
    if (row && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      location.hash = row.dataset.href;
    }
  });

  $app.addEventListener('change', (e) => {
    if (e.target.dataset.action === 'role') {
      DB.role = e.target.value;

      DB.user = DB.role === 'Admin'
        ? { name: 'Esi K.', initials: 'EK' }
        : { name: 'Yaw B.', initials: 'YB' };

      render();
    }
  });

  $app.addEventListener('input', (e) => {
    if (e.target.dataset.action === 'search') {
      DB.ui.q = e.target.value;

      const params = new URLSearchParams(location.hash.split('?')[1] || '');
      const tab = params.get('tab') || 'all';
      const q = DB.ui.q.toLowerCase();

      const list = filterTab(tab)
        .filter((t) => !q || `#${t.id} ${t.subject} ${t.requester}`.toLowerCase().includes(q))
        .sort(sortBySla);

      document.getElementById('ticket-table').innerHTML = ticketTable(list);
    }
  });

  $app.addEventListener('submit', (e) => {
    e.preventDefault();

    const f = e.target;

    if (f.dataset.form === 'login') {
      DB.role = f.role.value;

      DB.user = DB.role === 'Admin'
        ? { name: 'Esi K.', initials: 'EK' }
        : { name: 'Yaw B.', initials: 'YB' };

      location.hash = '#/dashboard';
      return;
    }

    if (f.dataset.form === 'new') {
      const n = now();
      const p = DB.ui.newPriority;
      const id = Math.max(...DB.tickets.map((t) => t.id)) + 1;

      const t = {
        id,
        subject: f.subject.value.trim(),
        requester: f.requester.value.trim(),
        assignee: 'Unassigned',
        team: 'L1 Support',
        category: f.category.value,
        priority: p,
        status: 'New',
        createdAt: n,
        firstResponseAt: null,
        resolvedAt: null,
        pausedMs: 0,
        pausedSince: null,
        escalated: false,
        messages: f.description.value.trim()
          ? [{
              who: f.requester.value.trim(),
              role: 'Requester',
              at: n,
              text: f.description.value.trim()
            }]
          : [],
        history: [{
          at: n,
          text: `Ticket created. SLA clock started (rule "${p}")`
        }]
      };

      DB.tickets.unshift(t);

      // CR-3: Trigger ticket-created automation rules.
      SLAEngine.handleEvent(DB, 'ticket.created', t, n);

      DB.log.unshift({
        at: n,
        level: 'INFO',
        event: 'ticket.created',
        ticket: id,
        detail: `priority=${p} target=${SLAEngine.fmtTarget(DB.rules[p].res)}`
      });

      toast(`#${id} created. ${SLAEngine.fmtTarget(DB.rules[p].res)} SLA applied.`);
      location.hash = `#/ticket/${id}`;
    }
  });

  // ---------- live clock: escalation check + countdowns ----------
  let lastSig = '';

  const signature = () =>
    DB.tickets.map((t) => SLAEngine.state(t, DB.rules, now())).join();

  setInterval(() => {
    const fired = SLAEngine.evaluate(DB, now());

    fired.forEach((t) => {
      toast(`🔔 #${t.id} breached its SLA. Escalated to ${DB.rules[t.priority].escalateTo}`, 'warn');
    });

    const typing = ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName);

    if (
      (fired.length || signature() !== lastSig) &&
      !typing &&
      !location.hash.startsWith('#/login')
    ) {
      render();
      return;
    }

    document.querySelectorAll('[data-live="sla"]').forEach((el) => {
      const t = byId(el.dataset.id);
      if (!t) return;

      const x = slaText(t);
      el.textContent = x.text;
      el.className = `sla ${x.s}`;
    });

    document.querySelectorAll('[data-live="bar"]').forEach((el) => {
      const t = byId(el.dataset.id);
      if (!t) return;

      const p = Math.min(
        100,
        Math.max(0, (SLAEngine.elapsed(t, now()) / SLAEngine.target(t, DB.rules)) * 100)
      );

      el.style.width = `${p}%`;
    });
  }, 1000);

  window.addEventListener('hashchange', () => {
    DB.ui.bell = false;
    render();
    window.scrollTo(0, 0);
  });

  render();
})();