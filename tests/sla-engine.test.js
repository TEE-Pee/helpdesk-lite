

const SLAEngine = require('../js/sla-engine');

const MINUTE = 60 * 1000;

const rules = {
  Low: { first: 10, res: 60 },
};

function makeTicket(overrides = {}) {
  return {
    id: 1,
    priority: 'Low',
    status: 'In progress',
    createdAt: 1000,
    resolvedAt: null,
    pausedMs: 0,
    pausedSince: null,
    ...overrides,
  };
}

describe('SLA Engine', () => {
  const target = 60 * MINUTE;

  test('A new ticket has its full resolution target remaining', () => {
    const ticket = makeTicket();
    expect(SLAEngine.remaining(ticket, rules, ticket.createdAt)).toBe(target);
  });

  test('The clock counts time while the ticket is active', () => {
    const ticket = makeTicket();
    expect(SLAEngine.elapsed(ticket, ticket.createdAt + 10 * MINUTE)).toBe(10 * MINUTE);
  });

  test('The resolution clock stops during a pause', () => {
    const ticket = makeTicket({ pausedSince: 1000 + 10 * MINUTE });
    expect(SLAEngine.remaining(ticket, rules, 1000 + 30 * MINUTE)).toBe(50 * MINUTE);
  });

  test('An unbreached ticket is shown as paused', () => {
    const ticket = makeTicket({ pausedSince: 1000 + 10 * MINUTE });
    expect(SLAEngine.state(ticket, rules, 1000 + 30 * MINUTE)).toBe('paused');
  });

  test('After resuming, only active time counts', () => {
    const ticket = makeTicket({ pausedMs: 10 * MINUTE });
    expect(SLAEngine.remaining(ticket, rules, 1000 + 25 * MINUTE)).toBe(45 * MINUTE);
  });

  test('A resolved ticket with an open pause counts only time before that pause', () => {
    const ticket = makeTicket({
      pausedSince: 1000 + 10 * MINUTE,
      resolvedAt: 1000 + 30 * MINUTE,
      status: 'Resolved',
    });
    expect(SLAEngine.elapsed(ticket, 1000 + 60 * MINUTE)).toBe(10 * MINUTE);
  });

  test('Resolution time does not keep growing after the ticket is resolved', () => {
    const ticket = makeTicket({
      pausedSince: 1000 + 10 * MINUTE,
      resolvedAt: 1000 + 30 * MINUTE,
      status: 'Resolved',
    });
    expect(SLAEngine.remaining(ticket, rules, 1000 + 60 * MINUTE)).toBe(50 * MINUTE);
  });

  test('A ticket that breached before pausing stays breached', () => {
    const ticket = makeTicket({ pausedSince: 1000 + 70 * MINUTE });
    expect(SLAEngine.state(ticket, rules, 1000 + 75 * MINUTE)).toBe('breached');
  });

  test('A pause that starts at timestamp zero is still recognized', () => {
    const ticket = makeTicket({ createdAt: 0, pausedSince: 10 * MINUTE });
    expect(SLAEngine.elapsed(ticket, 20 * MINUTE)).toBe(10 * MINUTE);
  });

  test('Exactly 25% remaining is not yet at risk', () => {
    const ticket = makeTicket({ createdAt: 0 });
    const time = target - target * 0.25;

    expect(SLAEngine.remaining(ticket, rules, time)).toBe(target * 0.25);
    expect(SLAEngine.state(ticket, rules, time)).toBe('ok');
  });

  test('Less than 25% remaining is at risk', () => {
    const ticket = makeTicket({ createdAt: 0 });
    const time = target - target * 0.25 + 1;

    expect(SLAEngine.remaining(ticket, rules, time)).toBeLessThan(target * 0.25);
    expect(SLAEngine.state(ticket, rules, time)).toBe('risk');
  });
});

describe('First response and time formatting', () => {
  test('An unanswered ticket is within its first response target', () => {
    const ticket = makeTicket({ createdAt: 0 });

    const result = SLAEngine.firstResponse(
      ticket,
      { Low: { first: 10 } },
      5 * MINUTE
    );

    expect(result.done).toBe(false);
    expect(result.met).toBe(true);
    expect(result.took).toBe(5 * MINUTE);
    expect(result.left).toBe(5 * MINUTE);
  });

  test('A first response that exceeds the target is late', () => {
    const ticket = makeTicket({
      createdAt: 0,
      firstResponseAt: 12 * MINUTE,
    });

    const result = SLAEngine.firstResponse(
      ticket,
      { Low: { first: 10 } }
    );

    expect(result.done).toBe(true);
    expect(result.met).toBe(false);
    expect(result.took).toBe(12 * MINUTE);
    expect(result.left).toBe(-2 * MINUTE);
  });

  test('Formats minutes correctly', () => {
    expect(SLAEngine.fmtTarget(45)).toBe('45 min');
  });

  test('Formats whole hours correctly', () => {
    expect(SLAEngine.fmtTarget(120)).toBe('2 hr');
  });

  test('Formats fractional hours correctly', () => {
    expect(SLAEngine.fmtTarget(90)).toBe('1.5 hr');
  });

  test('Formats whole days correctly', () => {
    expect(SLAEngine.fmtTarget(1440)).toBe('1 days');
  });

  test('Formats fractional days correctly', () => {
    expect(SLAEngine.fmtTarget(2160)).toBe('1.5 days');
  });
});

function makeDb(overrides = {}) {
  return {
    role: 'Admin',
    user: { name: 'Tester' },
    tickets: [],
    rules: {
      Low: { first: 10, res: 60, action: 'Reassign to group', escalateTo: 'L2', notify: 'Admin' },
      Medium: { first: 10, res: 60, action: 'Reassign to group', escalateTo: 'L2', notify: 'Admin' },
      High: { first: 10, res: 60, action: 'Raise priority', escalateTo: 'Critical', notify: 'Admin' },
      Critical: { first: 10, res: 60, action: 'Reassign to group', escalateTo: 'L2', notify: 'Admin' },
    },
    automations: [
      { name: 'Route network issues to L2', on: true, runs: 0 },
      { name: 'Weekend on-call paging', on: true, runs: 0 },
      { name: 'Warn before deadline', on: true, runs: 0 },
      { name: 'Escalate on SLA breach', on: true, runs: 0 },
      { name: 'Pause clock while waiting', on: true, runs: 0 },
    ],
    log: [],
    audit: [],
    notifications: [],
    ...overrides,
  };
}

describe('Automation and escalation', () => {
  test('Routes high-priority network tickets to L2 Support', () => {
    const db = makeDb();
    const ticket = makeTicket({ category: 'Network', priority: 'High' });

    expect(SLAEngine.handleEvent(db, 'ticket.created', ticket, 1000)).toBe(true);
    expect(ticket.team).toBe('L2 Support');
    expect(ticket.automationFlags.networkRouted).toBe(true);
    expect(db.notifications.length).toBe(1);
  });

  test('Does not route the same network ticket twice', () => {
    const db = makeDb();
    const ticket = makeTicket({ category: 'Network', priority: 'High' });

    SLAEngine.handleEvent(db, 'ticket.created', ticket, 1000);

    expect(SLAEngine.handleEvent(db, 'ticket.created', ticket, 2000)).toBe(false);
  });

  test('Pages the on-call engineer for a critical ticket outside business hours', () => {
    const db = makeDb();
    const ticket = makeTicket({ priority: 'Critical' });
    const sunday = Date.UTC(2026, 11, 20, 7, 0);

    expect(SLAEngine.handleEvent(db, 'ticket.created', ticket, sunday)).toBe(true);
    expect(ticket.automationFlags.onCallPaged).toBe(true);
    expect(db.notifications.length).toBe(1);
  });

  test('Pauses the clock when a ticket is waiting for the requester', () => {
    const db = makeDb();
    const ticket = makeTicket();

    expect(SLAEngine.handleEvent(db, 'status.waiting', ticket, 5000)).toBe(true);
    expect(ticket.pausedSince).toBe(5000);
    expect(ticket.automationFlags.waitingRecorded).toBe(true);
  });

  test('Resumes the clock when the requester replies', () => {
    const db = makeDb();
    const ticket = makeTicket({ pausedSince: 5000 });

    expect(SLAEngine.handleEvent(db, 'requester.replied', ticket, 15000)).toBe(true);
    expect(ticket.pausedSince).toBe(null);
    expect(ticket.pausedMs).toBe(10000);
    expect(ticket.status).toBe('In progress');
  });

  test('Records an SLA breach automation event', () => {
    const db = makeDb();
    const ticket = makeTicket();

    expect(SLAEngine.handleEvent(db, 'sla.breached', ticket, 1000)).toBe(true);
    expect(ticket.automationFlags.breachAutomationRecorded).toBe(true);
  });

  test('Warns when 75% of the SLA time has been used', () => {
    const db = makeDb();
    const ticket = makeTicket({ createdAt: 0 });

    expect(
      SLAEngine.handleEvent(db, 'sla.atRisk', ticket, 46 * MINUTE)
    ).toBe(true);

    expect(ticket.automationFlags.riskWarned).toBe(true);
  });

  test('Returns false for an unknown event', () => {
    const db = makeDb();
    const ticket = makeTicket();

    expect(SLAEngine.handleEvent(db, 'unknown.event', ticket)).toBe(false);
  });

  test('Escalates a breached ticket during evaluation', () => {
    const db = makeDb();
    const ticket = makeTicket({
      createdAt: 0,
      priority: 'Low',
    });

    db.tickets.push(ticket);

    const fired = SLAEngine.evaluate(db, 61 * MINUTE);

    expect(fired).toContain(ticket);
    expect(ticket.escalated).toBe(true);
    expect(ticket.status).toBe('Escalated');
    expect(ticket.team).toBe('L2');
  });

  test('Returns an empty list when the database is invalid', () => {
    expect(SLAEngine.evaluate(null)).toEqual([]);
    expect(SLAEngine.evaluate({ tickets: [] })).toEqual([]);
  });

  test('Counts active tickets in the compliance report', () => {
    const db = makeDb();
    db.tickets.push(makeTicket({ createdAt: 0 }));

    const report = SLAEngine.compliance(db, 5 * MINUTE);

    expect(report.Low.total).toBe(1);
    expect(report.Low.ok).toBe(1);
  });

  test('Allows an Admin to switch an automation rule off', () => {
    const db = makeDb();

    expect(SLAEngine.toggleAutomation(db, 0, 'Tester', 1000)).toBe(true);
    expect(db.automations[0].on).toBe(false);
    expect(db.audit.length).toBe(1);
  });

  test('Does not allow a non-admin to change automation rules', () => {
    const db = makeDb({ role: 'Agent' });

    expect(SLAEngine.toggleAutomation(db, 0, 'Tester')).toBe(false);
  });

  test('Returns false when the automation rule does not exist', () => {
    const db = makeDb();

    expect(SLAEngine.toggleAutomation(db, 99, 'Tester')).toBe(false);
  });
});

describe('Additional branch coverage', () => {
  test('Recognises a resolved ticket', () => {
    const ticket = makeTicket({
      status: 'Resolved',
      resolvedAt: 20 * MINUTE,
    });

    expect(SLAEngine.state(ticket, rules, 30 * MINUTE)).toBe('resolved');
  });

  test('Does not pause a ticket that is already paused', () => {
    const db = makeDb();
    const ticket = makeTicket({
      pausedSince: 5000,
      automationFlags: { waitingRecorded: true },
    });

    expect(SLAEngine.handleEvent(db, 'status.waiting', ticket, 10000)).toBe(false);
  });

  test('Does not resume a ticket that is not paused', () => {
    const db = makeDb();
    const ticket = makeTicket();

    expect(SLAEngine.handleEvent(db, 'requester.replied', ticket, 10000)).toBe(false);
  });

  test('Escalates a High priority ticket by raising its priority', () => {
    const db = makeDb();
    const ticket = makeTicket({
      priority: 'High',
      createdAt: 0,
    });

    db.tickets.push(ticket);
    SLAEngine.evaluate(db, 61 * MINUTE);

    expect(ticket.escalated).toBe(true);
    expect(ticket.priority).toBe('Critical');
  });

  test('Evaluation triggers the warning for a ticket at risk', () => {
    const db = makeDb();
    const ticket = makeTicket({ createdAt: 0 });

    db.tickets.push(ticket);
    SLAEngine.evaluate(db, 46 * MINUTE);

    expect(ticket.automationFlags.riskWarned).toBe(true);
  });

  test('Compliance report counts risk and breached tickets', () => {
    const db = makeDb();

    db.tickets.push(
      makeTicket({ id: 1, createdAt: 0 }),
      makeTicket({ id: 2, createdAt: 0 }),
      makeTicket({ id: 3, createdAt: 0 }),
      makeTicket({
        id: 4,
        status: 'Resolved',
        resolvedAt: 10 * MINUTE,
      })
    );

    const report = SLAEngine.compliance(db, 61 * MINUTE);

    expect(report.Low.risk).toBe(0);
    expect(report.Low.breached).toBe(3);
    expect(report.Low.total).toBe(3);
  });

  test('Compliance report ignores unsupported priorities', () => {
    const db = makeDb();

    db.tickets.push(makeTicket({ priority: 'Unknown' }));

    const report = SLAEngine.compliance(db, 1000);

    expect(report.Low.total).toBe(0);
  });

  test('Does not warn when the warning automation is disabled', () => {
    const db = makeDb({
      automations: [
        { name: 'Warn before deadline', on: false, runs: 0 },
      ],
    });
    const ticket = makeTicket({ createdAt: 0 });

    expect(
      SLAEngine.handleEvent(db, 'sla.atRisk', ticket, 46 * MINUTE)
    ).toBe(false);
  });

  test('Does not warn for a resolved ticket', () => {
    const db = makeDb();
    const ticket = makeTicket({
      status: 'Resolved',
      resolvedAt: 10 * MINUTE,
    });

    expect(
      SLAEngine.handleEvent(db, 'sla.atRisk', ticket, 46 * MINUTE)
    ).toBe(false);
  });

  test('Does not warn when the SLA target is zero', () => {
    const db = makeDb({
      rules: {
        Low: { first: 10, res: 0 },
      },
    });
    const ticket = makeTicket({ createdAt: 0 });

    expect(
      SLAEngine.handleEvent(db, 'sla.atRisk', ticket, 46 * MINUTE)
    ).toBe(false);
  });
});


