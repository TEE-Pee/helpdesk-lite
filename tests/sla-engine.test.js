// Small browser-based checks for the SLA clock. No test package is required.
(function () {
  const MINUTE = 60 * 1000;
  const rules = {
    Low: { first: 10, res: 60 },
  };
  const results = document.getElementById('results');
  let passed = 0;
  let failed = 0;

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

  function check(name, condition, details) {
    const item = document.createElement('li');
    item.className = condition ? 'pass' : 'fail';
    item.textContent = `${condition ? 'PASS' : 'FAIL'}: ${name}${details ? ` (${details})` : ''}`;
    results.appendChild(item);

    if (condition) passed++;
    else failed++;
  }

  const target = 60 * MINUTE;
  let ticket = makeTicket();
  check(
    'A new ticket has its full resolution target remaining',
    SLAEngine.remaining(ticket, rules, ticket.createdAt) === target
  );

  ticket = makeTicket();
  check(
    'The clock counts time while the ticket is active',
    SLAEngine.elapsed(ticket, ticket.createdAt + 10 * MINUTE) === 10 * MINUTE
  );

  ticket = makeTicket({ pausedSince: 1000 + 10 * MINUTE });
  check(
    'The resolution clock stops during a pause',
    SLAEngine.remaining(ticket, rules, 1000 + 30 * MINUTE) === 50 * MINUTE
  );
  check(
    'An unbreached ticket is shown as paused',
    SLAEngine.state(ticket, rules, 1000 + 30 * MINUTE) === 'paused'
  );

  ticket = makeTicket({ pausedMs: 10 * MINUTE });
  check(
    'After resuming, only active time counts',
    SLAEngine.remaining(ticket, rules, 1000 + 25 * MINUTE) === 45 * MINUTE
  );

  ticket = makeTicket({
    pausedSince: 1000 + 10 * MINUTE,
    resolvedAt: 1000 + 30 * MINUTE,
    status: 'Resolved',
  });
  check(
    'A resolved ticket with an open pause counts only time before that pause',
    SLAEngine.elapsed(ticket, 1000 + 60 * MINUTE) === 10 * MINUTE
  );
  check(
    'Resolution time does not keep growing after the ticket is resolved',
    SLAEngine.remaining(ticket, rules, 1000 + 60 * MINUTE) === 50 * MINUTE
  );

  ticket = makeTicket({ pausedSince: 1000 + 70 * MINUTE });
  check(
    'A ticket that breached before pausing stays breached',
    SLAEngine.state(ticket, rules, 1000 + 75 * MINUTE) === 'breached'
  );

  ticket = makeTicket({ createdAt: 0, pausedSince: 10 * MINUTE });
  check(
    'A pause that starts at timestamp zero is still recognized',
    SLAEngine.elapsed(ticket, 20 * MINUTE) === 10 * MINUTE
  );

  ticket = makeTicket({ createdAt: 0 });
  const atRiskBoundary = SLAEngine.remaining(ticket, rules, target - target * 0.25);
  const belowRiskBoundary = SLAEngine.remaining(ticket, rules, target - target * 0.25 + 1);
  check(
    'Exactly 25% remaining is not yet at risk',
    SLAEngine.state(ticket, rules, target - target * 0.25) === 'ok' && atRiskBoundary === target * 0.25
  );
  check(
    'Less than 25% remaining is at risk',
    SLAEngine.state(ticket, rules, target - target * 0.25 + 1) === 'risk' && belowRiskBoundary < target * 0.25
  );

  document.getElementById('summary').textContent = `${passed} passed, ${failed} failed`;
})();
