// SLA rules engine (FR-N7): all SLA + escalation logic lives here, separate from the UI/ticket code.
// The UI only calls SLAEngine.* – new rules can be added here without touching ticket screens.
const SLAEngine = (() => {
  const MIN = 60000;
  const ORDER = ['Low', 'Medium', 'High', 'Critical'];
  const RISK_SHARE = 0.25; // FR-N3: "at risk" when under 25% of time is left

  // Time the clock has actually run (excludes paused time – FR-N2)
  function elapsed(t, now) {
    // Stop measuring at resolution, even if a ticket is still marked as paused.
    const end = t.resolvedAt != null ? t.resolvedAt : now;
    let paused = t.pausedMs || 0;

    // A current pause only lasts until the clock's end time.
    if (t.pausedSince != null) paused += end - t.pausedSince;

    return end - t.createdAt - paused;
  }
  const target = (t, rules) => rules[t.priority].res * MIN;
  const remaining = (t, rules, now) => target(t, rules) - elapsed(t, now);

  // ok | risk | breached | paused | resolved
  function state(t, rules, now) {
    if (t.status === 'Resolved') return 'resolved';
    const r = remaining(t, rules, now);
    if (r < 0) return 'breached';
    if (t.pausedSince) return 'paused';
    if (r < target(t, rules) * RISK_SHARE) return 'risk';
    return 'ok';
  }

  function firstResponse(t, rules, now) {
    const limit = rules[t.priority].first * MIN;
    if (t.firstResponseAt) {
      const took = t.firstResponseAt - t.createdAt;
      return { done: true, met: took <= limit, took };
    }
    return { done: false, left: limit - (now - t.createdAt) };
  }

  // Runs on a timer (NFR-2). Each breach escalates exactly once (t.escalated flag).
  function evaluate(db, now) {
    const fired = [];
    for (const t of db.tickets) {
      if (t.status === 'Resolved' || t.escalated) continue;
      if (remaining(t, db.rules, now) >= 0) continue;
      const rule = db.rules[t.priority];
      const ruleName = t.priority;
      t.escalated = true;
      t.status = 'Escalated';
      if (rule.action === 'Reassign to group') t.team = rule.escalateTo;
      if (rule.action === 'Raise priority') {
        const i = ORDER.indexOf(t.priority);
        if (i < ORDER.length - 1) t.priority = ORDER[i + 1];
      }
      const text = `SLA breached. Escalated to ${rule.escalateTo} by rule "${ruleName}" (${rule.action})`;
      t.history.push({ at: now, text });                                                     // FR-N6
      db.log.unshift({ at: now, level: 'INFO', event: 'escalation.fired', ticket: t.id,
        detail: `rule=${ruleName} action="${rule.action}" to="${rule.escalateTo}"` });         // FR-N8
      db.log.unshift({ at: now, level: 'WARN', event: 'sla.breach', ticket: t.id,
        detail: `${ruleName} resolution target ${fmtTarget(rule.res)} missed` });
      db.notifications.unshift({ at: now, ticket: t.id, read: false,
        text: `#${t.id} breached its SLA. Escalated to ${rule.escalateTo}; ${t.assignee} notified` }); // FR-N4
      fired.push(t);
    }
    return fired;
  }

  function fmtTarget(mins) {
    if (mins < 60) return `${mins} min`;
    if (mins % 1440 === 0) return `${mins / 1440} day${mins === 1440 ? '' : 's'}`;
    if (mins % 60 === 0) return `${mins / 60}h`;
    return `${Math.floor(mins / 60)}h ${mins % 60}m`;
  }

  // Compliance per priority (FR-N9)
  function compliance(db, now) {
    const out = {};
    for (const p of ORDER.slice().reverse()) out[p] = { ok: 0, risk: 0, breached: 0, total: 0 };
    for (const t of db.tickets) {
      const s = state(t, db.rules, now);
      const b = out[t.priority];
      b.total++;
      if (s === 'breached' || t.escalated) b.breached++;
      else if (s === 'risk') b.risk++;
      else b.ok++;
    }
    return out;
  }

  return { elapsed, target, remaining, state, firstResponse, evaluate, compliance, fmtTarget, ORDER, RISK_SHARE };
})();
