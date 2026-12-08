// Sample data for the demo. Times are relative to page load so the SLA states always look right.
(function () {
  const MIN = 60000;
  const t0 = Date.now();
  const ago = (m) => t0 - m * MIN;

  const rules = {
    Critical: { first: 15,   res: 120,  escalateTo: 'IT Manager', action: 'Notify manager',    notify: 'Email + SMS' },
    High:     { first: 60,   res: 480,  escalateTo: 'L2 Support', action: 'Reassign to group', notify: 'Email' },
    Medium:   { first: 240,  res: 2880, escalateTo: 'L2 Support', action: 'Reassign to group', notify: 'Email' },
    Low:      { first: 1440, res: 7200, escalateTo: 'Team lead',  action: 'Notify manager',    notify: 'Email' },
  };

  const T = (id, subject, requester, assignee, team, category, priority, status, createdMinsAgo, extra = {}) => ({
    id, subject, requester, assignee, team, category, priority, status,
    createdAt: ago(createdMinsAgo), firstResponseAt: null, resolvedAt: null,
    pausedMs: 0, pausedSince: null, escalated: false,
    messages: [], history: [{ at: ago(createdMinsAgo), text: `Ticket created. SLA clock started (rule "${priority}")` }],
    ...extra,
  });

  const tickets = [
    // Breaches LIVE about 90 seconds after the page loads – the demo moment.
    T(1044, 'Email not syncing on staff laptops', 'Mr. Asante', 'Yaw B.', 'L1 Support', 'Email', 'High', 'In progress', 480 - 1.5),
    T(1043, 'Lab 5 PCs not booting', 'Esi K.', 'Unassigned', 'L1 Support', 'Hardware', 'High', 'New', 285),
    T(1042, 'Wi-Fi down in Lab 3', 'Kofi A.', 'Yaw B.', 'L1 Support', 'Network', 'Critical', 'Open', 72),
    T(1041, 'Cannot access student portal', 'Ama M.', 'Akosua D.', 'L1 Support', 'Accounts', 'High', 'In progress', 290),
    T(1040, 'Zoom licence for lecture hall', 'Prof. Owusu', 'Akosua D.', 'L1 Support', 'Software', 'Medium', 'Waiting', 1260),
    T(1039, 'Printer offline, admin block', 'Yaw B.', 'Nii L.', 'L2 Support', 'Printers', 'Medium', 'Escalated', 2880 + 120),
    T(1038, 'Request new email account', 'Efua S.', 'Yaw B.', 'L1 Support', 'Email', 'Low', 'Open', 1500),
    T(1036, 'Projector not working, LT 2', 'Kwame O.', 'Esi K.', 'L1 Support', 'AV', 'High', 'In progress', 400),
    T(1035, 'VPN keeps disconnecting', 'Daniel A.', 'Nii L.', 'L2 Support', 'Network', 'Medium', 'Escalated', 2880 + 30),
    T(1033, 'Password reset request', 'Abena T.', 'Yaw B.', 'L1 Support', 'Accounts', 'Low', 'Resolved', 300),
  ];
  const byId = Object.fromEntries(tickets.map((t) => [t.id, t]));

  // conversations
  byId[1042].messages = [
    { who: 'Kofi A.', role: 'Requester', at: ago(72), text: 'The Wi-Fi in Lab 3 has been down since 8 am. A class of 60 students cannot reach online materials.' },
    { who: 'Yaw B.', role: 'Support L1', at: ago(64), text: 'Thanks. I am checking the access point on the second floor and will update you shortly.' },
  ];
  byId[1042].firstResponseAt = ago(64);
  byId[1042].history.push({ at: ago(64), text: 'First response sent by Yaw B. (met in 8 min)' });

  byId[1039].messages = [
    { who: 'Yaw B.', role: 'Requester', at: ago(3000), text: 'The printer in the admin block shows offline for everyone on the first floor. Exam scripts are stuck in the queue.' },
    { who: 'Akosua D.', role: 'Support L1', at: ago(2975), text: 'Restarted the print spooler and power-cycled the printer. Still offline, looks like a faulty network port.' },
  ];
  byId[1039].firstResponseAt = ago(2975);
  byId[1035].firstResponseAt = ago(2850);
  byId[1041].firstResponseAt = ago(270);
  byId[1036].firstResponseAt = ago(380);
  byId[1044].firstResponseAt = ago(450);
  byId[1040].firstResponseAt = ago(1200);
  byId[1040].pausedSince = ago(600); // waiting on requester -> clock paused
  byId[1040].history.push({ at: ago(600), text: 'Waiting on requester. SLA clock paused' });
  byId[1033].firstResponseAt = ago(290);
  byId[1033].resolvedAt = ago(240);

  for (const id of [1039, 1035]) {
    const t = byId[id];
    const at = t.createdAt + 2880 * MIN;
    t.escalated = true;
    t.history.push({ at, text: `SLA breached. Escalated to L2 Support by rule "Medium" (Reassign to group)` });
  }

  const log = [
    { at: byId[1039].createdAt + 2880 * MIN, level: 'WARN', event: 'sla.breach', ticket: 1039, detail: 'Medium resolution target 48h missed' },
    { at: byId[1039].createdAt + 2880 * MIN, level: 'INFO', event: 'escalation.fired', ticket: 1039, detail: 'rule=Medium action="Reassign to group" to="L2 Support"' },
    { at: byId[1035].createdAt + 2880 * MIN, level: 'WARN', event: 'sla.breach', ticket: 1035, detail: 'Medium resolution target 48h missed' },
    { at: byId[1035].createdAt + 2880 * MIN, level: 'INFO', event: 'escalation.fired', ticket: 1035, detail: 'rule=Medium action="Reassign to group" to="L2 Support"' },
  ].sort((a, b) => b.at - a.at);

  window.DB = {
    role: 'Admin',
    user: { name: 'Esi K.', initials: 'EK' },
    rules,
    tickets,
    automations: [
      { name: 'Route network issues to L2', on: true, runs: 31, when: ['Ticket created'], if: ['Category is Network', '~AND', 'Priority is High or Critical'], then: ['Assign to L2 Support', 'Notify on-call by SMS'] },
      { name: 'Escalate on SLA breach', on: true, runs: 7, when: ['SLA resolution breached'], if: ['Any ticket'], then: ['Run escalation action for its priority', 'Record in ticket history'] },
      { name: 'Warn before deadline', on: true, runs: 19, when: ['75% of SLA time used'], if: ['Status is not Resolved'], then: ['Email assignee', 'Flag as At risk'] },
      { name: 'Pause clock while waiting', on: true, runs: 12, when: ['Status set to Waiting'], if: ['Waiting on requester'], then: ['Pause SLA clock', 'Resume on requester reply'] },
      { name: 'Weekend on-call paging', on: false, runs: 0, when: ['Ticket created'], if: ['Outside business hours', '~AND', 'Priority is Critical'], then: ['Page on-call engineer'] },
    ],
    log,
    audit: [{ at: ago(4320), who: 'Esi K.', text: 'Set Critical resolution target to 2h' }],
    notifications: [
      { at: byId[1039].createdAt + 2880 * MIN, ticket: 1039, text: '#1039 breached its SLA. Escalated to L2 Support', read: true },
    ],
    ui: { q: '', bell: false, newPriority: 'High' },
  };
})();
