
// HelpDesk Lite – SLA and Automation Rules Engine
// CR-3: Separate module for SLA and escalation rules.
// Supports FR-N7 (Automation Rules) and FR-N5 (Admin permissions).

(() => {
  'use strict';

  const ORDER = ['Low', 'Medium', 'High', 'Critical'];
  const RISK_SHARE = 0.25;

  // ---------- Core SLA calculations ----------

  function elapsed(ticket, time = Date.now()) {
    const end = ticket.resolvedAt || time;
    const paused = Number(ticket.pausedMs || 0);
    const currentPause = ticket.pausedSince != null
      ? Math.max(0, end - ticket.pausedSince)
      : 0;

    return Math.max(
      0,
      end - ticket.createdAt - paused - currentPause
    );
  }

  function target(ticket, rules) {
    return Number(rules[ticket.priority]?.res || 0) * 60000;
  }

  function remaining(ticket, rules, time = Date.now()) {
    return target(ticket, rules) - elapsed(ticket, time);
  }

  function state(ticket, rules, time = Date.now()) {
  if (ticket.status === 'Resolved' || ticket.resolvedAt) {
    return 'resolved';
  }

  const left = remaining(ticket, rules, time);

  if (left <= 0) return 'breached';

  if (ticket.pausedSince != null) {
    return 'paused';
  }

  if (left < target(ticket, rules) * RISK_SHARE) {
    return 'risk';
  }

  return 'ok';
}

  function firstResponse(ticket, rules, time = Date.now()) {
    const limit = Number(rules[ticket.priority]?.first || 0) * 60000;
    const took = ticket.firstResponseAt
      ? ticket.firstResponseAt - ticket.createdAt
      : elapsed(ticket, time);

    return {
      done: Boolean(ticket.firstResponseAt),
      met: ticket.firstResponseAt
        ? took <= limit
        : took <= limit,
      took,
      left: limit - took
    };
  }

  function fmtTarget(minutes) {
    const mins = Number(minutes);

    if (mins < 60) return `${mins} min`;

    const hours = mins / 60;

    if (hours < 24) {
      return `${Number.isInteger(hours) ? hours : hours.toFixed(1)} hr`;
    }

    const days = hours / 24;
    return `${Number.isInteger(days) ? days : days.toFixed(1)} days`;
  }

  // ---------- Shared database helpers ----------

  function ensureCollections(db) {
    if (!Array.isArray(db.log)) db.log = [];
    if (!Array.isArray(db.audit)) db.audit = [];
    if (!Array.isArray(db.notifications)) db.notifications = [];
    if (!Array.isArray(db.automations)) db.automations = [];
  }

  function flags(ticket) {
    if (!ticket.automationFlags || typeof ticket.automationFlags !== 'object') {
      ticket.automationFlags = {};
    }

    return ticket.automationFlags;
  }

  function findRule(db, name) {
    return db.automations.find((rule) => rule.name === name);
  }

  function addLog(db, ticket, event, detail, time = Date.now(), level = 'INFO') {
    ensureCollections(db);

    db.log.unshift({
      at: time,
      level,
      event,
      ticket: ticket ? ticket.id : '-',
      detail: String(detail || '')
    });
  }

  function addHistory(ticket, text, time = Date.now()) {
    if (!Array.isArray(ticket.history)) ticket.history = [];

    ticket.history.push({
      at: time,
      text
    });
  }

  function notify(db, ticket, text, time = Date.now()) {
    ensureCollections(db);

    db.notifications.unshift({
      at: time,
      ticket: ticket.id,
      text,
      read: false
    });
  }

  function recordAutomation(db, rule, ticket, detail, time = Date.now()) {
    if (!rule || !rule.on) return;

    rule.runs = Number(rule.runs || 0) + 1;

    addLog(
      db,
      ticket,
      'automation.executed',
      `${rule.name}: ${detail}`,
      time
    );
  }

  // ---------- Business hours ----------

  // Africa/Accra uses GMT+0.
  // Business hours: Monday–Friday, 08:00–17:00.

  function outsideBusinessHours(time = Date.now()) {
    const date = new Date(time);
    const day = date.getUTCDay();
    const hour = date.getUTCHours();
    const minute = date.getUTCMinutes();

    const minutesToday = hour * 60 + minute;

    const weekday = day >= 1 && day <= 5;
    const withinHours = minutesToday >= 480 && minutesToday < 1020;

    return !weekday || !withinHours;
  }

  // ---------- Automation rule actions ----------

  // Rule 1: Route network issues to L2 Support.

  function routeNetwork(db, ticket, time) {
    const rule = findRule(db, 'Route network issues to L2');

    if (!rule || !rule.on) return false;

    const f = flags(ticket);

    if (f.networkRouted) return false;

    if (
      ticket.category !== 'Network' ||
      !['High', 'Critical'].includes(ticket.priority)
    ) {
      return false;
    }

    ticket.team = 'L2 Support';
    f.networkRouted = true;

    addHistory(
      ticket,
      'Automation: Network issue routed to L2 Support.',
      time
    );

    notify(
      db,
      ticket,
      `#${ticket.id}: Network issue routed to L2 Support.`,
      time
    );

    recordAutomation(
      db,
      rule,
      ticket,
      'Network ticket assigned to L2 Support.',
      time
    );

    return true;
  }

  // Rule 5: Page the on-call engineer for critical tickets
  // created outside business hours.

  function pageOnCall(db, ticket, time) {
    const rule = findRule(db, 'Weekend on-call paging');

    if (!rule || !rule.on) return false;

    const f = flags(ticket);

    if (f.onCallPaged) return false;

    if (
      ticket.priority !== 'Critical' ||
      !outsideBusinessHours(time)
    ) {
      return false;
    }

    f.onCallPaged = true;

    addHistory(
      ticket,
      'Automation: Critical ticket flagged for on-call paging.',
      time
    );

    notify(
      db,
      ticket,
      `#${ticket.id}: Critical ticket requires on-call attention.`,
      time
    );

    recordAutomation(
      db,
      rule,
      ticket,
      'On-call engineer paging action recorded.',
      time
    );

    return true;
  }

  // Rule 3: Warn when 75% of SLA time has been used.

  function warnBeforeDeadline(db, ticket, time) {
    const rule = findRule(db, 'Warn before deadline');

    if (!rule || !rule.on) return false;

    const f = flags(ticket);

    if (f.riskWarned) return false;

    if (ticket.status === 'Resolved' || ticket.pausedSince != null) {
      return false;
    }

    const total = target(ticket, db.rules);
    if (total <= 0) return false;

    const used = elapsed(ticket, time);
    const percentage = used / total;

    if (percentage < 0.75 || percentage >= 1) return false;

    f.riskWarned = true;

    addHistory(
      ticket,
      'Automation: Ticket flagged at risk after 75% of SLA time was used.',
      time
    );

    notify(
      db,
      ticket,
      `#${ticket.id}: SLA deadline approaching. Ticket is at risk.`,
      time
    );

    recordAutomation(
      db,
      rule,
      ticket,
      'Assignee warning and at-risk flag recorded.',
      time
    );

    return true;
  }

  // Rule 2: Record the automation response to an SLA breach.
  // The actual escalation is already performed by evaluate().

  function escalationAutomation(db, ticket, time) {
    const rule = findRule(db, 'Escalate on SLA breach');

    if (!rule || !rule.on) return false;

    const f = flags(ticket);

    if (f.breachAutomationRecorded) return false;

    f.breachAutomationRecorded = true;

    addHistory(
      ticket,
      'Automation: SLA breach escalation rule executed.',
      time
    );

    recordAutomation(
      db,
      rule,
      ticket,
      'SLA breach escalation action recorded.',
      time
    );

    return true;
  }

  // Rule 4: Pause the SLA clock while waiting for the requester.

  function pauseAutomation(db, ticket, time) {
    const rule = findRule(db, 'Pause clock while waiting');

    if (!rule || !rule.on) return false;

    const f = flags(ticket);

    if (f.waitingRecorded || ticket.pausedSince != null) {
      return false;
    }

    ticket.pausedSince = time;
    f.waitingRecorded = true;

    addHistory(
      ticket,
      'Automation: Waiting on requester. SLA clock paused.',
      time
    );

    recordAutomation(
      db,
      rule,
      ticket,
      'SLA clock paused while waiting for requester.',
      time
    );

    return true;
  }

  // Resume the clock when the requester replies.

  function resumeAutomation(db, ticket, time) {
    const f = flags(ticket);

    if (ticket.pausedSince == null) return false;

    ticket.pausedMs = Number(ticket.pausedMs || 0) +
      Math.max(0, time - ticket.pausedSince);

    ticket.pausedSince = null;
    ticket.status = 'In progress';
    f.waitingRecorded = false;

    addHistory(
      ticket,
      'Requester replied. SLA clock resumed.',
      time
    );

    const rule = findRule(db, 'Pause clock while waiting');

    if (rule && rule.on) {
      recordAutomation(
        db,
        rule,
        ticket,
        'SLA clock resumed after requester reply.',
        time
      );
    }

    return true;
  }

  // ---------- Event dispatcher ----------

  function handleEvent(db, event, ticket, time = Date.now()) {
    if (!db || !ticket) return false;

    ensureCollections(db);

    switch (event) {
      case 'ticket.created': {
        const routed = routeNetwork(db, ticket, time);
        const paged = pageOnCall(db, ticket, time);
        return routed || paged;
      }

      case 'status.waiting':
        return pauseAutomation(db, ticket, time);

      case 'requester.replied':
        return resumeAutomation(db, ticket, time);

      case 'sla.breached':
        return escalationAutomation(db, ticket, time);

      case 'sla.atRisk':
        return warnBeforeDeadline(db, ticket, time);

      default:
        return false;
    }
  }

  // ---------- Core escalation engine ----------

  function escalate(db, ticket, time) {
    const rule = db.rules[ticket.priority];

    if (!rule) return false;

    ticket.escalated = true;
    ticket.status = 'Escalated';

    if (rule.action === 'Reassign to group') {
      ticket.team = rule.escalateTo;
    } else if (rule.action === 'Raise priority') {
      const index = ORDER.indexOf(ticket.priority);

      if (index >= 0 && index < ORDER.length - 1) {
        ticket.priority = ORDER[index + 1];
      }
    }

    addHistory(
      ticket,
      `SLA breached. ${rule.action} → ${rule.escalateTo}. Notified by ${rule.notify}.`,
      time
    );

    notify(
      db,
      ticket,
      `#${ticket.id}: SLA breached. Escalation action: ${rule.action} → ${rule.escalateTo}.`,
      time
    );

    addLog(
      db,
      ticket,
      'escalation.fired',
      `${rule.action}; escalated to ${rule.escalateTo}; notify=${rule.notify}`,
      time,
      'WARN'
    );

    return true;
  }

  // ---------- Continuous SLA evaluation ----------

  function evaluate(db, time = Date.now()) {
    if (!db || !Array.isArray(db.tickets) || !db.rules) return [];

    ensureCollections(db);

    const fired = [];

    db.tickets.forEach((ticket) => {
      if (ticket.status === 'Resolved' || ticket.resolvedAt) return;

      if (ticket.pausedSince != null) return;

      const currentState = state(ticket, db.rules, time);

      // Check the 75% warning rule.
      if (currentState === 'risk') {
        handleEvent(db, 'sla.atRisk', ticket, time);
      }

      // Execute escalation once when the resolution target is breached.
      if (currentState === 'breached' && !ticket.escalated) {
        const escalated = escalate(db, ticket, time);

        if (escalated) {
          handleEvent(db, 'sla.breached', ticket, time);
          fired.push(ticket);
        }
      }
    });

    return fired;
  }

  // ---------- Compliance reporting ----------

  function compliance(db, time = Date.now()) {
    const result = {};

    ORDER.forEach((priority) => {
      result[priority] = {
        ok: 0,
        risk: 0,
        breached: 0,
        total: 0
      };
    });

    db.tickets.forEach((ticket) => {
      const priority = ticket.priority;

      if (!result[priority]) return;

      const s = state(ticket, db.rules, time);
      if (s === 'resolved') return;

      result[priority].total++;

      if (s === 'ok' || s === 'paused') {
        result[priority].ok++;
      } else if (s === 'risk') {
        result[priority].risk++;
      } else if (s === 'breached') {
        result[priority].breached++;
      }
    });

    return result;
  }

  // ---------- Automation permissions ----------

  function toggleAutomation(db, index, actor, time = Date.now()) {
    ensureCollections(db);

    if (db.role !== 'Admin') return false;

    const rule = db.automations[index];

    if (!rule) return false;

    rule.on = !rule.on;

    const action = rule.on ? 'Enabled' : 'Paused';

    db.audit.unshift({
      at: time,
      who: actor || db.user?.name || 'Admin',
      text: `${action} automation "${rule.name}"`
    });

    addLog(
      db,
      null,
      'automation.updated',
      `${action} automation "${rule.name}"`,
      time
    );

    return true;
  }

  // ---------- Public API ----------

  const SLAEngine = {
  ORDER,
  elapsed,
  target,
  remaining,
  state,
  firstResponse,
  fmtTarget,
  compliance,
  evaluate,
  handleEvent,
  toggleAutomation
};

if (typeof window !== 'undefined') {
  window.SLAEngine = SLAEngine;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = SLAEngine;
}
})();