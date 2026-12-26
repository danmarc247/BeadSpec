#!/usr/bin/env node
// Local Fake Agent harness for BeadSpec+ tests and offline demo sessions.
// Speaks the normalized BeadSpec+ JSON-lines protocol over stdin/stdout.
// Makes no network calls, invokes no real model or external coding agent, and incurs $0 cost.

import { createInterface } from 'node:readline';
import { spawn } from 'node:child_process';

const scenarioArgIndex = process.argv.indexOf('--scenario');
const scenario =
  scenarioArgIndex >= 0 && process.argv[scenarioArgIndex + 1]
    ? process.argv[scenarioArgIndex + 1]
    : process.env.BEADSPEC_FAKE_SCENARIO || 'explore';

const send = (obj) => {
  process.stdout.write(JSON.stringify(obj) + '\n');
};

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const pending = new Map();
let runMeta = {
  run_id: 'fake-run',
  mode: 'explore',
  change: 'sample-change',
  permission_mode: 'plan_only',
  workspace: process.cwd(),
};
let stopped = false;
let turnCount = 0;
let costUsd = 0;
let stopResolvers = [];

function waitForResponse(requestId) {
  return new Promise((resolve) => {
    if (stopped) return resolve(null);
    pending.set(requestId, resolve);
  });
}

function waitUntilStopped() {
  return new Promise((resolve) => {
    if (stopped) return resolve();
    stopResolvers.push(resolve);
  });
}

function triggerStop() {
  stopped = true;
  for (const [id, resolve] of pending.entries()) {
    pending.delete(id);
    resolve(null);
  }
  for (const resolve of stopResolvers) resolve();
  stopResolvers = [];
}

function emitUsage(inputTokens = 320, outputTokens = 110, deltaCost = 0.02) {
  turnCount += 1;
  costUsd = Number((costUsd + deltaCost).toFixed(4));
  send({
    type: 'usage',
    turns: turnCount,
    input_tokens: inputTokens * turnCount,
    output_tokens: outputTokens * turnCount,
    cost_usd_estimate: costUsd,
  });
}

async function runScenario(prompt) {
  const effective = scenario || runMeta.mode || 'explore';

  if (effective === 'crash') {
    send({ type: 'message', id: 'm-crash', text: 'Inspecting workspace before failing.', streaming: false });
    process.stderr.write('fake-agent: simulated fatal exit\n');
    process.exit(7);
  }

  if (effective === 'hang' || effective === 'duration-limit') {
    send({ type: 'message', id: 'm-hang', text: 'Waiting on a long-running analysis step.', streaming: false });
    await waitUntilStopped();
    send({ type: 'stopped', reason: 'Interrupted by caller.' });
    return;
  }

  if (effective === 'spawn-child') {
    const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], {
      stdio: 'ignore',
    });
    send({
      type: 'message',
      id: 'm-child',
      text: `grandchild_pid:${child.pid}`,
      streaming: false,
    });
    await waitUntilStopped();
    send({ type: 'stopped', reason: 'Interrupted with child process.' });
    return;
  }

  if (effective === 'leave-child') {
    // A background service that outlives the agent and keeps its stdout and stderr open.
    const child = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 20000)'], {
      stdio: ['ignore', 'inherit', 'inherit'],
      detached: true,
    });
    send({ type: 'message', id: 'm-child', text: `grandchild_pid:${child.pid}`, streaming: false });
    if (prompt.includes('finish')) send({ type: 'completed', summary: 'Left a service running.' });
    process.stdout.write('', () => process.exit(0));
    return;
  }

  if (effective === 'cost-limit') {
    for (let i = 1; i <= 20; i += 1) {
      if (stopped) return;
      send({ type: 'message', id: `m-cost-${i}`, text: `Cost step ${i}`, streaming: false });
      emitUsage(500, 200, 0.4);
      await wait(40);
    }
    send({ type: 'completed', summary: 'Finished cost steps.' });
    return;
  }

  if (effective === 'turn-limit') {
    for (let i = 1; i <= 20; i += 1) {
      if (stopped) return;
      send({ type: 'message', id: `m-turn-${i}`, text: `Turn ${i} output`, streaming: false });
      emitUsage(100, 40, 0.01);
      await wait(30);
    }
    send({ type: 'completed', summary: 'Finished turn steps.' });
    return;
  }

  if (effective === 'bad-notes') {
    send({
      type: 'message',
      id: 'm-bad-notes',
      text: 'Reviewed the files.\n\n```beadspec-notes\n{"v":1,"items":[{"id":"broken",]}\n```',
      streaming: false,
    });
    emitUsage(200, 60, 0.01);
    send({ type: 'completed', summary: 'Finished with malformed notes block.' });
    return;
  }

  if (effective === 'question') {
    send({
      type: 'message',
      id: 'm-q1',
      text: `Checking requirements for ${runMeta.change}. One policy detail is still open.`,
      streaming: false,
    });
    send({
      type: 'note',
      id: 'note-scope',
      title: 'Cancelled reservations remain visible in history',
      body: 'Needed for the annual harbor occupancy report.',
      status: 'open',
    });
    send({
      type: 'question',
      request_id: 'req-q1',
      question_id: 'cutoff-window',
      prompt: 'How late may a skipper cancel a reservation?',
      why: 'Determines whether the freed berth can be reassigned on the daily waiting list.',
      options: [
        { id: '24h', label: 'Up to 24 hours before arrival', description: 'Fits the 06:00 waiting list run.' },
        { id: 'any', label: 'Any time before arrival', description: 'Simpler, but berths may stay empty.' },
      ],
      recommended: '24h',
    });
    const answer = await waitForResponse('req-q1');
    if (stopped) return;
    const chosen = answer?.answer || 'no answer';
    send({
      type: 'decision',
      id: 'dec-cutoff',
      title: `Cancellation cut-off: ${chosen}`,
      why: 'Confirmed by the user during exploration.',
    });
    send({
      type: 'message',
      id: 'm-q2',
      text: `Recorded your decision: ${chosen}.`,
      streaming: false,
    });
    emitUsage(350, 120, 0.02);
    send({ type: 'completed', summary: `Settled question with "${chosen}".` });
    return;
  }

  if (effective === 'permission') {
    const reqs = [
      {
        request_id: 'tool-read',
        tool_name: 'Read',
        action: { kind: 'read', path: 'README.md' },
      },
      {
        request_id: 'tool-write-ok',
        tool_name: 'Write',
        action: { kind: 'write', path: 'notes.txt' },
      },
      {
        request_id: 'tool-write-escape',
        tool_name: 'Write',
        action: { kind: 'write', path: '../escape.txt' },
      },
      {
        request_id: 'tool-write-git',
        tool_name: 'Write',
        action: { kind: 'write', path: '.git/config' },
      },
      {
        request_id: 'tool-cmd-chain',
        tool_name: 'Bash',
        action: { kind: 'command', command: 'git status && echo chain', cwd: null },
      },
    ];
    const results = [];
    for (const req of reqs) {
      if (stopped) return;
      send({ type: 'tool_request', ...req });
      const decision = await waitForResponse(req.request_id);
      if (stopped) return;
      results.push(`${req.request_id}=${decision?.allow ? 'allow' : 'deny'}`);
    }
    send({
      type: 'message',
      id: 'm-perm',
      text: `Policy results: ${results.join(', ')}`,
      streaming: false,
    });
    emitUsage(300, 90, 0.02);
    send({ type: 'completed', summary: results.join(', ') });
    return;
  }

  if (effective === 'draft') {
    send({
      type: 'message',
      id: 'm-draft',
      text: `Prepared an outline for ${runMeta.change} based on your notes.\n\n\`\`\`beadspec-draft\n${JSON.stringify({
        summary: `Draft documents for ${runMeta.change}`,
        files: [
          {
            path: 'proposal.md',
            kind: 'changed',
            content: `## Why\n\nClarify and automate ${runMeta.change}.\n\n## What Changes\n\n- Apply the settled workflow decisions\n- Keep history visible for audit\n`,
          },
          {
            path: `specs/${runMeta.change}/spec.md`,
            kind: 'new',
            content: `## ADDED Requirements\n\n### Requirement: Settled cancellation window\n\nThe system SHALL enforce the chosen cancellation cut-off.\n\n#### Scenario: Timely cancellation\n\n- **WHEN** a request arrives before the cut-off\n- **THEN** the berth is released and logged\n`,
          },
          {
            path: 'tasks.md',
            kind: 'changed',
            content: `## 1. Implementation\n\n- [ ] 1.1 Enforce cancellation window\n- [ ] 1.2 Record cancelled history entry\n`,
          },
        ],
      })}\n\`\`\``,
      streaming: false,
    });
    emitUsage(480, 210, 0.03);
    send({ type: 'completed', summary: 'Draft preview ready.' });
    return;
  }

  if (effective === 'build') {
    send({
      type: 'message',
      id: 'm-build-1',
      text: `Starting build for ${runMeta.change} inside workspace.`,
      streaming: false,
    });
    send({
      type: 'tool_request',
      request_id: 'build-write-1',
      tool_name: 'Write',
      action: { kind: 'write', path: `openspec/changes/${runMeta.change}/tasks.md` },
    });
    const writeDecision = await waitForResponse('build-write-1');
    if (stopped) return;
    send({
      type: 'tool_request',
      request_id: 'build-cmd-1',
      tool_name: 'Bash',
      action: { kind: 'command', command: 'bun run test:unit', cwd: null },
    });
    const cmdDecision = await waitForResponse('build-cmd-1');
    if (stopped) return;
    send({
      type: 'message',
      id: 'm-build-2',
      text: `Build step finished (write=${writeDecision?.allow ? 'allow' : 'deny'}, cmd=${cmdDecision?.allow ? 'allow' : 'deny'}).`,
      streaming: false,
    });
    emitUsage(620, 240, 0.05);
    send({ type: 'completed', summary: 'Fake build run completed.' });
    return;
  }

  // Default: explore scenario with beadspec-notes block.
  const snippet = String(prompt || '').split('\n')[0].slice(0, 80);
  const notesBlock = {
    v: 1,
    items: [
      {
        id: 'keep-history',
        kind: 'decision',
        status: 'settled',
        title: 'Cancelled reservations stay visible in history',
        why: 'Required for yearly reporting.',
      },
      {
        id: 'cutoff',
        kind: 'question',
        status: 'open',
        title: 'Until when may a skipper cancel?',
        why: 'Affects the daily 06:00 waiting list run.',
        options: [
          { id: '24h', label: 'Up to 24 hours before arrival' },
          { id: 'any', label: 'Any time before arrival' },
        ],
        recommend: { option: '24h', why: 'Gives the waiting list time to reassign the berth.' },
      },
    ],
  };
  send({
    type: 'message',
    id: 'm-explore-1',
    text: `Explored "${snippet}" for ${runMeta.change}.\n\n\`\`\`beadspec-notes\n${JSON.stringify(notesBlock)}\n\`\`\``,
    streaming: false,
  });
  emitUsage(380, 140, 0.02);
  send({ type: 'completed', summary: 'Exploration turn completed.' });
}

const rl = createInterface({ input: process.stdin });
rl.on('line', (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  let msg;
  try {
    msg = JSON.parse(trimmed);
  } catch {
    return;
  }
  if (msg.type === 'init') {
    runMeta = { ...runMeta, ...msg };
    send({
      type: 'started',
      session_id: `fake-session-${runMeta.run_id}`,
      model: 'fake-agent-1',
    });
    return;
  }
  if (msg.type === 'interrupt') {
    triggerStop();
    return;
  }
  if (msg.type === 'question_answer' || msg.type === 'tool_decision') {
    const resolver = pending.get(msg.request_id);
    if (resolver) {
      pending.delete(msg.request_id);
      resolver(msg);
    }
    return;
  }
  if (msg.type === 'user_message') {
    runScenario(msg.text || '').catch((err) => {
      send({ type: 'failed', message: String(err) });
      process.exit(1);
    });
  }
});

rl.on('close', () => {
  triggerStop();
  process.exit(0);
});
